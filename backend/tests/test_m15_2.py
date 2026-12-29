"""M15.2 测试：code-agent CLI full-dev 对等命令（需求/Grill/ADR/Spec/Build/Review/Report/status/settings）+ 人工门禁 + 旧命令保留。"""

from __future__ import annotations

import json
from pathlib import Path

from app import cli
from app.db import connect
from app.profiles import get_profile


def run_cli(capsys, *argv):
    code = cli.main(list(argv))
    out = capsys.readouterr()
    return code, out.out, out.err


def _json(out):
    return json.loads(out)


def _seed_requirement(data_dir, project_id, **fields):
    rid = "req-cli001"
    ts = "2026-12-29T00:00:00Z"
    defaults = dict(id=rid, project_id=project_id, title="CLI 需求", content="内容", content_path=f"docs/requirements/{rid}.md", status="active", stage="grill", research_path=None, grill_rounds=0, grill_complete=0, grill_dimensions="[]", spec_path=None, spec_version=0, spec_approved_at=None, classification=None, stale=0, updated_at=ts, created_at=ts)
    defaults.update(fields)
    cols = ",".join(defaults.keys())
    ph = ",".join("?" for _ in defaults)
    conn = connect(data_dir)
    try:
        conn.execute(f"INSERT INTO requirements({cols}) VALUES({ph})", tuple(defaults.values()))
        conn.commit()
    finally:
        conn.close()
    return rid


def test_cli_project_settings_requirement_show_artifacts_status(tmp_path, mock_llm, capsys):
    dd = str(tmp_path / "cli-data")
    # settings llm add + show + update（旧命令保持 + 新命令）
    code, out, err = run_cli(capsys, "settings", "llm", "add", "--name", "mock", "--base-url", mock_llm["base_url"], "--model", "mock-model", "--api-key", "sk-test", "--default", "--data-dir", dd, "--json")
    assert code == 0, err
    assert _json(out)["profile"]["name"] == "mock"
    code, out, _ = run_cli(capsys, "settings", "update", "--max-concurrency", "2", "--data-dir", dd, "--json")
    assert code == 0 and _json(out)["settings"]["max_concurrency"] == 2
    code, out, _ = run_cli(capsys, "settings", "show", "--data-dir", dd, "--json")
    assert code == 0 and _json(out)["settings"]["max_concurrency"] == 2

    local = tmp_path / "cli-proj"
    code, out, err = run_cli(capsys, "project", "create", "--dir", str(local), "--name", "cli-proj", "--data-dir", dd, "--json")
    assert code == 0, err
    pid = _json(out)["project"]["id"]
    # project list/show/check 旧命令保留
    code, out, _ = run_cli(capsys, "project", "list", "--data-dir", dd, "--json")
    assert code == 0 and any(p["id"] == pid for p in _json(out)["projects"])
    code, out, _ = run_cli(capsys, "project", "check", pid, "--data-dir", dd, "--json")
    assert code == 0 and _json(out)["ok"] is True

    # requirement create（自动调研；mock responder 默认返回 done 文本，S1 只需写入文件即可）
    mock_llm["server"].responder = lambda body: {"role": "assistant", "content": "# 调研报告\n\n- 事实：CLI 可用"}
    code, out, err = run_cli(capsys, "requirement", "create", "--project", pid, "--title", "CLI 需求", "--content", "内容", "--data-dir", dd, "--json")
    assert code == 0, err
    rid = _json(out)["requirement"]["id"]
    # requirement list/show/artifacts/status
    code, out, _ = run_cli(capsys, "requirement", "list", "--project", pid, "--data-dir", dd, "--json")
    assert code == 0 and _json(out)["requirements"][0]["id"] == rid
    code, out, _ = run_cli(capsys, "requirement", "show", rid, "--data-dir", dd, "--json")
    assert code == 0 and _json(out)["requirement"]["stage"] == "grill"
    code, out, _ = run_cli(capsys, "requirement", "artifacts", rid, "--data-dir", dd, "--json")
    arts = _json(out)["artifacts"]
    assert any(a["kind"] == "research" and a["exists"] for a in arts)
    code, out, _ = run_cli(capsys, "status", "--project", pid, "--requirement", rid, "--data-dir", dd, "--json")
    st = _json(out)
    assert code == 0 and st["requirement"]["id"] == rid and st["project"]["id"] == pid and "spec" in st and "code_review" in st


