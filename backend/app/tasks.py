"""任务调度器（M13.2）：Task 创建、Agent 执行、worktree/commit、并发（默认 3）、依赖、重启恢复、Blocking Question。"""

from __future__ import annotations

import json
import os
import threading
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone

from . import gitops
from .agent import TOOL_DEFS, run_agent_loop
from .db import connect
from .errors import AppError
from .llm import chat_completion
from .profiles import find_profile, get_default_profile, get_secret, get_settings
from .projects import get_project
from .sandbox import DEFAULT_SHELL_WHITELIST, Sandbox


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _decode_task(row) -> dict:
    d = dict(row)
    for k in ("depends_on", "files", "allowed_commands"):
        try:
            v = json.loads(d.get(k) or "[]")
            d[k] = v if isinstance(v, list) else []
        except Exception:
            d[k] = []
    d["tdd"] = bool(d.get("tdd"))
    return d


def create_task(data_dir, project_id: str, spec: dict) -> dict:
    project = get_project(data_dir, project_id)  # 404 PROJECT_NOT_FOUND
    title = str(spec.get("title") or "").strip()
    if not title or len(title) > 200:
        raise AppError(400, "INVALID_TASK_TITLE", "title 必填且不超过 200 字符")
    prompt = str(spec.get("prompt") or f"完成任务：{title}").strip()
    files = spec.get("files") or []
    if not isinstance(files, list) or not all(isinstance(f, str) and f.strip() for f in files):
        raise AppError(400, "INVALID_FILES", "files 必须是字符串数组（相对路径/目录/glob）")
    depends_on = spec.get("depends_on") or []
    if not isinstance(depends_on, list) or not all(isinstance(d, str) and d.strip() for d in depends_on):
        raise AppError(400, "INVALID_DEPENDS_ON", "depends_on 必须是 task id 字符串数组")
    allowed_commands = spec.get("allowed_commands")
    if allowed_commands is None:
        allowed_commands = list(DEFAULT_SHELL_WHITELIST)
    if not isinstance(allowed_commands, list) or not all(isinstance(c, str) and c.strip() for c in allowed_commands):
        raise AppError(400, "INVALID_ALLOWED_COMMANDS", "allowed_commands 必须是字符串数组")
    requirement_id = spec.get("requirement_id") or None
    plan_id = spec.get("plan_id") or None
    tdd = 1 if spec.get("tdd") else 0
    test_command = spec.get("test_command")
    if test_command is not None and (not isinstance(test_command, str) or not test_command.strip()):
        raise AppError(400, "INVALID_TEST_COMMAND", "test_command 必须是非空字符串")
    conn = connect(data_dir)
    try:
        for dep in depends_on:
            if not conn.execute("SELECT 1 FROM tasks WHERE id = ? AND project_id = ?", (dep, project_id)).fetchone():
                raise AppError(400, "DEPENDENCY_NOT_FOUND", f"depends_on 引用了不存在的任务：{dep}")
    finally:
        conn.close()
    tid = f"task-{os.urandom(4).hex()}"
    ts = _now()
    conn = connect(data_dir)
    try:
        conn.execute(
            "INSERT INTO tasks(id, project_id, title, prompt, status, branch, worktree_path, depends_on, files, allowed_commands, requirement_id, plan_id, tdd, test_command, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (tid, project_id, title, prompt, "queued", None, None, json.dumps(depends_on), json.dumps(files), json.dumps(allowed_commands), requirement_id, plan_id, tdd, test_command, ts, ts),
        )
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (project_id, "task.created", json.dumps({"task_id": tid, "title": title, "prompt": prompt}, ensure_ascii=False), ts))
        conn.commit()
    finally:
        conn.close()
    return get_task(data_dir, tid)


def _task_row(data_dir, task_id: str):
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        if not row:
            raise AppError(404, "TASK_NOT_FOUND", f"任务不存在：{task_id}")
        return row
    finally:
        conn.close()


def get_task(data_dir, task_id: str) -> dict:
    return _decode_task(_task_row(data_dir, task_id))


