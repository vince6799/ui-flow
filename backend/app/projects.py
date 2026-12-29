"""项目模型（M13.1）：local_dir 必填（= 工作根 = git 根 = 沙箱边界），remote_url 可选。

- local_dir：绝对路径、可写、全局唯一（重复 409）、必须是 git 仓库根；
  不存在/非 git → 自动创建目录 + `git init -b main`；是某 git 仓库子目录 → 拒绝。
- remote_url：GitHub HTTPS/SSH 地址；仅设置/更新 `origin`；**不自动 pull/fetch/push**；不保存凭据。
"""

from __future__ import annotations

import os
import re
import sqlite3
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from .db import connect
from .errors import AppError
from .profiles import check_profile, find_profile, get_default_profile, get_profile

REMOTE_RE = re.compile(
    r"^(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?|git@github\.com:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?)$"
)


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _git(cwd: Path | str, args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    res = subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, text=True, timeout=30)
    if check and res.returncode != 0:
        raise AppError(400, "GIT_FAILED", f"git {' '.join(args)} 失败：{(res.stderr or res.stdout).strip()[:200]}")
    return res


def validate_remote_url(url: str | None) -> str | None:
    if url is None:
        return None
    raw = str(url).strip()
    if not raw:
        return None
    if len(raw) > 300 or not REMOTE_RE.match(raw):
        raise AppError(400, "INVALID_REMOTE_URL", "remote_url 必须是 GitHub 地址（https://github.com/<owner>/<repo>(.git) 或 git@github.com:<owner>/<repo>(.git)）")
    return raw.rstrip("/")


def _git_root_of(dir_path: Path) -> Path | None:
    res = _git(dir_path, ["rev-parse", "--is-inside-work-tree"], check=False)
    if res.returncode != 0 or res.stdout.strip() != "true":
        return None
    top = _git(dir_path, ["rev-parse", "--show-toplevel"], check=False)
    if top.returncode != 0:
        return None
    return Path(os.path.realpath(top.stdout.strip()))


def _current_branch(dir_path: Path) -> str:
    res = _git(dir_path, ["symbolic-ref", "--short", "HEAD"], check=False)
    if res.returncode == 0 and res.stdout.strip():
        return res.stdout.strip()
    res = _git(dir_path, ["rev-parse", "--abbrev-ref", "HEAD"], check=False)
    return res.stdout.strip() if res.returncode == 0 and res.stdout.strip() else "main"


def _origin_url(dir_path: Path) -> str | None:
    res = _git(dir_path, ["remote", "get-url", "origin"], check=False)
    if res.returncode == 0 and res.stdout.strip():
        return res.stdout.strip()
    return None


def _configure_remote(dir_path: Path, url: str | None) -> str | None:
    current = _origin_url(dir_path)
    if url:
        if current == url:
            pass
        elif current:
            _git(dir_path, ["remote", "set-url", "origin", url])
        else:
            _git(dir_path, ["remote", "add", "origin", url])
        return url
    return current


def precheck_local_dir(local_dir: str) -> Path:
    """纯校验（无副作用）：绝对路径、不是文件、不是已有 git 仓库的子目录。"""
    if not isinstance(local_dir, str) or not local_dir.strip():
        raise AppError(400, "INVALID_LOCAL_DIR", "local_dir 必填（本地开发目录绝对路径）")
    raw = Path(local_dir.strip()).expanduser()
    if not raw.is_absolute():
        raise AppError(400, "INVALID_LOCAL_DIR", "local_dir 必须是绝对路径")
    resolved = Path(os.path.realpath(raw))
    if resolved.exists() and not resolved.is_dir():
        raise AppError(400, "NOT_A_DIRECTORY", f"local_dir 已存在但不是目录：{resolved}")
    # 若（或其最近的已存在祖先）位于已有 git 仓库内部且不是该仓库根 → 拒绝
    probe = resolved
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    if probe.exists():
        existing_root = _git_root_of(probe)
        if existing_root is not None and existing_root != resolved:
            raise AppError(400, "GIT_SUBDIRECTORY", f"local_dir 必须是 git 仓库根，不能是其子目录（该路径属于仓库 {existing_root}）")
    return resolved


