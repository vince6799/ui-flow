// 静态扫描（v2.0 多平台）：
//   1) features/** 只允许从对应平台的 UI 包导入（web: @ui-flow/ui；desktop: @ui-flow/ui-desktop 或 @ui-flow/ui；
//      mobile: @ui-flow/ui-mobile），禁止裸导入被禁第三方 UI 库、禁止跨平台包导入、禁止深度导入 packages/ui*/src
//   2) features/<f>/ui/_shared/** 不得导入任何平台 UI 包或被禁 UI 库
//   3) 原生语言（.swift / .kt / .java）按平台配置的 bannedImports 扫描 import 语句

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { globToRegExp, matchAny, toPosix } from "./lib/paths.mjs";
import { PLATFORMS, PLATFORM_GROUP } from "./lib/platforms.mjs";

const CODE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"]);
const STYLE_EXT = new Set([".css", ".scss", ".less"]);
const NATIVE_EXT = new Set([".swift", ".kt", ".java"]);
const JS_IMPORT_RES = [
  /\bimport\s+(?:type\s+)?[^;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  /\bexport\s+[^;]*?\sfrom\s*["']([^"']+)["']/g,
  /@(?:import|use|forward)\s+["']([^"']+)["']/g,
  /\bcomposes:\s*[^;]*?\sfrom\s*["']([^"']+)["']/g,
];
const NATIVE_IMPORT_RE = /^\s*import\s+([A-Za-z0-9_.\-]+)/gm;

// 跨平台导入拦截（v2.0）
const CROSS_PLATFORM_BANNED = Object.freeze({
  web: ["@ui-flow/ui-desktop", "@ui-flow/ui-mobile", "react-native", "@tauri-apps/api", "@tauri-apps/*"],
  desktop: ["@ui-flow/ui-mobile", "react-native", "react-native-*"],
  mobile: ["@ui-flow/ui", "@ui-flow/ui-desktop", "antd", "@ant-design/*", "@tonic-ui/*", "tonic-ui"],
  shared: ["@ui-flow/ui", "@ui-flow/ui-desktop", "@ui-flow/ui-mobile", "react-native", "antd", "@ant-design/*", "@tonic-ui/*", "tonic-ui", "@tauri-apps/*"],
});

/** 'antd/lib/x' 的包名提取：'antd'；'@ant-design/icons/lib' → '@ant-design/icons' */
export function packageName(specifier) {
  const s = specifier.trim();
  if (s.startsWith("@")) {
    const [scope, name] = s.split("/");
    return name === undefined ? scope : `${scope}/${name}`;
  }
  return s.split("/")[0];
}

function specifiersOf(content) {
  const out = new Set();
  for (const re of JS_IMPORT_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(content))) out.add(m[1]);
  }
  return out;
}

function nativeSpecifiersOf(content, patterns = null) {
  const out = new Set();
  const list = Array.isArray(patterns) && patterns.length ? patterns : null;
  if (list) {
    for (const pat of list) {
      let re;
      try {
        re = new RegExp(pat, "gm");
      } catch {
        continue;
      }
      let m;
      while ((m = re.exec(content))) out.add(String(m[1] ?? m[0]).trim());
    }
    if (out.size) return out;
  }
  let m;
  NATIVE_IMPORT_RE.lastIndex = 0;
  while ((m = NATIVE_IMPORT_RE.exec(content))) out.add(m[1]);
  return out;
}

/** 使用 ui-flow.config.json#platforms.<p>.importPatterns 提取导入（捕获组 1 为模块名）。 */
export function specifiersByPatterns(content, patterns) {
  const out = new Set();
  if (!Array.isArray(patterns)) return out;
  for (const pat of patterns) {
    if (typeof pat !== "string" || !pat) continue;
    let re;
    try {
      re = new RegExp(pat, "gm");
    } catch {
      continue;
    }
    let m;
    while ((m = re.exec(content))) {
      const s = String(m[1] ?? m[0] ?? "").trim();
      if (s) out.add(s);
    }
  }
  return out;
}

