# 工作流与 Skills 系统开发 Plan（v2.5 · M1–M11 已交付；M12 后端部分完成；v3.0 Code Agent 平台规划中）

> v1.0.0 已交付（见 `docs/CHANGELOG.md`）。**v1.1 增量**：新增审美与审计两个 Skill、多 Agent 入口防分叉、一键 `init`。
> **v2.0 多平台扩展（M6–M9）已交付**：在 web 之上增加 desktop（macOS / Windows / Linux）与 mobile（Android / iOS）UI 流程支持；按决策 D1=B Tauri、D2=A React Native、D3=B 拆 feature 分阶段解锁、D4=A 本地截图提交（D2/D4 已由用户确认保持默认）。同一套 brief → design-direction → 变体 → 审计 → 人工门禁 → API 接入，同一套门禁状态机与 Tier 1→2→3 隔离规则，增加「平台轴」。
> **v2.1 交互门户（M10）已交付**：Server Web 页面（review UI 与 approve/reject）。
> **v2.2 决策记录（M11）已交付**：**整个开发过程遵循 ADR**（`docs/adr/`、Proposed → 人工评审 Accepted → 实现、`check-adr` + CI `adr` 步骤、回填 8 篇：gate-0001 / tier-0001 / init-0001 / platform-0001 / tokens-0001 / contracts-0001 / portal-0001 / toolkit-0001 + adr-0001）。
> 路径约定：Plan 中的 `.skills/` 即仓库单一事实源 `skills/<name>/SKILL.md`；`.claude/skills`、`.agents/skills`、`.cursor/rules`、`AGENTS.md` 均为薄引用（见 §2 M4）。
> **v2.6 门户完整操作台（M12）进行中**：M12.1–M12.3 后端（jobs 执行器 / portal-data 聚合 / server 新 API + 测试）已完成；M12.4 前端工作台、M12.5 E2E、M12.6 文档与 `portal-0002` ADR 待续（见 §2 M12）。
> **v3.0 Code Agent Platform（M13）规划 / TODO**：把 ui-flow 演进为本地运行的 **Code Agent Web + CLI 平台**，**UI 开发只是其中一个 pack（ui-flow pack）**；平台内核承担通用 Code Agent 工作流：需求 → 自动调研 → Grill/ADR（分前端 UI / 后端 UI / API）→ 人工 ADR Approve → 下一步决定 → Spec → 自动 Review（Sub-Agent）→ 修复多轮 → 人工 Review（意见需从 ADR 重新考虑）→ 人工 Approve → Build TDD（先失败 case → 代码 → case 全绿）→ Review（全新 Sub-Agent）→ 修复多轮 → 开发报告。参考 spec：`/Users/vince_ding/project/vince/code-agent-studio/docs/specs/2026-12-04-explore-code-agent-workflow-spec.md`（独立本地服务、Python 3.12 + FastAPI + React/Vite + SQLite、OpenAI 兼容 LLM、自实现 agent loop、工具沙箱、worktree/本地 commit 手动推送、重启按 Task 重跑、交付报告）。以【v3.0】标注。

本计划只规划**工作流引擎、Skills 规范、门禁协议与自动化校验**的开发与迭代（不包含业务功能页面开发），目标是交付一套可复用、可测试、可支持多人并发的 Agent UI 工作流包。

---

## 1. 交付物边界

- **Skill 包（6 个，单一事实源 `skills/`）**：
  - 工作流主线：`brief-griller`、`brief-to-variants`、`ui-gatekeeper`、`api-integrator`（含 Prompt/指令契约、输入输出 Schema、失败回退协议）。
  - 【v1.1】审美与审计：`design-director`（定调子，反 AI 模板腔）、`ui-audit-guidelines`（门禁前交互与可访问性审计，只出报告不改 DOM）。
- **门禁与状态机**：`specs/<feature>/gate.json` 校验器、状态流转规则、人工审批记录格式。
  - 【v1.1】新增两份输出契约：`design-direction.md`（调子）与 `audit-report.json`（审计），由 `scripts/skill-output-check.mjs` 校验；`approve` 前要求 audit `blocker_count === 0`（或人工 `--waive-audit`），`ready` 前要求 `design-direction.md` 通过契约。
- **组件隔离底座**：`packages/ui` 的 Tonic UI v3 挂载、AntD 隔离适配器、Tonic 风格自建模板与静态扫描规则（Tier 1 → 2 → 3 规则不变；design-director 只能引用 Tier 1 或 `tiers.json` 已登记层级）。
- **CI/Git 护栏**：`.github/workflows/ui-gatekeeper.yml`、目录越界检测、防裸导入脚本、Worktree 协作规范。
- **初始化前置（UI 开发仓库）**：ui-flow 是 UI 开发 workflow，须在使用 UI 开发的业务仓库执行 `npx github:vince6799/ui-flow init` 初始化；`gate.mjs` 与 `ui-flow-check.mjs` 在未初始化仓库中直接拒绝运行并打印初始化命令；工具包仓库（`.uiflow-toolkit`）不是 UI 开发仓库。
- **仓库边界（方式 B）**：工具包仓库（带 `.uiflow-toolkit` 标记）**只允许开发 ui-flow 工作流本身**——`skills/` `scripts/` `specs/_schemas` `specs/_templates` `specs/README.md` `packages/ui/` `design/` `docs/` `tests/` 与根文件；禁止提交业务 `features/`、`api/`、业务 `specs/<feature>/`（brief / gate.json / previews）。由 `scripts/check-scope.mjs`（`ui-flow-check` 的 `scope` 步骤）在 CI 强制；`init` 不向业务仓库复制该标记。业务 UI 用方式 A 在业务仓库开发。
  - 【v1.1】多 Agent 入口与源文件一致性/防分叉检查（`sync-agents.mjs --check` 扩展：仓库内不得存在 `skills/` 之外的 `SKILL.md` 副本、入口必须解析到同一字节）。
- 【v2.0】**平台轴**：brief 声明 `platforms`（`web` · `macos` · `windows` · `linux` · `android` · `ios` 的子集）；变体、四态截图、审计、审批、视图锁全部带平台维度；`ui_approved` 只在 **brief 声明的全部平台** 都被人工审批后才为 `true`。
- 【v2.0】**平台隔离底座**：每个技术栈一个包（web `packages/ui` 不变；新增 `packages/ui-desktop` / `packages/ui-mobile` 或按原生平台拆包），各自遵循 Tier 1（设计系统原生实现）/ Tier 2（第三方库经适配器隔离）/ Tier 3（Tonic 风格自建）；`tiers.json` 与导入扫描按平台配置。
- 【v2.0】**平台中立令牌**：`design/tokens.css` 升级为 `design/tokens.json` 单一来源，生成 CSS / SwiftUI Asset Catalog / Compose Theme / WinUI Resource 等产物，CI 校验生成物与源一致。
- 【v2.0】**平台工具链**：`scripts/capture-previews.mjs`（按平台采集四态截图）、`view-lock.<platform>.json`（替代 web 专属的 `dom-lock.json`）、按平台的审计参考与度量方法。
- 【v3.0】**Code Agent Platform（平台内核）**：本地运行的 Web + CLI 服务平台 —— 项目管理（**新建项目必须指定本地开发目录 `local_dir`；可选 GitHub `remote_url`；`local_dir` 即工作根目录 + git 根目录 + 沙箱边界**）、OpenAI 兼容 LLM 配置与连通性校验、自实现 Agent Loop（tools/tool_calls）、工具沙箱（read/write/edit 仅限 Task `files` 声明范围、glob/grep、shell 白名单、网络仅 LLM、git 仅由调度器执行）、每 Task 独立 branch/worktree + 本地 commit（**推送仅手动**）、并行上限 3、重启后运行中 Task → `interrupted` 并整 Task 重跑、SQLite 运行状态（projects/tasks/runs/rounds/decisions/events/jobs/settings）、文档产物写入目标仓库 `docs/{requirements,research,grill,adr,spec,review,reports}/`。
- 【v3.0】**Workflow Packs 机制**：平台通用 **Stage/Gate 状态机 + Workflow Pack 加载器**；**ui-flow pack** 保留现有 6 个 Skill/门禁/契约/ADR/tokens/capture 与 M10/M12 门户能力（作为“UI 开发”这一小部分）；新增 **full-dev pack** 覆盖通用开发全流程（S0–S10 见 §2 M13）。
- 【v3.0】**full-dev 端到端流程（ADR 源头 + 人工门禁 + 全新 Sub-Agent 评审 + TDD）**：需求 → 自动调研 → Grill（维度齐备判定）→ **ADR 草拟（前端 UI / 后端 UI / API 等分域；全部 Proposed）→ 人工 ADR Approve** → 下一步决定 → Spec → 自动 Review（Sub-Agent 结构化 findings）↔ 修复（多轮，≤N，无 blocker 收敛）→ **人工 Review**（提出修改意见**必须从 ADR 重新考虑**：影响架构则新增/修订 ADR → 人工重新 Approve → 下游 Spec/Build/Review 全部失效重跑；仅局部则改 Spec 重走自动 Review）→ **人工 Approve Spec** → Build（**TDD：每 Task 先写失败 case（red）→ 写代码（green）→ case 全绿**；Coding Plan Markdown 内嵌 YAML `id/depends_on/files/acceptance` 解析依赖）→ Code Review（**每轮全新 Sub-Agent**，不带作者上下文，只报告不直接改代码）↔ 修复（多轮；修复后必须重跑测试保持 green）→ 开发报告（`docs/reports/`：ADR/Spec 版本、Review 轮次、修复记录、Task 分支/commit、测试结果、Unresolved Issues 表）→ 人工审阅/验收。
- 【v3.0】**项目创建规则**：`POST /api/projects` / `code-agent project create --dir <local_dir> [--remote <github-url>]`：`local_dir` 必填、可写、目录全局唯一、必须为 git 仓库根（非 git 目录默认 `git init -b main`；若是某 git 仓库子目录则拒绝）；`remote_url` 可选（GitHub HTTPS/SSH，仅设置/更新 `origin`，**不自动 pull/fetch/push**，不保存 GitHub 凭据）；每 Task worktree 放 `<local_dir>/.worktrees/<taskId>` 并写入 `.git/info/exclude`；平台状态在 SQLite、不进目标仓库；所有 Sub-Agent 读写/shell 限制在 `local_dir`（及其 worktree）内。
- 【v2.6】**Server Web 完整操作台**：`web/` 单页从“审阅+审批”升级为工作流控制台；`scripts/server.mjs` 新增受控动作 API + `scripts/lib/jobs.mjs` 任务执行器（allowlist + 每 feature 队列 + SSE 日志 + Agent adapter 调用本机 claude/codex/pi）；**人工动作（approve/reject/reintegrate/ADR accept）与 Agent 动作严格分离**（Job 子进程不继承会话 token，无法调用人工端点）；人工按钮仍走同一状态机与契约校验，UI 与 CLI 结果字段一致。
- 【v2.6】**流程图与历史侧边栏**：Feature 工作台提供节点流程图（Brief → 调子 → 变体 → 审计 → 审批 → API，含打回/重跑回环；节点状态 = `done | current | blocked | pending | skipped`，由 `gate.state` + `gate.history` + 契约/ADR 状态 + Job 记录聚合，SSE/轮询实时刷新）；点击任意节点从右侧弹出**侧边栏（Drawer）**，用 Tab 展示该节点的「操作历史」（时间线：`at / actor_type(human|agent) / source(cli|web) / 动作 / 结果 / 关联记录`）与「AI 对话历史」（Job 的 prompt/输入、多轮 Agent 输出日志、退出码/耗时，可折叠/复制）；Job 执行器需持久化每次 Agent 会话（`specs/<feature>/runs/<node>/<jobId>.json`），日志脱敏不泄漏 token。
- 【v2.4】**工作流遵循 ADR（feature ADR）**：业务功能在 `docs/adr/<feature>-<NNNN>-<slug>.md` 记录架构/设计决策（编号前缀 = 具体 feature 名）；`brief-griller` 起草 `proposed` → 人工 `check-adr --accept <id> --by <姓名>` 置 `accepted`；`gate ready` 需存在、`approve`/`integrate` 需全部 `accepted`；`ui-flow-check` `adr` 步骤按 state 复查；`init` 为业务仓库安装 `docs/adr/` 脚手架。
- 【v2.2】**ADR（Architecture Decision Record）**：仓库 `docs/adr/`（编号 **`<feature>-<NNNN>-<slug>.md`**——带 feature 前缀防并行编号冲突 + `_template.md` + `README.md` 索引）；记录全部架构性决策（协议/Schema、状态机、门禁与边界规则、Tier 规则、平台栈、令牌机制、Skill 契约、CI 架构、门户安全模型等）；**整个开发过程遵循 ADR**：变更涉及上述领域时必须先提交 ADR（Proposed）→ 评审 → 合入时 Accepted → 再实现；被替代的 ADR 标记 `superseded` 并交叉引用；`scripts/check-adr.mjs`（CI `adr` 步骤）校验格式/编号/索引/替代链，以及对受保护路径的变更是否同时带 ADR。
- 【v2.1】**Server Web 页面（review UI + approve）**：`scripts/server.mjs`（零依赖 Node HTTP，`ui-flow serve`）+ 单页前端（`web/` 目录）；浏览 feature/brief/design-direction/变体四态截图/audit-report/checklist，并在页面上完成 **人工 review → approve / reject**；写入复用 `scripts/lib/state-machine.mjs`（与 CLI 同一状态机、同一记录格式）；审批必须由人本机交互确认，Agent 不得自助审批。

