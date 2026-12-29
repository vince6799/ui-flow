#!/usr/bin/env node
// 一键运行全部静态检查：brief lint · gate 校验 · 裸导入 · 降级登记 · 目录边界（提供 --base/--changed 时）。
// 用法：node scripts/ui-flow-check.mjs [--root <repo>] [--base <git-ref>] [--changed <list-file>] [--label <name>]... [--allow-tokens] [--allow-ui-infra] [--skip <name,...>]

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { checkBoundaries, gitChangedFiles } from "./check-boundaries.mjs";
import { checkToolkitScope, isToolkitRepo } from "./check-scope.mjs";
import { ADR_DIR, checkAdrCoverage, checkFeatureAdrGate, validateAdrDir } from "./lib/adr.mjs";
import { checkAuditReportFile, checkDesignDirectionFile } from "./lib/contracts.mjs";
import { checkTokens } from "./gen-tokens.mjs";
import { PLATFORMS } from "./lib/platforms.mjs";
import { checkTiers } from "./check-tiers.mjs";
import { scanImports } from "./scan-imports.mjs";
import { lintBrief } from "./lib/brief.mjs";
import { INIT_HINT, isInitialized, loadConfig } from "./lib/config.mjs";
import { parseArgs } from "./lib/cli.mjs";
import { isFile, resolveRoot } from "./lib/paths.mjs";
import { assertGateShape, replayHistory } from "./lib/state-machine.mjs";

const args = parseArgs(process.argv.slice(2));
const root = resolveRoot(args.root);
const cfg = await loadConfig(root);
const skip = new Set(String(args.skip ?? "").split(",").filter(Boolean));
const results = [];

let changedFiles = null;
if (args.changed) {
  if (!isFile(args.changed)) fail(`--changed 文件不存在：${args.changed}`, 2);
  changedFiles = (await readFile(args.changed, "utf8")).split("\n").map((l) => l.trim()).filter(Boolean);
} else if (args.base) {
  changedFiles = gitChangedFiles(root, args.base);
}
const labels = [].concat(args.label ?? []);

async function step(name, fn) {
  if (skip.has(name)) return;
  try {
    results.push({ name, ...(await fn()) });
  } catch (e) {
    results.push({ name, ok: false, summary: e.message, violations: [] });
  }
}

async function listSpecDirs() {
  const dir = path.join(root, cfg.specsDir);
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.startsWith("_")).map((e) => e.name).sort();
}

await step("brief", async () => {
  const violations = [];
  let n = 0;
  for (const f of await listSpecDirs()) {
    const file = path.join(root, cfg.specsDir, f, "brief.md");
    if (!isFile(file)) continue;
    n++;
    const r = await lintBrief(await readFile(file, "utf8"), { feature: f, cfg });
    violations.push(...r.errors.map((e) => `${cfg.specsDir}/${f}/brief.md: ${e}`));
  }
  return { ok: violations.length === 0, summary: `${n} 份 brief`, violations };
});

await step("gate", async () => {
  const violations = [];
  let n = 0;
  for (const f of await listSpecDirs()) {
    const file = path.join(root, cfg.specsDir, f, "gate.json");
    if (!isFile(file)) continue;
    n++;
    let gate;
    try {
      gate = JSON.parse(await readFile(file, "utf8"));
    } catch (e) {
      violations.push(`${cfg.specsDir}/${f}/gate.json: 非法 JSON（${e.message}）`);
      continue;
    }
    if (gate.feature !== f) violations.push(`${cfg.specsDir}/${f}/gate.json: feature=${gate.feature} 与目录不一致`);
    violations.push(...(await assertGateShape(gate)).map((e) => `${cfg.specsDir}/${f}/gate.json: Schema ${e}`));
    violations.push(...replayHistory(gate).map((e) => `${cfg.specsDir}/${f}/gate.json: ${e}`));
  }
  return { ok: violations.length === 0, summary: `${n} 份 gate`, violations };
});

await step("imports", async () => scanImports(root, cfg));
await step("tiers", async () => {
  const r = await checkTiers(root, cfg);
  return { ...r, summary: `Tier1=${r.tiers[1]} Tier2=${r.tiers[2]} Tier3=${r.tiers[3]}` };
});

await step("platforms", async () => {
  const violations = [];
  const enabled = Array.isArray(cfg.enabledPlatforms) && cfg.enabledPlatforms.length ? cfg.enabledPlatforms : ["web"];
  const unknown = enabled.filter((p) => !PLATFORMS.includes(p));
  if (unknown.length) violations.push(`ui-flow.config.json#enabledPlatforms 含未知平台：${unknown.join(", ")}`);
  const tasks = Array.isArray(cfg.platformTasks) ? cfg.platformTasks : [];
  for (const tk of tasks) {
    if (!tk || !PLATFORMS.includes(tk.platform)) violations.push(`platformTasks 含未知平台：${JSON.stringify(tk)}`);
    else if (!["pending", "active"].includes(tk.status)) violations.push(`platformTasks(${tk.platform}) status 非法：${tk.status}`);
    else if (tk.status === "pending" && enabled.includes(tk.platform)) violations.push(`platformTasks(${tk.platform}) 为 pending 但已在 enabledPlatforms（应 platforms start 或取消任务）`);
    else if (tk.status === "active" && !enabled.includes(tk.platform)) violations.push(`platformTasks(${tk.platform}) 为 active 但不在 enabledPlatforms`);
  }
  for (const f of await listSpecDirs()) {
    const gateFile = path.join(root, cfg.specsDir, f, "gate.json");
    if (!isFile(gateFile)) continue;
    try {
      const gate = JSON.parse(await readFile(gateFile, "utf8"));
      for (const p of gate.platforms ?? []) {
        if (!enabled.includes(p)) {
          const pending = tasks.some((tk) => tk?.platform === p && tk.status === "pending");
          violations.push(`${cfg.specsDir}/${f}/gate.json: 平台 ${p} 未在 enabledPlatforms 中启用（${pending ? `已在待办任务，用户确认后执行 ui-flow platforms start ${p}` : `先 ui-flow platforms add ${p} 再由用户 start`}）`);
        }
      }
    } catch {}
  }
  return { ok: violations.length === 0, summary: `启用：${enabled.join(", ")}`, violations };
});

