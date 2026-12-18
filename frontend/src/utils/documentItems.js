// ============================================================================
//  documentItems.js  —  Bir belgenin DUZ METNINI aday maddelere boler (saf fonksiyonlar).
//
//  Girdi: backend'in belge yuklenirken cikardigi metin (PDF/DOCX/TXT/XLSX). Karakter
//  araliklari (start/end) DAIMA bu metne goredir; metin degistirilmez, boylece her
//  madde, gereksinime yazilan sourceStart/sourceEnd ile birebir ayni pasaji gosterir.
//
//  Cikarilan madde turleri:
//    clause   : numarali madde ("3.2.1 ...", "1) ...", "a) ...", "- ..."), sonraki devam satirlariyla
//    id-clause: kimlikli madde ("SYS-004: ...")
//    row      : tablo satiri (XLSX/DOCX tablolari: sekmeyle ayrik hucreler) — gereksinim metni kolonu
//               icerikten bulunur, kimlik kolonu numara olur
//    sentence : numarasiz paragraftaki cumle
//  Basliklar (numarali kisa satir, BUYUK HARF satir, "# " / sayfa adi, tablo baslik satiri) madde
//  OLMAZ; altindaki maddelerin "bolum" baglami olur.
// ============================================================================

const I = '[iİıI]'
// "-malidir/-melidir/-acaktir/-ecektir/gerekir/zorundadir/shall/must..." (Turkce buyuk/kucuk i/I/ı/İ dahil)
export const OBLIGATION_RE = new RegExp(
  `(mal${I}d${I}r|mel${I}d${I}r|${'acak'}t${I}r|ecekt${I}r|zorundad${I}r|zorunludur|gerekmektedir|gereklid${I}r|gerek${I}r|` +
    `sa[gğ]lanmal${I}|\\b(?:shall|must|should|is required to|are required to|will)\\b)`,
  'i',
)
const REQCODE_RE = /\b[A-Z]{2,6}(?:[-_][A-Z0-9İÇĞÖŞÜ]{1,8})*[-_]\d{1,6}\b/
const MEASURE_RE =
  /\d+\s*(ms|sn|s\b|saniye|dk|dakika|saat|mb|gb|kb|hz|mhz|ghz|%|db|volt|v\b|bar|°c|mm|cm|metre|m\b|w\b|rpm|kg)/i

/** Metin bir gereksinim gibi mi? (zorunluluk dili / kod / olculebilir kriter) */
export function looksLikeRequirement(text) {
  const s = String(text || '')
  if (s.trim().length < 8) return false
  if (OBLIGATION_RE.test(s)) return true
  if (MEASURE_RE.test(s) && s.length >= 30) return true
  return false
}

const CLAUSE_RE = /^(\d+(?:\.\d+)+\.?|\d+[.)]|\(\d+\)|[a-zçğıöşü][.)]|[-•*·▪◦–])\s+(\S.*)$/
const ID_CLAUSE_RE =
  /^\[?([A-Z]{2,6}(?:[-_][A-Z0-9İÇĞÖŞÜ]{1,8})*[-_]\d{1,6})\]?\s*[:.\-–)]?\s+(\S.*)$/
