#!/usr/bin/env node
// brief.md lint。用法：
//   node scripts/brief-lint.mjs <brief.md> [<brief.md> ...] [--feature <f>]
//   node scripts/brief-lint.mjs --all [--root <repo>]
// 退出码：0 通过；1 有错误。--quiet 只输出错误。

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { lintBrief } from "./lib/brief.mjs";
import { loadConfig } from "./lib/config.mjs";
import { fail, ok, parseArgs, warn } from "./lib/cli.mjs";
import { isFile, rel, resolveRoot } from "./lib/paths.mjs";

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const args = parseArgs(process.argv.slice(2));
const root = resolveRoot(args.root);
const cfg = await loadConfig(root);

let files = args._.map((f) => path.resolve(f));
if (args.all) {
  const dir = path.join(root, cfg.specsDir);
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  files = entries.filter((e) => e.isDirectory() && !e.name.startsWith("_")).map((e) => path.join(dir, e.name, "brief.md")).filter(isFile);
}
if (files.length === 0) fail("没有可检查的 brief.md（指定文件或使用 --all）");

let bad = 0;
for (const file of files) {
  const inferred = path.basename(path.dirname(file));
  const feature = args.feature ?? (SLUG.test(inferred) ? inferred : null);
  const result = await lintBrief(await readFile(file, "utf8"), { feature, cfg });
  const tag = rel(root, file);
  if (result.ok) {
    if (!args.quiet) {
      const s = result.stats;
      ok(`${tag}  status=${s.status} rounds=${s.grill_rounds} AC=${s.acceptance_criteria} decisions=${s.decisions} assumptions=${s.assumptions}`);
    }
    for (const w of result.warnings) warn(`${tag}: ${w}`);
  } else {
    bad++;
    console.error(`✗ ${tag}`);
    for (const e of result.errors) console.error(`    ${e}`);
  }
}
process.exit(bad ? 1 : 0);
