// ADR（Architecture Decision Record）解析与校验（M11）。
// 规则见 docs/adr/README.md 与本文件；编号 NNNN-<slug>.md，frontmatter + 固定章节。

import { readdir, readFile, writeFile } from "node:fs/promises";
import { today } from "./paths.mjs";
import path from "node:path";
import { effective, parseFrontmatter, splitSections } from "./brief.mjs";
import { isFile, matchAny, toPosix } from "./paths.mjs";

export const ADR_DIR = "docs/adr";
export const ADR_TEMPLATE = "_template.md";
export const ADR_INDEX = "README.md";
export const ADR_REQUIRED_SECTIONS = Object.freeze([
  "## 背景与问题",
  "## 约束",
  "## 候选方案",
  "## 决策",
  "## 后果",
  "## 迁移与兼容",
  "## 回滚",
]);
export const ADR_STATUSES = Object.freeze(["proposed", "accepted", "rejected", "superseded", "deprecated"]);
export const ADR_FILE_RE = /^([a-z0-9][a-z0-9-]*)-(\d{4})-[a-z0-9][a-z0-9-]*\.md$/;
export const ADR_ID_RE = /^([a-z0-9][a-z0-9-]*)-(\d{4})$/;
export const ADR_INDEX_START = "<!-- adr-index:start -->";
export const ADR_INDEX_END = "<!-- adr-index:end -->";

// 架构/受保护路径：同一批变更触及这些路径时必须同时新增/修改 ADR，或带 adr-not-needed 标签
export const ADR_REQUIRED_GLOBS = Object.freeze([
  "specs/_schemas/**",
  "specs/README.md",
  "scripts/lib/**",
  "scripts/check-boundaries.mjs",
  "scripts/check-tiers.mjs",
  "scripts/check-scope.mjs",
  "scripts/check-adr.mjs",
  "scripts/scan-imports.mjs",
  "scripts/gate.mjs",
  "scripts/server.mjs",
  "scripts/init.mjs",
  "scripts/platforms.mjs",
  "skills/**",
  ".github/workflows/**",
  "design/tokens.json",
  "design/generated/**",
  "ui-flow.config.json",
  "packages/ui/src/**",
  "packages/ui-desktop/src/**",
  "packages/ui-mobile/src/**",
  "web/**",
]);

function asArray(v) {
  if (v === undefined || v === null || v === "") return [];
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v).split(",").map((s) => s.trim()).filter(Boolean);
}
function normId(v) {
  return String(v ?? "").trim().toLowerCase();
}

export function parseAdr(text) {
  const { frontmatter, body } = parseFrontmatter(text);
  const fm = frontmatter ?? {};
  const sections = splitSections(body);
  return {
    fm,
    body,
    sections,
    adr: normId(fm.adr),
    title: String(fm.title ?? "").trim(),
    status: String(fm.status ?? "").trim(),
    date: String(fm.date ?? "").trim(),
    deciders: asArray(fm.deciders),
    supersedes: asArray(fm.supersedes).map(normId),
    supersededBy: asArray(fm.superseded_by).map(normId),
    related: asArray(fm.related),
    retrospective: String(fm.retrospective ?? "").toLowerCase() === "true",
  };
}

/** 校验单篇 ADR 的结构与内容（不含跨文件引用检查）。 */
export function validateAdr(text, { file, agentNames = [] } = {}) {
  const errors = [];
  const a = parseAdr(text);
  if (!ADR_ID_RE.test(a.adr)) errors.push(`frontmatter.adr 必须是 <feature>-<NNNN>（如 "gate-0001"），实际「${a.fm.adr ?? "缺失"}」`);

  if (!a.title) errors.push("frontmatter.title 必填");
  if (!ADR_STATUSES.includes(a.status)) errors.push(`frontmatter.status 必须是 ${ADR_STATUSES.join("|")}，实际「${a.status}」`);
  if (!a.date) errors.push("frontmatter.date 必填（YYYY-MM-DD）");
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) errors.push(`frontmatter.date 必须是 YYYY-MM-DD，实际「${a.date}」`);
  if (a.deciders.length === 0) errors.push("frontmatter.deciders 必填（决策人，非空）");

  // accepted 的人工属性：deciders 不得是 Agent 名（类比审批不可由 Agent 签署）
  if (a.status === "accepted") {
    for (const d of a.deciders) {
      const lower = d.toLowerCase();
      if (agentNames.some((n) => lower === n || lower.includes(`${n}-`) || lower.startsWith(`${n}_`) || lower.endsWith(`-${n}`))) {
        errors.push(`accepted ADR 的 deciders 不得是 Agent「${d}」（Accepted 必须由人工评审后设置）`);
      }
    }
  }

  for (const title of ADR_REQUIRED_SECTIONS) if (!a.sections.has(title)) errors.push(`缺少章节「${title}」`);
  for (const title of ["## 背景与问题", "## 决策", "## 后果", "## 迁移与兼容", "## 回滚"]) {
    if (a.sections.has(title) && !effective(a.sections.get(title))) errors.push(`章节「${title}」没有有效内容`);
  }

  // 候选方案 ≥2，且被拒方案必须写明被拒原因
  const cand = a.sections.get("## 候选方案") ?? "";
  const blocks = cand.split(/^###\s+/m).slice(1).filter((b) => /^方案/.test(b.trim()));
  if (blocks.length < 2) {
    errors.push(`候选方案至少 2 个（### 方案 A / 方案 B ...），实际 ${blocks.length} 个`);
  }
  for (const b of blocks) {
    const head = b.split("\n")[0].trim();
    if (head.includes("被拒")) {
      if (!/被拒原因[：:]\s*\S/.test(b)) errors.push(`被拒方案「${head}」必须写明原因（被拒原因：...）`);
    }
  }

  return { adr: a, errors };
}

