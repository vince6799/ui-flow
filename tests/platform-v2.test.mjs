import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { makeFixture, write, gate, check, cleanup, writeVariants, writeDesignDirection, writeAuditReport, goodBrief } from "./helpers/fixture.mjs";
import { lintBrief } from "../scripts/lib/brief.mjs";
import { createGate, transition, assertGateShape, replayHistory } from "../scripts/lib/state-machine.mjs";
import { migrateRepo } from "../scripts/migrate-v2.mjs";
import { renderTokens, checkTokens, writeTokens, loadTokensJson } from "../scripts/gen-tokens.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { PLATFORMS, defaultPlatformConfig } from "../scripts/lib/platforms.mjs";
import { addPlatforms, startPlatforms } from "../scripts/platforms.mjs";

const HUMAN = { actorType: "human", by: "张三" };
const V = (id, platform, feature = "demo") => ({
  id, platform, title: `${id} layout`, path: `features/${feature}/ui/${platform}/${id}`,
  four_states: Object.fromEntries(["empty", "loading", "error", "success"].map((s) => [s, `specs/${feature}/previews/${platform}/${id}-${s}.png`])),
  checklist_ref: `specs/${feature}/checklist.md`,
});

let root;
before(async () => { root = await makeFixture(); });
after(() => cleanup(root));

test("brief platforms：必填、取值合法、无重复；多平台允许", async () => {
  let r = await lintBrief(goodBrief("platform-demo", { platforms: ["web", "macos"] }), { feature: "platform-demo" });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.deepEqual(r.stats.platforms, ["web", "macos"]);

  r = await lintBrief(goodBrief("platform-demo").replace(/^platforms: .*$/m, ""), { feature: "platform-demo" });
  assert.ok(r.errors.some((e) => e.includes('缺少必填字段 "platforms"')), r.errors.join("\n"));

  r = await lintBrief(goodBrief("platform-demo", { platforms: ["tvos"] }), { feature: "platform-demo" });
  assert.ok(r.errors.some((e) => e.includes("platforms")), r.errors.join("\n"));

  r = await lintBrief(goodBrief("platform-demo", { platforms: ["web", "web"] }), { feature: "platform-demo" });
  assert.ok(r.errors.some((e) => e.includes("重复")), r.errors.join("\n"));

  r = await lintBrief(goodBrief("platform-demo").replace(/^platforms: .*$/m, "platforms: web"), { feature: "platform-demo" });
  assert.ok(r.errors.some((e) => e.includes("数组语法")), r.errors.join("\n"));
});

test("状态机 v2：ready 从 brief 同步 platforms；每个声明平台必须有变体；未声明平台变体被拒", async () => {
  let g = createGate("demo");
  assert.equal(g.schema_version, 2);
  await assert.rejects(transition(g, "ready", { variants: [V("V1", "web")], platforms: ["web", "macos"] }), (e) => e.code === "PLATFORM_VARIANT_MISSING");
  await assert.rejects(transition(g, "ready", { variants: [V("V1", "macos")], platforms: ["web"] }), (e) => e.code === "VARIANT_PLATFORM_UNDECLARED");
  await assert.rejects(transition(g, "ready", { variants: [V("V1", "web")], platforms: [] }), (e) => e.code === "INVALID_PLATFORMS");
  // 旧目录布局（无平台段）不再合法
  await assert.rejects(transition(g, "ready", { variants: [{ ...V("V1", "web"), path: "features/demo/ui/V1" }], platforms: ["web"] }), (e) => e.code === "INVALID_VARIANT");
  // 多平台：每个声明平台都要有变体
  const r = await transition(g, "ready", { variants: [V("V1", "web"), V("V2", "macos")], platforms: ["web", "macos"] });
  assert.deepEqual(r.gate.platforms, ["web", "macos"]);
  assert.equal(r.gate.variants.length, 2);
  assert.deepEqual(await assertGateShape(r.gate), []);
  assert.deepEqual(replayHistory(r.gate), []);
});

