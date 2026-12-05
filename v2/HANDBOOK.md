# MARKET ENGINE 2.0 — Operation Handbook & Architecture Index

本手冊為 Market Engine 2.0 開發團隊與協作者的日常操作指引與架構索引手冊。

---

## 1. 協作與作業流程索引

Market Engine 2.0 嚴格遵循三方協作機制（Product Owner、Engineering Agent、Architecture Reviewer）與「十步工程作業循環」。

- **詳細工程規範全文**：請參閱 [ENGINEERING_PROTOCOL.md](docs/operations/ENGINEERING_PROTOCOL.md)。
- **核心紀律摘要**：
  - 未經 PO 授權，禁止變更程式碼、修改分支或變更設定。
  - 量化運算引擎為唯一權威來源，AI 絕不修改或覆蓋量化數值。
  - 嚴格落實 1.0 與 2.0 系統隔離（不複用 1.0 Clasp/GAS，不污染根目錄）。
  - 重大里程碑實施 Visual-First Preview 視覺驗收。

---

## 2. 系統架構與文件索引

2.0 遵循「文件與合約先行」原則，架構文件依序建立並受嚴格版本控制：

| 順序 | 文件名稱 | 路徑 | 狀態 | 核心說明 |
| :---: | :--- | :--- | :---: | :--- |
| **0** | **Product Scope** | [PRODUCT_SCOPE.md](docs/product/PRODUCT_SCOPE.md) | **Approved** | 產品定位、五大核心問題與 11 項絕對不可變更邊界。 |
| **1** | **System Architecture** | [SYSTEM_ARCHITECTURE.md](docs/architecture/SYSTEM_ARCHITECTURE.md) | **In Review (`Draft 1.1`)** | 六層架構、無循環依賴之七大模組、跨管線純函式套件、As-of Time 語意與日誌治理。 |
| **2** | **Data Contract** | [DATA_CONTRACT.md](docs/architecture/DATA_CONTRACT.md) | **In Review (`Draft 1.1`)** | 十一大正式資料合約（含 `AIExplanationOutput`）、版本矩陣、時區/過期精算與防穿越範例。 |
| **3** | **Architecture Decisions** | `docs/architecture/ARCHITECTURE_DECISIONS.md` | *Pending* | 重大技術選型與架構決策紀錄 (ADR)。 |

### 2.1 資料來源選型原則：Google-First Data Strategy

MARKET ENGINE 2.0 未來新增任何資料來源，必須優先評估 Google 生態系服務，依下列優先順序進行評估：

1. **`GOOGLEFINANCE`**
2. **Google Sheets 原生資料能力**
3. **Google 官方 API / Google Cloud 資料服務**
4. **其他第三方資料供應商**（僅在 Google 生態系無法滿足技術、品質或授權需求時考慮）

**強制治理紀律**：
- **非無條件採用**：Google 優先僅決定評估順序，不代表無條件採用；所有候選來源皆須驗證資料品質、歷史完整性、更新頻率、穩定性及使用條款。
- **底層授權不自動繼承**：不可因為資料能透過 Google 服務取得，即推定底層第三方資料（如 Cboe 指數、交易所行情）具有任意儲存、公開展示或再散布權利。
- **禁止無聲混用**：不同資料來源不得無聲混用；跨來源切換或補值必須顯式標記並經審查核准。
- **強制溯源中繼資料**：所有正式資料管線必須記錄 `provider`、`source`、`observation_date`、`retrieved_at` 及資料品質狀態（`quality_status`）。
- **已驗收來源保護**：不得因 Google-First 原則而擅自替換已通過驗收的資料來源（例如 `TWII` 已採用 TWSE 官方資料管線，維持不變）。

### 2.2 Market Phase Engine v0.1（TWII）正式決策與規則紀錄

> 本節為 Market Phase Engine v0.1 的唯一正式規則與觀察紀錄，不另建平行規格文件。

