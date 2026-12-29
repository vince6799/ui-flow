# Code Agent Platform — backend（M13.1 内核骨架）

Python 3.12 + FastAPI + SQLite。UI 开发只是平台的一个 pack（`ui-flow pack` 仍是现有 Node `scripts/`/`skills/`）。

## 目录

```
backend/
  app/db.py         SQLite schema 与连接（projects/llm_profiles/settings + 预留 requirements/tasks/task_runs/rounds/decisions/events/jobs）
  app/llm.py        OpenAI 兼容 /models 连通性检查（urllib，无 SDK；不消费 token；错误脱敏）
  app/profiles.py   LLM profile + 平台设置 + 本机密钥文件（secrets.json chmod 600，不进 SQLite）
  app/projects.py   项目模型：local_dir 必填（绝对/可写/全局唯一/git 仓库根；非 git 自动 git init -b main；子目录拒绝）；
                    remote_url 可选（GitHub HTTPS/SSH，仅设置 origin；不自动 pull/fetch/push；不存 GitHub 凭据）
  app/main.py       FastAPI app 工厂：/api/health、/api/session、/api/projects CRUD+check、/api/settings(+llm-profiles)
  app/cli.py        `code-agent` CLI 骨架：project create/list/show/check；settings llm add/list/check；serve
  tests/            pytest（项目模型/鉴权/LLM 密钥脱敏/CLI）
```

## 运行

```bash
# 安装依赖（开发）
python3 -m pip install -r backend/requirements-dev.txt

# 测试
PYTHONPATH=backend python3 -m pytest backend/tests -q      # 或 npm run test:backend

# CLI（未安装包时）
PYTHONPATH=backend python3 -m app.cli project create --dir /path/to/my-app [--remote https://github.com/me/repo.git] --json
PYTHONPATH=backend python3 -m app.cli project list --json
PYTHONPATH=backend python3 -m app.cli project show <id> --json
PYTHONPATH=backend python3 -m app.cli project check <id> --json
PYTHONPATH=backend python3 -m app.cli settings llm add --name local --base-url http://127.0.0.1:11434/v1 --model qwen2.5 --api-key xxx
PYTHONPATH=backend python3 -m app.cli serve --port 8000      # 终端打印一次性会话 token

# 也可 pip install -e backend 后使用 `code-agent` 命令
```

## 安全与约定

- 服务默认仅监听 `127.0.0.1`；所有 `/api/*`（除 `/api/health`）需要 `X-Platform-Token`（或 Bearer）；写操作另需 `X-CSRF-Token`（`/api/session` 下发）与同源 `Origin` 校验。
- 运行状态存 `<data_dir>/studio.sqlite`（默认 `~/.code-agent-studio`，可用 `CODE_AGENT_DATA_DIR` 覆盖）；文档产物将写目标仓库 `docs/`（M13.2+）。
- `local_dir` 即工作根目录 + git 目录 + 未来 Sub-Agent 沙箱边界；`remote_url` 仅写入 `origin`。
