/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Schema, 0050 Opportunity Ladder & Freshness Evaluator
 * Universal module (Node.js CommonJS + Browser window.ME2_BRIEFING_SCHEMA).
 *
 * Non-negotiable Investment Policy Constants:
 * - Buy-side / research only (NO sell, stop-loss, reduce, liquidate, exit signals).
 * - DCA never stops.
 * - Opportunity Deployment triggers ONLY when previous US trading day TSM close drop >= 4.00%.
 * - 0050 observation ladder levels: -4%, -5%, -6%, -7%, -9.5% from prev TW trading day 0050 close,
 *   strictly rounded to NT$0.05 tick size.
 * - No capital allocation, budget, position sizing, or cash ratio recommendations.
 */

(function (root) {
  const BRIEFING_SCHEMA_VERSION = 'briefing-v2.0.0';

  const ALLOWED_ENGINE_DATA_STATUS = Object.freeze(['FRESH', 'STALE', 'INCOMPLETE', 'UNAVAILABLE']);
  const ALLOWED_REPORT_TYPES = Object.freeze(['DAILY_BRIEFING', 'SPECIAL_BRIEFING', 'PRE_MARKET_BRIEFING']);
  const ALLOWED_REPORT_STATUS = Object.freeze(['DRAFT', 'PUBLISHED', 'ARCHIVED', 'SUPERSEDED']);
  const OPPORTUNITY_STATUS = Object.freeze({
    TRIGGERED: 'TRIGGERED',
    NOT_TRIGGERED: 'NOT_TRIGGERED',
    UNDETERMINED: 'UNDETERMINED',
    INCOMPLETE: 'INCOMPLETE'
  });
  const ACTION_OPPORTUNITY_STATES = Object.freeze({
    TRIGGERED: 'TRIGGERED',
    NOT_TRIGGERED: 'NOT_TRIGGERED',
    UNDETERMINED: 'UNDETERMINED'
  });

  const FIXED_DCA_DISCIPLINE_TEXT = '持續執行，絕不停止。';
  const FIXED_NOT_TRIGGERED_TEXT = '未觸發，不啟動機會型佈局評估。';
  const TSM_TRIGGER_DROP_PCT = 4.0;
  const OPPORTUNITY_LADDER_DROPS = Object.freeze([4, 5, 6, 7, 9.5]);
  const TW_0050_TICK_SIZE = 0.05;

  const REQUIRED_SECTIONS = Object.freeze([
    'section_1_action_guidance',
    'section_2_opportunity_watch',
    'section_3_market_analysis',
    'section_4_risks_and_counter_evidence',
    'section_5_data_quality_and_sources'
  ]);

  function toActionOpportunityState(triggerStatus) {
    if (triggerStatus === OPPORTUNITY_STATUS.TRIGGERED) return ACTION_OPPORTUNITY_STATES.TRIGGERED;
    if (triggerStatus === OPPORTUNITY_STATUS.NOT_TRIGGERED) return ACTION_OPPORTUNITY_STATES.NOT_TRIGGERED;
    return ACTION_OPPORTUNITY_STATES.UNDETERMINED;
  }

  function isIsoDate(val) {
    return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
  }

  function isIsoDateTime(val) {
    return typeof val === 'string' && !Number.isNaN(Date.parse(val));
  }

  /**
   * Rounds a price strictly to TWSE 0050 NT$0.05 tick unit.
   */
  function roundTo0050Tick(rawPrice) {
    if (typeof rawPrice !== 'number' || !Number.isFinite(rawPrice) || rawPrice <= 0) {
      return null;
    }
    const ticks = Math.round(rawPrice / TW_0050_TICK_SIZE);
    return Number((ticks * TW_0050_TICK_SIZE).toFixed(2));
  }

  /**
   * Checks whether a number conforms strictly to NT$0.05 tick size.
   */
  function isValid0050Tick(price) {
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return false;
    }
    const scaled = price / TW_0050_TICK_SIZE;
    return Math.abs(scaled - Math.round(scaled)) < 1e-7;
  }

  /**
   * Deterministic 0050 Opportunity Deployment evaluation (4-state model).
   * Strictly distinguishes:
   * - UNDETERMINED  : TSM drop missing OR TSM/0050 trade date unconfirmed -> CANNOT judge (never conflate with NOT_TRIGGERED)
   * - INCOMPLETE    : TSM valid & dated, but 0050 reference close missing -> CANNOT compute ladder prices
   * - TRIGGERED     : All inputs complete & dated AND TSM prev US close drop >= 4.00% -> 5-step NT$0.05 ladder
   * - NOT_TRIGGERED : All inputs complete & dated AND TSM prev US close drop < 4.00% -> explicit "未觸發，不啟動機會型佈局評估。"
   */
  function evaluate0050Opportunity({
    tsmPrevCloseChangePct,
    tsmTradeDate,
    etf0050RefClose,
    etf0050TradeDate,
    userAvgCostReference = { price: 89.47, as_of_date: '2026-11-25', note: '歷史平均成本參考（非即時持倉資訊）' }
  }) {
    const hasTsmPrice = typeof tsmPrevCloseChangePct === 'number' && Number.isFinite(tsmPrevCloseChangePct);
    const hasTsmDate = isIsoDate(tsmTradeDate);
    const has0050Price = typeof etf0050RefClose === 'number' && Number.isFinite(etf0050RefClose) && etf0050RefClose > 0;
    const has0050Date = isIsoDate(etf0050TradeDate);

    // Case 1: TSM data missing or TSM trade date unconfirmed -> UNDETERMINED
    if (!hasTsmPrice || !hasTsmDate) {
      const reasons = [];
      if (!hasTsmPrice) reasons.push('TSM 前一美股交易日收盤跌幅缺失');
      if (!hasTsmDate) reasons.push('TSM 交易日期無法確認');
      if (!has0050Price) reasons.push('核心標的參考收盤價缺失');
      if (has0050Price && !has0050Date) reasons.push('核心標的交易日期無法確認');
      return {
        data_complete: false,
        trigger_status: OPPORTUNITY_STATUS.UNDETERMINED,
        action_state: ACTION_OPPORTUNITY_STATES.UNDETERMINED,
        triggered: false,
        tsm_prev_close_change_pct: hasTsmPrice ? Number(tsmPrevCloseChangePct.toFixed(2)) : null,
        tsm_trade_date: hasTsmDate ? tsmTradeDate : null,
        tsm_threshold_drop_pct: TSM_TRIGGER_DROP_PCT,
        etf_0050_ref_close: has0050Price ? Number(etf0050RefClose.toFixed(2)) : null,
        etf_0050_trade_date: has0050Date ? etf0050TradeDate : null,
        status_message: `無法判斷（${reasons.join('、')}），暫停機會型佈局評估。`,
        ladder_prices: [],
        user_avg_cost_reference: userAvgCostReference
      };
    }

    // Case 2: Core ETF trade date unconfirmed -> UNDETERMINED
    if (has0050Price && !has0050Date) {
      return {
        data_complete: false,
        trigger_status: OPPORTUNITY_STATUS.UNDETERMINED,
        action_state: ACTION_OPPORTUNITY_STATES.UNDETERMINED,
        triggered: false,
        tsm_prev_close_change_pct: Number(tsmPrevCloseChangePct.toFixed(2)),
        tsm_trade_date: tsmTradeDate,
        tsm_threshold_drop_pct: TSM_TRIGGER_DROP_PCT,
        etf_0050_ref_close: Number(etf0050RefClose.toFixed(2)),
        etf_0050_trade_date: null,
        status_message: '無法判斷（核心標的交易日期無法確認），不得使用未確認日期之價格計算階梯價位。',
        ladder_prices: [],
        user_avg_cost_reference: userAvgCostReference
      };
    }

    // Case 3: TSM valid & dated, but Core ETF reference close missing -> INCOMPLETE (action_state: UNDETERMINED)
    if (!has0050Price) {
      const tsmMetNote = tsmPrevCloseChangePct <= -TSM_TRIGGER_DROP_PCT
        ? `TSM 跌幅已達 ${tsmPrevCloseChangePct.toFixed(2)}%（${tsmTradeDate}），但`
        : `TSM 變動為 ${tsmPrevCloseChangePct.toFixed(2)}%（${tsmTradeDate}），且`;
      return {
        data_complete: false,
        trigger_status: OPPORTUNITY_STATUS.INCOMPLETE,
        action_state: ACTION_OPPORTUNITY_STATES.UNDETERMINED,
        triggered: false,
        tsm_prev_close_change_pct: Number(tsmPrevCloseChangePct.toFixed(2)),
        tsm_trade_date: tsmTradeDate,
        tsm_threshold_drop_pct: TSM_TRIGGER_DROP_PCT,
        etf_0050_ref_close: null,
        etf_0050_trade_date: has0050Date ? etf0050TradeDate : null,
        status_message: `無法計算階梯價格（${tsmMetNote}核心標的前一台股交易日參考收盤價缺失），暫不啟動機會型佈局評估。`,
        ladder_prices: [],
        user_avg_cost_reference: userAvgCostReference
      };
    }

    // Case 4 & 5: All data complete & trade dates confirmed
    const triggered = tsmPrevCloseChangePct <= -TSM_TRIGGER_DROP_PCT;
    if (!triggered) {
      return {
        data_complete: true,
        trigger_status: OPPORTUNITY_STATUS.NOT_TRIGGERED,
        action_state: ACTION_OPPORTUNITY_STATES.NOT_TRIGGERED,
        triggered: false,
        tsm_prev_close_change_pct: Number(tsmPrevCloseChangePct.toFixed(2)),
        tsm_trade_date: tsmTradeDate,
        tsm_threshold_drop_pct: TSM_TRIGGER_DROP_PCT,
        etf_0050_ref_close: Number(etf0050RefClose.toFixed(2)),
        etf_0050_trade_date: etf0050TradeDate,
        status_message: FIXED_NOT_TRIGGERED_TEXT,
        ladder_prices: [],
        user_avg_cost_reference: userAvgCostReference
      };
    }

    const ladderPrices = OPPORTUNITY_LADDER_DROPS.map((dropPct) => {
      const rawPrice = etf0050RefClose * (1 - dropPct / 100);
      const tickPrice = roundTo0050Tick(rawPrice);
      return {
        drop_pct: dropPct,
        label: `-${dropPct}%`,
        raw_price: Number(rawPrice.toFixed(4)),
        observation_price: tickPrice,
        tick_unit: TW_0050_TICK_SIZE
      };
    });

    return {
      data_complete: true,
      trigger_status: OPPORTUNITY_STATUS.TRIGGERED,
      action_state: ACTION_OPPORTUNITY_STATES.TRIGGERED,
      triggered: true,
      tsm_prev_close_change_pct: Number(tsmPrevCloseChangePct.toFixed(2)),
      tsm_trade_date: tsmTradeDate,
      tsm_threshold_drop_pct: TSM_TRIGGER_DROP_PCT,
      etf_0050_ref_close: Number(etf0050RefClose.toFixed(2)),
      etf_0050_trade_date: etf0050TradeDate,
      status_message: `已觸發：TSM 跌幅達 ${tsmPrevCloseChangePct.toFixed(2)}%（${tsmTradeDate}），可依核心標的前一台股收盤價 NT$${etf0050RefClose.toFixed(2)}（${etf0050TradeDate}）評估五階觀察價位。`,
      ladder_prices: ladderPrices,
      user_avg_cost_reference: userAvgCostReference
    };
  }

  /**
   * Validates report schema structure & integrity.
   */
  function validateBriefingSchema(report) {
    const errors = [];
    if (!report || typeof report !== 'object') {
      return { valid: false, errors: ['Report must be a non-null object'] };
    }

    if (typeof report.id !== 'string' || !report.id.trim()) errors.push('Missing or invalid id');
    if (!isIsoDate(report.report_date)) errors.push('report_date must be YYYY-MM-DD');
    if (typeof report.report_title !== 'string' || !report.report_title.trim()) errors.push('Missing report_title');
    if (!ALLOWED_REPORT_TYPES.includes(report.report_type)) errors.push(`Invalid report_type: ${report.report_type}`);
    if (typeof report.executive_conclusion !== 'string' || !report.executive_conclusion.trim()) errors.push('Missing executive_conclusion');
    if (typeof report.report_body !== 'string' || !report.report_body.trim()) errors.push('Missing report_body');
    if (!isIsoDateTime(report.generated_at)) errors.push('generated_at must be a valid ISO timestamp');

    if (report.market_observation_date !== null && !isIsoDate(report.market_observation_date)) {
      errors.push('market_observation_date must be YYYY-MM-DD or null');
    }
    if (!ALLOWED_ENGINE_DATA_STATUS.includes(report.engine_data_status)) {
      errors.push(`Invalid engine_data_status: ${report.engine_data_status}`);
    }
    if (report.engine_last_updated_at !== null && !isIsoDateTime(report.engine_last_updated_at)) {
      errors.push('engine_last_updated_at must be valid ISO timestamp or null');
    }
    if (!ALLOWED_REPORT_STATUS.includes(report.report_status)) {
      errors.push(`Invalid report_status: ${report.report_status}`);
    }
    if (!Array.isArray(report.source_metadata)) {
      errors.push('source_metadata must be an array');
    }

    if (!report.report_sections || typeof report.report_sections !== 'object') {
      errors.push('Missing report_sections object');
    } else {
      REQUIRED_SECTIONS.forEach((secKey) => {
        if (!report.report_sections[secKey] || typeof report.report_sections[secKey] !== 'object') {
          errors.push(`Missing required section: ${secKey}`);
        }
      });

      const sec1 = report.report_sections.section_1_action_guidance;
      if (sec1) {
        if (!sec1.dca || sec1.dca.discipline_statement !== FIXED_DCA_DISCIPLINE_TEXT) {
          errors.push('Section 1A must include exact fixed DCA discipline statement');
        }
        if (!sec1.one_line_conclusion || typeof sec1.one_line_conclusion !== 'string') {
          errors.push('Section 1 must include one_line_conclusion');
        }
      }

      const sec2 = report.report_sections.section_2_opportunity_watch;
      if (!sec2 || !sec2.opportunity || typeof sec2.opportunity !== 'object') {
        errors.push('Section 2 opportunity object is required');
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Computes honest runtime freshness status for a briefing report,
   * combining report's stored engine_data_status with live Market Engine freshness (if available).
   * Guarantees:
   * - Never mistakes generated_at for market_observation_date.
   * - If live engine is STALE/ERROR, upgrades/reflects degradation honestly.
   */
  function resolveBriefingFreshness(report, liveEngineFreshness = null) {
    if (!report) {
      return {
        status: 'UNAVAILABLE',
        label: 'UNAVAILABLE · 報告無法取得',
        tone: 'crimson',
        reason: '尚未載入有效 AI Daily Briefing 報告。',
        has_delay_or_gap: true
      };
    }

    let effectiveStatus = report.engine_data_status || 'UNAVAILABLE';
    const reasons = [];

    if (liveEngineFreshness) {
      if (liveEngineFreshness.live_freshness_status === 'ERROR') {
        effectiveStatus = 'UNAVAILABLE';
        reasons.push(`底層 Market Engine 狀態異常（${liveEngineFreshness.reason || 'ERROR'}）`);
      } else if (liveEngineFreshness.live_freshness_status === 'STALE' || liveEngineFreshness.live_freshness_status === 'UNKNOWN') {
        if (effectiveStatus === 'FRESH') {
          effectiveStatus = 'STALE';
        }
        reasons.push(`底層 Market Engine 偵測資料過期或未知（${liveEngineFreshness.reason || liveEngineFreshness.live_freshness_status}）`);
      }
    }

    const sec5 = report.report_sections && report.report_sections.section_5_data_quality_and_sources;
    if (sec5 && sec5.gaps_or_delays && sec5.gaps_or_delays.length > 0) {
      reasons.push(sec5.gaps_or_delays.join('；'));
    }

    const map = {
      FRESH: {
        label: 'FRESH · 資料新鮮完整',
        tone: 'sage',
        defaultReason: '報告引用的市場資料已涵蓋最近應有交易日且無缺漏。',
        hasGap: false
      },
      STALE: {
        label: 'STALE · 底層市場資料過期',
        tone: 'amber',
        defaultReason: '報告雖已產出，但底層市場資料落後於最近應有交易日，判讀時請注意時間差。',
        hasGap: true
      },
      INCOMPLETE: {
        label: 'INCOMPLETE · 部分市場資料缺漏',
        tone: 'amber',
        defaultReason: '部分市場資料來源尚未串接或暫缺，缺少項目已誠實標示且未補造數值。',
        hasGap: true
      },
      UNAVAILABLE: {
        label: 'UNAVAILABLE · 關鍵市場資料無法取得',
        tone: 'crimson',
        defaultReason: '關鍵市場資料缺失或異常，無法支持可靠研究結論。',
        hasGap: true
      }
    };

    const meta = map[effectiveStatus] || map.UNAVAILABLE;
    return {
      status: effectiveStatus,
      label: meta.label,
      tone: meta.tone,
      reason: reasons.length > 0 ? reasons.join('｜') : meta.defaultReason,
      has_delay_or_gap: meta.hasGap || reasons.length > 0
    };
  }

  const exported = {
    BRIEFING_SCHEMA_VERSION,
    ALLOWED_ENGINE_DATA_STATUS,
    ALLOWED_REPORT_TYPES,
    ALLOWED_REPORT_STATUS,
    OPPORTUNITY_STATUS,
    ACTION_OPPORTUNITY_STATES,
    FIXED_DCA_DISCIPLINE_TEXT,
    FIXED_NOT_TRIGGERED_TEXT,
    TSM_TRIGGER_DROP_PCT,
    OPPORTUNITY_LADDER_DROPS,
    TW_0050_TICK_SIZE,
    REQUIRED_SECTIONS,
    toActionOpportunityState,
    roundTo0050Tick,
    isValid0050Tick,
    evaluate0050Opportunity,
    validateBriefingSchema,
    resolveBriefingFreshness
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root && typeof root === 'object') {
    root.ME2_BRIEFING_SCHEMA = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