def list_tasks(data_dir, project_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        if not conn.execute("SELECT 1 FROM projects WHERE id = ?", (project_id,)).fetchone():
            raise AppError(404, "PROJECT_NOT_FOUND", f"项目不存在：{project_id}")
        rows = conn.execute("SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at, id", (project_id,)).fetchall()
        return [_decode_task(r) for r in rows]
    finally:
        conn.close()


def list_task_runs(data_dir, task_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM task_runs WHERE task_id = ? ORDER BY round", (task_id,)).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def list_decisions(data_dir, project_id: str) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM decisions WHERE project_id = ? ORDER BY created_at, id", (project_id,)).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def _insert_decision(data_dir, project_id: str, kind: str, question: str, answer: str, source: str) -> str:
    did = f"dec-{os.urandom(4).hex()}"
    conn = connect(data_dir)
    try:
        conn.execute("INSERT INTO decisions(id, project_id, kind, question, answer, source, created_at) VALUES(?,?,?,?,?,?,?)", (did, project_id, kind, question, answer, source, _now()))
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (project_id, "decision." + kind, json.dumps({"decision_id": did, "question": question, "answer": answer, "source": source}, ensure_ascii=False), _now()))
        conn.commit()
    finally:
        conn.close()
    return did


def _update_run(data_dir, run_id: str, **fields) -> None:
    if not fields:
        return
    cols = ", ".join(f"{k} = ?" for k in fields)
    conn = connect(data_dir)
    try:
        conn.execute(f"UPDATE task_runs SET {cols} WHERE id = ?", (*fields.values(), run_id))
        conn.commit()
    finally:
        conn.close()


def _update_task_status(data_dir, task_id: str, status: str, **extra) -> None:
    fields = {"status": status, "updated_at": _now(), **extra}
    cols = ", ".join(f"{k} = ?" for k in fields)
    conn = connect(data_dir)
    try:
        conn.execute(f"UPDATE tasks SET {cols} WHERE id = ?", (*fields.values(), task_id))
        conn.commit()
    finally:
        conn.close()


def _event(data_dir, project_id: str, type_: str, payload: dict) -> None:
    conn = connect(data_dir)
    try:
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (project_id, type_, json.dumps(payload, ensure_ascii=False), _now()))
        conn.commit()
    finally:
        conn.close()


def _resolve_task_profile(data_dir, project: dict, profile_id: str | None):
    pid = profile_id or project.get("llm_profile_id")
    prof = None
    if pid:
        prof = find_profile(data_dir, pid)
    if not prof:
        prof = get_default_profile(data_dir)
    if not prof:
        raise AppError(400, "LLM_PROFILE_REQUIRED", "未配置 LLM 接口（settings → llm profile）")
    return prof


