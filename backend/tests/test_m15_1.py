"""M15.1 测试：平台 Web 前端支撑 API（事件列表/SSE、需求产物、静态托管根路由）。"""

from __future__ import annotations

import json
import re

from app import build as bd
from app import full_dev as fd
from app.db import connect
from app.profiles import add_profile
from app.projects import create_project


def _setup(temp_dir, mock_llm, tmp_path):
    from app.errors import AppError
    try:
        add_profile(temp_dir, {"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    except AppError as e:
        if e.code != "PROFILE_EXISTS":
            raise
    proj = create_project(temp_dir, {"name": "webproj", "local_dir": str(tmp_path / "webproj")})
    rid = "req-web001"
    ts = "2026-12-29T00:00:00Z"
    conn = connect(temp_dir)
    try:
        conn.execute(
            "INSERT INTO requirements(id, project_id, title, content, content_path, status, stage, research_path, grill_rounds, grill_complete, grill_dimensions, spec_path, spec_version, stale, updated_at, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (rid, proj["id"], "Web 测试需求", "内容", f"docs/requirements/{rid}.md", "active", "auto_review_spec", f"docs/research/{rid}.md", 0, 0, "[]", f"docs/spec/{rid}.md", 1, 0, ts, ts),
        )
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (proj["id"], "requirement.created", json.dumps({"requirement_id": rid}, ensure_ascii=False), ts))
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (proj["id"], "spec.generated", json.dumps({"requirement_id": rid, "version": 1}, ensure_ascii=False), ts))
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (proj["id"], "task.created", json.dumps({"task_id": "task-x"}, ensure_ascii=False), ts))
        conn.commit()
    finally:
        conn.close()
    # 文档产物
    base = tmp_path / "webproj"
    (base / "docs" / "research").mkdir(parents=True, exist_ok=True)
    (base / "docs" / "spec").mkdir(parents=True, exist_ok=True)
    (base / "docs" / "research" / f"{rid}.md").write_text("# 调研\n内容", encoding="utf-8")
    (base / "docs" / "spec" / f"{rid}.md").write_text("# Spec\n内容", encoding="utf-8")
    return proj, rid


def test_events_list_filter_and_sse_stream(api, mock_llm, tmp_path):
    proj, rid = _setup(str(api.data_dir), mock_llm, tmp_path)
    # 无 token 401（SSE 也必须带 header）
    raw = api.__class__(api.app, headers={"X-Platform-Token": "wrong"})
    assert raw.get(f"/api/projects/{proj['id']}/events").status_code == 401
    r = api.get(f"/api/projects/{proj['id']}/events")
    assert r.status_code == 200, r.text
    evs = r.json()["events"]
    assert len(evs) >= 4
    req_ev = [e for e in evs if e["type"] == "requirement.created"][0]
    assert req_ev["payload"]["requirement_id"] == rid
    ids = [e["id"] for e in evs]
    assert ids == sorted(ids)
    # since 过滤
    r2 = api.get(f"/api/projects/{proj['id']}/events?since={ids[-1]}")
    assert r2.json()["events"] == []
    # requirement_id 过滤
    r3 = api.get(f"/api/projects/{proj['id']}/events?requirement_id={rid}")
    types = [e["type"] for e in r3.json()["events"]]
    assert "requirement.created" in types and "spec.generated" in types and "task.created" not in types
    # SSE（follow=0 读取已有事件后结束）
    r4 = api.get(f"/api/projects/{proj['id']}/events/stream?since={req_ev['id'] - 1}&follow=0")
    assert r4.status_code == 200, r4.text
    assert r4.headers["content-type"].startswith("text/event-stream")
    blocks = re.findall(r"event: platform\ndata: (\{.*?\})\n\n", r4.text)
    assert len(blocks) >= 3 and json.loads(blocks[0])["type"] == "requirement.created"
    # since 从最新开始则无事件块
    r5 = api.get(f"/api/projects/{proj['id']}/events/stream?since={ids[-1]}&follow=0")
    assert r5.status_code == 200 and "data:" not in r5.text


def test_requirement_artifacts_endpoint(api, mock_llm, tmp_path):
    proj, rid = _setup(str(api.data_dir), mock_llm, tmp_path)
    r = api.get(f"/api/requirements/{rid}/artifacts")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["requirement_id"] == rid and data["stage"] == "auto_review_spec"
    by_kind = {a["kind"]: a for a in data["artifacts"]}
    assert by_kind["research"]["exists"] is True and "调研" in by_kind["research"]["content"]
    assert by_kind["spec"]["exists"] is True and "Spec" in by_kind["spec"]["content"]
    # 未生成的产物 exists=false 且 content=null
    assert by_kind["report"]["exists"] is False and by_kind["report"]["content"] is None
    assert by_kind["coding_plan"]["exists"] is False
    # 路径穿越安全：伪造 requirement research_path 不读项目外内容
    conn = connect(api.data_dir)
    try:
        conn.execute("UPDATE requirements SET research_path = ? WHERE id = ?", ("../../etc/passwd", rid))
        conn.commit()
    finally:
        conn.close()
    r2 = api.get(f"/api/requirements/{rid}/artifacts").json()
    research = [a for a in r2["artifacts"] if a["kind"] == "research"][0]
    assert research["exists"] is False and research["content"] is None
    # 不存在的需求 404
    assert api.get("/api/requirements/req-nope/artifacts").status_code == 404


def test_root_serves_spa_or_hint_and_api_404_json(api):
    r = api.get("/")
    assert r.status_code == 200
    ct = r.headers.get("content-type", "")
    if "html" in ct:
        assert "<div id=\"root\">" in r.text
    else:
        assert r.json()["name"] == "code-agent-platform"
    # 未匹配的 /api 路由仍为 JSON 404（不落入 SPA catch-all）
    r2 = api.get("/api/does-not-exist")
    assert r2.status_code == 404
