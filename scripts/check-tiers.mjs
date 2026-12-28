// 降级登记扫描（v2.0 多平台）：每个 UI 包（packages/ui · packages/ui-desktop · packages/ui-mobile）
// 的 Tier 2（antd / adapters）与 Tier 3（custom）组件文件必须在对应包的 tiers.json 登记
// （含 platform、tier、reason 与人工批准）；登记了但路径不存在/与 platform·tier 不一致也视为失败。

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { validate, loadSchema } from "./lib/schema.mjs";
import { isDir, isFile, toPosix } from "./lib/paths.mjs";
import { PLATFORMS } from "./lib/platforms.mjs";

const SKIP_FILE = /(^|\/)(index|types|\_[^/]+)\.tsx?$|\.(test|spec|stories|d)\.tsx?$|(^|\/)\_template\//;
const SEG_TIER = { tonic: 1, antd: 2, adapters: 2, custom: 3 };
const PATH_RE = /^packages\/ui(?:-(?:desktop|mobile))?\/src\/(tonic|antd|adapters|custom)\//;

async function walk(dir, acc, re = /\.tsx?$/) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walk(abs, acc, re);
    else if (re.test(e.name) && !SKIP_FILE.test(toPosix(abs))) acc.push(abs);
  }
  return acc;
}

