// ============================================================================
//  DefectsPage.jsx — "Kusurlar" (Adım 10, 16 §5, §11): süzgeç (açık / durum / test / gereksinim; döngü
//  `?cycle=` ile gelir), liste + kusur paneli. `?defect=<id>` paneli açar (koşumdan "Kusur aç" bağlantısı).
//  Yazma (`execute_test`) yetkisi yoksa panel salt okunurdur; güvenlik sınırı sunucudadır.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, EmptyState } from '../../components/ui/index.js'
import DefectPanel, {
  SEVERITY_TONE,
  STATUS_TONE,
} from '../../components/verification/DefectPanel.jsx'
import ExternalStatusCell from '../../components/integrations/ExternalStatusCell.jsx'
import useExternalStatuses from '../../hooks/useExternalStatuses.js'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import QueryBar from '../../components/query/QueryBar.jsx'
import QueryMore from '../../components/query/QueryMore.jsx'
import useTableQuery from '../../hooks/useTableQuery.js'
import useQueryText from '../../hooks/useQueryText.js'
import { useEntityViews } from '../../hooks/useEntityViews.js'
import useIntegrationBindings from '../../hooks/useIntegrationBindings.js'
import ListViewBar from '../../components/common/ListViewBar.jsx'
import { TablePager } from '../../components/common/ViewBar.jsx'
import { paginate, sortRows } from '../../utils/viewConfig.js'

const FIELD =
  'ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

