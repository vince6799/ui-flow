// M11 ADR 测试（编号 <feature>-<NNNN>）：格式/编号/候选方案/替代链/索引一致性/受保护路径覆盖/CI 步骤。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { cp, mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../scripts/lib/config.mjs";
import {
  ADR_DIR, ADR_INDEX_START, ADR_INDEX_END, ADR_REQUIRED_GLOBS,
  checkAdrCoverage, loadAdrs, renderAdrIndex, syncAdrIndex, validateAdrDir, validateAdr,
} from "../scripts/lib/adr.mjs";
import { makeFixture, cleanup, check, write } from "./helpers/fixture.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const dirs = [];
before(async () => {});
after(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });
async function tmpAdr() {
  const d = await mkdtemp(path.join(tmpdir(), "ui-flow-adr-"));
  dirs.push(d);
  await mkdir(path.join(d, ADR_DIR), { recursive: true });
  await cp(path.join(REPO, ADR_DIR), path.join(d, ADR_DIR), { recursive: true });
  return d;
}
const pad4 = (n) => String(n).padStart(4, "0");
const adrText = ({ feature = "test", n = 1, status = "accepted", title = "测试决定", deciders = "[vince6799]", date = "2025-01-04", candidates = null, supersedes = "", supersededBy = "" }) => `---
adr: "${feature}-${pad4(n)}"
title: "${title}"
status: ${status}
date: ${date}
deciders: ${deciders}
${supersedes ? `supersedes: [${supersedes}]\n` : ""}${supersededBy ? `superseded_by: [${supersededBy}]\n` : ""}---

# ADR-${feature}-${pad4(n)}

## 背景与问题

测试背景。

## 约束

- 零依赖

## 候选方案

${candidates ?? `### 方案 A：采用（已采纳）

- 说明：A
- 优点：简单
- 缺点：无

### 方案 B：放弃（被拒）

- 说明：B
- 优点：现成
- 缺点：重
- 被拒原因：依赖外部服务`}

## 决策

采用方案 A。

## 后果

### 正面

- 简单

### 负面 / 风险

- 需维护文档

## 迁移与兼容

无破坏性变更。

## 回滚

删除文件即可。
`;

test("本仓库 ADR：回填 8 篇（feature 前缀）+ adr-0001，格式/索引/替代链全部通过", async () => {
  const cfg = await loadConfig(REPO);
  const r = await validateAdrDir(REPO, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.equal(r.adrs.length, 15);
  const ids = r.adrs.map((a) => a.adr).sort();
  assert.deepEqual(ids, [
    "adr-0001", "adr-0002", "adr-0003", "adr-0004", "adr-0005", "contracts-0001", "gate-0001", "init-0001", "platform-0001",
    "platform-0002", "portal-0001", "portal-0002", "tier-0001", "tokens-0001", "toolkit-0001",
  ]);
  // 替代链：toolkit-0001 与 portal-0001 已被 adr-0005 取代
  for (const oldId of ["toolkit-0001", "portal-0001"]) {
    const a = r.adrs.find((x) => x.adr === oldId);
    assert.equal(a.status, "superseded", `${oldId} 应为 superseded`);
    assert.deepEqual(a.supersededBy, ["adr-0005"]);
  }
  // 每个编号都带 feature 前缀（<feature>-<NNNN>）
  assert.ok(r.adrs.every((a) => /^[a-z0-9][a-z0-9-]*-\d{4}$/.test(a.adr)));
  assert.equal(r.adrs.filter((a) => a.retrospective).length, 8);
  assert.ok(r.adrs.filter((a) => a.status === "accepted").every((a) => a.deciders.includes("vince6799")));
  // M15 进行中：允许 proposed ADR（deciders 必须为非空的非 Agent 占位，不能自评 Accepted）
  for (const a of r.adrs.filter((x) => x.status === "proposed")) {
    assert.ok(a.deciders.length > 0 && !a.deciders.some((d) => /claude|codex|agent/i.test(d)), `${a.adr} deciders 非法`);
  }
  assert.equal(r.adrs.filter((a) => a.status === "superseded").length, 2);
  assert.ok(ADR_REQUIRED_GLOBS.includes("scripts/lib/**") && ADR_REQUIRED_GLOBS.includes("skills/**") && ADR_REQUIRED_GLOBS.includes("specs/_schemas/**"));
});

test("ADR 编号：同一 feature 内连续且不可重复；跨 feature 允许相同序号；frontmatter 与文件名不一致被拦", async () => {
  const d = await tmpAdr();
  const adrDir = path.join(d, ADR_DIR);
  const cfg = { agentNames: ["claude", "codex"] };
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));

  // 同 feature 同序号第二篇 → 重复
  await writeFile(path.join(adrDir, "test-0001-a.md"), adrText({ feature: "test", n: 1 }));
  await writeFile(path.join(adrDir, "test-0001-b.md"), adrText({ feature: "test", n: 1 }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("ADR 编号重复：test-0001")), r.errors.join("\n"));
  await rm(path.join(adrDir, "test-0001-b.md"));

  // 同 feature 跳号（0001 后直接 0003）
  await writeFile(path.join(adrDir, "test-0003-gap.md"), adrText({ feature: "test", n: 3 }));
  await syncAdrIndex(d);
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("编号不连续（feature=test）")), r.errors.join("\n"));
  await rm(path.join(adrDir, "test-0003-gap.md"));

  // 跨 feature 相同序号允许（test-0001 与 another-0001 并存）
  await writeFile(path.join(adrDir, "another-0001-x.md"), adrText({ feature: "another", n: 1 }));
  await syncAdrIndex(d);
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.errors.some((e) => e.includes("编号重复") || e.includes("编号不连续")), false, r.errors.join("\n"));
  await rm(path.join(adrDir, "another-0001-x.md"));

  // frontmatter.adr 与文件名不一致
  await writeFile(path.join(adrDir, "test-0002-mismatch.md"), adrText({ feature: "test", n: 7 }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("frontmatter.adr=test-0007 与文件名编号 test-0002 不一致")), r.errors.join("\n"));
  await rm(path.join(adrDir, "test-0002-mismatch.md"));

  // 编号不带 feature 前缀 → validateAdr 拒绝
  const v = validateAdr(adrText({ feature: "test", n: 1 }).replace('adr: "test-0001"', 'adr: "0001"'), { file: "test-0001-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("<feature>-<NNNN>")), v.errors.join("\n"));
  // 编号含非法字符
  const v2 = validateAdr(adrText({ feature: "test", n: 1 }).replace('adr: "test-0001"', 'adr: "Test_0001"'), { file: "x.md", agentNames: [] });
  assert.ok(v2.errors.some((e) => e.includes("<feature>-<NNNN>")), v2.errors.join("\n"));
});

