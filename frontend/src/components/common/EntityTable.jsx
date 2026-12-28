// ============================================================================
//  EntityTable.jsx  —  Gereksinim / Test / Sozluk icin ortak liste tablosu.
//
//  SUTUN DUZENI (Issue #105): hangi sutunlarin GORUNECEGI ve HANGI SIRADA
//  cizilecegi artik kaydedilmis bir Gorunum'den (Saved View) gelebilir.
//    - `columns` (eski prop): sayfada hangi opsiyonel sutunlarin ANLAMLI
//      oldugunu soyler (orn. tip kilitliyse 'type' yok). Degismedi.
//    - `columnKeys` (yeni, opsiyonel): SIRALI gorunur sutun anahtarlari
//      ('code', 'title', 'type', 'field', 'status', 'attr:<key>', 'links',
//      'approval', 'approvalStatus', 'actions'). Verilmezse eski davranis
//      birebir korunur (varsayilan katalog sirasi, hepsi gorunur).
//  Anahtar sozlugu tek kaynaktan gelir: utils/viewConfig.js columnCatalog.
//  Secim kutusu ve agac "BOLUM" sutunu duzenin DISINDADIR — biri toplu secim
//  altyapisina, digeri agac moduna aittir; gizlenmeleri tabloyu islevsiz
//  birakirdi.
//
//  ATANAN KISI SUTUNU YOKTUR: atama artik COKLUDUR (bir kayda birden fazla
//  sorumlu), bu da satiri sisirir. Atananlar goz (Read) ikonuyla acilan
//  ViewModal'in "Atanan Kisiler" bolumunde, atama sirasiyla gosterilir.
//
//  Diger ozellikler:
//    - Goz ikonu (Read): detay + zengin metin editorlu aciklama modalini acar.
//    - Onay sutunu (Check Circle): "Baglantilar" ile "Eylemler" arasinda.
//    - Onay Durumu sutunu: PM'e ozel "Onay Detayi" butonu + durum rozeti.
//    - Izin bazli kalem/cop kilidi + onaylanan satirin donmasi (freeze).
//    - SATIR GENISLETME (Issue #123): "BAG" sutunu yalnizca bir SAYI
//      gosteriyordu; satirin basindaki ok ile satir acilir ve o kaydin ust/alt
//      baglari + dogrulayan test senaryolari (sonucuyla) KOD + BASLIK olarak
//      listelenir, bir koda tiklaninca hedef kayit acilir. Veri satir basina
//      cekilmez: cagiran taraf TOPLU bir indeks (utils/linkIndex.js) kurup
//      `linkSummaryFor` ile verir — ek sorgu maliyeti yoktur.
//      Ayni ozet, bagsiz (yetim) kayitlari ve "alt bag beklenen ama alt bagi
//      olmayan" kayitlari kod hucresinde rozetle isaretler; istenirse
//      "Üst Bağlar" / "Alt Bağlar" AYRI SUTUN olarak da acilabilir
//      (columnKeys: 'linksUp' / 'linksDown', bkz. utils/viewConfig.js).
//  Test/gereksinim sayfalari izin fonksiyonlarini prop olarak gecer.
// ============================================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { traceStateOf } from '../../utils/traceState.js'
import { BADGE_GROUP_OF_COLUMN } from '../../utils/badgeGroups.js'
import { personnelName } from '../../utils/format.js'
import { labelLang } from '../../utils/lang.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import {
  columnCatalog,
  sortFieldOfColumn,
  defaultColumnLayout,
  entityAttrDefs,
  visibleColumnKeys,
} from '../../utils/viewConfig.js'
import {
  bulkPresetOf,
  cellFailureOf,
  cellFieldOf,
  cellValueOf,
  DESCRIPTION_FIELD,
  documentBlock,
  editabilityVerdict,
  isInvalidCellValue,
  NUMBER_SEED,
  parseCellInput,
  patchFieldName,
  sameCellValue,
} from '../../utils/cellEdit.js'
import useEditability from '../../hooks/useEditability.js'
import { isTadRich } from '../spec/tadText.js'
import DescriptionCellEditor from './DescriptionCellEditor.jsx'
import SortMark from './SortMark.jsx'
import { useWindowedRows } from '../../hooks/useWindowedRows.js'
import useRowMotion from '../../hooks/useRowMotion.js'
import { useUnderlap } from '../../utils/glassMotion.js'
import { ESTIMATE_BY_DENSITY, WINDOW_THRESHOLD } from '../../utils/windowing.js'
import { EntityRow, EMPTY, ALIGN, MIN_W, MIN_W_DENSE, stickyHead } from './EntityRow.jsx'

// Olcek (FE-18/PERF-17): tek seferde DOM'a cizilen satir sayisi. Esigin ALTINDAKI listelerde
// satirlar parca parca (kaydirinca / dugmeyle) eklenir; esigin USTUNDE govde pencerelenir
// (yalniz gorunen satirlar DOM'da; bkz. hooks/useWindowedRows.js).
export const ROW_CHUNK = 200

const noop = () => {}
const T = () => true
const F = () => false

// Satirlarin cagri aninda en guncel prop'u cagiran KARARLI sarmalayicilari (bkz. EntityRow.jsx).
const FN_NAMES = [
  'onToggleExpand',
  'onRowDragStart',
  'onRowDragEnd',
  'onRowDrop',
  'rowDropAllowed',
  'onRowActivate',
  'onOpenSuspect',
  'onOpenLinked',
  'onEdit',
  'onDelete',
  'onManageLinks',
  'onView',
  'onCopyLink',
  'onImpact',
  'onAddChild',
  'onMove',
  'onDuplicate',
  'onReject',
  'onToggleApprove',
  'onApprovalDetail',
  'relatedActions',
  'onToggleRow',
  'toggleExpanded',
  'noteShift',
  'beginEdit',
  'onCellKeyDown',
  'setActiveCell',
  'setDraft',
  'retryCell',
  'dismissCell',
  'fillDown',
  'beginDescription',
]
// Varligi (undefined olup olmadigi) satir gorunumunu etkileyen islev prop'lari.
const HAS_NAMES = [
  'onToggleExpand',
  'onRowDragStart',
  'onRowDragEnd',
  'onRowDrop',
  'rowDropAllowed',
  'rowDraggable',
  'onRowActivate',
  'onOpenSuspect',
  'onOpenLinked',
  'onEdit',
  'onDelete',
  'onManageLinks',
  'onView',
  'onCopyLink',
  'onImpact',
  'onAddChild',
  'onMove',
  'onDuplicate',
  'onReject',
  'relatedActions',
  'onToggleRow',
  'verificationFor',
  'verifiedFor',
]