export default function DefectsPage({ onNavigate }) {
  const { t } = useLang()
  const { projectId, testCases, requirements } = useApp()
  const { can, isProjectLead } = useAuth()
  const [params, setParams] = useSearchParams()
  const selected = params.get('defect')
  const cycleId = params.get('cycle') || ''
  const [status, setStatus] = useState('open')
  const [testCaseId, setTestCaseId] = useState('')
  const [reqCode, setReqCode] = useState('')
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const canExecute = Boolean(can('execute_test'))
  // Adım 12 (A2): sorgu satırı; doluyken liste `POST …/query` (entity: defect) ile gelir, süzgeç kutuları pasiftir.
  const [qText, setQText] = useQueryText('verif-defects')
  const { enabled: hasBinding, loaded: bindingLoaded } = useIntegrationBindings(projectId)
  const catalog = useMemo(
    () => [
      { key: 'code', label: t('s10.def.col.code'), locked: true },
      { key: 'title', label: t('s10.def.col.title') },
      { key: 'severity', label: t('s10.def.col.severity') },
      { key: 'status', label: t('s10.def.col.status') },
      ...(hasBinding ? [{ key: 'externalState', label: t('int.col.status') }] : []),
    ],
    [t, hasBinding],
  )
  const filters = useMemo(
    () => ({ query: qText, status, testCaseId, requirementCode: reqCode, cycleId }),
    [qText, status, testCaseId, reqCode, cycleId],
  )
  const applyFilters = useCallback(
    (f, metadata) => {
      setStatus(f.status ?? 'open')
      setTestCaseId(f.testCaseId || '')
      setReqCode(f.requirementCode || '')
      const query = metadata?.automatic && params.has('query') ? params.get('query') : f.query || ''
      const cycle =
        metadata?.automatic && params.has('cycle') ? params.get('cycle') : f.cycleId || ''
      setQText(query, { cycle })
    },
    [setQText, params],
  )
  const vw = useEntityViews({
    projectId,
    navKey: 'verif-defects',
    catalog,
    pendingColumnKey: bindingLoaded === false ? 'externalState' : undefined,
    filters,
    onApplyFilters: applyFilters,
  })
  const tq = useTableQuery({
    entity: 'defect',
    rowLayout: vw.rowLayout,
    navKey: 'verif-defects',
    text: qText,
    setText: setQText,
    enabled: Boolean(can('read')),
  })
  const qb = tq.qb
  const listRows = qb.active ? qb.rows : state.rows
  const page = paginate(
    sortRows(
      listRows.map((d) => ({ ...d, text_id: d.code })),
      vw.rowLayout,
    ),
    qb.active ? 0 : vw.rowLayout.pageSize,
    vw.page,
  )
  // Adım 11: "Dış durum" sütunu yalnız projede dış sistem bağlaması varsa (tek toplu çağrı).
  const extStatus = useExternalStatuses(projectId, 'defect', listRows, {
    visible: vw.columnKeys.includes('externalState'),
  })

  const requirementId = useMemo(
    () => (requirements || []).find((r) => r.text_id === reqCode.trim())?.id || '',
    [requirements, reqCode],
  )
  const query = useMemo(() => {
    const q = {}
    if (status) q.status = status
    if (testCaseId) q.testCaseId = testCaseId
    if (cycleId) q.cycleId = cycleId
    if (requirementId) q.requirementId = requirementId
    return q
  }, [status, testCaseId, cycleId, requirementId])

  const load = useCallback(async () => {
    try {
      const r = await vs.listDefects(projectId, query)
      setState({ loading: false, error: '', rows: r?.data || [] })
    } catch (err) {
      setState({ loading: false, error: errorText(err, t, t('s10.def.loadError')), rows: [] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, query])
  useEffect(() => {
    load()
  }, [load])
  // Sorgu doluyken panelden gelen değişiklikler sorgu sonucunu yeniler (liste isteği atılmaz); sorgu temizlenince
  // eski liste bayat kalmasın diye bir kez yeniden okunur.
  const wasQuery = useRef(false)
  useEffect(() => {
    if (wasQuery.current && !qb.active) load()
    wasQuery.current = qb.active
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qb.active])

  const open = (id) => {
    const p = new URLSearchParams(params)
    if (id) p.set('defect', id)
    else p.delete('defect')
    setParams(p)
  }
  const testName = (id) => {
    const c = (testCases || []).find((x) => x.id === id)
    return c?.text_id || ''
  }

  return (
    <div data-testid="defects-page">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('s10.def.title')}</h1>
        <ListViewBar view={vw} catalog={catalog} canShare={isProjectLead} />
      </div>
      <div className="mb-3 mt-3">
        <QueryBar {...tq.barProps} note={qb.active && cycleId ? t('qry.cycleNote') : null} />
      </div>
      <div
        className="mb-3 flex flex-wrap items-end gap-3"
        data-testid="defect-filters"
        {...(qb.active ? { ...tq.chipsGuardProps, 'data-testid': 'defect-filters' } : {})}
      >
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.def.col.status')}
          </span>
          <select
            className={`${FIELD} !w-40`}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            data-testid="defect-filter-status"
          >
            <option value="open">{t('s10.def.filter.open')}</option>
            <option value="">{t('s10.def.filter.all')}</option>
            {vs.DEFECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`s10.def.status.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.def.filter.test')}
          </span>
          <select
            className={`${FIELD} !w-44`}
            value={testCaseId}
            onChange={(e) => setTestCaseId(e.target.value)}
            data-testid="defect-filter-test"
          >
            <option value="">{t('s10.def.filter.any')}</option>
            {(testCases || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.text_id} — {c.title || ''}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.def.filter.requirement')}
          </span>
          <input
            className={`${FIELD} !w-36`}
            list="defect-req-codes"
            value={reqCode}
            onChange={(e) => setReqCode(e.target.value)}
            placeholder="SYS-001"
            data-testid="defect-filter-req"
          />
          <datalist id="defect-req-codes">
            {(requirements || []).slice(0, 500).map((r) => (
              <option key={r.id} value={r.text_id} />
            ))}
          </datalist>
        </label>
        {cycleId && (
          <Badge tone="info" data-testid="defect-filter-cycle">
            {t('s10.def.filter.cycle')}
          </Badge>
        )}
      </div>
      {state.error && !qb.active && (
        <p role="alert" className="mb-2 text-[13px] text-ui-err" data-testid="defects-error">
          {state.error}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          {(qb.active ? qb.status === 'ready' : !state.loading && !state.error) &&
          listRows.length === 0 ? (
            <EmptyState title={t('s10.def.empty')} hint={t('s10.def.emptyHint')} />
          ) : (
            <div ref={tq.tableRef} className="overflow-x-auto rounded-md border border-ui-line">
              <table className="w-full text-[13px]" data-testid="defects-table">
                <caption className="sr-only">{t('s10.def.title')}</caption>
                <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
                  <tr>
                    {vw.columnKeys.map((key) => (
                      <th key={key} className="px-3 py-1.5">
                        {catalog.find((c) => c.key === key)?.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line">
                  {page.rows.map((d) => (
                    <tr
                      key={d.id}
                      data-testid="defect-row"
                      aria-selected={selected === d.id}
                      className={selected === d.id ? 'bg-ui-accent-soft/40' : ''}
                    >
                      {vw.columnKeys.map((key) => (
                        <td
                          key={key}
                          className="px-3 py-1.5"
                          {...(key === 'externalState'
                            ? { 'data-testid': 'defect-ext-status' }
                            : {})}
                        >
                          {key === 'code' && (
                            <button
                              type="button"
                              className="ui-focus whitespace-nowrap font-mono text-xs font-semibold hover:underline"
                              onClick={() => open(d.id)}
                            >
                              {d.code}
                            </button>
                          )}
                          {key === 'title' && (
                            <>
                              <button
                                type="button"
                                className="ui-focus text-left font-semibold text-ui-accent-soft-fg hover:underline"
                                onClick={() => open(d.id)}
                                data-testid="defect-open"
                              >
                                {d.title}
                              </button>
                              <span className="block text-[11px] text-ui-text-3">
                                {testName(d.testCaseId)} {formatDateTime(d.createdAt)}
                              </span>
                            </>
                          )}
                          {key === 'severity' && (
                            <Badge tone={SEVERITY_TONE[d.severity]}>
                              {t(`s10.def.sev.${d.severity}`)}
                            </Badge>
                          )}
                          {key === 'status' && (
                            <Badge tone={STATUS_TONE[d.status]}>
                              {t(`s10.def.status.${d.status}`)}
                            </Badge>
                          )}
                          {key === 'externalState' && (
                            <ExternalStatusCell cell={extStatus.statusOf(d)} />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {qb.active ? <QueryMore qb={qb} /> : <TablePager {...page} onPage={vw.setPage} />}
        </div>
        <div
          className="min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3"
          data-testid="defect-side"
        >
          {selected ? (
            <DefectPanel
              key={JSON.stringify([projectId, selected])}
              defectId={selected}
              onNavigate={onNavigate}
              canExecute={canExecute}
              onChanged={() => (qb.active ? qb.refetch() : load())}
              onClose={() => open(null)}
            />
          ) : (
            <p className="text-[13px] text-ui-text-3">{t('s10.def.pick')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
