/**
 * MARKET ENGINE 2.0 — Phase 1.3 Deterministic Daily Briefing Generator
 * Integrates:
 *   1. Latest official TWII Live Snapshot (v2/data/live/twii_live_snapshot.json)
 *   2. Previous completed US trading day TSM close & % change (Yahoo Finance v8 Chart)
 *   3. Latest official TW trading day Core ETF close (TWSE STOCK_DAY)
 *
 * Guarantees:
 * - Zero LLM API calls, zero hallucination, zero fabricated numbers.
 * - Strict 4-state Opportunity Deployment (TRIGGERED / NOT_TRIGGERED / UNDETERMINED / INCOMPLETE).
 * - Strict Naming Policy (ZERO user-visible core ETF ticker leaks).
 * - Strict Investment Policy Guard (buy-side only, DCA never stops, no capital allocation advice).
 * - Idempotent on identical same-day inputs (SKIP_UNCHANGED).
 * - Same-day data improvement creates a new immutable version (v2, v3...) without overwriting v1.
 * - Historical reports from prior dates are NEVER overwritten.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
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
const { acquireOpportunityInputs } = require('../src/briefing/opportunityInputs');

const DEFAULT_TWII_SNAPSHOT_PATH = path.resolve(__dirname, '../data/live/twii_live_snapshot.json');
const DEFAULT_OPP_INPUTS_PATH = path.resolve(__dirname, '../data/live/opportunity_inputs_latest.json');

const PHASE_ZH = {
  BULL: '多頭階段',
  CORRECTION: '修正階段',
  BEAR: '空頭階段',
  RECOVERY: '修復反彈階段',
  INDETERMINATE: '無法判定'
};

function fmtNum(n, digits = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '無資料';
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtSignedPct(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return '無資料';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

function computeInputFingerprint({ twiiSnap, oppInputs, oppEval }) {
  const payload = {
    twii_obs: twiiSnap.market_overview.observation_date,
    twii_close: twiiSnap.market_overview.close_value,
    twii_phase: twiiSnap.market_phase?.phase_code || null,
    twii_quality: twiiSnap.data_quality?.status_code || null,
    tsm_date: oppInputs.tsm?.trade_date || null,
    tsm_close: oppInputs.tsm?.close || null,
    tsm_chg: oppInputs.tsm?.change_pct ?? null,
    core_date: oppInputs.core_etf?.trade_date || null,
    core_close: oppInputs.core_etf?.close || null,
    opp_status: oppEval.trigger_status
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex').slice(0, 16);
}

function buildReportBodyText(sections) {
  const s1 = sections.section_1_action_guidance;
  const s2 = sections.section_2_opportunity_watch;
  const s3 = sections.section_3_market_analysis;
  const s4 = sections.section_4_risks_and_counter_evidence;
  const s5 = sections.section_5_data_quality_and_sources;

  return [
    '## SECTION 01 — 今日行動指引',
    `核心結論：${s1.one_line_conclusion}`,
    `- A. 定期定額：${s1.dca.discipline_statement}（${s1.dca.note}）`,
    `- B. 機會型佈局：${s1.opportunity_action_state} — ${s1.opportunity_brief}`,
    `- 今日關鍵訊號：${s1.key_signal}`,
    `- 今日不應做：${s1.dont_do_today.join('；')}`,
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

function buildDeterministicBriefing({ twiiSnap, oppInputs, now = new Date(), versionNumber = 1 }) {
  const ov = twiiSnap.market_overview;
  const ind = twiiSnap.indicators?.metrics || {};
  const phase = twiiSnap.market_phase || {};
  const dq = twiiSnap.data_quality || {};

  const obsDate = ov.observation_date;
  const generatedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const twiiClose = ov.close_value;
  const twiiChgPct = typeof ov.daily_change_ratio === 'number' ? ov.daily_change_ratio * 100 : null;
  const ma60 = ind.ma_short;
  const ma240 = ind.ma_long;
  const dist60Pct = typeof ind.dist_short === 'number' ? ind.dist_short * 100 : null;
  const dist240Pct = typeof ind.dist_long === 'number' ? ind.dist_long * 100 : null;
  const phaseCode = phase.phase_code || 'INDETERMINATE';
  const phaseZh = PHASE_ZH[phaseCode] || phaseCode;
  const phaseDays = phase.days_in_phase || phase.consecutive_days || null;

  const tsm = oppInputs.tsm || { ok: false, status: 'UNAVAILABLE' };
  const coreEtf = oppInputs.core_etf || { ok: false, status: 'UNAVAILABLE' };

  const oppEval = evaluate0050Opportunity({
    tsmPrevCloseChangePct: tsm.ok ? tsm.change_pct : null,
    tsmTradeDate: tsm.ok ? tsm.trade_date : null,
    etf0050RefClose: coreEtf.ok ? coreEtf.close : null,
    etf0050TradeDate: coreEtf.ok ? coreEtf.trade_date : null
  });
  const actionState = toActionOpportunityState(oppEval.trigger_status);

  // Determine overall honest engine_data_status
  let engineDataStatus = 'FRESH';
  const gapsOrDelays = [];
  if (dq.status_code && dq.status_code !== 'FRESH_VALID') {
    engineDataStatus = 'STALE';
    gapsOrDelays.push(`底層 TWII 資料品質為 ${dq.status_code}（非 FRESH_VALID），市場階段與結論須保守判讀。`);
  } else if (!tsm.ok || !coreEtf.ok) {
    engineDataStatus = 'INCOMPLETE';
    const missing = [];
    if (!tsm.ok) missing.push(`TSM（${tsm.error || '無法取得'}）`);
    if (!coreEtf.ok) missing.push(`核心 ETF（${coreEtf.error || '無法取得'}）`);
    gapsOrDelays.push(`核心機會判斷來源缺漏：${missing.join('、')}，已誠實維持 ${oppEval.trigger_status} 狀態且不推估數值。`);
  }

  // Action guidance & headline tailored to real market phase + opportunity state
  const dirWord = twiiChgPct === null ? '收盤' : twiiChgPct >= 0 ? `收漲 ${fmtSignedPct(twiiChgPct)}` : `收跌 ${fmtSignedPct(twiiChgPct)}`;
  const ma240Pos = dist240Pct !== null && dist240Pct < 0 ? '位於年線下方' : '守於年線上方';
  let oppHeadline = '機會型佈局無法判斷';
  let oppConclusionClause = oppEval.status_message;
  let dontOppBullet = oppEval.status_message;

  if (oppEval.trigger_status === 'TRIGGERED') {
    oppHeadline = '達機會型佈局門檻，可留意五階觀察價';
    oppConclusionClause = `前一美股交易日 TSM 跌幅達 ${fmtSignedPct(tsm.change_pct)}，已符合 4.00% 紀律門檻，建議可留意核心標的五階分批觀察價位。`;
    dontOppBullet = '不追高，僅依 SECTION 02 紀律五階觀察價評估分批低接。';
  } else if (oppEval.trigger_status === 'NOT_TRIGGERED') {
    oppHeadline = '維持定期定額、機會型佈局未觸發';
    oppConclusionClause = `前一美股交易日 TSM 變動 ${fmtSignedPct(tsm.change_pct)}，未達 4.00% 跌幅門檻，未觸發，不啟動機會型佈局評估。`;
    dontOppBullet = 'TSM 跌幅未達 4.00% 門檻，不啟動機會型佈局評估。';
  } else if (oppEval.trigger_status === 'INCOMPLETE') {
    oppHeadline = '維持定期定額、核心標的收盤缺失無法計算階梯價';
    dontOppBullet = '核心標的官方收盤價缺失，不自行推估階梯價格。';
  }

  const phaseDaysText = phaseDays ? `（連續第 ${phaseDays} 日）` : '';

  // Build Section 3 factors — ONLY include factors that have real verified data!
  const factors = [
    {
      id: 'twii',
      name: '台灣加權指數（TWII）',
      data_status: dq.status_code === 'FRESH_VALID' ? 'FRESH' : 'STALE',
      trade_date: obsDate,
      source: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
      known_facts: `${obsDate} 官方收盤 ${fmtNum(twiiClose)} 點（${fmtSignedPct(twiiChgPct)}）；MA60 為 ${fmtNum(ma60)}（乖離 ${fmtSignedPct(dist60Pct)}），MA240 為 ${fmtNum(ma240)}（乖離 ${fmtSignedPct(dist240Pct)}）；Market Phase 為 ${phaseCode}（${phaseZh}${phaseDaysText}）。`,
      ai_inference:
        dist240Pct !== null && dist240Pct < 0
          ? `大盤收盤低於年線（${fmtSignedPct(dist240Pct)}）且季線乖離為 ${fmtSignedPct(dist60Pct)}，短中期趨勢承壓，市場處於修正尋底區間。`
          : `大盤維持於年線之上（${fmtSignedPct(dist240Pct)}），中長期結構具支撐，但仍須留意季線乖離（${fmtSignedPct(dist60Pct)}）變化。`,
      impact_on_core_etf: coreEtf.ok
        ? `核心持有標的於 ${coreEtf.trade_date} 官方收盤 NT$${fmtNum(coreEtf.close)}（日變動 ${fmtSignedPct(coreEtf.change_pct)}），與大盤權值走勢同步；長期投資標的維持定期定額紀律累積。`
        : '核心持有標的尚未取得當日官方行情，無法確認實際漲跌幅度；僅基於權值連動特性推測可能受大盤波動影響（待驗證可能性，非已確認事實）。'
    }
  ];

  if (tsm.ok) {
    factors.push({
      id: 'tsm',
      name: '台積電 ADR（TSM · 美股前一交易日）',
      data_status: 'FRESH',
      trade_date: tsm.trade_date,
      source: 'Yahoo Finance Chart API (第三方公開行情，America/New_York)',
      known_facts: `${tsm.trade_date} 美股收盤 US$${fmtNum(tsm.close)}，較前收（${tsm.prev_trade_date} US$${fmtNum(tsm.prev_close)}）變動 ${fmtSignedPct(tsm.change_pct)}。`,
      ai_inference:
        tsm.change_pct <= -4.0
          ? `TSM 單日跌幅達到 ${fmtSignedPct(tsm.change_pct)}，反映外資對台灣半導體權值出現顯著風險定價。`
          : `TSM 單日變動 ${fmtSignedPct(tsm.change_pct)}，尚未出現達 4.00% 門檻之劇烈錯殺訊號。`,
      impact_on_core_etf:
        tsm.change_pct <= -4.0
          ? '已滿足核心 ETF 機會型佈局之前置觸發條件，可依 SECTION 02 五階觀察價進行紀律評估。'
          : '未達機會型佈局啟動門檻，對長期定期定額節奏無影響。'
    });
  }

  if (coreEtf.ok) {
    factors.push({
      id: 'core_etf',
      name: '核心標的（台股大型權值 ETF）',
      data_status: 'FRESH',
      trade_date: coreEtf.trade_date,
      source: '臺灣證券交易所官方公開行情 (TWSE STOCK_DAY)',
      known_facts: `${coreEtf.trade_date} 官方收盤 NT$${fmtNum(coreEtf.close)}${coreEtf.prev_close ? `（前收 ${coreEtf.prev_trade_date} NT$${fmtNum(coreEtf.prev_close)}，變動 ${fmtSignedPct(coreEtf.change_pct)}）` : ''}。`,
      ai_inference:
        coreEtf.change_pct !== null && coreEtf.change_pct < 0
          ? '核心 ETF 隨台股權值回檔整理，對長期定期定額投資人屬於正常成本平滑過程。'
          : '核心 ETF 走勢相對穩健，維持既定紀律觀察即可，不追高。',
      impact_on_core_etf: `此收盤價（NT$${fmtNum(coreEtf.close)}）作為本簡報機會型佈局五階觀察價之唯一官方計算基準。`
    });
  }

  // Supporting & counter evidence grounded strictly in verified metrics
  const supporting = [];
  const counter = [];
  const risks = [];
  const watchVars = [];

  if (dist60Pct !== null && dist60Pct < 0) {
    supporting.push(`加權指數季線乖離為 ${fmtSignedPct(dist60Pct)}，確認短中期動能處於 ${phaseCode}（${phaseZh}）。`);
  } else {
    supporting.push(`加權指數維持於 60 日均線上方（${fmtSignedPct(dist60Pct)}），中短期趨勢偏強。`);
  }
  if (dist240Pct !== null && dist240Pct < 0) {
    supporting.push(`收盤 ${fmtNum(twiiClose)} 位於 MA240（${fmtNum(ma240)}）下方 ${fmtSignedPct(dist240Pct)}，中期修正壓力仍在。`);
  } else {
    supporting.push(`收盤 ${fmtNum(twiiClose)} 仍高於 MA240（${fmtNum(ma240)}）${fmtSignedPct(dist240Pct)}，長線趨勢尚未破壞。`);
  }

  if (dist60Pct !== null && dist60Pct <= -10) {
    counter.push(`季線負乖離已達 ${fmtSignedPct(dist60Pct)}，歷史上大幅負乖離區間常伴隨技術性急彈，不宜線性外推單邊下跌。`);
  } else {
    counter.push('短線均線乖離尚未進入極端區間，市場隨時可能因權值股消息出現雙向震盪。');
  }
  if (ma60 !== null && ma240 !== null && ma60 > ma240) {
    counter.push(`MA60（${fmtNum(ma60)}）仍高於 MA240（${fmtNum(ma240)}），長天期均線結構尚未轉為空頭排列。`);
  } else {
    counter.push('長天期均線結構偏弱，但若後續站回年線並連續確認，市場位階仍具修復契機。');
  }

  risks.push(`若後續交易日大盤持續承壓並觸發 K=3 連續確認，市場位階可能進入更深修正或 BEAR 階段。`);
  risks.push('劇烈波動容易誘發情緒化決策，偏離長期定期定額與紀律門檻。');

  watchVars.push(`加權指數於年線 MA240（${fmtNum(ma240)}）附近之攻防與 Market Phase 狀態變化。`);
  watchVars.push('美股 TSM 收盤漲跌幅是否達 4.00% 機會觸發門檻。');

  const sources = [
    {
      asset: '台灣加權指數（TWII）',
      provider: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
      actual_trade_date: obsDate,
      status: dq.status_code === 'FRESH_VALID' ? 'FRESH' : 'STALE',
      note: `SHA-256: ${(twiiSnap.source?.latest_payload_sha256 || '').slice(0, 12)}...`
    },
    {
      asset: '核心標的（台股大型權值 ETF）',
      provider: '臺灣證券交易所官方公開行情 (TWSE STOCK_DAY)',
      actual_trade_date: coreEtf.ok ? coreEtf.trade_date : null,
      status: coreEtf.ok ? 'FRESH' : 'UNAVAILABLE',
      note: coreEtf.ok
        ? `官方收盤 NT$${fmtNum(coreEtf.close)}｜SHA-256: ${(coreEtf.raw_sha256 || '').slice(0, 12)}...`
        : `取得失敗（${coreEtf.error || 'UNAVAILABLE'}），未推估價位`
    },
    {
      asset: '台積電 ADR（TSM）',
      provider: 'Yahoo Finance v8 Chart (第三方公開行情，America/New_York)',
      actual_trade_date: tsm.ok ? tsm.trade_date : null,
      status: tsm.ok ? 'FRESH' : 'UNAVAILABLE',
      note: tsm.ok
        ? `美股收盤 US$${fmtNum(tsm.close)}（${fmtSignedPct(tsm.change_pct)}）｜SHA-256: ${(tsm.raw_sha256 || '').slice(0, 12)}...`
        : `取得失敗（${tsm.error || 'UNAVAILABLE'}），維持 UNDETERMINED`
    }
  ];

  const sections = {
    section_1_action_guidance: {
      one_line_conclusion: `台灣加權指數（${obsDate}）${dirWord}至 ${fmtNum(twiiClose)} 點並${ma240Pos}（${phaseCode}），長期投資標的維持定期定額紀律；${oppConclusionClause}`,
      dca: {
        discipline_statement: FIXED_DCA_DISCIPLINE_TEXT,
        note: '依既定週期照常累積，不受單日波動或市場位階影響。'
      },
      opportunity_action_state: actionState,
      opportunity_brief: oppEval.status_message,
      key_signal: `TWII ${obsDate} 收盤 ${fmtNum(twiiClose)} 點（${fmtSignedPct(twiiChgPct)}），Dist60 ${fmtSignedPct(dist60Pct)}、Dist240 ${fmtSignedPct(dist240Pct)}，位階 ${phaseCode}${phaseDaysText}${tsm.ok ? `；前一美股 TSM ${fmtSignedPct(tsm.change_pct)}（${tsm.trade_date}）` : ''}。`,
      dont_do_today: [
        '不追高，不因單日技術性反彈而情緒化進場。',
        dontOppBullet,
        '不因市場恐慌或修正而停止定期定額。'
      ]
    },
    section_2_opportunity_watch: {
      opportunity: oppEval
    },
    section_3_market_analysis: {
      factors,
      scope_note: '僅呈現已取得驗證資料且影響今日判斷之核心因子；其餘次要跨市場指標（VIX / EWT / 匯率）列為延後項目，不影響核心紀律判斷。'
    },
    section_4_risks_and_counter_evidence: {
      supporting_evidence: supporting,
      counter_evidence: counter,
      market_risks: risks,
      watch_variables: watchVars
    },
    section_5_data_quality_and_sources: {
      report_date: obsDate,
      market_observation_date: obsDate,
      generated_at: generatedAt,
      engine_last_updated_at: twiiSnap.generated_at || null,
      engine_data_status: engineDataStatus,
      gaps_or_delays: gapsOrDelays,
      sources
    }
  };

  const compactDate = obsDate.replace(/-/g, '');
  const id = `briefing_${compactDate}_daily_v${versionNumber}`;
  const fingerprint = computeInputFingerprint({ twiiSnap, oppInputs, oppEval });

  return {
    id,
    report_date: obsDate,
    report_title: `每日研究簡報（${obsDate}）｜台股 ${fmtSignedPct(twiiChgPct)}（${phaseZh}），${oppHeadline}`,
    report_type: 'DAILY_BRIEFING',
    report_version: versionNumber === 1 ? 'briefing-v2.1.0' : `briefing-v2.1.0-rev${versionNumber}`,
    executive_conclusion: sections.section_1_action_guidance.one_line_conclusion,
    report_body: buildReportBodyText(sections),
    report_sections: sections,
    market_observation_date: obsDate,
    generated_at: generatedAt,
    source_metadata: sources,
    engine_data_status: engineDataStatus,
    engine_last_updated_at: twiiSnap.generated_at || null,
    report_status: 'PUBLISHED',
    input_fingerprint: fingerprint
  };
}

/**
 * Generates and persists the daily briefing with strict idempotency & non-destructive same-day versioning:
 * - If TWII snapshot is invalid / SOURCE_OUTAGE -> aborts without writing a misleading report.
 * - If latest report for obsDate has identical input_fingerprint -> SKIP_UNCHANGED (idempotent no-op).
 * - If latest report for obsDate has a DIFFERENT fingerprint (e.g., previously INCOMPLETE, now FRESH) ->
 *   marks prior version SUPERSEDED (without deleting it) and writes new version v(N+1).
 * - Reports from earlier dates are NEVER overwritten.
 */
