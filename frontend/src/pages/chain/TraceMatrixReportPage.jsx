// ============================================================================
//  TraceMatrixReportPage.jsx — Gereksinim İzlenebilirlik Matrisi (sayfa anahtarı:
//  trace-matrix-report). Müşteri maddesi -> sistem gereksinimi -> alt sistem -> alt sistem
//  gereksinimi -> test maddesi -> yöntem -> doğrulama durumu (06 §10.2). Yinelenen hücreler
//  birleşik hücre (rowSpan) gibi okunur, boşluklar vurgulanır.
// ============================================================================
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { canExportDocumentScope } from '../../utils/documentExportScope.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useMatrixMotion } from '../../components/matrix/useMatrixMotion.js'
import { useSearchParams } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Badge, Button, EmptyState } from '../../components/ui/index.js'
import * as chain from '../../services/chainService.js'
import {
  ChainPageHeader,
  ComplianceBadge,
  ErrorBanner,
  ExportButton,
  MethodBadge,
  SpecLink,
  SummaryTile,
  TestStatusBadge,
  clip,
} from '../../components/chain/ChainUi.jsx'
import { chainErrorText, computeSpans, rowGaps } from '../../components/chain/chainUtils.js'
import { useCustomerDocs } from '../../components/chain/useCustomerDocs.js'
import { LOAD_ALL_MAX, usePagedReport } from '../../components/chain/usePagedReport.js'
import { getModel } from '../../utils/dataModelStore.js'
import SearchSelect from '../../components/common/SearchSelect.jsx'

// Test tipi -> sayfa: veri modelinin izin bileseni (ozel test tipleri dahil).
const testPageOf = (type) => getModel().componentOf(type) || 'test-system'

export function ReqCell({ projectId, req, showTitle = true }) {
  if (!req) return null
  return (
    <div className="min-w-0">
      <SpecLink projectId={projectId} documentId={req.documentId} requirementId={req.id}>
        {req.text_id}
      </SpecLink>
      {req.documentCode && (
        <span className="ml-1 text-[11px] text-ui-text-3">
          {req.documentCode}
          {req.sectionNumber ? ` §${req.sectionNumber}` : ''}
        </span>
      )}
      {showTitle && req.title && (
        <p className="text-[12px] leading-snug text-ui-text-2" title={req.title}>
          {clip(req.title, 90)}
        </p>
      )}
    </div>
  )
}

/**
 * Çok seviyeli ayrıştırma (1b): üstten alta ara öğe zinciri (systemPath / subsystemPath, 10 §6.1). Yalnız ara
 * öğeler (hedef öğenin kendisi hariç) küçük bir ekmek kırıntısı olarak gösterilir; zincir tek elemanlıysa hiçbir şey çizilmez.
 */
export function PathCrumb({ projectId, refs, label, testId }) {
  if (!Array.isArray(refs) || refs.length === 0) return null
  return (
    <nav aria-label={label} data-testid={testId} className="mb-0.5">
      <ol className="flex flex-wrap items-center gap-x-1 text-[11px] text-ui-text-3">
        {refs.map((ref, i) => (
          <li key={ref.id || i} className="inline-flex items-center gap-1">
            {i > 0 && <span aria-hidden="true">›</span>}
            <SpecLink projectId={projectId} documentId={ref.documentId} requirementId={ref.id}>
              {ref.text_id}
            </SpecLink>
          </li>
        ))}
        <li aria-hidden="true" className="text-ui-text-3">
          ›
        </li>
      </ol>
    </nav>
  )
}

export function TestCell({ projectId, test }) {
  if (!test) return null
  const common = <>{test.text_id}</>
  return (
    <div className="min-w-0">
      {test.documentId ? (
        <SpecLink projectId={projectId} documentId={test.documentId} requirementId={test.id}>
          {common}
        </SpecLink>
      ) : (
        <a
          href={`/p/${encodeURIComponent(projectId)}/${testPageOf(test.type)}?item=${encodeURIComponent(test.id)}`}
          className="ui-focus whitespace-nowrap rounded font-mono text-[12px] font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline"
        >
          {common}
        </a>
      )}
      {test.documentCode && (
        <span className="ml-1 text-[11px] text-ui-text-3">{test.documentCode}</span>
      )}
      {test.suspect && (
        <Badge tone="warn" className="ml-1">
          ⚠
        </Badge>
      )}
      <p className="text-[12px] leading-snug text-ui-text-2" title={test.title}>
        {clip(test.title, 80)}
      </p>
    </div>
  )
}

