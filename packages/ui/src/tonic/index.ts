// Tier 1 导出：Tonic UI v3 组件按需在此 re-export，业务侧只从 @ui-flow/ui 导入。
// 示例（取消注释并按 v3 实际 API 调整）：
// export { Button, Input, Stack, Text } from "@tonic-ui/react";

export { TonicMount, tonicTheme, TONIC_UI_ADAPTER_VERSION } from "./provider";
export type { TonicMountProps } from "./provider";
