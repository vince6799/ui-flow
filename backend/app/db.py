"""SQLite 数据层（M13.1）：平台运行状态唯一存储；文档产物落目标仓库 docs/。"""

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

DEFAULT_DATA_DIR = Path(os.environ.get("CODE_AGENT_DATA_DIR", "~/.code-agent-studio")).expanduser()

SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  supports_tools INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  local_dir TEXT NOT NULL UNIQUE,
  remote_url TEXT,
  git_branch TEXT,
  llm_profile_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 以下为平台后续阶段（M13.2/M14）预留的权威表：M13.1 先建空表，字段契约随对应切片细化
CREATE TABLE IF NOT EXISTS requirements (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  content_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  stage TEXT NOT NULL DEFAULT 'intake',
  research_path TEXT,
  grill_rounds INTEGER NOT NULL DEFAULT 0,
  grill_complete INTEGER NOT NULL DEFAULT 0,
  grill_dimensions TEXT NOT NULL DEFAULT '[]',
  adr_approved_at TEXT,
  spec_path TEXT,
  spec_version INTEGER NOT NULL DEFAULT 0,
  spec_approved_at TEXT,
  classification TEXT,
  stale INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS adrs (
  pk TEXT PRIMARY KEY,
  adr_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id),
  requirement_id TEXT NOT NULL REFERENCES requirements(id),
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed',
  deciders TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  UNIQUE(project_id, adr_id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  branch TEXT,
  worktree_path TEXT,
  depends_on TEXT NOT NULL DEFAULT '[]',
  files TEXT NOT NULL DEFAULT '[]',
  allowed_commands TEXT NOT NULL DEFAULT '[]',
  requirement_id TEXT,
  plan_id TEXT,
  tdd INTEGER NOT NULL DEFAULT 0,
  test_command TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_runs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  round INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'running',
  red_tests TEXT,
  green_tests TEXT,
  commit_sha TEXT,
  output TEXT,
  started_at TEXT,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  stage TEXT NOT NULL,
  round INTEGER NOT NULL,
  actor TEXT NOT NULL,
  findings_path TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'running',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  requirement_id TEXT,
  kind TEXT NOT NULL,
  question TEXT,
  answer TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT,
  type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  ended_at TEXT
);
"""


def ensure_data_dir(data_dir: str | Path | None = None) -> Path:
    d = Path(data_dir).expanduser() if data_dir else DEFAULT_DATA_DIR
    d = d.resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


def db_path(data_dir: str | Path | None = None) -> Path:
    return ensure_data_dir(data_dir) / "studio.sqlite"


def connect(data_dir: str | Path | None = None) -> sqlite3.Connection:
    path = db_path(data_dir)
    conn = sqlite3.connect(str(path), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


MIGRATIONS = [
    ("tasks", "prompt", "TEXT NOT NULL DEFAULT ''"),
    ("tasks", "allowed_commands", "TEXT NOT NULL DEFAULT '[]'"),
    ("tasks", "requirement_id", "TEXT"),
    ("tasks", "plan_id", "TEXT"),
    ("tasks", "tdd", "INTEGER NOT NULL DEFAULT 0"),
    ("tasks", "test_command", "TEXT"),
    ("task_runs", "commit_sha", "TEXT"),
    ("task_runs", "output", "TEXT"),
    ("task_runs", "red_tests", "TEXT"),
    ("task_runs", "green_tests", "TEXT"),
    ("requirements", "content", "TEXT NOT NULL DEFAULT ''"),
    ("requirements", "stage", "TEXT NOT NULL DEFAULT 'intake'"),
    ("requirements", "research_path", "TEXT"),
    ("requirements", "grill_rounds", "INTEGER NOT NULL DEFAULT 0"),
    ("requirements", "grill_complete", "INTEGER NOT NULL DEFAULT 0"),
    ("requirements", "grill_dimensions", "TEXT NOT NULL DEFAULT '[]'"),
    ("requirements", "adr_approved_at", "TEXT"),
    ("requirements", "spec_path", "TEXT"),
    ("requirements", "spec_version", "INTEGER NOT NULL DEFAULT 0"),
    ("requirements", "spec_approved_at", "TEXT"),
    ("requirements", "classification", "TEXT"),
    ("requirements", "stale", "INTEGER NOT NULL DEFAULT 0"),
    ("requirements", "updated_at", "TEXT"),
    ("rounds", "payload", "TEXT NOT NULL DEFAULT '{}'"),
    ("decisions", "requirement_id", "TEXT"),
]


def _ensure_columns(conn: sqlite3.Connection) -> None:
    for table, col, decl in MIGRATIONS:
        cols = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
        if col not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {decl}")


def init_db(data_dir: str | Path | None = None) -> Path:
    path = db_path(data_dir)
    conn = connect(data_dir)
    try:
        conn.executescript(SCHEMA)
        _ensure_columns(conn)
        conn.commit()
    finally:
        conn.close()
    return path


def get_setting(conn: sqlite3.Connection, key: str, default: str | None = None) -> str | None:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )
