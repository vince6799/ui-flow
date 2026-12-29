import { test } from "node:test";
import assert from "node:assert/strict";
import { lintBrief, parseFrontmatter, effective } from "../scripts/lib/brief.mjs";
import { goodBrief } from "./helpers/fixture.mjs";

test("合格 brief 通过 lint，统计正确", async () => {
  const r = await lintBrief(goodBrief("alpha"), { feature: "alpha" });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.deepEqual(r.stats, { acceptance_criteria: 2, decisions: 2, assumptions: 1, grill_rounds: 1, status: "ready", platforms: ["web"] });
  assert.equal(r.warnings.length, 1); // 带 ASSUMPTION 进入 ready 的提醒
});

test("frontmatter 解析：引号、数字、注释", () => {
  const { frontmatter, body } = parseFrontmatter('---\n# c\nfeature: "a-b"\ngrill_rounds: 2\nstatus: ready\n---\n# Body\n');
  assert.deepEqual(frontmatter, { feature: "a-b", grill_rounds: 2, status: "ready" });
  assert.equal(body, "# Body\n");
  assert.equal(parseFrontmatter("no fm").frontmatter, null);
});

test("缺章节 / 乱序 / 空章节 / 缺 AC 被拦截", async () => {
  let text = goodBrief("alpha").replace("## 3. Scope", "## 3. Range");
  let r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("缺少章节「## 3. Scope」")));

  text = goodBrief("alpha").replace("## 6. Assumptions", "## 6. Placeholder").replace("## 7. Component Hints", "## 6. Assumptions").replace("## 6. Placeholder", "## 7. Component Hints");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("顺序不正确")), r.errors.join("\n"));

  text = goodBrief("alpha").replace(/## 2\. Users & Scenarios[\s\S]*?(?=## 3\.)/, "## 2. Users & Scenarios\n\n");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("没有有效内容")));

  text = goodBrief("alpha").replace(/- \[ \] AC1[^\n]*\n- \[ \] AC2[^\n]*/, "- 列表要好看");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("验收标准至少 1 条")));
});

test("ASSUMPTION 规范：格式、孤儿、引用不存在、Source 非法", async () => {
  let text = goodBrief("alpha").replace(/- ASSUMPTION A1:[^\n]*/, "- ASSUMPTION A1: 每页 50 条");
  let r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("Assumptions 格式错误")));

  text = goodBrief("alpha").replace("| D2 | 默认每页条数 | 50 | A1 | medium |", "| D2 | 默认每页条数 | 50 | user | high |");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("孤儿假设 A1")));

  text = goodBrief("alpha").replace("| A1 | medium |", "| A7 | medium |");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("不存在的假设 A7")));

  text = goodBrief("alpha").replace("| A1 | medium |", "| guess | medium |");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("Source 必须是 user 或 A<n>")));
});

test("TBD/TODO 占位符被拦截，但 HTML 注释里的提示词不算", async () => {
  const text = goodBrief("alpha").replace("运营需要一个可筛选的订单列表", "TBD 待定");
  const r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("未完成标记")));
  assert.equal(effective("<!-- 禁止写 TBD -->\n正文"), "正文");
});

test("frontmatter 校验：feature 不一致、grill_rounds 超限、status 非 ready 只告警", async () => {
  let r = await lintBrief(goodBrief("alpha"), { feature: "beta" });
  assert.ok(r.errors.some((e) => e.includes("不一致")));

  let text = goodBrief("alpha").replace("grill_rounds: 1", "grill_rounds: 3");
  r = await lintBrief(text, { feature: "alpha" });
  assert.ok(r.errors.some((e) => e.includes("grill_rounds")));

  text = goodBrief("alpha").replace("status: ready", "status: grilling");
  r = await lintBrief(text, { feature: "alpha" });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.includes("status=grilling")));
});

test("非 web 平台技术栈未决策 → lint 报错并提示决策门（#1）", async () => {
  const text = goodBrief("platform-demo", { platforms: ["macos"] });
  let r = await lintBrief(text, { feature: "platform-demo", cfg: { platforms: { macos: {} } } });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("平台 macos 技术栈未决策") && e.includes("ui-flow.config.json#platforms.macos.stack")), r.errors.join("\n"));

  r = await lintBrief(text, { feature: "platform-demo", cfg: { platforms: { macos: { stack: "tauri" } } } });
  assert.equal(r.ok, true, r.errors.join("\n"));

  // web 不需要 stack 决策
  r = await lintBrief(goodBrief("platform-demo"), { feature: "platform-demo", cfg: { platforms: {} } });
  assert.equal(r.ok, true, r.errors.join("\n"));
});
