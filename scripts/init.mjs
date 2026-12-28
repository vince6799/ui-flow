#!/usr/bin/env node
// 一键激活：在目标业务仓库安装 ui-flow 并生成各 Agent 入口。
//
//   npx github:vince6799/ui-flow init [--target <dir>]      # 从 GitHub 直接运行（推荐）
//   node scripts/init.mjs [--target <dir>]                  # 已克隆本工具包时
//   node scripts/init.mjs                                   # 在已安装的目标仓库内重新同步入口
//
// 选项：
//   --target <dir>     目标仓库目录（默认当前目录；若是 git 子目录则提升到仓库根）
//   --platforms <list> 初始化时指定要支持的平台（默认 web，直接启用）；后期新增用 `ui-flow platforms add <p>` 进待办任务，
//                        再由用户确认执行 `ui-flow platforms start <p>` 开始
//   --platforms <list> 本仓库支持/启用的 UI 平台，逗号分隔：web,macos,windows,linux,android,ios（默认 web）
//   --agents <list>    要生成的入口，逗号分隔：claude,pi,codex,cursor（默认全部）
//   --copy             用文件副本代替软链接（Windows）
//   --force            覆盖目标仓库拥有的文件（ui-flow.config.json · design/tokens.css · CODEOWNERS · plugin.json · packages/ui）
//   --status           只显示安装与入口状态，不写入
//   --yes              非交互环境跳过确认

import { execSync } from "node:child_process";
import { readdir, realpath, stat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AGENTS, AGENT_NAMES, detectAgentClis, statusAgents, syncAgents } from "./lib/agents.mjs";
import { parseArgs } from "./lib/cli.mjs";
import { INIT_HINT, isInitialized, loadConfig } from "./lib/config.mjs";
import { addPlatforms, listPlatforms, removePlatforms, startPlatforms } from "./platforms.mjs";
import { normalizePlatforms } from "./lib/platforms.mjs";
import { installToolkit, extraSkills } from "./lib/install.mjs";
import { checkTiers } from "./check-tiers.mjs";

const TOOLKIT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const USAGE = `ui-flow init —— 一键在目标仓库激活 ui-flow
  ui-flow init [--target <dir>] [--platforms web,macos] [--agents claude,pi,codex,cursor] [--copy] [--force] [--status]
  ui-flow serve [--port 4173] [--host 127.0.0.1]     Server Web 页面（review UI + approve/reject）
  ui-flow platforms list | add <p1,p2> | start <p1,p2> | remove <p1,p2>
    add → 加入待办任务(pending，不启用)；用户确认后 start 才启用
  （全局安装：npm install -g github:vince6799/ui-flow；或 npx github:vince6799/ui-flow init …）`;

const args = parseArgs(process.argv.slice(2));
const [sub] = args._;

// 校验 --platforms
let requestedPlatforms = null;
if (args.platforms !== undefined) {
  const np = normalizePlatforms(args.platforms);
  if (!np.ok) {
    console.error(`✗ --platforms 非法：${np.error}`);
    process.exit(2);
  }
  requestedPlatforms = np.platforms;
}


if (args.help || args.h || sub === "help") {
  console.log(USAGE);
  process.exit(0);
}

// serve 子命令：Server Web 页面（review UI + approve/reject）
if (sub === "serve") {
  const { serveCli } = await import("./server.mjs");
  await serveCli({ ...args, root: args.root ?? args.target });
  process.exit(0);
}
const agents = String(args.agents ?? AGENT_NAMES.join(",")).split(",").map((s) => s.trim()).filter(Boolean);
const unknown = agents.filter((a) => !AGENT_NAMES.includes(a));
if (unknown.length) {
  console.error(`✗ 未知 Agent：${unknown.join(", ")}（可选：${AGENT_NAMES.join(", ")}）`);
  process.exit(2);
}

