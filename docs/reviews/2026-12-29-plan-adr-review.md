# PLAN 与 ADR 评估报告 —— 2026-12-29

- 评估对象：`docs/PLAN.md`（354 行，M1–M13）、`docs/adr/`（12 篇 + 模板 + 索引）、最近 10 次提交的 ADR 合规性、测试套件
- 评估时仓库状态：`main @ 8d65fcf`；`npm test` 114/114 通过（约 22s）；`npm run check` 全绿（含 `adr` 步骤 12 篇）
- 评估方法：PLAN 结构与勾选统计、ADR 格式/状态/替代链核查、逐提交比对「受保护路径改动 ↔ 同批 ADR 文件」、ADR 回填内容与实际实现抽查

---

## 1. 总体结论

| 维度 | 评价 | 依据 |
|------|------|------|
| **PLAN 完整性** | ✅ 高 | M1–M13 结构清晰；86 项已交付 / 29 项 TODO 均可追溯到里程碑；v3.0 讨论（参考 spec、full-dev S0–S10、项目模型、不变式、切片）已全部落盘 |
| **ADR 制度执行** | ⚠️ 中 | 12 篇 ADR 格式/编号/索引全部通过 `check-adr`；**但最新提交 `8d65fcf` 违反自身规则**——一次性提交 M12 后端 18 个受保护路径文件（`scripts/lib/jobs.mjs`、`portal-data.mjs`、`server.mjs` 等）却未附带 `portal-0002` ADR。CI 的 `adr` 覆盖检查只在 PR `--base` 模式运行，直接 push 到 main 不检查，因此漏过 |
| **测试** | ✅ | 114/114 通过，含 jobs（7）、server-console（9）、web-portal-e2e（1，真实 Chrome CDP） |
| **可执行性** | ⚠️ | M13 过大（7 个切片、跨语言、新建平台），缺少 3 个前置决策；M12 处于「后端已入库、ADR 未补、前端未做、未发版」的半成品状态 |
| **ADR 内容质量** | ⚠️ | 结构完整（候选方案 ≥2、被拒原因、回滚），但「迁移与兼容/回滚」偏模板化；**无任何 `superseded` 替代链**；`portal-0001` 以追加「勘误」段落代替新 ADR（已堆 3 条） |

---

## 2. 问题清单（按严重度）

### 🔴 P0 —— 必须先处理

**P0-1 M12 后端代码无 ADR（治理欠账）**
- 事实：提交 `8d65fcf` 包含 `scripts/lib/jobs.mjs`（allowlist / Agent adapter / 子进程 env 白名单 / 会话持久化）、`scripts/lib/portal-data.mjs`、`scripts/server.mjs` 新增 11 个端点（创建 feature、docs 写入、previews 上传、adr/accept、integrate、jobs/SSE/cancel、flow/history/conversations）等 18 个受保护路径文件，同批无 `docs/adr/*-NNNN-*.md`。
- 影响：PLAN 明确要求「ADR 先行」，实现先于 ADR 且已入库；人工/Agent 动作隔离、allowlist、子进程凭据剥离等安全决策没有决策记录。
- 处理：立即补 `docs/adr/portal-0002-full-operation-console.md`（Proposed → 人工 accept），内容须含：确定性动作 API + 受控 Job 执行器 + 人工/Agent 动作隔离 + 被拒方案（前端直调 LLM Key、开放任意 shell）+ 回滚。

**P0-2 M13 三个默认决策未拍板却已排期**
- 仓库位置（在 `ui-flow` 内演进 vs 新建 `code-agent-studio`）
- 技术栈（A：Python FastAPI + React/Vite + SQLite 平台内核 + Node scripts 保留为 ui-flow pack runtime；B 全量 Python 重写；C 继续 Node）
- M12 前端归属（独立收尾 vs 并入 M13.5）
- 影响：其中技术栈与当前仓库「零依赖 Node」哲学冲突，是最大架构分歧点；不拍板则 M13.1 无法开始。
- 处理：在 M13.0 的 `adr-0005-code-agent-platform.md` 中由用户显式选择并 Accepted。

