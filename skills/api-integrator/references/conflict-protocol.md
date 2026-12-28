# 冲突上报协议（api-integrator）

冲突 = 接口能力与 **已审批 UI** 不可调和，需要改变 UI 才能继续。
发现冲突时 Agent **不修改 UI**，只上报。

## conflicts.md

```markdown
# UI / API 冲突：<feature>

| # | 冲突 | 涉及接口 | 涉及 DOM 节点 (testid) | 建议方案 | 需要人工决定 |
|---|------|----------|------------------------|----------|--------------|
| 1 | 接口仅支持 cursor 分页，UI 为页码跳转 | listItems | dt-pagination | A. UI 改为“加载更多”　B. 后端补 page 参数 | 是 |
| 2 | 响应无 owner 字段，表格“负责人”列无法渲染 | listItems | dt-table | A. 后端补字段　B. UI 删除该列 | 是 |
```

## 处理步骤

1. 写 `conflicts.md`
2. 在 `api-integration.json.conflicts[]` 填入每条冲突的摘要
3. 不要调用 `gate.mjs integrate`（会被 `HAS_CONFLICTS` 拒绝；这是保险，不是 bug）
4. 向用户输出冲突表，并给出人工命令：

```bash
node scripts/gate.mjs reject --feature <feature> --by <姓名> --reason "API 冲突: cursor 分页 vs 页码跳转" --purge
```

5. 停止。打回后由 brief-to-variants 重做变体（新 V<n>），或在后端补齐后由人工 `reintegrate`

## 不算冲突的情况（在 api 层解决）

- 字段命名/类型差异（`snake_case` ↔ `camelCase`，epoch ↔ ISO）
- 可选字段缺失（用默认值或空态展示）
- 枚举值多于 UI 需要（映射到「其他」）
- 排序/分页参数名不同（api 层转换）

## 与 Tier 降级的关系

冲突若源于组件能力不足（如表格不支持虚拟滚动），属于 **组件层级问题**：写 `needs-components.md` 交由基础设施负责人评估 Tier 2/3，不要在功能分支上自行降级。
