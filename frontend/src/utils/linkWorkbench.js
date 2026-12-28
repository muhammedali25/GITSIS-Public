// ============================================================================
//  linkWorkbench.js — "Bağ kur" çalışma alanının (A4) SAF yardımcıları: panel kaynak seçici,
//  satır modeli (mevcut bağ sayısı), süzgeç, sürükleme ön bilgisi (check-bulk yanıtı → hedef satır durumu),
//  açılır penceredeki bağ tipi seçenekleri ve engellenen çift nedenleri, toplu istek gövdesi.
//  Tip ve bağ tipi adları SABİT LİSTEDEN değil veri modelinden gelir (çağıran `model` verir).
// ============================================================================
import { foldLoose } from './search.js'
import { recordLabel, stripHtml } from './format.js'
import { BULK_LINK_LIMITS } from '../services/linkOpsService.js'
import { LINK_TYPE } from './constants.js'

// --- Panel kaynak seçici --------------------------------------------------------------------------
/** Panelde yalnız gerçek bir belge seçilebilir. */
export const sourceValue = (kind, key = '') => (key ? `${kind}:${key}` : kind)

export function parseSource(value) {
  const s = String(value || '')
  const i = s.indexOf(':')
  if (i < 0) return { kind: 'all', key: '' }
  return { kind: s.slice(0, i), key: s.slice(i + 1) }
}

// Yalnız madde bağı taşıyan doğrudan kenarlar. Atıf bir üst ilişkisi değildir.
const ITEM_EDGES = new Set(['satisfies', 'derived', 'verifies'])

// The map arrow points from the child/test to the upper requirement.
// A stale server/catalog must never reintroduce arbitrary relation choices.
export function mappedDirections(edges, source, target) {
  const keys = new Set()
  for (const { fromDocumentId: from, toDocumentId: to, kind } of edges) {
    if (!ITEM_EDGES.has(kind) || from === to) continue
    const direction =
      from === source && to === target
        ? 'reverse'
        : to === source && from === target
          ? 'forward'
          : ''
    if (direction)
      keys.add((kind === 'verifies' ? LINK_TYPE.VERIFIES : LINK_TYPE.SATISFIES) + '|' + direction)
  }
  return keys
}

export function workbenchPairs(pairs, directions) {
  return (pairs || []).map((pair) => {
    const allowed = (pair.allowed || []).filter((a) => {
      if (![LINK_TYPE.SATISFIES, LINK_TYPE.VERIFIES].includes(a.type)) return false
      if (directions && !directions.has(a.type + '|' + a.direction)) return false
      const forward = a.direction === 'forward'
      return (
        a.fromId === (forward ? pair.sourceId : pair.targetId) &&
        a.toId === (forward ? pair.targetId : pair.sourceId)
      )
    })
    // Ters yönün engeli neden olarak yazılmaz ("yön uymuyor" yerine "zaten bağlı"). Başka neden yoksa kalır.
    const wanted = (pair.blocked || []).filter(
      (b) => !directions || !b.direction || directions.has(b.type + '|' + b.direction),
    )
    const blocked = wanted.length || pair.existing?.length ? wanted : pair.blocked
    return { ...pair, allowed, blocked }
  })
}

export function neighborDocuments(documents, links, documentId) {
  if (!documentId) return []
  const ids = new Set()
  for (const { kind, fromDocumentId, toDocumentId } of links) {
    if (!ITEM_EDGES.has(kind) || fromDocumentId === toDocumentId) continue
    if (fromDocumentId === documentId) ids.add(toDocumentId)
    if (toDocumentId === documentId) ids.add(fromDocumentId)
  }
  return documents.filter((doc) => ids.has(doc.id))
}

