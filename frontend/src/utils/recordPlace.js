// ============================================================================
//  recordPlace.js — "Kayıt belgesinde açılır" kuralı (görev tanımı 26 §13 madde 2).
//  Gereksinim ve test yalnız belgelerin içinde yaşar: bir kayda götüren uygulama içi her bağlantı
//  (bildirim, arama, komut paleti, görev kutusu, pano) eskiden tipe göre tablo sayfasına
//  (`req-…` / `test-…` + `?item=`) giderdi. Kabuk (App.jsx `navigate`) bu hedefleri burada belgeye
//  çevirir: `spec-document?doc=<belge>&item=<kayıt>`. Belgeye yerleşmemiş gereksinim belge zinciri
//  sayfasındaki "Belgesiz maddeler" bölümüne gider (`spec-documents?unfiled=<kayıt>`).
//  Yerleşim bilgisi sunucunun tek kayıt ucundan (`documentPlacement`) okunur; okunamayan / belgesiz
//  test eski hedefinde açılır (çıkmaz yol olmasın). Elle yazılan tablo adresi çevrilmez.
//  Saf fonksiyonlar; ağ çağrısı `fetchRecord` ile dışarıdan verilir.
// ============================================================================
import { REQ_PAGES, TEST_PAGES } from './constants.js'
import { COMPONENT_PAGE_KEY } from './componentNav.js'

/** Tablo sayfası anahtarı -> kayıt türü ('requirement' | 'testcase'); tablo sayfası değilse null. */
export function recordKindOfPage(pageKey) {
  if (REQ_PAGES[pageKey] || pageKey === COMPONENT_PAGE_KEY) return 'requirement'
  if (TEST_PAGES[pageKey]) return 'testcase'
  return null
}

// Belge sayfasının da anladığı, hedefte korunacak sorgu parametreleri.
const KEEP = ['thread', 'proposal']

/**
 * Tablo sayfasına giden hedefi çözümler.
 * @returns null (tablo sayfası değil / oluşturma niyeti: dokunma) |
 *          { kind, itemId: string|null, docId: string|null, keep: URLSearchParams }
 */
export function legacyRecordTarget(pageKey, search = '') {
  const kind = recordKindOfPage(pageKey)
  if (!kind) return null
  const q = new URLSearchParams(search || '')
  if (q.has('new')) return null
  const keep = new URLSearchParams()
  for (const k of KEEP) if (q.get(k)) keep.set(k, q.get(k))
  if (kind === 'testcase' && q.get('item') && q.get('run')) keep.set('run', q.get('run'))
  return { kind, itemId: q.get('item') || null, docId: q.get('doc') || null, keep }
}

/** Kayıt içermeyen tablo hedefi: belge biliniyorsa belge, değilse belge zinciri. */
export function listLocation(target) {
  if (target.docId)
    return { page: 'spec-document', search: `doc=${encodeURIComponent(target.docId)}` }
  return { page: 'spec-documents', search: '' }
}

/**
 * Kaydın yeri: yerleşimi varsa belgesi; yoksa gereksinim için "Belgesiz maddeler".
 * Belgesiz test için null döner (çağıran eski hedefte açar).
 */
export function documentLocation(target, placement) {
  if (placement?.documentId) {
    const q = new URLSearchParams()
    q.set('doc', placement.documentId)
    q.set('item', target.itemId)
    for (const [k, v] of target.keep || []) q.set(k, v)
    return { page: 'spec-document', search: q.toString() }
  }
  if (target.kind === 'requirement')
    return { page: 'spec-documents', search: `unfiled=${encodeURIComponent(target.itemId)}` }
  return null
}

/**
 * Doküman ekranında açılmak istenen kaydın kendi dokümanı: adresin sorgu parçası. Kayıt açık
 * dokümandaysa, dokümana yerleşmemişse ya da okunamıyorsa null (çağıran kaydı yerinde gösterir).
 * `back`: dönülecek yer (linkWorkbench backParamOf).
 */
export async function otherDocumentSearch({ kind, itemId, docId, back = '' }, fetchRecord) {
  try {
    const placement = (await fetchRecord(kind, itemId))?.documentPlacement
    if (!placement?.documentId || placement.documentId === docId) return null
    const keep = back ? [['back', back]] : []
    return documentLocation({ kind, itemId, keep }, placement).search
  } catch {
    return null
  }
}

/**
 * Tablo hedefini belge hedefine çevirir. Çevrilecek bir şey yoksa ya da kayıt okunamıyorsa null
 * (çağıran özgün hedefe gider).
 * @param fetchRecord (kind, id) => Promise<{ documentPlacement } | null>
 */
export async function resolveDocumentTarget(pageKey, search, fetchRecord) {
  const target = legacyRecordTarget(pageKey, search)
  if (!target) return null
  if (!target.itemId) return listLocation(target)
  try {
    const row = await fetchRecord(target.kind, target.itemId)
    if (!row) return null
    return documentLocation(target, row.documentPlacement || null)
  } catch {
    return null
  }
}
