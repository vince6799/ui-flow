# 工作流与 Skills 系统开发 Plan v1.1（聚焦基础设施本身）

> v1.0.0 已交付（见 `docs/CHANGELOG.md`）。本版为 **v1.1 增量**：新增审美与审计两个 Skill、多 Agent 入口防分叉、对应任务与验收标准。增量条目以【v1.1】标注。
> 路径约定：Plan 中的 `.skills/` 即仓库单一事实源 `skills/<name>/SKILL.md`；`.claude/skills`、`.agents/skills`、`.cursor/rules`、`AGENTS.md` 均为薄引用（见 §2 M4）。

本计划只规划**工作流引擎、Skills 规范、门禁协议与自动化校验**的开发与迭代（不包含业务功能页面开发），目标是交付一套可复用、可测试、可支持多人并发的 Agent UI 工作流包。

---

## 1. 交付物边界

- **Skill 包（6 个，单一事实源 `skills/`）**：
  - 工作流主线：`brief-griller`、`brief-to-variants`、`ui-gatekeeper`、`api-integrator`（含 Prompt/指令契约、输入输出 Schema、失败回退协议）。
  - 【v1.1】审美与审计：`design-director`（定调子，反 AI 模板腔）、`ui-audit-guidelines`（门禁前交互与可访问性审计，只出报告不改 DOM）。
- **门禁与状态机**：`specs/<feature>/gate.json` 校验器、状态流转规则、人工审批记录格式。
  - 【v1.1】新增两份输出契约：`design-direction.md`（调子）与 `audit-report.json`（审计），由 `scripts/skill-output-check.mjs` 校验；`approve` 前要求 audit `blocker_count === 0`（或人工 `--waive-audit`），`ready` 前要求 `design-direction.md` 通过契约。
- **组件隔离底座**：`packages/ui` 的 Tonic UI v3 挂载、AntD 隔离适配器、Tonic 风格自建模板与静态扫描规则（Tier 1 → 2 → 3 规则不变；design-director 只能引用 Tier 1 或 `tiers.json` 已登记层级）。
- **CI/Git 护栏**：`.github/workflows/ui-gatekeeper.yml`、目录越界检测、防裸导入脚本、Worktree 协作规范。
  - 【v1.1】多 Agent 入口与源文件一致性/防分叉检查（`sync-agents.mjs --check` 扩展：仓库内不得存在 `skills/` 之外的 `SKILL.md` 副本、入口必须解析到同一字节）。

---

## 2. 开发里程碑与任务拆解

### M1：协议与 Schema 设计（Day 1–2）
- [x] 定义 `brief.md` 必填章节与 `ASSUMPTION` 标记规范，确保可 Diff、可机读。
- [x] 定义 `gate.json` 状态机与合法跃迁（`draft → ui_ready → ui_approved → api_integrated`；打回时重置 `ui_approved: false`）。
- [x] 定义组件三级降级记录格式（Tier 1 Tonic UI v3 / Tier 2 AntD Adapter / Tier 3 Tonic-style Custom）及必填 `reason` 字段。
- 【v1.1】定义 `design-direction.md` 契约：frontmatter（`skill`/`feature`/`updated`）+ 五章节（基调词 5–8 / 禁止清单 ≥ 3 / Tonic 语义对齐表 / 层次与密度 / 动效与反馈）；基调词与层次/动效章节不得「要求使用」被禁止效果；对齐表中 Tier 2/3 必须命中 `tiers.json`。
- 【v1.1】定义 `audit-report.json` 契约：固定分类 `alignment·numbers·states·copy·contrast·a11y·motion·density`、严重级 `blocker|major|minor`、每条带 `testid`/`evidence`/`finding`/`suggestion`；`checks[]` 必须覆盖全部分类与基线禁止项（`forbidden:<n>`）；**禁止任何 `patch/diff/changes` 字段**（越界即拒绝）；`blocker_count` 与条目一致。
- 【v1.1】`gate.schema.json` 审批记录新增可选 `audit_waiver`（向后兼容，次版本）。