// Satisfies üst → alt, Verifies gereksinim → test olarak saklanır.
export function buildRows({ requirements = [], testCases = [], links = [] }) {
  const count = new Map()
  const parents = new Map()
  const tests = new Map()
  const bump = (m, id) => m.set(id, (m.get(id) || 0) + 1)
  for (const l of links) {
    bump(count, l.fromId)
    bump(count, l.toId)
    if (l.type === LINK_TYPE.SATISFIES) bump(parents, l.toId)
    else if (l.type === LINK_TYPE.VERIFIES) {
      bump(tests, l.fromId)
      bump(parents, l.toId)
    }
  }
  const mk = (r, kind) => ({
    id: r.id,
    kind,
    code: r.text_id || '',
    title: recordLabel(r),
    // Tam metin (kesilmemiş): satırda sarılarak gösterilir.
    body: stripHtml(r.description || ''),
    type: kind === 'test' ? 'Test' : 'Requirement',
    locked: Boolean(r.locked),
    linkCount: count.get(r.id) || 0,
    parentCount: parents.get(r.id) || 0,
    testCount: kind === 'requirement' ? tests.get(r.id) || 0 : 0,
  })
  return [...requirements.map((r) => mk(r, 'requirement')), ...testCases.map((r) => mk(r, 'test'))]
}

/** Yalnız okunabilen ve belge düğümlerinde yer alan maddeler. */
export function rowsForSource(rows, value, docItemIds, documentLinks = []) {
  const { kind, key } = parseSource(value)
  if (kind !== 'doc' || !key || !docItemIds) return []
  const expectsParent = documentLinks.some(
    (link) => link.fromDocumentId === key && ['satisfies', 'derived'].includes(link.kind),
  )
  return rows
    .filter((row) => docItemIds.has(row.id))
    .map((row) => ({ ...row, expectsParent: row.kind === 'test' || expectsParent }))
}

/** Panel boşluk süzgeçleri: '' (tümü) | none (hiç bağı olmayanlar) | noParent | noTest. */
export const ROW_GAP_FILTERS = Object.freeze(['none', 'noParent', 'noTest'])

const gapMatch = (r, gap) => {
  if (gap === 'none') return r.linkCount === 0
  if (gap === 'noParent') return r.expectsParent !== false && !r.parentCount
  if (gap === 'noTest') return r.kind === 'requirement' && !r.testCount
  return true
}

/**
 * Arama (kod + başlık, Türkçe aksan duyarsız) ve boşluk süzgeci (`gap`, bkz. ROW_GAP_FILTERS).
 * `onlyUnlinked: true` eski adıdır (`gap: 'none'`).
 */
export function filterRows(rows, { q = '', gap = '', onlyUnlinked = false } = {}) {
  const needle = foldLoose(String(q).trim())
  const g = gap || (onlyUnlinked ? 'none' : '')
  return rows.filter(
    (r) => gapMatch(r, g) && (!needle || foldLoose(`${r.code} ${r.title}`).includes(needle)),
  )
}

// --- Eksik bağdan tezgâha geliş (matris "Bağ kur", Bağsız maddeler raporu) -----------------------------
/** Tezgâhın anladığı eksik türleri (adres `gap=`). */
export const WORKBENCH_GAPS = Object.freeze(['noParent', 'noChild', 'noTest'])
const BACK_PAGE_RE = /^[a-z][a-z0-9-]{0,63}$/

/**
 * Eksik türüne göre kurulacak bağ: tip + yön (forward: kaynak bağın `fromId` ucu).
 *   noTest   gereksinim -> doğrulayan test           Verifies, forward
 *   noChild  üst gereksinim -> karşılayan alt         Satisfies, forward
 *   noParent alt gereksinim -> karşıladığı üst        Satisfies, reverse
 *            test -> doğruladığı gereksinim          Verifies, reverse
 */
export function gapLinkKind(gap, kind = 'requirement') {
  if (gap === 'noTest') return { linkType: LINK_TYPE.VERIFIES, linkDir: 'forward' }
  if (gap === 'noChild') return { linkType: LINK_TYPE.SATISFIES, linkDir: 'forward' }
  if (gap === 'noParent')
    return kind === 'test'
      ? { linkType: LINK_TYPE.VERIFIES, linkDir: 'reverse' }
      : { linkType: LINK_TYPE.SATISFIES, linkDir: 'reverse' }
  return null
}

/** Geri dönülecek yer: `sayfa?arama` (yalnız proje içi sayfa adı); geçersizse ''. */
export function backParamOf(loc) {
  const seg = String(loc?.pathname || '')
    .split('/')
    .filter(Boolean)
    .pop()
  if (!seg || !BACK_PAGE_RE.test(seg)) return ''
  const search = String(loc?.search || '').replace(/^\?/, '')
  return search ? `${seg}?${search}` : seg
}

