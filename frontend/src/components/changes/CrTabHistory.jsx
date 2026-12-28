// ============================================================================
//  CrTabHistory.jsx — "Geçmiş": talep olayları (durum geçişleri, kapsam, karar, uygulanan öğe) zaman
//  sırasıyla; gerekçeler ve yapan kişi görünür.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, EmptyState } from '../ui/index.js'
import { formatDateTime } from '../../utils/format.js'

function AddedTargets({ event, targets = [] }) {
  if (event.action !== 'targets_added') return null
  const { targetIds, codes } = event.data || {}
  const added = targets.filter((target) => {
    if (target.visible !== true || target.hidden) return false
    if (Array.isArray(targetIds)) return targetIds.includes(target.id)
    // Legacy inserts share the event's transaction timestamp. A document
    // code alone cannot identify a section, especially after removal.
    return (
      Array.isArray(codes) &&
      codes.includes(target.code) &&
      target.createdAt &&
      target.createdAt === event.createdAt
    )
  })
  if (!added.length) return null
  return (
    <ul className="mt-1 space-y-1 text-[13px] text-ui-text-2">
      {added.map((target) => (
        <li key={target.id} className="[overflow-wrap:anywhere]">
          <strong>{target.code}</strong>
          {target.title && <> · {target.title}</>}
        </li>
      ))}
    </ul>
  )
}

export default function CrTabHistory({ cr }) {
  const { t } = useLang()
  const events = [...(cr.events || [])].reverse()
  if (events.length === 0) return <EmptyState title={t('cr.history.empty')} />
  return (
    <ol
      className="divide-y divide-ui-line overflow-hidden rounded-xl border border-ui-line bg-ui-surface shadow-e1"
      data-testid="cr-history"
    >
      {events.map((e) => (
        <li key={e.id} data-testid={`cr-event-${e.id}`} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-semibold text-ui-text">
              {t(`cr.event.${e.action}`) === `cr.event.${e.action}`
                ? e.action
                : t(`cr.event.${e.action}`)}
            </span>
            {e.fromStatus && e.toStatus && (
              <span className="text-ui-text-2">
                {t(`cr.status.${e.fromStatus}`)} → {t(`cr.status.${e.toStatus}`)}
              </span>
            )}
            {e.data?.automatic && <Badge tone="info">{t('cr.event.automatic')}</Badge>}
            <span className="ml-auto text-xs text-ui-text-2">
              {e.actorName} · {formatDateTime(e.createdAt)}
            </span>
          </div>
          <AddedTargets event={e} targets={cr.targets} />
          {e.reason && (
            <p className="mt-1 whitespace-pre-line text-[13px] text-ui-text-2">{e.reason}</p>
          )}
        </li>
      ))}
    </ol>
  )
}
