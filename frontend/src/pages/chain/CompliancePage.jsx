// ============================================================================
//  CompliancePage.jsx — Uyum Matrisi (sayfa anahtarı: compliance). Seçilen belgenin madde
//  madde uyum durumu, gerekçe, açıklama, sorumlu ve karşılayan gereksinimler (06 §9).
//  Satır içi düzenleme (iyimser, expectedVersion), toplu atama, süzgeç, sunucu sayfalaması,
//  XLSX / DOCX dışa aktarma. Düzenleme izni: edit_compliance; yoksa salt okunur.
//  Hücre düzenleyicileri (durum hücresi, satır formu, toplu çubuk, hata alanı eşlemesi)
//  components/matrix/compliance/ altındadır; Bağ matrisi de aynılarını kullanır.
// ============================================================================
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { canExportDocumentScope } from '../../utils/documentExportScope.js'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button, EmptyState } from '../../components/ui/index.js'
import * as chain from '../../services/chainService.js'
import { foldLoose } from '../../utils/search.js'
import {
  ChainPageHeader,
  ErrorBanner,
  ExportButton,
  SpecLink,
  SummaryTile,
  clip,
} from '../../components/chain/ChainUi.jsx'
import {
  COMPLIANCE_STATUS_KEYS,
  COMPLIANCE_TONE,
  chainErrorText,
  warningsAfterSave,
} from '../../components/chain/chainUtils.js'
import { isCustomerDoc, useCustomerDocs } from '../../components/chain/useCustomerDocs.js'
import ComplianceStatusCell, {
  ComplianceWarnings,
} from '../../components/matrix/compliance/ComplianceStatusCell.jsx'
import ComplianceRowEditor from '../../components/matrix/compliance/ComplianceRowEditor.jsx'
import ComplianceBulkBar from '../../components/matrix/compliance/ComplianceBulkBar.jsx'
import {
  COMPLIANCE_WARN_CODES,
  complianceBody,
  complianceFailureKind,
} from '../../components/matrix/compliance/complianceErrors.js'
import SearchSelect from '../../components/common/SearchSelect.jsx'

const PAGE = 200
const BAR_COLOR = {
  compliant: 'bg-ui-ok',
  partial: 'bg-ui-warn',
  non_compliant: 'bg-ui-err',
  not_applicable: 'bg-ui-text-3',
  not_assessed: 'bg-ui-info',
}

export function StackedBar({ byStatus, total, labelOf }) {
  if (!total) return null
  return (
    <div
      role="img"
      data-testid="progress-bar"
      aria-label={COMPLIANCE_STATUS_KEYS.map((k) => `${labelOf(k)}: ${byStatus?.[k] ?? 0}`).join(
        ', ',
      )}
      className="ot-cubuk flex h-2.5 w-full overflow-hidden rounded-full bg-ui-surface-3"
    >
      {COMPLIANCE_STATUS_KEYS.map((k) => {
        const n = byStatus?.[k] || 0
        return n ? (
          <span
            key={k}
            data-seg={k}
            title={`${labelOf(k)}: ${n}`}
            className={BAR_COLOR[k]}
            style={{ width: `${(n / total) * 100}%` }}
          />
        ) : null
      })}
    </div>
  )
}

