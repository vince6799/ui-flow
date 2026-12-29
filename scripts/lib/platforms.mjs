// 平台常量（v2.0）：web · desktop(macos/windows/linux) · mobile(android/ios)。
export const PLATFORMS = Object.freeze(["web", "macos", "windows", "linux", "android", "ios"]);
export const PLATFORM_GROUP = Object.freeze({
  web: "web",
  macos: "desktop",
  windows: "desktop",
  linux: "desktop",
  android: "mobile",
  ios: "mobile",
});

export function isPlatform(p) {
  return PLATFORMS.includes(p);
}

/** 规范化平台列表：接受数组或逗号分隔字符串，去重校验。 */
export function normalizePlatforms(value) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  const out = [];
  for (const p of raw) {
    const s = String(p).trim().toLowerCase();
    if (!s) continue;
    if (!isPlatform(s)) return { ok: false, error: `未知平台「${s}」（可选：${PLATFORMS.join(", ")}）` };
    if (!out.includes(s)) out.push(s);
  }
  if (out.length === 0) return { ok: false, error: "platforms 不能为空" };
  return { ok: true, platforms: out };
}

/** 默认平台配置模型（ui-flow.config.json#platforms） */
export function defaultPlatformConfig() {
  const desktop = {
    stack: "tauri",
    uiPackage: "@ui-flow/ui-desktop",
    tierDirs: { 1: "packages/ui-desktop/src/tonic", 2: "packages/ui-desktop/src/adapters", 3: "packages/ui-desktop/src/custom" },
    bannedImports: ["@tauri-apps/api", "@fluentui/*", "gtk-*", "svelte"],
    importPatterns: ["import\\s+([A-Za-z0-9_.-]+)"],
    previewAdapter: "tauri-driver",
    viewLockKey: "testid",
    devUrl: "http://127.0.0.1:5173/?state={state}",
  };
  const mobile = {
    stack: "react-native",
    uiPackage: "@ui-flow/ui-mobile",
    tierDirs: { 1: "packages/ui-mobile/src/tonic", 2: "packages/ui-mobile/src/adapters", 3: "packages/ui-mobile/src/custom" },
    bannedImports: ["react-native-paper", "native-base", "@expo/vector-icons"],
    importPatterns: ["import\\s+([A-Za-z0-9_.-]+)"],
    previewAdapter: "detox",
    viewLockKey: "testID",
    devUrl: "",
  };
  return {
    web: {
      stack: "react-tonic",
      uiPackage: "@ui-flow/ui",
      tierDirs: { 1: "packages/ui/src/tonic", 2: "packages/ui/src/antd", 3: "packages/ui/src/custom" },
      bannedImports: ["antd", "@ant-design/*", "tonic-ui", "@tonic-ui/*", "@ant-design/cssinjs"],
      importPatterns: ["import\\s+[^;]*?\\s+from\\s+[\"\']([^\"\']+)[\"\']", "require\\(\\s*[\"\']([^\"\']+)[\"\']\\s*\\)"],
      previewAdapter: "playwright",
      viewLockKey: "testid",
      devUrl: "http://127.0.0.1:5173/?state={state}",
    },
    macos: { ...desktop, viewLockKey: "accessibilityIdentifier" },
    windows: { ...desktop, viewLockKey: "AutomationId" },
    linux: { ...desktop, viewLockKey: "testid" },
    android: { ...mobile, previewAdapter: "detox/android", viewLockKey: "testID" },
    ios: { ...mobile, previewAdapter: "detox/ios", viewLockKey: "testID" },
  };
}
