"""M13.2 测试：Agent Loop（tools/tool_calls/stream/retry）、沙箱、Git 调度、任务执行/取消/重启恢复、并发/依赖、Blocking Question。"""

from __future__ import annotations

import json
import os
import re
import stat
import subprocess
import threading
import time
from pathlib import Path

import pytest

from app import gitops
from app.agent import TOOL_DEFS
from app.db import connect
from app.llm import chat_completion
from app.profiles import add_profile, get_profile
from app.projects import create_project
from app.sandbox import Sandbox, SandboxViolation
from app.tasks import TaskScheduler, create_task, get_task, list_decisions, list_task_runs, recover_interrupted, run_task


def git(cwd, *args, check=True):
    r = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True)
    if check:
        assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def user_text(body) -> str:
    return "\n".join((m.get("content") or "") for m in body.get("messages", []) if m.get("role") == "user")


def tc(name: str, args: dict, id_: str = "call_1"):
    return {"id": id_, "type": "function", "function": {"name": name, "arguments": json.dumps(args, ensure_ascii=False)}}


def write_responder(body):
    """模拟编码 Agent：首轮写文件（从 prompt 解析 write_file:<path>），次轮返回完成；支持 ASK_HARD/ASK_INFER。"""
    msgs = body.get("messages") or []
    last = msgs[-1] if msgs else {}
    text = user_text(body)
    if last.get("role") == "user":
        if "ASK_HARD" in text:
            return {"role": "assistant", "content": "", "tool_calls": [tc("blocking_question", {"question": "用哪种数据库？", "options": ["SQLite", "Postgres"]})]}
        if "ASK_INFER" in text:
            return {"role": "assistant", "content": "", "tool_calls": [tc("blocking_question", {"question": "每页条数？", "inferred_answer": "20", "inferred_from": "PRD §2"})]}
        m = re.search(r"write_file:(\S+)", text)
        path = m.group(1) if m else "src/out.txt"
        return {"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": path, "content": "hello " + path})]}
    return {"role": "assistant", "content": "已完成"}


def setup_project(data_dir, tmp_path, mock_llm, name="demo"):
    from app.errors import AppError

    try:
        add_profile(data_dir, {"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    except AppError as e:
        if e.code != "PROFILE_EXISTS":
            raise
    return create_project(data_dir, {"name": name, "local_dir": str(tmp_path / name)})


# ---------- LLM client ----------


def test_chat_completion_tool_calls_stream_and_retry(mock_llm):
    server = mock_llm["server"]
    # 非流式 + tools/tool_calls
    server.completions = [{"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": "src/a.txt", "content": "x"})]}]
    res = chat_completion(mock_llm["base_url"], "sk-test", "mock-model", [{"role": "user", "content": "hi"}], tools=TOOL_DEFS)
    assert res["ok"] is True and res["tool_calls"][0]["function"]["name"] == "write_file"
    assert json.loads(res["tool_calls"][0]["function"]["arguments"])["path"] == "src/a.txt"
    req = [r for r in mock_llm["requests"] if r["method"] == "POST"][-1]
    assert req["path"] == "/v1/chat/completions"
    assert req["auth"] == "Bearer sk-test"
    assert req["body"]["tools"] and req["body"]["model"] == "mock-model"

    # 流式聚合（content 分片 + tool_calls arguments 分片）
    server.reset()
    server.completions = [{"role": "assistant", "content": "你好世界", "tool_calls": [tc("write_file", {"path": "src/b.txt", "content": "yy"}, "call_stream")]}]
    deltas: list[str] = []
    res = chat_completion(mock_llm["base_url"], "sk-test", "mock-model", [{"role": "user", "content": "hi"}], stream=True, on_delta=deltas.append)
    assert res["ok"] is True
    assert res["content"] == "你好世界"
    assert "".join(deltas) == "你好世界"
    assert len(res["tool_calls"]) == 1
    assert res["tool_calls"][0]["id"] == "call_stream"
    assert res["tool_calls"][0]["function"]["name"] == "write_file"
    assert json.loads(res["tool_calls"][0]["function"]["arguments"]) == {"path": "src/b.txt", "content": "yy"}
    assert res["finish_reason"] == "stop"

    # 重试：首次 500 → 第二次成功
    server.reset()
    server.fail_first = 1
    server.completions = [{"role": "assistant", "content": "retried"}]
    res = chat_completion(mock_llm["base_url"], "sk-test", "mock-model", [{"role": "user", "content": "hi"}], max_retries=2)
    assert res["ok"] is True and res["content"] == "retried"
    assert len([r for r in mock_llm["requests"] if r["method"] == "POST"]) == 2


