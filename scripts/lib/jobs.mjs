// 受控 Job 执行器（M12.1）：门户“执行操作”的后端。
// - action allowlist（skill 仅允许 skills/ 枚举出的 skill；确定性动作 ready/previews-check/capture-run/adr-sync-index/integrate）
// - 每 feature 串行队列、超时、取消
// - Agent adapter：ui-flow.config.json#agentRunner（argv 模板，{prompt} 占位）或自动探测 claude/codex/pi
// - 子进程 env 白名单（不继承会话 token 等凭据）
// - 会话/日志持久化到 specs/<feature>/runs/<node>/<jobId>.json，写入与返回前脱敏

import path from "node:path";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { PLATFORMS } from "./platforms.mjs";
import { isDir, isFile } from "./paths.mjs";
import { listSkills } from "./agents.mjs";

export const NODES = Object.freeze([
  { id: "brief", name: "Brief", skill: "brief-griller" },
  { id: "design", name: "调子", skill: "design-director" },
  { id: "variants", name: "变体", skill: "brief-to-variants" },
  { id: "audit", name: "审计", skill: "ui-audit-guidelines" },
  { id: "approval", name: "审批", skill: "ui-gatekeeper" },
  { id: "api", name: "API", skill: "api-integrator" },
]);

export const NODE_OF_SKILL = Object.freeze({
  "brief-griller": "brief",
  "design-director": "design",
  "brief-to-variants": "variants",
  "ui-audit-guidelines": "audit",
  "ui-gatekeeper": "approval",
  "api-integrator": "api",
});

export const PLAIN_ACTIONS = Object.freeze({
  ready: { node: "variants", argv: (root, feature) => [process.execPath, path.join(root, "scripts/gate.mjs"), "ready", "--feature", feature, "--variants", `specs/${feature}/variants.json`] },
  "previews-check": { node: "variants", argv: (root, feature, o) => [process.execPath, path.join(root, "scripts/capture-previews.mjs"), "--feature", feature, ...(o.platform ? ["--platform", o.platform] : []), "--check"] },
  "capture-run": { node: "variants", argv: (root, feature, o) => [process.execPath, path.join(root, "scripts/capture-previews.mjs"), "--feature", feature, ...(o.platform ? ["--platform", o.platform] : []), "--run", "--allow-missing"] },
  "adr-sync-index": { node: "approval", argv: (root) => [process.execPath, path.join(root, "scripts/check-adr.mjs"), "--sync-index"] },
  integrate: { node: "api", argv: (root, feature) => [process.execPath, path.join(root, "scripts/gate.mjs"), "integrate", "--feature", feature, "--integration", `specs/${feature}/api-integration.json`] },
});

const ENV_WHITELIST = ["PATH", "HOME", "LANG", "LC_ALL", "TERM", "TMPDIR", "USER", "SHELL", "COMSPEC", "SystemRoot"];

export function childEnv(source = process.env) {
  const out = {};
  for (const k of ENV_WHITELIST) if (source[k] !== undefined) out[k] = source[k];
  return out;
}

/** 日志脱敏：替换显式 secrets 与常见凭据模式 */
export function sanitizeText(text, secrets = []) {
  let s = String(text ?? "");
  for (const sec of secrets ?? []) {
    if (sec && typeof sec === "string" && sec.length >= 6) s = s.split(sec).join("***");
  }
  return s.replace(/((?:X-Ui-Flow-Token|Authorization|token|secret|api[_-]?key|password)\s*[:=]\s*)([^\s"',;]+)/gi, "$1***");
}

export function nodeOfGame(action, skill) {
  return action === "skill" ? NODE_OF_SKILL[skill] ?? "brief" : PLAIN_ACTIONS[action]?.node ?? "brief";
}

export class JobError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "JobError";
    this.code = code;
    this.status = status;
  }
}

export async function allowedSkillNames(root) {
  return (await listSkills(root)).map((s) => s.name);
}

function findAgentCli() {
  for (const [bin, args] of [["claude", ["-p", "{prompt}"]], ["codex", ["exec", "{prompt}"]], ["pi", ["-p", "{prompt}"]]]) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 4000 });
    if (!r.error && r.status !== null) return [bin, ...args];
  }
  return null;
}

function buildAgentArgv(root, cfg, skill, prompt, feature, override = null) {
  const conf = override ?? cfg?.agentRunner;
  let template = Array.isArray(conf) ? conf : Array.isArray(conf?.command) ? conf.command : null;
  if (!template) {
    template = findAgentCli();
    if (!template) throw new JobError("AGENT_NOT_AVAILABLE", "未检测到可用的 Agent CLI（claude / codex / pi）；安装其一或配置 ui-flow.config.json#agentRunner", 503);
  }
  return template.map((part) =>
    String(part).replaceAll("{prompt}", prompt).replaceAll("{feature}", feature).replaceAll("{skill}", skill).replaceAll("{root}", root),
  );
}

