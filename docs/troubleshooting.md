# 故障排查手册（Troubleshooting）

按「你看到的讯息」查找。所有 `gate.mjs` 错误都带 `[CODE]`，可直接搜索。

---

## 1. `gate.mjs` 错误码

| 错误码 | 含义 | 处理 |
|--------|------|------|
| `ILLEGAL_TRANSITION` | 当前状态不允许该事件 | `gate.mjs status` 看状态；按 `draft → ui_ready → ui_approved → api_integrated` 顺序走 |
| `HUMAN_REQUIRED` | approve / reject / reintegrate 必须人工执行 | 让人在终端运行；Agent 只能打印命令 |
| `HUMAN_NAME_MISSING` | 没传 `--by <姓名>` | 补 `--by` |
| `AGENT_NAME_REJECTED` | `--by` 命中 `agentNames` 黑名单 | 填真实姓名（配置：`ui-flow.config.json#agentNames`） |
| 「必须由人工执行」 | 非 TTY 且没有 `UI_FLOW_HUMAN_CONFIRM=yes` | 本地终端交互执行；不建议在 CI 审批 |
| `NO_VARIANTS` | `ready` 没给变体 | `--variants specs/<f>/variants.json` |
| `INVALID_VARIANT` | 变体字段不合法（路径、缺四态） | 对照 `specs/_schemas/gate.schema.json#$defs/variant` |
| `DUPLICATE_VARIANT` | 打回后复用了旧 ID | 新变体用 `V<next>` |
| `VARIANT_NOT_FOUND` | approve 的 `--variant` 不存在 | 检查 `gate.mjs status` 的 variants 列表 |
| `REASON_TOO_SHORT` | 打回 / 重集成原因 < 8 字 | 写清楚原因（进入审计记录） |
| `HAS_CONFLICTS` | `api-integration.json.conflicts` 非空 | 这是预期保险：写 `conflicts.md`，由人工 `reject` |
| `DOM_NOT_VERIFIED` | `dom_verified !== true` | 重新核对 `dom-lock.json` 的 testid |
| `INVALID_INTEGRATION` | 集成清单不合法（files 路径、缺字段） | 对照 `$defs/apiIntegration`；`files` 必须是 `api/` 或 `features/<f>/api/` 下 |
| `INVALID_GATE` | gate.json 不符合 Schema 或被手改 | 不要手改；用 CLI 重新走流程 |
| `INVARIANT_*` | `ui_approved` / `state` / `api_integration` 不一致 | 同上，通常是手改导致 |
| 退出码 3（assert-api-allowed） | 门禁阻断 | 先人工 approve |
| `WAIVER_REASON_TOO_SHORT` | `--waive-audit` 原因 < 8 字 | 写清楚豁免原因（进入审批记录） |
| `PLATFORM_VARIANT_MISSING`（ready） | brief `platforms` 声明的平台没有对应变体 | 每个声明平台至少 1 个 `variant.platform` 匹配的变体（v2：`features/<f>/ui/<platform>/V<n>`） |
| `VARIANT_PLATFORM_UNDECLARED` | 变体 `platform` 不在 brief `platforms` 内 | 改 variant.platform 或 brief platforms |
| `INVALID_PLATFORMS` | platforms 为空/未知平台 | 只能 `web|macos|windows|linux|android|ios`，frontmatter 用数组 `platforms: [web]` |
| `以下平台尚未在本仓库启用`（ready） | brief 的 platforms 不在 `enabledPlatforms` | 若已在待办任务：`ui-flow platforms start <platform>`（用户确认）；否则 `platforms add` → `start` 后重试 |
| 平台加了但还不能用（gate ready / check 仍报未启用） | `platforms add` 只进待办任务（`platformTasks` pending），不启用 | 由**用户确认**后执行 `ui-flow platforms start <platform>`；`platforms list` 查看待确认任务 |
| `平台 x 不在待办任务中`（start） | 未先加入待办任务 | `ui-flow platforms add <platform>` 加入待办，再 `platforms start <platform>` |
| `platformTasks(x) 为 pending 但已在 enabledPlatforms`（platforms 步骤） | 手改 config 导致状态不一致 | 执行 `platforms start x`（把任务置 active）或 `platforms remove x` 取消待办 |
| `platforms` 检查步骤失败 | gate 用了未启用平台，或 enabledPlatforms 含未知值 | 同上；或 `ui-flow platforms list` 核对 |
| `至少保留一个启用平台` | `platforms remove` 把全部平台移除 | 保留至少一个（通常 web） |
| `ui-flow: command not found` | 未全局安装 | `npm install -g github:vince6799/ui-flow`，或改用 `npx github:vince6799/ui-flow …` |
| 全局安装的 `ui-flow` 找不到工具包文件 | 在非目标仓库（如工具包仓库）运行了 init | 确保在 UI 开发仓库执行 `ui-flow init`；工具包仓库只开发工作流 |
| 全局安装后建议 | npm global bin 在 PATH | `npm bin -g` 或检查 `npm prefix -g`/bin |
| `VIEW_LOCK_MISSING` / `PLATFORM_VIEW_UNVERIFIED`（integrate） | 某个声明平台缺 `view_locks[p]` 或 `view_verified[p] !== true` | 按平台生成 `specs/<f>/view-lock.<platform>.json` 并在 api-integration.json 补齐 |
| `VIEW_NOT_VERIFIED` | 既无 `view_verified` 也非旧版 `dom_verified` | 使用 v2 字段 `view_locks` + `view_verified`（或先 `migrate-v2.mjs`） |
| `INVALID_INTEGRATION: $.view_locks 属性数 0 < minProperties 1` | 集成清单 `view_locks`/`view_verified` 为空对象 | 至少每个平台一项 |
| `outputs` 步骤里的 `tokens` 失败 | `design/tokens.css` / `design/generated/*` 与 `tokens.json` 不一致 | 运行 `node scripts/gen-tokens.mjs` 重新生成并提交；不要手改生成物 |
| `tokens` 步骤报「缺少生成物」 | 未运行生成器或删了 `design/generated/` | `node scripts/gen-tokens.mjs` |
| 旧仓库 `gate.json` 报 `schema_version 期望常量 2` | 还是 v1 协议 | 运行 `node scripts/migrate-v2.mjs`（先 `--dry-run` 预览） |
| `migrate-v2` 报「目标已存在，跳过移动」 | 迁移目标目录/文件已存在 | 手工核对并清理冲突，或从干净分支重跑迁移 |
| 变体路径不合法（`INVALID_VARIANT`） | 仍是旧布局 `features/<f>/ui/V1` | v2 要求 `features/<f>/ui/web/V1`（含平台段） |
| `audit-report 未通过契约` | 报告缺分类/缺 forbidden:n/越界字段/blocker_count 不符 | 重跑 `ui-audit-guidelines`；`skill-output-check.mjs audit-report --feature <f>` 查看明细 |
| `审计存在 N 个阻塞项，不能直接批准` | 页面上有 blocker 却要 approve | 建议人工 `reject` 交回 brief-to-variants；确需豁免由人工加 `--waive-audit "<原因≥8字>"` |
| `design-direction.md 未通过契约`（ready） | 调子文档缺章节/基调词不可度量/Tier 2/3 未登记/含禁止效果 | 让 `design-director` 重写；`skill-output-check.mjs design-direction --feature <f>` 查看明细 |
| `outputs` 步骤失败 | specs 下已有 design-direction / audit-report 未通过契约，或状态与产物不匹配 | 对应修复或重新生成；可 `--skip outputs` 临时跳过（PR 前必须修） |

