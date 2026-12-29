// M15.3 E2E：后端 full-dev 全链路（mock LLM）+ React 前端静态托管 + Chrome CDP UI 冒烟（若本机有 Chrome）。
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm, access } from "node:fs/promises";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const TOKEN = "e2e-platform-token-001";
const HUMAN = { by: "张三", confirm: "human-reviewed" };
const TEST_CMD = "python3 -B -m pytest -q -p no:cacheprovider test_calc.py";

const DIM_LABEL = { goal: "目标", users: "用户", scope: "范围", acceptance: "验收", constraints: "约束", edge_cases: "边界", non_functional: "非功能" };

function adr(domain) {
  return { title: `${domain} 决策`, background: "背景", constraints: ["安全"], candidates: [{ name: "A", summary: "方案", adopted: true, reason: "" }, { name: "B", summary: "备选", adopted: false, reason: "不选" }], decision: "采用 A", consequences: "可追溯", migration: "无", rollback: "回滚" };
}

const PLAN = `# Coding Plan：E2E

\`\`\`yaml
tasks:
  - id: calc
    title: 实现加法工具
    prompt: 实现 calc.add(a, b)
    depends_on: []
    files:
      - calc.py
      - test_calc.py
    acceptance:
      - add(2,3)==5
    test_command: ${TEST_CMD}
    allowed_commands:
      - python3 -B -m pytest
\`\`\`
`;

const SPEC = "# Spec：E2E calc\n\n## PRD\n\ncalc.py add test_calc.py\n\n## HLD\n\nFastAPI + React\n\n## LLD\n\ncalc.py 提供 add(a,b)\n\n## 验收与风险\n\nadd(2,3)==5\n";

