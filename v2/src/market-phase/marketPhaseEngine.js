/**
 * MARKET ENGINE 2.0 — Module 02: Market Phase Engine v0.1 (TWII)
 *
 * PO-Approved Rules (2026-12-03):
 * - Model: A+ Symmetric Complete (Structural Trend-Alignment + Hysteresis)
 * - Hysteresis Buffer: ±1.0% (externalized in versioned threshold_config)
 * - Confirmation Days: K = 3 consecutive trading days
 * - INDETERMINATE Recovery: K_exit = 3 consecutive valid trading days
 * - Zero Lookahead Bias: Every day t strictly uses observations <= t
 * - risk_regime: Preserved per DATA_CONTRACT.md §2.4 as "INDETERMINATE" with explicit
 *   contract-gap disclosure (never fabricated; mapping deferred to separate PO decision).
 */

const fs = require('fs');
const path = require('path');
const { computeSMA, computeDist } = require('../core/quantLib');

const PHASE_CODES = Object.freeze({
  BULL: 'BULL',
  RECOVERY: 'RECOVERY',
  CORRECTION: 'CORRECTION',
  BEAR: 'BEAR',
  INDETERMINATE: 'INDETERMINATE'
});

const PHASE_LABELS_ZH = Object.freeze({
  BULL: '多頭趨勢',
  RECOVERY: '復甦階段',
  CORRECTION: '修正階段',
  BEAR: '空頭趨勢',
  INDETERMINATE: '無法判定'
});

const DEFAULT_CONFIG_PATH = path.resolve(__dirname, '../../config/market_phase_thresholds_v0.1.0.json');

