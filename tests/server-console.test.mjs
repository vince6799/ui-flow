// M12.3 server 完整操作台 API 测试：skills/创建 feature/docs/flow/history/conversations/jobs(SSE/取消)/previews/ADR accept/integrate + 安全
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createServer } from "../scripts/server.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { makeFixture, write, gate, writeVariants, writeDesignDirection, writeAuditReport, writeIntegration, writeFeatureAdr, goodBrief, cleanup } from "./helpers/fixture.mjs";

const TOKEN = "console-session-token-001";
const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };
let root, server, base, csrf;

async function prep(feature, { adr = "accepted" } = {}) {
  await write(path.join(root, `specs/${feature}/brief.md`), goodBrief(feature));
  gate(["init", "--feature", feature], { root });
  await writeDesignDirection(root, feature);
  await writeAuditReport(root, feature, "V1");
  await writeVariants(root, feature, { id: "V1", platform: "web", adr });
  const r = gate(["ready", "--feature", feature, "--variants", `specs/${feature}/variants.json`], { root });
  assert.equal(r.status, 0, r.stderr);
}

before(async () => {
  root = await makeFixture();
  await prep("console-demo", { adr: "proposed" });
  await prep("reject-flow");
  const cfg = await loadConfig(root);
  cfg.agentRunner = [process.execPath, "-e", "console.log('stub-agent ok; envkeys=' + Object.keys(process.env).filter(k => /TOKEN|UI_FLOW/i.test(k)).join(',')); console.log('token=' + (process.env.X_UI_FLOW_TOKEN || 'none'));", "{prompt}"];
  server = createServer({ root, cfg, token: TOKEN });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  const s = await fetch(`${base}/api/session`, { headers: { "X-Ui-Flow-Token": TOKEN } });
  csrf = (await s.json()).csrf;
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (root) await cleanup(root);
});

async function req(method, pathname, body, headers = {}) {
  const res = await fetch(base + pathname, {
    method,
    headers: { "X-Ui-Flow-Token": TOKEN, "X-CSRF-Token": csrf, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})), res };
}
const get = (p) => req("GET", p);
const post = (p, b, h) => req("POST", p, b, h);

function tinyPng() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]).toString("base64");
}

test("鉴权：新端点无 token 401；写操作无 CSRF 403", async () => {
  for (const [m, p] of [["GET", "/api/skills"], ["GET", "/api/features/console-demo/flow"], ["GET", "/api/features/console-demo/history"], ["POST", "/api/features/console-demo/jobs"], ["PUT", "/api/features/console-demo/docs/checklist.md"]]) {
    const res = await fetch(base + p, { method: m, headers: { "Content-Type": "application/json" }, body: m === "GET" ? undefined : "{}" });
    assert.equal(res.status, 401, `${m} ${p} 无 token 应 401`);
  }
  let r = await req("PUT", "/api/features/console-demo/docs/checklist.md", { content: "# x" }, { "X-CSRF-Token": "" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "CSRF_REQUIRED");
  r = await req("POST", "/api/features/console-demo/jobs", { action: "ready" }, { "X-CSRF-Token": "" });
  assert.equal(r.status, 403);
});

test("GET /api/skills：列出 6 个 allowlist skill", async () => {
  const r = await get("/api/skills");
  assert.equal(r.status, 200);
  const names = r.data.skills.map((s) => s.name);
  for (const n of ["brief-griller", "design-director", "brief-to-variants", "ui-audit-guidelines", "ui-gatekeeper", "api-integrator"]) assert.ok(names.includes(n), `缺少 ${n}`);
});

test("POST /api/features：创建 feature（slug/平台/重复校验），brief 写入请求平台", async () => {
  let r = await post("/api/features", { feature: "Bad_Slug" });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "INVALID_FEATURE");
  r = await post("/api/features", { feature: "new-feat", platforms: ["macos"] });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "PLATFORM_NOT_ENABLED");
  r = await post("/api/features", { feature: "console-demo" });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, "FEATURE_EXISTS");

  r = await post("/api/features", { feature: "created-demo", platforms: ["web"] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.feature, "created-demo");
  assert.equal(r.data.gate.state, "draft");
  assert.ok(r.data.brief.includes("## 1. Problem"));
  assert.ok(existsSync(path.join(root, "specs/created-demo/gate.json")));
  assert.ok(r.data.featureAdrs.length === 0);
});

