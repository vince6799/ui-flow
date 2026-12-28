import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, lstat } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const skills = ["brief-griller", "design-director", "brief-to-variants", "ui-audit-guidelines", "ui-gatekeeper", "api-integrator"];

test("每个 SKILL.md 有 name/description/summary/order 与 <STOP> 块", async () => {
  for (const name of skills) {
    const text = await readFile(path.join(REPO, "skills", name, "SKILL.md"), "utf8");
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
    for (const key of ["name:", "description:", "summary:", "order:"]) assert.ok(fm.includes(key), `${name} 缺少 frontmatter ${key}`);
    assert.ok(fm.includes(`name: ${name}`));
    assert.ok(/Triggers \(EN\/zh\):/.test(fm), `${name} description 应含中英文触发词`);
    assert.ok(text.includes("<STOP>"), `${name} 缺少 <STOP> 停止块`);
    assert.ok(text.includes("</STOP>"));
    assert.ok(text.trim().endsWith(text.trim().split("\n").at(-1)) && /<STOP>[\s\S]*<\/STOP>/.test(text));
    const body = text.split("---").slice(2).join("---");
    assert.ok(body.length < 6000, `${name} SKILL.md 过长（${body.length} 字符），细节应拆到 references/`);
  }
});

test("工作流顺序与门禁语义在 Skill 文本中一致", async () => {
  const griller = await readFile(path.join(REPO, "skills/brief-griller/SKILL.md"), "utf8");
  assert.ok(griller.includes("grill_rounds ≤ 2") && griller.includes("(default)") && griller.includes("草稿先行"));

  const variants = await readFile(path.join(REPO, "skills/brief-to-variants/SKILL.md"), "utf8");
  for (const s of ["empty", "loading", "error", "success"]) assert.ok(variants.includes(s));
  assert.ok(variants.includes("只读") && variants.includes("gate.mjs ready") && variants.includes("@ui-flow/ui"));

  const gate = await readFile(path.join(REPO, "skills/ui-gatekeeper/SKILL.md"), "utf8");
  assert.ok(gate.includes("绝不") && gate.includes("gate.mjs approve") && gate.includes("UI_FLOW_HUMAN_CONFIRM"));

  const api = await readFile(path.join(REPO, "skills/api-integrator/SKILL.md"), "utf8");
  assert.ok(api.indexOf("assert-api-allowed") < api.indexOf("dom-lock.json"), "门禁强校验必须是第一步");
  assert.ok(api.includes("conflicts") && api.includes("data-testid"));

  for (const name of skills) {
    const text = await readFile(path.join(REPO, "skills", name, "SKILL.md"), "utf8");
    assert.ok(!/^\s*- \[ \] .*(approve|reject)/m.test(text.replace(/<STOP>[\s\S]*?<\/STOP>/g, "").replace(/```[\s\S]*?```/g, "")), `${name} 不得指示 Agent 执行审批`);
  }
});

test("跨 Agent 同步产物与真源一致（.claude/skills · .agents/skills · .cursor/rules · AGENTS.md）", async () => {
  const r = spawnSync(process.execPath, [path.join(REPO, "scripts/sync-agents.mjs"), "--check", "--root", REPO], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);

  for (const name of skills) {
    const src = await readFile(path.join(REPO, "skills", name, "SKILL.md"), "utf8");
    for (const shim of [".claude/skills", ".agents/skills"]) {
      const p = path.join(REPO, shim, name, "SKILL.md");
      assert.equal(await readFile(p, "utf8"), src, `${shim}/${name} 内容不一致`);
    }
    const mdc = await readFile(path.join(REPO, ".cursor/rules", `ui-flow-${name}.mdc`), "utf8");
    assert.ok(mdc.includes(src.split("---").slice(2).join("---").trim().slice(0, 200)), `.cursor/rules/ui-flow-${name}.mdc 正文与真源不一致`);
  }
  const agents = await readFile(path.join(REPO, "AGENTS.md"), "utf8");
  for (const name of skills) assert.ok(agents.includes(`\`${name}\``));
  assert.ok(agents.includes("ui_approved"));
});

test("references 只被对应的 SKILL.md 引用，且都存在", async () => {
  for (const name of skills) {
    const dir = path.join(REPO, "skills", name);
    const text = await readFile(path.join(dir, "SKILL.md"), "utf8");
    const refs = (await readdir(path.join(dir, "references"), { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile()).map((e) => e.name);
    for (const ref of refs) assert.ok(text.includes(`references/${ref}`), `${name}/references/${ref} 未被 SKILL.md 引用`);
    for (const m of text.matchAll(/references\/([\w.-]+\.md)/g)) assert.ok(refs.includes(m[1]), `${name} 引用了不存在的 ${m[1]}`);
  }
});

test("CI 工作流包含门禁必需步骤", async () => {
  const yml = await readFile(path.join(REPO, ".github/workflows/ui-gatekeeper.yml"), "utf8");
  for (const s of ["ui-flow-check.mjs", "--base", "sync-agents.mjs --check", "npm test", "pull_request"]) assert.ok(yml.includes(s), `workflow 缺少 ${s}`);
  const owners = await readFile(path.join(REPO, ".github/CODEOWNERS"), "utf8");
  assert.ok(owners.includes("/packages/ui/") && owners.includes("/design/tokens.css") && owners.includes("gate.json"));
});
