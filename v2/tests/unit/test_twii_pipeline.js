/**
 * MARKET ENGINE 2.0 — Risk-Oriented Unit, Calendar Freshness & Independent Cross-Validation Tests (TWII)
 */

const fs = require('fs');
const path = require('path');
const { parseRocDateToIso, runTwiiQualityGate } = require('../../src/market-intelligence/qualityGate');
const { CALENDAR_METADATA, DAY_TYPES, getDayStatus } = require('../../src/core/twseCalendar');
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

function makeRawWithRow(rocDate, closeStr = '41,252.01') {
  return {
    source_id: 'TWSE_MI_5MINS_HIST_OFFICIAL',
    errors: [],
    batches: [
      {
        source_id: 'TWSE_MI_5MINS_HIST_OFFICIAL',
        date_param: '20261201',
        stat: 'OK',
        data_acquisition_time: '2026-12-02T08:30:00Z',
        response_headers_whitelist: { 'content-type': 'application/json' },
        payload_sha256: 'a'.repeat(64),
        rows: [[rocDate, '41,000.00', '42,000.00', '40,500.00', closeStr]]
      }
    ]
  };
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
          ['115/12/02', '41,000.00', '42,000.00', '40,500.00', '41,500.00'], // valid
          ['115/12/03', '-100.00', '42,000.00', '40,500.00', '41,500.00'],   // invalid negative
          ['115/12/04', '41,000.00', '40,000.00', '42,000.00', '41,500.00'], // high < low
          ['invalid', '41,000.00', '42,000.00', '40,500.00', 'NaN']          // malformed
        ]
      }
    ]
  };
  const res = runTwiiQualityGate(mockRaw, { checkedAt: '2026-12-02T08:00:00Z' }); // 16:00+08:00
  assert(res.normalized_series.length === 1, `Expected 1 valid row, got ${res.normalized_series.length}`);
  assert(res.quarantine_records.length === 3, `Expected 3 quarantined rows, got ${res.quarantine_records.length}`);
  assert(res.quality_status.status_code === 'FRESH_VALID', `Expected FRESH_VALID, got ${res.quality_status.status_code}`);
});

// 3. Calendar Freshness: Normal Trading Day (post-close updated)
test('3A. 交易日曆新鮮度：正常交易日收盤後已更新 -> FRESH_VALID', () => {
  const res = runTwiiQualityGate(makeRawWithRow('115/12/02'), {
    checkedAt: '2026-12-02T08:00:00Z' // 2026-12-02 16:00+08:00 (Wed)
  });
  assert(res.quality_status.status_code === 'FRESH_VALID', `Expected FRESH_VALID, got ${res.quality_status.status_code}`);
  assert(res.quality_status.expected_trading_date === '2026-12-02', 'Expected trading date 2026-12-02');
  assert(res.quality_status.staleness_seconds === 9000, `Expected 9000s, got ${res.quality_status.staleness_seconds}`);
});

// 3B. Calendar Freshness: Weekend (Sunday night with Friday close -> FRESH_VALID, NOT false STALE)
test('3B. 交易日曆新鮮度：週末非交易日（週日檢驗週五收盤）-> FRESH_VALID（不誤判 STALE）', () => {
  const res = runTwiiQualityGate(makeRawWithRow('115/12/04'), {
    checkedAt: '2026-12-06T12:00:00Z' // 2026-12-06 20:00+08:00 (Sun)
  });
  assert(res.quality_status.status_code === 'FRESH_VALID', `Weekend falsely flagged as ${res.quality_status.status_code}`);
  assert(res.quality_status.expected_trading_date === '2026-12-04', 'Expected previous trading day 2026-12-04');
  assert(res.quality_status.calendar_context === 'NON_TRADING_DAY', 'Expected NON_TRADING_DAY context');
});

