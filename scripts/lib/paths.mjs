// 路径、glob 与文件系统小工具。

import { existsSync, realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { execSync } from "node:child_process";

/** 确定仓库根目录：--root > UI_FLOW_ROOT > git toplevel > 从 cwd 向上找 ui-flow.config.json > cwd */
export function resolveRoot(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.UI_FLOW_ROOT) return path.resolve(process.env.UI_FLOW_ROOT);
  try {
    return execSync("git rev-parse --show-toplevel", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    let dir = process.cwd();
    for (;;) {
      if (existsSync(path.join(dir, "ui-flow.config.json"))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) return process.cwd();
      dir = parent;
    }
  }
}

export function toPosix(p) {
  return p.split(path.sep).join("/");
}

export function rel(root, abs) {
  return toPosix(path.relative(root, abs));
}

/** 极简 glob：支持 `*`（单层）与 `**`（多层）。 */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*";
        i++;
        if (glob[i + 1] === "/") i++;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${re}$`);
}

export function matchAny(relPath, globs) {
  return globs.some((g) => globToRegExp(g).test(relPath));
}

export function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

export function isDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** 从 api 路径推断 feature：api/<f>/... 或 features/<f>/api/...；推断不出返回 null。 */
export function featureFromApiPath(relPath, cfg) {
  let m = relPath.match(/^features\/([a-z0-9][a-z0-9-]*)\/api\//);
  if (m) return m[1];
  m = relPath.match(/^api\/([a-z0-9][a-z0-9-]*)\//);
  if (m) return m[1];
  return null;
}

export function featureFromPath(relPath, cfg) {
  let m = relPath.match(/^features\/([a-z0-9][a-z0-9-]*)\//);
  if (m) return m[1];
  m = relPath.match(/^specs\/([a-z0-9][a-z0-9-]*)\//);
  if (m && !m[1].startsWith("_")) return m[1];
  return null;
}

export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
export const today = () => new Date().toISOString().slice(0, 10);

/** 是否为直接执行的入口脚本（用 realpath 比较，兼容 /var→/private/var、/tmp 等符号链接路径） */
export function isMainModule(metaUrl) {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}
