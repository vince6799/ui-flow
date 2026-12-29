// M15.2：code-agent CLI 包装脚本与 bin/scripts 对等声明
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const REPO = fileURLToPath(new URL("../", import.meta.url));

test("code-agent 包装脚本转发 Python 内核（--version / --help）", () => {
  const r = spawnSync(process.execPath, [path.join(REPO, "scripts/code-agent.mjs"), "--version"], { cwd: REPO, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^code-agent \d+\.\d+\.\d+/);
  const h = spawnSync(process.execPath, [path.join(REPO, "scripts/code-agent.mjs"), "--help"], { cwd: REPO, encoding: "utf8" });
  assert.equal(h.status, 0, h.stderr);
  for (const cmd of ["project", "requirement", "grill", "adr", "spec", "plan", "review", "report", "status", "serve", "settings"]) {
    assert.ok(h.stdout.includes(cmd), `CLI help 缺少命令 ${cmd}`);
  }
});

test("package.json 声明 code-agent bin 且根依赖保持零运行时依赖", async () => {
  const pkg = JSON.parse(await readFile(path.join(REPO, "package.json"), "utf8"));
  assert.equal(pkg.bin["code-agent"], "./scripts/code-agent.mjs");
  assert.equal(pkg.dependencies, undefined);
  const webPkg = JSON.parse(await readFile(path.join(REPO, "frontend/package.json"), "utf8"));
  assert.ok(webPkg.dependencies.react && webPkg.devDependencies.vite);
});
