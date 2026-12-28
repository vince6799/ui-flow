# ADR —— 架构决策记录（本仓库）

> **ui-flow 工作流全过程遵循 ADR**：功能开发中的架构/设计决策（平台栈、导航范式、交互/数据架构、API 集成方式等）必须先写 ADR（`Proposed`）→ 人工评审 `Accepted` → 再实现。

## 工作流中的 ADR 流程

```
brief-griller 起草 docs/adr/<feature>-NNNN-<slug>.md（status: proposed）
        │  编号前缀 = 具体 feature 名（如 orders-0001-...），每个 feature 独立编号
        ▼
brief-to-variants / design-director / ui-audit-guidelines 读取 ADR 决策并遵循
        ▼
ui-gatekeeper 呈审时列出 feature ADR；由人工审阅后执行：
        node scripts/check-adr.mjs --accept <feature>-0001 --by <你的姓名>
        ▼
gate.mjs approve 强校验：该 feature 的所有 ADR 必须为 accepted（否则拒绝）
        ▼
api-integrator：如产生新的架构决策（DTO 映射/视图锁/冲突处理）新增 ADR 并人工 accept；integrate 校验全部 accepted
```

## 编号与格式

- 文件：`docs/adr/<feature>-<NNNN>-<slug>.md`（`<feature>` 为功能名/slug；`<NNNN>` 该 feature 内从 `0001` 连续递增；不同 feature 允许相同序号，避免冲突）。
- frontmatter 必填：`adr`（与文件名一致，如 `"orders-0001"`）、`title`、`status: proposed|accepted|rejected|superseded|deprecated`、`date`、`deciders`（人工姓名；**accepted 的 deciders 不得是 Agent 名**）、`related`。
- 正文 7 章节：背景与问题、约束、候选方案（≥2，被拒方案写 `被拒原因：`）、决策、后果、迁移与兼容、回滚。
- Agent 只能起草 `proposed`；`accepted` 必须由人工设置（`check-adr --accept` 需 TTY 确认或 `UI_FLOW_HUMAN_CONFIRM=yes`）。

## 命令

```bash
node scripts/check-adr.mjs                                  # 校验 ADR（格式/编号/替代链/索引）+feature 门禁
node scripts/check-adr.mjs --sync-index                     # 同步本 README 索引表
node scripts/check-adr.mjs --accept <feature>-0001 --by <姓名>   # 人工设置 Accepted
node scripts/check-adr.mjs --changed <list> [--label adr-not-needed]  # 架构路径变更需 ADR
```

## 索引

<!-- adr-index:start -->
<!-- adr-index:end -->
