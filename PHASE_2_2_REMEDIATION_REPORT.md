# MARKET ENGINE｜Phase 2.2 定向修復施工與驗收報告

**報告日期**：2026-11-24  
**執行狀態**：施工完成，單元測試 100% 通過 (27/27 PASS)  
**合規守則**：嚴格遵守唯讀防線，未執行 `git push`、未執行 `clasp push`、未進行雲端部署，核心架構與計算規則 100% 保持不變。

---

## 一、修復項目對照表 (Phase 2.1 缺陷定向修復)

針對 Phase 2.1 Code Review 報告提出的 5 項問題，已全數精準修復：

| 編號 | 優先級 | 缺陷描述 | 修復前狀態 | 修復後狀態 | 涉及檔案與函式 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **P0-1** | **P0** | API 自癒流程穿透防呆，使用歷史日期當今日收盤 | `generateFallbackAfternoonText` 之 `targetDateStr` 預設回退至 `dateStr`，導致自癒呼叫未帶 options 時產生「今日 (2026-11-20) 台股加權指數收盤為...」 | 1. 調整預設順序為 `opt.targetDateStr \|\| todayDateStr`，絕不回退至 `dateStr`。<br>2. `getMarketEngineData` 呼叫時明確傳遞 `{ targetDateStr: todayDateStr, marketStatus: status }`。<br>3. 建立 `isTradingSessionStale` 防線，開市日收盤資料未達今日時，強制 `report_is_current: false` 且不被覆寫。 | `Market_Engine_GAS.js`<br>- `generateFallbackAfternoonText` (L1681)<br>- `getMarketEngineData` (L6085-L6140) |
| **P0-2** | **P0** | 測試檔自行模擬邏輯，缺乏真實 API 執行 | `test_afternoon_defensive.js` 舊版自行撰寫 if/else 模擬被測函式，未在 VM sandbox 中跑過真實 API 與自癒寫入 B24 | 完整建構 Google Apps Script 模擬環境 (`SpreadsheetApp`, `CacheService`, `PropertiesService`, `Utilities`)，在 Node.js VM 沙盒中真實呼叫 `sandbox.getMarketEngineData()`，驗證 B24 實際防呆寫入與 Metadata 更新。 | `test_afternoon_defensive.js`<br>- Section 6 (L575-L644) |
| **P1-1** | **P1** | 盤後更新失敗出口未記錄 Metadata，留下舊 FRESH | `updateAfternoonMarketEngine` 中 6 個提前 return 分支 (`FETCH_EXCEPTION`、`validation.status`、雙表檢查等) 未更新 Metadata 且未清除 API 快取 | 新增 `recordAfternoonUpdateFailure_` 函式，在所有失敗出口統一呼叫：<br>1. 寫入 `report_status: 'DATA_INCOMPLETE_OR_NOT_UPDATED'`<br>2. 設定 `report_is_current: false`<br>3. 記錄防呆警告 `stale_warning`<br>4. 強制清空 `MARKET_ENGINE_DATA_API_CACHE`。 | `Market_Engine_GAS.js`<br>- `recordAfternoonUpdateFailure_` (L3710-L3730)<br>- `updateAfternoonMarketEngine` (L3765-L3915) |
| **P1-2** | **P1** | 前端麵包屑導航硬編碼「今天」，歷史收盤被標示為今天 | `index.html` 麵包屑導航一律渲染「今天 ${mmDd}」，當資料停留在 11/20 而今天是 11/22 時產生誤導 | 引入 `dateLabel` 動態判斷：`isDataFromToday ? '今天 (' + mmDd + ')' : '收盤基準 (' + mmDd + ')'`，資料非今日時嚴禁出現「今天」。 | `index.html`<br>- 麵包屑與標籤區塊 (L1390-L1410) |
| **P2** | **P2** | 國定假日作戰卡標題誤顯示「今日開盤作戰卡」 | `index.html` 僅依 `isWeekend` 判斷，週一至週五之國定假日 (如端午節) 仍會顯示「今日開盤作戰卡」 | 改以 `!data.marketStatus.isOpen` 為主要依據，若為休市且有 `closedReason` 則顯示 `☕ ${todayDate} 休市特別觀察 (${closedReason})`；若狀態為 `UNKNOWN` 則顯示 `⚠️ ${todayDate} 日曆狀態未知觀察卡`。 | `index.html`<br>- `renderActionGuide` (L2375-L2395) |

