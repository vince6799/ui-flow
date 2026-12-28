import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, resolveRef } from "../scripts/lib/schema.mjs";
import { loadSchema } from "../scripts/lib/schema.mjs";
import { createGate, transition, replayHistory, GateError, isApiAllowed, TRANSITIONS } from "../scripts/lib/state-machine.mjs";

const HUMAN = { actorType: "human", by: "张三" };
const V = (id = "V1", platform = "web", feature = "demo") => ({ id, platform, title: `${id} layout`, path: `features/${feature}/ui/${platform}/${id}`, four_states: Object.fromEntries(["empty", "loading", "error", "success"].map((s) => [s, `specs/${feature}/previews/${platform}/${id}-${s}.png`])), checklist_ref: `specs/${feature}/checklist.md` });

test("迷你 Schema 校验器：type/required/enum/pattern/$ref/oneOf/if-then", async () => {
  const schema = {
    type: "object",
    required: ["a"],
    properties: { a: { type: "integer", minimum: 0, maximum: 2 }, b: { $ref: "#/$defs/x" }, c: { oneOf: [{ type: "null" }, { type: "string" }] } },
    additionalProperties: false,
    $defs: { x: { type: "array", items: { enum: ["p", "q"] } } },
  };
  assert.deepEqual(validate(schema, { a: 1, b: ["p"], c: null }), []);
  assert.deepEqual(validate(schema, { a: 1, c: "s" }), []);
  assert.ok(validate(schema, { a: 3 }).some((e) => e.includes("maximum")));
  assert.ok(validate(schema, { a: 1, d: 1 }).some((e) => e.includes("未定义字段")));
  assert.ok(validate(schema, { a: 1, b: ["z"] }).some((e) => e.includes("[0]")));
  assert.ok(validate(schema, { a: 1, c: 3 }).some((e) => e.includes("oneOf")));

  const conditional = { type: "object", required: ["tier"], properties: { tier: { enum: [1, 2] } }, if: { properties: { tier: { enum: [2] } } }, then: { required: ["reason"] } };
  assert.deepEqual(validate(conditional, { tier: 1 }), []);
  assert.ok(validate(conditional, { tier: 2 }).some((e) => e.includes("reason")));
  assert.equal(resolveRef(schema, "#/$defs/x").type, "array");
});

test("createGate 初始形状合法，api 不允许", async () => {
  const g = createGate("demo", "2025-01-01T00:00:00Z");
  const schema = await loadSchema("gate.schema.json");
  assert.deepEqual(validate(schema, g), []);
  assert.equal(isApiAllowed(g), false);
  assert.deepEqual(replayHistory(g), []);
});

test("完整合法路径：draft → ui_ready → ui_approved → api_integrated", async () => {
  let g = createGate("demo");
  const variant = V("V1");

  let r = await transition(g, "ready", { variants: [variant] });
  g = r.gate;
  assert.equal(g.state, "ui_ready");
  assert.equal(isApiAllowed(g), false);

  r = await transition(g, "approve", { variant_id: "V1", by: HUMAN.by }, HUMAN);
  g = r.gate;
  assert.equal(g.state, "ui_approved");
  assert.equal(g.ui_approved, true);
  assert.equal(g.approved_variant, "V1");
  assert.equal(isApiAllowed(g), true);
  assert.equal(g.approvals[0].id, "AP-001");
  assert.equal(g.approvals[0].role, "human");

  const integration = { openapi_ref: "api/openapi.yaml#/x", dto_map_path: "specs/demo/api-map.json", view_locks: { web: "specs/demo/view-lock.web.json" }, view_verified: { web: true }, conflicts: [], files: ["features/demo/api/index.ts"], integrated_at: "2025-01-02T00:00:00Z" };
  r = await transition(g, "integrate", { integration });
  g = r.gate;
  assert.equal(g.state, "api_integrated");
  assert.equal(g.api_integration.files.length, 1);
  assert.deepEqual(replayHistory(g), []);
  assert.deepEqual(validate(await loadSchema("gate.schema.json"), g), []);
});

