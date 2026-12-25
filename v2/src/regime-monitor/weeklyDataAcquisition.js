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
const zlib = require('zlib');

const YAHOO_CHART_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart';
const NDC_DATASET_URL = 'https://data.gov.tw/api/v2/rest/dataset/6099';
const NDC_PUBLISH_DAY_OF_NEXT_MONTH = 27;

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

async function fetchBufferWithRetry(
  url,
  { fetchImpl = fetch, timeoutMs = 15000, maxRetries = 2, retryDelayMs = 500, headers = {} } = {}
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

      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, buffer: buf };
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

/**
 * Zero-dependency ZIP extractor using built-in Node.js zlib (supports stored & deflate).
 */
function extractZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('INVALID_ZIP_BUFFER');
  }
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('ZIP_EOCD_NOT_FOUND');
  }

  const cdCount = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  const entries = [];

  for (let i = 0; i < cdCount; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? comp : zlib.inflateRawSync(comp);
    entries.push({ name, data });
  }

  return entries;
}

/**
 * Computes official NDC publication date for data month YYYY-MM.
 * NDC releases month M's signal on the 27th of month M+1 (zero-lookahead alignment).
 */
function computeNdcPublishedDate(year, month) {
  let pubYear = year;
  let pubMonth = month + 1;
  if (pubMonth > 12) {
    pubMonth = 1;
    pubYear += 1;
  }
  return `${pubYear}-${String(pubMonth).padStart(2, '0')}-${String(NDC_PUBLISH_DAY_OF_NEXT_MONTH).padStart(2, '0')}`;
}

function deriveNdcLightFromScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  if (score >= 38) return '紅';
  if (score >= 32) return '黃紅';
  if (score >= 23) return '綠';
  if (score >= 17) return '黃藍';
  return '藍';
}

function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

/**
 * Pure parser for NDC `景氣指標與燈號.csv` (from data.gov.tw dataset 6099).
 */
function parseNdcIndicatorsCsv(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('NDC_CSV_EMPTY');
  }

  const header = parseCsvLine(lines[0]);
  const dateIdx = header.findIndex((h) => h.toLowerCase() === 'date' || h.includes('日期') || h.includes('年月'));
  const scoreIdx = header.findIndex((h) => h.includes('景氣對策信號綜合分數') || h.includes('綜合判斷分數'));
  const lightIdx = header.findIndex((h) => h === '景氣對策信號' || (h.includes('景氣對策信號') && !h.includes('分數')));

  if (dateIdx < 0 || scoreIdx < 0) {
    throw new Error('NDC_CSV_MISSING_REQUIRED_COLUMNS');
  }

  const byMonth = new Map();
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const rawDate = (cols[dateIdx] || '').trim();
    const m = rawDate.match(/^(\d{4})[-/]?(\d{2})$/);
    if (!m) continue;
    const year = Number(m[1]);
    const month = Number(m[2]);
    if (month < 1 || month > 12) continue;

    const score = parsePositiveNumber(cols[scoreIdx]);
    if (score === null) continue;

    const dataMonth = `${year}-${String(month).padStart(2, '0')}`;
    const rawLight = lightIdx >= 0 ? (cols[lightIdx] || '').trim() : '';
    const ndcLight = rawLight || deriveNdcLightFromScore(score);

    byMonth.set(dataMonth, {
      data_month: dataMonth,
      published_date: computeNdcPublishedDate(year, month),
      ndc_score: Number(score.toFixed(2)),
      ndc_light: ndcLight
    });
  }

  const observations = [...byMonth.values()].sort((a, b) => (a.data_month < b.data_month ? -1 : 1));
  if (observations.length === 0) {
    throw new Error('NDC_CSV_NO_VALID_ROWS');
  }
  return observations;
}

/**
 * Fetches official NDC Economic Signal history via data.gov.tw dataset 6099.
 * Never throws on outage/timeout; returns { ok: false, error } so pipeline can safely fall back.
 */
