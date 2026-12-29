"""M14.1 测试：S0 需求 + S1 自动调研 + S2 GrillMe（7 维度/≤5 轮/直接生成）+ S3 ADR 分域草拟 + 人工 ADR Approve 门禁。"""

from __future__ import annotations

import json
import re

from app.db import connect
from app.errors import AppError
from app.full_dev import ADR_DOMAINS, DIMENSION_KEYS

DIM_LABEL = {
    "goal": "目标与问题",
    "users": "用户与主要流程",
    "scope": "范围",
    "acceptance": "验收标准",
    "constraints": "约束",
    "edge_cases": "异常与边界",
    "non_functional": "非功能要求",
}


def adr_domain_payload(domain: str) -> dict:
    return {
        "title": f"{domain} 设计决策",
        "background": f"{domain} 需要明确方案以支撑个人博客",
        "constraints": ["遵循平台安全边界", "不引入未登记依赖"],
        "candidates": [
            {"name": "方案A", "summary": "按需求文档实现", "adopted": True, "reason": ""},
            {"name": "方案B", "summary": "自由发挥", "adopted": False, "reason": "不可追溯且无法审计"},
        ],
        "decision": "采用方案 A，按需求文档实现",
        "consequences": "决策可追溯",
        "migration": "无破坏性变更",
        "rollback": "回退实现并新增 ADR",
    }


def full_dev_responder(body):
    msgs = body.get("messages") or []
    text = "\n".join((m.get("content") or "") for m in msgs)
    if "[S1_RESEARCH]" in text:
        return {"role": "assistant", "content": "# 调研报告\n\n- 事实：个人博客常用静态生成或前后端分离方案\n- 证据：需求内容明确为个人使用\n"}
    if "[S2_GRILL_QUESTIONS]" in text:
        m = re.search(r"尚未确认维度：\[(.*?)\]", text, re.S)
        missing = []
        if m:
            missing = [x.strip().strip("'\"") for x in m.group(1).split(",") if x.strip()]
        if not missing:
            missing = list(DIMENSION_KEYS)
        qs = []
        for dim in missing[:5]:
            qs.append({
                "dimension": dim,
                "question": f"{DIM_LABEL.get(dim, dim)} 怎么定？",
                "options": ["按默认方案", "另一个方案"],
                "default": "按默认方案",
            })
        return {"role": "assistant", "content": json.dumps({"questions": qs}, ensure_ascii=False)}
    if "[S3_ADR_DRAFT_JSON]" in text:
        return {"role": "assistant", "content": json.dumps({d: adr_domain_payload(d) for d in ADR_DOMAINS}, ensure_ascii=False)}
    return {"role": "assistant", "content": "ok"}


