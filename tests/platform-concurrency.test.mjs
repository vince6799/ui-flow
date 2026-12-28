// M9 并发（D3=B 拆 feature）：orders-web / orders-macos / orders-android 在独立 worktree 并行，
// 各自审批/打回互不串写；web 审批放行仅自身 api，macos 未审批阻断，android 打回不影响 web。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { checkBoundaries, gitChangedFiles } from "../scripts/check-boundaries.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { addPlatforms, startPlatforms } from "../scripts/platforms.mjs";
import { check, cleanup, ensureAdrScaffold, gate, git, goodBrief, makeFixture, write, writeAuditReport, writeDesignDirection, writeVariants } from "./helpers/fixture.mjs";
import { syncAdrIndex } from "../scripts/lib/adr.mjs";

let app, cfg;
const wts = [];
const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };

before(async () => {
  app = await makeFixture();
  await addPlatforms(app, "macos,android");
  await startPlatforms(app, "macos,android");
  cfg = await loadConfig(app);
  git(app, "init", "-q", "-b", "main");
  git(app, "config", "user.email", "t@example.com");
  git(app, "config", "user.name", "tester");
  await write(path.join(app, "README.md"), "# app\n");
  await ensureAdrScaffold(app);
  git(app, "add", "-A");
  git(app, "commit", "-q", "-m", "init");
});
after(async () => {
  for (const w of wts) spawnSync("git", ["worktree", "remove", "--force", w], { cwd: app });
  await cleanup(app);
});
function worktree(name) {
  const wt = path.join(app, "..", `${path.basename(app)}-wt-${name}`);
  git(app, "worktree", "add", "-q", "-b", `feature/${name}`, wt, "main");
  wts.push(wt);
  return wt;
}

async function prepPlatformFeature(wt, feature, platform) {
  await write(path.join(wt, `specs/${feature}/brief.md`), goodBrief(feature, { platforms: [platform] }));
  assert.equal(gate(["init", "--feature", feature], { root: wt }).status, 0);
  await writeDesignDirection(wt, feature);
  await writeAuditReport(wt, feature, "V1", {}, { platform });
  await writeVariants(wt, feature, { id: "V1", platform, adrSync: false });
  const r = gate(["ready", "--feature", feature, "--variants", `specs/${feature}/variants.json`], { root: wt });
  assert.equal(r.status, 0, r.stderr);
}

test("D3=B 拆 feature 并行：各自独立审批/打回互不串写，API 门禁按各自 gate 放行", async () => {
  const wtWeb = worktree("orders-web");
  const wtMac = worktree("orders-macos");
  const wtAnd = worktree("orders-android");

  await prepPlatformFeature(wtWeb, "orders-web", "web");
  await prepPlatformFeature(wtMac, "orders-macos", "macos");
  await prepPlatformFeature(wtAnd, "orders-android", "android");

  // web：审批通过 → 其 api 放行
  assert.equal(gate(["approve", "--feature", "orders-web", "--by", "张三", "--variant", "V1", "--platform", "web"], { root: wtWeb, ...HUMAN }).status, 0);
  await write(path.join(wtWeb, "features/orders-web/api/client.ts"), "export {};\n");
  git(wtWeb, "add", "-A");
  git(wtWeb, "commit", "-q", "-m", "orders-web: approved + api");
  let checkWeb = await checkBoundaries(wtWeb, cfg, gitChangedFiles(wtWeb, "main"));
  assert.equal(checkWeb.ok, true, checkWeb.violations.join("\n"));

  // macos：未审批直接写 api → 阻断
  await write(path.join(wtMac, "features/orders-macos/api/client.ts"), "export {};\n");
  git(wtMac, "add", "-A");
  git(wtMac, "commit", "-q", "-m", "orders-macos: sneaky api");
  let checkMac = await checkBoundaries(wtMac, cfg, gitChangedFiles(wtMac, "main"));
  assert.equal(checkMac.ok, false);
  assert.ok(checkMac.violations.some((v) => v.startsWith("[R2]") && v.includes("ui_approved=false")), checkMac.violations.join("\n"));

  // android：人工打回 → 仅 android 回 draft；再写 api 仍阻断
  const rej = gate(["reject", "--feature", "orders-android", "--by", "李四", "--reason", "空态缺少下一步操作入口"], { root: wtAnd, ...HUMAN });
  assert.equal(rej.status, 0, rej.stderr);
  const ga = JSON.parse(readFileSync(path.join(wtAnd, "specs/orders-android/gate.json"), "utf8"));
  assert.equal(ga.state, "draft");
  assert.equal(ga.ui_approved, false);
  await write(path.join(wtAnd, "features/orders-android/api/dto.ts"), "export {};\n");
  git(wtAnd, "add", "-A");
  git(wtAnd, "commit", "-q", "-m", "orders-android: rejected + api");
  const checkAnd = await checkBoundaries(wtAnd, cfg, gitChangedFiles(wtAnd, "main"));
  assert.equal(checkAnd.ok, false);
  assert.ok(checkAnd.violations.some((v) => v.startsWith("[R2]") && v.includes("orders-android")), checkAnd.violations.join("\n"));

  // 合并三个分支：状态互不串写；web 仍 ui_approved，macos 仍 ui_ready，android draft
  for (const branch of ["feature/orders-web", "feature/orders-macos", "feature/orders-android"]) git(app, "merge", "-q", "--no-edit", branch);
  const web = JSON.parse(readFileSync(path.join(app, "specs/orders-web/gate.json"), "utf8"));
  const mac = JSON.parse(readFileSync(path.join(app, "specs/orders-macos/gate.json"), "utf8"));
  const and = JSON.parse(readFileSync(path.join(app, "specs/orders-android/gate.json"), "utf8"));
  assert.equal(web.state, "ui_approved");
  assert.equal(web.ui_approved, true);
  assert.equal(mac.state, "ui_ready");
  assert.equal(mac.ui_approved, false);
  assert.equal(and.state, "draft");
  assert.equal(and.ui_approved, false);
  // 互不串写：web history 只有自己的 approve（无 android reject），android 无 web 审批
  assert.equal(web.history.filter((h) => h.event === "approve").length, 1);
  assert.equal(web.rejections.length, 0);
  assert.equal(and.approvals.length, 0);
  assert.equal(and.rejections.length, 1);
  // 各平台 feature 独立 gate；features 下 api 只存在各自目录
  assert.ok(existsSync(path.join(app, "specs/orders-web/gate.json")) && existsSync(path.join(app, "specs/orders-macos/gate.json")) && existsSync(path.join(app, "specs/orders-android/gate.json")));
  // 主分支静态检查通过（含 platforms/tokens/outputs 步骤）
  await syncAdrIndex(app);
  const final = check([], { root: app });
  assert.equal(final.status, 0, final.stdout + final.stderr);
  assert.ok(final.stdout.includes("platforms    启用：web, macos, android"), final.stdout);
  await writeFile(path.join(app, "README.md"), "# app\n");
});
