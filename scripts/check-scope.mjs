// 工具包仓库范围检查（方式 B：在本工具包仓库内开发，只允许工作流相关内容）。
// 仅对带 `.uiflow-toolkit` 标记的仓库生效；业务仓库（init 安装）自动跳过。

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";

export const TOOLKIT_MARKER = ".uiflow-toolkit";

export function isToolkitRepo(root) {
  return existsSync(path.join(root, TOOLKIT_MARKER));
}

/** 仓库内全部文件（git：已跟踪 + 未忽略的未跟踪；非 git：目录遍历）。 */
export async function listRepoFiles(root) {
  try {
    const out = execSync("git ls-files --cached --others --exclude-standard", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString();
    return out.split("\n").map((l) => l.trim()).filter(Boolean);
  } catch {
    const acc = [];
    async function walk(dir) {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (e.name === ".git" || e.name === "node_modules" || e.name === ".wt") continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) await walk(abs);
        else acc.push(path.relative(root, abs).split(path.sep).join("/"));
      }
    }
    await walk(root);
    return acc;
  }
}

/**
 * @returns {Promise<{ok:boolean, skipped?:boolean, summary:string, violations:string[]}>}
 */
export async function checkToolkitScope(root, files = null) {
  if (!isToolkitRepo(root)) {
    return { ok: true, skipped: true, summary: "非工具包仓库（无 .uiflow-toolkit），跳过", violations: [] };
  }
  const list = files ?? (await listRepoFiles(root));
  const violations = [];
  for (const f of list) {
    if (f.startsWith("features/")) {
      violations.push(`[S1] ${f}：工具包仓库只允许开发工作流相关内容，禁止业务功能页面 features/（业务 UI 请在业务仓库中用 init 方式开发）`);
    } else if (f.startsWith("api/")) {
      violations.push(`[S2] ${f}：工具包仓库禁止业务 api/ 目录`);
    } else if (/^specs\/[^_][^/]*\//.test(f)) {
      const m = /^specs\/([^/]+)\//.exec(f);
      if (m[1] === "_schemas" || m[1] === "_templates") continue;
      violations.push(`[S3] ${f}：工具包仓库只允许 specs/_schemas、specs/_templates、specs/README.md；业务 specs/<feature>/ 请在业务仓库中生成`);
    } else if (/^specs\/.*\/gate\.json$/.test(f) && !f.startsWith("specs/_templates/")) {
      violations.push(`[S3] ${f}：工具包仓库不得提交功能级 gate.json（示例请放 specs/_templates/）`);
    } else if (/^specs\/.*\/previews\/.*\.(png|jpg|jpeg|webp)$/i.test(f)) {
      violations.push(`[S3] ${f}：工具包仓库不得提交功能预览截图`);
    }
  }
  return {
    ok: violations.length === 0,
    summary: `${list.length} 个文件` + (violations.length ? `，${violations.length} 处越界` : "，均为工作流内容"),
    violations,
  };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const { parseArgs, fail, ok } = await import("./lib/cli.mjs");
  const { resolveRoot } = await import("./lib/paths.mjs");
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  const r = await checkToolkitScope(root);
  if (r.ok) ok(`仓库范围检查通过（${r.summary}）`);
  else {
    console.error(`✗ 工具包仓库出现非工作流内容（${r.violations.length} 处）：`);
    for (const v of r.violations) console.error(`    ${v}`);
    fail("本仓库（方式 B）只允许开发 ui-flow 工作流本身；业务功能请在业务仓库中用 `npx github:vince6799/ui-flow init` 开发");
  }
}
