// 全局安装 + init --platforms + 后期 platforms add/remove 的测试。
import { test, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createGate } from "../scripts/lib/state-machine.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const dirs = [];
async function tmp(prefix = "ui-flow-plat-") {
  const d = await mkdtemp(path.join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}
after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

const run = (script, args) => spawnSync(process.execPath, [path.join(REPO, script), ...args], { encoding: "utf8", env: { ...process.env, UI_FLOW_ROOT: "" } });
const cfgOf = (dir) => JSON.parse(readFileSync(path.join(dir, "ui-flow.config.json"), "utf8"));

test("init --platforms 指定要支持的平台；未指定默认 web；非法平台拒绝", async () => {
  const a = await tmp();
  let r = run("scripts/init.mjs", ["--target", a, "--yes", "--platforms", "web,macos"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(cfgOf(a).enabledPlatforms, ["web", "macos"]);
  assert.ok(r.stdout.includes("启用平台：web, macos"));
  assert.ok(r.stdout.includes("platforms add"));

  const b = await tmp();
  r = run("scripts/init.mjs", ["--target", b, "--yes"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(cfgOf(b).enabledPlatforms, ["web"]);

  const c = await tmp();
  r = run("scripts/init.mjs", ["--target", c, "--yes", "--platforms", "tvos"]);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes("未知平台"), r.stderr);

  // init --status 显示启用平台
  const st = run("scripts/init.mjs", ["--target", a, "--status"]);
  assert.equal(st.status, 0, st.stdout);
  assert.ok(st.stdout.includes("启用平台：web, macos"), st.stdout);
});

test("后期补充平台：add 进入待办任务(pending)，用户确认后 start 才启用（脚本与 init 子命令两种入口）", async () => {
  const d = await tmp();
  assert.equal(run("scripts/init.mjs", ["--target", d, "--yes"]).status, 0);
  assert.deepEqual(cfgOf(d).enabledPlatforms, ["web"]);

  // add → 待办任务，不启用
  let r = run("scripts/platforms.mjs", ["add", "android,ios", "--root", d]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cfgOf(d).enabledPlatforms, ["web"], "add 不得立即启用平台");
  let tasks = cfgOf(d).platformTasks;
  assert.deepEqual(tasks.filter((t) => t.status === "pending").map((t) => t.platform).sort(), ["android", "ios"]);
  assert.ok(tasks.every((t) => t.platform !== "web"));
  assert.ok(tasks[0].addedAt);
  assert.ok(r.stdout.includes("已加入待办任务") && r.stdout.includes("platforms start android,ios"));
  // 新增平台的 config 条目一并补齐
  assert.equal(cfgOf(d).platforms.android.stack, "react-native");
  assert.equal(cfgOf(d).platforms.ios.previewAdapter, "detox/ios");

  // 重复 add 幂等
  r = run("scripts/platforms.mjs", ["add", "android", "--root", d]);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes("已在待办"));

  // start → 用户确认开始，pending → active 并启用
  r = run("scripts/platforms.mjs", ["start", "android", "--root", d]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cfgOf(d).enabledPlatforms, ["web", "android"]);
  const aTask = cfgOf(d).platformTasks.find((t) => t.platform === "android");
  assert.equal(aTask.status, "active");
  assert.ok(aTask.startedAt);
  assert.ok(r.stdout.includes("已开始并启用：android"));

  // start 未在待办任务的平台 → 拒绝
  r = run("scripts/platforms.mjs", ["start", "linux", "--root", d]);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("不在待办任务中"), r.stderr);

  // list 显示已启用与待确认
  r = run("scripts/platforms.mjs", ["list", "--root", d]);
  assert.ok(r.stdout.includes("已启用平台：web, android"), r.stdout);
  assert.ok(r.stdout.includes("待确认平台：ios"), r.stdout);
  assert.ok(r.stdout.includes("位置") === false);
  assert.ok(r.stdout.includes("- ios [pending]"), r.stdout);

  // init 子命令入口：start 剩余 pending
  r = run("scripts/init.mjs", ["platforms", "start", "ios", "--target", d, "--yes"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cfgOf(d).enabledPlatforms, ["web", "android", "ios"]);
  r = run("scripts/init.mjs", ["platforms", "list", "--target", d]);
  assert.ok(r.stdout.includes("web, android, ios"), r.stdout);

  // remove 启用平台
  r = run("scripts/platforms.mjs", ["remove", "android", "--root", d]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cfgOf(d).enabledPlatforms, ["web", "ios"]);

  // remove 待办任务（取消）
  assert.equal(run("scripts/platforms.mjs", ["add", "macos", "--root", d]).status, 0);
  r = run("scripts/platforms.mjs", ["remove", "macos", "--root", d]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("取消待办：macos"), r.stdout);
  assert.ok(!cfgOf(d).platformTasks.some((t) => t.platform === "macos" && t.status === "pending"));

  // 不能清空启用平台
  r = run("scripts/platforms.mjs", ["remove", "web,ios", "--root", d]);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("至少保留一个"));
  // 未知平台
  r = run("scripts/platforms.mjs", ["add", "blackberry", "--root", d]);
  assert.notEqual(r.status, 0);
  // 未初始化仓库
  const u = await tmp();
  r = run("scripts/platforms.mjs", ["add", "macos", "--root", u]);
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("尚未初始化") && r.stderr.includes("ui-flow init"), r.stderr);
});

test("ui-flow-check 的 platforms 步骤：未启用平台失败；待办中提示 start；start 后通过", async () => {
  const d = await tmp();
  await writeFile(path.join(d, "README.md"), "# app\n");
  assert.equal(run("scripts/init.mjs", ["--target", d, "--yes"]).status, 0);
  const g = createGate("mac-feature", undefined, ["macos"]);
  const { mkdir } = await import("node:fs/promises");
  await mkdir(path.join(d, "specs/mac-feature"), { recursive: true });
  await writeFile(path.join(d, "specs/mac-feature/gate.json"), JSON.stringify(g, null, 2));
  let r = run("scripts/ui-flow-check.mjs", ["--root", d, "--skip", "brief,imports,tiers,outputs,tokens,init,scope"]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("✗ platforms"), r.stdout);
  assert.ok(r.stdout.includes("未在 enabledPlatforms 中启用") && r.stdout.includes("platforms add macos"), r.stdout);

  // add 只进待办 → 仍失败，但提示 start
  assert.equal(run("scripts/platforms.mjs", ["add", "macos", "--root", d]).status, 0);
  r = run("scripts/ui-flow-check.mjs", ["--root", d, "--skip", "brief,imports,tiers,outputs,tokens,init,scope"]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("platforms start macos"), r.stdout);

  // 用户确认 start → 通过
  assert.equal(run("scripts/platforms.mjs", ["start", "macos", "--root", d]).status, 0);
  const r2 = run("scripts/ui-flow-check.mjs", ["--root", d, "--skip", "brief,imports,tiers,outputs,tokens,init,scope"]);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(r2.stdout.includes("✓ platforms"), r2.stdout);
  assert.ok(existsSync(path.join(d, "ui-flow.config.json")));
});

test("全局安装冒烟：npm pack → npm install -g --prefix → ui-flow init --platforms", async () => {
  const work = await tmp("ui-flow-global-");
  const pack = spawnSync("npm", ["pack", "--pack-destination", work], { cwd: REPO, encoding: "utf8", timeout: 120000 });
  assert.equal(pack.status, 0, pack.stderr);
  const tgz = pack.stdout.trim().split("\n").at(-1);
  const prefix = path.join(work, "prefix");
  const install = spawnSync("npm", ["install", "-g", "--prefix", prefix, "--no-audit", "--no-fund", path.join(work, tgz)], { encoding: "utf8", timeout: 120000 });
  assert.equal(install.status, 0, install.stderr);

  const binPath = path.join(prefix, process.platform === "win32" ? "ui-flow.cmd" : "bin/ui-flow");
  assert.ok(existsSync(binPath), `全局 bin 不存在：${binPath}`);

  const target = await tmp("ui-flow-global-target-");
  const r = spawnSync(binPath, ["init", "--target", target, "--yes", "--platforms", "web,linux"], { encoding: "utf8", timeout: 60000, env: { ...process.env, UI_FLOW_ROOT: "" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(cfgOf(target).enabledPlatforms, ["web", "linux"]);
  assert.ok(existsSync(path.join(target, "skills/brief-griller/SKILL.md")));
  // 全局安装后：add → 待办任务；用户确认 start 后才启用
  const add = spawnSync(binPath, ["platforms", "add", "android", "--target", target], { encoding: "utf8", timeout: 60000, env: { ...process.env, UI_FLOW_ROOT: "" } });
  assert.equal(add.status, 0, add.stdout + add.stderr);
  assert.deepEqual(cfgOf(target).enabledPlatforms, ["web", "linux"]);
  assert.deepEqual(cfgOf(target).platformTasks.map((t) => `${t.platform}:${t.status}`), ["android:pending"]);
  const start = spawnSync(binPath, ["platforms", "start", "android", "--target", target], { encoding: "utf8", timeout: 60000, env: { ...process.env, UI_FLOW_ROOT: "" } });
  assert.equal(start.status, 0, start.stdout + start.stderr);
  assert.deepEqual(cfgOf(target).enabledPlatforms, ["web", "linux", "android"]);
});
