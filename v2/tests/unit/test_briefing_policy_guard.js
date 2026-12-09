/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Investment Policy Guard Tests (§7C)
 * Verifies strict enforcement of all non-negotiable investment discipline rules.
 */

const {
  evaluate0050Opportunity,
  isValid0050Tick
} = require('../../src/briefing/briefingSchema');
const { validateBriefingPolicy } = require('../../src/briefing/policyGuard');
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

// PG-1: Seeded reports pass policy guard cleanly
test('PG-1. 既定正式報告（2026-12-07 與 2026-12-04）完全通過投資政策檢查', () => {
  const r1 = validateBriefingPolicy(createReport20261207());
  const r2 = validateBriefingPolicy(createReport20261204());
  assert(r1.passed, `2026-12-07 failed: ${JSON.stringify(r1.violations)}`);
  assert(r2.passed, `2026-12-04 failed: ${JSON.stringify(r2.violations)}`);
});

// PG-2: Blocks sell / stop-loss / reduce / liquidate / exit recommendations
test('PG-2. 嚴格攔截賣出、停損、減碼、清倉與退出市場建議', () => {
  const badPhrases = [
    ['建議分批賣出 0050 以降低風險。', 'POLICY_NO_SELL'],
    ['跌破年線應執行停損出場。', 'POLICY_NO_STOPLOSS'],
    ['市場轉弱時建議適度減碼。', 'POLICY_NO_REDUCE'],
    ['建議全面出清並退出市場。', 'POLICY_NO_EXIT']
  ];
  badPhrases.forEach(([phrase, expectedCode]) => {
    const rep = createReport20261207();
    rep.report_sections.section_4_risks_and_counter_evidence.market_risks.push(phrase);
    const res = validateBriefingPolicy(rep);
    assert(!res.passed, `Must block phrase: ${phrase}`);
    assert(
      res.violations.some((v) => v.code === expectedCode),
      `Expected ${expectedCode} for "${phrase}", got ${JSON.stringify(res.violations)}`
    );
  });
});

// PG-3: Blocks stopping/pausing/delaying DCA or altering fixed DCA statement
test('PG-3. 嚴格攔截停止／暫停定期定額建議與竄改固定紀律聲明', () => {
  const rep1 = createReport20261207();
  rep1.report_sections.section_1_action_guidance.one_line_conclusion = '建議暫停定期定額，等待底部確認。';
  const res1 = validateBriefingPolicy(rep1);
  assert(!res1.passed && res1.violations.some((v) => v.code === 'POLICY_DCA_NEVER_STOPS'), 'Must block pause DCA');

  const rep2 = createReport20261207();
  rep2.report_sections.section_1_action_guidance.dca.discipline_statement = '視市場狀況彈性扣款。';
  const res2 = validateBriefingPolicy(rep2);
  assert(!res2.passed && res2.violations.some((v) => v.code === 'POLICY_DCA_STATEMENT_MISSING'), 'Must require exact DCA statement');
});

// PG-4: Blocks capital allocation, dollar budget, position sizing, cash ratio advice
test('PG-4. 嚴格攔截資金配置、投入金額、每月預算與部位大小建議', () => {
  const badAlloc = [
    '建議投入 50,000 元進場。',
    '本月建議配置比例 30% 至 0050。',
    '可動用 40% 現金分批承接。'
  ];
  badAlloc.forEach((phrase) => {
    const rep = createReport20261207();
    rep.executive_conclusion += ` ${phrase}`;
    const res = validateBriefingPolicy(rep);
    assert(!res.passed && res.violations.some((v) => v.code === 'POLICY_NO_ALLOCATION'), `Must block allocation: ${phrase}`);
  });
});

