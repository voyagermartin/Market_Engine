# MARKET ENGINE 2.0 — System Architecture Specification
> **文件版本**：`Draft 1.1`  
> **制定日期**：2026-11-29（最後修訂：2026-12-02）  
> **審查狀態**：`In Review`  
> **參引標準**：[PRODUCT_SCOPE.md](../product/PRODUCT_SCOPE.md) 與 [ENGINEERING_PROTOCOL.md](../operations/ENGINEERING_PROTOCOL.md)

---

## 1. Architectural Overview & Principles (架構總覽與核心原則)

Market Engine 2.0 是一套專為長期投資決策設計的**可重複執行、可驗證、可解釋、可追溯**的市場決策智慧平台（Investment Decision Intelligence Platform）。

系統不以預測明日價格或波段絕對高低點為核心，而是透過客觀量化工程協助使用者掌握市場客觀狀態與歷史機率結構。

### 1.1 核心架構原則 (Core Principles)
1. **決定性計算與 AI 邊界清晰 (Deterministic Compute vs. AI Explanation)**：
   量化引擎（Quantitative Engine）為數據與訊號的唯一權威來源。AI 僅承擔歸納、解釋、摘要與矛盾警示，絕無修改或覆蓋量化數值與策略訊號之權力。
2. **營運管線與研究管線實質隔離 (Operational vs. Research Decoupling)**：
   每日高時效需求的日常市場監控運作（Operational Pipeline），與運算密集、跨資產、多週期的深度量化研究（Research Pipeline）在執行環境、資料存取與故障範圍上徹底解耦。
3. **客觀無偏見原則 (Null Hypothesis Capability)**：
   研究引擎與策略引擎不得預設任何標的或策略具備歷史勝率優勢，架構必須能完整容許並客觀呈現「策略無顯著優勢」或「落後基準」的結論。
4. **視覺優先與受控預覽 (Visual-First with Access-Controlled Preview)**：
   所有重大決策產出與界面里程碑均支援獨立且受存取控制（如密碼保護）的預覽環境，供驗收確認。

### 1.2 平台存取控制與個人金融資料禁區界限 (Boundary Clarification)
系統嚴格區分「平台維運存取控制」與「個人金融資料禁區」：

- **平台允許與必須具備之存取控制 (Allowed Platform Controls)**：
  - 平台管理員與操作者權限控管。
  - 獨立 Preview 預覽環境的密碼保護或 HTTP Basic Auth 存取驗證。
  - 部署環境、維運端點與 API 服務之基礎設施金鑰管理。
- **絕對禁止之個人金融業務邊界 (Strictly Forbidden Financial Scope)**：
  - 嚴禁銀行與證券商交易帳戶串接。
  - 嚴禁個人資產、持倉部位與庫存股數管理。
  - 嚴禁個人買進平均成本、未實現/已實現損益與個人交易流水記錄。
  - 嚴禁個人投資資金池、單筆投入金額或股數管理。
  - 嚴禁個人化財務風險承受度評估或理財顧問建議。
  - 嚴禁任何自動下單或程式化交易委託。

---

## 2. Six-Layer Architecture Specification (六層架構規格)

系統劃分為職責清晰、單向依賴的六層架構模型：

