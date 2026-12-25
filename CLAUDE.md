# Expense Tracker：給 Claude 的專案規則

澳洲打工度假（WHM）個人記帳 App：班表與薪資試算、車資、支出、存款、採買清單。
使用者是專案擁有者本人，請一律用**繁體中文**回覆、寫 PR 說明與 issue 留言。程式碼註解中英文皆可，跟隨該檔案現有風格。

## 架構

- 前端：根目錄就是 React 專案（React 19、Vite、MobX、Chart.js，純 JSX），沒有 Router，頁面切換在 `src/App.jsx`；入口是 `src/main.jsx`（App）與 `src/product.jsx`（介紹頁）。
  - 計算邏輯放 `src/domain/`（純函式、可測試），資料存取放 `src/repositories/`（訪客＝記憶體，會員＝API）。
  - 薪資核心：`src/composables/useShiftCalculator.js`、NSW 國定假日：`src/utils/holidays.js`。
  - 狀態：`src/lib/state.js` 的 `ref`／`computed`／`watch`（底層是 MobX，讀寫都用 `.value`）。元件用 `src/lib/component.js` 的 `component(setup, { name, props })`：`setup` 只跑一次，回傳畫圖函式。
  - 基礎元件：`src/ui/`（按鈕、欄位、彈窗、月曆…），樣式 `src/ui/vant.css` 取自 Vant 4（MIT）。會呼叫 slots 或 children 函式的元件要用 `tracked()` 包起來，否則狀態改變時不會重畫。
  - 樣式：`X.scoped.css` 只作用在 `X.jsx`（`scripts/scopedCss.mjs`）；共用樣式在 `src/assets/themes.css` 的 `.et-*`。
  - 顯示金額一律經過 `src/services/amountPrivacy.js`（`displayAud`、`privateText`），開啟「隱藏金額」時才不會外洩。
  - 畫面金額對照：`scripts/qa/react-parity/`；登入與今日頁流程：`scripts/qa/today-google/`。
- 後端：`backend/`，Spring Boot 4 + Java 21 + JdbcTemplate + Flyway。`backend/gradlew` 會轉呼叫 `android/gradlew`。
- 資料庫：正式環境是 Neon PostgreSQL；migration 在 `backend/src/main/resources/db/migration/`。
- Android：Capacitor（`android/`）。
- 會員資料頁：`src/components/AccountPage.jsx`（顯示名稱、修改密碼、登出、刪除帳號），後端 `AccountController.java`，邏輯在 `AuthService`。**新增任何會員私人資料表（含 `user_seq` 或以 Email 為鍵）時，必須加進 `AuthService.ACCOUNT_DELETE_STATEMENTS`**，`AccountDeletionTest` 會掃描 migration 檢查。
- 部署：`render.yaml`。**merge 到 `main` 會自動部署到 Render 正式環境**，後端啟動時 Flyway 會自動對正式資料庫套用新的 migration。

## 必須遵守

1. **不要直接 push 到 `main`。** 一律開新分支、開 PR，由使用者審核後 merge。
2. **新增或修改 Flyway migration、刪除欄位或資料表，必須先在 issue／PR 說明影響並取得使用者同意。** 已套用的 migration（V1–V6）絕對不可修改，只能新增下一個版本。
3. **不要修改 `render.yaml`、`backend/Dockerfile`、`.dockerignore`、部署相關環境變數**，除非使用者明確要求。
4. 不要讀取、輸出或 commit `.env`、`.env.local`、token、密碼、資料庫連線字串。
5. 金額在 domain 與資料庫一律用**整數 cents**（AUD）；日期用本地 `YYYY-MM-DD`，避免 UTC 轉換造成日期偏移（用 `src/domain/date.js`）。
6. 薪資、稅務等計算放在 `src/domain/`，並附 Vitest 測試；不要把計算寫進畫面元件。
7. 稅率、級距等會隨年度變動的數字不可寫死在程式裡，要能依所得年度（7/1–6/30）設定；不確定的稅務規則要在 PR 中標明「需以 ATO 公告確認」，不要自行猜測。
8. 「指定工作日」功能只是個人紀錄，不可描述成官方簽證資格判定。
9. 保留既有薪資計算行為；要改變計算結果時，先用測試固定現有行為，並在 PR 中說明差異。
10. 只做 issue 要求的範圍，不順手重構無關程式。

## 提交 PR 前

在本機或 CI 確認以下檢查通過（CI：`.github/workflows/ci.yml`）：

```sh
npm ci
npm test
npm run lint
npm run typecheck
npm run format:check
npm run build
bash backend/gradlew test
```

PR 說明需包含：做了什麼、為什麼、如何驗證、是否影響資料庫或部署、尚未完成的部分。
