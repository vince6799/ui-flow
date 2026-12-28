import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { makeFixture, gate, write, writeVariants, writeIntegration, writeDesignDirection, writeAuditReport, goodBrief, cleanup } from "./helpers/fixture.mjs";

let root;
before(async () => {
  root = await makeFixture();
});
after(() => cleanup(root));

test("init 生成 gate.json + brief 模板；模板 lint 失败是预期", () => {
  let r = gate(["init", "--feature", "orders"], { root });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(path.join(root, "specs/orders/gate.json")));
  assert.ok(existsSync(path.join(root, "specs/orders/brief.md")));
  r = gate(["init", "--feature", "orders"], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("--force"));
});

test("ready 前置：brief 必须 ready 且 lint 通过、截图必须存在", async () => {
  const variants = await writeVariants(root, "orders");
  let r = gate(["ready", "--feature", "orders", "--variants", variants], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("brief.md"), r.stderr);

  await write(path.join(root, "specs/orders/brief.md"), goodBrief("orders").replace("status: ready", "status: grilling"));
  r = gate(["ready", "--feature", "orders", "--variants", variants], { root });
  assert.ok(r.stderr.includes("status=grilling"), r.stderr);

  await write(path.join(root, "specs/orders/brief.md"), goodBrief("orders"));
  await (await import("node:fs/promises")).rm(path.join(root, "specs/orders/previews/web/V1-error.png"));
  r = gate(["ready", "--feature", "orders", "--variants", variants], { root });
  assert.ok(r.stderr.includes("error 截图"), r.stderr);
});

test("完整 CLI 流程：ready → approve（需人工确认）→ integrate → reject --purge", async () => {
  await writeVariants(root, "orders");
  await writeDesignDirection(root, "orders");
  await writeAuditReport(root, "orders", "V1");
  let r = gate(["ready", "--feature", "orders", "--variants", "specs/orders/variants.json"], { root });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(path.join(root, "specs/orders/gate.json"), "utf8")).state, "ui_ready");

  // 非人工：没有 TTY 也没有 UI_FLOW_HUMAN_CONFIRM → 拒绝
  r = gate(["approve", "--feature", "orders", "--by", "张三", "--variant", "V1"], { root, env: { UI_FLOW_HUMAN_CONFIRM: "" } });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("必须由人工执行"), r.stderr);

  // Agent 名字
  r = gate(["approve", "--feature", "orders", "--by", "claude", "--variant", "V1"], { root, env: { UI_FLOW_HUMAN_CONFIRM: "yes" } });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("AGENT_NAME_REJECTED"), r.stderr);

  // 人工确认后通过
  const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };
  r = gate(["approve", "--feature", "orders", "--by", "张三", "--variant", "V1"], { root, ...HUMAN });
  assert.equal(r.status, 0, r.stderr);
  const g1 = JSON.parse(readFileSync(path.join(root, "specs/orders/gate.json"), "utf8"));
  assert.equal(g1.ui_approved, true);
  assert.equal(g1.approvals[0].by, "张三");

  // assert-api-allowed 放行；重复 approve 非法
  assert.equal(gate(["assert-api-allowed", "--feature", "orders"], { root }).status, 0);
  assert.notEqual(gate(["approve", "--feature", "orders", "--by", "张三", "--variant", "V1"], { root, ...HUMAN }).status, 0);

  // integrate
  const integration = await writeIntegration(root, "orders", ["features/orders/api/client.ts", "features/orders/api/index.ts"]);
  r = gate(["integrate", "--feature", "orders", "--integration", integration], { root });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(path.join(root, "specs/orders/gate.json"), "utf8")).state, "api_integrated");

  // validate / status
  assert.equal(gate(["validate", "--all"], { root }).status, 0);
  const st = gate(["status", "--feature", "orders"], { root });
  assert.ok(st.stdout.includes("state:           api_integrated"));

  // reject --purge：状态回退 + 删除 api 产物
  r = gate(["reject", "--feature", "orders", "--by", "张三", "--reason", "接口缺少 owner 字段，列无法渲染", "--purge"], { root, ...HUMAN });
  assert.equal(r.status, 0, r.stderr);
  const g2 = JSON.parse(readFileSync(path.join(root, "specs/orders/gate.json"), "utf8"));
  assert.equal(g2.state, "draft");
  assert.equal(g2.ui_approved, false);
  assert.equal(g2.api_integration, null);
  assert.ok(!existsSync(path.join(root, "features/orders/api/client.ts")));
  assert.ok(!existsSync(path.join(root, "features/orders/api/index.ts")));

  // 未审批时 assert-api-allowed 阻断
  r = gate(["assert-api-allowed", "--feature", "orders"], { root });
  assert.equal(r.status, 3);
  assert.ok(r.stderr.includes("门禁阻断"));
});

test("打回后新变体必须用新 ID；V2 走完流程", async () => {
  await writeVariants(root, "orders", { id: "V1" });
  let r = gate(["ready", "--feature", "orders", "--variants", "specs/orders/variants.json"], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("DUPLICATE_VARIANT"), r.stderr);

  await writeVariants(root, "orders", { id: "V2" });
  await writeDesignDirection(root, "orders");
  r = gate(["ready", "--feature", "orders", "--variants", "specs/orders/variants.json"], { root });
  assert.equal(r.status, 0, r.stderr);
  const g = JSON.parse(readFileSync(path.join(root, "specs/orders/gate.json"), "utf8"));
  assert.deepEqual(g.variants.map((v) => v.id), ["V1", "V2"]);
});
