# @ui-flow/ui — 组件隔离底座

业务代码（`features/**`）**唯一**允许导入的 UI 入口。三层组件来源：

| Tier | 目录 | 来源 | 登记要求 |
|------|------|------|----------|
| 1 | `src/tonic/` | Tonic UI v3，直接 re-export | 可选 |
| 2 | `src/antd/` | AntD，必须包在 `AntdAdapter`（`prefixCls` + `StyleProvider`）内 | **必须**登记 `tiers.json` + `human:` 批准 |
| 3 | `src/custom/` | 自建，只用 `design/tokens.css` 变量 | 同 Tier 2 |

## 新增组件

```bash
# Tier 1：在 src/tonic/index.ts 导出 Tonic 组件
# Tier 3：复制模板
cp -r src/custom/_template src/custom/<kebab-name>
# 然后在 tiers.json 登记，check-tiers 通过后在 src/custom/index.ts 导出
node ../scripts/check-tiers.mjs
```

## 目录约束（CI 强制）

- `features/**` 不得导入 `antd`、`@ant-design/*`、`@tonic-ui/*`、`@ant-design/cssinjs`，也不得 `../../packages/ui/src/...` 深度导入。
- `src/antd/**`、`src/custom/**` 下每个组件文件都必须被 `tiers.json` 覆盖（`path` 可以是文件或目录）。
- `src/antd/provider.tsx` 必须设置 `prefixCls`。

## 开发

```bash
npm i -D typescript @types/react     # 本地按需安装，仓库本身零依赖
npx tsc --noEmit                     # 类型检查（需要先安装 peer 依赖）
```

Tonic UI v3 升级只改 `src/tonic/provider.tsx`，见 `docs/troubleshooting.md#6-tonic-ui-v3-版本适配`。