/** `back` parametresini çözer: { page, search } ya da null. */
export function parseBackParam(value) {
  const s = String(value || '')
  const i = s.indexOf('?')
  const page = i < 0 ? s : s.slice(0, i)
  if (!BACK_PAGE_RE.test(page)) return null
  return { page, search: i < 0 ? '' : s.slice(i + 1) }
}

/**
 * Eksik bir maddeden bağ tezgâhı hedefi: { page: 'link-workbench', search }.
 * `kind`: 'requirement' | 'test'; `rightDoc` sağ panelde açılacak belge; `back` dönüş yeri (backParamOf).
 */
export function gapWorkbenchTarget({
  itemId,
  gap = '',
  kind = 'requirement',
  rightDoc = '',
  back = '',
}) {
  if (!itemId) return null
  const p = new URLSearchParams({ source: itemId })
  const lk = WORKBENCH_GAPS.includes(gap) ? gapLinkKind(gap, kind) : null
  if (lk) {
    p.set('gap', gap)
    p.set('linkType', lk.linkType)
    p.set('linkDir', lk.linkDir)
  }
  if (rightDoc) p.set('rightDoc', rightDoc)
  if (back) p.set('back', back)
  return { page: 'link-workbench', search: `?${p}` }
}

// --- Seçim ----------------------------------------------------------------------------------------------
/** Seçimin dokümanda hâlâ bulunan kısmı. Süzgeç satırı gizlese de madde seçili kalır. */
export const idsInRows = (selected, rows) => {
  const known = new Set(rows.map((r) => r.id))
  return [...selected].filter((id) => known.has(id))
}

/** İşaretli bir satıra dokunmak işaretlilerin hepsi, işaretsiz satır yalnız kendisi demektir. */
export const selectionGroup = (ids, id) => (ids.includes(id) ? ids : [id])

/**
 * Satıra düz tıklama (iki panelde aynı): en çok bir işaret varken yalnız o satır seçilir, seçili tek
 * satıra yeniden tıklamak bırakır. Birden çok işaret varken seçim durur, yalnız imleç o satıra gider.
 */
export function clickSelection(selected, id) {
  if (selected.size > 1) return selected
  return new Set(selected.has(id) ? [] : [id])
}

/** Sürüklerken listenin kenarına yaklaşınca bir karede kaydırılacak piksel (yukarı eksi, aşağı artı). */
export function edgeScrollStep(y, top, bottom, { edge = 36, max = 14 } = {}) {
  const zone = Math.min(edge, (bottom - top) / 4)
  if (zone <= 0) return 0
  const near = (distance) => Math.ceil(Math.min(1, (zone - distance) / zone) * max)
  if (y < top + zone) return -near(y - top)
  if (y > bottom - zone) return near(bottom - y)
  return 0
}

// --- Mevcut bağlar ---------------------------------------------------------------------------------
/** Bir öğenin bağları: karşı uç, bağ tipi ve yönü (`outgoing`: öğe bağın `fromId` ucu). */
export function linksOfItem(links, id) {
  const out = []
  for (const l of links)
    if (l.fromId === id) out.push({ linkId: l.id, type: l.type, otherId: l.toId, outgoing: true })
    else if (l.toId === id)
      out.push({ linkId: l.id, type: l.type, otherId: l.fromId, outgoing: false })
  return out
}

/** Odaktaki öğelerin karşı uçları: otherId → [{ linkId, type, outgoing }] (diğer panelde vurgulamak için). */
export function counterpartMap(links, focusIds) {
  const set = new Set(focusIds)
  const m = new Map()
  if (!set.size) return m
  for (const l of links) {
    const pairs = []
    if (set.has(l.fromId)) pairs.push([l.toId, true, l.fromId])
    if (set.has(l.toId)) pairs.push([l.fromId, false, l.toId])
    for (const [other, outgoing, focus] of pairs) {
      if (set.has(other)) continue
      const arr = m.get(other) || []
      arr.push({ linkId: l.id, type: l.type, outgoing, focusId: focus })
      m.set(other, arr)
    }
  }
  return m
}

// --- Sürükleme ön bilgisi (check-bulk) -----------------------------------------------------------------
/**
 * check-bulk bir çifti en çok `checkPairs` (2500) ile sınırlar: kaynak sayısına göre hedef listesi kırpılır.
 * Kırpılan hedefler "bilinmiyor" kalır (soluklaşmaz); bırakınca açılır pencere yine kesin denetler.
 * @returns {{ ids: string[], truncated: boolean }}
 */
