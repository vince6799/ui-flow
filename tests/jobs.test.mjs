// M12.1 Job 执行器测试：allowlist、Agent adapter、env/日志脱敏、队列串行、超时、取消、持久化与历史。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { makeFixture, write, gate, writeVariants, writeDesignDirection, writeAuditReport, goodBrief, cleanup } from "./helpers/fixture.mjs";
import { createJobRunner, loadConversations, sanitizeText, childEnv, JobError } from "../scripts/lib/jobs.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { buildFlow, collectHistory } from "../scripts/lib/portal-data.mjs";

let root, cfg;
before(async () => {
  root = await makeFixture();
  cfg = await loadConfig(root);
  await write(path.join(root, "specs/jobs-demo/brief.md"), goodBrief("jobs-demo"));
  gate(["init", "--feature", "jobs-demo"], { root });
  await writeDesignDirection(root, "jobs-demo");
  await writeAuditReport(root, "jobs-demo", "V1");
  await writeVariants(root, "jobs-demo", { id: "V1", platform: "web" });
});
after(() => cleanup(root));

const nodeScript = (code) => [process.execPath, "-e", code, "{prompt}"];

test("allowlist：未知 action 与未枚举 skill 被拒绝（JobError 400）", async () => {
  const runner = createJobRunner({ root, cfg });
  await assert.rejects(runner.submit("jobs-demo", { action: "shell", input: "rm -rf /" }), (e) => e instanceof JobError && e.code === "INVALID_ACTION" && e.status === 400);
  await assert.rejects(runner.submit("jobs-demo", { action: "skill", skill: "../evil" }), (e) => e instanceof JobError && e.code === "SKILL_NOT_ALLOWED");
  await assert.rejects(runner.submit("jobs-demo", { action: "skill", skill: "not-a-skill" }), (e) => e.code === "SKILL_NOT_ALLOWED");
  await assert.rejects(runner.submit("jobs-demo", { action: "capture-run", platform: "tvos" }), (e) => e.code === "INVALID_PLATFORM");
});

test("Agent adapter：运行 skill Job，prompt=SKILL.md+输入，会话持久化并可在历史/对话中读到；env 不继承敏感变量", async () => {
  process.env.X_UI_FLOW_TEST_SECRET = "super-secret-value-123";
  const runner = createJobRunner({
    root,
    cfg,
    secrets: ["SECRETTOKEN_ABC"],
    agentRunner: nodeScript(
      "const fs=require('fs'); fs.writeFileSync('agent-ran.txt','ok'); console.log('mock-agent len=' + process.argv[1].length); console.log('token=SECRETTOKEN_ABC'); console.log('secretEnv=' + (process.env.X_UI_FLOW_TEST_SECRET || 'none'));",
    ),
  });
  const job = await runner.submit("jobs-demo", { action: "skill", skill: "brief-griller", input: "做一个订单列表" });
  assert.equal(job.node, "brief");
  assert.equal(job.status, "queued");
  const done = await runner.wait(job.id);
  assert.equal(done.status, "succeeded", JSON.stringify(done));
  assert.equal(done.exitCode, 0);
  assert.equal(done.actor, "agent");
  assert.equal(done.source, "web");
  assert.equal(done.node, "brief");
  assert.equal(done.messages.length, 2);
  assert.equal(done.messages[0].role, "user");
  assert.ok(done.messages[0].content.includes("brief-griller") && done.messages[0].content.includes("做一个订单列表"), "prompt 含 SKILL.md 与用户输入");
  assert.equal(done.messages[1].role, "assistant");
  assert.ok(done.messages[1].content.includes("mock-agent len="));
  assert.ok(!done.stdout.includes("SECRETTOKEN_ABC"), "显式 secrets 必须脱敏");
  assert.ok(done.stdout.includes("token=***"), done.stdout);
  assert.ok(done.stdout.includes("secretEnv=none"), "子进程 env 白名单不继承自定义敏感变量");
  assert.equal(readFileSync(path.join(root, "agent-ran.txt"), "utf8"), "ok", "agentRunner 在仓库 cwd 执行");

  // 持久化 runs/<node>/<jobId>.json
  const persisted = JSON.parse(readFileSync(path.join(root, "specs/jobs-demo/runs/brief", `${job.id}.json`), "utf8"));
  assert.equal(persisted.jobId, job.id);
  assert.equal(persisted.node, "brief");
  assert.equal(persisted.skill, "brief-griller");
  assert.equal(persisted.status, "succeeded");
  assert.ok(!JSON.stringify(persisted).includes("SECRETTOKEN_ABC"));
  assert.ok(persisted.messages[0].content.includes("brief-griller"));

  // 会话历史 & 操作历史聚合
  const convs = await loadConversations(root, "jobs-demo", { node: "brief" });
  assert.ok(convs.some((c) => c.jobId === job.id && c.messages.length === 2));
  const hist = await collectHistory(root, cfg, "jobs-demo", JSON.parse(readFileSync(path.join(root, "specs/jobs-demo/gate.json"), "utf8")), { node: "brief" });
  assert.ok(hist.events.some((e) => e.ref === job.id && e.action === "run:brief-griller" && e.actor === "agent" && e.source === "web"), JSON.stringify(hist.events));
  delete process.env.X_UI_FLOW_TEST_SECRET;
});

