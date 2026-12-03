/**
 * MARKET ENGINE 2.0 — Data Management Layer: Quality Gate & Normalization (TWII)
 * Enforces:
 * - Zero bypass into Normalized Fact Base: invalid rows go strictly to quarantine_records.
 * - ROC date -> ISO YYYY-MM-DD + explicit +08:00 timezone timestamps.
 * - Deterministic staleness_seconds calculation per DATA_CONTRACT.md (Draft 1.1).
 */

const { evaluateFreshnessAgainstCalendar } = require('../core/twseCalendar');

const DATA_VERSION = 'data-v1.0.0';

function parseRocDateToIso(rocDateStr) {
  if (typeof rocDateStr !== 'string') return null;
  const m = rocDateStr.trim().match(/^(\d{2,3})\/(\d{2})\/(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]) + 1911;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const testDate = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(testDate.getTime()) || testDate.toISOString().slice(0, 10) !== iso) {
    return null;
  }
  return iso;
}

function parseNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Passes raw TWSE monthly batches through Quality Gate -> produces:
 * - raw_observations (MarketObservation[])
 * - normalized_series (NormalizedMarketData[], deduplicated & sorted ascending)
 * - quarantine_records (rejected malformed rows)
 * - quality_status (DataQualityStatus)
 */
function runTwiiQualityGate(rawArchive, options = {}) {
  const checkedAt = options.checkedAt || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const rawObservations = [];
  const normalizedByDate = new Map();
  const quarantineRecords = [];
  const failedGuards = [];

  if (!rawArchive || !Array.isArray(rawArchive.batches) || rawArchive.batches.length === 0) {
    return {
      raw_observations: [],
      normalized_series: [],
      quarantine_records: [],
      quality_status: {
        quality_check_id: `dq_TWII_${checkedAt.slice(0, 10).replace(/-/g, '')}_err`,
        instrument_id: 'TWII',
        checked_at: checkedAt,
        status_code: 'SOURCE_OUTAGE',
        latest_valid_observation_time: null,
        staleness_seconds: null,
        failed_guards: ['UPSTREAM_NO_BATCHES'],
        degradation_action: 'ABORT_REPORT'
      }
    };
  }

  for (const batch of rawArchive.batches) {
    if (batch.stat !== 'OK' || !Array.isArray(batch.rows)) {
      quarantineRecords.push({
        reason: `BATCH_STAT_${batch.stat}`,
        date_param: batch.date_param
      });
      continue;
    }

    for (const row of batch.rows) {
      const isoDate = parseRocDateToIso(row[0]);
      const open = parseNumber(row[1]);
      const high = parseNumber(row[2]);
      const low = parseNumber(row[3]);
      const close = parseNumber(row[4]);

      if (!isoDate || open === null || high === null || low === null || close === null) {
        quarantineRecords.push({ reason: 'NULL_OR_MALFORMED_FIELD', raw_row: row });
        continue;
      }

      if (open <= 0 || high <= 0 || low <= 0 || close <= 0 || high < low || close > high || close < low) {
        quarantineRecords.push({ reason: 'OHLC_SANITY_VIOLATION', observation_date: isoDate, raw_row: row });
        continue;
      }

      const marketObsTime = `${isoDate}T13:30:00+08:00`;
      const dataPubTime = `${isoDate}T14:30:00+08:00`;
      const dateCompact = isoDate.replace(/-/g, '');
      const obsId = `obs_${dateCompact}_TWII_r0_${batch.payload_sha256.slice(0, 8)}`;

      rawObservations.push({
        observation_id: obsId,
        source_id: batch.source_id,
        instrument_id: 'TWII',
        observation_date: isoDate,
        market_observation_time: marketObsTime,
        data_publication_time: dataPubTime,
        revision_seq: 0,
        revision_publication_time: dataPubTime,
        data_acquisition_time: batch.data_acquisition_time,
        raw_value: close,
        raw_fields: { open, high, low, close },
        currency: null,
        unit: 'POINTS',
        response_headers_whitelist: batch.response_headers_whitelist,
        payload_sha256: batch.payload_sha256
      });

      normalizedByDate.set(isoDate, {
        record_id: `norm_TWII_${dateCompact}_v1`,
        instrument_id: 'TWII',
        asset_class: 'EQUITY_INDEX',
        observation_date: isoDate,
        native_frequency: 'DAILY',
        market_observation_time: marketObsTime,
        data_publication_time: dataPubTime,
        system_processing_time: checkedAt,
        close_value: close,
        ohlc: { open, high, low, close },
        total_return_index: null,
        volume: null,
        data_quality_status: 'FRESH_VALID',
        data_version: DATA_VERSION,
        source_observation_id: obsId
      });
    }
  }

  const normalizedSeries = [...normalizedByDate.values()].sort((a, b) =>
    a.observation_date.localeCompare(b.observation_date)
  );

  if (normalizedSeries.length === 0) {
    return {
      raw_observations: rawObservations,
      normalized_series: [],
      quarantine_records: quarantineRecords,
      quality_status: {
        quality_check_id: `dq_TWII_${checkedAt.slice(0, 10).replace(/-/g, '')}_missing`,
        instrument_id: 'TWII',
        checked_at: checkedAt,
        status_code: 'MISSING',
        latest_valid_observation_time: null,
        staleness_seconds: null,
        failed_guards: ['NO_VALID_RECORDS'],
        degradation_action: 'ABORT_REPORT'
      }
    };
  }

  const latest = normalizedSeries[normalizedSeries.length - 1];
  const stalenessSeconds = Math.max(
    0,
    Math.floor((Date.parse(checkedAt) - Date.parse(latest.market_observation_time)) / 1000)
  );

  const calendarEval = evaluateFreshnessAgainstCalendar(latest.observation_date, checkedAt, {
    holidays: options.holidays,
    closePublishMinutes: options.closePublishMinutes,
    closeDeadlineMinutes: options.closeDeadlineMinutes
  });

  const statusCode = calendarEval.status_code;
  let degradationAction = 'NONE';
  if (statusCode === 'STALE_DATA') {
    degradationAction = 'SUSPEND_STRATEGY_SIGNALS';
    failedGuards.push('CLOSING_FRESHNESS_GUARD');
  } else if (statusCode === 'PENDING_CLOSE_UPDATE') {
    degradationAction = 'SUSPEND_STRATEGY_SIGNALS';
    failedGuards.push('PENDING_TODAY_CLOSE_PUBLICATION');
  } else if (statusCode === 'CALENDAR_COVERAGE_UNKNOWN') {
    degradationAction = 'SUSPEND_STRATEGY_SIGNALS';
    failedGuards.push('CALENDAR_OUT_OF_COVERAGE');
  }

  if (rawArchive.errors && rawArchive.errors.length > 0) {
    failedGuards.push(`PARTIAL_FETCH_ERRORS_${rawArchive.errors.length}`);
  }

  return {
    raw_observations: rawObservations,
    normalized_series: normalizedSeries,
    quarantine_records: quarantineRecords,
    quality_status: {
      quality_check_id: `dq_TWII_${latest.observation_date.replace(/-/g, '')}_live`,
      instrument_id: 'TWII',
      checked_at: checkedAt,
      status_code: statusCode,
      expected_trading_date: calendarEval.expected_trading_date,
      calendar_context: calendarEval.calendar_context,
      freshness_reason: calendarEval.freshness_reason,
      latest_valid_observation_time: latest.market_observation_time,
      staleness_seconds: stalenessSeconds,
      failed_guards: failedGuards,
      degradation_action: degradationAction
    }
  };
}

module.exports = {
  DATA_VERSION,
  parseRocDateToIso,
  parseNumber,
  runTwiiQualityGate
};
