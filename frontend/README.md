# Code Agent Platform Web（React + Vite）

M15.1 平台控制台：Projects、需求工作台（流程图 + 节点侧边栏：操作历史 / AI 对话评审记录 / 产物契约）、Task 看板、运行日志（SSE）、ui-flow Pack 审阅台（嵌入/跳转 M12 门户）、Settings。

## 开发

```bash
# 终端 1：启动后端（打印一次性会话 token）
PYTHONPATH=backend python3 -m app.cli serve --port 8000

# 终端 2：启动前端 dev server（/api 代理到 8000）
cd frontend && npm install && npm run dev   # http://127.0.0.1:5173
```

## 构建 / 生产托管

```bash
cd frontend && npm ci && npm run build      # 输出 frontend/dist
PYTHONPATH=backend python3 -m app.cli serve --port 8000
# 打开 http://127.0.0.1:8000 ，输入终端打印的 token
```

FastAPI 在 API 路由之后托管 `frontend/dist`，未匹配 `/api/*` 仍返回 JSON 404。未构建时 `/` 返回构建提示 JSON。

## 安全

- 会话 token 仅存 `sessionStorage`，需人工在登录页输入（`code-agent serve` 终端打印）。
- 写操作自动附带 `X-CSRF-Token`（来自 `/api/session`）与同源 `Origin`；人工门禁必须勾选「我已人工审阅」并填写人工姓名，Agent 名会被后端拒绝。
- SSE 日志使用 `fetch` 携带 token header 读取（不使用可被 URL 泄露的 query token）。

## ui-flow Pack 审阅台

UI 开发 pack 的 M12 门户保留在仓库 `web/`，由 `ui-flow serve --port 4173`（或 `node scripts/server.mjs`）在目标仓库启动；平台内「ui-flow Pack 审阅台」页面提供地址配置、嵌入 iframe 与新标签打开，保留 approve/reject/waiver/ADR accept/文档编辑/previews 上传/jobs/integrate 能力。
