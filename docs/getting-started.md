# 接入指南（Getting Started）

本指南面向三类角色：**接入工程师**（把 ui-flow 装进业务仓库）、**Agent 操作者**（日常驱动工作流）、**人工审批者 / 基础设施负责人**。

---

## 1. 接入工程师：装进业务仓库

### 1.1 一键激活（推荐）

ui-flow 是 **UI 开发 workflow**，必须先在**执行 UI 开发的仓库**中初始化它（工具包仓库不是 UI 开发仓库，不需要也不应该在工具包仓库里初始化）。未初始化时 `gate.mjs`、`ui-flow-check.mjs` 会拒绝运行并打印初始化命令。

```bash
# 一次性全局安装（之后在任何 UI 开发仓库直接用 `ui-flow`）
npm install -g github:vince6799/ui-flow

cd /path/to/your-ui-repo                  # 执行 UI 开发的仓库根目录（git 子目录会自动提升到仓库根）
ui-flow init --platforms web,macos         # 安装 + 生成入口 + 指定要支持的平台（不指定默认 web）
ui-flow init --status                      # 查看安装、启用平台、待确认任务与入口状态
ui-flow platforms add android,ios          # 后期新增平台 → 进入待办任务（status=pending，不启用）
ui-flow platforms start android,ios        # 由用户确认什么时候开始：任务 → active，平台启用
ui-flow platforms list                     # 已启用 / 待确认任务 / 可用平台
```

**平台启用流程**：`init --platforms` 直接启用（用户初始化时已确认）；后期新增平台先 `platforms add` 进未完成任务（`ui-flow.config.json#platformTasks`，`status: pending`），**由用户确认**再执行 `platforms start` 才进入 `enabledPlatforms`。Agent 不得自行 `start`（写入 AGENTS.md 硬规则第 6 条）；`remove` 可取消待办任务或移除启用平台（至少保留一个）。
```

全局安装后的命令等价于 `npx github:vince6799/ui-flow <子命令>`，也等于克隆工具包后的 `node <toolkit>/scripts/init.mjs <子命令>`。常用子命令：`init` · `init --status` · `platforms list|add|remove`。

已克隆本工具包时等价于 `node /path/to/ui-flow/scripts/init.mjs --target .`。常用选项：

| 选项 | 作用 |
|------|------|
| `--platforms web,macos,windows,linux,android,ios` | 初始化时指定本仓库支持/启用的平台（默认 `web`）；直接写入 `ui-flow.config.json#enabledPlatforms`；后期新增用 `ui-flow platforms add <p>`（进待办任务）+ 用户 `start` |
| `--agents claude,pi,codex,cursor` | 只生成指定入口（AGENTS.md 作为硬规则索引始终生成） |
| `--copy` | 用整目录副本代替软链接（Windows）；校验按内容比对 |
| `--force` | 覆盖目标仓库拥有的文件（配置、令牌、CODEOWNERS、plugin.json、packages/ui） |
| `--yes` | 非交互环境跳过「已安装，继续？」确认 |
| 子命令 `sync` / `status` / `platforms` | 只重新生成入口 / 只查看状态 / 管理启用平台与待办任务（`platforms list|add|start|remove`） |

重复执行是幂等的：工具包文件始终更新到最新，目标仓库拥有的文件默认保留。

### 1.2 `init` 做了什么

托管文件（始终更新为工具包版本）：`scripts/` · `skills/` · `tests/` · `specs/_schemas/` · `specs/_templates/` · `specs/README.md` · `.github/workflows/ui-gatekeeper.yml` · `docs/ui-flow/`

目标仓库拥有（缺失时创建，`--force` 才覆盖）：`ui-flow.config.json` · `design/tokens.css` · `.github/CODEOWNERS` · `.claude-plugin/plugin.json` · `packages/ui/` · `CLAUDE.md`（内容为 `@AGENTS.md`）

