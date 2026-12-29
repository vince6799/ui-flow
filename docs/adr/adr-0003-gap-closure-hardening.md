---
adr: "adr-0003"
title: "补齐工作流校验缺口：栈决策 lint、importPatterns、包内导入隔离、approve 复检与门户展示"
status: accepted
date: 2026-12-29
deciders: [vince6799]
related: [M7, M8, M10, "v2.4.1"]
---

# ADR-adr-0003：补齐工作流校验缺口（hardening）

## 背景与问题

PLAN 勾选验收时抽查发现若干「已勾选但仅部分实现」的缺口：#1 brief 非 web 平台栈未决策无 lint；#2 `importPatterns` 配置未被扫描器使用；#3 UI 包内部导入隔离只靠约定未静态强制；#5 审批写入前未复检 design-direction 与平台启用；#6 Web 门户缺本地预览链接与 checklist 逐项展示；#7 checklist 模板未按平台分组。

## 约束

- 不改变 gate 状态机跃迁与协议 Schema（保持 v2.0/v2.4 兼容）；
- 继续零运行时依赖、纯 Node 静态可测；
- 只在既有门禁/检查步骤内补强，不引入外部工具链（真实截图执行与原生编译列为可选需环境任务）。

## 候选方案

### 方案 A：在既有检查步骤内补强校验与最小 UI 补齐（已采纳）

- 说明：`brief-lint` 读取 cfg 校验 `platforms.<p>.stack`；`scan-imports` 用 `importPatterns` 提取 spec 并新增 `scanPackageImports` 规则（adapters/antd/tonic/custom 允许目录）；`approveFeature` 增加 `DESIGN_CONTRACT`、`PLATFORM_NOT_ENABLED` 复检；门户详情返回 `local_preview_base`（platforms `devUrl`）并在页面渲染本地预览链接与 checklist 逐项复选框；checklist 模板按平台分组。
- 优点：规则集中、可测、兼容；不改变协议与状态机；每条缺口都能给出具体错误码/测试。
- 缺点：扫描规则白名单需随新包维护；`devUrl` 默认端口约定需配置覆盖。

### 方案 B：仅更新文档/PLAN 说明、不补校验（被拒）

- 说明：把缺口标注为已知限制，留待后续。
- 优点：零代码改动。
- 缺点：审批可被未契约 design/平台绕过、包内导入约定无机器兜底、门户交互缺失。
- 被拒原因：与「门禁零绕过」及 M10 契约复检要求冲突。

## 决策

采用方案 A：在既有检查步骤内补齐 #1/#2/#3/#5/#6/#7 的实现与测试；#4（真实执行截图）、#9（原生编译/tsc）与浏览器 E2E 作为需环境的可选项列入 `docs/PLAN.md §5.1`。

## 后果

### 正面

- 所有已勾选条目有机器校验或页面实现支撑；错误码明确（`DESIGN_CONTRACT`、`PLATFORM_NOT_ENABLED`、包内越界导入等）；
- 门户审批前所能看到/复检的契约更完整。

### 负面 / 风险

- 扫描范围扩大到 `packages/ui*/src/**`，新增组件若放在不规则目录会被要求归位/登记；
- `devUrl` 默认 `http://127.0.0.1:5173/?state={state}` 需业务仓库按实际 dev server 覆盖。

## 迁移与兼容

无 Schema 变更；无破坏性导入规则（现有 `packages/ui*` 源码已按规则核查通过）；`platforms.devUrl` 为可选新增字段（默认值内建于 `scripts/lib/platforms.mjs`，`ui-flow.config.json` 同步）。旧 `ui-flow.config.json`（无 `devUrl`）走默认值。

## 回滚

回滚任一项为独立改动：移除 `scanPackageImports` 调用、`approveFeature` 的两个复检块、`devUrl` 字段与前端渲染、`brief-lint` 栈检查；无需数据迁移；需新增 ADR 记录。
