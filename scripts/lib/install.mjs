// 把 ui-flow 工具包装进目标业务仓库。
// 两类文件：
//   MANAGED —— 工具包拥有，init 时始终更新为最新（scripts/ · skills/ · tests/ · specs/_schemas · _templates · README · CI 工作流 · docs/ui-flow）
//   OWNED   —— 目标仓库拥有，只在缺失时创建（配置、令牌、CODEOWNERS、插件清单、CLAUDE.md、packages/ui 骨架）；--force 才覆盖

import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export const MANAGED = Object.freeze([
  { from: "scripts", to: "scripts" },
  { from: "skills", to: "skills" },
  { from: "tests", to: "tests" },
  { from: "specs/_schemas", to: "specs/_schemas" },
  { from: "specs/_templates", to: "specs/_templates" },
  { from: "specs/README.md", to: "specs/README.md" },
  { from: ".github/workflows/ui-gatekeeper.yml", to: ".github/workflows/ui-gatekeeper.yml" },
  { from: "web", to: "web" },
  { from: "docs", to: "docs/ui-flow" },
]);

export const OWNED = Object.freeze([
  { from: "ui-flow.config.json", to: "ui-flow.config.json" },
  { from: "design/tokens.json", to: "design/tokens.json" },
  { from: "design/generated", to: "design/generated", dir: true },
  { from: "design/tokens.css", to: "design/tokens.css" },
  { from: ".github/CODEOWNERS", to: ".github/CODEOWNERS" },
  { from: ".claude-plugin/plugin.json", to: ".claude-plugin/plugin.json" },
  { from: "specs/_templates/adr", to: "docs/adr", dir: true },
  { from: "packages/ui", to: "packages/ui", dir: true },
  { from: "packages/ui-desktop", to: "packages/ui-desktop", dir: true },
  { from: "packages/ui-mobile", to: "packages/ui-mobile", dir: true },
  { from: "packages/types", to: "packages/types", dir: true },
]);

export const CLAUDE_MD = `@AGENTS.md

本仓库已通过 \`ui-flow init\` 初始化（UI 开发 workflow）。**先确认 \`ui-flow.config.json\` 与 \`skills/\` 存在**；若不存在，请在本仓库（执行 UI 开发的仓库）运行：\n\n\`\`\`bash\nnpx github:vince6799/ui-flow init\n\`\`\`

改动前先读 \`specs/README.md\`；架构性变更与功能架构/设计决策都先写 ADR（功能 ADR 用 \`docs/adr/<feature>-NNNN-*.md\`，由 \`brief-griller\` 起草 Proposed、人工 \`check-adr --accept\` 置 Accepted；SOP 见 \`docs/adr/README.md\`、参考 \`docs/ui-flow/adr/README.md\`）；修改 \`skills/*/SKILL.md\` 后必须运行 \`node scripts/sync-agents.mjs\`；提交前 \`node scripts/ui-flow-check.mjs\`。
`;

const SKIP = /(^|\/)(node_modules|\.git|\.DS_Store)(\/|$)/;

async function walkFiles(dir, base = dir, acc = []) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (SKIP.test(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walkFiles(abs, base, acc);
    else if (e.isFile()) acc.push(path.relative(base, abs));
  }
  return acc;
}

async function place(srcFile, dstFile) {
  const body = await readFile(srcFile);
  const prev = await readFile(dstFile).catch(() => null);
  if (prev?.equals(body)) return "unchanged";
  await mkdir(path.dirname(dstFile), { recursive: true });
  await writeFile(dstFile, body);
  return prev ? "updated" : "added";
}

/**
 * @returns {Promise<{added:string[], updated:string[], unchanged:number, kept:string[], skipped:string[]}>}
 */
export async function installToolkit(src, dst, { force = false } = {}) {
  const report = { added: [], updated: [], unchanged: 0, kept: [], skipped: [] };
  for (const m of MANAGED) {
    const from = path.join(src, m.from);
    const files = (await stat(from)).isDirectory() ? await walkFiles(from) : [""];
    for (const rel of files) {
      const r = await place(path.join(from, rel), path.join(dst, m.to, rel));
      if (r === "unchanged") report.unchanged++;
      else report[r].push(path.join(m.to, rel).split(path.sep).join("/"));
    }
  }
  for (const o of OWNED) {
    const to = path.join(dst, o.to);
    const exists = !!((await stat(to).catch(() => null)));
    const rel = o.to.split(path.sep).join("/");
    if (exists && !force) {
      report.kept.push(rel);
      continue;
    }
    const from = path.join(src, o.from);
    for (const f of o.dir ? await walkFiles(from) : [""]) {
      const r = await place(path.join(from, f), path.join(to, f));
      if (r === "unchanged") report.unchanged++;
      else report[r].push(path.join(rel, f).split(path.sep).join("/"));
    }
  }
  const claudeMd = path.join(dst, "CLAUDE.md");
  if (!(await stat(claudeMd).catch(() => null))) {
    await writeFile(claudeMd, CLAUDE_MD);
    report.added.push("CLAUDE.md");
  } else {
    report.kept.push("CLAUDE.md");
  }
  return report;
}

/** 目标仓库中 skills/ 之外多出来的 skill 目录（不删除，只提示）。 */
export async function extraSkills(src, dst) {
  const ours = new Set(await readdir(path.join(src, "skills")).catch(() => []));
  const theirs = await readdir(path.join(dst, "skills"), { withFileTypes: true }).catch(() => []);
  return theirs.filter((e) => e.isDirectory() && !ours.has(e.name)).map((e) => e.name);
}