- **PO 核准參數與決策日期（`2026-12-03`）**：
  - **設定檔與版本**：`v2/config/market_phase_thresholds_v0.1.0.json`（`threshold_config_version: "phase-a-plus-sym-v0.1.0"`）
  - **判定標的與管線**：僅限 `TWII`（Operational Pipeline，既有 TWSE `MI_5MINS_HIST` 價格指數，不含 0050 / EWT / VIX）
  - **狀態轉換模型**：**A+ 對稱完整版（`A_PLUS_SYMMETRIC_COMPLETE`）**
  - **Hysteresis 遲滯緩衝**：`b = ±1.0%`（`0.01`）
  - **連續確認日數**：`K = 3` 個交易日（候選回到原狀態即歸零重置；中途切換新候選則自 1 重算）
  - **`INDETERMINATE` 進入與退出**：任一前置守衛失敗立即進入（`K = 0`、歸零待確認計數）；守衛恢復後須連續 `K_exit = 3` 個有效交易日同為同一基礎 0% 結構候選始可退出
  - **`risk_regime` 契約缺口揭露**：依 `DATA_CONTRACT.md` §2.4 保留 `risk_regime` 欄位並固定輸出 `"INDETERMINATE"`（標記 `risk_regime_mapping_status: "UNMAPPED_PENDING_PO"`），映射另案處理，嚴禁自行捏造 `LOW_STRESS` / `MODERATE` / `ELEVATED` / `EXTREME_STRESS`。

- **A+ 對稱完整版狀態轉換規則**（輸入：`MS = (MA60-MA240)/MA240`、`D60 = Dist60`、`D240 = Dist240`、`b = 0.01`）：
  - **前置守衛（優先）**：上游品質非 `FRESH_VALID`、必要指標缺失、暖機樣本 `< 240` 或設定無效 → **立即 `INDETERMINATE`**。
  - **初始化 / 退出 `INDETERMINATE`（基礎 0% 結構）**：`MS>=0 & D240>=0 & D60>=0` → `BULL`；`MS<0 & D240<0 & D60<0` → `BEAR`；`D60<0 & (MS>=0 | D240>=0)` → `CORRECTION`；`D60>=0 & (MS<0 | D240<0)` → `RECOVERY`。
  - **由 `BULL` 出發**：`MS<=-b & D240<=-b & D60<=-b` → `BEAR`；`D60<-b` → `CORRECTION`；`MS<-b & D60>=-b` → `RECOVERY`；其餘維持 `BULL`。
  - **由 `BEAR` 出發**：`MS>=+b & D240>=+b & D60>=+b` → `BULL`；`D60>=+b` → `RECOVERY`；`MS>=+b & D60<+b` → `CORRECTION`；其餘維持 `BEAR`。
  - **由 `CORRECTION` 出發**：`MS<=-b & D240<=-b & D60<=0` → `BEAR`；`MS>=0 & D240>=0 & D60>=+b` → `BULL`；`MS<0 & D60>=+b` → `RECOVERY`；其餘維持 `CORRECTION`。
  - **由 `RECOVERY` 出發**：`MS>=+b & D240>=+b & D60>=0` → `BULL`；`MS<0 & D240<0 & D60<-b` → `BEAR`；`MS>=0 & D60<-b` → `CORRECTION`；其餘維持 `RECOVERY`。

- **原始 A+ 研究與獨立重算驗證摘要（TWII `2008-01-02`～`2026-12-03`，4,646 交易日＋2007 暖機 247 日）**：
  - **全期穩定度**：98 次轉換（**5.17 次/年**）、`<=5` 日短狀態 **3.1%**、10 日內反轉率 **9.2%**；天數佔比 `BULL 49.0% / RECOVERY 15.6% / CORRECTION 20.1% / BEAR 15.3%`。
  - **IS vs OOS**：IS（2008–2018）`5.67 次/年`（反轉率 `9.5%`）；OOS（2019–2026）`4.46 次/年`（反轉率 `8.6%`），無樣本外退化。
  - **對稱版差異與零前視證明**：對稱完整版與原始 A+ 僅 41 日（0.88%）轉空時點微差，整體切換頻率與反轉率一致；10 個歷史截斷點前綴不變性測試 **0 差異**（嚴格零 Lookahead Bias）。