生成的入口：`.claude/skills/<name>`（软链接 → `skills/<name>`，Claude Code）· `.agents/skills/<name>`（同上，Pi）· `.cursor/rules/ui-flow-<name>.mdc`（Cursor）· `AGENTS.md`（Codex 与通用索引）。

安装完成后：

```bash
npm test                              # 跑一遍用例确认环境（tests/ 已随工具包安装）
node scripts/ui-flow-check.mjs       # 静态检查
```

### 1.2 调整 `ui-flow.config.json`

| 字段 | 说明 |
|------|------|
| `uiPackageName` | 业务代码导入的包名，默认 `@ui-flow/ui`；改成你们的别名也可以 |
| `featuresDir` / `specsDir` / `apiDirs` | 目录约定；`features/*/api` 表示功能内 api 目录也受门禁 |
| `apiExempt` | 不受门禁的非功能路径，默认 `api/_*`（下划线前缀 = 基础设施） |
| `bannedImports` | `features/` 禁止裸导入的包 |
| `agentNames` | 审批/打回时的 Agent 名黑名单 |
| `labels` | CI 放行标签名 |

### 1.3 GitHub 设置

1. **Labels**：创建 `design-tokens`、`ui-infra`。
2. **Branch protection（main）**：
   - Required checks：`Gate & static checks`
   - Require review from Code Owners：开启（让 `packages/ui`、`design/tokens.css`、`gate.json` 的变更必须由负责人评审）
   - 禁止 force push（保护 `gate.json` 历史）
3. **CODEOWNERS**：把 `@your-org/ui-infra`、`@your-org/ui-approvers` 换成真实团队。
4. **Workflows 权限**：`ui-gatekeeper.yml` 需要 `pull-requests: write`（预览评论），默认 GITHUB_TOKEN 权限若为 restricted，请在 Settings → Actions → Workflow permissions 中勾选 "Allow GitHub Actions to create and approve pull requests"（只需 read/write 即可）。

### 1.4 Tonic UI v3 适配

- 业务仓库安装 `@tonic-ui/react@^3`，`packages/ui/package.json` 已声明 peer 依赖。
- **所有** Tonic 导入只能出现在 `packages/ui/src/tonic/`；需要暴露新组件时在 `src/tonic/index.ts` re-export。
- 升级 Tonic 版本：改 `src/tonic/provider.tsx`，更新 `TONIC_UI_ADAPTER_VERSION` 与 `tiers.json` 中的 `tonic_version_checked`，详见 `docs/troubleshooting.md#tonic-ui-v3-版本适配`。

---

## 2. Agent 操作者：日常流程

### 2.1 开一个功能

```bash
bash scripts/worktree.sh order-list        # ../<repo>-wt/order-list，分支 feature/order-list
cd ../<repo>-wt/order-list
```

### 2.2 驱动 Skill

| 步骤 | 对 Agent 说 | Agent 会做 | Agent 不会做 |
|------|-------------|-----------|--------------|
| 1 | 「用 brief-griller 处理这个需求：……」 | init gate、写草稿 brief、最多 2 轮选择题 | 写代码、无限追问 |
| 2 | 回复选择题（如 `1B 2A`）或「跳过」 | 更新 brief，`status: ready` | 继续第 3 轮 |
| 3 | 「继续，出变体」 | brief-to-variants：先确保 design-direction.md 通过契约，再出 V1/V2 + 四态截图，`gate → ui_ready` | 审批、写 api/ |
| 4 | 「继续，做门禁前审计并呈审」 | ui-audit-guidelines：以 design-direction 为基线输出 `audit-report.json/.md`（只报告不改 DOM）；ui-gatekeeper 挂证据并**打印** approve/reject 命令 | 代替人工审批、修改业务 DOM |
| 5 | 「继续，接入 API，接口定义在 api/openapi.yaml」 | api-integrator：门禁校验、DOM 锁、映射、`gate → api_integrated` | 改 UI、绕过门禁 |

### 2.3 协议 v2.0 速览（多平台）

