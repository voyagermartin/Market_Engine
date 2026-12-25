/**
 * MARKET ENGINE 2.0 — Phase 1 Regime Light Engine Unit Tests
 * Verifies:
 * 1. Externalized threshold config loading & validation
 * 2. quantLib computeSMA / computeDist integration (200MA, 20d slope, USDTWD 20MA)
 * 3. 4-dimension scoring (default null ndc_score/pe_pr vs manual overrides)
 * 4. Traffic light thresholds (0~1.0 GREEN, 1.5~2.5 YELLOW, 3.0~4.0 RED)
 * 5. 2-week consecutive debounce switching & is_switch flag
 * 6. Post-hoc scorecard backfill (unmatured null vs matured fwd_30d/90d/180d, mdd_90d, false_alarm)
 */

const {
  REGIME_LIGHTS,
  loadThresholdConfig,
  validateThresholdConfig,
  mapScoreToLight,
  scoreDimensions,
  stepDebounceState,
  resolveNdcForWeek,
  backfillScorecards,
  evaluateWeeklyRegimeSeries
} = require('../../src/regime-monitor/regimeLightEngine');
const { buildWeeklyAnchors, shiftDateStr } = require('../../src/regime-monitor/weeklyQualityGate');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${name}: ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const config = loadThresholdConfig();

// 1. Config validation
test('1. 外部化門檻設定載入與驗證 (regime-monitor-v0.1.0)', () => {
  const chk = validateThresholdConfig(config);
  assert(chk.valid === true, `Config should be valid: ${chk.reason}`);
  assert(config.windows.ma200_days === 200, 'ma200_days must be 200');
  assert(config.windows.ma20_days === 20, 'ma20_days must be 20');
  assert(config.windows.min_history_trading_days === 260, 'min_history_trading_days must be 260');
  assert(config.weights.s1_price === 1.0 && config.weights.s4_fx === 1.0, 'default weights must be 1.0');
  assert(config.debounce_consecutive_weeks === 2, 'debounce must be 2 weeks');
  assert(config.manual_overrides.ndc_score === null && config.manual_overrides.pe_pr === null, 'manual overrides default null');
  assert(validateThresholdConfig(null).valid === false, 'null config must fail');
  assert(validateThresholdConfig({ ...config, debounce_consecutive_weeks: 0 }).valid === false, 'debounce=0 must fail');
});

// 2. Score to light mapping
test('2. 紅黃綠三色燈號分數區間映射 (0~1.0 GREEN / 1.5~2.5 YELLOW / 3.0~4.0 RED)', () => {
  assert(mapScoreToLight(0.0, config) === REGIME_LIGHTS.GREEN, '0.0 -> GREEN');
  assert(mapScoreToLight(1.0, config) === REGIME_LIGHTS.GREEN, '1.0 -> GREEN');
  assert(mapScoreToLight(1.5, config) === REGIME_LIGHTS.YELLOW, '1.5 -> YELLOW');
  assert(mapScoreToLight(2.5, config) === REGIME_LIGHTS.YELLOW, '2.5 -> YELLOW');
  assert(mapScoreToLight(3.0, config) === REGIME_LIGHTS.RED, '3.0 -> RED');
  assert(mapScoreToLight(4.0, config) === REGIME_LIGHTS.RED, '4.0 -> RED');
});

