# v4 规划：从本地工具到「多用户、可控可审计」的内部 AI 研发协作平台

> 状态：**规划草案（待人工拍板）**。本文只提出候选方案与推荐默认值，不替代 ADR；§5 的每个决策点在实施前都必须先落为 `docs/adr/<feature>-NNNN-*.md`（Proposed → 人工 Accepted → 实现）。
> 基线：`ui-flow` v3.0.0（`backend/` FastAPI + SQLite、`frontend/` React 18 + Vite 5、`code-agent` CLI、`ui-flow pack`）。ADR：`adr-0005`（平台与技术栈 A）、`platform-0002`（Web 控制台，Proposed）。

---

## 1. 产品更名（Rebranding）

### 1.1 命名原则

- 体现三件事：**多 Agent 协作研发**、**流程编排**、**人工门禁可控可审计**。
- CLI 命令必须短（≤8 字母）、小写、无连字符、不在主流 shell/Zsh 补全里与其他工具冲突。
- `ui-flow` 这个名字不废弃：它**降级为 UI 工作流 pack 的名字**（`<新名> pack ui-flow`），既保住老用户的心智，也让平台名摆脱「只做 UI」的局限。
- 下列候选均需在拍板前做一次 GitHub / npm / PyPI / 商标检索；文中「冲突」为我已知的重名风险。

### 1.2 候选（按推荐度排序）

| # | 名称 | 中文名 | Slogan | CLI | 命名理由 | 已知重名风险 |
|---|------|--------|--------|-----|----------|--------------|
| 1 | **Signet** | 印信 | *Agents build. Humans seal.*（Agent 构建，人来用印） | `signet` | 印信戒指 = 不可抵赖的「个人签章」：天然表达「所有门禁必须由具体人签署」，与 RBAC、审批绑定用户 ID、审计留痕完全一致；6 个字母，dev-tools 领域几乎无重名 | 少量同名小库/产品，非研发工具领域 |
| 2 | **Kiln** | 窑 | *Controlled fire, reproducible craft.*（层层控火，方可出窑） | `kiln` | 窑炉 = 受控的阶段性过程：原料（需求）经调研→ADR→Spec→TDD→Review 逐级「控火」成器；短、好记、独特 | Fog Creek 早期的 Kiln 代码评审工具（已停止） |
| 3 | **Trellis** | 格架 | *Let agent work grow along the frame.*（沿架而生，不越界） | `trellis` | 格架就是「harness」的本义：让植物（Agent 的工作）沿着结构生长、不越界；准确描述「框架 + 边界 + 可控生长」 | 微软 2024 年的 TRELLIS 3D 生成模型（不同领域） |
| 4 | **Council** | 理事会 | *Agents propose. The council decides.* | `council` | 强调「人组成的审批机构」，与角色/席位（RBAC）、多人会签策略天然对应，适合公司级 | 常见词，重名多 |
| 5 | **Quorum** | 法定人数 | *No gate opens without quorum.*（不足法定人数，门不开） | `quorum` | 直接表达门禁审批规则（将来可支持 2-of-3 会签） | Quorum Inc.（公共事务软件）；共识算法术语 |
| 6 | **Steward** | 总管 | *Steward the agents, don't just run them.*（有人值守的自动化） | `steward` | 强调受托、有责的监督（密钥、权限、审计） | 常见词 |
| 7 | **Atelier** | 工坊 | *Agents craft. Masters approve.*（匠人做工，大师验收） | `atelier` | 工坊 = 匠人（Agent）+ 大师傅（人）的分工，精致且有品牌感 | 时尚品牌常用词；拼写/发音对中文用户不友好 |
| 8 | **Switchyard** | 编组场 | *Every run routed, signalled, and accounted for.*（进出场有信号，走哪条道有安排） | `yard` | 铁路编组场 = 调度（依赖图）+ 信号（门禁）+ 路由（任务分配），编排隐喻最完整 | Red Hat SwitchYard（已归档） |

> 已排除：Forge / Foundry（Atlassian Forge、Palantir Foundry）、Loom（loom.com）、Conductor（Netflix Conductor）、Harbor（CNCF）、Helm、Tower（Ansible）、Gantry（同名 Rails AI 框架）、Stagehand（Browserbase）、Foreman（Red Hat）。

**推荐**：首选 **Signet**（`signet`），备选 **Kiln**（`kiln`）。两者都能把「人来签章 / 受控过程」其中一个核心特质写进名字。

