> **迁移说明（2026-12-29）**：产品名已拍板为 **Kilnmark**，开发从零在 `~/project/vince/Kilnmark` 重新开始；本文件已扩写为完整 PRD（v3.0.0 全部功能基线 + v4 需求），其权威副本维护于新仓库 `docs/PRD.md`，本仓库（`ui-flow` v3.0.0）作为来源归档。原「v4 规划草案」的命名候选/架构/导航树/路线图内容已并入下方 PRD §1、§9、§11 与新仓库 `docs/ROADMAP.md`。

# Kilnmark 产品需求文档（PRD）

| 项目 | 内容 |
|------|------|
| 产品名 | **Kilnmark**（中文：窑印） |
| Slogan | *Framed in the kiln, sealed at the gate.* —— 入窑有架，出窑有印 |
| 文档版本 | 4.0-draft（2026-12-29） |
| 状态 | 需求基线：§3–§8 已在 `ui-flow` v3.0.0 实现；§9 为 v4 新增需求（待按 ADR 流程拍板后实现） |
| 来源 | `ui-flow` v3.0.0（M1–M15）全部功能 + 《项目重构与升级需求文档》（v4） |
| 决策记录 | `docs/adr/`（ADR-0001 起）；路线图见 `docs/ROADMAP.md` |

> 名字含义：**Kiln**（窑）= 受控的分阶段过程（需求 → 调研 → Grill → ADR → Spec → TDD → Review → 报告）；**Mark**（印）= 每个门禁由具体的人签章、可审计；**Frame**（架）= Agent 运行时的边界（沙箱、白名单、依赖图）。口号里的「架」即第三层含义。

---

## 1. 产品定位

### 1.1 一句话

面向**个人或公司内部**部署的 AI Agent 研发协作平台：把需求调研、ADR 决策、Spec 评审、TDD 开发、UI 变体与人工门禁、Code Review 整合为**可控、可审计**的多 Agent 研发流水线。UI 开发工作流（原 `ui-flow`）成为平台的第一个 **workflow pack**。

### 1.2 目标用户

| 用户 | 诉求 |
|------|------|
| 个人开发者 | 本机一键启动，让 Agent 按流程完成从需求到代码的全过程，关键节点自己把关 |
| 研发团队 / 公司 | 内网部署，多成员按角色协作（开发 / 审批 / 管理），所有审批与运行可追溯 |
| AI 模型管理员 | 统一管理 LLM Profile、Endpoint 与密钥，不被无关成员触碰 |

### 1.3 核心价值

1. **流程可控**：每一步有明确阶段、产物与门禁；Review 循环最多 3 轮，超轮升级人工。
2. **人工不可绕过**：ADR Accept、Spec Approve、归类确认、UI Approve/Reject、最终验收只能由人执行；Agent 名被拒绝；审批绑定真实用户。
3. **边界清晰**：Sub-Agent 只能在白名单文件、白名单命令内工作；git 只由调度器执行；密钥与会话不进入 Agent 环境。
4. **可审计**：所有状态变化、Agent 调用、审批都写入事件流；开发报告自动汇总 ADR/Spec 版本、Review 轮次、提交与测试证据、未解决问题。

### 1.4 非目标（v4 不做）

公网 SaaS 化、多节点横向扩展、SSO/OAuth 企业登录（作为后续扩展点预留）、通用交互式聊天式编码助手。

---

## 2. 术语