---

## 2. 开发里程碑与任务拆解

### M1：协议与 Schema 设计（Day 1–2）
- [x] 定义 `brief.md` 必填章节与 `ASSUMPTION` 标记规范，确保可 Diff、可机读。
- [x] 定义 `gate.json` 状态机与合法跃迁（`draft → ui_ready → ui_approved → api_integrated`；打回时重置 `ui_approved: false`）。
- [x] 定义组件三级降级记录格式（Tier 1 Tonic UI v3 / Tier 2 AntD Adapter / Tier 3 Tonic-style Custom）及必填 `reason` 字段。
- 【v1.1】定义 `design-direction.md` 契约：frontmatter（`skill`/`feature`/`updated`）+ 五章节（基调词 5–8 / 禁止清单 ≥ 3 / Tonic 语义对齐表 / 层次与密度 / 动效与反馈）；基调词与层次/动效章节不得「要求使用」被禁止效果；对齐表中 Tier 2/3 必须命中 `tiers.json`。
- 【v1.1】定义 `audit-report.json` 契约：固定分类 `alignment·numbers·states·copy·contrast·a11y·motion·density`、严重级 `blocker|major|minor`、每条带 `testid`/`evidence`/`finding`/`suggestion`；`checks[]` 必须覆盖全部分类与基线禁止项（`forbidden:<n>`）；**禁止任何 `patch/diff/changes` 字段**（越界即拒绝）；`blocker_count` 与条目一致。
- 【v1.1】`gate.schema.json` 审批记录新增可选 `audit_waiver`（向后兼容，次版本）。

### M2：核心 Skills 开发与联调（Day 3–5）
- [x] **`brief-griller`**：草稿先行、最多 2 轮选择题拷问、默认选项标注、超轮自动降级为 `ASSUMPTION`。
- [x] **`brief-to-variants`**：只读契约输入、多变体输出、四态 Mock 强制覆盖、硬禁区拦截与「输出后暂停」终止条件。
- [x] **`ui-gatekeeper`**：验收清单生成、预览/截图关联、审批写入与打回重跑触发逻辑。
- [x] **`api-integrator`**：前置 `gate.json` 强校验、OpenAPI/DTO 映射、DOM/布局锁定与冲突上报协议。
- 【v1.1】**`design-director`**：定调子与反 AI 模板腔。参考开源 frontend-design / design-system-skills 的「先定方向再动手」思路，但裁剪营销页炫技、噪点/颗粒/辉光与夸张动效；强化企业控制台密度、层次与 Tonic UI v3 语义对齐；输出 `design-direction.md`，不写组件/CSS。
- 【v1.1】**`ui-audit-guidelines`**：门禁 1 前的交互与可访问性审计清单（对齐、表格等宽数字、空/错/无权限态、按钮文案明确度、对比度、键盘/焦点、动效、密度）；以 `design-direction.md` 为基线；仅输出审计报告与阻塞项，**不修改业务 DOM**。
- 【v1.1】接入点：`brief-to-variants` 在前置检查后先调用 `design-director`（或读取已存在的 `design-direction.md`），变体必须遵循禁止清单；`ui-gatekeeper` 在呈审前调用 `ui-audit-guidelines`，`blocker > 0` 时建议人工 `reject`，`approve` 命令提示可 `--waive-audit "<原因>"`。
- 【v1.1】两个新 Skill 的 `SKILL.md` 保持精简（正文 < 6k 字符），长清单放入 `references/`（tone-rules / tonic-semantics / template；checklist / measuring / report-format）。

### M3：隔离底座与静态规则开发（Day 6–8）
- [x] 完成 `packages/ui` 隔离骨架（Tonic UI v3 主题、AntD `ConfigProvider` 前缀隔离、自建组件模板）。
- [x] 编写静态扫描脚本：拦截 `features/` 绕过 `packages/ui` 直接导入 `antd`、检测未登记的 Tier 2/3 降级。
- [x] 编写 `CODEOWNERS` 与目录边界规则（业务 UI PR 禁止夹带 `packages/ui/`、`design/tokens.css`）。
- 【v1.1】`skill-output-check` 与 `check-tiers` 联动：`design-direction.md` 对齐表中引用的 Tier 2/3 组件必须在 `tiers.json` 有同层级登记，否则 `gate.mjs ready` 拒绝。

### M4：CI 门禁与并发压测（Day 9–10）
- [x] 落地 `.github/workflows/ui-gatekeeper.yml`（越界检查、门禁校验、静态扫描、PR 预览挂载）。
- [x] 模拟 **3+ 并发 `git worktree`** 场景测试：
  - 未审批提交 `api/` → 门禁阻断。
  - 误改 `tokens.css` → 边界阻断。
  - 人工打回变体 → 状态回退且不残留脏 `api/` 产物。
- 【v1.1】CI 新增 **入口与源文件一致性/防分叉** 检查：`sync-agents.mjs --check` 校验三类入口（`.claude/skills`、`.agents/skills` 软链接，`.cursor/rules/*.mdc` 副本，`AGENTS.md` 索引）与 `skills/` 逐字节一致；扫描仓库内 `skills/` 之外的 `SKILL.md` 副本（分叉）并失败；`.claude-plugin/plugin.json` 的 skills 列表必须覆盖全部目录。
- 【v1.1】并发压测新增一项 **跨 Agent 定调子/审计一致性**：Claude Code / Codex / Pi 对同一份 `SKILL.md` 的入口字节一致；三份「Agent 产出」样例（`tests/fixtures/agents/{claude,codex,pi}/`）均通过同一契约校验器；任一 Agent 的 `audit-report` 与任一 Agent 的 `design-direction` 做 3×3 交叉校验均一致（checks 覆盖 forbidden:n）；越界样例（报告含 `patch`、调子文档要求使用噪点/视差）无论来自哪个 Agent 都被拒绝。附人工 golden-run 手册：同一 brief 喂三个 Agent，产出经同一校验器比对。

### M5：文档化与发布（Day 11–12）
- [x] 输出接入指南、故障排查手册（含 Tonic UI v3 版本适配说明、降级审批 SOP）。
- [x] 冻结 `v1.0` Skill 模板与 CI 动作，建立变更版本号与向后兼容规则。
- 【v1.1】补充多 Agent 入口接入说明（Claude Code / Codex / Pi / Cursor 如何复用同一套 `skills/`：软链接优先、`--copy` 兜底、CI 防分叉）；`docs/CHANGELOG.md` 记录 1.1.0。

### M6：平台抽象与协议 v2.0（Day 13–14，已交付）
- [x] **平台栈决策门（人工，已拍板）**：结论在实施 M6 时写入 `ui-flow.config.json#platforms.<p>.stack`（目标仓库拥有、CODEOWNERS 保护）并记录到首个受影响 brief 的 Decisions（`Source=user`）：
  - **D1 桌面栈 = B. Tauri**（已拍板）：前端同构，桌面端复用 web 技术栈与 `@ui-flow/ui`（Tonic UI v3）；`packages/ui-desktop` 只补桌面原语（窗口/菜单/托盘/快捷键/系统对话框）；需 Rust 工具链；Tier 1 仍以 Tonic 语义收口进 `packages/ui-desktop/src/tonic/`。
  - **D2 移动栈 = A. React Native**（已由用户确认保持默认）：复用 TS/DTO/令牌，UI 组件独立 Tier 1（`packages/ui-mobile`）；四态 Mock 用 `__UI_FLOW_STATE__` 注入。
  - **D3 平台粒度 = B. 按平台分阶段解锁（拆 feature 实现）**（已拍板）：每个平台独立 feature（如 `orders-web` / `orders-macos` / `orders-android`），`brief.md` 的 `platforms` 为单平台（或该子 feature 负责的平台集合），platform feature 之间在 brief §2/§7 互相引用需求来源；**状态机语义不变**（单 feature 独立 `ui_approved`，不做 per-platform 审批）；需求级聚合视图用聚合 brief / issue 列出各 platform feature 状态。前置注意：共享 `features/<root>/api/` 时按各子 feature 的 gate 逐个校验（`featureFromApiPath` 规则保持不变，API 客户端放 `features/<子feature>/api/`）。
  - **D4 截图产物 = A. 本地 `capture-previews` 生成并提交 PNG**（已由用户确认保持默认）：与 web 现状一致，CI 只做静态校验。
- [x] 协议 v2.0（破坏性，升主版本）：brief frontmatter 新增必填 `platforms`（取值 `web` · `macos` · `windows` · `linux` · `android` · `ios` 的非空子集；**按 D3=B，platform feature 通常只声明 1 个平台**）；`gate.json` 新增 `platforms[]`（来自 brief），`variants[].platform`、`approvals[].platform` 必填（单平台 feature 可省但强烈建议显式）；`api_integration.view_locks{<platform>: path}` 取代 `dom_lock_path`，`dom_verified` → `view_verified`（每平台一项）。
- [x] 目录布局 v2.0：`features/<f>/ui/<platform>/V<n>/`（web 也迁入 `ui/web/`，保持对称）；预览 `specs/<f>/previews/<platform>/V<n>-{empty,loading,error,success}.png`；跨平台共享代码放 `features/<f>/ui/_shared/`（不是变体，不要求出截图/审计）；平台专属 API 客户端放 `features/<f>/api/<platform>/`（仍匹配现有 api 路径门禁）。
- [x] `scripts/migrate-v2.mjs`：迁移 `ui/V<n>` → `ui/web/V<n>`，重写 `variants.json` / `gate.json` 中的路径与新增字段（history 不改写，仅在末尾追加 `migrate` 记录）。
- [x] `design/tokens.json` 单一来源 + 生成器（`scripts/gen-tokens.mjs`）：CSS 变量、SwiftUI `Color` 扩展 / Asset Catalog、Compose `ColorScheme`、WinUI `ResourceDictionary`、RN `Theme`；`tokens.css` 变为生成物。
- [x] `ui-flow.config.json#platforms` 配置模型：每个平台的 `stack`、`uiPackage`、`tierDirs{1,2,3}`、`bannedImports`、`importPatterns`（含 Swift/Kotlin 的 `import` 形式）、`previewAdapter`、`viewLockKey`。

### M7：平台隔离底座（Day 15–17，已交付）
- [x] 按决策栈创建 `packages/ui-<stack>`：Tier 1 目录（Tonic 语义 → 平台主题映射，仅此目录可导入平台设计系统/第三方设计库）、Tier 2 适配器目录、Tier 3 自建模板；导出统一入口 `@ui-flow/ui[-<stack>]`。
- [x] `tiers.json` 增加 `platform` 字段；`check-tiers.mjs` 按平台配置扫描 Tier 目录，校验 `path` 与 `platform/tier` 一致；未登记拦截规则不变。
- [x] `scan-imports.mjs` 按平台：web 规则不变；新增跨平台导入拦截（如 web 组件进入 RN、RN 组件进入 web、平台代码直接导入被禁第三方 UI 库）；原生语言按 `importPatterns` 扫描。
- [x] 桌面壳层 Tier 1 原语（**D1=B：Tauri**）：窗口、菜单、托盘、快捷键、系统对话框、多窗口状态的 Tonic 风格封装（`@ui-flow/ui-desktop/src/tonic/`）；四态 Mock 增加窗口态（最小化/最大化/多 DPI）；Tauri 壳层用 `@tauri-apps/api`（经适配器隔离，业务不得直接导入）。
- [x] 移动端 Tier 1 原语（若 RN）：导航（栈/Tab）、安全区、触控反馈、Dynamic Type/字体缩放、深色模式；四态 Mock 通过 `__UI_FLOW_STATE__` 注入。
- [x] CODEOWNERS 扩展到 `packages/ui-*/` 与 `design/tokens.json`；`check-boundaries` R1 把新包与 `tokens.json` 纳入受保护路径。

