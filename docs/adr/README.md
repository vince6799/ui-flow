# ADR —— Architecture Decision Record（架构决策记录）

> **整个开发过程遵循 ADR**：架构性变更「决策先行」——先写 `Proposed` ADR → 评审 → 合入时 `Accepted` → 再实现。
> 校验：`node scripts/check-adr.mjs`（`ui-flow-check` 的 `adr` 步骤，CI 强制）。

> **编号规则：`<feature>-<NNNN>`**（如 `gate-0001`、`adr-0001`）——feature 前缀防止不同主题/并行分支抢同一个全局序号；同一 feature 内序号从 0001 连续递增（详见 `adr-0001-feature-prefixed-adr-ids.md`）。

## 什么时候必须写 ADR

| 变更范围 | 示例 | 必须先有 ADR？ |
|----------|------|----------------|
| 协议与 Schema | `specs/_schemas/**`、`specs/README.md`、`brief_version` / `gate.schema_version` | ✅ |
| 门禁与状态机 | `scripts/lib/state-machine.mjs`、`scripts/lib/approve.mjs`、`scripts/check-boundaries.mjs` | ✅ |
| 组件三级 Tier 与隔离 | `packages/ui*/src/**`、`scripts/check-tiers.mjs`、`scripts/scan-imports.mjs` | ✅ |
| 平台栈 / 平台启用 | `ui-flow.config.json`、`scripts/platforms.mjs`、平台决策 D1–D4 | ✅ |
| 设计令牌 | `design/tokens.json`、`design/generated/**` | ✅ |
| Skill 契约 | `skills/**`（输入输出契约、接入关系、停止语义） | ✅ |
| CI 架构 | `.github/workflows/**`、检查步骤增删 | ✅ |
| 门户与审批安全 | `scripts/server.mjs`、`web/**` | ✅ |
| 工具链入口 | `scripts/init.mjs`、`scripts/gate.mjs` | ✅ |
| 文档、测试、文案、无架构影响的修复 | README、注释、typo、单测 | ❌（PR 标注 `adr-not-needed` 说明理由即可） |

> 拿不准时：问「这个决定被推翻时是否需要重写协议/门禁/组件层？」是 → 写 ADR。

## 流程（状态流转）

```
Proposed ──评审通过──▶ Accepted ──被新 ADR 取代──▶ Superseded
   │                       │
   │                       └─被否决/放弃──▶ Deprecated
   └──评审拒绝──▶ Rejected
```

1. 复制 `_template.md` → `<feature>-<NNNN>-<slug>.md`：**`<feature>` 为具体 feature/主题名前缀（kebab-case，如 `gate`、`tier`、`platform`、`portal`、`adr`），`<NNNN>` 为该 feature 内的 4 位序号，从 `0001` 连续递增**（不同 feature 允许相同序号，避免并行分支编号冲突）；`<slug>` 为 kebab-case 简述。
2. 填 frontmatter：`adr`（完整编号 `<feature>-<NNNN>`，与文件名一致，如 `"gate-0001"`）、`title`、`status: proposed`、`date`、`deciders`（人工姓名）、`related`（PLAN 里程碑 / specs 章节 / PR）。
3. 写正文：**背景与问题、约束、候选方案（≥2 个；被拒方案必须写「被拒原因：」）、决策、后果（正/负/风险）、迁移与兼容、回滚**。
4. 评审：由 CODEOWNERS（`docs/adr/` 归基础设施负责人）评审；**Accepted 由人工设置** —— Agent 只能起草 `Proposed`，不得自评 Accepted（`deciders` 含 Agent 名会被校验拒绝）。
5. 实现：代码 PR 链接对应 ADR；`check-adr` 校验受保护路径变更必须同批带 ADR 文件，或 PR 标签 `adr-not-needed`（需说明）。
6. 被取代：新 ADR 写 `supersedes: ["旧编号"]`（完整编号如 `gate-0001`），旧 ADR 改 `status: superseded` + `superseded_by: ["新编号"]`（双向引用，校验强制）。
7. 索引同步：`node scripts/check-adr.mjs --sync-index` 重新生成下方索引表（CI 校验与文件一致）。

## 命令

```bash
node scripts/check-adr.mjs                          # 校验全部 ADR（格式/编号连续/替代链/索引）
node scripts/check-adr.mjs --sync-index             # 同步本 README 的索引表
node scripts/check-adr.mjs --changed <list-file>    # 追加「受保护路径变更必须带 ADR」检查（CI / PR）
node scripts/check-adr.mjs --label adr-not-needed   # 放行非架构性 PR（需在 PR 说明理由）
```

## 状态与数据字段

| 字段 | 取值 | 说明 |
|------|------|------|
| `adr` | `"<feature>-<NNNN>"` | 与文件名编号一致；feature 为 kebab-case 主题前缀，序号在同一 feature 内从 0001 连续 |
| `title` | 文本 | 一句话决定 |
| `status` | `proposed` / `accepted` / `rejected` / `superseded` / `deprecated` | `accepted` 必填 `date` 且 `deciders` 非 Agent |
| `date` | `YYYY-MM-DD` | 决策日期 |
| `deciders` | 姓名数组或逗号分隔 | 决策者（人工） |
| `supersedes` / `superseded_by` | 编号数组 | 被替代关系（双向） |
| `related` | 里程碑/路径/PR | 如 `M1, M5` |
| `retrospective` | `true` | 回填的历史决策（可选） |

