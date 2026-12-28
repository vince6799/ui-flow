#!/usr/bin/env node
// 四态预览截图工具（v2.0 多平台）：按平台适配器生成/校验 variants 的四态截图。
//   node scripts/capture-previews.mjs --feature <f> [--platform <p>] [--print | --check]
//
//   --print（默认）：输出各平台各变体的四态截图计划（适配器来自 ui-flow.config.json#platforms.<p>.previewAdapter）
//   --check         : 校验已登记的四态截图文件是否存在且非空（配合 gate.mjs ready）
//
// 平台适配器（D4=A：本地生成并提交 PNG）：
//   web            → Playwright（http://127.0.0.1:5173/?state=<state>）
//   tauri-driver   → Tauri WebView（D1=B）
//   detox/android  → Detox + adb 模拟器
//   detox/ios      → Detox + xcrun simctl
// 真实执行由各平台工具链完成（见 docs/ui-flow/platforms/*.md）；本脚本只做计划输出与产物校验。

import path from "node:path";
import { readFile, stat } from "node:fs/promises";
import { parseArgs, fail, ok } from "./lib/cli.mjs";
import { loadConfig } from "./lib/config.mjs";
import { isFile, resolveRoot } from "./lib/paths.mjs";

const STATES = ["empty", "loading", "error", "success"];

export function previewAdapterOf(cfg, platform) {
  return cfg.platforms?.[platform]?.previewAdapter ?? (platform === "web" ? "playwright" : "generic");
}

/** 生成某个平台变体四态的截图计划（可打印命令 / 说明）。 */
export function previewPlan(root, cfg, { feature, platform, variant, state }) {
  const adapter = previewAdapterOf(cfg, platform);
  const gateFile = path.join(root, "specs", feature, "gate.json");
  const outFile = (variant?.four_states ?? {})[state] ?? `specs/${feature}/previews/${platform}/${variant?.id ?? "V1"}-${state}.png`;
  const variantPath = variant?.path ?? `features/${feature}/ui/${platform}/V1`;
  const url = `http://127.0.0.1:5173/?state=${state}`;
  let command;
  switch (adapter) {
    case "playwright":
      command = `npx playwright screenshot --viewport-size=1440,900 "${url}" ${outFile}`;
      break;
    case "tauri-driver":
      command = `tauri-driver  # 启动 Tauri (${variantPath})，加载 ${url} 后截图 → ${outFile}`;
      break;
    case "detox/android":
      command = `npx detox test -c android --grep "@four-states" --env state=${state}  # adb exec-out screencap → ${outFile}`;
      break;
    case "detox/ios":
      command = `npx detox test -c ios --grep "@four-states" --env state=${state}  # xcrun simctl io booted screenshot ${outFile}`;
      break;
    default:
      command = `# ${adapter} 适配器：在 ${platform} 上加载 ${variantPath} 的 ${state} 态并保存 ${outFile}`;
  }
  return { feature, platform, variant: variant?.id ?? "V1", state, adapter, outFile, variantPath, command };
}

/** 校验 feature（可限定平台）四态截图文件存在且非空。 */
export async function checkPreviews(root, cfg, { feature, platform = null }) {
  const gate = JSON.parse(await readFile(path.join(root, "specs", feature, "gate.json"), "utf8"));
  const variants = (gate.variants ?? []).filter((v) => (platform ? v.platform === platform : (gate.platforms ?? []).includes(v.platform)));
  const missing = [];
  let checked = 0;
  for (const v of variants) {
    for (const s of STATES) {
      const rel = v.four_states?.[s];
      checked++;
      if (!rel) {
        missing.push(`${v.id}@${v.platform}: ${s} 未登记路径`);
        continue;
      }
      const abs = path.join(root, rel);
      const st = await stat(abs).catch(() => null);
      if (!st?.isFile() || st.size === 0) missing.push(`${v.id}@${v.platform}: ${rel} 不存在或为空`);
    }
  }
  return { ok: missing.length === 0, checked, missing, variants };
}

export function buildPlan(root, cfg, { feature, platform = null }) {
  const gate = JSON.parse(requireSync(path.join(root, "specs", feature, "gate.json")));
  const platforms = platform ? [platform] : gate.platforms ?? [];
  const plan = [];
  for (const p of platforms) {
    for (const v of (gate.variants ?? []).filter((x) => x.platform === p)) {
      for (const s of STATES) plan.push(previewPlan(root, cfg, { feature, platform: p, variant: v, state: s }));
    }
  }
  return plan;
}

function requireSync(file) {
  // 同步读取 gate.json（供 CLI 同步打印计划；仅读取已存在的文件）
  const fs = requireFs();
  return fs.readFileSync(file, "utf8");
}
function requireFs() {
  return globalThis.__uiflowFs ?? (globalThis.__uiflowFs = require("node:fs"));
}
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log("ui-flow capture-previews --feature <f> [--platform <p>] [--print | --check]");
    process.exit(0);
  }
  if (!args.feature) fail("需要 --feature <f>");
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  const gateFile = path.join(root, "specs", args.feature, "gate.json");
  if (!isFile(gateFile)) fail(`未找到 specs/${args.feature}/gate.json`);

  if (args.check) {
    const r = await checkPreviews(root, cfg, { feature: args.feature, platform: args.platform ?? null });
    if (r.ok) ok(`${args.feature}${args.platform ? "@" + args.platform : ""}：${r.checked} 张四态截图齐全（${r.variants.length} 个变体）`);
    else {
      console.error(`✗ 缺少/空文件 ${r.missing.length} 项：`);
      for (const m of r.missing) console.error(`    ${m}`);
      fail("按 --print 的平台命令（或 docs/ui-flow/platforms/*.md）生成四态截图后重试");
    }
  } else {
    const gate = JSON.parse(await readFile(gateFile, "utf8"));
    const platforms = args.platform ? [args.platform] : gate.platforms ?? [];
    for (const p of platforms) {
      if (cfg.platforms?.[p] === undefined && p !== "web") fail(`未知平台：${p}`);
      const variants = (gate.variants ?? []).filter((v) => v.platform === p);
      if (!variants.length) console.log(`[${p}] 尚无变体`);
      for (const v of variants) {
        for (const s of STATES) {
          const item = previewPlan(root, cfg, { feature: args.feature, platform: p, variant: v, state: s });
          console.log(`[${item.platform}] ${item.variant} ${item.state} (adapter=${item.adapter})`);
          console.log(`  ${item.command}`);
        }
      }
    }
  }
}
