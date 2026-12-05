/**
 * MARKET ENGINE 2.0 — Phase C: Pipeline Data Safety Guard Tests
 * Verifies no-overwrite on failure, non-official rejection, date regression block, and weekend/holiday no-op.
 */

const { validateCandidateSnapshot } = require('../../scripts/run_twii_pipeline');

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

function makeSnap(obsDate, close, status = 'FRESH_VALID') {
  return {
    market_overview: { observation_date: obsDate, close_value: close },
    data_quality: { status_code: status },
    indicators: { calc_version: 'quant-lib-v0.1.0' },
    market_phase: { phase_code: 'CORRECTION' }
  };
}

const officialRaw = { source_id: 'TWSE_MI_5MINS_HIST_OFFICIAL' };

test('PS-1. 非官方資料源一律阻斷（不覆蓋舊快照）', () => {
  const res = validateCandidateSnapshot({
    existingSnapshot: makeSnap('2026-12-04', 40963.46),
    candidateSnapshot: makeSnap('2026-12-07', 41100.0),
    rawArchive: { source_id: 'UNOFFICIAL_PROXY' },
    normalizedCount: 350
  });
  assert(res.action === 'ABORT' && res.reason === 'NON_OFFICIAL_SOURCE_REJECTED', `Unexpected: ${JSON.stringify(res)}`);
});

test('PS-2. 空資料或暖機樣本不足 (< 240) 一律阻斷（保留舊快照）', () => {
  const res = validateCandidateSnapshot({
    existingSnapshot: makeSnap('2026-12-04', 40963.46),
    candidateSnapshot: makeSnap('2026-12-07', 41100.0),
    rawArchive: officialRaw,
    normalizedCount: 120
  });
  assert(res.action === 'ABORT' && res.reason.startsWith('INSUFFICIENT_VALID_ROWS'), `Unexpected: ${JSON.stringify(res)}`);
});

test('PS-3. 品質閘門未達 FRESH_VALID (STALE_DATA / SOURCE_OUTAGE) 不發布', () => {
  const res = validateCandidateSnapshot({
    existingSnapshot: makeSnap('2026-12-04', 40963.46),
    candidateSnapshot: makeSnap('2026-12-04', 40963.46, 'STALE_DATA'),
    rawArchive: officialRaw,
    normalizedCount: 350
  });
  assert(res.action === 'ABORT' && res.reason.includes('STALE_DATA'), `Unexpected: ${JSON.stringify(res)}`);
});

test('PS-4. 觀測日期倒退 (12/03 < 12/04) 一律阻斷', () => {
  const res = validateCandidateSnapshot({
    existingSnapshot: makeSnap('2026-12-04', 40963.46),
    candidateSnapshot: makeSnap('2026-12-03', 42043.09),
    rawArchive: officialRaw,
    normalizedCount: 349
  });
  assert(res.action === 'ABORT' && res.reason.startsWith('DATE_REGRESSION_BLOCKED'), `Unexpected: ${JSON.stringify(res)}`);
});

test('PS-5. 週末／假日／同日重跑 (--skip-if-unchanged) 無新交易日時安全結束不重複寫入', () => {
  const res = validateCandidateSnapshot({
    existingSnapshot: makeSnap('2026-12-04', 40963.46),
    candidateSnapshot: makeSnap('2026-12-04', 40963.46),
    rawArchive: officialRaw,
    normalizedCount: 350,
    skipIfUnchanged: true
  });
  assert(res.action === 'SKIP_UNCHANGED', `Expected SKIP_UNCHANGED, got ${JSON.stringify(res)}`);
});

test('PS-6. 取得合法新交易日 (12/07 > 12/04) 允許寫入發布', () => {
  const res = validateCandidateSnapshot({
    existingSnapshot: makeSnap('2026-12-04', 40963.46),
    candidateSnapshot: makeSnap('2026-12-07', 41200.0),
    rawArchive: officialRaw,
    normalizedCount: 351,
    skipIfUnchanged: true
  });
  assert(res.action === 'WRITE', `Expected WRITE, got ${JSON.stringify(res)}`);
});

console.log(`\nPipeline Safety Guard Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
