# 私人影音日記操作與維運

## 目前狀態

| 項目 | 狀態與證據 |
| --- | --- |
| 本機 API、資料庫、上傳、轉檔與播放 | 已測。Spring Boot 與 PostgreSQL 17 在臨時資料庫套用 V1 至 V27。獨立 Chrome 測試頁連到本機 API、模擬物件服務及真實 FFmpeg 程序。 |
| R2 | 已實作 AWS SigV4 和 boto3 串接。測試使用本機獨立驗簽及 botocore Stubber，尚未驗證真正的 R2 帳戶、CORS、計費或長時間運作。 |
| 相機、相簿及編碼 | 已接系統拍照、錄影和多檔選取。桌面 Chrome 已測選檔與播放。合成 HEIC 及 HEVC MOV 在 macOS 的 FFmpeg 9.0.2 可轉檔。iPhone、Android、直式旋轉、拒權及各機型 HEIC 仍需真機驗證。 |
| 部署 | 新增獨立 worker 容器定義。測試機的 Docker daemon 未啟動，僅驗證原生 Python 程序，未建置容器或執行 Render 部署。 |
| 24 小時清理 | 已測模擬逾時、刪除與回收，尚待正式等級環境驗證排程與告警。需確認備份保存政策後再對外說明。 |

## 如何使用

1. 登入並驗證信箱。在旅程選日期、輸入文字或心情，或只加附件。
2. 點「拍照」「錄影」或「選相簿」。手機相機拒絕權限時仍可直接選檔。上傳前能開檔預覽、移除或用箭頭調整順序。
3. 點「上傳」。每個檔案獨立顯示進度，可取消、重試。已送出的檔案會顯示「正在處理」，可先離開。網路中斷請在原分頁按重試。如果已重新整理且尚未送完，移除未完成項目後重新選檔。
4. 點縮圖看大圖或播放影片。在日記的檢視器可重新排序、下載原檔或刪除附件。刪單檔會保留文字和心情。刪日記會刪除該日全部附件。私密模式模糊縮圖並停用檢視。
5. 每個帳號預設 500 MB，每日最多 6 張照片各 15 MB 和 1 支 60 秒內影片 100 MB，以十進位 MB 計算。用量包含有效預留與處理中的原檔，預覽和暫存另計基礎設施用量。

照片接受 JPEG、靜態 PNG、WebP，單邊最高 10,000 像素、總計 5,000 萬像素。影片接受 MP4 的 H.264 或 HEVC 和可選的單一 AAC 音軌，單邊最高 4,096 像素、總計 840 萬像素。單張 HEIC 和 QuickTime MOV 會嘗試解碼。多影格、額外影像串流、部分 HDR 或特殊編碼可能失敗。若無法處理，請在裝置另存為 JPEG 或 H.264/AAC MP4。上傳前的裝置預覽能力與伺服器轉檔能力可不同。

## 串接契約

- `src/components/media/DiaryMedia.vue` 接受 `date`（本地日曆日 YYYY-MM-DD）、`verified`、`privateMode`。選傳 `beforeUpload` 非同步函式先存文字。回傳 false 或拋錯會保留選檔並停止上傳。`changed` 通知重新載入月曆，`needs-verification` 導到驗證頁，`busy` 表示仍有未完成選檔或上傳。離開面板或切日期前可等待 `ref.confirmLeave()`。元件會提醒關閉分頁，行動裝置強制關閉時瀏覽器可能不觸發事件。
- `MediaAlbum.vue` 接受 `month`（YYYY-MM）、`privateMode`、`refreshKey`。已有該會員的月資料可直接傳 `items` 避免重複請求，否則自行載入並發送 `loaded`。`open-date` 傳回選擇的 YYYY-MM-DD。切帳號時父層也須清空上個月資料與所有簽名網址。
- 所有 API 都由登入身分決定擁有者。新授權、完成與排序需信箱驗證。僅可編輯本人資料。物件簽名不含會員權杖、檔名、Email 或日記文字。

