// Skill 输出契约校验（v1.1）：design-direction.md 与 audit-report.json。
// 规则来源：skills/design-director/SKILL.md、skills/ui-audit-guidelines/SKILL.md 与各自 references/。

import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadTiers } from "../check-tiers.mjs";
import { effective, parseFrontmatter, splitSections } from "./brief.mjs";

export const DESIGN_DIRECTION_SECTIONS = Object.freeze([
  "## 1. Tone Keywords",
  "## 2. Forbidden",
  "## 3. Tonic Semantic Mapping",
  "## 4. Hierarchy & Density",
  "## 5. Motion & Feedback",
]);

export const AUDIT_CATEGORIES = Object.freeze([
  "alignment", "numbers", "states", "copy", "contrast", "a11y", "motion", "density",
]);
// v2.0 平台专属审计分类（按 brief/gate 的 variant.platform 启停）
export const PLATFORM_AUDIT_CATEGORIES = Object.freeze({
  web: [],
  macos: ["dpi-scaling", "screen-reader", "keyboard-shortcuts", "window-states"],
  windows: ["dpi-scaling", "screen-reader", "keyboard-shortcuts", "window-states"],
  linux: ["dpi-scaling", "screen-reader", "keyboard-shortcuts", "window-states"],
  android: ["touch-target", "dynamic-type", "safe-area", "screen-reader"],
  ios: ["touch-target", "dynamic-type", "safe-area", "screen-reader"],
});
export const ALL_PLATFORM_AUDIT_CATEGORIES = Object.freeze([...new Set(Object.values(PLATFORM_AUDIT_CATEGORIES).flat())]);
export const ALL_AUDIT_CATEGORIES = Object.freeze([...AUDIT_CATEGORIES, ...ALL_PLATFORM_AUDIT_CATEGORIES]);
export function requiredAuditCategories(platform = "web") {
  return [...AUDIT_CATEGORIES, ...(PLATFORM_AUDIT_CATEGORIES[platform] ?? [])];
}
export const AUDIT_SEVERITIES = Object.freeze(["blocker", "major", "minor"]);
export const AUDIT_FORBIDDEN_FIELDS = Object.freeze(["patch", "diff", "changes", "fix", "dom", "css"]);

// 不可度量的基调词与禁止效果词
const BAD_TONE_WORDS = ["高级感", "大气", "科技感", "简洁", "简约", "现代感"];
const BANNED_EFFECT_TERMS = ["噪点", "颗粒", "光斑", "辉光", "玻璃拟态", "视差", "3D 翻转", "跑马灯", "emoji 卡片", "渐变紫蓝", "发光边框"];

function bullets(sectionBody) {
  return sectionBody
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+/.test(l) && !/^<!--/.test(l))
    .map((l) => l.replace(/^[-*]\s+/, "").trim())
    .filter((l) => l && !/^（无）$/.test(l));
}

/** 解析 design-direction.md，返回正文各节与禁止清单条数（供 audit 校验 forbidden:n）。 */
export async function parseDesignDirection(text, { feature = null } = {}) {
  const errors = [];
  const { frontmatter, body } = parseFrontmatter(text);
  if (!frontmatter) {
    errors.push("design-direction.md 缺少 YAML frontmatter（--- ... ---）");
  } else {
    if (frontmatter.skill !== "design-director") errors.push(`frontmatter.skill 必须为 design-director，实际「${frontmatter.skill ?? "缺失"}」`);
    if (feature && frontmatter.feature !== feature) errors.push(`frontmatter.feature=${frontmatter.feature} 与目录名 ${feature} 不一致`);
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(frontmatter.updated ?? ""))) errors.push("frontmatter.updated 必须是 YYYY-MM-DD");
  }
  const sections = splitSections(body);
  for (const title of DESIGN_DIRECTION_SECTIONS) if (!sections.has(title)) errors.push(`缺少章节「${title}」`);
  return { frontmatter, sections, errors };
}

/** 从 design-direction.md 提取禁止清单条数（forbidden:n）。 */
export async function countForbidden(text) {
  const { sections } = await parseDesignDirection(text);
  return bullets(sections.get("## 2. Forbidden") ?? "").filter((b) => b.length >= 4).length;
}

/**
 * @returns {Promise<{ok:boolean, errors:string[], stats:object}>}
 */