function tc(name, args) {
  return { id: "call_1", type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function startMockLLM() {
  const state = { codePlan: ["blocker", "clean"] };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (obj) => {
        const b = JSON.stringify(obj);
        res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(b) });
        res.end(b);
      };
      if (req.method === "GET" && req.url.replace(/\/$/, "").endsWith("/models")) {
        return send({ object: "list", data: [{ id: "mock-model" }] });
      }
      if (req.method !== "POST") {
        res.writeHead(404);
        return res.end();
      }
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
      const msgs = body.messages || [];
      const last = msgs[msgs.length - 1] || {};
      const text = msgs.map((m) => m.content || "").join("\n");
      let message;
      if (text.includes("[S1_RESEARCH]")) message = { role: "assistant", content: "# 调研报告\n\n- 事实：E2E\n" };
      else if (text.includes("[S2_GRILL_QUESTIONS]")) {
        const m = /尚未确认维度：\[(.*?)\]/s.exec(text);
        const missing = m ? m[1].split(",").map((x) => x.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean) : Object.keys(DIM_LABEL);
        const questions = missing.slice(0, 5).map((d) => ({ dimension: d, question: `${DIM_LABEL[d] || d}？`, options: ["默认方案", "备选方案"], default: "默认方案" }));
        message = { role: "assistant", content: JSON.stringify({ questions }) };
      } else if (text.includes("[S3_ADR_DRAFT_JSON]")) {
        message = { role: "assistant", content: JSON.stringify({ "fe-ui": adr("fe-ui"), "be-ui": adr("be-ui"), api: adr("api") }) };
      } else if (text.includes("[S4_SPEC_JSON]")) message = { role: "assistant", content: SPEC };
      else if (text.includes("[S5_SPEC_REVIEW_JSON]")) message = { role: "assistant", content: JSON.stringify({ findings: [] }) };
      else if (text.includes("[S8_CODING_PLAN_JSON]")) message = { role: "assistant", content: PLAN };
      else if (text.includes("[S6_CLASSIFY_JSON]")) message = { role: "assistant", content: JSON.stringify({ classification: /架构|ADR/.test((/人工意见：([^\n]+)/.exec(text) || ["", ""])[1]) ? "adr-impacting" : "spec-only", reason: "E2E 建议" }) };
      else if (text.includes("[TDD_RED]")) {
        message = last.role === "user" ? { role: "assistant", content: "", tool_calls: [tc("write_file", { path: "test_calc.py", content: "from calc import add\n\n\ndef test_add():\n    assert add(2, 3) == 5\n" })] } : { role: "assistant", content: "已写失败测试" };
      } else if (text.includes("[TDD_GREEN]")) {
        message = last.role === "user" ? { role: "assistant", content: "", tool_calls: [tc("write_file", { path: "calc.py", content: "def add(a, b):\n    return a + b\n" })] } : { role: "assistant", content: "已实现" };
      } else if (text.includes("[S9_CODE_REVIEW_JSON]")) {
        const plan = state.codePlan.shift() || "clean";
        const findings = plan === "clean" ? [] : [{ id: "CF1", severity: "blocker", file: "calc.py", finding: "缺少类型校验", suggestion: "校验参数类型" }];
        message = { role: "assistant", content: JSON.stringify({ findings }) };
      } else if (text.includes("[S9_CODE_FIX]")) {
        message = last.role === "user" ? { role: "assistant", content: "", tool_calls: [tc("write_file", { path: "calc.py", content: "def add(a, b):\n    if not isinstance(a, (int, float)) or not isinstance(b, (int, float)):\n        raise TypeError('numbers only')\n    return a + b\n" })] } : { role: "assistant", content: "已修复" };
      } else message = { role: "assistant", content: "ok" };
      send({ id: "chatcmpl-e2e", object: "chat.completion", model: "mock-model", choices: [{ index: 0, message, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, state })));
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

async function waitHealth(base, deadline = 20000) {
  const end = Date.now() + deadline;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("backend health timeout");
}

function makeClient(base) {
  let csrf = "";
  const request = async (method, pathname, body) => {
    const headers = { "X-Platform-Token": TOKEN };
    if (method !== "GET") {
      headers["Content-Type"] = "application/json";
      headers["X-CSRF-Token"] = csrf;
    }
    const res = await fetch(base + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(`${method} ${pathname} → ${res.status} ${data.code || ""} ${data.error || ""}`);
    return data;
  };
  return {
    init: async () => { const s = await request("GET", "/api/session"); csrf = s.csrf; return s; },
    get: (p) => request("GET", p),
    post: (p, b = {}) => request("POST", p, b),
  };
}

function findChrome() {
  const candidates = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);
  for (const c of candidates) {
    const r = spawnSync(c, ["--version"], { encoding: "utf8", timeout: 5000 });
    if (r.status === 0) return c;
  }
  return null;
}

async function cdpSmoke(base, token) {
  const chrome = findChrome();
  if (!chrome) return { skipped: true, reason: "未找到 Chrome/Chromium" };
  const chromePort = await freePort();
  const profile = await mkdtemp(path.join(os.tmpdir(), "cap-e2e-chrome-"));
  const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${chromePort}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--no-sandbox", "about:blank"], { stdio: "ignore" });
  try {
    let targets = [];
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${chromePort}/json/list`);
        if (r.ok) { targets = await r.json(); if (targets.some((t) => t.type === "page")) break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    const page = targets.find((t) => t.type === "page");
    assert.ok(page && page.webSocketDebuggerUrl, "Chrome CDP page target 未就绪");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", reject, { once: true }); });
    let seq = 0;
    const pending = new Map();
    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      } catch {}
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
      pending.set(id, (msg) => { clearTimeout(timer); if (msg.error) reject(new Error(`${method}: ${msg.error.message}`)); else resolve(msg.result); });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`JS evaluate error: ${r.exceptionDetails.text}`);
      return r.result?.value;
    };
    const waitFor = async (expr, timeout = 10000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (await evaluate(expr)) return true;
        await new Promise((r) => setTimeout(r, 150));
      }
      return false;
    };
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Page.navigate", { url: base });
    assert.ok(await waitFor(`document.readyState === "complete" && !!document.getElementById("token")`), "登录页未渲染");
    // 人工输入 token 并提交登录
    await evaluate(`(() => { const el = document.getElementById("token"); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; setter.call(el, ${JSON.stringify(token)}); el.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("form button[type=submit]").click(); return true; })()`);
    assert.ok(await waitFor(`document.body.innerText.includes("Projects") && document.body.innerText.includes("需求工作台")`), "登录后主界面未渲染");
    // 进入需求工作台：流程图 + 节点侧边栏
    await evaluate(`document.querySelector('[data-testid="nav-workbench"]').click()`);
    assert.ok(await waitFor(`!!document.querySelector('[data-testid="flow-diagram"]') && !!document.querySelector('[data-testid="node-sidebar"]')`), "需求工作台流程图/侧边栏未渲染");
    assert.ok(await waitFor(`document.querySelectorAll('[data-testid^="flow-node-"]').length >= 10`), "流程图节点不足");
    await evaluate(`document.querySelector('[data-testid="flow-node-grill"]').click()`);
    assert.ok(await waitFor(`document.querySelector('[data-testid="node-sidebar"]').innerText.includes("操作历史") && document.querySelector('[data-testid="node-sidebar"]').innerText.includes("AI 对话") && document.querySelector('[data-testid="node-sidebar"]').innerText.includes("产物契约")`), "节点侧边栏三块内容缺失");
    // ui-flow pack 审阅台
    await evaluate(`document.querySelector('[data-testid="nav-pack"]').click()`);
    assert.ok(await waitFor(`document.body.innerText.includes("ui-flow Pack 审阅台") && document.body.innerText.includes("能力保留清单")`), "pack 审阅台页面未渲染");
    // Settings
    await evaluate(`document.querySelector('[data-testid="nav-settings"]').click()`);
    assert.ok(await waitFor(`document.body.innerText.includes("LLM Profile") && document.body.innerText.includes("并行上限")`), "Settings 页面未渲染");
    // 运行日志 SSE 页面
    await evaluate(`document.querySelector('[data-testid="nav-logs"]').click()`);
    assert.ok(await waitFor(`document.body.innerText.includes("运行日志")`), "运行日志页面未渲染");
    ws.close();
    return { skipped: false, checks: ["login", "flow-diagram", "node-sidebar", "pack-console", "settings", "logs-sse"] };
  } finally {
    proc.kill("SIGKILL");
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

test("E2E：full-dev 全链路（含人工意见回 ADR/失效传播、TDD Build、Code Review↔修复、报告、人工验收）+ 前端/SSE + Chrome CDP UI 冒烟", async () => {
  const work = await mkdtemp(path.join(os.tmpdir(), "cap-e2e-"));
  const dataDir = path.join(work, "data");
  const projDir = path.join(work, "proj");
  const llm = await startMockLLM();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, PYTHONPATH: path.join(REPO, "backend"), CODE_AGENT_DATA_DIR: dataDir };
  const srv = spawn("python3", ["-m", "app.cli", "serve", "--host", "127.0.0.1", "--port", String(port), "--token", TOKEN, "--data-dir", dataDir], { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  srv.stdout.on("data", (d) => { log += d; });
  srv.stderr.on("data", (d) => { log += d; });
  try {
    await waitHealth(base);
    const api = makeClient(base);
    await api.init();
    // Settings LLM profile + 项目（local_dir 必填）
    await api.post("/api/settings/llm-profiles", { name: "e2e", base_url: `http://127.0.0.1:${llm.port}/v1`, model: "mock-model", api_key: "sk-e2e", is_default: true });
    const proj = (await api.post("/api/projects", { name: "e2e-app", local_dir: projDir })).project;
    assert.ok(proj.id && proj.git_branch);
    // 需求 + 自动调研
    const rid = (await api.post(`/api/projects/${proj.id}/requirements`, { title: "E2E calc 工具", content: "支持 add", auto_research: true })).requirement.id;
    assert.equal((await api.get(`/api/requirements/${rid}`)).requirement.stage, "grill");
    // Grill ≤5 轮
    for (let i = 0; i < 5; i++) {
      const q = await api.post(`/api/requirements/${rid}/grill/questions`);
      const answers = q.questions.map((x) => ({ dimension: x.dimension, question: x.question, answer: x.default }));
      const a = await api.post(`/api/requirements/${rid}/grill/answers`, { round: q.round, answers });
      if (a.complete) break;
    }
    assert.equal((await api.post(`/api/requirements/${rid}/grill/finish`, { skip: false })).stage, "adr");
    // ADR 分域 + 人工 ADR Approve
    const adrs = (await api.post(`/api/requirements/${rid}/adr/draft`)).adrs;
    assert.equal(adrs.length, 3);
    // Agent 名被拒
    let bad = await api.post(`/api/requirements/${rid}/adrs/${adrs[0].adr_id}/accept`, { by: "claude", confirm: "human-reviewed" }).catch((e) => e);
    assert.ok(String(bad.message).includes("AGENT_NAME_REJECTED"));
    for (const a of adrs) await api.post(`/api/requirements/${rid}/adrs/${a.adr_id}/accept`, HUMAN);
    assert.equal((await api.get(`/api/requirements/${rid}`)).requirement.stage, "adr_approved");
    // 下一步决定 → Spec → 自动 Review clean → 人工意见回 ADR（失效传播）
    await api.post(`/api/requirements/${rid}/spec/next-decision`, { decision: "React + FastAPI", ...HUMAN });
    await api.post(`/api/requirements/${rid}/spec/generate`);
    assert.equal((await api.post(`/api/requirements/${rid}/spec/auto-review`)).stage, "human_spec_review");
    const hr = await api.post(`/api/requirements/${rid}/spec/human-review`, { comment: "架构需要调整，请更新 ADR 设计" });
    assert.equal(hr.suggestion.classification, "adr-impacting");
    const cf = await api.post(`/api/requirements/${rid}/spec/human-review/confirm`, { round: hr.round, classification: "adr-impacting", ...HUMAN });
    assert.equal(cf.stage, "adr"); assert.equal(cf.stale, true);
    assert.equal((await api.get(`/api/requirements/${rid}`)).requirement.spec_approved_at, null);
    // 人工重新 Accept ADR → 重新生成 Spec v2 → 自动 Review → 人工 Spec Approve
    for (const a of (await api.get(`/api/requirements/${rid}/adrs`)).adrs) await api.post(`/api/requirements/${rid}/adrs/${a.adr_id}/accept`, HUMAN);
    const spec2 = await api.post(`/api/requirements/${rid}/spec/generate`);
    assert.equal(spec2.spec_version, 2);
    assert.equal((await api.post(`/api/requirements/${rid}/spec/auto-review`)).stage, "human_spec_review");
    const ap = await api.post(`/api/requirements/${rid}/spec/approve`, HUMAN);
    assert.equal(ap.stage, "spec_approved");
    // Coding Plan + TDD Build（red→green 机读证据）
    const plan = await api.post(`/api/requirements/${rid}/build/plan`);
    assert.equal(plan.path, `docs/coding-plan/${rid}.md`);
    const build = await api.post(`/api/requirements/${rid}/build/start`);
    assert.equal(build.stage, "code_review");
    const task = build.tasks[0];
    assert.equal(task.status, "succeeded");
    assert.equal(task.runs[0].red_tests.ok, false);
    assert.equal(task.runs[0].green_tests.ok, true);
    assert.ok(task.runs[0].red_tests.commit && task.runs[0].green_tests.commit);
    // Code Review blocker → fix（重跑测试保持 green）→ clean
    const cr1 = await api.post(`/api/requirements/${rid}/code-review`);
    assert.equal(cr1.stage, "code_fix_required");
    assert.equal((await api.post(`/api/requirements/${rid}/code-review/fix`)).stage, "code_review");
    const cr2 = await api.post(`/api/requirements/${rid}/code-review`);
    assert.equal(cr2.stage, "report_ready");
    // 开发报告 + 人工验收
    const rep = await api.post(`/api/requirements/${rid}/report`);
    assert.equal(rep.stage, "report_generated");
    assert.equal(rep.unresolved.length, 0);
    const arts = await api.get(`/api/requirements/${rid}/artifacts`);
    const reportArt = arts.artifacts.find((a) => a.kind === "report");
    assert.ok(reportArt.exists && reportArt.content.includes("## Unresolved Issues"));
    assert.ok(reportArt.content.includes("## ADR") && reportArt.content.includes(task.runs[0].green_tests.commit));
    const acc = await api.post(`/api/requirements/${rid}/accept`, { ...HUMAN, note: "E2E 验收" });
    assert.equal(acc.stage, "accepted");
    // 事件/SSE/根路由（React SPA）
    const evs = (await api.get(`/api/projects/${proj.id}/events?requirement_id=${rid}&limit=500`)).events;
    const types = new Set(evs.map((e) => e.type));
    for (const t of ["requirement.created", "adr.proposed", "spec.generated", "spec.auto_review", "spec.classified", "adrs.reopened", "downstream.stale", "tdd.red", "tdd.green", "code.fix_task", "report.generated", "requirements.accepted"]) assert.ok(types.has(t), `缺少事件 ${t}`);
    const sse = await fetch(`${base}/api/projects/${proj.id}/events/stream?since=0&follow=0`, { headers: { "X-Platform-Token": TOKEN } });
    assert.equal(sse.status, 200);
    assert.match(sse.headers.get("content-type") || "", /^text\/event-stream/);
    const sseText = await sse.text();
    assert.ok(sseText.includes("requirements.accepted"));
    const root = await fetch(base + "/");
    assert.equal(root.status, 200);
    assert.match(root.headers.get("content-type") || "", /text\/html/);
    assert.ok((await root.text()).includes('<div id="root">'));
    // Chrome CDP UI 冒烟（需要已构建 frontend/dist；无 Chrome 时跳过）
    const ui = await cdpSmoke(base, TOKEN).catch((e) => {
      if (/未找到 Chrome/.test(e.message)) return { skipped: true, reason: e.message };
      throw e;
    });
    console.log(`[E2E] UI CDP: ${ui.skipped ? "skipped (" + ui.reason + ")" : "ok " + ui.checks.join(",")}`);
  } catch (e) {
    if (log) console.error("--- backend log ---\n" + log.slice(-3000));
    throw e;
  } finally {
    srv.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    llm.server.close();
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
});