## 2. `brief-lint` 报错

| 讯息 | 处理 |
|------|------|
| 缺少 YAML frontmatter | 文件开头加 `---` 块，参考 `specs/_templates/brief.md` |
| 缺少章节 / 顺序不正确 | 七个 `## n.` 标题必须按序存在，含空的 §7 |
| 章节没有有效内容 | §1–§3 不能只有注释或空 bullet |
| 验收标准至少 1 条 | `- [ ] AC1: ...` |
| Assumptions 格式错误 | 必须是 `- ASSUMPTION A1: <内容> — default: <默认> — confidence: high`，分隔符是 `—`（U+2014） |
| 孤儿假设 A1 | §5 某行 `Source` 填 `A1`，或删除该假设 |
| 引用了不存在的假设 A7 | 改为存在的编号或 `user` |
| 包含未完成标记 | 删除 `TBD/TODO/???`；HTML 注释里的不算 |
| `status=ready` 但 `grill_rounds` 超过上限 | frontmatter `grill_rounds` 改为 ≤ 2 |
| design-direction 契约：`基调词必须 5–8 条` / `不可度量` | 按 `skills/design-director/references/tone-rules.md` 改写为可度量描述 |
| design-direction 契约：`对齐表 Tier 2 组件不在 tiers.json` | 改用 Tier 1，或先在 `packages/ui` 独立 PR 登记该组件 |
| audit-report 契约：`缺少分类「x」` / `缺少基线禁止项 forbidden:n` | `checks[]` 必须覆盖 8 个分类 + design-direction §2 的每一条禁止项 |
| audit-report 契约：`越界字段` | 报告只写文字建议，禁止 `patch/diff/changes/fix/dom/css` 字段 |
| brief.md 未通过 lint（`gate.mjs ready`） | 先修 brief；`status` 必须 `ready` |

