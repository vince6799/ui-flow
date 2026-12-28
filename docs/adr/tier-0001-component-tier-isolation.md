---
adr: "tier-0001"
title: "组件三级隔离（Tonic → AntD 适配器 → Tonic 风格自建）"
status: accepted
date: 2025-01-03
deciders: [vince6799]
related: [M3, M7]
retrospective: true
---

# ADR-0002：组件三级隔离（Tonic → AntD 适配器 → Tonic 风格自建）

## 背景与问题

业务 UI 需要统一的视觉语义（Tonic UI v3），但少数能力（虚拟滚动表格等）Tonic 暂不提供；若允许 `features/` 直接导入 AntD/其他库，会造成全局样式污染与升级失控。

## 约束

- 业务代码（`features/**`）只能从 `@ui-flow/ui*` 导入；
- 降级必须登记并经人工批准（`human:<name>`），理由可审计；
- 只能零依赖静态扫描（Node）。

## 候选方案

### 方案 A：三级分层 + 适配器隔离 + 静态扫描（已采纳）

- 说明：Tier 1 `tonic/`（设计系统原生封装）、Tier 2 `antd/` 或 `adapters/`（`prefixCls`/`StyleProvider` 或 Tauri/RN 适配器隔离）、Tier 3 `custom/`（Tonic 风格自建）；`tiers.json` 登记；`scan-imports.mjs` 与 `check-tiers.mjs` 强制。
- 优点：升级 Tonic 只改 `tonic/`；全局样式不污染；降级透明可审计。
- 缺点：新增组件成本略高。

### 方案 B：允许业务直接使用 AntD 并约定规范（被拒）

- 说明：仅靠 code review 约束导入与样式。
- 优点：开发快。
- 缺点：类名 `.ant-*` 全局冲突、Tonic 升级无法统一、降级点散落不可查。
- 被拒原因：无法自动拦截与审计，且已发生样式污染风险。

## 决策

采用方案 A；v2.0 扩展为每平台一个 UI 包（`packages/ui` web、`packages/ui-desktop` Tauri、`packages/ui-mobile` RN），各包 `tiers.json` 必填 `platform`，`scan-imports` 增加跨平台导入与原生语言扫描。

## 后果

### 正面

- Tonic API 变更收口在 `tonic/` 单一文件；
- 降级记录带 reason/批准人/replacement_plan，可回溯；
- 组件层级语义（Tier）写入 `design-direction.md` 契约联动校验。

### 负面 / 风险

- Tier 2/3 组件数量可能增长（用 `check-tiers` 与 `replacement_plan` 控制）；
- 多平台包增加安装体积。

## 迁移与兼容

从 v1 单包到 v2.0 三包：`init` OWNED 自动补装新包；旧条目补 `platform: web`；无破坏性 API 变更。

## 回滚

可回退为单包：保留 `packages/ui` 即可；`scan-imports`/`check-tiers` 的多包规则由 `ui-flow.config.json#platforms` 驱动，可通过配置收敛。