async function skillPrompt(root, skill, input) {
  const file = path.join(root, "skills", skill, "SKILL.md");
  const md = await readFile(file, "utf8").catch(() => {
    throw new JobError("SKILL_NOT_FOUND", `skills/${skill}/SKILL.md 不存在`, 404);
  });
  return [
    `你是 ui-flow 的 ${skill}。目标仓库：${root}。请严格遵循下面的 Skill 契约，并在本仓库内完成工作。`,
    `【硬约束】不得执行人工动作（approve / reject / reintegrate / ADR accept）；不得读取/复用会话 token；完成后停止并汇报产物。`,
    "",
    "【Skill 指令】",
    md.trim(),
    "",
    "【用户输入】",
    String(input ?? "").trim(),
  ].join("\n");
}

/**
 * 创建 Job runner（每个 server 实例一个；测试可直接使用）。
 * @param {{root:string, cfg:object, secrets?:string[], timeoutMs?:number, agentRunner?:string[]}} opts
 */
export function createJobRunner({ root, cfg, secrets = [], timeoutMs = null, agentRunner = null } = {}) {
  const jobs = new Map();
  const waiters = new Map();
  const listeners = new Map();
  const children = new Map();
  const queues = new Map();
  const jobTimeout = timeoutMs ?? Number(cfg?.jobTimeoutMs ?? 300000);

  const emit = (job) => {
    const snap = publicJob(job, secrets);
    for (const fn of listeners.get(job.id) ?? []) {
      try {
        fn(snap);
      } catch {}
    }
  };
  const settle = (job) => {
    emit(job);
    const ws = waiters.get(job.id);
    if (ws) {
      waiters.delete(job.id);
      for (const w of ws) w(publicJob(job, secrets));
    }
    listeners.delete(job.id);
  };

  async function persist(job) {
    const dir = path.join(root, "specs", job.feature, "runs", job.node);
    await mkdir(dir, { recursive: true });
    const snap = publicJob(job, secrets);
    await writeFile(path.join(dir, `${job.id}.json`), JSON.stringify(snap, null, 2) + "\n");
  }

  function enqueue(feature, task) {
    const prev = queues.get(feature) ?? Promise.resolve();
    const run = prev.then(task, task);
    queues.set(feature, run.then(() => {}, () => {}));
    return run;
  }

  async function runJob(job) {
    if (job._cancelled) {
      job.status = "cancelled";
      job.endedAt = new Date().toISOString();
      await persist(job);
      settle(job);
      return;
    }
    job.status = "running";
    job.startedAt = new Date().toISOString();
    emit(job);
    await persist(job).catch(() => {});

    let argv;
    try {
      if (job.action === "skill") {
        const prompt = await skillPrompt(root, job.skill, job.input);
        job.prompt = prompt;
        job.messages = [{ role: "user", content: prompt }];
        argv = buildAgentArgv(root, cfg, job.skill, prompt, job.feature, agentRunner);
      } else {
        argv = PLAIN_ACTIONS[job.action].argv(root, job.feature, { platform: job.platform });
      }
    } catch (e) {
      job.status = "failed";
      job.error = e.message;
      job.exitCode = null;
      job.endedAt = new Date().toISOString();
      await persist(job);
      settle(job);
      return;
    }
    job.command = argv.map((a) => (a.length > 200 ? a.slice(0, 200) + "…" : a)).join(" ");

    // 取消可能发生在 await persist / 构造 argv 期间（子进程尚未创建）
    if (job._cancelled) {
      job.status = "cancelled";
      job.error = "cancelled";
      job.endedAt = new Date().toISOString();
      job.finished = true;
      await persist(job).catch(() => {});
      settle(job);
      return;
    }

    await new Promise((resolve) => {
      let finished = false;
      const done = async (code, signal, spawnErr) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        children.delete(job.id);
        job.exitCode = code;
        if (spawnErr) job.error = spawnErr.message;
        else if (job._timedOut) job.error = `timeout after ${jobTimeout}ms`;
        else if (job._cancelled) job.error = "cancelled";
        if (job._cancelled) job.status = "cancelled";
        else job.status = code === 0 && !spawnErr && !job._timedOut ? "succeeded" : "failed";
        job.finished = true;
        job.endedAt = new Date().toISOString();
        if (job.action === "skill") job.messages = [...(job.messages ?? []), { role: "assistant", content: job.stdout }];
        await persist(job).catch(() => {});
        settle(job);
        resolve();
      };
      let child;
      try {
        child = spawn(argv[0], argv.slice(1), { cwd: root, env: childEnv(process.env), stdio: ["ignore", "pipe", "pipe"] });
      } catch (e) {
        done(null, null, e);
        return;
      }
      children.set(job.id, child);
      const timer = setTimeout(() => {
        job._timedOut = true;
        try {
          child.kill("SIGKILL");
        } catch {}
      }, jobTimeout);
      child.stdout.on("data", (d) => {
        job.stdout = sanitizeText((job.stdout ?? "") + d.toString("utf8"), secrets).slice(0, 200000);
        emit(job);
      });
      child.stderr.on("data", (d) => {
        job.stderr = sanitizeText((job.stderr ?? "") + d.toString("utf8"), secrets).slice(0, 100000);
        emit(job);
      });
      child.on("error", (e) => done(null, null, e));
      child.on("close", (code, signal) => done(code, signal, null));
    });
  }

  return {
    async submit(feature, options = {}) {
      const action = String(options.action ?? "").trim();
      let skill = null;
      let node;
      let input = "";
      let platform = options.platform ?? null;
      if (action === "skill") {
        skill = String(options.skill ?? "").trim();
        const allowed = await allowedSkillNames(root);
        if (!allowed.includes(skill)) throw new JobError("SKILL_NOT_ALLOWED", `不在 allowlist 的 skill：${skill || "(空)"}（允许：${allowed.join(", ")}）`, 400);
        node = NODE_OF_SKILL[skill];
        input = String(options.input ?? "").slice(0, 20000);
      } else if (Object.prototype.hasOwnProperty.call(PLAIN_ACTIONS, action)) {
        node = PLAIN_ACTIONS[action].node;
        if (platform && !PLATFORMS.includes(platform)) throw new JobError("INVALID_PLATFORM", `未知平台：${platform}`, 400);
      } else {
        throw new JobError("INVALID_ACTION", `不允许的 action：${action || "(空)"}（允许：skill、${Object.keys(PLAIN_ACTIONS).join("、")}）`, 400);
      }
      const id = `job-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
      const job = {
        id,
        jobId: id,
        feature,
        node,
        action,
        skill,
        platform,
        input,
        status: "queued",
        actor: "agent",
        source: "web",
        createdAt: new Date().toISOString(),
        startedAt: null,
        endedAt: null,
        exitCode: null,
        stdout: "",
        stderr: "",
        messages: [],
        prompt: null,
        command: null,
        error: null,
      };
      jobs.set(id, job);
      emit(job);
      enqueue(feature, () => runJob(job)).catch(() => {});
      return publicJob(job, secrets);
    },
    get(id) {
      const job = jobs.get(id);
      return job ? publicJob(job, secrets) : null;
    },
    list({ feature = null } = {}) {
      return [...jobs.values()].filter((j) => !feature || j.feature === feature).map((j) => publicJob(j, secrets)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    },
    cancel(id) {
      const job = jobs.get(id);
      if (!job) return null;
      if (job.finished) return publicJob(job, secrets);
      job._cancelled = true;
      const ch = children.get(id);
      if (ch) {
        try {
          ch.kill("SIGKILL");
        } catch {}
      } else if (job.status === "queued") {
        job.status = "cancelled";
        job.endedAt = new Date().toISOString();
        settle(job);
      }
      return publicJob(job, secrets);
    },
    subscribe(id, fn) {
      if (!listeners.has(id)) listeners.set(id, new Set());
      listeners.get(id).add(fn);
      return () => listeners.get(id)?.delete(fn);
    },
    wait(id) {
      const job = jobs.get(id);
      if (job?.finished) return Promise.resolve(publicJob(job, secrets));
      return new Promise((resolve) => {
        if (!waiters.has(id)) waiters.set(id, []);
        waiters.get(id).push(resolve);
      });
    },
  };
}

function sanitizeDeep(v, secrets) {
  if (typeof v === "string") return sanitizeText(v, secrets);
  if (Array.isArray(v)) return v.map((x) => sanitizeDeep(x, secrets));
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = sanitizeDeep(val, secrets);
    return out;
  }
  return v;
}

export function publicJob(job, secrets = []) {
  return sanitizeDeep({ ...job }, secrets);
}

/** 读取某 feature 的全部会话历史（持久化 job json），按节点过滤、时间倒序。 */
export async function loadConversations(root, feature, { node = null } = {}) {
  const base = path.join(root, "specs", feature, "runs");
  if (!isDir(base)) return [];
  const nodeDirs = (await readdir(base, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name).filter((n) => !node || n === node);
  const out = [];
  for (const n of nodeDirs) {
    const dir = path.join(base, n);
    for (const f of await readdir(dir).catch(() => [])) {
      if (!/^job-.*\.json$/.test(f)) continue;
      try {
        const j = JSON.parse(await readFile(path.join(dir, f), "utf8"));
        out.push({ ...j, node: j.node ?? n });
      } catch {}
    }
  }
  return out.sort((a, b) => String(b.createdAt ?? b.startedAt ?? "").localeCompare(String(a.createdAt ?? a.startedAt ?? "")));
}

export function runsRoot(root, feature) {
  return path.join(root, "specs", feature, "runs");
}

// 供 server 校验：feature 存在且 allowed action
export function isPlainAction(action) {
  return Object.prototype.hasOwnProperty.call(PLAIN_ACTIONS, action);
}
// 仅测试/调试用
export function _isFile(p) {
  return isFile(p);
}
