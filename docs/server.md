# Server Web 页面（`ui-flow serve`）—— review UI + approve/reject

M10 交付：不依赖任何第三方包（只用 Node 内置模块），默认只监听本机 `127.0.0.1`，提供一个单页工作流门户，用于**人工 review 变体并完成 approve / reject**。

## 启动

```bash
# 在已初始化的 UI 开发仓库根目录
cd /path/to/your-ui-repo
ui-flow serve                      # 默认 http://127.0.0.1:4173
ui-flow serve --port 4174 --root . // 指定端口 / 仓库
node scripts/server.mjs            # 等价（已克隆工具包时）
```

启动后终端会打印：
- 访问地址 `http://127.0.0.1:<port>`
- **一次性会话 token**（随机 48 位 hex，仅本次进程有效；请勿提供给 Agent）

在页面输入 token 后即可使用。`Ctrl+C` 停止服务。

选项：

| 选项 | 说明 |
|------|------|
| `--port <n>` | 端口，默认 4173；`0` 自动分配 |
| `--host <addr>` | 默认 `127.0.0.1`。设为 `0.0.0.0` 等非回环地址会打印风险警告（局域网可访问，token 仍必需，仅建议在受信网络临时使用） |
| `--root <repo>` / `--target <dir>` | 目标仓库（默认当前目录，git 子目录自动提升到仓库根） |

## 页面能做什么

| 区域 | 内容 |
|------|------|
| 首页 Feature 列表 | `state` 徽标 · `platforms` · `已批 Vn` · `N blocker` · 待确认平台任务（`platformTasks` pending） |
| 变体与四态截图 | 每个变体（`id · title · platform`）展示 empty / loading / error / success 四态截图缩略图，点击新标签打开大图并排对照；截图缺失会标红提示 |
| 本地预览入口 | 若 `ui-flow.config.json#platforms.<p>.devUrl` 配置了dev server 地址模板（默认 web/桌面 `http://127.0.0.1:5173/?state={state}`），变体卡片显示「本地预览（success 态）」链接（需本地 dev server 已启动） |
| 审计报告 | blocker 横幅（0 则显示通过）· `items[]` 表（ID/严重级/分类/testid/发现/建议）· `checks[]` 逐项结果 · baseline/variant/时间 |
| 契约状态 | `brief` / `design-direction` / `audit-report` 三项契约是否通过 |
| 人工审批面板 | **Approve**：选变体、备注、有 blocker 时必须填豁免原因（≥8 字）、勾选「我已人工审阅」；**Reject**：原因（≥8 字）、可选变体、可选 `--purge`、勾选「我已人工审阅」。提交后实时刷新 `gate.json` 与列表 |
| 原文阅读 | `brief.md` · `design-direction.md` 只读展示；`checklist.md` **逐项展示**（复选框仅页面本地状态，不写回文件；PASS/FAIL 由人在审批时确认） |

**只做「读 + 审批写」**：页面不提供修改业务代码、组件、`tokens`、brief、跳过门禁的入口。

## 安全模型（防 Agent 自助审批）

1. **仅本机监听**：默认 `127.0.0.1`；非回环地址需显式 `--host` 且打印风险警告。
2. **一次性 token**：进程启动时随机生成并只在终端打印一次；所有 `/api/*` 需要 `X-Ui-Flow-Token`（或 `Authorization: Bearer`）；预览图片可用 `?token=`。
3. **CSRF + 同源**：写操作必须带 `X-CSRF-Token`（从 `GET /api/session` 获取，页面自动携带），且 `Origin` 若存在必须与 Host 同源；响应不带 CORS 头，跨站无法读取/提交。
4. **人工确认字段**：approve / reject 请求体必须带 `confirm: "human-reviewed"`（页面上「我已人工审阅」勾选），否则 403 `HUMAN_CONFIRM_REQUIRED`。
5. **AGENTS 硬规则第 7 条**：Agent 不得读取/复用 token，不得直接调用审批 API；Web 审批只能由人在页面确认后提交。
6. **CI 复核**：`gate.json` 仍通过 `replayHistory` 校验 + Agent 名黑名单；审批记录带 `source: "web"` 便于审计。
7. **写边界**：server 仅写 `specs/<feature>/gate.json`（以及 `--purge` 时删除已登记的 `api/` 产物）；其它路径一律只读。

## API 一览