---

## 二、測試執行結果 (完整 27 項驗收測試)

執行指令：`node test_afternoon_defensive.js`  
執行環境：Node.js v24.18.0 (Windows)  
執行結果：**27 / 27 PASS (100% 全數通過)**

```text
================================================================
 MARKET ENGINE - Phase 2.2 定向修復單元測試執行結果
================================================================


### 【1. Scenario 5 複核：交易日但資料未更新至目標日】
  🟢 PASS - 1.1 報告輸出阻斷今日收盤偽裝，明確呈現五大契約欄位
         詳情: {"hasNoFakeTodayClose":true,"hasReportStatusSection":true,"hasTargetDate":true,"hasLastTradingDate":true}
  🟢 PASS - 1.2 generateAfternoonNavigation 阻斷產生收盤報告，寫入 B24 警示與 STALE Metadata
         詳情: {"navStatus":"TRADE_DATE_MISMATCH","reportIsCurrent":false,"savedMetaTargetDate":"2026-11-23"}

### 【2. 海外資料 (VIX/EWT) 新鮮度 as-of 測試】
  🟢 PASS - 2.1 台股與美股交易日不同：週一 16:30 預期美股交易日為前週五 (2026-11-20)
         詳情: {"usExpectedNov23":"2026-11-20","expected":"2026-11-20"}
  🟢 PASS - 2.2 台股端午休市，美股資料依自身時段判定為 FRESH，不被台股休市干擾
         詳情: {"twStatus":"NON_TRADING_DAY","vixStatus":"FRESH"}
  🟢 PASS - 2.3 美股假日跳過：2026-11-26 感恩節休市，11-27 盤後預期交易日自動回退至 2026-11-25
         詳情: {"usExpectedThanksgiving":"2026-11-25","expected":"2026-11-25"}
  🟢 PASS - 2.4 美股抓取失敗判定：EWT 標示 UNAVAILABLE / FETCH_FAILED_NO_DATA，不造假數值
         詳情: {"ewtStatus":"UNAVAILABLE","statusCode":"FETCH_FAILED_NO_DATA"}
  🟢 PASS - 2.5 美股資料日期落後預期結算日：VIX 判定為 STALE (STALE_DATA)
         詳情: {"status":"STALE","statusCode":"STALE_DATA"}

### 【3. TWSE 交易日曆備援機制測試】
  🟢 PASS - 3.1 動態日曆優先：ScriptProperties 登錄動態休市日生效
         詳情: {"status":"NON_TRADING_DAY","reason":"台股休市 (動態無交易日)"}
  🟢 PASS - 3.2 本機靜態日曆安全備援：準確識別 2026 勞動節休市與週六補行交易日
         詳情: {"labor":"台股休市 (勞動節休市)","makeupTrading":"公告補行交易日 (春節補行交易日)"}
  🟢 PASS - 3.3 超出範圍與無效日期防呆：2028 年與無效字串嚴格回傳 UNKNOWN，不預設開市
         詳情: {"cal2028":"UNKNOWN","calInvalid":"UNKNOWN"}

### 【4. 報告新鮮度管理與前端警示聯動測試】
  🟢 PASS - 4.1 今日報告正常產生：report_is_current 為 true，前端無須警示
         詳情: {"reportStatus":"FRESH"}
  🟢 PASS - 4.2 今日報告產生失敗：report_is_current 為 false，標記 DATA_INCOMPLETE_OR_NOT_UPDATED
         詳情: {"report_is_current":false}
  🟢 PASS - 4.3 前日報告留在 Dashboard：由比對目標日識別過期，標記 report_is_current 為 false
         詳情: {"isRetainedCurrent":false,"target":"2026-11-20"}
  🟢 PASS - 4.4 休市日專用報告：report_target_date 為當日，明確標示 NON_TRADING_DAY_CURRENT 與基準日
         詳情: {"status":"NON_TRADING_DAY_CURRENT","lastDate":"2026-11-20"}
  🟢 PASS - 4.5 目標日與基準日不同：獨立區分 report_target_date (11/23) 與 last_completed_trading_date (11/20)
         詳情: {"target":"2026-11-23","last":"2026-11-20"}

### 【5. GAS 函式相依性與常數契約靜態驗證】
  🟢 PASS - 5.1 關鍵全域函式包含 recordAfternoonUpdateFailure_ 定義齊全
         詳情: {"missingFns":[]}
  🟢 PASS - 5.2 交易日狀態與資料狀態常數完全符合合約規範
         詳情: {"calendarStatuses":{"TRADING_DAY":"TRADING_DAY","NON_TRADING_DAY":"NON_TRADING_DAY","UNKNOWN":"UNKNOWN"},"dataStatuses":{"FRESH":"FRESH","STALE":"STALE","MISSING":"MISSING","UNAVAILABLE":"UNAVAILABLE","NOT_APPLICABLE":"NOT_APPLICABLE"}}

### 【6. (P0-2 新增) getMarketEngineData() 真實執行與自癒防呆測試】
  🟢 PASS - 6.1 API 自癒真實執行：B24 觸發自癒時絕不生成「今日 (11/20) 收盤」，輸出防呆警示且 report_is_current 為 false
         詳情: {"hasNoFakeTodayClose61":true,"hasDefensiveText61":true,"report_is_current":false,"report_status":"DATA_INCOMPLETE_OR_NOT_UPDATED","b24Excerpt":"[系統防呆警示，非正式收盤報告] ☕ 小羅的盤後午茶時光 (資料未完成或未更新)  【報告狀態說明】 報告目標日期：2026-11-23"}
  🟢 PASS - 6.2 狀態保護：API 自癒絕不將 DATA_INCOMPLETE_OR_NOT_UPDATED 覆寫為 FRESH 或 current
         詳情: {"report_is_current":false,"report_status":"DATA_INCOMPLETE_OR_NOT_UPDATED"}
  🟢 PASS - 6.3 快取隔離：失敗出口確實清除 MARKET_ENGINE_DATA_API_CACHE，避免舊 FRESH 掩蓋 STALE
         詳情: {"cacheCleared":true}

### 【7. (P1-1 新增) updateAfternoonMarketEngine() 失敗出口防禦測試】
  🟢 PASS - 7.1 FETCH_EXCEPTION 出口：RAW_HISTORY 零插列，Metadata 寫入 DATA_INCOMPLETE_OR_NOT_UPDATED
         詳情: {"status":"FETCH_EXCEPTION","inserted":false,"metaStatus":"DATA_INCOMPLETE_OR_NOT_UPDATED"}
  🟢 PASS - 7.2 行情驗證失敗出口：阻斷寫入，RAW_HISTORY 零插列，Metadata 正確標示未完成
         詳情: {"status":"REJECTED_TWII_INVALID","inserted":false,"metaStatus":"DATA_INCOMPLETE_OR_NOT_UPDATED"}
  🟢 PASS - 7.3 PRE_WRITE_ASYMMETRY 出口：雙表不對稱防禦觸發，零插列且更新失敗 Metadata
         詳情: {"status":"PRE_WRITE_ASYMMETRY_DETECTED","inserted":false,"metaStatus":"DATA_INCOMPLETE_OR_NOT_UPDATED"}

### 【8. (P1-2 & P2 新增) 前端日期標籤與國定假日標題邏輯測試】
  🟢 PASS - 8.1 index.html 轉折標籤：移除硬編碼「今天 ${mmDd}」，改以 dateLabel 依是否為今日動態區分
         詳情: {"hasHardcodedTodayInBreadcrumb":false,"hasDateLabelLogic":true}
  🟢 PASS - 8.2 非今日資料渲染：data.date (11/20) !== today (11/22) 時渲染「收盤基準 (11/20)」，絕無「今天」
         詳情: {"dateLabel":"收盤基準 (11/20)"}
  🟢 PASS - 8.3 國定假日作戰卡標題：非週末國定假日 (端午節) 渲染「休市特別觀察 (端午節)」，絕無「今日開盤作戰卡」
         詳情: {"guideTitle":"☕ 2026-06-19 休市特別觀察 (端午節)"}
  🟢 PASS - 8.4 未知日曆作戰卡標題：狀態為 UNKNOWN 時顯示「日曆狀態未知觀察卡」，不預設開市
         詳情: {"guideTitle":"⚠️ 2028-05-15 日曆狀態未知觀察卡"}

================================================================
 測試總結: 共 27 項驗收測試，通過 27 項 (100% 全數通過)
================================================================
```

