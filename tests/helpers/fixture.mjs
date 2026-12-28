// 测试夹具：在临时目录创建一个符合 ui-flow 布局的“业务仓库”。
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const REPO = fileURLToPath(new URL("../../", import.meta.url));

export async function makeFixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "ui-flow-"));
  await cp(path.join(REPO, "packages"), path.join(dir, "packages"), { recursive: true });
  await cp(path.join(REPO, "design"), path.join(dir, "design"), { recursive: true });
  await cp(path.join(REPO, "ui-flow.config.json"), path.join(dir, "ui-flow.config.json"));
  await mkdir(path.join(dir, "specs"), { recursive: true });
  await mkdir(path.join(dir, "features"), { recursive: true });
  return dir;
}

export async function write(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

export async function touch(file) {
  await write(file, "png\n");
}

export function gate(args, { root, env = {} } = {}) {
  return spawnSync(process.execPath, [path.join(REPO, "scripts/gate.mjs"), "--root", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, UI_FLOW_ROOT: "", ...env },
  });
}

export function check(args, { root, env = {} } = {}) {
  return spawnSync(process.execPath, [path.join(REPO, "scripts/ui-flow-check.mjs"), "--root", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, UI_FLOW_ROOT: "", ...env },
  });
}

export function git(cwd, ...args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

export function goodBrief(feature) {
  return `---
brief_version: 1
feature: ${feature}
status: ready
grill_rounds: 1
created: 2025-01-01
updated: 2025-01-01
---

# Brief: ${feature}

## 1. Problem

运营需要一个可筛选的订单列表，当前只能导出 Excel 后手工查找。

## 2. Users & Scenarios

- **Primary user**: 运营专员
- **Scenario 1**: 按状态筛选订单并批量导出

## 3. Scope

### In scope

- 列表、筛选、分页

### Out of scope

- 订单详情页

## 4. Acceptance Criteria

- [ ] AC1: 列表展示订单号、状态、金额
- [ ] AC2: 空态提供「新建订单」入口

## 5. Decisions

| ID | Question | Decision | Source | Confidence |
|----|----------|----------|--------|------------|
| D1 | 分页方式 | 服务端分页 | user | high |
| D2 | 默认每页条数 | 50 | A1 | medium |

## 6. Assumptions

- ASSUMPTION A1: 每页 50 条够用 — default: 默认 50，可切换 20/100 — confidence: medium

## 7. Component Hints

- DataTable（Tier 2 已登记）
`;
}

export async function writeVariants(root, feature, { id = "V1" } = {}) {
  const preview = path.join(root, "specs", feature, "previews");
  for (const s of ["empty", "loading", "error", "success"]) await touch(path.join(preview, `${id}-${s}.png`));
  await write(path.join(root, "specs", feature, "checklist.md"), "# checklist\n");
  await mkdir(path.join(root, "features", feature, "ui", id), { recursive: true });
  const variants = [
    {
      id,
      title: `${id} layout`,
      path: `features/${feature}/ui/${id}`,
      four_states: Object.fromEntries(["empty", "loading", "error", "success"].map((s) => [s, `specs/${feature}/previews/${id}-${s}.png`])),
      checklist_ref: `specs/${feature}/checklist.md`,
      notes: "",
    },
  ];
  await write(path.join(root, "specs", feature, "variants.json"), JSON.stringify(variants, null, 2));
  return `specs/${feature}/variants.json`;
}

export async function writeIntegration(root, feature, files) {
  for (const f of files) await write(path.join(root, f), "export {};\n");
  const integration = {
    openapi_ref: "api/openapi.yaml#/paths/~1v1~1orders",
    dto_map_path: `specs/${feature}/api-map.json`,
    dom_lock_path: `specs/${feature}/dom-lock.json`,
    dom_verified: true,
    conflicts: [],
    files,
    integrated_at: "2025-01-02T00:00:00Z",
  };
  await write(path.join(root, `specs/${feature}/api-map.json`), "{}\n");
  await write(path.join(root, `specs/${feature}/dom-lock.json`), JSON.stringify({ variant: "V1", nodes: [{ testid: "dt-root" }] }));
  const file = `specs/${feature}/api-integration.json`;
  await write(path.join(root, file), JSON.stringify(integration, null, 2));
  return file;
}

export const cleanup = (dir) => rm(dir, { recursive: true, force: true });
