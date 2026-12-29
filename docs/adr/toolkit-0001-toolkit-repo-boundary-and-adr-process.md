---
adr: "toolkit-0001"
title: "工具包仓库边界（方式 B）与 ADR 制度"
status: superseded
date: 2025-01-03
deciders: [vince6799]
related: [M5, v1.1, M11]
superseded_by: ["adr-0005"]
retrospective: true
---

# ADR-0008：工具包仓库边界（方式 B）与 ADR 制度

## 背景与问题

工具包仓库若混入业务功能页面，会导致工作流协议、测试与 CI 被业务资产污染；同时团队/Agent 在架构决策上需要可追溯的决策记录（全过程遵循 ADR）。

## 约束

- 工具包仓库只允许工作流相关内容；
- 业务仓库用 init 激活工作流（方式 A）；
- 任何架构性变更先有 ADR（Proposed → 人工评审 Accepted → 实现），历史决策回填。

## 候选方案

### 方案 A：`.uiflow-toolkit` 标记 + `scope` 检查 + ADR 目录与 `check-adr`（已采纳）

- 说明：工具包仓库带 `.uiflow-toolkit` 标记，`scripts/check-scope.mjs` 拦截 `features/`、`api/`、业务 `specs/<feature>/`（业务仓库无标记自动跳过，`init` 不复制标记）；新增 `docs/adr/`（模板 + 索引 + `scripts/check-adr.mjs`）与 CI `adr` 步骤：架构路径变更必须附带 ADR 或 `adr-not-needed` 标签。
- 优点：仓库职责清晰；决策留痕且 CI 强制；Agent 不能自评 Accepted。
- 缺点：需要维护 ADR 文档；小改动可能被 `adr-not-needed` 流程拖慢。

### 方案 B：不在工具包仓库做边界检查，ADR 作为可选文档（被拒）

- 说明：工具包与业务代码混放；决策只写在 PR/聊天中。
- 优点：流程轻。
- 缺点：无法防止业务资产污染工作流仓库；决策无归档，后续演进容易反复选型。
- 被拒原因：违背「只开发工作流相关内容」与「整个开发过程遵循 ADR」的要求。

## 决策

采用方案 A：`.uiflow-toolkit` + `check-scope`（`scope` 步骤）；`docs/adr/` 模板/索引/ADRs；`check-adr` 校验格式、编号、候选方案、替代链、索引与受保护路径覆盖率；AGENTS 硬规则要求先写 ADR 且 Agent 不得自评 Accepted；回填 ADR 0001–0007。

## 后果

### 正面

- 仓库职责单一，CI 可机械拦截越界；
- 决策可追溯，替代链可查；
- 运行 `--sync-index` 自动维护索引。

### 负面 / 风险

- ADR 可能流于形式（模板强制候选方案 ≥2 与被拒原因）；
- 受保护路径列表需随架构演进更新（更新 `scripts/lib/adr.mjs` 本身也需要 ADR）；
- CI 只能保证「有 ADR」，不能保证「ADR 质量高」需评审。

## 迁移与兼容

新增 `.uiflow-toolkit` 与 `docs/adr/` 不影响业务仓库：`init` 复制 `docs/adr` 为 `docs/ui-flow/adr` 参考；业务仓库的 `ui-flow-check` 对 `docs/adr` 缺失自动跳过校验；无 Schema 变更。

## 回滚

回退可移除 `scope`/`adr` 检查步骤与 `docs/adr/`；已产生的 ADR 保留作为历史；`.uiflow-toolkit` 删除后 `scope` 自动跳过。
