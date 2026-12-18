// Yerel DOORS eşlemesi: salt okunur; dış sistem çağrısı veya dış bağlantı üretmez.
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { listDoorsIdentities } from '../../services/integrationService.js'

export default function DoorsIdentity({ projectId, entityId, enabled = true }) {
  const { t } = useLang()
  const scope = enabled && projectId && entityId ? `${projectId}:${entityId}` : ''
  const [state, setState] = useState({ scope: '', rows: [], error: false })
  useEffect(() => {
    if (!scope) return undefined
    let cancelled = false
    listDoorsIdentities(projectId, 'requirement', [entityId])
      .then((result) => {
        if (!cancelled)
          setState({
            scope,
            rows: (result?.data || []).filter((row) => row.entityId === entityId),
            error: false,
          })
      })
      .catch((error) => {
        if (!cancelled) setState({ scope, rows: [], error: ![403, 404].includes(error?.status) })
      })
    return () => {
      cancelled = true
    }
  }, [scope, projectId, entityId])
  if (!scope || state.scope !== scope || (!state.rows.length && !state.error)) return null
  if (state.error)
    return (
      <p role="status" className="mb-3 text-xs text-ui-text-3">
        {t('int.doors.identity.error')}
      </p>
    )
  return (
    <section
      data-testid="doors-identity"
      aria-label={t('int.doors.identity.title')}
      className="mb-4 rounded border border-ui-line bg-ui-surface-2 p-3 text-xs"
    >
      <h3 className="mb-2 font-semibold">{t('int.doors.identity.title')}</h3>
      {state.rows.map((row, i) => (
        <dl
          key={`${row.module}:${row.absoluteNumber}:${row.profileId}:${i}`}
          className="mb-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 last:mb-0"
        >
          <dt>{t('int.doors.identity.module')}</dt>
          <dd className="break-all">{row.module || '—'}</dd>
          <dt>{t('int.doors.identity.number')}</dt>
          <dd className="break-all font-mono">{row.absoluteNumber || '—'}</dd>
          <dt>{t('int.doors.identity.object')}</dt>
          <dd className="break-all font-mono">{row.specObjectId || '—'}</dd>
        </dl>
      ))}
    </section>
  )
}
