#!/usr/bin/env node
// 把 skills/*/SKILL.md（唯一真源）同步为各 Agent 的加载形式：
//   Claude Code / pi 等 ：.claude/skills/<name> 与 .agents/skills/<name> → 符号链接到 skills/<name>
//   Cursor              ：.cursor/rules/<name>.mdc（frontmatter + 正文副本）
//   Codex / 通用        ：AGENTS.md（生成技能索引与边界规则）
// 用法：node scripts/sync-agents.mjs [--root <repo>] [--copy] [--check]
//   --copy  用文件副本代替符号链接（Windows）
//   --check 只校验同步产物是否与真源一致，不写入（CI 用）

import { mkdir, readFile, readdir, rm, symlink, lstat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "./lib/cli.mjs";
import { resolveRoot } from "./lib/paths.mjs";

const args = parseArgs(process.argv.slice(2));
const root = resolveRoot(args.root);
const skillsDir = path.join(root, "skills");
const checkOnly = !!args.check;
const copyMode = !!args.copy;

const AGENTS_HEADER = `# AGENTS.md — ui-flow

> 本文件由 \`node scripts/sync-agents.mjs\` 生成，请勿手改；修改 \`skills/*/SKILL.md\` 后重新生成。
> 协议权威定义：\`specs/README.md\`。

## 技能索引（按工作流顺序）

| 顺序 | Skill | 用途 | 入口 |
|------|-------|------|------|
`;

const AGENTS_FOOTER = `
## 任何 Agent 都必须遵守的硬规则

1. \`features/**\` 只能从 \`@ui-flow/ui\` 导入 UI 组件，禁止直接导入 \`antd\`、\`@ant-design/*\`、\`@tonic-ui/*\`。
2. 在 \`specs/<feature>/gate.json\` 的 \`ui_approved\` 为 \`true\` 之前，**不得**创建或修改任何 \`api/\` 目录下的文件。
3. 永远不要自己执行 \`node scripts/gate.mjs approve|reject|reintegrate\`；把命令打印给人工执行。
4. 不要在功能分支上修改 \`packages/ui/**\` 与 \`design/tokens.css\`；需要时停下来上报。
5. 每个 Skill 的 \`SKILL.md\` 末尾都有 \`<STOP>\` 块，读到即停止，等待人工输入。

## 本地校验

\`\`\`bash
npm run check                       # brief · gate · 裸导入 · 降级登记
node scripts/check-boundaries.mjs --base main   # 变更边界与 API 门禁
\`\`\`
`;

const skills = (await readdir(skillsDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const problems = [];

async function ensureLink(target, source) {
  await mkdir(path.dirname(target), { recursive: true });
  const want = path.relative(path.dirname(target), source).split(path.sep).join("/");
  let current = null;
  try {
    const st = await lstat(target);
    current = st.isSymbolicLink() ? await readFile(target, "utf8").catch(() => null) : null;
    if (!st.isSymbolicLink() && !copyMode) {
      // 已存在非链接文件：删除重建
      await rm(target, { recursive: true, force: true });
    } else if (!st.isSymbolicLink() && copyMode) {
      current = "copy";
    }
  } catch {
    current = null;
  }
  if (copyMode) {
    const body = await readFile(source, "utf8");
    const same = current === "copy" && (await readFile(target, "utf8")) === body;
    if (!same) {
      if (checkOnly) return { stale: true };
      await writeFile(target, body);
    }
    return { ok: true };
  }
  const st = await lstat(target).catch(() => null);
  if (!st?.isSymbolicLink() || (current !== null && current !== want)) {
    if (checkOnly) return { stale: true };
    await rm(target, { force: true });
    await symlink(want, target, "dir");
  }
  return { ok: true };
}

async function writeIfChanged(file, content) {
  const prev = await readFile(file, "utf8").catch(() => null);
  if (prev === content) return { ok: true };
  if (checkOnly) return { stale: true };
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  return { ok: true };
}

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

const rows = [];
for (const name of skills) {
  const source = path.join(skillsDir, name, "SKILL.md");
  const text = await readFile(source, "utf8");
  const { meta, body } = parseFrontmatter(text);
  rows.push({ name, description: meta.summary ?? meta.description?.split(". ")[0] ?? "", order: Number(meta.order ?? 99) });

  for (const rel of [`.claude/skills/${name}`, `.agents/skills/${name}`]) {
    const r = await ensureLink(path.join(root, rel), path.join(skillsDir, name));
    if (r.stale) problems.push(`${rel} 与 skills/${name} 不一致`);
  }
  const mdc = `---\ndescription: ${meta.description ?? ""}\nglobs:\nalwaysApply: false\n---\n${body}`;
  const r = await writeIfChanged(path.join(root, ".cursor/rules", `ui-flow-${name}.mdc`), mdc);
  if (r.stale) problems.push(`.cursor/rules/ui-flow-${name}.mdc 与 skills/${name}/SKILL.md 不一致`);
}

rows.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
const agents = AGENTS_HEADER + rows.map((r, i) => `| ${i + 1} | \`${r.name}\` | ${r.description} | \`skills/${r.name}/SKILL.md\` |`).join("\n") + "\n" + AGENTS_FOOTER;
const r = await writeIfChanged(path.join(root, "AGENTS.md"), agents);
if (r.stale) problems.push("AGENTS.md 与 skills/ 不一致");

if (problems.length) {
  console.error(`✗ 同步产物过期：\n    ${problems.join("\n    ")}\n  运行 npm run sync:agents 重新生成`);
  process.exit(1);
}
console.log(checkOnly ? `✓ Agent 同步产物一致（${skills.length} 个 skill）` : `✓ 已同步 ${skills.length} 个 skill → .claude/skills · .agents/skills · .cursor/rules · AGENTS.md`);