// 3. 4-dimension scoring without manual overrides (ndc_score=null, pe_pr=null)
test('3. 四維度評分（ndc_score / pe_pr 缺值回傳 null 並標記 pending_data，採動態有效權重）', () => {
  const bullMetrics = {
    tw_0050_close: 65,
    ma200: 60,
    ma200_slope_20d: 0.015,
    ewt_dist_ma200: 0.08,
    tnx_close: 3.9,
    usdtwd_dist_ma20: -0.004
  };
  const bull = scoreDimensions(bullMetrics, { ndc_score: null, pe_pr: null }, config);
  assert(bull.s1_price === 0 && bull.s4_fx === 0, 'Active s1/s4 should score 0');
  assert(bull.s2_macro === null && bull.s3_valuation === null, 'Missing ndc_score/pe_pr must yield null');
  assert(
    bull.dimension_status.s2_macro === 'pending_data' &&
      bull.dimension_status.s3_valuation === 'pending_data',
    'Missing dimensions must be marked pending_data'
  );
  assert(bull.active_dimensions === '2/4', `Expected active_dimensions=2/4, got ${bull.active_dimensions}`);
  assert(bull.score_total === 0 && bull.raw_light === REGIME_LIGHTS.GREEN, 'Bull total=0 -> GREEN');

  // Mixed case (like 2026-12-18: s1=0.5, s4=0.5, high TNX & weak EWT, but ndc/pe_pr=null -> must NOT inflate to RED)
  const mixedMetrics = {
    tw_0050_close: 90,
    ma200: 97.9,
    ma200_slope_20d: 0.017,
    ewt_dist_ma200: -0.18,
    tnx_close: 4.98,
    usdtwd_dist_ma20: 0.003
  };
  const mixed = scoreDimensions(mixedMetrics, { ndc_score: null, pe_pr: null }, config);
  assert(mixed.s1_price === 0.5 && mixed.s4_fx === 0.5, 'Active s1=0.5, s4=0.5');
  assert(mixed.s2_macro === null && mixed.s3_valuation === null, 's2/s3 must remain null');
  assert(mixed.score_raw_sum === 1.0 && mixed.score_total === 2.0, `Expected normalized score_total=2.0, got ${mixed.score_total}`);
  assert(mixed.raw_light === REGIME_LIGHTS.YELLOW, `Must be YELLOW (not RED), got ${mixed.raw_light}`);

  // Mild case (like 2026-12-25: s1=0.5, s4=0 -> raw 0.5/2.0 -> normalized 1.0 -> GREEN)
  const mildMetrics = { ...mixedMetrics, usdtwd_dist_ma20: -0.001 };
  const mild = scoreDimensions(mildMetrics, { ndc_score: null, pe_pr: null }, config);
  assert(mild.score_raw_sum === 0.5 && mild.score_total === 1.0 && mild.raw_light === REGIME_LIGHTS.GREEN, 'Normalized 1.0 -> GREEN');
});

// 4. 4-dimension scoring WITH manual overrides
test('4. 四維度評分（手動覆寫 ndc_score 與 pe_pr 生效，active_dimensions=4/4）', () => {
  const metrics = {
    tw_0050_close: 65,
    ma200: 60,
    ma200_slope_20d: 0.01,
    ewt_dist_ma200: 0.08,
    tnx_close: 4.6,
    usdtwd_dist_ma20: -0.002
  };
  const scored = scoreDimensions(metrics, { ndc_score: 40, pe_pr: 90 }, config);
  assert(scored.active_dimensions === '4/4', 'All 4 dimensions active');
  assert(scored.dimension_status.s2_macro === 'active' && scored.dimension_status.s3_valuation === 'active', 's2/s3 active');
  assert(scored.s2_macro === 1.0, `Expected s2_macro=1.0 (overheat+high tnx), got ${scored.s2_macro}`);
  assert(scored.s3_valuation === 1.0, `Expected s3_valuation=1.0 (pe_pr>=85), got ${scored.s3_valuation}`);
  assert(scored.score_total === 2.0 && scored.raw_light === REGIME_LIGHTS.YELLOW, 'Score 2.0 -> YELLOW');
  assert(scored.inputs_used.ndc_score === 40 && scored.inputs_used.pe_pr === 90, 'Overrides recorded');
});

