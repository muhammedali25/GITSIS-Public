// ============================================================================
//  VerificationMatrixPage.jsx — Doğrulama Matrisi (sayfa anahtarı: verification-matrix).
//  Her gereksinim için planlanan yöntem (yetkiliyse satır içi düzenlenir), etkin yöntemler,
//  doğrulayan maddeler ve sonuçları, toplu doğrulama durumu ve bayraklar (06 §10.3).
// ============================================================================
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { canExportDocumentScope } from '../../utils/documentExportScope.js'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Badge, Button, EmptyState } from '../../components/ui/index.js'
import * as chain from '../../services/chainService.js'
import { downloadDocument } from '../../services/dataService.js'
import { saveBlob } from '../../utils/download.js'
import {
  ChainPageHeader,
  ErrorBanner,
  MethodBadge,
  SpecLink,
  SummaryTile,
  TestStatusBadge,
  clip,
} from '../../components/chain/ChainUi.jsx'
import {
  METHOD_KEYS,
  VERIFICATION_TONE,
  chainErrorText,
} from '../../components/chain/chainUtils.js'
import { TestCell } from './TraceMatrixReportPage.jsx'
import { LOAD_ALL_MAX, usePagedReport } from '../../components/chain/usePagedReport.js'
import { componentKeyOf } from '../../utils/permissions.js'
import MethodChipEdit from '../../components/spec/MethodChipEdit.jsx'
import { parsePlannedMethods, plannedMethodCode } from '../../utils/plannedMethods.js'
import { typeLabel } from '../../utils/valueLabels.js'
import {
  VERIFICATION_LABEL_KEY,
  VERIFICATION_ORDER,
  requirementStatusState,
} from '../../utils/verification.js'
import useDataModel from '../../hooks/useDataModel.js'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { formatDateTime } from '../../utils/format.js'
import SearchSelect from '../../components/common/SearchSelect.jsx'

export default function VerificationMatrixPage() {
  const { activeProjectId: projectId } = useProject()
  const scope = useReadAccessScope(projectId)
  const { projectId: modelProjectId, version } = useDataModel()
  const key = JSON.stringify([scope.key, modelProjectId === projectId ? version : null])
  return scope.enabled ? <VerificationMatrix key={key} projectId={projectId} /> : null
}

