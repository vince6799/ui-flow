// M4 并发压测：在一个临时 git 仓库中开 3 个 worktree 并行跑 ui 阶段，验证：
//   ① 未审批提交 api/            → 门禁阻断（R2）
//   ② 误改 design/tokens.css     → 边界阻断（R1 + R3）
//   ③ 人工打回变体               → 状态回退且不残留脏 api/ 产物
//   ④ 多分支合并后               → 无全局样式污染、无门禁状态串写
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { checkBoundaries, gitChangedFiles } from "../scripts/check-boundaries.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { check, cleanup, ensureAdrScaffold, gate, git, goodBrief, makeFixture, write, writeIntegration, writeAuditReport, writeDesignDirection, writeVariants } from "./helpers/fixture.mjs";
import { syncAdrIndex } from "../scripts/lib/adr.mjs";

let app;
let cfg;
const wts = [];
const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };

before(async () => {
  app = await makeFixture();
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

function worktree(feature) {
  const wt = path.join(app, "..", `${path.basename(app)}-wt-${feature}`);
  git(app, "worktree", "add", "-q", "-b", `feature/${feature}`, wt, "main");
  wts.push(wt);
  return wt;
}

test("3 个并发 worktree：阻断 / 阻断 / 打回清理，合并后无串写与样式污染", async () => {
  const [alpha, beta, gamma] = ["alpha", "beta", "gamma"].map(worktree);
  assert.equal(spawnSync("git", ["worktree", "list"], { cwd: app, encoding: "utf8" }).stdout.trim().split("\n").length, 4);

  // ---------- alpha：完整流程 → 已审批放行 → 人工打回 + 清理 ----------
  assert.equal(gate(["init", "--feature", "alpha"], { root: alpha }).status, 0);
  await write(path.join(alpha, "specs/alpha/brief.md"), goodBrief("alpha"));
  await writeVariants(alpha, "alpha", { adrSync: false });
  await writeDesignDirection(alpha, "alpha");
  await writeAuditReport(alpha, "alpha", "V1");
  assert.equal(gate(["ready", "--feature", "alpha", "--variants", "specs/alpha/variants.json"], { root: alpha }).status, 0);
  assert.equal(gate(["approve", "--feature", "alpha", "--by", "张三", "--variant", "V1"], { root: alpha, ...HUMAN }).status, 0);
  const integration = await writeIntegration(alpha, "alpha", ["features/alpha/api/client.ts", "features/alpha/api/dto.ts"]);
  assert.equal(gate(["integrate", "--feature", "alpha", "--integration", integration], { root: alpha }).status, 0);
  git(alpha, "add", "-A");
  git(alpha, "commit", "-q", "-m", "alpha: integrated");

  let files = gitChangedFiles(alpha, "main");
  assert.ok(files.includes("features/alpha/api/client.ts"));
  assert.equal((await checkBoundaries(alpha, cfg, files)).ok, true, "已审批的 api/ 变更应放行");

  const rejected = gate(["reject", "--feature", "alpha", "--by", "张三", "--reason", "接口缺少 owner 字段，列无法渲染", "--purge"], { root: alpha, ...HUMAN });
  assert.equal(rejected.status, 0, rejected.stderr);
  assert.ok(!existsSync(path.join(alpha, "features/alpha/api/client.ts")), "打回后不得残留 api/client.ts");
  assert.ok(!existsSync(path.join(alpha, "features/alpha/api/dto.ts")), "打回后不得残留 api/dto.ts");
  const ga = JSON.parse(readFileSync(path.join(alpha, "specs/alpha/gate.json"), "utf8"));
  assert.equal(ga.state, "draft");
  assert.equal(ga.ui_approved, false);
  assert.equal(ga.api_integration, null);
  git(alpha, "add", "-A");
  git(alpha, "commit", "-q", "-m", "alpha: rejected + purged");
  files = gitChangedFiles(alpha, "main");
  assert.ok(!files.some((f) => f.includes("/api/")), `已删除的 api 文件不应出现在 ACMR 列表：${files}`);
  assert.equal((await checkBoundaries(alpha, cfg, files)).ok, true);

  // ---------- beta：未审批直接提交 api/ → R2 阻断 ----------
  gate(["init", "--feature", "beta"], { root: beta });
  await write(path.join(beta, "features/beta/api/client.ts"), "export {};\n");
  git(beta, "add", "-A");
  git(beta, "commit", "-q", "-m", "beta: sneaky api");
  files = gitChangedFiles(beta, "main");
  const rb = await checkBoundaries(beta, cfg, files);
  assert.equal(rb.ok, false);
  assert.ok(rb.violations.some((v) => v.startsWith("[R2]") && v.includes("ui_approved=false")), rb.violations.join("\n"));

  // ---------- gamma：业务 PR 夹带 tokens.css → R1 + R3 阻断 ----------
  gate(["init", "--feature", "gamma"], { root: gamma });
  await write(path.join(gamma, "specs/gamma/brief.md"), goodBrief("gamma"));
  await write(path.join(gamma, "features/gamma/ui/V1/index.tsx"), "export {};\n");
  const tokensBefore = await readFile(path.join(gamma, "design/tokens.css"), "utf8");
  await appendFile(path.join(gamma, "design/tokens.css"), "\n--uiflow-hack: 1;\n");
  git(gamma, "add", "-A");
  git(gamma, "commit", "-q", "-m", "gamma: ui + tokens");
  files = gitChangedFiles(gamma, "main");
  const rg = await checkBoundaries(gamma, cfg, files);
  assert.equal(rg.ok, false);
  assert.ok(rg.violations.some((v) => v.startsWith("[R1]")), rg.violations.join("\n"));
  assert.ok(rg.violations.some((v) => v.startsWith("[R3]")), rg.violations.join("\n"));

  // ---------- 合并 alpha：main 无 beta/gamma 的 specs，tokens 未污染 ----------
  git(app, "merge", "-q", "--no-edit", "feature/alpha");
  assert.ok(existsSync(path.join(app, "specs/alpha/gate.json")));
  assert.ok(!existsSync(path.join(app, "specs/beta")), "alpha 合并不得带入 beta 的 specs");
  assert.ok(!existsSync(path.join(app, "specs/gamma")));
  const mainGate = JSON.parse(readFileSync(path.join(app, "specs/alpha/gate.json"), "utf8"));
  assert.deepEqual(mainGate.history.map((h) => h.event), ["init", "ready", "approve", "integrate", "reject"]);
  const tokensMain = await readFile(path.join(app, "design/tokens.css"), "utf8");
  assert.equal(tokensMain, tokensBefore, "main 的 tokens.css 不得被污染");

  // ---------- beta 修复：删 api → 走完审批 → 再提交 api → 合并 ----------
  await rm(path.join(beta, "features/beta/api"), { recursive: true });
  await write(path.join(beta, "specs/beta/brief.md"), goodBrief("beta"));
  await writeVariants(beta, "beta", { adrSync: false });
  await writeDesignDirection(beta, "beta");
  await writeAuditReport(beta, "beta", "V1");
  assert.equal(gate(["ready", "--feature", "beta", "--variants", "specs/beta/variants.json"], { root: beta }).status, 0);
  assert.equal(gate(["approve", "--feature", "beta", "--by", "李四", "--variant", "V1"], { root: beta, ...HUMAN }).status, 0);
  await write(path.join(beta, "features/beta/api/client.ts"), "export {};\n");
  git(beta, "add", "-A");
  git(beta, "commit", "-q", "-m", "beta: approved then api");
  assert.equal((await checkBoundaries(beta, cfg, gitChangedFiles(beta, "main"))).ok, true);
  git(app, "merge", "-q", "--no-edit", "feature/beta");

  // ---------- gamma 修复：还原 tokens → 合并 ----------
  await writeFile(path.join(gamma, "design/tokens.css"), tokensBefore);
  git(gamma, "add", "-A");
  git(gamma, "commit", "-q", "-m", "gamma: revert tokens");
  assert.equal((await checkBoundaries(gamma, cfg, gitChangedFiles(gamma, "main"))).ok, true);
  git(app, "merge", "-q", "--no-edit", "feature/gamma");
  assert.equal(await readFile(path.join(app, "design/tokens.css"), "utf8"), tokensMain);

  // ---------- 合并后 main：门禁状态各自独立、全量检查通过 ----------
  const gb = JSON.parse(readFileSync(path.join(app, "specs/beta/gate.json"), "utf8"));
  assert.equal(gb.state, "ui_approved");
  assert.equal(gb.approvals[0].by, "李四");
  assert.equal(JSON.parse(readFileSync(path.join(app, "specs/alpha/gate.json"), "utf8")).state, "draft", "alpha 的状态不得被 beta 的审批串写");
  assert.ok(!existsSync(path.join(app, "features/alpha/api")), "main 上不得有 alpha 的脏 api 产物");
  await syncAdrIndex(app);
  const final = check([], { root: app });
  assert.equal(final.status, 0, final.stdout + final.stderr);
  assert.ok(final.stdout.includes("gate         3 份 gate"));
});
