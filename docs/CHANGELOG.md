## 3.0.0 — 2026-12-29（Code Agent Platform v3.0.0 · M13–M15 交付）

> 发布：仓库内演进为「Code Agent Platform + Workflow Packs」；旧 `ui-flow` 2.x 工作流保留为 `ui-flow pack`（兼容说明与迁移见 `docs/migration-v3.md`，平台说明见 `docs/platform.md`，发布评审见 `docs/reviews/2026-12-29-m15-release-review.md`）。上一个发布版本 v2.6.0。

### M15.3 平台 E2E / 安全回归 / 发布 v3.0.0
- `tests/platform-e2e.test.mjs`：真实启动 `code-agent serve` + mock OpenAI 兼容 LLM，覆盖 full-dev 全链路（项目 local_dir、需求调研、Grill ≤5 轮、ADR 三域人工 Accept + Agent 名拒绝、下一步决定、Spec 自动 Review、**人工意见 adr-impacting → ADR 重开 + stale → 重新 Accept/Spec v2/Approve**、Coding Plan、TDD red/green 提交证据、Code Review blocker → fix 重跑测试绿 → clean、报告 Unresolved Issues、最终验收）+ events/SSE + React SPA 根路由；**Chrome CDP UI 冒烟**覆盖人工 token 登录、Projects/需求工作台流程图 + 节点侧边栏（操作历史/AI 对话/产物契约）、ui-flow Pack 审阅台、Settings、运行日志 SSE（无 Chrome 环境自动跳过 UI 段）。
- `backend/tests/test_m15_security.py` 3 例：无/错 token 401（SSE query token 也拒绝）、缺/错 CSRF 403、跨站 Origin 403、人工门禁 confirm + 姓名 + Agent 黑名单（API 与服务层，claude/codex/AGENT/gpt-4/pi）、沙箱路径穿越/绝对路径/符号链接逃逸/白名单外写入/shell 元字符/非白名单命令/git push 拒绝/env 脱敏。
- CI：调整顺序为 前端构建 → 安装后端依赖 → Node 单元 + 平台 E2E → 后端 pytest（修改 `.github/workflows/ui-gatekeeper.yml`，ADR `platform-0002` 增补 M15.3 说明）。
- 发布 v3.0.0：根 `package.json`、`backend/app/__init__.py`、`backend/pyproject.toml`（版本 3.0.0 + `pyyaml` 依赖）、`.claude-plugin/plugin.json`；新增 `docs/platform.md`、`docs/migration-v3.md`、`docs/reviews/2026-12-29-m15-release-review.md`；README 增 v3 入口与目录；`package.json` 增 `test:e2e`。
- 验收：Node **117 passed**、后端 pytest **35 passed**、`npm run check` 全绿；遗留 `docs/adr/platform-0002-platform-web-frontend.md` 保持 Proposed（待人工 Accept，Agent 未自评）。


### M13.0 平台治理（见 `docs/adr/adr-0005-code-agent-platform.md` accepted）
- 拍板：仓库内 `ui-flow` 演进为「平台 + Workflow Packs」；技术栈 A（Python 3.12 + FastAPI + React/Vite + SQLite 平台内核；Node `scripts/` 保留为 `ui-flow pack` runtime）；M12 前端并入 M15.1。
- `adr-0005` `supersedes: [toolkit-0001, portal-0001]`（旧 ADR superseded，双向校验通过）；`portal-0002` 补记 M12（accepted）；PLAN 重排为 M13/M14/M15，补 S6 归类机制与 TDD 机读证据、验收 #26；CI 新增 push-to-main 边界/ADR 兜底；发布 2.6.0（M12 后端）。

### M15.2 CLI 对等与旧 CLI 兼容（`backend/app/cli.py`）
- 新增 full-dev 命令组：`requirement create|list|show|artifacts|accept`、`grill questions|answer|finish|show`、`adr draft|list|accept`、`spec show|next|generate|auto-review|fix|human-review|classify|approve`、`plan generate|start|show`、`review run|fix|list`、`report generate|show|accept`、`run --task`、`status --project/--requirement`、`settings show|update`（保留 `project`/`task`/`settings llm`/`serve`）。
- 人工门禁 CLI 同样要求 `--by` + `--confirm human-reviewed`（后端 `HUMAN_CONFIRM_REQUIRED` / `AGENT_NAME_REJECTED`）；`report accept` 支持 `--waive-unresolved`。
- 新增 `scripts/code-agent.mjs`（转发 Python 内核并自动注入 `PYTHONPATH=backend`），`package.json` 增加 `bin.code-agent` 与 `npm run cli`；根 package 保持零运行时依赖。
- 测试：`backend/tests/test_m15_2.py` 3 例（CLI 项目/settings/requirement/artifacts/status；人工门禁 + ADR accept + Spec approve + 报告/验收 waive；Grill/阶段错误）+ `tests/platform-cli.test.mjs` 2 例；后端 32 passed（连同 M15.1 3 例），Node 116 passed。旧 `ui-flow` CLI 子命令与 pack 运行时保持不变。

### M15.1 平台 Web 控制台（React + Vite，含 M12 审阅台并入）
- 新增 `frontend/`：React 18 + Vite 5（独立 `package.json`/lockfile，根 package 保持零运行时依赖）；六页面：Projects、需求工作台（流程图 + 节点侧边栏：操作历史/AI 对话评审历史/产物契约 + 全流程阶段操作与人工门禁 confirm 勾选）、Task 看板（TDD red/green 证据）、运行日志（fetch SSE + token header）、ui-flow Pack 审阅台（嵌入/跳转 M12 门户）、Settings（LLM profile/并发）。
- 后端新增 `GET /api/projects/:id/events`、`GET /api/projects/:id/events/stream`（SSE，支持 since/follow）、`GET /api/requirements/:id/artifacts`（产物读取含路径穿越防护，payload 解析）；FastAPI 托管 `frontend/dist` 与 SPA 回落，`/api/*` 未匹配仍 JSON 404；未构建时根路由返回提示。
- CI：新增 `Frontend build (React+Vite)`（`npm ci --prefix frontend` + `npm run build --prefix frontend`）；ADR `platform-0002-platform-web-frontend.md`（Proposed，deciders pending-review）；`backend/tests/test_m15_1.py` 3 例；后端 29 passed，Node 114 passed。

