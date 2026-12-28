# 工作流与 Skills 系统开发 Plan v1.1 + v2.0（多平台仅规划；聚焦基础设施本身）

> v1.0.0 已交付（见 `docs/CHANGELOG.md`）。本版为 **v1.1 增量**：新增审美与审计两个 Skill、多 Agent 入口防分叉、一键 `init`，对应任务与验收标准以【v1.1】标注。
> **v2.0 多平台扩展（M6–M9）仅规划、未实施**：在 web 之上增加 desktop（macOS / Windows / Linux）与 mobile（Android / iOS）UI 流程支持，以【v2.0】标注。设计原则不变：同一套 brief → design-direction → 变体 → 审计 → 人工门禁 → API 接入，同一套门禁状态机与 Tier 1→2→3 隔离规则，只是增加「平台轴」。
> **v2.1 交互门户（M10）仅规划、未实施**：新增 Server Web 页面，提供 ui-flow 的完整交互过程（review UI 与 approve/reject）；以【v2.1】标注。
> 路径约定：Plan 中的 `.skills/` 即仓库单一事实源 `skills/<name>/SKILL.md`；`.claude/skills`、`.agents/skills`、`.cursor/rules`、`AGENTS.md` 均为薄引用（见 §2 M4）。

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

### 【v2.0 仅规划】M6：平台抽象与协议 v2.0（Day 13–14）
- [x] **平台栈决策门（人工，已拍板）**：结论在实施 M6 时写入 `ui-flow.config.json#platforms.<p>.stack`（目标仓库拥有、CODEOWNERS 保护）并记录到首个受影响 brief 的 Decisions（`Source=user`）：
  - **D1 桌面栈 = B. Tauri**（已拍板）：前端同构，桌面端复用 web 技术栈与 `@ui-flow/ui`（Tonic UI v3）；`packages/ui-desktop` 只补桌面原语（窗口/菜单/托盘/快捷键/系统对话框）；需 Rust 工具链；Tier 1 仍以 Tonic 语义收口进 `packages/ui-desktop/src/tonic/`。
  - **D2 移动栈 = A. React Native**（未显式指定，按推荐 default 记录；可改）：复用 TS/DTO/令牌，UI 组件独立 Tier 1（`packages/ui-mobile`）；四态 Mock 用 `__UI_FLOW_STATE__` 注入。
  - **D3 平台粒度 = B. 按平台分阶段解锁（拆 feature 实现）**（已拍板）：每个平台独立 feature（如 `orders-web` / `orders-macos` / `orders-android`），`brief.md` 的 `platforms` 为单平台（或该子 feature 负责的平台集合），platform feature 之间在 brief §2/§7 互相引用需求来源；**状态机语义不变**（单 feature 独立 `ui_approved`，不做 per-platform 审批）；需求级聚合视图用聚合 brief / issue 列出各 platform feature 状态。前置注意：共享 `features/<root>/api/` 时按各子 feature 的 gate 逐个校验（`featureFromApiPath` 规则保持不变，API 客户端放 `features/<子feature>/api/`）。
  - **D4 截图产物 = A. 本地 `capture-previews` 生成并提交 PNG**（未显式指定，按推荐 default 记录；可改）：与 web 现状一致，CI 只做静态校验。
