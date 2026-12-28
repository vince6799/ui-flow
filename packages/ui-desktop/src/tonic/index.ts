// Tier 1 导出（desktop）：Tonic 语义 → 桌面主题/原语；Tauri 系统能力仅经 ../adapters 暴露。
export { TonicMountDesktop, desktopTheme, DESKTOP_TOKEN_VERSION } from "./provider";
export type { TonicMountDesktopProps } from "./provider";
export { WindowShell, AppMenu, TrayBadge, ShortcutHint, SystemDialog, windowModeFromEnv } from "./primitives";
export type { WindowMode, WindowShellProps, MenuItem } from "./primitives";
