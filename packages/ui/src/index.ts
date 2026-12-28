/**
 * @ui-flow/ui —— 业务代码唯一允许导入的 UI 入口。
 *
 * 三级组件来源（specs/README.md §3）：
 *   Tier 1  src/tonic/    Tonic UI v3 直接使用（版本适配收口在 tonic/ 目录）
 *   Tier 2  src/antd/     AntD 经 ConfigProvider 前缀隔离适配（必须登记 tiers.json）
 *   Tier 3  src/custom/   Tonic 风格自建组件（必须登记 tiers.json）
 *
 * 业务侧禁止导入 antd / @ant-design/* / @tonic-ui/*，只能：
 *   import { Button, TonicMount, DataTable } from "@ui-flow/ui";
 */

export * from "./tonic/index";
export * from "./antd/index";
export * from "./custom/index";
export { getTier, listTiers, TIERS } from "./tiers";
