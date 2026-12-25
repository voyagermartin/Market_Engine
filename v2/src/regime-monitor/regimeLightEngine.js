/**
 * MARKET ENGINE 2.0 — Phase 1 Weekly Regime Light Engine
 *
 * Pure, deterministic, zero-lookahead weekly regime evaluator.
 * Directly reuses v2/src/core/quantLib.js (computeSMA, computeDist).
 *
 * Features:
 * - 0050.TW 200MA + 20-day slope, EWT 200MA, ^TNX level, USDTWD=X 20MA
 * - 4-dimension risk scoring (s1_price, s2_macro, s3_valuation, s4_fx) with externalized weights
 * - 3-color traffic light (0~1.0 GREEN / 1.5~2.5 YELLOW / 3.0~4.0 RED)
 * - 2-week consecutive debounce before switching regime_light (marks is_switch: true)
 * - Post-hoc scorecard backfill (fwd_30d_ret, fwd_90d_ret, fwd_180d_ret, mdd_90d, false_alarm)
 */

const fs = require('fs');
const path = require('path');
const { computeSMA, computeDist } = require('../core/quantLib');
const { shiftDateStr, findAlignedBar } = require('./weeklyQualityGate');
const { deriveNdcLightFromScore } = require('./weeklyDataAcquisition');

const REGIME_LIGHTS = Object.freeze({
  GREEN: 'GREEN',
  YELLOW: 'YELLOW',
  RED: 'RED'
});

const DEFAULT_CONFIG_PATH = path.resolve(
  __dirname,
  '../../config/regime_monitor_thresholds_v0.1.0.json'
);

function roundTo(val, decimals = 4) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Number(val.toFixed(decimals));
}

function loadThresholdConfig(configPath = DEFAULT_CONFIG_PATH) {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch {
    return null;
  }
}

function validateThresholdConfig(config) {
  if (!config || typeof config !== 'object') {
    return { valid: false, reason: 'CONFIG_MISSING' };
  }
  if (typeof config.threshold_config_version !== 'string' || !config.threshold_config_version.trim()) {
    return { valid: false, reason: 'INVALID_CONFIG_VERSION' };
  }
  const w = config.windows || {};
  if (
    !Number.isInteger(w.ma200_days) ||
    w.ma200_days < 20 ||
    !Number.isInteger(w.ma200_slope_lookback_days) ||
    w.ma200_slope_lookback_days < 1 ||
    !Number.isInteger(w.ma20_days) ||
    w.ma20_days < 2 ||
    !Number.isInteger(w.min_history_trading_days) ||
    w.min_history_trading_days < w.ma200_days + w.ma200_slope_lookback_days
  ) {
    return { valid: false, reason: 'INVALID_WINDOWS' };
  }
  const weights = config.weights || {};
  for (const k of ['s1_price', 's2_macro', 's3_valuation', 's4_fx']) {
    if (typeof weights[k] !== 'number' || !Number.isFinite(weights[k]) || weights[k] < 0) {
      return { valid: false, reason: `INVALID_WEIGHT_${k}` };
    }
  }
  const lt = config.light_thresholds || {};
  if (
    typeof lt.green_max !== 'number' ||
    typeof lt.yellow_min !== 'number' ||
    typeof lt.yellow_max !== 'number' ||
    typeof lt.red_min !== 'number' ||
    lt.green_max >= lt.red_min
  ) {
    return { valid: false, reason: 'INVALID_LIGHT_THRESHOLDS' };
  }
  if (!Number.isInteger(config.debounce_consecutive_weeks) || config.debounce_consecutive_weeks < 1) {
    return { valid: false, reason: 'INVALID_DEBOUNCE_WEEKS' };
  }
  return { valid: true, reason: null };
}

/**
 * Extracts closes up to and including `targetDate` (strictly zero-lookahead).
 */
function sliceClosesUpTo(bars, targetDate) {
  const closes = [];
  let lastBar = null;
  for (const b of bars) {
    if (b.trade_date > targetDate) break;
    closes.push(b.close);
    lastBar = b;
  }
  return { closes, lastBar };
}

