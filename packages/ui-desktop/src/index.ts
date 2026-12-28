/**
 * @ui-flow/ui-desktop —— 桌面端（macOS / Windows / Linux）唯一 UI 入口（D1=B Tauri）。
 * Tier 1（tonic/）· Tier 2（adapters/，@tauri-apps/api 隔离）· Tier 3（custom/）。
 * 业务侧禁止直接导入 @tauri-apps/api；桌面端可同时使用 @ui-flow/ui 的 web 组件（Tauri 前端同构）。
 */
export * from "./tonic/index";
export * from "./adapters/index";
export * from "./custom/index";
