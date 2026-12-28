# ui-flow 协议规范 v1.0

本文件是 `brief.md`、`gate.json`、组件三级降级登记的**唯一权威定义**。机器校验由 `scripts/` 实现，Skill 只依赖本协议，不依赖底层实现。

目录约定（在接入的业务仓库根目录下）：

```
specs/<feature>/            brief.md · gate.json · design-direction.md · audit-report.json · checklist.md · variants.json
specs/<feature>/previews/<platform>/V<n>-{empty,loading,error,success}.png
features/<feature>/ui/<platform>/V<n>   变体代码（仅 Mock，禁止 api/）；平台：web|macos|windows|linux|android|ios
features/<feature>/ui/_shared/          跨平台共享代码（不是变体，不出截图/审计）
features/<feature>/api/                 仅在 ui_approved === true 后允许出现
packages/ui/                隔离底座（Tier 1 tonic/ · Tier 2 antd/ · Tier 3 custom/ · tiers.json）
design/tokens.json          设计令牌唯一来源（生成 tokens.css 与各平台产物），受保护
api/                        后端接口，受门禁保护

> 协议版本：**v2.0**（gate 的 `schema_version: 2`；brief frontmatter 新增 `platforms`）。v1 → v2 迁移：`node scripts/migrate-v2.mjs`。
```

---

## 1. `brief.md` 规范

### 1.1 Frontmatter（机读）

| 字段 | 取值 | 说明 |
|------|------|------|
| `brief_version` | `1` | 协议版本 |
| `feature` | kebab-case slug | 必须等于目录名；D3=B 按平台拆 feature 时命名 `<feature>-<platform>` |
| `platforms` | 数组：`web` `macos` `windows` `linux` `android` `ios` 的非空子集 | **必填**，数组语法 `platforms: [web]`；D3=B 时通常单平台；`gate.json` 的 `platforms[]` 来自这里 |
| `status` | `draft` / `grilling` / `ready` | 只有 `ready` 才能进入变体阶段 |
| `grill_rounds` | `0`–`2` | 已消耗的拷问轮数，**硬上限 2** |
| `created` / `updated` | `YYYY-MM-DD` | 便于 Diff 审阅 |

### 1.2 必填章节（顺序固定，便于 Diff）

1. `## 1. Problem`
2. `## 2. Users & Scenarios`
3. `## 3. Scope`（含 `### In scope` 与 `### Out of scope`）
4. `## 4. Acceptance Criteria`（`- [ ] ACn: ...`，至少 1 条）
5. `## 5. Decisions`（表：`ID | Question | Decision | Source | Confidence`）
6. `## 6. Assumptions`
7. `## 7. Component Hints`（可为空列表，但章节必须存在）

### 1.3 `ASSUMPTION` 标记规范

```
- ASSUMPTION A1: <假设内容> — default: <将按此默认实现> — confidence: high|medium|low
```

- 正则：`^-\s+ASSUMPTION\s+(A\d+):\s+(.+?)\s+—\s+default:\s+(.+?)\s+—\s+confidence:\s+(high|medium|low)\s*$`
- 每条 ASSUMPTION **必须**被 Decisions 表某行的 `Source` 引用（`A1`…），否则视为孤儿假设 → lint 失败。
- Decisions 表的 `Source` 只允许 `user`（用户在拷问中明确回答）或 `A<n>`。
- 章节 1–4 与 Decisions 的 Decision 列禁止出现 `TBD` / `TODO` / `???` / 连续 `?`。

### 1.4 为什么这样设计

- 草稿先行：第一版 brief 允许大量 ASSUMPTION，保证「 always have a diffable artifact」。
- 超轮降级：第 2 轮后仍未回答的问题一律写成 ASSUMPTION，`brief-griller` 不得继续追问。
- 可 Diff：章节顺序固定 + 表格 + 固定标记，审阅者用 `git diff` 即可看到决策变化。

---

## 2. `gate.json` 状态机

### 2.1 状态

| 状态 | 含义 | `ui_approved` |
|------|------|---------------|
| `draft` | brief 存在，变体未就绪或已被打回 | `false` |
| `ui_ready` | 变体 + 四态截图 + checklist 就绪，等待人工 | `false` |
| `ui_approved` | 人工已审批某个变体，API 阶段解锁（D3=B：每个 platform feature 独立审批，不做 per-platform 审批） | `true` |
| `api_integrated` | API 已接入且 DOM 锁校验通过 | `true` |

**不变量**：`ui_approved === true` ⇔ `state ∈ {ui_approved, api_integrated}`。

### 2.2 合法跃迁

