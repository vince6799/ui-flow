// 门禁状态机（纯函数，不触碰文件系统）。
// 规则来源：specs/README.md §2。所有非法情况抛 GateError，调用方以非零码退出。

import { validate } from "./schema.mjs";
import { normalizePlatforms } from "./platforms.mjs";

let gateSchemaCache = null;
async function gateSchema() {
  if (!gateSchemaCache) {
    const { readFile } = await import("node:fs/promises");
    gateSchemaCache = JSON.parse(await readFile(new URL("../../specs/_schemas/gate.schema.json", import.meta.url), "utf8"));
  }
  return gateSchemaCache;
}

export const STATES = Object.freeze(["draft", "ui_ready", "ui_approved", "api_integrated"]);
export const EVENTS = Object.freeze(["ready", "approve", "reject", "integrate", "reintegrate"]);

/** 合法跃迁表：state -> event -> next state。未列出即非法。 */
export const TRANSITIONS = Object.freeze({
  draft: { ready: "ui_ready" },
  ui_ready: { approve: "ui_approved", reject: "draft" },
  ui_approved: { integrate: "api_integrated", reject: "draft", reintegrate: "ui_approved" },
  api_integrated: { reintegrate: "ui_approved", reject: "draft" },
});

export const DEFAULT_AGENT_NAMES = Object.freeze([
  "agent", "assistant", "bot", "ai", "claude", "codex", "cursor", "copilot", "pi", "glm", "gpt", "llm",
]);

export class GateError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = "GateError";
    this.code = code;
    Object.assign(this, extra);
  }
}

export function nowIso(d = new Date()) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function createGate(feature, now = nowIso(), platforms = ["web"]) {
  return {
    schema_version: 2,
    feature,
    platforms: [...platforms],
    state: "draft",
    ui_approved: false,
    approved_variant: null,
    variants: [],
    approvals: [],
    rejections: [],
    api_integration: null,
    history: [{ at: now, event: "init", from: "draft", to: "draft", actor_type: "agent" }],
  };
}

/** 数据形状校验（JSON Schema），与状态机规则无关。 */
export async function assertGateShape(gate) {
  return validate(await gateSchema(), gate);
}

export function isApiAllowed(gate) {
  return gate?.ui_approved === true && (gate.state === "ui_approved" || gate.state === "api_integrated");
}

function assertInvariants(gate) {
  const approvedStates = gate.state === "ui_approved" || gate.state === "api_integrated";
  if (gate.ui_approved !== approvedStates) {
    throw new GateError("INVARIANT_UI_APPROVED", `不变量冲突：state=${gate.state} 但 ui_approved=${gate.ui_approved}`);
  }
  if (gate.api_integration !== null && gate.state !== "api_integrated") {
    throw new GateError("INVARIANT_API_INTEGRATION", `不变量冲突：state=${gate.state} 但 api_integration 非空`);
  }
  if ((gate.approved_variant !== null) !== gate.ui_approved) {
    throw new GateError("INVARIANT_APPROVED_VARIANT", "不变量冲突：approved_variant 与 ui_approved 不一致");
  }
}

