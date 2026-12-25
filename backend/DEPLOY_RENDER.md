# 部署後端到 Render（資料庫使用 Neon）

> 對應設定檔：專案根目錄的 `render.yaml`、`backend/Dockerfile`、`.dockerignore`。
> 本文件不含、也不要加入任何密碼、token 或資料庫連線字串。

## 架構

```
網頁版（Render Static Site「expense-tracker-web」，免費）  Android App（Capacitor，origin = https://localhost）
   └──────────────────────────────┬──────────────────────────┘
   │ HTTPS + Bearer token
   ▼
Render Web Service「expense-tracker-api」（新加坡，Docker，Java 21，付費 0.5c-512mb）
   │ 公開網路 + SSL（DATABASE_URL，由你在 Render 後台貼上）
   ▼
Neon Postgres（AWS ap-southeast-1 新加坡，PostgreSQL 17，免費方案）
```

- 啟動時 Flyway 自動在**空資料庫**逐版套用 migration 至 V30，不需要也不可以執行 `baselineExisting`。
- `DATABASE_URL` 是 Neon 提供的 `postgresql://...` 連線字串，程式在啟動時轉成 JDBC 設定（`DatabaseUrl.java`），會保留 `sslmode=require` 等參數。本機仍用 `DB_URL`／`DB_USER`，有設定 `DB_URL` 時一律以它為準。
- 健康檢查：`GET /api/health` 回傳 `{"status":"ok"}`，不需登入、不含任何資料。

## 方案與費用

| 項目 | 方案 | 說明 |
| --- | --- | --- |
| Render Web Service | `0.5c-512mb` | 0.5 CPU／512 MB，2026-11 顯示 US$7/月，不休眠。改回 `free` 會在閒置 15 分鐘後休眠，之後第一次打開 App 要等約 1 分鐘。**Autoscaling 保持關閉**（登入嘗試限制、每日清除排程只在單一執行個體）。記憶體長期超過約 80% 或常變慢時再考慮 `1c-2g`。 |
| Neon Postgres | Free | 儲存空間約 0.5 GB（記帳資料足夠），閒置幾分鐘後自動暫停、下次連線自動喚醒。**可還原的時間範圍很短**，必須自己定期匯出備份（見下方）。 |

額度與限制以 Render、Neon 官網目前的方案頁為準。**不要使用 Render 的免費資料庫**：30 天後到期、沒有任何備份。

需要更完整的備份時，可以改用 Render 付費 Postgres（2026-11 顯示 `0.1c-256mb` 約 US$10.50/月，含時間點還原），再用 `pg_dump`／`pg_restore` 把資料從 Neon 搬過去。

## 第一次部署（需要你本人操作的步驟）

### 1. 建立 Neon 資料庫

1. 到 neon.tech 註冊並建立 Project：
   - Region 選 **AWS Asia Pacific (Singapore)**（和 Render 同區，延遲最低）
   - Postgres 版本選 17
2. 在 Project 的 **Connect** 視窗：
   - 資料庫可用預設的 `neondb`
   - **關閉 Connection pooling**，複製「直連」的連線字串（主機名稱不含 `-pooler`）。Flyway migration 需要直連。
3. 連線字串**只貼到 Render 後台**，不要貼到文件、commit、聊天或截圖裡。

### 2. 建立 Render 服務

1. Render Dashboard → **New → Blueprint** → 選 `ShawnChou420/expense-tracker`，Branch 用 `main`。
2. 畫面會要求輸入兩個環境變數：
   - `DATABASE_URL`：貼上 Neon 的連線字串
   - `CORS_ORIGINS`：只有 Android App 時填 `https://localhost`；之後若部署 Web 版前端，用逗號加上它的 HTTPS 網址
3. 確認費用為 $0 後按 **Deploy Blueprint**。第一次建置約 5–10 分鐘。
4. 部署完成後，在服務頁面上方找到網址，用瀏覽器打開：
   - `https://<你的網址>/api/health` → 應看到 `{"status":"ok"}`
   - 在 Logs 頁面確認有 Flyway 完成所有待執行 migration 的紀錄，且沒有錯誤。

## 網頁版前端（Render Static Site）

- `render.yaml` 的 `expense-tracker-web` 會在 Blueprint 同步時自動建立，執行 `npm ci && npm run build`，發布 `dist/`。免費、不會休眠。
- 後端網址寫在 `render.yaml` 的 `VITE_API_BASE_URL`（公開資訊）。後端網址變更時要一起改，並重新建置前端。
- **建立後要把網頁網址加進後端的 CORS**：Render → `expense-tracker-api` → Environment → `CORS_ORIGINS` 改成
  `https://localhost,https://<網頁版網址>`（逗號分隔，不要有結尾斜線），儲存後後端會重新部署。少了這步，瀏覽器會擋下網頁呼叫 API。
