// ============================================================================
//  ItemChangeRequests.jsx — Kayıt panelinde "Bağlı talepler" (12 §5.3 `/item-change-requests`):
//  bu öğeyi kapsayan talepler ve "bu öğe neden değişti" sürümleri; öğeden yeni talep açma bağı
//  (öğe hedef olarak ön dolu gelir).
// ============================================================================
import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { Badge, Button } from '../ui/index.js'
import { getItemChangeRequests } from '../../services/changeService.js'
import { projectPath } from '../../utils/routes.js'
import { StatusChip } from './CrBadges.jsx'

export default function ItemChangeRequests({ entityType, entityId }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const { can } = useSafeAuth()
  const navigate = useSafeNavigate()
  const [state, setState] = useState({ loaded: false, list: [], versions: [] })
  useEffect(() => {
    let alive = true
    if (!projectId || !entityId) return
    getItemChangeRequests(projectId, entityType, entityId)
      .then(
        (r) =>
          alive &&
          setState({ loaded: true, list: r.changeRequests || [], versions: r.versions || [] }),
      )
      .catch(() => alive && setState({ loaded: true, list: [], versions: [] }))
    return () => {
      alive = false
    }
  }, [projectId, entityType, entityId])
  const go = (q) => navigate?.(`${projectPath(projectId, 'change-requests')}?${q}`)
  const canRaise = Boolean(can('write') || can('manage_change_requests'))
  return (
    <section className="mb-4" data-testid="item-change-requests">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ui-text-3">
        <span aria-hidden="true">⇄</span>
        {t('ct.linked.title')}
        <span className="tabular-nums">({state.list.length})</span>
      </h3>
      {state.loaded && state.list.length === 0 && (
        <p className="px-1.5 text-[13px] text-ui-text-3">{t('ct.linked.none')}</p>
      )}
      <ul className="space-y-0.5">
        {state.list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => go(`cr=${encodeURIComponent(c.id)}`)}
              data-testid={`item-cr-${c.id}`}
              className="ui-focus flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] hover:bg-ui-surface-2"
            >
              <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">{c.code}</span>
              <span className="min-w-0 flex-1 truncate text-ui-text">{c.title}</span>
              <StatusChip status={c.status} />
              {c.target?.scopeExtension && <Badge tone="warn">{t('cr.targets.extension')}</Badge>}
            </button>
          </li>
        ))}
      </ul>
      {state.versions.length > 0 && (
        <p className="mt-1 px-1.5 text-[11px] text-ui-text-3" data-testid="item-cr-versions">
          {t('ct.linked.versions', {
            list: state.versions
              .filter((v) => v.changeRequestCode)
              .map((v) => `v${v.version} (${v.changeRequestCode})`)
              .join(', '),
          })}
        </p>
      )}
      {canRaise && navigate && (
        <Button
          size="sm"
          className="mt-2"
          onClick={() =>
            go(`new=1&targetType=${entityType}&targetId=${encodeURIComponent(entityId)}`)
          }
          data-testid="item-cr-raise"
        >
          {t('ct.linked.raise')}
        </Button>
      )}
    </section>
  )
}
