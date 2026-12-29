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

## M14.1 新增：full-dev S0–S3（需求 → 调研 → GrillMe → ADR 分域 + 人工 Approve）

代码：`backend/app/full_dev.py`，文档产物写入目标仓库 `docs/{requirements,research,grill,adr}/`；阶段存于 `requirements.stage`（`intake → research_failed?(可重试) → grill → adr → adr_review → adr_approved`）。

API（token+CSRF）：

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/projects/{project_id}/requirements` | `{title, content?, auto_research?=true}` → 写 `docs/requirements/<rid>.md` 并**自动 S1 调研**（成功 → stage=grill；失败 stage=research_failed + `research.ok=false`） |
| GET | `/api/projects/{project_id}/requirements` | 需求列表 |
| GET | `/api/requirements/{rid}` | 需求详情（stage/research_path/grill_dimensions/adr_approved_at…） |
| POST | `/api/requirements/{rid}/research` | 重试调研（仅 intake/research_failed）→ 写 `docs/research/<rid>.md`，stage=grill |
| GET | `/api/requirements/{rid}/grill` | Grill 状态（rounds_used/max_rounds=5/covered/missing/complete/rounds） |
| POST | `/api/requirements/{rid}/grill/questions` | LLM 生成下一轮选择题（≤5 题，含 7 维度/options/default）；最多 5 轮（超出 `GRILL_ROUNDS_EXCEEDED`）|
| POST | `/api/requirements/{rid}/grill/answers` | `{round, answers:[{dimension, question?, answer}]}` → 记 decisions(user)、更新 `docs/grill/<rid>.md`、covered/missing/complete |
| POST | `/api/requirements/{rid}/grill/finish` | `{skip?}`：7 维度齐备 → stage=adr；未齐备且 `skip=true`（用户“直接生成”）也放行并记录 missing；否则 `GRILL_INCOMPLETE` |
| POST | `/api/requirements/{rid}/adr/draft` | S3 按域草拟 **fe-ui / be-ui / api** 三篇 ADR（Proposed；候选≥2、被拒需 reason）→ `docs/adr/<domain>-NNNN-<slug>.md`，stage=adr_review（幂等）|
| GET | `/api/requirements/{rid}/adrs` | ADR 列表 + `missing_domains`/`pending`/`all_accepted` |
| POST | `/api/requirements/{rid}/adrs/{adr_id}/accept` | **人工 ADR Approve**：`{by, confirm:"human-reviewed"}`（Agent 名黑名单拒绝）；文件 frontmatter 置 accepted/deciders；全部 3 域 accepted 才 `all_accepted=true`、stage=adr_approved 并记录 `adr_approved_at` |

未全部域 accepted 时阶段保持 `adr_review`，不放行下一步。测试：`backend/tests/test_m14_1.py` 3 例（S0→S3 全链路/5 轮上限+skip 直接生成+错误输入/手动调研与重试）；后端合计 18 passed。

## M14.2 新增：full-dev S4–S7（下一步决定/Spec/自动 Review↔修复/人工 Review 归类/人工 Approve）

阶段流转：`adr_approved → auto_review_spec → spec_fix_required ⇄ auto_review_spec → human_spec_review → human_spec_classify_pending → (auto_review_spec | adr) → spec_approved`。产物：`docs/spec/<rid>.md`、`docs/review/spec-r<N>.json`、`docs/review/human-spec-r<N>.md`。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/requirements/{rid}/spec` | Spec 状态（version/stale/approved_at/next_decision/reviews） |
| POST | `/api/requirements/{rid}/spec/next-decision` | **人工** `{decision, by, confirm:"human-reviewed"}` → decisions(kind=next_decision)；需 stage=adr_approved |
| POST | `/api/requirements/{rid}/spec/generate` | S4 生成 PRD/HLD/LLD Markdown；需已有 next_decision，否则 `NEXT_DECISION_REQUIRED`；spec_version+1、`stale=0`、stage=auto_review_spec |
| POST | `/api/requirements/{rid}/spec/auto-review` | S5 全新 Review Sub-Agent 输出结构化 findings JSON → `docs/review/spec-r<N>.json`；无 blocker → human_spec_review；有 blocker → spec_fix_required；**第 3 轮仍有 blocker → auto_review_escalated** |
| POST | `/api/requirements/{rid}/spec/fix` | S5 修复：按 blocker findings 修订 Spec（版本递增）→ 回到 auto_review_spec；仅 stage=spec_fix_required 允许 |
| POST | `/api/requirements/{rid}/spec/human-review` | S6 人工提意见 `{comment}`：Agent 归类建议 `adr-impacting|spec-only` + 理由 → `docs/review/human-spec-r<N>.md`，stage=human_spec_classify_pending |
| POST | `/api/requirements/{rid}/spec/human-review/confirm` | **人工确认归类** `{round, by, confirm, classification?}`：`spec-only` → LLM 修订 Spec（版本递增）→ 重走自动 Review；`adr-impacting` → **ADR 全部重开为 Proposed（需人工重新 accept）、`adr_approved_at/spec_approved_at` 清空、`stale=1`、下游 stale 事件**；需 stage=human_spec_classify_pending |
| POST | `/api/requirements/{rid}/spec/approve` | **S7 人工 Spec Approve** `{by, confirm}`：仅 human、禁止 Agent 名、需 stage=human_spec_review 且 `stale=false`；锁定 `spec_approved_at` / `spec_version`，stage=spec_approved |