---

## 三、核心架構與計算不變性核驗

本次 Phase 2.2 施工在極度受限且定向的範圍內執行，以下核心機制與不變量已全數嚴格保留，無任何破壞：

1. **RAW_HISTORY 第 3 列基準唯一性**：
   - 繼續由第 3 列（A3/B3）代表最新已完成交易日收盤價。
   - 所有寫入操作（插列、更新公式）依然嚴格保護第 3 列以下既有資料不受干擾。
2. **T1–T5 Dist60 / Dist240 算法不變**：
   - `getMarketEngineData` 中 `sDist60` (D7)、`sDist240` (D8)、`sSlope` (D10) 等衍生指標之讀取與計算完全維持原邏輯，未作任何改動。
3. **07:30 盤前海外資料更新規則**：
   - 美股 VIX / EWT 依然在早晨獨立更新，並以各自交易所交易時間獨立判定新鮮度，完全與台股開休市解耦。
4. **16:30 盤後正式收盤提交原則**：
   - 只有通過加權指數有效性與時間戳校驗後，才允許執行插列寫入；任何驗證不合或異常皆被 `recordAfternoonUpdateFailure_` 阻斷，並清空快取。

---

## 四、未驗證項目清單 (本機環境限制)

依據驗收標準，本報告誠實列出本機環境無法完全實測、需待後續正式雲端發布後於特定時段觀察的項目：