| 术语 | 定义 |
|------|------|
| Project（项目） | 一个本地 git 仓库（`local_dir`），是工作根目录、git 根与沙箱边界；文档产物写入其 `docs/` |
| Requirement（需求） | 一条进入流水线的需求，`stage` 从 `intake` 流转到 `accepted` |
| Grill / GrillMe | 7 维度需求拷问，最多 5 轮，每轮最多 5 道选择题，可跳过 |
| ADR | 架构决策记录，分 `fe-ui` / `be-ui` / `api` 三域草拟，人工 Accept |
| Spec | PRD + HLD + LLD 文档（`docs/spec/<rid>.md`），带版本号 |
| 自动 Review | 全新 Sub-Agent 对 Spec/代码的结构化评审，输出 findings（blocker/major/minor） |
| Coding Plan | Markdown 内 YAML 任务依赖图（`docs/coding-plan/<rid>.md`） |
| TDD 证据 | `task_runs.red_tests`（实现前失败测试 + commit）与 `green_tests`（实现后全量通过 + commit） |
| Gate（门禁） | 必须由人确认的节点：ADR Accept、下一步决定、Spec Approve、归类确认、UI Approve/Reject、最终验收 |
| Pack | 可插拔的工作流包；`ui-flow pack` = UI 变体开发工作流（6 个 Skill + 门禁状态机） |
| LLM Profile | OpenAI 兼容接口配置（base_url / model / 本机密钥） |
| Sandbox | Sub-Agent 的工具执行环境（文件白名单、命令白名单、环境变量脱敏） |
| Data Dir | 平台运行状态目录（SQLite + 密钥文件），默认 `~/.kilnmark` |

---

## 3. 功能需求 · 平台内核（已在 v3 实现）

### FR-1 项目与设置

| 编号 | 需求 | 规则 | 验收 |
|------|------|------|------|
| FR-1.1 | 新建项目 | `local_dir` 必填：绝对路径、可写、全局唯一、必须为 git 仓库根；非 git 自动 `git init -b main`；子目录拒绝 | 重复 409；子目录 400；非 git 自动初始化；`git_branch` 返回 |
| FR-1.2 | GitHub 远端可选 | `remote_url` 可为 HTTPS/SSH，仅写入 `origin`；**不自动 fetch/pull/push**，不保存凭据 | 仅设置 origin；无网络请求 |
| FR-1.3 | 项目检查 | 校验目录存在/可写、git 根、分支、远端、LLM 可用 | 返回逐项 `checks{ok, detail}` |
| FR-1.4 | LLM Profile | 增/查/连通性检查（`GET /models`）；API Key 仅存本机 `secrets.json`（权限 600），不入 SQLite、不出现在响应与日志 | 错误脱敏测试 |
| FR-1.5 | 平台设置 | `max_concurrency`（默认 3）、默认 LLM Profile | 保存后调度器读取 |
| FR-1.6 | 服务与鉴权 | 默认仅监听 `127.0.0.1`；除 `/api/health` 外全部需会话 token；写操作需 CSRF + 同源 Origin | 401/403 测试 |

### FR-2 Agent 运行时（Sub-Agent）

| 编号 | 需求 | 规则 | 验收 |
|------|------|------|------|
| FR-2.1 | 工具循环 | OpenAI 兼容 `tools/tool_calls`；工具：`read_file` `write_file` `edit_file` `glob` `grep` `run_shell` `blocking_question`；`max_steps` 上限；可取消 | mock LLM 单测 |
| FR-2.2 | LLM 客户端 | 流式聚合；408/409/429/5xx 重试；超时；错误脱敏 | 单测 |
| FR-2.3 | 文件沙箱 | 仅 `files` 白名单内读写；路径穿越、绝对路径、符号链接逃逸一律拒绝并记 `sandbox.violation` | 单测 + 安全回归 |
| FR-2.4 | Shell 沙箱 | shlex 分词后拒绝 `; && || \| > <` 与反引号/`$(`；命令前缀必须在 `allowed_commands`；环境变量仅白名单（不含 API Key/会话 token）；无 git 工具 | 单测 |
| FR-2.5 | 阻塞问题 | Agent 可提 `blocking_question`；若同时给出 `inferred_answer + inferred_from` 则自动记录为 `resolved_decision`，否则任务进入 `blocked` 等待人工 | 单测 |
| FR-2.6 | Git 调度 | 每 Task 独立分支 `task/<id>` + worktree `.worktrees/<id>`（写入 `.git/info/exclude`）；仅本地 commit；按仓库加锁防 `index.lock` 竞争 | 单测 + 并发测试 |
| FR-2.7 | 任务调度 | 按 `depends_on` 依赖图调度；并行上限取设置（默认 3）；依赖失败/blocked 的任务 `skipped` | 并发 ≤3、顺序正确 |
| FR-2.8 | 重启恢复 | 服务重启后 `running` → `interrupted`，整 Task 重跑；已完成 Task 保留 | 单测 |
| FR-2.9 | 任务 API/CLI | `GET/POST /api/projects/:id/tasks`、`GET /api/tasks/:id`、`POST /api/tasks/:id/run`；CLI `task create/list/show/run` | pytest + CLI 测试 |