### M8：Skill 与 CI 多平台化（Day 18–20，已交付）
- [x] `brief-griller`：frontmatter `platforms`；针对平台的拷问题（导航范式、触控 vs 键盘、横竖屏、窗口最小尺寸、离线）走既有「≤2 轮选择题 + default」规则；非 web 平台若栈未决策 → lint 失败并提示先走 M6 决策门。
- [x] `design-director`：基调词按平台分别给出（桌面：键盘优先、高密度表格、多窗口；移动：单手可达、48dp/44pt 触控、底部导航；Web 不变）；Tonic 语义对齐表按平台引用 `references/platforms/<p>.md`；正文不增长。
- [x] `brief-to-variants`：每个声明平台 ≥ 1 个变体，四态截图由 `capture-previews.mjs` 的平台适配器生成（**D1=B Tauri**：桌面端 Playwright 连 Tauri WebView，或 `tauri-driver` + WebDriver；**D2=A RN**：Detox/Maestro，android 走 `adb` 模拟器、ios 走 `xcrun simctl`；web 仍 Playwright）；`gate.mjs ready` 校验「每声明平台每变体四态齐全」。
- [x] `ui-audit-guidelines`：`checks[]` 新增平台专属分类（`touch-target` · `dynamic-type` · `safe-area` · `dpi-scaling` · `screen-reader` · `keyboard-shortcuts` · `window-states`），按平台启停；度量方法与法规基线放 `references/platforms/<p>.md`（macOS HIG / Windows Fluent+WCAG / GNOME HIG / Material 3 / iOS HIG）。
- [x] `ui-gatekeeper`：checklist 按平台分组；`approve` 命令带 `--platform <p>`；呈审时标明「已审批平台 / 待审批平台」。
- [x] `api-integrator`：DTO 映射共享，视图锁按平台生成 `view-lock.<platform>.json`（键名：web/electron `testid`、RN `testID`、Compose `testTag`、SwiftUI `accessibilityIdentifier`）；集成后逐平台校验 `view_verified`。
- [x] CI：静态检查按平台配置运行；预览 artifact 与 PR 评论按平台分组；模拟器截图作为夜间可选 job（D4=B 时必选）；`sync-agents --check` 不变。

### M9：并发、一致性与发布（Day 21–22，已交付）
- [x] 并发压测新增（**按 D3=B 拆 feature 方案**）：同一需求拆为 `orders-web` / `orders-macos` / `orders-android` 三个 platform feature（brief 互相引用）分别在 worktree 中并行；验证各 feature 的 `gate.json` 独立审批/打回互不串写；`orders-web` 审批通过后仅其 `features/orders-web/api/` 放行，`orders-macos` 未审批的 `api/` 仍被阻断；`orders-android` 打回不影响 `orders-web` 的 `ui_approved`。`windows` / `linux` / `ios` 同构用例复用同一夹具参数化。
- [x] 跨 Agent 一致性：三份 Agent 产出的 `design-direction.md`（含平台基调词）与 `audit-report.json`（含平台分类）通过同一契约校验器并可 3×3 交叉。
- [x] 令牌一致性测试：`tokens.json` 变更后各平台生成物未更新 → CI 失败（类似 `sync-agents --check`）。
- [x] 文档：`docs/ui-flow/platforms/<stack>.md` 接入指南（环境、模拟器、截图、签名）；故障排查新增平台章节；`CHANGELOG` 2.0.0 与迁移说明。


### M10：Server Web 页面 —— 交互式工作流门户（Day 23–25，已交付）
- [x] **`scripts/server.mjs`（零新增运行时依赖，只用 Node 内置模块）**：`ui-flow serve [--port 4173] [--root <repo>]`；只监听 `127.0.0.1`（`--host` 显式可选并打印风险提示）；启动时在终端打印一次性会话 token；静态资源 + JSON API 同源提供。
- [x] **页面（`web/` 单页，无框架依赖）**：
  - 首页：feature 列表（state · platforms · 已审批变体 · 待确认平台任务 `platformTasks` · 是否有 design-direction/audit-report）
  - 功能页：`brief.md` 渲染 · `design-direction.md` 渲染 · 变体对照（V1/V2/V3 并排，四态 empty/loading/error/success 切换与 lightbox）· `audit-report` 摘要（blocker/major/minor 列表 + `checks[]` 逐项结果）· `checklist.md` 逐项展示与证据链接
  - 审批面板：**approve** 表单（`--by` 人工姓名 + 勾选「我已人工审阅」+ 终端 token 校验；有 blocker 时需填写 waiver 原因 ≥8 字）；**reject** 表单（原因 ≥8 字 + `--purge` 选项，展示待清理的 `api/` 文件清单）；操作后实时刷新 `gate.json` 状态与 history
  - 仅做「读 + 审批写」：不提供编辑业务代码、改 tokens、改 brief、跳过门禁的能力
- [x] **同一状态机**：把 `gate.mjs` 的 approve / reject 逻辑抽到 `scripts/lib/approve.mjs`，CLI 与 server 共用；审批记录新增可选 `source: "cli" | "web"`（`gate.schema.json` 向后兼容）；每次写入前复跑契约校验（design-direction / audit-report / 平台启用 / Agent 名黑名单）；server 内对同一 feature 的 gate 写入加串行锁（文件锁），并发请批排队。
- [x] **防 Agent 自助审批**：仅 `127.0.0.1` + 一次性 token（`Authorization` 或 `X-Ui-Flow-Token`，TTY 打印、页面输入一次存入 session）+ 交互式确认字段（`confirm: "human-reviewed"` 字样）+ `Origin`/`Referer` 同源校验与 CSRF token；AGENTS.md 硬规则补充「不得读取/复用 token、不得直接调用审批 API」；审批日志含 `by`、`source=web`、`at`；CI 的 `replayHistory` 与 Agent 名黑名单照常复核。
- [x] **文件写入边界**：server 只允许写 `specs/<feature>/gate.json`（及审批时的人类确认表单生成的 `audit_waiver` 字段），其余一律只读；不写 `features/**`、`packages/ui/**`、`design/**`；不持久化浏览器输入。
- [x] **测试 `tests/server.test.mjs`（临时仓库 + 随机端口）**：列表/详情 API；无 token 401；缺人工确认字段 403；approve 在有 blocker 且无 waiver 时 400；reject 原因过短 400；`--purge` 删除已登记的 `api/` 文件；并发两个 approve 请求串行化且 gate `history` 无重复；与 CLI approve 的结果字段逐项一致（同一状态机）；启动不引入 `node_modules` 依赖。
- [x] **文档**：`docs/ui-flow/server.md`（启动、端口、token、局域网共享 `--host` 的风险提示与禁用场景）；README 命令表；getting-started 增加「Web 审批」与「CLI 审批」等价的流程；troubleshooting（token 失效、端口占用、写入被拒、403/400）；CHANGELOG。


### M11：ADR 决策记录体系 —— 整个开发过程遵循 ADR（Day 26–27，已交付）
- [x] **ADR 目录与模板**：`docs/adr/` —— `_template.md`（frontmatter：`adr` 编号、`title`、`status: proposed|accepted|rejected|superseded|deprecated`、`date`、`deciders`、`supersedes`/`superseded_by`、`related`（PLAN milestone / specs 章节 / PR）；正文：背景与问题、约束、候选方案（≥2，含被拒方案及原因）、决策、后果（正面/负面/风险）、迁移与兼容、回滚方式）。
- [x] **ADR 索引**：`docs/adr/README.md` 自动或手工维护编号、标题、状态、日期、关联里程碑；CI 校验索引与文件一致。
- [x] **必须写 ADR 的变更范围（全开发过程）**：协议与 Schema（`brief_version` / `gate.schema_version` / `tiers.json` / frontmatter）；状态机跃迁；门禁与目录边界规则 R1–R9；组件三级 Tier 与隔离策略；平台启用/待办任务与全局安装机制；令牌（`tokens.json`）单一来源与生成器；Skill 输入输出契约与接入关系；CI 工作流与检查架构；Server Web 门户及审批安全模型；或任何「难以回退 / 跨模块」的决定。—— 写 ADR 是**实现的前置**：Proposed ADR 评审通过后转 Accepted 才写代码。
- [x] **回填历史 ADR（已交付部分）**：编号带 feature 前缀（`<feature>-<NNNN>`，防并行冲突）—— `gate-0001` 门禁状态机与目录边界；`tier-0001` 组件三级隔离（Tonic → AntD 适配器 → 自建）；`init-0001` 全局安装 `init` 与平台启用/待办任务；`platform-0001` 协议 v2.0 多平台与 D1–D4 决策（Tauri / RN / 拆 feature）；`tokens-0001` 设计令牌单一来源与生成器；`contracts-0001` 输出契约（design-direction / audit-report）与 waiver；`portal-0001` Server Web 门户与防 Agent 自助审批；`toolkit-0001` 工具包仓库边界（方式 B）；`adr-0001` ADR 编号加 feature 前缀防冲突。
- [x] **流程约束**：PR 模板增加「ADR」勾选与链接；`CODEOWNERS` 覆盖 `docs/adr/`；ADR 状态流转（proposed → accepted / rejected；accepted → superseded 由新 ADR 引用）；已在 PLAN/README 中引用的关键决策必须有 ADR 链接。
- [x] **校验脚本 `scripts/check-adr.mjs`**（CI `ui-flow-check` 新增 `adr` 步骤）：文件命名 `NNNN-<slug>.md` 且编号连续不重复；必填字段完整；`status` 合法；`accepted` 需 `date`；`superseded` 必须有存在的 `superseded_by` 且被指向 ADR 回引 `supersedes`；索引与目录一致；`git diff` 涉及受保护/架构路径（`specs/_schemas/**`、`scripts/lib/state-machine.mjs`、`scripts/lib/approve.mjs`、`skills/**`、`scripts/check-boundaries.mjs`、`.github/workflows/**`、`design/tokens.json`、`ui-flow.config.json` 等）时要求同一批变更包含新增/修改的 ADR 文件（或 PR 带 `adr-not-needed` 标签并说明理由）；ADR 正文需含 ≥2 个候选方案。
- [x] **AGENTS.md / CLAUDE.md / skills 协作约束**：硬规则新增「架构性变更先写 ADR（Proposed → Accepted → 实现）；不得跳过 ADR 直接改协议/门禁」；Agent 起草 ADR 时不得自评为 Accepted（Accepted 由人工评审后设置，类比 approve 的人工属性）。
- [x] **测试 `tests/adr.test.mjs`**：模板/编号/索引一致性；superseded 链；候选方案不足 2 个被拒；受保护路径变更无 ADR 时 CI 步骤失败、带 `adr-not-needed` 放行；历史回填 ADR 全部通过校验。
- [x] **文档**：`docs/adr/README.md`（流程 SOP + 何时需要 ADR 的速查表 + 状态流转图）；`docs/CHANGELOG.md` 记录 2.3.0；README 增加 ADR 章节与命令。
- [x] **工作流 feature ADR（v2.4 扩展）**：`ui-flow` 工作流开发过程同样遵循 ADR —— 业务功能在 `docs/adr/<feature>-NNNN-<slug>.md` 记录决策（编号前缀 = 具体 feature 名，见 `adr-0002`）；`brief-griller` 起草 proposed；人工 `check-adr --accept <id> --by <姓名>` 置 accepted（TTY 确认、Agent 名黑名单）；`gate ready` 需存在、`approve`/`integrate` 需全部 accepted；`ui-flow-check` 的 `adr` 步骤按 state 复查；`init` 安装 `docs/adr/` 脚手架；Skills、`specs/README.md §2.2.0`、AGENTS 规则第 9 条与 `tests/workflow-adr.test.mjs` 齐全。

