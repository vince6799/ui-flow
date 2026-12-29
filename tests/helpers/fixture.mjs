// 测试夹具：在临时目录创建一个符合 ui-flow 布局的“业务仓库”。
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { syncAdrIndex } from "../../scripts/lib/adr.mjs";
import { isFile } from "../../scripts/lib/paths.mjs";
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
  await cp(path.join(REPO, "scripts"), path.join(dir, "scripts"), { recursive: true });
  await cp(path.join(REPO, "skills"), path.join(dir, "skills"), { recursive: true });
  await cp(path.join(REPO, "web"), path.join(dir, "web"), { recursive: true });
  await cp(path.join(REPO, "specs/_schemas"), path.join(dir, "specs/_schemas"), { recursive: true });
  await cp(path.join(REPO, "specs/_templates"), path.join(dir, "specs/_templates"), { recursive: true });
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

export function goodBrief(feature, { platforms = ["web"] } = {}) {
  return `---
brief_version: 1
feature: ${feature}
platforms: [${platforms.join(", ")}]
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


export function goodDesignDirection(feature) {
  return `---
skill: design-director
feature: ${feature}
updated: 2025-01-01
---

# Design Direction: ${feature}

## 1. Tone Keywords

- **紧凑** — 表格行高 40px，一屏至少 12 行
- **鲜明** — 主操作使用 primary 语义色且唯一
- **克制** — 仅用令牌层次，无装饰效果
- **可扫读** — 数字列右对齐并使用 tabular-nums
- **一致** — 间距落在 4/8/12/16/24 刻度

## 2. Forbidden

- 噪点、颗粒、光斑辉光、玻璃拟态等装饰效果
- 视差、3D 翻转、滚动触发的大段动效、跑马灯
- 营销页式全屏 hero、三列 emoji 卡片

## 3. Tonic Semantic Mapping

| Area | Tonic UI v3 component / token | Tier |
|------|-------------------------------|------|
| 工具栏 / 筛选 | Tonic Button · Input · Select；\`--uiflow-space-2/4\` | 1 |
| 列表 | DataTable | 2 |
| 空态 | EmptyState | 3 |

## 4. Hierarchy & Density

1. 信息优先级：工具栏 → 列表 → 分页；主操作唯一且右对齐。
2. 表格：表头 13px/600，单元格 14px/400，行高 40px，数字列 \`tabular-nums\`。

## 5. Motion & Feedback

- 仅状态切换与展开/折叠使用过渡，时长 ≤ 200ms，\`prefers-reduced-motion\` 下关闭。
`;
}

export async function writeDesignDirection(root, feature) {
  const rel = `specs/${feature}/design-direction.md`;
  await write(path.join(root, rel), goodDesignDirection(feature));
  return rel;
}

export function goodAuditReport(feature, variant = "V1", { platform = "web" } = {}) {
  const base = ["alignment", "numbers", "states", "copy", "contrast", "a11y", "motion", "density"];
  const platformExtras = {
    web: [],
    macos: ["dpi-scaling", "screen-reader", "keyboard-shortcuts", "window-states"],
    windows: ["dpi-scaling", "screen-reader", "keyboard-shortcuts", "window-states"],
    linux: ["dpi-scaling", "screen-reader", "keyboard-shortcuts", "window-states"],
    android: ["touch-target", "dynamic-type", "safe-area", "screen-reader"],
    ios: ["touch-target", "dynamic-type", "safe-area", "screen-reader"],
  }[platform] ?? [];
  const checks = [
    ...base.map((rule) => ({ rule, status: rule === "motion" ? "na" : "pass", note: rule === "motion" ? "无过渡" : "" })),
    ...platformExtras.map((rule) => ({ rule, status: "pass", note: "" })),
    ...[1, 2, 3].map((i) => ({ rule: `forbidden:${i}`, status: "pass", note: "" })),
  ];
  return {
    schema_version: 1,
    skill: "ui-audit-guidelines",
    feature,
    variant,
    platform,
    audited_at: "2025-01-02T00:00:00Z",
    baseline: `specs/${feature}/design-direction.md`,
    checks,
    items: [],
    blocker_count: 0,
  };
}

export async function writeAuditReport(root, feature, variant = "V1", overrides = {}, opts = {}) {
  const rel = `specs/${feature}/audit-report.json`;
  const platform = opts.platform ?? overrides.platform ?? "web";
  await write(path.join(root, rel), JSON.stringify({ ...goodAuditReport(feature, variant, { platform }), ...overrides }, null, 2));
  return rel;
}


