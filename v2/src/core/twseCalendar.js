/**
 * MARKET ENGINE 2.0 — Taiwan Stock Exchange (TWSE) Trading Calendar Utility
 *
 * CAPABILITY BOUNDARY DISCLOSURE:
 * - This module uses a STATIC CURATED TABLE (固定資料表), NOT a live-synced official API.
 * - Coverage: 2025-01-01 to 2026-12-31 (based on official TWSE 114/115 annual trading calendars).
 * - Unscheduled closures (e.g. typhoon days) are NOT automatically detected without manual update.
 * - Any date OUTSIDE [coverage_start, coverage_end] MUST degrade safely to CALENDAR_COVERAGE_UNKNOWN
 *   and NEVER be assumed to be a normal trading day.
 */

const CALENDAR_METADATA = Object.freeze({
  mode: 'STATIC_CURATED_TABLE',
  source: '臺灣證券交易所官方公告《114年及115年集中交易市場開休市日期表》及 TWSE MI_5MINS_HIST 實證休市日校對',
  coverage_start: '2025-01-01',
  coverage_end: '2026-12-31',
  last_updated: '2026-12-05',
  capability_boundary:
    '目前為靜態維護之 2025–2026 年官方休市表（已補齊 2025–2026 實證無交易平日），尚未自動同步官方行事曆 API，亦不自動涵蓋未來臨時颱風休市；超出 2025-01-01 至 2026-12-31 之日期一律安全降級為 CALENDAR_COVERAGE_UNKNOWN（絕不默認 FRESH）。'
});

const DAY_TYPES = Object.freeze({
  TRADING_DAY: 'TRADING_DAY',
  WEEKEND: 'WEEKEND',
  SETTLEMENT_ONLY: 'SETTLEMENT_ONLY', // 僅辦理結算交割，市場無交易
  MARKET_HOLIDAY: 'MARKET_HOLIDAY',   // 市場全天休市
  OUT_OF_COVERAGE: 'OUT_OF_COVERAGE'  // 超出日曆涵蓋期間
});

