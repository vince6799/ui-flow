#!/usr/bin/env node
// ADR 校验命令（M11）：
//   node scripts/check-adr.mjs [--root <repo>] [--changed <list-file>] [--base <git-ref>] [--label <name>]...
//   node scripts/check-adr.mjs --sync-index        重新生成 docs/adr/README.md 索引表
//   node scripts/check-adr.mjs --accept <id> --by <人工姓名>   人工把 proposed ADR 置为 accepted（TTY 确认或 UI_FLOW_HUMAN_CONFIRM=yes）
//
// 校验：文件命名/编号连续、frontmatter 必填与 status、候选方案 ≥2 与被拒原因、superseded 双向链、
//       索引一致性；提供 --changed/--base 时追加「架构性变更必须附带 ADR（或 adr-not-needed 标签）」。

import { readFile } from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";
import readline from "node:readline";
import { parseArgs, fail, ok } from "./lib/cli.mjs";
import { INIT_HINT, isInitialized, loadConfig } from "./lib/config.mjs";
import { resolveRoot, isFile } from "./lib/paths.mjs";
import { ADR_DIR, AdrActionError, acceptAdr, checkAdrCoverage, syncAdrIndex, validateAdrDir } from "./lib/adr.mjs";
import { checkToolkitScope } from "./check-scope.mjs";

export async function runAdrCheck(root, cfg, { changedFiles = null, labels = [] } = {}) {
  const violations = [];
  const dirRes = await validateAdrDir(root, { adrDir: ADR_DIR, cfg });
  violations.push(...dirRes.errors);
  let coverage = { ok: true, violations: [], protectedHits: [] };
  if (changedFiles) {
    coverage = checkAdrCoverage(changedFiles, { labels, adrDir: ADR_DIR });
    violations.push(...coverage.violations);
  }
  return { ok: violations.length === 0, violations, adrCount: dirRes.adrs.length, coverage };
}


async function confirmHuman(action) {
  if (process.env.UI_FLOW_HUMAN_CONFIRM === "yes") return;
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ans = await rl.question(`⚠  即将执行人工操作：${action}\n   确认请输入 yes：`);
    rl.close();
    if (ans.trim().toLowerCase() === "yes") return;
    fail("已取消");
  }
  fail(`「${action}」必须由人工执行：请在终端交互运行，或由人工设置 UI_FLOW_HUMAN_CONFIRM=yes`);
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  if (args.accept) {
    if (!isInitialized(root)) fail(INIT_HINT);
    if (!args.by || args.by === true) fail("需要 --by <人工姓名>（Accepted 必须由人工设置）");
    await confirmHuman(`accept ADR ${args.accept} by ${args.by}`);
    try {
      const r = await acceptAdr(root, args.accept, { by: args.by, agentNames: cfg.agentNames });
      ok(`${r.id} → accepted（deciders: ${r.by}，已同步索引：${r.file}）`);
      process.exit(0);
    } catch (e) {
      if (e instanceof AdrActionError) fail(`[${e.code}] ${e.message}`);
      fail(e.stack ?? String(e));
    }
  }
  if (args["sync-index"]) {
    try {
      const n = await syncAdrIndex(root, { adrDir: ADR_DIR });
      ok(`已同步 docs/adr/README.md 索引（${n} 篇 ADR）`);
    } catch (e) {
      fail(e.message);
    }
    process.exit(0);
  }
  const labels = [].concat(args.label ?? []);
  let files = null;
  if (args.changed && isFile(args.changed)) {
    files = (await readFile(args.changed, "utf8")).split("\n").map((l) => l.trim()).filter(Boolean);
  } else if (args.base) {
    try {
      const out = execSync(`git diff --name-only --diff-filter=ACMR ${args.base}...HEAD`, { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString();
      files = out.split("\n").map((l) => l.trim()).filter(Boolean);
    } catch {}
  }
  void checkToolkitScope;
  const r = await runAdrCheck(root, cfg, { changedFiles: files, labels });
  if (r.ok) ok(`ADR 校验通过（${r.adrCount} 篇）` + (r.coverage.protectedHits?.length ? `，受保护路径 ${r.coverage.protectedHits.length} 处已覆盖${r.coverage.waived ? "（adr-not-needed 放行）" : ""}` : ""));
  else {
    console.error(`✗ ADR 校验失败（${r.violations.length}）：`);
    for (const v of r.violations) console.error(`    ${v}`);
    fail("先修正 ADR（docs/adr/README.md 有 SOP 与模板）");
  }
}
