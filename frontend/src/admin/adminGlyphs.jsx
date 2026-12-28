// Yönetim satırlarının ek simgeleri. common/glyphs.jsx ile aynı dil: 24 birim, 1.8 çizgi, dolgusuz.
const glyph = (d) =>
  function Glyph({ size = 18, className = '' }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={d} />
      </svg>
    )
  }

const BOX = 'M4 4h16v4H4zM5.5 8v10.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V8'

export const IconUserPlus = glyph(
  'M13.7 7.5a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 0 1 7.4 0zM3.5 20a6.5 6.5 0 0 1 10-5.5M18 14v6M15 17h6',
)
export const IconArchive = glyph(`${BOX}M12 11v5.5M9.7 14.2l2.3 2.3 2.3-2.3`)
export const IconArchiveOut = glyph(`${BOX}M12 16.5V11M9.7 13.3l2.3-2.3 2.3 2.3`)
export const IconPower = glyph('M12 3.5v8M7.4 6.4a7.3 7.3 0 1 0 9.2 0')
export const IconPlug = glyph('M9 3.5v4M15 3.5v4M6.5 7.5h11v3.8a5.5 5.5 0 0 1-11 0zM12 16.8v3.7')
