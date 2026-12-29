// 门户工作流数据聚合（M12.2）：流程图状态、节点操作历史、AI 对话历史。
// 状态以 gate.json 为权威（state + history + approvals/rejections）+ 契约结果 + feature ADR + runs 派生，不另建平行状态源。

import path from "node:path";
import { readFile } from "node:fs/promises";
import { lintBrief } from "./brief.mjs";
import { checkAuditReportFile, checkDesignDirectionFile } from "./contracts.mjs";
import { loadFeatureAdrs } from "./adr.mjs";
import { loadConversations, NODES } from "./jobs.mjs";

async function readText(file) {
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

function lastHistoryAt(gate, events) {
  const h = [...(gate.history ?? [])].reverse().find((x) => events.includes(x.event));
  return h?.at ?? null;
}

/**
 * 计算节点流程图数据。
 * @returns {Promise<{feature,state,nodes,edges,loops,adrs,nextActions,contracts}>}
 */
export async function buildFlow(root, cfg, feature, gate, { jobs = [] } = {}) {
  const dir = path.join(root, "specs", feature);
  const brief = await readText(path.join(dir, "brief.md"));
  const briefCheck = brief !== null ? await lintBrief(brief, { feature, cfg }) : { ok: false, errors: ["缺少 brief.md"], warnings: [] };
  const dd = await checkDesignDirectionFile(root, feature, cfg);
  const audit = await checkAuditReportFile(root, feature, cfg);
  const adrs = await loadFeatureAdrs(root, feature);

  const s = gate.state;
  const variantsCount = (gate.variants ?? []).length;
  const adrAllAccepted = adrs.length > 0 && adrs.every((a) => a.status === "accepted");
  const rejected = (gate.rejections ?? []).length > 0;
  const lastRejectionAt = gate.rejections?.at(-1)?.at ?? null;
  const lastReadyAt = lastHistoryAt(gate, ["ready"]);

  const mk = (id, status, summary, extra = {}) => {
    const meta = NODES.find((n) => n.id === id);
    return { id, name: meta?.name ?? id, status, summary, ...extra };
  };

  const nodes = [];
  // brief
  nodes.push(mk("brief", briefCheck.ok ? "done" : s === "draft" ? "current" : "blocked", briefCheck.ok ? "brief 契约通过" : briefCheck.errors.slice(0, 2).join("; "), { at: lastHistoryAt(gate, ["init"]), skill: "brief-griller" }));
  // design
  nodes.push(mk("design", dd.ok ? "done" : briefCheck.ok ? "current" : "pending", dd.ok ? "design-direction 契约通过" : dd.errors.slice(0, 2).join("; "), { skill: "design-director" }));
  // variants
  let variantsStatus;
  if (s === "draft") variantsStatus = variantsCount > 0 ? "current" : dd.ok ? "current" : "pending";
  else variantsStatus = "done";
  const variantsSummary =
    s === "draft" && rejected
      ? `已被打回（${gate.rejections.length} 次）；需用新变体号重新 ready（现有 ${variantsCount} 个历史变体）`
      : s === "draft"
        ? variantsCount > 0
          ? `已有 ${variantsCount} 个变体，待 gate ready`
          : "尚未产出变体"
        : `${variantsCount} 个变体已就绪`;
  nodes.push(mk("variants", variantsStatus, variantsSummary, { at: lastReadyAt, skill: "brief-to-variants" }));
  // audit
  const auditStatus = audit.ok ? "done" : s === "draft" ? "pending" : "blocked";
  nodes.push(mk("audit", auditStatus, audit.ok ? "audit-report 契约通过（0 blocker 或已豁免）" : audit.errors.slice(0, 2).join("; "), { skill: "ui-audit-guidelines" }));
  // approval
  let approvalStatus, approvalSummary;
  if (s === "draft") {
    approvalStatus = rejected ? "current" : "pending";
    approvalSummary = rejected ? `已打回：${gate.rejections.at(-1)?.reason ?? ""}` : adrs.length ? `${adrs.length} 篇 feature ADR（${adrs.filter((a) => a.status === "accepted").length} accepted）` : "等待 ready 后人工审批";
  } else if (s === "ui_ready") {
    approvalStatus = "current";
    approvalSummary = adrAllAccepted ? "等待人工 Approve / Reject" : `feature ADR 需人工 accept（${adrs.filter((a) => a.status !== "accepted").map((a) => a.adr).join(", ") || "无 ADR"}）`;
  } else {
    approvalStatus = "done";
    approvalSummary = `已审批 ${gate.approved_variant ?? ""}（${gate.approvals?.length ?? 0} 条审批 / ${gate.rejections?.length ?? 0} 次打回）`;
  }
  nodes.push(mk("approval", approvalStatus, approvalSummary, { at: lastHistoryAt(gate, ["approve", "reject", "reintegrate"]), skills: ["ui-gatekeeper"] }));
  // api
  let apiStatus;
  if (s === "api_integrated") apiStatus = "done";
  else if (s === "ui_approved") apiStatus = "current";
  else apiStatus = "pending";
  nodes.push(mk("api", apiStatus, s === "api_integrated" ? `已接入 API（${gate.api_integration?.files?.length ?? 0} 个文件）` : s === "ui_approved" ? "API 阶段已解锁：可运行 api-integrator 后执行 integrate" : "审批通过后解锁", { at: lastHistoryAt(gate, ["integrate"]), skill: "api-integrator" }));

  const edges = [
    { from: "brief", to: "design" },
    { from: "design", to: "variants" },
    { from: "variants", to: "audit" },
    { from: "audit", to: "approval" },
    { from: "approval", to: "api" },
  ];
  const loops = [];
  if (rejected) loops.push({ from: "approval", to: "variants", label: `打回 ${gate.rejections.length} 次 → 重新 ready（新变体号）`, at: lastRejectionAt });
  if ((gate.history ?? []).some((h) => h.event === "reintegrate")) loops.push({ from: "api", to: "approval", label: "reintegrate（保留审批，重做 API 集成）" });

  // nextActions
  const nextActions = [];
  if (!briefCheck.ok) nextActions.push({ type: "skill", skill: "brief-griller", label: "运行 brief-griller 完善 brief" });
  else if (!dd.ok) nextActions.push({ type: "skill", skill: "design-director", label: "运行 design-director 定调子" });
  else if (s === "draft") {
    if (adrs.length === 0) nextActions.push({ type: "skill", skill: "brief-griller", label: "起草 feature ADR（Proposed）" });
    nextActions.push({ type: "skill", skill: "brief-to-variants", label: rejected ? "重新产出新变体（V<n> 递增）" : "运行 brief-to-variants 出变体与四态截图" });
    if (gate.variants.length && audit.ok) nextActions.push({ type: "action", action: "ready", label: "执行 gate ready" });
  } else if (s === "ui_ready") {
    if (!adrAllAccepted) nextActions.push({ type: "human", label: `人工 accept feature ADR：${adrs.filter((a) => a.status !== "accepted").map((a) => a.adr).join(", ")}` });
    nextActions.push({ type: "human", label: "人工审阅并 Approve / Reject" });
    if (!audit.ok) nextActions.push({ type: "skill", skill: "ui-audit-guidelines", label: "运行 ui-audit-guidelines" });
  } else if (s === "ui_approved") {
    nextActions.push({ type: "skill", skill: "api-integrator", label: "运行 api-integrator 接入 API" });
    nextActions.push({ type: "action", action: "integrate", label: "验证并执行 gate integrate" });
  }
  const activeJobs = jobs.filter((j) => ["queued", "running"].includes(j.status));

  return {
    feature,
    state: s,
    nodes,
    edges,
    loops,
    adrs: adrs.map((a) => ({ id: a.adr, title: a.title, status: a.status, deciders: a.deciders, date: a.date, file: a.file })),
    nextActions,
    activeJobs,
    contracts: {
      brief: { ok: briefCheck.ok, errors: briefCheck.errors },
      design: { ok: dd.ok, errors: dd.errors },
      audit: { ok: audit.ok, errors: audit.errors, blockers: audit.stats?.blockers ?? null },
    },
  };
}

const NODE_BY_ACTION = { ready: "variants", "previews-check": "variants", "capture-run": "variants", "adr-sync-index": "approval", integrate: "api", migrate: "brief" };
const SKILL_NODE = {
  "brief-griller": "brief",
  "design-director": "design",
  "brief-to-variants": "variants",
  "ui-audit-guidelines": "audit",
  "ui-gatekeeper": "approval",
  "api-integrator": "api",
};

/**
 * 聚合某 feature（可限定节点）的操作历史事件（时间倒序）。
 * 来源：gate.history（init/ready/integrate/reintegrate）、approvals[]、rejections[]、feature ADR、runs/*.json（Job）。
 */
export async function collectHistory(root, cfg, feature, gate, { node = null } = {}) {
  const events = [];
  for (const h of gate.history ?? []) {
    if (["init", "ready", "integrate", "reintegrate", "migrate"].includes(h.event)) {
      const n = h.event === "ready" ? "variants" : h.event === "integrate" || h.event === "reintegrate" ? "api" : "brief";
      events.push({
        at: h.at,
        node: n,
        actor: h.actor_type === "human" ? "human" : "agent",
        source: h.event === "reintegrate" ? "cli" : "system",
        action: h.event,
        result: h.event === "init" ? "ok" : h.detail ?? "ok",
        by: h.by ?? null,
        ref: "gate.history",
      });
    }
  }
  for (const a of gate.approvals ?? []) {
    events.push({
      at: a.at,
      node: "approval",
      actor: "human",
      source: a.source ?? "cli",
      action: "approve",
      result: `variant ${a.variant_id}${a.platform ? `@${a.platform}` : ""}${a.audit_waiver ? "（含审计豁免）" : ""}`,
      detail: [a.comment, a.audit_waiver ? `waiver: ${a.audit_waiver.reason}` : ""].filter(Boolean).join(" · "),
      by: a.by,
      ref: a.id,
    });
  }
  for (const r of gate.rejections ?? []) {
    events.push({
      at: r.at,
      node: "approval",
      actor: "human",
      source: r.source ?? "cli",
      action: "reject",
      result: "rejected → draft",
      detail: r.reason,
      by: r.by,
      ref: r.id,
    });
  }
  const adrs = await loadFeatureAdrs(root, feature);
  for (const a of adrs) {
    events.push({
      at: a.date ? `${a.date}T00:00:00Z` : null,
      node: "approval",
      actor: a.status === "accepted" ? "human" : "agent",
      source: "file",
      action: `adr:${a.status}`,
      result: a.title,
      detail: a.status === "accepted" ? `deciders: ${a.deciders.join(", ")}` : "待人工评审 --accept",
      by: a.deciders.join(", ") || null,
      ref: a.adr,
    });
  }
  const convs = await loadConversations(root, feature, {});
  for (const j of convs) {
    const n = j.node ?? (j.action === "skill" ? SKILL_NODE[j.skill] : NODE_BY_ACTION[j.action]) ?? "brief";
    events.push({
      at: j.startedAt ?? j.createdAt ?? null,
      node: n,
      actor: "agent",
      source: j.source ?? "web",
      action: j.action === "skill" ? `run:${j.skill}` : `job:${j.action}`,
      result: `${j.status}${j.exitCode !== null && j.exitCode !== undefined ? ` (exit ${j.exitCode})` : ""}`,
      detail: j.error ?? (j.input ? `输入：${String(j.input).slice(0, 120)}` : ""),
      by: null,
      ref: j.jobId ?? j.id,
      job: { jobId: j.jobId ?? j.id, status: j.status, node: n },
    });
  }
  events.sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
  const filtered = node ? events.filter((e) => e.node === node) : events;
  return { feature, node, events: filtered, adsCount: adrs.length };
}
