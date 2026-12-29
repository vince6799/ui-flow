# Code Agent Platform v3.0.0（Web + CLI）使用说明

> 参考 spec：`code-agent-studio/docs/specs/2026-12-04-explore-code-agent-workflow-spec.md`；ADR：`docs/adr/adr-0005-code-agent-platform.md`（技术栈 A）、`docs/adr/platform-0002-platform-web-frontend.md`（Web 控制台，Proposed 待人工评审）。
> UI 开发工作流已降级为平台的 `ui-flow pack`；原有 `skills/`、`scripts/`、`web/` 与全部 Node 测试继续保留，旧文档（`docs/getting-started.md`、`docs/server.md` 等）仍适用于 UI pack。

## 1. 架构与目录

| 模块 | 路径 | 说明 |
|------|------|------|
| 平台内核 | `backend/app/` | Python 3.12 + FastAPI + SQLite；token + CSRF + 同源；LLM profile + 本机 secrets.json(600)；Sandbox/GitOps/AgentLoop/TaskScheduler；full-dev（`full_dev.py`）与 TDD Build/Code Review/Report（`build.py`） |
| Web 控制台 | `frontend/` | React 18 + Vite 5 六页面；构建产物由 FastAPI 托管（`frontend/dist`） |
| CLI | `backend/app/cli.py` + `scripts/code-agent.mjs` | `code-agent` 与 Web 能力对等；未安装包可用 `node scripts/code-agent.mjs` |
| ui-flow pack | `skills/` `scripts/` `specs/` `packages/ui*` `design/` `web/` | 旧 UI 工作流（6 Skill / gate / 组件隔离 / tokens / M10+M12 审阅台）保持不变 |
| 数据 | `<data_dir>/studio.sqlite` | 默认 `~/.code-agent-studio`，`CODE_AGENT_DATA_DIR` 覆盖；文档产物写入目标仓库 `docs/`（requirements/research/grill/adr/spec/coding-plan/review/reports） |
| Git | 目标仓库 `local_dir` | 每 Task 分支 `task/<id>` + worktree `.worktrees/<id>`；仅本地 commit，不自动 pull/push；`remote_url` 仅设置 `origin` |
| CI | `.github/workflows/ui-gatekeeper.yml` | 静态/门禁/ADR/边界 + 前端构建 + Node 单元 + 平台 E2E + 后端 pytest |

## 2. 快速开始

```bash
# 依赖
python3 -m pip install -r backend/requirements-dev.txt
cd frontend && npm ci && npm run build && cd ..

# 启动平台（仅本机 127.0.0.1；终端打印一次性会话 token，请勿交给 Agent）
PYTHONPATH=backend python3 -m app.cli serve --port 8000
# 或：node scripts/code-agent.mjs serve --port 8000

# 浏览器打开 http://127.0.0.1:8000 ，输入终端 token
```

前端开发模式：`cd frontend && npm run dev`（5173，`/api` 代理到 8000）。

## 3. full-dev 全流程（S0–S10）与门禁

```
需求/调研(S0–S1) → GrillMe 7 维度≤5轮(S2) → ADR 三域 Proposed(S3)
  → 人工 ADR Approve(全部 accepted)
  → 人工下一步决定 → Spec PRD/HLD/LLD(S4) → 自动 Review↔修复≤3轮/超轮升级(S5)
  → 人工 Review 意见 → Agent 归类建议 + 人工确认(S6)：
       spec-only → 修订 Spec 重走自动 Review
       adr-impacting → 全部 ADR 重开 Proposed + 清 adr/spec 审批 + stale=1 + 下游 stale 事件
  → 人工重新 Accept ADR → 重新生成 Spec（版本递增）→ 最终人工 Spec Approve(S7)
  → Coding Plan YAML 依赖图(S8) → TDD Build（RED 仅写测试且测试必须失败→提交 red；冻结测试→GREEN 实现测试 exit 0 全绿→提交 green）
  → 全新 Sub-Agent Code Review↔修复≤3轮/超轮升级(S9，修后重跑测试必须 green)
  → 开发报告 docs/reports/<rid>.md（ADR/Spec 版本、Review 轮次、commit 列表、测试结果、Unresolved Issues 表）(S10)
  → 人工最终验收（waive_unresolved 处理未解决 blocker）
```