/** 渲染索引表（不含前后标记）。 */
export function renderAdrIndex(adrs) {
  const lines = [
    "| 编号 | 标题 | 状态 | 日期 | 关联 | 文件 |",
    "|------|------|------|------|------|------|",
    ...adrs
      .slice()
      .sort((a, b) => a.adr.localeCompare(b.adr))
      .map((a) => `| ${a.adr} | ${a.title} | ${a.status} | ${a.date} | ${a.related.join(", ") || "—"} | [${a.file}](${a.file}) |`),
  ];
  return lines.join("\n");
}

/** 读取目录下全部 ADR（排除 _template.md 与 README.md）。 */
export async function loadAdrs(adrDir) {
  const files = (await readdir(adrDir).catch(() => [])).filter((f) => ADR_FILE_RE.test(f)).sort();
  const adrs = [];
  for (const file of files) {
    const text = await readFile(path.join(adrDir, file), "utf8");
    adrs.push({ ...parseAdr(text), file, text });
  }
  return adrs;
}

/**
 * 校验整个 ADR 目录：文件命名/连续编号/必填字段/候选方案/替代链/索引一致。
 * @returns {Promise<{ok:boolean, errors:string[], adrs:object[]}>}
 */
export async function validateAdrDir(root, { adrDir = ADR_DIR, cfg = {} } = {}) {
  const dir = path.join(root, adrDir);
  const errors = [];
  const agentNames = cfg.agentNames ?? [];
  const adrs = await loadAdrs(dir);
  if (!adrs.length) return { ok: true, errors, adrs };

  // 命名与编号：<feature>-<NNNN>-<slug>.md；按 feature 各自从 0001 连续递增（防不同 feature 冲突）
  const seen = new Set();
  const byFeature = new Map();
  for (const a of adrs) {
    const m = ADR_FILE_RE.exec(a.file);
    const feature = m ? m[1] : null;
    const num = m ? m[2] : null;
    const fileId = feature ? `${feature}-${num}` : null;
    if (seen.has(fileId)) errors.push(`ADR 编号重复：${fileId}（同一 feature 下序号不可重复）`);
    if (fileId) seen.add(fileId);
    if (a.fm.adr === undefined) errors.push(`${a.file}: 缺少 frontmatter.adr`);
    else if (fileId && a.adr !== fileId) errors.push(`${a.file}: frontmatter.adr=${a.fm.adr} 与文件名编号 ${fileId} 不一致`);
    if (feature) {
      if (!byFeature.has(feature)) byFeature.set(feature, []);
      byFeature.get(feature).push(num);
    }
    const v = validateAdr(a.text, { file: a.file, agentNames });
    errors.push(...v.errors.map((e) => `${a.file}: ${e}`));
  }
  for (const [feature, nums] of [...byFeature.entries()].sort()) {
    const sorted = [...nums].sort();
    for (let i = 0; i < sorted.length; i++) {
      const want = String(i + 1).padStart(4, "0");
      if (sorted[i] !== want) {
        errors.push(`ADR 编号不连续（feature=${feature}）：期望 ${feature}-${want}，实际 ${feature}-${sorted[i]}（每个 feature 从 0001 连续递增）`);
        break;
      }
    }
  }

  // 替代链：superseded 必须指向存在的 superseded_by 并回引 supersedes
  const byNum = new Map(adrs.map((a) => [a.adr, a]));
  for (const a of adrs) {
    for (const target of a.supersededBy) {
      if (!byNum.has(target)) errors.push(`${a.file}: superseded_by 指向不存在的 ADR ${target}`);
    }
    for (const target of a.supersedes) {
      if (!byNum.has(target)) errors.push(`${a.file}: supersedes 指向不存在的 ADR ${target}`);
    }
    if (a.status === "superseded") {
      if (a.supersededBy.length === 0) errors.push(`${a.file}: status=superseded 必须填写 superseded_by`);
      else for (const target of a.supersededBy) {
        const t = byNum.get(target);
        if (t && !t.supersedes.includes(a.adr)) errors.push(`${a.file}: superseded_by=${target} 未回引 supersedes: [${a.adr}]`);
      }
    }
    for (const target of a.supersedes) {
      const t = byNum.get(target);
      if (!t) continue;
      if (a.status === "accepted" || a.status === "superseded") {
        if (t.status !== "superseded" && t.status !== "deprecated") errors.push(`${a.file}: supersedes=${target} 但 ${target} 的 status 仍为 ${t.status}（应标记为 superseded）`);
        if (!t.supersededBy.includes(a.adr)) errors.push(`${a.file}: supersedes=${target} 但 ${target} 未在 superseded_by 回引 ${a.adr}`);
      }
    }
  }

  // 索引一致性
  const indexFile = path.join(dir, ADR_INDEX);
  const want = renderAdrIndex(adrs);
  const indexText = await readFile(indexFile, "utf8").catch(() => null);
  if (indexText === null) {
    errors.push(`缺少 ${adrDir}/${ADR_INDEX}（ADR 索引）；运行 node scripts/check-adr.mjs --sync-index 生成`);
  } else {
    const start = indexText.indexOf(ADR_INDEX_START);
    const end = indexText.indexOf(ADR_INDEX_END);
    if (start < 0 || end < 0 || end < start) {
      errors.push(`${adrDir}/${ADR_INDEX} 缺少 ${ADR_INDEX_START} / ${ADR_INDEX_END} 索引标记（运行 --sync-index 生成）`);
    } else {
      const current = indexText.slice(start + ADR_INDEX_START.length, end).trim();
      if (current !== want.trim()) errors.push(`${adrDir}/${ADR_INDEX} 索引与 ADR 文件不一致（运行 node scripts/check-adr.mjs --sync-index 重新生成）`);
    }
  }
  return { ok: errors.length === 0, errors, adrs };
}

