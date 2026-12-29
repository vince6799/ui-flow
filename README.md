# ui-flow — Agent UI 工作流基础设施

把「需求 → UI 变体 → 人工门禁 → API 接入」做成 **可复用、可测试、可多人并发** 的 Agent 工作流包。本仓库只包含基础设施：Skill、门禁状态机、组件隔离底座、CI 护栏；不含任何业务页面。

```
需求 ──▶ brief-griller ──▶ brief.md ──▶ brief-to-variants ──▶ V1/V2/V3 + 四态截图
                                   (draft)                         │
                                                                   ▼
api-integrator ◀── api_integrated ◀── ui_approved ◀──── ui-gatekeeper（人工 approve / reject）
   (DOM 锁 · 冲突上报)                 (ui_approved=true 才允许写 api/)
```

## v3.0 Code Agent Platform（Web + CLI；M13–M15 已交付）

自 v3.0.0 起，本仓库同时是本地运行的 **Code Agent Platform**：旧的 UI 开发工作流成为其中一个 `ui-flow pack`（下文旧用法全部保留，零改动兼容）。

| 模块 | 说明 |
|------|------|
| `backend/` | Python 3.12 + FastAPI + SQLite 内核：LLM profile/本机密钥、项目（local_dir=git 根）、Sub-Agent 沙箱/GitOps/调度、full-dev S0–S10（需求→调研→Grill→ADR 人工 Approve→Spec 自动 Review↔修复→人工归类/失效传播→人工 Approve→Coding Plan→TDD Build→Code Review↔修复→开发报告→人工验收） |
| `frontend/` | React 18 + Vite 5 控制台（Projects / 需求工作台流程图+节点侧边栏 / Task 看板 / 运行日志 SSE / ui-flow Pack 审阅台 / Settings） |
| `code-agent` | CLI 与 Web 能力对等（`scripts/code-agent.mjs` 转发 `backend/app/cli.py`）；旧 `ui-flow` 子命令保留 |
| `ui-flow pack` | 既有 `skills/` `scripts/` `specs/` `packages/ui*` `design/` `web/` 审阅台 |

```bash
# 平台快速开始
python3 -m pip install -r backend/requirements-dev.txt
cd frontend && npm ci && npm run build && cd ..
PYTHONPATH=backend python3 -m app.cli serve --port 8000    # 终端打印一次性 token；浏览器打开 http://127.0.0.1:8000

# 平台测试（Node 单元 + 平台 E2E + 后端 pytest）
npm run check && npm test && npm run test:backend
```

详见 **`docs/platform.md`**（架构/流程/Web/CLI/安全）、**`docs/migration-v3.md`**（从 2.x 迁移与回滚）、**`docs/reviews/2026-12-29-m15-release-review.md`**（v3.0.0 验收与参考 spec 对照）。以下为 `ui-flow pack` 的原有文档，保持不变。

## 5 分钟上手

> **这是一个 UI 开发 workflow：必须先在使用 UI 开发的仓库（业务仓库）里执行 `init` 初始化它。**
> 初始化前 `gate.mjs` 与 `ui-flow-check.mjs` 会拒绝运行并提示初始化命令；工具包仓库只用于开发工作流本身，不能代替 UI 开发仓库。

```bash
# 全局安装一次（一次性，之后在任何 UI 开发仓库直接用 ui-flow）
npm install -g github:vince6799/ui-flow

# 方式 A：在执行 UI 开发的仓库目录初始化并指定要支持的平台
cd /path/to/your-ui-repo
ui-flow init --platforms web,macos                # 指定平台；不指定默认 web；也可用 npx github:vince6799/ui-flow init …
ui-flow init --status                             # 查看安装、入口、启用平台与待确认任务
ui-flow platforms add android,ios                 # 后期新增平台 → 加入待办任务（pending，不立即启用）
ui-flow platforms start android,ios               # 由用户确认开始：任务 → active，平台才进入 enabledPlatforms
ui-flow platforms list                            # 已启用 / 待确认任务 / 可用平台
ui-flow serve [--port 4173]                       # 启动 Server Web 门户：浏览 + review UI + 人工 approve/reject

# 方式 B：在本工具包仓库内开发（只允许开发工作流本身，见下）
npm test                                   # Node 单元 + 平台 E2E：状态机 · lint · 扫描器 · CLI · init · worktree 并发 · 跨 Agent 一致性
npm run check                              # brief · gate · 裸导入 · 降级登记 · 仓库范围
bash scripts/worktree.sh my-feature        # 为功能开独立 worktree（多 Agent 并行）
node scripts/gate.mjs init --feature my-feature
# → 让 Agent 运行 brief-griller → design-director → brief-to-variants → ui-audit-guidelines → ui-gatekeeper（人工审批）→ api-integrator
```

