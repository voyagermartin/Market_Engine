/**
 * MARKET ENGINE 2.0 — Phase 1 Weekly Regime Monitor Quality Gate & Pre-Write Safety Gate
 *
 * Reuses v2/src/core/twseCalendar.js for Taiwan holiday-Friday trading day alignment.
 * Enforces:
 * - Minimum 260 trading days per core symbol (for 200MA + 20-day slope)
 * - Missing-value & abnormal single-day return quarantine
 * - Cross-market date alignment (TW Friday close vs US Friday/latest-completed close)
 * - Pre-Write Safety Gate preventing overwrite on outage, quality failure, or date regression
 */

const {
  CALENDAR_METADATA,
  isWithinCoverage,
  isTradingDay,
  getPreviousTradingDay
} = require('../core/twseCalendar');

const CORE_SYMBOLS = Object.freeze(['0050.TW', 'EWT', '^TNX', 'USDTWD=X']);

function shiftDateStr(dateStr, deltaDays) {
  const ms = Date.parse(`${dateStr}T00:00:00Z`) + deltaDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function diffCalendarDays(laterDateStr, earlierDateStr) {
  const a = Date.parse(`${laterDateStr}T00:00:00Z`);
  const b = Date.parse(`${earlierDateStr}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((a - b) / 86400000);
}

/**
 * Given a Friday YYYY-MM-DD, resolves the TWSE weekly anchor trading date.
 * - Within TWSE static calendar coverage (2025-2026): uses official isTradingDay / getPreviousTradingDay.
 * - Outside static coverage or if holiday table lacks an unscheduled closure: falls back to the latest
 *   actual 0050.TW trading date within [Monday..Friday] of that week.
 */
function resolveTwseWeekAnchorDate(fridayDateStr, availableTwseDateSet) {
  const mondayDateStr = shiftDateStr(fridayDateStr, -4);

  let calendarTarget = null;
  let holidayShifted = false;
  let calendarMode = 'OUT_OF_CALENDAR_COVERAGE_FALLBACK';

  if (isWithinCoverage(fridayDateStr)) {
    calendarMode = CALENDAR_METADATA.mode;
    if (isTradingDay(fridayDateStr) === true) {
      calendarTarget = fridayDateStr;
    } else {
      const prevTd = getPreviousTradingDay(fridayDateStr);
      if (prevTd && prevTd >= mondayDateStr) {
        calendarTarget = prevTd;
        holidayShifted = true;
      }
    }
  }

  // If calendarTarget exists in actual 0050.TW bars, use it directly
  if (calendarTarget && availableTwseDateSet && availableTwseDateSet.has(calendarTarget)) {
    return {
      week_friday: fridayDateStr,
      twse_trade_date: calendarTarget,
      holiday_shifted: holidayShifted,
      calendar_mode: calendarMode
    };
  }

  // Fallback: scan Friday down to Monday for the latest actual 0050.TW trading day
  if (availableTwseDateSet) {
    for (let offset = 0; offset >= -4; offset--) {
      const candidate = shiftDateStr(fridayDateStr, offset);
      if (availableTwseDateSet.has(candidate)) {
        return {
          week_friday: fridayDateStr,
          twse_trade_date: candidate,
          holiday_shifted: candidate !== fridayDateStr,
          calendar_mode: calendarMode
        };
      }
    }
  }

  return null;
}

/**
 * Enumerates weekly Friday anchors from the available 0050.TW daily bars
 * starting once minWarmupIndex bars have accumulated.
 */
function buildWeeklyAnchors(tw0050Bars, { minWarmupBars = 220 } = {}) {
  if (!Array.isArray(tw0050Bars) || tw0050Bars.length < minWarmupBars) {
    return [];
  }

  const dateSet = new Set(tw0050Bars.map((b) => b.trade_date));
  const startDate = tw0050Bars[minWarmupBars - 1].trade_date;
  const endDate = tw0050Bars[tw0050Bars.length - 1].trade_date;

  // Find first Friday >= startDate
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const startDow = new Date(startMs).getUTCDay(); // 0=Sun..5=Fri..6=Sat
  const daysToFri = (5 - startDow + 7) % 7;
  let cursorFri = shiftDateStr(startDate, daysToFri);

  // Also include the week containing endDate if endDate is Mon-Thu (e.g. Friday was a holiday)
  const endDow = new Date(Date.parse(`${endDate}T00:00:00Z`)).getUTCDay();
  const endWeekFri = endDow <= 5 ? shiftDateStr(endDate, 5 - endDow) : shiftDateStr(endDate, -1);

  const anchors = [];
  const seenTwseDates = new Set();

  while (cursorFri <= endWeekFri) {
    const resolved = resolveTwseWeekAnchorDate(cursorFri, dateSet);
    if (resolved && !seenTwseDates.has(resolved.twse_trade_date)) {
      // Only include weeks where TWSE already has a completed trading day <= endDate
      if (resolved.twse_trade_date <= endDate) {
        seenTwseDates.add(resolved.twse_trade_date);
        anchors.push(resolved);
      }
    }
    cursorFri = shiftDateStr(cursorFri, 7);
  }

  return anchors;
}

/**
 * Validates and cleans a single symbol's daily close series.
 * Quarantines invalid values or abnormal single-day return jumps.
 */
function validateSymbolSeries(symbol, bars, { minTradingDays = 260, maxAbsDailyReturn = 0.2 } = {}) {
  if (!Array.isArray(bars) || bars.length === 0) {
    return {
      symbol,
      ok: false,
      valid_bars: [],
      quarantined: [],
      issues: [`NO_BARS_FOR_${symbol}`]
    };
  }

  const deduped = new Map();
  const quarantined = [];

  for (const b of bars) {
    if (
      !b ||
      typeof b.trade_date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(b.trade_date) ||
      typeof b.close !== 'number' ||
      !Number.isFinite(b.close) ||
      b.close <= 0
    ) {
      quarantined.push({ symbol, bar: b, reason: 'INVALID_DATE_OR_CLOSE' });
      continue;
    }
    deduped.set(b.trade_date, b.close);
  }

  const sorted = [...deduped.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([trade_date, close]) => ({ trade_date, close }));

  const validBars = [];
  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    if (validBars.length > 0 && typeof maxAbsDailyReturn === 'number' && maxAbsDailyReturn > 0) {
      const prev = validBars[validBars.length - 1];
      const absRet = Math.abs((curr.close - prev.close) / prev.close);
      if (absRet > maxAbsDailyReturn) {
        quarantined.push({
          symbol,
          trade_date: curr.trade_date,
          close: curr.close,
          prev_date: prev.trade_date,
          prev_close: prev.close,
          abs_return: Number(absRet.toFixed(6)),
          reason: `ANOMALY_DAILY_RETURN_EXCEEDS_${(maxAbsDailyReturn * 100).toFixed(1)}PCT`
        });
        continue;
      }
    }
    validBars.push(curr);
  }

  const issues = [];
  if (validBars.length < minTradingDays) {
    issues.push(`INSUFFICIENT_TRADING_DAYS_${symbol} (${validBars.length} < ${minTradingDays})`);
  }

  return {
    symbol,
    ok: issues.length === 0,
    valid_bars: validBars,
    quarantined,
    issues
  };
}

/**
 * Finds the latest bar in ascending `bars` with trade_date <= targetDate,
 * ensuring lag does not exceed maxLagDays.
 */
function findAlignedBar(bars, targetDate, maxLagDays = 7) {
  if (!Array.isArray(bars) || bars.length === 0) return null;
  let best = null;
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].trade_date <= targetDate) {
      best = bars[i];
      break;
    }
  }
  if (!best) return null;
  const lag = diffCalendarDays(targetDate, best.trade_date);
  if (lag === null || lag < 0 || lag > maxLagDays) return null;
  return { ...best, lag_days: lag };
}

function runWeeklyQualityGate(acquiredData, thresholdConfig) {
  const minTradingDays = thresholdConfig?.windows?.min_history_trading_days ?? 260;
  const maxAbsMap = thresholdConfig?.quality_gate?.max_abs_daily_return || {};
  const maxLagDays = thresholdConfig?.quality_gate?.max_alignment_lag_days ?? 7;

  const cleanedSeries = {};
  const quarantineRecords = [];
  const issues = [];

  for (const symbol of CORE_SYMBOLS) {
    const rawSym = acquiredData?.symbols?.[symbol];
    if (!rawSym || !rawSym.ok) {
      issues.push(`FETCH_FAILED_${symbol}:${rawSym?.error || 'MISSING'}`);
      cleanedSeries[symbol] = [];
      continue;
    }
    const maxAbsDailyReturn = maxAbsMap[symbol] ?? 0.2;
    const res = validateSymbolSeries(symbol, rawSym.bars, { minTradingDays, maxAbsDailyReturn });
    cleanedSeries[symbol] = res.valid_bars;
    quarantineRecords.push(...res.quarantined);
    issues.push(...res.issues);
  }

  const minWarmupBars =
    (thresholdConfig?.windows?.ma200_days ?? 200) +
    (thresholdConfig?.windows?.ma200_slope_lookback_days ?? 20);

  const weeklyAnchors =
    cleanedSeries['0050.TW'] && cleanedSeries['0050.TW'].length >= minWarmupBars
      ? buildWeeklyAnchors(cleanedSeries['0050.TW'], { minWarmupBars })
      : [];

  if (weeklyAnchors.length === 0) {
    issues.push('NO_VALID_WEEKLY_ANCHORS');
  }

  // Verify latest anchor has aligned bars across all 4 symbols
  if (weeklyAnchors.length > 0) {
    const latestAnchor = weeklyAnchors[weeklyAnchors.length - 1];
    for (const symbol of CORE_SYMBOLS) {
      const targetDate = symbol === '0050.TW' ? latestAnchor.twse_trade_date : latestAnchor.week_friday;
      const aligned = findAlignedBar(cleanedSeries[symbol], targetDate, maxLagDays);
      if (!aligned) {
        issues.push(`ALIGNMENT_FAILED_${symbol}_AT_${targetDate}`);
      }
    }
  }

  const passed = issues.length === 0;
  return {
    passed,
    status_code: passed ? 'FRESH_VALID' : 'QUALITY_GATE_FAILED',
    issues,
    quarantine_count: quarantineRecords.length,
    quarantine_records: quarantineRecords,
    cleaned_series: cleanedSeries,
    weekly_anchors: weeklyAnchors
  };
}

/**
 * Pre-Write Safety Gate comparing candidate weekly dataset against existing JSON.
 * Returns { action: 'WRITE' | 'SKIP_UNCHANGED' | 'ABORT', reason: string }.
 */
function validatePreWriteSafetyGate({ existingData, candidateData, qualityGateResult, skipIfUnchanged = false }) {
  if (!qualityGateResult || !qualityGateResult.passed) {
    return {
      action: 'ABORT',
      reason: `QUALITY_GATE_FAILED (${(qualityGateResult?.issues || ['UNKNOWN']).join('; ')})`
    };
  }
  if (!candidateData || !Array.isArray(candidateData.weeks) || candidateData.weeks.length === 0) {
    return { action: 'ABORT', reason: 'EMPTY_CANDIDATE_WEEKS' };
  }

  const latest = candidateData.weeks[candidateData.weeks.length - 1];
  if (
    !latest ||
    typeof latest.week_date !== 'string' ||
    typeof latest.tw_0050_close !== 'number' ||
    !Number.isFinite(latest.tw_0050_close) ||
    typeof latest.ma200 !== 'number' ||
    !Number.isFinite(latest.ma200) ||
    !['GREEN', 'YELLOW', 'RED'].includes(latest.regime_light)
  ) {
    return { action: 'ABORT', reason: 'INVALID_LATEST_WEEK_RECORD' };
  }

  if (existingData && Array.isArray(existingData.weeks) && existingData.weeks.length > 0) {
    const oldLatest = existingData.weeks[existingData.weeks.length - 1];
    if (oldLatest && typeof oldLatest.week_date === 'string') {
      if (latest.week_date < oldLatest.week_date) {
        return {
          action: 'ABORT',
          reason: `DATE_REGRESSION_BLOCKED (${latest.week_date} < ${oldLatest.week_date})`
        };
      }
      if (skipIfUnchanged) {
        const sameLength = existingData.weeks.length === candidateData.weeks.length;
        const sameLatest =
          latest.week_date === oldLatest.week_date &&
          latest.tw_0050_close === oldLatest.tw_0050_close &&
          latest.ewt_close === oldLatest.ewt_close &&
          latest.tnx_close === oldLatest.tnx_close &&
          latest.usdtwd_close === oldLatest.usdtwd_close &&
          latest.ndc_score === oldLatest.ndc_score &&
          latest.ndc_light === oldLatest.ndc_light &&
          latest.score_total === oldLatest.score_total &&
          latest.regime_light === oldLatest.regime_light;
        const sameScorecards =
          sameLength &&
          JSON.stringify(existingData.weeks.map((w) => w.scorecard)) ===
            JSON.stringify(candidateData.weeks.map((w) => w.scorecard));
        if (sameLength && sameLatest && sameScorecards) {
          return {
            action: 'SKIP_UNCHANGED',
            reason: `NO_NEW_WEEK_OR_SCORECARD_CHANGE (latest=${latest.week_date}, light=${latest.regime_light})`
          };
        }
      }
    }
  }

  return { action: 'WRITE', reason: 'VALID_WEEKLY_REGIME_UPDATE' };
}

module.exports = {
  CORE_SYMBOLS,
  shiftDateStr,
  diffCalendarDays,
  resolveTwseWeekAnchorDate,
  buildWeeklyAnchors,
  validateSymbolSeries,
  findAlignedBar,
  runWeeklyQualityGate,
  validatePreWriteSafetyGate
};
