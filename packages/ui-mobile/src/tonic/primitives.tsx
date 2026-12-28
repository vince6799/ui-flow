/**
 * 移动端 Tier 1 原语（D2=A React Native）：导航（栈/Tab）、安全区、触控反馈、Dynamic Type/字体缩放、深色模式。
 * 四态 Mock 通过全局注入 __UI_FLOW_STATE__（empty|loading|error|success）切换；由 brief-to-variants 的 Mock 使用。
 */

import type { ReactNode } from "react";

export type FourState = "empty" | "loading" | "error" | "success";
export const FOUR_STATES: readonly FourState[] = ["empty", "loading", "error", "success"] as const;

/** 读取移动端 Mock 四态（__UI_FLOW_STATE__）；默认 success */
export function stateFromEnv(): FourState {
  if (typeof globalThis !== "undefined") {
    const v = (globalThis as { __UI_FLOW_STATE__?: string }).__UI_FLOW_STATE__;
    if (v === "empty" || v === "loading" || v === "error" || v === "success") return v;
  }
  return "success";
}

/** 安全区容器（Android WindowInsets / iOS notch 与 Home Indicator） */
export function SafeArea({ children, edges = "all" }: { children: ReactNode; edges?: "top" | "bottom" | "all" }) {
  return (
    <div data-testid="uiflow-safe-area" data-edges={edges} style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      {children}
    </div>
  );
}

export interface NavItem {
  id: string;
  label: string;
  active?: boolean;
}

/** 底部 Tab 导航（移动端主导航范式；≤4 个主 Tab，标签 ≤8 字） */
export function NavTabs({ items, onSelect }: { items: NavItem[]; onSelect?: (id: string) => void }) {
  return (
    <nav aria-label="主导航" data-testid="uiflow-nav-tabs" style={{ display: "flex", minHeight: "48px" }}>
      {items.map((it) => (
        <button key={it.id} type="button" aria-current={it.active ? "page" : undefined} onClick={() => onSelect?.(it.id)} style={{ flex: 1, minHeight: "48px", minWidth: "48px" }}>
          {it.label}
        </button>
      ))}
    </nav>
  );
}

/** 栈式导航容器 */
export function NavStack({ title, children, onBack }: { title: string; children: ReactNode; onBack?: () => void }) {
  return (
    <section aria-label={title} data-testid="uiflow-nav-stack">
      <header style={{ display: "flex", alignItems: "center", gap: "8px", minHeight: "44px" }}>
        {onBack ? <button type="button" aria-label="返回" onClick={onBack}>←</button> : null}
        <h1 style={{ fontSize: "1.125rem" }}>{title}</h1>
      </header>
      {children}
    </section>
  );
}

/** 触控按钮：最小 48dp × 48dp、有可见按下反馈；禁用态可读 */
export function TouchButton({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPress}
      data-testid="uiflow-touch-button"
      style={{ minHeight: "48px", minWidth: "48px", padding: "12px 16px", borderRadius: "8px", opacity: disabled ? 0.6 : 1 }}
    >
      {label}
    </button>
  );
}

/** Dynamic Type：把系统字体缩放系数（1.0–2.0）应用到根字号；布局需在 200% 下不截断 */
export function scaledFontSize(base: number, systemScale = 1): number {
  const clamped = Math.min(2, Math.max(0.8, systemScale));
  return Math.round(base * clamped);
}