async function fetchNdcSignalHistory({
  datasetUrl = NDC_DATASET_URL,
  fetchImpl = fetch,
  now = new Date(),
  timeoutMs = 15000,
  maxRetries = 2,
  retryDelayMs = 500
} = {}) {
  const fetchedAt = now.toISOString();
  try {
    const metaRes = await fetchTextWithRetry(datasetUrl, {
      fetchImpl,
      timeoutMs,
      maxRetries,
      retryDelayMs
    });
    const metaJson = JSON.parse(metaRes.text);
    const distributions = metaJson?.result?.distribution || [];
    const targetDist = distributions.find((d) => d && typeof d.resourceDownloadUrl === 'string' && d.resourceDownloadUrl);
    if (!targetDist) {
      throw new Error('NDC_DATASET_DOWNLOAD_URL_MISSING');
    }

    const downloadUrl = targetDist.resourceDownloadUrl;
    const fmt = String(targetDist.resourceFormat || '').toUpperCase();
    const { buffer } = await fetchBufferWithRetry(downloadUrl, {
      fetchImpl,
      timeoutMs,
      maxRetries,
      retryDelayMs
    });

    let csvText = null;
    if (fmt.includes('ZIP') || (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50)) {
      const entries = extractZipEntries(buffer);
      const targetEntry = entries.find(
        (e) => e.name.includes('景氣指標與燈號') && !e.name.startsWith('schema-') && e.name.endsWith('.csv')
      );
      if (!targetEntry) {
        throw new Error('NDC_ZIP_CSV_ENTRY_NOT_FOUND');
      }
      csvText = targetEntry.data.toString('utf8');
    } else {
      csvText = buffer.toString('utf8');
    }

    const observations = parseNdcIndicatorsCsv(csvText);
    const latest = observations[observations.length - 1];

    return {
      ok: true,
      status: 'FRESH',
      provider: 'DATA_GOV_TW_DATASET_6099',
      dataset_id: 6099,
      download_url: downloadUrl,
      observations,
      observation_count: observations.length,
      latest_month: latest.data_month,
      latest_published_date: latest.published_date,
      latest_score: latest.ndc_score,
      latest_light: latest.ndc_light,
      fetched_at: fetchedAt,
      raw_sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      error: null
    };
  } catch (err) {
    return {
      ok: false,
      status: 'FETCH_FAILED_FALLBACK_REQUIRED',
      provider: 'DATA_GOV_TW_DATASET_6099',
      dataset_id: 6099,
      download_url: null,
      observations: [],
      observation_count: 0,
      latest_month: null,
      latest_published_date: null,
      latest_score: null,
      latest_light: null,
      fetched_at: fetchedAt,
      raw_sha256: null,
      error: err.message || 'NDC_FETCH_FAILED'
    };
  }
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
  const [symbolResults, ndcResult] = await Promise.all([
    Promise.all(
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
    ),
    fetchNdcSignalHistory({
      fetchImpl,
      now,
      timeoutMs: Math.max(timeoutMs, 15000),
      maxRetries,
      retryDelayMs
    })
  ]);

  const bySymbol = {};
  for (const r of symbolResults) {
    bySymbol[r.symbol] = r;
  }

  return {
    schema_version: 'weekly-regime-raw-v1.0.0',
    acquired_at: now.toISOString(),
    range,
    symbols: bySymbol,
    ndc: ndcResult,
    manual_overrides: resolveManualOverrides(thresholdConfig, runtimeOverrides)
  };
}

module.exports = {
  YAHOO_CHART_BASE,
  NDC_DATASET_URL,
  SYMBOL_SPECS,
  sha256Hex,
  formatZonedParts,
  formatNyParts,
  parsePositiveNumber,
  fetchTextWithRetry,
  fetchBufferWithRetry,
  extractZipEntries,
  computeNdcPublishedDate,
  deriveNdcLightFromScore,
  parseNdcIndicatorsCsv,
  fetchNdcSignalHistory,
  buildYahooChartUrl,
  parseYahooDailyChartPayload,
  fetchSymbolDailyHistory,
  resolveManualOverrides,
  acquireWeeklyRegimeInputs
};
