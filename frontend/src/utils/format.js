// ============================================================================
//  format.js  —  Kucuk bicimlendirme yardimcilari.
// ============================================================================

import { getUiLang } from './uiLang.js'

const dateLocale = () => (getUiLang() === 'en' ? 'en-GB' : 'tr-TR')

// Ekranda İngilizce tarih "Dec 26, 2026", saatle "Dec 26, 2026, 22:11"; Türkçe "26.12.2026 22:11".
const screenDate = () =>
  getUiLang() === 'en'
    ? ['en-US', { day: 'numeric', month: 'short', year: 'numeric' }]
    : ['tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }]
const screenClock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }

/** Gün metinlerinin saat dilimi. Sunucudaki localTime.js ile aynıdır. */
export const LOCAL_ZONE = 'Europe/Istanbul'
const dayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: LOCAL_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Türkiye günü, 'YYYY-MM-DD'. Dosya adı ve sunucuya giden gün metni içindir. Geçersizse boş. */
export function localDay(d = new Date()) {
  if (d === null || d === '') return ''
  const date = new Date(d)
  return Number.isFinite(date.getTime()) ? dayFormat.format(date) : ''
}

/**
 * ISO tarihi arayuz dilinde okunakli tarih-saate cevirir. `opts.timeZone` (ör. 'UTC') verilirse
 * o bölgede gösterilir (yerel saate çevrilmez).
 */
export function formatDateTime(iso, opts = {}) {
  if (!iso) return '-'
  try {
    const [locale, date] = screenDate()
    return new Date(iso).toLocaleString(locale, {
      ...date,
      ...screenClock,
      ...(opts.timeZone ? { timeZone: opts.timeZone } : {}),
    })
  } catch {
    return iso
  }
}

/** Yalnizca tarih. `opts.timeZone`: formatDateTime'daki gibi. */
export function formatDate(iso, opts = {}) {
  if (!iso) return '-'
  try {
    const [locale, date] = screenDate()
    return new Date(iso).toLocaleDateString(locale, {
      ...date,
      ...(opts.timeZone ? { timeZone: opts.timeZone } : {}),
    })
  } catch {
    return iso
  }
}

/** Dar yer için: içinde bulunulan yılın günü "26 Ara" / "Dec 26", diğer yıllar tam tarih. */
export function formatShortDate(iso, opts = {}, now = new Date()) {
  if (!iso) return '-'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  const zone = opts.timeZone ? { timeZone: opts.timeZone } : {}
  const year = (d) => d.toLocaleDateString('en-US', { year: 'numeric', ...zone })
  if (year(date) !== year(now)) return formatDate(iso, opts)
  const locale = getUiLang() === 'en' ? 'en-US' : 'tr-TR'
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...zone })
}

/** Belge çıktılarındaki (yazdırma, dışa aktarma) tarih-saat; ekran biçiminden bağımsızdır. */
export function formatDocumentDateTime(iso, opts = {}) {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString(dateLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      ...(opts.timeZone ? { timeZone: opts.timeZone } : {}),
    })
  } catch {
    return iso
  }
}

/** Belge çıktılarındaki yalnız tarih. */
export function formatDocumentDate(iso, opts = {}) {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleDateString(dateLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      ...(opts.timeZone ? { timeZone: opts.timeZone } : {}),
    })
  } catch {
    return iso
  }
}

/** Yalnizca saat (ss:dd), arayuz dilinde. */
export function formatTime(iso) {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

/** Sayi, arayuz dilinin basamak ayiraciyla (20.000 / 20,000). */
export function formatNumber(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return String(n ?? '')
  return new Intl.NumberFormat(dateLocale()).format(v)
}

/** Kisi kaydinin gorunen adi — User.name (#97/A) veya eski Ad/Soyad sekli. */
export function personnelName(p) {
  if (!p) return ''
  const full = `${p.firstName || ''} ${p.lastName || ''}`.trim()
  return p.name || full
}

/** Bir metni belirli uzunlukta keser. */
export function truncate(text, max = 90) {
  if (!text) return ''
  return text.length > max ? text.slice(0, max).trimEnd() + '…' : text
}

/** Temel HTML varliklarini (&lt; &gt; &quot; &#39; &nbsp; &amp;) cozer. */
export function decodeHtmlEntities(text) {
  if (!text) return ''
  return String(text)
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&amp;/g, '&')
}

/**
 * HTML etiketlerini soker, duz metne cevirir (zengin metin onizlemeleri icin).
 * Once etiketler sokulur, SONRA varliklar cozulur (&lt;b&gt; yazisi etiket sayilmaz).
 */
export function stripHtml(html) {
  if (!html) return ''
  // Snapshot and other text-only readers retain a diagram's accessible label.
  const text = String(html).replace(/<[^>]+>/g, (tag) => {
    if (!/^<img\s/i.test(tag) || !tag.includes(' data-gitsis-diagram="')) return ' '
    return ` [${/\salt="([^"]*)"/.exec(tag)?.[1] || '▧'}] `
  })
  return decodeHtmlEntities(text).replace(/\s+/g, ' ').trim()
}

