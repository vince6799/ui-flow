import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeFixture, write, touch, cleanup } from "./helpers/fixture.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";
import { scanImports } from "../scripts/scan-imports.mjs";
import { checkTiers } from "../scripts/check-tiers.mjs";
import { checkBoundaries, validateGateFully } from "../scripts/check-boundaries.mjs";
import { createGate, transition } from "../scripts/lib/state-machine.mjs";

let root;
let cfg;
before(async () => {
  root = await makeFixture();
  cfg = await loadConfig(root);
});
after(() => cleanup(root));

test("裸导入扫描：拦截 antd / @ant-design / @tonic-ui / 深度导入，放行 @ui-flow/ui", async () => {
  await write(path.join(root, "features/demo/ui/V1/index.tsx"), `import { Button } from "antd";
import { DownOutlined } from "@ant-design/icons";
export { default } from 'tonic-ui';
const x = require("@tonic-ui/react");
const y = await import("antd/lib/table");
import { DataTable } from "@ui-flow/ui";
import { helper } from "../../packages/ui/src/custom/empty-state/EmptyState";
`);
  await write(path.join(root, "features/demo/ui/V1/style.css"), `@import "antd/dist/reset.css";\n`);
  await write(path.join(root, "features/demo/ui/V1/ok.ts"), `import { EmptyState } from "@ui-flow/ui";\nexport const ok = EmptyState;\n`);
  const r = await scanImports(root, cfg);
  assert.equal(r.ok, false);
  const joined = r.violations.join("\n");
  for (const frag of ['"antd"', '"@ant-design/icons"', '"tonic-ui"', '"@tonic-ui/react"', '"antd/lib/table"', "深度导入", "antd/dist/reset.css"]) {
    assert.ok(joined.includes(frag), `应拦截 ${frag}:\n${joined}`);
  }
  assert.ok(!joined.includes("ok.ts"), "只导入 @ui-flow/ui 的文件不应被报告");
  assert.ok(joined.includes("index.tsx:1"), "报告应带行号");
  assert.equal(r.violations.filter((v) => v.includes("index.tsx:4")).length, 1, "同一行同一导入只报告一次");

  await write(path.join(root, "features/demo/ui/V1/index.tsx"), `import { DataTable } from "@ui-flow/ui";\nexport default DataTable;\n`);
  await write(path.join(root, "features/demo/ui/V1/style.css"), "");
  assert.equal((await scanImports(root, cfg)).ok, true);
});

test("降级登记：合法登记通过；未登记组件、陈旧记录、Agent 批准、缺前缀 均被拦截", async () => {
  let r = await checkTiers(root, cfg);
  assert.equal(r.ok, true, r.violations.join("\n"));
  assert.deepEqual(r.tiers, { 1: 5, 2: 3, 3: 1 });

  // 未登记的 Tier 3 组件
  await write(path.join(root, "packages/ui/src/custom/badge/Badge.tsx"), "export const Badge = () => null;\n");
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("未登记的 Tier 3 组件") && v.includes("badge/Badge.tsx")), r.violations.join("\n"));

  // _template 与 index 被跳过
  assert.ok(!r.violations.some((v) => v.includes("_template")));

  // 多平台：mobile 适配器（Tier 2）未登记也被拦截
  await write(path.join(root, "packages/ui-mobile/src/adapters/bottom-sheet/BottomSheet.tsx"), "export const BottomSheet = () => null;\n");
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("未登记的 Tier 2 组件") && v.includes("packages/ui-mobile/src/adapters/bottom-sheet/BottomSheet.tsx")), r.violations.join("\n"));
  await (await import("node:fs/promises")).rm(path.join(root, "packages/ui-mobile/src/adapters/bottom-sheet"), { recursive: true });

  // platform 与包路径不一致（platform=web 但路径在 ui-mobile）
  const tiersRaw = JSON.parse(await (await import("node:fs/promises")).readFile(path.join(root, "packages/ui/tiers.json"), "utf8"));
  tiersRaw.components.push({ id: "wrong-pkg", name: "WrongPkg", platform: "web", tier: 2, path: "packages/ui-mobile/src/adapters/index.ts", reason: "故意写错包路径用于测试", tonic_version_checked: "3.0.0", approved_by: "human:vince_ding", approved_at: "2025-01-01" });
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify(tiersRaw));
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("platform=web 与包路径不一致")), r.violations.join("\n"));
  // tier 与目录不一致
  tiersRaw.components.at(-1).platform = "android";
  tiersRaw.components.at(-1).path = "packages/ui-mobile/src/tonic/primitives.tsx";
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify(tiersRaw));
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("tier=2 但路径目录是 tonic/")), r.violations.join("\n"));
  // 撤销
  tiersRaw.components.pop();
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify(tiersRaw));

  // 陈旧记录
  const tiers = JSON.parse(await (await import("node:fs/promises")).readFile(path.join(root, "packages/ui/tiers.json"), "utf8"));
  tiers.components.push({ id: "ghost", name: "Ghost", tier: 2, path: "packages/ui/src/antd/ghost/Ghost.tsx", reason: "一个不存在的组件，用于测试陈旧记录是否被发现", tonic_version_checked: "3.0.0", approved_by: "human:vince_ding", approved_at: "2025-01-01" });
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify(tiers));
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("陈旧记录") && v.includes("ghost")));

  // Agent 批准
  tiers.components.at(-1).path = "packages/ui/src/antd/data-table/DataTable.tsx";
  tiers.components.at(-1).approved_by = "human:claude";
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify(tiers));
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("approved_by 不能是 Agent")));

  // Schema：Tier 2 缺 reason
  const bad = { schema_version: 1, components: [{ id: "x", name: "X", tier: 2, path: "packages/ui/src/antd/x/X.tsx" }] };
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify(bad));
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes('缺少必填字段 "reason"')), r.violations.join("\n"));

  // 适配器未设置 prefixCls
  const providerFile = path.join(root, "packages/ui/src/antd/provider.tsx");
  const original = await (await import("node:fs/promises")).readFile(providerFile, "utf8");
  await write(providerFile, original.replace(/prefixCls=\{ANTD_PREFIX_CLS\} iconPrefixCls=\{ANTD_ICON_PREFIX_CLS\} /, ""));
  await write(path.join(root, "packages/ui/tiers.json"), JSON.stringify({ schema_version: 1, components: [] }));
  r = await checkTiers(root, cfg);
  assert.ok(r.violations.some((v) => v.includes("prefixCls")));
});

