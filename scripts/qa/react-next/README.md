# /next（React 版）瀏覽器檢查

在專案根目錄執行，需先 `npm run build`。Playwright 不在專案依賴內，用 `PLAYWRIGHT_DIR` 指向裝有它的資料夾；設定 `QA_OUT` 會輸出截圖。所有對外連線都會被擋下。

```sh
T=$(mktemp -d)
npm install --prefix "$T" --no-save --no-audit --no-fund playwright@1.66.0
npx --prefix "$T" playwright install chromium
export PLAYWRIGHT_DIR=$T

# 訪客：分頁、返回鍵、主題、語言、面板、離線、登入過期、對比、320／390／1280 寬
node scripts/qa/react-next/guest.mjs

# 今日頁：操作（確認工時、待辦、心情、隱藏、失敗重試），以及金額和 Vue 版的基準相同
node scripts/qa/react-next/today.mjs
node scripts/qa/react-parity/capture.mjs --app=react --check

# 會員：接一次性的本機 PostgreSQL 17 與後端（JDK 21；initdb、pg_ctl、psql 要在 PATH；使用 5173 埠）
bash backend/gradlew -I "$PWD/scripts/qa/today-google/classpath.gradle" localQaClasspath -PqaOutput="$T/current.cp"
TMPDIR=/tmp node scripts/qa/react-next/member.mjs "$T"
```

Google 按鈕是模擬的，憑證由測試金鑰簽發、本機後端驗證；正式 Google 視窗要在正式網域另外確認。
