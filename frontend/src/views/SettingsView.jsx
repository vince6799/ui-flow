import React, { useCallback, useEffect, useState } from "react";

export default function SettingsView({ api, flash }) {
  const [settings, setSettings] = useState({});
  const [profiles, setProfiles] = useState([]);
  const [form, setForm] = useState({ name: "", base_url: "", model: "", api_key: "", is_default: false });

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([api.get("/api/settings"), api.get("/api/settings/llm-profiles")]);
      setSettings(s.settings || {});
      setProfiles(p.llm_profiles || []);
    } catch (e) {
      flash("error", e.message);
    }
  }, [api, flash]);

  useEffect(() => { load(); }, [load]);

  const add = async (ev) => {
    ev.preventDefault();
    try {
      await api.post("/api/settings/llm-profiles", { ...form, supports_tools: true });
      flash("success", "LLM profile 已保存");
      setForm({ name: "", base_url: "", model: "", api_key: "", is_default: false });
      await load();
    } catch (e) {
      flash("error", e.message);
    }
  };

  const check = async (id) => {
    try {
      const r = await api.post(`/api/settings/llm-profiles/${id}/check`);
      flash(r.ok ? "success" : "error", r.ok ? "连通性检查通过" : "连通性检查失败：" + (r.check?.error || ""));
    } catch (e) {
      flash("error", e.message);
    }
  };

  const saveSettings = async (ev) => {
    ev.preventDefault();
    try {
      const body = { max_concurrency: Number(settings.max_concurrency) || 3 };
      if (settings.default_llm_profile_id) body.default_llm_profile_id = settings.default_llm_profile_id;
      const r = await api.post("/api/settings", body);
      setSettings(r.settings || settings);
      flash("success", "平台设置已保存");
    } catch (e) {
      flash("error", e.message);
    }
  };

  return (
    <section className="grid-2">
      <div className="card">
        <h2>LLM Profile（OpenAI 兼容）</h2>
        <form onSubmit={add} className="form-col">
          <label htmlFor="pname">名称</label>
          <input id="pname" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <label htmlFor="pbase">Base URL</label>
          <input id="pbase" required value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="http://127.0.0.1:11434/v1" />
          <label htmlFor="pmodel">Model</label>
          <input id="pmodel" required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          <label htmlFor="pkey">API Key（仅保存本机 0600 secrets.json）</label>
          <input id="pkey" type="password" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} autoComplete="off" />
          <label className="inline"><input type="checkbox" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} /> 设为默认 profile</label>
          <button className="primary" type="submit">添加 Profile</button>
        </form>
      </div>
      <div className="stack">
        <div className="card">
          <h2>已配置 Profile（{profiles.length}）</h2>
          {profiles.map((p) => (
            <div key={p.id} className="list-item">
              <div><strong>{p.name}</strong> {p.is_default && <span className="tag ok">default</span>} <span className="muted tiny">model={p.model}</span><div className="mono tiny">{p.base_url}</div></div>
              <button onClick={() => check(p.id)}>检查连通性</button>
            </div>
          ))}
        </div>
        <div className="card">
          <h2>平台设置</h2>
          <form onSubmit={saveSettings} className="form-col">
            <label htmlFor="conc">并行上限 max_concurrency（默认 3）</label>
            <input id="conc" type="number" min="1" max="10" value={settings.max_concurrency ?? 3} onChange={(e) => setSettings({ ...settings, max_concurrency: e.target.value })} />
            <label htmlFor="defp">默认 LLM Profile</label>
            <select id="defp" value={settings.default_llm_profile_id || ""} onChange={(e) => setSettings({ ...settings, default_llm_profile_id: e.target.value })}>
              <option value="">（自动）</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="primary" type="submit">保存设置</button>
          </form>
        </div>
      </div>
    </section>
  );
}
