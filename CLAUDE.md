@AGENTS.md

本仓库是 ui-flow 工具包仓库（带 `.uiflow-toolkit` 标记），**只允许开发 ui-flow 工作流本身**：
`skills/` `scripts/` `specs/_schemas` `specs/_templates` `specs/README.md` `packages/ui/` `design/` `docs/` `tests/` 与根文件。

禁止在本仓库提交：`features/`（业务功能页面）、`api/`、业务 `specs/<feature>/`（brief / gate.json / previews）。
业务 UI 请用方式 A：在业务仓库中 `npx github:vince6799/ui-flow init` 后按工作流开发。

改动前先读 `specs/README.md`；修改 `skills/*/SKILL.md` 后运行 `node scripts/sync-agents.mjs`；提交前 `npm run check && npm test`。
架构性变更遵循 ADR（先写 docs/adr/NNNN-*.md 的 Proposed，人工评审 Accepted 后再实现）；提交前 `node scripts/check-adr.mjs`。
