// verify-platforms：静态 + tsc（若可用）+ 工具链矩阵 + 可选 verifyCommand（--run-build）
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyPlatforms, probeTools, TOOL_PROBES } from "../scripts/verify-platforms.mjs";
import { makeFixture, cleanup, write } from "./helpers/fixture.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
let root, cfg;
before(async () => {
  root = await makeFixture();
  cfg = await loadConfig(root);
});
after(() => cleanup(root));

test("本仓库 verify-platforms：静态通过 + tsc（可用时）通过/不可用时 skipped + 工具链矩阵", async () => {
  const repoCfg = await loadConfig(REPO);
  const r = await verifyPlatforms(REPO, repoCfg);
  assert.equal(r.ok, true, JSON.stringify({ static: r.staticChecks, tsc: r.tsc }));
  assert.equal(r.staticChecks.ok, true);
  assert.equal(r.staticChecks.tiers.ok, true);
  assert.equal(r.staticChecks.imports.ok, true);
  assert.equal(r.staticChecks.packages.every((p) => p.ok), true);
  assert.ok(["passed", "skipped"].includes(r.tsc.status), r.tsc.status);
  if (r.tsc.status === "passed") assert.equal(r.tsc.packages.length, 3);
  for (const k of TOOL_PROBES.map((p) => p[0])) assert.equal(typeof r.tools[k]?.found, "boolean", `tools.${k}`);
  for (const b of r.builds) assert.equal(b.status, "skipped");

  // CLI --json 可机读
  const cli = spawnSync(process.execPath, [path.join(REPO, "scripts/verify-platforms.mjs"), "--root", REPO, "--json"], { encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
  const json = JSON.parse(cli.stdout);
  assert.equal(json.ok, true);
  assert.equal(json.staticChecks.ok, true);
});

test("--run-build 执行 platforms.<p>.verifyCommand；失败命令判 fail；--require-build 对 skipped 失败", async () => {
  // 成功命令（写标记文件）
  const c1 = structuredClone(cfg);
  c1.platforms.macos.verifyCommand = [process.execPath, "-e", "require('fs').writeFileSync(process.argv[1], 'built')", "{root}/.verify-macos"];
  let r = await verifyPlatforms(root, c1, { runBuild: true });
  assert.equal(r.ok, true, JSON.stringify(r.builds));
  const mac = r.builds.find((b) => b.platform === "macos");
  assert.equal(mac.status, "passed");
  assert.equal(readFileSync(path.join(root, ".verify-macos"), "utf8"), "built");
  // 未配置的平台 skipped
  assert.equal(r.builds.find((b) => b.platform === "android").status, "skipped");
  // --require-build：仍有 skipped → 失败
  let rr = await verifyPlatforms(root, c1, { runBuild: true, requireBuild: true });
  assert.equal(rr.ok, false, "有 skipped 平台时 requireBuild 应失败");

  // 失败命令
  const c2 = structuredClone(cfg);
  c2.platforms.macos.verifyCommand = [process.execPath, "-e", "process.exit(3)"];
  r = await verifyPlatforms(root, c2, { runBuild: true });
  assert.equal(r.ok, false);
  assert.equal(r.builds.find((b) => b.platform === "macos").status, "failed");

  // 全部平台都配置通过命令 → requireBuild 通过（只保留一个平台简化）
  const c3 = structuredClone(cfg);
  c3.platforms = { macos: c1.platforms.macos };
  r = await verifyPlatforms(root, c3, { runBuild: true, requireBuild: true });
  assert.equal(r.ok, true, JSON.stringify(r.builds));
});

test("tsc 不存在/失败的处理：缺失记 skipped；执行失败判 failed", async () => {
  // 不存在的 tsc 路径 → skipped
  let r = await verifyPlatforms(REPO, await loadConfig(REPO), { tscBin: "/no/such/tsc-binary-xyz" });
  assert.equal(r.tsc.status, "skipped");
  assert.equal(r.ok, true, "tsc 不可用时应 skipped 而非失败");

  // 假 tsc（exit 1）→ failed
  const dir = await mkdtemp(path.join(tmpdir(), "fake-tsc-"));
  try {
    const fake = path.join(dir, "tsc");
    await writeFile(fake, "#!/bin/sh\necho 'error TS9999: fake' >&2\nexit 1\n");
    await chmod(fake, 0o755);
    r = await verifyPlatforms(REPO, await loadConfig(REPO), { tscBin: fake });
    assert.equal(r.tsc.status, "failed");
    assert.equal(r.ok, false);
    assert.ok(r.tsc.packages.every((p) => p.status === "failed" && p.detail.includes("TS9999")), JSON.stringify(r.tsc.packages));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("工具链探测：probeTools 返回每项 found 布尔且不抛错", () => {
  const t = probeTools();
  for (const [bin] of TOOL_PROBES) {
    assert.equal(typeof t[bin], "object");
    assert.equal(typeof t[bin].found, "boolean");
    if (t[bin].found) assert.equal(typeof t[bin].version, "string");
  }
  assert.equal(existsSync(path.join(REPO, "packages/types/peers.d.ts")), true);
  void write;
});
