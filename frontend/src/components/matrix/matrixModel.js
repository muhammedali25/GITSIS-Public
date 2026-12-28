// ============================================================================
//  matrixModel.js — Bağ matrisi bileşeninin SAF kuralları (ağ, depolama, React yok).
//    * sütun aileleri ve seçicideki sırası (Madde, Üst madde, Alt madde, Diğer bağlar,
//      Test ve sonuç, Uyum, Eksikler)
//    * hazır görünüm -> kapsam anahtarı, satır biçimine uymayan sütunların ayıklanması
//    * kayıtlı görünüm <-> matris durumu (SavedView navKey 'link-matrix', filters.matrix)
//    * "Her zincir bir satır" birleştirmeleri (müşteri maddesi / sistem / alt sistem)
//    * ok tuşlarıyla gezinme (birleştirilmiş hücreler atlanır)
//    * eksik satır eylemleri (Türet / Bağ kur) için hedef adresler
//    * maddede test beklenip beklenmediği, tabloda arama ve başlıktan sıralama metni
//    * hücre değerinden ham değere dönüş (uyum kaydı, planlanan yöntem)
//  Hücre DEĞERLERİ sunucudadır; burada yalnız gösterim ve gezinme kuralı vardır.
// ============================================================================
import { computeSpans } from '../chain/chainUtils.js'
import { fold } from '../../utils/queryLang.js'
import { foldLoose } from '../../utils/search.js'
import { getDisplayLabel } from '../../utils/format.js'
import { expectsTest } from '../../utils/verification.js'
import { priorityLabel } from '../../utils/valueLabels.js'
import {
  PLANNED_METHOD_KEYS,
  hasPlannedMethod,
  joinPlannedMethods,
  plannedMethodCode,
  plannedMethodName,
} from '../../utils/plannedMethods.js'
import { COMPLIANCE_STATUSES, MATRIX_PRESETS, MATRIX_SCOPES } from '../../utils/matrixUrl.js'
import { gapLinkKind, gapWorkbenchTarget } from '../../utils/linkWorkbench.js'
import { canLinkPair, canManageItemLinks } from '../../utils/linkPermissions.js'

export const MATRIX_NAV_KEY = 'link-matrix'

/** Sütun seçicideki aile sırası (sunucu kataloğunun `group` alanı). */
export const COLUMN_GROUPS = Object.freeze([
  'item',
  'parent',
  'child',
  'links',
  'test',
  'compliance',
  'gap',
])

/** Bayrakların listedeki sırası ve öbekleri: bağlantı, test, madde. */
export const GAP_GROUPS = Object.freeze([
  ['noLink', 'noParent', 'noChild', 'noPair', 'suspect'],
  ['noTest', 'testNotRun', 'testFailed', 'openDefects', 'noMethod', 'anyGap'],
  ['unassigned', 'tbd', 'openComments', 'sourceRemoved', 'notAssessed'],
])
export const GAP_CHIP_ORDER = Object.freeze(GAP_GROUPS.flat())
// Sayısı bilinmiyorsa (zincir satırları, yanıtta yok) sunulmayan madde bayrakları.
const ITEM_FLAGS = new Set(['testNotRun', 'testFailed', 'unassigned', 'tbd', 'openComments'])

// GİM'de "Herhangi bir eksik" yöntem veya test boşluklarını tek seçimde gösterir.
// Diğer görünümlerde bu birleşik süzgeç yalnız etkinse gösterilir.
const ONLY_WHEN_ACTIVE = new Set(['anyGap', 'notAssessed'])
// Yalnız uyum bağlamında (uyum sütunları görünür ve kapsamda uyumu izlenen madde var) anlamlı yongalar.
const COMPLIANCE_GAPS = new Set(['sourceRemoved', 'notAssessed'])
// Yalnız madde satırlarında anlamlı. Orada sıfırken de görünür: "eksik yok" bilgisi verir.
const ITEM_GAPS = new Set(['noLink', 'noParent'])
const finite = (v) => (Number.isFinite(v) ? v : undefined)

/**
 * Eksik ve uyum yongalarının TEK modeli (özet kutucukları yoktur; sayılar yongadadır).
 *   * "Tüm maddeler" satır toplamını taşır (özet, süzgeçlerden önce sayılır).
 *   * Önceden sayısız sunulan süzgeçler sıfırda da kalır. Özet gelmeden sayı tahmin edilmez.
 *   * Kapsamda altı beklenen madde yoksa (`summary.expectsChild` false) "Alt bağlantısı yok", projede
 *     doğrulama kullanılmıyorsa (`verificationUsed` false) "Testi yok" yongası çizilmez.
 *   * Uyum yongaları (Kaynaktan kaldırıldı, uyum durumları) yalnız uyum sütunları görünürken ve
 *     kapsamda uyumu izlenen madde varken (`summary.compliance`) gösterilir.
 *   * Özet henüz yokken yalnız etkin yongalar kalır (yükleme sırasında yonga sıçraması olmaz).
 * @returns {{ total:number|undefined, unit:'item'|'rows', gaps:{key,count}[], statuses:{key,count}[] }}
 */
