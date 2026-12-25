/**
 * MARKET ENGINE 2.0 — Phase 1 Weekly Regime Monitor Data Acquisition
 *
 * Reuses the proven Yahoo Finance v8 Chart API acquisition pattern from
 * v2/src/briefing/opportunityInputs.js (timeout, retry, America/New_York
 * bar-completion guard, SHA-256 raw payload audit, honest degradation).
 *
 * Acquires at least 260 trading days of daily closes for:
 * - 0050.TW  (Taiwan core ETF, Asia/Taipei close cutoff 13:45)
 * - EWT      (iShares MSCI Taiwan ETF, America/New_York close cutoff 16:15)
 * - ^TNX     (US 10Y Treasury Yield, America/New_York close cutoff 16:15)
 * - USDTWD=X (USD/TWD FX rate, America/New_York FX cutoff 17:00)
 *
 * Manual macro/valuation inputs (`ndc_score`, `pe_pr`) default to null or
 * config overrides and NEVER abort the pipeline when absent.
 */

const crypto = require('crypto');

const YAHOO_CHART_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart';

const SYMBOL_SPECS = Object.freeze({
  '0050.TW': {
    key: 'tw_core_etf',
    symbol: '0050.TW',
    timezone: 'Asia/Taipei',
    closeCutoffMinutes: 13 * 60 + 45, // 13:45 Asia/Taipei
    decimals: 2
  },
  EWT: {
    key: 'us_tw_etf',
    symbol: 'EWT',
    timezone: 'America/New_York',
    closeCutoffMinutes: 16 * 60 + 15, // 16:15 America/New_York
    decimals: 4
  },
  '^TNX': {
    key: 'us_10y_yield',
    symbol: '^TNX',
    timezone: 'America/New_York',
    closeCutoffMinutes: 16 * 60 + 15, // 16:15 America/New_York
    decimals: 4
  },
  'USDTWD=X': {
    key: 'usd_twd_fx',
    symbol: 'USDTWD=X',
    timezone: 'America/New_York',
    closeCutoffMinutes: 17 * 60, // 17:00 America/New_York FX close
    decimals: 4
  }
});

function sha256Hex(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function formatZonedParts(dateObj, timeZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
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
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutesOfDay: hour * 60 + minute
  };
}

