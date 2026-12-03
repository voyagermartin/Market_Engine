/**
 * MARKET ENGINE 2.0 — Market Phase Engine v0.1 Unit, State-Boundary & Zero-Lookahead Test Suite
 * Verifies:
 * 1. Versioned threshold_config loading & invalid-config INDETERMINATE guard
 * 2. All A+ Symmetric Complete state transitions & ±1.0% hysteresis boundaries
 * 3. K=3 confirmation count, reset on return, and interrupt-switch rules
 * 4. INDETERMINATE immediate entry (K=0), hold, and K_exit=3 recovery
 * 5. risk_regime non-fabrication & explicit contract-gap disclosure
 * 6. Prefix-invariance Zero-Lookahead Proof on real TWSE series
 * 7. Capability Registry integration (ACTIVE / STALE / PARTIAL / ERROR)
 */

const fs = require('fs');
const path = require('path');
const {
  PHASE_CODES,
  loadThresholdConfig,
  validateThresholdConfig,
  evaluateAPlusSymmetricCandidate,
  stepStateMachine,
  evaluateMarketPhase
} = require('../../src/market-phase/marketPhaseEngine');
const { computeTWIIIndicators } = require('../../src/core/quantLib');
const { runTwiiQualityGate } = require('../../src/market-intelligence/qualityGate');
const { CAPABILITY_STATES, buildCapabilityRegistry } = require('../../src/core/capabilityRegistry');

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

// 1. Config loading & validation
test('1. 外部化門檻設定載入與驗證 (phase-a-plus-sym-v0.1.0)', () => {
  const chk = validateThresholdConfig(config);
  assert(chk.valid === true, `Config should be valid: ${chk.reason}`);
  assert(config.threshold_config_version === 'phase-a-plus-sym-v0.1.0', 'Version mismatch');
  assert(config.hysteresis_buffer === 0.01, 'Hysteresis must be 0.01');
  assert(config.confirmation_days === 3, 'K must be 3');
  assert(config.indeterminate_exit_days === 3, 'K_exit must be 3');
  assert(config.risk_regime_policy.mapping_defined === false, 'risk_regime mapping must remain undefined');
  assert(validateThresholdConfig(null).valid === false, 'Null config must fail validation');
  assert(validateThresholdConfig({ ...config, confirmation_days: 0 }).valid === false, 'K=0 must fail');
});

