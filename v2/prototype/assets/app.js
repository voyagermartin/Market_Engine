(function () {
  const scenarios = window.ME2_MOCK_SCENARIOS || {};
  const scenarioKeys = Object.keys(scenarios);
  let activeScenarioId = scenarioKeys[0] || "neutral";
  let expandedRules = new Set();

  const $ = (id) => document.getElementById(id);

  function fmtPct(ratio) {
    if (ratio === null || ratio === undefined) return "無資料";
    const sign = ratio > 0 ? "+" : "";
    return `${sign}${(ratio * 100).toFixed(2)}%`;
  }

  function fmtNum(val) {
    if (val === null || val === undefined) return "無資料";
    return Number(val).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtBoolZh(val) {
    if (val === true) return "是 (true)";
    if (val === false) return "否 (false)";
    return "暫停判定 (null)";
  }

  function setBadge(el, text, tone) {
    el.textContent = text;
    el.className = el.classList.contains("status-badge-sm")
      ? `status-badge-sm badge-${tone}`
      : `status-badge badge-${tone}`;
  }

  function renderSwitcher() {
    const container = $("scenario-switcher");
    container.innerHTML = "";
    scenarioKeys.forEach((key) => {
      const sc = scenarios[key];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "tab";
      btn.className = `scenario-btn${key === activeScenarioId ? " active" : ""}`;
      btn.setAttribute("aria-selected", String(key === activeScenarioId));
      btn.innerHTML = `<strong>${sc.label}</strong><small>${sc.subtitle}</small>`;
      btn.addEventListener("click", () => {
        activeScenarioId = key;
        expandedRules.clear();
        renderAll();
      });
      container.appendChild(btn);
    });
  }

  function renderChart(points) {
    const svg = $("ov-chart");
    if (!points || points.length < 2) {
      svg.innerHTML = "";
      return;
    }
    const W = 360, H = 110, padX = 16, padY = 12;
    const allVals = points.flatMap((p) => [p.close, p.ma_short, p.ma_long]);
    const minV = Math.min(...allVals) * 0.992;
    const maxV = Math.max(...allVals) * 1.008;
    const range = maxV - minV || 1;

    const toX = (i) => padX + (i / (points.length - 1)) * (W - padX * 2);
    const toY = (v) => H - padY - ((v - minV) / range) * (H - padY * 2);

    const buildPath = (key) =>
      points.map((p, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p[key]).toFixed(1)}`).join(" ");

    const dots = points
      .map(
        (p, i) =>
          `<circle cx="${toX(i).toFixed(1)}" cy="${toY(p.close).toFixed(1)}" r="3.4" fill="#ecc186" />`
      )
      .join("");

    svg.innerHTML = `
      <line x1="${padX}" y1="${H - padY}" x2="${W - padX}" y2="${H - padY}" stroke="rgba(217,179,130,0.2)" stroke-width="1" />
      <path d="${buildPath("ma_long")}" fill="none" stroke="#c59b76" stroke-width="1.6" stroke-dasharray="4 3" />
      <path d="${buildPath("ma_short")}" fill="none" stroke="#6eb58c" stroke-width="1.9" />
      <path d="${buildPath("close")}" fill="none" stroke="#ecc186" stroke-width="2.6" />
      ${dots}
    `;
  }

  function highlightFactSource(factId, targetPanelId) {
    document.querySelectorAll(".card").forEach((c) => c.classList.remove("highlight-pulse"));
    document.querySelectorAll(".fact-row").forEach((r) => r.classList.remove("fact-highlighted"));

    if (targetPanelId) {
      const panel = $(targetPanelId);
      if (panel) {
        panel.classList.add("highlight-pulse");
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
    const factRow = document.querySelector(`.fact-row[data-fact-id="${factId}"]`);
    if (factRow) {
      factRow.classList.add("fact-highlighted");
    }
  }

  function renderAll() {
    const sc = scenarios[activeScenarioId];
    if (!sc) return;

    renderSwitcher();

    // Header meta
    $("header-meta").textContent =
      `目前情境：${sc.label} ｜ 基準截點：${sc.market_overview.as_of_time} ｜ 純函式套件：${sc.indicators.calc_version} ｜ 資料版本：${sc.market_overview.data_version}`;

    // Stale Banner
    const staleBanner = $("stale-alert-banner");
    if (sc.data_quality.status_code !== "FRESH_VALID") {
      staleBanner.classList.remove("hidden");
      staleBanner.innerHTML = `
        <strong>【資料品質降級警示 · ${sc.data_quality.status_code}】</strong>
        上游收盤資料更新異常（<code>${sc.data_quality.failed_guards.join(", ")}</code>），
        目前僅保留最後有效觀測時間 <code>${sc.data_quality.latest_valid_observation_time}</code>（延遲 <strong>${sc.data_quality.staleness_seconds.toLocaleString()} 秒</strong>）。
        依降級規則（<code>${sc.data_quality.degradation_action}</code>），本日所有策略訊號已暫停，絕不拿昨日舊資料冒充本日結論。
      `;
    } else {
      staleBanner.classList.add("hidden");
    }

    // 1. Market Overview
    const ov = sc.market_overview;
    const dq = sc.data_quality;
    const ind = sc.indicators;
    const qTone = dq.status_code === "FRESH_VALID" ? "sage" : "rose";
    setBadge($("quality-badge"), `${dq.status_zh} · ${dq.status_code}`, qTone);

    $("ov-instrument").textContent = `${ov.instrument_name} (${ov.instrument_id})`;
    $("ov-close").textContent = fmtNum(ov.close_value);
    const chEl = $("ov-change");
    chEl.textContent = ov.daily_change_ratio === null ? "尚未更新" : fmtPct(ov.daily_change_ratio);
    chEl.className = `price-change tabular ${
      ov.daily_change_ratio === null ? "change-flat" : ov.daily_change_ratio >= 0 ? "change-up" : "change-down"
    }`;
    $("ov-asof").textContent = ov.as_of_time;
    $("ov-volume").textContent = ov.volume === null ? "未收錄 (null，絕不猜測)" : ov.volume.toLocaleString();
    renderChart(ov.series_points);

    $("ind-dist-short").textContent = fmtPct(ind.metrics.dist_short);
    $("ind-ma-short").textContent = `短期均線：${fmtNum(ind.metrics.ma_short)}（視窗 ${ind.metrics.ma_short_window_days}）`;
    $("ind-dist-long").textContent = fmtPct(ind.metrics.dist_long);
    $("ind-ma-long").textContent = `長期均線：${fmtNum(ind.metrics.ma_long)}（視窗 ${ind.metrics.ma_long_window_days}）`;
    const pctVal = ind.metrics.historical_percentile;
    $("ind-percentile").textContent = pctVal === null ? "無資料" : `${(pctVal * 100).toFixed(1)}%`;
    $("ind-percentile-fill").style.width = `${pctVal === null ? 0 : Math.min(100, Math.max(0, pctVal * 100))}%`;

    $("dq-staleness").textContent = `${dq.staleness_seconds.toLocaleString()} 秒`;
    $("dq-checked-at").textContent = `檢驗時間 (UTC)：${dq.checked_at}`;
    $("ov-lineage").innerHTML = `
      <span>資料紀錄：<code>${ov.record_id}</code></span>
      <span>量化快照：<code>${ind.indicator_snapshot_id}</code></span>
      <span>回溯樣本數：<code>${ind.window_sample_count.toLocaleString()}</code></span>
    `;

    // 2. Market Phase
    const ph = sc.market_phase;
    const riskTone =
      ph.risk_regime === "MODERATE" || ph.risk_regime === "LOW_STRESS"
        ? "sage"
        : ph.risk_regime === "ELEVATED"
        ? "amber"
        : "rose";
    setBadge($("phase-risk-badge"), `${ph.risk_regime_zh} · ${ph.risk_regime}`, riskTone);
    $("phase-code").textContent = ph.phase_code;
    $("phase-label").textContent = ph.phase_label;
    $("phase-transition").textContent = `位階轉折脈絡：${ph.previous_phase_label} ➔ ${ph.phase_label}`;

    document.querySelectorAll("#phase-spectrum-track .spectrum-step").forEach((step) => {
      const tier = Number(step.dataset.tier);
      step.classList.toggle("active", tier === ph.phase_index);
    });

    $("phase-meta-list").innerHTML = `
      <div class="kv-item"><span>階段事件代碼 (phase_event_id)</span><code>${ph.phase_event_id}</code></div>
      <div class="kv-item"><span>門檻設定版本 (threshold_config)</span><code>${ph.threshold_config_version}</code></div>
      <div class="kv-item"><span>上游指標快照 (source_indicator_id)</span><code>${ph.source_indicator_id}</code></div>
      <div class="kv-item"><span>資料品質狀態 (data_quality_status)</span><code>${ph.data_quality_status}</code></div>
    `;

    // 3. Entry Strategy + Module 05
    const es = sc.entry_strategy;
    const esTone =
      es.signal_state === "TRIGGERED"
        ? "amber"
        : es.signal_state === "SUSPENDED_STALE_DATA"
        ? "rose"
        : "neutral";
    setBadge($("entry-state-badge"), `${es.signal_state_zh} · ${es.signal_state}`, esTone);
    $("entry-condition-met").textContent = fmtBoolZh(es.condition_met);
    $("entry-intensity").textContent = es.objective_intensity_score === null ? "暫停 (null)" : es.objective_intensity_score.toFixed(2);
    $("entry-version").textContent = es.strategy_version;

    const rulesList = $("entry-rules-list");
    rulesList.innerHTML = "";
    es.evaluated_rule_refs.forEach((rule) => {
      const isOpen = expandedRules.has(rule.rule_id);
      const item = document.createElement("div");
      item.className = "rule-item";
      item.innerHTML = `
        <button type="button" class="rule-trigger" aria-expanded="${isOpen}">
          <span class="rule-left">
            <i class="rule-dot ${rule.passed ? "rule-pass" : "rule-fail"}"></i>
            <span>${rule.title}</span>
          </span>
          <code>${rule.passed ? "符合" : "未達"} ${isOpen ? "▾" : "▸"}</code>
        </button>
        <div class="rule-body ${isOpen ? "" : "hidden"}">
          <div><strong>規則代碼：</strong><code>${rule.rule_id}</code></div>
          <div style="margin-top:4px;"><strong>評估依據：</strong>${rule.basis}</div>
        </div>
      `;
      item.querySelector(".rule-trigger").addEventListener("click", () => {
        if (expandedRules.has(rule.rule_id)) {
          expandedRules.delete(rule.rule_id);
        } else {
          expandedRules.add(rule.rule_id);
        }
        renderAll();
      });
      rulesList.appendChild(item);
    });

    const toggleAllBtn = $("btn-toggle-all-rules");
    const allExpanded = es.evaluated_rule_refs.every((r) => expandedRules.has(r.rule_id));
    toggleAllBtn.textContent = allExpanded ? "全部收合" : "全部展開";

    const pt = sc.profit_taking;
    const ptTone =
      pt.signal_state === "TRIGGERED" ? "amber" : pt.signal_state === "SUSPENDED_STALE_DATA" ? "rose" : "neutral";
    setBadge($("exit-state-badge"), `${pt.signal_state_zh} · ${pt.signal_state}`, ptTone);
    $("exit-summary").textContent = pt.summary;
    $("entry-disclosure").textContent = es.limitations_disclosure;

    // 4. Opportunity Signals
    const opp = sc.opportunity;
    setBadge($("opp-active-badge"), opp.is_active ? "訊號觸發 · ACTIVE" : "未觸發 · INACTIVE", opp.is_active ? "amber" : "neutral");
    $("opp-type-zh").textContent = opp.opportunity_type_zh;
    $("opp-type").textContent = opp.opportunity_type;
    $("opp-count").textContent = String(opp.historical_precedent_count);
    $("opp-title").textContent = opp.title;
    $("opp-context-note").textContent = opp.historical_context_summary.note;
    $("opp-conditions").innerHTML = opp.applicability_conditions.map((c) => `<li>${c}</li>`).join("");
    $("opp-limitations").innerHTML = opp.research_limitations.map((l) => `<li>${l}</li>`).join("");
    $("opp-lineage").innerHTML = `
      <span>機會事件：<code>${opp.opportunity_id}</code></span>
      <span>觀察窗格：<code>${opp.historical_context_summary.observation_window}</code></span>
      <span>上游指標：<code>${opp.source_indicator_id}</code></span>
    `;

    // 5. Decision Intelligence & Kopitiam Commentary
    const rep = sc.decision_report;
    const kopi = rep.kopitiam_commentary;
    const ai = rep.ai_explanation;

    $("di-report-type").textContent = `${rep.report_type_zh} · ${rep.report_id}`;
    const gateOk =
      ai.validation_gate_result.schema_valid &&
      ai.validation_gate_result.all_claims_traceable &&
      !ai.validation_gate_result.overwrote_official_facts;
    setBadge($("di-gate-status"), gateOk ? "事實校驗通過" : "閘門阻斷異常", gateOk ? "sage" : "rose");

    $("kopi-environment").textContent = kopi.environment;
    $("kopi-signals").textContent = kopi.key_signals;
    $("kopi-buffett").textContent = kopi.buffett_mumble;
    $("kopi-watch").textContent = kopi.watch_next;

    const facts = [
      { id: ov.record_id, label: "正規化市場資料 (Normalized)", val: `收盤 ${fmtNum(ov.close_value)} ／ 成交量 ${ov.volume === null ? "未收錄" : ov.volume}` },
      { id: dq.quality_check_id, label: "資料品質狀態 (Data Quality)", val: `${dq.status_zh} (${dq.staleness_seconds.toLocaleString()}s)` },
      { id: ind.indicator_snapshot_id, label: "量化衍生指標 (Indicators)", val: `短期乖離 ${fmtPct(ind.metrics.dist_short)} ／ 分位 ${(ind.metrics.historical_percentile * 100).toFixed(1)}%` },
      { id: ph.phase_event_id, label: "市場階段判定 (Market Phase)", val: `${ph.phase_label} (${ph.risk_regime_zh})` },
      { id: es.signal_id, label: "進場策略訊號 (Entry Signal)", val: `${es.signal_state_zh} (met=${es.condition_met})` },
      { id: opp.opportunity_id, label: "歷史機會訊號 (Opportunity)", val: `${opp.opportunity_type_zh} (active=${opp.is_active})` }
    ];

    $("di-facts-list").innerHTML = facts
      .map(
        (f) => `
        <div class="fact-row" data-fact-id="${f.id}">
          <div>
            <strong>${f.label}</strong><br />
            <code>${f.id}</code>
          </div>
          <span class="tabular">${f.val}</span>
        </div>
      `
      )
      .join("");

    // Anomalies
    const anomBox = $("di-anomalies-box");
    if (ai.detected_anomalies && ai.detected_anomalies.length > 0) {
      anomBox.classList.remove("hidden");
      anomBox.innerHTML = ai.detected_anomalies
        .map(
          (a) => `
          <div>
            <strong>【異常警示 · ${a.severity} · ${a.anomaly_id}】</strong> ${a.description}
            <div style="margin-top:6px;">處置狀態：<code>${a.action_taken}</code> ｜ 追溯來源：<code>${a.source_fact_id}</code></div>
          </div>
        `
        )
        .join("");
    } else {
      anomBox.classList.add("hidden");
    }

    const claimsList = $("di-claims-list");
    claimsList.innerHTML = "";
    ai.fact_claims.forEach((clm) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "claim-btn";
      btn.innerHTML = `
        <div class="claim-top">
          <code>${clm.claim_id}</code>
          <span>追溯事實 ➔ <code>${clm.source_fact_id}</code> (${clm.cited_field})</span>
        </div>
        <div class="claim-text">${clm.claim_text}</div>
      `;
      btn.addEventListener("click", () => {
        document.querySelectorAll(".claim-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        highlightFactSource(clm.source_fact_id, clm.target_panel);
      });
      claimsList.appendChild(btn);
    });

    const g = ai.validation_gate_result;
    $("di-gate-checks").innerHTML = `
      <span class="gate-chip">合約格式通過: ${g.schema_valid}</span>
      <span class="gate-chip">全數主張可溯源: ${g.all_claims_traceable}</span>
      <span class="gate-chip">數值交叉校驗: ${g.numeric_cross_check_passed}</span>
      <span class="gate-chip">未覆蓋正式數值: ${!g.overwrote_official_facts}</span>
    `;

    $("contract-json-view").textContent = JSON.stringify(sc, null, 2);
  }

  $("btn-toggle-all-rules").addEventListener("click", () => {
    const sc = scenarios[activeScenarioId];
    const allExpanded = sc.entry_strategy.evaluated_rule_refs.every((r) => expandedRules.has(r.rule_id));
    if (allExpanded) {
      expandedRules.clear();
    } else {
      sc.entry_strategy.evaluated_rule_refs.forEach((r) => expandedRules.add(r.rule_id));
    }
    renderAll();
  });

  const openModal = () => $("contract-modal").classList.remove("hidden");
  const closeModal = () => $("contract-modal").classList.add("hidden");
  $("btn-open-contract").addEventListener("click", openModal);
  $("btn-close-contract").addEventListener("click", closeModal);
  $("modal-backdrop").addEventListener("click", closeModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  renderAll();
})();