// Explicit non-trading dates with type distinction (SETTLEMENT_ONLY vs MARKET_HOLIDAY)
const TWSE_NON_TRADING_ENTRIES = Object.freeze([
  // === 2025 (民國 114 年) — 來源：TWSE 114年集中交易市場開休市日期表 ===
  { date: '2025-01-01', type: DAY_TYPES.MARKET_HOLIDAY,  label: '中華民國開國紀念日',     source: 'TWSE 114年開休市表' },
  { date: '2025-01-23', type: DAY_TYPES.SETTLEMENT_ONLY, label: '農曆春節前僅結算交割日', source: 'TWSE 114年開休市表' },
  { date: '2025-01-24', type: DAY_TYPES.SETTLEMENT_ONLY, label: '農曆春節前僅結算交割日', source: 'TWSE 114年開休市表' },
  { date: '2025-01-27', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節調整放假',       source: 'TWSE 114年開休市表' },
  { date: '2025-01-28', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆除夕',               source: 'TWSE 114年開休市表' },
  { date: '2025-01-29', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節初一',           source: 'TWSE 114年開休市表' },
  { date: '2025-01-30', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節初二',           source: 'TWSE 114年開休市表' },
  { date: '2025-01-31', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節初三',           source: 'TWSE 114年開休市表' },
  { date: '2025-02-28', type: DAY_TYPES.MARKET_HOLIDAY,  label: '和平紀念日',             source: 'TWSE 114年開休市表' },
  { date: '2025-04-03', type: DAY_TYPES.MARKET_HOLIDAY,  label: '兒童節補假',             source: 'TWSE 114年開休市表' },
  { date: '2025-04-04', type: DAY_TYPES.MARKET_HOLIDAY,  label: '民族掃墓節',             source: 'TWSE 114年開休市表' },
  { date: '2025-05-01', type: DAY_TYPES.MARKET_HOLIDAY,  label: '勞動節',                 source: 'TWSE 114年開休市表' },
  { date: '2025-05-30', type: DAY_TYPES.MARKET_HOLIDAY,  label: '端午節補假',             source: 'TWSE 114年開休市表' },
  { date: '2025-09-29', type: DAY_TYPES.MARKET_HOLIDAY,  label: '教師節補假（實證無交易）', source: 'TWSE 114年修訂／MI_5MINS_HIST 實證' },
  { date: '2025-10-06', type: DAY_TYPES.MARKET_HOLIDAY,  label: '中秋節',                 source: 'TWSE 114年開休市表' },
  { date: '2025-10-10', type: DAY_TYPES.MARKET_HOLIDAY,  label: '國慶日',                 source: 'TWSE 114年開休市表' },
  { date: '2025-10-24', type: DAY_TYPES.MARKET_HOLIDAY,  label: '臺灣光復節補假（實證無交易）', source: 'TWSE 114年修訂／MI_5MINS_HIST 實證' },
  { date: '2025-12-25', type: DAY_TYPES.MARKET_HOLIDAY,  label: '行憲紀念日（實證無交易）', source: 'TWSE 114年修訂／MI_5MINS_HIST 實證' },

  // === 2026 (民國 115 年) — 來源：TWSE 115年集中交易市場開休市日期表 ===
  { date: '2026-01-01', type: DAY_TYPES.MARKET_HOLIDAY,  label: '中華民國開國紀念日',     source: 'TWSE 115年開休市表' },
  { date: '2026-02-12', type: DAY_TYPES.SETTLEMENT_ONLY, label: '農曆春節前僅結算交割日', source: 'TWSE 115年開休市表' },
  { date: '2026-02-13', type: DAY_TYPES.SETTLEMENT_ONLY, label: '農曆春節前僅結算交割日', source: 'TWSE 115年開休市表' },
  { date: '2026-02-16', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆除夕',               source: 'TWSE 115年開休市表' },
  { date: '2026-02-17', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節初一',           source: 'TWSE 115年開休市表' },
  { date: '2026-02-18', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節初二',           source: 'TWSE 115年開休市表' },
  { date: '2026-02-19', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節初三',           source: 'TWSE 115年開休市表' },
  { date: '2026-02-20', type: DAY_TYPES.MARKET_HOLIDAY,  label: '農曆春節補假',           source: 'TWSE 115年開休市表' },
  { date: '2026-02-27', type: DAY_TYPES.MARKET_HOLIDAY,  label: '和平紀念日補假',         source: 'TWSE 115年開休市表' },
  { date: '2026-04-03', type: DAY_TYPES.MARKET_HOLIDAY,  label: '兒童節補假',             source: 'TWSE 115年開休市表' },
  { date: '2026-04-06', type: DAY_TYPES.MARKET_HOLIDAY,  label: '民族掃墓節補假',         source: 'TWSE 115年開休市表' },
  { date: '2026-05-01', type: DAY_TYPES.MARKET_HOLIDAY,  label: '勞動節',                 source: 'TWSE 115年開休市表' },
  { date: '2026-06-19', type: DAY_TYPES.MARKET_HOLIDAY,  label: '端午節',                 source: 'TWSE 115年開休市表' },
  { date: '2026-07-10', type: DAY_TYPES.MARKET_HOLIDAY,  label: '臨時休市日（實證無交易）', source: 'TWSE MI_5MINS_HIST 實證' },
  { date: '2026-09-25', type: DAY_TYPES.MARKET_HOLIDAY,  label: '中秋節',                 source: 'TWSE 115年開休市表' },
  { date: '2026-09-28', type: DAY_TYPES.MARKET_HOLIDAY,  label: '教師節（實證無交易）',     source: 'TWSE 115年修訂／MI_5MINS_HIST 實證' },
  { date: '2026-10-09', type: DAY_TYPES.MARKET_HOLIDAY,  label: '國慶日補假',             source: 'TWSE 115年開休市表' },
  { date: '2026-10-23', type: DAY_TYPES.MARKET_HOLIDAY,  label: '臺灣光復節補假（實證無交易）', source: 'TWSE 115年修訂／MI_5MINS_HIST 實證' },
  { date: '2026-10-26', type: DAY_TYPES.MARKET_HOLIDAY,  label: '休市日（實證無交易）',     source: 'TWSE MI_5MINS_HIST 實證' }
]);

const ENTRY_BY_DATE = new Map(TWSE_NON_TRADING_ENTRIES.map((e) => [e.date, e]));
const TWSE_HOLIDAYS = new Set(TWSE_NON_TRADING_ENTRIES.map((e) => e.date));
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

function isWithinCoverage(dateStr) {
  return dateStr >= CALENDAR_METADATA.coverage_start && dateStr <= CALENDAR_METADATA.coverage_end;
}

function getDayStatus(dateStr) {
  if (!isWithinCoverage(dateStr)) {
    return { date: dateStr, is_trading_day: null, day_type: DAY_TYPES.OUT_OF_COVERAGE, label: '超出日曆涵蓋期間' };
  }
  const d = new Date(`${dateStr}T00:00:00Z`);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) {
    return { date: dateStr, is_trading_day: false, day_type: DAY_TYPES.WEEKEND, label: '週末休市' };
  }
  const special = ENTRY_BY_DATE.get(dateStr);
  if (special) {
    return { date: dateStr, is_trading_day: false, day_type: special.type, label: special.label, source: special.source };
  }
  return { date: dateStr, is_trading_day: true, day_type: DAY_TYPES.TRADING_DAY, label: '正常交易日' };
}

function toTaipeiParts(isoTimestamp) {
  const utcMs = Date.parse(isoTimestamp);
  if (Number.isNaN(utcMs)) {
    throw new Error(`Invalid ISO timestamp: ${isoTimestamp}`);
  }
  const tpe = new Date(utcMs + TAIPEI_OFFSET_MS);
  const yyyy = tpe.getUTCFullYear();
  const mm = String(tpe.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(tpe.getUTCDate()).padStart(2, '0');
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    dayOfWeek: tpe.getUTCDay(),
    hours: tpe.getUTCHours(),
    minutes: tpe.getUTCMinutes(),
    minutesOfDay: tpe.getUTCHours() * 60 + tpe.getUTCMinutes()
  };
}

function shiftDateStr(dateStr, deltaDays) {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + deltaDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function isTradingDay(dateStr, holidays = TWSE_HOLIDAYS) {
  if (!isWithinCoverage(dateStr)) return null;
  const d = new Date(`${dateStr}T00:00:00Z`);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  if (holidays && holidays.has(dateStr)) return false;
  return true;
}

function getPreviousTradingDay(dateStr, holidays = TWSE_HOLIDAYS) {
  let cursor = shiftDateStr(dateStr, -1);
  for (let i = 0; i < 30; i++) {
    const td = isTradingDay(cursor, holidays);
    if (td === null) return null;
    if (td === true) return cursor;
    cursor = shiftDateStr(cursor, -1);
  }
  return null;
}

function evaluateFreshnessAgainstCalendar(latestObsDate, checkedAtIso, options = {}) {
  const holidays = options.holidays || TWSE_HOLIDAYS;
  const closePublishMinutes = options.closePublishMinutes ?? (14 * 60 + 30); // 14:30+08:00
  const closeDeadlineMinutes = options.closeDeadlineMinutes ?? (15 * 60 + 15); // 15:15+08:00

  const tpe = toTaipeiParts(checkedAtIso);
  const today = tpe.dateStr;

  // Safe degradation for dates outside calendar coverage: NEVER assume normal trading day
  if (!isWithinCoverage(today)) {
    return {
      status_code: 'CALENDAR_COVERAGE_UNKNOWN',
      expected_trading_date: null,
      day_type: DAY_TYPES.OUT_OF_COVERAGE,
      calendar_context: 'OUT_OF_CALENDAR_COVERAGE',
      freshness_reason: `檢驗日期 (${today}) 超出目前靜態交易日曆涵蓋範圍 (${CALENDAR_METADATA.coverage_start} ~ ${CALENDAR_METADATA.coverage_end})，安全降級為未知狀態，絕不假設為正常交易日`
    };
  }

  const todayStatus = getDayStatus(today);
  const prevTradingDay = getPreviousTradingDay(today, holidays);

  if (todayStatus.is_trading_day === false) {
    if (!prevTradingDay) {
      return {
        status_code: 'CALENDAR_COVERAGE_UNKNOWN',
        expected_trading_date: null,
        day_type: todayStatus.day_type,
        calendar_context: 'OUT_OF_CALENDAR_COVERAGE',
        freshness_reason: `無法於日曆涵蓋範圍內推算前一交易日，安全降級`
      };
    }
    const isFresh = latestObsDate >= prevTradingDay;
    return {
      status_code: isFresh ? 'FRESH_VALID' : 'STALE_DATA',
      expected_trading_date: prevTradingDay,
      day_type: todayStatus.day_type,
      calendar_context: todayStatus.day_type === DAY_TYPES.SETTLEMENT_ONLY ? 'SETTLEMENT_ONLY_NO_TRADING' : 'NON_TRADING_DAY',
      freshness_reason: isFresh
        ? `今日 (${today}) 為${todayStatus.label}（${todayStatus.day_type}，無交易），已具備最近交易日 (${prevTradingDay}) 收盤資料`
        : `今日 (${today}) 為${todayStatus.label}（${todayStatus.day_type}），但最新資料 (${latestObsDate}) 落後於最近應有交易日 (${prevTradingDay})`
    };
  }

  // Today IS a trading day
  if (tpe.minutesOfDay < closePublishMinutes) {
    if (!prevTradingDay) {
      return {
        status_code: 'CALENDAR_COVERAGE_UNKNOWN',
        expected_trading_date: null,
        day_type: DAY_TYPES.TRADING_DAY,
        calendar_context: 'OUT_OF_CALENDAR_COVERAGE',
        freshness_reason: `無法於日曆涵蓋範圍內推算前一交易日，安全降級`
      };
    }
    const isFresh = latestObsDate >= prevTradingDay;
    return {
      status_code: isFresh ? 'FRESH_VALID' : 'STALE_DATA',
      expected_trading_date: prevTradingDay,
      day_type: DAY_TYPES.TRADING_DAY,
      calendar_context: 'TRADING_DAY_BEFORE_CLOSE_PUBLICATION',
      freshness_reason: isFresh
        ? `今日 (${today}) 尚未至收盤發布時間 (14:30+08:00)，已具備前一交易日 (${prevTradingDay}) 有效資料`
        : `最新資料 (${latestObsDate}) 落後於前一交易日 (${prevTradingDay})`
    };
  }

  if (tpe.minutesOfDay <= closeDeadlineMinutes) {
    if (latestObsDate >= today) {
      return {
        status_code: 'FRESH_VALID',
        expected_trading_date: today,
        day_type: DAY_TYPES.TRADING_DAY,
        calendar_context: 'TRADING_DAY_POST_CLOSE_UPDATED',
        freshness_reason: `已取得今日 (${today}) 官方收盤資料`
      };
    }
    if (prevTradingDay && latestObsDate === prevTradingDay) {
      return {
        status_code: 'PENDING_CLOSE_UPDATE',
        expected_trading_date: today,
        day_type: DAY_TYPES.TRADING_DAY,
        calendar_context: 'TRADING_DAY_PENDING_PUBLICATION_WINDOW',
        freshness_reason: `今日 (${today}) 已收盤，正處於官方資料發布緩衝窗（14:30–15:15+08:00），尚未取得今日收盤（最新為 ${latestObsDate}）`
      };
    }
    return {
      status_code: 'STALE_DATA',
      expected_trading_date: today,
      day_type: DAY_TYPES.TRADING_DAY,
      calendar_context: 'TRADING_DAY_STALE_BEFORE_DEADLINE',
      freshness_reason: `最新資料 (${latestObsDate}) 落後超過一個交易日`
    };
  }

  if (latestObsDate >= today) {
    return {
      status_code: 'FRESH_VALID',
      expected_trading_date: today,
      day_type: DAY_TYPES.TRADING_DAY,
      calendar_context: 'TRADING_DAY_POST_CLOSE_UPDATED',
      freshness_reason: `已於截止時間後確認取得今日 (${today}) 官方收盤資料`
    };
  }
  return {
    status_code: 'STALE_DATA',
    expected_trading_date: today,
    day_type: DAY_TYPES.TRADING_DAY,
    calendar_context: 'TRADING_DAY_MISSED_CLOSE_DEADLINE',
    freshness_reason: `今日 (${today}) 已逾收盤更新截止時間 (15:15+08:00)，但最新資料仍停留在 ${latestObsDate}`
  };
}

/**
 * Independent Client/Runtime Data Freshness Guard (Phase B).
 * Re-evaluates snapshot freshness against current Asia/Taipei time and TWSE trading calendar.
 * NEVER trusts snapshot-time data_quality.status_code as live freshness.
 */
function evaluateClientFreshness(snapshot, nowIso = new Date().toISOString(), options = {}) {
  const checkedAt = typeof nowIso === 'string' ? nowIso.replace(/\.\d{3}Z$/, 'Z') : new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  if (!snapshot || typeof snapshot !== 'object' || !snapshot.market_overview || typeof snapshot.market_overview.observation_date !== 'string') {
    return {
      live_freshness_status: 'ERROR',
      effective_quality_code: 'SOURCE_OUTAGE',
      snapshot_quality_code: snapshot && snapshot.data_quality ? snapshot.data_quality.status_code : 'MISSING',
      expected_trading_date: null,
      actual_observation_date: null,
      last_updated_at: snapshot ? snapshot.generated_at || null : null,
      checked_at: checkedAt,
      staleness_seconds: null,
      calendar_context: 'SNAPSHOT_MISSING_OR_INVALID',
      freshness_reason: '快照缺失或觀測日期欄位無效，無法判斷資料新鮮度',
      block_formal_signals: true
    };
  }

  const obsDate = snapshot.market_overview.observation_date;
  const snapQualityCode = (snapshot.data_quality && snapshot.data_quality.status_code) || 'UNKNOWN';
  const lastUpdatedAt = snapshot.generated_at || (snapshot.source && snapshot.source.latest_acquisition_time) || null;
  const obsTimeIso = snapshot.market_overview.market_observation_time || `${obsDate}T13:30:00+08:00`;

  const obsMs = Date.parse(obsTimeIso);
  const nowMs = Date.parse(checkedAt);
  const stalenessSeconds = (!Number.isNaN(obsMs) && !Number.isNaN(nowMs))
    ? Math.max(0, Math.floor((nowMs - obsMs) / 1000))
    : null;

  if (snapQualityCode === 'SOURCE_OUTAGE' || snapQualityCode === 'MISSING' || snapQualityCode === 'REJECTED_LOOKAHEAD') {
    return {
      live_freshness_status: 'ERROR',
      effective_quality_code: snapQualityCode,
      snapshot_quality_code: snapQualityCode,
      expected_trading_date: null,
      actual_observation_date: obsDate,
      last_updated_at: lastUpdatedAt,
      checked_at: checkedAt,
      staleness_seconds: stalenessSeconds,
      calendar_context: 'UPSTREAM_SNAPSHOT_ERROR',
      freshness_reason: `原始快照品質狀態為異常 (${snapQualityCode})`,
      block_formal_signals: true
    };
  }

  const calEval = evaluateFreshnessAgainstCalendar(obsDate, checkedAt, options);

  // If snapshot itself was already marked STALE_DATA, never upgrade it to FRESH
  let effectiveCode = calEval.status_code;
  if (snapQualityCode === 'STALE_DATA' && effectiveCode === 'FRESH_VALID') {
    effectiveCode = 'STALE_DATA';
  }

  let liveStatus = 'ERROR';
  if (effectiveCode === 'FRESH_VALID') liveStatus = 'FRESH';
  else if (effectiveCode === 'PENDING_CLOSE_UPDATE') liveStatus = 'PENDING_CLOSE';
  else if (effectiveCode === 'STALE_DATA') liveStatus = 'STALE';
  else if (effectiveCode === 'CALENDAR_COVERAGE_UNKNOWN') liveStatus = 'UNKNOWN';

  return {
    live_freshness_status: liveStatus,
    effective_quality_code: effectiveCode,
    snapshot_quality_code: snapQualityCode,
    expected_trading_date: calEval.expected_trading_date,
    actual_observation_date: obsDate,
    last_updated_at: lastUpdatedAt,
    checked_at: checkedAt,
    staleness_seconds: stalenessSeconds,
    calendar_context: calEval.calendar_context,
    freshness_reason: calEval.freshness_reason,
    block_formal_signals: liveStatus !== 'FRESH'
  };
}

const TWSE_CALENDAR_EXPORTS = {
  CALENDAR_METADATA,
  DAY_TYPES,
  TWSE_NON_TRADING_ENTRIES,
  TWSE_HOLIDAYS,
  isWithinCoverage,
  getDayStatus,
  toTaipeiParts,
  isTradingDay,
  getPreviousTradingDay,
  evaluateFreshnessAgainstCalendar,
  evaluateClientFreshness
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TWSE_CALENDAR_EXPORTS;
}
if (typeof window !== 'undefined') {
  window.ME2_TWSE_CALENDAR = TWSE_CALENDAR_EXPORTS;
}