// 3C. Calendar Freshness: Taiwan National Holiday (2026 Lunar New Year: 02/12-13 SETTLEMENT_ONLY vs 02/16-20 MARKET_HOLIDAY)
test('3C. 交易日曆新鮮度：區分 2026/02/12-13 僅結算交割與 02/16-20 春節休市，且不誤判 STALE', () => {
  const s12 = getDayStatus('2026-02-12');
  const s13 = getDayStatus('2026-02-13');
  const s16 = getDayStatus('2026-02-16');
  const s20 = getDayStatus('2026-02-20');
  assert(s12.day_type === DAY_TYPES.SETTLEMENT_ONLY && s12.is_trading_day === false, '2026-02-12 must be SETTLEMENT_ONLY');
  assert(s13.day_type === DAY_TYPES.SETTLEMENT_ONLY && s13.is_trading_day === false, '2026-02-13 must be SETTLEMENT_ONLY');
  assert(s16.day_type === DAY_TYPES.MARKET_HOLIDAY && s16.is_trading_day === false, '2026-02-16 must be MARKET_HOLIDAY');
  assert(s20.day_type === DAY_TYPES.MARKET_HOLIDAY && s20.is_trading_day === false, '2026-02-20 must be MARKET_HOLIDAY');

  const resSettlement = runTwiiQualityGate(makeRawWithRow('115/02/11'), { checkedAt: '2026-02-12T08:00:00Z' });
  assert(resSettlement.quality_status.status_code === 'FRESH_VALID', '02/12 settlement-only must be FRESH_VALID');
  assert(resSettlement.quality_status.calendar_context === 'SETTLEMENT_ONLY_NO_TRADING', 'Expected SETTLEMENT_ONLY_NO_TRADING');

  const resHoliday = runTwiiQualityGate(makeRawWithRow('115/02/11'), { checkedAt: '2026-02-20T10:00:00Z' });
  assert(resHoliday.quality_status.status_code === 'FRESH_VALID', '02/20 holiday must be FRESH_VALID');
  assert(resHoliday.quality_status.expected_trading_date === '2026-02-11', 'Expected 2026-02-11');
});

// 3F. Out-of-coverage calendar date MUST safely degrade (NEVER assume normal trading day)
test('3F. 交易日曆邊界：超出 2025–2026 涵蓋期間（如 2027-01-04）安全降級為 CALENDAR_COVERAGE_UNKNOWN', () => {
  assert(CALENDAR_METADATA.mode === 'STATIC_CURATED_TABLE', 'Must declare STATIC_CURATED_TABLE');
  const st = getDayStatus('2027-01-04');
  assert(st.day_type === DAY_TYPES.OUT_OF_COVERAGE && st.is_trading_day === null, 'Out-of-coverage must not assume trading day');

  const res = runTwiiQualityGate(makeRawWithRow('115/12/31'), { checkedAt: '2027-01-04T08:00:00Z' });
  assert(res.quality_status.status_code === 'CALENDAR_COVERAGE_UNKNOWN', `Expected CALENDAR_COVERAGE_UNKNOWN, got ${res.quality_status.status_code}`);
  assert(res.quality_status.degradation_action === 'SUSPEND_STRATEGY_SIGNALS', 'Must suspend signals when out of coverage');

  const reg = buildCapabilityRegistry({ dataMode: 'LIVE', twiiQualityStatus: res.quality_status, twiiIndicators: null });
  assert(reg.can_emit_formal_signals === false, 'Must block formal signals when calendar coverage unknown');
});

// 3D. Calendar Freshness: Trading Day post-close pending buffer (14:45+08:00 before today's close arrives)
test('3D. 交易日曆新鮮度：交易日收盤緩衝窗尚未更新（14:45+08:00）-> PENDING_CLOSE_UPDATE', () => {
  const res = runTwiiQualityGate(makeRawWithRow('115/12/02'), {
    checkedAt: '2026-12-03T06:45:00Z' // 2026-12-03 14:45+08:00 (Thu, within 14:30-15:15 buffer)
  });
  assert(res.quality_status.status_code === 'PENDING_CLOSE_UPDATE', `Expected PENDING_CLOSE_UPDATE, got ${res.quality_status.status_code}`);
  assert(res.quality_status.degradation_action === 'SUSPEND_STRATEGY_SIGNALS', 'Must suspend signals while pending');
});

