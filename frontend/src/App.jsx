import React, { useCallback, useEffect, useMemo, useState } from "react";
import { PlatformApi, loadToken } from "./api.js";
import ProjectsView from "./views/ProjectsView.jsx";
import WorkbenchView from "./views/WorkbenchView.jsx";
import TasksView from "./views/TasksView.jsx";
import LogsView from "./views/LogsView.jsx";
import PackConsoleView from "./views/PackConsoleView.jsx";
import SettingsView from "./views/SettingsView.jsx";

const VIEWS = [
  ["projects", "Projects"],
  ["workbench", "需求工作台"],
  ["tasks", "Task 看板"],
  ["logs", "运行日志"],
  ["pack", "ui-flow Pack 审阅台"],
  ["settings", "Settings"],
];

export default function App() {
  const [api] = useState(() => new PlatformApi(loadToken()));
  const [tokenInput, setTokenInput] = useState("");
  const [session, setSession] = useState(null);
  const [authError, setAuthError] = useState("");
  const [view, setView] = useState("projects");
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState("");
  const [notice, setNotice] = useState(null);

  const flash = useCallback((kind, text) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice((n) => (n && n.text === text ? null : n)), 5000);
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const res = await api.get("/api/projects");
      setProjects(res.projects || []);
      setProjectId((cur) => cur || (res.projects && res.projects[0]?.id) || "");
    } catch (e) {
      flash("error", e.message);
    }
  }, [api, flash]);

  useEffect(() => {
    (async () => {
      if (!api.token) return;
      try {
        await api.refreshSession();
        setSession({ token: api.token });
        loadProjects();
      } catch (e) {
        setAuthError(e.message || "会话 token 无效");
      }
    })();
  }, [api, loadProjects]);

  const onLogin = async (ev) => {
    ev.preventDefault();
    setAuthError("");
    try {
      const s = await api.login(tokenInput.trim());
      setSession(s);
      setTokenInput("");
      await loadProjects();
    } catch (e) {
      setAuthError(e.message || "登录失败");
    }
  };

  const logout = () => {
    api.setToken("");
    setSession(null);
    setProjects([]);
    setProjectId("");
  };

  const project = useMemo(() => projects.find((p) => p.id === projectId) || null, [projects, projectId]);

  if (!session) {
    return (
      <div className="login-wrap">
        <form className="card login-card" onSubmit={onLogin}>
          <h1>Code Agent Platform</h1>
          <p className="muted">输入 `code-agent serve` 终端打印的一次性会话 token（请勿提供给 Agent）。</p>
          <label htmlFor="token">会话 Token</label>
          <input id="token" type="password" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="平台 token" autoComplete="off" />
          <button className="primary" type="submit" disabled={!tokenInput.trim()}>
            进入平台
          </button>
          {authError && <div className="alert error">{authError}</div>}
        </form>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <strong>Code Agent Platform</strong>
          <span className="muted">v{session.platform_version || ""}</span>
        </div>
        <nav aria-label="主导航">
          {VIEWS.map(([id, label]) => (
            <button key={id} className={`nav-btn ${view === id ? "active" : ""}`} onClick={() => setView(id)} data-testid={`nav-${id}`}>
              {label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="ghost" onClick={logout}>退出登录</button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div>
            <label htmlFor="project-select" className="muted">当前项目</label>
            <select id="project-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">（未选择项目）</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name} — {p.local_dir}</option>
              ))}
            </select>
          </div>
          <div className="muted tiny">data_dir: {session.data_dir}</div>
        </header>
        {notice && <div className={`alert ${notice.kind}`} role="status">{notice.text}</div>}
        {view === "projects" && <ProjectsView api={api} projects={projects} projectId={projectId} onSelectProject={setProjectId} reload={loadProjects} flash={flash} onOpenWorkbench={() => setView("workbench")} />}
        {view === "workbench" && <WorkbenchView api={api} project={project} flash={flash} />}
        {view === "tasks" && <TasksView api={api} project={project} flash={flash} />}
        {view === "logs" && <LogsView api={api} project={project} />}
        {view === "pack" && <PackConsoleView api={api} flash={flash} />}
        {view === "settings" && <SettingsView api={api} flash={flash} />}
      </main>
    </div>
  );
}