/** 把渲染好的索引写入 README（保留标记外的说明文字）。 */
export async function syncAdrIndex(root, { adrDir = ADR_DIR } = {}) {
  const dir = path.join(root, adrDir);
  const adrs = await loadAdrs(dir);
  const file = path.join(dir, ADR_INDEX);
  const text = await readFile(file, "utf8").catch(() => null);
  if (text === null) throw new Error(`缺少 ${adrDir}/${ADR_INDEX}`);
  const start = text.indexOf(ADR_INDEX_START);
  const end = text.indexOf(ADR_INDEX_END);
  if (start < 0 || end < 0) throw new Error(`${adrDir}/${ADR_INDEX} 缺少索引标记`);
  const next = text.slice(0, start + ADR_INDEX_START.length) + "\n" + renderAdrIndex(adrs) + "\n" + text.slice(end);
  await writeFile(file, next);
  return adrs.length;
}

/** 架构性变更覆盖检查：受保护路径变更必须同批包含 docs/adr/NNNN-*.md 或带 adr-not-needed 标签。 */
export function checkAdrCoverage(changedFiles, { labels = [], adrDir = ADR_DIR } = {}) {
  const files = (changedFiles ?? []).map(toPosix);
  const protectedHits = files.filter((f) => matchAny(f, ADR_REQUIRED_GLOBS));
  if (!protectedHits.length) return { ok: true, protectedHits: [], violations: [] };
  if (labels.includes("adr-not-needed")) return { ok: true, protectedHits, waived: true, violations: [] };
  const adrChanged = files.filter((f) => new RegExp(`^${adrDir}/[a-z0-9][a-z0-9-]*-\\d{4}-[a-z0-9][a-z0-9-]*\\.md$`).test(f));
  if (adrChanged.length) return { ok: true, protectedHits, adrChanged, violations: [] };
  return {
    ok: false,
    protectedHits,
    adrChanged: [],
    violations: [
      `[ADR] 架构性变更缺少 ADR：以下路径属于受保护/架构路径，但同批变更未新增或修改 ${adrDir}/NNNN-*.md：\n    ${protectedHits.slice(0, 8).join("\n    ")}${protectedHits.length > 8 ? "\n    …" : ""}\n  → 先提交 ADR（Proposed → 人工评审 Accepted），或在 PR 标注 "adr-not-needed" 并说明理由`,
    ],
  };
}

// ─────────────────────────────────────────────────────────────
// 工作流 Feature ADR（v2.3 扩展）：feature 开发过程也必须遵循 ADR。
//   docs/adr/<feature>-NNNN-<slug>.md  —— 编号前缀 = feature 名
//   ready     : 至少 1 篇该 feature 的 ADR（proposed 即可）
//   approve / integrate : 该 feature 的所有 ADR 必须 status=accepted（人工 accept）
// ─────────────────────────────────────────────────────────────

