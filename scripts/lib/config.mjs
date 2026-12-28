// 配置加载：默认值 + 仓库根目录的 ui-flow.config.json。

import { readFile } from "node:fs/promises";
import path from "node:path";

export const DEFAULT_CONFIG = Object.freeze({
  uiPackageDir: "packages/ui",
  uiPackageName: "@ui-flow/ui",
  featuresDir: "features",
  specsDir: "specs",
  apiDirs: ["api", "features/*/api"],
  apiExempt: ["api/_*", "features/_*"],
  tokensFile: "design/tokens.css",
  protectedPaths: ["packages/ui/**", "design/tokens.css"],
  bannedImports: ["antd", "@ant-design/*", "tonic-ui", "@tonic-ui/*", "@ant-design/cssinjs"],
  agentNames: ["agent", "assistant", "bot", "ai", "claude", "codex", "cursor", "copilot", "pi", "glm", "gpt", "llm"],
  labels: {
    allowTokens: "design-tokens",
    allowUiInfra: "ui-infra",
  },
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