# ---------- Sandbox ----------


def test_sandbox_files_shell_and_traversal(tmp_path, monkeypatch):
    root = tmp_path / "root"
    (root / "src").mkdir(parents=True)
    (root / "src/ok.txt").write_text("hello foo\nsecond line\n")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.txt").write_text("TOP SECRET")
    (root / "src/link").symlink_to(outside)

    sb = Sandbox(root, files_whitelist=["src/ok.txt", "src/dir/"], allowed_commands=["python3 -c", "python3 -m pytest"])
    # read / edit
    assert sb.read_file("src/ok.txt")["content"].startswith("hello foo")
    ed = sb.edit_file("src/ok.txt", "foo", "bar")
    assert ed["ok"] is True and ed["replaced"] == 1
    assert sb.read_file("src/ok.txt")["content"].startswith("hello bar")
    assert sb.edit_file("src/ok.txt", "not-exist", "x")["ok"] is False
    # 白名单写
    assert sb.write_file("src/ok.txt", "hello bar\nsecond line\nv2\n")["ok"] is True
    assert sb.write_file("src/dir/new.txt", "k")["ok"] is True and (root / "src/dir/new.txt").read_text() == "k"
    with pytest.raises(SandboxViolation) as ei:
        sb.write_file("src/evil.txt", "x")
    assert ei.value.code == "WRITE_OUTSIDE_FILES" and not (root / "src/evil.txt").exists()
    assert sb.violations[-1]["code"] == "WRITE_OUTSIDE_FILES"
    # 路径穿越/绝对路径
    for bad in ["../outside/secret.txt", "/etc/passwd", "../../etc/passwd"]:
        with pytest.raises(SandboxViolation) as ei:
            sb.read_file(bad)
        assert ei.value.code in ("PATH_OUTSIDE_ROOT",)
    # 符号链接逃逸
    with pytest.raises(SandboxViolation) as ei:
        sb.read_file("src/link/secret.txt")
    assert ei.value.code == "PATH_OUTSIDE_ROOT"
    with pytest.raises(SandboxViolation) as ei:
        sb.write_file("src/link/new.txt", "x")
    assert ei.value.code == "PATH_OUTSIDE_ROOT" and not (outside / "new.txt").exists()
    # glob / grep
    gm = sb.glob("src/**/*.txt")
    assert gm["ok"] and "src/ok.txt" in gm["matches"]
    with pytest.raises(SandboxViolation) as ei:
        sb.glob("../*")
    assert ei.value.code == "INVALID_GLOB"
    gr = sb.grep("second line")
    assert gr["ok"] and gr["matches"][0]["file"] == "src/ok.txt" and gr["matches"][0]["line"] == 2

    # shell：白名单、元字符、env 不含密钥
    monkeypatch.setenv("OPENAI_API_KEY", "top-secret-key")
    r = sb.run_shell("python3 -c \"print('hi-shell')\"")
    assert r["ok"] is True and "hi-shell" in r["stdout"]
    r = sb.run_shell("python3 -c \"import os; print(os.environ.get('OPENAI_API_KEY','NONE'))\"")
    assert "NONE" in r["stdout"] and "top-secret-key" not in r["stdout"], "shell 子进程 env 不得泄露 API Key"
    with pytest.raises(SandboxViolation) as ei:
        sb.run_shell("rm -rf /tmp/whatever")
    assert ei.value.code == "COMMAND_NOT_ALLOWED"
    with pytest.raises(SandboxViolation) as ei:
        sb.run_shell("python3 -c \"print(1)\" && echo hacked")
    assert ei.value.code == "SHELL_METACHARACTER"


