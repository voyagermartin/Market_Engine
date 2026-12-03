/**
 * MARKET ENGINE 2.0 — Unified Module / Data Capability Registry
 * Controls visibility, degradation behavior, and signal-emission guards across all UI modules.
 *
 * Allowed States:
 * - NOT_CONFIGURED : Not yet built -> MUST be completely hidden (never pre-exposed)
 * - CONNECTING     : Under construction -> Visible only as status, NO official numbers shown
 * - ACTIVE         : Validated real data -> Normal display
 * - STALE          : Stale data -> MUST remain visible with explicit warning banner (never hidden)
 * - ERROR          : Data error -> MUST remain visible with explicit error state (never hidden)
 * - PARTIAL        : Only verified/completed indicators shown (never fake missing indicators)
 */

const CAPABILITY_STATES = Object.freeze({
  NOT_CONFIGURED: 'NOT_CONFIGURED',
  CONNECTING: 'CONNECTING',
  ACTIVE: 'ACTIVE',
  STALE: 'STALE',
  ERROR: 'ERROR',
  PARTIAL: 'PARTIAL'
});

const STATE_BEHAVIOR = Object.freeze({
  NOT_CONFIGURED: { visible: false, showOfficialNumbers: false, allowFormalSignals: false, showAlert: false },
  CONNECTING:     { visible: true,  showOfficialNumbers: false, allowFormalSignals: false, showAlert: false },
  ACTIVE:         { visible: true,  showOfficialNumbers: true,  allowFormalSignals: true,  showAlert: false },
  STALE:          { visible: true,  showOfficialNumbers: true,  allowFormalSignals: false, showAlert: true  },
  ERROR:          { visible: true,  showOfficialNumbers: false, allowFormalSignals: false, showAlert: true  },
  PARTIAL:        { visible: true,  showOfficialNumbers: true,  allowFormalSignals: false, showAlert: false }
});

/**
 * Evaluates the live Capability Registry for all 2.0 modules given current pipeline outputs.
 * Guarantees:
 * 1. Unbuilt modules stay NOT_CONFIGURED (hidden).
 * 2. STALE / ERROR are NEVER downgraded to NOT_CONFIGURED.
 * 3. Formal strategy signals are blocked whenever upstream dependencies are not ACTIVE.
 */
