# Life Dashboard & Guest Experience 3.0（首頁與訪客體驗）

> 本文件是首頁、訪客首頁與訪客轉會員的現行規格。repo 內沒有 `LIFE_DASHBOARD_V2.md`；
> `docs/today/README.md`（今日首頁）中「首頁」的資訊架構由本文件取代，其 API、待辦、心情、小語的規則仍有效。

產品定位：**Earn money. Live life. Keep memories.**（賺錢、生活、留下回憶）。品牌名稱維持 `Expense Tracker`，
「My Australian Life」只當首頁主題文字，不更換正式產品名稱。

## 本次範圍（Phase 1）

| 已做 | 不做（之後的 Phase） |
| --- | --- |
| 首頁四種狀態（A 首次訪客、B 已個人化訪客、C 新會員、D 既有會員） | Cloudflare R2 照片／收據上傳（Phase 2） |
| 訪客首頁：Hero、薪資與生活試算（含稅後估算）、存款目標試算、旅程設定、Life Timeline Demo | 完整 Life Timeline、每日生活詳情頁、Gallery（Phase 2） |
| 會員首頁：My Australian Journey 卡（在澳天數、生活紀錄天數、存款目標）、最近生活時間軸（3 天）、新會員起步清單 | 推播通知（Phase 3） |
| 訪客本機草稿（LocalStorage，schemaVersion、錯誤容忍、清除入口） | AI 日記（Phase 4） |
| GuestConversionService：柔性註冊提示一次、24 小時冷卻（可設定）、Inline CTA、回訪提示 | 原生 App 上架（Phase 5） |
| Pending Action／返回原畫面（沿用 `useSignupHandoff`），返回目標白名單驗證 | 轉換事件的後端收集與管理後台 |
| 基本轉換事件追蹤（前端白名單與去識別化） | |

## 設計原則與色彩

- 品牌主色維持藍色 `#1268da`（使用者先前的決定）。規格建議的暖白與米金色只用在「生活」相關區塊
  （Hero、Journey 卡、Timeline）作為輔助色，新增 token：`--color-life-bg`、`--color-accent`、`--color-accent-soft`。
  綠色（`--color-income`）沿用為正向財務結果、紅色沿用為超支與錯誤。
- 專案目前沒有 Dark Mode，新元件只用 token，之後加 Dark Mode 時一併覆寫 token 即可。
- 每個畫面只有一個主要重點；Hero 只占首屏上半，首屏仍看得到試算結果。
- Hero 目前用純 CSS 背景，**尚未放照片**：需要具授權的澳洲生活照片（建議 WebP、寬 1200px 以下、< 120 KB）後再替換。

## 首頁狀態判斷（`src/domain/lifeJourney.js` → `getHomeState`）

| 狀態 | 條件 | 主要內容 |
| --- | --- | --- |
| A 首次訪客 | 未登入、本機沒有個人化設定、沒有班表 | Hero → 薪資與生活試算 → 存款目標試算 → 旅程設定（選填）→ Timeline Demo → 登入／註冊 |
| B 已個人化訪客 | 未登入，且改過試算、設定過存款目標／預算／旅程，或已完成費率 | 我的薪資計畫摘要、存款目標、在澳天數、「已保存在這台裝置」＋同步 CTA；不再顯示首次 Hero |
| C 新會員 | 已登入，尚無任何班表、支出、收入、日記 | Journey 卡（未設定時為選填入口）＋起步清單（第一個班次、第一筆支出、第一篇日記）；不顯示虛構數字 |
| D 既有會員 | 其他已登入情況 | 既有 Life Dashboard（今日班表、週預算、週薪資、存款目標…，可自訂）＋ Journey 卡＋最近生活時間軸 |

既有訪客在已有班表時（舊行為）仍走一般首頁並顯示訪客橫幅，不變。

## 訪客試算（`src/domain/guestPlanner.js`）

- 稅前：沿用 `quickGrossCents`（時薪 × 每週工時）。
- 稅後：依所得年度（7/1–6/30）讀取 `src/domain/taxSettings.js` 的 `WHM_TAX_BRACKETS`，以「週薪 × 52」年化後套級距再除回每週。
  **只是示意，需以 ATO 公告確認**；正式薪資仍由 `useShiftCalculator` 與使用者自己的扣稅比率計算。畫面標示「示意」。
- 每週結餘＝稅後 − 房租 − 生活費；每月＝每週 × 52 ÷ 12；六個月＝每週 × 26。可為負數，正常顯示。
- 存款目標試算：`projectSavingGoal` 回傳 `reached`／`no-surplus`／`on-track`（週數與預估日期），絕不回傳無限值、NaN 或負週數。

## 訪客本機草稿（`src/services/guestDraftStore.js`）

LocalStorage key `et.guestDraft`，內容：

```json
{ "schemaVersion": 1, "guestSessionId": "uuid", "planner": {}, "plannerTouched": false,
  "savingGoal": null, "weeklyBudgetCents": null, "journey": null,
  "paySetup": { "rates": {}, "profile": {} }, "updatedAt": "ISO" }
```