test("确定性动作 ready：通过 Job 执行 gate ready，状态变 ui_ready；flow 节点状态更新", async () => {
  const runner = createJobRunner({ root, cfg });
  const job = await runner.submit("jobs-demo", { action: "ready" });
  const done = await runner.wait(job.id);
  assert.equal(done.status, "succeeded", JSON.stringify(done));
  const g = JSON.parse(readFileSync(path.join(root, "specs/jobs-demo/gate.json"), "utf8"));
  assert.equal(g.state, "ui_ready");
  const flow = await buildFlow(root, cfg, "jobs-demo", g, { jobs: runner.list({ feature: "jobs-demo" }) });
  assert.equal(flow.state, "ui_ready");
  assert.ok(flow.nodes.find((n) => n.id === "variants").status === "done");
  assert.equal(flow.nodes.find((n) => n.id === "approval").status, "current");
  assert.ok(flow.nextActions.some((a) => a.type === "human"));
});

test("每 feature 队列串行：两个 skill Job 顺序执行（end1 在 start2 之前）", async () => {
  const runner = createJobRunner({
    root,
    cfg,
    agentRunner: nodeScript("const fs=require('fs'); fs.appendFileSync('order.log','start\\n'); setTimeout(()=>{fs.appendFileSync('order.log','end\\n');}, 250);"),
  });
  const a = await runner.submit("jobs-demo", { action: "skill", skill: "design-director", input: "一" });
  const b = await runner.submit("jobs-demo", { action: "skill", skill: "design-director", input: "二" });
  const [ra, rb] = await Promise.all([runner.wait(a.id), runner.wait(b.id)]);
  assert.equal(ra.status, "succeeded");
  assert.equal(rb.status, "succeeded");
  assert.equal(readFileSync(path.join(root, "order.log"), "utf8"), "start\nend\nstart\nend\n");
  assert.ok(ra.endedAt <= rb.startedAt, "第二个 Job 必须在第一个结束后开始");
});

test("取消与超时：running 中 cancel → cancelled；超时 → failed(timeout)", async () => {
  const runner = createJobRunner({ root, cfg, agentRunner: nodeScript("setInterval(()=>{}, 1000);") });
  const job = await runner.submit("jobs-demo", { action: "skill", skill: "design-director", input: "long" });
  for (let i = 0; i < 50; i++) {
    if (runner.get(job.id).status === "running") break;
    await new Promise((r) => setTimeout(r, 40));
  }
  const cancelled = runner.cancel(job.id);
  assert.ok(["cancelled", "running"].includes(cancelled.status));
  const done = await runner.wait(job.id);
  assert.equal(done.status, "cancelled");
  assert.ok(done.error.includes("cancelled"), JSON.stringify(done));

  const runner2 = createJobRunner({ root, cfg, timeoutMs: 250, agentRunner: nodeScript("setInterval(()=>{}, 1000);") });
  const j2 = await runner2.submit("jobs-demo", { action: "skill", skill: "design-director", input: "slow" });
  const d2 = await runner2.wait(j2.id);
  assert.equal(d2.status, "failed");
  assert.ok(d2.error.includes("timeout"), JSON.stringify(d2));
});

test("sanitizeText / childEnv 单元行为", () => {
  assert.equal(sanitizeText("token=abc12345 secret:xyz", ["abc12345"]), "token=*** secret:***");
  assert.ok(sanitizeText("Authorization: Bearer foo") .includes("Authorization: ***"));
  const env = childEnv({ PATH: "/bin", X_UI_FLOW_TOKEN: "t", SECRET_KEY: "s", HOME: "/h" });
  assert.equal(env.PATH, "/bin");
  assert.equal(env.HOME, "/h");
  assert.equal(env.X_UI_FLOW_TOKEN, undefined);
  assert.equal(env.SECRET_KEY, undefined);
});

test("capture-run Job（previewCommand）真实执行并产出四态截图", async () => {
  // 子进程 CLI 读取仓库 ui-flow.config.json，因此写入 previewCommand
  const cfgFile = path.join(root, "ui-flow.config.json");
  const saved = readFileSync(cfgFile, "utf8");
  const raw = JSON.parse(saved);
  raw.platforms.web.previewCommand = [process.execPath, "-e", "require('fs').writeFileSync(process.argv[1], 'png-job')", "{outFile}"];
  await write(cfgFile, JSON.stringify(raw, null, 2));
  try {
    await rm(path.join(root, "specs/jobs-demo/previews/web"), { recursive: true, force: true });
    const runner = createJobRunner({ root, cfg, agentRunner: null });
    const job = await runner.submit("jobs-demo", { action: "capture-run" });
    const done = await runner.wait(job.id);
    assert.equal(done.status, "succeeded", JSON.stringify(done));
    const p = path.join(root, "specs/jobs-demo/previews/web/V1-success.png");
    assert.ok(existsSync(p), "capture-run 应生成四态截图文件");
    assert.equal(readFileSync(p, "utf8"), "png-job");
  } finally {
    await write(cfgFile, saved);
  }
});
