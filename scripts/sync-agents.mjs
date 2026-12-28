#!/usr/bin/env node
// 把 skills/*/SKILL.md（唯一真源）同步为各 Agent 的加载形式，并检测分叉：
//   Claude Code / Pi ：.claude/skills/<name> 与 .agents/skills/<name> → 符号链接到 skills/<name>
//   Cursor           ：.cursor/rules/<name>.mdc（frontmatter + 正文副本）
//   Codex / 通用     ：AGENTS.md（生成技能索引与硬规则）
// 用法：node scripts/sync-agents.mjs [--root <repo>] [--copy] [--check] [--agents claude,pi,codex,cursor]
//   --copy   用文件副本代替符号链接（Windows）
//   --check  只校验入口与源是否一致、是否存在分叉副本，不写入（CI 用）

import { parseArgs } from "./lib/cli.mjs";
import { AGENTS, AGENT_NAMES, syncAgents } from "./lib/agents.mjs";
import { resolveRoot } from "./lib/paths.mjs";

const args = parseArgs(process.argv.slice(2));
const root = resolveRoot(args.root);
const agents = String(args.agents ?? AGENT_NAMES.join(",")).split(",").map((s) => s.trim()).filter(Boolean);
const unknown = agents.filter((a) => !AGENT_NAMES.includes(a));
if (unknown.length) {
  console.error(`✗ 未知 Agent：${unknown.join(", ")}（可选：${AGENT_NAMES.join(", ")}）`);
  process.exit(2);
}

const r = await syncAgents(root, { copy: !!args.copy, check: !!args.check, agents });
if (!r.ok) {
  console.error(`✗ 入口与源不一致：\n    ${r.problems.join("\n    ")}\n  运行 node scripts/sync-agents.mjs 重新生成`);
  process.exit(1);
}
console.log(args.check ? `✓ Agent 入口一致（${r.skills} 个 skill，无分叉）` : `✓ 已同步 ${r.skills} 个 skill → ${agents.map((a) => AGENTS[a].dir ?? AGENTS[a].file).join(" · ")}`);
