#!/usr/bin/env node
// 管理「本仓库启用的平台」（ui-flow.config.json#enabledPlatforms）。
//   node scripts/platforms.mjs list | add <p1,p2> | remove <p1,p2> [--root <repo>]
//   ui-flow platforms add macos,android
// init 时可指定 --platforms web,macos；未指定默认 ["web"]，之后用本命令补充。

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fail, ok, parseArgs, usage } from "./lib/cli.mjs";
import { INIT_HINT, isInitialized, loadConfig } from "./lib/config.mjs";
import { PLATFORMS, defaultPlatformConfig, normalizePlatforms } from "./lib/platforms.mjs";
import { resolveRoot } from "./lib/paths.mjs";

const CONFIG_FILE = "ui-flow.config.json";

export async function readRawConfig(root) {
  const file = path.join(root, CONFIG_FILE);
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return {};
  }
}

export async function getEnabledPlatforms(root) {
  const cfg = await loadConfig(root);
  const list = Array.isArray(cfg.enabledPlatforms) ? cfg.enabledPlatforms : ["web"];
  return list.filter((p) => PLATFORMS.includes(p));
}

async function writeRawConfig(root, data) {
  await writeFile(path.join(root, CONFIG_FILE), JSON.stringify(data, null, 2) + "\n");
}

function ensurePlatformEntries(raw, platforms) {
  raw.platforms ??= {};
  const defaults = defaultPlatformConfig();
  for (const p of platforms) if (!raw.platforms[p]) raw.platforms[p] = defaults[p];
}

export async function addPlatforms(root, value) {
  if (!isInitialized(root)) throw new Error(INIT_HINT);
  const np = normalizePlatforms(value);
  if (!np.ok) throw new Error(np.error);
  const raw = await readRawConfig(root);
  const current = Array.isArray(raw.enabledPlatforms) ? raw.enabledPlatforms : (raw.enabledPlatforms = ["web"]);
  const added = np.platforms.filter((p) => !current.includes(p));
  const next = PLATFORMS.filter((p) => current.includes(p) || np.platforms.includes(p));
  raw.enabledPlatforms = next;
  ensurePlatformEntries(raw, next);
  await writeRawConfig(root, raw);
  return { added, enabled: next };
}

export async function removePlatforms(root, value) {
  if (!isInitialized(root)) throw new Error(INIT_HINT);
  const np = normalizePlatforms(value);
  if (!np.ok) throw new Error(np.error);
  const raw = await readRawConfig(root);
  const current = Array.isArray(raw.enabledPlatforms) ? raw.enabledPlatforms : ["web"];
  const next = current.filter((p) => !np.platforms.includes(p));
  if (next.length === 0) throw new Error("至少保留一个启用平台（不能把 enabledPlatforms 清空）");
  raw.enabledPlatforms = next;
  await writeRawConfig(root, raw);
  return { removed: current.filter((p) => !next.includes(p)), enabled: next };
}

const USAGE = `ui-flow platforms —— 管理本仓库启用的 UI 平台
  list                         列出已启用 / 可用的平台
  add <p1,p2,...>              追加启用平台（web|macos|windows|linux|android|ios）
  remove <p1,p2,...>           移除启用平台（至少保留一个）
  [--root <repo>]`;

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const [cmd, value] = args._;
  const root = resolveRoot(args.root);
  if (args.h || args.help || !cmd) usage(USAGE, args.help ? 0 : 2);
  if (!isInitialized(root)) fail(INIT_HINT);
  try {
    if (cmd === "list") {
      const enabled = await getEnabledPlatforms(root);
      console.log(`已启用平台：${enabled.join(", ")}`);
      console.log(`未启用平台：${PLATFORMS.filter((p) => !enabled.includes(p)).join(", ") || "（无）"}`);
      console.log(`可用平台：${PLATFORMS.join(", ")}`);
    } else if (cmd === "add") {
      if (!value) usage(USAGE, 2);
      const r = await addPlatforms(root, value);
      ok(`已启用平台：${r.enabled.join(", ")}` + (r.added.length ? `（新增：${r.added.join(", ")}）` : "（无变化）"));
      console.log(`下一步：为新增平台建功能时 brief.md 写 platforms: [<platform>]；需要时用 node scripts/migrate-v2.mjs 迁移旧资产`);
    } else if (cmd === "remove") {
      if (!value) usage(USAGE, 2);
      const r = await removePlatforms(root, value);
      ok(`已启用平台：${r.enabled.join(", ")}（移除：${r.removed.join(", ")}）`);
    } else {
      usage(USAGE, 2);
    }
  } catch (e) {
    fail(e.message);
  }
}
