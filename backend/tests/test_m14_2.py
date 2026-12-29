"""M14.2 测试：S4 下一步决定+Spec / S5 自动 Review↔修复(≤3轮,超轮升级) / S6 人工 Review 归类（spec-only 与 adr-impacting 回 ADR）/ S7 人工 Spec Approve。"""

from __future__ import annotations

import json
import re
from pathlib import Path

from app.db import connect
from app.full_dev import ADR_DOMAINS, DIMENSION_KEYS

DIM_LABEL = {"goal": "目标与问题", "users": "用户与主要流程", "scope": "范围", "acceptance": "验收标准", "constraints": "约束", "edge_cases": "异常与边界", "non_functional": "非功能要求"}


def adr_payload(domain: str) -> dict:
    return {
        "title": f"{domain} 设计决策",
        "background": f"{domain} 需明确方案",
        "constraints": ["遵循平台安全边界"],
        "candidates": [
            {"name": "方案A", "summary": "按需求实现", "adopted": True, "reason": ""},
            {"name": "方案B", "summary": "自由发挥", "adopted": False, "reason": "不可追溯"},
        ],
        "decision": "采用方案 A",
        "consequences": "可追溯",
        "migration": "无破坏性变更",
        "rollback": "回退实现",
    }


SPEC_MD = "# Spec：个人博客\n\n## PRD\n\n- 目标：个人博客\n- 用户流程：写作→发布\n- 验收：可发布文章\n\n## HLD\n\n- 前端 React + 后端 FastAPI\n- 数据流：UI → API → DB\n\n## LLD\n\n- 模块：文章 CRUD、评论\n- 接口契约：GET /articles\n\n## 验收与风险\n\n- 风险：数据保留\n"


def make_responder():
    state = {"review_plan": []}

    def responder(body):
        text = "\n".join((m.get("content") or "") for m in body.get("messages") or [])
        if "[S1_RESEARCH]" in text:
            return {"role": "assistant", "content": "# 调研报告\n\n- 事实：个人博客常用前后端分离\n"}
        if "[S2_GRILL_QUESTIONS]" in text:
            m = re.search(r"尚未确认维度：\[(.*?)\]", text, re.S)
            missing = [x.strip().strip("'\"") for x in m.group(1).split(",") if x.strip()] if m else list(DIMENSION_KEYS)
            qs = [{"dimension": d, "question": f"{DIM_LABEL.get(d, d)}？", "options": ["默认方案", "备选方案"], "default": "默认方案"} for d in missing[:5]]
            return {"role": "assistant", "content": json.dumps({"questions": qs}, ensure_ascii=False)}
        if "[S3_ADR_DRAFT_JSON]" in text:
            return {"role": "assistant", "content": json.dumps({d: adr_payload(d) for d in ADR_DOMAINS}, ensure_ascii=False)}
        if "[S4_SPEC_JSON]" in text:
            return {"role": "assistant", "content": SPEC_MD}
        if "[S5_SPEC_REVIEW_JSON]" in text:
            plan = state["review_plan"].pop(0) if state["review_plan"] else "clean"
            if plan == "blocker":
                findings = [{"id": "F1", "severity": "blocker", "section": "LLD", "finding": "缺少错误态与数据保留设计", "suggestion": "补充对应章节"}]
            elif plan == "major":
                findings = [{"id": "F2", "severity": "major", "section": "PRD", "finding": "验收标准可再细化", "suggestion": "补充量化验收"}]
            elif plan == "bad":
                findings = [{"severity": "nope", "finding": "非法级别"}]
            else:
                findings = []
            return {"role": "assistant", "content": json.dumps({"findings": findings}, ensure_ascii=False)}
        if "[S5_SPEC_FIX]" in text:
            return {"role": "assistant", "content": "# Spec：个人博客（fixed）\n\n## PRD\n\n补充错误态\n\n## HLD\n\n架构不变\n\n## LLD\n\n补齐错误态与数据保留设计\n\n## 验收与风险\n\n已修复\n"}
        if "[S6_CLASSIFY_JSON]" in text:
            m = re.search(r"人工意见：([^\n]+)", text)
            comment = m.group(1) if m else ""
            if ("ADR" in comment) or ("架构" in comment):
                return {"role": "assistant", "content": json.dumps({"classification": "adr-impacting", "reason": "意见涉及 ADR 架构决策，需回到 ADR 重开"}, ensure_ascii=False)}
            return {"role": "assistant", "content": json.dumps({"classification": "spec-only", "reason": "仅需局部修订 Spec"}, ensure_ascii=False)}
        if "[S6_SPEC_REVISE]" in text:
            return {"role": "assistant", "content": "# Spec：个人博客（revised）\n\n## PRD\n\n补充隐私与数据保留说明\n\n## HLD\n\n架构不变\n\n## LLD\n\n模块不变\n\n## 验收与风险\n\n补充隐私与数据保留\n"}
        return {"role": "assistant", "content": "ok"}

    return responder, state


