/**
 * MARKET ENGINE 2.0 — Phase 1.3 Daily Briefing Automation Test Suite (§8)
 * Uses fixed 2026-12-11 test fixtures in isolated temp directories (never mutates live data).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  parseTsmChartPayload,
  parseTwseStockDayPayload,
  fetchTsmDailyClose,
  fetchCoreEtfDailyClose
} = require('../../src/briefing/opportunityInputs');
const { isValid0050Tick } = require('../../src/briefing/briefingSchema');
const { validateBriefingPolicy } = require('../../src/briefing/policyGuard');
const { BriefingStore } = require('../../src/briefing/briefingStore');
const { runDailyBriefingGeneration } = require('../../scripts/generate_daily_briefing');

let passed = 0;
let failed = 0;

async function runCase(name, fn) {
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

// Fixed 2026-12-11 test fixtures (from pre-check verification — isolated for unit tests only)
const FIXTURE_TSM_YAHOO_20261211 = JSON.stringify({
  chart: {
    result: [
      {
        meta: { exchangeTimezoneName: 'America/New_York' },
        timestamp: [
          Math.floor(Date.parse('2026-12-09T21:00:00Z') / 1000),
          Math.floor(Date.parse('2026-12-10T21:00:00Z') / 1000),
          Math.floor(Date.parse('2026-12-11T21:00:00Z') / 1000)
        ],
        indicators: { quote: [{ close: [341.43, 324.26, 330.97] }] }
      }
    ]
  }
});

const FIXTURE_TWSE_CORE_20261211 = JSON.stringify({
  stat: 'OK',
  title: '115年12月 0050 各日成交資訊',
  data: [
    ['115/12/10', '86,152,923', '7,899,404,728', '92.75', '92.75', '90.65', '91.10', '+0.65', '101,132', ''],
    ['115/12/11', '388,939,820', '33,630,782,614', '87.45', '87.65', '85.70', '86.15', '-4.95', '713,563', '']
  ]
});

const TWII_SNAP_PATH = path.resolve(__dirname, '../../data/live/twii_live_snapshot.json');

(async () => {
  // DA-1: TSM normal parsing + excludes uncompleted intraday US bar
  await runCase('DA-1. TSM 正常日線解析與排除未收盤美股當日 bar', async () => {
    const parsed = parseTsmChartPayload(FIXTURE_TSM_YAHOO_20261211, { now: new Date('2026-12-12T08:00:00Z') });
    assert(parsed.trade_date === '2026-12-11', `Expected 2026-12-11, got ${parsed.trade_date}`);
    assert(parsed.prev_trade_date === '2026-12-10', 'Expected prev 2026-12-10');
    assert(parsed.close === 330.97 && parsed.prev_close === 324.26, 'Exact closes');
    const expectedPct = ((330.97 - 324.26) / 324.26) * 100;
    assert(Math.abs(parsed.change_pct - expectedPct) < 1e-3, `Change pct mismatch: ${parsed.change_pct}`);

    // During US trading hours on 2026-12-11 (11:00 NY = 16:00Z), 12/11 bar is uncompleted and MUST be excluded!
    const intraday = parseTsmChartPayload(FIXTURE_TSM_YAHOO_20261211, { now: new Date('2026-12-11T16:00:00Z') });
    assert(intraday.trade_date === '2026-12-10', `Uncompleted 12/11 bar must be excluded, got ${intraday.trade_date}`);
    assert(intraday.close === 324.26 && intraday.prev_close === 341.43, 'Uses 12/10 vs 12/09');
  });

  // DA-2: TSM HTTP 429, timeout, and malformed JSON -> graceful UNAVAILABLE
  await runCase('DA-2. TSM 遇 HTTP 429、Timeout、格式錯誤時安全降級為 UNAVAILABLE（不猜測）', async () => {
    const r429 = await fetchTsmDailyClose({
      fetchImpl: async () => ({ ok: false, status: 429, text: async () => 'Too Many Requests' }),
      maxRetries: 1,
      retryDelayMs: 5
    });
    assert(!r429.ok && r429.status === 'UNAVAILABLE' && r429.error === 'HTTP_429', `Expected HTTP_429, got ${r429.error}`);

    const rTimeout = await fetchTsmDailyClose({
      fetchImpl: (_u, opts) => new Promise((_res, rej) => {
        opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      }),
      timeoutMs: 25,
      maxRetries: 0
    });
    assert(!rTimeout.ok && rTimeout.status === 'UNAVAILABLE' && rTimeout.error === 'REQUEST_TIMEOUT', `Expected REQUEST_TIMEOUT, got ${rTimeout.error}`);

    const rBad = await fetchTsmDailyClose({
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<html>broken</html>' }),
      maxRetries: 0
    });
    assert(!rBad.ok && rBad.status === 'UNAVAILABLE' && rBad.error === 'MALFORMED_JSON', `Expected MALFORMED_JSON, got ${rBad.error}`);
  });

  // DA-3: TWSE STOCK_DAY normal parsing + traceability fields
  await runCase('DA-3. TWSE 官方 STOCK_DAY 正常解析（2026-12-11 收盤 86.15）與溯源欄位完整', async () => {
    const rows = parseTwseStockDayPayload(FIXTURE_TWSE_CORE_20261211);
    assert(rows.length === 2 && rows[1].trade_date === '2026-12-11' && rows[1].close === 86.15, 'Parsed 12/11 close 86.15');

    const res = await fetchCoreEtfDailyClose({
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => FIXTURE_TWSE_CORE_20261211 }),
      now: new Date('2026-12-13T04:00:00Z'),
      maxRetries: 0
    });
    assert(res.ok && res.status === 'FRESH', 'Core ETF ok');
    assert(res.provider === 'TWSE_STOCK_DAY_OFFICIAL', 'Official provider');
    assert(res.trade_date === '2026-12-11' && res.close === 86.15 && res.prev_close === 91.1, 'Exact closes');
    assert(typeof res.raw_sha256 === 'string' && res.raw_sha256.length === 64, 'SHA-256 preserved');
  });

  // DA-4: TW & US trade dates kept separate + TSM <4%, =4%, >4%, missing TSM, missing Core ETF
  await runCase('DA-4. 台股與美股日期分離，以及 TSM <4% / =4% / >4% / 缺 TSM / 缺核心 ETF 五情境簡報驗證', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'me2-da4-'));
    try {
      // Scenario A: 2026-12-11 fixed case (TSM +2.07% on 12/10 NY, Core ETF 86.15 on 12/11 TW) -> NOT_TRIGGERED
      const resNotTrig = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'oppA.json'),
        dataDir: path.join(tmpDir, 'storeA'),
        staticMirrorDir: null,
        now: new Date('2026-12-11T08:30:00Z'),
        oppInputsOverride: {
          tsm: { ok: true, status: 'FRESH', provider: 'YAHOO_FINANCE_CHART_V8', trade_date: '2026-12-10', prev_trade_date: '2026-12-09', close: 330.97, prev_close: 324.26, change_pct: 2.0693, raw_sha256: 'a'.repeat(64) },
          core_etf: { ok: true, status: 'FRESH', provider: 'TWSE_STOCK_DAY_OFFICIAL', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 86.15, prev_close: 91.1, change_pct: -5.4336, raw_sha256: 'b'.repeat(64) }
        }
      });
      const oppA = resNotTrig.report.report_sections.section_2_opportunity_watch.opportunity;
      assert(oppA.trigger_status === 'NOT_TRIGGERED', `Expected NOT_TRIGGERED, got ${oppA.trigger_status}`);
      assert(oppA.tsm_trade_date === '2026-12-10' && oppA.etf_0050_trade_date === '2026-12-11', 'TW & US trade dates separated');
      assert(!resNotTrig.report.report_body.includes('0050'), 'Zero 0050 leak');
      assert(validateBriefingPolicy(resNotTrig.report).passed, 'Policy guard passed');

      // Scenario B: TSM == -4.00% -> TRIGGERED + exact NT$0.05 ticks
      const resEq4 = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'oppB.json'),
        dataDir: path.join(tmpDir, 'storeB'),
        staticMirrorDir: null,
        now: new Date('2026-12-11T08:30:00Z'),
        oppInputsOverride: {
          tsm: { ok: true, status: 'FRESH', provider: 'YAHOO_FINANCE_CHART_V8', trade_date: '2026-12-10', prev_trade_date: '2026-12-09', close: 327.77, prev_close: 341.43, change_pct: -4.0, raw_sha256: 'a'.repeat(64) },
          core_etf: { ok: true, status: 'FRESH', provider: 'TWSE_STOCK_DAY_OFFICIAL', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 86.15, prev_close: 91.1, change_pct: -5.4336, raw_sha256: 'b'.repeat(64) }
        }
      });
      const oppB = resEq4.report.report_sections.section_2_opportunity_watch.opportunity;
      assert(oppB.trigger_status === 'TRIGGERED' && oppB.ladder_prices.length === 5, 'TSM == -4.00% triggers 5-step ladder');
      oppB.ladder_prices.forEach((s) => assert(isValid0050Tick(s.observation_price), `Tick violation: ${s.observation_price}`));
      assert(!resEq4.report.report_body.includes('0050'), 'Zero 0050 leak in TRIGGERED report');

      // Scenario C: TSM > 4% drop (-5.03% on 12/10) -> TRIGGERED
      const resGt4 = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'oppC.json'),
        dataDir: path.join(tmpDir, 'storeC'),
        staticMirrorDir: null,
        now: new Date('2026-12-11T08:30:00Z'),
        oppInputsOverride: {
          tsm: { ok: true, status: 'FRESH', provider: 'YAHOO_FINANCE_CHART_V8', trade_date: '2026-12-10', prev_trade_date: '2026-12-09', close: 324.26, prev_close: 341.43, change_pct: -5.0288, raw_sha256: 'a'.repeat(64) },
          core_etf: { ok: true, status: 'FRESH', provider: 'TWSE_STOCK_DAY_OFFICIAL', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 86.15, prev_close: 91.1, change_pct: -5.4336, raw_sha256: 'b'.repeat(64) }
        }
      });
      assert(resGt4.report.report_sections.section_2_opportunity_watch.opportunity.trigger_status === 'TRIGGERED', 'TSM -5.03% triggers');

      // Scenario D: Missing TSM -> UNDETERMINED (engine_data_status INCOMPLETE)
      const resNoTsm = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'oppD.json'),
        dataDir: path.join(tmpDir, 'storeD'),
        staticMirrorDir: null,
        now: new Date('2026-12-11T08:30:00Z'),
        oppInputsOverride: {
          tsm: { ok: false, status: 'UNAVAILABLE', error: 'HTTP_429' },
          core_etf: { ok: true, status: 'FRESH', provider: 'TWSE_STOCK_DAY_OFFICIAL', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 86.15, prev_close: 91.1, change_pct: -5.4336, raw_sha256: 'b'.repeat(64) }
        }
      });
      assert(resNoTsm.report.report_sections.section_2_opportunity_watch.opportunity.trigger_status === 'UNDETERMINED', 'Missing TSM -> UNDETERMINED');
      assert(resNoTsm.report.engine_data_status === 'INCOMPLETE', 'Missing TSM -> INCOMPLETE report');

      // Scenario E: Missing Core ETF -> INCOMPLETE (never fabricates ladder)
      const resNoCore = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'oppE.json'),
        dataDir: path.join(tmpDir, 'storeE'),
        staticMirrorDir: null,
        now: new Date('2026-12-11T08:30:00Z'),
        oppInputsOverride: {
          tsm: { ok: true, status: 'FRESH', provider: 'YAHOO_FINANCE_CHART_V8', trade_date: '2026-12-10', prev_trade_date: '2026-12-09', close: 324.26, prev_close: 341.43, change_pct: -5.0288, raw_sha256: 'a'.repeat(64) },
          core_etf: { ok: false, status: 'UNAVAILABLE', error: 'REQUEST_TIMEOUT' }
        }
      });
      const oppE = resNoCore.report.report_sections.section_2_opportunity_watch.opportunity;
      assert(oppE.trigger_status === 'INCOMPLETE' && oppE.ladder_prices.length === 0, 'Missing Core ETF -> INCOMPLETE & empty ladder');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // DA-5: Same-day idempotency, same-day improvement creates v2 (preserves v1), and historical reports untouched
  await runCase('DA-5. 同日重跑冪等 (SKIP_UNCHANGED)、同日資料補齊建新版本 (v2) 且保留 v1 與歷史報告', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'me2-da5-'));
    try {
      const storeDir = path.join(tmpDir, 'briefings');
      const mirrorDir = path.join(tmpDir, 'mirror');

      // Run 1: Incomplete inputs (TSM failed) -> creates v1 (INCOMPLETE)
      const incompleteInputs = {
        tsm: { ok: false, status: 'UNAVAILABLE', error: 'HTTP_429' },
        core_etf: { ok: true, status: 'FRESH', provider: 'TWSE_STOCK_DAY_OFFICIAL', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 86.15, prev_close: 91.1, change_pct: -5.4336, raw_sha256: 'b'.repeat(64) }
      };
      const r1 = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'opp.json'),
        dataDir: storeDir,
        staticMirrorDir: mirrorDir,
        now: new Date('2026-12-11T08:20:00Z'),
        oppInputsOverride: incompleteInputs
      });
      assert(r1.action === 'CREATED' && r1.report.id.endsWith('_daily_v1'), 'Run 1 creates v1');

      // Run 2: Exact same inputs -> SKIP_UNCHANGED (idempotent!)
      const r2 = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'opp.json'),
        dataDir: storeDir,
        staticMirrorDir: mirrorDir,
        now: new Date('2026-12-11T09:00:00Z'),
        oppInputsOverride: incompleteInputs
      });
      assert(r2.action === 'SKIP_UNCHANGED' && r2.report.id === r1.report.id, 'Run 2 is idempotent SKIP_UNCHANGED');

      // Run 3: Same day, TSM recovers -> creates v2 (FRESH), marks v1 SUPERSEDED without deleting v1!
      const completeInputs = {
        tsm: { ok: true, status: 'FRESH', provider: 'YAHOO_FINANCE_CHART_V8', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 330.97, prev_close: 324.26, change_pct: 2.0693, raw_sha256: 'a'.repeat(64) },
        core_etf: { ok: true, status: 'FRESH', provider: 'TWSE_STOCK_DAY_OFFICIAL', trade_date: '2026-12-11', prev_trade_date: '2026-12-10', close: 86.15, prev_close: 91.1, change_pct: -5.4336, raw_sha256: 'b'.repeat(64) }
      };
      const r3 = await runDailyBriefingGeneration({
        twiiSnapshotPath: TWII_SNAP_PATH,
        oppInputsPath: path.join(tmpDir, 'opp.json'),
        dataDir: storeDir,
        staticMirrorDir: mirrorDir,
        now: new Date('2026-12-11T09:45:00Z'),
        oppInputsOverride: completeInputs
      });
      assert(r3.action === 'CREATED_NEW_VERSION' && r3.report.id.endsWith('_daily_v2'), `Expected v2, got ${r3.action} ${r3.report.id}`);
      assert(r3.report.engine_data_status === 'FRESH', 'v2 upgraded to FRESH');

      const store = new BriefingStore({ dataDir: storeDir });
      const v1Reloaded = store.getReportById(r1.report.id);
      assert(v1Reloaded && v1Reloaded.report_status === 'SUPERSEDED', 'v1 preserved on disk as SUPERSEDED');
      assert(store.getLatestReport().id === r3.report.id, 'Latest report is v2');
      assert(fs.existsSync(path.join(mirrorDir, 'reports', `${r3.report.id}.json`)), 'Mirrored to static preview dir');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  console.log(`\nDaily Briefing Automation Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
