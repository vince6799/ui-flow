/**
 * 移动端 Tier 1 挂载（D2=A React Native）。
 * 令牌来自 design/tokens.json → design/generated/rn/tokens.ts（Android 映射 Material 3，iOS 映射 HIG）。
 * 仅本目录与 tonic/primitives.tsx 允许导入 react-native；业务 side 一律从 @ui-flow/ui-mobile 导入。
 */

import type { ReactNode } from "react";
import { useColorScheme } from "react-native";
import { tokens, darkTokens } from "../../../../design/generated/rn/tokens";

export const MOBILE_TOKEN_VERSION = "2.0.0";

export function mobileTheme(mode: "light" | "dark") {
  const t = mode === "dark" ? { ...tokens, ...darkTokens } : tokens;
  return {
    color: {
      primary: t["color-primary"],
      background: t["color-bg"],
      backgroundMuted: t["color-bg-muted"],
      border: t["color-border"],
      text: t["color-text"],
      textMuted: t["color-text-muted"],
      success: t["color-success"],
      warning: t["color-warning"],
      danger: t["color-danger"],
    },
    space: { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32 },
    radius: { sm: 4, md: 6, lg: 8 },
    // 移动端触控目标 ≥48dp（Android Material 3）/ 44pt（iOS HIG）
    touchTarget: 48,
  } as const;
}

export interface TonicMountMobileProps {
  children: ReactNode;
  /** 显式指定深浅色；不传则跟随系统 useColorScheme() */
  colorMode?: "light" | "dark";
}

export function TonicMountMobile({ children, colorMode }: TonicMountMobileProps) {
  const system = useColorScheme();
  const mode = colorMode ?? (system === "dark" ? "dark" : "light");
  const theme = mobileTheme(mode);
  return (
    <div data-ui-flow-platform="mobile" data-ui-flow-color-mode={mode} style={{ background: theme.color.background, color: theme.color.text }}>
      {children}
    </div>
  );
}