def _agent_messages(task: dict, worktree: str) -> list[dict]:
    files = task.get("files") or []
    system = (
        "你是 Code Agent Platform 的编码 Sub-Agent（M13.2）。你只能通过提供的工具操作当前 worktree。\n"
        f"- 写入/编辑仅限 Task files 白名单：{', '.join(files) or '（空，禁止写文件）'}\n"
        "- 禁止执行 git 命令（分支/worktree/commit 由调度器负责）；shell 仅允许白名单前缀命令（测试/构建/lint）。\n"
        "- 若遇到无法从已确认 PRD 推断的决策，调用 blocking_question 请求人工裁决；能从 PRD 推断时同时提供 inferred_answer 与 inferred_from。\n"
        "- 完成后直接给出最终文本回复（不再调用工具）。"
    )
    user = f"Task: {task['title']}\nTask ID: {task['id']}\nFiles: {json.dumps(files)}\nWorktree: {worktree}\n\n任务说明：\n{task.get('prompt') or task['title']}"
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def run_task(data_dir, project_id: str, task_id: str, *, cancel_event: threading.Event | None = None, max_steps: int = 8, profile_id: str | None = None) -> dict:
    """执行单个 Task（从头执行：重置 worktree、全新消息序列、新 run 轮次）。"""
    project = get_project(data_dir, project_id)
    task = get_task(data_dir, task_id)
    if task["project_id"] != project_id:
        raise AppError(400, "TASK_PROJECT_MISMATCH", "task 不属于该项目")
    if task["status"] == "succeeded":
        raise AppError(400, "TASK_ALREADY_SUCCEEDED", "Task 已完成（如需重跑请新建 task 或先标记 pending）")
    prof = _resolve_task_profile(data_dir, project, profile_id)
    api_key = get_secret(data_dir, prof["id"])

    wt_info = gitops.ensure_worktree(project["local_dir"], task_id, task["title"])
    worktree = wt_info["worktree"]
    branch = wt_info["branch"]

    conn = connect(data_dir)
    try:
        rounds = [r["round"] for r in conn.execute("SELECT round FROM task_runs WHERE task_id = ?", (task_id,)).fetchall()]
        round_no = (max(rounds) if rounds else 0) + 1
    finally:
        conn.close()
    run_id = f"run-{os.urandom(4).hex()}"
    ts = _now()
    conn = connect(data_dir)
    try:
        conn.execute("INSERT INTO task_runs(id, task_id, round, status, started_at) VALUES(?,?,?,?,?)", (run_id, task_id, round_no, "running", ts))
        conn.commit()
    finally:
        conn.close()
    _update_task_status(data_dir, task_id, "running", branch=branch, worktree_path=worktree)
    _event(data_dir, project_id, "task.started", {"task_id": task_id, "run_id": run_id, "branch": branch, "worktree": worktree})

    sandbox = Sandbox(worktree, files_whitelist=task.get("files") or [], allowed_commands=task.get("allowed_commands") or None)
    decided_ids: list[str] = []

    def handle_blocking(args):
        q = str(args.get("question") or "")
        inferred = str(args.get("inferred_answer") or "").strip()
        inferred_from = str(args.get("inferred_from") or "").strip()
        if inferred and inferred_from:
            did = _insert_decision(data_dir, project_id, "resolved_decision", q, inferred, "agent_inferred")
            decided_ids.append(did)
            return {"resolved": True, "answer": inferred, "decision_id": did}
        did = _insert_decision(data_dir, project_id, "blocking_question", q, "", "pending_human")
        decided_ids.append(did)
        return {"resolved": False, "decision_id": did}

    def chat(msgs, tools):
        use_tools = TOOL_DEFS if (tools and bool(prof.get("supports_tools", 1))) else None
        return chat_completion(prof["base_url"], api_key, prof["model"], msgs, tools=use_tools, timeout=60)

    result = run_agent_loop(chat, sandbox, _agent_messages(task, worktree), tools=TOOL_DEFS, max_steps=max_steps, cancel_event=cancel_event, handle_blocking=handle_blocking)

    for v in sandbox.violations:
        _event(data_dir, project_id, "sandbox.violation", {"task_id": task_id, "run_id": run_id, **v})

    commit_sha = None
    if result["status"] == "done":
        ci = gitops.commit_worktree(worktree, f"task {task_id}: {task['title']}")
        commit_sha = ci.get("commit")
        run_status, task_status = "succeeded", "succeeded"
        output = result.get("content") or ""
        _event(data_dir, project_id, "task.completed", {"task_id": task_id, "run_id": run_id, "commit": commit_sha, "committed": ci.get("committed")})
    elif result["status"] == "blocked":
        run_status, task_status = "blocked", "blocked"
        output = json.dumps({"question": result.get("question"), "options": result.get("options") or []}, ensure_ascii=False)
        _event(data_dir, project_id, "task.blocked", {"task_id": task_id, "run_id": run_id, "question": result.get("question")})
    elif result["status"] == "cancelled":
        run_status, task_status = "cancelled", "cancelled"
        output = "cancelled"
        _event(data_dir, project_id, "task.cancelled", {"task_id": task_id, "run_id": run_id})
    else:
        run_status, task_status = "failed", "failed"
        output = result.get("error") or "failed"
        _event(data_dir, project_id, "task.failed", {"task_id": task_id, "run_id": run_id, "error": output})

    _update_run(data_dir, run_id, status=run_status, commit_sha=commit_sha, output=output[:20000] if output else "", ended_at=_now())
    _update_task_status(data_dir, task_id, task_status)
    return {
        "task_id": task_id,
        "run_id": run_id,
        "round": round_no,
        "status": task_status,
        "run_status": run_status,
        "output": output,
        "commit": commit_sha,
        "branch": branch,
        "worktree": worktree,
        "violations": list(sandbox.violations),
        "steps": result.get("steps"),
        "decisions": decided_ids,
    }



