// ============================================================================
//  LinkMatrix.jsx — V6 "Bağ matrisi" (plan 3): bağların tablosu. Hazır görünüm seç, sütunları işaretle,
//  gördüğünü dışa aktar. Aynı bileşen belge sayfasının Tablo kipinde (bu belge) ve Çıktılar › Bağ
//  matrisi sayfasında (birden çok belge) kullanılır; burada hiçbir sayfaya bağlanmaz.
//
//  Sadelik kuralı (sahip, 25.11.2026: aynı işi gören iki denetim olmaz):
//    * Sayılar yalnız eksik yongalarındadır ("Yöntemi yok 74"); ayrı özet kutucukları yoktur.
//    * Kapsam tek denetimdir: çağıran `scopeControl` verirse (Bağ matrisi sayfasının belge seçicisi)
//      matrisin kendi kapsam seçicisi çizilmez.
//    * Hiçbir satırda değeri olmayan sütun ekranda gizlenir; tablonun üstündeki tek satır adlarını söyler
//      ve geri açar (kullanıcı başına tercih). Kullanıcının eklediği ve doldurulabilir sütunlar kalır.
//      Sütun seçimi, kayıtlı görünüm ve dışa aktarma etkilenmez.
//    * "Satırlar" yalnız Gereksinim İzlenebilirlik Matrisinde (ya da zincir satırlarında) araç
//      çubuğundadır; aksi halde sütun seçicinin "Daha fazla" bölümündedir.
//    * Görünüm kaydetme, ad değiştirme ve silme yalnız seçim kutusunun yanındaki Görünümler menüsündedir.
//    * Başlıktan sıralama yalnız ekrandadır: adrese, kayıtlı görünüme ve dışa aktarmaya yazılmaz.
//
//  Durum (`state`) utils/matrixUrl.parseMatrixSearch biçimindedir: preset, docs, scope, rows, gap,
//  cols, method, status, warning, responsibleId, q. Denetimli (`state` + `onStateChange`) ya da
//  denetimsiz (`defaultState`) kullanılır; adres eşlemesi çağıran sayfanındır.
//
//  Hücre değerleri sunucudadır (POST …/reports/link-matrix). Yazma YENİ BİR YOL AÇMAZ:
//    * Uyum (durum / gerekçe / açıklama / sorumlu): PUT /compliance/:requirementId { …, expectedVersion },
//      toplu çubuk PATCH /compliance (requirementId'ye göre tekil, en çok 500) — components/matrix/compliance
//    * Planlanan yöntem: MethodCell -> PATCH …/requirements/:id/field (+ görünen sayfa için toplu /editability)
//    * Bağ hücreye yazılmaz: eksik satırında "Türet" / "Bağ kur" bağı kuracak yere götürür.
//  Tablo etkileşimi T3 kuralıdır: satıra tıklamak kaydı açar (`onOpenItem`); çift tıklama / F2 / Enter
//  hücreyi düzenler, dışarı tıklamak değişen değeri kaydeder, Esc vazgeçer; ok tuşları hücreler arasında
//  gezer ve birleştirilmiş ("Her zincir bir satır") hücreleri atlar.
// ============================================================================
import { canExportMatrixScope } from '../../utils/documentExportScope.js'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import RichContent from '../rich/RichContent.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { priorityLabel } from '../../utils/valueLabels.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'
import { Badge, Button, EmptyState, Skeleton } from '../ui/index.js'
import ViewMenu from '../common/ViewMenu.jsx'
import { ErrorBanner, clip } from '../chain/ChainUi.jsx'
import { COMPLIANCE_TONE, chainErrorText } from '../chain/chainUtils.js'
import * as chain from '../../services/chainService.js'
import { matrixErrorText, matrixRequestBody, scopeOf } from '../../services/linkMatrixService.js'
import { emptyMatrixState, matrixSearch } from '../../utils/matrixUrl.js'
import { useProjectAddress } from '../../context/ProjectAddress.jsx'
import { backParamOf } from '../../utils/linkWorkbench.js'
import { readPref, useUiPref, writePref } from '../../utils/uiPrefs.js'
import { registerDirty } from '../../utils/unsavedChanges.js'
import useReloadOnDataChange from '../../hooks/useReloadOnDataChange.js'
import useDataModel from '../../hooks/useDataModel.js'
import useLinkMatrix, {
  useMatrixCatalogue,
  useMatrixRecords,
  useMatrixViews,
} from '../../hooks/useLinkMatrix.js'
import MethodCell, { METHOD_FIELD, MethodText } from './MethodCell.jsx'
import { editabilityVerdict } from '../../utils/cellEdit.js'
import ComplianceStatusCell from './compliance/ComplianceStatusCell.jsx'
import ComplianceRowEditor from './compliance/ComplianceRowEditor.jsx'
import ComplianceBulkBar from './compliance/ComplianceBulkBar.jsx'
import { complianceBody, complianceFailureKind } from './compliance/complianceErrors.js'
import MatrixToolbar from './MatrixToolbar.jsx'
import MatrixColumnPicker from './MatrixColumnPicker.jsx'
import GapFlags from './GapFlags.jsx'
import { useMatrixMotion } from './useMatrixMotion.js'
import MatrixExportDialog from './MatrixExportDialog.jsx'
import ParentItemDialog from './ParentItemDialog.jsx'
import AttributeManager from '../requirements/AttributeManager.jsx'
import GapRowActions from './GapRowActions.jsx'
import { IconFlag } from '../common/Icons.jsx'
import { ITEM_ACTION_ICONS } from '../common/actionIcons.js'
import SortMark from '../common/SortMark.jsx'
import {
  canFixGap,
  cellList,
  cellText,
  chipModel,
  chainSpans,
  columnLabelOf,
  complianceKeyOf,
  complianceRecordOf,
  documentsNeeded,
  effectiveScopeKey,
  emptyColumnKeys,
  isAttributeColumn,
  fitColumns,
  flagText,
  gapActionsOf,
  linkTarget,
  isBuiltinPreset,
  isCodeColumn,
  isTextColumn,
  matrixSpecOfView,
  moveCell,
  linkColumnLabel,
  plannedMethodOfCell,
  plannedMethodOfRow,
  rowSearchText,
  rowsModeOf,
  searchFold,
  sortRows,
  spanAt,
  stateFromView,
  testNotNeeded,
  titleFallback,
  viewPayload,
  viewSignature,
} from './matrixModel.js'

const COMPLIANCE_FIELDS = Object.freeze({
  'compliance.status': 'status',
  'compliance.justification': 'justification',
  'compliance.remark': 'remark',
  'compliance.responsible': 'responsibleId',
})
const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])
const INTERACTIVE = 'button,a,input,select,textarea,label,[role="menu"],[role="menuitem"]'
const prefName = (projectId, preset) => `linkMatrix.cols:${projectId}:${preset}`

/** Sunucunun sütun anahtarından ilgili ham alan (yalnız uyum sütunları). */
const complianceFieldOf = (key) => COMPLIANCE_FIELDS[key] || null

// Only a true flag or a matching server-side AND filter can establish a missing link.
const LINK_COLUMNS = new Map([
  ['method.effective', 'noMethod'],
  ['test.id', 'noTest'],
  ['parent.id', 'noParent'],
  ['child.id', 'noChild'],
  ['child.idText', 'noChild'],
  ['child.ref', 'noChild'],
  ['level:system.id', 'noChild'],
  ['pair.id', 'noPair'],
])
// Birleşik süzgeçlerin kapsadığı eksikler.
const IMPLIED_GAPS = { anyGap: ['noMethod', 'noTest'], noLink: ['noParent', 'noChild', 'noTest'] }
const LINK_FILTERS = new Set([...LINK_COLUMNS.values(), ...Object.keys(IMPLIED_GAPS)])
// Dar sütunda sözcük bölünmez: sütun en uzun sözcüğe kadar açılır.
const PROSE = 'max-w-[44rem] whitespace-pre-line break-words'
const CODE = 'whitespace-nowrap font-mono font-semibold text-ui-accent-soft-fg'
// Tek ve iki satırlı hücreler aynı boydadır (45 px). Düğme ve simge, 18 px'lik yazı satırının ortasında durur.
const CELL = 'h-[45px] border-b border-ui-line text-[12px] leading-[18px] text-ui-text'
const HEAD =
  'h-[45px] border-b border-ui-line py-1 pl-3 pr-1 max-sm:pr-3 text-xs font-semibold leading-4 text-ui-text-2 last:pr-4'
const CONTROL = '-my-[5px] flex h-7 items-center'
const BANNER = '[&>*]:mx-3 [&>*]:mb-3'

function matchesGap(gaps, gap) {
  return gaps.includes(gap) || gaps.some((g) => IMPLIED_GAPS[g]?.includes(gap))
}

function missingLink(row, key, gaps) {
  if (!gaps.length) return false
  if (key.startsWith('gap.')) return matchesGap(gaps, key.slice(4)) && row.cells?.[key] === true
  const gap = LINK_COLUMNS.get(key)
  if (!gap || !matchesGap(gaps, gap) || row.cells?.['gap.' + gap] === false) return false
  return Object.hasOwn(row.cells || {}, key) && !cellList(row.cells[key]).length
}