// 1. 解析目标目录（git 子目录提升到仓库根）
let target = path.resolve(args.target ?? process.cwd());
if (!(await stat(target).catch(() => null))?.isDirectory()) {
  console.error(`✗ 目标目录不存在：${target}`);
  process.exit(2);
}
try {
  const top = execSync("git rev-parse --show-toplevel", { cwd: target, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  // macOS 的 /var → /private/var 等符号链接会让同一目录字面不同，按真实路径比较
  if (top && (await realpath(top).catch(() => top)) !== (await realpath(target).catch(() => target))) {
    console.log(`! 目标在 git 仓库子目录内，提升到仓库根：${top}`);
    target = top;
  } else if (top) {
    target = top;
  }
} catch {
  console.warn(`! ${target} 不是 git 仓库；建议在仓库根目录运行（继续，但 CI/门禁需要 git）`);
}

// platforms 子命令：list | add（进待办任务）| start（用户确认开始）| remove
if (args._[0] === "platforms") {
  const [, action, value] = args._;
  if (!isInitialized(target)) {
    console.error(`✗ ${INIT_HINT}`);
    process.exit(1);
  }
  try {
    if (action === "list" || !action) {
      const s = await listPlatforms(target);
      console.log(`已启用平台：${s.enabled.join(", ")}`);
      if (s.tasks.length) for (const tk of s.tasks) console.log(`  - ${tk.platform} [${tk.status}] 加入于 ${tk.addedAt}${tk.startedAt ? `，开始于 ${tk.startedAt}` : ""}`);
      else console.log("平台任务：（无）");
      console.log(`待确认平台：${s.pending.join(", ") || "（无）"}`);
      console.log(`可用平台：${["web","macos","windows","linux","android","ios"].join(", ")}`);
      process.exit(0);
    } else if (action === "add") {
      const r = await addPlatforms(target, value);
      if (r.added.length) {
        console.log(`✓ 已加入待办任务：${r.added.join(", ")}（status=pending，未启用）`);
        console.log(`用户确认开始后执行：ui-flow platforms start ${r.added.join(",")}`);
      } else console.log(`✓ 无新增（跳过：${r.skipped.join(", ")}）`);
      console.log(`已启用平台：${r.enabled.join(", ")} · 待确认平台：${r.pending.join(", ") || "（无）"}`);
    } else if (action === "start") {
      const r = await startPlatforms(target, value);
      console.log(`✓ 已开始并启用：${r.started.join(", ") || "（无新增）"}`);
      console.log(`已启用平台：${r.enabled.join(", ")} · 待确认平台：${r.pending.join(", ") || "（无）"}`);
    } else if (action === "remove") {
      const r = await removePlatforms(target, value);
      console.log(`✓ 已启用平台：${r.enabled.join(", ")}` + (r.removedEnabled.length ? `（移除启用：${r.removedEnabled.join(", ")}）` : "") + (r.removedPending.length ? `（取消待办：${r.removedPending.join(", ")}）` : ""));
    } else {
      console.log(USAGE);
      process.exit(2);
    }
    process.exit(0);
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
}

// 2. 状态模式
if (args.status || sub === "status") {
  const s = await statusAgents(target);
  const installed = !!(await stat(path.join(target, "ui-flow.config.json")).catch(() => null));
  console.log(`ui-flow status — ${target}`);
  console.log(`  安装：${installed ? "ui-flow.config.json ✓" : "未安装"} · skills ${s.skills} 个`);
  if (installed) {
    const sp = await listPlatforms(target);
    console.log(`  启用平台：${sp.enabled.join(", ")}` + (sp.pending.length ? `  待确认平台任务：${sp.pending.join(", ")}` : ""));
  }
  for (const [key, e] of Object.entries(s.entries)) {
    console.log(`  ${e.label.padEnd(12)} ${e.path.padEnd(18)} ${e.enabled === false ? "— 未启用" : e.ok ? "✓" : "✗"} ${e.enabled === false ? "" : e.count}`);
  }
  for (const p of s.problems) console.log(`  ! ${p}`);
  process.exit(s.problems.length ? 1 : 0);
}

const isSelf = target === TOOLKIT;
const isToolkitTarget = !!(await stat(path.join(target, ".uiflow-toolkit")).catch(() => null));
const syncOnly = sub === "sync" || isSelf || isToolkitTarget;
const isInstalled = !!(await stat(path.join(target, "ui-flow.config.json")).catch(() => null));
if (!syncOnly && isInstalled && !args.yes && process.stdin.isTTY && !args.force) {
  const rl = (await import("node:readline")).createInterface({ input: process.stdin, output: process.stdout });
  const ans = await rl.question(`目标已安装 ui-flow，将更新工具包文件并重新生成入口。继续？[y/N] `);
  rl.close();
  if (!/^y/i.test(ans.trim())) {
    console.log("已取消");
    process.exit(0);
  }
}

// 3. 安装（目标即工具包本身或 sync 子命令时跳过）
if (!syncOnly) {
  const r = await installToolkit(TOOLKIT, target, { force: !!args.force });
  console.log(`✓ 安装 ui-flow → ${target}`);
  if (r.added.length) console.log(`  新增 ${r.added.length}：${r.added.slice(0, 6).join(" · ")}${r.added.length > 6 ? " …" : ""}`);
  if (r.updated.length) console.log(`  更新 ${r.updated.length}：${r.updated.slice(0, 6).join(" · ")}${r.updated.length > 6 ? " …" : ""}`);
  if (r.unchanged) console.log(`  未变 ${r.unchanged}`);
  if (r.kept.length) console.log(`  保留（目标已有，--force 可覆盖）：${r.kept.join(" · ")}`);
  const extra = await extraSkills(TOOLKIT, target);
  if (extra.length) console.log(`! 目标 skills/ 含非工具包 skill：${extra.join(", ")}（保留，请确保它们也在 AGENTS.md 索引内）`);
} else if (isSelf || isToolkitTarget) {
  console.log("ℹ 这是 ui-flow 工作流工具包仓库（.uiflow-toolkit），不是 UI 开发仓库，不在此安装。");
  console.log("  UI 开发请在该 UI 开发仓库中执行：npx github:vince6799/ui-flow init");
  console.log("  本次仅同步工具包自身的 Agent 入口（开发工作流用）。");
} else {
  console.log("ℹ sync 模式：跳过安装，只同步入口");
}

// 3.5 写入启用平台（--platforms 指定；未指定且配置里没有则默认 web）
if (!isSelf) {
  const cfgFile = path.join(target, "ui-flow.config.json");
  try {
    const raw = JSON.parse(await readFile(cfgFile, "utf8"));
    if (requestedPlatforms) raw.enabledPlatforms = requestedPlatforms;
    else if (!Array.isArray(raw.enabledPlatforms) || raw.enabledPlatforms.length === 0) raw.enabledPlatforms = ["web"];
    if (Array.isArray(raw.platformTasks)) {
      raw.platformTasks = raw.platformTasks.filter((tk) => !(tk.status === "pending" && raw.enabledPlatforms.includes(tk.platform)));
    }
    await writeFile(cfgFile, JSON.stringify(raw, null, 2) + "\n");
  } catch {}
}

// 4. 生成入口 + 校验
const sync = await syncAgents(target, { copy: !!args.copy, agents });
const lines = [];
for (const key of agents) lines.push(`${AGENTS[key].label} → ${AGENTS[key].dir ?? AGENTS[key].file}`);
console.log(`✓ 入口：${lines.join(" · ")}${args.copy ? "（副本模式）" : ""}`);
const sPlat = await listPlatforms(target);
console.log(`✓ 启用平台：${sPlat.enabled.join(", ")}（后期新增：ui-flow platforms add <platform> → 用户确认后 start）`);
if (sPlat.pending.length) console.log(`  待确认平台任务：${sPlat.pending.join(", ")}（ui-flow platforms start <platform>）`);

const forks = sync.problems;
const tiers = await checkTiers(target, await loadConfig(target));
if (tiers.ok) console.log(`✓ 降级登记：Tier1=${tiers.tiers[1]} Tier2=${tiers.tiers[2]} Tier3=${tiers.tiers[3]}`);
else for (const v of tiers.violations) console.log(`  ! tiers: ${v}`);

// 5. 本机 Agent CLI（信息）
const clis = await detectAgentClis();
console.log(`ℹ 本机 Agent CLI：${Object.values(clis).map((c) => `${c.label} ${c.found ? "✓" : "—"}`).join(" · ")}`);

console.log(`
下一步
  1. cd ${target} && git add -A && git commit -m "chore: activate ui-flow"
  2. GitHub：创建标签 design-tokens、ui-infra；main 分支保护要求检查 "Gate & static checks"
  3. 把 .github/CODEOWNERS 中的 @your-org/... 换成真实团队
  4. 开始：bash scripts/worktree.sh <feature>   →   node scripts/gate.mjs init --feature <feature>
  5. 后期新增平台：ui-flow platforms add <p> 加入待办 → 用户确认后 ui-flow platforms start <p>
  文档：docs/ui-flow/getting-started.md`);
if (forks.length) {
  console.error(`\n✗ 入口校验未通过：\n    ${forks.join("\n    ")}`);
  process.exit(1);
}