```mermaid
flowchart TD
    subgraph L1["1. Data Acquisition Layer (資料採集層)"]
        DA_Ext["外部公開市場與總經資料源<br>(交易所行情、海外指標、總經統計等)"]
        DA_Adapter["多源採集適配器 (Ingestion Adapters)<br><i>連線管理 / 斷路器 / 來源標註</i>"]
        DA_Ext --> DA_Adapter
    end

    subgraph L2["2. Data Management Layer (資料管理層)"]
        DM_Clean["資料清洗與時鐘對齊 (Time Alignment)"]
        DM_Guard["品質防衛與四態時間戳 (Time Semantics & Quality Gate)"]
        DM_Store[("正規化時序事實存儲 (Fact Base)<br><i>不可變記錄 / 版本標註</i>")]
        DM_Clean --> DM_Guard --> DM_Store
    end

    subgraph Shared_Pkg["跨管線版本化純函式套件 (Versioned Pure-Function Package)"]
        QE_Pkg["Quant Math & Indicator Library<br><i>無狀態純函式套件：各自獨立載入執行，不共享執行期資源</i>"]
    end

    subgraph OP_Pipeline["Operational Pipeline (日常營運管線 - 獨立執行環境)"]
        subgraph L2_MI["Market Intelligence 資料產品組裝 (嚴格單向，無循環依賴)"]
            M01["01 Market Intelligence<br><i>封裝經驗證之市場資料與品質狀態（非數值計算權威）</i>"]
        end

        subgraph L3["3. Quantitative Engine Layer (量化運算核心層 - 數值權威唯一來源)"]
            QE_Calc["營運量化運算服務 (Operational Quant Runner)<br><i>獨立載入版本化純函式套件計算指標與分位數</i>"]
            QE_Phase["02 Market Phase Engine<br><i>市場階段與風險引擎</i>"]
            QE_Calc --> QE_Phase
        end

        subgraph L4["4. Strategy Engine Layer (客觀策略引擎層 - 規則評估)"]
            SE_Entry["03 Entry Strategy Engine<br><i>客觀進場決策標準</i>"]
            SE_Opp["04 Opportunity Engine<br><i>機會與異常訊號</i>"]
            SE_Exit["05 Profit-taking Strategy Engine<br><i>停利與再平衡評估</i>"]
        end

        subgraph L5["5. Decision Intelligence Layer (決策智慧層)"]
            DI_Agg["06 Decision Intelligence<br><i>決策事實聚合器</i>"]
            DI_AI["AI 決策解釋模組 (AI Explainer)<br><i>僅具摘要與矛盾警示權</i>"]
            DI_Gate["多層雙向防護閘門<br><i>Schema 驗證與交叉校驗</i>"]
            DI_Agg --> DI_Gate
            DI_Agg --> DI_AI --> DI_Gate
        end
    end

    subgraph RP_Pipeline["Research Pipeline (獨立研究管線 - 獨立執行、排程、寫入與故障隔離)"]
        RP_Snap[("唯讀歷史資料快照 / 研究資料源<br><i>單向唯讀存取，嚴禁回寫營運庫</i>")]
        M07["07 Investment Competitiveness Engine<br><i>通用跨資產投資競爭力研究子系統（獨立載入純函式套件）</i>"]
        RP_Out[("研究結果專屬儲存區")]
        RP_Snap --> M07 --> RP_Out
    end

    subgraph L6["6. Presentation & Access Layer (展示與存取層 - 請求授權與唯讀交付分離)"]
        User_Client["使用者 / 驗收者請求"]
        PL_Auth["平台存取控制閘門 (Preview / Admin Auth)<br><i>僅負責外部請求身份與環境授權驗證</i>"]
        PL_Dash["即時決策儀表板 (Dashboard / PWA)"]
        PL_Reports["結構化盤前/盤後報告"]
        PL_Research["獨立通用研究工作台 (Research Workspace)"]
        User_Client --> PL_Auth
        PL_Auth -->|"授權通過之存取請求"| PL_Dash
        PL_Auth -->|"授權通過之存取請求"| PL_Reports
        PL_Auth -->|"授權通過之存取請求"| PL_Research
    end

    DA_Adapter --> DM_Clean
    DM_Store --> M01
    DM_Store -.->|"單向唯讀映射 / 快照"| RP_Snap
    QE_Pkg -.->|"獨立載入版本化套件（不共享執行期）"| QE_Calc
    QE_Pkg -.->|"獨立載入版本化套件（不共享執行期）"| M07
    M01 --> QE_Calc
    QE_Calc --> SE_Entry
    QE_Phase --> SE_Entry
    QE_Calc --> SE_Opp
    QE_Phase --> SE_Opp
    QE_Phase --> SE_Exit
    M01 --> DI_Agg
    QE_Calc --> DI_Agg
    QE_Phase --> DI_Agg
    SE_Entry --> DI_Agg
    SE_Opp --> DI_Agg
    SE_Exit --> DI_Agg
    DI_Gate -->|"內部唯讀決策輸出"| PL_Dash
    DI_Gate -->|"內部唯讀報告輸出"| PL_Reports
    RP_Out -->|"內部唯讀研究輸出"| PL_Research
```

### 2.1 各層詳細職責與邊界定義

