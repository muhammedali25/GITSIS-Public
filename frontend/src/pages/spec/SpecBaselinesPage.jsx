// ============================================================================
//  SpecBaselinesPage.jsx — Belge baseline'ları tam sayfası (sayfa anahtarı: spec-baselines).
//  Sol: belgenin baseline'ları (imza durumu, eylemler). Sağ: Ayrıntı (imza tablosu, zincir uyumu,
//  ana hat) ve Karşılaştır (baseline ↔ baseline / güncel, kırmızı çizgi, dışa aktarma, toplu dönüş).
//  Adres: ?doc=<belge>&baselineId=&tab=detail|compare&from=&to=&sign=1 (bildirim / görev kutusu derin bağı).
//  `doc` yoksa dokümanlar listelenir.
// ============================================================================
import { useBaselineExportDocument } from '../../components/baselines/useBaselineExportDocument.js'
import { useExpertModule } from '../../hooks/useExpertModules.js'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, EmptyState, Tabs, tabPanelProps, SkeletonRows } from '../../components/ui/index.js'
import { themed } from '../../components/common/actionIcons.js'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
import { IconArrowLeft, IconChevron } from '../../components/common/Icons.jsx'
import { IconDocLock } from '../../components/common/glyphs.jsx'
import { FILL_PAGE, FILL_SCROLL, LIST_HEAD } from '../../components/common/pageClasses.js'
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
import { specErrorText } from '../../services/specDocumentsService.js'
import { versionNumber } from '../../utils/docRevision.js'
import { projectPath } from '../../utils/routes.js'
import useQdmsWorkflow from '../../components/qdms/useQdmsWorkflow.js'
import { qdmsText } from '../../i18n/qdms.js'
import {
  auditBaselinesForDocument,
  auditPackageCreateSearch,
} from '../auditPackages/auditPackageEntries.js'

const BackIcon = themed(null, IconArrowLeft)

/** Doküman seçilmemişken: başlık ve dokümanlar. */
function DocumentPicker({ documents, loading, error, reload, onNavigate }) {
  const { t } = useLang()
  const title = t('bl.page.listTitle')
  return (
    <div className={`flex h-full min-h-0 flex-col ${FILL_PAGE}`} data-testid="spec-baselines-page">
      <div className="gx-page-bar mb-3">
        <HeadingHelp title={title} help={t('bl.page.listHelp')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{title}</h1>
        </HeadingHelp>
      </div>
      <div className={FILL_SCROLL}>
        <div className="card overflow-hidden">
          {documents.length > 0 ? (
            <ul
              className="divide-y divide-ui-line"
              aria-label={t('bl.page.pickDoc')}
              data-testid="bl-pick-doc"
            >
              {documents.map((x) => (
                <li key={x.id}>
                  <Link
                    to={{ search: `?doc=${encodeURIComponent(x.id)}` }}
                    className="ui-focus flex min-h-11 items-center gap-3 px-4 text-[13px] hover:bg-ui-surface-2 focus-visible:![outline-offset:-2px]"
                    data-testid={`bl-doc-${x.code}`}
                  >
                    <span className="w-16 shrink-0 truncate font-mono text-xs font-semibold text-ui-accent-soft-fg">
                      {x.code}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium text-ui-text">
                      {x.title}
                    </span>
                    {x.lastBaselineLabel && (
                      <span className="shrink-0 text-xs text-ui-text-2">
                        {t('bl.page.last', { v: versionNumber(x.lastBaselineLabel) })}
                      </span>
                    )}
                    <IconChevron
                      size={14}
                      aria-hidden="true"
                      className="-mr-[5px] shrink-0 text-ui-text-3"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          ) : error ? (
            <div role="alert" className="flex items-center gap-3 px-4 py-3 text-sm text-ui-err">
              {specErrorText(error, t, 'spec.list.error')}
              <Button size="sm" onClick={reload}>
                {t('app.retry')}
              </Button>
            </div>
          ) : loading ? (
            <SkeletonRows rows={4} label={t('app.loading')} />
          ) : (
            <EmptyState
              title={t('sn.out.docs.empty')}
              action={
                <Button variant="primary" onClick={() => onNavigate?.('spec-documents')}>
                  {t('sn.out.docs.toChain')}
                </Button>
              }
            />
          )}
        </div>
      </div>
    </div>
  )
}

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
  const list = useSpecDocuments(projectId)
  const { documents, truncated, error: documentsError } = list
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

  const exportDoc = useBaselineExportDocument({
    projectId,
    docId,
    doc,
    currentUserId: currentUser?.id,
    lookupDocument: Boolean(!doc && (truncated || documentsError)),
    onError: d.onError,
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

  if (!docId) return <DocumentPicker {...list} onNavigate={onNavigate} />

  const emptyList = (
    <EmptyState
      icon={<IconDocLock size={32} />}
      className="min-h-full"
      title={t('bl.list.empty')}
      hint={
        <>
          {isProjectLead && !readOnly ? t('bl.list.emptyHint') : t('bl.list.emptyHintMember')}
          <span className="mt-1 block">{t('bl.list.emptyHistory')}</span>
        </>
      }
    />
  )
  // Hiç kayıt yokken iki boş sütun yerine tek açıklama durur.
  const none = !api.loading && !api.error && !api.data.length && !baselineId && tab === 'detail'

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="spec-baselines-page">
      <header className="gx-page-bar mx-3 mb-3 mt-[max(0px,calc(0.5rem-var(--gx-gap,0px)))]">
        <div className="flex min-w-0 !flex-nowrap items-center gap-2">
          {doc && (
            <span className="shrink-0 rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg">
              {doc.code}
            </span>
          )}
          <h1 className="min-w-0 text-base font-bold tracking-tight text-ui-text sm:truncate">
            {t('bl.page.title')}
            {doc && <span data-preserve-case=""> — {doc.title}</span>}
          </h1>
        </div>
        <BaselineChip last={api.lastBaseline} changed={api.changedSinceBaseline} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Link
            to={`/p/${encodeURIComponent(projectId)}/spec-document?doc=${encodeURIComponent(docId)}`}
            className="ui-focus inline-flex h-8 items-center rounded-md border border-ui-field px-3 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
            data-testid="bl-back"
            data-icon-only=""
          >
            <BackIcon size={16} />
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

      {none ? (
        <div className="card mx-3 mb-3 min-h-0 flex-1 overflow-auto">{emptyList}</div>
      ) : (
        <div className="mx-3 mb-3 grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[25rem_minmax(0,1fr)]">
          <aside
            aria-label={t('bl.panel.title')}
            className="card flex min-h-0 flex-col overflow-hidden"
          >
            <div className={`${LIST_HEAD} min-h-12`}>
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
                emptyList
              ) : (
                <BaselineList
                  projectId={projectId}
                  docId={docId}
                  doc={exportDoc}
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

          <main className="card flex min-h-0 flex-col overflow-hidden">
            <Tabs
              idPrefix="blpage"
              ariaLabel={t('bl.page.tabs')}
              value={tab}
              onChange={(k) => set({ tab: k })}
              testIdPrefix="blpage-tab-"
              className="mx-4 my-1.5 shrink-0 self-start"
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
                  <EmptyState
                    icon={<IconDocLock size={32} />}
                    className="min-h-full"
                    title={t('bl.page.noSelection')}
                    hint={t('bl.page.noSelectionHint')}
                  />
                )
              ) : (
                <div className="p-4">
                  <CompareView
                    projectId={projectId}
                    doc={exportDoc}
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
      )}
      {d.dialogs}
    </div>
  )
}
