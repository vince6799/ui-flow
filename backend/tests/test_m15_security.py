"""M15.3 安全回归：token/CSRF/Origin、人工门禁 Agent 黑名单、沙箱越界与 env 脱敏、SSE 仅 header token。"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

from app import build as bd
from app import full_dev as fd
from app.db import connect
from app.errors import AppError
from app.profiles import add_profile
from app.projects import create_project
from app.sandbox import Sandbox, SandboxViolation


def test_auth_csrf_origin_and_sse_header_only(api, mock_llm, tmp_path):
    from fastapi.testclient import TestClient
    dd = str(api.data_dir)
    try:
        add_profile(dd, {"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    except AppError:
        pass
    proj = create_project(dd, {"name": "sec-proj", "local_dir": str(tmp_path / "sec-proj")})
    # 未带 token 全部 401（含 SSE / artifacts / events / build / code-review）
    anon = TestClient(api.app)
    for path in ["/api/session", "/api/projects", f"/api/projects/{proj['id']}/events", f"/api/projects/{proj['id']}/events/stream?follow=0", "/api/requirements/x/artifacts", "/api/requirements/x/spec", "/api/requirements/x/build", "/api/requirements/x/code-review"]:
        assert anon.get(path).status_code == 401, path
    # 错误 token 401；SSE 不接受 query token（必须 header）
    assert anon.get(f"/api/projects/{proj['id']}/events", headers={"X-Platform-Token": "wrong"}).status_code == 401
    assert anon.get(f"/api/projects/{proj['id']}/events/stream?token={api.app.state.token}&follow=0").status_code == 401
    # 写操作缺 CSRF / 错 CSRF 403
    r = api.request("POST", "/api/projects", json={"name": "x", "local_dir": str(tmp_path / "x-proj")}, headers={"X-CSRF-Token": ""})
    assert r.status_code == 403 and r.json()["code"] == "CSRF_REQUIRED"
    r = api.request("POST", "/api/projects", json={"name": "x", "local_dir": str(tmp_path / "x-proj")}, headers={"X-CSRF-Token": "bad"})
    assert r.status_code == 403 and r.json()["code"] == "CSRF_REQUIRED"
    # 跨站 Origin 403（即使 CSRF 正确）
    r = api.request("POST", "/api/projects", json={"name": "x", "local_dir": str(tmp_path / "x-proj")}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and r.json()["code"] == "BAD_ORIGIN"
    # /api/health 公开（无需 token）但仍返回平台版本
    h = anon.get("/api/health")
    assert h.status_code == 200 and h.json()["version"] == "3.0.0"
    # 根路由/未知 api 不泄露数据；未知 /api 404
    assert anon.get("/api/does-not-exist").status_code == 404


def test_human_gates_reject_agent_and_missing_confirm_everywhere(api, mock_llm, tmp_path):
    dd = str(api.data_dir)
    try:
        add_profile(dd, {"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    except AppError:
        pass
    proj = create_project(dd, {"name": "sec-human", "local_dir": str(tmp_path / "sec-human")})
    rid = "req-sec001"
    ts = "2026-12-29T00:00:00Z"
    local = Path(proj["local_dir"])
    (local / "docs" / "adr").mkdir(parents=True, exist_ok=True)
    (local / "docs" / "adr" / "fe-ui-0001-sec.md").write_text('---\nadr: "fe-ui-0001"\ntitle: "x"\nstatus: proposed\ndeciders: []\n---\n', encoding="utf-8")
    (local / "docs" / "spec").mkdir(parents=True, exist_ok=True)
    (local / "docs" / "spec" / f"{rid}.md").write_text("# Spec：sec\n", encoding="utf-8")
    conn = connect(dd)
    try:
        conn.execute("INSERT INTO requirements(id, project_id, title, content, content_path, status, stage, research_path, grill_rounds, grill_complete, grill_dimensions, spec_path, spec_version, stale, updated_at, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (rid, proj["id"], "安全需求", "", f"docs/requirements/{rid}.md", "active", "adr", None, 0, 0, "[]", f"docs/spec/{rid}.md", 1, 0, ts, ts))
        conn.execute("INSERT INTO adrs(pk, adr_id, project_id, requirement_id, domain, title, path, status, deciders, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", ("adr-sec", "fe-ui-0001", proj["id"], rid, "fe-ui", "安全 ADR", "docs/adr/fe-ui-0001-sec.md", "proposed", "", ts))
        conn.commit()
    finally:
        conn.close()

    # ADR accept：缺 confirm / Agent 名
    r = api.post(f"/api/requirements/{rid}/adrs/fe-ui-0001/accept", json={"by": "张三"})
    assert r.status_code == 403 and r.json()["code"] == "HUMAN_CONFIRM_REQUIRED"
    for agent in ["claude", "codex", "AGENT", "gpt-4"]:
        r = api.post(f"/api/requirements/{rid}/adrs/fe-ui-0001/accept", json={"by": agent, "confirm": "human-reviewed"})
        assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED", agent
    # 人工成功后进入 adr_approved（只有 1 篇 ADR 也允许？按需求全 accept 逻辑；使用人工 accept）
    r = api.post(f"/api/requirements/{rid}/adrs/fe-ui-0001/accept", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200, r.text
    def set_stage(stage):
        conn = connect(dd)
        try:
            conn.execute("UPDATE requirements SET stage=?, stale=0 WHERE id=?", (stage, rid))
            conn.commit()
        finally:
            conn.close()

    # 下一步决定 / 人工归类确认 / Spec Approve / 最终验收：Agent 名全部拒绝
    set_stage("adr_approved")
    r = api.post(f"/api/requirements/{rid}/spec/next-decision", json={"decision": "x", "by": "claude", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    set_stage("human_spec_classify_pending")
    r = api.post(f"/api/requirements/{rid}/spec/human-review/confirm", json={"round": 1, "by": "codex", "confirm": "human-reviewed", "classification": "spec-only"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    set_stage("human_spec_review")
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "pi", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    set_stage("report_generated")
    r = api.post(f"/api/requirements/{rid}/accept", json={"by": "claude", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    # 直接调用服务层同样拒绝（不依赖 HTTP 层）
    set_stage("adr_approved")
    with pytest.raises(AppError) as e:
        fd.confirm_next_decision(dd, rid, {"decision": "x", "by": "claude", "confirm": "human-reviewed"})
    assert e.value.code == "AGENT_NAME_REJECTED"
    # 即使 confirm 正确但 by 缺失/太短也被拒
    set_stage("report_generated")
    r = api.post(f"/api/requirements/{rid}/accept", json={"by": "x", "confirm": "human-reviewed"})
    assert r.status_code == 400 and r.json()["code"] == "HUMAN_NAME_MISSING"


def test_sandbox_escape_shell_and_env_secret_isolation(tmp_path):
    root = tmp_path / "wt"
    root.mkdir()
    (root / "src").mkdir()
    sb = Sandbox(root, files_whitelist=["src/**"], allowed_commands=["python3 -c", "python3 -m pytest"])
    # 路径穿越拒绝
    with pytest.raises(SandboxViolation):
        sb.write_file("../outside.txt", "x")
    assert not (tmp_path / "outside.txt").exists()
    # 绝对路径拒绝
    with pytest.raises(SandboxViolation):
        sb.write_file("/tmp/evil.txt", "x")
    # 符号链接逃逸拒绝
    outside = tmp_path / "secret.txt"
    outside.write_text("secret", encoding="utf-8")
    (root / "src" / "link.txt").symlink_to(outside)
    with pytest.raises(SandboxViolation):
        sb.read_file("src/link.txt")
    # 白名单外写入拒绝
    with pytest.raises(SandboxViolation):
        sb.write_file("other.py", "x")
    # shell 元字符拒绝（; && | > < 等）
    for cmd in ["python3 -c 'print(1)' ; rm -rf /", "python3 -c 'print(1)' && echo hacked", "python3 -c 'print(1)' | cat", "echo a > src/a.py"]:
        with pytest.raises(SandboxViolation):
            sb.run_shell(cmd)
    # 非白名单命令拒绝
    with pytest.raises(SandboxViolation):
        sb.run_shell("rm -rf src")
    with pytest.raises(SandboxViolation):
        sb.run_shell("git push origin main")
    # env 脱敏：绝不向 shell 注入 API Key / 会话 token / 平台 CSRF
    old = {k: os.environ.get(k) for k in ("CODE_AGENT_TOKEN", "X_PLATFORM_TOKEN", "OPENAI_API_KEY", "CODE_AGENT_API_KEY")}
    try:
        os.environ["CODE_AGENT_TOKEN"] = "super-secret-session-token"
        os.environ["OPENAI_API_KEY"] = "sk-secret-api-key"
        r = sb.run_shell("python3 -c \"import os; print(sorted(os.environ.keys()))\"")
        assert r["ok"] is True
        out = (r.get("stdout") or "") + (r.get("stderr") or "")
        assert "CODE_AGENT_TOKEN" not in out and "OPENAI_API_KEY" not in out
        assert "super-secret-session-token" not in out and "sk-secret-api-key" not in out
        assert "CODE_AGENT_SANDBOX" in out
        for k, v in old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
    finally:
        for k, v in old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