所有 `/api/*` 需 `X-Ui-Flow-Token`；所有 `POST` 需 `X-CSRF-Token`，且 `Content-Type: application/json`。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/session` | `{ csrf, enabledPlatforms, platformTasks }` |
| GET | `/api/features` | feature 摘要列表 |
| GET | `/api/features/:feature` | 详情：gate / brief / designDirection / checklist / auditReport / checks / variants(含 previewUrls) |
| GET | `/previews/:feature/:path?token=` | 四态截图（png/jpg/jpeg/webp，防路径穿越） |
| POST | `/api/features/:feature/approve` | body `{ by, variant, confirm: "human-reviewed", comment?, waive_audit? }` |
| POST | `/api/features/:feature/reject` | body `{ by, reason(≥8 字), confirm: "human-reviewed", variant?, purge? }` |

状态码：

| 码 | 场景 |
|----|------|
| 401 | 缺少/错误 token |
| 403 | 缺 CSRF（`CSRF_REQUIRED`）/ 跨源（`BAD_ORIGIN`）/ 缺人工确认（`HUMAN_CONFIRM_REQUIRED`）/ Agent 名（`AGENT_NAME_REJECTED`） |
| 400 | 缺姓名/变体；`audit-report` 未通过契约（`AUDIT_CONTRACT`）；有 blocker 未填 waiver（`AUDIT_BLOCKERS`）；waiver 过短（`WAIVER_REASON_TOO_SHORT`）；reject 原因过短（`REASON_TOO_SHORT`） |
| 404 | feature/gate/变体不存在 |
| 409 | 状态冲突（`ILLEGAL_TRANSITION`，如并发/重复 approve），刷新后重试 |
| 415 | 预览文件非图片 |

## M12 扩展 API（完整操作台后端）

> 实现细节与决策见 `docs/adr/portal-0002-full-operation-console.md`。所有端点沿用 token + CSRF + 同源校验；人工动作（`adr/accept`、`approve`、`reject`）必须带 `confirm: "human-reviewed"` 与人工姓名；Job 执行器子进程不继承会话 token。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/skills` | 6 个 allowlist Skill（name/summary/order） |
| POST | `/api/features` | `{feature, platforms}` → `gate init` + brief 平台写入（slug/平台启用/重复校验） |
| GET | `/api/features/:f/flow` | 节点流程图数据（nodes/edges/loops/adrs/nextActions/activeJobs） |
| GET | `/api/features/:f/history?node=` | 节点操作历史（gate.history/approvals/rejections/waiver/ADR/Job 归并） |
| GET | `/api/features/:f/conversations?node=` | AI 对话历史（读取 `runs/<node>/*.json`，脱敏） |
| PUT | `/api/features/:f/docs/:doc` | 写 `brief.md`/`design-direction.md`/`audit-report.json`/`checklist.md`，返回 lint/契约校验 |
| POST | `/api/features/:f/jobs` | `{action:"skill", skill, input}` 或 `{action:"ready"/"previews-check"/"capture-run"/"adr-sync-index"/"integrate", platform?}` → `202 {job}` |
| GET / POST | `/api/features/:f/jobs` / `/api/jobs/:id` / `/api/jobs/:id/stream`（SSE）/ `/api/jobs/:id/cancel` | Job 列表 / 单查 / SSE 流 / 取消 |
| POST | `/api/features/:f/previews` | `{platform, variant, state, data_base64}`（仅 PNG、≤5MB、服务端构造路径） |
| POST | `/api/features/:f/adr/accept` | `{id, by, confirm}` 人工 accept（复用 `acceptAdr`） |
| POST | `/api/features/:f/integrate` | `{integration}`：写 `api-integration.json` 并复跑 `gate integrate`（仅 `ui_approved`） |

Job 允许的 action 为 allowlist；未知 action / 未枚举 skill / 越界路径 / 非 PNG 上传均被拒绝。Job 记录持久化在 `specs/<feature>/runs/<node>/<jobId>.json`（含 prompt/messages/stdout/stderr/exitCode/status/actor/source），写入与返回前脱敏。

## 与 CLI 等价

`ui-flow serve` 与 `ui-flow-gate approve|reject` 共用 `scripts/lib/approve.mjs`（内部调用同一个 `scripts/lib/state-machine.mjs`）：

- 写入的 `gate.json` 字段逐项一致：`approvals[].by/role/variant_id/platform/checklist_ref/audit_waiver/source`、`rejections[]`、`history[]` 等；唯一差别是 `source`（`web` / `cli`）
- 权限校验一致：audit 契约、blocker 与 waiver、原因长度、Agent 名黑名单、人工确认
- 同一 feature 并发写入由 server 侧串行锁排队；第二个冲突请求返回 409

## 测试

```bash
node --test tests/server.test.mjs      # 6 个用例：静态页、鉴权/预览穿越、防绕过/字段一致、blocker waiver、reject+purge、并发串行化
```