function nextId(prefix, list) {
  const max = list.reduce((m, r) => Math.max(m, parseInt(r.id.split("-")[1], 10) || 0), 0);
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

function requireHuman({ by, actorType, agentNames }) {
  if (actorType !== "human") {
    throw new GateError("HUMAN_REQUIRED", `事件需要人工执行，当前 actor_type=${actorType}`);
  }
  const name = String(by ?? "").trim();
  if (name.length < 2) throw new GateError("HUMAN_NAME_MISSING", "缺少 --by <人工姓名>");
  const lowered = name.toLowerCase();
  if (agentNames.some((a) => lowered === a || lowered.includes(`${a}-`) || lowered.startsWith(`${a}_`) || lowered.endsWith(`-${a}`))) {
    throw new GateError("AGENT_NAME_REJECTED", `"${name}" 命中 Agent 名称黑名单，禁止以 Agent 身份审批/打回`);
  }
}

/**
 * 执行一次跃迁。
 * @param {object} gate 当前状态
 * @param {"ready"|"approve"|"reject"|"integrate"|"reintegrate"} event
 * @param {object} payload 事件参数
 * @param {{now?:string, actorType?:"agent"|"human", agentNames?:string[]}} ctx
 * @returns {{gate:object, purge_files:string[]}}
 */
export async function transition(gate, event, payload = {}, ctx = {}) {
  const schema = await gateSchema();
  const shapeErrors = validate(schema, gate);
  if (shapeErrors.length) {
    throw new GateError("INVALID_GATE", `当前 gate.json 不符合 Schema：\n  ${shapeErrors.join("\n  ")}`);
  }
  const target = TRANSITIONS[gate.state]?.[event];
  if (!target) {
    throw new GateError("ILLEGAL_TRANSITION", `状态 ${gate.state} 不允许事件 ${event}（合法事件：${Object.keys(TRANSITIONS[gate.state]).join(", ") || "无"}）`, {
      from: gate.state,
      event,
    });
  }

  const next = structuredClone(gate);
  const at = ctx.now ?? nowIso();
  const actorType = ctx.actorType ?? "agent";
  const by = payload.by ?? ctx.by ?? (actorType === "human" ? "" : "agent");
  const agentNames = ctx.agentNames ?? DEFAULT_AGENT_NAMES;
  let purge = [];
  let detail;

  switch (event) {
    case "ready": {
      const variants = payload.variants;
      if (!Array.isArray(variants) || variants.length === 0) {
        throw new GateError("NO_VARIANTS", "ready 事件至少需要一个变体");
      }
      // platforms 来自 brief（payload.platforms）；缺省沿用 gate.platforms
      if (payload.platforms !== undefined) {
        const np = normalizePlatforms(payload.platforms);
        if (!np.ok) throw new GateError("INVALID_PLATFORMS", `platforms 非法：${np.error}`);
        next.platforms = np.platforms;
      }
      if (!Array.isArray(next.platforms) || next.platforms.length === 0) {
        throw new GateError("INVALID_PLATFORMS", "platforms 不能为空（brief frontmatter platforms / gate.platforms）");
      }
      const existing = new Set(next.variants.map((v) => v.id));
      for (const v of variants) {
        const errs = validate(schema.$defs.variant, v, schema);
        if (errs.length) throw new GateError("INVALID_VARIANT", `变体不合法：\n  ${errs.join("\n  ")}`);
        if (existing.has(v.id)) throw new GateError("DUPLICATE_VARIANT", `变体 ${v.id} 已存在；打回后必须使用新的 V<n>`);
        if (!next.platforms.includes(v.platform)) {
          throw new GateError("VARIANT_PLATFORM_UNDECLARED", `变体 ${v.id} 的 platform=${v.platform} 未在 platforms=${next.platforms.join(",")} 中声明`);
        }
        existing.add(v.id);
      }
      // 每个声明平台至少有一个四态齐全的变体
      const covered = new Set([...next.variants, ...variants].map((v) => v.platform));
      for (const p of next.platforms) {
        if (!covered.has(p)) throw new GateError("PLATFORM_VARIANT_MISSING", `platforms 声明的平台 ${p} 没有对应变体（每个声明平台至少 1 个）`);
      }
      next.variants.push(...variants);
      detail = variants.map((v) => `${v.id}@${v.platform}`).join(",");
      break;
    }
    case "approve": {
      requireHuman({ by, actorType, agentNames });
      const variant = next.variants.find((v) => v.id === payload.variant_id);
      if (!variant) throw new GateError("VARIANT_NOT_FOUND", `变体 ${payload.variant_id} 不存在`);
      const rec = {
        id: nextId("AP", next.approvals),
        by: String(by).trim(),
        role: "human",
        at,
        variant_id: variant.id,
        platform: variant.platform,
        checklist_ref: payload.checklist_ref ?? variant.checklist_ref,
      };
      if (payload.source) rec.source = payload.source;
      if (payload.comment) rec.comment = String(payload.comment);
      if (payload.audit_waiver) {
        const w = payload.audit_waiver;
        const reason = String(w?.reason ?? "").trim();
        if (reason.length < 8) throw new GateError("WAIVER_REASON_TOO_SHORT", "--waive-audit 的原因至少 8 个字（进入审计记录）");
        rec.audit_waiver = { reason, at: w.at ?? at };
      }
      const errs = validate(schema.$defs.approval, rec, schema);
      if (errs.length) throw new GateError("INVALID_APPROVAL", errs.join("; "));
      next.approvals.push(rec);
      next.ui_approved = true;
      next.approved_variant = variant.id;
      detail = `variant=${variant.id}`;
      break;
    }
    case "reject": {
      requireHuman({ by, actorType, agentNames });
      const reason = String(payload.reason ?? "").trim();
      if (reason.length < 8) throw new GateError("REASON_TOO_SHORT", "打回原因至少 8 个字");
      const rec = {
        id: nextId("RJ", next.rejections),
        by: String(by).trim(),
        role: "human",
        at,
        variant_id: payload.variant_id ?? next.approved_variant ?? null,
        ...(payload.platform ? { platform: payload.platform } : {}),
        reason,
        reset: ["ui_approved", "api_integration"],
      };
      if (payload.source) rec.source = payload.source;
      const errs = validate(schema.$defs.rejection, rec, schema);
      if (errs.length) throw new GateError("INVALID_REJECTION", errs.join("; "));
      next.rejections.push(rec);
      next.ui_approved = false;
      next.approved_variant = null;
      if (next.api_integration) {
        purge = [...next.api_integration.files];
        next.api_integration = null;
      }
      detail = reason;
      break;
    }
    case "integrate": {
      const integration = payload.integration ?? payload;
      if (Array.isArray(integration.conflicts) && integration.conflicts.length > 0) {
        throw new GateError("HAS_CONFLICTS", `存在 ${integration.conflicts.length} 个 UI/API 冲突，必须先由人工打回，不得进入 api_integrated：\n  ${integration.conflicts.join("\n  ")}`);
      }
      const errs = validate(schema.$defs.apiIntegration, integration, schema);
      if (errs.length) throw new GateError("INVALID_INTEGRATION", `集成清单不合法：\n  ${errs.join("\n  ")}`);
      if (integration.dom_verified !== true && integration.view_verified === undefined) {
        throw new GateError("VIEW_NOT_VERIFIED", "视图锁未校验通过（view_verified 缺失）");
      }
      // 每个声明平台必须有 view_locks 与 view_verified=true
      for (const p of next.platforms) {
        if (!integration.view_locks?.[p]) {
          throw new GateError("VIEW_LOCK_MISSING", `platforms 声明的平台 ${p} 缺少 view_locks[${p}]（每个平台一项视图锁）`);
        }
        if (integration.view_verified?.[p] !== true) {
          throw new GateError("PLATFORM_VIEW_UNVERIFIED", `平台 ${p} 的 view_verified 不为 true`);
        }
      }
      for (const p of Object.keys(integration.view_verified ?? {})) {
        if (!next.platforms.includes(p)) throw new GateError("INVALID_INTEGRATION", `view_verified 含未声明平台 ${p}`);
      }
      next.api_integration = integration;
      detail = `${integration.files.length} files: ${next.platforms.join(",")}`;
      break;
    }
    case "reintegrate": {
      requireHuman({ by, actorType, agentNames });
      const reason = String(payload.reason ?? "").trim();
      if (reason.length < 8) throw new GateError("REASON_TOO_SHORT", "重新集成原因至少 8 个字");
      if (next.api_integration) {
        purge = [...next.api_integration.files];
        next.api_integration = null;
      }
      detail = reason;
      break;
    }
    default:
      throw new GateError("UNKNOWN_EVENT", `未知事件 ${event}`);
  }

  next.state = target;
  next.history.push({ at, event, from: gate.state, to: target, actor_type: actorType, by, ...(detail ? { detail } : {}) });

  const errs = validate(schema, next);
  if (errs.length) throw new GateError("INVALID_GATE", `跃迁后 gate.json 不符合 Schema：\n  ${errs.join("\n  ")}`);
  assertInvariants(next);
  return { gate: next, purge_files: purge };
}

/** 重放 history，校验每个记录的 from→to 都是合法跃迁。用于 CI 对手改 gate.json 的兜底。 */
export function replayHistory(gate) {
  const errors = [];
  let state = "draft";
  for (const [i, h] of gate.history.entries()) {
    if (h.event === "init") {
      if (h.from !== "draft" || h.to !== "draft") errors.push(`history[${i}] init 必须是 draft→draft`);
      continue;
    }
    if (h.event === "migrate") {
      if (h.from !== h.to) errors.push(`history[${i}] migrate 必须是同状态（${h.from}→${h.to}）`);
      if (h.from !== state) errors.push(`history[${i}] migrate from=${h.from} 与当前状态 ${state} 不连续`);
      continue;
    }
    const expected = TRANSITIONS[h.from]?.[h.event];
    if (expected !== h.to) errors.push(`history[${i}] ${h.from} --${h.event}--> ${h.to} 不是合法跃迁`);
    if (h.from !== state) errors.push(`history[${i}] from=${h.from} 与上一步状态 ${state} 不连续`);
    if ((h.event === "approve" || h.event === "reject" || h.event === "reintegrate") && h.actor_type !== "human") {
      errors.push(`history[${i}] ${h.event} 必须由 human 执行`);
    }
    state = h.to;
  }
  if (state !== gate.state) errors.push(`history 终态 ${state} 与 state=${gate.state} 不一致`);
  return errors;
}
