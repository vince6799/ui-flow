# 截图与证据规范（ui-gatekeeper）

## checklist.md 填写规则

- §0 元信息：变体 ID、代码路径、四态截图路径——由 Agent 填
- §1 AC 核对：每条 AC 一行，「截图」列填能证明该 AC 的截图路径——由 Agent 填；「PASS/FAIL」列——**留给人工**
- §2 四态覆盖、§3 隔离与禁区：Agent 给出机械核验结果作为备注，勾选留给人工
- §4 审批结论：人工勾选并执行对应命令

## 证据链要求

| 结论 | 需要的证据 |
|------|------------|
| 某条 AC 通过 | 对应变体的截图路径（至少 1 张） |
| 四态齐全 | `variants.json[].four_states` 的 4 个文件都存在 |
| 无裸导入 | `scan-imports.mjs` 输出「通过」 |
| 降级已登记 | `check-tiers.mjs` 输出「通过」 |
| 无 API 泄漏 | `features/<feature>/api/` 不存在 |

## 截图不合格的处理

- 尺寸不一致、有开发环境错误遮罩、文件缺失 → 在 checklist 备注，建议人工打回并注明「截图不合格」
- 不要替人工重新截图后再审；截图属于变体产出，应由 brief-to-variants 重跑

## 审计

`gate.json` 的 `approvals[]` / `rejections[]` 是审计真源，包含 `by`、`at`、`variant_id`、`checklist_ref` / `reason`。CI 会重放 `history[]`，手改 `gate.json` 会被 `replayHistory` 发现。