function VerificationMatrix({ projectId }) {
  const { t, lang } = useLang()
  const auth = useAuth()
  const { can, currentUser } = auth
  const [params, setParams] = useSearchParams()
  const [docs, setDocs] = useState([])
  const [docId, setDocId] = useState(params.get('doc') || '')
  const canExport = !docId || canExportDocumentScope(projectId, [docId], docs, auth)
  const [flag, setFlag] = useState('')
  const [methodFilter, setMethodFilter] = useState('')
  const [error, setError] = useState('')
  const [rowErr, setRowErr] = useState({}) // { [requirementId]: mesaj }
  const [busyRow, setBusyRow] = useState(null)
  const [busyDownload, setBusyDownload] = useState(null)
  const lifecycle = useRef(null)
  const expectedActorId = currentUser.id

  useLayoutEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [])

  const requestConfig = useCallback(
    () => ({ signal: lifecycle.current.signal, expectedActorId }),
    [expectedActorId],
  )

  const download = async (key, load) => {
    const config = requestConfig()
    const { signal } = config
    setBusyDownload(key)
    try {
      const { blob, filename } = await load(config)
      if (!signal.aborted) saveBlob(blob, filename)
    } catch (err) {
      if (!signal.aborted) setError(chainErrorText(err, t, t('chain.export.failed')))
    } finally {
      if (!signal.aborted) setBusyDownload(null)
    }
  }

  const downloadEvidence = (evidence) =>
    download(evidence.id, async (config) => ({
      blob: await downloadDocument(projectId, evidence.id, config),
      filename: evidence.fileName,
    }))

  useEffect(() => {
    const config = requestConfig()
    chain
      .listSpecDocuments(projectId, undefined, config)
      .then((r) => !config.signal.aborted && setDocs(r?.data || []))
      .catch(() => {})
  }, [projectId, requestConfig])

  const fetcher = useCallback(
    (p) => chain.getVerificationMatrix(projectId, p, requestConfig()),
    [projectId, requestConfig],
  )
  const queryParams = useMemo(() => {
    const p = {}
    if (docId) p.documentId = docId
    if (flag) p.flag = flag
    if (methodFilter) p.method = methodFilter
    return p
  }, [docId, flag, methodFilter])
  const onError = useCallback(
    (e) => {
      if (!lifecycle.current.signal.aborted) setError(chainErrorText(e, t))
    },
    [t],
  )
  const rep = usePagedReport(fetcher, queryParams, { pageSize: 500, onError })
  const [rows, setRows] = useState([])
  useEffect(() => setRows(rep.rows), [rep.rows])

  const s = rep.summary
  const methodOptions = useMemo(
    () =>
      METHOD_KEYS.map((key) => ({
        key,
        code: plannedMethodCode(key, lang),
        label: t(`chain.method.${key}`),
      })),
    [lang, t],
  )
  const plannedNames = (value) =>
    parsePlannedMethods(value)
      .map((key) => t(`chain.method.${key}`))
      .join(', ')

  const changeMethod = async (row, method) => {
    if (busyRow != null) return
    const config = requestConfig()
    const { signal } = config
    setBusyRow(row.id)
    setRowErr((e) => ({ ...e, [row.id]: '' }))
    setRows((cur) =>
      cur.map((r) =>
        r.id === row.id
          ? {
              ...r,
              plannedVerificationMethod: method || null,
              flags: { ...r.flags, noMethod: !method },
              effectiveMethods: method ? parsePlannedMethods(method) : r.effectiveMethods,
              verifyingActivities: undefined,
              activityCoveragePartial: undefined,
            }
          : r,
      ),
    )
    try {
      const version = row.version ?? (await chain.getRequirementVersion(projectId, row.id, config))
      if (signal.aborted) return
      if (!Number.isInteger(version) || version < 1) throw new Error(t('form.saveError'))
      await chain.setPlannedMethod(projectId, row.id, method, version, config)
      if (!signal.aborted) await rep.reload()
    } catch (e) {
      if (signal.aborted) return
      setRows((cur) => cur.map((r) => (r.id === row.id ? row : r)))
      setRowErr((er) => ({ ...er, [row.id]: chainErrorText(e, t) }))
    } finally {
      if (!signal.aborted) setBusyRow(null)
    }
  }

  const pickDoc = (id) => {
    setDocId(id)
    const sp = new URLSearchParams(params)
    if (id) sp.set('doc', id)
    else sp.delete('doc')
    setParams(sp, { replace: true })
  }

  // Kayitli gereksinim durumu sayimi, dogrulama diliyle (ayni duruma dusenler toplanir).
  const statusCounts = {}
  for (const [status, n] of Object.entries(s?.byStatus || {})) {
    const state = requirementStatusState(status)
    statusCounts[state] = (statusCounts[state] || 0) + n
  }
  const statusKeys = VERIFICATION_ORDER.filter((k) => statusCounts[k])

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${FILL_PAGE}`} data-testid="verification-page">
      <ChainPageHeader
        title={t('chain.vm.title')}
        sub={t('chain.vm.sub')}
        actions={
          <>
            <SearchSelect
              value={docId}
              onChange={(e) => pickDoc(e.target.value)}
              aria-label={t('chain.vm.doc')}
              data-testid="doc-picker"
              className="ui-focus h-8 max-w-[240px] rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
            >
              <option value="">{t('chain.vm.allDocs')}</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </SearchSelect>
            {canExport && (
              <Button
                size="sm"
                disabled={busyDownload != null}
                loading={busyDownload === 'export'}
                onClick={() =>
                  download('export', (config) =>
                    chain.downloadExport(
                      projectId,
                      chain.verificationMatrixExportPath,
                      { ...queryParams, format: 'xlsx', lang },
                      'dogrulama-matrisi.xlsx',
                      config,
                    ),
                  )
                }
                data-testid="export-xlsx"
              >
                XLSX
              </Button>
            )}
          </>
        }
      />
      <ErrorBanner className="mb-3" onDismiss={() => setError('')}>
        {error}
      </ErrorBanner>

      {s && (
        <div className="space-y-2 pb-3" data-testid="verification-summary">
          <div className="flex flex-wrap gap-2">
            <SummaryTile
              testId="tile-requirements"
              label={t('chain.vm.sum.requirements')}
              value={s.requirements}
            />
            <SummaryTile
              testId="tile-noMethod"
              label={t('chain.vm.sum.noMethod')}
              value={s.noMethod}
              tone={s.noMethod ? 'warn' : 'ok'}
              active={flag === 'noMethod'}
              onClick={() => setFlag(flag === 'noMethod' ? '' : 'noMethod')}
            />
            <SummaryTile
              testId="tile-noVerifyingItem"
              label={t('chain.vm.sum.noVerifyingItem')}
              value={s.noVerifyingItem}
              tone={s.noVerifyingItem ? 'err' : 'ok'}
              active={flag === 'noVerifyingItem'}
              onClick={() => setFlag(flag === 'noVerifyingItem' ? '' : 'noVerifyingItem')}
            />
            {/* Adım 10 (16 §5): açık kusurlu gereksinim sayısı ve süzgeci (`flag=openDefects`) */}
            {s.openDefects != null && (
              <SummaryTile
                testId="tile-openDefects"
                label={t('s10.vm.sum.openDefects')}
                value={s.openDefects}
                tone={s.openDefects ? 'err' : 'ok'}
                active={flag === 'openDefects'}
                onClick={() => setFlag(flag === 'openDefects' ? '' : 'openDefects')}
              />
            )}
            {METHOD_KEYS.map((m) => (
              <SummaryTile
                key={m}
                testId={`tile-method-${m}`}
                label={`${plannedMethodCode(m, lang)} · ${t(`chain.method.${m}`)}`}
                value={s.byMethod?.[m] ?? 0}
                tone="info"
                active={methodFilter === m}
                onClick={() => setMethodFilter(methodFilter === m ? '' : m)}
              />
            ))}
          </div>
          {statusKeys.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-1.5 text-[12px]"
              data-testid="status-counts"
            >
              <span className="font-semibold text-ui-text-2">{t('chain.vm.sum.byStatus')}</span>
              {statusKeys.map((k) => (
                <Badge key={k} tone="neutral">
                  {t(VERIFICATION_LABEL_KEY[k])} {statusCounts[k]}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pb-3 text-[12px] text-ui-text-3">
        <label className="font-semibold text-ui-text-2" htmlFor="flag-sel">
          {t('chain.vm.flag')}
        </label>
        <select
          id="flag-sel"
          value={flag}
          onChange={(e) => setFlag(e.target.value)}
          data-testid="flag-filter"
          className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
        >
          <option value="">{t('chain.vm.flag.none')}</option>
          <option value="any">{t('chain.vm.flag.any')}</option>
          <option value="noMethod">{t('chain.vm.flag.noMethod')}</option>
          <option value="noVerifyingItem">{t('chain.vm.flag.noVerifyingItem')}</option>
          <option value="openDefects">{t('s10.vm.flag.openDefects')}</option>
        </select>
        <span className="ml-auto" data-testid="row-count">
          {t('chain.trm.shown', { n: rep.rows.length, total: rep.total })}
        </span>
      </div>

      <div className={FILL_SCROLL}>
        {rep.loading ? (
          <p className="p-4 text-[13px] text-ui-text-3">{t('chain.loading')}</p>
        ) : rows.length === 0 ? (
          <EmptyState title={t('chain.vm.empty')} hint={t('chain.vm.emptyHint')} />
        ) : (
          <div className="overflow-x-auto rounded-md border border-ui-line bg-ui-surface">
            <table
              data-testid="verification-table"
              aria-label={t('chain.vm.title')}
              className="w-full min-w-[1180px] border-collapse text-left"
            >
              <thead className="sticky top-0 z-10 bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                <tr className="border-b border-ui-line">
                  <th scope="col" className="w-[110px] px-2 py-1.5">
                    {t('chain.vm.col.document')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('chain.vm.col.requirement')}
                  </th>
                  <th scope="col" className="w-[150px] px-2 py-1.5">
                    {t('chain.vm.col.planned')}
                  </th>
                  <th scope="col" className="w-[92px] px-2 py-1.5">
                    {t('chain.vm.col.effective')}
                  </th>
                  <th scope="col" className="w-[250px] px-2 py-1.5">
                    {t('chain.vm.col.items')}
                  </th>
                  <th scope="col" className="w-[120px] px-2 py-1.5">
                    {t('chain.vm.col.verification')}
                  </th>
                  <th scope="col" className="w-[110px] px-2 py-1.5">
                    {t('chain.vm.col.flags')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const editable = can('write', componentKeyOf('requirement', r.type))
                  return (
                    <tr
                      key={r.id}
                      data-testid="verification-row"
                      data-req={r.id}
                      className="border-b border-ui-line align-top"
                    >
                      <td className="px-2 py-1.5 text-[12px] text-ui-text-2">
                        {r.documentCode ? (
                          <>
                            <span className="font-semibold">{r.documentCode}</span>
                            {r.sectionNumber && (
                              <span className="text-ui-text-3"> §{r.sectionNumber}</span>
                            )}
                          </>
                        ) : (
                          <span className="text-ui-text-3">{t('chain.vm.unfiled')}</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <SpecLink
                          projectId={projectId}
                          documentId={r.documentId}
                          requirementId={r.id}
                        >
                          {r.text_id}
                        </SpecLink>
                        <span className="ml-1.5 text-[11px] text-ui-text-3">
                          {typeLabel(r.type, t)}
                        </span>
                        <p className="text-[13px] leading-snug text-ui-text" title={r.title}>
                          {clip(r.title, 120)}
                        </p>
                      </td>
                      <td className="px-2 py-1.5">
                        {editable ? (
                          // Çoklu seçim: menüde bir yöntem seçmek onu ekler / çıkarır (normal güncelleme yolu).
                          <MethodChipEdit
                            method={r.plannedVerificationMethod}
                            label={plannedNames(r.plannedVerificationMethod)}
                            methods={methodOptions}
                            disabled={busyRow != null}
                            onSelect={(next) => changeMethod(r, next || '')}
                            ariaLabel={`${t('chain.vm.plannedOf', { id: r.text_id })}: ${
                              plannedNames(r.plannedVerificationMethod) ||
                              t('chain.vm.noMethodOption')
                            }`}
                            testId="planned-select"
                          />
                        ) : r.plannedVerificationMethod ? (
                          <MethodBadge method={r.plannedVerificationMethod} />
                        ) : (
                          <span className="text-ui-text-3">—</span>
                        )}
                        {rowErr[r.id] && (
                          <p
                            role="alert"
                            data-testid="row-error"
                            className="mt-0.5 text-[11px] font-medium text-ui-err"
                          >
                            {rowErr[r.id]}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-[12px] font-semibold text-ui-text-2">
                        {r.effectiveMethods.map((k) => plannedMethodCode(k, lang)).join(' · ') ||
                          '—'}
                      </td>
                      <td className="px-2 py-1.5">
                        {r.verifyingItems.length > 0 && (
                          <ul className="space-y-1">
                            {r.verifyingItems.map((it) => (
                              <li key={it.id} className="flex items-start justify-between gap-2">
                                <TestCell projectId={projectId} test={it} />
                                <TestStatusBadge status={it.verificationStatus} />
                              </li>
                            ))}
                          </ul>
                        )}
                        {r.verifyingActivities?.length > 0 && (
                          <div
                            className={`${r.verifyingItems.length > 0 ? 'mt-2 border-t border-ui-line pt-2 ' : ''}space-y-1`}
                          >
                            <div className="text-[11px] font-semibold text-ui-text-2">
                              {t('verificationActivity.title')}
                            </div>
                            <ul className="space-y-1" aria-label={t('verificationActivity.title')}>
                              {r.verifyingActivities.map((activity) => (
                                <li key={activity.id} className="space-y-0.5 text-[12px]">
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="font-semibold text-ui-text">
                                      {lang === 'en' ? activity.typeNameEn : activity.typeNameTr}
                                    </span>
                                    <TestStatusBadge status={activity.verdict} />
                                  </div>
                                  <div className="flex flex-wrap gap-x-2 text-ui-text-3">
                                    <span>{t(`chain.method.${activity.family}`)}</span>
                                    <time dateTime={activity.recordedAt}>
                                      {formatDateTime(activity.recordedAt)}
                                    </time>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busyDownload != null}
                                    onClick={() => downloadEvidence(activity.evidence)}
                                    className="ui-focus break-all text-left text-ui-accent underline disabled:opacity-50"
                                  >
                                    {activity.evidence.fileName}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {r.verifyingItems.length === 0 && !r.verifyingActivities?.length && (
                          <span className="text-ui-text-3">—</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        {busyRow === r.id ? (
                          <span className="text-[12px] text-ui-text-3">{t('chain.loading')}</span>
                        ) : (
                          <Badge tone={VERIFICATION_TONE[r.verification] || 'neutral'}>
                            {t(`chain.vm.verification.${r.verification}`)}
                          </Badge>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex flex-wrap gap-1">
                          {r.activityCoveragePartial && (
                            <Badge tone="warn" data-flag="activityCoveragePartial">
                              {t('verificationActivity.partialEvidence')}
                            </Badge>
                          )}
                          {r.flags.noMethod && (
                            <Badge tone="warn" data-flag="noMethod">
                              {t('chain.vm.flag.noMethod')}
                            </Badge>
                          )}
                          {r.flags.noVerifyingItem && (
                            <Badge tone="err" data-flag="noVerifyingItem">
                              {t('chain.vm.flag.noVerifyingItem')}
                            </Badge>
                          )}
                          {r.openDefects > 0 && (
                            <Badge
                              tone="err"
                              glyph="✕"
                              data-flag="openDefects"
                              title={t('s10.vm.openDefects.hint')}
                            >
                              {t('s10.vm.openDefects', { n: r.openDefects })}
                            </Badge>
                          )}
                        </div>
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
        {rep.next && rep.rows.length >= LOAD_ALL_MAX && (
          <p className="text-center text-[12px] text-ui-warn">
            {t('chain.loadAllCap', { n: LOAD_ALL_MAX })}
          </p>
        )}
      </div>
    </div>
  )
}