**方式 B 的仓库边界**：本仓库带 `.uiflow-toolkit` 标记，只允许放工作流相关内容（`skills/` `scripts/` `specs/_schemas` `specs/_templates` `packages/ui/` `design/` `docs/` `tests/`）。禁止提交业务 `features/`、`api/`、`specs/<feature>/`（brief / gate.json / previews）——由 `scripts/check-scope.mjs`（`ui-flow-check` 的 `scope` 步骤）与 CI 强制拦截；业务功能请用方式 A 在业务仓库中开发。

`init` 做的事：复制工具包文件（`scripts/` `skills/` `specs/_schemas` `specs/_templates` `tests/` `docs/ui-flow/` CI 工作流为**托管文件**，始终更新；`ui-flow.config.json` `design/tokens.css` `CODEOWNERS` `plugin.json` `packages/ui` `CLAUDE.md` 为**目标仓库拥有**，只在缺失时创建，`--force` 才覆盖）→ 生成入口 → 校验入口与源一致且无分叉副本。

## 仓库结构

| 目录 | 内容 | 里程碑 |
|------|------|--------|
| `specs/README.md` | **协议权威定义**：brief.md、gate.json 状态机、三级降级、边界规则、worktree 规范 | M1 |
| `specs/_schemas/` | JSON Schema（gate / component-tier / brief-frontmatter） | M1 |
| `specs/_templates/` | brief / gate / variants / checklist / api-integration 模板 | M1 |
| `skills/*/SKILL.md` | 四个 Skill 的**唯一真源** + `references/` 按需读取 | M2 |
| `scripts/` | `init.mjs` 一键激活 · `gate.mjs` 状态机 CLI · `brief-lint.mjs` · `scan-imports.mjs` · `check-tiers.mjs` · `check-boundaries.mjs` · `ui-flow-check.mjs` · `worktree.sh` · `sync-agents.mjs` | M1–M4 |
| `packages/ui/` | `@ui-flow/ui` 隔离底座：`tonic/`（Tier 1）· `antd/`（Tier 2 适配器）· `custom/`（Tier 3）· `tiers.json` 降级登记 | M3 |
| `packages/ui-desktop/` · `packages/ui-mobile/` | 桌面（D1=B Tauri：`tonic/` 原语 · `adapters/tauri-adapter/`）与移动（D2=A RN：`tonic/` 原语）隔离底座（v2.0 M7） | M7 |
| `design/tokens.json` | 设计令牌唯一来源；`tokens.css` 与 `design/generated/{swift,compose,winui,rn}` 为生成物（CI `tokens` 步骤校验） | M3 |
| `.github/workflows/ui-gatekeeper.yml` | CI：静态检查 + PR 边界门禁 + 预览挂载 | M4 |
| `.github/CODEOWNERS` | 基础设施与 gate.json 的评审归属 | M3 |
| `.claude/skills/` `.agents/skills/` `.cursor/rules/` `AGENTS.md` | 由 `sync-agents.mjs` 生成的跨 Agent 加载产物 | M4 |
| `tests/` | `node --test`，零依赖 | M4 |
| `docs/` · `web/` | 接入指南 · 故障排查 · CHANGELOG · ADR（`docs/adr/`，M11）· Server Web 门户单页（`ui-flow serve`，M10）· 平台文档（`platform.md`/`migration-v3.md`） | M5 / M15 |
| `backend/` | Code Agent Platform 内核（FastAPI + SQLite + full-dev + TDD Build/Code Review/Report） | M13–M15 |
| `frontend/` | 平台 Web 控制台（React + Vite，六页面）；构建产物 `frontend/dist` 由 FastAPI 托管 | M15 |
| `scripts/code-agent.mjs` | `code-agent` CLI 包装（转发 Python 内核） | M15 |

