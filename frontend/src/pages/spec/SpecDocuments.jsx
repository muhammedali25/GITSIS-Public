import Mark from '../../components/common/Mark.jsx'
import SortMark from '../../components/common/SortMark.jsx'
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
//  (sözleşme §1–§2). Görünüm: adresteki `?view=diagram|list`, yoksa kullanıcı tercihi.
// ============================================================================
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BAR_ICONS, VIEW_ICONS } from '../../components/common/actionIcons.js'
import { useGrow } from '../../utils/morph.js'
import { flushSync } from 'react-dom'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import {
  canExportStructured,
  canLeadTransferOwnership,
  ownerNameOf,
} from '../../utils/documentOwnership.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { moveToBin } from '../../utils/navigationMotion.js'
import { recordLabel } from '../../utils/format.js'
import WaitingOn from '../../components/spec/WaitingOn.jsx'
import { useCreateIntent } from '../../hooks/useCreateIntent.js'
import {
  Button,
  EmptyState,
  Menu,
  SkeletonRows,
  Tabs,
  useMediaQuery,
  VocabBadge,
  vocabEntry,
} from '../../components/ui/index.js'
import { IconChevron, IconMore, IconPlus, IconDownload } from '../../components/common/Icons.jsx'
import { typeAllowsKind } from '../../components/spec/documentModel.js'
import { isDedicatedType } from '../../utils/docTypeFeatures.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import DocumentDeleteImpact from '../../components/spec/DocumentDeleteImpact.jsx'
import ItemStatusBadge from '../../components/approval/ItemStatusBadge.jsx'
import useQdmsWorkflow, { qdmsPolicy } from '../../components/qdms/useQdmsWorkflow.js'
import { qdmsText } from '../../i18n/qdms.js'
import ReopenDocumentDialog, {
  canReopenDocument,
} from '../../components/approval/ReopenDocumentDialog.jsx'
import { decisionIndex } from '../../utils/itemStatus.js'
import DocumentMap from '../../components/docmap/DocumentMap.jsx'
import DocumentDock from '../../components/spec/DocumentDock.jsx'
import { useParallelReading } from '../../components/spec/useParallelReading.js'
import { useDocumentShelf } from '../../context/DocumentWindow.jsx'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import { documentMenus } from '../../i18n/documentMenus.js'
import DuplicateDialog from '../../components/docmap/DuplicateDialog.jsx'
import Modal from '../../components/common/Modal.jsx'
import { useProjectName } from '../../components/docmap/useProjectName.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import { useDocumentClasses } from '../../context/documentClassification.js'
import NewDocumentDialog from '../../components/spec/NewDocumentDialog.jsx'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'
import GettingStarted from '../../components/shell/GettingStarted.jsx'
import StageBadge from '../../components/spec/StageBadge.jsx'
import {
  comparisonSearch,
  documentVersion,
  stageOf,
  stages,
} from '../../components/spec/docStage.js'
import DocumentListFilters, {
  LIST_GROUPS,
  NO_LIST_FILTER,
  activeFilterCount,
  filterDocuments,
  groupByFrame,
  listFilterOptions,
  mapFrames,
  usableFilter,
} from '../../components/spec/DocumentListFilters.jsx'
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
  getDocumentMap,
  saveDocumentMapPositions,
} from '../../services/documentMapService.js'
import { requestNewTextEditor } from '../../components/spec/newTextEditor.js'
import { cloudAddress, openCloudDocument } from '../../utils/cloudDocument.js'
import { revisionHint, versionNumber } from '../../utils/docRevision.js'
import QueryBar from '../../components/query/QueryBar.jsx'
import QueryMore from '../../components/query/QueryMore.jsx'
import useTableQuery from '../../hooks/useTableQuery.js'
import useQueryText from '../../hooks/useQueryText.js'
import { useEntityViews } from '../../hooks/useEntityViews.js'
import { useExpertModule } from '../../hooks/useExpertModules.js'
import { usePageShortcuts } from '../../components/shell/shortcuts.js'
import DensityControl from '../../components/shell/DensityControl.jsx'
import ListViewBar from '../../components/common/ListViewBar.jsx'
import { TablePager } from '../../components/common/ViewBar.jsx'
import { nextSortLayout, paginate, sortFieldOfColumn, sortRows } from '../../utils/viewConfig.js'
import { WINDOW_THRESHOLD } from '../../utils/windowing.js'
import useRowMotion from '../../hooks/useRowMotion.js'
import { windowTitle } from '../../utils/uiHeading.js'

const ParallelReading = lazy(() => import('../../components/spec/ParallelReading.jsx'))

/**
 * Belgeleri tip sırasına göre gruplar: [{ key, type, docs }] (tipi bilinmeyenler sonda). Belgeye özel
 * tiplerin (şablonsuz oluşturulan belgeler; her belgenin kendi tipi) belgeleri tek bir "Belgeler"
 * grubunda (`_dedicated`, type: null) toplanır — belge başına bir başlık olmaz.
 */
function DocumentOwner({ name, lang }) {
  if (!name || name === '—') return '—'
  const words = name.trim().split(/\s+/)
  const initials = (
    words[0].slice(0, 1) + (words.length > 1 ? words.at(-1).slice(0, 1) : '')
  ).toLocaleUpperCase(lang === 'tr' ? 'tr' : 'en')
  return (
    <span className="gx-doc-owner" title={name}>
      <span
        aria-hidden="true"
        style={{ '--owner-hue': (name.charCodeAt(0) * 43 + name.length * 31) % 360 }}
      >
        {initials}
      </span>
      <span className="truncate">{name}</span>
    </span>
  )
}

export function groupByType(documents, types) {
  const byType = new Map(types.map((type) => [type.key, type]))
  const groups = new Map()
  const dedicated = []
  const rest = []
  // Özel tip sayısı belge sayısı kadar olabilir. Listedeki sırayı tek geçişte koru.
  for (const doc of documents) {
    const type = byType.get(doc.typeKey)
    if (isDedicatedType(type || doc.type)) dedicated.push(doc)
    else if (!type) rest.push(doc)
    else {
      if (!groups.has(type.key)) groups.set(type.key, { key: type.key, type, docs: [] })
      groups.get(type.key).docs.push(doc)
    }
  }
  const out = [...byType.values()]
    .filter((type) => groups.has(type.key))
    .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
    .map((type) => groups.get(type.key))
  if (dedicated.length) out.push({ key: '_dedicated', type: null, docs: dedicated })
  if (rest.length) out.push({ key: '_other', type: null, docs: rest })
  return out
}

