// capture-previews --run：真实执行平台命令生成四态截图；skipped / missing / failed / allow-missing
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeFixture, write, gate, writeVariants, writeDesignDirection, writeAuditReport, goodBrief, cleanup } from "./helpers/fixture.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { runPreviews, checkPreviews } from "../scripts/capture-previews.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
let root, cfg;
before(async () => {
  root = await makeFixture();
  cfg = await loadConfig(root);
  await write(path.join(root, "specs/cap-run/brief.md"), goodBrief("cap-run"));
  gate(["init", "--feature", "cap-run"], { root });
  await writeDesignDirection(root, "cap-run");
  await writeAuditReport(root, "cap-run", "V1");
  await writeVariants(root, "cap-run", { id: "V1", platform: "web" });
  assert.equal(gate(["ready", "--feature", "cap-run", "--variants", "specs/cap-run/variants.json"], { root }).status, 0);
});
after(() => cleanup(root));

const withPreviewCmd = (cmds) => {
  const c = structuredClone(cfg);
  c.platforms.web.previewCommand = cmds;
  return c;
};

test("--run：自定义 previewCommand 真实执行并生成四态截图；产物齐全后 --check 通过", async () => {
  const previewDir = path.join(root, "specs/cap-run/previews/web");
  await rm(previewDir, { recursive: true, force: true });
  const c = withPreviewCmd([process.execPath, "-e", "require('fs').writeFileSync(process.argv[1], 'png-bytes')", "{outFile}"]);
  const r = await runPreviews(root, c, { feature: "cap-run" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.total, 4);
  assert.equal(r.ran, 4);
  assert.equal(r.failed.length + r.missing.length + r.skipped.length, 0);
  const chk = await checkPreviews(root, cfg, { feature: "cap-run" });
  assert.equal(chk.ok, true, chk.missing.join("\n"));
  const buf = readFileSync(path.join(previewDir, "V1-success.png"), "utf8");
  assert.equal(buf, "png-bytes");
});

test("--run：命令失败、产物缺失、工具缺失分别进入 failed / failed / missing；allow-missing 放行缺失", async () => {
  // 失败命令（exit 3）
  let r = await runPreviews(root, withPreviewCmd([process.execPath, "-e", "process.exit(3)"]), { feature: "cap-run" });
  assert.equal(r.ok, false);
  assert.equal(r.failed.length, 4);

  // 命令成功但不产出文件 → failed
  await rm(path.join(root, "specs/cap-run/previews/web"), { recursive: true, force: true });
  r = await runPreviews(root, withPreviewCmd([process.execPath, "-e", "process.exit(0)"]), { feature: "cap-run" });
  assert.equal(r.ok, false);
  assert.ok(r.failed.every((f) => f.reason.includes("产物缺失或为空")), JSON.stringify(r.failed));

  // 工具缺失 → missing；默认失败，allow-missing 放行
  const missingCfg = withPreviewCmd(["definitely-not-exist-cmd-xyz-12345", "{outFile}"]);
  r = await runPreviews(root, missingCfg, { feature: "cap-run" });
  assert.equal(r.ok, false);
  assert.equal(r.missing.length, 4);
  r = await runPreviews(root, missingCfg, { feature: "cap-run", allowMissing: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.missing.length, 4);
});

test("--run：适配器无直接命令且未配置 previewCommand → skipped（不失败）", async () => {
  // 用 android 变体测试 detox 默认无 argv
  await write(path.join(root, "specs/cap-and/brief.md"), goodBrief("cap-and", { platforms: ["android"] }));
  const { addPlatforms, startPlatforms } = await import("../scripts/platforms.mjs");
  await addPlatforms(root, "android");
  await startPlatforms(root, "android");
  gate(["init", "--feature", "cap-and"], { root });
  await writeDesignDirection(root, "cap-and");
  await writeAuditReport(root, "cap-and", "V1", {}, { platform: "android" });
  await writeVariants(root, "cap-and", { id: "V1", platform: "android" });
  const cfg2 = await loadConfig(root);
  assert.equal(gate(["ready", "--feature", "cap-and", "--variants", "specs/cap-and/variants.json"], { root }).status, 0);
  const r = await runPreviews(root, cfg2, { feature: "cap-and", platform: "android" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.ran, 0);
  assert.equal(r.skipped.length, 4);
  assert.ok(r.skipped[0].reason.includes("previewCommand"));
});

test("CLI --run：读取仓库配置中的 previewCommand 执行并输出汇总", async () => {
  const cfgFile = path.join(root, "ui-flow.config.json");
  const saved = readFileSync(cfgFile, "utf8");
  const raw = JSON.parse(saved);
  raw.platforms.web.previewCommand = [process.execPath, "-e", "require('fs').writeFileSync(process.argv[1], 'cli-png')", "{outFile}"];
  await writeFile(cfgFile, JSON.stringify(raw, null, 2));
  await rm(path.join(root, "specs/cap-run/previews/web"), { recursive: true, force: true });
  const cli = spawnSync(process.execPath, [path.join(REPO, "scripts/capture-previews.mjs"), "--root", root, "--feature", "cap-run", "--run"], { encoding: "utf8", env: { ...process.env, UI_FLOW_ROOT: "" } });
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  assert.ok(cli.stdout.includes("截图执行：4/4 生成成功"), cli.stdout);
  const chk = spawnSync(process.execPath, [path.join(REPO, "scripts/capture-previews.mjs"), "--root", root, "--feature", "cap-run", "--check"], { encoding: "utf8", env: { ...process.env, UI_FLOW_ROOT: "" } });
  assert.equal(chk.status, 0, chk.stderr);
  await writeFile(cfgFile, saved);
  const tmp = await mkdtemp(path.join(tmpdir(), "cap-teardown-"));
  await rm(tmp, { recursive: true, force: true });
  void existsSync;
});
