/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Schema, Storage & SQL Migration Tests (§7A)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { BriefingStore } = require('../../src/briefing/briefingStore');
const { validateBriefingSchema } = require('../../src/briefing/briefingSchema');
const { createReport20261207, createReport20261204 } = require('../../scripts/seed_briefing_reports');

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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'me2-briefing-store-'));

try {
  // BS-1: SQL migration exists and defines isolated table with all required columns & RLS
  test('BS-1. SQL Migration 定義獨立資料表 ai_daily_briefing_reports、欄位、約束與 RLS', () => {
    const sqlPath = path.resolve(__dirname, '../../db/migrations/001_create_ai_daily_briefing_reports.sql');
    assert(fs.existsSync(sqlPath), 'Migration SQL file must exist');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    [
      'CREATE TABLE IF NOT EXISTS public.ai_daily_briefing_reports',
      'report_date',
      'report_title',
      'report_type',
      'executive_conclusion',
      'report_body',
      'report_sections',
      'market_observation_date',
      'generated_at',
      'source_metadata',
      'engine_data_status',
      'engine_last_updated_at',
      'report_status',
      'ENABLE ROW LEVEL SECURITY',
      "'FRESH', 'STALE', 'INCOMPLETE', 'UNAVAILABLE'"
    ].forEach((token) => assert(sql.includes(token), `SQL migration missing: ${token}`));
  });

  // BS-2: Write new report & verify full content preserved with distinct dates
  test('BS-2. 新報告正常寫入、完整內文不遺失，且正確區分 report_date / observation_date / generated_at', () => {
    const store = new BriefingStore({ dataDir: tmpDir });
    const r04 = createReport20261204();
    const saved = store.saveReport(r04);
    assert(saved.id === 'briefing_20261204_daily_v1', 'Saved id matches');
    assert(saved.report_date === '2026-12-04', 'report_date preserved');
    assert(saved.market_observation_date === '2026-12-04', 'market_observation_date preserved');
    assert(saved.generated_at === '2026-12-05T10:00:00Z', 'generated_at distinct from market_observation_date');
    assert(saved.engine_last_updated_at === '2026-12-05T09:51:12Z', 'engine_last_updated_at preserved');

    const loaded = store.getReportById(saved.id);
    assert(loaded.report_body === r04.report_body, 'Full report_body preserved without truncation');
    assert(Object.keys(loaded.report_sections).length === 5, 'All 5 Action-First fixed sections preserved');
  });

  // BS-3: Multiple reports stored independently & historical lookup works in descending date order
  test('BS-3. 歷史報告可查詢且依報告日期新到舊排序，互不覆蓋', () => {
    const store = new BriefingStore({ dataDir: tmpDir });
    const r07 = createReport20261207();
    store.saveReport(r07);

    const list = store.listReports();
    assert(list.length === 2, `Expected 2 reports, got ${list.length}`);
    assert(list[0].id === 'briefing_20261207_daily_v1', 'Latest report is 2026-12-07');
    assert(list[1].id === 'briefing_20261204_daily_v1', 'Historical report is 2026-12-04');

    const latest = store.getLatestReport();
    assert(latest.id === 'briefing_20261207_daily_v1', 'getLatestReport returns 2026-12-07');
    const hist = store.getReportById('briefing_20261204_daily_v1');
    assert(hist.market_observation_date === '2026-12-04', 'Historical report 2026-12-04 remains intact');
  });

  // BS-4: Duplicate report ID cannot silently overwrite historical report
  test('BS-4. 同 ID 重複寫入時拒絕無聲覆蓋（保護歷史報告）', () => {
    const store = new BriefingStore({ dataDir: tmpDir });
    let threwCode = null;
    try {
      store.saveReport(createReport20261207());
    } catch (e) {
      threwCode = e.code;
    }
    assert(threwCode === 'DUPLICATE_REPORT_ID', `Expected DUPLICATE_REPORT_ID, got ${threwCode}`);
  });

  // BS-5: Schema rejects invalid engine_data_status or missing section
  test('BS-5. Schema 驗證攔截非法 engine_data_status 與缺漏段落', () => {
    const bad = createReport20261207();
    bad.engine_data_status = 'OPTIMISTIC_GUESS';
    delete bad.report_sections.section_5_data_quality_and_sources;
    const res = validateBriefingSchema(bad);
    assert(!res.valid, 'Invalid report must fail schema validation');
    assert(res.errors.some((e) => e.includes('engine_data_status')), 'Must flag invalid engine_data_status');
    assert(res.errors.some((e) => e.includes('section_5_data_quality_and_sources')), 'Must flag missing section 5');
  });
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\nBriefing Schema & Storage Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