# ---------- Task run / Git ----------


def test_task_run_git_worktree_commit_and_sandbox_violation(data_dir, tmp_path, mock_llm):
    server = mock_llm["server"]
    server.responder = write_responder
    proj = setup_project(data_dir, tmp_path, mock_llm, "blog")
    local = Path(proj["local_dir"])
    assert not gitops.has_head(local)  # 尚无 commit（init 后未提交）

    task = create_task(data_dir, proj["id"], {"title": "hello", "prompt": "write_file:src/hello.txt", "files": ["src/hello.txt"]})
    assert task["status"] == "queued"
    res = run_task(data_dir, proj["id"], task["id"])
    assert res["status"] == "succeeded", res
    assert res["run_status"] == "succeeded" and res["commit"]
    assert res["steps"] == 2
    tid = task["id"]
    wt = Path(res["worktree"])
    assert wt.exists() and (wt / "src/hello.txt").read_text() == "hello src/hello.txt"
    assert res["branch"] == f"task/{tid}"
    assert git(local, "branch", "--list", res["branch"]).strip() != ""
    assert git(local, "show", f"{res['branch']}:src/hello.txt") == "hello src/hello.txt"
    # 主分支 HEAD 不包含 task 内容；worktree 独立；tracked 变更为空（未提交 .worktrees）
    ls_files = git(local, "ls-tree", "-r", "--name-only", "HEAD")
    assert "src/hello.txt" not in ls_files
    assert ".worktrees" not in ls_files
    # 不自动 push / 无远程分支
    assert git(local, "branch", "-r") == ""
    # .worktrees/ 在 .git/info/exclude
    exclude = (local / ".git/info/exclude").read_text()
    assert ".worktrees/" in exclude
    # 主仓库工作区干净（worktree 文件不污染主目录）
    assert git(local, "status", "--porcelain") == ""
    assert not (local / "src/hello.txt").exists()
    # DB 记录
    runs = list_task_runs(data_dir, tid)
    assert len(runs) == 1 and runs[0]["status"] == "succeeded" and runs[0]["round"] == 1
    assert runs[0]["commit_sha"] == res["commit"] and "已完成" in runs[0]["output"]
    t2 = get_task(data_dir, tid)
    assert t2["status"] == "succeeded" and t2["branch"] == res["branch"] and t2["worktree_path"] == res["worktree"]

    # 通过 Agent 的越界写入：tool 返回错误、不落盘、记录 violation 与事件、任务仍可收敛
    t_evil = create_task(data_dir, proj["id"], {"title": "evil", "prompt": "write_file:src/evil.txt", "files": ["src/allowed.txt"]})
    res2 = run_task(data_dir, proj["id"], t_evil["id"])
    assert res2["violations"] and res2["violations"][0]["code"] == "WRITE_OUTSIDE_FILES"
    wt2 = Path(res2["worktree"])
    assert not (wt2 / "src/evil.txt").exists()
    conn = connect(data_dir)
    try:
        ev = conn.execute("SELECT type, payload FROM events WHERE type = 'sandbox.violation'").fetchall()
    finally:
        conn.close()
    assert any(json.loads(e["payload"]).get("task_id") == t_evil["id"] for e in ev)


# ---------- Blocking Question ----------