### M14.3 full-dev S8–S10：TDD Build / Code Review↔修复 / 开发报告 / 人工最终验收（`backend/`）
- 新增 `backend/app/build.py`：Coding Plan Markdown+YAML 解析校验（字段/依赖存在/无环/`test_command` 前缀白名单）、`generate_coding_plan`、`start_build`（依赖图创建 TDD tasks 调 TaskScheduler）、`get_build`；`code_review`（全新 Sub-Agent、`docs/review/code-r<N>.json`、≤3 轮、第 3 轮 blocker 升级 `code_review_escalated`、非法 502 `CODE_REVIEW_INVALID`）、`fix_code_review`（冻结 RED 测试文件、修后必须重跑测试全绿并提交 fix commit、`CODE_FIX_TESTS_FAILED`）、`get_code_reviews`；`generate_report`（`docs/reports/<rid>.md` 含概览/ADR/Spec Review/任务提交/TDD 证据/Code Review/测试结果/Unresolved Issues 表，支持 report_ready/升级/build_failed）、`accept_requirement`（人工 confirm+姓名+Agent 名拒绝；unresolved 需 `waive_unresolved=true`；`final_acceptance` decision）。
- `tasks.py`：新增 `run_tdd_task`（RED 仅写测试→测试必须失败→提交 red；GREEN 冻结测试→实现→测试 exit 0 全绿→提交 green；`red_tests/green_tests` 机读 JSON 证据，失败码 `TDD_RED_NOT_FAILING/TDD_NO_TESTS/TDD_GREEN_FAILED/TDD_NO_IMPL_FILES` 等）；TaskScheduler 自动按 `tdd` 分发；`create_task` 支持 `requirement_id/plan_id/tdd/test_command`。
- `db.py`：tasks 新增 `requirement_id/plan_id/tdd/test_command` 列+迁移；task_runs `red_tests/green_tests` 迁移补全。
- API：`POST /api/requirements/:rid/build/plan|build/start`、`GET .../build`、`GET/POST .../code-review`、`POST .../code-review/fix`、`POST .../report`、`POST .../accept`；`pyyaml` 依赖。
- 测试 `backend/tests/test_m14_3.py` 5 例（全链路 TDD+code review+fix+报告+验收；RED 未失败门禁；GREEN 失败与测试冻结；3 轮 blocker 升级+报告 unresolved+waive 验收；Coding Plan 校验）；后端合计 26 passed。

### M14.2 full-dev S4–S7：Spec / 自动 Review↔修复 / 人工 Review 归类 / 人工 Spec Approve（`backend/`）
- `full_dev.py`：`confirm_next_decision`（人工，decisions.next_decision）、`generate_spec`（PRD/HLD/LLD Markdown → `docs/spec/<rid>.md`，version 递增、`stale=0`、要求 next_decision）、`auto_review_spec`（结构化 findings JSON → `docs/review/spec-r<N>.json`；≤3 轮，无 blocker → human_spec_review，有 blocker → spec_fix_required，第 3 轮仍 blocker → auto_review_escalated；非法 findings → 502）、`fix_spec`（版本递增、回 auto_review_spec）、`request_human_spec_review`（Agent 归类建议 adr-impacting/spec-only + 理由 → `docs/review/human-spec-r<N>.md`）、`confirm_human_spec_review`（**人工确认**；spec-only → LLM 修订 Spec 重走；adr-impacting → ADR 重开 Proposed（DB+文件）、清空 adr/spec 审批时间、`stale=1`、`downstream.stale` 事件）、`approve_spec`（仅人工，stale 拒绝，锁定 spec_approved_at/version）、`get_spec`。
- `db.py`：`decisions.requirement_id` 列+迁移。
- API：`GET /api/requirements/:id/spec`、`POST .../spec/next-decision|generate|auto-review|fix|human-review|human-review/confirm|approve`。
- 测试 `backend/tests/test_m14_2.py` 3 例（全链路 + spec-only 修订 + 审批；adr-impacting 回 ADR 重开与 stale 重跑；3 轮升级 + 非法 findings）；后端合计 21 passed。

### M14.1 full-dev S0–S3：需求/自动调研/GrillMe/ADR 分域 + 人工 ADR Approve（`backend/`）
- 新表/迁移：`requirements` 增加 `content/stage/research_path/grill_rounds/grill_complete/grill_dimensions/adr_approved_at/spec_*` 等列；`rounds` 增加 `payload`；新表 `adrs`（`pk/adr_id/domain/requirement_id/title/path/status/deciders/created_at/accepted_at`，`UNIQUE(project_id, adr_id)`）。
- `full_dev.py`：`create_requirement`（S0 + 自动 S1 调研，失败可重试）、`research_requirement`、`get_grill`/`next_grill_questions`/`answer_grill`/`finish_grill`（7 维度、≤5 轮、`GRILL_ROUNDS_EXCEEDED`/`GRILL_INCOMPLETE`、`skip=true` 直接生成）、`draft_adrs`（fe-ui/be-ui/api 三域 Proposed，候选≥2 被拒需 reason，幂等）、`list_adrs`（missing/pending/all_accepted）、`accept_adr`（confirm + 人工姓名 + Agent 名黑名单；全部 accepted 才 `adr_approved_at` + stage=adr_approved）。
- API 路由：`POST/GET /api/projects/:id/requirements`、`GET /api/requirements/:id`、`POST /:id/research`、`GET /:id/grill`、`POST /:id/grill/questions|answers|finish`、`POST /:id/adr/draft`、`GET /:id/adrs`、`POST /:id/adrs/:adr_id/accept`；产物写入目标仓库 `docs/requirements|research|grill|adr/`，事件入 `events`。
- 测试 `backend/tests/test_m14_1.py` 3 例（全链路 S0→S3 + 人工 ADR 门禁/幂等/事件留痕；未齐备拒 finish + 5 轮上限 + skip 直接生成 + 非法输入；手动调研/重试/标题校验）；后端合计 18 passed。