await step("tokens", async () => {
  if (!isFile(path.join(root, "design/tokens.json"))) return { ok: true, skipped: true, summary: "无 design/tokens.json，跳过", violations: [] };
  const r = await checkTokens(root);
  return { ok: r.ok, summary: `${r.count} 个生成物`, violations: r.problems };
});

await step("init", async () => {
  if (isToolkitRepo(root)) return { ok: true, summary: "工具包仓库（方式 B：只开发工作流）", violations: [] };
  if (!isInitialized(root)) return { ok: false, summary: "未初始化", violations: [INIT_HINT] };
  return { ok: true, summary: "已初始化（ui-flow.config.json）", violations: [] };
});

await step("scope", async () => checkToolkitScope(root));

await step("outputs", async () => {
  const violations = [];
  let n = 0;
  for (const f of await listSpecDirs()) {
    const dir = path.join(root, cfg.specsDir, f);
    const ddFile = path.join(dir, "design-direction.md");
    const arFile = path.join(dir, "audit-report.json");
    const gateFile = path.join(dir, "gate.json");
    let state = null;
    if (isFile(gateFile)) {
      try {
        state = JSON.parse(await readFile(gateFile, "utf8")).state;
      } catch {}
    }
    if (isFile(ddFile)) {
      n++;
      const r = await checkDesignDirectionFile(root, f, cfg);
      violations.push(...r.errors.map((e) => `${cfg.specsDir}/${f}/design-direction.md: ${e}`));
    } else if (state && state !== "draft") {
      violations.push(`${cfg.specsDir}/${f}/design-direction.md: state=${state} 但缺少 design-direction.md`);
    }
    if (isFile(arFile)) {
      n++;
      const r = await checkAuditReportFile(root, f, cfg);
      if (!r.ok) violations.push(...r.errors.map((e) => `${cfg.specsDir}/${f}/audit-report.json: ${e}`));
      else if ((r.stats.blockers ?? 0) > 0 && state === "ui_approved") {
        const waiver = JSON.parse(await readFile(gateFile, "utf8")).approvals?.at(-1)?.audit_waiver;
        if (!waiver) violations.push(`${cfg.specsDir}/${f}/audit-report.json: 有 ${r.stats.blockers} 个 blocker 且 state=ui_approved，但审批记录没有 audit_waiver`);
      }
    } else if (state === "ui_approved" || state === "api_integrated") {
      violations.push(`${cfg.specsDir}/${f}/audit-report.json: state=${state} 但缺少 audit-report.json`);
    }
  }
  return { ok: violations.length === 0, summary: `${n} 份输出`, violations };
});

// ADR 校验（M11）：工具包仓库或已启用 docs/adr 的仓库生效；受保护路径变更需带 ADR 或 adr-not-needed 标签
await step("adr", async () => {
  const enabled = isToolkitRepo(root) || isFile(path.join(root, ADR_DIR, "README.md"));
  if (!enabled) return { ok: true, skipped: true, summary: "未启用 docs/adr，跳过", violations: [] };
  const dirRes = await validateAdrDir(root, { adrDir: ADR_DIR, cfg });
  const violations = [...dirRes.errors];
  for (const f of await listSpecDirs()) {
    const gf = path.join(root, cfg.specsDir, f, "gate.json");
    if (!isFile(gf)) continue;
    let g;
    try { g = JSON.parse(await readFile(gf, "utf8")); } catch { continue; }
    if (!g.state || g.state === "draft") continue;
    const stage = g.state === "ui_ready" ? "ready" : "approve";
    const fa = await checkFeatureAdrGate(root, f, { stage });
    violations.push(...fa.errors.map((e) => `${cfg.specsDir}/${f}/gate.json: ${e}`));
  }
  let coverageNote = "";
  if (changedFiles) {
    const cov = checkAdrCoverage(changedFiles, { labels, adrDir: ADR_DIR });
    violations.push(...cov.violations);
    if (cov.protectedHits.length) coverageNote = cov.waived ? `，受保护 ${cov.protectedHits.length} 处（adr-not-needed 放行）` : cov.adrChanged?.length ? `，受保护 ${cov.protectedHits.length} 处已被 ADR 覆盖` : "";
  }
  return { ok: violations.length === 0, summary: `${dirRes.adrs.length} 篇 ADR${coverageNote}`, violations };
});

await step("boundaries", async () => {
  if (!changedFiles) return { ok: true, skipped: true, summary: "未提供 --base/--changed，跳过", violations: [] };
  const r = await checkBoundaries(root, cfg, changedFiles, {
    labels,
    allowTokens: !!args.allowTokens,
    allowUiInfra: !!args.allowUiInfra,
  });
  return { ...r, summary: `${changedFiles.length} 个变更文件` };
});

let failed = 0;
for (const r of results) {
  const mark = r.skipped ? "-" : r.ok ? "✓" : "✗";
  if (!r.ok && !r.skipped) failed++;
  console.log(`${mark} ${r.name.padEnd(12)} ${r.summary ?? ""}`);
  for (const v of r.violations ?? []) console.log(`    ${v}`);
}
if (failed) {
  console.error(`\n${failed} 项检查未通过`);
  process.exit(1);
}
console.log("\n全部检查通过");