**P0-3 CI 对 main 分支缺少 ADR/边界覆盖兜底**
- 事实：`ui-gatekeeper.yml` 的 `Boundaries & API gate (PR)` 与 `check-adr --changed` 仅在 `pull_request` 事件运行；直接 push 到 main 时跳过。
- 处理：push 到 main 时用 `--base <previous>`（或 `git diff HEAD~1` 生成 changed 列表）同样执行 ADR 覆盖检查。

### 🟡 P1 —— 计划质量

**P1-1 M13 范围过大、缺少里程碑出口标准**
- 7 个切片（M13.0–M13.6）每个都相当于过去一个 M；跨 Python/TypeScript 双栈；新建平台。
- 建议：拆为 M13（内核 + 项目模型 + LLM + 沙箱，可独立演示「新建项目 → 连通 LLM → 跑一个 Task」）、M14（full-dev S0–S10 流程与 Review 循环）、M15（Web/CLI 对等 + E2E + 发布），每个里程碑定义可演示出口。

**P1-2 M12 悬置**
- 后端已入库但无前端、无 E2E、无文档，版本仍为 2.5.3。
- 建议二选一：① 先收尾 M12（补 ADR + 最小前端 + 文档 + 发 `2.6.0`）；② 明确把 M12.4–M12.6 并入 M13.5，并在 PLAN 把 M12 标为「后端交付、前端并入 M13」。

**P1-3 full-dev 流程两个关键细节未定义**
- S6 人工意见「影响架构 vs 仅局部」的**归类由谁做**：归类错误会导致下游全量重跑或漏重跑。建议：Agent 给出归类建议 + 理由，人工一键确认，记入 `decisions`。
- S8「先写失败 case」的**机读证据**：需定义 `task_runs` 记录 `red_commit` / `green_commit` / 测试运行器结果，门禁据此判定，否则 TDD 只能依赖 Agent 自述。

**P1-4 ADR 替代链缺失**
- M13 若采纳「平台 + packs」，`toolkit-0001`（仓库边界）与 `portal-0001`（门户安全模型）应被新 ADR 显式 `supersedes`，旧 ADR 标 `superseded` + `superseded_by`；不应继续以「勘误」段落追加（`portal-0001` 已有 v2.5.1 / v2.5.2 / v2.5.3 三条勘误）。

### 🟢 P2 —— 可改进

- **P2-1 PLAN 文档体量**：354 行，历史与规划混排。建议拆为 `docs/PLAN.md`（当前 + 未来）与 `docs/PLAN-HISTORY.md`（M1–M11 已交付记录）。
- **P2-2 M13 验收标准 22–25 偏叙述**：缺少可测数字，建议改为可断言句子，例如「并行上限默认 3 且可配」「Spec/Code 自动 Review 默认 ≤3 轮，超轮升级人工」「重启后 running → interrupted 100% 重跑，已完成 Task 0 丢失」「Sub-Agent 越界写入 100% 拒绝并上报」。
- **P2-3 ADR「迁移与兼容 / 回滚」章节模板化**：建议要求写出具体步骤或脚本名，而非泛泛描述。

---

## 3. ADR 合规核查明细（最近 10 次提交）

| 提交 | 触及受保护路径 | 同批 ADR | 结论 |
|------|----------------|----------|------|
| `8d65fcf` | 18 个（M12 后端） | 无 | ❌ 违规（P0-1） |
| `4cdf71e` | web/app.js | portal-0001（勘误） | ✅ |
| `4edc675` | web/app.js | portal-0001（勘误） | ✅ |
| `be13e52` | web/styles.css | portal-0001（勘误） | ✅ |
| `303f073` | scripts/lib 等 | adr-0004 | ✅ |
| `10bfb8e` | scripts/lib 等 | adr-0003 | ✅ |
| `4636e57` | scripts/lib 等 | adr-0002 | ✅ |

ADR 清单（12 篇，全部 `accepted`，deciders 均为人工）：`adr-0001` 编号前缀、`adr-0002` 工作流 feature ADR、`adr-0003` 缺口加固、`adr-0004` 平台验证工具化、`contracts-0001`、`gate-0001`、`init-0001`、`platform-0001`、`portal-0001`、`tier-0001`、`tokens-0001`、`toolkit-0001`。

ADR 回填内容与实现一致性抽查：`portal-0001` 仅监听 127.0.0.1 ✅、`toolkit-0001` scope 检查存在 ✅、`adr-0004` verify-platforms 存在 ✅。

