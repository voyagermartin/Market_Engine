/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Dashboard, API & Freshness E2E Tests (§7B & §7D)
 * Verifies:
 * - Decision-First continuous reading layout (all 6 fixed sections visible, zero accordions/tabs hiding content)
 * - Real HTTP API (/api/briefings, /api/briefings/latest, /api/briefings/:id, POST /api/briefings policy 422 guard)
 * - Historical report switching (2026-12-07 <-> 2026-12-04)
 * - All 4 Freshness states: FRESH, STALE, INCOMPLETE, UNAVAILABLE
 * - Triggered 0050 NT$0.05 ladder rendering vs. locked non-triggered state
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
let JSDOM;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  ({ JSDOM } = require('C:/Users/voyag/.gemini/antigravity/brain/fdb62778-5864-4992-b249-1f8c99e914e5/scratch/mermaid_check/node_modules/jsdom'));
}

const { createServer } = require('../../prototype/serve');
const { BriefingStore } = require('../../src/briefing/briefingStore');
const { evaluate0050Opportunity } = require('../../src/briefing/briefingSchema');
const { createReport20261207, createReport20261204 } = require('../../scripts/seed_briefing_reports');

const V2_ROOT = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(V2_ROOT, 'prototype/index.html'), 'utf8');
const calJs = fs.readFileSync(path.join(V2_ROOT, 'src/core/twseCalendar.js'), 'utf8');
const regJs = fs.readFileSync(path.join(V2_ROOT, 'src/core/capabilityRegistry.js'), 'utf8');
const bSchemaJs = fs.readFileSync(path.join(V2_ROOT, 'src/briefing/briefingSchema.js'), 'utf8');
const bPolicyJs = fs.readFileSync(path.join(V2_ROOT, 'src/briefing/policyGuard.js'), 'utf8');
const mockJs = fs.readFileSync(path.join(V2_ROOT, 'prototype/mock-data/scenarios.js'), 'utf8');
const appJs = fs.readFileSync(path.join(V2_ROOT, 'prototype/assets/app.js'), 'utf8');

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

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'me2-briefing-e2e-'));
  const testStore = new BriefingStore({ dataDir: tmpDir });
  testStore.saveReport(createReport20261204());
  testStore.saveReport(createReport20261207());

  const server = createServer(testStore);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // BE-1: HTTP API read & policy rejection on POST
    await runCase('BE-1. Briefing REST API 支援最新／歷史讀取，且 POST 違規報告回傳 HTTP 422', async () => {
      const listRes = await fetch(`${baseUrl}/api/briefings`);
      assert(listRes.status === 200, `Expected 200, got ${listRes.status}`);
      const listJson = await listRes.json();
      assert(listJson.count === 2 && listJson.reports[0].id === 'briefing_20261207_daily_v1', 'List order correct');

      const latestRes = await fetch(`${baseUrl}/api/briefings/latest`);
      assert(latestRes.status === 200, 'Latest 200');
      const latestJson = await latestRes.json();
      assert(latestJson.report_date === '2026-12-07', 'Latest date 2026-12-07');

      const histRes = await fetch(`${baseUrl}/api/briefings/briefing_20261204_daily_v1`);
      assert(histRes.status === 200, 'Historical 200');
      const histJson = await histRes.json();
      assert(histJson.report_date === '2026-12-04', 'Historical date 2026-12-04');

      // POST violating report (sell advice) -> HTTP 422
      const badReport = createReport20261207();
      badReport.id = 'briefing_bad_sell_test';
      badReport.report_date = '2026-12-08';
      badReport.executive_conclusion = '建議立即賣出 0050 並執行停損。';
      const postRes = await fetch(`${baseUrl}/api/briefings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badReport)
      });
      assert(postRes.status === 422, `Expected 422 for policy violation, got ${postRes.status}`);
      const postErr = await postRes.json();
      assert(postErr.error === 'POLICY_VIOLATION', `Expected POLICY_VIOLATION, got ${postErr.error}`);
    });

    // BE-2: Dashboard Action-First continuous reading (all 5 sections, zero accordions/tabs, zero core ticker leaks)
    await runCase('BE-2. 首頁首段為今日行動指引、完整 5 段連續呈現（無 Accordion/Tabs 且零核心代號洩漏）', async () => {
      const dom = new JSDOM(html, { runScripts: 'outside-only', url: `${baseUrl}/` });
      const { window } = dom;
      window.Element.prototype.scrollIntoView = () => {};
      window.__ME2_TEST_NOW_ISO__ = '2026-12-07T08:30:00Z';
      window.fetch = (u, opts) => fetch(new URL(u, baseUrl).href, opts);
      const errors = [];
      window.addEventListener('error', (e) => errors.push(e.message));

      window.eval(calJs);
      window.eval(regJs);
      window.eval(bSchemaJs);
      window.eval(bPolicyJs);
      window.eval(mockJs);
      window.eval(appJs);
      await new Promise((r) => setTimeout(r, 80));

      const doc = window.document;
      const briefingEl = doc.getElementById('ai-daily-briefing');
      const historyEl = doc.getElementById('briefing-history-section');
      const evidenceEl = doc.querySelector('main.dashboard-grid');
      const consoleEl = doc.getElementById('engineering-console');
      assert(briefingEl && historyEl && evidenceEl && consoleEl, 'All 4 Report-First zones exist');
      assert(Boolean(briefingEl.compareDocumentPosition(historyEl) & 4), 'Briefing MUST appear above History');
      assert(Boolean(historyEl.compareDocumentPosition(evidenceEl) & 4), 'History MUST appear above Quantitative Evidence');
      assert(Boolean(evidenceEl.compareDocumentPosition(consoleEl) & 4), 'Quantitative Evidence MUST appear above Engineering Console');
      assert(briefingEl.querySelectorAll('details, .accordion-list, [role="tablist"]').length === 0, 'Briefing MUST NOT use accordions or tabs');

      ['briefing-sec-1', 'briefing-sec-2', 'briefing-sec-3', 'briefing-sec-4', 'briefing-sec-5'].forEach((id) => {
        const sec = doc.getElementById(id);
        assert(sec && !sec.classList.contains('hidden'), `Section ${id} must be visible without clicking`);
      });

      assert(doc.getElementById('briefing-h-sec1').textContent.trim() === '今日行動指引', 'First section MUST be 今日行動指引');
      assert(!briefingEl.textContent.includes('0050'), 'Rendered 2026-12-07 briefing DOM MUST NOT contain 0050');
      assert(doc.getElementById('briefing-report-date').textContent === '2026-12-07', 'Shows 2026-12-07 report');
      assert(
        doc.getElementById('briefing-dca-statement').textContent === '持續執行，絕不停止。',
        'Fixed DCA statement rendered'
      );
      assert(
        doc.getElementById('briefing-s1-opp-badge').textContent.includes('UNDETERMINED'),
        'Section 01 Opportunity badge shows UNDETERMINED when TSM/core ETF missing'
      );
      assert(
        doc.getElementById('briefing-opp-status').textContent.includes('無法判斷'),
        'Missing TSM/core ETF data must state 無法判斷'
      );
      assert(doc.getElementById('briefing-s3-factors').children.length === 1, 'Section 03 shows only verified impactful factor (no empty filler)');
      assert(errors.length === 0, `JS errors: ${errors.join('; ')}`);

      // Test switching to historical report (2026-12-04) — must also obey Naming Policy
      const sel = doc.getElementById('briefing-history-select');
      assert(sel.options.length === 2, 'History selector lists both reports');
      sel.value = 'briefing_20261204_daily_v1';
      sel.dispatchEvent(new window.Event('change'));
      await new Promise((r) => setTimeout(r, 200));
      assert(doc.getElementById('briefing-report-date').textContent === '2026-12-04', 'Switched to historical 2026-12-04 report');
      assert(doc.getElementById('briefing-s1-signal').textContent.includes('40,963.46'), 'Historical 12/04 signal rendered');
      assert(!briefingEl.textContent.includes('0050'), 'Historical 2026-12-04 briefing DOM MUST NOT contain 0050');
    });

    // BE-3: All 4 Freshness States (FRESH, STALE, INCOMPLETE, UNAVAILABLE) render honestly
    await runCase('BE-3. 四種資料新鮮度狀態（FRESH / STALE / INCOMPLETE / UNAVAILABLE）皆誠實呈現', async () => {
      const dom = new JSDOM(html, { runScripts: 'outside-only', url: `${baseUrl}/` });
      const { window } = dom;
      window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
      window.eval(calJs);
      window.eval(regJs);
      window.eval(bSchemaJs);
      window.eval(bPolicyJs);
      window.eval(mockJs);
      window.eval(appJs);
      await new Promise((r) => setTimeout(r, 40));

      const doc = window.document;
      const hook = window.__ME2_TEST__;

      // 1. FRESH
      const freshRep = createReport20261207();
      freshRep.engine_data_status = 'FRESH';
      freshRep.report_sections.section_5_data_quality_and_sources.engine_data_status = 'FRESH';
      freshRep.report_sections.section_5_data_quality_and_sources.gaps_or_delays = [];
      hook.renderBriefingReport(freshRep, { live_freshness_status: 'FRESH', reason: '' });
      assert(doc.getElementById('briefing-freshness-badge').textContent.includes('FRESH'), 'Badge shows FRESH');

      // 2. STALE (live engine STALE overrides FRESH report honestly!)
      hook.renderBriefingReport(freshRep, { live_freshness_status: 'STALE', reason: 'TWII 落後前一交易日' });
      assert(doc.getElementById('briefing-freshness-badge').textContent.includes('STALE'), 'Badge downgrades to STALE');
      assert(doc.getElementById('briefing-freshness-notice').textContent.includes('STALE'), 'Notice discloses STALE');

      // 3. INCOMPLETE
      const incRep = createReport20261207();
      hook.renderBriefingReport(incRep, { live_freshness_status: 'FRESH', reason: '' });
      assert(doc.getElementById('briefing-freshness-badge').textContent.includes('INCOMPLETE'), 'Badge shows INCOMPLETE');

      // 4. UNAVAILABLE (null report)
      hook.renderBriefingReport(null, { live_freshness_status: 'ERROR', reason: '端點中斷' });
      assert(doc.getElementById('briefing-freshness-badge').textContent.includes('UNAVAILABLE'), 'Badge shows UNAVAILABLE');
      assert(doc.getElementById('briefing-s1-conclusion').textContent.includes('暫無法做出可靠判斷'), 'UNAVAILABLE honest disclaimer');
    });

    // BE-4: Triggered 0050 Opportunity Ladder renders exact NT$0.05 ticks in DOM
    await runCase('BE-4. TSM 達 -4.00% 觸發條件時，前端正確渲染 4%/5%/6%/7%/9.5% 之 NT$0.05 階梯觀察價表', async () => {
      const dom = new JSDOM(html, { runScripts: 'outside-only', url: `${baseUrl}/` });
      const { window } = dom;
      window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
      window.eval(calJs);
      window.eval(regJs);
      window.eval(bSchemaJs);
      window.eval(bPolicyJs);
      window.eval(mockJs);
      window.eval(appJs);
      await new Promise((r) => setTimeout(r, 30));

      const rep = createReport20261207();
      rep.report_sections.section_1_action_guidance.opportunity_action_state = 'TRIGGERED';
      rep.report_sections.section_2_opportunity_watch.opportunity = evaluate0050Opportunity({
        tsmPrevCloseChangePct: -4.85,
        tsmTradeDate: '2026-12-06',
        etf0050RefClose: 192.35,
        etf0050TradeDate: '2026-12-07'
      });
      window.__ME2_TEST__.renderBriefingReport(rep, { live_freshness_status: 'FRESH', reason: '' });

      const doc = window.document;
      assert(!doc.getElementById('ai-daily-briefing').textContent.includes('0050'), 'Triggered ladder DOM MUST NOT contain 0050');
      assert(doc.getElementById('briefing-s1-opp-badge').textContent.includes('TRIGGERED'), 'Section 01 badge shows TRIGGERED');
      assert(doc.getElementById('briefing-opp-badge').textContent.includes('TRIGGERED'), 'Section 02 badge shows TRIGGERED');
      const rows = doc.querySelectorAll('#briefing-opp-ladder-wrap tbody tr');
      assert(rows.length === 5, `Expected 5 ladder rows, got ${rows.length}`);
      const wrapText = doc.getElementById('briefing-opp-ladder-wrap').textContent;
      ['-4%', '-5%', '-6%', '-7%', '-9.5%', 'NT$184.65', 'NT$182.75', 'NT$180.80', 'NT$178.90', 'NT$174.10'].forEach((tok) => {
        assert(wrapText.includes(tok), `Ladder table missing ${tok}`);
      });

      // Also verify NOT_TRIGGERED and UNDETERMINED (0050 missing) render clearly in Section 01 & 02
      rep.report_sections.section_1_action_guidance.opportunity_action_state = 'NOT_TRIGGERED';
      rep.report_sections.section_2_opportunity_watch.opportunity = evaluate0050Opportunity({
        tsmPrevCloseChangePct: -3.99,
        tsmTradeDate: '2026-12-06',
        etf0050RefClose: 192.35,
        etf0050TradeDate: '2026-12-07'
      });
      window.__ME2_TEST__.renderBriefingReport(rep, { live_freshness_status: 'FRESH', reason: '' });
      assert(doc.getElementById('briefing-s1-opp-badge').textContent.includes('NOT_TRIGGERED'), 'Section 01 shows NOT_TRIGGERED');
      assert(doc.getElementById('briefing-opp-status').textContent.includes('未觸發，不啟動機會型佈局評估。'), 'Must render fixed not-triggered text');

      rep.report_sections.section_1_action_guidance.opportunity_action_state = 'UNDETERMINED';
      rep.report_sections.section_2_opportunity_watch.opportunity = evaluate0050Opportunity({
        tsmPrevCloseChangePct: -4.5,
        tsmTradeDate: '2026-12-06',
        etf0050RefClose: null,
        etf0050TradeDate: null
      });
      window.__ME2_TEST__.renderBriefingReport(rep, { live_freshness_status: 'FRESH', reason: '' });
      assert(doc.getElementById('briefing-s1-opp-badge').textContent.includes('UNDETERMINED'), 'Section 01 maps missing core ETF close to UNDETERMINED');
      assert(doc.getElementById('briefing-opp-status').textContent.includes('無法計算階梯價格'), 'Section 02 explains 無法計算階梯價格');
    });

    // BE-5: Default latest-report resolution (even if static index is unsorted) + historical date separation notice
    await runCase('BE-5. 首次載入必取最新有效報告（即使索引未排序）且歷史報告明確區隔觀察日與引擎最新日期', async () => {
      const r04 = createReport20261204();
      const r07 = createReport20261207();
      const unsortedStaticIndex = {
        reports: [
          { id: r04.id, report_date: r04.report_date, report_title: r04.report_title, market_observation_date: r04.market_observation_date, generated_at: r04.generated_at, engine_data_status: r04.engine_data_status, report_status: r04.report_status },
          { id: r07.id, report_date: r07.report_date, report_title: r07.report_title, market_observation_date: r07.market_observation_date, generated_at: r07.generated_at, engine_data_status: r07.engine_data_status, report_status: r07.report_status }
        ]
      };
      const liveSnap1208 = JSON.parse(fs.readFileSync(path.join(V2_ROOT, 'data/live/twii_live_snapshot.json'), 'utf8'));

      // Simulate static GitHub Pages hostname (non-localhost) with intentionally unsorted index.json
      const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://voyagermartin.github.io/Market_Engine/v2/' });
      const { window } = dom;
      window.Element.prototype.scrollIntoView = () => {};
      window.__ME2_TEST_NOW_ISO__ = '2026-12-08T09:00:00Z';
      window.fetch = async (u) => {
        const s = String(u);
        if (s.includes('briefing-data/index.json')) return { ok: true, status: 200, json: async () => unsortedStaticIndex };
        if (s.includes(r07.id)) return { ok: true, status: 200, json: async () => r07 };
        if (s.includes(r04.id)) return { ok: true, status: 200, json: async () => r04 };
        if (s.includes('twii_live_snapshot.json')) return { ok: true, status: 200, json: async () => liveSnap1208 };
        return { ok: false, status: 404, json: async () => ({}) };
      };
      window.eval(calJs);
      window.eval(regJs);
      window.eval(bSchemaJs);
      window.eval(bPolicyJs);
      window.eval(mockJs);
      window.eval(appJs);
      await new Promise((r) => setTimeout(r, 80));

      const doc = window.document;
      assert(doc.getElementById('briefing-report-date').textContent === '2026-12-07', 'Must auto-load latest 2026-12-07 even when index.json is unsorted');
      assert(doc.getElementById('briefing-history-select').value === 'briefing_20261207_daily_v1', 'Dropdown value must match loaded latest report');
      assert(doc.getElementById('briefing-engine-latest-date').textContent === liveSnap1208.market_overview.observation_date, 'Must display Engine latest observation date separately');
      assert(!doc.getElementById('briefing-date-mismatch-notice').classList.contains('hidden'), 'Must show date-separation notice when report date != engine latest date');

      // Switch to historical 2026-12-04 -> heading switches to 當日行動指引 and historical pill appears
      const sel = doc.getElementById('briefing-history-select');
      sel.value = r04.id;
      sel.dispatchEvent(new window.Event('change'));
      await new Promise((r) => setTimeout(r, 60));
      assert(doc.getElementById('briefing-h-sec1').textContent.includes('當日行動指引'), 'Historical report must use 當日行動指引');
      assert(!doc.getElementById('briefing-historical-pill').classList.contains('hidden'), 'Historical pill must be visible');
      assert(!doc.getElementById('ai-daily-briefing').textContent.includes('0050'), 'Zero 0050 leak in historical view');
    });
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`\nBriefing Dashboard & API E2E Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
