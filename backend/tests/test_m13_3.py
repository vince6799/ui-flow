"""M13.3 最小闭环测试：API/CLI「新建项目 → LLM 连通 → 创建任务 → 运行 → 本地 commit」+ 超时。"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from app.llm import chat_completion


def tc(name: str, args: dict, id_: str = "call_1"):
    return {"id": id_, "type": "function", "function": {"name": name, "arguments": json.dumps(args, ensure_ascii=False)}}


def write_responder(body):
    msgs = body.get("messages") or []
    last = msgs[-1] if msgs else {}
    if last.get("role") == "user":
        text = "\n".join((m.get("content") or "") for m in msgs if m.get("role") == "user")
        m = re.search(r"write_file:(\S+)", text)
        path = m.group(1) if m else "src/out.txt"
        return {"role": "assistant", "content": "", "tool_calls": [tc("write_file", {"path": path, "content": "hello " + path})]}
    return {"role": "assistant", "content": "已完成"}


def git(cwd, *args):
    r = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def test_api_minimal_closed_loop(data_dir, tmp_path, mock_llm, api):
    mock_llm["server"].responder = write_responder
    # 1) LLM profile（连通性由项目创建时校验）
    r = api.post("/api/settings/llm-profiles", json={"name": "mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-test"})
    assert r.status_code == 201, r.text
    # 2) 新建项目（local_dir 必填 + remote 可选）
    local = tmp_path / "api-blog"
    r = api.post("/api/projects", json={"name": "api-blog", "local_dir": str(local), "remote_url": "https://github.com/me/api-blog.git"})
    assert r.status_code == 201, r.text
    proj = r.json()["project"]
    pid = proj["id"]
    assert proj["git_branch"] == "main"
    assert git(local, "remote", "get-url", "origin") == "https://github.com/me/api-blog.git"
    # 未 push / 无远程跟踪分支
    assert git(local, "branch", "-r") == ""

    # 3) 创建任务
    r = api.post(f"/api/projects/{pid}/tasks", json={"title": "写 README", "prompt": "write_file:README.md", "files": ["README.md"]})
    assert r.status_code == 201, r.text
    task = r.json()["task"]
    tid = task["id"]
    assert task["status"] == "queued" and task["files"] == ["README.md"]
    r = api.get(f"/api/projects/{pid}/tasks")
    assert r.status_code == 200 and [t["id"] for t in r.json()["tasks"]] == [tid]
    # 缺 title / 依赖不存在
    r = api.post(f"/api/projects/{pid}/tasks", json={"files": ["a"]})
    assert r.status_code == 422
    r = api.post(f"/api/projects/{pid}/tasks", json={"title": "x", "depends_on": ["task-nope"]})
    assert r.status_code == 400 and r.json()["code"] == "DEPENDENCY_NOT_FOUND"
    # 不存在项目
    r = api.get("/api/projects/prj-nope/tasks")
    assert r.status_code == 404

    # 4) 运行任务（同步）
    r = api.post(f"/api/tasks/{tid}/run", json={"max_steps": 4})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["status"] == "succeeded", res
    assert res["commit"] and res["branch"] == f"task/{tid}"
    wt = Path(res["worktree"])
    assert (wt / "README.md").read_text() == "hello README.md"
    # 本地 commit（task 分支），主分支不变，未 push
    assert git(local, "show", f"{res['branch']}:README.md") == "hello README.md"
    assert "README.md" not in git(local, "ls-tree", "-r", "--name-only", "HEAD")
    assert git(local, "branch", "-r") == ""
    assert git(local, "status", "--porcelain") == ""

    # 5) 任务与 runs 可查
    r = api.get(f"/api/tasks/{tid}")
    data = r.json()
    assert data["task"]["status"] == "succeeded"
    assert len(data["runs"]) == 1 and data["runs"][0]["status"] == "succeeded" and data["runs"][0]["commit_sha"] == res["commit"]
    r = api.get(f"/api/projects/{pid}/tasks")
    assert r.json()["tasks"][0]["status"] == "succeeded"
    # 重复 run 已完成任务 → 400
    r = api.post(f"/api/tasks/{tid}/run", json={})
    assert r.status_code == 400 and r.json()["code"] == "TASK_ALREADY_SUCCEEDED"
    # 无 token → 401
    r = api.post(f"/api/tasks/{tid}/run", headers={"X-Platform-Token": ""})
    assert r.status_code == 401


def test_cli_end_to_end_smoke(data_dir, tmp_path, mock_llm):
    mock_llm["server"].responder = write_responder
    backend = Path(__file__).resolve().parents[1]
    env = {**os.environ, "PYTHONPATH": str(backend), "CODE_AGENT_DATA_DIR": data_dir}

    def run(*args):
        return subprocess.run([sys.executable, "-m", "app.cli", *args], capture_output=True, text=True, env=env)

    # settings llm add
    r = run("settings", "llm", "add", "--name", "cli", "--base-url", mock_llm["base_url"], "--model", "mock-model", "--api-key", "sk-cli", "--json")
    assert r.returncode == 0, r.stderr
    # project create
    local = tmp_path / "cli-blog"
    r = run("project", "create", "--dir", str(local), "--remote", "https://github.com/me/cli-blog.git", "--name", "CLI Blog", "--json")
    assert r.returncode == 0, r.stderr
    proj = json.loads(r.stdout)["project"]
    pid = proj["id"]
    # task create
    r = run("task", "create", "--project", pid, "--title", "README", "--prompt", "write_file:README.md", "--file", "README.md", "--json")
    assert r.returncode == 0, r.stderr
    task = json.loads(r.stdout)["task"]
    tid = task["id"]
    assert task["status"] == "queued"
    # task list / show before run
    r = run("task", "list", "--project", pid, "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["tasks"][0]["status"] == "queued"
    # task run → succeeded + commit
    r = run("task", "run", tid, "--json")
    assert r.returncode == 0, r.stderr + r.stdout
    res = json.loads(r.stdout)["result"]
    assert res["status"] == "succeeded" and res["commit"]
    assert (Path(res["worktree"]) / "README.md").read_text() == "hello README.md"
    assert git(local, "show", f"{res['branch']}:README.md") == "hello README.md"
    assert git(local, "branch", "-r") == ""
    # list / show after run
    r = run("task", "list", "--project", pid, "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["tasks"][0]["status"] == "succeeded"
    r = run("task", "show", tid, "--json")
    assert r.returncode == 0, r.stderr
    data = json.loads(r.stdout)
    assert data["task"]["status"] == "succeeded" and data["runs"][0]["commit_sha"] == res["commit"]
    # 重复 run 已完成任务 → 非零退出 + 机读错误
    r = run("task", "run", tid, "--json")
    assert r.returncode != 0 and "TASK_ALREADY_SUCCEEDED" in r.stderr


def test_chat_completion_timeout(mock_llm):
    server = mock_llm["server"]
    server.reset()
    server.delay = 0.5
    res = chat_completion(mock_llm["base_url"], "sk-test", "mock-model", [{"role": "user", "content": "slow"}], timeout=0.05, max_retries=0)
    assert res["ok"] is False
    assert "timeout" in (res.get("error") or "").lower() or "timed out" in (res.get("error") or "").lower(), res
    server.delay = 0.0
