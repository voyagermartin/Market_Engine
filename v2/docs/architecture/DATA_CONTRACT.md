# MARKET ENGINE 2.0 — Data Contract Specification
> **文件版本**：`Draft 1.1`  
> **制定日期**：2026-12-02  
> **審查狀態**：`In Review`  
> **參引標準**：[SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md)、[PRODUCT_SCOPE.md](../product/PRODUCT_SCOPE.md)、[ENGINEERING_PROTOCOL.md](../operations/ENGINEERING_PROTOCOL.md)

---

## 1. Contract Conventions & Non-Negotiable Rules (全域合約規範)

本文件定義 Market Engine 2.0 跨層與跨模組的**正式資料合約（Data Contract）**，供後續資料模型、API、量化套件與測試套件直接依循實作。

### 1.1 正式規格與示範資料區分原則
- **正式規格（Normative Specification）**：本文件所有欄位表、型別、Nullable 規則、驗證規則、時間語意與權限邊界均屬正式規格。
- **示範資料（Illustrative Example）**：所有 JSON 區塊中之具體數值、階段名稱（如 `CONCEPT_PHASE_T2`）、門檻標籤或日期均僅為**格式驗證與工程示範用途**，**不代表正式策略門檻或產品參數已核准**。凡尚未核准之門檻、精度與保存參數，一律標記為 `TBD`。

### 1.2 時間戳與 As-of Time 標準
1. **時間格式**：所有時間戳一律採用 **ISO 8601 含時區字串**（`YYYY-MM-DDTHH:mm:ssZ` 或明確時區偏移 `+08:00`）；純日期僅用於業務交易日鍵值（`YYYY-MM-DD`）。
2. **四態時間戳語意（Four Timestamp Semantics）**：
   - `market_observation_time`：市場交易或經濟觀測實際發生的業務時間點。
   - `data_publication_time`：外部官方機構或交易所對外公開發布該筆資料的時間點。
   - `data_acquisition_time`：系統採集層實際擷取並收錄該筆資料的時間點。
   - `system_processing_time`：量化引擎或策略引擎完成該筆運算的時間點。
3. **As-of Time 防穿越合約**：
   任何歷史回測、校準或點時快照查詢必須帶入含時區之 `as_of_time`，並嚴格過濾：
   - `market_observation_time <= as_of_time`
   - `data_publication_time <= as_of_time`
   - 若為可修訂數據（如 CPI），須同時滿足 `revision_publication_time <= as_of_time`，且僅取該時點前最新之單一修訂版本。

### 1.3 版本控制矩陣與數值精度
- **依物件層級定義版本欄位（不要求每個物件無條件攜帶三維版本）**：

| 資料物件 | `revision_seq` | `data_version` | `calc_version` | `threshold_config_version` | `strategy_version` | 說明 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `MarketObservation` | **必填** | N/A | N/A | N/A | N/A | 僅記錄外部源端修訂序號與修訂發布時間 |
| `NormalizedMarketData` | N/A | **必填** | N/A | N/A | N/A | 僅記錄正規化資料版本 |
| `QuantitativeIndicators` | N/A | **必填** | **必填** | N/A | N/A | 記錄輸入資料版本與純函式套件版本（不涉及策略） |
| `MarketPhase` | N/A | 透過溯源鍵 | 透過溯源鍵 | **必填** | N/A | 記錄階段門檻配置版本，並透過 `source_indicator_id` 溯源 |
| `StrategySignal` / `OpportunitySignal` | N/A | 透過溯源鍵 | 透過溯源鍵 | 透過溯源鍵 | **必填** | 記錄策略版本，並透過上游事件鍵溯源資料與計算版本 |
| `DecisionReport` | N/A | **必填**（快照／冪等鍵） | **必填**（快照／冪等鍵） | 透過溯源鍵 | **必填**（快照／冪等鍵） | 彙整完整三維版本血緣 |
| `ResearchDataset` | N/A | **必填**（快照雜湊） | N/A | N/A | N/A | 唯讀資料快照版本 |
| `ResearchResult` | N/A | 透過 `dataset_id` | **必填** | N/A | 選填（僅策略研究） | 記錄純函式套件版本；若為純資產比較則 `strategy_version` 為 `null` |

- **數值精度與捨入**：比率／百分比一律以小數（Decimal ratio，例如 `-0.0552` 代表 `-5.52%`）儲存於合約中，避免 `%` 換算歧義。最終浮點捨入規則與數值容許誤差 `ε` 標記為 **`TBD`**（留待實作與測試階段訂定）。

### 1.4 不可變更之反範疇欄位禁令 (Anti-Scope Schema Whitelist)
所有資料合約採用**嚴格白名單（`additionalProperties: false`）**，絕對禁止出現以下欄位或概念：
- 個人識別資料（`user_name`, `national_id`, `email`, `phone`, `address` 等）
- 金融帳戶與憑證（`bank_account`, `broker_id`, `broker_token`, `order_id` 等）
- 個人資產與部位（`holdings`, `shares_owned`, `average_cost`, `unrealized_pnl`, `cash_pool`, `monthly_contribution`, `dca_schedule_date` 等）

---

## 2. Core Data Objects (十大核心資料物件規格)