def test_cli_human_gates_and_spec_report_commands(tmp_path, mock_llm, capsys):
    dd = str(tmp_path / "cli-human")
    run_cli(capsys, "settings", "llm", "add", "--name", "mock", "--base-url", mock_llm["base_url"], "--model", "mock-model", "--api-key", "sk-test", "--default", "--data-dir", dd, "--json")
    local = tmp_path / "cli-human-proj"
    code, out, _ = run_cli(capsys, "project", "create", "--dir", str(local), "--name", "cli-human-proj", "--data-dir", dd, "--json")
    pid = _json(out)["project"]["id"]
    rid = _seed_requirement(dd, pid)

    # ADR accept：人工门禁 confirm + 姓名 + Agent 黑名单
    (local / "docs" / "adr").mkdir(parents=True)
    (local / "docs" / "adr" / "fe-ui-0001-cli.md").write_text("---\nadr: \"fe-ui-0001\"\ntitle: \"x\"\nstatus: proposed\ndeciders: []\n---\n", encoding="utf-8")
    conn = connect(dd)
    try:
        conn.execute("INSERT INTO adrs(pk, adr_id, project_id, requirement_id, domain, title, path, status, deciders, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", ("adr-1", "fe-ui-0001", pid, rid, "fe-ui", "CLI ADR", "docs/adr/fe-ui-0001-cli.md", "proposed", "", "2026-12-29T00:00:00Z"))
        conn.commit()
    finally:
        conn.close()
    code, out, err = run_cli(capsys, "adr", "accept", rid, "--adr", "fe-ui-0001", "--by", "张三", "--confirm", "no", "--data-dir", dd, "--json")
    assert code == 1 and "HUMAN_CONFIRM_REQUIRED" in err
    code, out, err = run_cli(capsys, "adr", "accept", rid, "--adr", "fe-ui-0001", "--by", "claude", "--confirm", "human-reviewed", "--data-dir", dd, "--json")
    assert code == 1 and "AGENT_NAME_REJECTED" in err
    code, out, err = run_cli(capsys, "adr", "accept", rid, "--adr", "fe-ui-0001", "--by", "张三", "--confirm", "human-reviewed", "--data-dir", dd, "--json")
    assert code == 0, err
    assert _json(out)["adr"]["status"] == "accepted"
    assert "status: accepted" in (local / "docs" / "adr" / "fe-ui-0001-cli.md").read_text()

    # spec approve：人工门禁 + 阶段/文件/stale 校验
    (local / "docs" / "spec").mkdir(parents=True)
    (local / "docs" / "spec" / f"{rid}.md").write_text("# Spec：CLI\n", encoding="utf-8")
    conn = connect(dd)
    try:
        conn.execute("UPDATE requirements SET stage='human_spec_review', spec_path=?, spec_version=1, stale=0 WHERE id=?", (f"docs/spec/{rid}.md", rid))
        conn.commit()
    finally:
        conn.close()
    code, out, err = run_cli(capsys, "spec", "approve", rid, "--by", "codex", "--confirm", "human-reviewed", "--data-dir", dd, "--json")
    assert code == 1 and "AGENT_NAME_REJECTED" in err
    code, out, err = run_cli(capsys, "spec", "approve", rid, "--by", "张三", "--confirm", "human-reviewed", "--data-dir", dd, "--json")
    assert code == 0, err
    assert _json(out)["stage"] == "spec_approved" and _json(out)["spec_approved_at"]
    code, out, err = run_cli(capsys, "spec", "approve", rid, "--by", "张三", "--confirm", "human-reviewed", "--data-dir", dd, "--json")
    assert code == 1 and "INVALID_STAGE" in err
    code, out, _ = run_cli(capsys, "spec", "show", rid, "--data-dir", dd, "--json")
    assert _json(out)["stage"] == "spec_approved"

    # 报告生成（确定性，不依赖 LLM）+ report show + 人工最终验收（waive_unresolved 逻辑）
    (local / "docs" / "reports").mkdir(parents=True)
    conn = connect(dd)
    try:
        conn.execute("UPDATE requirements SET stage='code_review_escalated' WHERE id=?", (rid,))
        conn.execute("INSERT INTO rounds(id, project_id, stage, round, actor, findings_path, payload, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)", ("rnd-cr", pid, "code_review", 1, "agent", "docs/review/code-r1.json", json.dumps({"requirement_id": rid, "findings": [{"severity": "blocker", "finding": "CLI blocker"}], "blockers": 1}, ensure_ascii=False), "findings", "2026-12-29T00:00:00Z"))
        conn.commit()
    finally:
        conn.close()
    code, out, err = run_cli(capsys, "report", "generate", rid, "--data-dir", dd, "--json")
    assert code == 0, err
    rep = _json(out)
    assert rep["stage"] == "report_generated" and rep["path"] == f"docs/reports/{rid}.md" and len(rep["unresolved"]) == 1
    code, out, err = run_cli(capsys, "report", "show", rid, "--data-dir", dd, "--json")
    assert code == 0 and "Unresolved Issues" in _json(out)["content"] and "CLI blocker" in _json(out)["content"]
    # 未豁免 → 400
    code, out, err = run_cli(capsys, "report", "accept", rid, "--by", "张三", "--confirm", "human-reviewed", "--data-dir", dd, "--json")
    assert code == 1 and "UNRESOLVED_ISSUES" in err
    code, out, err = run_cli(capsys, "report", "accept", rid, "--by", "张三", "--confirm", "human-reviewed", "--waive-unresolved", "--note", "接受", "--data-dir", dd, "--json")
    assert code == 0, err
    assert _json(out)["stage"] == "accepted" and _json(out)["waived"] is True
    code, out, _ = run_cli(capsys, "requirement", "show", rid, "--data-dir", dd, "--json")
    assert _json(out)["requirement"]["stage"] == "accepted"


