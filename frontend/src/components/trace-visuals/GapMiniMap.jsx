// ============================================================================
//  GapMiniMap.jsx — 19 kapsam boşluğu mini haritası: her madde küçük bir kare; boşluklu olanlar
//  kırmızı noktayla işaretlidir (ve nokta içinde "×" vardır; renk tek başına değil).
//  Kullanım: <GapMiniMap items={[{ id, label, gap:true|false }]} onPick={(item)=>…} />
// ============================================================================
import { useTv } from './traceVisualUtils.js'

export default function GapMiniMap({ items = [], onPick, columns = 20, className = '' }) {
  const t = useTv()
  const gaps = items.filter((i) => i.gap).length
  return (
    <div className={className} data-testid="tv-gapmap">
      <div
        role="group"
        aria-label={t('tv.gapmap.label')}
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `repeat(${columns}, 12px)` }}
      >
        {items.map((it) => {
          const label = it.gap ? t('tv.gapmap.dot', { label: it.label }) : it.label
          const cell = (
            <span
              className={`flex h-3 w-3 items-center justify-center rounded-sm text-[9px] font-bold leading-none ${
                it.gap ? 'bg-ui-err text-ui-surface' : 'bg-ui-surface-2'
              }`}
              data-gap={it.gap ? 'true' : 'false'}
            >
              {it.gap ? <span aria-hidden="true">×</span> : null}
            </span>
          )
          return onPick ? (
            <button
              type="button"
              key={it.id}
              title={label}
              aria-label={label}
              onClick={() => onPick(it)}
              className="p-0"
              data-testid={`tv-gap-${it.id}`}
            >
              {cell}
            </button>
          ) : (
            <span
              key={it.id}
              title={label}
              role="img"
              aria-label={label}
              data-testid={`tv-gap-${it.id}`}
            >
              {cell}
            </span>
          )
        })}
      </div>
      <p className="mt-1 text-[11px] text-ui-text-3" data-testid="tv-gapmap-summary">
        {gaps ? t('tv.gapmap.summary', { gaps, total: items.length }) : t('tv.gapmap.none')}
      </p>
    </div>
  )
}