| 請求 | 用途 |
| --- | --- |
| `GET /api/diaries/{date}/media` | 當日狀態、失敗代碼、縮圖、用量與是否開放上傳 |
| `GET /api/media?month=YYYY-MM` | 一次取回整月 ready 項目與縮圖網址，月曆不取原檔 |
| `POST /api/diaries/{date}/media` | 送 `{clientId,type,bytes}`，其中 clientId 為單檔 UUID。先鎖定會員再計配額與每日件數，可建立空白日記，不覆寫文字。重試同 UUID 不重複新增。 |
| `PUT` 至回傳的 `uploadUrl` | 直接傳二進位檔，指定原 MIME 和 `If-None-Match: *`，瀏覽器自帶已簽署的 Content-Length。不可帶會員 Authorization。若重送收到 412，將既有物件送驗。 |
| `POST /api/media/{id}/complete` | 可重複。轉為 processing，等待獨立程序檢查，完成前不發讀取網址。 |
| `GET /api/media/{id}/url` | 預設私有預覽，`?variant=thumb` 可更新過期縮圖，`?variant=source` 以附件下載原檔。 |
| `PUT /api/diaries/{date}/media/order` | 送 `{ids:[...]}`，須是當日全部有效附件各一次。若清單有變則回 409。 |
| `DELETE /api/media/{id}`、`DELETE /api/daily-journal/{date}` | 停發新網址、回收會員額度、在同一交易加入物件清理佇列。 |

## 本機隔離驗證

需要 Java 21、PostgreSQL 17、Python 3.12、ffmpeg 與 ffprobe。FFmpeg 須支援 libx264、AAC、JPEG、PNG、WebP 解碼；測試產生 WebP 需另有 `cwebp` 或 FFmpeg 的 WebP 編碼器。請在未載入任何正式服務憑證的開發 shell 執行。以下使用空白測試庫 `media_only`、隨機金鑰、專用本機埠。使用前先確保埠未被占用。無需新增任何正式帳號。

```sh
set -eu
umask 077
LAB=$(mktemp -d)
python3 -m venv "$LAB/venv"
. "$LAB/venv/bin/activate"
python -m pip install -r media-worker/requirements.txt
python media-worker/test_worker.py -v
initdb -D "$LAB/pg" -A trust --username=media_test --locale=C -E UTF8 > "$LAB/init.log"
pg_ctl -D "$LAB/pg" -l "$LAB/pg.log" -o "-h 127.0.0.1 -k $LAB -p 55817" -w start
createdb -h "$LAB" -p 55817 -U media_test media_only
export DB_URL=jdbc:postgresql://127.0.0.1:55817/media_only
export DB_USER=media_test DB_PASSWORD='' SPRING_DATASOURCE_USERNAME=media_test
export MEDIA_DATABASE_URL=postgresql://media_test@127.0.0.1:55817/media_only
export SPRING_PROFILES_ACTIVE=media-local SERVER_ADDRESS=127.0.0.1
export MEDIA_STORAGE=local MEDIA_UPLOADS_ENABLED=true MEDIA_LOCAL_PORT=55982
export MEDIA_LOCAL_SECRET="$(openssl rand -hex 32)"
export MEDIA_LOCAL_DIR="$(mktemp -d "$LAB/store.XXXXXX")"
export MEDIA_LOCAL_ORIGINS=http://127.0.0.1:5173,http://localhost:5173
export CORS_ORIGINS="$MEDIA_LOCAL_ORIGINS" API_PORT=55819 PORT=55819
bash backend/gradlew bootJar
java -jar backend/build/libs/expense-tracker-backend-0.1.0.jar > "$LAB/api.log" 2>&1 &
API_PID=$!
python media-worker/local_store.py > "$LAB/local.log" 2>&1 &
STORE_PID=$!
curl --retry 20 --retry-delay 1 --retry-connrefused --fail --silent --show-error "http://127.0.0.1:$API_PORT/api/ready"
python media-worker/integration_test.py
python media-worker/worker.py > "$LAB/worker.log" 2>&1 &
WORKER_PID=$!
```

整合腳本需在常駐 worker 啟動前執行，自行取件以驗證中間狀態。它只接受本機 `media_only`、空的媒體表及空物件目錄。測試中的三次 FileNotFoundError 警示刻意模擬中斷。腳本只插入合成帳戶，測試時不寄信。`trust` 僅供單人本機的短期測試，其他本機程序也能連入，禁止放在共享或對外主機。

在另一個 shell 啟動前端，公開 API 基址使用 `VITE_API_BASE_URL=http://127.0.0.1:55819/api`。若使用自己的前端埠，請同步修改 `CORS_ORIGINS` 與 `MEDIA_LOCAL_ORIGINS`。結束後回原 shell 停止測試程序，移除建立的專用暫存目錄與測試金鑰。不要清理其他使用者的檔案。下列指令僅適用於上面的測試程序仍在原 shell 執行時。

```sh
kill -TERM "$WORKER_PID" "$STORE_PID" "$API_PID"
wait "$WORKER_PID" "$STORE_PID" "$API_PID" || true
pg_ctl -D "$LAB/pg" -m fast -w stop
unset MEDIA_LOCAL_SECRET
deactivate
```

```sh
kill "$WORKER_PID" "$STORE_PID" "$API_PID"
pg_ctl -D "$LAB/pg" -m fast -w stop
unset MEDIA_LOCAL_SECRET MEDIA_DATABASE_URL DB_URL
```