### 2.1 `MarketObservation` (原始市場觀測)
- **所屬層級／管線**：Data Acquisition Layer（Operational & Research 原始採集入口）
- **用途**：封裝自外部公開資料源擷取之未經數學轉換原始觀測封包，保留完整溯源資訊。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `observation_id` | `string` (UUID v7 / Hash) | 必填 | N/A | N/A | Non-null | 全域唯一識別碼，冪等去重鍵 |
| `source_id` | `string` | 必填 | N/A | N/A | Non-null | 註冊於來源目錄之外部公開來源代碼（如 `TWSE_OPEN_API`） |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標準化標的識別碼（如 `TWII`, `VIX`, `CPI_TW`） |
| `observation_date` | `string` (`YYYY-MM-DD`) | 必填 | 日期 | 觀測業務日 | Non-null | 合法 ISO 日期格式 |
| `market_observation_time` | `string` (ISO 8601) | 必填 | 秒級 UTC/Offset | 市場觀測時間 | Non-null | 必須含時區資訊 |
| `data_publication_time` | `string` (ISO 8601) | 必填 | 秒級 UTC/Offset | 官方初次公布時間 | Non-null | `>= market_observation_time`（或依來源規格校驗） |
| `revision_seq` | `integer` | 必填 | 整數 | 修訂序號 | Non-null | `>= 0`（`0` 代表初次發布，`>= 1` 代表後續官方修訂版） |
| `revision_publication_time` | `string` (ISO 8601) | 必填 | 秒級 UTC/Offset | 本次修訂發布時間 | Non-null | 若 `revision_seq == 0` 須等於 `data_publication_time`；若 `revision_seq >= 1` 須嚴格 `> data_publication_time`。As-of 篩選須驗證 `revision_publication_time <= as_of_time` |
| `data_acquisition_time` | `string` (ISO 8601) | 必填 | 秒級 UTC | 系統採集時間 | Non-null | `>= revision_publication_time` |
| `raw_value` | `number` | 選填 | 原生報價精度 | 單一純量觀測值 | Nullable（多欄位資料或源端缺值時為 `null`） | 適用於單一純量指標（如 CPI、指數收盤）；若非 `null` 須為有限數值 |
| `raw_fields` | `object` | 選填 | 原生結構化字典 | 多欄位原始資料 | Nullable（單純量資料或源端缺值時為 `null`） | 適用於 OHLCV 或債券殖利率曲線等多欄位封包；**`raw_value` 與 `raw_fields` 至少須有一項非 `null`**（兩者皆為 `null` 視為源端缺值並觸發 `MISSING`） |
| `currency` | `string` (ISO 4217) | 選填 | 幣別代碼 | N/A | Nullable（指數點數或百分比指標可為 `null`） | 3 碼大寫 ISO 4217（如 `TWD`, `USD`） |
| `unit` | `string` (Enum) | 必填 | N/A | N/A | Non-null | `POINTS \| CURRENCY \| RATIO \| INDEX_LEVEL \| RATE_ANNUALIZED` |
| `response_headers_whitelist` | `object` | 必填 | Key-Value | N/A | Non-null | 僅允許白名單標頭（`date`, `content-type`, `etag`, `x-request-id`），嚴禁 `cookie`/`authorization` |
| `payload_sha256` | `string` | 必填 | 64 hex chars | N/A | Non-null | 原始回應主體（Raw Payload）之真實 SHA-256 雜湊指紋，**不得為空字串雜湊** |

```json
{
  "observation_id": "obs_20261127_TWII_r0_a1b2c3",
  "source_id": "TWSE_DAILY_CLOSE_PUBLIC",
  "instrument_id": "TWII",
  "observation_date": "2026-11-27",
  "market_observation_time": "2026-11-27T13:30:00+08:00",
  "data_publication_time": "2026-11-27T14:30:00+08:00",
  "revision_seq": 0,
  "revision_publication_time": "2026-11-27T14:30:00+08:00",
  "data_acquisition_time": "2026-11-27T08:30:12Z",
  "raw_value": 23150.45,
  "raw_fields": {
    "open": 23010.0,
    "high": 23220.5,
    "low": 22980.1,
    "close": 23150.45
  },
  "currency": null,
  "unit": "POINTS",
  "response_headers_whitelist": {
    "date": "Fri, 27 Nov 2026 08:30:11 GMT",
    "content-type": "application/json",
    "etag": "\"twse-20261127-close\""
  },
  "payload_sha256": "2b03b1c82849e391ffebad5c6b8336cb51a8667fd5bacbab5725daed393019eb"
}
```

---

### 2.2 `NormalizedMarketData` (正規化市場事實資料)
- **所屬層級／管線**：Data Management Layer 產出 → Module 01 (Market Intelligence) 封裝供應下游
- **用途**：經清洗、時鐘對齊與品質驗證後的不可變市場事實記錄。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `record_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一事實鍵（`instrument_id + observation_date + data_version`） |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標準化標的代碼 |
| `asset_class` | `string` (Enum) | 必填 | N/A | N/A | Non-null | `EQUITY_INDEX \| ETF \| FIXED_DEPOSIT \| GOV_BOND \| VOLATILITY_INDEX \| MACRO_CPI \| FX_RATE` |
| `observation_date` | `string` (`YYYY-MM-DD`) | 必填 | 日期 | 交易日／觀測日 | Non-null | 合法交易日曆或總經週期日期 |
| `native_frequency` | `string` (Enum) | 必填 | N/A | 原生頻率 | Non-null | `DAILY \| MONTHLY \| QUARTERLY \| IRREGULAR_POLICY`（禁止虛假插值升頻） |
| `market_observation_time` | `string` (ISO 8601) | 必填 | 秒級 | 市場觀測時間 | Non-null | 含明確時區 |
| `data_publication_time` | `string` (ISO 8601) | 必填 | 秒級 | 官方公布時間 | Non-null | 含明確時區，供 `as_of_time` 篩選 |
| `system_processing_time` | `string` (ISO 8601) | 必填 | 秒級 UTC | 系統正規化時間 | Non-null | `>= data_publication_time` |
| `close_value` | `number` | 必填 | 原生精度（捨入規則 TBD） | 收盤／觀測值 | Nullable（缺值降級時為 `null`） | 價格與指數類若非 `null` 須 `> 0` |
| `total_return_index` | `number` | 選填 | 原生精度 | 含息總報酬指數 | Nullable | 若非 `null` 須 `> 0`；無含息資料時明確為 `null` |
| `volume` | `number` | 選填 | 股數或金額 | 成交量 | Nullable | 來源未提供時必須為 `null`（嚴禁猜測或補 0） |
| `data_quality_status` | `string` (Enum) | 必填 | N/A | 品質狀態 | Non-null | 參照 2.8 `DataQualityStatus.status_code` |
| `data_version` | `string` | 必填 | SemVer / Rev | 資料版本 | Non-null | 如 `data-v1.0.0` |
| `source_observation_id` | `string` | 必填 | N/A | 溯源鍵 | Non-null | 對應 `MarketObservation.observation_id` |

```json
{
  "record_id": "norm_TWII_20261127_v1",
  "instrument_id": "TWII",
  "asset_class": "EQUITY_INDEX",
  "observation_date": "2026-11-27",
  "native_frequency": "DAILY",
  "market_observation_time": "2026-11-27T13:30:00+08:00",
  "data_publication_time": "2026-11-27T14:30:00+08:00",
  "system_processing_time": "2026-11-27T08:31:00Z",
  "close_value": 23150.45,
  "total_return_index": null,
  "volume": null,
  "data_quality_status": "FRESH_VALID",
  "data_version": "data-v1.0.0",
  "source_observation_id": "obs_20261127_TWII_r0_a1b2c3"
}
```

---

### 2.3 `QuantitativeIndicators` (量化衍生指標)
- **所屬層級／管線**：Quantitative Engine Layer（由跨管線版本化純函式套件產出；**唯一數值權威**）
- **用途**：存放決定性數學運算產出之均線、乖離率、歷史分位數等客觀指標。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `indicator_snapshot_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一快照鍵，供 AI `fact_citation_ids` 引用 |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標準化標的代碼 |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 計算截點時間 | Non-null | 所有輸入資料皆須 `<= as_of_time` |
| `system_processing_time` | `string` (ISO 8601) | 必填 | 秒級 UTC | 計算完成時間 | Non-null | 含時區 |
| `calc_version` | `string` | 必填 | SemVer | 純函式套件版本 | Non-null | 如 `quant-lib-v0.1.0` |
| `data_version` | `string` | 必填 | SemVer | 輸入資料版本 | Non-null | 對應 `NormalizedMarketData.data_version` |
| `metrics` | `object` | 必填 | 指標字典 | 觀測截點值 | Non-null | 鍵值白名單嚴格限定以下 7 項，與 JSON 命名完全一致 |
| `metrics.ma_short_window_days` | `integer \| string` | 必填 | 交易日數 | 短期視窗參數 | Non-null | 正式數值未核准前標記 `"TBD"` |
| `metrics.ma_long_window_days` | `integer \| string` | 必填 | 交易日數 | 長期視窗參數 | Non-null | 正式數值未核准前標記 `"TBD"` |
| `metrics.ma_short` | `number` | 選填 | 原生點數／價格精度 | 短期均線值 | Nullable（樣本不足時為 `null`） | 若非 `null` 須 `> 0` |
| `metrics.ma_long` | `number` | 選填 | 原生點數／價格精度 | 長期均線值 | Nullable（樣本不足時為 `null`） | 若非 `null` 須 `> 0` |
| `metrics.dist_short` | `number` | 選填 | 小數比率（精度 TBD） | 短期均線乖離率 | Nullable（樣本不足時為 `null`） | 有限實數；比率制（`-0.05` = `-5%`） |
| `metrics.dist_long` | `number` | 選填 | 小數比率（精度 TBD） | 長期均線乖離率 | Nullable（樣本不足時為 `null`） | 有限實數；比率制 |
| `metrics.historical_percentile` | `number` | 選填 | 小數比率 `[0, 1]` | 歷史分位數排位 | Nullable（樣本不足時為 `null`） | 須介於 `0.0` 至 `1.0` |
| `window_sample_count` | `integer` | 必填 | 樣本筆數 | 歷史回溯筆數 | Non-null | `>= 0` |
| `is_authoritative` | `boolean` | 必填 | Boolean | 權威標記 | Non-null | 固定為 `true`（僅量化引擎可寫入） |