async function runDailyBriefingGeneration({
  twiiSnapshotPath = DEFAULT_TWII_SNAPSHOT_PATH,
  oppInputsPath = DEFAULT_OPP_INPUTS_PATH,
  dataDir = DEFAULT_DATA_DIR,
  staticMirrorDir = DEFAULT_STATIC_MIRROR_DIR,
  oppInputsOverride = null,
  now = new Date(),
  fetchImpl = fetch
} = {}) {
  if (!fs.existsSync(twiiSnapshotPath)) {
    throw new Error(`TWII_SNAPSHOT_MISSING: ${twiiSnapshotPath}`);
  }
  const twiiSnap = JSON.parse(fs.readFileSync(twiiSnapshotPath, 'utf8'));
  if (!twiiSnap || twiiSnap.data_mode !== 'LIVE' || !twiiSnap.market_overview?.observation_date) {
    throw new Error('TWII_SNAPSHOT_INVALID: cannot generate daily briefing without valid TWII snapshot.');
  }
  if (twiiSnap.data_quality?.status_code === 'SOURCE_OUTAGE' || twiiSnap.data_quality?.status_code === 'SCHEMA_ERROR') {
    throw new Error(`TWII_QUALITY_BLOCKED: ${twiiSnap.data_quality.status_code}`);
  }

  const oppInputs = oppInputsOverride || (await acquireOpportunityInputs({ fetchImpl, now }));

  // Persist raw opportunity inputs traceability snapshot (isolated from TWII contract)
  if (oppInputsPath) {
    fs.mkdirSync(path.dirname(oppInputsPath), { recursive: true });
    fs.writeFileSync(oppInputsPath, JSON.stringify(oppInputs, null, 2), 'utf8');
  }

  const store = new BriefingStore({ dataDir, staticMirrorDir });
  const obsDate = twiiSnap.market_overview.observation_date;
  const existingForDate = store
    .listReports({ includeDrafts: true })
    .filter((r) => r.report_date === obsDate && r.report_type === 'DAILY_BRIEFING');

  const candidateV1 = buildDeterministicBriefing({ twiiSnap, oppInputs, now, versionNumber: 1 });

  if (existingForDate.length > 0) {
    const latestSameDayMeta = existingForDate[0];
    const latestSameDayFull = store.getReportById(latestSameDayMeta.id);
    if (latestSameDayFull && latestSameDayFull.input_fingerprint === candidateV1.input_fingerprint) {
      return {
        action: 'SKIP_UNCHANGED',
        report: latestSameDayFull,
        oppInputs
      };
    }

    // Same-day inputs changed / improved -> preserve old version as SUPERSEDED, create next version v(N+1)
    const nextVersion = existingForDate.length + 1;
    const upgradedReport = buildDeterministicBriefing({ twiiSnap, oppInputs, now, versionNumber: nextVersion });
    const savedNew = store.saveReport(upgradedReport, { allowOverwrite: false });

    if (latestSameDayFull && latestSameDayFull.report_status === 'PUBLISHED') {
      const supersededPrev = { ...latestSameDayFull, report_status: 'SUPERSEDED' };
      store.saveReport(supersededPrev, { allowOverwrite: true });
    }

    return {
      action: 'CREATED_NEW_VERSION',
      previous_id: latestSameDayMeta.id,
      report: savedNew,
      oppInputs
    };
  }

  // First report for this trading date -> save v1 and archive prior PUBLISHED reports from older dates?
  // Note: Prior dates stay untouched in storage (never overwritten); UI distinguishes latest vs historical by date/id.
  const saved = store.saveReport(candidateV1, { allowOverwrite: false });
  return {
    action: 'CREATED',
    report: saved,
    oppInputs
  };
}

if (require.main === module) {
  runDailyBriefingGeneration()
    .then((res) => {
      const r = res.report;
      const opp = r.report_sections.section_2_opportunity_watch.opportunity;
      console.log(
        `[BRIEFING_${res.action}] id=${r.id} | date=${r.report_date} | status=${r.engine_data_status} | opp=${opp.trigger_status} | tsm=${opp.tsm_prev_close_change_pct}% (${opp.tsm_trade_date}) | core=${opp.etf_0050_ref_close} (${opp.etf_0050_trade_date}) | policy=${r.policy_compliance?.passed}`
      );
    })
    .catch((err) => {
      console.error(`[BRIEFING_ERROR] ${err.message}`);
      process.exit(1);
    });
}

module.exports = {
  computeInputFingerprint,
  buildDeterministicBriefing,
  runDailyBriefingGeneration
};
