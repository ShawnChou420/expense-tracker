import { component, cx } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Field } from '../ui/index.js'
import { parseTimeInput } from '../domain/timeInput.js'
import './TimeTextField.scoped.css'

export const TimeTextField = component(
  (props, { emit }) => {
    // 可以直接打字的時間欄位：失焦或按 Enter 時整理成 HH:MM；右邊時鐘圖示才打開滾輪。

    const draft = ref(props.modelValue)

    // 外部改了時間（滾輪、微調、換日期、套用班別）就同步顯示
    watch(
      () => props.modelValue,
      (value) => {
        draft.value = value
      },
    )

    const parsed = computed(() => parseTimeInput(draft.value))
    const hasText = computed(() => draft.value.trim() !== '')
    const invalid = computed(() => hasText.value && !parsed.value)
    watch(invalid, (value) => emit('update:invalid', value), { immediate: true })

    const hint = computed(() => {
      if (invalid.value) return { error: true, text: '請輸入像 17:00 的時間' }
      if (parsed.value && parsed.value !== draft.value)
        return { error: false, text: `→ ${parsed.value}` }
      return null
    })

    function commit() {
      if (!hasText.value) {
        if (props.modelValue) emit('update:modelValue', '')
        return
      }
      // 無效的內容留在欄位上並顯示錯誤，不改動原本的時間；儲存時會被擋下
      if (!parsed.value) return
      draft.value = parsed.value
      if (parsed.value !== props.modelValue) emit('update:modelValue', parsed.value)
    }

    function onKeypress(event) {
      if (event.key === 'Enter') event.target.blur()
    }

    return () => (
      <div className="time-text-field">
        <Field
          modelValue={draft.value}
          onUpdateModelValue={(value) => {
            draft.value = value
          }}
          label={props.label}
          placeholder="例如 17:00"
          inputAlign="right"
          inputmode="numeric"
          maxlength="5"
          autocomplete="off"
          enterkeyhint="done"
          error={Boolean(hint.value?.error)}
          rightIcon="clock-o"
          onBlur={commit}
          onKeypress={onKeypress}
          onClickRightIcon={() => emit('open-picker')}
        />
        {Boolean(hint.value) && (
          <p
            role={hint.value.error ? 'alert' : undefined}
            className={cx('time-text-field__hint', { 'is-error': hint.value.error })}
          >
            {hint.value.text}
          </p>
        )}
      </div>
    )
  },
  { name: 'TimeTextField', props: { modelValue: '', label: undefined } },
)