def _prepare_local_dir(local_dir: str) -> tuple[Path, bool]:
    """校验/创建目录，并确保它是 git 仓库根。返回 (resolved_dir, created_dir)。"""
    resolved = precheck_local_dir(local_dir)
    created = False
    if not resolved.exists():
        try:
            resolved.mkdir(parents=True, exist_ok=False)
            created = True
        except OSError as e:
            raise AppError(400, "LOCAL_DIR_NOT_CREATED", f"无法创建 local_dir：{e}")
    if not os.access(resolved, os.W_OK):
        raise AppError(400, "NOT_WRITABLE", f"local_dir 不可写：{resolved}")
    # git：非仓库则 init -b main；已有仓库必须是根
    root = _git_root_of(resolved)
    if root is None:
        init = _git(resolved, ["init", "-b", "main"], check=False)
        if init.returncode != 0:
            raise AppError(400, "GIT_INIT_FAILED", f"git init -b main 失败：{(init.stderr or init.stdout).strip()[:200]}")
        root = _git_root_of(resolved)
    if root != resolved:
        raise AppError(400, "GIT_SUBDIRECTORY", "local_dir 必须是 git 仓库根")
    return resolved, created


def _resolve_profile(data_dir, llm_profile_id: str | None) -> dict:
    prof = None
    if llm_profile_id:
        prof = find_profile(data_dir, llm_profile_id)
        if not prof:
            raise AppError(400, "PROFILE_NOT_FOUND", f"LLM profile 不存在：{llm_profile_id}")
    else:
        prof = get_default_profile(data_dir)
        if not prof:
            raise AppError(400, "LLM_PROFILE_REQUIRED", "未配置 LLM 接口：请先在设置中创建 OpenAI 兼容 LLM profile（默认 profile 会被使用）")
    return prof


def _row_to_project(row, data_dir, with_git: bool = False) -> dict:
    d = dict(row)
    prof = None
    conn = connect(data_dir)
    try:
        if d.get("llm_profile_id"):
            r = conn.execute("SELECT name FROM llm_profiles WHERE id = ?", (d["llm_profile_id"],)).fetchone()
            prof = r["name"] if r else None
    finally:
        conn.close()
    out = {
        "id": d["id"],
        "name": d["name"],
        "local_dir": d["local_dir"],
        "remote_url": d["remote_url"],
        "git_branch": d["git_branch"],
        "llm_profile_id": d["llm_profile_id"],
        "llm_profile_name": prof,
        "created_at": d["created_at"],
        "updated_at": d["updated_at"],
    }
    if with_git:
        p = Path(d["local_dir"])
        if p.is_dir():
            st = _git(p, ["status", "--porcelain"], check=False)
            out["git"] = {
                "branch": _current_branch(p),
                "remote_origin": _origin_url(p),
                "dirty": bool(st.stdout.strip()) if st.returncode == 0 else None,
            }
        else:
            out["git"] = {"branch": None, "remote_origin": None, "dirty": None, "missing_dir": True}
    return out


