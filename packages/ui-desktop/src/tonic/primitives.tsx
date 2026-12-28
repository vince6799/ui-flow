/**
 * 桌面壳层 Tier 1 原语（D1=B Tauri）：窗口、菜单、托盘、快捷键、系统对话框、多窗口状态。
 * Tonic 风格封装：只引用 design/tokens.css 变量；系统调用全部走 ../adapters/tauri-adapter。
 */

import type { ReactNode } from "react";
import { minimizeWindow, setWindowTitle, toggleMaximize } from "../adapters";

export type WindowMode = "normal" | "minimized" | "maximized";

export interface WindowShellProps {
  title: string;
  mode?: WindowMode;
  children: ReactNode;
  "data-testid"?: string;
}

/** 窗口外壳：标题栏 + 内容区；四态 Mock 需覆盖 normal/minimized/maximized 三种窗口态 */
export function WindowShell({ title, mode = "normal", children, "data-testid": testid = "uiflow-window" }: WindowShellProps) {
  return (
    <section
      data-testid={testid}
      data-window-mode={mode}
      aria-label={`${title} 窗口`}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        background: "var(--uiflow-color-bg)",
        color: "var(--uiflow-color-text)",
        fontFamily: "var(--uiflow-font-family)",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 var(--uiflow-space-3)",
          height: "40px",
          borderBottom: "1px solid var(--uiflow-color-border)",
        }}
      >
        <span>{title}</span>
        <div style={{ display: "flex", gap: "var(--uiflow-space-2)" }}>
          <button type="button" aria-label="最小化窗口" onClick={() => void minimizeWindow()}>
            —
          </button>
          <button type="button" aria-label="最大化窗口" onClick={() => void toggleMaximize()}>
            □
          </button>
        </div>
      </header>
      <div style={{ flex: 1, overflow: "auto" }}>{children}</div>
    </section>
  );
}

export interface MenuItem {
  id: string;
  label: string;
  shortcut?: string;
  onSelect?: () => void;
}

/** 应用菜单（macOS 菜单栏 / Windows-Linux 窗口菜单） */
export function AppMenu({ items }: { items: MenuItem[] }) {
  return (
    <nav role="menubar" aria-label="应用菜单" style={{ display: "flex", gap: "var(--uiflow-space-3)" }}>
      {items.map((it) => (
        <button key={it.id} type="button" role="menuitem" onClick={it.onSelect} data-testid={`menu-${it.id}`}>
          {it.label}
          {it.shortcut ? <kbd aria-label={`快捷键 ${it.shortcut}`}>{it.shortcut}</kbd> : null}
        </button>
      ))}
    </nav>
  );
}

/** 托盘提示（真实托盘由 Tauri 配置声明，此处暴露测试与可访问性锚点） */
export function TrayBadge({ label, count }: { label: string; count?: number }) {
  return (
    <span role="status" aria-label={`${label}${count ? ` ${count} 条` : ""}`} data-testid="tray-badge">
      {label}
    </span>
  );
}

/** 快捷键提示 */
export function ShortcutHint({ keys, description }: { keys: string; description: string }) {
  return (
    <span data-testid="shortcut-hint">
      <kbd>{keys}</kbd> {description}
    </span>
  );
}

/** 系统对话框（确认/警告）——展示层；实际调用走适配器 */
export function SystemDialog({ title, message, confirmLabel = "确定", onConfirm }: { title: string; message: string; confirmLabel?: string; onConfirm?: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} data-testid="system-dialog" style={{ padding: "var(--uiflow-space-6)" }}>
      <h2>{title}</h2>
      <p>{message}</p>
      <button type="button" onClick={onConfirm}>
        {confirmLabel}
      </button>
    </div>
  );
}

/** 多窗口状态：让组件读取/同步窗口模式（Mock 通过 window.__UI_FLOW_WINDOW_MODE__ 注入） */
export function windowModeFromEnv(): WindowMode {
  if (typeof globalThis !== "undefined") {
    const v = (globalThis as { __UI_FLOW_WINDOW_MODE__?: string }).__UI_FLOW_WINDOW_MODE__;
    if (v === "normal" || v === "minimized" || v === "maximized") return v;
  }
  return "normal";
}

export { setWindowTitle };