// 3E. Calendar Freshness: Trading Day post-close overdue (16:00+08:00 missing today's close) -> STALE_DATA
test('3E. 交易日曆新鮮度：交易日收盤逾時未更新（16:00+08:00）-> STALE_DATA', () => {
  const res = runTwiiQualityGate(makeRawWithRow('115/12/02'), {
    checkedAt: '2026-12-03T08:00:00Z' // 2026-12-03 16:00+08:00 (Thu, past 15:15 deadline)
  });
  assert(res.quality_status.status_code === 'STALE_DATA', `Expected STALE_DATA, got ${res.quality_status.status_code}`);
  assert(res.quality_status.failed_guards.includes('CLOSING_FRESHNESS_GUARD'), 'Must record CLOSING_FRESHNESS_GUARD');
  assert(res.quality_status.degradation_action === 'SUSPEND_STRATEGY_SIGNALS', 'Must suspend signals on STALE_DATA');
});

// 4. Upstream source failure & Capability Registry rules
test('4. 資料源中斷 (SOURCE_OUTAGE) 與 Capability Registry 隱藏／阻斷規則測試', () => {
  const outRes = runTwiiQualityGate({ batches: [] }, { checkedAt: '2026-12-02T08:00:00Z' });
  assert(outRes.quality_status.status_code === 'SOURCE_OUTAGE', 'Empty batches must produce SOURCE_OUTAGE');

  const errReg = buildCapabilityRegistry({
    dataMode: 'LIVE',
    twiiQualityStatus: outRes.quality_status,
    twiiIndicators: null
  });
  assert(errReg.modules.market_overview.state === CAPABILITY_STATES.ERROR, 'Overview should be ERROR');
  assert(errReg.modules.market_overview.visible === true, 'ERROR module MUST remain visible');
  assert(errReg.modules.market_overview.showOfficialNumbers === false, 'ERROR module MUST NOT show official numbers');
  assert(errReg.modules.market_phase.visible === false, 'NOT_CONFIGURED module MUST remain hidden');
  assert(errReg.can_emit_formal_signals === false, 'ERROR MUST block formal strategy signals');
});

// 5. Independent Cross-Validation against real TWSE raw archive & live snapshot
test('5. 真實 TWII 官方資料獨立交叉驗證 (MA60 / MA240 / Dist60 / Dist240, diff < 1e-12)', () => {
  const rawPath = path.resolve(__dirname, '../../data/raw/twii_raw_latest.json');
  const livePath = path.resolve(__dirname, '../../data/live/twii_live_snapshot.json');
  assert(fs.existsSync(rawPath) && fs.existsSync(livePath), 'Live snapshot must exist before cross-validation');

  const rawArchive = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
  const liveSnap = JSON.parse(fs.readFileSync(livePath, 'utf8'));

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
  assert(Math.abs(snapMetrics.ma_short - refMa60) < EPS, 'MA60 mismatch');
  assert(Math.abs(snapMetrics.ma_long - refMa240) < EPS, 'MA240 mismatch');
  assert(Math.abs(snapMetrics.dist_short - refDist60) < EPS, 'Dist60 mismatch');
  assert(Math.abs(snapMetrics.dist_long - refDist240) < EPS, 'Dist240 mismatch');

  console.log(
    `   ↳ Cross-validated ${closes.length} real trading days (${sortedDates[0]} ~ ${sortedDates[sortedDates.length - 1]}): Close=${latestClose}, MA60=${refMa60.toFixed(2)}, MA240=${refMa240.toFixed(2)}, Dist60=${(refDist60 * 100).toFixed(2)}%, Dist240=${(refDist240 * 100).toFixed(2)}% (diff < 1e-12)`
  );
});

console.log(`\nTWII Unit & Calendar Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
