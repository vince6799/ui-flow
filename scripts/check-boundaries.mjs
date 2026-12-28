// 目录边界与门禁规则（specs/README.md §4）：
//   R1 业务/UI 基础设施分离：features/** 不得与 packages/ui/** 或 design/tokens.css 同批变更
//   R2 API 门禁：api/** 或 features/*/api/** 的新增/修改必须对应 ui_approved === true
//   R3 令牌保护：design/tokens.css 变更需要 design-tokens 标签
//   R6 审批者黑名单：gate.json 中任何 approval 的 by 不得是 Agent 名称

import { readFile } from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";
import { assertGateShape, isApiAllowed, replayHistory } from "./lib/state-machine.mjs";
import { featureFromApiPath, isFile, matchAny } from "./lib/paths.mjs";

export const RULES = Object.freeze({
  R1: "业务 UI 变更夹带 packages/ui/** 或 design/tokens.css",
  R2: "未审批（ui_approved !== true）即变更 api/",
  R3: "design/tokens.css 变更缺少 design-tokens 标签",
  R6: "审批记录由 Agent 签署",
});

/** 完整校验一份 gate（形状 + feature 一致 + history 合法 + 审批者非 Agent）。 */
export async function validateGateFully(gate, feature, cfg) {
  const errors = [];
  if (gate.feature !== feature) errors.push(`feature=${gate.feature} 与目录 ${feature} 不一致`);
  errors.push(...(await assertGateShape(gate)).map((e) => `Schema: ${e}`));
  errors.push(...replayHistory(gate));
  for (const a of gate.approvals ?? []) {
    const n = String(a.by).toLowerCase();
    if (cfg.agentNames.some((x) => n === x || n.includes(`${x}-`) || n.startsWith(`${x}_`) || n.endsWith(`-${x}`))) {
      errors.push(`审批 ${a.id} 由 Agent「${a.by}」签署，无效`);
    }
  }
  return errors;
}

async function loadGate(root, cfg, feature) {
  const file = path.join(root, cfg.specsDir, feature, "gate.json");
  if (!isFile(file)) return { missing: true, file };
  try {
    return { gate: JSON.parse(await readFile(file, "utf8")), file };
  } catch (e) {
    return { broken: e.message, file };
  }
}