export default function EntityTable({
  rows,
  columns = ['type', 'field', 'status', 'links'],
  // Kayitli Gorunum'den gelen SIRALI gorunur sutun anahtarlari (opsiyonel).
  columnKeys = null,
  attributeEntityType, // 'requirement' | 'testcase' — modular oznitelik sutunlari icin
  linkCountFor,
  // 2b-3 (K-2): (row) => { code, sectionNumber, title } | null — "Belge" sütunu (belgedeki yer).
  placementFor = null,
  // Aşama 2: Map<kayıt id, açık tartışma sayısı> — satırda çip olarak gösterilir.
  threadCounts = null,
  // 5b: (row) => { key, name, category, color } | null — 'workflowState' sütunu (toplu item-states).
  workflowStateFor = null,
  // Adım 11: (row) => { kind, text, ... } | null — 'externalStatus' sütunu (toplu dış bağ okuması).
  externalStatusFor = null,
  // --- Issue #123: satir genisletme + bag ozeti -----------------------------
  //  expandable      : satir basina ac/kapa oku cikar (agac modunda degil)
  //  linkSummaryFor  : (row) => utils/linkIndex.js linkSummaryOf ciktisi.
  //                    TOPLU kurulmus bir indeksten okunur; bu bilesen asla
  //                    satir basina istek atmaz.
  //  onOpenLinked    : ({ kind, node }) => void — bagli koda tiklandiginda
  //                    hedef kaydi acar (ViewModal).
  //  expandShowsChildren: alt bag/test bolumleri anlamli mi (testlerde degil)
  expandable = false,
  linkSummaryFor,
  onOpenLinked,
  expandShowsChildren = true,
  // --- Issue #57: supheli bag gostergesi ---
  suspectCountFor, // (row) => suspect bag sayisi; verilmezse gosterge kapali
  onOpenSuspect, // (row) => tiklandiginda supheli bag yonetim sayfasina gider
  onEdit,
  onDelete,
  onManageLinks,
  onView,
  onCopyLink,
  onImpact,
  // UI-27: agac dugumu baglam eylemleri. Satir icin uygunluk *Row ile verilir.
  onAddChild, // (row) => alt gereksinim ekleme formunu ac
  canAddChildRow,
  onMove, // (row) => 'Tasi' (MoveParentModal)
  canMoveRow,
  // (satır) => başkasının dokümanındaki maddenin kapanma nedeni (docTable.js `ownerBlockOf`), yoksa null.
  ownerBlockFor,
  // UI-26: sutun basliginda siralama. `onSort(alan)` verilirse siralanabilir
  // basliklar dugme olur; `sortBy`/`sortDir` aria-sort'u surer.
  sortBy,
  sortDir = 'asc',
  onSort,
  titleKey = 'title',
  statusLabel,
  // Gereksinim sayfalarinda durum kendi basina degil, DOGRULAYAN (Verifies)
  // test senaryosundan turetilir. Verilirse: false donerse "Dogrulanamaz"
  // rozeti gosterilir (bagli test yok); true ise r.status normal sekilde
  // gosterilir (r.status zaten backend cascade'i ile test sonuclarindan
  // hesaplanir — bkz. backend/src/cascade.js). Verilmezse eski davranis.
  verifiedFor,
  // Issue #105: Dogrulama durumunun TAM hali. (row) => buildVerificationIndex
  // ozeti; verilirse Durum sutununda dort ayri durum gosterilir
  // ("Doğrulanamaz" / "Doğrulanmayı Bekliyor" / "Doğrulandı" /
  // "Doğrulama Başarısız") + kac testin onaylandigi sayaci. `verifiedFor`
  // yalnizca "bagli test var mi" ayrimini yapabildigi icin bu onceliklidir.
  verificationFor,
  // --- Izin/onay entegrasyonu ---
  showApproval = false,
  canEditRow = T,
  canDeleteRow,
  canManageLinksRow,
  canApproveRow = F,
  showApprovalDetail = false,
  approvalInfoFor, // (row) => { approved, voted }
  onToggleApprove = noop,
  onApprovalDetail = noop,
  // Reddet aksiyonu: testte DERHAL "Failed" yapar (tek yetkili yeterli), gereksinimde
  // konsensus oy yuvasina 'reject' yazar (bkz. Hierarchy.jsx). Verilmezse reddet
  // butonu gosterilmez.
  onReject,
  // Reddet butonunun tooltip metni; verilmezse test-odakli varsayilan kullanilir.
  rejectTitle,
  // Test senaryosu tablosu: DURUM sutunu dogrulama sonucu (verificationStatus),
  // Onay Durumu sutunu TANIM onayi olarak gosterilir (iki ayri eksen).
  testMode = false,
  approvalStatusLabel,
  // Istek suren kayit id'leri: onay/red dugmeleri kilitlenir (cift tik korumasi).
  approvalBusyIds,
  // --- Geriye donuk uyumluluk (eski cagiranlar) ---
  canManageLinks = true,
  canDelete = true,
  // --- Toplu secim (opsiyonel) ---
  selectable = false,
  // (satır) => boolean: onaylı (kilitli) satır da seçilebilir (yalnız toplu koşum için).
  lockedSelectable,
  selectedIds,
  onToggleRow,
  onToggleAll,
  allSelected = false,
  someSelected = false,
  // --- Agac modu (PBS / Urun Agaci, Issue #9) ------------------------------
  //  treeMode acikken satirlar duz liste degil, HIYERARSIK gorunur:
  //  - "BOLUM" sutunu DOORS tarzi anahat numarasini gosterir (1, 1.1, 3.3.2)
  //  - baslik hucresi derinlige gore girintilenir
  //  - alt kirilimi olan satirlarda ac/kapa oku cikar (lazy-load)
  //  Satirlar `_depth`, `_outline`, `_hasChildren`, `_expanded`, `_loading`
  //  alanlarini tasir (cagiran taraf hesaplar).
  // Baslik altindaki aciklama onizlemesi. PBS agacinda kapatilir: orada
  // aciklama yalnizca satirdaki "goruntule" (goz) ikonuyla acilan
  // ViewModal'da gosterilir.
  showDescription = true,
  treeMode = false,
  onToggleExpand,
  // Surukle-birak ile tasima (yalnizca treeMode'da anlamli)
  onRowDragStart,
  onRowDragEnd,
  onRowDrop,
  rowDraggable,
  rowDropAllowed,
  // Bir seferde cizilen satir sayisi (testler/kucuk ekranlar icin ayarlanabilir).
  rowChunk = ROW_CHUNK,
  // --- Yeni kabuk (05 §3.4, adim 3): hepsi OPSIYONELDIR; verilmezse eski cizim ---
  //  density      : 'compact' | 'normal' | 'comfortable' — satir yuksekligi (28/36/48 px),
  //                 tek satir baslik (comfortable'da 2. satir aciklama)
  //  stickyCode   : secim + Kod sutunlari yatay kaydirmada solda sabit kalir
  //  traceColumns : ↑ Ust · ↓ Alt · ⚗ Test iz sutunlari (linkSummaryFor'dan); eksik = kirmizi
  //  actionsMenu  : 12 simgeli satir eylemi yerine 3 birincil + etiketli "Diger" menusu
  //  activeRowId / onRowActivate : satira tiklayinca yan panel acilir (kod bir dugmedir)
  //  scrollY      : tablo kabi ust bileseni doldurur, baslik satiri yapisik kalir
  density = null,
  stickyCode = false,
  traceColumns = false,
  actionsMenu = false,
  hideActions = false,
  activeRowId = null,
  onRowActivate = null,
  scrollY = false,
  // Iz ciplerinde kodun basindan kirpilacak ortak onek (tam kod title'da).
  codePrefix = '',
  // Kod sutununda da ortak onek kirpilir (yan panel aciksken yer kazanmak icin).
  shortenCodes = false,
  // --- 2b-2 (K-3): HUCRE DUZENLEME (ızgara) ---------------------------------------------------
  //  cellEdit = { entityType, methods, onCommit(row, field, value) => Promise, canEditCell?(row, field) => {ok, reason} }
  //  (methods = planlanan yontem listesi [{ key, code, label }], sayfa usePlannedMethods ile verir;
  //   gereksinimde hucre COKLU secimdir ve deger kanonik virgullu metindir: "T,A")
  //  Verilirse tablo `role=grid` olur; baslik, madde basligi, konu alani, planlanan yontem ve oznitelik
  //  hucreleri F2 / Enter / cift tik ile yerinde duzenlenir (Enter kaydeder, Esc vazgecer, Tab / Shift+Tab
  //  sonraki / onceki duzenlenebilir hucreye gecer). Kayit sayfanin `onCommit`i ile NORMAL guncelleme
  //  yolundan gider (expectedVersion, onay/duzenleme kilidi, izin, cakisma sunucuda); iyimser gorunum,
  //  hata olursa geri alinir ve neden hucrede gosterilir. Aciklama zengin metindir: duzenleyicide kalir.
  cellEdit = null,
  // 2b-2 (K-4): "Çoğalt" ve "İlgili madde oluştur" satır eylemleri ("Diğer" menüsüne eklenir).
  //  relatedActions: (row) => [{ key, label, onSelect, disabled? }]
  onDuplicate,
  canDuplicateRow,
  relatedActions,
  // Gorunur sutunlari (anahtar + etiket) disariya verir: "Bu gorunumu Excel'e aktar" bunu okur.
  visibleColumnsRef = null,
  // --- Olcek: pencereleme + secim araligi ---------------------------------------------------
  //  windowAfter   : cizilecek satir sayisi bunu asarsa govde pencerelenir (varsayilan 300)
  //  onSelectRange : (ids, secili) => void — Shift+tik ile aradaki TUM satirlar (cizilmeyenler dahil)
  //  apiRef        : { current } — { scrollToId(id, align) } (cizilmemis satira da kaydirir)
  windowAfter = WINDOW_THRESHOLD,
  onSelectRange,
  apiRef = null,
}) {
  const { t, lang } = useLang()
  const {
    attributeDefs,
    fields: subjectFields,
    personnel,
    components: compList,
    projectId,
  } = useApp()
  const dense = Boolean(density)
  const twoLine = density === 'comfortable'
  const pad = dense ? 'px-3' : 'px-4 py-3'
  const headPad = dense ? 'px-3 py-1.5' : 'px-4 py-3'
  const rowHeight = dense ? `var(--ui-row-${density})` : undefined

  // --- Satir cizimi: esik alti parca parca, esik ustu pencereli ---------------------------------
  // Liste degisti (baska sayfa/filtre -> ilk satir farkli): pencere basa alinir.
  // Render sirasinda turetilmis durum (effect + setState fazladan render uretir).
  // Agac ac/kapa yalniz satir sayisini degistirir; ilerleme korunur.
  const firstRowId = rows[0]?.id
  const [win, setWin] = useState({ key: firstRowId, limit: rowChunk })
  let limit = win.limit
  if (win.key !== firstRowId) {
    limit = rowChunk
    setWin({ key: firstRowId, limit: rowChunk })
  }
  const setLimit = (fn) => setWin((w) => ({ key: firstRowId, limit: fn(w.limit) }))
  const wrapRef = useRef(null)
  const bodyRef = useRef(null)
  const windowing = rows.length > windowAfter
  const win2 = useWindowedRows({
    enabled: windowing,
    rows,
    estimate: ESTIMATE_BY_DENSITY[density] || undefined,
    wrapperRef: wrapRef,
    bodyRef,
    scrollY,
  })
  useUnderlap(wrapRef, scrollY)
  // Esik ustunde TUM liste sanaldir (parca parca yukleme gerekmez; yazdirirken hepsi cizilir).
  const listRows = windowing ? rows : rows.length > limit ? rows.slice(0, limit) : rows
  const hiddenCount = rows.length - listRows.length
  const visibleRows = win2.windowed ? listRows.slice(win2.start, win2.end) : listRows
  // Satır hareketleri (yeni satır, silinen, süzgeç, sıralama, yükleme); pencereli listede kapalı.
  useRowMotion({ bodyRef, rows, shown: visibleRows, enabled: !win2.windowed })
  const sentinelRef = useRef(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || hiddenCount <= 0 || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(
      (list) => {
        if (list.some((e) => e.isIntersecting)) setLimit((n) => n + rowChunk)
      },
      { rootMargin: '400px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenCount, rowChunk])

  // Genisletilmis satirlar SADECE gorunum durumudur (kaydedilmez).
  const [expandedIds, setExpandedIds] = useState(() => new Set())
  // Agac modunda satir basindaki ok ZATEN alt kirilim icin kullanilir.
  const expandEnabled = expandable && !treeMode && Boolean(linkSummaryFor)
  const toggleExpanded = (id) =>
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // Modular oznitelik sutunlari: projede tanimli her oznitelik icin bir sutun.
  const attrDefs = useMemo(
    () => entityAttrDefs(attributeDefs, attributeEntityType),
    [attributeDefs, attributeEntityType],
  )

  // Sayfanin cizebilecegi TUM sutunlar (varsayilan sirayla) + gorunur olanlar.
  // Gorunum verilmisse onun sirasi/gorunurlugu gecerlidir; katalogda olmayan
  // bir anahtar (orn. silinmis oznitelik) sessizce atlanir.
  const colSig = columns.join('|')
  const keySig = Array.isArray(columnKeys) ? columnKeys.join('|') : ''
  const { catalogMap, renderKeys } = useMemo(() => {
    const catalog = columnCatalog({
      t,
      columns,
      attrDefs,
      showApproval,
      statusLabel,
      approvalStatusLabel,
    })
    const map = new Map(catalog.map((c) => [c.key, c]))
    const ks = (
      Array.isArray(columnKeys) && columnKeys.length
        ? columnKeys
        : visibleColumnKeys(defaultColumnLayout(catalog))
    )
      .filter((k) => map.has(k))
      // Menu modunda onay/ret simgeleri "Diger" menusune tasinir (ayri sutun yok).
      .filter((k) => !(actionsMenu && k === 'approval'))
      // Gorev tanimi 27: yan panel varken satir eylemi yoktur (isler paneldedir).
      .filter((k) => !(hideActions && k === 'actions'))
      // Iz sutunlari varken "Bag" sayaci gereksizdir.
      .filter((k) => !(traceColumns && k === 'links'))
    // Iz sutunlari: Durum'dan hemen sonra (yoksa Eylemler'den once / sona) eklenir.
    const TRACE_KEYS = ['traceUp', 'traceDown', 'traceTests']
    let out = ks
    if (traceColumns) {
      out = []
      let placed = false
      for (const k of ks) {
        if (k === 'actions' && !placed) {
          out.push(...TRACE_KEYS)
          placed = true
        }
        out.push(k)
        if (k === 'status' && !placed) {
          out.push(...TRACE_KEYS)
          placed = true
        }
      }
      if (!placed) out.push(...TRACE_KEYS)
    }
    return { catalogMap: map, renderKeys: out }
    // columns / columnKeys diziler: imzalari (colSig / keySig) bagimlilik sayilir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    t,
    colSig,
    keySig,
    attrDefs,
    showApproval,
    statusLabel,
    approvalStatusLabel,
    actionsMenu,
    hideActions,
    traceColumns,
  ])
  const virtualLabel = useMemo(
    () => ({
      traceUp: t('shell.trace.up'),
      traceDown: t('shell.trace.down'),
      traceTests: t('shell.trace.tests'),
    }),
    [t],
  )
  if (visibleColumnsRef)
    visibleColumnsRef.current = renderKeys.map((k) => ({
      key: k,
      label: catalogMap.get(k)?.label ?? virtualLabel[k] ?? k,
    }))
  const attrDefOf = (key) => attrDefs.find((d) => `attr:${d.key}` === key)

  // ===== 2b-2: hucre duzenleme (izgara) ===========================================================
  const gridOn = Boolean(cellEdit)
  const cellEntityType = cellEdit?.entityType
  const cellMethods = cellEdit?.methods
  const fieldOf = useMemo(
    () => (key) =>
      gridOn
        ? key === 'description'
          ? DESCRIPTION_FIELD
          : cellFieldOf(key, { entityType: cellEntityType, attrDefs })
        : null,
    [gridOn, cellEntityType, attrDefs],
  )
  const [activeCell, setActiveCellState] = useState(null) // { rowId, key }
  const [editCell, setEditCell] = useState(null) // { rowId, key, seed? } — seed: yazarak düzenlemeyi başlatan karakter
  const [descEdit, setDescEdit] = useState(null) // { rowId, el } — açıklama (zengin metin) küçük düzenleyicisi
  // Adım 12 (A1): GÖRÜNEN satırlar için TEK toplu `POST …/editability`; satır başına istek yok.
  const ed = useEditability({
    projectId,
    entity: cellEdit?.entityType,
    rows: visibleRows,
    enabled: Boolean(cellEdit) && cellEdit.editability !== false,
  })
  // Hucre durumlari SATIR ANAHTARLI ({ [rowId]: { [key]: ... } }): her satir kendi dilimini alir.
  const [pending, setPending] = useState({}) // bekleyen (iyimser) deger
  const [savedCells, setSavedCells] = useState({}) // kisa sure "kaydedildi"
  const [cellErr, setCellErr] = useState(null) // { rowId, key, text } — geçici ileti (neden / doğrulama)
  // Başarısız kayıtlar HÜCRE ANAHTARLI: { [rowId]: { [key]: { text, fail } } }. Yazılan (kaydedilmemiş) değer
  // `pending`te durduğu sürece hata da hücrede durur; başka hücreye geçmek ya da başka kayıt hatayı silmez.
  const [fails, setFails] = useState({})
  const [liveMsg, setLiveMsg] = useState('')
  const draftRef = useRef(undefined)
  const tableRef = useRef(null)
  const shiftRef = useRef(false)
  const lastToggledRef = useRef(null)
  const setIn = (setter, rowId, key, value) =>
    setter((o) => {
      const row = { ...(o[rowId] || {}) }
      if (value === undefined) delete row[key]
      else row[key] = value
      const n = { ...o }
      if (Object.keys(row).length) n[rowId] = row
      else delete n[rowId]
      return n
    })
  const optionsOf = useMemo(
    () => (f) =>
      f.kind === 'method' || f.kind === 'methods'
        ? (cellMethods || []).map((m) => ({
            value: m.key,
            label: m.code ? `${m.code} — ${m.label}` : m.label,
          }))
        : f.kind === 'assignees'
          ? (personnel || []).map((p) => ({ value: p.id, label: personnelName(p) || p.id }))
          : f.kind === 'component'
            ? (compList || []).map((c) => ({ value: c.id, label: c.name || c.id }))
            : f.kind === 'field'
              ? (subjectFields || []).map((x) => ({ value: x.name, label: x.name }))
              : f.kind === 'attr' && f.def.dataType === 'select'
                ? (f.def.options || []).map((o) => ({ value: o.value, label: o.label }))
                : [],
    [cellMethods, personnel, compList, subjectFields],
  )
  // Satir hedefine odak: hedef pencerenin disindaysa once kaydirilir, cizilince odaklanir.
  const cellEl = (rowId, key) =>
    tableRef.current?.querySelector(
      `tr[data-row-id="${CSS.escape(String(rowId))}"] [data-cell-key="${CSS.escape(key)}"]`,
    )
  const focusCell = (rowId, key, tries = 0) =>
    requestAnimationFrame(() => {
      const el = cellEl(rowId, key)
      if (el) el.focus?.({ preventScroll: false })
      else if (tries < 8) focusCell(rowId, key, tries + 1)
    })
  // Hedef hucre cizilmisse hemen, degilse (pencere disi) cizilince odaklanir.
  const focusCellSoon = (rowId, key) => {
    const el = cellEl(rowId, key)
    if (el) el.focus?.({ preventScroll: false })
    else focusCell(rowId, key)
  }
  const indexOfRow = (rowId) => listRows.findIndex((x) => x.id === rowId)
  const revealRow = (rowId) => {
    if (!win2.windowed) return
    const i = indexOfRow(rowId)
    if (i >= 0) win2.revealIndex(i, 'nearest')
  }
  const documentBlockFor = (r) => documentBlock(ed.itemOf(r.id), t, ownerBlockFor?.(r))
  const editVerdict = (r, f) => {
    if (!gridOn || !f) return { ok: false }
    if (r.locked) return { ok: false, reason: t('tbl2.cell.approved') }
    if (!(canEditRow ? canEditRow(r) : true)) return { ok: false, reason: t('tbl2.cell.noPerm') }
    const closed = documentBlockFor(r).edit
    if (closed) return { ok: false, reason: closed }
    // Sunucunun toplu önceden bilgisi (onaylı-kilitli, başkası düzenliyor, yaşam döngüsü, izin): neden ipucunda.
    const ev = editabilityVerdict(ed.itemOf(r.id), t, patchFieldName(f))
    if (ev && !ev.ok) return ev
    // The one-line cell editor would replace formatting, tables and pictures with plain text.
    if (f.kind === 'attr' && isTadRich(cellValueOf(r, f)))
      return { ok: false, reason: t('tbl2.cell.formatted') }
    const base = cellEdit.canEditCell ? cellEdit.canEditCell(r, f) : { ok: true }
    return ev?.needsChangeRequest && base.ok ? { ...base, needsCr: true } : base
  }
  // Yazarak düzenleme: yalnız metin benzeri düzenleyiciler karakteri alır (seçim listelerinde yok sayılır).
  const acceptsSeed = (f, seed) =>
    f.kind === 'text' ||
    (f.kind === 'attr' &&
      (f.def.dataType === 'number'
        ? NUMBER_SEED.test(String(seed))
        : ['text', undefined].includes(f.def.dataType)))
  const beginEdit = (r, key, seed) => {
    const f = fieldOf(key)
    if (!f) return
    const v = editVerdict(r, f)
    if (!v.ok) {
      if (v.reason) setLiveMsg(v.reason)
      setCellErr(v.reason ? { rowId: r.id, key, text: v.reason } : null)
      return
    }
    const seeded = seed != null && acceptsSeed(f, seed)
    draftRef.current = seeded ? seed : undefined
    // Başarısız bir kaydın hücresi yeniden düzenlenirken hata iletisi kalkar; yazılan değer düzenleyiciye gelir.
    // Yalnız BU hücrenin iletisi kalkar: başka hücrenin iletisini silmek satırları kaydırır ve çift tıklamanın
    // ikinci tıkından sonra işaretçi altındaki satır değişirdi (düzenleyici yanlış satırda açılırdı).
    setCellErr((c) => (c && c.rowId === r.id && c.key === key ? null : c))
    setIn(setFails, r.id, key, undefined) // yalnız BU hücrenin hatası; başka hücrelerin hatası kalır
    setActiveCellState({ rowId: r.id, key })
    setEditCell({ rowId: r.id, key, seed: seeded ? seed : undefined })
  }
  const inflightRef = useRef(new Set()) // `${rowId}\u0001${key}` — kayıt süren hücreler
  const cancelEdit = (r, key) => {
    setEditCell(null)
    // Başarısız bir değerin yeniden düzenlemesinden Esc: o değerden de vazgeçilir (hata iletisi zaten kalktı).
    if (!inflightRef.current.has(`${r.id}\u0001${key}`)) setIn(setPending, r.id, key, undefined)
    focusCell(r.id, key)
  }
  // Çekirdek kayıt: iyimser değer görünür; başarıda yalnız o satır yerinde güncellenir (PATCH …/field);
  // başarısızlıkta yazılan değer hücrede KALIR, hata hücrede (not / talep / yeniden dene) ele alınır.
  const submitCell = async (r, key, value, extra = {}) => {
    const f = fieldOf(key)
    setIn(setPending, r.id, key, value)
    setIn(setFails, r.id, key, undefined)
    setCellErr(null)
    const flight = `${r.id}\u0001${key}`
    inflightRef.current.add(flight)
    try {
      const res = await cellEdit.onCommit(r, f, value, extra, {
        needsCr: Boolean(editVerdict(r, f).needsCr),
      })
      ed.keep(r.id, res?.version)
      setIn(setPending, r.id, key, undefined)
      setIn(setSavedCells, r.id, key, true)
      setLiveMsg(t('tbl2.cell.saved'))
      setTimeout(() => setIn(setSavedCells, r.id, key, undefined), 1600)
      return true
    } catch (e) {
      const fail = cellFailureOf(e, t)
      setIn(setFails, r.id, key, { text: fail.text, fail: { ...fail, value } })
      setLiveMsg(fail.text)
      // Sürüm çakışması: satırı yenile (yazılan değer korunur; "yeniden dene" yeni sürümle gider).
      if (fail.kind === 'conflict') Promise.resolve(cellEdit.onRefreshRow?.(r)).catch(() => {})
      return false
    } finally {
      inflightRef.current.delete(flight)
    }
  }
  const commitEdit = async (r, key) => {
    const f = fieldOf(key)
    const raw = draftRef.current
    setEditCell(null)
    if (!f || raw === undefined) return
    const value = parseCellInput(f, raw)
    if (isInvalidCellValue(value)) {
      // Geçersiz sayı: kayıt YAPILMAZ (değer sessizce silinmez); ileti hücrede, bekleyen değer atılır.
      setIn(setPending, r.id, key, undefined)
      setIn(setFails, r.id, key, undefined)
      const text = t('cell.invalidNumber')
      setCellErr({ rowId: r.id, key, text })
      setLiveMsg(text)
      return
    }
    if (sameCellValue(value, cellValueOf(r, f))) {
      // Değişiklik yok (başarısız bir değerden özgün değere dönüldüyse hata da kalkar).
      setIn(setPending, r.id, key, undefined)
      setIn(setFails, r.id, key, undefined)
      setCellErr((c) => (c && c.rowId === r.id && c.key === key ? null : c))
      return
    }
    await submitCell(r, key, value)
  }
  const retryCell = (rowId, key, extra) => {
    const r = rows.find((x) => x.id === rowId)
    const value = fails[rowId]?.[key]?.fail?.value
    if (!r || value === undefined) return
    submitCell(r, key, value, extra)
  }
  const dismissCell = (rowId, key) => {
    setIn(setPending, rowId, key, undefined)
    setIn(setFails, rowId, key, undefined)
    setCellErr(null)
    focusCell(rowId, key)
  }
  // "Aşağı doldur": etkin hücrenin değerini seçili satırlara toplu düzenleme akışıyla (talep desteği, engellenenler
  // raporlanır) uygular; sayfa `cellEdit.onFillDown` ile pencereyi açar.
  const fillDown = (r, key) => {
    const f = fieldOf(key)
    if (!f || !cellEdit.onFillDown) return
    const targets = rows.filter((x) => selectedIds?.has(x.id) && x.id !== r.id && !x.locked)
    if (!targets.length) {
      setLiveMsg(t('cell.fill.noSelection'))
      return
    }
    const preset = bulkPresetOf(f, cellValueOf(r, f))
    if (!preset) {
      setLiveMsg(t('cell.fill.unsupported'))
      return
    }
    cellEdit.onFillDown({ source: r, field: f, rows: targets, preset })
  }
  const beginDescription = (r, el) => {
    const f = fieldOf('description')
    if (!f) return
    const v = editVerdict(r, fieldOf('title') || f)
    if (!v.ok) {
      if (v.reason) setLiveMsg(v.reason)
      setCellErr(v.reason ? { rowId: r.id, key: 'title', text: v.reason } : null)
      return
    }
    setDescEdit({ rowId: r.id, el })
  }
  const nextEditable = (rowId, key, dir) => {
    const keysE = renderKeys.filter((k) => fieldOf(k))
    let ri = indexOfRow(rowId)
    let ki = keysE.indexOf(key)
    for (let guard = 0; guard < listRows.length * Math.max(1, keysE.length) + 2; guard += 1) {
      ki += dir
      if (ki >= keysE.length) {
        ki = 0
        ri += 1
      } else if (ki < 0) {
        ki = keysE.length - 1
        ri -= 1
      }
      if (ri < 0 || ri >= listRows.length || keysE.length === 0) return null
      const row = listRows[ri]
      if (editVerdict(row, fieldOf(keysE[ki])).ok) return { row, key: keysE[ki] }
    }
    return null
  }
  const onCellKeyDown = (e, r, key, editable) => {
    const editing = editCell && editCell.rowId === r.id && editCell.key === key
    if (editing) {
      if (e.key === 'Enter') {
        // Excel akışı: Enter kaydeder ve ALT satıra iner (Shift+Enter üst satıra).
        e.preventDefault()
        commitEdit(r, key)
        const nxt = listRows[indexOfRow(r.id) + (e.shiftKey ? -1 : 1)]
        if (nxt) {
          revealRow(nxt.id)
          focusCellSoon(nxt.id, key)
        } else focusCell(r.id, key)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancelEdit(r, key)
      } else if (e.key === 'Tab') {
        e.preventDefault()
        const nxt = nextEditable(r.id, key, e.shiftKey ? -1 : 1)
        commitEdit(r, key)
        if (nxt) {
          beginEdit(nxt.row, nxt.key)
          revealRow(nxt.row.id)
          focusCell(nxt.row.id, nxt.key)
        } else focusCell(r.id, key)
      }
      return
    }
    if (e.target !== e.currentTarget) return // hucre ici dugme / baglanti: kendi davranisi
    const failedHere = Boolean(fails[r.id]?.[key])
    if ((e.key === 'F2' || e.key === 'Enter') && editable && !e.shiftKey) {
      e.preventDefault()
      beginEdit(r, key)
    } else if (e.key === 'F2' && e.shiftKey && key === 'title') {
      // Shift+F2: açıklama (zengin metin) küçük düzenleyicisi
      e.preventDefault()
      beginDescription(r, e.currentTarget)
    } else if (e.key === 'Enter' || e.key === 'F2') {
      // duzenlenemez hucrede neden duzenlenemedigini soyle
      const f = fieldOf(key)
      const v = f ? editVerdict(r, f) : null
      if (v?.reason) {
        setCellErr({ rowId: r.id, key, text: v.reason })
        setLiveMsg(v.reason)
      }
    } else if (e.key === 'Escape' && failedHere) {
      // Başarısız kaydın yazılan değerinden vazgeç
      e.preventDefault()
      dismissCell(r.id, key)
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D') && editable) {
      e.preventDefault()
      fillDown(r, key)
    } else if (editable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Yazmaya başlama: karakter düzenleyiciyi açar ve içeriğin yerine geçer (Excel).
      e.preventDefault()
      beginEdit(r, key, e.key)
    } else if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
      const cells = [...(e.currentTarget.closest('tr')?.querySelectorAll('[data-cell-key]') || [])]
      const target = cells[cells.indexOf(e.currentTarget) + (e.key === 'ArrowLeft' ? -1 : 1)]
      if (target) {
        e.preventDefault()
        target.focus()
      }
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      // Indeks tabanli: komsu satir pencerenin disinda (cizilmemis) olsa da dogru satira gider.
      const next = listRows[indexOfRow(r.id) + (e.key === 'ArrowUp' ? -1 : 1)]
      if (next) {
        e.preventDefault()
        revealRow(next.id)
        focusCellSoon(next.id, key)
      }
    }
  }

  // --- Toplu secim: Shift+tik ile aralik (cizilmeyen satirlar dahil) ---------------------------
  const indexMap = useMemo(
    () => (onSelectRange || onToggleRow ? new Map(rows.map((r, i) => [r.id, i])) : null),
    [rows, onSelectRange, onToggleRow],
  )
  const toggleRowWithRange = (id) => {
    const shift = shiftRef.current
    shiftRef.current = false
    const last = lastToggledRef.current
    lastToggledRef.current = id
    const a = last != null ? indexMap?.get(last) : undefined
    const b = indexMap?.get(id)
    if (shift && a !== undefined && b !== undefined && a !== b) {
      const select = !(selectedIds && selectedIds.has(id))
      const ids = rows
        .slice(Math.min(a, b), Math.max(a, b) + 1)
        .filter((x) => !x.locked || lockedSelectable?.(x))
        .map((x) => x.id)
      if (onSelectRange) onSelectRange(ids, select)
      else if (onToggleRow)
        ids.forEach((x) => {
          if (Boolean(selectedIds && selectedIds.has(x)) !== select) onToggleRow(x)
        })
      return
    }
    if (onToggleRow) onToggleRow(id)
  }

  // --- Kararli islev sarmalayicilari ------------------------------------------------------------
  const props = {
    onToggleExpand,
    onRowDragStart,
    onRowDragEnd,
    onRowDrop,
    rowDropAllowed,
    rowDraggable,
    onRowActivate,
    onOpenSuspect,
    onOpenLinked,
    onEdit,
    onDelete,
    onManageLinks,
    onView,
    onCopyLink,
    onImpact,
    onAddChild,
    onMove,
    onDuplicate,
    onReject,
    onToggleApprove,
    onApprovalDetail,
    relatedActions,
    onToggleRow,
    verificationFor,
    verifiedFor,
  }
  const latest = useRef(null)
  latest.current = {
    ...props,
    onToggleRow: toggleRowWithRange,
    toggleExpanded,
    noteShift: (s) => {
      shiftRef.current = Boolean(s)
    },
    beginEdit,
    onCellKeyDown,
    setActiveCell: (rowId, key) =>
      setActiveCellState((p) => (p && p.rowId === rowId && p.key === key ? p : { rowId, key })),
    setDraft: (raw) => {
      draftRef.current = raw
    },
    retryCell,
    dismissCell,
    fillDown,
    beginDescription,
  }
  const fn = useMemo(() => {
    const o = {}
    for (const n of FN_NAMES) o[n] = (...a) => latest.current[n]?.(...a)
    return o
  }, [])
  const hasSig = HAS_NAMES.map((n) => (props[n] ? '1' : '0')).join('')
  const has = useMemo(
    () => Object.fromEntries(HAS_NAMES.map((n, i) => [n, hasSig[i] === '1'])),
    [hasSig],
  )

  // Sabit sol sutunlar: secim kutusu (40 px) + genisletme oku (32 px) + Kod.
  const leftExpand = 0
  const leftSelect = expandEnabled ? 32 : 0
  const leftCode = leftSelect + (selectable ? 40 : 0)
  const stickyBg = 'bg-ui-surface group-hover:bg-ui-surface-2'
  const labelOf = (key) => catalogMap.get(key)?.label ?? key
  const sh = useMemo(
    () => ({
      t,
      has,
      dense,
      twoLine,
      pad,
      rowHeight,
      treeMode,
      showDescription,
      titleKey,
      testMode,
      showApproval,
      showApprovalDetail,
      actionsMenu,
      rejectTitle,
      shortenCodes,
      codePrefix,
      personnel,
      compList,
      attrDefOf,
      renderKeys,
      gridOn,
      fieldOf,
      optionsOf,
      labelOf,
      cellEntityType,
      projectId,
      expandEnabled,
      expandShowsChildren,
      stickyCode,
      leftExpand,
      leftSelect,
      leftCode,
      stickyBg,
      selectable,
    }),
    // attrDefOf / labelOf yalniz attrDefs / catalogMap'e baglidir
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      t,
      has,
      dense,
      twoLine,
      pad,
      rowHeight,
      treeMode,
      showDescription,
      titleKey,
      testMode,
      showApproval,
      showApprovalDetail,
      actionsMenu,
      rejectTitle,
      shortenCodes,
      codePrefix,
      personnel,
      compList,
      attrDefs,
      catalogMap,
      renderKeys,
      gridOn,
      fieldOf,
      optionsOf,
      cellEntityType,
      projectId,
      expandEnabled,
      expandShowsChildren,
      stickyCode,
      leftSelect,
      leftCode,
      selectable,
    ],
  )

  // Satir basina turetilmis degerler (yalniz CIZILEN satirlar icin). Duz veri: EntityRow bunlari
  // degere gore karsilastirir, boylece bir satir degismeden yeniden cizilmez.
  const rowDerived = (r) => {
    const linkSummary = linkSummaryFor ? linkSummaryFor(r) : null
    let editableSig = '|'
    let editNote = ''
    if (gridOn)
      for (const k of renderKeys) {
        const f = fieldOf(k)
        if (!f) continue
        const v = editVerdict(r, f)
        if (v.ok) editableSig += `${k}|`
        else if (!editNote && v.reason) editNote = v.reason
      }
    const block = documentBlockFor(r)
    let relatedSig = ''
    if (relatedActions)
      relatedSig = relatedActions(r)
        .map((a) => `${a.key}:${a.label}:${a.disabled ? 1 : 0}`)
        .join('|')
    return {
      suspectCount: suspectCountFor ? suspectCountFor(r) || 0 : 0,
      info: approvalInfoFor
        ? approvalInfoFor(r)
        : { approved: r.approvalStatus === 'Approved', voted: false, rejected: false },
      canApprove: Boolean(canApproveRow(r)),
      linkSummary,
      trace: traceColumns ? traceStateOf(r, linkSummary) : null,
      linkCount: linkCountFor ? linkCountFor(r.id) : 0,
      nThreads: threadCounts?.get?.(r.id) || 0,
      workflow: workflowStateFor ? workflowStateFor(r) || null : null,
      external: externalStatusFor ? externalStatusFor(r) || null : null,
      placement: placementFor ? placementFor(r) || null : null,
      verification: verificationFor ? verificationFor(r) : null,
      verified: verifiedFor ? Boolean(verifiedFor(r)) : true,
      busy: Boolean(approvalBusyIds?.has(r.id)),
      canEdit: Boolean(canEditRow ? canEditRow(r) : true),
      canDelete: Boolean(canDeleteRow ? canDeleteRow(r) : canDelete),
      canLinks: Boolean(canManageLinksRow ? canManageLinksRow(r) : canManageLinks),
      canAddChild: Boolean(canAddChildRow ? canAddChildRow(r) : true),
      canMove: Boolean(canMoveRow ? canMoveRow(r) : true),
      editBlock: block.edit,
      moveBlock: block.move,
      canDuplicate: Boolean(canDuplicateRow ? canDuplicateRow(r) : true),
      draggable: Boolean(treeMode && rowDraggable && rowDraggable(r)),
      lockedSelectable: Boolean(lockedSelectable?.(r)),
      editableSig,
      editNote,
      relatedSig,
    }
  }

  const activeVisible = Boolean(activeCell && visibleRows.some((x) => x.id === activeCell.rowId))
  // Seçili satırlardan etkin satır dışındakilerin sayısı ("Aşağı doldur" yalnız bunlar varken sunulur).
  // Onaylı satırlar seçilebilse de doldurulmaz.
  const fillOthers =
    selectedIds?.size && activeCell
      ? rows.filter((x) => selectedIds.has(x.id) && x.id !== activeCell.rowId && !x.locked).length
      : 0

  // Imperatif API: cizilmemis satira da kaydirir (derin baglanti, panelde acik kayit).
  const scrollToId = (id, align = 'nearest') => {
    const i = rows.findIndex((x) => x.id === id)
    if (i < 0) return false
    if (win2.windowed) win2.revealIndex(i, align)
    else
      tableRef.current
        ?.querySelector(`tr[data-row-id="${CSS.escape(String(id))}"]`)
        ?.scrollIntoView?.({ block: align === 'center' ? 'center' : 'nearest' })
    return true
  }
  // Hücre düzenleyici açıkken hücrenin DIŞINA tıklamak düzenlemeyi kapatır: değer değiştiyse Tab / Enter
  // gibi kaydedilir (yazılan kaybolmaz), değişmediyse yalnız kapanır. Vazgeçmek için Esc.
  const commitRef = useRef(commitEdit)
  commitRef.current = commitEdit
  const editRowsRef = useRef(rows)
  editRowsRef.current = rows
  useEffect(() => {
    if (!editCell) return undefined
    const onDown = (e) => {
      const cell = document.querySelector(
        `tr[data-row-id="${CSS.escape(String(editCell.rowId))}"] [data-cell-key="${CSS.escape(String(editCell.key))}"]`,
      )
      if (cell && cell.contains(e.target)) return
      const row = (editRowsRef.current || []).find((r) => String(r.id) === String(editCell.rowId))
      if (row) commitRef.current(row, editCell.key)
      else setEditCell(null)
    }
    document.addEventListener('mousedown', onDown, true)
    return () => document.removeEventListener('mousedown', onDown, true)
  }, [editCell])
  const scrollRef = useRef(scrollToId)
  scrollRef.current = scrollToId
  useEffect(() => {
    if (apiRef) apiRef.current = { scrollToId: (...a) => scrollRef.current(...a) }
    return () => {
      if (apiRef) apiRef.current = null
    }
  }, [apiRef])
  // Panelde acik kayit pencerenin disindaysa gorunur kilinir (j/k, ?item= derin baglantisi).
  useLayoutEffect(() => {
    if (activeRowId != null && win2.windowed) scrollRef.current(activeRowId, 'nearest')
  }, [activeRowId, win2.windowed])

  if (rows.length === 0) {
    return (
      <div className="card flex flex-col items-center justify-center gap-2 py-16 text-center">
        <p className="text-base font-semibold text-slate-600 dark:text-slate-300">
          {t('tbl.noResult')}
        </p>
        <p className="text-sm text-slate-400">{t('tbl.noResultSub')}</p>
      </div>
    )
  }

  return (
    <div
      className={scrollY ? 'flex h-full min-h-0 flex-col' : 'card overflow-hidden'}
      data-density={density || undefined}
    >
      {gridOn && (
        <>
          <p id="entity-grid-hint" className="sr-only">
            {t('tbl2.cell.hint')}
          </p>
          <div role="status" aria-live="polite" className="sr-only" data-testid="grid-live">
            {liveMsg}
          </div>
        </>
      )}
      <div
        ref={wrapRef}
        className={
          scrollY
            ? 'relative min-h-0 flex-1 overflow-auto bg-ui-surface pb-12'
            : 'relative overflow-x-auto'
        }
        data-entity-scroll=""
      >
        <table
          ref={tableRef}
          {...(win2.windowed ? { 'aria-rowcount': rows.length + 1 } : {})}
          {...(gridOn
            ? {
                role: 'grid',
                'aria-readonly': false,
                'aria-describedby': 'entity-grid-hint',
                'data-testid': 'entity-grid',
              }
            : {})}
          className={`w-full ${dense ? 'text-[13px]' : 'text-sm'}`}
        >
          <thead>
            <tr
              {...(gridOn ? { role: 'row' } : {})}
              {...(win2.windowed ? { 'aria-rowindex': 1 } : {})}
              className={`border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400 ${scrollY ? 'bg-ui-surface-2' : 'bg-slate-50 dark:bg-slate-800/50'}`}
            >
              {expandEnabled && (
                <th
                  scope="col"
                  style={stickyCode ? { left: leftExpand } : undefined}
                  className={`w-8 px-1 ${dense ? 'py-1.5' : 'py-3'} ${stickyCode ? `sticky z-[3] ${scrollY ? 'top-0 bg-ui-surface-2' : 'bg-slate-50 dark:bg-slate-800'}` : scrollY ? 'sticky top-0 z-[2] bg-ui-surface-2' : ''}`}
                >
                  <span className="sr-only">{t('links.expand')}</span>
                </th>
              )}
              {selectable && (
                <th
                  scope="col"
                  style={stickyCode ? { left: leftSelect } : undefined}
                  className={`w-10 px-2 ${dense ? 'py-1.5' : 'py-3'} ${stickyCode ? `sticky z-[3] ${scrollY ? 'top-0 bg-ui-surface-2' : 'bg-slate-50 dark:bg-slate-800'}` : scrollY ? 'sticky top-0 z-[2] bg-ui-surface-2' : ''}`}
                >
                  <label className="ui-check-hit">
                    <input
                      type="checkbox"
                      aria-label={t('bulk.selectAll')}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-brand-600 dark:border-slate-600"
                      checked={allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someSelected && !allSelected
                      }}
                      onChange={onToggleAll}
                      title={t('bulk.selectAll')}
                    />
                  </label>
                </th>
              )}
              {/* Genisletme oku sutunu duzenin DISINDADIR (secim kutusu gibi):
                  gizlenmesi bag okumasini imkansiz kilardi. */}
              {treeMode && (
                <th scope="col" className="px-4 py-3">
                  {t('tbl.th.section')}
                </th>
              )}
              {renderKeys.map((key) => {
                const label = catalogMap.get(key)?.label ?? virtualLabel[key]
                // Durum sutunu dogrulama durumunu gosterir (kaydin ham `status`u
                // degil): ham alana gore siralamak yaniltici olurdu.
                const field =
                  onSort && !(key === 'status' && verificationFor) ? sortFieldOfColumn(key) : null
                const active = Boolean(field) && sortBy === field
                return (
                  <th
                    key={key}
                    scope="col"
                    aria-sort={
                      active
                        ? sortDir === 'desc'
                          ? 'descending'
                          : 'ascending'
                        : field
                          ? 'none'
                          : undefined
                    }
                    lang={labelLang(label, lang)}
                    data-badge-group={BADGE_GROUP_OF_COLUMN[key] || undefined}
                    title={
                      BADGE_GROUP_OF_COLUMN[key]
                        ? t(`badge.group.${BADGE_GROUP_OF_COLUMN[key]}.hint`)
                        : undefined
                    }
                    style={stickyCode && key === 'code' ? { left: leftCode } : undefined}
                    className={`${headPad} ${ALIGN[key] || ''} ${(dense ? MIN_W_DENSE : MIN_W)[key] || ''} ${stickyHead[key] || ''} ${
                      scrollY
                        ? key === 'actions'
                          ? '!top-0 !z-[3] !bg-ui-surface-2'
                          : stickyCode && key === 'code'
                            ? 'sticky top-0 z-[3] bg-ui-surface-2'
                            : 'sticky top-0 z-[2] bg-ui-surface-2'
                        : stickyCode && key === 'code'
                          ? 'sticky z-[2] bg-slate-50 dark:bg-slate-800'
                          : ''
                    }`}
                  >
                    {BADGE_GROUP_OF_COLUMN[key] && (
                      <span
                        aria-hidden="true"
                        data-testid={`group-label-${key}`}
                        className="block whitespace-nowrap text-[9px] font-semibold normal-case leading-none tracking-normal text-ui-text-3"
                      >
                        {t(`badge.group.${BADGE_GROUP_OF_COLUMN[key]}`)}
                      </span>
                    )}
                    {field ? (
                      <button
                        type="button"
                        onClick={() => onSort(field)}
                        data-testid={`sort-${key}`}
                        className="group inline-flex items-center gap-1 rounded uppercase tracking-wide hover:text-slate-800 dark:hover:text-slate-100"
                      >
                        {label}
                        <SortMark active={active} desc={sortDir === 'desc'} />
                      </button>
                    ) : (
                      label
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody ref={bodyRef} className="divide-y divide-slate-100 dark:divide-slate-800">
            {win2.windowed && (
              <tr aria-hidden="true" data-win-spacer="top" style={{ height: win2.topPad }}>
                <td colSpan={renderKeys.length + 3} className="!border-0 !p-0" />
              </tr>
            )}
            {visibleRows.map((r0, vi) => (
              <EntityRow
                key={r0.id}
                r0={r0}
                pend={pending[r0.id] || EMPTY}
                rowIndex={win2.windowed ? win2.start + vi + 2 : 0}
                selected={Boolean(selectedIds && selectedIds.has(r0.id))}
                rowActive={activeRowId === r0.id}
                expanded={expandEnabled && expandedIds.has(r0.id)}
                tabKey={
                  gridOn && !activeVisible && r0.id === visibleRows[0]?.id ? renderKeys[0] : null
                }
                activeKey={activeCell?.rowId === r0.id ? activeCell.key : null}
                editKey={editCell?.rowId === r0.id ? editCell.key : null}
                editSeed={editCell?.rowId === r0.id ? editCell.seed : undefined}
                fillCount={activeCell?.rowId === r0.id && cellEdit?.onFillDown ? fillOthers : 0}
                saved={savedCells[r0.id] || EMPTY}
                cellErr={cellErr?.rowId === r0.id ? cellErr : null}
                fails={fails[r0.id] || EMPTY}
                c={rowDerived(r0)}
                sh={sh}
                fn={fn}
              />
            ))}
            {hiddenCount > 0 && (
              <tr data-testid="rows-more" ref={sentinelRef}>
                <td colSpan={renderKeys.length + 3} className="px-4 py-3 text-center">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    data-testid="rows-more-btn"
                    onClick={() => setLimit((n) => n + rowChunk)}
                  >
                    {t('tbl.showMore', { n: Math.min(hiddenCount, rowChunk), total: rows.length })}
                  </button>
                </td>
              </tr>
            )}
            {win2.windowed && (
              <tr aria-hidden="true" data-win-spacer="bottom" style={{ height: win2.bottomPad }}>
                <td colSpan={renderKeys.length + 3} className="!border-0 !p-0" />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {descEdit &&
        (() => {
          const dr = rows.find((x) => x.id === descEdit.rowId)
          if (!dr) return null
          return (
            <DescriptionCellEditor
              anchorEl={descEdit.el}
              row={dr}
              projectId={projectId}
              entityType={cellEntityType}
              label={`${t('cell.desc.title')}: ${dr.text_id || ''}`}
              onSubmit={async (html, extra) => {
                const f = fieldOf('description')
                const res = await cellEdit.onCommit(dr, f, html, extra, {
                  needsCr: Boolean(editVerdict(dr, fieldOf('title') || f).needsCr),
                })
                ed.keep(dr.id, res?.version)
              }}
              onClose={(saved) => {
                setDescEdit(null)
                if (saved) {
                  setIn(setSavedCells, dr.id, 'title', true)
                  setLiveMsg(t('tbl2.cell.saved'))
                  setTimeout(() => setIn(setSavedCells, dr.id, 'title', undefined), 1600)
                }
                focusCell(dr.id, 'title')
              }}
            />
          )
        })()}
    </div>
  )
}
