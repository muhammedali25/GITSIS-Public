import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  SpecDocuments.jsx — "Şartname ve Belgeler" ana sayfası. İki görünüm:
//    Belge haritası (varsayılan; denetim/belge-haritasi/SOZLESME.md §5): serbest blok diyagramı;
//      belgeler bloklar, belge bağları (karşılar / doğrular / atıf yapar) oklar
//      (components/docmap/). Eski V diyagramının yerini alır.
//    Liste: projenin belgeleri belge tipine (profildeki sırayla) göre gruplu; kayıtlı görünüm /
//      "Düzen"; sorgu satırı; özellikler / silme.
//  "Yeni belge" her görünümde tek yerdedir: haritada araç kümesinde, listede sayfa başında.
//  İkisinde de: belgesiz madde sayısı uyarısı, belgesiz gereksinim / testler ve
//  "bir belgeye yerleştir" (tek yerleştirme yeri), açılış sayfası tercihi. Veri: /spec-documents, /document-types, /spec-documents/unfiled
//  (sözleşme §1–§2). Görünüm: adresteki `?view=diagram|list|network`, yoksa kullanıcı tercihi.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { moveToBin } from '../../utils/navigationMotion.js'
import { recordLabel } from '../../utils/format.js'
import { useCreateIntent } from '../../hooks/useCreateIntent.js'
import {
  Button,
  EmptyState,
  SkeletonRows,
  Tabs,
  tabPanelProps,
  VocabBadge,
} from '../../components/ui/index.js'
import { IconAlert, IconInfo, IconPlus } from '../../components/common/Icons.jsx'
import { typeAllowsKind } from '../../components/spec/documentModel.js'
import { isDedicatedType } from '../../utils/docTypeFeatures.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import ItemStatusBadge from '../../components/approval/ItemStatusBadge.jsx'
import useQdmsWorkflow, { qdmsPolicy } from '../../components/qdms/useQdmsWorkflow.js'
import { qdmsText } from '../../i18n/qdms.js'
import ReopenDocumentDialog, {
  canReopenDocument,
} from '../../components/approval/ReopenDocumentDialog.jsx'
import { decisionIndex } from '../../utils/itemStatus.js'
import DocumentMap from '../../components/docmap/DocumentMap.jsx'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import { documentMenus } from '../../i18n/documentMenus.js'
import DuplicateDialog from '../../components/docmap/DuplicateDialog.jsx'
import Modal from '../../components/common/Modal.jsx'
import DocumentRelations from '../../components/overview/DocumentRelations.jsx'
import { useProjectName } from '../../components/docmap/useProjectName.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import { useDocumentClasses } from '../../context/documentClassification.js'
import NewDocumentDialog from '../../components/spec/NewDocumentDialog.jsx'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'
import GettingStarted from '../../components/shell/GettingStarted.jsx'
import StageBadge from '../../components/spec/StageBadge.jsx'
import { documentVersion, comparisonSearch } from '../../components/spec/docStage.js'
import {
  DocumentPickerDialog,
  DocumentPropertiesDialog,
} from '../../components/spec/NodeDialogs.jsx'
import {
  invalidateSpecDocuments,
  useDocumentTypes,
  useSpecDocuments,
} from '../../components/spec/useSpecResources.js'
import {
  deleteSpecDocument,
  listUnfiled,
  placeRequirements,
  specErrorText,
} from '../../services/specDocumentsService.js'
import { emitApiError, emitNotice } from '../../utils/notify.js'
import {
  duplicateSpecDocument,
  saveDocumentMapPositions,
} from '../../services/documentMapService.js'
import { requestNewTextEditor } from '../../components/spec/newTextEditor.js'
import { revisionHint } from '../../utils/docRevision.js'
import QueryBar from '../../components/query/QueryBar.jsx'
import QueryMore from '../../components/query/QueryMore.jsx'
import useTableQuery from '../../hooks/useTableQuery.js'
import useQueryText from '../../hooks/useQueryText.js'
import { useEntityViews } from '../../hooks/useEntityViews.js'
import ListViewBar from '../../components/common/ListViewBar.jsx'
import { TablePager } from '../../components/common/ViewBar.jsx'
import { paginate, sortRows } from '../../utils/viewConfig.js'

/**
 * Belgeleri tip sırasına göre gruplar: [{ key, type, docs }] (tipi bilinmeyenler sonda). Belgeye özel
 * tiplerin (şablonsuz oluşturulan belgeler; her belgenin kendi tipi) belgeleri tek bir "Belgeler"
 * grubunda (`_dedicated`, type: null) toplanır — belge başına bir başlık olmaz.
 */
export function groupByType(documents, types) {
  const out = []
  const used = new Set()
  const dedicated = []
  for (const ty of [...types].sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))) {
    const docs = documents.filter((d) => d.typeKey === ty.key)
    docs.forEach((d) => used.add(d.id))
    if (!docs.length) continue
    if (isDedicatedType(ty)) dedicated.push(...docs)
    else out.push({ key: ty.key, type: ty, docs })
  }
  // Tip listesinde olmayan ama belge kaydında özel tip işareti taşıyanlar da aynı gruba.
  for (const d of documents)
    if (!used.has(d.id) && isDedicatedType(d.type)) {
      dedicated.push(d)
      used.add(d.id)
    }
  if (dedicated.length) {
    // Belge sırası korunur (girdi sırası).
    const order = new Map(documents.map((d, i) => [d.id, i]))
    dedicated.sort((a, b) => order.get(a.id) - order.get(b.id))
    out.push({ key: '_dedicated', type: null, docs: dedicated })
  }
  const rest = documents.filter((d) => !used.has(d.id))
  if (rest.length) out.push({ key: '_other', type: null, docs: rest })
  return out
}