const NUMBERED_HEADING_RE = /^(\d+(?:\.\d+){0,3}\.?)\s+(\S.{0,100})$/
const KEYWORD_HEADING_RE = /^(BÖLÜM|BOLUM|SECTION|CHAPTER|MADDE|EK|APPENDIX)\s+[\dA-Z]/i
const SENTENCE_SPLIT = /(?<=[.!?])\s+(?=[A-ZÇĞİÖŞÜ0-9"“(])/g

const isHeadingText = (s) => {
  const t = s.trim()
  if (!t || t.length > 100) return false
  if (/[.;:,]$/.test(t) && !KEYWORD_HEADING_RE.test(t)) return false
  if (OBLIGATION_RE.test(t)) return false
  return true
}
const isAllCaps = (s) => {
  const t = s.trim()
  return (
    t.length >= 4 &&
    t.length <= 80 &&
    /[A-ZÇĞİÖŞÜ]{3}/.test(t) &&
    t === t.toLocaleUpperCase('tr') &&
    !/[.;]$/.test(t)
  )
}

/** Satirlari karakter konumlariyla birlikte dondurur. */
function toLines(text) {
  const out = []
  let pos = 0
  for (const raw of text.split('\n')) {
    out.push({ raw, start: pos, end: pos + raw.length })
    pos += raw.length + 1
  }
  return out
}

const squash = (s) => s.replace(/\s+/g, ' ').trim()

/** Maddenin onerilen basligi: numara/kimlik + metnin ilk kelimeleri. */
export function deriveItemTitle(text, number = '') {
  let t = squash(text).replace(/[.;:]+$/, '')
  const words = t.split(' ')
  if (words.length > 9) t = `${words.slice(0, 9).join(' ')}…`
  if (t.length > 90) t = `${t.slice(0, 87)}…`
  t = t.charAt(0).toLocaleUpperCase('tr') + t.slice(1)
  const n = String(number || '').trim()
  return n && /^[\d.]+\.\d|^[A-Z]{2,6}[-_]/.test(n) ? `${n.replace(/\.$/, '')} ${t}` : t
}

/**
 * Metni aday maddelere boler.
 * @param {string} text
 * @returns {{ items: Array, sections: Array<{key:string,label:string,count:number}> }}
 */
export function extractCandidates(text) {
  const src = String(text || '')
  const lines = toLines(src)
  const items = []
  let section = ''
  let seq = 0
  const push = (item) => {
    const clean = squash(item.text)
    if (clean.length < 3) return
    items.push({
      id: `i${seq++}`,
      kind: item.kind,
      number: item.number || '',
      section,
      text: clean,
      quote: src.slice(item.start, item.end).trim(),
      start: item.start,
      end: item.start + src.slice(item.start, item.end).replace(/\s+$/, '').length,
      likely: looksLikeRequirement(clean) || Boolean(item.number && REQCODE_RE.test(item.number)),
    })
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.raw.trim()
    if (!trimmed) {
      i++
      continue
    }
    // Sayfa adi (XLSX metni "# Sayfa") ve markdown basligi: bolum.
    const md = /^#{1,6}\s+(.+)$/.exec(trimmed)
    if (md) {
      section = md[1].trim()
      i++
      continue
    }
    // --- Tablo blogu: ardisik sekmeli satirlar ------------------------------
    if (line.raw.includes('\t')) {
      const block = []
      while (i < lines.length && lines[i].raw.includes('\t')) {
        block.push(lines[i])
        i++
      }
      extractTableBlock(block, { section, push, setSection: (s) => (section = s) })
      continue
    }
    // --- Basliklar -----------------------------------------------------------
    const numberedHeading = NUMBERED_HEADING_RE.exec(trimmed)
    // Satir sonrasinda devam satiri varsa (PDF'te kirilmis madde) bu bir baslik DEGIL, maddedir.
    const wrapped = (() => {
      const next = lines[i + 1]?.raw.trim()
      return Boolean(
        next &&
        !lines[i + 1].raw.includes('\t') &&
        !ID_CLAUSE_RE.test(next) &&
        !CLAUSE_RE.test(next) &&
        !(NUMBERED_HEADING_RE.test(next) && isHeadingText(next)) &&
        !isAllCaps(next) &&
        !/^#{1,6}\s/.test(next) &&
        // Kirik satirin devami kucuk harf/sayi/isaretle baslar; baslik altindaki paragraf buyuk harfle.
        /^[a-zçğıöşü0-9(±%,;)]/.test(next),
      )
    })()
    if (
      (numberedHeading && isHeadingText(numberedHeading[2]) && !wrapped) ||
      (KEYWORD_HEADING_RE.test(trimmed) && trimmed.length <= 80 && !OBLIGATION_RE.test(trimmed)) ||
      isAllCaps(trimmed)
    ) {
      // Numarali/BUYUK HARFLI kisa satir, zorunluluk dili ve noktalama icermiyorsa bolum basligidir.
      section = squash(trimmed)
      i++
      continue
    }
    // --- Kimlikli / numarali madde (+ devam satirlari) ----------------------
    const idm = ID_CLAUSE_RE.exec(trimmed)
    const cm = CLAUSE_RE.exec(trimmed)
    if (idm || cm) {
      const number = idm ? idm[1] : cm[1]
      let body = idm ? idm[2] : cm[2]
      const start = line.start
      let end = line.end
      let j = i + 1
      while (j < lines.length) {
        const next = lines[j].raw.trim()
        if (!next || lines[j].raw.includes('\t') || ID_CLAUSE_RE.test(next) || CLAUSE_RE.test(next))
          break
        if (NUMBERED_HEADING_RE.test(next) && isHeadingText(next)) break
        if (isAllCaps(next) || /^#{1,6}\s/.test(next)) break
        // Cumle bitti ve yeni satir buyuk harfle basliyorsa yeni bir (numarasiz) madde baslar.
        if (/[.!?]$/.test(body.trim()) && /^[A-ZÇĞİÖŞÜ]/.test(next)) break
        body += ` ${next}`
        end = lines[j].end
        j++
      }
      // Madde imleri ("-", "•") numara degildir.
      const realNumber = /^[-•*·▪◦–]$/.test(number) ? '' : number
      push({ kind: idm ? 'id-clause' : 'clause', number: realNumber, text: body, start, end })
      i = j
      continue
    }
    // --- Numarasiz paragraf: cumlelere ayrilir -------------------------------
    const pStart = line.start
    let pEnd = line.end
    let j = i + 1
    while (j < lines.length) {
      const next = lines[j].raw.trim()
      if (!next || lines[j].raw.includes('\t') || ID_CLAUSE_RE.test(next) || CLAUSE_RE.test(next))
        break
      if (isAllCaps(next) || /^#{1,6}\s/.test(next)) break
      if (NUMBERED_HEADING_RE.test(next) && isHeadingText(next)) break
      pEnd = lines[j].end
      j++
    }
    const para = src.slice(pStart, pEnd)
    let last = 0
    const cuts = [...para.matchAll(SENTENCE_SPLIT)]
    const bounds = [...cuts.map((m) => m.index), para.length]
    for (const cut of bounds) {
      const piece = para.slice(last, cut)
      const lead = piece.length - piece.trimStart().length
      if (piece.trim())
        push({ kind: 'sentence', text: piece, start: pStart + last + lead, end: pStart + cut })
      last = cut
    }
    i = j
  }

  const counts = new Map()
  for (const it of items) counts.set(it.section, (counts.get(it.section) || 0) + 1)
  const sections = [...counts].map(([key, count]) => ({ key, label: key, count }))
  return { items, sections }
}

// Tablo blogu: baslik satiri + gereksinim metni kolonu + kimlik kolonu tespiti.
function extractTableBlock(block, ctx) {
  const rows = block.map((line) => ({
    line,
    cells: line.raw.split('\t').map((c) => c.trim()),
  }))
  const width = Math.max(...rows.map((r) => r.cells.length))
  const nonEmpty = (r) => r.cells.filter(Boolean).length
  const firstLooksHeader =
    rows.length > 1 &&
    nonEmpty(rows[0]) >= 2 &&
    rows[0].cells.every((c) => c.length <= 40 && !OBLIGATION_RE.test(c)) &&
    rows.slice(1).some((r) => r.cells.some((c) => c.length > 40))
  const body = firstLooksHeader ? rows.slice(1) : rows
  // Metin kolonu: toplam uzunlugu en buyuk kolon.
  const totals = Array.from({ length: width }, (_, c) =>
    body.reduce((s, r) => s + (r.cells[c]?.length || 0), 0),
  )
  const textCol = totals.indexOf(Math.max(...totals))
  // Kimlik kolonu: kisa, kod/numara gibi degerler tasiyan ilk kolon (metin kolonundan farkli).
  const idCol = Array.from({ length: width }, (_, c) => c).find((c) => {
    if (c === textCol) return false
    const vals = body
      .filter((r) => (nonEmpty(r) > 1 || c === 0 ? nonEmpty(r) > 1 : true))
      .map((r) => r.cells[c])
      .filter(Boolean)
    return (
      vals.length >= Math.max(1, body.length * 0.5) &&
      vals.every((v) => v.length <= 24 && /^[\w.\-/]+$/u.test(v)) &&
      vals.filter((v) => /\d/.test(v)).length >= vals.length * 0.5 &&
      new Set(vals).size === vals.length
    )
  })
  for (const r of body) {
    const filled = nonEmpty(r)
    const text = r.cells[textCol] || r.cells.filter(Boolean).join(' | ')
    if (!text) continue
    const number = idCol !== undefined ? r.cells[idCol] || '' : ''
    // Seyrek, kisa, zorunluluk dili olmayan satir: bolum basligi.
    if (
      filled <= 2 &&
      text.length < 80 &&
      !OBLIGATION_RE.test(text) &&
      (filled === 1 || /^[\d.]+$/.test(r.cells[0] || '') || body.length > 3)
    ) {
      ctx.setSection([number, text].filter(Boolean).join(' '))
      continue
    }
    ctx.push({ kind: 'row', number, text, start: r.line.start, end: r.line.end })
  }
}

// --- Tekrar tespiti ----------------------------------------------------------
const norm = (s) =>
  String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .toLocaleLowerCase('tr')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const tokens = (s) =>
  new Set(
    norm(s)
      .split(' ')
      .filter((w) => w.length > 2),
  )

/**
 * Maddeleri mevcut gereksinimlere karsi isaretler: ayni metin, cok benzer metin (Jaccard >= .9)
 * ya da ayni belgede ayni pasaj (aralik cakismasi). Donus: { [itemId]: text_id }
 */
export function findDuplicates(items, requirements, docId = null) {
  const out = {}
  const byText = new Map()
  const reqTokens = []
  for (const r of requirements || []) {
    const k = norm(r.description)
    if (k) {
      if (!byText.has(k)) byText.set(k, r.text_id)
      reqTokens.push({ id: r.text_id, tokens: tokens(r.description) })
    }
  }
  for (const it of items) {
    if (docId) {
      const overlap = (requirements || []).find(
        (r) =>
          r.sourceDocumentId === docId &&
          Number.isInteger(r.sourceStart) &&
          Number.isInteger(r.sourceEnd) &&
          it.start < r.sourceEnd &&
          it.end > r.sourceStart,
      )
      if (overlap) {
        out[it.id] = overlap.text_id
        continue
      }
    }
    const k = norm(it.text)
    if (byText.has(k)) {
      out[it.id] = byText.get(k)
      continue
    }
    const a = tokens(it.text)
    if (a.size < 4) continue
    for (const r of reqTokens) {
      if (r.tokens.size < 4) continue
      let inter = 0
      for (const w of a) if (r.tokens.has(w)) inter++
      if (inter / (a.size + r.tokens.size - inter) >= 0.9) {
        out[it.id] = r.id
        break
      }
    }
  }
  return out
}