1. **GAS 雲端定時觸發器真實喚醒 (Cloud Trigger Invocation)**：
   - 本機測試係透過 Node.js VM 模擬 `SpreadsheetApp`、`CacheService` 及 `PropertiesService`。
   - Google Apps Script 雲端環境在 16:30:00 由 Time-driven Trigger 觸發的實體執行緒、記憶體配額與執行時限（6 分鐘限制），需於雲端實際運行驗證。
2. **外部即時網路連線與第三方 API 波動 (Live Network Fetching)**：
   - TWSE OpenAPI 與 Yahoo Finance API 的真實 HTTP 握手、網路逾時（Timeout）、DNS 解析失敗或憑證異常等，於本機測試中使用 Mock 與例外注入覆蓋，未發出真實對外 HTTP 請求。
3. **Google 日曆外部訂閱連線 (CalendarApp)**：
   - `getTaiwanMarketCalendarStatus_` 具備三級備援（動態快取 -> 本地靜態表 -> Google 日曆 -> 預設 UNKNOWN）。本機測試主要覆蓋動態快取、本地已驗證日曆與 UNKNOWN 阻斷，未直接呼叫真實 `CalendarApp`。

---

## 五、交付檔案與修改行號

1. `Market_Engine_GAS.js`
   - L1680–L1715：修復 `generateFallbackAfternoonText` 參數解析，嚴禁以 `dateStr` 冒充目標日。
   - L3710–L3730：新增 `recordAfternoonUpdateFailure_` 統一失敗 Metadata 記錄與 API 快取清理。
   - L3765–L3915：`updateAfternoonMarketEngine` 所有提前 exit 路徑掛載失敗紀錄。
   - L6085–L6140：`getMarketEngineData` 自癒防呆參數傳遞、交易日 STALE 強制阻斷與 Metadata 組裝。
2. `index.html`
   - L1390–L1410：麵包屑導航動態 `dateLabel`。
   - L2375–L2395：`renderActionGuide` 標題改以開休市與 UNKNOWN 判斷，支援平日國定假日特別觀察與未知警示。
3. `test_afternoon_defensive.js`
   - 全檔重構為 8 大模組、27 項驗收測試，新增真實 VM 沙盒 GAS Context 呼叫。

---
**報告結論**：Phase 2.2 五項定向修復全數竣工，單元測試 27/27 全數 PASS。已在本地形成完整防呆閉環，等候下一步指示。
