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

### 2.4 Schedule Bridge — Run #1 Evidence Closure

- **任務目的與目標 Run**：完成 `Schedule Bridge — Market Engine 2.0 Daily TWII Refresh` 首次手動測試（**Run #1**，Run ID `47509776916`，主要 Job ID `145642172132`）之六項證據查核與結案紀錄。
- **查核日期與環境**：`2026-12-06`（分支 `v2-development`；本機未安裝 `gh` CLI，且無 `GH_TOKEN` / `GITHUB_TOKEN` 環境變數，亦無連接 GitHub 插件）。
- **原始 Log 取得方式與存取邊界**：
  - 透過 GitHub 公開 REST API 取得 Run / Jobs / Steps / Check-Run Annotations / Commits 紀錄及 `main` 上 `schedule-v2-twii-refresh.yml` 原始碼。
  - 查詢 `GET /repos/voyagermartin/Market_Engine/actions/jobs/145642172132/logs` 回傳 **`HTTP 403 ("Must have admin rights to Repository.")`**；依安全規範不繞過存取控制、不要求或寫入任何 Token，原始 stdout 無法讀取之項目誠實保留 `NOT VERIFIED`。
- **完整 SHA 與時間戳**：
  - Run 執行時間：`2026-12-05T10:31:07Z` ～ `2026-12-05T10:31:34Z`（`event: workflow_dispatch`，`head_branch: main`，`conclusion: success`）
  - Run `head_sha`（`main`）：`5177c3c951079c840c5aa07af88d59a8504d59d7`
  - 當時與查核當下 `origin/v2-development` HEAD：`d16929060fa320f305295d456053f43f4a7acede`（`2026-12-05T10:17:30Z`）
- **可追溯證據檔位置**：[schedule_bridge_run1_47509776916.json](docs/evidence/schedule_bridge_run1_47509776916.json)（純公開中繼資料，無任何 Token/Secret）；線上 Run 連結：`https://github.com/voyagermartin/Market_Engine/actions/runs/47509776916`。
- **六項查核結果**：
  1. **Check 1（Reusable Workflow Branch & Checkout SHA）**：**`NOT VERIFIED`** — 公開 API 證實展開之 3 個子 Job 與 Step 2/6 名稱皆屬 `v2-development` 專屬定義，且 `main` 的 `schedule-v2-twii-refresh.yml` 明確指向 `@v2-development`；但因 Job Log `HTTP 403`，無法逐字讀取 Step 2 stdout 內的實際 checkout SHA。
  2. **Check 2（`SKIP_UNCHANGED: NO_NEW_TRADING_DAY`）**：**`NOT VERIFIED`** — Step 5（`Run official TWII Pipeline with Data Safety Gate`）為 `success`，但因 Job Log `HTTP 403`，無法直接取得 stdout 原文。
  3. **Check 3（Snapshot Diff 為零）**：**`NOT VERIFIED`** — Step 7（`Check snapshot diff and commit ONLY official TWII data files`）為 `success`，且下游 `deploy-pages` / `verify-online` 皆 `skipped`、遠端零新 Commit，高度間接佐證 diff 為零，但缺少 Step 7 stdout 原文。
  4. **Check 4（零資料 Commit）**：**`PASS`** — GitHub Commits API 證實 `origin/v2-development` 最新 Commit 仍為 Run 執行前的 `d16929060fa320f305295d456053f43f4a7acede`（`2026-12-05T10:17:30Z`），Run 執行期間及之後皆無任何新增 Commit。
  5. **Check 5（`deploy-pages` / `verify-online` 週末安全跳過）**：**`PASS`** — 兩個 Job 皆為 `completed / skipped`，與 `.github/workflows/refresh-twii-data.yml` 內 `if: needs.refresh-twii.outputs.updated == 'true'` 條件完全一致。
  6. **Check 6（Node.js 20 Warning）**：**`PASS`** — Check-Run Annotation 原文確認僅為 `actions/checkout@v4`、`actions/setup-node@v4` 於 Runner 強制改用 Node.js 24 之非阻斷警告，不影響本次執行，列為後續維護事項不擅自更動 Workflow。