- `brief.md` frontmatter 必填 `platforms: [web]`（可选 `web|macos|windows|linux|android|ios`，多平台数组）；所用平台必须已在 `ui-flow.config.json#enabledPlatforms` 启用（否则 `gate.mjs ready` 与 CI 拒绝，提示 `ui-flow platforms add <p>`）。
- 变体目录 `features/<feature>/ui/<platform>/V<n>`，四态截图 `specs/<feature>/previews/<platform>/V<n>-<state>.png`；跨平台共享放 `ui/_shared/`。
- **D3=B 拆 feature**：每个平台独立 feature（`orders-web` / `orders-macos` / `orders-android`），brief 互相引用；各自 `gate.json` 独立审批/打回。
- 集成清单用 `view_locks{<platform>: path}` + `view_verified{<platform>: true}`（取代 `dom_lock_path/dom_verified`），每个声明平台必须齐全。
- 设计令牌唯一来源是 `design/tokens.json`；改令牌后运行 `node scripts/gen-tokens.mjs` 生成 `tokens.css` 与 `design/generated/{swift,compose,winui,rn}`。
- 老仓库升级：`node scripts/migrate-v2.mjs --dry-run` 预览 → `node scripts/migrate-v2.mjs` 执行（更新 brief/gate/variants/路径并追加 history `migrate`）。

### 2.4 输出契约自检（提交前）

```bash
node scripts/skill-output-check.mjs design-direction --feature <f>   # 调子文档契约
node scripts/skill-output-check.mjs audit-report --feature <f>       # 审计报告契约（checks 覆盖 forbidden:n）
node scripts/gate.mjs ready --feature <f> --variants specs/<f>/variants.json   # 前置：brief + design-direction
node scripts/gate.mjs approve --feature <f> --by <姓名> --variant V<n>         # 前置：audit 0 blocker，或人工 --waive-audit "<原因≥8字>"
```

> 审计有 blocker 时 `approve` 被拒绝；建议人工 `reject` 交回 brief-to-variants。确需带阻塞项合并的，由**人工**加 `--waive-audit "<原因≥8字>"`，写入 `approvals[].audit_waiver`。

### 2.4.0 工作流 ADR（功能开发遵循 ADR）

- 每个功能在 `docs/adr/<feature>-NNNN-<slug>.md` 记录架构/设计决策（编号前缀 = 具体 feature 名；`init` 已装 `docs/adr/` 脚手架）。
- `brief-griller` 起草 `status: proposed`（Agent 只能 proposed）→ `ui-gatekeeper` 呈审 → **人工**审阅后执行 `node scripts/check-adr.mjs --accept <feature>-0001 --by <姓名>`（TTY 确认）→ `gate approve` 才会通过。
- `gate ready` 要求存在该 feature ADR；`gate approve`/`integrate` 要求全部 `accepted`；`ui-flow-check` 的 `adr` 步骤按 gate.state 复查。

### 2.4.1 Web 审批（`ui-flow serve`，与 CLI 等价）

```bash
ui-flow serve                      # 打印 http://127.0.0.1:4173 与一次性会话 token
```

1. 浏览器打开打印的地址，在页面输入终端打印的 **会话 token**（仅本次进程有效，**不要提供给 Agent**）。
2. 左侧选择 feature：查看 `brief.md`、`design-direction.md`、变体四态截图（点击放大）、`audit-report`（blocker / items / checks）与 `checklist.md`。
3. 页面底部的「人工审批」面板：
   - **Approve**：填姓名 → 选变体 →（有 blocker 时必须填 ≥8 字豁免原因）→ 勾选「我已人工审阅」→ 提交；
   - **Reject**：填姓名 → 原因（≥8 字）→ 可选 `--purge` → 勾选「我已人工审阅」→ 提交。
4. 提交后 `gate.json` 即时更新（记录 `source: "web"`），列表徽标刷新；与堆栈 CLI 命令走同一状态机，字段逐项一致。

