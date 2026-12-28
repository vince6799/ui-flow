// 工作流 Feature ADR 测试：feature 开发流程遵循 ADR
//   ready 需存在 docs/adr/<feature>-NNNN-*.md（Proposed 即可）
//   approve / integrate 需该 feature 的所有 ADR 为 accepted（人工 accept，Agent 不可）
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeFixture, write, gate, check, writeVariants, writeDesignDirection, writeAuditReport, writeIntegration, writeFeatureAdr, goodBrief, cleanup } from "./helpers/fixture.mjs";
import { checkFeatureAdrGate } from "../scripts/lib/adr.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };
let root;
before(async () => { root = await makeFixture(); });
after(() => cleanup(root));

function adrCli(args, env = {}) {
  return spawnSync(process.execPath, [path.join(REPO, "scripts/check-adr.mjs"), "--root", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, UI_FLOW_HUMAN_CONFIRM: "", ...env },
  });
}

async function prepFeature(feature, { adr = "none" } = {}) {
  await write(path.join(root, `specs/${feature}/brief.md`), goodBrief(feature));
  assert.equal(gate(["init", "--feature", feature], { root }).status, 0);
  await writeDesignDirection(root, feature);
  await writeAuditReport(root, feature, "V1");
  await writeVariants(root, feature, { id: "V1", platform: "web", adr });
  return `specs/${feature}/variants.json`;
}

test("ready 要求 feature ADR 存在（docs/adr/<feature>-NNNN-*.md，proposed 即可）", async () => {
  const variants = await prepFeature("wf-ready");
  let r = gate(["ready", "--feature", "wf-ready", "--variants", variants], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("feature wf-ready 缺少 ADR"), r.stderr);
  assert.ok(r.stderr.includes("docs/adr/wf-ready-NNNN-"), r.stderr);

  // 其他 feature 前缀的 ADR 不算数（精确匹配 feature 名）
  await writeFeatureAdr(root, "wf-ready-extra", { id: "wf-ready-extra-0001", status: "proposed" });
  const g = await checkFeatureAdrGate(root, "wf-ready", { stage: "ready" });
  assert.equal(g.ok, false, "wf-ready-extra-0001 不应满足 wf-ready");

  // 写 proposed ADR → ready 通过
  await writeFeatureAdr(root, "wf-ready", { id: "wf-ready-0001", status: "proposed" });
  r = gate(["ready", "--feature", "wf-ready", "--variants", variants], { root });
  assert.equal(r.status, 0, r.stderr);
});

test("approve 要求 feature ADR 全部 accepted；人工 --accept 后通过（Agent 名/非 TTY/非 proposed 被拒）", async () => {
  const variants = await prepFeature("wf-approve", { adr: "proposed" });
  assert.equal(gate(["ready", "--feature", "wf-approve", "--variants", variants], { root }).status, 0);

  // proposed → approve 被拒，提示 accept 命令
  let r = gate(["approve", "--feature", "wf-approve", "--by", "张三", "--variant", "V1"], { root, ...HUMAN });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("FEATURE_ADR_NOT_ACCEPTED"), r.stderr);
  assert.ok(r.stderr.includes("wf-approve-0001(proposed)"), r.stderr);
  assert.ok(r.stderr.includes("check-adr.mjs --accept"), r.stderr);

  // accept：Agent 名被拒
  let a = adrCli(["--accept", "wf-approve-0001", "--by", "claude"], HUMAN.env);
  assert.notEqual(a.status, 0);
  assert.ok(a.stderr.includes("AGENT_NAME_REJECTED"), a.stderr);
  // 非 TTY 且无 UI_FLOW_HUMAN_CONFIRM → 必须有 TTY 确认
  a = adrCli(["--accept", "wf-approve-0001", "--by", "张三"]);
  assert.notEqual(a.status, 0);
  assert.ok(a.stderr.includes("必须由人工执行"), a.stderr);
  // 缺 --by
  a = adrCli(["--accept", "wf-approve-0001"], HUMAN.env);
  assert.notEqual(a.status, 0);
  assert.ok(a.stderr.includes("--by"), a.stderr);
  // 不存在的 ADR
  a = adrCli(["--accept", "wf-approve-0099", "--by", "张三"], HUMAN.env);
  assert.notEqual(a.status, 0);
  assert.ok(a.stderr.includes("ADR_NOT_FOUND"), a.stderr);

  // 合法人工 accept
  a = adrCli(["--accept", "wf-approve-0001", "--by", "张三"], HUMAN.env);
  assert.equal(a.status, 0, a.stderr);
  assert.ok(a.stdout.includes("wf-approve-0001 → accepted"), a.stdout);
  const adrText = readFileSync(path.join(root, "docs/adr/wf-approve-0001-ui-decisions.md"), "utf8");
  assert.ok(/^status: accepted$/m.test(adrText));
  assert.ok(/^deciders: \[张三\]$/m.test(adrText));
  // 索引已同步
  const readme = readFileSync(path.join(root, "docs/adr/README.md"), "utf8");
  assert.ok(readme.includes("| wf-approve-0001 |"), readme);
  const cli = adrCli([]);
  assert.equal(cli.status, 0, cli.stderr);

  // 再次 accept（已 accepted）→ 拒绝
  a = adrCli(["--accept", "wf-approve-0001", "--by", "张三"], HUMAN.env);
  assert.notEqual(a.status, 0);
  assert.ok(a.stderr.includes("ADR_NOT_PROPOSED"), a.stderr);

  // 现在 approve 通过
  r = gate(["approve", "--feature", "wf-approve", "--by", "张三", "--variant", "V1"], { root, ...HUMAN });
  assert.equal(r.status, 0, r.stderr);
});

