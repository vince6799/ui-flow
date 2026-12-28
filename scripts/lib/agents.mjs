// 多 Agent 入口生成与校验（被 sync-agents.mjs 与 init.mjs 共用）。
// 单一事实源：skills/<name>/SKILL.md。入口只允许「软链接 / 生成副本 / 索引」，禁止手写。

import { cp, lstat, mkdir, readdir, readlink, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

export const AGENTS = Object.freeze({
  claude: { label: "Claude Code", kind: "link", dir: ".claude/skills" },
  pi: { label: "Pi", kind: "link", dir: ".agents/skills" },
  cursor: { label: "Cursor", kind: "mdc", dir: ".cursor/rules" },
  codex: { label: "Codex", kind: "index", file: "AGENTS.md" },
});
export const AGENT_NAMES = Object.freeze(Object.keys(AGENTS));

const AGENTS_HEADER = `# AGENTS.md — ui-flow

> 本文件由 \`node scripts/sync-agents.mjs\` 生成，请勿手改；修改 \`skills/*/SKILL.md\` 后重新生成。
> 协议权威定义：\`specs/README.md\`。

## 技能索引（按工作流顺序）

| 顺序 | Skill | 用途 | 入口 |
|------|-------|------|------|
`;

const AGENTS_FOOTER = `
## 任何 Agent 都必须遵守的硬规则

0. 本仓库（执行 UI 开发的仓库）必须已通过 \`npx github:vince6799/ui-flow init\` 初始化（\`ui-flow.config.json\` 与 \`skills/\` 存在）。未初始化时不要执行任何 ui-flow Skill，先把初始化命令打印给用户。
1. \`features/**\` 只能从 \`@ui-flow/ui\` 导入 UI 组件，禁止直接导入 \`antd\`、\`@ant-design/*\`、\`@tonic-ui/*\`。
2. 在 \`specs/<feature>/gate.json\` 的 \`ui_approved\` 为 \`true\` 之前，**不得**创建或修改任何 \`api/\` 目录下的文件。
3. 永远不要自己执行 \`node scripts/gate.mjs approve|reject|reintegrate\`；把命令打印给人工执行。
4. 不要在功能分支上修改 \`packages/ui/**\` 与 \`design/tokens.css\`；需要时停下来上报。
5. 每个 Skill 的 \`SKILL.md\` 末尾都有 \`<STOP>\` 块，读到即停止，等待人工输入。
6. 平台以 \`ui-flow.config.json#enabledPlatforms\` 为准；\`platformTasks\` 中 \`pending\` 的待办平台只能由**用户确认**后执行 \`ui-flow platforms start <p>\` 开始，Agent 不得自行 \`start\`/启用平台。
7. 不得读取/复用 \`ui-flow serve\` 的会话 token，不得直接调用审批 API；Web 审批只能由人在页面确认（勾选“我已人工审阅”）后提交。
8. 架构性变更（协议/Schema、状态机、门禁与边界规则、Tier 规则、平台栈、令牌、Skill 契约、CI 架构、门户安全模型）**必须先写 ADR**（\`docs/adr/<feature>-NNNN-*.md\`，编号带 feature 前缀，Proposed → 人工评审 Accepted → 实现）；Agent 只能起草 Proposed，不得自评/自行设置 Accepted（deciders 不得为 Agent 名）；详见 \`docs/adr/README.md\`。
9. **工作流开发过程中同样遵循 ADR**：功能开发中的架构/设计决策写成 \`docs/adr/<feature>-NNNN-<slug>.md\`（编号前缀 = 具体 feature 名，状态 proposed）；\`gate ready\` 要求存在该 feature ADR，\`approve\`/\`integrate\` 要求全部 accepted；Accepted 只能由人工执行 \`node scripts/check-adr.mjs --accept <id> --by <姓名>\` 设置。

## 本地校验

\`\`\`bash
npm run check                       # brief · gate · 裸导入 · 降级登记
node scripts/check-boundaries.mjs --base main   # 变更边界与 API 门禁
\`\`\`
`;

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return { meta, body: text.slice(m[0].length) };
}