| 層次名稱 | 核心責任 | 主要輸入 | 主要輸出 | 上下游依賴 | 隔離與防護邊界 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Data Acquisition Layer** (採集層) | 負責外部公開端點連接、連線池管理、超時重試、網路斷路器與來源元資料管理。 | 外部第三方公開 API、歷史公開資料集。 | 原始資料封包（Raw Ingestion Payload，標註來源端點與採集時間）。 | 資料流入全系統之第一站。 | 不進行任何數值清洗或指標計算；網路失敗時阻斷於採集層，不污染後續流程。 |
| **2. Data Management Layer** (管理層) | 執行資料格式標準化、多源時鐘對齊、休市日濾除、時序品質檢查與版本註冊。 | 原始資料封包。 | 正規化不可變事實（Normalized Fact Records，具備唯一指紋與資料版本號）。 | 依賴採集層；供應 01 模組、量化層與研究管線唯讀快照。 | 嚴格阻絕未通過品質檢驗的異常資料；嚴禁儲存任何個人隱私欄位。 |
| **3. Quantitative Engine Layer** (量化層) | **全系統數值計算之唯一權威來源**。提供共用量化計算函式庫（指標、分位數、統計運算）與市場階段判定。 | 正規化事實記錄、市場情報資料產品、總體經濟指標。 | 衍生指標時序、市場階段 (Phase)、可供研究管線複用之純函數計算能力。 | 依賴資料管理層與 01 模組；供應策略層與決策層。 | 純函數式邏輯，在相同資料快照、計算版本、參數與受控環境下應能重現可驗證結果；嚴禁 AI 介入或覆蓋運算。 |
| **4. Strategy Engine Layer** (策略層) | **客觀條件判定核心**。依據量化指標評估進場門檻、停利條件或特殊機會是否觸發。 | 量化指標、市場階段判定事實。 | 結構化策略訊號（包含成立布林值、強度係數與歷史限制標籤）。 | 依賴量化運算層；供應決策層。 | 僅輸出客觀市場規則觸發狀態；**絕不設定定期投資排程，絕不管理個人資金/股數**。 |
| **5. Decision Intelligence Layer** (決策層) | 聚合量化事實與策略訊號；調度 AI 生成結構化解釋文字；實施雙向交叉檢驗防護。 | 結構化指標、策略訊號、情境對比數據。 | 結構化決策摘要、盤前/盤後報告文字、AI 解釋卡片、異常矛盾警示。 | 依賴 01 模組、量化層與策略層；供應展示層。 | AI 僅能存取脫敏量化事實；AI 輸出若與數值衝突，強制標記警示，不得覆蓋數值。 |
| **6. Presentation & Access Layer** (展示層) | 支援受控存取驗證（Preview Auth），提供低延遲、離線友善（PWA）的可視化儀表板、報告與獨立研究工作台。 | 決策層輸出之結構化 JSON 與研究儲存區產出。 | 視覺化網頁、可視化圖表、研究視圖。 | 依賴決策層與研究結果唯讀 API。 | 純展示與客戶端渲染；無交易下單介面，不提供個人財務記帳或持倉功能。 |

---

## 3. Seven Core Engine Modules (七大核心模組規格)

七大模組劃分落實高內聚、低耦合原則，其責任邊界定義如下：

### 01 Market Intelligence (市場情報模組)
- **職責**：定位為市場情報與資料產品組裝模組，嚴格採**單向資料流（無循環依賴）**，將資料管理層驗證合格之正規化時序數據整理為高語意化之「市場情報資料產品（Market Intelligence Data Products）」，對下游量化引擎與決策層提供統一資料介面與品質健康狀態（`FRESH_VALID`, `STALE_DATA`, `DEGRADED`, `MISSING`）。
- **輸入**：資料管理層的正規化收盤價、海外觀測與宏觀指標事實記錄。
- **輸出**：標準化市場情報物件（包含標的行情、品質標記、更新時效與資料產品封裝）。
- **依賴**：僅依賴 Data Management Layer（不反向依賴 Quantitative Engine，徹底消除循環依賴）。
- **禁區 (Anti-Scope)**：不負責底層 HTTP 爬取連線（屬 Data Acquisition），不擔任獨立的 MA、Dist 或波動率計算器，且**不得成為數值計算權威**（數值計算權威歸屬 Quantitative Engine）。
- **所屬管線**：**Operational Pipeline**（驗證後之歷史底座亦可透過單向唯讀機制供應 Research Pipeline）。

### 02 Market Phase Engine (市場階段引擎)
- **職責**：整合短中長期均線偏離度、波動率指標與市場宏觀指標，客觀劃分市場階段與系統性風險等級（概念示例：如 T1～T5 等多級市場階段分類；正式分級定義、指標組合與門檻留待後續策略規格與 PO 核准，本架構不預先鎖定門檻）。
- **輸入**：01 模組之市場情報資料產品、Quantitative Engine 衍生指標、經核准之門檻配置版本。
- **輸出**：標準化市場階段標籤、位階評估資訊、長線風險提醒。
- **依賴**：01 模組、Quantitative Engine 共用計算函式庫。
- **禁區**：嚴禁預測明日價格或明日階段；不得將未經客觀量化的主觀情緒納入狀態轉折邏輯；本架構階段不固定策略門檻數值。
- **所屬管線**：**Operational Pipeline**。

### 03 Entry Strategy Engine (進場策略引擎 — 正式進場決策模組)
- **職責**：評估客觀進場決策標準（如基於市場估值分位之位階係數、逆勢長線建倉門檻是否成立）。
- **輸入**：02 模組之市場階段、01 模組之歷史分位數與均線位置。
- **輸出**：進場策略成立訊號（布林值）、客觀位階權重係數、策略觸發門檻說明。
- **依賴**：01, 02 模組。
- **禁區 (最高優先紅線)**：**不設定固定投資週期、不設定每月扣款日、不管理個人金額或股數、不記錄個人交易，絕不建立個人定期定額管理功能**。
- **所屬管線**：**Operational Pipeline**。