```json
{
  "indicator_snapshot_id": "ind_TWII_20261127_q010",
  "instrument_id": "TWII",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "system_processing_time": "2026-11-27T08:31:05Z",
  "calc_version": "quant-lib-v0.1.0",
  "data_version": "data-v1.0.0",
  "metrics": {
    "ma_short_window_days": "TBD",
    "ma_long_window_days": "TBD",
    "ma_short": 23810.20,
    "ma_long": 21950.80,
    "dist_short": -0.0277,
    "dist_long": 0.0546,
    "historical_percentile": 0.3420
  },
  "window_sample_count": 4320,
  "is_authoritative": true
}
```

---

### 2.4 `MarketPhase` (市場階段與風險判定)
- **所屬層級／管線**：Module 02 Market Phase Engine（Operational Pipeline）
- **用途**：根據 `QuantitativeIndicators` 與經核准之門檻版本，輸出客觀市場階段與風險評估。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `phase_event_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一識別碼 |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標的代碼 |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 判定截點時間 | Non-null | 須與引用之 `QuantitativeIndicators.as_of_time` 一致 |
| `phase_code` | `string` | 必填 | 階段代碼 | 當前階段 | Non-null | 正式分級代碼集合為 **TBD**（示範採用概念值如 `CONCEPT_PHASE_NEUTRAL`） |
| `previous_phase_code` | `string` | 選填 | 階段代碼 | 前一有效交易日階段 | Nullable（首筆紀錄可為 `null`） | 用於追蹤位階轉折脈絡 |
| `risk_regime` | `string` (Enum) | 必填 | N/A | 風險狀態 | Non-null | `LOW_STRESS \| MODERATE \| ELEVATED \| EXTREME_STRESS \| INDETERMINATE` |
| `threshold_config_version` | `string` | 必填 | 版本字串 | 門檻設定版本 | Non-null | 如 `threshold-TBD`；不可省略 |
| `source_indicator_id` | `string` | 必填 | N/A | 溯源鍵 | Non-null | 對應 `QuantitativeIndicators.indicator_snapshot_id` |
| `data_quality_status` | `string` (Enum) | 必填 | N/A | 資料品質 | Non-null | 若為 `MISSING` 則 `phase_code` 須降級為 `INDETERMINATE` |

```json
{
  "phase_event_id": "phase_TWII_20261127_001",
  "instrument_id": "TWII",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "phase_code": "CONCEPT_PHASE_NEUTRAL_TBD",
  "previous_phase_code": "CONCEPT_PHASE_NEUTRAL_TBD",
  "risk_regime": "MODERATE",
  "threshold_config_version": "threshold-TBD",
  "source_indicator_id": "ind_TWII_20261127_q010",
  "data_quality_status": "FRESH_VALID"
}
```

---

### 2.5 `StrategySignal` (客觀策略訊號 — 進場 / 停利)
- **所屬層級／管線**：Module 03 (Entry Strategy Engine) & Module 05 (Profit-taking Strategy Engine)（Operational Pipeline）
- **用途**：輸出客觀進場條件或停利／再平衡條件是否成立。**嚴格不包含任何個人資金、股數或固定扣款排程欄位**。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `signal_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一訊號鍵 |
| `module_id` | `string` (Enum) | 必填 | N/A | N/A | Non-null | `03_ENTRY_STRATEGY \| 05_PROFIT_TAKING` |
| `strategy_id` | `string` | 必填 | N/A | N/A | Non-null | 策略規則識別碼 |
| `strategy_version` | `string` | 必填 | SemVer | 策略版本 | Non-null | 如 `strat-entry-TBD` |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標的代碼 |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 判定截點時間 | Non-null | 含明確時區 |
| `condition_met` | `boolean` | 必填 | Boolean | 條件是否成立 | Nullable（資料品質不足時為 `null`） | `true \| false \| null` |
| `signal_state` | `string` (Enum) | 必填 | N/A | 訊號狀態 | Non-null | `TRIGGERED \| NOT_TRIGGERED \| SUSPENDED_STALE_DATA \| INDETERMINATE` |
| `objective_intensity_score` | `number` | 選填 | 無單位係數（精度 TBD） | 客觀強度係數 | Nullable | 僅代表客觀市場位階強度，**非下單金額或股數** |
| `evaluated_rule_refs` | `array<string>` | 必填 | 規則 ID 列表 | 觸發條件溯源 | Non-null | 至少 1 筆規則代碼（具體門檻數值 TBD） |
| `source_phase_event_id` | `string` | 必填 | N/A | 溯源鍵 | Non-null | 對應 `MarketPhase.phase_event_id` |
| `limitations_disclosure` | `string` | 必填 | 文字 | 限制揭露 | Non-null | 不可為空；須聲明僅為客觀條件評估，非個人化建議 |