def _red_green_json(ok: bool, exit_code, output: str, commit: str | None, files: list[str]) -> str:
    return json.dumps({"ok": ok, "exit_code": exit_code, "output": output[:4000], "commit": commit, "files": files, "at": _now()}, ensure_ascii=False)


def _changed_files(worktree: str) -> list[str]:
    import subprocess
    r = subprocess.run(["git", "status", "--porcelain"], cwd=worktree, capture_output=True, text=True)
    files: list[str] = []
    for line in (r.stdout or "").splitlines():
        path = line[3:].strip() if len(line) > 3 else ""
        if " -> " in path:
            path = path.split(" -> ", 1)[1]
        if path:
            files.append(path.strip('"'))
    return files


def run_tdd_task(data_dir, project_id: str, task_id: str, *, cancel_event: threading.Event | None = None, max_steps: int = 8, profile_id: str | None = None) -> dict:
    """M14.3 TDD Task：RED 阶段（仅写测试→运行测试必须失败→提交 red）+ GREEN 阶段（冻结测试文件，仅实现→测试必须全绿→提交 green）。"""
    project = get_project(data_dir, project_id)
    task = get_task(data_dir, task_id)
    if task["project_id"] != project_id:
        raise AppError(400, "TASK_PROJECT_MISMATCH", "task 不属于该项目")
    if task["status"] == "succeeded":
        raise AppError(400, "TASK_ALREADY_SUCCEEDED", "Task 已完成")
    test_command = task.get("test_command")
    if not test_command:
        raise AppError(400, "TEST_COMMAND_REQUIRED", "TDD Task 必须提供 test_command")
    prof = _resolve_task_profile(data_dir, project, profile_id)
    api_key = get_secret(data_dir, prof["id"])
    wt_info = gitops.ensure_worktree(project["local_dir"], task_id, task["title"])
    worktree, branch = wt_info["worktree"], wt_info["branch"]
    conn = connect(data_dir)
    try:
        rounds = [r["round"] for r in conn.execute("SELECT round FROM task_runs WHERE task_id = ?", (task_id,)).fetchall()]
        round_no = (max(rounds) if rounds else 0) + 1
    finally:
        conn.close()
    run_id = f"run-{os.urandom(4).hex()}"
    conn = connect(data_dir)
    try:
        conn.execute("INSERT INTO task_runs(id, task_id, round, status, started_at) VALUES(?,?,?,?,?)", (run_id, task_id, round_no, "running", _now()))
        conn.commit()
    finally:
        conn.close()
    _update_task_status(data_dir, task_id, "running", branch=branch, worktree_path=worktree)
    _event(data_dir, project_id, "task.started", {"task_id": task_id, "run_id": run_id, "branch": branch, "worktree": worktree, "tdd": True})

    def chat(msgs, tools):
        use_tools = TOOL_DEFS if (tools and bool(prof.get("supports_tools", 1))) else None
        return chat_completion(prof["base_url"], api_key, prof["model"], msgs, tools=use_tools, timeout=60)

    files = task.get("files") or []
    allowed = task.get("allowed_commands") or None
    red_tests = None
    green_tests = None

    def fail(code: str, detail: str, red=None, green=None, output_extra: str = ""):
        out = json.dumps({"code": code, "error": detail, "output": output_extra[:4000]}, ensure_ascii=False)
        _update_run(data_dir, run_id, status="failed", output=out[:20000], red_tests=red, green_tests=green, ended_at=_now())
        _update_task_status(data_dir, task_id, "failed")
        _event(data_dir, project_id, "task.failed", {"task_id": task_id, "run_id": run_id, "code": code, "error": detail})
        return {"task_id": task_id, "run_id": run_id, "round": round_no, "status": "failed", "run_status": "failed", "code": code, "output": detail, "commit": None, "branch": branch, "worktree": worktree, "violations": [], "red_tests": red, "green_tests": green}

    # ---- RED 阶段 ----
    red_sandbox = Sandbox(worktree, files_whitelist=files, allowed_commands=allowed)
    red_msgs = [
        {"role": "system", "content": (
            "[TDD_RED] 你是 TDD RED 阶段 Sub-Agent。仅允许在 Test files 白名单内编写/修改测试文件，禁止实现功能代码，禁止执行 git。\n"
            "- 必须写出失败测试（运行测试命令应当失败）；完成后直接最终回复。\n"
            f"- Test files 白名单：{', '.join(files) or '（空）'}\n"
            f"- 测试命令：{test_command}\n"
            "- shell 仅允许白名单前缀命令。"
        )},
        {"role": "user", "content": f"Task: {task['title']}\nTask ID: {task_id}\nFiles: {json.dumps(files)}\nWorktree: {worktree}\n测试命令: {test_command}\n\n任务说明：\n{task.get('prompt') or task['title']}\n\n请先只编写失败测试。"},
    ]
    red_result = run_agent_loop(chat, red_sandbox, red_msgs, tools=TOOL_DEFS, max_steps=max_steps, cancel_event=cancel_event)
    for v in red_sandbox.violations:
        _event(data_dir, project_id, "sandbox.violation", {"task_id": task_id, "run_id": run_id, "phase": "red", **v})
    if red_result["status"] != "done":
        if red_result["status"] == "cancelled":
            _update_run(data_dir, run_id, status="cancelled", output="cancelled", ended_at=_now())
            _update_task_status(data_dir, task_id, "cancelled")
            _event(data_dir, project_id, "task.cancelled", {"task_id": task_id, "run_id": run_id})
            return {"task_id": task_id, "run_id": run_id, "round": round_no, "status": "cancelled", "run_status": "cancelled", "output": "cancelled", "commit": None, "branch": branch, "worktree": worktree, "violations": list(red_sandbox.violations)}
        return fail("TDD_RED_AGENT_FAILED", red_result.get("error") or "red phase agent failed", output_extra=json.dumps(red_result, ensure_ascii=False))
    try:
        t_red = red_sandbox.run_shell(test_command)
    except Exception as exc:
        return fail("TEST_COMMAND_FAILED", f"测试命令执行失败：{exc}")
    red_out = (t_red.get("stdout") or "") + (t_red.get("stderr") or "")
    red_changed = _changed_files(worktree)
    if t_red.get("ok"):
        red_tests = _red_green_json(True, t_red.get("exit_code"), red_out, None, red_changed)
        return fail("TDD_RED_NOT_FAILING", "RED 阶段测试未失败（必须先写失败测试）", red=red_tests)
    if not red_changed:
        red_tests = _red_green_json(False, t_red.get("exit_code"), red_out, None, [])
        return fail("TDD_NO_TESTS", "RED 阶段未新增/修改任何测试文件", red=red_tests)
    red_commit_info = gitops.commit_worktree(worktree, f"task {task_id}: red tests")
    red_commit = red_commit_info.get("commit")
    red_files = _changed_files(worktree)
    # 提交后这些测试文件即冻结；从 git 展示 red commit 变更文件
    import subprocess
    rr = subprocess.run(["git", "show", "--name-only", "--format=", red_commit or "HEAD"], cwd=worktree, capture_output=True, text=True)
    red_files = [x.strip() for x in (rr.stdout or "").splitlines() if x.strip()] or red_changed
    red_tests = _red_green_json(False, t_red.get("exit_code"), red_out, red_commit, red_files)
    _update_run(data_dir, run_id, red_tests=red_tests)
    _event(data_dir, project_id, "tdd.red", {"task_id": task_id, "run_id": run_id, "commit": red_commit, "files": red_files})

    # ---- GREEN 阶段 ----
    frozen = set(red_files)
    green_files = [f for f in files if f not in frozen]
    if not green_files:
        return fail("TDD_NO_IMPL_FILES", "GREEN 阶段没有可写的实现文件（测试文件已冻结）", red=red_tests)
    green_sandbox = Sandbox(worktree, files_whitelist=green_files, allowed_commands=allowed)
    green_msgs = [
        {"role": "system", "content": (
            "[TDD_GREEN] 你是 TDD GREEN 阶段 Sub-Agent。测试文件已冻结（禁止修改）：" + ", ".join(sorted(frozen)) + "\n"
            f"- 仅允许写入实现文件白名单：{', '.join(green_files)}\n"
            "- 禁止执行 git；shell 仅允许白名单前缀命令；完成后直接最终回复。\n"
            f"- 测试命令：{test_command}"
        )},
        {"role": "user", "content": f"Task: {task['title']}\nTask ID: {task_id}\n冻结测试文件: {json.dumps(sorted(frozen))}\n实现文件白名单: {json.dumps(green_files)}\n工作区: {worktree}\n\n任务说明：\n{task.get('prompt') or task['title']}\n\n请实现功能使全部测试通过。\nRED 失败输出：\n{red_out[:2000]}"},
    ]
    green_result = run_agent_loop(chat, green_sandbox, green_msgs, tools=TOOL_DEFS, max_steps=max_steps, cancel_event=cancel_event)
    for v in green_sandbox.violations:
        _event(data_dir, project_id, "sandbox.violation", {"task_id": task_id, "run_id": run_id, "phase": "green", **v})
    if green_result["status"] != "done":
        if green_result["status"] == "cancelled":
            _update_run(data_dir, run_id, status="cancelled", output="cancelled", red_tests=red_tests, ended_at=_now())
            _update_task_status(data_dir, task_id, "cancelled")
            _event(data_dir, project_id, "task.cancelled", {"task_id": task_id, "run_id": run_id})
            return {"task_id": task_id, "run_id": run_id, "round": round_no, "status": "cancelled", "run_status": "cancelled", "output": "cancelled", "commit": None, "branch": branch, "worktree": worktree, "violations": list(green_sandbox.violations)}
        return fail("TDD_GREEN_AGENT_FAILED", green_result.get("error") or "green phase agent failed", red=red_tests, output_extra=json.dumps(green_result, ensure_ascii=False))
    try:
        t_green = green_sandbox.run_shell(test_command)
    except Exception as exc:
        return fail("TEST_COMMAND_FAILED", f"测试命令执行失败：{exc}", red=red_tests)
    green_out = (t_green.get("stdout") or "") + (t_green.get("stderr") or "")
    if not t_green.get("ok"):
        green_tests = _red_green_json(False, t_green.get("exit_code"), green_out, None, [])
        return fail("TDD_GREEN_FAILED", "GREEN 阶段测试未全绿", red=red_tests, green=green_tests, output_extra=green_out)
    green_commit_info = gitops.commit_worktree(worktree, f"task {task_id}: implement")
    green_commit = green_commit_info.get("commit")
    green_tests = _red_green_json(True, t_green.get("exit_code"), green_out, green_commit, _changed_files(worktree))
    output = (green_result.get("content") or "").strip() or "implemented"
    _update_run(data_dir, run_id, status="succeeded", commit_sha=green_commit, output=output[:20000], red_tests=red_tests, green_tests=green_tests, ended_at=_now())
    _update_task_status(data_dir, task_id, "succeeded")
    _event(data_dir, project_id, "tdd.green", {"task_id": task_id, "run_id": run_id, "commit": green_commit})
    _event(data_dir, project_id, "task.completed", {"task_id": task_id, "run_id": run_id, "commit": green_commit, "committed": green_commit_info.get("committed"), "tdd": True})
    return {"task_id": task_id, "run_id": run_id, "round": round_no, "status": "succeeded", "run_status": "succeeded", "output": output, "commit": green_commit, "red_commit": red_commit, "branch": branch, "worktree": worktree, "violations": list(red_sandbox.violations) + list(green_sandbox.violations), "steps": (red_result.get("steps") or 0) + (green_result.get("steps") or 0), "red_tests": red_tests, "green_tests": green_tests}