### M2：核心 Skills 开发与联调（Day 3–5）
- [x] **`brief-griller`**：草稿先行、最多 2 轮选择题拷问、默认选项标注、超轮自动降级为 `ASSUMPTION`。
- [x] **`brief-to-variants`**：只读契约输入、多变体输出、四态 Mock 强制覆盖、硬禁区拦截与「输出后暂停」终止条件。
- [x] **`ui-gatekeeper`**：验收清单生成、预览/截图关联、审批写入与打回重跑触发逻辑。
- [x] **`api-integrator`**：前置 `gate.json` 强校验、OpenAPI/DTO 映射、DOM/布局锁定与冲突上报协议。
- 【v1.1】**`design-director`**：定调子与反 AI 模板腔。参考开源 frontend-design / design-system-skills 的「先定方向再动手」思路，但裁剪营销页炫技、噪点/颗粒/辉光与夸张动效；强化企业控制台密度、层次与 Tonic UI v3 语义对齐；输出 `design-direction.md`，不写组件/CSS。
- 【v1.1】**`ui-audit-guidelines`**：门禁 1 前的交互与可访问性审计清单（对齐、表格等宽数字、空/错/无权限态、按钮文案明确度、对比度、键盘/焦点、动效、密度）；以 `design-direction.md` 为基线；仅输出审计报告与阻塞项，**不修改业务 DOM**。
- 【v1.1】接入点：`brief-to-variants` 在前置检查后先调用 `design-director`（或读取已存在的 `design-direction.md`），变体必须遵循禁止清单；`ui-gatekeeper` 在呈审前调用 `ui-audit-guidelines`，`blocker > 0` 时建议人工 `reject`，`approve` 命令提示可 `--waive-audit "<原因>"`。
- 【v1.1】两个新 Skill 的 `SKILL.md` 保持精简（正文 < 6k 字符），长清单放入 `references/`（tone-rules / tonic-semantics / template；checklist / measuring / report-format）。

### M3：隔离底座与静态规则开发（Day 6–8）
- [x] 完成 `packages/ui` 隔离骨架（Tonic UI v3 主题、AntD `ConfigProvider` 前缀隔离、自建组件模板）。
- [x] 编写静态扫描脚本：拦截 `features/` 绕过 `packages/ui` 直接导入 `antd`、检测未登记的 Tier 2/3 降级。
- [x] 编写 `CODEOWNERS` 与目录边界规则（业务 UI PR 禁止夹带 `packages/ui/`、`design/tokens.css`）。
- 【v1.1】`skill-output-check` 与 `check-tiers` 联动：`design-direction.md` 对齐表中引用的 Tier 2/3 组件必须在 `tiers.json` 有同层级登记，否则 `gate.mjs ready` 拒绝。

### M4：CI 门禁与并发压测（Day 9–10）
- [x] 落地 `.github/workflows/ui-gatekeeper.yml`（越界检查、门禁校验、静态扫描、PR 预览挂载）。
- [x] 模拟 **3+ 并发 `git worktree`** 场景测试：
  - 未审批提交 `api/` → 门禁阻断。
  - 误改 `tokens.css` → 边界阻断。
  - 人工打回变体 → 状态回退且不残留脏 `api/` 产物。
- 【v1.1】CI 新增 **入口与源文件一致性/防分叉** 检查：`sync-agents.mjs --check` 校验三类入口（`.claude/skills`、`.agents/skills` 软链接，`.cursor/rules/*.mdc` 副本，`AGENTS.md` 索引）与 `skills/` 逐字节一致；扫描仓库内 `skills/` 之外的 `SKILL.md` 副本（分叉）并失败；`.claude-plugin/plugin.json` 的 skills 列表必须覆盖全部目录。
- 【v1.1】并发压测新增一项 **跨 Agent 定调子/审计一致性**：Claude Code / Codex / Pi 对同一份 `SKILL.md` 的入口字节一致；三份「Agent 产出」样例（`tests/fixtures/agents/{claude,codex,pi}/`）均通过同一契约校验器；任一 Agent 的 `audit-report` 与任一 Agent 的 `design-direction` 做 3×3 交叉校验均一致（checks 覆盖 forbidden:n）；越界样例（报告含 `patch`、调子文档要求使用噪点/视差）无论来自哪个 Agent 都被拒绝。附人工 golden-run 手册：同一 brief 喂三个 Agent，产出经同一校验器比对。

### M5：文档化与发布（Day 11–12）
- [x] 输出接入指南、故障排查手册（含 Tonic UI v3 版本适配说明、降级审批 SOP）。
- [x] 冻结 `v1.0` Skill 模板与 CI 动作，建立变更版本号与向后兼容规则。
- 【v1.1】补充多 Agent 入口接入说明（Claude Code / Codex / Pi / Cursor 如何复用同一套 `skills/`：软链接优先、`--copy` 兜底、CI 防分叉）；`docs/CHANGELOG.md` 记录 1.1.0。

---

