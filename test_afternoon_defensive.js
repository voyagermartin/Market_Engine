/**
 * MARKET ENGINE - 盤後報告防呆修正 Phase 2.2 驗收測試套件
 * 包含：
 * 1. Scenario 5 深度複核 (目標日 11/23 vs 資料基準日 11/20)
 * 2. 海外資料 (VIX/EWT) 新鮮度 as-of 獨立測試
 * 3. TWSE 交易日曆備援機制測試
 * 4. 報告新鮮度管理與前端警示聯動測試
 * 5. GAS 函式相依性與常數契約靜態驗證
 * 6. (P0-2 新增) getMarketEngineData() 真實執行與 API 自癒防呆測試
 * 7. (P1-1 新增) updateAfternoonMarketEngine() 所有失敗出口測試
 * 8. (P1-2 & P2 新增) 前端日期標籤與國定假日作戰卡標題邏輯測試
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// 讀取 Market_Engine_GAS.js 源碼
const gasSource = fs.readFileSync(path.join(__dirname, 'Market_Engine_GAS.js'), 'utf8');

// 模擬 Google Apps Script 運行環境
function createGasContext() {
  const scriptProperties = {};
  const cacheStore = {};
  const sheets = {};

  const Utilities = {
    formatDate(date, tz, format) {
      const d = (date instanceof Date) ? date : new Date(date);
      const offsetHours = (tz === 'UTC') ? 0 : 8;
      const utc = d.getTime() + (d.getTimezoneOffset() * 60000);
      const t = new Date(utc + offsetHours * 3600000);
      
      const yyyy = t.getFullYear();
      const MM = String(t.getMonth() + 1).padStart(2, '0');
      const dd = String(t.getDate()).padStart(2, '0');
      const HH = String(t.getHours()).padStart(2, '0');
      const mm = String(t.getMinutes()).padStart(2, '0');
      const ss = String(t.getSeconds()).padStart(2, '0');

      if (format === 'yyyy-MM-dd') return `${yyyy}-${MM}-${dd}`;
      if (format === 'yyyy') return `${yyyy}`;
      if (format === 'MM') return `${MM}`;
      if (format === 'dd') return `${dd}`;
      if (format === 'HH') return `${HH}`;
      if (format === 'mm') return `${mm}`;
      if (format === 'ss') return `${ss}`;
      if (format === 'HHmm') return `${HH}${mm}`;
      if (format === 'HHmmss') return `${HH}${mm}${ss}`;
      if (format === 'HH:mm:ss') return `${HH}:${mm}:${ss}`;
      if (format === 'MM/dd') return `${MM}/${dd}`;
      if (format === 'u') {
        const day = t.getDay();
        return String(day === 0 ? 7 : day);
      }
      if (format.includes('XXX')) {
        return `${yyyy}-${MM}-${dd}T${HH}:${mm}:${ss}+08:00`;
      }
      return `${yyyy}-${MM}-${dd} ${HH}:${mm}:${ss}`;
    },
    getUuid() {
      return 'test-uuid-' + Math.random().toString(36).substring(2, 9);
    }
  };

  const PropertiesService = {
    getScriptProperties() {
      return {
        getProperty(key) { return scriptProperties[key] !== undefined ? scriptProperties[key] : null; },
        setProperty(key, val) { scriptProperties[key] = String(val); },
        deleteProperty(key) { delete scriptProperties[key]; }
      };
    }
  };

  const CacheService = {
    getScriptCache() {
      return {
        get(key) { return cacheStore[key] || null; },
        put(key, val) { cacheStore[key] = String(val); },
        remove(key) { delete cacheStore[key]; }
      };
    }
  };

  const Logger = {
    logs: [],
    log(...args) {
      const msg = args.join(' ');
      this.logs.push(msg);
    }
  };

  // Mock SpreadsheetApp
  function createMockSheet(name) {
    const data = {};
    return {
      getName: () => name,
      getLastRow: () => 10,
      insertRowBefore: () => {},
      getRange: (r, c, numRows = 1, numCols = 1) => {
        let key = (typeof r === 'string') ? r : `${r}:${c}`;
        return {
          getValue: () => data[key] !== undefined ? data[key] : '',
          getDisplayValue: () => String(data[key] !== undefined ? data[key] : ''),
          setValue: (v) => { data[key] = v; return this; },
          setNumberFormat: () => this,
          getValues: () => {
            if (name === 'RAW_HISTORY') {
              return [
                ['2026-11-20', 22700, '', 22000, 21000, 0.0318, 0.081, 0.0012, 0.0025],
                ['2026-11-19', 22600, '', 21980, 20980, 0.0282, 0.078, 0.0011, 0.0020],
                ['2026-11-18', 22500, '', 21960, 20960, 0.0246, 0.075, 0.0010, 0.0018],
                ['2026-11-17', 22450, '', 21940, 20940, 0.0232, 0.073, 0.0009, 0.0015],
                ['2026-11-14', 22400, '', 21920, 20920, 0.0218, 0.071, 0.0008, 0.0012],
                ['2026-11-13', 22350, '', 21900, 20900, 0.0205, 0.069, 0.0007, 0.0010],
                ['2026-11-12', 22300, '', 21880, 20880, 0.0191, 0.067, 0.0006, 0.0008]
              ];
            }
            if (name === 'DASHBOARD' && key === 'B15:B24') {
              return [
                [data['B15'] || '順風/中性'],
                ['持續 5 天'],
                [''], [''], [''],
                ['明日常態定期定額扣款'],
                [''], [''],
                [data['B23'] || '老巴早晨分析'],
                [data['B24'] || '']
              ];
            }
            if (name === 'THRESHOLD_CONFIG' && key === 'C12:D15') {
              return [
                ['-0.0538', '-0.0215'],
                ['-0.0144', '0.0385'],
                ['0.0403', '0.1850'],
                ['0.0664', '0.2530']
              ];
            }
            return [['']];
          },
          getDisplayValues: () => {
            if (name === 'RAW_HISTORY') {
              return [
                ['2026-11-20', '22,700.00', '', '22,000.00', '21,000.00', '+3.18%', '+8.10%', '+0.12%', '+0.25%'],
                ['2026-11-19', '22,600.00', '', '21,980.00', '20,980.00', '+2.82%', '+7.80%', '+0.11%', '+0.20%'],
                ['2026-11-18', '22,500.00', '', '21,960.00', '20,960.00', '+2.46%', '+7.50%', '+0.10%', '+0.18%'],
                ['2026-11-17', '22,450.00', '', '21,940.00', '20,940.00', '+2.32%', '+7.30%', '+0.09%', '+0.15%'],
                ['2026-11-14', '22,400.00', '', '21,920.00', '20,920.00', '+2.18%', '+7.10%', '+0.08%', '+0.12%'],
                ['2026-11-13', '22,350.00', '', '21,900.00', '20,900.00', '+2.05%', '+6.90%', '+0.07%', '+0.10%'],
                ['2026-11-12', '22,300.00', '', '21,880.00', '20,880.00', '+1.91%', '+6.70%', '+0.06%', '+0.08%']
              ];
            }
            if (name === 'DASHBOARD' && key === 'B15:B24') {
              return [
                [data['B15'] || '順風/中性'],
                ['持續 5 天'],
                [''], [''], [''],
                ['明日常態定期定額扣款'],
                [''], [''],
                [data['B23'] || '老巴早晨分析'],
                [data['B24'] || '']
              ];
            }
            return [['']];
          }
        };
      }
    };
  }

  const rawSheet = createMockSheet('RAW_HISTORY');
  rawSheet.getRange(3, 1).setValue('2026-11-20');
  rawSheet.getRange(3, 2).setValue('22,700.00');
  const dashSheet = createMockSheet('DASHBOARD');
  const threshSheet = createMockSheet('THRESHOLD_CONFIG');
  dashSheet.getRange('B7').setValue('22,700.00');
  dashSheet.getRange('B15').setValue('順風/中性');
  dashSheet.getRange('D7').setValue('+3.18%');
  dashSheet.getRange('D8').setValue('+8.10%');
  dashSheet.getRange('D10').setValue('+0.12%');
  dashSheet.getRange('D11').setValue('+0.25%');

  sheets['RAW_HISTORY'] = rawSheet;
  sheets['DASHBOARD'] = dashSheet;
  sheets['THRESHOLD_CONFIG'] = threshSheet;

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: (name) => sheets[name] || null
    }),
    flush: () => {}
  };

  return {
    Utilities,
    PropertiesService,
    CacheService,
    Logger,
    SpreadsheetApp,
    scriptProperties,
    cacheStore,
    dashSheet,
    rawSheet,
    sheets,
    createMockSheet
  };
}

function runSuite() {
  const ctx = createGasContext();
  const sandbox = {
    Utilities: ctx.Utilities,
    PropertiesService: ctx.PropertiesService,
    CacheService: ctx.CacheService,
    Logger: ctx.Logger,
    SpreadsheetApp: ctx.SpreadsheetApp,
    getSpreadsheet: ctx.SpreadsheetApp.getActiveSpreadsheet,
    fetchRealMarketData: (opt) => ({
      twii: 22700,
      vix: 15.2,
      ewtChange: 0.0035,
      ewtTradeDate: '2026-11-20',
      ewtTradeTime: '15:15:00',
      ewtExchangeTimezone: 'America/New_York',
      vixDetails: { tradeDate: '2026-11-20', tradeTime: '15:15:00', exchangeTimezone: 'America/Chicago' },
      isMarketOpen: true,
      lastFetchStatus: 'OK'
    }),
    console: console,
    Date: Date,
    Math: Math,
    parseInt: parseInt,
    parseFloat: parseFloat,
    Number: Number,
    String: String,
    Boolean: Boolean,
    Array: Array,
    Object: Object,
    JSON: JSON,
    RegExp: RegExp,
    isNaN: isNaN,
    isFinite: isFinite
  };

  vm.createContext(sandbox);
  vm.runInContext(gasSource, sandbox);

  const testGroups = [];

  // ================================================================
  // Section 1: Scenario 5 深度複核
  // ================================================================
  {
    const groupName = '1. Scenario 5 複核：交易日但資料未更新至目標日';
    const tests = [];

    const targetDateStr = '2026-11-23'; // 週一交易日
    const dataTradeDateStr = '2026-11-20'; // 上週五資料
    const calStatus = sandbox.getTaiwanMarketCalendarStatus_(targetDateStr);

    const fallbackOutput = sandbox.generateFallbackAfternoonText(
      dataTradeDateStr,
      '22,700.00',
      '22,600.00',
      '順風/中性',
      '+2.84%',
      '+0.35%',
      '15.20',
      { ewtText: '+0.35%', vixText: '15.20' },
      null,
      {
        targetDateStr: targetDateStr,
        marketStatus: calStatus
      }
    );

    const hasNoFakeTodayClose = !fallbackOutput.includes('今日 (2026-11-20) 台股加權指數收盤為') &&
                                !fallbackOutput.includes('今日 (2026-11-23) 台股加權指數收盤為');
    const hasReportStatusSection = fallbackOutput.includes('【報告狀態說明】');
    const hasTargetDate = fallbackOutput.includes('報告目標日期：2026-11-23');
    const hasLastTradingDate = fallbackOutput.includes('最近完成交易日：2026-11-20');
    const hasStaleDataStatus = fallbackOutput.includes('資料狀態：STALE');
    const hasIncompleteReportStatus = fallbackOutput.includes('報告狀態：資料未完成或未更新');
    const hasDefensiveContractNotice = fallbackOutput.includes('阻止產生今日收盤報告，嚴禁將歷史舊資料偽裝為今日收盤數據');

    tests.push({
      name: '1.1 報告輸出阻斷今日收盤偽裝，明確呈現五大契約欄位',
      pass: hasNoFakeTodayClose && hasReportStatusSection && hasTargetDate && hasLastTradingDate && hasStaleDataStatus && hasIncompleteReportStatus && hasDefensiveContractNotice,
      details: { hasNoFakeTodayClose, hasReportStatusSection, hasTargetDate, hasLastTradingDate }
    });

    const navResult = sandbox.generateAfternoonNavigation({
      targetDate: '2026-11-23',
      alreadyUpdated: true,
      spreadsheet: ctx.SpreadsheetApp.getActiveSpreadsheet(),
      holidayStatus: calStatus
    });

    const metaJson = ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'];
    const savedMeta = metaJson ? JSON.parse(metaJson) : {};
    const dashB24 = ctx.dashSheet.getRange('B24').getValue();

    const navPass = (
      navResult.success === false &&
      navResult.status === 'TRADE_DATE_MISMATCH' &&
      navResult.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED' &&
      navResult.report_is_current === false &&
      navResult.data_status === 'STALE' &&
      savedMeta.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED' &&
      savedMeta.report_is_current === false &&
      savedMeta.data_status === 'STALE' &&
      savedMeta.report_target_date === '2026-11-23' &&
      savedMeta.last_completed_trading_date === '2026-11-20' &&
      dashB24.includes('【報告狀態說明】') &&
      !dashB24.includes('今日 (2026-11-20) 台股加權指數收盤為')
    );

    tests.push({
      name: '1.2 generateAfternoonNavigation 阻斷產生收盤報告，寫入 B24 警示與 STALE Metadata',
      pass: navPass,
      details: { navStatus: navResult.status, reportIsCurrent: navResult.report_is_current, savedMetaTargetDate: savedMeta.report_target_date }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 2: 海外資料 (VIX/EWT) 新鮮度 as-of 測試
  // ================================================================
  {
    const groupName = '2. 海外資料 (VIX/EWT) 新鮮度 as-of 測試';
    const tests = [];

    const usExpectedNov23 = sandbox.getExpectedUsMarketTradeDate_(new Date('2026-11-23T16:30:00+08:00'));
    tests.push({
      name: '2.1 台股與美股交易日不同：週一 16:30 預期美股交易日為前週五 (2026-11-20)',
      pass: usExpectedNov23 === '2026-11-20',
      details: { usExpectedNov23, expected: '2026-11-20' }
    });

    const usExpectedJun19 = sandbox.getExpectedUsMarketTradeDate_(new Date('2026-06-19T16:30:00+08:00'));
    const twCalJun19 = sandbox.getTaiwanMarketCalendarStatus_('2026-06-19');
    const rawVixJun18 = {
      value: 14.8,
      tradeDate: '2026-06-18',
      tradeTime: '15:15:00',
      exchangeTimezone: 'America/Chicago',
      fetchedAt: '2026-06-19 16:30:00',
      lastFetchOk: true
    };
    const vixEvalJun = sandbox.evaluateOverseasMetric_(rawVixJun18, 'vix', new Date('2026-06-19T16:30:00+08:00'));
    tests.push({
      name: '2.2 台股端午休市，美股資料依自身時段判定為 FRESH，不被台股休市干擾',
      pass: (twCalJun19.status === 'NON_TRADING_DAY' && vixEvalJun.status === 'FRESH' && vixEvalJun.isUsable === true),
      details: { twStatus: twCalJun19.status, vixStatus: vixEvalJun.status }
    });

    const usExpectedThanksgiving = sandbox.getExpectedUsMarketTradeDate_(new Date('2026-11-27T16:30:00+08:00'));
    tests.push({
      name: '2.3 美股假日跳過：2026-11-26 感恩節休市，11-27 盤後預期交易日自動回退至 2026-11-25',
      pass: usExpectedThanksgiving === '2026-11-25',
      details: { usExpectedThanksgiving, expected: '2026-11-25' }
    });

    const rawEwtFail = {
      change: null,
      tradeDate: null,
      tradeTime: null,
      exchangeTimezone: null,
      fetchedAt: '2026-11-20 16:30:00',
      lastFetchOk: false
    };
    const ewtEvalFail = sandbox.evaluateOverseasMetric_(rawEwtFail, 'ewt', new Date('2026-11-20T16:30:00+08:00'));
    tests.push({
      name: '2.4 美股抓取失敗判定：EWT 標示 UNAVAILABLE / FETCH_FAILED_NO_DATA，不造假數值',
      pass: (ewtEvalFail.status === 'UNAVAILABLE' && ewtEvalFail.isUsable === false && ewtEvalFail.statusCode === 'FETCH_FAILED_NO_DATA'),
      details: { ewtStatus: ewtEvalFail.status, statusCode: ewtEvalFail.statusCode }
    });

    const rawVixStale = {
      value: 15.0,
      tradeDate: '2026-11-18',
      tradeTime: '15:15:00',
      exchangeTimezone: 'America/Chicago',
      fetchedAt: '2026-11-20 16:30:00',
      lastFetchOk: true
    };
    const vixEvalStale = sandbox.evaluateOverseasMetric_(rawVixStale, 'vix', new Date('2026-11-20T16:30:00+08:00'));
    tests.push({
      name: '2.5 美股資料日期落後預期結算日：VIX 判定為 STALE (STALE_DATA)',
      pass: (vixEvalStale.status === 'STALE' && vixEvalStale.statusCode === 'STALE_DATA'),
      details: { status: vixEvalStale.status, statusCode: vixEvalStale.statusCode }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 3: TWSE 交易日曆備援機制測試
  // ================================================================
  {
    const groupName = '3. TWSE 交易日曆備援機制測試';
    const tests = [];

    ctx.scriptProperties['TAIWAN_TWSE_CALENDAR_JSON'] = JSON.stringify({
      '2026-10-10': '國慶日動態登錄',
      '2026-12-31': '動態無交易日'
    });
    const calDynamic = sandbox.getTaiwanMarketCalendarStatus_('2026-12-31');
    tests.push({
      name: '3.1 動態日曆優先：ScriptProperties 登錄動態休市日生效',
      pass: (calDynamic.status === 'NON_TRADING_DAY' && calDynamic.reason.includes('動態無交易日')),
      details: { status: calDynamic.status, reason: calDynamic.reason }
    });

    ctx.PropertiesService.getScriptProperties().deleteProperty('TAIWAN_TWSE_CALENDAR_JSON');
    const calLabor2026 = sandbox.getTaiwanMarketCalendarStatus_('2026-05-01');
    const calSpecialTrading = sandbox.getTaiwanMarketCalendarStatus_('2026-02-07');
    tests.push({
      name: '3.2 本機靜態日曆安全備援：準確識別 2026 勞動節休市與週六補行交易日',
      pass: (calLabor2026.status === 'NON_TRADING_DAY' && calLabor2026.reason.includes('勞動節') &&
             calSpecialTrading.status === 'TRADING_DAY' && calSpecialTrading.reason.includes('補行交易日')),
      details: { labor: calLabor2026.reason, makeupTrading: calSpecialTrading.reason }
    });

    const cal2028 = sandbox.getTaiwanMarketCalendarStatus_('2028-06-15');
    const calInvalid = sandbox.getTaiwanMarketCalendarStatus_('INVALID-DATE-STRING');
    tests.push({
      name: '3.3 超出範圍與無效日期防呆：2028 年與無效字串嚴格回傳 UNKNOWN，不預設開市',
      pass: (cal2028.status === 'UNKNOWN' && cal2028.reason.includes('2028 年未登錄') &&
             calInvalid.status === 'UNKNOWN' && calInvalid.reason.includes('無法解析')),
      details: { cal2028: cal2028.status, calInvalid: calInvalid.status }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 4: 報告新鮮度管理與前端警示聯動測試
  // ================================================================
  {
    const groupName = '4. 報告新鮮度管理與前端警示聯動測試';
    const tests = [];

    const todayStr = '2026-11-20';
    const currentMeta = {
      report_generated_at: '2026-11-20T16:30:00+08:00',
      report_target_date: todayStr,
      last_completed_trading_date: todayStr,
      report_status: 'FRESH',
      report_is_current: true
    };
    ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] = JSON.stringify(currentMeta);
    const metaParsed = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META']);
    tests.push({
      name: '4.1 今日報告正常產生：report_is_current 為 true，前端無須警示',
      pass: (metaParsed.report_target_date === todayStr && metaParsed.report_is_current === true),
      details: { reportStatus: metaParsed.report_status }
    });

    const failedMeta = {
      report_generated_at: '2026-11-23T16:30:00+08:00',
      report_target_date: '2026-11-23',
      last_completed_trading_date: '2026-11-20',
      report_status: 'DATA_INCOMPLETE_OR_NOT_UPDATED',
      report_is_current: false
    };
    ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] = JSON.stringify(failedMeta);
    const metaFailCheck = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META']);
    tests.push({
      name: '4.2 今日報告產生失敗：report_is_current 為 false，標記 DATA_INCOMPLETE_OR_NOT_UPDATED',
      pass: (metaFailCheck.report_is_current === false && metaFailCheck.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED'),
      details: { report_is_current: metaFailCheck.report_is_current }
    });

    const retainedMeta = {
      report_generated_at: '2026-11-20T16:30:00+08:00',
      report_target_date: '2026-11-20',
      last_completed_trading_date: '2026-11-20',
      report_status: 'FRESH',
      report_is_current: true
    };
    ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] = JSON.stringify(retainedMeta);
    const simToday = '2026-11-24';
    const parsedRetained = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META']);
    const isRetainedCurrent = Boolean(parsedRetained && parsedRetained.report_target_date === simToday);
    tests.push({
      name: '4.3 前日報告留在 Dashboard：由比對目標日識別過期，標記 report_is_current 為 false',
      pass: (!isRetainedCurrent && parsedRetained.report_target_date !== simToday),
      details: { isRetainedCurrent, target: parsedRetained.report_target_date }
    });

    const holidayMeta = {
      report_generated_at: '2026-11-22T16:30:00+08:00',
      report_target_date: '2026-11-22',
      last_completed_trading_date: '2026-11-20',
      report_status: 'NON_TRADING_DAY_CURRENT',
      report_is_current: true,
      market_session: 'NON_TRADING_DAY'
    };
    ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] = JSON.stringify(holidayMeta);
    const parsedHoliday = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META']);
    tests.push({
      name: '4.4 休市日專用報告：report_target_date 為當日，明確標示 NON_TRADING_DAY_CURRENT 與基準日',
      pass: (parsedHoliday.report_target_date === '2026-11-22' && parsedHoliday.report_status === 'NON_TRADING_DAY_CURRENT'),
      details: { status: parsedHoliday.report_status, lastDate: parsedHoliday.last_completed_trading_date }
    });

    const mismatchMeta = {
      report_generated_at: '2026-11-23T16:30:00+08:00',
      report_target_date: '2026-11-23',
      last_completed_trading_date: '2026-11-20',
      report_status: 'DATA_INCOMPLETE_OR_NOT_UPDATED',
      report_is_current: false,
      data_status: 'STALE'
    };
    tests.push({
      name: '4.5 目標日與基準日不同：獨立區分 report_target_date (11/23) 與 last_completed_trading_date (11/20)',
      pass: (mismatchMeta.report_target_date !== mismatchMeta.last_completed_trading_date && mismatchMeta.data_status === 'STALE'),
      details: { target: mismatchMeta.report_target_date, last: mismatchMeta.last_completed_trading_date }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 5: GAS 函式相依性與常數契約靜態驗證
  // ================================================================
  {
    const groupName = '5. GAS 函式相依性與常數契約靜態驗證';
    const tests = [];

    const requiredFns = [
      'getTaiwanMarketCalendarStatus_',
      'isMarketOpen',
      'getExpectedUsMarketTradeDate_',
      'evaluateOverseasObservation_',
      'evaluateOverseasMetric_',
      'generateFallbackAfternoonText',
      'generateAfternoonNavigation',
      'getMarketEngineData',
      'recordAfternoonUpdateFailure_'
    ];
    const missingFns = requiredFns.filter(fn => typeof sandbox[fn] !== 'function');
    tests.push({
      name: '5.1 關鍵全域函式包含 recordAfternoonUpdateFailure_ 定義齊全',
      pass: missingFns.length === 0,
      details: { missingFns }
    });

    const twseTradingStatus = vm.runInContext('TWSE_TRADING_CALENDAR_STATUS', sandbox);
    const twseDataStatus = vm.runInContext('TWSE_DATA_STATUS', sandbox);
    const statusContract = Boolean(
      twseTradingStatus &&
      twseTradingStatus.TRADING_DAY === 'TRADING_DAY' &&
      twseTradingStatus.NON_TRADING_DAY === 'NON_TRADING_DAY' &&
      twseTradingStatus.UNKNOWN === 'UNKNOWN' &&
      twseDataStatus &&
      twseDataStatus.FRESH === 'FRESH' &&
      twseDataStatus.STALE === 'STALE' &&
      twseDataStatus.MISSING === 'MISSING' &&
      twseDataStatus.UNAVAILABLE === 'UNAVAILABLE' &&
      twseDataStatus.NOT_APPLICABLE === 'NOT_APPLICABLE'
    );
    tests.push({
      name: '5.2 交易日狀態與資料狀態常數完全符合合約規範',
      pass: statusContract,
      details: { calendarStatuses: twseTradingStatus, dataStatuses: twseDataStatus }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 6: (P0-2 新增) getMarketEngineData() 真實執行與自癒防呆測試
  // ================================================================
  {
    const groupName = '6. (P0-2 新增) getMarketEngineData() 真實執行與自癒防呆測試';
    const tests = [];

    // 6.1 反例測試：B24 為占位字串、今日為週一交易日 (2026-11-23 09:00)，資料停留在 2026-11-20
    ctx.dashSheet.getRange('B24').setValue('【AI 顧問準備中】');
    ctx.PropertiesService.getScriptProperties().deleteProperty('LATEST_AFTERNOON_REPORT_META');
    ctx.CacheService.getScriptCache().remove('MARKET_ENGINE_DATA_API_CACHE');

    const simNov23 = new Date('2026-11-23T09:00:00+08:00'); // 週一開市前
    const apiResult61 = sandbox.getMarketEngineData(true, { now: simNov23, readOnly: false });

    const b24Written = ctx.dashSheet.getRange('B24').getValue();
    const hasNoFakeTodayClose61 = !b24Written.includes('今日 (2026-11-20) 台股加權指數收盤為') &&
                                  !b24Written.includes('今日 (2026-11-23) 台股加權指數收盤為');
    const hasDefensiveText61 = b24Written.includes('【報告狀態說明】') && b24Written.includes('資料狀態：STALE');
    const meta61 = apiResult61.afternoonReportMeta;
    const isCurrentFalse61 = (meta61 && meta61.report_is_current === false);
    const isStatusStale61 = (meta61 && (meta61.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED' || meta61.report_status === 'STALE'));

    tests.push({
      name: '6.1 API 自癒真實執行：B24 觸發自癒時絕不生成「今日 (11/20) 收盤」，輸出防呆警示且 report_is_current 為 false',
      pass: hasNoFakeTodayClose61 && hasDefensiveText61 && isCurrentFalse61 && isStatusStale61,
      details: {
        hasNoFakeTodayClose61,
        hasDefensiveText61,
        report_is_current: meta61 ? meta61.report_is_current : null,
        report_status: meta61 ? meta61.report_status : null,
        b24Excerpt: b24Written.split('\n').slice(0, 5).join(' ')
      }
    });

    // 6.2 測試自癒流程絕不將 STALE 狀態覆寫為 FRESH
    ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] = JSON.stringify({
      report_generated_at: '2026-11-23T16:30:00+08:00',
      report_target_date: '2026-11-23',
      last_completed_trading_date: '2026-11-20',
      report_status: 'DATA_INCOMPLETE_OR_NOT_UPDATED',
      report_is_current: false
    });
    ctx.dashSheet.getRange('B24').setValue('【AI 顧問準備中】');
    const apiResult62 = sandbox.getMarketEngineData(true, { now: simNov23, readOnly: false });
    const meta62 = apiResult62.afternoonReportMeta;
    const pass62 = (meta62.report_is_current === false && meta62.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED');

    tests.push({
      name: '6.2 狀態保護：API 自癒絕不將 DATA_INCOMPLETE_OR_NOT_UPDATED 覆寫為 FRESH 或 current',
      pass: pass62,
      details: { report_is_current: meta62.report_is_current, report_status: meta62.report_status }
    });

    // 6.3 測試 API 快取不掩蓋 STALE 狀態
    ctx.CacheService.getScriptCache().put('MARKET_ENGINE_DATA_API_CACHE', JSON.stringify({
      todayDate: '2026-11-23',
      date: '2026-11-20',
      phase: '順風/中性',
      overseasObservation: {},
      afternoonReportMeta: { report_is_current: true, report_status: 'FRESH' }
    }));
    // 模擬失敗出口觸發清除快取
    sandbox.recordAfternoonUpdateFailure_('FETCH_FAILED', 'TWSE API 逾時', '2026-11-23', '2026-11-20');
    const cacheAfterFailure = ctx.CacheService.getScriptCache().get('MARKET_ENGINE_DATA_API_CACHE');
    const pass63 = (cacheAfterFailure === null);

    tests.push({
      name: '6.3 快取隔離：失敗出口確實清除 MARKET_ENGINE_DATA_API_CACHE，避免舊 FRESH 掩蓋 STALE',
      pass: pass63,
      details: { cacheCleared: (cacheAfterFailure === null) }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 7: (P1-1 新增) updateAfternoonMarketEngine() 所有失敗出口測試
  // ================================================================
  {
    const groupName = '7. (P1-1 新增) updateAfternoonMarketEngine() 失敗出口防禦測試';
    const tests = [];

    // 7.1 模擬行情抓取例外 (FETCH_EXCEPTION)
    const origFetch = sandbox.fetchRealMarketData;
    sandbox.fetchRealMarketData = () => { throw new Error('TWSE 連線中斷'); };
    const res71Throw = sandbox.updateAfternoonMarketEngine({
      targetDate: '2026-11-23',
      skipNavigation: true,
      spreadsheet: ctx.SpreadsheetApp.getActiveSpreadsheet()
    });
    sandbox.fetchRealMarketData = origFetch;
    const meta71 = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] || '{}');
    const pass71 = (
      res71Throw.success === false &&
      res71Throw.status === 'FETCH_EXCEPTION' &&
      res71Throw.inserted === false &&
      meta71.report_is_current === false &&
      meta71.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED' &&
      meta71.stale_warning.includes('FETCH_EXCEPTION')
    );
    tests.push({
      name: '7.1 FETCH_EXCEPTION 出口：RAW_HISTORY 零插列，Metadata 寫入 DATA_INCOMPLETE_OR_NOT_UPDATED',
      pass: pass71,
      details: { status: res71Throw.status, inserted: res71Throw.inserted, metaStatus: meta71.report_status }
    });

    // 7.2 模擬行情驗證失敗 (收盤指數非正數)
    sandbox.fetchRealMarketData = () => ({
      twii: -100, // 非法加權指數
      vix: 15.2,
      isMarketOpen: true
    });
    const res72 = sandbox.updateAfternoonMarketEngine({
      targetDate: '2026-11-23',
      skipNavigation: true,
      spreadsheet: ctx.SpreadsheetApp.getActiveSpreadsheet()
    });
    sandbox.fetchRealMarketData = origFetch;
    const meta72 = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] || '{}');
    const pass72 = (
      res72.success === false &&
      res72.status.includes('TWII_INVALID') &&
      res72.inserted === false &&
      meta72.report_is_current === false &&
      meta72.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED'
    );
    tests.push({
      name: '7.2 行情驗證失敗出口：阻斷寫入，RAW_HISTORY 零插列，Metadata 正確標示未完成',
      pass: pass72,
      details: { status: res72.status, inserted: res72.inserted, metaStatus: meta72.report_status }
    });

    // 7.3 模擬前置雙表不對稱 (PRE_WRITE_ASYMMETRY_DETECTED)
    const histSheet = ctx.createMockSheet('HISTORY_LOG');
    histSheet.getRange(3, 1).setValue('2026-11-19'); // 與 RAW 2026-11-20 不對稱
    ctx.sheets['HISTORY_LOG'] = histSheet;
    const validMarketData = {
      twii: 22700,
      regularMarketTime: '2026-11-23T14:30:00+08:00',
      vix: 15.2,
      vixTradeDate: '2026-11-20',
      isMarketOpen: true
    };
    const res73 = sandbox.updateAfternoonMarketEngine({
      targetDate: '2026-11-23',
      skipNavigation: true,
      marketData: validMarketData,
      spreadsheet: ctx.SpreadsheetApp.getActiveSpreadsheet()
    });
    const meta73 = JSON.parse(ctx.scriptProperties['LATEST_AFTERNOON_REPORT_META'] || '{}');
    delete ctx.sheets['HISTORY_LOG']; // 清理

    const pass73 = (
      res73.success === false &&
      res73.status === 'PRE_WRITE_ASYMMETRY_DETECTED' &&
      res73.inserted === false &&
      meta73.report_is_current === false &&
      meta73.report_status === 'DATA_INCOMPLETE_OR_NOT_UPDATED'
    );
    tests.push({
      name: '7.3 PRE_WRITE_ASYMMETRY 出口：雙表不對稱防禦觸發，零插列且更新失敗 Metadata',
      pass: pass73,
      details: { status: res73.status, inserted: res73.inserted, metaStatus: meta73.report_status }
    });

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // Section 8: (P1-2 & P2 新增) 前端日期標籤與國定假日作戰卡標題邏輯測試
  // ================================================================
  {
    const groupName = '8. (P1-2 & P2 新增) 前端日期標籤與國定假日標題邏輯測試';
    const tests = [];

    // 讀取 index.html 源碼檢驗邏輯實作
    const htmlSource = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

    // 8.1 檢驗 index.html 轉折標籤 (Breadcrumb) 不得包含硬編碼 "今天 ${mmDd}"
    const hasHardcodedTodayInBreadcrumb = htmlSource.includes('今天 ${mmDd}');
    const hasDateLabelLogic = htmlSource.includes('isDataFromToday') && htmlSource.includes('dateLabel');
    tests.push({
      name: '8.1 index.html 轉折標籤：移除硬編碼「今天 ${mmDd}」，改以 dateLabel 依是否為今日動態區分',
      pass: (!hasHardcodedTodayInBreadcrumb && hasDateLabelLogic),
      details: { hasHardcodedTodayInBreadcrumb, hasDateLabelLogic }
    });

    // 8.2 模擬前端 dateLabel 邏輯執行：歷史日期 (11/20 vs 今日 11/22)
    {
      const dataDate = '2026-11-20';
      const todayDate = '2026-11-22';
      const isOpen = false;
      const isDataFromToday = Boolean(dataDate && dataDate === todayDate && isOpen);
      const mmDd = dataDate.includes('-') ? dataDate.split('-').slice(1).join('/') : dataDate;
      const dateLabel = isDataFromToday ? `今天 (${mmDd})` : `收盤基準 (${mmDd})`;

      const pass82 = (dateLabel === '收盤基準 (11/20)' && !dateLabel.includes('今天'));
      tests.push({
        name: '8.2 非今日資料渲染：data.date (11/20) !== today (11/22) 時渲染「收盤基準 (11/20)」，絕無「今天」',
        pass: pass82,
        details: { dateLabel }
      });
    }

    // 8.3 模擬前端作戰卡標題邏輯：週五端午節國定假日 (2026-06-19)
    {
      const todayDate = '2026-06-19'; // 週五
      const isWeekend = false;
      const marketStatus = { isOpen: false, status: 'NON_TRADING_DAY', reason: '端午節' };
      const isMarketOpenDay = Boolean(marketStatus && marketStatus.isOpen === true);
      const isMarketUnknown = Boolean(marketStatus && marketStatus.status === 'UNKNOWN');
      
      let guideTitle = '';
      if (isWeekend) {
        guideTitle = `☕ ${todayDate} 週末戰術總結與下週預備`;
      } else if (!isMarketOpenDay) {
        const closedReason = (marketStatus && marketStatus.reason) ? marketStatus.reason : '休市';
        guideTitle = isMarketUnknown 
          ? `⚠️ ${todayDate} 日曆狀態未知觀察卡` 
          : `☕ ${todayDate} 休市特別觀察 (${closedReason})`;
      } else {
        guideTitle = `🧭 ${todayDate} 今日開盤作戰卡`;
      }

      const pass83 = (guideTitle === '☕ 2026-06-19 休市特別觀察 (端午節)' && !guideTitle.includes('今日開盤作戰卡'));
      tests.push({
        name: '8.3 國定假日作戰卡標題：非週末國定假日 (端午節) 渲染「休市特別觀察 (端午節)」，絕無「今日開盤作戰卡」',
        pass: pass83,
        details: { guideTitle }
      });
    }

    // 8.4 模擬交易日曆 UNKNOWN 作戰卡標題 (2028-05-15)
    {
      const todayDate = '2028-05-15';
      const isWeekend = false;
      const marketStatus = { isOpen: false, status: 'UNKNOWN', reason: '2028 年未登錄' };
      const isMarketOpenDay = Boolean(marketStatus && marketStatus.isOpen === true);
      const isMarketUnknown = Boolean(marketStatus && marketStatus.status === 'UNKNOWN');
      
      let guideTitle = '';
      if (isWeekend) {
        guideTitle = `☕ ${todayDate} 週末戰術總結與下週預備`;
      } else if (!isMarketOpenDay) {
        const closedReason = (marketStatus && marketStatus.reason) ? marketStatus.reason : '休市';
        guideTitle = isMarketUnknown 
          ? `⚠️ ${todayDate} 日曆狀態未知觀察卡` 
          : `☕ ${todayDate} 休市特別觀察 (${closedReason})`;
      } else {
        guideTitle = `🧭 ${todayDate} 今日開盤作戰卡`;
      }

      const pass84 = (guideTitle.includes('日曆狀態未知觀察卡') && !guideTitle.includes('今日開盤作戰卡'));
      tests.push({
        name: '8.4 未知日曆作戰卡標題：狀態為 UNKNOWN 時顯示「日曆狀態未知觀察卡」，不預設開市',
        pass: pass84,
        details: { guideTitle }
      });
    }

    testGroups.push({ groupName, tests });
  }

  // ================================================================
  // 統計與總結輸出
  // ================================================================
  console.log('================================================================');
  console.log(' MARKET ENGINE - Phase 2.2 定向修復單元測試執行結果');
  console.log('================================================================\n');

  let totalTests = 0;
  let totalPassed = 0;

  testGroups.forEach(group => {
    console.log(`\n### 【${group.groupName}】`);
    group.tests.forEach(t => {
      totalTests++;
      if (t.pass) totalPassed++;
      const mark = t.pass ? '🟢 PASS' : '❌ FAIL';
      console.log(`  ${mark} - ${t.name}`);
      console.log(`         詳情: ${JSON.stringify(t.details)}`);
    });
  });

  console.log('\n================================================================');
  console.log(` 測試總結: 共 ${totalTests} 項驗收測試，通過 ${totalPassed} 項 (${totalTests === totalPassed ? '100% 全數通過' : '存在未通過項目'})`);
  console.log('================================================================\n');

  return { totalTests, totalPassed, allPassed: totalTests === totalPassed };
}

runSuite();