### 1.2b 融合方向：同时承载「签章（Signet）+ 受控过程（Kiln）+ 有界框架（Trellis）」

**方案 A（推荐）：三柱命名体系** —— 产品名 `Signet`，两个核心子系统分别命名为 `Kiln` 与 `Trellis`，三个词各归其位：

| 层 | 名称 | 对应系统 | CLI / 代码目录 |
|----|------|----------|----------------|
| 平台与「人」 | **Signet**（印信） | 账号、RBAC、人工门禁、审批与审计 | `signet`；`backend/app/signet/`（accounts / rbac / gates） |
| 流程引擎 | **Kiln**（窑） | full-dev 流水线 S0–S10、Review↔修复循环、后台作业 | `signet kiln run|pause|resume`；`backend/app/kiln/`（full_dev / build / jobs） |
| Agent 运行时 | **Trellis**（格架） | 工具循环、沙箱边界、Task 调度、worktree | `signet trellis run <task>`；`backend/app/trellis/`（agent / sandbox / tasks / gitops） |

Slogan：*Framed by Trellis. Fired in the Kiln. Sealed with a Signet.* / 「有架可依，有窑可炼，有印可签」。
权限码、事件类型与日志前缀随之对齐（`signet.gate.*`、`kiln.job.*`、`trellis.sandbox.*`）；未来的 workflow pack 即新的 Kiln 流水线。

**方案 B：单一融合词**

| 名称 | 中文 | Slogan | CLI | 融合方式 | 备注 |
|------|------|--------|-----|----------|------|
| **Kilnmark** | 窑印 | *Framed in the kiln, sealed at the gate.*（入窑有架，出窑有印） | `kilnmark` | Kiln（过程）+ mark（签章）；「架」由口号补足 | 最接近三合一的单词名 |
| Saggar | 匣钵 | *The frame that carries the work through the fire.* | `saggar` | 匣钵 = 窑中承载坯体的框架，出窑器物带底款 | 独特但隐喻冷门 |
| Firemark | 火印 | *Tested by fire, marked for trust.* | `firemark` | 历史上钉在房屋上的承保印记 | 「架」关联最弱 |
| Inkiln | 印窑 | *Sign it, then fire it.* | `inkiln` | ink（签）+ kiln（窑） | 缺「架」 |

决策待定：A（Signet + Kiln/Trellis 子系统命名）或 B（Kilnmark）。下文 §1.3–§5 以方案 A 的 `signet` 为例描述，若选 B 则整体替换为 `kilnmark`。

### 1.3 更名范围与兼容策略（以 Signet 为例）

| 对象 | 现状 | 更名后 | 兼容策略 |
|------|------|--------|----------|
| GitHub 仓库 | `vince6799/ui-flow` | `vince6799/signet` | GitHub 自动 301 重定向旧 URL；`npx github:vince6799/ui-flow` 继续可用；README 顶部保留旧名索引 |
| npm 包 | `ui-flow`（零运行时依赖） | `signet`（或 scope 包 `@vince6799/signet`） | 旧包名保留并指向新包（`npm deprecate` 提示）；`package.json#bin` 同时注册 `signet`、`code-agent`（过渡别名）、`ui-flow`（pack 专用别名） |
| Python 包 | `code-agent-studio` | `signet-platform` | `pyproject` 改名；`[project.scripts]` 注册 `signet`；控制台入口 `app.cli` 不变 |
| 数据目录 | `~/.code-agent-studio` | `~/.signet` | 首次启动检测旧目录 → 自动迁移（复制 SQLite + `secrets.json`，保留旧目录不删） |
| pack 资产 | `ui-flow.config.json`、`.uiflow-toolkit`、`specs/<feature>/`、`skills/` | **不变** | 这些属于 `ui-flow pack` 协议，业务仓库零改动 |
| 平台前端 | Code Agent Platform 标题 | Signet | 登录页/侧栏/文档改品牌；`frontend/dist` 由同一后端托管 |
| 版本 | 3.0.0 | 4.0.0 | 更名随 M18 发布 4.0.0；CHANGELOG 给出「旧名 → 新名」对照表 |

---

## 2. 总体架构设计（v4）

### 2.1 目标与非目标

