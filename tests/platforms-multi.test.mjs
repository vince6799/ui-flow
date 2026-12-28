// M8 多平台测试：按平台/跨平台导入扫描、原生语言扫描、平台审计契约、capture-previews、approve --platform。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { makeFixture, write, gate, writeVariants, writeDesignDirection, writeAuditReport, goodBrief, goodAuditReport, cleanup } from "./helpers/fixture.mjs";
import { scanImports } from "../scripts/scan-imports.mjs";
import { checkPreviews, previewPlan, previewAdapterOf } from "../scripts/capture-previews.mjs";
import { validateAuditReport } from "../scripts/lib/contracts.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { addPlatforms, startPlatforms } from "../scripts/platforms.mjs";

const HUMAN = { env: { UI_FLOW_HUMAN_CONFIRM: "yes" } };
let root, cfg;
before(async () => {
  root = await makeFixture();
  cfg = await loadConfig(root);
  await addPlatforms(root, "macos,android");
  await startPlatforms(root, "macos,android");
  cfg = await loadConfig(root);
});
after(() => cleanup(root));

test("scan-imports 多平台：跨平台导入、_shared、原生语言、被禁第三方库均被拦截；合法导入放行", async () => {
  // web 文件导入移动包 / react-native
  await write(path.join(root, "features/mp/ui/web/V1/index.tsx"), `import { TouchButton } from "@ui-flow/ui-mobile";\nimport { View } from "react-native";\nimport { DataTable } from "@ui-flow/ui";\nexport default DataTable;\n`);
  // macos 桌面文件：允许 @ui-flow/ui + @ui-flow/ui-desktop；禁止 react-native / @tauri-apps/api / 深度导入
  await write(path.join(root, "features/mp/ui/macos/V1/index.tsx"), `import { TonicMountDesktop } from "@ui-flow/ui-desktop";\nimport { TonicMount } from "@ui-flow/ui";\nimport { getCurrentWindow } from "@tauri-apps/api/window";\nimport { View } from "react-native";\nexport default TonicMountDesktop;\n`);
  // android 移动文件：允许 @ui-flow/ui-mobile；禁止 antd / @ui-flow/ui（跨平台）
  await write(path.join(root, "features/mp/ui/android/V1/index.tsx"), `import { TouchButton } from "@ui-flow/ui-mobile";\nimport { Button } from "antd";\nimport { DataTable } from "@ui-flow/ui";\nexport default TouchButton;\n`);
  // _shared 不得导入任何平台 UI 包
  await write(path.join(root, "features/mp/ui/_shared/util.ts"), `import { TonicMount } from "@ui-flow/ui";\nexport const u = TonicMount;\n`);
  // 原生语言（Kotlin）：按平台 bannedImports 拦截
  await write(path.join(root, "features/mp/ui/android/V1/Screen.kt"), `package demo\nimport native-base.Text\nexport\n`);

  const r = await scanImports(root, cfg);
  assert.equal(r.ok, false);
  const j = r.violations.join("\n");
  assert.ok(j.includes("web/V1/index.tsx:1") && j.includes("@ui-flow/ui-mobile"), j);
  assert.ok(j.includes("web/V1/index.tsx:2") && j.includes("react-native"), j);
  assert.ok(!j.includes("web/V1/index.tsx:3"), "web 导入 @ui-flow/ui 应放行");
  assert.ok(j.includes("macos/V1/index.tsx:3") && j.includes("@tauri-apps/api/window"), "业务直接导入 @tauri-apps/api 应被拦");
  assert.ok(j.includes("macos/V1/index.tsx:4") && j.includes("react-native"), "桌面导入 RN 应被拦");
  assert.ok(!j.includes("macos/V1/index.tsx:1"), "桌面导入 @ui-flow/ui-desktop 应放行");
  assert.ok(!j.includes("macos/V1/index.tsx:2"), "桌面（Tauri 同构）导入 @ui-flow/ui 应放行");
  assert.ok(j.includes("android/V1/index.tsx:2") && j.includes("antd"), j);
  assert.ok(j.includes("android/V1/index.tsx:3") && j.includes("@ui-flow/ui\""), j);
  assert.ok(!j.includes("android/V1/index.tsx:1"), "移动导入 @ui-flow/ui-mobile 应放行");
  assert.ok(j.includes("_shared/util.ts:1") && j.includes("_shared"), j);
  assert.ok(j.includes("Screen.kt") && j.includes("native-base"), "Kotlin import 被禁库应被拦");
  await rm(path.join(root, "features/mp"), { recursive: true, force: true });
  assert.equal((await scanImports(root, cfg)).ok, true);
});