function formatNyParts(dateObj) {
  return formatZonedParts(dateObj, 'America/New_York');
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

async function fetchTextWithRetry(
  url,
  { fetchImpl = fetch, timeoutMs = 12000, maxRetries = 2, retryDelayMs = 500, headers = {} } = {}
) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (MarketEngine2/Phase1-RegimeMonitor)', ...headers },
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
      const retryable =
        isAbort || lastError.httpStatus === 429 || lastError.httpStatus >= 500 || !lastError.httpStatus;
      if (retryable && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError || new Error('FETCH_FAILED');
}

function buildYahooChartUrl(symbol, range = '2y', interval = '1d') {
  return `${YAHOO_CHART_BASE}/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
}

/**
 * Pure parser for Yahoo Finance v8 daily chart payload with timezone bar-completion guard.
 * Excludes any future bar or uncompleted current trading day bar.
 */
function parseYahooDailyChartPayload(rawText, { symbol, now = new Date() } = {}) {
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

  const spec = SYMBOL_SPECS[symbol] || {
    timezone: result.meta?.exchangeTimezoneName || 'America/New_York',
    closeCutoffMinutes: 16 * 60 + 15,
    decimals: 4
  };

  const tz = spec.timezone;
  const nowParts = formatZonedParts(now, tz);
  const timestamps = result.timestamp;
  const closes = result.indicators.quote[0]?.close || [];

  const byDate = new Map();
  let droppedIncompleteBars = 0;

  for (let i = 0; i < timestamps.length; i++) {
    const tsSec = timestamps[i];
    const closeVal = parsePositiveNumber(closes[i]);
    if (typeof tsSec !== 'number' || !Number.isFinite(tsSec) || closeVal === null) continue;

    const barParts = formatZonedParts(new Date(tsSec * 1000), tz);
    if (barParts.date > nowParts.date) {
      droppedIncompleteBars++;
      continue;
    }
    if (barParts.date === nowParts.date && nowParts.minutesOfDay < spec.closeCutoffMinutes) {
      droppedIncompleteBars++;
      continue;
    }

    byDate.set(barParts.date, Number(closeVal.toFixed(spec.decimals)));
  }

  const bars = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([trade_date, close]) => ({ trade_date, close }));

  return {
    symbol,
    timezone: tz,
    exchange_timezone_reported: result.meta?.exchangeTimezoneName || null,
    currency: result.meta?.currency || null,
    bars,
    dropped_incomplete_bars: droppedIncompleteBars
  };
}

async function fetchSymbolDailyHistory(
  symbol,
  {
    range = '2y',
    fetchImpl = fetch,
    now = new Date(),
    timeoutMs = 12000,
    maxRetries = 2,
    retryDelayMs = 500
  } = {}
) {
  const fetchedAt = now.toISOString();
  const url = buildYahooChartUrl(symbol, range, '1d');
  try {
    const { text } = await fetchTextWithRetry(url, { fetchImpl, timeoutMs, maxRetries, retryDelayMs });
    const parsed = parseYahooDailyChartPayload(text, { symbol, now });
    return {
      ok: true,
      symbol,
      provider: 'YAHOO_FINANCE_CHART_V8',
      range,
      timezone: parsed.timezone,
      currency: parsed.currency,
      bars: parsed.bars,
      bar_count: parsed.bars.length,
      latest_date: parsed.bars.length > 0 ? parsed.bars[parsed.bars.length - 1].trade_date : null,
      dropped_incomplete_bars: parsed.dropped_incomplete_bars,
      fetched_at: fetchedAt,
      raw_sha256: sha256Hex(text),
      error: null
    };
  } catch (err) {
    return {
      ok: false,
      symbol,
      provider: 'YAHOO_FINANCE_CHART_V8',
      range,
      timezone: SYMBOL_SPECS[symbol]?.timezone || 'America/New_York',
      currency: null,
      bars: [],
      bar_count: 0,
      latest_date: null,
      dropped_incomplete_bars: 0,
      fetched_at: fetchedAt,
      raw_sha256: null,
      error: err.message || 'SYMBOL_FETCH_FAILED'
    };
  }
}

function resolveManualOverrides(thresholdConfig = {}, runtimeOverrides = {}) {
  const cfg = (thresholdConfig && thresholdConfig.manual_overrides) || {};
  const ndcRaw = runtimeOverrides.ndc_score !== undefined ? runtimeOverrides.ndc_score : cfg.ndc_score;
  const peRaw = runtimeOverrides.pe_pr !== undefined ? runtimeOverrides.pe_pr : cfg.pe_pr;

  const ndcScore = typeof ndcRaw === 'number' && Number.isFinite(ndcRaw) ? ndcRaw : null;
  const pePr = typeof peRaw === 'number' && Number.isFinite(peRaw) ? peRaw : null;

  return {
    ndc_score: ndcScore,
    ndc_score_as_of: runtimeOverrides.ndc_score_as_of ?? cfg.ndc_score_as_of ?? null,
    pe_pr: pePr,
    pe_pr_as_of: runtimeOverrides.pe_pr_as_of ?? cfg.pe_pr_as_of ?? null
  };
}

async function acquireWeeklyRegimeInputs({
  range = '2y',
  thresholdConfig = {},
  runtimeOverrides = {},
  fetchImpl = fetch,
  now = new Date(),
  timeoutMs = 12000,
  maxRetries = 2,
  retryDelayMs = 500
} = {}) {
  const symbols = Object.keys(SYMBOL_SPECS);
  const results = await Promise.all(
    symbols.map((symbol) =>
      fetchSymbolDailyHistory(symbol, {
        range,
        fetchImpl,
        now,
        timeoutMs,
        maxRetries,
        retryDelayMs
      })
    )
  );

  const bySymbol = {};
  for (const r of results) {
    bySymbol[r.symbol] = r;
  }

  return {
    schema_version: 'weekly-regime-raw-v1.0.0',
    acquired_at: now.toISOString(),
    range,
    symbols: bySymbol,
    manual_overrides: resolveManualOverrides(thresholdConfig, runtimeOverrides)
  };
}

module.exports = {
  YAHOO_CHART_BASE,
  SYMBOL_SPECS,
  sha256Hex,
  formatZonedParts,
  formatNyParts,
  parsePositiveNumber,
  fetchTextWithRetry,
  buildYahooChartUrl,
  parseYahooDailyChartPayload,
  fetchSymbolDailyHistory,
  resolveManualOverrides,
  acquireWeeklyRegimeInputs
};