## 3. 扫描器报错

### `scan-imports.mjs`
- `裸导入被禁包 "antd"`：`features/` 下只能 `import ... from "@ui-flow/ui"`；需要 AntD 组件走 Tier 2 登记。
- `深度导入，请改用包入口`：不要 `../../packages/ui/src/...`，用包入口。
- CSS 的 `@import "antd/dist/reset.css"` 同样被拦；全局 reset 由 `TonicMount` 负责。

### `check-tiers.mjs`
- `未登记的 Tier 2/3 组件`：在 `packages/ui/tiers.json` 登记，Tier 2/3 需要 `reason`（≥10 字）、`tonic_version_checked`、`approved_by: human:<name>`、`approved_at`。
- `陈旧记录`：登记的路径已不存在，删除该条。
- `tier=2 但路径不在 src/antd/`：`path` 目录必须与 `tier` 一致。
- `approved_by 不能是 Agent`：换成真实姓名。
- `未设置 prefixCls`：AntD 适配器必须 `ConfigProvider prefixCls=...`，否则样式污染全局。
- `缺少必填字段 "reason"`：Tier 1 条目不要写空的 `reason`，直接省略。

### `check-boundaries.mjs`
- `[R1]` 业务 UI 变更夹带基础设施：拆 PR；基础设施负责人可用 `--label ui-infra` 放行。
- `[R2] 未审批即变更 api/`：`gate.mjs approve` 后再提交；`api/_*/**` 是豁免区（非功能代码）。
- `[R3] tokens.css 缺少标签`：PR 加 `design-tokens` 标签，本地 `--allow-tokens`。
- `[R2/R6] gate.json 非法`：审批者是 Agent 名 / history 不连续 → 手改无效，重新走 CLI。
- `找不到 specs/<f>/gate.json`：`api/<f>/...` 路径里的 `<f>` 被当作 feature；非功能代码放到 `api/_shared/`。

## 4. CI 失败

| 现象 | 排查 |
|------|------|
| `Agent shims in sync` 失败 | 改了 `SKILL.md` 没同步：本地 `node scripts/sync-agents.mjs` 并提交 |
| `Boundaries & API gate` 失败但本地通过 | 本地没带 PR 标签：`--label <name>`；或本地没 `git fetch origin/main`，`--base origin/main` 才是 CI 的比较基准 |
| 预览评论没出现 | 检查 Actions 权限 `pull-requests: write`；PR 中没有 `specs/*/previews/*.png` 变更时不会评论 |
| brief lint 在 PR 上红 | brief 仍是模板/草稿：要么完成 brief，要么 PR 标记为 draft 并接受红灯直到 brief ready |
| `npm test` 在 CI 红 | Node 版本 < 20：workflow 固定 Node 22 |

## 5. Worktree 问题

| 现象 | 处理 |
|------|------|
| `worktree.sh` 报分支已存在 | `git worktree add <path> feature/<f>` 手动挂载；或删除旧分支 |
| 合并时报 `specs/<f>/gate.json` 冲突 | 两个分支改了同一功能的 gate：以审批记录为准，保留两边 `history`，然后 `gate.mjs validate` 必须通过 |
| worktree 内 `npm run check` 找不到 schema | 脚本按自身位置找 `specs/_schemas`，必须整套复制 `scripts/` 与 `specs/` |
| 清理 | `git worktree remove <path>`；`git worktree prune` |

---

## 6. Tonic UI v3 版本适配

