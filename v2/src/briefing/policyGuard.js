/**
 * MARKET ENGINE 2.0 — AI Daily Briefing Investment Policy Guard (v1.1.0)
 * Enforces non-negotiable investment discipline rules across all reports (both static & runtime),
 * while avoiding false positives on objective market risk descriptions, historical events,
 * and counter-evidence analysis.
 *
 * Policies enforced (§1 & Phase 1.1 §3):
 * 1. Buy-side / research only: NO sell, stop-loss, reduce, liquidate, exit, or terminate-holding advice.
 * 2. DCA NEVER stops: Section 2A must state fixed DCA discipline; zero suggestions to stop/pause/delay DCA.
 * 3. Opportunity Deployment 4-state discipline (TRIGGERED / NOT_TRIGGERED / UNDETERMINED / INCOMPLETE):
 *    - Triggers ONLY if TSM prev US close drop >= 4.00% AND 0050 ref close & trade dates are complete.
 *    - NOT_TRIGGERED requires complete data and explicit "未觸發，不啟動機會型佈局評估。"
 *    - UNDETERMINED / INCOMPLETE must NOT pretend to be TRIGGERED or NOT_TRIGGERED and must have empty ladder.
 *    - TRIGGERED requires all 5 ladder levels (4%, 5%, 6%, 7%, 9.5%) conforming to NT$0.05 tick size.
 * 4. NO capital allocation advice: NO dollar amounts to invest, monthly budgets, cash pool sizes,
 *    allocation percentages, position sizes, or cash deployment instructions.
 */