def recover_interrupted(data_dir) -> dict:
    """服务重启恢复：把运行中的 task_runs 标为 interrupted、对应任务标为 interrupted；
    已完成（succeeded）的任务保持不变。返回被中断的 run/task 列表。"""
    ts = _now()
    conn = connect(data_dir)
    try:
        runs = conn.execute("SELECT id, task_id FROM task_runs WHERE status = 'running'").fetchall()
        run_ids = [r["id"] for r in runs]
        task_ids = sorted({r["task_id"] for r in runs})
        for rid in run_ids:
            conn.execute("UPDATE task_runs SET status = 'interrupted', ended_at = ? WHERE id = ?", (ts, rid))
        # 运行中但缺 run 记录的任务也一并中断
        rows = conn.execute("SELECT id FROM tasks WHERE status = 'running'").fetchall()
        extra = [r["id"] for r in rows if r["id"] not in task_ids]
        all_task_ids = sorted(set(task_ids) | set(extra))
        for tid in all_task_ids:
            conn.execute("UPDATE tasks SET status = 'interrupted', updated_at = ? WHERE id = ? AND status = 'running'", (ts, tid))
        conn.commit()
    finally:
        conn.close()
    for tid in all_task_ids:
        _event(data_dir, None, "task.interrupted", {"task_id": tid, "recovered_at": ts})
    return {"interrupted_runs": run_ids, "interrupted_tasks": all_task_ids}