```json
{
  "signal_id": "sig_entry_TWII_20261127_001",
  "module_id": "03_ENTRY_STRATEGY",
  "strategy_id": "STRAT_OBJECTIVE_ENTRY_CONCEPT",
  "strategy_version": "strat-entry-TBD",
  "instrument_id": "TWII",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "condition_met": false,
  "signal_state": "NOT_TRIGGERED",
  "objective_intensity_score": null,
  "evaluated_rule_refs": ["RULE_VALUATION_BAND_TBD"],
  "source_phase_event_id": "phase_TWII_20261127_001",
  "limitations_disclosure": "此訊號僅代表客觀市場條件評估，不包含個人資金配置、固定扣款排程或下單建議。"
}
```

---

### 2.6 `OpportunitySignal` (市場機會與異常觸發訊號)
- **所屬層級／管線**：Module 04 Opportunity Engine（Operational Pipeline）
- **用途**：辨識非日常極端狀態下之市場機會，並強制附帶歷史觀察、樣本數與研究限制揭露。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `opportunity_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一識別碼 |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標的代碼 |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 偵測截點時間 | Non-null | 含明確時區 |
| `opportunity_type` | `string` (Enum) | 必填 | N/A | 機會分類 | Non-null | `EXTREME_DEVIATION \| LIQUIDITY_SHOCK \| VOLATILITY_DISLOCATION \| NONE` |
| `is_active` | `boolean` | 必填 | Boolean | 是否觸發 | Non-null | `true \| false` |
| `historical_precedent_count` | `integer` | 必填 | 次數 | 歷史相似事件樣本數 | Non-null | `>= 0`；若低於統計門檻（TBD）須標註樣本不足 |
| `historical_context_summary` | `object` | 必填 | 結構化統計 | 歷史觀察區間 | Non-null | 僅呈現過去觀察期間與回撤／表現分佈，**不得宣稱為未來勝率** |
| `applicability_conditions` | `array<string>` | 必填 | 條件清單 | 適用條件 | Non-null | 明確列出成立前置條件 |
| `research_limitations` | `array<string>` | 必填 | 限制清單 | 統計與研究限制 | Non-null | 至少 1 條（如樣本數限制、結構變遷風險） |
| `source_indicator_id` | `string` | 必填 | N/A | 溯源鍵 | Non-null | 對應 `QuantitativeIndicators.indicator_snapshot_id` |

```json
{
  "opportunity_id": "opp_TWII_20261127_001",
  "instrument_id": "TWII",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "opportunity_type": "NONE",
  "is_active": false,
  "historical_precedent_count": 0,
  "historical_context_summary": {
    "observation_window": "TBD",
    "note": "當前未達概念性極端乖離條件，無觸發歷史機會事件。"
  },
  "applicability_conditions": ["需先通過 DataQualityStatus = FRESH_VALID 檢驗"],
  "research_limitations": [
    "歷史市場結構與利率環境可能改變，歷史觀察表現不等同未來獲利機率。"
  ],
  "source_indicator_id": "ind_TWII_20261127_q010"
}
```

---

### 2.7 `DecisionReport` (決策智慧報告)
- **所屬層級／管線**：Module 06 Decision Intelligence（Operational Pipeline）
- **用途**：彙整 01–05 模組之權威量化事實與 AI 輔助解釋文字（嚴格分離），交付 Presentation Layer。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `report_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一報告鍵 |
| `idempotency_key` | `string` | 必填 | N/A | N/A | Non-null | 防止同日同時段重複寫入 |
| `report_type` | `string` (Enum) | 必填 | N/A | 報告時段類型 | Non-null | `PRE_MARKET \| POST_MARKET \| AD_HOC_SNAPSHOT` |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 事實基準截點 | Non-null | 報告所有量化數值之統一基準時間 |
| `generated_at` | `string` (ISO 8601) | 必填 | 秒級 UTC | 報告產出時間 | Non-null | `>= as_of_time` |
| `valid_until` | `string` (ISO 8601) | 必填 | 秒級 UTC | 報告有效期限 | Non-null | 超過此時間前端強制顯示過期浮水印 |
| `overall_data_quality` | `string` (Enum) | 必填 | N/A | 整體資料品質 | Non-null | 對應 2.8 `DataQualityStatus.status_code` |
| `authoritative_facts` | `object` | 必填 | 量化事實快照 | 正式權威數值 | Non-null | 直接引用 `indicator_snapshot_id`, `phase_event_id`, `signal_ids`, `opportunity_ids`；**AI 唯讀不可修改** |
| `ai_explanation` | `object` | 選填 | AI 解釋結構 | AI 輔助說明 | Nullable（AI 故障或降級時為 `null`） | 必須通過 3.5 AI Output Schema 驗證；不可覆蓋 `authoritative_facts` |
| `anomaly_warnings` | `array<object>` | 必填 | 警示清單 | 矛盾／異常警示 | Non-null（無異常時為 `[]`） | 若 AI 與量化數值衝突，寫入 `ANOMALY_WARNING` 並阻斷違規解釋 |

```json
{
  "report_id": "rep_post_20261127_001",
  "idempotency_key": "POST_MARKET:2026-11-27:data-v1.0.0:quant-lib-v0.1.0",
  "report_type": "POST_MARKET",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "generated_at": "2026-11-27T08:32:00Z",
  "valid_until": "2026-11-28T01:00:00Z",
  "overall_data_quality": "FRESH_VALID",
  "authoritative_facts": {
    "indicator_snapshot_id": "ind_TWII_20261127_q010",
    "phase_event_id": "phase_TWII_20261127_001",
    "strategy_signal_ids": ["sig_entry_TWII_20261127_001"],
    "opportunity_signal_ids": ["opp_TWII_20261127_001"]
  },
  "ai_explanation": {
    "ai_output_version": "ai-out-v1.1",
    "is_auxiliary_only": true,
    "model_id": "TBD",
    "fact_claims": [
      {
        "claim_id": "clm_001",
        "claim_text": "本日短期均線乖離率為 -2.77%",
        "source_fact_id": "ind_TWII_20261127_q010",
        "cited_field": "metrics.dist_short",
        "cited_value": -0.0277
      },
      {
        "claim_id": "clm_002",
        "claim_text": "進場策略條件未成立（NOT_TRIGGERED）",
        "source_fact_id": "sig_entry_TWII_20261127_001",
        "cited_field": "signal_state",
        "cited_value": "NOT_TRIGGERED"
      }
    ],
    "explanation_text": "本日市場資料狀態為 FRESH_VALID，各項客觀指標與策略條件以正式量化快照為準。",
    "detected_anomalies": []
  },
  "anomaly_warnings": []
}
```