const ComplianceRowView = memo(function ComplianceRowView({
  row,
  canEdit,
  selected,
  editing,
  error,
  draft,
  members,
  labelOf,
  projectId,
  onToggle,
  onQuickStatus,
  onEdit,
  onSave,
  onCancel,
  t,
}) {
  const c = row.compliance
  return (
    <>
      <tr
        data-testid="compliance-row"
        data-req={row.requirementId}
        data-status={c.status}
        className={`border-b border-ui-line align-top ${selected ? 'bg-ui-accent-soft' : ''}`}
      >
        {canEdit && (
          <td className="w-7 px-1.5 py-1.5">
            <label className="ui-check-hit">
              <input
                type="checkbox"
                checked={selected}
                aria-label={t('chain.cmp.selectRow', { n: row.clauseNo || row.text_id })}
                onChange={() => {}}
                onClick={(e) => onToggle(row.requirementId, e.shiftKey)}
                className="h-3.5 w-3.5"
              />
            </label>
          </td>
        )}
        <td className="w-[168px] px-1.5 py-1.5">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-[12px] font-bold text-ui-text-2">
              {row.clauseNo || '—'}
            </span>
            {row.sectionNumber && (
              <span
                className="font-mono text-[11px] text-ui-text-3"
                title={t('chain.cmp.col.section')}
              >
                §{row.sectionNumber}
              </span>
            )}
          </div>
          <SpecLink
            projectId={projectId}
            documentId={row.documentId}
            requirementId={row.requirementId}
          >
            {row.text_id}
          </SpecLink>
        </td>
        <td className="px-1.5 py-1.5 text-[13px] leading-snug text-ui-text" title={row.text}>
          {clip(row.text, 260)}
        </td>
        <td className="w-[146px] px-1.5 py-1.5">
          <ComplianceStatusCell
            status={c.status}
            labelOf={labelOf}
            canEdit={canEdit}
            onChange={(v) => onQuickStatus(row, v)}
            ariaLabel={t('chain.cmp.statusOf', { n: row.clauseNo || row.text_id })}
          />
        </td>
        <td className="w-[150px] px-1.5 py-1.5 text-[12px] leading-snug text-ui-text-2">
          {c.justification ? clip(c.justification, 120) : <span className="text-ui-text-3">—</span>}
          {c.remark && (
            <span className="mt-0.5 block text-ui-text-3" title={c.remark}>
              {t('chain.cmp.col.remark')}: {clip(c.remark, 80)}
            </span>
          )}
        </td>
        <td className="w-[96px] px-1.5 py-1.5 text-[12px] text-ui-text-2">
          {c.responsibleName || '—'}
        </td>
        <td className="w-[210px] px-1.5 py-1.5">
          <div className="flex flex-wrap gap-1" data-testid="satisfied-by">
            {row.satisfiedBy.map((s) => (
              <SpecLink
                key={s.id}
                projectId={projectId}
                documentId={s.documentId}
                requirementId={s.id}
                title={`${s.title}${s.documentCode ? ` — ${s.documentCode}` : ''}`}
                className="rounded border border-ui-line bg-ui-surface-2 px-1 py-px leading-tight"
              >
                {s.text_id}
                {s.documentCode && (
                  <span className="ml-1 font-sans font-normal text-ui-text-3">
                    {s.documentCode}
                  </span>
                )}
              </SpecLink>
            ))}
            {row.satisfiedBy.length === 0 && <span className="text-ui-text-3">—</span>}
          </div>
        </td>
        <td className="w-[110px] px-1.5 py-1.5">
          <ComplianceWarnings warnings={row.warnings} t={t} />
        </td>
        {canEdit && (
          <td className="w-14 px-1.5 py-1.5 text-right">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onEdit(row.requirementId)}
              data-testid="edit-row"
            >
              {t('chain.cmp.edit')}
            </Button>
          </td>
        )}
      </tr>
      {editing && (
        <tr className="border-b border-ui-line bg-ui-surface-2">
          <td colSpan={canEdit ? 9 : 7} className="p-2">
            <ComplianceRowEditor
              row={row}
              members={members}
              labelOf={labelOf}
              error={error}
              draft={draft}
              onSave={(v) => onSave(row, v)}
              onCancel={onCancel}
              t={t}
            />
          </td>
        </tr>
      )}
    </>
  )
})

