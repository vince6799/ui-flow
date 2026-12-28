/**
 * AntD 隔离适配器（Tier 2）—— 唯一允许 import "antd" 的地方。
 *
 * 隔离手段：
 *   1. ConfigProvider.prefixCls / iconPrefixCls 改为 uiflow 前缀，AntD 类名不再与全局 .ant-* 冲突
 *   2. StyleProvider hashPriority="high" 提升 AntD 样式优先级，避免被业务样式覆盖
 *   3. 主题 token 映射自 design/tokens.css，保证与 Tonic 视觉一致
 *
 * 业务侧禁止直接导入 antd；本目录每个组件都必须在 packages/ui/tiers.json 登记并经人工批准。
 */

import { ConfigProvider } from "antd";
import { StyleProvider } from "@ant-design/cssinjs";
import type { ReactNode } from "react";
import { useMemo } from "react";

export const ANTD_PREFIX_CLS = "uiflow";
export const ANTD_ICON_PREFIX_CLS = "uiflow-icon";

export interface AntdAdapterProps {
  children: ReactNode;
}

/** 把 design/tokens.css 的令牌映射为 antd v5 theme token */
export function antdTheme() {
  const cssVar = (name: string, fallback: string) => `var(${name}, ${fallback})`;
  return {
    token: {
      colorPrimary: cssVar("--uiflow-color-primary", "#2f6fed"),
      colorBgContainer: cssVar("--uiflow-color-bg", "#fff"),
      colorBorder: cssVar("--uiflow-color-border", "#d9dee6"),
      colorText: cssVar("--uiflow-color-text", "#1f2937"),
      colorSuccess: cssVar("--uiflow-color-success", "#1f9d55"),
      colorWarning: cssVar("--uiflow-color-warning", "#d97706"),
      colorError: cssVar("--uiflow-color-danger", "#dc2626"),
      borderRadius: 6,
      fontFamily: cssVar("--uiflow-font-family", "system-ui, sans-serif"),
    },
  };
}

/** 所有 Tier 2 组件必须包裹在此 Provider 内（由 DataTable 等组件内部保证） */
export function AntdAdapter({ children }: AntdAdapterProps) {
  const theme = useMemo(() => antdTheme(), []);
  return (
    <StyleProvider hashPriority="high">
      <ConfigProvider prefixCls={ANTD_PREFIX_CLS} iconPrefixCls={ANTD_ICON_PREFIX_CLS} theme={theme}>
        {children}
      </ConfigProvider>
    </StyleProvider>
  );
}