test("integrate 要求该 feature 所有 ADR 均 accepted（审批后新增 proposed ADR 会阻断）", async () => {
  await prepFeature("wf-integrate", { adr: "accepted" });
  const variants = "specs/wf-integrate/variants.json";
  assert.equal(gate(["ready", "--feature", "wf-integrate", "--variants", variants], { root }).status, 0);
  assert.equal(gate(["approve", "--feature", "wf-integrate", "--by", "张三", "--variant", "V1"], { root, ...HUMAN }).status, 0);

  // 审批后新增第二篇 proposed ADR（API 集成决策）
  await writeFeatureAdr(root, "wf-integrate", { id: "wf-integrate-0002", status: "proposed" });
  const integ = await writeIntegration(root, "wf-integrate", ["features/wf-integrate/api/index.ts"]);
  let r = gate(["integrate", "--feature", "wf-integrate", "--integration", integ], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("FEATURE_ADR") || r.stderr.includes("accepted"), r.stderr);
  assert.ok(r.stderr.includes("wf-integrate-0002(proposed)"), r.stderr);

  // 人工 accept 后 integrate 成功
  assert.equal(adrCli(["--accept", "wf-integrate-0002", "--by", "李四"], HUMAN.env).status, 0);
  r = gate(["integrate", "--feature", "wf-integrate", "--integration", integ], { root });
  assert.equal(r.status, 0, r.stderr);
  const g = JSON.parse(readFileSync(path.join(root, "specs/wf-integrate/gate.json"), "utf8"));
  assert.equal(g.state, "api_integrated");
});

test("ui-flow-check 的 adr 步骤检查 feature ADR：ui_ready 缺 ADR 失败；ui_approved 有 proposed ADR 失败", async () => {
  const skip = "brief,gate,imports,tiers,platforms,tokens,init,scope,outputs,tokens,boundaries";
  // ready 但无 ADR
  const variants = await prepFeature("wf-check-none", { adr: "none" });
  // 手工把 feature 推到 ui_ready：临时提供 proposed ADR → ready → 删掉 ADR
  await writeFeatureAdr(root, "wf-check-none", { id: "wf-check-none-0001", status: "proposed" });
  assert.equal(gate(["ready", "--feature", "wf-check-none", "--variants", variants], { root }).status, 0);
  await rm(path.join(root, "docs/adr/wf-check-none-0001-ui-decisions.md"));
  const { syncAdrIndex } = await import("../scripts/lib/adr.mjs");
  await syncAdrIndex(root);
  let c = check(["--skip", skip], { root });
  assert.equal(c.status, 1, c.stdout + c.stderr);
  assert.ok(c.stdout.includes("✗ adr"), c.stdout);
  assert.ok(c.stdout.includes("feature wf-check-none 缺少 ADR"), c.stdout);

  // 恢复 proposed → check 通过（ui_ready 只要求存在）
  await writeFeatureAdr(root, "wf-check-none", { id: "wf-check-none-0001", status: "proposed" });
  c = check(["--skip", skip], { root });
  assert.equal(c.status, 0, c.stdout + c.stderr);

  // ui_approved 但存在 proposed ADR → 失败
  const d = await mkdtemp(path.join(tmpdir(), "ui-flow-wfadr-"));
  try {
    const { cp } = await import("node:fs/promises");
    await cp(path.join(REPO, "packages"), path.join(d, "packages"), { recursive: true });
    await cp(path.join(REPO, "design"), path.join(d, "design"), { recursive: true });
    await cp(path.join(REPO, "ui-flow.config.json"), path.join(d, "ui-flow.config.json"));
    await cp(path.join(REPO, "specs/_templates"), path.join(d, "specs/_templates"), { recursive: true });
    await write(path.join(d, "specs/bad-approve/brief.md"), goodBrief("bad-approve"));
    gate(["init", "--feature", "bad-approve"], { root: d });
    await writeDesignDirection(d, "bad-approve");
    await writeAuditReport(d, "bad-approve", "V1");
    await writeVariants(d, "bad-approve", { id: "V1", platform: "web", adr: "accepted" });
    assert.equal(gate(["ready", "--feature", "bad-approve", "--variants", "specs/bad-approve/variants.json"], { root: d }).status, 0);
    assert.equal(gate(["approve", "--feature", "bad-approve", "--by", "张三", "--variant", "V1"], { root: d, ...HUMAN }).status, 0);
    // 审批后追加 proposed ADR
    await writeFeatureAdr(d, "bad-approve", { id: "bad-approve-0002", status: "proposed" });
    const c2 = check(["--skip", skip], { root: d });
    assert.equal(c2.status, 1, c2.stdout + c2.stderr);
    assert.ok(c2.stdout.includes("bad-approve-0002(proposed)"), c2.stdout);
    assert.ok(existsSync(path.join(d, "docs/adr/bad-approve-0002-ui-decisions.md")));
  } finally {
    await rm(d, { recursive: true, force: true });
  }
});