export function packageDirOf(uiPackage) {
  // @ui-flow/ui → packages/ui ; @ui-flow/ui-desktop → packages/ui-desktop
  const short = String(uiPackage ?? "").replace(/^@ui-flow\//, "");
  return `packages/${short}`;
}

export async function loadTiers(root, cfg) {
  const { registry, errors, files } = await loadAllTiers(root, cfg);
  return { file: files[0] ?? path.join(root, cfg.uiPackageDir, "tiers.json"), registry, errors };
}

export async function loadAllTiers(root, cfg) {
  const dirs = new Set();
  for (const p of Object.values(cfg.platforms ?? {})) dirs.add(packageDirOf(p.uiPackage));
  dirs.add(cfg.uiPackageDir);
  const files = [];
  const errors = [];
  const components = [];
  const schema = await loadSchema("component-tier.schema.json");
  for (const d of [...dirs].sort()) {
    if (!isDir(path.join(root, d))) continue;
    const file = path.join(root, d, "tiers.json");
    if (!isFile(file)) {
      errors.push(`缺少 ${d}/tiers.json（包含 Tier 2/3 组件的包必须有降级登记）`);
      continue;
    }
    files.push(file);
    let registry;
    try {
      registry = JSON.parse(await readFile(file, "utf8"));
    } catch (e) {
      errors.push(`${d}/tiers.json 不是合法 JSON：${e.message}`);
      continue;
    }
    errors.push(...validate(schema, registry).map((e) => `${d}/tiers.json ${e}`));
    for (const c of registry.components ?? []) components.push({ ...c, __file: `${d}/tiers.json` });
  }
  return { registry: components.length ? { schema_version: 1, components } : null, errors, files };
}

/**
 * @returns {Promise<{ok:boolean, violations:string[], tiers:{1:number,2:number,3:number}}>}
 */
export async function checkTiers(root, cfg) {
  const violations = [];
  const { registry, errors } = await loadAllTiers(root, cfg);
  violations.push(...errors);
  const counts = { 1: 0, 2: 0, 3: 0 };
  if (!registry) return { ok: false, violations, tiers: counts };

  const components = registry.components ?? [];
  const covers = [];
  for (const c of components) {
    counts[c.tier] = (counts[c.tier] ?? 0) + 1;
    const abs = path.join(root, c.path);
    const isPrefix = !/\.[a-z]+$/.test(c.path) || isDir(abs);
    if (isPrefix ? !isDir(abs) : !isFile(abs)) {
      violations.push(`tiers.json 登记的路径不存在（陈旧记录）：${c.path}`);
      continue;
    }
    const m = PATH_RE.exec(c.path);
    if (!m) {
      violations.push(`${c.__file} ${c.id}: 路径不在 packages/ui(-desktop|-mobile)/src/(tonic|antd|adapters|custom)/ 下`);
    } else if (SEG_TIER[m[1]] !== c.tier) {
      violations.push(`${c.__file} ${c.id}: tier=${c.tier} 但路径目录是 ${m[1]}/（应为 tier=${SEG_TIER[m[1]]}）`);
    }
    const plat = cfg.platforms?.[c.platform];
    if (plat && PLATFORMS.includes(c.platform)) {
      const expectedDir = packageDirOf(plat.uiPackage);
      if (!c.path.startsWith(`${expectedDir}/`)) {
        violations.push(`${c.__file} ${c.id}: platform=${c.platform} 与包路径不一致（期望 ${expectedDir}/，实际 ${c.path}）`);
      }
      const tierDir = plat.tierDirs?.[String(c.tier)] ?? plat.tierDirs?.[c.tier];
      if (tierDir && !c.path.startsWith(`${tierDir.replace(/\/$/, "")}/`)) {
        // 共享同包同组平台（desktop/mobile 共用包）允许任一同组平台的 tierDir
        const alt = Object.entries(cfg.platforms ?? {})
          .filter(([, p2]) => p2.uiPackage === plat.uiPackage)
          .map(([, p2]) => (p2.tierDirs?.[String(c.tier)] ?? p2.tierDirs?.[c.tier] ?? "").replace(/\/$/, ""))
          .filter(Boolean);
        if (!alt.some((d) => c.path.startsWith(`${d}/`))) {
          violations.push(`${c.__file} ${c.id}: platform=${c.platform} tier=${c.tier} 的路径应在 ${tierDir}/ 下，实际 ${c.path}`);
        }
      }
    } else if (c.platform && !PLATFORMS.includes(c.platform)) {
      violations.push(`${c.__file} ${c.id}: platform 非法：${c.platform}`);
    }
    if (c.tier >= 2 && cfg.agentNames.some((a) => String(c.approved_by ?? "").toLowerCase().includes(`:${a}`) || String(c.approved_by ?? "").toLowerCase() === `human:${a}`)) {
      violations.push(`${c.__file} ${c.id}: approved_by 不能是 Agent`);
    }
    covers.push({ prefix: isPrefix ? `${toPosix(c.path).replace(/\/$/, "")}/` : toPosix(c.path), exact: toPosix(c.path), tier: c.tier, id: c.id, platform: c.platform });
  }

  // 扫描每个存在的 UI 包的 tier 2/3 目录
  const pkgDirs = new Set(Object.values(cfg.platforms ?? {}).map((p) => packageDirOf(p.uiPackage)));
  pkgDirs.add(cfg.uiPackageDir);
  for (const pkg of [...pkgDirs].sort()) {
    const src = path.join(root, pkg, "src");
    if (!isDir(src)) continue;
    for (const [dirName, tier] of [["antd", 2], ["adapters", 2], ["custom", 3]]) {
      const dir = path.join(src, dirName);
      if (!isDir(dir)) continue;
      for (const abs of await walk(dir, [])) {
        const r = toPosix(path.relative(root, abs));
        const hit = covers.find((c) => (c.prefix && r.startsWith(c.prefix)) || r === c.exact);
        if (!hit) violations.push(`未登记的 Tier ${tier} 组件：${r}（请在 ${pkg}/tiers.json 登记并填写 platform/reason 与人工批准）`);
        else if (hit.tier !== tier) violations.push(`${r} 位于 Tier ${tier} 目录，但登记为 Tier ${hit.tier}`);
      }
    }
  }

  // AntD 适配器必须设置前缀隔离（web 包）
  const antdDir = path.join(root, cfg.uiPackageDir, "src", "antd");
  if (isDir(antdDir)) {
    const providerFiles = (await walk(antdDir, [])).filter((f) => /provider/i.test(path.basename(f)));
    for (const f of providerFiles) {
      const content = await readFile(f, "utf8");
      if (!/prefixCls\s*[:=]/.test(content)) violations.push(`${toPosix(path.relative(root, f))} 未设置 prefixCls，AntD 样式会污染全局`);
    }
  }

  return { ok: violations.length === 0, violations, tiers: counts };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const { parseArgs, fail, ok } = await import("./lib/cli.mjs");
  const { loadConfig } = await import("./lib/config.mjs");
  const { resolveRoot } = await import("./lib/paths.mjs");
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  const result = await checkTiers(root, cfg);
  if (result.ok) ok(`降级登记检查通过（Tier1=${result.tiers[1]} Tier2=${result.tiers[2]} Tier3=${result.tiers[3]}）`);
  else {
    console.error(`✗ 发现 ${result.violations.length} 处降级登记问题：`);
    for (const v of result.violations) console.error(`    ${v}`);
    fail("Tier 2/3 组件必须登记 platform/reason 并经人工批准");
  }
}
