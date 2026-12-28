# 出题模板与降级示例（brief-griller）

## 1. 什么样的问题值得问

只问 **同时满足** 以下条件的事：
- 会改变实现（布局、数据流、交互路径、组件层级）
- brief 里尚无明确答案
- 答错的代价高（返工超过 1 小时）

不要问：视觉细节（颜色、圆角）、brief 已写明的事、可以安全默认的事（这些直接写成 `confidence: high` 的 ASSUMPTION）。

## 2. 单题模板

```
<n>. <一句话问题>？   A. <选项A> (default)   B. <选项B>   C. <选项C>   [A<k>]
```

- `(default)` 有且只有一个，放在最可能的选项上
- `[A<k>]` 指向该题对应的 ASSUMPTION 编号，便于回填
- 选项用名词短语，不用「是/否」以外的长句
- 涉及数量时给具体值（`每页 20 / 50 / 100`）而不是「少量/多量」

## 3. 轮次预算

| 轮次 | 最多题数 | 适用 |
|------|----------|------|
| Round 1 | 5 | 全部 `confidence: low` 的假设 |
| Round 2 | 5 | Round 1 衍生的问题 + 剩余 `medium` 中影响大的 |
| 之后 | 0 | 一律降级为 ASSUMPTION |

## 4. 降级示例

用户在 Round 2 后仍未回答「是否支持批量删除」：

```markdown
## 5. Decisions
| ID | Question | Decision | Source | Confidence |
| D4 | 是否支持批量删除 | 暂不支持，仅单条删除 | A3 | medium |

## 6. Assumptions
- ASSUMPTION A3: 本期不需要批量删除 — default: 仅提供单条删除并在空态提示 — confidence: medium
```

## 5. 回填示例

用户回答 `1B`：

```markdown
| D1 | 列表分页方式 | 服务端分页，每页 50 条 | user | high |
```

并 **删除** `ASSUMPTION A2`，Decisions 中不再出现 `A2`。

## 6. 常见错误

| 错误 | 后果 | 修正 |
|------|------|------|
| 开放式问题「你希望分页怎么做？」 | 用户疲劳、轮次失控 | 改为 2–4 个选项 + default |
| 第 3 轮继续追问 | 违反硬上限 | 停止，降级为 ASSUMPTION |
| 孤儿 ASSUMPTION | lint 失败 | 在 Decisions 引用或删除 |
| 先问后写 | 没有 Diff 基线 | 草稿先行 |
