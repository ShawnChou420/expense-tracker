import { useI18n } from '../i18n'
import { openCurrent } from '../currentVersion'
import { Glyph } from './Glyph'
import type { GlyphName } from './glyphShapes'
import { Sheet } from './Sheet'

const ACTIONS: Array<[word: string, icon: GlyphName, view: string]> = [
  ['expense', 'expense', 'expenses'],
  ['income', 'income', 'finances'],
  ['shift', 'work', 'payroll'],
  ['diary', 'diary', 'diary'],
  ['trip', 'pin', 'trips'],
  ['report', 'goal', 'goals'],
]

export function AddSheet() {
  const { w } = useI18n()
  return (
    <Sheet name="add" title={w('add')}>
      <div className="et-stack">
        <p className="et-note">{w('addNote')}</p>
        <div className="et-pop-grid">
          {ACTIONS.map(([word, icon, view]) => (
            <button key={word} type="button" data-add={word} onClick={() => openCurrent(view)}>
              <Glyph name={icon} />
              {w(word)}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