// ===== #3 UI 包内部导入隔离（仅特定目录可导入平台设计系统/第三方适配库） =====
const PKG_IMPORT_RULES = [
  {
    pkg: "packages/ui",
    groups: [
      { globs: ["antd", "@ant-design/*", "@ant-design/cssinjs"], allowed: ["packages/ui/src/antd/"] },
      { globs: ["tonic-ui", "@tonic-ui/*"], allowed: ["packages/ui/src/tonic/"] },
      { globs: ["@ui-flow/ui-desktop", "@ui-flow/ui-mobile", "react-native", "@tauri-apps/api", "@tauri-apps/*"], allowed: [] },
    ],
  },
  {
    pkg: "packages/ui-desktop",
    groups: [
      { globs: ["@tauri-apps/api", "@tauri-apps/*"], allowed: ["packages/ui-desktop/src/adapters/"] },
      { globs: ["react-native", "@ui-flow/ui-mobile"], allowed: [] },
      { globs: ["antd", "@ant-design/*", "@tonic-ui/*", "tonic-ui"], allowed: [] },
    ],
  },
  {
    pkg: "packages/ui-mobile",
    groups: [
      { globs: ["@ui-flow/ui", "@ui-flow/ui-desktop", "antd", "@ant-design/*", "@tonic-ui/*", "tonic-ui"], allowed: [] },
      { globs: ["react-native"], allowed: ["packages/ui-mobile/src/tonic/", "packages/ui-mobile/src/adapters/"] },
      { globs: ["react-native-paper", "native-base"], allowed: ["packages/ui-mobile/src/adapters/"] },
    ],
  },
];

export async function scanPackageImports(root, cfg, violations = []) {
  let scanned = 0;
  for (const rule of PKG_IMPORT_RULES) {
    const srcDir = path.join(root, rule.pkg, "src");
    const files = await walk(srcDir, []);
    for (const abs of files) {
      const ext = path.extname(abs).toLowerCase();
      if (!CODE_EXT.has(ext)) continue;
      scanned++;
      const relPath = toPosix(path.relative(root, abs));
      const content = await readFile(abs, "utf8");
      const lines = content.split("\n");
      const specs = specifiersOf(content);
      for (const spec of specs) {
        const pkgName = packageName(spec);
        for (const g of rule.groups) {
          if (!matchAny(pkgName, g.globs) && !matchAny(spec, g.globs)) continue;
          if (g.allowed.some((a) => relPath.startsWith(a))) continue;
          const lineNo = lines.findIndex((l) => l.includes(`"${spec}"`) || l.includes(`'${spec}'`)) + 1;
          const where = g.allowed.length ? `仅允许在 ${g.allowed.join(" / ")} 下导入` : "任何位置都禁止导入";
          violations.push(`${relPath}:${lineNo || 1}: 包内越界导入 "${spec}"（${g.globs.join(", ")} ${where}）`);
        }
      }
    }
  }
  return scanned;
}

/** 从路径推断平台：features/<f>/ui/<platform>/...；ui/_shared 返回 "shared"；其它返回 null */
export function platformOfPath(relPath) {
  const m = /^features\/[a-z0-9][a-z0-9-]*\/ui\/(_shared|[a-z]+)\//.exec(relPath);
  if (!m) return null;
  if (m[1] === "_shared") return "shared";
  return PLATFORMS.includes(m[1]) ? m[1] : null;
}