- 目标：多用户账号登录、RBAC（项目 / 门禁 / AI 模型三类权限）、统一工作台、面向桌面的客户端形态；保持「Agent 不可自批、人工门禁不可绕过」。
- 非目标（v4 不做）：公网 SaaS 化、 horizontal 扩展、多节点部署、SSO/OAuth（可作为 M19+ 扩展点预留）。

### 2.2 分层架构

```
┌──────────────────────────── 客户端层 ────────────────────────────┐
│  Web（浏览器，公司内网部署）      Desktop（Tauri 壳 + 本机 sidecar） │
│  同一套 frontend/dist             同一套 frontend/dist + runtime 适配 │
└───────────────┬──────────────────────────────┬───────────────────┘
                │ HTTPS/HTTP（内网）             │ 本机随机端口 + IPC 注入 token
┌───────────────▼──────────────────────────────▼───────────────────┐
│                        API 层（FastAPI，不变）                     │
│  认证：Session（Web Cookie / Desktop Header）· API Token（CLI/CI）  │
│  授权：require_perm(code, scope) 依赖 + 服务层二次校验（纵深防御）    │
│  审计：events 全部带 actor_user_id / actor_type                    │
├──────────────────────────────────────────────────────────────────┤
│                      服务层（现有 + 改造）                          │
│  full_dev（S0–S7）· build（S8–S10）· tasks/TaskScheduler            │
│  + accounts（用户/会话/令牌）+ rbac（角色/权限/作用域）              │
│  + jobs（后台作业队列，替代同步长请求）+ pack adapter（ui-flow 门禁代理）│
├──────────────────────────────────────────────────────────────────┤
│  基础设施：SQLite(WAL) · Sandbox · GitOps · LLM Profiles/Secrets   │
│  ui-flow pack runtime（Node scripts/ + web/，不改）                 │
└──────────────────────────────────────────────────────────────────┘
```

### 2.3 多用户后端改造

**新增表（均进 `MIGRATIONS`，并引入版本化迁移，见 §5-3）**

| 表 | 关键字段 | 说明 |
|----|----------|------|
| `users` | `id, username UNIQUE, display_name, password_hash, status(active/disabled), must_change_password, failed_login_count, locked_until, created_by, created_at, last_login_at` | 内置 `root`（`is_system=1`，不可删除/禁用） |
| `sessions` | `id, user_id, token_hash, csrf, client_type(web/desktop/cli), created_at, expires_at, last_used_at, revoked_at` | 服务端不透明会话；Web 用 `HttpOnly; SameSite=Strict` Cookie + `X-CSRF-Token`；桌面/CLI 用 `Authorization: Bearer` |
| `api_tokens` | `id, user_id, name, token_hash, prefix(用于展示), scopes(JSON), expires_at, last_used_at, created_by` | CLI/CI 用；**默认不含任何 `gate:*` 作用域** |
| `roles` | `id, name UNIQUE, description, is_system` | 内置：`admin`、`gatekeeper`、`developer`、`viewer`、`model-manager`（可选） |
| `role_permissions` | `role_id, permission` | 权限码见下表 |
| `user_roles` | `user_id, role_id, scope_type('global'|'project'), scope_id` | 支持按角色或按用户分配，可限定到单个项目 |
| `projects`（改） | `+ owner_user_id, status(active/paused/archived)` | 暂停的项目拒绝新 run / build |
| `events`（改） | `+ actor_user_id, actor_type(human/agent/system)` | 审计日志页数据源；历史行 `actor_user_id=NULL` 标记 legacy |
| `decisions` / `adrs`（改） | `+ actor_user_id` | 审批记录绑定真实用户；`answer/deciders` 文本仅作快照 |
| `project_visits` | `user_id, project_id, visited_at` | 工作台「最近项目」 |
| `jobs`（启用） | `id, project_id, requirement_id, action, status, payload, result, owner_user_id, started_at, ended_at` | 后台作业（取代 `build/start` 等同步长请求） |

**权限码（三维度）**

| 维度 | 权限码 | 覆盖端点（示例） |
|------|--------|------------------|
| 项目管理 | `project:create` / `project:update` / `project:run`（启动、暂停、恢复）/ `project:archive` | `POST /api/projects`、`PATCH /api/projects/:id`、`POST /api/projects/:id/pause|resume` |
| 工作流审批 | `gate:adr:accept` / `gate:spec:approve` / `gate:spec:classify` / `gate:next-decision` / `gate:report:accept` / `gate:ui:decide`（ui-flow pack approve/reject/waiver） | `/adrs/:adr/accept`、`/spec/approve`、`/spec/human-review/confirm`、`/spec/next-decision`、`/accept`、平台代理的 pack 审批 |
| AI 模型管理 | `llm:profile:manage` / `secret:manage` | `/settings/llm-profiles*`、密钥读写 |
| 其它 | `user:manage`、`role:manage`、`settings:manage`、`requirement:create`、`task:run`、`task:cancel`、`event:read` | 对应管理端点与日常操作 |

