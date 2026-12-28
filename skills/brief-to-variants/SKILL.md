---
name: brief-to-variants
description: Read specs/<feature>/brief.md as a READ-ONLY contract (must be status=ready) and produce 2–3 genuinely different UI variants under features/<feature>/ui/V<n>, each with mandatory four-state mocks (empty/loading/error/success) and screenshots, built ONLY from @ui-flow/ui components. Registers variants in specs/<feature>/variants.json, moves gate.json to ui_ready, then STOPS before any human approval or API work. Hard-forbidden zones (api/, packages/ui/, design/tokens.css, bare antd imports) are blocked. Triggers (EN/zh): 出变体, 生成 UI 变体, 做 mock, 变体设计, generate variants, mock the UI, design options. Never writes api/ and never self-approves.
summary: 只读 brief → 2–3 个 UI 变体（四态 Mock + 截图 + variants.json），gate → ui_ready 后暂停
order: 3
---

# brief-to-variants — brief → 多变体（纯 Mock）

- 输入：`specs/<feature>/brief.md`（**只读契约**，`status: ready`）· `docs/adr/<feature>-*.md`（feature ADR 决策）
- 输出：
  - `features/<feature>/ui/<platform>/V1`、`V2`（可选 `V3`）—— 可独立预览的 Mock 页面（v2.0：按平台分目录；平台来自 brief `platforms`）
  - `specs/<feature>/previews/<platform>/V<n>-{empty,loading,error,success}.png`
  - `specs/<feature>/variants.json`（模板 `specs/_templates/variants.json`）
  - `specs/<feature>/checklist.md`（模板 `specs/_templates/checklist.md`，供人工填写）
  - `specs/<feature>/needs-components.md`（仅当 Tier 1 无法满足时）

## 前置检查（任一失败 → 停止并报告，不要绕过）

```bash
node scripts/brief-lint.mjs specs/<feature>/brief.md      # 通过且 status=ready
node scripts/gate.mjs status --feature <feature>          # state=draft（打回后也是 draft）
node scripts/check-tiers.mjs                              # tiers.json 合法
node scripts/skill-output-check.mjs design-direction --feature <feature>   # 调子契约通过
```

**design-direction.md 是变体的唯一调子契约**：不存在或未通过契约 → 先调用 `design-director` 生成 `specs/<feature>/design-direction.md`（不要跳过）。
变体必须逐条遵守其 §2 禁止清单，并以 §3 的 Tonic 语义对齐表选组件层级。

## 硬禁区（触碰即失败，CI 会拦截）

| 禁区 | 原因 |
|------|------|
| 创建/修改 `api/**`、`features/<feature>/api/**` | 门禁：`ui_approved` 必须为 true |
| 修改 `packages/ui/**`、`design/tokens.css` | 业务 PR 禁止夹带基础设施变更 |
| `features/**` 直接导入 `antd` / `@ant-design/*` / `@tonic-ui/*` | 只能从 `@ui-flow/ui` 导入 |
| 发起真实网络请求 | 变体阶段一律本地 Mock |
| 修改 `brief.md` | brief 是契约，变更需回到 brief-griller |

需要新组件时：写 `specs/<feature>/needs-components.md`（组件名、用途、为何 Tier 1 不够、建议层级），**停止并上报**，不要自行降级到 AntD/自建。

## 变体设计要求

- 2–3 个变体，必须在 **信息密度 / 导航方式 / 关键交互** 至少一个维度有实质差异；换色、换间距不算变体。
- 每个 brief 声明的平台至少 1 个变体（`variant.platform` 必须属于 `platforms`）；跨平台共享代码放 `features/<feature>/ui/_shared/`。
- 每个变体 **必须** 实现 empty / loading / error / success 四态，并各截一张图；缺任一张 `gate.mjs ready` 会拒绝。
- brief §4 的每条 AC 必须能在某个变体中找到落点；差异写进 `variants.json[].notes`。
- 只用 Tier 1（Tonic UI v3）组件；`packages/ui/tiers.json` 已登记的 Tier 2/3 组件经 `@ui-flow/ui` 入口使用也可以。

## 流程

1. 读 brief，列出 AC 与 Component Hints。
2. 设计变体方案：每个变体一行「ID · 标题 · 一句话差异」。
3. 逐个实现到 `features/<feature>/ui/V<n>/index.tsx`，附 `README.md`（如何预览、四态如何触发）。
4. 用本地 Mock 驱动四态并截图到 `specs/<feature>/previews/<platform>/`；截图计划与校验：`node scripts/capture-previews.mjs --feature <feature> --print` / `--check`（web=Playwright；桌面=tauri-driver；Android/iOS=Detox + adb/simctl；见 `docs/ui-flow/platforms/*.md`）。
5. 生成 `variants.json`、`checklist.md`（AC 行先填好，PASS/FAIL 留空给人工）。
6. `node scripts/scan-imports.mjs` 必须通过。
7. `node scripts/gate.mjs ready --feature <feature> --variants specs/<feature>/variants.json` → `ui_ready`（会重新校验 brief 与 design-direction 契约，任一失败即拒绝）。

## 终止条件：输出后暂停

第 7 步成功后 **立即停止**。不要：
- 自行审批或运行 `gate.mjs approve` / `reject`
- 创建 `api/`、接入接口、「顺手」处理数据层
- 修改 brief.md、design-direction.md、packages/ui、tokens.css

<STOP>
输出变体对照表（V1/V2/V3 · 四态截图路径 · 一句话差异）后停止，等待人工审阅。
最后一句固定为：「变体已就绪（state=ui_ready）。请人工审阅截图后执行 approve 或 reject；审批通过后回复“继续”进入 api-integrator」。
</STOP>

按需参考：`references/four-states.md` · `references/variant-rules.md`