export function chipModel({
  summary,
  rows = 'item',
  gap = [],
  status = [],
  complianceColumns,
  preset,
  verificationUsed,
}) {
  const chain = rows === 'chain'
  const s = summary || {}
  const comp = complianceColumns && s.compliance ? s.compliance : null
  const rowCounts = chain && !Number.isFinite(s.chains) ? {} : s
  const itemCount = (key) => (chain && Number.isFinite(s.chains) ? 0 : finite(rowCounts[key]))
  const counts = {
    noLink: itemCount('noLink'),
    noParent: itemCount('noParent'),
    noChild: finite(rowCounts.noChild),
    noTest: finite(rowCounts.noTest),
    noMethod: finite(rowCounts.noMethod),
    openDefects: finite(s.openDefects),
    suspect: finite(rowCounts.suspect),
    anyGap: finite(rowCounts.anyGap),
    noPair: chain ? undefined : finite(s.noPair),
  }
  for (const key of ITEM_FLAGS) counts[key] = chain ? undefined : finite(s[key])
  if (comp) {
    counts.sourceRemoved = finite(comp.warnings?.SOURCE_REMOVED) ?? 0
    counts.notAssessed = finite(comp.byStatus?.not_assessed) ?? 0
  }
  const gaps = []
  for (const key of GAP_CHIP_ORDER) {
    const active = gap.includes(key)
    if (!active) {
      if (!summary) continue
      if (ONLY_WHEN_ACTIVE.has(key) && !(key === 'anyGap' && preset === 'gim')) continue
      if (ITEM_GAPS.has(key) && chain) continue
      if (COMPLIANCE_GAPS.has(key) && !comp) continue
      if (
        (key === 'noPair' || key === 'noLink' || ITEM_FLAGS.has(key)) &&
        counts[key] === undefined
      )
        continue
      if (key === 'noChild' && s.expectsChild === false) continue
      if (key === 'noTest' && verificationUsed === false) continue
      const keepZero =
        key === 'suspect' ||
        key === 'anyGap' ||
        ITEM_GAPS.has(key) ||
        (chain && ['noChild', 'noTest', 'noMethod'].includes(key))
      if (counts[key] === 0 && !keepZero) continue
    }
    gaps.push({ key, count: counts[key] })
  }
  const statuses = []
  for (const key of COMPLIANCE_STATUSES) {
    const active = status.includes(key)
    const count = comp ? (finite(comp.byStatus?.[key]) ?? 0) : undefined
    if (active || (comp && count > 0)) statuses.push({ key, count })
  }
  // Zincir görünümünde sayı ZİNCİR SATIRI sayısıdır (madde değil): `unit: 'rows'` etiketi buna göre değişir.
  return {
    total: finite(chain ? s.chains : s.anchors),
    unit: chain ? 'rows' : 'item',
    gaps,
    statuses,
  }
}

/**
 * Sütun seçicide doğrudan görünen günlük sütunlar; kalanı (seviyeye özgü Sistem / Alt sistem
 * sütunları, iz yolu, "Diğer bağlar", öznitelikler, onay, gizlilik, son güncelleme…) kapalı
 * "Daha fazla sütun" bölümündedir. Eksik sütunları (`gap.*`) her zaman günlüktür.
 */
export const EVERYDAY_COLUMNS = Object.freeze(
  new Set([
    'item.id',
    'item.clauseNo',
    'item.text',
    'item.title',
    'item.document',
    'item.section',
    'item.status',
    'item.type',
    'parent.id',
    'parent.text',
    'parent.document',
    'parent.all.id',
    'child.id',
    'child.idText',
    'child.all.id',
    'method.planned',
    'method.effective',
    'test.id',
    'test.title',
    'test.verdict',
    'verification',
    'openDefects',
    'compliance.status',
    'compliance.justification',
    'compliance.remark',
    'compliance.responsible',
    'compliance.warnings',
  ]),
)
export const isEverydayColumn = (key) =>
  EVERYDAY_COLUMNS.has(key) || String(key || '').startsWith('gap.')

export const isAttributeColumn = (key) => String(key || '').startsWith('attr:')