| 当前状态 | 事件 | 目标状态 | 前置条件（由 `scripts/lib/state-machine.mjs` 强制） |
|----------|------|----------|------|
| `draft` | `ready` | `ui_ready` | `variants ≥ 1`，每个变体四态截图文件存在，`brief.md` lint 通过 |
| `ui_ready` | `approve` | `ui_approved` | 人工记录（`role=human`，`by` 非 Agent 名），`variant_id` 存在 |
| `ui_ready` | `reject` | `draft` | 人工记录 + `reason ≥ 8 字` |
| `ui_approved` | `integrate` | `api_integrated` | 每个声明平台 `view_verified[p]=true` 且 `view_locks[p]` 存在，`conflicts=[]`，`files ≥ 1` |
| `ui_approved` | `reject` | `draft` | 同上；同时清空 `api_integration` |
| `api_integrated` | `reject` | `draft` | 同上；**并输出待清理的 `files` 清单**（`--purge` 删除） |
| `api_integrated` | `reintegrate` | `ui_approved` | 人工记录；清空 `api_integration`，保留审批 |
| `ui_approved` | `reintegrate` | `ui_approved` | 人工记录；空操作，仅写历史 |

任何未列出的 (状态, 事件) 组合都是非法跃迁，CLI 以非零退出码拒绝并打印原因。

### 2.2.0 工作流 ADR（所有功能开发遵循 ADR）

- 每个功能在 `docs/adr/<feature>-<NNNN>-<slug>.md` 记录架构/设计决策（编号前缀 = 具体 feature 名；feature 内序号从 0001 连续；格式见模板与 `specs/_templates/adr/`）。
- `ready` 前置：至少 1 篇该 feature 的 ADR（`status: proposed` 即可）；`approve` 与 `integrate` 前置：该 feature 的所有 ADR 必须为 `accepted`（人工 `node scripts/check-adr.mjs --accept <id> --by <姓名>` 设置；非 TTY 需 `UI_FLOW_HUMAN_CONFIRM=yes`；Agent 名拒绝）。Agent 只能起草 `proposed`。
- CI：`ui-flow-check` 的 `adr` 步骤按 `gate.state` 复查（ui_ready 需存在、ui_approved/api_integrated 需全部 accepted）。

### 2.2.1 v2.0 多平台字段与规则

- `platforms[]`：`ready` 时从 `brief.md` frontmatter 同步并写入 `gate.json`；每个声明平台必须有 ≥1 个对应 `variant.platform` 的变体，否则 `PLATFORM_VARIANT_MISSING`；变体的 `platform` 不在声明集合内 → `VARIANT_PLATFORM_UNDECLARED`。
- `variants[].platform` 必填；`path` 必须是 `features/<feature>/ui/<platform>/V<n>`；四态截图在 `specs/<feature>/previews/<platform>/`。
- `approvals[].platform` 由状态机填入被审批变体的平台（Schema 允许旧记录省略）。
- `api_integration.view_locks{<platform>: path}` 与 `view_verified{<platform>: boolean}` 取代 `dom_lock_path` / `dom_verified`；集成时必须覆盖 `platforms[]` 中每个平台且 `view_verified[p] === true`（否则 `VIEW_LOCK_MISSING` / `PLATFORM_VIEW_UNVERIFIED`）。
- `history` 允许 `migrate` 事件（`from === to`，仅标记 v1→v2 迁移）。
- **D3=B 拆分**：每个平台独立 feature（`orders-web` / `orders-macos` / `orders-android`），brief 互相引用（`related: ...` 记入 §2/§7）；`features/<子feature>/api/` 按各自 gate 放行，打回只影响自身。

### 2.3 打回语义

- 所有 `reject` 都把 `ui_approved` 置回 `false`，`approved_variant` 置 `null`，`api_integration` 置 `null`。
- 从 `api_integrated` 打回时，State machine 返回上次集成登记的 `files`，`gate.mjs reject --purge` 删除这些文件，保证 **不残留脏 `api/` 产物**。
- `variants` 保留在历史中（新 `ready` 事件必须使用新的变体 ID，`V<n>` 递增）。

### 2.4 人工审批记录格式

```json
{ "id": "AP-001", "by": "vince_ding", "role": "human", "at": "2025-01-01T10:00:00Z",
  "variant_id": "V2", "checklist_ref": "specs/data-table/checklist.md", "comment": "" }
```

打回记录：

```json
{ "id": "RJ-001", "by": "vince_ding", "role": "human", "at": "...",
  "variant_id": "V1", "reason": "错误态缺少重试入口，且表格列顺序与 brief 不一致", "reset": ["ui_approved", "api_integration"] }
```