/** 读取某个 feature 前缀的全部 ADR（编号前缀为 <feature>-NNNN）。 */
export async function loadFeatureAdrs(root, feature, { adrDir = ADR_DIR } = {}) {
  const dir = path.join(root, adrDir);
  const files = (await readdir(dir).catch(() => [])).filter((f) => {
    const m = ADR_FILE_RE.exec(f);
    return m && m[1] === feature;
  }).sort();
  const adrs = [];
  for (const file of files) {
    const text = await readFile(path.join(dir, file), "utf8");
    adrs.push({ ...parseAdr(text), file, text });
  }
  return adrs;
}

/**
 * 工作流门禁对 feature ADR 的检查。
 * @param {"ready"|"approve"|"integrate"} stage
 * @returns {Promise<{ok:boolean, errors:string[], adrs:object[]}>}
 */
export async function checkFeatureAdrGate(root, feature, { stage = "ready", adrDir = ADR_DIR } = {}) {
  const errors = [];
  const adrs = await loadFeatureAdrs(root, feature, { adrDir });
  if (adrs.length === 0) {
    errors.push(`feature ${feature} 缺少 ADR：需要 docs/adr/${feature}-NNNN-<slug>.md（架构/设计决策先写 Proposed，由 brief-griller 生成；人工确认 Accepted：node scripts/check-adr.mjs --accept ${feature}-0001 --by <姓名>）`);
    return { ok: false, errors, adrs };
  }
  for (const a of adrs) {
    if (!a.title || !ADR_STATUSES.includes(a.status)) errors.push(`${a.file}: ADR 格式无效（title/status）`);
  }
  if (stage === "approve" || stage === "integrate") {
    const notAccepted = adrs.filter((a) => a.status !== "accepted");
    if (notAccepted.length) {
      errors.push(
        `feature ${feature} 的 ADR 必须全部为 accepted 才能 ${stage}：` +
          notAccepted.map((a) => `${a.adr}(${a.status})`).join(", ") +
          `\n  → 由人工审阅后设置 Accepted：node scripts/check-adr.mjs --accept <id> --by <姓名>`,
      );
    }
  }
  return { ok: errors.length === 0, errors, adrs };
}

export class AdrActionError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "AdrActionError";
    this.code = code;
    this.status = status;
  }
}

/** 人工把 proposed ADR 置为 accepted（by 必须是人工姓名，不得是 Agent 名）。 */
export async function acceptAdr(root, id, { by, agentNames = [], adrDir = ADR_DIR } = {}) {
  const adrId = String(id ?? "").trim().toLowerCase();
  if (!ADR_ID_RE.test(adrId)) throw new AdrActionError("INVALID_ADR_ID", `ADR 编号必须是 <feature>-<NNNN>（如 gate-0001 / orders-0001），实际「${adrId}」`);
  const name = String(by ?? "").trim();
  if (name.length < 2) throw new AdrActionError("HUMAN_NAME_MISSING", "缺少 --by <人工姓名>");
  const lower = name.toLowerCase();
  if (agentNames.some((n) => lower === n || lower.includes(`${n}-`) || lower.startsWith(`${n}_`) || lower.endsWith(`-${n}`))) {
    throw new AdrActionError("AGENT_NAME_REJECTED", `"${name}" 命中 Agent 名称黑名单，禁止以 Agent 身份设置 Accepted（Accepted 必须由人工评审）`, 403);
  }
  const dir = path.join(root, adrDir);
  const files = (await readdir(dir).catch(() => [])).filter((f) => ADR_FILE_RE.test(f) && f.startsWith(`${adrId}-`));
  if (files.length === 0) throw new AdrActionError("ADR_NOT_FOUND", `找不到 ${adrDir}/${adrId}-<slug>.md`, 404);
  const file = path.join(dir, files[0]);
  const text = await readFile(file, "utf8");
  const adr = parseAdr(text);
  if (adr.status !== "proposed") throw new AdrActionError("ADR_NOT_PROPOSED", `只能把 proposed 的 ADR 置为 accepted（当前 ${adrId} 状态为 ${adr.status}）`);
  let next = text
    .replace(/^status:\s*.*$/m, "status: accepted")
    .replace(/^date:\s*.*$/m, `date: ${today()}`)
    .replace(/^deciders:\s*.*$/m, `deciders: [${name}]`);
  await writeFile(file, next);
  try {
    await syncAdrIndex(root, { adrDir });
  } catch {}
  return { id: adrId, file: `${adrDir}/${files[0]}`, by: name };
}

export function isAdrDir(root) {
  return isFile(path.join(root, ADR_DIR, ADR_INDEX));
}
