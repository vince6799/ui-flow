---
adr: "adr-0005"
title: "ui-flow 演进为 Code Agent Platform（Web + CLI）与 full-dev 工作流（ui-flow 降级为 pack）"
status: accepted
date: 2026-12-29
deciders: [vince6799]
related: [M13, M14, M15, "评估报告 P0-2/P1-4"]
supersedes: ["toolkit-0001", "portal-0001"]
---

# ADR-adr-0005：ui-flow 演进为 Code Agent Platform（Web + CLI）

## 背景与问题

评估报告（`docs/reviews/2026-12-29-plan-adr-review.md`）指出：ui-flow 当前只覆盖“UI 开发工作流”，而用户目标（参考 `code-agent-studio/docs/specs/2026-12-04-explore-code-agent-workflow-spec.md`）是一个**本地运行的 Code Agent Web + CLI 平台**：需求 → 自动调研 → Grill/ADR → 人工 ADR Approve → 下一步决定 → Spec → 自动 Review（Sub-Agent）↔ 修复 → 人工 Review（意见从 ADR 重新考虑）→ 人工 Approve → Build（TDD：失败 case→代码→全绿）→ 全新 Sub-Agent Review ↔ 修复 → 开发报告；**UI 开发只是其中一个 pack**。需要拍板：仓库位置、技术栈、全流程规则、包边界与旧 ADR 的去留。

## 约束

- 保留现有 ui-flow 的 6 Skill / gate 状态机 / 契约 / ADR / tokens / capture / 114 测试与独立 CLI 兼容（`init`/`gate`/`verify-platforms`/`serve` 等）；
- 人工门禁（ADR Approve、Spec Approve、最终验收）不可被 Agent 替代；沿用 token+CSRF+`confirm:"human-reviewed"`+人工姓名+Agent 名黑名单；
- Sub-Agent 沙箱：本地目录（=工作根+git 根）内操作，files 白名单写入、shell 白名单、网络仅 LLM、git 仅调度器；
- 零自动推送；运行状态 SQLite；文档产物进目标仓库 `docs/`；
- 遵循本仓库 ADR 制度（本 ADR 需人工 Accepted 才能实现）。

## 候选方案

### 方案 A：在 ui-flow 仓库内演进为「平台 + Workflow Packs」（已采纳）

- **仓库**：在 `/Users/vince_ding/project/vince/ui-flow` 内演进，不新建 `code-agent-studio` 仓库（参考 spec 作为平台需求文档引用）。
- **技术栈（A）**：平台内核 Python 3.12 + FastAPI + SQLite；前端 React + Vite；**现有 Node `scripts/` 保留为 `ui-flow pack` 运行时**（gate/契约/ADR/tokens/capture/init 原样可用）；平台通过 CLI + 共享文件协议/JSON Schema 协作。
- **结构**：`backend/`（FastAPI+SQLite+Agent Loop+调度器+沙箱）、`frontend/`（React+Vite 六页面 + 流程图/侧边栏）、`packs/ui-flow/`（现有 6 Skill + 兼容层 + M10/M12 审阅台，M12 前端并入 M15.1）、`packs/full-dev/`（S0–S10 通用流程）、`cli/`（`code-agent` CLI 与既有 `ui-flow` 子命令路由）。
- **流程**：M14 full-dev（见下）；**S6 人工意见归类机制**：Agent 先给 `classification: adr-impacting | spec-only` + 理由，人工一键确认并写入 `decisions`；`adr-impacting` → 新增/修订 ADR（Proposed）→ 人工 accept → 下游 Spec/Build/Review/Report 全标 `stale` 并重跑；`spec-only` → 仅修订 Spec 并重跑自动 Review。
- **TDD 机读证据**：`task_runs` 记录 `red_tests`（失败用例文件、失败输出、commit hash、时间）与 `green_tests`（测试运行器 exit 0 全量通过、commit hash）；门禁校验「实现前存在 red 记录 + 实现后 green 全绿 + 测试文件未被删除/跳过」，否则拒绝进入 Code Review。
- 优点：保留全部历史/测试/CI/ADR 体系；符合参考 spec 技术栈；双形态（pack CLI 独立可用 + 平台编排）向后兼容；每个阶段有可验证数据库字段。
- 缺点：双语言（Python 平台 + Node pack runtime）边界需协议约束；迁移/学习成本。

### 方案 B：新建 `code-agent-studio` 仓库并把 ui-flow 作为 pack 迁入（被拒）

- 优点：平台与旧工具包物理隔离；贴合参考 spec 路径。
- 缺点：分裂 114 测试、CI、ADR 与业务仓库 `init` 兼容链；同一产品的 pack 与平台跨仓库漂移；迁移成本高。
- 被拒原因：在 ui-flow 内演进可通过目录隔离（`backend/frontend/packs/cli`）达到同样清晰度，不必分裂历史与治理。