def setup(api, mock_llm, tmp_path, name="specproj"):
    responder, state = make_responder()
    mock_llm["server"].responder = responder
    r = api.post("/api/settings/llm-profiles", json={"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    assert r.status_code in (201, 409), r.text
    r = api.post("/api/projects", json={"name": name, "local_dir": str(tmp_path / name)})
    assert r.status_code == 201, r.text
    proj = r.json()["project"]
    r = api.post(f"/api/projects/{proj['id']}/requirements", json={"title": "开发一个个人博客", "content": "支持文章与评论"})
    assert r.status_code == 201, r.text
    return proj, r.json()["requirement"]["id"], state


def fill_grill(api, rid):
    for _ in range(5):
        r = api.post(f"/api/requirements/{rid}/grill/questions")
        assert r.status_code == 200, r.text
        data = r.json()
        answers = [{"dimension": q["dimension"], "question": q["question"], "answer": q["default"]} for q in data["questions"]]
        r2 = api.post(f"/api/requirements/{rid}/grill/answers", json={"round": data["round"], "answers": answers})
        assert r2.status_code == 200, r2.text
        if r2.json()["complete"]:
            return
    raise AssertionError("Grill 未在 5 轮内完成")


def to_adr_approved(api, rid):
    fill_grill(api, rid)
    r = api.post(f"/api/requirements/{rid}/grill/finish", json={"skip": False})
    assert r.status_code == 200, r.text
    r = api.post(f"/api/requirements/{rid}/adr/draft")
    assert r.status_code == 200, r.text
    adrs = r.json()["adrs"]
    assert len(adrs) == 3
    for a in adrs:
        r = api.post(f"/api/requirements/{rid}/adrs/{a['adr_id']}/accept", json={"by": "张三", "confirm": "human-reviewed"})
        assert r.status_code == 200, r.text
    assert api.get(f"/api/requirements/{rid}").json()["requirement"]["stage"] == "adr_approved"
    return adrs


def next_decision(api, rid, decision="采用 React + Vite + FastAPI + SQLite"):
    r = api.post(f"/api/requirements/{rid}/spec/next-decision", json={"decision": decision, "by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200, r.text
    return r.json()


def test_spec_generation_auto_review_fix_spec_only_human_review_and_approve(api, mock_llm, tmp_path):
    proj, rid, state = setup(api, mock_llm, tmp_path)
    local = Path(proj["local_dir"])
    to_adr_approved(api, rid)

    # S4：未做下一步决定 → 生成 Spec 被拒；下一步决定需人工 confirm / 禁止 Agent 名
    r = api.post(f"/api/requirements/{rid}/spec/generate")
    assert r.status_code == 400 and r.json()["code"] == "NEXT_DECISION_REQUIRED"
    r = api.post(f"/api/requirements/{rid}/spec/next-decision", json={"decision": "用 React", "by": "张三"})
    assert r.status_code == 403 and r.json()["code"] == "HUMAN_CONFIRM_REQUIRED"
    r = api.post(f"/api/requirements/{rid}/spec/next-decision", json={"decision": "用 React", "by": "claude", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    nd = next_decision(api, rid)
    assert nd["decision"] == "采用 React + Vite + FastAPI + SQLite" and nd["decision_id"]
    # 生成 Spec
    state["review_plan"] = ["blocker", "clean", "clean"]  # 第 1 轮 blocker，第 2 轮 clean，第 3 轮 clean（spec-only 修订后）
    r = api.post(f"/api/requirements/{rid}/spec/generate")
    assert r.status_code == 200, r.text
    gen = r.json()
    assert gen["spec_version"] == 1 and gen["stage"] == "auto_review_spec"
    assert gen["path"] == f"docs/spec/{rid}.md"
    assert "Spec：个人博客" in (local / gen["path"]).read_text()
    # S5 第 1 轮：blocker → spec_fix_required
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200, r.text
    rv1 = r.json()
    assert rv1["round"] == 1 and rv1["blockers"] == 1 and rv1["stage"] == "spec_fix_required" and rv1["escalated"] is False
    assert rv1["findings"][0]["severity"] == "blocker"
    rev_file = local / rv1["path"]
    assert rev_file.exists() and json.loads(rev_file.read_text())["findings"][0]["id"] == "F1"
    # 修复 → v2 → 第 2 轮 clean → human_spec_review
    r = api.post(f"/api/requirements/{rid}/spec/fix")
    assert r.status_code == 200 and r.json()["spec_version"] == 2 and r.json()["stage"] == "auto_review_spec"
    assert "fixed" in (local / f"docs/spec/{rid}.md").read_text()
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200
    rv2 = r.json()
    assert rv2["round"] == 2 and rv2["blockers"] == 0 and rv2["stage"] == "human_spec_review"
    assert (local / rv2["path"]).read_text().find('"findings": []') >= 0 or json.loads((local / rv2["path"]).read_text())["findings"] == []
    # GET spec 状态
    sp = api.get(f"/api/requirements/{rid}/spec").json()
    assert sp["stage"] == "human_spec_review" and sp["spec"]["version"] == 2 and sp["spec"]["stale"] is False and sp["spec"]["approved_at"] is None
    assert len([x for x in sp["reviews"] if x["stage"] == "spec_auto_review"]) == 2
    assert sp["next_decision"]["answer"].startswith("采用 React")

    # S6 人工 Review 提出意见 → Agent 归类建议 spec-only，等待人工确认
    comment = "请补充隐私与数据保留说明"
    r = api.post(f"/api/requirements/{rid}/spec/human-review", json={"comment": comment})
    assert r.status_code == 200, r.text
    hr = r.json()
    assert hr["round"] == 1 and hr["suggestion"]["classification"] == "spec-only" and hr["stage"] == "human_spec_classify_pending"
    hr_file = local / hr["path"]
    assert hr_file.exists() and comment in hr_file.read_text()
    # 确认归类：需人工 confirm/by，禁止 Agent 名
    r = api.post(f"/api/requirements/{rid}/spec/human-review/confirm", json={"round": 1, "by": "张三"})
    assert r.status_code == 403 and r.json()["code"] == "HUMAN_CONFIRM_REQUIRED"
    r = api.post(f"/api/requirements/{rid}/spec/human-review/confirm", json={"round": 1, "by": "claude", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    r = api.post(f"/api/requirements/{rid}/spec/human-review/confirm", json={"round": 1, "by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200, r.text
    cf = r.json()
    assert cf["classification"] == "spec-only" and cf["stage"] == "auto_review_spec" and cf["spec_version"] == 3
    assert "revised" in (local / f"docs/spec/{rid}.md").read_text()
    # 重复确认 → 400
    r = api.post(f"/api/requirements/{rid}/spec/human-review/confirm", json={"round": 1, "by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"
    # 第 3 轮 clean → 回到 human_spec_review
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200 and r.json()["round"] == 3 and r.json()["stage"] == "human_spec_review"
    # S7 人工 Spec Approve：confirm 必需 / Agent 名拒绝 / 成功锁定版本
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "张三"})
    assert r.status_code == 403 and r.json()["code"] == "HUMAN_CONFIRM_REQUIRED"
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "codex", "confirm": "human-reviewed"})
    assert r.status_code == 403 and r.json()["code"] == "AGENT_NAME_REJECTED"
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200, r.text
    ap = r.json()
    assert ap["stage"] == "spec_approved" and ap["spec_version"] == 3 and ap["spec_approved_at"]
    req = api.get(f"/api/requirements/{rid}").json()["requirement"]
    assert req["stage"] == "spec_approved" and req["spec_approved_at"] and req["spec_version"] == 3

    # 事件留痕
    conn = connect(api.data_dir)
    try:
        types = [x["type"] for x in conn.execute("SELECT type FROM events").fetchall()]
    finally:
        conn.close()
    for expected in ["spec.next_decision", "spec.generated", "spec.auto_review", "spec.auto_review_passed", "spec.fixed", "spec.review_requested", "spec.classified", "spec.revised", "spec.approved"]:
        assert expected in types, f"缺少事件 {expected}"


def test_adr_impacting_feedback_reopens_adr_and_marks_downstream_stale(api, mock_llm, tmp_path):
    proj, rid, state = setup(api, mock_llm, tmp_path, "adrloop")
    local = Path(proj["local_dir"])
    adrs = to_adr_approved(api, rid)
    next_decision(api, rid)
    state["review_plan"] = ["clean"]
    assert api.post(f"/api/requirements/{rid}/spec/generate").status_code == 200
    assert api.post(f"/api/requirements/{rid}/spec/auto-review").json()["stage"] == "human_spec_review"

    # S6：意见涉及架构 → 归类 adr-impacting，人工确认后必须回 ADR 重开
    r = api.post(f"/api/requirements/{rid}/spec/human-review", json={"comment": "架构需要改为前后端分离，涉及 ADR 调整"})
    assert r.status_code == 200 and r.json()["suggestion"]["classification"] == "adr-impacting"
    r = api.post(f"/api/requirements/{rid}/spec/human-review/confirm", json={"round": 1, "by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200, r.text
    cf = r.json()
    assert cf["classification"] == "adr-impacting" and cf["stage"] == "adr" and cf["stale"] is True
    assert cf["adr_approved_at"] is None and cf["spec_approved_at"] is None
    assert sorted(cf["reopened_adrs"]) == sorted(a["adr_id"] for a in adrs)
    req = api.get(f"/api/requirements/{rid}").json()["requirement"]
    assert req["stage"] == "adr" and req["stale"] is True and req["adr_approved_at"] is None
    # ADR 文件回到 proposed / pending-review
    for a in adrs:
        txt = (local / a["path"]).read_text()
        assert "status: proposed" in txt and "deciders: [pending-review]" in txt
    # 下游 stale：Spec 仍存在但 marked stale；此时不能 Approve Spec（stage=adr）
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"
    # 人工重新 Accept 三篇 ADR
    for a in adrs:
        r = api.post(f"/api/requirements/{rid}/adrs/{a['adr_id']}/accept", json={"by": "张三", "confirm": "human-reviewed"})
        assert r.status_code == 200, r.text
    req = api.get(f"/api/requirements/{rid}").json()["requirement"]
    assert req["stage"] == "adr_approved" and req["adr_approved_at"]
    # 重新生成 Spec（stale 清除，版本递增）→ 自动 Review clean → 人工 Approve v2
    state["review_plan"] = ["clean"]
    r = api.post(f"/api/requirements/{rid}/spec/generate")
    assert r.status_code == 200 and r.json()["spec_version"] == 2
    req = api.get(f"/api/requirements/{rid}").json()["requirement"]
    assert req["stale"] is False and req["stage"] == "auto_review_spec"
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200 and r.json()["stage"] == "human_spec_review"
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 200 and r.json()["spec_version"] == 2 and r.json()["stage"] == "spec_approved"
    conn = connect(api.data_dir)
    try:
        types = [x["type"] for x in conn.execute("SELECT type FROM events").fetchall()]
    finally:
        conn.close()
    for expected in ["adrs.reopened", "downstream.stale", "spec.review_requested", "spec.classified"]:
        assert expected in types, expected


def test_auto_review_escalation_after_three_blocker_rounds_and_bad_findings(api, mock_llm, tmp_path):
    proj, rid, state = setup(api, mock_llm, tmp_path, "escalate")
    to_adr_approved(api, rid)
    next_decision(api, rid)
    state["review_plan"] = ["blocker", "blocker", "blocker", "clean"]
    assert api.post(f"/api/requirements/{rid}/spec/generate").status_code == 200
    # 第 1 轮 blocker
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200 and r.json()["stage"] == "spec_fix_required" and r.json()["escalated"] is False
    # 修复后第 2 轮 blocker
    assert api.post(f"/api/requirements/{rid}/spec/fix").json()["spec_version"] == 2
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200 and r.json()["round"] == 2 and r.json()["stage"] == "spec_fix_required"
    # 修复后第 3 轮仍有 blocker → 升级人工
    assert api.post(f"/api/requirements/{rid}/spec/fix").json()["spec_version"] == 3
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 200
    esc = r.json()
    assert esc["round"] == 3 and esc["blockers"] == 1 and esc["stage"] == "auto_review_escalated" and esc["escalated"] is True
    # 已升级后不允许再自动 Review / 修复
    r = api.post(f"/api/requirements/{rid}/spec/auto-review")
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"
    r = api.post(f"/api/requirements/{rid}/spec/fix")
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"
    # 不能 Approve（不在 human_spec_review）
    r = api.post(f"/api/requirements/{rid}/spec/approve", json={"by": "张三", "confirm": "human-reviewed"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_STAGE"

    # LLM 返回非法 findings → 502 SPEC_REVIEW_INVALID
    proj2, rid2, state2 = setup(api, mock_llm, tmp_path, "badfindings")
    to_adr_approved(api, rid2)
    next_decision(api, rid2)
    assert api.post(f"/api/requirements/{rid2}/spec/generate").status_code == 200
    state2["review_plan"] = ["bad"]
    r = api.post(f"/api/requirements/{rid2}/spec/auto-review")
    assert r.status_code == 502 and r.json()["code"] == "SPEC_REVIEW_INVALID"