内置角色默认矩阵：`admin`=全部；`gatekeeper`=`event:read` + 全部 `gate:*` + 项目只读；`developer`=`project:create/update(自己的)`、`requirement:create`、`task:run/cancel`、`project:run`；`viewer`=只读；`model-manager`=`llm:profile:manage` + `secret:manage`。

**关键改造点**

1. **`by` 不再由客户端提供**：现有人工门禁的 `by` 字段改为取自会话用户（客户端传入必须与当前用户一致，否则 403），从根上杜绝伪造审批人；`AGENT_NAMES` 黑名单继续保留（防止用 Agent 名注册账号）。
2. **root 引导**：首次启动且 `users` 表为空 → 读取 `SIGNET_ROOT_PASSWORD`（环境变量）；未设置则终端打印一次性密码并置 `must_change_password=1`（桌面端在首次运行向导中展示并强制改密）。
3. **口令哈希**：标准库 `hashlib.scrypt`（n=2^14, r=8, p=1，dklen=32），OpenSSL 不支持时回退 `pbkdf2_hmac(sha256, 600k)`；不新增运行时依赖。登录失败 10 次锁定 15 分钟。
4. **会话**：Web 12 小时、桌面 30 天滑动续期；登出/改密/禁用用户即撤销该用户全部会话；API Token 仅存哈希，撤销即时生效。
5. **后台作业**：`POST /build/start`、`POST /code-review`、`POST /code-review/fix`、`POST /tasks/:id/run` 改为 `202 + job_id`，前端通过 `GET /api/jobs/:id` 与 SSE 跟踪；worker 线程池 + `jobs` 表持久化；重启后 `running → interrupted`，可一键重试（沿用 M13.2 恢复语义）。
6. **pack 门禁代理**：ui-flow pack 的 approve/reject/waiver/ADR accept 不再由 iframe 直连 pack 服务，而由平台后端代理（校验 `gate:ui:decide` 后再调用 pack API，并把 `by` 注入为当前用户），使 RBAC 与审计覆盖 UI 门禁。

### 2.4 桌面端与 Web 端的关系

- **同一前端、两种运行时**：`frontend/` 构建一份 `dist`；浏览器模式由后端托管；桌面模式由 Tauri v2 WebView 加载同一 `dist`，通过 `runtime` 适配层（检测 `window.__TAURI__`）决定 API base URL 与会话存储位置。
- **本机模式（开箱即用）**：Tauri 以 sidecar 方式随包携带 PyInstaller 冻结的后端，启动时拉起（随机端口、随机 token 经环境变量注入、健康轮询），退出时清理；会话令牌存 OS Keychain，不落明文文件。
- **远程模式（公司部署）**：用户填写内网服务地址与账号密码，桌面端只做客户端；通知与托盘同样可用。
- **通知触发点**：`gate.pending`（进入 `adr_review` / `human_spec_review` / `human_spec_classify_pending` / `report_generated` / pack `ui_ready`）、`task.failed`、`build.failed`、`auto_review_escalated` / `code_review_escalated`、作业完成。桌面端订阅服务端 SSE 后按当前用户权限过滤再弹通知。
- **同源校验注意**：Tauri WebView 的 Origin 为 `tauri://localhost`（macOS）或 `http://tauri.localhost`（Windows），后端 Origin 白名单需为桌面会话放行这两个来源（仅限 `client_type=desktop` 的会话）。

---

## 3. UI 信息架构与导航树

### 3.1 导航树

