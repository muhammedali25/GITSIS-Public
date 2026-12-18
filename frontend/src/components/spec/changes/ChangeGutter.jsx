// ============================================================================
//  ChangeGutter.jsx — Bloğun solundaki ayrılmış değişiklik oluğu. Oluk HER blokta vardır ve
//  mutlak konumludur (çizgi belirince hiçbir şey kaymaz); değişiklik varsa içinde kişi renginde
//  ince çizgi çizilir (bekleyen: kesikli). Üzerine gelince / odakta "Kim · ne zaman".
// ============================================================================
import { useLang } from '../../../context/LanguageContext.jsx'
import { formatDateTime } from '../../../utils/format.js'
import '../../../styles/motion-changes.css'

export const GUTTER_CLASS =
  'tc-gutter pointer-events-none absolute inset-y-0 -left-5 w-6 sm:-left-6'

export default function ChangeGutter({ bar, nodeId, onActivate }) {
  const { t } = useLang()
  const label = bar
    ? t(bar.pending ? 'bd.bar.pending' : 'bd.bar.changed', {
        who: bar.who || '—',
        at: bar.at ? formatDateTime(bar.at) : '—',
      })
    : ''
  return (
    <span className={GUTTER_CLASS} data-testid={`change-gutter-${nodeId}`}>
      {bar && (
        <button
          type="button"
          className={`tc-bar tc-c${bar.color} pointer-events-auto`}
          data-pending={bar.pending ? 'true' : 'false'}
          data-tc-tip={label}
          aria-label={label}
          data-testid={`change-bar-${nodeId}`}
          onClick={(e) => {
            e.stopPropagation()
            onActivate?.(nodeId)
          }}
        />
      )}
    </span>
  )
}
