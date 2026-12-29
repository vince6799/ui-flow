"""M14.3 full-dev S8–S10：Coding Plan（YAML 依赖图）→ TDD Build（red→green 机读门禁）→ 全新 Sub-Agent Code Review↔修复（≤3 轮/升级）→ 开发报告 + 人工验收。"""

from __future__ import annotations

import json
import os
import re
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path

import yaml

from . import gitops
from .agent import TOOL_DEFS, run_agent_loop
from .db import connect
from .errors import AppError
from .full_dev import (
    _accepted_adrs_summary,
    _add_decision,
    _adr_rows,
    _chat,
    _decisions_for,
    _doc_read,
    _doc_write,
    _event,
    _project_llm,
    _require_human,
    _require_stage,
    _round_rows,
    _set_req,
    _spec_path,
    extract_json,
    get_requirement,
    is_file,
)
from .llm import chat_completion, sanitize_error
from .profiles import get_secret
from .projects import get_project
from .sandbox import Sandbox
from .tasks import TaskScheduler, _decode_task, _resolve_task_profile, _update_run, _update_task_status, create_task, get_task

CODE_REVIEW_MAX_ROUNDS = 3
PLAN_TASK_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _decode_req_tasks(data_dir, requirement_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM tasks WHERE requirement_id = ? ORDER BY created_at, id", (requirement_id,)).fetchall()
    finally:
        conn.close()
    return [_decode_task(r) for r in rows]


def _runs(data_dir, task_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM task_runs WHERE task_id = ? ORDER BY round", (task_id,)).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def _json_rounds(data_dir, requirement_id: str, stages: list[str]) -> list[dict]:
    out = []
    conn = connect(data_dir)
    try:
        ph = ",".join("?" for _ in stages)
        rows = conn.execute(f"SELECT * FROM rounds WHERE stage IN ({ph}) ORDER BY created_at, round", (*stages,)).fetchall()
    finally:
        conn.close()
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


# ---------- Coding Plan ----------

def parse_coding_plan(md_text: str) -> list[dict]:
    """解析 Markdown 内 ```yaml 代码块，校验任务字段、依赖图（存在性/无环）与测试命令白名单。"""
    m = re.search(r"```yaml\s*\n(.*?)```", md_text or "", re.S)
    if not m:
        raise AppError(502, "CODING_PLAN_INVALID", "Coding Plan 缺少 yaml 代码块")
    try:
        data = yaml.safe_load(m.group(1))
    except Exception as exc:
        raise AppError(502, "CODING_PLAN_INVALID", f"Coding Plan YAML 解析失败：{exc}")
    if not isinstance(data, dict) or not isinstance(data.get("tasks"), list) or not data["tasks"]:
        raise AppError(502, "CODING_PLAN_INVALID", "Coding Plan YAML 必须包含非空 tasks 列表")
    tasks: list[dict] = []
    seen: set[str] = set()
    for raw in data["tasks"]:
        if not isinstance(raw, dict):
            raise AppError(502, "CODING_PLAN_INVALID", "每个 task 必须是 mapping")
        tid = str(raw.get("id") or "").strip()
        if not PLAN_TASK_ID_RE.match(tid):
            raise AppError(502, "CODING_PLAN_INVALID", f"task id 非法：{tid!r}")
        if tid in seen:
            raise AppError(502, "CODING_PLAN_INVALID", f"task id 重复：{tid}")
        seen.add(tid)
        title = str(raw.get("title") or "").strip()
        if not title:
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} 缺少 title")
        prompt = str(raw.get("prompt") or "").strip()
        deps = raw.get("depends_on") or []
        if not isinstance(deps, list) or not all(isinstance(d, str) and d.strip() for d in deps):
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} depends_on 必须是字符串数组")
        files = raw.get("files") or []
        if not isinstance(files, list) or not files or not all(isinstance(f, str) and f.strip() for f in files):
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} files 必须是非空字符串数组")
        acceptance = raw.get("acceptance") or []
        if not isinstance(acceptance, list) or not all(isinstance(a, str) and a.strip() for a in acceptance):
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} acceptance 必须是字符串数组")
        test_command = str(raw.get("test_command") or "").strip()
        if not test_command:
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} 缺少 test_command")
        allowed = raw.get("allowed_commands")
        if allowed is None:
            allowed = [test_command]
        if not isinstance(allowed, list) or not allowed or not all(isinstance(c, str) and c.strip() for c in allowed):
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} allowed_commands 必须是非空字符串数组")
        cmd_tokens = test_command.split()
        if not any(c.strip().split() and cmd_tokens[: len(c.strip().split())] == c.strip().split() for c in allowed):
            raise AppError(502, "CODING_PLAN_INVALID", f"task {tid} 的 test_command 不在 allowed_commands 前缀白名单内")
        tasks.append({
            "id": tid,
            "title": title,
            "prompt": prompt or f"完成任务：{title}",
            "depends_on": list(dict.fromkeys(deps)),
            "files": list(dict.fromkeys(files)),
            "acceptance": acceptance,
            "test_command": test_command,
            "allowed_commands": allowed,
        })
    ids = {t["id"] for t in tasks}
    for t in tasks:
        for d in t["depends_on"]:
            if d not in ids:
                raise AppError(502, "CODING_PLAN_INVALID", f"task {t['id']} depends_on 引用了不存在的 task：{d}")
            if d == t["id"]:
                raise AppError(502, "CODING_PLAN_INVALID", f"task {t['id']} 不能依赖自身")
    # 环检测 DFS
    state: dict[str, int] = {}

    def visit(nid: str):
        state[nid] = 1
        for d in next(x["depends_on"] for x in tasks if x["id"] == nid):
            if state.get(d) == 1:
                raise AppError(502, "CODING_PLAN_INVALID", f"Coding Plan 依赖图存在环：{nid} → {d}")
            if state.get(d) is None:
                visit(d)
        state[nid] = 2

    for t in tasks:
        if state.get(t["id"]) is None:
            visit(t["id"])
    return tasks