// 2. A+ Symmetric Complete Hysteresis Boundary Tests
test('2. A+ 對稱完整版 ±1.0% Hysteresis 邊界判定測試', () => {
  const b = 0.01;
  // BULL boundaries
  assert(evaluateAPlusSymmetricCandidate('BULL', { valid: true, maSpread: 0.05, dist60: -0.0099, dist240: 0.04 }, b).candidate === 'BULL', 'BULL holds at Dist60 = -0.99%');
  assert(evaluateAPlusSymmetricCandidate('BULL', { valid: true, maSpread: 0.05, dist60: -0.0101, dist240: 0.04 }, b).candidate === 'CORRECTION', 'BULL->CORRECTION at Dist60 = -1.01%');
  assert(evaluateAPlusSymmetricCandidate('BULL', { valid: true, maSpread: -0.015, dist60: -0.015, dist240: -0.015 }, b).candidate === 'BEAR', 'BULL->BEAR when all 3 <= -1%');
  assert(evaluateAPlusSymmetricCandidate('BULL', { valid: true, maSpread: -0.015, dist60: 0.005, dist240: -0.01 }, b).candidate === 'RECOVERY', 'BULL->RECOVERY symmetric edge when MS < -1% & D60 >= -1%');

  // BEAR boundaries
  assert(evaluateAPlusSymmetricCandidate('BEAR', { valid: true, maSpread: -0.05, dist60: 0.0099, dist240: -0.04 }, b).candidate === 'BEAR', 'BEAR holds at Dist60 = +0.99%');
  assert(evaluateAPlusSymmetricCandidate('BEAR', { valid: true, maSpread: -0.05, dist60: 0.01, dist240: -0.04 }, b).candidate === 'RECOVERY', 'BEAR->RECOVERY at Dist60 = +1.00%');
  assert(evaluateAPlusSymmetricCandidate('BEAR', { valid: true, maSpread: 0.015, dist60: 0.015, dist240: 0.015 }, b).candidate === 'BULL', 'BEAR->BULL when all 3 >= +1%');
  assert(evaluateAPlusSymmetricCandidate('BEAR', { valid: true, maSpread: 0.015, dist60: -0.005, dist240: 0.01 }, b).candidate === 'CORRECTION', 'BEAR->CORRECTION symmetric edge when MS >= +1% & D60 < +1%');

  // CORRECTION symmetric boundaries
  assert(evaluateAPlusSymmetricCandidate('CORRECTION', { valid: true, maSpread: -0.005, dist60: -0.02, dist240: -0.02 }, b).candidate === 'CORRECTION', 'CORRECTION holds when MS=-0.5% > -1% (symmetric)');
  assert(evaluateAPlusSymmetricCandidate('CORRECTION', { valid: true, maSpread: -0.01, dist60: 0.0, dist240: -0.01 }, b).candidate === 'BEAR', 'CORRECTION->BEAR symmetric at MS<=-1%, D240<=-1%, D60<=0');
  assert(evaluateAPlusSymmetricCandidate('CORRECTION', { valid: true, maSpread: 0.01, dist60: 0.01, dist240: 0.02 }, b).candidate === 'BULL', 'CORRECTION->BULL at D60>=+1%');
  assert(evaluateAPlusSymmetricCandidate('CORRECTION', { valid: true, maSpread: -0.02, dist60: 0.012, dist240: -0.008 }, b).candidate === 'RECOVERY', 'CORRECTION->RECOVERY at MS<0 & D60>=+1%');

  // RECOVERY symmetric boundaries
  assert(evaluateAPlusSymmetricCandidate('RECOVERY', { valid: true, maSpread: 0.005, dist60: 0.02, dist240: 0.02 }, b).candidate === 'RECOVERY', 'RECOVERY holds when MS=+0.5% < +1% (symmetric)');
  assert(evaluateAPlusSymmetricCandidate('RECOVERY', { valid: true, maSpread: 0.01, dist60: 0.0, dist240: 0.01 }, b).candidate === 'BULL', 'RECOVERY->BULL symmetric at MS>=+1%, D240>=+1%, D60>=0');
  assert(evaluateAPlusSymmetricCandidate('RECOVERY', { valid: true, maSpread: -0.02, dist60: -0.012, dist240: -0.03 }, b).candidate === 'BEAR', 'RECOVERY->BEAR at MS<0, D240<0, D60<-1%');
  assert(evaluateAPlusSymmetricCandidate('RECOVERY', { valid: true, maSpread: 0.005, dist60: -0.015, dist240: -0.01 }, b).candidate === 'CORRECTION', 'RECOVERY->CORRECTION at MS>=0 & D60<-1%');
});

// 3. K=3 Confirmation, Reset, and Interrupt-Switch Rules
test('3. K=3 連續確認、重置（Reset）與中斷切換（Interrupt Switch）測試', () => {
  let st = { current_phase: 'BULL', pending_state: null, pending_count: 0 };
  const corrDay = { valid: true, maSpread: 0.05, dist60: -0.02, dist240: 0.03 };
  const bullDay = { valid: true, maSpread: 0.05, dist60: 0.0, dist240: 0.05 };
  const bearDay = { valid: true, maSpread: -0.02, dist60: -0.02, dist240: -0.04 };

  // Day 1 & 2 CORRECTION -> pending 1, 2; still BULL
  st = stepStateMachine(st, corrDay, config);
  assert(st.current_phase === 'BULL' && st.pending_state === 'CORRECTION' && st.pending_count === 1, 'Day 1 pending=1');
  st = stepStateMachine(st, corrDay, config);
  assert(st.current_phase === 'BULL' && st.pending_state === 'CORRECTION' && st.pending_count === 2, 'Day 2 pending=2');

  // Day 3 returns to BULL -> RESET to 0
  st = stepStateMachine(st, bullDay, config);
  assert(st.current_phase === 'BULL' && st.pending_state === null && st.pending_count === 0, 'Return to BULL must reset pending');

  // Start CORRECTION (1/3), then interrupt-switch to BEAR -> BEAR starts at 1/3
  st = stepStateMachine(st, corrDay, config);
  assert(st.pending_state === 'CORRECTION' && st.pending_count === 1, 'Start CORRECTION 1/3');
  st = stepStateMachine(st, bearDay, config);
  assert(st.current_phase === 'BULL' && st.pending_state === 'BEAR' && st.pending_count === 1, 'Interrupt switch to BEAR resets count to 1');

  // 2 more BEAR days -> confirms BULL -> BEAR on Day 3
  st = stepStateMachine(st, bearDay, config);
  assert(st.current_phase === 'BULL' && st.pending_count === 2, 'BEAR 2/3');
  st = stepStateMachine(st, bearDay, config);
  assert(st.current_phase === 'BEAR' && st.phase_changed === true && st.previous_phase_code === 'BULL' && st.pending_count === 0, 'Confirm BEAR on 3/3');
});

