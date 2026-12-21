// ============================================================================
//  assistantService.js  —  Yerel AI Asistan Niyet (Intent) Motoru.
//  İnternete çıkmaz; kelime eşleştirme + regex tabanlı çalışır.
//
//  v2 — AKILLI ASISTAN: artik yalnizca sayfa yonlendirmesi yapmaz; canli
//  uygulamanin "yoneticisi" gibi davranir:
//    * FILTRELEME : dogal dil -> Gereksinimler sayfasinda otomatik filtre.
//        Orn. "DAL A olanlari listele", "Onceligi High olan yazilim
//             gereksinimlerini goster", "Testi eksik sistem gereksinimleri".
//    * AKSIYON    : tek bir gereksinim uzerinde islem.
//        Orn. "REQ-SW-001 onceligini Low yap", "REQ-SYS-002 durumunu incele".
//
//  Bu modul SAF'tir (veriye erismez): yalnizca mesaji ayristirip yapilandirilmis
//  bir niyet nesnesi dondurur. Niyeti CALISTIRMAK (filtre uygula / servis cagir)
//  AIAssistant bileseninin gorevidir; boylece veri katmani soyutlamasi korunur.
// ============================================================================
import { REQ_TYPE, TEST_TYPE, PRIORITY, STATUS, DAL, CATEGORY } from '../utils/constants.js'

// --- Sayfa yonlendirme niyetleri --------------------------------------------
const NAV_INTENTS = [
  {
    patterns: [
      /dashboard|ana\s*ekran|gosterge|gösterge|panel|anasayfa|ana\s*sayfa|başlangıç|baslangic|eve\s*git|home/i,
    ],
    target: 'dashboard',
    emoji: '🏠',
    replyKey: 'asst.nav.dashboard',
  },
  {
    patterns: [/gereksinim|requirement|req[\s-]|liste|ekle.*gereksinim|yeni.*gereksinim/i],
    target: 'requirements',
    emoji: '📋',
    replyKey: 'asst.nav.requirements',
  },
  {
    patterns: [
      /izlenebilirlik|traceability|matris|matrix|bağlantı|baglanti|link|satisfies|verifies/i,
    ],
    target: 'traceability',
    emoji: '🔗',
    replyKey: 'asst.nav.traceability',
  },
  {
    patterns: [/kapsam|coverage|rapor|report|do[\s-]?178|test.*kapsam|kapsam.*disi/i],
    target: 'coverage',
    emoji: '🛡️',
    replyKey: 'asst.nav.coverage',
  },
  {
    patterns: [
      /belge|doküman|dokuman|document|analiz|yükle|yukle|içe\s*aktar|ice\s*aktar|pdf|metin.*oku|yapay\s*zeka.*belge/i,
    ],
    target: 'documents',
    emoji: '✨',
    replyKey: 'asst.nav.documents',
  },
  {
    patterns: [/audit|denetim|değişiklik|degisiklik|tarihce|tarihçe|log|history|geçmiş|gecmis/i],
    target: 'audit',
    emoji: '📜',
    replyKey: 'asst.nav.audit',
  },
]

const HELP_PATTERNS = /yardım|yardim|help|ne\s*yapabilir|neler|komut|sayfalar|nereye/i
const GREETING_PATTERNS = /^(merhaba|selam|hey|hi|hello|naber|nasılsın|nasilsin)\b/i

// Oneri dugmeleri: etiket i18n anahtaridir (asst.sug.*); TIKLAYINCA gonderilen metin
// etiketin cevrilmis halidir ve her iki dilde de asagidaki desenlerle taninir.
const SUGGESTIONS = [
  { labelKey: 'asst.sug.requirements', emoji: '📋' },
  { labelKey: 'asst.sug.coverage', emoji: '🛡️' },
  { labelKey: 'asst.sug.traceability', emoji: '🔗' },
  { labelKey: 'asst.sug.documents', emoji: '✨' },
  { labelKey: 'asst.sug.audit', emoji: '📜' },
]