---

## 4. 功能需求 · full-dev 流水线 S0–S10（已在 v3 实现）

阶段流转：
`intake → research_failed(可重试) → grill → adr → adr_review → adr_approved → auto_review_spec → spec_fix_required ⇄ auto_review_spec → human_spec_review → human_spec_classify_pending → (auto_review_spec | adr) → spec_approved → coding_plan_ready → building → code_review | build_failed → code_fix_required ⇄ code_review → report_ready | code_review_escalated → report_generated → accepted`

| 阶段 | 需求 | 规则 | 产物 / 事件 |
|------|------|------|-------------|
| S0 需求 | `POST /api/projects/:id/requirements` | 标题必填；可关闭自动调研 | `docs/requirements/<rid>.md` |
| S1 自动调研 | 创建后自动执行，失败进入 `research_failed` 可重试 | 调研 Sub-Agent 输出 Markdown | `docs/research/<rid>.md` |
| S2 GrillMe | 7 维度：goal / users / scope / acceptance / constraints / edge_cases / non_functional | ≤5 轮；每轮 ≤5 题、每题 ≥2 选项且有默认值；未齐备 `finish` 被拒；`skip=true` 直接生成 | `docs/grill/<rid>.md` |
| S3 ADR 分域 | `POST /adr/draft` 生成 fe-ui / be-ui / api 三域 | 候选方案 ≥2 且被拒方案必须给 reason；全部 Proposed；人工 Accept（confirm + 姓名 + Agent 名黑名单）；全部 accepted 才进入 `adr_approved` | `docs/adr/<domain>-NNNN-<slug>.md` |
| S4 下一步决定 | 人工确认技术选型/方案 | 写入 `decisions(kind=next_decision)`；无决定不能生成 Spec | — |
| S4 Spec | `POST /spec/generate` | 生成 PRD/HLD/LLD Markdown；`spec_version+1`；清 `stale` | `docs/spec/<rid>.md` |
| S5 自动 Review | 全新 Sub-Agent 结构化评审 | findings severity ∈ blocker/major/minor；无 blocker → `human_spec_review`；有 blocker → `spec_fix_required`；第 3 轮仍 blocker → `auto_review_escalated`；非法输出 502 | `docs/review/spec-r<N>.json` |
| S5 修复 | `POST /spec/fix` | 按 blocker findings 修订，版本递增，回到自动 Review | — |
| S6 人工意见 | `POST /spec/human-review {comment}` | Agent 给出归类建议 `adr-impacting | spec-only` + 理由，等待人工确认 | `docs/review/human-spec-r<N>.md` |
| S6 归类确认 | 人工 confirm | `spec-only`：修订 Spec 重走自动 Review；`adr-impacting`：**全部 ADR 重开 Proposed（DB+文件）、清空审批时间、`stale=1`、下游 stale 事件**，须重新 Accept ADR 并重新生成 Spec | `adrs.reopened`、`downstream.stale` |
| S7 Spec Approve | 人工 confirm；`stale` 时拒绝 | 锁定 `spec_version` 与 `spec_approved_at` | `spec.approved` |
| S8 Coding Plan | `POST /build/plan` | Markdown 内唯一 YAML：`tasks[{id,title,prompt,depends_on,files,acceptance,test_command,allowed_commands}]`；校验字段、依赖存在、无环、`test_command` 在白名单前缀内 | `docs/coding-plan/<rid>.md` |
| S8 TDD Build | `POST /build/start` | RED：仅写测试，`test_command` 必须失败且存在测试文件变更 → 提交 red；GREEN：冻结测试文件，仅写实现，`test_command` 必须 exit 0 → 提交 green；失败码 `TDD_RED_NOT_FAILING / TDD_NO_TESTS / TDD_GREEN_FAILED / TDD_NO_IMPL_FILES` | `task_runs.red_tests / green_tests`（`{ok, exit_code, output, commit, files, at}`） |
| S9 Code Review | 全新 Sub-Agent 评审代码/测试 | ≤3 轮；blocker → `code_fix_required`；第 3 轮仍 blocker → `code_review_escalated` | `docs/review/code-r<N>.json` |
| S9 修复 | `POST /code-review/fix` | 冻结 RED 测试文件修实现；**修后必须重跑测试全绿**并提交；失败 `CODE_FIX_TESTS_FAILED` | fix commit |
| S10 开发报告 | `POST /report` | 概览、ADR 表、Spec Review、任务与提交（TDD 证据）、Code Review、测试结果、**Unresolved Issues 表**；允许 `report_ready / code_review_escalated / build_failed` | `docs/reports/<rid>.md` |
| S10 人工验收 | `POST /accept` | 仅人工；存在未解决问题需显式 `waive_unresolved=true` | `decisions(kind=final_acceptance)` |

