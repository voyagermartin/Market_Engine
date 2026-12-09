/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Phase 1 Seed Script
 * Generates real-data-grounded, policy-verified briefing reports (latest 2026-12-07 + historical 2026-12-04)
 * into v2/data/briefings/ and mirrors static JSON to v2/prototype/briefing-data/.
 *
 * Strictly adheres to:
 * - Zero fabricated prices for unintegrated sources (TSM / 0050 / VIX / EWT / USD-TWD honestly marked UNAVAILABLE).
 * - Exact TWSE verified TWII metrics from official snapshots.
 * - Full Investment Policy Guard validation before write.
 */

const {
  FIXED_DCA_DISCIPLINE_TEXT,
  evaluate0050Opportunity
} = require('../src/briefing/briefingSchema');
const {
  BriefingStore,
  DEFAULT_DATA_DIR,
  DEFAULT_STATIC_MIRROR_DIR
} = require('../src/briefing/briefingStore');

function buildFullReportBody(sections) {
  const s1 = sections.section_1_conclusion;
  const s2 = sections.section_2_dca_and_opportunity;
  const s3 = sections.section_3_market_analysis;
  const s4 = sections.section_4_risks_and_counter_evidence;
  const s5 = sections.section_5_not_recommended_today;
  const s6 = sections.section_6_sources_and_freshness;

  const lines = [
    '## Section 1 — 今日結論與市場行動觀察',
    s1.summary,
    `- 市場環境判斷：${s1.market_environment_judgment}`,
    `- 0050 市場狀態：${s1.etf_0050_status}`,
    `- 今日機會判斷：${s1.opportunity_judgment}`,
    `- 今日最重要觀察：${s1.key_takeaway}`,
    '',
    '## Section 2 — 0050 長期定期定額與機會型佈局',
    `### A. 定期定額（DCA）`,
    s2.dca.discipline_statement,
    s2.dca.execution_note,
    `### B. 機會型佈局（Opportunity Deployment）`,
    s2.opportunity.status_message,
    '',
    '## Section 3 — 市場環境分析',
    ...s3.factors.map(
      (f) => `- **${f.name}**（${f.data_status}）｜已知事實：${f.known_facts}｜AI 研究推論：${f.ai_inference}｜對 0050 影響：${f.impact_on_0050}`
    ),
    '',
    '## Section 4 — 風險與反向證據',
    `- 支持目前判斷：${s4.supporting_evidence.join('；')}`,
    `- 反向證據：${s4.counter_evidence.join('；')}`,
    `- 市場風險：${s4.market_risks.join('；')}`,
    `- 資料不足之處：${s4.data_gaps.join('；')}`,
    `- 持續觀察變數：${s4.watch_variables.join('；')}`,
    '',
    '## Section 5 — 今日不建議做的事',
    ...s5.items.map((item) => `- ${item}`),
    '',
    '## Section 6 — 資料來源與新鮮度',
    `- 報告產生時間：${s6.generated_at}`,
    `- 報告市場觀察日期：${s6.market_observation_date}`,
    `- Engine 最後更新時間：${s6.engine_last_updated_at}`,
    `- 資料新鮮度狀態：${s6.engine_data_status}`
  ];

  return lines.join('\n');
}