export async function listSkills(root) {
  const dir = path.join(root, "skills");
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const skills = [];
  for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const source = path.join(dir, e.name, "SKILL.md");
    const text = await readFile(source, "utf8").catch(() => null);
    if (text === null) continue;
    const { meta, body } = parseFrontmatter(text);
    skills.push({ name: e.name, source, text, body, meta, order: Number(meta.order ?? 99) });
  }
  return skills.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export function renderAgentsMd(skills) {
  const rows = skills.map((s, i) => `| ${i + 1} | \`${s.name}\` | ${s.meta.summary ?? s.meta.description?.split(". ")[0] ?? ""} | \`skills/${s.name}/SKILL.md\` |`);
  return AGENTS_HEADER + rows.join("\n") + "\n" + AGENTS_FOOTER;
}

const mdcOf = (s) => `---\ndescription: ${s.meta.description ?? ""}\nglobs:\nalwaysApply: false\n---\n${s.body}`;

async function dirFiles(dir, base = dir, acc = []) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (e.name === "node_modules" || e.name === ".DS_Store") continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await dirFiles(abs, base, acc);
    else if (e.isFile()) acc.push(path.relative(base, abs));
  }
  return acc;
}

/** link 模式：软链接到 skill 目录；copy 模式：整目录副本（含 references/）。校验时按入口实际形态判断。 */
async function ensureLink(target, sourceDir, { copy, check }) {
  await mkdir(path.dirname(target), { recursive: true });
  let st = await lstat(target).catch(() => null);
  // 已存在的目录副本视为 copy 模式（避免 --status / --check 误判）
  const isCopy = copy || !!st?.isDirectory();
  if (!isCopy) {
    const want = path.relative(path.dirname(target), sourceDir).split(path.sep).join("/");
    const currentTarget = st?.isSymbolicLink() ? await readlink(target).catch(() => null) : null;
    if (st?.isSymbolicLink() && currentTarget === want) return { ok: true };
    if (check) return { stale: true };
    if (st) await rm(target, { force: true });
    await symlink(want, target, "dir");
    return { ok: true };
  }
  if (st?.isSymbolicLink()) await rm(target, { force: true });
  st = await lstat(target).catch(() => null);
  const srcFiles = await dirFiles(sourceDir);
  const dstFiles = st?.isDirectory() ? await dirFiles(target) : [];
  let same = srcFiles.length > 0 && srcFiles.length === dstFiles.length;
  if (same) {
    for (const rel of srcFiles) {
      const [a, b] = await Promise.all([readFile(path.join(sourceDir, rel)), readFile(path.join(target, rel)).catch(() => null)]);
      if (!b || !a.equals(b)) {
        same = false;
        break;
      }
    }
  }
  if (same) return { ok: true };
  if (check) return { stale: true };
  await rm(target, { recursive: true, force: true });
  await cp(sourceDir, target, { recursive: true });
  return { ok: true };
}

async function writeIfChanged(file, content, { check }) {
  const prev = await readFile(file, "utf8").catch(() => null);
  if (prev === content) return { ok: true };
  if (check) return { stale: true };
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  return { ok: true };
}

/**
 * 生成 / 校验入口。agents 控制 claude / pi / cursor 入口；AGENTS.md（Codex 与通用索引）始终生成。
 * @returns {Promise<{ok:boolean, problems:string[], written:number, skills:number}>}
 */
export async function syncAgents(root, { copy = false, check = false, agents = AGENT_NAMES } = {}) {
  const skills = await listSkills(root);
  const problems = [];
  let written = 0;
  const selected = new Set(agents);

  // 入口根目录完全不存在 = 该 Agent 未启用（例如 init --agents pi），校验时跳过
  const enabled = {};
  for (const key of AGENT_NAMES) {
    const a = AGENTS[key];
    const rootPath = path.join(root, a.dir ?? path.dirname(a.file));
    enabled[key] = !check || selected.has(key) === false ? selected.has(key) : !!(await lstat(rootPath).catch(() => null));
  }
  for (const s of skills) {
    for (const key of ["claude", "pi"]) {
      if (!enabled[key]) continue;
      const r = await ensureLink(path.join(root, AGENTS[key].dir, s.name), path.join(root, "skills", s.name), { copy, check });
      if (r.stale) problems.push(`${AGENTS[key].dir}/${s.name} 与 skills/${s.name} 不一致`);
      else if (!check) written++;
    }
    if (enabled.cursor) {
      const r = await writeIfChanged(path.join(root, ".cursor/rules", `ui-flow-${s.name}.mdc`), mdcOf(s), { check });
      if (r.stale) problems.push(`.cursor/rules/ui-flow-${s.name}.mdc 与 skills/${s.name}/SKILL.md 不一致`);
      else if (!check) written++;
    }
  }
  // AGENTS.md 是所有 Agent 与人类的硬规则索引，始终生成
  {
    const r = await writeIfChanged(path.join(root, "AGENTS.md"), renderAgentsMd(skills), { check });
    if (r.stale) problems.push("AGENTS.md 与 skills/ 不一致");
    else if (!check) written++;
  }

  if (check || !copy) {
    problems.push(...(await detectForks(root, skills)).map((p) => `分叉：${p}`));
  }
  return { ok: problems.length === 0, problems, written, skills: skills.length };
}