/**
 * Computes weekly indicators as of a given anchor using strictly historical bars (zero-lookahead).
 */
function computeWeeklyMetricsAtAnchor(anchor, cleanedSeries, config) {
  const ma200Window = config.windows.ma200_days;
  const slopeLookback = config.windows.ma200_slope_lookback_days;
  const ma20Window = config.windows.ma20_days;
  const maxLagDays = config.quality_gate?.max_alignment_lag_days ?? 7;

  const twTargetDate = anchor.twse_trade_date;
  const usTargetDate = anchor.week_friday;

  const twSlice = sliceClosesUpTo(cleanedSeries['0050.TW'] || [], twTargetDate);
  const ewtSlice = sliceClosesUpTo(cleanedSeries.EWT || [], usTargetDate);
  const tnxAligned = findAlignedBar(cleanedSeries['^TNX'] || [], usTargetDate, maxLagDays);
  const fxSlice = sliceClosesUpTo(cleanedSeries['USDTWD=X'] || [], usTargetDate);

  const ewtAligned = findAlignedBar(cleanedSeries.EWT || [], usTargetDate, maxLagDays);
  const fxAligned = findAlignedBar(cleanedSeries['USDTWD=X'] || [], usTargetDate, maxLagDays);

  if (!twSlice.lastBar || !ewtAligned || !tnxAligned || !fxAligned) {
    return null;
  }

  // 0050.TW 200MA and 20-day slope via quantLib.computeSMA / computeDist
  const ma200Now = computeSMA(twSlice.closes, ma200Window);
  const ma200Prev =
    twSlice.closes.length >= ma200Window + slopeLookback
      ? computeSMA(twSlice.closes.slice(0, twSlice.closes.length - slopeLookback), ma200Window)
      : null;
  const ma200Slope20d =
    ma200Now !== null && ma200Prev !== null && ma200Prev > 0
      ? (ma200Now - ma200Prev) / ma200Prev
      : null;
  const distMa200 = computeDist(twSlice.lastBar.close, ma200Now);

  // EWT 200MA via quantLib
  const ewtMa200 = computeSMA(ewtSlice.closes, ma200Window);
  const ewtDistMa200 = computeDist(ewtAligned.close, ewtMa200);

  // USDTWD=X 20MA via quantLib
  const usdtwdMa20 = computeSMA(fxSlice.closes, ma20Window);
  const usdtwdDistMa20 = computeDist(fxAligned.close, usdtwdMa20);

  if (ma200Now === null || ma200Slope20d === null || usdtwdMa20 === null) {
    return null;
  }

  return {
    tw_0050_date: twSlice.lastBar.trade_date,
    tw_0050_close: roundTo(twSlice.lastBar.close, 2),
    ma200: roundTo(ma200Now, 4),
    dist_ma200: roundTo(distMa200, 6),
    ma200_slope_20d: roundTo(ma200Slope20d, 6),
    ewt_date: ewtAligned.trade_date,
    ewt_close: roundTo(ewtAligned.close, 4),
    ewt_ma200: roundTo(ewtMa200, 4),
    ewt_dist_ma200: roundTo(ewtDistMa200, 6),
    tnx_date: tnxAligned.trade_date,
    tnx_close: roundTo(tnxAligned.close, 4),
    usdtwd_date: fxAligned.trade_date,
    usdtwd_close: roundTo(fxAligned.close, 4),
    usdtwd_ma20: roundTo(usdtwdMa20, 4),
    usdtwd_dist_ma20: roundTo(usdtwdDistMa20, 6)
  };
}

function mapScoreToLight(scoreTotal, config) {
  const lt = config.light_thresholds;
  if (scoreTotal <= lt.green_max) return REGIME_LIGHTS.GREEN;
  if (scoreTotal >= lt.red_min) return REGIME_LIGHTS.RED;
  return REGIME_LIGHTS.YELLOW;
}

/**
 * Scores the 4 regime dimensions (each active raw score in {0, 0.5, 1.0}, then weighted).
 * Missing manual inputs (`ndc_score === null` or `pe_pr === null`) return `null` with
 * status `'pending_data'` instead of fabricating a score.
 * `score_total` uses dynamic effective weights normalized back to the full weight scale (0~4.0).
 */
