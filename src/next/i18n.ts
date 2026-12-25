import { i18n, t } from '../i18n/index.js'
import { words as sharedWords } from '../components/life/v22/words.js'
import { useShared } from './shared'
import { nextWords } from './words'

const COLUMN: Record<string, number> = { 'zh-TW': 0, 'en-AU': 1, ja: 2, ko: 3 }
const words: Record<string, string[]> = { ...sharedWords, ...nextWords }

export function translateWord(key: string, locale: string): string {
  return (words[key] ?? words.other)[COLUMN[locale] ?? 1]
}

/** t：src/locales 的句子；w：短詞。切換語言時使用這個 hook 的元件會重新顯示。 */
export function useI18n() {
  const locale = useShared(i18n.global.locale) as string
  return {
    locale,
    t: t as (key: string, params?: Record<string, unknown>) => string,
    w: (key: string) => translateWord(key, locale),
  }
}

/** date 是使用者時區的 YYYY-MM-DD；固定用 UTC 中午格式化，不受裝置時區影響。 */
export function formatDay(date: string, locale: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  )
}