/** Katalog sütunlarını günlük / proje özniteliği / daha fazla diye ayırır (sıra korunur). */
export function splitColumns(columns) {
  const everyday = []
  const attributes = []
  const more = []
  for (const c of columns || [])
    (isAttributeColumn(c.key) ? attributes : isEverydayColumn(c.key) ? everyday : more).push(c)
  return { everyday, attributes, more }
}

export const isBuiltinPreset = (key) => MATRIX_PRESETS.includes(key)

function scopeKeyOf(s) {
  if (s.mine) return 'mine'
  if (s.customer) return 'customer'
  if (s.requirementDocs) return s.placedOnly ? 'project' : 'requirements'
  if (s.includeDescendants) return 'descendants'
  return s.documentIds !== undefined ? 'document' : null
}

/** Hazır görünümün kapsamı -> araç çubuğundaki kapsam anahtarı. */
export const scopeKeyOfPreset = (preset) => scopeKeyOf(preset?.scope || {})

/** Araç çubuğunda gösterilecek kapsam değeri. */
export function effectiveScopeKey(state, preset) {
  if (state?.scope) return state.scope
  if (state?.docs?.length) return 'document'
  return scopeKeyOfPreset(preset)
}

/**
 * Görünümün açılması için seçilmesi gereken doküman sayısı (0 = kapsam yeterli). Doküman tablosu bir,
 * doküman çifti tam iki doküman ister. `scope`: hazır görünüm ve isteğin birleşik API kapsamı.
 */
export function documentsNeeded(presetKey, preset, scope = {}) {
  const count = scope.documentIds?.length || 0
  if (presetKey === 'pair') return count === 2 ? 0 : 2
  const needs =
    presetKey === 'document' ||
    preset?.scopeRequires === 'documentIds' ||
    preset?.scope?.documentIds !== undefined
  return !needs || count || scope.customer || scope.requirementDocs ? 0 : 1
}

/** Durumun satır biçimi. Katalog gelmeden de Gereksinim İzlenebilirlik Matrisi zincir satırlıdır. */
export const rowsModeOf = (state, presetKey, preset) =>
  state?.rows || preset?.rows || (presetKey === 'gim' ? 'chain' : 'item')

/** Katalog sütunu bu satır biçiminde gösterilebilir mi? (`rows` yoksa her ikisi.) */
export function columnFitsRows(col, rows) {
  if (!col) return false
  const list = Array.isArray(col.rows) && col.rows.length ? col.rows : ['item', 'chain']
  return list.includes(rows === 'chain' ? 'chain' : 'item')
}

/** Sütun anahtarlarını katalogdakilerle ve satır biçimiyle süzer (sıra korunur, tekrarlar düşer). */
export function fitColumns(keys, catalogueColumns, rows) {
  const byKey = new Map((catalogueColumns || []).map((c) => [c.key, c]))
  const out = []
  const dropped = []
  for (const k of keys || []) {
    if (out.includes(k)) continue
    const c = byKey.get(k)
    if (c && columnFitsRows(c, rows)) out.push(k)
    else dropped.push(k)
  }
  return { keys: out, dropped }
}

/** Katalog sütunlarını aileye göre gruplar (aile sırası COLUMN_GROUPS; bilinmeyen aile sona). */
export function groupColumns(columns) {
  const groups = new Map(COLUMN_GROUPS.map((g) => [g, []]))
  for (const c of columns || []) {
    const g = groups.has(c.group) ? c.group : 'other'
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g).push(c)
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length)
    .map(([key, list]) => ({ key, list }))
}

/** İlk harfi büyük (Türkçe kuralıyla: i -> İ). */
export function capitalize(text, lang = 'tr') {
  const s = String(text ?? '')
  return s ? s.charAt(0).toLocaleUpperCase(lang === 'en' ? 'en' : 'tr') + s.slice(1) : s
}

const LINK_KEY_RE = /^link:(.+):(down|up|side)(?:\.(id|text|document))?$/
const LINK_LABEL_NAME_RE = /^(.*?)\s*\((?:aşağı|yukarı|yan|down|up|side)\)/
const LINK_END = {
  tr: { down: 'alttaki madde', up: 'üstteki madde', side: 'bağlı madde' },
  en: { down: 'lower item', up: 'upper item', side: 'linked item' },
}
const LINK_PART = {
  tr: { id: '', text: ' metni', document: ' dokümanı' },
  en: { id: '', text: ' text', document: ' document' },
}

/**
 * "Diğer bağlar" sütununun okunur başlığı: sunucunun "karşılanır (aşağı) — metin" etiketi yerine
 * "Karşılanır bağı — alttaki madde metni". Bağ tipinin adı katalogdaki `linkTypes`tan, yoksa
 * sunucu etiketinden alınır. Bağ sütunu değilse null.
 */
