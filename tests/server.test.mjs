// M10 Server Web 页面测试：API 鉴权、审批防绕过、阻塞项 waiver、purge、并发串行化、与 CLI 结果一致、零依赖。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createServer } from "../scripts/server.mjs";
import { makeFixture, write, gate, writeVariants, writeDesignDirection, writeAuditReport, writeIntegration, goodBrief, goodAuditReport, cleanup } from "./helpers/fixture.mjs";

const TOKEN = "test-session-token-abc123";
const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };
let root, server, base, csrf;

async function prepReady(feature, { platforms = ["web"], auditOverrides = null } = {}) {
  const variant = platforms.map((platform, i) => `V${i + 1}`).join(",");
  void variant;
  for (let i = 0; i < platforms.length; i++) {
    const id = `V${i + 1}`;
    await writeVariants(root, feature, { id, platform: platforms[i], append: i > 0 });
  }
  await write(path.join(root, `specs/${feature}/brief.md`), goodBrief(feature, { platforms }));
  gate(["init", "--feature", feature], { root });
  // 覆盖 gate platforms（若多平台）
  if (platforms.length > 1) {
    const gp = path.join(root, `specs/${feature}/gate.json`);
    const g = JSON.parse(readFileSync(gp, "utf8"));
    g.platforms = platforms;
    await write(gp, JSON.stringify(g, null, 2));
  }
  await writeDesignDirection(root, feature);
  const audit = goodAuditReport(feature, "V1");
  if (auditOverrides) Object.assign(audit, auditOverrides);
  await writeAuditReport(root, feature, "V1", audit);
  const r = gate(["ready", "--feature", feature, "--variants", `specs/${feature}/variants.json`], { root });
  assert.equal(r.status, 0, r.stderr);
}

before(async () => {
  root = await makeFixture();
  await prepReady("portal-demo"); // 用于浏览/审批主流程
  await prepReady("cli-demo"); // CLI approve 对照
  await prepReady("blocker-demo", {
    auditOverrides: {
      checks: [
        { rule: "alignment", status: "pass", note: "" },
        { rule: "numbers", status: "pass", note: "" },
        { rule: "states", status: "fail", note: "缺无权限态" },
        { rule: "copy", status: "pass", note: "" },
        { rule: "contrast", status: "pass", note: "" },
        { rule: "a11y", status: "pass", note: "" },
        { rule: "motion", status: "na", note: "无过渡" },
        { rule: "density", status: "pass", note: "" },
        { rule: "forbidden:1", status: "pass", note: "" },
        { rule: "forbidden:2", status: "pass", note: "" },
        { rule: "forbidden:3", status: "pass", note: "" },
      ],
      items: [{ id: "A1", category: "states", severity: "blocker", testid: "dt-table", evidence: "specs/blocker-demo/previews/web/V1-error.png", finding: "403 未区分无权限", suggestion: "增加 forbidden 态" }],
      blocker_count: 1,
    },
  });
  await prepReady("reject-demo");
  await prepReady("conc-demo");
  // purge-demo：ready → CLI approve → CLI integrate（有 api 产物）
  await prepReady("purge-demo", { auditOverrides: { items: [], blocker_count: 0 } });
  assert.equal(gate(["approve", "--feature", "purge-demo", "--by", "张三", "--variant", "V1"], { root, ...HUMAN }).status, 0);
  const integ = await writeIntegration(root, "purge-demo", ["features/purge-demo/api/client.ts", "features/purge-demo/api/index.ts"]);
  assert.equal(gate(["integrate", "--feature", "purge-demo", "--integration", integ], { root }).status, 0);

  server = createServer({ root, token: TOKEN });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  base = `http://127.0.0.1:${addr.port}`;
  const s = await fetch(`${base}/api/session`, { headers: { "X-Ui-Flow-Token": TOKEN } });
  assert.equal(s.status, 200);
  csrf = (await s.json()).csrf;
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (root) await cleanup(root);
});

async function post(pathname, body, headers = {}) {
  const res = await fetch(base + pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Ui-Flow-Token": TOKEN, "X-CSRF-Token": csrf, ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

test("静态页面可访问（无需 token）且无外部依赖", async () => {
  let r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  assert.ok(r.headers.get("content-type").includes("text/html"));
  const html = await r.text();
  assert.ok(html.includes("ui-flow 工作流门户") && html.includes("/app.js"));
  r = await fetch(`${base}/app.js`);
  assert.equal(r.status, 200);
  const js = await r.text();
  assert.ok(js.includes("human-reviewed") && js.includes("/api/features") && js.includes("X-CSRF-Token"));
  assert.ok(js.includes("本地预览") && js.includes("renderChecklistCard") && js.includes("checklist-item"), "页面含本地预览链接与 checklist 逐项展示");
  assert.ok(js.includes("draft 状态不可 approve 或 reject") && js.includes("gate.state === \"draft\""), "draft 态禁用审批并给出提示");
  assert.ok(js.includes("API 阶段已解锁") && js.includes("api-integrator") && js.includes("审批记录") && js.includes("打回记录"), "ui_approved 后给出下一步指引并展示审批/打回记录");
  r = await fetch(`${base}/styles.css`);
  assert.equal(r.status, 200);
  // 零新增依赖：package.json 无 dependencies；server.mjs 只 import node:* 与本地模块
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.dependencies, undefined);
  const src = readFileSync("scripts/server.mjs", "utf8");
  for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
    assert.ok(m[1].startsWith("node:") || m[1].startsWith("./"), `server.mjs 引入非内置模块：${m[1]}`);
  }
});