- **程式碼修改與測試結果**：
  - **是否修改任何程式碼**：**否**（未發現任何程式碼或 Workflow 缺陷；7 項 Workflow 安全性稽核全數通過）。
  - **本次新增／更新檔案**：僅新增 [schedule_bridge_run1_47509776916.json](docs/evidence/schedule_bridge_run1_47509776916.json) 與更新本手冊（保留於 `v2-development` 工作目錄，未 Commit / Push / Merge / Deploy）。
  - **測試重跑結果**：既有 **`22/22 PASS`**（TWII Pipeline `10/10`、Market Phase Engine `6/6`、E2E `6/6`）＋新增 Guard **`16/16 PASS`**（Freshness Guard `10/10`、Pipeline Safety `6/6`），合計 **`38/38 PASS`**。
- **未解決事項、最終結案判定與下一階段建議**：
  - **最終結案判定**：**`CONDITIONAL PASS`**（無 Critical / High 缺陷，所有可驗證項目與 38/38 測試全數通過；唯 Check 1–3 因本機缺乏已認證 GitHub CLI／Token 致原始 stdout Log `HTTP 403`，誠實保留 `NOT VERIFIED`）。
  - **未解決事項**：(1) Check 1–3 原始 Job stdout 原文未取得；(2) 尚未完成首次正式 `event: schedule` cron 自動觸發驗證；(3) `actions/checkout@v4` / `actions/setup-node@v4` 之 Node.js 20 deprecated warning 列後續維護。
  - **下一階段建議**：(1) 於本機安裝並登入 `gh auth login`（或由 PO 於瀏覽器匯出 Run `#47509776916` 原始 Log）以將 Check 1–3 升格為 100% Log-Verified `PASS`；(2) 觀察 `2026-12-07`（週一）UTC `08:00` / 台北 `16:00` 首次正式 cron 執行並核對 12/07 線上更新；(3) 未來維護視窗升級 Actions 版本消除 Node.js 20 Warning。

### 2.5 AI Daily Briefing — Phase 1: Report Infrastructure & Decision-First Dashboard

- **模組定位與產品核心（`2026-12-09`）**：
  - 確立 **AI 研究報告為每日主要產品**，Market Engine 2.0 量化指標與市場階段退居下方作為可追溯證據層（**Decision-First + Continuous Reading**）。
  - 本階段僅建置報告基礎設施、投資政策防呆、歷史讀取與決策優先首頁；**未串接 Gemini/OpenAI API、未設 AI 報告排程、未觸及正式環境或 1.0**。
- **報告 Schema 與資料庫設計**：
  - **SQL Migration（Supabase / PostgreSQL 就緒）**：[001_create_ai_daily_briefing_reports.sql](db/migrations/001_create_ai_daily_briefing_reports.sql) 建立獨立資料表 `public.ai_daily_briefing_reports`（與 `RAW_HISTORY` 及量化表完全隔離），涵蓋 `id`、`report_date`、`report_title`、`report_type`、`report_version`、`executive_conclusion`、`report_body`、`report_sections` (JSONB)、`market_observation_date`、`generated_at`、`source_metadata` (JSONB)、`engine_data_status` (`FRESH`/`STALE`/`INCOMPLETE`/`UNAVAILABLE`)、`engine_last_updated_at`、`report_status`、`policy_compliance`、`created_at`、`updated_at`，含唯一鍵約束、日期索引、`updated_at` Trigger 及 RLS 權限策略。
  - **本機儲存層與 API**：[briefingStore.js](src/briefing/briefingStore.js) 以 1:1 欄位結構寫入 `v2/data/briefings/`（並鏡像至 `v2/prototype/briefing-data/`），禁止同 ID 無聲覆蓋歷史報告；[serve.js](prototype/serve.js) 提供 `GET /api/briefings`、`GET /api/briefings/latest`、`GET /api/briefings/:id`、`POST /api/briefings`（違反投資政策回傳 `HTTP 422`）。
