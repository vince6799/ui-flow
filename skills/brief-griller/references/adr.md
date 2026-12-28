# 工作流 ADR（brief-griller 必须遵循）

> ui-flow 工作流开发过程也遵循 ADR：**决策先行**（Proposed → 人工 Accepted → 实现）。

## 何时写 feature ADR

brief §5 Decisions 中属于**架构/设计决策**的条目，必须同时落一篇 feature ADR：

- 平台与平台拆分（web / macos / windows / linux / android / ios；D3=B 拆 `orders-web` 等）
- 导航范式、信息架构、交互/数据流、离线/弱网策略
- 状态管理与权限边界；API 集成策略（DTO 映射/视图锁/冲突处理）
- 任何「被推翻需要返工多模块」的决定（拿不准就写）

## 写法

- 文件：`docs/adr/<feature>-<NNNN>-<slug>.md`（**编号前缀 = 具体 feature 名**，feature 内序号从 `0001` 连续递增，如 `orders-0001-platform-navigation.md`）
- frontmatter：`adr: "<feature>-0001"`、`title`、`status: proposed`（**Agent 只能写 proposed**）、`date`、`deciders: [pending-review]`（待人工评审后由 `--accept` 写入真实姓名）、`related: [<feature>]`
- 正文 7 章节：背景与问题、约束、候选方案（≥2，被拒方案写 `被拒原因:`）、决策、后果、迁移与兼容、回滚
- 模板：仓库内 `docs/adr/_template.md`（新仓库由 `ui-flow init` 生成）
- 在 brief §7 或 Decisions 备注中引用 ADR 路径

## 命令

```bash
node scripts/check-adr.mjs --sync-index                         # 同步 docs/adr/README.md 索引
node scripts/check-adr.mjs                                      # 校验 ALL ADR + feature 门禁
# 人工评审后（不是 Agent）： node scripts/check-adr.mjs --accept <feature>-0001 --by <姓名>
```
