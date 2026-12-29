"""full-dev 工作流 pack（M14.1）：需求 → 自动调研 → GrillMe（7 维度/≤5 轮/直接生成）→ ADR 分域（前端 UI/后端 UI/API）→ 人工 ADR Approve。"""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

from .db import connect
from .errors import AppError
from .llm import chat_completion, sanitize_error
from .profiles import find_profile, get_default_profile, get_secret
from .projects import get_project

DIMENSIONS = [
    ("goal", "目标与问题"),
    ("users", "用户与主要流程"),
    ("scope", "范围（做 / 不做）"),
    ("acceptance", "验收标准"),
    ("constraints", "约束（技术栈、运行环境、依赖）"),
    ("edge_cases", "异常与边界"),
    ("non_functional", "非功能要求（性能、安全、数据保留）"),
]
DIMENSION_KEYS = [d[0] for d in DIMENSIONS]
DIM_LABEL = dict(DIMENSIONS)
GRILL_MAX_ROUNDS = 5
ADR_DOMAINS = ["fe-ui", "be-ui", "api"]
AGENT_NAMES = ["agent", "assistant", "bot", "ai", "claude", "codex", "cursor", "copilot", "pi", "gpt", "llm"]


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _event(data_dir, project_id, type_: str, payload: dict) -> None:
    conn = connect(data_dir)
    try:
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (project_id, type_, json.dumps(payload, ensure_ascii=False), _now()))
        conn.commit()
    finally:
        conn.close()


def _doc_write(local_dir: str, rel: str, content: str) -> Path:
    base = Path(os.path.realpath(local_dir)) / "docs"
    rel_clean = rel.lstrip("/")
    if rel_clean.startswith("docs/"):
        rel_clean = rel_clean[5:]
    if ".." in Path(rel_clean).parts:
        raise AppError(400, "INVALID_DOC_PATH", f"非法文档路径：{rel}")
    target = base / rel_clean
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return target


def _doc_read(local_dir: str, rel: str) -> str | None:
    p = Path(local_dir) / rel
    try:
        return p.read_text(encoding="utf-8")
    except OSError:
        return None


def extract_json(text: str):
    """从 LLM 输出中提取 JSON（容忍 ```json 代码块/前后说明）。"""
    raw = (text or "").strip()
    if not raw:
        return None
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-zA-Z]*\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        return json.loads(raw)
    except ValueError:
        pass
    for open_ch, close_ch in [("{", "}"), ("[", "]")]:
        i = raw.find(open_ch)
        j = raw.rfind(close_ch)
        if i != -1 and j > i:
            try:
                return json.loads(raw[i : j + 1])
            except ValueError:
                continue
    return None


def _project_llm(data_dir, project_id: str):
    project = get_project(data_dir, project_id)
    prof = None
    if project.get("llm_profile_id"):
        prof = find_profile(data_dir, project["llm_profile_id"])
    if not prof:
        prof = get_default_profile(data_dir)
    if not prof:
        raise AppError(400, "LLM_PROFILE_REQUIRED", "未配置 LLM 接口（settings → llm profile）")
    return project, prof, get_secret(data_dir, prof["id"])


def _chat(prof, key, messages: list[dict]) -> str:
    res = chat_completion(prof["base_url"], key, prof["model"], messages, timeout=60)
    if not res.get("ok"):
        raise AppError(502, "LLM_ERROR", sanitize_error(res.get("error") or "LLM 调用失败", [key or ""]))
    return res.get("content") or ""


# ---------- Requirement / stage ----------


def _decode_req(row) -> dict:
    d = dict(row)
    try:
        dims = json.loads(d.get("grill_dimensions") or "[]")
        d["grill_dimensions"] = dims if isinstance(dims, list) else []
    except Exception:
        d["grill_dimensions"] = []
    d["grill_complete"] = bool(d.get("grill_complete"))
    d["stale"] = bool(d.get("stale"))
    for k in ("grill_rounds", "spec_version"):
        d[k] = int(d.get(k) or 0)
    return d