test("ADR 校验：必填字段缺失、status/date 非法、缺章节被拦", async () => {
  const d = await tmpAdr();
  const adrDir = path.join(d, ADR_DIR);
  const cfg = { agentNames: ["claude", "codex"] };
  for (const [label, text, frag] of [
    ["缺 deciders", adrText({ deciders: "[]" }), "deciders 必填"],
    ["缺 title", adrText({ title: "" }), "title 必填"],
    ["非法 status", adrText({ status: "maybe" }), "status 必须是"],
    ["非法 date", adrText({ date: "2025/01/04" }), "YYYY-MM-DD"],
  ]) {
    await writeFile(path.join(adrDir, "test-0001-x.md"), text);
    let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
    assert.ok(r.errors.some((e) => e.includes(frag)), `${label}: ${r.errors.join("\n")}`);
    await rm(path.join(adrDir, "test-0001-x.md"));
  }
  await writeFile(path.join(adrDir, "test-0001-x.md"), adrText({}).replace("## 回滚\n\n删除文件即可。\n", ""));
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("缺少章节「## 回滚」")), r.errors.join("\n"));
  await rm(path.join(adrDir, "test-0001-x.md"));
});

test("ADR 候选方案：少于 2 个被拒；被拒方案缺「被拒原因」被拒；accepted 的 deciders 不能是 Agent", async () => {
  const cfg = { agentNames: ["claude", "codex", "pi"] };
  let v = validateAdr(adrText({ candidates: "### 方案 A：唯一方案\n\n- 说明：只有一个\n- 优点：简单\n- 缺点：无\n" }), { file: "test-0001-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("候选方案至少 2 个")), v.errors.join("\n"));

  v = validateAdr(adrText({ candidates: "### 方案 A：采用（已采纳）\n\n- 说明：A\n\n### 方案 B：放弃（被拒）\n\n- 说明：B\n- 优点：快\n- 缺点：重\n" }), { file: "test-0001-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("被拒原因")), v.errors.join("\n"));

  v = validateAdr(adrText({ deciders: "[claude]" }), { file: "test-0001-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("不得是 Agent")), v.errors.join("\n"));
  v = validateAdr(adrText({ status: "proposed", deciders: "[claude]" }), { file: "test-0001-x.md", agentNames: cfg.agentNames });
  assert.equal(v.errors.some((e) => e.includes("不得是 Agent")), false, "proposed 可由 Agent 起草");
});

test("ADR 替代链（完整编号）：supersedes / superseded_by 双向一致；断链/缺回引/未标 superseded 均被拦", async () => {
  const d = await tmpAdr();
  const cfg = { agentNames: [] };
  const adrDir = path.join(d, ADR_DIR);

  // 合法：chain-0002 supersedes chain-0001；chain-0001 superseded + superseded_by chain-0002
  await writeFile(path.join(adrDir, "chain-0001-old.md"), adrText({ feature: "chain", n: 1, status: "superseded", supersededBy: "chain-0002" }));
  await writeFile(path.join(adrDir, "chain-0002-new.md"), adrText({ feature: "chain", n: 2, supersedes: "chain-0001" }));
  await syncAdrIndex(d);
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));

  // 缺回引
  await writeFile(path.join(adrDir, "chain-0002-new.md"), adrText({ feature: "chain", n: 2 }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("未回引 supersedes")), r.errors.join("\n"));

  // 指向不存在
  await writeFile(path.join(adrDir, "chain-0002-new.md"), adrText({ feature: "chain", n: 2, supersedes: "missing-0042" }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("supersedes 指向不存在的 ADR missing-0042")), r.errors.join("\n"));

  // superseded 缺 superseded_by
  await writeFile(path.join(adrDir, "chain-0002-new.md"), adrText({ feature: "chain", n: 2, status: "superseded" }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("必须填写 superseded_by")), r.errors.join("\n"));
});

test("ADR 索引一致性：未同步被拦；--sync-index 同步后通过；渲染确定", async () => {
  const d = await tmpAdr();
  const cfg = { agentNames: [] };
  await writeFile(path.join(d, ADR_DIR, "gate-0002-index-test.md"), adrText({ feature: "gate", n: 2 }));
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("索引与 ADR 文件不一致")), r.errors.join("\n"));
  const n = await syncAdrIndex(d);
  assert.equal(n, 16);
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));
  const readme = await readFile(path.join(d, ADR_DIR, "README.md"), "utf8");
  assert.ok(readme.includes(ADR_INDEX_START) && readme.includes(ADR_INDEX_END));
  assert.ok(readme.includes("| gate-0002 | 测试决定 | accepted | 2025-01-04 | — | [gate-0002-index-test.md](gate-0002-index-test.md) |"), readme);
  const adrs = await loadAdrs(path.join(d, ADR_DIR));
  assert.equal(renderAdrIndex(adrs), renderAdrIndex([...adrs].reverse()));
});