---

## 5. 功能需求 · Web 控制台 v3（已实现）

| 页面 | 功能 |
|------|------|
| 登录 | 输入终端打印的一次性 token（v4 改为账号密码，见 FR-9） |
| Projects | 新建项目（`local_dir` 必填、远端可选、LLM Profile）、列表、项目检查、进入工作台 |
| 需求工作台 | 新建需求 + 自动调研；流程状态图（节点 = 阶段，点击打开侧边栏：操作历史 / AI 对话与评审记录 / 产物契约内容）；全流程阶段操作；人工门禁「我已人工审阅」+ 人工姓名 |
| Task 看板 | 任务状态/依赖/文件/分支；runs 的 RED/GREEN 证据与 commit；手动运行 |
| 运行日志 | 事件列表 + SSE 实时流（fetch 携带 token，不走 URL） |
| ui-flow Pack 审阅台 | 嵌入 / 新标签打开目标仓库的 `ui-flow serve` 门户（保留全部 pack 能力） |
| Settings | LLM Profile 增查与连通性、并行上限、默认 Profile |

支撑 API：`GET /api/projects/:id/events`（since/limit/requirement 过滤）、`GET .../events/stream`（SSE）、`GET /api/requirements/:id/artifacts`；FastAPI 托管 `frontend/dist`。

---

## 6. 功能需求 · CLI（已实现，v4 更名为 `kilnmark`）

| 命令组 | 子命令 |
|--------|--------|
| `project` | `create --dir <path> [--remote <url>] [--name] [--llm-profile]`、`list`、`show`、`check` |
| `task` | `create --title --file --depends-on --allowed-command`、`list --project`、`show`、`run` |
| `requirement` | `create --project --title [--content] [--no-research]`、`list`、`show`、`artifacts`、`accept --by --confirm [--waive-unresolved]` |
| `grill` | `questions`、`answer --round --answers`、`finish [--skip]`、`show` |
| `adr` | `draft`、`list`、`accept --adr --by --confirm` |
| `spec` | `show`、`next --decision --by --confirm`、`generate`、`auto-review`、`fix`、`human-review --comment`、`classify --round --classification --by --confirm`、`approve --by --confirm` |
| `plan` | `generate`、`start`、`show` |
| `review` | `run`、`fix`、`list` |
| `report` | `generate`、`show`、`accept --by --confirm [--waive-unresolved]` |
| 其它 | `run --task`、`status [--project] [--requirement]`、`settings llm add|list|check`、`settings show|update`、`serve --host --port --token --data-dir` |

通用：`--json` 机读输出；人工动作强制 `--by` + `--confirm human-reviewed`；错误以 `[CODE] message` 输出到 stderr 并返回非零。

