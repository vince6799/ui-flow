---
adr: "platform-0002"
title: "平台 Web 控制台采用 React+Vite 独立前端并由 FastAPI 托管构建产物"
status: proposed
date: 2026-12-29
deciders: [pending-review]
related: ["adr-0005", "portal-0002"]
---

# ADR-platform-0002：平台 Web 控制台采用 React+Vite 独立前端并由 FastAPI 托管构建产物

## 背景与问题

M15.1 需要 React + Vite 六页面控制台（Projects / 需求工作台 / Task 看板 / 运行日志 SSE / ui-flow Pack 审阅台 / Settings）与 M12 保留的审阅台并存；现有 `web/` 为 M12 无依赖门户（由 `scripts/server.mjs` 服务），平台内核为 FastAPI，需要确定平台前端代码位置、构建产物托管方式以及 SSE 日志流与人工门禁交互约定，避免破坏既有 ui-flow pack 门户与测试。

## 约束

- 技术栈以 `adr-0005` 为准：Python FastAPI + React/Vite + SQLite；Node `scripts/` 保留为 ui-flow pack 运行时。
- 不新增平台后端运行时依赖；前端依赖仅限 React/Vite 构建期，产物静态托管。
- 人工门禁（ADR Accept / Spec Approve / 归类确认 / 最终验收）必须 `confirm:"human-reviewed"` + 人工姓名 + Agent 黑名单；token/CSRF 仍由人输入，Agent 不得复用。
- 既有 `web/` 门户与 `tests/server-console.test.mjs` 行为不可破坏。
- 仓库根 `package.json` 保持零运行时依赖，前端依赖隔离在 `frontend/package.json`。

## 候选方案

### 方案 A：独立 `frontend/`（React+Vite）+ FastAPI 托管 `frontend/dist` + 保留 `web/` 门户嵌入/新标签打开

- 说明：新建 `frontend/`（React 18 + Vite 5），`vite build` 输出 `frontend/dist`；FastAPI 在 API 路由之后挂载静态资源与 SPA 回落（`/api/*` 未匹配仍返回 JSON 404）；SSE 日志流与产物读取新增认证 API；M12 `ui-flow pack` 审阅台保持在独立端口 4173，由平台 Pack 页面嵌入/跳转。
- 优点：不破坏旧门户与 Node 测试；前端可独立开发（Vite proxy）与构建；后端无新增运行依赖；打包边界清晰。
- 缺点：两个 Web 入口（平台 8000 与 pack 4173）需要用户理解；需 CI 增加前端构建步骤。

### 方案 B：把 M12 门户整体重写进 React 并合并服务进程（被拒）

- 说明：将 `web/app.js` 的 approve/reject/waiver/docs/previews/jobs/integrate 全部迁移到 React 并让 FastAPI 重写并托管 ui-flow pack API。
- 优点：单入口；界面统一。
- 缺点：需要重写 Node pack 后端协议与全部既有测试，风险大、周期长，违反「旧 98 测试继续通过」与 pack 边界；与 M15.1 交付节奏冲突。
- 被拒原因：破坏 pack 运行时边界与既有门户测试，重写成本与回归风险不可接受。

## 决策

采用方案 A：平台控制台位于 `frontend/`，由 FastAPI 托管构建产物；后端新增 `GET /api/projects/:id/events`、`GET /api/projects/:id/events/stream`（SSE，header token）、`GET /api/requirements/:id/artifacts`；`ui-flow pack` 审阅台保留在 `web/` + `scripts/server.mjs`，平台内通过 Pack 页面嵌入或新标签打开。前端仅使用 React/Vite，不引入 UI 组件库运行时。

## 后果

### 正面

- 平台获得流程状态图 + 节点侧边栏（操作历史 / AI 对话评审记录 / 产物契约）与人工门禁操作界面。
- 旧 `web/` 门户与 Node 测试零改动保留，M12 能力完整。
- 后端零新增运行时依赖；前端构建产物可静态托管。

### 负面 / 风险

- 需要维护两个入口与 CI 前端构建（`npm ci --prefix frontend && npm run build --prefix frontend`）。
- 前端错误处理与 token 仅存 sessionStorage；生产仍需仅本机监听与人工 token 输入。

## 迁移与兼容

- 旧 `code-agent serve` 无前端构建时根路由返回构建提示 JSON；构建后根路由返回 SPA，`/` 行为兼容。
- 既有 API/CLI、ui-flow 门户（4173）与测试保持兼容；版本随 v3.0.0 发布。
- 新增 `frontend/package-lock.json` 锁定构建依赖。

## M15.3 增补（CI 顺序与发布验证）

- CI 顺序调整为：`Frontend build (React+Vite)` → 安装后端 Python 依赖 → Node 单元测试（含平台 E2E：启动 `code-agent serve` + mock LLM + Chrome CDP UI 冒烟，无 Chrome 时跳过 UI 段）→ 后端 pytest；确保 E2E 运行时 `frontend/dist` 与 FastAPI 依赖已就绪。
- 新增安全回归测试（token/CSRF/Origin、人工门禁 Agent 名黑名单、沙箱越界/符号链接/shell 元字符/env 脱敏）；发布 v3.0.0 的验证结果记录于 `docs/reviews/2026-12-29-m15-release-review.md`。

## 回滚

- 删除 `frontend/` 与静态托管分支即可回到 API-only 平台；新增 API 为只读（events/artifacts/SSE），回滚不影响 SQLite 数据与既有功能。
