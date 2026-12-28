# 四态 Mock 规范（brief-to-variants）

每个变体必须实现并截图以下四态。缺一即 `gate.mjs ready` 失败。

| 态 | 触发方式（Mock） | 必须包含 | 禁止 |
|----|------------------|----------|------|
| `empty` | Mock 返回 `[]` | 明确的空态文案 + 可执行的下一步（如「新建」） | 白屏、只显示 0 |
| `loading` | Mock 延迟 ≥ 600ms | 骨架屏或进度指示；布局高度与 success 态一致（不跳动） | 整页遮罩、文字「加载中」裸露 |
| `error` | Mock 抛错 / 返回 5xx | 可读的错误说明 + 「重试」入口 | 暴露堆栈、HTTP 状态码直接当文案 |
| `success` | Mock 返回典型数据 | 与 brief AC 一致的完整渲染 | 用空数组充当 success |

## 截图规范

- 路径：`specs/<feature>/previews/V<n>-<state>.png`
- 尺寸一致（建议 1440×900），同一浏览器、同一缩放
- 文件名与 `variants.json[].four_states` 完全一致（相对仓库根路径）
- error 态截图中不得出现开发环境的红色错误遮罩

## Mock 的实现方式

- 在 `features/<feature>/ui/V<n>/mock.ts` 导出 `const MOCK = { empty, loading, error, success }`，通过 URL 参数 `?state=loading` 切换
- 不引入 MSW 等网络层；直接在数据入口处切换
- Mock 数据必须覆盖 AC 提到的字段与边界（空字符串、超长文本、0 值）