export function linkColumnLabel(key, { lang = 'tr', linkTypes = null, fallback = '' } = {}) {
  const m = LINK_KEY_RE.exec(String(key || ''))
  if (!m) return null
  const [, type, dir, part = 'id'] = m
  const L = lang === 'en' ? 'en' : 'tr'
  const lt = Array.isArray(linkTypes) ? linkTypes.find((x) => x.key === type) : null
  const name =
    (lt && (L === 'en' ? lt.nameEn || lt.name : lt.name)) ||
    LINK_LABEL_NAME_RE.exec(String(fallback || ''))?.[1] ||
    type
  return `${capitalize(name, L)} ${L === 'en' ? 'link' : 'bağı'} — ${LINK_END[L][dir]}${LINK_PART[L][part]}`
}

export const columnLabelOf = (col, lang, linkTypes = null) => {
  const raw =
    (lang === 'en' ? col?.labelEn || col?.label : col?.labelTr || col?.label) || col?.key || ''
  return linkColumnLabel(col?.key, { lang, linkTypes, fallback: raw }) || raw
}

/** Diziyi bir adım kaydırır (yukarı -1 / aşağı +1); sınırda aynı dizi. */
export function moveKey(keys, key, delta) {
  const i = keys.indexOf(key)
  const j = i + delta
  if (i < 0 || j < 0 || j >= keys.length) return keys
  const next = [...keys]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

/**
 * Hücresi yalnız kod taşıyan ya da kodla başlayan kısa değer olan sütunlar (kod tire yerinden
 * bölünmez): kimlik, madde no, belge kodu, "KOD (BELGE)" başvuruları. `chain.path` burada değildir:
 * yol, kodların arasından sarılır. `attr:` sütunları anahtarı ne olursa olsun serbest metindir.
 */
export function isCodeColumn(key) {
  const k = String(key || '')
  if (k.startsWith('attr:')) return false
  return (
    ['item.clauseNo', 'test.ref', 'child.ref'].includes(k) ||
    /\.(id|document)$/.test(k) ||
    /^link:.+:(down|up|side)$/.test(k)
  )
}

/** Uzun metin taşıyan sütun mu? Böyle bir sütun varsa satırlar yükselir. */
export function isTextColumn(key) {
  return /text$|^compliance\.(justification|remark)$/i.test(String(key || ''))
}

// --- Kayıtlı görünümler -------------------------------------------------------

// Kapsam anahtarı -> sunucunun görünümde sakladığı alanlar (views.js normalizeMatrixSpec yalnız nesne
// saklar). Seçili dokümanlar yazılmaz: paylaşılan görünüm, göremeyen kişiye doküman kimliği taşırdı.
const VIEW_SCOPES = Object.freeze({
  descendants: { includeDescendants: true },
  customer: { customer: true },
  requirements: { requirementDocs: true },
  project: { requirementDocs: true, placedOnly: true },
  mine: { requirementDocs: true, placedOnly: true, mine: true },
})
const viewScope = (key) => (VIEW_SCOPES[key] ? { ...VIEW_SCOPES[key] } : null)

/** Görünümdeki kapsam (nesne ya da eski yazımla anahtar) -> kapsam anahtarı. */
function scopeKeyOfView(scope) {
  if (typeof scope === 'string') return MATRIX_SCOPES.includes(scope) ? scope : null
  const key = scope && typeof scope === 'object' ? scopeKeyOf(scope) : null
  return key === 'document' ? null : key
}

/**
 * Matris durumu -> POST /views gövdesi. Sıralı sütunlar `columns`, geri kalanı `filters.matrix`.
 * Kayıtlı görünüm hazır görünüme dayanır (`preset` her zaman yerleşik anahtar).
 */
export function viewPayload(state, { name, shared = false, basePreset, columns }) {
  const matrix = {
    preset: basePreset,
    scope: viewScope(state.scope),
    rows: state.rows || null,
    gaps: [...(state.gap || [])],
    filters: {
      ...(state.method ? { method: state.method } : {}),
      ...(state.status?.length ? { complianceStatus: [...state.status] } : {}),
      ...(state.warning ? { warning: state.warning } : {}),
      ...(state.responsibleId ? { responsibleId: state.responsibleId } : {}),
    },
  }
  return {
    navKey: MATRIX_NAV_KEY,
    name: String(name || '').trim(),
    scope: shared ? 'project' : 'user',
    filters: { matrix },
    columns: columns.map((key) => ({ key, visible: true })),
  }
}

/** Kayıtlı görünümün sakladığı matris tanımı; matris görünümü değilse null. */
export function matrixSpecOfView(view) {
  const m = view?.filters?.matrix
  if (!m || typeof m !== 'object' || !isBuiltinPreset(m.preset)) return null
  return m
}

/**
 * Görünümün sakladığı ayarların karşılaştırma metni (ad, paylaşım, seçili dokümanlar ve arama hariç).
 * İki metin aynıysa kaydedilecek fark yoktur.
 */
export function viewSignature(state, { basePreset, rows, columns }) {
  return JSON.stringify([
    basePreset,
    state.rows || rows,
    viewScope(state.scope),
    [...(state.gap || [])].sort(),
    state.method || null,
    [...(state.status || [])].sort(),
    state.warning || null,
    state.responsibleId || null,
    columns,
  ])
}

/**
 * Kayıtlı görünüm -> matris durumu. Sütunlar katalogla yeniden doğrulanır; artık olmayanlar
 * düşer ve sayısı bildirilir (`dropped`). Belge seçimi (`docs`) korunur. `withDocs`: eski görünümde
 * saklı dokümanlar seçime yazılır (yalnız kapsamı kendi seçicisiyle gösteren sayfada).
 */
export function stateFromView(view, catalogueColumns, base = {}, { withDocs = false } = {}) {
  const m = matrixSpecOfView(view)
  if (!m) return null
  const docs = withDocs && Array.isArray(m.scope?.documentIds) ? m.scope.documentIds : []
  const rows = m.rows === 'chain' || m.rows === 'item' ? m.rows : null
  const keys = (view.columns || [])
    .filter((c) => c && c.visible !== false)
    .map((c) => (typeof c === 'string' ? c : c.key))
  const { keys: cols, dropped } = catalogueColumns
    ? fitColumns(keys, catalogueColumns, rowsModeOf({ rows }, m.preset))
    : { keys, dropped: [] }
  const f = m.filters || {}
  return {
    state: {
      ...base,
      ...(docs.length ? { docs: [...docs] } : {}),
      preset: m.preset,
      scope: scopeKeyOfView(m.scope),
      rows,
      gap: Array.isArray(m.gaps) ? [...m.gaps] : [],
      cols,
      method: f.method || null,
      status: Array.isArray(f.complianceStatus) ? [...f.complianceStatus] : [],
      warning: f.warning || null,
      responsibleId: f.responsibleId || null,
    },
    dropped: dropped.length,
  }
}

// --- Zincir birleştirmeleri ----------------------------------------------------

/** Zincir modunda sütunun birleştiği seviye: 'clause' | 'system' | 'subsystem' | null. */
export function spanLevelOf(key) {
  if (!key) return null
  if (key.startsWith('item.') || key.startsWith('compliance.') || key.startsWith('attr:'))
    return 'clause'
  if (key.startsWith('level:system.')) return 'system'
  if (key === 'subsystem.name' || key.startsWith('level:subsystem.')) return 'subsystem'
  return null
}

/**
 * Satır başına, seviye başına rowSpan: { clause:[], system:[], subsystem:[] } (0 = üstteki hücrede).
 * Alt seviye üst seviyenin içinde kesilir. Öğe modunda null.
 */
export function chainSpans(rows) {
  const key = (lv) => (r) => r?.span?.[lv] ?? null
  const clause = computeSpans(rows, key('clause'))
  const system = computeSpans(rows, key('system'), (r) => String(r?.span?.clause ?? ''))
  const subsystem = computeSpans(
    rows,
    key('subsystem'),
    (r) => `${r?.span?.clause ?? ''}|${r?.span?.system ?? ''}`,
  )
  return { clause, system, subsystem }
}

/** Hücrenin rowSpan'ı (1 = tek, 0 = birleşik, çizilmez). */
export function spanAt(spans, rowIndex, key) {
  if (!spans) return 1
  const lv = spanLevelOf(key)
  if (!lv) return 1
  return spans[lv][rowIndex] ?? 1
}

/** Birleşik hücrenin başladığı satır. */
export function spanStart(spans, rowIndex, key) {
  let r = rowIndex
  while (r > 0 && spanAt(spans, r, key) === 0) r -= 1
  return r
}

/**
 * Ok tuşu ile etkin hücre: { row, col } -> yeni { row, col }. Birleşik hücreler atlanır;
 * satır her zaman o sütundaki birleşmenin başlangıcıdır.
 */
export function moveCell(pos, key, { rowCount, colKeys, spans }) {
  if (!rowCount || !colKeys.length) return pos
  let { row, col } = pos
  row = Math.max(0, Math.min(rowCount - 1, row))
  col = Math.max(0, Math.min(colKeys.length - 1, col))
  const k = colKeys[col]
  if (key === 'ArrowDown') {
    const start = spanStart(spans, row, k)
    const next = start + Math.max(1, spanAt(spans, start, k))
    if (next < rowCount) row = next
  } else if (key === 'ArrowUp') {
    const start = spanStart(spans, row, k)
    if (start > 0) row = spanStart(spans, start - 1, k)
  } else if (key === 'ArrowLeft') {
    if (col > 0) col -= 1
  } else if (key === 'ArrowRight') {
    if (col < colKeys.length - 1) col += 1
  } else if (key === 'Home') col = 0
  else if (key === 'End') col = colKeys.length - 1
  return { row: spanStart(spans, row, colKeys[col]), col }
}

// --- Eksik satır eylemleri ----------------------------------------------------

/** Satırın bilinen eksikleri: etkin süzgeçler + değeri true olan `gap.*` hücreleri. */
export function knownGaps(row, activeGaps = []) {
  const out = new Set(activeGaps.filter((g) => g !== 'anyGap'))
  for (const [k, v] of Object.entries(row?.cells || {})) {
    if (k.startsWith('gap.') && v === true) out.add(k.slice(4))
  }
  return out
}

/** "Türet": alt maddesi olmayan gereksinim -> belgede türetme. */
export function deriveTarget(row) {
  if (!row?.documentId || !row?.nodeId) return null
  const p = new URLSearchParams({ doc: row.documentId, node: row.nodeId, derive: '1' })
  return { page: 'spec-document', search: `?${p}` }
}

const LINK_GAPS = ['noTest', 'noParent', 'noChild']

/** Bağ kurulacak eksik: önce etkin süzgeçtekiler, sonra Testi yok, Üst bağı yok, Alt bağı yok. */
export function primaryLinkGap(gaps, activeGaps = []) {
  return (
    activeGaps.find((g) => LINK_GAPS.includes(g) && gaps.has(g)) ||
    LINK_GAPS.find((g) => gaps.has(g)) ||
    ''
  )
}

/**
 * "Bağ kur": bağ tezgâhı, madde kaynak olarak seçili. Eksik türü biliniyorsa bağ tipi ve yönü
 * (`gap`, `linkType`, `linkDir`); belge çifti görünümünde karşı belge sağ panelde (`rightDoc`);
 * `ctx.back` verilirse tezgâhta "Matrise dön" çıkar.
 * @param ctx { gap?, docs?, preset?, back? }
 */
export function linkTarget(row, ctx = {}) {
  if (!row?.itemId) return null
  const rightDoc = ctx.preset === 'pair' && ctx.docs?.length === 2 ? ctx.docs[1] : ''
  return gapWorkbenchTarget({
    itemId: row.itemId,
    gap: ctx.gap || '',
    kind: row.kind === 'testItem' ? 'test' : 'requirement',
    rightDoc,
    back: ctx.back || '',
  })
}

/**
 * Eksik eylemi bu kişiye sunulsun mu: o bağı kurabiliyor mu (sunucudaki linkPermitted ile aynı ölçüt,
 * son kararı sunucu verir). `item`: maddenin proje listesindeki kaydı. Listede yoksa aynı türdeki
 * maddelerin birinde yetki yeter.
 */
export function canFixGap({ model, can, isProjectLead, row, item, key, gap }) {
  if (item?.locked && !isProjectLead) return false
  const kind = row.kind === 'testItem' ? 'test' : 'requirement'
  const end = (type) => ({ kind: model.itemType(type)?.kind, node: { type } })
  const allowed = (type, from, to) =>
    canLinkPair({ model, can, type, from: end(from), to: end(to) })
  const types = item?.type ? [item.type] : model.typeKeys(kind)
  if (key === 'derive') {
    const child = can('manage_documents') && model.authoringType('requirement', can)
    return types.some(
      (type) =>
        model.primaryChildTypes(type).includes(child) && allowed(model.treeLinkType, type, child),
    )
  }
  const link = gapLinkKind(gap, kind)
  return types.some((type) => {
    if (!link) return canManageItemLinks({ model, can, row: { type }, kind, isProjectLead })
    return link.linkDir === 'forward'
      ? model.ruleTargets(link.linkType, type).some((to) => allowed(link.linkType, type, to))
      : model.ruleSources(link.linkType, type).some((from) => allowed(link.linkType, from, type))
  })
}

/**
 * Satırın eksik eylemleri: [{ key:'derive'|'link', target }]. `ctx`: linkTarget ile aynı, `ctx.may` verilirse
 * yalnız kişinin yapabildiği eylemler. "Hiç bağlantısı yok" süzgecinde bağ türü belli değildir: tezgâh
 * yalnız madde seçili açılır.
 */
export function gapActionsOf(row, activeGaps = [], ctx = {}) {
  const gaps = knownGaps(row, activeGaps)
  const may = (key, gap) => !ctx.may || ctx.may(row, key, gap)
  const out = []
  if (row?.kind === 'requirement' && gaps.has('noChild') && may('derive')) {
    const target = deriveTarget(row)
    if (target) out.push({ key: 'derive', target })
  }
  const gap = primaryLinkGap(gaps, activeGaps)
  if ((gap || gaps.has('noLink')) && may('link', gap)) {
    const target = linkTarget(row, { ...ctx, gap })
    if (target) out.push({ key: 'link', target, gap })
  }
  return out
}

// --- Hücre -> ham değer -------------------------------------------------------

/** Çok değerli hücre -> dizi; tek değer -> [değer]; boş -> []. */
export function cellList(v) {
  if (v === null || v === undefined || v === '') return []
  return Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined && x !== '') : [v]
}

