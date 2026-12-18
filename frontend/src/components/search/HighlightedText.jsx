// ============================================================================
//  HighlightedText.jsx — Düz metin + vurgu aralıkları. Sunucu aralıkları [başlangıç, bitiş) verir;
//  metin ASLA HTML olarak yorumlanmaz (React metin düğümleri), vurgu <mark> ile yapılır.
// ============================================================================
import { segmentsOf } from '../../utils/searchUtils.js'

export default function HighlightedText({ text, ranges, className = '' }) {
  const segs = segmentsOf(text, ranges)
  return (
    <span className={className}>
      {segs.map((s, i) =>
        s.hit ? (
          <mark
            key={i}
            data-testid="search-hit"
            className="rounded-sm bg-ui-warn-bg px-0.5 font-semibold text-ui-text"
          >
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </span>
  )
}