所有 Tonic 相关代码只在 `packages/ui/src/tonic/`：

| 文件 | 作用 | 升级时检查 |
|------|------|-----------|
| `provider.tsx` | `TonicMount`、`tonicTheme()`、`TONIC_UI_ADAPTER_VERSION` | Provider props、`cssReset` 签名、主题 token 键名 |
| `index.ts` | 对业务暴露的 Tier 1 组件 | 组件是否改名/移除 |
| `../tiers.json` | `tonic_version_checked` | 升级后把 Tier 2/3 条目的 `tonic_version_checked` 更新为新版本，重新评估是否能回迁 Tier 1 |

升级步骤：
1. 改 `packages/ui/package.json` peer 范围，安装新版本。
2. 跑 `npm test`（静态）+ 业务仓库的组件测试。
3. 更新 `TONIC_UI_ADAPTER_VERSION`、`tonic_version_checked`，在 PR 描述里列出 Tier 2/3 是否可回迁。
4. PR 带 `ui-infra` 标签，CODEOWNERS 评审。

Skill 不感知 Tonic API：`brief-to-variants` 只要求「Tier 1 组件从 `@ui-flow/ui` 导入」。

---

## 7. 降级审批 SOP（Tier 2 / Tier 3）

```
Agent 写 specs/<f>/needs-components.md 并停止
        │
        ▼
基础设施负责人评估：Tonic UI v3 是否已提供？
   ├─ 是 → 在 src/tonic/index.ts 导出，Tier 1，无需登记
   └─ 否
        ▼
独立 PR：实现到 src/antd/<name>/（Tier 2，必须包在 AntdAdapter 内）
              或 src/custom/<name>/（Tier 3，只用 tokens.css 变量）
        ▼
tiers.json 登记：id · name · tier · path · reason(≥10) · tonic_version_checked · approved_by: human:<name> · approved_at · replacement_plan
        ▼
node scripts/check-tiers.mjs 通过 → 导出到 index.ts → PR 带 ui-infra 标签 → CODEOWNERS 评审合并
        ▼
功能分支 rebase 后，brief-to-variants 从 @ui-flow/ui 使用该组件
```

禁止：
- 在功能分支上直接新增 `packages/ui/src/antd|custom` 组件（R1 + R5 双重拦截）。
- 用 Agent 名字作为 `approved_by`。
- 为了绕过登记把 AntD 组件放进 `features/`（R4 拦截）。

---

## 8. Agent 无视「暂停等审批」怎么办

四层兜底，任一层都能挡住：
1. **Skill 层**：每个 `SKILL.md` 末尾 `<STOP>` 块 + 固定话术。
2. **CLI 层**：`approve` / `reject` 需要 TTY 确认或 `UI_FLOW_HUMAN_CONFIRM=yes`；Agent 名黑名单。
3. **状态机层**：`ui_approved` 与 `state` 不变量、`history` 重放，手改 `gate.json` 直接报 `INVALID_GATE`。
4. **CI 层**：`check-boundaries.mjs` 对每个 `api/` 变更重新校验 gate；`sync-agents --check` 防止 Skill 被悄悄改掉。

如果某个 Agent 仍然尝试自我审批，它会在第 2 层得到 `HUMAN_REQUIRED`；此时请把终端中的审批命令交给人工。

---

## 9. `init` / 多 Agent 入口

| 现象 | 排查 |
|------|------|
| `init --status` 显示 `— 未启用` | 该 Agent 的入口根目录不存在（例如只用 `--agents pi` 初始化过）。需要时重新运行 `init --agents claude,pi,codex,cursor` |
| `入口与源不一致：.claude/skills/x 与 skills/x 不一致` | 软链接目标被改或指向错误；`node scripts/sync-agents.mjs` 重建 |
| `分叉：features/.../SKILL.md 不是软链接，且不在 skills/ 下` | 仓库内出现了 `skills/` 之外的 `SKILL.md` 副本；删除副本或移入 `skills/` 并重新同步 |
| `陈旧入口：.claude/skills/x 没有对应的 skills/x` | skill 被删除但入口残留；删除该入口目录 |
| `副本模式入口校验失败` | `--copy` 模式下入口目录内容与 `skills/<name>` 不一致；`init --copy` 重新生成 |
| `目标在 git 仓库子目录内，提升到仓库根` | 正常提示：`--target` 指向子目录时自动改为仓库根 |
| `不是 git 仓库；建议在仓库根目录运行` | 目标未 `git init`；CI 与门禁依赖 git，建议先初始化 |
| 重复 `init` 后我的 `ui-flow.config.json` 没变 | 设计如此：目标仓库拥有的文件默认保留；需要恢复默认加 `--force` |
| macOS 上状态显示 `/private/var/...` | `/var` 是 `/private/var` 的符号链接，`init` 已按真实路径比较，无需处理 |
| `npx github:vince6799/ui-flow init` 很慢 | 首次需要克隆仓库；之后走 npx 缓存。也可 `git clone` 后用 `node scripts/init.mjs --target` |