/**
 * Hiçbir satırda değeri olmayan sütunların anahtarları. Boolean ve sayı değerdir (`gap.*` hücresi boş
 * çizilse de veridir; 0 sayıdır). `item.id` ve `keep` içindekiler hiç sayılmaz; satır yoksa boş liste.
 */
export function emptyColumnKeys(columns, rows, { keep = new Set() } = {}) {
  if (!rows?.length) return []
  const empty = (v) => typeof v !== 'boolean' && !cellList(v).length
  return (columns || [])
    .map((c) => c.key)
    .filter((k) => k !== 'item.id' && !keep.has(k) && rows.every((r) => empty(r.cells?.[k])))
}

/** Tablo aramasının katlaması: Türkçe harf farkı ve ayrık yazılmış "İ" (I + nokta) aramayı bozmaz. */
export const searchFold = (text) => fold(foldLoose(text))

/**
 * Satırın aranan metni: hücreler, bağlı maddelerin kodları ve hücrede başka görünen değerler
 * (çevrilmiş öncelik, `shown`: başlık yerine yazılan metin).
 */
export function rowSearchText(row, t, shown = '') {
  const cells = Object.values(row?.cells || {}).flatMap(cellList)
  const codes = Object.values(row?.refs || {}).flatMap((list) =>
    cellList(list).map((ref) => ref?.text_id || ''),
  )
  const priority = t ? cellList(row?.cells?.['attr:priority']) : []
  return searchFold(
    [...cells, ...codes, ...priority.map((v) => priorityLabel(String(v), t)), shown]
      .filter((v) => typeof v === 'string' || typeof v === 'number')
      .join(' '),
  )
}

