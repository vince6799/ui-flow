"""Git 调度器（M13.2）：每 Task 独立 branch/worktree、本地 commit；Sub-Agent 不直接执行 git；永不自动 push。"""

from __future__ import annotations

import os
import subprocess
import threading
from pathlib import Path

from .errors import AppError

IDENTITY = ["-c", "user.name=code-agent", "-c", "user.email=code-agent@ui-flow.local"]


def _git(cwd: Path | str, args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    res = subprocess.run(["git", "-C", str(cwd), *IDENTITY, *args], capture_output=True, text=True, timeout=60)
    if check and res.returncode != 0:
        raise AppError(400, "GIT_FAILED", f"git {' '.join(args)} 失败：{(res.stderr or res.stdout).strip()[:200]}")
    return res


def ensure_exclude(local_dir: str | Path) -> None:
    """确保 `.worktrees/` 写入 .git/info/exclude（不改动仓库 .gitignore）。"""
    git_dir = Path(local_dir) / ".git"
    if git_dir.is_file():
        # worktree 指针文件：gitdir: xxx —— 不在此处理
        return
    info = git_dir / "info"
    info.mkdir(parents=True, exist_ok=True)
    exclude = info / "exclude"
    text = exclude.read_text(encoding="utf-8") if exclude.exists() else ""
    lines = text.splitlines()
    if ".worktrees/" not in lines:
        if text and not text.endswith("\n"):
            text += "\n"
        text += ".worktrees/\n"
        exclude.write_text(text, encoding="utf-8")


def has_head(local_dir: Path | str) -> bool:
    return _git(local_dir, ["rev-parse", "--verify", "HEAD"], check=False).returncode == 0


def ensure_initial_commit(local_dir: Path | str) -> None:
    """新仓库没有 HEAD 时创建空初始 commit，供 worktree add 使用。"""
    if has_head(local_dir):
        return
    res = _git(local_dir, ["commit", "--allow-empty", "-m", "chore: initial commit"], check=False)
    if res.returncode != 0:
        raise AppError(400, "GIT_INITIAL_COMMIT_FAILED", f"创建初始 commit 失败：{(res.stderr or res.stdout).strip()[:200]}")


def _branch_exists(local_dir: Path | str, branch: str) -> bool:
    return _git(local_dir, ["show-ref", "--verify", "--quiet", f"refs/heads/{branch}"], check=False).returncode == 0


def ensure_worktree(local_dir: str | Path, task_id: str, title: str | None = None) -> dict:
    """为 Task 创建/复用独立 branch + worktree。

    - 分支：`task/<task_id>`；worktree：`<local_dir>/.worktrees/<task_id>`
    - 复用已有 worktree 时会 `reset --hard HEAD` + `clean -fd`（从头重新执行）
    """
    local = Path(local_dir)
    with _path_lock(local):
        ensure_exclude(local)
        ensure_initial_commit(local)
        branch = f"task/{task_id}"
        wt = local / ".worktrees" / task_id
        if wt.exists() and (wt / ".git").exists():
            _git(wt, ["reset", "--hard", "HEAD"])
            _git(wt, ["clean", "-fd"])
            return {"branch": branch, "worktree": str(wt), "reused": True}
        wt.parent.mkdir(parents=True, exist_ok=True)
        if _branch_exists(local, branch):
            add = _git(local, ["worktree", "add", str(wt), branch], check=False)
        else:
            add = _git(local, ["worktree", "add", "-b", branch, str(wt), "HEAD"], check=False)
        if add.returncode != 0:
            raise AppError(400, "GIT_WORKTREE_FAILED", f"创建 worktree 失败：{(add.stderr or add.stdout).strip()[:200]}")
        return {"branch": branch, "worktree": str(wt), "reused": False}


def commit_worktree(worktree: str | Path, message: str) -> dict:
    """在 worktree 内 `git add -A` 并本地 commit（不 push、不 fetch）。无变更时不创建空提交。"""
    # 以共享 git common dir（.git）为锁粒度，避免同一仓库多 worktree 并发提交竞争
    git_common = Path(os.path.realpath(str(worktree)))
    with _path_lock(git_common if git_common.exists() else worktree):
        _git(worktree, ["add", "-A"])
        st = _git(worktree, ["status", "--porcelain"], check=False)
        if not (st.stdout or "").strip():
            head = _git(worktree, ["rev-parse", "HEAD"], check=False)
            return {"committed": False, "commit": head.stdout.strip() if head.returncode == 0 else None}
        c = _git(worktree, ["commit", "-m", message], check=False)
        if c.returncode != 0:
            raise AppError(400, "GIT_COMMIT_FAILED", f"commit 失败：{(c.stderr or c.stdout).strip()[:200]}")
        head = _git(worktree, ["rev-parse", "HEAD"])
        return {"committed": True, "commit": head.stdout.strip()}


def current_head(worktree: str | Path) -> str | None:
    r = _git(worktree, ["rev-parse", "HEAD"], check=False)
    return r.stdout.strip() if r.returncode == 0 else None


def worktree_status(worktree: str | Path) -> dict:
    st = _git(worktree, ["status", "--porcelain"], check=False)
    return {"dirty": bool((st.stdout or "").strip()) if st.returncode == 0 else None}

_GIT_LOCKS: dict[str, threading.Lock] = {}
_GIT_LOCKS_GUARD = threading.Lock()


def _path_lock(local_dir: str | Path) -> threading.Lock:
    key = os.path.realpath(str(local_dir))
    with _GIT_LOCKS_GUARD:
        if key not in _GIT_LOCKS:
            _GIT_LOCKS[key] = threading.Lock()
        return _GIT_LOCKS[key]
