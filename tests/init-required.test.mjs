// 「UI 开发 workflow 必须先在使用 UI 开发的仓库中 init」的前置校验测试。
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { INIT_HINT } from "../scripts/lib/config.mjs";
import { TOOLKIT_MARKER } from "../scripts/check-scope.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const dirs = [];
async function tmp() {
  const d = await mkdtemp(path.join(tmpdir(), "ui-flow-initreq-"));
  dirs.push(d);
  return d;
}
after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});
const run = (script, args, env = {}) =>
  spawnSync(process.execPath, [path.join(REPO, script), ...args], { encoding: "utf8", env: { ...process.env, UI_FLOW_ROOT: "", ...env } });

test("未初始化的 UI 开发仓库：gate.mjs 拒绝运行并打印初始化命令", async () => {
  const d = await tmp();
  for (const args of [["init", "--feature", "orders"], ["status", "--feature", "orders"], ["validate", "--all"]]) {
    const r = run("scripts/gate.mjs", ["--root", d, ...args]);
    assert.notEqual(r.status, 0);
    assert.ok(r.stderr.includes("尚未初始化"), r.stderr);
    assert.ok(r.stderr.includes("npx github:vince6799/ui-flow init"), r.stderr);
  }
  assert.equal(INIT_HINT.includes("npx github:vince6799/ui-flow init"), true);
});

test("未初始化的业务仓库：ui-flow-check 的 init 步骤失败并给出初始化命令", async () => {
  const d = await tmp();
  const r = run("scripts/ui-flow-check.mjs", ["--root", d]);
  assert.equal(r.status, 1);
  assert.ok(r.stdout.includes("✗ init"), r.stdout);
  assert.ok(r.stdout.includes("npx github:vince6799/ui-flow init"), r.stdout);
});

test("在 UI 开发仓库 init 之后：gate.mjs 可正常创建功能门禁", async () => {
  const d = await tmp();
  await writeFile(path.join(d, "README.md"), "# ui app\n");
  const init = run("scripts/init.mjs", ["--target", d, "--yes"]);
  assert.equal(init.status, 0, init.stdout + init.stderr);
  assert.ok(existsSync(path.join(d, "ui-flow.config.json")));
  const g = run("scripts/gate.mjs", ["--root", d, "init", "--feature", "orders"]);
  assert.equal(g.status, 0, g.stderr);
  assert.equal(JSON.parse(readFileSync(path.join(d, "specs/orders/gate.json"), "utf8")).state, "draft");
  // brief 模板尚未填写会 lint 失败（预期），检查时跳过 brief
  const c = run("scripts/ui-flow-check.mjs", ["--root", d, "--skip", "brief"]);
  assert.equal(c.status, 0, c.stdout);
  assert.ok(c.stdout.includes("✓ init         已初始化"));
  // 安装后的 CLAUDE.md / AGENTS.md 明确「先初始化再执行」
  assert.ok(readFileSync(path.join(d, "CLAUDE.md"), "utf8").includes("npx github:vince6799/ui-flow init"));
  assert.ok(readFileSync(path.join(d, "AGENTS.md"), "utf8").includes("必须已通过 `npx github:vince6799/ui-flow init` 初始化"));
});

test("带 .uiflow-toolkit 的仓库不是 UI 开发仓库：init 不安装、只提示去 UI 开发仓库执行", async () => {
  const d = await tmp();
  await writeFile(path.join(d, TOOLKIT_MARKER), "mode: toolkit\n");
  await mkdir(path.join(d, "skills/demo"), { recursive: true });
  await writeFile(path.join(d, "skills/demo/SKILL.md"), "---\nname: demo\ndescription: d\nsummary: s\norder: 1\n---\n# demo\n<STOP>stop</STOP>\n");
  const r = run("scripts/init.mjs", ["--target", d, "--yes"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("不是 UI 开发仓库"), r.stdout);
  assert.ok(r.stdout.includes("npx github:vince6799/ui-flow init"), r.stdout);
  assert.equal(existsSync(path.join(d, "ui-flow.config.json")), false, "工具包仓库不应被安装 ui-flow.config.json");
  assert.equal(existsSync(path.join(d, "packages/ui")), false, "工具包仓库不应被安装 packages/ui");
});