## 四个 Skill

| 顺序 | Skill | 做什么 | 终止条件 |
|------|-------|--------|----------|
| 1 | `brief-griller` | 草稿先写完整 brief，未知项标 `ASSUMPTION`；最多 2 轮选择题（带 default）；超轮自动降级 | brief `status: ready` 且 lint 通过 → `<STOP>` |
| 2 | `design-director` | 定调子：反 AI 模板腔，企业控制台密度/层次，Tonic UI v3 语义对齐；输出 `design-direction.md` | 契约校验通过 → `<STOP>` |
| 3 | `brief-to-variants` | 只读 brief，产出 2–3 个实质差异的变体，每个覆盖 empty/loading/error/success 四态并截图；`gate → ui_ready` | 输出对照表 → `<STOP>`，不审批、不写 api/ |
| 4 | `ui-audit-guidelines` | 门禁前交互与可访问性审计（对齐/等宽数字/三态/文案/对比度/键盘），只出报告与阻塞项 | 报告生成 → `<STOP>`，不改 DOM |
| 5 | `ui-gatekeeper` | 生成 checklist、挂载截图与审计证据、核验禁区；**打印** approve/reject 命令交人工执行；确认落盘 | 呈审后 → `<STOP>`，永不代替人工 |
| 6 | `api-integrator` | 先 `assert-api-allowed`；DOM 锁、OpenAPI→DTO 映射、只写 `api/`；冲突上报而不改 UI；`gate → api_integrated` | integrate 成功 → `<STOP>` |

## 门禁一览（CI 强制）

| 规则 | 拦截什么 | 放行方式 |
|------|----------|----------|
| R1 | 业务 PR（`features/**`）夹带 `packages/ui/**` 或 `design/tokens.css` | 拆 PR，或 `ui-infra` 标签 |
| R2 | `ui_approved !== true` 时新增/修改 `api/**` | 人工 `gate.mjs approve` |
| R3 | 修改 `design/tokens.css` | `design-tokens` 标签 |
| R4 | `features/**` 裸导入 `antd` / `@ant-design/*` / `@tonic-ui/*` | 无，只能 `@ui-flow/ui` |
| R5 | `packages/ui/src/antd\|custom` 有未登记组件 | `tiers.json` 登记 + `human:` 批准 |
| R6 | gate.json 审批由 Agent 签署 / history 不连续 | 无，手改无效 |
| R7 | Agent 入口与 `skills/` 不一致，或仓库内存在 `skills/` 之外的 `SKILL.md` 副本（分叉） | `node scripts/sync-agents.mjs` 重新生成；删除副本 |
| R9 | brief 或 gate 使用了未在 `enabledPlatforms` 中启用的平台 | `platforms add` 进待办任务 → **用户确认**后 `platforms start <platform>` 才启用；未启用平台不可用于功能 |
| R8 | `design-direction.md` / `audit-report.json` 未通过契约；`ui_ready+` 缺 design-direction、`ui_approved+` 缺 audit-report；有 blocker 批准却无 `audit_waiver` | 运行 `design-director` / `ui-audit-guidelines` 重新产出；blocker 由人工处理或 `--waive-audit "<原因≥8字>"` |

## 常用命令