test("PUT docs：brief/design/audit/checklist 保存并返回 lint/契约校验；非法 JSON 400", async () => {
  // 坏 brief：保存但 validation 失败
  let r = await req("PUT", "/api/features/created-demo/docs/brief.md", { content: "bad brief" });
  assert.equal(r.status, 200);
  assert.equal(r.data.saved, true);
  assert.equal(r.data.validation.ok, false);
  assert.ok(r.data.validation.errors.length > 0);
  // 好 brief
  r = await req("PUT", "/api/features/created-demo/docs/brief.md", { content: goodBrief("created-demo") });
  assert.equal(r.status, 200);
  assert.equal(r.data.validation.ok, true, JSON.stringify(r.data.validation));
  // design 坏 / 好
  r = await req("PUT", "/api/features/created-demo/docs/design-direction.md", { content: "# bad" });
  assert.equal(r.data.validation.ok, false);
  r = await req("PUT", "/api/features/created-demo/docs/design-direction.md", { content: readFileSync(path.join(root, "specs/created-demo/design-direction.md"), "utf8") });
  // 上面读到的是刚写入的 bad；重新写一份合格 design-direction
  await write(path.join(root, "src-design.md"), "skip");
  // 直接借 console-demo 的合格 design-direction 内容
  const goodDesign = readFileSync(path.join(root, "specs/console-demo/design-direction.md"), "utf8").replaceAll("console-demo", "created-demo");
  r = await req("PUT", "/api/features/created-demo/docs/design-direction.md", { content: goodDesign });
  assert.equal(r.data.validation.ok, true, JSON.stringify(r.data.validation));
  // checklist
  r = await req("PUT", "/api/features/created-demo/docs/checklist.md", { content: "# checklist\n- [ ] AC1\n" });
  assert.equal(r.data.validation.ok, true);
  // 非法 JSON audit → 400
  r = await req("PUT", "/api/features/created-demo/docs/audit-report.json", { content: "{bad json" });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "INVALID_JSON");
  // 不存在的 feature
  r = await req("PUT", "/api/features/no-such/docs/checklist.md", { content: "x" });
  assert.equal(r.status, 404);
});

test("previews 上传：仅 PNG base64、路径由服务端构造、变体/状态校验", async () => {
  // 非 PNG → 415
  let r = await post("/api/features/console-demo/previews", { platform: "web", variant: "V1", state: "success", data_base64: Buffer.from("not png").toString("base64") });
  assert.equal(r.status, 415);
  // 非法 state
  r = await post("/api/features/console-demo/previews", { platform: "web", variant: "V1", state: "nope", data_base64: tinyPng() });
  assert.equal(r.status, 400);
  // 不存在的变体
  r = await post("/api/features/console-demo/previews", { platform: "web", variant: "V9", state: "success", data_base64: tinyPng() });
  assert.equal(r.status, 400);
  // 合法 PNG
  r = await post("/api/features/console-demo/previews", { platform: "web", variant: "V1", state: "success", data_base64: tinyPng() });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.path, "specs/console-demo/previews/web/V1-success.png");
  assert.ok(existsSync(path.join(root, r.data.path)));
});

