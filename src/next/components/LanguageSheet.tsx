import { LOCALE_OPTIONS } from '../../domain/locale.js'
import { changeLocale } from '../../services/localePreference.js'
import { useI18n } from '../i18n'
import { closeSheet } from '../router'
import { showToast } from '../toast'
import { Glyph } from './Glyph'
import { Sheet } from './Sheet'

export function LanguageSheet() {
  const { t, locale } = useI18n()
  async function select(value: string) {
    void closeSheet()
    if (value === locale) return
    try {
      await changeLocale(value)
    } catch {
      // 畫面已換語言，只是沒存到帳號
      showToast(t('language.syncFailed'))
    }
  }
  return (
    <Sheet name="language" title={t('language.choose')}>
      <p className="et-note">{t('language.hint')}</p>
      {LOCALE_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className="et-row"
          lang={option.value}
          data-locale={option.value}
          aria-pressed={option.value === locale}
          onClick={() => void select(option.value)}
        >
          <span>{option.label}</span>
          <span>{option.value === locale && <Glyph name="check" size={18} />}</span>
        </button>
      ))}
    </Sheet>
  )
}
