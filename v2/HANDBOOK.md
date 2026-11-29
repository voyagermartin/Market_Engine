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
| **1** | **System Architecture** | `docs/architecture/SYSTEM_ARCHITECTURE.md` | *Pending* | 七大核心模組劃分、資料流管線與狀態機架構。 |
| **2** | **Data Contract** | `docs/architecture/DATA_CONTRACT.md` | *Pending* | 跨模組資料結構、API Schema 與時間軸規格標準。 |
| **3** | **Architecture Decisions** | `docs/architecture/ARCHITECTURE_DECISIONS.md` | *Pending* | 重大技術選型與架構決策紀錄 (ADR)。 |

---

## 3. 產品邊界速查指引

本平台為「純粹客觀市場決策平台」，絕不涉及個人資產管理：
- 嚴禁個人識別資訊 (PII) 與金融機構帳號串接。
- 嚴禁個人持倉、損益計算、資金池管理與自動下單。
- DCA 僅作為歷史研究與比較模型，不提供個人化定期投入管理。
- 完整不可變更邊界清單請參閱 [PRODUCT_SCOPE.md](docs/product/PRODUCT_SCOPE.md)。

---

## 4. 版本里程碑與變更歷程記錄

| 日期 | 版本 / 里程碑 | 變更摘要 | 審查核准人 |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **v0.1.0 (Phase 1 Bootstrap)** | 建立 2.0 開發分支 `v2-development`，完成 GitHub Ruleset 保護、工程作業規範與產品範疇定義。 | Product Owner |
