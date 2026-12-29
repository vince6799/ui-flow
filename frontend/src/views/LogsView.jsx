import React, { useCallback, useEffect, useRef, useState } from "react";

export default function LogsView({ api, project }) {
  const [events, setEvents] = useState([]);
  const [live, setLive] = useState(true);
  const [filter, setFilter] = useState("");
  const abortRef = useRef(null);

  const load = useCallback(async () => {
    if (!project) return;
    const r = await api.get(`/api/projects/${project.id}/events?limit=300`);
    setEvents(r.events || []);
  }, [api, project]);

  useEffect(() => {
    if (!project) return;
    load().catch(() => {});
    if (!live) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const lastId = events.length ? events[events.length - 1].id : 0;
    api.streamEvents(project.id, (ev) => {
      setEvents((prev) => (prev.some((e) => e.id === ev.id) ? prev : [...prev.slice(-500), ev]));
    }, { since: lastId, follow: 1, signal: ctrl.signal }).catch(() => {});
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, project, live]);

  if (!project) return <div className="card">请先选择项目。</div>;
  const shown = events.filter((e) => !filter || e.type.includes(filter) || JSON.stringify(e.payload).includes(filter));

  return (
    <section className="stack">
      <div className="card">
        <div className="row-between">
          <h2>运行日志（SSE）— {project.name}</h2>
          <div className="row-actions">
            <input aria-label="过滤事件" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="按 type / payload 过滤" />
            <button onClick={() => setLive((v) => !v)}>{live ? "暂停实时" : "恢复实时"}</button>
            <button className="ghost" onClick={() => api.get(`/api/projects/${project.id}/events?limit=500`).then((r) => setEvents(r.events || []))}>刷新</button>
          </div>
        </div>
        <p className="muted tiny">Sub-Agent 调用 / 状态变化 / 人工门禁事件实时流；SSE 使用会话 token 读取，仅本机可见。</p>
      </div>
      <div className="card log-list" data-testid="event-log">
        {shown.length === 0 && <p className="muted">暂无事件。</p>}
        {shown.map((e) => (
          <div className="log-line" key={e.id}>
            <span className="mono tiny muted">#{e.id} {e.created_at}</span>{" "}
            <span className="tag">{e.type}</span>{" "}
            <span className="mono tiny">{JSON.stringify(e.payload)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
