// ============================================================================
//  SpecBaselinesPage.jsx — Belge baseline'ları tam sayfası (sayfa anahtarı: spec-baselines).
//  Sol: belgenin baseline'ları (imza durumu, eylemler). Sağ: Ayrıntı (imza tablosu, zincir uyumu,
//  ana hat) ve Karşılaştır (baseline ↔ baseline / güncel, kırmızı çizgi, dışa aktarma, toplu dönüş).
//  Adres: ?doc=<belge>&baselineId=&tab=detail|compare&from=&to=&sign=1 (bildirim / görev kutusu derin bağı).
// ============================================================================
import { useExpertModule } from '../../hooks/useExpertModules.js'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  Button,
  EmptyState,
  Select,
  Tabs,
  tabPanelProps,
  SkeletonRows,
} from '../../components/ui/index.js'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import { useShell } from '../../components/shell/ShellContext.jsx'
import { useDocBaselines } from '../../components/baselines/useDocBaselines.js'
import BaselineList from '../../components/baselines/BaselineList.jsx'
import BaselineChip from '../../components/baselines/BaselineChip.jsx'
import BaselineDetail from '../../components/baselines/BaselineDetail.jsx'
import CompareView from '../../components/baselines/CompareView.jsx'
import { useBaselineDialogs } from '../../components/baselines/BaselineDialogs.jsx'
import { baselineSignaturesReadOnly } from '../../components/baselines/baselineUtils.js'
import { LIVE } from '../../services/docBaselineService.js'
import { projectPath } from '../../utils/routes.js'
import useQdmsWorkflow from '../../components/qdms/useQdmsWorkflow.js'
import { qdmsText } from '../../i18n/qdms.js'
import {
  auditBaselinesForDocument,
  auditPackageCreateSearch,
} from '../auditPackages/auditPackageEntries.js'

