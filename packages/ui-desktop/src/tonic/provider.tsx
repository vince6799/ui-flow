/**
 * 桌面端 Tier 1 挂载（D1=B Tauri）。
 * Tonic 语义 → 桌面主题：复用 @ui-flow/ui 的 Tonic 主题（Tauri 前端与 web 同构），
 * 叠加桌面原生观感（窗口圆角、菜单栏、系统字体）与 --uiflow-* 令牌。
 */

import type { ReactNode } from "react";
import { TonicMount, tonicTheme } from "@ui-flow/ui";

export const DESKTOP_TOKEN_VERSION = "2.0.0";

export interface TonicMountDesktopProps {
  children: ReactNode;
  colorMode?: "light" | "dark";
  /** 桌面端字体缩放（1 = 100%） */
  fontScale?: number;
}

export function desktopTheme() {
  return {
    ...tonicTheme(),
    // 桌面专属：系统字体优先（macOS: -apple-system / Windows: Segoe UI / Linux: Ubuntu）
    fonts: { fontFamily: "system-ui, -apple-system, 'Segoe UI', Ubuntu, sans-serif" },
  };
}

export function TonicMountDesktop({ children, colorMode = "light", fontScale = 1 }: TonicMountDesktopProps) {
  return (
    <div data-ui-flow-platform="desktop" style={{ fontSize: `${fontScale}rem`, height: "100vh", display: "flex", flexDirection: "column" }}>
      <TonicMount colorMode={colorMode}>{children}</TonicMount>
    </div>
  );
}