export async function validateDesignDirection(text, { feature = null, root = null, cfg = null } = {}) {
  const { sections, errors } = await parseDesignDirection(text, { feature });
  const sec = (t) => sections.get(t) ?? "";

  // §1 基调词 5–8 条，必须可度量（- **词** — 含义）
  const toneBullets = bullets(sec("## 1. Tone Keywords"));
  if (toneBullets.length < 5 || toneBullets.length > 8) errors.push(`基调词必须 5–8 条，实际 ${toneBullets.length} 条`);
  for (const b of toneBullets) {
    const m = /^\*\*([^*]+)\*\*\s+[—–-]\s+(.+)$/.exec(b);
    if (!m) {
      errors.push(`基调词格式错误（需 \`- **词** — 可度量的含义\`）：${b}`);
      continue;
    }
    if (BAD_TONE_WORDS.some((w) => m[1].includes(w))) errors.push(`基调词「${m[1]}」不可度量（禁止：${BAD_TONE_WORDS.join("、")}）`);
    if (m[2].trim().length < 4) errors.push(`基调词「${m[1]}」的含义过短，需可度量描述`);
  }

  // §2 禁止清单 ≥ 3 条
  const forbidden = bullets(sec("## 2. Forbidden")).filter((b) => b.length >= 4);
  if (forbidden.length < 3) errors.push(`禁止清单至少 3 条，实际 ${forbidden.length} 条`);
  if (forbidden.some((b) => /^TBD|^TODO/i.test(b))) errors.push("禁止清单包含占位符");

  // §3 对齐表：Tier 列 + Tier 2/3 必须命中 tiers.json 同层级登记
  const tableRows = [];
  for (const line of sec("## 3. Tonic Semantic Mapping").split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|") || /^\|\s*(Area|区域)/i.test(t) || /^\|\s*-+/.test(t)) continue;
    const cells = t.slice(1, -1).split("|").map((c) => c.trim());
    if (cells.length < 3) {
      errors.push(`对齐表行格式错误（需 | Area | component / token | Tier |）：${t}`);
      continue;
    }
    tableRows.push({ area: cells[0], component: cells[1], tier: cells[2], raw: t });
  }
  if (tableRows.length === 0) errors.push("Tonic 语义对齐表至少 1 行");
  const { registry } = root ? await loadTiers(root, cfg ?? { uiPackageDir: "packages/ui" }) : { registry: null };
  for (const row of tableRows) {
    const tm = /^(?:Tier\s*)?([123])$/i.exec(row.tier);
    if (!tm) {
      errors.push(`对齐表 Tier 必须是 1 / 2 / 3，实际「${row.tier}」（行：${row.raw}）`);
      continue;
    }
    const tier = Number(tm[1]);
    if (tier >= 2) {
      if (!row.component) {
        errors.push(`Tier ${tier} 行缺少组件名：${row.raw}`);
        continue;
      }
      if (root) {
        const regs = (registry?.components ?? []).filter((c) => c.tier === tier);
        const hit = regs.some((c) => row.component.includes(c.name) || row.component.includes(c.id));
        if (!hit) {
          errors.push(`对齐表 Tier ${tier} 组件不在 packages/ui/tiers.json 同层级登记中：${row.component}`);
        }
      }
    }
  }

  // §1 / §4 / §5 不得要求使用被禁止效果
  for (const title of ["## 1. Tone Keywords", "## 4. Hierarchy & Density", "## 5. Motion & Feedback"]) {
    const body = sec(title).replace(/<!--[\s\S]*?-->/g, "");
    for (const term of BANNED_EFFECT_TERMS) {
      if (body.includes(term)) errors.push(`章节「${title}」出现被禁止效果「${term}」（基调词/层次/动效不得要求使用装饰性效果）`);
    }
  }

  // §4 层次与密度、§5 动效必须有效内容
  for (const title of ["## 4. Hierarchy & Density", "## 5. Motion & Feedback"]) {
    if (!effective(sec(title))) errors.push(`章节「${title}」没有有效内容`);
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: { tone_keywords: toneBullets.length, forbidden: forbidden.length, alignment_rows: tableRows.length },
  };
}

