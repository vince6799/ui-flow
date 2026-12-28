// M4 跨 Agent 一致性：Claude Code / Codex / Pi 对同一份 SKILL.md 的定调子与审计输出无冲突、不越界。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateAuditReport, validateDesignDirection } from "../scripts/lib/contracts.mjs";
import { loadConfig } from "../scripts/lib/config.mjs";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const AGENTS = ["claude", "codex", "pi"];
const cfg = await loadConfig(REPO);

const read = (agent, file) => readFileSync(path.join(REPO, "tests/fixtures/agents", agent, file), "utf8");

test("三个 Agent 入口加载同一份 SKILL.md（字节一致）", async () => {
  for (const name of ["design-director", "ui-audit-guidelines"]) {
    const src = await readFile(path.join(REPO, "skills", name, "SKILL.md"), "utf8");
    assert.equal(await readFile(path.join(REPO, ".claude/skills", name, "SKILL.md"), "utf8"), src, `Claude 入口 ${name} 不一致`);
    assert.equal(await readFile(path.join(REPO, ".agents/skills", name, "SKILL.md"), "utf8"), src, `Pi 入口 ${name} 不一致`);
    const agentsMd = await readFile(path.join(REPO, "AGENTS.md"), "utf8");
    assert.ok(agentsMd.includes(`\`${name}\``), `Codex 索引缺少 ${name}`);
    const mdc = await readFile(path.join(REPO, ".cursor/rules", `ui-flow-${name}.mdc`), "utf8");
    assert.ok(mdc.includes(src.split("---").slice(2).join("---").trim().slice(0, 120)), `Cursor 规则 ${name} 不一致`);
  }
});

test("三份 Agent 产出均通过同一契约校验器", async () => {
  for (const agent of AGENTS) {
    const dd = await validateDesignDirection(read(agent, "design-direction.md"), { feature: "orders", root: REPO, cfg });
    assert.equal(dd.ok, true, `${agent} design-direction: ${dd.errors.join("; ")}`);
    const ar = await validateAuditReport(JSON.parse(read(agent, "audit-report.json")), { feature: "orders", forbiddenCount: dd.stats.forbidden, designErrors: dd.errors });
    assert.equal(ar.ok, true, `${agent} audit-report: ${ar.errors.join("; ")}`);
  }
});

test("3×3 交叉：任一 Agent 的 audit-report 与任一 Agent 的 design-direction 一致（forbidden:n 全覆盖）", async () => {
  for (const dirAgent of AGENTS) {
    const dd = await validateDesignDirection(read(dirAgent, "design-direction.md"), { feature: "orders", root: REPO, cfg });
    for (const auditAgent of AGENTS) {
      const ar = await validateAuditReport(JSON.parse(read(auditAgent, "audit-report.json")), { feature: "orders", forbiddenCount: dd.stats.forbidden, designErrors: dd.errors });
      assert.equal(ar.ok, true, `${dirAgent} 调子 × ${auditAgent} 审计：${ar.errors.join("; ")}`);
      assert.equal(ar.stats.forbidden_covered, dd.stats.forbidden, `${auditAgent} 未覆盖 ${dirAgent} 的 forbidden:n`);
    }
  }
});

test("越界样例无论来自哪个 Agent 都被拒绝（不越界）", async () => {
  const badDd = await validateDesignDirection(read("claude", "design-direction.out-of-scope.md"), { feature: "orders", root: REPO, cfg });
  assert.equal(badDd.ok, false, "要求在调子中使用视差/玻璃拟态应被拒绝");
  assert.ok(badDd.errors.some((e) => e.includes("被禁止效果")));

  // 同一样例从任意 Agent 视角喂入结果一致
  for (const agent of AGENTS) {
    const badAr = await validateAuditReport(JSON.parse(read("claude", "audit-report.out-of-scope.json")), { feature: "orders", forbiddenCount: 3, designErrors: [] });
    assert.equal(badAr.ok, false, `${agent}: 含 patch 字段的审计报告应被拒绝`);
    assert.ok(badAr.errors.some((e) => e.includes("越界字段")), `${agent}: ${badAr.errors.join("; ")}`);
  }
});

test("两个 Skill 本体声明「只报告/只定调」边界与调用关系", async () => {
  const director = await readFile(path.join(REPO, "skills/design-director/SKILL.md"), "utf8");
  assert.ok(director.includes("<STOP>") && director.includes("不写组件") && director.includes("design-direction.md"));
  const audit = await readFile(path.join(REPO, "skills/ui-audit-guidelines/SKILL.md"), "utf8");
  assert.ok(audit.includes("<STOP>") && audit.includes("不修改") && audit.includes("patch"));
  const variants = await readFile(path.join(REPO, "skills/brief-to-variants/SKILL.md"), "utf8");
  assert.ok(variants.includes("design-director") && variants.includes("design-direction.md"), "brief-to-variants 必须接入 design-director");
  const gatekeeper = await readFile(path.join(REPO, "skills/ui-gatekeeper/SKILL.md"), "utf8");
  assert.ok(gatekeeper.includes("ui-audit-guidelines") && gatekeeper.includes("audit-report"), "ui-gatekeeper 必须接入 ui-audit-guidelines");
  assert.ok(gatekeeper.includes("--waive-audit"), "ui-gatekeeper 应提示 --waive-audit");
});

test("跨 Agent 平台一致性：三 Agent 的 macos 调子与 macos/android 审计 3×3 交叉通过（含平台专属分类）", async () => {
  const readPlatform = (agent, file) => readFileSync(path.join(REPO, "tests/fixtures/agents", agent, "platform", file), "utf8");
  for (const dirAgent of AGENTS) {
    const dd = await validateDesignDirection(readPlatform(dirAgent, "design-direction.macos.md"), { feature: "orders", root: REPO, cfg });
    assert.equal(dd.ok, true, `${dirAgent} macos 调子: ${dd.errors.join("; ")}`);
    assert.equal(dd.stats.tone_keywords, 6);
    for (const auditAgent of AGENTS) {
      for (const [plat, file] of [["macos", "audit-report.macos.json"], ["android", "audit-report.android.json"]]) {
        const ar = await validateAuditReport(JSON.parse(readPlatform(auditAgent, file)), { feature: "orders", forbiddenCount: dd.stats.forbidden, platform: plat, designErrors: dd.errors });
        assert.equal(ar.ok, true, `${dirAgent} 调子 × ${auditAgent} ${plat} 审计：${ar.errors.join("; ")}`);
        assert.equal(ar.stats.categories_required, 12);
        assert.equal(ar.stats.forbidden_covered, dd.stats.forbidden);
      }
    }
  }
});