def test_cli_grill_and_review_plan_help_commands(capsys, tmp_path, mock_llm):
    dd = str(tmp_path / "cli-grill")
    run_cli(capsys, "settings", "llm", "add", "--name", "mock", "--base-url", mock_llm["base_url"], "--model", "mock-model", "--api-key", "sk-test", "--default", "--data-dir", dd, "--json")
    local = tmp_path / "cli-grill-proj"
    code, out, _ = run_cli(capsys, "project", "create", "--dir", str(local), "--name", "cli-grill-proj", "--data-dir", dd, "--json")
    pid = _json(out)["project"]["id"]
    rid = _seed_requirement(dd, pid)

    # grill questions/answer/show/finish：mock 返回一个问题（需 ≥2 options）
    def responder(body):
        text = "\n".join((m.get("content") or "") for m in body.get("messages") or [])
        if "[S2_GRILL_QUESTIONS]" in text:
            return {"role": "assistant", "content": json.dumps({"questions": [{"dimension": "goal", "question": "目标？", "options": ["A", "B"], "default": "A"}]}, ensure_ascii=False)}
        return {"role": "assistant", "content": "ok"}
    mock_llm["server"].responder = responder
    code, out, err = run_cli(capsys, "grill", "questions", rid, "--data-dir", dd, "--json")
    assert code == 0, err
    q = _json(out)
    assert q["round"] == 1 and q["questions"][0]["dimension"] == "goal"
    code, out, err = run_cli(capsys, "grill", "answer", rid, "--round", "1", "--answers", json.dumps({"goal": "A"}), "--data-dir", dd, "--json")
    assert code == 0, err
    code, out, err = run_cli(capsys, "grill", "show", rid, "--data-dir", dd, "--json")
    assert _json(out)["complete"] is False
    code, out, err = run_cli(capsys, "grill", "finish", rid, "--skip", "--data-dir", dd, "--json")
    assert code == 0, err and _json(out)["stage"] == "adr"
    # plan/review 子命令存在且阶段不对时返回清晰 AppError
    code, out, err = run_cli(capsys, "plan", "generate", rid, "--data-dir", dd, "--json")
    assert code == 1 and "INVALID_STAGE" in err
    code, out, err = run_cli(capsys, "review", "run", rid, "--data-dir", dd, "--json")
    assert code == 1 and "INVALID_STAGE" in err
    code, out, err = run_cli(capsys, "review", "list", rid, "--data-dir", dd, "--json")
    assert code == 0
