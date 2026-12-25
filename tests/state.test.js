import { describe, expect, it } from 'vitest'
import {
  computed,
  effectScope,
  isRef,
  nextTick,
  reactive,
  ref,
  unref,
  watch,
  watchEffect,
} from '../src/lib/state.js'

describe('共用狀態', () => {
  it('改內層欄位、陣列與整個內容都會重新計算', () => {
    const rows = ref([{ cents: 100 }])
    const total = computed(() => rows.value.reduce((sum, row) => sum + row.cents, 0))
    expect(total.value).toBe(100)
    rows.value[0].cents = 250
    expect(total.value).toBe(250)
    rows.value.push({ cents: 50 })
    expect(total.value).toBe(300)
    rows.value = []
    expect(total.value).toBe(0)
  })

  it('可寫入的 computed 會呼叫 set；唯讀的不能寫入', () => {
    const cents = ref(1250)
    const dollars = computed({
      get: () => cents.value / 100,
      set: (value) => (cents.value = value * 100),
    })
    dollars.value = 20
    expect(cents.value).toBe(2000)
    const fixed = computed(() => 1)
    expect(() => (fixed.value = 2)).toThrow()
  })

  it('unref 只取出狀態，其他值原樣回傳', () => {
    expect(isRef(ref(1))).toBe(true)
    expect(isRef(computed(() => 1))).toBe(true)
    expect(isRef({ value: 1 })).toBe(false)
    expect(isRef(null)).toBe(false)
    expect(unref(ref('a'))).toBe('a')
    expect(unref('b')).toBe('b')
  })

  it('同一段程式的多次修改只通知一次，並提供新舊值', async () => {
    const count = ref(1)
    const seen = []
    watch(count, (value, previous) => seen.push([value, previous]))
    count.value = 2
    count.value = 3
    expect(seen).toEqual([])
    await nextTick()
    expect(seen).toEqual([[3, 1]])
    count.value = 4
    count.value = 3
    await nextTick()
    expect(seen).toEqual([[3, 1]])
  })

  it('nextTick 可以用 await，也可以傳函式，都在通知之後執行', async () => {
    const log = []
    const count = ref(1)
    watch(count, () => log.push('watch'))
    count.value = 2
    const done = nextTick(() => log.push('callback'))
    expect(log).toEqual([])
    await done
    expect(log).toEqual(['watch', 'callback'])
  })

  it('immediate、sync、多個來源與深層監看', async () => {
    const form = reactive({ name: '', tags: ['a'] })
    const owner = ref('guest')
    const log = []
    watch(owner, (value) => log.push(value), { immediate: true, flush: 'sync' })
    owner.value = 'member'
    expect(log).toEqual(['guest', 'member'])
    const changes = []
    watch([() => form.name, owner], (next, before) => changes.push([next, before]))
    form.name = 'Farm'
    await nextTick()
    expect(changes).toEqual([
      [
        ['Farm', 'member'],
        ['', 'member'],
      ],
    ])
    let deep = 0
    watch(ref(form), () => deep++, { deep: true })
    form.tags.push('b')
    await nextTick()
    expect(deep).toBe(1)
  })

  it('下一次改變前先執行清理，停止後不再通知', async () => {
    const id = ref(1)
    const log = []
    const scope = effectScope()
    scope.run(() =>
      watch(id, (value, _, onCleanup) => {
        log.push(`load ${value}`)
        onCleanup(() => log.push(`cancel ${value}`))
      }),
    )
    id.value = 2
    await nextTick()
    id.value = 3
    await nextTick()
    scope.stop()
    id.value = 4
    await nextTick()
    expect(log).toEqual(['load 2', 'cancel 2', 'load 3', 'cancel 3'])
  })

  it('watchEffect 追蹤實際讀到的狀態', async () => {
    const on = ref(true)
    const name = ref('a')
    const seen = []
    watchEffect(() => seen.push(on.value ? name.value : 'off'))
    name.value = 'b'
    await nextTick()
    on.value = false
    await nextTick()
    name.value = 'c'
    await nextTick()
    expect(seen).toEqual(['a', 'b', 'off'])
  })
})