def setup_project(api, mock_llm, tmp_path, name="blog"):
    mock_llm["server"].responder = full_dev_responder
    r = api.post("/api/settings/llm-profiles", json={"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    assert r.status_code in (201, 409), r.text
    r = api.post("/api/projects", json={"name": name, "local_dir": str(tmp_path / name)})
    assert r.status_code == 201, r.text
    return r.json()["project"]


def ask_and_answer_round(api, rid, dimensions=None):
    r = api.post(f"/api/requirements/{rid}/grill/questions")
    assert r.status_code == 200, r.text
    data = r.json()
    qs = data["questions"]
    assert 1 <= len(qs) <= 5
    for q in qs:
        assert q["dimension"] in DIMENSION_KEYS
        assert len(q["options"]) >= 2 and q["default"] in q["options"]
    answers = []
    for q in qs:
        if dimensions is None or q["dimension"] in dimensions:
            answers.append({"dimension": q["dimension"], "question": q["question"], "answer": q["default"]})
    r2 = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": data["round"], "answers": answers})
    assert r2.status_code == 200, r2.text
    return data, r2.json()


def test_full_dev_s0_to_s3_happy_path(api, mock_llm, tmp_path):
    proj = setup_project(api, mock_llm, tmp_path)
    pid = proj["id"]
    local = proj["local_dir"]

    # S0 需求 + S1 自动调研
    r = api.post(f"/api/projects/{pid}/requirements", json={"title": "开发一个个人博客", "content": "支持文章发布与评论"})
    assert r.status_code == 201, r.text
    body = r.json()
    req = body["requirement"]
    rid = req["id"]
    assert req["stage"] == "grill" and req["title"] == "开发一个个人博客"
    assert body["research"]["ok"] is True and body["research"]["path"] == f"docs/research/{rid}.md"
    from pathlib import Path

    assert (Path(local) / f"docs/requirements/{rid}.md").read_text().find("支持文章发布与评论") >= 0
    research_txt = (Path(local) / f"docs/research/{rid}.md").read_text()
    assert "调研报告" in research_txt
    r = api.get(f"/api/projects/{pid}/requirements")
    assert r.status_code == 200 and len(r.json()["requirements"]) == 1
    r = api.get(f"/api/requirements/{rid}")
    assert r.json()["requirement"]["stage"] == "grill"

    # S2 GrillMe：初始 7 维度缺失；第 1 轮 5 题 → 回答覆盖 5 维；第 2 轮补齐剩余 → complete
    r = api.get(f"/api/requirements/{rid}/grill")
    g0 = r.json()
    assert g0["rounds_used"] == 0 and len(g0["missing"]) == 7 and g0["complete"] is False
    assert g0["max_rounds"] == 5
    d1, a1 = ask_and_answer_round(api, rid)
    assert d1["round"] == 1 and len(d1["questions"]) == 5
    assert a1["complete"] is False and len(a1["covered"]) == 5 and len(a1["missing"]) == 2
    d2, a2 = ask_and_answer_round(api, rid)
    assert d2["round"] == 2 and len(d2["questions"]) == 2
    assert a2["complete"] is True and len(a2["covered"]) == 7 and a2["missing"] == []
    grill_doc = (Path(local) / f"docs/grill/{rid}.md").read_text()
    assert "## Round 1（Agent 提问）" in grill_doc and "## Round 2（回答）" in grill_doc

    # ADR 草拟在 Grill 未 finish 前被拒（仍在 grill 阶段）
    r = api.post(f"/api/requirements/{rid}/adr/draft")
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"

    # finish（维度齐备）
    r = api.post(f"/api/requirements/{rid}/grill/finish", json={"skip": False})
    assert r.status_code == 200, r.text
    assert r.json()["stage"] == "adr" and r.json()["complete"] is True and r.json()["skipped"] is False
    assert api.get(f"/api/requirements/{rid}").json()["requirement"]["stage"] == "adr"

    # S3 ADR 分域草拟（前端 UI / 后端 UI / API）
    r = api.post(f"/api/requirements/{rid}/adr/draft")
    assert r.status_code == 200, r.text
    drafted = r.json()
    assert drafted["drafted"] is True and len(drafted["adrs"]) == 3
    assert [a["domain"] for a in drafted["adrs"]] == ADR_DOMAINS
    for a in drafted["adrs"]:
        assert a["status"] == "proposed"
        p = Path(local) / a["path"]
        assert p.exists()
        txt = p.read_text()
        assert "status: proposed" in txt and "deciders: [pending-review]" in txt
        assert "## 候选方案" in txt and "被拒原因" in txt
    # 幂等：再次 draft 返回已有，不新增
    r = api.post(f"/api/requirements/{rid}/adr/draft")
    assert r.status_code == 200 and r.json()["drafted"] is False and len(r.json()["adrs"]) == 3
    # 列表状态
    r = api.get(f"/api/requirements/{rid}/adrs")
    lst = r.json()
    assert lst["all_accepted"] is False and lst["missing_domains"] == [] and len(lst["pending"]) == 3
    assert lst["stage"] == "adr_review"

    # 人工 ADR Approve 门禁：confirm 必填、Agent 名拒绝、未知 ADR 404
    first = drafted["adrs"][0]["adr_id"]
    r = api.post(f"/api/requirements/{rid}/adrs/{first}/accept", json={"by": "张三"})
    assert r.status_code == 403 and r.json()["code"] == "HUMAN_CONFIRM_REQUIRED"
    r = api.post(f"/api/requirements/{rid}/adrs/{first}/accept", json={"by": "claude", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    r = api.post(f"/api/requirements/{rid}/adrs/fe-ui-9999/accept", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 404 and r.json()["code"] == "ADR_NOT_FOUND"

    # 逐域 accept；未全部 accept 不得放行（stage 保持 adr_review）
    accepted_ids = []
    for i, a in enumerate(drafted["adrs"]):
        r = api.post(f"/api/requirements/{rid}/adrs/{a['adr_id']}/accept", json={"by": "张三", "confirm": "human-reviewed"})
        assert r.status_code == 200, r.text
        accepted_ids.append(a["adr_id"])
        data = r.json()
        adr_row = data["adr"]
        assert adr_row["status"] == "accepted" and adr_row["deciders"] == "张三"
        txt = (Path(local) / a["path"]).read_text()
        assert "status: accepted" in txt and "deciders: [张三]" in txt
        if i < 2:
            assert data["all_accepted"] is False and data["stage"] == "adr_review"
            assert api.get(f"/api/requirements/{rid}").json()["requirement"]["stage"] == "adr_review"
        else:
            assert data["all_accepted"] is True and data["stage"] == "adr_approved"
            assert data["adr_approved_at"]
    req2 = api.get(f"/api/requirements/{rid}").json()["requirement"]
    assert req2["stage"] == "adr_approved" and req2["adr_approved_at"]
    # 重复 accept 400
    r = api.post(f"/api/requirements/{rid}/adrs/{accepted_ids[0]}/accept", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 400 and r.json()["code"] == "ADR_ALREADY_ACCEPTED"

    # 事件留痕
    conn = connect(api.data_dir)
    try:
        types = [x["type"] for x in conn.execute("SELECT type FROM events").fetchall()]
    finally:
        conn.close()
    for expected in ["requirement.created", "research.done", "grill.questions", "grill.answers", "grill.complete", "grill.finished", "adr.proposed", "adr.accepted", "adr.approved"]:
        assert expected in types, f"缺少事件 {expected}"


def test_grill_incomplete_round_cap_and_skip_bypass(api, mock_llm, tmp_path):
    proj = setup_project(api, mock_llm, tmp_path, "grill2")
    r = api.post(f"/api/projects/{proj['id']}/requirements", json={"title": "博客", "content": "x"})
    rid = r.json()["requirement"]["id"]

    # 第 1 轮只回答 1 个维度 → finish 无 skip 被拒
    d1, a1 = ask_and_answer_round(api, rid, dimensions={d for d in ["goal", "users", "scope", "acceptance", "constraints", "edge_cases", "non_functional"][:1]})
    assert a1["complete"] is False
    # 若问题 1 未包含 goal，改用一个实际维度：直接构造回答覆盖 goal
    if a1["covered"] == []:
        r = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": 1, "answers": [{"dimension": "goal", "answer": "个人表达"}]})
        assert r.status_code == 200
    r = api.post(f"/api/requirements/{rid}/grill/finish", json={"skip": False})
    assert r.status_code == 400 and r.json()["code"] == "GRILL_INCOMPLETE"
    assert "仍需确认维度" in r.json()["error"]

    # 继续提问到第 5 轮（每轮仅回答 1 个维度，不齐备）
    for _ in range(4):
        r = api.post(f"/api/requirements/{rid}/grill/questions")
        assert r.status_code == 200, r.text
        rnd = r.json()["round"]
        assert 2 <= rnd <= 5
        r = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": rnd, "answers": [{"dimension": "goal", "answer": "个人表达"}]})
        assert r.status_code == 200
    # 第 6 轮提问 → 超过上限
    r = api.post(f"/api/requirements/{rid}/grill/questions")
    assert r.status_code == 400 and r.json()["code"] == "GRILL_ROUNDS_EXCEEDED"

    # 非法输入
    r = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": 1, "answers": [{"dimension": "nope", "answer": "x"}]})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_DIMENSION"
    r = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": 99, "answers": [{"dimension": "goal", "answer": "x"}]})
    assert r.status_code == 400 and r.json()["code"] == "ROUND_NOT_FOUND"

    # 用户点击“直接生成”(skip=true) → 允许放行到 ADR，记录 missing
    r = api.post(f"/api/requirements/{rid}/grill/finish", json={"skip": True})
    assert r.status_code == 200 and r.json()["stage"] == "adr" and r.json()["skipped"] is True
    assert len(r.json()["missing"]) > 0
    # 之后可草拟 ADR
    r = api.post(f"/api/requirements/{rid}/adr/draft")
    assert r.status_code == 200 and len(r.json()["adrs"]) == 3

    # 未知需求 / 无 token
    assert api.get("/api/requirements/req-nope").status_code == 404
    assert api.get(f"/api/requirements/{rid}/grill", headers={"X-Platform-Token": ""}).status_code == 401


def test_create_requirement_without_auto_research_and_retry(api, mock_llm, tmp_path):
    proj = setup_project(api, mock_llm, tmp_path, "manual-research")
    r = api.post(f"/api/projects/{proj['id']}/requirements", json={"title": "手动调研", "content": "x", "auto_research": False})
    assert r.status_code == 201, r.text
    data = r.json()
    rid = data["requirement"]["id"]
    assert data["requirement"]["stage"] == "intake"
    assert data["research"]["ok"] is False
    # 调用 research 端点
    r = api.post(f"/api/requirements/{rid}/research")
    assert r.status_code == 200 and r.json()["ok"] is True
    assert api.get(f"/api/requirements/{rid}").json()["requirement"]["stage"] == "grill"
    # 阶段不允许重复调研
    r = api.post(f"/api/requirements/{rid}/research")
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"
    # 需求标题非法
    r = api.post(f"/api/projects/{proj['id']}/requirements", json={"title": "   "})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_REQUIREMENT_TITLE"