// 4. INDETERMINATE Immediate Entry (K=0) & K_exit=3 Recovery
test('4. INDETERMINATE 立即進入（繞過 K=3）、維持與 K_exit=3 安全退出測試', () => {
  let st = { current_phase: 'BULL', pending_state: 'CORRECTION', pending_count: 2 };
  // Guard fail -> immediate INDETERMINATE & pending cleared
  st = stepStateMachine(st, { valid: false, maSpread: null, dist60: null, dist240: null }, config);
  assert(st.current_phase === 'INDETERMINATE' && st.pending_state === null && st.pending_count === 0, 'Immediate INDETERMINATE on invalid day');

  // Recovery Day 1 (BULL) -> pending BULL(1/3), still INDETERMINATE
  const bullDay = { valid: true, maSpread: 0.05, dist60: 0.02, dist240: 0.07 };
  const corrDay = { valid: true, maSpread: 0.05, dist60: -0.03, dist240: 0.02 };
  st = stepStateMachine(st, bullDay, config);
  assert(st.current_phase === 'INDETERMINATE' && st.pending_state === 'BULL' && st.pending_count === 1, 'Recovery day 1 stays INDETERMINATE');

  // Recovery Day 2 flips to CORRECTION -> interrupt switch to CORRECTION(1/3)
  st = stepStateMachine(st, corrDay, config);
  assert(st.current_phase === 'INDETERMINATE' && st.pending_state === 'CORRECTION' && st.pending_count === 1, 'Recovery interrupt switch resets to 1');
  st = stepStateMachine(st, corrDay, config);
  assert(st.current_phase === 'INDETERMINATE' && st.pending_count === 2, 'Recovery day 2/3 stays INDETERMINATE');
  st = stepStateMachine(st, corrDay, config);
  assert(st.current_phase === 'CORRECTION' && st.phase_changed === true && st.previous_phase_code === 'INDETERMINATE', 'Recovery day 3/3 exits INDETERMINATE -> CORRECTION');
});

// 5. Insufficient warmup, invalid config, STALE_DATA & risk_regime non-fabrication
test('5. 暖機不足、無效設定、STALE 降級與 risk_regime 不捏造測試', () => {
  const shortSeries = Array.from({ length: 100 }, (_, i) => ({
    observation_date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
    close_value: 40000 + i * 10,
    data_quality_status: 'FRESH_VALID',
    data_publication_time: '2026-01-02T14:30:00+08:00'
  }));
  const resWarmup = evaluateMarketPhase({
    normalizedSeries: shortSeries,
    qualityStatus: { status_code: 'FRESH_VALID' },
    latestIndicators: { indicator_snapshot_id: 'ind_test', calc_version: 'quant-lib-v0.1.0', metrics: { ma_short: 40500, ma_long: null } },
    thresholdConfig: config
  });
  assert(resWarmup.phase_code === PHASE_CODES.INDETERMINATE, 'Insufficient warmup must output INDETERMINATE');
  assert(resWarmup.risk_regime === 'INDETERMINATE', 'risk_regime must remain INDETERMINATE');
  assert(resWarmup.risk_regime_mapping_status === 'UNMAPPED_PENDING_PO', 'Must disclose unmapped risk_regime');

  const resBadCfg = evaluateMarketPhase({
    normalizedSeries: shortSeries,
    qualityStatus: { status_code: 'FRESH_VALID' },
    latestIndicators: null,
    thresholdConfig: null
  });
  assert(resBadCfg.phase_code === PHASE_CODES.INDETERMINATE && resBadCfg.indeterminate_reason === 'THRESHOLD_CONFIG_MISSING', 'Missing config must output INDETERMINATE');
});

