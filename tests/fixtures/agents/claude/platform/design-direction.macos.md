---
skill: design-director
feature: orders
updated: 2025-01-02
---

# Design Direction: orders（Claude Code 产出样例）

## 1. Tone Keywords

- **紧凑** — 表格行高 40px，一屏至少 12 行
- **鲜明** — 主操作使用 primary 语义色且唯一
- **克制** — 仅用令牌层次，无装饰效果
- **可扫读** — 数字列右对齐并使用 tabular-nums
- **一致** — 间距落在 4/8/12/16/24 刻度
- **键盘优先** — 菜单栏快捷键 ⌘ 可发现，Tab 顺序与视觉一致

## 2. Forbidden

- 噪点、颗粒、光斑辉光、玻璃拟态等装饰效果
- 视差、3D 翻转、滚动触发的大段动效、跑马灯
- 营销页式全屏 hero、三列 emoji 卡片

## 3. Tonic Semantic Mapping

| Area | Tonic UI v3 component / token | Tier |
|------|-------------------------------|------|
| 工具栏 / 筛选 | Tonic Button · Input · Select；`--uiflow-space-2/4` | 1 |
| 列表 | DataTable | 2 |
| 空态 | EmptyState | 3 |

## 4. Hierarchy & Density

1. 信息优先级：工具栏 → 列表 → 分页；主操作唯一且右对齐。
2. 表格：表头 13px/600，单元格 14px/400，行高 40px，数字列 `tabular-nums`。

## 5. Motion & Feedback

- 仅状态切换与展开/折叠使用过渡，时长 ≤ 200ms，`prefers-reduced-motion` 下关闭。

<!-- claude macos 平台调子样例 -->
