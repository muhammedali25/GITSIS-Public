// ============================================================================
//  ProjectRunsTab.jsx — D17: "Test planları" sayfasının "Koşular" sekmesi. Projedeki bütün koşumlar,
//  en yeniden eskiye (GET /api/projects/:pid/testruns). Sayfalama `beforeSeq` / `X-Next-Before-Seq`
//  ile; "Daha fazla göster" sonraki sayfayı listenin sonuna ekler. Yalnız okunur; gizlilik ve tip izni
//  sunucudadır (okuyamadığı testin koşumu listeye gelmez).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import * as vs from '../../services/verificationService.js'
import LoadError from '../common/LoadError.jsx'
import { formatDateTime } from '../../utils/format.js'

const RESULT_TONE = { Passed: 'ok', Failed: 'err', Blocked: 'warn' }

export default function ProjectRunsTab() {
  const { t } = useLang()
  const { projectId } = useApp()
  const [rows, setRows] = useState([])
  const [next, setNext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  // K2-F11: hata nesnesi + hangi sayfada olduğu (yeniden dene aynı sayfayı ister).
  const [error, setError] = useState(null)
  const seq = useRef(0)

  const load = useCallback(
    async (beforeSeq = null) => {
      const mine = ++seq.current
      if (beforeSeq) setMore(true)
      else setLoading(true)
      setError(null)
      try {
        const page = await vs.listProjectRuns(projectId, { beforeSeq })
        if (mine !== seq.current) return
        setRows((xs) => (beforeSeq ? [...xs, ...page.rows] : page.rows))
        setNext(page.nextBeforeSeq)
      } catch (err) {
        if (mine === seq.current) setError({ err, beforeSeq })
      } finally {
        if (mine === seq.current) {
          setLoading(false)
          setMore(false)
        }
      }
    },
    [projectId],
  )
  useEffect(() => {
    setRows([])
    setNext(null)
    load()
  }, [load])

  if (loading && !rows.length)
    return (
      <p role="status" className="text-sm text-ui-text-3">
        {t('app.loading')}
      </p>
    )
  return (
    <div className="space-y-3" data-testid="project-runs">
      <LoadError
        error={error?.err}
        title={t('ekf.runs.loadError')}
        onRetry={() => load(error?.beforeSeq ?? null)}
        testId="project-runs-error"
      />
      {!rows.length && !error ? (
        <p className="text-sm text-ui-text-3" data-testid="project-runs-empty">
          {t('ekf.runs.empty')}
        </p>
      ) : (
        rows.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-ui-line">
            <table className="w-full text-[13px]" aria-label={t('ekf.runs.title')}>
              <thead className="bg-ui-surface-2 text-left text-xs font-semibold text-ui-text-2">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    {t('ekf.runs.col.test')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('ekf.runs.col.result')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('ekf.runs.col.at')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('ekf.runs.col.by')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('ekf.runs.col.env')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`project-run-${r.id}`}>
                    <td className="px-3 py-1.5 font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {r.testTextId || '—'}
                    </td>
                    <td className="px-3 py-1.5">
                      <Badge tone={RESULT_TONE[r.result] || 'neutral'}>
                        {t(`s10.cyc.row.${r.result}`)}
                      </Badge>
                      {r.stale && (
                        <span className="ml-1 text-xs text-ui-text-3">{t('ekf.runs.stale')}</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 tabular-nums text-ui-text-2">
                      {formatDateTime(r.executedAt)}
                    </td>
                    <td className="px-3 py-1.5 text-ui-text-2">{r.executedByName || '—'}</td>
                    <td className="px-3 py-1.5 text-ui-text-2">{r.environment || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {next && (
        <Button
          className="w-full"
          onClick={() => load(next)}
          loading={more}
          disabled={more}
          data-testid="project-runs-more"
        >
          {t('ekf.runs.more')}
        </Button>
      )}
    </div>
  )
}