export function goodFeatureAdr(feature, { id = `${feature}-0001`, status = "accepted" } = {}) {
  return `---
adr: "${id}"
title: "${feature} UI 决策"
status: ${status}
date: 2025-01-01
deciders: [${status === "accepted" ? "vince6799" : "pending-review"}]
related: [${feature}]
---

# ADR-${id}

## 背景与问题

${feature} 的架构与交互决策记录。

## 约束

- 遵循 ui-flow 门禁与组件隔离

## 候选方案

### 方案 A：采用当前方案（已采纳）

- 说明：按 brief/design-direction 实现
- 优点：与企业控制台规范一致
- 缺点：需遵循契约

### 方案 B：自由发挥（被拒）

- 说明：不记录决策、不做审计
- 优点：快
- 缺点：不可追溯、易返工
- 被拒原因：工作流要求决策留痕并保持跨 Agent 一致

## 决策

采用方案 A。

## 后果

### 正面

- 决策可追溯

### 负面 / 风险

- 需维护 ADR

## 迁移与兼容

无破坏性变更。

## 回滚

修改实现并新增 ADR 记录。
`;
}

export async function ensureAdrScaffold(root) {
  const readme = path.join(root, "docs/adr/README.md");
  if (isFile(readme)) return;
  await mkdir(path.join(root, "docs/adr"), { recursive: true });
  await cp(path.join(REPO, "specs/_templates/adr/README.md"), readme);
  await cp(path.join(REPO, "specs/_templates/adr/_template.md"), path.join(root, "docs/adr/_template.md"));
}

export async function writeFeatureAdr(root, feature, { id = `${feature}-0001`, status = "accepted", sync = true } = {}) {
  await ensureAdrScaffold(root);
  const slug = "ui-decisions";
  await write(path.join(root, `docs/adr/${id}-${slug}.md`), goodFeatureAdr(feature, { id, status }));
  if (sync) {
    try {
      await syncAdrIndex(root);
    } catch {}
  }
  return `docs/adr/${id}-${slug}.md`;
}

export async function writeVariants(root, feature, { id = "V1", platform = "web", append = false, adr = "accepted", adrSync = true } = {}) {
  if (adr !== "none") await writeFeatureAdr(root, feature, { id: `${feature}-0001`, status: adr, sync: adrSync });
  const preview = path.join(root, "specs", feature, "previews", platform);
  for (const s of ["empty", "loading", "error", "success"]) await touch(path.join(preview, `${id}-${s}.png`));
  await write(path.join(root, "specs", feature, "checklist.md"), "# checklist\n\n## 验收\n- [ ] AC1: 列表展示关键字段\n- [ ] AC2: 空态提供下一步入口\n");
  await mkdir(path.join(root, "features", feature, "ui", platform, id), { recursive: true });
  const item = {
    id,
    platform,
    title: `${id} layout`,
    path: `features/${feature}/ui/${platform}/${id}`,
    four_states: Object.fromEntries(["empty", "loading", "error", "success"].map((s) => [s, `specs/${feature}/previews/${platform}/${id}-${s}.png`])),
    checklist_ref: `specs/${feature}/checklist.md`,
    notes: "",
  };
  let variants = [item];
  if (append) {
    const prev = await readFile(path.join(root, "specs", feature, "variants.json"), "utf8").catch(() => null);
    if (prev) variants = [...JSON.parse(prev), item];
  }
  await write(path.join(root, "specs", feature, "variants.json"), JSON.stringify(variants, null, 2));
  return `specs/${feature}/variants.json`;
}

export async function writeIntegration(root, feature, files, { platforms = ["web"] } = {}) {
  for (const f of files) await write(path.join(root, f), "export {};\n");
  const view_locks = {};
  const view_verified = {};
  for (const p of platforms) {
    view_locks[p] = `specs/${feature}/view-lock.${p}.json`;
    view_verified[p] = true;
    await write(path.join(root, view_locks[p]), JSON.stringify({ platform: p, variant: "V1", nodes: [{ testid: "dt-root" }] }, null, 2));
  }
  const integration = {
    openapi_ref: "api/openapi.yaml#/paths/~1v1~1orders",
    dto_map_path: `specs/${feature}/api-map.json`,
    view_locks,
    view_verified,
    conflicts: [],
    files,
    integrated_at: "2025-01-02T00:00:00Z",
  };
  await write(path.join(root, `specs/${feature}/api-map.json`), "{}\n");
  const file = `specs/${feature}/api-integration.json`;
  await write(path.join(root, file), JSON.stringify(integration, null, 2));
  return file;
}

export const cleanup = (dir) => rm(dir, { recursive: true, force: true });
