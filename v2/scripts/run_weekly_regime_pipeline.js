/**
 * MARKET ENGINE 2.0 — Phase 1 Weekly Long-Term Regime Monitor Pipeline Runner
 *
 * Flow:
 *   Yahoo Finance v8 (0050.TW, EWT, ^TNX, USDTWD=X)
 *   -> Weekly Quality Gate (TWSE Holiday Alignment + Anomaly Quarantine + Min 260d)
 *   -> Regime Light Engine (quantLib 200MA/20MA + 4D Score + 2-Week Debounce + Scorecard Backfill)
 *   -> Pre-Write Safety Gate
 *   -> data/market_engine_weekly.json
 *
 * CLI Flags:
 *   --backfill           Fetch 3y history and rebuild complete weekly history
 *   --skip-if-unchanged  Idempotent mode; skip write if latest week & scorecards are unchanged
 *   --output=<path>      Optional custom output path (default: <repo_root>/data/market_engine_weekly.json)
 */

const fs = require('fs');
const path = require('path');
const { acquireWeeklyRegimeInputs } = require('../src/regime-monitor/weeklyDataAcquisition');
const {
  runWeeklyQualityGate,
  validatePreWriteSafetyGate
} = require('../src/regime-monitor/weeklyQualityGate');
const {
  loadThresholdConfig,
  validateThresholdConfig,
  evaluateWeeklyRegimeSeries,
  backfillScorecards
} = require('../src/regime-monitor/regimeLightEngine');

const REPO_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_OUTPUT_PATH = path.join(REPO_ROOT, 'data', 'market_engine_weekly.json');

function parseCliArgs(cliArgs = []) {
  const backfill = cliArgs.includes('--backfill');
  const skipIfUnchanged = cliArgs.includes('--skip-if-unchanged');
  const outputArg = cliArgs.find((a) => a.startsWith('--output='));
  const outputPath = outputArg ? path.resolve(outputArg.slice('--output='.length)) : DEFAULT_OUTPUT_PATH;
  return { backfill, skipIfUnchanged, outputPath };
}

/**
 * Merges newly evaluated weekly records with older historical records from existingData
 * (preserving older weeks prior to the current fetch window) and re-runs scorecard backfill.
 */
function mergeWeeklyHistory({ existingWeeks = [], evaluatedWeeks = [], daily0050Bars = [], thresholdConfig, backfill = false }) {
  if (backfill || !Array.isArray(existingWeeks) || existingWeeks.length === 0) {
    return evaluatedWeeks;
  }

  const firstNewDate = evaluatedWeeks.length > 0 ? evaluatedWeeks[0].week_date : null;
  const preservedOlder = firstNewDate
    ? existingWeeks.filter((w) => w && typeof w.week_date === 'string' && w.week_date < firstNewDate)
    : existingWeeks;

  const combined = [...preservedOlder, ...evaluatedWeeks];
  return backfillScorecards(combined, daily0050Bars, thresholdConfig);
}

function extractLatestValidNdcFallback(existingData) {
  if (!existingData || !Array.isArray(existingData.weeks)) return null;
  for (let i = existingData.weeks.length - 1; i >= 0; i--) {
    const w = existingData.weeks[i];
    if (w && typeof w.ndc_score === 'number' && Number.isFinite(w.ndc_score)) {
      return {
        ndc_score: w.ndc_score,
        ndc_light: w.ndc_light || null,
        ndc_month: w.ndc_month || null
      };
    }
  }
  return null;
}