- **已知限制與觀察事項**：
  1. **高檔寬幅洗盤區**（如 2018 年 1–10 月）會引發多次 `BULL ↔ CORRECTION` 輪動。
  2. **極速 V 型閃崩**（如 2020 COVID、2025 Q2）因 60/240 均線慣性，`BEAR` 確認會滯後至急跌尾聲或反彈初期。
  3. **長期箱型盤整**（如 2012–2013）無獨立 `SIDEWAYS` 類別，呈現階段輪動。
  4. **價格指數口徑**：`MI_5MINS_HIST` 為價格指數（非含息總報酬），6–8 月除權息旺季點數蒸發會略壓低乖離率。
  5. **`twseCalendar.js` 缺漏與 `risk_regime` 缺口**：`twseCalendar.js` 2025–2026 實證盤點尚漏列 7 個無交易平日待另案核對公告；`risk_regime` 映射尚未定案。

- **模型調整與版本演進紀錄表（未來修改必填）**：

| 版本 | 日期 | 修改理由 | 關鍵參數變更 | 驗證結果 | 核准人 |
| :--- | :---: | :--- | :--- | :--- | :---: |
| `phase-a-plus-sym-v0.1.0` | 2026-12-03 | 初版上線（PO 核准 A+ 對稱完整版） | `b=±1.0%, K=3, K_exit=3, risk_regime=UNMAPPED` | Unit 10/10 + Phase 6/6 + E2E 6/6 = **22/22 PASS**；零前視驗證通過 | Product Owner |

- **線上 Preview 部署紀錄（2.0 Preview，非正式 Release，尚待 PO 視覺驗收）**：
  - **部署日期**：`2026-12-03`
  - **既有 GitHub Pages 網址（沿用不變）**：`https://voyagermartin.github.io/Market_Engine/v2/`
  - **LIVE 管線實跑結果（349 個真實交易日，`2025-07-01`～`2026-12-03`）**：最新收盤 `42,043.09`、`MA60: 44,817.15`、`MA240: 39,879.24`、`MA_Spread: +12.38%`、`Dist60: -6.19%`、`Dist240: +5.43%`、`MarketPhase: CORRECTION`（修正階段，連續 23 日）、`data_quality: FRESH_VALID`、`risk_regime: INDETERMINATE`（未定案・另案處理）。
  - **測試結果**：`22/22 PASS`（TWII Pipeline 10/10、Market Phase Engine 6/6、E2E 6/6）。
  - **部署 Commit Hash**：`258f35f5bd6fcf61093fdead206e4460bfab9686`（功能實作）、`49a55b1bf9f6c965e31f0fcb20bf71f0dcfd80f7`（台股紅漲綠跌樣式調整）
  - **線上實測驗證結果**：`PASS`（Run `#47134861296` 上線驗證 LIVE / STALE / MOCK 與 1.0 根目錄保護全數通過；尚待 PO 視覺驗收）。
  - **最新資料刷新紀錄（`2026-12-05`）**：已執行既有 `run_twii_pipeline.js` 更新至 `2026-12-04` 官方收盤（350 交易日、收盤 `40,963.46`、漲跌 `-2.57%`、`MA60: 44,724.02`、`MA240: 39,933.34`、`Dist60: -8.41%`、`Dist240: +2.58%`、`MarketPhase: CORRECTION` 連續 24 日、Commit `8fce857`）。
  - **版本聲明**：本模型為持續觀察與檢討之 v0.1 客觀規則，**不宣稱為永久正確或具未來預測保證**；本次僅為 2.0 線上 Preview 更新，尚待 PO 視覺驗收，不影響 Market Engine 1.0。

### 2.3 TWII Data Operations Repair（部署修復・新鮮度防呆・每日自動更新）

- **12/03 停滯根因**：GitHub Pages 僅發布靜態 JSON，既有 `deploy-v2-pages.yml` 不執行 `run_twii_pipeline.js`，且 Repo 原無每日排程，資料更新完全依賴人工執行與推送；另靜態快照內 `FRESH_VALID` 為產出時狀態，前端原未依當下日期重算過期。
- **GitHub Pages 部署失敗根因與修復（Phase A）**：
  - Run `#47506475427`（`8fce857`）與 `#47506618395`（`0f1db46`）於單 Job 同秒 `upload-pages-artifact` 後立即 `deploy-pages` 觸發 GitHub 錯誤 `Deployment failed, try again later.`。
  - 修復（Commit `9705ac9`）：將 `.github/workflows/deploy-v2-pages.yml` 拆分為最小權限 `build`（`contents: read`）+ `deploy`（`pages: write`、`id-token: write`）雙 Job、加入 15 秒暫時性失敗重試、新增 `workflow_call` 介面供資料更新管線複用，並打包 `core/twseCalendar.js`。Run `#47507084453` 一次通過，線上即時更新為 `2026-12-04`（`40,963.46`，`-2.57%`，`CORRECTION` 連續 24 日）。
