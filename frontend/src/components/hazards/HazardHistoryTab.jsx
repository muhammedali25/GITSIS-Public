// ============================================================================
//  HazardHistoryTab.jsx — Tehlike paneli › Geçmiş: tehlikenin denetim izi (GET /audit?entityType=hazard&entityId=).
//  Kim, ne zaman, ne yaptı ve gerekçe; salt okunur.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import * as hs from '../../services/hazardService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import { actionLabel, auditText } from '../../utils/serverText.js'

export default function HazardHistoryTab({ hazardId, projectId, version }) {
  const { t, lang } = useLang()
  const [state, setState] = useState({ loading: true, rows: [], error: '' })
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    hs.listHazardAudit(projectId, hazardId)
      .then((rows) => alive && setState({ loading: false, rows, error: '' }))
      .catch(
        (err) =>
          alive &&
          setState({ loading: false, rows: [], error: errorText(err, t, t('hz.hist.error')) }),
      )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, hazardId, version])
  if (state.loading) return <p className="text-[13px] text-ui-text-3">{t('app.loading')}</p>
  if (state.error)
    return (
      <p role="alert" className="text-[13px] text-ui-err" data-testid="hazard-history-error">
        {state.error}
      </p>
    )
  if (!state.rows.length)
    return (
      <p className="text-[13px] text-ui-text-3" data-testid="hazard-history-empty">
        {t('hz.hist.empty')}
      </p>
    )
  return (
    <ol className="space-y-2" data-testid="hazard-history">
      {state.rows.map((r) => (
        <li
          key={r.id}
          className="rounded-md border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
          data-action={r.action}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-ui-surface-3 px-1.5 text-[11px] font-bold text-ui-text-2">
              {actionLabel(r.action, t)}
            </span>
            <span className="text-ui-text">{auditText(r.message, t, lang)}</span>
          </div>
          {r.reason && (
            <p className="mt-0.5 text-[12px] text-ui-text-2">
              <span className="font-semibold">{t('hz.hist.reason')}: </span>
              {r.reason}
            </p>
          )}
          <p className="mt-0.5 text-[11px] text-ui-text-3">
            {r.actorName || r.actorUsername || '—'} · {formatDateTime(r.createdAt)}
          </p>
        </li>
      ))}
    </ol>
  )
}