function buildWeeklyPayload({
  thresholdConfig,
  acquiredData,
  qualityGateResult,
  weeks,
  ndcFallbackUsed = false,
  mode,
  now = new Date()
}) {
  const sources = {};
  for (const [sym, info] of Object.entries(acquiredData.symbols || {})) {
    sources[sym] = {
      provider: info.provider,
      timezone: info.timezone,
      range: info.range,
      bar_count: qualityGateResult.cleaned_series[sym]?.length ?? 0,
      latest_date: info.latest_date,
      dropped_incomplete_bars: info.dropped_incomplete_bars,
      raw_sha256: info.raw_sha256
    };
  }

  const ndc = acquiredData.ndc || null;
  sources.NDC = ndc
    ? {
        provider: ndc.provider,
        dataset_id: ndc.dataset_id,
        ok: ndc.ok,
        status: ndc.ok ? 'FRESH' : ndcFallbackUsed ? 'STALE_FALLBACK_PREVIOUS_VALID' : 'UNAVAILABLE',
        observation_count: ndc.observation_count,
        latest_month: ndc.latest_month,
        latest_published_date: ndc.latest_published_date,
        latest_score: ndc.latest_score,
        latest_light: ndc.latest_light,
        fallback_used: ndcFallbackUsed,
        raw_sha256: ndc.raw_sha256,
        error: ndc.error
      }
    : null;

  const latest = weeks.length > 0 ? weeks[weeks.length - 1] : null;
  return {
    schema_version: thresholdConfig.schema_version || 'market-engine-weekly-v1.0.0',
    threshold_config_version: thresholdConfig.threshold_config_version,
    generated_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    mode,
    manual_overrides: acquiredData.manual_overrides,
    sources,
    quality_gate: {
      status_code: qualityGateResult.status_code,
      quarantine_count: qualityGateResult.quarantine_count,
      issues: qualityGateResult.issues
    },
    total_weeks: weeks.length,
    latest,
    weeks
  };
}

