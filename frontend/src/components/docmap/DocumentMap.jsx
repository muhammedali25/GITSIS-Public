import { motionDuration, sure } from '../../utils/motionTempo.js'
import Mark from '../common/Mark.jsx'
import DocumentDock from '../spec/DocumentDock.jsx'
import { useDocumentShelf } from '../../context/DocumentWindow.jsx'
import { createPortal } from 'react-dom'
import { sampleNode, useCoffeeScene } from '../spec/coffeeScene.js'
import { getSpecDocument } from '../../services/specDocumentsService.js'
import CoffeeSnapshot from '../spec/CoffeeSnapshot.jsx'
// ============================================================================
//  DocumentMap.jsx — Belge haritası: V diyagramının yerine serbest blok diyagramı.
//  "Bir belge yazarım, sonra onu başka bir belgeye bağlarım." (SOZLESME.md §5)
//
//  Katmanlar (alttan üste): nokta ızgarası · çerçeveler (blokların arkasında) · bağlar (SVG,
//  dönüştürülmüş grup) · notlar + bloklar (dönüştürülmüş HTML katmanı: net yazı, gerçek odak) ·
//  hizalama kılavuzları · alan seçimi · araç kümesi, arama, süzgeç çipi, mini harita, paneller.
//  Görünüm = { x, y, k }: ekran = dünya * k + (x, y).
//
//  Etkileşim
//  - Boş alanda sol tuşla alan seç, Shift/Ctrl ile seçime ekle. Tekerlek, orta tuş veya
//    Boşluk + sürükle ile kaydır. Ctrl/⌘ + tekerlek imleç etrafında yakınlaştırır.
//    Dokunmatik: tek parmak kaydırır / blok taşır, iki parmak kıstırır, uzun basma menü.
//  - Blok sürükle: seçimin tamamı birlikte taşınır; diğer blokların kenar / ortalarıyla hizalanınca
//    ince kılavuz belirir ve oraya yaslanır (6 ekran px), yoksa ızgaraya. Konumlar 600 ms bekletilip
//    toplu kaydedilir. Yol hesapları bağ başına önbellekte: kaydırma hiçbir bloğu/bağı yeniden
//    çizmez; sürüklerken yalnız taşınan bloklar ve bağları yeniden hesaplanır.
//  - Shift/Ctrl + tıklama seçime ekler / çıkarır; Ctrl+A tümünü seçer; Escape seçimi kaldırır.
//    Tek blok seçiliyken bütün zinciri vurgulanır (yakın komşular güçlü, uzaktakiler hafif).
//  - Geri al / yinele (Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z; 50 adım, oturum boyunca): taşıma, otomatik
//    düzen, bağ kur / sil / tür, not-çerçeve ekle / taşı / boyutla / sil / metin, renk. Sunucunun
//    reddettiği adım ekranda geri alınır, bildirim çıkar ve yığında yerinde kalır.
//  - Port sürükle: lastik çizgi (A -> B tür sorusu; boş alana: yeni belge oluştur ve bağla).
//  - Sağ tık / Shift+F10 / menü tuşu / uzun basma: bağlam menüsü (blok, bağ, not, boş alan).
//  - Klavye: bloklar konum sırasıyla odaklanır; oklar seçimi taşır (Shift 4 adım); Enter açar;
//    L bağ kipini başlatır; Ctrl+F üstteki aramayı açar; F tam ekran; ? kısayollar.
//  - Salt okur (canEdit=false): kaydır / yakınlaştır / seç / bul / süz / aç; düzenleme yok.
// ============================================================================
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import '../../styles/motion-docmap.css'
import { useLang } from '../../context/LanguageContext.jsx'
import { cloudAddress } from '../../utils/cloudDocument.js'
import { Button, SkeletonRows } from '../ui/index.js'
import EmptyIllustration from '../ui/EmptyIllustration.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import { IconClose, IconMore } from '../common/Icons.jsx'
import { matrixTarget, orphanReportTarget, workbenchTarget } from '../../utils/docLinkTargets.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { emitNotice } from '../../utils/notify.js'
import { readPref, writePref } from '../../utils/uiPrefs.js'
import { stages, stageOf, stageText, documentVersion, comparisonSearch } from '../spec/docStage.js'
import { duplicateSpecDocument } from '../../services/documentMapService.js'
import {
  NODE_H,
  NODE_W,
  boundsOf,
  bowPath,
  chainOf,
  edgePath,
  layoutDocuments,
  nodeRect,
  overlapsAny,
  placeNew,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from './engine/index.js'
import {
  CORNER_BOX,
  ZOOM_BOX,
  centerOn,
  DRAG_THRESHOLD,
  dropOptions,
  fitCards,
  fitViewSafe,
  focusOrder,
  gridPattern,
  interpolatePositions,
  isArrowKey,
  isPendingLink,
  isZoomWheel,
  LABEL_H,
  labelPoint,
  leastCovering,
  linkLabel,
  linkOptions,
  reversedVerification,
  linkTargets,
  localPoint,
  mapCaption,
  moveByKey,
  navigateTo,
  nextCandidate,
  openingView,
  pastThreshold,
  pillWidth,
  placeLabels,
  spreadBows,
  TOUCH_DRAG_THRESHOLD,
  samePositions,
  statusLine,
  unionBox,
  viewPlace,
  edgePan,
  wheelFactor,
  wheelPan,
} from './mapMath.js'
import {
  ANN_LIMIT,
  DOC_COLORS,
  LONG_PRESS_MS,
  alignSnap,
  emptyHistory,
  exportFileName,
  filterActive,
  groupMoved,
  idsInRect,
  movedAnn,
  newAnnotation,
  pinchView,
  pushStep,
  rectFrom,
  resizedAnn,
  frameMembers,
  framesUnder,
  settleOutside,
  slotsInFrame,
  drawFrameRect,
  searchMatches,
  settle,
  takeRedo,
  takeUndo,
  toggleIn,
} from './mapTools.js'
import { buildMapSvg, saveBlob, svgToPng } from './exportMap.js'
import { coveringCards } from './mapCover.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { mapLinksCsv, mapSnapshot, scopeMap } from './mapExchange.js'
import { assertRasterSize, mapColors, printMap } from './mapOutput.js'
import MapExportDialog from './MapExportDialog.jsx'
import { notifyLinkError, useDocumentMap } from './useDocumentMap.js'
import { useMapFilter } from './useMapFilter.js'
import MapNode from './MapNode.jsx'
import { approvalBadgeOf } from './approvalBadge.js'
import { useDocumentPresence } from '../spec/useDocumentPresence.js'
import { usePageShortcuts } from '../shell/shortcuts.js'
import MapEdge, { labelPlace } from './MapEdge.jsx'
import MapImpact from './MapImpact.jsx'
import { documentMenus } from '../../i18n/documentMenus.js'
import MapArrival from './MapArrival.jsx'
import { mapImpact } from './mapImpact.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import MapAnnotation from './MapAnnotation.jsx'
import FrameDeck from './FrameDeck.jsx'
import { diveIntoDeck, useCardSlide } from '../../utils/cardMotion.js'
import { deckPositions, useFoldedFrames, useFrameDecks } from './useFrameDecks.js'
import { useMapMotion } from './useMapMotion.js'
import { linkHit } from './mapPorts.js'
import MapRubber from './MapRubber.jsx'
import { codeOf, mapModifier, remainingCharacters } from './mapText.js'
import MapToolbar from './MapToolbar.jsx'
import MapMinimap from './MapMinimap.jsx'
import MapZoom from './MapZoom.jsx'
import { docName, relationLabel } from '../../utils/documentRelations.js'
import KindPicker from './KindPicker.jsx'
import LinkPopover from './LinkPopover.jsx'
import MapContextMenu from './MapContextMenu.jsx'
import MapFilter from './MapFilter.jsx'
import { useMapFinder } from './mapFinder.js'
import LinksPanel from './LinksPanel.jsx'
import ShortcutSheet from './ShortcutSheet.jsx'
import DuplicateDialog from './DuplicateDialog.jsx'
import { windowTitle } from '../../utils/uiHeading.js'

const DEFAULT_VIEWPORT = { w: 960, h: 560 }
const GLIDE_MS = motionDuration(320)
const ZOOM_STEP = 1.2
const MINIMAP_MIN_DOCS = 4
/** Harita ipucunun en geniş hâli (ekran px); yazı burada iki satırdır. */
const TIP_BOX = { w: 368, h: 58 }
// Düz tekerlek bu kadar süre içinde tuvalle etkileşilmişse haritayı kaydırır (yoksa sayfa kayar).
const HINT_MS = 2600
// Bundan kısa çizim (ekran px) çerçeve oluşturmaz.
const MIN_DRAW_PX = 24
// Dar ekranda küçük harita kartların üstünü örter.
const MINIMAP_MIN_W = 370
const OPEN_HINT_PREF = 'dmOpenHintSeen'
const VIEW_PREF = 'dmView:'
const FLASH_MS = motionDuration(1800)
// Bağlantı listesinin genişliği (LinksPanel.jsx) ve kenar boşluğu: ortalanan bağ listenin solunda kalır.
const LINKS_ROOM = 332
const ORIGIN = { x: 0, y: 0 }
const NO_SEL = { ids: new Set(), primary: null }
const NO_GUIDES = []

// Bağ seçim penceresinin iki ucunu değiştirir.
const flipped = (p) => ({
  ...p,
  fromId: p.toId,
  toId: p.fromId,
  fromPort: p.port,
  port: p.fromPort,
})
const nameOf = (d) => (d ? d.title || d.code || '' : '')
// K1-F8: <select> ve listbox / combobox / option rollerinde harfler (ör. "f") seçenek aramasıdır;
// kısayollar bunları yazma hedefi sayar.
const TYPEAHEAD_ROLES = '[role="listbox"],[role="combobox"],[role="option"]'
const isTyping = (el) =>
  Boolean(
    el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable ||
      el.closest?.(TYPEAHEAD_ROLES)),
  )

/** Geçmiş adımının duyuru etiketi. */
const STEP_LABEL = {
  linkCreate: 'linkCreate',
  linkDelete: 'linkDelete',
  linkKind: 'linkKind',
  linkReverse: 'linkReverse',
  linkName: 'linkName',
  color: 'color',
  annAdd: 'annAdd',
  annDel: 'annDelete',
}
const stepLabel = (s) =>
  s.type === 'move'
    ? s.glide
      ? 'arrange'
      : 'move'
    : s.type === 'ann'
      ? s.what
      : STEP_LABEL[s.type]

// Geçmişteki konumda alan yoksa "hiçbir çerçevenin dışında değil" demektir: geri alırken silinir.
const withOutside = (m) =>
  new Map([...m].map(([id, p]) => [id, { ...p, outsideFrames: p.outsideFrames || [] }]))

// The application provider already remounts on permission changes. Also isolate
// direct project/reader switches while the next map request is still pending.
export default function DocumentMap(props) {
  return <ProjectMap key={JSON.stringify([props.projectId, props.userId])} {...props} />
}