### 【v2.6 仅规划 / TODO】M12：Server Web 门户完整操作台（Day 28–32）

#### 细化切片（开发顺序：M12.1 → M12.6，每片可独立验收）
- [x] **M12.1 Job 执行器 + 会话持久化**（已完成）：`scripts/lib/jobs.mjs` —— allowlist（`skill` 仅 6 个枚举 skill、`ready`、`previews-check`、`capture-run`、`adr-sync-index`、`integrate`）、per-feature 串行队列、超时/取消、事件订阅（SSE 用）、Agent adapter（`agentRunner` 配置或自动探测 claude/codex/pi；`{prompt}` 占位）、prompt=`SKILL.md`+输入、子进程 env 白名单且剥离会话 token、`runs/<node>/<jobId>.json` 持久化与日志脱敏；`tests/jobs.test.mjs`。
- [x] **M12.2 工作流数据聚合 lib**（已完成）：`scripts/lib/portal-data.mjs` —— `buildFlow`（节点 `brief/design/variants/audit/approval/api` 的状态 `done|current|blocked|pending`、`at`、回环、下一步动作）、`collectHistory`（gate.history/approvals/rejections/waiver/ADR/runs 归并为节点事件）、`loadConversations`（读取 `runs/<node>/*.json`）；纯函数可测。
- [x] **M12.3 server API 扩展**（已完成，含 `tests/server-console.test.mjs` 9 例）：`POST /api/features`、`GET /api/features/:f/flow`、`GET /api/features/:f/history?node=`、`GET /api/features/:f/conversations?node=`、`PUT /api/features/:f/docs/:doc`（lint/契约校验返回）、`POST /api/features/:f/jobs`、`GET /api/jobs/:id`、`GET /api/jobs/:id/stream`（SSE）、`POST /api/jobs/:id/cancel`、`POST /api/features/:f/previews`（PNG base64 上传，路径/大小校验）、`POST /api/features/:f/adr/accept`（人工 confirm）、`POST /api/features/:f/integrate`（复用 gate integrate）；`GET /api/skills`；detail 增 `featureAdrs`；`tests/server-console.test.mjs`。
- [ ] **M12.4 前端工作台**（待做；或并入 M13 平台 React 前端）：`web/app.js` 增加流程图（节点状态色/回环/实时刷新）、节点点击右侧抽屉 Drawer（Tab：操作历史 / AI 对话历史 / 产物契约；Esc·遮罩关闭）、文档编辑器（brief/design/audit/checklist + 保存校验）、S​​kill 运行与任务日志（运行/取消/轮询）、截图上传与 capture-run/ready 按钮、ADR 人工 accept、API 集成区、任务历史；`web/styles.css` 补充。
- [ ] **M12.5 E2E 与安全回归**（待做）：扩展 `tests/web-portal-e2e.test.mjs`：流程图节点渲染与状态、点击节点开抽屉、操作历史含 ready/approve/reject/Job、AI 对话历史含 prompt/输出、文档编辑保存校验、运行 stub skill Job、ADF accept、preview 上传、integrate 全链路；断言 Job 身份/无 token 不能 approve/accept、未知 action 被拒、上传越界/类型拒绝。
- [ ] **M12.6 文档与发布**（待做）：`docs/server.md`（新端点、操作矩阵、安全模型、`runs` 结构、流程图/Drawer）、README、getting-started、troubleshooting、ADR `portal-0002`、CHANGELOG `2.6.0`、版本 `2.6.0`。
- [ ] **ADR 先行**（待补）：新增 `docs/adr/portal-0002-full-operation-console.md`（Proposed → 人工评审 Accepted）；记录架构（确定性动作 API + 受控 Job 执行器 + 人工/Agent 动作隔离）；列被拒方案（前端直调 LLM API Key；开放任意 shell 命令）与安全边界。
- [x] **Job 执行器 `scripts/lib/jobs.mjs`**（已实现，`tests/jobs.test.mjs` 7 例通过）：`action` allowlist（`run-skill:<skill>` 仅允许 `skills/` 枚举出的 6 个 skill、`ready`、`capture-run`、`integrate`、`previews-check`、`adr-sync-index`；**无任意 shell**）；每 feature 串行队列 + 写锁、超时与取消；日志缓冲 + SSE/轮询；Agent adapter（`claude -p` / `codex exec` / `pi`，可由 `ui-flow.config.json` 配 `agentRunner`）；`prompt = skills/<skill>/SKILL.md + 用户输入`；cwd 限定仓库/worktree；**子进程剥离 `X-Ui-Flow-Token` 等会话凭据，env 白名单**。
- [ ] **会话与事件持久化（供历史侧边栏）**：每次 Job 运行写入 `specs/<feature>/runs/<node>/<jobId>.json`（`{jobId, node, action, skill?, prompt, input, messages[], stdout, stderr, exitCode, startedAt, endedAt, actor:"agent", source:"web"}`；脱敏 token/密钥）；节点操作历史从现有权威记录聚合（`gate.history` / `approvals[]` / `rejections[]` / `audit_waiver` / `events` / feature ADR 状态变更 / Job 运行记录），不新建平行状态源；节点名映射：`brief`→brief-griller、`design`→design-director、`variants`→brief-to-variants/ready、`audit`→ui-audit-guidelines、`approval`→approve/reject/ADR accept、`api`→api-integrator/integrate。
- [x] **server API 扩展（`scripts/server.mjs`）**（已实现；`GET /api/skills`、创建 feature、flow/history/conversations、docs、previews、adr/accept、integrate、jobs/SSE/cancel）：
  - `GET /api/features/:f/flow` → 流程图数据：节点列表（`id/name/state/status/enteredAt`、回环边/active job、下一步可用动作）实时聚合
  - `GET /api/features/:f/history?node=<nodeId>` → 该节点操作历史（聚合 gate.history/approvals/rejections/waiver/ADR/Job 事件）；`GET /api/features/:f/conversations?node=<nodeId>` → AI 对话历史（读取 `runs/<node>/*.json`，脱敏后的 prompt/messages/日志）
  - `POST /api/features` `{feature, platforms}` → `gate init` + 目录创建（slug/平台启用校验）
  - `GET /api/features/:f/phase` → 当前阶段、下一步可用动作、各契约/ADR 状态（由 gate.state + contracts 推导）
  - `PUT /api/features/:f/docs/:doc` → 写 `brief.md` / `design-direction.md` / `audit-report.json` / `checklist.md`，返回 lint / 契约错误（非法拒绝或带错返回）
  - `POST /api/features/:f/jobs` → 运行 skill / ready / capture-run / integrate 等受控动作，返回 `{jobId}`；`GET /api/jobs/:id` 与 `GET /api/jobs/:id/stream`（SSE）、`POST /api/jobs/:id/cancel`
  - `POST /api/features/:f/previews` → 上传 PNG（仅图片、大小上限、路径必须在 `specs/<f>/previews/<platform>/`）或触发 capture-run
  - `POST /api/features/:f/adr/accept` `{id, by, confirm:"human-reviewed"}` → 人工 accept（复用 `acceptAdr`，记录 human）
  - `POST /api/features/:f/integrate` → 仅 `ui_approved` 且 audit/ADR/契约/视图锁齐全；复用同一 `transition`
  - 既有 `approve`/`reject`/`assert` 语义不变；所有端点保持 token + CSRF + 同源校验，人工动作需 confirm