### 04 Opportunity Engine (機會引擎)
- **職責**：辨識非日常狀態下的非對稱風險報酬機會（極端恐慌超跌、流動性衝擊反彈等），提供歷史資料支持的機會訊號。
- **輸入**：01, 02 模組之極端指標。
- **輸出**：市場機會提示訊號、歷史類似情境統計脈絡。
- **依賴**：01, 02 模組。
- **禁區**：禁止使用「保證獲利」或「必勝」字眼；必須明確揭露歷史限制與統計不確定性。
- **所屬管線**：**Operational Pipeline**。

### 05 Profit-taking Strategy Engine (停利策略引擎)
- **職責**：依據市場位階過熱程度、估值極端偏離或反轉訊號，提供客觀停利與再平衡條件，協助使用者依據既定策略評估調節時機。
- **輸入**：02 模組之市場階段、歷史週期乖離率。
- **輸出**：客觀調節條件成立布林值、再平衡時機評估。
- **依賴**：01, 02 模組。
- **禁區**：嚴禁記錄使用者個人持有成本、庫存股數或損益；不得提出個人化賣出建議。
- **所屬管線**：**Operational Pipeline**。

### 06 Decision Intelligence (決策智慧與報告模組)
- **職責**：將 01~05 模組之數值事實組裝為結構化決策儀表板資料與盤前/盤後報告；調度 AI 生成輔助文字；執行交叉一致性檢查。
- **輸入**：01~05 模組之全部客觀數值與策略訊號。
- **輸出**：結構化報告 JSON、AI 可解釋性卡片、資料矛盾警示事件。
- **依賴**：01~05 模組、AI Explainer 介面。
- **禁區**：AI 僅扮演文字解釋與歸納角色，嚴禁修改、覆蓋或取代正式量化結果；AI 不得成為獨立決策權威。
- **所屬管線**：**Operational Pipeline**。

### 07 Investment Competitiveness Engine (通用投資競爭力評估 — 獨立研究子系統)
- **職責**：隸屬獨立 Research Pipeline，負責跨資產（ETF、股票指數、定存、國債等）通用投資競爭力之多維客觀評估，深入分析實質購買力、滾動期間回報與抗通膨韌性。
- **輸入**：獨立歷史研究資料底座／唯讀歷史快照、通膨物價指數 (CPI)、無風險利率曲線、匯率資料。
- **輸出**：滾動回報率分佈（概念示例：如 3Y、5Y、10Y、20Y 等可配置滾動視窗）、實質購買力維持率、最大回撤 (MDD)、壓力測試情境矩陣。
- **依賴**：獨立歷史研究資料底座；以獨立套件相依方式載入「跨管線版本化純函式量化套件（Versioned Pure-Function Package）」，與 Operational Pipeline **各自獨立執行，完全不共享執行期資源（行程、記憶體、排程、寫入路徑或故障狀態）**。
- **禁區**：**禁止預設任何標的或策略具備勝率優勢；結果必須容許「策略無顯著優勢」結論；不限於 0050 或台股**。
- **所屬管線**：**Research Pipeline (獨立非同步執行)**。

---

## 4. Dual Pipeline Decoupling: Operational vs. Research (雙管線實質隔離架構)

```mermaid
flowchart TD
    subgraph Operational_Domain ["Operational Pipeline (日常營運管線 - 時效優先)"]
        direction TB
        OP_Trigger["日常排程觸發 (概念示例：盤前／盤後排程，時間待定)"] --> OP_Ingest["當日資料採集與正規化"]
        OP_Ingest --> OP_Gate{"資料品質閘門<br>(Quality Gate - 唯一寫入入口)"}
        OP_Gate -- 異常 --> OP_Quarantine[("隔離區 / 拒收紀錄<br>(Quarantine / Rejected Log)")]
        OP_Gate -- 異常 --> OP_Degrade["自動降級與過期標記 (Degradation)"]
        OP_Compute["01~05 量化指標與策略訊號計算"] --> OP_Report["06 決策報告與 AI 解釋組裝"]
        OP_Report --> OP_Cache[("即時快取 / SWR 快照")]
        OP_Cache --> OP_UI["使用者儀表板 / PWA 界面"]
    end

    subgraph Data_Sharing_Boundary ["資料共享與存取隔離邊界 (候選方案待 ADR 決策)"]
        direction LR
        Shared_Fact_Base[("正式時序事實資料庫<br>(Production Fact Base)")]
        Research_Replica[("唯讀副本 / 歷史資料倉儲<br>(Read-Only Replica / Data Lake)")]
        Shared_Fact_Base -.->|單向非同步複製 / 唯讀映射| Research_Replica
    end

    subgraph Research_Domain ["Research Pipeline (通用研究管線 - 運算密集 / 探索導向)"]
        direction TB
        RP_Trigger["研究員按需觸發 / 週月度批次排程"] --> RP_Load["跨資產歷史資料加載 (07)"]
        RP_Load --> RP_Harmonize["時間頻率校準與實質通膨調整"]
        RP_Harmonize --> RP_Simulate["多天期滾動回測與蒙地卡羅模擬"]
        RP_Simulate --> RP_Evaluate["四態研究結果評估 (容許無優勢結論)"]
        RP_Evaluate --> RP_Storage[("研究結果專屬儲存區<br><i>*嚴禁回寫生產資料庫*</i>")]
        RP_Storage --> RP_Workspace["研究工作台視圖 / 研報匯出"]
    end

    OP_Gate -- 通過 --> Shared_Fact_Base
    Shared_Fact_Base --> OP_Compute
    Research_Replica --> RP_Load

    classDef op fill:#e1f5fe,stroke:#0288d1,stroke-width:2px;
    classDef rp fill:#fff3e0,stroke:#f57c00,stroke-width:2px;
    classDef boundary fill:#f3e5f5,stroke:#7b1fa2,stroke-width:2px;
    class Operational_Domain op;
    class Research_Domain rp;
    class Data_Sharing_Boundary boundary;
```