### M13.3 最小闭环：任务 API/CLI（`backend/`）
- API：`GET/POST /api/projects/{id}/tasks`、`GET /api/tasks/{id}`（任务 + runs）、`POST /api/tasks/{id}/run`（同步执行，`max_steps` 可选）；沿用 token+CSRF 鉴权与统一错误格式。
- CLI：`code-agent task create/list/show/run`（`--file`/`--depends-on`/`--allowed-command` 可重复；`--json` 机读；run 失败/已完成返回非零）。
- 测试 `backend/tests/test_m13_3.py` 3 例（API 全闭环、CLI 端到端、LLM 超时）；后端 pytest 共 15 passed。M13（M13.0–M13.3）完成。

### M13.2 Agent Loop / 工具沙箱 / Git 调度（`backend/`）
- `llm.chat_completion`：OpenAI 兼容 `/chat/completions`（tools/tool_calls、SSE 流式聚合 content/tool_calls deltas、408/409/429/5xx 重试、超时、错误脱敏）。
- `Sandbox`：`read_file`/`write_file`/`edit_file`（仅限 Task `files` 白名单；路径穿越/绝对路径/符号链接逃逸 `SandboxViolation` 并记录 violations）；`glob`/`grep`；`run_shell`（shlex 分词后拒绝 `; && || | > <` 等操作符与 `` ` ``/`$(`，命令前缀必须在 `allowed_commands` 白名单，env 仅白名单变量、不含 API Key/会话 token）；不提供 git 工具。
- `gitops`：每 Task 独立分支 `task/<id>` + worktree `<local_dir>/.worktrees/<taskId>`（写 `.git/info/exclude`）；无 HEAD 自动空初始 commit；`commit_worktree` 本地提交（不自动 push/fetch）；按 local_dir 进程内锁避免并发 `index.lock`。
- `agent.run_agent_loop`：工具循环（`TOOL_DEFS` 7 工具）、`max_steps`、`cancel_event`、`blocking_question`（`inferred_answer`+`inferred_from` → `resolved_decision`；否则 `blocking_question` pending_human 并 blocked）；沙箱违规作为工具错误返回并写 `events(sandbox.violation)`。
- `tasks`：`create_task`（prompt/`files`/`depends_on`/`allowed_commands` 落库，迁移新增 tasks.prompt、tasks.allowed_commands、task_runs.commit_sha/output）；`run_task`（worktree、run 轮次、成功 commit→succeeded；blocked/cancelled/failed 状态与事件；沙箱违规上报）；`TaskScheduler`（依赖图调度、`max_concurrency` 默认读 settings=3、依赖失败/blocked→skipped、`recover_interrupted` running→interrupted 且已完成保留、`resume_interrupted` 重置 worktree 从头重跑）；`list_task_runs`/`list_decisions`。
- 测试 `backend/tests/test_m13_2.py` 6 例（LLM 工具/流式/重试；沙箱白名单/穿越/符号链接/shell/env；task run git/worktree/commit 与越界上报；Blocking Question 双路径；并发 ≤3 与依赖顺序/依赖 blocked skip；重启恢复 resume 与 cancel）。后端 pytest 共 12 passed。

### M13.1 平台内核骨架（`backend/`）
- `backend/app/db.py`：SQLite schema（settings、llm_profiles、projects + 预留 requirements、tasks、task_runs、rounds、decisions、events、jobs），WAL + 外键。
- `backend/app/llm.py`：OpenAI 兼容 `GET {base_url}/models` 连通性检查（urllib 无 SDK、不消费 token、错误脱敏）。
- `backend/app/profiles.py`：LLM profile 与 settings（`max_concurrency` 默认 3、`default_llm_profile_id`）；API key 仅存 `<data_dir>/secrets.json`（chmod 600），不进 SQLite/响应/日志。
- `backend/app/projects.py`：项目模型 —— `local_dir` 必填（绝对、可写、全局唯一 409、必须是 git 仓库根；不存在/非 git → 创建并 `git init -b main`；已是某仓库子目录 → `GIT_SUBDIRECTORY` 拒绝且不创建子目录）；`remote_url` 可选（GitHub HTTPS/SSH 校验，仅设置/更新 `origin`，不自动 pull/fetch/push，不存凭据）；创建前校验 LLM profile 与连通性（失败不产生目录/记录）；`check` 复检目录/可写/git 根/remote/LLM。
- `backend/app/main.py`：FastAPI app 工厂（默认仅 127.0.0.1）；`/api/health`；`/api/session`（csrf）；`/api/projects`（list/create/show/check）；`/api/settings` + `/api/settings/llm-profiles`（list/create/check）；所有写操作需 `X-Platform-Token` + `X-CSRF-Token` + 同源 Origin。
- `backend/app/cli.py`：`code-agent project create/list/show/check`、`settings llm add/list/check`、`serve`；`backend/pyproject.toml`（console script `code-agent`）。
- 测试：`backend/tests/test_m13_1.py` 6 例（schema/鉴权/CSRF/密钥脱敏/项目规则/LLM 校验/CLI）；CI 新增 `Backend tests (Python FastAPI kernel)` 步骤。

# Changelog

## 版本与向后兼容规则

| 变更类型 | 版本 | 兼容性 |
|----------|------|--------|
| `brief_version` / `gate.schema_version` / `tiers.schema_version` 升号；删除或重命名字段；删除合法跃迁；新增 R 规则且无放行路径 | **主版本** | 破坏性：旧 `specs/` 需迁移脚本 |
| 新增可选字段；新增 `references/`；新增 CLI 子命令；新增放行标签 | **次版本** | 向后兼容 |
| 文案、注释、测试、CI 修正 | **修订号** | 向下兼容 |

冻结点：`v1.0.0` 的 Skill 模板（四个 `SKILL.md` 的章节结构与 `<STOP>` 语义）与 CI 动作（`ui-gatekeeper.yml` 的 job 名 `Gate & static checks`、`Mount PR previews`）。修改这两者需升主版本并在本文件记录迁移步骤。

---

## 2.6.0 — 2026-12-29（M12 后端交付 + 治理补齐）

- **M12 完整操作台后端**（`portal-0002` ADR 补记 + 人工 Accepted）：
  - `scripts/lib/jobs.mjs`：受控 Job 执行器 —— action allowlist（6 个枚举 skill + `ready`/`previews-check`/`capture-run`/`adr-sync-index`/`integrate`）、每 feature 串行队列、超时/取消、事件订阅（SSE）、Agent adapter（`agentRunner` 或探测 claude/codex/pi）、`{prompt}` 模板、env 白名单（剥离会话 token）、`runs/<node>/<jobId>.json` 持久化与深拷贝脱敏；`tests/jobs.test.mjs` 7 例。
  - `scripts/lib/portal-data.mjs`：`buildFlow`（节点 done/current/blocked/pending、回环、nextActions、adrs）、`collectHistory`（gate.history/approvals/rejections/waiver/ADR/jobs 归并）、`loadConversations`。
  - `scripts/server.mjs` 新端点：`GET /api/skills`、`POST /api/features`、`GET /api/features/:f/flow|history|conversations|jobs`、`PUT /api/features/:f/docs/:doc`（lint/契约校验返回）、`POST /api/features/:f/previews`（PNG base64/大小/路径校验）、`POST /api/features/:f/adr/accept`（人工 confirm）、`POST /api/features/:f/integrate`、`POST /api/features/:f/jobs`、`GET /api/jobs/:id`、`GET /api/jobs/:id/stream`（SSE）、`POST /api/jobs/:id/cancel`；`tests/server-console.test.mjs` 9 例。
  - 修复底层 bug：多个 CLI 的 `isMain` 在符号链接路径（macOS `/var`、`/tmp`）下失效 → 统一 `isMainModule` realpath 比较（`scripts/lib/paths.mjs`）。
- **治理补齐**：`docs/adr/portal-0002-full-operation-console.md`（回填 M12 决策，Proposed → 人工 accept）；CI 新增 **push 到 main 的边界/ADR 覆盖兜底**（`--base event.before`，缺失回退 `HEAD~1`）。
- **M12 前端/E2E/文档** 并入 v3.0 平台阶段 M15.1（见 PLAN M13/M14/M15 重排）。

## 2.5.3 — 2025-01（门户 approve 后的下一步指引 + 记录展示）

- `web/app.js`：`ui_approved` / `api_integrated` 状态显示下一步 banner（API 阶段已解锁 → 由 Agent 运行 api-integrator 后 `gate.mjs integrate`；可 Reject 返工 / 人工 `reintegrate`），并展示审批记录与打回记录表；已审批后 approve 区提示「已审批（variant …）；仅 ui_ready 可再次 approve」。
- `tests/server.test.mjs` 静态断言 + `tests/web-portal-e2e.test.mjs` approve 后断言「API 阶段已解锁 / api-integrator / 审批记录」；`portal-0001` 勘误。

## 2.5.2 — 2025-01（门户 draft 态审批 UX）

- `web/app.js`：`gate.state === "draft"` 时在审批面板显示 banner「当前 state=draft：需先 ready…draft 状态不可 approve 或 reject」并禁用 Reject 按钮（此前点击会 409），与状态机一致。
- `tests/server.test.mjs` 增加静态断言；`docs/adr/portal-0001` 勘误。

## 2.5.1 — 2025-01（修复：登录后 token 遮罩不消失）

- **`web/styles.css`**：新增全局 `[hidden] { display: none !important; }` —— 此前 `.gate { display: flex; }`（作者样式）覆盖了浏览器默认 `[hidden]{display:none}`，导致登录请求其实成功（`#app` 已填充）但遮罩 `.gate` 永远盖在最上层，视觉上“点进入没反应”。
- **`tests/web-portal-e2e.test.mjs`**：登录成功后新增可见性断言（`getComputedStyle(#token-gate).display === "none"`、`offsetParent === null`、`#app` 可见），防止仅断言 `hidden` 属性而漏掉视觉遮挡的回归。
- **`docs/adr/portal-0001`**：补充勘误记录。版本 2.5.1。

## 2.5.0 — 2025-01（PLAN §5.1 完成：平台验证 · 截图真实执行 · 浏览器 E2E）

- **`scripts/verify-platforms.mjs`**（`ui-flow-verify` / `npm run verify:platforms`）：静态检查（tiers/imports/tokens/包结构）+ 有 tsc 时对 `packages/ui*` 三包 `tsc --noEmit`（新增 `packages/types/peers.d.ts` 最小 peer 类型 shim，tsconfig 去掉 `"types": ["react"]`；`init` OWNED 安装 `packages/types`）+ 工具链矩阵（tsc/cargo/rustc/tauri/gradle/adb/xcrun/xcodebuild）+ `--run-build` 执行 `platforms.<p>.verifyCommand`（`--require-build` 强制），`--json` 机读。
- **真实缺陷修复（首次跑 tsc 发现）**：`packages/ui/src/custom/empty-state/EmptyState.tsx` 缺失引号、`packages/ui/src/tiers.ts` JSON tier 类型转换、`packages/ui-mobile/src/tonic/provider.tsx` tokens 相对路径错误。
- **`capture-previews.mjs --run`**：真实执行平台截图命令（`platforms.<p>.previewCommand` argv 配置、占位符展开；web 内置 Playwright 命令；未配置 → skipped；工具缺失 → missing 可 `--allow-missing` 放行；命令成功但产物缺失/为空 → failed）；`--print`/`--check` 不变。
- **浏览器端 E2E（零依赖）**：`tests/web-portal-e2e.test.mjs` 启动真实 `ui-flow serve` + headless Chrome（CDP over Node 内置 WebSocket）；覆盖 token 错误/正确登录 → feature 列表 → 详情（变体截图/本地预览链接/checklist 逐项）→ 未勾选确认被页面拦截（gate 不变）→ 勾选确认 approve → `gate.json` 写 `source=web`；无 Chrome 或 WebSocket 自动 skip。测试夹具 checklist 补 `- [ ]` 条目。
- **CI/文档/治理**：`ui-gatekeeper.yml` 新增 `Platform verification` 步骤（无 tsc 环境 skip）；新增 `docs/adr/adr-0004-platform-verification-and-execution-tooling.md`（本改动决策记录，含方案 B/C 被拒）；`docs/platforms/{tauri,react-native}.md` 补验证与真实执行章节；troubleshooting §13；README/PLAN §5.1 勾选；版本 2.5.0。
- **测试**：`tests/capture-run.test.mjs` 4 例、`tests/verify-platforms.test.mjs` 4 例、`tests/web-portal-e2e.test.mjs` 1 例；`tests/adr.test.mjs` 计数更新为 12 篇。

## 2.4.1 — 2025-01（补齐验证缺口 + 决策确认 + PLAN 收尾）

- **#1 brief-lint 平台栈决策校验**：非 web 平台若 `ui-flow.config.json#platforms.<p>.stack` 为空 → lint 报错并提示 M6 决策门；`gate ready` / `ui-flow-check` / `brief-lint` CLI 均传入 cfg 校验。
- **#2 `importPatterns` 生效**：`scan-imports.mjs` 读取 `platforms.<p>.importPatterns`（捕获组 1 为模块名）用于原生与平台文件导入提取；默认配置改为真实正则（web JS 模式、desktop/mobile `import\s+...`）；越界行定位不再硬编码 `import` 关键字（支持 `use ...` 等自定义模式）。
- **#3 UI 包内部导入隔离扫描**：`scanImports` 新增 `scanPackageImports` 扫描 `packages/ui(-desktop|-mobile)/src/**`：`ui-desktop` 的 `@tauri-apps/api` 仅 `src/adapters/`、`ui` 的 `antd` 仅 `src/antd/` 且 `@tonic-ui/*` 仅 `src/tonic/`、`ui-mobile` 的 `react-native` 仅 `src/tonic|adapters/`、第三方 RN 适配库仅 `src/adapters/`；跨平台 UI 包互斥。
- **#5 approve 写入前复检**：`approveFeature` 新增 `design-direction` 契约复检（`DESIGN_CONTRACT`）与 `gate.platforms ⊆ enabledPlatforms` 复检（`PLATFORM_NOT_ENABLED`），与 audit 契约、feature ADR accepted、`--platform` 一致、Agent 名黑名单并列；CLI 与 Web 门户共用。
- **#6 Web 门户补齐**：`platforms.<p>.devUrl` 默认（web/桌面 `http://127.0.0.1:5173/?state={state}`）；详情 API 变体返回 `local_preview_base`；页面变体卡片增加「本地预览（success 态）」链接；`checklist.md` 改为逐项复选框展示（本地页面状态，不写回文件）。
- **#7 checklist 模板按平台分组**：`specs/_templates/checklist.md` 增加「平台审批总览」表（平台/feature/变体/待人工审批状态 + 已审批/待审批平台）、AC 表平台列与 feature ADR 行。
- **#8 最小可测**：`tests/server.test.mjs` 增加本地预览字段/checklist 静态断言。
- **#10/#11 文档与决策**：`docs/PLAN.md` 清理“仅规划/未实施/待完成”陈旧措辞与 M6 标题；**D2=A React Native / D4=A 本地截图提交已由用户确认保持默认**；新增「后续可选（需环境）」小节记录真实截图执行、原生编译/tsc、浏览器 E2E。
- 测试：`tests/brief-lint.test.mjs` +1、`tests/platforms-multi.test.mjs` +2（importPatterns/包内隔离、approve 复检）；总计 89 个用例。

## 2.4.0 — 2025-01（工作流全过程遵循 ADR —— feature ADR）

- **工作流 feature ADR**：业务功能开发过程同样遵循 ADR —— 在 `docs/adr/<feature>-NNNN-<slug>.md` 记录架构/设计决策，**编号前缀 = 具体 feature 名**（feature 内序号连续；工具包主题前缀如 `gate-` 同样支持）。见 ADR `adr-0002`。
- 门禁联动：`gate.mjs ready` 要求存在该 feature 的 ADR（proposed 即可）；`approve` 与 `integrate` 要求该 feature 的**所有 ADR 为 accepted**（`FEATURE_ADR_NOT_ACCEPTED`）；`brief-to-variants`/`design-director`/`api-integrator` 读取并遵循 feature ADR；api 集成产生新架构决策需新增 ADR 并人工 accept。
- 人工 Accepted：`scripts/check-adr.mjs --accept <id> --by <人工姓名>`（TTY 交互确认或 `UI_FLOW_HUMAN_CONFIRM=yes`；Agent 名黑名单拒绝；仅 `proposed → accepted`；写入 deciders/date 并自动同步索引）。Agent 只能起草 proposed。
- `scripts/lib/adr.mjs`：`loadFeatureAdrs` / `checkFeatureAdrGate(stage)` / `acceptAdr`；`ui-flow-check` 的 `adr` 步骤按 `gate.state` 复查 feature ADR（`ui_ready` 需存在、`ui_approved/api_integrated` 需全部 accepted）。
- 业务仓库脚手架：`ui-flow init` OWNED 安装 `docs/adr/`（模板 + README：工作流 ADR 流程 + 索引标记）。
- Skill/协议/规则：`brief-griller`（起草 proposed + `references/adr.md`）、`design-director`/`brief-to-variants`（读取遵循）、`ui-gatekeeper`（呈审列出 ADR 与人工 accept 命令）、`api-integrator`（1.5 节）、`specs/README.md §2.2.0`、AGENTS 硬规则第 9 条、安装生成的 `CLAUDE.md`。
- 文档：README、getting-started（§2.4.0 工作流 ADR）、troubleshooting §12 新 6 条；测试 `tests/workflow-adr.test.mjs` 4 例 + `tests/helpers/fixture.mjs` 自动生成 accepted feature ADR/索引，总计 86 个用例。

## 2.3.1 — 2025-01（ADR 编号加 feature 前缀防冲突）

- **ADR 编号规则改为 `<feature>-<NNNN>`**（如 `gate-0001`、`adr-0001`）：文件名 `<feature>-<NNNN>-<slug>.md`，frontmatter `adr` 与文件名完整编号一致；**同一 feature 内序号从 0001 连续递增，不同 feature 允许相同序号**（并行分支/不同主题不再争抢全局号码，见 ADR `adr-0001`）。
- `scripts/lib/adr.mjs`：`ADR_FILE_RE` / `ADR_ID_RE` 更新；`validateAdrDir` 按 feature 分组检查编号连续与重复；`supersedes`/`superseded_by` 使用完整编号；`--changed` 覆盖正则支持前缀文件名。
- 迁移 8 篇回填 ADR：`gate-0001`、`tier-0001`、`init-0001`、`platform-0001`、`tokens-0001`、`contracts-0001`、`portal-0001`、`toolkit-0001`；新增 `adr-0001-feature-prefixed-adr-ids.md` 记录本决策；索引重新生成。
- 文档/模板/PR 模板/AGENTS 硬规则第 8 条、troubleshooting §12、PLAN M11 与 README 同步新编号格式；`tests/adr.test.mjs` 更新并新增「同一序号跨 feature 允许、同 feature 内跳号/重复被拦」用例。

## 2.3.0 — 2025-01（M11：ADR 决策记录体系 —— 全程遵循 ADR）

### 新增
- `docs/adr/`：`_template.md`（frontmatter：adr/title/status/date/deciders/supersedes/superseded_by/related/retrospective；正文 7 章节：背景与问题、约束、候选方案 ≥2 含被拒原因、决策、后果、迁移与兼容、回滚）· `README.md`（SOP + 何时必须写 ADR 的速查表 + 状态流转图 + 自动索引标记段）。
- 回填历史 ADR `0001`–`0008`（retrospective）：状态机与边界、三级隔离、全局安装与平台待办任务、协议 v2.0 与 D1–D4、令牌单一来源、输出契约与 waiver、Server Web 门户安全模型、工具包仓库边界与 ADR 制度本身。
- `scripts/lib/adr.mjs` + `scripts/check-adr.mjs`（bin `ui-flow-adr`? / npm `check:adr`）：命名 `NNNN-<slug>.md` 连续不重复、frontmatter 必填与 status/date、accepted 的 deciders 非 Agent、候选方案 ≥2 与被拒原因、superseded 双向链、索引一致性；`--sync-index` 生成索引；`--changed/--base/--label` 检查受保护/架构路径变更必须附带 ADR（或 `adr-not-needed` 放行）。
- `ui-flow-check` 新增 **`adr` 步骤**（工具包仓库或已启用 `docs/adr` 的仓库生效；业务仓库无 `docs/adr` 自动跳过）。
- `AGENTS.md` 硬规则第 8 条：架构性变更先写 ADR（Proposed → 人工 Accepted），Agent 不得自评 Accepted；`CLAUDE.md`、安装生成的 `CLAUDE.md` 同步。
- `.github/pull_request_template.md`（ADR 勾选与链接 / adr-not-needed 豁免理由）；`CODEOWNERS` 覆盖 `/docs/adr/`。
- 测试：`tests/adr.test.mjs` 7 例（本仓库回填、格式/编号、候选方案与 Agent 限制、替代链、索引一致性、受保护路径覆盖 + 标签放行、`ui-flow-check` 集成），总计 81 个用例。
- 文档：README ADR 章节与命令、troubleshooting §12（10 条 ADR 排查）。

## 2.2.0 — 2025-01（M7–M9：平台隔离底座 · Skill/CI 多平台化 · 并发一致性）

### M7 平台隔离底座
- 新增 `packages/ui-desktop`（D1=B Tauri，`@ui-flow/ui-desktop`）：Tier 1 `tonic/`（`TonicMountDesktop`、`WindowShell`、`AppMenu`、`TrayBadge`、`ShortcutHint`、`SystemDialog`、`windowModeFromEnv`）、Tier 2 `adapters/tauri-adapter/`（唯一允许 `@tauri-apps/api` 的目录）、Tier 3 `custom/_template/`；独立 `tiers.json`。
- 新增 `packages/ui-mobile`（D2=A React Native，`@ui-flow/ui-mobile`）：Tier 1 `tonic/`（`TonicMountMobile`/`mobileTheme`、`NavTabs`、`NavStack`、`SafeArea`、`TouchButton`、`scaledFontSize`、`stateFromEnv`、`FOUR_STATES`）；Tier 2 `adapters/` 说明与 `custom/_template/`；独立 `tiers.json`。
- `component-tier.schema.json`：新增必填 `platform`；路径放宽到 `packages/ui(-desktop|-mobile)/src/(tonic|antd|adapters|custom)/`；`packages/ui/tiers.json` 补 `platform: web`。
- `check-tiers.mjs`：扫描全部 UI 包的 Tier 2/3 目录；校验 `platform`↔包路径、`tier`↔目录、`tierDir`（按 `ui-flow.config.json#platforms`）；保留 Agent 批准与 prefixCls 校验。
- `scan-imports.mjs`：按平台与跨平台导入拦截（web/desktop/mobile/`_shared` 各自允许/禁止清单，Tauri API 仅适配器可用）、原生语言（`.swift/.kt/.java`）按 `bannedImports` 扫描、深度导入拦截扩展三个包。
- `protectedPaths` 纳入 `packages/ui-*/**`、`design/tokens.json`、`design/generated/**`；`CODEOWNERS` 覆盖新包与令牌；`init` OWNED 增加两新包。

### M8 Skill 与 CI 多平台化
- `contracts.mjs`：平台专属审计分类（桌面 `dpi-scaling/screen-reader/keyboard-shortcuts/window-states`；移动 `touch-target/dynamic-type/safe-area/screen-reader`）按 `variant.platform` 启停；`checkAuditReportFile` 从 gate 推导平台；report `platform` 校验与不一致拦截；items category 按平台允许。
- `gate.mjs approve --platform <p>`：必须与 `variant.platform` 一致（`PLATFORM_MISMATCH`）。
- 新增 `scripts/capture-previews.mjs`（bin `ui-flow-capture`，npm run capture）：平台适配器（playwright / tauri-driver / detox/android / detox/ios）四态截图计划 `--print` 与产物校验 `--check`（缺失/空文件报错）。
- Skill 平台化：`design-director` 按平台调子（`references/platforms/*.md`：web/macos/windows/linux/android/ios）；`ui-audit-guidelines` 平台分类与基线（`references/platforms/*.md`）；`brief-griller` 平台题库（`references/platforms/questions.md`）；`brief-to-variants` 截图计划；`ui-gatekeeper` `--platform` 与「已审批/待审批平台」分组呈现；`api-integrator` 视图锁键名取 `viewLockKey`。
- CI `ui-gatekeeper.yml`：预览 artifact/评论按 `specs/<f>/previews/<platform>/` 分组；新增可选 `simulator-previews` job（`vars.UI_FLOW_SIMULATOR_PREVIEWS == 'true'`，workflow_dispatch）。

### M9 并发、一致性与发布
- `tests/platform-concurrency.test.mjs`：`orders-web` / `orders-macos` / `orders-android` 三 worktree 并行（D3=B 拆 feature）：web 审批后仅自身 api 放行；macos 未审批 api 阻断；android 打回仅自身回 draft 不串写；合并后主分支 `ui-flow-check` 通过（platforms 启用 web, macos, android）。
- `tests/cross-agent.test.mjs` 增加平台一致性：三 Agent 的 macos 平台调子与 macos/android 审计 3×3 交叉通过（必需分类 12 项、forbidden:n 全覆盖）。
- `tests/platforms-multi.test.mjs`（4 例）：多平台导入扫描、平台审计契约、capture-previews、approve `--platform`。总计 74 个用例通过。
- 文档：`docs/platforms/tauri.md`、`docs/platforms/react-native.md`（环境/结构/截图/审计/签名）；troubleshooting §11 多平台排查。

## 2.1.0 — 2025-01（M10：Server Web 页面 —— review UI + approve/reject）

### 新增
- `scripts/server.mjs`（零新增运行时依赖）：`ui-flow serve [--port 4173] [--host 127.0.0.1]`；默认仅监听本机；启动时 TTY 打印一次性会话 token；`web/` 单页前端（`index.html` · `app.js` · `styles.css`，无外部依赖）。
- 页面能力：feature 列表（state/platforms/已批/blocker/待确认平台任务）· 详情（`brief.md` · `design-direction.md` · 变体四态截图并排与放大 · `audit-report` 摘要与 checks · `checklist.md`）· **人工审批面板**（approve：选变体/备注/blocker 需 waiver ≥8 字/勾选人工确认；reject：原因 ≥8 字/可选变体/`--purge` 清理/勾选人工确认）。
- 共享实现：`scripts/lib/approve.mjs` 抽出 approve/reject 逻辑（含 audit 契约、blocker/waiver、人工确认 hook、purge 清理），CLI（`gate.mjs`）与 server 共用同一状态机；`gate.schema.json` 的 approval/rejection 新增可选 `source: "cli" | "web"`。
- 防 Agent 自助审批：token（`X-Ui-Flow-Token` / Bearer / 预览 `?token=`）+ `X-CSRF-Token` + 同源 Origin + `confirm: "human-reviewed"` + AGENTS.md 硬规则第 7 条（Agent 不得读取 token 或调用审批 API）。
- API：`GET /api/session` · `GET /api/features` · `GET /api/features/:feature` · `GET /previews/:feature/*` · `POST /api/features/:feature/approve` · `POST /api/features/:feature/reject`；状态码 401/403/400/404/409/415。
- 并发：同一 feature 的审批写操作串行锁排队，冲突返回 409（`ILLEGAL_TRANSITION`），`history` 无重复。
- 安装/CLI：bin 新增 `ui-flow-serve`；`ui-flow serve` 子命令；`init` 的 MANAGED 增加 `web/`。
- 测试：`tests/server.test.mjs` 6 例（静态页零依赖、鉴权+预览穿越、防绕过与 CLI 字段一致、blocker waiver、reject+purge、并发串行化），总计 68 个用例。
- 文档：`docs/server.md`（启动/页面/安全模型/API/与 CLI 等价/状态码）、README、getting-started（Web 审批）、troubleshooting（§10 门户排查）、CHANGELOG。

## 2.0.0 — 2025-01（M6：协议 v2.0 多平台基座；破坏性主版本）

### 决策门（已拍板，见 docs/PLAN.md M7）
- D1 桌面栈 = **Tauri**；D2 移动栈 = React Native（默认）；D3 平台粒度 = **按平台拆 feature 分阶段解锁**；D4 截图产物 = 本地生成提交（默认）。

### 协议 v2.0（破坏性）
- `brief.md` frontmatter 必填 `platforms`（`web|macos|windows|linux|android|ios` 数组）。
- `gate.json`：`schema_version: 2`；新增 `platforms[]`（ready 时同步自 brief）；`variants[].platform` 必填且 `path` 要求 `features/<f>/ui/<platform>/V<n>`；`approvals[].platform` 由状态机填入；每个声明平台必须有变体（`PLATFORM_VARIANT_MISSING` / `VARIANT_PLATFORM_UNDECLARED`）。
- `api_integration.view_locks{<platform>: path}` + `view_verified{<platform>: bool}` 取代 `dom_lock_path` / `dom_verified`；集成必须覆盖全部声明平台（`VIEW_LOCK_MISSING` / `PLATFORM_VIEW_UNVERIFIED`）。
- `history` 新增 `migrate` 事件；`scripts/migrate-v2.mjs`（`--dry-run`）自动迁移 `ui/V<n>` → `ui/web/V<n>`、`previews/<platform>/`、`dom-lock.json` → `view-lock.web.json`、brief/gate/variants/api-integration。
- 目录布局：`features/<f>/ui/<platform>/V<n>`、`features/<f>/ui/_shared/`、`specs/<f>/previews/<platform>/`。

### 令牌单一来源
- `design/tokens.json` 为唯一真源；`scripts/gen-tokens.mjs` 生成 `design/tokens.css` + `design/generated/{swift,compose,winui,rn}`；`ui-flow-check` 新增 `tokens` 步骤（`--check` 校验一致性）。
- 迷你 Schema 校验器补齐 `minProperties` / `uniqueItems`。

### 配置模型
- `ui-flow.config.json#platforms`：每个平台的 `stack` / `uiPackage` / `tierDirs` / `bannedImports` / `importPatterns` / `previewAdapter` / `viewLockKey`；`protocol_version: 2`；六个平台默认值内建。

### 全局安装与平台启用管理
- 全局安装：`npm install -g github:vince6799/ui-flow` → `ui-flow init --platforms web,macos`；也可用 `npx github:vince6799/ui-flow init …`。
- `init --platforms <list>`：初始化时指定本仓库启用的平台（默认 `web`），写入 `ui-flow.config.json#enabledPlatforms`；每个启用平台的 `platforms.<p>` 配置条目自动补齐。
- 新命令 `ui-flow platforms list | add <p1,p2> | start <p1,p2> | remove <p1,p2>`（`scripts/platforms.mjs`，bin `ui-flow-platforms`，`npm run platforms`）：
  - **后期新增平台** `platforms add` → 写入 `platformTasks`（`status: pending`，未完成待办任务），**不直接启用**；
  - **用户确认什么时候开始** `platforms start` → 任务 `pending → active`（记 `startedAt`），平台进入 `enabledPlatforms`；
  - `platforms remove`：取消待办任务或移除启用平台（至少保留一个）；`platforms list`：已启用 / 待确认任务 / 可用平台。
- 门禁与 CI：`gate.mjs ready` 拒绝未启用平台并给出 add/start 提示；`ui-flow-check` 新增 `platforms` 步骤（gate 平台必须 ⊆ enabledPlatforms；`platformTasks` 与 `enabledPlatforms` 状态一致校验）；`AGENTS.md` 硬规则第 6 条：pending 平台只能由用户确认后 `start`，Agent 不得自行启用。
- 测试：`tests/platforms-cli.test.mjs`（4 例，含 `npm pack` → `npm install -g --prefix` 全局安装冒烟）。

### 测试
- `tests/platform-v2.test.mjs`（7 例）：brief platforms lint、多平台状态机、gate.mjs ready 平台校验、migrate-v2（dry-run/真实/幂等）、tokens 生成与漂移检测、config 平台模型。总计 58 个用例通过。

## 1.1.0 — 2025-01

### 新增
- `scripts/init.mjs`：一键激活。`npx github:vince6799/ui-flow init [--target] [--agents] [--copy] [--force] [--status]`，安装工具包、生成 Claude Code / Pi / Codex / Cursor 入口、校验无分叉；幂等，目标仓库拥有的文件默认保留。`package.json` 增加 `bin.ui-flow`。
- Skills：`design-director`（定调子，反 AI 模板腔）、`ui-audit-guidelines`（门禁前审计，只出报告不改 DOM），含 `references/`。
- `scripts/lib/agents.mjs`：入口生成/校验重构为模块；新增分叉检测（`skills/` 之外的 `SKILL.md`、陈旧入口）；软链接校验改为真正比对 `readlink` 目标（旧版因 EISDIR 从未实际比对）；`--copy` 改为整目录副本以保留 `references/`。
- `docs/PLAN.md`：v1.1 增量计划与进度清单。
- 初始化前置：`gate.mjs` 与 `ui-flow-check.mjs` 在未初始化的 UI 开发仓库中拒绝运行并提示 `npx github:vince6799/ui-flow init`；`AGENTS.md` 硬规则第 0 条与 `CLAUDE.md` 模板要求「先初始化再执行 Skill」；工具包仓库不视为 UI 开发仓库。
- 工具包仓库边界：`.uiflow-toolkit` 标记 + `scripts/check-scope.mjs`（`ui-flow-check` 的 `scope` 步骤，CI 强制）——本仓库只允许工作流相关内容，拦截 `features/` `api/` 业务 `specs/<feature>/`；`init` 不复制该标记。

- 输出契约：`scripts/lib/contracts.mjs` + `scripts/skill-output-check.mjs`（design-direction 五章节/基调词 5–8/Tier 2·3 登记联动/禁止效果拦截；audit-report 八分类 + `forbidden:n` 覆盖 + 越界字段禁止 + blocker 一致性）。
- 门禁接线：`gate.mjs ready` 要求 design-direction 通过契约；`approve` 要求 audit-report 通过且 `blocker_count === 0`，或人工 `--waive-audit "<原因≥8字>"` 写入 `approvals[].audit_waiver`（`gate.schema.json` 新增可选字段）；`ui-flow-check` 新增 `outputs` 步骤。
- Skill 接入：`brief-to-variants` 先确保 design-direction 通过契约并遵守禁止清单；`ui-gatekeeper` 呈审前调用 `ui-audit-guidelines` 并提示 `--waive-audit`。
- 测试：`tests/contracts.test.mjs`（契约校验与门禁拦截）、`tests/cross-agent.test.mjs`（三 Agent 产出样例 + 3×3 交叉 + 越界样例拒绝 + 入口字节一致），总计 50 个用例。
- 文档：README 技能/门禁表与命令、getting-started 输出契约自检、troubleshooting 新错误码。

## 1.0.0 — 2025-01

首个冻结版本。

### M1 协议与 Schema
- `specs/README.md`：brief.md 七章节与 `ASSUMPTION` 标记规范；gate.json 四状态七跃迁；三级降级记录；R1–R6 边界规则；worktree 规范。
- `specs/_schemas/`：`gate`、`component-tier`、`brief-frontmatter` JSON Schema。
- `specs/_templates/`：brief / gate / variants / checklist / api-integration。

### M2 Skills
- `brief-griller`：草稿先行、≤2 轮选择题、`(default)` 标注、超轮降级为 ASSUMPTION。
- `brief-to-variants`：只读 brief、2–3 个实质差异变体、四态 Mock + 截图、硬禁区、输出后 `<STOP>`。
- `ui-gatekeeper`：checklist 生成、截图证据、打印人工命令、落盘确认、打回重跑交接。
- `api-integrator`：`assert-api-allowed` 强前置、OpenAPI→DTO、DOM 锁、冲突上报、`integrate` 落盘。

### M3 隔离底座
- `packages/ui`：`@ui-flow/ui`，Tier 1 `tonic/`（版本收口）、Tier 2 `antd/`（`prefixCls` + `StyleProvider` 隔离）、Tier 3 `custom/`（模板 + EmptyState）。
- `tiers.json` 登记与 `check-tiers.mjs`；`scan-imports.mjs` 裸导入拦截；`CODEOWNERS`。

### M4 CI 与并发
- `.github/workflows/ui-gatekeeper.yml`：静态检查、PR 边界门禁、Agent 同步校验、测试、预览 artifact + 评论。
- `scripts/worktree.sh`；`tests/worktree-concurrency.test.mjs`（3 worktree：阻断 / 阻断 / 打回清理 / 合并无串写）。
- `sync-agents.mjs` → `.claude/skills` · `.agents/skills` · `.cursor/rules` · `AGENTS.md`。

### M5 文档
- `docs/getting-started.md`、`docs/troubleshooting.md`、本文件。