---

## 7. 功能需求 · `ui-flow pack`（UI 开发工作流，已在 v3 实现，随平台保留）

### 7.1 六个 Skill（按顺序，每个以 `<STOP>` 结束等待人工）

| 顺序 | Skill | 职责 | 终止条件 |
|------|-------|------|----------|
| 1 | `brief-griller` | 草稿先写完整 brief，未知项标 `ASSUMPTION`；最多 2 轮选择题；超轮自动降级 | brief `status: ready` 且 lint 通过 |
| 2 | `design-director` | 定调子（企业控制台密度、Tonic UI v3 语义），输出 `design-direction.md` | 契约校验通过 |
| 3 | `brief-to-variants` | 只读 brief，产出 2–3 个实质差异变体，每个覆盖 empty/loading/error/success 四态并截图；`gate → ui_ready` | 输出对照表，不审批 |
| 4 | `ui-audit-guidelines` | 门禁前交互与可访问性审计（对齐、等宽数字、三态、文案、对比度、键盘），只出报告 | 报告生成 |
| 5 | `ui-gatekeeper` | 生成 checklist、挂载截图与审计证据；**打印** approve/reject 命令交人工 | 呈审后 |
| 6 | `api-integrator` | `ui_approved` 后才写 `api/`；OpenAPI→DTO 映射、DOM 锁、冲突上报 | integrate 成功 |

### 7.2 门禁状态机与边界规则

- 状态：`draft → ui_ready → ui_approved → api_integrated`；`reject` 回到 `draft`（可选 `--purge` 清理 `api/` 产物）；历史可重放校验，手改 `gate.json` 被拦截。
- 规则：**R1** 业务 UI（`features/**`）不得与 `packages/ui/**`、`design/tokens.css` 同批变更（需 `ui-infra` 标签或拆分）；**R2** `ui_approved !== true` 时禁止变更 `api/`；**R3** 修改令牌需 `design-tokens` 标签；**R6** 审批人不得为 Agent 名。
- 人工审批：approve 需选变体、备注、有 blocker 时填写豁免原因（≥8 字）、勾选「我已人工审阅」（`confirm: "human-reviewed"`）；reject 需原因（≥8 字）。
- 工作流开发同样遵循 ADR：`gate ready` 要求存在该 feature 的 ADR，`approve`/`integrate` 要求全部 accepted。

### 7.3 组件隔离与设计令牌

- 三级隔离：Tier 1 `tonic/` 原语 → Tier 2 `antd/` 适配器 → Tier 3 `custom/` 自建；降级必须在 `tiers.json` 登记（原因、审批人、时间）。
- `features/**` 只能从 `@ui-flow/ui` 导入，禁止直接导入 `antd`、`@ant-design/*`、`@tonic-ui/*`（扫描器 + CI）。
- `design/tokens.json` 为唯一来源，生成 `tokens.css` 与 Swift/Compose/WinUI/RN 产物，CI 校验一致性。

### 7.4 多平台与初始化

- `ui-flow init --platforms web,macos,...` 全局安装到业务仓库（托管文件始终更新；`ui-flow.config.json`、`tokens.css`、`CODEOWNERS`、`packages/ui`、`CLAUDE.md` 为目标仓库拥有，缺失才创建）；跨 Agent 同步 `.claude/skills`、`.agents/skills`、`.cursor/rules`、`AGENTS.md`。
- 平台：web（React + Tonic）、macos/windows/linux（D1 = Tauri）、android/ios（D2 = React Native）；D3 按平台拆 feature 分阶段解锁；D4 本地截图提交。新增平台进入待办，需用户确认 `platforms start` 才启用。
- `verify-platforms`（静态 + tsc 可选 + 工具链矩阵 + verifyCommand）、`capture-previews --run`（Playwright/CDP 截图）。

### 7.5 Server 门户（`ui-flow serve`）

