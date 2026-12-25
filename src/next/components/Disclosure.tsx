import { useId, type ReactNode } from 'react'
import { Glyph } from './Glyph'
import type { GlyphName } from './glyphShapes'

type Props = {
  name: string
  title: string
  icon?: GlyphName
  /** 收合時顯示在標題下方 */
  summary?: ReactNode
  /** 標題右側的按鈕 */
  action?: ReactNode
  className?: string
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}

/** 今日頁可收合的卡片。收合時保留內容，輸入到一半的文字不會不見。 */
export function Disclosure(props: Props) {
  const { name, title, icon, summary, action, className = '', expanded, onToggle, children } = props
  const panel = useId()
  return (
    <section
      className={`et-section today-card next-card ${className}`}
      data-today={name}
      data-closed={!expanded}
    >
      <div className="card-heading">
        <h2>
          <button type="button" aria-expanded={expanded} aria-controls={panel} onClick={onToggle}>
            {icon && (
              <span className="card-symbol">
                <Glyph name={icon} size={22} />
              </span>
            )}
            <span className="card-copy">
              <span>{title}</span>
              {!expanded && summary && <small>{summary}</small>}
            </span>
            <span className="chevron">
              <Glyph name="right" size={18} />
            </span>
          </button>
        </h2>
        {action}
      </div>
      <div id={panel} className="card-panel" hidden={!expanded}>
        {children}
      </div>
    </section>
  )
}