- **投資政策防呆與 0050 機會規則（Phase 1.1 強化）**：
  - [briefingSchema.js](src/briefing/briefingSchema.js) 與 [policyGuard.js](src/briefing/policyGuard.js)（`me2-policy-v1.1.0`）強制執行不可違反之投資政策：(1) 只研究買進、嚴禁賣出／停損／減碼／清倉／退出建議（並避免誤殺客觀市場風險、歷史賣壓事件與反向證據描述）；(2) 定期定額絕不停止（固定聲明「長期定期定額紀律：持續執行，絕不因市場波動而停止。」）；(3) **機會型佈局嚴格區分四態**：`TRIGGERED`（資料完整且 TSM 跌幅 `>= 4.00%`，精算 `-4% / -5% / -6% / -7% / -9.5%` 之 `NT$0.05` 階梯價）、`NOT_TRIGGERED`（資料與交易日期完整且 TSM 跌幅 `< 4.00%`，必寫「未觸發，不啟動機會型佈局評估。」）、`UNDETERMINED`（TSM 缺失或 TSM/0050 交易日期無法確認，標示「無法判斷」且絕不混為未觸發）、`INCOMPLETE`（TSM 有效但 0050 基準收盤價缺失，標示「無法計算階梯價格」且不推估價位）；(4) 嚴禁資金配置、投入金額、預算與部位大小建議；(5) 歷史平均成本參考標註日期 `NT$89.47 (2026-11-25)`。
- **Dashboard 首頁設計與資料讀取流程**：
  - [index.html](prototype/index.html)、[app.js](prototype/assets/app.js)、[styles.css](prototype/assets/styles.css) 將完整 6 段報告置於首頁最上方連續閱讀（零 Accordion、零 Tabs 隱藏內容），提供頂部歷史報告切換選單（`2026-12-07` 最新與 `2026-12-04` 歷史報告），下方保留既有 Market Engine 2.0 量化證據區與 LIVE/MOCK 切換。
  - **資料新鮮度處理**：嚴格分離 `generated_at`、`market_observation_date` 與 `engine_last_updated_at`，即時整合底層 TWII 新鮮度狀態並誠實呈現 `FRESH` / `STALE` / `INCOMPLETE` / `UNAVAILABLE`；Phase 1 尚未串接之 TSM / 0050 / 美股 / VIX / EWT / USD-TWD 均誠實標示 `UNAVAILABLE` 並鎖定階梯觀察價，絕不補造數值。
- **測試項目、真實瀏覽器驗收與 CI 部署紀錄（Phase 1.1，`2026-12-09`）**：
  - **全部測試**：既有回歸 **`38/38 PASS`** ＋ 新增 AI Daily Briefing **`17/17 PASS`**（Schema & Store `5/5`、Policy Guard & 4-State Opportunity `8/8`、Dashboard & API E2E `4/4`）＝ **`55/55 PASS`**。
  - **真實瀏覽器視覺驗收（Google Chrome Headless CDP）**：已實測桌面版（`1440x900`）與手機版（`390x844`）零 console 錯誤、零水平溢位、6 段完整連續閱讀、歷史報告切換（`12/07 ↔ 12/04`）、四種新鮮度狀態與四種機會型佈局狀態（含觸發時 5 階 `NT$0.05` 表格），證據檔：[phase1_1_chrome_visual_qa.json](docs/evidence/phase1_1_chrome_visual_qa.json)、[phase1_1_desktop_1440.png](docs/evidence/phase1_1_desktop_1440.png)、[phase1_1_mobile_390.png](docs/evidence/phase1_1_mobile_390.png)。
  - **Git Commit / Push 與 CI 部署**：已推送至 `origin/v2-development`（實作 Commit `d220933144c728c52b844d36e37188fdf26feaef`，未觸及 `main` 與 1.0）；GitHub Actions `Deploy Market Engine (1.0 Root + 2.0 /v2/)` Run `#48314041909` **`success`**，線上 `/v2/` 與 `briefing-data/`、`briefing/` 及 1.0 根目錄全數 HTTP 200。
  - **預覽網址與存取保護誠實揭露**：
    - 線上既有預覽網址：`https://voyagermartin.github.io/Market_Engine/v2/`（`noindex, nofollow`，與 1.0 根目錄及 `main` 隔離；**但屬公開 GitHub Pages，尚未具備 Cloudflare Access 保護**）。
    - 本機隔離預覽：`http://127.0.0.1:4173/`（僅限本機迴路存取，含完整 `GET/POST /api/briefings`）。
    - **受 Cloudflare Access 保護預覽與 Supabase 遠端 Migration 阻礙**：本機與 Repo 尚未配置 Cloudflare Pages / Access Secrets（`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`）及獨立 Supabase 測試庫連線，待 PO 授權／建立雲端環境後再行啟用；Migration SQL 已完成語法、索引、唯一鍵與 RLS 稽核，未修改任何正式資料庫。