def test_blocking_question_resolved_vs_unresolved(data_dir, tmp_path, mock_llm):
    mock_llm["server"].responder = write_responder
    proj = setup_project(data_dir, tmp_path, mock_llm, "askproj")

    hard = create_task(data_dir, proj["id"], {"title": "hard", "prompt": "ASK_HARD 需要人工裁决", "files": ["src/a.txt"]})
    r_hard = run_task(data_dir, proj["id"], hard["id"])
    assert r_hard["status"] == "blocked" and r_hard["run_status"] == "blocked" and r_hard["commit"] is None
    decs = list_decisions(data_dir, proj["id"])
    assert len(decs) == 1 and decs[0]["kind"] == "blocking_question" and decs[0]["source"] == "pending_human"
    assert decs[0]["answer"] == "" and "数据库" in decs[0]["question"]

    infer = create_task(data_dir, proj["id"], {"title": "infer", "prompt": "ASK_INFER 可推断", "files": ["src/b.txt"]})
    r_infer = run_task(data_dir, proj["id"], infer["id"])
    assert r_infer["status"] == "succeeded", r_infer
    assert r_infer["commit"]
    decs2 = list_decisions(data_dir, proj["id"])
    resolved = [d for d in decs2 if d["kind"] == "resolved_decision"]
    assert len(resolved) == 1 and resolved[0]["answer"] == "20" and resolved[0]["source"] == "agent_inferred"
    conn = connect(data_dir)
    try:
        types = [r["type"] for r in conn.execute("SELECT type FROM events").fetchall()]
    finally:
        conn.close()
    assert "decision.resolved_decision" in types and "decision.blocking_question" in types


# ---------- Scheduler: concurrency & dependencies ----------


def test_scheduler_concurrency_max_3_and_dependency_order(data_dir, tmp_path, mock_llm):
    server = mock_llm["server"]
    server.responder = write_responder
    proj = setup_project(data_dir, tmp_path, mock_llm, "parallel")
    tasks = [create_task(data_dir, proj["id"], {"title": f"T{i}", "prompt": f"write_file:src/t{i}.txt", "files": [f"src/t{i}.txt"]}) for i in range(1, 5)]

    server.delay = 0.2
    server.max_active = 0
    sched = TaskScheduler(data_dir)  # 默认 max_concurrency 取 settings（3）
    assert sched.max_concurrency == 3
    out = sched.run_batch(proj["id"])
    assert len(out["results"]) == 4 and all(r["status"] == "succeeded" for r in out["results"].values()), out
    assert server.max_active <= 3, f"并行不得超过 3（实际 {server.max_active}）"
    assert server.max_active >= 2, f"应实际并行（实际 {server.max_active}）"
    for i, t in enumerate(tasks, 1):
        r = out["results"][t["id"]]
        assert (Path(r["worktree"]) / f"src/t{i}.txt").read_text() == f"hello src/t{i}.txt"

    # 依赖顺序：B 依赖 A → 所有 A 的 LLM 请求早于 B 的请求
    server.delay = 0
    proj2 = setup_project(data_dir, tmp_path, mock_llm, "dep")
    ta = create_task(data_dir, proj2["id"], {"title": "TaskA", "prompt": "write_file:src/a.txt", "files": ["src/a.txt"]})
    tb = create_task(data_dir, proj2["id"], {"title": "TaskB", "prompt": "write_file:src/b.txt", "files": ["src/b.txt"], "depends_on": [ta["id"]]})
    server.reset()
    server.responder = write_responder
    out2 = TaskScheduler(data_dir).run_batch(proj2["id"])
    assert out2["results"][ta["id"]]["status"] == "succeeded" and out2["results"][tb["id"]]["status"] == "succeeded"
    posts = [r for r in server.requests if r["method"] == "POST"]
    idx_a = [i for i, r in enumerate(posts) if "Task: TaskA" in user_text(r["body"])]
    idx_b = [i for i, r in enumerate(posts) if "Task: TaskB" in user_text(r["body"])]
    assert idx_a and idx_b
    assert max(idx_a) < min(idx_b), f"B 必须在 A 完成后才开始：{idx_a} vs {idx_b}"

    # 依赖被 blocked → 下游跳过
    proj3 = setup_project(data_dir, tmp_path, mock_llm, "depblock")
    f = create_task(data_dir, proj3["id"], {"title": "F", "prompt": "ASK_HARD", "files": ["src/f.txt"]})
    e = create_task(data_dir, proj3["id"], {"title": "E", "prompt": "write_file:src/e.txt", "files": ["src/e.txt"], "depends_on": [f["id"]]})
    out3 = TaskScheduler(data_dir).run_batch(proj3["id"])
    assert out3["results"][f["id"]]["status"] == "blocked"
    assert e["id"] not in out3["results"]
    assert any(s["task_id"] == e["id"] and "dependency" in s["reason"] for s in out3["skipped"])
    assert get_task(data_dir, e["id"])["status"] == "skipped"


