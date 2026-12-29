"""平台内核（M13.1）API / 服务测试：鉴权、LLM 配置、项目模型（local_dir 必填 + remote 可选）。"""

import json
import os
import stat
import subprocess
from pathlib import Path

import pytest

from app.db import connect, init_db
from app.errors import AppError
from app.profiles import add_profile, check_profile, get_settings, list_profiles
from app.projects import check_project, create_project, get_project, list_projects


def git(cwd, *args):
    r = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


def make_profile(data_dir, mock_llm, **over):
    payload = {"name": "local-mock", "base_url": mock_llm["base_url"], "model": "mock-model", "api_key": "sk-secret-test-123"}
    payload.update(over)
    return add_profile(data_dir, payload)


def test_schema_tables_created(data_dir):
    init_db(data_dir)
    conn = connect(data_dir)
    try:
        names = {r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    finally:
        conn.close()
    for t in ["settings", "llm_profiles", "projects", "requirements", "tasks", "task_runs", "rounds", "decisions", "events", "jobs"]:
        assert t in names


def test_auth_and_csrf(api, mock_llm):
    from fastapi.testclient import TestClient

    client = TestClient(api.app_state)
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/session").status_code == 401
    assert client.get("/api/session", headers={"X-Platform-Token": "wrong"}).status_code == 401
    r = client.get("/api/session", headers={"X-Platform-Token": "test-session-token"})
    assert r.status_code == 200
    csrf = r.json()["csrf"]
    assert r.json()["platform_version"]
    # 写操作缺 CSRF / 跨源
    r = client.post("/api/settings/llm-profiles", headers={"X-Platform-Token": "test-session-token"}, json={"name": "a", "base_url": mock_llm["base_url"], "model": "m"})
    assert r.status_code == 403 and r.json()["code"] == "CSRF_REQUIRED"
    r = client.post(
        "/api/settings/llm-profiles",
        headers={"X-Platform-Token": "test-session-token", "X-CSRF-Token": csrf, "Origin": "http://evil.example"},
        json={"name": "a", "base_url": mock_llm["base_url"], "model": "m"},
    )
    assert r.status_code == 403 and r.json()["code"] == "BAD_ORIGIN"
    # Bearer 也可
    r = client.get("/api/projects", headers={"Authorization": "Bearer test-session-token"})
    assert r.status_code == 200 and r.json()["projects"] == []


def test_llm_profile_settings_secret_masking(api, mock_llm, data_dir):
    # base_url 校验
    r = api.post("/api/settings/llm-profiles", json={"name": "bad", "base_url": "ftp://x", "model": "m"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_BASE_URL"
    # 新增 profile（带 key）→ 默认 profile
    r = api.post("/api/settings/llm-profiles", json={"name": "local", "base_url": mock_llm["base_url"] + "/", "model": "mock-model", "api_key": "sk-secret-test-123", "supports_tools": True})
    assert r.status_code == 201, r.text
    prof = r.json()["profile"]
    assert prof["is_default"] is True and prof["has_key"] is True and prof["api_key"] == "***"
    assert prof["base_url"] == mock_llm["base_url"]  # 去掉尾斜杠
    # 重复名称 409
    r = api.post("/api/settings/llm-profiles", json={"name": "local", "base_url": mock_llm["base_url"], "model": "m"})
    assert r.status_code == 409 and r.json()["code"] == "PROFILE_EXISTS"
    # GET 设置不回显 key
    r = api.get("/api/settings")
    s = r.json()["settings"]
    assert s["default_llm_profile_id"] == prof["id"]
    assert s["max_concurrency"] == 3
    assert "sk-secret-test-123" not in json.dumps(s)
    assert s["llm_profiles"][0]["api_key"] == "***"
    # 密钥仅在 secrets.json（chmod 600），不在 SQLite
    secrets_file = Path(data_dir) / "secrets.json"
    assert secrets_file.exists()
    assert stat.S_IMODE(secrets_file.stat().st_mode) == 0o600
    assert "sk-secret-test-123" in secrets_file.read_text()
    assert b"sk-secret-test-123" not in (Path(data_dir) / "studio.sqlite").read_bytes()
    # 连通性检查（mock /models）
    r = api.post(f"/api/settings/llm-profiles/{prof['id']}/check")
    assert r.status_code == 200 and r.json()["ok"] is True
    assert mock_llm["requests"][-1]["auth"] == "Bearer sk-secret-test-123"
    # 设置 max_concurrency 与默认 profile
    r = api.post("/api/settings", json={"max_concurrency": 5})
    assert r.status_code == 200 and r.json()["settings"]["max_concurrency"] == 5
    r = api.post("/api/settings", json={"max_concurrency": 99})
    assert r.status_code == 400


def test_project_create_local_dir_and_remote_rules(api, mock_llm, data_dir, tmp_path):
    make_profile(data_dir, mock_llm)

    # 缺 local_dir → 422（pydantic）
    r = api.post("/api/projects", json={"name": "x"})
    assert r.status_code == 422
    # 相对路径
    r = api.post("/api/projects", json={"name": "x", "local_dir": "relative/dir"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_LOCAL_DIR"
    # 已存在文件而非目录
    file_path = tmp_path / "afile.txt"
    file_path.write_text("x")
    r = api.post("/api/projects", json={"name": "x", "local_dir": str(file_path)})
    assert r.status_code == 400 and r.json()["code"] == "NOT_A_DIRECTORY"
    # 非法 remote
    r = api.post("/api/projects", json={"name": "x", "local_dir": str(tmp_path / "p-bad-remote"), "remote_url": "https://gitlab.com/a/b"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_REMOTE_URL"

    # 合法：不存在目录 → 自动创建 + git init -b main；remote 仅设 origin（不 pull/push）
    target = tmp_path / "blog"
    r = api.post("/api/projects", json={"name": "个人博客", "local_dir": str(target), "remote_url": "https://github.com/me/blog.git"})
    assert r.status_code == 201, r.text
    proj = r.json()["project"]
    assert proj["name"] == "个人博客"
    assert Path(proj["local_dir"]) == target.resolve()
    assert proj["git_branch"] == "main"
    assert proj["remote_url"] == "https://github.com/me/blog.git"
    assert proj["llm_profile_name"] == "local-mock"
    assert proj["git"]["branch"] == "main"
    assert proj["git"]["remote_origin"] == "https://github.com/me/blog.git"
    assert (target / ".git").exists()
    assert git(target, "rev-parse", "--show-toplevel") == str(target.resolve())
    assert git(target, "symbolic-ref", "--short", "HEAD") == "main"
    # 不自动 fetch/push：无远程跟踪分支 / 不影响本地
    assert git(target, "branch", "-r") == ""

    # 目录唯一：重复 409
    r = api.post("/api/projects", json={"name": "dup", "local_dir": str(target)})
    assert r.status_code == 409 and r.json()["code"] == "PROJECT_EXISTS"
    # 已是 git 仓库但无 remote 的目录允许（保持现有 origin/无）
    r = api.post("/api/projects", json={"name": "plain", "local_dir": str(tmp_path / "plain-repo")})
    assert r.status_code == 201
    r = api.post("/api/projects", json={"name": "ssh-remote", "local_dir": str(tmp_path / "ssh-repo"), "remote_url": "git@github.com:me/ssh.git"})
    assert r.status_code == 201
    assert r.json()["project"]["remote_url"] == "git@github.com:me/ssh.git"

    # 是已有 git 仓库的子目录 → 拒绝（存在的子目录 & 尚不存在的子路径均拒绝）
    sub = target / "sub"
    sub.mkdir()
    r = api.post("/api/projects", json={"name": "sub", "local_dir": str(sub)})
    assert r.status_code == 400 and r.json()["code"] == "GIT_SUBDIRECTORY"
    r = api.post("/api/projects", json={"name": "sub2", "local_dir": str(target / "newsub")})
    assert r.status_code == 400 and r.json()["code"] == "GIT_SUBDIRECTORY"
    assert not (target / "newsub").exists(), "被拒绝时不得创建子目录"

    # list / show / check
    r = api.get("/api/projects")
    assert len(r.json()["projects"]) == 3
    r = api.get(f"/api/projects/{proj['id']}")
    assert r.status_code == 200 and r.json()["project"]["id"] == proj["id"]
    r = api.post(f"/api/projects/{proj['id']}/check")
    data = r.json()
    assert r.status_code == 200 and data["ok"] is True
    for k in ["local_dir", "writable", "git_root", "remote", "llm"]:
        assert data["checks"][k]["ok"] is True, (k, data["checks"][k])
    # 破坏目录后续 check 失败
    import shutil

    shutil.rmtree(target)
    r = api.post(f"/api/projects/{proj['id']}/check")
    assert r.status_code == 200 and r.json()["ok"] is False
    assert r.json()["checks"]["local_dir"]["ok"] is False


def test_project_requires_llm_profile_and_connectivity(data_dir, tmp_path, mock_llm):
    target = tmp_path / "no-llm"
    # 未配置 LLM profile → 400 LLM_PROFILE_REQUIRED，目录不创建
    with pytest.raises(AppError) as ei:
        create_project(data_dir, {"name": "x", "local_dir": str(target)})
    assert ei.value.code == "LLM_PROFILE_REQUIRED" and ei.value.status == 400
    assert not target.exists()

    # 配置不可达 LLM → 400 LLM_UNREACHABLE，目录不创建、项目不入库
    add_profile(data_dir, {"name": "bad-llm", "base_url": "http://127.0.0.1:1/v1", "model": "m"})
    with pytest.raises(AppError) as ei2:
        create_project(data_dir, {"name": "x", "local_dir": str(target)})
    assert ei2.value.code == "LLM_UNREACHABLE"
    assert not target.exists()
    assert list_projects(data_dir) == []

    # 正常 profile → 成功
    p2 = add_profile(data_dir, {"name": "good", "base_url": mock_llm["base_url"], "model": "m", "is_default": True})
    proj = create_project(data_dir, {"name": "ok", "local_dir": str(target)})
    assert proj["llm_profile_id"] == p2["id"]


def test_cli_project_and_settings_commands(data_dir, tmp_path, mock_llm):
    backend = Path(__file__).resolve().parents[1]
    env = {**os.environ, "PYTHONPATH": str(backend), "CODE_AGENT_DATA_DIR": data_dir}

    def run(*args):
        return subprocess.run([__import__("sys").executable, "-m", "app.cli", *args], capture_output=True, text=True, env=env)

    # settings llm add/list
    r = run("settings", "llm", "add", "--name", "cli-llm", "--base-url", mock_llm["base_url"], "--model", "mock-model", "--api-key", "sk-cli", "--json")
    assert r.returncode == 0, r.stderr
    prof = json.loads(r.stdout)["profile"]
    assert prof["is_default"] is True and prof["api_key"] == "***" and prof["has_key"] is True
    r = run("settings", "llm", "list", "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["llm_profiles"][0]["name"] == "cli-llm"
    r = run("settings", "llm", "check", prof["id"], "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["ok"] is True

    # project create（带 remote 可选）
    target = tmp_path / "cli-blog"
    r = run("project", "create", "--dir", str(target), "--remote", "https://github.com/me/cli-blog.git", "--name", "CLI Blog", "--json")
    assert r.returncode == 0, r.stderr
    proj = json.loads(r.stdout)["project"]
    assert proj["name"] == "CLI Blog" and proj["git_branch"] == "main"
    assert (target / ".git").exists()
    assert git(target, "remote", "get-url", "origin") == "https://github.com/me/cli-blog.git"

    # list / show / check
    r = run("project", "list", "--json")
    assert r.returncode == 0 and len(json.loads(r.stdout)["projects"]) == 1
    r = run("project", "show", proj["id"], "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["project"]["id"] == proj["id"]
    r = run("project", "check", proj["id"], "--json")
    assert r.returncode == 0 and json.loads(r.stdout)["ok"] is True

    # 错误路径 → 非零 + 机读 code
    r = run("project", "create", "--dir", "relative/path", "--json")
    assert r.returncode != 0 and "INVALID_LOCAL_DIR" in r.stderr
