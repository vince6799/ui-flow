# 桌面平台接入（macOS / Windows / Linux）—— D1=B Tauri

## 结构

| 位置 | 职责 |
|------|------|
| `packages/ui-desktop/src/tonic/` | Tier 1：Tonic 语义 → 桌面主题（`TonicMountDesktop`）与桌面原语（`WindowShell`、`AppMenu`、`TrayBadge`、`ShortcutHint`、`SystemDialog`、`windowModeFromEnv`） |
| `packages/ui-desktop/src/adapters/tauri-adapter/` | Tier 2：唯一允许 `import "@tauri-apps/api"` 的地方（窗口/标题/最小化/最大化/关闭/托盘）；必须登记 `tiers.json` + human 批准 |
| `packages/ui-desktop/src/custom/` | Tier 3：Tonic 风格自建模板（`_template/` 复制后登记） |
| `packages/ui-desktop/tiers.json` | 降级登记（`platform: macos|windows|linux`、`tier`、`reason`、`approved_by: human:<name>`） |

业务代码只能从 `@ui-flow/ui-desktop` 导入（Tauri 前端同构，可同时用 `@ui-flow/ui` 的 Tonic 组件）；禁止直接导入 `@tauri-apps/api`、`react-native` 及被禁第三方库（`scan-imports.mjs` 按平台配置校验）。

## 环境与构建

- Rust 工具链 + `@tauri-apps/cli`（`cargo`/`rustup` 就绪）
- `ui-flow.config.json#platforms.{macos,windows,linux}`：`stack: "tauri"`、`uiPackage: "@ui-flow/ui-desktop"`、`previewAdapter: "tauri-driver"`、`viewLockKey`（macos `accessibilityIdentifier` · windows `AutomationId` · linux `testid`）

## 四态截图（D4=A 本地生成提交）

```bash
node scripts/capture-previews.mjs --feature orders-macos --platform macos --print
node scripts/capture-previews.mjs --feature orders-macos --platform macos --check
```

`tauri-driver` 适配器：启动应用后加载 `features/<f>/ui/macos/V<n>`，分别设置 empty/loading/error/success 态并保存到 `specs/<f>/previews/macos/V<n>-<state>.png`；窗口态（normal/minimized/maximized）与 DPI 100–200% 需纳入截图或审计证据。

## 审计与审批

- `ui-audit-guidelines` 必需平台分类：`dpi-scaling`、`screen-reader`、`keyboard-shortcuts`、`window-states`
- 基线：`skills/ui-audit-guidelines/references/platforms/{macos,windows,linux}.md`
- 审批：`node scripts/gate.mjs approve --feature <f> --by <姓名> --variant V1 --platform macos`（`--platform` 必须与变体平台一致）
- 视图锁：`specs/<f>/view-lock.macos.json`（键名取 config `viewLockKey`）；集成时 `view_locks`/`view_verified` 覆盖全部声明平台

## 签名与发布（团队规范）

- macOS：Developer ID + notarization；Windows：Authenticode 签名；Linux：AppImage/deb 包
- 签名凭证不入库；CI 只做静态检查与 `capture-previews --check`，实际打包与签名由各平台构建流水线负责

## 验证与真实执行（v2.5）

```bash
node scripts/capture-previews.mjs --feature orders-macos --platform macos --run   # 需配置 platforms.macos.previewCommand（或安装 tauri-driver/Playwright）
node scripts/verify-platforms.mjs --run-build                                   # 静态 + tsc + 工具链矩阵 + 可选 verifyCommand
```

- `--run` 读取 `ui-flow.config.json#platforms.<p>.previewCommand`（argv 数组，占位符 `{outFile}`/`{state}`/`{url}`/`{variantPath}`/`{platform}`/`{feature}`/`{root}`）真实执行并校验产物非空；未配置 → skipped；工具缺失 → missing（`--allow-missing` 放行）。
- `verify-platforms`：静态（tiers/imports/tokens/包结构）+ `tsc --noEmit`（有 tsc 时跑三个 UI 包，无则 skipped）+ 工具链矩阵（tsc/cargo/rustc/tauri/gradle/adb/xcrun/xcodebuild）+ `--run-build` 执行 `platforms.<p>.verifyCommand`；`--require-build` 要求全部平台非 skipped。
