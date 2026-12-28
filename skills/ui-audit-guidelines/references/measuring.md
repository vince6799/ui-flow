# 度量方法（ui-audit-guidelines）

目的：把「看起来不对齐」变成可写进报告的数字。所有数值写进 `evidence`。

## 对齐偏差

- 以工具栏左边缘为 0，读取表格、分页容器的 x 坐标；|Δ| > 2px → major
- 垂直方向：表头行高与单元格行高之差应在 design-direction 允许范围内

## 对比度（WCAG 2.1）

```
L = 0.2126 R + 0.7152 G + 0.0722 B      （sRGB 分量先线性化：c ≤ 0.03928 ? c/12.92 : ((c+0.055)/1.055)^2.4）
对比度 = (L_light + 0.05) / (L_dark + 0.05)
```

- 正文 < 4.5:1 → blocker；大文本 < 3:1 → blocker
- 从截图取色时取文字中心的稳定像素，避免抗锯齿边缘

## 等宽数字

- 检查计算样式 `font-variant-numeric` 是否为 `tabular-nums`（或字体本身等宽）
- 目测：比较「111」与「888」的渲染宽度，差 > 1px 记为 major

## 布局跳动

- 对比 loading 与 success 截图中同一容器的 y 坐标/高度；差 > 2px → major

## 键盘可达性

- 仅用 Tab/Shift+Tab 遍历主流程，记录无法到达或焦点不可见的元素 testid → blocker

## 动效

- 读取 `transition-duration` / `animation-duration`；> 200ms 或在 `prefers-reduced-motion` 下仍存在 → 按基线判定