---

### 2.8 `DataQualityStatus` (資料品質健康狀態)
- **所屬層級／管線**：Data Management Layer 品質閘門 → Module 01 & Module 06 傳遞
- **用途**：統一描述資料新鮮度、缺漏、來源中斷與降級策略。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `quality_check_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一檢查鍵 |
| `instrument_id` | `string` | 必填 | N/A | N/A | Non-null | 標的代碼 |
| `checked_at` | `string` (ISO 8601) | 必填 | 秒級 UTC | 檢驗執行時間 | Non-null | 含時區 |
| `status_code` | `string` (Enum) | 必填 | N/A | 品質狀態碼 | Non-null | `FRESH_VALID \| STALE_DATA \| DEGRADED \| MISSING \| SOURCE_OUTAGE \| REJECTED_LOOKAHEAD` |
| `latest_valid_observation_time` | `string` (ISO 8601) | 選填 | 秒級 | 最後有效觀測時間 | Nullable（從未取得資料時為 `null`） | 降級顯示「最後有效資料」之依據 |
| `staleness_seconds` | `integer` | 選填 | 秒 | 資料距檢驗時點之經過秒數 | Nullable（`MISSING` 時為 `null`） | 計算基準：`max(0, floor((UTC(checked_at) - UTC(latest_valid_observation_time)) / 1000))`；觸發 `STALE_DATA` 之具體門檻秒數標記 `TBD` |
| `failed_guards` | `array<string>` | 必填 | 閘門名稱清單 | 失敗項目 | Non-null（全通過時為 `[]`） | 如 `CLOSING_FRESHNESS_GUARD`, `NULL_VALUE_GUARD` |
| `degradation_action` | `string` (Enum) | 必填 | N/A | 降級處置 | Non-null | `NONE \| SERVE_CACHED_WITH_BANNER \| SUSPEND_STRATEGY_SIGNALS \| ABORT_REPORT` |

```json
{
  "quality_check_id": "dq_TWII_20261127_001",
  "instrument_id": "TWII",
  "checked_at": "2026-11-27T08:30:55Z",
  "status_code": "FRESH_VALID",
  "latest_valid_observation_time": "2026-11-27T13:30:00+08:00",
  "staleness_seconds": 10855,
  "failed_guards": [],
  "degradation_action": "NONE"
}
```

---

### 2.9 `ResearchDataset` (跨資產研究資料集)
- **所屬層級／管線**：Research Pipeline（Module 07 Investment Competitiveness Engine 專用輸入；**單向唯讀**）
- **用途**：定義跨資產（ETF、股票指數、定存、公債、CPI、匯率）異質頻率資料切片與對齊規則，嚴禁製造虛假高頻精確度。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `dataset_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一資料集快照鍵 |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 研究截點時間 | Non-null | 所有納入資料點皆須 `data_publication_time <= as_of_time` |
| `base_currency` | `string` (ISO 4217) | 必填 | 幣別代碼 | 比較基準幣別 | Non-null | 如 `TWD` 或 `USD` |
| `alignment_boundary` | `string` (Enum) | 必填 | N/A | 跨資產對齊邊界 | Non-null | `MONTHLY_END \| QUARTERLY_END \| ANNUAL_END`（**禁止日頻插值對齊月度 CPI/利率**） |
| `inflation_series_id` | `string` | 選填 | N/A | 通膨平減基準 | Nullable（名目研究可為 `null`） | 須標記公布延遲與修訂版本 |
| `instruments` | `array<object>` | 必填 | 資產定義清單 | 研究標的集合 | Non-null | 至少 2 項以上方可比較；不限於單一 ETF 或台股 |
| `instruments[].instrument_id` | `string` | 必填 | N/A | 標的代碼 | Non-null | 如 `ETF_GLOBAL_SAMPLE`, `BANK_DEPOSIT_TW_1Y`, `GOV_BOND_10Y` |
| `instruments[].asset_class` | `string` (Enum) | 必填 | N/A | 資產類別 | Non-null | `ETF \| EQUITY_INDEX \| FIXED_DEPOSIT \| GOV_BOND \| MACRO_CPI \| FX_RATE` |
| `instruments[].native_frequency` | `string` (Enum) | 必填 | N/A | 原生頻率 | Non-null | 必須忠實反映原生頻率，禁止偽造日頻 |
| `instruments[].return_methodology` | `string` (Enum) | 必填 | N/A | 報酬計算口徑 | Non-null | `TOTAL_RETURN \| PRICE_ONLY \| COMPOUND_INTEREST \| YTM_REINVESTMENT` |
| `read_only_snapshot_hash` | `string` | 必填 | SHA-256 | 不可變快照指紋 | Non-null | 確保研究重現性且驗證資料來源為唯讀快照 |

```json
{
  "dataset_id": "rds_cross_asset_20261127_001",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "base_currency": "TWD",
  "alignment_boundary": "MONTHLY_END",
  "inflation_series_id": "CPI_TW_OFFICIAL",
  "instruments": [
    {
      "instrument_id": "INDEX_TW_BROAD_SAMPLE",
      "asset_class": "EQUITY_INDEX",
      "native_frequency": "DAILY",
      "return_methodology": "TOTAL_RETURN",
      "currency": "TWD"
    },
    {
      "instrument_id": "BANK_DEPOSIT_1Y_SAMPLE",
      "asset_class": "FIXED_DEPOSIT",
      "native_frequency": "IRREGULAR_POLICY",
      "return_methodology": "COMPOUND_INTEREST",
      "currency": "TWD"
    },
    {
      "instrument_id": "GOV_BOND_10Y_SAMPLE",
      "asset_class": "GOV_BOND",
      "native_frequency": "MONTHLY",
      "return_methodology": "YTM_REINVESTMENT",
      "currency": "TWD"
    }
  ],
  "read_only_snapshot_hash": "881451ab968b62ad99ce80de61087fdbd8bd46ebee2e9b53bc7ab11b8ac4b2fc"
}
```

