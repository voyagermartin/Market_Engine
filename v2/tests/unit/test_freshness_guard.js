/**
 * MARKET ENGINE 2.0 — Phase B: Data Freshness Guard Unit & Boundary Test Suite
 * Separate from the original 22 tests so PO can inspect both independently.
 */

const fs = require('fs');
const path = require('path');
let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  ({ JSDOM } = require('C:/Users/voyag/.gemini/antigravity/brain/fdb62778-5864-4992-b249-1f8c99e914e5/scratch/mermaid_check/node_modules/jsdom'));
}
const { evaluateClientFreshness } = require('../../src/core/twseCalendar');

const V2_ROOT = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(V2_ROOT, 'prototype/index.html'), 'utf8');
const calJs = fs.readFileSync(path.join(V2_ROOT, 'src/core/twseCalendar.js'), 'utf8');
const regJs = fs.readFileSync(path.join(V2_ROOT, 'src/core/capabilityRegistry.js'), 'utf8');
const mockJs = fs.readFileSync(path.join(V2_ROOT, 'prototype/mock-data/scenarios.js'), 'utf8');
const appJs = fs.readFileSync(path.join(V2_ROOT, 'prototype/assets/app.js'), 'utf8');
const liveSnap = JSON.parse(fs.readFileSync(path.join(V2_ROOT, 'data/live/twii_live_snapshot.json'), 'utf8'));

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

function makeSnap(obsDate, snapQuality = 'FRESH_VALID') {
  return {
    data_mode: 'LIVE',
    generated_at: `${obsDate}T08:00:00Z`,
    market_overview: {
      observation_date: obsDate,
      market_observation_time: `${obsDate}T13:30:00+08:00`,
      close_value: 40963.46,
      data_version: 'data-v1.0.0'
    },
    data_quality: {
      status_code: snapQuality,
      staleness_seconds: 9000,
      failed_guards: []
    }
  };
}