- 默认 `127.0.0.1:4173`，一次性 token + CSRF + 同源；功能：feature 列表（状态/平台/已批版本/blocker/待确认平台）、变体四态截图与本地预览、审计报告、契约状态、人工 approve/reject/waiver、文档只读与 checklist 逐项、创建 feature、文档编辑（brief/design-direction/audit-report/checklist 带校验）、流程图 + 节点侧边栏（操作历史 / AI 对话历史 / 产物契约）、Skill 运行与流式日志（job 可取消）、截图上传（仅 PNG，≤5MB）、ADR accept、`integrate`（`ui_approved` 强校验）。

### 7.6 CI 护栏

静态检查（brief lint、gate 校验、裸导入扫描、降级登记、平台、令牌、init、范围、输出、ADR）→ PR 边界与 API 门禁 / push 到 main 的边界与 ADR 兜底 → 平台验证 → 跨 Agent 同步一致性 → 单元测试与 worktree 并发模拟 → 预览挂载与 PR 评论索引。

---

## 8. 非功能需求（已实现，v4 继续遵守）

| 编号 | 需求 |
|------|------|
| NFR-1 | 技术栈：Python 3.12 + FastAPI + SQLite（WAL）；前端 React 18 + Vite 5；Node `scripts/` 零运行时依赖 |
| NFR-2 | 安全：仅本机监听；token/CSRF/Origin；人工门禁服务层与 HTTP 层双重校验；密钥只存本机 600 文件；Agent 环境不含任何密钥 |
| NFR-3 | 可靠性：SQLite 事务；重启只中断运行中任务；本地 commit 不自动推送 |
| NFR-4 | 可观测：所有状态变化写 `events`；SSE 实时；开发报告可追溯 |
| NFR-5 | 可测：后端 pytest、Node `node --test`、平台 E2E（mock LLM + Chrome CDP UI 冒烟，无 Chrome 自动跳过） |
| NFR-6 | 文档：ADR 先行；CHANGELOG；迁移指南 |

---

## 9. 功能需求 · v4 新增

### FR-9 用户管理

| 编号 | 需求 | 规则 | 验收 |
|------|------|------|------|
| FR-9.1 | 内置超级管理员 | 首次启动且无用户时创建 `root`：密码取环境变量 `KILNMARK_ROOT_PASSWORD`，否则终端打印一次性密码；`must_change_password=1`，首次登录强制改密 | 首启引导测试 |
| FR-9.2 | 账号密码登录 | 服务端会话：Web 使用 `HttpOnly; SameSite=Strict` Cookie + CSRF；桌面/CLI 使用 Bearer；Web 12 小时、桌面 30 天滑动续期 | 登录/登出/过期测试 |
| FR-9.3 | 登录保护 | 连续失败 10 次锁定 15 分钟；禁用用户 403；登出/改密/禁用撤销该用户全部会话 | 安全回归 |
| FR-9.4 | 用户生命周期 | `root` 可创建、编辑、禁用/启用、删除普通用户、重置密码；`root` 不可被禁用或删除 | RBAC 测试 |
| FR-9.5 | API Token | CLI/CI 使用，绑定用户、带作用域、仅存哈希、可撤销（即时生效）、记录最近使用；**默认不含任何 `gate:*` 作用域** | 令牌测试 |
| FR-9.6 | 审批身份绑定 | 人工门禁的审批人取自会话用户（客户端传入的姓名必须一致，否则 403）；`decisions/adrs/events` 记录 `actor_user_id`；Agent 名黑名单保留 | 伪造 `by` 测试 |

### FR-10 权限与角色（RBAC）