// 5. 2-week consecutive debounce switching
test('5. 防抖動換燈狀態機（連續 2 週達標才切換並標記 is_switch: true）', () => {
  let st = stepDebounceState(null, 'GREEN', 2);
  assert(st.regime_light === 'GREEN' && st.is_switch === false, 'Initial week sets GREEN without switch');

  // Week 2: single spike to YELLOW -> stay GREEN, pending_weeks=1
  st = stepDebounceState(st, 'YELLOW', 2);
  assert(st.regime_light === 'GREEN' && st.pending_light === 'YELLOW' && st.pending_weeks === 1 && st.is_switch === false, 'Week 1 of YELLOW must not switch');

  // Week 3: back to GREEN -> reset pending
  st = stepDebounceState(st, 'GREEN', 2);
  assert(st.regime_light === 'GREEN' && st.pending_light === null && st.pending_weeks === 0 && st.is_switch === false, 'Return to GREEN resets pending');

  // Week 4: YELLOW (1/2)
  st = stepDebounceState(st, 'YELLOW', 2);
  assert(st.regime_light === 'GREEN' && st.pending_weeks === 1 && st.is_switch === false, 'YELLOW 1/2');

  // Week 5: YELLOW (2/2) -> switch!
  st = stepDebounceState(st, 'YELLOW', 2);
  assert(st.regime_light === 'YELLOW' && st.is_switch === true && st.pending_weeks === 0, 'YELLOW 2/2 switches and sets is_switch=true');

  // Week 6: stay YELLOW -> is_switch=false
  st = stepDebounceState(st, 'YELLOW', 2);
  assert(st.regime_light === 'YELLOW' && st.is_switch === false, 'Holding YELLOW sets is_switch=false');
});

// 6. Scorecard backfill (matured vs unmatured)
test('6. 事後記分卡自動回填（未到期為 null，已到期回填 fwd_30d/90d/180d, mdd_90d, false_alarm）', () => {
  const daily0050 = [];
  let cursor = '2025-01-02';
  for (let i = 0; i < 220; i++) {
    // Simple weekday progression with a dip in the middle and rally after
    const dow = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      let price = 100;
      if (i > 10 && i <= 30) price = 95; // -5% drawdown
      else if (i > 30) price = 112; // +12% rally
      daily0050.push({ trade_date: cursor, close: price });
    }
    cursor = shiftDateStr(cursor, 1);
  }

  const earlyDate = daily0050[0].trade_date;
  const recentDate = daily0050[daily0050.length - 5].trade_date;

  const records = [
    { week_date: earlyDate, tw_0050_date: earlyDate, tw_0050_close: 100, regime_light: 'RED' },
    { week_date: recentDate, tw_0050_date: recentDate, tw_0050_close: 112, regime_light: 'GREEN' }
  ];

  const backfilled = backfillScorecards(records, daily0050, config);
  const earlySc = backfilled[0].scorecard;
  const recentSc = backfilled[1].scorecard;

  assert(earlySc.fwd_30d_ret !== null, 'Early record should have matured fwd_30d_ret');
  assert(earlySc.fwd_90d_ret === 0.12, `Expected fwd_90d_ret=0.12, got ${earlySc.fwd_90d_ret}`);
  assert(earlySc.fwd_180d_ret === 0.12, `Expected fwd_180d_ret=0.12, got ${earlySc.fwd_180d_ret}`);
  assert(earlySc.mdd_90d === -0.05, `Expected mdd_90d=-0.05, got ${earlySc.mdd_90d}`);
  assert(earlySc.false_alarm === true, 'RED light with +12% 90d return and only -5% MDD should flag false_alarm=true');

  assert(
    recentSc.fwd_30d_ret === null &&
      recentSc.fwd_90d_ret === null &&
      recentSc.fwd_180d_ret === null &&
      recentSc.mdd_90d === null &&
      recentSc.false_alarm === null,
    'Unmatured recent record must keep all scorecard fields null'
  );
});