- 不存密碼、Token、銀行或卡號、照片；不含任何會員資料。
- Storage 不可用（無痕、被封鎖）、容量不足、JSON 解析失敗都只退回記憶體，不讓畫面壞掉。
- `schemaVersion` 不同時走 `migrateDraft`；無法辨識的版本直接丟棄（只是草稿）。
- 「清除這台裝置的訪客資料」在已個人化訪客首頁提供入口（需確認）。
- 匯入會員完成（全部成功）後才清除草稿；部分失敗保留，重試沿用既有 `guestImportJob`。

## 註冊轉換（`src/domain/guestConversion.js`＋`src/services/guestConversion.js`）

- 第一次完成薪資費率（`setup.payReady` 由 false 變 true）時顯示一次柔性提示（單層 Bottom Sheet）：
  主要「免費建立我的帳號」、次要「已有帳號？登入」、略過「稍後再說，繼續試算」。照片功能未上線，不列為利益。
- 略過後同一 Session 不再主動彈出；同類提示至少間隔 `CONVERSION_CONFIG.cooldownHours`（預設 24）小時；完成費率提示只出現一次。
- 存款目標、預算、旅程設定完成後只顯示 Inline CTA「保存我的生活計畫」，不跳 Popup。
- 回訪且本機有草稿：「你的生活計畫已保存在這台裝置。」＋「同步至我的帳號」，並說明清除瀏覽器資料或換裝置可能遺失草稿。
- 明確需要帳號的正式操作（Apple Pay 自動記帳等）不受冷卻限制，沿用 `useSignupHandoff` 的 handoff。
- 返回目標只接受站內分頁白名單（`isSafeReturnTab`），App 沒有 URL 路由，不會有 Open Redirect。

### 「正式保存需登入」的解讀

訪客在本機建立的班表、支出、心情備註原本就是只在記憶體的**體驗草稿**（重新整理消失、不會寫入資料庫），
登入或註冊後才經使用者同意匯入成為正式紀錄。Phase 1 保留這個行為（不改壞既有訪客體驗與 E2E），
並在畫面上清楚標示「尚未保存到帳號」。正式資料只能透過登入後的會員 API 建立，訪客無法呼叫會員 API。

## Guest-to-Member 匯入

沿用 `src/domain/guestImport.js`（Idempotent key、失敗重試、部分成功、換帳號中止、會員已有設定不覆蓋）。新增：
- 本機持久化的費率、工作設定、存款目標、每週預算重新整理後仍在，登入時照舊進入匯入計畫。
- 旅程設定（抵澳日期、城市、離澳日期、目標）在登入後複製到該會員在這台裝置的旅程設定（見下）。

## 旅程設定與 Life Timeline

- 旅程設定目前存在**裝置本機**（會員以帳號區分 key），不跨裝置同步：避免 Phase 1 新增 migration。
  建議下一階段新增 `life_journey` 資料表（需另開 issue 取得同意，並加入 `AuthService.ACCOUNT_DELETE_STATEMENTS`）。
- 在澳天數：抵澳日為 Day 1；未抵澳顯示倒數；未設定顯示選填入口。日期一律本地 `YYYY-MM-DD`。
- 生活紀錄天數：有日記內容或心情的不同日期數（照片 Phase 2 才加入）。
- 最近生活時間軸：最近 3 個有日記／心情、支出、收入或班表的日期，從既有資料即時組合，不複製收支；
  無照片有日記→文字卡；無日記有財務→財務摘要；都沒有→第一篇生活紀錄入口。
- 新增唯讀 API `GET /api/daily-journal/recent?limit=3`：回傳 `recordDays` 與最近幾天的 `date`、`mood`、`excerpt`（最多 120 字），
  只讀本人資料，沒有 migration。

## 轉換事件（`src/services/analytics.js`）

- 只接受規格第 18 節列出的事件與註冊來源，屬性只保留白名單欄位（`source`、`step`、`state`、`result`），
  其他（金額、日記、Email、Token…）一律丟棄。
- Phase 1 沒有後端收集：事件只進記憶體環形緩衝（開發模式輸出到 console），不增加任何服務費用。
  之後接收集端時只要實作 `setAnalyticsSink`。

## Feature Flags（`src/config/features.js`）

`LIFE_DASHBOARD_ENABLED`、`GUEST_CONVERSION_ENABLED`、`TIMELINE_ENABLED` 為 true；
`MEDIA_UPLOAD_ENABLED`、`AI_DIARY_ENABLED`、`PUSH_NOTIFICATION_ENABLED` 為 false，對應入口一律隱藏。

## 驗證

- Vitest：`guestPlanner`、`lifeJourney`、`guestConversion`、`analyticsEvents`、`guestDraftStore`。
- 後端：`LifeTimelineRecentTest`（本人資料、他人不可見、未登入 401）。
- 375px 瀏覽器實測：首次訪客、已個人化訪客、新會員、既有會員。