```
登录页（账号密码；首次 root 强制改密）
└── 主框架（顶栏：当前用户 / 角色 / 切换项目 / 通知铃铛）
    ├── 【日常工作区 Workspace】
    │   ├── 1. 工作台 Dashboard（默认首页）
    │   ├── 2. 项目 Projects
    │   │     └── 项目详情 Project（Tab）
    │   │         ├── 2.1 流水线 Pipeline（原「需求工作台」：流程图 + 节点侧边栏 + 阶段操作）
    │   │         ├── 2.2 审阅与门禁 Gates（本项目全部待审批节点；含 UI 变体审阅 = 原 Pack 审阅台）
    │   │         ├── 2.3 任务看板 Tasks（TDD red/green 证据、依赖图、作业进度）
    │   │         └── 2.4 运行日志 Logs（SSE；按用户/Agent/系统过滤）
    │   └── 3. 审批中心 Approvals（跨项目「我的待办」，与 Dashboard 待办卡片同源）
    ├── 【个人区】
    │   └── 4. 个人设置 Profile（改密、我的 API Token、通知偏好）
    └── 【系统管理区 Admin】（仅可见于拥有任一管理权限的用户）
        ├── 5. 用户与权限 Users & Roles（用户生命周期、角色、项目级授权）
        ├── 6. AI 模型 LLM & Secrets（全局 Profile / Endpoint / 密钥；项目级覆盖）
        ├── 7. 平台设置 Settings（并行上限、默认模型、会话策略、项目暂停/归档）
        └── 8. 审计日志 Audit（按用户/项目/类型/时间检索 events）
```

### 3.2 页面说明与权限控制点

| 页面 | 定位 | 核心模块 | 权限控制点 |
|------|------|----------|------------|
| 1 工作台 | 登录默认页，聚合全局状态 | **我的待办**：按当前用户权限过滤的待审批节点（ADR Accept / Spec Approve / 归类确认 / 最终验收 / UI 变体 approve·reject / 升级人工裁决），一键跳转；**运行中任务**：`jobs` 表中 running/interrupted 的作业、进度、失败告警；**最近项目**：`project_visits`；**指标**：待审批数、运行中/已完成作业数、近 24h 模型调用成功率（来自 LLM 调用事件） | 菜单：任何登录用户；卡片内容按 `gate:*`、`project:*` 过滤；无 `gate:*` 的用户不显示待办卡片 |
| 2 项目 / 2.x 详情 | 日常工作主入口 | 项目列表（状态 active/paused/archived）、新建向导；详情四个 Tab | `project:create` 控制新建；`project:update` 控制编辑/暂停/恢复；`project:run`/`task:run` 控制「启动 TDD Build / 运行任务」；`requirement:create` 控制新建需求；`gate:*` 控制各审批按钮（无权限：禁用 + tooltip「需要 gate:adr:accept」） |
| 2.2 门禁 Tab | 把分散在各阶段的审批集中到项目视图 | 平台门禁 + pack `ui_ready` 列表；审阅证据（文档、截图、findings） | `gate:*`（按节点类型分别校验）；pack 审批经平台代理 |
| 3 审批中心 | 跨项目统一处理 | 同 Dashboard 待办，支持批量查看、审阅记录 | `gate:*` |
| 4 个人设置 | 自助 | 改密（强制改密也在此）、API Token 创建/撤销（只能创建不含 `gate:*` 的令牌，除非持有对应权限且二次确认） | 仅本人 |
| 5 用户与权限 | 管理员 | 用户 CRUD、启用/禁用、重置密码、角色分配（全局/项目级） | `user:manage`、`role:manage`；root 不可被禁用/删除 |
| 6 AI 模型 | 模型管理员 | Profile/Endpoint CRUD、连通性检查、密钥录入（只写不读） | `llm:profile:manage`、`secret:manage` |
| 7 平台设置 | 管理员 | 并发、默认模型、会话时长、锁定策略 | `settings:manage` |
| 8 审计日志 | 管理员 / 审批人 | 按 actor/项目/类型检索；导出 | `event:read`（管理员看全部；审批人看本人相关） |

### 3.3 现有 6 页面的映射

| 现页面 | 去向 |
|--------|------|
| Projects | 2 项目 + 2.x 项目详情 |
| 需求工作台 | 2.1 流水线（流程图/侧边栏保留） |
| Task 看板 | 2.3 任务看板 |
| 运行日志 | 2.4 运行日志 + 8 审计日志 |
| ui-flow Pack 审阅台 | 2.2 门禁 Tab 内的「UI 变体审阅」（平台代理审批，保留全部 pack 能力） |
| Settings | 拆为 4 个人设置 + 6 AI 模型 + 7 平台设置 |

---

## 4. 分阶段路线图