function scoreDimensions(metrics, overrides = {}, config) {
  const weights = config.weights;
  const rules = config.scoring_rules;

  // s1_price: 0050 vs 200MA & 20-day slope (always active when metrics are valid)
  let s1Raw = 0.5;
  if (metrics.tw_0050_close >= metrics.ma200 && metrics.ma200_slope_20d >= 0) {
    s1Raw = 0.0;
  } else if (metrics.tw_0050_close < metrics.ma200 && metrics.ma200_slope_20d < 0) {
    s1Raw = 1.0;
  }

  // s2_macro: requires ndc_score; if null -> null (pending_data), NEVER default to 1.0
  const ndcScore =
    typeof overrides.ndc_score === 'number' && Number.isFinite(overrides.ndc_score)
      ? overrides.ndc_score
      : null;
  let s2Raw = null;
  if (ndcScore !== null) {
    const ndcExtreme =
      ndcScore <= rules.s2_macro.ndc_low_threshold ||
      ndcScore >= rules.s2_macro.ndc_overheat_threshold;
    const tnxPressure = metrics.tnx_close >= rules.s2_macro.tnx_with_ndc_pressure_threshold;
    s2Raw = (ndcExtreme ? 0.5 : 0.0) + (tnxPressure ? 0.5 : 0.0);
  }

  // s3_valuation: requires pe_pr; if null -> null (pending_data), NEVER inflate from single proxy
  const pePr =
    typeof overrides.pe_pr === 'number' && Number.isFinite(overrides.pe_pr) ? overrides.pe_pr : null;
  let s3Raw = null;
  if (pePr !== null) {
    if (pePr >= rules.s3_valuation.pe_pr_high_threshold) {
      s3Raw = 1.0;
    } else if (pePr >= rules.s3_valuation.pe_pr_caution_threshold) {
      s3Raw = 0.5;
    } else {
      s3Raw = 0.0;
    }
  }

  // s4_fx: USDTWD vs 20MA (rising USDTWD = TWD depreciation = capital outflow risk)
  let s4Raw = 0.0;
  if (metrics.usdtwd_dist_ma20 >= rules.s4_fx.usdtwd_elevated_dist_ma20) {
    s4Raw = 1.0;
  } else if (metrics.usdtwd_dist_ma20 > 0) {
    s4Raw = 0.5;
  } else {
    s4Raw = 0.0;
  }

  const s1Price = roundTo(s1Raw * weights.s1_price, 4);
  const s2Macro = s2Raw !== null ? roundTo(s2Raw * weights.s2_macro, 4) : null;
  const s3Valuation = s3Raw !== null ? roundTo(s3Raw * weights.s3_valuation, 4) : null;
  const s4Fx = roundTo(s4Raw * weights.s4_fx, 4);

  const dimensionStatus = {
    s1_price: 'active',
    s2_macro: s2Macro !== null ? 'active' : 'pending_data',
    s3_valuation: s3Valuation !== null ? 'active' : 'pending_data',
    s4_fx: 'active'
  };

  const fullWeight =
    weights.s1_price + weights.s2_macro + weights.s3_valuation + weights.s4_fx;
  const entries = [
    { val: s1Price, weight: weights.s1_price },
    { val: s2Macro, weight: weights.s2_macro },
    { val: s3Valuation, weight: weights.s3_valuation },
    { val: s4Fx, weight: weights.s4_fx }
  ];

  let activeCount = 0;
  let activeWeight = 0;
  let activeWeightedSum = 0;
  for (const e of entries) {
    if (e.val !== null) {
      activeCount++;
      activeWeight += e.weight;
      activeWeightedSum += e.val;
    }
  }

  // Normalize active weighted sum back to the full weight scale (0~4.0)
  const scoreTotal =
    activeWeight > 0 ? roundTo((activeWeightedSum / activeWeight) * fullWeight, 4) : 0;
  const rawLight = mapScoreToLight(scoreTotal, config);

  return {
    s1_price: s1Price,
    s2_macro: s2Macro,
    s3_valuation: s3Valuation,
    s4_fx: s4Fx,
    dimension_status: dimensionStatus,
    active_dimensions: `${activeCount}/${entries.length}`,
    active_weight: roundTo(activeWeight, 4),
    score_raw_sum: roundTo(activeWeightedSum, 4),
    score_total: scoreTotal,
    raw_light: rawLight,
    inputs_used: {
      ndc_score: ndcScore,
      pe_pr: pePr
    }
  };
}