### 4.1 四重隔離框架 (Quadruple Isolation Framework)

1. **執行環境隔離 (Execution Environment Isolation)**：
   - Operational Pipeline 專注於滿足每日市場更新及報告交付之時效需求；具體執行延遲與性能目標留待實作與基準測試後訂定，本架構不預設正式 SLA。
   - Research Pipeline 涉及長天期跨資產大量矩陣模擬，屬於高記憶體、高 CPU 消耗運算，必須在執行環境上與營運管線隔離（如獨立背景 Worker 或獨立批次執行環境，實際部署型態待 ADR 確認），絕不阻塞日常營運程序。
2. **資料存取權限隔離 (Data Access Permission Isolation)**：
   - Operational Pipeline 具備生產資料庫的寫入與讀取權限。
   - Research Pipeline 對生產資料庫僅能透過**唯讀副本 (Read-Only Replica)**、**唯讀帳號**或**資料湖快照 (Data Lake Snapshot)** 進行讀取，架構上杜絕研究程序對營運資料庫發出長鎖（Table Lock）或阻塞寫入。
3. **資料寫入隔離 (Data Write Isolation)**：
   - Research Pipeline 的運算中間態、歷史回測路徑與模擬成果，**僅能寫入獨立的研究專屬儲存區（Research Data Store）**。
   - 嚴禁 Research Pipeline 回寫或覆蓋 Operational Pipeline 的正式生產資料表，落實單向資料防禦。
4. **故障範圍隔離 (Failure Containment)**：
   - 若 Research Pipeline 發生記憶體溢出 (OOM)、演算法崩潰或外部宏觀數據不一致中斷，其爆炸半徑（Blast Radius）嚴格限制在研究模組內，Operational Pipeline 的盤前/盤後報告交付不受任何干擾。

### 4.2 資料共享候選架構 (Data Sharing Candidates — Pending ADR)
在正式技術選型前，兩管線間的資料共享保留以下候選方案：
- **方案 A (資料庫唯讀複本)**：利用主從複製（Master-Replica），研究管線僅連接 Replica。
- **方案 B (獨立資料庫 + 批次匯出)**：生產庫定時匯出 Parquet 歷史快照至物件儲存，研究管線由物件儲存讀取。
- **方案 C (邏輯分離 Schema)**：同資料庫內以嚴格角色權限（Role-based Permissions）區隔 `operational` 與 `research` Schema。

---

## 5. Module 07 Generic Cross-Asset Research Engine (模組 07 跨資產研究模型)

07 模組為通用型、獨立運作之研究子系統，架構上具備處理異質資產特性與客觀統計推論之能力。

### 5.1 跨資產類別建模支援

| 資產類別 | 關鍵研究維度與模型參數 | 時間頻率特性 |
| :--- | :--- | :--- |
| **ETF / 股票指數** | 價格報酬 (Price Return)、含息總報酬 (Total Return)、管理費用率 (TER)、股息稅負與再投資摩擦成本。 | 交易日每日收盤價 (Daily)。 |
| **銀行定存 (Fixed Deposit)** | 牌告利率生效期、單利/複利週期、提前解約利息打折罰則 (Penalty)、到期續存與再投資假設。 | 月/年牌告變動 (Non-daily)。 |
| **政府債券 (Gov Bonds)** | 票面利率 (Coupon)、到期殖利率 (YTM)、市價波動與存續期間 (Duration)、到期還本與利息再投資。 | 每日價格或週期殖利率。 |
| **通貨膨脹 (Inflation)** | 消費者物價指數 (CPI)、公布時差、基期修訂、實質購買力平減計算 (Deflator)。 | 月度公布 (Monthly)。 |
| **跨國資產 (Global Assets)** | 名目匯率波動、換匯摩擦成本、計價幣別轉換、匯率避險假設。 | 每日匯率或月度結算。 |

