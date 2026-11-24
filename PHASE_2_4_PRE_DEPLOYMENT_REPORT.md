# MARKET ENGINE｜Phase 2.4 部署前最終驗收報告

**驗收日期**：2026-11-24  
**驗收環境**：Node.js v24.18.0 / Windows  
**合規守則**：嚴格遵守唯讀防線，未執行 `git push`、未執行 `clasp push`、未進行雲端部署，未修改試算表與 Trigger。

---

## 最終判定：READY (具備部署條件，可授權執行部署)

經過完整單元測試執行、Git 工作目錄深度清查、機密資訊掃描、GAS 語法相容性驗證以及核心不變量核對，本專案之 Phase 2.2 定向修復完全符合預期契約，無任何阻斷性缺陷（No Blocking Issues），正式判定為 **READY**。

---

## 一、測試結果 (Test Results)

- **測試指令**：`node test_afternoon_defensive.js`
- **測試規模**：8 大核心模組，共 27 項驗收測試
- **執行結果**：**27 / 27 PASS (100% 全數通過，0 FAIL)**

| 測試模組 | 測試項目數 | 通過數 | 狀態 | 核心驗證項目 |
| :--- | :---: | :---: | :---: | :--- |
| **1. Scenario 5 深度複核** | 2 | 2 | 🟢 PASS | 阻斷今日收盤偽裝，呈現五大契約欄位與 STALE Metadata |
| **2. 海外資料 (VIX/EWT) 新鮮度 as-of** | 5 | 5 | 🟢 PASS | 台美交易日獨立判定、感恩節假日回退、抓取失敗 UNAVAILABLE |
| **3. TWSE 交易日曆備援機制** | 3 | 3 | 🟢 PASS | 動態日曆優先、2026 勞動節休市與補班日備援、超出範圍 UNKNOWN |
| **4. 報告新鮮度管理與前端警示** | 5 | 5 | 🟢 PASS | 今日/前日/休市報告新鮮度精確識別，目標日與基準日解耦 |
| **5. GAS 函式相依性與常數契約** | 2 | 2 | 🟢 PASS | `recordAfternoonUpdateFailure_` 齊全，狀態常數合規 |
| **6. getMarketEngineData() 真實自癒防呆** | 3 | 3 | 🟢 PASS | VM 沙盒真實執行，B24 觸發自癒時輸出防呆警示，快取隔離 |
| **7. updateAfternoonMarketEngine() 失敗出口** | 3 | 3 | 🟢 PASS | 行情例外、驗證失敗、雙表不對稱防禦觸發，零插列且更新失敗 Metadata |
| **8. 前端日期標籤與國定假日標題邏輯** | 4 | 4 | 🟢 PASS | 麵包屑動態 `dateLabel`，平日國定假日顯示休市特別觀察，UNKNOWN 警示 |

---

## 二、Git 工作目錄與 Diff 檢查結果 (Git Diff Inspection)

1. **修改檔案清單 (Tracked Files Modified)**：
   - `Market_Engine_GAS.js`
   - `index.html`
   （僅此二檔被修改，無任何非本次範圍之檔案變更）
2. **新增報告與測試檔案 (Untracked Files)**：
   - `PHASE_2_1_CODE_REVIEW_REPORT.md`（Code Review 報告）
   - `PHASE_2_2_REMEDIATION_REPORT.md`（修復施工報告）
   - `PHASE_2_3_INDEPENDENT_REVIEW.md`（獨立驗收報告）
   - `test_afternoon_defensive.js`（整合測試腳本）
3. **Git Diff 範圍精確性核驗**：
   - `index.html`：僅修改 4 處（新增 `#reportStaleNotice` 警示容器、`guideTitleEl` 開休市判斷、麵包屑 `dateLabel` 動態標籤、`tagTwiiElem` 顯示收盤日）。
   - `Market_Engine_GAS.js`：僅更動 TWSE 日曆表擴充、`generateFallbackAfternoonText` 參數防呆、`recordAfternoonUpdateFailure_` 函式新增、`updateAfternoonMarketEngine` 失敗出口掛載、以及 `getMarketEngineData` 自癒防呆阻斷。
