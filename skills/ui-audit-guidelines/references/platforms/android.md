# 审计基线：Android（移动）

必需平台分类：
- `touch-target`：全部可点击元素 ≥48dp×48dp（含列表行内小图标、Tab）。
- `dynamic-type`：系统字体缩放 200% 下不截断、不重叠、不遮挡操作。
- `safe-area`：状态栏/手势条/挖孔不遮挡内容与主操作。
- `screen-reader`：TalkBack 可读（`accessibilityLabel` / 可见文本 / 角色语义）。
基线：Material 3 可访问性；深色模式对比度 ≥4.5:1。