/** İstemci araması: satırın aranan metninde Türkçe duyarsız arama. */
export function rowMatches(row, q, t, shown) {
  const needle = searchFold(String(q || '').trim())
  return !needle || rowSearchText(row, t, shown).includes(needle)
}

/** Bayrak sütununun hücre metni bayrağın adıdır: "Testi yok". */
export const flagText = (key, t) => t(`matrix.gap.${key.slice('gap.'.length)}`)

/** Hücrenin ekranda görünen metni (başlıktan sıralama için). Boş hücre ''. */
export function cellText(value, key, t) {
  if (typeof value === 'boolean') {
    if (!value) return ''
    return key.startsWith('gap.') ? flagText(key, t) : t('matrix.cell.yes')
  }
  return cellList(value)
    .map((v) => (key === 'attr:priority' ? priorityLabel(String(v), t) : String(v)))
    .join(' ')
}

const collator = new Intl.Collator('tr', { numeric: true })

/** Satırları görünen metne göre sıralar. Boşlar iki yönde de sonda, eşitlikte sunucu sırası kalır. */
export function sortRows(rows, textOf, desc = false) {
  return rows
    .map((row) => ({ row, text: textOf(row) }))
    .sort((a, b) =>
      a.text && b.text
        ? collator.compare(a.text, b.text) * (desc ? -1 : 1)
        : Number(!a.text) - Number(!b.text),
    )
    .map((x) => x.row)
}

