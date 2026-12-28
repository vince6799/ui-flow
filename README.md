# ui-flow — Agent UI 工作流基础设施

把「需求 → UI 变体 → 人工门禁 → API 接入」做成 **可复用、可测试、可多人并发** 的 Agent 工作流包。本仓库只包含基础设施：Skill、门禁状态机、组件隔离底座、CI 护栏；不含任何业务页面。

```
需求 ──▶ brief-griller ──▶ brief.md ──▶ brief-to-variants ──▶ V1/V2/V3 + 四态截图
                                   (draft)                         │
                                                                   ▼
api-integrator ◀── api_integrated ◀── ui_approved ◀──── ui-gatekeeper（人工 approve / reject）
   (DOM 锁 · 冲突上报)                 (ui_approved=true 才允许写 api/)
```

## 5 分钟上手

```bash
npm test                                   # 27 个用例：状态机 · lint · 扫描器 · CLI · 3 worktree 并发 · 跨 Agent 一致性
npm run check                              # brief · gate · 裸导入 · 降级登记
bash scripts/worktree.sh my-feature        # 为功能开独立 worktree（多 Agent 并行）
node scripts/gate.mjs init --feature my-feature
# → 让 Agent 运行 brief-griller → brief-to-variants → ui-gatekeeper（人工审批）→ api-integrator
```

## 仓库结构

| 目录 | 内容 | 里程碑 |
|------|------|--------|
| `specs/README.md` | **协议权威定义**：brief.md、gate.json 状态机、三级降级、边界规则、worktree 规范 | M1 |
| `specs/_schemas/` | JSON Schema（gate / component-tier / brief-frontmatter） | M1 |
| `specs/_templates/` | brief / gate / variants / checklist / api-integration 模板 | M1 |
| `skills/*/SKILL.md` | 四个 Skill 的**唯一真源** + `references/` 按需读取 | M2 |
| `scripts/` | `gate.mjs` 状态机 CLI、`brief-lint.mjs`、`scan-imports.mjs`、`check-tiers.mjs`、`check-boundaries.mjs`、`ui-flow-check.mjs`、`worktree.sh`、`sync-agents.mjs` | M1–M4 |
| `packages/ui/` | `@ui-flow/ui` 隔离底座：`tonic/`（Tier 1）· `antd/`（Tier 2 适配器）· `custom/`（Tier 3）· `tiers.json` 降级登记 | M3 |
| `design/tokens.css` | 全局设计令牌（受保护） | M3 |
| `.github/workflows/ui-gatekeeper.yml` | CI：静态检查 + PR 边界门禁 + 预览挂载 | M4 |
| `.github/CODEOWNERS` | 基础设施与 gate.json 的评审归属 | M3 |
| `.claude/skills/` `.agents/skills/` `.cursor/rules/` `AGENTS.md` | 由 `sync-agents.mjs` 生成的跨 Agent 加载产物 | M4 |
| `tests/` | `node --test`，零依赖 | M4 |
| `docs/` | 接入指南 · 故障排查 · CHANGELOG | M5 |

## 四个 Skill

| 顺序 | Skill | 做什么 | 终止条件 |
|------|-------|--------|----------|
| 1 | `brief-griller` | 草稿先写完整 brief，未知项标 `ASSUMPTION`；最多 2 轮选择题（带 default）；超轮自动降级 | brief `status: ready` 且 lint 通过 → `<STOP>` |
| 2 | `brief-to-variants` | 只读 brief，产出 2–3 个实质差异的变体，每个覆盖 empty/loading/error/success 四态并截图；`gate → ui_ready` | 输出对照表 → `<STOP>`，不审批、不写 api/ |
| 3 | `ui-gatekeeper` | 生成 checklist、挂载截图证据、核验禁区；**打印** approve/reject 命令交人工执行；确认落盘 | 呈审后 → `<STOP>`，永不代替人工 |
| 4 | `api-integrator` | 先 `assert-api-allowed`；DOM 锁、OpenAPI→DTO 映射、只写 `api/`；冲突上报而不改 UI；`gate → api_integrated` | integrate 成功 → `<STOP>` |

## 门禁一览（CI 强制）

| 规则 | 拦截什么 | 放行方式 |
|------|----------|----------|
| R1 | 业务 PR（`features/**`）夹带 `packages/ui/**` 或 `design/tokens.css` | 拆 PR，或 `ui-infra` 标签 |
| R2 | `ui_approved !== true` 时新增/修改 `api/**` | 人工 `gate.mjs approve` |
| R3 | 修改 `design/tokens.css` | `design-tokens` 标签 |
| R4 | `features/**` 裸导入 `antd` / `@ant-design/*` / `@tonic-ui/*` | 无，只能 `@ui-flow/ui` |
| R5 | `packages/ui/src/antd\|custom` 有未登记组件 | `tiers.json` 登记 + `human:` 批准 |
| R6 | gate.json 审批由 Agent 签署 / history 不连续 | 无，手改无效 |

## 常用命令

```bash
node scripts/gate.mjs <init|validate|status|ready|approve|reject|integrate|reintegrate|assert-api-allowed>
node scripts/brief-lint.mjs specs/<f>/brief.md [--all]
node scripts/scan-imports.mjs
node scripts/check-tiers.mjs
node scripts/check-boundaries.mjs --base main [--label design-tokens]
node scripts/ui-flow-check.mjs [--base main] [--skip gate,...]
node scripts/sync-agents.mjs [--check|--copy]
npm test
```

## 文档

- 接入指南：`docs/getting-started.md`
- 故障排查（含 Tonic UI v3 版本适配、降级审批 SOP）：`docs/troubleshooting.md`
- 变更日志与兼容规则：`docs/CHANGELOG.md`
- 协议规范：`specs/README.md`

## 设计原则

1. **Skill 短小**：规则放 `SKILL.md`，细节放 `references/`，按需读取，节省 Token。
2. **契约不依赖实现**：Skill 只引用 `specs/README.md` 的字段名；Tonic UI 版本差异收口在 `packages/ui/src/tonic/`。
3. **机器兜底人工**：Agent 被告知「停止」还不够，`gate.json` 写保护、TTY 确认、Agent 名黑名单、CI 重放 history 四层兜底。
4. **并发无共享写**：每个功能独立 `specs/<f>/` + worktree；`tokens.css` 与 `packages/ui` 只能走独立 PR。