// matrixColumns.itemText başlığı yalnız açıklamadan farklıysa ekler. Başlık sütunu
// seçilmemişken ilk satırı tahmin etmek yerine gövdenin tamamını sondan eşleştir.
function richCellTitle(cells, html) {
  const text = String(cells?.['item.text'] ?? '')
    .replace(
      /(?:^|\n)\[(?:Tablo|Table|Görsel|Image)(?: x\d+)?\](?: \[(?:Görsel|Image)(?: x\d+)?\])?$/,
      '',
    )
    .trim()
  if (!text) return ''
  // Sunucudaki chainCommon.plainText ile aynı metin ve 8000 karakter sınırı.
  // Bu değer yalnız karşılaştırılır, HTML olarak çizilmez.
  const plain = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
  const body = plain.length > 8000 ? plain.slice(0, 7999) + '…' : plain
  if (!body) return text
  if (!text.endsWith('\n' + body)) return ''
  return text.slice(0, -body.length - 1).trim()
}

/** İz yolu ("A › B › C"): yalnız kodların arasından sarılır, kod bölünmez. */
function TracePath({ path }) {
  return path.split(' › ').map((code, i) => (
    <Fragment key={i}>
      {i > 0 && ' › '}
      <span className="whitespace-nowrap">{code}</span>
    </Fragment>
  ))
}