/**
 * Pure debounce transition step.
 * Requires `debounceWeeks` consecutive weeks of a new `rawLight` before switching `regime_light`.
 */
function stepDebounceState(prevState, rawLight, debounceWeeks = 2) {
  if (!prevState || !prevState.regime_light) {
    return {
      regime_light: rawLight,
      pending_light: null,
      pending_weeks: 0,
      is_switch: false,
      previous_light: null
    };
  }

  if (rawLight === prevState.regime_light) {
    return {
      regime_light: prevState.regime_light,
      pending_light: null,
      pending_weeks: 0,
      is_switch: false,
      previous_light: prevState.regime_light
    };
  }

  const nextPendingWeeks = prevState.pending_light === rawLight ? prevState.pending_weeks + 1 : 1;
  if (nextPendingWeeks >= debounceWeeks) {
    return {
      regime_light: rawLight,
      pending_light: null,
      pending_weeks: 0,
      is_switch: true,
      previous_light: prevState.regime_light
    };
  }

  return {
    regime_light: prevState.regime_light,
    pending_light: rawLight,
    pending_weeks: nextPendingWeeks,
    is_switch: false,
    previous_light: prevState.regime_light
  };
}

/**
 * Finds the first bar on or after `targetDate` in ascending `bars`.
 */
function findFirstBarOnOrAfter(bars, targetDate) {
  for (let i = 0; i < bars.length; i++) {
    if (bars[i].trade_date >= targetDate) {
      return { bar: bars[i], index: i };
    }
  }
  return null;
}

/**
 * Automatically scans historical weekly records and backfills matured post-hoc scorecards:
 * - fwd_30d_ret, fwd_90d_ret, fwd_180d_ret
 * - mdd_90d (maximum drawdown of 0050.TW within the 90-day forward window)
 * - false_alarm (boolean once 90d matured; null if not yet matured)
 */