(async () => {
  // FG-1: Friday data on Saturday -> FRESH
  await test('FG-1. 週五資料 (2026-12-04) 在週六 (2026-12-05 18:00+08:00) 仍為 FRESH', () => {
    const res = evaluateClientFreshness(makeSnap('2026-12-04'), '2026-12-05T10:00:00Z');
    assert(res.live_freshness_status === 'FRESH', `Expected FRESH, got ${res.live_freshness_status}`);
    assert(res.expected_trading_date === '2026-12-04', `Expected 2026-12-04, got ${res.expected_trading_date}`);
    assert(res.block_formal_signals === false, 'FRESH should not block');
  });

  // FG-2: Friday data on Sunday -> FRESH
  await test('FG-2. 週五資料 (2026-12-04) 在週日 (2026-12-06 20:00+08:00) 仍為 FRESH', () => {
    const res = evaluateClientFreshness(makeSnap('2026-12-04'), '2026-12-06T12:00:00Z');
    assert(res.live_freshness_status === 'FRESH', `Expected FRESH, got ${res.live_freshness_status}`);
    assert(res.expected_trading_date === '2026-12-04', 'Expected 2026-12-04');
  });

  // FG-3: Friday data on Monday morning (before 14:30+08:00 close publish) -> FRESH
  await test('FG-3. 週五資料在週一收盤前 (2026-12-07 11:00+08:00) 不誤判 STALE', () => {
    const res = evaluateClientFreshness(makeSnap('2026-12-04'), '2026-12-07T03:00:00Z');
    assert(res.live_freshness_status === 'FRESH', `Expected FRESH, got ${res.live_freshness_status}`);
    assert(res.expected_trading_date === '2026-12-04', 'Expected 2026-12-04');
  });

  // FG-4: Friday data on Monday after 15:15+08:00 deadline -> STALE (even though snapshot says FRESH_VALID!)
  await test('FG-4. 交易日已結束逾時但快照仍停在前一日 (2026-12-07 16:00+08:00) -> 必須判定 STALE', () => {
    const res = evaluateClientFreshness(makeSnap('2026-12-04', 'FRESH_VALID'), '2026-12-07T08:00:00Z');
    assert(res.live_freshness_status === 'STALE', `Expected STALE, got ${res.live_freshness_status}`);
    assert(res.snapshot_quality_code === 'FRESH_VALID', 'Original snapshot quality preserved separately');
    assert(res.expected_trading_date === '2026-12-07', 'Expected 2026-12-07');
    assert(res.block_formal_signals === true, 'STALE must block formal signals');
  });

  // FG-5: Stale 12/03 snapshot viewed on Saturday 12/05 -> STALE (exact incident reproduction!)
  await test('FG-5. 事故重現：12/03 快照在 12/05 開啟（應有 12/04）-> 必須即時判定 STALE，不冒充 FRESH', () => {
    const res = evaluateClientFreshness(makeSnap('2026-12-03', 'FRESH_VALID'), '2026-12-05T10:00:00Z');
    assert(res.live_freshness_status === 'STALE', `Expected STALE, got ${res.live_freshness_status}`);
    assert(res.expected_trading_date === '2026-12-04', 'Expected 2026-12-04');
    assert(res.actual_observation_date === '2026-12-03', 'Actual 2026-12-03');
    assert(res.block_formal_signals === true, 'Must block formal signals');
  });

  // FG-6: Consecutive holidays (Lunar New Year & 2025/2026 added national holidays) -> FRESH
  await test('FG-6. 連續假期 (2026 春節 02/12–02/20) 與新增國定假日 (2026-09-28 教師節) 不誤判 STALE', () => {
    const lny = evaluateClientFreshness(makeSnap('2026-02-11'), '2026-02-20T09:00:00Z');
    assert(lny.live_freshness_status === 'FRESH', `LNY should be FRESH, got ${lny.live_freshness_status}`);
    const td = evaluateClientFreshness(makeSnap('2026-09-24'), '2026-09-28T09:00:00Z'); // 09-25 Mid-Autumn, 09-28 Teachers Day
    assert(td.live_freshness_status === 'FRESH', `09-28 Teachers Day should be FRESH, got ${td.live_freshness_status}`);
    assert(td.expected_trading_date === '2026-09-24', `Expected 2026-09-24, got ${td.expected_trading_date}`);
  });

  // FG-7: Out-of-coverage date (2027-01-04) -> UNKNOWN (NEVER default to FRESH)
  await test('FG-7. 日曆涵蓋範圍外 (2027-01-04) -> UNKNOWN 且阻斷訊號（絕不默認 FRESH）', () => {
    const res = evaluateClientFreshness(makeSnap('2026-12-31'), '2027-01-04T08:00:00Z');
    assert(res.live_freshness_status === 'UNKNOWN', `Expected UNKNOWN, got ${res.live_freshness_status}`);
    assert(res.effective_quality_code === 'CALENDAR_COVERAGE_UNKNOWN', 'Expected CALENDAR_COVERAGE_UNKNOWN');
    assert(res.block_formal_signals === true, 'UNKNOWN must block formal signals');
  });

  // FG-8: Missing or malformed snapshot -> ERROR
  await test('FG-8. Snapshot 缺失或觀測日損毀 -> ERROR', () => {
    assert(evaluateClientFreshness(null, '2026-12-05T10:00:00Z').live_freshness_status === 'ERROR', 'Null snapshot -> ERROR');
    assert(evaluateClientFreshness({ data_mode: 'LIVE' }, '2026-12-05T10:00:00Z').live_freshness_status === 'ERROR', 'Missing overview -> ERROR');
  });

  // FG-9: Dashboard DOM test when calendar module is missing -> UNKNOWN + INDETERMINATE (never FRESH)
  await test('FG-9. 前端日曆模組缺失時 -> 顯示 UNKNOWN 警告且將 Market Phase 降級為 INDETERMINATE', async () => {
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://127.0.0.1:4173/' });
    const { window } = dom;
    window.Element.prototype.scrollIntoView = () => {};
    window.fetch = async () => ({ ok: true, status: 200, json: async () => liveSnap });
    window.eval(regJs);
    window.eval(mockJs);
    // Intentionally DO NOT load calJs!
    window.eval(appJs);
    await new Promise((r) => setTimeout(r, 30));
    const doc = window.document;
    assert(!doc.getElementById('stale-alert-banner').classList.contains('hidden'), 'Alert banner must be visible');
    assert(doc.getElementById('quality-badge').textContent.includes('UNKNOWN'), 'Quality badge must show UNKNOWN');
    assert(doc.getElementById('phase-code').textContent === 'INDETERMINATE', 'Market Phase must degrade to INDETERMINATE');
    assert(doc.getElementById('registry-signal-guard').textContent.includes('已阻斷'), 'Formal signals must be blocked');
  });

  // FG-10: Dashboard DOM test with real calendar on stale date (2026-12-07 16:00+08:00 with 12/04 snap) -> STALE + INDETERMINATE + preserves numbers
  await test('FG-10. 前端於 12/07 16:00 讀取 12/04 快照 -> 即時標示 STALE、保留原始收盤供診斷、階段降級 INDETERMINATE', async () => {
    const staleSnapFixture = JSON.parse(JSON.stringify(liveSnap));
    staleSnapFixture.market_overview.observation_date = '2026-12-04';
    staleSnapFixture.market_overview.as_of_time = '2026-12-04T14:30:00+08:00';
    staleSnapFixture.market_overview.market_observation_time = '2026-12-04T13:30:00+08:00';
    staleSnapFixture.market_overview.close_value = 40963.46;
    if (staleSnapFixture.data_quality) {
      staleSnapFixture.data_quality.status_code = 'FRESH_VALID';
    }
    if (staleSnapFixture.market_phase) {
      staleSnapFixture.market_phase.observation_date = '2026-12-04';
      staleSnapFixture.market_phase.phase_code = 'CORRECTION';
    }
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://127.0.0.1:4173/' });
    const { window } = dom;
    window.Element.prototype.scrollIntoView = () => {};
    window.__ME2_TEST_NOW_ISO__ = '2026-12-07T08:00:00Z';
    window.fetch = async () => ({ ok: true, status: 200, json: async () => staleSnapFixture });
    window.eval(calJs);
    window.eval(regJs);
    window.eval(mockJs);
    window.eval(appJs);
    await new Promise((r) => setTimeout(r, 30));
    const doc = window.document;
    assert(doc.getElementById('ov-close').textContent === '40,963.46', 'Must preserve original close for diagnosis');
    assert(doc.getElementById('quality-badge').textContent.includes('STALE'), 'Badge must show STALE');
    assert(doc.getElementById('phase-code').textContent === 'INDETERMINATE', 'Phase must degrade to INDETERMINATE');
    assert(doc.getElementById('ov-lineage').textContent.includes('2026-12-07'), 'Must display expected trading date 2026-12-07');
    assert(doc.getElementById('ov-lineage').textContent.includes('2026-12-04'), 'Must display actual observation date 2026-12-04');
  });

  console.log(`\nFreshness Guard Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