test("目录边界：R1 夹带基础设施 / R2 未审批 api / R3 令牌 / 标签放行", async () => {
  // R1
  let r = await checkBoundaries(root, cfg, ["features/a/ui/V1/index.tsx", "packages/ui/src/index.ts"]);
  assert.ok(r.violations.some((v) => v.startsWith("[R1]")));
  r = await checkBoundaries(root, cfg, ["features/a/ui/V1/index.tsx", "design/tokens.css"]);
  assert.ok(r.violations.some((v) => v.startsWith("[R1]")) && r.violations.some((v) => v.startsWith("[R3]")));
  assert.equal((await checkBoundaries(root, cfg, ["features/a/ui/V1/index.tsx", "packages/ui/src/index.ts"], { allowUiInfra: true })).violations.some((v) => v.startsWith("[R1]")), false);
  assert.equal((await checkBoundaries(root, cfg, ["features/a/ui/V1/index.tsx", "design/tokens.css"], { labels: ["design-tokens", "ui-infra"] })).ok, true);
  // 纯基础设施 PR 不触发 R1
  assert.equal((await checkBoundaries(root, cfg, ["packages/ui/src/index.ts"])).ok, true);

  // R2：没有 gate
  r = await checkBoundaries(root, cfg, ["api/orders/index.ts"]);
  assert.ok(r.violations.some((v) => v.startsWith("[R2]") && v.includes("找不到 specs/orders/gate.json")));
  // 豁免目录
  assert.equal((await checkBoundaries(root, cfg, ["api/_shared/db.ts"])).ok, true);

  // R2：有 gate 但未审批
  await write(path.join(root, "specs/orders/gate.json"), JSON.stringify(createGate("orders")));
  r = await checkBoundaries(root, cfg, ["features/orders/api/client.ts"]);
  assert.ok(r.violations.some((v) => v.includes("ui_approved=false")));

  // R2：已审批 → 放行
  let g = createGate("orders", "2025-01-01T00:00:00Z");
  g = (await transition(g, "ready", { variants: [{ id: "V1", platform: "web", title: "Orders baseline", path: "features/orders/ui/web/V1", four_states: { empty: "specs/orders/previews/web/V1-empty.png", loading: "specs/orders/previews/web/V1-loading.png", error: "specs/orders/previews/web/V1-error.png", success: "specs/orders/previews/web/V1-success.png" }, checklist_ref: "specs/orders/checklist.md" }] })).gate;
  g = (await transition(g, "approve", { variant_id: "V1", by: "张三" }, { actorType: "human" })).gate;
  await write(path.join(root, "specs/orders/gate.json"), JSON.stringify(g));
  assert.equal((await checkBoundaries(root, cfg, ["features/orders/api/client.ts"])).ok, true);

  // R6：审批者是 Agent
  const forged = structuredClone(g);
  forged.approvals[0].by = "cursor-agent";
  await write(path.join(root, "specs/orders/gate.json"), JSON.stringify(forged));
  r = await checkBoundaries(root, cfg, ["features/orders/api/client.ts"]);
  assert.ok(r.violations.some((v) => v.includes("[R2/R6]") && v.includes("Agent")));
  assert.ok((await validateGateFully(forged, "orders", cfg)).some((e) => e.includes("Agent")));

  // 手改 gate：翻 ui_approved 但没有 history
  const hacked = structuredClone(createGate("orders"));
  hacked.ui_approved = true;
  await write(path.join(root, "specs/orders/gate.json"), JSON.stringify(hacked));
  r = await checkBoundaries(root, cfg, ["features/orders/api/client.ts"]);
  assert.equal(r.ok, false);
});