const CELL = 'border-b border-r border-ui-line px-2 py-1.5 align-top'
const GAP_ERR = 'bg-ui-err-bg/60'
const GAP_WARN = 'bg-ui-warn-bg/60'

export default function TraceMatrixReportPage() {
  const { t, lang } = useLang()
  const { activeProjectId: projectId } = useProject()
  const [params, setParams] = useSearchParams()
  const auth = useSafeAuth()
  const { docs, loading: docsLoading } = useCustomerDocs(projectId)
  const [docId, setDocId] = useState(params.get('doc') || '')
  const canExport =
    !docId || (!docsLoading && canExportDocumentScope(projectId, [docId], docs, auth))
  const [gap, setGap] = useState('')
  const [error, setError] = useState('')

  const fetcher = useCallback((p) => chain.getTraceMatrix(projectId, p), [projectId])
  const queryParams = useMemo(() => (docId ? { customerDocumentId: docId } : {}), [docId])
  const onError = useCallback((e) => setError(chainErrorText(e, t)), [t])
  const rep = usePagedReport(fetcher, queryParams, { pageSize: 500, onError })

  const rows = useMemo(() => {
    if (!gap) return rep.rows
    return rep.rows.filter((r) => rowGaps(r)[gap])
  }, [rep.rows, gap])

  const spans = useMemo(() => {
    const clauseKey = (r) => r.clause.id
    const sysScope = (r) => r.clause.id
    const sysKey = (r) => (r.system ? r.system.id : '∅')
    const subScope = (r) => `${r.clause.id}|${r.system?.id || '∅'}`
    const subKey = (r) => (r.subsystem?.name ? r.subsystem.name : null)
    const reqScope = (r) => `${subScope(r)}|${r.subsystem?.name || ''}`
    const reqKey = (r) => r.subsystemRequirement?.id ?? null
    return {
      clause: computeSpans(rows, clauseKey),
      system: computeSpans(rows, sysKey, sysScope),
      sub: computeSpans(rows, subKey, subScope),
      subReq: computeSpans(rows, reqKey, reqScope),
    }
  }, [rows])

  const grid = useRef(null)
  useMatrixMotion(grid, rows, gap, !rep.loading && !error)
  const s = rep.summary
  const pickDoc = (id) => {
    setDocId(id)
    const sp = new URLSearchParams(params)
    if (id) sp.set('doc', id)
    else sp.delete('doc')
    setParams(sp, { replace: true })
  }
  const truncated = rep.next && rep.rows.length >= LOAD_ALL_MAX

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${FILL_PAGE}`} data-testid="trace-report-page">
      <ChainPageHeader
        title={t('chain.trm.title')}
        sub={t('chain.trm.sub')}
        actions={
          <>
            <SearchSelect
              value={docId}
              onChange={(e) => pickDoc(e.target.value)}
              aria-label={t('chain.cmp.doc')}
              data-testid="doc-picker"
              className="ui-focus h-8 max-w-[260px] rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
            >
              <option value="">{t('chain.cmp.allDocs')}</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </SearchSelect>
            {canExport && (
              <ExportButton
                projectId={projectId}
                path={chain.traceMatrixExportPath}
                params={{ ...(docId ? { customerDocumentId: docId } : {}), format: 'xlsx', lang }}
                fallbackName="izlenebilirlik-matrisi.xlsx"
                label="XLSX"
                onError={setError}
                testId="export-xlsx"
              />
            )}
          </>
        }
      />
      <ErrorBanner className="mb-3" onDismiss={() => setError('')}>
        {error}
      </ErrorBanner>

      {s && (
        <div className="flex flex-wrap gap-2 pb-3" data-testid="trace-summary">
          <SummaryTile testId="tile-clauses" label={t('chain.trm.sum.clauses')} value={s.clauses} />
          <SummaryTile
            testId="tile-noSystem"
            label={t('chain.trm.sum.noSystem')}
            value={s.clausesWithoutSystem}
            tone={s.clausesWithoutSystem ? 'err' : 'ok'}
            active={gap === 'noSystem'}
            onClick={() => setGap(gap === 'noSystem' ? '' : 'noSystem')}
          />
          <SummaryTile
            testId="tile-noSubsystem"
            label={t('chain.trm.sum.noSubsystem')}
            value={s.systemWithoutSubsystem}
            tone={s.systemWithoutSubsystem ? 'warn' : 'ok'}
            active={gap === 'noSubsystem'}
            onClick={() => setGap(gap === 'noSubsystem' ? '' : 'noSubsystem')}
          />
          <SummaryTile
            testId="tile-noTest"
            label={t('chain.trm.sum.noTest')}
            value={s.leavesWithoutTest}
            tone={s.leavesWithoutTest ? 'err' : 'ok'}
            active={gap === 'noTest'}
            onClick={() => setGap(gap === 'noTest' ? '' : 'noTest')}
          />
          <SummaryTile testId="tile-rows" label={t('chain.trm.sum.rows')} value={s.rows} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pb-3 text-[12px] text-ui-text-3">
        <span className="font-semibold text-ui-text-2">{t('chain.trm.legend')}</span>
        <span className="rounded bg-ui-err-bg px-1.5 py-0.5 text-ui-err">
          {t('chain.trm.legend.err')}
        </span>
        <span className="rounded bg-ui-warn-bg px-1.5 py-0.5 text-ui-warn">
          {t('chain.trm.legend.warn')}
        </span>
        {gap && (
          <Button size="sm" variant="ghost" onClick={() => setGap('')} data-testid="clear-gap">
            {t('chain.trm.clearGap', { name: t(`chain.trm.gap.${gap}`) })}
          </Button>
        )}
        <span className="ml-auto" data-testid="row-count">
          {t('chain.trm.shown', { n: rep.rows.length, total: rep.total })}
        </span>
      </div>

      <div className={FILL_SCROLL}>
        {rep.loading ? (
          <p className="p-4 text-[13px] text-ui-text-3">{t('chain.loading')}</p>
        ) : rows.length === 0 ? (
          <EmptyState title={t('chain.trm.empty')} hint={t('chain.trm.emptyHint')} />
        ) : (
          <div className="overflow-x-auto rounded-md border border-ui-line bg-ui-surface">
            <table
              data-testid="trace-table"
              ref={grid}
              aria-label={t('chain.trm.title')}
              className="w-full min-w-[1240px] border-separate border-spacing-0 text-left"
            >
              <thead className="sticky top-0 z-10 bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                <tr>
                  {[
                    ['clause', 'w-[250px]'],
                    ['system', 'w-[190px]'],
                    ['subsystem', 'w-[110px]'],
                    ['subsystemReq', 'w-[190px]'],
                    ['test', 'w-[190px]'],
                    ['method', 'w-[104px]'],
                    ['status', 'w-[104px]'],
                  ].map(([k, w]) => (
                    <th
                      key={k}
                      data-col={k}
                      scope="col"
                      className={`border-b border-r border-ui-line px-2 py-1.5 ${w}`}
                    >
                      {t(`chain.trm.col.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const g = rowGaps(r)
                  const noSub = g.noSubsystem
                  return (
                    <tr
                      key={i}
                      data-testid="trace-row"
                      data-gap={Object.keys(g)
                        .filter((k) => g[k])
                        .join(' ')}
                    >
                      {spans.clause[i] > 0 && (
                        <td
                          rowSpan={spans.clause[i]}
                          data-testid="clause-cell"
                          data-col="clause"
                          className={`${CELL} ${r.clause.sourceRemoved ? 'bg-ui-warn-bg/40' : 'bg-ui-surface'}`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[12px] font-bold text-ui-text-2">
                              {r.clause.clauseNo || r.clause.sectionNumber || ''}
                            </span>
                            <SpecLink
                              projectId={projectId}
                              documentId={r.clause.documentId}
                              requirementId={r.clause.id}
                            >
                              {r.clause.text_id}
                            </SpecLink>
                            <ComplianceBadge status={r.compliance} />
                          </div>
                          <p
                            className="mt-0.5 text-[12px] leading-snug text-ui-text"
                            title={r.clause.text}
                          >
                            {clip(r.clause.text, 150)}
                          </p>
                          {r.clause.documentCode && (
                            <span className="text-[11px] text-ui-text-3">
                              {r.clause.documentCode}
                            </span>
                          )}
                        </td>
                      )}
                      {spans.system[i] > 0 && (
                        <td
                          rowSpan={spans.system[i]}
                          data-testid="system-cell"
                          data-col="system"
                          data-mx-missing={gap === 'noSystem' && g.noSystem ? '' : undefined}
                          data-gap={g.noSystem ? (g.emptyClause ? 'err' : 'warn') : undefined}
                          className={`${CELL} ${g.noSystem ? (g.emptyClause ? GAP_ERR : GAP_WARN) : ''}`}
                        >
                          {r.system ? (
                            <>
                              <PathCrumb
                                projectId={projectId}
                                refs={(r.systemPath || []).slice(0, -1)}
                                label={t('dm.path.system')}
                                testId="system-path"
                              />
                              <ReqCell projectId={projectId} req={r.system} />
                            </>
                          ) : (
                            <span
                              className={`text-[12px] font-semibold ${g.emptyClause ? 'text-ui-err' : 'text-ui-warn'}`}
                            >
                              {g.emptyClause
                                ? t('chain.trm.gap.noSystem')
                                : t('chain.trm.gap.skipLevel')}
                            </span>
                          )}
                        </td>
                      )}
                      {noSub ? (
                        <td
                          colSpan={2}
                          data-testid="subsystem-gap"
                          data-col="subsystem"
                          data-mx-missing={gap === 'noSubsystem' ? '' : undefined}
                          data-gap="err"
                          className={`${CELL} ${GAP_ERR} text-[12px] font-semibold text-ui-err`}
                        >
                          {t('chain.trm.gap.noSubsystem')}
                        </td>
                      ) : (
                        <>
                          {spans.sub[i] > 0 && (
                            <td
                              rowSpan={spans.sub[i]}
                              data-col="subsystem"
                              className={`${CELL} text-[12px] font-semibold text-ui-text-2`}
                            >
                              {r.subsystem?.name ||
                                (r.subsystemRequirement ? t('chain.trm.noSubsystemName') : '')}
                            </td>
                          )}
                          {spans.subReq[i] > 0 && (
                            <td rowSpan={spans.subReq[i]} className={CELL} data-col="subsystemReq">
                              <PathCrumb
                                projectId={projectId}
                                refs={(r.subsystemPath || []).slice(0, -1)}
                                label={t('dm.path.subsystem')}
                                testId="subsystem-path"
                              />
                              <ReqCell projectId={projectId} req={r.subsystemRequirement} />
                            </td>
                          )}
                        </>
                      )}
                      <td
                        data-testid="test-cell"
                        data-col="test"
                        data-mx-missing={gap === 'noTest' && g.noTest ? '' : undefined}
                        data-gap={g.noTest ? 'err' : undefined}
                        className={`${CELL} ${g.noTest ? GAP_ERR : ''}`}
                      >
                        {r.test ? (
                          <TestCell projectId={projectId} test={r.test} />
                        ) : g.noTest ? (
                          <span className="text-[12px] font-semibold text-ui-err">
                            {t('chain.trm.gap.noTest')}
                          </span>
                        ) : null}
                      </td>
                      <td className={CELL} data-col="method">
                        <MethodBadge method={r.method} />
                      </td>
                      <td className={CELL} data-col="status">
                        <TestStatusBadge status={r.verificationStatus} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {rep.next && (
          <div className="flex items-center justify-center gap-2 py-3">
            <Button onClick={rep.loadMore} loading={rep.loadingMore} data-testid="load-more">
              {t('chain.loadMore', { n: Math.max(rep.total - rep.rows.length, 0) })}
            </Button>
            <Button onClick={rep.loadAll} loading={rep.loadingMore} data-testid="load-all">
              {t('chain.loadAll')}
            </Button>
          </div>
        )}
        {truncated && (
          <p className="text-center text-[12px] text-ui-warn">
            {t('chain.loadAllCap', { n: LOAD_ALL_MAX })}
          </p>
        )}
      </div>
    </div>
  )
}
