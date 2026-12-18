import { RESULT_TYPES, resultLink, impactLinkOf } from '../../utils/searchUtils.js'
import { docIdOf, isDocItem } from './docSwitch.js'
import { bestScore, containsWords, fold } from './fuzzy.js'

const PER_GROUP = 6
const PER_GROUP_FILTERED = 8
const SERVER_PER_TYPE = 4

export function paletteQuery(query, filter = 'all') {
  const raw = String(query || '').trimStart()
  const prefix = raw[0] === '>' || raw[0] === '#' ? raw[0] : ''
  const mode = prefix === '>' ? 'actions' : prefix === '#' ? 'records' : filter
  return { mode, text: raw.slice(prefix.length).trim(), prefix }
}

// Görünen metni, kullanıcı başlıklarını ve sunucu sorgusunu değiştirmeden eski adı da ara.
function variants(text) {
  const q = fold(text)
  // Eski ve yeni adın çekimli biçimlerini de ara (belgeler, dokümanlar, belgesi).
  const root =
    /\b(belge|dokuman)(?:ler|lar|leri|lari|lerine|larina|lerini|larini|lerde|larda|nin|in|ye|a|yi|i|si|de|da|den|dan|miz|imiz)?\b/g
  const originalStem = q.replace(root, (_, word) => word)
  const aliasStem = q.replace(root, (_, word) => (word === 'belge' ? 'dokuman' : 'belge'))
  return [...new Set([q, originalStem, aliasStem])]
}

// Sabit metin eşleşmeleri. Birleşik karakterler katlanırken özgün UTF-16 konumlarını koru.
export function matchRanges(text, query) {
  if (!text || !query) return []
  const source = String(text)
  const value = fold(source)
  const ranges = []
  for (const term of variants(query)) {
    if (!term) continue
    let at = value.indexOf(term)
    while (at !== -1) {
      ranges.push([at, at + term.length])
      at = value.indexOf(term, at + term.length)
    }
  }
  if (!ranges.length || source.length === value.length) return ranges
  const offsets = []
  let pos = 0
  for (const char of source) {
    const length = fold(char).length
    for (let i = 0; i < length; i++) offsets.push(pos)
    pos += char.length
  }
  offsets.push(source.length)
  return ranges.map(([a, b]) => [offsets[a], offsets[b]])
}

function isSpecDocument(item) {
  return (
    isDocItem(item) ||
    item.page === 'spec-document' ||
    (item.page === 'spec-documents' && new URLSearchParams(item.search).has('doc'))
  )
}

// Aynı kimliği taşıyan dosya, doküman ve doküman bölümü ayrı sonuçlardır.
export function recordKey(item) {
  if (item.fav) return `${item.fav.entityType}:${item.fav.entityId}`
  if (item.kind) return `${item.kind}:${item.recordId ?? item.id}`
  if (isDocItem(item)) return `document:${docIdOf(item)}`
  if (isSpecDocument(item))
    return `document:${new URLSearchParams(item.search).get('doc') || item.id}`
  return null
}

// Sık kullanılanlar oturum boyunca önbellekte kalabilir. Güncel proje satırı yoksa gösterme.
export function currentFavorites(favorites, pages, records) {
  if (!favorites?.length) return []
  const current = new Map(records.map((r) => [recordKey(r), r]))
  for (const page of pages) {
    if (isSpecDocument(page)) current.set(recordKey(page), page)
  }
  return favorites.flatMap((item) => {
    const row = current.get(recordKey(item))
    if (!row) return []
    return [
      {
        ...item,
        code: row.code ?? row.fav?.code,
        title: row.title ?? row.fav?.title ?? row.label,
        fav: row.fav ?? item.fav,
      },
    ]
  })
}