- **Data Freshness Guard（Phase B）**：
  - 於 `v2/src/core/twseCalendar.js` 實作 `evaluateClientFreshness()` 並接入 `v2/prototype/assets/app.js`，以 `Asia/Taipei` 即時區分 `FRESH` / `PENDING_CLOSE` / `STALE` / `UNKNOWN` / `ERROR`，與快照產出態 `snapshot_quality_code` 明確分離。
  - 前端顯式呈現「應有交易日、實際觀測日、最後成功更新、即時新鮮度」；當 `STALE` / `UNKNOWN` / `ERROR` 時顯示警示、保留原始數值供診斷、將 Market Phase 降級為 `INDETERMINATE`、阻斷正式訊號且絕不回退 MOCK。
  - 日曆來源與限制：`twseCalendar.js` 為靜態維護表（`2025-01-01`～`2026-12-31`，已補齊 2025–2026 實證無交易平日），超出涵蓋期或日曆模組缺失一律降級 `UNKNOWN`（絕不默認 `FRESH`）。
- **每日自動更新流程與安全保護（Phase C）**：
  - 新增獨立 Workflow `.github/workflows/refresh-twii-data.yml`（排程 `0 8 * * 1-5` UTC = 台北週一至週五 `16:00`，並支援 `workflow_dispatch` 手動觸發），與 `deploy-v2-pages.yml` 職責分離。
  - 流程：`refresh-twii`（`contents: write`）執行 `run_twii_pipeline.js --skip-if-unchanged` → 全套測試 → 僅提交 4 個官方快照檔並推送 `v2-development` → 若有更新透過 `workflow_call` 呼叫既有 `deploy-v2-pages.yml`（僅 `pages: write` + `id-token: write`，無需 PAT）→ `verify-online` 驗證線上 HTTP 200 與觀測日一致。
  - 失敗與安全保護：`run_twii_pipeline.js` 內建 `validateCandidateSnapshot()` Pre-Write Safety Gate，遇非官方源、樣本 `< 240`、品質非 `FRESH_VALID` 或日期倒退即 `ABORT` 並保留舊有效快照；週末／假日無新交易日則 `SKIP_UNCHANGED` 安全結束不產生無意義提交。
- **測試與線上驗證（Phase D，`2026-12-05`）**：
  - 既有測試：**`22/22 PASS`**（TWII Pipeline `10/10`、Market Phase Engine `6/6`、E2E `6/6`）。
  - 新增測試：**`16/16 PASS`**（Freshness Guard `10/10`、Pipeline Safety `6/6`），另實跑週末 `--skip-if-unchanged` 確認 `SKIP_UNCHANGED` 不修改檔案。
  - 既有網址：`https://voyagermartin.github.io/Market_Engine/v2/`（1.0 根目錄未受影響）。
- **已知限制與後續觀察事項**：
  1. **排程橋接架構（Scheduled Trigger Bridge，2026-12-05 PO 核准）**：
     - 為解決 GitHub Actions `on.schedule` 僅由預設分支 `main` 自動觸發之平台限制，採三層原生態 `workflow_call`（免 PAT、零 1.0 改動）：
       - `main`：僅新增 31 行極簡排程橋接 `.github/workflows/schedule-v2-twii-refresh.yml`（週一至週五 UTC `08:00` = 台北 `16:00` + `workflow_dispatch`），直接呼叫 `voyagermartin/Market_Engine/.github/workflows/refresh-twii-data.yml@v2-development`（PR 分支 `ci/main-v2-schedule-bridge`，Commit `51694c2f99ea0b6c93c314f36571196b697438ba`，依 `main` Ruleset 須經 PO 核准 PR 合併）。
       - `v2-development`：`.github/workflows/refresh-twii-data.yml`（Commit `b609f09`）開放 `workflow_call`，執行資料擷取、安全閘門、全套測試、僅提交 4 個快照檔，並於有更新時透過 `workflow_call` 呼叫 `@v2-development` 的 `deploy-v2-pages.yml` 與線上驗證。
     - **手動測試與正式 Cron 驗證區分**：PO 合併 PR 後可先以 `workflow_dispatch` 驗證跨分支觸發與無新資料安全結束；正式 cron 自動觸發須於次一個台股交易日收盤後（**`2026-12-07` 週一 UTC `08:00` / 台北 `16:00` 後**）確認 GitHub Actions 出現 `event: schedule` 執行紀錄方算完成驗證。
  2. **靜態日曆年度維護**：`twseCalendar.js` 涵蓋 `2025-01-01`～`2026-12-31`，2027 年前須更新年度開休市表；未來臨時颱風休市仍須人工補登。
  3. **`actions/deploy-pages` 偶發重試觀察**：已加入雙 Job 與 15 秒重試，後續持續觀察部署成功率。

