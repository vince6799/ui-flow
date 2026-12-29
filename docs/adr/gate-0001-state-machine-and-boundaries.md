---
adr: "gate-0001"
title: "门禁状态机与目录边界规则"
status: accepted
date: 2026-12-28
deciders: [vince6799]
related: [M1, M3, M4, M5]
retrospective: true
---

# ADR-0001：门禁状态机与目录边界规则

## 背景与问题

UI 交付要求人工审批后才能接入 API，且业务代码不得夹带 UI 基础设施/令牌改动；需要可机读、可审计、不可被 Agent 绕过的状态文件与 CI 规则。

## 约束

- 状态文件放 `specs/<feature>/gate.json`，人工审批只能在 `ui_ready` 之后。
- 只能依靠 Node 内置模块（零依赖），CI 与本地使用同一脚本。
- 禁止 Agent 自审：审批须人工执行并留痕。

## 候选方案

### 方案 A：显式四状态机 + history 重放 + 目录边界脚本（已采纳）

- 说明：`draft → ui_ready → ui_approved → api_integrated`，非法跃迁由 `scripts/lib/state-machine.mjs` 拒绝；`check-boundaries.mjs` 校验 R1–R9；`replayHistory` 对手改 `gate.json` 兜底。
- 优点：状态可机读、审计链完整、CI 与 CLI 同源。
- 缺点：需维护跃迁表与 Schema 一致性。

### 方案 B：纯 CI 检查（无状态文件）（被拒）

- 说明：只靠 PR 标签/评审记录判断。
- 优点：实现简单。
- 缺点：无法机读、无法阻止 Agent 直接写 `gate.json`、历史不可追溯。
- 被拒原因：门禁零绕过需要状态机 + 不变量 + history 审计，纯 CI 无法满足。

## 决策

采用方案 A：四状态状态机、Schema 校验（`gate.schema.json`）、不变量（`ui_approved ⇔ state ∈ {ui_approved, api_integrated}`）与目录边界 R1–R9，全部由 CLI 与 CI 共用实现。

## 后果

### 正面

- 100% 拦截未审批的 `api/` 变更与越界改动；
- 人工审批不可被 Agent 签署（TTY 确认 + Agent 名黑名单 + 非 `human` 拒绝）；
- 打回自动重置并清理已登记 `api/` 产物。

### 负面 / 风险

- 协议 Schema 升版需迁移（见 ADR-0004 v2.0）；
- `gate.json` 若被手工破坏只能重走 CLI 流程。

## 迁移与兼容

协议版本 v1 → v2.0 时用 `scripts/migrate-v2.mjs` 迁移（保留 history，追加 `migrate`）；v1 资产一次性迁移。

## 回滚

回滚到旧版本需恢复 v1 Schema 并重写迁移（当前无回滚需求）；状态机逻辑集中在 `scripts/lib/state-machine.mjs`，单文件替换即可回退实现。