function backfillScorecards(weeklyRecords, daily0050Bars, config) {
  const scCfg = config.scorecard || {};
  const d30 = scCfg.fwd_30d_calendar_days ?? 30;
  const d90 = scCfg.fwd_90d_calendar_days ?? 90;
  const d180 = scCfg.fwd_180d_calendar_days ?? 180;
  const redMinGain = scCfg.false_alarm_red_min_fwd_90d_ret ?? 0.05;
  const redMaxMdd = scCfg.false_alarm_red_max_mdd_90d ?? -0.10;
  const firstBarDate =
    Array.isArray(daily0050Bars) && daily0050Bars.length > 0 ? daily0050Bars[0].trade_date : null;

  return weeklyRecords.map((rec) => {
    const prevSc = rec.scorecard || {};
    const entryDate = rec.tw_0050_date || rec.week_date;
    const entryClose = rec.tw_0050_close;

    // If daily0050Bars does not reach back to entryDate, preserve existing matured scorecard fields
    // and only backfill fields whose target horizon falls within daily0050Bars coverage.
    const hasFullEntryCoverage = firstBarDate !== null && firstBarDate <= entryDate;

    const target30 = shiftDateStr(entryDate, d30);
    const target90 = shiftDateStr(entryDate, d90);
    const target180 = shiftDateStr(entryDate, d180);

    const bar30 =
      prevSc.fwd_30d_ret !== null && prevSc.fwd_30d_ret !== undefined
        ? null
        : firstBarDate !== null && target30 >= firstBarDate
          ? findFirstBarOnOrAfter(daily0050Bars, target30)
          : null;
    const bar90 =
      prevSc.fwd_90d_ret !== null && prevSc.fwd_90d_ret !== undefined
        ? null
        : firstBarDate !== null && target90 >= firstBarDate
          ? findFirstBarOnOrAfter(daily0050Bars, target90)
          : null;
    const bar180 =
      prevSc.fwd_180d_ret !== null && prevSc.fwd_180d_ret !== undefined
        ? null
        : firstBarDate !== null && target180 >= firstBarDate
          ? findFirstBarOnOrAfter(daily0050Bars, target180)
          : null;

    const fwd30 =
      prevSc.fwd_30d_ret !== null && prevSc.fwd_30d_ret !== undefined
        ? prevSc.fwd_30d_ret
        : bar30
          ? roundTo((bar30.bar.close - entryClose) / entryClose, 6)
          : null;
    const fwd90 =
      prevSc.fwd_90d_ret !== null && prevSc.fwd_90d_ret !== undefined
        ? prevSc.fwd_90d_ret
        : bar90
          ? roundTo((bar90.bar.close - entryClose) / entryClose, 6)
          : null;
    const fwd180 =
      prevSc.fwd_180d_ret !== null && prevSc.fwd_180d_ret !== undefined
        ? prevSc.fwd_180d_ret
        : bar180
          ? roundTo((bar180.bar.close - entryClose) / entryClose, 6)
          : null;

    let mdd90 = prevSc.mdd_90d !== null && prevSc.mdd_90d !== undefined ? prevSc.mdd_90d : null;
    if (mdd90 === null && hasFullEntryCoverage && bar90) {
      let peak = entryClose;
      let maxDd = 0;
      for (const b of daily0050Bars) {
        if (b.trade_date <= entryDate) continue;
        if (b.trade_date > bar90.bar.trade_date) break;
        if (b.close > peak) peak = b.close;
        const dd = (b.close - peak) / peak;
        if (dd < maxDd) maxDd = dd;
      }
      mdd90 = roundTo(maxDd, 6);
    }

    let falseAlarm =
      prevSc.false_alarm !== null && prevSc.false_alarm !== undefined ? prevSc.false_alarm : null;
    if (falseAlarm === null && fwd90 !== null && mdd90 !== null) {
      falseAlarm =
        rec.regime_light === REGIME_LIGHTS.RED ? fwd90 >= redMinGain && mdd90 > redMaxMdd : false;
    }

    return {
      ...rec,
      scorecard: {
        fwd_30d_ret: fwd30,
        fwd_90d_ret: fwd90,
        fwd_180d_ret: fwd180,
        mdd_90d: mdd90,
        false_alarm: falseAlarm
      }
    };
  });
}

/**
 * Resolves zero-lookahead NDC signal for a given `weekDate` (YYYY-MM-DD).
 * Priority:
 *   1. Manual config override (`overrides.ndc_score !== null`)
 *   2. Latest officially published NDC observation where `published_date <= weekDate`
 *   3. Fallback to previous valid NDC record if live fetch failed
 *   4. null (pending_data) if unavailable
 */
function resolveNdcForWeek(weekDate, { overrides = {}, ndcObservations = [], ndcFallback = null } = {}) {
  if (typeof overrides.ndc_score === 'number' && Number.isFinite(overrides.ndc_score)) {
    return {
      ndc_score: overrides.ndc_score,
      ndc_light: overrides.ndc_light || deriveNdcLightFromScore(overrides.ndc_score),
      ndc_month: overrides.ndc_score_as_of || null,
      ndc_source: 'MANUAL_OVERRIDE'
    };
  }

  if (Array.isArray(ndcObservations) && ndcObservations.length > 0) {
    let best = null;
    for (let i = ndcObservations.length - 1; i >= 0; i--) {
      if (ndcObservations[i].published_date <= weekDate) {
        best = ndcObservations[i];
        break;
      }
    }
    if (best) {
      return {
        ndc_score: best.ndc_score,
        ndc_light: best.ndc_light || deriveNdcLightFromScore(best.ndc_score),
        ndc_month: best.data_month,
        ndc_source: 'DATA_GOV_TW_DATASET_6099'
      };
    }
  }

  if (ndcFallback && typeof ndcFallback.ndc_score === 'number' && Number.isFinite(ndcFallback.ndc_score)) {
    return {
      ndc_score: ndcFallback.ndc_score,
      ndc_light: ndcFallback.ndc_light || deriveNdcLightFromScore(ndcFallback.ndc_score),
      ndc_month: ndcFallback.ndc_month || null,
      ndc_source: 'FALLBACK_PREVIOUS_VALID'
    };
  }

  return {
    ndc_score: null,
    ndc_light: null,
    ndc_month: null,
    ndc_source: 'UNAVAILABLE'
  };
}

