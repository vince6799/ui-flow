# 平台调子：Android（移动组 · D2=A React Native）

- 基调：单手可达（主操作在底部拇指区）、底部 Tab ≤4、48dp 最小触控目标。
- 布局：安全区（状态栏/手势条）、竖屏优先需兼容横屏、字体缩放 200% 不截断。
- 语义对齐：Tonic 语义 → Material 3 配色映射；`packages/ui-mobile`（`TonicMountMobile` / `NavTabs` / `NavStack` / `TouchButton` / `SafeArea`）。
- 审计基线：Material 3 可访问性（TalkBack、48dp、Dynamic Type/200% 字体、safe-area）。
- 禁止：hover-only 交互；桌面三栏表格；<48dp 的触控目标。
