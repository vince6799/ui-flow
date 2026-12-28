---
adr: "adr-0002"
title: "ui-flow 工作流开发过程也必须遵循 ADR（feature ADR）"
status: accepted
date: 2025-01-04
deciders: [vince6799]
related: [M11, "v2.3 扩展"]
---

# ADR-adr-0002：ui-flow 工作流开发过程也必须遵循 ADR（feature ADR）

## 背景与问题

ADR 制度此前只覆盖 ui-flow 工具包仓库自身的开发；而在业务仓库中执行 ui-flow 开发 UI 功能时（brief → 调子 → 变体 → 审计 → 审批 → API 接入），关键架构/设计决策（平台栈、导航范式、交互/数据架构、DTO/视图锁/冲突处理）只散落在 brief/design-direction 中，没有决策记录、没有人工 Accepted 环节，跨 Agent/跨平台开发容易反复选型与口径漂移。ADR 编号此前按主题前缀（gate/tier…），业务功能需要按**具体 feature 名**作为前缀（如 `orders-0001`）避免不同功能/并行分支冲突。

## 约束

- 审批仍必须由人工执行；Agent 只能起草 Proposed、不得自评 Accepted；
- 不改变 gate.json 既有状态机跃迁，只增加进入各阶段的 ADR 前置条件；
- 零新增运行时依赖；对现有单平台/旧仓库兼容（feature 名作前缀，工具包仍用主题前缀）；
- 新仓库通过 init 即具备 ADR 脚手架（模板 + 索引 README）。

## 候选方案

### 方案 A：feature 前缀 ADR + 门禁阶段联动（ready 存在 / approve·integrate 全部 accepted）（已采纳）

- 说明：ADR 写 `docs/adr/<feature>-<NNNN>-<slug>.md`（编号前缀 = feature 名，feature 内连续编号）；`brief-griller` 起草 `proposed`；`ui-gatekeeper` 呈审并要求人工 `node scripts/check-adr.mjs --accept <id> --by <姓名>`（TTY 确认、Agent 名黑名单）；`gate.mjs ready` 要求存在该 feature ADR，`approve`/`integrate` 要求全部 `accepted`；`ui-flow-check` 的 `adr` 步骤按 gate.state 复查；`init` OWNED 安装 `docs/adr/` 脚手架。
- 优点：决策全程留痕、人工把关 Accepted；与门禁状态机自然衔接；按 feature 前缀防冲突。
- 缺点：每个功能多 1–2 篇 ADR 文档成本；审批前多一步人工 accept。

### 方案 B：将 ADR 作为 brief §5 Decisions 的附录字段（被拒）

- 说明：不单独建 ADR 文件，只在 brief 中记录决策。
- 优点：无需新目录与流程。
- 缺点：无法表达候选方案/后果/回滚；无人工 Accepted 状态；跨功能无法用统一检查与索引；与「遵循 ADR 开发流程」不符。
- 被拒原因：brief 是需求合同，不是决策记录；缺少状态流转与可校验性。

### 方案 C：仅要求 api-integrator 阶段写 ADR（被拒）

- 说明：只在接入 API 时补记录。
- 优点：负担最小。
- 缺点：平台/交互/导航等早期决策在变体阶段就已固化却无记录，返工风险最大；且无审批前约束。
- 被拒原因：无法覆盖「整个工作过程」的决策先行要求。

## 决策

采用方案 A：引入 **feature ADR**（`docs/adr/<feature>-<NNNN>-*.md`）并接入门禁：`ready` 前至少 1 篇（proposed 即可）；`approve` 与 `integrate` 前该 feature 的全部 ADR 必须 `accepted`；Accepted 只能由人工通过 `check-adr --accept <id> --by <姓名>` 设置（非 TTY 需 `UI_FLOW_HUMAN_CONFIRM=yes`，Agent 名黑名单拒绝）；Skill/AGENTS 硬规则与 CI `adr` 步骤同步；`init` 为业务仓库安装 `docs/adr/` 脚手架；工具包自身的架构决策仍用主题前缀（见 adr-0001）。

## 后果

### 正面

- 功能开发全程遵循 ADR：决策先行、可追溯、可审计；
- 人工通过 `--accept` 把关 Accepted，Agent 无法自评；
- 每个 feature 独立编号前缀，分支并行不冲突；CI 按 gate 状态自动检查。

### 负面 / 风险

- 增加少量文档工作（模板与示例在 `specs/_templates/adr/` / `docs/adr/README.md`）；
- 若 feature 命名变更需同步改名 ADR 前缀（重命名文件与索引）；
- 旧仓库已有 spec 需补写 feature ADR 才能 ready/approve（`check-adr` 会给出应用命令）。

## 迁移与兼容

- 无 brief/gate Schema 变化（仅新增 `docs/adr/<feature>-*.md` 文件与校验）；旧 gate 处于 draft 的功能不受影响；`ui_ready` 及之后的功能需补 ADR。
- `init` OWNED 增加 `docs/adr` 脚手架（模板 + README 索引标记），已有 `docs/adr` 默认保留。
- 工具包 ADR 校验兼容主题前缀（gate/tier/…）与 feature 前缀（按 `<prefix>-NNNN` 连续），索引与 `--changed` 覆盖正则统一为新格式。

## 回滚

- 关闭工作流 ADR 校验：移除 `gate.mjs ready/integrate` 与 `approveFeature` 中的 `checkFeatureAdrGate` 调用、`ui-flow-check` 的 feature 循环（或加开关），需新增 ADR 记录；已产生的 `docs/adr/<feature>-*.md` 保留无害。
- 回退编号前缀方案见 `adr-0001` 回滚节。
