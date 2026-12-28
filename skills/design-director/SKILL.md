---
name: design-director
description: Set the visual and interaction tone for a feature BEFORE any variant is built, and write specs/<feature>/design-direction.md as the single tone reference consumed by brief-to-variants and ui-audit-guidelines. Anti-"AI template" stance: no marketing hero, no noise/grain/glow, no exaggerated motion; enterprise-console density, clear hierarchy, Tonic UI v3 semantic alignment. Triggers (EN/zh): 定调子, 设计方向, 设计基调, 审美, 避免AI味, design direction, set the tone. Invoked by brief-to-variants; never writes components, CSS, or tokens.
summary: 定调子：反 AI 模板腔，企业控制台密度/层次，Tonic UI v3 语义对齐，输出 design-direction.md
order: 2
---

# design-director — 定调子（变体之前）

- 输入：`specs/<feature>/brief.md`（`status: ready`）、`docs/adr/<feature>-*.md`（已记录的架构/设计决策，必须遵循）
- 输出：`specs/<feature>/design-direction.md`——唯一调子文件，供 brief-to-variants 遵循、ui-audit-guidelines 作为审计基线
- 不做：不写组件/CSS、不改 `design/tokens.css`、不产出变体、不创建 `api/`

## 立场：反 AI 模板腔

| 不要（营销页 / 炫技） | 要（企业控制台） |
|---|---|
| 全屏 hero、三列 emoji 卡片、"Unlock the power of…" 文案 | 一屏内完成主任务；标题 ≤ 20 字；按钮是动词短语 |
| 噪点/颗粒、光斑辉光、玻璃拟态等装饰效果 | 用令牌表达的层次：留白、字重、分隔线、语义色点 |
| 视差、3D 翻转、滚动触发的大段动效、跑马灯 | ≤ 200ms 的状态切换过渡；`prefers-reduced-motion` 下关闭 |
| 渐变紫蓝主色、发光边框 | Tonic UI v3 语义色：primary / success / warning / danger |

## 步骤

1. 读 brief §1–§3 与 §7 Component Hints；读 `design/tokens.json` 可用令牌；读各 UI 包的 `tiers.json` 可用层级；若 brief `platforms` 含非 web 平台，读取 `references/platforms/<platform>.md` 追加平台专属基调词与层次规则（正文不堆细节）。
2. 推导 **5–8 个基调词**，每个附一句「在本功能意味着什么」，必须可度量（行高、一屏行数、反馈方式、信息优先级）。
3. 写 **禁止清单**：默认禁止（上表左列）+ 本功能追加（来自 brief 的 Out of scope / Decisions）。
4. 写 **Tonic 语义对齐表**：每个 UI 区域 → Tonic 组件/令牌 + Tier；Tier 2/3 只能引用 `tiers.json` 已登记组件。
5. 写 **层次与密度规则**：信息优先级、间距刻度（4/8/12/16/24）、表格/表单密度、数字列 `tabular-nums`。
6. 写 **动效与反馈**：时长上限、触发场景、减少动效策略。
7. 自检：`node scripts/skill-output-check.mjs design-direction --feature <feature>` 通过。

## 自检清单

- [ ] 基调词 5–8 个，没有「高级感 / 大气 / 科技感」这类不可度量词
- [ ] 禁止清单 ≥ 3 条；基调词、层次、动效章节中没有「要求使用」被禁止的效果
- [ ] 对齐表中每个 Tier 2/3 组件都在 `tiers.json` 中有同层级登记
- [ ] 只引用令牌名，没有硬编码颜色/间距

<STOP>
写完 design-direction.md 并通过自检后停止。不要开始画变体。
最后一句固定为：「调子已定：specs/<feature>/design-direction.md，回复“继续”由 brief-to-variants 出变体」。
</STOP>

按需参考：`references/tone-rules.md`（默认禁止清单与替代方案）· `references/tonic-semantics.md`（Tonic UI v3 语义映射）· `references/template.md`（文档模板）