// Akilli komut ornekleri (Welcome kartinda gosterilir; tiklayinca calisir).
const SMART_EXAMPLES = [
  'DAL A olanları listele',
  'Önceliği Yüksek olan yazılım gereksinimleri',
  'Testi eksik sistem gereksinimlerini getir',
  'REQ-SW-001 önceliğini Düşük yap',
  'REQ-SYS-002 durumunu incele',
]

// ---------------------------------------------------------------------------
//  Varlik (entity) ayristiricilar.
// ---------------------------------------------------------------------------
const DAL_MAP = { a: DAL.A, b: DAL.B, c: DAL.C, d: DAL.D, e: DAL.E }

const PRIORITY_MAP = [
  { re: /(high|yüksek|yuksek|kritik)/i, val: PRIORITY.HIGH },
  { re: /(medium|orta)/i, val: PRIORITY.MEDIUM },
  { re: /(low|düşük|dusuk)/i, val: PRIORITY.LOW },
]

const TYPE_MAP = [
  { re: /\b(test|tests|testler|testleri|tc)\b/i, val: TEST_TYPE.GENERIC },
  { re: /\b(gereksinim|gereksinimler|gereksinimleri|requirements?)\b/i, val: REQ_TYPE.GENERIC },
]

const STATUS_MAP = [
  { re: /(approved|onayl|onaylanm)/i, val: STATUS.APPROVED },
  { re: /(rejected|redded|reddedil|\bred\b)/i, val: STATUS.REJECTED },
  { re: /(in.?review|incelemede|beklemede|review|incele\s*durum)/i, val: STATUS.IN_REVIEW },
  { re: /(draft|taslak)/i, val: STATUS.DRAFT },
]

const CATEGORY_MAP = [
  { re: /(arayüz|arayuz|hmi)/i, val: CATEGORY.HMI },
  { re: /(yazılım|yazilim|kontrol)/i, val: CATEGORY.SOFTWARE },
  { re: /(donanım|donanim)/i, val: CATEGORY.HARDWARE },
  { re: /(veritaban|database)/i, val: CATEGORY.DATABASE },
  { re: /(sunucu|altyapı|altyapi|server)/i, val: CATEGORY.SERVER },
  { re: /(haberleşme|haberlesme|comms|iletişim|iletisim)/i, val: CATEGORY.COMMS },
  { re: /(güvenlik|guvenlik|emniyet|safety)/i, val: CATEGORY.SAFETY },
  { re: /(performans|performance)/i, val: CATEGORY.PERFORMANCE },
  { re: /(genel|general)/i, val: CATEGORY.GENERAL },
]

// Gercek text_id bicimi: <onek...>-<TIP>-<NNN> (orn. PRJ-REQ-USR-001, REQ-SW-001).
// En az uc parca, son parca rakam; Unicode harf/rakam (Turkce İ/Ş/Ğ...) kabul edilir.
export const TEXT_ID_RE =
  /(?<![\p{L}\p{N}-])[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+-\d{1,6}(?![\p{L}\p{N}-])/iu

/** Karsilastirma icin text_id normalizasyonu: buyuk harf + Turkce İ/ı -> I. */
export const normalizeTextId = (s) =>
  String(s || '')
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'I')
    .toUpperCase()
const UNCOVERED_RE =
  /(test.{0,8}eksik|kapsam.?d[ıi]ş|test edilm|doğrulanma|dogrulanma|tc yok|test yok|verifies yok|eksik test|missing test|no test|untested|uncovered)/i

function matchFirst(map, text) {
  for (const m of map) if (m.re.test(text)) return m.val
  return null
}

// DAL seviyesini serbest ifadelerden yakalar:
//   "DAL B", "dal b", "B seviyesi", "seviye b", "level c" ...
function parseDal(text) {
  const m =
    text.match(/\bdal\s*([a-e])\b/i) ||
    text.match(/\b([a-e])\s*seviye/i) ||
    text.match(/\bseviye\w*\s*([a-e])\b/i) ||
    text.match(/\blevel\s*([a-e])\b/i)
  return m ? DAL_MAP[m[1].toLowerCase()] : null
}