# ---------- Restart recovery & cancel ----------


def test_restart_recovery_and_resume(data_dir, tmp_path, mock_llm):
    server = mock_llm["server"]
    server.responder = write_responder
    proj = setup_project(data_dir, tmp_path, mock_llm, "recover")
    t1 = create_task(data_dir, proj["id"], {"title": "done-before", "prompt": "write_file:src/one.txt", "files": ["src/one.txt"]})
    r1 = run_task(data_dir, proj["id"], t1["id"])
    assert r1["status"] == "succeeded" and r1["commit"]
    commit_before = r1["commit"]

    # 模拟服务重启时 task2 正在运行（DB 标记 running + running run + worktree 有未提交改动）
    t2 = create_task(data_dir, proj["id"], {"title": "in-flight", "prompt": "write_file:src/two.txt", "files": ["src/two.txt"]})
    wt_info = gitops.ensure_worktree(proj["local_dir"], t2["id"])
    Path(wt_info["worktree"], "src").mkdir(parents=True, exist_ok=True)
    Path(wt_info["worktree"], "src/partial.txt").write_text("dirty partial")
    conn = connect(data_dir)
    try:
        conn.execute("UPDATE tasks SET status = 'running', branch = ?, worktree_path = ? WHERE id = ?", (wt_info["branch"], wt_info["worktree"], t2["id"]))
        conn.execute("INSERT INTO task_runs(id, task_id, round, status, started_at) VALUES(?,?,?,?,?)", ("run-interrupted", t2["id"], 1, "running", "2026-12-29T00:00:00Z"))
        conn.commit()
    finally:
        conn.close()

    rec = recover_interrupted(data_dir)
    assert t2["id"] in rec["interrupted_tasks"] and t1["id"] not in rec["interrupted_tasks"]
    assert "run-interrupted" in rec["interrupted_runs"]
    assert get_task(data_dir, t1["id"])["status"] == "succeeded"
    assert get_task(data_dir, t2["id"])["status"] == "interrupted"
    runs2 = list_task_runs(data_dir, t2["id"])
    assert runs2[0]["status"] == "interrupted"

    # resume：从头重跑 interrupted 任务（worktree 重置，脏文件清除），已完成任务不动
    out = TaskScheduler(data_dir).resume_interrupted(proj["id"])
    assert out["results"][t2["id"]]["status"] == "succeeded"
    assert out["results"][t2["id"]]["round"] == 2
    assert out["results"][t2["id"]]["commit"]
    wt2 = Path(out["results"][t2["id"]]["worktree"])
    assert not (wt2 / "src/partial.txt").exists(), "重跑必须从头执行（清掉脏文件）"
    assert (wt2 / "src/two.txt").read_text() == "hello src/two.txt"
    assert get_task(data_dir, t1["id"])["status"] == "succeeded"
    assert list_task_runs(data_dir, t1["id"])[0]["commit_sha"] == commit_before
    runs2b = list_task_runs(data_dir, t2["id"])
    assert [(r["round"], r["status"]) for r in runs2b] == [(1, "interrupted"), (2, "succeeded")]

    # 取消：cancel_event 在循环开始前已置位 → cancelled 且不调用 LLM、不 commit
    server.reset()
    t3 = create_task(data_dir, proj["id"], {"title": "cancel-me", "prompt": "write_file:src/c.txt", "files": ["src/c.txt"]})
    ev = threading.Event()
    ev.set()
    rc = run_task(data_dir, proj["id"], t3["id"], cancel_event=ev)
    assert rc["status"] == "cancelled" and rc["commit"] is None
    assert [r for r in server.requests if r["method"] == "POST"] == []
    assert list_task_runs(data_dir, t3["id"])[0]["status"] == "cancelled"
