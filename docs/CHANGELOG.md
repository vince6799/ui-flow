# Changelog

## 版本与向后兼容规则

| 变更类型 | 版本 | 兼容性 |
|----------|------|--------|
| `brief_version` / `gate.schema_version` / `tiers.schema_version` 升号；删除或重命名字段；删除合法跃迁；新增 R 规则且无放行路径 | **主版本** | 破坏性：旧 `specs/` 需迁移脚本 |
| 新增可选字段；新增 `references/`；新增 CLI 子命令；新增放行标签 | **次版本** | 向后兼容 |
| 文案、注释、测试、CI 修正 | **修订号** | 向下兼容 |

冻结点：`v1.0.0` 的 Skill 模板（四个 `SKILL.md` 的章节结构与 `<STOP>` 语义）与 CI 动作（`ui-gatekeeper.yml` 的 job 名 `Gate & static checks`、`Mount PR previews`）。修改这两者需升主版本并在本文件记录迁移步骤。

---

## 1.0.0 — 2025-01

首个冻结版本。

### M1 协议与 Schema
- `specs/README.md`：brief.md 七章节与 `ASSUMPTION` 标记规范；gate.json 四状态七跃迁；三级降级记录；R1–R6 边界规则；worktree 规范。
- `specs/_schemas/`：`gate`、`component-tier`、`brief-frontmatter` JSON Schema。
- `specs/_templates/`：brief / gate / variants / checklist / api-integration。

### M2 Skills
- `brief-griller`：草稿先行、≤2 轮选择题、`(default)` 标注、超轮降级为 ASSUMPTION。
- `brief-to-variants`：只读 brief、2–3 个实质差异变体、四态 Mock + 截图、硬禁区、输出后 `<STOP>`。
- `ui-gatekeeper`：checklist 生成、截图证据、打印人工命令、落盘确认、打回重跑交接。
- `api-integrator`：`assert-api-allowed` 强前置、OpenAPI→DTO、DOM 锁、冲突上报、`integrate` 落盘。

### M3 隔离底座
- `packages/ui`：`@ui-flow/ui`，Tier 1 `tonic/`（版本收口）、Tier 2 `antd/`（`prefixCls` + `StyleProvider` 隔离）、Tier 3 `custom/`（模板 + EmptyState）。
- `tiers.json` 登记与 `check-tiers.mjs`；`scan-imports.mjs` 裸导入拦截；`CODEOWNERS`。

### M4 CI 与并发
- `.github/workflows/ui-gatekeeper.yml`：静态检查、PR 边界门禁、Agent 同步校验、测试、预览 artifact + 评论。
- `scripts/worktree.sh`；`tests/worktree-concurrency.test.mjs`（3 worktree：阻断 / 阻断 / 打回清理 / 合并无串写）。
- `sync-agents.mjs` → `.claude/skills` · `.agents/skills` · `.cursor/rules` · `AGENTS.md`。

### M5 文档
- `docs/getting-started.md`、`docs/troubleshooting.md`、本文件。