def _plan_path(requirement_id: str) -> str:
    return f"docs/coding-plan/{requirement_id}.md"


def generate_coding_plan(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    _require_stage(req, ["spec_approved", "coding_plan_ready"], "生成 Coding Plan（需先完成人工 Spec Approve）")
    project, prof, key = _project_llm(data_dir, req["project_id"])
    spec_text = _doc_read(project["local_dir"], req.get("spec_path") or _spec_path(requirement_id)) or ""
    decisions = _decisions_for(data_dir, requirement_id, "next_decision")
    decision = decisions[-1]["answer"] if decisions else ""
    prompt = (
        f"[S8_CODING_PLAN_JSON] 你是 S8 Coding Plan Sub-Agent。根据已批准的 Spec 与 ADR，输出 Coding Plan Markdown，其中必须含一个 ```yaml 代码块：\n"
        "tasks:\n  - id: <kebab-id>\n    title: ...\n    prompt: ...\n    depends_on: [<id>...]\n    files: [相对路径...]\n    acceptance: [...]\n    test_command: <测试命令>\n    allowed_commands: [<shell 白名单前缀>...]\n"
        "要求：任务可独立验证、files 白名单最小化、依赖图无环、test_command 必须落在 allowed_commands 前缀内、采用 TDD（先写失败测试再实现）。\n\n"
        f"需求标题：{req['title']}\n下一步决定：{decision}\n\nSpec：\n{spec_text}\n\n已批准 ADR：\n{_accepted_adrs_summary(data_dir, requirement_id)}\n"
    )
    content = _chat(prof, key, [{"role": "system", "content": "[S8_CODING_PLAN_JSON] 输出 Markdown，含唯一 yaml 代码块。"}, {"role": "user", "content": prompt}])
    try:
        tasks = parse_coding_plan(content)
    except AppError as exc:
        raise AppError(502, "CODING_PLAN_INVALID", exc.message)
    rel = _plan_path(requirement_id)
    _doc_write(project["local_dir"], rel, content if content.endswith("\n") else content + "\n")
    _set_req(data_dir, requirement_id, stage="coding_plan_ready", updated_at=_now())
    _event(data_dir, req["project_id"], "coding_plan.generated", {"requirement_id": requirement_id, "path": rel, "tasks": [t["id"] for t in tasks]})
    return {"requirement_id": requirement_id, "stage": "coding_plan_ready", "path": rel, "tasks": tasks}


def _build_task_prompt(plan_task: dict) -> str:
    acc = "\n".join(f"- {a}" for a in plan_task.get("acceptance") or []) or "- （无额外验收条目）"
    return (
        f"{plan_task['prompt']}\n\n"
        f"验收标准：\n{acc}\n\n"
        f"TDD 测试命令：{plan_task['test_command']}\n"
        "流程：RED 阶段仅编写失败测试并确认测试失败；GREEN 阶段冻结测试、实现功能并确认测试全绿。"
    )


def start_build(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    _require_stage(req, ["coding_plan_ready"], "启动 TDD Build（需先生成 Coding Plan）")
    project = get_project(data_dir, req["project_id"])
    rel = _plan_path(requirement_id)
    plan_md = _doc_read(project["local_dir"], rel)
    if plan_md is None:
        raise AppError(400, "CODING_PLAN_MISSING", "尚未生成 Coding Plan")
    plan_tasks = parse_coding_plan(plan_md)
    created: dict[str, str] = {}
    for pt in plan_tasks:
        t = create_task(data_dir, req["project_id"], {
            "title": pt["title"],
            "prompt": _build_task_prompt(pt),
            "files": pt["files"],
            "depends_on": [],
            "allowed_commands": pt["allowed_commands"],
            "requirement_id": requirement_id,
            "plan_id": pt["id"],
            "tdd": True,
            "test_command": pt["test_command"],
        })
        created[pt["id"]] = t["id"]
    conn = connect(data_dir)
    try:
        for pt in plan_tasks:
            tid = created[pt["id"]]
            dep_ids = [created[d] for d in pt["depends_on"]]
            conn.execute("UPDATE tasks SET depends_on = ?, updated_at = ? WHERE id = ?", (json.dumps(dep_ids), _now(), tid))
        conn.commit()
    finally:
        conn.close()
    _set_req(data_dir, requirement_id, stage="building", updated_at=_now())
    _event(data_dir, req["project_id"], "build.started", {"requirement_id": requirement_id, "task_ids": list(created.values()), "plan_ids": list(created.keys())})
    scheduler = TaskScheduler(data_dir)
    batch = scheduler.run_batch(req["project_id"], task_ids=list(created.values()), include_statuses=("queued",))
    task_list = _decode_req_tasks(data_dir, requirement_id)
    ok = all(t["status"] == "succeeded" for t in task_list) and not batch.get("skipped")
    stage = "code_review" if ok else "build_failed"
    _set_req(data_dir, requirement_id, stage=stage, updated_at=_now())
    _event(data_dir, req["project_id"], "build.completed" if ok else "build.failed", {"requirement_id": requirement_id, "stage": stage, "results": {k: v.get("status") for k, v in batch.get("results", {}).items()}, "skipped": batch.get("skipped", [])})
    return {"requirement_id": requirement_id, "stage": stage, "plan_path": rel, "task_map": created, "results": batch.get("results", {}), "skipped": batch.get("skipped", []), "tasks": get_build(data_dir, requirement_id)["tasks"]}


def get_build(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    tasks = _decode_req_tasks(data_dir, requirement_id)
    out_tasks = []
    for t in tasks:
        runs = _runs(data_dir, t["id"])
        for r in runs:
            for k in ("red_tests", "green_tests"):
                if isinstance(r.get(k), str) and r[k]:
                    try:
                        r[k] = json.loads(r[k])
                    except Exception:
                        pass
        out_tasks.append({
            "id": t["id"],
            "plan_id": t.get("plan_id"),
            "title": t["title"],
            "status": t["status"],
            "tdd": t.get("tdd"),
            "test_command": t.get("test_command"),
            "files": t.get("files"),
            "depends_on": t.get("depends_on"),
            "branch": t.get("branch"),
            "worktree": t.get("worktree_path"),
            "runs": runs,
        })
    return {
        "requirement_id": requirement_id,
        "stage": req["stage"],
        "plan_path": _plan_path(requirement_id) if req["stage"] not in ("spec_approved",) else None,
        "tasks": out_tasks,
    }


# ---------- Code Review ----------

def _validate_code_findings(js) -> list[dict]:
    if not isinstance(js, dict) or not isinstance(js.get("findings"), list):
        raise AppError(502, "CODE_REVIEW_INVALID", 'Code Review 输出非法：需要 JSON {"findings":[...]}')
    out: list[dict] = []
    for i, f in enumerate(js["findings"]):
        if not isinstance(f, dict):
            raise AppError(502, "CODE_REVIEW_INVALID", f"findings[{i}] 必须是对象")
        sev = str(f.get("severity") or "").strip()
        if sev not in ("blocker", "major", "minor"):
            raise AppError(502, "CODE_REVIEW_INVALID", f"findings[{i}].severity 必须为 blocker/major/minor")
        finding = str(f.get("finding") or "").strip()
        if not finding:
            raise AppError(502, "CODE_REVIEW_INVALID", f"findings[{i}].finding 必填")
        out.append({
            "id": str(f.get("id") or f"CF{i + 1}"),
            "severity": sev,
            "file": str(f.get("file") or "").strip(),
            "task_id": str(f.get("task_id") or "").strip(),
            "finding": finding,
            "suggestion": str(f.get("suggestion") or "").strip(),
        })
    return out


def _code_bundle(data_dir, requirement_id: str, tasks: list[dict]) -> str:
    parts: list[str] = []
    budget = 30000
    for t in tasks:
        if t["status"] != "succeeded":
            continue
        runs = [r for r in _runs(data_dir, t["id"]) if r["status"] == "succeeded"]
        commit = runs[-1]["commit_sha"] if runs else None
        wt = t.get("worktree_path")
        parts.append(f"### Task {t.get('plan_id') or t['id']}（{t['title']}）branch={t.get('branch')} commit={commit}")
        if wt:
            for rel in t.get("files") or []:
                p = Path(wt) / rel
                try:
                    if p.is_file() and p.resolve().is_relative_to(Path(wt).resolve()):
                        content = p.read_text(encoding="utf-8", errors="replace")[:4000]
                        parts.append(f"--- {rel} ---\n{content}")
                except Exception:
                    continue
        budget -= sum(len(x) for x in parts[-2:])
        if budget <= 0:
            break
    return "\n".join(parts)[:32000]


def code_review(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    _require_stage(req, ["code_review"], "执行 Code Review")
    project, prof, key = _project_llm(data_dir, req["project_id"])
    prior = _json_rounds(data_dir, requirement_id, ["code_review"])
    round_no = len(prior) + 1
    if round_no > CODE_REVIEW_MAX_ROUNDS:
        _set_req(data_dir, requirement_id, stage="code_review_escalated", updated_at=_now())
        raise AppError(400, "CODE_REVIEW_EXCEEDED", f"Code Review 最多 {CODE_REVIEW_MAX_ROUNDS} 轮，已升级人工裁决")
    tasks = _decode_req_tasks(data_dir, requirement_id)
    bundle = _code_bundle(data_dir, requirement_id, tasks)
    prompt = (
        f"[S9_CODE_REVIEW_JSON] 你是全新的 S9 Code Review Sub-Agent（无作者上下文），第 {round_no}/{CODE_REVIEW_MAX_ROUNDS} 轮。\n"
        "请评审实现与测试：TDD 测试有效性（是否真实验证行为）、files 白名单与安全边界、错误态、可维护性、验收标准覆盖。\n"
        f"需求标题：{req['title']}\n\n代码与测试：\n{bundle}\n\n"
        '严格只输出 JSON：{"findings":[{"id":"CF1","severity":"blocker|major|minor","file":"...","task_id":"...","finding":"...","suggestion":"..."}]}（无问题时 findings 为空数组）'
    )
    messages = [{"role": "system", "content": "[S9_CODE_REVIEW_JSON] 只输出 JSON。"}, {"role": "user", "content": prompt}]
    js = extract_json(_chat(prof, key, messages))
    findings = _validate_code_findings(js)
    blockers = [f for f in findings if f["severity"] == "blocker"]
    rel = f"docs/review/code-r{round_no}.json"
    _doc_write(project["local_dir"], rel, json.dumps({"requirement_id": requirement_id, "round": round_no, "findings": findings, "at": _now()}, ensure_ascii=False, indent=2) + "\n")
    conn = connect(data_dir)
    try:
        conn.execute(
            "INSERT INTO rounds(id, project_id, stage, round, actor, findings_path, payload, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            (f"rnd-{os.urandom(4).hex()}", req["project_id"], "code_review", round_no, "agent", rel, json.dumps({"requirement_id": requirement_id, "findings": findings, "blockers": len(blockers)}, ensure_ascii=False), "findings", _now()),
        )
        conn.commit()
    finally:
        conn.close()
    _event(data_dir, req["project_id"], "code.review", {"requirement_id": requirement_id, "round": round_no, "blockers": len(blockers), "findings": len(findings)})
    if not blockers:
        _set_req(data_dir, requirement_id, stage="report_ready", updated_at=_now())
        _event(data_dir, req["project_id"], "code.review_passed", {"requirement_id": requirement_id, "round": round_no})
        return {"round": round_no, "findings": findings, "blockers": 0, "stage": "report_ready", "escalated": False, "path": rel}
    if round_no >= CODE_REVIEW_MAX_ROUNDS:
        _set_req(data_dir, requirement_id, stage="code_review_escalated", updated_at=_now())
        _event(data_dir, req["project_id"], "code.review_escalated", {"requirement_id": requirement_id, "round": round_no, "blockers": len(blockers)})
        return {"round": round_no, "findings": findings, "blockers": len(blockers), "stage": "code_review_escalated", "escalated": True, "path": rel}
    _set_req(data_dir, requirement_id, stage="code_fix_required", updated_at=_now())
    return {"round": round_no, "findings": findings, "blockers": len(blockers), "stage": "code_fix_required", "escalated": False, "path": rel}


def fix_code_review(data_dir, requirement_id: str) -> dict:
    """S9 修复：针对最新一轮 blocker findings 修改实现（冻结 TDD 测试文件），修后必须重跑测试全绿并提交。"""
    req = get_requirement(data_dir, requirement_id)
    _require_stage(req, ["code_fix_required"], "修复 Code Review findings（当前无需修复）")
    rounds = _json_rounds(data_dir, requirement_id, ["code_review"])
    if not rounds:
        raise AppError(400, "NO_REVIEW_ROUNDS", "尚无 Code Review 记录")
    last = rounds[-1]
    findings = last["payload"].get("findings") or []
    blockers = [f for f in findings if f["severity"] == "blocker"]
    tasks = [t for t in _decode_req_tasks(data_dir, requirement_id) if t["status"] == "succeeded"]
    if not tasks:
        raise AppError(400, "NO_SUCCEEDED_TASKS", "没有可修复的已完成 Task")
    project = get_project(data_dir, req["project_id"])
    prof = None
    api_key = None
    fixed: list[dict] = []
    for task in tasks:
        tprof = _resolve_task_profile(data_dir, project, None)
        key = get_secret(data_dir, tprof["id"])
        worktree = task.get("worktree_path")
        if not worktree:
            continue
        runs = _runs(data_dir, task["id"])
        # 冻结 RED 测试文件：从最近一次带 red_tests 的 run 取 files
        frozen: set[str] = set()
        for r in runs:
            if r.get("red_tests"):
                try:
                    rt = json.loads(r["red_tests"])
                    frozen |= set(rt.get("files") or [])
                except Exception:
                    pass
        files = task.get("files") or []
        allowed_files = [f for f in files if f not in frozen] or files
        test_command = task.get("test_command")
        if not test_command:
            raise AppError(400, "TEST_COMMAND_REQUIRED", "Task 缺少 test_command")
        conn = connect(data_dir)
        try:
            rounds_no = [x["round"] for x in conn.execute("SELECT round FROM task_runs WHERE task_id = ?", (task["id"],)).fetchall()]
            round_no = (max(rounds_no) if rounds_no else 0) + 1
        finally:
            conn.close()
        run_id = f"run-{os.urandom(4).hex()}"
        conn = connect(data_dir)
        try:
            conn.execute("INSERT INTO task_runs(id, task_id, round, status, started_at) VALUES(?,?,?,?,?)", (run_id, task["id"], round_no, "running", _now()))
            conn.commit()
        finally:
            conn.close()
        sandbox = Sandbox(worktree, files_whitelist=allowed_files, allowed_commands=task.get("allowed_commands") or None)

        def chat(msgs, tools):
            use_tools = TOOL_DEFS if (tools and bool(tprof.get("supports_tools", 1))) else None
            return chat_completion(tprof["base_url"], key, tprof["model"], msgs, tools=use_tools, timeout=60)

        msgs = [
            {"role": "system", "content": (
                "[S9_CODE_FIX] 你是 S9 Code Review 修复 Sub-Agent。根据 blocker findings 修复实现代码。\n"
                f"- 可写文件白名单（TDD 测试文件已冻结）：{', '.join(allowed_files) or '（空）'}\n"
                "- 禁止执行 git；shell 仅允许白名单前缀命令；完成后直接最终回复。\n"
                f"- 修复后必须保证测试命令全绿：{test_command}"
            )},
            {"role": "user", "content": f"Task: {task['title']}\nTask ID: {task['id']}\n冻结测试文件: {json.dumps(sorted(frozen))}\n可写文件: {json.dumps(allowed_files)}\n工作区: {worktree}\n\n待修复 blockers：\n{json.dumps(blockers, ensure_ascii=False, indent=2)}\n\n测试命令: {test_command}"},
        ]
        res = run_agent_loop(chat, sandbox, msgs, tools=TOOL_DEFS, max_steps=8)
        for v in sandbox.violations:
            _event(data_dir, req["project_id"], "sandbox.violation", {"task_id": task["id"], "run_id": run_id, "phase": "code_fix", **v})
        if res["status"] != "done":
            err = res.get("error") or "fix agent failed"
            _update_run(data_dir, run_id, status="failed", output=err[:20000], ended_at=_now())
            _event(data_dir, req["project_id"], "task.failed", {"task_id": task["id"], "run_id": run_id, "code": "CODE_FIX_AGENT_FAILED", "error": err})
            raise AppError(400, "CODE_FIX_AGENT_FAILED", f"Code Review 修复 Agent 未完成：{err}")
        try:
            t_res = sandbox.run_shell(test_command)
        except Exception as exc:
            _update_run(data_dir, run_id, status="failed", output=f"test command error: {exc}"[:20000], ended_at=_now())
            raise AppError(400, "CODE_FIX_TESTS_FAILED", f"修复后测试命令执行失败：{exc}")
        out = (t_res.get("stdout") or "") + (t_res.get("stderr") or "")
        green = json.dumps({"ok": bool(t_res.get("ok")), "exit_code": t_res.get("exit_code"), "output": out[:4000], "commit": None, "files": [], "at": _now()}, ensure_ascii=False)
        if not t_res.get("ok"):
            _update_run(data_dir, run_id, status="failed", output=f"tests failed after fix:\n{out}"[:20000], green_tests=green, ended_at=_now())
            _update_task_status(data_dir, task["id"], "failed")
            _event(data_dir, req["project_id"], "task.failed", {"task_id": task["id"], "run_id": run_id, "code": "CODE_FIX_TESTS_FAILED"})
            raise AppError(400, "CODE_FIX_TESTS_FAILED", "修复后测试未通过（必须保持 green）")
        ci = gitops.commit_worktree(worktree, f"task {task['id']}: fix code review round {last['round']}")
        fix_commit = ci.get("commit")
        green = json.dumps({**json.loads(green), "commit": fix_commit}, ensure_ascii=False)
        output = (res.get("content") or "fixed").strip()
        _update_run(data_dir, run_id, status="succeeded", commit_sha=fix_commit, output=output[:20000], green_tests=green, ended_at=_now())
        _event(data_dir, req["project_id"], "code.fix_task", {"task_id": task["id"], "run_id": run_id, "round": round_no, "commit": fix_commit})
        fixed.append({"task_id": task["id"], "run_id": run_id, "commit": fix_commit, "round": round_no})
    _set_req(data_dir, requirement_id, stage="code_review", updated_at=_now())
    _event(data_dir, req["project_id"], "code.fixed", {"requirement_id": requirement_id, "addressed_review_round": last["round"], "tasks": fixed})
    return {"requirement_id": requirement_id, "stage": "code_review", "addressed_review_round": last["round"], "fixed": fixed}


def get_code_reviews(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    rounds = _json_rounds(data_dir, requirement_id, ["code_review"])
    reviews = []
    for r in rounds:
        p = r["payload"]
        reviews.append({"stage": r["stage"], "round": r["round"], "status": r["status"], "actor": r["actor"], "path": r["findings_path"], "at": r["created_at"], "findings": p.get("findings") or [], "blockers": p.get("blockers", 0)})
    return {"requirement_id": requirement_id, "stage": req["stage"], "reviews": reviews, "max_rounds": CODE_REVIEW_MAX_ROUNDS}


# ---------- Report + Acceptance ----------

def _collect_unresolved(data_dir, requirement_id: str, tasks: list[dict]) -> list[dict]:
    unresolved: list[dict] = []
    latest_reviews = _json_rounds(data_dir, requirement_id, ["code_review"])
    if latest_reviews:
        last = latest_reviews[-1]["payload"]
        for f in last.get("findings") or []:
            if f.get("severity") != "blocker":
                continue
            unresolved.append({
                "issue": f["finding"] + (f"（建议：{f['suggestion']}）" if f.get("suggestion") else ""),
                "task": f.get("task_id") or f.get("file") or "—",
                "severity": "blocker",
                "source": f"code-review r{latest_reviews[-1]['round']}",
            })
    for t in tasks:
        if t["status"] != "succeeded":
            runs = _runs(data_dir, t["id"])
            last_run = runs[-1] if runs else {}
            detail = ""
            try:
                parsed = json.loads(last_run.get("output") or "{}")
                detail = f"{parsed.get('code', '')}: {parsed.get('error', '')}".strip(": ")
            except Exception:
                detail = (last_run.get("output") or "")[:200]
            unresolved.append({
                "issue": detail or f"任务状态为 {t['status']}",
                "task": t.get("plan_id") or t["id"],
                "severity": "blocker",
                "source": f"task {t['status']}",
            })
    return unresolved


def generate_report(data_dir, requirement_id: str) -> dict:
    req = get_requirement(data_dir, requirement_id)
    _require_stage(req, ["report_ready", "code_review_escalated", "build_failed"], "生成开发报告（需先完成 Code Review 或升级人工）")
    project = get_project(data_dir, req["project_id"])
    tasks = _decode_req_tasks(data_dir, requirement_id)
    adrs = _adr_rows(data_dir, requirement_id)
    unresolved = _collect_unresolved(data_dir, requirement_id, tasks)
    spec_reviews = _round_rows(data_dir, requirement_id, ["spec_auto_review", "human_spec_review"])
    code_reviews = _json_rounds(data_dir, requirement_id, ["code_review"])
    code_lines = []
    for r in code_reviews:
        p = r["payload"]
        code_lines.append(f"- 第 {r['round']} 轮（{r['created_at']}）：findings {len(p.get('findings') or [])}，blocker {p.get('blockers', 0)}，文件 `{r['findings_path']}`")
    spec_auto = [r for r in spec_reviews if r["stage"] == "spec_auto_review"]
    spec_human = [r for r in spec_reviews if r["stage"] == "human_spec_review"]
    lines: list[str] = []
    lines.append(f"# 开发报告：{req['title']}\n")
    lines.append("## 概览\n")
    lines.append(f"- Requirement：`{requirement_id}`（项目 `{req['project_id']}` / {project['name']}）")
    lines.append(f"- 阶段：`{req['stage']}`；生成时间：{_now()}")
    lines.append(f"- Spec：`{req.get('spec_path') or _spec_path(requirement_id)}`，版本 v{req.get('spec_version')}，人工批准时间 {req.get('spec_approved_at') or '—'}")
    lines.append(f"- Coding Plan：`{_plan_path(requirement_id)}`")
    lines.append("")
    lines.append("## ADR\n")
    lines.append("| ADR | 域 | 标题 | 状态 | 决策人 | 接受时间 |")
    lines.append("|-----|----|------|------|--------|----------|")
    for a in adrs:
        lines.append(f"| {a['adr_id']} | {a['domain']} | {a['title']} | {a['status']} | {a.get('deciders') or '—'} | {a.get('accepted_at') or '—'} |")
    lines.append("")
    lines.append("## Spec Review\n")
    lines.append(f"- 自动 Review 轮次：{len(spec_auto)}（" + "；".join(f"r{r['round']} blocker={r['payload'].get('blockers', 0)}" for r in spec_auto) + "）")
    lines.append(f"- 人工 Review 轮次：{len(spec_human)}" + ("（" + "；".join(f"r{r['round']} {r['payload'].get('classification', '')}" for r in spec_human) + "）" if spec_human else ""))
    lines.append("")
    lines.append("## 任务与提交（TDD）\n")
    lines.append("| Task | 计划 ID | 标题 | 状态 | 分支 | 提交 | 测试证据 |")
    lines.append("|------|---------|------|------|------|------|----------|")
    for t in tasks:
        runs = _runs(data_dir, t["id"])
        ok_runs = [r for r in runs if r["status"] == "succeeded"]
        commit = ok_runs[-1]["commit_sha"] if ok_runs and ok_runs[-1].get("commit_sha") else None
        evidence = []
        for r in runs:
            for k, label in (("red_tests", "red"), ("green_tests", "green")):
                if r.get(k):
                    try:
                        ev = json.loads(r[k]) if isinstance(r[k], str) else r[k]
                        evidence.append(f"r{r['round']}:{label} ok={ev.get('ok')} exit={ev.get('exit_code')}")
                    except Exception:
                        pass
        lines.append(f"| {t['id']} | {t.get('plan_id') or '—'} | {t['title']} | {t['status']} | `{t.get('branch') or '—'}` | `{commit or '—'}` | {'；'.join(evidence) or '—'} |")
    lines.append("")
    lines.append("## Code Review\n")
    lines.extend(code_lines or ["- （无记录）"])
    lines.append("")
    lines.append("## 测试结果\n")
    for t in tasks:
        runs = _runs(data_dir, t["id"])
        lines.append(f"- Task {t.get('plan_id') or t['id']}（{t['status']}）：")
        for r in runs:
            if r.get("red_tests"):
                try:
                    ev = json.loads(r["red_tests"])
                    lines.append(f"  - RED r{r['round']}：ok={ev.get('ok')} exit={ev.get('exit_code')} commit=`{ev.get('commit') or '—'}` files={ev.get('files')}")
                except Exception:
                    pass
            if r.get("green_tests"):
                try:
                    ev = json.loads(r["green_tests"])
                    lines.append(f"  - GREEN r{r['round']}：ok={ev.get('ok')} exit={ev.get('exit_code')} commit=`{ev.get('commit') or '—'}`")
                except Exception:
                    pass
    lines.append("")
    lines.append("## Unresolved Issues\n")
    if unresolved:
        lines.append("| 问题 | 所在 Task | 严重程度 |")
        lines.append("|------|-----------|----------|")
        for u in unresolved:
            issue = str(u["issue"]).replace("|", "\\|").replace("\n", " ")
            lines.append(f"| {issue} | {u['task']} | {u['severity']} |")
    else:
        lines.append("（无）")
    lines.append("")
    rel = f"docs/reports/{requirement_id}.md"
    _doc_write(project["local_dir"], rel, "\n".join(lines) + "\n")
    conn = connect(data_dir)
    try:
        existing = conn.execute("SELECT COALESCE(MAX(round), 0) AS m FROM rounds WHERE stage = 'report'").fetchone()["m"]
        conn.execute(
            "INSERT INTO rounds(id, project_id, stage, round, actor, findings_path, payload, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
            (f"rnd-{os.urandom(4).hex()}", req["project_id"], "report", int(existing) + 1, "agent", rel, json.dumps({"requirement_id": requirement_id, "unresolved": unresolved}, ensure_ascii=False), "done", _now()),
        )
        conn.commit()
    finally:
        conn.close()
    _set_req(data_dir, requirement_id, stage="report_generated", updated_at=_now())
    _event(data_dir, req["project_id"], "report.generated", {"requirement_id": requirement_id, "path": rel, "unresolved": len(unresolved)})
    return {"requirement_id": requirement_id, "stage": "report_generated", "path": rel, "unresolved": unresolved, "tasks": len(tasks)}


def accept_requirement(data_dir, requirement_id: str, body: dict) -> dict:
    """S10 人工最终验收：仅 human + confirm；存在未解决 blocker 时需显式 waive_unresolved=true。"""
    req = get_requirement(data_dir, requirement_id)
    by = _require_human(body)
    _require_stage(req, ["report_generated"], "最终验收（需先生成开发报告）")
    reports = _json_rounds(data_dir, requirement_id, ["report"])
    latest = reports[-1] if reports else None
    unresolved = (latest or {}).get("payload", {}).get("unresolved") or []
    if unresolved and not body.get("waive_unresolved"):
        raise AppError(400, "UNRESOLVED_ISSUES", f"报告仍有 {len(unresolved)} 项未解决；如人工确认接受请传 waive_unresolved=true")
    ts = _now()
    note = str(body.get("note") or "").strip()
    did = _add_decision(data_dir, req["project_id"], requirement_id, "final_acceptance", "最终验收", f"{by} accepted" + (f"（waive {len(unresolved)} unresolved；{note}）" if unresolved else (f"（{note}）" if note else "")), "human")
    _set_req(data_dir, requirement_id, stage="accepted", updated_at=ts)
    _event(data_dir, req["project_id"], "requirements.accepted", {"requirement_id": requirement_id, "by": by, "accepted_at": ts, "unresolved": len(unresolved), "waived": bool(unresolved), "decision_id": did})
    return {"requirement_id": requirement_id, "stage": "accepted", "accepted_at": ts, "by": by, "unresolved_count": len(unresolved), "waived": bool(unresolved), "decision_id": did}
