import { ref } from '../lib/state.js'
import zhTW from '../locales/zh-TW.json'
import enAU from '../locales/en-AU.json'
import ja from '../locales/ja.json'
import ko from '../locales/ko.json'
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  resolveInitialLocale,
} from '../domain/locale.js'

function readSavedLocale() {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY)
  } catch {
    return null
  }
}

function browserLanguages() {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? navigator.languages : [navigator.language]
}

const initialLocale = resolveInitialLocale({
  saved: readSavedLocale(),
  browserLanguages: browserLanguages(),
})

const MESSAGES = /** @type {Record<string, any>} */ ({ 'zh-TW': zhTW, 'en-AU': enAU, ja, ko })
const active = ref(/** @type {string} */ (initialLocale))

/** @param {string} name @param {string} key */
function find(name, key) {
  const value = key.split('.').reduce((node, part) => node?.[part], MESSAGES[name])
  return typeof value === 'string' ? value : undefined
}

/** 'A {count}' + { count: 3 } → 'A 3' */
export const fill = (/** @type {string} */ text, /** @type {any} */ params) =>
  params ? text.replace(/\{\s*(\w+)\s*\}/g, (_, name) => String(params[name] ?? '')) : text

/** 目前語系是否有這個字串（只看目前語系，不看備用語系） */
export const te = (/** @type {string} */ key) => find(active.value, key) !== undefined

/**
 * 取翻譯；目前語系沒有時用備用語系，都沒有就回傳 key。
 * 參數：t('home.records', { count: 3 }) 會填入 {count}。
 */
export function t(/** @type {string} */ key, /** @type {any} */ params) {
  const text = find(active.value, key) ?? find(DEFAULT_LOCALE, key) ?? key
  return fill(text, params)
}

/** 只有某個功能用到的翻譯；沒有的 key 用全站翻譯 @param {Record<string, any>} messages */
export const localText = (messages) => {
  const look = (/** @type {string} */ name, /** @type {string} */ key) => {
    const value = key.split('.').reduce((node, part) => node?.[part], messages[name])
    return typeof value === 'string' ? value : undefined
  }
  return (/** @type {string} */ key, /** @type {any} */ params) => {
    const text = look(active.value, key) ?? look(DEFAULT_LOCALE, key)
    return text === undefined ? t(key, params) : fill(text, params)
  }
}

export function currentLocale() {
  return active.value
}

/**
 * 套用語系：畫面文字與 <html lang> 同步更新，並記在 localStorage。
 * 不重新整理頁面，也不碰任何金額或貨幣設定。
 * @param {unknown} locale
 * @param {{ persist?: boolean }} [options]
 */
export function applyLocale(locale, { persist = true } = {}) {
  const next = normalizeLocale(locale) ?? DEFAULT_LOCALE
  active.value = next
  if (typeof document !== 'undefined') document.documentElement.lang = next
  if (persist) {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next)
    } catch {
      // 私密模式等情況寫不進去，仍可在本次瀏覽使用
    }
  }
  return next
}

// 初始化：不寫入 localStorage，讓「第一次進站依瀏覽器語言」在使用者選擇前持續有效
applyLocale(initialLocale, { persist: false })
