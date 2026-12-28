#!/usr/bin/env node
// 迁移 ui-flow 协议 v1 → v2.0（多平台）。
//   node scripts/migrate-v2.mjs [--root <repo>] [--dry-run]
//
// 迁移内容：
//   - brief.md：frontmatter 补 platforms: [web]
//   - 目录：features/<f>/ui/V<n> → features/<f>/ui/web/V<n>；previews/V<n>-*.png → previews/web/
//   - gate.json：schema_version 2、platforms[]、variants[].platform、approvals[].platform、
//                view_locks/view_verified（取代 dom_lock_path/dom_verified）、history 追加 migrate 记录
//   - variants.json / api-integration.json 同步重写；dom-lock.json → view-lock.web.json
// history 不改写，仅在末尾追加 migrate（from=to=当前 state）。

import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fail, ok, parseArgs, parseArgs as _p, warn } from "./lib/cli.mjs";
import { normalizePlatforms } from "./lib/platforms.mjs";
import { isFile, nowIso, resolveRoot, today } from "./lib/paths.mjs";
import { parseFrontmatter } from "./lib/brief.mjs";

function legacyVariantPath(relPath, platform) {
  const m = /^features\/([a-z0-9][a-z0-9-]*)\/ui\/V([1-9][0-9]*)$/.exec(relPath);
  if (m) return `features/${m[1]}/ui/${platform}/V${m[2]}`;
  return relPath;
}

function platformizePreview(relPath, feature, platform) {
  const m = new RegExp(`^specs/${feature}/previews/(V[1-9][0-9]*-[a-z]+\\.png)$`).exec(relPath);
  return m ? `specs/${feature}/previews/${platform}/${m[1]}` : relPath;
}

