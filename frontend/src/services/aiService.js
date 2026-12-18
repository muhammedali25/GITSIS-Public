// ============================================================================
//  aiService.js  —  Yerel (cevrimdisi) gereksinim kalite analizi.
//  Hicbir dis baglanti kullanmaz; saf kural + regex tabanli sezgisel analiz.
//  NOT (DOM-18): kurallar INCOSE "Guide to Writing Requirements" / ISO/IEC/IEEE
//  29148 uygulama kilavuzlarindan esinlenmis SEZGISEL denetimlerdir; DO-178C
//  boyle bir kural kumesi tanimlamaz ve bu analiz bir uygunluk kaniti degildir.
//  Mimari: UI → services/aiService.js (diger servislerle ayni katmanda).
// ============================================================================

// JS `\b` yalnizca ASCII sozcuk karakterlerini bilir ("hızlı", "çok" gibi
// Turkce harfli sozcukler eslesmezdi). Unicode duyarli sinirlar kurar.
const L = '\\p{L}\\p{N}_'
const word = (src) => new RegExp(`(?<![${L}])(?:${src})(?![${L}])`, 'iu')

// --- Muglak / belirsiz ifade desenleri (test edilebilirlik) ----------------
const VAGUE_PATTERNS = [
  {
    pattern: word('h[iı]zl[iı]|yava[sş]|h[iı]zl[iı]ca|yava[sş]ça|fast|slow|quickly'),
    label: 'hızlı/yavaş',
  },
  { pattern: word('iyi|güzel|kötü|berbat|süper|good|bad'), label: 'iyi/kötü/güzel' },
  { pattern: word('verimli|etkin|etkili|verimsiz|efficient|effective'), label: 'verimli/etkin' },
  { pattern: word('g[uü][çc]l[uü]|zayıf|güçsüz|strong|weak'), label: 'güçlü/zayıf' },
  {
    pattern: word('güvenilir|kararlı|stabil|güvenilmez|reliable|stable'),
    label: 'güvenilir/stabil',
  },
  {
    pattern: word(
      'uygun|yeterli|yeterliyse|makul|kabul\\s*edilebilir|adequate|reasonable|appropriate',
    ),
    label: 'uygun/yeterli/makul',
  },
  { pattern: word('modern|gelişmiş|ileri|eski|eskimiş|advanced'), label: 'modern/gelişmiş' },
  { pattern: word('kolay|basit|karmaşık|zor|simple|easy'), label: 'kolay/basit/zor' },
  {
    pattern: word('user[\\s-]friendly|kullanıcı\\s*dostu|sezgisel|intuitive'),
    label: 'user-friendly',
  },
  {
    pattern: word('büyük|küçük|az|çok|birçok|birkaç|fazla|sınırlı|large|small|many|few'),
    label: 'büyük/küçük/az/çok',
  },
  {
    pattern: word('optimal|maksimal|minimal|robust|esnek|flexible'),
    label: 'optimal/robust/esnek',
  },
  {
    pattern: word('(yüksek|düşük|orta)\\s+(performans|kalite|seviye)'),
    label: 'yüksek/düşük performans',
  },
  { pattern: word('pratik|kullanışlı|işlevsel'), label: 'pratik/kullanışlı' },
  {
    pattern: word('mümkün\\s+olduğunca|as\\s+possible|gerekirse|uygulanabilir\\s+olduğunda'),
    label: 'mümkün olduğunca',
  },
]

// --- Mutlak ifadeler (dogrulanamaz niceleyiciler) ---------------------------
const UNIVERSAL_PATTERNS = [
  word('her\\s+zaman|daima|asla|hiçbir\\s+zaman|her\\s+koşulda|always|never|all\\s+cases'),
]
// --- Belirsiz sonlandirici ifadeler (TBD / vb. / vs.) -----------------------
const OPEN_ENDED_PATTERNS = [
  /(?<![\p{L}\p{N}_])(tbd|tbc|tbr|vb\.?|vs\.?|etc\.?|vb)(?![\p{L}\p{N}_])/iu,
]