export function capTargets(sourceCount, targetIds, max = BULK_LINK_LIMITS.checkPairs) {
  const per = Math.max(1, Math.floor(max / Math.max(1, sourceCount)))
  if (targetIds.length <= per) return { ids: targetIds, truncated: false }
  return { ids: targetIds.slice(0, per), truncated: true }
}

/** Bir çiftin neden bağlanamadığı: engelleyici kod, yoksa kural yok / zaten bağlı. */
export function pairReason(pair) {
  if (!pair) return null
  if (pair.allowed?.length) return null
  const b = pair.blocked?.find((x) => x.code)
  if (b) return b.code
  if (pair.existing?.length) return 'ALREADY_LINKED'
  return 'NO_RULE'
}

/**
 * Sürükleme ön bilgisi: hedef kimliği → { state: 'ok' | 'partial' | 'none', ok, total, reasons, existing }.
 *  ok      hedef, sürüklenen TÜM kaynaklarla en az bir tipte bağlanabilir
 *  partial bazı kaynaklarla bağlanabilir
 *  none    hiçbiriyle bağlanamaz (soluklaşır; nedeni `reasons` ilk eleman)
 */
export function summarizeDrag(pairs) {
  const by = new Map()
  for (const p of pairs || []) {
    const e = by.get(p.targetId) || { total: 0, ok: 0, existing: 0, reasons: new Map() }
    e.total += 1
    if (p.allowed?.length) e.ok += 1
    else {
      const r = pairReason(p)
      if (r) e.reasons.set(r, (e.reasons.get(r) || 0) + 1)
    }
    if (p.existing?.length) e.existing += 1
    by.set(p.targetId, e)
  }
  const out = new Map()
  for (const [id, e] of by) {
    out.set(id, {
      state: e.ok === 0 ? 'none' : e.ok === e.total ? 'ok' : 'partial',
      ok: e.ok,
      total: e.total,
      existing: e.existing,
      reasons: [...e.reasons.entries()].sort((a, b) => b[1] - a[1]).map(([code]) => code),
    })
  }
  return out
}

// --- Açılır pencere: bağ tipi seçenekleri ---------------------------------------------------------------
export const optionKey = (type, direction) => `${type}|${direction}`

/**
 * `allowed` girdilerini (tip, yön) ile gruplar. Her seçenek hangi çiftlerde geçerli olduğunu taşır
 * (`pairs`: { sourceId, targetId, fromId, toId }). Çok çiftte geçerli olan başa gelir.
 */
export function optionsFromPairs(pairs, typeOrder = []) {
  const rank = (type) => {
    const i = typeOrder.indexOf(type)
    return i < 0 ? typeOrder.length : i
  }
  const m = new Map()
  for (const p of pairs || [])
    for (const a of p.allowed || []) {
      const k = optionKey(a.type, a.direction)
      const o = m.get(k) || {
        key: k,
        type: a.type,
        direction: a.direction,
        label: a.label || null,
        category: a.category || null,
        pairs: [],
      }
      if (a.treeEffect === 'becomes_primary') o.becomesPrimary = true
      // Uçlardan biri gözden geçirmeye gönderilmiş dokümandaysa sunucu gerekçe ister.
      if (a.reasonRequired) o.reasonRequired = true
      o.pairs.push({ sourceId: p.sourceId, targetId: p.targetId, fromId: a.fromId, toId: a.toId })
      m.set(k, o)
    }
  // Çok çiftte geçerli olan başa; eşitlikte modelin bağ tipi sırası (ağaç / doğrulama bağları önde), sonra yön.
  return [...m.values()].sort(
    (a, b) =>
      b.pairs.length - a.pairs.length || rank(a.type) - rank(b.type) || a.key.localeCompare(b.key),
  )
}

/**
 * Seçili seçenek için bağlanamayan çiftler ve nedenleri:
 *  - engellenen (PERMISSION_DENIED, LOCKED_ENDPOINT, NOT_FOUND, SELF_LINK)
 *  - bu tipte zaten bağlı (ALREADY_LINKED)
 *  - bu tip / yönde kural yok (NO_RULE)
 */
