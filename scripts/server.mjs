#!/usr/bin/env node
// ui-flow serve —— Server Web 页面（review UI + approve/reject 交互门户，M10）
// 零新增运行时依赖（只用 Node 内置模块）。默认仅监听 127.0.0.1，启动时打印一次性会话 token。
// 审批写入复用 scripts/lib/approve.mjs（与 CLI 同一状态机，记录 source: "web"）。
//
// 用法：ui-flow serve [--port 4173] [--host 127.0.0.1] [--root <repo>]
// API 鉴权：所有 /api/* 需要请求头 X-Ui-Flow-Token（或 Authorization: Bearer <token>）；
//           所有写操作还需要 X-CSRF-Token（由 /api/session 返回）与同源 Origin 校验。
// 审批确认：approve / reject 请求体必须带 confirm: "human-reviewed"（页面上的“我已人工审阅”勾选）。

import http from "node:http";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadConfig, INIT_HINT, isInitialized } from "./lib/config.mjs";
import { resolveRoot, isFile, isDir } from "./lib/paths.mjs";
import { ActionError, approveFeature, readGateFile, rejectFeature, statusOfError } from "./lib/approve.mjs";
import { GateError } from "./lib/state-machine.mjs";
import { checkAuditReportFile, checkDesignDirectionFile } from "./lib/contracts.mjs";
import { lintBrief } from "./lib/brief.mjs";
import { parseArgs } from "./lib/cli.mjs";

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const WEB_DIR = path.resolve(fileURLToPath(new URL("../web", import.meta.url)));
const STATIC = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
};
const IMG_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

export function generateToken() {
  return randomBytes(24).toString("hex");
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf ? body : typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(isBuf ? {} : { "Content-Type": headers["Content-Type"] ?? "application/json; charset=utf-8" }),
    ...headers,
  });
  res.end(payload);
}

function failJson(res, err) {
  const status = statusOfError(err);
  const code = err?.code ?? "INTERNAL";
  const message = status >= 500 ? "服务器内部错误" : err.message;
  return send(res, status, { ok: false, code, error: message });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1024 * 1024) {
      const e = new ActionError("BODY_TOO_LARGE", "请求体过大", 413);
      throw e;
    }
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ActionError("INVALID_JSON", "请求体不是合法 JSON", 400);
  }
}

