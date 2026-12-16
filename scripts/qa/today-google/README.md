# 本機回歸

使用 Node 22+、Chrome、JDK 21 和 PostgreSQL 17，將 initdb、pg_ctl、psql 加入 PATH。以一般使用者在專案根目錄執行 npm ci，另開終端執行 npm run dev -- --host localhost --port 5173 --strictPort。保留 8080 給隔離後端，不要連到外部資料庫。

```sh
set -e
export TMPDIR=/tmp
T=$(mktemp -d)
cp -R scripts/qa/today-google "$T/qa"
npm install --prefix "$T/qa" --no-save --ignore-scripts --no-audit --no-fund playwright@1.66.0
mkdir "$T/baseline"
git archive b4f755c backend/src/main backend/build.gradle backend/settings.gradle backend/gradlew android/gradle/wrapper android/gradlew | tar -x -C "$T/baseline"
bash backend/gradlew --no-daemon -I "$T/qa/classpath.gradle" localQaClasspath -PqaOutput="$T/current.cp"
(cd "$T/baseline" && bash backend/gradlew --no-daemon -I "$T/qa/classpath.gradle" localQaClasspath -PqaOutput="$T/previous.cp")
for suite in auth-api auth-flow auth-ux home-flow matrix
do
  node "$T/qa/$suite.mjs"
done
```

截圖在 $T/qa。不要提交臨時檔、日誌或 classpath。LocalGoogleFixture 只在暫存目錄編譯，以臨時公開金鑰驗證合成憑證。GIS 視窗與油價使用模擬資料。正式環境需另驗來源、彈窗與真實油價，詳見部署手冊。
