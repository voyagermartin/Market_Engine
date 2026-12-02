/**
 * MARKET ENGINE 2.0 — Risk-Oriented Unit & Independent Cross-Validation Test Suite (TWII)
 */

const fs = require('fs');
const path = require('path');
const { parseRocDateToIso, runTwiiQualityGate } = require('../../src/market-intelligence/qualityGate');
const { computeTWIIIndicators } = require('../../src/core/quantLib');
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

// 1. ROC Date conversion boundary tests
test('1. 民國年日期轉換邊界測試 (含非法日期攔截)', () => {
  assert(parseRocDateToIso('115/12/02') === '2026-12-02', '115/12/02 should be 2026-12-02');
  assert(parseRocDateToIso('114/02/28') === '2025-02-28', '114/02/28 should be 2025-02-28');
  assert(parseRocDateToIso('114/02/30') === null, 'Invalid calendar date must return null');
  assert(parseRocDateToIso('bad-date') === null, 'Malformed date must return null');
});

// 2. Quality Gate quarantine & anomaly rejection tests
test('2. Quality Gate 異常資料隔離與零污染測試', () => {
  const mockRaw = {
    source_id: 'TEST_SRC',
    errors: [],
    batches: [
      {
        source_id: 'TEST_SRC',
        date_param: '20261201',
        stat: 'OK',
        data_acquisition_time: '2026-12-02T09:00:00Z',
        response_headers_whitelist: { 'content-type': 'application/json' },
        payload_sha256: 'a'.repeat(64),
        rows: [
          ['115/12/01', '41,000.00', '42,000.00', '40,500.00', '41,500.00'], // valid
          ['115/12/02', '-100.00', '42,000.00', '40,500.00', '41,500.00'],   // invalid negative
          ['115/12/03', '41,000.00', '40,000.00', '42,000.00', '41,500.00'], // high < low
          ['invalid', '41,000.00', '42,000.00', '40,500.00', 'NaN']          // malformed
        ]
      }
    ]
  };
  const res = runTwiiQualityGate(mockRaw, { checkedAt: '2026-12-02T10:00:00Z' });
  assert(res.normalized_series.length === 1, `Expected 1 valid row, got ${res.normalized_series.length}`);
  assert(res.quarantine_records.length === 3, `Expected 3 quarantined rows, got ${res.quarantine_records.length}`);
  assert(res.quality_status.status_code === 'FRESH_VALID', 'Valid single row within window should be FRESH_VALID');
});

// 3. Stale data detection & mathematical staleness_seconds
test('3. STALE_DATA 偵測與 staleness_seconds 精算測試', () => {
  const mockRaw = {
    source_id: 'TEST_SRC',
    errors: [],
    batches: [
      {
        source_id: 'TEST_SRC',
        date_param: '20261101',
        stat: 'OK',
        data_acquisition_time: '2026-11-27T08:30:00Z',
        response_headers_whitelist: {},
        payload_sha256: 'b'.repeat(64),
        rows: [['115/11/27', '23,010.00', '23,220.50', '22,980.10', '23,150.45']]
      }
    ]
  };
  // Checked 5 days later -> STALE_DATA
  const res = runTwiiQualityGate(mockRaw, {
    checkedAt: '2026-12-02T05:30:00Z',
    maxStalenessSeconds: 96 * 3600
  });
  assert(res.quality_status.status_code === 'STALE_DATA', 'Expected STALE_DATA');
  assert(res.quality_status.staleness_seconds === 5 * 86400, `Expected 432000s, got ${res.quality_status.staleness_seconds}`);
  assert(res.quality_status.degradation_action === 'SUSPEND_STRATEGY_SIGNALS', 'Expected SUSPEND_STRATEGY_SIGNALS');
});