---

## 3. 產品邊界速查指引

本平台為「純粹客觀市場決策平台」，絕不涉及個人資產管理：
- 嚴禁個人識別資訊 (PII) 與金融機構帳號串接。
- 嚴禁個人持倉、損益計算、資金池管理與自動下單。
- DCA 僅作為歷史研究與比較模型，不提供個人化定期投入管理。
- 完整不可變更邊界清單請參閱 [PRODUCT_SCOPE.md](docs/product/PRODUCT_SCOPE.md)。

---

## 4. 版本里程碑與變更歷程記錄

> **文件版本管理原則**：本手冊遵循 [ENGINEERING_PROTOCOL.md](docs/operations/ENGINEERING_PROTOCOL.md) 第 4.1 節之「單一主文件原則」——**HANDBOOK 是持續維護的活文件，Git Release 是正式版本快照**。2.0 世代僅維護本份主手冊，與 1.0 獨立維護，不另建平行版本檔。

| 日期 | 版本 / 里程碑 | 變更摘要 | 審查核准人 |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **v0.1.0 (Phase 1 Bootstrap)** | 建立 2.0 開發分支 `v2-development`，完成 GitHub Ruleset 保護、工程作業規範與產品範疇定義。 | Product Owner |
| 2026-12-02 | **Phase 2A Architecture (`Draft 1.1`)** | 完成 Phase 2A 審查修訂：消除 M01/QE 循環依賴、Quality Gate 唯一寫入入口、Presentation 授權分離、獨立純函式套件與 Hosting/CDN 日誌揭露。 | In Review |
| 2026-12-02 | **Phase 2B Data Contract (`Draft 1.1`)** | 完成 `DATA_CONTRACT.md` 審查修訂：補齊修訂時間、指標命名一致、精算 `staleness_seconds`、`ResearchResult` 基準比較、正式 `AIExplanationOutput` 與真實 SHA-256。 | In Review |
| 2026-12-02 | **Phase 3 Milestone 1 (TWII Vertical Slice)** | **Stability Acceptance: PASS**。完成 TWII 官方擷取、交易日曆新鮮度、Capability Registry、動態 Snapshot 讀取與安全降級（Unit 10/10 PASS、E2E 6/6 PASS）。 | PO / Architecture Reviewer |
| 2026-12-03 | **Policy Update (Google-First Data Strategy)** | 整合「Google-First Data Strategy」資料來源評估順序與治理紀律至本手冊第 2.1 節（明定已驗收之 TWII TWSE 管線不受影響）。 | Product Owner |
| 2026-12-03 | **Phase 3 Milestone 2 (Market Phase Engine v0.1)** | 實作 TWII Market Phase Engine v0.1（A+ 對稱完整版、`±1.0%`、`K=3`、`K_exit=3`、`risk_regime` 契約缺口揭露），接入 Live Snapshot、Capability Registry 與 Dashboard Preview（22/22 測試全過，待 PO Preview 驗收）。 | PO Scope & Params Approved / Pending Preview Acceptance |
| 2026-12-05 | **TWII Data Operations Repair (Phase A–E)** | 修復 GitHub Pages 部署（雙 Job＋重試，12/04 上線）、實作前端 Data Freshness Guard、新增每日自動更新 `refresh-twii-data.yml` 與 Pre-Write Safety Gate（既有 22/22 + 新增 16/16 PASS）。 | PO Authorized / Pending Final Acceptance |

