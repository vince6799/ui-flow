"""Sub-Agent 工具沙箱（M13.2）：读写限定 files 白名单、shell 白名单、路径穿越/符号链接逃逸拒绝。

- 沙箱根 = 该 Task 的 worktree（位于 <local_dir>/.worktrees/<taskId>，本身在 local_dir 内）
- 任何越界尝试抛 SandboxViolation 并记入 sandbox.violations（由任务调度器写入 Unresolved/审计事件）
- 不提供 git 工具（git 由调度器执行）；shell 命令环境仅白名单变量（不含任何 API Key / 会话 token）
"""

from __future__ import annotations

import fnmatch
import os
import re
import shlex
import subprocess
from pathlib import Path

DEFAULT_SHELL_WHITELIST = (
    "python3 -m pytest",
    "pytest",
    "node --test",
    "npm test",
    "npm run test",
    "npm run lint",
    "npm run build",
)

SAFE_ENV_KEYS = ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "USER", "SHELL", "VIRTUAL_ENV", "PYTHONPATH")
SKIP_DIRS = {".git", ".worktrees", "node_modules", "__pycache__", ".pytest_cache"}
SHELL_METACHAR_RE = re.compile(r"[;&|`$><\n\r]|\$\(")


class SandboxViolation(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def _within(child: Path, root: Path) -> bool:
    return child == root or str(child).startswith(str(root) + os.sep)


class Sandbox:
    def __init__(self, root: str | Path, files_whitelist: list[str] | None = None, allowed_commands: list[str] | None = None):
        self.root = Path(os.path.realpath(root))
        if self.root.exists() and not self.root.is_dir():
            raise SandboxViolation("INVALID_ROOT", f"沙箱根不是目录：{root}")
        self.files_whitelist = [str(f).strip() for f in (files_whitelist or []) if str(f).strip()]
        self.allowed_commands = list(allowed_commands) if allowed_commands else list(DEFAULT_SHELL_WHITELIST)
        self.violations: list[dict] = []

    def _violate(self, code: str, message: str):
        self.violations.append({"code": code, "message": message})
        raise SandboxViolation(code, message)

    # ---------- 路径与白名单 ----------

    def _resolve(self, rel: str) -> Path:
        if not isinstance(rel, str) or not rel.strip():
            self._violate("INVALID_PATH", "path 必须是非空相对路径")
        rel = rel.strip()
        if Path(rel).is_absolute():
            self._violate("PATH_OUTSIDE_ROOT", f"禁止绝对路径：{rel}")
        if rel.startswith("~"):
            self._violate("PATH_OUTSIDE_ROOT", f"禁止 ~ 路径：{rel}")
        candidate = Path(os.path.normpath(os.path.join(str(self.root), rel)))
        # 解析父目录真实路径（防符号链接逃逸；目标不存在时校验父目录）
        parent_real = Path(os.path.realpath(candidate.parent))
        if not _within(parent_real, self.root):
            self._violate("PATH_OUTSIDE_ROOT", f"路径越界（位于沙箱外）：{rel}")
        target = parent_real / candidate.name if not candidate.exists() else Path(os.path.realpath(candidate))
        if not _within(target, self.root):
            self._violate("SYMLINK_ESCAPE", f"路径经符号链接逃逸沙箱：{rel}")
        return target

    def _rel(self, target: Path) -> str:
        return target.relative_to(self.root).as_posix()

    def _allowed_write(self, target: Path) -> bool:
        rel = self._rel(target)
        for entry in self.files_whitelist:
            e = entry.strip()
            if e.startswith("./"):
                e = e[2:]
            if not e:
                continue
            if any(ch in e for ch in "*?["):
                if fnmatch.fnmatch(rel, e):
                    return True
            else:
                if rel == e or rel.startswith(e.rstrip("/") + "/"):
                    return True
        return False

    def _assert_writable(self, target: Path) -> None:
        if not self._allowed_write(target):
            rel = self._rel(target)
            self._violate("WRITE_OUTSIDE_FILES", f"写入越界：{rel} 不在 Task files 白名单内（允许：{', '.join(self.files_whitelist) or '（空）'}）")

    # ---------- 工具 ----------

    def read_file(self, path: str) -> dict:
        target = self._resolve(path)
        if not target.exists() or not target.is_file():
            return {"ok": False, "error": f"文件不存在：{path}"}
        if target.stat().st_size > 512 * 1024:
            return {"ok": False, "error": f"文件过大（>512KB）：{path}"}
        return {"ok": True, "path": self._rel(target), "content": target.read_text(encoding="utf-8", errors="replace")}

    def write_file(self, path: str, content: str) -> dict:
        if not isinstance(content, str):
            return {"ok": False, "error": "content 必须是字符串"}
        target = self._resolve(path)
        self._assert_writable(target)
        target.parent.mkdir(parents=True, exist_ok=True)
        # 创建父目录后再次校验真实路径（防中间目录符号链接）
        if not _within(Path(os.path.realpath(target.parent)), self.root):
            self._violate("SYMLINK_ESCAPE", f"写入目录逃逸沙箱：{path}")
        target.write_text(content, encoding="utf-8")
        return {"ok": True, "path": self._rel(target), "bytes": len(content.encode("utf-8"))}

    def edit_file(self, path: str, old_text: str, new_text: str) -> dict:
        if not isinstance(old_text, str) or old_text == "":
            return {"ok": False, "error": "old_text 必填"}
        if not isinstance(new_text, str):
            return {"ok": False, "error": "new_text 必须是字符串"}
        target = self._resolve(path)
        self._assert_writable(target)
        if not target.exists() or not target.is_file():
            return {"ok": False, "error": f"文件不存在：{path}"}
        text = target.read_text(encoding="utf-8", errors="replace")
        count = text.count(old_text)
        if count == 0:
            return {"ok": False, "error": "未找到 old_text（未做修改）"}
        target.write_text(text.replace(old_text, new_text), encoding="utf-8")
        return {"ok": True, "path": self._rel(target), "replaced": count}

    def _iter_files(self, base: Path):
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
            for fn in sorted(filenames):
                if fn in {".DS_Store"}:
                    continue
                yield Path(dirpath) / fn

    def glob(self, pattern: str) -> dict:
        if not isinstance(pattern, str) or not pattern.strip():
            return {"ok": False, "error": "pattern 必填"}
        pat = pattern.strip()
        if pat.startswith("./"):
            pat = pat[2:]
        if Path(pat).is_absolute() or ".." in Path(pat).parts:
            self._violate("INVALID_GLOB", f"glob 禁止绝对路径或 ..：{pattern}")
        # fnmatch 递归匹配（避免 Path.glob 在非法字符上抛异常）
        matches = []
        variants = {pat, pat.rstrip("/") + "/**"}
        if "**/" in pat:
            variants.add(pat.replace("**/", ""))
        for f in self._iter_files(self.root):
            rel = f.relative_to(self.root).as_posix()
            if any(fnmatch.fnmatch(rel, ptn) for ptn in variants):
                matches.append(rel)
                if len(matches) >= 200:
                    break
        return {"ok": True, "matches": matches, "truncated": len(matches) >= 200}

    def grep(self, pattern: str, path: str | None = None) -> dict:
        try:
            rx = re.compile(pattern or "")
        except re.error as e:
            return {"ok": False, "error": f"非法正则：{e}"}
        base = self._resolve(path) if path else self.root
        if base.exists() and base.is_file():
            files = [base]
        elif base.exists() and base.is_dir():
            files = list(self._iter_files(base))
        else:
            return {"ok": False, "error": f"路径不存在：{path}"}
        out = []
        for f in files:
            try:
                if f.stat().st_size > 256 * 1024:
                    continue
                raw = f.read_bytes()
                if b"\x00" in raw[:1024]:
                    continue
                text = raw.decode("utf-8", errors="replace")
            except OSError:
                continue
            for i, line in enumerate(text.splitlines(), 1):
                if rx.search(line):
                    out.append({"file": f.relative_to(self.root).as_posix(), "line": i, "text": line[:200]})
                    if len(out) >= 50:
                        return {"ok": True, "matches": out, "truncated": True}
        return {"ok": True, "matches": out, "truncated": False}

    def run_shell(self, command: str) -> dict:
        if not isinstance(command, str) or not command.strip():
            return {"ok": False, "error": "command 必填"}
        cmd = command.strip()
        if "\n" in cmd or "\r" in cmd:
            self._violate("SHELL_METACHARACTER", "shell 命令禁止包含换行")
        try:
            tokens = shlex.split(cmd)
        except ValueError as e:
            return {"ok": False, "error": f"命令解析失败：{e}"}
        if not tokens:
            return {"ok": False, "error": "command 为空"}
        operator_tokens = {";", "&", "&&", "|", "||", ">", ">>", "<", "<<", "(", ")", "{", "}"}
        for tk in tokens:
            if tk in operator_tokens or "`" in tk or "$(" in tk:
                self._violate("SHELL_METACHARACTER", f"shell 命令包含禁止的操作符/元字符：{tk}（{cmd[:80]}）")
        allowed = False
        for entry in self.allowed_commands:
            try:
                et = shlex.split(entry)
            except ValueError:
                continue
            if et and tokens[: len(et)] == et:
                allowed = True
                break
        if not allowed:
            self._violate("COMMAND_NOT_ALLOWED", f"shell 命令不在白名单内：{tokens[0]}（允许前缀：{', '.join(self.allowed_commands)}）")
        env = {k: os.environ[k] for k in SAFE_ENV_KEYS if k in os.environ}
        env["CODE_AGENT_SANDBOX"] = "1"
        try:
            r = subprocess.run(tokens, cwd=str(self.root), env=env, capture_output=True, text=True, timeout=60)
            return {
                "ok": r.returncode == 0,
                "exit_code": r.returncode,
                "stdout": (r.stdout or "")[:8000],
                "stderr": (r.stderr or "")[:4000],
            }
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": "shell 命令超时（60s）"}
        except FileNotFoundError:
            return {"ok": False, "error": f"命令不存在：{tokens[0]}"}
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": f"{type(e).__name__}: {e}"}