---

### 2.10 `ResearchResult` (跨資產投資競爭力研究結果)
- **所屬層級／管線**：Research Pipeline（Module 07 產出；**僅寫入研究專屬儲存區，嚴禁回寫營運庫**）
- **用途**：以「四態研究結論」格式輸出跨資產滾動期間回報、實質購買力與統計推論，**原生支援「無顯著優勢」與「資料不足無法判定」**。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `research_result_id` | `string` | 必填 | N/A | N/A | Non-null | 唯一研究結果鍵 |
| `dataset_id` | `string` | 必填 | N/A | 溯源鍵 | Non-null | 對應 `ResearchDataset.dataset_id` |
| `calc_version` | `string` | 必填 | SemVer | 純函式套件版本 | Non-null | 獨立載入之版本化純函式套件版本 |
| `strategy_version` | `string` | 選填 | SemVer | 策略版本（僅策略研究） | Nullable（純資產比較時為 `null`） | 對應受測策略版本 |
| `as_of_time` | `string` (ISO 8601) | 必填 | 秒級 | 研究截點時間 | Non-null | 與 `ResearchDataset.as_of_time` 一致 |
| `system_processing_time` | `string` (ISO 8601) | 必填 | 秒級 UTC | 運算完成時間 | Non-null | 含時區 |
| `sample_period_start` | `string` (`YYYY-MM-DD`) | 必填 | 日期 | 研究樣本起日 | Non-null | 合法 ISO 日期，須 `< sample_period_end` |
| `sample_period_end` | `string` (`YYYY-MM-DD`) | 必填 | 日期 | 研究樣本迄日 | Non-null | 須 `<= as_of_time` 所屬日期 |
| `benchmark_id` | `string` | 必填 | 標的代碼 | 比較基準標的 | Non-null | 須存在於 `ResearchDataset.instruments` 中（如定存、公債或市場指數） |
| `determination_status` | `string` (Enum) | 必填 | N/A | 客觀判定結論 | Non-null | `ADVANTAGE_OBSERVED_WITH_LIMITS \| NO_DEMONSTRATED_ADVANTAGE \| UNDERPERFORMED_BENCHMARK \| INSUFFICIENT_DATA` |
| `historical_observations` | `object` | 必填 | 歷史統計結構 | 1. 歷史觀察結果 | Non-null | 必含 `rolling_horizons_years` (`array<integer>`)、`rolling_window_count`、`subject_real_return_median`、`benchmark_return`、`excess_return`（`= subject_real_return_median - benchmark_return`）、`max_drawdown_real` |
| `model_assumptions` | `object` | 必填 | 模型假設清單 | 2. 模型假設條件 | Non-null | 必揭露費用率、稅負、再投資、換匯與通膨基期假設（未定項標記 `TBD`） |
| `statistical_inferences` | `object` | 必填 | 統計檢定結構 | 3. 統計推論與限制 | Non-null | 必含 `sample_count`、`overlapping_windows`、`confidence_interval`（含 `level`, `lower_bound`, `upper_bound`, `method`）、`statistical_test_result`（含 `test_name`, `p_value`, `is_statistically_significant`）；未決統計法標記 `TBD` |
| `insufficient_data_reason` | `string` | 選填 | 文字 | 4. 無法判定原因 | Nullable（僅當 `determination_status == INSUFFICIENT_DATA` 時必填） | 說明缺失資產或樣本長度不足原因 |
| `target_storage_zone` | `string` (Enum) | 必填 | N/A | 寫入隔離標記 | Non-null | 固定為 `RESEARCH_STORE_ONLY`（禁止寫入 `OPERATIONAL_STORE`） |

```json
{
  "research_result_id": "res_comp_20261127_001",
  "dataset_id": "rds_cross_asset_20261127_001",
  "calc_version": "quant-lib-v0.1.0",
  "strategy_version": null,
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "system_processing_time": "2026-11-27T09:15:00Z",
  "sample_period_start": "2011-11-30",
  "sample_period_end": "2026-11-27",
  "benchmark_id": "BANK_DEPOSIT_1Y_SAMPLE",
  "determination_status": "NO_DEMONSTRATED_ADVANTAGE",
  "historical_observations": {
    "rolling_horizons_years": [5],
    "rolling_window_count": 120,
    "subject_real_return_median": 0.042,
    "benchmark_return": 0.044,
    "excess_return": -0.002,
    "real_purchasing_power_ratio_min": 0.895,
    "max_drawdown_real": -0.241
  },
  "model_assumptions": {
    "expense_ratio_annual": "TBD",
    "dividend_tax_rate": "TBD",
    "fx_conversion_cost": "TBD",
    "reinvestment_assumption": "END_OF_PERIOD_MONTHLY",
    "cpi_deflator_source": "CPI_TW_OFFICIAL"
  },
  "statistical_inferences": {
    "sample_count": 120,
    "overlapping_windows": true,
    "confidence_interval": {
      "level": "TBD",
      "lower_bound": -0.032,
      "upper_bound": 0.028,
      "method": "TBD"
    },
    "statistical_test_result": {
      "test_name": "TBD",
      "p_value": null,
      "is_statistically_significant": false
    },
    "conclusion_note": "於 2011-11-30 至 2026-11-27 之 120 組 5 年滾動視窗中，受測標的實質報酬中位數（0.042）相較基準（0.044）超額報酬為 -0.002，信賴區間 [-0.032, 0.028] 跨過 0 且未達統計顯著，故判定 NO_DEMONSTRATED_ADVANTAGE；歷史觀察不等同未來機率。"
  },
  "insufficient_data_reason": null,
  "target_storage_zone": "RESEARCH_STORE_ONLY"
}
```

---

### 2.11 `AIExplanationOutput` (AI 輔助解釋正式輸出合約)
- **所屬層級／管線**：Module 06 Decision Intelligence（經 Multi-Layer Guardrail 驗證後掛載於 `DecisionReport.ai_explanation`）
- **用途**：強制規範 AI 產出之結構化欄位，確保每一項事實主張皆可追溯至正式 `Fact ID`，且嚴格禁止覆蓋或修改量化結果。

