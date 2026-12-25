# 今日首頁與 Google 帳號開發報告

以 ShawnChou420/expense-tracker 的 main `b4f755caf0ea62d86dd009589db66c3668b598c0` 開發。首頁見 710e792，認證見 baf506a，油價距離修正見 a7827a6。[功能對照表](FEATURES.md) · [重跑步驟](../../scripts/qa/today-google/README.md) · [部署手冊](../../backend/DEPLOY_RENDER.md)

今日時間軸優先列出下一班和待確認項目，最多三筆，可展開全部。油價、存款和待辦可隱藏及調序，編輯支援取消和重置。排列依訪客或會員編號存於本機，無法寫入時暫存記憶體，換裝置不會同步。油價共用既有查詢，手動授權定位，避免舊回應跨帳號顯示。未提供距離時隱藏單位。

登入與註冊共用 Google 身分驗證。後端驗簽並以 sub 識別，沿用既有帳本和 session。訪客資料需確認後才匯入。綁定採交易鎖、條件更新及唯一索引，遇衝突回滾後再查。刪帳依資料庫的登入方式重新驗證。

## 驗證結果

|範圍|結果|
|---|---|
|npm ci、npm test|78 檔 752 項通過|
|npm run lint、typecheck、format:check、build|通過，Vite 提醒部分分塊超過 500 kB|
|bash backend/gradlew test --no-daemon|40 套 266 項通過，無跳過|
|test-email.mjs、test-autopay-local.py|35 項郵件檢查、4 組自動記帳通過|
|auth-api.mjs|157 次 API 呼叫及另 36 項生活資料檢查通過。用隔離 PostgreSQL 驗證 V29 升級、舊帳本、原密碼、原 session、並行註冊、衝突、限流、重放、刪帳及日誌|
|auth-flow、auth-ux|訪客記帳及待辦、單次匯入、重整、換帳號、409、綁定、Google 重登、獨立刪帳憑證、取消、斷線、SDK 錯誤與停用通過。320px 登入頁 20 組通過|
|home-flow、matrix|11 個定位和 9 個直接入口，鍵盤、草稿、遮罩、預覽、郵遞區號及定位拒絕。五主題 × 繁中、澳洲英文、日文、韓文 × 320、390、430、1280px 及 320px 大字，共 100 組通過|

## 手機截圖

Chrome 手機視窗與合成資料。Google 按鈕及回呼為替身，驗章以臨時 RSA 金鑰執行。未使用真 Google 帳號、真會員或即時油價。

|主題|今日|收合|展開|工具|編輯|
|---|---|---|---|---|---|
|classic|[總覽](screenshots/classic-overview.png)|[收合](screenshots/classic-collapsed.png)|[油價](screenshots/classic-fuel.png)|[捷徑](screenshots/classic-tools.png)|[排列](screenshots/classic-editor.png)|
|passport|[總覽](screenshots/passport-overview.png)|[收合](screenshots/passport-collapsed.png)|[油價](screenshots/passport-fuel.png)|[捷徑](screenshots/passport-tools.png)|[排列](screenshots/passport-editor.png)|
|minimal|[總覽](screenshots/minimal-overview.png)|[收合](screenshots/minimal-collapsed.png)|[油價](screenshots/minimal-fuel.png)|[捷徑](screenshots/minimal-tools.png)|[排列](screenshots/minimal-editor.png)|
|adventure|[總覽](screenshots/adventure-overview.png)|[收合](screenshots/adventure-collapsed.png)|[油價](screenshots/adventure-fuel.png)|[捷徑](screenshots/adventure-tools.png)|[排列](screenshots/adventure-editor.png)|
|rpg|[總覽](screenshots/rpg-overview.png)|[收合](screenshots/rpg-collapsed.png)|[油價](screenshots/rpg-fuel.png)|[捷徑](screenshots/rpg-tools.png)|[排列](screenshots/rpg-editor.png)|

[登入](screenshots/auth-login.png) · [註冊](screenshots/auth-register.png) · [衝突](screenshots/auth-conflict.png) · [綁定](screenshots/auth-link.png) · [信箱不同](screenshots/auth-different-email.png) · [純 Google](screenshots/auth-google-only.png) · [刪帳](screenshots/auth-delete.png) · [訪客匯入](screenshots/auth-import-preview.png) · [日文](screenshots/auth-rpg-ja.png) · [載入失敗](screenshots/auth-sdk-error.png)

## 上線前的八項確認

1. GIS 腳本採 strict-origin-when-cross-origin，頁面仍是 no-referrer。真實來源、彈窗與 403 待驗。先核對 Client ID 和來源，再另行評估頁面 meta。[Google 設定指引](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
2. 防止預先搶註者用原密碼讀取他人帳本。只在站內已驗證、同信箱且 Google 具權威性時自動綁定。非 Gmail 且無 hd 的新帳號按規格記錄驗證時間，歷史驗證無法證明目前信箱控制權。遭搶註者須請管理員查核歸屬，停用仍占用信箱，勿直接移交或刪除資料。[Google 驗證說明](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
3. 正式站未啟用寄信時，多數原會員首次需先用密碼登入，再到帳號頁綁定。409 會引導操作。不同信箱需確認，保留原信箱與驗證狀態。
4. 純 Google 帳號不能設定密碼、改信箱或執行需密碼的管理操作。刪帳需同一身分、登入後新簽發且五分鐘內的憑證。同秒簽發可能需稍後再試。保有密碼者仍需密碼。
5. Capacitor 隱藏 Google 按鈕，純 Google 會員需使用網頁版。
6. Boot 4.1.3 的 BOM 解析 spring-security-oauth2-jose 7.1.3，已通過編譯與驗章測試。
7. 保留 AuthService 原建構方式，既有測試照跑。
8. 登入及重整後透過 /auth/me 還原 hasPassword 和 googleLinked，沿用原有 30 天滑動 session。

## V30 與部署影響

此變更只包含規格指定的 `V30__google_login.sql`。在 `user_info` 允許空密碼雜湊，新增可空的 `google_sub`、非空值的唯一索引及記錄初始來源的 `auth_provider`（預設 PASSWORD，限定 PASSWORD 或 GOOGLE）。檢查約束確保每列至少有密碼或 Google 識別。原密碼、原帳本與既有 session 保留，無新表、無資料清除或回填指令，V1–V29 不變。

**合併 main 會觸發 Render 自動部署，後端啟動時 Flyway 會在 Neon 套用 V30。** 變更會取得資料表鎖，建立唯一索引及驗證約束需掃描既有資料。請先確認備份與可復原性，避開繁忙時段。未設定 `GOOGLE_CLIENT_ID` 時 Google 功能關閉，先驗證舊登入與舊資料。若已有純 Google 會員，先通知並安排復原方式，關閉開關將阻斷其重新登入及刪帳確認。保留 V30 與支援空密碼的後端，不能直接退回不支援空密碼的版本。

依部署手冊在 Google Cloud 建立 Web client，加入正式網域與 localhost 來源。只在 Render API 服務設定 GOOGLE_CLIENT_ID，無需 Client secret。確認 /api/auth/config，再以專用測試帳號驗收真實彈窗、取消、原會員綁定和新註冊。另確認後端 NSW_FUEL_API_KEY 與 NSW_FUEL_API_SECRET，實測當地郵遞區號及定位。郵遞區號區間只作初篩，實際覆蓋依供應商。