### 方案 C：平台也坚持 Node 零依赖/Node 栈（被拒）

- 优点：单语言、零新增依赖。
- 缺点：背离参考 spec（Python/FastAPI/React/SQLite）；LLM SDK/SQLite/并发任务生态弱，需要自造 HTTP 框架与 DB 驱动。
- 被拒原因：与参考 spec 技术栈及用户拍板方向冲突。

### 方案 D：全量迁移 Python，弃用 Node scripts（被拒）

- 优点：彻底统一语言。
- 缺点：破坏现有 114 测试、ui-flow CLI 契约、业务仓库 `init` 生成的 `scripts/` 运行方式；需重写 gate/contracts/ADR/tokens/capture。
- 被拒原因：违反向后兼容约束，成本与回归风险最大。

## 决策

采用**方案 A**，并确认三项默认决策（用户 2026-12-29 按评估报告 §4 指示推进）：
1. **仓库**：在 `ui-flow` 仓库内演进为平台 + packs；
2. **技术栈**：Python 3.12 + FastAPI + SQLite 为平台内核，React + Vite 为前端；现有 Node `scripts/` 保留为 `ui-flow pack` 运行时；
3. **M12 前端归属**：M12.4 前端工作台 / M12.5 E2E / M12.6 文档并入平台阶段 **M15.1**（M12 后端已在 2.6.0 交付）。

采用 `full-dev` 流程（S0–S10，见 PLAN M14）、S6 归类机制（Agent 建议 + 人工确认；ADR 变更致下游 stale 重跑）、TDD 机读门禁（`task_runs.red_tests/green_tests`）、每轮全新 Sub-Agent Review、项目模型（`local_dir` 必填 = 工作根 + git 根 + 沙箱边界；`remote_url` 可选不自动推拉）。本 ADR 取代 `toolkit-0001`（工具包仓库只允许工作流内容 → 允许 `backend/` `frontend/` `packs/` `cli/`，仍禁业务 `features/` `api/` 业务 `specs/<f>`）与 `portal-0001`（ui-flow 门户安全模型 → 泛化为平台 + pack 控制台安全模型：token+CSRF+人工 confirm+Agent 隔离）。

## 后果

### 正面

- ui-flow 能力与 114 测试原样保留为 `ui-flow pack`；平台获得通用 full-dev 能力；
- 决策/门禁/沙箱/TDD/Review 均可机读可测；
- 旧 ADR 替代链明确（`supersedes toolkit-0001, portal-0001`）。

### 负面 / 风险

- 双语言边界（Python ↔ Node）需严格文件协议与契约校验；
- M13/M14/M15 周期长，需按里程碑出口逐步验收（M13 可独立演示“新建项目→LLM 连通→跑一个 Task”；M14 演示 full-dev 闭环；M15 演示 Web/CLI + pack 合并 + 发布）。

## 迁移与兼容

- 旧 `ui-flow init` 产物（业务仓库 `scripts/` `skills/` `packages/` 等）继续工作；旧 CLI 子命令保留并由平台 CLI 路由到 pack；
- `.uiflow-toolkit` scope 规则更新：仍禁 `features/`、`api/`、业务 `specs/<feature>/`，允许平台目录 `backend/` `frontend/` `packs/` `cli/`；
- `toolkit-0001`、`portal-0001` 标记 `superseded` + `superseded_by: ["adr-0005"]`；`portal-0002`（M12 操作台后端）保留继续有效；
- 现有 PLAN M13 重排为 M13/M14/M15（见 PLAN）。

## 回滚

平台开发不删除任何 ui-flow 脚本/Skill/测试：若平台方向终止，移除 `backend/` `frontend/` `packs/` `cli/` 并恢复 `.uiflow-toolkit` 规则、撤销 `toolkit-0001`/`portal-0001` 的 superseded 状态即可回到 ui-flow v2.x；需新增 ADR 记录。

## 落地记录（M13.0 / M13.1）

- M13.0：本 ADR accepted，`toolkit-0001`/`portal-0001` 置 superseded；`.uiflow-toolkit` 规则更新；2.6.0 发布与 CI push 兜底。
- M13.1（2026-12-29）：`backend/` 内核骨架落地 —— `db.py`（SQLite schema）、`llm.py`（OpenAI 兼容 /models 连通性）、`profiles.py`（LLM profile + settings + `secrets.json` 0600）、`projects.py`（`local_dir` 必填/唯一/git 根/自动 `git init -b main`/子目录拒绝；`remote_url` 可选仅设 `origin` 不自动推拉）、`main.py`（token+CSRF+Origin 鉴权 + 项目/设置 API）、`cli.py`（`project create/list/show/check`、`settings llm add/list/check`、`serve`）；`backend/tests` pytest 6 例通过；CI 新增 Backend tests 步骤。