test("平台审计契约：macos 需桌面 4 分类、android 需移动 4 分类；缺分类/平台不一致/越界 category 被拒", async () => {
  const macosAudit = JSON.parse(readFileSync("tests/fixtures/agents/claude/platform/audit-report.macos.json", "utf8"));
  const androidAudit = JSON.parse(readFileSync("tests/fixtures/agents/claude/platform/audit-report.android.json", "utf8"));
  const macosDesign = readFileSync("tests/fixtures/agents/claude/platform/design-direction.macos.md", "utf8");
  void macosDesign;

  let r = await validateAuditReport(macosAudit, { feature: "orders", forbiddenCount: 3, platform: "macos", designErrors: [] });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.equal(r.stats.categories_required, 12, "8 基础 + 4 桌面");
  r = await validateAuditReport(androidAudit, { feature: "orders", forbiddenCount: 3, platform: "android", designErrors: [] });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.equal(r.stats.categories_required, 12);

  // macos 缺 dpi-scaling
  const miss = structuredClone(macosAudit);
  miss.checks = miss.checks.filter((c) => c.rule !== "dpi-scaling");
  r = await validateAuditReport(miss, { feature: "orders", forbiddenCount: 3, platform: "macos", designErrors: [] });
  assert.ok(r.errors.some((e) => e.includes("缺少分类「dpi-scaling」")), r.errors.join("\n"));

  // android 缺 touch-target
  const miss2 = structuredClone(androidAudit);
  miss2.checks = miss2.checks.filter((c) => c.rule !== "touch-target");
  r = await validateAuditReport(miss2, { feature: "orders", forbiddenCount: 3, platform: "android", designErrors: [] });
  assert.ok(r.errors.some((e) => e.includes("缺少分类「touch-target」")), r.errors.join("\n"));

  // web 报告不要求平台分类（缺失不报）
  const web = goodAuditReport("orders");
  assert.equal((await validateAuditReport(web, { feature: "orders", forbiddenCount: 3, platform: "web", designErrors: [] })).ok, true);

  // report.platform 与推导平台不一致
  r = await validateAuditReport(macosAudit, { feature: "orders", forbiddenCount: 3, platform: "android", designErrors: [] });
  assert.ok(r.errors.some((e) => e.includes("不一致")), r.errors.join("\n"));

  // 平台专属 category 在 items 中按平台允许/拒绝
  const webItem = structuredClone(web);
  webItem.checks.find((c) => c.rule === "states").status = "fail";
  webItem.items = [{ id: "A1", category: "touch-target", severity: "major", testid: "b", evidence: "e", finding: "f", suggestion: "s" }];
  webItem.blocker_count = 0;
  r = await validateAuditReport(webItem, { feature: "orders", forbiddenCount: 3, platform: "web", designErrors: [] });
  assert.ok(r.errors.some((e) => e.includes("category 非法：touch-target")), r.errors.join("\n"));

  const andItem = structuredClone(androidAudit);
  andItem.checks.find((c) => c.rule === "touch-target").status = "fail";
  andItem.items = [{ id: "A1", category: "touch-target", severity: "major", testid: "btn", evidence: "36dp", finding: "触控目标不足 48dp", suggestion: "最小 48dp" }];
  andItem.blocker_count = 0;
  r = await validateAuditReport(andItem, { feature: "orders", forbiddenCount: 3, platform: "android", designErrors: [] });
  assert.equal(r.ok, true, r.errors.join("\n"));
});

