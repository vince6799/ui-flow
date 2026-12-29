# 从 ui-flow 2.x 迁移到 Code Agent Platform v3.0.0

## 1. 结论

- **仓库内演进**：原 `ui-flow` 仓库升级为「Code Agent Platform + Workflow Packs」，v2.6.0 的全部 UI 工作流能力保留为 `ui-flow pack`。
- **旧用法零改动**：`ui-flow init`、`ui-flow gate`、`ui-flow platforms`、`ui-flow serve`、`ui-flow verify-platforms`、`skill` 文件、`packages/ui*`、`design/tokens.css`、业务仓库 `specs/<feature>/` 协议全部兼容；Node 测试（114→117）继续通过。
- **新增平台形态**：Python 3.12 + FastAPI + SQLite 内核（`backend/`）、React+Vite Web 控制台（`frontend/`）、`code-agent` CLI（`scripts/code-agent.mjs`），支持通用 full-dev 全流程（需求→调研→Grill→ADR→Spec→TDD Build→Code Review→报告→人工验收）。

## 2. 需要做的事

| 场景 | 操作 |
|------|------|
| 继续使用旧 UI 工作流 | 无需迁移；在业务仓库照旧 `ui-flow init --platforms ...` 与 `ui-flow serve` |
| 使用新平台 | `python3 -m pip install -r backend/requirements-dev.txt`；`cd frontend && npm ci && npm run build`；`PYTHONPATH=backend python3 -m app.cli serve --port 8000`（或 `npx github:vince6799/ui-flow` 更新后使用 `code-agent` bin） |
| 平台数据目录 | 默认 `~/.code-agent-studio`（`CODE_AGENT_DATA_DIR` 覆盖）；首次启动自动建 SQLite 与迁移列 |
| 已有项目接入 | `code-agent project create --dir /path/to/repo [--remote ...]`（`local_dir` 为 git 根；已有非 git 自动 `git init -b main`） |
| 旧 ui-flow 门户 | 平台「ui-flow Pack 审阅台」页面嵌入/新标签指向 `ui-flow serve` 4173；token 仍由终端打印且仅人工持有 |

## 3. 不兼容/行为差异

1. 平台 `code-agent serve` 默认端口 8000（旧 `ui-flow serve` 仍为 4173），两者可同时运行；平台 Web 根路由需先 `frontend` 构建，否则返回提示 JSON。
2. 平台人工门禁使用 `confirm: "human-reviewed"` + 人工姓名 + Agent 名黑名单（与旧 ui-flow 规则一致，但端点/字段在 `/api/requirements/...` 下）；Agent 不可自动执行。
3. 平台会在目标仓库创建 `docs/requirements|research|grill|adr|spec|coding-plan|review|reports/` 与 `.worktrees/`；旧 UI 产物仍在 `specs/<feature>/`。
4. 平台 LLM 配置在 `<data_dir>/studio.sqlite` + 本机 `secrets.json`(600)，与旧 ui-flow 无关。
5. 新增 `pyyaml` 后端依赖用于 Coding Plan YAML 解析；前端依赖隔离在 `frontend/package.json`，根 `package.json` 保持零运行时依赖。

## 4. 回滚

- 旧功能未改动 `scripts/`/`skills/`/`web/`/`packages/**`，回滚只需停止平台服务与移除 `backend/`、`frontend/`（数据目录 SQLite 与目标仓库 docs 产物可保留）。
- 旧 `ui-flow` CLI 与 CI 既有步骤全部保留，可由 3.0.0 回到 2.6.0 而无需修改业务仓库。