## R2、Render 與 Neon 上線準備

1. 在 [Cloudflare 控制台](https://dash.cloudflare.com/) 建立彼此隔離的測試、正式私有 R2 bucket。停用公開存取和公開開發網址。依 [R2 API Token 文件](https://developers.cloudflare.com/r2/api/tokens/) 建立限制特定 bucket 的 Object Read & Write 金鑰，建議 API 與 worker 分別配發及輪替。不要分享金鑰或簽名網址。
2. 在 bucket 設定內依 [R2 CORS 文件](https://developers.cloudflare.com/r2/buckets/cors/) 加入下例，改成實際前端來源。只列必要來源。手機殼的來源需用真機檢查。簽名要求實際請求標頭與簽章相同，參見 [R2 短效網址](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) 及 [條件式寫入](https://developers.cloudflare.com/r2/api/s3/api/)。
3. 設定 [R2 暫存生命週期](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) 作第二層清理，只對 `staging/` 設定 1 天後到期。`private/` 只由應用程式依刪除佇列回收，誤套規則會刪除會員檔案。生命週期的實際執行可能有延遲，仍須監控主清理程序。
4. 先在還原出的隔離資料庫套用 Flyway，另建立 worker 專用 PostgreSQL 角色。禁止共用管理員帳密或直接連到正式帳本測試。只給媒體必要表的權限。需先確認跨區傳輸、備份、資料刪除與回復期限。
5. 以 `media-worker/` 為 Docker 建置內容根目錄，使用該目錄的 `Dockerfile` 建立獨立背景服務。例 `docker build -t et-diary-worker media-worker`。程式不提供對外 HTTP 服務。請先檢查單機 CPU、記憶體與臨時檔空間，在低權限帳號、限制網路、掛載唯讀根目錄與專用可寫暫存區下運作。API 容器不安裝 FFmpeg。
6. 測試環境先設定 `MEDIA_STORAGE=r2`，保持上傳關閉，確認 worker 心跳正常後才開啟。驗證舊會員能照常操作、其他人拿不到網址、CORS 可正常 PUT、條件寫入重播回 412、超額時拒絕授權、影片支援 206 分段播放、逾期後不可讀。真機、備份與回滾驗收完成再決定正式開放。此分支未部署。

```json
[
  {
    "AllowedOrigins": ["https://your-frontend.example"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type", "Content-Length", "If-None-Match", "Range"],
    "ExposeHeaders": ["Content-Length", "Content-Range", "Accept-Ranges"],
    "MaxAgeSeconds": 300
  }
]
```

| 變數 | 位置與用途 |
| --- | --- |
| `MEDIA_STORAGE` | API 與 worker 共用 `r2`。API 預設 `disabled`。`local` 必須指定測試 profile 和 127.0.0.1，Render 或正式 profile 會拒絕。 |
| `MEDIA_UPLOADS_ENABLED` | API 預設 false。已有 R2 設定時，關閉後仍可讀取和刪除，停止申請新上傳、完成和排序。 |
| `MEDIA_QUOTA_BYTES` | API 預設 500000000。縮圖與轉檔在配額外。 |
| `R2_ENDPOINT`、`R2_BUCKET` | 兩服務共用。`https://<ACCOUNT_ID>.r2.cloudflarestorage.com` 與單獨的 bucket 名稱，不能放任意主機。 |
| `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | 僅填在兩服務的機密設定。不可放入 Vite、Git、測試截圖或明文日誌。 |
| `MEDIA_DATABASE_URL` | 僅 worker，使用 libpq 格式、TLS、專用低權限帳號。常駐版只開一條連線，請計入 Neon 的上限。 |
| `MEDIA_POLL_SECONDS` | 常駐 worker 空閒時檢查佇列的間隔，預設 5 秒，可調 1–120 秒。提高間隔降低查詢量，也延長預覽等待。 |
| `CORS_ORIGINS` | API 的前端白名單，與 R2 控制台規則各自獨立。 |

以下是專用資料庫角色權限的檢查範例。角色需另外建立，依實際 schema 調整。請在測試環境驗證，不要授權讀取 `user_info` 或 `daily_journal`。

```sql
GRANT USAGE ON SCHEMA public TO diary_worker;
GRANT SELECT (id, staging_id, object_id, bytes, content_type, storage_id, status, attempts,
              lease_until, retry_at, created_at, expires_at)
  ON journal_media TO diary_worker;
GRANT UPDATE (object_id, attempts, lease_until, status, failure_code, duration_ms, retry_at),
      DELETE ON journal_media TO diary_worker;
GRANT SELECT (created_at), DELETE ON media_upload_attempt TO diary_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON media_cleanup TO diary_worker;
GRANT SELECT, INSERT, UPDATE ON media_worker_health TO diary_worker;
```

## 資料生命週期、故障與回退

- V27 只建立附加表、索引、觸發器及清理函式。`journal_media` 以會員與日記日期做外鍵，`media_upload_attempt` 只記授權時間與會員。`media_cleanup` 保留待刪的隨機物件名稱，`media_worker_health` 只記儲存空間識別摘要與心跳。沒有媒體二進位內容。
- 上傳網址和讀取網址有效 5 分鐘。每個帳號每分鐘最多 20 次、每小時 120 次授權，預留 15 分鐘。已完成檔案用獨立物件鍵，舊 PUT 無法改寫成品。失敗不占額度，過期暫存會排程回收。原始檔可能保留 GPS，只有本人可要求下載。預覽與縮圖重新編碼並移除輸入 metadata。
- worker 一次處理一檔，分塊讀取到專用暫存區，FFmpeg 只接觸本機檔案。輸出最長邊 2,560 像素照片、1,280 像素 H.264/AAC 影片、480 像素 JPEG 縮圖。Linux 子程序有 1 GiB 虛擬記憶體上限、CPU 時限、單次配置上限與輸出大小上限。工作限時 5 分鐘，6 分鐘租約到期後其他程序能接手。暫存區應預留足夠空間，並確認容器重建時不會殘留。
- 無法連線或暫時缺檔會最多嘗試 3 次。逾時 10 分鐘沒有 worker 心跳，API 停止簽發新上傳。刪除重試持續到成功，間隔最高 60 分鐘。日記或帳號刪除在同一交易產生清理任務。worker 未運作就無法實體回收。請串接日誌告警並監控最舊任務年齡，超過 1 小時先排查，接近 24 小時須暫停新增與追蹤處理。
- 百人各用滿原檔額度約 50 GB，另計預覽、縮圖、暫存、R2 讀寫、worker 主機和資料庫。持續查詢可使 Neon 無法休眠。非即時測試可改用 `python worker.py --once` 定時清空就緒佇列，執行間隔需短於 10 分鐘且須監控執行時間。正式採用前依 [R2 計價](https://developers.cloudflare.com/r2/pricing/)、[Render](https://render.com/pricing) 和 [Neon](https://neon.com/pricing) 核算。
- 回退先把 API 的 `MEDIA_UPLOADS_ENABLED` 設 false，保留正確 R2 設定與清理程序。確認失敗與 pending 端點行為，等待佇列清空後再換回相容 API。保留 V27 表和觸發器。更換 bucket 時須保留舊 worker 處理未完成清理，先完成資料遷移與校驗。API 不會替另一個 bucket 簽名。不要直接刪除表或把舊備份覆蓋到正在服務的資料庫。

## 測試證據與待驗項

| 檢查 | 實際結果 |
| --- | --- |
| `bash backend/gradlew test --tests '*MediaTest' --tests '*TodayFeaturesTest' --tests '*AccountDeletionTest'` | 5 + 19 + 5 個測試通過 |
| `npx vitest run src/components/media/mediaFiles.test.js`、`npx eslint src/components/media` | 5 個測試通過，無 lint 錯誤 |
| `python media-worker/test_worker.py -v` | 5 個測試通過。botocore 模擬、位元組範圍、JPEG、PNG、WebP、損毀輸入、直橫式有聲影片、定位標籤移除及 60/61 秒界線 |
| `python media-worker/integration_test.py` | 合成帳號，跨帳號拒絕、未驗信箱、新增與重試、覆寫拒絕、播放範圍、排序、格式偽裝、日期與帳戶併發限額、刪日記和帳號、清理、暫時故障、worker 過期均通過。實際轉檔小檔，100 MB 併發只測額度預留。 |
| Playwright + Chrome 獨立媒體元件測試頁 | 四語、等待文字保存、離頁取消、上傳前預覽與返回、實際 PUT、照片與影片預覽、播放時間前進、排序、刪除、私密遮罩、刷新、斷線重試與登出。320、360、375、390、430、768、1280 CSS 像素及根字級 200% 寬度檢查通過。 |
| 專用資料庫角色 | 依上表在隔離資料庫暫時切換角色，心跳、過期、領取及清理指令可執行。不能讀取 user_info、daily_journal 和 journal_media.user_seq。測試後已回滾。 |
| 正式前 | 真實 R2、容器建置、最差 100 MB 影片、轉檔尖峰、上傳至斷電中斷、iPhone HEIC/MOV 相機與權限、Safari/Android/PWA、助讀器、跨裝置同步與 24 小時告警仍需驗證。 |