### 入口与源的对应关系

| Agent | 入口 | 形态 | 校验方式 |
|-------|------|------|----------|
| Claude Code | `.claude/skills/<name>` | 软链接 → `../../skills/<name>` | `readlink` 与预期目标比对 |
| Pi | `.agents/skills/<name>` | 同上 | 同上 |
| Cursor | `.cursor/rules/ui-flow-<name>.mdc` | 生成副本 | 正文与 `SKILL.md` 逐字节比对 |
| Codex / 通用 | `AGENTS.md` | 生成索引 | 重新渲染后比对 |

CI 的 `Agent shims in sync` 步骤即 `node scripts/sync-agents.mjs --check`，包含以上比对与分叉扫描。

---

## 10. `ui-flow serve`（Server Web 页面 / 审批门户）

| 现象 | 原因 | 处理 |
|------|------|------|
| 页面提示 token 不正确（API 401） | token 输错或进程重启后旧 token 失效 | 使用**当前终端进程**打印的 token；重启 server 后 token 会重新生成 |
| `EADDRINUSE` / 端口已被占用 | 4173 被占用 | `ui-flow serve --port 4174`（或 `--port 0` 自动分配） |
| `! 警告：正在监听 0.0.0.0` | 显式 `--host 0.0.0.0` 局域网暴露 | 仅受信网络临时使用；用后 `Ctrl+C` 关闭；默认改回 `127.0.0.1` |
| 403 `CSRF_REQUIRED` | 写请求缺少/错误 `X-CSRF-Token` | 页面刷新后会重新获取 `/api/session` 的 csrf；脚本调用需先 GET session |
| 403 `BAD_ORIGIN` | 跨站提交（Origin 与 Host 不一致） | 只用服务同源页面提交；不要从其它站点/代理脚本调用 |
| 403 `HUMAN_CONFIRM_REQUIRED` | 请求缺 `confirm: "human-reviewed"` | 人在页面勾选「我已人工审阅」；脚本调用必须显式带该字段（属于人工确认，Agent 不得代劳） |
| 403 `AGENT_NAME_REJECTED` | `by` 填了 Agent 名（claude/codex/pi…） | 填真实姓名（`ui-flow.config.json#agentNames` 可调黑名单） |
| 400 `AUDIT_BLOCKERS` | audit 有 blocker 未填 waiver | 填豁免原因（≥8 字）或先 `reject` 交回 brief-to-variants |
| 400 `AUDIT_CONTRACT` | `audit-report.json` 未通过契约 | 页面会显示契约失败；重新运行 `ui-audit-guidelines` |
| 400 `REASON_TOO_SHORT` | reject 原因少于 8 字 | 写清楚原因（进入审计记录） |
| 409 `ILLEGAL_TRANSITION` | 状态冲突（并发/重复审批；或当前不是 `ui_ready`） | 刷新页面看最新 state；需要时先 `ready` 或处理当前状态 |
| 404 变体不存在 / feature 不存在 | 选错变体或尚未 `gate init` | 检查 gate.json 的 variants 列表 |
| 预览图 401/403/415 | 图片请求缺少 token；路径穿越；非图片格式 | 页面会自动带 `?token=`；只允许 png/jpg/jpeg/webp 且必须位于 `specs/<f>/previews/` |
| 打回后仍有 `api/` 文件 | reject 未勾选 `--purge` | 重新 reject 时勾选「同时清理 api/ 产物」，或手工删除已登记文件 |
| 想给别的同事看 | 默认仅本机 | 不建议；如必须临时 `--host 0.0.0.0` 并当面交付 token，用完立刻关闭 |

