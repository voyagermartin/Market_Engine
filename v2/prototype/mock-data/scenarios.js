/**
 * MARKET ENGINE 2.0 — 巴菲特‧索羅斯的 Kopitiam 原型模擬資料（ILLUSTRATIVE MOCK DATA ONLY）
 * 嚴格遵循 v2/docs/architecture/DATA_CONTRACT.md (Draft 1.1)。
 *
 * 聲明：
 * - 所有數值、階段分類與門檻均為示範模擬資料，非正式市場報價與核准門檻。
 * - 嚴格落實 2.0 不可變更邊界：不含個人持倉、平均成本、資金池、扣款排程或自動下單。
 */

window.ME2_MOCK_SCENARIOS = {
  neutral: {
    id: "neutral",
    label: "中性常態",
    subtitle: "資料正常 • 風平浪靜的午後",
    badgeTone: "sage",
    market_overview: {
      record_id: "norm_TWII_20261127_v1",
      instrument_id: "TWII",
      instrument_name: "台灣加權指數（模擬資料）",
      as_of_time: "2026-11-27T14:30:00+08:00",
      close_value: 23150.45,
      daily_change_ratio: -0.0042,
      volume: null,
      data_version: "data-v1.0.0",
      calc_version: "quant-lib-v0.1.0",
      series_points: [
        { date: "10-20", close: 23420, ma_short: 23310, ma_long: 21780 },
        { date: "10-27", close: 23680, ma_short: 23450, ma_long: 21820 },
        { date: "11-03", close: 23910, ma_short: 23620, ma_long: 21860 },
        { date: "11-10", close: 23740, ma_short: 23750, ma_long: 21895 },
        { date: "11-17", close: 23390, ma_short: 23820, ma_long: 21925 },
        { date: "11-27", close: 23150.45, ma_short: 23810.2, ma_long: 21950.8 }
      ]
    },
    data_quality: {
      quality_check_id: "dq_TWII_20261127_001",
      instrument_id: "TWII",
      checked_at: "2026-11-27T08:30:55Z",
      status_code: "FRESH_VALID",
      status_zh: "資料新鮮有效",
      latest_valid_observation_time: "2026-11-27T13:30:00+08:00",
      staleness_seconds: 10855,
      failed_guards: [],
      degradation_action: "NONE"
    },
    indicators: {
      indicator_snapshot_id: "ind_TWII_20261127_q010",
      instrument_id: "TWII",
      as_of_time: "2026-11-27T14:30:00+08:00",
      calc_version: "quant-lib-v0.1.0",
      data_version: "data-v1.0.0",
      metrics: {
        ma_short_window_days: "TBD",
        ma_long_window_days: "TBD",
        ma_short: 23810.20,
        ma_long: 21950.80,
        dist_short: -0.0277,
        dist_long: 0.0546,
        historical_percentile: 0.3420
      },
      window_sample_count: 4320,
      is_authoritative: true
    },
    market_phase: {
      phase_event_id: "phase_TWII_20261127_001",
      phase_code: "CONCEPT_PHASE_T3_NEUTRAL",
      phase_label: "T3 中性順風（概念示例）",
      phase_index: 3,
      previous_phase_code: "CONCEPT_PHASE_T3_NEUTRAL",
      previous_phase_label: "T3 中性順風",
      risk_regime: "MODERATE",
      risk_regime_zh: "風險溫和",
      threshold_config_version: "threshold-TBD",
      source_indicator_id: "ind_TWII_20261127_q010",
      data_quality_status: "FRESH_VALID"
    },
    entry_strategy: {
      signal_id: "sig_entry_TWII_20261127_001",
      module_id: "03_ENTRY_STRATEGY",
      strategy_id: "STRAT_OBJECTIVE_ENTRY_CONCEPT",
      strategy_version: "strat-entry-TBD",
      as_of_time: "2026-11-27T14:30:00+08:00",
      condition_met: false,
      signal_state: "NOT_TRIGGERED",
      signal_state_zh: "尚未觸發",
      objective_intensity_score: 0.35,
      evaluated_rule_refs: [
        {
          rule_id: "RULE_DATA_QUALITY_GATE",
          title: "資料新鮮度與完整性檢查",
          passed: true,
          basis: "品質閘門回報 FRESH_VALID，確認為當日有效收盤資料。"
        },
        {
          rule_id: "RULE_VALUATION_BAND_TBD",
          title: "短期均線乖離進入低估區間（門檻 TBD）",
          passed: false,
          basis: "目前短期乖離為 -2.77%，歷史分位數 34.2%，尚未落入概念性深度低估帶。"
        },
        {
          rule_id: "RULE_LONG_TERM_TREND_CONTEXT",
          title: "長期均線結構參考（門檻 TBD）",
          passed: true,
          basis: "目前長期乖離為 +5.46%，長線架構仍處於常態溫和區。"
        }
      ],
      limitations_disclosure: "本區僅提供客觀市場進場條件評估，不管理個人資金池、固定扣款排程、投入金額或下單操作。"
    },
    profit_taking: {
      signal_id: "sig_exit_TWII_20261127_001",
      module_id: "05_PROFIT_TAKING",
      strategy_version: "strat-exit-TBD",
      condition_met: false,
      signal_state: "NOT_TRIGGERED",
      signal_state_zh: "尚未觸發",
      summary: "市場未處於過熱極端區間，暫無客觀停利或再平衡調節條件成立。"
    },
    opportunity: {
      opportunity_id: "opp_TWII_20261127_001",
      opportunity_type: "NONE",
      opportunity_type_zh: "無特殊事件",
      title: "今日無極端非對稱機會觸發",
      is_active: false,
      historical_precedent_count: 0,
      historical_context_summary: {
        observation_window: "TBD（模擬 18 年樣本）",
        note: "市場目前在常態區間內平穩整理，沒有出現恐慌超跌或流動性錯殺的歷史特徵。"
      },
      applicability_conditions: [
        "須先通過資料品質閘門（FRESH_VALID）",
        "短長期乖離須突破歷史極端分位門檻（正式門檻 TBD）"
      ],
      research_limitations: [
        "歷史市場結構與利率環境會隨時代變遷，過去的觀察表現不等同未來的獲利機率。"
      ],
      source_indicator_id: "ind_TWII_20261127_q010"
    },
    decision_report: {
      report_id: "rep_post_20261127_001",
      report_type: "POST_MARKET",
      report_type_zh: "盤後桌邊筆記",
      as_of_time: "2026-11-27T14:30:00+08:00",
      generated_at: "2026-11-27T08:32:00Z",
      valid_until: "2026-11-28T01:00:00Z",
      overall_data_quality: "FRESH_VALID",
      kopitiam_commentary: {
        environment: "今天咖啡館外頭風平浪靜。指數收在 23,150.45 點、微幅震盪 -0.42%，穩穩坐在概念性 T3 中性區間裡。短期乖離略微收斂到 -2.77%，長期乖離仍有 +5.46%，代表市場既沒有群眾狂熱的失控，也沒見到恐慌踩踏的裂痕；成交量未收錄，咱們就不看圖說故事了。",
        key_signals: "量化引擎與規則引擎全部綠燈放行（FRESH_VALID）：歷史分位數 34.2% 屬中性偏舒適帶；進場策略（NOT_TRIGGERED）、停利策略（NOT_TRIGGERED）與極端機會訊號（NONE）三者皆安靜待命，沒有任何需要急著動手的客觀觸發條件。",
        buffett_mumble: "「市場多數的日子其實都很無聊，而無聊正是長期投資人最好的朋友。」今天沒打折到讓人眼睛發亮，也沒貴到讓人坐立難安——這種時候，與其盯著跳動的報價找事情做，不如把咖啡喝完，專心把本業做好、陪家人吃頓好飯。好球還沒飛進好球帶，棒子扛在肩上最省力。",
        watch_next: "後續留意短期乖離（-2.77%）是繼續向長期均線靠攏，還是重新拉開距離；同時觀察歷史分位數是否進一步下探至概念性低估帶（門檻 TBD），一切交給正式收盤數據說話，不猜明天漲跌。"
      },
      ai_explanation: {
        ai_output_version: "ai-out-v1.1",
        is_auxiliary_only: true,
        model_id: "TBD",
        fact_claims: [
          {
            claim_id: "clm_001",
            claim_text: "收盤 23,150.45 點，短期均線乖離 -2.77%、歷史分位 34.2%",
            source_fact_id: "ind_TWII_20261127_q010",
            target_panel: "card-indicators",
            cited_field: "metrics.dist_short",
            cited_value: -0.0277
          },
          {
            claim_id: "clm_002",
            claim_text: "成交量為 null（上游未收錄），評論嚴格不推估量能",
            source_fact_id: "norm_TWII_20261127_v1",
            target_panel: "card-overview",
            cited_field: "volume",
            cited_value: null
          },
          {
            claim_id: "clm_003",
            claim_text: "進場策略維持尚未觸發（NOT_TRIGGERED，condition_met = false）",
            source_fact_id: "sig_entry_TWII_20261127_001",
            target_panel: "card-entry",
            cited_field: "signal_state",
            cited_value: "NOT_TRIGGERED"
          }
        ],
        detected_anomalies: [],
        validation_gate_result: {
          schema_valid: true,
          all_claims_traceable: true,
          numeric_cross_check_passed: true,
          forbidden_prediction_terms_found: false,
          overwrote_official_facts: false
        }
      }
    }
  },

  panic_pullback: {
    id: "panic_pullback",
    label: "恐慌回檔",
    subtitle: "極端壓力 • 進場與機會條件成立",
    badgeTone: "amber",
    market_overview: {
      record_id: "norm_TWII_20261014_v1",
      instrument_id: "TWII",
      instrument_name: "台灣加權指數（模擬資料）",
      as_of_time: "2026-10-14T14:30:00+08:00",
      close_value: 20480.10,
      daily_change_ratio: -0.0318,
      volume: null,
      data_version: "data-v1.0.0",
      calc_version: "quant-lib-v0.1.0",
      series_points: [
        { date: "09-16", close: 22950, ma_short: 22810, ma_long: 21600 },
        { date: "09-23", close: 22410, ma_short: 22740, ma_long: 21610 },
        { date: "09-30", close: 21890, ma_short: 22610, ma_long: 21605 },
        { date: "10-07", close: 21120, ma_short: 22490, ma_long: 21580 },
        { date: "10-11", close: 20810, ma_short: 22410, ma_long: 21560 },
        { date: "10-14", close: 20480.10, ma_short: 22360.5, ma_long: 21540.0 }
      ]
    },
    data_quality: {
      quality_check_id: "dq_TWII_20261014_001",
      instrument_id: "TWII",
      checked_at: "2026-10-14T08:30:40Z",
      status_code: "FRESH_VALID",
      status_zh: "資料新鮮有效",
      latest_valid_observation_time: "2026-10-14T13:30:00+08:00",
      staleness_seconds: 10840,
      failed_guards: [],
      degradation_action: "NONE"
    },
    indicators: {
      indicator_snapshot_id: "ind_TWII_20261014_q010",
      instrument_id: "TWII",
      as_of_time: "2026-10-14T14:30:00+08:00",
      calc_version: "quant-lib-v0.1.0",
      data_version: "data-v1.0.0",
      metrics: {
        ma_short_window_days: "TBD",
        ma_long_window_days: "TBD",
        ma_short: 22360.50,
        ma_long: 21540.00,
        dist_short: -0.0841,
        dist_long: -0.0492,
        historical_percentile: 0.0850
      },
      window_sample_count: 4320,
      is_authoritative: true
    },
    market_phase: {
      phase_event_id: "phase_TWII_20261014_001",
      phase_code: "CONCEPT_PHASE_T1_EXTREME_FEAR",
      phase_label: "T1 極度恐慌（概念示例）",
      phase_index: 1,
      previous_phase_code: "CONCEPT_PHASE_T2_FEAR",
      previous_phase_label: "T2 恐慌",
      risk_regime: "EXTREME_STRESS",
      risk_regime_zh: "極端壓力",
      threshold_config_version: "threshold-TBD",
      source_indicator_id: "ind_TWII_20261014_q010",
      data_quality_status: "FRESH_VALID"
    },
    entry_strategy: {
      signal_id: "sig_entry_TWII_20261014_001",
      module_id: "03_ENTRY_STRATEGY",
      strategy_id: "STRAT_OBJECTIVE_ENTRY_CONCEPT",
      strategy_version: "strat-entry-TBD",
      as_of_time: "2026-10-14T14:30:00+08:00",
      condition_met: true,
      signal_state: "TRIGGERED",
      signal_state_zh: "條件成立",
      objective_intensity_score: 0.88,
      evaluated_rule_refs: [
        {
          rule_id: "RULE_DATA_QUALITY_GATE",
          title: "資料新鮮度與完整性檢查",
          passed: true,
          basis: "品質閘門為 FRESH_VALID，確認為正式收盤資料。"
        },
        {
          rule_id: "RULE_VALUATION_BAND_TBD",
          title: "短期均線乖離進入低估區間（門檻 TBD）",
          passed: true,
          basis: "短期乖離達 -8.41%，歷史分位數落至 8.5%，觸發概念性低估帶條件。"
        },
        {
          rule_id: "RULE_LONG_TERM_TREND_CONTEXT",
          title: "長期均線結構參考（門檻 TBD）",
          passed: true,
          basis: "長期乖離為 -4.92%，價格低於長期均線基準。"
        }
      ],
      limitations_disclosure: "本區僅提供客觀市場進場條件評估，不管理個人資金池、固定扣款排程、投入金額或下單操作。"
    },
    profit_taking: {
      signal_id: "sig_exit_TWII_20261014_001",
      module_id: "05_PROFIT_TAKING",
      strategy_version: "strat-exit-TBD",
      condition_met: false,
      signal_state: "NOT_TRIGGERED",
      signal_state_zh: "尚未觸發",
      summary: "目前處於深度回檔區間，客觀停利與過熱調節條件未成立。"
    },
    opportunity: {
      opportunity_id: "opp_TWII_20261014_001",
      opportunity_type: "EXTREME_DEVIATION",
      opportunity_type_zh: "極端負乖離",
      title: "極端負乖離歷史機會訊號（概念示例）",
      is_active: true,
      historical_precedent_count: 14,
      historical_context_summary: {
        observation_window: "TBD（模擬 18 年歷史樣本）",
        note: "過去類似分位（<10%）共觀察到 14 次獨立區間；歷史後續仍可能伴隨短期續跌與高波動，僅供客觀機率背景參考。"
      },
      applicability_conditions: [
        "資料品質須為 FRESH_VALID",
        "歷史分位數落入極端低位區間（正式門檻 TBD）",
        "請搭配自身風險紀律獨立評估，平台不管理個人部位與投入金額"
      ],
      research_limitations: [
        "歷史相似事件僅 14 次（小樣本限制），且總經與利率結構未必相同。",
        "歷史觀察不等同未來獲利保證，系統性衝擊下仍可能持續探底。"
      ],
      source_indicator_id: "ind_TWII_20261014_q010"
    },
    decision_report: {
      report_id: "rep_post_20261014_001",
      report_type: "POST_MARKET",
      report_type_zh: "盤後桌邊筆記",
      as_of_time: "2026-10-14T14:30:00+08:00",
      generated_at: "2026-10-14T08:32:10Z",
      valid_until: "2026-10-15T01:00:00Z",
      overall_data_quality: "FRESH_VALID",
      kopitiam_commentary: {
        environment: "外頭下起大雨，盤面情緒明顯緊繃。指數收在 20,480.10 點、單日回落 -3.18%，市場位階正式由 T2 恐慌滑入概念性 T1 極度恐慌，風險狀態標記為極端壓力（EXTREME_STRESS）。當群眾集體想往出口擠的時候，價格往往會偏離長期均線甚遠。",
        key_signals: "短期乖離擴大至 -8.41%、長期乖離 -4.92%，歷史分位數壓低至 8.5%。客觀進場條件（TRIGGERED，強度係數 0.88）與極端負乖離機會訊號（EXTREME_DEVIATION）同步亮燈，歷史相似樣本共 14 次——注意這是小樣本觀察，絕非明日見底保證。",
        buffett_mumble: "「天上下起黃金雨的時候，要拿水桶而不是頂針——但別忘了先確認水桶沒破洞，也別把明天要買菜的錢全押進去。」市場打折時，恐懼會放大每一則壞消息；這時候喝杯熱黑咖啡冷靜一下，依照自己事先寫好的紀律評估，比聽電視上誰喊崩盤可靠得多。",
        watch_next: "持續追蹤負乖離是否進一步擴張，以及市場是否停留在極端壓力區間超過數個交易日；同時留意資料新鮮度與風險狀態變化，切記把歷史限制（僅 14 次樣本）放在心上。"
      },
      ai_explanation: {
        ai_output_version: "ai-out-v1.1",
        is_auxiliary_only: true,
        model_id: "TBD",
        fact_claims: [
          {
            claim_id: "clm_101",
            claim_text: "位階由 T2 恐慌轉入概念性 T1 極度恐慌，風險狀態為 EXTREME_STRESS",
            source_fact_id: "phase_TWII_20261014_001",
            target_panel: "card-phase",
            cited_field: "risk_regime",
            cited_value: "EXTREME_STRESS"
          },
          {
            claim_id: "clm_102",
            claim_text: "短期乖離 -8.41%（歷史分位 8.5%），進場策略條件成立（TRIGGERED）",
            source_fact_id: "sig_entry_TWII_20261014_001",
            target_panel: "card-entry",
            cited_field: "signal_state",
            cited_value: "TRIGGERED"
          },
          {
            claim_id: "clm_103",
            claim_text: "極端負乖離機會訊號觸發，歷史相似樣本數為 14 次（含小樣本限制）",
            source_fact_id: "opp_TWII_20261014_001",
            target_panel: "card-opportunity",
            cited_field: "historical_precedent_count",
            cited_value: 14
          }
        ],
        detected_anomalies: [],
        validation_gate_result: {
          schema_valid: true,
          all_claims_traceable: true,
          numeric_cross_check_passed: true,
          forbidden_prediction_terms_found: false,
          overwrote_official_facts: false
        }
      }
    }
  },

  overheated: {
    id: "overheated",
    label: "過熱警戒",
    subtitle: "高檔偏離 • 停利再平衡條件成立",
    badgeTone: "amber",
    market_overview: {
      record_id: "norm_TWII_20260718_v1",
      instrument_id: "TWII",
      instrument_name: "台灣加權指數（模擬資料）",
      as_of_time: "2026-07-18T14:30:00+08:00",
      close_value: 25890.60,
      daily_change_ratio: 0.0165,
      volume: null,
      data_version: "data-v1.0.0",
      calc_version: "quant-lib-v0.1.0",
      series_points: [
        { date: "06-20", close: 23500, ma_short: 22900, ma_long: 21100 },
        { date: "06-27", close: 24120, ma_short: 23120, ma_long: 21210 },
        { date: "07-04", close: 24680, ma_short: 23380, ma_long: 21310 },
        { date: "07-11", close: 25240, ma_short: 23590, ma_long: 21420 },
        { date: "07-15", close: 25470, ma_short: 23710, ma_long: 21480 },
        { date: "07-18", close: 25890.60, ma_short: 23820.0, ma_long: 21540.0 }
      ]
    },
    data_quality: {
      quality_check_id: "dq_TWII_20260718_001",
      instrument_id: "TWII",
      checked_at: "2026-07-18T08:30:20Z",
      status_code: "FRESH_VALID",
      status_zh: "資料新鮮有效",
      latest_valid_observation_time: "2026-07-18T13:30:00+08:00",
      staleness_seconds: 10820,
      failed_guards: [],
      degradation_action: "NONE"
    },
    indicators: {
      indicator_snapshot_id: "ind_TWII_20260718_q010",
      instrument_id: "TWII",
      as_of_time: "2026-07-18T14:30:00+08:00",
      calc_version: "quant-lib-v0.1.0",
      data_version: "data-v1.0.0",
      metrics: {
        ma_short_window_days: "TBD",
        ma_long_window_days: "TBD",
        ma_short: 23820.00,
        ma_long: 21540.00,
        dist_short: 0.0869,
        dist_long: 0.2020,
        historical_percentile: 0.9380
      },
      window_sample_count: 4320,
      is_authoritative: true
    },
    market_phase: {
      phase_event_id: "phase_TWII_20260718_001",
      phase_code: "CONCEPT_PHASE_T5_EUPHORIA",
      phase_label: "T5 狂熱過熱（概念示例）",
      phase_index: 5,
      previous_phase_code: "CONCEPT_PHASE_T4_OVERHEATED",
      previous_phase_label: "T4 過熱",
      risk_regime: "ELEVATED",
      risk_regime_zh: "風險偏高",
      threshold_config_version: "threshold-TBD",
      source_indicator_id: "ind_TWII_20260718_q010",
      data_quality_status: "FRESH_VALID"
    },
    entry_strategy: {
      signal_id: "sig_entry_TWII_20260718_001",
      module_id: "03_ENTRY_STRATEGY",
      strategy_id: "STRAT_OBJECTIVE_ENTRY_CONCEPT",
      strategy_version: "strat-entry-TBD",
      as_of_time: "2026-07-18T14:30:00+08:00",
      condition_met: false,
      signal_state: "NOT_TRIGGERED",
      signal_state_zh: "尚未觸發",
      objective_intensity_score: 0.10,
      evaluated_rule_refs: [
        {
          rule_id: "RULE_DATA_QUALITY_GATE",
          title: "資料新鮮度與完整性檢查",
          passed: true,
          basis: "品質閘門為 FRESH_VALID。"
        },
        {
          rule_id: "RULE_VALUATION_BAND_TBD",
          title: "短期均線乖離進入低估區間（門檻 TBD）",
          passed: false,
          basis: "短期乖離達 +8.69%，歷史分位數 93.8%，處於高檔過熱區，不符合低估進場標準。"
        }
      ],
      limitations_disclosure: "本區僅提供客觀市場進場條件評估，不管理個人資金池、固定扣款排程、投入金額或下單操作。"
    },
    profit_taking: {
      signal_id: "sig_exit_TWII_20260718_001",
      module_id: "05_PROFIT_TAKING",
      strategy_version: "strat-exit-TBD",
      condition_met: true,
      signal_state: "TRIGGERED",
      signal_state_zh: "條件成立",
      summary: "短長期正乖離進入概念性高分位警戒區（長期乖離 +20.20%），客觀停利與再平衡評估條件已成立。"
    },
    opportunity: {
      opportunity_id: "opp_TWII_20260718_001",
      opportunity_type: "NONE",
      opportunity_type_zh: "無低估機會",
      title: "無低估進場機會（處於過熱風險觀察區）",
      is_active: false,
      historical_precedent_count: 0,
      historical_context_summary: {
        observation_window: "TBD（模擬 18 年樣本）",
        note: "高正乖離區間不觸發低估進場機會，由 05 停利策略模組提供客觀再平衡條件評估。"
      },
      applicability_conditions: ["僅於市場出現非對稱下行超跌時觸發機會訊號"],
      research_limitations: [
        "過熱行情有時會比理性預期延續得更久，客觀調節條件不代表預測明日見頂。"
      ],
      source_indicator_id: "ind_TWII_20260718_q010"
    },
    decision_report: {
      report_id: "rep_post_20260718_001",
      report_type: "POST_MARKET",
      report_type_zh: "盤後桌邊筆記",
      as_of_time: "2026-07-18T14:30:00+08:00",
      generated_at: "2026-07-18T08:32:00Z",
      valid_until: "2026-07-19T01:00:00Z",
      overall_data_quality: "FRESH_VALID",
      kopitiam_commentary: {
        environment: "今天咖啡館裡特別熱鬧，隔壁桌連平時不看盤的人都在聊行情。指數收在 25,890.60 點、上漲 +1.65%，市場位階已從 T4 過熱推升至概念性 T5 狂熱過熱。正反身性循環往往在這個階段跑得最快，但風險也正悄悄在表象底下累積。",
        key_signals: "短期乖離來到 +8.69%、長期乖離達 +20.20%，歷史分位數高達 93.8%。進場策略保持靜默（NOT_TRIGGERED），而 05 停利與再平衡模組已亮起條件成立（TRIGGERED），提醒檢視既定的高檔調節紀律。",
        buffett_mumble: "「派對音樂開到最大聲的時候，牆上的時鐘通常沒有指針。」狂熱行情可以持續很久，咱們不猜它明天會不會反轉，但至少別在這個時候衝進舞池追高。保持從容、守住紀律，比多賺最後那一口泡沫安穩得多。",
        watch_next: "留意高檔正乖離（+8.69% / +20.20%）是否出現動能鈍化或反轉訊號；系統不追蹤任何個人持倉與成本，請依自身既定策略客觀評估是否需要再平衡。"
      },
      ai_explanation: {
        ai_output_version: "ai-out-v1.1",
        is_auxiliary_only: true,
        model_id: "TBD",
        fact_claims: [
          {
            claim_id: "clm_201",
            claim_text: "短期乖離 +8.69%、長期乖離 +20.20%，歷史分位數達 93.8%",
            source_fact_id: "ind_TWII_20260718_q010",
            target_panel: "card-indicators",
            cited_field: "metrics.historical_percentile",
            cited_value: 0.9380
          },
          {
            claim_id: "clm_202",
            claim_text: "市場位階轉入概念性 T5 狂熱過熱，05 停利再平衡條件成立",
            source_fact_id: "phase_TWII_20260718_001",
            target_panel: "card-phase",
            cited_field: "phase_code",
            cited_value: "CONCEPT_PHASE_T5_EUPHORIA"
          }
        ],
        detected_anomalies: [],
        validation_gate_result: {
          schema_valid: true,
          all_claims_traceable: true,
          numeric_cross_check_passed: true,
          forbidden_prediction_terms_found: false,
          overwrote_official_facts: false
        }
      }
    }
  },

  stale_degraded: {
    id: "stale_degraded",
    label: "資料過期降級",
    subtitle: "異常防護 • 訊號暫停與警示",
    badgeTone: "rose",
    market_overview: {
      record_id: "norm_TWII_20261127_v1",
      instrument_id: "TWII",
      instrument_name: "台灣加權指數（模擬 • 最後有效資料）",
      as_of_time: "2026-11-28T14:30:00+08:00",
      close_value: 23150.45,
      daily_change_ratio: null,
      volume: null,
      data_version: "data-v1.0.0",
      calc_version: "quant-lib-v0.1.0",
      series_points: [
        { date: "10-20", close: 23420, ma_short: 23310, ma_long: 21780 },
        { date: "10-27", close: 23680, ma_short: 23450, ma_long: 21820 },
        { date: "11-03", close: 23910, ma_short: 23620, ma_long: 21860 },
        { date: "11-10", close: 23740, ma_short: 23750, ma_long: 21895 },
        { date: "11-17", close: 23390, ma_short: 23820, ma_long: 21925 },
        { date: "11-27*", close: 23150.45, ma_short: 23810.2, ma_long: 21950.8 }
      ]
    },
    data_quality: {
      quality_check_id: "dq_TWII_20261128_fail",
      instrument_id: "TWII",
      checked_at: "2026-11-28T08:35:00Z",
      status_code: "STALE_DATA",
      status_zh: "資料過期降級",
      latest_valid_observation_time: "2026-11-27T13:30:00+08:00",
      staleness_seconds: 97500,
      failed_guards: ["CLOSING_FRESHNESS_GUARD", "UPSTREAM_SOURCE_TIMEOUT"],
      degradation_action: "SUSPEND_STRATEGY_SIGNALS"
    },
    indicators: {
      indicator_snapshot_id: "ind_TWII_20261127_q010",
      instrument_id: "TWII",
      as_of_time: "2026-11-27T14:30:00+08:00",
      calc_version: "quant-lib-v0.1.0",
      data_version: "data-v1.0.0",
      metrics: {
        ma_short_window_days: "TBD",
        ma_long_window_days: "TBD",
        ma_short: 23810.20,
        ma_long: 21950.80,
        dist_short: -0.0277,
        dist_long: 0.0546,
        historical_percentile: 0.3420
      },
      window_sample_count: 4320,
      is_authoritative: true
    },
    market_phase: {
      phase_event_id: "phase_TWII_20261128_degraded",
      phase_code: "INDETERMINATE",
      phase_label: "無法判定（資料過期降級）",
      phase_index: 0,
      previous_phase_code: "CONCEPT_PHASE_T3_NEUTRAL",
      previous_phase_label: "T3 中性順風 (2026-11-27)",
      risk_regime: "INDETERMINATE",
      risk_regime_zh: "待資料恢復",
      threshold_config_version: "threshold-TBD",
      source_indicator_id: "ind_TWII_20261127_q010",
      data_quality_status: "STALE_DATA"
    },
    entry_strategy: {
      signal_id: "sig_entry_TWII_20261128_degraded",
      module_id: "03_ENTRY_STRATEGY",
      strategy_id: "STRAT_OBJECTIVE_ENTRY_CONCEPT",
      strategy_version: "strat-entry-TBD",
      as_of_time: "2026-11-28T14:30:00+08:00",
      condition_met: null,
      signal_state: "SUSPENDED_STALE_DATA",
      signal_state_zh: "已暫停（資料過期）",
      objective_intensity_score: null,
      evaluated_rule_refs: [
        {
          rule_id: "RULE_DATA_QUALITY_GATE",
          title: "資料新鮮度與完整性檢查",
          passed: false,
          basis: "品質閘門阻斷！上游資料源逾時，資料延遲 97,500 秒，最後有效觀測停留在 2026-11-27T13:30:00+08:00。"
        },
        {
          rule_id: "QUALITY_GATE_BLOCKED",
          title: "策略判定暫停保護",
          passed: false,
          basis: "依降級規則（SUSPEND_STRATEGY_SIGNALS），絕不拿昨日舊資料冒充本日訊號。"
        }
      ],
      limitations_disclosure: "本日收盤資料尚未更新（STALE_DATA），暫停所有客觀策略判定，僅保留最後有效資料供對照。"
    },
    profit_taking: {
      signal_id: "sig_exit_TWII_20261128_degraded",
      module_id: "05_PROFIT_TAKING",
      strategy_version: "strat-exit-TBD",
      condition_met: null,
      signal_state: "SUSPENDED_STALE_DATA",
      signal_state_zh: "已暫停（資料過期）",
      summary: "因資料品質狀態為 STALE_DATA，停利與再平衡判定同步暫停。"
    },
    opportunity: {
      opportunity_id: "opp_TWII_20261128_degraded",
      opportunity_type: "NONE",
      opportunity_type_zh: "暫停偵測",
      title: "資料過期降級 — 暫停機會偵測",
      is_active: false,
      historical_precedent_count: 0,
      historical_context_summary: {
        observation_window: "不適用（品質閘門阻斷）",
        note: "未取得最新交易日收盤資料前，系統不會產生新的機會訊號。"
      },
      applicability_conditions: ["須待上游資料恢復並通過 FRESH_VALID 檢驗後重新運算"],
      research_limitations: ["系統拒絕在資料缺漏時推估或回退舊日資料作為當日依據。"],
      source_indicator_id: "ind_TWII_20261127_q010"
    },
    decision_report: {
      report_id: "rep_post_20261128_degraded",
      report_type: "POST_MARKET",
      report_type_zh: "降級警示筆記",
      as_of_time: "2026-11-28T14:30:00+08:00",
      generated_at: "2026-11-28T08:35:10Z",
      valid_until: "2026-11-28T12:00:00Z",
      overall_data_quality: "STALE_DATA",
      kopitiam_commentary: {
        environment: "今天的報紙晚點了——上游收盤資料源發生逾時（UPSTREAM_SOURCE_TIMEOUT），系統目前手上最新的有效數據仍停留在 2026-11-27 13:30，距檢驗時點已過 97,500 秒。品質閘門已將這筆異常擋在正式資料庫門外，沒有污染任何歷史紀錄。",
        key_signals: "全站啟動自動降級防護（STALE_DATA）：市場位階標記為無法判定（INDETERMINATE），進場、停利與機會訊號全數進入暫停狀態（SUSPENDED_STALE_DATA，condition_met = null），絕不拿昨天的數字硬湊今天的建議。",
        buffett_mumble: "「不知道的時候，最誠實的答案就是說『我不知道』。」寧可等資料完整到位再判斷，也不要拿過期報紙做決定。趁著系統等報價的空檔，再續半杯咖啡，休息一下無妨。",
        watch_next: "等待上游資料源恢復並重新通過 CLOSING_FRESHNESS_GUARD 驗證；待狀態回到 FRESH_VALID 後，系統將重新產出當日完整的量化快照與桌邊評論。"
      },
      ai_explanation: {
        ai_output_version: "ai-out-v1.1",
        is_auxiliary_only: true,
        model_id: "TBD",
        fact_claims: [
          {
            claim_id: "clm_301",
            claim_text: "資料品質閘門回報 STALE_DATA，距最後有效觀測已逾 97,500 秒",
            source_fact_id: "dq_TWII_20261128_fail",
            target_panel: "card-overview",
            cited_field: "staleness_seconds",
            cited_value: 97500
          },
          {
            claim_id: "clm_302",
            claim_text: "策略訊號強制設為 SUSPENDED_STALE_DATA（condition_met = null）",
            source_fact_id: "sig_entry_TWII_20261128_degraded",
            target_panel: "card-entry",
            cited_field: "signal_state",
            cited_value: "SUSPENDED_STALE_DATA"
          }
        ],
        detected_anomalies: [
          {
            anomaly_id: "anom_20261128_001",
            source_fact_id: "dq_TWII_20261128_fail",
            severity: "CRITICAL",
            description: "上游資料源逾時（CLOSING_FRESHNESS_GUARD 失敗），當日資料未寫入正式資料庫，已隔離並暫停策略訊號。",
            action_taken: "FLAGGED_ONLY_NO_OVERWRITE"
          }
        ],
        validation_gate_result: {
          schema_valid: true,
          all_claims_traceable: true,
          numeric_cross_check_passed: true,
          forbidden_prediction_terms_found: false,
          overwrote_official_facts: false
        }
      }
    }
  }
};