function parseFilters(text) {
  const filters = {}
  const type = matchFirst(TYPE_MAP, text)
  if (type) filters.type = type
  const priority = matchFirst(PRIORITY_MAP, text)
  if (priority) filters.priority = priority
  const status = matchFirst(STATUS_MAP, text)
  if (status) filters.status = status
  const category = matchFirst(CATEGORY_MAP, text)
  if (category) filters.category = category
  const dal = parseDal(text)
  if (dal) filters.dal_level = dal
  if (UNCOVERED_RE.test(text)) {
    // "Test yok" sorgusu test listesini değil, doğrulanmayan gereksinimleri arar.
    filters.type = REQ_TYPE.GENERIC
    filters.uncovered = true
  }
  return filters
}

// Aksiyon (deger atama) fiilleri.
const SET_VERB_RE =
  /(yap|ayarla|değiştir|degistir|güncelle|guncelle|olsun|olarak ayarla|set et|ata|\bset\b|\bchange\b|\bmake\b)/i
// Inceleme fiilleri.
const INSPECT_RE =
  /(incele|durumunu|detay|analiz et|göster|goster|nedir|kapsam.?ı|durum.?u|inspect|status|details?)/i

// Hangi alanin guncellenecegini ve hedef degeri ayristirir.
function parseUpdate(text) {
  // "öncelik" sozcugu cekimlenince yumusayabilir (öncelik -> önceliğini);
  // bu yuzden "önceli/onceli" kokunu yakalamak yeterli.
  if (/(önceli|onceli|priority)/i.test(text)) {
    const val = matchFirst(PRIORITY_MAP, text)
    if (val) return { field: 'priority', value: val, fieldKey: 'asst.field.priority' }
  }
  if (/(\bdal\b|seviye|kritiklik|assurance)/i.test(text)) {
    // "DAL A", "A seviyesi", "seviyesini A yap" gibi varyantlari yakala:
    // "dal" ve "seviye..." sozcuklerini temizleyip ilk tek harfli A-E'yi al.
    const cleaned = text.replace(/\bdal\b/gi, ' ').replace(/seviye\w*/gi, ' ')
    const dalMatch = text.match(/\bdal\s*([a-e])\b/i) || cleaned.match(/\b([a-e])\b/i)
    if (dalMatch)
      return {
        field: 'dal_level',
        value: DAL_MAP[dalMatch[1].toLowerCase()],
        fieldKey: 'asst.field.dal',
      }
  }
  if (/(kategori|alan|domain|disiplin)/i.test(text)) {
    const val = matchFirst(CATEGORY_MAP, text)
    if (val) return { field: 'category', value: val, fieldKey: 'asst.field.category' }
  }
  return null
}

/**
 * Kullanıcı mesajını analiz eder, yapilandirilmis niyet nesnesi dondurur.
 *
 * Donen niyet tipleri:
 *   { type:'greeting'|'help'|'unknown', replyKey, suggestions? }  (replyKey = i18n anahtari; AIAssistant t() ile cevirir)
 *   { type:'navigate', target, replyKey, emoji }
 *   { type:'filter',   target:'requirements', filters:{...}, replyKey }
 *   { type:'action', op:'update', textId, field, value, fieldKey }
 *   { type:'action', op:'inspect', textId }
 *
 * Not: 'action' ve kismen 'filter' niyetlerinin SON yaniti, gercek veriyle
 * AIAssistant bileseninde olusturulur (bu modul veriye erismez).
 */
