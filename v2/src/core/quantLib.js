/**
 * MARKET ENGINE 2.0 — Versioned Pure-Function Quantitative Package (quant-lib-v0.1.0)
 * Stateless, deterministic, zero I/O. Reusable independently by Operational & Research pipelines.
 */

const CALC_VERSION = 'quant-lib-v0.1.0';

function computeSMA(values, windowSize) {
  if (!Array.isArray(values) || values.length < windowSize || windowSize <= 0) {
    return null;
  }
  const slice = values.slice(values.length - windowSize);
  let sum = 0;
  for (const v of slice) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    sum += v;
  }
  return sum / windowSize;
}

function computeDist(closeValue, maValue) {
  if (
    typeof closeValue !== 'number' || !Number.isFinite(closeValue) ||
    typeof maValue !== 'number' || !Number.isFinite(maValue) || maValue <= 0
  ) {
    return null;
  }
  return (closeValue - maValue) / maValue;
}

/**
 * Computes empirical percentile rank of targetValue within finiteValues in [0, 1].
 */
function computePercentileRank(series, targetValue) {
  const valid = series.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0 || typeof targetValue !== 'number' || !Number.isFinite(targetValue)) {
    return null;
  }
  let countLessOrEqual = 0;
  for (const v of valid) {
    if (v <= targetValue) countLessOrEqual++;
  }
  return countLessOrEqual / valid.length;
}

/**
 * Computes TWII QuantitativeIndicators conforming to DATA_CONTRACT.md (Draft 1.1).
 * @param {Array} normalizedSeries - Chronologically sorted ascending NormalizedMarketData records
 * @param {Object} options - { shortWindow: 60, longWindow: 240, dataVersion: 'data-v1.0.0' }
 */
function computeTWIIIndicators(normalizedSeries, options = {}) {
  const shortWindow = options.shortWindow || 60;
  const longWindow = options.longWindow || 240;
  const dataVersion = options.dataVersion || 'data-v1.0.0';

  if (!Array.isArray(normalizedSeries) || normalizedSeries.length === 0) {
    return null;
  }

  const closes = normalizedSeries.map((r) => r.close_value);
  const latest = normalizedSeries[normalizedSeries.length - 1];
  const prev = normalizedSeries.length >= 2 ? normalizedSeries[normalizedSeries.length - 2] : null;

  const maShort = computeSMA(closes, shortWindow);
  const maLong = computeSMA(closes, longWindow);
  const distShort = computeDist(latest.close_value, maShort);
  const distLong = computeDist(latest.close_value, maLong);

  // Rolling dist_short series over available history for empirical percentile rank
  const distShortHistory = [];
  for (let i = shortWindow - 1; i < closes.length; i++) {
    const subCloses = closes.slice(i - shortWindow + 1, i + 1);
    const ma = computeSMA(subCloses, shortWindow);
    const d = computeDist(closes[i], ma);
    if (d !== null) distShortHistory.push(d);
  }
  const historicalPercentile = computePercentileRank(distShortHistory, distShort);

  const dailyChangeRatio =
    prev && prev.close_value > 0
      ? (latest.close_value - prev.close_value) / prev.close_value
      : null;

  // Build recent 30-day chart points with real MA60 & MA240
  const chartCount = Math.min(30, normalizedSeries.length);
  const chartPoints = [];
  for (let idx = normalizedSeries.length - chartCount; idx < normalizedSeries.length; idx++) {
    const rec = normalizedSeries[idx];
    const sliceUpTo = closes.slice(0, idx + 1);
    chartPoints.push({
      date: rec.observation_date.slice(5),
      full_date: rec.observation_date,
      close: rec.close_value,
      ma_short: computeSMA(sliceUpTo, shortWindow),
      ma_long: computeSMA(sliceUpTo, longWindow)
    });
  }

  const dateCompact = latest.observation_date.replace(/-/g, '');
  return {
    indicator_snapshot_id: `ind_TWII_${dateCompact}_q010`,
    instrument_id: 'TWII',
    as_of_time: latest.data_publication_time,
    system_processing_time: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    calc_version: CALC_VERSION,
    data_version: dataVersion,
    daily_change_ratio: dailyChangeRatio,
    metrics: {
      ma_short_window_days: shortWindow,
      ma_long_window_days: longWindow,
      ma_short: maShort,
      ma_long: maLong,
      dist_short: distShort,
      dist_long: distLong,
      historical_percentile: historicalPercentile
    },
    window_sample_count: normalizedSeries.length,
    percentile_sample_count: distShortHistory.length,
    is_authoritative: true,
    chart_points: chartPoints
  };
}

module.exports = {
  CALC_VERSION,
  computeSMA,
  computeDist,
  computePercentileRank,
  computeTWIIIndicators
};
