## 变更说明

<!-- 做了什么、为什么。关联 issue / PLAN 里程碑。 -->

## ADR（架构决策记录）

- [ ] 本 PR 包含架构性变更（协议/Schema、状态机、门禁与边界规则、Tier 规则、平台栈、令牌、Skill 契约、CI 架构、门户安全模型等）→ 已新增/更新 ADR 并链接：`docs/adr/<feature>-<NNNN>-<slug>.md`（如 `gate-0002`）（状态 reviewed → accepted 由人工评审设置）
- [ ] 本 PR 无架构性影响 → 已添加标签 `adr-not-needed` 并在下方说明理由

ADR 链接 / 豁免理由：<!-- 例：ADR-0009；或：仅文档 typo -->

## 自检

- [ ] `npm run check`（brief · gate · imports · tiers · platforms · tokens · init · scope · outputs · adr）
- [ ] `npm test`
- [ ] 如修改了 `skills/*/SKILL.md`：已运行 `node scripts/sync-agents.mjs`
- [ ] 如涉及人工审批记录：审批由人工执行（Agent 未自行 approve）
