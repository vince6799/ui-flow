import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { validateDesignDirection, validateAuditReport, countForbidden } from "../scripts/lib/contracts.mjs";
import { makeFixture, write, writeVariants, writeDesignDirection, writeAuditReport, goodBrief, goodAuditReport, cleanup } from "./helpers/fixture.mjs";
import { gate, check } from "./helpers/fixture.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";

let root, cfg;
before(async () => {
  root = await makeFixture();
  cfg = await loadConfig(root);
});
after(() => cleanup(root));

const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };

test("design-direction 契约：合格通过，统计正确", async () => {
  const r = await validateDesignDirection(readFileSync("tests/fixtures/agents/claude/design-direction.md", "utf8"), { feature: "orders", root, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.deepEqual(r.stats, { tone_keywords: 5, forbidden: 3, alignment_rows: 3 });
  assert.equal(await countForbidden(readFileSync("tests/fixtures/agents/claude/design-direction.md", "utf8")), 3);
});

test("design-direction 契约：缺章节、基调词不可度量、禁止清单不足、Tier 2/3 未登记、禁止效果均被拦截", async () => {
  const good = readFileSync("tests/fixtures/agents/claude/design-direction.md", "utf8");
  const v = (text) => validateDesignDirection(text, { feature: "orders", root, cfg });

  assert.ok((await v(good.replace("## 5. Motion & Feedback", "## 5. Motion"))).errors.some((e) => e.includes("缺少章节")));
  assert.ok((await v(good.replace("- **紧凑** — 表格行高 40px，一屏至少 12 行", "- **高级感** — 看起来高级"))).errors.some((e) => e.includes("不可度量")));
  assert.ok((await v(good.replace(/- \*\*一致\*\*[^\n]*\n/, "").replace(/- \*\*可扫读\*\*[^\n]*\n/, ""))).errors.some((e) => e.includes("5–8 条")));
  assert.ok((await v(good.replace(/## 2\. Forbidden[\s\S]*?(?=## 3\.)/, "## 2. Forbidden\n\n- 仅一条\n"))).errors.some((e) => e.includes("至少 3 条")));
  assert.ok((await v(good.replace("| 列表 | DataTable | 2 |", "| 列表 | SomeUnregisteredTable | 2 |"))).errors.some((e) => e.includes("不在 packages/ui/tiers.json")));
  assert.ok((await v(good.replace("| 列表 | DataTable | 2 |", "| 列表 | DataTable | 9 |"))).errors.some((e) => e.includes("Tier 必须是 1 / 2 / 3")));
  assert.ok((await v(good.replace("- 仅状态切换与展开/折叠使用过渡", "- 首屏使用视差与玻璃拟态效果，仅状态切换"))).errors.some((e) => e.includes("被禁止效果")));
  assert.ok((await v(good.replace("skill: design-director", "skill: design-director").replace("feature: orders", "feature: other"))).errors.some((e) => e.includes("不一致")));
});

test("audit-report 契约：合格通过；缺分类、缺 forbidden:n、fail 无 item、越界字段、blocker_count 不符均被拦截", async () => {
  const dd = readFileSync("tests/fixtures/agents/claude/design-direction.md", "utf8");
  const good = JSON.parse(readFileSync("tests/fixtures/agents/claude/audit-report.json", "utf8"));
  const v = (report) => validateAuditReport(report, { feature: "orders", forbiddenCount: 3, designErrors: [] });
  assert.equal((await v(good)).ok, true, (await v(good)).errors.join("\n"));

  const withoutStates = structuredClone(good);
  withoutStates.checks = withoutStates.checks.filter((c) => c.rule !== "states");
  assert.ok((await v(withoutStates)).errors.some((e) => e.includes("缺少分类「states」")));

  const withoutForbidden3 = structuredClone(good);
  withoutForbidden3.checks = withoutForbidden3.checks.filter((c) => c.rule !== "forbidden:3");
  assert.ok((await v(withoutForbidden3)).errors.some((e) => e.includes("forbidden:3")));

  const failNoItem = structuredClone(good);
  failNoItem.checks.find((c) => c.rule === "states").status = "fail";
  assert.ok((await v(failNoItem)).errors.some((e) => e.includes("对应 category=states 的 items")));

  const forbiddenField = structuredClone(good);
  forbiddenField.items = [{ id: "A1", category: "states", severity: "major", testid: "dt-table", evidence: "x", finding: "f", suggestion: "s", patch: "diff" }];
  assert.ok((await v(forbiddenField)).errors.some((e) => e.includes("越界字段")));

  const nestedChanges = structuredClone(good);
  nestedChanges.items = [{ id: "A1", category: "states", severity: "major", testid: "dt-table", evidence: "x", finding: "f", suggestion: "s", meta: { changes: [] } }];
  assert.ok((await v(nestedChanges)).errors.some((e) => e.includes("越界字段")));

  const badCount = structuredClone(good);
  badCount.blocker_count = 2;
  assert.ok((await v(badCount)).errors.some((e) => e.includes("blocker_count")));

  const missingFields = structuredClone(good);
  missingFields.items = [{ id: "A1", category: "copy", severity: "minor", testid: "dt-btn", evidence: "x", finding: "f", suggestion: "" }];
  assert.ok((await v(missingFields)).errors.some((e) => e.includes("suggestion")));

  const badNa = structuredClone(good);
  badNa.checks.find((c) => c.rule === "motion").note = "";
  assert.ok((await v(badNa)).errors.some((e) => e.includes("为 na 时必须写 note")));

  assert.equal((await v(good)).ok, true);
  assert.ok((await validateDesignDirection(dd, { feature: "orders", root, cfg })).ok);
});

test("gate.mjs ready 要求 design-direction 通过契约；approve 要求 audit-report；blocker 需人工 --waive-audit", async () => {
  await write(path.join(root, "specs/audit-demo/brief.md"), goodBrief("audit-demo"));
  await gate(["init", "--feature", "audit-demo"], { root });
  await writeVariants(root, "audit-demo");
  let r = gate(["ready", "--feature", "audit-demo", "--variants", "specs/audit-demo/variants.json"], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("design-direction.md"), r.stderr);

  await write(path.join(root, "specs/audit-demo/design-direction.md"), "---\nskill: design-director\nfeature: audit-demo\nupdated: 2025-01-01\n---\n# bad\n");
  r = gate(["ready", "--feature", "audit-demo", "--variants", "specs/audit-demo/variants.json"], { root });
  assert.ok(r.stderr.includes("未通过契约"), r.stderr);

  await writeDesignDirection(root, "audit-demo");
  r = gate(["ready", "--feature", "audit-demo", "--variants", "specs/audit-demo/variants.json"], { root });
  assert.equal(r.status, 0, r.stderr);

  // 无 audit-report → approve 拒绝
  r = gate(["approve", "--feature", "audit-demo", "--by", "张三", "--variant", "V1"], { root, ...HUMAN });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("audit-report"), r.stderr);

  // 有 blocker → 无 waiver 拒绝；waiver 原因过短拒绝；有效 waiver 记录到 approvals[].audit_waiver
  const report = goodAuditReport("audit-demo", "V1");
  report.checks.find((c) => c.rule === "states").status = "fail";
  report.items = [{ id: "A1", category: "states", severity: "blocker", testid: "dt-table", evidence: "specs/x.png", finding: "缺无权限态", suggestion: "增加 forbidden 态" }];
  report.blocker_count = 1;
  await writeAuditReport(root, "audit-demo", "V1", { checks: report.checks, items: report.items, blocker_count: 1 });

  r = gate(["approve", "--feature", "audit-demo", "--by", "张三", "--variant", "V1"], { root, ...HUMAN });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("阻塞项") && r.stderr.includes("--waive-audit"), r.stderr);

  r = gate(["approve", "--feature", "audit-demo", "--by", "张三", "--variant", "V1", "--waive-audit", "太短"], { root, ...HUMAN });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("WAIVER_REASON_TOO_SHORT"), r.stderr);

  r = gate(["approve", "--feature", "audit-demo", "--by", "张三", "--variant", "V1", "--waive-audit", "无权限态下周补，先合并主流程"], { root, ...HUMAN });
  assert.equal(r.status, 0, r.stderr);
  const g = JSON.parse(readFileSync(path.join(root, "specs/audit-demo/gate.json"), "utf8"));
  assert.equal(g.state, "ui_approved");
  assert.equal(g.approvals[0].audit_waiver.reason, "无权限态下周补，先合并主流程");
  assert.ok(g.approvals[0].audit_waiver.at);
});

test("0 blocker 时 approve 正常通过且不写 audit_waiver；ui-flow-check 的 outputs 步骤拦截坏输出", async () => {
  await write(path.join(root, "specs/clean-demo/brief.md"), goodBrief("clean-demo"));
  await gate(["init", "--feature", "clean-demo"], { root });
  await writeVariants(root, "clean-demo");
  await writeDesignDirection(root, "clean-demo");
  await writeAuditReport(root, "clean-demo", "V1");
  assert.equal(gate(["ready", "--feature", "clean-demo", "--variants", "specs/clean-demo/variants.json"], { root }).status, 0);
  const r = gate(["approve", "--feature", "clean-demo", "--by", "李四", "--variant", "V1"], { root, ...HUMAN });
  assert.equal(r.status, 0, r.stderr);
  const g = JSON.parse(readFileSync(path.join(root, "specs/clean-demo/gate.json"), "utf8"));
  assert.equal(g.approvals[0].audit_waiver, undefined);
  assert.ok(r.stdout.includes("审计 0 blocker"));

  // 破坏 audit-report：缺分类 → outputs 步骤失败
  await writeAuditReport(root, "clean-demo", "V1", { checks: [] });
  const c = check(["--skip", "brief"], { root });
  assert.equal(c.status, 1);
  assert.ok(c.stdout.includes("✗ outputs"), c.stdout);
  assert.ok(c.stdout.includes("缺少分类"), c.stdout);
});
