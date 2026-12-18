// ============================================================================
//  NewLinkLine.jsx — 16 bağ oluşturulunca kısa çizgi çizme animasyonu (gx-draw).
//  Kullanım: <NewLinkLine from="TİD-1" to="SGD-4" width={160} /> — çizgi soldan sağa çizilir,
//  altında metin ("Yeni bağ: …") durur. `key` değiştirilerek yeniden oynatılır.
// ============================================================================
import { useTv } from './traceVisualUtils.js'

export default function NewLinkLine({ from, to, width = 160, state = 'covered', className = '' }) {
  const t = useTv()
  const text = t('tv.newlink', { from, to })
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 text-[12px] text-ui-text-2 ${className}`}
    >
      <svg width={width} height="10" aria-hidden="true">
        <line
          x1="2"
          y1="5"
          x2={width - 2}
          y2="5"
          pathLength="100"
          strokeWidth="2.5"
          strokeLinecap="round"
          stroke={`rgb(var(--ui-${state === 'gap' ? 'err' : state === 'covered' ? 'ok' : 'warn'}))`}
          className="gx-draw"
          style={{ '--gx-len': 100 }}
          data-testid="tv-newlink-line"
        />
      </svg>
      <span>{text}</span>
    </span>
  )
}