---

## 11. 多平台（v2.0 M7–M9）

| 现象 | 处理 |
|------|------|
| `未登记的 Tier 2 组件：packages/ui-mobile/src/adapters/...` | 在 `packages/ui-mobile/tiers.json` 登记（`platform`、`tier: 2`、`reason`、`tonic_version_checked`、`approved_by: human:<name>`、`approved_at`） |
| `platform=web 与包路径不一致（期望 packages/ui/）` | 组件的 `platform` 与包不对应：web→`packages/ui`，macos/windows/linux→`packages/ui-desktop`，android/ios→`packages/ui-mobile` |
| `tier=2 但路径目录是 tonic/` | Tier 目录固定：1→`tonic/`，2→`antd/` 或 `adapters/`，3→`custom/` |
| `平台 android 越界导入` / `_shared 不得导入平台 UI 包` | 各平台只能导入各自 UI 包：web `@ui-flow/ui`；桌面 `@ui-flow/ui-desktop` + `@ui-flow/ui`；移动 `@ui-flow/ui-mobile`；`ui/_shared` 不得导入任何平台 UI 包 |
| `业务直接导入 @tauri-apps/api 被拦` | Tauri API 只能经 `packages/ui-desktop/src/adapters/tauri-adapter/` 暴露，业务从 `@ui-flow/ui-desktop` 导入 |
| Kotlin/Swift 的 `import native-base` 被拦 | 原生语言按 `platforms.<p>.bannedImports` 扫描 `import` 语句，改走已登记适配器 |
| `缺少分类「dpi-scaling」` / `「touch-target」` 等 | 平台审计分类按 `variant.platform` 必需：桌面 4 类、移动 4 类，基线见 `skills/ui-audit-guidelines/references/platforms/<p>.md` |
| `PLATFORM_MISMATCH`（approve --platform） | `--platform` 必须与 `--variant` 的平台一致；先 `gate.mjs status` 看变体平台 |
| `capture-previews --check` 报缺失/空文件 | 按 `--print` 输出的平台适配器命令（或 `docs/ui-flow/platforms/tauri.md` / `react-native.md`）生成四态截图并提交；空文件不算产出 |
| D3=B 拆 feature 后一个平台打回影响别的平台 | 不应发生：每个 `<feature>-<platform>` 独立 `gate.json`；确认是否误改同一 feature 目录 |
| 桌面/移动包未安装到业务仓库 | 重新运行 `ui-flow init`（`packages/ui-desktop` / `packages/ui-mobile` 属 OWNED，缺失时会安装） |

---

## 12. ADR（`check-adr` / `ui-flow-check` 的 `adr` 步骤）

