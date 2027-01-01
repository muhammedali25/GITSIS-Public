// ============================================================================
//  ReferencesPanel.jsx — "Bu öğeye atıf yapanlar" (geri atıflar) ve öğenin kendi atıfları (14 §3,
//  §13.1 adım 6). `GET /references/:entityType/:id`. Metin içi atıf bir izlenebilirlik bağı DEĞİLDİR;
//  görünmeyen kaynaklar yalnız sayı olarak bildirilir (`redacted`).
// ============================================================================
import { useEffect, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { Badge } from '../ui/index.js'
import { getReferences } from '../../services/qualityService.js'
import { itemLocation } from '../impact/impactNav.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import { errorText } from '../../utils/errors.js'
import { useT } from './useT.js'

export function referenceHref(projectId, ref, app) {
  if (ref.sourceType === 'documentNode' || ref.targetType === 'documentNode') {
    const docId = ref.documentId
    return docId ? specDocumentPath(projectId, docId, { node: ref.id }) : null
  }
  if (ref.targetType === 'document') return specDocumentPath(projectId, ref.id)
  const kind = ref.sourceType || ref.targetType
  const loc = itemLocation(
    { id: ref.id, entityType: kind === 'testcase' ? 'testcase' : 'requirement' },
    app,
  )
  return loc ? `${projectPath(projectId, loc.page)}?${loc.search}` : null
}

function RefLink({ href, children, navigate }) {
  if (!href) return <span>{children}</span>
  return (
    <a
      href={href}
      onClick={(e) => {
        if (navigate) {
          e.preventDefault()
          navigate(href)
        }
      }}
      className="font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
    >
      {children}
    </a>
  )
}

export default function ReferencesPanel({ projectId, entityType, id, version }) {
  const t = useT()
  const app = useApp()
  const inRouter = useInRouterContext()
  const navigate = inRouter ? useNavigate() : null // eslint-disable-line react-hooks/rules-of-hooks
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    ;(async () => {
      setLoading(true)
      setError('')
      try {
        const r = await getReferences(projectId, entityType, id)
        if (alive) setData(r)
      } catch (e) {
        if (alive) setError(errorText(e, t, t('rich.refs.error')))
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [projectId, entityType, id, version, t])

  if (loading) return <p className="text-sm text-ui-text-3">{t('rte.loading')}</p>
  if (error)
    return (
      <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err">
        {error}
      </p>
    )
  const incoming = data?.incoming || []
  const outgoing = data?.outgoing?.references || []
  return (
    <div className="space-y-4" data-testid="references-panel">
      <section>
        <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ui-text-3">
          {t('rich.refs.incoming')} <span className="tabular-nums">({incoming.length})</span>
        </h3>
        {incoming.length === 0 && !data?.redacted ? (
          <p className="text-[13px] text-ui-text-3" data-testid="refs-none">
            {t('rich.refs.noneIncoming')}
          </p>
        ) : (
          <ul
            className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface"
            data-testid="refs-incoming"
          >
            {incoming.map((r) => (
              <li
                key={`${r.sourceType}-${r.id}-${r.field}`}
                className="flex flex-wrap items-baseline gap-2 px-3 py-1.5 text-[13px]"
              >
                <RefLink href={referenceHref(projectId, r, app)} navigate={navigate}>
                  {r.code}
                </RefLink>
                <span className="min-w-0 [overflow-wrap:anywhere] text-ui-text">{r.title}</span>
                <Badge tone="neutral">{t(`rich.refs.source.${r.sourceType}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
        {data?.redacted > 0 && (
          <p className="mt-1 text-xs text-ui-text-3" data-testid="refs-redacted">
            {t('rich.refs.redacted', { n: data.redacted })}
          </p>
        )}
      </section>
      <section>
        <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ui-text-3">
          {t('rich.refs.outgoing')} <span className="tabular-nums">({outgoing.length})</span>
        </h3>
        {outgoing.length === 0 && !data?.outgoing?.unavailable ? (
          <p className="text-[13px] text-ui-text-3">{t('rich.refs.noneOutgoing')}</p>
        ) : (
          <ul
            className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface"
            data-testid="refs-outgoing"
          >
            {outgoing.map((r) => (
              <li
                key={`${r.targetType}-${r.id}`}
                className="flex flex-wrap items-baseline gap-2 px-3 py-1.5 text-[13px]"
              >
                <RefLink href={referenceHref(projectId, r, app)} navigate={navigate}>
                  {r.code}
                </RefLink>
                <span className="min-w-0 [overflow-wrap:anywhere] text-ui-text">{r.title}</span>
              </li>
            ))}
          </ul>
        )}
        {data?.outgoing?.unavailable > 0 && (
          <p className="mt-1 text-xs text-ui-text-3" data-testid="refs-unavailable">
            {t('rich.refs.unavailable', { n: data.outgoing.unavailable })}
          </p>
        )}
      </section>
      <p className="text-xs text-ui-text-3">{t('rich.refs.note')}</p>
    </div>
  )
}