export function detectIntent(text) {
  const t = (text || '').trim()
  if (!t) return null
  // /i bayragi 'İ' (noktali buyuk i) ile 'i' esitlemez: desen eslemesi icin duzlestirilmis kopya.
  // text_id tanima orijinal metinle yapilir (Unicode harf sinifi, 'TİD' korunur).
  const n = t.replace(/İ/g, 'i')

  // 1) Selamlama
  if (GREETING_PATTERNS.test(n)) {
    return {
      type: 'greeting',
      replyKey: 'asst.greeting',
      suggestions: true,
    }
  }

  // 2) Tek gereksinim uzerinde AKSIYON (text_id iceriyorsa)
  const idMatch = t.match(TEXT_ID_RE)
  if (idMatch) {
    const textId = idMatch[0]
    const update = parseUpdate(n)
    // Once "deger atama" mi? (set fiili + ayristirilabilir alan)
    if (update && SET_VERB_RE.test(n)) {
      return { type: 'action', op: 'update', textId, ...update }
    }
    // Degilse inceleme/durum sorgusu.
    if (INSPECT_RE.test(n) || /durum/i.test(n)) {
      return { type: 'action', op: 'inspect', textId }
    }
    // text_id var ama belirsiz: yine de inceleme yap.
    return { type: 'action', op: 'inspect', textId }
  }

  // 3) FILTRELEME niyeti.
  //    Artik LISTELEME fiili SART DEGIL: mesajda taninabilir herhangi bir
  //    varlik (tip / oncelik / durum / kategori / DAL / kapsam-disi) varsa
  //    dogrudan filtre uygulanir. Boylece "DAL B", "test case olanlar",
  //    "onceligi yuksek", "kapsam disi" gibi serbest ifadeler de calisir.
  const filters = parseFilters(n)
  // "Gereksinimler" ve "Requirements" tek başına sayfa adıdır.
  const hasFilter = Object.keys(filters).length > 0 && !/^(gereksinimler|requirements)$/i.test(n)
  if (hasFilter) {
    return {
      type: 'filter',
      target: 'requirements',
      filters,
      replyKey: 'asst.filter',
    }
  }

  // 4) Yardim
  if (HELP_PATTERNS.test(n)) {
    return {
      type: 'help',
      replyKey: 'asst.help',
      suggestions: true,
    }
  }

  // 5) Sayfa yonlendirme
  for (const intent of NAV_INTENTS) {
    if (intent.patterns.some((p) => p.test(n))) {
      return {
        type: 'navigate',
        target: intent.target,
        replyKey: intent.replyKey,
        emoji: intent.emoji,
      }
    }
  }

  // 6) Anlasilamadi
  return {
    type: 'unknown',
    replyKey: 'asst.unknown',
    suggestions: true,
  }
}

// Asistan filtre alanlari -> hedef sayfanin GERCEK filtre modeli (FE-08).
// Gereksinim sayfalarinda "Durum" filtresi DOGRULAMA durumudur (verification.js);
// test sayfalarinda dogrudan kaydin durumudur.
const REQ_PAGE_STATUS = {
  [STATUS.APPROVED]: 'verified',
  [STATUS.REJECTED]: 'failed',
  [STATUS.IN_REVIEW]: 'pending',
  [STATUS.DRAFT]: 'unverifiable',
}

/**
 * Asistanin filtre niyetini { page, query } olarak cozer. `query`, sayfanin
 * useEntityFilters URL semasidir (type/status/field/attr.<anahtar>) — hedef
 * sayfa parametreleri okuyup filtreyi UYGULAR, baglanti paylasilabilir.
 */
export function assistantFilterRoute(filters = {}) {
  const f = filters || {}
  const isTest = !f.uncovered && f.type === TEST_TYPE.GENERIC
  const page = isTest ? 'test-system' : 'req-system'
  const q = new URLSearchParams()
  if (f.status) {
    const v = isTest ? f.status : REQ_PAGE_STATUS[f.status]
    if (v) q.set('status', v)
  } else if (f.uncovered && !isTest) {
    q.set('status', 'unverifiable')
  }
  if (f.category) q.set('field', f.category)
  if (f.priority) q.set('attr.priority', f.priority)
  if (f.dal_level) q.set('attr.dal_level', f.dal_level)
  return { page, query: q.toString() }
}

export { SUGGESTIONS, SMART_EXAMPLES }
