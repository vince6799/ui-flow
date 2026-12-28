/**
 * Tonic UI v3 适配层 —— 唯一允许 import "@tonic-ui/react" 的地方。
 *
 * 升级 Tonic UI 版本时只改本目录；Skill 与业务代码只依赖这里导出的契约：
 *   - TonicMount：挂载 Provider（主题、色彩模式、CSS reset）
 *   - tonicTheme：把 design/tokens.css 的变量映射到 Tonic 主题
 *
 * 若 v3 → v4 的 API 变化，请同步更新 specs/_schemas/component-tier.schema.json 中的版本说明，
 * 并在 docs/CHANGELOG.md 记录。
 */

import { cssReset, TonicProvider, ColorModeProvider } from "@tonic-ui/react";
import type { ReactNode } from "react";
import { useMemo } from "react";

/** 当前适配的 Tonic UI 主版本，check-tiers 的 tonic_version_checked 应 ≥ 此值 */
export const TONIC_UI_ADAPTER_VERSION = "3.x";

export interface TonicMountProps {
  children: ReactNode;
  colorMode?: "light" | "dark";
  /** 是否注入 Tonic 的 CSS reset；默认 true */
  reset?: boolean;
}

/** 将 design/tokens.css 的变量映射为 Tonic 主题 override（只读） */
export function tonicTheme() {
  return {
    fonts: {
      fontFamily: "var(--uiflow-font-family)",
      lineHeight: "var(--uiflow-line-height)",
    },
    colors: {
      primary: "var(--uiflow-color-primary)",
      "primary:hover": "var(--uiflow-color-primary-hover)",
      "primary:active": "var(--uiflow-color-primary-active)",
      background: "var(--uiflow-color-bg)",
      "background:muted": "var(--uiflow-color-bg-muted)",
      border: "var(--uiflow-color-border)",
      text: "var(--uiflow-color-text)",
      "text:muted": "var(--uiflow-color-text-muted)",
      success: "var(--uiflow-color-success)",
      warning: "var(--uiflow-color-warning)",
      danger: "var(--uiflow-color-danger)",
    },
    radii: {
      sm: "var(--uiflow-radius-sm)",
      md: "var(--uiflow-radius-md)",
      lg: "var(--uiflow-radius-lg)",
    },
  } as const;
}

/** 应用根挂载：TonicProvider + ColorModeProvider */
export function TonicMount({ children, colorMode = "light", reset = true }: TonicMountProps) {
  const theme = useMemo(() => tonicTheme(), []);
  if (reset && cssReset) cssReset();
  return (
    <TonicProvider theme={theme} colorMode={colorMode}>
      <ColorModeProvider value={colorMode}>{children}</ColorModeProvider>
    </TonicProvider>
  );
}
