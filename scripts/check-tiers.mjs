// 降级登记扫描：packages/ui/src/antd/**（Tier 2）与 src/custom/**（Tier 3）中的组件
// 必须在 packages/ui/tiers.json 登记（含 reason 与人工批准）；登记了但文件不存在也视为失败。

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { validate, loadSchema } from "./lib/schema.mjs";
import { globToRegExp, isDir, isFile, toPosix } from "./lib/paths.mjs";

const SKIP_FILE = /(^|\/)(index|types|\_[^/]+)\.tsx?$|\.(test|spec|stories|d)\.tsx?$|(^|\/)\_template\//;
const TIER_DIR = { 1: "tonic", 2: "antd", 3: "custom" };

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
    else if (/\.tsx?$/.test(e.name) && !SKIP_FILE.test(toPosix(abs))) acc.push(abs);
  }
  return acc;
}

export async function loadTiers(root, cfg) {
  const file = path.join(root, cfg.uiPackageDir, "tiers.json");
  if (!isFile(file)) return { file, registry: null, errors: [`缺少 ${toPosix(path.relative(root, file))}`] };
  const errors = [];
  let registry;
  try {
    registry = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    return { file, registry: null, errors: [`${toPosix(path.relative(root, file))} 不是合法 JSON：${e.message}`] };
  }
  const schema = await loadSchema("component-tier.schema.json");
  errors.push(...validate(schema, registry).map((e) => `tiers.json ${e}`));
  return { file, registry, errors };
}

/**
 * @returns {Promise<{ok:boolean, violations:string[], tiers:{1:number,2:number,3:number}}>}
 */
export async function checkTiers(root, cfg) {
  const violations = [];
  const { registry, errors } = await loadTiers(root, cfg);
  violations.push(...errors);
  const counts = { 1: 0, 2: 0, 3: 0 };
  if (!registry) return { ok: false, violations, tiers: counts };

  const components = registry.components ?? [];
  const covers = [];
  for (const c of components) {
    counts[c.tier]++;
    const abs = path.join(root, c.path);
    const isPrefix = !/\.[a-z]+$/.test(c.path) || isDir(abs);
    if (isPrefix ? !isDir(abs) : !isFile(abs)) {
      violations.push(`tiers.json 登记的路径不存在（陈旧记录）：${c.path}`);
      continue;
    }
    if (!c.path.startsWith(`packages/ui/src/${TIER_DIR[c.tier]}/`)) {
      violations.push(`tiers.json ${c.id}: tier=${c.tier} 但路径不在 src/${TIER_DIR[c.tier]}/ 下`);
    }
    if (c.tier >= 2 && cfg.agentNames.some((a) => c.approved_by.toLowerCase().includes(`:${a}`) || c.approved_by.toLowerCase() === `human:${a}`)) {
      violations.push(`tiers.json ${c.id}: approved_by 不能是 Agent`);
    }
    covers.push({ prefix: isPrefix ? `${toPosix(c.path).replace(/\/$/, "")}/` : toPosix(c.path), exact: toPosix(c.path), tier: c.tier, id: c.id });
  }

  const uiSrc = path.join(root, cfg.uiPackageDir, "src");
  for (const tier of [2, 3]) {
    const dir = path.join(uiSrc, TIER_DIR[tier]);
    const files = await walk(dir, []);
    for (const abs of files) {
      const r = toPosix(path.relative(root, abs));
      const hit = covers.find((c) => (c.prefix && r.startsWith(c.prefix)) || r === c.exact);
      if (!hit) violations.push(`未登记的 Tier ${tier} 组件：${r}（请在 packages/ui/tiers.json 登记并填写 reason 与人工批准）`);
      else if (hit.tier !== tier) violations.push(`${r} 位于 Tier ${tier} 目录，但登记为 Tier ${hit.tier}`);
    }
  }

  // AntD 适配器必须设置前缀隔离
  const antdDir = path.join(uiSrc, "antd");
  const providerFiles = (await walk(antdDir, [])).filter((f) => /provider/i.test(path.basename(f)));
  if (providerFiles.length) {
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
    fail("Tier 2/3 组件必须登记 reason 并经人工批准");
  }
}