async function listFeatureDirs(root, cfg) {
  const entries = await readdir(path.join(root, cfg.specsDir), { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.name.startsWith("_")).map((e) => e.name).sort();
}

async function readText(file) {
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

async function featureSummary(root, cfg, feature) {
  const dir = path.join(root, cfg.specsDir, feature);
  const gateFile = path.join(dir, "gate.json");
  if (!isFile(gateFile)) return null;
  let gate;
  try {
    gate = JSON.parse(await readFile(gateFile, "utf8"));
  } catch {
    gate = null;
  }
  const hasDesignDirection = isFile(path.join(dir, "design-direction.md"));
  const hasAuditReport = isFile(path.join(dir, "audit-report.json"));
  let blockers = null;
  if (hasAuditReport) {
    try {
      blockers = JSON.parse(await readFile(path.join(dir, "audit-report.json"), "utf8")).blocker_count ?? null;
    } catch {}
  }
  return {
    feature,
    state: gate?.state ?? "invalid",
    platforms: gate?.platforms ?? [],
    ui_approved: gate?.ui_approved ?? false,
    approved_variant: gate?.approved_variant ?? null,
    variants: (gate?.variants ?? []).map((v) => ({ id: v.id, platform: v.platform, title: v.title })),
    approval_count: gate?.approvals?.length ?? 0,
    rejection_count: gate?.rejections?.length ?? 0,
    hasDesignDirection,
    hasAuditReport,
    audit_blockers: blockers,
  };
}

function previewUrl(feature, relFromSpecs) {
  // specs/<feature>/previews/<platform>/V1-success.png → /previews/<feature>/<platform>/V1-success.png
  const m = new RegExp(`^specs/${feature}/previews/(.+)$`).exec(relFromSpecs);
  const rel = m ? m[1] : relFromSpecs;
  return `/previews/${feature}/${rel.split("/").map(encodeURIComponent).join("/")}`;
}

async function featureDetail(root, cfg, feature) {
  const dir = path.join(root, cfg.specsDir, feature);
  const gate = await readGateFile(root, cfg, feature);
  const brief = await readText(path.join(dir, "brief.md"));
  const designDirection = await readText(path.join(dir, "design-direction.md"));
  const checklist = await readText(path.join(dir, "checklist.md"));
  const auditMarkdown = await readText(path.join(dir, "audit-report.md"));
  let auditReport = null;
  if (isFile(path.join(dir, "audit-report.json"))) {
    try {
      auditReport = JSON.parse(await readFile(path.join(dir, "audit-report.json"), "utf8"));
    } catch {}
  }

  const checks = {};
  if (brief !== null) {
    const r = await lintBrief(brief, { feature });
    checks.brief = { ok: r.ok, errors: r.errors, warnings: r.warnings };
  } else checks.brief = { ok: false, errors: ["缺少 brief.md"], warnings: [] };
  const dd = await checkDesignDirectionFile(root, feature, cfg);
  checks.design_direction = { ok: dd.ok, errors: dd.errors, stats: dd.stats };
  const audit = await checkAuditReportFile(root, feature, cfg);
  checks.audit_report = { ok: audit.ok, errors: audit.errors, stats: audit.stats };

  return {
    feature,
    gate,
    brief,
    designDirection,
    checklist,
    auditReport,
    auditMarkdown,
    checks,
    variants: (gate.variants ?? []).map((v) => ({
      ...v,
      local_preview_base: cfg.platforms?.[v.platform]?.devUrl || null,
      previewUrls: Object.fromEntries(Object.entries(v.four_states ?? {}).map(([state]) => [state, previewUrl(feature, v.four_states[state])])),
      previews_exist: Object.fromEntries(Object.entries(v.four_states ?? {}).map(([state, p]) => [state, isFile(path.join(root, p))])),
    })),
    enabledPlatforms: cfg.enabledPlatforms ?? ["web"],
    platformTasks: cfg.platformTasks ?? [],
  };
}

/**
 * 创建 server（不自动 listen，便于测试和 signal 控制）。
 * @param {{root:string, cfg?:object, token:string, webDir?:string}} opts
 */
export function createServer({ root, cfg = null, token, webDir = WEB_DIR }) {
  if (!token) throw new Error("createServer 需要 token");
  const csrf = createHash("sha256").update(`ui-flow-csrf:${token}`).digest("hex").slice(0, 24);
  const locks = new Map();
  let resolvedCfg = cfg;

  const withLock = (feature, fn) => {
    const prev = locks.get(feature) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    locks.set(feature, run.then(() => {}, () => {}));
    return run;
  };

  async function getCfg() {
    if (!resolvedCfg) resolvedCfg = await loadConfig(root);
    return resolvedCfg;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host ?? "127.0.0.1"}`);
      const p = url.pathname;
      const method = req.method ?? "GET";
      const c = await getCfg();

      // --- 静态页面 ---
      if (method === "GET" && STATIC[p]) {
        const content = await readText(path.join(webDir, STATIC[p].file));
        if (content === null) return send(res, 404, "missing static file", { "Content-Type": "text/plain; charset=utf-8" });
        return send(res, 200, content, { "Content-Type": STATIC[p].type });
      }

      // --- 截图/预览（只读；token 可为 query 或 header）---
      if (method === "GET" && p.startsWith("/previews/")) {
        const qt = url.searchParams.get("token");
        if (!tokenOk(req, qt)) return send(res, 401, { ok: false, code: "UNAUTHORIZED", error: "缺少或错误的会话 token" });
        const rest = decodeURIComponent(p.slice("/previews/".length));
        const [feature, ...seg] = rest.split("/");
        if (!SLUG.test(feature ?? "") || seg.length === 0) return send(res, 404, { ok: false, code: "NOT_FOUND", error: "预览不存在" });
        const base = path.join(root, c.specsDir, feature, "previews");
        const file = path.resolve(base, seg.join("/"));
        if (!file.startsWith(base + path.sep)) return send(res, 403, { ok: false, code: "FORBIDDEN_PATH", error: "非法预览路径" });
        if (!isFile(file)) return send(res, 404, { ok: false, code: "NOT_FOUND", error: "预览不存在" });
        const ext = path.extname(file).toLowerCase();
        if (!IMG_TYPES[ext]) return send(res, 415, { ok: false, code: "UNSUPPORTED_MEDIA", error: "不支持的预览格式" });
        const buf = await readFile(file);
        return send(res, 200, buf, { "Content-Type": IMG_TYPES[ext] });
      }

      // --- API 鉴权 ---
      if (p.startsWith("/api/")) {
        if (!tokenOk(req, url.searchParams.get("token"))) {
          return send(res, 401, { ok: false, code: "UNAUTHORIZED", error: "缺少或错误的会话 token" });
        }
        // 写操作：同源 + CSRF
        if (method !== "GET") {
          const origin = req.headers.origin;
          if (origin && req.headers.host && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) {
            return send(res, 403, { ok: false, code: "BAD_ORIGIN", error: "Origin 不同源，拒绝写操作" });
          }
          if (req.headers["x-csrf-token"] !== csrf) {
            return send(res, 403, { ok: false, code: "CSRF_REQUIRED", error: "缺少或错误的 X-CSRF-Token（先在页面获取 /api/session）" });
          }
        }

        if (method === "GET" && p === "/api/session") {
          return send(res, 200, { ok: true, csrf, enabledPlatforms: c.enabledPlatforms ?? ["web"], platformTasks: c.platformTasks ?? [] });
        }
        if (method === "GET" && p === "/api/features") {
          const features = [];
          for (const f of await listFeatureDirs(root, c)) {
            const s = await featureSummary(root, c, f);
            if (s) features.push(s);
          }
          return send(res, 200, { ok: true, features, enabledPlatforms: c.enabledPlatforms ?? ["web"], platformTasks: c.platformTasks ?? [] });
        }
        let m = /^\/api\/features\/([a-z0-9][a-z0-9-]*)$/.exec(p);
        if (method === "GET" && m) {
          const detail = await featureDetail(root, c, m[1]);
          return send(res, 200, { ok: true, ...detail });
        }
        m = /^\/api\/features\/([a-z0-9][a-z0-9-]*)\/(approve|reject)$/.exec(p);
        if (method === "POST" && m) {
          const feature = m[1];
          const action = m[2];
          const body = await readBody(req);
          // 人工确认字段：必须由页面勾选“我已人工审阅”后提交
          if (body.confirm !== "human-reviewed") {
            return send(res, 403, { ok: false, code: "HUMAN_CONFIRM_REQUIRED", error: '缺少人工确认：confirm 必须为 "human-reviewed"（由人在页面勾选“我已人工审阅”）' });
          }
          if (!body.by || typeof body.by !== "string") {
            return send(res, 400, { ok: false, code: "HUMAN_NAME_MISSING", error: "缺少人工姓名 by" });
          }
          if (action === "approve") {
            if (!body.variant || typeof body.variant !== "string") {
              return send(res, 400, { ok: false, code: "VARIANT_REQUIRED", error: "缺少要审批的变体 variant" });
            }
            const r = await withLock(feature, () =>
              approveFeature(root, c, feature, {
                variant_id: body.variant,
                by: body.by,
                checklist_ref: body.checklist_ref,
                comment: body.comment,
                waiveAuditReason: body.waive_audit,
                source: "web",
              }),
            );
            return send(res, 200, { ok: true, feature, state: r.gate.state, ui_approved: r.gate.ui_approved, approved_variant: r.gate.approved_variant, blockers: r.blockers, warning: r.warning, gate: r.gate });
          }
          // reject
          const r = await withLock(feature, () =>
            rejectFeature(root, c, feature, {
              by: body.by,
              reason: body.reason,
              variant_id: body.variant,
              purge: body.purge === true,
              source: "web",
            }),
          );
          return send(res, 200, { ok: true, feature, state: r.gate.state, purge_files: r.purge_files, purged: r.purged, gate: r.gate });
        }
        return send(res, 404, { ok: false, code: "NOT_FOUND", error: `未知 API：${method} ${p}` });
      }

      return send(res, 404, { ok: false, code: "NOT_FOUND", error: "未找到" });
    } catch (e) {
      if (e instanceof ActionError || e instanceof GateError) return failJson(res, e);
      console.error("[ui-flow serve] 未处理错误：", e);
      return send(res, 500, { ok: false, code: "INTERNAL", error: "服务器内部错误" });
    }
  });

  function tokenOk(req, queryToken) {
    const h = req.headers["x-ui-flow-token"];
    const auth = req.headers.authorization;
    const bearer = typeof auth === "string" && auth.startsWith("Bearer ") ? auth.slice(7) : null;
    return h === token || bearer === token || (typeof queryToken === "string" && queryToken === token);
  }

  server.csrf = csrf;
  return server;
}

export async function serveCli(args = {}) {
  const root = resolveRoot(args.root ?? args.target);
  if (!isInitialized(root)) {
    console.error(`✗ ${INIT_HINT}`);
    process.exit(1);
  }
  const port = Number(args.port ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error("✗ --port 必须是 0–65535 的整数");
    process.exit(2);
  }
  const host = String(args.host ?? "127.0.0.1");
  const local = ["127.0.0.1", "localhost", "::1"].includes(host);
  if (!local) {
    console.warn(`! 警告：正在监听 ${host}（非本机回环地址），局域网内其他主机可访问门户；`);
    console.warn("! 会话 token 仍必需；请仅在受信网络临时使用，用后立即关闭。");
  }
  const token = generateToken();
  const cfg = await loadConfig(root);
  const server = createServer({ root, cfg, token });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  }).catch((e) => {
    if (e.code === "EADDRINUSE") console.error(`✗ 端口 ${port} 已被占用，换一个 --port（或 --port 0 自动分配）`);
    else console.error(`✗ 启动失败：${e.message}`);
    process.exit(1);
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  console.log(`ui-flow serve 已启动：http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actualPort}`);
  console.log(`仓库：${root}`);
  console.log(`会话 token（一次性，请勿提供给 Agent）：${token}`);
  console.log("在页面输入 token 后即可浏览 feature 并人工 approve / reject。Ctrl+C 停止。");
  await new Promise((resolve) => {
    const stop = () => server.close(() => resolve());
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
  return server;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h) {
    console.log("ui-flow serve [--port 4173] [--host 127.0.0.1] [--root <repo>] —— Server Web 页面（review UI + approve/reject）");
    process.exit(0);
  }
  await serveCli(args);
}
