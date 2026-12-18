// ============================================================================
//  LinkEventLine.jsx — Bağ kur: son bağ olayının kısa animasyonu. 'created': çizgi soldan sağa çizilir
//  (NewLinkLine); 'removed': çizgi ortadan iki yana çözülür. `event` = linkEventOf çıktısı; `key`
//  değişince yeniden oynar. Metin her durumda yazılır (renk/hareket tek başına değil).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import NewLinkLine from '../trace-visuals/NewLinkLine.jsx'
import '../../styles/motion-trace.css'

export default function LinkEventLine({ event }) {
  const { t } = useLang()
  if (!event) return null
  if (event.kind === 'created') {
    return <NewLinkLine key={event.key} from={event.from} to={event.to} />
  }
  const W = 160
  const common = {
    y1: 5,
    y2: 5,
    strokeWidth: 2.5,
    strokeLinecap: 'round',
    stroke: 'rgb(var(--ui-err))',
  }
  return (
    <span
      key={event.key}
      role="status"
      data-testid="lw-event-removed"
      className="inline-flex items-center gap-2 text-[12px] text-ui-text-2"
    >
      <svg width={W} height="10" aria-hidden="true">
        <line
          {...common}
          x1="2"
          x2={W / 2 - 1}
          className="tm-dissolve-l"
          data-testid="lw-dissolve-l"
        />
        <line
          {...common}
          x1={W / 2 + 1}
          x2={W - 2}
          className="tm-dissolve-r"
          data-testid="lw-dissolve-r"
        />
      </svg>
      <span>{t('tm.link.removed', { from: event.from, to: event.to })}</span>
    </span>
  )
}
