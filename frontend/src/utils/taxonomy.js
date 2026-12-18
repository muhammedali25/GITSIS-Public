// ============================================================================
//  taxonomy.js — Sunucu taksonomisi (GET /api/taxonomy): bağ türlerinin görünen
//  adları. Saklanan değer değişmez ('Assigned To'); görünen ad sunucudaki TEK
//  kaynaktan gelir (linkTypeLabels: { Satisfies: { tr, en }, ... }). Alınamazsa
//  (ağ yok / yetki) yerel i18n karşılıkları kullanılır — arayüz hiç boş kalmaz.
//  Yanıtın tamamı da oturum boyunca tutulur (`taxonomyData`): planlanan yöntem listesi
//  (components/spec/useSpecResources.js) aynı kopyayı okur, ikinci bir istek açmaz.
// ============================================================================
import { get } from '../services/apiClient.js'
import { cachedRead } from './readCache.js'

let labels = null
let data = null
let inflight = null

/** Testler ve yükleyici için: etiketleri doğrudan yerleştir. */
export function setTaxonomy(next) {
  data = next && typeof next === 'object' ? next : null
  labels =
    next?.linkTypeLabels && typeof next.linkTypeLabels === 'object' ? next.linkTypeLabels : null
}

export function resetTaxonomy() {
  labels = null
  data = null
  inflight = null
}

/** Yüklenmiş taksonomi yanıtı (yoksa null). */
export function taxonomyData() {
  return data
}

/** Sunucudaki görünen ad ('tr' | 'en'); yoksa null. */
export function serverLinkLabel(value, lang) {
  const l = labels?.[value]
  const out = l?.[lang === 'en' ? 'en' : 'tr']
  return typeof out === 'string' && out ? out : null
}

/** Oturumda bir kez yükler (başarısızlık sessizdir; yerel etiketlere düşülür). */
export function loadTaxonomy() {
  if (labels) return Promise.resolve(labels)
  if (!inflight)
    // Aynı anda başka bir okuyucu (planlanan yöntemler) isterse tek istek paylaşılır.
    inflight = cachedRead('/taxonomy', null, () => get('/taxonomy'))
      .then((res) => {
        setTaxonomy(res)
        return labels
      })
      .catch(() => null)
      .finally(() => {
        inflight = null
      })
  return inflight
}