// 4. Capability Registry rules (NOT_CONFIGURED hidden, STALE/ERROR visible, signals blocked)
test('4. Capability Registry 顯示規則與策略訊號阻斷測試', () => {
  const liveReg = buildCapabilityRegistry({
    dataMode: 'LIVE',
    twiiQualityStatus: { status_code: 'FRESH_VALID', staleness_seconds: 3600 },
    twiiIndicators: {
      window_sample_count: 280,
      metrics: { ma_short: 40000, dist_short: 0.03, ma_long: 38000, dist_long: 0.08 }
    }
  });
  assert(liveReg.modules.market_overview.state === CAPABILITY_STATES.ACTIVE, 'Overview should be ACTIVE');
  assert(liveReg.modules.market_overview.visible === true, 'Overview should be visible');
  assert(liveReg.modules.market_phase.state === CAPABILITY_STATES.NOT_CONFIGURED, 'Phase should be NOT_CONFIGURED');
  assert(liveReg.modules.market_phase.visible === false, 'NOT_CONFIGURED module MUST be hidden');
  assert(liveReg.can_emit_formal_signals === false, 'Formal strategy signals MUST be blocked when Phase is NOT_CONFIGURED');

  // Verify STALE is NEVER hidden
  const staleReg = buildCapabilityRegistry({
    dataMode: 'LIVE',
    twiiQualityStatus: { status_code: 'STALE_DATA', staleness_seconds: 500000 },
    twiiIndicators: null
  });
  assert(staleReg.modules.market_overview.state === CAPABILITY_STATES.STALE, 'Overview should be STALE');
  assert(staleReg.modules.market_overview.visible === true, 'STALE module MUST remain visible');
  assert(staleReg.modules.market_overview.showAlert === true, 'STALE module MUST show alert');
  assert(staleReg.can_emit_formal_signals === false, 'Formal signals MUST be blocked on STALE');
});

// 5. Independent Cross-Validation against real TWSE raw archive & live snapshot
test('5. 真實 TWII 官方資料獨立交叉驗證 (MA60 / MA240 / Dist60 / Dist240)', () => {
  const rawPath = path.resolve(__dirname, '../../data/raw/twii_raw_latest.json');
  const livePath = path.resolve(__dirname, '../../data/live/twii_live_snapshot.json');
  assert(fs.existsSync(rawPath) && fs.existsSync(livePath), 'Live snapshot must exist before cross-validation');

  const rawArchive = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
  const liveSnap = JSON.parse(fs.readFileSync(livePath, 'utf8'));

  // Independent reference parser & calculator (completely separate from quantLib)
  const map = new Map();
  for (const b of rawArchive.batches) {
    if (b.stat !== 'OK') continue;
    for (const r of b.rows) {
      const parts = r[0].split('/');
      const iso = `${Number(parts[0]) + 1911}-${parts[1]}-${parts[2]}`;
      const close = Number(String(r[4]).replace(/,/g, ''));
      if (Number.isFinite(close) && close > 0) map.set(iso, close);
    }
  }
  const sortedDates = [...map.keys()].sort();
  const closes = sortedDates.map((d) => map.get(d));
  assert(closes.length >= 240, `Expected >= 240 real TWII trading days, got ${closes.length}`);

  const latestClose = closes[closes.length - 1];
  const refMa60 = closes.slice(-60).reduce((a, b) => a + b, 0) / 60;
  const refMa240 = closes.slice(-240).reduce((a, b) => a + b, 0) / 240;
  const refDist60 = (latestClose - refMa60) / refMa60;
  const refDist240 = (latestClose - refMa240) / refMa240;

  const snapMetrics = liveSnap.indicators.metrics;
  const EPS = 1e-12;
  assert(Math.abs(liveSnap.market_overview.close_value - latestClose) < EPS, 'Close mismatch');
  assert(Math.abs(snapMetrics.ma_short - refMa60) < EPS, `MA60 mismatch: ${snapMetrics.ma_short} vs ${refMa60}`);
  assert(Math.abs(snapMetrics.ma_long - refMa240) < EPS, `MA240 mismatch: ${snapMetrics.ma_long} vs ${refMa240}`);
  assert(Math.abs(snapMetrics.dist_short - refDist60) < EPS, `Dist60 mismatch`);
  assert(Math.abs(snapMetrics.dist_long - refDist240) < EPS, `Dist240 mismatch`);

  console.log(
    `   ↳ Cross-validated ${closes.length} real trading days (${sortedDates[0]} ~ ${sortedDates[sortedDates.length - 1]}): Close=${latestClose}, MA60=${refMa60.toFixed(2)}, MA240=${refMa240.toFixed(2)}, Dist60=${(refDist60 * 100).toFixed(2)}%, Dist240=${(refDist240 * 100).toFixed(2)}% (diff < 1e-12)`
  );
});

console.log(`\nTWII Pipeline & Registry Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