test("非法跃迁全部被拒绝（含跳级）", async () => {
  const g = createGate("demo");
  await assert.rejects(transition(g, "approve", { variant_id: "V1", by: "张三" }, HUMAN), (e) => e instanceof GateError && e.code === "ILLEGAL_TRANSITION");
  await assert.rejects(transition(g, "integrate", {}), (e) => e.code === "ILLEGAL_TRANSITION");
  await assert.rejects(transition(g, "reintegrate", { by: "张三", reason: "重新集成" }, HUMAN), (e) => e.code === "ILLEGAL_TRANSITION");
  const ready = (await transition(g, "ready", { variants: [V("V1")] })).gate;
  await assert.rejects(transition(ready, "integrate", {}), (e) => e.code === "ILLEGAL_TRANSITION");
  // 状态表必须覆盖协议定义的 7 条跃迁
  assert.deepEqual(TRANSITIONS, {
    draft: { ready: "ui_ready" },
    ui_ready: { approve: "ui_approved", reject: "draft" },
    ui_approved: { integrate: "api_integrated", reject: "draft", reintegrate: "ui_approved" },
    api_integrated: { reintegrate: "ui_approved", reject: "draft" },
  });
});

test("审批必须是人工：actorType=agent 或 Agent 名字一律拒绝", async () => {
  const g = (await transition(createGate("demo"), "ready", { variants: [V("V1")] })).gate;
  await assert.rejects(transition(g, "approve", { variant_id: "V1", by: "张三" }, { actorType: "agent" }), (e) => e.code === "HUMAN_REQUIRED");
  await assert.rejects(transition(g, "approve", { variant_id: "V1", by: "claude" }, HUMAN), (e) => e.code === "AGENT_NAME_REJECTED");
  await assert.rejects(transition(g, "approve", { variant_id: "V1", by: "codex-agent" }, HUMAN), (e) => e.code === "AGENT_NAME_REJECTED");
  await assert.rejects(transition(g, "approve", { variant_id: "V1", by: "" }, HUMAN), (e) => e.code === "HUMAN_NAME_MISSING");
  await assert.rejects(transition(g, "approve", { variant_id: "V9", by: "张三" }, HUMAN), (e) => e.code === "VARIANT_NOT_FOUND");
});

test("打回：ui_approved 重置、api_integration 清空并返回待清理文件", async () => {
  let g = createGate("demo");
  g = (await transition(g, "ready", { variants: [V("V1")] })).gate;
  g = (await transition(g, "approve", { variant_id: "V1", by: "张三" }, HUMAN)).gate;
  g = (await transition(g, "integrate", { integration: { openapi_ref: "api/openapi.yaml#/x", dto_map_path: "specs/demo/api-map.json", view_locks: { web: "specs/demo/view-lock.web.json" }, view_verified: { web: true }, conflicts: [], files: ["features/demo/api/a.ts", "features/demo/api/b.ts"], integrated_at: "2025-01-02T00:00:00Z" } })).gate;

  const r = await transition(g, "reject", { by: "张三", reason: "接口缺少 owner 字段，列无法渲染" }, HUMAN);
  assert.equal(r.gate.state, "draft");
  assert.equal(r.gate.ui_approved, false);
  assert.equal(r.gate.approved_variant, null);
  assert.equal(r.gate.api_integration, null);
  assert.deepEqual(r.purge_files, ["features/demo/api/a.ts", "features/demo/api/b.ts"]);
  assert.equal(r.gate.rejections[0].id, "RJ-001");
  assert.deepEqual(r.gate.rejections[0].reset, ["ui_approved", "api_integration"]);
  assert.deepEqual(replayHistory(r.gate), []);

  await assert.rejects(transition(g, "reject", { by: "张三", reason: "短" }, HUMAN), (e) => e.code === "REASON_TOO_SHORT");
  // 审批后打回，variants 保留历史，新 ready 必须用新 ID
  await assert.rejects(transition(r.gate, "ready", { variants: [V("V1")] }), (e) => e.code === "DUPLICATE_VARIANT");
});