| 欄位名稱 | 資料型別 | 必填/選填 | 單位與精度 | 時間語意 | Nullable 規則 | 驗證規則 |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| `ai_output_version` | `string` | 必填 | SemVer | 合約版本 | Non-null | 如 `ai-out-v1.1` |
| `is_auxiliary_only` | `boolean` | 必填 | Boolean | 輔助定位標記 | Non-null | 固定為 `true`；AI 解釋不可取代正式量化結果 |
| `model_id` | `string` | 必填 | 模型識別碼 | N/A | Non-null | 未定前標記 `"TBD"` |
| `fact_claims` | `array<object>` | 必填 | 事實主張清單 | 溯源主張 | Non-null | 每筆主張必含 `claim_id`, `claim_text`, `source_fact_id`, `cited_field`, `cited_value`；**每筆 `source_fact_id` 須存在於輸入之 `authoritative_facts` 中** |
| `explanation_text` | `string` | 必填 | 自然語言摘要 | 解釋文本 | Non-null | 嚴格由 `fact_claims` 衍生，禁止出現明日價格預測或越權數值修改 |
| `detected_anomalies` | `array<object>` | 必填 | 異常警示清單 | 矛盾回報 | Non-null（無異常時為 `[]`） | 每筆必含 `anomaly_id`, `source_fact_id`, `severity` (`WARNING \| CRITICAL`), `description`, `action_taken`（固定為 `"FLAGGED_ONLY_NO_OVERWRITE"`） |
| `validation_gate_result` | `object` | 必填 | 閘門驗證結果 | 放行檢驗 | Non-null | 必含 `schema_valid`, `all_claims_traceable`, `numeric_cross_check_passed`, `forbidden_prediction_terms_found`, `overwrote_official_facts`（須為 `false`） |

```json
{
  "ai_output_version": "ai-out-v1.1",
  "is_auxiliary_only": true,
  "model_id": "TBD",
  "fact_claims": [
    {
      "claim_id": "clm_001",
      "claim_text": "截至 2026-11-27T14:30:00+08:00，指數收盤為 23150.45，短期均線乖離率為 -2.77%",
      "source_fact_id": "ind_TWII_20261127_q010",
      "cited_field": "metrics.dist_short",
      "cited_value": -0.0277
    },
    {
      "claim_id": "clm_002",
      "claim_text": "成交量欄位未收錄（null），不作量能推估",
      "source_fact_id": "norm_TWII_20261127_v1",
      "cited_field": "volume",
      "cited_value": null
    },
    {
      "claim_id": "clm_003",
      "claim_text": "進場策略訊號狀態為 NOT_TRIGGERED（condition_met = false）",
      "source_fact_id": "sig_entry_TWII_20261127_001",
      "cited_field": "condition_met",
      "cited_value": false
    }
  ],
  "explanation_text": "本日收盤與短期乖離率均以正式量化快照為準；成交量資料未收錄故不推論量能，進場策略條件目前未成立。",
  "detected_anomalies": [],
  "validation_gate_result": {
    "schema_valid": true,
    "all_claims_traceable": true,
    "numeric_cross_check_passed": true,
    "forbidden_prediction_terms_found": false,
    "overwrote_official_facts": false
  }
}
```

---

## 3. Pipeline Data Flows & Edge-Case Contracts (管線資料流與邊界情境範例)

### 3.1 Operational Pipeline 資料流範例（單向無循環）
`MarketObservation` → `NormalizedMarketData` → `DataQualityStatus` → `QuantitativeIndicators` → `MarketPhase` → `StrategySignal` / `OpportunitySignal` → `DecisionReport`

```json
{
  "pipeline": "OPERATIONAL",
  "execution_id": "op_run_20261127_post_001",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "lineage_chain": {
    "step_1_acquisition": "obs_20261127_TWII_r0_a1b2c3",
    "step_2_management_and_m01": {
      "normalized_record_id": "norm_TWII_20261127_v1",
      "quality_check_id": "dq_TWII_20261127_001",
      "quality_status": "FRESH_VALID"
    },
    "step_3_quant_engine_m02": {
      "quant_pkg_version": "quant-lib-v0.1.0",
      "indicator_snapshot_id": "ind_TWII_20261127_q010",
      "phase_event_id": "phase_TWII_20261127_001"
    },
    "step_4_strategy_m03_m04_m05": {
      "entry_signal_id": "sig_entry_TWII_20261127_001",
      "opportunity_signal_id": "opp_TWII_20261127_001"
    },
    "step_5_decision_m06": {
      "report_id": "rep_post_20261127_001",
      "ai_overwrote_quant": false
    }
  }
}
```

### 3.2 Research Pipeline 資料流範例（獨立執行與寫入隔離）
`Read-Only Snapshot` → `ResearchDataset` → `Module 07 (獨立載入 quant-lib-v0.1.0)` → `ResearchResult (RESEARCH_STORE_ONLY)`

```json
{
  "pipeline": "RESEARCH",
  "execution_id": "rp_job_20261127_comp_001",
  "runtime_isolation": "INDEPENDENT_WORKER_NO_OP_RESOURCE_SHARING",
  "quant_pkg_version": "quant-lib-v0.1.0",
  "read_source": {
    "mode": "READ_ONLY_SNAPSHOT",
    "dataset_id": "rds_cross_asset_20261127_001"
  },
  "write_target": {
    "zone": "RESEARCH_STORE_ONLY",
    "research_result_id": "res_comp_20261127_001",
    "operational_db_write_permitted": false
  }
}
```

### 3.3 As-of Time 防止 Lookahead Bias 資料範例（CPI 公布延遲與修訂過濾）
情境：回測時間截點 `as_of_time = 2026-06-03T13:30:00+08:00`。2026 年 5 月 CPI 實際於 **2026-06-05** 才公布，且 2026 年 4 月 CPI 於 2026-06-05 發布修訂版（`revision_seq = 1`）。系統必須排除 5 月 CPI 與 4 月未來修訂版，僅納入 `data_publication_time <= as_of_time` 之 4 月初值（`revision_seq = 0`）。

```json
{
  "query_as_of_time": "2026-06-03T13:30:00+08:00",
  "candidate_records": [
    {
      "record_id": "cpi_tw_202604_r0",
      "market_observation_time": "2026-04-30T23:59:59+08:00",
      "data_publication_time": "2026-05-05T16:00:00+08:00",
      "revision_seq": 0,
      "revision_publication_time": "2026-05-05T16:00:00+08:00",
      "value": 107.20,
      "eligible_under_as_of": true,
      "decision": "INCLUDED"
    },
    {
      "record_id": "cpi_tw_202604_r1",
      "market_observation_time": "2026-04-30T23:59:59+08:00",
      "data_publication_time": "2026-05-05T16:00:00+08:00",
      "revision_seq": 1,
      "revision_publication_time": "2026-06-05T16:00:00+08:00",
      "value": 107.35,
      "eligible_under_as_of": false,
      "decision": "REJECTED_LOOKAHEAD_FUTURE_REVISION"
    },
    {
      "record_id": "cpi_tw_202605_r0",
      "market_observation_time": "2026-05-31T23:59:59+08:00",
      "data_publication_time": "2026-06-05T16:00:00+08:00",
      "revision_seq": 0,
      "revision_publication_time": "2026-06-05T16:00:00+08:00",
      "value": 107.50,
      "eligible_under_as_of": false,
      "decision": "REJECTED_LOOKAHEAD_UNPUBLISHED"
    }
  ]
}
```