class TaskScheduler:
    """按依赖图调度 Task：并行上限默认取 settings.max_concurrency（默认 3）。"""

    def __init__(self, data_dir, max_concurrency: int | None = None):
        self.data_dir = data_dir
        settings = get_settings(data_dir)
        mc = max_concurrency if max_concurrency is not None else int(settings.get("max_concurrency") or 3)
        self.max_concurrency = max(1, int(mc))

    def run_batch(self, project_id: str, task_ids: list[str] | None = None, include_statuses: tuple[str, ...] = ("queued",), max_steps: int = 8) -> dict:
        all_tasks = list_tasks(self.data_dir, project_id)
        selected = [t for t in all_tasks if (task_ids is None or t["id"] in task_ids) and t["status"] in include_statuses]
        status = {t["id"]: t["status"] for t in all_tasks}
        pending = {t["id"]: t for t in selected}
        results: dict[str, dict] = {}
        skipped: list[dict] = []
        futures: dict = {}

        def deps_ok(t):
            return all(status.get(d) == "succeeded" for d in t.get("depends_on") or [])

        def dep_blocked(t):
            for d in t.get("depends_on") or []:
                if status.get(d) in ("failed", "blocked", "cancelled", "skipped"):
                    return d
            return None

        with ThreadPoolExecutor(max_workers=self.max_concurrency) as pool:
            while pending or futures:
                # 依赖失败 → 跳过
                for tid in list(pending.keys()):
                    t = pending[tid]
                    bad = dep_blocked(t)
                    if bad:
                        pending.pop(tid)
                        status[tid] = "skipped"
                        skipped.append({"task_id": tid, "reason": f"dependency {bad} not succeeded"})
                        _update_task_status(self.data_dir, tid, "skipped")
                        _event(self.data_dir, project_id, "task.skipped", {"task_id": tid, "reason": f"dependency {bad}"})
                # 提交就绪任务（最多填满并发槽）
                ready = [t for t in pending.values() if deps_ok(t)]
                for t in ready:
                    if len(futures) >= self.max_concurrency:
                        break
                    pending.pop(t["id"])
                    status[t["id"]] = "running"
                    runner = run_tdd_task if t.get("tdd") else run_task
                    fut = pool.submit(runner, self.data_dir, project_id, t["id"], max_steps=max_steps)
                    futures[fut] = t["id"]
                if not futures:
                    # 无可运行且仍有 pending → 依赖环或不可满足
                    for tid in list(pending.keys()):
                        status[tid] = "skipped"
                        skipped.append({"task_id": tid, "reason": "dependency cycle/unmet"})
                        pending.pop(tid)
                    break
                done, _ = wait(list(futures.keys()), return_when=FIRST_COMPLETED)
                for fut in done:
                    tid = futures.pop(fut)
                    try:
                        r = fut.result()
                        results[tid] = r
                        status[tid] = r["status"]
                    except Exception as e:  # noqa: BLE001
                        results[tid] = {"task_id": tid, "status": "failed", "error": str(e)}
                        status[tid] = "failed"
        return {"project_id": project_id, "max_concurrency": self.max_concurrency, "results": results, "skipped": skipped, "statuses": status}

    def resume_interrupted(self, project_id: str, max_steps: int = 8) -> dict:
        """从头重跑 interrupted/pending/queued 的任务（已完成任务不动）。"""
        return self.run_batch(project_id, include_statuses=("interrupted", "pending", "queued"), max_steps=max_steps)
