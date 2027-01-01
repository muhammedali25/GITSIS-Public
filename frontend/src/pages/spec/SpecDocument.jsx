import Mark from '../../components/common/Mark.jsx'
import { sure } from '../../utils/motionTempo.js'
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
import { cloudAddress } from '../../utils/cloudDocument.js'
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
  IconComment,
  IconDoc,
  IconEdit,
  IconList,
  IconLock,
  IconPlus,
  IconUpload,
  IconTarget,
} from '../../components/common/Icons.jsx'
import ToolPanel from '../../components/shell/ToolPanel.jsx'
import ClassicOffice from '../../components/spec/ClassicOffice.jsx'
import DocumentAttachmentsPanel from '../../components/spec/DocumentAttachmentsPanel.jsx'
import { libraryAccept } from '../../services/fileIntentService.js'
import TrashItemImpact, {
  trashBlocker,
  trashErrorKey,
} from '../../components/spec/TrashItemImpact.jsx'
import Modal from '../../components/common/Modal.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import RequirementForm from '../../components/requirements/RequirementForm.jsx'
import SpecBlock from '../../components/spec/SpecBlock.jsx'
import SpecOutline, { OutlinePane } from '../../components/spec/SpecOutline.jsx'
import OutlineDrawer from '../../components/spec/OutlineDrawer.jsx'
import SpecActionToast from '../../components/spec/SpecActionToast.jsx'
import NodePanel from '../../components/spec/NodePanel.jsx'
import InsertDialog from '../../components/spec/InsertDialog.jsx'
import {
  tadDirectory,
  numberTadCases,
  nextTadNumber,
  tadCaseParent,
  tadOutline,
} from '../../components/spec/tadModel.js'
import DeriveDialog from '../../components/spec/DeriveDialog.jsx'
import DuplicateDialog from '../../components/common/DuplicateDialog.jsx'
import VerifyingTestDialog from '../../components/tests/VerifyingTestDialog.jsx'
import { verifyingTestTypeOf } from '../../utils/duplicate.js'
import SpecExportMenu from '../../components/spec/SpecExportMenu.jsx'
import usePdfOutput from '../../components/spec/usePdfOutput.js'
import ReportError from '../../components/spec/ReportError.jsx'
import { isPrintKey } from '../../components/spec/officePalette.js'
import BulkFieldModal from '../../components/common/BulkFieldModal.jsx'
import ChangeNoteField from '../../components/common/ChangeNoteField.jsx'
import { tdk28Groups } from '../../services/wordCoverService.js'
import { updateTargets } from '../../utils/importPlacement.js'
import { counted } from '../../utils/serverText.js'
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
import { canDownloadDocument, canLeadTransferOwnership } from '../../utils/documentOwnership.js'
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
import { expired, localStatus, nextVersionNote } from '../../components/qdms/localReview.js'
import DocumentNotice, { documentNotice } from '../../components/spec/DocumentNotice.jsx'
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
import ReferenceList, { referenceHeading } from '../../components/spec/writing/ReferenceList.jsx'
import DocumentTraceMatrix, {
  documentTracePlacement,
} from '../../components/spec/writing/DocumentTraceMatrix.jsx'
import DocumentAppendices, {
  appendixHeading,
} from '../../components/spec/writing/DocumentAppendices.jsx'
import { SectionQuality } from '../../components/spec/writing/SectionGuidance.jsx'
import DocumentChecks from '../../components/quality/DocumentChecks.jsx'
import { holdScroll, scrollWithin } from '../../components/spec/writing/writingModel.js'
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
  insertTypesFor,
  insertPlacement,
  baseKindOf,
  ancestorsOf,
  placementAllowsKind,
  moveLocal,
  orderedKinds,
  nextHeadingNumber,
  nodeIndicators,
  nodeTitleOf,
  outdentTarget,
  labelWidths,
  outlineOf,
  searchNodes,
  sectionLabelOf,
  sectionStats,
  swapTarget,
  traceUseOf,
  visibleNodes,
} from '../../components/spec/documentModel.js'
import { useEditLock } from '../../hooks/useEditLock.js'
import {
  breakLock,
  createNode,
  createTadCategory,
  deleteNode,
  convertNode,
  getDocumentCoverage,
  getSpecDocument,
  indentNode,
  moveNode,
  withNote,
  patchNode,
  outdentNode,
  promoteNode,
  restoreRemovedNodes,
  specErrorText,
  transferNode,
} from '../../services/specDocumentsService.js'
import { del, post } from '../../services/apiClient.js'
import { restoreNotes } from '../../utils/restoreNotes.js'
import { isBlankHtml } from '../../utils/richDom.js'
import { buildLinkIndex } from '../../utils/linkIndex.js'
import { useProjectAddress } from '../../context/ProjectAddress.jsx'
import { componentKeyOf } from '../../utils/permissions.js'
import { canManageItemLinks } from '../../utils/linkPermissions.js'
import { backParamOf, parseBackParam } from '../../utils/linkWorkbench.js'
import { otherDocumentSearch } from '../../utils/recordPlace.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import { getRecordWithPlacement } from '../../services/recordPlaceService.js'
import { REQ_PAGES } from '../../utils/constants.js'
import { emitNotice } from '../../utils/notify.js'
import {
  abbreviationHeadingId,
  WritingAbbreviations,
  WritingTermsProvider,
} from '../../components/spec/writing/WritingAbbreviations.jsx'
import BulkTextFormat from '../../components/rich/BulkTextFormat.jsx'
import { formatDate, formatDateTime } from '../../utils/format.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import BaselineChip from '../../components/baselines/BaselineChip.jsx'
import DocBaselinesPanel from '../../components/baselines/DocBaselinesPanel.jsx'
import { useDocBaselines } from '../../components/baselines/useDocBaselines.js'
import { getModel } from '../../utils/dataModelStore.js'
import { featuresOf, isListedType } from '../../utils/docTypeFeatures.js'
import { readDocView, writeDocView } from '../../utils/docTable.js'
import { MATRIX_PARAM_KEYS, matrixSearch, parseMatrixSearch } from '../../utils/matrixUrl.js'
import DocModeSwitch from '../../components/spec/DocModeSwitch.jsx'
import DocumentTitleBar, { DocumentTools } from '../../components/spec/DocumentTitleBar.jsx'
import DocumentHistory from '../../components/spec/history/DocumentHistory.jsx'
import SourceComparison from '../../components/spec/sourceCompare/SourceComparison.jsx'
import DocumentMiniMap from '../../components/spec/insights/DocumentMiniMap.jsx'
import BaselineReadiness, {
  ReadinessMark,
} from '../../components/spec/insights/BaselineReadiness.jsx'
import { ADD_KIND_ICONS, TOOL_ICONS } from '../../components/common/actionIcons.js'
import FirstStepHint, { firstItemBody } from '../../components/spec/FirstStepHint.jsx'
import SpecPrintView from '../../components/spec/SpecPrintView.jsx'

import {
  useWritingPresentation,
  WritingPresentation,
  WritingDirectory,
} from '../../components/spec/WritingPresentation.jsx'
import useDocReplace, { saveVersioned } from '../../components/spec/replace/useDocReplace.jsx'
import { REVIEW_SECTIONS, suggestionSource } from '../../components/qdms/localReview.js'
import { revertItem } from '../../services/docBaselineService.js'
import { suspectItemIds } from '../../utils/reviewState.js'
import useNotePolicy from '../../components/spec/writing/useNotePolicy.js'
import { AUTOSAVE_PREF } from '../../components/spec/writing/autosave.js'
import '../../styles/editor-plus.css'
import '../../components/spec/documentPage.css'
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
import { windowTitle } from '../../utils/uiHeading.js'

// Tablo kipi (Bağ matrisi) yalnız açıldığında yüklenir: Yaz kipi matrisin kodunu taşımaz.
const LinkMatrix = lazy(() => import('../../components/matrix/LinkMatrix.jsx'))
const SectionResources = lazy(() => import('../../components/spec/writing/SectionResources.jsx'))