## 索引

<!-- adr-index:start -->
| 编号 | 标题 | 状态 | 日期 | 关联 | 文件 |
|------|------|------|------|------|------|
| adr-0001 | ADR 编号使用 feature 前缀防冲突（<feature>-<NNNN>） | accepted | 2025-01-04 | M11 | [adr-0001-feature-prefixed-adr-ids.md](adr-0001-feature-prefixed-adr-ids.md) |
| adr-0002 | ui-flow 工作流开发过程也必须遵循 ADR（feature ADR） | accepted | 2025-01-04 | M11, v2.3 扩展 | [adr-0002-workflow-feature-adr.md](adr-0002-workflow-feature-adr.md) |
| adr-0003 | 补齐工作流校验缺口：栈决策 lint、importPatterns、包内导入隔离、approve 复检与门户展示 | accepted | 2025-01-04 | M7, M8, M10, v2.4.1 | [adr-0003-gap-closure-hardening.md](adr-0003-gap-closure-hardening.md) |
| adr-0004 | 平台验证与真实执行工具化（tsc/工具链矩阵/截图 --run/浏览器 E2E） | accepted | 2025-01-05 | M7, M8, M10, v2.5, PLAN §5.1 | [adr-0004-platform-verification-and-execution-tooling.md](adr-0004-platform-verification-and-execution-tooling.md) |
| adr-0005 | ui-flow 演进为 Code Agent Platform（Web + CLI）与 full-dev 工作流（ui-flow 降级为 pack） | accepted | 2026-12-29 | M13, M14, M15, 评估报告 P0-2/P1-4 | [adr-0005-code-agent-platform.md](adr-0005-code-agent-platform.md) |
| contracts-0001 | 输出契约（design-direction / audit-report）与 waiver | accepted | 2025-01-03 | v1.1, M1, M2 | [contracts-0001-output-contracts-design-direction-and-audit.md](contracts-0001-output-contracts-design-direction-and-audit.md) |
| gate-0001 | 门禁状态机与目录边界规则 | accepted | 2025-01-03 | M1, M3, M4, M5 | [gate-0001-state-machine-and-boundaries.md](gate-0001-state-machine-and-boundaries.md) |
| init-0001 | 全局安装 init 与平台启用/待办任务 | accepted | 2025-01-03 | M5, v1.1, M6 | [init-0001-global-init-and-platform-credentialing.md](init-0001-global-init-and-platform-credentialing.md) |
| platform-0001 | 协议 v2.0 多平台与 D1–D4 决策（Tauri / React Native / 拆 feature） | accepted | 2025-01-03 | M6, M7, M8, M9 | [platform-0001-protocol-v2-multiplatform-and-decisions.md](platform-0001-protocol-v2-multiplatform-and-decisions.md) |
| platform-0002 | 平台 Web 控制台采用 React+Vite 独立前端并由 FastAPI 托管构建产物 | proposed | 2026-12-29 | adr-0005, portal-0002 | [platform-0002-platform-web-frontend.md](platform-0002-platform-web-frontend.md) |
| portal-0001 | Server Web 门户与防 Agent 自助审批 | superseded | 2025-01-03 | M10 | [portal-0001-server-web-portal-security-model.md](portal-0001-server-web-portal-security-model.md) |
| portal-0002 | Server Web 门户完整操作台：受控动作 API + Job 执行器 + 人工/Agent 动作隔离 | accepted | 2026-12-29 | M12, 评估报告 P0-1 | [portal-0002-full-operation-console.md](portal-0002-full-operation-console.md) |
| tier-0001 | 组件三级隔离（Tonic → AntD 适配器 → Tonic 风格自建） | accepted | 2025-01-03 | M3, M7 | [tier-0001-component-tier-isolation.md](tier-0001-component-tier-isolation.md) |
| tokens-0001 | 设计令牌单一来源与跨平台生成器 | accepted | 2025-01-03 | M1, M6 | [tokens-0001-single-source-design-tokens.md](tokens-0001-single-source-design-tokens.md) |
| toolkit-0001 | 工具包仓库边界（方式 B）与 ADR 制度 | superseded | 2025-01-03 | M5, v1.1, M11 | [toolkit-0001-toolkit-repo-boundary-and-adr-process.md](toolkit-0001-toolkit-repo-boundary-and-adr-process.md) |
<!-- adr-index:end -->

## 历史回填（retrospective）

回填记录（retrospective）：`gate-0001`（门禁状态机与边界）、`tier-0001`（组件三级隔离）、`init-0001`（全局安装与平台待办任务）、`platform-0001`（协议 v2.0 与 D1–D4）、`tokens-0001`（令牌单一来源）、`contracts-0001`（输出契约与 waiver）、`portal-0001`（Server Web 门户安全模型）、`toolkit-0001`（工具包仓库边界）；`adr-0001` 为 ADR 编号加 feature 前缀防冲突的决策。新决定按流程从 `proposed` 开始。
