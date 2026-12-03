/**
 * MARKET ENGINE 2.0 — Data Acquisition Layer: Official TWSE TAIEX (TWII) Adapter
 * Source: Taiwan Stock Exchange Official Public Endpoint (MI_5MINS_HIST)
 * URL: https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date=YYYYMMDD&response=json
 * License / Access: Publicly accessible official exchange market statistics (no API key required).
 * Rate Limiting: Polite sequential delay (350ms) between monthly requests.
 */

const crypto = require('crypto');

const SOURCE_ID = 'TWSE_MI_5MINS_HIST_OFFICIAL';
const BASE_URL = 'https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST';
const HEADER_WHITELIST = ['date', 'content-type', 'etag', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-request-id'];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractWhitelistedHeaders(headers) {
  const out = {};
  for (const key of HEADER_WHITELIST) {
    const val = headers.get(key);
    if (val !== null) out[key] = val;
  }
  return out;
}

/**
 * Generates YYYYMM01 strings going back `monthsBack` months from `anchorDate` (inclusive).
 */
function getMonthlyQueryDates(monthsBack = 14, anchorDate = new Date()) {
  const list = [];
  const y = anchorDate.getUTCFullYear();
  const m = anchorDate.getUTCMonth(); // 0-based
  for (let offset = monthsBack - 1; offset >= 0; offset--) {
    const d = new Date(Date.UTC(y, m - offset, 1));
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    list.push(`${yyyy}${mm}01`);
  }
  return list;
}

/**
 * Fetches one month of official TWSE TAIEX daily OHLC records.
 * Preserves raw response text, SHA-256 fingerprint, whitelisted headers, and acquisition timestamp.
 */
async function fetchTwseMonth(dateParam) {
  const url = `${BASE_URL}?date=${dateParam}&response=json`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'MarketEngineV2/0.1 (Taiwan Equity Research)',
      'Accept': 'application/json'
    },
    signal: AbortSignal.timeout(10000)
  });
  const acquiredAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const rawText = await res.text();
  const payloadSha256 = crypto.createHash('sha256').update(rawText, 'utf8').digest('hex');

  if (!res.ok) {
    throw new Error(`TWSE HTTP ${res.status} for date=${dateParam}`);
  }

  const parsed = JSON.parse(rawText);
  return {
    source_id: SOURCE_ID,
    request_url: url,
    date_param: dateParam,
    http_status: res.status,
    data_acquisition_time: acquiredAt,
    response_headers_whitelist: extractWhitelistedHeaders(res.headers),
    payload_sha256: payloadSha256,
    stat: parsed.stat || 'UNKNOWN',
    title: parsed.title || '',
    fields: parsed.fields || [],
    rows: Array.isArray(parsed.data) ? parsed.data : []
  };
}

/**
 * Fetches `monthsBack` months of official TWII history with polite pacing.
 */
async function fetchTwiiRawHistory({ monthsBack = 14, delayMs = 350 } = {}) {
  const dates = getMonthlyQueryDates(monthsBack);
  const batches = [];
  const errors = [];

  for (let i = 0; i < dates.length; i++) {
    const dateParam = dates[i];
    try {
      const batch = await fetchTwseMonth(dateParam);
      batches.push(batch);
    } catch (err) {
      errors.push({ date_param: dateParam, error: err.message });
    }
    if (i < dates.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  return {
    source_id: SOURCE_ID,
    fetched_months: dates.length,
    succeeded_months: batches.length,
    errors,
    batches
  };
}

module.exports = {
  SOURCE_ID,
  BASE_URL,
  getMonthlyQueryDates,
  fetchTwseMonth,
  fetchTwiiRawHistory
};