// --- Olculebilirlik desenleri (sayisal kriter varligi) ----------------------
const MEASURABLE_PATTERNS = [
  /\d+\s*(ms|milisaniye|millisecond)/iu,
  /\d+\s*(sn|s\b|saniye|second|sec)/iu,
  /\d+\s*(dk|dakika|minute|min)/iu,
  /\d+\s*(saat|hour|h\b)/iu,
  /\d+\s*(mb|gb|kb|byte|bit)/iu,
  /\d+\s*(%|yüzde|percent)/iu,
  /%\s*\d+/u,
  /\d+\s*(hz|mhz|ghz|khz|rpm|fps)/iu,
  /\d+\s*(kullanıcı|user|adet|tane|istek|request|işlem|transaction)/iu,
  /(en\s*az|en\s*fazla|minimum|maksimum|max|min|en\s*çok)\s*\d+/iu,
  /\d+\s*(altında|üstünde|üzerinde|içinde|ötesinde)/iu,
  /\d+\s*(°\s*C|°|kelvin|bar|psi|volt|amper|watt|newton|v\b|a\b|w\b|n\b)/iu,
  // Havacilik/SI birimleri: ft, kt, km, m, kg, g, deg, nm ... (ör. ±5 ft, 250 kt).
  /\d+\s*(ft|kt|knot|km|nm|mil|kg|derece|deg|rad|g\b|m\b|cm|mm|m\/s|km\/h|db)(?![\p{L}])/iu,
  /[±<>≤≥]\s*\d+/u,
]

// --- Zorunluluk fiilleri ("shall" dili) -------------------------------------
//  Turkce kip ekleri: -malı/-meli (+dır/dir), -acak/-ecek+tır/tir; genel desen
//  herhangi bir fiil kokune uyar ("geçmelidir", "sınırlamalıdır").
const OBLIGATION_RE =
  /(?<![\p{L}\p{N}_])[\p{L}]{2,}(?:mal[ıi]|meli|mal[ıi]d[ıi]r|melidir|mal[ıi]d[ıi]rlar|melidirler|acakt[ıi]r|ecektir)(?![\p{L}\p{N}_])/iu
const OBLIGATION_PATTERNS = [
  OBLIGATION_RE,
  word('zorunludur|gereklidir|gerekir|gereklidir'),
  word('shall|must|is\\s+required|is\\s+mandatory|will'),
]

// --- Coklu gereksinim uyarisi (tekillik / atomicity) ------------------------
const MULTIPLE_REQ_PATTERNS = [
  /(?<![\p{L}])hem(?![\p{L}]).{3,40}(?<![\p{L}])hem(?![\p{L}])/iu,
  word('ve\\s+ayrıca|ve\\s+aynı\\s+zamanda|ve\\s+bunun\\s+yanı\\s+sıra|and\\s+also'),
]
const OBLIGATION_GLOBAL = new RegExp(OBLIGATION_RE.source, 'giu')

// "(DOM-18) Zorunluluk fiili" kac kez geciyor? (bilesik gereksinim tespiti)
function countObligations(text) {
  return (text.match(OBLIGATION_GLOBAL) || []).length
}

/**
 * Gereksinim metnini sezgisel kalite kurallarıyla (INCOSE/ISO 29148 esinli) yerel olarak
 * analiz eder. Sonuç bir standart uygunluk kanıtı DEĞİLDİR.
 * @param {{ title?: string, description?: string }} param
 * @returns {{ status: 'ok'|'warning'|'error', messages: string[], score: number, vagueWords: string[] }}
 */