// 7. Full synthetic series evaluation (quantLib 200MA + slope + 20MA)
test('7. 完整模擬序列評估（200MA / 20日斜率 / USDTWD 20MA 整合驗證）', () => {
  const series = { '0050.TW': [], EWT: [], '^TNX': [], 'USDTWD=X': [] };
  let cursor = '2025-01-02';
  let count = 0;
  while (count < 280) {
    const dow = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      series['0050.TW'].push({ trade_date: cursor, close: Number((50 + count * 0.08).toFixed(2)) });
      series.EWT.push({ trade_date: cursor, close: Number((50 + count * 0.05).toFixed(4)) });
      series['^TNX'].push({ trade_date: cursor, close: 4.0 });
      series['USDTWD=X'].push({ trade_date: cursor, close: Number((32.5 - count * 0.002).toFixed(4)) });
      count++;
    }
    cursor = shiftDateStr(cursor, 1);
  }

  const anchors = buildWeeklyAnchors(series['0050.TW'], { minWarmupBars: 220 });
  assert(anchors.length >= 10, `Expected >=10 weekly anchors, got ${anchors.length}`);

  const weeks = evaluateWeeklyRegimeSeries({
    weeklyAnchors: anchors,
    cleanedSeries: series,
    thresholdConfig: config
  });
  assert(weeks.length === anchors.length, 'Every anchor should evaluate cleanly');
  const latest = weeks[weeks.length - 1];
  assert(latest.ma200 > 0 && latest.ma200_slope_20d > 0, 'Uptrend should have positive 200MA and slope');
  assert(latest.usdtwd_ma20 > 0 && latest.usdtwd_close < latest.usdtwd_ma20, 'Strengthening TWD below 20MA');
  assert(latest.regime_light === 'GREEN' && latest.score_total === 0, `Expected GREEN score 0, got ${latest.regime_light} (${latest.score_total})`);
});

// 8. Zero-lookahead NDC alignment, manual override priority, and fallback
test('8. 國發會景氣對策信號零前視對齊（次月27日發布）、手動覆寫優先與斷線沿用前值', () => {
  const obs = [
    { data_month: '2026-09', published_date: '2026-10-27', ndc_score: 41, ndc_light: '紅' },
    { data_month: '2026-10', published_date: '2026-11-27', ndc_score: 40, ndc_light: '紅' },
    { data_month: '2026-11', published_date: '2026-12-27', ndc_score: 36, ndc_light: '黃紅' }
  ];

  // On 2026-12-25, 2026-11 (published 12-27) is NOT yet published -> must use 2026-10 (40, 紅)
  const dec25 = resolveNdcForWeek('2026-12-25', { ndcObservations: obs });
  assert(dec25.ndc_month === '2026-10' && dec25.ndc_score === 40 && dec25.ndc_light === '紅', '2026-12-25 must use 2026-10 (zero-lookahead)');

  // On 2026-12-27, 2026-11 becomes available
  const dec27 = resolveNdcForWeek('2026-12-27', { ndcObservations: obs });
  assert(dec27.ndc_month === '2026-11' && dec27.ndc_score === 36 && dec27.ndc_light === '黃紅', '2026-12-27 should pick 2026-11');

  // Manual override beats live observations
  const manual = resolveNdcForWeek('2026-12-25', {
    overrides: { ndc_score: 28, ndc_score_as_of: '2026-11' },
    ndcObservations: obs
  });
  assert(manual.ndc_score === 28 && manual.ndc_light === '綠' && manual.ndc_source === 'MANUAL_OVERRIDE', 'Manual override must win');

  // Empty live observations -> fallback to previous valid NDC
  const fb = resolveNdcForWeek('2026-12-25', {
    ndcObservations: [],
    ndcFallback: { ndc_score: 40, ndc_light: '紅', ndc_month: '2026-10' }
  });
  assert(fb.ndc_score === 40 && fb.ndc_source === 'FALLBACK_PREVIOUS_VALID', 'Fallback to previous valid NDC must work');
});

console.log(`\nRegime Light Engine Tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
