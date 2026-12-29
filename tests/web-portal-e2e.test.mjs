// Web 门户浏览器端 E2E（零依赖）：启动真实 ui-flow serve + headless Chrome（CDP over Node 内置 WebSocket）
// 走通：token 登录 → feature 列表 → 详情（四态截图/本地预览链接/checklist 逐项） → 人工勾选确认 → approve 写入 gate.json
// 若本机无 Chrome/Chromium 或 Node 无 WebSocket，自动 skip（CI ubuntu 自带 chrome 时会真实执行）。
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "../scripts/server.mjs";
import { makeFixture, write, gate, writeVariants, writeDesignDirection, writeAuditReport, goodBrief, cleanup } from "./helpers/fixture.mjs";

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  for (const bin of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const r = spawnSync("which", [bin], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

const chromePath = findChrome();
const hasWs = typeof WebSocket !== "undefined";
const TOKEN = "e2e-session-token-xyz";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.message}`));
        else resolve(msg.result);
      }
    });
  }
  async open() {
    if (this.ws.readyState === 1) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (e) => reject(new Error("CDP WebSocket error")), { once: true });
    });
  }
  send(method, params = {}, sessionId = undefined) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 15000);
    });
  }
  async evalIn(sessionId, expression) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(`页面脚本异常：${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result?.value;
  }
  async waitFor(sessionId, expression, timeout = 10000) {
    const deadline = Date.now() + timeout;
    for (;;) {
      const v = await this.evalIn(sessionId, expression);
      if (v) return v;
      if (Date.now() > deadline) throw new Error(`等待超时：${expression}`);
      await sleep(120);
    }
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function launchChrome() {
  const profile = await mkdtemp(path.join(tmpdir(), "ui-flow-chrome-"));
  const proc = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const portFile = path.join(profile, "DevToolsActivePort");
  const deadline = Date.now() + 15000;
  while (!existsSync(portFile)) {
    if (Date.now() > deadline) throw new Error("Chrome DevToolsActivePort 未生成");
    await sleep(120);
  }
  await sleep(120);
  const lines = readFileSync(portFile, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  const port = lines[0];
  const wsPath = lines[1] ?? "/devtools/browser";
  return { proc, profile, wsUrl: `ws://127.0.0.1:${port}${wsPath}` };
}

test("Web 门户浏览器 E2E：token 登录 → 浏览详情（截图/本地预览/checklist）→ 勾选确认 → approve", { skip: !chromePath || !hasWs, timeout: 90000 }, async () => {
  const root = await makeFixture();
  let portal = null;
  let chromeProc = null;
  let chromeProfile = null;
  let cdp = null;
  try {
    // 准备 ready 状态的 feature
    await write(path.join(root, "specs/e2e-demo/brief.md"), goodBrief("e2e-demo"));
    assert.equal(gate(["init", "--feature", "e2e-demo"], { root }).status, 0);
    await writeDesignDirection(root, "e2e-demo");
    await writeAuditReport(root, "e2e-demo", "V1");
    await writeVariants(root, "e2e-demo", { id: "V1", platform: "web" });
    assert.equal(gate(["ready", "--feature", "e2e-demo", "--variants", "specs/e2e-demo/variants.json"], { root }).status, 0);

    // 启动门户
    portal = createServer({ root, token: TOKEN });
    await new Promise((resolve, reject) => {
      portal.once("error", reject);
      portal.listen(0, "127.0.0.1", resolve);
    });
    const base = `http://127.0.0.1:${portal.address().port}`;

    // 启动 headless Chrome + CDP
    const ch = await launchChrome();
    chromeProc = ch.proc;
    chromeProfile = ch.profile;
    cdp = new Cdp(ch.wsUrl);
    await cdp.open();
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Page.navigate", { url: `${base}/` }, sessionId);
    await cdp.waitFor(sessionId, `document.readyState === "complete" && !!document.querySelector("#token-gate")`);

    // 错误 token → 提示；正确 token → 登录进入列表
    await cdp.evalIn(sessionId, `(() => { document.querySelector("#token-input").value = "wrong-token"; document.querySelector("#token-submit").click(); return true; })()`);
    await cdp.waitFor(sessionId, `!document.querySelector("#token-error").hidden && document.querySelector("#token-error").textContent.includes("token")`);
    await cdp.evalIn(sessionId, `(() => { document.querySelector("#token-input").value = ${JSON.stringify(TOKEN)}; document.querySelector("#token-submit").click(); return true; })()`);
    await cdp.waitFor(sessionId, `!document.querySelector("#app").hidden && document.querySelector("#feature-list").textContent.includes("e2e-demo")`);
    // 可见性断言：hidden 属性必须真正生效（作者样式 display 不得覆盖，防止遮罩不消失的回归）
    const vis = await cdp.evalIn(sessionId, `JSON.stringify({
      gateDisplay: getComputedStyle(document.querySelector("#token-gate")).display,
      gateVisible: document.querySelector("#token-gate").offsetParent !== null,
      appDisplay: getComputedStyle(document.querySelector("#app")).display,
      appVisible: document.querySelector("#app").offsetParent !== null
    })`);
    const visObj = JSON.parse(vis);
    assert.equal(visObj.gateDisplay, "none", "登录后 token 遮罩必须 display:none");
    assert.equal(visObj.gateVisible, false, "登录后 token 遮罩不可见");
    assert.notEqual(visObj.appDisplay, "none", "登录后主界面必须可见");
    assert.equal(visObj.appVisible, true, "登录后主界面必须可见");

    // 选择 feature → 详情渲染
    await cdp.evalIn(sessionId, `(() => { document.querySelector(".feature-item").click(); return true; })()`);
    await cdp.waitFor(sessionId, `!!document.querySelector(".variant-card") && document.querySelectorAll(".checklist-item").length > 0 && !!document.querySelector(".preview-link a")`);

    const detail = await cdp.evalIn(
      sessionId,
      `(() => ({
        vtitle: document.querySelector(".variant-card .vtitle")?.textContent || "",
        previewHref: document.querySelector(".preview-link a")?.getAttribute("href") || "",
        checklistItems: document.querySelectorAll(".checklist-item").length,
        shots: document.querySelectorAll(".shot img").length,
        hasAudit: [...document.querySelectorAll(".card h2")].some((h) => h.textContent.includes("审计")),
        hasState: document.querySelector(".kv strong")?.textContent || "",
      }))()`,
    );
    assert.ok(detail.vtitle.includes("V1"), JSON.stringify(detail));
    assert.ok(detail.previewHref.includes("127.0.0.1:5173") && detail.previewHref.includes("state=success"), detail.previewHref);
    assert.ok(detail.checklistItems >= 1, JSON.stringify(detail));
    assert.ok(detail.shots >= 1, JSON.stringify(detail));
    assert.equal(detail.hasAudit, true);
    assert.equal(detail.hasState, "ui_ready");

    // 未勾选人工确认就点 Approve → 页面拦截提示（不写 gate）
    await cdp.evalIn(sessionId, `(() => { document.querySelector("#by-input").value = "张三"; document.querySelector(".btn.primary").click(); return true; })()`);
    await cdp.waitFor(sessionId, `[...document.querySelectorAll(".actions-grid .error")].some((e) => !e.hidden && e.textContent.includes("请先勾选"))`);
    assert.equal(JSON.parse(await readFile(path.join(root, "specs/e2e-demo/gate.json"), "utf8")).state, "ui_ready", "未确认不得写入 gate");

    // 勾选人工确认后 Approve → gate 落盘 ui_approved（source=web）
    await cdp.evalIn(sessionId, `(() => { document.querySelector("#approve-confirm").checked = true; document.querySelector(".btn.primary").click(); return true; })()`);
    const gateFile = path.join(root, "specs/e2e-demo/gate.json");
    const deadline = Date.now() + 10000;
    let g = null;
    while (Date.now() < deadline) {
      g = JSON.parse(await readFile(gateFile, "utf8"));
      if (g.state === "ui_approved") break;
      await sleep(150);
    }
    assert.equal(g.state, "ui_approved", "浏览器批准应写入 gate.json");
    assert.equal(g.ui_approved, true);
    assert.equal(g.approved_variant, "V1");
    assert.equal(g.approvals[0].by, "张三");
    assert.equal(g.approvals[0].role, "human");
    assert.equal(g.approvals[0].source, "web");
    assert.equal(g.approvals[0].platform, "web");

    // 页面刷新显示已审批状态 + 下一步指引 + 审批记录
    await cdp.waitFor(sessionId, `document.body.textContent.includes("ui_approved")`);
    const afterApprove = await cdp.evalIn(
      sessionId,
      `(() => ({
        body: document.body.textContent,
        hasNextHint: document.body.textContent.includes("API 阶段已解锁") && document.body.textContent.includes("api-integrator"),
        approvalRows: [...document.querySelectorAll("table")].some((t) => t.textContent.includes("审批记录")) || document.body.textContent.includes("审批记录"),
      }))()`,
    );
    assert.equal(afterApprove.hasNextHint, true, "approve 后应显示下一步（api-integrator / API 阶段已解锁）");
    assert.equal(afterApprove.approvalRows, true, "approve 后应展示审批记录");
  } finally {
    try {
      cdp?.close();
    } catch {}
    if (chromeProc) {
      try {
        chromeProc.kill("SIGKILL");
      } catch {}
    }
    if (chromeProfile) await rm(chromeProfile, { recursive: true, force: true }).catch(() => {});
    if (portal) await new Promise((r) => portal.close(r));
    await cleanup(root);
  }
});