/** 某路径应禁止的导入包列表 */
export function bannedForPath(relPath, cfg) {
  const groupOf = (p) => PLATFORM_GROUP[p] ?? "web";
  const platform = platformOfPath(relPath);
  if (platform === "shared") return CROSS_PLATFORM_BANNED.shared;
  if (platform) {
    const grp = groupOf(platform);
    const cfgList = cfg.platforms?.[platform]?.bannedImports ?? [];
    const base = [...(cfg.bannedImports ?? []), ...cfgList, ...CROSS_PLATFORM_BANNED[grp]];
    return [...new Set(base)];
  }
  // 非 ui/ 下的 features 代码（如 api/、通用工具）：沿用 web 规则，禁止裸导入 UI 库
  return [...new Set([...(cfg.bannedImports ?? []), ...CROSS_PLATFORM_BANNED.web])];
}

async function walk(dir, acc) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walk(abs, acc);
    else acc.push(abs);
  }
  return acc;
}

/**
 * @returns {Promise<{ok:boolean, violations:string[], scanned:number}>}
 */
export async function scanImports(root, cfg) {
  const violations = [];
  const files = await walk(path.join(root, cfg.featuresDir), []);
  let scanned = 0;
  for (const abs of files) {
    const ext = path.extname(abs).toLowerCase();
    const isJS = CODE_EXT.has(ext) || STYLE_EXT.has(ext);
    const isNative = NATIVE_EXT.has(ext);
    if (!isJS && !isNative) continue;
    scanned++;
    const relPath = toPosix(path.relative(root, abs));
    const content = await readFile(abs, "utf8");
    const lines = content.split("\n");
    const platform = platformOfPath(relPath);
    const bannedList = bannedForPath(relPath, cfg);
    const banned = new Set();
    const patterns = platform && platform !== "shared" ? cfg.platforms?.[platform]?.importPatterns : null;
    const patternSpecs = specifiersByPatterns(content, patterns);

    if (isNative) {
      for (const spec of nativeSpecifiersOf(content, patterns)) {
        if (matchAny(spec, bannedList) || bannedList.some((b) => !b.includes("*") && spec.startsWith(b))) banned.add(spec);
      }
    } else {
      for (const spec of new Set([...specifiersOf(content), ...patternSpecs])) {
        const pkg = packageName(spec);
        if (matchAny(pkg, bannedList) || matchAny(spec, bannedList)) banned.add(spec);
        // 深度导入：packages/ui*/src/...
        if (/(^|\/)packages\/ui(?:-desktop|-mobile)?\/src\//.test(spec) && !spec.startsWith("@")) banned.add(spec);
      }
    }
    if (!banned.size) continue;
    lines.forEach((line, i) => {
      for (const spec of banned) {
        const hit = isNative ? line.includes(spec) : line.includes(`"${spec}"`) || line.includes(`'${spec}'`);
        if (!hit) continue;
        const why = /packages\/ui(?:-desktop|-mobile)?\/src\//.test(spec)
          ? "深度导入，请改用包入口"
          : platform === "shared"
            ? "ui/_shared 不得导入平台 UI 包或被禁 UI 库"
            : platform
              ? `平台 ${platform} 越界导入（只允许导入该平台的 UI 包：${cfg.platforms?.[platform]?.uiPackage ?? "对应包"}${PLATFORM_GROUP[platform] === "desktop" ? " 或 @ui-flow/ui" : ""}）`
              : "裸导入被禁包";
        violations.push(`${relPath}:${i + 1}: ${why} "${spec}"`);
      }
    });
  }
  const pkgScanned = await scanPackageImports(root, cfg, violations);
  return { ok: violations.length === 0, violations, scanned: scanned + pkgScanned };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const { parseArgs, fail, ok } = await import("./lib/cli.mjs");
  const { loadConfig } = await import("./lib/config.mjs");
  const { resolveRoot } = await import("./lib/paths.mjs");
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  const result = await scanImports(root, cfg);
  if (result.ok) ok(`裸导入扫描通过（${result.scanned} 个文件）`);
  else {
    console.error(`✗ 发现 ${result.violations.length} 处越界导入：`);
    for (const v of result.violations) console.error(`    ${v}`);
    fail("请通过各平台的 packages/ui* 导出组件访问 UI 库；跨平台导入与未登记适配器均被禁止");
  }
}
