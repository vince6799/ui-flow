/**
 * @ui-flow/ui-mobile —— 移动端（Android / iOS）唯一 UI 入口（D2=A React Native）。
 * Tier 1（tonic/）· Tier 2（adapters/，第三方 RN 库隔离）· Tier 3（custom/）。
 * 业务侧禁止直接导入 react-native 第三方 UI 库与 web 包（@ui-flow/ui / @ui-flow/ui-desktop）。
 */
export * from "./tonic/index";
export * from "./adapters/index";
export * from "./custom/index";