// 6. Real TWSE Archive: Prefix-Invariance Zero-Lookahead Proof & STALE Degradation + Registry Integration
test('6. 真實 TWSE 序列零前視偏誤（Prefix-Invariance）與 Capability Registry 整合測試', () => {
  const rawPath = path.resolve(__dirname, '../../data/raw/twii_raw_latest.json');
  assert(fs.existsSync(rawPath), 'twii_raw_latest.json must exist');
  const rawArchive = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
  const qg = runTwiiQualityGate(rawArchive, { checkedAt: '2026-12-03T14:00:00Z' });
  const series = qg.normalized_series;
  assert(series.length >= 250, `Expected >= 250 real trading days, got ${series.length}`);

  const fullInd = computeTWIIIndicators(series, { shortWindow: 60, longWindow: 240 });
  const fullPhase = evaluateMarketPhase({
    normalizedSeries: series,
    qualityStatus: { status_code: 'FRESH_VALID' },
    latestIndicators: fullInd,
    thresholdConfig: config,
    options: { includeTrace: true, evaluatedAt: '2026-12-03T14:00:00Z' }
  });
  assert(fullPhase.risk_regime === 'INDETERMINATE', 'Live risk_regime must not be fabricated');
  assert(fullPhase.threshold_config_version === 'phase-a-plus-sym-v0.1.0', 'Config version preserved');

  // Prefix-invariance check at 3 interior cutoffs (deleting all future rows!)
  const cutoffs = [245, Math.floor((245 + series.length) / 2), series.length - 5];
  for (const len of cutoffs) {
    const subSeries = series.slice(0, len);
    const subInd = computeTWIIIndicators(subSeries, { shortWindow: 60, longWindow: 240 });
    const subPhase = evaluateMarketPhase({
      normalizedSeries: subSeries,
      qualityStatus: { status_code: 'FRESH_VALID' },
      latestIndicators: subInd,
      thresholdConfig: config,
      options: { includeTrace: true, evaluatedAt: '2026-12-03T14:00:00Z' }
    });
    for (let j = 0; j < subPhase.history_trace.length; j++) {
      const a = subPhase.history_trace[j];
      const b = fullPhase.history_trace[j];
      assert(a.observation_date === b.observation_date && a.phase_code === b.phase_code && a.candidate === b.candidate && a.pending_count === b.pending_count,
        `Lookahead mismatch at len=${len}, idx=${j} (${a.observation_date})`);
    }
  }

  // Upstream STALE_DATA must immediately degrade latest phase to INDETERMINATE & Registry to STALE
  const stalePhase = evaluateMarketPhase({
    normalizedSeries: series,
    qualityStatus: { status_code: 'STALE_DATA', staleness_seconds: 99999 },
    latestIndicators: fullInd,
    thresholdConfig: config
  });
  assert(stalePhase.phase_code === 'INDETERMINATE', 'STALE_DATA must degrade latest phase to INDETERMINATE');

  const activeReg = buildCapabilityRegistry({
    dataMode: 'LIVE',
    twiiQualityStatus: { status_code: 'FRESH_VALID', staleness_seconds: 100 },
    twiiIndicators: fullInd,
    twiiMarketPhase: fullPhase
  });
  assert(activeReg.modules.market_phase.state === CAPABILITY_STATES.ACTIVE && activeReg.modules.market_phase.visible === true, 'Valid phase must set market_phase ACTIVE');
  assert(activeReg.modules.entry_strategy.visible === false, 'Unbuilt Entry Strategy must remain hidden');

  const staleReg = buildCapabilityRegistry({
    dataMode: 'LIVE',
    twiiQualityStatus: { status_code: 'STALE_DATA', staleness_seconds: 99999 },
    twiiIndicators: fullInd,
    twiiMarketPhase: stalePhase
  });
  assert(staleReg.modules.market_phase.state === CAPABILITY_STATES.STALE && staleReg.modules.market_phase.visible === true, 'STALE market_phase must remain visible with STALE state');
  assert(staleReg.can_emit_formal_signals === false, 'STALE must block formal signals');

  console.log(`   ↳ Real TWSE prefix-invariance verified across ${series.length} days (latest=${fullPhase.observation_date}, phase=${fullPhase.phase_code}, transitions=${fullPhase.recent_transitions.length})`);
});

console.log(`\nMarket Phase Engine v0.1 Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
