/** iOS 的鍵盤會蓋住固定在底部的面板；算出高度給 CSS 使用（和 Vue 版 product.js 相同）。 */
export function trackKeyboard() {
  const visual = window.visualViewport
  if (!visual) return () => {}
  const adjust = () => {
    const root = document.documentElement
    const active = document.activeElement
    const inset = Math.max(0, window.innerHeight - visual.height - visual.offsetTop)
    const typing = active?.matches('input, textarea, [contenteditable=true]')
    const open = Boolean(typing && visual.scale === 1 && inset > 100)
    root.classList.toggle('et-keyboard', open)
    root.style.setProperty('--keyboard-inset', `${open ? inset : 0}px`)
    if (open && active!.getBoundingClientRect().bottom > visual.height + visual.offsetTop - 8)
      active!.scrollIntoView({ block: 'center', behavior: 'instant' })
  }
  const later = () => requestAnimationFrame(adjust)
  visual.addEventListener('resize', adjust)
  window.addEventListener('focusin', adjust)
  window.addEventListener('focusout', later)
  return () => {
    visual.removeEventListener('resize', adjust)
    window.removeEventListener('focusin', adjust)
    window.removeEventListener('focusout', later)
  }
}