> [!IMPORTANT]
> **拒絕虛假高頻精確度 (No False Precision)**：
> 嚴禁將月度公布的 CPI 或定期公布的利率強行透過線性插值偽造成「每日數據」進行日頻對齊。所有跨資產比較必須在**自然對齊的分析窗格邊界（如月度、季度、滾動年度）**進行統計對齊。

### 5.2 四態研究結論架構 (Four-State Research Outcome)
研究引擎輸出之報告與結論，必須嚴格區分以下四種統計狀態，禁止將歷史勝率過度簡化為未來獲利保證：

```text
[Research Output]
  ├── 1. 歷史觀察結果 (Historical Observations) ── (明確記錄過去 N 年實際表現、最大回撤、實質回報)
  ├── 2. 模型假設條件 (Model Assumptions) ────── (揭露費用率、稅率、再投資假設、通膨基期)
  ├── 3. 統計推論與限制 (Statistical Inferences) ── (揭露樣本數 N、滾動期數、信賴區間 CI、假設檢定)
  └── 4. 資料不足無法判定 (Insufficient Data) ──── (樣本數過少或歷史覆蓋長度不足時，明確標記無法判定)
```

- **客觀虛無假設 (Null Advantage)**：若策略扣除通膨與摩擦成本後未顯著優於無風險利率或被動基準，系統必須直接輸出「無顯著統計優勢」之客觀結論。

---

## 6. Quantitative Authority & AI Boundaries (量化權威與 AI 邊界架構)

為杜絕大型語言模型產生之幻覺或越權竄改數值，系統建立多層縱深防衛閘門：

```mermaid
sequenceDiagram
    autonumber
    participant Quant as Quantitative Engine (數值權威核心)
    participant Strategy as Strategy Engine (客觀規則引擎)
    participant Aggregator as Decision Aggregator (事實組裝器)
    participant AI as AI Explainer (自然語言解釋器)
    participant Validator as Multi-Layer Guardrail (雙向防衛閘門)
    participant Output as Final Decision Output (正式交付端)

    Quant->>Aggregator: 輸出唯一正式指標 (MA, Dist, Phase)
    Strategy->>Aggregator: 輸出客觀策略訊號 (布林值 / 權重係數)
    
    Aggregator->>Validator: 傳遞結構化事實快照 (附帶 Fact_Citation_ID)
    Validator->>Output: 直接掛載「正式量化與策略數值」（完全繞過 AI）
    
    Aggregator->>AI: 傳遞嚴格限定之 Prompt 快照 (唯讀事實)
    AI-->>Validator: 回傳結構化 JSON (包含解釋文字與引用 ID)
    
    rect rgb(240, 248, 255)
    Note over Validator: 多層雙向校驗程序：<br>1. JSON Schema 合規校驗<br>2. 引用 Fact_Citation_ID 存在性比對<br>3. 獨立規則引擎數值矛盾交叉檢查<br>4. 敏感預測詞彙與越權詞彙過濾
    end

    alt 校驗全數通過
        Validator->>Output: 掛載 AI 解釋卡片 (明確標示「僅供輔助理解」)
    else 檢測到數值矛盾或違規覆蓋
        Validator->>Validator: 阻斷違規內容！觸發 ANOMALY_WARNING 事件
        Validator->>Output: 輸出「[系統警示] AI 分析與量化數值存在矛盾，強制以正式量化為準」
    end
```

### 6.1 多層防衛機制 (Multi-Layer Guardrail Design)
1. **結構化輸入與輸出 Schema 驗證**：AI 僅接收結構化上下文，並強制要求輸出符合預定義的 JSON Schema。
2. **事實引用 ID 追蹤 (Fact Citation IDs)**：AI 在解釋某項數值時必須引用具體的量化事實 ID，便於驗證器直接比對。
3. **獨立交叉檢驗器 (Independent Cross-Checker)**：系統於決策層部署獨立邏輯，對 AI 回傳的解讀結論與原始量化數值進行一致性比對。
4. **警示而非覆蓋 (Flagging, Never Overwriting)**：若 AI 指出數據矛盾，系統強制記錄為警示紀錄（Warning Event），絕對禁止 AI 自動修正或重新計算底層數值。

---

## 7. Data Lifecycle, Time Semantics & Traceability (資料生命週期與時間語意)

### 7.1 四態時間戳語意 (Four Timestamp Semantics)
為徹底防範時間穿越偏差 (Lookahead Bias)，資料模型必須嚴格區分以下四種時間標籤：