/** 仓库内不得存在 skills/ 之外的 SKILL.md（入口副本除外，且内容必须与源一致）。 */
export async function detectForks(root, skills = null) {
  const list = skills ?? (await listSkills(root));
  const names = new Set(list.map((s) => s.name));
  // realpath 统一前缀（macOS /var → /private/var 等），否则源文件会被误判为分叉
  const realRoot = await realpath(root).catch(() => root);
  const skillsRoot = path.join(realRoot, "skills");
  const linkRoots = [".claude/skills", ".agents/skills"].map((d) => path.join(realRoot, d));
  const problems = [];

  async function walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name === ".git" || e.name === "node_modules" || e.name === ".wt") continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(abs);
      } else if (e.name === "SKILL.md") {
        const real = await realpath(abs).catch(() => abs);
        const rel = path.relative(root, abs).split(path.sep).join("/");
        if (real.startsWith(skillsRoot + path.sep)) continue;
        const inLinkDir = linkRoots.some((r) => real.startsWith(r + path.sep));
        const name = path.basename(path.dirname(abs));
        const src = list.find((s) => s.name === name);
        const same = src && (await readFile(abs, "utf8").catch(() => null)) === src.text;
        if (inLinkDir && same) continue;
        problems.push(`${rel} 不是软链接，且不在 skills/ 下（${same ? "内容相同请改为软链接" : "内容已漂移"}）`);
      }
    }
  }
  await walk(root);

  for (const d of [".claude/skills", ".agents/skills"]) {
    for (const name of await readdir(path.join(root, d)).catch(() => [])) {
      if (!names.has(name)) problems.push(`${d}/${name} 没有对应的 skills/${name}（陈旧入口）`);
    }
  }
  const generated = new Set(list.map((s) => `ui-flow-${s.name}.mdc`));
  for (const f of await readdir(path.join(root, ".cursor/rules")).catch(() => [])) {
    if (/^ui-flow-.*\.mdc$/.test(f) && !generated.has(f)) problems.push(`.cursor/rules/${f} 没有对应的 skill（陈旧入口）`);
  }
  return problems;
}

/** 入口状态（供 init --status）。 */
export async function statusAgents(root) {
  const skills = await listSkills(root);
  const out = { skills: skills.length, entries: {}, problems: [] };
  for (const [key, a] of Object.entries(AGENTS)) {
    const enabled = !!(await lstat(path.join(root, a.dir ?? path.dirname(a.file))).catch(() => null));
    if (a.kind === "link") {
      const names = await readdir(path.join(root, a.dir)).catch(() => []);
      out.entries[key] = { label: a.label, path: a.dir, count: names.length, ok: !enabled || names.length === skills.length, enabled };
    } else if (a.kind === "mdc") {
      const files = (await readdir(path.join(root, a.dir)).catch(() => [])).filter((f) => /^ui-flow-.*\.mdc$/.test(f));
      out.entries[key] = { label: a.label, path: a.dir, count: files.length, ok: !enabled || files.length === skills.length, enabled };
    } else {
      const exists = !!(await lstat(path.join(root, a.file)).catch(() => null));
      out.entries[key] = { label: a.label, path: a.file, count: exists ? 1 : 0, ok: exists };
    }
  }
  const r = await syncAgents(root, { check: true });
  out.problems = r.problems;
  return out;
}

/** 本机可用的 Agent CLI（仅信息）。 */
export async function detectAgentClis() {
  const { execSync } = await import("node:child_process");
  const out = {};
  for (const [bin, label] of [["claude", "Claude Code"], ["codex", "Codex"], ["pi", "Pi"], ["cursor", "Cursor"]]) {
    try {
      execSync(`${bin} --version`, { stdio: "ignore", timeout: 3000 });
      out[bin] = { label, found: true };
    } catch {
      out[bin] = { label, found: false };
    }
  }
  return out;
}
