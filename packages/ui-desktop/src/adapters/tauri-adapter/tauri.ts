/**
 * Tauri 适配器（Tier 2）—— 唯一允许 import "@tauri-apps/api" 的地方。
 * 业务代码与 ui-desktop 其它目录（tonic/custom）只能经由本文件访问系统能力。
 */

export interface WindowState {
  label: string;
  title: string;
  focused: boolean;
  minimized: boolean;
  maximized: boolean;
}

export async function currentWindowLabel(): Promise<string> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow().label;
}

export async function setWindowTitle(title: string): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTitle(title);
}

export async function minimizeWindow(): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().minimize();
}

export async function toggleMaximize(): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().toggleMaximize();
}

export async function onCloseRequested(handler: () => void): Promise<() => void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow().onCloseRequested(async () => handler());
}

export async function setTrayTooltip(tooltip: string): Promise<void> {
  const { TrayIcon } = await import("@tauri-apps/api/tray");
  void TrayIcon;
  void tooltip;
  // 实现顺序：托盘由 Tauri 配置（tauri.conf.json）声明，运行时通过 TrayIcon 更新 tooltip
}