test("capture-previews：平台适配器计划与四态截图校验", async () => {
  assert.equal(previewAdapterOf(cfg, "web"), "playwright");
  assert.equal(previewAdapterOf(cfg, "macos"), "tauri-driver");
  assert.equal(previewAdapterOf(cfg, "android"), "detox/android");

  const pWeb = previewPlan(root, cfg, { feature: "f", platform: "web", variant: { id: "V1", path: "features/f/ui/web/V1", four_states: { success: "specs/f/previews/web/V1-success.png" } }, state: "success" });
  assert.ok(pWeb.command.includes("playwright") && pWeb.command.includes("?state=success") && pWeb.outFile.includes("V1-success.png"), pWeb.command);
  const pMac = previewPlan(root, cfg, { feature: "f", platform: "macos", variant: { id: "V1", path: "features/f/ui/macos/V1", four_states: {} }, state: "error" });
  assert.ok(pMac.command.includes("tauri-driver") && pMac.adapter === "tauri-driver", pMac.command);
  const pAnd = previewPlan(root, cfg, { feature: "f", platform: "android", variant: { id: "V1", path: "features/f/ui/android/V1", four_states: {} }, state: "empty" });
  assert.ok(pAnd.command.includes("detox") && pAnd.adapter === "detox/android", pAnd.command);

  // 校验：feature 截图缺失 → fail；补上 → pass
  await write(path.join(root, "specs/cap-demo/brief.md"), goodBrief("cap-demo", { platforms: ["macos"] }));
  gate(["init", "--feature", "cap-demo"], { root });
  await writeDesignDirection(root, "cap-demo");
  await writeAuditReport(root, "cap-demo", "V1", {}, { platform: "macos" });
  await writeVariants(root, "cap-demo", { id: "V1", platform: "macos" });
  assert.equal(gate(["ready", "--feature", "cap-demo", "--variants", "specs/cap-demo/variants.json"], { root }).status, 0);
  let r = await checkPreviews(root, cfg, { feature: "cap-demo" });
  assert.equal(r.ok, true, r.missing.join("\n"));
  await rm(path.join(root, "specs/cap-demo/previews/macos/V1-error.png"));
  r = await checkPreviews(root, cfg, { feature: "cap-demo", platform: "macos" });
  assert.equal(r.ok, false);
  assert.ok(r.missing.some((m) => m.includes("V1-error.png")));
  await write(path.join(root, "specs/cap-demo/previews/macos/V1-error.png"), "");
  r = await checkPreviews(root, cfg, { feature: "cap-demo" });
  assert.equal(r.ok, false, "空文件应视为缺失");
});

test("gate approve --platform：必须与变体平台一致；一致时正常通过", async () => {
  await write(path.join(root, "specs/plat-approve/brief.md"), goodBrief("plat-approve"));
  gate(["init", "--feature", "plat-approve"], { root });
  await writeDesignDirection(root, "plat-approve");
  await writeAuditReport(root, "plat-approve", "V1");
  await writeVariants(root, "plat-approve", { id: "V1", platform: "web" });
  assert.equal(gate(["ready", "--feature", "plat-approve", "--variants", "specs/plat-approve/variants.json"], { root }).status, 0);

  let r = gate(["approve", "--feature", "plat-approve", "--by", "张三", "--variant", "V1", "--platform", "macos"], { root, ...HUMAN });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("PLATFORM_MISMATCH"), r.stderr);

  r = gate(["approve", "--feature", "plat-approve", "--by", "张三", "--variant", "V1", "--platform", "web"], { root, ...HUMAN });
  assert.equal(r.status, 0, r.stderr);
  const g = JSON.parse(readFileSync(path.join(root, "specs/plat-approve/gate.json"), "utf8"));
  assert.equal(g.state, "ui_approved");
  assert.equal(g.approvals[0].platform, "web");
});
