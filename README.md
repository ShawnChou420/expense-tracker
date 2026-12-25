# expense-tracker

澳洲打工度假（WHM）個人記帳 App：班表與薪資試算、車資、支出、存款、採買清單。

- 前端：React 19 + Vite（根目錄）
- 後端：Spring Boot 4 + Java 21（`backend/`）
- App：Capacitor（`android/`、`ios/`）

專案規則與架構說明見 [CLAUDE.md](CLAUDE.md)。

## 開發

```sh
npm ci
npm run dev
```

## 檢查與建置

```sh
npm test
npm run lint
npm run typecheck
npm run format:check
npm run build
bash backend/gradlew test
```

第三方程式的授權聲明：`src/ui/vant.css` 取自 Vant 4（MIT © Youzan）。