test("状态机 v2：approve 自动填 platform；integrate 要求每个平台 view_locks 且 view_verified=true", async () => {
  let g = createGate("demo");
  g = (await transition(g, "ready", { variants: [V("V1", "web")], platforms: ["web"] })).gate;
  g = (await transition(g, "approve", { variant_id: "V1", by: "张三" }, HUMAN)).gate;
  assert.equal(g.approvals[0].platform, "web");
  const base = { openapi_ref: "api/openapi.yaml#/x", dto_map_path: "specs/demo/api-map.json", view_locks: { web: "specs/demo/view-lock.web.json" }, view_verified: { web: true }, conflicts: [], files: ["features/demo/api/a.ts"], integrated_at: "2025-01-02T00:00:00Z" };

  // 缺 view_locks / view_verified 键（schema minProperties）→ INVALID_INTEGRATION；键在但目标平台缺失 → VIEW_LOCK_MISSING
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_locks: {}, view_verified: {} } }), (e) => e.code === "INVALID_INTEGRATION");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_locks: { macos: "specs/demo/view-lock.macos.json" }, view_verified: { macos: true } } }), (e) => e.code === "VIEW_LOCK_MISSING");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_verified: { web: false } } }), (e) => e.code === "PLATFORM_VIEW_UNVERIFIED");
  await assert.rejects(transition(g, "integrate", { integration: { ...base, view_verified: { web: true, ios: true } } }), (e) => e.code === "INVALID_INTEGRATION");
  const ok = await transition(g, "integrate", { integration: base });
  assert.equal(ok.gate.state, "api_integrated");
  assert.deepEqual(await assertGateShape(ok.gate), []);
  assert.deepEqual(replayHistory(ok.gate), []);

  // 多平台 feature：集成必须覆盖全部声明平台
  let m = createGate("multi", undefined, ["web", "macos"]);
  m = (await transition(m, "ready", { variants: [V("V1", "web", "multi"), V("V2", "macos", "multi")], platforms: ["web", "macos"] })).gate;
  m = (await transition(m, "approve", { variant_id: "V1", by: "张三" }, HUMAN)).gate;
  await assert.rejects(transition(m, "integrate", { integration: base }), (e) => e.code === "VIEW_LOCK_MISSING");
  const both = { ...base, view_locks: { web: "specs/multi/view-lock.web.json", macos: "specs/multi/view-lock.macos.json" }, view_verified: { web: true, macos: true } };
  assert.equal((await transition(m, "integrate", { integration: both })).gate.state, "api_integrated");
});

test("gate.mjs ready：platforms 来自 brief；目录布局 ui/<platform>/V<n> 与 previews/<platform>/", async () => {
  await write(path.join(root, "specs/two-plat/brief.md"), goodBrief("two-plat", { platforms: ["web", "macos"] }));
  assert.equal(gate(["init", "--feature", "two-plat"], { root }).status, 0);
  await writeDesignDirection(root, "two-plat");

  // 只有 web 变体，且 macos 尚未启用 → 提示先 platforms add
  await writeVariants(root, "two-plat", { id: "V1", platform: "web" });
  let r = gate(["ready", "--feature", "two-plat", "--variants", "specs/two-plat/variants.json"], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("尚未在本仓库启用") && r.stderr.includes("platforms add macos"), r.stderr);

  // 加入待办任务(未启用) → 仍提示先 start；用户确认 start 后：仍缺 macos 变体 → PLATFORM_VARIANT_MISSING
  await addPlatforms(root, "macos");
  r = gate(["ready", "--feature", "two-plat", "--variants", "specs/two-plat/variants.json"], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("platforms start macos"), r.stderr);
  await startPlatforms(root, "macos");
  r = gate(["ready", "--feature", "two-plat", "--variants", "specs/two-plat/variants.json"], { root });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("PLATFORM_VARIANT_MISSING"), r.stderr);

  // 补 macos V2 → ready 成功
  await writeVariants(root, "two-plat", { id: "V2", platform: "macos", append: true });
  r = gate(["ready", "--feature", "two-plat", "--variants", "specs/two-plat/variants.json"], { root });
  assert.equal(r.status, 0, r.stderr);
  const g = JSON.parse(readFileSync(path.join(root, "specs/two-plat/gate.json"), "utf8"));
  assert.deepEqual(g.platforms, ["web", "macos"]);
  assert.equal(g.variants[0].path, "features/two-plat/ui/web/V1");
  assert.equal(g.variants[1].path, "features/two-plat/ui/macos/V2");
});