def create_project(data_dir, data: dict) -> dict:
    local_dir_in = data.get("local_dir")
    remote_url = validate_remote_url(data.get("remote_url"))
    name = str(data.get("name") or "").strip()
    llm_profile_id = data.get("llm_profile_id") or None

    # 0) 纯校验 local_dir（无副作用；先于 LLM 网络校验与目录创建）
    precheck_local_dir(local_dir_in)

    # 1) LLM 配置 + 连通性校验（先于目录/git 副作用，失败不创建目录）
    prof = _resolve_profile(data_dir, llm_profile_id)
    chk = check_profile(data_dir, prof["id"])
    if not chk["ok"]:
        raise AppError(400, "LLM_UNREACHABLE", f"LLM 接口连通性校验失败（{prof['name']} / {prof['base_url']}）：{chk.get('error') or 'unreachable'}")

    # 2) 本地目录与 git 根校验 / 初始化
    resolved, created = _prepare_local_dir(local_dir_in)
    if not name:
        name = resolved.name or "project"
    if len(name) > 120:
        raise AppError(400, "INVALID_NAME", "项目名称不超过 120 字符")

    # 3) 目录唯一性
    conn = connect(data_dir)
    try:
        dup = conn.execute("SELECT id, name FROM projects WHERE local_dir = ?", (str(resolved),)).fetchone()
        if dup:
            raise AppError(409, "PROJECT_EXISTS", f"本地目录已被项目 {dup['name']}（{dup['id']}）占用：{resolved}")
    finally:
        conn.close()

    # 4) remote（仅设置 origin；不 pull/fetch/push）
    effective_remote = _configure_remote(resolved, remote_url)
    branch = _current_branch(resolved)

    # 5) 落库
    pid = f"prj-{os.urandom(4).hex()}"
    ts = _now()
    conn = connect(data_dir)
    try:
        conn.execute(
            "INSERT INTO projects(id, name, local_dir, remote_url, git_branch, llm_profile_id, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)",
            (pid, name, str(resolved), effective_remote, branch, prof["id"], ts, ts),
        )
        conn.execute("INSERT INTO events(project_id, type, payload, created_at) VALUES(?,?,?,?)", (pid, "project.created", f'{{"local_dir":"{str(resolved)}"}}', ts))
        conn.commit()
    except sqlite3.IntegrityError:
        raise AppError(409, "PROJECT_EXISTS", f"本地目录已被占用：{resolved}")
    finally:
        conn.close()
    return get_project(data_dir, pid)


def list_projects(data_dir) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM projects ORDER BY created_at DESC").fetchall()
        return [_row_to_project(r, data_dir, with_git=False) for r in rows]
    finally:
        conn.close()


def _project_row(data_dir, project_id: str):
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            raise AppError(404, "PROJECT_NOT_FOUND", f"项目不存在：{project_id}")
        return row
    finally:
        conn.close()


def get_project(data_dir, project_id: str) -> dict:
    return _row_to_project(_project_row(data_dir, project_id), data_dir, with_git=True)


def find_project_by_dir(data_dir, local_dir: str) -> dict | None:
    resolved = str(Path(os.path.realpath(Path(local_dir).expanduser())))
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM projects WHERE local_dir = ?", (resolved,)).fetchone()
        return _row_to_project(row, data_dir, with_git=True) if row else None
    finally:
        conn.close()


def check_project(data_dir, project_id: str) -> dict:
    row = _project_row(data_dir, project_id)
    p = Path(row["local_dir"])
    checks: dict[str, dict] = {}
    exists = p.exists() and p.is_dir()
    checks["local_dir"] = {"ok": exists, "path": str(p), "detail": None if exists else "目录不存在"}
    if exists:
        checks["writable"] = {"ok": os.access(p, os.W_OK), "detail": None if os.access(p, os.W_OK) else "目录不可写"}
        root = _git_root_of(p)
        checks["git_root"] = {"ok": root == Path(os.path.realpath(p)), "branch": _current_branch(p) if root else None, "remote_origin": _origin_url(p) if root else None, "detail": None if root == Path(os.path.realpath(p)) else "不是 git 仓库根"}
        if row["remote_url"]:
            checks["remote"] = {"ok": _origin_url(p) == row["remote_url"], "expected": row["remote_url"], "actual": _origin_url(p)}
        else:
            checks["remote"] = {"ok": True, "detail": "未配置远端（可选）"}
    else:
        checks["writable"] = {"ok": False, "detail": "目录不存在"}
        checks["git_root"] = {"ok": False, "detail": "目录不存在"}
        checks["remote"] = {"ok": True, "detail": "未配置远端（可选）"}
    prof = get_profile(data_dir, row["llm_profile_id"]) if row["llm_profile_id"] else None
    if prof:
        lc = check_profile(data_dir, prof["id"])
        checks["llm"] = {"ok": lc["ok"], "profile": prof["name"], "error": lc.get("error")}
    else:
        checks["llm"] = {"ok": False, "error": "未关联 LLM profile"}
    ok = all(v.get("ok") for v in checks.values())
    return {"ok": ok, "project_id": project_id, "local_dir": str(p), "checks": checks}