export function groupServerResults(items, skipKeys = new Set()) {
  const seen = new Set(skipKeys)
  const byType = new Map()
  for (const r of items || []) {
    const key = `${r.type}:${r.id}`
    if (seen.has(key) || skipKeys.has(r.id)) continue
    seen.add(key)
    if (!byType.has(r.type)) byType.set(r.type, [])
    byType.get(r.type).push(r)
  }
  return RESULT_TYPES.filter((ty) => byType.has(ty)).map((ty) => ({
    id: `srv:${ty}`,
    type: ty,
    items: byType
      .get(ty)
      .slice(0, SERVER_PER_TYPE)
      .map((r) => ({
        id: `${ty}:${r.id}`,
        code: r.code,
        title: r.title || r.snippet?.text?.slice(0, 60) || r.code,
        titleRanges: r.title ? r.titleRanges : [],
        snippet: r.snippet,
        result: r,
        link: resultLink(r),
        impact: impactLinkOf(r),
      })),
  }))
}

export function buildResults({
  query,
  filter,
  pages,
  actions,
  records,
  documents = [],
  recent = [],
  favorites = [],
  canRead = true,
}) {
  const { mode, text } = paletteQuery(query, filter)
  const terms = variants(text)
  const groups = []
  const seen = new Set()
  const limit = text ? PER_GROUP_FILTERED : PER_GROUP
  const add = (id, list, fields, max = limit) => {
    const ranked = text
      ? list
          .map((item) => {
            const values = fields(item)
            return { item, score: Math.max(...terms.map((term) => bestScore(term, values))) }
          })
          .filter(({ score }) => score >= 0)
          .sort((a, b) => b.score - a.score)
          .map(({ item }) => item)
      : list
    const items = []
    for (const item of ranked) {
      const key = recordKey(item) || `${id}:${item.id}`
      if (seen.has(key)) continue
      seen.add(key)
      const type = item.kind ?? item.fav?.entityType
      const target = item.recordId ?? item.fav?.entityId ?? item.id
      const impact = type && impactLinkOf({ type, id: target })
      items.push(impact ? { ...item, impact } : item)
      if (items.length === max) break
    }
    if (items.length) groups.push({ id, items })
  }
  const showRecords = canRead && (mode === 'all' || mode === 'records')
  const showActions = mode === 'all' || mode === 'actions'
  const documentTerms = ['doküman', 'document']
  const recordFields = (r) => [r.code, r.title]
  if (showRecords && mode === 'all') {
    add(
      'favorites',
      favorites,
      (r) =>
        r.fav?.entityType === 'document' ? [...recordFields(r), ...documentTerms] : recordFields(r),
      text ? 3 : PER_GROUP,
    )
    if (!text && recent.length) {
      // Tarayıcıda kalmış başlıkları ve artık erişilemeyen kayıtları gösterme.
      const current = new Map(records.map((r) => [recordKey(r), r]))
      const rows = recent.flatMap((entry) => {
        const row = current.get(recordKey(entry) || entry.id)
        return row ? [{ ...row, recordId: row.id, hint: entry.hint }] : []
      })
      add('recent', rows, recordFields)
    }
  }
  if (mode === 'all' || mode === 'pages') {
    add(
      'pages',
      pages.filter((p) => !isSpecDocument(p)),
      (p) => [
        p.label,
        p.hint,
        ...(p.keywords || []),
        ...(p.page === 'spec-documents' ? documentTerms : []),
      ],
      mode === 'pages' ? Infinity : limit,
    )
  }
  if (showActions) {
    add(
      'actions',
      actions.filter((a) => !a.nameOnly),
      (a) => [
        a.label,
        ...(a.keywords || []),
        ...(a.run?.page === 'spec-documents' ? documentTerms : []),
      ],
      mode === 'actions' ? Infinity : limit,
    )
  }
  if (showRecords && (text || mode === 'records')) {
    add('specDocuments', pages.filter(isSpecDocument), (d) => [
      d.label,
      ...(d.keywords || []),
      ...documentTerms,
    ])
    for (const [id, kind] of [
      ['requirements', 'requirement'],
      ['tests', 'testcase'],
      ['glossary', 'glossary'],
    ]) {
      add(
        id,
        records.filter((r) => r.kind === kind),
        recordFields,
      )
    }
    add('documents', documents, (d) => [d.label, 'dosya', 'file'])
  }
  if (showActions && text) {
    // Kapalı modüller yalnız adı aranınca ve kayıtların ardından gelir.
    const named = actions.filter(
      (a) => a.nameOnly && terms.some((q) => containsWords(q, a.nameOnly)),
    )
    add('modules', named, (a) => [a.nameOnly])
  }
  return groups
}