async function legacyV1Fixture(dir, feature) {
  const oldGate = {
    schema_version: 1,
    feature,
    state: "api_integrated",
    ui_approved: true,
    approved_variant: "V1",
    variants: [{ id: "V1", title: "Baseline", path: `features/${feature}/ui/V1`, four_states: Object.fromEntries(["empty", "loading", "error", "success"].map((s) => [s, `specs/${feature}/previews/V1-${s}.png`])), checklist_ref: `specs/${feature}/checklist.md` }],
    approvals: [{ id: "AP-001", by: "张三", role: "human", at: "2025-01-01T00:00:00Z", variant_id: "V1", checklist_ref: `specs/${feature}/checklist.md` }],
    rejections: [],
    api_integration: { openapi_ref: "api/openapi.yaml#/paths/~1v1~1x", dto_map_path: `specs/${feature}/api-map.json`, dom_lock_path: `specs/${feature}/dom-lock.json`, dom_verified: true, conflicts: [], files: [`features/${feature}/api/index.ts`], integrated_at: "2025-01-02T00:00:00Z" },
    history: [
      { at: "2025-01-01T00:00:00Z", event: "init", from: "draft", to: "draft", actor_type: "agent" },
      { at: "2025-01-01T01:00:00Z", event: "ready", from: "draft", to: "ui_ready", actor_type: "agent" },
      { at: "2025-01-01T02:00:00Z", event: "approve", from: "ui_ready", to: "ui_approved", actor_type: "human", by: "张三" },
      { at: "2025-01-02T00:00:00Z", event: "integrate", from: "ui_approved", to: "api_integrated", actor_type: "agent" },
    ],
  };
  await write(path.join(dir, `specs/${feature}/gate.json`), JSON.stringify(oldGate, null, 2));
  await write(path.join(dir, `specs/${feature}/brief.md`), goodBrief(feature).replace(/^platforms: .*\n/m, ""));
  for (const s of ["empty", "loading", "error", "success"]) await write(path.join(dir, `specs/${feature}/previews/V1-${s}.png`), "png\n");
  await mkdir(path.join(dir, `features/${feature}/ui/V1`), { recursive: true });
  await writeFile(path.join(dir, `features/${feature}/ui/V1/index.tsx`), "export {};\n");
  await write(path.join(dir, `specs/${feature}/variants.json`), JSON.stringify([{ id: "V1", title: "Baseline", path: `features/${feature}/ui/V1`, four_states: { empty: `specs/${feature}/previews/V1-empty.png`, loading: `specs/${feature}/previews/V1-loading.png`, error: `specs/${feature}/previews/V1-error.png`, success: `specs/${feature}/previews/V1-success.png` }, checklist_ref: `specs/${feature}/checklist.md`, notes: "" }], null, 2));
  await write(path.join(dir, `specs/${feature}/dom-lock.json`), JSON.stringify({ nodes: [{ testid: "dt-root" }] }));
  await write(path.join(dir, `specs/${feature}/api-map.json`), "{}\n");
  await write(path.join(dir, `specs/${feature}/api-integration.json`), JSON.stringify(oldGate.api_integration, null, 2));
}

test("migrate-v2：v1 → v2 目录迁移、gate/variants/brief/api-integration 重写、history 追加 migrate", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(path.join(tmpdir(), "ui-flow-mig-"));
  await legacyV1Fixture(dir, "legacy-demo");

  // v1 gate 不再满足 v2 Schema
  const before = JSON.parse(readFileSync(path.join(dir, "specs/legacy-demo/gate.json"), "utf8"));
  assert.ok((await assertGateShape(before)).length > 0, "v1 gate 应不满足 v2 schema");

  // dry-run：不改文件
  const dry = await migrateRepo(dir, { dryRun: true });
  assert.ok(dry.changes.length > 0);
  assert.ok(existsSync(path.join(dir, "features/legacy-demo/ui/V1")), "dry-run 不得移动目录");
  assert.equal(JSON.parse(readFileSync(path.join(dir, "specs/legacy-demo/gate.json"), "utf8")).schema_version, 1);

  // 真迁移
  const r = await migrateRepo(dir);
  assert.ok(r.changes.some((c) => c.includes("move features/legacy-demo/ui/V1 → features/legacy-demo/ui/web/V1")), r.changes.join("\n"));
  assert.ok(existsSync(path.join(dir, "features/legacy-demo/ui/web/V1/index.tsx")));
  assert.ok(existsSync(path.join(dir, "specs/legacy-demo/previews/web/V1-success.png")));
  assert.ok(existsSync(path.join(dir, "specs/legacy-demo/view-lock.web.json")));
  assert.ok(!existsSync(path.join(dir, "specs/legacy-demo/dom-lock.json")));

  const g = JSON.parse(readFileSync(path.join(dir, "specs/legacy-demo/gate.json"), "utf8"));
  assert.equal(g.schema_version, 2);
  assert.deepEqual(g.platforms, ["web"]);
  assert.equal(g.variants[0].platform, "web");
  assert.equal(g.variants[0].path, "features/legacy-demo/ui/web/V1");
  assert.equal(g.variants[0].four_states.success, "specs/legacy-demo/previews/web/V1-success.png");
  assert.equal(g.approvals[0].platform, "web");
  assert.deepEqual(g.api_integration.view_locks, { web: "specs/legacy-demo/view-lock.web.json" });
  assert.deepEqual(g.api_integration.view_verified, { web: true });
  assert.equal(g.api_integration.dom_lock_path, undefined);
  assert.equal(g.api_integration.dom_verified, undefined);
  assert.deepEqual(g.history.at(-1).event, "migrate");
  assert.equal(g.history.at(-1).from, "api_integrated");
  assert.equal(g.history.at(-1).to, "api_integrated");
  assert.deepEqual(await assertGateShape(g), []);
  assert.deepEqual(replayHistory(g), []);

  const brief = readFileSync(path.join(dir, "specs/legacy-demo/brief.md"), "utf8");
  assert.ok(/^platforms: \[web\]$/m.test(brief));
  const variants = JSON.parse(readFileSync(path.join(dir, "specs/legacy-demo/variants.json"), "utf8"));
  assert.equal(variants[0].platform, "web");
  assert.equal(variants[0].path, "features/legacy-demo/ui/web/V1");
  const ai = JSON.parse(readFileSync(path.join(dir, "specs/legacy-demo/api-integration.json"), "utf8"));
  assert.deepEqual(ai.view_locks, { web: "specs/legacy-demo/view-lock.web.json" });

  // 幂等：再跑一次无变更
  const again = await migrateRepo(dir);
  assert.equal(again.changes.length, 0);
  await rm(dir, { recursive: true, force: true });
});

