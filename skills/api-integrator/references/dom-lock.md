# 视图锁（v2.0：`view-lock.<platform>.json`；web 键为 `data-testid`）

目的：接入 API 前后，已审批变体的结构与布局不能变化。

## view-lock.<platform>.json（web 示例）

```json
{
  "schema_version": 1,
  "platform": "web",
  "variant": "V2",
  "locked_at": "2025-01-02T03:04:05Z",
  "source": "features/<f>/ui/V2/index.tsx",
  "nodes": [
    { "testid": "dt-root",     "parent": null,        "role": "region"  },
    { "testid": "dt-toolbar",  "parent": "dt-root",   "role": "toolbar" },
    { "testid": "dt-filter",   "parent": "dt-toolbar" },
    { "testid": "dt-table",    "parent": "dt-root",   "role": "table"   },
    { "testid": "dt-empty",    "parent": "dt-table"  },
    { "testid": "dt-error",    "parent": "dt-table"  },
    { "testid": "dt-retry",    "parent": "dt-error"  }
  ]
}
```

## 规则

1. 锁定对象：容器、工具栏、筛选区、列表/表格、四态容器、关键按钮
2. `parent` 关系锁定后不得改变；新增节点允许，但不得插在锁定节点之间改变布局
3. 组件内所有交互元素都应有 `data-testid`，命名 `dt-<区域>-<元素>`
4. 锁只针对已审批变体；其他变体不锁

## 校验方法

- 渲染已审批变体（success 态），收集所有 `[data-testid]`
- 对 `dom-lock.json` 每个节点：存在性 + parent 一致
- 全部命中 → `dom_verified: true`，否则 false 并在 `conflicts.md` 记录差异

## 常见误用

| 误用 | 后果 | 修正 |
|------|------|------|
| 接入后“顺手”调整工具栏结构 | DOM 锁失败 | 回滚结构，只替换数据源 |
| 删除 error 态容器因为接口“不会出错” | 四态缺失 | 保留四态，由 `errors.ts` 归一化触发 |
| 新增节点插在锁定节点之间 | 布局漂移 | 追加到锁定节点之后 |
