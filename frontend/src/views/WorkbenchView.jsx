import React, { useCallback, useEffect, useMemo, useState } from "react";

const STAGE_ORDER = [
  "intake", "research_failed", "grill", "adr", "adr_review", "adr_approved",
  "auto_review_spec", "spec_fix_required", "auto_review_escalated", "human_spec_classify_pending", "human_spec_review", "spec_approved",
  "coding_plan_ready", "building", "build_failed",
  "code_review", "code_fix_required", "code_review_escalated",
  "report_ready", "report_generated", "accepted",
];

const FLOW_NODES = [
  { id: "intake", label: "需求 Intake", stages: ["intake"], desc: "录入需求标题与描述，自动进入调研。", kinds: [], ev: ["requirement."] },
  { id: "research", label: "自动调研", stages: ["research_failed"], desc: "自动调研并写入 docs/research/<id>.md。", kinds: ["research"], ev: ["research."] },
  { id: "grill", label: "GrillMe", stages: ["grill"], desc: "7 维度需求拷问（≤5 轮，每轮 ≤5 选择题）；可跳过。", kinds: ["grill"], ev: ["grill.", "decision."] },
  { id: "adr", label: "ADR 分域", stages: ["adr", "adr_review"], desc: "生成 fe-ui / be-ui / api 三域 Proposed ADR；超过候选需拒绝原因；全部人工 Accept 后进入下一步。", kinds: ["adr"], ev: ["adr."] },
  { id: "adr_approved", label: "人工 ADR Approve", stages: ["adr_approved"], desc: "三域 ADR 已由人工 Accept；需人工确认下一步决定（技术栈/落地方式）。", kinds: ["adr"], ev: ["adr.", "spec.next_decision"] },
  { id: "spec", label: "Spec + 自动 Review", stages: ["auto_review_spec", "spec_fix_required", "auto_review_escalated", "human_spec_classify_pending", "human_spec_review"], desc: "生成 PRD/HLD/LLD → 全新 Sub-Agent Review↔修复（≤3 轮，超轮升级）→ 人工意见归类（adr-impacting 回 ADR 重开+stale / spec-only 修订）→ 人工 Spec Approve。", kinds: ["spec", "spec_review", "spec_fix", "human_review"], ev: ["spec."] },
  { id: "spec_approved", label: "人工 Spec Approve", stages: ["spec_approved"], desc: "Spec 版本与 approved_at 已锁定；可生成 Coding Plan 并启动 TDD Build。", kinds: ["spec"], ev: ["spec.approved"] },
  { id: "build", label: "Coding Plan + TDD Build", stages: ["coding_plan_ready", "building", "build_failed"], desc: "Coding Plan YAML 依赖图；TDD：RED 先失败测试并提交 → 冻结测试 → GREEN 实现全绿并提交。", kinds: ["coding_plan"], ev: ["coding_plan.", "build.", "tdd.", "task."] },
  { id: "code_review", label: "Code Review ↔ 修复", stages: ["code_review", "code_fix_required", "code_review_escalated"], desc: "每轮全新 Sub-Agent 评审代码/测试/安全；blocker 修复后必须重跑测试保持 green；≤3 轮升级人工。", kinds: ["code_review"], ev: ["code."] },
  { id: "report", label: "开发报告", stages: ["report_ready", "report_generated"], desc: "docs/reports/<id>.md 含 ADR/Spec 版本、Review 轮次、commit 列表、测试结果与 Unresolved Issues 表。", kinds: ["report"], ev: ["report."] },
  { id: "accepted", label: "人工验收", stages: ["accepted"], desc: "人工最终验收（confirm + 人工姓名）；存在未解决 blocker 需显式豁免。", kinds: ["report"], ev: ["requirements.accepted", "decision."] },
];

function stageIndex(stage) {
  const i = STAGE_ORDER.indexOf(stage);
  return i === -1 ? 0 : i;
}