4. **機密資訊與個資掃描 (Secrets & PII Scan)**：
   - 使用正規表達式檢索 `(?i)(api[_-]?key|secret|token|password|bearer|authorization)`，確認 Git Diff 中**無任何 API Key、Token、密碼或個人隱私資料**外洩。

---

## 三、GAS 部署相容性檢查結果 (Deployment Compatibility)

1. **JavaScript 語法檢驗 (Syntax Check)**：
   - 經 Node.js 執行 `new Function(code)` 動態語法剖析：**PASS (語法完全正確，無 SyntaxError)**。
2. **頂層函式重複宣告檢驗 (Duplicate Function Declarations)**：
   - 掃描所有 `function name()` 宣告：**PASS (零重複宣告)**。
3. **Google Apps Script V8 引擎相容性**：
   - 所有新增語法均為標準 ES6+（`const`, `let`, Arrow Functions, Template Literals, `Object.assign`），完全相容於 Google Apps Script 最新 V8 執行階段。
   - 無未經環境判斷直接執行的 Node.js 專用 API（如 `process.exit` 等）。跨平台輔助函式（`sha256Hex_` 等）皆已具備 `typeof Utilities !== 'undefined'` 之保護。

---

## 四、核心架構與業務規則不變性 (Invariants Verification)

- [x] **RAW_HISTORY 第 3 列基準唯一性**：始終代表最新完成之正式收盤交易日。
- [x] **07:30 海外資料唯讀隔離**：VIX/EWT 僅寫入 `ScriptProperties`，絕不寫入 `RAW_HISTORY`。
- [x] **無台股盤中即時價格**：台股加權指數僅在 16:30 收盤且通過時間戳驗證後才寫入。
- [x] **16:30 正式盤後 Commit**：歷史更新僅限盤後觸發。
- [x] **海外資料新鮮度獨立於台股**：以美股交易日與假日曆判定，不被台股開休市干擾。
- [x] **report_target_date 與 last_completed_trading_date 嚴格分離**：所有資料流均保留雙日期。
- [x] **資料不完整時絕不產生正常收盤報告**：防呆阻斷必定輸出 STALE 警示。

---

## 五、非阻斷事項 (Non-Blocking Items)

依據驗收規範，以下兩項列為已知非阻斷事項，不影響正式部署：

1. **三個尚未獨立建立專屬 Test Case 的失敗出口**：
   - `PRE_WRITE_BLANK_ROW_DETECTED`（第 3 列空白列殘留）
   - `WRITE_ABORTED_MIDWAY`（跨表寫入中途例外）
   - `POST_WRITE_VERIFICATION_FAILED`（寫入後核對不一致）
   - *評估*：上述 3 個出口與已實測通過的 3 個出口共用完全相同的 `recordAfternoonUpdateFailure_` 核心實作，且邏輯路徑一致，判定為低風險非阻斷事項。
2. **前端「今日開盤作戰卡」初始 DOM 佔位文字**：
   - `index.html` L711 原始靜態 HTML 中的佔位文字為 `<span id="actionGuideTitle">🧭 今日開盤作戰卡</span>`。
   - *評估*：在 API 資料載入完成後會立即被 L2020-L2031 依據日曆狀態覆寫為休市或未知觀察卡，僅在極短載入暫態存在，判定為非阻斷事項。

---

## 六、雲端部署後仍需實測項目 (Post-Deployment Verification Items)

本機環境無法模擬真實雲端外在環境，以下項目建議在正式部署後密切觀察：

1. **GAS Time-driven Trigger 實體雲端喚醒**：
   - 觀察 16:30 雲端定時觸發器執行紀錄（Apps Script Executions Log），確認執行時間在 6 分鐘配額內完成。
2. **TWSE OpenAPI 雲端即時連線**：
   - 觀察雲端發出 `UrlFetchApp` 請求時之延遲與是否有 IP 限流情況。
3. **Google 日曆外部連線**：
   - 觀察 `CalendarApp.getCalendarById()` 在雲端權限下的回應狀態。

---

## 七、驗收結論

**本專案已通過部署前全部檢查，判定為 READY。可正式授權執行 Git commit / push 與 clasp push 雲端部署。**