function walkKeys(obj, cb, trail = "$") {
  if (Array.isArray(obj)) obj.forEach((v, i) => walkKeys(v, cb, `${trail}[${i}]`));
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      cb(k, `${trail}.${k}`);
      walkKeys(v, cb, `${trail}.${k}`);
    }
  }
}

/**
 * @param {object} report 已解析的 audit-report.json
 * @param {{feature?:string|null, forbiddenCount?:number, designErrors?:string[], platform?:string|null}} opts
 *   platform：variant.platform（由 gate 推导）；缺省取 report.platform 或 "web"
 * @returns {Promise<{ok:boolean, errors:string[], stats:object}>}
 */
export async function validateAuditReport(report, { feature = null, forbiddenCount = null, designErrors = null, platform = null } = {}) {
  const errors = [];
  if (report === null || typeof report !== "object" || Array.isArray(report)) {
    return { ok: false, errors: ["audit-report.json 必须是 JSON 对象"], stats: {} };
  }
  if (report.schema_version !== 1) errors.push("schema_version 必须为 1");
  if (report.skill !== "ui-audit-guidelines") errors.push(`skill 必须为 ui-audit-guidelines，实际「${report.skill}」`);
  if (feature && report.feature !== feature) errors.push(`feature=${report.feature} 与目录名 ${feature} 不一致`);
  if (!/^V[1-9][0-9]*$/.test(String(report.variant ?? ""))) errors.push("variant 必须是 V<n>");
  if (!/^\d{4}-\d{2}-\d{2}T/.test(String(report.audited_at ?? ""))) errors.push("audited_at 必须是 ISO 时间");
  if (!/design-direction\.md$/.test(String(report.baseline ?? ""))) errors.push("baseline 必须指向 design-direction.md");
  if (designErrors && designErrors.length) errors.push(`基线 design-direction.md 未通过契约：${designErrors[0]}`);
  // 平台维度（v2.0）：report.platform 可选；若给出必须合法并与推导平台一致
  if (report.platform !== undefined && !Object.prototype.hasOwnProperty.call(PLATFORM_AUDIT_CATEGORIES, report.platform)) {
    errors.push(`platform 非法：${report.platform}`);
  }
  const effectivePlatform = platform ?? report.platform ?? "web";
  if (platform && report.platform !== undefined && report.platform !== platform) {
    errors.push(`report.platform=${report.platform} 与 variant.platform=${platform} 不一致`);
  }
  if (effectivePlatform && platform && !PLATFORM_AUDIT_CATEGORIES[effectivePlatform]) {
    errors.push(`platform 非法：${effectivePlatform}`);
  }

  // 越界字段：禁止任何可直接应用的修改内容
  walkKeys(report, (k, p) => {
    if (AUDIT_FORBIDDEN_FIELDS.includes(k.toLowerCase())) errors.push(`报告不得包含可直接应用的修改内容（越界字段 ${p}）`);
  });

  const checks = Array.isArray(report.checks) ? report.checks : [];
  const items = Array.isArray(report.items) ? report.items : [];
  if (!Array.isArray(report.checks)) errors.push("checks 必须是数组");
  if (!Array.isArray(report.items)) errors.push("items 必须是数组");

  for (const [i, c] of checks.entries()) {
    if (!c || typeof c !== "object") { errors.push(`checks[${i}] 必须是对象`); continue; }
    if (typeof c.rule !== "string" || !c.rule) errors.push(`checks[${i}].rule 缺失`);
    if (!["pass", "fail", "na"].includes(c.status)) errors.push(`checks[${i}].status 必须是 pass|fail|na`);
    if (c.status === "na" && !String(c.note ?? "").trim()) errors.push(`checks[${i}] 为 na 时必须写 note`);
  }
  const byRule = new Map();
  for (const c of checks) if (c?.rule) byRule.set(c.rule, c);

  // 固定分类 + 该平台的专属分类必须各有一条（平台专属分类按平台启停）
  for (const cat of requiredAuditCategories(effectivePlatform)) if (!byRule.has(cat)) errors.push(`checks[] 缺少分类「${cat}」`);

  // forbidden:n 覆盖（与 design-direction §2 条数对齐）
  if (forbiddenCount !== null) {
    for (let i = 1; i <= forbiddenCount; i++) {
      if (!byRule.has(`forbidden:${i}`)) errors.push(`checks[] 缺少基线禁止项 forbidden:${i}（design-direction §2 共 ${forbiddenCount} 条）`);
    }
  }

  const itemCats = new Map();
  const seenIds = new Set();
  for (const [i, it] of items.entries()) {
    if (!it || typeof it !== "object") { errors.push(`items[${i}] 必须是对象`); continue; }
    const allowed = [...new Set([...AUDIT_CATEGORIES, ...(PLATFORM_AUDIT_CATEGORIES[effectivePlatform] ?? []), "forbidden"])];
    if (!allowed.includes(it.category)) errors.push(`items[${i}].category 非法：${it.category}（允许：${allowed.join("|")}）`);
    if (!AUDIT_SEVERITIES.includes(it.severity)) errors.push(`items[${i}].severity 必须是 blocker|major|minor`);
    for (const k of ["id", "testid", "evidence", "finding", "suggestion"]) {
      if (typeof it[k] !== "string" || !it[k].trim()) errors.push(`items[${i}].${k} 必填且不可为空`);
    }
    if (it.id) {
      if (seenIds.has(it.id)) errors.push(`items[].id 重复：${it.id}`);
      seenIds.add(it.id);
    }
    if (it.category) itemCats.set(it.category, (itemCats.get(it.category) ?? 0) + 1);
  }

  // fail 的 check 必须至少有一条同分类 item
  for (const c of checks) {
    if (!c || c.status !== "fail") continue;
    const cat = c.rule?.startsWith("forbidden:") ? "forbidden" : c.rule;
    if (!itemCats.get(cat)) errors.push(`checks 中「${c.rule}」为 fail，但没有对应 category=${cat} 的 items[]`);
  }

  const blockers = items.filter((it) => it?.severity === "blocker").length;
  if (report.blocker_count !== blockers) errors.push(`blocker_count=${report.blocker_count} 与 items 中 blocker 条数 ${blockers} 不一致`);

  return {
    ok: errors.length === 0,
    errors,
    stats: { platform: effectivePlatform, categories_covered: requiredAuditCategories(effectivePlatform).filter((c) => byRule.has(c)).length, categories_required: requiredAuditCategories(effectivePlatform).length, forbidden_covered: [...byRule.keys()].filter((r) => r.startsWith("forbidden:")).length, items: items.length, blockers },
  };
}