function loadThresholdConfig(configPath = DEFAULT_CONFIG_PATH) {
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function validateThresholdConfig(config) {
  if (!config || typeof config !== 'object') {
    return { valid: false, reason: 'THRESHOLD_CONFIG_MISSING' };
  }
  if (typeof config.threshold_config_version !== 'string' || !config.threshold_config_version.trim()) {
    return { valid: false, reason: 'INVALID_THRESHOLD_CONFIG_VERSION' };
  }
  if (config.model_family !== 'A_PLUS_SYMMETRIC_COMPLETE') {
    return { valid: false, reason: `UNSUPPORTED_MODEL_FAMILY (${config.model_family})` };
  }
  if (typeof config.hysteresis_buffer !== 'number' || !Number.isFinite(config.hysteresis_buffer) || config.hysteresis_buffer < 0) {
    return { valid: false, reason: 'INVALID_HYSTERESIS_BUFFER' };
  }
  if (!Number.isInteger(config.confirmation_days) || config.confirmation_days < 1) {
    return { valid: false, reason: 'INVALID_CONFIRMATION_DAYS' };
  }
  if (!Number.isInteger(config.indeterminate_exit_days) || config.indeterminate_exit_days < 1) {
    return { valid: false, reason: 'INVALID_INDETERMINATE_EXIT_DAYS' };
  }
  if (!Number.isInteger(config.short_ma_window_days) || !Number.isInteger(config.long_ma_window_days) || config.short_ma_window_days >= config.long_ma_window_days) {
    return { valid: false, reason: 'INVALID_MA_WINDOWS' };
  }
  if (!Number.isInteger(config.min_warmup_days) || config.min_warmup_days < config.long_ma_window_days) {
    return { valid: false, reason: 'INVALID_MIN_WARMUP_DAYS' };
  }
  return { valid: true, reason: null };
}

/**
 * Pure base 0% structural classifier (used for initial day after warmup & INDETERMINATE recovery).
 */
function classifyBaseStructural({ maSpread, dist60, dist240 }) {
  if (
    typeof maSpread !== 'number' || !Number.isFinite(maSpread) ||
    typeof dist60 !== 'number' || !Number.isFinite(dist60) ||
    typeof dist240 !== 'number' || !Number.isFinite(dist240)
  ) {
    return PHASE_CODES.INDETERMINATE;
  }
  if (maSpread >= 0 && dist240 >= 0 && dist60 >= 0) return PHASE_CODES.BULL;
  if (maSpread < 0 && dist240 < 0 && dist60 < 0) return PHASE_CODES.BEAR;
  if (dist60 < 0 && (maSpread >= 0 || dist240 >= 0)) return PHASE_CODES.CORRECTION;
  if (dist60 >= 0 && (maSpread < 0 || dist240 < 0)) return PHASE_CODES.RECOVERY;
  return PHASE_CODES.INDETERMINATE;
}

/**
 * A+ Symmetric Complete candidate evaluator (state-dependent hysteresis ±b).
 * Strictly pure function of (currentPhase, today's indicators, b).
 */
function evaluateAPlusSymmetricCandidate(currentPhase, indicators, b) {
  if (!indicators || !indicators.valid) {
    return { candidate: PHASE_CODES.INDETERMINATE, rule: 'UPSTREAM_QUALITY_OR_INDICATOR_GUARD', immediate: true };
  }
  const { maSpread, dist60, dist240 } = indicators;
  if (
    typeof maSpread !== 'number' || !Number.isFinite(maSpread) ||
    typeof dist60 !== 'number' || !Number.isFinite(dist60) ||
    typeof dist240 !== 'number' || !Number.isFinite(dist240)
  ) {
    return { candidate: PHASE_CODES.INDETERMINATE, rule: 'MISSING_REQUIRED_INDICATORS', immediate: true };
  }

  if (currentPhase === null) {
    return {
      candidate: classifyBaseStructural(indicators),
      rule: 'INIT_BASE_STRUCTURAL',
      immediate: true
    };
  }

  if (currentPhase === PHASE_CODES.INDETERMINATE) {
    return {
      candidate: classifyBaseStructural(indicators),
      rule: 'RECOVER_FROM_INDETERMINATE_BASE_STRUCTURAL',
      immediate: false
    };
  }

  if (currentPhase === PHASE_CODES.BULL) {
    if (maSpread <= -b && dist240 <= -b && dist60 <= -b) {
      return { candidate: PHASE_CODES.BEAR, rule: 'BULL_TO_BEAR_ALL_BELOW_NEG_B', immediate: false };
    }
    if (dist60 < -b) {
      return { candidate: PHASE_CODES.CORRECTION, rule: 'BULL_TO_CORRECTION_DIST60_BELOW_NEG_B', immediate: false };
    }
    if (maSpread < -b && dist60 >= -b) {
      return { candidate: PHASE_CODES.RECOVERY, rule: 'BULL_TO_RECOVERY_MASPREAD_BELOW_NEG_B', immediate: false };
    }
    return { candidate: PHASE_CODES.BULL, rule: 'HOLD_BULL', immediate: false };
  }

  if (currentPhase === PHASE_CODES.BEAR) {
    if (maSpread >= b && dist240 >= b && dist60 >= b) {
      return { candidate: PHASE_CODES.BULL, rule: 'BEAR_TO_BULL_ALL_ABOVE_POS_B', immediate: false };
    }
    if (dist60 >= b) {
      return { candidate: PHASE_CODES.RECOVERY, rule: 'BEAR_TO_RECOVERY_DIST60_ABOVE_POS_B', immediate: false };
    }
    if (maSpread >= b && dist60 < b) {
      return { candidate: PHASE_CODES.CORRECTION, rule: 'BEAR_TO_CORRECTION_MASPREAD_ABOVE_POS_B', immediate: false };
    }
    return { candidate: PHASE_CODES.BEAR, rule: 'HOLD_BEAR', immediate: false };
  }

  if (currentPhase === PHASE_CODES.CORRECTION) {
    if (maSpread <= -b && dist240 <= -b && dist60 <= 0) {
      return { candidate: PHASE_CODES.BEAR, rule: 'CORRECTION_TO_BEAR_SYMMETRIC', immediate: false };
    }
    if (maSpread >= 0 && dist240 >= 0 && dist60 >= b) {
      return { candidate: PHASE_CODES.BULL, rule: 'CORRECTION_TO_BULL', immediate: false };
    }
    if (maSpread < 0 && dist60 >= b) {
      return { candidate: PHASE_CODES.RECOVERY, rule: 'CORRECTION_TO_RECOVERY', immediate: false };
    }
    return { candidate: PHASE_CODES.CORRECTION, rule: 'HOLD_CORRECTION', immediate: false };
  }

  if (currentPhase === PHASE_CODES.RECOVERY) {
    if (maSpread >= b && dist240 >= b && dist60 >= 0) {
      return { candidate: PHASE_CODES.BULL, rule: 'RECOVERY_TO_BULL_SYMMETRIC', immediate: false };
    }
    if (maSpread < 0 && dist240 < 0 && dist60 < -b) {
      return { candidate: PHASE_CODES.BEAR, rule: 'RECOVERY_TO_BEAR', immediate: false };
    }
    if (maSpread >= 0 && dist60 < -b) {
      return { candidate: PHASE_CODES.CORRECTION, rule: 'RECOVERY_TO_CORRECTION', immediate: false };
    }
    return { candidate: PHASE_CODES.RECOVERY, rule: 'HOLD_RECOVERY', immediate: false };
  }

  return { candidate: PHASE_CODES.INDETERMINATE, rule: 'FALLBACK_UNKNOWN_STATE', immediate: true };
}

/**
 * Steps the A+ state machine one trading day forward (strictly zero-lookahead).
 */
function stepStateMachine(state, dayIndicators, config) {
  const b = config.hysteresis_buffer;
  const K = config.confirmation_days;
  const KExit = config.indeterminate_exit_days;

  const prevPhase = state.current_phase;
  const ev = evaluateAPlusSymmetricCandidate(prevPhase, dayIndicators, b);

  let nextPhase = prevPhase;
  let pendingState = state.pending_state;
  let pendingCount = state.pending_count;
  let action = 'HOLD';

  if (ev.immediate) {
    nextPhase = ev.candidate;
    pendingState = null;
    pendingCount = 0;
    action = ev.candidate === PHASE_CODES.INDETERMINATE ? 'IMMEDIATE_INDETERMINATE' : 'INIT';
  } else if (ev.candidate === prevPhase) {
    if (pendingState !== null) {
      action = `RESET_PENDING(${pendingState}:${pendingCount}->0)`;
    }
    pendingState = null;
    pendingCount = 0;
  } else {
    const requiredK = prevPhase === PHASE_CODES.INDETERMINATE ? KExit : K;
    if (ev.candidate === pendingState) {
      pendingCount += 1;
      action = `INC_PENDING(${pendingState}:${pendingCount}/${requiredK})`;
    } else {
      pendingState = ev.candidate;
      pendingCount = 1;
      action = `START_PENDING(${pendingState}:1/${requiredK})`;
    }
    if (pendingCount >= requiredK) {
      action = `CONFIRM_TRANSITION(${prevPhase}->${ev.candidate})`;
      nextPhase = ev.candidate;
      pendingState = null;
      pendingCount = 0;
    }
  }

  const phaseChanged = prevPhase !== null && nextPhase !== prevPhase;
  return {
    current_phase: nextPhase,
    previous_phase_code: prevPhase,
    phase_changed: phaseChanged,
    pending_state: pendingState,
    pending_count: pendingCount,
    candidate: ev.candidate,
    rule: ev.rule,
    action
  };
}

/**
 * Evaluates Market Phase over a chronologically sorted ascending NormalizedMarketData series.
 * Strictly zero lookahead: day t only accesses normalizedSeries[0..t].
 *
 * Returns DATA_CONTRACT.md §2.4-aligned MarketPhase object + traceable audit fields.
 */
function evaluateMarketPhase({
  normalizedSeries,
  qualityStatus,
  latestIndicators,
  thresholdConfig,
  options = {}
}) {
  const evaluatedAt = options.evaluatedAt || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const cfgCheck = validateThresholdConfig(thresholdConfig);

  const riskDisclosure =
    (thresholdConfig && thresholdConfig.risk_regime_policy && thresholdConfig.risk_regime_policy.disclosure) ||
    'risk_regime 正式映射規則尚未定案（另案處理），依 DATA_CONTRACT.md §2.4 保留欄位並輸出 INDETERMINATE，絕不捏造風險等級。';

  const latestRow = Array.isArray(normalizedSeries) && normalizedSeries.length > 0
    ? normalizedSeries[normalizedSeries.length - 1]
    : null;
  const obsDate = latestRow ? latestRow.observation_date : null;
  const dateCompact = obsDate ? obsDate.replace(/-/g, '') : 'UNKNOWN';
  const cfgVersion = cfgCheck.valid ? thresholdConfig.threshold_config_version : 'INVALID_CONFIG';
  const dqCode = qualityStatus && qualityStatus.status_code ? qualityStatus.status_code : 'MISSING';
  const sourceIndId = latestIndicators && latestIndicators.indicator_snapshot_id ? latestIndicators.indicator_snapshot_id : null;
  const calcVer = latestIndicators && latestIndicators.calc_version ? latestIndicators.calc_version : null;

  function buildIndeterminateResult(reason, extra = {}) {
    return {
      phase_event_id: `phase_TWII_${dateCompact}_indeterminate`,
      instrument_id: 'TWII',
      observation_date: obsDate,
      as_of_time: (latestIndicators && latestIndicators.as_of_time) || (latestRow && latestRow.data_publication_time) || null,
      evaluated_at: evaluatedAt,
      phase_code: PHASE_CODES.INDETERMINATE,
      phase_label: PHASE_LABELS_ZH.INDETERMINATE,
      previous_phase_code: extra.previous_phase_code || null,
      previous_phase_label: extra.previous_phase_code ? PHASE_LABELS_ZH[extra.previous_phase_code] : null,
      phase_changed: Boolean(extra.phase_changed),
      risk_regime: 'INDETERMINATE',
      risk_regime_mapping_status: 'UNMAPPED_PENDING_PO',
      risk_regime_disclosure: riskDisclosure,
      threshold_config_version: cfgVersion,
      source_indicator_id: sourceIndId,
      calc_version: calcVer,
      data_quality_status: dqCode,
      indeterminate_reason: reason,
      days_in_current_phase: extra.days_in_current_phase || 1,
      pending_transition: null,
      last_transition: extra.last_transition || null,
      recent_transitions: extra.recent_transitions || [],
      supporting_metrics: extra.supporting_metrics || null,
      history_trace: options.includeTrace ? (extra.history_trace || []) : undefined
    };
  }

  if (!cfgCheck.valid) {
    return buildIndeterminateResult(cfgCheck.reason);
  }

  if (!Array.isArray(normalizedSeries) || normalizedSeries.length === 0) {
    return buildIndeterminateResult('EMPTY_NORMALIZED_SERIES');
  }

  const shortWin = thresholdConfig.short_ma_window_days;
  const longWin = thresholdConfig.long_ma_window_days;
  const minWarmup = thresholdConfig.min_warmup_days;

  if (normalizedSeries.length < minWarmup) {
    return buildIndeterminateResult(`INSUFFICIENT_WARMUP_SAMPLES (${normalizedSeries.length}/${minWarmup})`);
  }

  const closes = [];
  let state = { current_phase: null, pending_state: null, pending_count: 0 };
  const transitions = [];
  const trace = [];
  let daysInCurrentPhase = 0;

  for (let i = 0; i < normalizedSeries.length; i++) {
    const row = normalizedSeries[i];
    closes.push(row.close_value);

    // Strictly prefix-only SMA & Dist using quantLib pure functions (zero lookahead)
    const maShort = i >= shortWin - 1 ? computeSMA(closes, shortWin) : null;
    const maLong = i >= longWin - 1 ? computeSMA(closes, longWin) : null;
    const dist60 = maShort !== null ? computeDist(row.close_value, maShort) : null;
    const dist240 = maLong !== null ? computeDist(row.close_value, maLong) : null;
    const maSpread = (maShort !== null && maLong !== null && maLong > 0) ? (maShort - maLong) / maLong : null;

    // Skip pre-warmup days before minWarmup is reached (index < minWarmup - 1)
    if (i < minWarmup - 1) continue;

    const isLatest = i === normalizedSeries.length - 1;
    const rowQualityOk = row.data_quality_status === 'FRESH_VALID';
    const latestQualityOk = !isLatest || (
      dqCode === 'FRESH_VALID' &&
      latestIndicators &&
      latestIndicators.metrics &&
      latestIndicators.metrics.ma_short !== null &&
      latestIndicators.metrics.ma_long !== null
    );

    const dayIndicators = {
      valid: rowQualityOk && latestQualityOk && maShort !== null && maLong !== null,
      maSpread,
      dist60,
      dist240
    };

    const stepped = stepStateMachine(state, dayIndicators, thresholdConfig);
    if (stepped.phase_changed) {
      transitions.push({
        date: row.observation_date,
        from_phase: stepped.previous_phase_code,
        to_phase: stepped.current_phase,
        rule: stepped.rule
      });
      daysInCurrentPhase = 1;
    } else {
      daysInCurrentPhase = state.current_phase === null ? 1 : daysInCurrentPhase + 1;
    }

    state = {
      current_phase: stepped.current_phase,
      pending_state: stepped.pending_state,
      pending_count: stepped.pending_count
    };

    trace.push({
      observation_date: row.observation_date,
      close: row.close_value,
      ma_short: maShort,
      ma_long: maLong,
      ma_spread: maSpread,
      dist_short: dist60,
      dist_long: dist240,
      candidate: stepped.candidate,
      phase_code: stepped.current_phase,
      previous_phase_code: stepped.previous_phase_code,
      phase_changed: stepped.phase_changed,
      pending_state: stepped.pending_state,
      pending_count: stepped.pending_count,
      rule: stepped.rule,
      action: stepped.action
    });
  }

  const lastStep = trace[trace.length - 1];
  const lastTransition = transitions.length > 0 ? transitions[transitions.length - 1] : null;
  const supportingMetrics = {
    close: lastStep.close,
    ma_short: lastStep.ma_short,
    ma_long: lastStep.ma_long,
    ma_spread: lastStep.ma_spread,
    dist_short: lastStep.dist_short,
    dist_long: lastStep.dist_long,
    evaluated_days_count: trace.length,
    total_series_days: normalizedSeries.length
  };

  if (lastStep.phase_code === PHASE_CODES.INDETERMINATE) {
    const indetReason = dqCode !== 'FRESH_VALID'
      ? `UPSTREAM_DATA_QUALITY_${dqCode}`
      : (lastStep.rule || 'INDETERMINATE_STATE');
    return buildIndeterminateResult(indetReason, {
      previous_phase_code: lastStep.previous_phase_code,
      phase_changed: lastStep.phase_changed,
      days_in_current_phase: daysInCurrentPhase,
      last_transition: lastTransition,
      recent_transitions: transitions.slice(-5),
      supporting_metrics: supportingMetrics,
      history_trace: trace
    });
  }

  const requiredK = thresholdConfig.confirmation_days;
  return {
    phase_event_id: `phase_TWII_${dateCompact}_v010`,
    instrument_id: 'TWII',
    observation_date: lastStep.observation_date,
    as_of_time: (latestIndicators && latestIndicators.as_of_time) || latestRow.data_publication_time,
    evaluated_at: evaluatedAt,
    phase_code: lastStep.phase_code,
    phase_label: PHASE_LABELS_ZH[lastStep.phase_code],
    previous_phase_code: lastStep.previous_phase_code,
    previous_phase_label: lastStep.previous_phase_code ? PHASE_LABELS_ZH[lastStep.previous_phase_code] : null,
    phase_changed: lastStep.phase_changed,
    risk_regime: 'INDETERMINATE',
    risk_regime_mapping_status: 'UNMAPPED_PENDING_PO',
    risk_regime_disclosure: riskDisclosure,
    threshold_config_version: cfgVersion,
    source_indicator_id: sourceIndId,
    calc_version: calcVer,
    data_quality_status: dqCode,
    indeterminate_reason: null,
    days_in_current_phase: daysInCurrentPhase,
    pending_transition: lastStep.pending_state
      ? {
          candidate_phase: lastStep.pending_state,
          candidate_label: PHASE_LABELS_ZH[lastStep.pending_state],
          consecutive_days: lastStep.pending_count,
          required_days: requiredK
        }
      : null,
    last_transition: lastTransition,
    recent_transitions: transitions.slice(-5),
    supporting_metrics: supportingMetrics,
    history_trace: options.includeTrace ? trace : undefined
  };
}

module.exports = {
  PHASE_CODES,
  PHASE_LABELS_ZH,
  DEFAULT_CONFIG_PATH,
  loadThresholdConfig,
  validateThresholdConfig,
  classifyBaseStructural,
  evaluateAPlusSymmetricCandidate,
  stepStateMachine,
  evaluateMarketPhase
};
