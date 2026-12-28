---
adr: "init-0001"
title: "全局安装 init 与平台启用/待办任务"
status: accepted
date: 2025-01-03
deciders: [vince6799]
related: [M5, v1.1, M6]
retrospective: true
---

# ADR-0003：全局安装 init 与平台启用/待办任务

## 背景与问题

ui-flow 是「在执行 UI 开发的仓库里初始化」的工作流；另需支持多平台启用，且后期新增平台不能未经用户确认就自动启用。

## 约束

- 安装需幂等，不覆盖目标仓库拥有的文件（配置/令牌/CODEOWNERS 等）；
- 多 Agent 入口（Claude Code/Pi/Cursor/Codex）须单一事实源零漂移；
- 后期新增平台须由用户确认开始时间。

## 候选方案

### 方案 A：全局 npm 安装 + 目标仓库 init + 平台待办任务(pending) + start 确认（已采纳）

- 说明：`npm install -g github:vince6799/ui-flow`；`ui-flow init --platforms web,macos` 初始化；后期 `ui-flow platforms add <p>` 写入 `platformTasks`（pending，不启用），用户确认后 `platforms start <p>` 才进 `enabledPlatforms`；各 Agent 入口用软链接/生成索引。
- 优点：入口统一、幂等；平台变更可审计且需人工确认；单事实源无分叉。
- 缺点：实现面较多（init/入口/平台任务/门禁联动）。

### 方案 B：在工具包仓库里开发业务 UI（被拒）

- 说明：业务 UI 直接在本仓库开发，不区分工具包与业务仓库。
- 优点：无需 init。
- 缺点：工作流协议与业务代码互相污染、无法支持多仓库/多团队并发。
- 被拒原因：工具包仓库只应开发工作流本身（另见 ADR-0008），且门禁测试/CI 会被业务资产干扰。

## 决策

采用方案 A：全局 `ui-flow` CLI + `scripts/init.mjs` 幂等安装 + `scripts/lib/agents.mjs` 入口同步/防分叉 + `scripts/platforms.mjs` 平台任务（pending → start → enabled）。未初始化仓库的 `gate.mjs`/`ui-flow-check` 拒绝运行并给出初始化命令。

## 后果

### 正面

- 多 Agent 入口字节一致，CI 自动防分叉；
- 平台启用状态机机械可查；
- 新仓库接入 5 分钟完成。

### 负面 / 风险

- 全局安装依赖 npm 全局 bin/PATH；
- `platformTasks` 与 `enabledPlatforms` 不一致由 `platforms` 检查步骤拦截。

## 迁移与兼容

init 对目标仓库拥有的文件默认保留、托管文件更新到最新；旧仓库重跑 init 即可补齐 `web/`、新包与 `docs/ui-flow/`。

## 回滚

移除全局安装改用 `npx github:vince6799/ui-flow`；平台任务机制可回退为手工编辑 config（不推荐）；入口软链接可删后重建。