function createReport20261207() {
  const opp = evaluate0050Opportunity({
    tsmPrevCloseChangePct: null,
    tsmTradeDate: null,
    etf0050RefClose: null,
    etf0050TradeDate: null
  });

  const sections = {
    section_1_conclusion: {
      summary:
        '台灣加權指數於 2026-12-07 收跌 5.07% 至 38,886.28 點，同步跌破 60 日與 240 日均線，市場位階維持 CORRECTION（修正階段，連續第 25 個交易日）。因 TSM 與 0050 官方即時資料管線於 Phase 1 尚未串接，目前無法確認是否達 TSM 跌幅 >= 4.00% 之機會觸發門檻，故今日不啟動機會型佈局評估，維持長期定期定額紀律。',
      market_environment_judgment: '台股處於明確修正階段（CORRECTION），短中期趨勢顯著承壓，且已跌破年線支撐。',
      etf_0050_status: '權值結構高度連動台股大盤，推測同步處於修正壓力區，但 0050 官方最新收盤價尚未接入管線，暫以資料缺漏標示。',
      opportunity_judgment: '無法判斷（TSM 與 0050 官方行情尚未串接，暫停機會型佈局評估，不得視為一般未觸發）。',
      key_takeaway: '定期定額，是命運；機會型佈局，是機會。大盤單日重挫屬修正期常見波動，維持長期定期定額執行，待跨市場官方資料管線補齊並確認 TSM 跌幅門檻後再評估分批低接。'
    },
    section_2_dca_and_opportunity: {
      dca: {
        discipline_statement: FIXED_DCA_DISCIPLINE_TEXT,
        status: 'ACTIVE_UNCONDITIONAL',
        execution_note: '不論大盤處於多頭、修正或跌破年線，定期定額均按既定週期持續執行，不因短期跌幅或市場情緒暫停或延後。'
      },
      opportunity: opp
    },
    section_3_market_analysis: {
      factors: [
        {
          id: 'twii',
          name: '台灣加權指數（TWII）',
          data_status: 'FRESH',
          trade_date: '2026-12-07',
          source: 'TWSE 官方公開行情 (MI_5MINS_HIST)',
          known_facts:
            '2026-12-07 官方收盤 38,886.28 點，單日變動 -5.07%；MA60 為 44,583.35（Dist60 = -12.78%），MA240 為 39,977.43（Dist240 = -2.73%）；Market Phase Engine v0.1 判定為 CORRECTION（連續 25 日）。',
          ai_inference:
            '收盤價已低於年線 2.73% 且季線負乖離擴大至 -12.78%，顯示市場情緒明顯轉弱，短線進入情緒宣洩與技術面尋底區間。',
          impact_on_0050:
            '0050 追蹤台灣 50 指數，與加權指數高度正相關，預期承受同步修正壓力；長期投資人可持續透過定期定額在較低位階累積單位數，不建議因短期反彈追高。'
        },
        {
          id: 'us_equities',
          name: '美國股市（S&P 500 / Nasdaq）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: 'Phase 1 尚未串接官方管線',
          known_facts: '目前 Market Engine 2.0 尚未串接美股大盤官方資料管線，無可驗證之 2026-12-04 / 12-07 收盤數值。',
          ai_inference: '在缺乏可追溯美股收盤事實前，不進行美股方向推論，亦不自行引用未經驗證之二手報價。',
          impact_on_0050: '美股科技權值波動常領先影響台股外資動向，待後續 Vertical Slice 接入後再納入綜合判讀。'
        },
        {
          id: 'tsm',
          name: '台積電 ADR（TSM）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: 'Phase 1 尚未串接官方管線',
          known_facts: '目前尚未串接前一美股交易日 TSM 收盤漲跌幅資料，無法驗證是否達到 >= 4.00% 跌幅觸發門檻。',
          ai_inference: '因核心觸發因子缺漏，依投資政策嚴格標示資料不足，不得推測 TSM 漲跌幅或假裝觸發。',
          impact_on_0050: 'TSM 為 0050 機會型佈局之唯一啟動閘門；資料未齊備前，今日不啟動 0050 階梯觀察價評估。'
        },
        {
          id: 'vix',
          name: '波動率指數（VIX）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: '預定下階段 Vertical Slice（尚未串接）',
          known_facts: 'VIX 尚未納入 Market Engine 2.0 正式資料管線，無最新官方收盤值。',
          ai_inference: '無法從 VIX 量化評估全球避險情緒是否已達極端恐慌水位。',
          impact_on_0050: '缺乏恐慌溫度佐證時，對 0050 短線底部判斷應保持保留，以紀律化條件為準。'
        },
        {
          id: 'ewt',
          name: 'iShares MSCI Taiwan ETF（EWT）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: 'Phase 1 尚未串接官方管線',
          known_facts: 'EWT 尚未接入正式資料管線，無法取得外資隔夜台股曝險定價。',
          ai_inference: '暫不推論外資隔夜對台灣權值股之風險偏好變化。',
          impact_on_0050: 'EWT 與 0050 成分高度重疊，缺資料期間僅以 TWSE 正式收盤作為台灣市場基準證據。'
        },
        {
          id: 'usdtwd',
          name: '美元兌新台幣匯率（USD/TWD）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: 'Phase 1 尚未串接官方管線',
          known_facts: '匯率資料管線尚未串接，無最新官方收盤匯價。',
          ai_inference: '無法驗證本波修正是否伴隨顯著外資匯出與台幣貶值壓力。',
          impact_on_0050: '匯率資金流向屬中短期波動輔助因子，不改變 0050 長期定期定額紀律。'
        }
      ]
    },
    section_4_risks_and_counter_evidence: {
      supporting_evidence: [
        'TWII 單日下跌 5.07% 且收盤 38,886.28 低於 MA240（39,977.43），確認修正壓力持續深化。',
        'Dist60 擴大至 -12.78%，短中期均線空頭排列風險上升，符合保守觀察立場。'
      ],
      counter_evidence: [
        '季線負乖離已達 -12.78%，歷史上大幅負乖離常伴隨短線技術性反彈，過度悲觀可能錯估反彈力道。',
        'MA60（44,583.35）目前仍高於 MA240（39,977.43），長期均線結構尚未完全轉為 BEAR（仍需連續確認條件）。'
      ],
      market_risks: [
        '若後續交易日大盤持續位於年線下方且均線轉為死亡交叉，市場位階可能由 CORRECTION 轉入 BEAR。',
        '單日劇烈波動期間，市場情緒容易放大雜訊，導致投資人偏離既定紀律。'
      ],
      data_gaps: [
        'TSM 前一美股交易日收盤跌幅尚未串接，無法驗證 0050 機會型佈局 4.00% 觸發條件。',
        '0050 前一台股交易日官方收盤價、美股大盤、VIX、EWT、USD/TWD 均尚未串接（Phase 1 誠實揭露，不補造數值）。'
      ],
      watch_variables: [
        'TWII 後續能否站回 MA240（39,977.43）之上，或觸發 Market Phase 轉為 BEAR 之 K=3 連續確認條件。',
        '後續串接 TSM 與 0050 官方資料後，觀察 TSM 單日跌幅是否觸及 >= 4.00% 紀律門檻。'
      ]
    },
    section_5_not_recommended_today: {
      items: [
        '不追高：切勿因盤中或隔日技術性反彈而情緒化追價。',
        '未達 TSM >= 4.00% 觸發條件或關鍵資料未齊備時，不啟動機會型佈局評估。',
        '不因市場恐慌而停止定期定額（即便單日重挫 -5.07%，長期定期定額仍持續執行）。',
        '不因單日行情劇烈波動而臨時修改既定投資紀律，亦不採用未經驗證之非官方價格替代正式收盤價。'
      ]
    },
    section_6_sources_and_freshness: {
      generated_at: '2026-12-07T16:30:00Z',
      market_observation_date: '2026-12-07',
      engine_last_updated_at: '2026-12-07T16:11:36Z',
      engine_data_status: 'INCOMPLETE',
      gaps_or_delays: [
        'TWII 已更新至 2026-12-07 官方收盤（FRESH），但 TSM / 0050 / 美股 / VIX / EWT / USD-TWD 尚未串接官方管線（UNAVAILABLE），整體跨市場證據狀態標示為 INCOMPLETE。'
      ],
      sources: [
        {
          asset: 'TWII（台灣加權指數）',
          provider: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
          actual_trade_date: '2026-12-07',
          status: 'FRESH',
          note: '351 個有效交易日，SHA-256 驗證通過'
        },
        {
          asset: '0050（元大台灣50）',
          provider: '尚未串接（待後續資料管線）',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: 'Phase 1 不補造收盤價；機會型階梯價位維持鎖定'
        },
        {
          asset: 'TSM（台積電 ADR）',
          provider: '尚未串接（待後續資料管線）',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: '無法驗證 >= 4.00% 觸發門檻'
        },
        {
          asset: 'US Equities / VIX / EWT / USD-TWD',
          provider: '尚未串接（待後續 Vertical Slice）',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: '誠實揭露缺漏，不推估數值'
        }
      ]
    }
  };

  return {
    id: 'briefing_20261207_daily_v1',
    report_date: '2026-12-07',
    report_title: 'AI 每日研究簡報｜台股重挫 5.07% 跌破年線，維持定期定額紀律、等待跨市場資料驗證機會',
    report_type: 'DAILY_BRIEFING',
    report_version: 'briefing-v1.0.0',
    executive_conclusion: sections.section_1_conclusion.summary,
    report_body: buildFullReportBody(sections),
    report_sections: sections,
    market_observation_date: '2026-12-07',
    generated_at: '2026-12-07T16:30:00Z',
    source_metadata: sections.section_6_sources_and_freshness.sources,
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

  const sections = {
    section_1_conclusion: {
      summary:
        '台灣加權指數於 2026-12-04 收跌 2.57% 至 40,963.46 點，季線負乖離擴大至 -8.41%，但仍守於年線（39,933.34）上方 +2.58%，市場位階維持 CORRECTION（連續第 24 個交易日）。因 TSM 與 0050 官方管線尚未串接，未啟動機會型佈局評估，維持長期定期定額持續執行。',
      market_environment_judgment: '台股處於修正階段（CORRECTION），短中期動能偏弱但年線仍具技術支撐。',
      etf_0050_status: '隨台股大盤同步回檔整理，0050 官方即時收盤價尚未串接，以資料不足誠實標示。',
      opportunity_judgment: '無法判斷（TSM 與 0050 官方行情尚未串接，暫停機會型佈局評估，不得視為一般未觸發）。',
      key_takeaway: '修正期保持耐心與紀律：定期定額照常執行，不因盤面震盪自行改變觸發門檻。'
    },
    section_2_dca_and_opportunity: {
      dca: {
        discipline_statement: FIXED_DCA_DISCIPLINE_TEXT,
        status: 'ACTIVE_UNCONDITIONAL',
        execution_note: '定期定額為長期累積紀律，不受單週回檔影響，持續按既定節奏執行。'
      },
      opportunity: opp
    },
    section_3_market_analysis: {
      factors: [
        {
          id: 'twii',
          name: '台灣加權指數（TWII）',
          data_status: 'FRESH',
          trade_date: '2026-12-04',
          source: 'TWSE 官方公開行情 (MI_5MINS_HIST)',
          known_facts:
            '2026-12-04 官方收盤 40,963.46 點，單日變動 -2.57%；MA60 為 44,724.02（Dist60 = -8.41%），MA240 為 39,933.34（Dist240 = +2.58%）；Market Phase 判定為 CORRECTION（連續 24 日）。',
          ai_inference:
            '大盤雖仍守住年線，但距離年線緩衝空間已縮小至 +2.58%，短期回測年線風險升高。',
          impact_on_0050:
            '0050 預期隨台股權值回測中期支撐，對長期定期定額而言屬於正常成本平滑區間。'
        },
        {
          id: 'us_equities',
          name: '美國股市（S&P 500 / Nasdaq）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: 'Phase 1 尚未串接官方管線',
          known_facts: '尚未串接美股大盤官方資料管線。',
          ai_inference: '資料缺漏下不作方向性猜測。',
          impact_on_0050: '待後續資料管線補齊後納入判讀。'
        },
        {
          id: 'tsm',
          name: '台積電 ADR（TSM）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: 'Phase 1 尚未串接官方管線',
          known_facts: '尚未串接 TSM 收盤資料。',
          ai_inference: '無法驗證是否觸發 >= 4.00% 條件。',
          impact_on_0050: '依紀律維持未觸發，不啟動機會型佈局評估。'
        },
        {
          id: 'vix',
          name: '波動率指數（VIX）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: '尚未串接',
          known_facts: '尚未串接 VIX 官方管線。',
          ai_inference: '暫無波動率量化佐證。',
          impact_on_0050: '維持紀律判讀，不猜測情緒極值。'
        },
        {
          id: 'ewt',
          name: 'iShares MSCI Taiwan ETF（EWT）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: '尚未串接',
          known_facts: '尚未串接 EWT 官方管線。',
          ai_inference: '暫無隔夜外資定價資料。',
          impact_on_0050: '以 TWSE 正式收盤作為主要觀察依據。'
        },
        {
          id: 'usdtwd',
          name: '美元兌新台幣匯率（USD/TWD）',
          data_status: 'UNAVAILABLE',
          trade_date: null,
          source: '尚未串接',
          known_facts: '尚未串接匯率管線。',
          ai_inference: '暫無匯率資金流佐證。',
          impact_on_0050: '不影響長期定期定額紀律。'
        }
      ]
    },
    section_4_risks_and_counter_evidence: {
      supporting_evidence: [
        'TWII 連續 24 個交易日維持 CORRECTION，且單日回檔 -2.57%，修正結構尚未結束。'
      ],
      counter_evidence: [
        '收盤仍高於年線（+2.58%），長期多頭結構尚未遭到完全破壞。'
      ],
      market_risks: [
        '年線支撐緩衝僅餘 2.58%，若次一交易日續弱將面臨跌破年線壓力。'
      ],
      data_gaps: [
        'TSM、0050、美股、VIX、EWT、USD/TWD 尚未接入官方即時資料管線。'
      ],
      watch_variables: [
        'TWII 年線（39,933.34）守穩與否。'
      ]
    },
    section_5_not_recommended_today: {
      items: [
        '不追高，亦不因回檔恐慌而停止定期定額。',
        '未確認 TSM 跌幅 >= 4.00% 前，不啟動 0050 機會型佈局評估。'
      ]
    },
    section_6_sources_and_freshness: {
      generated_at: '2026-12-05T10:00:00Z',
      market_observation_date: '2026-12-04',
      engine_last_updated_at: '2026-12-05T09:51:12Z',
      engine_data_status: 'INCOMPLETE',
      gaps_or_delays: [
        'TWII 為 2026-12-04 官方收盤（FRESH），其餘跨市場資料尚未串接（UNAVAILABLE）。'
      ],
      sources: [
        {
          asset: 'TWII（台灣加權指數）',
          provider: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
          actual_trade_date: '2026-12-04',
          status: 'FRESH',
          note: '350 個有效交易日歷史快照'
        },
        {
          asset: '0050 / TSM / US / VIX / EWT / USD-TWD',
          provider: '尚未串接',
          actual_trade_date: null,
          status: 'UNAVAILABLE',
          note: 'Phase 1 歷史歸檔紀錄'
        }
      ]
    }
  };

  return {
    id: 'briefing_20261204_daily_v1',
    report_date: '2026-12-04',
    report_title: 'AI 每日研究簡報｜台股修正回測年線支撐（-2.57%），定期定額持續執行',
    report_type: 'DAILY_BRIEFING',
    report_version: 'briefing-v1.0.0',
    executive_conclusion: sections.section_1_conclusion.summary,
    report_body: buildFullReportBody(sections),
    report_sections: sections,
    market_observation_date: '2026-12-04',
    generated_at: '2026-12-05T10:00:00Z',
    source_metadata: sections.section_6_sources_and_freshness.sources,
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
    console.log(`[SEEDED] ${saved.id} | date=${saved.report_date} | obs=${saved.market_observation_date} | status=${saved.engine_data_status} | policy=${saved.policy_compliance.passed}`);
  });
  console.log(`Total briefings indexed: ${store.listReports().length}`);
}

module.exports = {
  buildFullReportBody,
  createReport20261207,
  createReport20261204
};