## 3. 验收标准（Skill/工作流级）

1. **门禁零绕过**：100% 拦截 `ui_approved !== true` 的 `api/` 变更与越界基线修改。
2. **收敛可控**：`brief-griller` 在测试集上稳定在 2 轮内产出可用 `brief.md`，无无限追问。
3. **跨 Agent 兼容**：同一份 `SKILL.md` 在目标 Agent 工具中触发率与禁区遵守率达标。
4. **并发无损**：多分支并行跑完 `ui` 阶段后合并，无全局样式污染或门禁状态串写。
5. 【v1.1】**审美收敛**：`design-direction.md` 100% 通过契约校验；变体截图与调子文档中无「要求使用」的禁止效果；Tonic 语义对齐表只含 Tier 1 或已登记层级。
6. 【v1.1】**审计零越界**：`audit-report.json` 不含任何可直接应用的修改内容；`blocker > 0` 时 `gate.mjs approve` 被拒绝，除非人工 `--waive-audit` 并留痕。
7. 【v1.1】**入口零分叉**：三个 Agent 入口解析到与 `skills/` 完全相同的字节；仓库中不存在 `skills/` 之外的 `SKILL.md` 副本；CI 任一项不一致即失败。

---

## 4. 风险与缓解

- **Agent 忽略「暂停等审批」**：在 `SKILL.md` 末尾加入显式停止词与 `gate.json` 写保护，并在 CI 做二次兜底。
- **Tonic UI v3 API/样式变更**：将版本适配收口在 `packages/ui` 单一封装层，Skill 只依赖契约而非底层细节。
- **规则膨胀导致 Token 浪费**：保持 `SKILL.md` 短小精悍，把组件清单与降级明细拆成按需读取的参考文件。
- 【v1.1】**审计 Skill 越权修 DOM**：契约层禁止 `patch/diff/changes` 字段；Skill 层 `<STOP>` 与「只报告」红线；CI 对报告重新校验。
- 【v1.1】**定调子与审计口径冲突**：审计以 `design-direction.md` 为唯一基线，`checks[]` 必须逐条覆盖 `forbidden:<n>`，缺失即契约失败。
- 【v1.1】**多入口漂移**：入口只允许软链接或生成副本，禁止手写；`sync-agents --check` + 分叉扫描进 CI。

---

## 5. v1.1 实施进度（供续作）

已完成（本次）：
- [x] `docs/PLAN.md`（本文件）
- [x] `skills/design-director/SKILL.md` + `references/`（tone-rules、tonic-semantics、template）
- [x] `skills/ui-audit-guidelines/SKILL.md` + `references/`（checklist、measuring、report-format）
- [x] Skill `order` 重排（griller 1 → director 2 → variants 3 → audit 4 → gatekeeper 5 → integrator 6）、`.claude-plugin/plugin.json` 收录、`sync-agents` 重新生成入口

待完成（下一轮，按顺序）：
- [ ] M1 契约：`scripts/lib/contracts.mjs` + `scripts/skill-output-check.mjs`（design-direction / audit-report 校验，含 forbidden:n 覆盖与 Tier 联动）
- [ ] M1 Schema：`gate.schema.json` 审批记录增加可选 `audit_waiver`
- [ ] M2 接入：`brief-to-variants`（前置检查后调用 design-director；变体遵循禁止清单）、`ui-gatekeeper`（呈审前调用 ui-audit-guidelines；approve 提示 `--waive-audit`）
- [ ] 门禁接线：`gate.mjs ready` 要求 design-direction 通过契约；`gate.mjs approve` 要求 audit-report 通过契约且 `blocker_count === 0` 或 `--waive-audit`
- [ ] `ui-flow-check.mjs` 增加 `outputs` 步骤
- [x] M4 防分叉：`sync-agents.mjs --check` 增加分叉扫描（`skills/` 之外的 `SKILL.md`、陈旧入口）
- [x] 一键激活：`scripts/init.mjs`（`npx github:vince6799/ui-flow init`）—— 安装 + 生成入口 + 校验，幂等，32 个测试通过
- [ ] M4 测试：`tests/contracts.test.mjs`、`tests/cross-agent.test.mjs`（fixtures ×3 Agent、3×3 交叉、越界样例）；更新 `cli.test` / `worktree-concurrency.test` / `agents-sync.test` 夹具（写入 design-direction 与 audit-report）
- [ ] M5 文档：README 技能表与门禁表、getting-started 多 Agent 入口节、troubleshooting 新错误码、CHANGELOG 1.1.0
