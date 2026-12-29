#!/usr/bin/env node
// 平台验证脚本（v2.5）：静态校验 + tsc --noEmit + 工具链环境矩阵 + 可选平台验证命令
//   node scripts/verify-platforms.mjs [--root <repo>] [--run-build] [--require-build] [--json]
//
// 默认（无 --run-build）：静态检查（tiers / imports / tokens / 包结构）+ 若本机有 tsc 则跑三个 UI 包的 `tsc --noEmit`，
//                        并输出外部工具链矩阵（tsc / cargo / rustc / tauri / gradle / adb / xcrun / xcodebuild）。
// --run-build：额外执行 ui-flow.config.json#platforms.<p>.verifyCommand（如配置），用于真实构建/原生验证；
//              未配置或工具链缺失 → 记为 skipped；--require-build 时 skipped 也失败。

import path from "node:path";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { parseArgs, fail, ok } from "./lib/cli.mjs";
import { loadConfig } from "./lib/config.mjs";
import { isFile, resolveRoot } from "./lib/paths.mjs";
import { PLATFORMS } from "./lib/platforms.mjs";
import { checkTiers } from "./check-tiers.mjs";
import { scanImports } from "./scan-imports.mjs";
import { checkTokens } from "./gen-tokens.mjs";

export const UI_PACKAGES = Object.freeze(["packages/ui", "packages/ui-desktop", "packages/ui-mobile"]);
export const TOOL_PROBES = Object.freeze([
  ["tsc", "--version"],
  ["cargo", "--version"],
  ["rustc", "--version"],
  ["tauri", "--version"],
  ["gradle", "--version"],
  ["adb", "version"],
  ["xcrun", "version"],
  ["xcodebuild", "-version"],
]);

function spawnProbe(bin, args) {
  const r = spawnSync(bin, args, { encoding: "utf8", timeout: 8000 });
  if (r.error?.code === "ENOENT") return { found: false };
  if (r.error) return { found: false, error: r.error.message };
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().split("\n")[0] ?? "";
  return { found: true, version: out.slice(0, 120), status: r.status };
}

export function probeTools(env = process.env) {
  const result = {};
  for (const [bin, ...args] of TOOL_PROBES) result[bin] = spawnProbe(bin, args.concat(), env);
  return result;
}

function findTsc({ tscBin = null } = {}) {
  const cand = tscBin || process.env.UI_FLOW_TSC || "tsc";
  const r = spawnSync(cand, ["--version"], { encoding: "utf8", env: process.env });
  if (r.error?.code === "ENOENT") return null;
  return cand;
}

function runTsc(tscPath, pkgDir, root) {
  const tsconfig = path.join(root, pkgDir, "tsconfig.json");
  if (!isFile(tsconfig)) return { pkg: pkgDir, status: "failed", detail: `缺少 ${pkgDir}/tsconfig.json` };
  const r = spawnSync(tscPath, ["-p", tsconfig, "--noEmit"], { encoding: "utf8", cwd: root, timeout: 120000 });
  if (r.error) return { pkg: pkgDir, status: "failed", detail: r.error.message };
  if (r.status !== 0) {
    const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().split("\n").slice(0, 12).join("\n");
    return { pkg: pkgDir, status: "failed", detail: out || `tsc exit ${r.status}` };
  }
  return { pkg: pkgDir, status: "passed" };
}