- [x] 协议 v2.0（破坏性，升主版本）：brief frontmatter 新增必填 `platforms`（取值 `web` · `macos` · `windows` · `linux` · `android` · `ios` 的非空子集；**按 D3=B，platform feature 通常只声明 1 个平台**）；`gate.json` 新增 `platforms[]`（来自 brief），`variants[].platform`、`approvals[].platform` 必填（单平台 feature 可省但强烈建议显式）；`api_integration.view_locks{<platform>: path}` 取代 `dom_lock_path`，`dom_verified` → `view_verified`（每平台一项）。
- [x] 目录布局 v2.0：`features/<f>/ui/<platform>/V<n>/`（web 也迁入 `ui/web/`，保持对称）；预览 `specs/<f>/previews/<platform>/V<n>-{empty,loading,error,success}.png`；跨平台共享代码放 `features/<f>/ui/_shared/`（不是变体，不要求出截图/审计）；平台专属 API 客户端放 `features/<f>/api/<platform>/`（仍匹配现有 api 路径门禁）。
- [x] `scripts/migrate-v2.mjs`：迁移 `ui/V<n>` → `ui/web/V<n>`，重写 `variants.json` / `gate.json` 中的路径与新增字段（history 不改写，仅在末尾追加 `migrate` 记录）。
- [x] `design/tokens.json` 单一来源 + 生成器（`scripts/gen-tokens.mjs`）：CSS 变量、SwiftUI `Color` 扩展 / Asset Catalog、Compose `ColorScheme`、WinUI `ResourceDictionary`、RN `Theme`；`tokens.css` 变为生成物。
- [x] `ui-flow.config.json#platforms` 配置模型：每个平台的 `stack`、`uiPackage`、`tierDirs{1,2,3}`、`bannedImports`、`importPatterns`（含 Swift/Kotlin 的 `import` 形式）、`previewAdapter`、`viewLockKey`。

### 【v2.0 仅规划】M7：平台隔离底座（Day 15–17）
- [ ] 按决策栈创建 `packages/ui-<stack>`：Tier 1 目录（Tonic 语义 → 平台主题映射，仅此目录可导入平台设计系统/第三方设计库）、Tier 2 适配器目录、Tier 3 自建模板；导出统一入口 `@ui-flow/ui[-<stack>]`。
- [ ] `tiers.json` 增加 `platform` 字段；`check-tiers.mjs` 按平台配置扫描 Tier 目录，校验 `path` 与 `platform/tier` 一致；未登记拦截规则不变。
- [ ] `scan-imports.mjs` 按平台：web 规则不变；新增跨平台导入拦截（如 web 组件进入 RN、RN 组件进入 web、平台代码直接导入被禁第三方 UI 库）；原生语言按 `importPatterns` 扫描。
- [ ] 桌面壳层 Tier 1 原语（**D1=B：Tauri**）：窗口、菜单、托盘、快捷键、系统对话框、多窗口状态的 Tonic 风格封装（`@ui-flow/ui-desktop/src/tonic/`）；四态 Mock 增加窗口态（最小化/最大化/多 DPI）；Tauri 壳层用 `@tauri-apps/api`（经适配器隔离，业务不得直接导入）。
- [ ] 移动端 Tier 1 原语（若 RN）：导航（栈/Tab）、安全区、触控反馈、Dynamic Type/字体缩放、深色模式；四态 Mock 通过 `__UI_FLOW_STATE__` 注入。
- [ ] CODEOWNERS 扩展到 `packages/ui-*/` 与 `design/tokens.json`；`check-boundaries` R1 把新包与 `tokens.json` 纳入受保护路径。

