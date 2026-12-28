# 接入指南（Getting Started）

本指南面向三类角色：**接入工程师**（把 ui-flow 装进业务仓库）、**Agent 操作者**（日常驱动工作流）、**人工审批者 / 基础设施负责人**。

---

## 1. 接入工程师：装进业务仓库

### 1.1 复制基础设施

把以下目录/文件复制到业务仓库根目录（或以 git submodule / 包的形式引入）：

```
specs/            （含 _schemas、_templates、README.md）
skills/
scripts/
packages/ui/      （若已有 packages/ui，只需合并 src/tonic|antd|custom 与 tiers.json）
design/tokens.css （若已有令牌文件，改 ui-flow.config.json#tokensFile 指向它）
.github/workflows/ui-gatekeeper.yml
.github/CODEOWNERS
.claude-plugin/plugin.json（可选，Claude Code 插件）
```

然后：

```bash
node scripts/sync-agents.mjs          # 生成 .claude/skills · .agents/skills · .cursor/rules · AGENTS.md
npm test                              # 跑一遍 27 个用例确认环境
```

### 1.2 调整 `ui-flow.config.json`

| 字段 | 说明 |
|------|------|
| `uiPackageName` | 业务代码导入的包名，默认 `@ui-flow/ui`；改成你们的别名也可以 |
| `featuresDir` / `specsDir` / `apiDirs` | 目录约定；`features/*/api` 表示功能内 api 目录也受门禁 |
| `apiExempt` | 不受门禁的非功能路径，默认 `api/_*`（下划线前缀 = 基础设施） |
| `bannedImports` | `features/` 禁止裸导入的包 |
| `agentNames` | 审批/打回时的 Agent 名黑名单 |
| `labels` | CI 放行标签名 |

### 1.3 GitHub 设置

1. **Labels**：创建 `design-tokens`、`ui-infra`。
2. **Branch protection（main）**：
   - Required checks：`Gate & static checks`
   - Require review from Code Owners：开启（让 `packages/ui`、`design/tokens.css`、`gate.json` 的变更必须由负责人评审）
   - 禁止 force push（保护 `gate.json` 历史）
3. **CODEOWNERS**：把 `@your-org/ui-infra`、`@your-org/ui-approvers` 换成真实团队。
4. **Workflows 权限**：`ui-gatekeeper.yml` 需要 `pull-requests: write`（预览评论），默认 GITHUB_TOKEN 权限若为 restricted，请在 Settings → Actions → Workflow permissions 中勾选 "Allow GitHub Actions to create and approve pull requests"（只需 read/write 即可）。

### 1.4 Tonic UI v3 适配

- 业务仓库安装 `@tonic-ui/react@^3`，`packages/ui/package.json` 已声明 peer 依赖。
- **所有** Tonic 导入只能出现在 `packages/ui/src/tonic/`；需要暴露新组件时在 `src/tonic/index.ts` re-export。
- 升级 Tonic 版本：改 `src/tonic/provider.tsx`，更新 `TONIC_UI_ADAPTER_VERSION` 与 `tiers.json` 中的 `tonic_version_checked`，详见 `docs/troubleshooting.md#tonic-ui-v3-版本适配`。

---

## 2. Agent 操作者：日常流程

### 2.1 开一个功能

```bash
bash scripts/worktree.sh order-list        # ../<repo>-wt/order-list，分支 feature/order-list
cd ../<repo>-wt/order-list
```

### 2.2 驱动 Skill

| 步骤 | 对 Agent 说 | Agent 会做 | Agent 不会做 |
|------|-------------|-----------|--------------|
| 1 | 「用 brief-griller 处理这个需求：……」 | init gate、写草稿 brief、最多 2 轮选择题 | 写代码、无限追问 |
| 2 | 回复选择题（如 `1B 2A`）或「跳过」 | 更新 brief，`status: ready` | 继续第 3 轮 |
| 3 | 「继续，出变体」 | brief-to-variants：V1/V2 + 四态截图，`gate → ui_ready` | 审批、写 api/ |
| 4 | **人工**在终端审阅截图后执行 approve / reject | ui-gatekeeper：呈审、确认落盘 | 代替人工审批 |
| 5 | 「继续，接入 API，接口定义在 api/openapi.yaml」 | api-integrator：门禁校验、DOM 锁、映射、`gate → api_integrated` | 改 UI、绕过门禁 |

