/**
 * MARKET ENGINE 2.0 — End-to-End Stability Verification Suite (TWII Vertical Slice)
 * Verifies dynamic /api/live/twii loading, missing/corrupted/mismatched snapshot ERROR handling,
 * zero hardcoded values, LIVE/MOCK non-contamination, hidden unbuilt modules, and signal blocking.
 */

const fs = require('fs');
const path = require('path');
let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  ({ JSDOM } = require('C:/Users/voyag/.gemini/antigravity/brain/fdb62778-5864-4992-b249-1f8c99e914e5/scratch/mermaid_check/node_modules/jsdom'));
}

const V2_ROOT = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(V2_ROOT, 'prototype/index.html'), 'utf8');
const calJs = fs.readFileSync(path.join(V2_ROOT, 'src/core/twseCalendar.js'), 'utf8');
const regJs = fs.readFileSync(path.join(V2_ROOT, 'src/core/capabilityRegistry.js'), 'utf8');
const mockJs = fs.readFileSync(path.join(V2_ROOT, 'prototype/mock-data/scenarios.js'), 'utf8');
const appJs = fs.readFileSync(path.join(V2_ROOT, 'prototype/assets/app.js'), 'utf8');
const liveJsonRaw = fs.readFileSync(path.join(V2_ROOT, 'data/live/twii_live_snapshot.json'), 'utf8');
const liveSnapObj = JSON.parse(liveJsonRaw);

let passed = 0;
let failed = 0;