### 【v2.0 仅规划】M8：Skill 与 CI 多平台化（Day 18–20）
- [ ] `brief-griller`：frontmatter `platforms`；针对平台的拷问题（导航范式、触控 vs 键盘、横竖屏、窗口最小尺寸、离线）走既有「≤2 轮选择题 + default」规则；非 web 平台若栈未决策 → lint 失败并提示先走 M6 决策门。
- [ ] `design-director`：基调词按平台分别给出（桌面：键盘优先、高密度表格、多窗口；移动：单手可达、48dp/44pt 触控、底部导航；Web 不变）；Tonic 语义对齐表按平台引用 `references/platforms/<p>.md`；正文不增长。
- [ ] `brief-to-variants`：每个声明平台 ≥ 1 个变体，四态截图由 `capture-previews.mjs` 的平台适配器生成（**D1=B Tauri**：桌面端 Playwright 连 Tauri WebView，或 `tauri-driver` + WebDriver；**D2=A RN**：Detox/Maestro，android 走 `adb` 模拟器、ios 走 `xcrun simctl`；web 仍 Playwright）；`gate.mjs ready` 校验「每声明平台每变体四态齐全」。
- [ ] `ui-audit-guidelines`：`checks[]` 新增平台专属分类（`touch-target` · `dynamic-type` · `safe-area` · `dpi-scaling` · `screen-reader` · `keyboard-shortcuts` · `window-states`），按平台启停；度量方法与法规基线放 `references/platforms/<p>.md`（macOS HIG / Windows Fluent+WCAG / GNOME HIG / Material 3 / iOS HIG）。
- [ ] `ui-gatekeeper`：checklist 按平台分组；`approve` 命令带 `--platform <p>`；呈审时标明「已审批平台 / 待审批平台」。
- [ ] `api-integrator`：DTO 映射共享，视图锁按平台生成 `view-lock.<platform>.json`（键名：web/electron `testid`、RN `testID`、Compose `testTag`、SwiftUI `accessibilityIdentifier`）；集成后逐平台校验 `view_verified`。
- [ ] CI：静态检查按平台配置运行；预览 artifact 与 PR 评论按平台分组；模拟器截图作为夜间可选 job（D4=B 时必选）；`sync-agents --check` 不变。

### 【v2.0 仅规划】M9：并发、一致性与发布（Day 21–22）
- [ ] 并发压测新增（**按 D3=B 拆 feature 方案**）：同一需求拆为 `orders-web` / `orders-macos` / `orders-android` 三个 platform feature（brief 互相引用）分别在 worktree 中并行；验证各 feature 的 `gate.json` 独立审批/打回互不串写；`orders-web` 审批通过后仅其 `features/orders-web/api/` 放行，`orders-macos` 未审批的 `api/` 仍被阻断；`orders-android` 打回不影响 `orders-web` 的 `ui_approved`。`windows` / `linux` / `ios` 同构用例复用同一夹具参数化。
- [ ] 跨 Agent 一致性：三份 Agent 产出的 `design-direction.md`（含平台基调词）与 `audit-report.json`（含平台分类）通过同一契约校验器并可 3×3 交叉。
- [ ] 令牌一致性测试：`tokens.json` 变更后各平台生成物未更新 → CI 失败（类似 `sync-agents --check`）。
- [ ] 文档：`docs/ui-flow/platforms/<stack>.md` 接入指南（环境、模拟器、截图、签名）；故障排查新增平台章节；`CHANGELOG` 2.0.0 与迁移说明。


### 【v2.1 仅规划】M10：Server Web 页面 —— 交互式工作流门户（Day 23–25）
- [ ] **`scripts/server.mjs`（零新增运行时依赖，只用 Node 内置模块）**：`ui-flow serve [--port 4173] [--root <repo>]`；只监听 `127.0.0.1`（`--host` 显式可选并打印风险提示）；启动时在终端打印一次性会话 token；静态资源 + JSON API 同源提供。
- [ ] **页面（`web/` 单页，无框架依赖）**：
  - 首页：feature 列表（state · platforms · 已审批变体 · 待确认平台任务 `platformTasks` · 是否有 design-direction/audit-report）
  - 功能页：`brief.md` 渲染 · `design-direction.md` 渲染 · 变体对照（V1/V2/V3 并排，四态 empty/loading/error/success 切换与 lightbox）· `audit-report` 摘要（blocker/major/minor 列表 + `checks[]` 逐项结果）· `checklist.md` 逐项展示与证据链接
  - 审批面板：**approve** 表单（`--by` 人工姓名 + 勾选「我已人工审阅」+ 终端 token 校验；有 blocker 时需填写 waiver 原因 ≥8 字）；**reject** 表单（原因 ≥8 字 + `--purge` 选项，展示待清理的 `api/` 文件清单）；操作后实时刷新 `gate.json` 状态与 history
  - 仅做「读 + 审批写」：不提供编辑业务代码、改 tokens、改 brief、跳过门禁的能力
