// brief.md 解析与 lint。规则来源：specs/README.md §1。

import { validate, loadSchema } from "./schema.mjs";

export const REQUIRED_SECTIONS = Object.freeze([
  "## 1. Problem",
  "## 2. Users & Scenarios",
  "## 3. Scope",
  "## 4. Acceptance Criteria",
  "## 5. Decisions",
  "## 6. Assumptions",
  "## 7. Component Hints",
]);

export const ASSUMPTION_RE = /^-\s+ASSUMPTION\s+(A\d+):\s+(.+?)\s+—\s+default:\s+(.+?)\s+—\s+confidence:\s+(high|medium|low)\s*$/;
const PLACEHOLDER_RE = /\b(TBD|TODO|FIXME|XXX)\b|\?\?\?|？？？/;
const AC_RE = /^-\s+\[( |x|X)\]\s+(AC\d+):\s*(.+)$/;

/** 解析极简 YAML frontmatter（仅 key: value）。 */
export function parseFrontmatter(text) {
  const fm = /^\ufeff?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!fm) return { frontmatter: null, body: text, raw: "" };
  const data = {};
  for (const line of fm[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (/^\[.*\]$/.test(v)) {
      v = v.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    } else if (/^".*"$/.test(v) || /^'.*'$/.test(v)) {
      v = v.slice(1, -1);
    } else if (/^-?\d+$/.test(v)) {
      v = Number(v);
    }
    data[m[1]] = v;
  }
  return { frontmatter: data, body: text.slice(fm[0].length), raw: fm[1] };
}

export function splitSections(body) {
  const sections = new Map();
  const re = /^(#{2})\s+(.+?)\s*$/gm;
  let m;
  const heads = [];
  while ((m = re.exec(body))) heads.push({ title: m[2], index: m.index, end: re.lastIndex });
  heads.forEach((h, i) => {
    const next = heads[i + 1];
    sections.set(`## ${h.title}`, body.slice(h.end, next ? next.index : body.length));
  });
  return sections;
}

/** 去掉 HTML 注释、空占位符后的“有效内容”。 */
export function effective(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l.trim() && !/^-\s*$/.test(l) && !/^\|\s*\|/.test(l) && !/^\|\s*-+/.test(l) && !/^（无）$|^\(none\)$/i.test(l.trim()))
    .join("\n")
    .trim();
}

export function parseDecisions(sectionBody) {
  const rows = [];
  for (const line of sectionBody.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|") || /^\|\s*ID\s*\|/.test(t) || /^\|\s*-+/.test(t)) continue;
    const cells = t.slice(1, -1).split("|").map((c) => c.trim());
    if (cells.length < 5) {
      rows.push({ invalid: true, raw: t });
      continue;
    }
    rows.push({ id: cells[0], question: cells[1], decision: cells[2], source: cells[3], confidence: cells[4], raw: t });
  }
  return rows;
}

/**
 * @returns {{ok:boolean, errors:string[], warnings:string[], stats:object}}
 */
