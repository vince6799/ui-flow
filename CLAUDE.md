@AGENTS.md

本仓库是 ui-flow 基础设施（Skill / 门禁 / 隔离底座 / CI），不含业务页面。改动前先读 `specs/README.md`；
修改 `skills/*/SKILL.md` 后必须运行 `node scripts/sync-agents.mjs`；提交前 `npm run check && npm test`。