export default function CompliancePage() {
  const { t, lang } = useLang()
  const auth = useAuth()
  const { can } = auth
  const { assignees } = useApp()
  const { activeProjectId: projectId } = useProject()
  const [params, setParams] = useSearchParams()
  const {
    docs,
    loading: docsLoading,
    error: docsError,
  } = useCustomerDocs(projectId, {
    feature: null,
  })
  const trackedDocs = docs.filter((d) => isCustomerDoc(d))
  const members = useMemo(() => assignees || [], [assignees])
  const [systemTypes, setSystemTypes] = useState([])
  useEffect(() => {
    let live = true
    Promise.resolve()
      .then(() => chain.listDocumentTypes(projectId))
      .then(
        (r) =>
          live &&
          setSystemTypes(
            (r?.types || []).filter((x) => x.role === 'system' && x.isActive !== false),
          ),
      )
      .catch(() => {})
    return () => {
      live = false
    }
  }, [projectId])

  // null = ilk açılış, boş değer = izlenen belgelerin tamamı.
  const [selection, setSelection] = useState(params.get('doc'))
  const docId = selection ?? trackedDocs[0]?.id ?? docs[0]?.id ?? ''
  const tracked = docId ? trackedDocs.some((d) => d.id === docId) : trackedDocs.length > 0
  const canEdit = tracked && can('edit_compliance')

  const [filters, setFilters] = useState({ status: '', responsibleId: '', warning: '', query: '' })
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [statuses, setStatuses] = useState([])
  const [total, setTotal] = useState(0)
  const [next, setNext] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [editing, setEditing] = useState(null) // { id, error }
  const lastToggle = useRef(null)
  const epoch = useRef(0)

  const labelOf = useCallback(
    (key) => {
      const s = statuses.find((x) => x.key === key)
      return s?.label?.[lang === 'en' ? 'en' : 'tr'] || t(`chain.cstatus.${key}`)
    },
    [statuses, lang, t],
  )

  const queryParams = useMemo(() => {
    const p = {}
    if (docId) p.documentId = docId
    if (filters.status) p.status = filters.status
    if (filters.responsibleId) p.responsibleId = filters.responsibleId
    if (filters.warning) p.warning = filters.warning
    return p
  }, [docId, filters.status, filters.responsibleId, filters.warning])

  const load = useCallback(async () => {
    if (docsLoading || !docs.length) return
    const my = ++epoch.current
    setLoading(true)
    setError('')
    try {
      const r = await chain.getCompliance(projectId, { ...queryParams, limit: PAGE })
      if (my !== epoch.current) return
      setRows(r.data || [])
      setSummary(r.summary || null)
      setStatuses(r.statuses || [])
      setTotal(r.total ?? (r.data || []).length)
      setNext(r.nextCursor || null)
      setSelected(new Set())
      return r.data || []
    } catch (e) {
      if (my === epoch.current) setError(chainErrorText(e, t))
      return null
    } finally {
      if (my === epoch.current) setLoading(false)
    }
  }, [projectId, queryParams, docsLoading, docs.length, t])
  useEffect(() => {
    load()
  }, [load])

  const loadMore = async () => {
    const my = epoch.current
    setLoadingMore(true)
    try {
      const r = await chain.getCompliance(projectId, { ...queryParams, limit: PAGE, cursor: next })
      if (my !== epoch.current) return
      setRows((cur) => [...cur, ...(r.data || [])])
      setNext(r.nextCursor || null)
    } catch (e) {
      if (my === epoch.current) setError(chainErrorText(e, t))
    } finally {
      setLoadingMore(false)
    }
  }

  const refreshSummary = useCallback(async () => {
    const my = epoch.current
    try {
      const r = await chain.getCompliance(projectId, { ...queryParams, limit: 1 })
      if (my !== epoch.current) return
      setSummary(r.summary || null)
      setTotal(r.total ?? 0)
    } catch {
      /* özet yenilenemedi: tablo geçerli kalır */
    }
  }, [projectId, queryParams])

  const visible = useMemo(() => {
    const q = foldLoose(filters.query).trim()
    if (!q) return rows
    return rows.filter((r) =>
      foldLoose(`${r.text} ${r.clauseNo || ''} ${r.text_id} ${r.sectionNumber}`).includes(q),
    )
  }, [rows, filters.query])

  const replaceRow = (id, fn) =>
    setRows((cur) => cur.map((r) => (r.requirementId === id ? fn(r) : r)))

  // İyimser kayıt: satır hemen güncellenir; hata olursa eski hâl geri gelir ve düzenleyici hatayla açılır.
  // Sürüm çakışmasında liste yeniden yüklenir ve düzenleyici kullanıcının girdiği değerlerle (taslak) açılır;
  // yeniden kaydetme yeni sürümle gider.
  const save = useCallback(
    async (row, patch, { fromEditor = false } = {}) => {
      if (!canEdit) return
      const my = epoch.current
      const before = row
      const c = row.compliance
      const body = complianceBody(c, patch)
      const respName = body.responsibleId
        ? members.find((m) => m.id === body.responsibleId)?.name || c.responsibleName
        : null
      replaceRow(row.requirementId, (r) => ({
        ...r,
        compliance: {
          ...r.compliance,
          status: body.status,
          justification: body.justification,
          remark: body.remark,
          responsibleId: body.responsibleId,
          responsibleName: respName ?? null,
        },
      }))
      try {
        const res = await chain.putCompliance(projectId, row.requirementId, body)
        if (my !== epoch.current) return
        replaceRow(row.requirementId, (r) => ({
          ...r,
          compliance: {
            ...r.compliance,
            ...res,
            responsibleName: respName ?? r.compliance.responsibleName,
          },
          warnings: warningsAfterSave(r, res.status, res.justification, res.remark),
        }))
        setEditing(null)
        refreshSummary()
      } catch (e) {
        if (my !== epoch.current) return
        replaceRow(row.requirementId, () => before)
        const kind = complianceFailureKind(e, { fromEditor })
        if (kind === 'conflict') {
          setEditing(null)
          load().then((fresh) => {
            if (fresh?.some((x) => x.requirementId === row.requirementId))
              setEditing({ id: row.requirementId, error: e, draft: body })
            else setError(chainErrorText(e, t))
          })
        } else if (kind === 'editor') {
          // Kullanıcının girdiği değerler korunur: düzenleyici bunlarla açılır.
          setEditing({ id: row.requirementId, error: e, draft: body })
        } else {
          setError(chainErrorText(e, t))
        }
      }
    },
    [canEdit, projectId, members, refreshSummary, load, t],
  )

  // Hızlı durum: kural hatası (gerekçe / açıklama) olursa düzenleyici hatayla açılır.
  const quickStatus = useCallback(
    (row, status) => {
      // Düzenleyiciyi hemen açıp hatayı orada göstermek için sadece gerekçe/açıklama gereken durumlarda ön açma yok:
      // sunucu karar verir (tek doğruluk kaynağı).
      save(row, { status })
    },
    [save],
  )

  const toggle = useCallback(
    (id, range) => {
      setSelected((cur) => {
        const next = new Set(cur)
        const ids = visible.map((r) => r.requirementId)
        if (range && lastToggle.current && ids.includes(lastToggle.current)) {
          const a = ids.indexOf(lastToggle.current)
          const b = ids.indexOf(id)
          const on = !cur.has(id)
          for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
            if (on) next.add(ids[i])
            else next.delete(ids[i])
          }
        } else if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      lastToggle.current = id
    },
    [visible],
  )

  // --- Toplu atama (ComplianceBulkBar: PATCH /compliance, requirementId'ye göre tekil, en çok 500) ---
  const versionOf = useCallback(
    (id) => rows.find((x) => x.requirementId === id)?.compliance.version ?? 0,
    [rows],
  )
  const labelOfId = useCallback(
    (id) => {
      const r = rows.find((x) => x.requirementId === id)
      return r ? r.clauseNo || r.text_id : ''
    },
    [rows],
  )

  const setFilter = (k, v) => setFilters((f) => ({ ...f, [k]: v }))
  const total0 = summary?.total || 0
  const warnings = summary?.warnings || {}

  const pickDoc = (id) => {
    if (id === docId) return
    epoch.current += 1
    setSelection(id)
    setRows([])
    setEditing(null)
    setSelected(new Set())
    setNext(null)
    setSummary(null)
    setTotal(0)
    const sp = new URLSearchParams(params)
    if (id) sp.set('doc', id)
    else sp.delete('doc')
    setParams(sp, { replace: true })
  }
  const canExport =
    !docsLoading && (docId ? canExportDocumentScope(projectId, [docId], docs, auth) : tracked)
  const exportParams = { ...(docId ? { documentId: docId } : {}), lang }
  // İzlenmeyen tek belgeyi müşteri/sistem çifti olarak gösterme.
  const typeText = (x) => (x?.name ? `${x.name} (${x.shortCode})` : '')
  const sources = docId ? docs.filter((d) => d.id === docId) : trackedDocs
  const customerText = [...new Set(sources.map((d) => typeText(d.type)))].filter(Boolean).join(', ')
  const systemText = tracked ? systemTypes.map(typeText).filter(Boolean).join(', ') : ''
  const between = customerText
    ? systemText
      ? t('chain.cmp.between', { customer: customerText, system: systemText })
      : customerText
    : ''
  const headerSub = between ? (
    <>
      <span className="font-semibold text-ui-text-2" data-testid="cmp-between">
        {between}
      </span>
      {' · '}
      {t('chain.cmp.sub')}
    </>
  ) : (
    t('chain.cmp.sub')
  )

  if (!docsLoading && docs.length === 0)
    return (
      <>
        <ChainPageHeader title={t('chain.cmp.title')} sub={t('chain.cmp.sub')} />
        {docsError ? (
          <ErrorBanner className="mb-3">{chainErrorText(docsError, t)}</ErrorBanner>
        ) : (
          <EmptyState title={t('chain.cmp.noDocs')} hint={t('chain.cmp.noDocsHint')} />
        )}
      </>
    )

  const cols = canEdit ? 9 : 7

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${FILL_PAGE}`} data-testid="compliance-page">
      <ChainPageHeader
        title={t('chain.cmp.title')}
        sub={headerSub}
        actions={
          <>
            <SearchSelect
              value={docId}
              onChange={(e) => pickDoc(e.target.value)}
              aria-label={t('chain.cmp.sourceDoc')}
              data-testid="doc-picker"
              className="ui-focus h-8 max-w-[260px] rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
            >
              {trackedDocs.length > 0 && <option value="">{t('chain.cmp.trackedDocs')}</option>}
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </SearchSelect>
            {canExport && (
              <ExportButton
                projectId={projectId}
                path={chain.complianceExportPath}
                params={{ ...exportParams, format: 'xlsx' }}
                fallbackName="teknik-ister-dogrulama-matrisi.xlsx"
                label="XLSX"
                onError={setError}
                testId="export-xlsx"
              />
            )}
            {canExport && (
              <ExportButton
                projectId={projectId}
                path={chain.complianceExportPath}
                params={{ ...exportParams, format: 'docx' }}
                fallbackName="teknik-ister-dogrulama-matrisi.docx"
                label="DOCX"
                onError={setError}
                testId="export-docx"
              />
            )}
          </>
        }
      />
      <ErrorBanner className="mb-3" onDismiss={() => setError('')}>
        {error}
      </ErrorBanner>

      {summary && (
        <div className="space-y-2 pb-3" data-testid="compliance-summary">
          <div className="flex flex-wrap gap-2">
            <SummaryTile label={t('chain.cmp.total')} value={total0} testId="tile-total" />
            {COMPLIANCE_STATUS_KEYS.map((k) => (
              <SummaryTile
                key={k}
                testId={`tile-${k}`}
                label={labelOf(k)}
                value={summary.byStatus?.[k] ?? 0}
                tone={COMPLIANCE_TONE[k] === 'neutral' ? 'neutral' : COMPLIANCE_TONE[k]}
                active={filters.status === k}
                onClick={() => setFilter('status', filters.status === k ? '' : k)}
              />
            ))}
          </div>
          <StackedBar byStatus={summary.byStatus} total={total0} labelOf={labelOf} />
        </div>
      )}

      <div
        role="toolbar"
        aria-label={t('chain.cmp.filters')}
        className="flex flex-wrap items-center gap-2 pb-3"
      >
        <input
          type="search"
          value={filters.query}
          onChange={(e) => setFilter('query', e.target.value)}
          data-ot-arama=""
          placeholder={t('chain.cmp.search')}
          aria-label={t('chain.cmp.search')}
          className="ui-focus h-8 w-48 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
        />
        <select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          aria-label={t('chain.cmp.col.status')}
          data-testid="filter-status"
          className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
        >
          <option value="">{t('chain.cmp.allStatuses')}</option>
          {COMPLIANCE_STATUS_KEYS.map((k) => (
            <option key={k} value={k}>
              {labelOf(k)}
            </option>
          ))}
        </select>
        <SearchSelect
          value={filters.responsibleId}
          onChange={(e) => setFilter('responsibleId', e.target.value)}
          aria-label={t('chain.cmp.col.responsible')}
          data-testid="filter-responsible"
          className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
        >
          <option value="">{t('chain.cmp.allResponsible')}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name || m.username}
            </option>
          ))}
        </SearchSelect>
        <select
          value={filters.warning}
          onChange={(e) => setFilter('warning', e.target.value)}
          aria-label={t('chain.cmp.col.warnings')}
          data-testid="filter-warning"
          className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[12px] text-ui-text"
        >
          <option value="">{t('chain.cmp.allWarnings')}</option>
          {COMPLIANCE_WARN_CODES.map((w) => (
            <option key={w} value={w}>
              {t(`chain.cmp.warn.${w}`)} ({warnings[w] ?? 0})
            </option>
          ))}
        </select>
        <span className="ml-auto text-[12px] text-ui-text-3" data-testid="row-count">
          {t('chain.cmp.shown', { n: visible.length, total })}
        </span>
      </div>

      {canEdit && selected.size > 0 && (
        <ComplianceBulkBar
          projectId={projectId}
          selectedIds={selected}
          versionOf={versionOf}
          labelOfId={labelOfId}
          members={members}
          labelOf={labelOf}
          onStart={() => setError('')}
          onApplied={() => load()}
          onError={(text) => setError(text)}
          onDeselect={() => setSelected(new Set())}
          t={t}
        />
      )}

      <div className={FILL_SCROLL}>
        <div className="overflow-x-auto rounded-md border border-ui-line bg-ui-surface">
          <table
            className="w-full min-w-[1120px] border-collapse text-left"
            aria-label={t('chain.cmp.title')}
            aria-busy={loading}
          >
            <thead className="sticky top-0 z-10 bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              <tr className="border-b border-ui-line">
                {canEdit && (
                  <th className="w-7 px-1.5 py-1">
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        aria-label={t('chain.cmp.selectAll')}
                        checked={
                          visible.length > 0 && visible.every((r) => selected.has(r.requirementId))
                        }
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? new Set(visible.map((r) => r.requirementId))
                              : new Set(),
                          )
                        }
                        className="h-3.5 w-3.5"
                      />
                    </label>
                  </th>
                )}
                <th scope="col" className="w-[168px] px-1.5 py-1">
                  {t('chain.cmp.col.clause')} / {t('chain.cmp.col.code')}
                </th>
                <th scope="col" className="px-1.5 py-1">
                  {t('chain.cmp.col.text')}
                </th>
                <th scope="col" className="w-[146px] px-1.5 py-1">
                  {t('chain.cmp.col.status')}
                </th>
                <th scope="col" className="w-[150px] px-1.5 py-1">
                  {t('chain.cmp.col.justification')}
                </th>
                <th scope="col" className="w-[96px] px-1.5 py-1">
                  {t('chain.cmp.col.responsible')}
                </th>
                <th scope="col" className="w-[210px] px-1.5 py-1">
                  {t('chain.cmp.col.satisfiedBy')}
                </th>
                <th scope="col" className="w-[110px] px-1.5 py-1">
                  {t('chain.cmp.col.warnings')}
                </th>
                {canEdit && <th className="w-14" />}
              </tr>
            </thead>
            <tbody>
              {!loading && !error && visible.length === 0 && (
                <tr>
                  <td colSpan={cols} className="px-3 py-10 text-center text-[13px] text-ui-text-3">
                    {t(
                      docId && summary?.total === 0
                        ? 'matrix.emptyRequirements'
                        : 'chain.cmp.empty',
                    )}
                  </td>
                </tr>
              )}
              {visible.map((r) => (
                <ComplianceRowView
                  key={r.requirementId}
                  row={r}
                  canEdit={canEdit}
                  selected={selected.has(r.requirementId)}
                  editing={canEdit && editing?.id === r.requirementId}
                  error={editing?.id === r.requirementId ? editing.error : null}
                  draft={editing?.id === r.requirementId ? editing.draft : null}
                  members={members}
                  labelOf={labelOf}
                  projectId={projectId}
                  onToggle={toggle}
                  onQuickStatus={quickStatus}
                  onEdit={(id) => setEditing({ id, error: null })}
                  onSave={(row, v) => save(row, v, { fromEditor: true })}
                  onCancel={() => setEditing(null)}
                  t={t}
                />
              ))}
            </tbody>
          </table>
        </div>
        {next && (
          <div className="py-3 text-center">
            <Button onClick={loadMore} loading={loadingMore} data-testid="load-more">
              {t('chain.loadMore', { n: Math.max(total - rows.length, 0) })}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
