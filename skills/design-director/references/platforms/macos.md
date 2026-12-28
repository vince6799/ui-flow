# 平台调子：macOS（桌面组 · D1=B Tauri）

- 基调：键盘优先（菜单栏 + 快捷键 ⌘），窗口最小 960×640，多窗口状态完整。
- 布局：工具栏/侧栏 + 内容区；使用系统字体（-apple-system），字号与 HIG 对齐。
- 语义对齐：Tonic 语义 → `packages/ui-desktop` 的 `TonicMountDesktop` / `WindowShell` / `AppMenu`。
- 审计基线：macOS HIG（VoiceOver、Dynamic Type/字体缩放、键盘快捷键、窗口态 normal/minimized/maximized）。
- 禁止：把移动端触控范式（底部 Tab）搬进桌面；装饰性动效 >200ms。