### 2.5 防自我审批

1. Skill 层：`ui-gatekeeper` / `api-integrator` 明文禁止执行 `approve`，只能打印命令交给人工。
2. CLI 层：`approve` / `reject` 需要 TTY 二次确认，或人工显式设置 `UI_FLOW_HUMAN_CONFIRM=yes`。
3. 名称层：`by` 命中 Agent 名称黑名单（`ui-flow.config.json#agentNames`）直接拒绝。
4. CI 层：`check-boundaries.mjs` 对任何 `api/` 变更重新校验 gate，`approve` 记录的 `by` 不得命中黑名单。

---

## 3. 组件三级降级记录

登记文件：`packages/ui/tiers.json`（Schema：`specs/_schemas/component-tier.schema.json`）。v2.0：新增 `platform` 字段（`web | macos | windows | linux | android | ios`）；各平台包 `packages/ui-desktop`（D1=Tauri，`@ui-flow/ui-desktop`）与 `packages/ui-mobile`（D2=React Native，`@ui-flow/ui-mobile`）各自 `src/{tonic,adapters,custom}` 三层；令牌来自 `design/tokens.json` 生成的各平台产物。

| Tier | 含义 | 目录 | 登记要求 |
|------|------|------|----------|
| 1 | Tonic UI v3 直接使用 | `packages/ui/src/tonic/` | 可选登记（文档用途） |
| 2 | AntD 经 `ConfigProvider` 前缀隔离适配 | `packages/ui/src/antd/` | **必须登记**：`reason`(≥10 字)、`tonic_version_checked`、`approved_by: human:<name>`、`approved_at` |
| 3 | Tonic 风格自建组件 | `packages/ui/src/custom/` | 同 Tier 2 |

```json
{ "id": "data-table", "name": "DataTable", "tier": 2, "path": "packages/ui/src/antd/data-table/DataTable.tsx",
  "reason": "Tonic UI v3.2 无虚拟滚动表格，万行场景会卡顿", "tonic_version_checked": "3.2.1",
  "approved_by": "human:vince_ding", "approved_at": "2025-01-01", "replacement_plan": "Tonic UI 提供虚拟表格后回迁 Tier 1" }
```

规则：
- `check-tiers.mjs` 扫描 `src/antd/**` 与 `src/custom/**` 中的组件文件，未登记 → 失败；登记了但文件不存在 → 失败（防止陈旧记录）。
- `path` 的目录必须与 `tier` 一致。
- 业务代码（`features/**`）只能从 `@ui-flow/ui` 导入，禁止直接导入 `antd` / `@ant-design/*` / `@tonic-ui/*`。

---

## 4. 目录边界规则（CI 强制）

| 规则 | 触发条件 | 放行方式 |
|------|----------|----------|
| R1 业务/UI 基础设施分离 | 同一批变更同时包含 `features/**` 与 (`packages/ui/**` 或 `design/tokens.css`) | 拆 PR；或 PR 带 `ui-infra` 标签（仅限基础设施负责人） |
| R2 API 门禁 | 变更包含 `api/**` 或 `features/*/api/**` | 对应 `specs/<feature>/gate.json` 满足 `ui_approved === true` |
| R3 令牌保护 | 变更包含 `design/tokens.css` | PR 带 `design-tokens` 标签 |
| R4 裸导入 | `features/**` 导入 `antd` 等被禁包 | 无放行，必须走 `@ui-flow/ui` |
| R5 降级登记 | `packages/ui/src/antd\|custom/**` 有未登记组件 | 在 `tiers.json` 登记并经人工批准 |

---

## 5. Worktree 并发协作规范

- 每个功能一个 worktree：`bash scripts/worktree.sh <feature>` → 分支 `feature/<feature>`，目录 `../<repo>-wt/<feature>`。
- Agent 只允许写：`specs/<feature>/**`、`features/<feature>/**`；需要改 `packages/ui` 时**停下来上报**，不得在功能分支上直接改。
- `gate.json` 是每功能一份，天然无跨 Agent 串写；合并前在各自 worktree 跑 `npm run check`。
- 合并顺序：先合并通过审批的功能，再逐个 rebase 其余分支；`design/tokens.css` 与 `packages/ui/**` 的变更只能走独立 PR。

---

## 6. 版本与兼容

- `brief_version` / `schema_version` / `tiers.schema_version` 任一变更即为**破坏性**，需要升主版本并更新 `docs/CHANGELOG.md`。
- 新增可选字段为向后兼容变更，升次版本。
- Skill 的 `SKILL.md` 只引用本文件定义的字段名，不引用脚本实现细节。