export function analyzeRequirement({ title = '', description = '' }) {
  const text = `${title} ${description}`.trim()

  if (text.length < 10) {
    return {
      status: 'error',
      messages: ['Analiz için yeterli metin yok. Başlık ve tanım alanlarını doldurun.'],
      score: 0,
      vagueWords: [],
    }
  }

  const messages = []
  const vagueWords = []
  let score = 100

  // --- Kural 1: Muğlak kelime kontrolü ------------------------------------
  for (const { pattern, label } of VAGUE_PATTERNS) {
    if (pattern.test(text)) vagueWords.push(label)
  }
  if (vagueWords.length > 0) {
    score -= Math.min(vagueWords.length * 18, 54)
    messages.push(
      `Muğlak ifade tespit edildi: "${vagueWords.join('", "')}". ` +
        `Gereksinimler test edilebilir olmalıdır (iyi gereksinim yazım ilkeleri) — net ölçüt belirtin (ör: "< 200 ms içinde").`,
    )
  }

  // --- Kural 2: Ölçülebilirlik kontrolü -----------------------------------
  const hasMeasurable = MEASURABLE_PATTERNS.some((p) => p.test(text))
  if (!hasMeasurable) {
    score -= 15
    messages.push(
      `Sayısal kriter bulunamadı. Süre, boyut veya eşik değeri eklemeniz önerilir ` +
        `(ör: "200 ms içinde", "en fazla 3 deneme", "%99,9 uptime").`,
    )
  }

  // --- Kural 3: Zorunluluk fiili kontrolü ---------------------------------
  const hasObligation = OBLIGATION_PATTERNS.some((p) => p.test(text))
  if (!hasObligation) {
    score -= 10
    messages.push(
      `Zorunluluk fiili eksik. "olmalıdır", "zorunludur", "sağlanmalıdır" gibi ` +
        `ifadeler kullanın ("shall" dili).`,
    )
  }

  // --- Kural 4: Atomicity (tek gereksinim) --------------------------------
  const isMultiple = MULTIPLE_REQ_PATTERNS.some((p) => p.test(text)) || countObligations(text) >= 2
  if (isMultiple) {
    score -= 10
    messages.push(
      `Birden fazla gereksinim tek cümlede görünüyor. Her gereksinim tek bir ` +
        `doğrulanabilir ifade içermelidir (tekillik / atomiklik ilkesi).`,
    )
  }

  // --- Kural 5: Mutlak niceleyiciler (her zaman / asla) -------------------
  if (UNIVERSAL_PATTERNS.some((p) => p.test(text))) {
    score -= 10
    messages.push(`Mutlak ifade ("her zaman", "asla" vb.) doğrulanamaz. Koşulu ve sınırı belirtin.`)
  }

  // --- Kural 6: Açık uçlu ifadeler (TBD / vb. / vs.) ----------------------
  if (OPEN_ENDED_PATTERNS.some((p) => p.test(text))) {
    score -= 10
    messages.push(`Açık uçlu ifade ("TBD", "vb.", "vs.") var. Kapsamı eksiksiz listeleyin.`)
  }

  score = Math.max(0, score)

  // Sonuç sınıflandırması
  const hasVagueAndNoMeasurable = vagueWords.length > 0 && !hasMeasurable
  if (hasVagueAndNoMeasurable || score < 40) {
    return {
      status: 'error',
      messages: ['Gereksinim test edilebilir değil — lütfen netleştirin.', ...messages],
      score,
      vagueWords,
    }
  }

  if (score >= 75 && messages.length === 0) {
    return {
      status: 'ok',
      messages: ['Sezgisel kalite denetimlerinde sorun bulunmadı (uygunluk kanıtı değildir).'],
      score,
      vagueWords: [],
    }
  }

  // Bir uyarı mesajı varsa durum asla 'ok' olamaz (eski eşik: eksik ölçüt +
  // eksik zorunluluk fiili = 75 → 'ok' idi).
  return {
    status: 'warning',
    messages,
    score,
    vagueWords,
  }
}
