# 报告格式（ui-audit-guidelines）

## audit-report.json

```json
{
  "schema_version": 1,
  "skill": "ui-audit-guidelines",
  "feature": "order-list",
  "variant": "V2",
  "audited_at": "2025-01-02T03:04:05Z",
  "baseline": "specs/order-list/design-direction.md",
  "checks": [
    { "rule": "alignment", "status": "pass", "note": "工具栏/表格左边缘偏差 0px" },
    { "rule": "numbers",   "status": "pass", "note": "金额列 tabular-nums" },
    { "rule": "states",    "status": "fail", "note": "缺无权限态" },
    { "rule": "copy",      "status": "pass", "note": "" },
    { "rule": "contrast",  "status": "pass", "note": "正文 12.6:1，次要 5.3:1" },
    { "rule": "a11y",      "status": "pass", "note": "" },
    { "rule": "motion",    "status": "na",   "note": "无过渡" },
    { "rule": "density",   "status": "pass", "note": "一屏 14 行" },
    { "rule": "forbidden:1", "status": "pass", "note": "" },
    { "rule": "forbidden:2", "status": "pass", "note": "" }
  ],
  "items": [
    {
      "id": "A1",
      "category": "states",
      "severity": "blocker",
      "testid": "dt-table",
      "evidence": "specs/order-list/previews/V2-error.png",
      "finding": "403 响应时显示通用错误态，未区分无权限",
      "suggestion": "增加 forbidden 态：说明原因与申请途径，保留重试为刷新权限"
    }
  ],
  "blocker_count": 1
}
```

规则：
- `checks[].rule`：八个固定分类各一条 + 基线禁止项逐条 `forbidden:<n>`（n 为 design-direction §2 的序号，从 1 起）
- `status`：`pass | fail | na`；`na` 必须有 `note`；`fail` 必须至少对应一条同分类 `items[]`
- `items[].evidence`：截图相对路径，或度量值字符串（如 `contrast 3.9:1`）
- **禁止字段**：`patch`、`diff`、`changes`、`fix`、`dom`、`css`（任何可直接应用的内容）
- `blocker_count` = severity 为 blocker 的 items 数

## audit-report.md（人读）

```markdown
# UI 审计报告：order-list / V2

基线：specs/order-list/design-direction.md　审计时间：…

## 阻塞项（N）
| ID | 分类 | testid | 发现 | 证据 | 建议 |
|----|------|--------|------|------|------|

## 主要问题（M）
## 次要问题（K）
## 逐项核对
| 规则 | 结果 | 备注 |
```