/** Düzenleme kutusu: dışarı tıklama değişen değeri kaydeder, Esc vazgeçer, Enter kaydeder. */
function CellEditor({ kind, initial, options = [], onCommit, onCancel, label, testId }) {
  const { paused, hostRef } = useDocumentWindow()
  const [value, setValue] = useState(initial ?? '')
  const root = useRef(null)
  const focusedOnce = useRef(false)
  const latest = useRef({ value, initial, onCommit, onCancel })
  latest.current = { value, initial, onCommit, onCancel }
  const finish = useCallback((v) => {
    const cur = latest.current
    if ((v ?? '') === (cur.initial ?? '')) cur.onCancel()
    else cur.onCommit(v)
  }, [])
  useEffect(() => {
    if (paused) return
    if (!focusedOnce.current) {
      root.current?.querySelector('select,textarea')?.focus()
      focusedOnce.current = true
    }
    const onDown = (e) => {
      if (e.target.closest?.('[data-window-action]')) return
      if (root.current && !root.current.contains(e.target)) finish(latest.current.value)
    }
    const host = hostRef?.current || document
    host.addEventListener('mousedown', onDown, true)
    return () => host.removeEventListener('mousedown', onDown, true)
  }, [finish, paused, hostRef])
  const onKeyDown = (e) => {
    if (paused) return
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      latest.current.onCancel()
    } else if (e.key === 'Enter' && !(kind === 'text' && e.shiftKey)) {
      e.preventDefault()
      finish(value)
    }
  }
  return (
    <div
      ref={root}
      onKeyDown={onKeyDown}
      data-testid={testId}
      data-unsaved-draft={(value ?? '') !== (initial ?? '') ? 'true' : undefined}
    >
      {kind === 'text' ? (
        <textarea
          rows={3}
          maxLength={5000}
          value={value}
          aria-label={label}
          onChange={(e) => setValue(e.target.value)}
          className="ui-focus w-full min-w-[180px] rounded border border-ui-accent bg-ui-surface px-1.5 py-1 text-[12px] text-ui-text"
        />
      ) : (
        <select
          value={value}
          aria-label={label}
          onChange={(e) => {
            setValue(e.target.value)
            finish(e.target.value)
          }}
          className="ui-focus h-7 w-full rounded border border-ui-accent bg-ui-surface px-1 text-[12px] text-ui-text"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

export default function LinkMatrix({
  projectId,
  documents = [],
  documentsComplete = true,
  state: controlled,
  defaultState,
  onStateChange,
  defaultPreset = 'dm',
  scopes,
  scopeControl = null,
  toolsTarget = null,
  includeTests = false,
  embedded = false,
  // Doküman kilidi proje izinlerine ek bir kısıttır. Gezinme ve yorumlar açık kalır.
  readOnly = false,
  title,
  members: membersProp,
  onOpenItem,
  panelItemId,
  focusParentItems = false,
  renderReviewAction,
  openOnEditableClick = true,
  onNavigate,
  pageSize,
}) {
  const { t, lang } = useLang()
  const { paused, hostRef: windowHost } = useDocumentWindow()
  const auth = useAuth()
  const { can, currentUser, isProjectLead } = auth
  const app = useAppOptional()
  const { model } = useDataModel()
  const members = useMemo(() => membersProp || app?.assignees || [], [membersProp, app?.assignees])
  const userId = currentUser?.id || null

  // --- Durum ------------------------------------------------------------------
  const [inner, setInner] = useState(() => ({ ...emptyMatrixState(), ...(defaultState || {}) }))
  const st = useMemo(
    () => (controlled ? { ...emptyMatrixState(), ...controlled } : inner),
    [controlled, inner],
  )
  const stRef = useRef(st)
  stRef.current = st
  // Arama kutusu kendi değerini tutar, adres yazma durunca güncellenir. Her tuşta adrese yazmak, geç
  // gelen eski adres değerini kutuya geri koyup hızlı yazımda harf yutuyordu.
  const [query, setQuery] = useState(st.q)
  const typedQuery = useRef(null)
  const queryTimer = useRef(0)
  const setSt = useCallback(
    (patch) => {
      clearTimeout(queryTimer.current)
      const typed = typedQuery.current === null ? {} : { q: typedQuery.current }
      typedQuery.current = null
      if (patch.q !== undefined) setQuery(patch.q)
      const next = { ...stRef.current, ...typed, ...patch }
      stRef.current = next
      if (!controlled) setInner(next)
      onStateChange?.(next)
    },
    [controlled, onStateChange],
  )
  const latestSetSt = useRef(setSt)
  latestSetSt.current = setSt
  const typeQuery = (q) => {
    setQuery(q)
    typedQuery.current = q
    clearTimeout(queryTimer.current)
    queryTimer.current = setTimeout(() => latestSetSt.current({}), 300)
  }
  useEffect(() => () => clearTimeout(queryTimer.current), [])
  // Geri tuşu ya da paylaşılan bağlantı aramayı değiştirirse kutu da değişir.
  useEffect(() => {
    if (typedQuery.current === null) setQuery(st.q)
  }, [st.q])
  const [viewId, setViewId] = useState(null)
  const [sort, setSort] = useState(null) // { key, desc }
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const columnsButton = useRef(null)
  const closePicker = () => {
    setPickerOpen(false)
    if (embedded) columnsButton.current?.focus()
  }
  const [exportOpen, setExportOpen] = useState(false)
  const [attrsOpen, setAttrsOpen] = useState(false)
  const [newAttrKeys, setNewAttrKeys] = useState([]) // eklendi, kataloğa gelmesi bekleniyor

  const {
    catalogue,
    error: catalogueError,
    loading: catalogueLoading,
    reload: reloadCatalogue,
  } = useMatrixCatalogue(projectId)
  const savedViews = useMatrixViews(projectId)
  const { records, verificationUsed } = useMatrixRecords(projectId)
  const catalogueColumns = useMemo(() => catalogue?.columns || [], [catalogue])
  const catalogueSettled = Boolean(catalogue || catalogueError)

  // Adresteki `preset` kayıtlı görünüm kimliği olabilir: görünümler gelince açılır.
  const pendingView = st.preset && !isBuiltinPreset(st.preset) ? st.preset : null
  const presetKey = pendingView ? null : st.preset || defaultPreset
  // Eski görünümde saklı dokümanlar yalnız kapsamı kendi seçicisiyle gösteren sayfada açılır.
  const withDocs = Boolean(scopeControl)
  const openView = useCallback(
    (view) => {
      const base = stRef.current
      const columns = catalogue ? catalogueColumns : null
      const applied = stateFromView(view, columns, base, { withDocs })
      if (!applied) return false
      setViewId(view.id)
      setSort(null)
      setSt({ ...applied.state, q: typedQuery.current ?? base.q })
      setNotice(
        applied.dropped ? t('matrix.columns.unknownDropped', { count: applied.dropped }) : '',
      )
      return true
    },
    [catalogue, catalogueColumns, withDocs, setSt, t],
  )
  useEffect(() => {
    if (paused || !pendingView || !savedViews.loaded || !catalogueSettled) return
    const view = savedViews.views.find((v) => v.id === pendingView)
    if (!view || !openView(view)) {
      setNotice(t('matrix.savedView.notFound'))
      setSt({ preset: defaultPreset })
    }
  }, [
    paused,
    pendingView,
    savedViews.loaded,
    savedViews.views,
    catalogueSettled,
    openView,
    defaultPreset,
    setSt,
    t,
  ])

  const presetDef = useMemo(
    () => catalogue?.presets?.find((p) => p.key === presetKey) || null,
    [catalogue, presetKey],
  )
  const rowsMode = rowsModeOf(st, presetKey, presetDef)

  // Adresten gelen ama artık katalogda olmayan sütunlar istekten önce düşer (bildirimle).
  useEffect(() => {
    if (paused || !catalogue || !st.cols.length) return
    const { keys, dropped } = fitColumns(st.cols, catalogueColumns, rowsMode)
    if (dropped.length) {
      setSt({ cols: keys })
      setNotice(t('matrix.columns.unknownDropped', { count: dropped.length }))
    }
  }, [paused, catalogue, catalogueColumns, st.cols, rowsMode, setSt, t])

  const presetColumns = useMemo(
    () => (presetDef ? fitColumns(presetDef.columns, catalogueColumns, rowsMode).keys : []),
    [presetDef, catalogueColumns, rowsMode],
  )

  // --- İstek ------------------------------------------------------------------
  // "Her zincir bir satır" yalnız müşteri dokümanlarından kurulur. Kapsamı başka olan görünümde (eski
  // kayıtlı görünümler dahil) istek "Kapsam geçersiz" ile dönerdi.
  const scopeKeyFor = (state) =>
    presetDef &&
    rowsModeOf(state, presetKey, presetDef) === 'chain' &&
    !{ ...presetDef.scope, ...scopeOf(state) }.customer
      ? 'customer'
      : state.scope
  const scopeKey = scopeKeyFor(st)
  const request = useMemo(() => {
    if (!presetKey || !catalogueSettled) return null
    return matrixRequestBody(
      { ...st, scope: scopeKey, preset: presetKey },
      { lang: lang === 'en' ? 'en' : 'tr', includeTests },
    )
  }, [st, scopeKey, presetKey, catalogueSettled, lang, includeTests])
  // Görünüm doküman bekliyorsa istek gitmez, ekran ne seçileceğini söyler.
  const docsNeeded = request
    ? documentsNeeded(presetKey, presetDef, { ...presetDef?.scope, ...request.scope })
    : 0
  const body = docsNeeded ? null : request

  const plannedKeys = st.cols.length ? st.cols : presetColumns
  const m = useLinkMatrix({
    projectId,
    body,
    pageSize,
    withEditability: rowsMode === 'item' && plannedKeys.includes('method.planned'),
  })
  // allColumns: seçili sütunların tümü (seçici, kayıtlı görünüm, dışa aktarma); columns: ekrandakiler.
  const canExport = Boolean(
    body &&
    canExportMatrixScope(
      projectId,
      { ...m.scope, ...body.scope },
      documents,
      auth,
      documentsComplete,
    ),
  )
  const allColumns = m.columns
  const allKeys = useMemo(() => allColumns.map((c) => c.key), [allColumns])
  const visibleKeys = st.cols.length ? st.cols : allKeys.length ? allKeys : presetColumns
  const shownRowsMode = m.rows || rowsMode

  // --- Kayıtlı görünüm ------------------------------------------------------------
  // Adres başka bir hazır görünüme geçtiyse seçim biter: eski görünümün üstüne yazılamaz.
  const activeView =
    savedViews.views.find((v) => v.id === viewId && matrixSpecOfView(v)?.preset === presetKey) ||
    null
  const canEditView = Boolean(
    activeView &&
    (savedViews.personalViews.includes(activeView) ||
      (activeView.scope === 'project' && isProjectLead)),
  )
  const savedState =
    activeView && stateFromView(activeView, catalogue ? catalogueColumns : null).state
  const signatureOf = (state, cols) =>
    viewSignature(
      { ...state, scope: scopeKeyFor(state) },
      { basePreset: presetKey, rows: rowsModeOf(null, presetKey, presetDef), columns: cols },
    )
  const viewDirty = Boolean(
    savedState &&
    signatureOf(savedState, savedState.cols) !==
      signatureOf(st, st.cols.length || savedState.cols.length ? visibleKeys : []),
  )

  const canEditCompliance = !readOnly && can('edit_compliance')
  const canManageAttributes = !readOnly && Boolean(app?.addAttribute) && can('manage_fields')
  const recordOf = useCallback((r) => complianceRecordOf(r, members), [members])
  const isMethodCell = (r, col) =>
    col.key === 'method.planned' && r.kind === 'requirement' && shownRowsMode === 'item'
  const editKindOf = (r, col) => {
    if (readOnly || !col) return null
    if (isMethodCell(r, col)) return 'method'
    if (complianceFieldOf(col.key) && canEditCompliance && recordOf(r)) return 'compliance'
    return null
  }

  // --- Boş sütunlar -------------------------------------------------------------
  // Yüklenen satırların tümüne bakılır (arama süzmesine değil: yazarken sütun oynamaz). Kullanıcının
  // hazır görünüme eklediği ve doldurulacak (düzenlenebilir) sütunlar boş olsa da kalır.
  const address = useProjectAddress()
  const [showEmptyDefault, setShowEmpty] = useUiPref('matrixShowEmpty', false)
  const showEmpty = st.matrixExact === 'yes' || showEmptyDefault
  // Yöntem hücresi /editability'ye göre salt okunursa doldurulamaz (yanıt yoksa iyimser).
  const fillable = (r, c) => {
    const kind = editKindOf(r, c)
    if (kind !== 'method') return Boolean(kind)
    return editabilityVerdict(m.editabilityOf(r.itemId), t, METHOD_FIELD)?.ok !== false
  }
  // Başlığı boş maddede metnin ilk sözcükleri yazılır. Metin sütunu seçiliyse aynı yazı iki kez çıkmaz.
  const withTitle = allKeys.includes('item.title') && !allKeys.includes('item.text')
  const titleOf = useCallback(
    (r) => (withTitle ? titleFallback(r, records.get(r.itemId)) : ''),
    [withTitle, records],
  )
  const keep = new Set([
    ...(withTitle && m.data.some(titleOf) ? ['item.title'] : []),
    // Filtering for absent links can make the entire selected column empty.
    ...allKeys.filter((key) => matchesGap(st.gap, LINK_COLUMNS.get(key))),
    ...st.cols.filter((k) => !presetColumns.includes(k)),
    // Sunucu belgenin tamamını taradı. Değer daha yüklenmemiş bir sayfada olabilir.
    ...allKeys.filter(isAttributeColumn),
    ...allColumns.filter((c) => m.data.some((r) => fillable(r, c))).map((c) => c.key),
  ])
  const emptyKeys = emptyColumnKeys(allColumns, m.data, { keep })
  const columns = showEmpty ? allColumns : allColumns.filter((c) => !emptyKeys.includes(c.key))
  const copyView = async () => {
    const fromDocument = Boolean(st.docs.length === 1 && title)
    const base = fromDocument ? { doc: st.docs[0] } : {}
    const selection = {
      ...st,
      q: query,
      preset: presetKey,
      rows: rowsMode,
      cols: columns.map((c) => c.key),
      matrixExact: 'yes',
    }
    if (fromDocument) {
      selection.docs = []
      selection.view = 'table'
    }
    try {
      const url = await address.share('?' + matrixSearch(selection, base))
      await navigator.clipboard.writeText(url)
      setNotice(t('matrix.share.done'))
      return true
    } catch {
      setError(t('matrix.share.error'))
    }
  }
  const colKeys = columns.map((c) => c.key)

  // Yetki kimliği değişince yerel düzenleme / seçim durumu da düşer.
  const [editing, setEditing] = useState(null) // { rowKey, key }
  const [busyCell, setBusyCell] = useState(null)
  const [rowEditor, setRowEditor] = useState(null) // { requirementId, error, draft }
  const [selected, setSelected] = useState(() => new Set())
  const [active, setActive] = useState({ row: 0, col: 0 })
  const [parentTarget, setParentTarget] = useState(null)
  const bodyKey = body ? JSON.stringify(body) : ''
  const editScope = useRef(0)
  useEffect(() => {
    editScope.current += 1
    setEditing(null)
    setRowEditor(null)
    setParentTarget(null)
    setSelected(new Set())
    setActive({ row: 0, col: 0 })
  }, [m.accessKey, bodyKey, canEditCompliance, readOnly])
  useEffect(() => {
    setExportOpen(false)
  }, [m.accessKey, bodyKey, canExport])
  useEffect(() => {
    if (!canManageAttributes) setAttrsOpen(false)
  }, [canManageAttributes])

  // Matris dışındaki yazmalar (kayıt panelinden koşum, onay, bağ) proje koleksiyonlarında görünür:
  // satırlar yeniden okunur. Açık hücre / uyum taslağı varken okuma taslak kapanana dek bekler.
  useReloadOnDataChange(app, m.reload, { blocked: Boolean(paused || editing || rowEditor) })

  // --- Durum değişiklikleri -----------------------------------------------------
  const rememberCols = (preset, cols) => {
    if (!userId || !projectId || !preset) return
    writePref(userId, prefName(projectId, preset), cols && cols.length ? cols : null)
  }
  const choosePreset = (key) => {
    setViewId(null)
    setSort(null)
    setNotice('')
    const def = catalogue?.presets?.find((p) => p.key === key)
    const remembered = userId ? readPref(userId, prefName(projectId, key), null) : null
    const cols =
      Array.isArray(remembered) && remembered.length && catalogue
        ? fitColumns(remembered, catalogueColumns, def?.rows || 'item').keys
        : []
    // Kapsamı çağıran yönetiyorsa (sayfanın belge seçicisi) "Alt belgeleri de kat" seçimi kalır.
    const keepScope = scopeControl && stRef.current.scope === 'descendants'
    setSt({ preset: key, rows: null, scope: keepScope ? 'descendants' : null, cols })
  }
  const chooseRows = (rows) => {
    const base = st.cols.length ? st.cols : visibleKeys
    const cols = catalogue ? fitColumns(base, catalogueColumns, rows).keys : st.cols
    setSt({ rows, cols })
  }
  const changeCols = (cols) => {
    const max = catalogue?.limits?.maxColumns ?? 120
    if (cols.length > max) {
      setNotice(t('matrix.columns.limit', { max }))
      return
    }
    setNotice('')
    setSt({ cols })
    // Kayıtlı görünüm açıkken değişiklik o görünümündür, hazır görünümün hatırlanan sütunlarına yazılmaz.
    if (!activeView) rememberCols(presetKey, cols)
  }
  // Yeni öznitelik, katalog onu tanıyınca tabloya sütun olarak eklenir (önce eklenirse "bulunmayan
  // sütun" sayılıp düşerdi).
  useEffect(() => {
    if (paused) return
    const ready = newAttrKeys.filter((k) => catalogueColumns.some((c) => c.key === k))
    if (!ready.length) return
    setNewAttrKeys((cur) => cur.filter((k) => !ready.includes(k)))
    changeCols([...new Set([...visibleKeys, ...ready])])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, newAttrKeys, catalogueColumns])
  const onAttributeAdded = (a) => {
    if (a?.key) setNewAttrKeys((cur) => [...cur, `attr:${a.key}`])
    reloadCatalogue()
  }
  const closeAttributes = () => {
    setAttrsOpen(false)
    // Ad değişikliği / silme de kataloğa ve sütun başlıklarına yansır.
    reloadCatalogue()
    m.reload()
  }
  const resetCols = () => {
    setNotice('')
    if (!activeView) rememberCols(presetKey, null)
    setSt({ cols: [], rows: null })
  }
  const toggleGap = (gap) =>
    setSt({ gap: st.gap.includes(gap) ? st.gap.filter((g) => g !== gap) : [...st.gap, gap] })
  const toggleStatus = (k) =>
    setSt({ status: st.status.includes(k) ? st.status.filter((x) => x !== k) : [...st.status, k] })
  const resetFilters = () => setSt({ gap: [], status: [] })

  // --- Kayıtlı görünüm menüsü -----------------------------------------------------
  const viewBody = (extra) =>
    viewPayload(
      { ...st, scope: scopeKey },
      { ...extra, basePreset: presetKey, columns: visibleKeys },
    )
  // Menü hatanın iletisini yazar: bilinen kodlar kullanıcı metnine çevrilir.
  const viewAction = async (action) => {
    try {
      return await action()
    } catch (e) {
      const text =
        e?.code === 'VIEW_NAME_EXISTS'
          ? t('err.VIEW_NAME_EXISTS')
          : chainErrorText(e, t, t('form.saveError'))
      throw Object.assign(new Error(text), { code: e?.code })
    }
  }
  const canShareView = Boolean(address && controlled && presetKey && columns.length)
  const viewMenu = presetKey && (
    <ViewMenu
      selected={activeView}
      dirty={viewDirty}
      canEdit={canEditView}
      canShare={Boolean(isProjectLead)}
      names={savedViews.views.map((v) => v.name)}
      note={t('matrix.view.note')}
      className="rounded-md px-3 text-[13px]"
      extraItems={
        canShareView && !toolsTarget
          ? [
              {
                key: 'copyLink',
                label: t('matrix.share'),
                icon: <ITEM_ACTION_ICONS.copy size={14} />,
                disabled: !allColumns.length,
                onSelect: copyView,
                testId: 'matrix-share',
              },
            ]
          : []
      }
      onSaveAs={(name, { scope }) =>
        viewAction(async () => {
          const created = await savedViews.create(viewBody({ name, shared: scope === 'project' }))
          if (created?.id) setViewId(created.id)
        })
      }
      onSave={() =>
        viewAction(() => {
          const { filters, columns } = viewBody()
          return savedViews.update(activeView.id, { filters, columns })
        })
      }
      onRename={(name) => viewAction(() => savedViews.update(activeView.id, { name }))}
      onDelete={() =>
        viewAction(async () => {
          await savedViews.remove(activeView.id)
          choosePreset(presetKey)
        })
      }
    />
  )

  const scopeOptions = useMemo(() => {
    if (Array.isArray(scopes)) return scopes
    return st.docs.length
      ? ['document', 'descendants', 'customer', 'requirements']
      : ['customer', 'requirements', 'project']
  }, [scopes, st.docs.length])
  const scopeValue = effectiveScopeKey({ ...st, scope: scopeKey }, presetDef)

  // --- Satırlar ---------------------------------------------------------------
  // Test beklenmeyen maddede boş test hücresi eksik değildir.
  const testless = useCallback(
    (r) => shownRowsMode === 'item' && testNotNeeded(r, records.get(r.itemId), verificationUsed),
    [shownRowsMode, records, verificationUsed],
  )
  // Aranan metin satır başına bir kez hazırlanır, her tuşta yalnız karşılaştırma yapılır.
  const searching = Boolean(query.trim())
  const searchTexts = useMemo(
    () => (searching ? m.data.map((r) => rowSearchText(r, t, titleOf(r))) : null),
    [searching, m.data, t, titleOf],
  )
  const found = useMemo(() => {
    if (!searchTexts) return m.data
    const needle = searchFold(query.trim())
    return m.data.filter((_, i) => searchTexts[i].includes(needle))
  }, [m.data, searchTexts, query])
  // Zincirde hücreler birleştiği için sıralama yalnız madde satırlarındadır.
  const sortable = shownRowsMode === 'item'
  const sorted = sortable && sort && columns.some((c) => c.key === sort.key) ? sort : null
  const rows = useMemo(() => {
    if (!sorted) return found
    const { key, desc } = sorted
    const textOf = (r) =>
      cellText(r.cells?.[key], key, t) ||
      (key === 'item.title' && titleOf(r)) ||
      (key === 'test.id' && testless(r) && t('matrix.cell.notNeeded')) ||
      ''
    return sortRows(found, textOf, desc)
  }, [found, sorted, t, titleOf, testless])
  const toggleSort = (key) =>
    setSort(sorted?.key !== key ? { key, desc: false } : sorted.desc ? null : { key, desc: true })
  const emptyComplianceScope =
    presetKey === 'tidm' &&
    shownRowsMode === 'item' &&
    body?.scope?.documentIds?.length > 0 &&
    m.summary?.requirements === 0 &&
    !st.method
  const panelOutsideResults =
    panelItemId &&
    m.ready &&
    !m.loading &&
    !m.error &&
    Boolean(searching || st.status.length || st.gap.length) &&
    !rows.some((r) => r.itemId === panelItemId)
  // Yalnız güncel, okunabilir satırdaki bağ geçerli. Ayrıntı, satır seçimini ve adresi değiştirmez.
  const focusedParent =
    focusParentItems && parentTarget && m.accessReady && parentTarget.accessKey === m.accessKey
      ? rows
          .find((r) => r.rowKey === parentTarget.rowKey)
          ?.refs?.[parentTarget.column]?.find((ref) => ref.id === parentTarget.id)
      : null
  const spans = useMemo(
    () => (shownRowsMode === 'chain' ? chainSpans(rows) : null),
    [rows, shownRowsMode],
  )
  const complianceShown = allKeys.some((k) => complianceFieldOf(k))
  const selectable = canEditCompliance && complianceShown && rows.some((r) => r.edit?.compliance)
  // Eksik satırı "Bağ kur": belge çifti, bağ tipi / yönü ve dönüş yeri (bu sayfa) tezgâha taşınır.
  const back = typeof window !== 'undefined' ? backParamOf(window.location) : ''
  const gapContext = useMemo(
    () => ({
      docs: st.docs,
      preset: st.preset,
      back,
      may: (row, key, gap) =>
        canFixGap({ model, can, isProjectLead, row, item: records.get(row.itemId), key, gap }),
    }),
    [st.docs, st.preset, back, model, can, isProjectLead, records],
  )
  const gapsOf = useCallback(
    (r) =>
      testless(r)
        ? {
            row: { ...r, cells: { ...r.cells, 'gap.noTest': false } },
            activeGaps: st.gap.filter((gap) => gap !== 'noTest'),
          }
        : { row: r, activeGaps: st.gap },
    [testless, st.gap],
  )
  const hasActions = (r) => {
    const { row, activeGaps } = gapsOf(r)
    return shownRowsMode === 'item' && gapActionsOf(row, activeGaps, gapContext).length > 0
  }
  const withActions = Boolean(renderReviewAction) || rows.some(hasActions)

  const labelOfStatus = useCallback((k) => t(`chain.cstatus.${k}`), [t])
  const memberName = (id) => {
    const x = members.find((mm) => mm.id === id)
    return x ? x.name || x.username || '' : ''
  }

  // --- Uyum kaydı ---------------------------------------------------------------
  const saveCompliance = async (row, patch, { fromEditor = false } = {}) => {
    if (!canEditCompliance || paused) return
    const scope = editScope.current
    const rec = recordOf(row)
    if (!rec) return
    const reqBody = complianceBody(rec, patch)
    const reqId = rec.requirementId
    const same = (r) => (r.edit?.compliance?.requirementId || r.itemId) === reqId
    const apply = (r, c) => ({
      ...r,
      cells: {
        ...r.cells,
        ...('compliance.status' in r.cells ? { 'compliance.status': labelOfStatus(c.status) } : {}),
        ...('compliance.justification' in r.cells
          ? { 'compliance.justification': c.justification || '' }
          : {}),
        ...('compliance.remark' in r.cells ? { 'compliance.remark': c.remark || '' } : {}),
        ...('compliance.responsible' in r.cells
          ? { 'compliance.responsible': c.responsibleId ? memberName(c.responsibleId) : '' }
          : {}),
      },
      edit: { ...r.edit, compliance: { ...r.edit?.compliance, ...c } },
    })
    const before = m.data.filter(same)
    setBusyCell(reqId)
    setError('')
    m.updateRows(same, (r) => apply(r, { ...reqBody, version: rec.version }))
    try {
      const res = await chain.putCompliance(projectId, reqId, reqBody)
      const saved = {
        status: res?.status ?? reqBody.status,
        justification: res?.justification ?? reqBody.justification,
        remark: res?.remark ?? reqBody.remark,
        responsibleId: res?.responsibleId !== undefined ? res.responsibleId : reqBody.responsibleId,
        version: Number.isInteger(res?.version) ? res.version : rec.version + 1,
      }
      m.updateRows(same, (r) => apply(r, saved))
      if (scope === editScope.current) {
        setEditing(null)
        setRowEditor(null)
      }
      m.reload()
    } catch (e) {
      const byKey = new Map(before.map((r) => [r.rowKey, r]))
      m.updateRows(same, (r) => byKey.get(r.rowKey) || r)
      const kind = complianceFailureKind(e, { fromEditor })
      if (kind === 'conflict') await m.reload()
      // Kilit veya erişim değişiminden önceki yanıt, yazma formunu yeniden açmasın.
      if (scope !== editScope.current) return
      setEditing(null)
      if (kind === 'conflict' || kind === 'editor')
        setRowEditor({ requirementId: reqId, error: e, draft: reqBody })
      else setError(chainErrorText(e, t))
    } finally {
      setBusyCell(null)
    }
  }
  const editorRow =
    canEditCompliance && rowEditor
      ? m.data.find(
          (r) => (r.edit?.compliance?.requirementId || r.itemId) === rowEditor.requirementId,
        )
      : null
  const editorRec = editorRow ? recordOf(editorRow) : null

  // --- Klavye ve odak -----------------------------------------------------------
  const grid = useRef(null)
  const linkGaps = st.gap.filter((gap) => LINK_FILTERS.has(gap))
  useMatrixMotion(
    grid,
    rows,
    linkGaps.length ? JSON.stringify([linkGaps, showEmpty]) : '',
    m.active && m.ready && !m.loading && !m.error && !paused,
    m.data,
    bodyKey,
  )
  const contextCell = useRef(null)
  const frame = useRef(null)
  // Kaydedilmemiş hücre / uyum taslağı varken sekme kapatma, yenileme ve uygulama içi gezinme sorulur
  // (useUnsavedGuard ile aynı kayıt: beforeunload + registerDirty -> confirmLeave).
  useEffect(() => {
    const el = frame.current
    if (!el) return undefined
    let release = null
    let onBefore = null
    const sync = () => {
      const dirty = Boolean(el.querySelector('[data-unsaved-draft="true"]'))
      if (dirty && !release) {
        release = registerDirty(windowHost)
        onBefore = (e) => {
          e.preventDefault()
          e.returnValue = ''
          return ''
        }
        window.addEventListener('beforeunload', onBefore)
      } else if (!dirty && release) {
        window.removeEventListener('beforeunload', onBefore)
        release()
        release = null
      }
    }
    const mo = new MutationObserver(sync)
    mo.observe(el, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-unsaved-draft'],
    })
    sync()
    return () => {
      mo.disconnect()
      if (release) {
        window.removeEventListener('beforeunload', onBefore)
        release()
      }
    }
  }, [windowHost])
  const focusWanted = useRef(false)
  const pos = {
    row: Math.min(active.row, Math.max(0, rows.length - 1)),
    col: Math.min(active.col, Math.max(0, colKeys.length - 1)),
  }
  useEffect(() => {
    if (paused || !focusWanted.current) return
    focusWanted.current = false
    grid.current?.querySelector(`[data-cell="${pos.row}:${pos.col}"]`)?.focus()
  })
  const focusCell = (next) => {
    // Klavye hedefi zaten görünür. Araya giren bir güncellemenin önceki
    // konuma odaklanmaması için odağı tuş olayında doğrudan aktar.
    const cell = grid.current?.querySelector(`[data-cell="${next.row}:${next.col}"]`)
    focusWanted.current = !cell
    setActive(next)
    cell?.focus()
  }
  const startEdit = (rowIndex, colIndex) => {
    if (readOnly || paused) return
    const r = rows[rowIndex]
    const col = columns[colIndex]
    const kind = r && editKindOf(r, col)
    if (!kind) return
    if (kind === 'method') {
      grid.current
        ?.querySelector(`[data-cell="${rowIndex}:${colIndex}"] [data-testid$="-edit"]`)
        ?.click()
      return
    }
    setEditing({ rowKey: r.rowKey, key: col.key })
  }
  const endEdit = () => {
    setEditing(null)
    focusWanted.current = true
    setActive((a) => ({ ...a }))
  }
  const onGridKeyDown = (e) => {
    if (e.defaultPrevented || paused || editing || !rows.length || !colKeys.length) return
    if (e.target.closest?.(INTERACTIVE)) return
    // Konum odaktaki hücreden okunur (odak olayı ile tuş arasında durum henüz yenilenmemiş olabilir).
    const target = e.target.closest?.('td[data-cell]')
    if (!target || target.closest('[role="grid"]') !== e.currentTarget) return
    const [row, col] = target.dataset.cell.split(':').map(Number)
    const here = { row, col }
    const parents =
      focusParentItems && e.key === 'Enter' ? target.querySelectorAll('[data-parent-item]') : null
    if (NAV_KEYS.has(e.key)) {
      e.preventDefault()
      focusCell(moveCell(here, e.key, { rowCount: rows.length, colKeys, spans }))
    } else if (parents?.length) {
      e.preventDefault()
      if (parents.length === 1) parents[0].click()
      else parents[0].focus()
    } else if (!readOnly && (e.key === 'F2' || e.key === 'Enter')) {
      e.preventDefault()
      setActive(here)
      startEdit(here.row, here.col)
    }
  }

  const toggleEmptyColumns = () => {
    if (st.matrixExact) setSt({ matrixExact: null })
    setShowEmpty(!showEmpty)
  }
  // Tek satır menüsü, sağ tıklanan veya klavyeyle odaklanan hücreyi kullanır.
  const openRowMenu = (e) => {
    if (e.defaultPrevented || !e.currentTarget.contains(e.target)) return
    // Ortak açıcı menü düğmesine ikinci bir olay gönderir. İlk hedefi sonrasında sakla.
    if (e.type === 'keydown') actionTarget.onKeyDown(e)
    else actionTarget.onContextMenu(e)
    if (e.defaultPrevented) contextCell.current = e.target.closest('td[data-cell]')
  }
  const resetCell = (e) => {
    if (e.target.closest('[data-context-button]')) contextCell.current = null
  }
  const en = lang === 'en'
  const menuScope = JSON.stringify([
    m.accessKey,
    bodyKey,
    query,
    colKeys,
    readOnly,
    canEditCompliance,
  ])
  const rowMenu = (row, index, rec) => {
    if (paused || editing || rowEditor || m.loading) return null
    const visible = (col) => spanAt(spans, index, col.key) !== 0
    const method = columns.findIndex(
      (col) => visible(col) && isMethodCell(row, col) && fillable(row, col),
    )
    const compliance = columns.findIndex(
      (col) => visible(col) && editKindOf(row, col) === 'compliance',
    )
    const links = onNavigate && row.itemId && linkTarget(row, gapContext)
    const edit = (col) => {
      setActive({ row: index, col })
      startEdit(index, col)
    }
    const copy = async () => {
      const tr = grid.current?.tBodies[0]?.rows[index]
      if (tr?.dataset.rowKey !== String(row.rowKey)) return
      const target = contextCell.current
      const cell =
        target && tr.contains(target)
          ? target
          : (pos.row === index && tr.querySelector(`[data-cell="${index}:${pos.col}"]`)) ||
            tr.querySelector('td[data-cell]')
      if (!cell || !colKeys.includes(cell.dataset.col)) return
      try {
        await navigator.clipboard.writeText((cell.innerText ?? cell.textContent).trim())
        setNotice(en ? 'Cell value copied.' : 'Hücre değeri kopyalandı.')
      } catch {
        setError(en ? 'Could not copy the cell value.' : 'Hücre değeri kopyalanamadı.')
      }
    }
    return (
      <ContextActions
        key={menuScope}
        align={withActions ? 'end' : 'start'}
        label={String(
          row.cells?.['item.id'] ||
            row.cells?.['item.clauseNo'] ||
            `${en ? 'Row' : 'Satır'} ${index + 1}`,
        )}
        items={[
          onOpenItem &&
            row.itemId && {
              key: 'open',
              label:
                !embedded && row.documentId
                  ? en
                    ? 'Go to document'
                    : 'Dokümandaki yerine git'
                  : en
                    ? 'Open item'
                    : 'Maddeyi aç',
              onSelect: () => onOpenItem(row),
            },
          links && {
            key: 'links',
            label: en ? 'Inspect links' : 'Bağları incele',
            onSelect: () => onNavigate(links.page, links.search),
          },
          { key: 'copy', label: en ? 'Copy cell value' : 'Hücre değerini kopyala', onSelect: copy },
          row.itemId &&
            method >= 0 && {
              key: 'method',
              label: en ? 'Edit planned methods' : 'Planlanan yöntemleri düzenle',
              onSelect: () => edit(method),
            },
          compliance >= 0 &&
            !busyCell && {
              key: 'compliance',
              label: en ? 'Edit compliance' : 'Uygunluğu düzenle',
              onSelect: () => edit(compliance),
            },
          rec && {
            key: 'select',
            label: selected.has(rec.requirementId)
              ? en
                ? 'Deselect row'
                : 'Satır seçimini kaldır'
              : en
                ? 'Select for bulk compliance'
                : 'Toplu uygunluk için seç',
            onSelect: () => toggleSelected(rec.requirementId),
          },
          emptyKeys.length > 0 && {
            key: 'empty',
            label: t(showEmpty ? 'matrix.emptyCols.hide' : 'matrix.emptyCols.show'),
            onSelect: toggleEmptyColumns,
          },
          canExport && {
            key: 'export',
            label: t(embedded ? 'matrix.exportTable' : 'matrix.export.title'),
            onSelect: () => setExportOpen(true),
          },
        ]}
      />
    )
  }

  // --- Hücre çizimi -------------------------------------------------------------
  const renderValue = (col, v, row) => {
    const key = col.key
    if (typeof v === 'boolean') {
      if (!v) return null
      if (!key.startsWith('gap.')) return <Badge tone="info">{t('matrix.cell.yes')}</Badge>
      const flag = flagText(key, t)
      return (
        <span className={`${CONTROL} justify-center text-ui-warn`} title={flag}>
          <IconFlag size={16} />
          <span className="sr-only">{flag}</span>
        </span>
      )
    }
    if (typeof v === 'number')
      return key === 'openDefects' && v > 0 ? (
        <Badge tone="err">{v}</Badge>
      ) : (
        <span className="tabular-nums text-ui-text-2">{v}</span>
      )
    if (key === 'compliance.status' && v) {
      const k = complianceKeyOf(v)
      return (
        <Badge tone={COMPLIANCE_TONE[k] || 'neutral'} data-compliance-status={k || undefined}>
          {v}
        </Badge>
      )
    }
    // "Değerlendirilmedi" yandaki uyum durumu sütununda zaten yazar.
    const list = cellList(v).filter(
      (w) =>
        key !== 'compliance.warnings' ||
        !colKeys.includes('compliance.status') ||
        complianceKeyOf(w) !== 'not_assessed',
    )
    if (!list.length) return <span className="text-ui-text-3">—</span>
    if (key === 'method.effective' && plannedMethodOfCell(v))
      return <MethodText value={plannedMethodOfCell(v)} />
    if (key === 'compliance.warnings')
      return (
        <div className="flex flex-wrap gap-1">
          {list.map((w) => (
            <Badge key={w} tone="warn">
              {w}
            </Badge>
          ))}
        </div>
      )
    const parentText = focusParentItems && key === 'parent.text'
    const parentCode = focusParentItems && (key === 'parent.id' || key === 'parent.all.id')
    const refs = row.refs?.[key] || []
    // Üst metinler ve referanslar aynı sırada gelir. Boş metinler indisleri kaydırmamalı.
    const values = parentText && Array.isArray(v) ? v : list
    const asText = (x, i) => {
      if (x == null || x === '') return null
      const s = key === 'attr:priority' ? priorityLabel(String(x), t) : String(x)
      const ref = parentText
        ? refs.length === values.length && refs[i]
        : key !== 'item.id' && key.endsWith('.id') && refs.find((rf) => rf.text_id === s)
      if ((parentCode || parentText) && ref?.id)
        return (
          <button
            key={i}
            type="button"
            data-parent-item=""
            data-preserve-case=""
            aria-haspopup="dialog"
            title={t('docPage.parent.open', { code: ref.text_id || '' })}
            className={`ui-focus block rounded text-left hover:underline ${
              parentText ? `${PROSE} underline decoration-dotted` : CODE
            }`}
            onClick={(e) => {
              e.stopPropagation()
              e.currentTarget.focus({ preventScroll: true })
              setParentTarget({
                accessKey: m.accessKey,
                rowKey: row.rowKey,
                column: key,
                id: ref.id,
              })
            }}
          >
            {parentText ? clip(s, 280) : s}
          </button>
        )
      if (ref && onOpenItem)
        return (
          <button
            key={i}
            type="button"
            className={`ui-focus block rounded hover:underline ${CODE}`}
            onClick={(e) => {
              e.stopPropagation()
              onOpenItem({
                itemId: ref.id,
                documentId: ref.documentId,
                nodeId: ref.nodeId,
                text_id: ref.text_id,
              })
            }}
          >
            {s}
          </button>
        )
      return (
        <div
          key={i}
          title={s.length > 280 ? s : undefined}
          className={
            /\.id$/.test(key) ? CODE : isCodeColumn(key) ? 'whitespace-nowrap font-mono' : PROSE
          }
        >
          {key === 'chain.path' ? <TracePath path={clip(s, 280)} /> : clip(s, 280)}
        </div>
      )
    }
    // Kod düğmesi 24 px'tir; ilki yazı satırlarıyla aynı ortada durur.
    return <div className="[&:has(>button)]:-my-[3px]">{values.map(asText)}</div>
  }

  const renderEditor = (row, col) => {
    const rec = recordOf(row)
    const field = complianceFieldOf(col.key)
    const label = `${col.label} — ${row.cells?.['item.clauseNo'] || row.cells?.['item.id'] || ''}`
    const common = {
      label,
      testId: 'cell-editor',
      onCancel: endEdit,
      onCommit: (v) => {
        endEdit()
        saveCompliance(row, { [field]: field === 'responsibleId' ? v || null : v })
      },
    }
    if (field === 'status')
      return (
        <CellEditor
          {...common}
          kind="select"
          initial={rec.status}
          options={['compliant', 'partial', 'non_compliant', 'not_applicable', 'not_assessed'].map(
            (k) => ({ value: k, label: labelOfStatus(k) }),
          )}
        />
      )
    if (field === 'responsibleId')
      return (
        <CellEditor
          {...common}
          kind="select"
          initial={rec.responsibleId || ''}
          options={[
            { value: '', label: '—' },
            ...members.map((mm) => ({ value: mm.id, label: mm.name || mm.username })),
          ]}
        />
      )
    return <CellEditor {...common} kind="text" initial={rec[field] || ''} />
  }

  const renderCell = (row, rowIndex, col, colIndex, menu) => {
    const span = spanAt(spans, rowIndex, col.key)
    if (span === 0) return null
    const top = tall || span > 1
    const kind = editKindOf(row, col)
    const isActive = pos.row === rowIndex && pos.col === colIndex
    const isEditing =
      kind === 'compliance' && editing && editing.rowKey === row.rowKey && editing.key === col.key
    const value = row.cells?.[col.key]
    const blank = !cellList(value).length
    const notNeeded =
      ((col.key === 'test.id' && blank) || (col.key === 'gap.noTest' && value === true)) &&
      testless(row)
    let content
    if (notNeeded)
      content =
        col.key === 'gap.noTest' && colKeys.includes('test.id') ? null : (
          <span className="text-ui-text-3">{t('matrix.cell.notNeeded')}</span>
        )
    else if (col.key === 'item.title' && blank && titleOf(row))
      content = <div className={PROSE}>{titleOf(row)}</div>
    else if (isMethodCell(row, col))
      content = (
        <MethodCell
          canWrite={!readOnly}
          projectId={projectId}
          requirementId={row.itemId}
          code={row.cells?.['item.id']}
          value={plannedMethodOfRow(row)}
          version={row.edit?.requirementVersion}
          editability={m.editabilityOf(row.itemId)}
          onSaved={(res) => {
            // Belge blokları ve diğer görünümler de yeni yöntemi ve satır sürümünü alsın.
            if (res?.row) app?.applyRow?.('requirement', res.row)
            m.reload()
          }}
          onConflict={() => m.reload()}
          testId={`method-${row.rowKey}`}
        />
      )
    else if (isEditing) content = renderEditor(row, col)
    else if (kind === 'compliance' && col.key === 'compliance.status')
      content = (
        <ComplianceStatusCell
          status={recordOf(row).status}
          labelOf={labelOfStatus}
          canEdit={false}
        />
      )
    else if (row.rich?.[col.key]) {
      const rich = row.rich[col.key]
      const title =
        col.key === 'item.text' && ['document', 'pair'].includes(m.preset ?? presetKey)
          ? richCellTitle(row.cells, rich.html)
          : ''
      content = (
        <>
          {title && <div className={PROSE}>{title}</div>}
          <RichContent
            compact
            html={rich.html}
            entity={{ type: rich.entityType, id: rich.id }}
            glossary={false}
            className="max-w-[44rem] overflow-x-auto"
            testId={`matrix-rich-${row.rowKey}`}
          />
        </>
      )
    } else content = renderValue(col, value, row)
    return (
      <td
        key={col.key}
        rowSpan={span > 1 ? span : undefined}
        data-cell={`${rowIndex}:${colIndex}`}
        data-col={col.key}
        data-mx-missing={!notNeeded && missingLink(row, col.key, linkGaps) ? '' : undefined}
        data-editable={kind || undefined}
        tabIndex={isActive ? 0 : -1}
        title={kind === 'compliance' && !isEditing ? t('matrix.cell.editHint') : undefined}
        aria-busy={kind === 'compliance' && busyCell === recordOf(row)?.requirementId}
        onFocus={(e) => {
          if (!isActive && e.target === e.currentTarget) setActive({ row: rowIndex, col: colIndex })
        }}
        onDoubleClick={(e) => {
          if (!kind || e.target.closest?.(INTERACTIVE)) return
          setActive({ row: rowIndex, col: colIndex })
          startEdit(rowIndex, colIndex)
        }}
        className={`${CELL} ${top ? 'py-[13px] align-top [&_.gx-badge]:-mt-px' : 'py-1 align-middle'} ${
          colIndex === 0 && !selectable ? 'pl-4' : 'pl-3'
        } ${colIndex === columns.length - 1 && !withActions ? 'pr-4' : 'pr-1'} focus:bg-ui-surface-2 focus-visible:![outline-offset:-2px] ${
          isCodeColumn(col.key) ? 'whitespace-nowrap' : ''
        }`}
      >
        {menu ? (
          <div className={`flex gap-1 ${top ? 'items-start' : 'items-center'}`}>
            <div className="min-w-0 flex-1">{content}</div>
            <span className={`${CONTROL} shrink-0`}>{menu}</span>
          </div>
        ) : (
          content
        )}
      </td>
    )
  }

  const toggleSelected = (id) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const versionOf = (id) =>
    recordOf(m.data.find((r) => (r.edit?.compliance?.requirementId || r.itemId) === id) || {})
      ?.version ?? 0
  const labelOfId = (id) => {
    const r = m.data.find((x) => (x.edit?.compliance?.requirementId || x.itemId) === id)
    return r ? r.cells?.['item.clauseNo'] || r.cells?.['item.id'] || '' : ''
  }

  const linkTypes = catalogue?.linkTypes || null
  const columnName = (key) => {
    const col = catalogueColumns.find((c) => c.key === key)
    return col ? columnLabelOf(col, lang, linkTypes) : ''
  }
  const errText = m.error ? matrixErrorText(m.error, t, t('matrix.loadFailed'), columnName) : ''
  // Kapsamdaki doküman silinmiş ya da görünmez olmuş. Adı ve sayısı söylenmez, yalnız çaresi sunulur.
  const docLost = Boolean(scopeControl && m.error?.code === 'DOCUMENT_NOT_FOUND')
  const dropLostDocs = () => {
    const known = st.docs.filter((id) => documents.some((d) => d.id === id))
    const docs = documentsComplete && known.length < st.docs.length ? known : []
    const ofDocs = st.scope === 'document' || st.scope === 'descendants'
    setSt({ docs, scope: docs.length || !ofDocs ? st.scope : null })
  }
  const presetLabel = presetKey ? t(`matrix.preset.${presetKey}`) : ''
  const chips = chipModel({
    preset: presetKey,
    summary: m.summary,
    rows: shownRowsMode,
    gap: st.gap,
    status: st.status,
    complianceColumns: complianceShown,
    verificationUsed,
  })
  // "Satırlar" yalnız zincir görünümünde araç çubuğunda; diğerlerinde "Daha fazla" bölümünde.
  const rowsInToolbar = presetKey === 'gim' || rowsMode === 'chain'
  const headerOf = (c) => linkColumnLabel(c.key, { lang, linkTypes, fallback: c.label }) || c.label
  // Uzun metinli tabloda hücreler ilk satırdan, öbürlerinde ortadan hizalanır.
  const tall = columns.some((c) => isTextColumn(c.key))
  const totalColumns = columns.length + (selectable ? 1 : 0) + (withActions ? 1 : 0)
  const waiting = !m.data.length && (m.loading || catalogueLoading || Boolean(pendingView))

  return (
    <div
      ref={frame}
      className="flex min-h-0 min-w-0 max-w-full flex-1 flex-col"
      data-testid="link-matrix"
      data-preset={presetKey || ''}
      data-rows={shownRowsMode}
    >
      {!embedded && (
        <div className="px-3 pb-2 pt-3">
          <h1 className="text-lg font-bold leading-tight text-ui-text">
            {title || t('matrix.title')}
          </h1>
          {presetLabel && <p className="mt-0.5 text-[13px] text-ui-text-3">{presetLabel}</p>}
        </div>
      )}
      <MatrixToolbar
        flags={
          <GapFlags
            total={chips.total}
            unit={chips.unit}
            gaps={chips.gaps}
            statuses={chips.statuses}
            value={st.gap}
            statusValue={st.status}
            onToggleGap={toggleGap}
            onToggleStatus={toggleStatus}
            onReset={resetFilters}
          />
        }
        documentTable={embedded}
        toolsTarget={toolsTarget}
        presets={catalogue?.presets || []}
        views={savedViews.views}
        presetKey={presetKey}
        viewId={activeView?.id || null}
        viewMenu={viewMenu}
        viewDirty={viewDirty}
        onPreset={choosePreset}
        onView={openView}
        scopes={scopeOptions}
        scope={scopeValue}
        onScope={(scope) => setSt({ scope })}
        scopeControl={
          typeof scopeControl === 'function'
            ? scopeControl({
                scope: scopeValue,
                required: docsNeeded > 0,
                pending: catalogueLoading,
              })
            : scopeControl
        }
        scopeRequired={docsNeeded > 0}
        rows={rowsMode}
        onRows={chooseRows}
        showRows={rowsInToolbar}
        query={query}
        onQuery={typeQuery}
        filterCount={
          st.gap.length + st.status.length + Number(st.docs.length > 0) + Number(searching)
        }
        columnsOpen={pickerOpen}
        columnsButtonRef={columnsButton}
        onCloseColumns={closePicker}
        onColumns={() => setPickerOpen((o) => !o)}
        // Yüklenirken düğme kapalı durur; sonradan gelip yanındakileri kaydırmaz.
        onExport={canExport || catalogueLoading ? () => setExportOpen(true) : undefined}
        onShare={canShareView ? copyView : null}
        exportDisabled={!allColumns.length}
        onReversePair={
          presetKey === 'pair' && st.docs.length === 2
            ? () => setSt({ docs: [st.docs[1], st.docs[0]], gap: [] })
            : null
        }
      />
      {pickerOpen && (
        <MatrixColumnPicker
          key={m.accessKey}
          columns={catalogueColumns}
          value={visibleKeys}
          rows={rowsMode}
          onRows={chooseRows}
          rowsInMore={!rowsInToolbar}
          linkTypes={linkTypes}
          onChange={changeCols}
          onReset={resetCols}
          onManageAttributes={canManageAttributes ? () => setAttrsOpen(true) : undefined}
          onClose={closePicker}
          emptyKeys={emptyKeys}
          emptyShown={showEmpty}
          partial={Boolean(m.nextCursor)}
          onToggleEmpty={toggleEmptyColumns}
        />
      )}
      {notice && (
        <p role="status" data-testid="matrix-notice" className="mx-3 mb-3 text-xs text-ui-text-2">
          {notice}
        </p>
      )}
      {sorted && m.nextCursor && (
        <p
          role="status"
          data-testid="matrix-sort-partial"
          className="mx-3 mb-3 text-xs text-ui-text-3"
        >
          {t('matrix.sort.partial')}
        </p>
      )}
      {panelOutsideResults && (
        <div
          role="status"
          data-testid="matrix-panel-filtered"
          className="mx-3 mb-3 flex flex-wrap items-center gap-2 rounded-md bg-ui-accent-soft px-3 py-2 text-xs text-ui-accent-soft-fg"
        >
          {en
            ? 'The item open in the panel is not among the visible results.'
            : 'Paneldeki madde şu an görünen sonuçlar arasında yok.'}
          <button
            type="button"
            className="ui-focus rounded font-semibold underline"
            onClick={() => setSt({ q: '', gap: [], status: [] })}
          >
            {en ? 'Clear search and filters' : 'Aramayı ve süzgeçleri temizle'}
          </button>
        </div>
      )}
      <div className={BANNER}>
        <ErrorBanner onDismiss={() => setError('')}>{error}</ErrorBanner>
      </div>
      {errText && (
        <div data-testid="matrix-error" className={BANNER}>
          <ErrorBanner>
            {docLost
              ? t('matrix.docLost')
              : [...new Set([t('matrix.loadFailed'), errText])].join(' ')}
            {!docLost && (
              <button
                type="button"
                className="ui-focus ml-2 rounded font-semibold underline"
                onClick={() => {
                  if (catalogueError) reloadCatalogue()
                  m.reload()
                }}
                data-testid="matrix-retry"
              >
                {t('matrix.retry')}
              </button>
            )}
            {docLost && (
              <button
                type="button"
                className="ui-focus ml-2 rounded font-semibold underline"
                onClick={dropLostDocs}
                data-testid="matrix-drop-docs"
              >
                {t('matrix.docLost.drop')}
              </button>
            )}
          </ErrorBanner>
        </div>
      )}
      {rowEditor && editorRec && (
        <div className="mx-3 mb-3" data-testid="compliance-row-editor">
          <p className="mb-1 text-[12px] font-semibold text-ui-text-2">
            {editorRow.cells?.['item.clauseNo'] || ''} {editorRow.cells?.['item.id'] || ''}
          </p>
          <ComplianceRowEditor
            key={`${rowEditor.requirementId}:${editorRec.version}`}
            row={{ requirementId: rowEditor.requirementId, compliance: editorRec }}
            members={members}
            labelOf={labelOfStatus}
            error={rowEditor.error}
            draft={rowEditor.draft}
            busy={busyCell === rowEditor.requirementId}
            onSave={(values) => saveCompliance(editorRow, values, { fromEditor: true })}
            onCancel={() => setRowEditor(null)}
            t={t}
          />
        </div>
      )}
      {selectable && (
        <ComplianceBulkBar
          projectId={projectId}
          selectedIds={selected}
          versionOf={versionOf}
          labelOfId={labelOfId}
          members={members}
          labelOf={labelOfStatus}
          onApplied={async () => {
            setSelected(new Set())
            await m.reload()
          }}
          onError={(msg) => setError(msg)}
          onDeselect={() => setSelected(new Set())}
          t={t}
        />
      )}

      {/* Yüklenirken kart sayfanın boyundadır; satırlar gelince kenarları yerinden oynamaz. */}
      <div
        className={`card isolate mx-3 mb-3 min-h-0 min-w-0 empty:hidden ${
          waiting ? 'flex-1 overflow-hidden' : 'overflow-auto'
        } ${rows.length > 0 && columns.length > 0 ? 'mx-table-card' : ''}`}
      >
        {docsNeeded > 0 && (
          <div role="status" data-testid="matrix-docs-needed">
            <EmptyState
              illustration="doc"
              title={t(
                docsNeeded === 1 || scopeControl
                  ? 'matrix.docsNeeded.pick'
                  : 'matrix.docsNeeded.closed',
              )}
              hint={t(
                docsNeeded === 1
                  ? 'matrix.docsNeeded'
                  : scopeControl
                    ? 'matrix.docsNeeded.pair'
                    : 'matrix.docsNeeded.elsewhere',
              )}
            />
          </div>
        )}
        {waiting && (
          <div role="status" data-testid="matrix-loading">
            <span className="sr-only">{t('matrix.loading')}</span>
            {Array.from({ length: 24 }, (_, i) => (
              <div
                key={i}
                className="flex h-[45px] items-center border-b border-ui-line px-4 first:bg-ui-surface-2 last:border-b-0"
              >
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
        )}
        {m.ready && !m.loading && !m.error && !rows.length && (
          <div data-testid="matrix-empty">
            <EmptyState
              illustration="search"
              title={t(emptyComplianceScope ? 'matrix.emptyRequirements' : 'matrix.empty')}
              action={
                (searching || st.gap.length > 0 || st.status.length > 0) && (
                  <Button size="sm" onClick={() => setSt({ q: '', gap: [], status: [] })}>
                    {t('matrix.empty.clear')}
                  </Button>
                )
              }
            />
          </div>
        )}
        {rows.length > 0 && columns.length > 0 && (
          <table
            ref={grid}
            role="grid"
            aria-readonly={readOnly || undefined}
            aria-label={presetLabel || t('matrix.title')}
            aria-rowcount={rows.length}
            aria-colcount={totalColumns}
            onKeyDown={onGridKeyDown}
            data-testid="matrix-table"
            className="w-full border-separate border-spacing-0 [&_th:first-child]:pl-4 [&_th[data-col='child.idText']]:min-w-[13rem] [&_th[data-col='item.text']]:min-w-[13rem] [&_th[data-col='item.title']]:min-w-[8.5rem] [&_th[data-col='item.section']]:min-w-[3.25rem]"
          >
            {/* Ayrık kenarlık başlıkla birlikte sabit kalır. Alt piksel yuvarlamasında da üst çizgi kapanır. */}
            <thead className="sticky top-0 z-10 bg-ui-surface-2 [box-shadow:0_-2px_0_rgb(var(--ui-surface-2))] [&_th]:bg-ui-surface-2">
              <tr>
                {selectable && <th className={`${HEAD} w-9`} />}
                {columns.map((c) => {
                  const active = sorted?.key === c.key
                  return (
                    <th
                      key={c.key}
                      scope="col"
                      data-col={c.key}
                      aria-sort={
                        active
                          ? sorted.desc
                            ? 'descending'
                            : 'ascending'
                          : sortable
                            ? 'none'
                            : undefined
                      }
                      className={`${HEAD} ${c.key.startsWith('gap.') ? 'text-center' : 'text-left'}`}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(c.key)}
                          data-testid={`sort-${c.key}`}
                          className="ui-focus group relative inline-flex items-center rounded align-middle hover:text-ui-text [text-align:inherit]"
                        >
                          {headerOf(c)}
                          {/* Ok sütun arasındaki boşlukta durur, sütunu genişletmez. */}
                          <SortMark
                            active={active}
                            desc={sorted?.desc}
                            className="absolute left-full ml-1"
                          />
                        </button>
                      ) : (
                        headerOf(c)
                      )}
                    </th>
                  )
                })}
                {withActions && <th className={`${HEAD} text-left`}>{t('matrix.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const rec = selectable ? recordOf(r) : null
                const selSpan = selectable ? spanAt(spans, i, 'item.id') : 0
                const menu = rowMenu(r, i, rec)
                const menuColumn = withActions
                  ? -1
                  : columns.findIndex((col) => spanAt(spans, i, col.key) !== 0)
                return (
                  <tr
                    key={r.rowKey}
                    {...actionTarget}
                    onContextMenu={openRowMenu}
                    onKeyDown={openRowMenu}
                    onContextMenuCapture={resetCell}
                    onKeyDownCapture={resetCell}
                    onClickCapture={resetCell}
                    data-testid="matrix-row"
                    data-row-key={r.rowKey}
                    data-item={r.itemId}
                    onClick={(e) => {
                      if (!e.currentTarget.contains(e.target)) return
                      if (e.target.closest?.(INTERACTIVE)) return
                      // Düzenlenebilir hücrede tıklama gezinmez (sayfada çift tıklama düzenler).
                      if (!openOnEditableClick && e.target.closest?.('td[data-editable]')) return
                      if (onOpenItem && !editing) onOpenItem(r)
                    }}
                    className={`cursor-default hover:bg-ui-surface-2/60 ${
                      rec && selected.has(rec.requirementId) ? 'bg-ui-accent-soft' : ''
                    }`}
                  >
                    {selectable && selSpan > 0 && (
                      <td
                        rowSpan={selSpan > 1 ? selSpan : undefined}
                        className={`${CELL} w-9 pl-4 pr-1 ${
                          tall || selSpan > 1 ? 'py-[13px] align-top' : 'py-1 align-middle'
                        }`}
                      >
                        {rec && (
                          <label className="ui-check-hit -my-[3px] -ml-1">
                            <input
                              type="checkbox"
                              checked={selected.has(rec.requirementId)}
                              onChange={() => toggleSelected(rec.requirementId)}
                              aria-label={t('chain.cmp.selectRow', {
                                n: r.cells?.['item.clauseNo'] || r.cells?.['item.id'] || '',
                              })}
                              data-testid="matrix-select"
                              className="h-3.5 w-3.5"
                            />
                          </label>
                        )}
                      </td>
                    )}
                    {columns.map((c, ci) => renderCell(r, i, c, ci, ci === menuColumn && menu))}
                    {withActions && (
                      <td
                        className={`${CELL} pl-3 pr-1 ${tall ? 'py-[13px] align-top' : 'py-1 align-middle'}`}
                      >
                        <div className={`${CONTROL} gap-1 whitespace-nowrap`}>
                          {hasActions(r) && (
                            <GapRowActions
                              {...gapsOf(r)}
                              context={gapContext}
                              projectId={projectId}
                              onNavigate={onNavigate}
                            />
                          )}
                          {renderReviewAction?.(r)}
                          <span className="ml-auto flex shrink-0">{menu}</span>
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {((m.ready && rows.length > 0) || m.nextCursor) && (
          <div className="sticky left-0 flex min-h-11 w-fit flex-wrap items-center gap-3 px-4 text-xs text-ui-text-3">
            {m.ready && (
              <span data-testid="matrix-total">
                {searching
                  ? t('matrix.shown', { shown: rows.length, count: m.total })
                  : t('matrix.total', { count: m.total })}
              </span>
            )}
            {m.nextCursor && (
              <Button
                size="sm"
                onClick={m.loadMore}
                loading={m.loadingMore}
                data-testid="matrix-more"
              >
                {t('matrix.more')}
              </Button>
            )}
          </div>
        )}
      </div>

      {attrsOpen && canManageAttributes && (
        <AttributeManager open onClose={closeAttributes} onAdded={onAttributeAdded} />
      )}
      {focusedParent && (
        <ParentItemDialog
          key={focusedParent.id}
          projectId={projectId}
          actorId={userId}
          parent={focusedParent}
          onClose={() => setParentTarget(null)}
        />
      )}
      <MatrixExportDialog
        documentTable={embedded}
        open={canExport && exportOpen}
        onClose={() => setExportOpen(false)}
        projectId={projectId}
        body={body}
        columns={allColumns}
        visibleKeys={columns.map((c) => c.key)}
        loadedRows={found}
        hasSearch={searching}
        selectedIds={selected}
        presetColumns={presetDef?.exportColumns || null}
        catalogueColumns={catalogueColumns}
        requestConfig={m.requestConfig}
      />
    </div>
  )
}
