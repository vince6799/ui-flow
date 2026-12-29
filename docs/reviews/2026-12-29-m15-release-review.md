# M15 / v3.0.0 发布评审记录（2026-12-29）

## 1. 范围

M15.1 Web 控制台（React+Vite + FastAPI 静态托管 + events/SSE/artifacts API + M12 审阅台并入）；M15.2 CLI 对等（`code-agent` 全命令组 + 包装脚本）；M15.3 平台 E2E（后端全链路 + Chrome CDP UI 冒烟）、安全回归、文档与 v3.0.0 发布。

## 2. 验收结果（本地/CI）

| 检查 | 结果 |
|------|------|
| `npm run check` | 全部通过（brief/gate/imports/tiers/platforms/tokens/init/scope/outputs/adr 15 篇） |
| `npm test`（Node 单元 + 平台 E2E） | **117 passed**（含 `tests/platform-e2e.test.mjs`：后端全链路 + SSE + React SPA + Chrome CDP UI；无 Chrome 时 UI 段跳过） |
| `PYTHONPATH=backend python3 -m pytest backend/tests -q` | **35 passed**（M13–M15：内核/沙箱/Task/API/CLI/full-dev S0–S10/M15.1 支撑 API/M15.2 CLI/M15.3 安全） |
| 前端构建 | `npm ci --prefix frontend && npm run build --prefix frontend` 成功（`frontend/dist`） |
| E2E 全链路 | 新建项目（local_dir 必填）→ 需求 → 调研 → Grill（≤5 轮）→ ADR 三域 + 人工 Accept（Agent 名拒绝）→ 下一步决定 → Spec → 自动 Review → **人工意见归类 adr-impacting → ADR 重开 + stale** → 重新 Accept + Spec v2 + 自动 Review → 人工 Approve → Coding Plan → TDD Build（red/green commit 证据）→ Code Review blocker → fix 重跑测试绿 → Review clean → 报告（Unresolved Issues）→ 人工验收全部通过；事件/SSE/React 根路由断言通过 |
| Chrome CDP UI 冒烟 | 登录页人工输入 token → Projects/需求工作台（流程图 + 节点侧边栏 操作历史/AI 对话/产物契约）→ ui-flow Pack 审阅台 + Settings + 运行日志 SSE 页面全部渲染通过 |
| 安全回归 | 401（无/错 token，含 SSE query token 拒绝）、403（缺/错 CSRF、跨站 Origin）、HUMAN_CONFIRM_REQUIRED、AGENT_NAME_REJECTED（claude/codex/AGENT/gpt-4/pi，API 与服务层）、HUMAN_NAME_MISSING、沙箱穿越/绝对路径/符号链接逃逸/白名单外写入/元字符/非白名单命令/git push 拒绝、env 不含 API Key/会话 token；全部通过 |

## 3. 遗留/待人工

- `docs/adr/platform-0002-platform-web-frontend.md` 当前为 **Proposed**（Agent 仅起草，deciders `pending-review`），按 ADR 流程应由人工评审后执行 `node scripts/check-adr.mjs --accept platform-0002 --by <人工姓名>` 置为 Accepted；本次未自评 Accepted。
- v3.0.0 版本号已更新：根 `package.json`、`backend/app/__init__.py`、`backend/pyproject.toml`（含 `pyyaml` 依赖）、`.claude-plugin/plugin.json`。
- 旧 `ui-flow` pack（2.x）保持兼容：Node 既有测试（含 web-portal-e2e/server-console/jobs）全部通过；`docs/migration-v3.md` 提供迁移与回滚说明。
- 已知限制：Node E2E 的 Chrome CDP 段在无 Chrome 的 CI runner 自动跳过（API 全链路始终执行）；前端无自动化组件单测（由 Vite 构建 + E2E UI 冒烟覆盖）。

## 4. 参考 spec 对照

| spec 要求 | 实现 | 验证 |
|-----------|------|------|
| 需求→调研→GrillMe ≤5 轮/7 维度/≤5 选择题/可 skip | `full_dev.py` S0–S2 | m14_1 + E2E |
| ADR 分域（前端 UI/后端 UI/API）Proposed + 人工 Approve | S3 + accept_adr | m14_1 + E2E |
| Spec 自动 Review↔修复（≤3 轮/超轮升级） | S5 + code review 同类 | m14_2 + E2E |
| 人工 Review 归类（adr-impacting 回 ADR 重开 + 下游 stale；spec-only 修订） | S6 `confirm_human_spec_review` | m14_2 + E2E |
| 人工 Spec Approve 锁定 version/approved_at | S7 `approve_spec` | m14_2 + E2E |
| TDD：先失败 case → 代码 → 全绿；机读 red/green 证据；测试冻结 | `run_tdd_task` | m14_3 + E2E |
| Code Review 每轮全新 Sub-Agent；修复后测试保持绿 | `build.code_review/fix_code_review` | m14_3 + E2E |
| 开发报告 `docs/reports/` 含 commit/Review/测试/Unresolved Issues 表 | `generate_report` | m14_3 + E2E |
| 人工最终验收 | `accept_requirement`（unresolved 需 waive） | m14_3 + E2E + CLI |
| Web 六页面 + 流程图/侧边栏 + pack 审阅台 | `frontend/` + 静态托管 | 构建 + Chrome CDP E2E |
| CLI 与 Web 对等 + 旧 CLI 保留 | `cli.py` + `code-agent.mjs` | m15_2 + platform-cli |
| 安全：沙箱越界/shell 白名单/token 隔离/Agent 不能人工审批 | 双重校验 + 安全回归 | m15_security + m13_2 |
