---
name: brief-griller
description: Turn a raw UI feature request into a machine-readable, diffable specs/<feature>/brief.md. Writes a complete draft FIRST with every unknown marked as ASSUMPTION, then grills the user with at most 2 rounds of multiple-choice questions (each option set has a marked default), and downgrades anything still unanswered to an ASSUMPTION instead of asking again. Triggers (EN/zh): 写 brief, 需求澄清, 拷问需求, grill the brief, start a UI feature, 新功能开始, 从需求开始, clarify requirements. Not for UI variants (brief-to-variants) or code.
summary: 需求拷问 → specs/<feature>/brief.md：草稿先行、ASSUMPTION 标记、最多 2 轮选择题、超轮自动降级
order: 1
---

# brief-griller — 需求拷问 → `brief.md`

**目标**：在 **最多 2 轮** 拷问内产出可机读、可 Diff 的 `specs/<feature>/brief.md`。永远有产物，永不无限追问。

- 输入：用户的一段原始需求
- 输出：`specs/<feature>/brief.md`（`status: ready`，lint 零错误）
- 协议：`specs/README.md §1`

## 硬约束

1. **草稿先行**：收到需求后 **0 提问**，先写完整 brief，所有未知项写成 `ASSUMPTION`。
2. **只出选择题**：每轮 ≤ 5 题，每题 2–4 个选项，**必须标注 `(default)`**；禁止开放式问题。
3. **轮数硬上限**：`grill_rounds ≤ 2`。第 2 轮后仍未回答的 → 保留为 `ASSUMPTION`，不再追问。
4. **不写代码**：不创建 `features/`、`api/`、`packages/ui/` 下任何文件。

## 流程

### Phase 0 · 初始化（1 分钟）
1. 把需求归纳为 kebab-case 的 feature slug，向用户确认一次（不确认则按你的命名继续）。
2. **确认 `platforms`**（`web | macos | windows | linux | android | ios`，可多选；D3=B 按平台拆 feature 时命名 `<feature>-<platform>` 且单平台），写入 frontmatter `platforms: [web]` 语法。
   非 web 平台按 `references/platforms/questions.md` 的平台题库存问（导航范式、触控 vs 键盘、窗口最小尺寸、横竖屏、离线）。
2. 若 `specs/<feature>/gate.json` 不存在：`node scripts/gate.mjs init --feature <feature>`（会生成 brief 模板）。

### Phase 1 · 草稿（Round 0）
1. 按 `specs/_templates/brief.md` 的 7 个章节填写；章节顺序不可变。
2. 每个不确定点：
   - §6 写：`- ASSUMPTION A1: <假设内容> — default: <将按此默认实现> — confidence: high|medium|low`
   - §5 Decisions 对应行 `Source = A1`
3. frontmatter：`status: grilling`，`grill_rounds: 0`，`updated: <今天>`。
4. 运行 `node scripts/brief-lint.mjs specs/<feature>/brief.md`，有错先修再继续。

### Phase 2 · 拷问（Round 1–2）
- 只问 **会影响实现且 confidence ≠ high** 的假设。出题格式（严格遵守）：

```
Round 1/2 — 请回复选项字母（例：1B 2A）。不回复的题将采用 (default)。
1. 列表分页方式？            A. 前端分页 (default)   B. 服务端分页   C. 无限滚动      [A2]
2. 空态是否提供“新建”入口？   A. 是 (default)        B. 否                            [A3]
```

- 收到回答 → 更新 §5：`Decision=<选项内容>`、`Source=user`、`Confidence=high`；**删除**对应 ASSUMPTION。
- 未回答 → 保留 ASSUMPTION；`grill_rounds += 1`；更新 `updated`。
- 一轮之内不得追加第 6 题；不得把选择题改成追问。

### Phase 3 · 收敛
满足任一条件即停止拷问：没有 `confidence: low` 的假设；或 `grill_rounds == 2`。
1. **feature ADR（工作流遵循 ADR）**：把架构/设计决策写成 `docs/adr/<feature>-NNNN-<slug>.md`（`status: proposed`，编号前缀 = feature 名，候选方案 ≥2），格式与命令见 `references/adr.md`；`gate ready` 要求存在该 feature 的 ADR。
2. 把 `status` 改为 `ready`，再次 lint 至零错误。
2. 输出摘要：AC 数、决策数、剩余 ASSUMPTION 列表（含 default）。

## 输出自检（全部为真才可结束）

- [ ] `brief-lint` 0 错误；`status: ready`；`grill_rounds ≤ 2`
- [ ] 每条 ASSUMPTION 都被某条 Decision 引用（lint 会拦截孤儿假设）
- [ ] brief 内没有残留的待回答问题或 `TBD/TODO`
- [ ] 没有创建 `features/`、`api/`、`packages/ui/` 下任何文件

<STOP>
brief 写完立即停止。不要生成变体、不要写组件、不要创建 api/。
最后一句固定为：「brief 已就绪：specs/<feature>/brief.md（剩余 N 条 ASSUMPTION）。回复“继续”进入 brief-to-variants」。
</STOP>

按需参考：`references/question-design.md`（出题模板与降级示例）· `references/brief-format.md`（章节与标记速查）