- [ ] **同一状态机**：把 `gate.mjs` 的 approve / reject 逻辑抽到 `scripts/lib/approve.mjs`，CLI 与 server 共用；审批记录新增可选 `source: "cli" | "web"`（`gate.schema.json` 向后兼容）；每次写入前复跑契约校验（design-direction / audit-report / 平台启用 / Agent 名黑名单）；server 内对同一 feature 的 gate 写入加串行锁（文件锁），并发请批排队。
- [ ] **防 Agent 自助审批**：仅 `127.0.0.1` + 一次性 token（`Authorization` 或 `X-Ui-Flow-Token`，TTY 打印、页面输入一次存入 session）+ 交互式确认字段（`confirm: "human-reviewed"` 字样）+ `Origin`/`Referer` 同源校验与 CSRF token；AGENTS.md 硬规则补充「不得读取/复用 token、不得直接调用审批 API」；审批日志含 `by`、`source=web`、`at`；CI 的 `replayHistory` 与 Agent 名黑名单照常复核。
- [ ] **文件写入边界**：server 只允许写 `specs/<feature>/gate.json`（及审批时的人类确认表单生成的 `audit_waiver` 字段），其余一律只读；不写 `features/**`、`packages/ui/**`、`design/**`；不持久化浏览器输入。
- [ ] **测试 `tests/server.test.mjs`（临时仓库 + 随机端口）**：列表/详情 API；无 token 401；缺人工确认字段 403；approve 在有 blocker 且无 waiver 时 400；reject 原因过短 400；`--purge` 删除已登记的 `api/` 文件；并发两个 approve 请求串行化且 gate `history` 无重复；与 CLI approve 的结果字段逐项一致（同一状态机）；启动不引入 `node_modules` 依赖。
- [ ] **文档**：`docs/ui-flow/server.md`（启动、端口、token、局域网共享 `--host` 的风险提示与禁用场景）；README 命令表；getting-started 增加「Web 审批」与「CLI 审批」等价的流程；troubleshooting（token 失效、端口占用、写入被拒、403/400）；CHANGELOG。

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

---

## 5. 实施进度（v1.1 与 v2.0 仅规划；供续作）

已完成（本次）：
- [x] `docs/PLAN.md`（本文件）
- [x] `skills/design-director/SKILL.md` + `references/`（tone-rules、tonic-semantics、template）
- [x] `skills/ui-audit-guidelines/SKILL.md` + `references/`（checklist、measuring、report-format）
- [x] Skill `order` 重排（griller 1 → director 2 → variants 3 → audit 4 → gatekeeper 5 → integrator 6）、`.claude-plugin/plugin.json` 收录、`sync-agents` 重新生成入口

待完成（下一轮，按顺序）：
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

待完成（v2.0 多平台扩展，仅规划；先完成上面的 v1.1 项，再按 M6 → M9 顺序）：
- [x] M6 人工决策门 D1–D4 已拍板：**D1=B Tauri · D2=A React Native（默认）· D3=B 按平台拆 feature 分阶段解锁 · D4=A 本地截图提交（默认）**（实施时写入 `ui-flow.config.json#platforms`）
- [x] M6 协议 v2.0：brief `platforms`、gate `platforms[]` 与 `variant.platform` / `approval.platform`、`view_locks` 取代 `dom_lock_path`
- [x] M6 目录布局 `ui/<platform>/V<n>` + `migrate-v2.mjs`；`design/tokens.json` + `gen-tokens.mjs`
- [ ] M7 `packages/ui-<stack>` 骨架、`tiers.json.platform`、按平台的导入扫描与边界规则
- [ ] M8 六个 Skill 的平台化（正文不增长，平台细节入 `references/platforms/<p>.md`）、`capture-previews.mjs`、按平台 CI
- [ ] M9 多平台并发/一致性测试、平台文档、CHANGELOG 2.0.0
- [ ] M10（v2.1 仅规划）Server Web 页面：`scripts/server.mjs` + `web/` 单页（feature 列表 / brief / 调子 / 四态对照 / 审计 / checklist）+ approve/reject 面板 + 一次性 token 防 Agent 自助审批 + `scripts/lib/approve.mjs` 共用状态机 + `tests/server.test.mjs` + 文档