/**
 * Duz metin <textarea> icin aciklamayi hazirlar: backend duz metni varlik
 * kacisli saklar ("P&lt;Pmax"); kullanici "P<Pmax" gormeli. Etiketli (zengin)
 * HTML icerige dokunulmaz.
 */
export function descriptionForTextarea(value) {
  if (!value) return ''
  const s = String(value)
  return /<\/?[a-z][^>]*>/i.test(s) ? s : decodeHtmlEntities(s)
}

// Baslik yoksa aciklamadan turetilen etiketin ust siniri — normal baslik
// aliskanligindan (~30-50 karakter) belirgin sekilde daha genis: baslik
// olmayan bir kaydin TEK gorunur bilgisi bu oldugu icin listelerde/agacta
// fazladan kesilmemesi onemli.
const FALLBACK_LABEL_MAX = 220

/**
 * Baslik ARTIK ZORUNLU DEGIL (Requirement/TestCase.title bos olabilir).
 * Bir satirin goruntulenecek etiketini TEK YERDEN belirler:
 *   1) baslik varsa o (isFallback:false),
 *   2) yoksa aciklamadan (HTML'den arindirilmis, kesilmis) turetilmis metin
 *      (isFallback:true — cagiran taraf bunu KALIN + ORTALANMIS gostermeli),
 *   3) o da yoksa sozluk terimi (`term`) ya da text_id (isFallback:false).
 * Import/olusturma akislarinin ARTIK baslik UYDURMAMASI (bkz. reqifParser.js)
 * bu fonksiyonu UI'daki TEK "baslik yoksa ne gosterilir" karar noktasi yapar.
 */
export function getDisplayLabel(row, { max = FALLBACK_LABEL_MAX } = {}) {
  const title = String(row?.title || '').trim()
  if (title) return { text: title, isFallback: false }
  const plain = stripHtml(row?.description || '')
  if (plain) return { text: truncate(plain, max), isFallback: true }
  if (row?.term) return { text: row.term, isFallback: false }
  return { text: row?.text_id || '', isFallback: false }
}

/** Kod yanında gösterilen kayıt adı: başlık, yoksa metinden türetilen etiket, o da yoksa boş. */
export function recordLabel(row) {
  return getDisplayLabel({ title: row?.title, description: row?.description }).text
}

/** Seçici aramasının kod dışındaki alanı: başlık, yoksa metnin TAMAMI (kesilmemiş). */
export function recordSearchText(row) {
  return String(row?.title || '').trim() || stripHtml(row?.description || '')
}

/**
 * "5 dk önce", "2 sa önce" gibi göreli zaman. Yalnız son 24 saat için kullanılır;
 * daha eskisi tam tarih-saat olarak yazılır.
 */
export function formatRelativeTime(iso, now = Date.now()) {
  if (!iso) return '-'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return String(iso)
  const sec = Math.round((now - t) / 1000)
  if (sec < 0) return formatDateTime(iso) // gelecek tarih: goreli ifade sasirtir
  const en = getUiLang() === 'en'
  if (sec < 60) return en ? 'just now' : 'az önce'
  const min = Math.floor(sec / 60)
  if (min < 60) return en ? `${min} min ago` : `${min} dk önce`
  const hour = Math.floor(min / 60)
  if (hour < 24) return en ? `${hour} h ago` : `${hour} sa önce`
  return formatDateTime(iso)
}

/**
 * Sayfali liste yaniti -> { data, nextCursor, total }. Eski sunucu duz dizi
 * donerse tek sayfa sayilir (nextCursor null).
 */
export function normalizePage(res) {
  if (Array.isArray(res)) return { data: res, nextCursor: null, total: res.length }
  return {
    data: Array.isArray(res?.data) ? res.data : [],
    nextCursor: res?.nextCursor || null,
    total: typeof res?.total === 'number' ? res.total : null,
  }
}

const UUID_G = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

// Kayıt cümlelerindeki işlem kimliği: "[ice alma 1c5f…]", "toplu oluşturma [1c5f…]", "[<uuid>]".
const OPERATION_ID_G =
  /\s*\[(?:i[cç]e alma [0-9a-f-]{8,36}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]|(?<=toplu oluşturma|türetme|Türetildi)\s*\[[0-9a-f]{8}\]/gi

/** Kayıt cümlesindeki işlem kimliği okuyana bir şey söylemez, ekranda yazılmaz. */
export const withoutOperationIds = (text) =>
  typeof text === 'string' ? text.replace(OPERATION_ID_G, '') : text

/**
 * Metindeki ham UUID'leri `labels` (id -> ad/kod) haritasiyla okunur hale
 * getirir; cozulemeyenler 8 haneye kisaltilir (UI-05 / UI-21).
 */
export function humanizeIds(text, labels) {
  if (typeof text !== 'string' || !text) return text
  return text.replace(UUID_G, (id) => labels?.get?.(id) || `${id.slice(0, 8)}…`)
}