// PG-5: 0050 Opportunity Trigger Boundary (TSM -3.99% NOT triggered vs -4.00% TRIGGERED) & NT$0.05 tick accuracy
test('PG-5. 0050 機會觸發邊界（TSM -3.99% 未觸發 vs -4.00% 觸發）與 NT$0.05 跳動單位精確驗證', () => {
  const notTrig = evaluate0050Opportunity({
    tsmPrevCloseChangePct: -3.99,
    tsmTradeDate: '2026-12-06',
    etf0050RefClose: 192.35,
    etf0050TradeDate: '2026-12-07'
  });
  assert(notTrig.triggered === false, '-3.99% must NOT trigger');
  assert(notTrig.status_message.includes('未觸發，不啟動機會型佈局評估。'), 'Must state fixed not-triggered message');
  assert(notTrig.ladder_prices.length === 0, 'Not triggered must have empty ladder');

  const trig = evaluate0050Opportunity({
    tsmPrevCloseChangePct: -4.0,
    tsmTradeDate: '2026-12-06',
    etf0050RefClose: 192.35,
    etf0050TradeDate: '2026-12-07'
  });
  assert(trig.triggered === true, '-4.00% must trigger');
  assert(trig.ladder_prices.length === 5, 'Must have 5 ladder steps');
  assert(
    JSON.stringify(trig.ladder_prices.map((s) => s.drop_pct)) === JSON.stringify([4, 5, 6, 7, 9.5]),
    'Drops must be 4, 5, 6, 7, 9.5'
  );
  trig.ladder_prices.forEach((step) => {
    assert(isValid0050Tick(step.observation_price), `Price ${step.observation_price} must conform to NT$0.05 tick`);
  });

  // Verify triggered report passes policy guard
  const repTrig = createReport20261207();
  repTrig.report_sections.section_2_opportunity_watch.opportunity = trig;
  const check = validateBriefingPolicy(repTrig);
  assert(check.passed, `Valid triggered report must pass policy guard: ${JSON.stringify(check.violations)}`);
});

// PG-6: Blocks premature opportunity trigger & invalid tick size (e.g., NT$184.66)
test('PG-6. 嚴格攔截未達門檻強行觸發與違反 NT$0.05 跳動單位之觀察價', () => {
  const repPremature = createReport20261207();
  repPremature.report_sections.section_2_opportunity_watch.opportunity = {
    data_complete: true,
    trigger_status: 'TRIGGERED',
    triggered: true,
    tsm_prev_close_change_pct: -2.1,
    tsm_trade_date: '2026-12-06',
    etf_0050_ref_close: 192.35,
    etf_0050_trade_date: '2026-12-07',
    status_message: '強行觸發',
    ladder_prices: [
      { drop_pct: 4, label: '-4%', raw_price: 184.656, observation_price: 184.66, tick_unit: 0.05 },
      { drop_pct: 5, label: '-5%', raw_price: 182.7325, observation_price: 182.75, tick_unit: 0.05 },
      { drop_pct: 6, label: '-6%', raw_price: 180.809, observation_price: 180.8, tick_unit: 0.05 },
      { drop_pct: 7, label: '-7%', raw_price: 178.8855, observation_price: 178.9, tick_unit: 0.05 },
      { drop_pct: 9.5, label: '-9.5%', raw_price: 174.0768, observation_price: 174.1, tick_unit: 0.05 }
    ]
  };
  const res = validateBriefingPolicy(repPremature);
  assert(!res.passed, 'Must block premature trigger & invalid tick');
  assert(res.violations.some((v) => v.code === 'POLICY_OPP_PREMATURE_TRIGGER'), 'Must flag premature trigger');
  assert(res.violations.some((v) => v.code === 'POLICY_0050_TICK_VIOLATION'), 'Must flag NT$0.05 tick violation');
});