async function runWeeklyRegimePipeline(
  cliArgs = process.argv.slice(2),
  { fetchImpl = fetch, now = new Date(), configPath, runtimeOverrides = {} } = {}
) {
  const { backfill, skipIfUnchanged, outputPath } = parseCliArgs(cliArgs);
  const thresholdConfig = loadThresholdConfig(configPath);
  const cfgChk = validateThresholdConfig(thresholdConfig);
  if (!cfgChk.valid) {
    throw new Error(`INVALID_THRESHOLD_CONFIG: ${cfgChk.reason}`);
  }

  let existingData = null;
  if (fs.existsSync(outputPath)) {
    try {
      existingData = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    } catch {
      existingData = null;
    }
  }

  const range = backfill ? '3y' : '2y';
  console.log(
    `[Weekly Regime Pipeline] Step 1: Acquiring Yahoo Finance v8 daily history (range=${range}, mode=${backfill ? 'BACKFILL' : 'INCREMENTAL'})...`
  );
  const acquiredData = await acquireWeeklyRegimeInputs({
    range,
    thresholdConfig,
    runtimeOverrides,
    fetchImpl,
    now
  });

  for (const [sym, info] of Object.entries(acquiredData.symbols)) {
    console.log(
      `[Weekly Regime Pipeline]   ${sym}: ok=${info.ok}, bars=${info.bar_count}, latest=${info.latest_date}, dropped_incomplete=${info.dropped_incomplete_bars}${info.error ? `, error=${info.error}` : ''}`
    );
  }
  const ndcInfo = acquiredData.ndc;
  const ndcFallback = extractLatestValidNdcFallback(existingData);
  const ndcFallbackUsed = Boolean(!ndcInfo?.ok && ndcFallback && acquiredData.manual_overrides?.ndc_score === null);
  console.log(
    `[Weekly Regime Pipeline]   NDC (data.gov.tw #6099): ok=${ndcInfo?.ok}, rows=${ndcInfo?.observation_count ?? 0}, latest=${ndcInfo?.latest_month ?? 'null'} (score=${ndcInfo?.latest_score ?? 'null'}, light=${ndcInfo?.latest_light ?? 'null'})${ndcInfo?.error ? `, error=${ndcInfo.error}, fallback_used=${ndcFallbackUsed}` : ''}`
  );

  console.log('[Weekly Regime Pipeline] Step 2: Running Weekly Quality Gate & TWSE Calendar Alignment...');
  const qg = runWeeklyQualityGate(acquiredData, thresholdConfig);
  console.log(
    `[Weekly Regime Pipeline] Quality Gate: status=${qg.status_code}, anchors=${qg.weekly_anchors.length}, quarantined=${qg.quarantine_count}, issues=${qg.issues.length}`
  );

  let evaluatedWeeks = [];
  if (qg.passed) {
    console.log('[Weekly Regime Pipeline] Step 3: Evaluating Regime Light Engine & Scorecard Backfill...');
    let initialState = null;
    if (!backfill && existingData && Array.isArray(existingData.weeks) && qg.weekly_anchors.length > 0) {
      const firstNewDate = qg.weekly_anchors[0].week_friday;
      const priorWeeks = existingData.weeks.filter((w) => w && w.week_date < firstNewDate);
      if (priorWeeks.length > 0) {
        const lastPrior = priorWeeks[priorWeeks.length - 1];
        initialState = {
          regime_light: lastPrior.regime_light,
          pending_light: lastPrior.pending_light ?? null,
          pending_weeks: lastPrior.pending_weeks ?? 0
        };
      }
    }
    evaluatedWeeks = evaluateWeeklyRegimeSeries({
      weeklyAnchors: qg.weekly_anchors,
      cleanedSeries: qg.cleaned_series,
      thresholdConfig,
      overrides: acquiredData.manual_overrides,
      ndcObservations: ndcInfo?.ok ? ndcInfo.observations : [],
      ndcFallback,
      initialState
    });
  }

  const mergedWeeks = qg.passed
    ? mergeWeeklyHistory({
        existingWeeks: existingData?.weeks || [],
        evaluatedWeeks,
        daily0050Bars: qg.cleaned_series['0050.TW'] || [],
        thresholdConfig,
        backfill
      })
    : [];

  const candidateData = buildWeeklyPayload({
    thresholdConfig,
    acquiredData,
    qualityGateResult: qg,
    weeks: mergedWeeks,
    ndcFallbackUsed,
    mode: backfill ? 'BACKFILL' : 'INCREMENTAL',
    now
  });

  console.log('[Weekly Regime Pipeline] Step 4: Running Pre-Write Safety Gate...');
  const safety = validatePreWriteSafetyGate({
    existingData,
    candidateData,
    qualityGateResult: qg,
    skipIfUnchanged
  });

  if (safety.action === 'ABORT') {
    console.error(`[Weekly Regime Pipeline] SAFETY ABORT: ${safety.reason} — existing data preserved.`);
    return { status: 'ABORT', reason: safety.reason, outputPath, payload: null };
  }

  if (safety.action === 'SKIP_UNCHANGED') {
    console.log(`[Weekly Regime Pipeline] SKIP_UNCHANGED: ${safety.reason} — no files modified.`);
    return { status: 'SKIP_UNCHANGED', reason: safety.reason, outputPath, payload: existingData };
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(candidateData, null, 2) + '\n', 'utf8');

  const recentTwo = candidateData.weeks.slice(-2);
  console.log(`\n=== WEEKLY REGIME MONITOR SUMMARY (total_weeks=${candidateData.total_weeks}) ===`);
  for (const w of recentTwo) {
    console.log(
      `  ${w.week_date} (0050@${w.tw_0050_date}): 0050=${w.tw_0050_close} | MA200=${w.ma200} (slope20d=${(w.ma200_slope_20d * 100).toFixed(2)}%) | EWT=${w.ewt_close} | TNX=${w.tnx_close} | USDTWD=${w.usdtwd_close} | NDC=${w.ndc_score ?? 'null'}(${w.ndc_light ?? '-'},${w.ndc_month ?? '-'}) | Active=${w.active_dimensions} | Score=${w.score_total} | Light=${w.regime_light} (raw=${w.raw_light}, switch=${w.is_switch})`
    );
  }
  console.log('Saved to:', outputPath);

  return { status: 'WRITTEN', reason: safety.reason, outputPath, payload: candidateData };
}

if (require.main === module) {
  runWeeklyRegimePipeline()
    .then((res) => {
      if (res.status === 'ABORT') process.exit(1);
    })
    .catch((err) => {
      console.error('[Weekly Regime Pipeline] FATAL:', err);
      process.exit(1);
    });
}

module.exports = {
  DEFAULT_OUTPUT_PATH,
  parseCliArgs,
  mergeWeeklyHistory,
  buildWeeklyPayload,
  runWeeklyRegimePipeline
};