### 3.4 `STALE_DATA` 與資料缺漏降級處理範例
情境：交易日盤後資料源中斷，無法取得當日收盤價。系統不得偽造或靜默回退舊日資料冒充當日報告，必須標記 `STALE_DATA`、暫停策略訊號觸發（`SUSPENDED_STALE_DATA`）並回傳最後有效觀測時間。

```json
{
  "quality_status": {
    "quality_check_id": "dq_TWII_20261128_fail",
    "instrument_id": "TWII",
    "checked_at": "2026-11-28T08:35:00Z",
    "status_code": "STALE_DATA",
    "latest_valid_observation_time": "2026-11-27T13:30:00+08:00",
    "staleness_seconds": 97500,
    "failed_guards": ["CLOSING_FRESHNESS_GUARD", "UPSTREAM_SOURCE_TIMEOUT"],
    "degradation_action": "SUSPEND_STRATEGY_SIGNALS"
  },
  "degraded_strategy_signal": {
    "signal_id": "sig_entry_TWII_20261128_degraded",
    "module_id": "03_ENTRY_STRATEGY",
    "strategy_id": "STRAT_OBJECTIVE_ENTRY_CONCEPT",
    "strategy_version": "strat-entry-TBD",
    "instrument_id": "TWII",
    "as_of_time": "2026-11-28T14:30:00+08:00",
    "condition_met": null,
    "signal_state": "SUSPENDED_STALE_DATA",
    "objective_intensity_score": null,
    "evaluated_rule_refs": ["QUALITY_GATE_BLOCKED"],
    "source_phase_event_id": "phase_TWII_20261127_001",
    "limitations_disclosure": "本日收盤資料尚未更新（STALE_DATA），暫停策略條件判定，顯示最後有效資料時間 2026-11-27T13:30:00+08:00。"
  }
}
```

### 3.5 AI 結構化輸入與異常警示範例（完整輸出合約見 2.11 `AIExplanationOutput`）

#### AI 結構化輸入（唯讀事實快照）
```json
{
  "ai_input_version": "ai-in-v1.1",
  "as_of_time": "2026-11-27T14:30:00+08:00",
  "constraints": {
    "may_modify_quantitative_values": false,
    "may_override_strategy_signals": false,
    "may_predict_future_price": false,
    "on_discrepancy_action": "EMIT_ANOMALY_WARNING_ONLY"
  },
  "authoritative_facts": [
    {
      "fact_id": "norm_TWII_20261127_v1",
      "close_value": 23150.45,
      "volume": null
    },
    {
      "fact_id": "ind_TWII_20261127_q010",
      "dist_short": -0.0277
    },
    {
      "fact_id": "sig_entry_TWII_20261127_001",
      "condition_met": false,
      "signal_state": "NOT_TRIGGERED"
    }
  ]
}
```

#### AI 異常偵測輸出範例（僅警示、嚴禁覆蓋正式數值）
```json
{
  "ai_output_version": "ai-out-v1.1",
  "is_auxiliary_only": true,
  "model_id": "TBD",
  "fact_claims": [
    {
      "claim_id": "clm_warn_001",
      "claim_text": "短期均線乖離率為 -2.77%",
      "source_fact_id": "ind_TWII_20261127_q010",
      "cited_field": "metrics.dist_short",
      "cited_value": -0.0277
    }
  ],
  "explanation_text": "偵測到上游資料快照存在潛在口徑提醒，已發出警示，所有正式數值維持以量化引擎快照為準。",
  "detected_anomalies": [
    {
      "anomaly_id": "anom_20261127_001",
      "source_fact_id": "norm_TWII_20261127_v1",
      "severity": "WARNING",
      "description": "成交量欄位為 null（上游未提供），分析文本已略過量能解讀。",
      "action_taken": "FLAGGED_ONLY_NO_OVERWRITE"
    }
  ],
  "validation_gate_result": {
    "schema_valid": true,
    "all_claims_traceable": true,
    "numeric_cross_check_passed": true,
    "forbidden_prediction_terms_found": false,
    "overwrote_official_facts": false
  }
}
```

---

## 4. Operational vs. Research 資料權限邊界矩陣

| 資料儲存區 / 物件 | Operational Pipeline 權限 | Research Pipeline 權限 | AI Explainer 權限 |
| :--- | :---: | :---: | :---: |
| `MarketObservation` / `NormalizedMarketData` | **Read / Write** | **Read-Only（唯讀快照／副本）** | **No Direct Access** |
| `QuantitativeIndicators` / `MarketPhase` / `StrategySignal` | **Read / Write** | **Read-Only** | **Read-Only（脫敏快照）** |
| `DecisionReport.authoritative_facts` | **Read / Write** | **No Write** | **Read-Only（嚴禁覆蓋）** |
| `DecisionReport.ai_explanation` | **Write（經多層閘門驗證）** | **No Access** | **Propose Only（須經閘門校驗）** |
| `ResearchDataset` / `ResearchResult` (`RESEARCH_STORE_ONLY`) | **No Write（不依賴研究狀態）** | **Read / Write** | **No Direct Access** |

---

## 5. 尚未決定的資料規格清單 (Pending / TBD Register)

以下項目刻意保留為 **`TBD`**，待後續階段（ADR、策略規格核准與實作測試）確認，本合約階段不擅自拍板：

1. **浮點精度與容許誤差 `ε`**：各類指標小數位數、四捨五入規則（如 Half-Even vs Half-Up）與跨環境誤差門檻。
2. **正式指標視窗與市場階段門檻**：`ma_short` / `ma_long` 天數、正式階段代碼集合與分位數切點。
3. **正式策略規則與機會觸發門檻**：Module 03、04、05 之具體參數與最低歷史樣本數要求。
4. **Module 07 成本與統計推論方法**：費用率、稅率、換匯成本模型、重疊滾動視窗之信賴區間（CI）估計法（如 Block Bootstrap / Newey-West）。
5. **資料品質過期容忍門檻**：`staleness_seconds` 觸發 `STALE_DATA` 的具體秒數與排程時間窗。
6. **底層序列化與儲存技術型別**：JSON / Parquet / PostgreSQL 對應實體型別（依 ADR-003 決定）。
