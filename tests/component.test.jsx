// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Entry, bind, component, onMounted, onUnmounted, toNumber } from '../src/lib/component.js'
import { nextTick, ref, watch } from '../src/lib/state.js'
import { Cell, Collapse, CollapseItem, Field, Popup, Radio, RadioGroup } from '../src/ui/index.js'

let box
let root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => {
  await act(() => root.unmount())
  box.remove()
})
const show = (element) => act(() => root.render(element))
const change = (work) =>
  act(async () => {
    await work()
    await nextTick()
  })
function type(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('component', () => {
  it('setup 只跑一次；狀態與外層傳入的值改變都會重畫', async () => {
    const setup = vi.fn()
    const count = ref(1)
    const Counter = component(
      (props) => {
        setup()
        return () => <p>{`${props.label} ${count.value}`}</p>
      },
      { name: 'Counter', props: { label: 'A' } },
    )
    await show(<Counter className="extra" data-testid="x" />)
    expect(box.innerHTML).toBe('<p class="extra" data-testid="x">A 1</p>')
    await change(() => count.value++)
    expect(box.textContent).toBe('A 2')
    await show(<Counter label="B" />)
    expect(box.textContent).toBe('B 2')
    expect(setup).toHaveBeenCalledTimes(1)
  })

  it('emit、expose、掛載與移除；移除後 watch 停止', async () => {
    const log = []
    const source = ref(0)
    const child = ref(null)
    const Child = component((_, { emit, expose }) => {
      expose({ add: (n) => n + 1, latest: source })
      watch(source, (value) => log.push(value))
      onMounted(() => log.push('in'))
      onUnmounted(() => log.push('out'))
      return () => <button onClick={() => emit('update:show', false)}>x</button>
    })
    const onUpdateShow = vi.fn()
    await show(<Child ref={bind(child)} onUpdateShow={onUpdateShow} />)
    expect(child.value.add(1)).toBe(2)
    // 公開的狀態直接是值，不是包著 .value 的物件
    expect(child.value.latest).toBe(0)
    await act(() => box.querySelector('button').click())
    expect(onUpdateShow).toHaveBeenCalledWith(false)
    await change(() => (source.value = 5))
    await show(null)
    await change(() => (source.value = 6))
    expect(log).toEqual(['in', 5, 'out'])
    expect(child.value).toBe(null)
  })

  it('一次改多個狀態只重畫一次，nextTick 時畫面已更新', async () => {
    const draw = vi.fn()
    const a = ref(1)
    const b = ref(1)
    const Sum = component(() => () => {
      draw()
      return <p>{a.value + b.value}</p>
    })
    await show(<Sum />)
    draw.mockClear()
    await change(async () => {
      a.value = 2
      b.value = 3
      await nextTick()
      expect(box.textContent).toBe('5')
    })
    expect(draw).toHaveBeenCalledTimes(1)
  })
})

describe('基礎元件', () => {
  it('插槽與群組裡讀到的狀態改變時會重畫', async () => {
    const unit = ref('AUD')
    const open = ref('')
    const choice = ref('a')
    const Page = component(() => () => (
      <>
        <Cell slots={{ value: () => <b id="unit">{unit.value}</b> }} />
        <Field slots={{ extra: () => <i id="extra">{unit.value}</i> }} />
        <Collapse accordion modelValue="" onUpdateModelValue={() => {}}>
          {(outer) => (
            <CollapseItem group={{ ...outer, isOpen: () => true }} name="outer" title="班表">
              <Collapse
                accordion
                modelValue={open.value}
                onUpdateModelValue={(name) => (open.value = name)}
              >
                {(group) => (
                  <CollapseItem group={group} name={7} title="11 月 10 日">
                    <p id="detail">8 小時</p>
                  </CollapseItem>
                )}
              </Collapse>
            </CollapseItem>
          )}
        </Collapse>
        <RadioGroup
          modelValue={choice.value}
          onUpdateModelValue={(value) => (choice.value = value)}
        >
          {(group) =>
            ['a', 'b'].map((name) => (
              <Radio key={name} name={name} group={group} data-name={name} />
            ))
          }
        </RadioGroup>
      </>
    ))
    await show(<Page />)
    await change(() => (unit.value = 'TWD'))
    expect(box.querySelector('#unit').textContent).toBe('TWD')
    expect(box.querySelector('#extra').textContent).toBe('TWD')
    expect(box.querySelector('#detail')).toBe(null)
    await change(() => box.querySelectorAll('.van-collapse-item__title')[1].click())
    expect(box.querySelector('#detail')).not.toBe(null)
    await change(() => box.querySelector('[data-name=b]').click())
    expect(box.querySelector('[data-name=b]').getAttribute('aria-checked')).toBe('true')
    expect(box.querySelector('[data-name=a]').getAttribute('aria-checked')).toBe('false')
  })

  it('金額欄位只留數字與一個小數點', async () => {
    const amount = ref('')
    const Page = component(() => () => (
      <Field
        type="number"
        modelValue={amount.value}
        onUpdateModelValue={(value) => (amount.value = value)}
      />
    ))
    await show(<Page />)
    await change(() => type(box.querySelector('input'), 'A$12.3.4'))
    expect(amount.value).toBe('12.34')
  })

  it('Entry 轉換內容但不打斷輸入', async () => {
    const hours = ref(0)
    const Page = component(() => () => (
      <Entry value={hours.value} read={toNumber} onValue={(value) => (hours.value = value)} />
    ))
    await show(<Page />)
    const input = box.querySelector('input')
    await change(() => type(input, '1.'))
    expect([hours.value, input.value]).toEqual([1, '1.'])
    await change(() => type(input, '1.5'))
    expect([hours.value, input.value]).toEqual([1.5, '1.5'])
  })

  it('彈窗：關閉前可擋下，彈窗內的點擊不會觸發外層', async () => {
    const visible = ref(true)
    let allow = false
    const outside = vi.fn()
    const Page = component(() => () => (
      <div onClick={outside}>
        <Popup
          teleport="body"
          show={visible.value}
          duration={0}
          beforeClose={() => allow}
          onUpdateShow={(value) => (visible.value = value)}
        >
          <p id="inside">內容</p>
        </Popup>
      </div>
    ))
    await show(<Page />)
    await change(() => document.querySelector('#inside').click())
    expect(outside).not.toHaveBeenCalled()
    await change(() => document.querySelector('.van-overlay').click())
    expect(visible.value).toBe(true)
    allow = true
    await change(() => document.querySelector('.van-overlay').click())
    expect(visible.value).toBe(false)
  })
})