export default function SpecBaselinesPage({ onNavigate }) {
  const { projectId } = useApp()
  const { isProjectLead, currentUser, can } = useAuth()
  const { t, lang } = useLang()
  const shell = useShell()
  const [params, setParams] = useSearchParams()
  const docId = params.get('doc')
  const workflow = useQdmsWorkflow(projectId, docId, currentUser?.id)
  const baselineId = params.get('baselineId')
  const tab = params.get('tab') === 'compare' ? 'compare' : 'detail'
  const autoSign = params.get('sign') === '1'
  const { documents, truncated, error: documentsError } = useSpecDocuments(projectId)
  const doc = useMemo(() => documents.find((d) => d.id === docId) || null, [documents, docId])
  const readOnly = Boolean(workflow.data?.managed || doc?.rights?.qdmsManaged)
  const qdmsBaselineId = workflow.data?.managed ? workflow.data.baselineId : undefined
  const signaturesReadOnly = baselineSignaturesReadOnly(readOnly, qdmsBaselineId, baselineId)
  const api = useDocBaselines(projectId, docId, { includeSafety: true })
  const [showSafety, setShowSafety] = useState(false)
  const [selected, setSelected] = useState([])

  const set = (patch) =>
    setParams(
      (p) => {
        const x = new URLSearchParams(p)
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === undefined || v === '') x.delete(k)
          else x.set(k, v)
        }
        return x
      },
      { replace: true },
    )

  const d = useBaselineDialogs({
    readOnly,
    qdmsBaselineId,
    projectId,
    doc,
    reload: api.reload,
    onAfterRestore: () => {},
  })

  useEffect(() => {
    if (!doc || !shell?.setPageCrumbs) return undefined
    shell.setPageCrumbs([
      {
        label: doc.code,
        title: doc.title,
        mono: true,
        onClick: () => onNavigate?.('spec-document', `doc=${encodeURIComponent(doc.id)}`),
      },
      { label: t('bl.page.crumb') },
    ])
    return () => shell.setPageCrumbs(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.code, doc?.title])

  const rows = api.data.filter((b) => showSafety || b.kind !== 'safety')
  const officialBaselines = auditBaselinesForDocument(api.data, docId)
  const packageBaselineId = officialBaselines.find((b) => b.id === baselineId)?.id
  // Denetim paketi uzman modüldür (varsayılan kapalı): kapalıyken oluşturma bağlantısı sunulmaz.
  const auditModuleOn = useExpertModule('auditPackage', projectId)
  const canPackage =
    auditModuleOn &&
    isProjectLead &&
    can?.('read') &&
    doc &&
    !api.loading &&
    !api.error &&
    officialBaselines.length > 0
  const toggleSelect = (id) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-2)))
  const compareSelected = () => {
    if (!selected.length) return
    // iki seçim: eski -> yeni (oluşturma zamanına göre); tek seçim: güncel ile
    const objs = selected.map((id) => api.data.find((b) => b.id === id)).filter(Boolean)
    objs.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    set({
      tab: 'compare',
      from: objs[0].id,
      to: objs[1]?.id || LIVE,
    })
  }

  // Derin bağ ?sign=1: baseline'ı seç ve imza penceresini aç (bir kez).
  const [signAuto, setSignAuto] = useState(false)
  useEffect(() => {
    if (!signaturesReadOnly && autoSign && baselineId && !api.loading && !signAuto) {
      const b = api.data.find((x) => x.id === baselineId && x.kind !== 'safety')
      if (b) {
        setSignAuto(true)
        d.openSign(b, true)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSign, baselineId, api.loading, api.data.length, signaturesReadOnly])

  if (!docId) {
    return (
      <div className="p-6" data-testid="spec-baselines-page">
        <EmptyState
          title={t('bl.page.pickDoc')}
          action={
            <Select
              value=""
              onChange={(e) => e.target.value && set({ doc: e.target.value })}
              aria-label={t('bl.page.pickDoc')}
              data-testid="bl-pick-doc"
              className="min-w-[260px]"
            >
              <option value="">{t('bl.page.pickDoc')}</option>
              {documents.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.code} — {x.title}
                </option>
              ))}
            </Select>
          }
        />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="spec-baselines-page">
      <header className="gx-page-bar mx-3 my-2">
        {doc && (
          <span className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg">
            {doc.code}
          </span>
        )}
        <h1 className="min-w-0 truncate text-lg font-bold text-ui-text">
          {t('bl.page.title')}
          {doc && <span data-preserve-case=""> — {doc.title}</span>}
        </h1>
        <BaselineChip last={api.lastBaseline} changed={api.changedSinceBaseline} open />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Link
            to={`/p/${encodeURIComponent(projectId)}/spec-document?doc=${encodeURIComponent(docId)}`}
            className="ui-focus inline-flex h-8 items-center rounded-md border border-ui-field px-3 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
            data-testid="bl-back"
          >
            {t('bl.page.back')}
          </Link>
          {canPackage && (
            <Link
              to={`${projectPath(projectId, 'audit-packages')}?${auditPackageCreateSearch(doc.id, packageBaselineId)}`}
              className="ui-focus inline-flex h-8 items-center rounded-md border border-ui-field px-3 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
              data-testid="baseline-create-audit-package"
            >
              {t('auditPackage.new')}
            </Link>
          )}
          {readOnly && <p className="text-xs text-ui-text-2">{qdmsText(lang)('readOnly')}</p>}
          {readOnly && workflow.unavailable && (
            <Button size="sm" onClick={() => workflow.refresh(true)}>
              {qdmsText(lang)('refresh')}
            </Button>
          )}
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[400px_1fr]">
        <aside
          aria-label={t('bl.panel.title')}
          className="flex min-h-0 flex-col border-b border-ui-line bg-ui-surface lg:border-b-0 lg:border-r"
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-ui-line px-3 py-2">
            <Button
              size="sm"
              disabled={selected.length === 0}
              onClick={compareSelected}
              data-testid="bl-compare-selected"
            >
              {selected.length === 2 ? t('bl.list.compareTwo') : t('bl.list.compareLive')}
            </Button>
            <label className="ml-auto flex items-center gap-1.5 text-xs text-ui-text-2">
              <input
                type="checkbox"
                checked={showSafety}
                onChange={(e) => setShowSafety(e.target.checked)}
                data-testid="baseline-show-safety"
              />
              {t('bl.panel.showSafety')}
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {api.error && (
              <p
                role="alert"
                className="m-2 rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
              >
                {api.error.message}
              </p>
            )}
            {api.loading ? (
              <SkeletonRows rows={4} label={t('app.loading')} />
            ) : rows.length === 0 ? (
              <EmptyState
                title={t('bl.list.empty')}
                hint={
                  isProjectLead && !readOnly ? t('bl.list.emptyHint') : t('bl.list.emptyHintMember')
                }
              />
            ) : (
              <BaselineList
                projectId={projectId}
                docId={docId}
                doc={doc}
                lookupDocument={Boolean(!doc && (truncated || documentsError))}
                baselines={rows}
                currentUserId={currentUser?.id}
                readOnly={readOnly}
                qdmsBaselineId={qdmsBaselineId}
                isLead={!readOnly && isProjectLead}
                selected={selected}
                activeId={baselineId}
                onToggleSelect={toggleSelect}
                onCompare={(b) => set({ tab: 'compare', from: b.id, to: LIVE })}
                onOpen={(b) => set({ baselineId: b.id, tab: 'detail', sign: null })}
                onSign={(b) => {
                  set({ baselineId: b.id, tab: 'detail', sign: null })
                  d.openSign(b)
                }}
                onRestore={d.openRestore}
                onConsistency={d.openConsistency}
                onError={d.onError}
              />
            )}
          </div>
        </aside>

        <main className="flex min-h-0 flex-col overflow-hidden bg-ui-bg">
          <Tabs
            idPrefix="blpage"
            ariaLabel={t('bl.page.tabs')}
            value={tab}
            onChange={(k) => set({ tab: k })}
            testIdPrefix="blpage-tab-"
            className="px-3"
            tabs={[
              { key: 'detail', label: t('bl.page.tab.detail') },
              { key: 'compare', label: t('bl.page.tab.compare') },
            ]}
          />
          <div className="min-h-0 flex-1 overflow-y-auto" {...tabPanelProps('blpage', tab)}>
            {tab === 'detail' ? (
              baselineId ? (
                <BaselineDetail
                  key={baselineId}
                  projectId={projectId}
                  docId={docId}
                  baselineId={baselineId}
                  readOnly={readOnly}
                  signaturesReadOnly={signaturesReadOnly}
                  isLead={!readOnly && isProjectLead}
                  onChanged={() => api.reload()}
                  onCompare={(b) => set({ tab: 'compare', from: b.id, to: LIVE })}
                  onRestore={d.openRestore}
                />
              ) : (
                <EmptyState title={t('bl.page.noSelection')} hint={t('bl.page.noSelectionHint')} />
              )
            ) : (
              <div className="p-4">
                <CompareView
                  projectId={projectId}
                  docId={docId}
                  baselines={api.data}
                  initialFrom={params.get('from') || api.lastBaseline?.id || ''}
                  initialTo={params.get('to') || LIVE}
                  key={workflow.scope + ':' + readOnly}
                  isLead={!readOnly && isProjectLead}
                  onChanged={() => api.reload()}
                  onRestore={d.openRestore}
                  onError={d.onError}
                />
              </div>
            )}
          </div>
        </main>
      </div>
      {d.dialogs}
    </div>
  )
}
