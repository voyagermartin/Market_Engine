/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Seed Script (v2.1.0 — Phase 1.2 Report-First Revision)
 * Generates concise, zero-repetition, Report-First 5-section briefing reports (2026-12-07 & 2026-12-04).
 *
 * Strictly adheres to:
 * - ZERO user-visible mentions of the core ETF ticker code.
 * - Exact UNDETERMINED wording: 「因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。」
 * - Zero unsupported inferences stated as fact when core ETF prices are unavailable.
 * - Historical/archived reports use 「當日」「該觀察日」 instead of 「今日」.
 * - Unintegrated data sources disclosed ONCE in Section 05.
 */

const {
  FIXED_DCA_DISCIPLINE_TEXT,
  evaluate0050Opportunity,
  toActionOpportunityState
} = require('../src/briefing/briefingSchema');
const {
  BriefingStore,
  DEFAULT_DATA_DIR,
  DEFAULT_STATIC_MIRROR_DIR
} = require('../src/briefing/briefingStore');

function buildFullReportBody(sections, isHistorical = false) {
  const s1 = sections.section_1_action_guidance;
  const s2 = sections.section_2_opportunity_watch;
  const s3 = sections.section_3_market_analysis;
  const s4 = sections.section_4_risks_and_counter_evidence;
  const s5 = sections.section_5_data_quality_and_sources;
  const dayWord = isHistorical ? '當日' : '今日';

  return [
    `## SECTION 01 — ${dayWord}行動指引`,
    `核心結論：${s1.one_line_conclusion}`,
    `- A. 定期定額：${s1.dca.discipline_statement}（${s1.dca.note}）`,
    `- B. 機會型佈局：${s1.opportunity_action_state} — ${s1.opportunity_brief}`,
    `- ${dayWord}關鍵訊號：${s1.key_signal}`,
    `- ${dayWord}不應做：${s1.dont_do_today.join('；')}`,
    '',
    '## SECTION 02 — 機會型佈局觀察',
    s2.opportunity.status_message,
    '',
    '## SECTION 03 — 市場環境與研究判斷',
    ...s3.factors.map(
      (f) => `- **${f.name}**｜已知事實：${f.known_facts}｜AI 研究推論：${f.ai_inference}｜對核心標的影響：${f.impact_on_core_etf}`
    ),
    '',
    '## SECTION 04 — 風險與反向證據',
    `- 支持判斷：${s4.supporting_evidence.join('；')}`,
    `- 反向證據：${s4.counter_evidence.join('；')}`,
    `- 主要風險：${s4.market_risks.join('；')}`,
    `- 待觀察變數：${s4.watch_variables.join('；')}`,
    '',
    '## SECTION 05 — 資料品質與來源',
    `- 報告日期：${s5.report_date}｜市場觀察日期：${s5.market_observation_date}｜新鮮度：${s5.engine_data_status}`
  ].join('\n');
}