/** Satırda yalnız dolu sayılar yazar (başlık sayısı başka içerik yoksa), bütün döküm ipucundadır; `full` hepsini yazar. */
function Counts({ d, full = false }) {
  const { lang, t } = useLang()
  const c = d.counts || {}
  const textLabel = lang === 'en' ? (c.texts === 1 ? 'text block' : 'text blocks') : 'metin'
  const texts = c.texts != null && `${c.texts} ${textLabel}`
  const rest = t('spec.counts', {
    r: c.requirements ?? 0,
    h: c.headings ?? 0,
    ti: c.testItems ?? 0,
  })
  const [requirements, headings, testItems] = rest.split(' · ')
  const all = [texts, rest].filter(Boolean).join(' · ')
  const shown = [
    c.requirements > 0 && requirements,
    c.testItems > 0 && testItems,
    c.texts > 0 && texts,
  ].filter(Boolean)
  return (
    <span
      className="tabular-nums text-ui-text-2"
      title={full ? undefined : all}
      data-testid={`counts-${d.code}`}
    >
      {full ? all : shown.join(' · ') || (c.headings > 0 ? headings : '—')}
    </span>
  )
}

// Gerekçe yalnız kişinin hiç gönderilmemiş kendi taslağında istenmez. Son sözü sunucu söyler.
const wasSubmitted = (d) =>
  stageOf(d) !== 'draft' ||
  Boolean(d.approvalRound || d.approvalCompletedAt || d.effectiveLabel || d.rights?.qdmsManaged)

// Bileşen sütunu yokken toplam 1104: 1366 genişlikte yana kaydırmadan sığar.
const columnWidths = {
  code: 82,
  title: 218,
  version: 98,
  status: 122,
  waiting: 122,
  docComponent: 106,
  content: 148,
  clearance: 114,
  owner: 112,
  actions: 88,
}
// Bekleyen işi adıyla gören ve başkasının dokümanının özelliklerini açabilen roller.
const DOCUMENT_MANAGERS = ['pm', 'project_technical_lead', 'yonetici']
const GROUP_TITLES = {
  _dedicated: 'spec.group.documents',
  _other: 'spec.group.other',
  _outside: 'spec.list.frame.outside',
}

function ColumnHead({ columnKey, label, rowLayout, onSort }) {
  const { t } = useLang()
  const field = sortFieldOfColumn(columnKey)
  const active = Boolean(field) && rowLayout.sortBy === field
  const desc = rowLayout.sortDir === 'desc'
  return (
    <th
      scope="col"
      aria-sort={active ? (desc ? 'descending' : 'ascending') : field ? 'none' : undefined}
      className={`px-3 py-2 ${columnKey === 'actions' ? 'sticky right-0 z-10 bg-ui-surface-2' : ''}`}
      // U5: sürüm ipuçlarındaki "Baseline" burada bir kez açıklanır.
      title={columnKey === 'version' ? t('eksikA.spec.baselineTerm') : undefined}
    >
      {field ? (
        <button
          type="button"
          onClick={() => onSort(nextSortLayout(rowLayout, field))}
          data-testid={`sort-${columnKey}`}
          className="ui-focus group inline-flex items-center gap-1 rounded text-left hover:text-ui-text"
        >
          {label}
          <SortMark active={active} desc={desc} />
        </button>
      ) : (
        label
      )}
    </th>
  )
}