const TITLE_MAX = 90

/** Başlığı boş maddede hücreye yazılan metnin ilk sözcükleri. Kayıt bilinmiyorsa ''. */
export function titleFallback(row, record) {
  if (!record || cellList(row?.cells?.['item.title']).length) return ''
  const { text } = getDisplayLabel({ title: record.title, description: record.description })
  if (text.length <= TITLE_MAX) return text
  const end = text.lastIndexOf(' ', TITLE_MAX)
  return text.slice(0, end > 0 ? end : TITLE_MAX) + '…'
}

const COMPLIANCE_LABEL_TO_KEY = (() => {
  const tr = {
    compliant: 'Uyumlu',
    partial: 'Kısmen uyumlu',
    non_compliant: 'Uyumsuz',
    not_applicable: 'Uygulanamaz',
    not_assessed: 'Değerlendirilmedi',
  }
  const en = {
    compliant: 'Compliant',
    partial: 'Partially compliant',
    non_compliant: 'Non-compliant',
    not_applicable: 'Not applicable',
    not_assessed: 'Not assessed',
  }
  const m = new Map()
  for (const k of COMPLIANCE_STATUSES) {
    m.set(k, k)
    m.set(fold(tr[k]), k)
    m.set(fold(en[k]), k)
  }
  return m
})()