test("integrate 拒绝：conflicts 非空、dom 未校验、ui_approved=false", async () => {
  let g = createGate("demo");
  g = (await transition(g, "ready", { variants: [V("V1")] })).gate;
  g = (await transition(g, "approve", { variant_id: "V1", by: "张三" }, HUMAN)).gate;
  const base = { openapi_ref: "api/openapi.yaml#/x", dto_map_path: "specs/demo/api-map.json", view_locks: { web: "specs/demo/view-lock.web.json" }, view_verified: { web: true }, conflicts: [], files: ["features/demo/api/a.ts"], integrated_at: "2025-01-02T00:00:00Z" };
  await assert.rejects(transition(g, "integrate", { integration: { ...base, conflicts: ["cursor 分页 vs 页码"] } }), (e) => e.code === "HAS_CONFLICTS");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_verified: { web: false } } }), (e) => e.code === "PLATFORM_VIEW_UNVERIFIED");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_locks: {}, view_verified: {} } }), (e) => e.code === "INVALID_INTEGRATION");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_locks: { macos: "specs/demo/view-lock.macos.json" }, view_verified: { macos: true } } }), (e) => e.code === "VIEW_LOCK_MISSING");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, files: ["features/demo/ui/x.tsx"] } }), (e) => e.code === "INVALID_INTEGRATION");
  const hacked = { ...g, ui_approved: false };
  await assert.rejects(transition(hacked, "integrate", { integration: base }), (e) => e.code === "INVALID_GATE" || e.code.startsWith("INVARIANT"));
});

test("手改 gate.json 绕过：不变量与 history 重放都能发现", async () => {
  const g = createGate("demo");
  const hacked = structuredClone(g);
  hacked.ui_approved = true; // 直接翻牌，没有 history
  await assert.rejects(transition(hacked, "ready", { variants: [] }), (e) => e.code === "INVALID_GATE" || e.code.startsWith("INVARIANT") || e.code === "NO_VARIANTS");

  const forged = structuredClone(g);
  forged.state = "ui_approved";
  forged.ui_approved = true;
  forged.approved_variant = "V1";
  forged.history.push({ at: "2025-01-01T00:00:00Z", event: "approve", from: "draft", to: "ui_approved", actor_type: "human", by: "张三" });
  const errs = replayHistory(forged);
  assert.ok(errs.some((e) => e.includes("不是合法跃迁")), errs.join("\n"));

  const byAgent = structuredClone(forged);
  byAgent.history = [forged.history[0]];
  const errs2 = replayHistory({ ...byAgent, state: "draft" });
  assert.equal(errs2.length, 0);
  byAgent.history.push({ at: "2025-01-01T00:00:00Z", event: "approve", from: "ui_ready", to: "ui_approved", actor_type: "agent" });
  byAgent.history.unshift({ at: "2025-01-01T00:00:00Z", event: "ready", from: "draft", to: "ui_ready", actor_type: "agent" });
  assert.ok(replayHistory({ ...byAgent, state: "ui_approved" }).some((e) => e.includes("human")));
});

test("审批记录可携带 audit_waiver；原因过短被拒绝", async () => {
  let g = createGate("demo");
  g = (await transition(g, "ready", { variants: [V("V1")] })).gate;
  await assert.rejects(transition(g, "approve", { variant_id: "V1", by: "张三", audit_waiver: { reason: "短" } }, HUMAN), (e) => e.code === "WAIVER_REASON_TOO_SHORT");
  const r = await transition(g, "approve", { variant_id: "V1", by: "张三", audit_waiver: { reason: "无权限态下周补，先合并主流程" } }, HUMAN);
  assert.equal(r.gate.approvals[0].audit_waiver.reason, "无权限态下周补，先合并主流程");
  assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(r.gate.approvals[0].audit_waiver.at));
  assert.deepEqual(validate(await loadSchema("gate.schema.json"), r.gate), []);
});
