# mobile 适配器（Tier 2）目录说明

- 任何第三方 React Native UI/原生桥接库只能出现在本目录，并经 `@ui-flow/ui-mobile` 导出。
- 新增适配器组件：建目录 `src/adapters/<kebab-name>/`，在 `packages/ui-mobile/tiers.json` 登记（`tier: 2`、`platform: android` 或 `ios`、`reason`、`tonic_version_checked`、`approved_by: human:<name>`、`approved_at`），再在 `src/adapters/index.ts` 导出。
- 业务代码禁止直接导入第三方 RN 库（`scan-imports.mjs` 按 `ui-flow.config.json#platforms.<p>.bannedImports` 校验）。
