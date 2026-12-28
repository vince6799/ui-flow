---
name: api-integrator
description: Wire the human-approved UI variant to real APIs, ONLY after specs/<feature>/gate.json has ui_approved=true (enforced by gate.mjs assert-api-allowed and by CI). Maps OpenAPI operations to DTOs (api-map.json), locks the approved DOM via data-testid (dom-lock.json), writes only features/<feature>/api/** files, adapts response shapes in the api layer without touching layout, reports any UI/API conflict instead of changing the UI, and records the integration in gate.json (api_integrated). Triggers (EN/zh): 接入 API, 联调, 对接后端, integrate API, wire the backend, connect endpoints, bind data. Refuses to run when the gate is not approved.
summary: 审批后接入 API：门禁强校验、OpenAPI→DTO 映射、DOM 锁、冲突上报、gate → api_integrated
order: 6
---

# api-integrator — 审批后接入 API

**前置条件**：`specs/<feature>/gate.json` 的 `ui_approved === true`。否则拒绝执行。

- 输入：已审批变体（`gate.approved_variant`）、接口定义（OpenAPI / 后端 DTO 文档，路径由用户给出）
- 输出：`specs/<feature>/api-map.json`、`dom-lock.json`、`api-integration.json`、`features/<feature>/api/**`、`gate.json → api_integrated`

## 流程

### 0 · 门禁强校验（永远第一步）

```bash
node scripts/gate.mjs assert-api-allowed --feature <feature>
```

失败 → 停止，回复：「门禁阻断：`state=<s>`，需人工审批后才能接入 API」。**不要**修改 gate.json，不要“先把 api 文件写好等审批”。

### 1 · 锁定视图（v2.0：按平台 `view-lock.<platform>.json`）

对已审批变体按平台导出视图锁（键名取 `ui-flow.config.json#platforms.<p>.viewLockKey`：web/electron `testid`；RN `testID`；Compose `testTag`；SwiftUI `accessibilityIdentifier`；WinUI `AutomationId`）→ `specs/<feature>/view-lock.<platform>.json`（web 与 v1 的 `dom-lock.json` 等价）：

```json
{ "schema_version": 1, "variant": "V2", "locked_at": "<ISO>",
  "nodes": [ { "testid": "dt-root", "parent": null }, { "testid": "dt-toolbar", "parent": "dt-root" }, { "testid": "dt-table", "parent": "dt-root" } ] }
```

后续任何改动不得删除/重命名这些 testid，不得改变 `parent` 关系。

### 1.5 · 工作流 ADR（遵循 ADR 开发流程）

若集成涉及新的架构/设计决策（DTO 映射策略、视图锁键名约定、冲突处理方案等），新增 `docs/adr/<feature>-NNNN-<slug>.md`（`status: proposed`，编号前缀 = feature 名）并交人工 `--accept`；`gate integrate` 要求该 feature 全部 ADR 为 `accepted`。

### 2 · OpenAPI → DTO 映射

读取接口定义，写 `specs/<feature>/api-map.json`：

```json
{ "schema_version": 1, "variant": "V2",
  "endpoints": [ { "op": "listItems", "method": "GET", "path": "/v1/items",
    "response_dto": "ItemPage", "ui_state": "success",
    "shape_diff": [ "items[].createdAt: number(epoch) → UI 需要 ISO 字符串，在 api 层转换" ] } ] }
```

- 每个端点标注它驱动哪个 UI 态（success / empty / error）
- Mock 与真实 DTO 的差异 **只在 api 层适配**，不改组件

### 3 · 实现

- 只写 `features/<feature>/api/**`（请求、DTO、错误归一化为 empty/loading/error/success 四态）
- 组件只把 Mock 入口替换为 api 层导出；**不改布局、文案、样式、testid**
- 禁止修改 `packages/ui/**`、`design/tokens.css`、`brief.md`

### 4 · 冲突上报（不擅自改 UI）

接口能力与审批 UI 不可调和时（分页参数与控件不匹配、缺字段导致某态无法渲染、权限模型与交互冲突）：

1. 写 `specs/<feature>/conflicts.md`：`| 冲突 | 涉及接口 | 涉及 DOM 节点(testid) | 建议方案 | 需要人工决定 |`
2. 把冲突摘要填入 `api-integration.json.conflicts[]` → `gate.mjs integrate` 会以 `HAS_CONFLICTS` 拒绝（这是预期的保险）
3. 停止，提示人工执行 `gate.mjs reject --reason "API 冲突: <摘要>" --purge`，然后由 brief-to-variants 重做

### 5 · 验证与落盘

```bash
node scripts/scan-imports.mjs                                           # 仍然无裸导入
node scripts/check-boundaries.mjs --base <main>                         # api/ 变更被放行（ui_approved=true）
node scripts/gate.mjs integrate --feature <feature> --integration specs/<feature>/api-integration.json
```

- 重新扫描各平台视图锁键，全部命中 → `view_verified: { <platform>: true }`；`view_locks: { <platform>: "specs/<feature>/view-lock.<platform>.json" }` 覆盖 `gate.platforms` 每个平台
- `api-integration.json.files` 必须列出所有新增/修改的 `api/` 文件（打回时据此清理）
- `integrate` 成功 → `state=api_integrated`

<STOP>
integrate 成功后停止并汇报：接口数、DOM 锁命中数、变更文件列表。
不要顺手“优化”UI，不要在未审批的状态下重跑，不要修改 gate.json 的历史记录。
</STOP>

按需参考：`references/api-mapping.md` · `references/dom-lock.md` · `references/conflict-protocol.md`