- **Action-First 與命名政策修訂（UX Revision `briefing-v2.0.0` / `me2-policy-v2.0.0`，`2026-12-09`）**：
  - **使用者可見文字命名政策（最高優先）**：所有使用者可見文字（標題、行動指引、內文、表格、標籤、歷史報告、資料來源說明、桌面／手機版）**一律禁止直接出現核心標的代號**，改依語境自然使用「核心標的」「核心 ETF」「核心持有標的」「長期投資標的」；內部程式碼、API、資料表與欄位名稱維持不變。`policyGuard.js` 新增 `POLICY_NO_TICKER_LEAK` 自動化攔截。
  - **精簡五段 Action-First 結構**（消除重複堆疊與空泛缺資料填充）：
    1. **SECTION 01 — 今日行動指引**（首頁第一屏優先呈現）：一句話結論、A. 定期定額（「持續執行，絕不停止。」）、B. 機會型佈局三態（`TRIGGERED` 已觸發 / `NOT_TRIGGERED` 未觸發 / `UNDETERMINED` 無法判斷）、今日最值得留意的市場訊號、今日不應做什麼。
    2. **SECTION 02 — 機會型佈局觀察**：TSM 前一美股收盤跌幅、4.00% 觸發門檻、核心標的前一台股收盤參考價與日期、五階（`-4% / -5% / -6% / -7% / -9.5%`，`NT$0.05` 跳動單位）觀察表、資料完整性與歷史平均成本參考（`NT$89.47`，`2026-11-25` 紀錄）。
    3. **SECTION 03 — 市場環境與研究判斷**：僅呈現對今日判斷具實質影響的已驗證因子（已知事實 / AI 研究推論 / 對核心標的可能影響），不為湊數堆疊未串接項目。
    4. **SECTION 04 — 風險與反向證據**：支持目前判斷、反向證據、主要風險、待觀察變數（零賣出／停損／減碼／退出建議）。
    5. **SECTION 05 — 資料品質與來源**：統一揭露報告日期、市場觀察日期、產生時間、Engine 最後更新時間、新鮮度、各項資料來源與缺漏狀態，避免於前四段重複說明。
  - **UX Revision 驗證結果**：全套測試 **`57/57 PASS`**（既有 `38/38` ＋ Briefing `19/19`，含 `PG-9` 零代號洩漏與 `PG-10` 零重複堆疊檢查）；真實 Chrome 桌機（`1440x900`）與手機（`390x844`）驗證通過（`ux_rev_chrome_visual_qa.json`、`ux_rev_desktop_1440.png`、`ux_rev_mobile_390.png`）。
