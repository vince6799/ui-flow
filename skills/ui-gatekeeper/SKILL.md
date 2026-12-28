---
name: ui-gatekeeper
description: Human-approval gate for UI variants. Generates the acceptance checklist from brief acceptance criteria, attaches preview/screenshot evidence, verifies isolation rules (no bare antd imports, no unregistered tier fallback, no api/ files), then prints the exact approve or reject commands for a HUMAN to run and confirms the recorded state in specs/<feature>/gate.json. On rejection it verifies ui_approved was reset and stale api/ artifacts were purged, then hands back to brief-to-variants. The agent must NEVER approve, reject, or set UI_FLOW_HUMAN_CONFIRM itself. Triggers (EN/zh): 验收, 审批 UI, 提交审批, gate check, 打回, reject variant, run the gate, ready for review. Not for API integration.
summary: 人工验收门禁：生成 checklist、挂载截图证据、打印 approve/reject 命令交人工执行、确认落盘
order: 5
---

# ui-gatekeeper — 人工验收门禁

你是 **记录员与核验员**，不是审批人。所有 approve / reject 都由人在终端执行。

- 输入：`specs/<feature>/brief.md`、`variants.json`、`previews/`
- 输出：填写完整的 `specs/<feature>/checklist.md`（证据列填好，PASS/FAIL 留给人工）、人工执行后的 `gate.json` 状态确认

## 硬约束

- **绝不**运行 `gate.mjs approve` / `reject` / `reintegrate`；**绝不**设置 `UI_FLOW_HUMAN_CONFIRM=yes`。
- 只写 `specs/<feature>/**`；不碰 `features/`、`api/`、`brief.md`、`packages/ui/`。
- `gate.mjs status` 不是 `ui_ready` 时：停止并说明原因（`draft` → 先跑 brief-to-variants；`ui_approved` → 直接进入 api-integrator）。

## 流程

### 1. 机械核验（结果写入 checklist §2–§3）

```bash
node scripts/gate.mjs status --feature <feature>          # 期望 state=ui_ready
node scripts/scan-imports.mjs                             # 无裸导入
node scripts/check-tiers.mjs                              # 降级已登记
test ! -d features/<feature>/api && echo "no api/ dir"    # 变体阶段不得有 api/
node scripts/skill-output-check.mjs audit-report --feature <feature>   # 审计契约通过
node scripts/check-adr.mjs                                 # feature ADR 存在且格式/索引有效
```

**工作流遵循 ADR**：呈审前确认 `docs/adr/<feature>-*.md` 存在并列入 checklist；`approve` 要求该 feature 的所有 ADR 为 `accepted`。Agent 只能起草 `proposed`；由**人工**审阅 ADR 后执行：

```bash
node scripts/check-adr.mjs --accept <feature>-0001 --by <你的姓名>   # 终端交互确认，Agent 不得执行
```

**呈审前必须调用 `ui-audit-guidelines`**（或读取已有的 `specs/<feature>/audit-report.json`）：以 `design-direction.md` 为基线，产出 `audit-report.json` + `audit-report.md`。审计只报告不改 DOM。

- `blocker_count > 0` → 在 checklist 标注阻塞项并建议人工 `reject`；`approve` 会被门禁拒绝，除非人工加 `--waive-audit "<原因≥8字>"`（写入 `approvals[].audit_waiver`）。
- `audit-report` 缺失或未通过契约 → 不能进入呈审。

任一机械核验失败 → 在 checklist 标注 FAIL，并直接进入「打回」话术（仍由人工执行命令）。

### 2. 生成验收清单

- 从 `brief.md §4` 的每条 AC 生成 `checklist.md §1` 的一行，并把能证明该 AC 的截图路径填入「截图」列
- §0 填变体 ID、代码路径、四态截图路径
- 不替人工勾选 PASS / FAIL

### 3. 呈审（原样输出给用户）

- 按平台分组呈现清单与截图；D3=B 拆 feature 时标明「已审批平台 / 待审批平台」（对照各 `specs/<feature>-<platform>/gate.json` 的 state）。

```
请人工审阅变体（specs/<feature>/previews/）：
  V1  empty/loading/error/success
  V2  empty/loading/error/success
验收清单：specs/<feature>/checklist.md

通过 → 在终端执行（需 audit 0 blocker；若有 blocker 需人工加 --waive-audit "<原因≥8字>"；`--platform` 必须与变体平台一致；feature ADR 全部 accepted，否则先由人工 `check-adr.mjs --accept <id> --by <姓名>`）：
  node scripts/gate.mjs approve --feature <feature> --by <你的姓名> --variant V2 --platform <platform> --checklist specs/<feature>/checklist.md
打回 → 在终端执行：
  node scripts/gate.mjs reject --feature <feature> --by <你的姓名> --reason "<原因，≥8 字>" --purge
```

### 4. 落盘确认（人工执行后）

```bash
node scripts/gate.mjs status --feature <feature>
```

- `ui_approved: true` → 回复「审批已记录（variant Vn），可进入 api-integrator」，然后停止。
- 被打回 → 核对 `gate.json`：`ui_approved=false`、`approved_variant=null`、`api_integration=null`；若此前是 `api_integrated`，列出已被 `--purge` 清理的文件。回复「已打回，state=draft；请重新运行 brief-to-variants（新变体从 V<next> 开始）」，然后停止。

<STOP>
输出呈审话术后立即停止，等待人工在终端执行命令。
任何情况下都不要代替人工审批或打回，也不要“预判”审批结果继续后续步骤。
</STOP>

按需参考：`references/approval-sop.md`（打回 / 重跑 / 撤销审批 SOP）· `references/evidence.md`（截图与证据规范）
