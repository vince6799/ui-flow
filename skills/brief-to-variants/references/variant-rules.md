# 变体规则与禁区速查（brief-to-variants）

## 变体差异矩阵（至少一项为「不同」）

| 维度 | 示例 |
|------|------|
| 信息密度 | 紧凑表格 vs 卡片网格 |
| 导航方式 | 侧栏筛选 vs 顶部 Tab vs 命令面板 |
| 关键交互 | 行内编辑 vs 抽屉编辑；批量操作在工具栏 vs 选中后浮现 |
| 数据组织 | 分组树 vs 平铺列表 |

## 目录与命名

```
features/<feature>/ui/<platform>/V1/index.tsx   # 入口，默认 success 态（平台：web|macos|windows|linux|android|ios）
features/<feature>/ui/<platform>/V1/mock.ts     # 四态 Mock 开关（v2.0 布局）
features/<feature>/ui/<platform>/V1/README.md   # 预览方式
specs/<feature>/previews/<platform>/V1-success.png  # 截图命名固定
specs/<feature>/variants.json
specs/<feature>/checklist.md
```

- 变体 ID 从 V1 递增；打回后新变体不得复用旧 ID
- 变体代码只能引用 `@ui-flow/ui`，不得互相引用（V2 不能 import V1）

## variants.json 字段

```json
{ "id": "V2", "platform": "web", "title": "Card grid", "path": "features/data-table/ui/web/V2",
  "four_states": { "empty": "...", "loading": "...", "error": "...", "success": "..." },
  "checklist_ref": "specs/data-table/checklist.md",
  "notes": "与 V1 的差异：卡片网格 + 侧栏筛选" }
```

## 禁区自检（提交前逐条确认）

- [ ] `features/<feature>/api/` 不存在
- [ ] `git status` 中没有 `packages/ui/**`、`design/tokens.css`
- [ ] `node scripts/scan-imports.mjs` 通过
- [ ] 没有真实请求（`fetch`/`axios` 只出现在 `api/`，而它此刻不该存在）
- [ ] brief.md 未被修改

## needs-components.md 模板

```markdown
# 需要的新组件

| 组件 | 用途 | 为何 Tier 1 不够 | 建议层级 | 影响的 AC |
|------|------|------------------|----------|----------|
| VirtualTable | 万行列表 | Tonic UI v3.2 无虚拟滚动 | Tier 2（AntD Adapter） | AC2 |

> 已停止变体输出，等待基础设施负责人在 packages/ui/tiers.json 登记后再继续。
```