function Counts({ d, t }) {
  const c = d.counts || {}
  return (
    <span className="tabular-nums text-ui-text-2" data-testid={`counts-${d.code}`}>
      {t('spec.counts', { r: c.requirements ?? 0, h: c.headings ?? 0, ti: c.testItems ?? 0 })}
    </span>
  )
}

// The same visible columns must have the same widths across all document groups.
const columnWidths = {
  code: 86,
  title: 196,
  version: 162,
  status: 128,
  docComponent: 132,
  content: 218,
  clearance: 124,
  owner: 148,
  actions: 204,
}
const VIEW_LABELS = {
  diagram: 'dmap.view.map',
  list: 'vdg.view.list',
  network: 'overviewLite.network',
}
const VIEWS = Object.keys(VIEW_LABELS)
const NO_ROWS = []
const NO_UNFILED = {
  pid: null,
  kind: 'requirement',
  totals: null,
  rows: NO_ROWS,
  total: 0,
  next: null,
  loading: false,
  error: '',
}
const NO_PARAMS = new URLSearchParams()
const noopSet = () => {}
function useMaybeSearchParams() {
  const inRouter = useInRouterContext()
  // Router bağlamı bir bileşenin ömrü boyunca değişmez; kanca sırası kararlıdır.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return inRouter ? useSearchParams() : [NO_PARAMS, noopSet]
}