人工动作（next-decision / classify confirm / approve）统一使用 `confirm:"human-reviewed"` + 人工姓名 + Agent 名黑名单（`AGENT_NAME_REJECTED`）。测试：`backend/tests/test_m14_2.py` 3 例（Spec→自动 Review blocker→fix→clean→spec-only 修订→approve；adr-impacting 回 ADR 重开+下游 stale 再走通；3 轮 blocker 升级+非法 findings 502）；后端合计 21 passed。

## M14.3 新增：D TDD Build → Code Review↔修复 → 开发报告 → 人工验收（S8–S10）

阶段流转：`spec_approved → coding_plan_ready → building → build_failed | code_review → code_fix_required ⇄ code_review → code_review_escalated | report_ready → report_generated → accepted`。

**依赖**：新增 `pyyaml`（`backend/requirements.txt`）。

**Coding Plan（`docs/coding-plan/<rid>.md`）**：Markdown 内含唯一 ```yaml 代码块，`tasks: [{id,title,prompt,depends_on,files,acceptance,test_command,allowed_commands}]`；解析校验字段、task id、依赖存在性/无环、`test_command` 必须落在 `allowed_commands` 前缀白名单内，否则 502 `CODING_PLAN_INVALID`。

**TDD 执行器（`tasks.run_tdd_task`，Task 带 `tdd=1`/`test_command`/`requirement_id`/`plan_id`）**：
- RED 阶段：全新 Agent 会话仅写测试 → 直接运行 `test_command`：必须**失败**且至少新增/修改测试文件 → 提交 `task <id>: red tests`（commit sha）；失败门禁：`TDD_RED_NOT_FAILING` / `TDD_NO_TESTS` / `TDD_RED_AGENT_FAILED`。
- GREEN 阶段：RED 变更文件**冻结**（从 `files` 白名单剔除，试图改写触发 `sandbox.violation`），仅实现功能 → 重跑 `test_command` 必须 **exit 0 全绿** → 提交 `task <id>: implement`；失败门禁：`TDD_GREEN_FAILED` / `TDD_NO_IMPL_FILES` / `TDD_GREEN_AGENT_FAILED`。
- 机读证据 `task_runs.red_tests/green_tests` JSON：`{ok, exit_code, output, commit, files, at}`；`commit_sha` 为 green commit。

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/requirements/{rid}/build/plan` | S8 LLM 生成/解析 Coding Plan（需 `spec_approved`）→ `stage=coding_plan_ready` |
| POST | `/api/requirements/{rid}/build/start` | 按依赖图创建 TDD tasks 并同步调度；全部 succeeded → `code_review`，否则 `build_failed`（无计划/阶段错 400） |
| GET | `/api/requirements/{rid}/build` | 计划路径 + tasks（含 runs 的 red/green 证据） |
| POST | `/api/requirements/{rid}/code-review` | S9 全新 Review Sub-Agent（独立会话）评审代码/测试/安全 → `docs/review/code-r<N>.json`；无 blocker → `report_ready`；有 blocker → `code_fix_required`；第 3 轮仍 blocker → `code_review_escalated`；非法 findings → 502 `CODE_REVIEW_INVALID` |
| POST | `/api/requirements/{rid}/code-review/fix` | S9 修复：对每个 succeeded task 以冻结测试文件白名单修实现 → **修后重跑测试必须全绿**并提交 `fix code review round N`；测试失败 `CODE_FIX_TESTS_FAILED`；成功回 `code_review` |
| GET | `/api/requirements/{rid}/code-review` | Code Review 轮次/findings/blocker |
| POST | `/api/requirements/{rid}/report` | S10 生成 `docs/reports/<rid>.md`：概览/Spec/ADR 表/Spec Review/任务与提交（TDD）/Code Review/测试结果/**Unresolved Issues 表**；允许 `report_ready`、`code_review_escalated`、`build_failed`；`stage=report_generated` |
| POST | `/api/requirements/{rid}/accept` | **人工最终验收** `{by, confirm, note?, waive_unresolved?}`：仅 human+confirm；存在 unresolved 必须 `waive_unresolved=true` 否则 400 `UNRESOLVED_ISSUES`；写 `decisions(kind=final_acceptance)`，`stage=accepted` |

测试 `backend/tests/test_m14_3.py` 5 例：全链路（plan→TDD red/green 证据+分支提交→code review blocker→fix 重测绿→review clean→报告→人工验收）；red 未失败 `TDD_RED_NOT_FAILING`；green 失败/冻结测试改写触发违规+`TDD_GREEN_FAILED`；3 轮 blocker 升级+报告 unresolved+验收需 waive；Coding Plan 校验规则（缺 yaml/环/缺依赖/命令白名单/DAG 合法）。后端合计 26 passed。

## M15.2 CLI 对等（`code-agent`）

除既有 `project/task/settings llm/serve` 外，新增与 full-dev 流程/Web 对等命令（均支持 `--data-dir`、`--json`）：

```bash
code-agent requirement create --project <pid> --title "..." [--content "..."] [--no-research]
code-agent requirement list --project <pid> | show <rid> | artifacts <rid>
code-agent requirement accept <rid> --by 张三 --confirm human-reviewed [--waive-unresolved] [--note "..."]
code-agent grill questions|show <rid>；grill answer <rid> --round N --answers '{"goal":"..."}'；grill finish <rid> [--skip]
code-agent adr draft|list <rid>；adr accept <rid> --adr fe-ui-0001 --by 张三 --confirm human-reviewed
code-agent spec show|generate|auto-review|fix <rid>；spec next <rid> --decision "..." --by 张三 --confirm human-reviewed
code-agent spec human-review <rid> --comment "..."；spec classify <rid> --round N --classification spec-only --by 张三 --confirm human-reviewed
code-agent spec approve <rid> --by 张三 --confirm human-reviewed
code-agent plan generate|start|show <rid>
code-agent review run|fix|list <rid>
code-agent report generate|show|accept <rid>（accept 支持 --waive-unresolved）
code-agent run --task <task-id>；code-agent status [--project <pid>] [--requirement <rid>]
code-agent settings show|update [--max-concurrency 3] [--default-llm-profile <id>]
```

未安装包时可用 `node scripts/code-agent.mjs ...` 或 `PYTHONPATH=backend python3 -m app.cli ...`；`--by` 与 `--confirm human-reviewed` 由后端强制校验（Agent 名黑名单拒绝）。既有 `ui-flow init/gate/verify-platforms/serve/platforms` 保持不变。

## M15.3 / v3.0.0 发布说明

- 版本 3.0.0（`app/__init__.py`、`pyproject.toml` 含 `pyyaml`）；`docs/platform.md`、`docs/migration-v3.md`、`docs/reviews/2026-12-29-m15-release-review.md`。
- 新增 `GET /api/projects/:id/events`（支持 `since/limit/requirement_id`，requirement 过滤同时匹配其任务事件）、`GET /api/projects/:id/events/stream`（SSE，`follow=0` 可单次读完；仅 header token）、`GET /api/requirements/:id/artifacts`。
- FastAPI 托管 `frontend/dist`（`/api/*` 未匹配返回 JSON 404；未构建时 `/` 返回构建提示）。
- 安全回归 `backend/tests/test_m15_security.py` 3 例；平台 E2E `tests/platform-e2e.test.mjs`（全链路 + Chrome CDP UI，无 Chrome 自动跳过 UI 段）；后端共 **35 passed**，Node **117 passed**。
