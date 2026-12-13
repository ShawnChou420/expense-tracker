# 訪客體驗與會員轉換 v4

> 依據：`docs/HOME_AND_GUEST_EXPERIENCE_V3.md`（使用者指定以此取代未附上的 `guest-home-spec.md`），
> 加上 2026-12-10 Muse 訪客測試的中期報告。會員流程的 Muse 測試尚未完成。

## 與需求描述的架構差異

| 需求描述 | 實際專案 | 本次做法 |
| --- | --- | --- |
| Router | 沒有 Vue Router，頁面切換在 `App.vue` 的 `activeTab` | 不引入 Router；深層連結只處理 `/login`、`/signup`、`/register`（見下） |
| Guest Store／Auth Store | 沒有 Pinia；訪客設定在 `services/guestDraftStore.js`，登入在 `services/authSession.js` | 新增 `services/guestLedgerStore.js`，與草稿同樣用 `safeStorage` |
| PWA | 原本沒有 manifest、圖示與 Service Worker | 新增 manifest 與圖示；**沒有** Service Worker（避免部署後使用者卡在舊版） |
| ET AutoPay | Apple Pay 自動記帳精靈 `QuickEntrySetupWizard`，只開放會員 | 訪客首頁加入口，按下後先註冊並回到精靈（沿用 `openApplePaySetup`） |

## Muse P0 對應

1. **沒有首頁說明**：首次訪客（A 狀態）改為 Landing：品牌、一句話用途、主要按鈕「免費試算我的週薪」（捲到試算並聚焦時薪）、
   「班表 → 週薪 → 存款」路線、Apple Pay 自動記帳入口、資料保存說明。
2. **英文殘留中文**：隱私說明全部移到 `privacy.*`（四種語言）；預設班別名稱、班別記在哪天的說明、
   「未確認／未計入費率」清單依目前語言顯示。已保存的資料不改寫，只改顯示。
3. **薪資試算太深**：首頁試算加入選填的「加成時數＋比例」，並列出基本薪資、加成、稅額（示意）、稅後週薪、雇主另付 Super（示意）。
   Super 比例依所得年度設定在 `taxSettings.js`（`SUPER_GUARANTEE_RATES`），**需以 ATO 公告確認**。
4. **訪客資料保存不一致**：班表、支出、收支、車資、乘客改為保存在這台裝置（`et.guestLedger`），與費率、試算一致。
   設定完成但沒有班表時，完成畫面與首頁的主要行動改為「預覽並套用本週班表」（確認後才寫入）。
5. **其他**：
   - 訪客開啟不再等後端：沒有保存登入時立刻顯示畫面，後端在背景喚醒；有保存登入時載入畫面顯示品牌與「正在恢復你的登入」。
   - `/login`、`/signup` 不再 Not Found：建置時在 `dist/login/index.html` 等位置放一份首頁（不修改 `render.yaml`）。
   - 幣別：會員畫面出現 TWD 是該帳號的「顯示貨幣」設定，屬會員流程，等會員測試後再處理。

## 訪客資料保存規則

| 資料 | 保存位置 | 清除時機 |
| --- | --- | --- |
| 試算、存款目標、旅程、費率與工作設定 | `et.guestDraft`（既有） | 「清除這台裝置的訪客資料」、登入並完成匯入 |
| 班表、支出、收支、車資、乘客 | `et.guestLedger`（新增，schemaVersion 1） | 同上 |
| 採買清單、禁休日、禁休公告、集簽設定 | `et.guestExtras`（新增，schemaVersion 1） | 同上 |
| 今日待辦與心情備註 | 只在本次開啟（記憶體；不會匯入帳號） | 重新整理 |

- 只有訪客寫入路徑會寫進 LocalStorage；會員資料一律走 API，測試會檢查會員班表不會寫進訪客副本。
- 登入後若使用者拒絕匯入或匯入部分失敗，訪客資料保留，可重試。
- 首頁的生活時間軸範例是固定的示範資料，不寫入任何帳本。

## 品牌

`src/config/brand.js` 集中產品名稱、主色、PWA 名稱與深層連結；`vite.config.js` 建置時讀取它產生 `<title>`、`theme-color` 與 manifest。

## 尚未完成

- 會員流程的 Muse 測試、成熟度評分與 P1–P3。
- 今日待辦與心情備註仍只在本次開啟（不會匯入帳號，隱私說明已寫明）。
- 超市特價標題的英文：標題來自特價資料本身，需在資料來源提供英文名稱。
- PWA 離線（Service Worker）。
- AutoPay 沒有「送出測試交易」的按鈕：驗證仍以使用者的第一筆真實 Apple Pay 消費為準（見下）。

## ET AutoPay 首次交易

設定精靈第 4 步在「已連結、等待第一筆消費」時：

- 回到畫面（從 Wallet 付款回來）時立刻檢查，停留時每 6 秒檢查一次，最多 10 分鐘，之後改回手動「重新檢查」。
- 收到第一筆後，用使用者自己帳本裡最早的一筆 Apple Pay 支出取代範例，提供「到記帳頁確認分類」。
- 範例卡維持標示「示意，不會寫入帳本」；只讀取、不新增任何資料，也不更動自動記帳 Token。

## 回滾

前端只有程式與靜態檔，沒有資料庫 migration、沒有後端變更。回滾＝ revert 這個 PR 的 merge commit。
訪客裝置上新增的 `et.guestLedger` 在舊版不會被讀取，不影響舊版運作；需要時可在瀏覽器移除該 key。
