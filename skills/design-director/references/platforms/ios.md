# 平台调子：iOS（移动组 · D2=A React Native）

- 基调：HIG 清晰层次、底部 Tab / 栈式导航（返回手势明确）、44pt 最小触控目标。
- 布局：刘海/灵动岛/Home Indicator 安全区；Dynamic Type 支持；深色模式跟随系统。
- 语义对齐：Tonic 语义 → iOS HIG 语义映射；`packages/ui-mobile`。
- 审计基线：iOS HIG（VoiceOver、Dynamic Type、44pt、safe-area、深色模式）。
- 禁止：Android Material 悬浮按钮直接复用；<44pt 触控目标；忽略安全区。