function buildCapabilityRegistry({ dataMode, twiiQualityStatus, twiiIndicators, twiiMarketPhase, configuredModules = {} }) {
  const isMock = dataMode === 'MOCK';

  if (isMock) {
    const isStale = twiiQualityStatus && twiiQualityStatus.status_code !== 'FRESH_VALID';
    const baseState = isStale ? CAPABILITY_STATES.STALE : CAPABILITY_STATES.ACTIVE;
    return {
      data_mode: 'MOCK',
      can_emit_formal_signals: !isStale,
      modules: {
        market_overview: createEntry('01 Market Intelligence (TWII)', baseState, '模擬測試資料'),
        quantitative_indicators: createEntry('Quantitative Indicators', baseState, '模擬指標'),
        market_phase: createEntry('02 Market Phase Engine', baseState, '模擬階段'),
        entry_strategy: createEntry('03 Entry Strategy Engine', baseState, '模擬進場條件'),
        opportunity_signals: createEntry('04 Opportunity Engine', baseState, '模擬機會訊號'),
        decision_intelligence: createEntry('06 Decision Intelligence', baseState, '模擬 Kopitiam 評論')
      }
    };
  }

  // LIVE MODE — Strictly driven by real pipeline verification
  let overviewState = CAPABILITY_STATES.ERROR;
  let overviewNote = '尚未取得 TWII 官方資料';

  if (twiiQualityStatus) {
    if (twiiQualityStatus.status_code === 'FRESH_VALID') {
      overviewState = CAPABILITY_STATES.ACTIVE;
      overviewNote = twiiQualityStatus.freshness_reason || '官方 TWSE 收盤資料已驗證';
    } else if (
      twiiQualityStatus.status_code === 'STALE_DATA' ||
      twiiQualityStatus.status_code === 'PENDING_CLOSE_UPDATE' ||
      twiiQualityStatus.status_code === 'CALENDAR_COVERAGE_UNKNOWN'
    ) {
      overviewState = CAPABILITY_STATES.STALE;
      overviewNote =
        twiiQualityStatus.freshness_reason ||
        `資料尚未更新（${twiiQualityStatus.status_code}，延遲 ${twiiQualityStatus.staleness_seconds} 秒），顯示最後有效收盤資料`;
    } else {
      overviewState = CAPABILITY_STATES.ERROR;
      overviewNote = `資料品質檢驗異常（${twiiQualityStatus.status_code}）`;
    }
  }

  let indicatorsState = CAPABILITY_STATES.ERROR;
  let indicatorsNote = '無法計算量化指標';
  if (overviewState === CAPABILITY_STATES.ERROR) {
    indicatorsState = CAPABILITY_STATES.ERROR;
    indicatorsNote = '因上游資料異常，暫停指標顯示';
  } else if (overviewState === CAPABILITY_STATES.STALE) {
    indicatorsState = CAPABILITY_STATES.STALE;
    indicatorsNote = '依據最後有效收盤資料計算（資料過期警示中）';
  } else if (twiiIndicators && twiiIndicators.metrics) {
    const m = twiiIndicators.metrics;
    const hasShort = m.ma_short !== null && m.dist_short !== null;
    const hasLong = m.ma_long !== null && m.dist_long !== null;
    if (hasShort && hasLong) {
      indicatorsState = CAPABILITY_STATES.ACTIVE;
      indicatorsNote = `已完成 TWII MA60 / MA240 / Dist60 / Dist240 真實計算（樣本 ${twiiIndicators.window_sample_count} 交易日）`;
    } else if (hasShort || hasLong) {
      indicatorsState = CAPABILITY_STATES.PARTIAL;
      indicatorsNote = '部分指標樣本數尚不足，僅顯示已完成計算之指標';
    } else {
      indicatorsState = CAPABILITY_STATES.ERROR;
      indicatorsNote = '歷史樣本不足以計算均線指標';
    }
  }

  let phaseState = configuredModules.market_phase || CAPABILITY_STATES.NOT_CONFIGURED;
  let phaseNote = '正式分級門檻尚未核准（Phase 3 後續接入）';

  if (twiiMarketPhase !== undefined) {
    if (overviewState === CAPABILITY_STATES.ERROR || indicatorsState === CAPABILITY_STATES.ERROR || !twiiMarketPhase) {
      phaseState = CAPABILITY_STATES.ERROR;
      phaseNote = '因上游資料或指標異常，暫停市場階段判定';
    } else if (
      overviewState === CAPABILITY_STATES.STALE ||
      twiiMarketPhase.data_quality_status !== 'FRESH_VALID'
    ) {
      phaseState = CAPABILITY_STATES.STALE;
      phaseNote = `上游資料未更新（${twiiMarketPhase.data_quality_status}），階段降級為 INDETERMINATE`;
    } else if (twiiMarketPhase.phase_code === 'INDETERMINATE') {
      phaseState = twiiMarketPhase.threshold_config_version === 'INVALID_CONFIG'
        ? CAPABILITY_STATES.ERROR
        : CAPABILITY_STATES.PARTIAL;
      phaseNote = `無法判定 (INDETERMINATE)：${twiiMarketPhase.indeterminate_reason || '條件不足'}`;
    } else {
      phaseState = CAPABILITY_STATES.ACTIVE;
      phaseNote = `已完成 TWII 市場階段判定：${twiiMarketPhase.phase_code}（${twiiMarketPhase.threshold_config_version}）`;
    }
  }

  const entryState = configuredModules.entry_strategy || CAPABILITY_STATES.NOT_CONFIGURED;
  const oppState = configuredModules.opportunity_signals || CAPABILITY_STATES.NOT_CONFIGURED;
  const diState = configuredModules.decision_intelligence || CAPABILITY_STATES.NOT_CONFIGURED;

  const canEmitFormalSignals =
    overviewState === CAPABILITY_STATES.ACTIVE &&
    indicatorsState === CAPABILITY_STATES.ACTIVE &&
    phaseState === CAPABILITY_STATES.ACTIVE;

  return {
    data_mode: 'LIVE',
    can_emit_formal_signals: canEmitFormalSignals,
    modules: {
      market_overview: createEntry('01 市場情報總覽 (TWII)', overviewState, overviewNote),
      quantitative_indicators: createEntry('量化核心指標 (TWII)', indicatorsState, indicatorsNote),
      market_phase: createEntry('02 市場階段引擎 (TWII)', phaseState, phaseNote),
      entry_strategy: createEntry('03 進場策略引擎', entryState, '尚未建置（依賴後續 PO 策略規則）'),
      opportunity_signals: createEntry('04 機會引擎', oppState, '歷史機會模型尚未建置'),
      decision_intelligence: createEntry('06 決策智慧與 AI 評論', diState, 'Live AI 解釋管線尚未建置')
    }
  };
}

function createEntry(name, state, reason) {
  const validState = CAPABILITY_STATES[state] ? state : CAPABILITY_STATES.ERROR;
  return {
    name,
    state: validState,
    reason,
    ...STATE_BEHAVIOR[validState]
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CAPABILITY_STATES, STATE_BEHAVIOR, buildCapabilityRegistry };
}
if (typeof window !== 'undefined') {
  window.ME2_CAPABILITY_REGISTRY = { CAPABILITY_STATES, STATE_BEHAVIOR, buildCapabilityRegistry };
}
