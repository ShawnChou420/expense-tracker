import { createHash } from 'node:crypto'
import postcss from 'postcss'
import { parseAst } from 'vite'

/*
 * 元件專屬樣式：Card.scoped.css 只影響匯入它的 Card.jsx，不會改到其他頁面。
 *
 * 做法：Card.jsx 裡的每個元素加上 data-s-xxxx，樣式的選擇器也加上同一個標記。
 * 要改到子元件內部時，用 :deep(.van-icon) 包住那一段選擇器；整個選擇器都不限範圍時用 :global(.x)。
 */
const STYLE = /import\s+['"]\.\/([\w-]+)\.scoped\.css['"]/
const mark = (path) =>
  'data-s-' + createHash('sha256').update(path.split('/src/').pop()).digest('hex').slice(0, 6)

/** 依最外層的字元切開，括號與引號裡的不算 */
function split(text, test) {
  const parts = ['']
  let depth = 0
  let quote = ''
  for (const char of text) {
    if (quote) quote = char === quote ? '' : quote
    else if (char === '"' || char === "'") quote = char
    else if ('(['.includes(char)) depth++
    else if (')]'.includes(char)) depth--
    if (!depth && !quote && test(char)) parts.push('')
    else parts[parts.length - 1] += char
  }
  return parts
}

/** 加在最後一段選擇器、偽類之前：.a .b:hover → .a .b[data-s]:hover；有 :deep() 時加在它前一段 */
export function scopeSelector(selector, attribute) {
  const everywhere = /^:global\((.*)\)$/.exec(selector)
  if (everywhere) return everywhere[1]
  const tag = `[${attribute}]`
  const deep = selector.indexOf(':deep(')
  if (deep >= 0) {
    const before = selector.slice(0, deep).trimEnd()
    let end = deep + 6
    for (let depth = 1; depth && end < selector.length; end++)
      depth += { '(': 1, ')': -1 }[selector[end]] ?? 0
    const rest = selector.slice(deep + 6, end - 1) + selector.slice(end)
    const combined = /[>+~]$/.exec(before)
    const head = combined ? before.slice(0, -1).trimEnd() : before
    return (
      (head ? scopeSelector(head, attribute) : tag) + (combined ? ` ${combined[0]} ` : ' ') + rest
    )
  }
  const last = split(selector, (char) => /[\s>+~]/.test(char)).at(-1)
  const start = selector.length - last.length
  const pseudo = split(last, (char) => char === ':')[0].length
  return selector.slice(0, start + pseudo) + tag + selector.slice(start + pseudo)
}

export function scopeCss(css, attribute) {
  const root = postcss.parse(css)
  root.walkRules((rule) => {
    if (/keyframes$/.test(rule.parent?.name ?? '')) return
    rule.selectors = rule.selectors.map((selector) => scopeSelector(selector.trim(), attribute))
  })
  return root.toString()
}

export function scopeJsx(code, attribute) {
  const places = []
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(visit)
    if (node.type === 'JSXOpeningElement' && node.name.name !== 'Fragment')
      places.push(node.name.end)
    for (const key of Object.keys(node)) if (key !== 'parent') visit(node[key])
  }
  visit(parseAst(code, { lang: 'jsx' }).body)
  let output = code
  for (const at of places.sort((a, b) => b - a))
    output = `${output.slice(0, at)} ${attribute}=""${output.slice(at)}`
  return output
}

/** @returns {import('vite').Plugin} */
export const scopedCss = () => ({
  name: 'scoped-css',
  enforce: 'pre',
  transform(code, id) {
    const path = id.split('?')[0]
    if (path.endsWith('.scoped.css')) return { code: scopeCss(code, mark(path)), map: null }
    if (!path.endsWith('.jsx')) return
    const style = STYLE.exec(code)
    if (style)
      return {
        code: scopeJsx(code, mark(path.replace(/[^/]+$/, `${style[1]}.scoped.css`))),
        map: null,
      }
  },
})
