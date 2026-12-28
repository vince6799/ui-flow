#!/usr/bin/env node
// 管理「本仓库启用的 UI 平台」与「待确认的平台任务」。
//   node scripts/platforms.mjs list
//   node scripts/platforms.mjs add <p1,p2,...>      加入待办任务（pending，不启用；等用户确认）
//   node scripts/platforms.mjs start <p1,p2,...>    用户确认开始：任务 pending → active，平台进入 enabledPlatforms
//   node scripts/platforms.mjs remove <p1,p2,...>   移除启用平台（至少保留一个）；若为待办任务则取消该任务
//   [--root <repo>]
//
// 状态存储：ui-flow.config.json
//   enabledPlatforms: ["web", ...]                      已启用（可用于 brief/gate）
//   platformTasks: [{ platform, status: "pending"|"active", addedAt, startedAt? }]
//
// init 时 --platforms 直接作为已启用平台；后期新增用 add 进任务，用户确认后 start。

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fail, ok, parseArgs, usage } from "./lib/cli.mjs";
import { INIT_HINT, isInitialized, loadConfig } from "./lib/config.mjs";
import { PLATFORMS, defaultPlatformConfig, normalizePlatforms } from "./lib/platforms.mjs";
import { nowIso, resolveRoot } from "./lib/paths.mjs";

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

export function getPlatformTasks(raw) {
  return Array.isArray(raw.platformTasks) ? raw.platformTasks : [];
}

export function getPendingPlatforms(raw) {
  return getPlatformTasks(raw).filter((t) => t.status === "pending").map((t) => t.platform);
}

async function writeRawConfig(root, data) {
  await writeFile(path.join(root, CONFIG_FILE), JSON.stringify(data, null, 2) + "\n");
}

function ensurePlatformEntries(raw, platforms) {
  raw.platforms ??= {};
  const defaults = defaultPlatformConfig();
  for (const p of platforms) if (!raw.platforms[p]) raw.platforms[p] = defaults[p];
}

function ensureEnabled(raw) {
  if (!Array.isArray(raw.enabledPlatforms) || raw.enabledPlatforms.length === 0) raw.enabledPlatforms = ["web"];
  return raw.enabledPlatforms;
}

/** 后期新增平台 → 只加入待办任务（pending），不启用；等用户确认后 start。 */
export async function addPlatforms(root, value) {
  if (!isInitialized(root)) throw new Error(INIT_HINT);
  const np = normalizePlatforms(value);
  if (!np.ok) throw new Error(np.error);
  const raw = await readRawConfig(root);
  const enabled = ensureEnabled(raw);
  const tasks = (raw.platformTasks ??= []);
  const added = [];
  const skipped = [];
  for (const p of np.platforms) {
    if (enabled.includes(p)) {
      skipped.push(`${p}（已启用）`);
      continue;
    }
    if (tasks.some((t) => t.platform === p && t.status === "pending")) {
      skipped.push(`${p}（已在待办）`);
      continue;
    }
    tasks.push({ platform: p, status: "pending", addedAt: nowIso(), note: "待用户确认后执行 ui-flow platforms start " + p });
    added.push(p);
  }
  const touched = [...new Set([...enabled, ...added])];
  ensurePlatformEntries(raw, touched);
  await writeRawConfig(root, raw);
  return { added, skipped, enabled: [...enabled], pending: getPendingPlatforms(raw), tasks };
}

/** 用户确认开始：把 pending 任务置为 active，平台进入 enabledPlatforms。 */
export async function startPlatforms(root, value) {
  if (!isInitialized(root)) throw new Error(INIT_HINT);
  const np = normalizePlatforms(value);
  if (!np.ok) throw new Error(np.error);
  const raw = await readRawConfig(root);
  const enabled = ensureEnabled(raw);
  const tasks = (raw.platformTasks ??= []);
  const started = [];
  const skipped = [];
  for (const p of np.platforms) {
    if (enabled.includes(p)) {
      skipped.push(`${p}（已启用）`);
      continue;
    }
    const task = tasks.find((t) => t.platform === p && t.status === "pending");
    if (!task) throw new Error(`平台 ${p} 不在待办任务中（先执行 ui-flow platforms add ${p} 加入待办，再由用户 start）`);
    task.status = "active";
    task.startedAt = nowIso();
    delete task.note;
    started.push(p);
  }
  const nextEnabled = PLATFORMS.filter((p) => enabled.includes(p) || started.includes(p));
  raw.enabledPlatforms = nextEnabled;
  ensurePlatformEntries(raw, nextEnabled);
  await writeRawConfig(root, raw);
  return { started, skipped, enabled: nextEnabled, pending: getPendingPlatforms(raw), tasks };
}

