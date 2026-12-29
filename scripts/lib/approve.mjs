// CLI 与 Server Web 共用的 approve / reject 实现（单一状态机入口）。
// 规则来源：specs/README.md §2；两者只在这里写 gate.json，结果字段逐项一致（含 source: cli | web）。

import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkAuditReportFile, checkDesignDirectionFile } from "./contracts.mjs";
import { checkFeatureAdrGate } from "./adr.mjs";
import { GateError, nowIso, transition } from "./state-machine.mjs";
import { isFile, rel } from "./paths.mjs";

export class ActionError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "ActionError";
    this.code = code;
    this.status = status;
  }
}

export function gatePathOf(root, cfg, feature) {
  return path.join(root, cfg.specsDir, feature, "gate.json");
}

export async function readGateFile(root, cfg, feature) {
  const p = gatePathOf(root, cfg, feature);
  if (!isFile(p)) throw new ActionError("GATE_NOT_FOUND", `未找到 specs/${feature}/gate.json（先 ui-flow init --feature ${feature}）`, 404);
  try {
    return JSON.parse(await readFile(p, "utf8"));
  } catch (e) {
    throw new ActionError("INVALID_GATE", `specs/${feature}/gate.json 不是合法 JSON：${e.message}`, 400);
  }
}

export async function writeGateFile(root, cfg, feature, gate) {
  await writeFile(gatePathOf(root, cfg, feature), JSON.stringify(gate, null, 2) + "\n");
}

/** 只允许清理 api/ 路径下的已登记产物（防路径越界）。 */
export async function purgeApiFiles(root, files) {
  let removed = 0;
  const skipped = [];
  for (const f of files ?? []) {
    const abs = path.join(root, f);
    const r = rel(root, abs);
    if (!/^(features\/[a-z0-9][a-z0-9-]*\/)?api\//.test(r)) {
      skipped.push(r);
      continue;
    }
    if (isFile(abs)) {
      await rm(abs);
      removed++;
    }
  }
  return { removed, skipped };
}

/** 把 ActionError / GateError 映射为 HTTP 状态码。 */
export function statusOfError(e) {
  if (typeof e?.status === "number") return e.status;
  if (e instanceof ActionError) return e.status;
  if (e instanceof GateError) {
    switch (e.code) {
      case "AGENT_NAME_REJECTED":
      case "HUMAN_REQUIRED":
        return 403;
      case "ILLEGAL_TRANSITION":
        return 409;
      case "VARIANT_NOT_FOUND":
        return 404;
      case "INVALID_GATE":
      default:
        return 400;
    }
  }
  return 500;
}

/**
 * 审批通过（人工）：校验 audit 契约 → blocker 需 waiver → 确认 → 状态机 → 写入 gate。
 * @param {{variant_id:string, by:string, checklist_ref?:string, comment?:string, waiveAuditReason?:string, source?:"cli"|"web", confirm?:Function, now?:string}} opts
 */