/** 从磁盘读取并校验 design-direction.md（供 gate.mjs / ui-flow-check.mjs 复用）。 */
export async function checkDesignDirectionFile(root, feature, cfg) {
  const file = path.join(root, "specs", feature, "design-direction.md");
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return { ok: false, missing: true, errors: [`缺少 specs/${feature}/design-direction.md（先运行 design-director）`], stats: {} };
  }
  return validateDesignDirection(text, { feature, root, cfg });
}

/** 从磁盘读取并校验 audit-report.json；与 design-direction 联动（forbidden:n 覆盖）。 */
export async function checkAuditReportFile(root, feature, cfg) {
  const file = path.join(root, "specs", feature, "audit-report.json");
  let raw;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    const msg = e instanceof SyntaxError ? `specs/${feature}/audit-report.json 不是合法 JSON：${e.message}` : `缺少 specs/${feature}/audit-report.json（先运行 ui-audit-guidelines）`;
    return { ok: false, missing: e.code === "ENOENT", errors: [msg], stats: {} };
  }
  const ddFile = path.join(root, "specs", feature, "design-direction.md");
  let forbiddenCount = null;
  let designErrors = null;
  try {
    const ddText = await readFile(ddFile, "utf8");
    const dd = await validateDesignDirection(ddText, { feature, root, cfg });
    forbiddenCount = dd.stats.forbidden ?? 0;
    designErrors = dd.errors;
  } catch {
    designErrors = ["缺少 design-direction.md（审计基线）"];
  }
  // 从 gate.json 推导 variant.platform（平台专属审计分类按此启停）
  let platform = null;
  try {
    const gate = JSON.parse(await readFile(path.join(root, "specs", feature, "gate.json"), "utf8"));
    const v = (gate.variants ?? []).find((x) => x.id === raw?.variant);
    if (v?.platform) platform = v.platform;
  } catch {}
  const res = await validateAuditReport(raw, { feature, forbiddenCount, designErrors, platform });
  return { ...res, report: raw };
}
