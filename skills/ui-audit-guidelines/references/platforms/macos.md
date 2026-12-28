# 审计基线：macOS（桌面）

必需平台分类（checks[] 必须包含，`scripts/lib/contracts.mjs` 校验）：
- `dpi-scaling`：Retina/普通屏缩放 100–200% 无截断；窗口最小 960×640 下可用。
- `screen-reader`：VoiceOver 可读标签/角色（按钮有 aria-label 或可见文本，图标按钮不裸奔）。
- `keyboard-shortcuts`：菜单栏快捷键（⌘）可发现，Tab 顺序与视觉一致，焦点可见。
- `window-states`：normal / minimized / maximized 三态布局完整，不出现内容被裁切。
基线：macOS HIG（Apple Accessibility）。