**人工与 Agent 边界**：`ADR Accept / 下一步决定 / 归类确认 / Spec Approve / 最终验收` 仅人工：`confirm:"human-reviewed"` + 人工姓名 `by` + 会话 token + CSRF；Agent 名黑名单拒绝（`AGENT_NAME_REJECTED`）；Sub-Agent 只报告不修改评审对象；git 仅调度器执行。

**机读门禁**：TDD `red_tests/green_tests` JSON 证据（必要时失败码 `TDD_RED_NOT_FAILING/TDD_NO_TESTS/TDD_GREEN_FAILED/TDD_NO_IMPL_FILES`）；Code Review 非法 findings 502；Spec/Code Review 连续 3 轮仍有 blocker → `*_escalated`；开发报告必含 `## Unresolved Issues` 表；验收有未解决项需 `waive_unresolved=true`。

## 4. Web 控制台

| 页面 | 关键能力 |
|------|----------|
| Projects | 新建项目（`local_dir` 必填绝对路径/git 根；GitHub 远端可选；LLM profile）、项目校验 |
| 需求工作台 | 需求新建+自动调研、全流程阶段操作、**流程图 + 点击节点侧边栏**（操作历史 / AI 对话评审历史 / 产物契约内容）、人工门禁「我已人工审阅」+ 人工姓名 |
| Task 看板 | Task 状态/依赖/files/分支、runs 的 RED/GREEN 机读证据与 commit |
| 运行日志 | 事件列表 + SSE 实时流（fetch 携带 `X-Platform-Token`，不使用 URL token） |
| ui-flow Pack 审阅台 | 嵌入/新标签打开目标仓库 `ui-flow serve --port 4173` 的 M12 门户（approve/reject/waiver/ADR accept/文档编辑/previews/jobs/integrate） |
| Settings | LLM profile 增查/连通性检查、并行上限、默认 profile |

## 5. CLI 对等

```bash
code-agent project|requirement|grill|adr|spec|plan|review|report|run|status|serve|settings ...
# 例：完整流程可由脚本驱动
code-agent project create --dir /path/to/app --json
code-agent requirement create --project <pid> --title "..." --json
code-agent grill questions <rid> --json
code-agent adr accept <rid> --adr fe-ui-0001 --by 张三 --confirm human-reviewed --json
code-agent spec approve <rid> --by 张三 --confirm human-reviewed --json
code-agent plan generate <rid> --json && code-agent plan start <rid> --json
code-agent review run <rid> --json && code-agent report generate <rid> --json
code-agent report accept <rid> --by 张三 --confirm human-reviewed --json
```
所有命令支持 `--data-dir`、`--json`；完整子命令见 `code-agent --help` 或 `backend/README.md`。

## 6. 安全模型

- 服务默认 `127.0.0.1`；除 `/api/health` 外全部需 `X-Platform-Token`/Bearer；写操作另需 `X-CSRF-Token` 且同源 `Origin`。
- SSE 仅接受 header token；错误 token/缺 CSRF/跨站 Origin 一律 401/403。
- 人工动作服务层与 HTTP 层双重校验 confirm + 人工姓名 + Agent 黑名单（`claude/codex/agent/gpt/llm/pi/...`）。
- 沙箱：files 白名单、路径穿越/绝对路径/符号链接逃逸拒绝、shell 白名单 + 元字符拒绝、env 白名单不含 API Key/会话 token、无 git 工具。
- LLM API Key 存本机 `secrets.json`（chmod 600），不进 SQLite，不返回前端/日志（错误脱敏）。

## 7. 验证

```bash
npm run check && npm test                 # 静态/ADR/边界 + Node 单元 + 平台 E2E（含 Chrome CDP，可用时）
PYTHONPATH=backend python3 -m pytest backend/tests -q   # 35 passed
node --test tests/platform-e2e.test.mjs   # 单独 E2E（后端全链路 + SSE + React SPA + CDP UI 冒烟）
```
E2E 报告见 `docs/reviews/2026-12-29-m15-release-review.md`；参考 spec 对照见同文件 §4。
