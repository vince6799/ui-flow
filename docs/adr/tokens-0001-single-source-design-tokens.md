---
adr: "tokens-0001"
title: "设计令牌单一来源与跨平台生成器"
status: accepted
date: 2025-01-03
deciders: [vince6799]
related: [M1, M6]
retrospective: true
---

# ADR-0005：设计令牌单一来源与跨平台生成器

## 背景与问题

web 使用 `design/tokens.css`，桌面/移动需要同一套令牌的不同产物；手改各平台令牌会漂移。

## 约束

- `design/tokens.json` 为唯一真源，生成物不手改；
- 生成器零依赖、确定性输出，CI 可校验一致性；
- 令牌变更仍受 CODEOWNERS 与 `design-tokens` 标签保护。

## 候选方案

### 方案 A：tokens.json 单一来源 + Node 生成器 + CI 一致性校验（已采纳）

- 说明：`scripts/gen-tokens.mjs` 生成 `design/tokens.css` 与 `design/generated/{swift,compose,winui,rn}`；`checkTokens` 逐字节比对，`ui-flow-check` 的 `tokens` 步骤执行。
- 优点：跨平台零漂移；改动可审计；生成器无外部依赖。
- 缺点：新增平台需扩展生成器。

### 方案 B：每个平台维护独立令牌文件并人工同步（被拒）

- 说明：`tokens.css`、`Theme.swift`、`Colors.kt` 等各自维护。
- 优点：无需生成器。
- 缺点：必然漂移、审计困难、每平台改动需同步评审。
- 被拒原因：无法保证一致性，CI 无法防漂移。

## 决策

采用方案 A：`design/tokens.json` 入库为真源，`tokens.css` 变为生成物；各平台产物入 `design/generated/<platform>/`；CI 校验。

## 后果

### 正面

- 4+ 平台令牌天然一致；
- 改令牌一次生效全平台；
- 生成器可扩展新平台/新产物。

### 负面 / 风险

- 忘记重新生成会被 `tokens` 检查拦住；
- 原生产物是脚手架，需按平台语法适配。

## 迁移与兼容

从旧 `tokens.css` 迁移：`tokens.json` 录入现有点位，运行 `gen-tokens` 覆盖 `tokens.css`；组件仍引用 `--uiflow-*` 变量，无调用方破坏性变更。

## 回滚

回滚：可改回手写 `tokens.css`（但需同时移除 `tokens` 检查步骤或改回真源声明）；`design/generated` 可整体删除；建议以新 ADR 记录。
