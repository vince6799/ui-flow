#!/usr/bin/env node
// Skill 输出契约校验命令。
//   node scripts/skill-output-check.mjs design-direction --feature <f> [--file <path>] [--root <repo>]
//   node scripts/skill-output-check.mjs audit-report     --feature <f> [--file <path>] [--root <repo>]
//   node scripts/skill-output-check.mjs all --feature <f> | --all
// 退出码：0 通过；1 有错误。

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fail, ok, parseArgs, usage } from "./lib/cli.mjs";
import { loadConfig } from "./lib/config.mjs";
import { checkAuditReportFile, checkDesignDirectionFile, validateAuditReport, validateDesignDirection } from "./lib/contracts.mjs";
import { isFile, resolveRoot } from "./lib/paths.mjs";

const USAGE = `ui-flow 输出契约校验
  design-direction --feature <f> [--file <path>]    校验 specs/<f>/design-direction.md
  audit-report     --feature <f> [--file <path>]    校验 specs/<f>/audit-report.json（联动 design-direction 的 forbidden:n）
  all              --feature <f> | --all            两者都校验 / 遍历 specs/ 下全部功能`;

const args = parseArgs(process.argv.slice(2));
const [cmd] = args._;
if (!cmd || !["design-direction", "audit-report", "all"].includes(cmd)) usage(USAGE);
const root = resolveRoot(args.root);
const cfg = await loadConfig(root);

async function listFeatures() {
  const entries = await readdir(path.join(root, cfg.specsDir), { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.startsWith("_")).map((e) => e.name).sort();
}

async function checkOne(kind, feature, file) {
  if (kind === "design-direction") {
    if (file) return validateDesignDirection(await readFile(path.resolve(file), "utf8"), { feature, root, cfg });
    return checkDesignDirectionFile(root, feature, cfg);
  }
  if (file) {
    const raw = JSON.parse(await readFile(path.resolve(file), "utf8"));
    const dd = await checkDesignDirectionFile(root, feature, cfg);
    return validateAuditReport(raw, { feature, forbiddenCount: dd.stats.forbidden ?? null, designErrors: dd.errors });
  }
  return checkAuditReportFile(root, feature, cfg);
}

let bad = 0;
const report = (tag, res) => {
  if (res.ok) {
    ok(`${tag} ${Object.entries(res.stats ?? {}).map(([k, v]) => `${k}=${v}`).join(" ")}`);
  } else {
    bad++;
    console.error(`✗ ${tag}`);
    for (const e of res.errors) console.error(`    ${e}`);
  }
};

if (cmd === "all") {
  const features = args.all ? await listFeatures() : [args.feature];
  if (!features[0]) fail("需要 --feature <f> 或 --all");
  for (const f of features) {
    if (isFile(path.join(root, cfg.specsDir, f, "design-direction.md"))) report(`${f}/design-direction.md`, await checkOne("design-direction", f));
    if (isFile(path.join(root, cfg.specsDir, f, "audit-report.json"))) report(`${f}/audit-report.json`, await checkOne("audit-report", f));
  }
} else {
  const features = args.feature ? [args.feature] : [];
  if (!features[0]) usage(USAGE);
  report(`specs/${features[0]}/${cmd === "design-direction" ? "design-direction.md" : "audit-report.json"}`, await checkOne(cmd, features[0], args.file));
}
process.exit(bad ? 1 : 0);
