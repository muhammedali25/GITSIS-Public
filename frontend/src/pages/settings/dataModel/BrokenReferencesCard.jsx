// ============================================================================
//  BrokenReferencesCard.jsx — "Kırık atıflar" (Aşama 6, sözleşme 14 §3): `GET /references/check`.
//  Metin içi atıfları (öğe / belge / bölüm / görsel) kırık olan kaynaklar: hedef çöp kutusunda
//  (`trashed`) ya da yok / görünmüyor (`unavailable` — ikisi AYIRT EDİLMEZ). Kaynak görünür olmalıdır;
//  sunucu görünmeyen kaynağı hiç listelemez. Veri modeli tutarlılık denetiminin yanında durur.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApp } from '../../../context/AppContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button } from '../../../components/ui/index.js'
import { checkReferences } from '../../../services/qualityService.js'
import { errorText } from '../../../utils/errors.js'
import { componentKeyOf } from '../../../utils/permissions.js'
import { projectPath } from '../../../utils/routes.js'
import { SectionCard } from './dmShared.jsx'

const MAX_LISTED = 50

function sourceHref(projectId, issue, app) {
  if (issue.sourceType === 'documentNode') return null
  const kind = issue.sourceType === 'testcase' ? 'test' : 'requirement'
  const list = kind === 'test' ? app.testCases : app.requirements
  const row = (list || []).find((r) => r.id === issue.sourceId)
  const page = row ? componentKeyOf(kind, row.type) : kind === 'test' ? 'test-system' : 'pbs-tree'
  return `${projectPath(projectId, page)}?item=${encodeURIComponent(issue.sourceId)}`
}

export default function BrokenReferencesCard({ projectId }) {
  const { t } = useLang()
  const app = useApp()
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setReport(await checkReferences(projectId))
    } catch (err) {
      setReport(null)
      setError(errorText(err, t, t('wf.refs.checkFailed')))
    } finally {
      setLoading(false)
    }
  }, [projectId, t])
  useEffect(() => {
    load()
  }, [load])

  const issues = report?.issues || []
  return (
    <SectionCard
      id="brokenrefs"
      title={t('wf.refs.title')}
      desc={t('wf.refs.desc')}
      action={
        <Button size="sm" onClick={load} loading={loading} data-testid="refs-refresh">
          {t('dm.check.refresh')}
        </Button>
      }
    >
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-ui-err">
          {error}
        </p>
      )}
      {report && (
        <div className="mt-3 space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text-2">
            <Badge tone={issues.length ? 'warn' : 'ok'} data-testid="refs-status">
              {issues.length ? t('wf.refs.broken', { n: issues.length }) : t('wf.refs.ok')}
            </Badge>
            <span className="text-xs text-ui-text-3">
              {t('wf.refs.scanned', { n: report.scanned ?? 0 })}
            </span>
          </p>
          {issues.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-ui-line">
              <table className="w-full text-[13px]" data-testid="refs-table">
                <thead className="bg-ui-surface-2 text-left text-xs uppercase tracking-wide text-ui-text-3">
                  <tr>
                    <th className="px-3 py-1.5">{t('wf.refs.source')}</th>
                    <th className="px-3 py-1.5">{t('wf.refs.field')}</th>
                    <th className="px-3 py-1.5">{t('wf.refs.target')}</th>
                    <th className="px-3 py-1.5">{t('wf.refs.reason')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line">
                  {issues.slice(0, MAX_LISTED).map((i, idx) => {
                    const href = sourceHref(projectId, i, app)
                    return (
                      <tr
                        key={`${i.sourceId}-${i.field}-${i.targetId}-${idx}`}
                        data-testid="refs-row"
                      >
                        <td className="px-3 py-1.5">
                          {href ? (
                            <Link
                              to={href}
                              className="whitespace-nowrap font-mono text-xs font-semibold text-ui-accent-soft-fg underline"
                            >
                              {i.code || i.sourceId}
                            </Link>
                          ) : (
                            <span className="whitespace-nowrap font-mono text-xs">
                              {i.code || i.sourceId}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          {t(`wf.refs.fieldName.${i.field}`) === `wf.refs.fieldName.${i.field}`
                            ? i.field
                            : t(`wf.refs.fieldName.${i.field}`)}
                        </td>
                        <td className="px-3 py-1.5">{t(`wf.refs.kind.${i.targetKind}`)}</td>
                        <td className="px-3 py-1.5">
                          <Badge tone={i.reason === 'trashed' ? 'warn' : 'err'}>
                            {t(`wf.refs.reason.${i.reason}`)}
                          </Badge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {issues.length > MAX_LISTED && (
                <p className="px-3 py-1.5 text-xs text-ui-text-3">
                  {t('dm.check.more', { n: issues.length - MAX_LISTED })}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  )
}
