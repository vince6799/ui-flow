# 平台拷问题库（brief-griller）

brief frontmatter 的 `platforms` 决定拷问与后续平台调子/审计分类。每题仍遵守选择题规范（2–4 选项、标注 `(default)`、最多 2 轮、超轮降级为 ASSUMPTION）。

## 通用（所有平台）
1. 主任务是否要在一屏内完成？   A. 是 (default)   B. 否   [A1]
2. 是否需要深色模式？   A. 跟随系统 (default)   B. 仅浅色   C. 仅深色   [A2]

## 桌面（macos / windows / linux，D1=B Tauri）
3. 键盘优先程度？   A. 菜单栏 + 快捷键 (default)   B. 仅 Tab   C. 无快捷键
4. 窗口最小尺寸？   A. 960×640 (default)   B. 1024×768   C. 1280×800
5. 是否需要多窗口/托盘？   A. 单窗口 (default)   B. 多窗口   C. 托盘常驻

## 移动（android / ios，D2=A React Native）
6. 导航范式？   A. 底部 Tab ≤4 (default)   B. 栈式单页   C. 抽屉
7. 横竖屏？   A. 竖屏优先，兼容横屏 (default)   B. 仅竖屏
8. 离线/弱网要求？   A. 需离线缓存 (default)   B. 无特殊要求
9. 安全区/最小触控目标：桌面 44/48px；移动 48dp（Android）/ 44pt（iOS），在 brief §5 明确。

## D3=B 拆 feature
- 每个平台独立 feature 名：`<feature>-<platform>`（如 `orders-web` / `orders-macos` / `orders-android`）。
- frontmatter `platforms` 写单平台；brief §2/§7 用 `related: orders-web, orders-android` 互相引用。