```bash
npx github:vince6799/ui-flow init [--target <dir>] [--agents claude,pi,codex,cursor] [--copy] [--force]   # 一键激活 / 更新
npx github:vince6799/ui-flow init --status                                                                   # 安装与入口状态
node scripts/gate.mjs <init|validate|status|ready|approve|reject|integrate|reintegrate|assert-api-allowed>
node scripts/brief-lint.mjs specs/<f>/brief.md [--all]
node scripts/scan-imports.mjs
node scripts/check-tiers.mjs
node scripts/check-boundaries.mjs --base main [--label design-tokens]
node scripts/check-scope.mjs                     # 工具包仓库范围检查（业务仓库自动跳过）
node scripts/skill-output-check.mjs design-direction --feature <f>   # design-direction 契约
node scripts/skill-output-check.mjs audit-report --feature <f>       # audit-report 契约（联动 forbidden:n）
node scripts/check-adr.mjs                                          # ADR 校验（+ --sync-index / --changed）
ui-flow serve [--port 4173]                                          # Server Web 门户（review UI + approve/reject；默认 127.0.0.1）
node scripts/gen-tokens.mjs [--check]                               # design/tokens.json → tokens.css + 各平台产物
node scripts/migrate-v2.mjs [--dry-run]                              # v1 → v2 迁移（platforms / ui/<platform> / view_locks）
node scripts/capture-previews.mjs --feature <f> --print|--check|--run   # 四态截图计划 / 产物校验 / 真实执行（--run；缺工具链可 --allow-missing）
node scripts/verify-platforms.mjs [--run-build] [--json]              # 平台验证：静态 + tsc --noEmit（若可用）+ 工具链矩阵 + 可选 verifyCommand
npm run platforms -- list | add <p1,p2> | remove <p1,p2>             # 管理本仓库启用平台（ui-flow.config.json#enabledPlatforms）
node scripts/ui-flow-check.mjs [--base main] [--skip gate,...]
node scripts/sync-agents.mjs [--check|--copy]
npm test
```

## ADR（整个开发过程遵循)

架构性变更（协议/Schema、状态机、门禁与边界规则、Tier 规则、平台栈、令牌、Skill 契约、CI 架构、门户安全模型）**必须先写 ADR**：`docs/adr/<feature>-<NNNN>-<slug>.md`（**编号带 feature 前缀防冲突**，如 `gate-0001`；模板 `_template.md`，索引 `README.md`），状态 `Proposed → 人工评审 Accepted → 实现`；被替代的 ADR 用 `supersedes`/`superseded_by` 双向引用；Agent 只能起草 Proposed，不得自评 Accepted。

```bash
node scripts/check-adr.mjs                    # 校验全部 ADR、索引、替代链与 feature 门禁
node scripts/check-adr.mjs --accept <feature>-0001 --by <姓名>   # 人工把 proposed ADR 置为 accepted（TTY 确认）
node scripts/check-adr.mjs --sync-index       # 同步 docs/adr/README.md 索引
node scripts/check-adr.mjs --changed <file> [--label adr-not-needed]   # 受保护路径变更需附 ADR 或 adr-not-needed 标签
```

**工作流开发过程同样遵循 ADR**：业务功能在 `docs/adr/<feature>-NNNN-<slug>.md` 记录架构/设计决策（编号前缀 = feature 名）；`brief-griller` 起草 `proposed` → 人工 `ui-gatekeeper` 阶段 `check-adr --accept <id> --by <姓名>` 置 `accepted`；`gate ready` 要求存在该 feature ADR，`approve`/`integrate` 要求全部 accepted；`init` 会为业务仓库安装 `docs/adr/` 脚手架（模板 + README）。

详见 `docs/adr/README.md`（SOP、何时必须写 ADR 速查表、状态流转图）。历史决策回填：`gate-0001`、`tier-0001`、`init-0001`、`platform-0001`、`tokens-0001`、`contracts-0001`、`portal-0001`、`toolkit-0001`；`adr-0001` 记录编号前缀规范。

## 文档

- 接入指南：`docs/getting-started.md`
- 故障排查（含 Tonic UI v3 版本适配、降级审批 SOP）：`docs/troubleshooting.md`
- 变更日志与兼容规则：`docs/CHANGELOG.md`
- 协议规范：`specs/README.md`

## 设计原则

1. **Skill 短小**：规则放 `SKILL.md`，细节放 `references/`，按需读取，节省 Token。
2. **契约不依赖实现**：Skill 只引用 `specs/README.md` 的字段名；Tonic UI 版本差异收口在 `packages/ui/src/tonic/`。
3. **机器兜底人工**：Agent 被告知「停止」还不够，`gate.json` 写保护、TTY 确认、Agent 名黑名单、CI 重放 history 四层兜底。
4. **并发无共享写**：每个功能独立 `specs/<f>/` + worktree；`tokens.css` 与 `packages/ui` 只能走独立 PR。
