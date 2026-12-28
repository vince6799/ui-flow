#!/usr/bin/env node
// 门禁命令行。用法：
//   node scripts/gate.mjs init      --feature <f>
//   node scripts/gate.mjs validate  --feature <f> | --all
//   node scripts/gate.mjs status    --feature <f>
//   node scripts/gate.mjs ready     --feature <f> --variants specs/<f>/variants.json
//   node scripts/gate.mjs approve   --feature <f> --by <人工姓名> --variant V<n> [--checklist <path>] [--comment <text>]   （人工）
//   node scripts/gate.mjs reject    --feature <f> --by <人工姓名> --reason "<原因>" [--variant V<n>] [--purge]            （人工）
//   node scripts/gate.mjs integrate --feature <f> --integration specs/<f>/api-integration.json
//   node scripts/gate.mjs reintegrate --feature <f> --by <人工姓名> --reason "<原因>" [--purge]                            （人工）
//   node scripts/gate.mjs assert-api-allowed --feature <f>

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { fail, ok, parseArgs, usage, warn } from "./lib/cli.mjs";
import { lintBrief, parseFrontmatter } from "./lib/brief.mjs";
import { checkAuditReportFile, checkDesignDirectionFile } from "./lib/contracts.mjs";
import { INIT_HINT, isInitialized, loadConfig } from "./lib/config.mjs";
import { isDir, isFile, nowIso, rel, resolveRoot, today } from "./lib/paths.mjs";
import { PLATFORMS } from "./lib/platforms.mjs";
import { GateError, assertGateShape, createGate, isApiAllowed, nowIso as isoNow, replayHistory, transition } from "./lib/state-machine.mjs";

const USAGE = `ui-flow gate —— 功能级门禁状态机

  init      --feature <f>                                  初始化 specs/<f>/gate.json（及 brief.md 模板）
  validate  --feature <f> | --all                          校验 Schema、不变量与 history 合法性
  status    --feature <f>                                  打印当前门禁状态
  ready     --feature <f> --variants <variants.json>       draft → ui_ready（校验四态截图与 brief）
  approve   --feature <f> --by <name> --variant V<n>       ui_ready → ui_approved（仅人工；需 audit-report 无 blocker 或 --waive-audit）
            [--waive-audit "<原因≥8字>"]                 人工豁免审计阻塞项（写入 approval.audit_waiver）
  reject    --feature <f> --by <name> --reason <text>      任意 → draft，重置 ui_approved（仅人工）
  integrate --feature <f> --integration <file>             ui_approved → api_integrated
  reintegrate --feature <f> --by <name> --reason <text>    api_integrated → ui_approved（仅人工）
  assert-api-allowed --feature <f>                         供 api-integrator / CI 调用：未审批则非零退出

通用参数：--root <repo>  指定仓库根目录
人工参数：approve/reject/reintegrate 需要 TTY 交互确认，或由人工设置 UI_FLOW_HUMAN_CONFIRM=yes`;

const args = parseArgs(process.argv.slice(2));
const [cmd] = args._;
if (!cmd) usage(USAGE);

const root = resolveRoot(args.root);
const cfg = await loadConfig(root);
// UI 开发 workflow 必须先在使用 UI 开发的仓库中初始化（ui-flow init）
if (!isInitialized(root)) fail(INIT_HINT);
const feature = args.feature;
const SLUG = /^[a-z0-9][a-z0-9-]*$/;