test("受保护路径覆盖：架构路径变更必须带 `<feature>-NNNN-*.md` ADR 或 adr-not-needed；非受保护路径放行", async () => {
  const prot = ["scripts/lib/state-machine.mjs", "specs/_schemas/gate.schema.json", "skills/brief-griller/SKILL.md", ".github/workflows/ui-gatekeeper.yml", "design/tokens.json", "ui-flow.config.json", "packages/ui/src/index.ts"];
  for (const f of prot) {
    let r = checkAdrCoverage([f], {});
    assert.equal(r.ok, false, `${f} 应触发 ADR 要求`);
    assert.ok(r.violations[0].includes("缺少 ADR") && r.violations[0].includes("adr-not-needed"), r.violations[0]);
    r = checkAdrCoverage([f, "docs/adr/gate-0002-something.md"], {});
    assert.equal(r.ok, true, `${f} + ADR 应通过`);
    r = checkAdrCoverage([f], { labels: ["adr-not-needed"] });
    assert.equal(r.ok, true);
    assert.equal(r.waived, true);
  }
  // 旧式纯数字文件名不再被认作 ADR 覆盖
  let oldStyle = checkAdrCoverage(["scripts/lib/state-machine.mjs", "docs/adr/0009-something.md"], {});
  assert.equal(oldStyle.ok, false, "无 feature 前缀的 ADR 文件名不应算覆盖");
  for (const f of ["README.md", "docs/getting-started.md", "tests/cli.test.mjs", "scripts/capture-previews.mjs"]) {
    assert.equal(checkAdrCoverage([f], {}).ok, true, `${f} 不应触发 ADR 要求`);
  }
});

test("ui-flow-check 的 adr 步骤：受保护路径变更无 ADR 失败；带 adr-not-needed 放行；无 docs/adr 的业务仓库跳过", async () => {
  const root = await makeFixture();
  dirs.push(root);
  const skip = "brief,gate,imports,tiers,platforms,tokens,init,scope,outputs,boundaries";
  const changedFile = path.join(root, "changed.txt");
  await writeFile(changedFile, "scripts/lib/state-machine.mjs\n");
  let r = check(["--skip", skip, "--changed", changedFile], { root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("- adr") || r.stdout.includes("跳过"), r.stdout);

  await cp(path.join(REPO, ADR_DIR), path.join(root, ADR_DIR), { recursive: true });
  r = check(["--skip", skip, "--changed", changedFile], { root });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("✗ adr"), r.stdout);
  assert.ok(r.stdout.includes("缺少 ADR"), r.stdout);

  r = check(["--skip", skip, "--changed", changedFile, "--label", "adr-not-needed"], { root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("✓ adr"), r.stdout);
  assert.ok(r.stdout.includes("adr-not-needed 放行"), r.stdout);

  await writeFile(changedFile, "scripts/lib/state-machine.mjs\ndocs/adr/gate-0002-new.md\n");
  r = check(["--skip", skip, "--changed", changedFile], { root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("已被 ADR 覆盖"), r.stdout);
  await cleanup(root);
});
