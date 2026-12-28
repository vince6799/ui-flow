# Tonic UI v3 语义映射（design-director）

对齐表只允许 Tier 1（Tonic 直接使用）或 `packages/ui/tiers.json` 已登记的 Tier 2/3 组件。
Tonic API 细节收口在 `packages/ui/src/tonic/provider.tsx`，本表只引用语义名。

## 语义色 ↔ 令牌

| 语义 | 令牌 | 用途 |
|------|------|------|
| primary | `--uiflow-color-primary` | 主操作、选中、链接 |
| success | `--uiflow-color-success` | 成功状态点/标签 |
| warning | `--uiflow-color-warning` | 注意、即将到期 |
| danger | `--uiflow-color-danger` | 错误、破坏性操作 |
| text / text-muted | `--uiflow-color-text(-muted)` | 正文 / 次要说明 |
| border / bg-muted | `--uiflow-color-border` / `-bg-muted` | 分隔 / 分组底色 |

状态用 **色点 + 文字**，不用整行底色；不要仅靠颜色传达状态。

## 间距刻度

`--uiflow-space-1|2|3|4|6|8`（4/8/12/16/24/32px）。表格内用 2/4，表单内用 4，区块间用 6/8。

## 区域 → 组件（示例，按 tiers.json 实际登记调整）

| Area | Component / token | Tier |
|------|-------------------|------|
| 工具栏 / 筛选 | Tonic Button · Input · Select | 1 |
| 列表 | DataTable（已登记） | 2 |
| 空态 | EmptyState（已登记） | 3 |
| 状态标签 | 色点 + Text + 语义令牌 | 1 |

## 动效

- 只允许状态切换、展开/折叠的过渡，时长 `--uiflow-transition-fast|base`（120/200ms）
- 禁止装饰性动画；`@media (prefers-reduced-motion: reduce)` 下降为 0ms