| 编号 | 需求 | 规则 |
|------|------|------|
| FR-10.1 | 权限码 | 项目管理：`project:create` `project:update` `project:run`（启动/暂停/恢复）`project:archive`；工作流审批：`gate:adr:accept` `gate:spec:approve` `gate:spec:classify` `gate:next-decision` `gate:report:accept` `gate:ui:decide`；AI 模型：`llm:profile:manage` `secret:manage`；其它：`user:manage` `role:manage` `settings:manage` `requirement:create` `task:run` `task:cancel` `event:read` |
| FR-10.2 | 内置角色 | `admin`（全部）、`gatekeeper`（只读 + 全部 `gate:*`）、`developer`（建项目/需求、运行任务与构建、无审批权）、`viewer`（只读）、`model-manager`（LLM 与密钥）；内置角色不可删除 |
| FR-10.3 | 分配方式 | 按角色或按用户分配，可限定全局或单个项目（`user_roles.scope_type/scope_id`） |
| FR-10.4 | 执行点 | FastAPI 依赖 `require_perm(code, scope)` + 服务层二次校验；无权限 403 并返回所需权限码 |
| FR-10.5 | 项目状态 | `active / paused / archived`；暂停的项目拒绝新任务运行与构建启动 |

### FR-11 统一工作台（Dashboard）

| 编号 | 模块 | 内容 |
|------|------|------|
| FR-11.1 | 我的待办 | 当前用户有权审批的全部节点：ADR 待 Accept、Spec 待 Approve、待归类确认、待最终验收、升级人工裁决、UI 变体 `ui_ready` 待 approve/reject；一键直达 |
| FR-11.2 | 运行中任务 | 后台作业（running/interrupted）的状态、进度、失败告警 |
| FR-11.3 | 最近项目 | 按用户最近访问排序，快速切换 |
| FR-11.4 | 关键指标 | 待审批数、运行中/已完成作业数、近 24 小时模型调用成功率 |

### FR-12 UI 信息架构重组

```
登录（账号密码；首次 root 强制改密）
└── 主框架（顶栏：当前用户 / 角色 / 切换项目 / 通知）
    ├── 日常工作区：1 工作台 · 2 项目 → 项目详情（2.1 流水线 / 2.2 审阅与门禁 / 2.3 任务看板 / 2.4 运行日志）· 3 审批中心
    ├── 个人区：4 个人设置（改密、我的 API Token、通知偏好）
    └── 系统管理区：5 用户与权限 · 6 AI 模型 LLM & Secrets · 7 平台设置 · 8 审计日志
```

- 菜单与按钮按当前用户权限显隐/禁用（禁用时提示所需权限码）；后端为唯一权威。
- 原「ui-flow Pack 审阅台」融入 2.2「审阅与门禁」：approve/reject/waiver/ADR accept 由平台后端代理（校验 `gate:ui:decide` 后调用 pack API，并注入登录用户为 `by`）。
- 审计日志页按操作者/项目/类型/时间检索 `events`（管理员全部；审批人仅本人相关）。

### FR-13 后台作业

`build/start`、`code-review`、`code-review/fix`、`tasks/:id/run` 改为 `202 + job_id`；`GET /api/jobs/:id` 与 SSE 跟踪进度；进程内 worker 线程池 + `jobs` 表持久化；重启后 `running → interrupted`，可一键重试。

### FR-14 桌面客户端

| 编号 | 需求 |
|------|------|
| FR-14.1 | Tauri v2 封装同一份 `frontend/dist`；runtime 适配层自动选择 API 地址与会话存储 |
| FR-14.2 | 本机模式：随包携带 sidecar 后端，启动自动拉起（随机端口、token 经环境变量注入）、退出回收；会话存 OS Keychain |
| FR-14.3 | 远程模式：连接公司内网部署的服务端（地址 + 账号密码） |
| FR-14.4 | 系统托盘；桌面通知触发点：进入 `adr_review` / `human_spec_review` / `human_spec_classify_pending` / `report_generated`、pack `ui_ready`、`task.failed`、`build.failed`、两类 escalated、作业完成；按当前用户权限过滤 |
| FR-14.5 | 后端 Origin 白名单为桌面会话放行 `tauri://localhost` 与 `http://tauri.localhost` |

### FR-15 更名与兼容（`ui-flow` → `Kilnmark`）

