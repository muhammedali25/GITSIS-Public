import {
  LiveDraftContext,
  LiveCommentContext,
  useLiveComments,
} from '../../components/spec/LiveComments.jsx'
import { useCoffeeScene } from '../../components/spec/coffeeScene.js'
import CoffeeSnapshot from '../../components/spec/CoffeeSnapshot.jsx'
// ============================================================================
//  SpecDocument.jsx — Şartname görünümü (belge editörü), üç bölme:
//    sol  : içindekiler + belge içi arama + canlı göstergeler
//    orta : sıralı belge (başlık, metin, gereksinim, test maddesi, kaynak madde)
//    sağ  : seçili bloğun kayıt paneli (Özellikler / Bağlar / Geçmiş / Yorumlar / Baseline)
//  URL: /p/:id/spec-document?doc=<belge>&node=<düğüm>&item=<gereksinim|test>
//       [&view=write|table|history][&preset=<hazır görünüm>][&gap=<e1,e2>][&scope=descendants|…]
//  V6 (S10): her belge tipinde aynı üç kip — Yaz (bu görünüm), Tablo (Bağ matrisi bu belgeye
//  kapsamlı; varsayılan hazır görünüm belge tipinin verisinden: featuresOf(type).tableView) ve
//  Geçmiş (belgenin eski hâlleri + belge baseline'ları). Kip değişimi kaydedilmemiş taslak
//  kapısından geçer (düzenleme, gözden geçirme modu, açık pencere, `data-unsaved-draft`).
//  Yerinde düzenleme TEK düzenleyiciyle (components/spec/writing) ve MADDE KİLİDİYLE yapılır
//  (aynı belgede çok kişi, madde başına tek editör): tek tık seçer; çift tık, Enter ve "Düzenle"
//  açar. Yapı düzenleme `manage_documents` izniyle: ekle, girintile, taşı, sürükle,
//  aktar, sil. Türetme ve kapsama işaretleri bu sayfadadır.
//  Başlık masaüstünde TEK satırdır: kod · ad · sürüm · durum, sağda kip anahtarı · belge onayı ·
//  Baseline (hazırlık rozeti düğmenin içinde) · Ekle · Diğer. "Diğer" bir açılır SÜTUNDUR: yaşam
//  döngüsü geçişleri ve belge işleri; içindeki denetimler kapalıyken de bağlı kalır (kendi
//  pencereleri, odak iadesi ve kısayolları bozulmaz). Telefonda (640 px altı) kip anahtarı, onay ve
//  Baseline düğmesi de "Diğer" sütunundadır. Baseline hazırlık listesi Baseline panelindedir.
//  Düzenleyici eklentileri: otomatik kayıt (writing/autosave.js), bul-değiştir (spec/replace),
//  odak kipi (Ctrl+Shift+F, Esc), "Yazdır / PDF olarak kaydet" (SpecPrintView), boş belgede ilk adım
//  (FirstStepHint).
// ============================================================================
import {
  Fragment,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { DocumentWindowControls } from '../../components/spec/DocumentDock.jsx'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import useWorkflowStates, { workflowRev } from '../../hooks/useWorkflowStates.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useShell } from '../../components/shell/ShellContext.jsx'
import '../../styles/motion-shell.css'
import DensityControl from '../../components/shell/DensityControl.jsx'
import ItemReviewPanel from '../../components/spec/ItemReviewPanel.jsx'
import { dialogIsOpen, isTypingTarget, usePageShortcuts } from '../../components/shell/shortcuts.js'
import {
  Button,
  EmptyState,
  Menu,
  SkeletonRows,
  SplitPane,
  useMediaQuery,
} from '../../components/ui/index.js'
import {
  IconArrowDown,
  IconCheck,
  IconComment,
  IconDoc,
  IconList,
  IconPanelRight,
  IconPlus,
  IconSettings,
  IconUser,
  IconShield,
  IconSidebar,
  IconTarget,
} from '../../components/common/Icons.jsx'
import ToolPanel from '../../components/shell/ToolPanel.jsx'
import OutlineAppendDialog from '../../components/spec/OutlineAppendDialog.jsx'
import ClassicOffice from '../../components/spec/ClassicOffice.jsx'
import DocumentAttachmentsPanel from '../../components/spec/DocumentAttachmentsPanel.jsx'
import { libraryAccept } from '../../services/fileIntentService.js'
import TrashItemImpact, { trashBlocker } from '../../components/spec/TrashItemImpact.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import RequirementForm from '../../components/requirements/RequirementForm.jsx'
import SpecBlock from '../../components/spec/SpecBlock.jsx'
import SpecOutline from '../../components/spec/SpecOutline.jsx'
import OutlineDrawer from '../../components/spec/OutlineDrawer.jsx'
import SpecActionToast from '../../components/spec/SpecActionToast.jsx'
import NodePanel from '../../components/spec/NodePanel.jsx'
import InsertDialog from '../../components/spec/InsertDialog.jsx'
import DeriveDialog from '../../components/spec/DeriveDialog.jsx'
import DuplicateDialog from '../../components/common/DuplicateDialog.jsx'
import VerifyingTestDialog from '../../components/tests/VerifyingTestDialog.jsx'
import { verifyingTestTypeOf } from '../../utils/duplicate.js'
import SpecExportMenu from '../../components/spec/SpecExportMenu.jsx'
import WordCoverDialog from '../../components/spec/WordCoverDialog.jsx'
import {
  DocumentPickerDialog,
  DocumentPropertiesDialog,
} from '../../components/spec/NodeDialogs.jsx'
import { DocStatusBadge } from '../../components/spec/specBadges.jsx'
import WorkflowBadge from '../../components/workflow/WorkflowBadge.jsx'
import { badgeOf } from '../../utils/workflow.js'
import { displayDocStatus, narrativeLockedOf } from '../../utils/docStatus.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import { animateOut } from '../../utils/motion.js'
import ItemLifecycle from '../../components/workflow/ItemLifecycle.jsx'
import useItemWorkflow from '../../hooks/useItemWorkflow.js'
import { SpecContext } from '../../components/spec/SpecContext.js'
import { ImageDocumentContext } from '../../context/RichTextContext.js'
import { useSpecReview } from '../../components/review/useSpecReview.jsx'
import { DiscussionContext } from '../../components/review/DiscussionContext.js'
import WatchToggle from '../../components/review/WatchToggle.jsx'
import FavoriteStar from '../../components/shell/FavoriteStar.jsx'
import DocumentApproval from '../../components/approval/DocumentApproval.jsx'
import { ReviewComments } from '../../components/qdms/LocalReviewPanel.jsx'
import OfficeComments from '../../components/spec/OfficeComments.jsx'
import QdmsPanel from '../../components/qdms/QdmsPanel.jsx'
import useQdmsWorkflow, { qdmsPolicy } from '../../components/qdms/useQdmsWorkflow.js'
import { qdmsText } from '../../i18n/qdms.js'
import ReopenDocumentDialog, {
  canReopenDocument,
} from '../../components/approval/ReopenDocumentDialog.jsx'
import { lockKey, useDocumentLocks } from '../../components/spec/useDocumentLocks.js'
import useLiveDocument from '../../components/spec/useLiveDocument.js'
import { useDocumentPresence } from '../../components/spec/useDocumentPresence.js'
import LivePeople, { ActivityNavigation } from '../../components/spec/LivePeople.jsx'
import StageBadge from '../../components/spec/StageBadge.jsx'
import useWritingMode from '../../components/spec/writing/useWritingMode.jsx'
import useInsertionMotion, {
  InsertionSnapshot,
} from '../../components/spec/writing/useInsertionMotion.js'
import { usePurposeGuide } from '../../components/spec/writing/usePurposeGuide.js'
import { noneToReport, notApplicable } from '../../components/spec/writing/purposeGuide.js'
import { SectionQuality } from '../../components/spec/writing/SectionGuidance.jsx'
import { scrollWithin } from '../../components/spec/writing/writingModel.js'
import { decisionIndex } from '../../utils/itemStatus.js'
import { dataRev, isStaleSnapshot, linksRev } from '../../utils/dataRev.js'
import {
  invalidateSpecDocuments,
  usePlannedMethods,
  useSpecDocuments,
} from '../../components/spec/useSpecResources.js'
import {
  INSERT_LABEL_KEYS,
  canMoveUnder,
  documentStats,
  indentTarget,
  indexById,
  insertKindsFor,
  insertPlacement,
  baseKindOf,
  placementAllowsKind,
  moveLocal,
  orderedKinds,
  nodeIndicators,
  outdentTarget,
  outlineOf,
  searchNodes,
  sectionLabelOf,
  sectionStats,
  swapTarget,
  visibleNodes,
} from '../../components/spec/documentModel.js'
import { useEditLock } from '../../hooks/useEditLock.js'
import {
  breakLock,
  createNode,
  deleteNode,
  convertNode,
  getDocumentCoverage,
  getSpecDocument,
  indentNode,
  moveNode,
  patchNode,
  outdentNode,
  promoteNode,
  specErrorText,
  transferNode,
} from '../../services/specDocumentsService.js'
import { buildLinkIndex } from '../../utils/linkIndex.js'
import { useProjectAddress } from '../../context/ProjectAddress.jsx'
import { componentKeyOf } from '../../utils/permissions.js'
import { REQ_PAGES } from '../../utils/constants.js'
import { emitNotice } from '../../utils/notify.js'
import { GlossaryOccurrencesProvider } from '../../components/rich/glossaryOccurrences.jsx'
import { formatDate, formatDateTime } from '../../utils/format.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import BaselineChip from '../../components/baselines/BaselineChip.jsx'
import { revisionHint, revisionText } from '../../utils/docRevision.js'
import DocBaselinesPanel from '../../components/baselines/DocBaselinesPanel.jsx'
import { useDocBaselines } from '../../components/baselines/useDocBaselines.js'
import { getModel } from '../../utils/dataModelStore.js'
import { featuresOf, isListedType } from '../../utils/docTypeFeatures.js'
import { readDocView, writeDocView } from '../../utils/docTable.js'
import { MATRIX_PARAM_KEYS, matrixSearch, parseMatrixSearch } from '../../utils/matrixUrl.js'
import DocModeSwitch from '../../components/spec/DocModeSwitch.jsx'
import DocumentHistory from '../../components/spec/history/DocumentHistory.jsx'
import SourceComparison from '../../components/spec/sourceCompare/SourceComparison.jsx'
import DocumentMiniMap from '../../components/spec/insights/DocumentMiniMap.jsx'
import BaselineReadiness, {
  ReadinessMark,
} from '../../components/spec/insights/BaselineReadiness.jsx'
import { ADD_KIND_ICONS } from '../../components/common/actionIcons.js'
import FirstStepHint, { firstItemBody } from '../../components/spec/FirstStepHint.jsx'
import SpecPrintView from '../../components/spec/SpecPrintView.jsx'
import {
  useWritingPresentation,
  WritingPresentation,
  WritingDirectory,
} from '../../components/spec/WritingPresentation.jsx'
import useDocReplace from '../../components/spec/replace/useDocReplace.jsx'
import useNotePolicy from '../../components/spec/writing/useNotePolicy.js'
import { AUTOSAVE_PREF } from '../../components/spec/writing/autosave.js'
import { IconEye } from '../../components/common/Icons.jsx'
import '../../styles/editor-plus.css'
// Belge içi değişiklik izleme (07-belge-onayi §3, §5.1): işaretler, bekleyen kararlar, panel.
import useDocumentChanges from '../../components/spec/changes/useDocumentChanges.js'
import ChangesPanel from '../../components/spec/changes/ChangesPanel.jsx'
import ChangeDialogs from '../../components/spec/changes/ChangeDialogs.jsx'
import RemovedPlaceholder from '../../components/spec/changes/RemovedPlaceholder.jsx'
import {
  ChangeNavigator,
  ChangesControl,
  EditsPendingIndicator,
} from '../../components/spec/changes/ChangesControls.jsx'
import { makeFieldText, placeRemoved } from '../../components/spec/changes/changeModel.js'
import { changeErrorText } from '../../services/documentChangesService.js'
import { verificationMethodLabel } from '../../utils/testVerification.js'

// Tablo kipi (Bağ matrisi) yalnız açıldığında yüklenir: Yaz kipi matrisin kodunu taşımaz.
const LinkMatrix = lazy(() => import('../../components/matrix/LinkMatrix.jsx'))
const SectionResources = lazy(() => import('../../components/spec/writing/SectionResources.jsx'))

export const CHUNK = 60
const PANEL_OVERLAY_BELOW = 1100
// B2-3: onaylı belgede değişmeyen anlatı düğümleri (sunucu NARRATIVE_NODE_KINDS ile aynı).
const NARRATIVE_KINDS = ['heading', 'text', 'clause']
// V6: ekleme menülerinin sıraları; içerik belge tipinin verisinden (documentModel.insertKindsFor).
const TOOLBAR_INSERT_ORDER = [
  'requirement-new',
  'heading',
  'text',
  'clause',
  'requirement-existing',
  'testItem-new',
  'testItem',
]
const EXISTING_KINDS = ['requirement-existing', 'testItem']
/** Araç çubuğu: gereksinim yoksa yeni test maddesi öne gelir; mevcut-kayıt seçeneklerinden önce ayraç. */
function toolbarInsertKinds(allowed) {
  let list = orderedKinds(TOOLBAR_INSERT_ORDER, allowed)
  if (!list.includes('requirement-new') && list.includes('testItem-new'))
    list = ['testItem-new', ...list.filter((k) => k !== 'testItem-new')]
  return list
}
const peerKind = (node) =>
  node.kind === 'requirement' || node.kind === 'testItem' ? node.kind + '-new' : node.kind
// SpecContext'te kararli sarmalayiciyla sunulan islevler (bkz. ctxLatest).
const CTX_FN_KEYS = [
  'onGuideAction',
  'canInsertPeer',
  'onInsertPeer',
  'onPanel',
  'panelTabs',
  'lockOf',
  'kindTargets',
  'onSelect',
  'onToggleCheck',
  'onToggleCollapse',
  'onStartEdit',
  'onFields',
  'onStructure',
  'onPromote',
  'onDerive',
  'onVerifyingTest',
  'onDuplicate',
  'related',
  'onBreakLock',
  'onOpenRecord',
  'onOpenThreads',
  'onDragStart',
  'onDragEnd',
  'onDragOver',
  'onDrop',
  'onChangeAction',
  'onChangeBar',
]
// Belge hakkı (document.rights.canEditContent) bu rol izinlerinin YERİNE geçer (sunucu: eklemeli).
const DOC_GRANT_PERMS = ['write', 'manage_documents', 'add_requirement', 'add_test']
// Belge onayının yetki kodları: metni documentChangesService.changeErrorText verir.
const BD_ONLY_CODES = [
  'DOCUMENT_MANAGER_REQUIRED',
  'DOCUMENT_GRANT_CONTENT_ONLY',
  'REMOVAL_VIA_DOCUMENT',
]
const EMPTY = []

// Gömülü matris hücre düzenlemesini çift tık, F2 ve Enter ile açar.
// Belge kilitliyken satır gezintisi, arama ve dışa aktarma kullanılabilir.
function guardLockedCell(event) {
  if (event.type === 'keydown' && !['Enter', 'F2'].includes(event.key)) return
  const target = event.target
  if (!target.closest?.('td[data-editable], tbody input[type="checkbox"]')) return
  if (event.type === 'click' && !target.closest('button, input, label')) return
  event.preventDefault()
  event.stopPropagation()
}

/** Adresten Tablo kipinin (matrisin) anahtarlarını ve eski `methods` anahtarını çıkarır. */
function withoutTableParams(p) {
  const x = new URLSearchParams()
  for (const [k, v] of new URLSearchParams(p))
    if (!MATRIX_PARAM_KEYS.includes(k) && k !== 'methods' && k !== 'compare') x.append(k, v)
  return x
}
/** Tablo kipinin adresi: belge / düğüm / öğe korunur, `view=table` + matris parçası. */
function withTableParams(p, matrixPart = '') {
  const x = withoutTableParams(p)
  x.set('view', 'table')
  for (const [k, v] of new URLSearchParams(matrixPart || '')) if (k !== 'view') x.set(k, v)
  return x
}

const rowKeyOf = (node) =>
  node.kind === 'requirement'
    ? lockKey('requirement', node.requirementId)
    : node.kind === 'testItem'
      ? lockKey('testcase', node.testCaseId)
      : lockKey('documentNode', node.id)

function DocumentProviders({ ctx, doc, channel, reader, onActivity, children }) {
  return (
    <SpecContext.Provider value={ctx}>
      <ImageDocumentContext.Provider value={doc}>
        <LiveCommentContext.Provider value={channel}>
          <LiveDraftContext.Provider value={reader}>
            <ActivityNavigation.Provider value={onActivity}>{children}</ActivityNavigation.Provider>
          </LiveDraftContext.Provider>
        </LiveCommentContext.Provider>
      </ImageDocumentContext.Provider>
    </SpecContext.Provider>
  )
}
export default function SpecDocument({ onNavigate }) {
  const { currentUser } = useAuth()
  return <DocumentWorkspace key={currentUser?.id} onNavigate={onNavigate} />
}

function DocumentWorkspace({ onNavigate }) {
  const app = useApp()
  const {
    projectId,
    requirements = EMPTY,
    testCases = EMPTY,
    links = EMPTY,
    components = EMPTY,
  } = app
  const personnel = app.personnel || EMPTY
  const { can, isProjectLead, currentUser } = useAuth()
  const { t, lang } = useLang()
  // 5b: yaşam döngüsü durumu rozetleri — gereksinim ve test için ikişer toplu çağrı (blok başına istek yok).
  const wfReq = useWorkflowStates('requirement', { rev: workflowRev(requirements) })
  const wfTest = useWorkflowStates('testcase', { rev: workflowRev(testCases) })
  const shell = useShell()
  const { paused, search: frozenSearch, minimize, close } = useDocumentWindow()
  const [routeParams, setRouteParams] = useSearchParams()
  const windowParams = useMemo(
    () => (frozenSearch == null ? null : new URLSearchParams(frozenSearch)),
    [frozenSearch],
  )
  const params = windowParams ?? routeParams
  const routeWriter = useRef(null)
  routeWriter.current = paused ? null : setRouteParams
  const setParams = useCallback((...args) => routeWriter.current?.(...args), [])
  const docId = params.get('doc')
  const workflow = useQdmsWorkflow(projectId, docId, currentUser?.id, paused)
  const nodeParam = params.get('node')
  const itemParam = params.get('item')
  const documentScope = JSON.stringify([projectId, docId])
  const [officeTools, setOfficeTools] = useState(null)
  const [officeEditing, setOfficeEditing] = useState(false)
  const [officeReadEpoch, setOfficeReadEpoch] = useState(0)
  const documentScopeRef = useRef(documentScope)
  documentScopeRef.current = documentScope
  const [inspection, setInspection] = useState(null)
  const inspectionMode = inspection?.scope === documentScope ? inspection.kind : 'live'
  const sourceOpenerRef = useRef(null)
  const returnFocusRef = useRef(null)
  const liveContentRef = useRef(null)
  useEffect(() => {
    setInspection(null)
    returnFocusRef.current = null
  }, [documentScope])
  useEffect(() => {
    if (inspectionMode !== 'live' || !returnFocusRef.current) return
    // Geçmiş, kip anahtarından açılır: dönüşte odak seçili kipe verilir.
    const opener =
      returnFocusRef.current === 'history'
        ? liveContentRef.current?.querySelector(
            '[data-testid="doc-mode-switch"] [aria-checked="true"]',
          )
        : sourceOpenerRef.current
    returnFocusRef.current = null
    opener?.focus()
  }, [inspectionMode])
  const showOutlinePane = useMediaQuery('(min-width: 1024px)', true)
  // U27: 1024px altında ana hat, arama ve Değiştir çekmecede açılır.
  const [outlineDrawerOpen, setOutlineDrawerOpen] = useState(false)
  const outlineDrawerTriggerRef = useRef(null)
  const outlineRef = useRef(null)
  // Çekmece açılınca çalışacak komut ('search' | 'replace'): Ctrl+F / Ctrl+H.
  const outlineCmdRef = useRef(null)
  const runOutlineCmd = (cmd) =>
    cmd === 'replace' ? outlineRef.current?.openReplace() : outlineRef.current?.focusSearch()
  useEffect(() => {
    if (showOutlinePane) setOutlineDrawerOpen(false)
  }, [showOutlinePane])
  // U7 + U8: eylem bildirimi (bağlantı ve Geri al taşıyabilir).
  const [actionToast, setActionToast] = useState(null)
  // U23: "?" listesinde Belge grubu.
  usePageShortcuts('document', !paused)
  const phone = useMediaQuery('(max-width: 639px)')
  const [moreOpen, setMoreOpen] = useState(false)
  const [resource, setResource] = useState(null)
  const activeResource = resource?.scope === documentScope ? resource : null
  useEffect(() => {
    setResource(null)
  }, [documentScope])
  const [density, setDensity] = useUiPref('density')
  const [panelWidth, setPanelWidth] = useUiPref('panelWidth')
  // Düzenleyici eklentileri: kullanıcı başına hatırlanan otomatik kayıt ve odak kipi tercihleri.
  const [autosavePref, setAutosavePref] = useUiPref(AUTOSAVE_PREF, true)
  const [focusPref, setFocusPref] = useUiPref('docFocus', false)
  const [printing, setPrinting] = useState(false)
  const notePolicy = useNotePolicy(projectId)
  const { methods, labelOf } = usePlannedMethods()
  const {
    documents,
    loading: documentsLoading,
    error: documentsError,
  } = useSpecDocuments(projectId)

  // --- Belge verisi ---------------------------------------------------------------
  const [state, setState] = useState({
    scope: documentScope,
    status: 'loading',
    data: null,
    error: null,
  })
  const [version, setVersion] = useState(0) // her yeniden yüklemede artar (kapsama tazelenir)
  const loadSequence = useRef(0)
  const stateRef = useRef(state)
  stateRef.current = state
  // Ek A.1: belgeye bir yaşam döngüsü uygulanıyorsa durum geçişle yönetilir; onay dışı `locksContent`
  // durumunda (ya da durumun yazma rolü dışındaysak) yapı düzenleme araçları pasifleşir (A.9).
  const docWf = useItemWorkflow('document', docId, [version])
  const docWfData = docWf.data?.workflow ? docWf.data : null
  const wfLocksDoc = Boolean(docWfData?.editBlocked && !docWfData?.locked)
  const latestLoad = useRef(null)
  const tRef = useRef(t)
  tRef.current = t
  const load = useCallback(
    ({ silent = false } = {}) => {
      if (!docId || !projectId) return Promise.resolve(null)
      const scope = JSON.stringify([projectId, docId])
      if (scope !== documentScopeRef.current) return Promise.resolve(null)
      const sequence = ++loadSequence.current
      if (!silent) setState({ scope, status: 'loading', data: null, error: null })
      const outdated = () => sequence !== loadSequence.current || scope !== documentScopeRef.current
      // Araya daha yeni bir okuma girdiyse bekleyen çağıran ONUN sonucunu alır; belge değiştiyse ya
      // da sayfa kapandıysa sonuç yoktur.
      const newer = () => {
        const last = latestLoad.current
        return scope === documentScopeRef.current && last?.sequence === loadSequence.current
          ? last.promise
          : null
      }
      const read = async () => {
        try {
          const data = await getSpecDocument(projectId, docId)
          if (outdated()) return newer()
          setState({ scope, status: 'ready', data, error: null })
          setVersion((v) => v + 1)
          return data
        } catch (err) {
          if (outdated()) return newer()
          // Geçici hatada (ağ, 429, 5xx) sessiz okuma açık belgeyi kaldırmaz; erişim / bulunamadı
          // hataları hata ekranına düşer.
          const transient = !err?.status || err.status === 429 || err.status >= 500
          const keep = (s) => silent && transient && s.scope === scope && s.status === 'ready'
          if (keep(stateRef.current))
            emitNotice('toast.raw', 'error', {
              text: specErrorText(err, tRef.current, 'spec.view.error'),
              code: err?.code,
            })
          setState((s) => (keep(s) ? s : { scope, status: 'error', data: null, error: err }))
          return null
        }
      }
      const promise = read()
      latestLoad.current = { sequence, promise }
      return promise
    },
    [projectId, docId],
  )
  useEffect(() => {
    load()
    return () => {
      loadSequence.current += 1
    }
  }, [load])

  const doc =
    state.scope === documentScope && state.data?.document?.id === docId ? state.data.document : null
  const knownProcess =
    doc?.rights?.qdmsManaged && !workflow.data?.managed
      ? { managed: true, rights: {} }
      : workflow.data
  const {
    classic,
    locked: processLocked,
    managed,
  } = qdmsPolicy(knownProcess, currentUser?.id, doc?.ownerId)
  const qdmsBaselineId = workflow.data?.managed ? workflow.data.baselineId : undefined
  const q = qdmsText(lang)
  // İçerik yetkisi belgeye aittir. Proje rolü ya da onaycı olmak yazma hakkı vermez.
  const ownsDocument = Boolean(currentUser?.id && doc?.ownerId === currentUser.id)
  const qdmsLocked =
    processLocked ||
    !ownsDocument ||
    doc?.rights?.canEditContent === false ||
    Boolean(doc?.approvalCompletedAt)
  const docGrant = ownsDocument && !qdmsLocked
  const docCan = useCallback(
    (perm, comp) =>
      !qdmsLocked && (can(perm, comp) || (docGrant && DOC_GRANT_PERMS.includes(perm))),
    [can, docGrant, qdmsLocked],
  )
  const nativeFormat = nativeDocumentFormat(doc)
  const spreadsheet = nativeFormat === 'xlsx'
  const officeLayout = Boolean(
    doc?.type?.authoringPurpose === 'text' && (nativeFormat || doc.officeAvailable),
  )
  const canManage = docCan('manage_documents') && !wfLocksDoc && !officeLayout
  // 07-belge-onayi: belge yöneticisi (sahip / yürütücü). Haklar gelmiyorsa (eski sunucu) bugünkü gibi.
  const docRights = doc?.rights || null
  const docManager = docRights
    ? Boolean(docRights.isManager || docRights.canManagePermissions) && !docRights.editsPending
    : true

  // --- Belge baseline'ları (Aşama 5a): çip belge okumasından, liste panel açılınca yüklenir ----
  const [baselinesOpen, setBaselinesOpen] = useState(() => params.get('panel') === 'baselines')
  const baselineApi = useDocBaselines(projectId, docId, {
    includeSafety: true,
    enabled: baselinesOpen || inspectionMode === 'history',
  })
  // Geçmiş kipinde baseline listesi belgenin eski hâllerinin yanında durur; kapatılabilir.
  const [historyBaselines, setHistoryBaselines] = useState(
    () => params.get('compare') !== 'versions',
  )
  const nodes = doc ? state.data?.nodes || EMPTY : EMPTY
  const sections = usePurposeGuide(projectId, spreadsheet ? null : doc, nodes, lang)
  const sectionById = useMemo(
    () => new Map(sections.filter((s) => s.nodeId).map((s) => [s.nodeId, s])),
    [sections],
  )
  const guideRequest = useRef(null)
  const [guideSaving, setGuideSaving] = useState(false)
  useEffect(() => {
    if (activeResource?.kind === 'section' && !sectionById.has(activeResource.nodeId))
      setResource(null)
  }, [activeResource, sectionById])
  const rememberAddress = useProjectAddress()?.remember
  useEffect(() => {
    if (doc && nodes.length) rememberAddress?.(doc.id, nodes)
  }, [rememberAddress, doc, nodes])
  const setNodes = useCallback(
    (next) =>
      setState((s) =>
        s.scope === documentScope && s.data ? { ...s, data: { ...s.data, nodes: next } } : s,
      ),
    [documentScope],
  )
  const byId = useMemo(() => indexById(nodes), [nodes])

  // --- Canlı kayıt verisi (AppContext) -------------------------------------------
  const reqById = useMemo(() => new Map(requirements.map((r) => [r.id, r])), [requirements])
  const testById = useMemo(() => new Map(testCases.map((x) => [x.id, x])), [testCases])
  // B2-3: yaşam döngüsü OLMAYAN ve "Onaylı" görünen belgede başlık / metin / madde metni düğümleri
  // değişmez (sunucu 409 DOCUMENT_APPROVED). Düzenleme baştan kapatılır; önce belge yeniden açılır.
  const narrativeLocked = useMemo(
    () =>
      narrativeLockedOf(doc, {
        workflowKnown: Boolean(docWf.data),
        hasWorkflow: Boolean(docWfData),
        rows: nodes
          .filter((n) => n.kind === 'requirement' || n.kind === 'testItem')
          .map((n) =>
            n.kind === 'requirement' ? reqById.get(n.requirementId) : testById.get(n.testCaseId),
          ),
      }),
    [doc, docWf.data, docWfData, nodes, reqById, testById],
  )
  // K2-F4: sunucunun `narrativeLocked`u okuma anında sabittir. Maddeler kayıt panelinden tek tek
  // onaylanınca (yalnız app.refresh) görünen bütün maddeler onaylı hâle geldiğinde belge TEK sessiz
  // okumayla tazelenir ki kilit hemen devreye girsin. Yalnız geçiş tetikler (döngü açmaz).
  const liveAllApproved = useMemo(() => {
    const rows = nodes
      .filter((n) => n.kind === 'requirement' || n.kind === 'testItem')
      .map((n) =>
        n.kind === 'requirement' ? reqById.get(n.requirementId) : testById.get(n.testCaseId),
      )
    return rows.length > 0 && rows.every((row) => row?.approvalStatus === 'Approved')
  }, [nodes, reqById, testById])
  const approvedSeen = useRef(null)
  const serverUnlocked = doc?.narrativeLocked === false
  const hasDoc = Boolean(doc)
  useEffect(() => {
    if (!hasDoc) {
      approvedSeen.current = null
      return
    }
    const prev = approvedSeen.current
    approvedSeen.current = { docId, all: liveAllApproved }
    if (prev?.docId === docId && !prev.all && liveAllApproved && serverUnlocked)
      void load({ silent: true })
    // `load` yalnız belge değişince yenilenir; sunucu bayrağı tetikleyici değildir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveAllApproved, docId, hasDoc])
  const [reopenOpen, setReopenOpen] = useState(false)
  const linkIndex = useMemo(
    () => buildLinkIndex({ links, requirements, testCases, glossary: EMPTY }),
    [links, requirements, testCases],
  )
  const reqOf = useCallback((id) => reqById.get(id) || null, [reqById])

  // Bloklar belge okumasındaki kopyadan çizilir. Koşum, onay, geçiş, geri alma gibi yazma yolları
  // proje koleksiyonlarını tazeler: değişen canlı satırın gerisinde kalan blok varsa belge TEK
  // sessiz okumayla yenilenir. Yalnız koleksiyon değişimi tetikler (düğüm değişimi döngü açmaz).
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const prevLive = useRef(null)
  useEffect(() => {
    const prev = prevLive.current
    prevLive.current = { reqById, testById }
    if (!prev) return
    const behind = (before, after, id, snapshot) =>
      Boolean(id) && isStaleSnapshot(before.get(id), after.get(id), snapshot)
    const stale = nodesRef.current.some(
      (n) =>
        behind(prev.reqById, reqById, n.requirementId, n.requirement) ||
        behind(prev.testById, testById, n.testCaseId, n.testCase),
    )
    if (stale) load({ silent: true })
    // `load` yalnız belge değişince yenilenir; o okuma zaten günceldir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqById, testById])

  // V diyagramındaki "Türet" adımı ?derive=1 ile gelir: türetme penceresi kendiliğinden açılır. Kaynak
  // olarak alt karşılığı olmayan gereksinimler seçilir; hepsinin karşılığı varsa tüm gereksinimler.
  const deriveParam = params.get('derive')
  const deriveHandled = useRef(null)
  useEffect(() => {
    if (state.status !== 'ready' || !deriveParam || deriveHandled.current === docId) return
    deriveHandled.current = docId
    const reqNodes = nodes.filter((n) => n.kind === 'requirement' && n.requirementId)
    const uncovered = reqNodes.filter(
      (n) => !(linkIndex.get(n.requirementId)?.children || []).length,
    )
    const pick = uncovered.length ? uncovered : reqNodes
    if (pick.length) setDeriveIds(pick.map((n) => n.id))
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.delete('derive')
        return next
      },
      { replace: true },
    )
    // yalnız belge hazır olduğunda bir kez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, deriveParam, docId])

  // --- Seçim -----------------------------------------------------------------------
  const selectedId = nodeParam && byId.has(nodeParam) ? nodeParam : null
  const selectedNode = selectedId ? byId.get(selectedId) : null
  const [panelDismissed, setPanelDismissed] = useState(false)
  const [commentRequest, setCommentRequest] = useState(null)
  // Değişiklikler panelini kapatan işlev (kanca aşağıda kurulur): bir kaydı / bloğu açıkça açmak
  // (`opts.open`: bloğa tıklama, bağ, tablo satırı) Değişiklikler panelinin yerine o paneli
  // gösterir; klavyeyle gezinme ve değişikliğe atlama paneli değiştirmez.
  const closeChangesPanelRef = useRef(null)
  const initialScroll = useRef(null)
  const clickAnchor = useRef(null)
  const selectionIntent = useRef(0)
  const [pendingScroll, setPendingScroll] = useState(null)
  const scrollRef = useRef(null)
  // Panel ilk kez açılınca satırlar yeniden akar. Yalnız bu yerleşim farkını telafi et.
  useLayoutEffect(() => {
    const anchor = clickAnchor.current
    if (!anchor || anchor.id !== selectedId) return
    clickAnchor.current = null
    if (!anchor.el.isConnected || !scrollRef.current) return
    const delta = anchor.el.getBoundingClientRect().top - anchor.top
    if (Math.abs(delta) > 0.5) scrollRef.current.scrollTop += delta
  }, [selectedId, panelDismissed])
  const select = useCallback(
    (nodeId, opts) => {
      selectionIntent.current += 1
      setCommentRequest(null)
      if (!opts?.fromLink) initialScroll.current = nodeId ? docId + ':' + nodeId : null
      if (opts?.stationary) {
        setPendingScroll(null)
        const el = document.getElementById('spec-node-' + nodeId)
        // Seçili satırda kalem açıldığında masaüstünde seçim ve panel değişmez.
        // Bu durumda konum düzeltmesi çalışmaz, eski konumu da saklama.
        const sameRow = opts.keepPanel && !phone && el?.getAttribute('aria-selected') === 'true'
        // Hareketin ara konumu panelin oluşturduğu yerleşim farkı değildir.
        clickAnchor.current =
          el && !sameRow && !el.classList.contains('spec-insert-current')
            ? { el, id: nodeId, top: el.getBoundingClientRect().top }
            : null
      } else clickAnchor.current = null
      // `keepPanel`: düzenleyici bloktan bloğa geçerken kapatılmış kayıt paneli yeniden açılmaz.
      // Dar ekranda otomatik açılan panel yeni satırı örter. Satıra bilinçli
      // dokunulduğunda, aynı satır seçili olsa bile, panel her zamanki gibi açılır.
      if (!opts?.keepPanel) {
        const covered =
          opts?.inserted &&
          window.matchMedia?.(`(max-width: ${PANEL_OVERLAY_BELOW - 1}px)`)?.matches
        setPanelDismissed(Boolean(covered))
      }
      if (nodeId && opts?.open) closeChangesPanelRef.current?.()
      if (nodeId) setBaselinesOpen(false)
      setParams(
        (p) => {
          const x = new URLSearchParams(p)
          const n = nodeId ? byId.get(nodeId) : null
          if (nodeId) x.set('node', nodeId)
          else x.delete('node')
          // `opts.itemId`: yeni oluşturulan düğümde `byId` (bu kapanış) henüz eski; öğe kimliği
          // dışarıdan verilir ki panel Bağlar / Koşumlar sekmeleriyle açılsın.
          const rid = n?.requirementId || n?.testCaseId || (nodeId ? opts?.itemId : null)
          if (rid) x.set('item', rid)
          else x.delete('item')
          return x
        },
        { replace: true, preventScrollReset: true },
      )
    },
    [byId, setParams, docId, phone],
  )
  // ?item=<id> ile gelindiyse (derin bağ) bu belgedeki düğümü seç.
  const resolvedItem = useRef(null)
  useEffect(() => {
    if (state.status !== 'ready' || !itemParam || nodeParam || resolvedItem.current === itemParam)
      return
    resolvedItem.current = itemParam
    const n = nodes.find((x) => x.requirementId === itemParam || x.testCaseId === itemParam)
    if (n) select(n.id, { fromLink: true })
  }, [state.status, itemParam, nodeParam, nodes, select])

  // --- Kipler: Yaz / Tablo / Geçmiş (V6, S10) -------------------------------------------
  //  Adres sözleşmesi: spec-document?doc=<id>&view=table[&preset=][&gap=][&scope=descendants].
  //  Tablo = Bağ matrisi bu belgeye kapsamlı; varsayılan hazır görünüm ve kapsam belge tipinin
  //  verisinden (featuresOf(type).tableView: müşteri -> tidm, TDAP -> methods + proje kapsamı,
  //  diğerleri -> document). Varsayılana eşit değerler adrese yazılmaz. Eski `?methods=1`
  //  (V diyagramı "yöntem seç") = Tablo + `gap=noMethod`. Kullanıcı + belge başına son kip
  //  (Yaz / Tablo) hatırlanır; adres açıkça bir kip, düğüm ya da öğe veriyorsa tercih ezilir.
  const viewParam = params.get('view')
  const searchKey = params.toString()
  const docFeatures = useMemo(() => featuresOf(doc?.type), [doc?.type])
  const tableDefaults = useMemo(
    () => ({
      preset: docFeatures.tableView?.preset || 'document',
      scope: docFeatures.tableView?.scope === 'project' ? 'project' : 'document',
    }),
    [docFeatures],
  )
  const tableScopes = useMemo(
    () =>
      tableDefaults.scope === 'project'
        ? ['project', 'document', 'descendants']
        : ['document', 'descendants'],
    [tableDefaults],
  )
  const tableMode = !officeLayout && viewParam === 'table' && inspectionMode === 'live'
  const docMode = inspectionMode === 'history' ? 'history' : tableMode ? 'table' : 'write'
  const tableStateFrom = useCallback(
    (search) => {
      const parsed = parseMatrixSearch(search)
      return {
        ...parsed,
        view: null,
        docs: docId ? [docId] : [],
        preset: parsed.preset || tableDefaults.preset,
        scope: parsed.scope || tableDefaults.scope,
      }
    },
    [docId, tableDefaults],
  )
  const tableState = useMemo(() => tableStateFrom(searchKey), [tableStateFrom, searchKey])
  // Proje kapsamında (TDAP yöntem tablosu) satırlar gereksinimdir; belge kapsamında test maddeleri de.
  const tableIncludeTests = tableState.scope !== 'project'
  /** Tablo durumunun adres parçası (varsayılana eşit hazır görünüm / kapsam yazılmaz). */
  const tableSearchOf = useCallback(
    (st) =>
      matrixSearch({
        ...st,
        docs: [],
        view: null,
        preset: st.preset && st.preset !== tableDefaults.preset ? st.preset : null,
        scope: st.scope && st.scope !== tableDefaults.scope ? st.scope : null,
      }),
    [tableDefaults],
  )
  // Tablodan çıkınca son Tablo durumu (sütunlar, eksikler) belge kapsamı için saklanır: geri dönüşte
  // ve Yaz kipindeki "Excel (tablo)" çıktısında aynı sütunlar kullanılır.
  const lastTableRef = useRef(null)
  const lastTableSearch = () =>
    lastTableRef.current?.scope === documentScope ? lastTableRef.current.search : null
  const exportTableState =
    tableMode || lastTableSearch() === null ? tableState : tableStateFrom(lastTableSearch())
  const onTableState = useCallback(
    (next) =>
      setParams((p) => withTableParams(p, tableSearchOf(next)), {
        replace: true,
      }),
    [setParams, tableSearchOf],
  )
  // Eski V adımı: ?methods=1 -> Tablo + "Yöntemi yok" eksik süzgeci.
  useEffect(() => {
    if (params.get('methods') !== '1') return
    setParams(
      (p) => {
        const gaps = parseMatrixSearch(p).gap
        const x = new URLSearchParams(p)
        x.delete('methods')
        x.set('view', 'table')
        if (!gaps.includes('noMethod')) x.set('gap', [...gaps, 'noMethod'].join(','))
        return x
      },
      { replace: true },
    )
  }, [params, setParams])

  // --- Görünür liste, parçalı çizim, arama -----------------------------------------
  const [collapsed, setCollapsed] = useState(() => new Set())
  const [miniMapOpen, setMiniMapOpen] = useState(false)
  const [insightTarget, setInsightTarget] = useState(null)
  const [renderCount, setRenderCount] = useState(CHUNK)
  useEffect(() => {
    setRenderCount(CHUNK)
    setCollapsed(new Set())
  }, [docId])
  // Açık düzenleyicinin bloğu (anlık görüntüsü): uzaktan gelen taşıma, ekleme ya da silme onu
  // çizimden düşürmemeli; düşerse yazılmakta olan metin kaybolur.
  const [pinned, setPinned] = useState(null)
  const pinnedIndex = useRef(0)
  const visible = useMemo(() => {
    let closed = collapsed
    if (pinned) {
      closed = new Set(collapsed)
      let up = byId.get(pinned.id)
      for (let i = 0; up?.parentNodeId && i < nodes.length; i += 1) {
        closed.delete(up.parentNodeId)
        up = byId.get(up.parentNodeId)
      }
    }
    const list = visibleNodes(nodes, closed)
    if (!pinned) return list
    const at = list.findIndex((n) => n.id === pinned.id)
    if (at >= 0) {
      pinnedIndex.current = at
      // Başkası bloğun türünü değiştirdiyse (kilit düşmüşken) düzenleyici yeniden kurulmasın.
      if (list[at].kind === pinned.kind) return list
      return list.map((n, i) => (i === at ? pinned : n))
    }
    // Başkası maddeyi kaldırdı: metin kopyalanabilsin diye blok eski yerinde kalır.
    const kept = [...list]
    kept.splice(Math.min(pinnedIndex.current, kept.length), 0, pinned)
    return kept
  }, [nodes, byId, collapsed, pinned])
  const pinnedAt = useMemo(
    () => (pinned ? visible.findIndex((n) => n.id === pinned.id) : -1),
    [visible, pinned],
  )
  const rendered = useMemo(
    () => visible.slice(0, Math.max(renderCount, pinnedAt + 1)),
    [visible, renderCount, pinnedAt],
  )
  const remaining = visible.length - rendered.length
  const insertionMotion = useRef(null)
  // Aynı belgeye geri dönülse de eski ekleme yeni oturumda seçim yapmasın.
  useLayoutEffect(() => {
    selectionIntent.current += 1
  }, [documentScope, paused, tableMode, officeLayout, inspectionMode])
  const markInsertion = useInsertionMotion(
    scrollRef,
    paused || tableMode || officeLayout || inspectionMode !== 'live' ? null : documentScope,
    byId,
    insertionMotion,
  )
  // İlk yükleme ve büyük öbekler (> 30 blok) dışında yeni bloklar yerinde belirir.
  const seenIds = useRef({ doc: null, ids: null })
  const enteringIds = useMemo(() => {
    const seen = seenIds.current
    if (seen.doc !== docId || !seen.ids) return null
    const fresh = rendered.filter((n) => !seen.ids.has(n.id)).map((n) => n.id)
    return fresh.length > 0 && fresh.length <= 30 ? new Set(fresh) : null
  }, [rendered, docId])
  useEffect(() => {
    const seen = seenIds.current
    if (seen.doc !== docId) {
      seenIds.current = {
        doc: docId,
        ids: rendered.length ? new Set(rendered.map((n) => n.id)) : null,
      }
      return
    }
    if (!seen.ids) {
      if (rendered.length) seen.ids = new Set(rendered.map((n) => n.id))
      return
    }
    for (const n of rendered) seen.ids.add(n.id)
  }, [rendered, docId])
  // Taşınan blok: yeni yerinde kısa vurgu, eski yerinin üstündeki blokta ince iz.
  const [movedMark, setMovedMark] = useState(null)
  const movedTimer = useRef(null)
  useEffect(() => () => clearTimeout(movedTimer.current), [])
  const markMoved = useCallback(
    (nodeId) => {
      const at = nodes.findIndex((x) => x.id === nodeId)
      setMovedMark({ id: nodeId, oldPrev: at > 0 ? nodes[at - 1].id : null })
      clearTimeout(movedTimer.current)
      movedTimer.current = setTimeout(() => setMovedMark(null), 1300)
    },
    [nodes],
  )
  useEffect(() => {
    if (pinnedAt >= renderCount) setRenderCount(pinnedAt + CHUNK)
  }, [pinnedAt, renderCount])

  const [query, setQuery] = useState('')
  const [indicator, setIndicator] = useState(null)
  const [hitIndex, setHitIndex] = useState(0)
  const hitSet = useMemo(() => {
    if (indicator) {
      const s = new Set()
      for (const n of nodes) {
        const ind = nodeIndicators(n, n.requirementId ? reqOf(n.requirementId) : null)
        if (ind[indicator] || (indicator === 'changed' && ind.removed)) s.add(n.id)
      }
      return s
    }
    return searchNodes(nodes, query)
  }, [nodes, query, indicator, reqOf])
  const hitList = useMemo(
    () => (hitSet ? nodes.filter((n) => hitSet.has(n.id)).map((n) => n.id) : EMPTY),
    [hitSet, nodes],
  )
  useEffect(() => setHitIndex(0), [query, indicator])

  const outline = useMemo(() => outlineOf(nodes), [nodes])
  const stats = useMemo(() => sectionStats(nodes, reqOf), [nodes, reqOf])
  const docStats = useMemo(() => documentStats(nodes, reqOf), [nodes, reqOf])

  // Atlama: hedef çizilmemişse çizim sayısı artırılır, sonra kaydırılır.
  const jumpTo = useCallback(
    (id, block = 'start') => {
      const idx = visible.findIndex((n) => n.id === id)
      if (idx < 0) return
      if (idx >= renderCount) setRenderCount(idx + CHUNK)
      setPendingScroll({ id, block })
    },
    [visible, renderCount],
  )
  useEffect(() => {
    if (!pendingScroll) return
    const el = document.getElementById(`spec-node-${pendingScroll.id}`)
    if (el) {
      if (scrollRef.current) scrollWithin(scrollRef.current, el, pendingScroll.block)
      else el.scrollIntoView?.({ block: pendingScroll.block, behavior: 'auto' })
      setPendingScroll(null)
    }
  }, [pendingScroll, rendered])

  // Adreste ?node= varsa (paylaşılan bağ, türetmeden "hedef belgeyi aç") ilk açılışta oraya kaydır.
  useEffect(() => {
    const key = `${docId}:${nodeParam}`
    if (state.status !== 'ready' || !nodeParam || initialScroll.current === key) return
    if (!byId.has(nodeParam)) return
    initialScroll.current = key
    jumpTo(nodeParam, 'nearest')
  }, [state.status, docId, nodeParam, byId, jumpTo])

  const stepHit = useCallback(
    (delta) => {
      if (!hitList.length) return
      const i = (hitIndex + delta + hitList.length) % hitList.length
      setHitIndex(i)
      jumpTo(hitList[i], 'center')
    },
    [hitList, hitIndex, jumpTo],
  )

  // scroll-spy
  const [activeHeading, setActiveHeading] = useState(null)
  const spyRaf = useRef(0)
  const onScroll = useCallback(() => {
    cancelAnimationFrame(spyRaf.current)
    spyRaf.current = requestAnimationFrame(() => {
      const c = scrollRef.current
      if (!c) return
      const top = c.getBoundingClientRect().top + 90
      let active = null
      for (const el of c.querySelectorAll('[data-heading-id]')) {
        if (el.getBoundingClientRect().top <= top) active = el.getAttribute('data-heading-id')
        else break
      }
      setActiveHeading(active)
    })
  }, [])
  // Altlık kaydırıcı: sona yaklaşınca sonraki parça.
  const sentinelRef = useRef(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined' || remaining <= 0) return undefined
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setRenderCount((c) => c + CHUNK),
      { root: scrollRef.current, rootMargin: '600px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [remaining, rendered.length])

  // --- Kilitler ----------------------------------------------------------------------
  const writingRef = useRef(null) // yerinde düzenleyici (kilit kaybı, yeni eklenen blok)
  const lockApi = useEditLock({
    projectId,
    docId,
    onLost: ({ holder }) => {
      // Düzenleyici açık kalır, yazılan korunur; neden blokta da yazılır.
      writingRef.current?.lockLost(holder)
      emitNotice('toast.raw', 'error', { text: t('spec.lock.lost', { name: holder?.name || '' }) })
    },
  })
  const {
    locks,
    loaded: locksLoaded,
    refresh: refreshLocks,
  } = useDocumentLocks(projectId, {
    enabled: !paused && Boolean(docId),
  })
  const lockOf = useCallback(
    (node) => {
      if (!node) return null
      const key = rowKeyOf(node)
      const a = lockApi.active
      if (a && lockKey(a.kind, a.id) === key && a.editLock) return { lock: a.editLock, mine: true }
      const l = locksLoaded ? locks.get(key) : locks.get(key) || node.editLock
      if (!l) return null
      return {
        lock: l,
        mine: l.userId === currentUser?.id,
        owned: !doc?.ownerId || doc.ownerId === l.userId,
      }
    },
    [lockApi.active, locks, locksLoaded, currentUser?.id, doc?.ownerId],
  )

  // --- Düzenleme --------------------------------------------------------------------
  const [lockNotice, setLockNotice] = useState(null) // { holder, code }
  const [fullEdit, setFullEdit] = useState(null)
  const fullPending = useRef(false) // kilit beklenirken yerinde düzenleyici açılmaz
  const canEditNode = useCallback(
    (node) => {
      if (!node || wfLocksDoc || node.requirement?.locked || node.testCase?.locked) return false
      if (node.kind === 'requirement')
        return docCan('write', componentKeyOf('requirement', node.requirement?.type))
      // 2b-2: test maddesi de yerinde düzenlenir (başlık, açıklama, yöntem, adımlar); izin = test yazma.
      if (node.kind === 'testItem')
        return docCan('write', componentKeyOf('test', node.testCase?.type))
      return canManage && !(narrativeLocked && NARRATIVE_KINDS.includes(node.kind))
    },
    [docCan, canManage, narrativeLocked, wfLocksDoc],
  )
  const focusBlock = useCallback((id) => {
    setTimeout(
      () => document.getElementById(`spec-node-${id}`)?.focus?.({ preventScroll: true }),
      0,
    )
  }, [])
  const lockTarget = (node) =>
    node.kind === 'requirement'
      ? { kind: 'requirement', id: node.requirementId }
      : node.kind === 'testItem'
        ? { kind: 'testcase', id: node.testCaseId }
        : { kind: 'documentNode', id: node.id }

  // Tam alan formu (gereksinim öznitelikleri) kapanınca kilit bırakılır, odak bloğa döner.
  const finishEdit = useCallback(
    (nodeId) => {
      setFullEdit(null)
      refreshLocks()
      focusBlock(nodeId)
    },
    [refreshLocks, focusBlock],
  )

  // Başka belgeye geçilince açık düzenleme/kilit bırakılır (eski belgenin kilidi sızmasın).
  const releaseLockRef = useRef(lockApi.release)
  releaseLockRef.current = lockApi.release
  useEffect(
    () => () => {
      releaseLockRef.current()
      setFullEdit(null)
      setLockNotice(null)
    },
    [docId],
  )

  // --- Yapı işlemleri (manage_documents) --------------------------------------------
  const [insertDlg, setInsertDlg] = useState(null) // { mode, placement }
  const [transferNodeId, setTransferNodeId] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [convertTarget, setConvertTarget] = useState(null) // { n, to }
  const trashNode = convertTarget?.to === 'purge' ? convertTarget.n : null
  const trashBlocked = trashBlocker(trashNode, nodes, requirements)
  const [breakTarget, setBreakTarget] = useState(null)
  const [propsOpen, setPropsOpen] = useState(false)

  // B2-3: onaylı belgede anlatı düğümü değişmez — genel hata yerine açıklama ve (yetkiliye)
  // "Belgeyi yeniden aç…" bağlantısı.
  // K2-F3: 409 başka bir belgeyi (ör. aktarım hedefini) gösteriyorsa ileti o belgeyi adlandırır;
  // açık belge için yeniden açma bağlantısı verilmez.
  const approvedNotice = useCallback(
    (err) => {
      const other = err?.data?.documentId
      if (other && other !== docId) {
        const d = documents.find((x) => x.id === other)
        return setActionToast({
          id: Date.now(),
          text: t('k2f.approved.other', {
            name: d
              ? [d.code, d.title].filter(Boolean).join(' — ')
              : t('k2f.approved.otherUnknown'),
          }),
          link: null,
        })
      }
      return setActionToast({
        id: Date.now(),
        text: t('ekf.approved.locked'),
        // 07-belge-onayi: yeniden açma yalnız belge yöneticisinindir (rights), rol izni yetmez.
        link:
          classic && canReopenDocument(doc)
            ? { label: t('ekf.reopen.action'), onClick: () => setReopenOpen(true) }
            : null,
      })
    },
    [t, doc, docId, documents, classic],
  )
  // K2-F4: 409 DOCUMENT_APPROVED, sunucudan okunan kilidin bayatladığını gösterir: belge sessizce
  // yeniden okunur.
  const fail = useCallback(
    (err) => {
      // Belge onayı kodları (yönetici işi, yalnız içerik hakkı, belgeden silme) bd.err.* metniyle.
      if (BD_ONLY_CODES.includes(err?.code))
        return emitNotice('toast.raw', 'error', { text: changeErrorText(err, t), code: err.code })
      if (err?.code !== 'DOCUMENT_APPROVED')
        return emitNotice('toast.raw', 'error', { text: specErrorText(err, t), code: err?.code })
      void load({ silent: true })
      return approvedNotice(err)
    },
    [t, approvedNotice, load],
  )

  /** İyimser yerel taşıma + sunucu çağrısı; hata olursa eski liste geri gelir. Başarıda true döner. */
  const optimistic = useCallback(
    async (local, call) => {
      const prev = nodes
      if (local) setNodes(local)
      try {
        await call()
        await load({ silent: true })
        return true
      } catch (err) {
        setNodes(prev)
        // Bu arada uzaktan gelen değişiklikler eski listeyle ezilmiş olabilir: yeniden okunur.
        void load({ silent: true })
        fail(err)
        return false
      }
    },
    [nodes, setNodes, load, fail],
  )

  // K1-F3: onaylı belgede (sunucu 409 DOCUMENT_APPROVED) başlık / metin / madde metni taşınamaz,
  // girintilenemez, aktarılamaz; maddeler metne / başlığa çevrilemez; alt ağacında anlatı düğümü
  // olan blok kaldırılamaz. Gereksinim / test bloklarının taşınması serbesttir.
  const narrativeBlocked = useCallback(
    (n, action) => {
      if (!narrativeLocked || !n) return false
      if (action === 'toText' || action === 'toHeading' || action.startsWith('kind:')) return true
      const narrative = NARRATIVE_KINDS.includes(n.kind)
      if (action === 'delete' || action === 'purge') {
        if (narrative) return true
        const stack = [n.id]
        while (stack.length) {
          const id = stack.pop()
          for (const c of nodes) {
            if (c.parentNodeId !== id) continue
            if (NARRATIVE_KINDS.includes(c.kind)) return true
            stack.push(c.id)
          }
        }
        return false
      }
      return narrative
    },
    [narrativeLocked, nodes],
  )

  const runMove = useCallback(
    (nodeId, target) => {
      if (!target) return
      markMoved(nodeId)
      return optimistic(moveLocal(nodes, nodeId, target), () =>
        moveNode(projectId, docId, nodeId, target),
      )
    },
    [nodes, optimistic, projectId, docId, markMoved],
  )
  // Geri al sonradan çalışır: o anki (güncel) listeyle taşınsın.
  const runMoveRef = useRef(runMove)
  runMoveRef.current = runMove
  // Tür değişimi (metin -> gereksinim) aşağıdaki onPromote'u çağırır.
  const promoteRef = useRef(null)

  const patchNarrativeKind = useCallback(
    async (n, to, changeNote) => {
      try {
        await patchNode(projectId, docId, n.id, {
          kind: to,
          expectedVersion: n.version,
          ...(changeNote ? { changeNote } : {}),
        })
      } catch (err) {
        if (!changeNote && err?.code === 'CHANGE_NOTE_REQUIRED') return setConvertTarget({ n, to })
        if (changeNote && !['VERSION_CONFLICT', 'DOCUMENT_APPROVED'].includes(err?.code)) throw err
        setConvertTarget(null)
        fail(err)
        if (err?.code === 'VERSION_CONFLICT') await load({ silent: true })
        return
      }
      setConvertTarget(null)
      invalidateSpecDocuments(projectId)
      await load({ silent: true })
    },
    [projectId, docId, fail, load],
  )

  const onStructure = useCallback(
    (action, nodeId) => {
      if (!canManage) return
      const n = byId.get(nodeId)
      if (!n) return
      if (narrativeBlocked(n, action)) return approvedNotice()
      if (action === 'indent') {
        const tgt = indentTarget(nodes, nodeId)
        if (!tgt) return emitNotice('toast.raw', 'error', { text: t('spec.err.CANNOT_INDENT') })
        markMoved(nodeId)
        return optimistic(moveLocal(nodes, nodeId, tgt), () => indentNode(projectId, docId, nodeId))
      }
      if (action === 'outdent') {
        const tgt = outdentTarget(nodes, nodeId)
        if (!tgt) return emitNotice('toast.raw', 'error', { text: t('spec.err.CANNOT_OUTDENT') })
        markMoved(nodeId)
        return optimistic(moveLocal(nodes, nodeId, tgt), () =>
          outdentNode(projectId, docId, nodeId),
        )
      }
      if (action === 'up' || action === 'down') {
        const tgt = swapTarget(nodes, nodeId, action === 'up' ? -1 : 1)
        if (!tgt) return
        // U7: geri alma bloğu aynı komşunun öbür yanına koyar (yukarı: önüne -> ardına).
        const back = tgt.beforeNodeId
          ? { parentNodeId: tgt.parentNodeId, afterNodeId: tgt.beforeNodeId }
          : { parentNodeId: tgt.parentNodeId, beforeNodeId: tgt.afterNodeId }
        return Promise.resolve(runMove(nodeId, tgt)).then((ok) => {
          if (!ok) return
          setActionToast({
            id: Date.now(),
            text: t('spec.toast.moved'),
            undo: async () => {
              setActionToast(null)
              if (await runMoveRef.current(nodeId, back))
                setActionToast({ id: Date.now(), text: t('spec.toast.undone') })
            },
          })
        })
      }
      // Başka belgeye taşıma ve kalıcı silme yalnız belge yöneticisinindir (menüde de yoktur).
      if ((action === 'transfer' || action === 'purge') && !docManager)
        return emitNotice('toast.raw', 'error', {
          text: changeErrorText({ code: 'DOCUMENT_MANAGER_REQUIRED' }, t),
        })
      if (action === 'transfer') return setTransferNodeId(nodeId)
      if (action === 'delete') return setDeleteTarget(n)
      // Tür değişimi ("Türünü değiştir › …"): gereksinim -> metin / başlık gerekçeyle dönüştürülür,
      // metin -> gereksinim yükseltilir.
      const kindTo = action.startsWith('kind:') ? action.slice(5) : null
      if (
        (n.kind === 'heading' && kindTo === 'text') ||
        (n.kind === 'text' && kindTo === 'heading')
      )
        return patchNarrativeKind(n, kindTo)
      if (kindTo === 'requirement') return promoteRef.current?.(nodeId)
      if (kindTo && n.kind === 'requirement' && (kindTo === 'text' || kindTo === 'heading'))
        return setConvertTarget({ n, to: kindTo })
      if (action === 'purge' || action === 'toText' || action === 'toHeading')
        return setConvertTarget({
          n,
          to: action === 'purge' ? 'purge' : action === 'toText' ? 'text' : 'heading',
        })
    },
    [
      canManage,
      byId,
      nodes,
      optimistic,
      runMove,
      patchNarrativeKind,
      markMoved,
      projectId,
      docId,
      t,
      narrativeBlocked,
      approvedNotice,
      docManager,
    ],
  )

  /** U8 + U7: kaldırılan madde Belgesiz maddeler'e gider; bildirim yeri söyler, bağlantı verir. */
  const removedNotice = (n) => {
    const itemId =
      n.kind === 'requirement' ? n.requirementId : n.kind === 'testItem' ? n.testCaseId : null
    if (!itemId) return null
    const name =
      n.requirement?.text_id || n.testCase?.text_id || n.number || t(`spec.kind.${n.kind}`)
    // Geri al: madde aynı yere yeniden yerleştirilir (mevcut "var olanı ekle" ucu). Alt blokları
    // olan blok onlarla birlikte kaldırıldığından (alt metinler geri gelmez) yalnız alt bloksuz
    // maddede sunulur.
    const parentNodeId = n.parentNodeId ?? null
    const sibs = nodes.filter((x) => (x.parentNodeId ?? null) === parentNodeId)
    const i = sibs.findIndex((x) => x.id === n.id)
    const hasChildren = nodes.some((x) => x.parentNodeId === n.id)
    const where = sibs[i - 1]
      ? { afterNodeId: sibs[i - 1].id }
      : sibs[i + 1]
        ? { beforeNodeId: sibs[i + 1].id }
        : { position: 'first' }
    const body = {
      kind: n.kind,
      ...(n.kind === 'requirement' ? { requirementId: itemId } : { testCaseId: itemId }),
      ...(parentNodeId ? { parentNodeId } : {}),
      ...where,
    }
    return {
      id: Date.now(),
      text: t('spec.toast.unfiled', { name }),
      link: onNavigate
        ? {
            label: t('spec.toast.unfiledLink'),
            onClick: () =>
              n.kind === 'requirement'
                ? onNavigate('spec-documents', `unfiled=${encodeURIComponent(itemId)}`)
                : onNavigate('spec-documents'),
          }
        : null,
      undo:
        canManage && !hasChildren
          ? async () => {
              setActionToast(null)
              try {
                const created = await createNode(projectId, docId, body)
                await app.refresh?.()
                await load({ silent: true })
                if (created?.id) select(created.id, { itemId })
                setActionToast({ id: Date.now(), text: t('spec.toast.undone') })
              } catch (err) {
                fail(err)
              }
            }
          : null,
    }
  }

  const confirmDelete = async (reason) => {
    const n = deleteTarget
    const notice = removedNotice(n)
    let res
    try {
      res = await deleteNode(projectId, docId, n.id, reason)
    } catch (err) {
      // Başkası düzenliyorsa iletişim kutusu kim olduğunu arayüz dilinde söyler.
      if (err?.code === 'ITEM_LOCKED') throw new Error(specErrorText(err, t), { cause: err })
      // K1-F3: onaylı belge: ham hata yerine yeniden açma yolunu gösteren açıklama.
      if (err?.code === 'DOCUMENT_APPROVED') {
        setDeleteTarget(null)
        approvedNotice(err)
        void load({ silent: true })
        return
      }
      if (removalHandled(err, () => setDeleteTarget(null))) return
      throw err
    }
    setDeleteTarget(null)
    // 07-belge-onayi §5.1: yönetici olmayanın silmesi öneridir; blok "Silinmesi önerildi" kalır.
    if (res?.pending) return removalProposed()
    await animateOut(`spec-node-${n.id}`, 'gx-trash')
    select(null)
    if (notice) setActionToast(notice)
    else emitNotice('spec.node.deleted', 'success')
    await load({ silent: true })
    app.refresh?.()
  }
  const confirmConvert = async (reason) => {
    const { n, to } = convertTarget
    if (n.kind !== 'requirement') return patchNarrativeKind(n, to, reason)
    let res
    try {
      res = await convertNode(projectId, docId, n.id, to, reason)
    } catch (err) {
      if (removalHandled(err, () => setConvertTarget(null))) return
      if (err?.code !== 'DOCUMENT_APPROVED') throw err
      setConvertTarget(null)
      approvedNotice(err)
      void load({ silent: true })
      return
    }
    setConvertTarget(null)
    // Yönetici olmayanın yerleşik maddeyi silmesi belge sahibinin kararına gider.
    if (res?.pending) return removalProposed()
    select(null)
    invalidateSpecDocuments(projectId)
    emitNotice(`spec.node.converted.${to}`, 'success')
    await load({ silent: true })
    app.refresh?.()
  }
  const removalProposed = async () => {
    emitNotice('toast.raw', 'info', { text: t('bd.removal.pending') })
    await load({ silent: true })
  }
  const removalHandled = (err, close) => {
    if (BD_ONLY_CODES.includes(err?.code)) {
      close?.()
      emitNotice('toast.raw', 'error', { text: changeErrorText(err, t), code: err.code })
      void load({ silent: true })
      return true
    }
    return false
  }
  const deleteDirect = async (n) => {
    try {
      const res = await deleteNode(projectId, docId, n.id)
      if (res?.pending) return removalProposed()
      await animateOut(`spec-node-${n.id}`, 'gx-trash')
      select(null)
      await load({ silent: true })
    } catch (err) {
      if (!removalHandled(err)) fail(err)
    }
  }
  const isEmptyText = (n) =>
    n.kind === 'text' && !(n.body || '').replace(/<[^>]*>/g, '').trim() && !n.childCount

  const onInsert = useCallback(
    async (nodeId, where, kind, guideInsert = null) => {
      if (!canManage) return
      const anchor = nodeId ? byId.get(nodeId) : null
      if (nodeId && !anchor) return
      if (!placementAllowsKind(byId, anchor, where, baseKindOf(kind))) return
      const placement = insertPlacement(anchor, where, byId, baseKindOf(kind))
      const intent = ++selectionIntent.current
      // Daraltılmış bölüme eklenen blok görünsün.
      if (anchor && where === 'lastChild')
        setCollapsed((s) => {
          if (!s.has(anchor.id)) return s
          const next = new Set(s)
          next.delete(anchor.id)
          return next
        })
      if (kind === 'heading' || kind === 'text' || kind === 'clause') {
        if (narrativeLocked) return approvedNotice()
        try {
          const scope = documentScopeRef.current
          const created = await createNode(projectId, docId, {
            kind,
            ...placement,
            ...(kind === 'heading'
              ? { heading: t('spec.heading.new') }
              : { body: guideInsert?.body || '' }),
          })
          if (documentScopeRef.current !== scope) return
          const cancelMotion = markInsertion(created.id)
          if (guideInsert) invalidateSpecDocuments(projectId)
          const fresh = await load({ silent: true })
          // Bu arada başka belgeye geçildiyse orada seçim ve düzenleme başlatılmaz.
          if (documentScopeRef.current !== scope) return
          const n = fresh?.nodes.find((x) => x.id === created.id)
          if (!n) return cancelMotion?.()
          if (intent !== selectionIntent.current || !routeWriter.current) return
          if (guideInsert) {
            if (writingRef.current?.session) return
            select(n.id, { keepPanel: true })
            if (!guideInsert.body)
              await writingRef.current?.open(n, {
                startDiagram: guideInsert.diagram,
                stationary: true,
              })
            return
          }
          select(n.id, { inserted: true })
          writingRef.current?.open(n, { stationary: true })
        } catch (err) {
          fail(err)
        }
        return
      }
      setInsertDlg({ mode: kind, placement })
    },
    [
      canManage,
      byId,
      projectId,
      docId,
      t,
      load,
      select,
      fail,
      markInsertion,
      narrativeLocked,
      approvedNotice,
    ],
  )

  // Geçmiş onay verisi yalnız kayıt ve toplu değiştirme korumasında kullanılır.
  const decisions = useMemo(() => decisionIndex(app.approvals), [app.approvals])
  // V6: belge tipinin izin verdiği ekleme türleri ("Ekle" menüsü).
  const dataModel = getModel()
  const docType = doc?.type
  const insertKinds = useMemo(
    () => insertKindsFor(docType, docCan, undefined, { model: dataModel }),
    [docType, docCan, dataModel],
  )

  const submitInsert = async (body, opts) => {
    const intent = ++selectionIntent.current
    const created = await createNode(projectId, docId, { ...insertDlg.placement, ...body })
    if (documentScopeRef.current !== documentScope) return
    const cancelMotion = markInsertion(created.id)
    // "Ekle ve yenisini ekle": pencere açık kalır, sıradaki madde bir öncekinin SONRASINA gelir.
    if (opts?.keepOpen) {
      setInsertDlg((d) =>
        d
          ? {
              ...d,
              placement: { afterNodeId: created.id, parentNodeId: created.parentNodeId ?? null },
            }
          : d,
      )
    } else setInsertDlg(null)
    try {
      await app.refresh?.()
    } catch (error) {
      cancelMotion?.()
      throw error
    }
    const fresh = await load({ silent: true })
    const n = fresh?.nodes.find((x) => x.id === created.id)
    if (!n || documentScopeRef.current !== documentScope) return cancelMotion?.()
    // Pencere kapandıktan sonra yenileme sürerken yapılan seçimi geri alma.
    if (!opts?.keepOpen && intent === selectionIntent.current && routeWriter.current) {
      select(n.id, { itemId: n.requirementId || n.testCaseId, inserted: true })
    }
  }

  const onPromote = useCallback(
    async (nodeId) => {
      if (narrativeBlocked(byId.get(nodeId), 'promote')) return approvedNotice()
      try {
        const n = await promoteNode(projectId, docId, nodeId, {})
        await app.refresh?.()
        await load({ silent: true })
        select(n.id, { itemId: n.requirementId || n.testCaseId })
        emitNotice('spec.promote.done', 'success')
      } catch (err) {
        fail(err)
      }
    },
    [projectId, docId, app, load, select, fail, byId, narrativeBlocked, approvedNotice],
  )
  promoteRef.current = onPromote

  // --- Seçim kutuları + türetme ------------------------------------------------------
  const [checked, setChecked] = useState(() => new Set())
  useEffect(() => setChecked(new Set()), [docId])
  const [deriveIds, setDeriveIds] = useState(null)
  // 2b-2: "Test yaz" (çip ya da panelin "Testler" bölümü; gereksinim kimliğiyle) ve "Çoğalt".
  const [verifyReqId, setVerifyReqId] = useState(null)
  const [dupNodeId, setDupNodeId] = useState(null)
  useEffect(() => {
    if (!classic) setReopenOpen(false)
    if (!qdmsLocked) return
    if (fullEdit) {
      void releaseLockRef.current()
      setFullEdit(null)
    }
    setPropsOpen(false)
    setInsertDlg(null)
    setTransferNodeId(null)
    setDeleteTarget(null)
    setConvertTarget(null)
    setBreakTarget(null)
    setDeriveIds(null)
    setVerifyReqId(null)
    setDupNodeId(null)
    setActionToast(null)
  }, [classic, qdmsLocked, fullEdit])
  const toggleCheck = useCallback(
    (id) =>
      setChecked((s) => {
        const n = new Set(s)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      }),
    [],
  )
  const deriveSources = useMemo(() => {
    const ids = deriveIds || []
    return ids
      .map((id) => byId.get(id))
      .filter((n) => n?.kind === 'requirement')
      .map((n) => ({
        requirementId: n.requirementId,
        text_id: n.requirement?.text_id,
        type: n.requirement?.type,
        locked: n.requirement?.locked,
      }))
  }, [deriveIds, byId])

  // --- Kapsama ----------------------------------------------------------------------
  const [coverageOn, setCoverageOn] = useState(false)
  const [coverage, setCoverage] = useState(null)
  // Kapsama şeridi tam cümle (O-2): toplam, karşılanan ve karşılanmayan açıkça ayrı sayılır.
  const uncoveredN = coverage
    ? (coverage.counts?.uncoveredSourceItems ?? coverage.uncovered.size)
    : 0
  const totalN = coverage?.counts?.sourceItems ?? 0
  useEffect(() => {
    if (!coverageOn || !docId || !projectId) {
      setCoverage(null)
      return undefined
    }
    let alive = true
    ;(async () => {
      try {
        const asSource = await getDocumentCoverage(projectId, { sourceDocumentId: docId })
        const asTarget = doc?.parentDocumentId
          ? await getDocumentCoverage(projectId, {
              sourceDocumentId: doc.parentDocumentId,
              targetDocumentId: docId,
            })
          : null
        if (!alive) return
        setCoverage({
          uncovered: new Set((asSource.uncovered || []).map((x) => x.nodeId)),
          orphans: new Set((asTarget?.orphans || []).map((x) => x.nodeId)),
          counts: asSource.counts,
          orphanCount: asTarget?.counts?.orphanTargetItems ?? 0,
        })
      } catch (err) {
        if (alive) {
          setCoverageOn(false)
          fail(err)
        }
      }
    })()
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverageOn, docId, projectId, version, doc?.parentDocumentId])

  // --- Sürükle-bırak -----------------------------------------------------------------
  const dragRef = useRef(null)
  const [dropHint, setDropHint] = useState(null)
  const dropTargetOf = useCallback(
    (e, targetId) => {
      const drag = dragRef.current
      if (!drag) return null
      const target = byId.get(targetId)
      if (!target || target.id === drag) return { valid: false, pos: 'after', nodeId: targetId }
      const r = e.currentTarget.getBoundingClientRect()
      const y = (e.clientY - r.top) / Math.max(1, r.height)
      let pos =
        y < 0.3 ? 'before' : y > 0.7 ? 'after' : target.kind === 'heading' ? 'into' : 'after'
      const parentId = pos === 'into' ? target.id : (target.parentNodeId ?? null)
      const check = canMoveUnder(nodes, drag, parentId)
      let placement
      if (pos === 'before') placement = { parentNodeId: parentId, beforeNodeId: target.id }
      else if (pos === 'after') placement = { parentNodeId: parentId, afterNodeId: target.id }
      else placement = { parentNodeId: target.id, position: 'last' }
      return { valid: check.ok, reason: check.reason, pos, nodeId: targetId, placement }
    },
    [byId, nodes],
  )
  const dnd = useMemo(
    () => ({
      onDragStart: (e, id) => {
        // K1-F3: onaylı belgede anlatı blokları sürüklenmez (gereksinim / test blokları serbest).
        if (narrativeBlocked(byId.get(id), 'move')) {
          e.preventDefault()
          approvedNotice()
          return
        }
        dragRef.current = id
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', id)
        const el = document.getElementById(`spec-node-${id}`)
        if (el && e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(el, 12, 12)
        // Sürükleme görüntüsü alındıktan sonra kaynak blok soluklaşıp gölge alır.
        if (el) setTimeout(() => el.classList.add('gx-dragging'), 0)
      },
      onDragEnd: () => {
        document.querySelectorAll('.gx-dragging').forEach((n) => n.classList.remove('gx-dragging'))
        dragRef.current = null
        setDropHint(null)
      },
      onDragOver: (e, id) => {
        if (!dragRef.current) return
        const h = dropTargetOf(e, id)
        if (h?.valid) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }
        setDropHint((prev) =>
          prev && h && prev.nodeId === h.nodeId && prev.pos === h.pos && prev.valid === h.valid
            ? prev
            : h
              ? { nodeId: h.nodeId, pos: h.pos, valid: h.valid }
              : null,
        )
      },
      onDrop: (e, id) => {
        const drag = dragRef.current
        if (!drag) return
        e.preventDefault()
        const h = dropTargetOf(e, id)
        dragRef.current = null
        setDropHint(null)
        if (h?.valid) runMove(drag, h.placement)
        else if (h)
          emitNotice('toast.raw', 'error', { text: t(`spec.drop.invalid.${h.reason || 'kind'}`) })
      },
    }),
    [dropTargetOf, runMove, t, narrativeBlocked, byId, approvedNotice],
  )

  // --- Tartışma + gözden geçirme katmanı (Aşama 2) ----------------------------------------
  const sr = useSpecReview({
    projectId,
    docId,
    doc,
    nodes,
    byId,
    params,
    setParams,
    select,
    jumpTo,
    docVersion: version,
    onNavigate,
  })

  // Maddenin onay satırı (oy / davet): otomatik kayıt ve toplu değiştirme aynı kuralı kullanır.
  const votesOf = (n) =>
    decisions.get(n.testCaseId ? `testcase:${n.testCaseId}` : `requirement:${n.requirementId}`) ||
    null

  // --- Yerinde düzenleyici: bloktan bloğa kesintisiz yazım; her öğe ayrı kilitlenir ve kaydedilir ----
  const presentation = useWritingPresentation(currentUser?.id, docId, lang)
  // Blok ve açık Geçmiş paneli aynı kayıt yanıtını kullansın. İki kopyayı
  // birlikte güncellemek, eski kopya denetiminin dokümanı yeniden okumasını önler.
  const onItemSaved = (kind, saved) => {
    const requirement = kind === 'requirement'
    const field = requirement ? 'requirement' : 'testCase'
    const idField = requirement ? 'requirementId' : 'testCaseId'
    const live = (requirement ? reqById : testById).get(saved.id)
    if (live?.version > saved.version) return
    setState((s) => {
      if (s.scope !== documentScope || !s.data?.nodes) return s
      const next = s.data.nodes.map((n) => {
        if (n[idField] !== saved.id || !n[field] || n[field].version > saved.version) return n
        return { ...n, [field]: { ...n[field], ...saved } }
      })
      return { ...s, data: { ...s.data, nodes: next } }
    })
    if (live) app.applyRow?.(kind, { ...live, ...saved })
  }
  const writing = useWritingMode({
    onItemSaved,
    onInsert,
    markInsertion,
    ready:
      !officeLayout &&
      !qdmsLocked &&
      state.status === 'ready' &&
      inspectionMode === 'live' &&
      !tableMode,
    reviewActive: sr.active,
    projectId,
    docId,
    doc,
    nodes,
    visible,
    byId,
    load,
    refreshApp: app.refresh,
    select: (id, opts) => {
      select(id, { keepPanel: true, stationary: opts?.stationary })
      // Telefonda panel tam ekrandır: düzenleyicinin üstünde kalmaz.
      if (phone) setPanelDismissed(true)
    },
    jumpTo,
    lockApi,
    refreshLocks,
    lockOf,
    canEditNode,
    canManage,
    docLocked: wfLocksDoc || qdmsLocked,
    reqOf,
    can: docCan,
    componentKeyOf,
    methods,
    t,
    get busy() {
      return Boolean(fullEdit) || fullPending.current
    },
    allows: (node) => !sr.active || sr.ownsItem(node),
    autosaveEnabled: !qdmsLocked && autosavePref !== false,
    autosaveCtx: {
      doc,
      policy: notePolicy,
      reqOf,
      votesOf,
      workflowOf: (row, n) => (n.kind === 'testItem' ? wfTest.stateOf(row) : wfReq.stateOf(row)),
    },
    onEditingChange: setPinned,
    onLockNotice: (notice) => {
      setLockNotice(notice)
      // Telefonda panel tam ekrandır: kilit şeridi görünsün diye kapanır.
      if (notice && phone) setPanelDismissed(true)
    },
  })
  writingRef.current = writing

  // --- Bul ve değiştir (arama kutusunun altında) ------------------------------------------
  const stepHitRef = useRef(stepHit)
  stepHitRef.current = stepHit
  const replaceApi = useDocReplace({
    projectId,
    docId,
    doc,
    nodes,
    byId,
    query,
    hitList,
    hitIndex,
    canEditNode,
    lockOf,
    docLocked: wfLocksDoc || qdmsLocked,
    reqOf,
    votesOf,
    writing,
    load,
    refreshApp: app.refresh,
    notePolicy,
    t,
    // Yeniden okuma çizildikten sonra (isabet listesi tazelenmiş) sıradaki isabete gidilir.
    onAfterOne: () => setTimeout(() => stepHitRef.current(0), 0),
    // K1-F1: çekmece (z-80) açıkken onay penceresi (z-50) arkasında kalırdı; önce çekmece kapanır,
    // odak çekmeceyi açan düğmeye döner ve pencere kapanınca oraya iade edilir.
    onBeforeDialog: () => setOutlineDrawerOpen(false),
  })
  const canReplace = useMemo(
    () => !sr.active && nodes.some((n) => canEditNode(n)),
    [sr.active, nodes, canEditNode],
  )

  // --- Odak kipi: ray, alt gezinme ve yan bölmeler gizlenir; Ctrl+Shift+F aç/kapat, Esc çıkar ---
  const focusMode = Boolean(focusPref) && inspectionMode === 'live' && !tableMode && !officeLayout
  useEffect(() => {
    if (paused || !focusMode) return undefined
    const root = document.documentElement
    root.classList.add('ep-focus')
    return () => root.classList.remove('ep-focus')
  }, [focusMode, paused])
  const focusKeyRef = useRef(null)
  focusKeyRef.current = (e) => {
    if (officeLayout) return
    if (e.defaultPrevented || e.isComposing) return
    const mod = e.ctrlKey || e.metaKey
    // U24: Ctrl+F "Belgede ara…"ya odaklanır, Ctrl+H Değiştir'i açar (Yaz görünümünde; odak
    // modunda ve başka bir pencere açıkken tarayıcınınki kalır). Dar ekranda çekmece açılır.
    const key = e.key?.toLowerCase?.()
    if (mod && !e.shiftKey && !e.altKey && (key === 'f' || key === 'h')) {
      if (inspectionMode !== 'live' || tableMode || focusMode) return
      if (dialogIsOpen() && !outlineDrawerOpen) return
      e.preventDefault()
      const cmd = key === 'f' ? 'search' : 'replace'
      if (showOutlinePane || outlineDrawerOpen) runOutlineCmd(cmd)
      else {
        outlineCmdRef.current = cmd
        setOutlineDrawerOpen(true)
      }
      return
    }
    if (mod && e.shiftKey && !e.altKey && (e.key === 'f' || e.key === 'F')) {
      if (inspectionMode !== 'live' || tableMode) return
      e.preventDefault()
      setFocusPref(!focusPref)
    } else if (
      e.key === 'Escape' &&
      focusMode &&
      !mod &&
      !isTypingTarget(e.target) &&
      !dialogIsOpen()
    ) {
      e.preventDefault()
      setFocusPref(false)
    }
  }
  useEffect(() => {
    if (paused) return
    const on = (e) => focusKeyRef.current?.(e)
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [paused])

  // --- Boş belgede ilk adım: Alt+Enter ilk maddeyi belgenin sonuna ekler ve yerinde açar ---
  const addFirstItem = async () => {
    if (!canManage || nodes.length) return
    const body = firstItemBody({ doc, can, componentKeyOf })
    if (!body) {
      liveContentRef.current?.querySelector('[data-testid="doc-add"]')?.click()
      return
    }
    const intent = ++selectionIntent.current
    try {
      const scope = documentScopeRef.current
      const created = await createNode(projectId, docId, body)
      if (documentScopeRef.current !== scope) return
      const cancelMotion = markInsertion(created.id)
      const fresh = await load({ silent: true })
      if (documentScopeRef.current !== scope) return
      void Promise.resolve(app.refresh?.()).catch(() => {})
      const n = fresh?.nodes?.find((x) => x.id === created?.id)
      if (!n) return cancelMotion?.()
      if (intent !== selectionIntent.current || !routeWriter.current) return
      select(n.id, { inserted: true })
      writingRef.current?.open(n, { stationary: true })
    } catch (err) {
      fail(err)
    }
  }

  // Tam alan formu: aynı madde kilidi. Açık yerinde düzenleyici varsa önce o biter.
  const startFullEdit = async (node) => {
    if (!node || !canEditNode(node) || fullEdit || fullPending.current) return
    fullPending.current = true
    try {
      await openFullEdit(node)
    } finally {
      fullPending.current = false
    }
  }
  const openFullEdit = async (node) => {
    const released = writing.releaseForOther()
    if (!released) return
    await released
    const req = node.requirementId ? reqOf(node.requirementId) || node.requirement : null
    if (req?.locked) {
      emitNotice('toast.raw', 'error', { text: t('spec.err.approvedLocked') })
      return
    }
    setLockNotice(null)
    const res = await lockApi.acquire(lockTarget(node))
    refreshLocks()
    if (!res.ok) {
      if (res.locked) {
        setLockNotice({ holder: res.holder, nodeId: node.id })
        if (phone) setPanelDismissed(true)
      } else emitNotice('toast.raw', 'error', { text: specErrorText(res.error, t) })
      return
    }
    select(node.id)
    setTimeout(
      () => document.getElementById(`spec-node-${node.id}`)?.scrollIntoView?.({ block: 'nearest' }),
      60,
    )
    setFullEdit({ nodeId: node.id, row: reqOf(node.requirementId) })
  }

  // --- Canlı güncelleme: başkalarının kayıtları açık belgeye sayfa yenilenmeden gelir ----------
  const scene = useCoffeeScene({
    projectId,
    demoAccount: currentUser,
    managed,
    doc,
    nodes,
    selectedId: ownsDocument && !panelDismissed ? selectedId : null,
    enabled: !paused && doc?.id === docId && inspectionMode === 'live' && !tableMode,
  })
  const presence = useDocumentPresence({
    projectId,
    docId,
    userId: currentUser?.id,
    nodes,
    simulation: scene.people,
    selectedId,
    enabled: !paused && state.status === 'ready' && doc?.id === docId,
    editingId: fullEdit?.nodeId || writing.editingId,
    mode: inspectionMode !== 'live' ? 'history' : tableMode ? 'table' : 'read',
  })
  const liveCommentsEnabled =
    !paused &&
    state.status === 'ready' &&
    doc?.id === docId &&
    inspectionMode === 'live' &&
    !tableMode
  const preview = useLiveComments({
    projectId,
    docId,
    ownerId: doc?.ownerId,
    userId: currentUser?.id,
    people: presence.people,
    tab: presence.tab,
    nodes,
    enabled: liveCommentsEnabled,
  })
  const live = useLiveDocument({
    projectId,
    docId,
    revision: doc ? state.data?.revision : null,
    enabled: !paused && state.status === 'ready' && inspectionMode === 'live' && !tableMode,
    nodes,
    load,
    refreshApp: app.refresh,
  })

  // --- Değişiklik izleme (07-belge-onayi §3, §5.1) ----------------------------------------------
  // Değişiklik değerleri kimlik / anahtar yerine adlarıyla (ürün kalemi, belge kodu, yöntem, öznitelik).
  const attributeDefs = app.attributeDefs || EMPTY
  const changeFieldText = useMemo(
    () =>
      makeFieldText({
        components,
        documents,
        attributeDefs,
        methodLabel: (k) => labelOf(k) || k,
        verificationLabel: (k) => verificationMethodLabel(k, t) || k,
        dateText: (v) => formatDate(v) || v,
        t,
      }),
    [components, documents, attributeDefs, labelOf, t],
  )
  const changesAvailable =
    classic || Boolean(workflow.data?.local && workflow.data.blockers?.includes('PENDING_CHANGES'))
  const changes = useDocumentChanges({
    projectId,
    docId,
    doc,
    nodes,
    byId,
    version,
    // Tablo kipinde değişiklik arayüzü yoktur: istek de yapılmaz.
    ready:
      !spreadsheet &&
      changesAvailable &&
      state.status === 'ready' &&
      inspectionMode === 'live' &&
      !tableMode,
    me: currentUser?.id ?? null,
    onReload: async () => {
      await load({ silent: true })
      void Promise.resolve(app.refresh?.()).catch(() => {})
    },
    t,
    fieldText: changeFieldText,
  })
  closeChangesPanelRef.current = changes.panelOpen ? () => changes.setPanelOpen(false) : null
  // Kip açıkken (Tablo dışında) işaretler; düzenleme sırasında blok kendi işaretlerini gizler.
  const changesShown = classic && changes.modeOn && !tableMode
  const removedPlaces = useMemo(
    () => placeRemoved(visible, changesShown ? changes.removedBlocks : EMPTY, byId),
    [visible, changesShown, changes.removedBlocks, byId],
  )
  /** Silinmiş blok yer tutucusunun ağaç düzeyi (eski üstünden; üstü de silinmişse onun bir altı). */
  const removedLevel = (b) => {
    let level = 1
    let parentId = b.from?.parentNodeId ?? null
    for (let guard = 0; parentId && guard < 50; guard += 1) {
      const live = byId.get(parentId)
      if (live) return level + live.depth + 1
      level += 1
      parentId =
        changes.removedBlocks.find((x) => x.nodeId === parentId)?.from?.parentNodeId ?? null
    }
    return level
  }
  const changeIds = useMemo(
    () =>
      changesShown ? visible.filter((n) => changes.nodeChanges.has(n.id)).map((n) => n.id) : EMPTY,
    [changesShown, visible, changes.nodeChanges],
  )
  const [flashId, setFlashId] = useState(null)
  /** Değişikliğe git: daraltılmış üst bölümler açılır, blok seçilir, ortalanır ve kısaca parlar. */
  const jumpToChange = useCallback(
    (nodeId) => {
      if (!byId.has(nodeId)) return
      const parents = new Set()
      let up = byId.get(nodeId)
      while (up?.parentNodeId && !parents.has(up.parentNodeId)) {
        parents.add(up.parentNodeId)
        up = byId.get(up.parentNodeId)
      }
      setCollapsed((prev) =>
        [...prev].some((id) => parents.has(id))
          ? new Set([...prev].filter((id) => !parents.has(id)))
          : prev,
      )
      select(nodeId, { keepPanel: true })
      setInsightTarget({ scope: documentScope, nodeId })
      setFlashId(nodeId)
    },
    [byId, select, documentScope],
  )
  useEffect(() => {
    if (!flashId) return undefined
    const el = document.getElementById(`spec-node-${flashId}`)
    if (!el) return undefined
    el.classList.remove('tc-flash')
    // Yeniden başlatmak için bir kare sonra eklenir.
    const raf = requestAnimationFrame(() => el.classList.add('tc-flash'))
    const timer = setTimeout(() => {
      el.classList.remove('tc-flash')
      setFlashId(null)
    }, 700)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timer)
    }
  }, [flashId, rendered])
  /** Onay paneli (ve bildirimler) için: Değişiklikler panelini açar; opts { sinceMyDecision }. */
  const openChanges = useCallback(
    (opts) => {
      setBaselinesOpen(false)
      changes.openChanges(opts)
    },
    // changes.openChanges belge değişince yenilenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [changes.openChanges],
  )
  // Değişiklik varken yönetici olmayanın düzenlemesi bekleyen olur: başlıkta sakin gösterge.
  const editsPending = Boolean(doc?.rights?.editsPending)
  const editsPendingShown = useMemo(
    () => editsPending && (canManage || nodes.some((n) => canEditNode(n))),
    [editsPending, canManage, nodes, canEditNode],
  )

  // --- Bağlam (kararlı eylemler) --------------------------------------------------------
  const openRecord = useCallback(
    (kind, id, e) => {
      const n = nodes.find((x) => (kind === 'testcase' ? x.testCaseId : x.requirementId) === id)
      if (n && !(e && (e.ctrlKey || e.metaKey))) {
        select(n.id, { open: true })
        jumpTo(n.id, 'center')
        return
      }
      setPanelDismissed(false)
      closeChangesPanelRef.current?.()
      setParams(
        (p) => {
          const x = new URLSearchParams(p)
          x.set('item', id)
          x.delete('node')
          return x
        },
        { replace: true },
      )
    },
    [nodes, select, jumpTo, setParams],
  )
  const toggleCollapse = useCallback(
    (id) => {
      // Açık düzenleyiciyi içeren bölüm daraltılırken yazılan metin kaybolmaz.
      if (pinned && !collapsed.has(id)) {
        let up = byId.get(pinned.id)
        for (let i = 0; up?.parentNodeId && i < byId.size; i += 1) {
          if (up.parentNodeId === id) {
            if (!writingRef.current?.releaseForOther()) return
            break
          }
          up = byId.get(up.parentNodeId)
        }
      }
      setCollapsed((s) => {
        const n = new Set(s)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      })
    },
    [pinned, collapsed, byId],
  )
  // 2b-2: bloğun "İlgili madde oluştur / Çoğalt" izinleri (sunucu yine denetler) ve yöntem çipinden kayıt.
  const relatedOf = useCallback(
    (node) => {
      if (qdmsLocked) return null
      if (node?.kind === 'requirement') {
        const ty = node.requirement?.type
        const testType = verifyingTestTypeOf(ty)
        const canLink =
          can('manage_documents') &&
          can('read', 'req-system') &&
          (!node.requirement?.locked || isProjectLead)
        return {
          child:
            canLink &&
            can('link_satisfies', 'req-system') &&
            dataModel.primaryChildTypes(ty).includes(dataModel.authoringType('requirement', can)),
          test:
            canLink &&
            Boolean(testType) &&
            can('read', 'test-system') &&
            can('add_test', componentKeyOf('test', testType)) &&
            can('link_verifies', componentKeyOf('test', testType)),
          duplicate: can('add_requirement', componentKeyOf('requirement', ty)),
        }
      }
      if (node?.kind === 'testItem')
        return { duplicate: can('add_test', componentKeyOf('test', node.testCase?.type)) }
      return null
    },
    [can, qdmsLocked, isProjectLead, dataModel],
  )
  // Araç çubuğundaki seçim için izin ve tip kuralı.
  // Seçim yoksa önce alt karşılığı olmayan gereksinimler, hepsinin karşılığı varsa tümü kaynak olur.
  const derivable = useMemo(
    () => nodes.filter((n) => n.kind === 'requirement' && n.requirementId && relatedOf(n)?.child),
    [nodes, relatedOf],
  )
  const derivableUncovered = useMemo(
    () => derivable.filter((n) => !(linkIndex.get(n.requirementId)?.children || []).length),
    [derivable, linkIndex],
  )
  // Bloklar baglami KARARLI islevlerle alir: secim / isaretleme / daraltma gibi sik degisen
  // durumlar baglam kimligini degistirmez, boylece 2000 bloktan yalniz ilgili olan yeniden
  // cizilir (SpecBlock memo). Islevler cagri aninda en guncel kapanisi cagirir.
  const ctxLatest = useRef({})
  const canInsertPeer = (node) =>
    canManage &&
    !paused &&
    !sr.active &&
    !writing.session &&
    !fullEdit &&
    insertKinds.includes(peerKind(node)) &&
    !(narrativeLocked && NARRATIVE_KINDS.includes(node.kind)) &&
    placementAllowsKind(byId, node, 'after', node.kind)
  const canReadRuns = (row) =>
    Boolean(row?.type && !row.deletedAt && can('read', componentKeyOf('test', row.type)))
  ctxLatest.current = {
    onGuideAction: (id, action) => guideAction(id, action),
    canInsertPeer,
    onInsertPeer: (id) => {
      const node = byId.get(id)
      if (node && canInsertPeer(node)) onInsert(id, 'after', peerKind(node))
    },
    onPanel: (id, tab) => locateReviewNode(id, tab),
    panelTabs: (node) => ({
      item:
        (node.kind === 'requirement' && reqById.has(node.requirementId)) ||
        (node.kind === 'testItem' && testById.has(node.testCaseId)),
      runs: node.kind === 'testItem' && canReadRuns(testById.get(node.testCaseId)),
    }),
    lockOf,
    kindTargets: (n) => {
      if (n.pendingChange) return []
      if (n.kind === 'heading' && !n.childCount) return ['text']
      if (n.kind === 'text' && (!n.parentNodeId || byId.get(n.parentNodeId)?.kind === 'heading'))
        return ['heading']
      return []
    },
    // Tek tık yalnız seçer (okurken kilit alınmaz).
    onSelect: (id) => select(id, { open: true, stationary: true }),
    onToggleCheck: toggleCheck,
    onToggleCollapse: toggleCollapse,
    onStartEdit: (id) => writing.open(id, { stationary: true }),
    onFields: startFullEdit,
    onStructure,
    onPromote,
    onDerive: (id) => {
      const node = byId.get(id)
      if (
        !node ||
        !canManage ||
        sr.active ||
        paused ||
        !canEditNode(node) ||
        !relatedOf(node)?.child
      )
        return
      const lock = lockOf(node)
      if (!lock || lock.mine) setDeriveIds([id])
    },
    onVerifyingTest: (id) => setVerifyReqId(byId.get(id)?.requirementId || null),
    onDuplicate: (id) => setDupNodeId(id),
    related: relatedOf,

    onBreakLock: (id) => setBreakTarget(byId.get(id)),
    onOpenRecord: openRecord,
    onOpenThreads: sr.openThreads,
    ...dnd,
    // Bloktaki bekleyen değişiklik kararı (kabul / ret / geri çek) ve kenar çizgisi (paneli açar).
    onChangeAction: changes.act,
    // Kenar çizgisi paneli açar ve o bloğun girdisine odaklanır.
    onChangeBar: (nodeId) => openChanges({ focus: nodeId }),
  }
  const stableFns = useMemo(() => {
    const o = {}
    for (const k of CTX_FN_KEYS) o[k] = (...a) => ctxLatest.current[k]?.(...a)
    return o
  }, [])
  const ctx = useMemo(
    () => ({
      ...stableFns,
      presentation: presentation.value,
      isLead: !qdmsLocked && isProjectLead,
      qdmsLocked,
      methods,
      insertKinds,
      review: sr.ctxReview,
      // Kilitli belgede anlatı bloklarının yapı eylemleri görünür ama devre dışı çizilir.
      narrativeLocked,
      // Başka belgeye taşıma / kalıcı silme yalnız belge yöneticisinin menüsündedir.
      docManager,
    }),
    [
      stableFns,
      presentation.value,
      isProjectLead,
      qdmsLocked,
      methods,
      insertKinds,
      sr.ctxReview,
      narrativeLocked,
      docManager,
    ],
  )
  // Menu icerigi (iliskili eylemler, kilit) canli veriden uretilir: veri degisince TUM bloklar
  // bir kez yeniden cizilir; secim gibi durumlarda degil.
  const epoch = useMemo(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, requirements, testCases, links, locks, locksLoaded, lockApi.active, methods, relatedOf],
  )

  // Sözlük vurgusu (14 §8): belge başına tek çağrı; içerik sürümleri değişince yeniden çekilir.
  const glossaryVersion = useMemo(() => {
    let h = 0
    for (const n of nodes || []) {
      const key = `${n.id}:${n.version || 0}:${n.requirement?.version || 0}:${n.testCase?.version || 0}`
      for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) | 0
    }
    return h
  }, [nodes])

  // --- Klavye -------------------------------------------------------------------------
  const step = useCallback(
    (delta) => {
      if (!visible.length) return
      const i = selectedId ? visible.findIndex((n) => n.id === selectedId) : -1
      const next =
        visible[
          Math.min(
            visible.length - 1,
            Math.max(0, (i < 0 ? (delta > 0 ? -1 : visible.length) : i) + delta),
          )
        ]
      if (!next) return
      select(next.id)
      jumpTo(next.id, 'nearest')
      focusBlock(next.id)
    },
    [visible, selectedId, select, jumpTo, focusBlock],
  )
  const keyRef = useRef(null)
  keyRef.current = (e) => {
    if (officeLayout) return
    // Yaz kipine özgü kısayollar: geçmişte ve Tabloda (matrisin kendi klavyesi var) çalışmaz.
    if (inspectionMode !== 'live' || tableMode) return
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return
    if (isTypingTarget(e.target) || dialogIsOpen()) return
    if (!e.altKey && sr.onKey(e, selectedNode)) return
    const onItem = e.target?.getAttribute?.('role') === 'treeitem' || e.target === document.body
    const n = selectedNode
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (n && canManage) {
        e.preventDefault()
        onStructure(e.key === 'ArrowUp' ? 'up' : 'down', n.id)
      }
      return
    }
    if (e.altKey) return
    if (e.key === 'j' || e.key === 'k') {
      e.preventDefault()
      step(e.key === 'j' ? 1 : -1)
    } else if (
      e.key === 'Tab' &&
      n &&
      canManage &&
      (e.shiftKey || (n.kind !== 'requirement' && n.kind !== 'testItem')) &&
      e.target?.getAttribute?.('role') === 'treeitem'
    ) {
      e.preventDefault()
      onStructure(e.shiftKey ? 'outdent' : 'indent', n.id)
    } else if (e.key === 'Delete' && n && canManage && onItem) {
      e.preventDefault()
      // Açık düzenleyicinin bloğu kısayolla silinmez (yazılan kaybolmasın).
      if (writing.editingId === n.id) return
      if (isEmptyText(n)) deleteDirect(n)
      else onStructure('delete', n.id)
    } else if (e.key === 'n' && canManage && onItem) {
      // Kısayol aynı tek "Ekle" menüsünü açar.
      e.preventDefault()
      liveContentRef.current?.querySelector('[data-testid="doc-add"]')?.click()
    } else if (e.key === ' ' && n && onItem && (n.kind === 'requirement' || n.kind === 'clause')) {
      e.preventDefault()
      toggleCheck(n.id)
    }
  }
  useEffect(() => {
    if (paused) return
    const on = (e) => keyRef.current?.(e)
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [paused])

  // --- Kabuk: konum izi, panel açık bildirimi ---------------------------------------------
  const section = useMemo(() => sectionLabelOf(nodes, selectedNode), [nodes, selectedNode])
  const liveItem = itemParam ? reqById.get(itemParam) || testById.get(itemParam) || null : null
  const itemKind =
    itemParam && reqById.has(itemParam)
      ? 'requirement'
      : itemParam && testById.has(itemParam)
        ? 'test'
        : null
  const blockItem = itemKind === 'requirement' ? selectedNode?.requirement : selectedNode?.testCase
  const itemRow =
    liveItem && blockItem?.id === liveItem.id && blockItem.version > (liveItem.version ?? 0)
      ? { ...liveItem, ...blockItem }
      : liveItem
  const inspectionBlocked = Boolean(
    guideSaving ||
    officeEditing ||
    fullEdit ||
    writing.session ||
    sr.active ||
    lockApi.active ||
    lockApi.status === 'acquiring' ||
    insertDlg ||
    transferNodeId ||
    deleteTarget ||
    breakTarget ||
    propsOpen ||
    deriveIds ||
    verifyReqId ||
    dupNodeId,
  )
  const openInspection = (kind) => {
    // An acquiring lock is already an edit in progress, even before its editor mounts.
    if (inspectionBlocked || dialogIsOpen()) return
    if (liveContentRef.current?.querySelector('[data-unsaved-draft="true"]')) {
      emitNotice(kind === 'history' ? 'docHistory.blocked' : 'sourceCompare.blocked', 'warning')
      return
    }
    if (tableMode) rememberTable()
    if (kind === 'history') {
      // Geçmiş bir kiptir: adreste `view=history` (Tablo anahtarları düşer).
      setParams(
        (p) => {
          const x = withoutTableParams(p)
          x.set('view', 'history')
          return x
        },
        { replace: true },
      )
    }
    // Kaynak karşılaştırma araç sütunundan açılır: dönüşte sütun açık kalsın.
    if (kind === 'source') {
      setMoreOpen(true)
      const group = sourceOpenerRef.current?.closest('details')
      if (group) group.open = true
    }
    setInspection({ scope: documentScope, kind })
  }
  // Tablodan çıkarken o anki Tablo durumu bu belge için saklanır (geri dönüş + "Excel (tablo)").
  const rememberTable = () => {
    lastTableRef.current = { scope: documentScope, search: tableSearchOf(tableState) }
  }
  /**
   * Kip değiştir (Yaz / Tablo / Geçmiş). Kaydedilmemiş taslak kapısı: düzenleme, kilit edinme,
   * gözden geçirme modu, açık pencere ya da `data-unsaved-draft` varken geçiş yapılmaz.
   * Geçmiş salt okunurdur; oradan çıkış serbesttir.
   */
  const setMode = (next) => {
    if (next === docMode) return
    if (
      docMode !== 'history' &&
      (inspectionBlocked ||
        dialogIsOpen() ||
        liveContentRef.current?.querySelector('[data-unsaved-draft="true"]'))
    ) {
      emitNotice('docPage.mode.blocked', 'warning')
      return
    }
    if (next === 'history') {
      openInspection('history')
      return
    }
    if (tableMode) rememberTable()
    if (docMode === 'history') setInspection(null)
    const uid = currentUser?.id ?? null
    if (next === 'table') {
      if (docId) writeDocView(uid, docId, 'table')
      const last = lastTableSearch()
      setParams((p) => withTableParams(p, last || ''), { replace: true })
    } else {
      if (docId) writeDocView(uid, docId, 'doc')
      setParams((p) => withoutTableParams(p), { replace: true })
    }
  }
  // Belge açılışında: `view=history` geçmişi açar; adres kip / düğüm / öğe vermiyorsa ve son kip
  // Tablo ise Tablo açılır (adres değişir, sayfa değişmez).
  const viewHandled = useRef(null)
  useEffect(() => {
    if (state.status !== 'ready' || !doc || viewHandled.current === documentScope) return
    viewHandled.current = documentScope
    if (viewParam === 'history') {
      setInspection({ scope: documentScope, kind: 'history' })
      return
    }
    if (officeLayout || viewParam || nodeParam || itemParam) return
    if (readDocView(currentUser?.id ?? null, docId) === 'table')
      setParams((p) => withTableParams(p, ''), { replace: true })
    // yalnız belge açılışında
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, doc, documentScope])
  /** Tablo satırı (ya da hücredeki bağ) tıklandı: kayıt sağ panelde açılır, adreste `?item=`. */
  const openTableItem = useCallback(
    (row) => {
      const itemId = row?.itemId
      if (!itemId) return
      const node = row.documentId === docId && row.nodeId ? byId.get(row.nodeId) : null
      setPanelDismissed(false)
      setBaselinesOpen(false)
      setParams(
        (p) => {
          const x = new URLSearchParams(p)
          if (node) x.set('node', node.id)
          else x.delete('node')
          x.set('item', itemId)
          return x
        },
        { replace: true },
      )
    },
    [docId, byId, setParams],
  )
  // Navigate within the active view. In table mode the document filters,
  // scroll position and column selection stay mounted while reading a thread.
  const locateReviewNode = (id, tab = 'comments') => {
    if (!byId.has(id) || inspectionMode !== 'live' || inspectionBlocked || officeLayout)
      return false
    if (liveContentRef.current?.querySelector('[data-unsaved-draft="true"]')) {
      emitNotice('di.navigation.blocked', 'warning')
      return false
    }
    if (focusMode) setFocusPref(false)
    setBaselinesOpen(false)
    if (changes.panelOpen) changes.setPanelOpen(false)
    select(id, { open: true })
    setCommentRequest({ nodeId: id, tab })
    if (!tableMode) {
      const ancestors = new Set()
      let node = byId.get(id)
      while (node?.parentNodeId && !ancestors.has(node.parentNodeId)) {
        ancestors.add(node.parentNodeId)
        node = byId.get(node.parentNodeId)
      }
      setCollapsed((previous) => new Set([...previous].filter((key) => !ancestors.has(key))))
      setInsightTarget({ scope: documentScope, nodeId: id, block: 'nearest' })
    }
    return true
  }
  const goToInsight = useCallback(
    (destination) => {
      if (
        inspectionMode !== 'live' ||
        inspectionBlocked ||
        dialogIsOpen() ||
        liveContentRef.current?.querySelector('[data-unsaved-draft="true"]')
      ) {
        emitNotice('di.navigation.blocked', 'warning')
        return false
      }
      // Tabloda bu belgenin bir maddesine gitmek Yaz kipine geçer (tek adres güncellemesi).
      if (
        tableMode &&
        destination.page === 'spec-document' &&
        destination.documentId === docId &&
        byId.has(destination.nodeId)
      ) {
        rememberTable()
        if (docId) writeDocView(currentUser?.id ?? null, docId, 'doc')
        const target = byId.get(destination.nodeId)
        setParams(
          (p) => {
            const x = withoutTableParams(p)
            x.set('node', target.id)
            const rid = target.requirementId || target.testCaseId
            if (rid) x.set('item', rid)
            else x.delete('item')
            return x
          },
          { replace: true },
        )
        setPanelDismissed(false)
        const parents = new Set()
        let up = target
        while (up?.parentNodeId && !parents.has(up.parentNodeId)) {
          parents.add(up.parentNodeId)
          up = byId.get(up.parentNodeId)
        }
        setCollapsed((previous) => new Set([...previous].filter((id) => !parents.has(id))))
        setInsightTarget({ scope: documentScope, nodeId: target.id })
        return true
      }
      if (
        destination.page !== 'spec-document' ||
        destination.documentId !== docId ||
        !byId.has(destination.nodeId)
      ) {
        onNavigate?.(destination.page, destination.search)
        return true
      }
      const nodeId = destination.nodeId
      const parents = new Set()
      let node = byId.get(nodeId)
      while (node?.parentNodeId && !parents.has(node.parentNodeId)) {
        parents.add(node.parentNodeId)
        node = byId.get(node.parentNodeId)
      }
      setCollapsed((previous) => new Set([...previous].filter((id) => !parents.has(id))))
      select(nodeId)
      setInsightTarget({ scope: documentScope, nodeId })
      return true
    },
    // rememberTable her çizimde yeniden kurulur; Tablo durumu tableState ile izlenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      inspectionMode,
      inspectionBlocked,
      tableMode,
      tableState,
      docId,
      byId,
      onNavigate,
      select,
      documentScope,
      currentUser?.id,
      setParams,
    ],
  )
  useEffect(() => {
    if (!insightTarget) return
    if (insightTarget.scope !== documentScope) {
      setInsightTarget(null)
      return
    }
    if (!visible.some((node) => node.id === insightTarget.nodeId)) return
    jumpTo(insightTarget.nodeId, insightTarget.block || 'center')
    setInsightTarget(null)
  }, [insightTarget, documentScope, visible, jumpTo])
  // Koşum kaydı sürümü artırmaz, şüphe temizleme bağ sayısını değiştirmez: imzalar ikisini de görür.
  const insightRefreshKey = JSON.stringify([
    version,
    dataRev(requirements),
    dataRev(testCases),
    linksRev(links),
  ])
  const returnLive = () => {
    returnFocusRef.current = inspectionMode
    setInspection(null)
    if (inspectionMode === 'history')
      setParams((p) => withoutTableParams(p), {
        replace: true,
      })
  }
  const panelOpen =
    inspectionMode === 'live' &&
    ((!panelDismissed && Boolean(itemRow || selectedNode)) ||
      Boolean(sr.sidePanel) ||
      baselinesOpen ||
      (changes.panelOpen && !tableMode))
  useEffect(() => {
    if (paused) return
    shell.setPanelOpen?.(panelOpen)
    return () => shell.setPanelOpen?.(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, paused])
  useEffect(() => {
    if (paused || !doc || !shell.setPageCrumbs) return undefined
    const crumbs = [
      {
        label: doc.code,
        title: doc.title,
        mono: true,
        onClick: () => {
          select(null)
          scrollRef.current?.scrollTo?.({ top: 0 })
        },
      },
    ]
    if (section) {
      const label = `${section.number} ${section.heading}`.trim()
      crumbs.push({ label, title: label, onClick: () => jumpTo(section.id) })
    }
    const code = itemRow?.text_id
    if (code) crumbs.push({ label: code, mono: true })
    shell.setPageCrumbs(crumbs)
    return () => shell.setPageCrumbs(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    paused,
    doc?.code,
    doc?.title,
    section?.id,
    section?.number,
    section?.heading,
    itemRow?.text_id,
  ])

  // --- Sağ panel --------------------------------------------------------------------------
  const visIdx = selectedId ? visible.findIndex((n) => n.id === selectedId) : -1
  const panelNav = {
    onPrev: visIdx > 0 ? () => step(-1) : null,
    onNext: visIdx >= 0 && visIdx < visible.length - 1 ? () => step(1) : null,
  }
  let panel = null
  const reviewCounts = useMemo(() => {
    const counts = new Map()
    if (workflow.data?.local)
      for (const c of workflow.data.comments || []) {
        if (c.nodeId && !c.resolvedAt) counts.set(c.nodeId, (counts.get(c.nodeId) || 0) + 1)
      }
    return counts
  }, [workflow.data?.local, workflow.data?.comments])
  const reviewCount = reviewCounts.get(selectedId) || 0
  const reviewNotes =
    workflow.data?.local &&
    managed &&
    selectedId &&
    workflow.data.visible &&
    workflow.data.stage !== 'draft' ? (
      <ReviewComments workflow={workflow} q={q} nodeId={selectedId} nodes={nodes} />
    ) : null
  if (panelOpen) {
    const sectionQuality =
      sections.length > 0 && !focusMode ? (
        <SectionQuality
          key={documentScope}
          sections={sections}
          currentId={section?.id}
          compact={Boolean(itemRow && itemKind)}
          onJump={(nodeId) => {
            if (!goToInsight({ page: 'spec-document', documentId: docId, nodeId })) return
            setCollapsed((prev) => {
              if (!prev.has(nodeId)) return prev
              const next = new Set(prev)
              next.delete(nodeId)
              return next
            })
            if (phone) setPanelDismissed(true)
            else setCommentRequest({ nodeId, tab: 'quality' })
          }}
        />
      ) : null
    if (itemRow && itemKind) {
      panel = (
        <ItemReviewPanel
          key={itemRow.id}
          sectionQuality={sectionQuality}
          row={itemRow}
          kind={itemKind === 'requirement' ? 'requirement' : 'testcase'}
          projectId={projectId}
          canComment={classic}
          canResolve={ownsDocument}
          commentRequest={commentRequest?.nodeId === selectedId ? commentRequest : null}
          showRuns={itemKind === 'test' && canReadRuns(itemRow)}
          canRecordRun={
            itemKind === 'test' &&
            canReadRuns(itemRow) &&
            can('execute_test', componentKeyOf('test', itemRow.type))
          }
          reviewNotes={reviewNotes}
          reviewCount={reviewCount}
          onClose={() => setPanelDismissed(true)}
          {...panelNav}
          onOpenLinked={(it) =>
            openRecord(it.kind === 'testcase' ? 'testcase' : 'requirement', it.node.id)
          }
        />
      )
    } else if (selectedNode) {
      panel = (
        <NodePanel
          key={selectedNode.id}
          sectionQuality={sectionQuality}
          discussionsReadOnly={managed}
          canResolve={ownsDocument}
          commentRequest={commentRequest?.nodeId === selectedId ? commentRequest : null}
          reviewNotes={reviewNotes}
          reviewCount={reviewCount}
          node={selectedNode}
          docId={docId}
          lock={lockOf(selectedNode)}
          onClose={() => setPanelDismissed(true)}
          {...panelNav}
        />
      )
    }
  }

  const officeEditable =
    ownsDocument && !qdmsLocked && !narrativeLocked && !docWfData?.editBlocked && !doc?.commentOnly
  const baselineReadOnly = !classic || (spreadsheet && !officeEditable)
  if (baselinesOpen && doc) {
    panel = (
      <DocBaselinesPanel
        readOnly={baselineReadOnly}
        qdmsBaselineId={qdmsBaselineId}
        projectId={projectId}
        doc={doc}
        api={baselineApi}
        readiness={
          <BaselineReadiness
            projectId={projectId}
            documentId={doc.id}
            refreshKey={insightRefreshKey}
            onGoTo={(destination) => {
              if (!goToInsight(destination)) return
              // Baseline paneli madde panelini örtmesin.
              setBaselinesOpen(false)
              setPanelDismissed(false)
            }}
          />
        }
        onClose={() => setBaselinesOpen(false)}
        onNavigate={onNavigate}
        onChanged={() => load({ silent: true })}
        onAfterRestore={async () => {
          await app.refresh?.()
          await load({ silent: true })
        }}
      />
    )
  }
  // Değişiklikler paneli açıkken girdiye tıklama ve gezinme paneli değiştirmez; bir kaydı / bloğu
  // açıkça açmak (select({ open }), openRecord) paneli kapatır ve o paneli gösterir.
  if (changesAvailable && changes.panelOpen && !tableMode && !baselinesOpen) {
    panel = (
      <ChangesPanel
        api={changes}
        doc={doc}
        onJump={jumpToChange}
        canRevert={(id) => Boolean(byId.get(id) && canEditNode(byId.get(id)))}
        onClose={() => changes.setPanelOpen(false)}
      />
    )
  }
  if (sr.sidePanel) panel = sr.sidePanel

  // ===== Çizim =====================================================================
  if (!docId) {
    return (
      <div className="p-6">
        <EmptyState
          title={t('spec.view.noDoc')}
          action={
            <Button variant="primary" onClick={() => onNavigate('spec-documents')}>
              {t('spec.view.toList')}
            </Button>
          }
        />
      </div>
    )
  }
  if (state.status === 'loading') return <SkeletonRows rows={8} label={t('app.loading')} />
  if (state.scope === documentScope && state.status === 'error') {
    return (
      <div className="p-6" role="alert" data-testid="spec-error">
        <EmptyState
          title={specErrorText(state.error, t, 'spec.view.error')}
          action={
            <div className="flex gap-2">
              <Button onClick={() => load()}>{t('app.retry')}</Button>
              <Button onClick={() => onNavigate('spec-documents')}>{t('spec.view.toList')}</Button>
            </div>
          }
        />
      </div>
    )
  }
  if (!doc) return <SkeletonRows rows={8} label={t('app.loading')} />
  const followActivity = ({ nodeId, mode }) => {
    const target = byId.get(nodeId)
    if (!target) return emitNotice('docLive.gone', 'info')
    if (
      goToInsight({ page: 'spec-document', documentId: docId, nodeId }) &&
      mode === 'comment' &&
      !tableMode
    )
      sr.openThreads(nodeId)
  }
  const livePeople = (
    <LivePeople
      people={presence.people}
      unavailable={presence.unavailable}
      onJump={followActivity}
    />
  )
  const qdmsPanel = (
    <QdmsPanel
      key={workflow.scope}
      previewStage={scene.previewStage}
      onExitPreview={scene.toggle}
      workflow={workflow}
      projectId={projectId}
      doc={doc}
      nodes={nodes}
      selectedId={selectedId}
      editing={inspectionBlocked}
      onLocateNode={officeLayout || inspectionBlocked ? undefined : locateReviewNode}
      onOpenBlocker={
        inspectionBlocked
          ? undefined
          : (code) => {
              if (code === 'QUALITY_REQUIRED')
                onNavigate?.('doc-quality', `doc=${encodeURIComponent(doc.id)}`)
              if (code === 'PENDING_CHANGES') {
                if (tableMode) {
                  rememberTable()
                  writeDocView(currentUser?.id ?? null, docId, 'doc')
                  setParams((p) => withoutTableParams(p), { replace: true })
                }
                openChanges()
              }
            }
      }
      onChanged={async (reloadCopy = false) => {
        invalidateSpecDocuments(projectId)
        void baselineApi.reload()
        const loaded = await load({ silent: true })
        if (loaded && reloadCopy && officeLayout && !ownsDocument && !officeEditing)
          setOfficeReadEpoch((v) => v + 1)
        return Boolean(loaded)
      }}
    />
  )
  const windowControls =
    minimize && close ? (
      <div className="shrink-0" data-window-action="" data-gate-free="">
        <DocumentWindowControls
          onMinimize={() => {
            setMoreOpen(false)
            minimize(doc)
          }}
          onClose={() => {
            setMoreOpen(false)
            close(doc)
          }}
        />
      </div>
    ) : null
  if (inspectionMode !== 'live') {
    return (
      <section className="flex h-full min-h-0 flex-col" data-testid="spec-document-inspection">
        <header className="gx-page-bar gx-inspection-bar mx-3 my-2">
          <span className="font-mono text-xs text-ui-text-3">{doc.code}</span>
          <h1 data-preserve-case="" className="min-w-0 text-lg font-bold text-ui-text">
            {doc.title}
          </h1>
          {livePeople}
          {qdmsPanel}
          {inspectionMode === 'history' && (
            <p className="text-xs text-ui-text-3" data-testid="source-history-limitation">
              {t('sourceCompare.history')}
            </p>
          )}
          {inspectionMode === 'history' && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {!historyBaselines && (
                <Button
                  size="sm"
                  onClick={() => setHistoryBaselines(true)}
                  data-testid="history-baselines-show"
                >
                  {t('docPage.history.showBaselines')}
                </Button>
              )}
              <DocModeSwitch value={docMode} onChange={setMode} />
            </div>
          )}
          {windowControls}
        </header>
        {inspectionMode === 'history' ? (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row" data-testid="doc-history-mode">
            <div
              className="flex min-h-0 min-w-0 flex-1 flex-col"
              role="region"
              aria-label={t('docPage.history.versions')}
            >
              <DocumentHistory
                currentVersion={doc.versionLabel}
                compareInitially={params.get('compare') === 'versions'}
                onCompare={() => setHistoryBaselines(false)}
                onShowBaselines={historyBaselines ? undefined : () => setHistoryBaselines(true)}
                key={documentScope}
                projectId={projectId}
                docId={doc.id}
                onReturnLive={returnLive}
              />
            </div>
            {historyBaselines && (
              <aside
                className="flex min-h-0 shrink-0 flex-col border-t border-ui-line lg:w-[380px] lg:border-l lg:border-t-0"
                aria-label={t('docPage.history.baselines')}
                data-testid="history-baselines"
              >
                <DocBaselinesPanel
                  readOnly={baselineReadOnly}
                  qdmsBaselineId={qdmsBaselineId}
                  projectId={projectId}
                  doc={doc}
                  api={baselineApi}
                  onClose={() => setHistoryBaselines(false)}
                  onNavigate={onNavigate}
                  onChanged={() => load({ silent: true })}
                  onAfterRestore={async () => {
                    await app.refresh?.()
                    await load({ silent: true })
                  }}
                />
              </aside>
            )}
          </div>
        ) : (
          <SourceComparison
            key={documentScope}
            projectId={projectId}
            documentId={doc.id}
            sourceDocumentId={doc.sourceDocumentId}
            nodes={nodes}
            selectedNodeId={selectedId}
            onSelectNode={select}
            onClose={returnLive}
          />
        )}
      </section>
    )
  }

  const viewOf = (n) => {
    const reqRow = n.requirementId ? reqById.get(n.requirementId) : null
    const cov = coverage
      ? coverage.uncovered.has(n.id)
        ? 'uncovered'
        : coverage.orphans.has(n.id)
          ? 'orphan'
          : null
      : null
    return {
      req: reqRow,
      trace: n.requirementId ? linkIndex.get(n.requirementId) : null,

      ind: nodeIndicators(n, reqRow),
      cov,
    }
  }
  // Tek ekleme yolu (görev tanımı 27 §7). Yeri seçili blok belirler:
  //   seçim yok     -> belgenin sonu
  //   seçili başlık -> içerik o bölümün sonuna; "Başlık" aynı düzeye, "Alt başlık" bölümün içine
  //   diğer bloklar -> seçili bloktan sonra
  const inSection = selectedNode?.kind === 'heading'
  const anchorCode =
    selectedNode?.requirement?.text_id ||
    selectedNode?.testCase?.text_id ||
    selectedNode?.clauseNo ||
    ''
  const addPlace = !selectedNode
    ? t('spec.insert.at.end')
    : inSection
      ? t('spec.insert.at.section', { heading: selectedNode.heading || t('spec.heading.empty') })
      : anchorCode
        ? t('spec.insert.at.after', { item: anchorCode })
        : t('spec.insert.at.afterBlock')
  const addIcon = (key) => {
    const Icon = ADD_KIND_ICONS[key]
    return Icon ? <Icon size={14} /> : undefined
  }
  const addItem = (key, kind, where, label) => ({
    key,
    label,
    icon: addIcon(key),
    disabled:
      Boolean(selectedNode) && !placementAllowsKind(byId, selectedNode, where, baseKindOf(kind)),
    onSelect: () => onInsert(selectedNode?.id ?? null, where, kind),
  })
  const canAppend = canManage && !narrativeLocked && !sr.active
  const openResource = (kind, file = null, node = selectedNode) => {
    setMoreOpen(false)
    setResource({ scope: documentScope, kind, file, nodeId: node?.id })
  }
  const guideBlocked = paused || inspectionBlocked || tableMode || Boolean(fullPending.current)
  const canWriteGuide = (node) => {
    if (!node || node.kind !== 'heading' || node.pendingChange || !ownsDocument || !canAppend)
      return false
    const lock = lockOf(node)
    return (
      (!lock || lock.mine) &&
      insertKinds.includes('text') &&
      placementAllowsKind(byId, node, 'lastChild', 'text')
    )
  }
  const guideReady = () => {
    if (guideBlocked || liveContentRef.current?.querySelector('[data-unsaved-draft="true"]')) {
      emitNotice('di.navigation.blocked', 'warning')
      return false
    }
    return true
  }
  const insertSectionText = async (id, body = '', diagram = false) => {
    if (!guideReady() || !canWriteGuide(byId.get(id)) || guideRequest.current) return
    const request = { body, diagram }
    guideRequest.current = request
    setGuideSaving(true)
    setResource(null)
    try {
      await onInsert(id, 'lastChild', 'text', request)
    } finally {
      guideRequest.current = null
      setGuideSaving(false)
    }
  }
  const guideAction = (id, action) => {
    const section = sectionById.get(id)
    const node = byId.get(id)
    if (!section || !node || activeResource || dialogIsOpen() || !guideReady()) return
    if (action === 'skip' || action === 'none') {
      if (section.status !== 'missing') return
      const phrase = action === 'skip' ? notApplicable : noneToReport
      return insertSectionText(id, `<p>${phrase(doc.purposeLanguage || lang)}</p>`)
    }
    if (action === 'write' || action === 'diagram')
      return insertSectionText(id, '', action === 'diagram')
    if (action === 'versions') return setMode('history')
    if (['components', 'links', 'tests', 'references'].includes(action)) {
      if (action === 'links' && !canWriteGuide(node)) return
      setMoreOpen(false)
      setResource({ scope: documentScope, kind: 'section', nodeId: id, action })
    }
  }
  const resourceSection =
    activeResource?.kind === 'section' && sectionById.get(activeResource.nodeId)
  const closeCover = () => {
    setResource(null)
    if (doc.purposeKey) void load({ silent: true })
  }
  const canDropFile =
    canAppend &&
    !writing.editingId &&
    !activeResource &&
    (can('write') || insertKinds.includes('heading'))
  const fileGesture = (e) =>
    e.currentTarget.contains(e.target) &&
    !e.defaultPrevented &&
    !e.target.closest('[contenteditable=true], input, textarea, [role=dialog]') &&
    Array.from(e.dataTransfer?.types || []).includes('Files')
  const onFileDrop = (e) => {
    if (!fileGesture(e)) return
    e.preventDefault()
    if (!canDropFile) return
    const files = e.dataTransfer.files
    if (files?.length !== 1) {
      emitNotice('toast.raw', 'error', { text: t('importUx.oneFile') })
      return
    }
    const file = files[0]
    if (/\.dotx$/i.test(file.name) && insertKinds.includes('heading')) {
      openResource('outline', file)
      return
    }
    if (!can('write')) {
      emitNotice('toast.raw', 'error', { text: t('fileIntent.forbidden') })
      return
    }
    if (!libraryAccept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))) {
      const formats = insertKinds.includes('heading') ? libraryAccept + ',.dotx' : libraryAccept
      emitNotice('toast.raw', 'error', { text: t('spec.attach.accept', { formats }) })
      return
    }
    const row = byId.get(e.target.closest('[data-node-id]')?.dataset.nodeId)
    openResource('files', file, row || selectedNode)
  }
  const addMenuItems = () => {
    const items = toolbarInsertKinds(insertKinds).flatMap((k, i, list) => {
      const where = !selectedNode ? 'end' : inSection && k !== 'heading' ? 'lastChild' : 'after'
      const item = {
        ...addItem(k, k, where, t(INSERT_LABEL_KEYS[k])),
        separatorBefore: i > 0 && list.findIndex((x) => EXISTING_KINDS.includes(x)) === i,
      }
      return k === 'heading' && inSection
        ? [item, addItem('subheading', 'heading', 'lastChild', t('spec.insert.subheading'))]
        : [item]
    })
    if (canAppend) {
      if (insertKinds.includes('heading')) {
        items.push({
          key: 'append-outline',
          label: t('outline.append'),
          separatorBefore: true,
          disabled: Boolean(writing.editingId),
          onSelect: () => openResource('outline'),
        })
      }
    }
    return items
  }

  // Belge durumu: yaşam döngüsü varsa onun rozeti; yoksa saklanan durum. "Bütün maddeler onaylı"
  // canlı kayıtlardan hesaplanır; bir madde henüz canlı listede yoksa sunucunun değeri kullanılır.
  const shownStatus = () => {
    const serverValue = doc.displayStatus || doc.status
    if (!docWf.data) return serverValue
    const items = nodes.filter((n) => n.kind === 'requirement' || n.kind === 'testItem')
    const live = items.map((n) =>
      n.kind === 'requirement' ? reqById.get(n.requirementId) : testById.get(n.testCaseId),
    )
    if (live.some((row) => !row)) return serverValue
    return displayDocStatus(
      doc.status,
      live.length > 0 && live.every((row) => row.approvalStatus === 'Approved'),
    )
  }
  // Durum içeriği kilitliyorsa belge sayfası kendi şeridinde söyler; burada onay kilidi ve rol engeli.
  const wfNote =
    docWfData?.editBlocked && (docWfData.locked || !docWfData.state?.locksContent)
      ? t(docWfData.locked ? 'wf.editBlocked.approval' : 'wf.doc.lockedRole')
      : ''
  const versionText = revisionText(doc, t)
  const titleWithVersion = (text) => [text, versionText].filter(Boolean).join(' · ')
  // Telefonda bu üçü "Diğer" sütununda, masaüstünde başlıkta çizilir: her biri tek yerde.
  const headerJobs = (
    <>
      <DocModeSwitch
        value={docMode}
        onChange={(next) => {
          setMoreOpen(false)
          setMode(next)
        }}
        blocked={inspectionBlocked}
      />
      {classic && (doc.rights?.roundOpen || doc.rights?.completed || doc.approvalRound) && (
        <DocumentApproval
          doc={doc}
          watch={insightRefreshKey}
          onDone={() => load({ silent: true })}
          onOpenChanges={(opts) => {
            setMoreOpen(false)
            openChanges(opts)
          }}
          onReopen={narrativeLocked && canReopenDocument(doc) ? () => setReopenOpen(true) : null}
          itemCount={nodes.filter((n) => n.kind === 'requirement' || n.kind === 'testItem').length}
        />
      )}
    </>
  )

  // Ana hat bölmesi (geniş ekran) ve çekmecesi (U27) aynı içeriği çizer.
  const outlineProps = {
    outline,
    stats,
    activeId: activeHeading,
    onJump: (id) => {
      select(id)
      jumpTo(id)
    },
    query,
    onQuery: (q) => {
      setQuery(q)
      if (q) setIndicator(null)
    },
    hitCount: hitList.length,
    hitIndex,
    onHitStep: stepHit,
    docStats,
    indicator,
    onIndicator: (k) => {
      setIndicator(k)
      if (k) setQuery('')
    },
    replace: canReplace
      ? { onOne: replaceApi.replaceOne, onAll: replaceApi.replaceAll, busy: replaceApi.busy }
      : null,
  }
  const outlineDrawerShown = !showOutlinePane && !tableMode && !focusMode
  // Workbook reviews share the discussion panel but never use the text selection bridge.
  const officeWorkflow =
    spreadsheet && workflow.data
      ? { ...workflow, data: { ...workflow.data, textReview: false } }
      : workflow
  const officeLabel = (key) => {
    if (!spreadsheet || key !== 'officeCommentOnly') return q(key)
    if (!doc.officeAvailable || !workflow.data?.cellSource)
      return lang === 'en'
        ? 'Only the owner can edit this spreadsheet. Comments apply to the whole document.'
        : 'Hesap tablosunu yalnızca sahibi düzenleyebilir. Yorumlar dokümanın tamamına eklenir.'
    return lang === 'en'
      ? 'Only the owner can edit this spreadsheet. You can comment on the workbook or attach the active cell.'
      : 'Hesap tablosunu yalnızca sahibi düzenleyebilir. Tablonun geneline yorum yazabilir veya etkin hücreyi ekleyebilirsiniz.'
  }
  const officeEntry = doc.type?.authoringPurpose === 'text' && (
    <ClassicOffice
      key={documentScope + ':' + officeReadEpoch}
      projectId={projectId}
      doc={doc}
      lang={lang}
      canEdit={officeEditable}
      isOwner={ownsDocument}
      blocked={paused || inspectionBlocked || Boolean(activeResource)}
      autoOpen={officeLayout}
      toolbar={officeTools}
      onEditing={setOfficeEditing}
      onHistory={() => openInspection('history')}
      onProperties={() => setPropsOpen(true)}
      onSaved={() => {
        invalidateSpecDocuments(projectId)
        void load({ silent: true })
        void baselineApi.reload()
      }}
    />
  )

  return (
    <DocumentProviders
      ctx={ctx}
      doc={doc}
      channel={preview.channel}
      onActivity={followActivity}
      reader={
        ownsDocument && liveCommentsEnabled
          ? { drafts: preview.drafts, byId, guest: scene.guest, paused: scene.paused }
          : null
      }
    >
      <DiscussionContext.Provider value={sr.discussionCtx}>
        <GlossaryOccurrencesProvider documentId={doc.id} version={glossaryVersion}>
          <div
            ref={liveContentRef}
            className={`flex min-h-0 flex-col ${shell.v2 ? 'h-full' : 'h-[calc(100vh-9rem)]'}`}
            data-testid="spec-document"
            onDragOver={(event) => {
              if (!fileGesture(event)) return
              event.preventDefault()
              event.dataTransfer.dropEffect = canDropFile ? 'copy' : 'none'
            }}
            onDrop={onFileDrop}
          >
            {/* Üst şerit: kimlik + durum; sağda belge işleri. Sığdığı sürece tek satırdır; sığmazsa
                kırpılmaz, sarar (belge adı en az 8rem yer ister, sağ grup kendi içinde de sarar). */}
            <header className={`gx-page-bar gx-editor-bar mx-3 ${officeLayout ? 'my-1' : 'my-2'}`}>
              <div className="gx-editor-line flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1">
                <span
                  className="max-w-[50vw] shrink-0 truncate rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg"
                  title={titleWithVersion(
                    [doc.documentNumber, doc.code].filter(Boolean).join(' · '),
                  )}
                  data-testid="doc-code"
                >
                  {doc.documentNumber || doc.code}
                </span>
                <div
                  className={
                    officeLayout
                      ? 'flex min-w-[8rem] flex-1 items-center gap-3'
                      : 'min-w-[11rem] flex-1 space-y-0.5'
                  }
                >
                  <h1
                    data-motion-title=""
                    data-preserve-case=""
                    className="truncate text-base font-semibold text-ui-text"
                    title={titleWithVersion(doc.title)}
                  >
                    {doc.title}
                  </h1>
                  <div
                    data-testid="doc-owner"
                    className={`${officeLayout ? 'hidden min-w-0 max-w-[45%] xl:flex' : 'flex flex-wrap'} items-center gap-x-1.5 gap-y-0.5 text-xs text-ui-text-2`}
                    title={doc.ownerName || undefined}
                  >
                    <IconUser size={14} className="shrink-0" />
                    <span className={officeLayout ? 'sr-only' : ''}>{t('spec.owner.label')}</span>
                    {!officeLayout && <span aria-hidden="true">·</span>}
                    <span
                      className={`font-semibold text-ui-text ${officeLayout ? 'truncate' : '[overflow-wrap:anywhere]'}`}
                    >
                      {doc.ownerName ||
                        (ownsDocument && currentUser.name) ||
                        t(doc.ownerId ? 'spec.owner.unknown' : 'spec.owner.unassigned')}
                    </span>
                  </div>
                </div>
                <EditsPendingIndicator show={editsPendingShown} />
                {doc.stockNumber && (
                  <span
                    className="min-w-0 max-w-[12rem] truncate text-xs text-ui-text-2"
                    title={`${t('spec.field.stockNumber')}: ${doc.stockNumber}`}
                    data-testid="doc-stock-number"
                  >
                    {t('spec.field.stockShort')}: {doc.stockNumber}
                  </span>
                )}
                {doc.versionLabel && (
                  <span
                    className="whitespace-nowrap text-xs font-medium text-ui-text-3"
                    title={revisionHint(doc, t) || undefined}
                    data-testid="doc-version"
                    data-state={doc.versionState || undefined}
                  >
                    {versionText}
                  </span>
                )}
                {scene.previewStage ? (
                  <StageBadge doc={{ milestone: scene.previewStage }} />
                ) : managed && workflow.data?.stage ? (
                  <StageBadge doc={{ milestone: workflow.data.stage }} />
                ) : docWfData ? (
                  <span
                    role="group"
                    className="inline-flex shrink-0"
                    aria-label={t('wf.doc.badge')}
                    title={wfNote || undefined}
                    data-testid="doc-lifecycle"
                  >
                    <WorkflowBadge state={badgeOf(docWfData.state, lang)} />
                  </span>
                ) : (
                  <DocStatusBadge status={shownStatus()} />
                )}
                <div className="gx-editor-tools ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                  {livePeople}
                  {qdmsPanel}
                  {officeLayout ? <div className="contents" ref={setOfficeTools} /> : officeEntry}
                  {!officeLayout && !phone && headerJobs}
                  {!officeLayout && (
                    <div className="flex items-center gap-2" data-testid="doc-primary-tools">
                      {outlineDrawerShown && (
                        <Button
                          ref={outlineDrawerTriggerRef}
                          size="sm"
                          aria-haspopup="dialog"
                          aria-expanded={outlineDrawerOpen}
                          aria-label={t('spec.outline.open')}
                          onClick={() => setOutlineDrawerOpen(true)}
                          data-gate-free=""
                          data-testid="doc-outline-open"
                        >
                          <IconList size={14} />
                          <span className="max-sm:sr-only">{t('spec.outline.open')}</span>
                        </Button>
                      )}
                      {!tableMode && inspectionMode === 'live' && (
                        <div data-gate-free="">
                          <WritingPresentation presentation={presentation} />
                        </div>
                      )}
                      {!tableMode && canManage && !sr.active && insertKinds.length > 0 && (
                        <Menu
                          label={t('sn.doc.add')}
                          tooltip={false}
                          items={addMenuItems()}
                          header={addPlace}
                          triggerClassName="ui-focus inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-ui-accent px-2.5 text-[13px] font-semibold text-ui-accent-fg hover:brightness-110"
                          buttonProps={{
                            'data-testid': 'doc-add',
                            'aria-label': `${t('sn.doc.add')}: ${addPlace}`,
                          }}
                          trigger={
                            <>
                              <IconPlus size={14} />
                              <span className="max-sm:sr-only">{t('sn.doc.add')}</span>
                            </>
                          }
                        />
                      )}
                      {/* "Diğer": belge işlerinin tek açılır sütunu. Kapalıyken de bağlıdır (kendi
                      pencereleri ve odak iadesi çalışsın), yalnız gizlenir. */}
                      <ToolPanel
                        label={t('sn.doc.more')}
                        testId="doc-more"
                        panelTestId="doc-more-tools"
                        panelId="doc-more-tools"
                        size="sm"
                        toggleProps={{ 'data-gate-free': '' }}
                        open={moreOpen}
                        onOpenChange={setMoreOpen}
                      >
                        {phone && headerJobs}
                        <details className="spec-tool-group" open>
                          <summary className="ui-focus cursor-pointer rounded-lg px-2 py-2 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2">
                            {t('spec.tools.files')}
                          </summary>
                          <div className="flex flex-col items-stretch gap-1.5 px-1 pb-2 pt-1 [&>button]:w-full [&>span>button]:w-full [&>div>button]:flex-1">
                            <span className="contents" data-gate-free="">
                              <SpecExportMenu
                                onWordCover={() => openResource('word-cover')}
                                readOnly={qdmsLocked}
                                block
                                onApplied={() => load({ silent: true })}
                                projectId={projectId}
                                documentId={doc.id}
                                typeKey={doc.type?.key || doc.typeKey || ''}
                                doc={doc}
                                table={{
                                  state: exportTableState,
                                  includeTests: exportTableState.scope !== 'project',
                                }}
                              />
                            </span>
                            <Button
                              size="sm"
                              disabled={printing || nodes.length === 0}
                              onClick={() => {
                                setMoreOpen(false)
                                setPrinting(true)
                              }}
                              data-testid="doc-print"
                            >
                              <IconDoc size={14} />
                              {printing ? t('ep.print.preparing') : t('ep.print.action')}
                            </Button>
                            <Button
                              size="sm"
                              data-testid="doc-attachments"
                              onClick={() => openResource('files')}
                            >
                              {t('fileIntent.attachments')}
                            </Button>
                          </div>
                        </details>
                        <details className="spec-tool-group">
                          <summary className="ui-focus cursor-pointer rounded-lg px-2 py-2 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2">
                            {t('spec.tools.review')}
                          </summary>
                          <div className="flex flex-col items-stretch gap-1.5 px-1 pb-2 pt-1 [&>button]:w-full [&>span>button]:w-full [&>div>button]:flex-1">
                            <BaselineChip
                              compact
                              last={doc.lastBaseline}
                              changed={doc.changedSinceBaseline}
                              open={baselinesOpen}
                              onClick={() => {
                                setMoreOpen(false)
                                setBaselinesOpen((o) => !o)
                                setPanelDismissed(true)
                              }}
                              mark={
                                // Panel açılıp kapanınca da yeniden okunur: geçici hata rozette "?" olarak kalmaz.
                                <ReadinessMark
                                  projectId={projectId}
                                  documentId={doc.id}
                                  refreshKey={`${insightRefreshKey}:${baselinesOpen}`}
                                />
                              }
                            />
                            {!tableMode &&
                              (changes.pendingCount > 0 ||
                                changes.visitCount > 0 ||
                                changes.modeOn) && (
                                <ChangesControl
                                  api={changes}
                                  onOpen={() => {
                                    setMoreOpen(false)
                                    setBaselinesOpen(false)
                                  }}
                                />
                              )}
                            <Button
                              size="sm"
                              onClick={() =>
                                onNavigate?.('doc-quality', `doc=${encodeURIComponent(doc.id)}`)
                              }
                              data-testid="doc-quality-open"
                            >
                              <IconShield size={14} />
                              {t('qa.page.open')}
                            </Button>
                            {doc.sourceDocumentId && (
                              <Button
                                ref={sourceOpenerRef}
                                size="sm"
                                disabled={inspectionBlocked}
                                title={inspectionBlocked ? t('sourceCompare.blocked') : undefined}
                                onClick={() => openInspection('source')}
                                data-testid="source-comparison-toggle"
                              >
                                <IconPanelRight size={14} />
                                {t('sourceCompare.title')}
                              </Button>
                            )}
                            {!tableMode &&
                              derivable.length > 0 &&
                              !sr.active &&
                              checked.size === 0 && (
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    setDeriveIds(
                                      (derivableUncovered.length
                                        ? derivableUncovered
                                        : derivable
                                      ).map((n) => n.id),
                                    )
                                  }
                                  title={t('sn.doc.deriveHint')}
                                  data-testid="doc-derive"
                                >
                                  <IconArrowDown size={14} />
                                  {t('spec.act.derive')}
                                </Button>
                              )}
                            {docWfData && (
                              <>
                                {wfNote && (
                                  <p
                                    className="text-[11px] text-ui-text-3"
                                    data-testid="wf-edit-blocked"
                                  >
                                    {wfNote}
                                  </p>
                                )}
                                <ItemLifecycle
                                  variant="actions"
                                  entityType="document"
                                  row={{ id: doc.id, text_id: doc.code, title: doc.title }}
                                  workflow={docWf}
                                  readOnly={!classic || !ownsDocument || !can('manage_documents')}
                                  onChanged={async () => {
                                    await load({ silent: true })
                                  }}
                                />
                              </>
                            )}
                          </div>
                        </details>
                        {!tableMode && (
                          <details className="spec-tool-group">
                            <summary className="ui-focus cursor-pointer rounded-lg px-2 py-2 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2">
                              {t('spec.tools.view')}
                            </summary>
                            <div className="flex flex-col items-stretch gap-1.5 px-1 pb-2 pt-1 [&>button]:w-full [&>span>button]:w-full [&>div>button]:flex-1">
                              <Button
                                size="sm"
                                aria-pressed={coverageOn}
                                onClick={() => {
                                  setCoverageOn((v) => !v)
                                  setMoreOpen(false)
                                }}
                                className={
                                  coverageOn
                                    ? '!border-ui-accent !bg-ui-accent-soft !text-ui-accent-soft-fg'
                                    : ''
                                }
                                data-testid="coverage-toggle"
                              >
                                <IconTarget size={14} />
                                {t('spec.cov.toggle')}
                              </Button>
                              <Button
                                size="sm"
                                aria-expanded={miniMapOpen}
                                aria-controls="document-minimap-pane"
                                onClick={() => {
                                  setMiniMapOpen((open) => !open)
                                  setMoreOpen(false)
                                }}
                                data-testid="document-minimap-toggle"
                              >
                                <IconSidebar size={14} />
                                {t('di.map.title')}
                              </Button>
                              <Button
                                size="sm"
                                aria-pressed={focusMode}
                                title={t('ep.focus.hint')}
                                onClick={() => {
                                  setMoreOpen(false)
                                  setFocusPref(!focusPref)
                                }}
                                data-testid="doc-focus-toggle"
                              >
                                <IconEye size={14} />
                                {t('ep.focus.toggle')}
                                <kbd className="ui-kbd ml-auto max-sm:hidden">Ctrl Shift F</kbd>
                              </Button>
                              <DensityControl value={density} onChange={setDensity} />
                            </div>
                          </details>
                        )}
                        <details className="spec-tool-group">
                          <summary className="ui-focus cursor-pointer rounded-lg px-2 py-2 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2">
                            {t('spec.tools.settings')}
                          </summary>
                          <div className="flex flex-col items-stretch gap-1.5 px-1 pb-2 pt-1 [&>button]:w-full [&>span>button]:w-full [&>div>button]:flex-1">
                            <WatchToggle entityType="document" entityId={doc.id} variant="row" />
                            <FavoriteStar
                              variant="row"
                              entityType="document"
                              entityId={doc.id}
                              projectId={doc.projectId}
                              code={doc.code || ''}
                              title={doc.title || ''}
                            />
                            {!qdmsLocked && can('manage_documents') && (
                              <Button
                                size="sm"
                                onClick={() => {
                                  setMoreOpen(false)
                                  setPropsOpen(true)
                                }}
                                data-testid="doc-props-open"
                              >
                                <IconSettings size={14} />
                                {t('spec.props.title')}
                              </Button>
                            )}
                            {!qdmsLocked && !tableMode && (
                              <Button
                                size="sm"
                                aria-pressed={autosavePref !== false}
                                title={t('ep.auto.pref.hint')}
                                onClick={() => setAutosavePref(autosavePref === false)}
                                data-testid="writing-autosave-pref"
                              >
                                <IconCheck size={14} />
                                {t('ep.auto.pref')}
                              </Button>
                            )}
                          </div>
                        </details>
                        <span
                          className="text-center text-xs text-ui-text-3"
                          data-testid="doc-counts"
                        >
                          {t('spec.counts', {
                            r: docStats.requirements,
                            h: outline.length,
                            ti: nodes.filter((n) => n.kind === 'testItem').length,
                          })}
                        </span>
                      </ToolPanel>
                    </div>
                  )}
                </div>
              </div>
              {windowControls}
            </header>

            <CoffeeSnapshot
              scene={scene}
              inside
              onOpen={(event) => {
                select(event.nodeId, { open: true })
                jumpTo(event.nodeId, 'nearest')
              }}
            />
            {sr.banner}
            {managed && qdmsLocked && !officeLayout && (
              <p
                role="status"
                className="border-b border-ui-line bg-ui-surface-2 px-4 py-1.5 text-xs text-ui-text-2"
              >
                {q(workflow.data?.local ? 'localLocked' : 'locked')}
                {workflow.data?.managed && ` · ${q(workflow.data.stage)}`}
              </p>
            )}
            {changesAvailable && <ChangeDialogs api={changes} />}
            {!qdmsLocked && replaceApi.dialog}
            {!spreadsheet && activeResource?.kind === 'word-cover' && (
              <WordCoverDialog
                key={documentScope}
                projectId={projectId}
                doc={doc}
                process={knownProcess}
                members={personnel}
                onClose={closeCover}
                onProperties={
                  !qdmsLocked && can('manage_documents')
                    ? () => {
                        closeCover()
                        setPropsOpen(true)
                      }
                    : undefined
                }
              />
            )}
            {resourceSection && !guideBlocked && (
              <Suspense fallback={<SkeletonRows rows={2} label={t('app.loading')} />}>
                <SectionResources
                  key={documentScope + resourceSection.key}
                  projectId={projectId}
                  doc={doc}
                  nodes={nodes}
                  section={{ ...resourceSection, action: activeResource.action }}
                  onClose={() => {
                    setResource(null)
                    if (activeResource.action === 'links') void load({ silent: true })
                  }}
                  onInsert={
                    canWriteGuide(byId.get(resourceSection.nodeId))
                      ? (body) => insertSectionText(resourceSection.nodeId, body)
                      : null
                  }
                  onTest={(id, nodeId) => {
                    if (!guideReady()) return
                    setResource(null)
                    if (nodeId) locateReviewNode(nodeId, 'runs')
                    else openRecord('testcase', id)
                  }}
                  onOpen={(id) => {
                    if (!guideReady()) return
                    setResource(null)
                    onNavigate('spec-document', `doc=${encodeURIComponent(id)}`)
                  }}
                />
              </Suspense>
            )}
            {activeResource?.kind === 'outline' && canAppend && (
              <OutlineAppendDialog
                open
                initialFile={activeResource.file}
                projectId={projectId}
                document={doc}
                documents={documents}
                onClose={() => setResource(null)}
                onApplied={() => load({ silent: true })}
              />
            )}
            {activeResource?.kind === 'files' && (
              <DocumentAttachmentsPanel
                open
                projectId={projectId}
                doc={doc}
                nodes={nodes}
                selectedNode={byId.get(activeResource.nodeId)}
                initialFile={activeResource.file}
                onNavigate={onNavigate}
                canEdit={canAppend && !writing.editingId}
                onClose={() => setResource(null)}
                onChanged={() => load({ silent: true })}
              />
            )}
            {outlineDrawerShown && (
              <div className="contents" data-gate-free="">
                <OutlineDrawer
                  open={outlineDrawerOpen}
                  onClose={() => setOutlineDrawerOpen(false)}
                  returnFocusRef={outlineDrawerTriggerRef}
                  onOpened={() => {
                    const cmd = outlineCmdRef.current
                    outlineCmdRef.current = null
                    if (cmd) runOutlineCmd(cmd)
                  }}
                >
                  <SpecOutline
                    ref={outlineRef}
                    wide
                    {...outlineProps}
                    onJump={(id) => {
                      setOutlineDrawerOpen(false)
                      select(id)
                      jumpTo(id)
                    }}
                  />
                </OutlineDrawer>
              </div>
            )}
            <SpecActionToast notice={actionToast} onClose={() => setActionToast(null)} />
            <ReopenDocumentDialog
              open={classic && reopenOpen}
              projectId={projectId}
              doc={doc}
              onClose={() => setReopenOpen(false)}
              onDone={async () => {
                await app.refresh?.()
                await load({ silent: true })
              }}
            />
            {printing && (
              <SpecPrintView
                doc={doc}
                nodes={nodes}
                showToc={presentation.value.printToc}
                onDone={() => setPrinting(false)}
              />
            )}
            <p role="status" aria-live="polite" className="sr-only" data-testid="live-announce">
              {live.count ? t('spec.live.updated', { n: live.count }) : ''}
            </p>
            {wfLocksDoc && (
              <div
                role="status"
                data-testid="doc-wf-locked"
                className="flex flex-wrap items-center gap-2 border-b border-ui-warn/40 bg-ui-warn-bg px-4 py-1.5 text-[13px] text-ui-text"
              >
                <span aria-hidden="true">🔒</span>
                {t('wf.doc.locked', {
                  state: docWfData?.state?.name || docWfData?.state?.key || '',
                })}
              </div>
            )}
            {lockNotice && (
              <div
                role="alert"
                data-testid="lock-notice"
                className="flex flex-wrap items-center gap-2 border-b border-ui-violet/40 bg-ui-violet-bg px-4 py-2 text-[13px] text-ui-violet"
              >
                <span aria-hidden="true">✎</span>
                <span>
                  {lockNotice.holder
                    ? t('spec.lock.heldBy', {
                        name: lockNotice.holder.name,
                        since: lockNotice.holder.since
                          ? formatDateTime(lockNotice.holder.since)
                          : '',
                        until: lockNotice.holder.expiresAt
                          ? formatDateTime(lockNotice.holder.expiresAt)
                          : '',
                      })
                    : t('spec.err.ITEM_LOCKED', { name: '' })}
                </span>
                <Button size="sm" className="ml-auto" onClick={() => setLockNotice(null)}>
                  {t('common.close')}
                </Button>
              </div>
            )}
            {coverage && !tableMode && (
              <div
                role="status"
                data-testid="coverage-summary"
                className="flex flex-wrap items-center gap-3 border-b border-ui-line bg-ui-surface-2 px-4 py-1.5 text-xs text-ui-text-2"
              >
                <span className="font-semibold">{t('spec.cov.title')}</span>
                <span data-testid="coverage-derived">
                  {t('spec.cov.summary.uncovered', {
                    n: uncoveredN,
                    total: totalN,
                    covered: Math.max(0, totalN - uncoveredN),
                  })}
                </span>
                {doc.parentDocumentId && (
                  <span>{t('spec.cov.summary.orphans', { n: coverage.orphanCount })}</span>
                )}
              </div>
            )}
            {!qdmsLocked && checked.size > 0 && !tableMode && (
              <div
                role="region"
                aria-label={t('spec.bulk.label')}
                data-testid="bulk-bar"
                className="flex flex-wrap items-center gap-2 border-b border-ui-accent/40 bg-ui-accent-soft px-4 py-1.5 text-[13px] text-ui-accent-soft-fg"
              >
                <span className="font-semibold">{t('spec.bulk.count', { n: checked.size })}</span>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={![...checked].every((id) => relatedOf(byId.get(id))?.child)}
                  onClick={() => setDeriveIds([...checked])}
                  data-testid="bulk-derive"
                >
                  {t('spec.act.derive')}
                </Button>
                <Button size="sm" onClick={() => setChecked(new Set())}>
                  {t('spec.bulk.clear')}
                </Button>
              </div>
            )}

            {officeLayout ? (
              <div className="relative flex min-h-0 min-w-0 flex-1">
                {officeEntry}
                {managed &&
                  workflow.data?.local &&
                  workflow.data.visible &&
                  workflow.data.stage !== 'draft' && (
                    <OfficeComments
                      key={workflow.scope + (spreadsheet ? ':xlsx' : ':docx')}
                      toolbar={officeTools}
                      workflow={officeWorkflow}
                      q={officeLabel}
                      nodes={spreadsheet ? EMPTY : nodes}
                      spreadsheet={spreadsheet && Boolean(doc.officeAvailable)}
                      phone={phone}
                      paused={paused}
                    />
                  )}
              </div>
            ) : (
              <SplitPane
                side={focusMode ? null : panel}
                overlayBelow={PANEL_OVERLAY_BELOW}
                width={panelWidth}
                onWidthChange={setPanelWidth}
                resizeLabel={t('shell.panel.resize')}
              >
                {tableMode ? (
                  <div
                    className="flex min-h-0 min-w-0 flex-1 flex-col bg-ui-bg"
                    data-testid="doc-table-mode"
                    onDoubleClickCapture={qdmsLocked ? guardLockedCell : undefined}
                    onKeyDownCapture={qdmsLocked ? guardLockedCell : undefined}
                    onClickCapture={qdmsLocked ? guardLockedCell : undefined}
                  >
                    <p className="px-4 pb-1 pt-2 text-[12px] text-ui-text-3">
                      {t('docPage.table.hint')}
                    </p>
                    <Suspense fallback={<SkeletonRows rows={6} label={t('matrix.loading')} />}>
                      <LinkMatrix
                        key={documentScope + ':' + qdmsLocked}
                        embedded
                        readOnly={qdmsLocked || wfLocksDoc}
                        projectId={projectId}
                        state={tableState}
                        onStateChange={onTableState}
                        defaultPreset={tableDefaults.preset}
                        scopes={tableScopes}
                        includeTests={tableIncludeTests}
                        title={doc.title}
                        onOpenItem={openTableItem}
                        renderReviewAction={
                          workflow.data?.local &&
                          managed &&
                          workflow.data.visible &&
                          workflow.data.stage !== 'draft'
                            ? (row) => {
                                if (
                                  !row.nodeId ||
                                  row.documentId !== docId ||
                                  !byId.has(row.nodeId)
                                )
                                  return null
                                const count = reviewCounts.get(row.nodeId) || 0
                                const label =
                                  t('ap.tab.comments') +
                                  ' · ' +
                                  (row.cells?.['item.id'] || doc.code)
                                return (
                                  <button
                                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-ui-accent hover:bg-ui-accent-soft focus-visible:ring-2"
                                    type="button"
                                    title={label}
                                    aria-label={label}
                                    disabled={inspectionBlocked}
                                    onClick={() => locateReviewNode(row.nodeId)}
                                  >
                                    <IconComment size={15} />
                                    {count > 0 && count}
                                  </button>
                                )
                              }
                            : undefined
                        }
                        onNavigate={onNavigate}
                      />
                    </Suspense>
                  </div>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
                    {showOutlinePane && !focusMode && (
                      <div className="contents" data-gate-free="">
                        <SpecOutline ref={outlineRef} {...outlineProps} />
                      </div>
                    )}
                    {miniMapOpen && !focusMode && (
                      <div
                        id="document-minimap-pane"
                        className="flex min-h-0 shrink-0"
                        data-gate-free=""
                      >
                        <DocumentMiniMap
                          projectId={projectId}
                          documentId={doc.id}
                          activeNodeId={selectedId}
                          refreshKey={insightRefreshKey}
                          onJump={(nodeId) =>
                            goToInsight({ page: 'spec-document', documentId: docId, nodeId })
                          }
                        />
                      </div>
                    )}
                    <div
                      ref={scrollRef}
                      data-window-scroll=""
                      onScroll={onScroll}
                      // `relative`: içerideki görünmez (sr-only) öğeler bu alanda kalır; yoksa
                      // sayfanın tamamı kaydırılabilir hâle gelir.
                      className="relative min-h-0 flex-1 overflow-y-auto bg-ui-bg px-4 py-4 sm:px-6"
                      data-testid="spec-scroll"
                    >
                      <InsertionSnapshot motion={insertionMotion} byId={byId} />
                      {focusMode && (
                        <div className="ep-focus-exit">
                          <Button
                            size="sm"
                            onClick={() => setFocusPref(false)}
                            title={t('ep.focus.hint')}
                            data-testid="doc-focus-exit"
                          >
                            {t('ep.focus.exit')} <kbd className="ui-kbd">Esc</kbd>
                          </Button>
                        </div>
                      )}
                      {inspectionMode === 'live' && !focusMode && (
                        <WritingDirectory
                          presentation={presentation}
                          nodes={nodes}
                          onJump={(nodeId) =>
                            goToInsight({ page: 'spec-document', documentId: docId, nodeId })
                          }
                        />
                      )}
                      {nodes.length === 0 &&
                      visible.length === 0 &&
                      canManage &&
                      !sr.active &&
                      insertKinds.length > 0 ? (
                        <FirstStepHint
                          onFirstItem={addFirstItem}
                          canHeading={insertKinds.includes('heading')}
                          onHeading={() => onInsert(null, 'end', 'heading')}
                          onText={
                            insertKinds.includes('text') && !narrativeLocked
                              ? () => onInsert(null, 'end', 'text')
                              : null
                          }
                          onImport={onNavigate ? () => onNavigate('import') : null}
                        />
                      ) : nodes.length === 0 && visible.length === 0 ? (
                        <EmptyState
                          title={t('spec.view.empty')}
                          hint={
                            canManage && insertKinds.length > 0
                              ? t(
                                  insertKinds.includes('requirement-new') ||
                                    insertKinds.includes('clause')
                                    ? 'spec.view.empty.hint'
                                    : insertKinds.includes('testItem-new')
                                      ? 'spec.view.empty.hint.test'
                                      : 'spec.view.empty.hint.text',
                                )
                              : undefined
                          }
                          icon={<IconDoc size={28} />}
                        />
                      ) : (
                        <div
                          role="tree"
                          aria-label={doc.title}
                          className={`mx-auto ${focusMode ? 'ep-focus-column' : 'max-w-[880px]'} ${
                            density === 'compact'
                              ? 'space-y-1'
                              : density === 'comfortable'
                                ? 'space-y-3'
                                : 'space-y-1.5'
                          }`}
                          data-density={density}
                        >
                          {rendered.map((n) => {
                            const v = viewOf(n)
                            const lk = lockOf(n)
                            const guide = !focusMode && sectionById.get(n.id)
                            const removedHere = removedPlaces.before.get(n.id)
                            return (
                              <Fragment key={n.id}>
                                {removedHere?.map((b, i) => (
                                  <RemovedPlaceholder
                                    key={`removed-${b.nodeId || i}`}
                                    block={b}
                                    level={removedLevel(b)}
                                  />
                                ))}
                                <SpecBlock
                                  node={n}
                                  guide={guide}
                                  canWriteGuide={Boolean(guide && canWriteGuide(n))}
                                  guideBlocked={Boolean(guide && guideBlocked)}
                                  change={classic ? changes.nodeChanges.get(n.id) || null : null}
                                  req={v.req}
                                  trace={v.trace}

                                  ind={v.ind}
                                  selected={n.id === selectedId}
                                  checked={checked.has(n.id)}
                                  editor={writing.renderEditor(n)}
                                  writing={writing.blockState(n)}
                                  fresh={live.changed.has(n.id)}
                                  people={presence.grouped.get(n.id)}
                                  lock={lk}
                                  coverage={v.cov}
                                  dropHint={dropHint && dropHint.nodeId === n.id ? dropHint : null}
                                  hit={Boolean(hitSet?.has(n.id))}
                                  collapsed={collapsed.has(n.id)}

                                  canStructure={canManage && !sr.active}
                                  panelAvailable={!inspectionBlocked}
                                  canEdit={
                                    canEditNode(n) &&
                                    !fullEdit &&
                                    writing.editingId !== n.id &&
                                    (!sr.active || sr.ownsItem(n))
                                  }
                                  density={density}
                                  meta={sr.meta(n)}
                                  epoch={epoch}
                                  entering={Boolean(enteringIds?.has(n.id))}
                                  moved={movedMark?.id === n.id}
                                  traceOld={movedMark?.oldPrev === n.id}
                                />
                              </Fragment>
                            )
                          })}
                          {remaining <= 0 &&
                            removedPlaces.end.map((b, i) => (
                              <RemovedPlaceholder
                                key={`removed-end-${b.nodeId || i}`}
                                block={b}
                                level={removedLevel(b)}
                              />
                            ))}
                          <div ref={sentinelRef} aria-hidden="true" className="h-1" />
                          {remaining > 0 && (
                            <div className="flex justify-center py-3">
                              <Button
                                size="sm"
                                onClick={() => setRenderCount((c) => c + CHUNK * 3)}
                                data-testid="show-more"
                              >
                                {t('spec.showMore', { n: remaining })}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                      {/* Değişiklik gezgini belge ağacının (role=tree) dışındadır. */}
                      {changesShown && (
                        <ChangeNavigator ids={changeIds} current={selectedId} onGo={jumpToChange} />
                      )}
                    </div>
                  </div>
                )}
              </SplitPane>
            )}
          </div>

          <InsertDialog
            open={Boolean(insertDlg)}
            mode={insertDlg?.mode}
            onClose={() => setInsertDlg(null)}
            onSubmit={submitInsert}
            projectId={projectId}
            doc={doc}
            testCases={testCases}
            methods={methods}
            can={docCan}
          />
          <DeriveDialog
            open={Boolean(deriveIds)}
            onClose={() => setDeriveIds(null)}
            projectId={projectId}
            sources={deriveSources}
            currentDoc={doc}
            documents={documents}
            documentsLoading={documentsLoading}
            documentsError={documentsError}
            components={components}
            methods={methods}
            onDone={async () => {
              setChecked(new Set())
              await app.refresh?.()
              await load({ silent: true })
            }}
            onOpenTarget={(targetId, nodeId) => {
              setDeriveIds(null)
              onNavigate(
                'spec-document',
                `doc=${encodeURIComponent(targetId)}${nodeId ? `&node=${encodeURIComponent(nodeId)}` : ''}`,
              )
            }}
          />
          <VerifyingTestDialog
            open={Boolean(verifyReqId)}
            onClose={() => setVerifyReqId(null)}
            requirement={verifyReqId ? reqOf(verifyReqId) : null}
            sourceDocument={doc}
            onDone={() => load({ silent: true })}
            // Belgeye eklenen test, belgedeki maddesinde açılır (adımlar orada yazılır); değilse test
            // sayfasında (bu sayfanın panelinde düğümü olmayan test düzenlenemez).
            onOpenTest={(test, node) => {
              if (node)
                onNavigate(
                  'spec-document',
                  `doc=${encodeURIComponent(node.documentId)}&node=${encodeURIComponent(node.id)}`,
                )
              else
                onNavigate(
                  componentKeyOf('testcase', test.type),
                  `item=${encodeURIComponent(test.id)}`,
                )
            }}
          />
          <DuplicateDialog
            open={Boolean(dupNodeId)}
            onClose={() => setDupNodeId(null)}
            entityType={byId.get(dupNodeId)?.kind === 'testItem' ? 'testcase' : 'requirement'}
            rows={(() => {
              const n = dupNodeId ? byId.get(dupNodeId) : null
              const row =
                n?.kind === 'testItem'
                  ? testById.get(n.testCaseId)
                  : n
                    ? reqOf(n.requirementId)
                    : null
              return row ? [row] : []
            })()}
            onDone={() => load({ silent: true })}
          />
          <DocumentPickerDialog
            open={Boolean(transferNodeId)}
            title={t('spec.transfer.title')}
            subtitle={t('spec.transfer.sub')}
            confirmLabel={t('spec.transfer.confirm')}
            documents={documents.filter((d) => d.id !== docId && isListedType(d.type))}
            onClose={() => setTransferNodeId(null)}
            testId="transfer-picker"
            onConfirm={async (target) => {
              try {
                await transferNode(projectId, docId, transferNodeId, { targetDocumentId: target })
              } catch (err) {
                // 07-belge-onayi: başka belgeye taşıma yalnız belge yöneticisinin (403).
                if (removalHandled(err, () => setTransferNodeId(null))) return
                // K1-F3: onaylı belgeye / belgeden madde metni aktarılamaz.
                if (err?.code !== 'DOCUMENT_APPROVED') throw err
                setTransferNodeId(null)
                approvedNotice(err)
                void load({ silent: true })
                return
              }
              setTransferNodeId(null)
              select(null)
              invalidateSpecDocuments(projectId)
              emitNotice('spec.transfer.done', 'success')
              await load({ silent: true })
            }}
          />
          <ReasonModal
            open={Boolean(deleteTarget)}
            onClose={() => setDeleteTarget(null)}
            onConfirm={confirmDelete}
            title={t('spec.node.delete.title')}
            itemLabel={
              deleteTarget
                ? `${deleteTarget.number || deleteTarget.requirement?.text_id || deleteTarget.testCase?.text_id || t(`spec.kind.${deleteTarget.kind}`)}`
                : ''
            }
            warning={t('spec.node.delete.warning')}
            // Kayıt SİLİNMEZ (yalnız belgedeki yeri kalkar): varsayılan "kalıcı olarak siler" / "Sil" yanlış olur.
            hint={t('reason.hint')}
            confirmLabel={t('spec.node.delete.title')}
          />
          <ReasonModal
            open={Boolean(convertTarget)}
            onClose={() => setConvertTarget(null)}
            onConfirm={confirmConvert}
            title={t(`spec.node.convert.${convertTarget?.to || 'purge'}.title`)}
            itemLabel={convertTarget?.n?.requirement?.text_id || ''}
            warning={
              trashNode ? (
                <TrashItemImpact node={trashNode} app={app} blocker={trashBlocked} />
              ) : convertTarget?.n.kind === 'requirement' ? (
                t(`spec.node.convert.${convertTarget.to}.warning`)
              ) : undefined
            }
            tone={convertTarget?.to === 'purge' ? 'danger' : 'primary'}
            hint={t('reason.hint')}
            confirmDisabled={Boolean(trashBlocked)}
            confirmLabel={
              convertTarget ? t('spec.node.convert.' + convertTarget.to + '.title') : undefined
            }
          />
          <ReasonModal
            open={Boolean(breakTarget)}
            onClose={() => setBreakTarget(null)}
            tone="primary"
            title={t('spec.lock.break.title')}
            itemLabel={breakTarget ? lockOf(breakTarget)?.lock?.name : ''}
            hint={t('spec.lock.break.hint')}
            confirmLabel={t('spec.act.breakLock')}
            onConfirm={async (reason) => {
              const tg = lockTarget(breakTarget)
              await breakLock(projectId, tg.kind, tg.id, docId, reason)
              setBreakTarget(null)
              refreshLocks()
              emitNotice('spec.lock.broken', 'success')
            }}
          />
          <DocumentPropertiesDialog
            open={propsOpen}
            onClose={() => setPropsOpen(false)}
            projectId={projectId}
            doc={doc}
            members={personnel}
            managed={managed}
            onReopen={classic && canReopenDocument(doc) ? () => setReopenOpen(true) : undefined}
            onSaved={() => {
              setPropsOpen(false)
              invalidateSpecDocuments(projectId)
              load({ silent: true })
            }}
          />
          {!qdmsLocked && fullEdit && (
            <RequirementForm
              open
              editing={fullEdit.row}
              pageConfig={REQ_PAGES[componentKeyOf('requirement', fullEdit.row?.type)]}
              onClose={async () => {
                const id = fullEdit.nodeId
                await lockApi.release()
                finishEdit(id)
                load({ silent: true })
              }}
            />
          )}
          {sr.dialogs}
          {classic && sr.selectionBar}
        </GlossaryOccurrencesProvider>
      </DiscussionContext.Provider>
    </DocumentProviders>
  )
}
