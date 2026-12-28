import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkToolkitScope, TOOLKIT_MARKER } from "../scripts/check-scope.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));

async function fixture({ toolkit = true } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "ui-flow-scope-"));
  if (toolkit) await writeFile(path.join(dir, TOOLKIT_MARKER), "mode: toolkit\n");
  return dir;
}

test("当前 ui-flow 仓库本身：仅含工作流内容，scope 检查通过", async () => {
  const r = await checkToolkitScope(REPO);
  assert.equal(r.ok, true, r.violations.join("\n"));
  assert.equal(r.skipped, undefined);
  const cli = spawnSync(process.execPath, [path.join(REPO, "scripts/check-scope.mjs"), "--root", REPO], { encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
});

test("工具包仓库：拦截 features/ · api/ · 业务 specs/<feature>/ · 业务 gate.json · previews", async () => {
  const dir = await fixture();
  await mkdir(path.join(dir, "features/order-list/ui/V1"), { recursive: true });
  await writeFile(path.join(dir, "features/order-list/ui/V1/index.tsx"), "export {};\n");
  await mkdir(path.join(dir, "api"), { recursive: true });
  await writeFile(path.join(dir, "api/openapi.yaml"), "openapi: 3\n");
  await mkdir(path.join(dir, "specs/order-list"), { recursive: true });
  await writeFile(path.join(dir, "specs/order-list/brief.md"), "# x\n");
  await writeFile(path.join(dir, "specs/order-list/gate.json"), "{}\n");
  await mkdir(path.join(dir, "specs/order-list/previews"), { recursive: true });
  await writeFile(path.join(dir, "specs/order-list/previews/V1-success.png"), "png\n");

  const r = await checkToolkitScope(dir);
  assert.equal(r.ok, false);
  const joined = r.violations.join("\n");
  assert.ok(joined.includes("[S1]") && joined.includes("features/order-list/ui/V1/index.tsx"), joined);
  assert.ok(joined.includes("[S2]") && joined.includes("api/openapi.yaml"), joined);
  assert.ok(joined.includes("[S3]") && joined.includes("specs/order-list/brief.md"), joined);
  assert.ok(joined.includes("specs/order-list/gate.json"), joined);
  assert.ok(joined.includes("specs/order-list/previews/V1-success.png"), joined);

  // 允许的工作流内容不报错
  await mkdir(path.join(dir, "specs/_schemas"), { recursive: true });
  await writeFile(path.join(dir, "specs/_schemas/a.json"), "{}\n");
  await mkdir(path.join(dir, "specs/_templates"), { recursive: true });
  await writeFile(path.join(dir, "specs/_templates/gate.json"), "{}\n");
  await writeFile(path.join(dir, "specs/README.md"), "# readme\n");
  await mkdir(path.join(dir, "scripts"), { recursive: true });
  await writeFile(path.join(dir, "scripts/x.mjs"), "\n");
  await mkdir(path.join(dir, "packages/ui/src"), { recursive: true });
  await writeFile(path.join(dir, "packages/ui/src/index.ts"), "export {};\n");
  await mkdir(path.join(dir, "docs"), { recursive: true });
  await writeFile(path.join(dir, "docs/a.md"), "# a\n");
  const r2 = await checkToolkitScope(dir);
  assert.equal(r2.violations.length, r.violations.length, `允许的目录不应新增违规：\n${r2.violations.join("\n")}`);
  for (const allowed of ["specs/_schemas/a.json", "specs/_templates/gate.json", "specs/README.md", "scripts/x.mjs", "packages/ui/src/index.ts", "docs/a.md"]) {
    assert.ok(!r2.violations.some((v) => v.startsWith(`[S`) && v.includes(`] ${allowed}：`)), `不应报告允许的文件 ${allowed}`);
  }
  await rm(dir, { recursive: true, force: true });
});

test("业务仓库（无 .uiflow-toolkit 标记）：有 features/ 也自动跳过，不误伤", async () => {
  const dir = await fixture({ toolkit: false });
  await mkdir(path.join(dir, "features/order-list/ui/V1"), { recursive: true });
  await writeFile(path.join(dir, "features/order-list/ui/V1/index.tsx"), "export {};\n");
  const r = await checkToolkitScope(dir);
  assert.equal(r.ok, true);
  assert.equal(r.skipped, true);
  await rm(dir, { recursive: true, force: true });
});

test("init 不会把 .uiflow-toolkit 标记复制到业务仓库", async () => {
  const dir = await fixture({ toolkit: false });
  const r = spawnSync(process.execPath, [path.join(REPO, "scripts/init.mjs"), "--target", dir, "--yes"], { encoding: "utf8", env: { ...process.env, UI_FLOW_ROOT: "" } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const { existsSync } = await import("node:fs");
  assert.equal(existsSync(path.join(dir, TOOLKIT_MARKER)), false, "业务仓库不应带工具包标记");
  await rm(dir, { recursive: true, force: true });
});
