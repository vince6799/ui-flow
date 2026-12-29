/* ui-flow 工作流门户（review UI + approve/reject）。原生 JS，无外部依赖。 */
(() => {
  const state = { token: "", csrf: "", features: [], current: null, detail: null };

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? "" : String(v));
    }
    for (const c of Array.isArray(children) ? children : [children]) {
      if (c === undefined || c === null) continue;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return node;
  };

  function toast(message) {
    const t = $("#toast");
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => (t.hidden = true), 4000);
  }

  async function api(path, options = {}) {
    const headers = { "X-Ui-Flow-Token": state.token, ...(options.headers || {}) };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["X-CSRF-Token"] = state.csrf;
    }
    const res = await fetch(path, { ...options, headers, body: options.body !== undefined ? JSON.stringify(options.body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(`${data.code ? "[" + data.code + "] " : ""}${data.error || "请求失败(" + res.status + ")"}`);
      err.status = res.status;
      err.code = data.code;
      throw err;
    }
    return data;
  }

  function previewSrc(url) {
    return `${url}?token=${encodeURIComponent(state.token)}`;
  }

  // ---------- 登录（token）----------
  $("#token-submit").addEventListener("click", login);
  $("#token-input").addEventListener("keydown", (e) => e.key === "Enter" && login());

  async function login() {
    const token = $("#token-input").value.trim();
    const errBox = $("#token-error");
    errBox.hidden = true;
    if (!token) return (errBox.hidden = false), (errBox.textContent = "请输入 token");
    state.token = token;
    try {
      const session = await api("/api/session");
      state.csrf = session.csrf;
      $("#token-gate").hidden = true;
      $("#app").hidden = false;
      $("#enabled-platforms").textContent = `启用平台：${(session.enabledPlatforms || []).join(", ")}`;
      renderPendingTasks(session.platformTasks || []);
      await loadFeatures();
    } catch (e) {
      errBox.hidden = false;
      errBox.textContent = e.status === 401 ? "token 不正确（以终端打印的为准）" : e.message;
      state.token = "";
    }
  }

  $("#refresh-btn").addEventListener("click", async () => {
    await loadFeatures();
    if (state.current) await loadDetail(state.current);
    toast("已刷新");
  });

  // ---------- Feature 列表 ----------
  async function loadFeatures() {
    const data = await api("/api/features");
    state.features = data.features || [];
    renderFeatureList();
    renderPendingTasks(data.platformTasks || []);
  }

  function renderPendingTasks(tasks) {
    const box = $("#pending-tasks");
    box.innerHTML = "";
    const pending = tasks.filter((t) => t.status === "pending");
    if (!pending.length) return;
    box.appendChild(el("div", { class: "sidebar-title", text: "待确认平台任务" }));
    for (const t of pending) {
      box.appendChild(el("div", { text: `- ${t.platform} [pending] 加入于 ${t.addedAt}` }));
    }
    box.appendChild(el("div", { class: "muted", text: "由用户在终端执行 ui-flow platforms start <p> 开始" }));
  }

  function renderFeatureList() {
    const box = $("#feature-list");
    box.innerHTML = "";
    if (!state.features.length) {
      box.appendChild(el("div", { class: "muted", text: "还没有 feature（specs/ 下无 gate.json）" }));
      return;
    }
    for (const f of state.features) {
      const badges = [
        el("span", { class: `badge ${f.state}`, text: f.state }),
        ...(f.platforms || []).map((p) => el("span", { class: "badge", text: p })),
      ];
      if (f.audit_blockers > 0) badges.push(el("span", { class: "badge blocker", text: `${f.audit_blockers} blocker` }));
      if (f.state === "ui_approved" || f.state === "api_integrated") badges.push(el("span", { class: "badge ui_approved", text: `已批 ${f.approved_variant}` }));
      box.appendChild(
        el("div", { class: `feature-item ${state.current === f.feature ? "active" : ""}`, onclick: () => selectFeature(f.feature) }, [
          el("div", { class: "name", text: f.feature }),
          el("div", { class: "badges" }, badges),
        ]),
      );
    }
  }

  async function selectFeature(feature) {
    state.current = feature;
    renderFeatureList();
    await loadDetail(feature);
  }

  // ---------- Feature 详情 ----------
  async function loadDetail(feature) {
    const detailBox = $("#detail");
    try {
      const data = await api(`/api/features/${encodeURIComponent(feature)}`);
      state.detail = data.gate;
      renderDetail(data);
    } catch (e) {
      detailBox.innerHTML = "";
      detailBox.appendChild(el("div", { class: "card" }, el("div", { class: "error", text: e.message })));
    }
  }

  function checkBadge(name, check) {
    return el("span", { class: `badge ${check.ok ? "ui_approved" : "blocker"}`, text: `${name}: ${check.ok ? "通过" : "未通过"}` });
  }

  function renderDetail(d) {
    const box = $("#detail");
    box.innerHTML = "";
    const gate = d.gate;

    // 头部摘要
    const meta = el("div", { class: "kv" }, [
      kv("state", gate.state),
      kv("ui_approved", String(gate.ui_approved)),
      kv("approved_variant", gate.approved_variant || "（无）"),
      kv("platforms", (gate.platforms || []).join(", ")),
      kv("启用平台", (d.enabledPlatforms || []).join(", ")),
    ]);
    box.appendChild(
      el("div", { class: "card" }, [
        el("h2", { text: `Feature: ${d.feature}` }),
        meta,
        el("div", { style: "margin-top:10px;display:flex;gap:6px;flex-wrap:wrap" }, [
          checkBadge("brief", d.checks.brief),
          checkBadge("design-direction", d.checks.design_direction),
          checkBadge("audit-report", d.checks.audit_report),
        ]),
      ]),
    );

    // 变体与四态截图
    const variantSection = el("div", { class: "card" }, [el("h2", { text: "变体与四态截图" })]);
    if (!d.variants.length) variantSection.appendChild(el("div", { class: "muted", text: "尚无变体（先 brief-to-variants）" }));
    const grid = el("div", { class: "variants-grid" });
    for (const v of d.variants) {
      const shots = el("div", { class: "shots" });
      for (const s of ["empty", "loading", "error", "success"]) {
        const exists = v.previews_exist?.[s];
        const url = v.previewUrls?.[s];
        if (exists && url) {
          shots.appendChild(
            el("a", { class: "shot", href: previewSrc(url), target: "_blank", rel: "noopener" }, [
              el("img", { src: previewSrc(url), alt: `${v.id} ${s}`, loading: "lazy" }),
              el("span", { text: s }),
            ]),
          );
        } else {
          shots.appendChild(el("div", { class: "shot missing" }, el("span", { text: `${s}：截图缺失` })));
        }
      }
      const card = el("div", { class: "variant-card" }, [
        el("div", { class: "vtitle", text: `${v.id} · ${v.title} · ${v.platform}` }),
        el("div", { class: "muted", text: v.path }),
        shots,
      ]);
      if (v.local_preview_base) {
        const href = String(v.local_preview_base).replace("{state}", "success");
        card.appendChild(
          el("div", { class: "preview-link" }, [
            el("a", { href, target: "_blank", rel: "noopener", text: "本地预览（success 态）" }),
            el("span", { class: "muted", text: " 需本地 dev server 已启动" }),
          ]),
        );
      }
      grid.appendChild(card);
    }
    variantSection.appendChild(grid);
    box.appendChild(variantSection);

    // 审计
    const audit = d.auditReport;
    const auditSection = el("div", { class: "card" }, [el("h2", { text: "审计报告（ui-audit-guidelines）" })]);
    if (!audit) {
      auditSection.appendChild(el("div", { class: "muted", text: "尚无 audit-report.json" }));
    } else {
      const blockers = (audit.items || []).filter((i) => i.severity === "blocker");
      if (blockers.length) auditSection.appendChild(el("div", { class: "banner blocker", text: `存在 ${blockers.length} 个阻塞项（blocker）——approve 需人工填写豁免原因，建议 reject 交回重做` }));
      else auditSection.appendChild(el("div", { class: "banner ok", text: "无阻塞项（0 blocker）" }));
      auditSection.appendChild(el("h3", { text: "Items" }));
      if ((audit.items || []).length) {
        auditSection.appendChild(
          el("table", {}, [
            el("thead", {}, el("tr", {}, ["ID", "严重级", "分类", "testid", "发现", "建议"].map((h) => el("th", { text: h })))),
            el("tbody", {}, (audit.items || []).map((it) =>
              el("tr", {}, [it.id, it.severity, it.category, it.testid, it.finding, it.suggestion].map((c) => el("td", { text: c ?? "" }))),
            )),
          ]),
        );
      } else auditSection.appendChild(el("div", { class: "muted", text: "（无 items）" }));
      auditSection.appendChild(el("h3", { text: "Checks" }));
      auditSection.appendChild(
        el("table", {}, [
          el("thead", {}, el("tr", {}, ["规则", "结果", "备注"].map((h) => el("th", { text: h })))),
          el("tbody", {}, (audit.checks || []).map((c) => el("tr", {}, [c.rule, c.status, c.note || ""].map((x) => el("td", { text: x }))))),
        ]),
      );
      auditSection.appendChild(el("div", { class: "muted", style: "margin-top:8px" }, `baseline: ${audit.baseline || "—"} · variant: ${audit.variant || "—"} · audited_at: ${audit.audited_at || "—"}`));
    }
    box.appendChild(auditSection);

    // 人工审批面板
    box.appendChild(renderReviewPanel(d));

    // 调子 / Brief / Checklist（checklist 逐项交互展示，仅本地页面状态，不写回文件）
    box.appendChild(renderTextCard("Brief（brief.md）", d.brief));
    box.appendChild(renderTextCard("调子（design-direction.md）", d.designDirection));
    box.appendChild(renderChecklistCard(d.checklist));
  }

  function renderChecklistCard(text) {
    const card = el("div", { class: "card" }, [el("h2", { text: "验收清单（checklist.md）" })]);
    if (!text) {
      card.appendChild(el("div", { class: "muted", text: "（文件不存在）" }));
      return card;
    }
    card.appendChild(el("div", { class: "muted", text: "逐项展示：勾选仅本地页面状态，不写回 checklist.md；PASS/FAIL 由人工在审批时确认。" }));
    let section = null;
    const list = el("ul", { class: "checklist" });
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      const h = /^##\s+(.+)/.exec(line);
      if (h) {
        section = el("h3", { text: h[1] });
        card.appendChild(section);
        continue;
      }
      const item = /^- \[( |x|X)\]\s+(.+)/.exec(line);
      if (item) {
        const cb = el("input", { type: "checkbox" });
        if (item[1].toLowerCase() === "x") cb.checked = true;
        card.appendChild(el("label", { class: "checklist-item" }, [cb, " " + item[2]]));
      }
    }
    void list;
    return card;
  }

  function kv(k, v) {
    return el("div", {}, [el("span", { text: k }), el("strong", { text: v })]);
  }

  function renderTextCard(title, text) {
    return el("div", { class: "card" }, [el("h2", { text: title }), text ? el("pre", { class: "pre", text }) : el("div", { class: "muted", text: "（文件不存在）" })]);
  }

  function renderReviewPanel(d) {
    const gate = d.gate;
    const blockers = d.auditReport ? Number(d.auditReport.blocker_count ?? 0) : 0;
    const panel = el("div", { class: "card" }, [el("h2", { text: "人工审批（review → approve / reject）" })]);
    panel.appendChild(el("p", { class: "muted", text: "审批只能由人执行：请先人工审阅截图、审计与清单，勾选“我已人工审阅”后提交。记录将写入 gate.json（source: web）。" }));
    if (gate.state === "draft") {
      panel.appendChild(el("div", { class: "banner blocker", text: "当前 state=draft：需先由 brief-to-variants 产出变体与四态截图、audit-report 与 feature ADR 并执行 gate.mjs ready；draft 状态不可 approve 或 reject。" }));
    }
    if (gate.state === "ui_approved") {
      const last = (gate.approvals || []).slice(-1)[0];
      panel.appendChild(
        el("div", { class: "banner ok", text: `已审批通过（variant ${gate.approved_variant}${last ? ` · by ${last.by} · ${last.at}` : ""}）。API 阶段已解锁：下一步由 Agent 运行 api-integrator（接入 API、生成 view-lock.<platform>.json 并逐平台校验）后执行 gate.mjs integrate；如需返工可在下方 Reject（会重置 ui_approved）。` }),
      );
    }
    if (gate.state === "api_integrated") {
      panel.appendChild(el("div", { class: "banner ok", text: "已接入 API（api_integrated）。如需调整可 Reject 打回（并清理 api/ 产物）；仅接口层重做可由人工执行 gate.mjs reintegrate 保留审批。" }));
    }
    if ((gate.approvals || []).length) {
      panel.appendChild(el("h3", { text: "审批记录" }));
      panel.appendChild(
        el("table", {}, [
          el("thead", {}, el("tr", {}, ["ID", "审批人", "变体", "平台", "来源", "时间"].map((h) => el("th", { text: h })))),
          el("tbody", {}, gate.approvals.map((a) => el("tr", {}, [a.id, a.by, a.variant_id, a.platform || "", a.source || "", a.at].map((c) => el("td", { text: c ?? "" }))))),
        ]),
      );
    }
    if ((gate.rejections || []).length) {
      panel.appendChild(el("h3", { text: "打回记录" }));
      panel.appendChild(
        el("table", {}, [
          el("thead", {}, el("tr", {}, ["ID", "打回人", "原因", "时间"].map((h) => el("th", { text: h })))),
          el("tbody", {}, gate.rejections.map((r) => el("tr", {}, [r.id, r.by, r.reason, r.at].map((c) => el("td", { text: c ?? "" }))))),
        ]),
      );
    }

    // 共享姓名输入
    const byInput = el("input", { type: "text", placeholder: "你的姓名（写入审批记录）", id: "by-input" });

    const actions = el("div", { class: "actions-grid" });

    // ---- Approve ----
    const approveForm = el("div", {}, [el("h3", { text: "Approve" })]);
    if (gate.state !== "ui_ready") {
      approveForm.appendChild(el("div", { class: "muted", text: gate.state === "ui_approved" || gate.state === "api_integrated" ? `已审批（variant ${gate.approved_variant}）；仅 ui_ready 可再次 approve。` : `当前 state=${gate.state}，仅 ui_ready 可 approve。` }));
    } else {
      const select = el("select", { id: "approve-variant" }, (d.variants || []).map((v) => el("option", { value: v.id, selected: v.id === gate.approved_variant ? true : undefined, text: `${v.id} · ${v.title} · ${v.platform}` })));
      const comment = el("input", { type: "text", placeholder: "备注（可选）", id: "approve-comment" });
      const waive = el("textarea", { placeholder: blockers > 0 ? "有阻塞项：必须填写豁免原因（≥8 字）" : "无阻塞项时忽略", id: "approve-waive" });
      const confirm = el("input", { type: "checkbox", id: "approve-confirm" });
      const btn = el("button", { class: "btn primary", text: "Approve（人工确认）" });
      const msg = el("div", { class: "error", hidden: true });
      btn.addEventListener("click", async () => {
        msg.hidden = true;
        if (!confirm.checked) { msg.hidden = false; msg.textContent = "请先勾选“我已人工审阅”"; return; }
        btn.disabled = true;
        try {
          const r = await api(`/api/features/${encodeURIComponent(d.feature)}/approve`, {
            method: "POST",
            body: { by: byInput.value.trim(), variant: select.value, comment: comment.value.trim() || undefined, waive_audit: waive.value.trim() || undefined, confirm: "human-reviewed" },
          });
          toast(`${d.feature}: 已 approve → ${r.state}（variant=${r.approved_variant}）${r.warning ? " · " + r.warning : ""}`);
          await loadFeatures();
          await loadDetail(d.feature);
        } catch (e) {
          msg.hidden = false;
          msg.textContent = e.message;
          btn.disabled = false;
        }
      });
      approveForm.append(
        el("div", { class: "form-row" }, [el("label", { text: "变体" }), select]),
        el("div", { class: "form-row" }, [el("label", { text: "备注" }), comment]),
        el("div", { class: "form-row" }, [el("label", { text: blockers > 0 ? "审计豁免原因（≥8 字，必填）" : "审计豁免原因（无 blocker 时忽略）" }), waive]),
        el("div", { class: "form-row" }, el("label", { class: "check" }, [confirm, "我已人工审阅截图、审计与清单（confirm: human-reviewed）"])),
        el("div", { class: "form-actions" }, btn),
        msg,
      );
    }

    // ---- Reject ----
    const rejectForm = el("div", {}, [el("h3", { text: "Reject" })]);
    const reason = el("textarea", { placeholder: "打回原因（≥8 字，必填）", id: "reject-reason" });
    const rejVariant = el("select", { id: "reject-variant" }, [el("option", { value: "", text: "（自动 / 当前变体）" }), ...(d.variants || []).map((v) => el("option", { value: v.id, text: `${v.id} · ${v.platform}` }))]);
    const purge = el("input", { type: "checkbox", id: "reject-purge" });
    const confirm2 = el("input", { type: "checkbox", id: "reject-confirm" });
    const btn2 = el("button", { class: "btn danger", text: "Reject（人工确认）" });
    if (gate.state === "draft") btn2.disabled = true;
    const msg2 = el("div", { class: "error", hidden: true });
    btn2.addEventListener("click", async () => {
      msg2.hidden = true;
      if (!confirm2.checked) { msg2.hidden = false; msg2.textContent = "请先勾选“我已人工审阅”"; return; }
      btn2.disabled = true;
      try {
        const r = await api(`/api/features/${encodeURIComponent(d.feature)}/reject`, {
          method: "POST",
          body: { by: byInput.value.trim(), reason: reason.value.trim(), variant: rejVariant.value || undefined, purge: purge.checked, confirm: "human-reviewed" },
        });
        toast(`${d.feature}: 已 reject → ${r.state}${r.purged ? `，已清理 ${r.purged} 个 api/ 产物` : ""}`);
        await loadFeatures();
        await loadDetail(d.feature);
      } catch (e) {
        msg2.hidden = false;
        msg2.textContent = e.message;
        btn2.disabled = false;
      }
    });
    rejectForm.append(
      el("div", { class: "form-row" }, [el("label", { text: "原因（≥8 字）" }), reason]),
      el("div", { class: "form-row" }, [el("label", { text: "变体（可选）" }), rejVariant]),
      el("div", { class: "form-row" }, el("label", { class: "check" }, [purge, "同时清理已登记的 api/ 产物（--purge）"])),
      el("div", { class: "form-row" }, el("label", { class: "check" }, [confirm2, "我已人工审阅并确认打回（confirm: human-reviewed）"])),
      el("div", { class: "form-actions" }, btn2),
      msg2,
    );

    actions.append(approveForm, rejectForm);
    panel.append(el("div", { class: "form-row" }, [el("label", { text: "人工姓名（approve / reject 共用）" }), byInput]), actions);
    return panel;
  }
})();
