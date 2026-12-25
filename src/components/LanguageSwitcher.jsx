import { component } from '../lib/component.js'
import { computed, ref } from '../lib/state.js'
import { ActionSheet, Cell, Icon, showToast } from '../ui/index.js'
import { LOCALE_OPTIONS } from '../domain/locale.js'
import { changeLocale } from '../services/localePreference.js'
import { t, currentLocale } from '../i18n/index.js'
import './LanguageSwitcher.scoped.css'

export const LanguageSwitcher = component(
  (props) => {
    const open = ref(false)
    const currentLabel = computed(
      () =>
        LOCALE_OPTIONS.find((option) => option.value === currentLocale())?.label ?? currentLocale(),
    )
    const shortLabel = computed(
      () => ({ 'zh-TW': '中', 'en-AU': 'EN', ja: '日', ko: '한' })[currentLocale()] ?? 'EN',
    )
    const actions = computed(() =>
      LOCALE_OPTIONS.map((option) => ({
        name: option.label,
        value: option.value,
        color: option.value === currentLocale() ? 'var(--color-primary, #1268da)' : undefined,
        subname: option.value === currentLocale() ? '✓' : undefined,
      })),
    )

    async function select(action) {
      open.value = false
      if (action.value === currentLocale()) return
      try {
        await changeLocale(action.value)
      } catch {
        showToast(t('language.syncFailed'))
      }
    }

    return () => (
      <>
        {props.variant === 'cell' ? (
          <Cell
            title={t('language.label')}
            value={currentLabel.value}
            icon="globe-o"
            isLink
            onClick={() => {
              open.value = true
            }}
          />
        ) : (
          <button
            type="button"
            aria-label={`${t('language.label')}：${currentLabel.value}`}
            onClick={() => {
              open.value = true
            }}
            className="language-switcher"
          >
            <Icon name="globe-o" aria-hidden="true" />
            <span>{shortLabel.value}</span>
          </button>
        )}
        <ActionSheet
          show={open.value}
          onUpdateShow={(value) => {
            open.value = value
          }}
          title={t('language.choose')}
          actions={actions.value}
          cancelText={t('common.cancel')}
          closeOnClickAction
          teleport="body"
          onSelect={select}
        />
      </>
    )
  },
  { name: 'LanguageSwitcher', props: { variant: 'compact' } },
)
