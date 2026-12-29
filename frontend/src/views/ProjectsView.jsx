import React, { useEffect, useState } from "react";

export default function ProjectsView({ api, projects, projectId, onSelectProject, reload, flash, onOpenWorkbench }) {
  const [profiles, setProfiles] = useState([]);
  const [name, setName] = useState("");
  const [localDir, setLocalDir] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [profileId, setProfileId] = useState("");
  const [checks, setChecks] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get("/api/settings/llm-profiles").then((r) => setProfiles(r.llm_profiles || [])).catch(() => {});
  }, [api]);

  const create = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    try {
      const res = await api.post("/api/projects", {
        name: name || undefined,
        local_dir: localDir.trim(),
        remote_url: remoteUrl.trim() || undefined,
        llm_profile_id: profileId || undefined,
      });
      flash("success", `项目已创建：${res.project.id}`);
      setName("");
      setLocalDir("");
      setRemoteUrl("");
      await reload();
      onSelectProject(res.project.id);
    } catch (e) {
      flash("error", e.message);
    } finally {
      setBusy(false);
    }
  };

  const check = async (id) => {
    try {
      const res = await api.post(`/api/projects/${id}/check`);
      setChecks((c) => ({ ...c, [id]: res }));
      flash(res.ok ? "success" : "error", res.ok ? "项目检查通过" : "项目检查未通过");
    } catch (e) {
      flash("error", e.message);
    }
  };

  return (
    <section className="grid-2">
      <div className="card">
        <h2>新建项目</h2>
        <p className="muted">`local_dir` 必填：绝对路径、可写、git 仓库根（非 git 自动 `git init -b main`）；GitHub 地址可选，仅设置 `origin`，不自动 pull/push。</p>
        <form onSubmit={create} className="form-col">
          <label htmlFor="p-name">项目名称</label>
          <input id="p-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="my-app" />
          <label htmlFor="p-dir">本地开发目录（local_dir）*</label>
          <input id="p-dir" required value={localDir} onChange={(e) => setLocalDir(e.target.value)} placeholder="/Users/me/projects/my-app" />
          <label htmlFor="p-remote">GitHub 远端（可选）</label>
          <input id="p-remote" value={remoteUrl} onChange={(e) => setRemoteUrl(e.target.value)} placeholder="https://github.com/me/my-app.git" />
          <label htmlFor="p-llm">LLM Profile（默认取项目默认 profile）</label>
          <select id="p-llm" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            <option value="">（使用默认）</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>{p.name} — {p.model}</option>
            ))}
          </select>
          <button className="primary" type="submit" disabled={busy || !localDir.trim()} data-testid="create-project">
            {busy ? "创建中…" : "创建项目"}
          </button>
        </form>
      </div>
      <div className="card">
        <h2>项目列表（{projects.length}）</h2>
        {projects.length === 0 && <p className="muted">暂无项目，先创建或运行 `code-agent project create --dir ...`。</p>}
        <div className="list">
          {projects.map((p) => (
            <div key={p.id} className={`list-item ${p.id === projectId ? "selected" : ""}`}>
              <div>
                <strong>{p.name}</strong> <span className="muted tiny">{p.id}</span>
                <div className="mono tiny">{p.local_dir}</div>
                <div className="muted tiny">branch={p.git_branch || "—"} · remote={p.remote_url || "（无）"} · LLM={p.llm_profile_name || p.llm_profile_id || "默认"}</div>
              </div>
              <div className="row-actions">
                <button onClick={() => { onSelectProject(p.id); onOpenWorkbench(); }} data-testid={`open-project-${p.id}`}>进入工作台</button>
                <button className="ghost" onClick={() => check(p.id)}>检查</button>
              </div>
              {checks[p.id] && (
                <div className="checks">
                  {Object.entries(checks[p.id].checks || {}).map(([k, v]) => (
                    <span key={k} className={v.ok ? "tag ok" : "tag bad"}>{k}: {v.ok ? "✓" : "✗ " + (v.detail || v.error || "")}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
