# MARKET ENGINE｜Phase 2.1 唯讀程式碼差異複核報告

> **審查日期**：2026-11-24  
> **審查模式**：全程唯讀（未修改任何既有程式碼、未異動試算表、未執行 Git Commit/Push、未執行 Clasp Deploy）  
> **核心檢驗目標**：確認程式在真實執行路徑中，是否可能繞過資料日期檢查，將歷史舊資料偽裝成今日收盤報告，或讓前端錯誤顯示舊報告為最新報告。

---

## 一、檢查檔案及函式清單

| 檔案路徑 | 審查函式 / 元件 | 審查重點 |
|---|---|---|
| [Market_Engine_GAS.js](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js) | `generateFallbackAfternoonText` (L1675) | 備援文字輸出契約、目標日與資料基準日比對、今日收盤描述防呆 |
| [Market_Engine_GAS.js](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js) | `generateAfternoonNavigation` (L1953) | 收盤前置更新、日期核對防呆、Prompt 組裝、Gemini 調用後處理、Metadata 存儲 |
| [Market_Engine_GAS.js](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js) | `updateAfternoonMarketEngine` (L3692) | 日曆開休市分支、行情擷取驗證、RAW_HISTORY 插列、更新失敗各退出點之副作用 |
| [Market_Engine_GAS.js](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js) | `getMarketEngineData` (L5751) | API 快取管理、API 自癒（Self-healing）機制、Metadata 即時校驗、警示組裝 |
| [Market_Engine_GAS.js](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js) | `getExpectedUsMarketTradeDate_` (L314) | 美股交易日與假日判定、夏令/冬令結算時戳回推 |
| [Market_Engine_GAS.js](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js) | `evaluateOverseasMetric_` (L3127) | 美股 VIX/EWT 獨立時效評估、FRESH/STALE 狀態判定 |
| [index.html](file:///d:/Projects/Market_Engine/index.html) | `#reportStaleNotice` (L850, L2234) | 盤後報告新鮮度警示顯隱邏輯、`isMorning` 聯動狀態 |
| [index.html](file:///d:/Projects/Market_Engine/index.html) | `aiActiveStory` / `aiAdvisorCard` (L2216) | 盤前/盤後顧問文字接收與標題渲染 |
| [index.html](file:///d:/Projects/Market_Engine/index.html) | 戰情決策標題與轉折標籤 (L2023, L2113) | `今天` 與 `今日` 關鍵字於非交易日與舊資料下的渲染 |
| [test_afternoon_defensive.js](file:///d:/Projects/Market_Engine/test_afternoon_defensive.js) | 全套 17 項單元測試 (L1–L598) | 測試路徑真實性、Mock 覆蓋範圍、副作用斷言完整性 |

---

## 二、重要執行路徑的資料流分析

### 路徑 1：16:30 定時排程正常開市且收盤成功
1. Trigger 觸發 `updateAfternoonMarketEngine`。
2. 呼叫 `getTaiwanMarketCalendarStatus_` 確認為 `TRADING_DAY`。
3. 呼叫 `fetchRealMarketData` 並通過 `validateAfternoonMarketData_`。
4. 寫入 `RAW_HISTORY` 第 3 列（插列並更新頂部公式）。
5. 寫入後核對雙表一致性通過，觸發 `generateAfternoonNavigation({ alreadyUpdated: true })`。
6. `generateAfternoonNavigation` 讀取 `RAW_HISTORY` 第 3 列，確認 `dateStr === targetDateStr`。
7. 組裝開市專用 Prompt 呼叫 Gemini（或失敗轉入 Fallback 模板）。
8. 寫入 `DASHBOARD!B24`，並儲存 `report_is_current: true`、`report_status: 'FRESH'` 至 `LATEST_AFTERNOON_REPORT_META`。
9. 清除 `MARKET_ENGINE_DATA_API_CACHE`。

### 路徑 2：16:30 定時排程正常開市但收盤資料抓取失敗（⚠️ 存在斷鏈）
1. Trigger 觸發 `updateAfternoonMarketEngine`。
2. 行情驗證失敗（`validateAfternoonMarketData_` 回傳 `isValid: false`）。
3. 函式於 L3750 直接 `return { success: false, status: validation.status }`。
4. **斷鏈點**：未呼叫 `generateAfternoonNavigation`、未寫入 `DASHBOARD!B24`、未更新 `LATEST_AFTERNOON_REPORT_META`，亦未清除 `MARKET_ENGINE_DATA_API_CACHE`。
5. 前端開啟時，依賴 `getMarketEngineData` 進行兜底處理。

### 路徑 3：交易日但資料停留在前一交易日（Scenario 5 直呼導航）
1. 呼叫 `generateAfternoonNavigation({ targetDate: '2026-11-23' })`。
2. 檢測 `dateStr` (2026-11-20) !== `targetDateStr` (2026-11-23)。
3. 命中 L2148 防呆阻斷分支：
   - 調用 `generateFallbackAfternoonText` 帶入 `targetDateStr: '2026-11-23'`。
   - 輸出阻斷文字（包含【報告狀態說明】、標記 STALE、嚴禁偽裝今日收盤）。
   - 寫入 `DASHBOARD!B24`。
   - 儲存 `LATEST_AFTERNOON_REPORT_META`（`report_status: 'DATA_INCOMPLETE_OR_NOT_UPDATED'`, `report_is_current: false`）。
   - 回傳 `TRADE_DATE_MISMATCH` 中斷後續 AI 生成。

### 路徑 4：Web App API 查詢與自癒流程（⚠️ 存在重大洩漏漏洞）
1. 前端或外部呼叫 `getMarketEngineData()`。
2. 若命中快取且未過期，直接回傳。
3. 若快取未命中或已過期，重新讀取試算表。
4. 若 `DASHBOARD!B24` 內容符合 `isDefaultOrErrorAfternoon`（例如清空或為預設占位字串）：
   - L6034 觸發自癒呼叫 `generateFallbackAfternoonText`。
   - **重大漏洞**：呼叫端未傳遞 `options`，導致目標日折疊為資料日 (11/20)，重新生成「今日 (2026-11-20) 台股加權指數收盤為...」並覆寫 `DASHBOARD!B24`。

---

## 三、已確認安全的部分及程式碼位置

1. **`RAW_HISTORY` 第 3 列核心不變量獲得保全**：
   - [Market_Engine_GAS.js L2028](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L2028)：`rawData = rawSheet.getRange(3, 1, 7, 9).getValues()`，所有收盤指標（TWII, Dist60, Dist240, Slope, Delta）嚴格讀取自實體歷史第 3 列，未受污染。
2. **海外市場（VIX/EWT）獨立時效與交易日解耦**：
   - [Market_Engine_GAS.js L3135](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L3135)：`getExpectedUsMarketTradeDate_` 依美股自身時段（美東 16:00 收盤，台北時間次日 04:00/05:00 結算）與美股假日計算，不再直接沿用台股 `target_date`。
   - [Market_Engine_GAS.js L3818](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L3818)：海外資料存於 `ScriptProperties`，不回寫 `RAW_HISTORY`。
3. **休市日專用模板與歷史資料沿用宣告**：
   - [Market_Engine_GAS.js L1720](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L1720)：非交易日明確標註「今日 (YYYY-MM-DD) 台股休市 [原因]。以下市場數據沿用最近完成交易日 (YYYY-MM-DD)，非今日即時行情」，成交量明確標示 `NOT_APPLICABLE`。
4. **交易日曆驗證範圍越界防禦**：
   - [Market_Engine_GAS.js L219](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L219)：超出已驗證年份（2025–2027）且無動態登錄時，嚴格回傳 `UNKNOWN`，不預設開市。
5. **Scenario 5 在 `generateAfternoonNavigation` 主路徑阻斷成功**：
   - [Market_Engine_GAS.js L2148–L2210](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L2148-L2210)：當 `isTradingDay && dateStr !== targetDateStr`，確實能中斷並寫入含有五大契約欄位的警示文字。

---

## 四、發現的問題、嚴重程度及可重現條件

### 🔴 問題 1（嚴重程度：CRITICAL）
**`getMarketEngineData` 自癒路徑漏傳 `options`，導致目標日折疊，重新生成「今日收盤」舊資料覆寫 B24**

- **相關程式碼**：
  - [Market_Engine_GAS.js L6035–L6056](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L6035-L6056)：
    ```javascript
    if (isDefaultOrErrorAfternoon) {
      aiA = generateFallbackAfternoonText(
        lastStockDataDate,
        data.twii,
        data.twii,
        data.phase,
        data.dist60,
        ewtEval.hasValue ? data.ewtChange : '尚無可用資料',
        vixEval.hasValue ? data.vix : '尚無可用資料',
        { ewtText: ewtEval.statusMessage, vixText: vixEval.statusMessage, hasFailed: !vixEval.isUsable || !ewtEval.isUsable },
        { isOfficial: !isDefaultOrErrorMorning, text: aiM }
        // ❌ 缺失第 10 個參數 options: { targetDateStr: todayDateStr, marketStatus: status }
      );
      if (!isReadOnly) {
        try { dashboardSheet.getRange('B24').setValue(aiA); } catch (e) {}
      }
    }
    ```
  - [Market_Engine_GAS.js L1681](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L1681)：
    ```javascript
    const targetDateStr = opt.targetDateStr || dateStr || todayDateStr;
    const calendarStatus = opt.marketStatus || getTaiwanMarketCalendarStatus_(targetDateStr);
    ```
- **問題根因**：
  `generateFallbackAfternoonText` 的第 10 個參數 `options` 未傳遞。L1681 中因 `opt.targetDateStr` 為 undefined，運算子順序使得 `targetDateStr` 直接取用 `dateStr` (`lastStockDataDate` = 2026-11-20)。
  這導致 `targetDateStr` 被強制設定為 `2026-11-20`，進而使得 `dateStr !== targetDateStr` 判定為 `false`（2026-11-20 === 2026-11-20）。防呆分支被完全繞過，直接墜入 Case 4 開市收盤模板！
- **可重現條件**：
  1. 在交易日（如 2026-11-23），`RAW_HISTORY` 資料停留在 2026-11-20。
  2. `DASHBOARD!B24` 出現「準備中」、「未設定」或空白。
  3. 使用者訪問網頁觸發 `getMarketEngineData()`。
- **實際重現輸出**：
  ```text
  [系統備援文字，非正式 AI 分析]
  ☕ 小羅的盤後午茶時光

  【今日收盤總覽】
  今日 (2026-11-20) 台股加權指數收盤為 22,700.00，較前一交易日 上漲 100.00 點 (+0.44%)，市場位階判定為「順風/中性」。
  ```
  並且該字串被 `setValue(aiA)` 實體寫入 `DASHBOARD!B24`，造成歷史資料偽裝為今日收盤！

---

### 🟠 問題 2（嚴重程度：HIGH）
**前端 `index.html` 位階轉折標籤硬編碼「今天」，將歷史收盤日冠以「今天」字樣**

- **相關程式碼**：
  - [index.html L2101 & L2113](file:///d:/Projects/Market_Engine/index.html#L2101-L2113)：
    ```javascript
    const mmDd = data.date && data.date.includes('-') ? data.date.split('-').slice(1).join('/') : '今天';
    ...
    transContainer.innerHTML = `
      ...
      <span class="badge-curr" ...>
        ${currStyle.emoji} 今天 ${mmDd}：${currFullName} (持續 ${currentDays} 天)
      </span>
    `;
    ```
- **問題根因**：
  L2113 直接將 `今天` 與 `mmDd`（來自 `data.date` 即 `RAW_HISTORY` 第 3 列日期）字串拼接。當今天為週六、週日（11/21、11/22）或週一收盤前（11/23），`data.date` 為 11/20，畫面直接渲染出：
  `🔥 今天 11/20：T4 過熱 (持續 5 天)`。
- **可重現條件**：
  任何在非交易日或當日未完成收盤時打開前端頁面，轉折標籤一律將前一交易日稱為「今天」。

---

### 🟠 問題 3（嚴重程度：HIGH）
**16:30 行情更新失敗時，`updateAfternoonMarketEngine` 各異常退出點未更新 Metadata 亦未清除 API 快取**

- **相關程式碼**：
  - [Market_Engine_GAS.js L3738–L3756](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L3738-L3756)：
    ```javascript
    const validation = validateAfternoonMarketData_(realData, targetDate);
    if (!validation.isValid) {
      Logger.log(`[Afternoon Update] 行情資料驗證未通過...`);
      return { success: false, status: validation.status, reason: validation.reason, inserted: false };
    }
    ```
- **問題根因**：
  在 `updateAfternoonMarketEngine` 中，共有 6 處 failure return（行情異常、驗證失敗、空白列、不對稱、寫入異常、寫入後核對失敗）。這些分支**全部沒有更新 `LATEST_AFTERNOON_REPORT_META`**，亦**未清除 `MARKET_ENGINE_DATA_API_CACHE`**。
  當 16:30 抓取失敗時，`ScriptProperties` 中的 `LATEST_AFTERNOON_REPORT_META` 仍保留前一日的完整舊內容。雖然 `getMarketEngineData` 在讀取時會比對 `report_target_date === todayDateStr`，但若 API 快取（TTL 300 秒）尚未過期，前端將在收盤後最多 5 分鐘內完全看不到任何失敗警示。

---

### 🟡 問題 4（嚴重程度：MEDIUM）
**Gemini 生成之 AI 文本缺乏後置合約驗證（Post-Generation Defense）**

- **相關程式碼**：
  - [Market_Engine_GAS.js L2390–L2417](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L2390-L2417)：
    ```javascript
    let aiText = callGeminiAPIUniversal(prompt);
    let isOfficialAi = true;
    if (!aiText) {
      isOfficialAi = false;
      aiText = generateFallbackAfternoonText(...);
    }
    dashSheet.getRange("B24").setValue(aiText);
    ```
- **問題根因**：
  若 Gemini API 成功回傳（`aiText` 非空），程式未經任何關鍵字或正則驗證，便直接認定為 `isOfficialAi = true` 並寫入 `DASHBOARD!B24`。
  若 Gemini 在非交易日或特殊休市日產生幻覺，違背 Prompt 限制而輸出了「今日收盤加權指數」或編造成交量數字，後端防禦完全穿透。

---

### 🟡 問題 5（嚴重程度：MEDIUM）
**前端作戰卡標題於「非週末之國定假日休市」誤標為「今日開盤作戰卡」**

- **相關程式碼**：
  - [index.html L2020–L2024](file:///d:/Projects/Market_Engine/index.html#L2020-L2024)：
    ```javascript
    if (isWeekend) {
      guideTitleEl.textContent = `☕ ${todayDate} 週末戰術總結與下週預備`;
    } else {
      guideTitleEl.textContent = `🧭 ${todayDate} 今日開盤作戰卡`;
    }
    ```
- **問題根因**：
  僅以 `isWeekend`（週六/週日）判斷，未參考後端 `data.marketStatus.isOpen`。當遇週一至週五國定假日（如 2026-05-01 勞動節、2026-06-19 端午節），`isWeekend` 為 false，標題仍顯示為「今日開盤作戰卡」，與市場實際休市事實矛盾。

---

### ⚪ 問題 6（嚴重程度：LOW）
**`generateFallbackAfternoonText` 內建歷史遺留之硬編碼指數兜底**

- **相關程式碼**：
  - [Market_Engine_GAS.js L1684–L1685](file:///d:/Projects/Market_Engine/Market_Engine_GAS.js#L1684-L1685)：
    ```javascript
    if (!twiiClose || twiiClose === '43,119.75') twiiClose = '46,164.72';
    if (!dist60 || dist60 === '-0.87%') dist60 = '+2.71%';
    ```
- **問題根因**：
  若上游傳入空值，會被強制覆寫為 `46,164.72` 與 `+2.71%`。應改為標示 `UNAVAILABLE` 或由呼叫端明確拒絕，避免輸出不實魔術數字。

---

## 五、測試未涵蓋的風險與盲點（`test_afternoon_defensive.js`）

在審查 [test_afternoon_defensive.js](file:///d:/Projects/Market_Engine/test_afternoon_defensive.js) 時，發現以下嚴重測試盲點：

1. **Section 4 虛擬重寫邏輯，未真正執行 `sandbox.getMarketEngineData()`**：
   - 在 `test_afternoon_defensive.js` L431–L480 中，測試案例標註為「模擬 getMarketEngineData 在當日盤後呼叫」，但程式碼內部**根本沒有呼叫 `sandbox.getMarketEngineData()`**，而是自行在測試檔中撰寫 `if (!isCurrent) { meta.report_status = 'STALE' ... }`。
   - **後果**：測試僅驗證了「測試者自己寫的 if 邏輯」，完全沒有執行真實的 `getMarketEngineData` 函式。這直接導致【問題 1】（L6035 自癒路徑生成錯誤收盤文字覆寫 B24）在測試中完全未被揭露！
2. **`alreadyUpdated: true` 繞過核心收盤管線測試**：
   - Section 1.2 中測試 `generateAfternoonNavigation` 時，傳入了 `alreadyUpdated: true`。這直接跳過了 L1988–L2025 的「自動連動 `updateAfternoonMarketEngine`」核心檢查邏輯。
3. **前端 DOM 與 `index.html` 渲染未納入自動化測試**：
   - 測試套件僅在 Node.js 中以 vm 載入 `Market_Engine_GAS.js`，完全未載入 `index.html`。導致【問題 2】（`今天 ${mmDd}`）與【問題 5】（國定假日誤標「今日開盤作戰卡」）無法被現有測試捕獲。

---

## 六、是否需要 Phase 2.2 修正

**強烈建議：必須進行 Phase 2.2 定向修復。**

### 必須修正之清單：
1. **修復 `Market_Engine_GAS.js` L6035**：呼叫 `generateFallbackAfternoonText` 時必須完整傳入 `options: { targetDateStr: todayDateStr, marketStatus: status }`，並修正 L1681 預設優先權為 `opt.targetDateStr || todayDateStr || dateStr`，嚴禁在未指定目標日時代入歷史資料日。
2. **修復 `index.html` L2101/L2113**：移除硬編碼的 `今天` 字樣。若 `data.date !== todayDate`，應顯示 `基準日 ${mmDd}` 或 `收盤日 ${mmDd}`，只有在 `data.date === todayDate` 且為交易日時方可顯示 `今天`。
3. **修復 `index.html` L2020**：作戰卡標題應依據 `data.marketStatus.isOpen` 判斷，若非開市日（無論週末或國定假日）應統一顯示為休市/週末作戰卡。
4. **補強 `updateAfternoonMarketEngine` 異常退出點**：在抓取或驗證失敗時，寫入失敗狀態至 `LATEST_AFTERNOON_REPORT_META` 並清除 `MARKET_ENGINE_DATA_API_CACHE`。
5. **重構 `test_afternoon_defensive.js`**：真實執行 `sandbox.getMarketEngineData()`，補齊對自癒邏輯與快取失效的實體測試。

---

## 七、最終審查結論

# ❌ FAIL（未通過，存在防呆穿透風險）

### 結論判定依據：
1. **後端自癒路徑存在實體漏洞**：在 `getMarketEngineData` 的真實執行路徑中，確實存在繞過資料日期檢查，將歷史舊資料偽裝成今日收盤報告並覆寫 `DASHBOARD!B24` 的行為（問題 1，已實證重現）。
2. **前端顯示存在誤導性硬編碼**：`index.html` 在非交易日或未更新時，直接將前一交易日標示為「今天」（問題 2、問題 5）。
3. **測試套件存在掩蓋性盲點**：`test_afternoon_defensive.js` 未真正執行 `getMarketEngineData`，宣稱 100% 通過但實質未覆蓋真實 API 執行路徑。

**依本次驗收複核規範，嚴禁在修復上述問題前進行 Git push、Clasp push 或雲端部署。**