export function changedFilesFromDiff(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** 读取 git 变更文件（新增/修改/重命名，不含删除）。 */
export function gitChangedFiles(root, base, { cwd = root } = {}) {
  const out = execSync(`git diff --name-only --diff-filter=ACMR ${base}...HEAD`, { cwd, stdio: ["ignore", "pipe", "ignore"] }).toString();
  const files = changedFilesFromDiff(out);
  if (root !== cwd) {
    // worktree/subdir：把相对 cwd 的路径转成相对 root
    return files.map((f) => path.relative(root, path.resolve(cwd, f)).split(path.sep).join("/")).filter((f) => !f.startsWith(".."));
  }
  return files;
}

/**
 * @param {string} root
 * @param {object} cfg
 * @param {string[]} files 变更文件（相对 root，posix）
 * @param {{labels?:string[], allowTokens?:boolean, allowUiInfra?:boolean, deleted?:Set<string>}} opts
 */
export async function checkBoundaries(root, cfg, files, opts = {}) {
  const violations = [];
  const labels = new Set([...(opts.labels ?? []), ...(opts.allowTokens ? [cfg.labels.allowTokens] : []), ...(opts.allowUiInfra ? [cfg.labels.allowUiInfra] : [])]);
  const protectedHit = files.filter((f) => matchAny(f, cfg.protectedPaths));
  const featureHit = files.filter((f) => f.startsWith(`${cfg.featuresDir}/`) && !f.startsWith(`${cfg.featuresDir}/_`));

  if (featureHit.length && protectedHit.length) {
    if (!labels.has(cfg.labels.allowUiInfra)) {
      violations.push(`[R1] ${RULES.R1}：\n    业务：${featureHit.slice(0, 3).join(", ")}${featureHit.length > 3 ? " …" : ""}\n    基础：${protectedHit.join(", ")}\n    → 拆成两个 PR，或由基础设施负责人添加 "${cfg.labels.allowUiInfra}" 标签`);
    }
  }

  if (files.includes(cfg.tokensFile) && !labels.has(cfg.labels.allowTokens)) {
    violations.push(`[R3] ${RULES.R3}：${cfg.tokensFile} 被修改，请添加 "${cfg.labels.allowTokens}" 标签（或 --allow-tokens）`);
  }

  const apiFiles = files.filter((f) => matchAny(f, cfg.apiDirs.map((d) => `${d}/**`)) && !matchAny(f, cfg.apiExempt.map((d) => `${d}/**`)));
  const byFeature = new Map();
  for (const f of apiFiles) {
    const feature = featureFromApiPath(f, cfg);
    if (!feature) continue;
    byFeature.set(feature, [...(byFeature.get(feature) ?? []), f]);
  }
  for (const [feature, list] of byFeature) {
    const { gate, missing, broken, file } = await loadGate(root, cfg, feature);
    if (missing) {
      violations.push(`[R2] ${RULES.R2}：${list.join(", ")}\n    找不到 ${cfg.specsDir}/${feature}/gate.json`);
      continue;
    }
    if (broken) {
      violations.push(`[R2] ${RULES.R2}：${file} 不是合法 JSON（${broken}）`);
      continue;
    }
    const errors = await validateGateFully(gate, feature, cfg);
    if (errors.length) violations.push(`[R2/R6] ${cfg.specsDir}/${feature}/gate.json 非法：\n    ${errors.join("\n    ")}`);
    if (!isApiAllowed(gate)) {
      violations.push(`[R2] ${RULES.R2}：${list.join(", ")}\n    ${feature} 当前 state=${gate.state} ui_approved=${gate.ui_approved}，请先由人工执行 gate.mjs approve`);
    }
  }

  // 本次变更触及的 gate.json 也做完整校验（防止手改绕过）
  for (const f of files) {
    const m = f.match(new RegExp(`^${cfg.specsDir}/([a-z0-9][a-z0-9-]*)/gate\\.json$`));
    if (!m) continue;
    const { gate, broken } = await loadGate(root, cfg, m[1]);
    if (broken) violations.push(`gate.json 不是合法 JSON：${f}`);
    else if (gate) {
      const errors = await validateGateFully(gate, m[1], cfg);
      if (errors.length) violations.push(`${f} 非法：\n    ${errors.join("\n    ")}`);
    }
  }

  return { ok: violations.length === 0, violations, files };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const { parseArgs, fail, ok, usage } = await import("./lib/cli.mjs");
  const { loadConfig } = await import("./lib/config.mjs");
  const { isFile, resolveRoot } = await import("./lib/paths.mjs");
  const { readFileSync } = await import("node:fs");
  const args = parseArgs(process.argv.slice(2));
  if (!args.base && !args.changed && args._.length === 0) {
    usage("用法：node scripts/check-boundaries.mjs (--base <git-ref> | --changed <list-file> | <file> ...) [--root <repo>] [--label <name>]... [--allow-tokens] [--allow-ui-infra]");
  }
  const root = resolveRoot(args.root);
  const cfg = await loadConfig(root);
  let files = args._;
  if (args.changed) {
    if (!isFile(args.changed)) fail(`--changed 文件不存在：${args.changed}`);
    files = changedFilesFromDiff(readFileSync(args.changed, "utf8"));
  } else if (args.base) {
    files = gitChangedFiles(root, args.base);
  }
  const labels = [].concat(args.label ?? []);
  const result = await checkBoundaries(root, cfg, files, { labels, allowTokens: !!args.allowTokens, allowUiInfra: !!args.allowUiInfra });
  if (result.ok) ok(`目录边界检查通过（${files.length} 个变更文件）`);
  else {
    console.error(`✗ 目录边界违规 ${result.violations.length} 项：`);
    for (const v of result.violations) console.error(`    ${v}`);
    fail("门禁阻断：请修正后重新提交");
  }
}