def get_requirement(data_dir, requirement_id: str) -> dict:
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM requirements WHERE id = ?", (requirement_id,)).fetchone()
        if not row:
            raise AppError(404, "REQUIREMENT_NOT_FOUND", f"需求不存在：{requirement_id}")
        return _decode_req(row)
    finally:
        conn.close()


def list_requirements(data_dir, project_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        if not conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone():
            raise AppError(404, "PROJECT_NOT_FOUND", f"项目不存在：{project_id}")
        rows = conn.execute("SELECT * FROM requirements WHERE project_id = ? ORDER BY created_at, id", (project_id,)).fetchall()
        return [_decode_req(r) for r in rows]
    finally:
        conn.close()


def _set_req(data_dir, requirement_id: str, **fields) -> None:
    fields["updated_at"] = _now()
    if "stage" in fields:
        fields["status"] = fields["stage"]  # status 镜像 stage
    cols = ", ".join(f"{k} = ?" for k in fields)
    conn = connect(data_dir)
    try:
        conn.execute(f"UPDATE requirements SET {cols} WHERE id = ?", (*fields.values(), requirement_id))
        conn.commit()
    finally:
        conn.close()


def create_requirement(data_dir, project_id: str, spec: dict) -> dict:
    """S0 需求提出 + 自动 S1 调研。返回 {requirement, research}。"""
    project = get_project(data_dir, project_id)  # 404
    title = str(spec.get("title") or "").strip()
    if not title or len(title) > 200:
        raise AppError(400, "INVALID_REQUIREMENT_TITLE", "title 必填且不超过 200 字符")
    content = str(spec.get("content") or "").strip()
    rid = f"req-{os.urandom(4).hex()}"
    doc_rel = f"docs/requirements/{rid}.md"
    ts = _now()
    _doc_write(project["local_dir"], doc_rel, f"# 需求：{title}\n\n## 原始需求\n\n{content}\n")
    conn = connect(data_dir)
    try:
        conn.execute(
            "INSERT INTO requirements(id, project_id, title, content, content_path, status, stage, updated_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            (rid, project_id, title, content, doc_rel, "intake", "intake", ts, ts),
        )
        conn.commit()
    finally:
        conn.close()
    _event(data_dir, project_id, "requirement.created", {"requirement_id": rid, "title": title})
    research = {"ok": False, "error": None}
    if spec.get("auto_research", True):
        research = research_requirement(data_dir, rid)
    return {"requirement": get_requirement(data_dir, rid), "research": research}


def _research(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    project = get_project(data_dir, req["project_id"])
    try:
        _, prof, key = _project_llm(data_dir, req["project_id"])
        messages = [
            {"role": "system", "content": "[S1_RESEARCH] 你是 S1 调研 Sub-Agent。输出 Markdown 调研报告：事实、现状、技术选项与证据引用。不要编造未验证的外部事实。"},
            {"role": "user", "content": f"需求标题：{req['title']}\n需求内容：\n{req['content']}"},
        ]
        content = _chat(prof, key, messages)
    except AppError as e:
        _set_req(data_dir, requirement_id, stage="research_failed")
        _event(data_dir, req["project_id"], "research.failed", {"requirement_id": requirement_id, "error": e.message})
        return {"ok": False, "error": e.message}
    research_rel = f"docs/research/{requirement_id}.md"
    _doc_write(project["local_dir"], research_rel, content or f"# 调研：{req['title']}\n\n（无内容）\n")
    conn = connect(data_dir)
    try:
        rounds = conn.execute("SELECT COUNT(*) AS c FROM rounds WHERE project_id = ? AND stage = 'research' AND payload LIKE ?", (req["project_id"], f'%{requirement_id}%')).fetchone()["c"]
    finally:
        conn.close()
    conn = connect(data_dir)
    try:
        conn.execute(
            "INSERT INTO rounds(id, project_id, stage, round, actor, findings_path, payload, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            (f"rnd-{os.urandom(4).hex()}", req["project_id"], "research", rounds + 1, "agent", research_rel, json.dumps({"requirement_id": requirement_id}), "done", _now()),
        )
        conn.commit()
    finally:
        conn.close()
    _set_req(data_dir, requirement_id, stage="grill", research_path=research_rel)
    _event(data_dir, req["project_id"], "research.done", {"requirement_id": requirement_id, "path": research_rel})
    return {"ok": True, "path": research_rel}


def research_requirement(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    if req["stage"] not in ("intake", "research_failed"):
        raise AppError(400, "INVALID_STAGE", f"当前阶段 stage={req['stage']} 不允许重新调研")
    res = _research(data_dir, requirement_id)
    if not res["ok"]:
        raise AppError(502, "LLM_ERROR", res.get("error") or "调研失败")
    return res


# ---------- GrillMe (7 dimensions, max 5 rounds) ----------


def _grill_rows(data_dir, requirement_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM rounds WHERE stage = 'grill' AND payload LIKE ? ORDER BY round", (f'%"{requirement_id}"%',)).fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        d = dict(r)
        try:
            payload = json.loads(d.get("payload") or "{}")
        except Exception:
            payload = {}
        if payload.get("requirement_id") != requirement_id:
            continue
        d["payload"] = payload
        out.append(d)
    return out


def _grill_state(rows: list[dict], req: dict) -> dict:
    covered = set(req.get("grill_dimensions") or [])
    for r in rows:
        for a in r["payload"].get("answers") or []:
            if a.get("dimension") in DIMENSION_KEYS:
                covered.add(a["dimension"])
    missing = [d for d in DIMENSION_KEYS if d not in covered]
    return {
        "rounds_used": len(rows),
        "max_rounds": GRILL_MAX_ROUNDS,
        "covered": [d for d in DIMENSION_KEYS if d in covered],
        "missing": missing,
        "complete": len(missing) == 0,
        "rounds": [
            {
                "round": r["round"],
                "status": r["status"],
                "questions": r["payload"].get("questions") or [],
                "answers": r["payload"].get("answers") or [],
                "at": r["created_at"],
            }
            for r in rows
        ],
    }


def get_grill(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    rows = _grill_rows(data_dir, requirement_id)
    state = _grill_state(rows, req)
    state["requirement_id"] = requirement_id
    state["stage"] = req["stage"]
    state["title"] = req["title"]
    return state


def _grill_doc_path(req) -> str:
    return f"docs/grill/{req['id']}.md"


def _append_grill_doc(project, req, text: str) -> None:
    rel = _grill_doc_path(req)
    cur = _doc_read(project["local_dir"], rel)
    if cur is None:
        cur = f"# Grill：{req['title']}\n"
    _doc_write(project["local_dir"], rel, cur.rstrip() + "\n\n" + text.strip() + "\n")


def next_grill_questions(data_dir, requirement_id: str) -> dict:
    """生成下一轮 Grill 选择题（每轮 ≤5 题、带 options/default）；最多 5 轮。"""
    req = get_requirement(data_dir, requirement_id)
    if req["stage"] != "grill":
        raise AppError(400, "INVALID_STAGE", f"当前阶段 stage={req['stage']} 不允许 Grill 提问")
    rows = _grill_rows(data_dir, requirement_id)
    state = _grill_state(rows, req)
    if state["complete"]:
        raise AppError(400, "GRILL_ALREADY_COMPLETE", "GrillMe 7 个维度已齐备，可直接 finish 进入 ADR")
    if len(rows) >= GRILL_MAX_ROUNDS:
        raise AppError(400, "GRILL_ROUNDS_EXCEEDED", f"GrillMe 最多 {GRILL_MAX_ROUNDS} 轮（已用完）；可由用户点击“直接生成”(skip=true) 继续")
    project, prof, key = _project_llm(data_dir, req["project_id"])
    round_no = len(rows) + 1
    dims_desc = "\n".join(f"- {k}: {v}" for k, v in DIMENSIONS)
    research = _doc_read(project["local_dir"], req.get("research_path") or f"docs/research/{requirement_id}.md") or ""
    prompt = (
        f"[S2_GRILL_QUESTIONS] 你是 S2 GrillMe 编排 Agent，第 {round_no}/{GRILL_MAX_ROUNDS} 轮。\n"
        f"请针对需求与调研，为尚未确认的维度生成最多 5 道选择题（每题 2–4 个选项，必须标注一个 default 选项）。\n"
        f"7 个维度：\n{dims_desc}\n尚未确认维度：{state['missing']}\n\n"
        f"需求标题：{req['title']}\n需求内容：\n{req['content']}\n\n调研摘要：\n{research[:2000]}\n\n"
        '严格只输出 JSON：{"questions":[{"dimension":"goal|users|scope|acceptance|constraints|edge_cases|non_functional","question":"...","options":["A","B"],"default":"A"}]}'
    )
    messages = [{"role": "system", "content": "[S2_GRILL_QUESTIONS] 只输出 JSON。"}, {"role": "user", "content": prompt}]
    content = _chat(prof, key, messages)
    js = extract_json(content)
    qs = js.get("questions") if isinstance(js, dict) else None
    if not isinstance(qs, list) or not qs:
        raise AppError(502, "GRILL_QUESTIONS_INVALID", "LLM 未返回合法的 Grill 问题 JSON")
    clean = []
    for q in qs[:5]:
        if not isinstance(q, dict):
            continue
        dim = q.get("dimension")
        text = str(q.get("question") or "").strip()
        opts = q.get("options")
        if dim not in DIMENSION_KEYS or not text or not isinstance(opts, list) or len(opts) < 2:
            continue
        opts = [str(o) for o in opts]
        default = str(q.get("default") or opts[0])
        if default not in opts:
            default = opts[0]
        clean.append({"dimension": dim, "dimension_label": DIM_LABEL[dim], "question": text, "options": opts, "default": default})
    if not clean:
        raise AppError(502, "GRILL_QUESTIONS_INVALID", "LLM 返回的问题均不合法（需 dimension/question/options≥2）")
    conn = connect(data_dir)
    try:
        conn.execute(
            "INSERT INTO rounds(id, project_id, stage, round, actor, findings_path, payload, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            (f"rnd-{os.urandom(4).hex()}", req["project_id"], "grill", round_no, "agent", _grill_doc_path(req), json.dumps({"requirement_id": requirement_id, "questions": clean}, ensure_ascii=False), "questions", _now()),
        )
        conn.commit()
    finally:
        conn.close()
    lines = [f"## Round {round_no}（Agent 提问）", ""]
    for i, q in enumerate(clean, 1):
        lines.append(f"{i}. [{q['dimension']} · {q['dimension_label']}] {q['question']}")
        for o in q["options"]:
            mark = " (default)" if o == q["default"] else ""
            lines.append(f"   - {o}{mark}")
    _append_grill_doc(project, req, "\n".join(lines))
    _set_req(data_dir, requirement_id, grill_rounds=round_no)
    _event(data_dir, req["project_id"], "grill.questions", {"requirement_id": requirement_id, "round": round_no, "count": len(clean)})
    return {"round": round_no, "questions": clean, "rounds_used": round_no, "max_rounds": GRILL_MAX_ROUNDS, "missing": state["missing"]}


def answer_grill(data_dir, requirement_id: str, body: dict) -> dict:
    req = get_requirement(data_dir, requirement_id)
    if req["stage"] != "grill":
        raise AppError(400, "INVALID_STAGE", f"当前阶段 stage={req['stage']} 不允许提交 Grill 回答")
    try:
        round_no = int(body.get("round"))
    except (TypeError, ValueError):
        raise AppError(400, "INVALID_ROUND", "round 必填且为数字")
    rows = _grill_rows(data_dir, requirement_id)
    row = next((r for r in rows if r["round"] == round_no), None)
    if not row:
        raise AppError(400, "ROUND_NOT_FOUND", f"Grill 第 {round_no} 轮不存在")
    answers = body.get("answers")
    if not isinstance(answers, list) or not answers:
        raise AppError(400, "ANSWERS_REQUIRED", "answers 必须是非空数组 [{dimension, answer}]")
    clean = []
    for a in answers:
        if not isinstance(a, dict):
            raise AppError(400, "INVALID_ANSWER", "answers 元素必须是对象")
        dim = a.get("dimension")
        if dim not in DIMENSION_KEYS:
            raise AppError(400, "INVALID_DIMENSION", f"dimension 必须是 {', '.join(DIMENSION_KEYS)} 之一")
        ans = str(a.get("answer") or "").strip()
        if not ans:
            raise AppError(400, "INVALID_ANSWER", f"维度 {dim} 的 answer 不能为空")
        clean.append({"dimension": dim, "dimension_label": DIM_LABEL[dim], "question": str(a.get("question") or ""), "answer": ans})
    project, _prof, _key = _project_llm(data_dir, req["project_id"])
    payload = dict(row["payload"])
    payload["answers"] = clean
    conn = connect(data_dir)
    try:
        conn.execute("UPDATE rounds SET payload = ?, status = 'answered' WHERE id = ?", (json.dumps(payload, ensure_ascii=False), row["id"]))
        for a in clean:
            conn.execute(
                "INSERT INTO decisions(id, project_id, kind, question, answer, source, created_at) VALUES(?,?,?,?,?,?,?)",
                (f"dec-{os.urandom(4).hex()}", req["project_id"], "grill_answer", f"[{a['dimension']}] {a['question']}".strip(), a["answer"], "user", _now()),
            )
        conn.commit()
    finally:
        conn.close()
    rows2 = _grill_rows(data_dir, requirement_id)
    state = _grill_state(rows2, req)
    covered = state["covered"]
    _set_req(data_dir, requirement_id, grill_dimensions=json.dumps(covered), grill_complete=1 if state["complete"] else 0)
    lines = [f"## Round {round_no}（回答）", ""] + [f"- [{a['dimension']} · {a['dimension_label']}] {a['answer']}" for a in clean]
    _append_grill_doc(project, req, "\n".join(lines))
    _event(data_dir, req["project_id"], "grill.answers", {"requirement_id": requirement_id, "round": round_no, "covered": covered, "complete": state["complete"]})
    if state["complete"]:
        _event(data_dir, req["project_id"], "grill.complete", {"requirement_id": requirement_id})
    return {"round": round_no, "covered": covered, "missing": state["missing"], "complete": state["complete"], "rounds_used": state["rounds_used"], "max_rounds": GRILL_MAX_ROUNDS}


def finish_grill(data_dir, requirement_id: str, body: dict) -> dict:
    req = get_requirement(data_dir, requirement_id)
    if req["stage"] != "grill":
        raise AppError(400, "INVALID_STAGE", f"当前阶段 stage={req['stage']} 不允许 finish Grill")
    rows = _grill_rows(data_dir, requirement_id)
    state = _grill_state(rows, req)
    skip = bool(body.get("skip", False))
    if not state["complete"] and not skip:
        raise AppError(400, "GRILL_INCOMPLETE", f"GrillMe 仍需确认维度：{', '.join(state['missing'])}；可继续提问，或由用户点击“直接生成”(skip=true)")
    project, _, _ = _project_llm(data_dir, req["project_id"])
    _append_grill_doc(project, req, f"## 结束\n\n- complete={state['complete']} skipped={skip} missing={state['missing']}")
    _set_req(data_dir, requirement_id, stage="adr", grill_complete=1 if state["complete"] else 0)
    _event(data_dir, req["project_id"], "grill.finished", {"requirement_id": requirement_id, "complete": state["complete"], "skipped": skip, "missing": state["missing"]})
    return {"requirement_id": requirement_id, "stage": "adr", "complete": state["complete"], "skipped": skip, "missing": state["missing"]}


# ---------- ADR domains draft + human approve ----------


def _slug(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return (s or "decision")[:40].rstrip("-")


def _adr_num_for_domain(data_dir, project_id: str, domain: str) -> int:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT adr_id FROM adrs WHERE project_id = ? AND domain = ?", (project_id, domain)).fetchall()
    finally:
        conn.close()
    nums = [int(r["adr_id"].rsplit("-", 1)[-1]) for r in rows if r["adr_id"].rsplit("-", 1)[-1].isdigit()]
    return (max(nums) if nums else 0) + 1


def _validate_adr_payload(domain: str, d) -> dict:
    if not isinstance(d, dict):
        raise AppError(502, "ADR_DRAFT_INVALID", f"ADR({domain}) 数据格式非法")
    title = str(d.get("title") or "").strip()
    background = str(d.get("background") or "").strip()
    decision = str(d.get("decision") or "").strip()
    candidates = d.get("candidates")
    if not title or not background or not decision:
        raise AppError(502, "ADR_DRAFT_INVALID", f"ADR({domain}) 缺少 title/background/decision")
    if not isinstance(candidates, list) or len(candidates) < 2:
        raise AppError(502, "ADR_DRAFT_INVALID", f"ADR({domain}) 候选方案至少 2 个")
    clean_cands = []
    for c in candidates:
        if not isinstance(c, dict):
            raise AppError(502, "ADR_DRAFT_INVALID", f"ADR({domain}) 候选方案格式非法")
        name = str(c.get("name") or "").strip()
        adopted = bool(c.get("adopted", False))
        reason = str(c.get("reason") or "").strip()
        if not name:
            raise AppError(502, "ADR_DRAFT_INVALID", f"ADR({domain}) 候选方案缺少 name")
        if not adopted and not reason:
            raise AppError(502, "ADR_DRAFT_INVALID", f"ADR({domain}) 被拒方案 {name} 缺少 reason")
        clean_cands.append({"name": name, "summary": str(c.get("summary") or "").strip(), "adopted": adopted, "reason": reason})
    constraints = d.get("constraints") or []
    if isinstance(constraints, str):
        constraints = [constraints]
    return {
        "title": title,
        "background": background,
        "constraints": [str(x) for x in constraints if str(x).strip()],
        "candidates": clean_cands,
        "decision": decision,
        "consequences": str(d.get("consequences") or "待补充").strip(),
        "migration": str(d.get("migration") or "无破坏性变更").strip(),
        "rollback": str(d.get("rollback") or "回滚至上一版本").strip(),
    }


def _render_adr(adr_id: str, domain: str, requirement_id: str, d: dict) -> str:
    cons_lines = [f"- {c}" for c in d["constraints"]] or ["- （无）"]
    lines = [
        "---",
        f'adr: "{adr_id}"',
        f'title: "{d["title"].replace(chr(34), chr(39))}"',
        "status: proposed",
        f"date: {_today()}",
        "deciders: [pending-review]",
        f'related: ["{requirement_id}"]',
        f"domain: {domain}",
        "---",
        "",
        f"# ADR-{adr_id}：{d['title']}",
        "",
        "## 背景与问题",
        "",
        d["background"],
        "",
        "## 约束",
        "",
        *cons_lines,
        "",
        "## 候选方案",
        "",
    ]
    for i, c in enumerate(d["candidates"]):
        mark = "（已采纳）" if c["adopted"] else "（被拒）"
        lines += [f"### 方案 {chr(65 + i)}：{c['name']}{mark}", "", f"- 说明：{c['summary'] or '—'}", f"- 结果：{'采纳' if c['adopted'] else '被拒'}"]
        if not c["adopted"]:
            lines.append(f"- 被拒原因：{c['reason']}")
        lines.append("")
    lines += [
        "## 决策",
        "",
        d["decision"],
        "",
        "## 后果",
        "",
        d["consequences"],
        "",
        "## 迁移与兼容",
        "",
        d["migration"],
        "",
        "## 回滚",
        "",
        d["rollback"],
        "",
    ]
    return "\n".join(lines)


def _update_adr_file(local_dir: str, rel: str, status: str, deciders: list[str] | None = None) -> None:
    p = Path(local_dir) / rel
    text = p.read_text(encoding="utf-8")
    text = re.sub(r"^status:\s*.*$", f"status: {status}", text, count=1, flags=re.M)
    if deciders is not None:
        text = re.sub(r"^deciders:\s*.*$", f"deciders: [{', '.join(deciders)}]", text, count=1, flags=re.M)
    p.write_text(text, encoding="utf-8")


def draft_adrs(data_dir, requirement_id: str) -> dict:
    """S3：按域（fe-ui / be-ui / api）草拟 ADR（Proposed）；全部人工 Accepted 后才放行。"""
    req = get_requirement(data_dir, requirement_id)
    if req["stage"] not in ("adr", "adr_review", "adr_approved"):
        raise AppError(400, "INVALID_STAGE", f"当前阶段 stage={req['stage']} 不允许草拟 ADR（需先完成 Grill：stage=adr）")
    existing = _adr_rows(data_dir, requirement_id)
    if existing:
        return {"requirement_id": requirement_id, "adrs": _public_adrs(existing), "drafted": False}
    project, prof, key = _project_llm(data_dir, req["project_id"])
    grill_text = _doc_read(project["local_dir"], f"docs/grill/{requirement_id}.md") or ""
    research_text = _doc_read(project["local_dir"], req.get("research_path") or f"docs/research/{requirement_id}.md") or ""
    prompt = (
        "[S3_ADR_DRAFT_JSON] 你是 S3 ADR 起草 Sub-Agent。请按 3 个域（前端 UI = fe-ui、后端 UI = be-ui、API = api）各起草 1 篇 ADR。\n"
        f"需求标题：{req['title']}\n需求内容：\n{req['content']}\n\nGrill 决策：\n{grill_text[:3000]}\n\n调研：\n{research_text[:2000]}\n\n"
        "严格只输出 JSON：对象含 fe-ui / be-ui / api 三个键，每个值："
        '{"title":"...","background":"...","constraints":["..."],"candidates":[{"name":"...","summary":"...","adopted":true|false,"reason":"被拒方案必填原因"}],"decision":"...","consequences":"...","migration":"...","rollback":"..."}'
        "（每个域候选方案 ≥2，且被拒方案必须给出 reason）"
    )
    messages = [{"role": "system", "content": "[S3_ADR_DRAFT_JSON] 只输出 JSON。"}, {"role": "user", "content": prompt}]
    content = _chat(prof, key, messages)
    js = extract_json(content)
    if not isinstance(js, dict):
        raise AppError(502, "ADR_DRAFT_INVALID", "LLM 未返回合法的 ADR JSON 对象")
    out = []
    for domain in ADR_DOMAINS:
        d = _validate_adr_payload(domain, js.get(domain))
        num = _adr_num_for_domain(data_dir, req["project_id"], domain)
        adr_id = f"{domain}-{num:04d}"
        slug = _slug(d["title"])
        rel = f"docs/adr/{adr_id}-{slug}.md"
        _doc_write(project["local_dir"], rel, _render_adr(adr_id, domain, requirement_id, d))
        pk = f"adr-{os.urandom(4).hex()}"
        ts = _now()
        conn = connect(data_dir)
        try:
            conn.execute(
                "INSERT INTO adrs(pk, adr_id, project_id, requirement_id, domain, title, path, status, deciders, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (pk, adr_id, req["project_id"], requirement_id, domain, d["title"], rel, "proposed", "", ts),
            )
            conn.commit()
        finally:
            conn.close()
        _event(data_dir, req["project_id"], "adr.proposed", {"requirement_id": requirement_id, "adr_id": adr_id, "domain": domain, "path": rel})
        out.append({"adr_id": adr_id, "domain": domain, "title": d["title"], "path": rel, "status": "proposed", "deciders": "", "created_at": ts, "accepted_at": None})
    _set_req(data_dir, requirement_id, stage="adr_review")
    _event(data_dir, req["project_id"], "stage.adr_review", {"requirement_id": requirement_id})
    return {"requirement_id": requirement_id, "adrs": out, "drafted": True, "stage": "adr_review"}


def _adr_rows(data_dir, requirement_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM adrs WHERE requirement_id = ? ORDER BY domain, adr_id", (requirement_id,)).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def _public_adrs(rows: list[dict]) -> list[dict]:
    return [
        {
            "adr_id": r["adr_id"],
            "domain": r["domain"],
            "title": r["title"],
            "path": r["path"],
            "status": r["status"],
            "deciders": r["deciders"],
            "created_at": r["created_at"],
            "accepted_at": r["accepted_at"],
        }
        for r in rows
    ]


def _adr_summary(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    rows = _adr_rows(data_dir, requirement_id)
    present = {r["domain"]: r for r in rows}
    missing_domains = [d for d in ADR_DOMAINS if d not in present]
    pending = [r["adr_id"] for r in rows if r["status"] != "accepted"]
    all_accepted = len(missing_domains) == 0 and len(pending) == 0 and len(rows) > 0
    return {"requirement_id": requirement_id, "stage": req["stage"], "required_domains": list(ADR_DOMAINS), "adrs": _public_adrs(rows), "missing_domains": missing_domains, "pending": pending, "all_accepted": all_accepted}


def list_adrs(data_dir, requirement_id: str) -> dict:
    get_requirement(data_dir, requirement_id)
    return _adr_summary(data_dir, requirement_id)


def _is_agent_name(name: str) -> bool:
    low = name.lower()
    return any(low == a or low.startswith(a + "-") or low.startswith(a + "_") or low.endswith("-" + a) for a in AGENT_NAMES)


def accept_adr(data_dir, requirement_id: str, adr_id: str, body: dict) -> dict:
    """人工 ADR Approve：需 confirm + 人工姓名（禁止 Agent 名）；全部域 Accepted 后才放行下一阶段。"""
    if body.get("confirm") != "human-reviewed":
        raise AppError(403, "HUMAN_CONFIRM_REQUIRED", '缺少人工确认：confirm 必须为 "human-reviewed"')
    by = str(body.get("by") or "").strip()
    if len(by) < 2:
        raise AppError(400, "HUMAN_NAME_MISSING", "缺少人工姓名 by")
    if _is_agent_name(by):
        raise AppError(403, "AGENT_NAME_REJECTED", f'"{by}" 命中 Agent 名称黑名单，ADR Accepted 必须由人工设置')
    req = get_requirement(data_dir, requirement_id)
    rows = _adr_rows(data_dir, requirement_id)
    row = next((r for r in rows if r["adr_id"] == adr_id), None)
    if not row:
        raise AppError(404, "ADR_NOT_FOUND", f"ADR 不存在：{adr_id}")
    if row["status"] == "accepted":
        raise AppError(400, "ADR_ALREADY_ACCEPTED", f"ADR {adr_id} 已为 accepted")
    project = get_project(data_dir, req["project_id"])
    ts = _now()
    conn = connect(data_dir)
    try:
        conn.execute("UPDATE adrs SET status = 'accepted', deciders = ?, accepted_at = ? WHERE pk = ?", (by, ts, row["pk"]))
        conn.commit()
    finally:
        conn.close()
    _update_adr_file(project["local_dir"], row["path"], "accepted", [by])
    _event(data_dir, req["project_id"], "adr.accepted", {"requirement_id": requirement_id, "adr_id": adr_id, "by": by})
    summary = _adr_summary(data_dir, requirement_id)
    if summary["all_accepted"]:
        _set_req(data_dir, requirement_id, stage="adr_approved", adr_approved_at=ts)
        _event(data_dir, req["project_id"], "adr.approved", {"requirement_id": requirement_id, "approved_at": ts})
        summary["stage"] = "adr_approved"
        summary["adr_approved_at"] = ts
    return {"adr": next(a for a in summary["adrs"] if a["adr_id"] == adr_id), "all_accepted": summary["all_accepted"], "missing_domains": summary["missing_domains"], "pending": summary["pending"], "adrs": summary["adrs"], "stage": summary["stage"], "adr_approved_at": summary.get("adr_approved_at")}
