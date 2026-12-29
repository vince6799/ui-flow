import React, { useCallback, useEffect, useState } from "react";

export default function TasksView({ api, project, flash }) {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState("");
  const [commands, setCommands] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!project) return;
    try {
      const r = await api.get(`/api/projects/${project.id}/tasks`);
      setTasks(r.tasks || []);
    } catch (e) {
      flash("error", e.message);
    }
  }, [api, project, flash]);

  useEffect(() => { load(); }, [load]);

  if (!project) return <div className="card">请先在顶部选择一个项目。</div>;

  const create = async (ev) => {
    ev.preventDefault();
    setBusy("create");
    try {
      await api.post(`/api/projects/${project.id}/tasks`, {
        title: title.trim(),
        files: files.split(",").map((s) => s.trim()).filter(Boolean),
        allowed_commands: commands.split(",").map((s) => s.trim()).filter(Boolean),
      });
      setTitle("");
      flash("success", "任务已创建（queued）");
      await load();
    } catch (e) {
      flash("error", e.message);
    } finally {
      setBusy("");
    }
  };

  const run = async (taskId) => {
    setBusy(taskId);
    try {
      const r = await api.post(`/api/tasks/${taskId}/run`, { max_steps: 8 });
      flash(r.result?.status === "succeeded" ? "success" : "error", `任务 ${taskId}：${r.result?.status}`);
      await load();
    } catch (e) {
      flash("error", e.message);
    } finally {
      setBusy("");
    }
  };

  const show = async (taskId) => {
    try {
      const r = await api.get(`/api/tasks/${taskId}`);
      setTasks((ts) => ts.map((t) => (t.id === taskId ? { ...t, _detail: r } : t)));
    } catch (e) {
      flash("error", e.message);
    }
  };

  return (
    <section className="stack">
      <div className="card">
        <h2>Task 看板 — {project.name}</h2>
        <form onSubmit={create} className="row-form">
          <input aria-label="任务标题" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="任务标题（必填）" required />
          <input aria-label="files 白名单" value={files} onChange={(e) => setFiles(e.target.value)} placeholder="files：src/a.py, test_a.py" />
          <input aria-label="allowed_commands 白名单" value={commands} onChange={(e) => setCommands(e.target.value)} placeholder="allowed_commands（可选，逗号分隔）" />
          <button className="primary" type="submit" disabled={busy === "create" || !title.trim()}>新建 Task</button>
        </form>
      </div>
      {tasks.map((t) => (
        <div className="card task-card" key={t.id} data-testid={`task-${t.id}`}>
          <div className="row-between">
            <div>
              <strong>{t.title}</strong> <span className="tag">{t.status}</span> {t.plan_id && <span className="tag">plan:{t.plan_id}</span>} {t.tdd && <span className="tag">TDD</span>}
              <div className="muted tiny mono">{t.id} · branch={t.branch || "—"} · worktree={t.worktree_path || "—"}</div>
              <div className="muted tiny">depends_on: {(t.depends_on || []).join(", ") || "—"} · files: {(t.files || []).join(", ") || "—"}</div>
            </div>
            <div className="row-actions">
              <button onClick={() => show(t.id)}>详情/Runs</button>
              <button className="primary" disabled={t.status === "succeeded" || busy === t.id} onClick={() => run(t.id)}>{busy === t.id ? "运行中…" : "运行"}</button>
            </div>
          </div>
          {t._detail && (
            <div className="runs">
              {(t._detail.runs || []).map((r) => (
                <div key={r.id} className="run-row">
                  <div><strong>run #{r.round}</strong> <span className={`tag ${r.status === "succeeded" ? "ok" : r.status === "failed" ? "bad" : ""}`}>{r.status}</span> <span className="mono tiny">commit={r.commit_sha || "—"}</span></div>
                  {r.red_tests && <pre className="code tiny">RED: {typeof r.red_tests === "string" ? r.red_tests : JSON.stringify(r.red_tests, null, 2)}</pre>}
                  {r.green_tests && <pre className="code tiny">GREEN: {typeof r.green_tests === "string" ? r.green_tests : JSON.stringify(r.green_tests, null, 2)}</pre>}
                  {r.output && <pre className="code tiny">{String(r.output).slice(0, 2000)}</pre>}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      {tasks.length === 0 && <div className="card muted">暂无任务。</div>}
    </section>
  );
}