| 现象 | 原因 | 处理 |
|------|------|------|
| `编号不连续（feature=x）` / `编号重复` | 同一 feature 内序号跳号或重复 | 每个 feature 从 `0001` 连续编号（`x-0001`、`x-0002`…）；不同 feature 允许相同序号 |
| `frontmatter.adr=... 与文件名编号 x-0001 不一致` | 文件名与 frontmatter `adr` 不匹配 | 文件名 `<feature>-<NNNN>-<slug>.md` 与 `adr: "<feature>-<NNNN>"` 保持同一完整编号（如 `gate-0002`） |
| `frontmatter.adr 必须是 <feature>-<NNNN>` | 编号未带 feature 前缀或格式不对 | 改为 `<feature>-<NNNN>`（如 `portal-0002`）并重命名文件为 `<feature>-<NNNN>-<slug>.md` |
| `缺少章节「## 候选方案」` / `候选方案至少 2 个` | 没按 `_template.md` 写 | 按模板补全 7 个章节；候选方案 ≥2 个 `### 方案 ...` |
| `被拒方案「...」必须写明原因` | 标了「（被拒）」但缺 `被拒原因：...` | 补一行 `- 被拒原因：...`（非空） |
| `accepted ADR 的 deciders 不得是 Agent` | Agent 自评 Accepted | 由人工评审并把 `deciders` 改为真实姓名（Agent 只能保留 `proposed`） |
| `status=superseded 必须填写 superseded_by` / `未回引 supersedes` | 替代链单向或断链 | 旧 ADR：`status: superseded` + `superseded_by: ["新编号"]`；新 ADR：`supersedes: ["旧编号"]`（双向） |
| `索引与 ADR 文件不一致` | 增/改 ADR 后未更新索引 | `node scripts/check-adr.mjs --sync-index` 后提交 |
| `[ADR] 架构性变更缺少 ADR` | 改了 `scripts/lib/**`、`specs/_schemas/**`、`skills/**` 等受保护路径但同批无 `docs/adr/<feature>-NNNN-*.md` | 写 ADR（Proposed）并随 PR 提交；或 PR 加 `adr-not-needed` 标签并在 PR 描述说明理由 |
| `feature x 缺少 ADR`（ready/check） | feature 没有 `docs/adr/x-NNNN-*.md` | 由 brief-griller 起草（或手写）`docs/adr/x-0001-<slug>.md`（status proposed）；编号前缀必须是 feature 名 |
| `FEATURE_ADR_NOT_ACCEPTED`（approve） | feature ADR 仍为 proposed | 人工审阅后执行 `node scripts/check-adr.mjs --accept x-0001 --by <姓名>`（Agent 不得代劳）；全部 ADR accepted 后再 approve |
| `DESIGN_CONTRACT`（approve） | 审批前复检 `design-direction.md` 未通过契约 | 让 design-director 重新生成并过 `skill-output-check.mjs design-direction` |
| `PLATFORM_NOT_ENABLED`（approve） | gate 的 platforms 中存在未启用平台 | 由用户确认后 `ui-flow platforms add` → `start` 后再 approve |
| `ADR_NOT_PROPOSED`（accept） | ADR 已是 accepted/rejected 等 | 仅 proposed 可 accept；已 accepted 无需重复 |
| `AGENT_NAME_REJECTED`（accept） | `--by` 填了 Agent 名 | 填真实人工姓名；Accepted 必须由人设置 |
| `「accept ...」必须由人工执行` | 非 TTY 且未设 `UI_FLOW_HUMAN_CONFIRM=yes` | 在终端交互运行（输入 yes），或由人工显式设置环境变量 |
| 审批后新增 proposed ADR 导致 integrate 失败 | integrate 复检所有 feature ADR 需 accepted | 人工 accept 新 ADR 后重跑 integrate |
| 业务仓库运行 `check` 没有 `adr` 步骤 | 未启用 `docs/adr`（`init` 把 ADR 参考放在 `docs/ui-flow/adr/`） | 需要 ADR 制度时在业务仓库建 `docs/adr/`（复制 `docs/ui-flow/adr/` 的模板与索引）；否则自动跳过 |
| `check-adr --changed` 没触发覆盖检查 | 没有传 `--changed` / `--base` | 本地用 `--changed <list-file>`，CI 在 PR 步骤用 `--base origin/<base>` |

---

## 13. 平台验证 / 截图执行 / 浏览器 E2E（v2.5）

| 现象 | 处理 |
|------|------|
| `verify-platforms` 中 `tsc skipped` | 本机未安装 tsc：安装 typescript 或设置 `UI_FLOW_TSC`；skipped 不算失败 |
| `tsc failed` | 看输出修复类型/语法（如 JSX 引号缺失、类型不一致）；peer 依赖未安装时由 `packages/types/peers.d.ts` shim 支撑静态校验 |
| `verify-platforms` 构建平台 `skipped` | 该平台未配置 `platforms.<p>.verifyCommand` 或工具链缺失；`--require-build` 会把 skipped 判失败，用于 CI 强制真实构建 |
| `capture-previews --run` 全 skipped | 该平台适配器无直接命令：在 `ui-flow.config.json#platforms.<p>.previewCommand` 配置 argv（占位符 `{outFile}` 等） |
| `--run` 报 `missing` | 命令不存在（未装 Playwright/tauri-driver/Detox 等）；安装工具链或加 `--allow-missing` 优雅跳过 |
| `--run` 报 `failed` | 命令非零退出或命令成功但产物缺失/为空；看原因重试 |
| 浏览器 E2E 被跳过 | 本机无 Chrome/Chromium 或 Node 无 WebSocket；设置 `CHROME_BIN` 后重跑 `node --test tests/web-portal-e2e.test.mjs` |
| E2E 等待超时 | 确认 `ui-flow serve` 启动正常、页面未被 CSP/插件阻止；E2E 会真实启动 serve 与 headless Chrome |