export async function lintBrief(text, { feature = null, cfg = null } = {}) {
  const errors = [];
  const warnings = [];
  const { frontmatter, body } = parseFrontmatter(text);

  if (!frontmatter) {
    errors.push("缺少 YAML frontmatter（--- ... ---）");
  } else {
    const schema = await loadSchema("brief-frontmatter.schema.json");
    errors.push(...validate(schema, frontmatter).map((e) => `frontmatter ${e}`));
    if (feature && frontmatter.feature !== feature) {
      errors.push(`frontmatter.feature=${frontmatter.feature} 与目录名 ${feature} 不一致`);
    }
    const plats = frontmatter.platforms;
    if (Array.isArray(plats)) {
      if (new Set(plats).size !== plats.length) errors.push("frontmatter.platforms 存在重复平台");
      // 非 web 平台必须先决策技术栈（ui-flow.config.json#platforms.<p>.stack，参见 M6 决策门）
      if (cfg && cfg.platforms) {
        for (const p of plats) {
          if (p === "web") continue;
          const stack = cfg.platforms[p]?.stack;
          if (!stack || !String(stack).trim()) {
            errors.push(`平台 ${p} 技术栈未决策：请先在 ui-flow.config.json#platforms.${p}.stack 配置（M6 决策门 D1/D2 拍板后写入），再接非 web 平台开发`);
          }
        }
      }
    } else if (plats !== undefined) {
      errors.push(`frontmatter.platforms 必须是数组语法（如 platforms: [web] 或 platforms: [web, macos]），实际 ${JSON.stringify(plats)}`);
    }
  }

  const sections = splitSections(body);
  let lastIdx = -1;
  for (const title of REQUIRED_SECTIONS) {
    const idx = body.indexOf(title);
    if (!sections.has(title) || idx === -1) {
      errors.push(`缺少章节「${title}」`);
      continue;
    }
    if (idx < lastIdx) errors.push(`章节「${title}」顺序不正确`);
    lastIdx = idx;
  }

  const sec = (t) => sections.get(t) ?? "";
  for (const t of ["## 1. Problem", "## 2. Users & Scenarios", "## 3. Scope"]) {
    if (!effective(sec(t))) errors.push(`章节「${t}」没有有效内容`);
  }
  const scope = sec("## 3. Scope");
  for (const sub of ["### In scope", "### Out of scope"]) {
    if (!scope.includes(sub)) errors.push(`章节「## 3. Scope」缺少「${sub}」`);
  }

  const acs = sec("## 4. Acceptance Criteria")
    .split("\n")
    .map((l) => AC_RE.exec(l.trim()))
    .filter(Boolean);
  if (acs.length === 0) errors.push("验收标准至少 1 条，格式：- [ ] AC1: ...");
  const acIds = new Set();
  for (const ac of acs) {
    if (acIds.has(ac[2])) errors.push(`验收标准编号重复：${ac[2]}`);
    acIds.add(ac[2]);
  }

  // 占位符检查（1~4 章节与 Decisions 的 Decision 列）；先剥离 HTML 注释
  const stripComments = (s) => s.replace(/<!--[\s\S]*?-->/g, "");
  for (const t of ["## 1. Problem", "## 2. Users & Scenarios", "## 3. Scope", "## 4. Acceptance Criteria"]) {
    const s = sec(t);
    if (s && PLACEHOLDER_RE.test(stripComments(s))) errors.push(`章节「${t}」包含未完成标记（TBD/TODO/???）`);
  }

  const decisions = parseDecisions(sec("## 5. Decisions"));
  const assumptions = new Map();
  for (const line of sec("## 6. Assumptions").split("\n")) {
    const t = line.trim();
    if (!t.startsWith("-")) continue;
    const m = ASSUMPTION_RE.exec(t);
    if (!m) {
      errors.push(`Assumptions 格式错误：${t}\n  期望：- ASSUMPTION A1: <内容> — default: <默认> — confidence: high|medium|low`);
      continue;
    }
    if (assumptions.has(m[1])) errors.push(`Assumption 编号重复：${m[1]}`);
    assumptions.set(m[1], { text: m[2], def: m[3], confidence: m[4] });
  }
  if (decisions.length === 0) errors.push("Decisions 表至少 1 行");
  const referenced = new Set();
  for (const r of decisions) {
    if (r.invalid) { errors.push(`Decisions 行格式错误：${r.raw}`); continue; }
    if (PLACEHOLDER_RE.test(r.decision)) errors.push(`Decision ${r.id} 仍为占位符`);
    const src = r.source;
    if (src === "user") continue;
    if (/^A\d+$/.test(src)) {
      if (!assumptions.has(src)) errors.push(`Decision ${r.id} 引用了不存在的假设 ${src}`);
      referenced.add(src);
    } else {
      errors.push(`Decision ${r.id} 的 Source 必须是 user 或 A<n>，实际「${src}」`);
    }
  }
  for (const id of assumptions.keys()) {
    if (!referenced.has(id)) errors.push(`孤儿假设 ${id}：未被任何 Decision 引用`);
  }
  if (assumptions.size === 0 && !/（无）|\(none\)/i.test(sec("## 6. Assumptions")) && decisions.some((d) => d.source !== "user")) {
    warnings.push("存在非 user 来源的 Decision，但 Assumptions 为空");
  }

  if (frontmatter?.status === "ready") {
    if (frontmatter.grill_rounds > 2) errors.push("status=ready 但 grill_rounds 超过上限 2");
    if (errors.length === 0 && assumptions.size > 0) {
      warnings.push(`brief 带 ${assumptions.size} 条 ASSUMPTION 进入 ready；变体阶段请严格按 default 实现`);
    }
  }
  if (frontmatter?.status !== "ready") {
    warnings.push(`status=${frontmatter?.status ?? "?"}，尚不可交给 brief-to-variants`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      acceptance_criteria: acs.length,
      decisions: decisions.filter((d) => !d.invalid).length,
      assumptions: assumptions.size,
      grill_rounds: frontmatter?.grill_rounds ?? null,
      status: frontmatter?.status ?? null,
      platforms: Array.isArray(frontmatter?.platforms) ? frontmatter.platforms : [],
    },
  };
}