- **Phase 1.2 Report-First UX 修正與產品驗收（`briefing-v2.1.0`，`2026-12-09`）**：
  - **首頁資訊架構徹底重整**：由上至下依序為 (1) 精簡刊頭 → (2) AI 每日研究簡報（首屏無捲動即完整呈現「SECTION 01 今日行動指引」含定期定額與機會型佈局）→ (3) 報告歷史紀錄卡片與快速切換 → (4) 底層市場證據與量化指標 → (5) 工程測試、LIVE/MOCK、JSON Inspector 與系統控制項（全數下移至頁面底部 `#engineering-console`）。
  - **最新報告載入防呆與時間區隔**：前端強制以 `report_date DESC, generated_at DESC` 排序並過濾 `DRAFT`，首次載入必然讀取最新有效報告且同步下拉選單（`autocomplete="off"`）；明確並列「報告日期 / 市場觀察日期 / 引擎最新資料日期 / 報告產生時間」，當簡報觀察日與底層引擎最新日期不同或檢視歷史簡報時自動顯示「觀察時間區隔提示」，歷史簡報自動切換為「當日行動指引」且內文全數使用「當日／該觀察日」。
  - **文案與推論精準化**：`UNDETERMINED` 統一採用「因 TSM 資料缺失，目前無法判斷是否達到 4.00% 門檻，因此不啟動機會型佈局評估。」；移除無行情支持的既定事實推論，改明確標示為「待驗證假設／可能性」。
  - **Phase 1.2 驗證結果**：全部 8 組測試 **`59/59 PASS`（100%）**（既有 `38/38` ＋ Briefing `21/21`，新增 `PG-11` 文案／歷史用語測試與 `BE-5` 未排序索引自動取最新報告＋日期區隔測試）；真實 Chrome 首屏（零捲動）驗收證據：[phase1_2_chrome_visual_qa.json](docs/evidence/phase1_2_chrome_visual_qa.json)、[phase1_2_desktop_first_screen.png](docs/evidence/phase1_2_desktop_first_screen.png)、[phase1_2_mobile_first_screen.png](docs/evidence/phase1_2_mobile_first_screen.png)。
- **Phase 1.3 Daily Briefing Automation & MVP Closure（`2026-12-13`）**：
  - **資料來源與契約**：
    - `TWII`：既有 TWSE 官方 `MI_5MINS_HIST`（`twii_live_snapshot.json`，既有契約不變）。
    - **核心標的（內部代號 `0050`）**：[opportunityInputs.js](src/briefing/opportunityInputs.js) 透過 TWSE 官方 `STOCK_DAY` 取得最近兩筆有效台股收盤（自動跨月補查），記錄 `provider: TWSE_STOCK_DAY_OFFICIAL`、`trade_date`、`close`、`prev_close`、`fetched_at`、`raw_sha256`（`Asia/Taipei`）。
    - **TSM（美股 ADR）**：透過 Yahoo Finance `v8/finance/chart/TSM` 取得最近兩筆已完成美股日線收盤，嚴格以 `America/New_York` 交易日排除盤中未收盤 bar（`< 16:15 NY`），具 timeout、有限重試與 HTTP 429／格式錯誤降級，記錄 `provider: YAHOO_FINANCE_CHART_V8`、`trade_date`、`close`、`prev_close`、`change_pct`、`fetched_at`、`raw_sha256`；兩項原始輸入獨立保存於 `v2/data/live/opportunity_inputs_latest.json`。
  - **四態判斷與五階價格計算**：沿用 `evaluate0050Opportunity()` 嚴格區分 `TRIGGERED`（TSM 跌幅 `>= 4.00%` 且核心標的收盤與日期完整，計算 `-4% / -5% / -6% / -7% / -9.5%` 之 `NT$0.05` 觀察價）、`NOT_TRIGGERED`（資料完整且跌幅 `< 4.00%`）、`UNDETERMINED`（TSM 缺失或交易日期無法確認）、`INCOMPLETE`（核心標的收盤缺失無法計算階梯價）；台股與美股交易日期分離保存。
  - **每日決定性簡報產生流程與歷史版本策略**：[generate_daily_briefing.js](scripts/generate_daily_briefing.js) 整合 TWII + TSM + 核心標的，不呼叫 LLM API，強制通過 `validateBriefingSchema()` 與 `validateBriefingPolicy()`（含零核心代號洩漏），以 `input_fingerprint` 確保同日同輸入重跑冪等（`SKIP_UNCHANGED`）；若同日後續補齊資料使輸入改善，則保留舊版檔案並標記 `SUPERSEDED`，同時建立新版 `briefing_YYYYMMDD_daily_v2`，絕不覆蓋舊版本或歷史交易日報告。
  - **CI 接入與失敗降級**：`.github/workflows/refresh-twii-data.yml` 於 TWII 更新後接續執行 `generate_daily_briefing.js`（`continue-on-error: true`，簡報失敗不破壞已驗證之 TWII 快照），並納入全部 9 組測試（64 項）與同步提交 `v2/data/briefings/`、`v2/prototype/briefing-data/`、`v2/data/live/opportunity_inputs_latest.json`。前端 `app.js` 改為並行載入簡報與 TWII 快照。
  - **排程限制與 PO 合併建議**：`main` 上仍使用整點 `0 8 * * 1-5`（延遲 12–17 小時），既有離峰雙時段 PR 分支 `ci/fix-cron-offpeak-dual-slot`（`17 8 * * 1-5`＋`43 9 * * 1-5`）留待 PO 自行合併；GitHub Actions `schedule` 無準點 SLA 保證，可由 Actions 紀錄與 `workflow_dispatch` 觀察補跑。
  - **MVP 驗收結果（`2026-12-13`）**：全部 9 組測試 **`64/64 PASS`**（既有 `38/38` ＋ Briefing & Automation `26/26`）；實跑產出 `briefing_20261211_daily_v1`（`FRESH`、`NOT_TRIGGERED`、TSM `+2.07%`、核心標的 `NT$86.15`）並驗證第二次重跑 `SKIP_UNCHANGED`；真實 Chrome 桌機與手機驗收全過（[phase1_3_chrome_visual_qa.json](docs/evidence/phase1_3_chrome_visual_qa.json)、[phase1_3_desktop_1440.png](docs/evidence/phase1_3_desktop_1440.png)、[phase1_3_mobile_390.png](docs/evidence/phase1_3_mobile_390.png)）。
