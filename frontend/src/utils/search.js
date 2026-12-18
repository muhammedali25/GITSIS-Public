// ============================================================================
//  search.js  —  Ortak arama yardimcilari (Turkce i/ı/İ/I uyumlu, HTML'siz).
// ============================================================================
import { stripHtml } from './format.js'

/**
 * Arama karsilastirmasi icin metni sadelestirir.
 *
 * Turkce'de nokta_li/noktasiz "i" tuzaktir: `'SICAKLIK'.toLocaleLowerCase('tr')`
 * noktasiz "sıcaklık" uretir ve ASCII "sicaklik" ile eslesmez; tersine
 * `'İZLEME'.toLowerCase()` birlesik nokta birakir. Kullanici hangi "i"yi
 * yazarsa yazsin aradigini bulabilsin diye dort bicim (I / İ / ı / i) tek
 * harfe indirgenir, sonra dilden bagimsiz kucultme yapilir.
 */
export function foldForSearch(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/[İIı]/g, 'i')
    .toLowerCase()
}

/** HTML etiketlerinden (zengin metin aciklamasi) arindirilip sadelestirilmis metin. */
export function foldPlain(html) {
  return foldForSearch(stripHtml(html))
}

/** `fields` (HTML olabilir) arasinda `query` gecer mi? Bos sorgu her seyle eslesir. */
export function searchMatches(query, ...fields) {
  const needle = foldForSearch(String(query ?? '').trim())
  if (!needle) return true
  return foldPlain(fields.map((f) => f ?? '').join(' ')).includes(needle)
}

/**
 * 2b-3 (Y-3): tabloların arama kutusu yalnız kod/başlık/açıklamaya değil, öznitelik değerlerine,
 * test ön koşullarına ve adımlarına da bakar (yüklü veri üzerinde, istemci tarafı).
 */
export function rowSearchFields(row) {
  const out = [row?.text_id, row?.title, row?.description]
  const attrs = row?.attributes
  if (attrs && typeof attrs === 'object')
    for (const v of Object.values(attrs))
      out.push(
        typeof v === 'string' || typeof v === 'number' ? v : Array.isArray(v) ? v.join(' ') : '',
      )
  if (row?.preconditions) out.push(row.preconditions)
  if (Array.isArray(row?.steps)) for (const st of row.steps) out.push(st?.action, st?.expected)
  return out
}

const LOOSE_FROM = 'çğöşüâîûÇĞÖŞÜÂÎÛ'
const LOOSE_TO = 'cgosuaiucgosuaiu'
/**
 * foldForSearch + Türkçe aksan duyarsızlığı (ç→c, ğ→g, ö→o, ş→s, ü→u, â→a…): sunucu tam metin aramasıyla
 * aynı kural (backend/src/search.js `fold`). Yeni arama yüzeyleri (belge değiştirici) bunu kullanır; tablo
 * süzgeci eski davranışı korur.
 */
export function foldLoose(text) {
  let out = ''
  for (const ch of foldForSearch(text)) {
    const i = LOOSE_FROM.indexOf(ch)
    out += i >= 0 ? LOOSE_TO[i] : ch
  }
  return out
}
