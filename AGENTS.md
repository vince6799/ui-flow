# AGENTS.md — ui-flow

> 本文件由 `node scripts/sync-agents.mjs` 生成，请勿手改；修改 `skills/*/SKILL.md` 后重新生成。
> 协议权威定义：`specs/README.md`。

## 技能索引（按工作流顺序）

| 顺序 | Skill | 用途 | 入口 |
|------|-------|------|------|
| 1 | `brief-griller` | 需求拷问 → specs/<feature>/brief.md：草稿先行、ASSUMPTION 标记、最多 2 轮选择题、超轮自动降级 | `skills/brief-griller/SKILL.md` |
| 2 | `design-director` | 定调子：反 AI 模板腔，企业控制台密度/层次，Tonic UI v3 语义对齐，输出 design-direction.md | `skills/design-director/SKILL.md` |
| 3 | `brief-to-variants` | 只读 brief → 2–3 个 UI 变体（四态 Mock + 截图 + variants.json），gate → ui_ready 后暂停 | `skills/brief-to-variants/SKILL.md` |
| 4 | `ui-audit-guidelines` | 门禁前交互与可访问性审计：对齐/等宽数字/三态/按钮文案/对比度/键盘，只出报告与阻塞项，不改 DOM | `skills/ui-audit-guidelines/SKILL.md` |
| 5 | `ui-gatekeeper` | 人工验收门禁：生成 checklist、挂载截图证据、打印 approve/reject 命令交人工执行、确认落盘 | `skills/ui-gatekeeper/SKILL.md` |
| 6 | `api-integrator` | 审批后接入 API：门禁强校验、OpenAPI→DTO 映射、DOM 锁、冲突上报、gate → api_integrated | `skills/api-integrator/SKILL.md` |

## 任何 Agent 都必须遵守的硬规则

0. 本仓库（执行 UI 开发的仓库）必须已通过 `npx github:vince6799/ui-flow init` 初始化（`ui-flow.config.json` 与 `skills/` 存在）。未初始化时不要执行任何 ui-flow Skill，先把初始化命令打印给用户。
1. `features/**` 只能从 `@ui-flow/ui` 导入 UI 组件，禁止直接导入 `antd`、`@ant-design/*`、`@tonic-ui/*`。
2. 在 `specs/<feature>/gate.json` 的 `ui_approved` 为 `true` 之前，**不得**创建或修改任何 `api/` 目录下的文件。
3. 永远不要自己执行 `node scripts/gate.mjs approve|reject|reintegrate`；把命令打印给人工执行。
4. 不要在功能分支上修改 `packages/ui/**` 与 `design/tokens.css`；需要时停下来上报。
5. 每个 Skill 的 `SKILL.md` 末尾都有 `<STOP>` 块，读到即停止，等待人工输入。
6. 平台以 `ui-flow.config.json#enabledPlatforms` 为准；`platformTasks` 中 `pending` 的待办平台只能由**用户确认**后执行 `ui-flow platforms start <p>` 开始，Agent 不得自行 `start`/启用平台。
7. 不得读取/复用 `ui-flow serve` 的会话 token，不得直接调用审批 API；Web 审批只能由人在页面确认（勾选“我已人工审阅”）后提交。
8. 架构性变更（协议/Schema、状态机、门禁与边界规则、Tier 规则、平台栈、令牌、Skill 契约、CI 架构、门户安全模型）**必须先写 ADR**（`docs/adr/<feature>-NNNN-*.md`，编号带 feature 前缀，Proposed → 人工评审 Accepted → 实现）；Agent 只能起草 Proposed，不得自评/自行设置 Accepted（deciders 不得为 Agent 名）；详见 `docs/adr/README.md`。
9. **工作流开发过程中同样遵循 ADR**：功能开发中的架构/设计决策写成 `docs/adr/<feature>-NNNN-<slug>.md`（编号前缀 = 具体 feature 名，状态 proposed）；`gate ready` 要求存在该 feature ADR，`approve`/`integrate` 要求全部 accepted；Accepted 只能由人工执行 `node scripts/check-adr.mjs --accept <id> --by <姓名>` 设置。

## 本地校验

```bash
npm run check                       # brief · gate · 裸导入 · 降级登记
node scripts/check-boundaries.mjs --base main   # 变更边界与 API 门禁
```
