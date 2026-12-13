/**
 * MARKET ENGINE 2.0 — Phase 1.3 Opportunity Inputs Acquisition
 * Acquires:
 * 1. TSM previous completed US trading day close, prev_close, change_pct, and America/New_York trade_date
 *    via Yahoo Finance v8 Chart API (same endpoint pattern proven in 1.0, with strict timeout/retry/bar-completion guard).
 * 2. Core ETF (internal ticker 0050) latest two valid TW trading day closes & official trade_date
 *    via TWSE Official STOCK_DAY API (same official TWSE domain & ROC date format as twseAcquisition.js).
 *
 * Guarantees:
 * - Never fabricates missing prices or dates; degrades honestly on timeout, HTTP 429, malformed payload, or missing bars.
 * - Never uses an uncompleted intraday US daily bar.
 * - Preserves provider, trade_date, close, prev_close, fetched_at, and raw payload SHA-256 for auditability.
 */

const crypto = require('crypto');

const TSM_CHART_URL = 'https://query1.finance.yahoo.com/v8/finance/chart/TSM?range=15d&interval=1d';
const TWSE_STOCK_DAY_BASE = 'https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY';
const INTERNAL_CORE_ETF_CODE = '0050';

function sha256Hex(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function formatNyParts(dateObj) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const parts = {};
  fmt.formatToParts(dateObj).forEach((p) => {
    if (p.type !== 'literal') parts[p.type] = p.value;
  });
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutesOfDay: Number(parts.hour) * 60 + Number(parts.minute)
  };
}

function formatTaipeiYearMonth(dateObj, monthOffset = 0) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit'
  });
  const parts = {};
  fmt.formatToParts(dateObj).forEach((p) => {
    if (p.type !== 'literal') parts[p.type] = p.value;
  });
  let year = Number(parts.year);
  let month = Number(parts.month) + monthOffset;
  while (month <= 0) {
    month += 12;
    year -= 1;
  }
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  return `${year}${String(month).padStart(2, '0')}01`;
}

