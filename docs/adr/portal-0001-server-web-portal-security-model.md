---
adr: "portal-0001"
title: "Server Web 门户与防 Agent 自助审批"
status: superseded
date: 2025-01-03
deciders: [vince6799]
related: [M10]
superseded_by: ["adr-0005"]
retrospective: true
---

# ADR-0007：Server Web 门户与防 Agent 自助审批

## 背景与问题

需要给人工提供 review UI 与 approve/reject 的图形界面，同时不能削弱「审批必须由人执行」这一根本约束（Agent 不能自助审批）。

## 约束

- 零新增运行时依赖；
- Web 审批与 CLI 审批必须走同一状态机、写入字段一致；
- 不得暴露到公网，Agent 不得读取 token 或调用审批 API。

## 候选方案

### 方案 A：本机零依赖 HTTP 服务 + 一次性 token + CSRF + 人工确认字段 + 复用的 approve 库（已采纳）

- 说明：`scripts/server.mjs` 默认仅监听 `127.0.0.1`；启动打印一次性 token；API 需 `X-Ui-Flow-Token`、写需 `X-CSRF-Token` 与同源 Origin、审批需 `confirm: "human-reviewed"`；`scripts/lib/approve.mjs` 与 CLI 共用状态机并记录 `source: "web"|"cli"`；同一 feature 写锁串行化。
- 优点：与 CLI 完全等价且字段一致；防绕过层次多；零依赖易审计。
- 缺点：需本地端口与 token 分发；页面功能较基础。

### 方案 B：引入第三方审批平台/公网托管服务（被拒）

- 说明：托管到云端或用现成 workflow 平台做审批。
- 优点：多人协作与权限体系现成。
- 缺点：token/凭据离开本机、引入外部依赖与供应链风险、与离线/内网仓库不兼容。
- 被拒原因：违背本机零依赖与最小暴露面要求，且 Agent 可通过网络自助调用。

## 决策

采用方案 A：本机门户 + 多层防绕过（token / CSRF / 同源 / 人工确认字段 / Agent 名黑名单 / AGENTS 硬规则第 7 条）；写入走 `scripts/lib/approve.mjs`，审批记录新增可选 `source`。

## 后果

### 正面

- 人工可在浏览器完成完整 review→approve/reject；
- 写入字段与 CLI 逐项一致（测试比对）；
- 并发写无重复审批（串行锁 + 409）。

### 负面 / 风险

- `--host 0.0.0.0` 存在局域网暴露风险（已打印警告）；
- token 泄露风险由人工保管与一次性机制缓解；
- 浏览器依赖仍为原生 JS，无自动化前端测试。

## 迁移与兼容

只新增 `source` 可选字段（Schema 向后兼容）；旧 gate.json 无需迁移；`init` 新增 MANaged `web/` 目录。

## 回滚

关闭门户只需停止 `ui-flow serve`；回退审批统一用 CLI（字段仅差 `source`）；删除 `web/` 不影响任何 CLI 流程。

## 勘误（v2.5.1）

`web/styles.css` 的 `.gate { display: flex }` 曾覆盖 UA 的 `[hidden]{display:none}`，导致登录后遮罩不消失（DOM 上已登录但视觉无反应）。已增加全局 `[hidden] { display: none !important; }`，并在 `tests/web-portal-e2e.test.mjs` 增加 `getComputedStyle`/`offsetParent` 可见性断言防回归。

## 勘误（v2.5.2）

`draft` 状态不能 approve（仅 ui_ready 可）也不能 reject（状态机只允许 draft→ready）；门户此前在 draft 态仍显示可用 Reject 按钮（点击会 409）。现已在悬停/面板显示 banner 提示并在 draft 禁用 Reject 按钮，避免误导；D3 状态机语义不变。

## 勘误（v2.5.3）

`ui_approved` / `api_integrated` 状态补「下一步指引」banner（api-integrator → gate integrate 或 Reject 返工 / reintegrate），并展示审批记录与打回记录表；approve 表单在已审批后显示「已审批（variant …）；仅 ui_ready 可再次 approve」，避免审批后页面像无响应。