---

## 5. Development Checkpoint（2026-12-02 — 下次工作階段唯一接續依據）

### 5.1 本次完成里程碑：`TWII Vertical Slice — Stability Acceptance: PASS`
1. **TWII 官方資料擷取與量化指標計算**：串接 TWSE `MI_5MINS_HIST`（14 個月 / 263 交易日），由 `quant-lib-v0.1.0` 計算 MA60、MA240、Dist60、Dist240 與經驗百分位。
2. **Quality Gate 品質檢查與異常隔離**：非法日期與 OHLC 異常列隔離至 `quarantine_records`，零污染寫入正規化序列。
3. **TWSE 靜態交易日曆與新鮮度判定**：實作 `twseCalendar.js`，正確區分 `SETTLEMENT_ONLY`（如 `2026-02-12`、`02-13`）與 `MARKET_HOLIDAY`（如 `2026-02-16`～`02-20`），週末與長假不誤判 `STALE_DATA`；收盤緩衝窗區分為 `PENDING_CLOSE_UPDATE`。
4. **日曆涵蓋範圍外安全降級**：超出 `2025-01-01` ～ `2026-12-31` 一律降級為 `CALENDAR_COVERAGE_UNKNOWN`，不假設正常交易日且阻斷正式策略訊號。
5. **Dashboard 動態讀取 Live Snapshot**：本機 Preview 經 `GET /api/live/twii`（`Cache-Control: no-store`）即時讀取最新 `v2/data/live/twii_live_snapshot.json`，前端無寫死數值。
6. **LIVE / MOCK 隔離**：保留 4 組 Kopitiam 模擬情境於 MOCK 模式，與 LIVE 真實資料完全隔離互不污染。
7. **異常安全降級**：Snapshot 缺失（404）、JSON 損毀或版本不符時顯示 `ERROR` 並清空數值，嚴禁回退假數字；未建置模組維持 `NOT_CONFIGURED` 自動隱藏。
8. **管線冪等性驗證**：連續兩次執行 `run_twii_pipeline.js` 結果完全一致（263 筆有效列、0 異常）。

### 5.2 最終驗證結果
- **Unit & Calendar Tests**（`node v2/tests/unit/test_twii_pipeline.js`）：**`10/10 PASS`**
- **E2E Integration Tests**（`node v2/tests/integration/test_twii_e2e.js`）：**`6/6 PASS`**
- **獨立交叉驗證**：263 個真實交易日 TWII 指標計算誤差 **`< 1e-12`**。

### 5.3 已知限制
- `v2/src/core/twseCalendar.js` 目前為 **`STATIC_CURATED_TABLE`**（涵蓋 `2025-01-01` ～ `2026-12-31`），非官方 API 即時同步，亦不自動偵測臨時颱風休市；超出涵蓋期間安全降級並阻斷正式策略訊號。
- `v2/prototype/live-data/twii_live_snapshot.js` 尚未淘汰（仍由 `run_twii_pipeline.js` 同步輸出），留待未來正式部署流程調整後再決定是否清理。

### 5.4 停止時工作區與 Git 狀態
- **Branch**：`v2-development`
- **狀態**：本次 TWII 穩定性修訂與 Checkpoint 紀錄**尚未 Commit、尚未 Push、尚未 Merge、尚未覆蓋正式公開網站**。
- **隔離確認**：`scratch/` 未修改、未 stage；Market Engine 1.0 完全未觸及。

### 5.5 下一階段預定方向（尚未取得開發授權）
- **下一個 Vertical Slice**：**VIX**
- **預定研究項目**（須待下次開工獲 PO 明確授權後始可展開）：
  1. VIX 可用資料來源及授權條件。
  2. 歷史資料取得方式與更新頻率。
  3. 美國交易日曆與台灣時區轉換。
  4. VIX 資料品質與新鮮度判斷。
  5. 沿用 TWII 已驗收的 Capability Registry、Quality Gate、Snapshot 與 Dashboard 模式。

> **下一次開工守則**：先讀取本節 Checkpoint 並確認 Git 工作區狀態，**等待 Product Owner 明確授權後方可開始動作**，不得因本紀錄預告 VIX 而自行啟動 VIX 開發。