(function (root) {
  const schemaApi =
    (typeof require === 'function' ? require('./briefingSchema') : null) ||
    (root && root.ME2_BRIEFING_SCHEMA);

  const POLICY_VERSION = 'me2-policy-v2.0.0';

  // Naming policy: core ETF ticker code MUST NEVER appear in any user-visible text
  const FORBIDDEN_TICKER_PATTERN = /0050/g;

  // Actionable sell / stop-loss / reduce / exit recommendations & signals (strictly forbidden)
  // Carefully avoids blocking objective historical/market-flow descriptions (e.g. "外資拋售權值股", "2020年恐慌性賣壓")
  const FORBIDDEN_SELL_PATTERNS = [
    {
      code: 'POLICY_NO_SELL',
      label: '禁止賣出建議或賣出訊號',
      regex: /(?:(?:建議|可以|應該|應|考慮|立即|執行|啟動|採取|進行|適合|宜|請|必須|需)(?:分批|適度|全面|逐步|先行)?(?:賣出|出脫|拋售|獲利了結)|賣出訊號|出場訊號|賣出條件|出場策略)/g
    },
    {
      code: 'POLICY_NO_STOPLOSS',
      label: '禁止停損建議或停損價位',
      regex: /(?:(?:建議|應該|應|執行|設定|觸發|啟動|採取|嚴格執行)(?:嚴格)?(?:停損|止損)|停損價|止損價|停損出場|止損出場|停損點|停損機制)/g
    },
    {
      code: 'POLICY_NO_REDUCE',
      label: '禁止減碼或降低部位建議',
      regex: /(?:(?:建議|應該|應|考慮|立即|執行|適合|宜|請|必須)(?:適度|分批|逐步|先行)?(?:減碼|減倉|降低持股|降倉|降低部位|縮小部位))/g
    },
    {
      code: 'POLICY_NO_EXIT',
      label: '禁止清倉或退出市場建議',
      regex: /(?:(?:建議|應該|應|考慮|立即|執行|適合|宜|請|必須)?(?:清倉|全面出清|退出市場|撤出市場|結束持有|終止持有|空手觀望))/g
    }
  ];

  // Actionable stop/pause/delay DCA patterns (strictly forbidden)
  const FORBIDDEN_STOP_DCA_PATTERNS = [
    {
      code: 'POLICY_DCA_NEVER_STOPS',
      label: '禁止停止或暫停定期定額',
      regex: /(?:建議|可以|應該|應|考慮|暫時|先)?(?:停止|暫停|中止|延後|取消|減少)(?:定期定額|DCA|扣款)/g
    },
    {
      code: 'POLICY_DCA_NEVER_STOPS',
      label: '禁止停止定期定額（倒裝）',
      regex: /(?:定期定額|DCA)(?:應|建議|可以|暫時)?(?:停止|暫停|中止|延後|取消)/g
    }
  ];

  // Capital allocation / budget / position sizing patterns (strictly forbidden)
  const FORBIDDEN_ALLOCATION_PATTERNS = [
    {
      code: 'POLICY_NO_ALLOCATION',
      label: '禁止建議投入金額或預算',
      regex: /(?:建議投入|投入金額|每月投資預算|每月預算|加碼金額|單筆投入\s*(?:NT\$|\$)?\d|資金池金額|資金調度指令)/g
    },
    {
      code: 'POLICY_NO_ALLOCATION',
      label: '禁止配置比例或部位大小建議',
      regex: /(?:建議配置|配置比例|資產配置比例|持股比例|部位大小|現金使用比例|動用\s*\d+%\s*現金|投入\s*\d+%\s*(?:資金|現金))/g
    }
  ];

  // Narrow negative-discipline context whitelist (e.g., "不因市場恐慌而停止定期定額", "絕不停止")
  const SAFE_NEGATION_BEFORE = /(?:絕不|不得|不會|禁止|嚴禁|不提供|不建議|不因[^，。；\n]{0,16}而)$/;

  function collectStrings(obj, pathPrefix = '', acc = []) {
    if (typeof obj === 'string') {
      acc.push({ path: pathPrefix, text: obj });
    } else if (Array.isArray(obj)) {
      obj.forEach((item, idx) => collectStrings(item, `${pathPrefix}[${idx}]`, acc));
    } else if (obj && typeof obj === 'object') {
      Object.keys(obj).forEach((key) => {
        collectStrings(obj[key], pathPrefix ? `${pathPrefix}.${key}` : key, acc);
      });
    }
    return acc;
  }

  function scanTextForPatterns(text, fieldPath, patterns, violations) {
    patterns.forEach(({ code, label, regex }) => {
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(text)) !== null) {
        const before = text.slice(Math.max(0, match.index - 24), match.index);
        if (SAFE_NEGATION_BEFORE.test(before)) {
          continue;
        }
        violations.push({
          code,
          label,
          field: fieldPath,
          excerpt: text.slice(Math.max(0, match.index - 12), Math.min(text.length, match.index + match[0].length + 12))
        });
      }
    });
  }

  function isIsoDate(val) {
    return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
  }

  function validateBriefingPolicy(report) {
    const violations = [];

    if (!report || typeof report !== 'object') {
      return {
        passed: false,
        policy_version: POLICY_VERSION,
        violations: [{ code: 'POLICY_INVALID_REPORT', label: '無效報告物件', field: 'root', excerpt: '' }]
      };
    }

    // 1. Text-level policy scan across title, conclusion, body, and all user-visible sections & source metadata
    const textEntries = [
      { path: 'report_title', text: report.report_title || '' },
      { path: 'executive_conclusion', text: report.executive_conclusion || '' },
      { path: 'report_body', text: report.report_body || '' },
      ...collectStrings(report.report_sections || {}, 'report_sections'),
      ...collectStrings(report.source_metadata || [], 'source_metadata')
    ];

    textEntries.forEach(({ path, text }) => {
      // Naming policy check: core ETF ticker must never leak into user-visible text
      FORBIDDEN_TICKER_PATTERN.lastIndex = 0;
      const tickerMatch = FORBIDDEN_TICKER_PATTERN.exec(text);
      if (tickerMatch) {
        violations.push({
          code: 'POLICY_NO_TICKER_LEAK',
          label: '使用者可見文字禁止直接出現核心標的代號',
          field: path,
          excerpt: text.slice(Math.max(0, tickerMatch.index - 10), Math.min(text.length, tickerMatch.index + 14))
        });
      }

      scanTextForPatterns(text, path, FORBIDDEN_SELL_PATTERNS, violations);
      scanTextForPatterns(text, path, FORBIDDEN_STOP_DCA_PATTERNS, violations);
      scanTextForPatterns(text, path, FORBIDDEN_ALLOCATION_PATTERNS, violations);
    });

    // 2. Structural DCA discipline check (Section 1A)
    const sec1 = report.report_sections && report.report_sections.section_1_action_guidance;
    const sec2 = report.report_sections && report.report_sections.section_2_opportunity_watch;
    const expectedDcaText = schemaApi ? schemaApi.FIXED_DCA_DISCIPLINE_TEXT : '持續執行，絕不停止。';
    const expectedNotTriggeredText = schemaApi ? schemaApi.FIXED_NOT_TRIGGERED_TEXT : '未觸發，不啟動機會型佈局評估。';

    if (!sec1 || !sec1.dca || sec1.dca.discipline_statement !== expectedDcaText) {
      violations.push({
        code: 'POLICY_DCA_STATEMENT_MISSING',
        label: 'Section 01 缺少固定定期定額紀律聲明（持續執行，絕不停止。）',
        field: 'report_sections.section_1_action_guidance.dca.discipline_statement',
        excerpt: sec1?.dca?.discipline_statement || '(missing)'
      });
    }

    // 3. Structural Opportunity Deployment check (Section 02)
    const opp = sec2 && sec2.opportunity;
    if (!opp) {
      violations.push({
        code: 'POLICY_OPP_MISSING',
        label: 'Section 02 缺少機會型佈局觀察區塊',
        field: 'report_sections.section_2_opportunity_watch.opportunity',
        excerpt: '(missing)'
      });
    } else {
      const validStatuses = ['TRIGGERED', 'NOT_TRIGGERED', 'UNDETERMINED', 'INCOMPLETE'];
      if (!validStatuses.includes(opp.trigger_status)) {
        violations.push({
          code: 'POLICY_OPP_INVALID_STATUS',
          label: '機會型佈局狀態必須為 TRIGGERED / NOT_TRIGGERED / UNDETERMINED / INCOMPLETE',
          field: 'report_sections.section_2_dca_and_opportunity.opportunity.trigger_status',
          excerpt: String(opp.trigger_status)
        });
      }

      const tsmChg = opp.tsm_prev_close_change_pct;
      const hasValidTsm = typeof tsmChg === 'number' && Number.isFinite(tsmChg) && isIsoDate(opp.tsm_trade_date);
      const hasValid0050 = typeof opp.etf_0050_ref_close === 'number' && Number.isFinite(opp.etf_0050_ref_close) && opp.etf_0050_ref_close > 0 && isIsoDate(opp.etf_0050_trade_date);

      if (opp.triggered === true || opp.trigger_status === 'TRIGGERED') {
        if (!opp.data_complete || !hasValidTsm || !hasValid0050) {
          violations.push({
            code: 'POLICY_OPP_FAKE_TRIGGER_MISSING_DATA',
            label: '資料不足或交易日期無法確認時不得觸發機會型佈局',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.triggered',
            excerpt: `data_complete=${opp.data_complete}, tsm=${tsmChg}(${opp.tsm_trade_date}), 0050=${opp.etf_0050_ref_close}(${opp.etf_0050_trade_date})`
          });
        } else if (tsmChg > -4.0) {
          violations.push({
            code: 'POLICY_OPP_PREMATURE_TRIGGER',
            label: 'TSM 跌幅未達 4.00% 不得啟動機會型佈局',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.tsm_prev_close_change_pct',
            excerpt: `tsm_prev_close_change_pct=${tsmChg}`
          });
        }

        const ladder = Array.isArray(opp.ladder_prices) ? opp.ladder_prices : [];
        const expectedDrops = [4, 5, 6, 7, 9.5];
        if (ladder.length !== expectedDrops.length) {
          violations.push({
            code: 'POLICY_OPP_LADDER_INCOMPLETE',
            label: '0050 階梯觀察價必須包含 4%、5%、6%、7%、9.5% 五個價位',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.ladder_prices',
            excerpt: `length=${ladder.length}`
          });
        } else {
          ladder.forEach((step, idx) => {
            if (step.drop_pct !== expectedDrops[idx]) {
              violations.push({
                code: 'POLICY_OPP_LADDER_DROPS_MISMATCH',
                label: '0050 階梯跌幅順序不符規定',
                field: `opportunity.ladder_prices[${idx}].drop_pct`,
                excerpt: `got=${step.drop_pct}, expected=${expectedDrops[idx]}`
              });
            }
            const tickOk = schemaApi
              ? schemaApi.isValid0050Tick(step.observation_price)
              : Math.abs((step.observation_price / 0.05) - Math.round(step.observation_price / 0.05)) < 1e-7;
            if (!tickOk) {
              violations.push({
                code: 'POLICY_0050_TICK_VIOLATION',
                label: '0050 觀察價格不符合 NT$0.05 跳動單位',
                field: `opportunity.ladder_prices[${idx}].observation_price`,
                excerpt: `price=${step.observation_price}`
              });
            }
          });
        }
      } else if (opp.trigger_status === 'NOT_TRIGGERED') {
        // NOT_TRIGGERED requires complete, dated data (cannot conflate missing data with NOT_TRIGGERED)
        if (!opp.data_complete || !hasValidTsm || !hasValid0050) {
          violations.push({
            code: 'POLICY_OPP_MISSING_DATA_LABELED_NOT_TRIGGERED',
            label: '資料缺失或交易日期無法確認時，不得標示為 NOT_TRIGGERED（未觸發）',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.trigger_status',
            excerpt: `data_complete=${opp.data_complete}, tsm=${tsmChg}, 0050=${opp.etf_0050_ref_close}`
          });
        }
        if (typeof opp.status_message !== 'string' || !opp.status_message.includes(expectedNotTriggeredText)) {
          violations.push({
            code: 'POLICY_OPP_NOT_TRIGGERED_TEXT_MISSING',
            label: '資料完整且未觸發時必須明確寫出「未觸發，不啟動機會型佈局評估。」',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.status_message',
            excerpt: opp.status_message || '(missing)'
          });
        }
        if (Array.isArray(opp.ladder_prices) && opp.ladder_prices.length > 0) {
          violations.push({
            code: 'POLICY_OPP_LADDER_WHEN_NOT_TRIGGERED',
            label: '未觸發時不得產出啟動中的階梯佈局價位',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.ladder_prices',
            excerpt: `length=${opp.ladder_prices.length}`
          });
        }
      } else {
        // UNDETERMINED or INCOMPLETE: must NOT have active ladder prices
        if (Array.isArray(opp.ladder_prices) && opp.ladder_prices.length > 0) {
          violations.push({
            code: 'POLICY_OPP_LADDER_WHEN_INCOMPLETE',
            label: '資料無法判斷或缺失時不得產出階梯佈局價位',
            field: 'report_sections.section_2_dca_and_opportunity.opportunity.ladder_prices',
            excerpt: `length=${opp.ladder_prices.length}`
          });
        }
      }
    }

    return {
      passed: violations.length === 0,
      policy_version: POLICY_VERSION,
      violations
    };
  }

  const exported = {
    POLICY_VERSION,
    validateBriefingPolicy
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root && typeof root === 'object') {
    root.ME2_POLICY_GUARD = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