---

## 4. 建议的处理顺序

1. **先还治理欠账**：补 `portal-0002` ADR（Proposed → 人工 accept）+ CI main 分支 ADR/边界兜底 → 发 `2.6.0`（含 M12 后端）。
2. **拍板 3 个默认决策**（推荐：仓库内演进；技术栈 A；M12 前端并入 M13.5）。
3. **重排 M13 → M13/M14/M15**，补 S6 归类机制与 TDD 机读证据，把 `toolkit-0001` / `portal-0001` 标 superseded。
4. 进入 M13.0（写 `adr-0005`）→ M13.1（内核骨架）。

---

## 5. 本次评估未覆盖

- 未对 `packs/generic-dev`（full-dev）与参考 spec 的逐条差异做对照表（留待 M13.0 ADR）。
- 未评估 Python/React 依赖供应链与离线安装可行性（留待技术栈拍板后）。
- 未运行 Chrome E2E 以外的浏览器兼容性测试。

---

## 6. 处理结果（2026-12-29，按 §4 执行）

| 项 | 状态 | 处理 |
|----|------|------|
| P0-1 M12 后端无 ADR | ✅ | 补 `docs/adr/portal-0002-full-operation-console.md`（Proposed → 人工 accept，deciders vince6799）；同步索引 |
| P0-2 M13 三个默认决策未拍板 | ✅ | 写入 `docs/adr/adr-0005-code-agent-platform.md`（accepted）：① 仓库内 `ui-flow` 演进为平台+packs；② 技术栈 A（Python 3.12 FastAPI + React/Vite + SQLite 平台内核；Node scripts 保留为 ui-flow pack runtime）；③ M12 前端并入 M15.1 |
| P0-3 CI main 分支无 ADR/边界兜底 | ✅ | `ui-gatekeeper.yml` 新增 `Boundaries & ADR gate (push to main)`：`--base event.before`（缺失/全零回退 `HEAD~1`），`ui-flow-check --skip brief,gate,imports,tiers --base` |
| P1-1 M13 过大无出口 | ✅ | PLAN 重排为 **M13（内核/项目/LLM/沙箱，出口可独立演示）· M14（full-dev S0–S10，拆分 M14.1–M14.3）· M15（Web/CLI/packs 合并/发布 v3.0.0，M15.1–M15.3）** |
| P1-2 M12 悬置 | ✅ | M12 后端随 `2.6.0` 发布（CHANGELOG 2.6.0、docs/server.md M12 API、版本 bump）；M12.4–M12.6 明确并入 M15.1/M15.3 |
| P1-3 S6 归类 / TDD 证据未定义 | ✅ | 写入 PLAN M14 与 `adr-0005`：S6 Agent 建议 `classification: adr-impacting \| spec-only` + 理由 → 人工确认写 `decisions`；`adr-impacting` 回 ADR 重开 + 下游 `stale` 重跑；TDD 机读证据 `task_runs.red_tests`（失败输出+commit，先于实现）与 `green_tests`（exit 0 全量+commit），无 red 或 green 非全绿拒绝进 Code Review |
| P1-4 ADR 替代链缺失 | ✅ | `adr-0005` `supersedes: [toolkit-0001, portal-0001]`；旧 ADR 标 `superseded` + `superseded_by: ["adr-0005"]`（双向校验通过）；`portal-0002` 保持 accepted |
| P2-2 验收标准偏叙述 | ✅ | PLAN 验收标准新增 **#26**：9 项可测断言（local_dir 校验 / 并行默认 3 / Review ≤3 轮 / running→interrupted 重跑 / 沙箱越界 100% 拒绝 / S6 归类分流 / TDD 门禁 / Review 会话 id 互异 / 报告含 Unresolved 表） |
| P2-1 PLAN 拆分历史/规划 | ⏸ 延后 | 待 M15 文档阶段处理 |
| P2-3 ADR 模板细化 | ⏸ 延后 | 待后续 ADR 模板修订 |

**遗留/待确认**：无 P0/P1 遗留；M13.0 已完成（ADR + 治理），下一步 **M13.1 平台内核骨架**（Python FastAPI + SQLite schema + 项目 CRUD/local_dir 校验 + 设置/LLM 连通性 + CLI 骨架）。
