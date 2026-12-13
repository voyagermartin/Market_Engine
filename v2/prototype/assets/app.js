(function () {
  const EXPECTED_DATA_VERSION = "data-v1.0.0";
  const EXPECTED_CALC_VERSION = "quant-lib-v0.1.0";

  const scenarios = window.ME2_MOCK_SCENARIOS || {};
  const scenarioKeys = Object.keys(scenarios);
  const registryApi = window.ME2_CAPABILITY_REGISTRY || null;
  const calendarApi = window.ME2_TWSE_CALENDAR || null;
  const briefingSchemaApi = window.ME2_BRIEFING_SCHEMA || null;

  let dataMode = "LIVE";
  let liveSnapshotBase = null;
  let liveLoadError = null;
  let simulateLiveStale = false;
  let latestLiveEngineFreshness = null;
  let briefingIndex = [];
  let activeBriefingReport = null;
  let activeScenarioId = scenarioKeys[0] || "neutral";
  let expandedRules = new Set();

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function validateLiveSnapshot(snap) {
    if (!snap || typeof snap !== "object") {
      return { ok: false, reason: "SNAPSHOT_EMPTY_OR_INVALID_JSON" };
    }
    if (snap.data_mode !== "LIVE") {
      return { ok: false, reason: `INVALID_DATA_MODE (${snap.data_mode})` };
    }
    if (!snap.data_quality || typeof snap.data_quality.status_code !== "string") {
      return { ok: false, reason: "MISSING_DATA_QUALITY_STATUS" };
    }
    if (!snap.market_overview || typeof snap.market_overview.close_value !== "number" || !Number.isFinite(snap.market_overview.close_value) || snap.market_overview.close_value <= 0) {
      return { ok: false, reason: "INVALID_OR_MISSING_CLOSE_VALUE" };
    }
    if (snap.market_overview.data_version !== EXPECTED_DATA_VERSION) {
      return { ok: false, reason: `DATA_VERSION_MISMATCH (got ${snap.market_overview.data_version}, expected ${EXPECTED_DATA_VERSION})` };
    }
    if (!snap.indicators || snap.indicators.calc_version !== EXPECTED_CALC_VERSION) {
      return { ok: false, reason: `CALC_VERSION_MISMATCH (got ${snap.indicators?.calc_version}, expected ${EXPECTED_CALC_VERSION})` };
    }
    return { ok: true, reason: null };
  }

  async function fetchLiveSnapshot() {
    const isLocalServer = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
    const endpoint = isLocalServer
      ? `./api/live/twii?t=${Date.now()}`
      : `./live-data/twii_live_snapshot.json?t=${Date.now()}`;
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) {
        liveSnapshotBase = null;
        liveLoadError = `無法讀取即時快照（HTTP ${res.status} — SNAPSHOT_NOT_FOUND）`;
        renderAll();
        return;
      }
      let parsed;
      try {
        parsed = await res.json();
      } catch (parseErr) {
        liveSnapshotBase = null;
        liveLoadError = `即時快照 JSON 損毀無法解析（${parseErr.message}）`;
        renderAll();
        return;
      }
      const check = validateLiveSnapshot(parsed);
      if (!check.ok) {
        liveSnapshotBase = null;
        liveLoadError = `即時快照合約／版本驗證失敗：${check.reason}`;
        renderAll();
        return;
      }
      liveSnapshotBase = parsed;
      liveLoadError = null;
      renderAll();
    } catch (netErr) {
      liveSnapshotBase = null;
      liveLoadError = `無法連線至本地快照端點（${netErr.message}）`;
      renderAll();
    }
  }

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
    const allVals = points
      .flatMap((p) => [p.close, p.ma_short, p.ma_long])
      .filter((v) => typeof v === "number" && Number.isFinite(v));
    if (allVals.length === 0) {
      svg.innerHTML = "";
      return;
    }
    const minV = Math.min(...allVals) * 0.992;
    const maxV = Math.max(...allVals) * 1.008;
    const range = maxV - minV || 1;

    const toX = (i) => padX + (i / (points.length - 1)) * (W - padX * 2);
    const toY = (v) => H - padY - ((v - minV) / range) * (H - padY * 2);

    const buildPath = (key) => {
      let d = "";
      points.forEach((p, i) => {
        if (typeof p[key] === "number" && Number.isFinite(p[key])) {
          d += `${d === "" ? "M" : "L"}${toX(i).toFixed(1)},${toY(p[key]).toFixed(1)} `;
        }
      });
      return d.trim();
    };

    const step = points.length > 10 ? Math.ceil(points.length / 8) : 1;
    const dots = points
      .map((p, i) =>
        i % step === 0 || i === points.length - 1
          ? `<circle cx="${toX(i).toFixed(1)}" cy="${toY(p.close).toFixed(1)}" r="3.2" fill="#ecc186" />`
          : ""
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
      if (panel && !panel.classList.contains("hidden")) {
        panel.classList.add("highlight-pulse");
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
    const factRow = document.querySelector(`.fact-row[data-fact-id="${factId}"]`);
    if (factRow) {
      factRow.classList.add("fact-highlighted");
    }
  }

  function applyRegistryVisibility(registry) {
    const m = registry.modules;
    const map = [
      ["card-overview", m.market_overview],
      ["card-phase", m.market_phase],
      ["card-entry", m.entry_strategy],
      ["card-opportunity", m.opportunity_signals],
      ["card-decision", m.decision_intelligence]
    ];

    map.forEach(([cardId, mod]) => {
      const el = $(cardId);
      if (!el) return;
      if (mod && mod.visible) {
        el.classList.remove("hidden");
      } else {
        el.classList.add("hidden");
      }
    });

    // Expand Market Overview to full width when Market Phase is hidden (NOT_CONFIGURED)
    const ovCard = $("card-overview");
    if (ovCard) {
      ovCard.classList.toggle("card-full-live", !(m.market_phase && m.market_phase.visible));
    }

    // Render transparent Capability Registry status bar
    $("registry-signal-guard").textContent = registry.can_emit_formal_signals
      ? "正式策略訊號：允許產出（依賴皆 ACTIVE）"
      : "正式策略訊號：已阻斷（上游模組尚未全部 ACTIVE 或資料過期）";

    const stateZh = {
      ACTIVE: "運作中 (ACTIVE)",
      PARTIAL: "部分可用 (PARTIAL)",
      STALE: "資料過期 (STALE)",
      ERROR: "異常錯誤 (ERROR)",
      CONNECTING: "建置中 (CONNECTING)",
      NOT_CONFIGURED: "尚未建置・已隱藏"
    };

    $("registry-chips").innerHTML = Object.values(m)
      .map(
        (mod) =>
          `<span class="reg-chip reg-${mod.state}" title="${mod.reason}"><strong>${mod.name}</strong>：${stateZh[mod.state] || mod.state}</span>`
      )
      .join("");
  }

  function renderLiveMode() {
    const banner = $("mode-banner");
    banner.classList.add("banner-live");
    $("mode-pill").textContent = "LIVE 真實資料 • TWSE 官方行情";
    $("mode-text").textContent =
      "目前為真實資料模式（TWII Vertical Slice）：僅顯示已通過品質閘門的真實官方指標，尚未建置之模組已依 Capability Registry 自動隱藏，絕不顯示假數字。";

    $("btn-mode-live").classList.add("active");
    $("btn-mode-mock").classList.remove("active");
    $("live-controls").classList.remove("hidden");
    $("mock-controls").classList.add("hidden");
    $("btn-live-normal").classList.toggle("active", !simulateLiveStale);
    $("btn-live-stale-sim").classList.toggle("active", simulateLiveStale);

    // Clone live snapshot so stale test toggle / runtime freshness guard never mutates base data
    const snap = liveSnapshotBase ? JSON.parse(JSON.stringify(liveSnapshotBase)) : null;

    // Phase B: Independent Client-Side Data Freshness Guard (Asia/Taipei + TWSE Calendar)
    // NEVER blindly trust snapshot-time FRESH_VALID as live freshness.
    let liveFreshness = null;
    if (snap) {
      const nowIso = window.__ME2_TEST_NOW_ISO__ || new Date().toISOString();
      if (calendarApi && typeof calendarApi.evaluateClientFreshness === "function") {
        liveFreshness = calendarApi.evaluateClientFreshness(snap, nowIso);
      } else {
        // Calendar unavailable -> NEVER default to FRESH
        liveFreshness = {
          live_freshness_status: "UNKNOWN",
          effective_quality_code: "CALENDAR_COVERAGE_UNKNOWN",
          snapshot_quality_code: snap.data_quality ? snap.data_quality.status_code : "UNKNOWN",
          expected_trading_date: null,
          actual_observation_date: snap.market_overview ? snap.market_overview.observation_date : null,
          last_updated_at: snap.generated_at || null,
          checked_at: nowIso,
          staleness_seconds: snap.data_quality ? snap.data_quality.staleness_seconds : null,
          calendar_context: "CALENDAR_MODULE_UNAVAILABLE",
          freshness_reason: "前端交易日曆模組未載入，無法可靠判定應有交易日，安全降級為 UNKNOWN（絕不默認 FRESH）",
          block_formal_signals: true
        };
      }

      // Apply runtime freshness evaluation over snapshot-time quality
      snap.data_quality.snapshot_quality_code = liveFreshness.snapshot_quality_code;
      snap.data_quality.live_freshness_status = liveFreshness.live_freshness_status;
      snap.data_quality.status_code = liveFreshness.effective_quality_code;
      snap.data_quality.expected_trading_date = liveFreshness.expected_trading_date;
      snap.data_quality.checked_at = liveFreshness.checked_at;
      if (liveFreshness.staleness_seconds !== null) {
        snap.data_quality.staleness_seconds = liveFreshness.staleness_seconds;
      }
      snap.data_quality.freshness_reason = liveFreshness.freshness_reason;
      if (liveFreshness.live_freshness_status !== "FRESH") {
        const guards = Array.isArray(snap.data_quality.failed_guards) ? snap.data_quality.failed_guards : [];
        if (!guards.includes("CLIENT_FRESHNESS_GUARD")) guards.push("CLIENT_FRESHNESS_GUARD");
        snap.data_quality.failed_guards = guards;
        snap.data_quality.degradation_action = "SUSPEND_STRATEGY_SIGNALS";
        if (snap.market_phase) {
          snap.market_phase.data_quality_status = liveFreshness.effective_quality_code;
          snap.market_phase.phase_code = "INDETERMINATE";
          snap.market_phase.phase_label = "無法判定";
          snap.market_phase.indeterminate_reason = `CLIENT_FRESHNESS_${liveFreshness.live_freshness_status}`;
          snap.market_phase.pending_transition = null;
        }
      }
    }

    if (snap && simulateLiveStale) {
      snap.data_quality.live_freshness_status = "STALE";
      snap.data_quality.status_code = "STALE_DATA";
      snap.data_quality.staleness_seconds = 432000;
      snap.data_quality.failed_guards = ["CLOSING_FRESHNESS_GUARD", "SIMULATED_STALE_TEST"];
      snap.data_quality.degradation_action = "SUSPEND_STRATEGY_SIGNALS";
      snap.data_quality.freshness_reason = "手動觸發過期警告模擬測試 (SIMULATED_STALE_TEST)";
      if (snap.market_phase) {
        snap.market_phase.data_quality_status = "STALE_DATA";
        snap.market_phase.phase_code = "INDETERMINATE";
        snap.market_phase.phase_label = "無法判定";
        snap.market_phase.indeterminate_reason = "UPSTREAM_DATA_QUALITY_STALE_DATA";
        snap.market_phase.pending_transition = null;
      }
    }

    if (liveLoadError || !snap || !snap.market_overview) {
      latestLiveEngineFreshness = {
        live_freshness_status: "ERROR",
        reason: liveLoadError || "TWII 快照無法讀取"
      };
    } else {
      latestLiveEngineFreshness = {
        live_freshness_status: snap.data_quality.live_freshness_status || "FRESH",
        reason: snap.data_quality.freshness_reason || ""
      };
    }

    const registry = registryApi
      ? registryApi.buildCapabilityRegistry({
          dataMode: "LIVE",
          twiiQualityStatus: snap ? snap.data_quality : null,
          twiiIndicators: snap ? snap.indicators : null,
          twiiMarketPhase: snap && snap.market_phase !== undefined ? snap.market_phase : undefined
        })
      : snap.capability_registry;

    applyRegistryVisibility(registry);

    if (liveLoadError || !snap || !snap.market_overview) {
      const errMsg = liveLoadError || "尚未載入有效的 TWII 官方快照，請先執行 node v2/scripts/run_twii_pipeline.js。";
      const errRegistry = registryApi
        ? registryApi.buildCapabilityRegistry({
            dataMode: "LIVE",
            twiiQualityStatus: { status_code: "SOURCE_OUTAGE", staleness_seconds: null },
            twiiIndicators: null
          })
        : null;
      if (errRegistry) applyRegistryVisibility(errRegistry);

      $("header-meta").textContent = "資料模式：LIVE 真實官方資料 ｜ 狀態：資料異常（ERROR）— 絕不回退假數字";
      $("stale-alert-banner").classList.remove("hidden");
      $("stale-alert-banner").innerHTML = `
        <strong>【真實資料異常 · ERROR】</strong>${errMsg}
        <br />依 2.0 工程規範：系統嚴禁回退使用模擬數字或假數值，正式策略訊號已全面阻斷。
      `;
      setBadge($("quality-badge"), "資料異常 · ERROR", "rose");
      $("ov-instrument").textContent = "台灣加權指數 (TWII) — 資料異常";
      $("ov-close").textContent = "—";
      $("ov-change").textContent = "—";
      $("ov-change").className = "price-change tabular change-flat";
      $("ov-asof").textContent = "無法取得";
      $("ov-volume").textContent = "—";
      $("ov-chart").innerHTML = "";
      $("ind-dist-short").textContent = "—";
      $("ind-ma-short").textContent = "MA60：—";
      $("ind-dist-long").textContent = "—";
      $("ind-ma-long").textContent = "MA240：—";
      $("ind-percentile").textContent = "—";
      $("ind-percentile-fill").style.width = "0%";
      $("dq-staleness").textContent = "—";
      $("dq-checked-at").textContent = "檢驗失敗";
      $("ov-lineage").innerHTML = `<span>錯誤狀態：<code>${errMsg}</code></span>`;
      $("contract-json-view").textContent = JSON.stringify({ data_mode: "LIVE", error: errMsg, capability_registry: errRegistry }, null, 2);
      return;
    }

    const ov = snap.market_overview;
    const dq = snap.data_quality;
    const ind = snap.indicators;

    $("header-meta").textContent =
      `資料模式：LIVE 真實官方資料 ｜ 來源：${snap.source.provider} ｜ 最新交易日：${ov.observation_date} ｜ 套件：${ov.calc_version}`;

    const staleBanner = $("stale-alert-banner");
    const liveFreshTag = dq.live_freshness_status || (dq.status_code === "FRESH_VALID" ? "FRESH" : "STALE");
    if (dq.status_code !== "FRESH_VALID") {
      staleBanner.classList.remove("hidden");
      staleBanner.innerHTML = `
        <strong>【即時資料新鮮度警示 · ${liveFreshTag} (${dq.status_code})】</strong>
        ${dq.freshness_reason || "資料尚未更新至最新應有交易日"}。
        最近應有交易日：<code>${dq.expected_trading_date || "無法判定"}</code> ｜ 實際資料觀測日：<code>${ov.observation_date}</code> ｜ 最後更新：<code>${snap.generated_at || "—"}</code>。
        <br />依規範：保留原始數值供診斷並明確標示過期／未知狀態，正式階段降級為 <code>INDETERMINATE</code>，全面阻斷正式策略訊號，絕不回退 MOCK。
      `;
    } else {
      staleBanner.classList.add("hidden");
    }

    const isFresh = dq.status_code === "FRESH_VALID";
    setBadge(
      $("quality-badge"),
      isFresh ? `即時新鮮 · ${liveFreshTag} (FRESH_VALID)` : `新鮮度警示 · ${liveFreshTag} (${dq.status_code})`,
      isFresh ? "sage" : "rose"
    );

    $("ov-instrument").textContent = `${ov.instrument_name} (${ov.instrument_id})`;
    $("ov-close").textContent = fmtNum(ov.close_value);
    const chEl = $("ov-change");
    chEl.textContent = ov.daily_change_ratio === null ? "無資料" : fmtPct(ov.daily_change_ratio);
    chEl.className = `price-change tabular ${
      ov.daily_change_ratio === null ? "change-flat" : ov.daily_change_ratio >= 0 ? "change-up" : "change-down"
    }`;
    $("ov-asof").textContent = ov.as_of_time;
    $("ov-volume").textContent = ov.volume === null ? "未收錄 (MI_5MINS_HIST 無量能欄位，絕不猜測)" : ov.volume.toLocaleString();
    renderChart(ov.series_points);

    $("ind-dist-short").textContent = fmtPct(ind.metrics.dist_short);
    $("ind-ma-short").textContent = `MA${ind.metrics.ma_short_window_days}：${fmtNum(ind.metrics.ma_short)}`;
    $("ind-dist-long").textContent = fmtPct(ind.metrics.dist_long);
    $("ind-ma-long").textContent = `MA${ind.metrics.ma_long_window_days}：${fmtNum(ind.metrics.ma_long)}`;
    const pctVal = ind.metrics.historical_percentile;
    $("ind-percentile").textContent = pctVal === null ? "無資料" : `${(pctVal * 100).toFixed(1)}%`;
    $("ind-percentile-fill").style.width = `${pctVal === null ? 0 : Math.min(100, Math.max(0, pctVal * 100))}%`;

    $("dq-staleness").textContent = `${dq.staleness_seconds.toLocaleString()} 秒`;
    $("dq-checked-at").textContent = `檢驗時間 (UTC)：${dq.checked_at}`;
    $("ov-lineage").innerHTML = `
      <span>官方來源：<code>${snap.source.source_id}</code></span>
      <span>應有交易日：<code>${dq.expected_trading_date || "未知"}</code></span>
      <span>實際觀測日：<code>${ov.observation_date}</code></span>
      <span>最後成功更新：<code>${snap.generated_at || "—"}</code></span>
      <span>即時新鮮度：<code>${liveFreshTag}</code>（快照產出態：<code>${dq.snapshot_quality_code || dq.status_code}</code>）</span>
      <span>量化快照：<code>${ind.indicator_snapshot_id}</code></span>
      <span>真實交易日樣本：<code>${ind.window_sample_count} 日</code></span>
      <span>SHA-256：<code>${(snap.source.latest_payload_sha256 || "").slice(0, 12)}...</code></span>
    `;

    // 2. Market Phase Engine v0.1 (LIVE)
    if (snap.market_phase) {
      const ph = snap.market_phase;
      const isIndet = ph.phase_code === "INDETERMINATE";
      const phaseTone =
        ph.phase_code === "BULL"
          ? "sage"
          : ph.phase_code === "RECOVERY"
          ? "sage"
          : ph.phase_code === "CORRECTION"
          ? "amber"
          : "rose";

      setBadge(
        $("phase-risk-badge"),
        isIndet ? "無法判定 · INDETERMINATE" : "risk_regime 未定案 · INDETERMINATE",
        isIndet ? "rose" : "amber"
      );

      $("phase-code").textContent = ph.phase_code;
      $("phase-label").textContent = `${ph.phase_label}（TWII 市場階段 v0.1）`;

      const prevText = ph.previous_phase_code
        ? `${ph.previous_phase_label || ph.previous_phase_code} (${ph.previous_phase_code})`
        : "首次判定 (null)";
      const changeText = ph.phase_changed
        ? "今日發生轉換"
        : `維持不變（連續 ${ph.days_in_current_phase || 1} 交易日）`;
      const pendingText = ph.pending_transition
        ? ` ｜ 待確認轉換：${ph.pending_transition.candidate_phase} (${ph.pending_transition.consecutive_days}/${ph.pending_transition.required_days} 日)`
        : "";
      $("phase-transition").textContent = `前一階段：${prevText} ➔ 今日：${ph.phase_label}（${changeText}）${pendingText}`;

      const livePhases = [
        { code: "BEAR", label: "空頭趨勢" },
        { code: "CORRECTION", label: "修正階段" },
        { code: "RECOVERY", label: "復甦階段" },
        { code: "BULL", label: "多頭趨勢" },
        { code: "INDETERMINATE", label: "無法判定" }
      ];
      $("phase-spectrum-track").innerHTML = livePhases
        .map(
          (item) =>
            `<div class="spectrum-step${item.code === ph.phase_code ? " active" : ""}" data-phase="${item.code}"><span>${item.code}</span><small>${item.label}</small></div>`
        )
        .join("");

      const specNote = document.querySelector("#card-phase .spectrum-note");
      if (specNote) {
        specNote.textContent = `PO 核准規則：A+ 對稱完整版（±1.0% 遲滯 / K=3 確認 / K_exit=3），版本 ${ph.threshold_config_version}。`;
      }

      const sm = ph.supporting_metrics || {};
      const recentTransHtml =
        Array.isArray(ph.recent_transitions) && ph.recent_transitions.length > 0
          ? ph.recent_transitions
              .slice(-3)
              .reverse()
              .map((t) => `${t.date}: ${t.from_phase}→${t.to_phase}`)
              .join("；")
          : "觀察區間內尚無轉換";

      $("phase-meta-list").innerHTML = `
        <div class="kv-item"><span>觀測日期 (observation_date)</span><code>${ph.observation_date || "—"}</code></div>
        <div class="kv-item"><span>階段規則版本 (threshold_config)</span><code>${ph.threshold_config_version}</code></div>
        <div class="kv-item"><span>階段事件代碼 (phase_event_id)</span><code>${ph.phase_event_id}</code></div>
        <div class="kv-item"><span>上游指標快照 (source_indicator_id)</span><code>${ph.source_indicator_id || "—"}</code></div>
        <div class="kv-item"><span>判定依據指標 (TWII)</span><code>MA_Spread ${fmtPct(sm.ma_spread)} ｜ Dist60 ${fmtPct(sm.dist_short)} ｜ Dist240 ${fmtPct(sm.dist_long)}</code></div>
        <div class="kv-item"><span>資料品質狀態 (data_quality)</span><code>${ph.data_quality_status}${ph.indeterminate_reason ? ` (${ph.indeterminate_reason})` : ""}</code></div>
        <div class="kv-item"><span>最近轉換紀錄</span><code>${recentTransHtml}</code></div>
        <div class="kv-item"><span>risk_regime 契約揭露</span><code>${ph.risk_regime}（未定案・另案處理，絕不捏造）</code></div>
      `;
    }

    $("contract-json-view").textContent = JSON.stringify({ ...snap, capability_registry: registry }, null, 2);
  }

  function renderMockMode() {
    const banner = $("mode-banner");
    banner.classList.remove("banner-live");
    $("mode-pill").textContent = "MOCK 模擬測試模式 • 非真實行情";
    $("mode-text").textContent =
      "目前為模擬測試模式（保留 4 組 Kopitiam 情境供介面與邊界測試），所有數字均為示範資料，非真實報價。";

    $("btn-mode-live").classList.remove("active");
    $("btn-mode-mock").classList.add("active");
    $("live-controls").classList.add("hidden");
    $("mock-controls").classList.remove("hidden");

    const sc = scenarios[activeScenarioId];
    if (!sc) return;

    const registry = registryApi
      ? registryApi.buildCapabilityRegistry({
          dataMode: "MOCK",
          twiiQualityStatus: sc.data_quality,
          twiiIndicators: sc.indicators
        })
      : null;
    if (registry) applyRegistryVisibility(registry);

    renderSwitcher();

    $("header-meta").textContent =
      `資料模式：MOCK 模擬測試 ｜ 情境：${sc.label} ｜ 基準截點：${sc.market_overview.as_of_time} ｜ 套件：${sc.indicators.calc_version}`;

    const staleBanner = $("stale-alert-banner");
    if (sc.data_quality.status_code !== "FRESH_VALID") {
      staleBanner.classList.remove("hidden");
      staleBanner.innerHTML = `
        <strong>【模擬降級警示 · ${sc.data_quality.status_code}】</strong>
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

    $("phase-spectrum-track").innerHTML = `
      <div class="spectrum-step${ph.phase_index === 1 ? " active" : ""}" data-tier="1"><span>T1</span><small>極度恐慌</small></div>
      <div class="spectrum-step${ph.phase_index === 2 ? " active" : ""}" data-tier="2"><span>T2</span><small>恐慌</small></div>
      <div class="spectrum-step${ph.phase_index === 3 ? " active" : ""}" data-tier="3"><span>T3</span><small>中性</small></div>
      <div class="spectrum-step${ph.phase_index === 4 ? " active" : ""}" data-tier="4"><span>T4</span><small>過熱</small></div>
      <div class="spectrum-step${ph.phase_index === 5 ? " active" : ""}" data-tier="5"><span>T5</span><small>狂熱</small></div>
    `;
    const mockSpecNote = document.querySelector("#card-phase .spectrum-note");
    if (mockSpecNote) {
      mockSpecNote.textContent = "註：T1～T5 為 MOCK 模擬示範階段，非真實市場階段輸出。";
    }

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
        if (expandedRules.has(rule.rule_id)) expandedRules.delete(rule.rule_id);
        else expandedRules.add(rule.rule_id);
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

  function renderBriefingList(ulId, items) {
    const ul = $(ulId);
    if (!ul) return;
    if (!Array.isArray(items) || items.length === 0) {
      ul.innerHTML = "<li>目前無紀錄</li>";
      return;
    }
    ul.innerHTML = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  }

  function statusToneForData(status) {
    if (status === "FRESH") return "sage";
    if (status === "STALE" || status === "INCOMPLETE") return "amber";
    return "crimson";
  }

  function renderBriefingReport(report = activeBriefingReport, liveEngineFreshness = latestLiveEngineFreshness) {
    if (!$("ai-daily-briefing")) return;

    const freshness = briefingSchemaApi
      ? briefingSchemaApi.resolveBriefingFreshness(report, liveEngineFreshness)
      : {
          status: report ? report.engine_data_status || "UNAVAILABLE" : "UNAVAILABLE",
          label: report ? `${report.engine_data_status || "UNAVAILABLE"}` : "UNAVAILABLE",
          tone: statusToneForData(report ? report.engine_data_status : "UNAVAILABLE"),
          reason: report ? "" : "尚未載入有效 AI Daily Briefing 報告。",
          has_delay_or_gap: !report || report.engine_data_status !== "FRESH"
        };

    const badgeEl = $("briefing-freshness-badge");
    if (badgeEl) setBadge(badgeEl, freshness.label, freshness.tone);

    const noticeEl = $("briefing-freshness-notice");
    if (noticeEl) {
      if (freshness.has_delay_or_gap || freshness.status !== "FRESH") {
        noticeEl.className = `briefing-freshness-notice tone-${freshness.tone}`;
        noticeEl.textContent = `【資料新鮮度誠實揭露 · ${freshness.status}】${freshness.reason}`;
      } else {
        noticeEl.className = "briefing-freshness-notice tone-sage";
        noticeEl.textContent = `【資料新鮮度確認 · FRESH】${freshness.reason}`;
      }
    }

    const engineLatestObsDate =
      liveSnapshotBase && liveSnapshotBase.market_overview
        ? liveSnapshotBase.market_overview.observation_date || null
        : null;

    if (!report || !report.report_sections) {
      if ($("briefing-title")) $("briefing-title").textContent = "目前尚無可顯示的每日研究簡報（UNAVAILABLE）";
      if ($("briefing-report-date")) $("briefing-report-date").textContent = "—";
      if ($("briefing-obs-date")) $("briefing-obs-date").textContent = "—";
      if ($("briefing-engine-latest-date")) $("briefing-engine-latest-date").textContent = engineLatestObsDate || "—";
      if ($("briefing-generated-at")) $("briefing-generated-at").textContent = "—";
      if ($("briefing-historical-pill")) $("briefing-historical-pill").classList.add("hidden");
      if ($("briefing-date-mismatch-notice")) $("briefing-date-mismatch-notice").classList.add("hidden");
      if ($("briefing-h-sec1")) $("briefing-h-sec1").textContent = "今日行動指引";
      if ($("briefing-s1-conclusion")) $("briefing-s1-conclusion").textContent = "目前無法讀取有效報告資料，暫無法做出可靠判斷；長期定期定額依紀律維持執行。";
      if ($("briefing-dca-statement")) $("briefing-dca-statement").textContent = "持續執行，絕不停止。";
      if ($("briefing-dca-note")) $("briefing-dca-note").textContent = "定期定額不受資料狀態或市場波動影響。";
      if ($("briefing-s1-opp-badge")) setBadge($("briefing-s1-opp-badge"), "UNDETERMINED · 無法判斷", "crimson");
      if ($("briefing-s1-opp-brief")) $("briefing-s1-opp-brief").textContent = "因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。";
      if ($("briefing-s1-signal")) $("briefing-s1-signal").textContent = "目前無法取得市場資料。";
      renderBriefingList("briefing-s1-dont", [
        "不追高。",
        "因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。",
        "不因資料中斷或市場恐慌而停止定期定額。"
      ]);
      if ($("briefing-opp-badge")) setBadge($("briefing-opp-badge"), "UNDETERMINED · 無法判斷", "crimson");
      if ($("briefing-opp-status")) $("briefing-opp-status").textContent = "因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。";
      if ($("briefing-opp-tsm")) $("briefing-opp-tsm").textContent = "無法取得";
      if ($("briefing-opp-core")) $("briefing-opp-core").textContent = "無法取得";
      if ($("briefing-opp-complete")) $("briefing-opp-complete").textContent = "無法判斷 (UNAVAILABLE)";
      if ($("briefing-opp-ladder-wrap")) $("briefing-opp-ladder-wrap").innerHTML = "";
      if ($("briefing-opp-cost-ref")) $("briefing-opp-cost-ref").textContent = "歷史平均成本參考：NT$89.47（2026-11-25 紀錄，非即時資訊）";
      if ($("briefing-s3-factors")) $("briefing-s3-factors").innerHTML = "<div class='factor-card'>目前無市場環境分析資料（UNAVAILABLE）。</div>";
      if ($("briefing-s3-scope-note")) $("briefing-s3-scope-note").textContent = "";
      renderBriefingList("briefing-s4-supporting", ["目前資料不足"]);
      renderBriefingList("briefing-s4-counter", ["目前資料不足"]);
      renderBriefingList("briefing-s4-risks", ["資料缺失期間無法做出可靠市場判斷"]);
      renderBriefingList("briefing-s4-watch", ["待資料源恢復後重新檢視"]);
      if ($("briefing-s5-summary")) $("briefing-s5-summary").textContent = "報告狀態：UNAVAILABLE";
      if ($("briefing-s5-sources-body")) $("briefing-s5-sources-body").innerHTML = "";
      if ($("briefing-s5-gaps")) $("briefing-s5-gaps").textContent = freshness.reason;
      return;
    }

    const s1 = report.report_sections.section_1_action_guidance || {};
    const s2 = report.report_sections.section_2_opportunity_watch || {};
    const s3 = report.report_sections.section_3_market_analysis || {};
    const s4 = report.report_sections.section_4_risks_and_counter_evidence || {};
    const s5 = report.report_sections.section_5_data_quality_and_sources || {};

    const latestId = briefingIndex.length > 0 ? briefingIndex[0].id : report.id;
    const isHistorical = report.report_status === "ARCHIVED" || report.id !== latestId;

    $("briefing-title").textContent = report.report_title || "AI 每日研究簡報";
    $("briefing-report-date").textContent = report.report_date || "—";
    if ($("briefing-obs-date")) $("briefing-obs-date").textContent = report.market_observation_date || "無資料";
    if ($("briefing-engine-latest-date")) $("briefing-engine-latest-date").textContent = engineLatestObsDate || "尚未載入";
    if ($("briefing-generated-at")) $("briefing-generated-at").textContent = report.generated_at || "—";

    const histPill = $("briefing-historical-pill");
    if (histPill) {
      if (isHistorical) {
        histPill.textContent = `歷史簡報 · 觀察日 ${report.market_observation_date || report.report_date}`;
        histPill.classList.remove("hidden");
      } else {
        histPill.classList.add("hidden");
      }
    }

    // Explicitly highlight date separation whenever report observation date differs from live Engine latest date
    const mismatchEl = $("briefing-date-mismatch-notice");
    if (mismatchEl) {
      if (isHistorical || (engineLatestObsDate && report.market_observation_date && report.market_observation_date !== engineLatestObsDate)) {
        const parts = [];
        if (isHistorical) {
          parts.push(`您目前正在閱讀歷史簡報（觀察日：${report.market_observation_date || report.report_date}），並非最新一期報告`);
        }
        if (engineLatestObsDate && report.market_observation_date && report.market_observation_date !== engineLatestObsDate) {
          parts.push(`本份簡報觀察日為 ${report.market_observation_date}，而下方底層市場引擎已更新至 ${engineLatestObsDate}，兩者屬於不同觀察時間，請分開判讀`);
        }
        mismatchEl.textContent = `【觀察時間區隔提示】${parts.join("；")}。`;
        mismatchEl.classList.remove("hidden");
      } else {
        mismatchEl.classList.add("hidden");
      }
    }

    // SECTION 01: 今日行動指引 (Historical reports use 當日行動指引)
    if ($("briefing-h-sec1")) {
      $("briefing-h-sec1").textContent = isHistorical
        ? `當日行動指引（歷史觀察日：${report.market_observation_date || report.report_date}）`
        : "今日行動指引";
    }
    if ($("briefing-s1-signal-label")) {
      $("briefing-s1-signal-label").textContent = isHistorical ? "當日最值得留意的市場訊號" : "今日最值得留意的市場訊號";
    }
    if ($("briefing-s1-dont-label")) {
      $("briefing-s1-dont-label").textContent = isHistorical ? "當日不應做什麼" : "今日不應做什麼";
    }
    $("briefing-s1-conclusion").textContent = s1.one_line_conclusion || report.executive_conclusion || "—";
    const dca = s1.dca || {};
    $("briefing-dca-statement").textContent = dca.discipline_statement || "持續執行，絕不停止。";
    $("briefing-dca-note").textContent = dca.note || "";

    const opp = s2.opportunity || {};
    const rawOppState = opp.trigger_status || (opp.triggered === true ? "TRIGGERED" : "UNDETERMINED");
    const actionOppState =
      s1.opportunity_action_state ||
      (briefingSchemaApi ? briefingSchemaApi.toActionOpportunityState(rawOppState) : rawOppState === "INCOMPLETE" ? "UNDETERMINED" : rawOppState);

    const s1OppBadge = $("briefing-s1-opp-badge");
    if (actionOppState === "TRIGGERED") {
      setBadge(s1OppBadge, "TRIGGERED · 已觸發", "sage");
    } else if (actionOppState === "NOT_TRIGGERED") {
      setBadge(s1OppBadge, "NOT_TRIGGERED · 未觸發", "neutral");
    } else {
      setBadge(s1OppBadge, "UNDETERMINED · 無法判斷", "amber");
    }
    $("briefing-s1-opp-brief").textContent = s1.opportunity_brief || opp.status_message || "無法判斷。";
    $("briefing-s1-signal").textContent = s1.key_signal || "—";
    renderBriefingList("briefing-s1-dont", s1.dont_do_today);

    // SECTION 02: 機會型佈局觀察
    const oppBadge = $("briefing-opp-badge");
    if (rawOppState === "TRIGGERED") {
      setBadge(oppBadge, "TRIGGERED · 已觸發", "sage");
    } else if (rawOppState === "NOT_TRIGGERED") {
      setBadge(oppBadge, "NOT_TRIGGERED · 未觸發", "neutral");
    } else if (rawOppState === "INCOMPLETE") {
      setBadge(oppBadge, "UNDETERMINED · 無法計算階梯價", "amber");
    } else {
      setBadge(oppBadge, "UNDETERMINED · 無法判斷", "amber");
    }
    $("briefing-opp-status").textContent = opp.status_message || "無法判斷。";
    $("briefing-opp-tsm").textContent =
      typeof opp.tsm_prev_close_change_pct === "number"
        ? `${opp.tsm_prev_close_change_pct > 0 ? "+" : ""}${opp.tsm_prev_close_change_pct.toFixed(2)}%（${opp.tsm_trade_date || "日期未確認"}）`
        : "資料缺失";
    $("briefing-opp-core").textContent =
      typeof opp.etf_0050_ref_close === "number"
        ? `NT$${opp.etf_0050_ref_close.toFixed(2)}（${opp.etf_0050_trade_date || "日期未確認"}）`
        : "資料缺失";
    $("briefing-opp-complete").textContent =
      rawOppState === "TRIGGERED" || rawOppState === "NOT_TRIGGERED"
        ? "完整 (COMPLETE)"
        : rawOppState === "INCOMPLETE"
          ? "缺少核心標的收盤價（無法計算階梯價）"
          : "資料或日期未確認（無法判斷）";

    const ladderWrap = $("briefing-opp-ladder-wrap");
    if (opp.triggered === true && Array.isArray(opp.ladder_prices) && opp.ladder_prices.length > 0) {
      ladderWrap.innerHTML = `
        <table class="briefing-table" aria-label="核心標的五階觀察價位表">
          <thead>
            <tr>
              <th>回檔幅度</th>
              <th>核心標的觀察價（NT$0.05 跳動單位）</th>
              <th>原始試算價</th>
            </tr>
          </thead>
          <tbody>
            ${opp.ladder_prices
              .map(
                (step) => `
                <tr>
                  <td><strong>${escapeHtml(step.label)}</strong></td>
                  <td class="tabular"><strong>NT$${Number(step.observation_price).toFixed(2)}</strong></td>
                  <td class="tabular">NT$${Number(step.raw_price).toFixed(4)}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
    } else if (rawOppState === "NOT_TRIGGERED") {
      ladderWrap.innerHTML = `<div class="briefing-gaps-box">未觸發（TSM 跌幅未達 4.00%），五階觀察價位表維持鎖定。</div>`;
    } else {
      ladderWrap.innerHTML = `<div class="briefing-gaps-box">無法判斷（缺漏項目詳見 SECTION 05），五階觀察價位表（-4% / -5% / -6% / -7% / -9.5%，NT$0.05 單位）維持鎖定。</div>`;
    }

    const costRef = opp.user_avg_cost_reference;
    $("briefing-opp-cost-ref").textContent = costRef
      ? `歷史平均成本參考：NT$${Number(costRef.price).toFixed(2)}（${costRef.as_of_date} 紀錄，${costRef.note || "非即時資訊"}）`
      : "";

    // SECTION 03: 市場環境與研究判斷
    const factorsWrap = $("briefing-s3-factors");
    const factors = Array.isArray(s3.factors) ? s3.factors : [];
    factorsWrap.innerHTML = factors
      .map((f) => {
        const tone = statusToneForData(f.data_status);
        return `
          <div class="factor-card">
            <div class="factor-head">
              <span class="factor-name">${escapeHtml(f.name)}</span>
              <span class="status-badge-sm badge-${tone}">${escapeHtml(f.data_status || "UNAVAILABLE")}</span>
            </div>
            <div class="factor-meta">交易日期：${escapeHtml(f.trade_date || "無資料")} ｜ 來源：${escapeHtml(f.source || "—")}</div>
            <div class="factor-row"><strong>已知事實：</strong>${escapeHtml(f.known_facts || "—")}</div>
            <div class="factor-row"><strong>AI 研究推論：</strong>${escapeHtml(f.ai_inference || "—")}</div>
            <div class="factor-row"><strong>對核心標的的可能影響：</strong>${escapeHtml(f.impact_on_core_etf || "—")}</div>
          </div>
        `;
      })
      .join("");
    if ($("briefing-s3-scope-note")) {
      $("briefing-s3-scope-note").textContent = s3.scope_note || "";
    }

    // SECTION 04: 風險與反向證據
    renderBriefingList("briefing-s4-supporting", s4.supporting_evidence);
    renderBriefingList("briefing-s4-counter", s4.counter_evidence);
    renderBriefingList("briefing-s4-risks", s4.market_risks);
    renderBriefingList("briefing-s4-watch", s4.watch_variables);

    // SECTION 05: 資料品質與來源 (Unified single disclosure)
    $("briefing-s5-summary").innerHTML = `
      <span>報告日期：<strong>${escapeHtml(s5.report_date || report.report_date)}</strong></span>
      <span>市場觀察日期：<strong>${escapeHtml(s5.market_observation_date || report.market_observation_date || "無資料")}</strong></span>
      <span>引擎最新資料日期：<strong>${escapeHtml(engineLatestObsDate || "尚未載入")}</strong></span>
      <span>報告產生時間：<code>${escapeHtml(s5.generated_at || report.generated_at)}</code></span>
      <span>Engine 最後更新：<code>${escapeHtml(s5.engine_last_updated_at || report.engine_last_updated_at || "無資料")}</code></span>
      <span>新鮮度狀態：<strong>${escapeHtml(freshness.status)}</strong></span>
    `;

    const sourcesBody = $("briefing-s5-sources-body");
    const sources = Array.isArray(s5.sources) ? s5.sources : report.source_metadata || [];
    sourcesBody.innerHTML = sources
      .map(
        (src) => `
        <tr>
          <td><strong>${escapeHtml(src.asset)}</strong></td>
          <td>${escapeHtml(src.provider)}</td>
          <td class="tabular">${escapeHtml(src.actual_trade_date || "無資料")}</td>
          <td><span class="status-badge-sm badge-${statusToneForData(src.status)}">${escapeHtml(src.status)}</span></td>
          <td>${escapeHtml(src.note || "—")}</td>
        </tr>`
      )
      .join("");

    const gaps = Array.isArray(s5.gaps_or_delays) ? s5.gaps_or_delays : [];
    $("briefing-s5-gaps").textContent =
      gaps.length > 0
        ? `缺漏／延遲狀態：${gaps.join("；")}`
        : "缺漏／延遲狀態：無（所有引用資料源皆已更新至最近應有交易日）。";
  }

  function sortBriefingIndexDesc(reports) {
    return [...reports]
      .filter((r) => r && r.report_status !== "DRAFT")
      .sort((a, b) => {
        if ((a.report_date || "") !== (b.report_date || "")) {
          return (a.report_date || "") < (b.report_date || "") ? 1 : -1;
        }
        if ((a.generated_at || "") !== (b.generated_at || "")) {
          return (a.generated_at || "") < (b.generated_at || "") ? 1 : -1;
        }
        return (a.id || "") < (b.id || "") ? 1 : -1;
      });
  }

  function renderBriefingHistorySelector() {
    const sel = $("briefing-history-select");
    const listWrap = $("briefing-history-list");
    if (sel) {
      if (!Array.isArray(briefingIndex) || briefingIndex.length === 0) {
        sel.innerHTML = `<option value="">無可用歷史報告</option>`;
      } else {
        sel.innerHTML = briefingIndex
          .map((item, idx) => {
            const tag = idx === 0 ? "最新" : "歷史";
            return `<option value="${escapeHtml(item.id)}">[${tag}] ${escapeHtml(item.report_date)}（觀察日 ${escapeHtml(item.market_observation_date || item.report_date)}）· ${escapeHtml(item.engine_data_status)}</option>`;
          })
          .join("");
        if (activeBriefingReport && activeBriefingReport.id) {
          sel.value = activeBriefingReport.id;
        }
      }
    }

    if (listWrap) {
      if (!Array.isArray(briefingIndex) || briefingIndex.length === 0) {
        listWrap.innerHTML = `<div class="history-empty">目前尚無歷史研究簡報紀錄。</div>`;
      } else {
        listWrap.innerHTML = briefingIndex
          .map((item, idx) => {
            const isCurrent = activeBriefingReport && activeBriefingReport.id === item.id;
            const tag = idx === 0 ? "最新報告" : "歷史報告";
            return `
              <button type="button" class="history-card${isCurrent ? " active" : ""}" data-briefing-id="${escapeHtml(item.id)}">
                <div class="history-card-top">
                  <span class="status-badge-sm badge-${idx === 0 ? "sage" : "neutral"}">${tag}</span>
                  <span class="history-card-date tabular">報告日 ${escapeHtml(item.report_date)} ｜ 觀察日 ${escapeHtml(item.market_observation_date || item.report_date)}</span>
                  <span class="status-badge-sm badge-${statusToneForData(item.engine_data_status)}">${escapeHtml(item.engine_data_status)}</span>
                </div>
                <div class="history-card-title">${escapeHtml(item.report_title)}</div>
              </button>
            `;
          })
          .join("");
        listWrap.querySelectorAll(".history-card").forEach((btn) => {
          btn.addEventListener("click", () => {
            const targetId = btn.getAttribute("data-briefing-id");
            if (targetId) {
              fetchBriefingById(targetId).then(() => {
                const topEl = $("ai-daily-briefing");
                if (topEl && topEl.scrollIntoView) topEl.scrollIntoView({ behavior: "smooth", block: "start" });
              });
            }
          });
        });
      }
    }
  }

  async function fetchBriefingById(id) {
    const isLocalServer = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
    const endpoint = isLocalServer
      ? `./api/briefings/${encodeURIComponent(id)}?t=${Date.now()}`
      : `./briefing-data/reports/${encodeURIComponent(id)}.json?t=${Date.now()}`;
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.report_sections) {
        activeBriefingReport = data;
        renderBriefingHistorySelector();
        renderBriefingReport();
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function fetchBriefingInitial() {
    const isLocalServer = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
    const listUrl = isLocalServer ? `./api/briefings?t=${Date.now()}` : `./briefing-data/index.json?t=${Date.now()}`;
    const latestUrl = isLocalServer ? `./api/briefings/latest?t=${Date.now()}` : null;
    try {
      if (latestUrl) {
        // Fire both list & latest concurrently on tick 0 so live snapshot fetch also runs in parallel
        const [listRes, latestRes] = await Promise.all([
          fetch(listUrl, { cache: "no-store" }),
          fetch(latestUrl, { cache: "no-store" })
        ]);
        if (listRes && listRes.ok) {
          const listData = await listRes.json();
          if (listData && Array.isArray(listData.reports)) {
            briefingIndex = sortBriefingIndexDesc(listData.reports);
          }
        }
        if (latestRes && latestRes.ok) {
          const latestData = await latestRes.json();
          if (latestData && latestData.report_sections) {
            activeBriefingReport = latestData;
          }
        }
      } else {
        const listRes = await fetch(listUrl, { cache: "no-store" });
        if (listRes && listRes.ok) {
          const listData = await listRes.json();
          if (listData && Array.isArray(listData.reports)) {
            briefingIndex = sortBriefingIndexDesc(listData.reports);
          }
        }
        if (briefingIndex.length > 0) {
          await fetchBriefingById(briefingIndex[0].id);
          return;
        }
      }
    } catch {
      // Gracefully keep UNAVAILABLE briefing state when briefing API is unreachable
    }
    renderBriefingHistorySelector();
    renderBriefingReport();
  }

  function renderAll() {
    if (dataMode === "LIVE") renderLiveMode();
    else renderMockMode();
    renderBriefingReport(activeBriefingReport, dataMode === "LIVE" ? latestLiveEngineFreshness : null);
  }

  // Event bindings
  $("btn-mode-live").addEventListener("click", () => {
    dataMode = "LIVE";
    renderAll();
  });
  $("btn-mode-mock").addEventListener("click", () => {
    dataMode = "MOCK";
    renderAll();
  });
  $("btn-live-normal").addEventListener("click", () => {
    simulateLiveStale = false;
    renderAll();
  });
  $("btn-live-stale-sim").addEventListener("click", () => {
    simulateLiveStale = true;
    renderAll();
  });
  const reloadBtn = $("btn-live-reload");
  if (reloadBtn) {
    reloadBtn.addEventListener("click", () => {
      simulateLiveStale = false;
      fetchLiveSnapshot();
    });
  }

  $("btn-toggle-all-rules").addEventListener("click", () => {
    const sc = scenarios[activeScenarioId];
    if (!sc) return;
    const allExpanded = sc.entry_strategy.evaluated_rule_refs.every((r) => expandedRules.has(r.rule_id));
    if (allExpanded) expandedRules.clear();
    else sc.entry_strategy.evaluated_rule_refs.forEach((r) => expandedRules.add(r.rule_id));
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

  const historySelect = $("briefing-history-select");
  if (historySelect) {
    historySelect.addEventListener("change", (e) => {
      if (e.target.value) fetchBriefingById(e.target.value);
    });
  }

  // Expose testable hooks for JSDOM E2E verification
  window.__ME2_TEST__ = {
    fetchLiveSnapshot,
    validateLiveSnapshot,
    fetchBriefingInitial,
    renderBriefingReport: (rep, engFresh) => {
      activeBriefingReport = rep;
      renderBriefingReport(rep, engFresh);
    }
  };

  // Run briefing & live TWII snapshot fetches in parallel (keeps /api/live/twii as final tick-0 fetch for E2E-2)
  Promise.allSettled([fetchBriefingInitial(), fetchLiveSnapshot()]);
})();