export function unlinkablePairs(pairs, option) {
  if (!option) return []
  const out = []
  for (const p of pairs || []) {
    const ok = (p.allowed || []).some((a) => optionKey(a.type, a.direction) === option.key)
    if (ok) continue
    const blocked = (p.blocked || []).find(
      (b) => optionKey(b.type, b.direction) === option.key || (!b.type && b.code),
    )
    const exists = (p.existing || []).find((e) => e.type === option.type)
    out.push({
      sourceId: p.sourceId,
      targetId: p.targetId,
      code: blocked ? blocked.code : exists ? 'ALREADY_LINKED' : 'NO_RULE',
      linkId: exists?.linkId || null,
    })
  }
  return out
}

/** Aynı nedenle bağlanamayan çiftleri toplar, çok olandan aza: [{ code, items }]. */
export function groupByReason(list) {
  const groups = new Map()
  for (const item of list || []) {
    const items = groups.get(item.code) || []
    items.push(item)
    groups.set(item.code, items)
  }
  return [...groups]
    .map(([code, items]) => ({ code, items }))
    .sort((a, b) => b.items.length - a.items.length)
}

/** Sunucunun izin verdiği uçları aynen kullan. Başka bir çiftin yönünü engelli çifte uygulama. */
export function bulkBody(option, allPairs, { abortOnError = false, rationale = '' } = {}) {
  const links = (allPairs || []).flatMap((p) => {
    const candidate = p.allowed?.find(
      (a) => a.type === option.type && a.direction === option.direction,
    )
    if (candidate) return [{ fromId: candidate.fromId, toId: candidate.toId, type: candidate.type }]
    // Ön denetim dışında, doğrudan verilen uç çiftleri için eski yardımcı sözleşmesi.
    if ('allowed' in p || 'blocked' in p || 'existing' in p || option.pairs) return []
    const [fromId, toId] =
      option.direction === 'reverse' ? [p.targetId, p.sourceId] : [p.sourceId, p.targetId]
    return [{ fromId, toId, type: option.type }]
  })
  // D1: isteğe bağlı ortak bağ gerekçesi (boşsa gönderilmez).
  const note = String(rationale || '').trim()
  return { links, abortOnError: Boolean(abortOnError), ...(note ? { rationale: note } : {}) }
}

/** Tek istekte en çok 500 bağ (sunucu sınırı, `400 TOO_MANY_LINKS`): aşılırsa arayüz kurmayı baştan reddeder. */
export const exceedsBulkLimit = (pairs) => (pairs?.length || 0) > BULK_LINK_LIMITS.create

/** Bağ cümlesi parçaları: [üst uç kodu, ad, alt uç kodu] (ad: sunucunun TR / EN etiketi). */
export function labelOfOption(option, lang = 'tr') {
  const l = option?.label
  return (lang === 'en' ? l?.en : l?.tr) || l?.tr || l?.en || option?.type || ''
}

// --- Sonuç / geri al ------------------------------------------------------------------------------------
/** Geri alınabilir bağlar: oluşan bağların kimlikleri. */
export const undoIds = (result) => (result?.created || []).map((c) => c.id)

// Harita, izin ve kilit bilgilerini yalnız sunucu birlikte denetler.
export function dropStateOf(row, { summary }) {
  const s = summary?.get(row.id)
  if (s)
    return {
      state: s.state,
      reason: s.state === 'none' ? s.reasons[0] || 'NO_RULE' : null,
      ok: s.ok,
      total: s.total,
    }
  return { state: 'unknown', reason: null }
}

// --- Bağ olayı çizgisi (41 oluşunca çizilir, 42 silinince ortadan çözülür) ---------------------------------
const codeOfRow = (rowsById, id) => rowsById?.get?.(id)?.code || id

/**
 * Son oluşan / kaldırılan bağın kısa gösterimi: { kind, from, to, key }.
 * `fromIds` birden çoksa ilk kod + "(+n)" yazılır. Kimlik yoksa null.
 */
export function linkEventOf(kind, fromIds, toId, rowsById, key = 0) {
  const label = (value) => {
    const ids = [...new Set((Array.isArray(value) ? value : [value]).filter(Boolean))]
    if (!ids.length) return null
    const first = codeOfRow(rowsById, ids[0])
    return ids.length > 1 ? `${first} (+${ids.length - 1})` : first
  }
  const from = label(fromIds)
  const to = label(toId)
  if (!from || !to) return null
  return {
    kind,
    from,
    to,
    key,
  }
}