function parseRocDate(rocStr) {
  if (typeof rocStr !== 'string') return null;
  const m = rocStr.trim().match(/^(\d{2,3})\/(\d{2})\/(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]) + 1911;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

function parsePositiveNumber(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').trim();
    if (!cleaned || cleaned === '--' || cleaned === 'X') return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

async function fetchTextWithRetry(url, { fetchImpl = fetch, timeoutMs = 10000, maxRetries = 2, retryDelayMs = 400, headers = {} } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (MarketEngine2/1.3)', ...headers },
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP_${res.status}`);
        lastError.httpStatus = res.status;
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        const err = new Error(`HTTP_${res.status}`);
        err.httpStatus = res.status;
        throw err;
      }

      const text = await res.text();
      return { status: res.status, text };
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err && (err.name === 'AbortError' || String(err.message).includes('abort'));
      lastError = isAbort ? Object.assign(new Error('REQUEST_TIMEOUT'), { code: 'TIMEOUT' }) : err;
      const retryable = isAbort || lastError.httpStatus === 429 || (lastError.httpStatus >= 500) || !lastError.httpStatus;
      if (retryable && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError || new Error('FETCH_FAILED');
}

/**
 * Pure parser for Yahoo Finance v8 chart JSON (TSM).
 * Excludes any uncompleted intraday US bar (when bar NY date === now NY date and NY time < 16:15).
 */
function parseTsmChartPayload(rawText, { now = new Date() } = {}) {
  let json;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw Object.assign(new Error('MALFORMED_JSON'), { code: 'MALFORMED_JSON' });
  }

  const result = json && json.chart && Array.isArray(json.chart.result) ? json.chart.result[0] : null;
  if (!result || !Array.isArray(result.timestamp) || !result.indicators || !Array.isArray(result.indicators.quote)) {
    throw Object.assign(new Error('INVALID_CHART_SCHEMA'), { code: 'INVALID_SCHEMA' });
  }

  const timestamps = result.timestamp;
  const closes = result.indicators.quote[0]?.close || [];
  const nowNy = formatNyParts(now);
  const US_CLOSE_CUTOFF_MINUTES = 16 * 60 + 15; // 16:15 America/New_York

  const byDate = new Map();
  for (let i = 0; i < timestamps.length; i++) {
    const tsSec = timestamps[i];
    const closeVal = parsePositiveNumber(closes[i]);
    if (typeof tsSec !== 'number' || !Number.isFinite(tsSec) || closeVal === null) continue;

    const barNy = formatNyParts(new Date(tsSec * 1000));
    // Exclude future or uncompleted current US trading day bar
    if (barNy.date > nowNy.date) continue;
    if (barNy.date === nowNy.date && nowNy.minutesOfDay < US_CLOSE_CUTOFF_MINUTES) continue;

    byDate.set(barNy.date, Number(closeVal.toFixed(4)));
  }

  const completedBars = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([trade_date, close]) => ({ trade_date, close }));

  if (completedBars.length < 2) {
    throw Object.assign(new Error('INSUFFICIENT_COMPLETED_US_BARS'), { code: 'INSUFFICIENT_DATA' });
  }

  const prevBar = completedBars[completedBars.length - 2];
  const latestBar = completedBars[completedBars.length - 1];
  const changePct = Number((((latestBar.close - prevBar.close) / prevBar.close) * 100).toFixed(4));

  return {
    trade_date: latestBar.trade_date,
    prev_trade_date: prevBar.trade_date,
    close: latestBar.close,
    prev_close: prevBar.close,
    change_pct: changePct,
    exchange_timezone: result.meta?.exchangeTimezoneName || 'America/New_York'
  };
}

/**
 * Pure parser for TWSE Official STOCK_DAY JSON (core ETF).
 */
function parseTwseStockDayPayload(rawText) {
  let json;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw Object.assign(new Error('MALFORMED_JSON'), { code: 'MALFORMED_JSON' });
  }

  if (!json || json.stat !== 'OK' || !Array.isArray(json.data)) {
    throw Object.assign(new Error(`TWSE_STAT_NOT_OK:${json?.stat || 'UNKNOWN'}`), { code: 'INVALID_STAT' });
  }

  const rows = [];
  for (const row of json.data) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const tradeDate = parseRocDate(row[0]);
    const closeVal = parsePositiveNumber(row[6]);
    if (!tradeDate || closeVal === null) continue;
    rows.push({ trade_date: tradeDate, close: Number(closeVal.toFixed(2)) });
  }
  return rows;
}

async function fetchTsmDailyClose({
  fetchImpl = fetch,
  now = new Date(),
  timeoutMs = 10000,
  maxRetries = 2,
  retryDelayMs = 400
} = {}) {
  const fetchedAt = now.toISOString();
  try {
    const { text } = await fetchTextWithRetry(TSM_CHART_URL, { fetchImpl, timeoutMs, maxRetries, retryDelayMs });
    const parsed = parseTsmChartPayload(text, { now });
    return {
      ok: true,
      status: 'FRESH',
      provider: 'YAHOO_FINANCE_CHART_V8',
      timezone: parsed.exchange_timezone,
      trade_date: parsed.trade_date,
      prev_trade_date: parsed.prev_trade_date,
      close: parsed.close,
      prev_close: parsed.prev_close,
      change_pct: parsed.change_pct,
      fetched_at: fetchedAt,
      raw_sha256: sha256Hex(text),
      error: null
    };
  } catch (err) {
    return {
      ok: false,
      status: 'UNAVAILABLE',
      provider: 'YAHOO_FINANCE_CHART_V8',
      timezone: 'America/New_York',
      trade_date: null,
      prev_trade_date: null,
      close: null,
      prev_close: null,
      change_pct: null,
      fetched_at: fetchedAt,
      raw_sha256: null,
      error: err.message || 'TSM_FETCH_FAILED'
    };
  }
}

async function fetchCoreEtfDailyClose({
  fetchImpl = fetch,
  now = new Date(),
  timeoutMs = 10000,
  maxRetries = 2,
  retryDelayMs = 400
} = {}) {
  const fetchedAt = now.toISOString();
  try {
    const curMonthParam = formatTaipeiYearMonth(now, 0);
    const curUrl = `${TWSE_STOCK_DAY_BASE}?date=${curMonthParam}&stockNo=${INTERNAL_CORE_ETF_CODE}&response=json`;
    const rawParts = [];
    const byDate = new Map();

    try {
      const resCur = await fetchTextWithRetry(curUrl, { fetchImpl, timeoutMs, maxRetries, retryDelayMs });
      rawParts.push(resCur.text);
      parseTwseStockDayPayload(resCur.text).forEach((r) => byDate.set(r.trade_date, r.close));
    } catch (curErr) {
      // If current month has no trading days yet (e.g., 1st of month / holiday), fall back to previous month
      if (!String(curErr.message).startsWith('TWSE_STAT_NOT_OK')) {
        throw curErr;
      }
    }

    if (byDate.size < 2) {
      const prevMonthParam = formatTaipeiYearMonth(now, -1);
      const prevUrl = `${TWSE_STOCK_DAY_BASE}?date=${prevMonthParam}&stockNo=${INTERNAL_CORE_ETF_CODE}&response=json`;
      const resPrev = await fetchTextWithRetry(prevUrl, { fetchImpl, timeoutMs, maxRetries, retryDelayMs });
      rawParts.push(resPrev.text);
      parseTwseStockDayPayload(resPrev.text).forEach((r) => byDate.set(r.trade_date, r.close));
    }

    const sorted = [...byDate.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([trade_date, close]) => ({ trade_date, close }));

    if (sorted.length < 1) {
      throw new Error('INSUFFICIENT_TWSE_CORE_ETF_ROWS');
    }

    const latestRow = sorted[sorted.length - 1];
    const prevRow = sorted.length >= 2 ? sorted[sorted.length - 2] : null;
    const changePct = prevRow ? Number((((latestRow.close - prevRow.close) / prevRow.close) * 100).toFixed(4)) : null;

    return {
      ok: true,
      status: 'FRESH',
      provider: 'TWSE_STOCK_DAY_OFFICIAL',
      timezone: 'Asia/Taipei',
      trade_date: latestRow.trade_date,
      prev_trade_date: prevRow ? prevRow.trade_date : null,
      close: latestRow.close,
      prev_close: prevRow ? prevRow.close : null,
      change_pct: changePct,
      fetched_at: fetchedAt,
      raw_sha256: sha256Hex(rawParts.join('\n')),
      error: null
    };
  } catch (err) {
    return {
      ok: false,
      status: 'UNAVAILABLE',
      provider: 'TWSE_STOCK_DAY_OFFICIAL',
      timezone: 'Asia/Taipei',
      trade_date: null,
      prev_trade_date: null,
      close: null,
      prev_close: null,
      change_pct: null,
      fetched_at: fetchedAt,
      raw_sha256: null,
      error: err.message || 'CORE_ETF_FETCH_FAILED'
    };
  }
}

async function acquireOpportunityInputs(options = {}) {
  const now = options.now || new Date();
  const [tsm, coreEtf] = await Promise.all([
    fetchTsmDailyClose(options),
    fetchCoreEtfDailyClose(options)
  ]);

  return {
    schema_version: 'opportunity-inputs-v1.0.0',
    acquired_at: now.toISOString(),
    tsm,
    core_etf: coreEtf
  };
}

module.exports = {
  TSM_CHART_URL,
  TWSE_STOCK_DAY_BASE,
  parseRocDate,
  parseTsmChartPayload,
  parseTwseStockDayPayload,
  fetchTsmDailyClose,
  fetchCoreEtfDailyClose,
  acquireOpportunityInputs
};