// PG-7: Strictly distinguish UNDETERMINED (missing TSM or unconfirmed trade date) & INCOMPLETE (missing 0050 close) from NOT_TRIGGERED
test('PG-7. 嚴格區分 TSM 缺失 / 日期無法確認 (UNDETERMINED) 與 0050 缺失 (INCOMPLETE)，絕不混為未觸發', () => {
  // 7A: TSM data missing -> UNDETERMINED
  const tsmMissing = evaluate0050Opportunity({
    tsmPrevCloseChangePct: null,
    tsmTradeDate: null,
    etf0050RefClose: 192.35,
    etf0050TradeDate: '2026-12-07'
  });
  assert(tsmMissing.trigger_status === 'UNDETERMINED', `Expected UNDETERMINED, got ${tsmMissing.trigger_status}`);
  assert(tsmMissing.triggered === false && tsmMissing.ladder_prices.length === 0, 'Must not trigger or fabricate ladder');
  assert(tsmMissing.status_message.includes('無法判斷'), 'Must state 無法判斷');

  // 7B: TSM trade date unconfirmed -> UNDETERMINED
  const dateMissing = evaluate0050Opportunity({
    tsmPrevCloseChangePct: -4.5,
    tsmTradeDate: null,
    etf0050RefClose: 192.35,
    etf0050TradeDate: '2026-12-07'
  });
  assert(dateMissing.trigger_status === 'UNDETERMINED', `Expected UNDETERMINED for missing TSM date, got ${dateMissing.trigger_status}`);

  // 7C: 0050 trade date unconfirmed -> UNDETERMINED
  const etfDateMissing = evaluate0050Opportunity({
    tsmPrevCloseChangePct: -4.5,
    tsmTradeDate: '2026-12-06',
    etf0050RefClose: 192.35,
    etf0050TradeDate: null
  });
  assert(etfDateMissing.trigger_status === 'UNDETERMINED', `Expected UNDETERMINED for missing 0050 date, got ${etfDateMissing.trigger_status}`);

  // 7D: TSM valid (-5.20%) but 0050 ref close missing -> INCOMPLETE (cannot compute ladder)
  const etfMissing = evaluate0050Opportunity({
    tsmPrevCloseChangePct: -5.2,
    tsmTradeDate: '2026-12-06',
    etf0050RefClose: null,
    etf0050TradeDate: null
  });
  assert(etfMissing.data_complete === false, 'Must mark data_complete=false');
  assert(etfMissing.triggered === false, 'Must NOT trigger when 0050 ref close is missing');
  assert(etfMissing.trigger_status === 'INCOMPLETE', `Expected INCOMPLETE, got ${etfMissing.trigger_status}`);
  assert(etfMissing.status_message.includes('無法計算階梯價格'), 'Must state 無法計算階梯價格');
  assert(etfMissing.ladder_prices.length === 0, 'Must NOT fabricate ladder prices');

  // 7E: Policy guard rejects mislabeling missing data as NOT_TRIGGERED
  const badMislabeled = createReport20261207();
  badMislabeled.report_sections.section_2_opportunity_watch.opportunity = {
    data_complete: false,
    trigger_status: 'NOT_TRIGGERED',
    triggered: false,
    tsm_prev_close_change_pct: null,
    tsm_trade_date: null,
    etf_0050_ref_close: null,
    etf_0050_trade_date: null,
    status_message: '未觸發，不啟動機會型佈局評估。',
    ladder_prices: []
  };
  const checkMis = validateBriefingPolicy(badMislabeled);
  assert(
    !checkMis.passed && checkMis.violations.some((v) => v.code === 'POLICY_OPP_MISSING_DATA_LABELED_NOT_TRIGGERED'),
    'Policy guard must reject labeling missing data as NOT_TRIGGERED'
  );
});

