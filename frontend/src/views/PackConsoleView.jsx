import React, { useState } from "react";

// ui-flow pack 审阅台：保留 M12 后端 + 现有 web 门户（approve/reject/waiver/ADR accept/文档编辑/previews 上传/jobs/integrate）
export default function PackConsoleView() {
  const [url, setUrl] = useState(() => localStorage.getItem("cap_pack_url") || "http://127.0.0.1:4173");

  const save = (val) => {
    setUrl(val);
    localStorage.setItem("cap_pack_url", val);
  };

  return (
    <section className="stack">
      <div className="card">
        <h2>ui-flow Pack 审阅台（M12 门户保留）</h2>
        <p className="muted">
          UI 开发是平台的一个 workflow pack。在目标仓库启动 <code>ui-flow serve --port 4173</code>（或 <code>node scripts/server.mjs --port 4173</code>），在下方嵌入/新标签打开现有审阅台；token 仍由终端打印且仅人工持有，Agent 不得复用。
        </p>
        <div className="row-form">
          <label htmlFor="pack-url" className="muted">审阅台地址</label>
          <input id="pack-url" value={url} onChange={(e) => save(e.target.value)} aria-label="ui-flow pack 审阅台地址" />
          <a className="btn" href={url} target="_blank" rel="noreferrer">在新标签打开</a>
        </div>
      </div>
      <div className="card">
        <h3>能力保留清单（M12.4–M12.6 并入）</h3>
        <ul className="checklist">
          <li>✓ 流程状态图 + 点击节点侧边栏（操作历史 / AI 对话历史 / 产物契约）</li>
          <li>✓ 人工 Approve / Reject / Waiver（confirm + 人工姓名 + Agent 黑名单）</li>
          <li>✓ ADR Accept（<code>--by 人工姓名</code>，禁止 Agent 签署）</li>
          <li>✓ 文档编辑（brief / design-direction / audit-report / checklist 校验）</li>
          <li>✓ Previews 上传（仅 PNG、5MB 上限）与 jobs SSE / 取消</li>
          <li>✓ API integrate（ui_approved 门禁强校验）</li>
        </ul>
      </div>
      <div className="card">
        <iframe title="ui-flow pack console" src={url} className="pack-frame" />
      </div>
    </section>
  );
}
