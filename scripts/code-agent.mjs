#!/usr/bin/env node
// code-agent CLI 包装（M15.2）：转发到 Python 内核 `python3 -m app.cli`，保持 PYTHONPATH=backend 自动注入。
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env, PYTHONPATH: [path.join(root, "backend"), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) };
const r = spawnSync(process.env.PYTHON || "python3", ["-m", "app.cli", ...process.argv.slice(2)], { cwd: process.cwd(), env, stdio: "inherit" });
if (r.error) {
  console.error(`code-agent: 无法启动 Python 内核：${r.error.message}`);
  process.exit(1);
}
process.exit(r.status ?? 1);