/** 移除启用平台（至少保留一个）；待办中的平台则取消该任务。 */
export async function removePlatforms(root, value) {
  if (!isInitialized(root)) throw new Error(INIT_HINT);
  const np = normalizePlatforms(value);
  if (!np.ok) throw new Error(np.error);
  const raw = await readRawConfig(root);
  const enabled = ensureEnabled(raw);
  let tasks = raw.platformTasks ?? [];
  const removedPending = [];
  const removedEnabled = [];
  for (const p of np.platforms) {
    if (tasks.some((t) => t.platform === p && t.status === "pending")) {
      tasks = tasks.filter((t) => !(t.platform === p && t.status === "pending"));
      removedPending.push(p);
    }
    if (enabled.includes(p)) removedEnabled.push(p);
  }
  const next = enabled.filter((p) => !removedEnabled.includes(p));
  if (next.length === 0) throw new Error("至少保留一个启用平台（不能把 enabledPlatforms 清空）");
  raw.enabledPlatforms = next;
  raw.platformTasks = tasks;
  await writeRawConfig(root, raw);
  return { removedEnabled, removedPending, enabled: next, pending: getPendingPlatforms(raw), tasks };
}

export async function listPlatforms(root) {
  const raw = await readRawConfig(root);
  return {
    enabled: await getEnabledPlatforms(root),
    pending: getPendingPlatforms(raw),
    tasks: getPlatformTasks(raw),
    available: [...PLATFORMS],
  };
}

const USAGE = `ui-flow platforms —— 管理本仓库启用的 UI 平台与待确认任务
  list                         已启用 / 待确认任务 / 可用平台
  add <p1,p2,...>              后期新增平台 → 加入待办任务（pending，不立即启用）
  start <p1,p2,...>            用户确认开始：pending 任务 → active，平台启用
  remove <p1,p2,...>           移除启用平台（至少保留一个）或取消待办任务
  [--root <repo>]`;

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const [cmd, value] = args._;
  const root = resolveRoot(args.root);
  if (args.h || args.help) usage(USAGE, 0);
  if (!cmd) usage(USAGE, 2);
  if (!isInitialized(root)) fail(INIT_HINT);
  try {
    if (cmd === "list") {
      const s = await listPlatforms(root);
      console.log(`已启用平台：${s.enabled.join(", ")}`);
      if (s.tasks.length) {
        console.log("平台任务：");
        for (const t of s.tasks) console.log(`  - ${t.platform} [${t.status}] 加入于 ${t.addedAt}${t.startedAt ? `，开始于 ${t.startedAt}` : ""}`);
      } else {
        console.log("平台任务：（无）");
      }
      console.log(`待确认平台：${s.pending.join(", ") || "（无）"}`);
      console.log(`可用平台：${PLATFORMS.join(", ")}`);
    } else if (cmd === "add") {
      if (!value) usage(USAGE, 2);
      const r = await addPlatforms(root, value);
      if (r.added.length) {
        ok(`已加入待办任务：${r.added.join(", ")}（status=pending，未启用）`);
        console.log(`用户确认开始后执行：ui-flow platforms start ${r.added.join(",")}`);
      } else {
        ok(`无新增（跳过：${r.skipped.join(", ")}）`);
      }
      console.log(`已启用平台：${r.enabled.join(", ")}`);
      console.log(`待确认平台：${r.pending.join(", ") || "（无）"}`);
    } else if (cmd === "start") {
      if (!value) usage(USAGE, 2);
      const r = await startPlatforms(root, value);
      ok(`已开始并启用：${r.started.join(", ") || "（无新增）"}`);
      console.log(`已启用平台：${r.enabled.join(", ")}`);
      console.log(`待确认平台：${r.pending.join(", ") || "（无）"}`);
      console.log(`下一步：为新增平台建功能时 brief.md 写 platforms: [<platform>]`);
    } else if (cmd === "remove") {
      if (!value) usage(USAGE, 2);
      const r = await removePlatforms(root, value);
      ok(`已启用平台：${r.enabled.join(", ")}` + (r.removedEnabled.length ? `（移除启用：${r.removedEnabled.join(", ")}）` : "") + (r.removedPending.length ? `（取消待办：${r.removedPending.join(", ")}）` : ""));
    } else {
      usage(USAGE, 2);
    }
  } catch (e) {
    fail(e.message);
  }
}
