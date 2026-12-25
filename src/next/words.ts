// React 版新增的文字；其他共用文字沿用 Vue 版的 words.js 與 src/locales。
// 順序：繁中、英文、日文、韓文
export const nextWords: Record<string, [string, string, string, string]> = {
  moving: ['新版製作中', 'New version in progress', '新バージョン準備中', '새 버전 준비 중'],
  movingNote: [
    '這一頁的內容還沒搬到新版。你的紀錄都在，請先用目前版本查看與記帳。',
    'This page hasn’t moved to the new version yet. Your records are safe. Use the current version for now.',
    'このページはまだ新バージョンに移行していません。記録はそのまま残っています。今は現在のバージョンをご利用ください。',
    '이 페이지는 아직 새 버전으로 옮기지 않았습니다. 기록은 그대로 있으니 지금은 현재 버전을 이용해 주세요.',
  ],
  openCurrent: ['開啟目前版本', 'Open current version', '現在のバージョンを開く', '현재 버전 열기'],
  addNote: [
    '新增功能會在目前版本開啟。',
    'Adding records opens the current version.',
    '追加は現在のバージョンで開きます。',
    '추가 기능은 현재 버전에서 열립니다.',
  ],
  signedOut: ['已登出', 'Signed out', 'ログアウトしました', '로그아웃했습니다'],
  showPassword: ['顯示密碼', 'Show password', 'パスワードを表示', '비밀번호 표시'],
  hidePassword: ['隱藏密碼', 'Hide password', 'パスワードを隠す', '비밀번호 숨기기'],
  moreToday: [
    '油價、存款目標、更多工具與編輯首頁還在目前版本。',
    'Fuel prices, savings goal, more tools and home editing are still in the current version.',
    'ガソリン価格、貯金目標、その他のツール、ホームの編集は現在のバージョンにあります。',
    '유가, 저축 목표, 추가 도구와 홈 편집은 아직 현재 버전에 있습니다.',
  ],
}
