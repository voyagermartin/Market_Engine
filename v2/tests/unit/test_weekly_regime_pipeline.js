/**
 * MARKET ENGINE 2.0 — Phase 1 Weekly Regime Pipeline & Quality Gate Unit Tests
 * Verifies:
 * 1. Yahoo Finance v8 parser & America/New_York / Asia/Taipei bar-completion guard
 * 2. TWSE holiday Friday alignment via v2/src/core/twseCalendar.js
 * 3. Anomaly daily return quarantine & minimum 260 trading days enforcement
 * 4. Pre-Write Safety Gate (ABORT on failure / regression, SKIP_UNCHANGED, WRITE)
 * 5. End-to-end pipeline backfill + idempotent --skip-if-unchanged with mocked fetch
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  parseYahooDailyChartPayload
} = require('../../src/regime-monitor/weeklyDataAcquisition');
const {
  shiftDateStr,
  resolveTwseWeekAnchorDate,
  validateSymbolSeries,
  validatePreWriteSafetyGate
} = require('../../src/regime-monitor/weeklyQualityGate');
const { runWeeklyRegimePipeline } = require('../../scripts/run_weekly_regime_pipeline');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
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

function makeYahooMockPayload(bars, tz = 'America/New_York') {
  return JSON.stringify({
    chart: {
      result: [
        {
          meta: { exchangeTimezoneName: tz, currency: 'USD' },
          timestamp: bars.map((b) => Math.floor(Date.parse(`${b.trade_date}T16:00:00Z`) / 1000)),
          indicators: {
            quote: [{ close: bars.map((b) => b.close) }]
          }
        }
      ]
    }
  });
}

(async () => {
  // 1. America/New_York bar-completion guard
  await test('1. Yahoo Finance v8 解析與 America/New_York 未收盤 Bar 過濾', () => {
    const raw = JSON.stringify({
      chart: {
        result: [
          {
            meta: { exchangeTimezoneName: 'America/New_York', currency: 'USD' },
            // 2026-12-17 20:00 UTC (15:00 NY) and 2026-12-18 19:00 UTC (14:00 NY - uncompleted!)
            timestamp: [
              Math.floor(Date.parse('2026-12-17T20:00:00Z') / 1000),
              Math.floor(Date.parse('2026-12-18T19:00:00Z') / 1000)
            ],
            indicators: { quote: [{ close: [55.1, 56.2] }] }
          }
        ]
      }
    });

    // At 2026-12-18 19:30 UTC = 14:30 NY (< 16:15 cutoff) -> 12-18 bar MUST be dropped
    const beforeClose = parseYahooDailyChartPayload(raw, {
      symbol: 'EWT',
      now: new Date('2026-12-18T19:30:00Z')
    });
    assert(beforeClose.bars.length === 1 && beforeClose.bars[0].trade_date === '2026-12-17', 'Uncompleted US bar must be excluded');
    assert(beforeClose.dropped_incomplete_bars === 1, 'dropped_incomplete_bars must be 1');

    // At 2026-12-18 22:00 UTC = 17:00 NY (>= 16:15 cutoff) -> both bars included
    const afterClose = parseYahooDailyChartPayload(raw, {
      symbol: 'EWT',
      now: new Date('2026-12-18T22:00:00Z')
    });
    assert(afterClose.bars.length === 2 && afterClose.bars[1].trade_date === '2026-12-18', 'Completed US bar must be included');
  });

  // 2. TWSE Holiday Friday alignment via twseCalendar.js
  await test('2. 台股週五國定假日交易日對齊 (twseCalendar 2026-05-01 勞動節 / 2026-06-19 端午節)', () => {
    const avail = new Set(['2026-04-29', '2026-04-30', '2026-06-17', '2026-06-18', '2026-12-18']);

    const laborDay = resolveTwseWeekAnchorDate('2026-05-01', avail);
    assert(laborDay && laborDay.twse_trade_date === '2026-04-30' && laborDay.holiday_shifted === true, '2026-05-01 should shift to 2026-04-30');

    const dragonBoat = resolveTwseWeekAnchorDate('2026-06-19', avail);
    assert(dragonBoat && dragonBoat.twse_trade_date === '2026-06-18' && dragonBoat.holiday_shifted === true, '2026-06-19 should shift to 2026-06-18');

    const normalFri = resolveTwseWeekAnchorDate('2026-12-18', avail);
    assert(normalFri && normalFri.twse_trade_date === '2026-12-18' && normalFri.holiday_shifted === false, '2026-12-18 should stay on Friday');
  });

  // 3. Anomaly daily return quarantine & min 260 trading days
  await test('3. 異常漲跌幅隔離與最少 260 個交易日檢查', () => {
    const bars = [];
    let cursor = '2025-01-02';
    for (let i = 0; i < 270; i++) {
      bars.push({ trade_date: cursor, close: i === 100 ? 999.0 : 50.0 });
      cursor = shiftDateStr(cursor, 1);
    }
    const res = validateSymbolSeries('0050.TW', bars, { minTradingDays: 260, maxAbsDailyReturn: 0.11 });
    assert(res.ok === true, 'Series should pass after quarantining 1 outlier');
    assert(res.quarantined.length === 1 && res.valid_bars.length === 269, `Expected 1 quarantined, got ${res.quarantined.length}`);

    const tooShort = validateSymbolSeries('0050.TW', bars.slice(0, 100), { minTradingDays: 260, maxAbsDailyReturn: 0.11 });
    assert(tooShort.ok === false, 'Under 260 trading days must fail');
  });

  // 4. Pre-Write Safety Gate
  await test('4. Pre-Write Safety Gate（品質失敗/日期倒退阻擋、相同資料跳過寫入）', () => {
    const validWeek = {
      week_date: '2026-12-18',
      tw_0050_close: 65.5,
      ma200: 60.1,
      ewt_close: 55.2,
      tnx_close: 4.1,
      usdtwd_close: 32.1,
      score_total: 0.5,
      regime_light: 'GREEN',
      scorecard: { fwd_30d_ret: null, fwd_90d_ret: null, fwd_180d_ret: null, mdd_90d: null, false_alarm: null }
    };
    const existingData = { weeks: [validWeek] };

    // Abort on failed quality gate
    const abortQg = validatePreWriteSafetyGate({
      existingData,
      candidateData: { weeks: [validWeek] },
      qualityGateResult: { passed: false, issues: ['FETCH_FAILED_EWT'] }
    });
    assert(abortQg.action === 'ABORT', 'Must ABORT on quality gate failure');

    // Abort on date regression
    const regressed = { weeks: [{ ...validWeek, week_date: '2026-12-11' }] };
    const abortReg = validatePreWriteSafetyGate({
      existingData,
      candidateData: regressed,
      qualityGateResult: { passed: true, issues: [] }
    });
    assert(abortReg.action === 'ABORT' && abortReg.reason.includes('DATE_REGRESSION'), 'Must ABORT on date regression');

    // Skip unchanged
    const skipRes = validatePreWriteSafetyGate({
      existingData,
      candidateData: { weeks: [validWeek] },
      qualityGateResult: { passed: true, issues: [] },
      skipIfUnchanged: true
    });
    assert(skipRes.action === 'SKIP_UNCHANGED', 'Must SKIP_UNCHANGED when identical');
  });

  // 5. End-to-end mocked pipeline backfill + idempotent rerun
  await test('5. 端對端管線執行（--backfill 寫入 + --skip-if-unchanged 冪等驗證）', async () => {
    const series = { '0050.TW': [], EWT: [], '^TNX': [], 'USDTWD=X': [] };
    let cursor = '2025-01-02';
    let count = 0;
    while (count < 290) {
      const dow = new Date(`${cursor}T00:00:00Z`).getUTCDay();
      if (dow !== 0 && dow !== 6) {
        series['0050.TW'].push({ trade_date: cursor, close: Number((50 + count * 0.05).toFixed(2)) });
        series.EWT.push({ trade_date: cursor, close: Number((48 + count * 0.04).toFixed(4)) });
        series['^TNX'].push({ trade_date: cursor, close: 4.15 });
        series['USDTWD=X'].push({ trade_date: cursor, close: 32.1 });
        count++;
      }
      cursor = shiftDateStr(cursor, 1);
    }

    const mockFetch = async (url) => {
      let sym = '0050.TW';
      if (url.includes('/EWT?')) sym = 'EWT';
      else if (url.includes('%5ETNX')) sym = '^TNX';
      else if (url.includes('USDTWD%3DX')) sym = 'USDTWD=X';
      return {
        ok: true,
        status: 200,
        text: async () => makeYahooMockPayload(series[sym], sym === '0050.TW' ? 'Asia/Taipei' : 'America/New_York')
      };
    };

    const tmpOut = path.join(os.tmpdir(), `me_weekly_test_${Date.now()}.json`);
    try {
      const fixedNow = new Date('2026-12-20T04:00:00Z');
      const r1 = await runWeeklyRegimePipeline(['--backfill', `--output=${tmpOut}`], {
        fetchImpl: mockFetch,
        now: fixedNow
      });
      assert(r1.status === 'WRITTEN', `Expected WRITTEN, got ${r1.status}`);
      assert(fs.existsSync(tmpOut), 'Output JSON must exist');
      const written = JSON.parse(fs.readFileSync(tmpOut, 'utf8'));
      assert(written.weeks.length >= 10 && written.latest.regime_light === 'GREEN', 'Valid written JSON');

      // Idempotent rerun
      const r2 = await runWeeklyRegimePipeline(['--backfill', '--skip-if-unchanged', `--output=${tmpOut}`], {
        fetchImpl: mockFetch,
        now: fixedNow
      });
      assert(r2.status === 'SKIP_UNCHANGED', `Expected SKIP_UNCHANGED, got ${r2.status}`);
    } finally {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    }
  });

  console.log(`\nWeekly Regime Pipeline Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
})();
