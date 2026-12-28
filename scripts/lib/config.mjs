// 配置加载：默认值 + 仓库根目录的 ui-flow.config.json。

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { defaultPlatformConfig } from "./platforms.mjs";

export const DEFAULT_CONFIG = Object.freeze({
  configFile: "ui-flow.config.json",
  protocol_version: 2,
  uiPackageDir: "packages/ui",
  uiPackageName: "@ui-flow/ui",
  featuresDir: "features",
  specsDir: "specs",
  apiDirs: ["api", "features/*/api"],
  apiExempt: ["api/_*", "features/_*"],
  tokensFile: "design/tokens.css",
  protectedPaths: ["packages/ui/**", "packages/ui-*/**", "design/tokens.css", "design/tokens.json", "design/generated/**"],
  bannedImports: ["antd", "@ant-design/*", "tonic-ui", "@tonic-ui/*", "@ant-design/cssinjs"],
  agentNames: ["agent", "assistant", "bot", "ai", "claude", "codex", "cursor", "copilot", "pi", "glm", "gpt", "llm"],
  labels: {
    allowTokens: "design-tokens",
    allowUiInfra: "ui-infra",
  },
  // 本仓库启用的平台（init --platforms 指定；后续 ui-flow platforms add 补充）
  enabledPlatforms: ["web"],
  // v2.0 平台配置模型（ui-flow.config.json#platforms 可覆写每个平台）
  platforms: defaultPlatformConfig(),
});

export async function loadConfig(root) {
  const file = path.join(root, "ui-flow.config.json");
  try {
    const raw = JSON.parse(await readFile(file, "utf8"));
    return mergeConfig(DEFAULT_CONFIG, raw);
  } catch (e) {
    if (e.code === "ENOENT") return structuredClone(DEFAULT_CONFIG);
    throw new Error(`ui-flow.config.json 解析失败：${e.message}`);
  }
}

/** 目标仓库是否已由 `ui-flow init` 初始化（ui-flow.config.json 存在）。 */
export function isInitialized(root) {
  return existsSync(path.join(root, "ui-flow.config.json"));
}

export const INIT_HINT =
  "本仓库尚未初始化 ui-flow。这是一个 UI 开发 workflow，必须先在使用 UI 开发的仓库执行：\n    npx github:vince6799/ui-flow init\n  （或已克隆工具包时：node <path-to-ui-flow>/scripts/init.mjs --target .）";

function mergeConfig(base, over) {
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === "object" && !Array.isArray(v) && typeof out[k] === "object" && !Array.isArray(out[k])) {
      out[k] = mergeConfig(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
