# 移动平台接入（Android / iOS）—— D2=A React Native

## 结构

| 位置 | 职责 |
|------|------|
| `packages/ui-mobile/src/tonic/` | Tier 1：Tonic 语义 → RN 主题（`TonicMountMobile` · `mobileTheme`）与原语（`NavTabs`、`NavStack`、`SafeArea`、`TouchButton`、`scaledFontSize`、`stateFromEnv`、`FOUR_STATES`） |
| `packages/ui-mobile/src/adapters/` | Tier 2：第三方 RN UI/原生桥接库隔离（每个适配器建目录并登记 `packages/ui-mobile/tiers.json`） |
| `packages/ui-mobile/src/custom/` | Tier 3：Tonic 风格自建模板 |
| `packages/ui-mobile/tiers.json` | 降级登记（`platform: android|ios`、`tier`、`reason`、`approved_by: human:<name>`） |

业务代码只能从 `@ui-flow/ui-mobile` 导入；禁止跨平台导入 `@ui-flow/ui` / `@ui-flow/ui-desktop` / `antd` / `@tonic-ui/*` 与 `ui-flow.config.json#platforms.<p>.bannedImports` 中的库。`features/<f>/ui/_shared/` 不得导入任何平台 UI 包。

## 令牌

`design/tokens.json` → `design/generated/rn/tokens.ts`（`tokens` / `darkTokens`）；运行 `node scripts/gen-tokens.mjs` 重新生成。`mobileTheme` 从该产物读取颜色、间距（4/8/12/16/24/32）与圆角。

## 四态 Mock 与截图（D4=A 本地生成提交）

- 四态通过全局 `__UI_FLOW_STATE__` 注入（`empty|loading|error|success`，`stateFromEnv()` 读取）；窗口/屏幕态另可用 `__UI_FLOW_*`。
- 截图适配器：
  - Android：`previewAdapter: "detox/android"` → Detox/Maestro 跑 `@four-states` + `adb exec-out screencap` 保存 `specs/<f>/previews/android/V<n>-<state>.png`
  - iOS：`previewAdapter: "detox/ios"` → Detox + `xcrun simctl io booted screenshot ...` 保存 `specs/<f>/previews/ios/V<n>-<state>.png`

```bash
node scripts/capture-previews.mjs --feature orders-android --platform android --print
node scripts/capture-previews.mjs --feature orders-android --platform android --check
```

## 审计与审批

- `ui-audit-guidelines` 必需平台分类：`touch-target`（Android ≥48dp / iOS ≥44pt）、`dynamic-type`（字号 200% 不截断）、`safe-area`、`screen-reader`
- 基线：`skills/ui-audit-guidelines/references/platforms/{android,ios}.md`
- 审批：`node scripts/gate.mjs approve --feature <f> --by <姓名> --variant V1 --platform android`
- 视图锁：`specs/<f>/view-lock.android.json`（`viewLockKey: "testID"`；Compose 用 `testTag`、SwiftUI 用 `accessibilityIdentifier`）

## 签名与发布（团队规范）

- Android：keystore 不入库；iOS：证书与 provisioning profile 由 CI 安全存储管理
- 本仓库只做静态校验与截图产物校验；模拟器/真机构建由各平台流水线负责

## 验证与真实执行（v2.5）

```bash
node scripts/capture-previews.mjs --feature orders-android --platform android --run   # 配置 previewCommand（Detox/adb）后真实执行
node scripts/verify-platforms.mjs --run-build                                          # 静态 + tsc + 工具链矩阵（gradle/adb/xcrun）
```

- 未安装 gradle/adb 时 `verify-platforms` 会列出矩阵并跳过构建；可配置 `platforms.android.verifyCommand` 接真实构建/Detox。