> 每阶段开始前先把 §5 对应决策点写成 ADR（Proposed），由人工 Accept 后再实现；阶段结束更新 PLAN、CHANGELOG、`docs/reviews/` 评审记录。

### M16 账号与 RBAC 底座（后端为主，预计 1 个里程碑）

**交付物**
- `accounts.py`（用户/会话/API Token/root 引导/锁定/改密）、`rbac.py`（角色、权限码、作用域、`require_perm` 依赖与服务层校验）、`jobs.py`（后台作业队列，替代同步长请求）
- 所有门禁端点改为「`by` 取自会话 + 权限校验 + 审批记录写 `actor_user_id`」；`events` 带 actor
- CLI：`signet login`（交互式，保存 API Token 到 `~/.signet/credentials`，权限 600）、`signet user|role|token` 子命令；CI/Agent 使用的令牌默认不含 `gate:*`
- 前端最小改动：账号密码登录页、`/api/me`、顶栏用户菜单、按权限禁用审批按钮
- 迁移：旧数据目录自动迁移；历史审批标记 legacy（`actor_user_id=NULL`）
- 测试：pytest（认证/锁定/撤销/越权/伪造 by/迁移）+ Node E2E（多角色登录 → 越权 403 → 有权限审批成功并绑定用户）

**风险**：现有 E2E 与 29+ pytest 全部依赖 header token，需要同步改造；scrypt 在个别 OpenSSL 构建不可用（已设计回退）；`by` 语义变化影响 CLI 脚本。

**验收标准（可测）**
1. 首次启动无用户时按环境变量/一次性密码引导 root，首次登录强制改密。
2. 禁用用户登录 403；连续 10 次失败锁定；登出/改密后旧会话 401。
3. API Token 仅存哈希；撤销后 1 次请求内生效；无 `gate:*` 作用域的令牌调用任何门禁端点 403。
4. `developer` 角色调用 ADR Accept / Spec Approve / 最终验收 → 403（HTTP 与服务层各测一次）；`gatekeeper` 成功，且 `decisions.actor_user_id` = 当前用户。
5. 客户端伪造 `by` 与会话用户不一致 → 403。
6. 旧数据目录启动后自动迁移，legacy 审批可读。

### M17 工作台与 UI 重组（前端为主）

**交付物**
- 工作台四模块（待办 / 运行中 / 最近项目 / 指标）与审批中心；导航树重组为「日常工作区 / 个人区 / 系统管理区」；权限驱动的菜单显隐与按钮状态
- 后端：`GET /api/me/approvals`（跨项目、按权限过滤，含 pack `ui_ready`）、`GET /api/jobs`、`GET /api/metrics/overview`、`project_visits`；长请求改为后台作业 + SSE 进度
- pack 门禁代理（`POST /api/projects/:id/pack/:feature/approve|reject|adr-accept`）
- 审计日志页；个人设置页（改密 / API Token）

**风险**：`build/start` 等由同步改异步会改变 E2E 断言与时序；待办聚合需要读取各项目 `specs/*/gate.json`（pack 产物）并处理缺失/损坏文件；权限矩阵在前端重复实现可能与后端漂移（前端只做显隐，后端为准）。

**验收标准**
1. 两个不同角色登录，工作台卡片与菜单可见性符合 §3.2 矩阵；无权限按钮禁用并提示所需权限码。
2. 待办数量与各项目门禁节点数一致；处理后卡片即时消失。
3. `build/start` 返回 202 + job_id，SSE 可看到进度；服务重启后 running 作业变为 interrupted 且可重试。
4. pack approve 经平台代理后 `gate.json` 记录的 `by` 为登录用户，且无权限用户 403。
5. Node E2E：多角色登录 → 工作台 → 审批 → 任务进度 → 审计日志可见 actor。

### M18 桌面端封装与更名发布（v4.0.0）

**交付物**
- `desktop/`（Tauri v2）：sidecar 后端自动拉起/回收、首次运行向导（展示 root 一次性密码并强制改密）、远程服务器模式、系统托盘、桌面通知（gate pending / run failed / escalated / job done）
- 更名：仓库、npm/PyPI 包名、CLI（`signet` 主命令 + `code-agent`/`ui-flow` 过渡别名）、数据目录迁移、品牌与文档（`docs/migration-v4.md`、CHANGELOG 4.0.0）
- CI：三平台桌面构建（macOS arm64/x64、Windows x64、Linux AppImage），签名/公证流程文档