- [ ] **前端工作台 `web/`**（待做）：**节点流程图**（横向/纵向流程：Brief → 调子 → 变体 → 审计 → 审批 → API；用颜色/图标区分 `done/current/blocked/pending/skipped`；打回 → draft、重新 ready、reintegrate 以回环箭头/虚线表示；浏览器 SSE/轮询实时刷新，审批或 Job 完成后节点状态立即更新）；**点击节点弹出右侧侧边栏（Drawer）**：Tab ①「操作历史」时间线（时间/操作者/人工或 Agent/来源 cli·web/动作/结果/关联记录，支持筛选）②「AI 对话历史」（按 job/轮次分组展示 prompt、Agent 输出、退出码、耗时；可折叠/复制/查看原始日志）③可选「产物/契约」快照；Drawer 支持 Esc/遮罩关闭、键盘可达、移动端全宽；另含文档编辑 + 实时 lint/契约提示；Skill 运行按钮 + 流式日志 + 取消；变体四态/上传/`capture-previews --run`/`gate ready` 按钮；审批区（ADR 列表与人工 accept、approve/reject、waiver、purge、记录）；API 区（OpenAPI 输入、api-map/view-lock/conflicts、integrate）；任务历史面板。
- [ ] **安全不变量**：approve / reject / reintegrate / ADR accept 只能是人工动作（confirm + token + CSRF + 人工姓名；Agent Job 无 token，无法调用）；写路径白名单（feature slug、doc 名、previews 路径防穿越）；上传仅 PNG 且大小受限；日志不泄漏 token；仍默认仅监听 `127.0.0.1`；Job 运行不继承会话 token。
- [ ] **测试**：`tests/jobs.test.mjs`（队列串行/取消/超时/allowlist 拒绝未知 action/环境与 token 剥离/会话写入 `runs/<node>/<jobId>.json` 并脱敏）；`tests/server-console.test.mjs`（新端点 400/401/403/404/409、文档编辑契约、上传越界/类型/大小、人工 vs Agent 隔离、integrate 前置、UI/CLI 写入字段一致、`/flow` 与 `/history` 数据字段与实时状态）；扩展 `tests/web-portal-e2e.test.mjs` 覆盖浏览器全链路（新建 feature → 编辑 brief → 运行 stub Job → 生成/上传截图 → ready → ADR accept → approve → integrate），并断言：流程图节点状态随操作实时变化、点击节点打开侧边栏、操作历史包含 approve/reject/ready/Job 事件、AI 对话历史显示 prompt 与输出、Job 身份不能 approve/accept。
- [ ] **文档与发布**：`docs/server.md` 新端点/操作矩阵/安全模型/**流程图与历史侧边栏说明（含 `runs/<node>/<jobId>.json` 结构）**；README、getting-started（Web 全流程 + 流程图/侧边栏操作）、troubleshooting（job 失败/超时/allowlist/token 隔离/上传限制/历史数据缺失）；CHANGELOG `2.6.0`；版本升至 `2.6.0`。

### 【v3.0 规划 / TODO】M13：Code Agent Platform 内核（M13.0 已完成）

> 参考 spec：`code-agent-studio/docs/specs/2026-12-04-explore-code-agent-workflow-spec.md`。**已拍板（2026-12-29，`docs/adr/adr-0005-code-agent-platform.md` accepted）**：
> ① 仓库：在 `ui-flow` 内演进为「平台 + Workflow Packs」；② 技术栈 **A**：平台内核 Python 3.12 + FastAPI + React/Vite + SQLite，**现有 Node `scripts/` 保留为 `ui-flow pack` 运行时**；③ **M12 前端（M12.4–M12.6）并入 M15.1**（M12 后端已在 `2.6.0` 交付）；`toolkit-0001` 与 `portal-0001` 已被 `adr-0005` 取代（superseded）。
> **M13 出口（可独立演示）**：新建项目（`local_dir` 必填 + GitHub 可选）→ 校验目录/git 根/LLM 连通 → 用 mock 或真实 OpenAI 兼容 LLM 跑一个 Task（工具循环 + 沙箱 + 独立 worktree/branch + 本地 commit）。

#### 项目模型（M13 必实现）
- `local_dir` **必填**：绝对路径、可写、全局唯一（重复 409）、**必须是 git 仓库根**（不存在/非 git 默认 `git init -b main`；是某 git 仓库子目录则拒绝）；它即**工作根目录 + git 目录 + Sub-Agent 沙箱边界**。
- `remote_url` **可选**：GitHub HTTPS/SSH；仅设置/更新 `origin`；**不自动 pull/fetch/push**、不存 GitHub 凭据；远端非空提示人工同步。
- 文档产物落 `<local_dir>/docs/{requirements,research,grill,adr,spec,review,reports}/`（进 git）；运行状态存平台 SQLite（不进目标仓库）；Task worktree 放 `<local_dir>/.worktrees/<taskId>` 并写入 `.git/info/exclude`。
- LLM 配置（项目级/全局）：OpenAI 兼容 `base_url`/`api_key`/`model`/是否支持工具调用 + 连通性校验；不做 Anthropic。

#### 切片（M13.0 → M13.3）
- [x] **M13.0 ADR 与仓库治理**：`docs/adr/adr-0005-code-agent-platform.md`（Proposed → 人工 Accepted）；`supersedes: [toolkit-0001, portal-0001]` 双向替代链（旧 ADR 标 superseded）；`.uiflow-toolkit`/scope 规则更新（允许 `backend/` `frontend/` `packs/` `cli/`，仍禁业务 `features/` `api/` 业务 `specs/<f>`）；`2.6.0` 发布。
- [x] **M13.1 平台内核骨架**（已完成，2026-12-29）：`backend/app/{db,llm,profiles,projects,main,cli}.py` + `backend/tests/test_m13_1.py`（6 例通过）+ `backend/pyproject.toml` + `backend/README.md`：SQLite 10 表 schema（settings/llm_profiles/projects + 预留 requirements/tasks/task_runs/rounds/decisions/events/jobs）、`/api/health`·`/api/session`（token+CSRF）·`/api/projects` CRUD+`/check`（local_dir 必填绝对/可写/唯一/git 根/自动 `git init -b main`/子目录拒绝；remote_url 可选 GitHub 仅设 origin 不自动推拉）、`/api/settings` + `/api/settings/llm-profiles`（OpenAI 兼容 `/models` 连通性检查；api_key 存 `secrets.json` chmod 600、不进 SQLite/响应/日志）、CLI `project create/list/show/check` + `settings llm add/list/check` + `serve`；CI 新增 Backend tests 步骤。
- [x] **M13.2 Agent Loop、工具沙箱与 Git 调度**（已完成，2026-12-29）：`backend/app/{llm,sandbox,gitops,agent,tasks}.py`：OpenAI 兼容 `chat_completion`（tools/tool_calls、SSE 流式、重试 408/409/429/5xx、超时、错误脱敏）；`Sandbox`（files 白名单读写/编辑、路径穿越/绝对路径/符号链接逃逸 `SandboxViolation`、glob/grep、shell 白名单前缀 + 拒绝操作符元字符 + env 剔除 API Key）；`gitops`（`task/<id>` 分支 + `<local_dir>/.worktrees/<taskId>`、`.git/info/exclude`、空初始 commit、本地 commit 不推送、按 local_dir 锁避免并发 `index.lock`）；`run_agent_loop`（工具循环、steps 限制、cancel_event、blocking_question→resolved_decision/blocked）；`TaskScheduler`（依赖图、`max_concurrency` 默认 3、依赖失败→skipped、`recover_interrupted` running→interrupted 且已完成保留、`resume_interrupted` 重置 worktree 从头重跑）；`backend/tests/test_m13_2.py` 6 例通过（总计 12 pytest）。
- [x] **M13.3 M13 最小闭环与测试**（已完成，2026-12-29）：`backend/app/main.py` 新增任务 API（`GET/POST /api/projects/:id/tasks`、`GET /api/tasks/:id`、`POST /api/tasks/:id/run`）；`cli.py` 新增 `task create/list/show/run`；`backend/tests/test_m13_3.py` 3 例（API 闭环：profile→项目→任务→同步 run→本地 commit→主分支不变/无远程推送→runs 记录→重复 run 400；CLI 端到端冒烟；LLM 超时）；连同 M13.2 6 例与 M13.1 6 例，后端 pytest 共 15 passed。M13 全部切片（M13.0–M13.3）完成，出口达成：新建项目（local_dir 必填 + remote 可选）→ LLM 连通校验 → 创建并运行一个 Task → 独立 worktree/branch 本地 commit。

### 【v3.0 规划 / TODO】M14：full-dev 工作流 pack（S0–S10；依赖 M13）

#### full-dev 工作流（S0–S10；文档落目标仓库 `docs/`，状态落 SQLite）
| 阶段 | 执行者 | 产物 | 门禁 / 循环 |
|------|--------|------|-------------|
| S0 需求提出 | 人 | `docs/requirements/<id>.md` | 人工确认开始 |
| S1 自动调研 | 调研 Sub-Agent（并行） | `docs/research/<id>.md`（事实/证据引用） | 调研覆盖度达标 |
| S2 Grill | 编排 Agent + 人问答（7 维度、默认 ≤5 轮、可“直接生成 PRD”） | `docs/grill/<id>.md`（Q/A/Why、`resolved_decisions`） | 维度齐备或人工“直接生成” |
| S3 ADR 起草与批准（**核心门**） | Sub-Agent 按域拆写 **前端 UI / 后端 UI / API ADR**（+data/security） | `docs/adr/{fe-ui,be-ui,api,...}-*.md`（Proposed） | **人工 ADR Approve**：全部 `accepted` 才放行；人工可改/打回重提 |
| S4 下一步决定 → Spec | 人确认技术选型；Agent 生成 PRD/HLD/LLD | `docs/spec/<id>.md`（关联 ADR 章节、验收标准） | 生成完成 |
| S5 自动 Review（Spec） | **新 Sub-Agent**（不带作者上下文）输出结构化 findings（blocker/major/minor+证据） | `docs/review/spec-r<round>.json` | 修复 ↔ 重新评审（默认 ≤3 轮，无 blocker；超轮升级人工） |
| S6 人工 Spec Review | 人 | `docs/review/human-spec-r<n>.md` | **归类机制**：Agent 给 `classification: adr-impacting \| spec-only` + 理由 → 人工一键确认记入 `decisions`；`adr-impacting` → 必须回 S3 新增/修订 ADR（Proposed）→ 人工重新 Accept → **下游 Spec/Build/Review/Report 全标 `stale` 并重跑**；`spec-only` → 改 Spec → 重走 S5 |
| S7 Spec Approve | **人工 Approve** | Spec 锁定版本（version/approved_at） | 通过解锁 Build |
| S8 Build（TDD） | 编码 Sub-Agent（并行 ≤3，每 Task 独立 branch/worktree） | `docs/coding-plan/<id>.md`（内嵌 YAML：`id/depends_on/files/acceptance`）+ 每 Task：**先失败测试（red）→ 实现（green）→ 测试全绿** | **机读门禁**：`task_runs.red_tests`（失败输出+commit）先于实现存在、`green_tests`（测试运行器 exit 0 全量通过+commit）、测试文件未被删除/跳过；只改 `files` 声明范围；调度器本地 commit（不推送） |
| S9 Code Review | **每轮全新 Sub-Agent**（独立会话 id，不带作者上下文），只报告不改代码 | `docs/review/code-r<round>.json` | 修复 → 重跑测试保持 green → 新 Sub-Agent 再审（默认 ≤3 轮，无 blocker；超轮升级人工） |
| S10 开发报告 | 编排 Agent 汇总 | `docs/reports/<id>.md`（ADR/Spec 版本、Review 轮次、修复记录、Task 分支/commit、测试结果、Unresolved Issues 表） | 人工审阅/最终验收（人工 gate） |

**不变式**：① 人工门禁（ADR Approve / Spec Approve / 最终验收）不可被 Agent 替代；② ADR 是源头，影响决策的人工意见必须回 ADR 重走，下游标记 stale 重跑；③ Review 每轮新 Sub-Agent、结构化 findings、只报告；④ TDD 完成条件 = 先有失败 case 且最终全部通过（机读证据）；⑤ 多轮上限可配、超轮升级人工；⑥ 全程事件/轮次/模型/耗时入 SQLite + `docs/reports/`，`interrupted` Task 重启整 Task 重跑；⑦ git 仅调度器执行，推送仅手动。

#### 切片（M14.1 → M14.3）
- [x] **M14.1 调研 / Grill / ADR 分域 + 人工 ADR Approve**（已完成，2026-12-29）：`backend/app/full_dev.py` + API 路由：S0 `POST /api/projects/:id/requirements`（写 `docs/requirements/<rid>.md`，自动 S1 调研 → `docs/research/<rid>.md`，失败 stage=research_failed 可 `POST /research` 重试）；S2 GrillMe（`GET /grill`、`POST /grill/questions` 7 维度选择题 ≤5 题/轮、最多 5 轮 `GRILL_ROUNDS_EXCEEDED`、`POST /grill/answers` 记录 `decisions(source=user)` + 7 维度齐备判定、`POST /grill/finish` 未齐备需 `skip=true`“直接生成”否则 `GRILL_INCOMPLETE`，`docs/grill/<rid>.md` 留痕）；S3 ADR 分域（`POST /adr/draft` 生成 **fe-ui / be-ui / api** 三篇 Proposed ADR 到 `docs/adr/<domain>-NNNN-<slug>.md`，候选 ≥2 被拒需 reason；`GET /adrs` 状态）；**人工 ADR Approve**（`POST /adrs/:adr_id/accept` 需 confirm+人工姓名、Agent 名拒绝、全部 3 域 accepted 才置 stage=adr_approved 与 adr_approved_at，否则保持 adr_review）；`backend/tests/test_m14_1.py` 3 例（总计后端 18 pytest）。
- [x] **M14.2 Spec + 自动 Review 循环 + 人工 Review 归类 + 失效传播 + 人工 Spec Approve**（已完成，2026-12-29）：`full_dev.py` 追加 S4–S7 与 API（`GET /spec`、`POST /spec/next-decision`、`POST /spec/generate`、`POST /spec/auto-review`、`POST /spec/fix`、`POST /spec/human-review`、`POST /spec/human-review/confirm`、`POST /spec/approve`）：S4 人工下一步决定（confirm+姓名）→ Spec 生成 `docs/spec/<rid>.md`（version 递增）；S5 全新 Review Sub-Agent 结构化 findings JSON（`docs/review/spec-r<N>.json`）↔ 修复循环，≤3 轮，第 3 轮仍有 blocker → `auto_review_escalated`，非法 findings 502；S6 人工意见 → Agent 归类建议（`adr-impacting|spec-only`+理由，`docs/review/human-spec-r<N>.md`）→ **人工确认**（decision 留痕）：`spec-only` 修订 Spec（版本递增）重走自动 Review；`adr-impacting` **ADR 全部重开 Proposed（文件+DB）、清空 `adr_approved_at/spec_approved_at`、`stale=1`、下游 stale 事件**，人工重新 accept ADR 后须重新生成 Spec；S7 人工 Spec Approve（confirm+人工姓名+Agent 名拒绝、`stale` 时拒绝）锁定 `spec_approved_at/spec_version`；`decisions.requirement_id` 迁移；`backend/tests/test_m14_2.py` 3 例（总计后端 21 pytest）。
- [x] **M14.3 TDD Build + 全新 Sub-Agent Code Review + 开发报告 + 人工验收**（已完成，2026-12-29）：`backend/app/build.py` + `tasks.run_tdd_task` + API（`POST .../build/plan|start`、`GET .../build`、`POST/GET .../code-review`、`POST .../code-review/fix`、`POST .../report`、`POST .../accept`）：Coding Plan Markdown 内 YAML（`id/title/prompt/depends_on/files/acceptance/test_command/allowed_commands`）解析校验（字段/依赖存在/无环/命令前缀白名单；非法 502）→ 依赖图创建 TDD tasks；S8 TDD 两阶段机读门禁：RED 仅写测试→`test_command` 必须失败且测试文件变更→提交 red commit；GREEN 冻结 red 文件（改写触发 sandbox.violation）→实现→测试必须 exit 0 全绿→提交 green commit；`task_runs.red_tests/green_tests` 存 `{ok,exit_code,output,commit,files,at}`；失败码 `TDD_RED_NOT_FAILING/TDD_NO_TESTS/TDD_GREEN_FAILED/TDD_NO_IMPL_FILES` 等；S9 每轮全新 Sub-Agent 评审（`docs/review/code-r<N>.json`，≤3 轮，第 3 轮 blocker 升级 `code_review_escalated`，非法 findings 502）↔ 修复（冻结测试、修后重跑测试必须全绿、提交 fix commit，失败 `CODE_FIX_TESTS_FAILED`）；S10 生成 `docs/reports/<rid>.md`（概览/Spec/ADR 表/Spec Review/任务提交/TDD 证据/Code Review/测试结果/Unresolved Issues 表），支持 `report_ready`/`code_review_escalated`/`build_failed`；人工最终验收（confirm+姓名+Agent 名拒绝；有 unresolved 需 `waive_unresolved=true`；写 `final_acceptance` decision）；`tasks` 新增 `requirement_id/plan_id/tdd/test_command` 迁移；`pyyaml` 依赖；`backend/tests/test_m14_3.py` 5 例（总计后端 26 pytest）。

### 【v3.0 规划 / TODO】M15：Web（React+Vite）+ CLI 对等 + packs 合并 + 发布 v3.0.0

- [x] **M15.1 Web 前端（含 M12.4–M12.6 并入）**（已完成，2026-12-29）：`frontend/` React 18 + Vite 5 控制台（Projects 新建 local_dir 必填+GitHub 可选+LLM profile/检查；需求工作台全流程操作+**流程图 + 点击节点侧边栏（操作历史/AI 对话评审历史/产物契约）**、人工门禁带「我已人工审阅」+人工姓名；Task 看板含 TDD red/green 证据；运行日志 SSE（fetch+token header）；ui-flow Pack 审阅台页面嵌入/新标签打开 M12 门户保留 approve/reject/waiver/ADR accept/文档编辑/previews/jobs/integrate；Settings LLM profile+并发设置）；FastAPI 托管 `frontend/dist`（`/api/*` 未匹配仍 JSON 404）；新增 `GET /api/projects/:id/events`、`GET .../events/stream`（SSE）、`GET /api/requirements/:id/artifacts`；CI 增前端构建步骤；ADR `platform-0002`（Proposed）；`backend/tests/test_m15_1.py` 3 例（后端合计 29 passed），Node 114 passed。
- [x] **M15.2 CLI 对等与旧 CLI 兼容**（已完成，2026-12-29）：`backend/app/cli.py` 补齐 `requirement create/list/show/artifacts/accept`、`grill questions/answer/finish/show`、`adr draft/list/accept`、`spec show/next/generate/auto-review/fix/human-review/classify/approve`、`plan generate/start/show`、`review run/fix/list`、`report generate/show/accept`、`run --task`、`status --project/--requirement`、`settings show/update`，保留既有 `project/task/settings llm/serve`；人工动作强制 `--by` + `--confirm human-reviewed`（后端 confirm + Agent 黑名单）；新增 `scripts/code-agent.mjs` 包装（`bin.code-agent`、`npm run cli`）；`backend/tests/test_m15_2.py` 3 例 + `tests/platform-cli.test.mjs`（Node 116 passed）；既有 `ui-flow` 子命令（init/gate/verify-platforms/serve/platforms）与 pack 运行时保持不变。
- [x] **M15.3 E2E、安全与发布 v3.0.0**（已完成，2026-12-29）：`tests/platform-e2e.test.mjs`（启动 `code-agent serve` + mock LLM + 后端全链路：项目/需求/调研/Grill/ADR 人工 Accept/下一步决定/Spec/自动 Review/**人工意见归类 adr-impacting→ADR 重开+stale 重走**/人工 Spec Approve/TDD Build red-green 提交证据/Code Review blocker→fix 重跑测试绿→clean/报告 Unresolved Issues 表/人工验收 + 事件/SSE/React 根路由 + **Chrome CDP UI 冒烟**：登录→流程图/节点侧边栏→pack 审阅台→Settings→运行日志 SSE）；`backend/tests/test_m15_security.py` 3 例覆盖 token/CSRF/Origin/SSE header-only/人工门禁 Agent 黑名单（API+服务层）/沙箱越界/符号链接/shell 元字符/命令白名单/env 脱敏；CI 顺序调整为前端构建→安装后端依赖→Node 单元+E2E→后端 pytest；版本升至 `3.0.0`（根 package/backend pyproject/pyproject pyyaml/plugin）；文档 `docs/platform.md`、`docs/migration-v3.md`、`docs/reviews/2026-12-29-m15-release-review.md`、README/CHANGELOG/backend README；验收：Node 117 passed、后端 35 passed、`npm run check` 全绿；遗留：ADR `platform-0002` 保持 Proposed 待人工 Accept。
---

