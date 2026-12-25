import { currentLocale } from '../i18n/index.js'

/** 基礎元件自己的文字：[繁中, 英文, 日文, 韓文] */
const TEXT = {
  confirm: ['確認', 'Confirm', '確認', '확인'],
  cancel: ['取消', 'Cancel', 'キャンセル', '취소'],
  close: ['關閉', 'Close', '閉じる', '닫기'],
  loading: ['載入中...', 'Loading...', 'ロード中...', '로딩 중...'],
  pulling: ['下拉即可刷新...', 'Pull to refresh...', '下に引いて更新...', '당겨서 새로고침...'],
  loosing: ['釋放即可刷新...', 'Loose to refresh...', '離して更新...', '놓아서 새로고침...'],
  decrease: ['減少', 'Decrease', '減らす', '줄이기'],
  increase: ['增加', 'Increase', '増やす', '늘리기'],
  start: ['開始', 'Start', '開始', '시작'],
  end: ['結束', 'End', '終了', '종료'],
  calendar: ['日期選擇', 'Calendar', 'カレンダー', '날짜 선택'],
  prevMonth: ['上個月', 'Previous month', '前の月', '이전 달'],
  nextMonth: ['下個月', 'Next month', '次の月', '다음 달'],
  prevYear: ['上一年', 'Previous year', '前の年', '이전 해'],
  nextYear: ['下一年', 'Next year', '次の年', '다음 해'],
}
const ORDER = ['zh-TW', 'en-AU', 'ja', 'ko']
const index = () => Math.max(0, ORDER.indexOf(currentLocale()))
export const uiText = (/** @type {keyof typeof TEXT} */ key) => TEXT[key][index()]