export async function approveFeature(root, cfg, feature, opts = {}) {
  const { variant_id, by, checklist_ref, comment, waiveAuditReason, source = "cli", confirm, now, platform } = opts;
  const gate = await readGateFile(root, cfg, feature);

  // 复跑契约：design-direction 契约 + gate 平台均已启用（写保护：审批不得绕过任何前置契约）
  const dd = await checkDesignDirectionFile(root, feature, cfg);
  if (!dd.ok) {
    throw new ActionError("DESIGN_CONTRACT", `design-direction.md 未通过契约：\n  ${dd.errors.join("\n  ")}`, 400);
  }
  const enabled = Array.isArray(cfg.enabledPlatforms) && cfg.enabledPlatforms.length ? cfg.enabledPlatforms : ["web"];
  const missingPlat = (gate.platforms ?? []).filter((p) => !enabled.includes(p));
  if (missingPlat.length) {
    throw new ActionError("PLATFORM_NOT_ENABLED", `平台未在本仓库启用：${missingPlat.join(", ")}\n先运行：ui-flow platforms add ${missingPlat.join(",")} → 用户确认后 ui-flow platforms start ${missingPlat.join(",")}`, 400);
  }

  const audit = await checkAuditReportFile(root, feature, cfg);
  if (!audit.ok) {
    throw new ActionError("AUDIT_CONTRACT", `audit-report 未通过契约（先运行 ui-audit-guidelines）：\n  ${audit.errors.join("\n  ")}`, 400);
  }
  const blockers = audit.stats.blockers ?? 0;
  let waive = null;
  let warning;
  if (blockers > 0) {
    const reason = String(waiveAuditReason ?? "").trim();
    if (!reason) {
      const blockerItems = (audit.report?.items ?? []).filter((i) => i.severity === "blocker");
      const list = blockerItems.map((i) => `  - [${i.id}] ${i.category} ${i.testid}: ${i.finding}`).join("\n");
      throw new ActionError(
        "AUDIT_BLOCKERS",
        `审计存在 ${blockers} 个阻塞项，不能直接批准（建议人工 reject 交回 brief-to-variants）：\n${list}\n如确需带阻塞项批准，由人工加 --waive-audit "<原因≥8字>"（写入审批记录）`,
        400,
      );
    }
    if (reason.length < 8) throw new GateError("WAIVER_REASON_TOO_SHORT", "--waive-audit 的原因至少 8 个字（进入审计记录）");
    waive = { reason, at: now ?? nowIso() };
  } else if (waiveAuditReason) {
    warning = "audit 无阻塞项，--waive-audit 被忽略";
  }

  if (confirm) await confirm(`approve ${feature} variant ${variant_id} by ${by}${waive ? `（豁免 ${blockers} 个 blocker：${waive.reason}）` : ""}`);

  const feAdr = await checkFeatureAdrGate(root, feature, { stage: "approve" });
  if (!feAdr.ok) throw new ActionError("FEATURE_ADR_NOT_ACCEPTED", `feature ADR 校验未通过：\n  ${feAdr.errors.join("\n  ")}`, 400);

  if (platform !== undefined && platform !== null) {
    const v = (gate.variants ?? []).find((x) => x.id === variant_id);
    if (!v) throw new GateError("VARIANT_NOT_FOUND", `变体 ${variant_id} 不存在`);
    if (v.platform !== platform) throw new GateError("PLATFORM_MISMATCH", `--platform ${platform} 与变体 ${variant_id} 的平台 ${v.platform} 不一致`);
  }
  const { gate: next } = await transition(gate, "approve", { by, variant_id, checklist_ref, comment, audit_waiver: waive, source }, {
    actorType: "human",
    agentNames: cfg.agentNames,
    now: now ?? nowIso(),
  });
  await writeGateFile(root, cfg, feature, next);
  return { gate: next, blockers, warning, waive };
}

/**
 * 人工打回：状态机 → 写 gate → 可选清理已登记 api/ 产物。
 */
export async function rejectFeature(root, cfg, feature, opts = {}) {
  const { by, reason, variant_id, purge = false, source = "cli", confirm, now } = opts;
  const gate = await readGateFile(root, cfg, feature);
  if (confirm) await confirm(`reject ${feature} by ${by}${purge ? "（并清理 api/ 产物）" : ""}`);
  const { gate: next, purge_files } = await transition(gate, "reject", { by, reason, variant_id, source }, {
    actorType: "human",
    agentNames: cfg.agentNames,
    now: now ?? nowIso(),
  });
  await writeGateFile(root, cfg, feature, next);
  let purged = 0;
  let skipped = [];
  if (purge && purge_files.length) {
    const r = await purgeApiFiles(root, purge_files);
    purged = r.removed;
    skipped = r.skipped;
  }
  return { gate: next, purge_files, purged, skipped };
}