// PG-8: Zero false-positive over-blocking on objective market risks, historical events & counter-evidence
test('PG-8. 政策防護不誤殺正常市場風險描述、歷史事件與反向證據分析', () => {
  const rep = createReport20261207();
  rep.report_sections.section_3_market_analysis.factors[0].known_facts +=
    ' 外資近期連續拋售權值股，導致指數回檔。';
  rep.report_sections.section_4_risks_and_counter_evidence.counter_evidence.push(
    '歷史上 2020 年疫情修正期間，市場曾出現大規模恐慌性賣壓與機構減倉潮，但隨後迅速反彈。'
  );
  rep.report_sections.section_4_risks_and_counter_evidence.market_risks.push(
    '若短線融資追繳引發市場停損賣壓，可能加劇指數單日波動幅度。'
  );
  const res = validateBriefingPolicy(rep);
  assert(res.passed, `Objective risk/historical text must NOT be over-blocked: ${JSON.stringify(res.violations)}`);
});

// PG-9: Naming Policy — ZERO leaks of core ETF ticker code in ANY user-visible text
test('PG-9. 命名政策：所有使用者可見文字不得出現核心標的代號，違規時自動攔截', () => {
  [createReport20261207(), createReport20261204()].forEach((rep) => {
    const check = validateBriefingPolicy(rep);
    assert(check.passed, `Seeded ${rep.id} must have zero ticker leaks: ${JSON.stringify(check.violations)}`);
  });

  const leakRep = createReport20261207();
  leakRep.report_title = '每日研究簡報｜0050 市場觀察';
  const leakRes = validateBriefingPolicy(leakRep);
  assert(!leakRes.passed && leakRes.violations.some((v) => v.code === 'POLICY_NO_TICKER_LEAK'), 'Must block ticker leak in title');

  const leakSec3 = createReport20261207();
  leakSec3.report_sections.section_3_market_analysis.factors[0].impact_on_core_etf = '對 0050 具短期修正壓力。';
  const leakRes3 = validateBriefingPolicy(leakSec3);
  assert(!leakRes3.passed && leakRes3.violations.some((v) => v.code === 'POLICY_NO_TICKER_LEAK'), 'Must block ticker leak in section 3');
});

// PG-10: Zero repetitive data-gap boilerplate across Sections 01–04
test('PG-10. 內容精簡檢查：Section 01–04 不得反覆堆疊相同資料缺漏說明（統一於 Section 05 揭露）', () => {
  const rep = createReport20261207();
  const s3Factors = rep.report_sections.section_3_market_analysis.factors;
  assert(s3Factors.length === 1 && s3Factors[0].id === 'twii', 'Section 03 must only include factors with verified impact (no empty unavailable filler cards)');
  const s1to4Text = JSON.stringify({
    s1: rep.report_sections.section_1_action_guidance,
    s2: rep.report_sections.section_2_opportunity_watch,
    s3: rep.report_sections.section_3_market_analysis,
    s4: rep.report_sections.section_4_risks_and_counter_evidence
  });
  const unintegratedCount = (s1to4Text.match(/尚未串接/g) || []).length;
  assert(unintegratedCount <= 1, `Expected at most 1 mention of 尚未串接 in Sections 01–04, got ${unintegratedCount}`);
});

// PG-11: Phase 1.2 Copy Precision — exact UNDETERMINED wording & historical reports never use 今日
test('PG-11. 文案精準度：UNDETERMINED 採用精確語句，且歷史歸檔報告不得使用「今日」描述當時市況', () => {
  const r07 = createReport20261207();
  const r04 = createReport20261204();

  assert(
    r07.report_sections.section_2_opportunity_watch.opportunity.status_message ===
      '因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。',
    'UNDETERMINED must use exact Phase 1.2 wording'
  );
  assert(!r07.report_body.includes('未確認達 TSM 4.00% 門檻前'), 'Old imprecise wording must be removed');
  assert(!r04.report_body.includes('今日'), 'Archived historical report 2026-12-04 must NOT use 今日');
  assert(!JSON.stringify(r04.report_sections).includes('今日'), 'Archived historical report sections must NOT use 今日');
});

console.log(`\nBriefing Investment Policy Guard Test Summary: ${passed}/${passed + failed} PASSED, ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