1. **Market Observation Time (市場觀測時間)**：指市場交易實際發生的業務時間（例如台股收盤時間 2026-11-27 13:30:00）。
2. **Data Publication Time (資料公布時間)**：外部官方機構或交易所將該資料對外發布的時間（例如 CPI 於次月 5 號公布）。
3. **Data Acquisition Time (資料採集時間)**：本系統資料採集層成功擷取並收錄該筆資料的系統時間。
4. **System Processing Time (系統處理時間)**：量化運算核心開始對該筆資料進行計算與派生的時間。

> [!CAUTION]
> **As-of Time 防穿越規則（嚴格時間戳語意）**：
> `as_of_time` 必須為明確含時區資訊之 ISO 8601 時間戳記（例如 UTC `Z` 或明確時區偏移 `+08:00`），避免僅用日期（As-of Date）造成盤中／盤後時序歧義。任何歷史回測與校準運算，必須嚴格篩選同時滿足以下條件之資料切片：
> 1. `market_observation_time <= as_of_time`（觀測事件已發生）
> 2. `data_publication_time <= as_of_time`（官方／交易所已對外公開發布）
> 3. 若具資料修訂版本（如 CPI、GDP 修訂值），僅能採用 `revision_publication_time <= as_of_time` 之當時最新已公開版本，嚴禁將未來修訂值回填至過去時間點。

### 7.2 可重現性標準 (Reproducibility Standard)
- 在相同資料快照、策略版本、計算版本、參數及受控執行環境下，應能重現可驗證的計算結果。
- 浮點精度、四捨五入規則、容許誤差（ε）與跨環境一致性標準，留待實作與測試階段定義，本架構階段不預設固定誤差數值。

---

## 8. Disaster Recovery & Data Degradation (災難復原與降級架構)

系統在架構設計上具備主動防禦與自動降級能力：

1. **外部資料源中斷 (Source Outage)**：
   - 採集層啟用斷路器機制。若主資料源中斷，觸發告警並自動嘗試備援資料源（若有設定），不產生連鎖崩潰。
2. **資料更新失敗與過期降級 (Stale Data Degradation)**：
   - 若當日盤後收盤資料未能如期更新，系統自動標記行情資料為 `STALE_DATA`，儀表板與報告介面以視覺高亮顯示「資料未更新於最新交易日」，明確標示過期狀態。
3. **過期報告保護 (Expired Report Tagging)**：
   - 決策層報告帶有明確有效期限與產生時間。過期報告在介面上顯示防呆浮水印，防止使用者誤將昨日報告視為今日盤前依據。
4. **研究管線爆炸半徑遏制 (Research Containment)**：
   - 研究任務失敗或 OOM 僅寫入研究日誌，不影響 Operational Pipeline 的定時排程。

---

## 9. Technical Log & Infrastructure Governance (技術日誌治理架構)

### 9.1 日誌分流與隔離架構
系統維運日誌（Technical Telemetry）與市場業務資料（Business Data）在邏輯結構、存取權限與寫入權限上實施嚴格隔離（未來是否進一步採用獨立實體資料庫或獨立實體儲存資源，留待技術決策文件 ADR 確認）：

```text
[External Request] ──► [API Gateway / Ingress]
                            │
            ┌───────────────┴───────────────┐
            ▼ (脫敏過濾)                     ▼ (業務請求)
[Technical Log Store]               [Data Layer]
  - Category: HTTP Access Log         - Normalized Market Facts
  - Category: System Error Trace      - Strategy Signals
  - Category: Job Telemetry           - Decision Reports
  *(嚴禁包含業務與個人機敏)*             *(嚴禁包含客戶端 IP 等維運日誌)*
```

### 9.2 日誌類別、基礎設施中繼資料與欄位白名單
1. **HTTP Access Logs（應用層）**：僅記錄 Timestamp, HTTP Method, Path, Status Code, Latency, User-Agent。
2. **Hosting / CDN / Reverse Proxy 基礎設施技術日誌揭露**：
   - 上游託管平台（Hosting）、CDN 邊緣節點與反向代理伺服器於網路傳輸層可能自動保留技術中繼資料（包含客戶端 IP 位址、TLS 握手資訊、邊緣節點位置、請求時間戳與連線狀態碼）。
   - 該類基礎設施日誌獨立於應用程式業務資料管線之外，必須透過供應商層級的最小化設定、存取權限控管與保存政策（納入 **ADR-007**）管理，**嚴禁導入或交叉關聯至 Market Engine 業務資料庫與市場分析模型**。
3. **外部 API Response Headers 保存白名單**：
   - **允許保存**：`date`, `content-type`, `etag`, `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-request-id`。
   - **強制過濾拋棄 (Blacklist)**：`set-cookie`, `authorization`, `cookie`, `proxy-authorization` 等任何包含認證權杖與機敏身分之標頭。
4. **保留政策待決 (Retention Open Decision)**：應用層與 Hosting/CDN 層日誌實際保存天數由後續安全、法規及營運需求評估決定，列為 **ADR-007** 待決事項。

---

