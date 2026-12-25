import { describe, expect, it } from 'vitest'
import { scopeCss, scopeJsx, scopeSelector } from '../scripts/scopedCss.mjs'

describe('元件專屬樣式', () => {
  it.each([
    ['.card', '.card[x]'],
    ['.card .title', '.card .title[x]'],
    ['.card > button:hover', '.card > button[x]:hover'],
    ['.card::before', '.card[x]::before'],
    ['.row:not(.is-open):last-child', '.row[x]:not(.is-open):last-child'],
    ['input[type="radio"]', 'input[type="radio"][x]'],
    [':deep(.van-cell)', '[x] .van-cell'],
    ['.card :deep(.van-cell__title span)', '.card[x] .van-cell__title span'],
    ['.card:hover :deep(.van-icon)::before', '.card[x]:hover .van-icon::before'],
    ['.card > :deep(.van-icon)', '.card[x] > .van-icon'],
    [':global(.sheet.van-popup--bottom)', '.sheet.van-popup--bottom'],
  ])('%s', (selector, expected) => {
    expect(scopeSelector(selector, 'x')).toBe(expected)
  })

  it('多個選擇器與 @media 都處理，@keyframes 不動', () => {
    const css = scopeCss(
      '@media (width < 400px){.a,.b{color:red}}@keyframes spin{to{rotate:1turn}}',
      'x',
    )
    expect(css).toContain('.a[x],.b[x]')
    expect(css).toContain('to{rotate:1turn}')
  })

  it('每個元素與元件都加上標記，Fragment 除外', () => {
    const code = scopeJsx(
      'const a = <Fragment key="1"><p>{b && <Card title="a > b" />}</p></Fragment>',
      'data-s',
    )
    expect(code).toBe(
      'const a = <Fragment key="1"><p data-s="">{b && <Card data-s="" title="a > b" />}</p></Fragment>',
    )
  })
})
