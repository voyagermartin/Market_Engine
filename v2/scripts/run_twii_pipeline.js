/**
 * MARKET ENGINE 2.0 — Phase 3 Vertical Slice 1: Real TWII Pipeline Runner
 * Flow: TWSE Official API -> Raw Data -> Quality Gate -> Normalized Data -> Quant Indicators -> Live Snapshot
 */

const fs = require('fs');
const path = require('path');
const { fetchTwiiRawHistory } = require('../src/market-intelligence/twseAcquisition');
const { runTwiiQualityGate } = require('../src/market-intelligence/qualityGate');
const { computeTWIIIndicators } = require('../src/core/quantLib');
const { loadThresholdConfig, evaluateMarketPhase } = require('../src/market-phase/marketPhaseEngine');
const { buildCapabilityRegistry } = require('../src/core/capabilityRegistry');

const V2_ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(V2_ROOT, 'data', 'raw');
const LIVE_DIR = path.join(V2_ROOT, 'data', 'live');
const PROTO_LIVE_DIR = path.join(V2_ROOT, 'prototype', 'live-data');

async function runPipeline() {
  console.log('[TWII Pipeline] Step 1: Fetching official TWSE MI_5MINS_HIST (18 months)...');
  const rawArchive = await fetchTwiiRawHistory({ monthsBack: 18, delayMs: 350 });
  console.log(`[TWII Pipeline] Fetched ${rawArchive.succeeded_months}/${rawArchive.fetched_months} months (errors=${rawArchive.errors.length}).`);

  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.mkdirSync(LIVE_DIR, { recursive: true });
  fs.mkdirSync(PROTO_LIVE_DIR, { recursive: true });

  const rawOutPath = path.join(RAW_DIR, 'twii_raw_latest.json');
  fs.writeFileSync(rawOutPath, JSON.stringify(rawArchive, null, 2), 'utf8');

  console.log('[TWII Pipeline] Step 2: Running Quality Gate & Normalization...');
  const qg = runTwiiQualityGate(rawArchive);
  console.log(
    `[TWII Pipeline] Quality Gate: status=${qg.quality_status.status_code}, valid_rows=${qg.normalized_series.length}, quarantined=${qg.quarantine_records.length}, staleness=${qg.quality_status.staleness_seconds}s`
  );

  console.log('[TWII Pipeline] Step 3: Computing Quantitative Indicators (quant-lib-v0.1.0)...');
  const indicators =
    qg.normalized_series.length > 0
      ? computeTWIIIndicators(qg.normalized_series, { shortWindow: 60, longWindow: 240 })
      : null;

  console.log('[TWII Pipeline] Step 3B: Evaluating Market Phase Engine v0.1 (A+ Symmetric Complete)...');
  const thresholdConfig = loadThresholdConfig();
  const marketPhase = evaluateMarketPhase({
    normalizedSeries: qg.normalized_series,
    qualityStatus: qg.quality_status,
    latestIndicators: indicators,
    thresholdConfig
  });
  console.log(
    `[TWII Pipeline] Market Phase: ${marketPhase.phase_code} (${marketPhase.phase_label}), changed=${marketPhase.phase_changed}, config=${marketPhase.threshold_config_version}, days_in_phase=${marketPhase.days_in_current_phase}`
  );

  console.log('[TWII Pipeline] Step 4: Evaluating Capability Registry...');
  const capabilityRegistry = buildCapabilityRegistry({
    dataMode: 'LIVE',
    twiiQualityStatus: qg.quality_status,
    twiiIndicators: indicators,
    twiiMarketPhase: marketPhase
  });

  const latestNorm =
    qg.normalized_series.length > 0 ? qg.normalized_series[qg.normalized_series.length - 1] : null;
  const latestRawObs =
    qg.raw_observations.length > 0 ? qg.raw_observations[qg.raw_observations.length - 1] : null;

  const liveSnapshot = {
    data_mode: 'LIVE',
    generated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    source: {
      source_id: rawArchive.source_id,
      provider: '臺灣證券交易所官方公開行情 (TWSE MI_5MINS_HIST)',
      fetched_months: rawArchive.fetched_months,
      succeeded_months: rawArchive.succeeded_months,
      latest_payload_sha256: latestRawObs ? latestRawObs.payload_sha256 : null,
      latest_acquisition_time: latestRawObs ? latestRawObs.data_acquisition_time : null
    },
    capability_registry: capabilityRegistry,
    market_overview: latestNorm
      ? {
          record_id: latestNorm.record_id,
          instrument_id: latestNorm.instrument_id,
          instrument_name: '台灣加權指數（TWSE 官方真實收盤）',
          observation_date: latestNorm.observation_date,
          as_of_time: latestNorm.data_publication_time,
          market_observation_time: latestNorm.market_observation_time,
          close_value: latestNorm.close_value,
          ohlc: latestNorm.ohlc,
          daily_change_ratio: indicators ? indicators.daily_change_ratio : null,
          volume: null,
          data_version: latestNorm.data_version,
          calc_version: indicators ? indicators.calc_version : null,
          series_points: indicators ? indicators.chart_points : []
        }
      : null,
    data_quality: qg.quality_status,
    market_phase: marketPhase,
    indicators: indicators
      ? {
          indicator_snapshot_id: indicators.indicator_snapshot_id,
          instrument_id: indicators.instrument_id,
          as_of_time: indicators.as_of_time,
          system_processing_time: indicators.system_processing_time,
          calc_version: indicators.calc_version,
          data_version: indicators.data_version,
          metrics: indicators.metrics,
          window_sample_count: indicators.window_sample_count,
          percentile_sample_count: indicators.percentile_sample_count,
          is_authoritative: indicators.is_authoritative
        }
      : null,
    quarantine_summary: {
      quarantined_count: qg.quarantine_records.length
    }
  };

  const liveJsonPath = path.join(LIVE_DIR, 'twii_live_snapshot.json');
  fs.writeFileSync(liveJsonPath, JSON.stringify(liveSnapshot, null, 2), 'utf8');

  const protoJsonPath = path.join(PROTO_LIVE_DIR, 'twii_live_snapshot.json');
  fs.writeFileSync(protoJsonPath, JSON.stringify(liveSnapshot, null, 2), 'utf8');

  const protoJsPath = path.join(PROTO_LIVE_DIR, 'twii_live_snapshot.js');
  fs.writeFileSync(
    protoJsPath,
    `/* Auto-generated by v2/scripts/run_twii_pipeline.js — LIVE TWSE DATA */\nwindow.ME2_LIVE_SNAPSHOT = ${JSON.stringify(liveSnapshot, null, 2)};\n`,
    'utf8'
  );

  console.log('\n=== LIVE TWII SNAPSHOT SUMMARY ===');
  console.log('Latest Date :', latestNorm?.observation_date);
  console.log('Close       :', latestNorm?.close_value);
  console.log('MA60        :', indicators?.metrics?.ma_short?.toFixed(4));
  console.log('MA240       :', indicators?.metrics?.ma_long?.toFixed(4));
  console.log('Dist60      :', indicators?.metrics?.dist_short != null ? (indicators.metrics.dist_short * 100).toFixed(2) + '%' : 'null');
  console.log('Dist240     :', indicators?.metrics?.dist_long != null ? (indicators.metrics.dist_long * 100).toFixed(2) + '%' : 'null');
  console.log('Percentile  :', indicators?.metrics?.historical_percentile != null ? (indicators.metrics.historical_percentile * 100).toFixed(1) + '%' : 'null');
  console.log('Quality     :', qg.quality_status.status_code, `(staleness=${qg.quality_status.staleness_seconds}s)`);
  console.log('MarketPhase :', marketPhase.phase_code, `(${marketPhase.phase_label}) | config=${marketPhase.threshold_config_version} | risk_regime=${marketPhase.risk_regime} (${marketPhase.risk_regime_mapping_status})`);
  console.log('Saved to    :', liveJsonPath);
}

runPipeline().catch((err) => {
  console.error('[TWII Pipeline] FATAL:', err);
  process.exit(1);
});