const VIEW_LABELS = {
  diagram: 'dmap.view.map',
  list: 'vdg.view.list',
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

export default function SpecDocuments({ onNavigate, onViewChange, hasCreateMenu = false }) {
  const shelf = useDocumentShelf()
  const { projectId, components, personnel, loading, loadedProjectId, approvals, refresh } =
    useApp()
  // Belgesiz maddelerin durum rozeti için onay satırlarının özeti (SpecDocument ile aynı).
  const decisions = useMemo(() => decisionIndex(approvals), [approvals])
  const auth = useAuth()
  const { can, isProjectLead, currentUser } = auth
  const { t, lang } = useLang()
  // Haritanın dışa aktarma dosya adı için proje adı.
  const projectName = useProjectName()
  const canManage = can('manage_documents')
  const engineeringOn = useExpertModule('engineering', projectId)
  // Görünüm: adres (`?view=`) > paylaşılan sorgu bağlantısı (`?query=` → liste) > kullanıcı tercihi.
  const [urlParams, setUrlParams] = useMaybeSearchParams()
  const [mapToolbarHost, setMapToolbarHost] = useState(null)
  const [stepsAction, setStepsAction] = useState(null)
  const [prefView, setPrefView] = useUiPref('specView', 'diagram')
  const [preferredDensity] = useUiPref('density')
  const [listDensity, setListDensity] = useUiPref('docListDensity', '')
  const density = listDensity || preferredDensity || 'normal'
  // Eski "İlişkiler" görünümünün adresi haritayı açar; bilgisi haritadaki bağlantı panelindedir.
  const urlView = urlParams.get('view') === 'network' ? 'diagram' : urlParams.get('view')
  const view = VIEWS.includes(urlView)
    ? urlView
    : urlParams.get('query')
      ? 'list'
      : VIEWS.includes(prefView)
        ? prefView
        : 'diagram'
  const listShelf = view === 'list' && Boolean(shelf?.entries.length)
  useEffect(() => {
    onViewChange?.(view)
  }, [onViewChange, view])
  const setView = (next) => {
    if (next !== 'diagram') setMapPlace((old) => (old?.showLinks ? null : old))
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
  const {
    documents,
    documentsLoaded,
    officeAvailable,
    loading: docsLoading,
    error: docsError,
    reload,
  } = useSpecDocuments(projectId)
  const { reading, viewer } = useParallelReading(projectId, documents, shelf)
  const resolveShelf = shelf?.resolveShelf
  useEffect(() => {
    if (resolveShelf && documentsLoaded && !docsLoading && !docsError) resolveShelf(documents)
  }, [resolveShelf, documentsLoaded, docsLoading, docsError, documents])
  const { types } = useDocumentTypes(projectId)
  const classificationPolicy = useDocumentClasses(projectId)
  // Adım 12 (A2): sorgu satırı (entity: document). Sorgu doluyken yalnız eşleşen belgeler gruplarda görünür;
  // satırlar listedeki zengin belge kayıtlarıdır (sayaçlar, tür), sunucudan yalnız eşleşen kimlikler alınır.
  const [qText, setQText, queryParams] = useQueryText('spec-documents')
  // Bileşen ve "Kimde bekliyor" hiçbir dokümanda dolu değilse çizilmez; "Düzen" menüsünde nedeni yazar.
  const noComponents = documents.length > 0 && documents.every((d) => !d.componentName)
  const noneWaiting = documents.length > 0 && documents.every((d) => !d.waiting)
  const catalog = useMemo(() => {
    const empty = { docComponent: noComponents, waiting: noneWaiting }
    return Object.keys(columnWidths).map((key) => {
      const label = t(`spec.col.${key === 'docComponent' ? 'component' : key}`)
      return {
        key,
        label: empty[key] ? t('spec.col.emptyHidden', { label }) : label,
        locked: key === 'code' || key === 'actions',
        empty: Boolean(empty[key]),
      }
    })
  }, [t, noComponents, noneWaiting])
  const [listFilter, setListFilter] = useState(NO_LIST_FILTER)
  const searchBox = useRef(null)
  useEffect(() => setListFilter(NO_LIST_FILTER), [projectId])
  const filters = useMemo(() => ({ query: qText, ...listFilter }), [qText, listFilter])
  const applyFilters = useCallback(
    (f, metadata) => {
      // Paylaşılan sorgu bağlantısını varsayılan görünümün süzgeçleri daraltmaz.
      if (metadata?.automatic && queryParams.has('query')) {
        setQText(queryParams.get('query'))
        return
      }
      setQText(f.query || '')
      setListFilter({
        q: f.q || '',
        status: f.status || '',
        type: f.type || '',
        assignee: f.assignee || '',
      })
    },
    [setQText, queryParams],
  )
  const vw = useEntityViews({
    projectId,
    navKey: 'spec-documents',
    catalog,
    filters,
    onApplyFilters: applyFilters,
  })
  // Dar ekranda yalnız ad (altında kod ve durum) ve eylemler kalır, yatay kaydırma olmaz.
  const compact = useMediaQuery('(max-width: 639px)')
  const columnKeys = compact
    ? ['title', 'actions']
    : vw.columnKeys.filter((key) => !catalog.find((c) => c.key === key)?.empty)
  const listWidth = columnKeys.reduce((sum, key) => sum + columnWidths[key], 0)
  const colWidth = (key) => {
    if (!compact) return `${(columnWidths[key] / listWidth) * 100}%`
    return key === 'actions' ? `${columnWidths.actions}px` : undefined
  }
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
  const queryDocs = useMemo(() => {
    if (!qb.active) return documents
    const ids = new Set(qb.rows.map((r) => r.id))
    return documents.filter((d) => ids.has(d.id))
  }, [qb.active, qb.rows, documents])
  const ownerOf = useCallback(
    (d) => d.ownerName || ownerNameOf(personnel, d.ownerId) || '',
    [personnel],
  )
  // Süzgeç satırı yalnız listeyi daraltır; harita sorgunun sonucunu gösterir.
  const filterOptions = useMemo(
    () => listFilterOptions(documents, { types, ownerOf, filter: listFilter, t }),
    [documents, types, ownerOf, listFilter, t],
  )
  const usedFilter = useMemo(
    () => usableFilter(listFilter, filterOptions),
    [listFilter, filterOptions],
  )
  const shownDocs = useMemo(
    () => filterDocuments(queryDocs, usedFilter, { types, ownerOf, userId: currentUser?.id }),
    [queryDocs, usedFilter, types, ownerOf, currentUser?.id],
  )
  const [groupPref, setGroupPref] = useUiPref('docListGroup', 'none')
  const docGroup = LIST_GROUPS.includes(groupPref) ? groupPref : 'none'
  // Harita yalnız çerçeveye göre gruplama seçiliyken okunur.
  const [frameMap, setFrameMap] = useState(null)
  const [frameTry, setFrameTry] = useState(0)
  const wantsFrames = Boolean(projectId) && view === 'list' && docGroup === 'frame'
  useEffect(() => {
    if (!wantsFrames) return undefined
    let active = true
    getDocumentMap(projectId).then(
      (map) => active && setFrameMap({ pid: projectId, ...mapFrames(map) }),
      () => active && setFrameMap({ pid: projectId, error: true }),
    )
    return () => {
      active = false
    }
  }, [wantsFrames, projectId, frameTry])
  const frameState = wantsFrames && frameMap?.pid === projectId ? frameMap : null
  const groupDocs = useCallback(
    (rows) => {
      if (docGroup === 'type') return groupByType(rows, types)
      if (frameState?.frames) return groupByFrame(rows, frameState)
      return rows.length ? [{ key: '_all', docs: rows }] : []
    },
    [docGroup, frameState, types],
  )
  // Profilin belge tipi sırası korunur; görünüm sıralaması her grubun içinde uygulanır.
  const orderedDocs = useMemo(
    () =>
      groupDocs(shownDocs).flatMap((g) =>
        // Sıralama ekranda görünen değerlere göredir; satır saklanan durumu korur (Belge özellikleri).
        sortRows(
          g.docs.map((d) => ({
            doc: d,
            ...d,
            text_id: d.code,
            // Durum sürecin sırasıyla dizilir: taslaktan yayımlanana.
            status: d.cloudUrl ? '' : stages.indexOf(stageOf(d)),
            versionLabel: d.cloudUrl ? '' : documentVersion(d).replace(/^v/i, ''),
            ownerName: ownerOf(d),
          })),
          vw.rowLayout,
        ).map((row) => ({ ...row.doc, text_id: row.text_id })),
      ),
    [groupDocs, shownDocs, ownerOf, vw.rowLayout],
  )
  // Harita: listenin etkin sorgusu (madde 17) ve haritadaki bloğun listedeki tam kaydı.
  const mapQuery = useMemo(
    () =>
      qb.active && qb.status === 'ready' ? { ids: new Set(queryDocs.map((d) => d.id)) } : null,
    [qb.active, qb.status, queryDocs],
  )
  const fullDoc = (d) => documents.find((x) => x.id === d.id) || d
  const documentOwners = useMemo(
    () => new Map(documents.map((d) => [d.id, d.ownerId])),
    [documents],
  )
  const contentLabel = (d) => {
    if (d.cloudUrl) return t('spec.new.content.cloud')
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
  const canManageDoc = (d) => canManage && !commentOnly(d)
  const ownsDoc = (d) => Boolean(currentUser?.id && d.ownerId === currentUser.id)
  const managesDocs =
    auth.projectAccess?.projectId === projectId &&
    DOCUMENT_MANAGERS.includes(auth.projectAccess.roleKey)
  // Dokümanları yönetenler başkasının dokümanını da açar; pencere onlara salt okunur gelir.
  const canOpenProperties = (d) =>
    managesDocs || canManageDoc(d) || ownsDoc(d) || canLeadTransferOwnership(d, projectId, auth)
  // Sunucu dokümanı yalnız sahibine sildirir.
  const canDeleteDoc = (d) => canManageDoc(d) && ownsDoc(d)
  const canOpenMapProperties = (entry) => {
    const doc = fullDoc(entry)
    return !entry.commentOnly && !commentOnly(doc) && (canManage || ownsDoc(doc))
  }
  const canDeleteFromMap = (entry) => !entry.commentOnly && canDeleteDoc(fullDoc(entry))
  const deleteFromMap = (entry) => {
    if (canDeleteFromMap(entry)) setDelDoc(fullDoc(entry))
  }
  const page = useMemo(
    () => paginate(orderedDocs, qb.active ? 0 : vw.rowLayout.pageSize, vw.page),
    [orderedDocs, qb.active, vw.rowLayout.pageSize, vw.page],
  )
  const groups = useMemo(() => groupDocs(page.rows), [groupDocs, page.rows])
  const listRef = useRef(null)
  useRowMotion({
    bodyRef: listRef,
    rows: page.rows,
    shown: page.rows,
    grouped: true,
    enabled: view === 'list' && page.rows.length > 0 && page.rows.length <= WINDOW_THRESHOLD,
  })
  const loadingList = docsLoading || (projectId && documentsLoaded === false && !docsError)
  const awaitingMatches =
    qb.active && (qb.loading || qb.status === 'idle') && !qb.rows.length && documents.length > 0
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
  const linkScope = JSON.stringify([projectId, currentUser?.id])
  const [linkedScope, setLinkedScope] = useState(null)
  const onLinked = useCallback(() => setLinkedScope(linkScope), [linkScope])
  const setNewOpen = (open) => setNewDoc(open ? { typeKey: '', parentId: '' } : null)
  const [propsDoc, setPropsDoc] = useState(null)
  // K1-F3: onaylı belgenin durumu özelliklerden değiştirilemez; yeniden açma penceresi buradan açılır.
  const [reopenDoc, setReopenDoc] = useState(null)
  const [delDoc, setDelDocState] = useState(null)
  // Sunucu bu arada gerekçe istediyse alan açılır.
  const [deleteReasonAsked, setDeleteReasonAsked] = useState(false)
  const setDelDoc = (d) => {
    setDeleteReasonAsked(false)
    setDelDocState(d)
  }
  const [duplicateId, setDuplicateId] = useState(null)
  const [numberId, setNumberId] = useState(null)
  const numberDoc = numberId && documents.find((d) => d.id === numberId)
  const duplicateDoc =
    canManage && duplicateId && documents.find((d) => d.id === duplicateId && !commentOnly(d))
  const labels = documentMenus(lang)
  const targetDoc = propsDoc || reopenDoc
  const workflow = useQdmsWorkflow(
    projectId,
    targetDoc?.cloudUrl ? null : targetDoc?.id,
    currentUser?.id,
  )
  const knownProcess =
    targetDoc?.rights?.qdmsManaged && !workflow.data?.managed
      ? { managed: true, rights: {} }
      : workflow.data
  const policy = qdmsPolicy(knownProcess, currentUser?.id, targetDoc?.ownerId)
  const q = qdmsText(lang)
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
    (d) => {
      if (d.cloudUrl) {
        if (!openCloudDocument(d.cloudUrl)) emitNotice('spec.cloud.invalid', 'error')
        return
      }
      onNavigate('spec-document', `doc=${encodeURIComponent(d.id)}`)
    },
    [onNavigate],
  )

  const moreActions = (d) => {
    const manage = canManageDoc(d)
    return [
      canOpenProperties(d) && {
        key: 'properties',
        label: t('spec.props.short'),
        onSelect: () => setPropsDoc(d),
        testId: `props-${d.code}`,
      },
      reading?.action(d.id),
      !d.cloudUrl &&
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
      {
        key: 'links',
        label: lang === 'en' ? 'Linked documents' : 'Bağlı dokümanlar',
        onSelect: () => {
          setMapPlace({ documentId: d.id, showLinks: true })
          setView('diagram')
        },
      },
      !d.cloudUrl && { key: 'number', label: labels.number, onSelect: () => setNumberId(d.id) },
      !d.cloudUrl &&
        manage && { key: 'dup', label: labels.duplicate, onSelect: () => setDuplicateId(d.id) },
      canDeleteDoc(d) && {
        key: 'delete',
        label: t('spec.delete.short'),
        danger: true,
        separatorBefore: true,
        onSelect: () => setDelDoc(d),
        testId: `delete-${d.code}`,
      },
    ]
  }
  // j / k ve oklar satırlar arasında gezer, Enter dokümanı açar. Satırın içindeki düğmelere karışmaz.
  usePageShortcuts('docList', view === 'list')
  const onRowKeyDown = (e, d) => {
    actionTarget.onKeyDown(e)
    if (e.defaultPrevented || e.target !== e.currentTarget) return
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const step = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[e.key]
    if (!step && e.key !== 'Enter') return
    e.preventDefault()
    if (!step) {
      if (!e.repeat) openDoc(d)
      return
    }
    const rows = [...listRef.current.querySelectorAll('tr[data-row-id]')]
    rows[rows.indexOf(e.currentTarget) + step]?.focus()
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
  // Dokümansız maddeler kapalı gelir ki haritaya yer kalsın. Başlıkla açıp kapatmak hatırlanır;
  // `?unfiled=` bağlantısı bölümü yalnız bu ziyarette açar.
  const [unfiledPref, setUnfiledPref] = useUiPref('unfiledOpen', false)
  const [unfiledShown, setUnfiledShown] = useState(null)
  const unfiledOpen = unfiledShown ?? unfiledPref === true
  const unfiledRef = useGrow(unfiledOpen)
  const toggleUnfiled = () => {
    flushSync(() => {
      setUnfiledShown(!unfiledOpen)
      setUnfiledPref(!unfiledOpen)
    })
    // Listede bölüm sayfanın sonundadır: açılan satırlar ekranın altında kalmasın.
    if (!unfiledOpen && view === 'list')
      document.getElementById('unfiled-h')?.scrollIntoView?.({ block: 'start' })
  }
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
      setUnfiledShown(true)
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
  // Harita yüklenemediyse bölüm de çizilmez: tek hata, tek "Yeniden dene".
  const [mapFailed, setMapFailed] = useState(false)
  const mapDown = view === 'diagram' && mapFailed
  const unfiledVisible =
    !mapDown &&
    (Boolean(unf.error) ||
      Boolean(unfiledParam) ||
      (unf.pid === projectId && (unfiledCount > 0 || unfRows.length > 0)))

  const placeInto = async (docId) => {
    const ids = [...checked]
    const res = await placeRequirements(
      projectId,
      docId,
      isTests ? { testCaseIds: ids } : { requirementIds: ids },
    )
    const target = documents.find((d) => d.id === docId)
    emitNotice(
      target ? 'spec.place.doneIn' : 'spec.place.done',
      'success',
      { n: ids.length, doc: target?.code },
      target && {
        action: { labelKey: 'trash.openDocument', onClick: () => openDoc(target) },
      },
    )
    setPlaceOpen(false)
    invalidateSpecDocuments(projectId)
    await loadUnfiled(null)
    setChecked(new Set())
    return res
  }

  const confirmDelete = async (reason) => {
    let res
    try {
      res = await deleteSpecDocument(projectId, delDoc.id, reason)
    } catch (err) {
      if (!reason && ['REASON_REQUIRED', 'CHANGE_NOTE_REQUIRED'].includes(err?.code))
        setDeleteReasonAsked(true)
      throw err
    }
    moveToBin(delDoc.id)
    setDelDoc(null)
    invalidateSpecDocuments(projectId)
    setMapReload((n) => n + 1)
    emitNotice('spec.delete.done', 'success', undefined, {
      action: {
        labelKey: 'spec.toast.trashedLink',
        onClick: () => onNavigate('trash', 'tab=document'),
      },
    })
    loadUnfiled(null)
    return res
  }

  // Seçici yalnız kişinin yazabildiği ve seçilen maddeleri kabul eden belgeleri sunar (testlerde tip listesi de bakılır).
  const pickedRows = unfRows.filter((r) => checked.has(r.id))
  const pickedTestTypes = isTests ? pickedRows.map((r) => r.type) : []
  // Hepsi aynı dokümandan çıkarıldıysa o doküman hazır gelir.
  const lastPlaces = new Set(pickedRows.map((r) => r.lastDocument?.id || ''))
  const lastPlace = lastPlaces.size === 1 ? [...lastPlaces][0] : ''
  const placeDocs = documents.filter(
    (d) =>
      d.status !== 'obsolete' &&
      d.status !== 'approved' &&
      !d.approvalCompletedAt &&
      d.rights?.canEditContent !== false &&
      canManageDoc(d) &&
      d.type?.role !== 'report' &&
      typeAllowsKind(d.type, isTests ? 'testItem' : 'requirement') &&
      pickedTestTypes.every((x) => !d.type?.testTypes?.length || d.type.testTypes.includes(x)),
  )

  const openGuide = () => onNavigate('v-model-guide')
  // Telefonda seyrek işler başlıkta yer tutmaz: haritada araçların, listede başlığın ⋯ menüsündedir.
  const pageMenu = compact
    ? {
        header: t('spec.list.count', { n: documents.length }),
        items: engineeringOn
          ? [
              {
                key: 'v-model-guide',
                label: t('page.vModelGuide.title'),
                icon: <BAR_ICONS.guide size={15} />,
                separatorBefore: view === 'diagram',
                onSelect: openGuide,
                testId: 'spec-v-model-help',
              },
            ]
          : [],
      }
    : null

  return (
    <div
      ref={tq.tableRef}
      data-spec-view={view}
      className={
        view === 'diagram'
          ? 'gx-map-page flex h-full min-h-0 min-w-0 flex-col gap-3'
          : listShelf
            ? 'flex min-h-full min-w-0 flex-col gap-3'
            : 'space-y-3'
      }
      data-testid="spec-documents"
    >
      <div className="gx-page-bar" data-testid="spec-documents-header">
        <HeadingHelp title={t('spec.nav.documents')} help={t('page.specDocuments.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">
            {t('spec.nav.documents')}
          </h1>
          {!compact && view !== 'list' && (
            <span
              className="ml-1.5 hidden whitespace-nowrap text-[13px] text-ui-text-2 xl:inline"
              role="status"
            >
              {t('spec.list.count', { n: documents.length })}
            </span>
          )}
        </HeadingHelp>
        <Tabs
          variant="segment"
          className={compact ? 'ml-auto' : 'max-w-full flex-wrap'}
          idPrefix="spec-view"
          ariaLabel={t('vdg.view.label')}
          tabs={VIEWS.map((key) => {
            const label = t(key === 'diagram' ? 'comp.view.map' : VIEW_LABELS[key])
            const icon = VIEW_ICONS[key === 'diagram' ? 'map' : key]
            if (!compact) return { key, label, icon }
            // Telefonda yalnız simge: başlık, geçiş ve ⋯ tek satıra sığar.
            const Icon = icon
            const content = (
              <>
                <Icon size={18} />
                <span className="sr-only">{label}</span>
              </>
            )
            return { key, label, icon, content }
          })}
          value={view}
          onChange={setView}
          testIdPrefix="spec-view-"
        />
        {engineeringOn && !compact && (
          <button
            type="button"
            className="ui-focus inline-flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft"
            onClick={openGuide}
            title={t('page.vModelGuide.title')}
            aria-label={t('page.vModelGuide.title')}
            data-icon-only=""
            data-testid="spec-v-model-help"
          >
            <BAR_ICONS.guide size={15} />
            <span className="hidden xl:inline">{t('page.vModelGuide.title')}</span>
          </button>
        )}
        {view === 'diagram' ? (
          <div
            ref={setMapToolbarHost}
            className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-1 gap-y-1 empty:hidden"
          />
        ) : (
          !hasCreateMenu &&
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
        {view === 'list' && pageMenu?.items.length > 0 && (
          <Menu
            label={t('dmap.toolbar.more')}
            trigger={<IconMore size={16} />}
            items={pageMenu.items}
            header={pageMenu.header}
            buttonClassName={compact ? '!h-10 !w-10' : ''}
          />
        )}
      </div>

      <GettingStarted
        projectId={projectId}
        onNavigate={onNavigate}
        onStep={gettingStartedStep}
        onRestoreChange={setStepsAction}
        linked={linkedScope === linkScope}
        compact={compact}
      />

      {view === 'list' && (
        <>
          {documents.length > 0 && (
            <DocumentListFilters
              rows={shownDocs}
              total={documents.length}
              filter={usedFilter}
              options={filterOptions}
              onChange={setListFilter}
              group={docGroup}
              onGroup={setGroupPref}
              searchRef={searchBox}
            />
          )}
          <QueryBar {...tq.barProps} />
        </>
      )}

      {docsError && !mapDown && (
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
      {view === 'diagram' ? (
        <DocumentMap
          reading={reading}
          toolbarHost={mapToolbarHost}
          hasCreateMenu={hasCreateMenu}
          demoAccount={currentUser}
          projectId={projectId}
          projectName={projectName}
          canManage={canManage}
          onOpen={openDoc}
          onNavigate={onNavigate}
          canOpenProperties={canOpenMapProperties}
          onProps={(entry) => {
            if (canOpenMapProperties(entry)) setPropsDoc(fullDoc(entry))
          }}
          onDelete={canManage ? deleteFromMap : undefined}
          canDelete={canDeleteFromMap}
          documentOwners={documentOwners}
          onChanged={() => invalidateSpecDocuments(projectId)}
          onLinked={onLinked}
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
          onRestoreSteps={stepsAction?.restore}
          compact={compact}
          pageMenu={pageMenu}
          onFailed={setMapFailed}
          floorRef={unfiledRef}
          floor={unfiledVisible && !unfiledOpen ? 48 : 0}
        />
      ) : loadingList || awaitingMatches ? (
        <SkeletonRows
          rows={4}
          table
          label={
            awaitingMatches
              ? t('qry.loading')
              : lang === 'en'
                ? 'Loading documents…'
                : 'Dokümanlar yükleniyor…'
          }
        />
      ) : docsError && !documents.length ? null : documents.length === 0 ? (
        <EmptyState
          illustration="doc"
          title={t('spec.empty.title')}
          hint={canManage ? t('spec.empty.desc') : null}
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
          {qb.active && qb.status === 'ready' && queryDocs.length === 0 && (
            <EmptyState
              illustration="search"
              title={t('qry.noResults')}
              hint={t('qry.noResultsHint')}
              action={
                <Button
                  data-testid="doc-list-clear-query"
                  onClick={() => {
                    setQText('')
                    tq.tableRef.current?.querySelector('input[role="combobox"]')?.focus()
                  }}
                >
                  {t('qry.clear')}
                </Button>
              }
            />
          )}
          {queryDocs.length > 0 && shownDocs.length === 0 && activeFilterCount(usedFilter) > 0 && (
            <EmptyState
              illustration="search"
              title={t('spec.list.noMatch')}
              action={
                <Button
                  onClick={() => {
                    setListFilter(NO_LIST_FILTER)
                    searchBox.current?.focus()
                  }}
                  data-testid="doc-list-clear-filters"
                >
                  {t('spec.list.clear')}
                </Button>
              }
            />
          )}
          {frameState?.error && (
            <div role="alert" className="flex items-center gap-3 text-xs text-ui-err">
              {t('spec.list.frame.error')}
              <Button size="sm" onClick={() => setFrameTry((n) => n + 1)}>
                {t('app.retry')}
              </Button>
            </div>
          )}
          {frameState?.frames?.length === 0 && (
            <p className="text-xs text-ui-text-3" data-testid="doc-list-frame-help">
              {t('spec.list.frame.help')}
            </p>
          )}
          <div className="gx-doc-table-block">
            <div className="gx-doc-table-tools">
              <ListViewBar compactMenu view={vw} catalog={catalog} canShare={isProjectLead}>
                <DensityControl icons value={density} onChange={setListDensity} />
                {onNavigate &&
                  shownDocs.some((d) => !d.cloudUrl && canExportStructured(d, projectId, auth)) && (
                    <button
                      type="button"
                      className="gx-doc-outputs ui-focus"
                      title={lang === 'en' ? 'Open document exports' : 'Doküman çıktılarını aç'}
                      aria-label={
                        lang === 'en' ? 'Open document exports' : 'Doküman çıktılarını aç'
                      }
                      onClick={() => onNavigate('outputs')}
                    >
                      <IconDownload size={16} />
                    </button>
                  )}
              </ListViewBar>
            </div>
            {/* Bütün gruplar tek tablodur: sütun adları bir kez yazar, grup adı bir ara satırdır. */}
            <div
              ref={listRef}
              className="ml-density gx-doc-list max-w-full overflow-x-auto"
              data-density={density}
              data-testid="doc-list-scroll"
            >
              {groups.length > 0 && (
                <div
                  className="overflow-clip rounded-lg border border-ui-line bg-ui-surface shadow-e1"
                  style={compact ? undefined : { minWidth: listWidth }}
                >
                  <table
                    aria-label={t('spec.nav.documents')}
                    className="w-full table-fixed text-left text-[13px] [overflow-wrap:anywhere]"
                  >
                    <colgroup>
                      {columnKeys.map((key) => (
                        <col key={key} style={{ width: colWidth(key) }} />
                      ))}
                    </colgroup>
                    <thead className="bg-ui-surface-2 text-xs font-bold text-ui-text-3">
                      <tr>
                        {columnKeys.map((key) => (
                          <ColumnHead
                            key={key}
                            columnKey={key}
                            label={catalog.find((c) => c.key === key)?.label}
                            rowLayout={vw.rowLayout}
                            onSort={vw.setRowLayout}
                          />
                        ))}
                      </tr>
                    </thead>
                    {groups.map((g) => (
                      <tbody
                        key={g.key}
                        aria-labelledby={g.key === '_all' ? undefined : `grp-${g.key}`}
                        data-testid={`group-${g.key}`}
                      >
                        {g.key !== '_all' && (
                          <tr className="border-t border-ui-line">
                            <td
                              colSpan={columnKeys.length}
                              className="gx-group-row px-3 pb-1.5 pt-3"
                            >
                              <h2
                                id={`grp-${g.key}`}
                                className="flex items-baseline gap-2 text-xs font-semibold text-ui-text-2"
                              >
                                {g.type
                                  ? g.type.name
                                  : GROUP_TITLES[g.key]
                                    ? t(GROUP_TITLES[g.key])
                                    : g.name || t('spec.list.frame.unnamed')}
                                <span className="font-normal tabular-nums text-ui-text-3">
                                  {g.docs.length}
                                </span>
                              </h2>
                            </td>
                          </tr>
                        )}
                        {g.docs.map((d) => {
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
                                className="px-3 py-2 font-medium text-ui-text"
                                title={[d.title, contentLabel(d)].filter(Boolean).join(' · ')}
                              >
                                <button
                                  type="button"
                                  onClick={() => openDoc(d)}
                                  data-testid={`open-title-${d.code}`}
                                  className="ui-focus block max-w-full rounded text-left font-medium hover:underline"
                                >
                                  {d.title}
                                </button>
                                {compact && (
                                  <span className="my-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-mono text-xs text-ui-text-2">
                                      {d.documentNumber || d.code}
                                    </span>
                                    {!d.cloudUrl && vw.columnKeys.includes('status') && (
                                      <StageBadge doc={d} wrap />
                                    )}
                                  </span>
                                )}
                                <span className="gx-doc-kind block text-xs font-normal text-ui-text-2 empty:hidden">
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
                                title={d.cloudUrl ? undefined : revisionHint(d, t) || undefined}
                                data-state={d.versionState || undefined}
                              >
                                {d.cloudUrl ? '—' : documentVersion(d)}
                                {d.effectiveLabel && (
                                  <span className="block text-xs">
                                    {t('spec.effective.short', {
                                      v: versionNumber(d.effectiveLabel),
                                    })}
                                  </span>
                                )}
                              </td>
                            ),
                            status: (
                              <td key="status" className="px-3 py-2">
                                {d.cloudUrl ? '—' : <StageBadge doc={d} wrap />}
                              </td>
                            ),
                            waiting: (
                              <td
                                key="waiting"
                                className="px-3 py-2 text-ui-text-2"
                                data-testid={`waiting-${d.code}`}
                              >
                                <WaitingOn waiting={d.waiting} />
                              </td>
                            ),
                            docComponent: (
                              <td key="docComponent" className="px-3 py-2 text-ui-text-2">
                                {d.componentName || '—'}
                              </td>
                            ),
                            content: (
                              <td key="content" className="px-3 py-2">
                                {d.cloudUrl ? (
                                  <bdi className="break-all">{cloudAddress(d.cloudUrl)?.host}</bdi>
                                ) : (
                                  <Counts d={d} />
                                )}
                              </td>
                            ),
                            clearance: (
                              <td key="clearance" className="px-3 py-2">
                                <VocabBadge family="clearance" value={d.clearanceLevel} />
                              </td>
                            ),
                            owner: (
                              <td key="owner" className="px-3 py-2 text-ui-text-2">
                                <DocumentOwner name={ownerOf(d)} lang={lang} />
                              </td>
                            ),
                            actions: (
                              <td
                                key="actions"
                                className="gx-stuck sticky right-0 z-[1] bg-ui-surface px-1 py-2 sm:pl-[3px] sm:pr-2"
                              >
                                {/* Menü boş olsa da "Aç" bütün satırlarda aynı hizada durur. */}
                                <div className="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className={`justify-self-start whitespace-nowrap !text-[13px] !text-ui-accent-soft-fg ${compact ? 'min-h-11' : ''}`}
                                    data-testid={`doc-open-${d.id}`}
                                    aria-label={d.cloudUrl ? t('spec.cloud.open') : undefined}
                                    onClick={() => openDoc(d)}
                                  >
                                    {t('spec.open')}
                                    {d.cloudUrl && (
                                      <>
                                        {' '}
                                        <Mark>↗</Mark>
                                      </>
                                    )}
                                  </Button>
                                  <ContextActions
                                    label={[d.code, d.title].filter(Boolean).join(' · ')}
                                    items={moreActions(d)}
                                    testId={`doc-actions-${d.id}`}
                                  />
                                </div>
                              </td>
                            ),
                          }
                          return (
                            <tr
                              key={d.id}
                              data-motion-doc={d.id}
                              data-row-id={d.id}
                              className="ui-focus border-t border-ui-line hover:bg-ui-surface-2"
                              data-testid={`doc-row-${d.code}`}
                              {...actionTarget}
                              tabIndex={0}
                              onKeyDown={(e) => onRowKeyDown(e, d)}
                              aria-keyshortcuts="Enter J K Shift+F10"
                            >
                              {columnKeys.map((key) => cells[key] || null)}
                            </tr>
                          )
                        })}
                      </tbody>
                    ))}
                  </table>
                </div>
              )}
            </div>
          </div>
          {qb.active ? <QueryMore qb={qb} /> : <TablePager {...page} onPage={vw.setPage} />}
        </>
      )}

      <section
        ref={unfiledRef}
        aria-labelledby="unfiled-h"
        data-testid="unfiled-section"
        data-open={unfiledOpen}
        hidden={!unfiledVisible}
      >
        <div className="mb-1.5 flex flex-wrap items-start gap-2">
          {/* Kapalı kapsülde yardım düğmesi yoktur; açılırken başlık yeniden kurulmaz, odak kalır. */}
          <div
            className={`min-w-0 ${unfiledOpen ? 'flex-1 basis-64' : '[&_[data-heading-help]]:hidden [&_p]:hidden'}`}
          >
            <HeadingHelp
              title={t('spec.unfiled.title')}
              help={`${t('spec.unfiled.desc')}${
                unfiledCount > 0 ? ` ${t('spec.unfiled.notice', { n: unfiledCount })}` : ''
              }`}
            >
              <h2
                id="unfiled-h"
                tabIndex={-1}
                className="ui-focus rounded text-sm font-semibold text-ui-text"
              >
                <button
                  type="button"
                  aria-expanded={unfiledOpen}
                  aria-controls="unfiled-body"
                  onClick={toggleUnfiled}
                  className="ui-focus inline-flex min-h-[32px] items-center gap-1.5 rounded"
                  data-testid="unfiled-toggle"
                >
                  <IconChevron size={14} className={unfiledOpen ? 'rotate-90' : ''} />
                  {t('spec.unfiled.title')}
                </button>
              </h2>
              {/* Sekmeler varken sayıları onlar söyler; yüklenemeyen sayı yazılmaz. */}
              {(!testTotal || !unfiledOpen) && !(unf.error && !unfiledCount) && (
                <span
                  className="ml-1 text-[13px] tabular-nums text-ui-text-2"
                  data-testid="unfiled-total"
                >
                  {unfiledOpen ? unf.total : unfiledCount}
                </span>
              )}
            </HeadingHelp>
          </div>
          {unfiledOpen && testTotal > 0 && (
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
          {unfiledOpen && canManage && (
            <Button
              variant="soft"
              disabled={checked.size === 0}
              onClick={() => setPlaceOpen(true)}
              data-testid="unfiled-place"
            >
              {t('spec.unfiled.place', { n: checked.size })}
            </Button>
          )}
        </div>
        {unf.error && unfiledOpen && (
          <div
            role="alert"
            className="mb-2 flex flex-wrap items-center gap-3 rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
          >
            {unf.error}
            <Button size="sm" onClick={() => loadUnfiled(null)}>
              {t('app.retry')}
            </Button>
          </div>
        )}
        <div id="unfiled-body" hidden={!unfiledOpen}>
          {unfiledOpen && (
            <>
              {unfiledParam && !unf.loading && (
                <p
                  role="status"
                  data-testid="unfiled-focus-note"
                  className="mb-2 rounded-md border border-ui-accent/40 bg-ui-accent-soft px-3 py-2 text-[13px] text-ui-accent-soft-fg"
                >
                  {t(unfiledFound ? 'sn.unfiled.focus' : 'sn.unfiled.focusMissing')}
                </p>
              )}
              {unfRows.length === 0 && unf.loading ? (
                <SkeletonRows
                  rows={3}
                  table
                  label={
                    lang === 'en' ? 'Loading unfiled items…' : 'Dokümansız maddeler yükleniyor…'
                  }
                />
              ) : unfRows.length === 0 && unf.error ? null : unfRows.length === 0 ? (
                <p
                  className="rounded-lg border border-dashed border-ui-line px-3 py-4 text-sm text-ui-text-3"
                  data-testid="unfiled-empty"
                >
                  {t('spec.unfiled.empty')}
                </p>
              ) : (
                <div
                  className="gx-unfiled-table ml-density max-h-[min(360px,40vh)] overflow-auto rounded-lg border border-ui-line bg-ui-surface shadow-e1"
                  data-density={density}
                >
                  <table className="w-full text-left text-[13px]">
                    <thead className="sticky top-0 bg-ui-surface-2 text-xs font-bold text-ui-text-3">
                      <tr>
                        <th scope="col" className="w-8 py-2 pl-4 pr-3">
                          <label className="ui-check-hit">
                            <input
                              type="checkbox"
                              checked={allChecked}
                              onChange={() =>
                                setChecked(
                                  allChecked ? new Set() : new Set(unfRows.map((r) => r.id)),
                                )
                              }
                              aria-label={t('spec.unfiled.selectAll')}
                            />
                          </label>
                        </th>
                        <th scope="col" className="px-3 py-2">
                          {t('spec.col.code')}
                        </th>
                        <th scope="col" className="min-w-[12rem] px-3 py-2">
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
                          <td className="py-1.5 pl-4 pr-3">
                            <label className="ui-check-hit">
                              <input
                                type="checkbox"
                                checked={checked.has(r.id)}
                                onChange={() => toggle(r.id)}
                                aria-label={r.text_id}
                              />
                            </label>
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-ui-text-2">
                            {r.text_id}
                          </td>
                          <td
                            className="w-full max-w-0 truncate px-3 py-1.5"
                            title={recordLabel(r)}
                          >
                            {recordLabel(r)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-ui-text-2">
                            {vocabEntry('level', r.type, t).label}
                          </td>
                          <td className="py-1.5 pl-3 pr-4">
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
            </>
          )}
        </div>
      </section>

      {listShelf && (
        <div className="pointer-events-none sticky bottom-2 z-20 mt-auto min-w-0 px-3 pt-2">
          <DocumentDock {...shelf} reading={reading} />
        </div>
      )}

      {viewer && (
        <Suspense fallback={<SkeletonRows rows={2} label={viewer.title} />}>
          <ParallelReading key={projectId} {...viewer} />
        </Suspense>
      )}

      <NewDocumentDialog
        officeAvailable={officeAvailable}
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
          if (doc?.cloudUrl) {
            if (view === 'diagram') {
              setMapPlace({ documentId: doc.id, ...(place || {}) })
              setMapReload((n) => n + 1)
            }
            return
          }
          if (
            doc?.id &&
            (nativeDocumentFormat(doc) === 'xlsx' || doc.type?.authoringPurpose === 'text')
          ) {
            if (place && view === 'diagram') {
              saveDocumentMapPositions(projectId, [{ documentId: doc.id, ...place }]).catch(
                emitApiError,
              )
            }
            requestNewTextEditor(projectId, doc.id)
            onNavigate('spec-document', `doc=${encodeURIComponent(doc.id)}`)
            return
          }
          // Haritadan oluşturulduysa haritada kalınır: blok istenen yerde belirir ve seçilir. Boş
          // haritanın "İlk belgenizi oluşturun"u ise belgeyi açar (U2; listedeki gibi).
          if (place && !openAfter && view === 'diagram' && doc?.id) {
            setMapPlace({ documentId: doc.id, ...place })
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
              ? propsDoc && !ownsDoc(propsDoc)
                ? t('spec.props.ownerOnly')
                : q(policy.locked ? 'locked' : 'readOnly')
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
        onSaved={(saved, { glossary, keepOpen } = {}) => {
          if (!keepOpen) setPropsDoc(null)
          invalidateSpecDocuments(projectId)
          setMapReload((n) => n + 1)
          if (glossary?.added) refresh?.()
          // Ad değişti: Word kapağı da yenilendi mi, elle mi düzeltilecek?
          if (saved?.coverTitle === 'updated') emitNotice('spec.title.coverUpdated', 'success')
          else if (saved?.coverTitle === 'stale') emitNotice('spec.title.coverStale', 'info')
          else if (!glossary) emitNotice('toast.saved', 'success')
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
        initialTarget={lastPlace}
        onClose={() => setPlaceOpen(false)}
        onConfirm={placeInto}
        testId="place-picker"
      />
      {numberDoc && (
        <Modal open title={windowTitle(labels.number)} onClose={() => setNumberId(null)}>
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
                <Counts d={delDoc} full />
              </div>
            )}
            {delDoc?.id && canManage && !commentOnly(delDoc) && loadedProjectId === projectId && (
              <DocumentDeleteImpact
                key={JSON.stringify([linkScope, delDoc.id])}
                projectId={projectId}
                documentId={delDoc.id}
              />
            )}
          </>
        }
        required={
          deleteReasonAsked || Boolean(delDoc && (!ownsDoc(delDoc) || wasSubmitted(delDoc)))
        }
        hint={t('trashPlus.deleteHint')}
        confirmLabel={t('trashPlus.move')}
      />
    </div>
  )
}