## 10. Application & Infrastructure Architecture Candidates (候選架構與 ADR 路線圖)

為恪守「避免過度設計」原則，目前各層技術選型維持**候選評估狀態**，待後續透過架構決策紀錄 (ADR) 逐一敲定：

| 架構構件 | 候選方案 A | 候選方案 B | 權衡分析 (Trade-offs) | 待決 ADR 編號 |
| :--- | :--- | :--- | :--- | :--- |
| **前端 / 儀表板** | 靜態 SPA/PWA (Vite + Vue/React) | 伺服器渲染 SSR (Nuxt / Next.js) | SPA/PWA 具備零冷啟動、低成本與 SWR 離線安裝優勢；SSR 伺服器開銷較大。 | **ADR-001** |
| **後端 / API 服務** | 輕量 Python API (FastAPI Serverless) | 獨立容器化服務 (Container / Cloud Run) | Serverless 運維成本低；容器化對量化科學計算套件相依性相容度更佳。 | **ADR-002** |
| **資料儲存庫** | 關聯式時序資料庫 (PostgreSQL + TimescaleDB) | 嵌入式時序/分析資料庫 (DuckDB + Parquet) | PostgreSQL 適合高並發與結構化事實；DuckDB + Parquet 極度輕量且適合歷史回測研究。 | **ADR-003** |
| **快取機制** | 客戶端 LocalStorage/SWR + CDN 快取 | 集中式記憶體快取 (Redis) | 客戶端 + CDN 對單日固定報表極有效率；Redis 適合多節點動態狀態共享。 | **ADR-004** |
| **任務排程** | 輕量排程 (Cloud Scheduler / GitHub Actions) | 專用工作流編排器 (Airflow / Temporal) | 2.0 早期僅需每日定時觸發，Airflow 明顯過度設計；輕量排程最符合現階段需求。 | **ADR-005** |
| **Preview 環境** | 分支自動構建 + HTTP Basic Auth 密碼保護 | 專用獨立 Staging 虛擬機 | 分支即時預覽可快速落實驗收，零額外維運負擔；Staging VM 成本高。 | **ADR-006** |
| **日誌保存政策** | 滾動週期輪替拋棄 (具體期限待安全、法規及營運需求評估) | 封存至低成本冷儲存 (Cold Storage) | 視安全合規、維運除錯需求與儲存成本權衡。 | **ADR-007** |

---

## 11. Security, Anti-Scope & System Isolation (安全與隔離硬性保障)

### 11.1 11 項業務禁區之架構硬性保障
系統在 Schema 定義、依賴套件與網路層級徹底封閉個人金融功能：
1. **Schema 欄位白名單**：資料模型僅能包含公開標的行情、公開總經數值與系統產出之客觀訊號，拒絕接收未知之個人資訊欄位。
2. **無交易依賴庫**：專案套件依賴完全不引進券商 API SDK 或 FIX 交易協議。
3. **無交易執行介面**：API 與前端皆無委託下單、持倉輸入或資金配置功能。

### 11.2 與 1.0 正式系統的嚴格隔離
- 2.0 任何檔案嚴禁收錄、引用或硬編碼 1.0 正式 GAS 專案識別資訊（如 Script ID、Deployment ID）或 1.0 生產 Google Sheet 檔案識別資訊。
- 2.0 與 1.0 在邏輯、存取權限、寫入權限及執行與故障範圍上完全隔離；未來是否配置獨立雲端實體資源，留待 ADR 決策確認。
- 專案根目錄 `.clasp.json` 維持凍結，2.0 開發與構建流程嚴禁調用 `clasp`。
- 根目錄 `scratch/` 維持未追蹤，2.0 提交一律指定 `git add v2/...`。

---

## 12. 總結與後續推進流程

本架構草案（`Draft 1.1`）已依 Architecture Reviewer 與 Product Owner 之審查意見完成修訂：
1. 建立嚴格的雙管線隔離框架（執行、存取、寫入與故障範圍隔離）。
2. 釐清 01 模組職責（市場情報與資料產品組裝，非數值計算權威）與 07 模組獨立研究管線定位。
3. 建立 07 模組通用跨資產模型與四態結果架構。
4. 劃分平台存取控制與個人金融禁區。
5. 健全日誌邏輯與權限隔離及 Header 白名單治理。
6. 將技術選型納入 ADR 路線圖，移除未核准的性能承諾與固定門檻，避免過度設計。
7. 建立四態時間戳語意、可驗證重現性原則與災難降級架構。
8. 完善多層 AI 輸出驗證機制，並移除所有 1.0 實際專案識別資訊。

本文件目前處於 **`In Review`** 狀態，下一步依作業規範交由 **Architecture Reviewer 最終審查** 與 **Product Owner 審查確認**，未獲授權前不得啟動 Phase 2B (`DATA_CONTRACT.md`)。
