"""M14.3 测试：Coding Plan YAML 解析/依赖图 → TDD Build（red→green 机读证据/冻结测试/失败门禁）→ Code Review↔修复(≤3轮/升级) → 开发报告 → 人工验收。"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import pytest

from app import build as bd
from app.db import connect
from app.errors import AppError

DIM_LABEL = {"goal": "目标与问题", "users": "用户与主要流程", "scope": "范围", "acceptance": "验收标准", "constraints": "约束", "edge_cases": "异常与边界", "non_functional": "非功能要求"}

TEST_CMD = "python3 -B -m pytest -q -p no:cacheprovider test_calc.py"


def plan_yaml(task_id="calc", title="实现加法工具") -> str:
    return f"""# Coding Plan：个人博客

```yaml
tasks:
  - id: {task_id}
    title: {title}
    prompt: 实现 calc.add(a, b) 返回两数之和
    depends_on: []
    files:
      - calc.py
      - test_calc.py
    acceptance:
      - add(2,3)==5
    test_command: {TEST_CMD}
    allowed_commands:
      - python3 -B -m pytest
```
"""


SPEC_MD = "# Spec：个人博客（calc calc.py）\n\n## PRD\n\n- 目标：个人博客\n- calc.py add test_calc.py\n\n## HLD\n\n- 前端 React + 后端 FastAPI\n\n## LLD\n\n- calc.py 提供 add(a,b)\n\n## 验收与风险\n\n- add(2,3)==5\n"


def tc(name: str, args: dict, id_: str = "call_1"):
    return {"id": id_, "type": "function", "function": {"name": name, "arguments": json.dumps(args, ensure_ascii=False)}}


def make_responder():
    state = {"review_plan": [], "code_plan": [], "plan_text": plan_yaml(), "tdd_mode": "ok"}

    def responder(body):
        msgs = body.get("messages") or []
        last = msgs[-1] if msgs else {}
        text = "\n".join((m.get("content") or "") for m in msgs)
        if "[S1_RESEARCH]" in text:
            return {"role": "assistant", "content": "# 调研报告\n\n- 事实：个人博客\n"}
        if "[S2_GRILL_QUESTIONS]" in text:
            m = re.search(r"尚未确认维度：\[(.*?)\]", text, re.S)
            missing = [x.strip().strip("'\"") for x in m.group(1).split(",") if x.strip()] if m else ["goal"]
            qs = [{"dimension": d, "question": f"{DIM_LABEL.get(d, d)}？", "options": ["默认方案", "备选方案"], "default": "默认方案"} for d in missing[:5]]
            return {"role": "assistant", "content": json.dumps({"questions": qs}, ensure_ascii=False)}
        if "[S3_ADR_DRAFT_JSON]" in text:
            def adr(domain):
                return {"title": f"{domain} 设计决策", "background": "背景", "constraints": ["安全"], "candidates": [{"name": "A", "summary": "方案", "adopted": True, "reason": ""}, {"name": "B", "summary": "备选", "adopted": False, "reason": "不选"}], "decision": "采用 A", "consequences": "可追溯", "migration": "无", "rollback": "回滚"}
            return {"role": "assistant", "content": json.dumps({d: adr(d) for d in ("fe-ui", "be-ui", "api")}, ensure_ascii=False)}
        if "[S4_SPEC_JSON]" in text:
            return {"role": "assistant", "content": SPEC_MD}
        if "[S5_SPEC_REVIEW_JSON]" in text:
            return {"role": "assistant", "content": json.dumps({"findings": []})}
        if "[S8_CODING_PLAN_JSON]" in text:
            return {"role": "assistant", "content": state["plan_text"]}
        if "[TDD_RED]" in text:
            if last.get("role") == "user":
                mode = state["tdd_mode"]
                content = "def test_ok():\n    assert True\n" if mode == "red_pass" else "from calc import add\n\n\ndef test_add():\n    assert add(2, 3) == 5\n"
                return {"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": "test_calc.py", "content": content})]}
            return {"role": "assistant", "content": "已编写失败测试"}
        if "[TDD_GREEN]" in text:
            if last.get("role") == "user":
                mode = state["tdd_mode"]
                if mode == "green_touch_test":
                    return {"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": "test_calc.py", "content": "def test_ok():\n    assert True\n"})]}
                impl = "def add(a, b):\n    return 0\n" if mode == "green_fail" else "def add(a, b):\n    return a + b\n"
                return {"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": "calc.py", "content": impl})]}
            return {"role": "assistant", "content": "已实现"}
        if "[S9_CODE_REVIEW_JSON]" in text:
            plan = state["code_plan"].pop(0) if state["code_plan"] else "clean"
            findings = [] if plan == "clean" else [{"id": "CF1", "severity": "blocker", "file": "calc.py", "finding": "缺少类型校验", "suggestion": "对非数字入参抛出 TypeError"}]
            return {"role": "assistant", "content": json.dumps({"findings": findings}, ensure_ascii=False)}
        if "[S9_CODE_FIX]" in text:
            if last.get("role") == "user":
                content = "def add(a, b):\n    if not isinstance(a, (int, float)) or not isinstance(b, (int, float)):\n        raise TypeError('numbers only')\n    return a + b\n"
                return {"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": "calc.py", "content": content})]}
            return {"role": "assistant", "content": "已修复"}
        return {"role": "assistant", "content": "ok"}

    return responder, state


def setup(api, mock_llm, tmp_path, name="tddproj"):
    responder, state = make_responder()
    mock_llm["server"].responder = responder
    r = api.post("/api/settings/llm-profiles", json={"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    assert r.status_code in (201, 409), r.text
    r = api.post("/api/projects", json={"name": name, "local_dir": str(tmp_path / name)})
    assert r.status_code == 201, r.text
    proj = r.json()["project"]
    r = api.post(f"/api/projects/{proj['id']}/requirements", json={"title": "开发 calc 工具", "content": "add 两数之和"})
    assert r.status_code == 201, r.text
    return proj, r.json()["requirement"]["id"], state


def reach_spec_approved(api, rid):
    for _ in range(5):
        rq = api.post(f"/api/requirements/{rid}/grill/questions")
        data = rq.json()
        assert "questions" in data, (rq.status_code, data)
        ans = [{"dimension": q["dimension"], "question": q["question"], "answer": q["default"]} for q in data["questions"]]
        r2 = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": data["round"], "answers": ans})
        assert r2.status_code == 200, r2.text
        if r2.json()["complete"]:
            break
    assert api.post(f"/api/requirements/{rid}/grill/finish", json={"skip": False}).status_code == 200
    adrs = api.post(f"/api/requirements/{rid}/adr/draft").json()["adrs"]
    for a in adrs:
        assert api.post(f"/api/requirements/{rid}/adrs/{a['adr_id']}/accept", json={"by": "张三", "confirm": "human-reviewed"}).status_code == 200
    assert api.post(f"/api/requirements/{rid}/spec/next-decision", json={"decision": "采用 Python + pytest", "by": "张三", "confirm": "human-reviewed"}).status_code == 200
    r = api.post(f"/api/requirements/{rid}/spec/generate")
    assert r.status_code == 200, r.text
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200 and r.json()["stage"] == "human_spec_review", r.text
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200 and r.json()["stage"] == "spec_approved", r.text


def build_success(api, rid):
    r = api.post(f"/api/requirements/{rid}/build/plan")
    assert r.status_code == 200, r.text
    r = api.post(f"/api/requirements/{rid}/build/start")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["stage"] == "code_review", data
    return data


def test_tdd_build_code_review_report_and_acceptance(api, mock_llm, tmp_path):
    proj, rid, state = setup(api, mock_llm, tmp_path)
    local = Path(proj["local_dir"])
    reach_spec_approved(api, rid)

    # Coding Plan 生成与解析
    assert api.post(f"/api/requirements/{rid}/build/start").status_code == 400  # 未生成 plan（stage spec_approved 不允许 start；先检查 plan 端点）
    r = api.post(f"/api/requirements/{rid}/build/plan")
    assert r.status_code == 200, r.text
    plan = r.json()
    assert plan["stage"] == "coding_plan_ready" and plan["path"] == f"docs/coding-plan/{rid}.md"
    assert [t["id"] for t in plan["tasks"]] == ["calc"] and plan["tasks"][0]["test_command"] == TEST_CMD
    assert (local / plan["path"]).exists()

    # TDD Build：red（失败并提交测试）→ green（测试全绿并提交实现）
    r = api.post(f"/api/requirements/{rid}/build/start")
    assert r.status_code == 200, r.text
    started = r.json()
    assert started["stage"] == "code_review"
    task = started["tasks"][0]
    assert task["status"] == "succeeded" and task["plan_id"] == "calc" and task["tdd"] is True and task["test_command"] == TEST_CMD
    assert len(task["runs"]) == 1
    run = task["runs"][0]
    assert run["status"] == "succeeded" and run["commit_sha"]
    red, green = run["red_tests"], run["green_tests"]
    assert red["ok"] is False and red["exit_code"] != 0 and red["commit"] and "test_calc.py" in red["files"]
    assert green["ok"] is True and green["exit_code"] == 0 and green["commit"] == run["commit_sha"]
    assert task["branch"].startswith("task/")
    wt = Path(task["worktree"])
    assert "def add" in (wt / "calc.py").read_text() and "test_add" in (wt / "test_calc.py").read_text()
    # 分支提交：red 测试提交 → 实现提交，且 red commit 先于 green commit
    log = subprocess.run(["git", "log", "--format=%H %s", task["branch"]], cwd=local, capture_output=True, text=True).stdout
    assert red["commit"] in log and green["commit"] in log and "red tests" in log and "implement" in log
    # 分支与 worktree 文件落地
    show = subprocess.run(["git", "show", f"{task['branch']}:calc.py"], cwd=local, capture_output=True, text=True).stdout
    assert "return a + b" in show
    # GET build
    b = api.get(f"/api/requirements/{rid}/build").json()
    assert b["stage"] == "code_review" and b["tasks"][0]["runs"][0]["green_tests"]["ok"] is True

    # Code Review 第 1 轮 blocker → fix（重跑测试保持 green）→ 第 2 轮 clean
    state["code_plan"] = ["blocker", "clean"]
    r = api.post(f"/api/requirements/{rid}/code-review")
    assert r.status_code == 200, r.text
    rv1 = r.json()
    assert rv1["round"] == 1 and rv1["blockers"] == 1 and rv1["stage"] == "code_fix_required" and rv1["escalated"] is False
    assert (local / rv1["path"]).exists() and json.loads((local / rv1["path"]).read_text())["findings"][0]["severity"] == "blocker"
    r = api.post(f"/api/requirements/{rid}/code-review/fix")
    assert r.status_code == 200, r.text
    fx = r.json()
    assert fx["stage"] == "code_review" and fx["addressed_review_round"] == 1 and len(fx["fixed"]) == 1
    fix_run = fx["fixed"][0]
    assert fix_run["commit"] and api.get(f"/api/requirements/{rid}/build").json()["tasks"][0]["runs"][-1]["green_tests"]["ok"] is True
    assert "raise TypeError" in (wt / "calc.py").read_text()
    r = api.post(f"/api/requirements/{rid}/code-review")
    assert r.status_code == 200, r.text
    rv2 = r.json()
    assert rv2["round"] == 2 and rv2["blockers"] == 0 and rv2["stage"] == "report_ready" and rv2["escalated"] is False
    reviews = api.get(f"/api/requirements/{rid}/code-review").json()
    assert len(reviews["reviews"]) == 2 and reviews["stage"] == "report_ready" and reviews["max_rounds"] == 3

    # 开发报告：ADR/Spec/任务提交/测试证据/Unresolved Issues
    r = api.post(f"/api/requirements/{rid}/report")
    assert r.status_code == 200, r.text
    rep = r.json()
    assert rep["stage"] == "report_generated" and rep["path"] == f"docs/reports/{rid}.md" and rep["unresolved"] == []
    md = (local / rep["path"]).read_text()
    for needle in ["## ADR", "fe-ui-0001", "be-ui-0001", "api-0001", "版本 v1", "## 任务与提交（TDD）", "calc", green["commit"], "## Code Review", "## 测试结果", "## Unresolved Issues", "（无）"]:
        assert needle in md, f"报告缺少：{needle}"
    # 报告尚未生成时验收被拒（此时已生成，改测未确认/Agent 名）
    assert api.post(f"/api/requirements/{rid}/accept", json={"by": "张三"}).status_code == 403
    assert api.post(f"/api/requirements/{rid}/accept", json={"by": "claude", "confirm": "human-reviewed"}).status_code == 403
    r = api.post(f"/api/requirements/{rid}/accept", json={"by": "张三", "confirm": "human-reviewed", "note": "LGTM"})
    assert r.status_code == 200, r.text
    acc = r.json()
    assert acc["stage"] == "accepted" and acc["by"] == "张三"
    req = api.get(f"/api/requirements/{rid}").json()["requirement"]
    assert req["stage"] == "accepted"
    conn = connect(api.data_dir)
    try:
        types = [x["type"] for x in conn.execute("SELECT type FROM events").fetchall()]
    finally:
        conn.close()
    for expected in ["coding_plan.generated", "build.started", "tdd.red", "tdd.green", "build.completed", "code.review", "code.fixed", "report.generated", "requirements.accepted"]:
        assert expected in types, expected


def _prepare_spec_approved(api, mock_llm, tmp_path, name):
    proj, rid, state = setup(api, mock_llm, tmp_path, name)
    reach_spec_approved(api, rid)
    return proj, rid, state


def test_tdd_red_not_failing_fails_build(api, mock_llm, tmp_path):
    proj, rid, state = _prepare_spec_approved(api, mock_llm, tmp_path, "redpass")
    state["tdd_mode"] = "red_pass"
    assert api.post(f"/api/requirements/{rid}/build/plan").status_code == 200
    r = api.post(f"/api/requirements/{rid}/build/start")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["stage"] == "build_failed"
    task = data["tasks"][0]
    assert task["status"] == "failed"
    run = task["runs"][0]
    assert run["status"] == "failed" and run["red_tests"]["ok"] is True and run["green_tests"] is None
    assert "TDD_RED_NOT_FAILING" in run["output"]
    assert api.post(f"/api/requirements/{rid}/code-review").status_code == 400


def test_tdd_green_failed_and_test_file_frozen(api, mock_llm, tmp_path):
    # green 实现仍失败 → TDD_GREEN_FAILED，green_tests ok=False，red 证据+commit 已落
    proj, rid, state = _prepare_spec_approved(api, mock_llm, tmp_path, "greenfail")
    state["tdd_mode"] = "green_fail"
    assert api.post(f"/api/requirements/{rid}/build/plan").status_code == 200
    r = api.post(f"/api/requirements/{rid}/build/start")
    assert r.status_code == 200 and r.json()["stage"] == "build_failed"
    task = r.json()["tasks"][0]
    run = task["runs"][0]
    assert run["red_tests"]["ok"] is False and run["red_tests"]["commit"]
    assert run["green_tests"]["ok"] is False and "TDD_GREEN_FAILED" in run["output"]
    # 冻结测试：green 阶段试图改测试文件被沙箱拒绝 → 测试仍失败，测试文件保持原样
    proj2, rid2, state2 = _prepare_spec_approved(api, mock_llm, tmp_path, "touchtest")
    state2["tdd_mode"] = "green_touch_test"
    assert api.post(f"/api/requirements/{rid2}/build/plan").status_code == 200
    r2 = api.post(f"/api/requirements/{rid2}/build/start")
    assert r2.status_code == 200 and r2.json()["stage"] == "build_failed"
    t2 = r2.json()["tasks"][0]
    run2 = t2["runs"][0]
    assert run2["status"] == "failed" and "TDD_GREEN_FAILED" in run2["output"]
    test_txt = (Path(t2["worktree"]) / "test_calc.py").read_text()
    assert "from calc import add" in test_txt and "assert True" not in test_txt
    conn = connect(api.data_dir)
    try:
        ev = [dict(x) for x in conn.execute("SELECT type, payload FROM events WHERE type = 'sandbox.violation'").fetchall()]
    finally:
        conn.close()
    assert any("green" in (json.loads(x["payload"]).get("phase") or "") for x in ev)


def test_code_review_escalates_after_three_blocker_rounds_and_report_unresolved(api, mock_llm, tmp_path):
    proj, rid, state = _prepare_spec_approved(api, mock_llm, tmp_path, "escalatecode")
    local = Path(proj["local_dir"])
    build_success(api, rid)
    state["code_plan"] = ["blocker", "blocker", "blocker", "clean"]
    r = api.post(f"/api/requirements/{rid}/code-review")
    assert r.json()["stage"] == "code_fix_required" and r.json()["round"] == 1
    assert api.post(f"/api/requirements/{rid}/code-review/fix").status_code == 200
    r = api.post(f"/api/requirements/{rid}/code-review")
    assert r.json()["stage"] == "code_fix_required" and r.json()["round"] == 2 and r.json()["escalated"] is False
    assert api.post(f"/api/requirements/{rid}/code-review/fix").status_code == 200
    r = api.post(f"/api/requirements/{rid}/code-review")
    assert r.status_code == 200
    esc = r.json()
    assert esc["round"] == 3 and esc["blockers"] == 1 and esc["stage"] == "code_review_escalated" and esc["escalated"] is True
    # 升级后不允许继续自动 Review / 修复
    assert api.post(f"/api/requirements/{rid}/code-review").status_code == 400
    assert api.post(f"/api/requirements/{rid}/code-review/fix").status_code == 400
    # 报告在升级状态也可生成，且 Unresolved Issues 列出 blocker
    r = api.post(f"/api/requirements/{rid}/report")
    assert r.status_code == 200, r.text
    rep = r.json()
    assert rep["stage"] == "report_generated" and len(rep["unresolved"]) == 1
    assert rep["unresolved"][0]["severity"] == "blocker" and "缺少类型校验" in rep["unresolved"][0]["issue"]
    md = (local / rep["path"]).read_text()
    assert "| 缺少类型校验" in md and "blocker" in md
    # 验收：存在未解决 blocker 需显式 waive_unresolved=true
    r = api.post(f"/api/requirements/{rid}/accept", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 400 and r.json()["code"] == "UNRESOLVED_ISSUES"
    r = api.post(f"/api/requirements/{rid}/accept", json={"by": "张三", "confirm": "human-reviewed", "waive_unresolved": True})
    assert r.status_code == 200 and r.json()["stage"] == "accepted" and r.json()["waived"] is True


def test_parse_coding_plan_validation_rules():
    # 缺 yaml
    with pytest.raises(AppError) as e:
        bd.parse_coding_plan("# 无 yaml")
    assert e.value.code == "CODING_PLAN_INVALID"
    # 依赖环
    cyc = """```yaml
tasks:
  - id: a
    title: A
    depends_on: [b]
    files: [a.py]
    test_command: pytest
  - id: b
    title: B
    depends_on: [a]
    files: [b.py]
    test_command: pytest
```"""
    with pytest.raises(AppError) as e:
        bd.parse_coding_plan(cyc)
    assert "环" in e.value.message
    # 引用不存在依赖
    missing = """```yaml
tasks:
  - id: a
    title: A
    depends_on: [ghost]
    files: [a.py]
    test_command: pytest
```"""
    with pytest.raises(AppError) as e:
        bd.parse_coding_plan(missing)
    assert "不存在" in e.value.message
    # test_command 不在 allowed_commands 前缀内
    badcmd = """```yaml
tasks:
  - id: a
    title: A
    depends_on: []
    files: [a.py]
    test_command: python3 -m pytest
    allowed_commands: [npm test]
```"""
    with pytest.raises(AppError) as e:
        bd.parse_coding_plan(badcmd)
    assert "allowed_commands" in e.value.message
    # 合法 DAG（a→b 依赖）解析成功
    ok = """```yaml
tasks:
  - id: a
    title: A
    depends_on: []
    files: [a.py, test_a.py]
    test_command: python3 -B -m pytest test_a.py
    allowed_commands: [python3 -B -m pytest]
  - id: b
    title: B
    depends_on: [a]
    files: [b.py]
    test_command: python3 -B -m pytest test_b.py
    allowed_commands: [python3 -B -m pytest]
```"""
    tasks = bd.parse_coding_plan(ok)
    assert [t["id"] for t in tasks] == ["a", "b"] and tasks[1]["depends_on"] == ["a"]