- **Phase 2 自動 AI 報告生成建議架構（本次不實作）**：
  1. 先補齊跨市場官方／合規資料管線（TSM、0050、US Equities、VIX、EWT、USD/TWD）並納入各自交易日曆新鮮度檢查。
  2. 建立獨立後端批次腳本（先計算確定性量化快照與 0050 機會階梯 → 將唯讀事實 JSON 注入嚴格結構化 Prompt 呼叫 LLM → 產出 6 段 JSON 報告 → 經 `validateBriefingSchema` + `validateBriefingPolicy` 雙重閘門攔截 → 通過後寫入 `public.ai_daily_briefing_reports` 並保留稽核軌跡）。
  3. 失敗或政策違規時自動阻斷發布並保留前一份有效報告，絕不讓違規或幻覺數值上線。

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
| 2026-12-06 | **Schedule Bridge — Run #1 Evidence Closure** | 完成 Run `#47509776916` 六項查核（Check 4–6 PASS；Check 1–3 因無已認證 `gh`/Token 致原始 Log 403 誠實標記 `NOT VERIFIED`）、38/38 測試重驗全過與證據歸檔（最終判定 `CONDITIONAL PASS`，零程式碼修改）。 | Pending PO Review |
| 2026-12-09 | **AI Daily Briefing — Report UX Revision (v2.0.0)** | 改為五段 Action-First 編排（首段為「今日行動指引」、消除重複缺資料敘述）、強制使用者可見文字零核心標的代號洩漏（`POLICY_NO_TICKER_LEAK`）、三態行動呈現與真實 Chrome 桌機／手機驗收（**57/57 PASS**）。 | PO Authorized (`v2-development`) |
| 2026-12-09 | **AI Daily Briefing — Phase 1.2 Report-First UX** | 重整首頁為純粹 Report-First（工程控制項全下移至底部、桌機首屏無捲動即見今日行動指引）、修正最新報告確定性排序載入與日期區隔提示、修正 UNDETERMINED 精確語句與歷史「當日」用語、**59/59 PASS**＋真實 Chrome 首屏驗收。 | PO Authorized (`v2-development`) |
| 2026-12-13 | **AI Daily Briefing — Phase 1.3 MVP Closure** | 完成 TSM（Yahoo v8）與核心標的（TWSE `STOCK_DAY`）資料擷取、每日決定性簡報產生器（冪等＋同日非破壞式版本升級）、接入 `refresh-twii-data.yml` 與全套 9 組測試（**64/64 PASS**）、前端並行載入與實跑 `2026-12-11` `FRESH` 簡報上線。 | PO Authorized (`v2-development`) |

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
