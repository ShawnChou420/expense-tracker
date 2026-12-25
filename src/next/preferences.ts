import type { Ref } from 'vue'
import type { Journey } from '../domain/lifeJourney.js'
import * as preferences from '../services/lifePreferences.js'

// 服務是沒有型別標註的 JS（初值 null 會被推斷成永遠是 null），這裡補上實際型別。
type Catalog = {
  revision: number
  defaultId: string
  items: Array<{ id: string; published: boolean }>
}
export const catalog = preferences.catalog as Readonly<Ref<Catalog>>
export const personalTheme = preferences.personalTheme as Readonly<Ref<string | null>>
export const themeId = preferences.themeId as Readonly<Ref<string>>
export const journey = preferences.journey as Readonly<Ref<Journey | null>>
export const today = preferences.today as Readonly<Ref<string>>
export const timeZone = preferences.timeZone as Readonly<Ref<string>>