| 对象 | 更名后 | 兼容策略 |
|------|--------|----------|
| 仓库 | `vince6799/Kilnmark` | 旧仓库 `ui-flow` 保留为归档并指向新仓库 |
| CLI | `kilnmark`（主命令） | `code-agent` 作为过渡别名保留一个大版本；`ui-flow` 仅作为 pack 命令保留 |
| 数据目录 | `~/.kilnmark` | 首次启动检测 `~/.code-agent-studio` 自动迁移（复制 SQLite 与 `secrets.json`，不删除旧目录） |
| pack 协议文件 | `ui-flow.config.json`、`.uiflow-toolkit`、`specs/<feature>/`、`skills/` | **不改**，业务仓库零改动 |
| 版本 | 4.0.0 | CHANGELOG 提供「旧名 → 新名」对照与迁移指南 |

### FR-16 数据模型新增（v4）

`users`、`sessions`、`api_tokens`、`roles`、`role_permissions`、`user_roles`、`project_visits`、`jobs`；`projects` 新增 `owner_user_id/status`；`events/decisions/adrs` 新增 `actor_user_id`（历史行标记 legacy）。

---

## 10. 验收与测试策略

| 层级 | 覆盖 |
|------|------|
| 后端 pytest | 内核 / 沙箱 / 调度 / full-dev S0–S10 / TDD 门禁 / Code Review / 报告 / CLI / 安全回归 / v4 账号·RBAC |
| Node `node --test` | pack 状态机、lint、扫描器、init、平台、门户 API、worktree 并发、跨 Agent 一致性、ADR 工具 |
| 平台 E2E | 真实启动服务 + mock LLM：新建项目 → … → 人工验收全链路（含人工意见回 ADR 的失效传播、TDD red/green 提交、Code Review 修复保持 green）+ SSE + React 页面 + Chrome CDP UI 冒烟 |
| 可测断言 | ① `local_dir` 校验规则；② 并行上限默认 3；③ 自动 Review ≤3 轮超轮升级；④ 重启后 running→interrupted 且已完成保留；⑤ Sub-Agent 越界 100% 拒绝并记录；⑥ `adr-impacting` 100% 触发 ADR 重开与 stale，`spec-only` 不重开；⑦ 无 red 证据或 green 非全绿 100% 拒绝进入 Code Review；⑧ Review 每轮独立会话；⑨ 报告必含 Unresolved Issues 表；⑩ v4：无权限角色审批 403、伪造 `by` 403、令牌撤销即时生效 |

---

## 11. 决策点（ADR）

| ADR | 主题 | 推荐 |
|-----|------|------|
| ADR-0001 | 采用 ADR 记录架构决策 | 已决定（参考 adr.github.io） |
| ADR-0002 | 产品命名 Kilnmark 与兼容策略 | 已决定 |
| ADR-0003 | 认证与会话（scrypt/PBKDF2、服务端会话、Web Cookie + 桌面/CLI Bearer） | Proposed |
| ADR-0004 | RBAC 权限模型（权限码 + 内置角色 + 项目级作用域，`by` 取自会话） | Proposed |
| ADR-0005 | 数据库：SQLite + 版本化迁移，数据访问集中以便日后接 Postgres | Proposed |
| ADR-0006 | 后台作业：进程内 worker + `jobs` 表持久化 + 重启恢复 | Proposed |
| ADR-0007 | 桌面打包：Tauri v2 + PyInstaller sidecar，会话存 OS Keychain | Proposed |
| ADR-0008 | 多用户密钥：服务端 `secrets.json` 仅 `secret:manage` 可写不可读，静态加密 | Proposed |
| ADR-0009 | 代码策略：从零建仓，按 PRD 分阶段移植并重写 v3 已验证模块 | Proposed |

---

## 12. 开放问题

1. 多人会签（如最终验收需 2 人）是否进入 v4？（建议预留 `approval_policies`，延后实现）
2. 是否允许 API Token 在管理员二次确认后拥有 `gate:*`？（建议默认不允许）
3. 桌面端是否需要离线模式（无远程服务时的受限功能）？
4. pack 代理审批是否要覆盖 `ui-flow serve` 的全部写操作（文档编辑、截图上传）？
