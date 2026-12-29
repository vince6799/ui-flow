// ui-flow 平台包的类型 shim：在未安装 react/antd/@tonic-ui/react/react-native/@tauri-apps/api 等 peer 依赖时，
// 提供最小声明以支持 `tsc --noEmit` 的静态语法/内部类型校验。真实工程请用真实 SDK 类型替代本文件。
declare module "react" {
  export type ReactNode = any;
  export function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  export function useState<T>(initial: T): [T, (v: T) => void];
}
declare module "react/jsx-runtime" {
  export const jsx: any;
  export const jsxs: any;
  export const jsxDEV: any;
  export const Fragment: any;
}
declare namespace JSX {
  interface Element {}
  interface ElementAttributesProperty { props: {}; }
  interface IntrinsicElements { [elemName: string]: any; }
}
declare module "antd" {
  export const ConfigProvider: any;
  export const Table: any;
  export type TableProps<T = any> = {
    columns?: any;
    rowKey?: any;
  };
}
declare module "@ant-design/cssinjs" {
  export const StyleProvider: any;
}
declare module "@tonic-ui/react" {
  export const cssReset: any;
  export const TonicProvider: any;
  export const ColorModeProvider: any;
}
declare module "react-native" {
  export function useColorScheme(): "light" | "dark" | null;
}
declare module "@tauri-apps/api/window" {
  export function getCurrentWindow(): any;
}
declare module "@tauri-apps/api/tray" {
  export const TrayIcon: any;
}
declare module "@ui-flow/ui" {
  export const TonicMount: any;
  export function tonicTheme(): any;
  export const Button: any;
  export const Input: any;
}