test("tokens.json 单一真源：生成 5 个产物；缺生成物或手改 CSS/令牌后 check 失败", async () => {
  const json = await loadTokensJson(root);
  const out = renderTokens(json);
  assert.deepEqual(Object.keys(out).sort(), ["design/generated/compose/Tokens.kt", "design/generated/rn/tokens.ts", "design/generated/swift/Tokens.swift", "design/generated/winui/Tokens.xaml", "design/tokens.css"]);
  assert.ok(out["design/tokens.css"].includes("--uiflow-color-primary: #2f6fed;"));
  assert.ok(out["design/tokens.css"].includes('[data-uiflow-color-mode="dark"]'));
  assert.ok(out["design/generated/swift/Tokens.swift"].includes("public static let primary = Color(red:"));
  assert.ok(out["design/generated/compose/Tokens.kt"].includes("val colorPrimary = Color(0xFF2F6FED)"));
  assert.ok(out["design/generated/winui/Tokens.xaml"].includes('x:Key="UiFlowColorPrimary"'));
  assert.ok(out["design/generated/rn/tokens.ts"].includes('"color-primary": "#2f6fed"'));

  assert.equal((await checkTokens(root)).ok, true);

  // 手改 tokens.css → 失败
  await writeFile(path.join(root, "design/tokens.css"), "--uiflow-color-primary: #000000;\n");
  let r = await checkTokens(root);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes("design/tokens.css") && p.includes("不一致")));
  await writeTokens(root);
  assert.equal((await checkTokens(root)).ok, true);

  // 改 tokens.json 不重新生成 → 失败
  const mod = structuredClone(json);
  mod.tokens["color-brand-new"] = "#123456";
  await writeFile(path.join(root, "design/tokens.json"), JSON.stringify(mod, null, 2));
  r = await checkTokens(root);
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes("design/tokens.css")));
  await writeTokens(root);
  assert.equal((await checkTokens(root)).ok, true);
  assert.ok((await readFile(path.join(root, "design/tokens.css"), "utf8")).includes("--uiflow-color-brand-new: #123456;"));

  // ui-flow-check tokens 步骤捕获
  await writeFile(path.join(root, "design/tokens.css"), "broken\n");
  const c = check(["--skip", "brief,gate,outputs"], { root });
  assert.equal(c.status, 1);
  assert.ok(c.stdout.includes("✗ tokens"), c.stdout);
  await writeTokens(root);
  await writeFile(path.join(root, "design/tokens.json"), JSON.stringify(json, null, 2));
  await writeTokens(root);
});

test("配置模型：ui-flow.config.json#platforms 覆盖六个平台（决策 D1=B Tauri / D2=A RN）", async () => {
  const cfg = await loadConfig(root);
  assert.deepEqual(Object.keys(cfg.platforms).sort(), [...PLATFORMS].sort());
  for (const p of PLATFORMS) {
    const c = cfg.platforms[p];
    for (const k of ["stack", "uiPackage", "tierDirs", "bannedImports", "importPatterns", "previewAdapter", "viewLockKey"]) {
      assert.ok(c[k] !== undefined, `platforms.${p}.${k} 缺失`);
    }
    assert.ok(c.tierDirs["1"] && c.tierDirs["2"] && c.tierDirs["3"]);
  }
  const def = defaultPlatformConfig();
  assert.equal(def.web.stack, "react-tonic");
  assert.equal(def.macos.stack, "tauri");
  assert.equal(def.android.stack, "react-native");
  assert.equal(cfg.protocol_version, 2);
});
