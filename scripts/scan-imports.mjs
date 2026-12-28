// 静态扫描：拦截 features/ 绕过 packages/ui 直接导入 antd / @ant-design/* / @tonic-ui/*，
// 以及通过相对路径深入 packages/ui/src 的“深度导入”。

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { globToRegExp, matchAny, toPosix } from "./lib/paths.mjs";

const CODE_EXT = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"]);
const STYLE_EXT = new Set([".css", ".scss", ".less"]);
const IMPORT_RES = [
  /\bimport\s+(?:type\s+)?[^;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  /\bexport\s+[^;]*?\sfrom\s*["']([^"']+)["']/g,
  /@(?:import|use|forward)\s+["']([^"']+)["']/g,
  /\bcomposes:\s*[^;]*?\sfrom\s*["']([^"']+)["']/g,
];

/** 'antd/lib/x' -> 'antd'；'@ant-design/icons/lib' -> '@ant-design/icons' */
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
  for (const re of IMPORT_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(content))) out.add(m[1]);
  }
  return out;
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
    const ext = path.extname(abs);
    if (!CODE_EXT.has(ext) && !STYLE_EXT.has(ext)) continue;
    scanned++;
    const relPath = toPosix(path.relative(root, abs));
    const content = await readFile(abs, "utf8");
    const lines = content.split("\n");
    const banned = new Set();
    for (const spec of specifiersOf(content)) {
      const pkg = packageName(spec);
      if (matchAny(pkg, cfg.bannedImports) || (pkg === "antd" && matchAny(spec, cfg.bannedImports))) banned.add(spec);
      // 深度导入：../../packages/ui/src/...
      if (/(^|\/)packages\/ui\/src\//.test(spec) && !spec.startsWith("@")) banned.add(spec);
    }
    if (!banned.size) continue;
    lines.forEach((line, i) => {
      for (const spec of banned) {
        // 带引号精确匹配，避免 "@tonic-ui/react" 的行同时命中 "tonic-ui"
        if (line.includes(`"${spec}"`) || line.includes(`'${spec}'`)) {
          const why = /packages\/ui\/src\//.test(spec) ? "深度导入，请改用包入口" : "裸导入被禁包";
          violations.push(`${relPath}:${i + 1}: ${why} "${spec}"（只允许从 ${cfg.uiPackageName} 导入）`);
        }
      }
    });
  }
  return { ok: violations.length === 0, violations, scanned };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const { parseArgs, fail, ok } = await import("./cli.mjs");
  const { loadConfig } = await import("./config.mjs");
  const { resolveRoot } = await import("./paths.mjs");
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  const result = await scanImports(root, cfg);
  if (result.ok) ok(`裸导入扫描通过（${result.scanned} 个文件）`);
  else {
    console.error(`✗ 发现 ${result.violations.length} 处越界导入：`);
    for (const v of result.violations) console.error(`    ${v}`);
    fail("请通过 packages/ui 导出的组件访问 UI 库，或在 packages/ui 中登记适配器");
  }
}