## 3. 验收标准（Skill/工作流级）

1. **门禁零绕过**：100% 拦截 `ui_approved !== true` 的 `api/` 变更与越界基线修改。
2. **收敛可控**：`brief-griller` 在测试集上稳定在 2 轮内产出可用 `brief.md`，无无限追问。
3. **跨 Agent 兼容**：同一份 `SKILL.md` 在目标 Agent 工具中触发率与禁区遵守率达标。
4. **并发无损**：多分支并行跑完 `ui` 阶段后合并，无全局样式污染或门禁状态串写。
5. 【v1.1】**审美收敛**：`design-direction.md` 100% 通过契约校验；变体截图与调子文档中无「要求使用」的禁止效果；Tonic 语义对齐表只含 Tier 1 或已登记层级。
6. 【v1.1】**审计零越界**：`audit-report.json` 不含任何可直接应用的修改内容；`blocker > 0` 时 `gate.mjs approve` 被拒绝，除非人工 `--waive-audit` 并留痕。
7. 【v1.1】**入口零分叉**：三个 Agent 入口解析到与 `skills/` 完全相同的字节；仓库中不存在 `skills/` 之外的 `SKILL.md` 副本；CI 任一项不一致即失败。
8. 【v2.0】**平台覆盖**：每个 platform feature 声明的平台都有 ≥ 1 个四态齐全的变体与审计报告，否则 `ready` 拒绝；`approve` 通过后该 feature 的 `ui_approved = true`、其 `api/` 放行（**D3=B**：按平台拆 feature 分阶段解锁；需求级聚合视图展示各子 feature 的审批状态；任一平台打回仅回退该 platform feature）。
9. 【v2.0】**隔离一致**：每个平台的 `features/` 只能从该平台的 `@ui-flow/ui[-<stack>]` 导入；Tier 2/3 登记必须带 `platform`；跨平台导入与直接导入被禁第三方 UI 库均被拦截。
10. 【v2.0】**视图锁**：`api-integrator` 对每个已审批平台生成并校验 `view-lock.<platform>.json`，键名按平台（`testid` / `testID` / `testTag` / `accessibilityIdentifier`）。
11. 【v2.0】**审计口径**：审计报告 `checks[]` 按平台覆盖专属分类（触摸目标 / 动态字体 / 安全区 / DPI / 屏幕阅读器 / 快捷键 / 窗口态），度量值写入 `evidence`。
12. 【v2.0】**令牌单一来源**：`design/tokens.json` 是唯一真源，各平台生成物与之一致，否则 CI 失败。
13. 【v2.1】**Web 门户闭环**：通过 Server Web 页面可完整走完「浏览 feature → 审阅 brief/调子/四态截图/审计 → approve 或 reject → `gate.json` 更新」；approve/reject 必须带人工确认字段与本机 token；与 CLI 审批产生的 `gate.json` 字段（state、approvals/rejections、history、audit_waiver）逐项一致。
14. 【v2.1】**审批防绕过**：无 token → 401；缺交互确认 → 403；blocker 无 waiver → 400；Agent 名 `--by` 拒绝；server 只监听 127.0.0.1（除显式 `--host` 且打印风险提示）；仅写 `specs/<feature>/gate.json`；零新增运行时依赖。
15. 【v2.2】**ADR 全程遵循**：100% 的架构性变更（协议 Schema、状态机、门禁规则、Tier 规则、平台栈、令牌、Skill 契约、CI 架构、门户安全模型）在实现前有对应 ADR（Proposed → Accepted），PR 中附 ADR 链接；回填 ADR 覆盖已交付关键决策（gate-0001、tier-0001、init-0001、platform-0001、tokens-0001、contracts-0001、portal-0001、toolkit-0001；adr-0001 编号前缀规范）。
18. 【v2.6】**Web 全流程闭环**：通过 Server Web 门户可完成完整 ui-flow 操作（新建 feature → brief/调子/变体/截图/审计 → ADR accept → approve/reject → api-integrator/integrate）；Web 与 CLI 产生的 gate/契约记录字段一致（仅 `source`/actor 标明入口），门禁不变量不变。
19. 【v2.6】**人工/Agent 隔离**：approve / reject / reintegrate / ADR accept 仅人工（confirm + token + CSRF + 人工姓名）可执行；Job 执行器运行的 Agent 无法获取会话 token、无法调用人工端点；未知 action/任意 shell 被 allowlist 拒绝。
20. 【v2.6】**受控写入与日志**：文档/预览上传有类型、大小与路径白名单（防穿越）；日志与 API 响应不泄漏 token；每 feature 串行队列，取消/超时可用；SSE/轮询日志可观测。
22. 【v3.0】**项目创建模型**：新建项目必须指定本地开发目录（`local_dir`，绝对/可写/全局唯一/为 git 仓库根，非 git 默认 `git init -b main`，子目录拒绝），GitHub `remote_url` 可选（仅设置 `origin`，不自动 pull/push，不存凭据）；该目录即工作根目录、git 根目录与 Sub-Agent 沙箱边界；文档产物落该目录 `docs/`，运行状态在 SQLite，worktree 在 `.worktrees/`（`.git/info/exclude`）。
23. 【v3.0】**端到端 full-dev 流程**：需求 → 自动调研 → Grill → ADR（分前端 UI / 后端 UI / API，全部 Proposed）→ **人工 ADR Approve** → 下一步决定 → Spec → 自动 Review（Sub-Agent）↔ 修复（多轮≤N 收敛）→ 人工 Review（意见涉及架构必须回 ADR 重走，人工重新 Approve，下游产物/commit 标记 stale 重跑）→ **人工 Approve Spec** → Build（TDD：先失败 case → 代码 → 全部测试绿）→ Code Review（每轮全新 Sub-Agent）↔ 修复（多轮，修后测试保持绿）→ 开发报告（`docs/reports/` 含 commit 列表、Review 轮次、测试结果、Unresolved Issues 表）→ 人工验收。
24. 【v3.0】**人工与 Agent 边界**：ADR Approve、Spec Approve、最终验收仅人工（confirm + 会话 token+CSRF + 人工姓名，Agent 名黑名单）；Agent 无法获取 token；Sub-Agent 只报告不直接改评审对象；git 仅调度器执行（推送手动）；工具越界（files 外写入、shell 白名单外、非 LLM 网络）被拒绝并上报；并行上限 3；重启后运行中 Task 整 Task 重跑，已完成 Task 保留。
25. 【v3.0】**ui-flow 降级为 pack**：现有 ui-flow 6 Skill / gate 状态机 / 契约 / ADR / tokens / capture / M10/M12 门户能力作为 `ui-flow pack` 在平台内与独立 CLI 两种方式可用，旧 98 测试继续通过；平台通用 full-dev pack 与之共用 Workflow Engine/Packs 机制。
26. 【v3.0】**可测断言（M13/M14 出口）**：① `local_dir` 校验：重复 409、git 子目录拒绝、非 git 自动 `git init -b main`、远端仅设 `origin` 且不自动 pull/push；② 并行上限默认 3 且可配；③ Spec/Code 自动 Review 默认 ≤3 轮，超轮升级人工；④ 重启后 running → `interrupted` 100% 重跑、已完成 Task 0 丢失；⑤ Sub-Agent 越界写入 / shell 白名单外 / 非 LLM 网络 / git 操作 100% 拒绝并记 Unresolved；⑥ S6 归类：`adr-impacting` 100% 触发 ADR 重开与下游 stale 重跑、`spec-only` 不重开 ADR；⑦ TDD 门禁：无 `red_tests` 记录或 `green_tests` 非全绿 100% 拒绝进入 Code Review；⑧ Review 每轮 Sub-Agent 会话 id 互不相同；⑨ 开发报告必含 Unresolved Issues 表。
21. 【v2.6】**流程图与历史侧边栏**：Feature 工作台显示节点流程图并实时反映当前流转状态（含打回/重跑回环）；点击任意节点弹出侧边栏，可在 Tab 间查看该节点「操作历史」（含 at/操作者/人工或 Agent/来源/动作/结果，覆盖 gate.history/approvals/rejections/waiver/ADR/Job 事件）与「AI 对话历史」（prompt、Agent 输出、退出码/耗时）；数据来自 `gate.json` 权威记录与 `runs/<node>/<jobId>.json`（脱敏、不泄漏 token）；刷新/审批/Job 结束后状态与历史即时更新。
17. 【v2.2/v2.4】**工作流遵循 ADR**：每个功能 `ready` 前存在 `docs/adr/<feature>-NNNN-*.md`（前缀=feature 名）、`approve`/`integrate` 前该功能全部 ADR 为 `accepted`；Accepted 仅人工 `check-adr --accept` 可设置（Agent 名/非 TTY 被拒）；`ui-flow-check` 的 `adr` 步骤按 state 强制；`init` 为业务仓库安装 `docs/adr/` 脚手架。
16. 【v2.2】**ADR 校验有效**：`adr` 检查步骤 100% 拦截：编号不连续/重复、缺必填字段、候选方案 <2、索引不一致、`superseded` 断链、受保护路径变更无 ADR 且无 `adr-not-needed` 标签；`accepted` 不可由 Agent 自动设置。