- 只改後端不會重新建置前端，只改前端也不會重新部署後端（`buildFilter`）。
- 網頁版登入 token 只放記憶體，重新整理頁面需要重新登入；訪客資料重新整理後會消失。

## 網頁版 Google 登入

預設關閉。先完成 [Google Auth Platform 設定](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)，確認對外網址與網域權限，再由擁有者審核 PR 和安排部署。原生 App 沿用密碼登入。

### 擁有者在 Google Cloud 設定

1. 在 [Google Cloud Console](https://console.cloud.google.com/) 選擇專案。在 Google Auth Platform 的 Branding 填妥應用程式名稱、使用者支援信箱與開發者聯絡方式。Audience 選 External。初期保留 Testing 進行受控驗收。
2. 準備可公開開啟、無需登入的首頁、`/privacy` 和 `/terms`。確認首頁的隱私連結與 Console 填寫的網址一致。依 Console 指示設定 Authorized domains，確認能證明網域所有權。若代管網域無法驗證，請先解決網域問題，勿假設可以留白或跳過。[品牌與網域驗證要求](https://support.google.com/cloud/answer/13464321)
3. Data Access 只需基本身分範圍 `openid`、`userinfo.email`、`userinfo.profile`。單純使用 Sign in with Google 適用 Testing 的名單、測試警告與授權七日到期例外。若增加其他範圍，須重新評估。外部應用程式正式發布時，向所有人顯示名稱或圖示有獨立的品牌驗證要求。核對 Verification Center 後再決定發布時間。[Audience 說明](https://support.google.com/cloud/answer/15549945) 與 [Branding 說明](https://support.google.com/cloud/answer/15549049)
4. Clients 建立 Web application。Authorized JavaScript origins 設定實際前端來源。依目前規劃逐項加入 `https://expense-tracker-web-pb1l.onrender.com`、`http://localhost:5173`、`http://localhost`。只填協定、主機及必要的埠號，無路徑或尾斜線。若實際前端不同，以實際值為準。按鈕使用 JavaScript popup callback，無需設定 redirect URI。
5. 只需 Client ID。本流程不使用 Client secret，請勿貼入 PR、對話、前端或 Render。變更來源後請預留設定生效時間。

### 先驗證升級，再開啟功能

1. 先確認可用備份、復原方式和維護時段。合併 main 會觸發 Render 自動部署。後端啟動時 Flyway 在 Neon 執行 V30，放寬 `password_hash` 的非空限制，增加 `google_sub`、唯一索引、`auth_provider` 和至少保有一種登入方式的檢查。表鎖及索引與約束掃描可能暫時阻塞寫入。不得修改 V1–V29。
2. 保持 `GOOGLE_CLIENT_ID` 未設定，確認 `/api/ready`、Flyway 版本與 `GET /api/auth/config`。後者應回傳空的 `googleClientId` 並保留既有寄信旗標及主題。驗證舊登入、舊帳本、註冊及登出。按鈕與「或」分隔線都應隱藏。
3. 在 [Render](https://dashboard.render.com/) 的 **expense-tracker-api** → Environment 新增 `GOOGLE_CLIENT_ID`，儲存並等待後端重啟。只需設定後端，不必增加前端 VITE 變數、啟用寄信或變更 CORS。開發時由本機後端的環境提供相同設定。重新整理網頁，再檢查 `/api/auth/config` 已提供 Client ID。
4. 先以本人既有密碼帳號測試主動綁定，再登出、用 Google 登入並核對會員編號與帳本。另用專屬測試帳號驗證新註冊、重新整理、登入取消、訪客匯入與刪帳。留意 Google 彈窗、手機觸控、網域與瀏覽器追蹤防護的影響。請勿刪除真會員或將真實憑證放進截圖及日誌。
5. 確認以上結果、公開資訊與 Google 要求後，才由擁有者視情況選擇 In production 並開放使用。

### 風險與停用

- `sub` 是識別依據。只有本系統已驗證的同信箱、且 Google 對該信箱具權威性（Gmail 或具 `hd` 的帳號）方可自動連結。首次使用的外部信箱依本次規格註記已驗證，但 Google 的歷史驗證不證明今天仍持有第三方信箱。請勿據此人工移交帳本。停用帳號仍占用唯一信箱，須先核對歸屬。[Google 後端驗證指引](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- 先盤點純 Google 會員、提供支援並安排復原與通知，才可移除 `GOOGLE_CLIENT_ID`。移除後無法用 Google 重新登入或完成純 Google 刪帳確認。保留 V30，不能回退至無法處理空密碼的後端。不要移除欄位、重設他人密碼或自動刪除帳號。
- 維持單一執行個體。登入與綁定共用每 IP 每小時 60 次記憶體額度。擴展實例前需另行設計共享限流。
- 目前只在 GIS 動態 script 指定 `strict-origin-when-cross-origin`。頁面的 `no-referrer` 仍須在允許的真實來源驗收。若遇 403 或 origin 錯誤，先核對來源、Client ID、快取和 Console。Google 對 HTTP localhost 另有 `no-referrer-when-downgrade` 建議。變更頁面標頭或 meta 需另行審查，不可用放寬 CORS 取代。
- 本次不修改 CSP 或 COOP。日後啟用 CSP 時，依 [GIS 設定文件](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) 評估以下白名單並保留其他必要來源。日後若設定 COOP，請驗證 `same-origin-allow-popups`，包含未使用 FedCM 的彈窗情境。

| 指令 | 需保留的 Google 來源 |
| --- | --- |
| `script-src` | `https://accounts.google.com/gsi/client` |
| `frame-src` | `https://accounts.google.com/gsi/` |
| `connect-src` | `https://accounts.google.com/gsi/` 及自己的 API 來源 |
| `style-src` | `https://accounts.google.com/gsi/style` |

## 讓 Android App 連到正式 API

1. 在專案根目錄建立 `.env.production.local`（已被 `.gitignore` 排除，不會進 Git）：
   ```
   VITE_API_BASE_URL=https://<你的網址>/api
   ```
2. 重新建置並同步到 Android：`npm run android:sync`，再用 `npm run android:open` 安裝到手機測試註冊、登入、新增班表。
3. **Web build 成功不代表手機已更新**，一定要實機確認。
4. 後端使用付費方案、不會休眠；若改回 `free`，閒置後第一次登入會等比較久。

> `VITE_*` 變數會被打包進 App，任何人都能從 APK 取出。只能放 API 網址這類公開資訊，絕對不要放 API key、密碼或 token。

## 備份與還原

Neon 免費方案可還原的時間範圍很短，**請自己定期匯出**（建議每週一次，或有大量資料變動後）：

```sh
# 連線字串從 Neon 後台複製，只在自己的終端機使用，不要存進專案或 shell 歷史檔
pg_dump --format=custom --no-owner "$NEON_DATABASE_URL" -f expense-tracker-$(date +%F).dump
```

- 本機的 `pg_dump` 主版本要 ≥ 17。
- 備份檔含所有會員資料，存在自己的電腦或私人雲端硬碟，不要上傳到公開位置或 Git。

### 還原演練（建議上線後一週內做一次）

1. 在本機建立一個**全新、專門用來演練的**資料庫（不要用平常開發的 `expense_tracker`），用 `pg_restore --no-owner` 匯入備份檔。
2. 比對幾張主要資料表的筆數（`user_info`、`work_shift_info`、`expense_record`）是否和正式環境一致。
3. 演練完刪除該演練資料庫。

## 日常更新與回滾

- 合併到 `main` 且有修改 `backend/**`、`render.yaml` 或 Gradle wrapper 時會自動部署；只改前端不會觸發。
- 新版本健康檢查沒通過時，Render 不會切換流量，舊版本繼續服務。
- 需要回滾時，在服務的 **Events** 頁面選擇與現有資料相容的部署 → Rollback。已啟用 Google 登入時須先檢查上方的停用與空密碼限制。
- **資料庫 migration 只能往前**：回滾程式不會回滾資料表。新增 migration 時要確保舊版程式仍能運作（例如先加欄位、之後再移除舊欄位）。

## 本機驗證容器（選用）

```sh
docker build -f backend/Dockerfile -t expense-tracker-api .
```

建置 context 必須是專案根目錄，因為 `backend/gradlew` 會呼叫 `android/gradlew`。

## 尚未完成（上線後仍需處理）

- Email 驗證、忘記密碼、刪除帳號（Google Play 上架要求）。
- 登入失敗次數仍存在伺服器記憶體，每次重新部署後會歸零。
- 前端 token 只放記憶體，重開 App 要重新登入。
- 沒有監控與告警（可先使用 Render 的 Notifications 設定部署失敗通知）。
- `server.forward-headers-strategy: native` 在 Render 代理後面能否取得正確的使用者 IP，**尚未在正式環境驗證**。
- 過期的 `auth_session` 紀錄不會自動清除。