export default function WorkbenchView({ api, project, flash }) {
  const [requirements, setRequirements] = useState([]);
  const [rid, setRid] = useState("");
  const [detail, setDetail] = useState({});
  const [selectedNode, setSelectedNode] = useState("intake");
  const [busy, setBusy] = useState("");
  const [humanBy, setHumanBy] = useState("");
  const [humanConfirm, setHumanConfirm] = useState(false);
  const [decision, setDecision] = useState("采用 React + Vite + FastAPI + SQLite");
  const [comment, setComment] = useState("");
  const [classification, setClassification] = useState("spec-only");
  const [acceptNote, setAcceptNote] = useState("");
  const [waiveUnresolved, setWaiveUnresolved] = useState(false);
  const [questions, setQuestions] = useState(null);
  const [grillRound, setGrillRound] = useState(1);
  const [answers, setAnswers] = useState({});
  const [newReq, setNewReq] = useState({ title: "", content: "" });

  const loadReqs = useCallback(async () => {
    if (!project) return;
    try {
      const r = await api.get(`/api/projects/${project.id}/requirements`);
      setRequirements(r.requirements || []);
      setRid((cur) => cur || (r.requirements && r.requirements[0]?.id) || "");
    } catch (e) {
      flash("error", e.message);
    }
  }, [api, project, flash]);

  useEffect(() => { setRid(""); setDetail({}); setSelectedNode("intake"); loadReqs(); }, [project?.id, loadReqs]);

  const loadDetail = useCallback(async (id) => {
    if (!project || !id) return;
    const reqs = [
      ["req", `/api/requirements/${id}`],
      ["grill", `/api/requirements/${id}/grill`],
      ["adrs", `/api/requirements/${id}/adrs`],
      ["spec", `/api/requirements/${id}/spec`],
      ["build", `/api/requirements/${id}/build`],
      ["code", `/api/requirements/${id}/code-review`],
      ["artifacts", `/api/requirements/${id}/artifacts`],
      ["events", `/api/projects/${project.id}/events?requirement_id=${id}&limit=300`],
    ];
    const results = await Promise.allSettled(reqs.map(([, path]) => api.get(path)));
    const next = {};
    results.forEach((res, i) => { next[reqs[i][0]] = res.status === "fulfilled" ? res.value : null; });
    setDetail(next);
    setSelectedNode((n) => n || "intake");
  }, [api, project]);

  useEffect(() => { if (rid) loadDetail(rid); }, [rid, loadDetail]);

  const refresh = useCallback(async () => {
    await loadReqs();
    if (rid) await loadDetail(rid);
  }, [loadReqs, loadDetail, rid]);

  const req = detail.req?.requirement || requirements.find((x) => x.id === rid) || null;
  const stage = req?.stage || "";

  const run = async (label, fn, okMsg) => {
    setBusy(label);
    try {
      const res = await fn();
      flash("success", okMsg || `${label} 完成`);
      await refresh();
      return res;
    } catch (e) {
      flash("error", `${label} 失败：${e.message}`);
      return null;
    } finally {
      setBusy("");
    }
  };

  const confirmPayload = () => ({ by: humanBy.trim(), confirm: humanConfirm ? "human-reviewed" : undefined });
  const checkHuman = () => {
    if (!humanBy.trim() || !humanConfirm) {
      flash("error", "人工动作需要填写人工姓名并勾选「我已人工审阅」");
      return false;
    }
    return true;
  };

  const nodeState = (node) => {
    if (node.stages.includes(stage)) return "active";
    const maxStage = Math.max(...node.stages.map(stageIndex));
    if (stage && stage !== "intake" && stageIndex(stage) > maxStage) return "done";
    if (stage === "accepted" && node.id !== "accepted") return "done";
    return "todo";
  };

  const activeNode = FLOW_NODES.find((n) => n.id === selectedNode) || FLOW_NODES[0];
  const artifacts = detail.artifacts?.artifacts || [];
  const events = detail.events?.events || [];
  const adrs = detail.adrs?.adrs || [];
  const specReviews = detail.spec?.reviews || [];
  const codeReviews = detail.code?.reviews || [];
  const tasks = detail.build?.tasks || [];
  const grill = detail.grill || {};
  const latestHumanRound = [...specReviews].reverse().find((r) => r.stage === "human_spec_review")?.round || 1;

  const nodeArtifacts = useMemo(() => {
    if (!activeNode.kinds.length) return artifacts;
    return artifacts.filter((a) => activeNode.kinds.includes(a.kind));
  }, [artifacts, activeNode]);

  const nodeEvents = useMemo(() => {
    const ev = [...events].reverse();
    if (!activeNode.ev.length) return ev.slice(0, 40);
    const filtered = ev.filter((e) => activeNode.ev.some((p) => e.type.startsWith(p) || e.type === p));
    return (filtered.length ? filtered : ev).slice(0, 40);
  }, [events, activeNode]);

  const aiHistory = useMemo(() => {
    const items = [];
    for (const r of grill.rounds || []) items.push({ kind: "grill", title: `Grill 第 ${r.round} 轮`, at: r.created_at, body: r });
    for (const rv of specReviews) items.push({ kind: "spec", title: `Spec Review（${rv.stage} r${rv.round}）`, at: rv.at, body: rv });
    for (const rv of codeReviews) items.push({ kind: "code", title: `Code Review r${rv.round}`, at: rv.at, body: rv });
    for (const a of adrs) items.push({ kind: "adr", title: `ADR ${a.adr_id}（${a.status}）`, at: a.accepted_at || a.created_at, body: { domain: a.domain, deciders: a.deciders, title: a.title } });
    const nodeKinds = activeNode.id === "grill" ? ["grill"] : activeNode.id === "adr" || activeNode.id === "adr_approved" ? ["adr"] : activeNode.id === "code_review" ? ["code"] : ["spec"];
    const filtered = items.filter((x) => nodeKinds.includes(x.kind));
    return (filtered.length ? filtered : items).slice(0, 30);
  }, [grill, specReviews, codeReviews, adrs, activeNode]);

  if (!project) return <div className="card">请先在顶部选择一个项目（或到 Projects 新建项目）。</div>;

  const createRequirement = async (ev) => {
    ev.preventDefault();
    const res = await run("新建需求", () => api.post(`/api/projects/${project.id}/requirements`, { title: newReq.title.trim(), content: newReq.content, auto_research: true }), "需求已创建并完成自动调研");
    if (res) {
      setNewReq({ title: "", content: "" });
      setRid(res.requirement.id);
    }
  };

  const loadQuestions = async () => {
    const res = await run("获取 Grill 问题", () => api.post(`/api/requirements/${rid}/grill/questions`), "已获取问题");
    if (res) { setQuestions(res.questions || []); setGrillRound(res.round || 1); setAnswers({}); }
  };

  const submitAnswers = async (ev) => {
    ev.preventDefault();
    const payload = (questions || []).map((q) => ({ dimension: q.dimension, question: q.question, answer: answers[q.dimension] || q.default || (q.options && q.options[0]) || "" }));
    const res = await run("提交 Grill 回答", () => api.post(`/api/requirements/${rid}/grill/answers`, { round: grillRound, answers: payload }), "回答已提交");
    if (res) { setQuestions(null); setAnswers({}); }
  };

  const doAdrAccept = (adrId) => {
    if (!checkHuman()) return;
    run(`Accept ADR ${adrId}`, () => api.post(`/api/requirements/${rid}/adrs/${adrId}/accept`, confirmPayload()), "ADR 已由人工 Accept");
  };

  return (
    <section className="stack">
      <div className="card">
        <div className="row-between">
          <h2>需求工作台 — {project.name}</h2>
          <div className="row-actions">
            <label htmlFor="req-select" className="muted">需求</label>
            <select id="req-select" value={rid} onChange={(e) => { setRid(e.target.value); setSelectedNode("intake"); }}>
              <option value="">（选择需求）</option>
              {requirements.map((r) => <option key={r.id} value={r.id}>{r.title} [{r.stage}]</option>)}
            </select>
            <button className="ghost" onClick={refresh}>刷新</button>
          </div>
        </div>
        <form className="row-form" onSubmit={createRequirement}>
          <input aria-label="新需求标题" value={newReq.title} onChange={(e) => setNewReq({ ...newReq, title: e.target.value })} placeholder="新需求标题（必填）" required />
          <input aria-label="新需求内容" value={newReq.content} onChange={(e) => setNewReq({ ...newReq, content: e.target.value })} placeholder="需求描述（可选）" />
          <button className="primary" type="submit" disabled={busy === "新建需求" || !newReq.title.trim()} data-testid="create-requirement">新建需求 + 自动调研</button>
        </form>
      </div>

      {!req && <div className="card muted">暂无需求。请先新建需求。</div>}

      {req && (
        <>
          <div className="workbench-grid">
            <div className="stack">
              <div className="card">
                <div className="row-between">
                  <h3>流程状态图 <span className={`tag ${stage === "accepted" ? "ok" : ""}`}>当前阶段：{stage}</span></h3>
                  <span className="muted tiny">点击节点查看侧边栏（操作历史 / AI 对话历史 / 产物契约）</span>
                </div>
                <div className="flow" data-testid="flow-diagram">
                  {FLOW_NODES.map((n, i) => {
                    const st = nodeState(n);
                    return (
                      <React.Fragment key={n.id}>
                        {i > 0 && <span className={`flow-arrow ${st !== "todo" ? "past" : ""}`}>→</span>}
                        <button className={`flow-node ${st} ${selectedNode === n.id ? "selected" : ""}`} onClick={() => setSelectedNode(n.id)} data-testid={`flow-node-${n.id}`}>
                          <span className="flow-dot" />
                          {n.label}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
                <div className="human-bar">
                  <label htmlFor="human-by">人工姓名（by）</label>
                  <input id="human-by" value={humanBy} onChange={(e) => setHumanBy(e.target.value)} placeholder="张三" data-testid="human-by" />
                  <label className="inline"><input type="checkbox" checked={humanConfirm} onChange={(e) => setHumanConfirm(e.target.checked)} data-testid="human-confirm" /> 我已人工审阅（confirm: human-reviewed）</label>
                </div>
              </div>

              <div className="card actions-card">
                <h3>阶段操作</h3>
                <div className="muted tiny">需求：{req.title} · id={req.id} · {req.content || "（无描述）"}</div>

                {stage === "research_failed" && (
                  <button className="primary" onClick={() => run("重试调研", () => api.post(`/api/requirements/${rid}/research`), "调研完成")}>重试自动调研</button>
                )}

                {stage === "grill" && (
                  <div className="stack-s">
                    {!questions && <button className="primary" onClick={loadQuestions} disabled={busy === "获取 Grill 问题"}>获取 Grill 问题（第 {grill.current_round || 1} 轮）</button>}
                    {questions && (
                      <form className="form-col" onSubmit={submitAnswers}>
                        <div className="tag">第 {grillRound} 轮 · {questions.length} 个问题</div>
                        {questions.map((q) => (
                          <div key={q.dimension} className="q-block">
                            <label htmlFor={`q-${q.dimension}`}><strong>{q.dimension}</strong>：{q.question}</label>
                            <select id={`q-${q.dimension}`} value={answers[q.dimension] || q.default || (q.options && q.options[0]) || ""} onChange={(e) => setAnswers({ ...answers, [q.dimension]: e.target.value })}>
                              {(q.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                            </select>
                          </div>
                        ))}
                        <button className="primary" type="submit" disabled={busy === "提交 Grill 回答"}>提交答案</button>
                      </form>
                    )}
                    <div className="row-actions">
                      <button onClick={() => run("完成 Grill", () => api.post(`/api/requirements/${rid}/grill/finish`, { skip: false }), "Grill 完成，进入 ADR 分域")} disabled={!grill.complete && !grill.can_finish}>完成 Grill</button>
                      <button className="ghost" onClick={() => run("跳过 Grill", () => api.post(`/api/requirements/${rid}/grill/finish`, { skip: true }), "已跳过 Grill")}>跳过 Grill</button>
                    </div>
                  </div>
                )}

                {(stage === "adr" || stage === "adr_review") && (
                  <div className="stack-s">
                    <button className="primary" onClick={() => run("ADR 分域草拟", () => api.post(`/api/requirements/${rid}/adr/draft`), "ADR 草拟完成（Proposed）")}>生成 ADR 分域草稿（fe-ui / be-ui / api）</button>
                    <div className="muted tiny">生成后需逐篇由人工 Accept（全部 accepted 才能进入下一步）。</div>
                  </div>
                )}

                {adrs.length > 0 && (
                  <div className="adr-list">
                    {adrs.map((a) => (
                      <div key={a.adr_id} className="list-item">
                        <div>
                          <strong>{a.adr_id}</strong> <span className={`tag ${a.status === "accepted" ? "ok" : "warn"}`}>{a.status}</span> <span className="muted tiny">{a.domain}</span>
                          <div>{a.title}</div>
                          <div className="mono tiny muted">{a.path} · deciders={a.deciders || "—"}</div>
                        </div>
                        {a.status !== "accepted" && <button onClick={() => doAdrAccept(a.adr_id)} disabled={busy.startsWith("Accept ADR")}>人工 Accept</button>}
                      </div>
                    ))}
                  </div>
                )}

                {stage === "adr_approved" && (
                  <div className="form-col">
                    <label htmlFor="next-decision">下一步决定（人工确认，写入 decisions）</label>
                    <input id="next-decision" value={decision} onChange={(e) => setDecision(e.target.value)} data-testid="next-decision" />
                    <button className="primary" disabled={!decision.trim()} onClick={() => checkHuman() && run("下一步决定", () => api.post(`/api/requirements/${rid}/spec/next-decision`, { decision, ...confirmPayload() }), "下一步决定已确认")} data-testid="confirm-next-decision">确认下一步决定</button>
                    <button onClick={() => run("生成 Spec", () => api.post(`/api/requirements/${rid}/spec/generate`), "Spec 已生成")}>生成 Spec（PRD/HLD/LLD）</button>
                  </div>
                )}

                {stage === "auto_review_spec" && (
                  <button className="primary" onClick={() => run("自动 Review Spec", () => api.post(`/api/requirements/${rid}/spec/auto-review`), "自动 Review 完成")} data-testid="auto-review-spec">自动 Review Spec（全新 Sub-Agent）</button>
                )}
                {stage === "spec_fix_required" && (
                  <button className="primary" onClick={() => run("修复 Spec", () => api.post(`/api/requirements/${rid}/spec/fix`), "Spec 已按 findings 修订")}>修复 Spec（根据 blocker findings）</button>
                )}
                {stage === "auto_review_escalated" && <div className="alert warn">自动 Review 超过 3 轮仍有 blocker，已升级人工裁决；请人工检查评审记录后处理（当前阶段不允许继续自动模板循环）。</div>}

                {stage === "human_spec_review" && (
                  <div className="stack-s">
                    <div className="form-col">
                      <label htmlFor="spec-comment">人工 Review 意见（Agent 会给 classification 建议，需人工确认）</label>
                      <textarea id="spec-comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="意见（涉及架构会归类 adr-impacting 并回 ADR 重开）" />
                      <button onClick={() => run("提交人工意见", () => api.post(`/api/requirements/${rid}/spec/human-review`, { comment: comment.trim() }), "已生成归类建议，待人工确认")} disabled={!comment.trim()}>提交意见（生成归类建议）</button>
                    </div>
                    <div className="form-col">
                      <button className="primary" disabled={!humanBy.trim() || !humanConfirm} onClick={() => run("Approve Spec", () => api.post(`/api/requirements/${rid}/spec/approve`, confirmPayload()), "Spec 已由人工 Approve 并锁定版本")} data-testid="approve-spec">人工 Approve Spec</button>
                    </div>
                  </div>
                )}

                {stage === "human_spec_classify_pending" && (
                  <div className="form-col">
                    <label htmlFor="classify">人工确认归类（adr-impacting → ADR 重开 + 下游 stale 重跑；spec-only → 修订 Spec 重走自动 Review）</label>
                    <select id="classify" value={classification} onChange={(e) => setClassification(e.target.value)}>
                      <option value="spec-only">spec-only（局部修订 Spec）</option>
                      <option value="adr-impacting">adr-impacting（回 ADR 重开）</option>
                    </select>
                    <button className="primary" disabled={!humanBy.trim() || !humanConfirm} onClick={() => run("确认归类", () => api.post(`/api/requirements/${rid}/spec/human-review/confirm`, { round: latestHumanRound, classification, ...confirmPayload() }), "归类已人工确认")}>确认归类</button>
                  </div>
                )}

                {stage === "spec_approved" && (
                  <div className="stack-s">
                    <button className="primary" onClick={() => run("生成 Coding Plan", () => api.post(`/api/requirements/${rid}/build/plan`), "Coding Plan 已生成")} data-testid="build-plan">生成 Coding Plan（YAML 依赖图）</button>
                  </div>
                )}
                {stage === "coding_plan_ready" && (
                  <div className="stack-s">
                    <button onClick={() => run("重新生成 Coding Plan", () => api.post(`/api/requirements/${rid}/build/plan`), "Coding Plan 已重新生成")}>重新生成 Coding Plan</button>
                    <button className="primary" onClick={() => run("启动 TDD Build", () => api.post(`/api/requirements/${rid}/build/start`), "TDD Build 完成进入 Code Review")} data-testid="build-start">启动 TDD Build（按依赖图调度）</button>
                  </div>
                )}
                {stage === "building" && <div className="muted">构建进行中…</div>}
                {(stage === "building" || stage === "code_review") && tasks.length > 0 && (
                  <div className="task-summary">
                    {tasks.map((t) => {
                      const last = (t.runs || [])[(t.runs || []).length - 1];
                      return (
                        <div key={t.id} className="list-item">
                          <div>
                            <strong>{t.plan_id || t.id}</strong> <span className={`tag ${t.status === "succeeded" ? "ok" : "warn"}`}>{t.status}</span> {t.tdd && <span className="tag">TDD</span>}
                            <div className="muted tiny">{t.title} · branch={t.branch || "—"}</div>
                            {last && <div className="mono tiny">commit={last.commit_sha || "—"} · RED ok={last.red_tests?.ok} · GREEN ok={last.green_tests?.ok}</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {stage === "build_failed" && <div className="alert error">构建失败：查看 Task 证据与开发报告 Unresolved Issues。<button onClick={() => run("生成开发报告", () => api.post(`/api/requirements/${rid}/report`), "开发报告已生成")}>生成开发报告</button></div>}

                {stage === "code_review" && (
                  <button className="primary" onClick={() => run("Code Review", () => api.post(`/api/requirements/${rid}/code-review`), "Code Review 完成")} data-testid="code-review">启动 Code Review（全新 Sub-Agent，第 {codeReviews.length + 1}/3 轮）</button>
                )}
                {stage === "code_fix_required" && (
                  <button className="primary" onClick={() => run("修复 Code Review", () => api.post(`/api/requirements/${rid}/code-review/fix`), "已修复并重跑测试保持 green")}>修复 Code Review findings（重跑测试）</button>
                )}
                {stage === "code_review_escalated" && <div className="alert warn">Code Review 超过 3 轮仍有 blocker，已升级人工；可生成报告并在人工验收时显式豁免。</div>}

                {(stage === "report_ready" || stage === "code_review_escalated" || stage === "build_failed") && (
                  <button className="primary" onClick={() => run("生成开发报告", () => api.post(`/api/requirements/${rid}/report`), "开发报告已生成")} data-testid="generate-report">生成开发报告 docs/reports/{rid}.md</button>
                )}

                {stage === "report_generated" && (
                  <div className="form-col">
                    <label htmlFor="accept-note">人工验收备注</label>
                    <input id="accept-note" value={acceptNote} onChange={(e) => setAcceptNote(e.target.value)} />
                    <label className="inline"><input type="checkbox" checked={waiveUnresolved} onChange={(e) => setWaiveUnresolved(e.target.checked)} /> 我确认豁免报告中的 Unresolved Issues（waive_unresolved）</label>
                    <button className="primary" disabled={!humanBy.trim() || !humanConfirm} onClick={() => run("最终验收", () => api.post(`/api/requirements/${rid}/accept`, { ...confirmPayload(), note: acceptNote.trim() || undefined, waive_unresolved: waiveUnresolved }), "人工最终验收完成")} data-testid="accept-requirement">人工最终验收</button>
                  </div>
                )}

                {stage === "accepted" && <div className="alert success">✓ 已由人工最终验收（{req.updated_at}）；整个 full-dev 流程闭环完成。</div>}
                {stage === "adr" && <div className="muted tiny">当前阶段：ADR 分域/审批；全部 3 篇 ADR accepted 后自动进入 adr_approved。</div>}
                {stage === "spec_approved" && detail.spec?.spec && <div className="muted tiny">Spec v{detail.spec.spec.version} 已锁定，approved_at={detail.spec.spec.approved_at}</div>}
              </div>
            </div>

            <aside className="card detail-sidebar" aria-label="节点侧边栏" data-testid="node-sidebar">
              <h3>{activeNode.label}</h3>
              <p className="muted tiny">{activeNode.desc}</p>
              <h4>操作历史</h4>
              <div className="history-list">
                {nodeEvents.length === 0 && <div className="muted tiny">暂无事件</div>}
                {nodeEvents.map((e) => (
                  <div key={e.id} className="hist-row">
                    <span className="tag">{e.type}</span>
                    <span className="muted tiny"> {e.created_at}</span>
                    <div className="mono tiny">{JSON.stringify(e.payload).slice(0, 300)}</div>
                  </div>
                ))}
              </div>
              <h4>AI 对话 / 评审历史</h4>
              <div className="history-list">
                {aiHistory.length === 0 && <div className="muted tiny">暂无记录</div>}
                {aiHistory.map((it, idx) => (
                  <details key={idx} className="hist-row">
                    <summary><span className="tag">{it.kind}</span> {it.title}</summary>
                    <pre className="code tiny">{JSON.stringify(it.body, null, 2).slice(0, 2500)}</pre>
                  </details>
                ))}
              </div>
              <h4>产物契约（文档）</h4>
              <div className="artifact-list">
                {nodeArtifacts.length === 0 && <div className="muted tiny">暂无产物</div>}
                {nodeArtifacts.map((a) => (
                  <details key={a.kind + a.path} className="hist-row">
                    <summary><span className={`tag ${a.exists ? "ok" : ""}`}>{a.kind}</span> <span className="mono tiny">{a.path}</span> {!a.exists && <span className="tag bad">缺失</span>}</summary>
                    {a.content ? <pre className="code tiny">{a.content.slice(0, 4000)}</pre> : <div className="muted tiny">（尚未生成或非文本）</div>}
                  </details>
                ))}
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}