/**
 * Evaluates a full weekly series deterministically (zero-lookahead) and backfills scorecards.
 */
function evaluateWeeklyRegimeSeries({
  weeklyAnchors,
  cleanedSeries,
  thresholdConfig,
  overrides = {},
  ndcObservations = [],
  ndcFallback = null,
  initialState = null
}) {
  const chk = validateThresholdConfig(thresholdConfig);
  if (!chk.valid) {
    throw new Error(`INVALID_THRESHOLD_CONFIG: ${chk.reason}`);
  }

  const debounceWeeks = thresholdConfig.debounce_consecutive_weeks;
  let state = initialState;
  const records = [];

  for (const anchor of weeklyAnchors) {
    const metrics = computeWeeklyMetricsAtAnchor(anchor, cleanedSeries, thresholdConfig);
    if (!metrics) continue;

    const resolvedNdc = resolveNdcForWeek(anchor.week_friday, {
      overrides,
      ndcObservations,
      ndcFallback
    });
    const weekOverrides = {
      ...overrides,
      ndc_score: resolvedNdc.ndc_score
    };

    const scored = scoreDimensions(metrics, weekOverrides, thresholdConfig);
    const nextState = stepDebounceState(state, scored.raw_light, debounceWeeks);
    state = nextState;

    records.push({
      week_date: anchor.week_friday,
      tw_0050_date: metrics.tw_0050_date,
      holiday_shifted: anchor.holiday_shifted,
      tw_0050_close: metrics.tw_0050_close,
      ma200: metrics.ma200,
      dist_ma200: metrics.dist_ma200,
      ma200_slope_20d: metrics.ma200_slope_20d,
      ewt_date: metrics.ewt_date,
      ewt_close: metrics.ewt_close,
      ewt_ma200: metrics.ewt_ma200,
      ewt_dist_ma200: metrics.ewt_dist_ma200,
      tnx_date: metrics.tnx_date,
      tnx_close: metrics.tnx_close,
      usdtwd_date: metrics.usdtwd_date,
      usdtwd_close: metrics.usdtwd_close,
      usdtwd_ma20: metrics.usdtwd_ma20,
      usdtwd_dist_ma20: metrics.usdtwd_dist_ma20,
      ndc_score: resolvedNdc.ndc_score,
      ndc_light: resolvedNdc.ndc_light,
      ndc_month: resolvedNdc.ndc_month,
      ndc_source: resolvedNdc.ndc_source,
      pe_pr: scored.inputs_used.pe_pr,
      scores: {
        s1_price: scored.s1_price,
        s2_macro: scored.s2_macro,
        s3_valuation: scored.s3_valuation,
        s4_fx: scored.s4_fx
      },
      dimension_status: scored.dimension_status,
      active_dimensions: scored.active_dimensions,
      score_raw_sum: scored.score_raw_sum,
      score_total: scored.score_total,
      raw_light: scored.raw_light,
      regime_light: nextState.regime_light,
      pending_light: nextState.pending_light,
      pending_weeks: nextState.pending_weeks,
      is_switch: nextState.is_switch,
      scorecard: {
        fwd_30d_ret: null,
        fwd_90d_ret: null,
        fwd_180d_ret: null,
        mdd_90d: null,
        false_alarm: null
      }
    });
  }

  return backfillScorecards(records, cleanedSeries['0050.TW'] || [], thresholdConfig);
}

module.exports = {
  REGIME_LIGHTS,
  DEFAULT_CONFIG_PATH,
  loadThresholdConfig,
  validateThresholdConfig,
  computeWeeklyMetricsAtAnchor,
  mapScoreToLight,
  scoreDimensions,
  stepDebounceState,
  resolveNdcForWeek,
  backfillScorecards,
  evaluateWeeklyRegimeSeries
};
