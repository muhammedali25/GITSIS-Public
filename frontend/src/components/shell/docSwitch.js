// ============================================================================
//  docSwitch.js — Belge değiştirici (2b-3, Y-8): çok belgeli projede her belgenin ayrı sekmesi yerine
//  aranabilir, belge tipine göre gruplu bir liste + son açılanlar. Saf yardımcılar (test edilir).
// ============================================================================
import { isDedicatedType } from '../../utils/docTypeFeatures.js'
import { foldLoose } from '../../utils/search.js'

export const DOC_TAB_ID = 'spec-doc:'
/** Sekme olarak sabitlenen en çok belge (etkin belge dahil). Bundan azsa tüm belgeler sekmedir. */
export const PIN_MAX = 4

export const isDocItem = (it) => String(it?.id || '').startsWith(DOC_TAB_ID)
export const docIdOf = (it) => String(it.id).slice(DOC_TAB_ID.length)

/**
 * Sabit sekmeler: etkin belge + son açılanlar (en yeni önce), toplam PIN_MAX.
 * Belge sayısı PIN_MAX'i aşmıyorsa hepsi sekmedir ve değiştirici gerekmez.
 */
export function pinnedDocs(docItems, activeId, recentIds = []) {
  if (docItems.length <= PIN_MAX) return { pinned: docItems, needsSwitcher: false }
  const byId = new Map(docItems.map((d) => [docIdOf(d), d]))
  const order = [activeId, ...recentIds].filter(
    (id, i, a) => id && byId.has(id) && a.indexOf(id) === i,
  )
  const pinned = order.slice(0, PIN_MAX).map((id) => byId.get(id))
  // Etkin belge ilk sırada kalmasın: belge listesindeki doğal sıraya göre göster.
  const rank = new Map(docItems.map((d, i) => [d.id, i]))
  pinned.sort((a, b) => rank.get(a.id) - rank.get(b.id))
  return { pinned, needsSwitcher: true }
}

/**
 * Değiştirici grupları: "Son açılanlar" (varsa) + belge tipine göre gruplar; sorgu kod ve başlıkta aranır
 * (Türkçe i/ı/İ/I duyarsız). Boş gruplar atılır.
 */
export function groupDocItems(
  docItems,
  { query = '', typeNames = {}, recentIds = [], favoriteIds = [] } = {},
) {
  const q = foldLoose(String(query).trim())
  const match = (d) => !q || foldLoose(`${d.label} ${d.title || ''}`).includes(q)
  const list = docItems.filter(match)
  const groups = []
  // Sık kullanılanlar (madde 23): sorguyla da süzülür, her zaman en üstte.
  const favs = favoriteIds.map((id) => list.find((d) => docIdOf(d) === id)).filter(Boolean)
  if (favs.length) groups.push({ id: 'favorites', name: null, items: favs })
  const recent = recentIds
    .map((id) => list.find((d) => docIdOf(d) === id))
    .filter(Boolean)
    .slice(0, 5)
  if (recent.length && !q) groups.push({ id: 'recent', name: null, items: recent })
  const byType = new Map()
  for (const d of list) {
    // Dokümana özel türün adı dokümanın adıdır, grup başlığı olmaz.
    const k = isDedicatedType(d.type) ? '' : d.typeKey || ''
    if (!byType.has(k)) byType.set(k, [])
    byType.get(k).push(d)
  }
  for (const [k, items] of byType)
    groups.push({ id: `type:${k}`, name: typeNames[k] || k || null, items })
  return groups
}