test("ADR accept（人工）：缺 confirm 403、Agent 名 403、非法编号 400、合法成功并同步索引", async () => {
  const url = "/api/features/console-demo/adr/accept";
  let r = await post(url, { id: "console-demo-0001", by: "张三" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "HUMAN_CONFIRM_REQUIRED");
  r = await post(url, { id: "console-demo-0001", by: "claude", confirm: "human-reviewed" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "AGENT_NAME_REJECTED");
  r = await post(url, { id: "bad-id", by: "张三", confirm: "human-reviewed" });
  assert.equal(r.status, 400);
  r = await post(url, { id: "console-demo-0099", by: "张三", confirm: "human-reviewed" });
  assert.equal(r.status, 404);
  r = await post(url, { id: "console-demo-0001", by: "张三", confirm: "human-reviewed" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.source, "web");
  const adrTxt = readFileSync(path.join(root, "docs/adr/console-demo-0001-ui-decisions.md"), "utf8");
  assert.ok(/^status: accepted$/m.test(adrTxt));
  assert.ok(/^deciders: \[张三\]$/m.test(adrTxt));
  const d = await get("/api/features/console-demo");
  assert.equal(d.data.featureAdrs[0].status, "accepted");
});

test("Jobs API：未知 action/skill 拒绝；skill Job 运行并进入 conversations/history/jobs；SSE 可读；env 无 token", async () => {
  let r = await post("/api/features/console-demo/jobs", { action: "shell", input: "id" });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "INVALID_ACTION");
  r = await post("/api/features/console-demo/jobs", { action: "skill", skill: "nope-skill" });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "SKILL_NOT_ALLOWED");
  r = await post("/api/features/console-demo/jobs", { action: "skill", skill: "brief-griller", input: "页面需求说明" });
  assert.equal(r.status, 202, JSON.stringify(r.data));
  const jobId = r.data.job.id;
  assert.equal(r.data.job.node, "brief");
  // 轮询到终态
  let job;
  for (let i = 0; i < 100; i++) {
    const poll = await get(`/api/jobs/${jobId}`);
    job = poll.data.job;
    if (["succeeded", "failed", "cancelled"].includes(job.status)) break;
    await new Promise((res) => setTimeout(res, 30));
  }
  assert.equal(job.status, "succeeded", JSON.stringify(job));
  assert.ok(job.messages[0].content.includes("页面需求说明"));
  assert.ok(job.messages[0].content.includes("不得执行人工动作"), "prompt 包含人工动作隔离约束");
  assert.ok(job.stdout.includes("stub-agent ok"));
  assert.ok(job.stdout.includes("envkeys=\n") || job.stdout.includes("envkeys=\r\n") || /envkeys=\s*$/m.test(job.stdout), `env 不应有 token/UI_FLOW 变量：${JSON.stringify(job.stdout)}`);
  assert.ok(!JSON.stringify(job).includes(TOKEN), "Job 快照不得包含会话 token");

  // jobs 列表 / conversations / history
  r = await get("/api/features/console-demo/jobs");
  assert.ok(r.data.jobs.some((j) => j.id === jobId));
  r = await get("/api/features/console-demo/conversations?node=brief");
  assert.ok(r.data.conversations.some((c) => c.jobId === jobId && c.messages.length === 2 && c.prompt.includes("brief-griller")));
  r = await get("/api/features/console-demo/history?node=brief");
  assert.ok(r.data.events.some((e) => e.ref === jobId && e.action === "run:brief-griller" && e.actor === "agent"));

  // SSE（已完成 job：立即返回 event: job 并结束）
  const sse = await fetch(`${base}/api/jobs/${jobId}/stream?token=${TOKEN}`);
  assert.equal(sse.status, 200);
  assert.ok(sse.headers.get("content-type").includes("text/event-stream"));
  const txt = await sse.text();
  assert.ok(txt.includes("event: job") && txt.includes('"jobId"'));

  // 持久化 runs 文件
  const persisted = JSON.parse(readFileSync(path.join(root, "specs/console-demo/runs/brief", `${jobId}.json`), "utf8"));
  assert.equal(persisted.node, "brief");
  assert.equal(persisted.messages.length, 2);
  assert.ok(!JSON.stringify(persisted).includes(TOKEN));
});

test("flow / history：节点状态、nextActions、审批/打回记录与回环", async () => {
  // console-demo：ui_ready + ADR accepted
  let r = await get("/api/features/console-demo/flow");
  assert.equal(r.status, 200);
  assert.equal(r.data.state, "ui_ready");
  assert.deepEqual(r.data.nodes.map((n) => n.id), ["brief", "design", "variants", "audit", "approval", "api"]);
  assert.equal(r.data.nodes.find((n) => n.id === "brief").status, "done");
  assert.equal(r.data.nodes.find((n) => n.id === "approval").status, "current");
  assert.equal(r.data.nodes.find((n) => n.id === "api").status, "pending");
  assert.equal(r.data.edges.length, 5);
  assert.equal(r.data.loops.length, 0);
  assert.ok(r.data.nextActions.some((a) => a.type === "human"));
  assert.equal(r.data.adrs[0].status, "accepted");

  // reject-flow：打回 → draft + 回环
  let rej = await post("/api/features/reject-flow/reject", { by: "李四", reason: "缺少错误态重试入口, 请重做", confirm: "human-reviewed" });
  assert.equal(rej.status, 200, JSON.stringify(rej.data));
  r = await get("/api/features/reject-flow/flow");
  assert.equal(r.data.state, "draft");
  assert.equal(r.data.nodes.find((n) => n.id === "variants").status, "current");
  assert.ok(r.data.loops.some((l) => l.from === "approval" && l.to === "variants"));
  assert.ok(r.data.nextActions.some((a) => a.skill === "brief-to-variants"));
  r = await get("/api/features/reject-flow/history?node=approval");
  assert.ok(r.data.events.some((e) => e.action === "reject" && e.actor === "human" && e.source === "web" && e.by === "李四" && e.detail.includes("错误态")));
  // flow 中 history 事件带时间
  assert.ok(r.data.events.every((e) => "at" in e));
});

test("approve + integrate：approve 仍人工 confirm；未审批 integrate 409；审批后 integrate 200 并落盘 api_integrated", async () => {
  // 未审批时（reject-flow draft）integrate 409
  let r = await post("/api/features/reject-flow/integrate", { integration: { fake: true } });
  assert.equal(r.status, 409);

  // approve 无 confirm 403
  r = await post("/api/features/console-demo/approve", { by: "张三", variant: "V1" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "HUMAN_CONFIRM_REQUIRED");
  r = await post("/api/features/console-demo/approve", { by: "张三", variant: "V1", confirm: "human-reviewed" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.state, "ui_approved");

  // 准备 integrate 所需文件
  for (const f of ["features/console-demo/api/index.ts"]) await write(path.join(root, f), "export {};\n");
  const intFile = await writeIntegration(root, "console-demo", ["features/console-demo/api/index.ts"]);
  const integration = JSON.parse(readFileSync(path.join(root, intFile), "utf8"));
  r = await post("/api/features/console-demo/integrate", { integration });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.state, "api_integrated");
  const flow = await get("/api/features/console-demo/flow");
  assert.equal(flow.data.state, "api_integrated");
  assert.equal(flow.data.nodes.find((n) => n.id === "api").status, "done");
  assert.equal(flow.data.nodes.find((n) => n.id === "approval").status, "done");

  // integrate 非法 payload → 400
  const r2 = await post("/api/features/console-demo/integrate", { integration: { bad: true } });
  assert.ok([400, 409].includes(r2.status), JSON.stringify(r2.data));

  // history 中 approve 事件包含人工与来源
  const hist = await get("/api/features/console-demo/history?node=approval");
  assert.ok(hist.data.events.some((e) => e.action === "approve" && e.actor === "human" && e.source === "web" && e.by === "张三"));
});
