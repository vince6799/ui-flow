import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const INIT = path.join(REPO, "scripts/init.mjs");
const SKILLS = ["brief-griller", "design-director", "brief-to-variants", "ui-audit-guidelines", "ui-gatekeeper", "api-integrator"];
const dirs = [];

async function newTarget({ git = true } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "ui-flow-target-"));
  dirs.push(dir);
  await writeFile(path.join(dir, "README.md"), "# app\n");
  if (git) {
    const r = spawnSync("git", ["init", "-q", "-b", "main"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  return dir;
}

function init(args, env = {}) {
  return spawnSync(process.execPath, [INIT, ...args], { encoding: "utf8", env: { ...process.env, UI_FLOW_ROOT: "", ...env } });
}

after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

test("一键 init：安装工具包文件、生成四类 Agent 入口、校验通过", async () => {
  const t = await newTarget();
  const r = init(["--target", t, "--yes"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("✓ 安装 ui-flow"));

  // 安装集
  for (const f of [
    "ui-flow.config.json",
    "design/tokens.css",
    ".github/CODEOWNERS",
    ".github/workflows/ui-gatekeeper.yml",
    ".claude-plugin/plugin.json",
    "CLAUDE.md",
    "packages/ui/tiers.json",
    "packages/ui/src/tonic/provider.tsx",
    "scripts/gate.mjs",
    "scripts/init.mjs",
    "specs/README.md",
    "specs/_schemas/gate.schema.json",
    "specs/_templates/brief.md",
    "docs/ui-flow/getting-started.md",
    "docs/ui-flow/troubleshooting.md",
    "tests/helpers/fixture.mjs",
    ...SKILLS.map((s) => `skills/${s}/SKILL.md`),
  ]) {
    assert.ok(existsSync(path.join(t, f)), `缺少 ${f}`);
  }
  assert.ok(!existsSync(path.join(t, "README.md.bak")), "不得覆盖目标 README");

  // 入口：软链接指向 skills/
  for (const s of SKILLS) {
    for (const d of [".claude/skills", ".agents/skills"]) {
      const p = path.join(t, d, s);
      assert.ok(lstatSync(p).isSymbolicLink(), `${d}/${s} 应为软链接`);
      assert.equal(readlinkSync(p), `../../skills/${s}`);
      assert.equal(realpathSync(path.join(p, "SKILL.md")), realpathSync(path.join(t, "skills", s, "SKILL.md")));
    }
    assert.ok(existsSync(path.join(t, ".cursor/rules", `ui-flow-${s}.mdc`)));
  }
  const agents = readFileSync(path.join(t, "AGENTS.md"), "utf8");
  for (const s of SKILLS) assert.ok(agents.includes(`\`${s}\``));
  assert.equal(readFileSync(path.join(t, "CLAUDE.md"), "utf8").startsWith("@AGENTS.md"), true);

  // 一致性与分叉检测
  assert.equal(spawnSync(process.execPath, [path.join(t, "scripts/sync-agents.mjs"), "--check"], { encoding: "utf8" }).status, 0);
  assert.equal(init(["--target", t, "--status"]).status, 0);
  assert.equal(init(["--target", t, "--status"]).stdout.includes("Claude Code"), true);

  // 目标内的测试可运行（tests/ 已随工具包安装）；排除 init.test 自身以免无限嵌套
  const test = spawnSync(process.execPath, ["--test", ...readdirSync(path.join(t, "tests")).filter((f) => f.endsWith(".test.mjs") && f !== "init.test.mjs").map((f) => path.join("tests", f))], { cwd: t, encoding: "utf8" });
  assert.equal(test.status, 0, test.stdout.slice(-800) + test.stderr.slice(-800));
});

test("幂等：重复 init 无变化；目标拥有的文件默认保留，--force 才覆盖", async () => {
  const t = await newTarget();
  assert.equal(init(["--target", t, "--yes"]).status, 0);
  const before = readFileSync(path.join(t, "skills/brief-griller/SKILL.md"), "utf8");
  const r2 = init(["--target", t, "--yes"]);
  assert.equal(r2.status, 0, r2.stdout);
  assert.ok(r2.stdout.includes("保留"), r2.stdout);
  assert.equal(readFileSync(path.join(t, "skills/brief-griller/SKILL.md"), "utf8"), before);

  // 用户改了配置 → 保留
  await writeFile(path.join(t, "ui-flow.config.json"), JSON.stringify({ uiPackageName: "@acme/ui" }));
  await writeFile(path.join(t, "design/tokens.css"), "/* acme */\n");
  init(["--target", t, "--yes"]);
  assert.equal(JSON.parse(readFileSync(path.join(t, "ui-flow.config.json"), "utf8")).uiPackageName, "@acme/ui");
  assert.equal(readFileSync(path.join(t, "design/tokens.css"), "utf8"), "/* acme */\n");

  // --force 覆盖
  init(["--target", t, "--yes", "--force"]);
  assert.equal(JSON.parse(readFileSync(path.join(t, "ui-flow.config.json"), "utf8")).uiPackageName, "@ui-flow/ui");

  // 目标已有 packages/ui（含自己的文件）→ 默认保留，不丢用户文件
  const t2 = await newTarget();
  await mkdir(path.join(t2, "packages/ui/src"), { recursive: true });
  await writeFile(path.join(t2, "packages/ui/src/legacy.ts"), "export {};\n");
  init(["--target", t2, "--yes"]);
  assert.ok(existsSync(path.join(t2, "packages/ui/src/legacy.ts")));
});

test("--agents 选择入口；--copy 用副本代替软链接且仍通过校验", async () => {
  const t = await newTarget();
  const r = init(["--target", t, "--yes", "--agents", "pi", "--copy"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(path.join(t, ".agents/skills/brief-griller/SKILL.md")));
  assert.ok(!existsSync(path.join(t, ".claude/skills")));
  assert.ok(!existsSync(path.join(t, ".cursor/rules")));
  assert.ok(lstatSync(path.join(t, ".agents/skills/brief-griller")).isDirectory(), "副本模式应是目录");
  assert.ok(existsSync(path.join(t, "AGENTS.md")), "AGENTS.md 始终生成");
  assert.equal(init(["--target", t, "--status"]).status, 0, "副本模式入口校验应通过（内容与源一致）");

  const bad = init(["--target", t, "--agents", "vim"]);
  assert.equal(bad.status, 2);
});

test("分叉检测：skills/ 之外出现 SKILL.md 副本 → status 非零；sync 子命令只同步入口", async () => {
  const t = await newTarget();
  init(["--target", t, "--yes"]);
  await mkdir(path.join(t, "features/legacy"), { recursive: true });
  await writeFile(path.join(t, "features/legacy/SKILL.md"), readFileSync(path.join(t, "skills/brief-griller/SKILL.md"), "utf8"));
  const st = init(["--target", t, "--status"]);
  assert.equal(st.status, 1);
  assert.ok(st.stdout.includes("分叉") || st.stdout.includes("不在 skills/ 下"), st.stdout);

  await rm(path.join(t, "features/legacy/SKILL.md"));
  // 删掉一个入口后用 sync 子命令恢复（不重新安装）
  await rm(path.join(t, ".claude/skills/ui-gatekeeper"));
  const sync = init(["sync", "--target", t, "--yes"]);
  assert.equal(sync.status, 0, sync.stdout);
  assert.ok(sync.stdout.includes("跳过安装"));
  assert.ok(lstatSync(path.join(t, ".claude/skills/ui-gatekeeper")).isSymbolicLink());
});

test("--target 指向 git 子目录时提升到仓库根；非 git 目录仅告警", async () => {
  const t = await newTarget();
  await mkdir(path.join(t, "packages/app"), { recursive: true });
  const r = init(["--target", path.join(t, "packages/app"), "--yes"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("提升到仓库根"));
  assert.ok(existsSync(path.join(t, "ui-flow.config.json")));

  const t2 = await newTarget({ git: false });
  const r2 = init(["--target", t2, "--yes"]);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(r2.stderr.includes("不是 git 仓库") || r2.stdout.includes("不是 git 仓库"));
});