安全边界：默认仅监听 `127.0.0.1`；所有 API 需一次性 token + CSRF token；写请求必须带 `confirm: "human-reviewed"`；Agent 不得读取 token 或调用审批 API（AGENTS.md 硬规则第 7 条）。详见 `docs/ui-flow/server.md`。

### 2.5 提交与合并

```bash
npm run check                                             # 本地静态检查
node scripts/check-boundaries.mjs --base main             # 模拟 CI 的 PR 门禁
git push -u origin feature/order-list                     # 开 PR
```

PR 上 CI 会：跑全部检查 → 挂载 `specs/*/previews/*.png` 为 artifact 并评论索引 → 拦截任何违规。

### 2.6 多 Agent 并行

每个功能一个 worktree，Agent 只写 `specs/<f>/**` 与 `features/<f>/**`，因此：
- Claude Code / Codex / Cursor 可以同时跑不同功能，`gate.json` 天然按功能隔离，不会串写。
- 需要新组件时 Agent 会写 `specs/<f>/needs-components.md` 并停下，由基础设施负责人在 `packages/ui` 独立 PR 中处理。

---

## 3. 人工审批者 / 基础设施负责人

### 3.1 审批（approve）

```bash
node scripts/gate.mjs status --feature order-list          # 确认 state=ui_ready
# 打开 specs/order-list/previews/*.png 与 checklist.md
node scripts/gate.mjs approve --feature order-list --by 张三 --variant V2 --checklist specs/order-list/checklist.md
# 终端会要求输入 yes 确认
```

### 3.2 打回（reject）

```bash
node scripts/gate.mjs reject --feature order-list --by 张三 --reason "错误态缺少重试入口" [--purge]
```

- `--purge`：删除上次 API 集成登记的 `api/` 文件（审批后/接入后打回时务必加）。
- 打回后 Agent 需从 **新的 V<n>** 重做变体。

### 3.3 组件降级审批（Tier 2/3）

当 `specs/<f>/needs-components.md` 出现时：

1. 确认 Tonic UI v3 确实不提供（查 `tonic_version_checked`）。
2. 在独立 PR 中实现组件到 `packages/ui/src/antd/<name>/` 或 `src/custom/<name>/`。
3. 在 `packages/ui/tiers.json` 登记：`tier`、`path`、`reason`（≥10 字）、`tonic_version_checked`、`approved_by: "human:<姓名>"`、`approved_at`、`replacement_plan`。
4. `node scripts/check-tiers.mjs` 通过；PR 带 `ui-infra` 标签；CODEOWNERS 评审。
5. 在 `src/antd/index.ts` / `src/custom/index.ts` 导出，业务侧即可从 `@ui-flow/ui` 使用。

---

## 4. 各 Agent 如何加载同一套 Skill

| Agent | 读取位置 | 生成方式 |
|-------|----------|----------|
| Claude Code | `.claude/skills/<name>/SKILL.md`（符号链接到 `skills/`） | `node scripts/sync-agents.mjs` |
| pi / 其它支持 `.agents/skills` 的 Agent | `.agents/skills/<name>/SKILL.md` | 同上 |
| Cursor | `.cursor/rules/ui-flow-<name>.mdc` | 同上 |
| Codex | `AGENTS.md`（技能索引 + 硬规则） | 同上 |
| Claude Code 插件市场 | `.claude-plugin/plugin.json` | 直接安装 |

CI 会执行 `node scripts/sync-agents.mjs --check`，任何 `SKILL.md` 改动后忘记同步都会失败。Windows 下用 `--copy` 生成文件副本代替符号链接。

---

## 5. 自定义

- **改协议**：先改 `specs/README.md` 与 `specs/_schemas/*.json`，再改 `scripts/`，最后更新 Skill 文本；按 `docs/CHANGELOG.md` 的兼容规则升版本。
- **加规则**：在 `scripts/check-boundaries.mjs` 增加 `R<n>` 并同步到 `specs/README.md §4` 与 `README.md`。
- **换 UI 库**：只改 `packages/ui/src/tonic/`（Tier 1 收口）与 `ui-flow.config.json#bannedImports`。
