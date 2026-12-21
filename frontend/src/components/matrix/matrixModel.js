// ============================================================================
//  matrixModel.js — Bağ matrisi bileşeninin SAF kuralları (ağ, depolama, React yok).
//    * sütun aileleri ve seçicideki sırası (Madde, Üst madde, Alt madde, Diğer bağlar,
//      Test ve sonuç, Uyum, Eksikler)
//    * hazır görünüm -> kapsam anahtarı, satır biçimine uymayan sütunların ayıklanması
//    * kayıtlı görünüm <-> matris durumu (SavedView navKey 'link-matrix', filters.matrix)
//    * "Her zincir bir satır" birleştirmeleri (müşteri maddesi / sistem / alt sistem)
//    * ok tuşlarıyla gezinme (birleştirilmiş hücreler atlanır)
//    * eksik satır eylemleri (Türet / Bağ kur) için hedef adresler
//    * hücre değerinden ham değere dönüş (uyum kaydı, planlanan yöntem)
//  Hücre DEĞERLERİ sunucudadır; burada yalnız gösterim ve gezinme kuralı vardır.
// ============================================================================
import { computeSpans } from '../chain/chainUtils.js'
import { fold } from '../../utils/queryLang.js'
import {
  PLANNED_METHOD_KEYS,
  joinPlannedMethods,
  plannedMethodCode,
  plannedMethodName,
} from '../../utils/plannedMethods.js'
import { COMPLIANCE_STATUSES, MATRIX_PRESETS } from '../../utils/matrixUrl.js'
import { gapWorkbenchTarget } from '../../utils/linkWorkbench.js'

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

/** Eksik süzgeçlerinin yonga sırası. */
export const GAP_CHIP_ORDER = Object.freeze([
  'noMethod',
  'noTest',
  'noChild',
  'noParent',
  'openDefects',
  'suspect',
  'sourceRemoved',
  'notAssessed',
  'anyGap',
  'noPair',
])

// GİM'de "Herhangi bir eksik" yöntem veya test boşluklarını tek seçimde gösterir.
// Diğer görünümlerde bu birleşik süzgeç yalnız etkinse gösterilir.
const ONLY_WHEN_ACTIVE = new Set(['anyGap', 'notAssessed'])
// Yalnız uyum bağlamında (uyum sütunları görünür ve kapsamda uyumu izlenen madde var) anlamlı yongalar.
const COMPLIANCE_GAPS = new Set(['sourceRemoved', 'notAssessed'])
const finite = (v) => (Number.isFinite(v) ? v : undefined)

/**
 * Eksik ve uyum yongalarının TEK modeli (özet kutucukları yoktur; sayılar yongadadır).
 *   * "Tüm maddeler" satır toplamını taşır (özet, süzgeçlerden önce sayılır).
 *   * Sayısı 0 olan yonga gizlenir (etkinse kalır); sayısı bilinmeyen yonga sayısız gösterilir.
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
}) {
  const chain = rows === 'chain'
  const s = summary || {}
  const comp = complianceColumns && s.compliance ? s.compliance : null
  const counts = chain
    ? { openDefects: finite(s.openDefects) }
    : {
        noMethod: finite(s.noMethod),
        noTest: finite(s.noTest),
        noChild: finite(s.noChild),
        noParent: finite(s.noParent),
        openDefects: finite(s.openDefects),
        // Belge çifti matrisi: sunucu yalnız çift kapsamında sayar.
        noPair: finite(s.noPair),
      }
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
      if (key === 'noParent' && chain) continue
      if (COMPLIANCE_GAPS.has(key) && !comp) continue
      if (key === 'noPair' && counts.noPair === undefined) continue
      if (counts[key] === 0) continue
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

/** Hazır görünümün kapsamı -> araç çubuğundaki kapsam anahtarı. */
export function scopeKeyOfPreset(preset) {
  const s = preset?.scope || {}
  if (s.customer) return 'customer'
  if (s.requirementDocs && s.placedOnly) return 'project'
  if (s.requirementDocs) return 'requirements'
  if (s.documentIds !== undefined) return s.includeDescendants ? 'descendants' : 'document'
  return null
}

/** Araç çubuğunda gösterilecek kapsam değeri. */
export function effectiveScopeKey(state, preset) {
  if (state?.scope) return state.scope
  if (state?.docs?.length) return 'document'
  return scopeKeyOfPreset(preset)
}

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

// --- Kayıtlı görünümler -------------------------------------------------------

/**
 * Matris durumu -> POST /views gövdesi. Sıralı sütunlar `columns`, geri kalanı `filters.matrix`.
 * Kayıtlı görünüm hazır görünüme dayanır (`preset` her zaman yerleşik anahtar).
 */
export function viewPayload(state, { name, shared = false, basePreset, columns }) {
  const matrix = {
    preset: basePreset,
    scope: state.scope || null,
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
 * Kayıtlı görünüm -> matris durumu. Sütunlar katalogla yeniden doğrulanır; artık olmayanlar
 * düşer ve sayısı bildirilir (`dropped`). Belge seçimi (`docs`) korunur.
 */
export function stateFromView(view, catalogueColumns, base = {}) {
  const m = matrixSpecOfView(view)
  if (!m) return null
  const rows = m.rows === 'chain' || m.rows === 'item' ? m.rows : null
  const keys = (view.columns || [])
    .filter((c) => c && c.visible !== false)
    .map((c) => (typeof c === 'string' ? c : c.key))
  const shape = rows || 'item'
  const { keys: cols, dropped } = catalogueColumns
    ? fitColumns(keys, catalogueColumns, shape)
    : { keys, dropped: [] }
  const f = m.filters || {}
  return {
    state: {
      ...base,
      preset: m.preset,
      scope: m.scope || null,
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

/** Satırın eksik eylemleri: [{ key:'derive'|'link', target }]. `ctx`: linkTarget ile aynı. */
export function gapActionsOf(row, activeGaps = [], ctx = {}) {
  const gaps = knownGaps(row, activeGaps)
  const out = []
  if (row?.kind === 'requirement' && gaps.has('noChild')) {
    const target = deriveTarget(row)
    if (target) out.push({ key: 'derive', target })
  }
  const gap = primaryLinkGap(gaps, activeGaps)
  if (gap) {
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

/** İstemci araması: hücre metinlerinde Türkçe duyarsız arama. */
export function rowMatches(row, q) {
  const needle = fold(String(q || '').trim())
  if (!needle) return true
  const hay = Object.values(row?.cells || {})
    .flatMap(cellList)
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .join(' ')
  return fold(hay).includes(needle)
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