---

## 4. 风险与缓解

- **Agent 忽略「暂停等审批」**：在 `SKILL.md` 末尾加入显式停止词与 `gate.json` 写保护，并在 CI 做二次兜底。
- **Tonic UI v3 API/样式变更**：将版本适配收口在 `packages/ui` 单一封装层，Skill 只依赖契约而非底层细节。
- **规则膨胀导致 Token 浪费**：保持 `SKILL.md` 短小精悍，把组件清单与降级明细拆成按需读取的参考文件。
- 【v1.1】**审计 Skill 越权修 DOM**：契约层禁止 `patch/diff/changes` 字段；Skill 层 `<STOP>` 与「只报告」红线；CI 对报告重新校验。
- 【v1.1】**定调子与审计口径冲突**：审计以 `design-direction.md` 为唯一基线，`checks[]` 必须逐条覆盖 `forbidden:<n>`，缺失即契约失败。
- 【v1.1】**多入口漂移**：入口只允许软链接或生成副本，禁止手写；`sync-agents --check` + 分叉扫描进 CI。
- 【v2.0】**平台栈选型反复**：M6 设人工决策门，结论写入受 CODEOWNERS 保护的 `ui-flow.config.json#platforms`，变更栈视为主版本变更并走迁移脚本。
- 【v2.0】**原生截图/CI 成本高**：截图由本地 `capture-previews` 生成并提交（与 web 一致）；CI 只做静态校验，模拟器任务作为夜间可选。
- 【v2.0】**令牌漂移**：`tokens.json` 单一来源，各平台产物为生成物，CI 校验一致性。
- 【v2.0】**规则膨胀**：Skill 正文不增长，平台细节全部放 `references/platforms/<p>.md`，按 brief 声明的平台按需读取。
- 【v2.0】**同一 feature 多平台并发写 gate.json**：同一 feature 的多平台变体在同一 worktree 内串行产出；需要并行则拆 feature（`<f>-<platform>`）并在 brief 中互相引用。
- 【v2.1】**Agent 通过 HTTP 自助审批**：server 仅监听 `127.0.0.1` + 一次性 TTY token + 交互确认字段 + 同源/CSRF 校验；AGENTS 硬规则禁止 Agent 读取 token 或调用审批 API；CI 复核审批记录。
- 【v2.1】**局域网暴露风险**：默认仅 127.0.0.1；`--host 0.0.0.0` 需显式参数并打印风险提示（token 仍必需），文档标注共享场景与关闭方式。
- 【v2.1】**并发写 gate.json**：server 侧文件锁串行化写入；写前重新读取并执行状态机校验；冲突返回 409 并提示刷新重试。
- 【v2.1】**门户与 CLI 双实现漂移**：把 approve/reject 逻辑抽到 `scripts/lib/approve.mjs` 单一实现，CLI 与 server 共用；测试校验两条路径结果一致。
- 【v2.1】**只读不改业务**：server 权限白名单只含 `specs/<feature>/gate.json`；拒绝任何写 `features/**` / `packages/ui/**` / `design/**` 的端点。
- 【v2.2】**ADR 流于形式**：模板强制「候选方案 ≥2 含被拒原因 + 后果 + 回滚」，校验拦截空泛 ADR；评审由 CODEOWNERS 负责，Accepted 必须人工设置（类比审批的人工属性）。
- 【v2.2】**ADR 过期/断链**：`superseded` 必须指向存在的新 ADR 并双向引用，`check-adr` 在 CI 强制；索引自动校验同步。
- 【v2.2】**过度官僚拖慢小改动**：允许 `adr-not-needed` 标签（在 PR 说明理由）放行非架构性变更；速查表明确哪些路径触发 ADR 要求。
- 【v2.6】**UI 成为 Agent 自助审批通道**：人工动作与 Job 执行器严格分权（Job 子进程不继承 token、无人工端点凭据）；人工动作仍需 confirm + TTY 语义、记录 actor_type/human；E2E 断言 Job 身份调用 approve/accept 被拒。
- 【v2.6】**任意命令/路径注入**：Job 仅接受 allowlist action + 枚举 skill；feature/doc/预览路径全部白名单校验（防 `..` 穿越）；上传仅 PNG 且有大小上限。
- 【v2.6】**Agent CLI 兼容性与漂移**：通过 `agentRunner` 适配 claude/codex/pi，prompt 仅读取 `skills/` 单一事实源；日志与产物按统一契约校验，不依赖某 Agent 私有格式。
- 【v2.6】**长任务与并发**：每 feature 队列 + 超时 + 取消；SSE 断线可轮询；写 gate 仍用 feature 锁串行化。
- 【v2.6】**AI 会话历史泄漏凭据**：`runs/<node>/<jobId>.json` 写入前做 token/密钥脱敏（复用会话 token 永不进入子进程 env）；仅本地 token 鉴权可读；日志文件放 `specs/<f>/runs/`（受门禁目录，不落 `api/`/`features/`）。
- 【v3.0】**ADR 重开导致下游失效风暴**：失效传播按依赖图精确标记（Spec/Build/Review/Report stale），保留历史版本可追溯；人工意见先归类（架构 vs 局部）再决定回退层级，避免每次小改都全量重跑。
- 【v3.0】**Sub-Agent 越权/注入**：files 白名单 + 沙箱路径校验 + shell 白名单 + 网络限制 + git 仅调度器 + Agent 无 token；所有越界记为 Unresolved/审计事件；代码评审用全新 Sub-Agent 且只报告不改代码。
- 【v3.0】**TDD 形式化（先写失败 case 走过场）**：门禁校验「实现前存在失败测试记录 + 实现后测试全绿 + 测试未被删除/跳过」，评审 checklist 含测试真实性与覆盖；mock LLM 测试覆盖红绿流程。
- 【v3.0】**重启/并发状态损坏**：SQLite 事务 + 每 Task 单 worktree/branch + 调度器互斥；重启只把 running 标 interrupted 并整 Task 重跑，已完成 Task 保留；推送仅手动避免误推。
- 【v3.0】**平台与 ui-flow 双形态漂移**：ui-flow pack 契约以现有 JSON Schema/Markdown 为唯一真源，平台通过 CLI/文件协议复用；两形态共用同一套测试夹具与 E2E。
- 【v2.6】**流程图与历史状态不一致**：节点状态由 `gate.json`（权威状态机）+ 契约 + Job 记录派生，不另存平行状态；历史聚合只读；写操作完成后广播 SSE 刷新，前端轮询兜底。

---

## 4.1 评估记录

- [2026-12-29 PLAN 与 ADR 评估](reviews/2026-12-29-plan-adr-review.md)：**P0/P1 已全部处理（见报告 §6 处理结果）** —— `portal-0002` 补记 + accept、`adr-0005` accepted（拍板仓库/技术栈/M12 前端归属，supersedes toolkit-0001/portal-0001）、CI push 兜底、PLAN M13/M14/M15 重排、S6 归类与 TDD 机读证据、验收 #26、2.6.0 发布；M13.0 完成，下一步 M13.1；P2-1/P2-3 延后。原始发现 P0 —— M12 后端提交 `8d65fcf` 缺 `portal-0002` ADR、M13 三个默认决策未拍板、CI 对 main 缺 ADR/边界兜底；P1 —— M13 过大、M12 悬置、S6 归类与 TDD 机读证据未定义、ADR 替代链缺失；处理顺序：补 ADR + CI 兜底 → 拍板 → 重排 M13/M14/M15 → M13.0。

### 【v4 规划 / 待拍板】M16–M18：多用户账号与 RBAC · 统一工作台与 UI 重组 · 桌面端与更名

> 2026-12-29 更新：产品名拍板 **Kilnmark**；完整 PRD 见 `docs/plans/2026-12-29-v4-platform-upgrade-plan.md`（已扩写为 v3 功能基线 + v4 需求）。**开发已从零迁至新仓库 `~/project/vince/Kilnmark`**（ADR 规则参考 adr.github.io，M0 初始化完成）；下列 M16–M18 对应新仓库 ROADMAP 的 M1–M5，本仓库不再实现 v4，作为 v3.0.0 来源归档。

- [ ] **M16 账号与 RBAC 底座**：内置 root 引导（环境变量/一次性密码 + 强制改密）；账号密码登录（服务端会话：Web Cookie+CSRF / 桌面·CLI Bearer）与绑定用户的 API Token（默认无 `gate:*`）；RBAC 权限码 + 内置角色 + 项目级作用域（项目管理 / 工作流审批 / AI 模型管理三类）；审批人取自会话并写 `actor_user_id`；后台作业队列替代同步长请求；审计 events 带 actor。
- [ ] **M17 统一工作台与 UI 重组**：工作台（我的待办 / 运行中任务 / 最近项目 / 指标）+ 审批中心；导航重组为日常工作区 / 个人区 / 系统管理区（用户与权限、AI 模型、平台设置、审计日志）；权限驱动菜单显隐与按钮状态；ui-flow Pack 审阅台融入项目「审阅与门禁」并由平台代理审批。
- [ ] **M18 桌面端封装与更名发布（v4.0.0）**：Tauri v2 + sidecar 后端（自动拉起/回收、首次运行向导、远程服务器模式、系统托盘、桌面通知）；项目更名（融合「签章+受控过程+有界框架」：方案 A **Signet** 平台 + **Kiln** 流程引擎 + **Trellis** Agent 运行时三柱命名（推荐），或方案 B 单一融合词 **Kilnmark/窑印**；`code-agent`、`ui-flow` 作为过渡别名保留）；数据目录自动迁移；三平台构建与文档。
- 待拍板决策点（ADR 候选）：`auth-0001/0002`、`rbac-0001`、`db-0001`、`jobs-0001`、`desktop-0001`、`secrets-0001`、`rebrand-0001`、`gates-0001`（多人会签，可延后）。

## 5. 实施进度（M1–M12 已交付；M13–M15 已交付 **v3.0.0**（Code Agent Platform + ui-flow pack）；ADR platform-0002 保持 Proposed 待人工 Accept）

已完成（本次）：
- [x] `docs/PLAN.md`（本文件）
- [x] `skills/design-director/SKILL.md` + `references/`（tone-rules、tonic-semantics、template）
- [x] `skills/ui-audit-guidelines/SKILL.md` + `references/`（checklist、measuring、report-format）
- [x] Skill `order` 重排（griller 1 → director 2 → variants 3 → audit 4 → gatekeeper 5 → integrator 6）、`.claude-plugin/plugin.json` 收录、`sync-agents` 重新生成入口

已完成（v1.1 交付记录）：
- [x] M1 契约：`scripts/lib/contracts.mjs` + `scripts/skill-output-check.mjs`（design-direction / audit-report 校验，含 forbidden:n 覆盖与 Tier 联动）
- [x] M1 Schema：`gate.schema.json` 审批记录增加可选 `audit_waiver`
- [x] M2 接入：`brief-to-variants`（前置检查后调用 design-director；变体遵循禁止清单）、`ui-gatekeeper`（呈审前调用 ui-audit-guidelines；approve 提示 `--waive-audit`）
- [x] 门禁接线：`gate.mjs ready` 要求 design-direction 通过契约；`gate.mjs approve` 要求 audit-report 通过契约且 `blocker_count === 0` 或 `--waive-audit`
- [x] `ui-flow-check.mjs` 增加 `outputs` 步骤
- [x] M4 防分叉：`sync-agents.mjs --check` 增加分叉扫描（`skills/` 之外的 `SKILL.md`、陈旧入口）
- [x] 一键激活：`scripts/init.mjs`（`npx github:vince6799/ui-flow init`）—— 安装 + 生成入口 + 校验，幂等，32 个测试通过
- [x] 全局安装 + 平台启用管理：`npm install -g github:vince6799/ui-flow` → `ui-flow init --platforms web,macos`；后期新增平台 `platforms add` 进入 `platformTasks`（pending，未完成任务）→ **由用户确认** `platforms start` 后才启用；`platforms list/remove`；`enabledPlatforms` 写入 config，`gate ready` 与 CI `platforms` 步骤强制校验
- [x] 工具包仓库范围护栏：`.uiflow-toolkit` + `scripts/check-scope.mjs` + `scope` 步骤（只允许工作流内容；业务仓库自动跳过）
- [x] M4 测试：`tests/contracts.test.mjs`、`tests/cross-agent.test.mjs`（fixtures ×3 Agent、3×3 交叉、越界样例）；更新 `cli.test` / `worktree-concurrency.test` / `agents-sync.test` 夹具（写入 design-direction 与 audit-report）
- [x] M5 文档：README 技能表与门禁表、getting-started 多 Agent 入口节、troubleshooting 新错误码、CHANGELOG 1.1.0