test("API 鉴权：无/错 token 401；会话返回 csrf；features 列表与详情可用；预览需 token 且防路径穿越", async () => {
  for (const pathname of ["/api/session", "/api/features", "/api/features/portal-demo"]) {
    let r = await fetch(base + pathname);
    assert.equal(r.status, 401, `${pathname} 无 token 应 401`);
    r = await fetch(base + pathname, { headers: { "X-Ui-Flow-Token": "wrong" } });
    assert.equal(r.status, 401);
  }
  // Bearer 同样有效
  let r = await fetch(`${base}/api/features`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  assert.equal(r.status, 200);
  const list = await r.json();
  assert.ok(list.features.some((f) => f.feature === "portal-demo" && f.state === "ui_ready"));
  assert.ok(!JSON.stringify(list).includes(TOKEN), "响应不得泄露 token");

  r = await fetch(`${base}/api/session`, { headers: { "X-Ui-Flow-Token": TOKEN } });
  const session = await r.json();
  assert.ok(session.csrf && session.csrf !== TOKEN);

  r = await fetch(`${base}/api/features/portal-demo`, { headers: { "X-Ui-Flow-Token": TOKEN } });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.feature, "portal-demo");
  assert.ok(d.brief.includes("## 1. Problem"));
  assert.ok(d.designDirection.includes("## 1. Tone Keywords"));
  assert.ok(d.auditReport && d.auditReport.blocker_count === 0);
  assert.equal(d.variants.length, 1);
  assert.deepEqual(Object.keys(d.variants[0].previewUrls).sort(), ["empty", "error", "loading", "success"]);
  assert.equal(d.variants[0].local_preview_base, "http://127.0.0.1:5173/?state={state}");
  assert.ok(d.checklist.includes("checklist") || d.checklist.length > 0);
  assert.ok(d.variants[0].previews_exist.success);
  assert.equal(d.checks.brief.ok, true);
  assert.equal(d.checks.design_direction.ok, true);
  assert.equal(d.checks.audit_report.ok, true);

  // 预览图片：需 token；用 query 可用
  const imgUrl = d.variants[0].previewUrls.success;
  r = await fetch(base + imgUrl);
  assert.equal(r.status, 401);
  r = await fetch(`${base}${imgUrl}?token=${TOKEN}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  // 路径穿越
  r = await fetch(`${base}/previews/portal-demo/..%2F..%2Fgate.json?token=${TOKEN}`);
  assert.ok([403, 404, 415].includes(r.status), `穿越应被拒绝：${r.status}`);
  // 未知 API 404
  r = await fetch(`${base}/api/nope`, { headers: { "X-Ui-Flow-Token": TOKEN } });
  assert.equal(r.status, 404);
  r = await fetch(`${base}/api/features/no-such-feature`, { headers: { "X-Ui-Flow-Token": TOKEN } });
  assert.equal(r.status, 404);
});

test("审批防绕过：缺 CSRF 403、跨源 403、缺人工确认 403、Agent 名 403；合法 approve 写入 source=web 与 CLI 字段一致", async () => {
  const url = "/api/features/portal-demo/approve";
  const good = { by: "张三", variant: "V1", confirm: "human-reviewed" };

  // 无 CSRF
  let r = await post(url, good, { "X-CSRF-Token": "" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "CSRF_REQUIRED");
  // 跨源
  r = await post(url, good, { Origin: "http://evil.example" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "BAD_ORIGIN");
  // 缺人工确认字段
  r = await post(url, { by: "张三", variant: "V1" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "HUMAN_CONFIRM_REQUIRED");
  // Agent 名
  r = await post(url, { ...good, by: "claude" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "AGENT_NAME_REJECTED");
  // 缺姓名
  r = await post(url, { variant: "V1", confirm: "human-reviewed" });
  assert.equal(r.status, 400);
  // 不存在的变体
  r = await post(url, { ...good, variant: "V9" });
  assert.equal(r.status, 404);

  // 合法 approve
  r = await post(url, good);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.state, "ui_approved");
  assert.equal(r.data.ui_approved, true);
  assert.equal(r.data.approved_variant, "V1");
  const gWeb = JSON.parse(readFileSync(path.join(root, "specs/portal-demo/gate.json"), "utf8"));
  assert.equal(gWeb.state, "ui_approved");
  const a = gWeb.approvals[0];
  assert.equal(a.by, "张三");
  assert.equal(a.role, "human");
  assert.equal(a.platform, "web");
  assert.equal(a.source, "web");
  assert.equal(gWeb.history.at(-1).event, "approve");

  // 与 CLI approve 结果字段一致（同一状态机）：只比较非身份/时间字段
  assert.equal(gate(["approve", "--feature", "cli-demo", "--by", "李四", "--variant", "V1"], { root, ...HUMAN }).status, 0);
  const gCli = JSON.parse(readFileSync(path.join(root, "specs/cli-demo/gate.json"), "utf8"));
  const pick = (o) => ({ role: o.role, variant_id: o.variant_id, platform: o.platform, checklist_ref: String(o.checklist_ref).replace(/^specs\/[^/]+\//, "specs/<f>/"), audit_waiver: o.audit_waiver });
  assert.deepEqual(pick(gWeb.approvals[0]), pick(gCli.approvals[0]));
  assert.equal(gCli.approvals[0].source, "cli");
  assert.deepEqual(Object.keys(gWeb.approvals[0]).sort(), Object.keys(gCli.approvals[0]).sort());
  assert.deepEqual(Object.keys(gWeb.history.at(-1)).sort(), Object.keys(gCli.history.at(-1)).sort());
});

test("有 blocker：无 waiver 400、过短 400、合法 waiver 200 且写入 audit_waiver", async () => {
  const url = "/api/features/blocker-demo/approve";
  let r = await post(url, { by: "张三", variant: "V1", confirm: "human-reviewed" });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "AUDIT_BLOCKERS");
  assert.ok(r.data.error.includes("阻塞项") && r.data.error.includes("--waive-audit"));

  r = await post(url, { by: "张三", variant: "V1", confirm: "human-reviewed", waive_audit: "太短" });
  assert.equal(r.status, 400);
  assert.ok(r.data.code === "WAIVER_REASON_TOO_SHORT" || r.data.error.includes("至少 8 个字"), JSON.stringify(r.data));

  r = await post(url, { by: "张三", variant: "V1", confirm: "human-reviewed", waive_audit: "无权限态下周补，先合并主流程" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const g = JSON.parse(readFileSync(path.join(root, "specs/blocker-demo/gate.json"), "utf8"));
  assert.equal(g.approvals[0].audit_waiver.reason, "无权限态下周补，先合并主流程");
  assert.equal(g.approvals[0].source, "web");
});

test("reject：缺确认 403、原因过短 400、合法 reject + purge 删除 api 产物并回退状态", async () => {
  // 缺确认
  let r = await post("/api/features/reject-demo/reject", { by: "张三", reason: "原因足够长足够长" });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "HUMAN_CONFIRM_REQUIRED");
  // 原因过短
  r = await post("/api/features/reject-demo/reject", { by: "张三", reason: "短", confirm: "human-reviewed" });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "REASON_TOO_SHORT");
  // 合法 reject
  r = await post("/api/features/reject-demo/reject", { by: "张三", reason: "错误态缺少重试入口", confirm: "human-reviewed" });
  assert.equal(r.status, 200);
  assert.equal(r.data.state, "draft");
  const g = JSON.parse(readFileSync(path.join(root, "specs/reject-demo/gate.json"), "utf8"));
  assert.equal(g.ui_approved, false);
  assert.equal(g.rejections[0].source, "web");

  // purge-demo（api_integrated）打回 + purge
  assert.ok(existsSync(path.join(root, "features/purge-demo/api/client.ts")));
  r = await post("/api/features/purge-demo/reject", { by: "张三", reason: "接口缺少 owner 字段，列无法渲染", confirm: "human-reviewed", purge: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.state, "draft");
  assert.equal(r.data.purged, 2);
  assert.ok(!existsSync(path.join(root, "features/purge-demo/api/client.ts")));
  assert.ok(!existsSync(path.join(root, "features/purge-demo/api/index.ts")));
  const gp = JSON.parse(readFileSync(path.join(root, "specs/purge-demo/gate.json"), "utf8"));
  assert.equal(gp.ui_approved, false);
  assert.equal(gp.api_integration, null);
  assert.equal(gp.rejections[0].source, "web");

  // purge 只允许 api/ 路径：客户端不能通过文件字段指定任意路径（接口不接受 files 参数）
  r = await post("/api/features/purge-demo/reject", { by: "张三", reason: "再次确认当前已是 draft 状态", confirm: "human-reviewed" });
  assert.equal(r.status, 409);
});

test("并发 approve 串行化：两个同时提交仅一个成功，另一个 409，history 无重复 approve", async () => {
  const url = "/api/features/conc-demo/approve";
  const body = { by: "张三", variant: "V1", confirm: "human-reviewed" };
  const [a, b] = await Promise.all([post(url, body), post(url, body)]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409], JSON.stringify([a.data, b.data]));
  const g = JSON.parse(readFileSync(path.join(root, "specs/conc-demo/gate.json"), "utf8"));
  assert.equal(g.state, "ui_approved");
  assert.equal(g.approvals.length, 1);
  assert.equal(g.history.filter((h) => h.event === "approve").length, 1);
});
