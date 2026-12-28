---
adr: "contracts-0001"
title: "输出契约（design-direction / audit-report）与 waiver"
status: accepted
date: 2025-01-03
deciders: [vince6799]
related: [v1.1, M1, M2]
retrospective: true
---

# ADR-0006：输出契约（design-direction / audit-report）与 waiver

## 背景与问题

评审与审计需要机读产物；审计 Skill 存在越权修改 DOM 的风险；有阻塞项但业务需要按时合并时需要可审计的人工豁免通道。

## 约束

- 契约须零依赖校验并可 CI 强制；
- 审计报告不得包含可直接应用的修改内容；
- 豁免须人工显式操作并写入 `gate.json`。

## 候选方案

### 方案 A：两份 JSON/MD 契约 + forbidden:n 覆盖 + `approve` 前校验 + `--waive-audit`（已采纳）

- 说明：`design-direction.md` 五章节（基调词 5–8、禁止清单 ≥3、对齐表 Tier 联动）；`audit-report.json` 8 分类 + 平台分类 + `forbidden:n` 覆盖、禁止 `patch/diff/changes/fix/dom/css` 字段；`gate.mjs ready` 校验调子、`approve` 校验审计且 blocker 需人工 waiver（≥8 字，写 `approvals[].audit_waiver`）；`ui-flow-check` 增加 `outputs` 步骤。
- 优点：评审有据可依；越权修改被契约阻止；豁免留痕。
- 缺点：产出文档成本；`ready`/`approve` 多两道检查。

### 方案 B：仅靠人工评审截图与清单，不做机读契约（被拒）

- 说明：审计报告自由文本，不做校验。
- 优点：无额外产物。
- 缺点：无法自动阻止越权改 DOM、blocker 无强制处理、跨 Agent 输出不可比。
- 被拒原因：无法满足「审计零越界」与「跨 Agent 一致性」验收标准。

## 决策

采用方案 A：`scripts/lib/contracts.mjs` + `scripts/skill-output-check.mjs`；`brief-to-variants` 依赖 design-direction 契约，`ui-gatekeeper` 依赖 audit-report 契约；`gate.mjs approve` 强制 audit 0 blocker 或人工 `--waive-audit`。

## 后果

### 正面

- 门槛前移，approve 时无需人工核对无数细节；
- 审计只读边界由契约字段白名单保证；
- 三 Agent 输出可 3×3 交叉校验。

### 负面 / 风险

- 契约升级需兼容设计（新增字段为次版本）；
- waiver 机制可能被滥用（需 ≥8 字理由 + 人工记录 + CI 复核）。

## 迁移与兼容

新增输出不破坏旧资产：`draft` 功能无需 design-direction/audit-report；`ui_ready` 起要求 design-direction，`ui_approved` 起要求 audit-report（`outputs` 步骤按 state 检查）。

## 回滚

回退可移除 `gate.mjs` 中的契约检查与 `outputs` 步骤（需新 ADR）；已产生的输出文件保留无害。