### 2.3 提交与合并

```bash
npm run check                                             # 本地静态检查
node scripts/check-boundaries.mjs --base main             # 模拟 CI 的 PR 门禁
git push -u origin feature/order-list                     # 开 PR
```

PR 上 CI 会：跑全部检查 → 挂载 `specs/*/previews/*.png` 为 artifact 并评论索引 → 拦截任何违规。

### 2.4 多 Agent 并行

每个功能一个 worktree，Agent 只写 `specs/<f>/**` 与 `features/<f>/**`，因此：
- Claude Code / Codex / Cursor 可以同时跑不同功能，`gate.json` 天然按功能隔离，不会串写。
- 需要新组件时 Agent 会写 `specs/<f>/needs-components.md` 并停下，由基础设施负责人在 `packages/ui` 独立 PR 中处理。

---

## 3. 人工审批者 / 基础设施负责人

### 3.1 审批（approve）

```bash
node scripts/gate.mjs status --feature order-list          # 确认 state=ui_ready
# 打开 specs/order-list/previews/*.png 与 checklist.md
node scripts/gate.mjs approve --feature order-list --by 张三 --variant V2 --checklist specs/order-list/checklist.md
# 终端会要求输入 yes 确认
```

### 3.2 打回（reject）

```bash
node scripts/gate.mjs reject --feature order-list --by 张三 --reason "错误态缺少重试入口" [--purge]
```

- `--purge`：删除上次 API 集成登记的 `api/` 文件（审批后/接入后打回时务必加）。
- 打回后 Agent 需从 **新的 V<n>** 重做变体。

### 3.3 组件降级审批（Tier 2/3）

当 `specs/<f>/needs-components.md` 出现时：

1. 确认 Tonic UI v3 确实不提供（查 `tonic_version_checked`）。
2. 在独立 PR 中实现组件到 `packages/ui/src/antd/<name>/` 或 `src/custom/<name>/`。
3. 在 `packages/ui/tiers.json` 登记：`tier`、`path`、`reason`（≥10 字）、`tonic_version_checked`、`approved_by: "human:<姓名>"`、`approved_at`、`replacement_plan`。
4. `node scripts/check-tiers.mjs` 通过；PR 带 `ui-infra` 标签；CODEOWNERS 评审。
5. 在 `src/antd/index.ts` / `src/custom/index.ts` 导出，业务侧即可从 `@ui-flow/ui` 使用。

---

## 4. 各 Agent 如何加载同一套 Skill

| Agent | 读取位置 | 生成方式 |
|-------|----------|----------|
| Claude Code | `.claude/skills/<name>/SKILL.md`（符号链接到 `skills/`） | `node scripts/sync-agents.mjs` |
| pi / 其它支持 `.agents/skills` 的 Agent | `.agents/skills/<name>/SKILL.md` | 同上 |
| Cursor | `.cursor/rules/ui-flow-<name>.mdc` | 同上 |
| Codex | `AGENTS.md`（技能索引 + 硬规则） | 同上 |
| Claude Code 插件市场 | `.claude-plugin/plugin.json` | 直接安装 |

CI 会执行 `node scripts/sync-agents.mjs --check`，任何 `SKILL.md` 改动后忘记同步都会失败。Windows 下用 `--copy` 生成文件副本代替符号链接。

---

## 5. 自定义

- **改协议**：先改 `specs/README.md` 与 `specs/_schemas/*.json`，再改 `scripts/`，最后更新 Skill 文本；按 `docs/CHANGELOG.md` 的兼容规则升版本。
- **加规则**：在 `scripts/check-boundaries.mjs` 增加 `R<n>` 并同步到 `specs/README.md §4` 与 `README.md`。
- **换 UI 库**：只改 `packages/ui/src/tonic/`（Tier 1 收口）与 `ui-flow.config.json#bannedImports`。