已完成（v2.0 多平台扩展 M6–M9 / M10 / M11）：
- [x] M6 人工决策门 D1–D4 已拍板：**D1=B Tauri · D2=A React Native（默认）· D3=B 按平台拆 feature 分阶段解锁 · D4=A 本地截图提交（默认）**（实施时写入 `ui-flow.config.json#platforms`）
- [x] M6 协议 v2.0：brief `platforms`、gate `platforms[]` 与 `variant.platform` / `approval.platform`、`view_locks` 取代 `dom_lock_path`
- [x] M6 目录布局 `ui/<platform>/V<n>` + `migrate-v2.mjs`；`design/tokens.json` + `gen-tokens.mjs`
- [x] M7 `packages/ui-<stack>` 骨架、`tiers.json.platform`、按平台的导入扫描与边界规则
- [x] M8 六个 Skill 的平台化（正文不增长，平台细节入 `references/platforms/<p>.md`）、`capture-previews.mjs`、按平台 CI
- [x] M9 多平台并发/一致性测试、平台文档、CHANGELOG 2.2.0
- [x] M10（v2.1）Server Web 页面：`scripts/server.mjs` + `web/` 单页（feature 列表 / brief / 调子 / 四态对照 / 审计 / checklist）+ approve/reject 面板 + 一次性 token 防 Agent 自助审批 + `scripts/lib/approve.mjs` 共用状态机 + `tests/server.test.mjs` + 文档
- [x] M11（v2.2）ADR 决策记录体系（编号带 feature 前缀 `<feature>-<NNNN>` 防冲突）：`docs/adr/`（`_template.md` + `README.md` 索引）+ 回填历史 ADR（gate-0001…toolkit-0001 + adr-0001） + `scripts/check-adr.mjs`（CI `adr` 步骤）+ 受保护路径变更强制 ADR（或 `adr-not-needed`）+ PR 模板/CODEOWNERS/AGENTS 硬规则 + `tests/adr.test.mjs` + 文档；**整个开发过程遵循 ADR（Proposed → Accepted → 实现）**


### 待开发（v2.6 M12：Server Web 完整操作台 —— 仅规划 / TODO）

- [ ] M12 ADR：`docs/adr/portal-0002-full-operation-console.md`（Proposed → 人工 Accepted）
- [x] M12 后端：`scripts/lib/jobs.mjs` + `scripts/lib/portal-data.mjs` + server 新 API（jobs/SSE/flow/history/conversations/docs/previews/adr-accept/integrate）；`tests/jobs.test.mjs` 7 例、`tests/server-console.test.mjs` 9 例通过
- [ ] M12 Job 执行器：`scripts/lib/jobs.mjs`（allowlist / 队列 / 超时取消 / SSE 日志 / Agent adapter / 子进程剥离 token）
- [ ] M12 server API：`POST /api/features` · `GET /api/features/:f/phase` · `PUT /api/features/:f/docs/:doc` · `POST /api/features/:f/jobs` · `GET /api/jobs/:id` + `/stream` · `POST /api/jobs/:id/cancel` · `POST /api/features/:f/previews` · `POST /api/features/:f/adr/accept` · `POST /api/features/:f/integrate`
- [ ] M12 前端工作台（**并入 M15.1**）：阶段流程**图**（实时流转状态/回环）+ 点击节点**侧边栏**（操作历史 / AI 对话历史 / 产物快照）+ 文档编辑/契约提示 + Skill 运行与流式日志 + 截图上传/run/ready + 审批/ADR 区 + API 区 + 任务历史
- [ ] M12 会话与历史持久化：`specs/<feature>/runs/<node>/<jobId>.json`（脱敏）+ `/api/features/:f/flow` + `/history` + `/conversations`
- [ ] M12 测试与文档（后端测试已完成；E2E 并入 M15.3，server.md/CHANGELOG 2.6.0 已补）：`tests/jobs.test.mjs`、`tests/server-console.test.mjs`、E2E 全链路扩展（流程图状态 + 节点侧边栏 + 操作历史 + AI 对话历史 + Job 隔离）；`docs/server.md`/README/getting-started/troubleshooting/CHANGELOG 2.6.0

### 待开发（v3.0：M13 内核 / M14 full-dev / M15 Web+CLI+发布）

- [x] M13.0 ADR `adr-0005-code-agent-platform.md`（accepted；supersedes toolkit-0001 & portal-0001）；拍板：仓库内演进 / 技术栈 A（Python FastAPI + React/Vite + SQLite；Node scripts 保留为 ui-flow pack runtime）/ M12 前端并入 M15.1；`.uiflow-toolkit` 规则与 2.6.0 发布
- [x] M13.1 平台内核骨架（backend FastAPI + SQLite schema + 本地 token/CSRF + 项目 CRUD：local_dir 必填/remote 可选/git init/LLM 连通性 + 设置 + CLI 骨架 + tests）
- [x] M13.2 Agent Loop + 工具沙箱（read/write/edit 仅 files 范围、glob/grep、shell 白名单、仅 LLM 网络）+ Git 调度（worktree/branch/commit/不自动推送）+ 并行默认 3 + 重启恢复 + Blocking Question
- [x] M13.3 最小闭环（新建项目 → LLM 连通 → 跑一个 Task）+ mock LLM/沙箱/项目校验测试（任务 API/CLI + test_m13_3.py）
- [x] M14.1 调研 / Grill（7 维度、≤5 轮）/ ADR 分域（前端 UI·后端 UI·API）+ 人工 ADR Approve
- [x] M14.2 Spec + 自动 Review 循环（≤3 轮）+ 人工 Review 归类（Agent 建议 classification+理由，人工确认；adr-impacting 回 ADR 重开 + 下游 stale 重跑）+ 人工 Spec Approve
- [x] M14.3 TDD Build（Coding Plan YAML 依赖图；task_runs.red_tests/green_tests 机读门禁）+ 全新 Sub-Agent Code Review 多轮循环 + docs/reports 开发报告（Unresolved Issues 表）+ 人工验收 + 测试
- [ ] M15.1 Web 前端（React+Vite 六页面 + 流程图/侧边栏 + ui-flow pack 审阅台，M12.4–M12.6 并入）
- [ ] M15.2 CLI 对等 + 既有 ui-flow 子命令路由到 pack
- [x] M15.3 Chrome E2E 全链路 + 安全回归 + 文档 + 发布 v3.0.0

## 5.1 后续可选（需环境，已工具化）

以下残余增强项已按 ADR `adr-0004` 实现工具化；外部工具链缺失时自动 `skipped`（不阻塞门禁与 CI）：

- [x] `capture-previews.mjs --run`：**真正执行**平台截图命令（优先 `platforms.<p>.previewCommand` argv 配置；内置 Playwright 可直跑；未配置/工具缺失 → skipped/missing，`--allow-missing` 放行；产物非空校验）；`tests/capture-run.test.mjs` 4 例
- [x] `scripts/verify-platforms.mjs`：静态（tiers/imports/tokens/包结构）+ `tsc --noEmit`（三个 UI 包，配 `packages/types/peers.d.ts` 最小 shim；无 tsc 则 skipped；已修复 tsc 暴露的 `EmptyState.tsx` 引号、`tiers.ts` 类型、`ui-mobile` tokens 路径 3 处真实缺陷）+ 工具链矩阵（tsc/cargo/rustc/tauri/gradle/adb/xcrun/xcodebuild）+ `--run-build` 执行 `platforms.<p>.verifyCommand`（`--require-build` 强制）；`tests/verify-platforms.test.mjs` 4 例
- [x] Web 门户浏览器端 E2E：真实 `ui-flow serve` + headless Chrome（CDP over Node 内置 WebSocket，零依赖；无 Chrome 自动 skip）—— token 登录 → feature 列表 → 详情（截图/本地预览/checklist 逐项）→ 未勾选确认被拦截 → 勾选确认 approve → `gate.json` 落盘 `source=web`；`tests/web-portal-e2e.test.mjs`

---

## 6. 【v2.0】平台矩阵（速查；决策 D1–D4 已确认，最终以 `ui-flow.config.json#platforms` 为准）

| 平台 | 推荐栈 | 包 / 入口 | Tier 1（设计系统原生） | Tier 2（适配器） | Tier 3（自建） | 四态 Mock 与截图 | 视图锁键名 | 审计基线 |
|------|--------|-----------|------------------------|------------------|----------------|------------------|------------|----------|
| web（现状） | React + Tonic UI v3 | `packages/ui` → `@ui-flow/ui` | `src/tonic/` | `src/antd/`（ConfigProvider 前缀隔离） | `src/custom/` | `?state=` + Playwright | `data-testid` | WCAG 2.1 |
| macos | **D1=B：Tauri（已拍板）** | `packages/ui-desktop`（Tauri 壳共享） | Tonic 语义 → 平台主题（窗口/菜单/快捷键原语） | 第三方桌面库经适配器（`@tauri-apps/api` 经适配器隔离） | Tonic 风格自建 | 窗口态注入 + Playwright 连 Tauri WebView / `tauri-driver` | `testid` / `accessibilityIdentifier` | macOS HIG（VoiceOver、Dynamic Type、键盘快捷键） |
| windows | 同 D1（Tauri） | 同上 | 同上（Fluent 语义映射） | 同上 | 同上 | 同上 + DPI 100–200% 截图 | `testid` / `AutomationProperties.AutomationId` | Fluent 2 + WCAG（Narrator、高对比度） |
| linux | 同 D1（Tauri） | 同上 | 同上（GNOME 语义映射） | 同上 | 同上 | 同上 + 主题/深色模式 | `testid` / GTK accessible name | GNOME HIG（键盘导航、主题） |
| android | **D2=A：React Native（已确认）** | `packages/ui-mobile`（共享） | Tonic 语义 → RN 主题（Material 3 映射） | RN 第三方库经适配器 | Tonic 风格自建 | `__UI_FLOW_STATE__` 注入 + Detox/Maestro、`adb` | `testID` / `testTag` | Material 3 可访问性（TalkBack、48dp、字体 200%） |
| ios | 同 D2（React Native · 已确认） | `packages/ui-mobile`（共享） | Tonic 语义 → RN 主题（HIG 映射） | 同上 | 同上 | 同上 + `xcrun simctl` | `testID` / `accessibilityIdentifier` | iOS HIG（VoiceOver、Dynamic Type、44pt、安全区） |

规则：
- 变体 ID `V<n>` 在 feature 内全局唯一，`platform` 字段区分平台；同一代码库服务多平台（如 RN 同时出 android/ios）可以，但**每个声明平台必须有独立的 V<n>、四态截图与审计报告**。
- **D3=B 命名**：`<feature>-<platform>`（如 `orders-web` / `orders-macos` / `orders-android`）；brief frontmatter `platforms` 为单平台；子 feature brief 中互相引用（如 `related: orders-web, orders-android`，写入 §2/§7）。
- 平台专属代码放 `features/<f>/ui/<platform>/`，跨平台共享放 `ui/_shared/`；`_shared/` 不得直接导入任何平台被禁 UI 库。
- Tier 2/3 登记必须带 `platform`；`check-tiers` 按 `platform + tier` 校验目录。
- 若 D1/D2 选择原生栈，`scan-imports` 按 `importPatterns` 扫描 `import` 语句；导入白名单按平台配置。
