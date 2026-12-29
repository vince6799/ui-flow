// Code Agent Platform API client：token + CSRF 自动附带；错误归一化；SSE 日志流（fetch + ReadableStream）
const TOKEN_KEY = "cap_platform_token";

export function loadToken() {
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

export function saveToken(token) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export class PlatformApi {
  constructor(token = "") {
    this.token = token;
    this.csrf = "";
  }

  setToken(token) {
    this.token = token;
    this.csrf = "";
    saveToken(token);
  }

  async request(method, path, body, { signal } = {}) {
    const headers = { "X-Platform-Token": this.token };
    const opts = { method, headers, signal };
    if (method !== "GET" && method !== "HEAD") {
      headers["Content-Type"] = "application/json";
      headers["X-CSRF-Token"] = this.csrf;
      if (body !== undefined) opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = { ok: false, error: `HTTP ${res.status}` };
    }
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || data.message || `请求失败（HTTP ${res.status}）`);
      err.code = data.code || `HTTP_${res.status}`;
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  get(path) {
    return this.request("GET", path);
  }

  post(path, body = {}) {
    return this.request("POST", path, body);
  }

  async login(token) {
    this.setToken(token);
    const session = await this.request("GET", "/api/session");
    this.csrf = session.csrf;
    return session;
  }

  async refreshSession() {
    const session = await this.request("GET", "/api/session");
    this.csrf = session.csrf;
    return session;
  }

  // 读取 SSE（事件流）；浏览器 EventSource 不能带自定义头，改用 fetch 流式读取
  async streamEvents(projectId, onEvent, { since = 0, follow = 1, signal } = {}) {
    const res = await fetch(`/api/projects/${projectId}/events/stream?since=${since}&follow=${follow}`, {
      headers: { "X-Platform-Token": this.token },
      signal,
    });
    if (!res.ok) throw new Error(`SSE HTTP ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const dataLine = block.split("\n").find((l) => l.startsWith("data: "));
        if (dataLine) {
          try {
            onEvent(JSON.parse(dataLine.slice(6)));
          } catch {
            /* 忽略非 JSON 保活行 */
          }
        }
      }
    }
  }
}