**风险**：PyInstaller 产物体积与杀软误报；macOS 签名/公证需要开发者账号；Tauri 工具链使 CI 变慢；仓库改名影响外部链接（GitHub 重定向可缓解）；候选名商标风险。

**验收标准**
1. 三平台安装包启动后无需命令行即可登录使用；退出后无残留 sidecar 进程。
2. 触发门禁待审批 / 作业失败时桌面收到通知，点击直达对应节点。
3. 远程模式可连接内网部署的服务端并保持通知可用。
4. 旧命令 `ui-flow init`、`code-agent status` 在 4.0.0 仍可用并打印迁移提示；`npx github:vince6799/ui-flow init` 可用。

---

## 5. 需要拍板的关键决策点（ADR 候选）

| # | ADR（建议前缀） | 取舍 | 推荐默认 | 备选 |
|---|-----------------|------|----------|------|
| 1 | `auth-0001` 认证与会话 | 口令哈希、会话载体 | 标准库 scrypt（回退 PBKDF2）；**服务端不透明会话**（Web `HttpOnly` Cookie + CSRF，桌面/CLI Bearer），不用 JWT（撤销与审计更简单） | argon2id（新增依赖）/ JWT |
| 2 | `auth-0002` API Token 与 Agent 边界 | 令牌默认权限、审批是否允许令牌 | 令牌默认**不含 `gate:*`**；审批仅限交互式会话；授予 `gate:*` 需管理员且二次确认 | 允许令牌审批（风险：Agent 持令牌自批） |
| 3 | `rbac-0001` 权限模型 | 固定角色 vs 权限码 + 作用域 | 权限码 + 内置角色 + 可选项目级作用域；`by` 取自会话；内置角色不可删除 | 仅固定角色（简单但难扩展） |
| 4 | `db-0001` 数据库与迁移 | SQLite only vs 可选 Postgres；迁移框架 | 继续 SQLite（WAL + busy_timeout），新增版本化迁移表（`schema_migrations`，不用 Alembic）；数据访问集中到 `db.py` 以便将来接 Postgres | 引入 SQLAlchemy + Postgres（新增依赖、部署变重） |
| 5 | `jobs-0001` 后台作业 | 进程内 worker vs 独立进程 | 进程内线程池 + `jobs` 表持久化 + 重启恢复（单机足够）；独立 worker 进程留作扩展 | Celery/RQ 等外部队列（与零依赖冲突） |
| 6 | `desktop-0001` 桌面打包 | Tauri vs Electron；后端形态 | Tauri v2 + PyInstaller sidecar；会话存 OS Keychain；与 `platform-0001` 的 D1（Tauri）一致 | Electron（体积/内存大） |
| 7 | `secrets-0001` 多用户下的密钥 | 密钥文件 vs 加密存储 | 保持服务端 `secrets.json`，仅 `secret:manage` 可写、不可读；静态加密密钥来自环境变量或 OS Keychain（桌面） | 每用户独立密钥（审计弱） |
| 8 | `rebrand-0001` 更名与兼容 | 新名、别名、数据迁移 | 采用候选 1（Signet）；`code-agent`、`ui-flow` 作为过渡别名保留一个大版本；数据目录自动迁移；pack 协议文件不改 | 候选 2–8；立即废弃旧名（不推荐） |
| 9 | `gates-0001` 多人会签策略（可延后到 M19） | 单人审批 vs 法定人数 | v4 先单人；`approval_policies`（如最终验收需 2 人）作为扩展点预留字段 | v4 即实现会签 |

---

## 6. 与既有约束的对齐

- **ADR 流程**：M16 开工前先落 `auth-0001/0002`、`rbac-0001`、`db-0001`、`jobs-0001`；M17 前落 pack 门禁代理相关 ADR（可并入 `rbac-0001`）；M18 前落 `desktop-0001`、`secrets-0001`、`rebrand-0001`。
- **人工与 Agent 边界**：Agent 名黑名单保留；审批人改为会话用户且绑定 `actor_user_id`；Agent/CI 令牌默认无门禁权限；`ui-flow` 门禁规则（confirm + 人工姓名 + 复核）由平台代理层复用。
- **零新增 Node 运行时依赖**：前端仍只用 React/Vite；桌面端依赖（Tauri/Rust）隔离在 `desktop/`。
- **现有测试基线**：后端 35 pytest、Node 117（含 E2E）在 M16 全部改造为多用户版本后保持通过。
