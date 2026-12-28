// M11 ADR 测试：格式/编号/候选方案/替代链/索引一致性/受保护路径覆盖/CI 步骤。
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
const adrText = ({ n = 9, status = "accepted", title = "测试决定", deciders = "[vince6799]", date = "2025-01-04", extraFm = "", candidates = null, supersedes = "", supersededBy = "", omit = [] }) => `---
adr: "0${String(n).padStart(3, "0")}"
title: "${title}"
status: ${status}
date: ${date}
deciders: ${deciders}
${supersedes ? `supersedes: [${supersedes}]\n` : ""}${supersededBy ? `superseded_by: [${supersededBy}]\n` : ""}${extraFm}---

# ADR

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

test("本仓库 ADR：0001–0008 回填齐全，格式/索引/替代链全部通过", async () => {
  const cfg = await loadConfig(REPO);
  const r = await validateAdrDir(REPO, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));
  assert.equal(r.adrs.length, 8);
  assert.deepEqual(r.adrs.map((a) => a.adr), ["0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008"]);
  assert.ok(r.adrs.every((a) => a.status === "accepted" && a.retrospective === true && a.deciders.includes("vince6799")));
  assert.ok(ADR_REQUIRED_GLOBS.includes("scripts/lib/**") && ADR_REQUIRED_GLOBS.includes("skills/**") && ADR_REQUIRED_GLOBS.includes("specs/_schemas/**"));
});

test("ADR 校验：编号不连续/重复、frontmatter 编号不一致、必填字段缺失、status/date 非法被拦", async () => {
  const d = await tmpAdr();
  const cfg = { agentNames: ["claude", "codex"] };
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));

  // 编号不连续（加 0010 缺 0009）
  await writeFile(path.join(d, ADR_DIR, "0010-gap.md"), adrText({ n: 10 }));
  await syncAdrIndex(d);
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("编号不连续")), r.errors.join("\n"));
  await rm(path.join(d, ADR_DIR, "0010-gap.md"));

  // frontmatter.adr 与文件名不一致
  await writeFile(path.join(d, ADR_DIR, "0009-x.md"), adrText({ n: 8 }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("与文件名编号 0009 不一致")), r.errors.join("\n"));
  await rm(path.join(d, ADR_DIR, "0009-x.md"));

  // 必填字段缺失 / 非法
  for (const [label, text, frag] of [
    ["缺 deciders", adrText({ n: 9, deciders: "[]" }), "deciders 必填"],
    ["缺 title", adrText({ n: 9, title: "" }), "title 必填"],
    ["非法 status", adrText({ n: 9, status: "maybe" }), "status 必须是"],
    ["非法 date", adrText({ n: 9, date: "2025/01/04" }), "YYYY-MM-DD"],
  ]) {
    await writeFile(path.join(d, ADR_DIR, "0009-x.md"), text);
    r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
    assert.ok(r.errors.some((e) => e.includes(frag)), `${label}: ${r.errors.join("\n")}`);
    await rm(path.join(d, ADR_DIR, "0009-x.md"));
  }
  // 缺章节
  await writeFile(path.join(d, ADR_DIR, "0009-x.md"), adrText({ n: 9 }).replace("## 回滚\n\n删除文件即可。\n", ""));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("缺少章节「## 回滚」")), r.errors.join("\n"));
  await rm(path.join(d, ADR_DIR, "0009-x.md"));
});

test("ADR 候选方案：少于 2 个被拒；被拒方案缺「被拒原因」被拒；accepted 的 deciders 不能是 Agent", async () => {
  const cfg = { agentNames: ["claude", "codex", "pi"] };
  let v = validateAdr(adrText({ n: 9, candidates: "### 方案 A：唯一方案\n\n- 说明：只有一个\n- 优点：简单\n- 缺点：无\n" }), { file: "0009-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("候选方案至少 2 个")), v.errors.join("\n"));

  v = validateAdr(adrText({ n: 9, candidates: "### 方案 A：采用（已采纳）\n\n- 说明：A\n\n### 方案 B：放弃（被拒）\n\n- 说明：B\n- 优点：快\n- 缺点：重\n" }), { file: "0009-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("被拒原因")), v.errors.join("\n"));

  v = validateAdr(adrText({ n: 9, deciders: "[claude]" }), { file: "0009-x.md", agentNames: cfg.agentNames });
  assert.ok(v.errors.some((e) => e.includes("不得是 Agent")), v.errors.join("\n"));
  v = validateAdr(adrText({ n: 9, status: "proposed", deciders: "[claude]" }), { file: "0009-x.md", agentNames: cfg.agentNames });
  assert.equal(v.errors.some((e) => e.includes("不得是 Agent")), false, "proposed 可由 Agent 起草");
});

test("ADR 替代链：supersedes / superseded_by 双向一致；断链/缺回引/未标 superseded 均被拦", async () => {
  const d = await tmpAdr();
  const cfg = { agentNames: [] };
  const adrDir = path.join(d, ADR_DIR);

  // 合法替代：0009 supersedes 0008；0008 变 superseded + superseded_by 0009
  const old8 = await readFile(path.join(adrDir, "0008-toolkit-repo-boundary-and-adr-process.md"), "utf8");
  await writeFile(path.join(adrDir, "0008-toolkit-repo-boundary-and-adr-process.md"), old8.replace("status: accepted", "status: superseded").replace('related: [M5, v1.1, M11]', 'related: [M5, v1.1, M11]\nsuperseded_by: ["0009"]'));
  await writeFile(path.join(adrDir, "0009-new-decision.md"), adrText({ n: 9, supersedes: "0008" }));
  await syncAdrIndex(d);
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));

  // 缺回引
  await writeFile(path.join(adrDir, "0009-new-decision.md"), adrText({ n: 9 }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("未回引 supersedes")), r.errors.join("\n"));

  // 指向不存在
  await writeFile(path.join(adrDir, "0009-new-decision.md"), adrText({ n: 9, supersedes: "0042" }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("supersedes 指向不存在的 ADR 0042")), r.errors.join("\n"));

  // superseded 缺 superseded_by
  await writeFile(path.join(adrDir, "0009-new-decision.md"), adrText({ n: 9, status: "superseded" }));
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("必须填写 superseded_by")), r.errors.join("\n"));
});

test("ADR 索引一致性：未同步/链接不对被拦；--sync-index 同步后通过", async () => {
  const d = await tmpAdr();
  const cfg = { agentNames: [] };
  await writeFile(path.join(d, ADR_DIR, "0009-index-test.md"), adrText({ n: 9 }));
  let r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.ok(r.errors.some((e) => e.includes("索引与 ADR 文件不一致")), r.errors.join("\n"));
  const n = await syncAdrIndex(d);
  assert.equal(n, 9);
  r = await validateAdrDir(d, { adrDir: ADR_DIR, cfg });
  assert.equal(r.ok, true, r.errors.join("\n"));
  const readme = await readFile(path.join(d, ADR_DIR, "README.md"), "utf8");
  assert.ok(readme.includes(ADR_INDEX_START) && readme.includes(ADR_INDEX_END));
  assert.ok(readme.includes("| 0009 | 测试决定 | accepted | 2025-01-04 | — | [0009-index-test.md](0009-index-test.md) |"), readme);
  // 渲染函数确定性
  const adrs = await loadAdrs(path.join(d, ADR_DIR));
  assert.equal(renderAdrIndex(adrs), renderAdrIndex([...adrs].reverse()));
});

test("受保护路径覆盖：架构路径变更必须带 ADR 或 adr-not-needed；非受保护路径放行", async () => {
  const prot = ["scripts/lib/state-machine.mjs", "specs/_schemas/gate.schema.json", "skills/brief-griller/SKILL.md", ".github/workflows/ui-gatekeeper.yml", "design/tokens.json", "ui-flow.config.json", "packages/ui/src/index.ts"];
  for (const f of prot) {
    let r = checkAdrCoverage([f], {});
    assert.equal(r.ok, false, `${f} 应触发 ADR 要求`);
    assert.ok(r.violations[0].includes("缺少 ADR") && r.violations[0].includes("adr-not-needed"), r.violations[0]);
    // 同批带 ADR → 通过
    r = checkAdrCoverage([f, "docs/adr/0009-something.md"], {});
    assert.equal(r.ok, true, `${f} + ADR 应通过`);
    // adr-not-needed 放行
    r = checkAdrCoverage([f], { labels: ["adr-not-needed"] });
    assert.equal(r.ok, true);
    assert.equal(r.waived, true);
  }
  for (const f of ["README.md", "docs/getting-started.md", "tests/cli.test.mjs", "scripts/capture-previews.mjs"]) {
    assert.equal(checkAdrCoverage([f], {}).ok, true, `${f} 不应触发 ADR 要求`);
  }
});

test("ui-flow-check 的 adr 步骤：受保护路径变更无 ADR 失败；带 adr-not-needed 放行；无 docs/adr 的业务仓库跳过", async () => {
  const root = await makeFixture();
  dirs.push(root);
  const skip = "brief,gate,imports,tiers,platforms,tokens,init,scope,outputs,boundaries";
  // 业务仓库（无 docs/adr）跳过
  const changedFile = path.join(root, "changed.txt");
  await writeFile(changedFile, "scripts/lib/state-machine.mjs\n");
  let r = check(["--skip", skip, "--changed", changedFile], { root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("- adr") || r.stdout.includes("跳过"), r.stdout);

  // 启用 docs/adr 后：未带 ADR → 失败
  await cp(path.join(REPO, ADR_DIR), path.join(root, ADR_DIR), { recursive: true });
  r = check(["--skip", skip, "--changed", changedFile], { root });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("✗ adr"), r.stdout);
  assert.ok(r.stdout.includes("缺少 ADR"), r.stdout);

  // 带 adr-not-needed 标签 → 放行
  r = check(["--skip", skip, "--changed", changedFile, "--label", "adr-not-needed"], { root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("✓ adr"), r.stdout);
  assert.ok(r.stdout.includes("adr-not-needed 放行"), r.stdout);

  // 同批包含 ADR 文件 → 放行
  await writeFile(changedFile, "scripts/lib/state-machine.mjs\ndocs/adr/0009-new.md\n");
  r = check(["--skip", skip, "--changed", changedFile], { root });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("已被 ADR 覆盖"), r.stdout);
  await cleanup(root);
});