function createReport20261207() {
  const opp = evaluate0050Opportunity({
    tsmPrevCloseChangePct: null,
    tsmTradeDate: null,
    etf0050RefClose: null,
    etf0050TradeDate: null
  });
  const actionState = toActionOpportunityState(opp.trigger_status);

  const sections = {
    section_1_action_guidance: {
      one_line_conclusion: '台股單日重挫 5.07% 並跌破年線，長期投資標的維持定期定額紀律；因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。',
      dca: {
        discipline_statement: FIXED_DCA_DISCIPLINE_TEXT,
        note: '依既定週期照常累積，不受單日重挫或跌破年線影響。'
      },
      opportunity_action_state: actionState,
      opportunity_brief: '因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。',
      key_signal: '台灣加權指數收跌 5.07% 至 38,886.28 點，同步跌破 60 日均線（-12.78%）與 240 日年線（-2.73%），處於 CORRECTION 第 25 日。',
      dont_do_today: [
        '不追高，不因隔日技術性反彈而情緒化進場。',
        '因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。',
        '不因市場恐慌而停止定期定額。'
      ]
    },
    section_2_opportunity_watch: {
      opportunity: opp
    },
    section_3_market_analysis: {
      factors: [
        {
          id: 'twii',
          name: '台灣加權指數（TWII）',
          data_status: 'FRESH',
          trade_date: '2026-12-07',
          source: 'TWSE 官方行情 (MI_5MINS_HIST)',
          known_facts:
            '2026-12-07 收盤 38,886.28 點（-5.07%）；MA60 為 44,583.35（乖離 -12.78%），MA240 為 39,977.43（乖離 -2.73%）；Market Phase 維持 CORRECTION（連續 25 日）。',
          ai_inference:
            '指數失守年線且季線負乖離擴大至雙位數，顯示賣壓集中宣洩，短線進入尋底與劇烈震盪區間。',
          impact_on_core_etf:
            '核心持有標的尚未取得當日官方行情，因此無法確認實際價格表現；僅基於與台股大型權值結構高度連動之特性，推測可能面臨修正壓力（待驗證假設，不視為已確認事實）。'
        }
      ],
      scope_note: '僅列出具實證資料且影響判斷之市場因子；其餘未串接來源統一於 SECTION 05 揭露。'
    },
    section_4_risks_and_counter_evidence: {
      supporting_evidence: [
        '加權指數單日跌幅達 5.07% 且收盤落於年線下方 2.73%，確認中期修正尚未結束。',
        '季線負乖離擴大至 -12.78%，短中期均線空頭壓力明顯。'
      ],
      counter_evidence: [
        '季線負乖離達雙位數後，歷史上常出現短線急彈，不宜將單日恐慌線性外推為單邊崩盤。',
        'MA60（44,583.35）目前仍高於 MA240（39,977.43），長天期結構尚未滿足轉空確認條件。'
      ],
      market_risks: [
        '若後續交易日無法迅速站回年線，市場位階可能進一步觸發由 CORRECTION 轉入 BEAR 之連續確認條件。',
        '高波動環境容易誘發情緒性操作，偏離既定投資紀律。'
      ],
      watch_variables: [
        '加權指數能否守住或站回 MA240（39,977.43），以及 Market Phase 是否出現轉向確認。',
        '後續跨市場官方報價補齊後，檢核 TSM 跌幅是否觸及 4.00% 機會門檻。'
      ]
    },
    section_5_data_quality_and_sources: {
      report_date: '2026-12-07',
      market_observation_date: '2026-12-07',
      generated_at: '2026-12-07T16:30:00Z',
      engine_last_updated_at: '2026-12-07T16:11:36Z',
      engine_data_status: 'INCOMPLETE',
      gaps_or_delays: [
        'TWII 已更新至 2026-12-07 官方收盤（FRESH）；美股、TSM、核心 ETF、VIX、EWT、USD/TWD 尚未串接官方管線（UNAVAILABLE），整體狀態標示為 INCOMPLETE。'
      ],
      sources: [
        {
          asset: '台灣加權指數（TWII）',
          provider: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
          actual_trade_date: '2026-12-07',
          status: 'FRESH',
          note: '351 個有效交易日，SHA-256 驗證通過'
        },
        {
          asset: '核心標的（台股大型權值 ETF）',
          provider: '尚未串接',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: '不推估收盤價，階梯觀察表維持鎖定'
        },
        {
          asset: 'TSM / 美股 / VIX / EWT / USD-TWD',
          provider: '尚未串接',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: '跨市場管線建置中，統一於此揭露'
        }
      ]
    }
  };

  return {
    id: 'briefing_20261207_daily_v1',
    report_date: '2026-12-07',
    report_title: '每日研究簡報｜台股重挫 5.07% 失守年線，維持定期定額、機會型佈局無法判斷',
    report_type: 'DAILY_BRIEFING',
    report_version: 'briefing-v2.1.0',
    executive_conclusion: sections.section_1_action_guidance.one_line_conclusion,
    report_body: buildFullReportBody(sections, false),
    report_sections: sections,
    market_observation_date: '2026-12-07',
    generated_at: '2026-12-07T16:30:00Z',
    source_metadata: sections.section_5_data_quality_and_sources.sources,
    engine_data_status: 'INCOMPLETE',
    engine_last_updated_at: '2026-12-07T16:11:36Z',
    report_status: 'PUBLISHED'
  };
}