export default function SpecDocuments({ onNavigate }) {
  const { projectId, components, personnel, loading, loadedProjectId, approvals } = useApp()
  // Belgesiz maddelerin durum rozeti için onay satırlarının özeti (SpecDocument ile aynı).
  const decisions = useMemo(() => decisionIndex(approvals), [approvals])
  const { can, isProjectLead, currentUser } = useAuth()
  const { t, lang } = useLang()
  // Haritanın dışa aktarma dosya adı için proje adı.
  const projectName = useProjectName()
  const canManage = can('manage_documents')
  // Görünüm: adres (`?view=`) > paylaşılan sorgu bağlantısı (`?query=` → liste) > kullanıcı tercihi.
  const [urlParams, setUrlParams] = useMaybeSearchParams()
  const [mapToolbarHost, setMapToolbarHost] = useState(null)
  const [prefView, setPrefView] = useUiPref('specView', 'diagram')
  const urlView = urlParams.get('view')
  const view = VIEWS.includes(urlView)
    ? urlView
    : urlParams.get('query')
      ? 'list'
      : VIEWS.includes(prefView)
        ? prefView
        : 'diagram'
  const setView = (next) => {
    setPrefView(next)
    if (urlParams.has('view') || (next !== 'list' && urlParams.get('query')))
      setUrlParams(
        (prev) => {
          const p = new URLSearchParams(prev)
          p.set('view', next)
          return p
        },
        { replace: true },
      )
  }
  const { documents, loading: docsLoading, error: docsError, reload } = useSpecDocuments(projectId)
  const { types } = useDocumentTypes(projectId)
  const classificationPolicy = useDocumentClasses(projectId)
  // Adım 12 (A2): sorgu satırı (entity: document). Sorgu doluyken yalnız eşleşen belgeler gruplarda görünür;
  // satırlar listedeki zengin belge kayıtlarıdır (sayaçlar, tür), sunucudan yalnız eşleşen kimlikler alınır.
  const [qText, setQText, queryParams] = useQueryText('spec-documents')
  const catalog = useMemo(
    () =>
      Object.keys(columnWidths).map((key) => ({
        key,
        label: t(`spec.col.${key === 'docComponent' ? 'component' : key}`),
        locked: key === 'code' || key === 'actions',
      })),
    [t],
  )
  const filters = useMemo(() => ({ query: qText }), [qText])
  const applyFilters = useCallback(
    (f, metadata) =>
      setQText(
        metadata?.automatic && queryParams.has('query') ? queryParams.get('query') : f.query || '',
      ),
    [setQText, queryParams],
  )
  const vw = useEntityViews({
    projectId,
    navKey: 'spec-documents',
    catalog,
    filters,
    onApplyFilters: applyFilters,
  })
  const menuWidth = 48
  const listWidth = vw.columnKeys.reduce((sum, key) => sum + columnWidths[key], menuWidth)
  const tq = useTableQuery({
    entity: 'document',
    rowLayout: vw.rowLayout,
    navKey: 'spec-documents',
    text: qText,
    setText: setQText,
    enabled: Boolean(can('read')),
    limit: 500,
  })
  const qb = tq.qb
  const shownDocs = useMemo(() => {
    if (!qb.active) return documents
    const ids = new Set(qb.rows.map((r) => r.id))
    return documents.filter((d) => ids.has(d.id))
  }, [qb.active, qb.rows, documents])
  // Profilin belge tipi sırası korunur; görünüm sıralaması her grubun içinde uygulanır.
  const orderedDocs = useMemo(
    () =>
      groupByType(shownDocs, types).flatMap((g) =>
        // Sıralama ekranda görünen duruma göredir; satır saklanan durumu korur (Belge özellikleri).
        sortRows(
          g.docs.map((d) => ({
            doc: d,
            ...d,
            text_id: d.code,
            status: d.displayStatus || d.status,
          })),
          vw.rowLayout,
        ).map((row) => ({ ...row.doc, text_id: row.text_id })),
      ),
    [shownDocs, types, vw.rowLayout],
  )
  // Harita: listenin etkin sorgusu (madde 17) ve haritadaki bloğun listedeki tam kaydı.
  const mapQuery = useMemo(
    () =>
      qb.active && qb.status === 'ready' ? { ids: new Set(shownDocs.map((d) => d.id)) } : null,
    [qb.active, qb.status, shownDocs],
  )
  const fullDoc = (d) => documents.find((x) => x.id === d.id) || d
  const contentLabel = (d) => {
    if (nativeDocumentFormat(d) === 'xlsx')
      return lang === 'en' ? 'Spreadsheet · XLSX' : 'Hesap Tablosu · XLSX'
    const purpose = d.type?.authoringPurpose
    return ['requirement', 'design', 'analysis', 'structured', 'test', 'text'].includes(purpose)
      ? t(`spec.new.content.${purpose}`)
      : null
  }
  const commentOnly = (d) =>
    d.commentOnly ||
    ((nativeDocumentFormat(d) ||
      (d.type ?? types.find((ty) => ty.key === d.typeKey))?.authoringPurpose === 'text') &&
      (!currentUser?.id || currentUser.id !== d.ownerId))
  const manageFromMap = (open) => (entry) => {
    const doc = fullDoc(entry)
    if (!entry.commentOnly && !commentOnly(doc)) open(doc)
  }
  const page = paginate(orderedDocs, qb.active ? 0 : vw.rowLayout.pageSize, vw.page)
  const groups = groupByType(page.rows, types)
  // Yeni belge diyaloğu: null = kapalı; { typeKey, parentId, linkTo?, position? } = önceden seçili
  // tip / üst belge; haritadan açıldıysa bağlanacak belge (linkTo) ve bloğun konumu (position).
  const [newDoc, setNewDoc] = useState(null)
  useEffect(() => {
    if (
      urlParams.get('start') !== 'template' ||
      !projectId ||
      loading ||
      loadedProjectId !== projectId
    )
      return
    const file = takeHandedFileOnce('template')
    if (canManage) setNewDoc({ startTemplate: true, file, projectId })
    else emitNotice('outline.denied', 'error')
    const rest = new URLSearchParams(urlParams)
    rest.delete('start')
    setUrlParams(rest, { replace: true })
  }, [urlParams, setUrlParams, projectId, canManage, loading, loadedProjectId])
  // Haritadan oluşturulan belge: harita yeniden yüklenir, blok istenen noktada belirir.
  const [mapReload, setMapReload] = useState(0)
  const [mapPlace, setMapPlace] = useState(null)
  // U3: "İlk adımlar"ın bağ adımı haritaya bağ kurmayı anlatır (her basışta artar).
  const [linkHelp, setLinkHelp] = useState(0)
  const setNewOpen = (open) => setNewDoc(open ? { typeKey: '', parentId: '' } : null)
  const [propsDoc, setPropsDoc] = useState(null)
  // K1-F3: onaylı belgenin durumu özelliklerden değiştirilemez; yeniden açma penceresi buradan açılır.
  const [reopenDoc, setReopenDoc] = useState(null)
  const [delDoc, setDelDoc] = useState(null)
  const [duplicateId, setDuplicateId] = useState(null)
  const [numberId, setNumberId] = useState(null)
  const numberDoc = numberId && documents.find((d) => d.id === numberId)
  const duplicateDoc =
    canManage && duplicateId && documents.find((d) => d.id === duplicateId && !commentOnly(d))
  const labels = documentMenus(lang)
  const targetDoc = propsDoc || reopenDoc
  const workflow = useQdmsWorkflow(projectId, targetDoc?.id, currentUser?.id)
  const knownProcess =
    targetDoc?.rights?.qdmsManaged && !workflow.data?.managed
      ? { managed: true, rights: {} }
      : workflow.data
  const policy = qdmsPolicy(knownProcess, currentUser?.id, targetDoc?.ownerId)
  const q = qdmsText(lang)
  const ownerName = useMemo(() => {
    const m = new Map(
      (personnel || []).map((p) => [
        p.id,
        p.name || `${p.firstName || ''} ${p.lastName || ''}`.trim(),
      ]),
    )
    return (id) => m.get(id) || ''
  }, [personnel])

  useCreateIntent(() => setNewOpen(true), {
    ready: !loading && loadedProjectId === projectId,
    allowed: canManage,
  })

  // U3: "İlk adımlar" bu sayfadaysa adım burada görünür bir şey yapar (yoksa sayfaya gider).
  const gettingStartedStep = (step) => {
    if (step === 'document' && canManage) {
      setNewOpen(true)
      return true
    }
    if (step === 'link') {
      if (view !== 'diagram') setView('diagram')
      setLinkHelp((n) => n + 1)
      return true
    }
    return false
  }

  const openDoc = useCallback(
    (d) => onNavigate('spec-document', `doc=${encodeURIComponent(d.id)}`),
    [onNavigate],
  )

  const rowActions = (d) => {
    const manage = canManage && !commentOnly(d)
    return [
      { key: 'open', label: labels.open, onSelect: () => openDoc(d) },
      onNavigate && {
        key: 'compare',
        label: labels.compare,
        onSelect: () => onNavigate('spec-document', comparisonSearch(d.id)),
      },
      {
        key: 'map',
        label: labels.map,
        onSelect: () => {
          setMapPlace({ documentId: d.id })
          setView('diagram')
        },
      },
      manage && { key: 'props', label: labels.props, onSelect: () => setPropsDoc(d) },
      { key: 'number', label: labels.number, onSelect: () => setNumberId(d.id) },
      manage && { key: 'dup', label: labels.duplicate, onSelect: () => setDuplicateId(d.id) },
      manage && {
        key: 'delete',
        label: labels.deleteImpact,
        danger: true,
        separatorBefore: true,
        onSelect: () => setDelDoc(d),
      },
    ]
  }

  // --- Belgesiz maddeler (gereksinim | test) ---
  const [unf, setUnf] = useState(NO_UNFILED)
  // Sekme: kullanıcı seçmediyse gereksinimler; yalnız belgesiz test varsa testler. Belgesiz test
  // kalmayınca sekmeler kalkar. Tip süzgeci seçildiği sekmeye aittir.
  const [kindChoice, setKindChoice] = useState(null)
  const totals = unf.pid === projectId ? unf.totals : null
  const testTotal = totals?.testCases || 0
  const unfKind = testTotal
    ? kindChoice || (totals.requirements ? 'requirement' : 'testcase')
    : 'requirement'
  const isTests = unfKind === 'testcase'
  const unfRows = unf.kind === unfKind ? unf.rows : NO_ROWS
  const unfSeq = useRef(0)
  const [checked, setChecked] = useState(() => new Set())
  const [placeOpen, setPlaceOpen] = useState(false)
  const loadUnfiled = useCallback(
    async (cursor) => {
      if (!projectId) return
      const seq = ++unfSeq.current
      setUnf((u) => ({ ...u, loading: true, error: '' }))
      try {
        const res = await listUnfiled(projectId, {
          limit: 100,
          ...(unfKind === 'testcase' ? { kind: unfKind } : {}),
          ...(cursor ? { cursor } : {}),
        })
        if (seq !== unfSeq.current) return
        setUnf((u) => ({
          pid: projectId,
          kind: unfKind,
          totals: res.totals || null,
          rows: cursor ? [...u.rows, ...(res.data || [])] : res.data || [],
          total: res.total ?? 0,
          next: res.nextCursor || null,
          loading: false,
          error: '',
        }))
      } catch (err) {
        if (seq !== unfSeq.current) return
        setUnf((u) => ({ ...u, loading: false, error: specErrorText(err, t) }))
      }
    },
    [projectId, unfKind, t],
  )
  useEffect(() => {
    setChecked(new Set())
    loadUnfiled(null)
  }, [loadUnfiled])

  const toggle = (id) =>
    setChecked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allChecked = unfRows.length > 0 && unfRows.every((r) => checked.has(r.id))
  // Hiçbir belgede olmayan madde sayısı (tip süzgecinden bağımsız).
  const unfiledCount = totals ? totals.requirements + testTotal : unf.total
  // Klavye odağı da bölüme geçer (yoksa sonraki Tab sayfayı geri kaydırır).
  const showUnfiled = () => {
    const heading = document.getElementById('unfiled-h')
    heading?.scrollIntoView?.({ block: 'start' })
    heading?.focus({ preventScroll: true })
  }

  // V3: belgeye yerleşmemiş bir gereksinime giden bağlantı buraya gelir (`?unfiled=<kayıt>`): bölüm
  // görünür alana kaydırılır, satır işaretlenir ve yerleştirmeye hazır seçilir (bir kez).
  const unfiledParam = urlParams.get('unfiled')
  const unfiledFound = Boolean(unfiledParam && unfRows.some((r) => r.id === unfiledParam))
  const unfiledScrolled = useRef(null)
  const unfiledSelected = useRef(null)
  useEffect(() => {
    if (!unfiledParam) {
      unfiledScrolled.current = null
      unfiledSelected.current = null
      return
    }
    if (unfiledScrolled.current !== unfiledParam) {
      unfiledScrolled.current = unfiledParam
      // Bağlantı bir gereksinime gider: test sekmesi ya da tip süzgeci onu gizlemesin.
      setKindChoice('requirement')
      document.getElementById('unfiled-h')?.scrollIntoView?.({ block: 'start' })
    }
    // Liste yüklendikten sonra, kayıt gerçekten listedeyse bir kez seçilir.
    if (unfiledFound && unfiledSelected.current !== unfiledParam) {
      unfiledSelected.current = unfiledParam
      setChecked((s) => new Set(s).add(unfiledParam))
    }
  }, [unfiledParam, unfiledFound])

  // U4: belgesiz madde yoksa bölüm gizlenir (yükleme hatası, süzgeç ya da `?unfiled=` bağlantısı
  // varken görünür kalır: kullanıcı neden boş olduğunu görsün).
  const unfiledVisible =
    Boolean(unf.error) ||
    Boolean(unfiledParam) ||
    (unf.pid === projectId && (unfiledCount > 0 || unfRows.length > 0))

  const placeInto = async (docId) => {
    const ids = [...checked]
    const res = await placeRequirements(
      projectId,
      docId,
      isTests ? { testCaseIds: ids } : { requirementIds: ids },
    )
    emitNotice('spec.place.done', 'success')
    setPlaceOpen(false)
    invalidateSpecDocuments(projectId)
    await loadUnfiled(null)
    setChecked(new Set())
    return res
  }

  const confirmDelete = async (reason) => {
    const res = await deleteSpecDocument(projectId, delDoc.id, reason)
    moveToBin(delDoc.id)
    setDelDoc(null)
    invalidateSpecDocuments(projectId)
    setMapReload((n) => n + 1)
    emitNotice('spec.delete.done', 'success')
    loadUnfiled(null)
    return res
  }

  // Seçici yalnız seçilen maddeleri kabul eden belgeleri sunar (testlerde tip listesi de bakılır).
  const pickedTestTypes = isTests ? unfRows.filter((r) => checked.has(r.id)).map((r) => r.type) : []
  const placeDocs = documents.filter(
    (d) =>
      d.status !== 'obsolete' &&
      d.type?.role !== 'report' &&
      typeAllowsKind(d.type, isTests ? 'testItem' : 'requirement') &&
      pickedTestTypes.every((x) => !d.type?.testTypes?.length || d.type.testTypes.includes(x)),
  )

  return (
    <div
      ref={tq.tableRef}
      data-spec-view={view}
      className={
        view === 'diagram'
          ? 'gx-map-page flex h-full min-h-0 min-w-0 flex-col gap-1.5'
          : 'space-y-2'
      }
      data-testid="spec-documents"
    >
      <div className="gx-page-bar" data-testid="spec-documents-header">
        <HeadingHelp title={t('spec.nav.documents')} help={t('page.specDocuments.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">
            {t('spec.nav.documents')}
          </h1>
        </HeadingHelp>
        <Tabs
          variant="segment"
          className="max-w-full flex-wrap"
          idPrefix="spec-view"
          ariaLabel={t('vdg.view.label')}
          tabs={VIEWS.map((key) => ({
            key,
            label: t(key === 'diagram' ? 'comp.view.map' : VIEW_LABELS[key]),
          }))}
          value={view}
          onChange={setView}
          testIdPrefix="spec-view-"
        />
        <span className="hidden text-xs text-ui-text-3 xl:inline" role="status">
          {t('spec.list.count', { n: documents.length })}
        </span>
        <button
          type="button"
          className="ui-focus inline-flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft"
          onClick={() => onNavigate('v-model-guide')}
          title={t('page.vModelGuide.title')}
          aria-label={t('page.vModelGuide.title')}
          data-testid="spec-v-model-help"
        >
          <IconInfo size={15} />
          <span className="hidden xl:inline">{t('page.vModelGuide.title')}</span>
        </button>
        {view === 'diagram' ? (
          <div
            ref={setMapToolbarHost}
            className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-1 gap-y-1 empty:hidden"
          />
        ) : (
          canManage && (
            <Button
              variant="primary"
              size="sm"
              className="ml-auto"
              onClick={() => setNewOpen(true)}
              data-testid="new-document"
            >
              <IconPlus size={14} /> {t('spec.new.button')}
            </Button>
          )
        )}
      </div>

      {unfiledCount > 0 && (
        <p
          role="status"
          data-testid="unfiled-notice"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-[13px] text-ui-text-2"
        >
          <IconAlert size={14} />
          <span>{t('spec.unfiled.notice', { n: unfiledCount })}</span>
          <button
            type="button"
            onClick={showUnfiled}
            className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline"
          >
            {t(canManage ? 'spec.unfiled.noticeGo' : 'spec.unfiled.noticeShow')}
          </button>
        </p>
      )}

      {view === 'list' && (
        <>
          <ListViewBar view={vw} catalog={catalog} canShare={isProjectLead} />
          <QueryBar {...tq.barProps} />
        </>
      )}

      <GettingStarted projectId={projectId} onNavigate={onNavigate} onStep={gettingStartedStep} />

      {docsError && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm text-ui-err"
        >
          {specErrorText(docsError, t, 'spec.list.error')}
          <Button size="sm" onClick={reload}>
            {t('app.retry')}
          </Button>
        </div>
      )}

      {/* Harita kendi verisini (GET /document-map) yükler; liste yenilenirken yeniden kurulmaz.
          Özellikler / Sil listedeki diyaloglarla aynıdır (silme gerekçesi zorunlu); listenin sorgusu
          etkinse harita eşleşmeyenleri soluklaştırır ve bunu bir çiple söyler. */}
      {view === 'network' ? (
        <div
          {...tabPanelProps('spec-view', view)}
          className="ui-focus min-w-0 motion-reduce:!animate-none"
        >
          <DocumentRelations
            projectId={projectId}
            onNavigate={onNavigate}
            queryFilter={mapQuery}
            queryPending={qb.active && !mapQuery}
            onClearQuery={() => setQText('')}
          />
        </div>
      ) : view === 'diagram' ? (
        <DocumentMap
          toolbarHost={mapToolbarHost}
          demoAccount={currentUser}
          projectId={projectId}
          projectName={projectName}
          canManage={canManage}
          onOpen={openDoc}
          onNavigate={onNavigate}
          onProps={canManage ? manageFromMap(setPropsDoc) : undefined}
          onDelete={canManage ? manageFromMap(setDelDoc) : undefined}
          onChanged={() => invalidateSpecDocuments(projectId)}
          queryFilter={mapQuery}
          onClearQuery={() => setQText('')}
          onCreate={({ typeKey, parentId, linkTo, position, openAfter } = {}) =>
            setNewDoc({
              typeKey: typeKey || '',
              parentId: parentId || '',
              linkTo: linkTo || null,
              position: position || null,
              openAfter: Boolean(openAfter),
            })
          }
          reloadKey={mapReload}
          placeHint={mapPlace}
          userId={currentUser?.id ?? null}
          linkHelpKey={linkHelp}
        />
      ) : docsLoading ? (
        <SkeletonRows rows={4} />
      ) : documents.length === 0 ? (
        <EmptyState
          title={t('spec.empty.title')}
          hint={t('spec.empty.desc')}
          action={
            canManage ? (
              <Button variant="primary" onClick={() => setNewOpen(true)}>
                {t('spec.new.button')}
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          {qb.active && qb.status === 'ready' && shownDocs.length === 0 && (
            <EmptyState title={t('qry.noResults')} hint={t('qry.noResultsHint')} />
          )}
          <div className="max-w-full space-y-2 overflow-x-auto" data-testid="doc-list-scroll">
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`grp-${g.key}`} data-testid={`group-${g.key}`}>
                <h2
                  id={`grp-${g.key}`}
                  className="mb-1.5 flex items-baseline gap-2 text-sm font-bold text-ui-text"
                >
                  {g.type
                    ? g.type.name
                    : t(g.key === '_dedicated' ? 'spec.group.documents' : 'spec.group.other')}
                  {g.type && (
                    <span className="font-mono text-xs font-semibold text-ui-text-3">
                      {g.type.shortCode}
                    </span>
                  )}
                  <span className="text-xs font-medium text-ui-text-3">{g.docs.length}</span>
                </h2>
                <div
                  className="overflow-clip rounded-lg border border-ui-line bg-ui-surface shadow-e1"
                  style={{ minWidth: listWidth }}
                >
                  <table className="w-full table-fixed text-left text-[13px] [overflow-wrap:anywhere]">
                    <colgroup>
                      <col style={{ width: `${(menuWidth / listWidth) * 100}%` }} />
                      {vw.columnKeys.map((key) => (
                        <col
                          key={key}
                          style={{ width: `${(columnWidths[key] / listWidth) * 100}%` }}
                        />
                      ))}
                    </colgroup>
                    <thead className="bg-ui-surface-2 text-xs font-bold text-ui-text-3">
                      <tr>
                        <th scope="col" className="sticky left-0 bg-ui-surface-2">
                          <span className="sr-only">{t('spec.col.actions')}</span>
                        </th>
                        {vw.columnKeys.map((key) => (
                          <th
                            key={key}
                            scope="col"
                            className={`px-3 py-2 ${key === 'actions' ? 'right-0 bg-ui-surface-2 text-right sm:sticky' : ''}`}
                            // U5: sürüm ipuçlarındaki "Baseline" burada bir kez açıklanır.
                            title={key === 'version' ? t('eksikA.spec.baselineTerm') : undefined}
                          >
                            {catalog.find((c) => c.key === key)?.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {g.docs.map((d) => (
                        <tr
                          key={d.id}
                          data-motion-doc={d.id}
                          className="ui-focus border-t border-ui-line hover:bg-ui-surface-2"
                          data-testid={`doc-row-${d.code}`}
                          {...actionTarget}
                          tabIndex={0}
                          aria-keyshortcuts="Shift+F10"
                        >
                          <td className="sticky left-0 z-10 bg-ui-surface text-center">
                            <ContextActions
                              label={[d.code, d.title].filter(Boolean).join(' · ')}
                              items={rowActions(d)}
                              testId={`doc-actions-${d.id}`}
                            />
                          </td>
                          {vw.columnKeys.map((key) => {
                            const cells = {
                              code: (
                                <td key="code" className="px-3 py-2">
                                  <button
                                    type="button"

                                    onClick={() => openDoc(d)}
                                    className="ui-focus block max-w-full rounded text-left font-mono font-bold text-ui-accent-soft-fg hover:underline"
                                  >
                                    {d.documentNumber || d.code}
                                  </button>
                                </td>
                              ),
                              title: (
                                <td
                                  key="title"
                                  className="px-3 py-2 font-semibold text-ui-text"
                                  title={d.title}
                                >
                                  {d.title}
                                  <span className="block text-xs font-normal text-ui-text-2 empty:hidden">
                                    {contentLabel(d)}
                                  </span>
                                  {d.stockNumber && (
                                    <span className="block text-xs font-normal text-ui-text-2">
                                      {t('spec.field.stockNumber')}: {d.stockNumber}
                                    </span>
                                  )}
                                </td>
                              ),
                              version: (
                                <td
                                  key="version"
                                  className="px-3 py-2 tabular-nums text-ui-text-2"
                                  title={revisionHint(d, t) || undefined}
                                  data-state={d.versionState || undefined}
                                >
                                  {documentVersion(d)}
                                  {d.baseline && (
                                    <button
                                      type="button"
                                      title={t('docHistory.sideBySide')}
                                      className="ui-focus mt-0.5 block max-w-full rounded text-left text-xs font-semibold text-ui-accent-soft-fg hover:underline"
                                      onClick={() =>
                                        onNavigate('spec-document', comparisonSearch(d.id))
                                      }
                                    >
                                      {t('docHistory.sideBySide')}
                                    </button>
                                  )}
                                </td>
                              ),
                              status: (
                                <td key="status" className="px-3 py-2">
                                  <StageBadge doc={d} />
                                </td>
                              ),
                              docComponent: (
                                <td key="docComponent" className="px-3 py-2 text-ui-text-2">
                                  {d.componentName || '—'}
                                </td>
                              ),
                              content: (
                                <td key="content" className="px-3 py-2">
                                  <Counts d={d} t={t} />
                                </td>
                              ),
                              clearance: (
                                <td key="clearance" className="px-3 py-2">
                                  <VocabBadge family="clearance" value={d.clearanceLevel} />
                                </td>
                              ),
                              owner: (
                                <td key="owner" className="px-3 py-2 text-ui-text-2">
                                  {ownerName(d.ownerId) || '—'}
                                </td>
                              ),
                              actions: (
                                <td
                                  key="actions"
                                  className="right-0 bg-ui-surface px-3 py-2 text-right sm:sticky sm:shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.4)]"
                                >
                                  <Button size="sm" onClick={() => openDoc(d)}>
                                    {t('spec.open')}
                                  </Button>
                                  {canManage && !commentOnly(d) && (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="ml-1"
                                        onClick={() => setPropsDoc(d)}
                                        data-testid={`props-${d.code}`}
                                      >
                                        {t('spec.props.short')}
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="ml-1 !text-ui-err"
                                        onClick={() => setDelDoc(d)}
                                        data-testid={`delete-${d.code}`}
                                      >
                                        {t('spec.delete.short')}
                                      </Button>
                                    </>
                                  )}
                                </td>
                              ),
                            }
                            return cells[key] || null
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
          {qb.active ? <QueryMore qb={qb} /> : <TablePager {...page} onPage={vw.setPage} />}
        </>
      )}

      <section aria-labelledby="unfiled-h" data-testid="unfiled-section" hidden={!unfiledVisible}>
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <h2
            id="unfiled-h"
            tabIndex={-1}
            className="ui-focus rounded text-sm font-bold text-ui-text"
          >
            {t('spec.unfiled.title')}
          </h2>
          {/* Sekmeler varken sayıları onlar söyler. */}
          {!testTotal && (
            <span className="text-xs font-medium text-ui-text-3" data-testid="unfiled-total">
              {unf.total}
            </span>
          )}
          {testTotal > 0 && (
            <Tabs
              variant="segment"
              idPrefix="unfiled-kind"
              ariaLabel={t('spec.unfiled.kind')}
              tabs={[
                {
                  key: 'requirement',
                  label: `${t('spec.unfiled.tab.requirements')} (${totals.requirements})`,
                },
                { key: 'testcase', label: `${t('spec.unfiled.tab.tests')} (${testTotal})` },
              ]}
              value={unfKind}
              onChange={setKindChoice}
              testIdPrefix="unfiled-kind-"
            />
          )}
          {canManage && (
            <Button
              size="sm"
              variant="primary"
              disabled={checked.size === 0}
              onClick={() => setPlaceOpen(true)}
              data-testid="unfiled-place"
            >
              {t('spec.unfiled.place', { n: checked.size })}
            </Button>
          )}
        </div>
        <p className="mb-2 text-xs text-ui-text-3">{t('spec.unfiled.desc')}</p>
        {unfiledParam && !unf.loading && (
          <p
            role="status"
            data-testid="unfiled-focus-note"
            className="mb-2 rounded-md border border-ui-accent/40 bg-ui-accent-soft px-3 py-2 text-[13px] text-ui-accent-soft-fg"
          >
            {t(unfiledFound ? 'sn.unfiled.focus' : 'sn.unfiled.focusMissing')}
          </p>
        )}
        {unf.error && (
          <p role="alert" className="mb-2 rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err">
            {unf.error}
          </p>
        )}
        {unfRows.length === 0 && !unf.loading ? (
          <p
            className="rounded-lg border border-dashed border-ui-line px-3 py-4 text-sm text-ui-text-3"
            data-testid="unfiled-empty"
          >
            {t('spec.unfiled.empty')}
          </p>
        ) : (
          <div className="max-h-[360px] overflow-auto rounded-lg border border-ui-line bg-ui-surface shadow-e1">
            <table className="w-full text-left text-[13px]">
              <thead className="sticky top-0 bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                <tr>
                  <th scope="col" className="w-8 px-3 py-2">
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={() =>
                          setChecked(allChecked ? new Set() : new Set(unfRows.map((r) => r.id)))
                        }
                        aria-label={t('spec.unfiled.selectAll')}
                      />
                    </label>
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('spec.col.code')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('spec.col.title')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('spec.col.level')}
                  </th>
                  <th scope="col" className="px-3 py-2">
                    {t('spec.col.approval')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {unfRows.map((r) => (
                  <tr
                    key={r.id}
                    className={`border-t border-ui-line ${r.id === unfiledParam ? 'bg-ui-accent-soft' : ''}`}
                    data-focused={r.id === unfiledParam ? 'true' : undefined}
                    data-testid={`unfiled-${r.text_id}`}
                  >
                    <td className="px-3 py-1.5">
                      <label className="ui-check-hit">
                        <input
                          type="checkbox"
                          checked={checked.has(r.id)}
                          onChange={() => toggle(r.id)}
                          aria-label={r.text_id}
                        />
                      </label>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono font-semibold text-ui-accent-soft-fg">
                      {r.text_id}
                    </td>
                    <td className="max-w-[420px] truncate px-3 py-1.5">{recordLabel(r)}</td>
                    <td className="px-3 py-1.5">
                      <VocabBadge family="level" value={r.type} />
                    </td>
                    <td className="px-3 py-1.5">
                      {/* Tablolar ve belgeyle aynı tek durum rozeti: onay satırlarından
                          "onay bekliyor / düzenleme istendi / reddedildi" de görünür. */}
                      <ItemStatusBadge
                        approvalStatus={r.approvalStatus}
                        locked={r.locked}
                        votes={decisions.get(`${unfKind}:${r.id}`) || null}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {unf.next && (
          <Button
            size="sm"
            className="mt-2"
            onClick={() => loadUnfiled(unf.next)}
            loading={unf.loading}
          >
            {t('spec.more')}
          </Button>
        )}
      </section>

      <NewDocumentDialog
        classificationPolicy={classificationPolicy}
        open={Boolean(newDoc && (!newDoc.startTemplate || newDoc.projectId === projectId))}
        startTemplate={Boolean(newDoc?.startTemplate)}
        initialTemplateFile={newDoc && newDoc.projectId === projectId ? newDoc.file : null}
        onClose={() => setNewOpen(false)}
        defaultTypeKey={newDoc?.typeKey || ''}
        defaultParentId={newDoc?.parentId || ''}
        linkTo={newDoc?.linkTo || null}
        projectId={projectId}
        types={types}
        documents={documents}
        components={components || []}
        onCreated={(doc) => {
          const place = newDoc?.position
          const openAfter = Boolean(newDoc?.openAfter)
          setNewOpen(false)
          invalidateSpecDocuments(projectId)
          emitNotice('spec.new.done', 'success')
          if (
            doc?.id &&
            (nativeDocumentFormat(doc) === 'xlsx' || doc.type?.authoringPurpose === 'text')
          ) {
            if (place && view === 'diagram') {
              saveDocumentMapPositions(projectId, [
                { documentId: doc.id, x: place.x, y: place.y },
              ]).catch(emitApiError)
            }
            requestNewTextEditor(projectId, doc.id)
            onNavigate('spec-document', `doc=${encodeURIComponent(doc.id)}`)
            return
          }
          // Haritadan oluşturulduysa haritada kalınır: blok istenen yerde belirir ve seçilir. Boş
          // haritanın "İlk belgenizi oluşturun"u ise belgeyi açar (U2; listedeki gibi).
          if (place && !openAfter && view === 'diagram' && doc?.id) {
            setMapPlace({ documentId: doc.id, x: place.x, y: place.y })
            setMapReload((n) => n + 1)
            return
          }
          onNavigate('spec-document', `doc=${encodeURIComponent(doc.id)}`)
        }}
      />
      <DocumentPropertiesDialog
        managed={policy.managed}
        readOnly={policy.locked}
        notice={
          workflow.unavailable
            ? q('unavailable')
            : policy.managed
              ? q(policy.locked ? 'locked' : 'readOnly')
              : ''
        }
        open={Boolean(propsDoc)}
        onClose={() => setPropsDoc(null)}
        projectId={projectId}
        doc={propsDoc}
        members={personnel || []}
        documents={documents}
        // 07-belge-onayi: liste satırı `rights` taşır; yeniden açma yalnız belge yöneticisinin.
        onReopen={
          policy.classic && canReopenDocument(propsDoc) ? () => setReopenDoc(propsDoc) : undefined
        }
        onSaved={() => {
          setPropsDoc(null)
          invalidateSpecDocuments(projectId)
          setMapReload((n) => n + 1)
          emitNotice('toast.saved', 'success')
        }}
      />
      <ReopenDocumentDialog
        open={policy.classic && Boolean(reopenDoc)}
        projectId={projectId}
        doc={reopenDoc}
        onClose={() => setReopenDoc(null)}
        onDone={() => {
          invalidateSpecDocuments(projectId)
          setMapReload((n) => n + 1)
        }}
      />
      <DocumentPickerDialog
        open={placeOpen}
        title={t('spec.place.title')}
        subtitle={t('spec.place.sub', { n: checked.size })}
        confirmLabel={t('spec.place.confirm')}
        documents={placeDocs}
        onClose={() => setPlaceOpen(false)}
        onConfirm={placeInto}
        testId="place-picker"
      />
      {numberDoc && (
        <Modal open title={labels.number} onClose={() => setNumberId(null)}>
          <div className="space-y-2 break-words text-sm text-ui-text">
            <p>
              {numberDoc.code} · {numberDoc.title}
            </p>
            <p className="font-mono font-semibold">{numberDoc.documentNumber || labels.noNumber}</p>
            {numberDoc.cmsNumberAllocated && <p>{labels.allocated}</p>}
          </div>
        </Modal>
      )}
      {duplicateDoc && (
        <DuplicateDialog
          t={t}
          open
          doc={duplicateDoc}
          onClose={() => setDuplicateId(null)}
          onConfirm={async (options) => {
            await duplicateSpecDocument(projectId, duplicateDoc.id, options)
            setDuplicateId(null)
            invalidateSpecDocuments(projectId)
            setMapReload((n) => n + 1)
            emitNotice('dmap.dup.done', 'success')
          }}
        />
      )}
      <ReasonModal
        open={Boolean(delDoc)}
        onClose={() => setDelDoc(null)}
        onConfirm={async (reason) => {
          try {
            await confirmDelete(reason)
          } catch (error) {
            if (['DOCUMENT_IN_USE', 'TRASH_CONFLICT'].includes(error?.code)) {
              throw new Error(t('trashPlus.inUse'), { cause: error })
            }
            throw error
          }
        }}
        title={t('trashPlus.moveDocument')}
        itemLabel={delDoc ? `${delDoc.code} — ${delDoc.title}` : ''}
        warning={
          <>
            {t('trashPlus.documentWarning')}
            {delDoc?.counts && (
              <div className="mt-1">
                <Counts d={delDoc} t={t} />
              </div>
            )}
          </>
        }
        hint={t('trashPlus.deleteHint')}
        confirmLabel={t('trashPlus.move')}
      />
    </div>
  )
}
