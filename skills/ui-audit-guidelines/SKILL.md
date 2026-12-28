---
name: ui-audit-guidelines
description: Interaction and accessibility audit BEFORE the human gate (ui_ready → ui_approved). Audits each variant's four-state screenshots against specs/<feature>/design-direction.md and outputs specs/<feature>/audit-report.json + audit-report.md with fixed categories (alignment, tabular numbers, empty/error/forbidden states, button copy, contrast, keyboard/focus, motion, density), severity (blocker/major/minor) and evidence. Output ONLY: never edits features/ DOM/CSS; blockers are handed back to brief-to-variants. Triggers (EN/zh): 审计, 交互审计, 可访问性检查, 门禁前检查, UI audit, a11y check. Invoked by ui-gatekeeper; never runs approve or reject.
summary: 门禁前交互与可访问性审计：对齐/等宽数字/三态/按钮文案/对比度/键盘，只出报告与阻塞项，不改 DOM
order: 4
---

# ui-audit-guidelines — 门禁前审计（只报告，不修改）

- 输入：`specs/<feature>/design-direction.md`（审计基线）、`variants.json`、`previews/` 四态截图、可运行的变体
- 输出：`specs/<feature>/audit-report.json`（机读）+ `audit-report.md`（人读）
- 不做：**不修改** `features/**`、`packages/ui/**`、`design/tokens.css`；不替人工勾 PASS/FAIL；不运行 `gate.mjs approve|reject`

## 严重级

| 级别 | 判定 |
|---|---|
| blocker | 违反 design-direction 禁止清单；文本对比度 < 4.5:1（大字 < 3:1）；缺 error 或 forbidden（无权限）态；键盘不可达或焦点不可见 |
| major | 对齐偏差 > 2px；表格数字非 `tabular-nums`；按钮文案含歧义（单独的「确定」「OK」）；加载态引发布局跳动 |
| minor | 其它一致性问题（间距刻度、图标语义、文案大小写） |

## 固定分类（web 基线）

`alignment` · `numbers` · `states` · `copy` · `contrast` · `a11y` · `motion` · `density`

**平台专属分类（按变体 `variant.platform` 启停，契约会校验必需项）**：桌面（macos/windows/linux）`dpi-scaling` · `screen-reader` · `keyboard-shortcuts` · `window-states`；移动（android/ios）`touch-target` · `dynamic-type` · `safe-area` · `screen-reader`。基线与度量见 `references/platforms/<platform>.md`；报告中写 `platform` 字段（或由 `checkAuditReportFile` 从 gate 推导）。

## 步骤

1. 读 design-direction.md 的 **禁止清单** 与 **层次/密度/动效** 规则作为基线；每条禁止项在报告中都要有对应 `checks[]`（`forbidden:<n>`）。
2. 对每个变体的四态截图逐项核对 `references/checklist.md`；能量则量（对比度、对齐偏差、行高），方法见 `references/measuring.md`。
3. 每条发现写：`category`、`severity`、`testid`、`evidence`（截图路径或度量值）、`finding`、`suggestion`（文字建议，不是补丁）。
4. 写 JSON + MD（格式见 `references/report-format.md`）；`node scripts/skill-output-check.mjs audit-report --feature <feature>` 通过。
5. 输出阻塞项摘要后停止，交给 ui-gatekeeper 呈审。

## 越界红线（契约会拒绝）

- 报告中不得出现 `patch` / `diff` / `changes` 等任何可直接应用到 DOM/CSS 的修改内容
- `suggestion` 只能是文字建议；不得「顺手修复」后再审
- `blocker_count` 必须等于 severity=blocker 的条数；每个 `fail` 的 check 至少对应一条同分类的 item

<STOP>
输出报告后停止：「审计完成：N blocker / M major / K minor，报告：specs/<feature>/audit-report.md」。
blocker > 0 时建议人工 reject；不要修改任何业务文件，不要运行审批命令。
</STOP>

按需参考：`references/checklist.md`（审计清单）· `references/measuring.md`（度量方法）· `references/report-format.md`（报告格式）
