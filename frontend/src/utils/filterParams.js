// ============================================================================
//  filterParams.js — Liste filtrelerinin URL sorgu parametreleriyle (de)serilestirilmesi.
//  Paylasilabilir/yenilemeye dayanikli baglantilar ve AI asistan yonlendirmesi
//  icin (FE-08): ?q=metin&type=A&type=B&field=..&status=..&assignee=..&attr.<anahtar>=..
//  Coklu secimler TEKRARLANAN parametredir (virgul degerlerin icinde olabilir).
// ============================================================================
const SIMPLE_KEYS = ['type', 'field', 'status', 'assignee']
// Adım 12 (A2): sorgu satırı metni. `?q=` çipli arama kutusuna AİT olduğu için ayrı ad (`?query=`) kullanılır.
const QUERY_KEY = 'query'
const ATTR_PREFIX = 'attr.'

const asList = (v) =>
  (Array.isArray(v) ? v : v === '' || v == null ? [] : [v]).filter((x) => x !== '' && x != null)

/** Filtre nesnesi -> [anahtar, deger] ciftleri (bos olcutler yazilmaz). */
export function filtersToEntries(filters) {
  const out = []
  if (filters?.q && String(filters.q).trim()) out.push(['q', String(filters.q)])
  if (filters?.query && String(filters.query).trim()) out.push([QUERY_KEY, String(filters.query)])
  for (const k of SIMPLE_KEYS) for (const v of asList(filters?.[k])) out.push([k, String(v)])
  for (const [key, value] of Object.entries(filters?.attrs || {}))
    for (const v of asList(value)) out.push([ATTR_PREFIX + key, String(v)])
  return out
}

/** Kararli (karsilastirilabilir) dizge. */
export function serializeFilters(filters) {
  return JSON.stringify(filtersToEntries(filters))
}

/** URLSearchParams'tan yalniz filtre parametrelerini okur; hic yoksa null. */
export function paramsToFilters(params) {
  const entries = []
  const filters = { q: '', type: '', field: '', status: '', assignee: '', attrs: {} }
  let any = false
  if (params.get(QUERY_KEY)) {
    filters.query = params.get(QUERY_KEY)
    any = true
  }
  for (const k of ['q', ...SIMPLE_KEYS]) {
    const all = params.getAll(k)
    if (!all.length) continue
    any = true
    entries.push(k)
    // Tek deger: dize; birden cok: dizi (FilterBar ikisini de kabul eder).
    if (k === 'q') filters.q = all[0]
    else filters[k] = all.length === 1 ? all[0] : all
  }
  for (const k of new Set(params.keys())) {
    if (!k.startsWith(ATTR_PREFIX)) continue
    const all = params.getAll(k)
    any = true
    filters.attrs[k.slice(ATTR_PREFIX.length)] = all.length === 1 ? all[0] : all
  }
  return any ? filters : null
}

/** `search` dizgesine filtreleri yazar (digerlerine — ?item gibi — dokunmaz). */
export function applyFiltersToParams(params, filters) {
  const next = new URLSearchParams(params)
  for (const k of [...next.keys()]) {
    if (k === 'q' || k === QUERY_KEY || SIMPLE_KEYS.includes(k) || k.startsWith(ATTR_PREFIX))
      next.delete(k)
  }
  for (const [k, v] of filtersToEntries(filters)) next.append(k, v)
  return next
}