function specDir(f) {
  return path.join(root, cfg.specsDir, f);
}
function gatePath(f) {
  return path.join(specDir(f), "gate.json");
}
function requireFeature() {
  if (!feature || !SLUG.test(feature)) fail("--feature 必须是 kebab-case slug");
  return feature;
}
async function readGate(f) {
  const p = gatePath(f);
  if (!isFile(p)) fail(`未找到 ${rel(root, p)}，请先执行 init`);
  try {
    return JSON.parse(await readFile(p, "utf8"));
  } catch (e) {
    fail(`${rel(root, p)} 不是合法 JSON：${e.message}`);
  }
}
async function writeGate(f, gate) {
  await writeFile(gatePath(f), JSON.stringify(gate, null, 2) + "\n");
}
async function listFeatures() {
  const { readdir } = await import("node:fs/promises");
  try {
    const entries = await readdir(path.join(root, cfg.specsDir), { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith("_") && isFile(gatePath(e.name))).map((e) => e.name).sort();
  } catch {
    return [];
  }
}

function mustExist(relPath, what) {
  const abs = path.join(root, relPath);
  if (!isFile(abs)) fail(`${what} 文件不存在：${relPath}`);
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

function run(fn) {
  return fn().catch((e) => {
    if (e instanceof GateError) fail(`[${e.code}] ${e.message}`);
    fail(e.stack ?? String(e));
  });
}

async function purgeFiles(files) {
  let removed = 0;
  for (const f of files) {
    const abs = path.join(root, f);
    const r = rel(root, abs);
    if (!/^(features\/[a-z0-9-]+\/)?api\//.test(r)) {
      warn(`跳过非 api/ 路径：${r}`);
      continue;
    }
    if (isFile(abs)) {
      await rm(abs);
      removed++;
      ok(`已清理 ${r}`);
    }
  }
  return removed;
}

function validateGate(gate, f) {
  const errors = [];
  if (gate.feature !== f) errors.push(`feature=${gate.feature} 与目录 ${f} 不一致`);
  errors.push(...replayHistory(gate));
  return errors;
}

await run(async () => {
  switch (cmd) {
    case "init": {
      const f = requireFeature();
      if (isFile(gatePath(f)) && !args.force) fail(`${rel(root, gatePath(f))} 已存在（加 --force 覆盖）`);
      await mkdir(specDir(f), { recursive: true });
      await writeGate(f, createGate(f));
      ok(`已创建 ${rel(root, gatePath(f))}`);
      const briefFile = path.join(specDir(f), "brief.md");
      if (!isFile(briefFile)) {
        const tpl = await readFile(new URL("../specs/_templates/brief.md", import.meta.url), "utf8");
        await writeFile(briefFile, tpl.replaceAll("{{feature}}", f).replaceAll("{{today}}", today()));
        ok(`已创建 ${rel(root, briefFile)}（模板）`);
      }
      await mkdir(path.join(specDir(f), "previews"), { recursive: true });
      console.log("\n下一步：运行 brief-griller Skill 完善 brief.md");
      break;
    }
    case "validate": {
      const features = args.all ? await listFeatures() : [requireFeature()];
      if (args.all && features.length === 0) warn("specs/ 下没有 gate.json");
      let bad = 0;
      for (const f of features) {
        const gate = await readGate(f);
        const errors = [...(await assertGateShape(gate)).map((e) => `Schema: ${e}`), ...validateGate(gate, f)];
        if (errors.length) {
          bad++;
          console.error(`✗ ${rel(root, gatePath(f))}`);
          for (const e of errors) console.error(`    ${e}`);
        } else {
          ok(`${f}: state=${gate.state} ui_approved=${gate.ui_approved}`);
        }
      }
      if (bad) process.exit(1);
      break;
    }
    case "status": {
      const f = requireFeature();
      const gate = await readGate(f);
      const errors = validateGate(gate, f);
      console.log(
        [
          `feature:         ${gate.feature}`,
          `platforms:       ${(gate.platforms ?? []).join(", ")}`,
          `state:           ${gate.state}`,
          `ui_approved:     ${gate.ui_approved}`,
          `approved_variant:${gate.approved_variant ?? " (none)"}`,
          `variants:        ${gate.variants.map((v) => v.id).join(", ") || "(none)"}`,
          `approvals:       ${gate.approvals.length}   rejections: ${gate.rejections.length}`,
          `api unlocked:    ${isApiAllowed(gate) ? "yes" : "no"}`,
          ...errors.map((e) => `! ${e}`),
        ].join("\n"),
      );
      if (errors.length) process.exit(1);
      break;
    }
    case "ready": {
      const f = requireFeature();
      if (!args.variants) fail("需要 --variants <variants.json>");
      const gate = await readGate(f);
      const briefFile = path.join(specDir(f), "brief.md");
      if (!isFile(briefFile)) fail(`缺少 ${rel(root, briefFile)}`);
      const lint = await lintBrief(await readFile(briefFile, "utf8"), { feature: f });
      if (!lint.ok) fail(`brief.md 未通过 lint：\n  ${lint.errors.join("\n  ")}`);
      if (lint.stats.status !== "ready") fail(`brief.md status=${lint.stats.status}，必须为 ready 才能提交变体`);

      const variants = JSON.parse(await readFile(path.join(root, args.variants), "utf8"));
      if (!Array.isArray(variants)) fail("variants.json 必须是数组");
      for (const v of variants) {
        if (!isDir(path.join(root, v.path))) fail(`变体 ${v.id} 代码目录不存在：${v.path}`);
        for (const [state, p] of Object.entries(v.four_states ?? {})) mustExist(p, `变体 ${v.id} 的 ${state} 截图`);
        mustExist(v.checklist_ref, `变体 ${v.id} 的 checklist`);
      }
      const dd = await checkDesignDirectionFile(root, f, cfg);
      if (!dd.ok) fail(`design-direction.md 未通过契约（先运行 design-director）：\n  ${dd.errors.join("\n  ")}`);
      const briefPlatforms = parseFrontmatter(await readFile(briefFile, "utf8")).frontmatter?.platforms;
      if (Array.isArray(briefPlatforms)) {
        const enabled = Array.isArray(cfg.enabledPlatforms) && cfg.enabledPlatforms.length ? cfg.enabledPlatforms : ["web"];
        const missing = briefPlatforms.filter((p) => !enabled.includes(p));
        if (missing.length) {
          const pending = new Set((Array.isArray(cfg.platformTasks) ? cfg.platformTasks : []).filter((tk) => tk?.status === "pending").map((tk) => tk.platform));
          const startable = missing.filter((p) => pending.has(p));
          const toAdd = missing.filter((p) => !pending.has(p));
          const lines = [];
          if (toAdd.length) lines.push(`ui-flow platforms add ${toAdd.join(",")}   # 加入待办任务（不立即启用）`);
          if (startable.length || toAdd.length) lines.push(`ui-flow platforms start ${missing.join(",")}   # 用户确认开始后才启用`);
          fail(`以下平台尚未在本仓库启用：${missing.join(", ")}\n请由用户确认后执行：\n    ${lines.join("\n    ")}`);
        }
      }
      const { gate: next } = await transition(gate, "ready", { variants, platforms: briefPlatforms }, { agentNames: cfg.agentNames });
      await writeGate(f, next);
      ok(`${f}: draft → ui_ready（${variants.map((v) => v.id).join(", ")}）。请人工审阅后执行 approve 或 reject`);
      break;
    }
    case "approve": {
      const f = requireFeature();
      const gate = await readGate(f);
      const audit = await checkAuditReportFile(root, f, cfg);
      if (!audit.ok) fail(`audit-report 未通过契约（先运行 ui-audit-guidelines）：\n  ${audit.errors.join("\n  ")}`);
      const blockers = audit.stats.blockers ?? 0;
      let waive = null;
      if (blockers > 0) {
        const reason = typeof args["waive-audit"] === "string" ? args["waive-audit"] : "";
        if (!reason) {
          const blockerItems = (audit.report?.items ?? []).filter((i) => i.severity === "blocker");
          fail(
            `审计存在 ${blockers} 个阻塞项，不能直接批准（建议人工 reject 交回 brief-to-variants）：\n` +
              blockerItems.map((i) => `  - [${i.id}] ${i.category} ${i.testid}: ${i.finding}`).join("\n") +
              `\n如确需带阻塞项批准，由人工加 --waive-audit "<原因≥8字>"（写入审批记录）`,
          );
        }
        waive = { reason: String(reason).trim(), at: isoNow() };
      } else if (args["waive-audit"] && args["waive-audit"] !== true) {
        warn("audit 无阻塞项，--waive-audit 被忽略");
      }
      await confirmHuman(`approve ${f} variant ${args.variant} by ${args.by}${waive ? `（豁免 ${blockers} 个 blocker：${waive.reason}）` : ""}`);
      const { gate: next } = await transition(gate, "approve", { by: args.by, variant_id: args.variant, checklist_ref: args.checklist, comment: args.comment, audit_waiver: waive }, {
        actorType: "human",
        agentNames: cfg.agentNames,
        now: isoNow(),
      });
      await writeGate(f, next);
      ok(`${f}: ui_ready → ui_approved（variant=${args.variant}）${waive ? `，已记录审计豁免（${blockers} 个 blocker）` : "，审计 0 blocker"}。API 阶段已解锁，可运行 api-integrator`);
      break;
    }
    case "reject": {
      const f = requireFeature();
      const gate = await readGate(f);
      await confirmHuman(`reject ${f} by ${args.by}${args.purge ? "（并清理 api/ 产物）" : ""}`);
      const { gate: next, purge_files } = await transition(gate, "reject", { by: args.by, reason: args.reason, variant_id: args.variant }, {
        actorType: "human",
        agentNames: cfg.agentNames,
        now: isoNow(),
      });
      await writeGate(f, next);
      if (purge_files.length) {
        if (args.purge) {
          const n = await purgeFiles(purge_files);
          ok(`${f}: ${gate.state} → draft，已清理 ${n} 个 api/ 产物`);
        } else {
          warn(`${f}: ${gate.state} → draft；以下 api/ 产物需清理（加 --purge 自动删除）：\n    ${purge_files.join("\n    ")}`);
        }
      } else {
        ok(`${f}: ${gate.state} → draft，ui_approved 已重置为 false`);
      }
      console.log("下一步：运行 brief-to-variants 生成新变体（V<n> 递增）");
      break;
    }
    case "integrate": {
      const f = requireFeature();
      if (!args.integration) fail("需要 --integration <api-integration.json>");
      const gate = await readGate(f);
      if (!isApiAllowed(gate)) fail(`ui_approved !== true（state=${gate.state}），禁止接入 API`);
      const integration = JSON.parse(await readFile(path.join(root, args.integration), "utf8"));
      mustExist(integration.dto_map_path, "DTO 映射");
      if (!integration.view_locks || typeof integration.view_locks !== "object") fail("集成清单缺少 view_locks（平台 → 视图锁文件），v2.0 已取代 dom_lock_path");
      for (const [p, lock] of Object.entries(integration.view_locks)) {
        if (!PLATFORMS.includes(p)) fail(`view_locks 含未知平台：${p}`);
        mustExist(lock, `${p} 视图锁`);
      }
      for (const file of integration.files ?? []) mustExist(file, "集成产物");
      const { gate: next } = await transition(gate, "integrate", { integration }, { agentNames: cfg.agentNames, now: isoNow() });
      await writeGate(f, next);
      ok(`${f}: ui_approved → api_integrated（${integration.files.length} 个文件）`);
      break;
    }
    case "reintegrate": {
      const f = requireFeature();
      const gate = await readGate(f);
      await confirmHuman(`reintegrate ${f} by ${args.by}`);
      const { gate: next, purge_files } = await transition(gate, "reintegrate", { by: args.by, reason: args.reason }, {
        actorType: "human",
        agentNames: cfg.agentNames,
        now: isoNow(),
      });
      await writeGate(f, next);
      if (purge_files.length && args.purge) await purgeFiles(purge_files);
      ok(`${f}: ${gate.state} → ${next.state}，api_integration 已清空，审批保留`);
      break;
    }
    case "assert-api-allowed": {
      const f = requireFeature();
      const gate = await readGate(f);
      const errors = validateGate(gate, f);
      if (errors.length) fail(`gate.json 非法：${errors.join("; ")}`);
      if (!isApiAllowed(gate)) {
        fail(`门禁阻断：${f} 的 ui_approved !== true（state=${gate.state}）。请先由人工执行 gate.mjs approve`, 3);
      }
      ok(`${f}: API 阶段已解锁（variant=${gate.approved_variant}）`);
      break;
    }
    default:
      usage(USAGE);
  }
});
