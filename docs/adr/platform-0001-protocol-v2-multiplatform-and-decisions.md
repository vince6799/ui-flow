---
adr: "platform-0001"
title: "协议 v2.0 多平台与 D1–D4 决策（Tauri / React Native / 拆 feature）"
status: accepted
date: 2026-12-28
deciders: [vince6799]
related: [M6, M7, M8, M9]
retrospective: true
---

# ADR-0004：协议 v2.0 多平台与 D1–D4 决策（Tauri / React Native / 拆 feature）

## 背景与问题

web 之外的 desktop（macOS/Windows/Linux）与 mobile（Android/iOS）需要纳入同一套 brief→调子→变体→审计→审批→API 接入流程；需决定技术栈与审批粒度。

## 约束

- 复用既有门禁状态机与 Tier 规则，不做 per-platform 审批语义；
- 平台决策须由人工拍板并留痕；
- 破坏性协议变更需升主版本并提供迁移脚本。

## 候选方案

### 方案 A：brief 声明 platforms + 目录含平台段 + view_locks 按平台；桌面 Tauri / 移动 RN；D3=B 拆 feature 分阶段解锁（已采纳）

- 说明：brief 必填 `platforms`；gate schema 2（`platforms[]`、`variant.platform`、`view_locks/view_verified`）；目录 `ui/<platform>/V<n>`；D1=Tauri、D2=React Native、D3=按平台拆 feature（`orders-web`/`orders-macos`/`orders-android`）、D4=本地截图提交；`migrate-v2.mjs` 迁移。
- 优点：状态机语义不变；复用 web 前端/TS 资产；平台独立审批与回滚。
- 缺点：存在多份子 feature brief；Tauri 需 Rust 工具链。

### 方案 B：Electron 桌面栈 + 单 feature 全平台一起审批（被拒）

- 说明：单 feature 的 `platforms` 多平台数组，全部平台审批通过才解锁 API；桌面用 Electron。
- 优点：桌面与 web 完全同构、产物更重但简单。
- 缺点：审批语义需改状态机（多平台未批不能 `ui_approved`），任一平台返工影响整体；Electron 体积与资源占用高。
- 被拒原因：D1/D3 由人工拍板选择更轻的 Tauri 与更细粒度的按平台拆 feature。

## 决策

采用方案 A：D1=B Tauri、D2=A React Native（默认）、D3=B 按平台拆 feature、D4=A 本地生成截图提交。协议 v2.0 升主版本（schema_version 2），v1 资产用 `scripts/migrate-v2.mjs` 迁移。

## 后果

### 正面

- 平台 feature 独立审批、互不串写（M9 三 worktree 测试）；
- 令牌单一来源（ADR-0005）；
- 多平台审计分类与视图锁键名按平台配置。

### 负面 / 风险

- 多平台变体与截图增开发成本；
- 平台专属库经适配器隔离；
- D2/D4 为默认值，若更改需新 ADR 或修订本 ADR。

## 迁移与兼容

`migrate-v2.mjs` 自动迁移 `ui/V<n>`→`ui/web/V<n>`、previews、gate/variants/brief/api-integration，history 追加 `migrate`；新仓库直接使用 v2。

## 回滚

协议为破坏性升级，回滚需用备份的 v1 协议与资产；实现层面可回退到单平台：`platforms: [web]` 与旧目录布局需 `migrate-v2` 反向脚本（暂未提供）。
