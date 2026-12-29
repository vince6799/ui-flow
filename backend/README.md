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

## M13.2 新增：Agent Loop / 工具沙箱 / Git 调度 / 任务调度

```
app/llm.py       chat_completion：OpenAI 兼容 /chat/completions（tools/tool_calls、SSE 流式聚合、重试 408/409/429/5xx、超时、错误脱敏）
app/sandbox.py   Sandbox(root=worktree, files_whitelist, allowed_commands)
                 - read_file / write_file / edit_file（仅限 files 白名单；路径穿越/绝对路径/符号链接逃逸一律 SandboxViolation 并记录 violations）
                 - glob / grep（限沙箱内；glob 支持 ** 零层/多层）
                 - run_shell（shlex 分词后拒绝 shell 操作符 ; && || | > < 等；命令前缀须在 allowed_commands 白名单；env 仅白名单变量，绝不含 API Key/会话 token）
                 - 不提供 git 工具（git 由调度器执行）；越界写入不落盘并记入 events(sandbox.violation)
app/gitops.py    每 Task 独立分支 `task/<id>` + worktree `<local_dir>/.worktrees/<taskId>`（写入 .git/info/exclude）；
                 新仓库自动空初始 commit；commit_worktree 本地提交（不 push/fetch）；按 local_dir 加进程内锁防并发 index.lock
app/agent.py     run_agent_loop：自实现工具循环；tools/tool_calls 分发；blocking_question（inferred → resolved_decision，否则 blocked）；
                 取消（cancel_event）、max_steps、沙箱违规以工具错误返回并上报
app/tasks.py     create_task / run_task / list_task_runs / list_decisions / recover_interrupted / TaskScheduler
                 - Task prompt 落库；run 轮次递增；成功→commit + task succeeded；blocked/cancelled/failed 分别记状态与 events
                 - TaskScheduler：按 depends_on 依赖图调度，并行上限默认取 settings.max_concurrency（默认 3）；
                   依赖失败/blocked → 下游 skipped；resume_interrupted 重跑 interrupted/queued（worktree reset --hard + clean -fd 从头执行）
                 - 重启恢复 recover_interrupted：running runs → interrupted，running tasks → interrupted；已完成任务不变
app/tests        test_m13_2.py：LLM 流式/工具 calls/重试；沙箱白名单/穿越/符号链接/shell/env；task run git/commit/worktree；
                 blocking question 双路径；并发<=3 与依赖顺序；依赖 blocked→skip；重启恢复+resume；取消
```

### 运行任务测试（mock LLM，无需真实模型）

```bash
PYTHONPATH=backend python3 -m pytest backend/tests -q      # 12 passed（M13.1 6 + M13.2 6）
```

## M13.3 新增：任务 API / CLI（最小闭环）

API（均需 `X-Platform-Token`；写需 `X-CSRF-Token`）：

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/projects/{project_id}/tasks` | 任务列表 |
| POST | `/api/projects/{project_id}/tasks` | 创建任务 `{title, prompt?, files?, depends_on?, allowed_commands?}` → 201 queued |
| GET | `/api/tasks/{task_id}` | 任务 + runs（round/status/commit_sha/output） |
| POST | `/api/tasks/{task_id}/run` | 同步执行任务 `{max_steps?}`（默认 8）→ `{result:{status,commit,branch,worktree,...}}` |

CLI：

```bash
PYTHONPATH=backend python3 -m app.cli task create --project <pid> --title "README" --prompt "write_file:README.md" --file README.md --json
PYTHONPATH=backend python3 -m app.cli task list --project <pid> --json
PYTHONPATH=backend python3 -m app.cli task show <task-id> --json
PYTHONPATH=backend python3 -m app.cli task run <task-id> [--max-steps 8] --json
```

最小闭环：`settings llm add` → `project create --dir <local_dir> [--remote github]` → `task create` → `task run` → 任务分支 `task/<id>` 本地 commit（不推送）+ run 记录。
测试：`backend/tests/test_m13_3.py`（API 闭环/CLI 端到端/LLM 超时）；后端合计 15 passed。