export const CHUNK = 60
const PANEL_OVERLAY_BELOW = 1100
// B2-3: onaylı belgede değişmeyen anlatı düğümleri (sunucu NARRATIVE_NODE_KINDS ile aynı).
const NARRATIVE_KINDS = ['heading', 'text', 'clause']
// Yalnız görsel ya da tablo içeren blok boş değildir.
/** Düz metin HTML alanına yazılırken işaretler etikete dönüşmesin. */
const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const isEmptyText = (n) => n.kind === 'text' && isBlankHtml(n.body) && !n.childCount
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
// SpecContext'te kararli sarmalayiciyla sunulan islevler (bkz. ctxLatest).
const CTX_FN_KEYS = [
  'onGuideAction',
  'canInsertRelative',
  'headingNumber',
  'onInsertRelative',
  'onMoveText',
  'selectionOf',
  'onBulkFields',
  'onBulkRemove',
  'addTadCase',
  'addTadCategory',
  'onPanel',
  'canSuggest',
  'onSuggest',
  'canLink',
  'onAddLink',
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
// Dokümanları yönetenler başkasının dokümanının özelliklerini de açar (SpecDocuments ile aynı).
const DOCUMENT_MANAGERS = ['pm', 'project_technical_lead', 'yonetici']
// Toplu işte bu nedenler dokümanın kendisindendir: kalan maddeler de aynı nedenle olmaz.
const BULK_STOP_CODES = [
  'DOCUMENT_APPROVED',
  'QDMS_CONTENT_LOCKED',
  'DOCUMENT_MANAGER_REQUIRED',
  'REASON_REQUIRED',
  'CHANGE_NOTE_REQUIRED',
]
const BULK_NAMES = 5
// Dosya olarak yazılan dokümanda maddeler yoktur, Tablo kipi boş kalırdı.
const OFFICE_MODES = ['write', 'history']
// updateTargets nedeni -> doc.updateFromFile.* metni
const UPDATE_REASONS = { owner: 'owner', review: 'busy', approved: 'locked' }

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

/** Adresten Tablo ve Geçmiş kiplerinin anahtarlarını ve eski `methods` anahtarını çıkarır. */
function withoutTableParams(p) {
  const x = new URLSearchParams()
  for (const [k, v] of new URLSearchParams(p))
    if (!MATRIX_PARAM_KEYS.includes(k) && !['methods', 'compare', 'at'].includes(k)) x.append(k, v)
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
  const auth = useAuth()
  const { can, isProjectLead, currentUser } = auth
  const { t, lang } = useLang()
  // 5b: yaşam döngüsü durumu rozetleri — gereksinim ve test için ikişer toplu çağrı (blok başına istek yok).
  const wfReq = useWorkflowStates('requirement', { rev: workflowRev(requirements) })
  const wfTest = useWorkflowStates('testcase', { rev: workflowRev(testCases) })
  const shell = useShell()
  const { paused, search: frozenSearch, minimize, close, parallelEdit } = useDocumentWindow()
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
  const viewParam = params.get('view')
  const compareVersions = params.get('compare') === 'versions'
  const documentScope = JSON.stringify([projectId, docId])
  const [officeTools, setOfficeTools] = useState(null)
  const [tableTools, setTableTools] = useState(null)
  const [officeEditing, setOfficeEditing] = useState(false)
  // Süreç paneli açık Word'ü kapatmadan kaydedebilsin diye düzenleyicinin tutamacı.
  const officeRef = useRef(null)
  const [officeChanged, setOfficeChanged] = useState(false)
  const [officeReadEpoch, setOfficeReadEpoch] = useState(0)
  // Aramadan istenen süreç bölümü ve yeni sürüm açılınca düzenlemeye geçme isteği (documentScope).
  const [workflowSection, setWorkflowSection] = useState(null)
  const [editRequest, setEditRequest] = useState(null)
  // Bildirim ve e-posta bağlantısı süreç bölümünü adla açar. useSpecReview anahtarı adresten siler.
  const reviewParam = params.get('review')
  useEffect(() => {
    if (!paused && REVIEW_SECTIONS.has(reviewParam)) setWorkflowSection(reviewParam)
  }, [paused, reviewParam])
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
  const compactWriting = useMediaQuery('(max-width: 1360px)')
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
    truncated: documentsTruncated,
    error: documentsError,
    officeAvailable,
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
          const result = await getSpecDocument(projectId, docId)
          if (outdated()) return newer()
          // Insert and conflict recovery also open the freshly returned nodes directly.
          const data =
            result?.document?.purposeKey === 'tdk21'
              ? { ...result, nodes: numberTadCases(result.nodes || EMPTY) }
              : result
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
  // Doküman başka pencerede ya da başka biri tarafından ilerletildiyse süreç bilgisi de yeniden okunur:
  // başlık eski aşamada kalmaz.
  const processKey = doc
    ? JSON.stringify([
        docId,
        doc.status,
        doc.approvalRound,
        doc.approvalCompletedAt,
        doc.rights?.reasonRequired,
        doc.rights?.canEditContent,
        doc.rights?.qdmsManaged,
        doc.versionLabel,
        doc.versionState,
        doc.lastBaselineLabel,
      ])
    : null
  const seenProcess = useRef({ docId: null, key: null })
  const refreshWorkflow = workflow.refresh
  useEffect(() => {
    if (!processKey || paused) return
    const before = seenProcess.current
    seenProcess.current = { docId, key: processKey }
    if (before.docId !== docId || before.key === processKey) return
    void refreshWorkflow?.()
    invalidateSpecDocuments(projectId)
  }, [processKey, docId, projectId, paused, refreshWorkflow])
  // Süreç başka yerde ilerlediyse sürüm ve haklar da yeniden okunur.
  const stageKey = workflow.data?.managed
    ? JSON.stringify([workflow.data.stage, workflow.data.revision])
    : null
  const seenStage = useRef({ docId: null, key: null })
  useEffect(() => {
    if (!stageKey || paused) return
    const before = seenStage.current
    seenStage.current = { docId, key: stageKey }
    if (before.docId === docId && before.key !== stageKey) void load({ silent: true })
  }, [stageKey, docId, paused, load])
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
  // Doküman bir kez gözden geçirmeye gönderildiyse değişiklikler gerekçe ister. Kural sunucudadır,
  // yanıtta alan yoksa eldeki durumdan çıkarılır.
  const reviewSubmitted = Boolean(
    doc?.rights?.reasonRequired ??
    (doc?.status === 'approved' ||
      doc?.approvalCompletedAt ||
      doc?.approvalRound ||
      workflow.data?.round > 0 ||
      (workflow.data?.managed &&
        !workflow.data.local &&
        workflow.data.stage &&
        workflow.data.stage !== 'draft')),
  )
  const leadTransfer =
    classic && !docWfData?.editBlocked && canLeadTransferOwnership(doc, projectId, auth)
  const managesDocuments =
    auth.projectAccess?.projectId === projectId &&
    DOCUMENT_MANAGERS.includes(auth.projectAccess.roleKey)
  const canOpenProperties = docGrant || leadTransfer || Boolean(doc && managesDocuments)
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
  // Word belgesinde sahip süreç sürerken de yazma kipinin adını görür, başkası yalnız okur.
  const modeReads = qdmsLocked && (!officeLayout || !ownsDocument)
  const canPrint = canDownloadDocument(doc, projectId, auth)
  const pdf = usePdfOutput({
    projectId,
    doc,
    officeAvailable,
    onPrint: state.data?.nodes?.length
      ? () => {
          setMoreOpen(false)
          setPrinting(true)
        }
      : undefined,
  })
  const canManage = docCan('manage_documents') && !wfLocksDoc && !officeLayout
  // 07-belge-onayi: belge yöneticisi (sahip / yürütücü). Haklar gelmiyorsa (eski sunucu) bugünkü gibi.
  const docRights = doc?.rights || null
  const docManager = docRights
    ? Boolean(docRights.isManager || docRights.canManagePermissions) && !docRights.editsPending
    : true

  // --- Belge baseline'ları (Aşama 5a): çip belge okumasından, liste panel açılınca yüklenir ----
  const [baselinesOpen, setBaselinesOpen] = useState(() => params.get('panel') === 'baselines')
  const historyVersions =
    inspectionMode === 'history' &&
    (inspection.tab ? inspection.tab === 'versions' : compareVersions)
  const [historyBaselines, setHistoryBaselines] = useState(() => !compareVersions)
  const baselineApi = useDocBaselines(projectId, docId, {
    includeSafety: true,
    enabled: inspectionMode === 'history' ? historyVersions && historyBaselines : baselinesOpen,
  })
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
      setState((s) => {
        if (s.scope !== documentScope || !s.data) return s
        const moved = s.data.document?.purposeKey === 'tdk21' ? numberTadCases(next) : next
        return { ...s, data: { ...s.data, nodes: moved } }
      }),
    [documentScope],
  )
  const byId = useMemo(() => indexById(nodes), [nodes])
  const tad = useMemo(() => tadOutline(doc, byId), [doc, byId])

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
  // Eksik bağ çiplerinin hangi yönlerde yazılacağı.
  const traceUse = useMemo(
    () => traceUseOf(nodes, linkIndex, doc?.linkedReferences),
    [nodes, linkIndex, doc?.linkedReferences],
  )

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
  // Seçim paneli açmaz. Yalnız `?item=` (başka sayfadan) ve `?run=` ile gelen bağ açık başlatır.
  // Yenilemede adres `node` ve `item` taşır, panel kapalı gelir.
  const [panelDismissed, setPanelDismissed] = useState(
    () => !(itemParam && !nodeParam) && !params.has('run'),
  )
  // Açık dokümana gelen koşum bağı da paneli açar.
  const runParam = params.get('run')
  const shownRun = useRef(runParam)
  useEffect(() => {
    if (runParam && shownRun.current !== runParam) setPanelDismissed(false)
    shownRun.current = runParam
  }, [runParam])
  const [commentRequest, setCommentRequest] = useState(null)
  // Madde panelinin açık sekmesi. Madde değişince korunur.
  const [itemTab, setItemTab] = useState('comments')
  // Bir kez kullanılan istekler: menüden metin önerisi, eksik çipinden bağlantı ekleme.
  const [suggestRequest, setSuggestRequest] = useState(null)
  const [linkRequest, setLinkRequest] = useState(null)
  // Değişiklikler panelini kapatan işlev (kanca aşağıda kurulur): bir kaydı / bloğu açıkça açmak
  // (`opts.open`: menüden yorum / bağlantı / geçmiş, bağ, tablo satırı) Değişiklikler panelinin
  // yerine o paneli gösterir. Bloğa tıklama, klavyeyle gezinme ve değişikliğe atlama değiştirmez.
  const closeChangesPanelRef = useRef(null)
  const initialScroll = useRef(null)
  const clickAnchor = useRef(null)
  const selectionIntent = useRef(0)
  const [pendingScroll, setPendingScroll] = useState(null)
  const [flashId, setFlashId] = useState(null) // gidilen blok kısaca parlar
  const stopHold = useRef(() => {})
  useEffect(() => () => stopHold.current(), [])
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
        const sameRow = !opts.open && !phone && el?.getAttribute('aria-selected') === 'true'
        // Hareketin ara konumu panelin oluşturduğu yerleşim farkı değildir.
        clickAnchor.current =
          el && !sameRow && !el.classList.contains('spec-insert-current')
            ? { el, id: nodeId, top: el.getBoundingClientRect().top }
            : null
      } else clickAnchor.current = null
      // Panel yalnız açıkça istenince açılır (`open`) ya da bağla gelinince (`fromLink`). Başka
      // seçimde nasılsa öyle kalır. Dar ekranda açık panel yeni eklenen satırı örtmesin.
      const covered =
        opts?.inserted && window.matchMedia?.(`(max-width: ${PANEL_OVERLAY_BELOW - 1}px)`)?.matches
      if (opts?.dismissPanel || covered) setPanelDismissed(true)
      else if (opts?.open || opts?.fromLink) setPanelDismissed(false)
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
    if (paused || viewParam === 'history' || nodeParam || !itemParam) {
      resolvedItem.current = null
      return
    }
    if (state.status !== 'ready' || resolvedItem.current === itemParam) return
    const n = nodes.find((x) => x.requirementId === itemParam || x.testCaseId === itemParam)
    if (!n) return
    resolvedItem.current = itemParam
    select(n.id, { fromLink: true })
  }, [state.status, itemParam, nodeParam, nodes, select, paused, viewParam])

  // --- Kipler: Yaz / Tablo / Geçmiş (V6, S10) -------------------------------------------
  //  Adres sözleşmesi: spec-document?doc=<id>&view=table[&preset=][&gap=][&scope=descendants].
  //  Tablo = Bağ matrisi bu belgeye kapsamlı; varsayılan hazır görünüm ve kapsam belge tipinin
  //  verisinden (featuresOf(type).tableView: müşteri -> tidm, TDAP -> methods + proje kapsamı,
  //  diğerleri -> document). Varsayılana eşit değerler adrese yazılmaz. Eski `?methods=1`
  //  (V diyagramı "yöntem seç") = Tablo + `gap=noMethod`. Kullanıcı + belge başına son kip
  //  (Yaz / Tablo) hatırlanır; adres açıkça bir kip, düğüm ya da öğe veriyorsa tercih ezilir.
  const searchKey = params.toString()
  const docFeatures = useMemo(() => featuresOf(doc?.type), [doc?.type])
  const tracePlacement = useMemo(
    () =>
      documentTracePlacement(
        doc,
        nodes,
        docFeatures.wordTable,
        app.loadedProjectId === projectId ? linkIndex : undefined,
      ),
    [doc, nodes, docFeatures.wordTable, app.loadedProjectId, projectId, linkIndex],
  )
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
  // Yöntem tablosunun proje varsayılanı, belgeden seçilen TİDM'ye taşınmasın.
  const tableScopeFor = useCallback(
    (preset) =>
      preset === 'tidm' && preset !== tableDefaults.preset ? 'document' : tableDefaults.scope,
    [tableDefaults],
  )
  const tableStateFrom = useCallback(
    (search) => {
      const parsed = parseMatrixSearch(search)
      return {
        ...parsed,
        view: null,
        docs: docId ? [docId] : [],
        preset: parsed.preset || tableDefaults.preset,
        scope: parsed.scope || tableScopeFor(parsed.preset),
      }
    },
    [docId, tableDefaults, tableScopeFor],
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
        scope: st.scope && st.scope !== tableScopeFor(st.preset) ? st.scope : null,
      }),
    [tableDefaults, tableScopeFor],
  )
  // Tablodan çıkınca son Tablo durumu (sütunlar, eksikler) belge kapsamı için saklanır: geri dönüşte
  // aynı sütunlar kullanılır.
  const lastTableRef = useRef(null)
  const lastTableSearch = () =>
    lastTableRef.current?.scope === documentScope ? lastTableRef.current.search : null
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
      movedTimer.current = setTimeout(() => setMovedMark(null), sure(1300))
    },
    [nodes],
  )
  useEffect(() => {
    if (pinnedAt >= renderCount) setRenderCount(pinnedAt + CHUNK)
  }, [pinnedAt, renderCount])

  // Şüpheli bağın iki ucu da işaretlenir. Çipler, bölüm sayıları ve süzgeç aynı kümeyi okur.
  // Kayıtlar henüz gelmediyse küme verilmez, düğümün kendi sayısı geçerli kalır.
  const suspectIds = useMemo(() => {
    if (!reqById.size && !testById.size) return undefined
    const terms = new Set((app.glossary || []).map((x) => x.id))
    return suspectItemIds(links, (id) => reqById.has(id) || testById.has(id) || terms.has(id))
  }, [links, reqById, testById, app.glossary])
  // Süreç panelindeki "Değişenler" ile aynı maddeler. Göstergeler ve işaretler bunları da sayar.
  const reviewChangedIds = useMemo(() => {
    const data = workflow.data
    if (!managed || !data?.local || !data.visible || !doc || data.stage === 'published')
      return undefined
    const { changes: rows } = localStatus(data, doc, false, currentUser?.id)
    const ids = (rows || []).map((row) => row.id).filter((id) => byId.has(id))
    return ids.length ? new Set(ids) : undefined
  }, [managed, workflow.data, doc, byId, currentUser?.id])
  const [query, setQuery] = useState('')
  const [indicator, setIndicator] = useState(null)
  // "Değişenler" bağlantısı pencere açmaz, değişen maddeleri metnin içinde gösterir. Metin
  // gösterilemiyorsa ya da değişen madde yoksa süreç panelindeki bölüm açılır.
  const changesInText =
    workflowSection === 'changes' &&
    !officeLayout &&
    !spreadsheet &&
    viewParam !== 'table' &&
    inspectionMode === 'live' &&
    Boolean(reviewChangedIds)
  const showFirstChange = useRef(false)
  useEffect(() => {
    if (!changesInText || paused) return
    showFirstChange.current = true
    setWorkflowSection(null)
    setQuery('')
    setIndicator('changed')
  }, [changesInText, paused])
  const [hitIndex, setHitIndex] = useState(0)
  const hitSet = useMemo(() => {
    if (indicator) {
      const s = new Set()
      for (const n of nodes) {
        const ind = nodeIndicators(n, n.requirementId ? reqOf(n.requirementId) : null, {
          suspectIds,
          changedIds: reviewChangedIds,
        })
        if (ind[indicator] || (indicator === 'changed' && ind.removed)) s.add(n.id)
      }
      return s
    }
    return searchNodes(nodes, query)
  }, [nodes, query, indicator, reqOf, suspectIds, reviewChangedIds])
  const hitList = useMemo(
    () => (hitSet ? nodes.filter((n) => hitSet.has(n.id)).map((n) => n.id) : EMPTY),
    [hitSet, nodes],
  )
  useEffect(() => setHitIndex(0), [query, indicator])

  const canReadRuns = useCallback(
    (row) => Boolean(row?.type && !row.deletedAt && can('read', componentKeyOf('test', row.type))),
    [can],
  )
  const directory = useMemo(
    () => (tad ? tadDirectory(nodes, lang, (n) => canReadRuns(testById.get(n.testCaseId))) : null),
    [tad, nodes, lang, canReadRuns, testById],
  )
  const outline = useMemo(() => outlineOf(directory?.rows ?? nodes), [directory, nodes])
  const columnWidths = useMemo(() => labelWidths(nodes), [nodes])
  const stats = useMemo(
    () => sectionStats(nodes, reqOf, { suspectIds, changedIds: reviewChangedIds }),
    [nodes, reqOf, suspectIds, reviewChangedIds],
  )
  const docStats = useMemo(
    () => documentStats(nodes, reqOf, { suspectIds, changedIds: reviewChangedIds }),
    [nodes, reqOf, suspectIds, reviewChangedIds],
  )

  // A short final section cannot always reach the top of the viewport.
  // Keep an explicit heading jump until the user scrolls away, even when
  // several headings share the same scroll position.
  const [activeHeading, setActiveHeading] = useState(null)
  const headingJump = useRef(null)
  const spyRaf = useRef(0)
  const onScroll = useCallback(() => {
    cancelAnimationFrame(spyRaf.current)
    spyRaf.current = requestAnimationFrame(() => {
      const c = scrollRef.current
      if (!c || !c.clientHeight) return
      const bounds = c.getBoundingClientRect()
      const jump = headingJump.current
      const target = jump && document.getElementById(jump.id)
      if (
        target?.dataset.headingId &&
        c.contains(target) &&
        Math.abs(c.scrollTop - jump.position) < 1
      ) {
        const rect = target.getBoundingClientRect()
        if (rect.bottom > bounds.top && rect.top < bounds.bottom) {
          setActiveHeading(target.dataset.headingId)
          return
        }
      }
      headingJump.current = null
      const atEnd =
        !remaining && c.scrollTop > 0 && c.scrollHeight - c.clientHeight - c.scrollTop <= 1
      const headings = c.querySelectorAll('[data-heading-id]')
      let active = atEnd ? headings[headings.length - 1]?.dataset.headingId : null
      if (!atEnd) {
        for (const el of headings) {
          const top = el.getBoundingClientRect().top
          if (top > bounds.top + 90) break
          active = el.dataset.headingId
        }
      }
      setActiveHeading(active || null)
    })
  }, [remaining])
  useLayoutEffect(() => {
    if (paused || inspectionMode !== 'live' || tableMode || officeLayout) return
    onScroll()
    return () => cancelAnimationFrame(spyRaf.current)
  }, [onScroll, rendered, paused, inspectionMode, tableMode, officeLayout, density])

  // Atlama: hedef çizilmemişse çizim sayısı artırılır, sonra kaydırılır.
  const jumpTo = useCallback(
    (id, block = 'start', focus = false, anchor = null) => {
      const idx = visible.findIndex((n) => n.id === id)
      if (idx < 0) return
      if (idx >= renderCount) setRenderCount(idx + CHUNK)
      setPendingScroll({ id: anchor ?? id, block, focus })
    },
    [visible, renderCount],
  )
  useEffect(() => {
    if (!pendingScroll || paused || inspectionMode !== 'live' || tableMode) return
    const el = document.getElementById(`spec-node-${pendingScroll.id}`)
    if (el) {
      if (scrollRef.current) {
        const box = scrollRef.current
        const mark = () => {
          headingJump.current = el.dataset.headingId ? { id: el.id, position: box.scrollTop } : null
          onScroll()
        }
        scrollWithin(box, el, pendingScroll.block)
        mark()
        stopHold.current()
        stopHold.current = holdScroll(box, el, pendingScroll.block, mark)
      } else el.scrollIntoView?.({ block: pendingScroll.block, behavior: 'auto' })
      if (pendingScroll.focus) el.focus({ preventScroll: true })
      setPendingScroll(null)
    }
  }, [pendingScroll, rendered, paused, inspectionMode, tableMode, onScroll])

  // Adreste ?node= varsa (paylaşılan bağ, türetmeden "hedef belgeyi aç") ilk açılışta oraya kaydır.
  useEffect(() => {
    const key = `${docId}:${nodeParam}`
    if (
      paused ||
      inspectionMode !== 'live' ||
      tableMode ||
      state.status !== 'ready' ||
      !nodeParam ||
      initialScroll.current === key
    )
      return
    if (!byId.has(nodeParam)) return
    initialScroll.current = key
    jumpTo(nodeParam, 'nearest')
    setFlashId(nodeParam) // bağla gelindi (arama, bildirim, bulgu)
  }, [state.status, docId, nodeParam, byId, jumpTo, paused, inspectionMode, tableMode])

  const stepHit = useCallback(
    (delta) => {
      if (!hitList.length) return
      const i = (hitIndex + delta + hitList.length) % hitList.length
      setHitIndex(i)
      jumpTo(hitList[i], 'center')
    },
    [hitList, hitIndex, jumpTo],
  )
  // Bağlantıyla gelen kişi ilk değişen maddeyi görür. Göstergeye basmak yeri değiştirmez.
  useEffect(() => {
    if (!showFirstChange.current || indicator !== 'changed' || !hitList.length) return
    showFirstChange.current = false
    jumpTo(hitList[0], 'center')
  }, [indicator, hitList, jumpTo])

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
  // { scope, ids, parent, before, note, busy }: başlık altına taşınacak maddeler
  const [textMove, setTextMove] = useState(null)
  const [bulkFields, setBulkFields] = useState(null) // alanı değişecek düğüm kimlikleri
  const [bulkRemove, setBulkRemove] = useState(null) // kaldırılacak düğüm kimlikleri
  const [reportFor, setReportFor] = useState(null) // { nodeId }: "Hata bildir" penceresi
  const [insertDlg, setInsertDlg] = useState(null) // { mode, placement }
  const [transferNodeId, setTransferNodeId] = useState(null)
  const [deleteTarget, setDeleteTargetState] = useState(null)
  // Gereksinimde kişi seçer: 'unfile' yalnız bu dokümandan çıkarır, 'trash' maddeyi çöp kutusuna taşır.
  const [deleteMode, setDeleteMode] = useState('unfile')
  // Sunucu bu arada gerekçe istediyse alan açılır.
  const [deleteReasonAsked, setDeleteReasonAsked] = useState(false)
  const setDeleteTarget = useCallback((n) => {
    setDeleteMode('unfile')
    setDeleteReasonAsked(false)
    setDeleteTargetState(n)
  }, [])
  // Maddeler silinmez, metin çöp kutusuna gider: pencere kaldırılacak içeriği buna göre anlatır.
  const deleteWarning = useMemo(() => {
    if (!deleteTarget) return ''
    const isItem = (n) => n.kind === 'requirement' || n.kind === 'testItem'
    const under = nodes.filter((n) => ancestorsOf(byId, n.id).includes(deleteTarget.id))
    const items = under.filter(isItem).length
    // Gereksinimde ne olacağını pencerenin seçenekleri söyler.
    if (deleteTarget.kind === 'requirement' && docManager)
      return items ? t('spec.node.delete.warningItems', { n: items }) : ''
    const main = isItem(deleteTarget)
      ? t('spec.node.delete.warning')
      : under.length
        ? t('spec.node.delete.warningText', { n: under.length })
        : t('spec.node.delete.warningBlock')
    return items ? `${main} ${t('spec.node.delete.warningItems', { n: items })}` : main
  }, [deleteTarget, nodes, byId, t, docManager])
  const [convertTarget, setConvertTarget] = useState(null) // { n, to }
  const deleteChoice = deleteTarget?.kind === 'requirement' && docManager
  const trashing = deleteChoice && deleteMode === 'trash'
  // Çöp kutusuna taşımak maddenin türünde silme izni ister (sunucu convert ucu).
  const mayTrash =
    deleteChoice && can('delete', componentKeyOf('requirement', deleteTarget.requirement?.type))
  const trashBlocked = trashing ? trashBlocker(deleteTarget, nodes, requirements) : null
  // Kişinin hiç gönderilmemiş kendi taslağında neden sorulmaz. Bilgi yoksa (eski sunucu) sorulur.
  const deleteNeedsReason = deleteReasonAsked || docRights?.removalReasonRequired !== false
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
      // Gerekçe penceresini kapatan kişiye ayrıca hata gösterilmez.
      if (err?.cancelled) return undefined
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
        const fresh = await load({ silent: true })
        return fresh?.nodes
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
      if (action === 'delete') {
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

  // Bu pencerenin geri alma yığını: taşıma { nodeId, back }, kaldırma { archiveId } ya da { again },
  // çöpe taşıma { trash }, kayıt { revert: [{ kind, id, from, to }], note }. Metin tutulmaz.
  const moves = useRef([])
  const moving = useRef(false)
  const undoMove = useRef(null)
  useEffect(() => {
    moves.current = []
    setActionToast(null)
  }, [documentScope, canManage, narrativeLocked])
  const dropUndo = (entry) => {
    const i = moves.current.indexOf(entry)
    if (i >= 0) moves.current.splice(i, 1)
  }
  /** Geri alınabilir işi yığına koyar. `notice` verilirse tek bildirimde Geri al ile söylenir. */
  const pushUndo = useCallback((entry, notice) => {
    moves.current.push(entry)
    if (moves.current.length > 50) moves.current.shift()
    if (notice)
      setActionToast({
        id: Date.now(),
        ...notice,
        entry,
        undo: () => undoMove.current(entry),
      })
  }, [])
  // Unrelated structural edits invalidate the previous anchors. Yalnız taşımalar yere bağlıdır.
  const previousLayout = useRef(nodes)
  useEffect(() => {
    const previous = previousLayout.current
    previousLayout.current = nodes
    if (moving.current || !moves.current.length || previous === nodes) return
    if (
      nodes.length !== previous.length ||
      nodes.some(
        (n, i) =>
          n.id !== previous[i].id ||
          n.parentNodeId !== previous[i].parentNodeId ||
          n.kind !== previous[i].kind,
      )
    ) {
      moves.current = moves.current.filter((e) => !e.nodeId)
      setActionToast((a) => (a?.entry && moves.current.includes(a.entry) ? a : null))
    }
  }, [nodes])
  const runMove = useCallback(
    async (nodeId, target, request, undoEntry) => {
      if (!target || moving.current || !canManage) return false
      const node = byId.get(nodeId)
      if (!node || narrativeBlocked(node, 'move')) return false
      const parentNodeId = node.parentNodeId ?? null
      const siblings = nodes.filter((n) => (n.parentNodeId ?? null) === parentNodeId)
      const i = siblings.findIndex((n) => n.id === nodeId)
      const back = { parentNodeId }
      if (siblings[i - 1]) back.afterNodeId = siblings[i - 1].id
      else if (siblings[i + 1]) back.beforeNodeId = siblings[i + 1].id
      else back.position = 'first'
      const history = moves.current
      const local = moveLocal(nodes, nodeId, target)
      if (local === nodes) return false
      moving.current = true
      if (target.parentNodeId && byId.get(nodeId)?.kind === 'text') {
        const reveal = new Set([target.parentNodeId, ...ancestorsOf(byId, target.parentNodeId)])
        setCollapsed((prev) => new Set([...prev].filter((id) => !reveal.has(id))))
      }
      markMoved(nodeId)
      try {
        const fresh = await optimistic(
          local,
          request ??
            (() =>
              undoEntry
                ? moveNode(
                    projectId,
                    docId,
                    nodeId,
                    target,
                    withNote(t('spec.toast.undoMoveReason')),
                  )
                : moveNode(projectId, docId, nodeId, target)),
        )
        if (!fresh || moves.current !== history) return false
        previousLayout.current = fresh
        if (undoEntry) {
          dropUndo(undoEntry)
          setActionToast({ id: Date.now(), text: t('spec.toast.undone') })
        } else pushUndo({ nodeId, back }, { text: t('spec.toast.moved') })
        return true
      } finally {
        moving.current = false
      }
    },
    [
      nodes,
      optimistic,
      projectId,
      docId,
      markMoved,
      byId,
      canManage,
      narrativeBlocked,
      t,
      pushUndo,
    ],
  )
  // Kaldırılan bölüm: Geri al ile çöp kutusu aynı uca gider.
  const undoRemoval = async (entry) => {
    const history = moves.current
    moving.current = true
    try {
      const out = await restoreRemovedNodes(projectId, entry.archiveId, t('spec.toast.undoReason'))
      invalidateSpecDocuments(projectId)
      const fresh = await load({ silent: true })
      app.refresh?.()
      if (moves.current !== history) return
      dropUndo(entry)
      if (fresh) previousLayout.current = fresh.nodes || EMPTY
      const back = fresh?.nodes?.find((n) => n.id === out?.id)
      if (back) select(back.id, { itemId: back.requirementId || back.testCaseId })
      setActionToast({
        id: Date.now(),
        text: [t('spec.toast.undone'), ...restoreNotes(out, t)].join(' '),
      })
    } catch (err) {
      if (err?.code === 'TRASH_NOT_FOUND') {
        dropUndo(entry)
        setActionToast(null)
        emitNotice('toast.raw', 'error', { text: t('trashPlus.missing') })
        void load({ silent: true })
      } else if (err?.code === 'TRASH_CONFLICT')
        emitNotice('toast.raw', 'error', { text: t('trashPlus.conflict') })
      else fail(err)
    } finally {
      moving.current = false
    }
  }
  // Çöp kutusuna taşınan madde: Çöp Kutusu ekranıyla aynı uç, madde eski yerine döner.
  const undoTrash = async (entry) => {
    moving.current = true
    try {
      const out = await post(
        `/projects/${projectId}/trash/requirement/${encodeURIComponent(entry.trash)}/restore`,
        { reason: t('spec.toast.undoReason') },
        { ownNote: true },
      )
      dropUndo(entry)
      invalidateSpecDocuments(projectId)
      const fresh = await load({ silent: true })
      app.refresh?.()
      if (documentScopeRef.current !== documentScope) return
      if (fresh) previousLayout.current = fresh.nodes || EMPTY
      const back = fresh?.nodes?.find((n) => n.requirementId === entry.trash)
      if (back) select(back.id, { itemId: entry.trash })
      const partial = out?.skippedLinks?.length || out?.skippedParents?.length
      setActionToast({
        id: Date.now(),
        text: [
          back ? t('spec.toast.undone') : t('trash.restoredUnfiled', { code: entry.code }),
          partial && t('trashPlus.linksSkipped'),
        ]
          .filter(Boolean)
          .join(' '),
      })
    } catch (err) {
      if (err?.status === 403) {
        dropUndo(entry)
        setActionToast(null)
        emitNotice('toast.raw', 'error', { text: t('spec.toast.restoreDenied') })
      } else fail(err)
    } finally {
      moving.current = false
    }
  }
  /**
   * Kaydı geri alır: önceki sürüm yeni bir sürüm olarak yazılır, geçmiş silinmez. Arada başkası
   * değiştirdiyse o madde olduğu gibi kalır ve söylenir. Toplu işte her madde ayrı denenir.
   */
  const undoSave = async (entry) => {
    const items = entry.revert.map((item) => ({
      item,
      node: nodes.find((n) =>
        item.kind === 'documentNode'
          ? n.id === item.id
          : (item.kind === 'requirement' ? n.requirementId : n.testCaseId) === item.id,
      ),
    }))
    const editor = writingRef.current
    if (items.some((x) => x.node && x.node.id === editor?.editingId)) {
      const released = editor.releaseForOther()
      if (released === false) return
      await released
    }
    const reason = entry.note
      ? t('spec.toast.undoEditNote', { note: entry.note }).slice(0, 500)
      : t('spec.toast.undoEditReason')
    const history = moves.current
    let done = 0
    let refused = null
    const left = []
    moving.current = true
    try {
      for (const { item, node } of items) {
        if (left.length || !node || !canEditNode(node)) {
          if (left.length) left.push(item)
          else refused ??= { code: 'VERSION_CONFLICT' }
          continue
        }
        try {
          const res = await revertItem(
            projectId,
            item.kind,
            item.id,
            { toVersion: item.from, expectedVersion: item.to, reason },
            docId,
          )
          done += 1
          // Aynı maddenin daha eski kaydı artık bu yeni sürümden geri alınır.
          for (const other of history)
            for (const row of other.revert || [])
              if (row !== item && row.id === item.id && row.to === item.from) row.to = res.version
        } catch (err) {
          if (err?.code === 'NO_CHANGE') done += 1
          else if (!err?.status) left.push(item)
          else refused ??= err
        }
      }
      if (left.length) entry.revert = left
      else dropUndo(entry)
      invalidateSpecDocuments(projectId)
      const fresh = await load({ silent: true })
      app.refresh?.()
      if (documentScopeRef.current !== documentScope) return
      if (fresh) previousLayout.current = fresh.nodes || EMPTY
    } finally {
      moving.current = false
    }
    const total = items.length
    if (left.length)
      return setActionToast({
        id: Date.now(),
        text: t('spec.toast.undoOffline', { n: done, m: total - done }),
        entry,
        undo: () => undoMove.current(entry),
      })
    if (total > 1 && done)
      return setActionToast({
        id: Date.now(),
        text:
          done === total
            ? t('ep.replace.undone', { n: done })
            : t('ep.replace.undonePartly', { n: done, m: total - done }),
      })
    if (done) return setActionToast({ id: Date.now(), text: t('spec.toast.undone') })
    setActionToast(null)
    const moved = [
      'VERSION_CONFLICT',
      'CHANGE_REQUEST_REQUIRED',
      'CHANGE_NOTE_REQUIRED',
      'NOT_FOUND',
    ].includes(refused?.code)
    emitNotice('toast.raw', 'error', {
      text: moved ? t('spec.toast.undoStale') : specErrorText(refused, t),
      // Bilinen kod verilirse bildirim kendi genel cümlesini yazar, bu yüzden verilmez.
      code: moved ? undefined : refused?.code,
    })
  }
  undoMove.current = (entry) => {
    if (!entry || moving.current || paused || !moves.current.includes(entry)) return
    if (entry.revert) return undoSave(entry)
    // Yapı işleri sırayla geri alınır, araya giren kayıtlar sırayı bozmaz.
    if (!canManage || moves.current.filter((e) => !e.revert).at(-1) !== entry) return
    if (entry.trash) return undoTrash(entry)
    if (entry.again) return entry.again(entry)
    if (entry.archiveId) return undoRemoval(entry)
    const { nodeId, back } = entry
    const anchor = back.beforeNodeId || back.afterNodeId
    const lock = lockOf(byId.get(nodeId))
    if (lock && !lock.mine) return emitNotice('toast.raw', 'error', { text: t('tbl.lockedAction') })
    if (
      (back.parentNodeId && !byId.has(back.parentNodeId)) ||
      (anchor &&
        (!byId.has(anchor) || (byId.get(anchor).parentNodeId ?? null) !== back.parentNodeId)) ||
      !canMoveUnder(nodes, nodeId, back.parentNodeId).ok
    ) {
      moves.current = moves.current.filter((e) => !e.nodeId)
      setActionToast(null)
      return emitNotice('toast.raw', 'error', {
        text:
          lang === 'en'
            ? 'The original position has changed.'
            : 'Önceki konum değiştiği için taşıma geri alınamadı.',
      })
    }
    return runMove(nodeId, back, undefined, entry)
  }
  // Tür değişimi (metin -> gereksinim) aşağıdaki onPromote'u çağırır.
  const promoteRef = useRef(null)
  const deleteDirectRef = useRef(null)

  const patchNarrativeKind = useCallback(
    async (n, to, changeNote) => {
      try {
        await patchNode(projectId, docId, n.id, {
          kind: to,
          expectedVersion: n.version,
          ...(changeNote ? { changeNote } : {}),
        })
      } catch (err) {
        if (err?.cancelled) return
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
        return runMove(nodeId, tgt, () => indentNode(projectId, docId, nodeId))
      }
      if (action === 'outdent') {
        const tgt = outdentTarget(nodes, nodeId)
        if (!tgt) return emitNotice('toast.raw', 'error', { text: t('spec.err.CANNOT_OUTDENT') })
        return runMove(nodeId, tgt, () => outdentNode(projectId, docId, nodeId))
      }
      if (action === 'up' || action === 'down') {
        const tgt = swapTarget(nodes, nodeId, action === 'up' ? -1 : 1)
        if (!tgt) return
        return runMove(nodeId, tgt)
      }
      // Başka dokümana taşıma yalnız doküman yöneticisinindir (menüde de yoktur).
      if (action === 'transfer' && !docManager)
        return emitNotice('toast.raw', 'error', {
          text: changeErrorText({ code: 'DOCUMENT_MANAGER_REQUIRED' }, t),
        })
      if (action === 'transfer') return setTransferNodeId(nodeId)
      // Boş metin Delete tuşundaki gibi sorulmadan kalkar.
      if (action === 'delete')
        return isEmptyText(n) ? deleteDirectRef.current(n) : setDeleteTarget(n)
      // Tür değişimi ("Türünü değiştir › …"): gereksinim -> metin / başlık gerekçeyle dönüştürülür,
      // metin -> gereksinim yükseltilir.
      const kindTo = action.startsWith('kind:') ? action.slice(5) : null
      if (
        (n.kind === 'heading' && kindTo === 'text') ||
        (n.kind === 'text' && kindTo === 'heading')
      ) {
        if (n.kind === 'text' && isBlankHtml(n.body))
          return emitNotice('toast.raw', 'error', { text: t('spec.err.headingEmpty') })
        return patchNarrativeKind(n, kindTo)
      }
      if (kindTo === 'requirement') return promoteRef.current?.(nodeId)
      if (kindTo && n.kind === 'requirement' && (kindTo === 'text' || kindTo === 'heading'))
        return setConvertTarget({ n, to: kindTo })
      if (action === 'toText' || action === 'toHeading')
        return setConvertTarget({ n, to: action === 'toText' ? 'text' : 'heading' })
    },
    [
      canManage,
      byId,
      nodes,
      projectId,
      docId,
      runMove,
      patchNarrativeKind,
      t,
      narrativeBlocked,
      approvedNotice,
      docManager,
      setDeleteTarget,
    ],
  )

  /** Bloğun silme penceresinde ve bildirimde görünen adı. */
  const blockName = (n) => {
    const item = n.requirement || n.testCase
    const name = item ? [item.text_id, item.title].filter(Boolean).join(' ') : nodeTitleOf(n).trim()
    return name || t(`spec.kind.${n.kind}`)
  }

  /** U8 + U7: kaldırılan madde Belgesiz maddeler'e gider; bildirim yeri söyler, bağlantı verir. */
  const removedNotice = (n) => {
    const itemId =
      n.kind === 'requirement' ? n.requirementId : n.kind === 'testItem' ? n.testCaseId : null
    if (!itemId) return null
    const name =
      n.requirement?.text_id || n.testCase?.text_id || n.number || t(`spec.kind.${n.kind}`)
    // Geri al: alt bloksuz madde aynı yere yeniden yerleştirilir (mevcut "var olanı ekle" ucu). Alt
    // blokları olan madde onlarla birlikte arşivlenir ve arşivden döner (removeTarget).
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
          ? async (entry) => {
              setActionToast(null)
              try {
                const created = await createNode(
                  projectId,
                  docId,
                  body,
                  withNote(t('spec.toast.undoReason')),
                )
                dropUndo(entry)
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

  /** Kaldırılan bloğun yerine komşusu seçilir, odak kaybolmaz. */
  const selectNextTo = (id) => {
    const rest = nodes.filter((n) => n.id !== id && !ancestorsOf(byId, n.id).includes(id))
    const at = nodes.findIndex((n) => n.id === id)
    const next = rest.find((n) => nodes.indexOf(n) > at) || rest.at(-1)
    select(next?.id || null)
    if (next) focusBlock(next.id)
  }

  // --- Toplu iş: işaretli maddeler tek tek, sırayla gönderilir ---------------------------
  /** Üstü de seçiliyse madde onunla birlikte gider: yalnız en üsttekiler gönderilir. */
  const topLevel = (ids) => {
    const set = new Set(ids)
    return nodes.filter((n) => set.has(n.id) && !ancestorsOf(byId, n.id).some((id) => set.has(id)))
  }
  const withUnder = (n) =>
    nodes.filter((x) => x.id === n.id || ancestorsOf(byId, x.id).includes(n.id))
  /**
   * Biri olmazsa ötekiler sürer, sonuç tek bildirimde söylenir. `kind`: 'move' | 'remove'.
   * `size(n)`: bu düğümle birlikte giden madde sayısı.
   */
  const runBulk = async (kind, targets, request, size) => {
    const scope = documentScope
    let done = 0
    let proposed = 0
    let failedCount = 0
    let stopped = ''
    const failed = []
    const gone = []
    moving.current = true
    try {
      for (const n of targets) {
        let why = stopped
        if (!why) {
          try {
            const res = await request(n)
            if (res?.pending) proposed += size(n)
            else {
              done += size(n)
              gone.push(n)
            }
            continue
          } catch (err) {
            why = BD_ONLY_CODES.includes(err?.code)
              ? changeErrorText(err, t)
              : specErrorText(err, t)
            if (BULK_STOP_CODES.includes(err?.code)) stopped = why
          }
        }
        failedCount += size(n)
        const name = n.requirement?.text_id || n.testCase?.text_id || n.number || blockName(n)
        failed.push({ id: n.id, name, why: why.replace(/\.$/, '') })
      }
      if (documentScopeRef.current === scope) {
        // Olmayanlar işaretli kalır.
        setChecked(new Set(failed.map((f) => f.id)))
        moves.current = moves.current.filter((e) => !e.nodeId)
        const fresh = await load({ silent: true })
        if (fresh) previousLayout.current = fresh.nodes || EMPTY
      }
    } finally {
      moving.current = false
    }
    invalidateSpecDocuments(projectId)
    app.refresh?.()
    // Aynı neden bir kez yazılır: "A, B (neden)".
    const names = []
    failed.slice(0, BULK_NAMES).forEach((f, i, shown) => {
      names.push(shown[i + 1]?.why === f.why ? f.name : `${f.name} (${f.why})`)
    })
    if (failed.length > BULK_NAMES) names.push('…')
    const text = [
      done && counted(t, `spec.bulk.${kind}d`, done),
      proposed && counted(t, `spec.bulk.${kind}Proposed`, proposed),
      failedCount &&
        counted(t, `spec.bulk.${kind}Failed`, failedCount).replace('{items}', () =>
          names.join(', '),
        ),
    ]
      .filter(Boolean)
      .join(' ')
    if (failedCount) {
      emitNotice('toast.raw', 'error', { text })
      return gone.length
    }
    const unfiled =
      kind === 'remove' &&
      gone.some((n) => withUnder(n).some((x) => x.requirementId || x.testCaseId))
    setActionToast({
      id: Date.now(),
      text,
      link:
        unfiled && onNavigate
          ? { label: t('spec.toast.unfiledLink'), onClick: () => onNavigate('spec-documents') }
          : null,
    })
    return gone.length
  }
  const confirmBulkRemove = async (reason) => {
    const targets = topLevel(bulkRemove)
    const gone = new Set(targets.flatMap(withUnder).map((n) => n.id))
    const from = nodes.findIndex((n) => gone.has(n.id))
    const next =
      nodes.slice(from).find((n) => !gone.has(n.id)) || nodes.findLast((n) => !gone.has(n.id))
    const removed = await runBulk(
      'remove',
      targets,
      (n) => deleteNode(projectId, docId, n.id, reason || undefined),
      (n) => withUnder(n).length,
    )
    setBulkRemove(null)
    // Hiçbiri kalkmadıysa kişi bulunduğu yerde kalır.
    if (!removed) return targets[0] && focusBlock(targets[0].id)
    if (gone.has(selectedId)) select(next?.id || null)
    if (next) focusBlock(next.id)
  }
  const confirmMove = async () => {
    const place = {
      parentNodeId: moveParentId,
      ...(textMove.before ? { beforeNodeId: textMove.before } : { position: 'last' }),
    }
    if (textMove.ids.length === 1) {
      setTextMove(null)
      return runMove(textMove.ids[0], place)
    }
    const picked = new Set(textMove.ids)
    const note = textMove.note.trim()
    setTextMove({ ...textMove, busy: true })
    // Taşınanlar açık bölümde görünsün.
    if (moveParentId) {
      const reveal = new Set([moveParentId, ...ancestorsOf(byId, moveParentId)])
      setCollapsed((prev) => new Set([...prev].filter((id) => !reveal.has(id))))
    }
    await runBulk(
      'move',
      topLevel(textMove.ids),
      (n) => moveNode(projectId, docId, n.id, place, ...(note ? [withNote(note)] : [])),
      (n) => withUnder(n).filter((x) => picked.has(x.id)).length,
    )
    setTextMove(null)
  }

  const removeTarget = async (reason) => {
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
      if (!reason && ['REASON_REQUIRED', 'CHANGE_NOTE_REQUIRED'].includes(err?.code))
        setDeleteReasonAsked(true)
      throw err
    }
    setDeleteTarget(null)
    // 07-belge-onayi §5.1: yönetici olmayanın silmesi öneridir; blok "Silinmesi önerildi" kalır.
    if (res?.pending) return removalProposed()
    await animateOut(`spec-node-${n.id}`, 'gx-trash')
    selectNextTo(n.id)
    // Kaldırılan blok eski taşımaların yerini bozar, öteki işler geri alınabilir kalır.
    moves.current = moves.current.filter((e) => !e.nodeId)
    if (res?.archiveId) {
      const fresh = await load({ silent: true })
      if (fresh) {
        previousLayout.current = fresh.nodes || EMPTY
        pushUndo(
          { archiveId: res.archiveId },
          {
            text: notice?.text ?? t('spec.toast.removed', { name: blockName(n) }),
            link: notice?.link ?? null,
          },
        )
      } else emitNotice('spec.node.deleted', 'success')
    } else {
      if (notice?.undo) pushUndo({ again: notice.undo }, { text: notice.text, link: notice.link })
      else setActionToast(notice)
      if (!notice) emitNotice('spec.node.deleted', 'success')
      const fresh = await load({ silent: true })
      if (fresh) previousLayout.current = fresh.nodes || EMPTY
    }
    app.refresh?.()
  }
  /** Kaldırma penceresinin ikinci seçeneği: madde bütün projeden çöp kutusuna gider. */
  const trashTarget = async (reason) => {
    const n = deleteTarget
    let res
    try {
      res = await convertNode(projectId, docId, n.id, 'purge', reason || undefined)
    } catch (err) {
      if (removalHandled(err, () => setDeleteTarget(null))) return
      if (err?.code === 'DOCUMENT_APPROVED') {
        setDeleteTarget(null)
        approvedNotice(err)
        void load({ silent: true })
        return
      }
      if (err?.code === 'ITEM_LOCKED') throw new Error(specErrorText(err, t), { cause: err })
      const known = trashErrorKey(err?.code)
      if (known) throw new Error(t(known), { cause: err })
      if (!reason && ['REASON_REQUIRED', 'CHANGE_NOTE_REQUIRED'].includes(err?.code))
        setDeleteReasonAsked(true)
      throw err
    }
    setDeleteTarget(null)
    // Yönetici olmayanın yerleşik maddeyi silmesi belge sahibinin kararına gider.
    if (res?.pending) return removalProposed()
    await animateOut(`spec-node-${n.id}`, 'gx-trash')
    selectNextTo(n.id)
    invalidateSpecDocuments(projectId)
    moves.current = moves.current.filter((e) => !e.nodeId)
    const fresh = await load({ silent: true })
    if (fresh) previousLayout.current = fresh.nodes || EMPTY
    pushUndo(
      { trash: n.requirementId, code: n.requirement?.text_id || blockName(n) },
      {
        text: t('spec.toast.trashed', { name: n.requirement?.text_id || blockName(n) }),
        link: onNavigate
          ? {
              label: t('spec.toast.trashedLink'),
              onClick: () => onNavigate('trash', 'tab=requirement'),
            }
          : null,
      },
    )
    app.refresh?.()
  }
  const confirmDelete = async (reason) => {
    // Yanıttan önce gelen canlı okuma, önceki kaldırmaların geri alma yığınını temizlemesin.
    moving.current = true
    try {
      await (trashing ? trashTarget(reason) : removeTarget(reason))
    } finally {
      moving.current = false
    }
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
      selectNextTo(n.id)
      await load({ silent: true })
    } catch (err) {
      // Gözden geçirmeye gönderilmiş ya da başkasına ait dokümanda gerekçe istenebilir.
      if (err?.code === 'REASON_REQUIRED') {
        setDeleteTarget(n)
        return setDeleteReasonAsked(true)
      }
      if (!removalHandled(err)) fail(err)
    }
  }
  deleteDirectRef.current = deleteDirect
  /**
   * Vazgeçilen yeni blok (useWritingMode `cancel` ve `undo`). Sunucu `onlyUnused` ile yalnız el
   * değmemiş bloğu kaldırır; arada değiştiyse 409 NODE_NOT_UNUSED döner ve blok kalır.
   * `written`: kişi otomatik kaydedilen yazısını bilerek geri aldı, blok çöp kutusuna gider.
   */
  const dropUnused = async (n, { returnTo, reason, written = false }) => {
    const scope = documentScopeRef.current
    const intent = selectionIntent.current
    const siblings = nodes.filter((x) => (x.parentNodeId ?? null) === (n.parentNodeId ?? null))
    const before = siblings[siblings.findIndex((x) => x.id === n.id) - 1]?.id
    const path = `/projects/${projectId}/spec-documents/${encodeURIComponent(docId)}/nodes/${encodeURIComponent(n.id)}`
    const body = {
      ...(written ? {} : { onlyUnused: true }),
      ...(reason ? { reason, changeNote: reason } : {}),
    }
    let kept = false
    let res
    moving.current = written
    try {
      // Vazgeçen kişiye gerekçe sorulmaz (`ownNote`): gerekçe yoksa ve isteniyorsa blok kalır.
      res =
        n.kind === 'requirement'
          ? await post(`${path}/convert`, { to: 'purge', ...body }, { ownNote: true })
          : await del(path, body, { ownNote: true })
      kept = Boolean(res?.pending)
    } catch (err) {
      kept = true
      // Kişinin istediği geri alma olmadıysa nedeni söylenir. Vazgeçmede blok sessizce kalır.
      if (written && documentScopeRef.current === scope && !removalHandled(err)) fail(err)
    }
    const fresh = await load({ silent: true })
    if (written) moving.current = false
    if (documentScopeRef.current !== scope) return
    if (written && fresh) previousLayout.current = fresh.nodes || EMPTY
    if (written && !kept) {
      const entry =
        n.kind === 'requirement'
          ? { trash: n.requirementId, code: n.requirement?.text_id || blockName(n) }
          : res?.archiveId && { archiveId: res.archiveId }
      if (entry) pushUndo(entry, { text: t('spec.toast.removed', { name: blockName(n) }) })
    }
    if (n.kind === 'requirement') void Promise.resolve(app.refresh?.()).catch(() => {})
    // Bu arada başka bir blok seçildiyse seçim ve odak geri alınmaz.
    if (intent !== selectionIntent.current || !routeWriter.current) return
    const rows = fresh?.nodes || nodes
    const target = [kept ? n.id : null, returnTo, before].find(
      (id) => id && (kept || id !== n.id) && rows.some((x) => x.id === id),
    )
    select(target || null)
    if (target) focusBlock(target)
    else setTimeout(() => scrollRef.current?.querySelector('[role="tree"]')?.focus(), 0)
  }

  const awaitingCategory = tad?.caseIds.size === 0
  const onInsert = useCallback(
    async (nodeId, where, kind, guideInsert = null) => {
      if (!canManage) return
      let anchor = nodeId ? byId.get(nodeId) : null
      if (nodeId && !anchor) return
      if (tad && baseKindOf(kind) === 'testItem') {
        const { parentNodeId } = insertPlacement(anchor, where, byId, 'testItem')
        const testSection = tadCaseParent(tad, byId, anchor?.id ?? parentNodeId)
        if (testSection === null) return fail({ code: 'TAD_CATEGORY' })
        if (awaitingCategory) return ctxLatest.current.addTadCategory()
        if (!testSection) {
          setInsertDlg({ mode: kind, placement: {} })
          return
        }
        if (testSection && parentNodeId !== testSection) {
          anchor = byId.get(testSection)
          where = 'lastChild'
        }
      }
      if (!placementAllowsKind(byId, anchor, where, baseKindOf(kind))) return
      const placement = insertPlacement(anchor, where, byId, baseKindOf(kind))
      const intent = ++selectionIntent.current
      // Daraltılmış bölüme eklenen blok görünsün.
      const parentNodeId = placement.parentNodeId
      if (parentNodeId)
        setCollapsed((s) => {
          if (!s.has(parentNodeId)) return s
          const next = new Set(s)
          next.delete(parentNodeId)
          return next
        })
      const narrative = kind === 'heading' || kind === 'text' || kind === 'clause'
      if (narrative && narrativeLocked) return approvedNotice()
      // Seçilecek bir şey yoksa gereksinim de pencere açılmadan yerinde yazılır.
      let requirementType = null
      if (kind === 'requirement-new') {
        const scope = documentScopeRef.current
        const types = insertTypesFor(doc?.type, 'requirement', { can: docCan })
        if (types.length === 1 && !(await tdk28Groups(projectId, doc))) requirementType = types[0]
        if (documentScopeRef.current !== scope || intent !== selectionIntent.current) return
      }
      if (narrative || requirementType) {
        const editor = writingRef.current
        const returnTo = nodeId ?? selectedId
        try {
          const scope = documentScopeRef.current
          // Gerekçe blok oluşmadan sorulur: vazgeçen kişi arkada boş blok bırakmaz.
          const changeNote = await editor?.ensureReason()
          if (changeNote === null || documentScopeRef.current !== scope) return
          const created = await createNode(projectId, docId, {
            kind: baseKindOf(kind),
            ...placement,
            ...(changeNote ? { changeNote } : {}),
            ...(requirementType
              ? { requirement: { type: requirementType } }
              : kind === 'heading'
                ? { heading: t('spec.heading.new') }
                : { body: guideInsert?.body || '' }),
          })
          if (documentScopeRef.current !== scope) return
          const cancelMotion = markInsertion(created.id)
          if (guideInsert) invalidateSpecDocuments(projectId)
          if (requirementType) await Promise.resolve(app.refresh?.()).catch(() => {})
          const fresh = await load({ silent: true })
          // Bu arada başka belgeye geçildiyse orada seçim ve düzenleme başlatılmaz.
          if (documentScopeRef.current !== scope) return
          const n = fresh?.nodes.find((x) => x.id === created.id)
          if (!n) return cancelMotion?.()
          if (intent !== selectionIntent.current || !routeWriter.current) return
          if (guideInsert) {
            if (writingRef.current?.session) return
            select(n.id)
            if (!guideInsert.body)
              await writingRef.current?.open(n, {
                startDiagram: guideInsert.diagram,
                stationary: true,
                created: true,
                returnTo,
              })
            return
          }
          select(n.id, {
            itemId: n.requirementId || undefined,
            inserted: true,
            dismissPanel: kind === 'heading' || !selectedId || panelDismissed,
          })
          await writingRef.current?.open(n, { stationary: true, created: true, returnTo })
        } catch (err) {
          // Zorunlu öznitelik varsa pencere sorar.
          if (requirementType && err?.code === 'ATTRIBUTE_REQUIRED')
            setInsertDlg({ mode: kind, placement })
          else fail(err)
        } finally {
          writingRef.current?.clearReason()
        }
        return
      }
      setInsertDlg({ mode: kind, placement })
    },
    [
      tad,
      awaitingCategory,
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
      selectedId,
      panelDismissed,
      doc,
      docCan,
      app,
    ],
  )

  // Geçmiş onay verisi yalnız kayıt ve toplu değiştirme korumasında kullanılır.
  const decisions = useMemo(() => decisionIndex(app.approvals), [app.approvals])
  // V6: belge tipinin izin verdiği ekleme türleri ("Ekle" menüsü).
  const dataModel = getModel()
  const docType = doc?.type
  const insertKinds = useMemo(() => {
    const kinds = insertKindsFor(docType, docCan, undefined, { model: dataModel })
    return awaitingCategory ? kinds.filter((kind) => baseKindOf(kind) !== 'testItem') : kinds
  }, [docType, docCan, dataModel, awaitingCategory])

  const changeTadGroup = (id) => {
    if (!tad?.caseIds.has(id)) return
    // Preserve the original sibling anchor when switching back to the initial group.
    const original = insertDlg.original || insertDlg.placement
    const placement =
      id === original.parentNodeId ? original : { parentNodeId: id, position: 'last' }
    setInsertDlg({ mode: insertDlg.mode, original, placement })
  }

  const submitInsert = async (body, opts) => {
    const category = insertDlg.mode === 'tad-category'
    if (category && !canAddTadCategory) throw new Error(t('wr.new.noPermission'))
    const tadCase = tad && body.kind === 'testItem'
    const parentId = tadCase ? insertDlg.placement?.parentNodeId : null
    if (tadCase && !tad.caseIds.has(parentId)) throw new Error(t('spec.err.TAD_CATEGORY'))
    const intent = ++selectionIntent.current
    const created = category
      ? await createTadCategory(projectId, docId, body)
      : await createNode(projectId, docId, { ...insertDlg.placement, ...body })
    if (documentScopeRef.current !== documentScope) return
    if (category) invalidateSpecDocuments(projectId)
    if (category || tadCase) {
      const parent = category ? tad.definitionsId : (created.parentNodeId ?? parentId)
      const reveal = [parent, ...ancestorsOf(byId, parent)]
      setCollapsed((previous) => {
        if (!reveal.some((id) => previous.has(id))) return previous
        const next = new Set(previous)
        for (const id of reveal) next.delete(id)
        return next
      })
    }
    const cancelMotion = markInsertion(created.id)
    // "Ekle ve yenisini ekle": pencere açık kalır, sıradaki madde bir öncekinin SONRASINA gelir.
    if (opts?.keepOpen) {
      setInsertDlg((d) =>
        d
          ? {
              mode: d.mode,
              placement: {
                afterNodeId: created.id,
                parentNodeId: created.parentNodeId ?? parentId ?? null,
              },
            }
          : d,
      )
    } else setInsertDlg(null)
    try {
      await app.refresh?.()
    } catch (error) {
      if (!category && !tadCase) {
        cancelMotion?.()
        throw error
      }
      // The TAD change is already saved. Still reload the outline and case numbers.
      fail(error)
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
    // Doküman yöneticisi pencereyi salt okunur görmeye devam eder.
    if (!managesDocuments) setPropsOpen(false)
    setInsertDlg(null)
    setBulkFields(null)
    setBulkRemove(null)
    setTextMove(null)
    setTransferNodeId(null)
    setDeleteTarget(null)
    setConvertTarget(null)
    setBreakTarget(null)
    setDeriveIds(null)
    setVerifyReqId(null)
    setDupNodeId(null)
    setActionToast(null)
  }, [classic, qdmsLocked, fullEdit, setDeleteTarget, managesDocuments])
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
      const text = byId.get(drag)?.kind === 'text'
      let pos
      if (text && target.kind === 'heading') {
        if (y < 0.23) pos = 'before'
        else if (y < 0.54) pos = 'intoFirst'
        else if (y < 0.78) pos = 'into'
        else pos = 'after'
      } else if (text) pos = y < 0.5 ? 'before' : 'after'
      else
        pos = y < 0.3 ? 'before' : y > 0.7 ? 'after' : target.kind === 'heading' ? 'into' : 'after'
      const parentId =
        pos === 'into' || pos === 'intoFirst' ? target.id : (target.parentNodeId ?? null)
      if (tad?.grouped && byId.get(drag)?.kind === 'testItem' && !tad.caseIds.has(parentId))
        return { valid: false, pos, nodeId: targetId }
      const check = canMoveUnder(nodes, drag, parentId)
      let placement
      if (pos === 'before') placement = { parentNodeId: parentId, beforeNodeId: target.id }
      else if (pos === 'after') placement = { parentNodeId: parentId, afterNodeId: target.id }
      else placement = { parentNodeId: target.id, position: pos === 'intoFirst' ? 'first' : 'last' }
      return { valid: check.ok, reason: check.reason, pos, nodeId: targetId, placement }
    },
    [byId, nodes, tad],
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
  const hasRequirementRows = nodes.some((node) => node.kind === 'requirement')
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
  const writingShown =
    !officeLayout && state.status === 'ready' && inspectionMode === 'live' && !tableMode
  const writing = useWritingMode({
    onItemSaved,
    onSaved: ({ kind, id, fromVersion, toVersion, note, quiet }) =>
      pushUndo(
        { revert: [{ kind, id, from: fromVersion, to: toVersion }], note },
        quiet ? null : { text: t('spec.toast.saved') },
      ),
    links,
    refreshTrace: app.refreshTrace,
    codeOf: (id) =>
      reqById.get(id)?.text_id ||
      testById.get(id)?.text_id ||
      (app.glossary || []).find((x) => x.id === id)?.text_id ||
      null,
    onInsert,
    markInsertion,
    currentUserId: currentUser?.id,
    reasonNeeded: reviewSubmitted,
    dropUnused,
    ready: writingShown && !qdmsLocked,
    shown: writingShown,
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
      select(id, { stationary: opts?.stationary })
      // Telefonda panel tam ekrandır: düzenleyicinin üstünde kalmaz.
      if (phone || !selectedId) setPanelDismissed(true)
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

  // An address alone never enters edit mode. Consume an explicit hand-off once,
  // after the selected document and its ordinary read/write checks have loaded.
  const handledParallelEdit = useRef(null)
  useEffect(() => {
    if (
      !parallelEdit ||
      paused ||
      parallelEdit.docId !== docId ||
      handledParallelEdit.current === parallelEdit ||
      state.status !== 'ready' ||
      !doc ||
      docWf.loading ||
      inspectionMode !== 'live' ||
      tableMode ||
      officeLayout
    )
      return
    handledParallelEdit.current = parallelEdit
    const node = byId.get(parallelEdit.nodeId)
    if (
      !node ||
      nodeParam !== node.id ||
      qdmsLocked ||
      sr.active ||
      docWf.error ||
      !canEditNode(node) ||
      fullEdit
    ) {
      if (writing.editingId !== parallelEdit.nodeId)
        emitNotice('toast.raw', 'info', {
          text:
            lang === 'en'
              ? 'This block cannot be opened for editing right now.'
              : 'Seçilen madde şu anda düzenlemeye açılamıyor.',
        })
      return
    }
    setPanelDismissed(true)
    void writing.open(node)
  }, [
    parallelEdit,
    paused,
    docId,
    state.status,
    doc,
    docWf.loading,
    docWf.error,
    inspectionMode,
    tableMode,
    officeLayout,
    byId,
    nodeParam,
    qdmsLocked,
    sr.active,
    canEditNode,
    fullEdit,
    writing,
    lang,
  ])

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
    reasonNeeded: reviewSubmitted,
    t,
    onReplaced: (items, { text, note }) => pushUndo({ revert: items, note }, { text }),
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
  // The shared toolbar uses the existing writing-mode command only for the visible window.
  useEffect(() => {
    const modes = shell?.modeActions?.current
    if (!modes || paused || inspectionMode !== 'live' || tableMode || officeLayout) return
    const toggle = () => setFocusPref(!focusPref)
    modes.focus = toggle
    return () => {
      if (modes.focus === toggle) delete modes.focus
    }
  }, [shell?.modeActions, paused, inspectionMode, tableMode, officeLayout, focusPref, setFocusPref])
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
    // Tarayıcının yazdırması yalnız ekrandaki parçayı basardı: aynı kısayol PDF işini yapar.
    if (isPrintKey(e)) {
      e.preventDefault()
      if (doc && !doc.cloudUrl) void pdf.run()
      return
    }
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
    } else if (e.key === 'Escape' && !mod && !e.shiftKey && !e.altKey) stepOut(e)
  }
  /** Esc sırası: önce yan panel kapanır, sonra seçim, sonra işaretler kalkar. */
  const stepOut = (e) => {
    if (
      inspectionMode !== 'live' ||
      moreOpen ||
      sr.active ||
      sr.sidePanel ||
      fullEdit ||
      writing.editingId ||
      isTypingTarget(e.target) ||
      dialogIsOpen()
    )
      return
    if (panelOpen) {
      if (liveContentRef.current?.querySelector('[data-unsaved-draft="true"]')) return
      if (baselinesOpen) setBaselinesOpen(false)
      else if (changesAvailable && changes.panelOpen && !tableMode) changes.setPanelOpen(false)
      else setPanelDismissed(true)
      if (selectedId) focusBlock(selectedId)
    } else if (selectedId || itemParam) select(null)
    else if (checked.size) setChecked(new Set())
    else return
    e.preventDefault()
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
      const changeNote = await writingRef.current?.ensureReason()
      if (changeNote === null || documentScopeRef.current !== scope) return
      const created = await createNode(
        projectId,
        docId,
        changeNote ? { ...body, changeNote } : body,
      )
      if (documentScopeRef.current !== scope) return
      const cancelMotion = markInsertion(created.id)
      const fresh = await load({ silent: true })
      if (documentScopeRef.current !== scope) return
      void Promise.resolve(app.refresh?.()).catch(() => {})
      const n = fresh?.nodes?.find((x) => x.id === created?.id)
      if (!n) return cancelMotion?.()
      if (intent !== selectionIntent.current || !routeWriter.current) return
      select(n.id, { inserted: true, dismissPanel: true })
      await writingRef.current?.open(n, { stationary: true, created: true })
    } catch (err) {
      fail(err)
    } finally {
      writingRef.current?.clearReason()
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
    enabled:
      !paused &&
      !replaceApi.busy &&
      state.status === 'ready' &&
      inspectionMode === 'live' &&
      !tableMode,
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
      select(nodeId)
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
    }, sure(700))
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
  // Kayıt başka dokümandaysa o doküman açılır, panelde dönüş düğmesi çıkar. Ctrl ile yeni sekme.
  const recordRequest = useRef(0)
  useEffect(
    () => () => {
      recordRequest.current += 1
    },
    [documentScope],
  )
  const openRecord = useCallback(
    async (kind, id, e) => {
      const newTab = Boolean(e && (e.ctrlKey || e.metaKey))
      const request = ++recordRequest.current
      const n = nodes.find((x) => (kind === 'testcase' ? x.testCaseId : x.requirementId) === id)
      if (n && !newTab) {
        select(n.id, { open: true })
        jumpTo(n.id, 'center')
        return
      }
      const fromId = e?.currentTarget?.closest?.('[data-node-id]')?.dataset.nodeId || selectedId
      const from = byId.get(fromId)
      const origin = new URLSearchParams({ doc: docId })
      const originItem = from ? from.requirementId || from.testCaseId : itemParam
      if (originItem) origin.set('item', originItem)
      else if (fromId) origin.set('node', fromId)
      const back = backParamOf({ pathname: '/spec-document', search: origin.toString() })
      const intent = selectionIntent.current
      const search = n
        ? null
        : await otherDocumentSearch({ kind, itemId: id, docId, back }, (...args) =>
            getRecordWithPlacement(projectId, ...args),
          )
      if (newTab) {
        const path = search
          ? `${projectPath(projectId, 'spec-document')}?${search}`
          : specDocumentPath(projectId, docId, { item: id })
        window.open(window.location.origin + path, '_blank', 'noopener')
        return
      }
      // Yanıt gelene kadar başka kayıt istendiyse ya da başka blok seçildiyse eski istek düşer.
      if (request !== recordRequest.current || intent !== selectionIntent.current) return
      if (search) {
        leaveForRef.current(search)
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
    [nodes, byId, select, jumpTo, setParams, projectId, docId, selectedId, itemParam],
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
  // Tek metin: `ids` tek kimliktir. İşaretli maddeler: hepsi aynı pencereden taşınır.
  const moveOne = textMove?.ids.length === 1 ? byId.get(textMove.ids[0]) : null
  const moveLock = moveOne && lockOf(moveOne)
  const moveParentId = textMove?.parent || null
  const moveSiblings = textMove
    ? nodes.filter((n) => !textMove.ids.includes(n.id) && (n.parentNodeId ?? null) === moveParentId)
    : EMPTY
  const moveIds = textMove?.ids
  // Seçilenlerin kendisi, altındaki başlıklar ve sığmayacakları yerler hedef olamaz.
  const moveBlocked = useMemo(() => {
    if (!moveIds) return false
    return moveIds.some((id) => !byId.has(id) || !canMoveUnder(nodes, id, moveParentId).ok)
  }, [moveIds, moveParentId, nodes, byId])
  const moveNoteMissing =
    textMove?.ids.length > 1 && reviewSubmitted && textMove.note.trim().length < 3
  const canPlaceText =
    textMove &&
    !textMove.busy &&
    (!moveLock || moveLock.mine) &&
    !moveOne?.pendingChange &&
    (!moveParentId ||
      (byId.get(moveParentId)?.kind === 'heading' && !byId.get(moveParentId).pendingChange)) &&
    (textMove.before === '' || moveSiblings.some((n) => n.id === textMove.before)) &&
    !moveNoteMissing &&
    !moveBlocked
  /** Menü satırının uygulanacağı düğümler: işaretli satırda işaretlilerin hepsi. */
  const selectedIds = (id) =>
    checked.has(id) && checked.size > 1
      ? nodes.filter((n) => checked.has(n.id)).map((n) => n.id)
      : [id]
  const headings = useMemo(() => nodes.filter((n) => n.kind === 'heading'), [nodes])
  const headingNumber = (node, where) => nextHeadingNumber(headings, byId, node, where)
  const canInsertRelative = (node, where, kind) => {
    if (
      !canManage ||
      paused ||
      sr.active ||
      writing.session ||
      fullEdit ||
      qdmsLocked ||
      node.pendingChange ||
      !insertKinds.includes(kind)
    )
      return false
    const base = baseKindOf(kind)
    if (narrativeLocked && (NARRATIVE_KINDS.includes(base) || tad)) return false
    // Alt başlık, içinde durulan bölüme eklenir (documentModel.insertionAnchor).
    const subheading = where === 'lastChild' && kind === 'heading'
    if (
      where !== 'after' &&
      !subheading &&
      (node.kind !== 'heading' || !['firstChild', 'lastChild'].includes(where))
    )
      return false
    if (tad && base === 'testItem' && tadCaseParent(tad, byId, node.id) === null) return false
    return placementAllowsKind(byId, node, where, base)
  }
  const canAddTad =
    Boolean(tad) &&
    canManage &&
    !paused &&
    !sr.active &&
    !writing.session &&
    !fullEdit &&
    !narrativeLocked
  const canAddTadCategory =
    canAddTad && Boolean(tad.definitionsId) && insertKinds.includes('heading')
  ctxLatest.current = {
    addTadCase: (id) => onInsert(id, 'lastChild', 'testItem-new'),
    addTadCategory: () => {
      if (canAddTadCategory) setInsertDlg({ mode: 'tad-category' })
    },
    onGuideAction: (id, action) => guideAction(id, action),
    canInsertRelative,
    headingNumber,
    onMoveText: (id) => {
      const node = byId.get(id)
      const ids = selectedIds(id)
      if (!node || !canManage || sr.active) return
      if (ids.length === 1 && (node.kind !== 'text' || narrativeLocked)) return
      setTextMove({
        scope: documentScope,
        ids,
        note: '',
        before: null,
        parent: byId.get(node.parentNodeId)?.kind === 'heading' ? node.parentNodeId : '',
      })
    },
    selectionOf: (id) => {
      const ids = selectedIds(id)
      const kind = byId.get(id)?.kind
      return { count: ids.length, sameKind: ids.every((x) => byId.get(x)?.kind === kind) }
    },
    onBulkFields: (id) => {
      if (!qdmsLocked && !sr.active && !paused) setBulkFields(selectedIds(id))
    },
    onBulkRemove: (id) => {
      if (canManage && !sr.active && !paused) setBulkRemove(selectedIds(id))
    },
    onInsertRelative: (id, where, kind) => {
      const node = byId.get(id)
      if (node && canInsertRelative(node, where, kind)) onInsert(id, where, kind)
    },
    onPanel: (id, tab) => locateReviewNode(id, tab),
    canSuggest: (node) => canSuggest && Boolean(suggestionSource(node)),
    onSuggest: (id) => {
      if (locateReviewNode(id, 'comments')) setSuggestRequest({ nodeId: id })
    },
    canLink: (node) =>
      canAddLink(
        node.testCaseId ? testById.get(node.testCaseId) : reqById.get(node.requirementId),
        node.testCaseId ? 'test' : 'requirement',
      ),
    onAddLink: (id, kind) => {
      if (locateReviewNode(id, 'links'))
        setLinkRequest((last) => ({ id: (last?.id || 0) + 1, nodeId: id, kind }))
    },
    panelTabs: (node) => ({
      item:
        (node.kind === 'requirement' && reqById.has(node.requirementId)) ||
        (node.kind === 'testItem' && testById.has(node.testCaseId)),
      runs: node.kind === 'testItem' && canReadRuns(testById.get(node.testCaseId)),
    }),
    lockOf,
    kindTargets: (n) => {
      if (n.pendingChange || (tad && n.attributes?.tadCategory)) return []
      if (n.kind === 'heading' && !n.childCount) return ['text']
      if (n.kind === 'text' && (!n.parentNodeId || byId.get(n.parentNodeId)?.kind === 'heading'))
        return ['heading']
      return []
    },
    // Tek tık yalnız seçer (okurken kilit alınmaz).
    onSelect: (id) => select(id, { stationary: true }),
    onToggleCheck: toggleCheck,
    onToggleCollapse: toggleCollapse,
    onStartEdit: (id, tadSection, caret) =>
      writing.open(id, { stationary: true, tadSection, caret }),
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
    onOpenThreads: (id) =>
      reviewCounts.has(id) ? locateReviewNode(id, 'comments') : sr.openThreads(id),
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
  const recordsPending = !app.loadError && app.loadedProjectId !== projectId
  const ctx = useMemo(
    () => ({
      ...stableFns,
      tad,
      traceUse,
      recordsPending,
      projectId,
      documentId: docId,
      canAddTadCategory,
      canAddTadCase: canAddTad && insertKinds.includes('testItem-new'),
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
      tad,
      traceUse,
      recordsPending,
      projectId,
      docId,
      canAddTad,
      canAddTadCategory,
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
    for (const term of app.glossary || EMPTY) {
      const key = `${term.id}:${term.updatedAt || ''}`
      for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) | 0
    }
    for (const n of nodes || []) {
      const key = `${n.id}:${n.version || 0}:${n.requirement?.version || 0}:${n.testCase?.version || 0}`
      for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) | 0
    }
    return h
  }, [nodes, app.glossary])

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
    if (e.defaultPrevented || e.isComposing || isTypingTarget(e.target) || dialogIsOpen()) return
    if (e.ctrlKey || e.metaKey) {
      if (
        e.key?.toLowerCase() !== 'z' ||
        e.altKey ||
        e.shiftKey ||
        e.repeat ||
        (!canManage && !moves.current.at(-1)?.revert) ||
        sr.active ||
        writing.session ||
        fullEdit ||
        moving.current
      )
        return
      const last = moves.current.at(-1)
      if (!last && !actionToast?.undo) return
      e.preventDefault()
      if (last) void undoMove.current(last)
      else void actionToast.undo()
      return
    }
    // Bloktan bloğa geçilirken basılan tuş yazının devamıdır, sayfa kısayolu değildir.
    if (writing.session && !writing.editingId) return
    if (!e.altKey && sr.onKey(e, selectedNode)) return
    const onItem =
      ['treeitem', 'tree'].includes(e.target?.getAttribute?.('role')) || e.target === document.body
    const n = selectedNode
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      if (n && canManage && !(tad && n.attributes?.tadCategory)) {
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
      !(tad && n.attributes?.tadCategory) &&
      !(tad?.grouped && n.kind === 'testItem') &&
      (e.shiftKey || (n.kind !== 'requirement' && n.kind !== 'testItem')) &&
      e.target?.getAttribute?.('role') === 'treeitem'
    ) {
      e.preventDefault()
      onStructure(e.shiftKey ? 'outdent' : 'indent', n.id)
    } else if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      n &&
      canEditNode(n) &&
      lockOf(n)?.mine !== false &&
      e.target?.getAttribute?.('role') === 'treeitem'
    ) {
      e.preventDefault()
      void writing.open(n.id, { stationary: true })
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
  // A click can precede URL synchronization and the project-wide lists
  // may still be loading. Use the readable document node as the identity.
  const selectedRequirement = selectedNode?.kind === 'requirement'
  const selectedTest = selectedNode?.kind === 'testItem'
  const blockItem = selectedRequirement
    ? selectedNode.requirement
    : selectedTest
      ? selectedNode.testCase
      : null
  const reviewItemId = selectedRequirement
    ? selectedNode.requirementId || blockItem?.id
    : selectedTest
      ? selectedNode.testCaseId || blockItem?.id
      : selectedNode
        ? null
        : itemParam
  const liveItem = reviewItemId
    ? (selectedTest ? null : reqById.get(reviewItemId)) ||
      (selectedRequirement ? null : testById.get(reviewItemId)) ||
      (blockItem?.id === reviewItemId ? blockItem : null)
    : null
  const itemKind = !liveItem
    ? null
    : selectedRequirement || reqById.has(reviewItemId)
      ? 'requirement'
      : 'test'
  const itemRow =
    liveItem && blockItem?.id === liveItem.id && blockItem.version > (liveItem.version ?? 0)
      ? { ...liveItem, ...blockItem }
      : liveItem
  // Ofis düzenleyicisi dışındaki açık iş. Süreç paneli açık Word'ü kendisi kaydedip kapatabilir.
  const localWork = Boolean(
    guideSaving ||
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
  const inspectionBlocked = localWork || officeEditing
  // Başka dokümana geçiş: yazılan metin varken gidilmez.
  const leaveFor = (search) => {
    if (inspectionBlocked || liveContentRef.current?.querySelector('[data-unsaved-draft="true"]'))
      emitNotice('di.navigation.blocked', 'warning')
    else onNavigate('spec-document', search)
  }
  const leaveForRef = useRef(null)
  leaveForRef.current = leaveFor
  const backTarget = parseBackParam(params.get('back'))
  // Bağ eklemeyi doküman sahipliği değil bağ izni belirler. Onaylı maddeye Proje Yürütücüsü ekler.
  const canAddLink = (row, kind) =>
    !paused &&
    inspectionMode === 'live' &&
    canManageItemLinks({ model: getModel(), can, row, kind, isProjectLead })
  // Metin önerisi yazabilen: süreçte yorum yazabilen ama dokümanın sahibi olmayan kişi.
  const canSuggest = Boolean(
    managed &&
    workflow.data?.local &&
    workflow.data.visible &&
    workflow.data.stage !== 'draft' &&
    workflow.data.rights?.canComment &&
    !expired(workflow.data) &&
    !ownsDocument &&
    !officeLayout &&
    !paused,
  )
  /** `at`: Geçmiş açılırken gösterilecek sabit sürüm. */
  const openInspection = (kind, at = null) => {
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
          if (at) x.set('at', at)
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
  // Search, notifications and shared links can replace the address without
  // remounting this document. Regular mode switches clear inspection themselves.
  const historyAddress = useRef(null)
  useEffect(() => {
    if (paused || state.status !== 'ready' || !doc) return
    const wasHistory = historyAddress.current === documentScope
    historyAddress.current = viewParam === 'history' ? documentScope : null
    if (!wasHistory || viewParam === 'history' || inspectionMode !== 'history') return
    setInspection(null)
    const target = nodeParam
      ? byId.get(nodeParam)
      : itemParam && nodes.find((n) => n.requirementId === itemParam || n.testCaseId === itemParam)
    if (!target) return
    setBaselinesOpen(false)
    closeChangesPanelRef.current?.()
    setPanelDismissed(viewParam !== 'table')
    if (viewParam === 'table' || officeLayout) return
    const parents = new Set(ancestorsOf(byId, target.id))
    setCollapsed((previous) => new Set([...previous].filter((id) => !parents.has(id))))
    initialScroll.current = docId + ':' + target.id
    setInsightTarget({ scope: documentScope, nodeId: target.id, focus: true })
  }, [
    paused,
    state.status,
    doc,
    documentScope,
    viewParam,
    inspectionMode,
    nodeParam,
    itemParam,
    byId,
    nodes,
    officeLayout,
    docId,
  ])
  /** Satırlar ve üst madde dışındaki bağlar sağ panelde açılır, adreste `?item=`. */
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
  // A local note (including a reply) is addressed by its authorized parent row.
  // Only document-wide notes need the workflow dialog instead of the side panel.
  const commentId = !paused && inspectionMode === 'live' ? params.get('comment') : null
  const addressedNote =
    commentId && workflow.data?.visible && workflow.data.local
      ? workflow.data.comments?.find(
          (c) => (c.commentId || c.id) === commentId || c.replies?.some((r) => r.id === commentId),
        )
      : null
  const openedComment = useRef(null)
  useEffect(() => {
    if (!commentId) {
      openedComment.current = null
      return
    }
    if (openedComment.current === commentId || inspectionBlocked) return
    if (addressedNote?.nodeId && !officeLayout) {
      if (locateReviewNode(addressedNote.nodeId)) openedComment.current = commentId
    } else if (params.get('thread') && sr.discussionCtx.focusCommentId === commentId) {
      if (focusMode) setFocusPref(false)
      openedComment.current = commentId
    }
  })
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
    jumpTo(
      insightTarget.nodeId,
      insightTarget.block || 'center',
      insightTarget.focus,
      insightTarget.anchor,
    )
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
    // Başka dokümandaki madde panelde açıksa bu dokümanın yoluna yazılmaz.
    const code = selectedNode ? itemRow?.text_id : null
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
    selectedNode?.id,
    itemRow?.text_id,
  ])
  // Aramadaki "Yeni sürüm aç": yalnız yazara. Sürümü kendisi açmaz, süreç penceresine götürür.
  const offersRevision =
    !paused &&
    inspectionMode === 'live' &&
    ownsDocument &&
    Boolean(workflow.data?.local) &&
    ['approved', 'published'].includes(workflow.data.stage)
  const canRevise = Boolean(workflow.data?.rights?.canRevise)
  useEffect(() => {
    if (!offersRevision || !shell.setPageActions) return undefined
    shell.setPageActions([
      {
        id: 'act:new-version',
        label: q('localNewVersionAction'),
        hint: doc.code,
        keywords: [
          'yeni sürüm',
          'yeni versiyon',
          'revizyon',
          'revizyon aç',
          'yeni revizyon',
          'revize',
          'new version',
          'new revision',
          'revise',
        ],
        run: {
          special: 'page',
          open: () => setWorkflowSection(canRevise ? 'revise' : 'summary'),
        },
      },
    ])
    return () => shell.setPageActions(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offersRevision, canRevise, doc?.code, lang])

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
  // Bloktaki yorum sayısı: süreç yorumu varsa onun, yoksa tartışmaların.
  const blockMeta = (n) => {
    const threads = reviewCounts.get(n.id)
    return threads ? { threads } : sr.meta(n)
  }
  /**
   * Yorumdaki metin önerisini maddeye yazar: normal kayıt yolu (kilit, sürüm, geçmiş, gerekçe).
   * @returns {Promise<boolean>} yazıldı mı. Yazılamazsa nedeni burada söylenir.
   */
  const applySuggestion =
    ownsDocument && !qdmsLocked && !officeLayout && !paused && !sr.active
      ? async (comment) => {
          const node = byId.get(comment?.nodeId)
          const source = suggestionSource(node)
          const text = comment?.suggestion?.text?.trim()
          if (!source || !text) return false
          if (source.rich) {
            emitNotice('toast.raw', 'error', { text: t('spec.suggest.rich') })
            return false
          }
          if (!canEditNode(node)) {
            emitNotice('toast.raw', 'error', { text: t('tbl.lockedAction') })
            return false
          }
          const released = writing.releaseForOther()
          if (released === false) return false
          await released
          const lines = text.split(/\n+/).map((line) => line.trim())
          const value =
            source.field === 'heading'
              ? lines.join(' ')
              : lines.map((line) => `<p>${escapeText(line)}</p>`).join('')
          const note = q('localSuggestionUsed')
          const saved = await saveVersioned(
            { projectId, docId },
            byId.get(node.id),
            { [source.field]: value },
            note,
          )
          if (saved.outcome !== 'ok') {
            emitNotice('toast.raw', 'error', {
              text: t(saved.outcome === 'locked' ? 'ep.replace.locked' : 'form.saveError'),
            })
            void load({ silent: true })
            return false
          }
          pushUndo(
            { revert: [{ kind: saved.kind, id: saved.id, from: saved.from, to: saved.to }], note },
            { text: t('spec.toast.saved') },
          )
          refreshLocks()
          await load({ silent: true })
          app.refresh?.()
          return true
        }
      : undefined
  // Onaylı dokümanda yorum kapalıdır. Sahibi olmayan kişi hatayı sahibine bildirir.
  const completed = Boolean(doc?.rights?.completed)
  const canReport = completed && !ownsDocument && Boolean(doc?.ownerId) && !paused
  const roundPeople =
    workflow.data?.stage === 'review'
      ? workflow.data.reviewerIds
      : workflow.data?.stage === 'control'
        ? workflow.data.controllerIds
        : null
  const commentNoteKey = completed
    ? ownsDocument
      ? 'closedOwn'
      : doc.ownerId
        ? 'closed'
        : 'closedPlain'
    : managed && workflow.data?.local && workflow.data.stage === 'draft'
      ? 'later'
      : managed && roundPeople && !ownsDocument && !roundPeople.includes(currentUser?.id)
        ? 'notInRound'
        : null
  const commentNote = commentNoteKey && (
    <div className="mb-2 space-y-2 text-sm text-ui-text-2" data-testid="comment-note">
      <p>{t('spec.comment.' + commentNoteKey)}</p>
      {canReport && (
        <Button
          size="sm"
          onClick={() => setReportFor({ nodeId: selectedId })}
          data-testid="report-open"
        >
          {t('spec.report.action')}
        </Button>
      )}
    </div>
  )
  const reviewNotes =
    (!commentNote || workflow.data?.comments?.some((c) => c.nodeId === selectedId)) &&
    workflow.data?.local &&
    managed &&
    selectedId &&
    workflow.data.visible &&
    workflow.data.stage !== 'draft' ? (
      <ReviewComments
        workflow={workflow}
        q={q}
        nodeId={selectedId}
        nodes={nodes}
        focusCommentId={addressedNote?.nodeId === selectedId ? commentId : null}
        onUseSuggestion={applySuggestion}
        suggest={suggestRequest?.nodeId === selectedId ? suggestRequest : null}
        onSuggestOpened={() => setSuggestRequest(null)}
      />
    ) : null
  // Eski sürüme dönüş, bloğu düzenleyebilen kişiye düzenleyici kapalıyken açıktır.
  const nodeLock = lockOf(selectedNode)
  const revertProps = {
    canRevert:
      Boolean(selectedNode) &&
      canEditNode(selectedNode) &&
      inspectionMode === 'live' &&
      !paused &&
      !tableMode &&
      !sr.active &&
      !writing.session &&
      !fullEdit &&
      (!nodeLock || nodeLock.mine),
    askRevertReason: reviewSubmitted,
    onReverted: (res) => {
      if (!Number.isFinite(res?.version) || !Number.isFinite(res.expectedVersion)) return false
      pushUndo(
        {
          revert: [
            {
              kind: res.itemKind,
              id: res.itemId,
              from: res.expectedVersion,
              to: res.version,
            },
          ],
        },
        { text: t('spec.toast.reverted', { v: res.revertedFromVersion }) },
      )
      invalidateSpecDocuments(projectId)
      void load({ silent: true })
      app.refresh?.()
      return true
    },
  }
  if (panelOpen) {
    const jumpFromQuality = (nodeId) => {
      if (!goToInsight({ page: 'spec-document', documentId: docId, nodeId })) return
      setCollapsed((prev) => {
        if (!prev.has(nodeId)) return prev
        const next = new Set(prev)
        next.delete(nodeId)
        return next
      })
      if (phone) setPanelDismissed(true)
      else setCommentRequest({ nodeId, tab: 'quality' })
    }
    const showChecks = !officeLayout && !spreadsheet && !paused && !doc?.commentOnly
    const sectionQuality =
      !focusMode && (showChecks || sections.length > 0) ? (
        <>
          {showChecks && (
            <DocumentChecks
              projectId={projectId}
              documentId={doc?.id}
              onJump={jumpFromQuality}
              refreshKey={insightRefreshKey}
              onTerms={
                !inspectionBlocked && !tableMode && docGrant && !narrativeLocked
                  ? () => setPropsOpen('terms')
                  : undefined
              }
              onCover={
                inspectionBlocked || tableMode || qdmsLocked || officeLayout
                  ? undefined
                  : () => openResource('word-cover')
              }
            />
          )}
          {sections.length > 0 && (
            <SectionQuality
              key={documentScope}
              sections={sections}
              projectId={projectId}
              doc={doc}
              blocked={paused || inspectionBlocked || inspectionMode !== 'live' || tableMode}
              onRefreshed={() => load({ silent: true })}
              currentId={section?.id}
              compact={Boolean(itemRow && itemKind)}
              onJump={jumpFromQuality}
            />
          )}
        </>
      ) : null
    if (itemRow && itemKind) {
      panel = (
        <ItemReviewPanel
          showTextContext={phone && tableMode && itemKind === 'requirement'}
          onThreadsChanged={sr.reloadThreads}
          key={selectedNode?.id || itemRow.id}
          documentNode={selectedNode}
          sectionQuality={sectionQuality}
          row={itemRow}
          kind={itemKind === 'requirement' ? 'requirement' : 'testcase'}
          projectId={projectId}
          canComment={classic && can('read', componentKeyOf(itemKind, itemRow.type))}
          canResolve={ownsDocument}
          commentRequest={commentRequest?.nodeId === selectedId ? commentRequest : null}
          showRuns={itemKind === 'test' && canReadRuns(itemRow)}
          canRecordRun={
            itemKind === 'test' &&
            canReadRuns(itemRow) &&
            can('execute_test', componentKeyOf('test', itemRow.type))
          }
          commentNote={commentNote}
          reviewNotes={reviewNotes}
          reviewCount={reviewCount}
          {...revertProps}
          onClose={() => setPanelDismissed(true)}
          {...panelNav}
          initialTab={itemTab}
          onTabChange={setItemTab}
          canManageLinks={canAddLink(itemRow, itemKind)}
          addRequest={linkRequest?.nodeId && linkRequest.nodeId === selectedId ? linkRequest : null}
          onAddOpened={() => setLinkRequest((last) => ({ id: last?.id }))}
          onBack={
            backTarget?.page === 'spec-document' ? () => leaveFor(backTarget.search) : undefined
          }
          onOpenLinked={(it, e) =>
            openRecord(it.kind === 'testcase' ? 'testcase' : 'requirement', it.node.id, e)
          }
        />
      )
    } else if (selectedNode && !selectedRequirement && !selectedTest) {
      panel = (
        <NodePanel
          showTextContext={phone && tableMode && selectedNode.kind === 'text'}
          key={selectedNode.id}
          sectionQuality={sectionQuality}
          discussionsReadOnly={managed}
          canResolve={ownsDocument}
          commentRequest={commentRequest?.nodeId === selectedId ? commentRequest : null}
          commentNote={commentNote}
          reviewNotes={reviewNotes}
          reviewCount={reviewCount}
          node={selectedNode}
          docId={docId}
          lock={lockOf(selectedNode)}
          {...revertProps}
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
  // Deep links and search results should never turn a cloud reference into an empty local editor.
  if (doc.cloudUrl) {
    const url = cloudAddress(doc.cloudUrl)
    return (
      <section className="card mx-auto mt-8 max-w-xl space-y-4 p-5">
        <h2 className="font-semibold">{doc.title}</h2>
        <p className="text-sm text-ui-text-2">{t('spec.new.content.cloud.help')}</p>
        <div className="flex flex-wrap items-center gap-3">
          {url ? (
            <a
              href={url.href}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-focus font-semibold text-ui-accent-soft-fg hover:underline"
            >
              {t('spec.cloud.open')} · <bdi>{url.host}</bdi> <Mark>↗</Mark>
            </a>
          ) : (
            t('spec.cloud.invalid')
          )}
          <Button onClick={() => onNavigate('spec-documents')}>{t('spec.view.toList')}</Button>
        </div>
      </section>
    )
  }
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
      people={presence.people.filter((person) => person.userId !== currentUser?.id)}
      unavailable={presence.unavailable}
      onJump={followActivity}
    />
  )
  // Süreç işlemi ya da dosyanın eski bir kayda dönmesi dokümanı değiştirdi: liste, sabit sürümler ve
  // doküman yeniden okunur. `reloadCopy`: okuyucunun açık Word kopyası da yenilenir.
  const onDocumentChanged = async (reloadCopy = false) => {
    invalidateSpecDocuments(projectId)
    void baselineApi.reload()
    const loaded = await load({ silent: true })
    if (!loaded) setEditRequest(null)
    if (loaded && reloadCopy && officeLayout && !ownsDocument && !officeEditing)
      setOfficeReadEpoch((v) => v + 1)
    return Boolean(loaded)
  }
  const qdmsPanel = (
    <QdmsPanel
      key={workflow.scope}
      focusCommentId={addressedNote && (!addressedNote.nodeId || officeLayout) ? commentId : null}
      previewStage={scene.previewStage}
      onExitPreview={scene.toggle}
      workflow={workflow}
      projectId={projectId}
      doc={doc}
      nodes={nodes}
      selectedId={selectedId}
      editing={localWork || (officeEditing && officeChanged)}
      office={officeEditing ? officeRef.current : null}
      officeChanged={officeChanged}
      onOpenHistory={() => openInspection('history')}
      onUseSuggestion={applySuggestion}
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
      onChanged={onDocumentChanged}
      openSection={changesInText ? null : workflowSection}
      onSectionOpened={() => setWorkflowSection(null)}
      onRevised={() => {
        if (officeLayout) setEditRequest(documentScope)
      }}
    />
  )
  const windowControls =
    minimize && close ? (
      <div className="shrink-0" data-window-action="" data-gate-free="">
        <DocumentWindowControls
          onReturn={
            parallelEdit
              ? async () => {
                  setMoreOpen(false)
                  const released = writing.releaseForOther()
                  if (released === false) return
                  await released
                  minimize(doc, true)
                }
              : undefined
          }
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
  const ownerLabel = ownsDocument
    ? t('spec.owner.self')
    : doc.ownerName || t(doc.ownerId ? 'spec.owner.unknown' : 'spec.owner.unassigned')
  const ownerHint = ownsDocument
    ? t(docGrant ? 'spec.owner.selfEdit' : 'spec.owner.selfHint')
    : ownerLabel
  const ownerAction = docGrant
    ? lang === 'en'
      ? 'Document Properties · Abbreviations · Transfer Ownership'
      : 'Doküman özellikleri · Kısaltmalar · Sahipliği devret'
    : leadTransfer
      ? lang === 'en'
        ? 'Transfer ownership'
        : 'Sahipliği devret'
      : null
  // Başlıktaki aşama. Özellikler penceresi de aynısını gösterir.
  // Onaylanan sürüm yayımlanana kadar kayıtlı sayılmaz, bu yüzden yalnız "Yayımlandı" eskimiş olabilir.
  const staleStage =
    doc.versionState === 'draft' &&
    (workflow.data?.milestone || workflow.data?.stage) === 'published'
  const headerStage =
    managed && workflow.data?.stage
      ? // Yeni sürüm açıldıysa önceki sürümün aşaması gösterilmez.
        (staleStage && 'draft') ||
        workflow.data.milestone ||
        (workflow.data.local &&
          !workflow.data.visible &&
          documents.find((d) => d.id === docId)?.milestone) ||
        workflow.data.stage
      : null
  // Süreç bilgisi gelmediyse listedeki aşama gösterilir. O da yoksa "Taslak" denmez, rozet çizilmez.
  const unreadStage = Boolean(doc.rights?.qdmsManaged && !workflow.data)
  const listedStage = unreadStage ? documents.find((d) => d.id === docId) : null
  // Yazma kipinin araçları. Yerleri öbür kiplerde de durur, kip seçici hiçbir kipte kaymaz.
  const canInsert = canManage && !sr.active && insertKinds.length > 0
  const appearanceInBar = hasRequirementRows && !compactWriting
  const toolSlots = { icons: Number(appearanceInBar), words: 1 + Number(canInsert) }
  const titleBar = {
    projectId,
    doc,
    office: officeLayout,
    phone,
    owner: { label: ownerLabel, hint: ownerHint, action: ownerAction },
    people: livePeople,
    windowControls,
    status: scene.previewStage ? (
      <StageBadge doc={{ milestone: scene.previewStage }} />
    ) : headerStage ? (
      <StageBadge
        // Sahibine iade edilen dokümanda sıra sahiptedir (listeyle aynı rozet).
        doc={
          workflow.data?.returned
            ? { milestone: workflow.data.stage, waiting: { on: 'owner' } }
            : { milestone: headerStage }
        }
      />
    ) : unreadStage ? (
      listedStage?.milestone && <StageBadge doc={listedStage} />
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
    ),
  }
  if (inspectionMode !== 'live') {
    return (
      <section
        className="flex h-full min-h-0 flex-col"
        data-testid="spec-document-inspection"
        data-print-guard={t('exportUx.printGuard')}
      >
        <DocumentTitleBar {...titleBar}>
          {inspectionMode === 'history' && (
            <>
              <DocModeSwitch
                value={docMode}
                onChange={setMode}
                readOnly={modeReads}
                modes={officeLayout ? OFFICE_MODES : undefined}
              />
              <DocumentTools slots={toolSlots}>
                {historyVersions && !historyBaselines && (
                  <Button
                    variant="ghost"
                    onClick={() => setHistoryBaselines(true)}
                    data-testid="history-baselines-show"
                    data-icon-only=""
                  >
                    <TOOL_ICONS.baseline size={14} />
                    <span>{t('docPage.history.showBaselines')}</span>
                  </Button>
                )}
              </DocumentTools>
            </>
          )}
          {qdmsPanel}
        </DocumentTitleBar>
        {inspectionMode === 'history' && doc.sourceDocumentId && !officeLayout && (
          <p className="mx-4 mb-2 text-xs text-ui-text-3" data-testid="source-history-limitation">
            {t('sourceCompare.history')}
          </p>
        )}
        {inspectionMode === 'history' ? (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row" data-testid="doc-history-mode">
            <div
              className="flex min-h-0 min-w-0 flex-1 flex-col"
              role="region"
              aria-label={t('docPage.history.versions')}
            >
              <DocumentHistory
                documentLabel={doc.code || doc.documentNumber || doc.title}
                currentVersion={doc.versionLabel}
                compareInitially={compareVersions}
                onTabChange={(tab) => setInspection((current) => ({ ...current, tab }))}
                onCompare={() => setHistoryBaselines(false)}
                onShowBaselines={historyBaselines ? undefined : () => setHistoryBaselines(true)}
                key={documentScope}
                projectId={projectId}
                docId={doc.id}
                doc={doc}
                onReverted={() => {
                  void onDocumentChanged()
                  // Süreç bilgisi de yeni içeriği görsün.
                  void workflow.refresh(true)
                }}
                onReturnLive={returnLive}
                initialRef={params.get('at')}
              />
            </div>
            {historyVersions && historyBaselines && (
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

      ind: nodeIndicators(n, reqRow, { suspectIds, changedIds: reviewChangedIds }),
      cov,
    }
  }
  // Tek ekleme yolu (görev tanımı 27 §7). Yeri seçili blok belirler:
  //   seçim yok     -> belgenin sonu
  //   seçili başlık -> içerik o bölümün sonuna
  //   diğer bloklar -> seçili bloktan sonra
  //   "Yeni bölüm" içinde durulan bölümden sonra, "Alt başlık" o bölümün içine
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
  const headingLabel = (key, where) => {
    const label = t(key)
    const number = headingNumber(selectedNode, where)
    return number ? t('spec.insert.numbered', { label, number }) : label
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
    activeResource?.kind === 'references'
      ? { key: 'references', title: doc.title }
      : activeResource?.kind === 'section' && sectionById.get(activeResource.nodeId)
  const referenceId = referenceHeading(doc, nodes)
  const abbreviationId = abbreviationHeadingId(doc, nodes)
  const showTerms = inspectionMode === 'live' && !sr.active && !doc.commentOnly && !officeLayout
  const abbreviations = showTerms && (
    <WritingAbbreviations
      standalone={!abbreviationId}
      onEdit={
        docGrant && !narrativeLocked && !guideBlocked && !docWfData?.editBlocked
          ? () => {
              if (guideReady()) setPropsOpen('terms')
            }
          : undefined
      }
    />
  )
  const drawTrace = (framed) => (
    <DocumentTraceMatrix
      framed={framed}
      placement={tracePlacement}
      nodes={nodes}
      linkIndex={linkIndex}
      reqById={reqById}
      testById={testById}
    />
  )
  const traceShown = inspectionMode === 'live' && !sr.active && tracePlacement
  const traceMatrix = traceShown && drawTrace(true)
  const appendixId = appendixHeading(nodes)
  const appendices = inspectionMode === 'live' && !sr.active && (
    <DocumentAppendices
      rows={doc.linkedReferences}
      standalone={!appendixId}
      onOpen={(id) => {
        if (guideReady()) onNavigate('spec-document', `doc=${encodeURIComponent(id)}`)
      }}
    />
  )
  const manageStandards = canAppend && can('manage_documents') && !guideBlocked && ownsDocument
  const references = inspectionMode === 'live' && !sr.active && doc.linkedReferences && (
    <ReferenceList
      framed
      rows={doc.linkedReferences}
      onOpen={(id) => {
        if (guideReady()) onNavigate('spec-document', `doc=${encodeURIComponent(id)}`)
      }}
      onManage={
        manageStandards && !focusMode
          ? () => {
              if (!guideReady()) return
              setResource({ scope: documentScope, kind: 'references', action: 'references' })
            }
          : undefined
      }
    />
  )
  const closeCover = () => {
    setResource(null)
    if (doc.purposeKey) void load({ silent: true })
  }
  const canDropFile = canAppend && !writing.editingId && !activeResource && can('write')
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
    if (!libraryAccept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))) {
      const formats = libraryAccept
      emitNotice('toast.raw', 'error', { text: t('spec.attach.accept', { formats }) })
      return
    }
    const row = byId.get(e.target.closest('[data-node-id]')?.dataset.nodeId)
    openResource('files', file, row || selectedNode)
  }
  const addMenuItems = () => {
    const items = toolbarInsertKinds(insertKinds).flatMap((k, i, list) => {
      if (tad && baseKindOf(k) === 'testItem') {
        const anchor = checked.size === 1 ? byId.get(checked.values().next().value) : selectedNode
        if (tadCaseParent(tad, byId, anchor?.id) === null) return []
        return [
          {
            key: k,
            label:
              k === 'testItem-new'
                ? lang === 'en'
                  ? 'Add test'
                  : 'Test ekle'
                : t(INSERT_LABEL_KEYS[k]),
            icon: addIcon(k),
            disabled: !canAddTad,
            separatorBefore: k === 'testItem',
            onSelect: () =>
              onInsert(anchor?.id, anchor?.kind === 'heading' ? 'lastChild' : 'after', k),
          },
        ]
      }
      const where = !selectedNode ? 'end' : inSection && k !== 'heading' ? 'lastChild' : 'after'
      const item = {
        ...addItem(
          k,
          k,
          where,
          k === 'heading' ? headingLabel('spec.insert.section', where) : t(INSERT_LABEL_KEYS[k]),
        ),
        separatorBefore: i > 0 && list.findIndex((x) => EXISTING_KINDS.includes(x)) === i,
      }
      return k === 'heading' && selectedNode
        ? [
            item,
            addItem(
              'subheading',
              'heading',
              'lastChild',
              headingLabel('spec.insert.subheading', 'lastChild'),
            ),
          ]
        : [item]
    })
    if (canAddTadCategory)
      items.unshift({
        key: 'tad-category',
        icon: addIcon('tad-category'),
        label: lang === 'en' ? 'Add category' : 'Kategori ekle',
        onSelect: ctxLatest.current.addTadCategory,
      })
    return items
  }

  // Eski süreçte belge onayı masaüstünde satırda, telefonda "Diğer" sütununda çizilir.
  const approval = classic &&
    (doc.rights?.roundOpen || doc.rights?.completed || doc.approvalRound) && (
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
    )

  // Ana hat bölmesi (geniş ekran) ve çekmecesi (U27) aynı içeriği çizer.
  const jumpToSection = (id, fromDirectory = false) => {
    const target = directory?.targets.get(id)
    if (!target && fromDirectory)
      return goToInsight({ page: 'spec-document', documentId: docId, nodeId: id })
    const overlay = window.matchMedia?.(`(max-width: ${PANEL_OVERLAY_BELOW - 1}px)`)?.matches
    select(target || id, { dismissPanel: overlay })
    if (!target) return jumpTo(id)
    const reveal = new Set([id, target, ...ancestorsOf(byId, target)])
    setCollapsed((prev) => new Set([...prev].filter((x) => !reveal.has(x))))
    setInsightTarget({ scope: documentScope, nodeId: target, anchor: id, block: 'start' })
  }
  const outlineProps = {
    outline,
    reading:
      currentUser?.id && inspectionMode === 'live' && !officeLayout
        ? {
            key: documentScope,
            version: doc.versionLabel || '',
            byId,
            selected: selectedNode,
            sectionId: section?.id || activeHeading,
            onJump: (id) => {
              setOutlineDrawerOpen(false)
              jumpToChange(id)
            },
          }
        : null,
    stats,
    activeId: activeHeading,
    onJump: jumpToSection,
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
  // Süreç bilgisi gelmeden sahibin dokümanı yanlışlıkla salt okunur açılmasın.
  const officeWaiting = Boolean(
    ownsDocument && doc.rights?.qdmsManaged && !workflow.data && !workflow.unavailable,
  )
  const officeEntry = doc.type?.authoringPurpose === 'text' && (
    <ClassicOffice
      key={documentScope + ':' + officeReadEpoch}
      projectId={projectId}
      doc={doc}
      lang={lang}
      canEdit={officeEditable}
      isOwner={ownsDocument}
      sessionRef={officeRef}
      onChanged={setOfficeChanged}
      blocked={paused || inspectionBlocked || Boolean(activeResource) || officeWaiting}
      waiting={officeWaiting}
      autoOpen={officeLayout}
      editRequested={editRequest === documentScope}
      onEditRequestTaken={() => setEditRequest(null)}
      toolbar={officeTools}
      commentsLater={Boolean(doc.rights?.qdmsManaged && workflow.data?.stage === 'draft')}
      onReportError={canReport ? () => setReportFor({ nodeId: null }) : undefined}
      onEditing={setOfficeEditing}
      onHistory={() => openInspection('history')}
      onProperties={canOpenProperties ? () => setPropsOpen(true) : undefined}
      onSaved={() => {
        invalidateSpecDocuments(projectId)
        void load({ silent: true })
        void baselineApi.reload()
        // Süreç bilgisi yeni içeriği görsün: "içerik değişti" uyarısı bayat kalmasın.
        void workflow.refresh(true)
      }}
    />
  )
  // "Yeni dosyayla güncelle": hangi dokümanın neden güncellenemediği içe aktarma ekranıyla aynıdır.
  const updatable =
    onNavigate && can('ingest_document') && can('manage_documents') && !nativeFormat
      ? updateTargets([doc])[0]
      : null
  const fileTarget = updatable && {
    reason: updatable.reason && UPDATE_REASONS[updatable.reason],
  }
  const bulkTests = byId.get(bulkFields?.[0])?.kind === 'testItem'
  const bulkRows = (bulkFields || EMPTY)
    .map((id) => {
      const n = byId.get(id)
      return n?.kind === 'testItem' ? testById.get(n.testCaseId) : reqOf(n?.requirementId)
    })
    .filter(Boolean)
  const removing = bulkRemove ? topLevel(bulkRemove).flatMap(withUnder) : EMPTY
  const removingItems = removing.filter((n) => n.requirementId || n.testCaseId).length
  const bulkRemoveText = [
    t('spec.bulk.removeText', { n: removing.length }),
    removingItems > 0 && t('spec.node.delete.warningItems', { n: removingItems }),
  ]
    .filter(Boolean)
    .join(' ')
  // Salt okunur dokümanda yazara yeni sürüm yolunu söyleyen cümle.
  const versionNote =
    ownsDocument && workflow.data?.local ? nextVersionNote(workflow.data, q) : null

  const notice = {
    data: workflow.data,
    doc,
    owner: ownsDocument,
    managed,
    locked: qdmsLocked,
    office: officeLayout,
    versionNote,
  }
  // Okuyana ek iş çıkmaz: cümle satır tutmaz, kimlik kutusundaki kilitten okunur.
  const found = !ownsDocument && !officeLayout ? documentNotice(notice, t, q) : null
  const readOnlyNote = found?.kind === 'readonly' ? found.text : null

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
        <WritingTermsProvider
          projectId={projectId}
          documentId={doc.id}
          version={glossaryVersion}
          headingId={abbreviationId}
          glossary={showTerms && app.loadedProjectId === projectId ? app.glossary : undefined}
        >
          <div
            ref={liveContentRef}
            className={`flex min-h-0 flex-col ${shell.v2 ? 'h-full' : 'h-[calc(100vh-9rem)]'}`}
            data-testid="spec-document"
            data-print-guard={t('exportUx.printGuard')}
            onDragOver={(event) => {
              if (!fileGesture(event)) return
              event.preventDefault()
              event.dataTransfer.dropEffect = canDropFile ? 'copy' : 'none'
            }}
            onDrop={onFileDrop}
          >
            <DocumentTitleBar
              {...titleBar}
              owner={{
                ...titleBar.owner,
                onOpen: canOpenProperties ? () => setPropsOpen(true) : undefined,
              }}
              pending={<EditsPendingIndicator show={editsPendingShown} />}
              readOnlyNote={readOnlyNote}
              help={
                tableMode && !officeLayout
                  ? { title: t('matrix.mode.table'), text: t('docPage.table.hint') }
                  : undefined
              }
            >
              {officeLayout ? (
                <div className="contents" ref={setOfficeTools} />
              ) : (
                <>
                  <DocModeSwitch
                    value={docMode}
                    onChange={(next) => {
                      setMoreOpen(false)
                      setMode(next)
                    }}
                    blocked={inspectionBlocked}
                    readOnly={modeReads}
                  />
                  {!phone && approval}
                  <DocumentTools slots={toolSlots}>
                    {outlineDrawerShown && (
                      <Button
                        ref={outlineDrawerTriggerRef}
                        variant="ghost"
                        aria-haspopup="dialog"
                        aria-expanded={outlineDrawerOpen}
                        aria-label={t('spec.outline.open')}
                        title={t('spec.outline.open')}
                        onClick={() => setOutlineDrawerOpen(true)}
                        data-gate-free=""
                        data-icon-only=""
                        data-testid="doc-outline-open"
                      >
                        <IconList size={14} />
                        <span>{t('spec.outline.open')}</span>
                      </Button>
                    )}
                    {appearanceInBar && !tableMode && (
                      <div className="flex" data-gate-free="">
                        <WritingPresentation
                          presentation={presentation}
                          variant="ghost"
                          size="md"
                        />
                      </div>
                    )}
                    {canInsert && !tableMode && (
                      <Menu
                        label={t('sn.doc.add')}
                        tooltip={false}
                        items={addMenuItems()}
                        header={addPlace}
                        triggerClassName="ui-focus inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold text-ui-text-2 transition-colors hover:bg-ui-surface-3 hover:text-ui-text"
                        buttonProps={{
                          'data-testid': 'doc-add',
                          'data-icon-only': '',
                          'aria-label': `${t('sn.doc.add')}: ${addPlace}`,
                        }}
                        trigger={
                          <>
                            <IconPlus size={14} />
                            <span>{t('sn.doc.add')}</span>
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
                      toggleProps={{
                        variant: 'ghost',
                        className: moreOpen ? '!bg-ui-accent-soft !text-ui-accent-soft-fg' : '',
                        'data-gate-free': '',
                      }}
                      open={moreOpen}
                      onOpenChange={setMoreOpen}
                    >
                      {phone && approval}
                      {canOpenProperties && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setMoreOpen(false)
                            setPropsOpen(true)
                          }}
                          data-testid="doc-props-open"
                        >
                          <TOOL_ICONS.properties size={14} />
                          {t('spec.props.title')}
                        </Button>
                      )}
                      {!tableMode &&
                        !qdmsLocked &&
                        !sr.active &&
                        !wfLocksDoc &&
                        !paused &&
                        inspectionMode === 'live' && (
                          <BulkTextFormat
                            key={documentScope}
                            checked={checked}
                            selectedNode={selectedNode}
                            visible={visible}
                            env={{
                              projectId,
                              docId,
                              doc,
                              byId,
                              canEditNode,
                              lockOf,
                              reqOf,
                              votesOf,
                              notePolicy,
                              load,
                              refreshApp: app.refresh,
                              blocked: Boolean(
                                fullEdit ||
                                fullPending.current ||
                                writing.editingId ||
                                replaceApi.busy,
                              ),
                            }}
                          />
                        )}
                      {tableMode && (
                        <div
                          ref={setTableTools}
                          className="flex flex-col gap-1.5 border-b border-ui-line pb-2 empty:hidden"
                          data-gate-free=""
                          data-testid="doc-table-tools"
                        />
                      )}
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
                              pdf={pdf}
                              officeAvailable={officeAvailable}
                            />
                          </span>
                          {fileTarget && (
                            <>
                              <Button
                                size="sm"
                                disabled={Boolean(fileTarget.reason)}
                                aria-describedby={
                                  fileTarget.reason ? 'doc-update-reason' : undefined
                                }
                                onClick={() => {
                                  setMoreOpen(false)
                                  onNavigate(
                                    'ingestion',
                                    `revision=1&target=${encodeURIComponent(doc.id)}${tad ? '&tad=1' : ''}`,
                                  )
                                }}
                                data-testid="doc-update-file"
                              >
                                <IconUpload size={14} />
                                {t('doc.updateFromFile')}
                              </Button>
                              {fileTarget.reason && (
                                <p id="doc-update-reason" className="px-1 text-xs text-ui-text-3">
                                  {t('doc.updateFromFile.' + fileTarget.reason)}
                                </p>
                              )}
                            </>
                          )}
                          <Button
                            size="sm"
                            data-testid="doc-attachments"
                            onClick={() => openResource('files')}
                          >
                            <TOOL_ICONS.attachments size={14} />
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
                            <TOOL_ICONS.quality size={14} />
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
                              <TOOL_ICONS.compare size={14} />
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
                                <TOOL_ICONS.derive size={14} />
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
                            {hasRequirementRows && compactWriting && inspectionMode === 'live' && (
                              <div data-gate-free="">
                                <WritingPresentation presentation={presentation} />
                              </div>
                            )}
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
                              <TOOL_ICONS.miniMap size={14} />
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
                              <TOOL_ICONS.focus size={14} />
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
                          {!qdmsLocked && !tableMode && (
                            <Button
                              size="sm"
                              aria-pressed={autosavePref !== false}
                              title={t('ep.auto.pref.hint')}
                              onClick={() => setAutosavePref(autosavePref === false)}
                              data-testid="writing-autosave-pref"
                            >
                              <TOOL_ICONS.autosave size={14} />
                              {t('ep.auto.pref')}
                            </Button>
                          )}
                        </div>
                      </details>
                      <span className="text-center text-xs text-ui-text-3" data-testid="doc-counts">
                        {t('spec.counts', {
                          r: docStats.requirements,
                          h: outline.length,
                          ti: nodes.filter((n) => n.kind === 'testItem').length,
                        })}
                      </span>
                    </ToolPanel>
                  </DocumentTools>
                </>
              )}
              {qdmsPanel}
            </DocumentTitleBar>
            {!officeLayout && officeEntry}

            <CoffeeSnapshot
              scene={scene}
              inside
              onOpen={(event) => {
                select(event.nodeId, { open: true })
                jumpTo(event.nodeId, 'nearest')
              }}
            />
            {sr.banner}
            {!readOnlyNote && (
              <DocumentNotice
                {...notice}
                onResubmit={() => setWorkflowSection('resubmit')}
                onOpenEffective={() => openInspection('history', doc.effective.baselineId)}
              />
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
                  canManageStandards={manageStandards}
                  doc={doc}
                  nodes={nodes}
                  section={{ ...resourceSection, action: activeResource.action }}
                  onClose={() => {
                    setResource(null)
                    if (['links', 'references'].includes(activeResource.action))
                      void load({ silent: true })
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
                      jumpToSection(id)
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
            {printing && canPrint && (
              <SpecPrintView
                doc={doc}
                nodes={nodes}
                directory={directory}
                traceMatrix={traceShown && drawTrace(false)}
                traceHeading={tracePlacement?.headingId}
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
                <IconLock size={14} className="shrink-0" />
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
                <IconEdit size={14} className="shrink-0" />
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
                dockable={panel?.type === ItemReviewPanel || panel?.type === NodePanel}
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
                    {panel &&
                    !focusMode &&
                    selectedNode &&
                    !itemRow &&
                    !baselinesOpen &&
                    !sr.sidePanel ? (
                      <p
                        role="status"
                        data-testid="table-writing-selection"
                        className="px-4 pt-2 text-xs text-ui-text-2"
                      >
                        {lang === 'en'
                          ? 'The panel shows a block from Write that has no table row.'
                          : 'Panelde Yaz görünümünde seçtiğiniz blok açık. Bu blok tabloda yer almıyor.'}
                        <button
                          type="button"
                          data-gate-free=""
                          className="ui-focus ml-2 font-semibold underline"
                          onClick={() => setMode('write')}
                        >
                          {lang === 'en' ? 'Return to write' : 'Yaz görünümüne dön'}
                        </button>
                      </p>
                    ) : null}
                    <Suspense fallback={<SkeletonRows rows={6} label={t('matrix.loading')} />}>
                      <LinkMatrix
                        key={documentScope + ':' + qdmsLocked}
                        embedded
                        focusParentItems
                        readOnly={qdmsLocked || wfLocksDoc}
                        projectId={projectId}
                        documents={[doc, ...documents]}
                        documentsComplete={
                          !documentsLoading && !documentsError && !documentsTruncated
                        }
                        state={tableState}
                        onStateChange={onTableState}
                        defaultPreset={tableDefaults.preset}
                        scopes={tableScopes}
                        toolsTarget={tableTools}
                        includeTests={tableIncludeTests}
                        title={doc.title}
                        onOpenItem={openTableItem}
                        panelItemId={panel && !focusMode ? itemRow?.id : null}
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
                      <OutlinePane>
                        <SpecOutline ref={outlineRef} wide {...outlineProps} />
                      </OutlinePane>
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
                      className="spec-page relative min-h-0 flex-1 overflow-y-auto bg-ui-bg"
                      data-focus-column={focusMode ? '' : undefined}
                      style={columnWidths}
                      data-testid="spec-scroll"
                    >
                      <InsertionSnapshot motion={insertionMotion} byId={byId} />
                      {!referenceId && references}
                      {!abbreviationId && abbreviations}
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
                      {inspectionMode === 'live' && (
                        <WritingDirectory
                          nodes={directory?.rows ?? nodes}
                          onJump={(id) => jumpToSection(id, true)}
                          inPanel={showOutlinePane && !focusMode}
                        />
                      )}
                      {nodes.length === 0 &&
                      visible.length === 0 &&
                      canManage &&
                      !sr.active &&
                      insertKinds.length > 0 ? (
                        <FirstStepHint
                          onFirstItem={addFirstItem}
                          onRequirement={
                            insertKinds.includes('requirement-new')
                              ? () => onInsert(null, 'end', 'requirement-new')
                              : null
                          }
                          onTest={
                            insertKinds.includes('testItem-new') &&
                            !insertKinds.includes('requirement-new')
                              ? () => onInsert(null, 'end', 'testItem-new')
                              : null
                          }
                          canHeading={insertKinds.includes('heading')}
                          onHeading={() => onInsert(null, 'end', 'heading')}
                          onText={
                            insertKinds.includes('text') && !narrativeLocked
                              ? () => onInsert(null, 'end', 'text')
                              : null
                          }
                          textFirst={
                            doc.type?.authoringPurpose === 'text' &&
                            !narrativeLocked &&
                            insertKinds.includes('text')
                          }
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
                          tabIndex={-1}
                          aria-label={doc.title}
                          className={
                            density === 'compact'
                              ? 'space-y-1'
                              : density === 'comfortable'
                                ? 'space-y-3'
                                : 'space-y-2'
                          }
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
                                  foldedSections={n.tadNumber ? collapsed : undefined}

                                  canStructure={canManage && !sr.active}
                                  panelAvailable={!inspectionBlocked}
                                  canEdit={
                                    canEditNode(n) &&
                                    !fullEdit &&
                                    writing.editingId !== n.id &&
                                    (!sr.active || sr.ownsItem(n))
                                  }
                                  density={density}
                                  meta={blockMeta(n)}
                                  epoch={epoch}
                                  entering={Boolean(enteringIds?.has(n.id))}
                                  moved={movedMark?.id === n.id}
                                  traceOld={movedMark?.oldPrev === n.id}
                                />
                                {referenceId === n.id && !collapsed.has(n.id) && references}
                                {abbreviationId === n.id && !collapsed.has(n.id) && abbreviations}
                                {tracePlacement?.headingId === n.id &&
                                  !collapsed.has(n.id) &&
                                  traceMatrix}
                                {appendixId === n.id && !collapsed.has(n.id) && appendices}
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
                      {!tracePlacement?.headingId && remaining <= 0 && traceMatrix}
                      {!appendixId && remaining <= 0 && appendices}
                      {changesShown && (
                        <ChangeNavigator ids={changeIds} current={selectedId} onGo={jumpToChange} />
                      )}
                      {/* Sütunun altında yüzer: seçim yapılınca içerik yerinden oynamaz. */}
                      {!qdmsLocked && inspectionMode === 'live' && checked.size > 0 && (
                        <div className="spec-bulk-bar">
                          <div
                            role="region"
                            aria-label={t('spec.bulk.label')}
                            data-testid="bulk-bar"
                            className="border border-ui-line bg-ui-surface text-[13px] text-ui-text shadow-e3"
                          >
                            <span className="font-semibold">
                              {counted(t, 'spec.bulk.count', checked.size)}
                            </span>
                            <Button
                              size="sm"
                              variant="soft"
                              disabled={![...checked].every((id) => relatedOf(byId.get(id))?.child)}
                              onClick={() => setDeriveIds([...checked])}
                              data-testid="bulk-derive"
                            >
                              {t('spec.act.derive')}
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setChecked(new Set())}>
                              {t('spec.bulk.clear')}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </SplitPane>
            )}
          </div>

          {textMove &&
            textMove.scope === documentScope &&
            canManage &&
            !sr.active &&
            (textMove.ids.length > 1 || (!narrativeLocked && moveOne?.kind === 'text')) && (
              <Modal
                open
                title={
                  textMove.ids.length > 1
                    ? t('spec.bulk.moveTitle', { n: textMove.ids.length })
                    : lang === 'en'
                      ? 'Move to heading'
                      : 'Başlık altına taşı'
                }
                onClose={() => !textMove.busy && setTextMove(null)}
                maxWidth="max-w-lg"
                footer={
                  <>
                    <Button
                      variant="primary"
                      loading={Boolean(textMove.busy)}
                      disabled={!canPlaceText}
                      onClick={() => canPlaceText && confirmMove()}
                    >
                      {lang === 'en' ? 'Move' : 'Taşı'}
                    </Button>
                    <Button disabled={Boolean(textMove.busy)} onClick={() => setTextMove(null)}>
                      {t('common.cancel')}
                    </Button>
                  </>
                }
              >
                <label className="block text-sm font-semibold">
                  {lang === 'en' ? 'Destination heading' : 'Hedef başlık'}
                  <select
                    className="input mt-1 w-full"
                    value={textMove.parent}
                    onChange={(e) =>
                      setTextMove({ ...textMove, parent: e.target.value, before: null })
                    }
                  >
                    <option value="">
                      {lang === 'en' ? 'Document root' : 'Dokümanın en üst düzeyi'}
                    </option>
                    {nodes
                      .filter(
                        (n) =>
                          n.kind === 'heading' &&
                          !n.pendingChange &&
                          !textMove.ids.includes(n.id) &&
                          !ancestorsOf(byId, n.id).some((id) => textMove.ids.includes(id)),
                      )
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.number} {n.heading || t('spec.heading.empty')}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="mt-3 block text-sm font-semibold">
                  {lang === 'en' ? 'Position' : 'Konum'}
                  <select
                    className="input mt-1 w-full"
                    value={textMove.before ?? 'choose-position'}
                    onChange={(e) => setTextMove({ ...textMove, before: e.target.value })}
                  >
                    <option value="choose-position" disabled>
                      {lang === 'en' ? 'Choose position' : 'Konum seçin'}
                    </option>
                    {moveSiblings.map((n, i) => (
                      <option key={n.id} value={n.id}>
                        {i + 1}. {i === 0 ? (lang === 'en' ? 'Start · ' : 'En başa · ') : ''}
                        {lang === 'en' ? 'Before' : 'Öncesine'} — {n.number}{' '}
                        {nodeTitleOf(n) || t('spec.kind.' + n.kind)}
                      </option>
                    ))}
                    <option value="">
                      {moveSiblings.length + 1}. {lang === 'en' ? 'End of section' : 'En sona'}
                    </option>
                  </select>
                </label>
                {moveBlocked && (
                  <p role="alert" className="mt-3 text-sm text-ui-warn">
                    {t('spec.bulk.noPlace')}
                  </p>
                )}
                {textMove.ids.length > 1 && reviewSubmitted && (
                  <div className="mt-3">
                    <ChangeNoteField
                      value={textMove.note}
                      onChange={(note) => setTextMove((m) => m && { ...m, note })}
                      disabled={Boolean(textMove.busy)}
                      required
                    />
                  </div>
                )}
              </Modal>
            )}
          <BulkFieldModal
            open={Boolean(bulkFields)}
            onClose={() => setBulkFields(null)}
            entityType={bulkTests ? 'testcase' : 'requirement'}
            rows={bulkRows}
            noteRequired={reviewSubmitted}
            onDone={() => {
              setChecked(new Set())
              void load({ silent: true })
            }}
          />
          <ReasonModal
            open={Boolean(bulkRemove)}
            onClose={() => setBulkRemove(null)}
            onConfirm={confirmBulkRemove}
            title={windowTitle(t('spec.node.delete.title'))}
            warning={bulkRemoveText}
            required={docRights?.removalReasonRequired !== false}
            hint={t('reason.hint')}
            confirmLabel={t('spec.node.delete.title')}
          />
          <ReportError
            open={Boolean(reportFor) && canReport}
            projectId={projectId}
            docId={docId}
            nodeId={reportFor?.nodeId}
            ownerName={doc.ownerName || t('spec.owner.unknown')}
            onClose={() => setReportFor(null)}
          />
          <InsertDialog
            tadNumber={
              tad && insertDlg?.placement?.parentNodeId
                ? nextTadNumber(nodes, insertDlg.placement, byId)
                : undefined
            }
            tadGroups={
              tad && insertDlg?.placement ? Array.from(tad.caseIds, (id) => byId.get(id)) : EMPTY
            }
            tadParentId={insertDlg?.placement?.parentNodeId}
            onTadGroupChange={changeTadGroup}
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
            transfer={{ source: doc, node: byId.get(transferNodeId) }}
            title={t('spec.transfer.title')}
            subtitle={t('spec.transfer.sub')}
            confirmLabel={t('spec.transfer.confirm')}
            // Yalnız kişinin yazabildiği taslaklar sunulur, sunucu kapalı hedefi zaten geri çevirir.
            documents={documents.filter(
              (d) =>
                d.id !== docId &&
                isListedType(d.type) &&
                d.status !== 'approved' &&
                d.status !== 'obsolete' &&
                !d.approvalCompletedAt &&
                d.rights?.canEditContent !== false,
            )}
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
            title={windowTitle(t(deleteChoice ? 'spec.remove.title' : 'spec.node.delete.title'))}
            itemLabel={
              deleteTarget
                ? [deleteTarget.number, blockName(deleteTarget)].filter(Boolean).join(' ')
                : ''
            }
            warning={trashing ? undefined : deleteWarning}
            required={deleteNeedsReason}
            // Kayıt SİLİNMEZ (yalnız belgedeki yeri kalkar): varsayılan "kalıcı olarak siler" / "Sil" yanlış olur.
            hint={t('reason.hint')}
            confirmDisabled={Boolean(trashBlocked)}
            confirmLabel={t(
              trashing
                ? 'spec.remove.trash'
                : deleteChoice
                  ? 'spec.remove.unfileConfirm'
                  : 'spec.node.delete.title',
            )}
          >
            {deleteChoice && (
              <fieldset className="space-y-2 text-sm text-ui-text">
                <legend className="sr-only">{t('spec.remove.title')}</legend>
                {['unfile', 'trash'].map((mode) => (
                  <label key={mode} className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="remove-mode"
                      className="mt-1"
                      checked={deleteMode === mode}
                      disabled={mode === 'trash' && !mayTrash}
                      onChange={() => setDeleteMode(mode)}
                      data-testid={`remove-${mode}`}
                    />
                    <span>
                      <span className="block font-semibold">{t(`spec.remove.${mode}`)}</span>
                      <span className="block text-xs text-ui-text-2">
                        {t(
                          mode === 'trash' && !mayTrash
                            ? 'spec.remove.trashDenied'
                            : `spec.remove.${mode}Hint`,
                        )}
                      </span>
                    </span>
                  </label>
                ))}
                {trashing && (
                  <div className="rounded-md bg-ui-warn-bg px-3 py-2 text-xs text-ui-text">
                    <TrashItemImpact node={deleteTarget} app={app} blocker={trashBlocked} />
                  </div>
                )}
              </fieldset>
            )}
          </ReasonModal>
          <ReasonModal
            open={Boolean(convertTarget)}
            onClose={() => setConvertTarget(null)}
            onConfirm={confirmConvert}
            title={t(`spec.node.convert.${convertTarget?.to || 'text'}.title`)}
            itemLabel={convertTarget?.n?.requirement?.text_id || ''}
            warning={
              convertTarget?.n.kind === 'requirement'
                ? t(`spec.node.convert.${convertTarget.to}.warning`)
                : undefined
            }
            tone="primary"
            hint={t('reason.hint')}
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
            open={propsOpen && canOpenProperties}
            startWithTerms={propsOpen === 'terms'}
            onClose={() => setPropsOpen(false)}
            projectId={projectId}
            doc={doc}
            members={personnel}
            managed={managed}
            readOnly={processLocked}
            notice={
              workflow.unavailable
                ? q('unavailable')
                : managed
                  ? ownsDocument
                    ? q(processLocked ? 'locked' : 'readOnly')
                    : t('spec.props.ownerOnly')
                  : ''
            }
            waiting={documents.find((d) => d.id === docId)?.waiting}
            stage={headerStage}
            onReopen={classic && canReopenDocument(doc) ? () => setReopenOpen(true) : undefined}
            onSaved={(saved, { glossary, keepOpen } = {}) => {
              if (!keepOpen) setPropsOpen(false)
              // Ad değişti: Word kapağı da yenilendi mi, elle mi düzeltilecek?
              if (saved?.coverTitle === 'updated') emitNotice('spec.title.coverUpdated', 'success')
              if (saved?.coverTitle === 'stale') emitNotice('spec.title.coverStale', 'info')
              invalidateSpecDocuments(projectId)
              if (glossary?.added) app.refresh?.()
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
        </WritingTermsProvider>
      </DiscussionContext.Provider>
    </DocumentProviders>
  )
}