/** Uyum durumu etiketi ("Kısmen uyumlu") ya da anahtarı -> anahtar; bilinmiyorsa null. */
export function complianceKeyOf(v) {
  if (v === null || v === undefined || v === '') return null
  return COMPLIANCE_LABEL_TO_KEY.get(v) || COMPLIANCE_LABEL_TO_KEY.get(fold(String(v))) || null
}

/**
 * Satırın uyum kaydı (düzenleme için). Yalnız sunucu `edit.compliance` verdiyse (müşteri maddesi ve
 * edit_compliance yetkisi). Ham alanlar `edit.compliance` içinde gelirse onlar; yoksa hücrelerden.
 */
export function complianceRecordOf(row, members = []) {
  const e = row?.edit?.compliance
  if (!e || typeof e !== 'object') return null
  const cells = row.cells || {}
  let responsibleId = e.responsibleId
  if (responsibleId === undefined) {
    const name = cells['compliance.responsible']
    const m = name ? members.find((x) => (x.name || x.username) === name) : null
    responsibleId = m ? m.id : null
  }
  return {
    requirementId: e.requirementId || row.itemId,
    version: Number.isInteger(e.version) ? e.version : 0,
    status:
      complianceKeyOf(e.status) || complianceKeyOf(cells['compliance.status']) || 'not_assessed',
    justification: e.justification ?? cells['compliance.justification'] ?? '',
    remark: e.remark ?? cells['compliance.remark'] ?? '',
    responsibleId: responsibleId || null,
  }
}

/** Planlanan yöntem hücresi ("T – Test, A – Analiz" ya da "Test, Analiz") -> kanonik "T,A". */
export function plannedMethodOfCell(v) {
  const tokens = cellList(v)
    .flatMap((x) => String(x).split(','))
    .map((x) => x.split(/\s+[–—-]\s+/)[0].trim())
    .filter(Boolean)
  const keys = []
  for (const tok of tokens) {
    const f = fold(tok)
    const key = PLANNED_METHOD_KEYS.find((k) =>
      ['tr', 'en'].some(
        (l) => fold(plannedMethodCode(k, l)) === f || fold(plannedMethodName(k, l)) === f,
      ),
    )
    if (key) keys.push(key)
  }
  return joinPlannedMethods(keys)
}

/** Satırın planlanan yöntemi (ham): sunucu `edit.plannedVerificationMethod` verdiyse o. */
export function plannedMethodOfRow(row) {
  const e = row?.edit || {}
  if (e.plannedVerificationMethod !== undefined)
    return joinPlannedMethods(e.plannedVerificationMethod)
  return plannedMethodOfCell(row?.cells?.['method.planned'])
}

// --- Test beklentisi ------------------------------------------------------------

/** Projede doğrulama kullanılıyor mu: test maddesi, doğrulama bağı ya da testle doğrulama planı var. */
export function verificationInUse({ requirements, testCases, links }, verificationLinkTypes) {
  return (
    testCases.length > 0 ||
    links.some((l) => verificationLinkTypes.includes(l.type)) ||
    requirements.some((r) => hasPlannedMethod(r.plannedVerificationMethod, 'T'))
  )
}

/**
 * Maddede test beklenmiyor mu? Planlanan yöntemlerde test yoksa ya da yöntem boşken projede doğrulama
 * hiç kullanılmıyorsa beklenmez. Yöntem bilinmiyorsa false: eksik işareti yerinde kalır.
 */
export function testNotNeeded(row, record, verificationUsed) {
  if (row?.kind !== 'requirement') return false
  const cell = row.cells?.['method.planned']
  let planned
  if (row.edit?.plannedVerificationMethod !== undefined || cell !== undefined) {
    planned = plannedMethodOfRow(row)
    // Tanınmayan bir yöntem yazısı "yöntem yok" sayılmaz.
    if (!planned && cellList(cell).length) return false
  } else if (record) planned = joinPlannedMethods(record.plannedVerificationMethod)
  else return false
  return planned ? !expectsTest({ plannedVerificationMethod: planned }) : verificationUsed === false
}