---

## 6. 【v2.0】平台矩阵（速查；栈为 M6 决策门的推荐 default，最终以 `ui-flow.config.json#platforms` 为准）

| 平台 | 推荐栈 | 包 / 入口 | Tier 1（设计系统原生） | Tier 2（适配器） | Tier 3（自建） | 四态 Mock 与截图 | 视图锁键名 | 审计基线 |
|------|--------|-----------|------------------------|------------------|----------------|------------------|------------|----------|
| web（现状） | React + Tonic UI v3 | `packages/ui` → `@ui-flow/ui` | `src/tonic/` | `src/antd/`（ConfigProvider 前缀隔离） | `src/custom/` | `?state=` + Playwright | `data-testid` | WCAG 2.1 |
| macos | **D1=B：Tauri（已拍板）** | `packages/ui-desktop`（Tauri 壳共享） | Tonic 语义 → 平台主题（窗口/菜单/快捷键原语） | 第三方桌面库经适配器（`@tauri-apps/api` 经适配器隔离） | Tonic 风格自建 | 窗口态注入 + Playwright 连 Tauri WebView / `tauri-driver` | `testid` / `accessibilityIdentifier` | macOS HIG（VoiceOver、Dynamic Type、键盘快捷键） |
| windows | 同 D1（Tauri） | 同上 | 同上（Fluent 语义映射） | 同上 | 同上 | 同上 + DPI 100–200% 截图 | `testid` / `AutomationProperties.AutomationId` | Fluent 2 + WCAG（Narrator、高对比度） |
| linux | 同 D1（Tauri） | 同上 | 同上（GNOME 语义映射） | 同上 | 同上 | 同上 + 主题/深色模式 | `testid` / GTK accessible name | GNOME HIG（键盘导航、主题） |
| android | **D2=A：React Native（默认，可改）** | `packages/ui-mobile`（共享） | Tonic 语义 → RN 主题（Material 3 映射） | RN 第三方库经适配器 | Tonic 风格自建 | `__UI_FLOW_STATE__` 注入 + Detox/Maestro、`adb` | `testID` / `testTag` | Material 3 可访问性（TalkBack、48dp、字体 200%） |
| ios | 同 D2（React Native） | `packages/ui-mobile`（共享） | Tonic 语义 → RN 主题（HIG 映射） | 同上 | 同上 | 同上 + `xcrun simctl` | `testID` / `accessibilityIdentifier` | iOS HIG（VoiceOver、Dynamic Type、44pt、安全区） |

规则：
- 变体 ID `V<n>` 在 feature 内全局唯一，`platform` 字段区分平台；同一代码库服务多平台（如 RN 同时出 android/ios）可以，但**每个声明平台必须有独立的 V<n>、四态截图与审计报告**。
- **D3=B 命名**：`<feature>-<platform>`（如 `orders-web` / `orders-macos` / `orders-android`）；brief frontmatter `platforms` 为单平台；子 feature brief 中互相引用（如 `related: orders-web, orders-android`，写入 §2/§7）。
- 平台专属代码放 `features/<f>/ui/<platform>/`，跨平台共享放 `ui/_shared/`；`_shared/` 不得直接导入任何平台被禁 UI 库。
- Tier 2/3 登记必须带 `platform`；`check-tiers` 按 `platform + tier` 校验目录。
- 若 D1/D2 选择原生栈，`scan-imports` 按 `importPatterns` 扫描 `import` 语句；导入白名单按平台配置。
