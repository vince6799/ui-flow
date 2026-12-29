---
adr: "adr-0004"
title: "平台验证与真实执行工具化（tsc/工具链矩阵/截图 --run/浏览器 E2E）"
status: accepted
date: 2025-01-05
deciders: [vince6799]
related: [M7, M8, M10, "v2.5", "PLAN §5.1"]
---

# ADR-adr-0004：平台验证与真实执行工具化

## 背景与问题

PLAN §5.1 的三项残余增强长期处于「需环境、未实现」：① `capture-previews` 只打印命令不实际执行；② `packages/ui-desktop`/`ui-mobile` 从未跑过 `tsc` 或原生构建验证；③ Web 门户无浏览器端 E2E。首次运行 `tsc` 即发现真实语法错误（`EmptyState.tsx` 字符串缺引号）、`tiers.ts` 类型与 `ui-mobile` tokens 路径错误——说明静态验证缺口会漏过真实缺陷。

## 约束

- 继续零新增运行时依赖（不引入 Playwright/jsdom 作为运行依赖）；
- 未安装外部工具链的环境不得阻塞 `npm run check` / CI（优雅 skipped）；
- 真实执行必须是可配置、可测试、可审计的（不硬编码本机路径）；
- 架构性改动遵循 ADR（本文件即自证）。

## 候选方案

### 方案 A：零依赖工具化 + 可配置执行 + 工具链矩阵 + 原生 Chrome CDP E2E（已采纳）

- 说明：`scripts/verify-platforms.mjs` 做静态（tiers/imports/tokens/包结构）+ 若本机有 `tsc` 则对三个 UI 包跑 `tsc --noEmit`（配 `packages/types/peers.d.ts` 最小 shim 支撑静态校验）+ 探测工具链（tsc/cargo/rustc/tauri/gradle/adb/xcrun/xcodebuild）+ `--run-build` 执行 `platforms.<p>.verifyCommand`（支持 `--require-build`）；`capture-previews.mjs` 新增 `--run`（执行平台 `previewCommand` argv，占位符展开；skipped/missing/failed/产物非空校验、`--allow-missing`）；浏览器 E2E 用 headless Chrome + CDP over Node 内置 WebSocket（无 Chrome 自动 skip）；同时修复 tsc 报出的 3 个真实缺陷。
- 优点：零依赖、可本地/CI 复用；缺环境优雅降级；E2E 真实覆盖 token 登录→详情→勾选确认→approve 落盘；所有执行路径有单测。
- 缺点：`verifyCommand`/`previewCommand` 需各团队按工程环境配置；Chrome 路径因平台而异（需检测回退）。

### 方案 B：引入 Playwright + Detox + 完整原生工程（被拒）

- 说明：加入 node_modules 依赖并生成 Tauri/RN 原生工程做真机构建。
- 优点：一站式真实端到端。
- 缺点：运行时/开发依赖大幅膨胀、下载浏览器与模拟器成本高、CI 时长与网络敏感；与工具包「零依赖、契约优先」原则冲突。
- 被拒原因：超出基础设施仓库职责（原生构建由业务仓库流水线承担），且会破坏可移植性。

### 方案 C：继续标记为未实现、仅在文档提示手工执行（被拒）

- 说明：不做工具化，让团队手工跑 tsc/截图/E2E。
- 优点：零改动。
- 缺点：真实语法/类型缺陷（如 EmptyState 引号缺失）无法在 CI 暴露；截图/E2E 过程不可复现。
- 被拒原因：已有工具链环境下本可自动化，且缺陷已实际发生。

## 决策

采用方案 A：落地 `verify-platforms`、`capture-previews --run`、真实 Chrome CDP E2E 与类型 shim；修复发现的 3 个 UI 包缺陷；CI 增加 `Platform verification` 步骤（无 tsc 的平台环境 skip）。`--run`/`--run-build` 均以「可配置命令 + 优雅 skipped」为契约。

## 后果

### 正面

- `tsc --noEmit` 三包通过并在 CI/本地可复现；真实语法/类型缺陷进入静态门禁；
- 截图生成可 `--run` 真实执行并验证非空产物；
- 浏览器 E2E 真实覆盖门户审批链路（含未勾选确认被拦截、source=web、gate 落盘）；
- 无外部依赖，缺环境自动 skip。

### 负面 / 风险

- `packages/types/peers.d.ts` 是最小 shim，不等于真实 SDK 类型；真实工程应安装 peer 依赖后删除/替换 shim（在文档说明）；
- `verifyCommand`/`previewCommand` 需业务仓库按自身构建配置，否则仅 skipped；
- Chrome E2E 依赖本机 Chrome/Chromium，CI 镜像需具备（缺失时测试 skip，不失败）。

## 迁移与兼容

- 新增 `packages/types/peers.d.ts` 与各包 tsconfig `include` 调整（去掉 `"types": ["react"]`）；`init` OWNED 会安装 `packages/types`；
- `ui-flow.config.json` 可选新增 `platforms.<p>.previewCommand` / `verifyCommand`（数组 argv，占位符）；无 Schema 破坏；
- 修复 `EmptyState.tsx` 引号、`packages/ui/src/tiers.ts` 类型、`packages/ui-mobile` tokens 相对路径——纯 bugfix，无接口变化。

## 回滚

- 删除 `verify-platforms.mjs` 及 workflow 步骤、移除 `--run` 逻辑与 shim/tsconfig include 改动、删除 E2E 测试；需新增 ADR 记录。
- 已修复的 3 个源码缺陷不应回滚。