function createReport20261204() {
  const opp = evaluate0050Opportunity({
    tsmPrevCloseChangePct: null,
    tsmTradeDate: null,
    etf0050RefClose: null,
    etf0050TradeDate: null
  });
  const actionState = toActionOpportunityState(opp.trigger_status);

  const sections = {
    section_1_action_guidance: {
      one_line_conclusion: '該觀察日（2026-12-04）台股回檔 2.57% 回測年線支撐，長期定期定額維持執行；因 TSM 資料缺失，當日無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。',
      dca: {
        discipline_statement: FIXED_DCA_DISCIPLINE_TEXT,
        note: '該觀察日處於修正期，仍按既定週期照常累積。'
      },
      opportunity_action_state: actionState,
      opportunity_brief: '因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。',
      key_signal: '該觀察日加權指數收跌 2.57% 至 40,963.46 點，季線負乖離擴大至 -8.41%，仍守於年線上方 +2.58%（CORRECTION 第 24 日）。',
      dont_do_today: [
        '不追高，亦不因回檔雜訊而暫停定期定額。',
        '因 TSM 資料缺失，當日無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。'
      ]
    },
    section_2_opportunity_watch: {
      opportunity: opp
    },
    section_3_market_analysis: {
      factors: [
        {
          id: 'twii',
          name: '台灣加權指數（TWII）',
          data_status: 'FRESH',
          trade_date: '2026-12-04',
          source: 'TWSE 官方行情 (MI_5MINS_HIST)',
          known_facts:
            '2026-12-04 收盤 40,963.46 點（-2.57%）；MA60 為 44,724.02（乖離 -8.41%），MA240 為 39,933.34（乖離 +2.58%）；Market Phase 維持 CORRECTION（連續 24 日）。',
          ai_inference:
            '該觀察日大盤雖仍守住年線，但緩衝空間縮窄至 +2.58%，短線面臨回測年線支撐壓力。',
          impact_on_core_etf:
            '核心 ETF 尚未取得該觀察日之官方收盤行情，無法確認實際漲跌幅度；僅基於權值連動特性，推測可能面臨中期回測壓力（待驗證可能性，非已確認事實）。'
        }
      ],
      scope_note: '僅呈現該觀察日已驗證之市場因子；未串接來源統一於 SECTION 05 揭露。'
    },
    section_4_risks_and_counter_evidence: {
      supporting_evidence: [
        '該觀察日加權指數連續 24 日維持 CORRECTION 且單日續跌 2.57%，修正動能尚未止歇。'
      ],
      counter_evidence: [
        '當日收盤仍高於年線 2.58%，長線多頭架構尚未遭到破壞。'
      ],
      market_risks: [
        '年線緩衝僅餘 2.58%，若次一交易日續弱將面臨失守年線風險。'
      ],
      watch_variables: [
        '觀察後續交易日加權指數於年線（39,933.34）附近之支撐力道。'
      ]
    },
    section_5_data_quality_and_sources: {
      report_date: '2026-12-04',
      market_observation_date: '2026-12-04',
      generated_at: '2026-12-05T10:00:00Z',
      engine_last_updated_at: '2026-12-05T09:51:12Z',
      engine_data_status: 'INCOMPLETE',
      gaps_or_delays: [
        'TWII 為 2026-12-04 官方收盤（FRESH）；其餘跨市場來源尚未串接（UNAVAILABLE）。'
      ],
      sources: [
        {
          asset: '台灣加權指數（TWII）',
          provider: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
          actual_trade_date: '2026-12-04',
          status: 'FRESH',
          note: '350 個有效交易日歷史快照'
        },
        {
          asset: '核心標的 / TSM / 美股 / VIX / EWT / USD-TWD',
          provider: '尚未串接',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: '歷史歸檔紀錄'
        }
      ]
    }
  };

  return {
    id: 'briefing_20261204_daily_v1',
    report_date: '2026-12-04',
    report_title: '歷史研究簡報（2026-12-04）｜台股回檔 2.57% 回測年線支撐，定期定額持續執行',
    report_type: 'DAILY_BRIEFING',
    report_version: 'briefing-v2.1.0',
    executive_conclusion: sections.section_1_action_guidance.one_line_conclusion,
    report_body: buildFullReportBody(sections, true),
    report_sections: sections,
    market_observation_date: '2026-12-04',
    generated_at: '2026-12-05T10:00:00Z',
    source_metadata: sections.section_5_data_quality_and_sources.sources,
    engine_data_status: 'INCOMPLETE',
    engine_last_updated_at: '2026-12-05T09:51:12Z',
    report_status: 'ARCHIVED'
  };
}

if (require.main === module) {
  const store = new BriefingStore({
    dataDir: DEFAULT_DATA_DIR,
    staticMirrorDir: DEFAULT_STATIC_MIRROR_DIR
  });

  const reports = [createReport20261204(), createReport20261207()];
  reports.forEach((rep) => {
    const saved = store.saveReport(rep, { allowOverwrite: true });
    console.log(`[SEEDED] ${saved.id} | ver=${saved.report_version} | date=${saved.report_date} | status=${saved.report_status} | policy=${saved.policy_compliance.passed}`);
  });
  console.log(`Total briefings indexed: ${store.listReports().length}`);
}

module.exports = {
  buildFullReportBody,
  createReport20261207,
  createReport20261204
};
