"""LLM 配置、平台设置与本机密钥存储（M13.1）。

密钥保存在 <data_dir>/secrets.json（chmod 600），不写入 SQLite、不在 API 响应/日志中出现。
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from urllib.parse import urlparse

from . import __version__
from .db import connect, ensure_data_dir, get_setting, set_setting
from .errors import AppError
from .llm import check_llm_connectivity, mask_secret, sanitize_error

ALLOWED_SUPPORTS_TOOLS = (True, False)


def _now() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---------- 本机密钥 ----------


def _secrets_path(data_dir: str | Path | None) -> Path:
    return ensure_data_dir(data_dir) / "secrets.json"


def _load_secrets(data_dir) -> dict:
    p = _secrets_path(data_dir)
    if not p.exists():
        return {}
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_secrets(data_dir, secrets: dict) -> None:
    p = _secrets_path(data_dir)
    p.write_text(json.dumps(secrets, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(p, 0o600)
    except OSError:
        pass


def set_secret(data_dir, profile_id: str, api_key: str) -> None:
    secrets = _load_secrets(data_dir)
    if api_key:
        secrets[profile_id] = api_key
    else:
        secrets.pop(profile_id, None)
    _save_secrets(data_dir, secrets)


def get_secret(data_dir, profile_id: str) -> str | None:
    return _load_secrets(data_dir).get(profile_id)


def delete_secret(data_dir, profile_id: str) -> None:
    secrets = _load_secrets(data_dir)
    if profile_id in secrets:
        secrets.pop(profile_id)
        _save_secrets(data_dir, secrets)


# ---------- LLM Profiles ----------


def _validate_base_url(url: str) -> str:
    raw = str(url or "").strip()
    if not raw:
        raise AppError(400, "INVALID_BASE_URL", "base_url 必填")
    parsed = urlparse(raw)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise AppError(400, "INVALID_BASE_URL", "base_url 必须是 http(s)://host[:port] 形式")
    return raw.rstrip("/")


def _mask_profile(row, data_dir) -> dict:
    d = dict(row)
    d["supports_tools"] = bool(d.get("supports_tools"))
    d["is_default"] = bool(d.get("is_default"))
    d["has_key"] = bool(get_secret(data_dir, d["id"]))
    d["api_key"] = "***" if d["has_key"] else ""
    return d


def list_profiles(data_dir) -> list[dict]:
    conn = connect(data_dir)
    try:
        rows = conn.execute("SELECT * FROM llm_profiles ORDER BY created_at, name").fetchall()
        return [_mask_profile(r, data_dir) for r in rows]
    finally:
        conn.close()


def get_profile(data_dir, profile_id: str) -> dict:
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM llm_profiles WHERE id = ?", (profile_id,)).fetchone()
        if not row:
            raise AppError(404, "PROFILE_NOT_FOUND", f"LLM profile 不存在：{profile_id}")
        return _mask_profile(row, data_dir)
    finally:
        conn.close()


def find_profile(data_dir, id_or_name: str | None) -> dict | None:
    if not id_or_name:
        return None
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM llm_profiles WHERE id = ? OR name = ?", (id_or_name, id_or_name)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def get_default_profile(data_dir) -> dict | None:
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM llm_profiles WHERE is_default = 1 ORDER BY created_at, name LIMIT 1").fetchone()
        if row:
            return dict(row)
        row = conn.execute("SELECT * FROM llm_profiles ORDER BY created_at, name LIMIT 1").fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def add_profile(data_dir, data: dict) -> dict:
    name = str(data.get("name") or "").strip()
    if not name or len(name) > 80:
        raise AppError(400, "INVALID_PROFILE_NAME", "name 必填且不超过 80 字符")
    base_url = _validate_base_url(data.get("base_url"))
    model = str(data.get("model") or "").strip()
    if not model:
        raise AppError(400, "INVALID_MODEL", "model 必填")
    supports_tools = bool(data.get("supports_tools", True))
    api_key = str(data.get("api_key") or "").strip()
    want_default = bool(data.get("is_default", False))

    conn = connect(data_dir)
    try:
        if conn.execute("SELECT 1 FROM llm_profiles WHERE name = ?", (name,)).fetchone():
            raise AppError(409, "PROFILE_EXISTS", f"LLM profile 名称已存在：{name}")
        existing = conn.execute("SELECT COUNT(*) AS c FROM llm_profiles").fetchone()["c"]
        role = "llm"  # 固定前缀，占位便于后续扩展
        pid = f"{role}-{os.urandom(4).hex()}"
        make_default = want_default or existing == 0
        ts = _now()
        if make_default:
            conn.execute("UPDATE llm_profiles SET is_default = 0")
        conn.execute(
            "INSERT INTO llm_profiles(id, name, base_url, model, supports_tools, is_default, created_at) VALUES(?,?,?,?,?,?,?)",
            (pid, name, base_url, model, 1 if supports_tools else 0, 1 if make_default else 0, ts),
        )
        if make_default:
            set_setting(conn, "default_llm_profile_id", pid)
        conn.commit()
        if api_key:
            set_secret(data_dir, pid, api_key)
        conn2 = connect(data_dir)
        try:
            row = conn2.execute("SELECT * FROM llm_profiles WHERE id = ?", (pid,)).fetchone()
            return _mask_profile(row, data_dir)
        finally:
            conn2.close()
    finally:
        conn.close()


def check_profile(data_dir, profile_id: str) -> dict:
    conn = connect(data_dir)
    try:
        row = conn.execute("SELECT * FROM llm_profiles WHERE id = ?", (profile_id,)).fetchone()
        if not row:
            raise AppError(404, "PROFILE_NOT_FOUND", f"LLM profile 不存在：{profile_id}")
        prof = dict(row)
    finally:
        conn.close()
    key = get_secret(data_dir, profile_id)
    res = check_llm_connectivity(prof["base_url"], key)
    return {
        "ok": bool(res.get("ok")),
        "profile_id": profile_id,
        "name": prof["name"],
        "base_url": prof["base_url"],
        "model": prof["model"],
        "status": res.get("status"),
        "error": sanitize_error(res.get("error", ""), [key or ""]) if res.get("error") else None,
    }


# ---------- 平台设置 ----------


def get_settings(data_dir) -> dict:
    conn = connect(data_dir)
    try:
        default_id = get_setting(conn, "default_llm_profile_id")
        mc = get_setting(conn, "max_concurrency", "3")
        try:
            max_concurrency = int(mc)
        except ValueError:
            max_concurrency = 3
        return {
            "platform_version": __version__,
            "default_llm_profile_id": default_id,
            "max_concurrency": max_concurrency,
            "llm_profiles": list_profiles(data_dir),
        }
    finally:
        conn.close()


def update_settings(data_dir, data: dict) -> dict:
    conn = connect(data_dir)
    try:
        if "max_concurrency" in data and data["max_concurrency"] is not None:
            try:
                mc = int(data["max_concurrency"])
            except (TypeError, ValueError):
                raise AppError(400, "INVALID_MAX_CONCURRENCY", "max_concurrency 必须是 1–32 的整数")
            if mc < 1 or mc > 32:
                raise AppError(400, "INVALID_MAX_CONCURRENCY", "max_concurrency 必须是 1–32 的整数")
            set_setting(conn, "max_concurrency", str(mc))
        if "default_llm_profile_id" in data and data["default_llm_profile_id"]:
            pid = str(data["default_llm_profile_id"])
            row = conn.execute("SELECT 1 FROM llm_profiles WHERE id = ?", (pid,)).fetchone()
            if not row:
                raise AppError(400, "PROFILE_NOT_FOUND", f"LLM profile 不存在：{pid}")
            conn.execute("UPDATE llm_profiles SET is_default = 0")
            conn.execute("UPDATE llm_profiles SET is_default = 1 WHERE id = ?", (pid,))
            set_setting(conn, "default_llm_profile_id", pid)
        conn.commit()
    finally:
        conn.close()
    return get_settings(data_dir)