async function runCase(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (e) {
    failed++;
    console.error(`[FAIL] ${name}: ${e.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function bootDashboard(mockFetchImpl) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://127.0.0.1:4173/' });
  const { window } = dom;
  window.Element.prototype.scrollIntoView = () => {};
  window.fetch = mockFetchImpl;
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.message));

  window.__ME2_TEST_NOW_ISO__ = `${liveSnapObj.market_overview.observation_date}T08:00:00Z`;
  window.eval(calJs);
  window.eval(regJs);
  window.eval(mockJs);
  window.eval(appJs);
  return { window, doc: window.document, errors };
}

(async () => {
  // E2E 1: Confirm zero hardcoded TWII/MA/Dist values in app.js & index.html
  await runCase('E2E-1. 前端無寫死 TWII / MA60 / MA240 / Dist 數值', async () => {
    assert(!appJs.includes('41252.01') && !appJs.includes('44880'), 'app.js must not hardcode TWII numbers');
    assert(!html.includes('41252.01') && !html.includes('twii_live_snapshot.js'), 'index.html must dynamically fetch JSON snapshot');
  });

  // E2E 2: Dynamic fetch of valid Live Snapshot via /api/live/twii
  await runCase('E2E-2. Dashboard 動態讀取最新 Live Snapshot、顯示 Market Phase v0.1 且隱藏未建置模組', async () => {
    let fetchedUrl = null;
    const { window, doc, errors } = bootDashboard(async (url) => {
      fetchedUrl = url;
      return { ok: true, status: 200, json: async () => liveSnapObj };
    });
    await new Promise((r) => setTimeout(r, 30));
    assert(fetchedUrl && fetchedUrl.startsWith('./api/live/twii?t='), `Expected dynamic /api/live/twii fetch, got ${fetchedUrl}`);
    const expectedClose = Number(liveSnapObj.market_overview.close_value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    assert(doc.getElementById('ov-close').textContent === expectedClose, `Expected live close ${expectedClose}, got ${doc.getElementById('ov-close').textContent}`);
    assert(!doc.getElementById('card-overview').classList.contains('hidden'), 'Overview visible');
    assert(!doc.getElementById('card-phase').classList.contains('hidden'), 'Market Phase v0.1 must be visible in LIVE mode');
    assert(doc.getElementById('phase-code').textContent === liveSnapObj.market_phase.phase_code, 'Rendered live phase_code');
    assert(doc.getElementById('phase-meta-list').textContent.includes('phase-a-plus-sym-v0.1.0'), 'Must display threshold_config_version');
    assert(doc.getElementById('phase-meta-list').textContent.includes('未定案'), 'Must disclose unmapped risk_regime');
    assert(doc.getElementById('card-entry').classList.contains('hidden'), 'Entry Strategy hidden');
    assert(doc.getElementById('card-opportunity').classList.contains('hidden'), 'Opportunity hidden');
    assert(doc.getElementById('card-decision').classList.contains('hidden'), 'Decision Intelligence hidden');
    assert(errors.length === 0, `JS errors: ${errors.join('; ')}`);
  });

  // E2E 3: Missing Snapshot (HTTP 404) -> ERROR banner, NO fake numbers, NO fallback to Mock
  await runCase('E2E-3. Snapshot 缺失 (HTTP 404) -> 顯示 ERROR 且不回退假數字', async () => {
    const { doc, errors } = bootDashboard(async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: 'SNAPSHOT_NOT_FOUND' })
    }));
    await new Promise((r) => setTimeout(r, 30));
    assert(!doc.getElementById('stale-alert-banner').classList.contains('hidden'), 'ERROR banner must be visible');
    assert(doc.getElementById('quality-badge').textContent.includes('ERROR'), 'Quality badge must show ERROR');
    assert(doc.getElementById('ov-close').textContent === '—', 'Close must be cleared to — (never fake/mock number)');
    assert(doc.getElementById('ind-dist-short').textContent === '—', 'Dist60 must be cleared to —');
    assert(doc.getElementById('registry-signal-guard').textContent.includes('已阻斷'), 'Formal signals must be blocked');
    assert(errors.length === 0, `JS errors: ${errors.join('; ')}`);
  });

  // E2E 4: Corrupted Snapshot JSON -> ERROR banner, NO fake numbers
  await runCase('E2E-4. Snapshot JSON 損毀無法解析 -> 顯示 ERROR 且不回退假數字', async () => {
    const { doc, errors } = bootDashboard(async () => ({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token < in JSON'); }
    }));
    await new Promise((r) => setTimeout(r, 30));
    assert(doc.getElementById('stale-alert-banner').textContent.includes('損毀無法解析'), 'Must show JSON parse error');
    assert(doc.getElementById('ov-close').textContent === '—', 'Close must remain —');
    assert(errors.length === 0, `JS errors: ${errors.join('; ')}`);
  });

  // E2E 5: Version mismatch Snapshot -> ERROR banner
  await runCase('E2E-5. Snapshot 資料版本不符 -> 顯示版本驗證失敗 ERROR', async () => {
    const badVer = JSON.parse(liveJsonRaw);
    badVer.market_overview.data_version = 'data-v9.9.9-incompatible';
    const { doc, errors } = bootDashboard(async () => ({
      ok: true,
      status: 200,
      json: async () => badVer
    }));
    await new Promise((r) => setTimeout(r, 30));
    assert(doc.getElementById('stale-alert-banner').textContent.includes('DATA_VERSION_MISMATCH'), 'Must report version mismatch');
    assert(doc.getElementById('ov-close').textContent === '—', 'Close must remain — on version mismatch');
    assert(errors.length === 0, `JS errors: ${errors.join('; ')}`);
  });

  // E2E 6: LIVE <-> MOCK switching with zero cross-contamination + STALE degradation of Market Phase
  await runCase('E2E-6. LIVE / MOCK 雙向切換、零資料污染與 LIVE STALE 降級為 INDETERMINATE 驗證', async () => {
    const { doc, errors } = bootDashboard(async () => ({
      ok: true,
      status: 200,
      json: async () => liveSnapObj
    }));
    await new Promise((r) => setTimeout(r, 30));
    const expectedClose = Number(liveSnapObj.market_overview.close_value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    assert(doc.getElementById('ov-close').textContent === expectedClose, `Initial LIVE close is ${expectedClose}`);

    // Toggle LIVE STALE simulation -> Market Phase degrades to INDETERMINATE & stays visible
    doc.getElementById('btn-live-stale-sim').click();
    assert(!doc.getElementById('card-phase').classList.contains('hidden'), 'STALE Market Phase must remain visible');
    assert(doc.getElementById('phase-code').textContent === 'INDETERMINATE', 'STALE must degrade phase_code to INDETERMINATE');
    doc.getElementById('btn-live-normal').click();
    assert(doc.getElementById('phase-code').textContent === liveSnapObj.market_phase.phase_code, 'Returning to normal restores live phase_code');

    // Switch to MOCK -> shows Mock 23,150.45 and all 5 cards
    doc.getElementById('btn-mode-mock').click();
    assert(doc.getElementById('ov-close').textContent === '23,150.45', 'MOCK shows 23,150.45');
    assert(!doc.getElementById('card-decision').classList.contains('hidden'), 'MOCK shows Kopitiam commentary');

    // Switch back to LIVE -> still exact live close and unbuilt cards hidden
    doc.getElementById('btn-mode-live').click();
    assert(doc.getElementById('ov-close').textContent === expectedClose, `Returning to LIVE restores exact ${expectedClose}`);
    assert(!doc.getElementById('card-phase').classList.contains('hidden'), 'Returning to LIVE keeps Market Phase visible');
    assert(doc.getElementById('card-decision').classList.contains('hidden'), 'Returning to LIVE re-hides unbuilt cards');
    assert(errors.length === 0, `JS errors: ${errors.join('; ')}`);
  });

  console.log(`\nTWII E2E Stability Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