export async function migrateRepo(root, { dryRun = false } = {}) {
  const changes = [];
  const warnings = [];
  let errors = 0;
  const specsDir = path.join(root, "specs");
  const entries = await readdir(specsDir, { withFileTypes: true }).catch(() => []);

  async function moveFile(oldRel, newRel) {
    const src = path.join(root, oldRel);
    const dst = path.join(root, newRel);
    if (!(await stat(src).catch(() => null))) return;
    if (oldRel === newRel) return;
    if (await stat(dst).catch(() => null)) {
      warnings.push(`目标已存在，跳过移动：${newRel}`);
      return;
    }
    changes.push(`move ${oldRel} → ${newRel}`);
    if (dryRun) return;
    await mkdir(path.dirname(dst), { recursive: true });
    await rename(src, dst);
  }

  // brief platforms（feature 级）
  async function readBriefPlatforms(feature) {
    const file = path.join(specsDir, feature, "brief.md");
    if (!isFile(file)) return null;
    const text = await readFile(file, "utf8");
    const fm = parseFrontmatter(text).frontmatter;
    if (!fm) return null;
    if (fm.platforms !== undefined) {
      const np = normalizePlatforms(fm.platforms);
      return np.ok ? { platforms: np.platforms, hasField: true, text, fm } : { platforms: ["web"], hasField: true, text, fm, invalid: np.error };
    }
    // 无论有无 brief platforms，都按 web 迁移并写回
    const lines = text.split("\n");
    const idx = lines.findIndex((l) => /^feature:/.test(l));
    const insertAt = idx >= 0 ? idx + 1 : 1;
    lines.splice(insertAt, 0, "platforms: [web]");
    const newText = lines.join("\n");
    changes.push(`specs/${feature}/brief.md: frontmatter 补 platforms: [web]`);
    if (!dryRun) await writeFile(file, newText);
    return { platforms: ["web"], hasField: false, text: newText };
  }

  for (const e of entries.filter((x) => x.isDirectory() && !x.name.startsWith("_"))) {
    const feature = e.name;
    const gateFile = path.join(specsDir, feature, "gate.json");
    if (!isFile(gateFile)) continue;
    const gate = JSON.parse(await readFile(gateFile, "utf8"));

    const brief = await readBriefPlatforms(feature);
    if (brief?.invalid) warnings.push(`specs/${feature}/brief.md platforms 非法（${brief.invalid}），按 [web] 迁移`);
    const platforms = brief?.platforms ?? ["web"];

    // 已经迁移过的 v2 且没有 dom_* 字段 → 跳过
    const isLegacy = gate.schema_version !== 2 || gate.api_integration?.dom_lock_path || gate.api_integration?.dom_verified !== undefined;
    if (!isLegacy) continue;

    // 变体与目录
    const variants = (gate.variants ?? []).map((v) => {
      const platform = v.platform ?? "web";
      const oldPath = v.path;
      const newPath = legacyVariantPath(oldPath, platform);
      const four_states = {};
      for (const [state, p] of Object.entries(v.four_states ?? {})) {
        four_states[state] = platformizePreview(p, feature, platform);
      }
      return { ...v, platform, path: newPath, four_states, __oldPath: oldPath, __oldStates: v.four_states ?? {} };
    });
    for (const v of variants) {
      await moveFile(v.__oldPath, v.path);
      for (const state of Object.keys(v.four_states)) {
        await moveFile(v.__oldStates[state], v.four_states[state]);
      }
    }
    // checklist 里引用的路径无需迁移（不涉及平台）

    // approvals / rejections 补 platform
    const variantPlatform = (vid) => variants.find((v) => v.id === vid)?.platform ?? "web";
    const approvals = (gate.approvals ?? []).map((a) => ({ ...a, platform: a.platform ?? variantPlatform(a.variant_id) }));
    const rejections = (gate.rejections ?? []).map((r) => ({ ...r, platform: r.platform ?? (r.variant_id ? variantPlatform(r.variant_id) : undefined) }));

    // api_integration：dom_lock → view_locks / view_verified
    let apiIntegration = gate.api_integration ?? null;
    if (apiIntegration) {
      const ai = { ...apiIntegration };
      const approvedPlatform = variants.find((v) => v.id === gate.approved_variant)?.platform ?? "web";
      if (ai.dom_lock_path) {
        const oldLock = ai.dom_lock_path;
        const newLock = `specs/${feature}/view-lock.${approvedPlatform}.json`;
        if (oldLock !== newLock) {
          await moveFile(oldLock, newLock);
          ai.view_locks = { ...(ai.view_locks ?? {}), [approvedPlatform]: newLock };
        } else {
          ai.view_locks = { ...(ai.view_locks ?? {}), [approvedPlatform]: oldLock };
        }
        delete ai.dom_lock_path;
      }
      if (ai.dom_verified !== undefined) {
        ai.view_verified = { ...(ai.view_verified ?? {}), [approvedPlatform]: ai.dom_verified === true };
        delete ai.dom_verified;
      }
      apiIntegration = ai;
    }

    const next = {
      schema_version: 2,
      feature,
      platforms,
      state: gate.state,
      ui_approved: gate.ui_approved,
      approved_variant: gate.approved_variant,
      variants: variants.map(({ __oldPath, __oldStates, ...v }) => v),
      approvals,
      rejections,
      api_integration: apiIntegration,
      history: [
        ...(gate.history ?? []),
        { at: nowIso(), event: "migrate", from: gate.state, to: gate.state, actor_type: "human", by: "migrate-v2", detail: "v1→v2: platforms=[" + platforms.join(",") + "], view_locks" },
      ],
    };
    changes.push(`specs/${feature}/gate.json: v${gate.schema_version ?? 1} → v2（platforms=${platforms.join(",")}）`);
    if (!dryRun) await writeFile(gateFile, JSON.stringify(next, null, 2) + "\n");

    // variants.json 重写
    const variantsFile = path.join(specsDir, feature, "variants.json");
    if (isFile(variantsFile)) {
      const list = JSON.parse(await readFile(variantsFile, "utf8"));
      if (Array.isArray(list)) {
        const migrated = list.map((v) => {
          const platform = v.platform ?? "web";
          const four_states = Object.fromEntries(Object.entries(v.four_states ?? {}).map(([s, p]) => [s, platformizePreview(p, feature, platform)]));
          return { ...v, platform, path: legacyVariantPath(v.path, platform), four_states };
        });
        changes.push(`specs/${feature}/variants.json: 补 platform 并改写路径`);
        if (!dryRun) await writeFile(variantsFile, JSON.stringify(migrated, null, 2) + "\n");
      }
    }
    // api-integration.json 重写
    const aiFile = path.join(specsDir, feature, "api-integration.json");
    if (isFile(aiFile) && apiIntegration) {
      changes.push(`specs/${feature}/api-integration.json: dom_lock → view_locks/view_verified`);
      if (!dryRun) await writeFile(aiFile, JSON.stringify(apiIntegration, null, 2) + "\n");
    }
  }
  return { ok: errors === 0, changes, warnings, migrated: changes.length };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  const r = await migrateRepo(root, { dryRun: !!args["dry-run"] });
  if (r.changes.length === 0) {
    ok("没有需要迁移的内容（已是 v2.0 或 specs/ 为空）");
  } else {
    console.log(`${args["dry-run"] ? "（dry-run）" : ""}迁移 ${r.changes.length} 项：`);
    for (const c of r.changes) console.log(`  - ${c}`);
    for (const w of r.warnings) warn(w);
    if (!args["dry-run"]) ok("迁移完成：请运行 npm run check 与 npm test 验证，并提交变更");
  }
}
