// ============================================================================
//  CrTabHistory.jsx — "Geçmiş": talep olayları (durum geçişleri, kapsam, karar, uygulanan öğe) zaman
//  sırasıyla; gerekçeler ve yapan kişi görünür.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, EmptyState } from '../ui/index.js'
import { formatDateTime } from '../../utils/format.js'

export default function CrTabHistory({ cr }) {
  const { t } = useLang()
  const events = [...(cr.events || [])].reverse()
  if (events.length === 0) return <EmptyState title={t('cr.history.empty')} />
  return (
    <ol className="max-w-3xl space-y-2" data-testid="cr-history">
      {events.map((e) => (
        <li
          key={e.id}
          data-testid={`cr-event-${e.id}`}
          className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-semibold text-ui-text">
              {t(`cr.event.${e.action}`) === `cr.event.${e.action}`
                ? e.action
                : t(`cr.event.${e.action}`)}
            </span>
            {e.fromStatus && e.toStatus && (
              <span className="text-xs text-ui-text-3">
                {t(`cr.status.${e.fromStatus}`)} → {t(`cr.status.${e.toStatus}`)}
              </span>
            )}
            {e.data?.automatic && <Badge tone="info">{t('cr.event.automatic')}</Badge>}
            <span className="ml-auto text-xs text-ui-text-3">
              {e.actorName} · {formatDateTime(e.createdAt)}
            </span>
          </div>
          {e.reason && (
            <p className="mt-1 whitespace-pre-line text-[12px] text-ui-text-2">{e.reason}</p>
          )}
        </li>
      ))}
    </ol>
  )
}
