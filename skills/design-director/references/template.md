---
skill: design-director
feature: "{{feature}}"
updated: "{{today}}"
---

# Design Direction: {{feature}}

## 1. Tone Keywords

<!-- 5–8 条，格式：- **词** — 可度量的含义。禁止「高级感/大气/科技感」 -->

- **紧凑** — 表格行高 40px，一屏 ≥ 12 行，筛选折叠在工具栏

## 2. Forbidden

<!-- ≥ 3 条；默认禁止（tone-rules.md §1）+ 本功能追加。每条会被 ui-audit-guidelines 编号为 forbidden:n -->

- 噪点/颗粒、光斑辉光、玻璃拟态等装饰效果
- 视差、3D 翻转、滚动触发的大段动效、跑马灯
- 营销页式全屏 hero、三列 emoji 卡片
- 绕过 tokens.css 的硬编码颜色与间距
- 任何未经 tiers.json 登记的 Tier 2/3 组件

## 3. Tonic Semantic Mapping

<!-- Tier 2/3 的组件必须在 packages/ui/tiers.json 有同层级登记 -->

| Area | Tonic UI v3 component / token | Tier |
|------|-------------------------------|------|
| 工具栏 / 筛选 | Tonic Button · Input · Select；`--uiflow-space-2/4` | 1 |

## 4. Hierarchy & Density

1. 信息优先级：工具栏 → 列表 → 分页；主操作唯一且右对齐。
2. 表格：表头 13px/600，单元格 14px/400，行高 40px，数字列 `tabular-nums`。
3. 表单：标签在上，两列栅格，间距 16px。

## 5. Motion & Feedback

- 仅状态切换与展开/折叠使用过渡，时长 ≤ 200ms，`prefers-reduced-motion` 下关闭。
- 加载态用骨架屏；错误态 inline + 重试按钮；不用装饰性动画。