function ProjectMap({
  reading,
  toolbarHost = null,
  hasCreateMenu = false,
  projectId,
  projectName = '',
  canManage = false,
  onOpen,
  onNavigate,
  onCreate,
  onProps,
  canOpenProperties,
  onDelete,
  canDelete = () => true,
  // Doküman kimliği -> sahibi. Harita yanıtı sahibi taşımaz.
  documentOwners = null,
  onChanged,
  onLinked,
  queryFilter = null,
  onClearQuery,
  reloadKey = 0,
  placeHint = null,
  // U1: "Aç" ipucunun bir kez gösterildiği kullanıcı başına saklanır (uiPrefs; kimlik çağırandan).
  userId = null,
  demoAccount,
  // U3: "İlk adımlar"ın bağ adımı her basışta bu sayıyı artırır: harita bağ kurmayı anlatır.
  linkHelpKey = 0,
  onRestoreSteps,
  // Telefon: yakınlaştırma köşede değil araçlardadır; `pageMenu` sayfanın seyrek işlerini taşır.
  compact = false,
  pageMenu = null,
  // Tuvalin altındaki sayfa satırı ("Dokümansız Maddeler") ve kapalıyken kapladığı yükseklik.
  onFailed,
  floorRef = null,
  floor = 0,
}) {
  const { t, lang } = useLang()
  const { glass } = useThemeTraits()
  const labels = documentMenus(lang)
  usePageShortcuts('docmap')
  const shelf = useDocumentShelf()
  const hasShelf = Boolean(shelf?.entries.length)
  const minimizedDocuments = hasShelf ? (
    <div
      className="gx-doc-shelf"
      data-dm-overlay=""
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <DocumentDock {...shelf} reading={reading} />
    </div>
  ) : null
  const map = useDocumentMap({ projectId, reloadKey, placeHint })
  const { links, annotations, canEdit, status, movePositions } = map
  useEffect(() => onFailed?.(status === 'error'), [onFailed, status])
  // Geçici çizgi sunucu tarafından reddedilebilir. Yalnız bu kullanıcının kaydedilmiş bağlarını bildir.
  const hasSavedLink =
    status === 'ready' &&
    links.some((link) => link.id && !isPendingLink(link) && link.createdBy === userId)
  useEffect(() => {
    if (hasSavedLink) onLinked?.()
  }, [hasSavedLink, onLinked])
  const scene = useCoffeeScene({
    projectId,
    demoAccount,
    documents: map.documents,
    enabled: status === 'ready',
  })
  const documents = scene.documents
  const [drawing, setDrawing] = useState(false)
  const [preview, setPreview] = useState(null)
  const [carried, setCarried] = useState(null)
  const frames = useMemo(() => annotations.filter((a) => a.kind === 'frame'), [annotations])
  const [folded, setFolded] = useFoldedFrames(userId, projectId)
  // Katlı çerçevenin gizli alanına bırakılmış kart, çerçeve açılınca yanında görünür.
  const positions = useMemo(
    () =>
      settleOutside(
        carried ? new Map([...map.positions, ...carried]) : map.positions,
        frames,
        folded,
      ),
    [map.positions, carried, frames, folded],
  )
  const uid = useId().replace(/:/g, '')

  const shellRef = useRef(null)
  const rootRef = useRef(null)
  const nodeEls = useRef(new Map())
  const annEls = useRef(new Map())
  useCardSlide(nodeEls, positions, folded)
  const [viewport, setViewport] = useState(DEFAULT_VIEWPORT)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [sel, setSel] = useState(NO_SEL)
  const [dragIds, setDragIds] = useState(null)
  const [pan, setPan] = useState(null) // null | 'ready' | 'active'
  const [linking, setLinking] = useState(null)
  const rubberRef = useRef(null)
  const [picker, setPicker] = useState(null)
  const [edgePop, setEdgePop] = useState(null)
  const [savingNotes, setSavingNotes] = useState(() => new Set())
  const saveEdgeNote = async (id, note) => {
    setSavingNotes((prev) => new Set(prev).add(id))
    try {
      return await map.updateLink(id, { note })
    } finally {
      setSavingNotes((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }
  const [activeEdge, setActiveEdge] = useState(null)
  const [delLink, setDelLink] = useState(null)
  const [glide, setGlide] = useState(null)
  const [live, setLive] = useState('')
  const [wheelHint, setWheelHint] = useState(false)
  // Blok sürüklenirken diğer bağların engel listesi sürükleme başındaki konumlardan (dondurulmuş).
  const [frozen, setFrozen] = useState(null)
  const [hist, setHist] = useState(emptyHistory)
  const [guides, setGuides] = useState(NO_GUIDES)
  const [marquee, setMarquee] = useState(null)
  const [menu, setMenu] = useState(null)
  const [searchQuery, setSearchQuery] = useState('') // üstteki aramada yazılan
  const [flashId, setFlashId] = useState(null)
  const [filterAt, setFilterAt] = useState(null)
  const [helpAt, setHelpAt] = useState(null)
  const [linkList, setLinkList] = useState(() =>
    placeHint?.showLinks ? placeHint.documentId : null,
  )
  // null closes the panel, an empty filter shows all project links.
  const linksOpen = linkList !== null
  const [full, setFull] = useState(false)
  const dock = full ? null : toolbarHost
  const toolbarInset = dock ? 0 : undefined
  const [hoverEdge, setHoverEdge] = useState(null)
  const [hoverNode, setHoverNode] = useState(null)
  const [annSel, setAnnSel] = useState(null)
  const [annEdit, setAnnEdit] = useState(null)
  const [dupDoc, setDupDoc] = useState(null)
  const [filter, setFilter] = useMapFilter()
  const [exportOpen, setExportOpen] = useState(false)
  const exporting = useRef(false)

  // Olay işleyicileri en güncel değerleri ref'ten okur (yeniden bağlanma yok).
  const viewRef = useRef(view)
  viewRef.current = view
  const posRef = useRef(positions)
  posRef.current = positions
  const linksRef = useRef(links)
  linksRef.current = links
  const annRef = useRef(annotations)
  annRef.current = annotations
  // Sağ alt köşede yüzen öğeler: sığdırma altlarında blok bırakmaz.
  const cornerRef = useRef(null)
  // Etiketlerin yeri ve yandan dolanan çizgilerin yanı kartlar dururken seçilir.
  const spots = useRef({ seen: [], at: new Map() })
  const bows = useRef(new Map())
  const linkingRef = useRef(linking)
  linkingRef.current = linking
  const selRef = useRef(sel)
  selRef.current = sel
  const histRef = useRef(hist)
  histRef.current = hist
  const menuRef = useRef(menu)
  menuRef.current = menu
  const gesture = useRef(null)
  // Kenarda kayma döngüsü ve sürüklenen kapağın tıklama sayılmaması.
  const edgeLoop = useRef(0)
  const dragRef = useRef(null)
  const followRef = useRef(null)
  const folderDragged = useRef(false)
  const space = useRef(false)
  const raf = useRef(0)
  const fitted = useRef(false)
  const vpRef = useRef(DEFAULT_VIEWPORT)
  const hinted = useRef(null)
  const wheelHinted = useRef(false)
  const hintTimer = useRef(0)
  const edgeCache = useRef(new Map())
  const skipFocusSelect = useRef(false)
  const touches = useRef(new Map())
  const pressTimer = useRef(0)
  const histBusy = useRef(false)
  // Geri al / yinele yoldayken yapılan düzenleme: dönen adım geçmiş sırasını bozmasın diye düşer.
  const histGen = useRef(0)
  const alias = useRef(new Map())
  const pendingSelect = useRef(null)
  const apiFull = useRef(false)
  const flashTimer = useRef(0)

  const byId = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents])
  const exportDocs = useRef(byId)
  exportDocs.current = byId
  // Klavye (ve DOM) sırası yükleme / otomatik düzen / geri almada yenilenir; sürükleme ya da ok
  // tuşuyla taşırken DOM yeniden sıralanmaz (odaktaki blok yerinden çıkıp odağı kaybetmesin).
  const [orderSeed, setOrderSeed] = useState(0)
  const allIds = useMemo(
    () => focusOrder(documents, posRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [documents, orderSeed],
  )
  const display = glide || positions
  const { groups, owners, lanes, visibleLinks, revealMembers, toggle, previewFold } = useFrameDecks(
    {
      edgeCache,
      projectId,
      userId,
      folded,
      setFolded,
      frames,
      positions: frames.length ? frozen || positions : null,
      byId,
      links,
    },
  )
  const order = useMemo(
    () => (owners.size ? allIds.filter((id) => !owners.has(id)) : allIds),
    [allIds, owners],
  )
  const projected = useMemo(() => deckPositions(display, owners), [display, owners])
  // Katlı çerçevenin gizli alanı boş yer sayılır: oraya konan kart içine girmez, dışarıda kalır.
  // Kapağın altındaki kartların kendi kaydı değişmez.
  const besideFolded = (entries) => {
    const closed = frames.filter((f) => groups.get(f.id)?.folded)
    return [...entries].map(([id, p]) => [
      id,
      {
        x: p.x,
        y: p.y,
        outsideFrames: owners.has(id)
          ? posRef.current.get(id)?.outsideFrames || []
          : framesUnder(p, closed),
      },
    ])
  }
  const placeFree = (near) => {
    const [[, p]] = besideFolded([['new', placeNew(posRef.current, near)]])
    return p.outsideFrames.length ? p : { x: p.x, y: p.y }
  }
  // Düzenleme başlarken yana çekilmiş kartların görünen yeri kalıcı olur (sürüklerken zıplamasınlar).
  // `frameId` taşınacak ya da boyu değişecek çerçevedir: kartlar onun için yeniden sıradan kart olur.
  const keepSettled = (frameId) => {
    const entries = []
    for (const [id, p] of posRef.current) {
      const marked = p.outsideFrames?.includes(frameId)
      if (!marked && p === map.positions.get(id)) continue
      entries.push([
        id,
        { ...p, outsideFrames: (p.outsideFrames || []).filter((f) => f !== frameId) },
      ])
    }
    movePositions(entries)
  }
  const [dropDeck, setDropDeck] = useState(null)
  const pendingFocus = useRef(null)
  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    nodeEls.current.get(pendingFocus.current)?.focus({ preventScroll: true })
    pendingFocus.current = null
  }, [owners])
  const announce = useCallback((msg) => setLive(msg), [])
  const selectedId = sel.ids.size === 1 ? [...sel.ids][0] : null

  // --- Seçim ------------------------------------------------------------------------------------
  const selectOnly = useCallback((id) => {
    setSel((s) => (s.ids.size === 1 && s.ids.has(id) ? s : { ids: new Set([id]), primary: id }))
  }, [])
  const clearSel = useCallback(() => setSel((s) => (s.ids.size ? NO_SEL : s)), [])
  // Kapanan çerçevenin içinde kalan ya da silinen belge seçili kalmaz (sayı ve grup işlemi doğru olsun).
  useLayoutEffect(() => {
    if (status !== 'ready' || !sel.ids.size) return
    const visible = [...sel.ids].filter((id) => byId.has(id) && !owners.has(id))
    const primaryGone = sel.primary && !visible.includes(sel.primary)
    if (visible.length !== sel.ids.size || primaryGone)
      setSel({
        ids: new Set(visible),
        primary: primaryGone ? visible[0] || null : sel.primary,
      })
  }, [status, byId, owners, sel])
  // Kendisi ya da ucundaki belge silinen bağın paneli ve tür seçimi de kapanır.
  useLayoutEffect(() => {
    if (status !== 'ready') return
    const open = edgePop && links.find((l) => l.id === map.resolveId(edgePop))
    if (edgePop && !(byId.has(open?.fromDocumentId) && byId.has(open?.toDocumentId)))
      setEdgePop(null)
    if (picker && ![picker.fromId, picker.toId].every((id) => !id || byId.has(id))) setPicker(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, byId, links, edgePop, picker])

  // --- Görünüm alanı ölçüsü (ResizeObserver; jsdom'da varsayılan) -----------------------------
  const ready = status === 'ready' && documents.length > 0
  const dense = documents.length > 40 || links.length > 60
  const presence = useDocumentPresence({
    projectId,
    userId,
    enabled: ready,
    simulation: scene.people,
  })
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return undefined
    const measure = (entries) => {
      if (el.closest('main[hidden]')) return
      const size = entries?.[0]?.contentRect
      const w = Math.round(size?.width ?? el.clientWidth) || DEFAULT_VIEWPORT.w
      const h = Math.round(size?.height ?? el.clientHeight) || DEFAULT_VIEWPORT.h
      if (vpRef.current.w === w && vpRef.current.h === h) return
      vpRef.current = { w, h }
      setViewport(vpRef.current)
    }
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ready])

  // Cam düzende tuvalin kutusu çizilmez ve kırpılmaz (theme-modern-glass.css): ilk kart üst satırın
  // hemen altında başlar, sonuncusu sayfanın alt çizgisinde biter.
  const loose = glass && Boolean(dock) && !hasShelf
  const openRoom = useCallback(() => {
    const canvas = loose && rootRef.current?.getBoundingClientRect()
    if (!canvas?.height) return {}
    const row = floorRef?.current?.getBoundingClientRect()
    return {
      start: 0,
      spill: floor + 12,
      floor: row?.width ? row.right - canvas.left : 0,
      side: canvas.left,
    }
  }, [loose, floor, floorRef])
  const fitNodes = useCallback(
    (nodes, labels) =>
      fitCards(
        boundsOf(nodes),
        hasShelf ? { ...vpRef.current, h: Math.max(1, vpRef.current.h - 60) } : vpRef.current,
        { top: toolbarInset, corner: cornerRef.current, ...openRoom(), labels },
      ),
    [toolbarInset, hasShelf, openRoom],
  )

  const cardNodes = useCallback(
    () => [...deckPositions(posRef.current, owners)].map(([id, p]) => ({ id, ...p })),
    [owners],
  )
  const labelBounds = () =>
    boundsOf(
      Array.from(spots.current.at.values(), ({ x, y, w }) => ({
        x: x - w / 2,
        y: y - LABEL_H / 2,
        w,
        h: LABEL_H,
      })),
    )
  const wholeMap = useCallback(() => {
    const nodes = cardNodes()
    for (const a of annRef.current) {
      if (groups.get(a.id)?.folded) continue
      nodes.push({ id: a.id, x: a.x, y: a.y, w: a.w, h: a.h })
    }
    return fitNodes(nodes, labelBounds())
  }, [cardNodes, fitNodes, groups])
  const fit = useCallback(() => setView(wholeMap()), [wholeMap])

  // İlk yüklemede her şey görünsün. Yazılar okunmayacaksa kişinin son baktığı yer açılır.
  // Üstteki şeritler geç gelip tuvali kısaltırsa, kişi sayfaya dokunana kadar yeniden hesaplanır.
  const opening = useRef(null)
  const openedAt = useRef(null)
  const opened = useRef(null)
  useEffect(() => {
    const settle = () => {
      opening.current = null
    }
    const events = ['pointerdown', 'keydown', 'wheel']
    for (const type of events)
      window.addEventListener(type, settle, { capture: true, passive: true })
    return () => {
      for (const type of events) window.removeEventListener(type, settle, { capture: true })
    }
  }, [])
  useEffect(() => {
    const again =
      opening.current && opening.current === viewRef.current && openedAt.current !== viewport
    if (!ready || (fitted.current && !again)) return
    fitted.current = true
    openedAt.current = viewport
    const next = openingView(wholeMap(), cardNodes(), vpRef.current, {
      last: userId ? readPref(userId, VIEW_PREF + projectId, null) : null,
      first: order[0],
      top: toolbarInset,
      ...openRoom(),
      labels: labelBounds(),
    })
    // Aynı adımda bir dokümanı öne getiren işlem bu görünümden başlasın.
    viewRef.current = next
    opening.current = next
    opened.current = next
    setView(next)
  }, [ready, wholeMap, cardNodes, order, toolbarInset, openRoom, userId, projectId, viewport])
  // Kişinin baktığı yer haritadan ayrılırken saklanır. Haritayı hiç oynatmadıysa saklanacak yer yoktur:
  // sonraki açılış pencerenin o günkü boyuna göre yeniden kurulur.
  useEffect(() => {
    if (!userId) return undefined
    const save = () => {
      if (fitted.current && viewRef.current !== opened.current)
        writePref(userId, VIEW_PREF + projectId, viewPlace(viewRef.current, vpRef.current))
    }
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [userId, projectId])

  /** Bloğu (görünmüyorsa) ortaya alır. */
  const reveal = useCallback((id, force = false) => {
    const p = posRef.current.get(id)
    if (!p) return
    const v = viewRef.current
    const s = worldToScreen(v, p)
    const vp = vpRef.current
    const outside = s.x < 0 || s.y < 0 || s.x + NODE_W * v.k > vp.w || s.y + NODE_H * v.k > vp.h
    if (outside || force) setView(centerOn(v, { x: p.x + NODE_W / 2, y: p.y + NODE_H / 2 }, vp))
  }, [])

  // Haritadan oluşturulan / çoğaltılan belge: seçilir, odaklanır, görünmüyorsa ortaya alınır.
  useEffect(() => {
    if (!ready) return
    let id = null
    if (pendingSelect.current && byId.has(pendingSelect.current)) {
      id = pendingSelect.current
      pendingSelect.current = null
    } else if (placeHint?.documentId && hinted.current !== placeHint.documentId) {
      if (!byId.has(placeHint.documentId)) return
      hinted.current = placeHint.documentId
      id = placeHint.documentId
    }
    if (!id) return
    if (revealMembers(new Set([id]))) pendingFocus.current = id
    selectOnly(id)
    reveal(id)
    nodeEls.current.get(id)?.focus({ preventScroll: true })
  }, [ready, placeHint, byId, viewport, reveal, selectOnly, revealMembers])

  // --- U1: seçili blokta "Aç" + bir kerelik görünür ipucu ---------------------------------------
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const [openHintSeen, setOpenHintSeen] = useState(() =>
    Boolean(readPref(userId, OPEN_HINT_PREF, false)),
  )
  const openHintSeenRef = useRef(openHintSeen)
  openHintSeenRef.current = openHintSeen
  const markOpenHintSeen = useCallback(() => {
    if (openHintSeenRef.current) return
    openHintSeenRef.current = true
    setOpenHintSeen(true)
    writePref(userId, OPEN_HINT_PREF, true)
  }, [userId])
  /** Belgeyi açar (Aç düğmesi, çift tık, Enter, menü); açan kullanıcı ipucunu artık görmez. */
  const openDocument = useCallback(
    (doc) => {
      if (!doc) return
      markOpenHintSeen()
      onOpenRef.current?.(doc)
    },
    [markOpenHintSeen],
  )
  // Resolve the visible row and its item together so the normal readable link opens the correct panel.
  const jumpRequest = useRef(0)
  const openActivity = useCallback(
    async (doc, entry) => {
      if (!doc || !onNavigate) return
      const canvas = rootRef.current
      const request = ++jumpRequest.current
      try {
        const { nodes } = await getSpecDocument(projectId, doc.id)
        if (canvas !== rootRef.current || request !== jumpRequest.current) return
        const target = entry.nodeId
          ? nodes.find((n) => n.id === entry.nodeId)
          : sampleNode(nodes, entry.sample)
        if (!target) return emitNotice('docLive.gone', 'info')
        const query = new URLSearchParams({ doc: doc.id, node: target.id })
        const item = target.requirementId || target.testCaseId
        if (item) query.set('item', item)
        markOpenHintSeen()
        onNavigate('spec-document', query.toString())
      } catch {
        if (canvas === rootRef.current && request === jumpRequest.current)
          emitNotice('docLive.gone', 'info')
      }
    },
    [projectId, onNavigate, markOpenHintSeen],
  )
  // İpucu ilk seçimde görünür; seçim kalkınca bir daha gösterilmez.
  const openHintFor = useRef(null)
  const tipSpot = useRef(null)
  useEffect(() => {
    if (openHintSeen) return
    if (selectedId) openHintFor.current = selectedId
    else if (openHintFor.current) markOpenHintSeen()
  }, [selectedId, openHintSeen, markOpenHintSeen])

  // --- U3: bağ kurmayı anlatan ipucu; seçili ya da kullanıcının kendi bloğu seçilip odaklanır, L hemen
  // çalışır. Başkasının dokümanı kendiliğinden seçilmez.
  const [linkTip, setLinkTip] = useState(false)
  const ownDocumentId =
    documents.find((d) => userId && documentOwners?.get(d.id) === userId)?.id || null
  const linkHelpSeen = useRef(0)
  useEffect(() => {
    if (!linkHelpKey || !ready || linkHelpSeen.current === linkHelpKey) return
    linkHelpSeen.current = linkHelpKey
    setLinkTip(true)
    if (documents.length < 2) return
    const id = selRef.current.primary || ownDocumentId
    if (!id) return
    if (revealMembers(new Set([id]))) pendingFocus.current = id
    selectOnly(id)
    reveal(id)
    nodeEls.current.get(id)?.focus({ preventScroll: true })
  }, [linkHelpKey, ready, documents.length, ownDocumentId, selectOnly, reveal, revealMembers])
  useEffect(() => {
    if (linking) setLinkTip(false)
  }, [linking])

  // --- Tekerlek (passive:false) -----------------------------------------------------------
  useEffect(() => {
    const el = rootRef.current
    if (!el) return undefined
    const onWheel = (e) => {
      setHoverEdge(null)
      if (e.target?.closest?.('[data-dm-overlay]')) return
      // Keep the rectangle's screen and world coordinates in sync during a drag.
      e.preventDefault()
      if (gesture.current) return
      if (isZoomWheel(e)) {
        const pt = localPoint(e, el.getBoundingClientRect())
        // Kıstırma küçük adımlar gönderir (|deltaY| < 40 px): duyarlılık artırılır.
        const dy = !e.deltaMode && Math.abs(e.deltaY) < 40 ? e.deltaY * 6 : e.deltaY
        setView((v) => zoomAt(v, pt, wheelFactor(dy, e.deltaMode)))
        return
      }
      if (!wheelHinted.current) {
        wheelHinted.current = true
        setWheelHint(true)
        clearTimeout(hintTimer.current)
        hintTimer.current = setTimeout(() => setWheelHint(false), HINT_MS)
      }
      const d = wheelPan(e)
      setView((v) => ({ ...v, x: v.x + d.x, y: v.y + d.y }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [ready])

  useEffect(
    () => () => {
      clearTimeout(hintTimer.current)
      clearTimeout(pressTimer.current)
      clearTimeout(flashTimer.current)
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf.current)
    },
    [],
  )

  // Otomatik düzen kaydırması: ara kareler yalnız ekranda; kayıt hedef konumladır.
  const glideTo = useCallback(
    (from, to) => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf.current)
      if (dense || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
        setGlide(null)
        return
      }
      let start = null
      const step = (now) => {
        if (start == null) start = now
        const p = (now - start) / sure(GLIDE_MS)
        if (p >= 1) {
          setGlide(null)
          return
        }
        setGlide(interpolatePositions(from, to, p))
        raf.current = requestAnimationFrame(step)
      }
      setGlide(interpolatePositions(from, to, 0))
      raf.current = requestAnimationFrame(step)
    },
    [dense],
  )

  // --- Geri al / yinele -------------------------------------------------------------------
  const pushHistory = useCallback((step) => {
    histGen.current += 1
    setHist((h) => pushStep(h, step))
  }, [])
  /** Silinip yeniden kurulan bağ / notun güncel kimliği. */
  const rid = (id) => {
    let x = id
    const seen = new Set()
    while (alias.current.has(x) && !seen.has(x)) {
      seen.add(x)
      x = alias.current.get(x)
    }
    return map.resolveId(x)
  }
  // Adımın hedefi (bağ / not / belge) artık yoksa adım yapılamaz: 'gone' döner, adım yığından düşer.
  const linkGone = (id) => !links.some((l) => l.id === rid(id))
  const annGone = (id) => !annotations.some((a) => a.id === rid(id))
  const onlyExisting = (m) => {
    const ids = new Set(documents.map((d) => d.id))
    return new Map([...m].filter(([id]) => ids.has(id)))
  }
  const runStep = async (step, dir) => {
    const fwd = dir === 'redo'
    switch (step.type) {
      case 'move': {
        // Silinmiş belge konum kaydını tümden reddettirir (404): yalnız var olan belgeler taşınır.
        const to = withOutside(onlyExisting(fwd ? step.after : step.before))
        const from = onlyExisting(fwd ? step.before : step.after)
        if (!to.size) return 'gone'
        map.flush()
        movePositions(to)
        if (step.glide) {
          glideTo(new Map([...posRef.current, ...from]), new Map([...posRef.current, ...to]))
          setOrderSeed((n) => n + 1)
        }
        return map.flush(from)
      }
      case 'linkCreate':
      case 'linkDelete': {
        const create = step.type === 'linkCreate' ? fwd : !fwd
        if (create) {
          // Silmeyi geri alma: bağ ilk kurulma zamanıyla geri gelir (en eski bağ = belgenin üst
          // belgesi değişmesin). Sunucu yalnız manage_documents yetkisinde uygular.
          const body = step.createdAt
            ? { ...step.body, restoreOf: { createdAt: step.createdAt } }
            : step.body
          const l = await map.createLink(body)
          if (l) alias.current.set(step.id, l.id)
          return Boolean(l)
        }
        // Silme gerekçesi kullanıcının yazdığıdır. Bağ kurmayı geri almak (U13: bağ bu oturumda,
        // bu haritada kuruldu) gerekçe sormaz: denetim kaydına "Geri alındı" yazılır.
        if (linkGone(step.id)) return 'gone'
        const reason = step.reason || t('eksikA.dmap.undoReason')
        return map.deleteLink(rid(step.id), reason).catch((err) => {
          notifyLinkError(err)
          return false
        })
      }
      case 'linkReverse':
      case 'linkName':
      case 'linkKind':
        if (linkGone(step.id)) return 'gone'
        return Boolean(await map.updateLink(rid(step.id), fwd ? step.after : step.before))
      case 'color': {
        const colors = onlyExisting(fwd ? step.after : step.before)
        if (!colors.size) return 'gone'
        return map.setDocColors(colors)
      }
      case 'ann':
        if (annGone(step.id)) return 'gone'
        if (step.groupBefore)
          return map.moveFrame(
            rid(step.id),
            fwd ? step.after : step.before,
            fwd ? step.before : step.after,
            withOutside(onlyExisting(fwd ? step.groupAfter : step.groupBefore)),
            onlyExisting(fwd ? step.groupBefore : step.groupAfter),
          )
        return map.updateAnnotation(rid(step.id), fwd ? step.after : step.before)
      case 'annAdd':
      case 'annDel': {
        const create = step.type === 'annAdd' ? fwd : !fwd
        if (create) {
          const old = rid(step.id)
          const a = await map.createAnnotation(step.body)
          if (a) {
            alias.current.set(step.id, a.id)
            // Geri gelen çerçevenin kimliği yenidir: dışında bırakılmış kartlar yine dışında kalır.
            movePositions(
              [...posRef.current]
                .filter(([, p]) => p.outsideFrames?.includes(old))
                .map(([id, p]) => [
                  id,
                  { ...p, outsideFrames: p.outsideFrames.map((f) => (f === old ? a.id : f)) },
                ]),
            )
          }
          return Boolean(a)
        }
        if (annGone(step.id)) return 'gone'
        return map.deleteAnnotation(rid(step.id))
      }
      default:
        return false
    }
  }
  const travel = async (dir) => {
    if (histBusy.current || !canEdit || delLink) return
    const taken = dir === 'undo' ? takeUndo(histRef.current) : takeRedo(histRef.current)
    if (!taken) return
    histBusy.current = true
    histRef.current = taken.history
    setHist(taken.history)
    const gen = histGen.current
    let ok = false
    try {
      ok = await runStep(taken.step, dir)
    } catch {
      ok = false
    }
    histBusy.current = false
    const what = t(`dmap.step.${stepLabel(taken.step)}`)
    if (ok === 'gone') {
      // Hedef artık yok: adım yığına dönmez (geri al sonsuza dek ona takılmaz) ve söylenir.
      announce(t('tur2.dmap.stepGone', { what }))
      emitNotice('tur2.dmap.stepGone', 'info', { what })
      return
    }
    // Bu arada yeni düzenleme yapıldıysa yinele yığını zaten silindi; adım geri konmaz.
    if (gen === histGen.current) setHist((h) => settle(h, taken.step, dir, ok))
    if (ok)
      announce(
        t(dir === 'undo' ? 'dmap.history.undone' : 'dmap.history.redone', {
          what: t(`dmap.step.${stepLabel(taken.step)}`),
        }),
      )
  }
  const undo = () => travel('undo')
  const redo = () => travel('redo')

  // Otomatik düzen son konumlara sığdırarak biter (kayma sürerken "Sığdır" da son konumları kullanır:
  // posRef kaydedilen konumlardır, ekrandaki ara kareler değil).
  const arrange = () => {
    // Katlı çerçevelerin içi olduğu gibi kalır, kapakları da dolu yer sayılır.
    const visible = documents.filter((d) => !owners.has(d.id))
    const before = new Map([...positions].filter(([id]) => !owners.has(id)))
    const decks = [...groups.values()].filter((g) => g.folded).map((g) => g.at)
    const laid = layoutDocuments(visible, links)
    for (const [id, p] of decks.length ? [...laid] : [])
      if (overlapsAny(p, decks))
        laid.set(
          id,
          placeNew([...decks, ...[...laid].filter(([k]) => k !== id).map(([, o]) => o)], p),
        )
    const next = new Map(besideFolded(laid))
    if (!samePositions(before, next)) {
      movePositions(next)
      glideTo(before, next)
      setOrderSeed((n) => n + 1)
      pushHistory({ type: 'move', glide: true, before, after: next })
      setView(fitNodes([...deckPositions(new Map([...positions, ...next]), owners).values()]))
    }
    announce(t('dmap.arrange.done'))
  }

  const zoomBy = (factor) =>
    setView((v) => zoomAt(v, { x: viewport.w / 2, y: viewport.h / 2 }, factor))

  // --- Tam ekran (Fullscreen API sayfayı, CSS sınıfı haritayı kaplatır) ----------------------
  const fullRef = useRef(full)
  fullRef.current = full
  const toggleFull = useCallback(() => {
    if (fullRef.current) {
      if (apiFull.current && typeof document !== 'undefined' && document.fullscreenElement)
        document.exitFullscreen?.().catch?.(() => {})
      apiFull.current = false
      setFull(false)
      return
    }
    setFull(true)
    const el = document.documentElement
    const req = el?.requestFullscreen?.()
    if (req && typeof req.then === 'function')
      req.then(
        () => {
          apiFull.current = true
        },
        () => {
          apiFull.current = false
        },
      )
  }, [])
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && apiFull.current) {
        apiFull.current = false
        setFull(false)
      }
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  // CSS yedeği: harita odakta olmasa da Escape tam ekrandan çıkarır (açık pencere yoksa).
  useEffect(() => {
    if (!full) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || apiFull.current) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      toggleFull()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [full, toggleFull])
  // F kısayolu: odak haritanın dışında ya da araç çubuğundayken de çalışır (tuvalin kendi
  // işleyicisi olayı zaten ele aldıysa defaultPrevented olur ve burada yinelenmez).
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (typeof e.key !== 'string' || e.key.toLowerCase() !== 'f') return
      if (isTyping(e.target)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      e.preventDefault()
      toggleFull()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [toggleFull])

  // --- Türetilmiş görünüm durumları -------------------------------------------------------
  const linkCounts = useMemo(() => {
    const m = new Map()
    for (const l of links) {
      m.set(l.fromDocumentId, (m.get(l.fromDocumentId) || 0) + 1)
      m.set(l.toDocumentId, (m.get(l.toDocumentId) || 0) + 1)
    }
    return m
  }, [links])
  const statuses = useMemo(() => {
    const m = new Map()
    for (const d of documents) {
      const s = statusLine(d, links, byId)
      const stage = stageText(stageOf(d), t)
      const host = d.cloudUrl && (cloudAddress(d.cloudUrl)?.host || t('spec.cloud.invalid'))
      const detail =
        host && s.short !== 'dmap.shortSuspect' ? host : s.key && t(s.short || s.key, s.params)
      m.set(d.id, {
        tone: s.tone,
        text: host || [stage, s.key && t(s.key, s.params)].filter(Boolean).join(' · '),
        lead: detail && !host ? stage : '',
        short: detail || stage,
      })
    }
    return m
  }, [documents, links, byId, t])
  // Bağı yalnız kaynak dokümanın sahibi kurar, değiştirir ve kaldırır. Başkasının dokümanından
  // başlatılan bağ kişinin kendi dokümanından kurulur. Sahip bilinmiyorsa kararı sunucu verir.
  const foreign = useMemo(() => {
    const out = new Set()
    for (const { id } of documents) {
      const owner = documentOwners?.get(id)
      if (owner !== undefined && owner !== userId) out.add(id)
    }
    return out
  }, [documents, documentOwners, userId])
  // Onaydaki ya da onaylı dokümanın bağları da kilitlidir.
  const lockedDocs = useMemo(
    () => new Set(documents.filter((d) => d.locked).map((d) => d.id)),
    [documents],
  )
  const canBeSource = useCallback(
    (id) => !foreign.has(id) && !lockedDocs.has(id),
    [foreign, lockedDocs],
  )
  const sourceReason = (...ids) =>
    ids.some((id) => lockedDocs.has(id) && !foreign.has(id)) ? 'locked' : 'owner'
  const dropInfo = (from, to) => {
    const info = dropOptions(linksRef.current, from, to, canBeSource)
    return info.reason === 'owner' ? { ...info, reason: sourceReason(from, to) } : info
  }
  const canStartLink = (id) => canBeSource(id) || order.some(canBeSource)
  const sayReason = (reason) => {
    announce(t(`dmap.reason.${reason}`))
    emitNotice(`dmap.reason.${reason}`, 'info')
  }
  const linkFrom = linking?.fromId || null
  const targets = useMemo(() => {
    if (!linkFrom || !canEdit || !byId.has(linkFrom) || owners.has(linkFrom)) return null
    return linkTargets(links, linkFrom, order, canBeSource)
  }, [linkFrom, canEdit, byId, owners, order, links, canBeSource])
  const hitNodes = useMemo(() => {
    if (!targets) return []
    const nodes = order.map((id) => ({ id, ...display.get(id) }))
    for (const group of groups.values()) if (group.count) nodes.push({ ...group.at, stack: true })
    return nodes
  }, [targets, order, display, groups])
  const impactClose = useRef(null)
  const [impact, setImpact] = useState(null)
  const canTrace = ready && selectedId && byId.has(selectedId) && !linking && !linksOpen
  const trace =
    canTrace && impact?.origin === selectedId && impact.byId === byId && impact.source === links
      ? impact.traces[impact.direction]
      : null
  const showMinimap =
    !compact &&
    documents.length >= MINIMAP_MIN_DOCS &&
    viewport.w >= (hasShelf ? 490 : MINIMAP_MIN_W) &&
    viewport.h >= (linksOpen ? 440 : 240) &&
    (!trace || viewport.w >= 600)
  // Köşe grubu cam düzende araç çubuğunun sağ kenarına ve sayfanın alt çizgisine oturur (tuvalin
  // görünmeyen 1 piksellik kenarlığı düşülür); tuvalin kutusu çiziliyse köşesinden 12 piksel içeridedir.
  // Rafta doküman varken de köşesinden ayrılmaz; raf solda, köşe grubunun yanında biter.
  const cornered = glass && Boolean(dock)
  const cornerBottom = cornered ? -floor - 1 : hasShelf ? 72 : 12
  const useCorner = !compact || (viewport.h >= 300 && !linksOpen && !trace && !hasShelf)
  const cornerHeight = !useCorner
    ? 0
    : (showMinimap ? CORNER_BOX : ZOOM_BOX).h - (cornered ? floor : 0)
  cornerRef.current =
    cornerHeight > 0 ? { w: (showMinimap ? CORNER_BOX : ZOOM_BOX).w, h: cornerHeight } : null
  const showZoom = useCorner && (!trace || viewport.w >= 600)
  // Açılan paneller aynı kenarlara oturur: liste sağda köşe grubunun 12 piksel üstünde biter, iz
  // solda tuvalin altına yaslanır; telefonda ikisi de tam genişliktedir.
  const panelEdge = loose ? -1 : 12
  const panelBottom = hasShelf ? 72 : panelEdge
  const panelTop = full ? 70 : panelEdge
  const listBottom = compact ? panelBottom : cornerBottom + (showMinimap ? CORNER_BOX : ZOOM_BOX).h
  const panelWidth = compact && {
    left: panelEdge,
    right: panelEdge,
    width: 'auto',
    maxWidth: 'none',
  }
  const arranging = Boolean(glide)
  // Fit only the active route, above the review and minimap. User panning
  // remains free until the panel or canvas actually changes size.
  useLayoutEffect(() => {
    if (!trace?.steps.size || arranging) return
    const panel = impactClose.current?.closest('.dm-impact')
    if (!panel) return
    let lastHeight
    const frameRoute = () => {
      const height = panel.offsetHeight
      if (height === lastHeight) return
      lastHeight = height
      const bottom = Math.max(cornerHeight, height + 12) + (hasShelf ? 60 : 0)
      const cards = [...trace.docs.keys()]
        .filter((id) => posRef.current.has(id))
        .map((id) => ({ id, ...posRef.current.get(id) }))
      // A vertical link's badge and a detour can extend beyond both cards.
      // SVG group bounds use map units, independent of the current zoom.
      let bounds = boundsOf(cards)
      const edges = rootRef.current?.querySelectorAll('.dm-edge[data-impact-step]')
      for (const edge of edges ?? []) {
        const box = edge.getBBox?.()
        if (!box || (!box.width && !box.height)) continue
        bounds = unionBox(bounds, { x: box.x, y: box.y, w: box.width, h: box.height })
      }
      const area = { w: viewport.w, h: Math.max(1, viewport.h - bottom) }
      setView(fitViewSafe(bounds, area, { pad: 18, top: toolbarInset }))
    }
    frameRoute()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(frameRoute)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [trace, viewport, cornerHeight, toolbarInset, hasShelf, arranging, lang])
  useEffect(() => {
    if (!trace && impact) setImpact(null)
  }, [impact, trace])
  const toggleImpact = () => {
    if (!canTrace) return
    if (trace) return setImpact(null)
    const traces = {
      down: mapImpact(selectedId, byId, links),
      up: mapImpact(selectedId, byId, links, 'up'),
    }
    revealMembers(traces.down.docs)
    setImpact({ origin: selectedId, byId, source: links, traces, direction: 'down' })
  }
  // Zincir vurgusu (madde 14): tek blok seçiliyken.
  const chain = useMemo(
    () => trace || (linking || !selectedId ? null : chainOf(selectedId, links)),
    [trace, linking, selectedId, links],
  )
  // Süzgeçler (madde 6, 17) ve arama (madde 3): soluklaşan bloklar / bağlar.
  const matches = useMemo(
    () => searchMatches(documents, allIds, searchQuery),
    [searchQuery, documents, allIds],
  )
  const faded = useMemo(() => {
    const docs = new Set()
    for (const d of documents) {
      if (
        filter.statuses.has(stageOf(d)) ||
        (filter.statuses.has('in_review') && d.status === 'in_review')
      )
        docs.add(d.id)
      else if (queryFilter?.ids && !queryFilter.ids.has(d.id)) docs.add(d.id)
    }
    const linkIds = new Set()
    for (const l of links)
      if (filter.kinds.has(l.kind) || docs.has(l.fromDocumentId) || docs.has(l.toDocumentId))
        linkIds.add(l.id)
    if (searchQuery.trim()) {
      const hit = new Set(matches)
      for (const d of documents) if (!hit.has(d.id)) docs.add(d.id)
    }
    return { docs, links: linkIds }
  }, [documents, links, filter, queryFilter, searchQuery, matches])
  const motion = useMapMotion(
    selectedId,
    trace,
    chain,
    visibleLinks,
    faded,
    Boolean(!ready || linking || dragIds || glide || picker),
    uid,
  )
  const hoverLinks = useMemo(() => {
    if (!hoverNode) return null
    return new Set(
      links
        .filter((l) => l.fromDocumentId === hoverNode || l.toDocumentId === hoverNode)
        .map((l) => l.id),
    )
  }, [hoverNode, links])
  const locale = lang === 'tr' ? 'tr-TR' : 'en'
  // Blok metinleri yalnız veri değişince yeniden kurulur (kaydırma/sürükleme karelerinde değil).
  const nodeText = useMemo(() => {
    const m = new Map()
    for (const d of documents) {
      const approval = d.cloudUrl || d.milestone ? null : approvalBadgeOf(d.approval, t)
      const caption = mapCaption(d, t)
      const aria = t('dmap.node.aria', {
        title: nameOf(d),
        status: d.cloudUrl
          ? t('spec.cloud.open')
          : stageText(stageOf(d), t).toLocaleLowerCase(locale),
        items: caption.label,
        links: linkCounts.get(d.id) || 0,
      })
      m.set(d.id, {
        aria: [
          aria,
          approval?.text,
          !d.cloudUrl && t('dmap.version', { label: documentVersion(d) }),
        ]
          .filter(Boolean)
          .join(' · '),
        caption,
        approval,
      })
    }
    return m
  }, [documents, linkCounts, t, locale])
  const edgeLabel = useCallback(
    (l) =>
      t('dmap.edge.aria', {
        from: docName(byId.get(l.fromDocumentId)),
        to: docName(byId.get(l.toDocumentId)),
        kind: relationLabel(t, l),
      }),
    [byId, t],
  )
  const edgeLabels = useMemo(() => {
    const m = new Map()
    for (const l of links) {
      const rules = Array.isArray(l.missingRules) && l.missingRules.length > 0
      const cov =
        l.coverage?.percent != null
          ? ` · ${t('dmap.edge.coverage', { n: l.coverage.percent, covered: l.coverage.covered ?? 0, total: l.coverage.total ?? 0 })}`
          : ''
      m.set(l.id, edgeLabel(l) + (rules ? ` · ${t('dmap.edge.missingRules')}` : '') + cov)
    }
    return m
  }, [links, edgeLabel, t])
  const annLabels = useMemo(
    () => ({
      frameDefault: t('dmap.frame.default'),
      framePlaceholder: t('dmap.frame.placeholder'),
      noteEmpty: t('dmap.note.empty'),
      notePlaceholder: t('dmap.note.placeholder'),
      hint: t('dmap.note.hint'),
      noteKeys: t('ux262.b.noteKeys', { mod: mapModifier(t) }),
      remaining: (text, limit) => remainingCharacters(t, text, limit),
      resize: t('dmap.ann.resize'),
      edit: t('dmap.ann.edit'),
      frameAria: (text) => t('dmap.frame.aria', { text }),
      noteAria: (text) => t('dmap.note.aria', { text }),
    }),
    [t],
  )
  // Engel listesi: kayma (otomatik düzen) karelerinde yok; sürüklemede dondurulmuş, sürüklenenler hariç.
  const obstacleSrc = dragIds && frozen ? frozen : glide ? null : positions
  const obstacles = useMemo(() => {
    if (!obstacleSrc) return null
    const out = []
    for (const [id, p] of deckPositions(obstacleSrc, owners))
      if (!dragIds?.has(id)) out.push(nodeRect(p))
    return out
  }, [obstacleSrc, dragIds, owners])
  useEffect(() => {
    const ids = new Set(links.map((l) => l.id))
    for (const id of edgeCache.current.keys()) if (!ids.has(id)) edgeCache.current.delete(id)
  }, [links])
  // Bağ yolu bağ başına önbellekte: uçların konum nesneleri, şerit ve engel listesi aynıysa aynı
  // nesne döner (MapEdge memo'su kaydırma/sürükleme karelerinde yeniden çizmez).
  const routeOf = (l) => {
    const a = owners.get(l.fromDocumentId)?.at || display.get(l.fromDocumentId)
    const b = owners.get(l.toDocumentId)?.at || display.get(l.toDocumentId)
    const lane = lanes.get(l.id) || 0
    const bow = bows.current.get(l.id)
    const c = edgeCache.current.get(l.id)
    const same = c && c.a === a && c.b === b && c.lane === lane && c.obs === obstacles
    if (same && c.bow === bow) return c
    const from = nodeRect(a || ORIGIN)
    const to = nodeRect(b || ORIGIN)
    const base = same ? c.base : edgePath(from, to, obstacles, { lane })
    const around = bow && base.fromPort === base.toPort && bowPath(from, to, obstacles, bow)
    const route = { a, b, lane, bow, obs: obstacles, from, to, base, ep: around || base }
    edgeCache.current.set(l.id, route)
    return route
  }
  const geoOf = (l) => routeOf(l).ep
  // Sürüklerken yer aranmaz: çizgi yanını, etiket çizgi üzerindeki payını korur.
  if (!dragIds && !glide) {
    const shown = visibleLinks.filter((l) => byId.has(l.fromDocumentId) && byId.has(l.toDocumentId))
    const seen = [lang, compact, obstacles, ...shown.flatMap((l) => [l, routeOf(l).base])]
    const last = spots.current.seen
    if (seen.length !== last.length || seen.some((value, i) => value !== last[i])) {
      const labels = shown.map((l) => {
        const { name, percent, text } = linkLabel(l, relationLabel(t, l), lang)
        return {
          id: l.id,
          w: pillWidth(text, l.suspect > 0),
          short: name && percent ? pillWidth(percent, l.suspect > 0) : 0,
          left: l.missingRules?.length ? 20 : 0,
        }
      })
      // Telefonda kavis dar kalır, etiketi kartların arasına iner.
      const routes = shown.map((l, i) => {
        const { base, from, to, lane } = routeOf(l)
        return { id: l.id, ep: base, from, to, lane, w: compact ? 0 : labels[i].w }
      })
      bows.current = spreadBows(routes, obstacles || [])
      spots.current = {
        seen,
        at: placeLabels(
          shown.map((l, i) => ({ ...labels[i], ep: geoOf(l) })),
          obstacles || [],
        ),
      }
    }
  }
  // Yolu değişmeyen bağın etiketi de aynı nesnedir: sürükleme karesinde öbür bağlar yeniden çizilmez.
  const spotOf = (l) => {
    const route = routeOf(l)
    const { ep } = route
    const spot = spots.current.at.get(l.id)
    if (!spot) return ep.mid
    if (spot.ep === ep) return spot
    if (route.spot !== spot) {
      route.spot = spot
      route.label = { ...spot, ...labelPoint(ep, spot.t, spot.nudge) }
    }
    return route.label
  }
  // Saydam kart: altında yazı ya da çizgi kalan kart dolu çizilir. Kayma karelerinde son sonuç kalır.
  const covered = useRef(null)
  if (!glass) covered.current = null
  else if (!glide) {
    const lines = visibleLinks
      .filter((l) => byId.has(l.fromDocumentId) && byId.has(l.toDocumentId))
      .map((l) => {
        const ep = geoOf(l)
        return { ...ep, label: labelPlace(ep, l, Boolean(trace), spotOf(l)) }
      })
    const open = annotations.filter((a) => !groups.get(a.id)?.folded)
    const closed = [...groups.values()].filter((g) => g.folded)
    const places = new Map(closed.map((g) => [g.key, g.at]))
    covered.current = coveringCards(
      [...order, ...places.keys()],
      new Map([...positions, ...places]),
      { annotations: open, lines },
    )
  }
  const pickEdge = useCallback((link) => {
    setPicker(null)
    setMenu(null)
    setEdgePop(link.id)
  }, [])
  const clearHover = useCallback(() => {
    setHoverEdge(null)
    setHoverNode(null)
  }, [])
  useEffect(() => {
    window.addEventListener('blur', clearHover)
    document.addEventListener('visibilitychange', clearHover)
    return () => {
      window.removeEventListener('blur', clearHover)
      document.removeEventListener('visibilitychange', clearHover)
    }
  }, [clearHover])
  const onEdgeHover = useCallback((id) => {
    if (!id || !gesture.current) setHoverEdge(id)
  }, [])
  const onNodeHover = useCallback((id) => {
    if (id) setHoverEdge(null)
    if (!id || !gesture.current) setHoverNode(id)
  }, [])

  // --- İşaretçi -------------------------------------------------------------------------
  const cancelLinking = useCallback(
    (say = true) => {
      const g = gesture.current
      if (g?.type === 'link') {
        gesture.current = null
        clearTimeout(pressTimer.current)
        if (rootRef.current?.hasPointerCapture?.(g.pointerId))
          rootRef.current.releasePointerCapture(g.pointerId)
      }
      setLinking(null)
      if (say) announce(t('dmap.live.cancel'))
    },
    [announce, t],
  )
  useEffect(() => {
    if (linkFrom && !targets) cancelLinking(false)
  }, [linkFrom, targets, cancelLinking])

  // Kişi seçtiği kaynağın sahibi değilse pencere izin verilen yönde açılır.
  const askKind = (pick) => setPicker(canBeSource(pick.fromId) ? pick : flipped(pick))

  // The context menu and the L shortcut share one target selection mode.
  const pickLinkTarget = (to, point) => {
    if (!linking?.keyboard || !canEdit || !to || !targets?.has(to)) return
    const info = dropInfo(linking.fromId, to)
    if (!info.valid) {
      sayReason(info.reason)
      return
    }
    const p = posRef.current.get(to) || ORIGIN
    const anchor = point ?? worldToScreen(viewRef.current, { x: p.x, y: p.y + NODE_H + 8 })
    setLinking(null)
    askKind({ mode: 'link', fromId: linking.fromId, toId: to, anchor })
  }

  const finishLinkDrop = (fromId, pt, fromPort) => {
    const world = screenToWorld(viewRef.current, pt)
    setLinking(null)
    if (!targets || !canEdit || !byId.has(fromId) || owners.has(fromId)) return
    const hit = linkHit(world, viewRef.current.k, hitNodes, targets)
    if (hit?.blocked) return
    const hover = hit?.id
    if (hover === fromId) return
    if (hover) {
      const opts = dropInfo(fromId, hover)
      if (!opts.valid) {
        sayReason(opts.reason)
        return
      }
      askKind({ mode: 'link', fromId, fromPort, toId: hover, anchor: pt, port: hit.port })
      return
    }
    if (canManage && onCreate) setPicker({ mode: 'create', fromId, fromPort, anchor: pt, world })
  }

  const toggleDeck = useCallback(
    (group) => {
      if (folderDragged.current || gesture.current || drawing || linking || annEdit || glide)
        return false
      clearHover()
      setMenu(null)
      setPicker(null)
      setEdgePop(null)
      setAnnSel(null)
      setImpact(null)
      toggle(group)
      return true
    },
    [drawing, linking, annEdit, glide, clearHover, toggle],
  )

  /** Bağlam menüsü: hedefe göre blok / not / bağ / boş alan. */
  const openMenuAt = (target, pt) => {
    setPicker(null)
    const edgeEl = target?.closest?.('[data-edge-id]')
    if (edgeEl) {
      setMenu(null)
      edgeEl.focus?.({ preventScroll: true })
      setEdgePop(edgeEl.getAttribute('data-edge-id'))
      return
    }
    setEdgePop(null)
    const nodeEl = target?.closest?.('[data-node-id]')
    if (nodeEl) {
      const id = nodeEl.getAttribute('data-node-id')
      if (!selRef.current.ids.has(id)) selectOnly(id)
      nodeEls.current.get(id)?.focus({ preventScroll: true })
      setMenu({ mode: 'node', id, anchor: pt })
      return
    }
    const annEl = target?.closest?.('[data-ann-id]')
    if (annEl) {
      const id = annEl.getAttribute('data-ann-id')
      setAnnSel(id)
      if (canEdit) {
        annEls.current.get(id)?.focus({ preventScroll: true })
        setMenu({ mode: 'ann', id, anchor: pt })
      }
      return
    }
    setMenu({ mode: 'canvas', anchor: pt, world: screenToWorld(viewRef.current, pt) })
  }

  /** Tarayıcı odaklanan kartı göstermek için tuvali kaydırırsa harita kayar, tuval yerinde kalır. */
  const onCanvasScroll = (e) => {
    const root = rootRef.current
    const { scrollLeft: x, scrollTop: y } = root
    if (e.target !== root || (!x && !y)) return
    root.scrollLeft = 0
    root.scrollTop = 0
    const focused = document.activeElement?.closest('[data-node-id],[data-ann-id],[data-edge-id]')
    if (focused?.dataset.nodeId) reveal(focused.dataset.nodeId)
    else if (focused) setView((v) => ({ ...v, x: v.x - x, y: v.y - y }))
  }

  const onContextMenu = (e) => {
    // Sürüklerken sağ tık menü açmaz; sürükleme sürer.
    if (gesture.current?.started && gesture.current.type !== 'link') {
      e.preventDefault()
      return
    }
    if (
      e.shiftKey ||
      e.defaultPrevented ||
      !e.currentTarget.contains(e.target) ||
      e.target.closest?.(
        'input,button,label,textarea,select,[contenteditable],a,img,[role="menu"]',
      ) ||
      (!window.getSelection()?.isCollapsed && window.getSelection()?.containsNode?.(e.target, true))
    )
      return
    if (drawing) {
      e.preventDefault()
      cancelDrawing()
      return
    }
    if (
      e.target?.closest?.('[data-dm-overlay]') ||
      (!canEdit && e.target.closest?.('[data-ann-id]'))
    )
      return
    e.preventDefault()
    if (linkingRef.current) {
      cancelLinking()
      return
    }
    openMenuAt(e.target, localPoint(e, rootRef.current.getBoundingClientRect()))
  }

  /** Taşıma sürüklemesinin bitişi: geçmişe adım + durum temizliği. */
  const finishNodeDrag = (g, cancelled) => {
    setDragIds(null)
    setDropDeck(null)
    setFrozen(null)
    setGuides(NO_GUIDES)
    // Yarıda kesilen taşıma (Escape, sistemin aldığı dokunma) kartı bırakmaz, yerine döndürür.
    if (cancelled) return movePositions(withOutside(g.startPos))
    const after = new Map()
    let moved = false
    for (const [id, p] of g.startPos) {
      const now = posRef.current.get(id)
      if (now) after.set(id, now)
      if (now && (now.x !== p.x || now.y !== p.y)) moved = true
    }
    if (!moved) return
    const deck = groups.get(g.deck)
    if (deck) {
      diveIntoDeck(
        [...g.startPos.keys()].map((id) => nodeEls.current.get(id)),
        annEls.current.get(deck.frame.id)?.closest('.dm-deck') ||
          rootRef.current?.querySelector(`[data-testid="dm-fold-${deck.frame.id}"]`),
      )
      dropIntoDeck(deck, g)
    } else pushHistory({ type: 'move', before: g.startPos, after })
  }

  /** Katlı çerçevenin üstüne bırakılan kartlar içine girer; yer yoksa çerçeve aşağı uzar. */
  const dropIntoDeck = ({ frame }, g) => {
    const now = posRef.current
    const { placed, h } = slotsInFrame(frame, [...g.startPos.keys()], now)
    const grown = { ...frame, h }
    const closed = frames.filter((f) => f.id !== frame.id && groups.get(f.id)?.folded)
    const groupBefore = new Map(g.startPos)
    const groupAfter = new Map()
    for (const [id, p] of placed)
      groupAfter.set(id, { ...p, outsideFrames: framesUnder(p, closed) })
    // Uzayan çerçeve, altındaki yabancı kartları içine almaz.
    const inside = h > frame.h ? frameMembers(frame, now) : null
    if (inside)
      for (const [id, p] of now) {
        if (placed.has(id) || inside.has(id) || p.outsideFrames?.includes(frame.id)) continue
        if (!framesUnder(p, [grown]).length) continue
        groupBefore.set(id, p)
        groupAfter.set(id, { ...p, outsideFrames: [...(p.outsideFrames || []), frame.id] })
      }
    const before = { x: frame.x, y: frame.y, w: frame.w, h: frame.h }
    const after = { ...before, h }
    // İçeri giren kart kapanır, odağı da onunla kaybolurdu: Ctrl+Z haritada çalışmaya devam etsin.
    rootRef.current?.focus({ preventScroll: true })
    announce(
      t('dmap.live.intoFrame', { n: placed.size, name: frame.text || t('dmap.frame.default') }),
    )
    map.moveFrame(frame.id, after, before, groupAfter, groupBefore).then((ok) => {
      if (ok)
        pushHistory({
          type: 'ann',
          what: 'annMove',
          id: frame.id,
          before,
          after,
          groupBefore,
          groupAfter,
        })
      else movePositions(withOutside(g.startPos))
    })
  }

  const beginDrawing = () => {
    if (!canEdit || annotations.length >= ANN_LIMIT) return
    setMenu(null)
    clearSel()
    setAnnSel(null)
    setEdgePop(null)
    setDrawing(true)
    requestAnimationFrame(() => rootRef.current?.focus({ preventScroll: true }))
  }
  const cancelDrawing = () => {
    const g = gesture.current
    if (g?.type === 'draw') {
      gesture.current = null
      if (rootRef.current?.hasPointerCapture?.(g.pointerId))
        rootRef.current.releasePointerCapture(g.pointerId)
    }
    setDrawing(false)
    setPreview(null)
  }
  const saveAnnMove = (id, before, after, groupBefore, groupAfter) => {
    const grouped = Boolean(groupBefore?.size)
    const save = grouped
      ? map.moveFrame(id, after, before, groupAfter, groupBefore)
      : map.updateAnnotation(id, after, { before })
    save.then((ok) => {
      if (ok)
        pushHistory({
          type: 'ann',
          what: 'annMove',
          id,
          before,
          after,
          ...(grouped ? { groupBefore, groupAfter } : {}),
        })
    })
  }
  const onPointerDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return
    // Katlı çerçevenin kapağı düğmedir ama sürüklenince klasör gibi içindekilerle taşınır.
    const deckId = canEdit && e.target?.closest?.('.dm-deck[data-folded]')?.dataset.deckId
    if (!deckId && e.target?.closest?.('[data-dm-overlay]')) return
    const root = rootRef.current
    const rect = root.getBoundingClientRect()
    const pt = localPoint(e, rect)
    const touch = e.pointerType === 'touch'
    if (linking?.keyboard && e.button === 0 && !space.current) {
      e.preventDefault()
      const target = e.target.closest?.('[data-node-id]')?.getAttribute('data-node-id')
      if (!target || target === linking.fromId) cancelLinking()
      else pickLinkTarget(target, pt)
      return
    }
    if (drawing && canEdit && e.button === 0) {
      if (gesture.current) return
      e.preventDefault()
      root.focus({ preventScroll: true })
      gesture.current = {
        type: 'draw',
        start: pt,
        from: screenToWorld(viewRef.current, pt),
        pointerId: e.pointerId,
        rect,
        started: false,
      }
      root.setPointerCapture?.(e.pointerId)
      return
    }
    if (touch) {
      touches.current.set(e.pointerId, pt)
      // Üçüncü parmak yeni hareket başlatmaz.
      if (touches.current.size > 2) return
      if (touches.current.size === 2) {
        // İkinci parmak: süren hareket biter, kıstırma başlar.
        clearTimeout(pressTimer.current)
        const g = gesture.current
        if (g?.type === 'node' && g.started) finishNodeDrag(g)
        if (g?.type === 'ann') {
          map.setAnnotationLocal(g.id, g.startAnn)
          setCarried(null)
        }
        if (g?.type === 'link') setLinking(null)
        const [a0, b0] = [...touches.current.values()]
        gesture.current = { type: 'pinch', startView: viewRef.current, a0, b0, rect }
        setPan(null)
        return
      }
    }
    const nodeEl = e.target?.closest?.('[data-node-id]')
    const id = nodeEl ? nodeEl.getAttribute('data-node-id') : null
    const annEl = e.target?.closest?.('[data-ann-id]')
    const annId = annEl ? annEl.getAttribute('data-ann-id') : null
    const fromPort = e.target?.closest?.('[data-port]')?.dataset.port
    const primary = e.button === 0 && !space.current
    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    setEdgePop(null)
    setMenu(null)
    if (deckId && primary) {
      const { frame } = groups.get(deckId)
      gesture.current = {
        type: 'ann',
        rect,
        id: deckId,
        mode: 'move',
        folder: true,
        members: frameMembers(frame, posRef.current),
        start: pt,
        startAnn: { x: frame.x, y: frame.y, w: frame.w, h: frame.h },
        started: false,
        pointerId: e.pointerId,
      }
      return
    }
    if (touch && primary) {
      const target = e.target
      clearTimeout(pressTimer.current)
      pressTimer.current = setTimeout(() => {
        const g = gesture.current
        if (!g || g.started || g.type === 'pinch' || menuRef.current) return
        gesture.current = null
        if (g.type === 'link') setLinking(null)
        openMenuAt(target, pt)
      }, LONG_PRESS_MS)
    }
    if (fromPort && id && canEdit && primary) {
      e.preventDefault()
      if (!root.contains(document.activeElement)) root.focus({ preventScroll: true })
      gesture.current = { type: 'link', rect, id, fromPort, start: pt, pointerId: e.pointerId }
      root.setPointerCapture?.(e.pointerId)
      setPicker(null)
      setLinking({
        fromId: id,
        fromPort,
        point: screenToWorld(viewRef.current, pt),
        hoverId: id,
        keyboard: false,
      })
      return
    }
    if (id && primary && additive) {
      // Shift / Ctrl + tıklama: seçime ekle / çıkar (odak seçimi yeniden kurmasın).
      skipFocusSelect.current = true
      setSel((s) => {
        const ids = toggleIn(s.ids, id)
        return { ids, primary: ids.has(id) ? id : ids.size ? [...ids][ids.size - 1] : null }
      })
      setAnnSel(null)
      return
    }
    if (annId && primary) {
      setAnnSel(annId)
      clearSel()
      const grip = e.target.closest('[data-ann-grip]') || e.target.closest('[data-ann-handle]')
      const ann = annRef.current.find((a) => a.id === annId)
      if (canEdit && grip && ann && annEdit !== annId) {
        gesture.current = {
          type: 'ann',
          rect,
          id: annId,
          mode: e.target.closest('[data-ann-handle]') ? 'resize' : 'move',
          direction: grip.getAttribute('data-ann-handle') || 'se',
          members:
            ann.kind === 'frame' && !grip.hasAttribute('data-ann-handle')
              ? frameMembers(ann, posRef.current)
              : null,
          start: pt,
          startAnn: { x: ann.x, y: ann.y, w: ann.w, h: ann.h },
          started: false,
          pointerId: e.pointerId,
        }
        return
      }
    }
    if (id && canEdit && primary) {
      const s = selRef.current
      const ids = s.ids.has(id) && s.ids.size > 1 ? [...s.ids] : [id]
      const startPos = new Map()
      for (const x of ids) {
        const p = posRef.current.get(x)
        if (p) startPos.set(x, p)
      }
      if (startPos.has(id))
        gesture.current = {
          type: 'node',
          rect,
          id,
          ids: new Set(startPos.keys()),
          start: pt,
          startPos,
          started: false,
          pointerId: e.pointerId,
        }
      return
    }
    if (!id && !annId && primary && !touch) {
      e.preventDefault()
      root.focus({ preventScroll: true })
      gesture.current = {
        type: 'marquee',
        rect,
        start: pt,
        additive,
        started: false,
        pointerId: e.pointerId,
      }
      root.setPointerCapture?.(e.pointerId)
      return
    }
    if (e.button === 1 || space.current || !id) e.preventDefault()
    gesture.current = {
      type: 'pan',
      rect,
      start: pt,
      startView: viewRef.current,
      started: false,
      pointerId: e.pointerId,
      onNode: Boolean(id || annId),
      nodeId: primary ? id : null,
    }
  }

  const onPointerMove = (e) => {
    const g = gesture.current
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      const pt0 = localPoint(e, g?.rect ?? rootRef.current.getBoundingClientRect())
      touches.current.set(e.pointerId, pt0)
      if (g?.type === 'pinch' && touches.current.size >= 2) {
        const [a1, b1] = [...touches.current.values()]
        setView(pinchView(g.startView, g.a0, g.b0, a1, b1))
        return
      }
    }
    if (!g || g.type === 'pinch') return
    if (g.pointerId != null && g.pointerId !== e.pointerId) return
    g.last = localPoint(e, g.rect)
    g.slack = e.pointerType === 'touch' ? TOUCH_DRAG_THRESHOLD : DRAG_THRESHOLD
    dragTo(g)
    if (g.started && !edgeLoop.current)
      edgeLoop.current = requestAnimationFrame((time) => followRef.current(time))
  }

  // Kart, çerçeve ya da bağ kenara sürüklenince harita o yöne kayar.
  const followEdge = (now) => {
    const g = gesture.current
    const last = edgeLoop.at
    edgeLoop.current = 0
    edgeLoop.at = 0
    if (!g?.started || !['node', 'ann', 'link', 'draw'].includes(g.type)) return
    const step = edgePan(g.start, g.last, vpRef.current)
    if (!step.x && !step.y) return
    const t = last ? Math.min(3, (now - last) / 16) : 1
    const v = viewRef.current
    viewRef.current = { ...v, x: v.x - step.x * t, y: v.y - step.y * t }
    setView(viewRef.current)
    dragRef.current(g)
    edgeLoop.at = now
    edgeLoop.current = requestAnimationFrame((time) => followRef.current(time))
  }

  const dragTo = (g) => {
    let pt = g.last
    if (!g.started && !pastThreshold(g.start, pt, g.slack)) return
    if (g.type === 'link') {
      const world = screenToWorld(viewRef.current, pt)
      const hit = linkHit(world, viewRef.current.k, hitNodes, targets)
      const hoverId = hit?.id || null
      if (!g.started) {
        g.started = true
        clearTimeout(pressTimer.current)
      }
      if (
        linking?.hoverId === hoverId &&
        linking?.port === hit?.port &&
        linking?.blocked === hit?.blocked
      ) {
        const option = targets?.get(hoverId)
        if (!option?.valid || option.reverseOnly) rubberRef.current?.move(world)
        return
      }
      setLinking((l) =>
        l ? { ...l, point: world, hoverId, port: hit?.port, blocked: hit?.blocked } : l,
      )
      return
    }
    if (!g.started) {
      g.started = true
      clearTimeout(pressTimer.current)
      rootRef.current?.setPointerCapture?.(g.pointerId)
      g.grab = screenToWorld(viewRef.current, g.start)
      if (g.type === 'node') {
        keepSettled()
        setFrozen(posRef.current)
        setDragIds(g.ids)
        // Hizalama adayları: taşınmayan bloklar (sürükleme boyunca sabit).
        g.others = []
        for (const [oid, p] of posRef.current) if (!g.ids.has(oid)) g.others.push(nodeRect(p))
      } else if (g.type === 'ann') keepSettled(g.folder ? undefined : g.id)
      else if (g.type === 'pan') setPan('active')
    }
    const k = viewRef.current.k
    if (g.type === 'node' || g.type === 'ann') {
      // Taşınan şey harita alanının dışına çıkmaz (panelin altında kaybolmasın). Ölçü tutulan dünya
      // noktasıdır: harita kayınca ya da yakınlaşınca da işaretçinin altında kalır.
      const { w, h } = vpRef.current
      const inside = { x: Math.min(w, Math.max(0, pt.x)), y: Math.min(h, Math.max(0, pt.y)) }
      const world = screenToWorld(viewRef.current, inside)
      pt = { x: g.start.x + (world.x - g.grab.x) * k, y: g.start.y + (world.y - g.grab.y) * k }
    }
    if (g.type === 'node') {
      const sp = g.startPos.get(g.id)
      const raw = {
        x: sp.x + (pt.x - g.start.x) / k,
        y: sp.y + (pt.y - g.start.y) / k,
        w: NODE_W,
        h: NODE_H,
      }
      const res = alignSnap(raw, g.others, k)
      const cur = posRef.current.get(g.id)
      if (!cur || cur.x !== res.x || cur.y !== res.y)
        movePositions(besideFolded(groupMoved(g.startPos, res.x - sp.x, res.y - sp.y)))
      const world = screenToWorld(viewRef.current, g.last)
      const over = [...groups.values()].find(
        ({ folded: closed, at }) =>
          closed &&
          world.x >= at.x &&
          world.x <= at.x + NODE_W &&
          world.y >= at.y &&
          world.y <= at.y + NODE_H,
      )
      g.deck = over?.frame.id
      setDropDeck(g.deck || null)
      const key = res.guides.map((x) => `${x.axis}${x.at}|${x.from}|${x.to}`).join(';')
      if (key !== g.guideKey) {
        g.guideKey = key
        setGuides(res.guides.length ? res.guides : NO_GUIDES)
      }
    } else if (g.type === 'draw') {
      g.box = drawFrameRect(g.from, screenToWorld(viewRef.current, pt))
      setPreview(g.box)
    } else if (g.type === 'ann') {
      const patch =
        g.mode === 'resize'
          ? resizedAnn(g.startAnn, g.start, pt, k, g.direction)
          : movedAnn(g.startAnn, g.start, pt, k)
      g.patch = patch
      if (g.folder) {
        g.groupAfter = folderMoved(g, patch)
        setCarried(g.groupAfter)
      } else if (g.members?.size) {
        g.groupAfter = new Map(
          besideFolded(groupMoved(g.members, patch.x - g.startAnn.x, patch.y - g.startAnn.y)),
        )
        setCarried(g.groupAfter)
      }
      map.setAnnotationLocal(g.id, patch)
    } else if (g.type === 'marquee') {
      setMarquee(rectFrom(g.start, pt))
    } else {
      setView({
        ...g.startView,
        x: g.startView.x + pt.x - g.start.x,
        y: g.startView.y + pt.y - g.start.y,
      })
    }
  }

  dragRef.current = dragTo
  followRef.current = followEdge
  useEffect(() => () => cancelAnimationFrame(edgeLoop.current), [])

  /** Taşınan katlı çerçeve: içindekiler birlikte gider, altında kalan kartlar dışarıda kalır. */
  const folderMoved = (g, { x, y }) => {
    const closed = frames.filter((f) => f.id !== g.id && groups.get(f.id)?.folded)
    const ids = new Set(closed.map((f) => f.id))
    const moved = new Map()
    for (const [id, p] of groupMoved(g.members, x - g.startAnn.x, y - g.startAnn.y)) {
      const kept = (g.members.get(id).outsideFrames || []).filter((f) => !ids.has(f))
      moved.set(id, { ...p, outsideFrames: [...kept, ...framesUnder(p, closed)] })
    }
    g.groupBefore = new Map(g.members)
    const area = { ...g.startAnn, id: g.id, x, y }
    for (const [id, p] of map.positions) {
      if (moved.has(id) || p.outsideFrames?.includes(g.id) || !framesUnder(p, [area]).length)
        continue
      g.groupBefore.set(id, p)
      moved.set(id, { ...p, outsideFrames: [...(p.outsideFrames || []), g.id] })
    }
    return moved
  }

  /** Escape: süren sürükleme başladığı yere döner, geçmişe yazılmaz. */
  const abortDrag = () => {
    const g = gesture.current
    if (!g || !(g.type === 'link' || (g.started && (g.type === 'node' || g.type === 'ann'))))
      return false
    endGesture({ pointerId: g.pointerId }, true)
    if (g.type !== 'link') announce(t('dmap.live.dragCancelled'))
    return true
  }

  /** Dokunulan kart tek başına seçilir. Odak kartta kalmışsa odak olayı gelmez, seçim burada yapılır. */
  const tapNode = (id) => {
    const { ids } = selRef.current
    if (ids.size === 1 && ids.has(id)) return
    setAnnSel(null)
    selectOnly(id)
  }

  const endGesture = (e, cancelled = false) => {
    clearTimeout(pressTimer.current)
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
    const g = gesture.current
    if (g?.type === 'pinch') {
      // Kalan parmak haritayı kaydırmayı sürdürür; üç parmaktan ikisi kalırsa yakınlaştırma sürer.
      const [first, second] = [...touches.current]
      const startView = viewRef.current
      if (second) gesture.current = { ...g, startView, a0: first[1], b0: second[1] }
      else if (first)
        gesture.current = {
          type: 'pan',
          rect: g.rect,
          start: first[1],
          startView,
          started: false,
          pointerId: first[0],
          onNode: true,
        }
      else gesture.current = null
      return
    }
    if (!g || (g.pointerId != null && g.pointerId !== e.pointerId)) return
    gesture.current = null
    const root = rootRef.current
    if (root?.hasPointerCapture?.(e.pointerId)) root.releasePointerCapture(e.pointerId)
    if (g.type === 'link') {
      const end = localPoint(e, g.rect)
      // Kapıya yalnız tıklamak bağ başlatmaz.
      if (cancelled || !(g.started || pastThreshold(g.start, end))) setLinking(null)
      else finishLinkDrop(g.id, end, g.fromPort)
      return
    }
    if (g.type === 'node') {
      if (g.started) finishNodeDrag(g, cancelled)
      else if (!cancelled) tapNode(g.id)
      return
    }
    if (g.type === 'draw') {
      setPreview(null)
      if (cancelled) setDrawing(false)
      // Kayan bir tıklama küçücük çerçeve bırakmasın.
      else if (g.box && canEdit && pastThreshold(g.start, localPoint(e, g.rect), MIN_DRAW_PX)) {
        setDrawing(false)
        addAnnotation('frame', g.box)
      }
      return
    }
    if (g.type === 'ann') {
      setCarried(null)
      if (cancelled) {
        map.setAnnotationLocal(g.id, g.startAnn)
        return
      }
      if (g.started && g.patch) {
        const before = {}
        for (const k of Object.keys(g.patch)) before[k] = g.startAnn[k]
        const after = g.patch
        const changed = Object.keys(after).some((k) => after[k] !== before[k])
        if (g.folder) {
          // Sürüklemenin ardından gelen tıklama çerçeveyi açmasın.
          folderDragged.current = true
          setTimeout(() => (folderDragged.current = false), 0)
        }
        if (changed) saveAnnMove(g.id, before, after, g.groupBefore || g.members, g.groupAfter)
      }
      return
    }
    if (g.type === 'marquee') {
      setMarquee(null)
      if (cancelled) return
      if (!g.started) {
        if (!g.additive) {
          clearSel()
          setAnnSel(null)
          setPicker(null)
        }
        return
      }
      const end = localPoint(e, g.rect)
      const a = screenToWorld(viewRef.current, g.start)
      const b = screenToWorld(viewRef.current, end)
      const ids = idsInRect(posRef.current, rectFrom(a, b)).filter((id) => !owners.has(id))
      const all = new Set(g.additive ? [...selRef.current.ids, ...ids] : ids)
      setAnnSel(null)
      setPicker(null)
      setSel({
        ids: all,
        primary: ids[ids.length - 1] || (g.additive ? selRef.current.primary : null),
      })
      announce(t('dmap.live.selected', { n: all.size }))
      return
    }
    if (g.started) setPan(space.current ? 'ready' : null)
    else if (g.nodeId && !cancelled) tapNode(g.nodeId)
    else if (!g.onNode && !cancelled) {
      clearSel()
      setAnnSel(null)
      setPicker(null)
    }
  }

  // --- Klavye ---------------------------------------------------------------------------
  const focusNode = (id) => nodeEls.current.get(id)?.focus({ preventScroll: true })

  const announceCandidate = (fromId, id) => {
    const info = dropInfo(fromId, id)
    announce(
      t('dmap.live.candidate', {
        title: nameOf(byId.get(id)),
        state: info.valid ? t('dmap.live.candidateOk') : t(`dmap.reason.${info.reason}`),
      }),
    )
  }

  const startLinking = (id) => {
    if (!canStartLink(id)) {
      sayReason(sourceReason(id))
      return
    }
    selectOnly(id)
    setEdgePop(null)
    setLinking({ fromId: id, keyboard: true, candidateId: null, point: null, hoverId: null })
    announce(t('dmap.live.linkStart', { from: nameOf(byId.get(id)) }))
    focusNode(id)
  }

  useMapFinder({
    root: () => rootRef.current,
    find: (q) => searchMatches(documents, allIds, q).map((id) => byId.get(id)),
    preview: setSearchQuery,
    go: (id) => {
      revealMembers(new Set([id]))
      reveal(id, true)
      setFlashId(id)
      clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => setFlashId(null), sure(FLASH_MS))
      focusNode(id)
      announce(nodeText.get(id)?.aria || '')
    },
  })

  const selectAll = () => {
    setSel({ ids: new Set(order), primary: null })
    announce(t('dmap.live.selected', { n: order.length }))
  }

  const helpAnchor = () => ({ x: Math.max(8, vpRef.current.w - 372), y: 56 })

  const onKeyDown = (e) => {
    if (e.defaultPrevented) return
    const key = e.key
    if (key === 'Escape' && abortDrag()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    // Sürükleme sürerken geri al, sil ve ok tuşları karışmaz.
    if (gesture.current?.started && ['node', 'ann'].includes(gesture.current.type)) {
      if (e.ctrlKey || e.metaKey) e.preventDefault()
      return
    }
    if (key === 'Escape' && gesture.current?.type === 'marquee') {
      e.preventDefault()
      e.stopPropagation()
      endGesture({ pointerId: gesture.current.pointerId }, true)
      return
    }
    if (drawing) {
      if (key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancelDrawing()
      }
      return
    }
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey
    const lower = typeof key === 'string' ? key.toLowerCase() : ''
    if (mod && !isTyping(e.target)) {
      if (lower === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (lower === 'y') {
        e.preventDefault()
        redo()
        return
      }
    }
    if (
      key === 'Escape' &&
      trace &&
      (e.target.closest?.('.dm-impact') || !e.target.closest?.('[data-dm-overlay]'))
    ) {
      e.preventDefault()
      setImpact(null)
      if (e.target.closest?.('.dm-impact')) focusNode(selectedId)
      return
    }
    if (e.target?.closest?.('[data-dm-overlay]')) return
    const edge = e.target.closest?.('[data-edge-id]')
    if (
      edge &&
      (key === 'Enter' || key === ' ' || key === 'ContextMenu' || (key === 'F10' && e.shiftKey))
    ) {
      e.preventDefault()
      e.stopPropagation()
      if (!linking) {
        setMenu(null)
        setPicker(null)
        setEdgePop(edge.getAttribute('data-edge-id'))
      }
      return
    }
    if (mod && lower === 'a') {
      e.preventDefault()
      selectAll()
      return
    }
    if (key === ' ') {
      e.preventDefault()
      if (!space.current) {
        space.current = true
        setPan('ready')
      }
      return
    }
    const nodeEl = e.target?.closest?.('[data-node-id]')
    const id = nodeEl ? nodeEl.getAttribute('data-node-id') : null
    const annEl = e.target?.closest?.('[data-ann-id]')
    const annId = annEl ? annEl.getAttribute('data-ann-id') : null
    if (linking?.keyboard) {
      if (isArrowKey(key) || key === 'Tab') {
        e.preventDefault()
        const back = key === 'ArrowLeft' || key === 'ArrowUp' || (key === 'Tab' && e.shiftKey)
        const next = nextCandidate(order, linking.fromId, linking.candidateId, back ? -1 : 1)
        if (!next) return
        setLinking((l) => (l ? { ...l, candidateId: next } : l))
        focusNode(next)
        announceCandidate(linking.fromId, next)
        return
      }
      if (key === 'Enter') {
        e.preventDefault()
        pickLinkTarget(linking.candidateId)
        return
      }
      if (key === 'Escape') {
        e.preventDefault()
        const from = linking.fromId
        cancelLinking()
        focusNode(from)
      }
      return
    }
    if (key === 'Escape') {
      clearHover()
      if (linking) cancelLinking()
      else if (picker) setPicker(null)
      else if (sel.ids.size || annSel) {
        clearSel()
        setAnnSel(null)
        announce(t('dmap.live.selectCleared'))
      } else if (full && !apiFull.current) toggleFull()
      else return
      e.preventDefault()
      return
    }
    if (isTyping(e.target)) return
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey
    if (key === '?') {
      e.preventDefault()
      setHelpAt((h) => (h ? null : helpAnchor()))
      return
    }
    if (plain && !e.shiftKey && lower === 'f') {
      e.preventDefault()
      toggleFull()
      return
    }
    if ((key === 'F10' && e.shiftKey) || key === 'ContextMenu') {
      if (
        e.target.closest?.('button,a,img,label,input,textarea,select,[contenteditable]') ||
        (!canEdit && e.target.closest?.('[data-ann-id]'))
      )
        return
      e.preventDefault()
      e.stopPropagation()
      const host = e.target?.getBoundingClientRect?.()
      const rect = rootRef.current.getBoundingClientRect()
      const pt = host
        ? { x: host.left - rect.left + 8, y: host.bottom - rect.top + 4 }
        : { x: vpRef.current.w / 2, y: vpRef.current.h / 2 }
      openMenuAt(e.target, pt)
      return
    }
    if (annId) {
      const ann = annRef.current.find((a) => a.id === annId)
      if (!ann || !canEdit) return
      if (key === 'Enter') {
        e.preventDefault()
        setAnnEdit(annId)
      } else if (key === 'Delete' || key === 'Backspace') {
        e.preventDefault()
        removeAnnotation(annId)
      } else if (plain && isArrowKey(key)) {
        e.preventDefault()
        const p = moveByKey(ann, key, e.shiftKey)
        const before = { x: ann.x, y: ann.y }
        const members = ann.kind === 'frame' ? frameMembers(ann, posRef.current) : null
        if (members) keepSettled(annId)
        saveAnnMove(
          annId,
          before,
          p,
          members,
          members ? new Map(besideFolded(groupMoved(members, p.x - ann.x, p.y - ann.y))) : null,
        )
      }
      return
    }
    if (!id) return
    const doc = byId.get(id)
    if (plain && (lower === 'i' || lower === 'ı') && canTrace && id === selectedId) {
      e.preventDefault()
      if (!e.repeat) {
        toggleImpact()
      }
      return
    }
    if (key === 'Enter') {
      e.preventDefault()
      if (doc) openDocument(doc)
      return
    }
    if (canEdit && plain && lower === 'l') {
      e.preventDefault()
      startLinking(id)
      return
    }
    if (canEdit && plain && isArrowKey(key)) {
      e.preventDefault()
      const ids = sel.ids.has(id) && sel.ids.size > 1 ? [...sel.ids] : [id]
      const before = new Map()
      const entries = []
      for (const x of ids) {
        const cur = posRef.current.get(x)
        const p = moveByKey(cur, key, e.shiftKey)
        if (cur && p) {
          before.set(x, cur)
          entries.push([x, p])
        }
      }
      if (!entries.length) return
      keepSettled()
      const after = besideFolded(entries)
      movePositions(after)
      pushHistory({
        type: 'move',
        merge: `keys:${[...before.keys()].sort().join(',')}`,
        before,
        after: new Map(after),
      })
    }
  }

  const onKeyUp = (e) => {
    if (e.key === ' ' && space.current) {
      space.current = false
      setPan(gesture.current?.started ? 'active' : null)
    }
  }

  const registerRef = useCallback((id, el) => {
    if (el) nodeEls.current.set(id, el)
    else nodeEls.current.delete(id)
  }, [])
  const registerAnn = useCallback((id, el) => {
    if (el) annEls.current.set(id, el)
    else annEls.current.delete(id)
  }, [])
  const onNodeFocus = useCallback(
    (id) => {
      // Klavyeyle geçilen kart ekranın dışındaysa harita ona gider.
      if (nodeEls.current.get(id)?.matches(':focus-visible')) reveal(id)
      if (linkingRef.current) return
      if (skipFocusSelect.current) {
        skipFocusSelect.current = false
        return
      }
      setAnnSel(null)
      if (!selRef.current.ids.has(id)) selectOnly(id)
    },
    [selectOnly, reveal],
  )
  const onAnnFocus = useCallback((id) => setAnnSel(id), [])

  // --- Bağ işlemleri --------------------------------------------------------------------
  const reversePicker = () => {
    setPicker((p) => (p.mode === 'create' ? { ...p, reverse: !p.reverse } : flipped(p)))
  }

  const pickKind = async (kind, customName) => {
    const relation = kind === 'other' ? { kind, customName } : { kind }
    const p = picker
    setPicker(null)
    if (!p) return
    if (p.mode === 'create') {
      const near = { x: p.world.x - NODE_W / 2, y: p.world.y - NODE_H / 2 }
      onCreate?.({
        linkTo: { documentId: p.fromId, ...relation, ...(p.reverse ? { reverse: true } : {}) },
        position: placeFree(near),
      })
      return
    }
    const body = { fromDocumentId: p.fromId, toDocumentId: p.toId, ...relation }
    const link = await map.createLink(body)
    if (link) {
      pushHistory({ type: 'linkCreate', id: link.id, body: { ...body, note: '' } })
      announce(
        t('dmap.live.created', {
          from: codeOf(byId.get(p.fromId)),
          to: codeOf(byId.get(p.toId)),
          kind: relationLabel(t, link),
        }),
      )
    }
  }

  const changeLink = async (link, after) => {
    const before = after.kind
      ? { kind: link.kind, ...(link.kind === 'other' ? { customName: link.customName } : {}) }
      : { fromDocumentId: link.fromDocumentId, toDocumentId: link.toDocumentId }
    const res = await map.updateLink(link.id, after)
    if (res) {
      const type = after.fromDocumentId
        ? 'linkReverse'
        : link.kind === after.kind
          ? 'linkName'
          : 'linkKind'
      pushHistory({ type, id: link.id, before, after })
      announce(t('dmap.live.updated', { kind: relationLabel(t, res) }) + ' ' + edgeLabel(res))
    }
    return res
  }

  const confirmDelete = async (reason) => {
    const link = delLink
    if (!link) return
    const ok = await map.deleteLink(link.id, reason)
    if (!ok) throw new Error(t('form.saveError'))
    setDelLink(null)
    pushHistory({
      type: 'linkDelete',
      id: link.id,
      reason,
      // Geri alınınca bağ bu zamanla yeniden kurulur (harita yükü taşır; yoksa yeni zaman).
      createdAt: link.createdAt || null,
      body: {
        fromDocumentId: link.fromDocumentId,
        toDocumentId: link.toDocumentId,
        kind: link.kind,
        ...(link.kind === 'other' ? { customName: link.customName } : {}),
        note: link.note || '',
      },
    })
    announce(
      t('dmap.live.deleted', {
        from: codeOf(byId.get(link.fromDocumentId)),
        to: codeOf(byId.get(link.toDocumentId)),
      }),
    )
  }

  const newDocument = (world) => {
    const v = viewRef.current
    const c = world || screenToWorld(v, { x: viewport.w / 2, y: viewport.h / 2 })
    onCreate?.({ position: placeFree({ x: c.x - NODE_W / 2, y: c.y - NODE_H / 2 }) })
  }

  // --- Notlar / çerçeveler -------------------------------------------------------------------
  const addAnnotation = async (kind, world) => {
    const body =
      kind === 'frame' ? { kind, ...world, text: '', color: 'blue' } : newAnnotation(kind, world)
    const created = await map.createAnnotation(body)
    if (!created) return
    pushHistory({ type: 'annAdd', id: created.id, body })
    setAnnSel(created.id)
    setAnnEdit(created.id)
  }
  const removeAnnotation = async (id) => {
    const ann = annRef.current.find((a) => a.id === id)
    if (!ann) return
    const ok = await map.deleteAnnotation(id)
    if (!ok) return
    const { kind, x, y, w, h, text = '', color = '' } = ann
    pushHistory({ type: 'annDel', id, body: { kind, x, y, w, h, text, color } })
    setAnnSel(null)
    rootRef.current?.querySelector('[data-node-id] [role="button"]')?.focus({ preventScroll: true })
  }
  // Düzenleyici kapanınca odak gövdeye düşmesin (harita kısayolları çalışmaya devam etsin): not /
  // çerçeve yeniden odaklanır — kullanıcı bu arada başka bir öğeye geçtiyse dokunulmaz.
  const annRefocus = useRef(null)
  useEffect(() => {
    if (annEdit || !annRefocus.current) return
    const id = annRefocus.current
    annRefocus.current = null
    const active = typeof document !== 'undefined' ? document.activeElement : null
    if (active && active !== document.body && active.isConnected) return
    annEls.current.get(id)?.focus?.({ preventScroll: true })
  }, [annEdit])
  const commitAnn = useCallback(
    (id, text) => {
      annRefocus.current = id
      setAnnEdit(null)
      const ann = annRef.current.find((a) => a.id === id)
      if (!ann || (ann.text || '') === text) return
      const before = { text: ann.text || '' }
      map.updateAnnotation(id, { text }).then((ok) => {
        if (ok) pushHistory({ type: 'ann', what: 'annText', id, before, after: { text } })
      })
      annEls.current.get(id)?.focus?.({ preventScroll: true })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map.updateAnnotation, pushHistory],
  )
  const annEditRef = useRef(annEdit)
  annEditRef.current = annEdit
  const cancelAnn = useCallback(() => {
    annRefocus.current = annEditRef.current
    setAnnEdit(null)
  }, [])
  const editAnn = useCallback((id) => setAnnEdit(id), [])

  // --- Renk -------------------------------------------------------------------------------------
  const applyColor = async (m, color) => {
    if (m.mode === 'ann') {
      const ann = annRef.current.find((a) => a.id === m.id)
      if (!ann || (ann.color || '') === color) return
      const before = { color: ann.color || '' }
      const ok = await map.updateAnnotation(m.id, { color })
      if (ok) pushHistory({ type: 'ann', what: 'color', id: m.id, before, after: { color } })
      return
    }
    const s = selRef.current
    const ids = s.ids.has(m.id) && s.ids.size > 1 ? [...s.ids] : [m.id]
    const before = ids.map((id) => [id, byId.get(id)?.color || ''])
    if (before.every(([, c]) => c === color)) return
    const after = ids.map((id) => [id, color])
    const ok = await map.setDocColors(after)
    if (ok) pushHistory({ type: 'color', before, after })
  }

  // --- Çoğalt -------------------------------------------------------------------------------------
  const confirmDuplicate = async ({ title, withLinks }) => {
    const src = dupDoc
    if (!src) return
    const created = await duplicateSpecDocument(projectId, src.id, { title, withLinks })
    setDupDoc(null)
    const sp = posRef.current.get(src.id) || ORIGIN
    if (created?.id) {
      pendingSelect.current = created.id
      if (canEdit) movePositions([[created.id, placeFree({ x: sp.x + NODE_W + 32, y: sp.y })]])
    }
    emitNotice('dmap.dup.done', 'success')
    onChanged?.()
    map.reload()
  }

  // --- Dışa aktar -----------------------------------------------------------------------------
  const scopeInput = {
    documents: map.documents,
    links,
    annotations,
    faded,
    selected: sel.ids,
    truncated: map.truncated,
    filter,
    queried: Boolean(queryFilter?.ids),
    searched: Boolean(searchQuery.trim()),
  }
  const defaultScope =
    filterActive(filter) || queryFilter?.ids || searchQuery.trim() ? 'filtered' : 'all'
  const exportMap = async (
    fmt,
    options = { scope: defaultScope, notes: true, theme: 'current', kind: '' },
  ) => {
    if (exporting.current || !ready) return false
    exporting.current = true
    const root = rootRef.current
    const current = () =>
      root &&
      root === rootRef.current &&
      linksRef.current === links &&
      annRef.current === annotations &&
      byId === exportDocs.current
    try {
      const scoped = scopeMap(scopeInput, options)
      const snapshot = mapSnapshot(scoped, display, options)
      const marking = Math.max(0, ...scoped.docs.map((d) => Number(d.clearanceLevel) || 0))
      const name = [
        exportFileName(projectName),
        options.scope !== 'all' && options.scope,
        options.kind,
      ]
        .filter(Boolean)
        .join('-')
      let blob
      if (fmt === 'json')
        blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
      else if (fmt === 'csv')
        blob = new Blob([mapLinksCsv(snapshot, t, lang)], { type: 'text/csv;charset=utf-8' })
      else {
        const { svg, width, height } = buildMapSvg({
          documents: snapshot.documents,
          positions: new Map(snapshot.documents.map((d) => [d.id, d])),
          edges: snapshot.links.map((link) => ({ link, ep: geoOf(link), spot: spotOf(link) })),
          annotations: snapshot.annotations,
          colors: mapColors(options.theme, root),
          print: fmt === 'print',
          caption: [
            [t('mapEx.' + options.scope), options.kind && t('dmap.kind.' + options.kind)]
              .filter(Boolean)
              .join(' · '),
            t('mapEx.summary', {
              n: scoped.docs.length,
              e: scoped.edges.length,
              a: scoped.marks.length,
            }),
            // Çıktı, içindeki en yüksek dereceyi taşır; yalnız düzeyin adı yazılır.
            marking && clearanceDisplay(marking, t),
          ].filter(Boolean),
          t,
          lang,
        })
        if (fmt === 'print') {
          await printMap(svg, name, current)
          return true
        }
        if (fmt === 'png') {
          assertRasterSize(width, height, 2)
          blob = await svgToPng(svg, width, height, 2)
        } else blob = new Blob([svg], { type: 'image/svg+xml' })
      }
      if (!current()) {
        if (rootRef.current === root) emitNotice('mapEx.changed', 'error')
        return false
      }
      saveBlob(`${name}.${fmt}`, blob)
      emitNotice('dmap.export.done', 'success', undefined, { check: true })
      return true
    } catch (err) {
      if (rootRef.current === root)
        emitNotice(err?.message?.startsWith('mapEx.') ? err.message : 'mapEx.failed', 'error')
      return false
    } finally {
      exporting.current = false
    }
  }

  // Araç kümesinin altında açılır, sağ kenarı kümeyle aynı çizgidedir.
  const toolbarAnchor = (e, width) => {
    const bar = e?.currentTarget?.closest?.('[role="group"]')?.getBoundingClientRect?.()
    const host = rootRef.current?.getBoundingClientRect?.()
    if (!bar || !host) return { x: Math.max(8, vpRef.current.w - width - 12), y: 56 }
    return { x: bar.right - host.left - width, y: bar.bottom - host.top + 4 }
  }

  /** Haritada bağı ortala (bağ listesinden). */
  const centreEdge = (l) => {
    const deck = owners.get(l.fromDocumentId)
    const internal = deck && deck === owners.get(l.toDocumentId)
    if (internal) revealMembers(new Set([l.fromDocumentId, l.toDocumentId]))
    const at = internal
      ? edgePath(nodeRect(display.get(l.fromDocumentId)), nodeRect(display.get(l.toDocumentId))).mid
      : spotOf(l)
    const vp = vpRef.current
    const room = linksOpen ? Math.max(200, vp.w - LINKS_ROOM) : vp.w
    const v = viewRef.current
    setView({ k: v.k, x: room / 2 - at.x * v.k, y: vp.h / 2 - at.y * v.k })
  }

  const arrival = (
    <MapArrival
      projectId={projectId}
      status={status}
      byId={byId}
      positions={positions}
      revealMembers={revealMembers}
      nodeEls={nodeEls}
      fitted={fitted}
      fitNodes={fitNodes}
      setView={setView}
      selectOnly={selectOnly}
      selectedId={selectedId}
      clearSel={clearSel}
    />
  )

  // --- Çizim ----------------------------------------------------------------------------
  if (status === 'loading' && documents.length === 0)
    return (
      <div data-testid="document-map" aria-busy="true">
        {arrival}
        <span className="sr-only">{t('dmap.loading')}</span>
        <SkeletonRows rows={4} />
      </div>
    )
  if (status === 'error')
    return (
      <div
        role="alert"
        data-testid="document-map"
        className="relative flex flex-wrap items-center gap-3 rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm text-ui-err"
      >
        {arrival}
        {hasShelf && (
          <div className="order-last w-full">
            <DocumentDock {...shelf} reading={reading} />
          </div>
        )}
        {t('dmap.error')}
        <Button size="sm" onClick={map.reload}>
          {t('app.retry')}
        </Button>
      </div>
    )
  if (documents.length === 0)
    return (
      <div
        data-testid="document-map"
        className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto rounded-xl border border-dashed border-ui-line px-6 py-4 text-center"
      >
        {arrival}
        {minimizedDocuments}
        <div data-testid="dm-empty" className="flex flex-col items-center gap-2">
          <EmptyIllustration name="doc" size={56} className="dm-card text-ui-text-3" />
          <p className="text-sm font-semibold text-ui-text">{t('dmap.empty.title')}</p>
          <p className="max-w-sm text-[13px] text-ui-text-3">{t('dmap.empty.hint')}</p>
          {canManage && onCreate ? (
            <Button
              variant="primary"
              className="mt-2"
              // U2: boş haritada oluşturulan ilk belge doğrudan açılır (haritada gösterecek bağ yok).
              onClick={() => onCreate({ position: { x: 0, y: 0 }, openAfter: true })}
              data-testid="dm-empty-create"
            >
              {t('dmap.empty.cta')}
            </Button>
          ) : (
            <p className="text-xs text-ui-text-3">{t('dmap.empty.readOnly')}</p>
          )}
        </div>
      </div>
    )

  const grid = gridPattern(view)
  const canCreate = Boolean(canManage && onCreate)
  const openDoc =
    onOpen &&
    selectedId &&
    !trace &&
    !linking &&
    !dragIds &&
    byId.has(selectedId) &&
    !owners.has(selectedId)
      ? {
          doc: byId.get(selectedId),
          at: display.get(selectedId) || positions.get(selectedId) || ORIGIN,
        }
      : null
  // Son sıradaki kartın düğmeleri pencerenin altında kalmasın: yer yoksa kartın üstüne geçer.
  const actionsAbove =
    openDoc &&
    (openDoc.at.y + NODE_H + 40) * view.k + view.y > viewport.h + (loose ? floor + 12 : 0)
  // Görünür ipucu (tek yer): "İlk adımlar"dan istenen bağ anlatımı, yoksa bir kerelik "Aç" ipucu.
  const tipText = linking?.keyboard
    ? t('dmap.pickTarget')
    : linkTip
      ? t(
          documents.length < 2
            ? 'eksikA.dmap.linkHelpFew'
            : ownDocumentId
              ? 'eksikA.dmap.linkHelp'
              : 'eksikA.dmap.linkHelpOwn',
        )
      : !openHintSeen && openDoc
        ? t('eksikA.dmap.openHint')
        : ''
  // İpucu haritanın kartsız bir köşesinde durur ve açık kaldıkça yer değiştirmez.
  if (!tipText || trace) tipSpot.current = null
  else if (!tipSpot.current && viewport.w) {
    const [w, h] = [Math.min(TIP_BOX.w, viewport.w - 24), TIP_BOX.h]
    const edge = loose ? 0 : 12
    const [right, below] = [viewport.w - w - edge, viewport.h - h - edge]
    const cards = [...projected.values()].map((p) => ({
      ...worldToScreen(view, p),
      w: NODE_W * view.k,
      h: (NODE_H + 36) * view.k,
    }))
    tipSpot.current = leastCovering(
      [
        !hasShelf && { x: edge, y: below, w, h, at: { left: edge, bottom: edge } },
        !linksOpen && { x: right, y: edge, w, h, at: { right: edge, top: edge } },
        !queryFilter?.ids && { x: edge, y: edge, w, h, at: { left: edge, top: edge } },
      ].filter(Boolean),
      cards,
    )
  }
  const closeTip = () => {
    if (linking?.keyboard) cancelLinking()
    else if (linkTip) setLinkTip(false)
    else markOpenHintSeen()
  }

  // Açık panelin bağı: geçici kimlik kalıcıya döndüyse panel aynı bağda kalır.
  const popId = map.resolveId(edgePop)
  const popLink = popId ? links.find((l) => l.id === popId) : null
  let popAnchor = null
  if (popLink) {
    const s = worldToScreen(view, spotOf(popLink))
    popAnchor = { x: s.x + 14, y: s.y + 14 }
  }
  const listEdge = map.resolveId(activeEdge)
  const pickerNames = picker && {
    from:
      picker.mode === 'create' && !picker.reverse
        ? t('dmap.newDoc')
        : docName(byId.get(picker.fromId)),
    to:
      picker.mode === 'link'
        ? docName(byId.get(picker.toId))
        : picker.reverse
          ? t('dmap.newDoc')
          : docName(byId.get(picker.fromId)),
  }
  const pickerBlocked =
    picker?.mode === 'link' ? linkOptions(links, picker.fromId, picker.toId).kinds : {}
  if (
    picker?.mode === 'link' &&
    !pickerBlocked.verifies &&
    reversedVerification(byId.get(picker.fromId), byId.get(picker.toId))
  )
    pickerBlocked.verifies = 'verifyDirection'

  // Üzerine gelinen bağ en sona çizilir (üste çıkar); ipucu orta noktasının üstünde.
  const hovered =
    hoverEdge && !gesture.current ? visibleLinks.find((l) => l.id === hoverEdge) : null
  // Keep animated SVG paths mounted in place. Raising a hovered group can
  // restart its CSS clock, and the floating tooltip covers the incoming light.
  const drawn =
    hovered && !trace && !motion?.lights
      ? [...visibleLinks.filter((l) => l !== hovered), hovered]
      : visibleLinks
  let tip = null
  if (
    !trace &&
    hovered &&
    !motion?.lights?.has(hovered.id) &&
    hovered.id !== popId &&
    byId.has(hovered.fromDocumentId)
  ) {
    const s = worldToScreen(view, spotOf(hovered))
    const pct = hovered.coverage?.percent
    const parts = [
      t('dmap.edge.tip', {
        from: codeOf(byId.get(hovered.fromDocumentId)),
        to: codeOf(byId.get(hovered.toDocumentId)),
        kind: relationLabel(t, hovered),
      }),
    ]
    const half = Math.min(144, viewport.w / 2)
    tip = {
      x: Math.max(half, Math.min(viewport.w - half, s.x)),
      y: Math.max(72, Math.min(viewport.h - 6, s.y - 22)),
      text: parts[0],
      coverage: Number.isFinite(pct) ? t('dmap.edge.shortCoverage', { n: pct }) : null,
    }
  }

  const selectedFrame =
    canEdit &&
    !annEdit &&
    !drawing &&
    !groups.get(annSel)?.folded &&
    frames.find((a) => a.id === annSel)
  const notes = annotations.filter((a) => a.kind !== 'frame')
  const layerStyle = { transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }

  // Bağlam menüsü öğeleri.
  let menuItems = null
  let menuLabel = ''
  if (menu) {
    const atLimit = annotations.length >= ANN_LIMIT
    const limitText = t('dmap.menu.limit', { n: ANN_LIMIT })
    const annotation = menu.mode === 'ann' && annotations.find((a) => a.id === menu.id)
    const groupSize = menu.mode === 'node' && sel.ids.has(menu.id) ? sel.ids.size : 1
    const cardColor = groupSize > 1 ? `${labels.groupColor} (${groupSize})` : labels.cardColor
    if (
      (menu.mode === 'node' && !byId.has(menu.id)) ||
      (menu.mode === 'ann' && (!annotation || !canEdit)) ||
      (menu.sub === 'color' && !canEdit)
    ) {
      menuItems = null
    } else if (menu.sub === 'color') {
      const cur =
        menu.mode === 'ann'
          ? annotations.find((a) => a.id === menu.id)?.color || ''
          : byId.get(menu.id)?.color || ''
      menuLabel = annotation ? labels.color : cardColor
      menuItems = DOC_COLORS.map((c) => ({
        key: `c-${c || 'none'}`,
        label: t(`dmap.color.${c || 'none'}`),
        color: c,
        checked: cur === c,
        testId: `dm-color-${c || 'none'}`,
        onSelect: () => applyColor(menu, c),
      }))
    } else if (menu.mode === 'node') {
      const doc = byId.get(menu.id)
      menuLabel = [doc.code, doc.title].filter(Boolean).join(' · ') || t('dmap.menu.node')
      // Bağsız madde raporu yalnız en az bir belge bağı olan belgede anlamlı.
      const orphans =
        onNavigate && links.some((l) => l.fromDocumentId === menu.id || l.toDocumentId === menu.id)
          ? orphanReportTarget(projectId, menu.id)
          : null
      const properties = !doc.commentOnly &&
        (!canOpenProperties || canOpenProperties(doc)) &&
        onProps && {
          key: 'props',
          label: labels.props,
          onSelect: () => onProps(doc),
          testId: 'dm-menu-props',
        }
      menuItems = [
        onOpen && {
          key: 'open',
          label: doc.cloudUrl ? t('spec.cloud.open') + ' ↗' : labels.open,
          onSelect: () => openDocument(doc),
          testId: 'dm-menu-open',
        },
        // Salt okunur haritada da belge sahibinin Özellikler girişi ilk grupta kalsın.
        !canEdit && properties,
        reading?.action(
          menu.id,
          groupSize === 2 ? [...sel.ids].find((id) => id !== menu.id) : undefined,
        ),
        canTrace &&
          selectedId === menu.id && {
            key: 'impact',
            label: trace ? labels.hideImpact : labels.impact,
            onSelect: toggleImpact,
            testId: 'dm-menu-impact',
          },
        canEdit && {
          key: 'link',
          label: labels.link,
          disabled: !canStartLink(menu.id),
          reason: t(`dmap.reason.${sourceReason(menu.id)}`),
          onSelect: () => startLinking(menu.id),
          testId: 'dm-menu-link',
        },
        {
          key: 'linked-documents',
          label: lang === 'en' ? 'Linked documents' : 'Bağlı dokümanlar',
          onSelect: () => setLinkList(menu.id),
          testId: 'dm-menu-documents',
        },
        orphans && {
          key: 'orphans',
          label: labels.orphans,
          onSelect: () => navigateTo(onNavigate, orphans),
          testId: 'dm-menu-orphans',
        },
        !doc.cloudUrl &&
          onNavigate && {
            key: 'compare',
            label: labels.compare,
            onSelect: () => onNavigate('spec-document', comparisonSearch(doc.id)),
            testId: 'dm-menu-compare',
          },
        canEdit && {
          key: 'color',
          label: cardColor,
          keep: true,
          onSelect: () => setMenu({ ...menu, sub: 'color' }),
          testId: 'dm-menu-color',
        },
        canEdit && properties,
        !doc.cloudUrl &&
          !doc.commentOnly &&
          canManage && {
            key: 'dup',
            label: labels.duplicate,
            onSelect: () => setDupDoc(doc),
            testId: 'dm-menu-duplicate',
          },
        !doc.commentOnly &&
          onDelete &&
          canDelete(doc) && {
            key: 'del',
            // Pencere önce etkiyi gösterir, silme orada onaylanır.
            label: `${t('spec.delete.short')}…`,
            danger: true,
            separatorBefore: true,
            onSelect: () => onDelete(doc),
            testId: 'dm-menu-delete',
          },
      ].filter(Boolean)
    } else if (menu.mode === 'ann') {
      const frame = annotation.kind === 'frame'
      menuLabel = annotation.text?.trim().slice(0, 72) || t('dmap.menu.ann')
      menuItems = [
        {
          key: 'edit',
          label: frame ? labels.editFrame : labels.editNote,
          onSelect: () => setAnnEdit(menu.id),
          testId: 'dm-menu-edit',
        },
        {
          key: 'color',
          label: labels.color,
          keep: true,
          onSelect: () => setMenu({ ...menu, sub: 'color' }),
          testId: 'dm-menu-color',
        },
        {
          key: 'del',
          label: frame ? labels.removeFrame : labels.removeNote,
          danger: true,
          separatorBefore: true,
          onSelect: () => removeAnnotation(menu.id),
          testId: 'dm-menu-delete',
        },
      ]
    } else {
      menuLabel = t('dmap.menu.canvas')
      menuItems = [
        canCreate && {
          key: 'new',
          label: labels.create,
          onSelect: () => newDocument(menu.world),
          testId: 'dm-menu-new',
        },
        canEdit && {
          key: 'note',
          label: labels.note,
          disabled: atLimit,
          reason: limitText,
          onSelect: () => addAnnotation('note', menu.world),
          testId: 'dm-menu-note',
        },
        canEdit && {
          key: 'frame',
          label: labels.frame,
          disabled: atLimit,
          reason: limitText,
          onSelect: beginDrawing,
          testId: 'dm-menu-frame',
        },
        {
          key: 'fit',
          label: labels.fit,
          onSelect: fit,
          separatorBefore: canEdit || canCreate,
          testId: 'dm-menu-fit',
        },
      ].filter(Boolean)
    }
  }

  const filterOn = filterActive(filter)
  const demo = (
    <CoffeeSnapshot scene={scene} onOpen={(event) => openDocument(byId.get(event.documentId))} />
  )
  const toolbar = (
    <MapToolbar
      t={t}
      embedded={Boolean(dock)}
      onDrawFrame={canEdit && annotations.length < ANN_LIMIT ? beginDrawing : null}
      onNew={canCreate && (!hasCreateMenu || full) ? () => newDocument() : null}
      onUndo={canEdit ? undo : null}
      onRedo={canEdit ? redo : null}
      canUndo={hist.past.length > 0}
      canRedo={hist.future.length > 0}
      onFilter={(e) => setFilterAt((f) => (f ? null : toolbarAnchor(e, 248)))}
      filterOn={filterOn}
      filterOpen={Boolean(filterAt)}
      onLinks={() => setLinkList(linksOpen ? null : '')}
      linksOpen={linksOpen}
      onArrange={canEdit ? arrange : null}
      onExportOptions={() => setExportOpen(true)}
      onFull={toggleFull}
      full={full}
      onHelp={() => setHelpAt(helpAnchor())}
      onRestoreSteps={onRestoreSteps}
      zoom={
        !useCorner
          ? {
              scale: view.k,
              onIn: () => zoomBy(ZOOM_STEP),
              onOut: () => zoomBy(1 / ZOOM_STEP),
              onFit: fit,
            }
          : null
      }
      pageMenu={pageMenu}
    />
  )
  const overlayTopLeft = Boolean(queryFilter?.ids)

  return (
    <div
      ref={shellRef}
      data-testid="document-map"
      data-full={full ? 'true' : undefined}
      className={`flex min-h-0 min-w-0 flex-col gap-1 ${full ? 'dm-full' : 'flex-1'}`}
    >
      {arrival}
      {scene.active && demo}
      {dock && createPortal(toolbar, dock)}
      <div
        ref={rootRef}
        data-testid="dm-canvas"
        data-lift={glass && dragIds ? (dragIds.size > 4 ? 'solid' : 'glass') : undefined}
        data-shelf={hasShelf || undefined}
        data-minimap={showMinimap || undefined}
        tabIndex={-1}
        data-impact={trace ? 'true' : undefined}
        data-dense={dense || undefined}
        data-pan={pan || undefined}
        data-linking={linking ? 'true' : undefined}
        className="dm-canvas relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-ui-line bg-ui-surface-2"
        onPointerDownCapture={clearHover}
        onPointerLeave={clearHover}
        onPointerCancelCapture={clearHover}
        onPointerMoveCapture={(e) => {
          if (
            hoverEdge &&
            e.target.closest?.('[data-edge-id]')?.getAttribute('data-edge-id') !== hoverEdge
          )
            setHoverEdge(null)
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endGesture(e)}
        onPointerCancel={(e) => endGesture(e, true)}
        onLostPointerCapture={(e) =>
          e.target === e.currentTarget && gesture.current && endGesture(e, true)
        }
        onContextMenu={onContextMenu}
        onScroll={onCanvasScroll}
        // Uzun basmanın ardından gelen çift tıklama, menü açıkken dokümanı açmasın.
        onDoubleClickCapture={(e) => menuRef.current && e.stopPropagation()}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            space.current = false
            setPan(null)
          }
        }}
      >
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <pattern
              id={`dm-dots-${uid}`}
              patternUnits="userSpaceOnUse"
              x={grid.x}
              y={grid.y}
              width={grid.size}
              height={grid.size}
            >
              <circle
                cx={grid.size / 2}
                cy={grid.size / 2}
                r={1}
                fill="rgb(var(--ui-text-3))"
                fillOpacity={0.32 * grid.opacity}
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#dm-dots-${uid})`} />
        </svg>

        {frames.length > 0 && (
          <div
            className="dm-layer absolute left-0 top-0"
            style={{ ...layerStyle, '--dm-k': view.k }}
            data-testid="dm-frames"
          >
            {frames.map((a) =>
              groups.get(a.id)?.folded ? null : (
                <MapAnnotation
                  key={a.id}
                  ann={a}
                  foldable={groups.has(a.id)}
                  selected={annSel === a.id}
                  receiving={Boolean(
                    dragIds && [...frameMembers(a, positions).keys()].some((id) => dragIds.has(id)),
                  )}
                  editing={annEdit === a.id}
                  canEdit={canEdit}
                  labels={annLabels}
                  registerRef={registerAnn}
                  onFocus={onAnnFocus}
                  onEdit={editAnn}
                  onCommit={commitAnn}
                  onCancel={cancelAnn}
                />
              ),
            )}
          </div>
        )}

        <svg className="dm-edges absolute inset-0 h-full w-full" data-testid="dm-edges">
          <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
            {drawn.map((l) => {
              if (!byId.has(l.fromDocumentId) || !byId.has(l.toDocumentId)) return null
              const depth = chain?.links.get(l.id)
              return (
                <MapEdge
                  key={l.id}
                  link={l}
                  labelId={`dm-label-${uid}-${l.id}`}
                  ep={geoOf(l)}
                  spot={spotOf(l)}
                  impact={trace?.steps.get(l.id)}
                  beam={motion?.paths?.get(l.id)}
                  signal={motion?.lights?.get(l.id)}
                  dense={dense}
                  dim={Boolean(chain && depth == null)}
                  chain={depth == null ? null : depth > 1 ? 'far' : 'near'}
                  faded={faded.links.has(l.id)}
                  hover={hovered === l}
                  hl={Boolean(hoverLinks?.has(l.id))}
                  active={popId === l.id || listEdge === l.id}
                  fresh={map.fresh.has(l.id)}
                  lang={lang}
                  kindLabel={relationLabel(t, l)}
                  ariaLabel={edgeLabels.get(l.id) || ''}
                  onPick={pickEdge}
                  onHover={onEdgeHover}
                />
              )
            })}
            {/* Işık çizgilerin üstünde, etiketlerin altında akar: yazının üstünden hiçbir şey geçmez. */}
            {motion?.paths && (
              <g aria-hidden="true" pointerEvents="none">
                {Array.from(motion.paths.values(), ({ id, delay, duration }) => (
                  <use
                    key={id}
                    href={`#${id}`}
                    className="dm-impact-energy"
                    style={{ animationDelay: `${delay + duration}ms` }}
                  />
                ))}
              </g>
            )}
            {/* Etiketin üstünden başka bağın çizgisi geçmesin. Soluk bağlar kendi yerinde kalır. */}
            {!dense && (
              <g aria-hidden="true">
                {drawn.map(
                  (l) =>
                    byId.has(l.fromDocumentId) &&
                    byId.has(l.toDocumentId) &&
                    !faded.links.has(l.id) &&
                    !(chain && chain.links.get(l.id) == null) && (
                      <use
                        key={l.id}
                        className="dm-edge-label-top"
                        href={`#dm-label-${uid}-${l.id}`}
                        data-edge-id={l.id}
                        onPointerEnter={(e) => {
                          if (e.pointerType !== 'touch') onEdgeHover(l.id)
                        }}
                        onPointerLeave={() => onEdgeHover(null)}
                        onPointerDown={(e) => {
                          if (e.button === 0 && e.pointerType !== 'touch') e.stopPropagation()
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          pickEdge(l)
                        }}
                      />
                    ),
                )}
              </g>
            )}
          </g>
        </svg>
        {(linking || picker) && (
          <MapRubber
            ref={rubberRef}
            linking={linking}
            picker={picker}
            display={display}
            targets={targets}
            obstacles={obstacles}
            canCreate={canCreate}
            view={view}
            newLabel={t('dmap.newDoc')}
          />
        )}

        <div
          role="application"
          aria-label={t('dmap.canvas.label')}
          aria-describedby={`dm-help-${uid}`}
          className="dm-layer absolute left-0 top-0"
          style={{
            ...layerStyle,
            // Port tutamaçlarının görünmez tutma alanı ekranda yakınlaştırmadan bağımsız kalsın.
            '--dm-k': view.k,
          }}
        >
          {notes.map((a) => (
            <MapAnnotation
              key={a.id}
              ann={a}
              selected={annSel === a.id}
              editing={annEdit === a.id}
              canEdit={canEdit}
              labels={annLabels}
              registerRef={registerAnn}
              onFocus={onAnnFocus}
              onEdit={editAnn}
              onCommit={commitAnn}
              onCancel={cancelAnn}
            />
          ))}
          {order.map((id) => {
            const d = byId.get(id)
            const info = targets?.get(id)
            const target =
              !linking || !targets || id === linking.fromId
                ? null
                : !info?.valid
                  ? 'invalid'
                  : !info.reverseOnly && (id === linking.hoverId || id === linking.candidateId)
                    ? 'candidate'
                    : 'valid'
            const text = nodeText.get(id)
            const depth = chain?.docs.get(id)
            return (
              <MapNode
                key={id}
                doc={d}
                affected={Boolean(trace && depth)}
                waveDelay={motion?.waves?.get(id)}
                impactStop={trace?.stop?.[trace.target] === id}
                pos={display.get(id) || positions.get(id)}
                at={positions.get(id)}
                selected={sel.ids.has(id) || id === linkFrom}
                dim={Boolean(chain && depth == null)}
                chain={depth == null || depth === 0 ? null : depth > 1 ? 'far' : 'near'}
                faded={faded.docs.has(id)}
                flash={flashId === id}
                target={target}
                snappedPort={target === 'candidate' ? linking.port : null}
                targetReason={
                  target === 'invalid' && info?.reason
                    ? t(
                        `dmap.reason.${info.reason === 'owner' ? sourceReason(linkFrom, d.id) : info.reason}`,
                      )
                    : ''
                }
                dragging={Boolean(dragIds?.has(id))}
                covering={Boolean(covered.current?.has(id))}
                canEdit={canEdit}
                status={statuses.get(id)}
                caption={text?.caption}
                approvalBadge={text?.approval || null}
                people={presence.grouped.get(id)}
                onActivity={openActivity}
                ariaLabel={text?.aria}
                portLabel={t('dmap.node.port')}
                registerRef={registerRef}
                onFocus={onNodeFocus}
                onOpen={openDocument}
                onHover={onNodeHover}
              />
            )
          })}
          {[...groups.values()].map((group) =>
            (group.folded && !group.count) || annEdit === group.frame.id ? null : (
              <FrameDeck
                key={group.key}
                group={group}
                previewFold={previewFold}
                receiving={dropDeck === group.frame.id}
                covering={Boolean(covered.current?.has(group.key))}
                lang={lang}
                fallback={annLabels.frameDefault}
                disabled={Boolean(linking || drawing || dragIds || annEdit || glide)}
                onToggle={toggleDeck}
              />
            ),
          )}
          {openDoc && (
            // U1: tek seçili bloğun altında görünür "Aç" (tek tık seçer, çift tık / Enter açar; bu
            // düğme ikisini bilmeyen kullanıcı içindir). Tuval işleyicileri onu data-dm-overlay ile atlar.
            <div
              className="dm-node-actions pointer-events-none absolute left-0 top-0 flex justify-end"
              style={{
                width: NODE_W,
                transform: `translate(${openDoc.at.x}px, ${openDoc.at.y + (actionsAbove ? -32 : NODE_H + 4)}px)`,
              }}
            >
              <div
                data-dm-overlay=""
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                // Uzaklaşınca kartla birlikte küçülür ama ekranda 24 pikselin altına inmez.
                style={{
                  scale: String(Math.max(1, 24 / 28 / view.k)),
                  transformOrigin: actionsAbove ? 'right bottom' : 'right top',
                }}
                className="gx-map-actions pointer-events-auto flex h-7 items-stretch rounded-lg border border-ui-line bg-ui-surface text-[13px] shadow-e1"
              >
                <button
                  type="button"
                  data-testid={`dm-open-${openDoc.doc.code || openDoc.doc.id}`}
                  aria-label={t('eksikA.dmap.openAria', { title: nameOf(openDoc.doc) })}
                  onClick={() => openDocument(openDoc.doc)}
                  className="ui-focus rounded-l-[inherit] pl-3 pr-2 font-semibold text-ui-accent-soft-fg hover:bg-ui-surface-3"
                >
                  {openDoc.doc.cloudUrl ? (
                    <>
                      {t('spec.cloud.open')} <Mark>↗</Mark>
                    </>
                  ) : (
                    t('eksikA.dmap.open')
                  )}
                </button>
                <button
                  type="button"
                  className="ui-focus flex w-8 items-center justify-center rounded-r-[inherit] pr-0.5 text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text"
                  aria-haspopup="menu"
                  aria-expanded={menu?.mode === 'node' && menu.id === openDoc.doc.id}
                  aria-label={`${t('dmap.menu.node')} · ${nameOf(openDoc.doc)}`}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    const root = rootRef.current.getBoundingClientRect()
                    setEdgePop(null)
                    // Aşağıda yer yoksa menü düğmenin üstüne açılır, araçları örtmez.
                    setMenu({
                      mode: 'node',
                      id: openDoc.doc.id,
                      anchor: {
                        x: rect.left - root.left,
                        y: rect.bottom - root.top + 4,
                        flipGap: rect.height + 8,
                      },
                    })
                  }}
                >
                  <IconMore size={16} />
                </button>
              </div>
            </div>
          )}
        </div>

        {guides.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
            data-testid="dm-guides"
          >
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {guides.map((g) =>
                g.axis === 'x' ? (
                  <line
                    key={`x${g.at}`}
                    className="dm-guide"
                    x1={g.at}
                    x2={g.at}
                    y1={g.from}
                    y2={g.to}
                  />
                ) : (
                  <line
                    key={`y${g.at}`}
                    className="dm-guide"
                    y1={g.at}
                    y2={g.at}
                    x1={g.from}
                    x2={g.to}
                  />
                ),
              )}
            </g>
          </svg>
        )}

        {marquee && (
          <div
            aria-hidden="true"
            data-testid="dm-marquee"
            className="dm-marquee pointer-events-none absolute left-0 top-0 z-10"
            style={{
              transform: `translate(${marquee.x}px, ${marquee.y}px)`,
              width: marquee.w,
              height: marquee.h,
            }}
          />
        )}

        {tip && (
          <div
            role="tooltip"
            data-testid="dm-edge-tip"
            className="dm-tip pointer-events-none absolute left-0 top-0 z-10 [overflow-wrap:anywhere] rounded-md border border-ui-line bg-ui-surface px-2 py-1 text-xs text-ui-text shadow-e2"
            style={{ transform: `translate(${tip.x}px, ${tip.y}px) translate(-50%, -100%)` }}
          >
            <div className="max-w-[260px] truncate font-semibold">{tip.text}</div>
            {tip.coverage && <div className="text-ui-text-2">{tip.coverage}</div>}
          </div>
        )}

        {wheelHint && (
          <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex justify-center">
            <div
              data-testid="dm-wheel-hint"
              className="dm-chip rounded-full border border-ui-line bg-ui-surface px-3 py-1 text-xs text-ui-text-2 shadow-e2"
            >
              {t('dmap.wheelHint')}
            </div>
          </div>
        )}

        <p id={`dm-help-${uid}`} className="sr-only">
          {t(canEdit ? 'dmap.canvas.help' : 'dmap.canvas.helpRead')}
        </p>

        {overlayTopLeft && (
          <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-col items-start gap-1.5">
            {queryFilter?.ids && (
              <div
                data-dm-overlay=""
                data-testid="dm-query-chip"
                onPointerDown={(e) => e.stopPropagation()}
                className="dm-chip pointer-events-auto flex items-center gap-1 rounded-full border border-ui-accent/40 bg-ui-accent-soft py-0.5 pl-3 pr-1 text-xs font-medium text-ui-accent-soft-fg shadow-e1"
              >
                {t('dmap.query.chip', { n: queryFilter.ids.size })}
                {onClearQuery && (
                  <button
                    type="button"
                    onClick={onClearQuery}
                    aria-label={t('dmap.query.clear')}
                    title={t('dmap.query.clear')}
                    data-testid="dm-query-clear"
                    className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-ui-surface"
                  >
                    <IconClose size={12} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {drawing && (
          <div className="absolute inset-0 z-10 cursor-crosshair" data-testid="dm-drawing">
            {preview && (
              <div
                className="dm-frame-preview"
                style={{
                  left: view.x + preview.x * view.k,
                  top: view.y + preview.y * view.k,
                  width: preview.w * view.k,
                  height: preview.h * view.k,
                }}
              >
                <span>
                  {preview.w} × {preview.h}
                </span>
              </div>
            )}
            <div className="dm-frame-tools" data-dm-overlay="" role="status">
              {t('dmap.frame.hint')}
              <button type="button" onClick={cancelDrawing}>
                {t('dmap.frame.cancel')}
              </button>
            </div>
          </div>
        )}
        {selectedFrame && !dragIds && !menu && (
          <div className="dm-frame-tools" data-dm-overlay="" data-testid="dm-frame-tools">
            <span>{t('dmap.frame.count', { n: frameMembers(selectedFrame, positions).size })}</span>
            {DOC_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className="dm-swatch"
                data-color={color}
                aria-pressed={(selectedFrame.color || '') === color}
                aria-label={t(`dmap.color.${color || 'none'}`)}
                title={t(`dmap.color.${color || 'none'}`)}
                onClick={() => applyColor({ mode: 'ann', id: selectedFrame.id }, color)}
              >
                <span className="dm-swatch-dot" />
              </button>
            ))}
            <button type="button" onClick={() => editAnn(selectedFrame.id)}>
              {t('dmap.frame.rename')}
            </button>
            <button
              type="button"
              aria-label={t('dmap.frame.cancel')}
              onClick={() => setAnnSel(null)}
            >
              <Mark>×</Mark>
            </button>
          </div>
        )}
        {tipText && !trace && (
          <div
            data-dm-overlay=""
            data-testid="dm-tip"
            data-tip={linkTip ? 'link' : 'open'}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ maxWidth: TIP_BOX.w, ...(tipSpot.current?.at || { left: 12, bottom: 12 }) }}
            className="dm-hint dm-chip absolute z-20 flex w-max items-start gap-2 rounded-xl border border-ui-line bg-ui-surface py-2 pl-3 pr-2 text-[13px] leading-5 text-ui-text shadow-e2"
          >
            <span role="status" className="min-w-0 flex-1">
              {tipText}
            </span>
            <button
              type="button"
              onClick={closeTip}
              aria-label={t('eksikA.dmap.hintClose')}
              title={t('eksikA.dmap.hintClose')}
              data-testid="dm-tip-close"
              className="ui-focus -my-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text"
            >
              <IconClose size={14} />
            </button>
          </div>
        )}
        {!dock && toolbar}
        {minimizedDocuments}

        {linksOpen && (
          <LinksPanel
            projectId={projectId}
            lang={lang}
            documentId={linkList}
            onDocumentChange={setLinkList}
            t={t}
            links={links}
            byId={byId}
            labels={edgeLabels}
            activeId={listEdge}
            canEdit={canEdit}
            headingId={`dm-links-${uid}`}
            onPick={(l) => {
              setActiveEdge(l.id)
              setPicker(null)
              setMenu(null)
              centreEdge(l)
              setEdgePop(l.id)
            }}
            onDelete={(l) => {
              if (savingNotes.has(l.id)) return
              if (!canBeSource(l.fromDocumentId)) {
                sayReason(sourceReason(l.fromDocumentId))
                return
              }
              setEdgePop(null)
              setDelLink(l)
            }}
            onClose={() => setLinkList(null)}
            style={{
              top: panelTop,
              right: panelEdge,
              maxHeight: `calc(100% - ${panelTop + listBottom}px)`,
              ...panelWidth,
            }}
          />
        )}

        {trace && (
          <MapImpact
            lang={lang}
            t={t}
            byId={byId}
            origin={byId.get(selectedId)}
            trace={trace}
            traces={impact.traces}
            label={edgeLabel}
            closeRef={impactClose}
            onClose={() => {
              setImpact(null)
              focusNode(selectedId)
            }}
            style={{ left: panelEdge, bottom: panelBottom, ...panelWidth }}
            onDirection={(direction) => {
              if (direction === trace.direction) return
              revealMembers(impact.traces[direction].docs)
              setImpact({ ...impact, direction })
            }}
            onReview={(link) => {
              centreEdge(link)
              pickEdge(link)
            }}
          />
        )}

        {showZoom && <i className="gx-zoom-anchor" aria-hidden="true" />}
        {(showZoom || showMinimap) && (
          <div
            data-dm-overlay=""
            className="gx-map-navigation pointer-events-none absolute z-10 flex flex-col gap-2"
            style={{ right: cornered ? -1 : panelEdge, bottom: cornerBottom }}
          >
            {showZoom && (
              <MapZoom
                t={t}
                lang={lang}
                scale={view.k}
                miniature={showMinimap}
                onScale={(k) =>
                  setView((v) => zoomAt(v, { x: viewport.w / 2, y: viewport.h / 2 }, k / v.k))
                }
                onReset={() => zoomBy(1 / view.k)}
                onFit={fit}
              >
                {showMinimap && (
                  <MapMinimap
                    positions={projected}
                    view={view}
                    viewport={loose ? { ...viewport, h: viewport.h + floor + 12 } : viewport}
                    onView={setView}
                    selectedId={sel.primary}
                    label={t('dmap.minimap.label')}
                  />
                )}
              </MapZoom>
            )}
          </div>
        )}

        {picker && (
          <KindPicker
            t={t}
            mode={picker.mode}
            fromName={pickerNames.from}
            toName={pickerNames.to}
            blocked={pickerBlocked}
            reverseReason={
              canBeSource(picker.mode === 'create' ? picker.fromId : picker.toId)
                ? ''
                : t(
                    `dmap.reason.${sourceReason(picker.mode === 'create' ? picker.fromId : picker.toId)}`,
                  )
            }
            anchor={picker.anchor}
            containerRef={rootRef}
            onPick={pickKind}
            onReverse={reversePicker}
            onClose={() => setPicker(null)}
          />
        )}

        {popLink && byId.has(popLink.fromDocumentId) && byId.has(popLink.toDocumentId) && (
          <LinkPopover
            key={edgePop}
            t={t}
            lang={lang}
            link={popLink}
            pending={isPendingLink(popLink) || savingNotes.has(popLink.id)}
            fromDoc={byId.get(popLink.fromDocumentId)}
            toDoc={byId.get(popLink.toDocumentId)}
            blocked={
              linkOptions(links, popLink.fromDocumentId, popLink.toDocumentId, popLink.id).kinds
            }
            canEdit={canEdit && canBeSource(popLink.fromDocumentId)}
            denied={
              canEdit && !canBeSource(popLink.fromDocumentId)
                ? sourceReason(popLink.fromDocumentId)
                : ''
            }
            anchor={popAnchor}
            containerRef={rootRef}
            workbench={onNavigate && workbenchTarget(projectId, popLink)}
            matrix={onNavigate && matrixTarget(projectId, popLink, { reverse: false })}
            reverseBlocked={
              canBeSource(popLink.toDocumentId)
                ? linkOptions(links, popLink.toDocumentId, popLink.fromDocumentId, popLink.id)
                    .kinds[popLink.kind]
                : sourceReason(popLink.toDocumentId)
            }
            onReverse={() =>
              changeLink(popLink, {
                fromDocumentId: popLink.toDocumentId,
                toDocumentId: popLink.fromDocumentId,
              })
            }
            onChangeKind={(kind, customName) =>
              changeLink(popLink, kind === 'other' ? { kind, customName } : { kind })
            }
            onSaveNote={(note) => saveEdgeNote(popLink.id, note)}
            onDelete={() => {
              focusNode(popLink.fromDocumentId)
              setEdgePop(null)
              setDelLink(popLink)
            }}
            onGo={(target) => {
              setEdgePop(null)
              navigateTo(onNavigate, target)
            }}
            onClose={() => setEdgePop(null)}
          />
        )}

        {filterAt && (
          <MapFilter
            t={t}
            filter={filter}
            statuses={stages
              .filter(
                (s) =>
                  [
                    'draft',
                    'review',
                    'reviewed',
                    'control',
                    'checked',
                    'approval',
                    'approved',
                    'published',
                    'obsolete',
                  ].includes(s) ||
                  documents.some((d) => stageOf(d) === s) ||
                  filter.statuses.has(s),
              )
              .concat(filter.statuses.has('in_review') ? ['in_review'] : [])}
            anchor={filterAt}
            containerRef={rootRef}
            onChange={setFilter}
            onClose={() => setFilterAt(null)}
          />
        )}

        {helpAt && (
          <ShortcutSheet
            t={t}
            anchor={helpAt}
            containerRef={rootRef}
            readOnly={!canEdit}
            onClose={() => setHelpAt(null)}
          />
        )}

        {menu && menuItems?.length > 0 && (
          <MapContextMenu
            key={`${menu.mode}-${menu.id || ''}`}
            anchor={menu.anchor}
            containerRef={rootRef}
            label={menuLabel}
            items={menuItems}
            testId="dm-menu"
            onClose={() => setMenu(null)}
          />
        )}

        <div role="status" aria-live="polite" className="sr-only" data-testid="dm-live">
          {live}
        </div>
      </div>

      {exportOpen && (
        <MapExportDialog
          t={t}
          graph={scopeInput}
          defaultScope={defaultScope}
          onExport={exportMap}
          onClose={() => setExportOpen(false)}
        />
      )}
      <ReasonModal
        open={Boolean(delLink)}
        onClose={() => setDelLink(null)}
        onConfirm={confirmDelete}
        title={windowTitle(t('dmap.del.title'))}
        itemLabel={delLink ? edgeLabel(delLink) : ''}
        warning={t('dmap.del.warning')}
        hint={t('reason.hint')}
        confirmLabel={t('dmap.del.title')}
      />
      <DuplicateDialog
        t={t}
        open={Boolean(dupDoc)}
        doc={dupDoc}
        onClose={() => setDupDoc(null)}
        onConfirm={confirmDuplicate}
      />
    </div>
  )
}
