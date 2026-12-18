// ============================================================================
//  changeModel.js — Belge içi değişiklik izlemenin saf yardımcıları (çizimden bağımsız, sınanır):
//  kişi rengi, işlem metinleri, kip ve karşılaştırma noktası varsayılanları, blok başına değişiklik
//  özeti (kenar çizgisi + satır içi işaretler + yapısal etiketler + bekleyen kararlar), silinmiş
//  blokların eski yerleri, yan panel girdileri ve gruplama.
// ============================================================================

export const AUTHOR_COLORS = 8

/** Kişi kimliğinden kararlı renk sırası (0..7): aynı kişi her yerde aynı renk. */
export function authorColor(userId) {
  const s = String(userId || '')
  let h = 0
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h) % AUTHOR_COLORS
}

export const opsBefore = (ops = []) =>
  ops
    .filter((o) => o.op !== 'ins')
    .map((o) => o.text)
    .join('')
export const opsAfter = (ops = []) =>
  ops
    .filter((o) => o.op !== 'del')
    .map((o) => o.text)
    .join('')
/** Tek karakterlik ya da yalnız boşluk işlemi: işaret en az genişlikle, çerçeveyle çizilir. */
export const isTinyOp = (text) => String(text ?? '').trim().length <= 1
export const hasChangeOps = (ops = []) => ops.some((o) => o.op !== 'eq')

/** Bloğun satır içinde gösterilen ana alanları (diğerleri "alan: eski → yeni" satırıdır). */
export const MAIN_FIELDS = {
  requirement: ['title', 'description'],
  testItem: ['title', 'description'],
  heading: ['heading'],
  text: ['body'],
  clause: ['body'],
}

/** "Değişiklikleri göster" varsayılanı: onaylayan ya da yönetici, açık tur ya da bekleyen varken. */
export function defaultModeOn(rights, hasPending) {
  if (!rights) return false
  const role = Boolean(rights.canManagePermissions || rights.isManager || rights.canDecide)
  return role && Boolean(rights.roundOpen || hasPending)
}

/** Karşılaştırma noktası varsayılanı: turda turun başı, değilse son bakış. */
export const defaultSince = (doc) => (doc?.approvalRound ? 'round' : 'visit')

