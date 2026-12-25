import { retro, shapes, type GlyphName } from './glyphShapes'

export function Glyph({ name, size = 23 }: { name: GlyphName; size?: number }) {
  return (
    <svg
      className="et-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={shapes[name]} className={retro[name] ? 'et-standard' : undefined} />
      {retro[name] && <path className="et-pixel" d={retro[name]} />}
    </svg>
  )
}