function expandCommand(cmd, vars) {
  return cmd.map((part) => String(part).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`));
}

/**
 * @returns {Promise<{ok:boolean, staticChecks:object, tsc:object, tools:object, builds:object[]}>}
 */
export async function verifyPlatforms(root, cfg, { runBuild = false, requireBuild = false, tscBin = null, tools = null } = {}) {
  // 1) 静态检查
  const tiers = await checkTiers(root, cfg);
  const imports = await scanImports(root, cfg);
  const tokens = isFile(path.join(root, "design/tokens.json")) ? await checkTokens(root) : { ok: true, skipped: true };
  const pkgStructure = [];
  for (const pkg of UI_PACKAGES) {
    const missing = ["package.json", "tsconfig.json", "tiers.json", "src/index.ts"].filter((f) => !isFile(path.join(root, pkg, f)));
    pkgStructure.push({ pkg, ok: missing.length === 0, missing });
  }
  const staticChecks = {
    tiers: { ok: tiers.ok, violations: tiers.violations },
    imports: { ok: imports.ok, violations: imports.violations },
    tokens: { ok: tokens.ok, problems: tokens.problems ?? [] },
    packages: pkgStructure,
    ok: tiers.ok && imports.ok && tokens.ok && pkgStructure.every((p) => p.ok),
  };

  // 2) 工具链探测 + tsc --noEmit（若可用）
  const toolState = tools ?? probeTools();
  const tscPath = findTsc({ tscBin });
  let tscResult;
  if (!tscPath) tscResult = { status: "skipped", reason: "未找到 tsc（安装 typescript 或设置 UI_FLOW_TSC）", packages: [] };
  else {
    const packages = UI_PACKAGES.map((pkg) => runTsc(tscPath, pkg, root));
    tscResult = { status: packages.every((p) => p.status === "passed") ? "passed" : "failed", packages };
  }

  // 3) 可选平台验证命令（--run-build）
  const builds = [];
  for (const p of PLATFORMS) {
    const pc = cfg.platforms?.[p];
    if (!pc) continue;
    if (!runBuild) {
      builds.push({ platform: p, status: "skipped", reason: "未传 --run-build" });
      continue;
    }
    const cmd = Array.isArray(pc.verifyCommand) && pc.verifyCommand.length ? pc.verifyCommand : null;
    if (!cmd) {
      builds.push({ platform: p, status: "skipped", reason: "未配置 platforms.<p>.verifyCommand（需外部工程环境）" });
      continue;
    }
    const argv = expandCommand(cmd, { root, platform: p, stack: pc.stack ?? "" });
    const r = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", cwd: root, timeout: 120000 });
    if (r.error?.code === "ENOENT") {
      builds.push({ platform: p, status: "skipped", reason: `命令不存在：${argv[0]}` });
    } else if (r.status !== 0) {
      builds.push({ platform: p, status: "failed", reason: `${(r.stderr || r.stdout || "").trim().slice(0, 200) || "exit " + r.status}` });
    } else {
      builds.push({ platform: p, status: "passed", command: argv.join(" ") });
    }
  }

  const tscOk = tscResult.status !== "failed";
  const buildsOk = builds.every((b) => b.status !== "failed") && (!requireBuild || builds.every((b) => b.status !== "skipped"));
  return { ok: staticChecks.ok && tscOk && buildsOk, staticChecks, tsc: tscResult, tools: toolState, builds };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log("ui-flow verify-platforms [--root <repo>] [--run-build] [--require-build] [--json]");
    process.exit(0);
  }
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  const r = await verifyPlatforms(root, cfg, { runBuild: !!args["run-build"], requireBuild: !!args["require-build"] });
  if (args.json) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    const mark = (s) => (s === "passed" ? "✓" : s === "skipped" ? "-" : "✗");
    console.log(`${r.staticChecks.ok ? "✓" : "✗"} static        tiers/imports/tokens/packages`);
    for (const v of r.staticChecks.tiers.violations ?? []) console.log(`    tiers: ${v}`);
    for (const v of r.staticChecks.imports.violations ?? []) console.log(`    imports: ${v}`);
    for (const p of r.staticChecks.packages.filter((x) => !x.ok)) console.log(`    ${p.pkg}: 缺少 ${p.missing.join(", ")}`);
    if (r.tsc.status === "skipped") console.log(`- tsc           skipped：${r.tsc.reason}`);
    else {
      console.log(`${mark(r.tsc.status)} tsc           ${r.tsc.packages.map((p) => `${p.pkg}=${p.status}`).join(" ")}`);
      for (const p of r.tsc.packages.filter((x) => x.status === "failed")) console.log(`    ${p.pkg}:\n${String(p.detail).split("\n").map((l) => "      " + l).join("\n")}`);
    }
    console.log("工具链环境：");
    for (const [k, v] of Object.entries(r.tools)) console.log(`  ${v.found ? "✓" : "—"} ${k}${v.version ? ` ${v.version}` : ""}`);
    if (args["run-build"]) {
      for (const b of r.builds) console.log(`${mark(b.status)} build:${b.platform} ${b.status}${b.reason ? `（${b.reason}）` : ""}`);
    }
    if (r.ok) ok("平台验证通过（skipped 项表示该环境未提供相应工具链）");
    else fail("平台验证未通过：修复 ✗ 项（静态 / tsc / 构建命令），或用 --require-build 明确要求全部平台构建");
  }
  if (!r.ok) process.exit(1);
}