/** Seçimden sunucunun `since` değeri. sel: { value, date?, at? } */
export function sinceParam(sel) {
  if (!sel) return 'round'
  if (sel.value === 'date') {
    if (!sel.date) return null
    const d = new Date(`${sel.date}T00:00:00`)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  if (sel.value === 'mine') return sel.at || null
  return sel.value
}

const lastOf = (list, key = 'at') =>
  list.reduce((best, x) => (!best || new Date(x[key]) > new Date(best[key]) ? x : best), null)

/** Bekleyen kayıtlar: sunucuda bekleyen ve iyimser olarak karara bağlanmamış olanlar. */
export const effectivePending = (list, overrides) =>
  (list || []).filter((p) => p.status === 'pending' && !overrides?.has?.(p.id))

export function indexByNode(list) {
  const m = new Map()
  for (const x of list || []) {
    if (!x?.nodeId) continue
    if (!m.has(x.nodeId)) m.set(x.nodeId, [])
    m.get(x.nodeId).push(x)
  }
  return m
}

const contentEdits = (edits = []) =>
  edits.filter((e) => e.itemKind !== 'move' && e.itemKind !== 'remove')

/** Bloğun son düzenlemesi (içerik; yoksa taşıma / silme). */
export function lastEditOf(block) {
  const edits = block?.edits || []
  return lastOf(contentEdits(edits)) || lastOf(edits)
}

export const authorsText = (authors = []) => authors.map((a) => a.name || a.userId).join(', ')

/** Sunucunun kişi listesini tek biçime getirir: alan başı `{id,name,at}` ya da `{userId,name}`. */
export const normAuthors = (list) =>
  (Array.isArray(list) ? list : [])
    .map((a) => ({ userId: a?.userId ?? a?.id ?? null, name: a?.name || '', at: a?.at || null }))
    .filter((a) => a.userId || a.name)
const uniqAuthors = (list) => {
  const m = new Map()
  for (const a of list) {
    const k = a.userId || a.name
    const prev = m.get(k)
    // Aynı kişinin en son zamanı kalır; sıra ilk görünüşe göredir.
    if (!prev || (a.at && (!prev.at || new Date(a.at) > new Date(prev.at)))) m.set(k, a)
  }
  return [...m.values()]
}
const latestAuthor = (list) =>
  list.reduce(
    (best, a) => (!best || (a.at && (!best.at || new Date(a.at) >= new Date(best.at))) ? a : best),
    null,
  )

/**
 * Bekleyen kayıt alanı ile fark alanı eşleşir mi: aynı alan ya da öznitelik öneki
 * (`attributes` ↔ `attributes.<anahtar>`).
 */
export function fieldMatches(pendingField, field) {
  if (!pendingField || !field) return false
  if (pendingField === field) return true
  return field.startsWith(`${pendingField}.`) || pendingField.startsWith(`${field}.`)
}

/**
 * Bir alanı kim değiştirdi: sunucunun alan başı `authors` listesi; yoksa o alanın bekleyen kaydının
 * yazarları; o da yoksa bloğun TÜM düzenleyenleri (tek kişi yanlış adlandırılmaz).
 * Dönüş: { authors: [{userId,name,at}], at, lead }.
 */
export function fieldAuthors(field, pend, block) {
  let authors = uniqAuthors(normAuthors(field?.authors))
  let at = latestAuthor(authors)?.at || null
  if (!authors.length && pend) {
    authors = uniqAuthors(normAuthors(pend.authors))
    at = pend.lastAt || null
  }
  if (!authors.length) {
    const edits = contentEdits(block?.edits)
    const list = edits.length ? edits : block?.edits || []
    authors = uniqAuthors(
      list.map((e) => ({ userId: e.userId ?? null, name: e.name || '', at: e.at || null })),
    ).filter((a) => a.userId || a.name)
    at = lastOf(list)?.at || null
  }
  if (!at) at = pend?.lastAt || null
  return { authors, at, lead: latestAuthor(authors) || authors[authors.length - 1] || null }
}

/** Ham değerden okunur metin (biçimlendirici yoksa olduğu gibi). */
const fmtValue = (fieldText, field, raw) => (fieldText?.value ? fieldText.value(field, raw) : raw)
const fmtLabel = (fieldText, field, fallback) =>
  fieldText?.label ? fieldText.label(field, fallback) : fallback

/**
 * Blok başına değişiklik özeti. Yalnız gösterecek bir şeyi olan bloklar haritaya girer.
 *  - bar: kenar çizgisi (bekleyen ya da turdan beri / karşılaştırma noktasından beri değişti)
 *  - marks: satır içi işaretler (yalnız kip açıkken): ana alanların işlemleri + diğer alanlar
 *  - tags: yapısal etiketler (eklendi / taşındı / silindi; bekleyenler "…önerildi")
 *  - pending: bekleyen kararlar ve bu kullanıcının yapabilecekleri
 * `fieldText` { label(field, fallback), value(field, raw) }: kimlik / anahtar yerine adlar.
 */
export function buildNodeChanges({
  nodes,
  blocks,
  pendingByNode,
  pendingLoaded,
  modeOn,
  me,
  isManager,
  placeLabel = () => '',
  fieldText = null,
}) {
  const out = new Map()
  const blockBy = new Map()
  for (const b of blocks || []) if (b.nodeId && b.change !== 'removed') blockBy.set(b.nodeId, b)
  for (const n of nodes) {
    const pend = pendingLoaded ? pendingByNode.get(n.id) || [] : []
    // Liste gelmeden de düğüm bayrağı bekleyeni bildirir (kenar çizgisi hemen görünür).
    const flagPending = !pendingLoaded && n.pendingChange
    const block = modeOn ? blockBy.get(n.id) : null
    if (!pend.length && !flagPending && !n.changedSinceRound && !block) continue
    let bar = null
    if (pend.length || flagPending) {
      const authors = []
      for (const p of pend) for (const a of p.authors || []) authors.push(a)
      const uniq = [...new Map(authors.map((a) => [a.userId, a])).values()]
      const last = lastOf(pend, 'lastAt')
      const lead = uniq[uniq.length - 1] || null
      bar = {
        pending: true,
        color: authorColor(lead?.userId || n.lastEditor?.userId),
        who: authorsText(uniq) || n.lastEditor?.name || '',
        at: last?.lastAt || n.lastEditor?.at || null,
      }
    } else if (n.changedSinceRound && n.lastEditor) {
      bar = {
        pending: false,
        color: authorColor(n.lastEditor.userId),
        who: n.lastEditor.name || '',
        at: n.lastEditor.at || null,
      }
    } else if (block) {
      const who = fieldAuthors(null, null, block)
      bar = {
        pending: false,
        color: authorColor(who.lead?.userId),
        who: authorsText(who.authors),
        at: who.at,
      }
    }

    let marks = null
    if (block && block.fields?.length) {
      const main = MAIN_FIELDS[n.kind] || []
      const fields = {}
      const other = []
      for (const f of block.fields) {
        if (!hasChangeOps(f.ops)) continue
        const p =
          pend.find((x) => x.kind === 'content' && fieldMatches(x.field, f.field)) ||
          pend.find((x) => fieldMatches(x.field, f.field))
        const who = fieldAuthors(f, p, block)
        const author = {
          name: authorsText(who.authors),
          at: who.at,
          color: authorColor(who.lead?.userId),
          pending: Boolean(p),
        }
        if (main.includes(f.field)) fields[f.field] = { ops: f.ops, ...author }
        else
          other.push({
            field: f.field,
            label: fmtLabel(fieldText, f.field, f.label),
            before: fmtValue(fieldText, f.field, opsBefore(f.ops)),
            after: fmtValue(fieldText, f.field, opsAfter(f.ops)),
            ...author,
          })
      }
      if (Object.keys(fields).length || other.length) marks = { fields, other }
    }

    const tags = []
    const kinds = pendingLoaded ? pend.map((p) => p.kind) : n.pendingKinds || []
    for (const k of ['added', 'removed', 'moved'])
      if (kinds.includes(k)) tags.push({ kind: k, pending: true })
    if (block?.change === 'added' && !tags.some((x) => x.kind === 'added'))
      tags.push({ kind: 'added', pending: false })
    if (block?.from && block?.to && !tags.some((x) => x.kind === 'moved'))
      tags.push({
        kind: 'moved',
        pending: false,
        from: placeLabel(block.from.parentNodeId),
        to: placeLabel(block.to.parentNodeId),
      })

    const pending = pend.map((p) => {
      const mine = (p.authors || []).some((a) => a.userId === me)
      return {
        id: p.id,
        kind: p.kind,
        field: p.field,
        authors: p.authors || [],
        lastAt: p.lastAt,
        canDecide: Boolean(isManager) && !mine,
        canWithdraw: mine,
      }
    })
    out.set(n.id, { bar, marks, tags, pending })
  }
  return out
}

const bySortKey = (a, b) => {
  const x = a.from?.sortKey ?? ''
  const y = b.from?.sortKey ?? ''
  return x < y ? -1 : x > y ? 1 : 0
}

/**
 * Silinmiş blokların eski yerleri. Eski üst + sıralama anahtarından, görünür listedeki önceki
 * kardeşin (alt ağacıyla) ardına; önceki kardeş yoksa üstün hemen ardına. Üstü de silinmiş blok,
 * üstünün yer tutucusunun hemen ardına (sıralama anahtarı düzeninde, alt ağacıyla) gelir. Üstü
 * görünmüyorsa (daraltılmış / süzülmüş bölüm) en yakın görünen atanın alt ağacının sonuna; hiçbir
 * atası görünmüyorsa belge sonuna. `byId`: tüm düğümler (görünmeyen ataları bulmak için).
 * Dönüş: { before: Map<düğümId, blok[]> (o düğümden ÖNCE çizilir), end: blok[] }.
 */
export function placeRemoved(visible, removed, byId = null) {
  const before = new Map()
  const end = []
  if (!removed?.length) return { before, end }
  const at = new Map(visible.map((n, i) => [n.id, i]))
  const removedIds = new Set(removed.map((b) => b.nodeId).filter(Boolean))
  const kids = new Map()
  const roots = []
  for (const b of removed) {
    const p = b.from?.parentNodeId ?? null
    if (p && p !== b.nodeId && removedIds.has(p)) {
      if (!kids.has(p)) kids.set(p, [])
      kids.get(p).push(b)
    } else roots.push(b)
  }
  for (const list of kids.values()) list.sort(bySortKey)
  const placed = new Set()
  const withKids = (b) => {
    if (placed.has(b)) return []
    placed.add(b)
    const out = [b]
    for (const k of (b.nodeId && kids.get(b.nodeId)) || []) out.push(...withKids(k))
    return out
  }
  const subtreeEnd = (i) => {
    const d = visible[i].depth
    let j = i + 1
    while (j < visible.length && visible[j].depth > d) j += 1
    return j
  }
  const add = (idx, list) => {
    const target = visible[idx]
    if (!target) return end.push(...list)
    if (!before.has(target.id)) before.set(target.id, [])
    before.get(target.id).push(...list)
  }
  for (const b of [...roots].sort(bySortKey)) {
    const group = withKids(b)
    const parentId = b.from?.parentNodeId ?? null
    const key = b.from?.sortKey ?? null
    if (parentId && !at.has(parentId)) {
      let up = byId?.get(parentId) || null
      for (let guard = 0; up && !at.has(up.id) && guard < 500; guard += 1)
        up = up.parentNodeId ? byId.get(up.parentNodeId) || null : null
      if (up && at.has(up.id)) add(subtreeEnd(at.get(up.id)), group)
      else end.push(...group)
      continue
    }
    let prev = null
    for (const n of visible) {
      if ((n.parentNodeId ?? null) !== parentId) continue
      if (key != null && n.sortKey != null && n.sortKey < key) prev = n
    }
    if (prev) add(subtreeEnd(at.get(prev.id)), group)
    else if (parentId) add(at.get(parentId) + 1, group)
    else add(0, group)
  }
  // Döngülü (bozuk) üst zinciri: hiçbir şey düşmez.
  for (const b of removed) if (!placed.has(b)) end.push(b)
  return { before, end }
}

/** Blok için "3.2 Başlık › 3.2.1 Alt başlık" yolu (üst başlıklar). */
export function headingPath(byId, nodeId) {
  const parts = []
  let n = byId.get(nodeId)
  let guard = 0
  while (n?.parentNodeId && guard < 50) {
    n = byId.get(n.parentNodeId)
    guard += 1
    if (n?.kind === 'heading') parts.unshift([n.number, n.heading].filter(Boolean).join(' '))
  }
  return parts.join(' › ')
}

/** Kısa kırmızı çizgi alıntısı: ilk değişikliğin çevresi (en çok ~`max` karakter). */
export function excerptOps(ops = [], max = 120) {
  const first = ops.findIndex((o) => o.op !== 'eq')
  if (first < 0) return []
  const out = []
  let used = 0
  const prev = ops[first - 1]
  if (prev) {
    const tail = prev.text.slice(-30)
    out.push({ op: 'eq', text: (prev.text.length > 30 ? '…' : '') + tail })
    used += tail.length
  }
  for (let i = first; i < ops.length && used < max; i += 1) {
    const o = ops[i]
    const room = max - used
    const text = o.text.length > room ? `${o.text.slice(0, room)}…` : o.text
    out.push({ op: o.op, text })
    used += text.length
  }
  return out
}

/**
 * Kısa fark: eklenen / silinen parçaların TAMAMI, aradaki değişmeyen metin her iki yanda `ctx`
 * karaktere kısaltılır ("…"). Zengin alanın altındaki şerit içindir (hiçbir değişiklik düşmez).
 */
export function compactOps(ops = [], ctx = 30) {
  const out = []
  ops.forEach((o, i) => {
    if (o.op !== 'eq') return out.push(o)
    const first = i === 0
    const last = i === ops.length - 1
    const text = String(o.text ?? '')
    if (first && last) return out.push(o)
    if (first)
      return out.push({ op: 'eq', text: text.length > ctx ? `…${text.slice(-ctx)}` : text })
    if (last)
      return out.push({ op: 'eq', text: text.length > ctx ? `${text.slice(0, ctx)}…` : text })
    return out.push({
      op: 'eq',
      text: text.length > ctx * 2 ? `${text.slice(0, ctx)} … ${text.slice(-ctx)}` : text,
    })
  })
  return out
}

/**
 * Yan panel girdileri: sunucunun değişiklik blokları + bekleyen/karara bağlanmış kayıtlar.
 * state: pending | accepted | rejected | direct
 */
export function buildEntries({
  blocks,
  pendingAll,
  overrides,
  byId,
  sinceAt,
  me,
  isManager,
  fieldText = null,
}) {
  const pendByNode = indexByNode(effectivePending(pendingAll, overrides))
  const decidedByNode = indexByNode(
    (pendingAll || [])
      .filter((p) => p.status !== 'pending' || overrides?.has?.(p.id))
      .map((p) => (overrides?.has?.(p.id) ? { ...p, status: overrides.get(p.id) } : p)),
  )
  const since = sinceAt ? new Date(sinceAt) : null
  return (blocks || []).map((b, i) => {
    const pend = b.nodeId ? pendByNode.get(b.nodeId) || [] : []
    const decided = (b.nodeId ? decidedByNode.get(b.nodeId) || [] : []).filter(
      (p) => p.status !== 'withdrawn' && (!since || !p.decidedAt || new Date(p.decidedAt) >= since),
    )
    const lastPend = lastOf(pend, 'lastAt')
    const lastDecided = lastOf(decided, 'decidedAt')
    const state = pend.length
      ? 'pending'
      : lastDecided?.status === 'accepted' || lastDecided?.status === 'rejected'
        ? lastDecided.status
        : 'direct'
    const main = b.fields?.find((f) => hasChangeOps(f.ops))
    // Yazar: alıntılanan alanı değiştiren(ler); alan yoksa (yapısal) bekleyen kaydın ya da bloğun
    // tüm düzenleyenleri.
    const mainPend = main ? pend.find((p) => fieldMatches(p.field, main.field)) : lastPend
    const who = fieldAuthors(main, mainPend || (main ? null : lastPend), b)
    const author = who.lead || { userId: null, name: '' }
    const at = who.at || lastPend?.lastAt || lastEditOf(b)?.at || null
    const excerpt = !main
      ? []
      : main.field === 'kind'
        ? [
            { op: 'del', text: String(fmtValue(fieldText, 'kind', opsBefore(main.ops)) || '') },
            { op: 'eq', text: ' → ' },
            { op: 'ins', text: String(fmtValue(fieldText, 'kind', opsAfter(main.ops)) || '') },
          ]
        : excerptOps(main.ops)
    return {
      key: b.nodeId ? `n:${b.nodeId}` : `r:${i}`,
      nodeId: b.nodeId && byId.has(b.nodeId) ? b.nodeId : null,
      removed: b.change === 'removed',
      change: b.change,
      code: b.code || b.removedSnapshot?.code || '',
      title: b.title || b.removedSnapshot?.title || b.removedSnapshot?.heading || '',
      path: b.nodeId && byId.has(b.nodeId) ? headingPath(byId, b.nodeId) : '',
      authorId: author.userId,
      authorName: authorsText(who.authors) || author.name || '',
      // Kişi süzgeci için bloğa dokunan herkes (alan yazarları + bekleyenler + düzenlemeler).
      authors: uniqAuthors([
        ...who.authors,
        ...normAuthors(pend.flatMap((p) => p.authors || [])),
        ...normAuthors(b.edits || []),
      ]).filter((a) => a.userId),
      at: at || null,
      color: authorColor(author.userId),
      excerpt,
      fieldLabel: main ? fmtLabel(fieldText, main.field, main.label || '') : '',
      field: main?.field || null,
      state,
      pending: pend.map((p) => {
        const mine = (p.authors || []).some((a) => a.userId === me)
        return {
          id: p.id,
          kind: p.kind,
          field: p.field,
          authors: p.authors || [],
          lastAt: p.lastAt,
          canDecide: Boolean(isManager) && !mine,
          canWithdraw: mine,
        }
      }),
    }
  })
}

/**
 * Kimlik korunumu: içeriği değişmeyen blok özetleri ÖNCEKİ nesneyle döner (SpecBlock memo kimlikle
 * karşılaştırır; otomatik kayıttan sonra yalnız değişen blok yeniden çizilir).
 */
export function reuseUnchanged(prev, next) {
  if (!prev?.size) return next
  let same = prev.size === next.size
  const out = new Map()
  for (const [id, c] of next) {
    const old = prev.get(id)
    if (old && (old === c || JSON.stringify(old) === JSON.stringify(c))) out.set(id, old)
    else {
      out.set(id, c)
      same = false
    }
  }
  return same ? prev : out
}

/**
 * "Son bakışınızdan beri N değişiklik": sunucunun `othersSinceCount`'u; yoksa karşılaştırma
 * noktasından sonra BAŞKASININ düzenlediği, bekleyen olmayan bloklar (kendi düzenlemeleriniz sayılmaz).
 */
export function othersSinceCount(data, me) {
  if (!data) return 0
  if (Number.isFinite(data.othersSinceCount)) return data.othersSinceCount
  const since = data.since?.at ? new Date(data.since.at) : null
  return (data.blocks || []).filter(
    (b) =>
      b.change !== 'pending' &&
      !(b.pending || []).some((p) => p.status === 'pending') &&
      (b.edits || []).some(
        (e) => e.userId && e.userId !== me && (!since || !e.at || new Date(e.at) > since),
      ),
  ).length
}

/**
 * Alan satır içi işaretlerle yerinde çizilebilecek kadar düz mü: yalnız paragraf / satır sonu ve
 * metin. Tablo, görsel, formül, liste, kalın vb. varsa zengin içerik korunur, fark altında şerittir.
 */
export function isPlainHtml(html) {
  const s = String(html ?? '')
  const tags = s.match(/<\/?([a-z][a-z0-9-]*)\b[^>]*>/gi) || []
  return tags.every((tag) => /^<\/?(p|br)\b[^>]*>$/i.test(tag) && !/\bstyle=/i.test(tag))
}

const splitList = (raw) => {
  const s = String(raw ?? '').trim()
  if (!s) return []
  if (s.startsWith('[')) {
    try {
      const v = JSON.parse(s)
      if (Array.isArray(v)) return v.map((x) => String(x))
    } catch {
      /* düz metin */
    }
  }
  return s
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean)
}
const parseJson = (raw) => {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  if (!/^[[{"]|^(true|false|null|-?\d)/.test(s)) return s
  try {
    return JSON.parse(s)
  } catch {
    return s
  }
}

/**
 * Değişiklik değerlerinin okunur karşılığı: bileşen kimliği -> ürün kalemi adı, belge kimlikleri ->
 * kodlar, doğrulama yöntemleri -> etiketler, öznitelikler -> tanım etiketi ve biçimli değer.
 * deps: { components, documents, attributeDefs, methodLabel(key), verificationLabel(key),
 *         dateText(iso), t }
 */
export function makeFieldText({
  components = [],
  documents = [],
  attributeDefs = [],
  methodLabel = (k) => k,
  verificationLabel = (k) => k,
  dateText = (v) => v,
  t = (k) => k,
} = {}) {
  const comp = new Map((components || []).map((c) => [c.id, c]))
  const docs = new Map()
  for (const d of documents || []) {
    docs.set(d.id, d)
    if (d.code) docs.set(d.code, d)
  }
  const defs = new Map((attributeDefs || []).map((d) => [d.key, d]))
  const attrValue = (def, v) => {
    if (v === null || v === undefined || v === '') return ''
    if (Array.isArray(v)) return v.map((x) => attrValue(def, x)).join(', ')
    if (typeof v === 'boolean' || def?.dataType === 'boolean')
      return v === true || v === 'true' ? t('bd.value.yes') : t('bd.value.no')
    if (def?.dataType === 'date') return dateText(String(v))
    if (typeof v === 'object') return JSON.stringify(v)
    return String(v)
  }
  const label = (field, fallback) => {
    if (field?.startsWith('attributes.')) {
      const key = field.slice(11)
      return defs.get(key)?.label || fallback || key
    }
    return fallback
  }
  const value = (field, raw) => {
    if (raw === null || raw === undefined || raw === '') return raw
    if (field === 'componentId') {
      const c = comp.get(String(raw).trim())
      return c ? [c.code, c.name].filter(Boolean).join(' ') || raw : raw
    }
    if (field === 'relatedDocuments')
      return splitList(raw)
        .map((id) => {
          const d = docs.get(id)
          return d ? d.documentNumber || d.code || id : id
        })
        .join(', ')
    if (field === 'verificationMethod') return verificationLabel(String(raw).trim()) || raw
    if (field === 'plannedVerificationMethod')
      return splitList(raw)
        .map((k) => methodLabel(k) || k)
        .join(', ')
    if (field?.startsWith('attributes.'))
      return attrValue(defs.get(field.slice(11)), parseJson(raw))
    if (field === 'attributes') {
      const v = parseJson(raw)
      if (!v || typeof v !== 'object' || Array.isArray(v)) return attrValue(null, v)
      return Object.entries(v)
        .map(([k, x]) => `${defs.get(k)?.label || k}: ${attrValue(defs.get(k), x)}`)
        .join('; ')
    }
    return raw
  }
  return { label, value }
}

/** Girdileri kişiye göre (en çok değişikliği olan önce) ya da zamana göre (yeniden eskiye) dizer. */
export function groupEntries(entries, by = 'author') {
  const byTime = [...entries].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
  if (by === 'time') return [{ key: 'all', name: null, items: byTime }]
  const groups = new Map()
  for (const e of byTime) {
    const k = e.authorId || e.authorName || '?'
    if (!groups.has(k))
      groups.set(k, { key: k, userId: e.authorId, name: e.authorName, color: e.color, items: [] })
    groups.get(k).items.push(e)
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length)
}
