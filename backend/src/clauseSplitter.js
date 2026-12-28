// ============================================================================
//  clauseSplitter.js — Faz 1 (IP-1.5): musteri belgesinin DUZ METNINI aday
//  maddelere boler ve her adayi siniflandirir (saf fonksiyonlar, DB yok).
//
//  Girdi: Belge Kutuphanesinin yukleme aninda BIR KEZ cikardigi metin
//  (ProjectDocument.extractedText). Karakter araliklari (start/end) DAIMA bu
//  metne goredir; boylece her madde gereksinime yazilan sourceStart/sourceEnd
//  ile birebir ayni pasaji gosterir. Istege bagli yapi ipuclari:
//    lineMeta[i]  : metnin i. satiri icin { headingLevel?, table? } (DOCX stilleri)
//    pageStarts[] : her sayfanin metindeki baslangic konumu (PDF)
//
//  Aday: { id, seq, kind, clauseNo, fullClauseNo, level, headingPath, section,
//          page, text, start, end, title, classification, confidence, rule, rules }
//    kind           : heading | clause | id-clause | row | paragraph | sentence
//    classification : requirement | information | heading
//    rule           : siniflandirmayi belirleyen ana kural (obligation-tr,
//                     obligation-en, future-tr, should-en, will-en, measurable,
//                     info-marker, reference, no-obligation, table-type-column,
//                     numbered-heading, docx-style, all-caps, keyword-heading,
//                     markdown, sheet, table-section)
//  frontend/src/utils/documentItems.js'deki bolucuden ogrenildi; ek olarak:
//  baslik duzeyi + baslik yolu, alt madde tam numarasi (3.2.4.a), DOCX stil ve
//  sayfa ipuclari, tablo baslik satirindan kolon tespiti ("Madde No",
//  "Gereksinim", "Tur" ...), coklu zorunluluk cumlesi ayrimi ve guven puani.
// ============================================================================

import { compileRules } from './captureRules.js';
import { deriveTitle, squash } from './itemTitle.js';
import { workbookColumns, workbookOutline, workbookRoles } from './xlsxRequirementColumns.js';

const I = '[iİıI]';
// Turkce zorunluluk: -malidir/-melidir (olumsuz -mamalidir dahil), zorundadir,
// zorunludur, gerekmektedir, gereklidir, gerekir.
const TR_STRONG = new RegExp(
  `(m[aâ]l${I}d${I}r|mel${I}d${I}r|zorundad${I}r|zorunludur|gerekmektedir|gerekl${I}d${I}r|\\bgerek${I}r\\b|zorunlu\\s+olacakt${I}r)`,
  'i',
);
// Turkce gelecek zaman (-acaktir/-ecektir): cogu sartnamede yukumluluk dili.
const TR_FUTURE = new RegExp(`(acakt${I}r|ecekt${I}r)\\b`, 'i');
const EN_STRONG = /\b(shall|must|is required to|are required to|has to|have to)\b/i;
const EN_SHOULD = /\bshould\b/i;
const EN_WILL = /\bwill\b/i;
export const OBLIGATION_RE = new RegExp(`${TR_STRONG.source}|${TR_FUTURE.source}|${EN_STRONG.source}`, 'i');
const INFO_MARKER_RE =
  /^\s*(bilgi|not|notlar|note|notes|info|information|açıklama|aciklama|tanım|tanim|tanımlar|definition|definitions|örnek|ornek|example|uyarı|uyari)\s*[:：–-]/i;
const REFERENCE_RE =
  /(verilmi[sş]tir|a[cç][ıi]klanm[ıi][sş]t[ıi]r|tan[ıi]mlanm[ıi][sş]t[ıi]r|belirtilmi[sş]tir|g[oö]sterilmi[sş]tir|is described in|are described in|refer to|see (section|annex|appendix))/i;
const MEASURE_RE =
  /\d+([.,]\d+)?\s*(ms|sn|s\b|saniye|dk|dakika|saat|mb|gb|kb|hz|khz|mhz|ghz|%|db|volt|v\b|a\b|amper|bar|°c|mm|cm|metre|m\b|km|w\b|kw|rpm|kg|g\b|lux|nit)/i;

const CLAUSE_RE = /^(\d+(?:\.\d+)+\.?|\d+[.)]|\(\d+\)|\(?[a-zçğıöşü][.)]|[-•*·▪◦–])\s+(\S.*)$/;
const ID_CLAUSE_RE = /^\[?([A-Z]{2,8}(?:[-_][A-Z0-9İÇĞÖŞÜ]{1,10})*[-_]\d{1,6})\]?\s*[:.\-–)]?\s+(\S.*)$/;
const NUMBERED_HEADING_RE = /^(\d+(?:\.\d+){0,8}\.?)\s+(\S.{0,120})$/;
export const KEYWORD_HEADING_RE = /^(BÖLÜM|BOLUM|KISIM|SECTION|CHAPTER|PART|EK|ANNEX|APPENDIX)(?:\s+|[-–])[\dA-ZIVX]/i;
const WORD_ID_LINE = /^\[?([A-Z]{2,8}(?:[-_][A-Z0-9İÇĞÖŞÜ]{1,10})*[-_]\d{1,6}|\d{1,6}(?:\.\d{1,6}){2,8})\]?$/;
const SENTENCE_SPLIT = /(?<=[.!?])\s+(?=[A-ZÇĞİÖŞÜ0-9"“(])/g;
const BULLET_RE = /^[-•*·▪◦–]$/;
const EMPTY_SET = new Set();

const isHeadingText = (s) => {
  const t = s.trim();
  if (!t || t.length > 120) return false;
  if (/[.;:,]$/.test(t) && !KEYWORD_HEADING_RE.test(t)) return false;
  if (OBLIGATION_RE.test(t)) return false;
  return true;
};
const isAllCaps = (s) => {
  const t = s.trim();
  return (
    t.length >= 4 &&
    t.length <= 90 &&
    /[A-ZÇĞİÖŞÜ]{3}/.test(t) &&
    t === t.toLocaleUpperCase('tr') &&
    !/[.;]$/.test(t) &&
    !OBLIGATION_RE.test(t)
  );
};

/**
 * Metni siniflandirir.
 * @returns {{classification:'requirement'|'information', confidence:number, rule:string, rules:string[]}}
 */
export function classifyText(text, { numbered = false, tableRow = false } = {}, cr = null) {
  const s = squash(text);
  const rules = [];
  const off = cr?.disabled || EMPTY_SET;
  let cls = 'information';
  let conf = 0.6;
  let rule = 'no-obligation';
  const set = (c, p, r) => {
    cls = c;
    conf = p;
    rule = r;
  };
  if (s.length < 8) return { classification: 'information', confidence: 0.7, rule: 'too-short', rules: ['too-short'] };
  const info = INFO_MARKER_RE.test(s);
  if (!off.has('obligation-tr') && TR_STRONG.test(s)) {
    rules.push('obligation-tr');
    set('requirement', 0.9, 'obligation-tr');
  } else if (!off.has('obligation-en') && EN_STRONG.test(s)) {
    rules.push('obligation-en');
    set('requirement', 0.9, 'obligation-en');
  } else if (!off.has('future-tr') && TR_FUTURE.test(s)) {
    rules.push('future-tr');
    set('requirement', 0.78, 'future-tr');
  } else if (!off.has('should-en') && EN_SHOULD.test(s)) {
    rules.push('should-en');
    set('requirement', 0.62, 'should-en');
  } else if (!off.has('will-en') && EN_WILL.test(s)) {
    rules.push('will-en');
    set('requirement', 0.55, 'will-en');
  } else if (!off.has('measurable') && MEASURE_RE.test(s) && s.length >= 30) {
    rules.push('measurable');
    set('requirement', 0.5, 'measurable');
  }
  // 7a: kullanicinin ek zorunluluk sozcukleri (yerlesik aileler esleşmediyse).
  if (cr?.obligations?.length && (cls !== 'requirement' || conf < 0.9)) {
    for (const o of cr.obligations) {
      o.re.lastIndex = 0;
      if (!o.re.test(s)) continue;
      const p = o.strength === 'strong' ? 0.9 : 0.62;
      if (cls === 'requirement' && conf >= p) break;
      rules.push(`user:${o.id}`);
      set('requirement', p, `user:${o.id}`);
      cr.hit(o.id);
      break;
    }
  }
  if (info) {
    rules.push('info-marker');
    set('information', cls === 'requirement' ? 0.7 : 0.92, 'info-marker');
  } else if (cls !== 'requirement' && REFERENCE_RE.test(s)) {
    rules.push('reference');
    set('information', 0.8, 'reference');
  }
  if (!rules.length) rules.push('no-obligation');
  if (numbered && cls === 'requirement') {
    rules.push('numbered-clause');
    conf = Math.min(0.98, conf + 0.05);
  }
  if (tableRow) rules.push('table-row');
  return { classification: cls, confidence: Math.round(conf * 100) / 100, rule, rules };
}

// Başlık kuralı itemTitle.js'de durur, içe aktaranlar buradan almayı sürdürür.
export { deriveTitle };

function toLines(text) {
  const out = [];
  let pos = 0;
  for (const raw of text.split('\n')) {
    out.push({ raw, start: pos, end: pos + raw.length });
    pos += raw.length + 1;
  }
  return out;
}

const pageOf = (pageStarts, pos) => {
  if (!pageStarts?.length) return null;
  let lo = 0;
  let hi = pageStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pageStarts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
};

// --- Tablo kolon tespiti -------------------------------------------------------
const norm = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/i\u0307/g, 'i')
    .replace(/\u0131/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim();
// 2.2: "Gereksinim ID", "İster No", "TİD No" gibi önekli kimlik başlıkları da tanınır.
const ID_PREFIX =
  '(?:gereksinim|gereksinimin|ister|isterin|istek|madde|req|requirement|tid|sartname|teknik ister|musteri)';
const ID_WORD = '(?:#|no|nr|numara|numarasi|id|kimlik|kimligi|kod|kodu|code|number|ref|referans)';
const ID_HEAD = new RegExp(
  `^(?:#|no|nr|sira|sira no|madde|madde no|madde numarasi|id|kimlik|numara|clause|clause no|req id|requirement id|item|item no|paragraf|paragraph|ref|referans|${ID_PREFIX} ?${ID_WORD})$`,
);
const TEXT_HEAD =
  /^(gereksinim|gereksinimler|gereksinim metni|gereksinim tanimi|gereksinim aciklamasi|ister|isterler|ister metni|ister tanimi|istek|istekler|teknik ister|teknik isterler|teknik gereksinim|teknik gereksinimler|requirement|requirements|requirement text|requirement description|text|metin|madde metni|aciklama|tanim|description|icerik|content|statement|sart|sartlar|sartname maddesi)$/;
// 2.3: metin sütunu bu başlıklardan biriyse satırlar gereksinimdir (zorunluluk kipi aranmaz: "Güç
// çözünürlüğü : 0.03 dB" gibi değer maddeleri de gereksinimdir).
const REQ_TEXT_HEAD =
  /^(gereksinim|gereksinimler|gereksinim metni|gereksinim tanimi|gereksinim aciklamasi|ister|isterler|ister metni|ister tanimi|teknik ister|teknik isterler|teknik gereksinim|teknik gereksinimler|requirement|requirements|requirement text|requirement description|sartname maddesi)$/;
// 2.3: kaldırılmış / boş bırakılmış madde yer tutucuları gereksinim önerilmez.
const PLACEHOLDER_TEXT =
  /^(bu madde )?(bilerek )?(bos birakilmistir|bos birakildi|silinmistir|silindi|iptal edilmistir|iptal edildi|iptal|kullanilmamaktadir|kullanilmiyor|ayrilmistir|rezerve|reserved|deleted|void|intentionally left blank|not used|tbd|tbc)$/;
// 2.2: planlanan doğrulama yöntemi sütunu (yalnız içe aktarma ekranının önerisinde kullanılır).
const METHOD_HEAD =
  /^(dogrulama yontemi|dogrulama yontemleri|planlanan dogrulama yontemi|verification method|verification methods|planned verification method)$/;
// 2.2: revizyon / değişiklik tabloları gereksinim tablosu sayılmaz (öneride kapalı gelir).
const REVISION_HEAD =
  /^(rev|revizyon|revizyon no|tarih|date|surum|version|degisiklik|degisiklik aciklamasi|hazirlayan|onaylayan)$/;
const KIND_HEAD = /^(tur|tip|tipi|turu|type|kind|sinif|siniflandirma|class|category|kategori|nitelik)$/;
const SECTION_HEAD = /^(bolum|baslik|section|heading|chapter|konu)$/;
const kindValue = (v) => {
  const n = norm(v);
  if (/^(bilgi|info|information|not|note|aciklama|tanim|definition|heading|baslik)$/.test(n))
    return n === 'heading' || n === 'baslik' ? 'heading' : 'information';
  if (/^(gereksinim|ister|requirement|req|zorunlu|mandatory|shall)$/.test(n)) return 'requirement';
  return null;
};

// 7a: kullanici tablo eslemesi: { columns: { id, text, kind, section, attributes:[{column,key}] },
// headerRow, rowsAreClauses } — sutun ya baslik adi (harf/aksan duyarsiz) ya da 1-tabanli sira no.
function mapTableRule(rows, rule, xlsx) {
  const extra = workbookRoles.filter((key) => rule.columns[key] != null);
  if (extra.length && !xlsx) return null;
  const colOf = (spec, heads) => {
    if (spec === undefined || spec === null || spec === '') return -1;
    if (typeof spec === 'number') return spec - 1;
    if (/^\d+$/.test(String(spec))) return Number(spec) - 1;
    return heads ? heads.indexOf(norm(spec)) : -1;
  };
  let header = -1;
  let heads = null;
  const named = [rule.columns.text, rule.columns.id, rule.columns.kind, rule.columns.section]
    .concat(extra.map((key) => rule.columns[key]))
    .concat((rule.columns.attributes || []).map((a) => a.column))
    .filter((v) => typeof v === 'string' && !/^\d+$/.test(v));
  if (rule.headerRow !== false) {
    for (let h = 0; h < Math.min(3, rows.length); h++) {
      const hs = rows[h].cells.map(norm);
      if (colOf(rule.columns.text, hs) < 0) continue;
      // 2.2: içe aktarma ekranındaki eşleme yalnız bütün adlı sütunları taşıyan tabloya uygulanır.
      if (rule.strictHeaders && !named.every((v) => hs.includes(norm(v)))) continue;
      header = h;
      heads = hs;
      break;
    }
    if (header < 0) return null;
  }
  const cols = {
    text: colOf(rule.columns.text, heads),
    id: colOf(rule.columns.id, heads),
    kind: colOf(rule.columns.kind, heads),
    section: colOf(rule.columns.section, heads),
    attributes: (rule.columns.attributes || [])
      .map((a) => ({ key: a.key, target: a.target, label: a.label, col: colOf(a.column, heads) }))
      .filter((a) => a.col >= 0),
  };
  for (const key of extra) cols[key] = colOf(rule.columns[key], heads);
  if (cols.text < 0) return null;
  return { header, cols, rule };
}

function tableRow(line) {
  const raw = line.raw.split('\t').map((c) => c.trim());
  const grid = line.word?.grid;
  if (!grid) return { line, cells: raw };
  const cells = Array(grid.at(-1) + 1).fill('');
  raw.forEach((value, i) => {
    cells[grid[i]] = value;
  });
  return { line, cells };
}

const physicalColumn = (r, column) => (r.line.word?.grid ? r.line.word.grid.indexOf(column) : column);

// Word'de bir sayının benzersiz olması onu madde kimliği yapmaz. Açık
// kimlik başlığı ve elle eşleme bu sezgiden önce değerlendirilir.
function inferredId(body, column, header) {
  const vals = body.map((r) => r.cells[column]).filter(Boolean);
  if (body[0]?.line.word?.tableIndex) {
    if (/^(adet|miktar|qty|quantity|count)$/.test(norm(header))) return false;
    if (!vals.every((v) => WORD_ID_LINE.test(v) || (/\p{L}/u.test(v) && /\d/.test(v)))) return false;
  }
  return (
    vals.length >= Math.max(1, body.length * 0.5) &&
    vals.every((v) => v.length <= 24 && /^[\p{L}\p{N}_.\-/()]+$/u.test(v)) &&
    vals.filter((v) => /\d/.test(v)).length >= vals.length * 0.5 &&
    new Set(vals).size === vals.length
  );
}

// Keep ordinary Word grids as one information block. Use the same decision
// for the suggested column map so the UI cannot silently opt back into rows.
function supportingWordTable(rows) {
  if (!rows[0]?.line.word?.tableIndex) return false;
  if (rows.length === 1 && rows[0].line.word.imageOnly) return false;
  const heads = rows.slice(0, 3).flatMap((r) => r.cells.map(norm));
  if (heads.some((h) => REQ_TEXT_HEAD.test(h) || ID_HEAD.test(h))) return false;
  if (heads.some((h) => TEXT_HEAD.test(h)) && heads.some((h) => KIND_HEAD.test(h) || SECTION_HEAD.test(h)))
    return false;
  return !rows.some((r) => r.cells.some((v) => WORD_ID_LINE.test(v) || ID_CLAUSE_RE.test(v) || OBLIGATION_RE.test(v)));
}

function sectionRange(row, column) {
  const { raw, start } = row.line;
  const index = physicalColumn(row, column);
  const cells = raw.split('\t');
  const begin = start + cells.slice(0, index).reduce((size, cell) => size + cell.length + 1, 0);
  return { start: begin, end: begin + cells[index].length };
}

function tableBlock(block, ctx) {
  const rows = block.map(tableRow);
  const width = rows.reduce((max, r) => Math.max(max, r.cells.length), 0);
  const nonEmpty = (r) => r.cells.filter(Boolean).length;
  // 1) Anahtar kelimeli baslik satiri (ilk 3 satir icinde).
  let header = -1;
  let cols = null;
  let userMap = null;
  for (const rule of ctx.tableRules || []) {
    userMap = mapTableRule(rows, rule, ctx.xlsx);
    if (userMap) break;
  }
  const tableRule = userMap?.rule || null;
  if (!userMap && supportingWordTable(rows)) {
    ctx.table(block[0], block.at(-1));
    return;
  }
  if (userMap) {
    header = userMap.header;
    cols = userMap.cols;
    ctx.cr.hit(tableRule.id, 0);
  }
  for (let h = 0; !userMap && h < Math.min(3, rows.length - 1); h++) {
    const heads = rows[h].cells.map(norm);
    const textCol = heads.findIndex((x) => TEXT_HEAD.test(x));
    if (textCol >= 0) {
      header = h;
      cols = {
        text: textCol,
        id: heads.findIndex((x) => ID_HEAD.test(x)),
        kind: heads.findIndex((x) => KIND_HEAD.test(x)),
        section: heads.findIndex((x) => SECTION_HEAD.test(x)),
      };
      if (ctx.xlsx && !ctx.tableRules.length && REQ_TEXT_HEAD.test(heads[textCol])) {
        Object.assign(cols, workbookColumns(heads));
        if (cols.title === cols.section) cols.section = -1;
      }
      break;
    }
  }
  // 2) Sezgisel: ilk satir kisa etiketler + govdede uzun metin.
  const firstLooksHeader =
    header < 0 &&
    rows.length > 1 &&
    nonEmpty(rows[0]) >= 2 &&
    rows[0].cells.every((c) => c.length <= 40 && !OBLIGATION_RE.test(c)) &&
    rows.slice(1).some((r) => r.cells.some((c) => c.length > 40));
  const headerIndex = firstLooksHeader && !userMap ? 0 : header;
  const body = rows.slice(headerIndex + 1);
  // 2.3: ekranda eşlenmiş tablo ya da "Gereksinim / İster" başlıklı metin sütunu: satırlar gereksinimdir.
  const reqTable =
    Boolean(userMap && tableRule.rowsAreClauses) ||
    (header >= 0 && cols && REQ_TEXT_HEAD.test(norm(rows[header].cells[cols.text])));
  if (!cols) {
    const totals = Array.from({ length: width }, (_, c) => body.reduce((s, r) => s + (r.cells[c]?.length || 0), 0));
    const textCol = totals.indexOf(Math.max(...totals));
    const idCol = Array.from({ length: width }, (_, c) => c).find(
      (c) => c !== textCol && inferredId(body, c, rows[headerIndex]?.cells[c]),
    );
    const kindCol = Array.from({ length: width }, (_, c) => c).find(
      (c) =>
        c !== textCol &&
        c !== idCol &&
        body.filter((r) => kindValue(r.cells[c])).length >= Math.max(1, body.length * 0.6),
    );
    cols = { text: textCol, id: idCol ?? -1, kind: kindCol ?? -1, section: -1 };
  }
  const outline = ctx.xlsx && workbookOutline(cols, ctx.outlineLevel, ctx.heading, sectionRange);
  const sourceId = ctx.xlsx && cols.sourceId >= 0;
  for (const r of body) {
    const text = r.cells[cols.text] || '';
    const number = r.cells[sourceId ? cols.sourceId : cols.id] || '';
    const hint = r.line.word;
    const column = physicalColumn(r, cols.text) + 1;
    const withImage = hint?.tableImages?.includes(column);
    if (outline) outline(r);
    else if (cols.section >= 0 && r.cells[cols.section] && r.cells[cols.section] !== ctx.section())
      ctx.setSection(r.cells[cols.section], sectionRange(r, cols.section));
    const declared = cols.kind >= 0 ? kindValue(r.cells[cols.kind]) : null;
    const unknownKind = !declared && cols.kind >= 0 && Boolean(r.cells[cols.kind]);
    const placeholder = Boolean(text) && PLACEHOLDER_TEXT.test(norm(text));
    const implied = declared ? null : placeholder ? 'information' : reqTable ? 'requirement' : null;
    if (!text) {
      const only = r.cells.filter(Boolean);
      if (
        !outline &&
        !unknownKind &&
        only.length === 1 &&
        only[0] !== ctx.section() &&
        only[0].length < 100 &&
        !OBLIGATION_RE.test(only[0])
      )
        ctx.setSection(only[0], sectionRange(r, r.cells.findIndex(Boolean)));
      continue;
    }
    // Seyrek, kisa, zorunluluk dili olmayan satir: bolum basligi.
    if (
      declared === 'heading' ||
      (!declared &&
        !unknownKind &&
        !withImage &&
        !implied &&
        !(userMap && tableRule.rowsAreClauses) &&
        nonEmpty(r) <= 2 &&
        text.length < 80 &&
        !OBLIGATION_RE.test(text) &&
        (nonEmpty(r) === 1 || /^[\d.]+$/.test(r.cells[0] || '') || body.length > 3) &&
        !/[.;:]$/.test(text))
    ) {
      ctx.heading({
        text: [number, text].filter(Boolean).join(' '),
        clauseNo: number,
        start: r.line.start,
        end: r.line.end,
        rule: 'table-section',
      });
      continue;
    }
    let attrs = null;
    let labels = null;
    if (userMap?.cols.attributes.length) {
      for (const a of userMap.cols.attributes) {
        const v = r.cells[a.col];
        if (!v) continue;
        const target = a.target || `attribute:${a.key}`;
        attrs = attrs || {};
        attrs[target] = v;
        if (a.label && target.startsWith('attribute:')) (labels = labels || {})[target.slice(10)] = a.label;
      }
      ctx.cr.hit(tableRule.id);
    } else if (userMap) ctx.cr.hit(tableRule.id);
    const mapped = new Set([cols.text, cols.id, cols.section, ...(cols.attributes || []).map((a) => a.col)]);
    if (declared) mapped.add(cols.kind);
    const wordCell = hint?.tableIndex
      ? {
          table: hint.tableIndex,
          row: hint.rowIndex,
          column,
          unmapped: r.cells.filter((v, i) => v && !mapped.has(i)).length,
        }
      : undefined;
    ctx.item({
      kind: 'row',
      wordCell,
      clauseNo: number,
      xlsxSourceId: sourceId && Boolean(number),
      externalNo: r.cells[cols.external],
      title: r.cells[cols.title],
      text,
      start: r.line.start,
      end: r.line.end,
      declared,
      implied,
      captured: attrs,
      capturedLabels: labels,
    });
  }
  return rows[headerIndex]?.line.word;
}

/**
 * Metni aday maddelere boler.
 * @param {string} text
 * @param {{lineMeta?: Array, pageStarts?: number[], maxCandidates?: number}} opts
 * @returns {{ candidates: Array, stats: object }}
 */
export function splitClauses(text, opts = {}) {
  const src = String(text || '');
  const lines = toLines(src);
  const lineMeta = Array.isArray(opts.lineMeta) && opts.lineMeta.length === lines.length ? opts.lineMeta : null;
  // 7a: kullanici yakalama kurallari (captureRules.js). Verilmezse davranis birebir yerlesik.
  const cr = opts.rules ? compileRules(opts.rules) : null;
  const builtinClauses = !cr || cr.builtin.clauseNumbering;
  const builtinHeadings = !cr || cr.builtin.headings;
  if (lineMeta) {
    for (const [i, meta] of lineMeta.entries()) if (meta?.table) lines[i].word = meta;
  }
  const ignored = cr ? ignoredLines(lines, cr) : null;
  const userClause = (t) => {
    if (!cr) return null;
    for (const r of cr.clausePatterns) {
      const m = r.re.exec(t);
      if (!m) continue;
      const g = m.groups || {};
      const no = g.no ?? m[1] ?? '';
      const body = g.text ?? (m[2] !== undefined ? m[2] : t.slice(m[0].length));
      if (!String(body).trim()) continue;
      return { rule: r, no: String(no).trim(), body: String(body).trim() };
    }
    return null;
  };
  const isIdClause = (t) => builtinClauses && ID_CLAUSE_RE.test(t);
  const isClause = (t) => builtinClauses && CLAUSE_RE.test(t);
  const isClauseStart = (t) =>
    isIdClause(t) || isClause(t) || Boolean(userClause(t)) || (lineMeta && builtinClauses && WORD_ID_LINE.test(t));
  const userHeading = (t, meta) => {
    if (!cr) return null;
    const style = meta?.style ? String(meta.style).toLocaleLowerCase('tr') : null;
    if (style)
      for (const r of cr.headingStyles) if (r.style === style || r.styleId === meta.styleId?.toLowerCase()) return r;
    for (const r of cr.headingPatterns) if (r.re.test(t)) return r;
    return null;
  };
  // DOCX baslik stilleri kullanilmissa basliklar YALNIZ stilden okunur; hic
  // stil yoksa (elle numaralandirilmis Word belgesi) metin sezgileri devrede.
  const styleHeadings = Boolean(lineMeta?.some((m) => m?.headingLevel));
  const wordBoundary = (k) =>
    lineMeta?.[k]?.frontBoundary ||
    lineMeta?.[k]?.wordImage ||
    lineMeta?.[k]?.wordFormat ||
    lineMeta?.[k]?.toc ||
    (lineMeta && KEYWORD_HEADING_RE.test(lines[k].raw.trim()));
  // 2.3: Word belgesinde (satır ipuçları var) yalnız gerçek tablo satırı tablodur; sekmeli paragraf
  // (kısaltma listesi "AMOP<sekme>: …", içindekiler "1<sekme>GİRİŞ<sekme>3") düz paragraftır.
  const isTableLine = (k) => (lineMeta ? Boolean(lineMeta[k]?.table) : lines[k].raw.includes('\t'));
  const max = opts.maxCandidates ?? 5000;
  const out = [];
  const headings = []; // { level, text, clauseNo }
  let lastClauseNo = '';
  let seq = 0;
  const headingPath = () => headings.map((h) => h.text);
  const currentHeadingNo = () => {
    for (let i = headings.length - 1; i >= 0; i--) if (headings[i].clauseNo) return headings[i].clauseNo;
    return '';
  };
  const push = (c) => {
    if (out.length >= max)
      throw Object.assign(new Error(`Aday madde sınırı aşıldı (${max}).`), { code: 'TOO_MANY_CANDIDATES' });
    if (cr && c.classification !== 'heading') applyUserRules(c, cr, lineMeta?.[lineIndexOf(lines, c.start)]);
    if (c.externalNo) {
      c.attributes = { ...c.attributes, external_id: c.externalNo };
      c.attributeLabels = { ...c.attributeLabels, external_id: 'Harici No' };
    }
    const body = src.slice(c.start, c.end);
    const end = c.start + body.trimEnd().length;
    const lead = body.length - body.trimStart().length;
    out.push({
      id: `c${seq}`,
      seq: seq++,
      kind: c.kind,
      clauseNo: c.clauseNo || '',
      fullClauseNo: c.fullClauseNo || c.clauseNo || '',
      level: c.level ?? null,
      headingPath: c.headingPath ?? headingPath(),
      section: (c.headingPath ?? headingPath()).at(-1) || '',
      page: pageOf(opts.pageStarts, c.start + lead),
      text: c.wordTable ? c.text : squash(c.text),
      start: c.start + lead,
      end,
      title: c.title || (c.classification === 'heading' ? squash(c.text).slice(0, 500) : deriveTitle(c.text)),
      ...(c.title ? { explicitTitle: true } : {}),
      ...(c.xlsxSourceId ? { xlsxSourceId: true } : {}),
      classification: c.classification,
      confidence: c.confidence,
      rule: c.rule,
      rules: c.rules || [c.rule],
      decision: null,
      ...(c.docTitle ? { docTitle: true } : {}),
      ...(c.list ? { list: c.list } : {}),
      ...(c.wordCell ? { wordCell: c.wordCell } : {}),
      ...(c.wordTable ? { wordTable: c.wordTable } : {}),
      ...(c.attributes ? { attributes: c.attributes } : {}),
      ...(c.attributeLabels ? { attributeLabels: c.attributeLabels } : {}),
      ...(c.plannedVerificationMethod ? { plannedVerificationMethod: c.plannedVerificationMethod } : {}),
      ...(c.capturedBy ? { capturedBy: c.capturedBy } : {}),
    });
  };
  const openHeading = ({ text: t, clauseNo = '', level, start, end, rule, docTitle }) => {
    const workbookHeading = opts.xlsx && rule === 'table-section';
    const num = workbookHeading ? clauseNo : String(clauseNo || '').replace(/[.)]$/, '');
    const lvl = level ?? (num && /^\d+(\.\d+)*$/.test(num) ? num.split('.').length : Math.min(headings.length + 1, 6));
    while (headings.length && headings[headings.length - 1].level >= lvl) headings.pop();
    const textOnly =
      workbookHeading && level
        ? squash(t)
        : squash(t).replace(new RegExp(`^${num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[.)]?\\s+`), '');
    push({
      kind: 'heading',
      clauseNo: num,
      level: lvl,
      text: textOnly || squash(t),
      start,
      end,
      headingPath: headingPath(),
      docTitle,
      classification: 'heading',
      confidence: rule === 'docx-style' || rule === 'sheet' || rule === 'markdown' ? 0.95 : 0.85,
      rule,
    });
    headings.push({ level: lvl, text: textOnly || squash(t), clauseNo: num });
    if (num && !workbookHeading) lastClauseNo = num;
  };
  const fullNo = (number) => {
    const n = String(number || '')
      .replace(/[.)]$/, '')
      .replace(/^\(/, '');
    if (!n) return '';
    if (/^\d+(\.\d+)+$/.test(n) || /^\p{Lu}{2,8}[-_]/u.test(n)) return n;
    // 2.3: "Gereksinim 96", "REQ 12" gibi sözcüklü kimlik kendi başına tamdır; bölüm numarası eklenmez
    // ("5.Gereksinim 96" olmaz). Tek harf (a) ve Roma rakamı (iv) alt madde sayılmaya devam eder.
    if (/\p{L}{2,}/u.test(n) && !/^[ivxlcdm]+$/i.test(n)) return n;
    const parent = lastClauseNo || currentHeadingNo();
    return parent ? `${parent}.${n}` : n;
  };
  const item = ({
    kind,
    clauseNo = '',
    text: t,
    start,
    end,
    declared = null,
    implied = null,
    captured = null,
    capturedLabels = null,
    wordCell,
    title,
    xlsxSourceId,
    externalNo,
    absolute = false,
    rule = null,
    list,
  }) => {
    const numbered = Boolean(clauseNo);
    const c = classifyText(t, { numbered, tableRow: kind === 'row' }, cr);
    if (captured) c.captured = captured;
    if (capturedLabels) c.capturedLabels = capturedLabels;
    if (rule) {
      c.rules = [`user:${rule.id}`, ...c.rules];
      c.capturedBy = [`user:${rule.id}`];
    }
    if (declared === 'requirement' || declared === 'information') {
      c.classification = declared;
      c.confidence = 0.95;
      c.rule = 'table-type-column';
      c.rules = ['table-type-column', ...c.rules];
    } else if (implied) {
      const rule = implied === 'requirement' ? 'table-requirement-column' : 'placeholder';
      c.classification = implied;
      c.confidence = Math.max(c.confidence || 0, 0.9);
      c.rule = rule;
      c.rules = [rule, ...c.rules];
    }
    const n = xlsxSourceId
      ? clauseNo
      : String(clauseNo || '')
          .replace(/[.)]$/, '')
          .replace(/^\(/, '');
    const full = absolute || xlsxSourceId ? n : fullNo(clauseNo);
    push({
      kind,
      clauseNo: n,
      fullClauseNo: full,
      text: t,
      start,
      end,
      wordCell,
      title,
      xlsxSourceId,
      externalNo,
      list,
      ...c,
    });
    if (!xlsxSourceId && n && /^\d+(\.\d+)+$/.test(n)) lastClauseNo = n;
  };

  // Bir Word paragrafında satır sonu olabilir. Adayın kaynaktaki aralığını
  // değiştirmeden kodunu ayır, yok sayılan satırları yeniden ekleme.
  const wordParagraph = (index, count) => {
    const last = Math.min(lines.length - 1, index + (count || 1) - 1);
    for (let k = index; k <= last; k++) if (ignored?.has(k)) return index;
    const start = lines[index].start;
    const end = lines[last].end;
    const text = squash(src.slice(start, end));
    const custom = userClause(text);
    const id = !custom && builtinClauses ? ID_CLAUSE_RE.exec(text) : null;
    const match = id || (!custom && builtinClauses ? CLAUSE_RE.exec(text) : null);
    if (custom) cr.hit(custom.rule.id);
    const no = custom?.no ?? match?.[1] ?? '';
    item({
      kind: id || custom?.rule.idLike ? 'id-clause' : custom || match ? 'clause' : 'paragraph',
      clauseNo: BULLET_RE.test(no) ? '' : no,
      ...(BULLET_RE.test(no) ? { list: 'bullet' } : {}),
      text: custom?.body ?? match?.[2] ?? text,
      start,
      end,
      absolute: Boolean(custom?.rule.absolute),
      rule: custom?.rule,
    });
    return last + 1;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.raw.trim();
    if (!trimmed || ignored?.has(i)) {
      i++;
      continue;
    }
    const meta = lineMeta?.[i];
    // 2.3: Word içindekiler satırı ("1<sekme>GİRİŞ<sekme>3") madde ya da başlık değildir.
    if (meta?.toc) {
      i++;
      continue;
    }
    // Keep the exact range of a Word paragraph that owns a drawing. Merging
    // its neighbours or splitting its sentences would lose image ownership.
    if (meta?.wordImage && !(builtinHeadings && meta.headingLevel) && !userHeading(trimmed, meta)) {
      if (meta.imageOnly) {
        push({
          kind: 'paragraph',
          text: trimmed,
          start: line.start,
          end: line.end,
          classification: 'information',
          confidence: 1,
          rule: 'placeholder',
        });
        i++;
        continue;
      }
      const nextIndex = wordParagraph(i, meta.wordImageLines);
      if (nextIndex > i) {
        i = nextIndex;
        continue;
      }
    }
    // 7a: kullanici baslik kurali (stil adi ya da desen).
    const uh = userHeading(trimmed, meta);
    if (uh && trimmed.length <= 200) {
      const m = NUMBERED_HEADING_RE.exec(trimmed);
      cr.hit(uh.id);
      openHeading({
        text: trimmed,
        clauseNo: m ? m[1] : '',
        level: uh.level ?? meta?.headingLevel ?? undefined,
        start: line.start,
        end: line.end,
        rule: `user:${uh.id}`,
      });
      i++;
      continue;
    }
    // Sayfa adi (XLSX metni "# Sayfa") ve markdown basligi.
    const md = !meta?.table && /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (md) {
      openHeading({
        text: md[2],
        level: md[1].length,
        start: line.start,
        end: line.end,
        rule: md[1].length === 1 && !lineMeta ? 'sheet' : 'markdown',
      });
      i++;
      continue;
    }
    // --- Tablo blogu: ardisik sekmeli satirlar --------------------------------
    if (isTableLine(i)) {
      const block = [];
      while (
        i < lines.length &&
        isTableLine(i) &&
        lineMeta?.[i]?.tableIndex === meta?.tableIndex &&
        (lines[i].raw.trim() || meta?.tableIndex) &&
        !ignored?.has(i)
      ) {
        block.push(lines[i]);
        i++;
      }
      const first = out.length;
      const header = tableBlock(block, {
        xlsx: opts.xlsx === true,
        outlineLevel: headings.length ? 2 : 1,
        table: (a, b) =>
          push({
            kind: 'row',
            text: src.slice(a.start, b.end),
            start: a.start,
            end: b.end,
            classification: 'information',
            confidence: 1,
            rule: 'word-table',
            wordTable: { index: a.word.tableIndex, first: a.word.rowIndex, last: b.word.rowIndex, whole: true },
          }),
        section: () => headings.at(-1)?.text,
        setSection: (t, range) =>
          openHeading({
            text: t,
            level: Math.min(9, (headings.at(-1)?.level ?? 0) + 1),
            ...range,
            rule: 'table-section',
          }),
        heading: openHeading,
        item,
        tableRules: cr?.tables || [],
        cr,
      });
      // İşçi sınırından yalnız seçilen başlığın konumunu geçir. İlk adaydan
      // önce metin sütunu boş olan veri satırları da bulunabilir.
      if (header?.tableIndex && out[first]) out[first].wordHeader = { table: header.tableIndex, row: header.rowIndex };
      continue;
    }
    // --- DOCX baslik stili ----------------------------------------------------
    if (builtinHeadings && meta?.headingLevel && trimmed.length <= 20000) {
      let heading = trimmed;
      const m = NUMBERED_HEADING_RE.exec(heading);
      // Word numarası ve yazılan numara aynıysa ikincisini yalnız aday
      // başlığından çıkar. Saklı kaynak alıntısındaki iki numara da kalır.
      if (m && meta.wordNumber === m[1]) {
        const manual = NUMBERED_HEADING_RE.exec(m[2]);
        if (manual && manual[1].replace(/\.$/, '') === m[1].replace(/\.$/, '')) heading = m[2];
      }
      openHeading({
        text: heading,
        clauseNo: m ? m[1] : '',
        level: meta.headingLevel,
        start: line.start,
        end: line.end,
        rule: 'docx-style',
        docTitle: Boolean(meta.titleStyle),
      });
      i++;
      continue;
    }
    // --- Basliklar -------------------------------------------------------------
    const numberedHeading = NUMBERED_HEADING_RE.exec(trimmed);
    const nextRaw = lines[i + 1]?.raw ?? '';
    const next = nextRaw.trim();
    const wrapped = Boolean(
      next &&
      !nextRaw.includes('\t') &&
      !isClauseStart(next) &&
      !(NUMBERED_HEADING_RE.test(next) && isHeadingText(next)) &&
      !isAllCaps(next) &&
      !/^#{1,6}\s/.test(next) &&
      /^[a-zçğıöşü0-9(±%,;)]/.test(next),
    );
    const uc0 = userClause(trimmed);
    const wordId = lineMeta && builtinClauses && !uc0 && WORD_ID_LINE.exec(trimmed);
    if (wordId) {
      // Kimlik tek başına bir gereksinim metni değildir. Sonraki paragrafı
      // kendiliğinden sahiplenmeden ayıklama için ayrı tut.
      push({
        kind: /^\d/.test(wordId[1]) ? 'clause' : 'id-clause',
        clauseNo: wordId[1],
        text: trimmed,
        start: line.start,
        end: line.end,
        classification: 'information',
        confidence: 0.5,
        rule: 'no-obligation',
      });
      i++;
      continue;
    }
    const implicitHeading = builtinHeadings && !meta?.bodyLevel && !uc0 && !(lineMeta && isIdClause(trimmed));
    if (
      implicitHeading &&
      numberedHeading &&
      isHeadingText(numberedHeading[2]) &&
      !wrapped &&
      !styleHeadings &&
      !(lineMeta && MEASURE_RE.test(trimmed))
    ) {
      openHeading({
        text: trimmed,
        clauseNo: numberedHeading[1],
        start: line.start,
        end: line.end,
        rule: 'numbered-heading',
      });
      i++;
      continue;
    }
    if (implicitHeading && KEYWORD_HEADING_RE.test(trimmed) && trimmed.length <= 90 && !OBLIGATION_RE.test(trimmed)) {
      openHeading({ text: trimmed, level: 1, start: line.start, end: line.end, rule: 'keyword-heading' });
      i++;
      continue;
    }
    if (implicitHeading && isAllCaps(trimmed) && !styleHeadings && !(lineMeta && MEASURE_RE.test(trimmed))) {
      openHeading({
        text: trimmed,
        level: Math.max(1, headings.length ? headings.at(-1).level : 1),
        start: line.start,
        end: line.end,
        rule: 'all-caps',
      });
      i++;
      continue;
    }
    if (meta?.wordFormat) {
      const nextIndex = wordParagraph(i, meta.wordLines);
      if (nextIndex > i) {
        i = nextIndex;
        continue;
      }
    }
    // --- Kimlikli / numarali madde (+ devam satirlari) -------------------------
    const uc = uc0;
    const idm = !uc && builtinClauses ? ID_CLAUSE_RE.exec(trimmed) : null;
    const cm = !uc && !idm && builtinClauses ? CLAUSE_RE.exec(trimmed) : null;
    if (uc || idm || cm) {
      if (uc) cr.hit(uc.rule.id);
      const number = uc ? uc.no : idm ? idm[1] : cm[1];
      let body = uc ? uc.body : idm ? idm[2] : cm[2];
      let end = line.end;
      let j = i + 1;
      while (j < lines.length) {
        const nr = lines[j].raw;
        const n = nr.trim();
        if (
          !n ||
          nr.includes('\t') ||
          lineMeta?.[j]?.table ||
          lineMeta?.[j]?.headingLevel ||
          wordBoundary(j) ||
          ignored?.has(j)
        )
          break;
        if (isClauseStart(n)) break;
        if (cr && userHeading(n, lineMeta?.[j])) break;
        // 7a: kural kullanilirken Word stili degisen satir yeni paragraftir.
        if (cr?.styleAware && lineMeta && (lineMeta[j]?.style || null) !== (lineMeta[i]?.style || null)) break;
        if (NUMBERED_HEADING_RE.test(n) && isHeadingText(n)) break;
        if (isAllCaps(n) || /^#{1,6}\s/.test(n)) break;
        if (/[.!?]$/.test(body.trim()) && /^[A-ZÇĞİÖŞÜ]/.test(n)) break;
        body += ` ${n}`;
        end = lines[j].end;
        j++;
      }
      item({
        kind: idm || uc?.rule.idLike ? 'id-clause' : 'clause',
        clauseNo: BULLET_RE.test(number) ? '' : number,
        ...(BULLET_RE.test(number) ? { list: 'bullet' } : {}),
        text: body,
        start: line.start,
        end,
        absolute: Boolean(uc?.rule.absolute),
        rule: uc ? uc.rule : null,
      });
      i = j;
      continue;
    }
    // --- Numarasiz paragraf -----------------------------------------------------
    const pStart = line.start;
    let pEnd = line.end;
    let j = i + 1;
    while (j < lines.length) {
      const nr = lines[j].raw;
      const n = nr.trim();
      if (
        !n ||
        nr.includes('\t') ||
        lineMeta?.[j]?.table ||
        lineMeta?.[j]?.headingLevel ||
        wordBoundary(j) ||
        ignored?.has(j)
      )
        break;
      if (isClauseStart(n)) break;
      if (cr && userHeading(n, lineMeta?.[j])) break;
      // 7a: kural kullanilirken Word stili degisen satir yeni paragraftir.
      if (cr?.styleAware && lineMeta && (lineMeta[j]?.style || null) !== (lineMeta[i]?.style || null)) break;
      if (isAllCaps(n) || /^#{1,6}\s/.test(n)) break;
      if (NUMBERED_HEADING_RE.test(n) && isHeadingText(n)) break;
      pEnd = lines[j].end;
      j++;
    }
    const para = src.slice(pStart, pEnd);
    // Cumlelere ayir: her zorunluluk cumlesi ayri aday; ardisik bilgi cumleleri tek aday.
    const bounds = [...[...para.matchAll(SENTENCE_SPLIT)].map((m) => m.index), para.length];
    const pieces = [];
    let last = 0;
    for (const cut of bounds) {
      const piece = para.slice(last, cut);
      if (piece.trim()) pieces.push({ s: pStart + last, e: pStart + cut, req: OBLIGATION_RE.test(piece) });
      last = cut;
    }
    const groups = [];
    for (const p of pieces) {
      const prev = groups.at(-1);
      if (prev && !prev.req && !p.req) prev.e = p.e;
      else groups.push({ ...p });
    }
    for (const g of groups)
      item({ kind: groups.length > 1 ? 'sentence' : 'paragraph', text: src.slice(g.s, g.e), start: g.s, end: g.e });
    i = j;
  }
  const stats = { total: out.length, requirement: 0, information: 0, heading: 0, withPage: 0 };
  for (const c of out) {
    stats[c.classification] += 1;
    if (c.page) stats.withPage += 1;
  }
  if (cr) {
    const builtin = {};
    for (const c of out) if (!String(c.rule).startsWith('user:')) builtin[c.rule] = (builtin[c.rule] || 0) + 1;
    stats.rules = cr.list.map((r) => ({ id: r.id, kind: r.kind, hits: cr.hits.get(r.id) || 0 }));
    stats.builtinRules = builtin;
    stats.ignored = [...ignored]
      .sort((a, b) => a - b)
      .slice(0, 500)
      .map((k) => ({
        line: k + 1,
        start: lines[k].start,
        end: lines[k].end,
        text: lines[k].raw.trim().slice(0, 200),
        rule: cr.ignoredBy.get(k) || null,
      }));
    stats.ignoredTotal = ignored.size;
  }
  return { candidates: out, stats };
}

// ---------------------------------------------------------------------------
//  7a: kullanici kurallari yardimcilari (saf)
// ---------------------------------------------------------------------------
function lineIndexOf(lines, pos) {
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid].start <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const TOC_LINE_RE = /^(.{2,160}?)(?:\s*[.·…_]{3,}\s*|\t+)(\d{1,4})$/;
const TOC_TITLE_RE = /^(içindekiler|icindekiler|contents|table of contents)$/i;
const REV_HEAD_RE = /(revizyon|rev\.?|değişiklik|degisiklik|revision|sürüm|surum|version)/i;
const DATE_HEAD_RE = /(tarih|date)/i;
const repeatKey = (s) => s.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');

/** Yok sayilacak satir indisleri (kural kimligiyle). */
function ignoredLines(lines, cr) {
  const out = new Set();
  const mark = (k, id) => {
    if (out.has(k)) return;
    out.add(k);
    cr.ignoredBy.set(k, id);
    cr.hit(id);
  };
  for (const r of cr.ignore) {
    if (r.kind === 'pattern') {
      lines.forEach((l, k) => {
        const t = l.raw.trim();
        if (t && r.re.test(t)) mark(k, r.id);
      });
    } else if (r.kind === 'repeatedLine') {
      const count = new Map();
      for (const l of lines) {
        const t = l.raw.trim();
        if (t && t.length <= 100) count.set(repeatKey(t), (count.get(repeatKey(t)) || 0) + 1);
      }
      lines.forEach((l, k) => {
        const t = l.raw.trim();
        if (t && t.length <= 100 && count.get(repeatKey(t)) >= r.minRepeats) mark(k, r.id);
      });
    } else if (r.kind === 'toc') {
      lines.forEach((l, k) => {
        const t = l.raw.trim();
        if (t && (TOC_TITLE_RE.test(t.toLocaleLowerCase('tr')) || TOC_LINE_RE.test(t))) mark(k, r.id);
      });
    } else if (r.kind === 'revisionTable') {
      for (let k = 0; k < lines.length; k++) {
        if (!lines[k].raw.includes('\t')) continue;
        const start = k;
        while (
          k < lines.length &&
          lines[k].word?.tableIndex === lines[start].word?.tableIndex &&
          lines[k].raw.includes('\t') &&
          lines[k].raw.trim()
        )
          k++;
        const head = lines[start].raw;
        if (REV_HEAD_RE.test(head) && DATE_HEAD_RE.test(head)) for (let x = start; x < k; x++) mark(x, r.id);
        if (k > start) k--;
      }
    }
  }
  return out;
}

/** Siniflandirma geçersiz kilma + satir ici oznitelik yakalama (aday nesnesini gunceller). */
function applyUserRules(c, cr, meta) {
  const style = meta?.style ? String(meta.style).toLocaleLowerCase('tr') : null;
  for (const r of cr.classify) {
    const hitStyle = r.style && style && r.style === style;
    const hitText = r.re && r.re.test(squash(c.text));
    if (!hitStyle && !hitText) continue;
    c.classification = r.as;
    c.confidence = 0.99;
    c.rule = `user:${r.id}`;
    c.rules = [`user:${r.id}`, ...(c.rules || []).filter((x) => x !== `user:${r.id}`)];
    cr.hit(r.id);
    break;
  }
  const attrs = {};
  let method = null;
  const take = (target, value) => {
    const v = String(value ?? '').trim();
    if (!v) return;
    if (target === 'plannedVerificationMethod') {
      const m = methodKey(v);
      if (m) method = m;
    } else if (target.startsWith('attribute:')) attrs[target.slice(10)] = v;
  };
  for (const [target, value] of Object.entries(c.captured || {})) take(target, value);
  let text = c.text;
  for (const r of cr.attributes) {
    r.re.lastIndex = 0;
    const m = r.re.exec(text);
    if (!m) continue;
    take(r.target, m.groups?.value ?? m[1] ?? m[0]);
    if (r.strip) text = (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trim();
    cr.hit(r.id);
  }
  delete c.captured;
  const labels = c.capturedLabels;
  delete c.capturedLabels;
  if (text !== c.text && text) {
    c.text = text;
  }
  if (Object.keys(attrs).length) {
    c.attributes = attrs;
    if (labels) {
      const kept = Object.fromEntries(Object.entries(labels).filter(([k]) => k in attrs));
      if (Object.keys(kept).length) c.attributeLabels = kept;
    }
  }
  if (method) c.plannedVerificationMethod = method;
}

// Kanonik sira chainCommon.PLANNED_METHODS ile aynidir (bu dosya saf kalir, ice aktarmaz).
const METHOD_KEYS = [
  ['T', /^(t|test|testing|deney)$/i],
  ['D', /^(d|g|gösterim|gosterim|demonstration|demo|gösteri)$/i],
  ['A', /^(a|analiz|analysis|analizi)$/i],
  ['C', /^(c|ub|coc|uygunluk belgesi|certificate of conformance)$/i],
  ['I', /^(i|m|muayene|inspection|inceleme|denetim)$/i],
  ['E', /^(e|çbe|cbe|dce)$/i],
];
/** "T, A" / "Test/Analiz" -> "T,A" (kanonik sirada); taninmayan parca yok sayilir. */
export function methodKey(v) {
  const whole = String(v)
    .trim()
    .replace(/çizimler\s*,\s*bağlantılar\s*,\s*ekipman|drawings\s*,\s*connections\s*,\s*equipment/giu, 'E');
  const parts = METHOD_KEYS.some(([, re]) => re.test(whole)) ? [whole] : whole.split(/[,;/|+]/);
  const found = METHOD_KEYS.filter(([, re]) => parts.some((part) => re.test(part.trim()))).map(([k]) => k);
  return found.length ? found.join(',') : null;
}

/** Karsilastirma anahtari icin metin normallestirme (HTML/bosluk/noktalama/harf). */
export function normalizeForMatch(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .toLocaleLowerCase('tr')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// --- 2.2: İçe aktarma ekranı için tablo özeti ------------------------------------
const TABLE_GROUP_LIMIT = 20;
const SAMPLE_ROWS = 3;
const cellCut = (v) => (v.length > 80 ? `${v.slice(0, 79)}…` : v);
/** Sütun başlığından öznitelik anahtarı: "Doğrulanacağı Faz" -> "dogrulanacagi_faz". */
export const attributeKeyOf = (header, index = 0) =>
  norm(header)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || `sutun_${index + 1}`;

function proposeColumns(rows, xlsx) {
  let header = -1;
  for (let h = 0; h < Math.min(3, rows.length - 1); h++) {
    const heads = rows[h].cells.map(norm);
    if (heads.some((x) => TEXT_HEAD.test(x))) {
      header = h;
      break;
    }
  }
  if (header < 0 && rows.length > 1) {
    const first = rows[0].cells;
    const nonEmpty = first.filter(Boolean).length;
    const shortLabels = first.every((c) => c.length <= 40 && !OBLIGATION_RE.test(c));
    const longBody = rows.slice(1).some((r) => r.cells.some((c) => c.length > 40));
    if (nonEmpty >= 2 && shortLabels && longBody) header = 0;
  }
  if (header < 0) return null;
  const headerCells = rows[header].cells;
  const body = rows.slice(header + 1);
  const width = Math.max(headerCells.length, ...body.map((r) => r.cells.length));
  const heads = Array.from({ length: width }, (_, i) => norm(headerCells[i] || ''));
  const avg = (i) => {
    const vals = body.map((r) => r.cells[i] || '').filter(Boolean);
    return vals.length ? vals.reduce((s, v) => s + v.length, 0) / vals.length : 0;
  };
  const filled = (i) => body.some((r) => r.cells[i]);
  const roles = Array(width).fill(null);
  const textCands = heads.map((h, i) => i).filter((i) => TEXT_HEAD.test(heads[i]) && filled(i));
  const pool = textCands.length ? textCands : heads.map((h, i) => i).filter((i) => filled(i));
  const text = pool.sort((a, b) => avg(b) - avg(a) || a - b)[0];
  if (text === undefined) return null;
  roles[text] = 'text';
  const { external = -1, ...workbook } = xlsx && REQ_TEXT_HEAD.test(heads[text]) ? workbookColumns(heads) : {};
  for (const [role, i] of Object.entries(workbook)) roles[i] = role;
  if (external >= 0 && !roles[external]) roles[external] = 'attribute';
  const pick = (re, role) => {
    const i = heads.findIndex((h, k) => roles[k] === null && re.test(h));
    if (i >= 0) roles[i] = role;
  };
  if (!roles.includes('sourceId')) pick(ID_HEAD, 'id');
  pick(KIND_HEAD, 'kind');
  if (workbook.parentHeading == null && workbook.childHeading == null) pick(SECTION_HEAD, 'section');
  pick(METHOD_HEAD, 'method');
  if (!roles.includes('id') && !roles.includes('sourceId') && external < 0) {
    const idCol = heads.findIndex((h, c) => roles[c] === null && inferredId(body, c, h));
    if (idCol >= 0) roles[idCol] = 'id';
  }
  for (let i = 0; i < width; i++) if (roles[i] === null) roles[i] = filled(i) ? 'attribute' : 'ignore';
  const counts = new Map();
  for (const h of heads) counts.set(h, (counts.get(h) || 0) + 1);
  const columns = roles.map((role, i) => {
    const label = String(headerCells[i] || '').trim();
    const unique = Boolean(heads[i]) && counts.get(heads[i]) === 1;
    return {
      index: i,
      header: label,
      // Sütun başlıkla anılır; boş ya da yinelenen başlıkta 1-tabanlı sıra kullanılır.
      ref: unique ? label : i + 1,
      role,
      ...(role === 'attribute'
        ? { key: i === external ? 'external_id' : attributeKeyOf(label, i), label: label || `Sütun ${i + 1}` }
        : {}),
    };
  });
  const revisionLike = heads.filter((h) => REVISION_HEAD.test(h)).length >= 2;
  return {
    signature: heads.join('|'),
    headerRow: header,
    headers: headerCells.slice(0, width).concat(Array(Math.max(0, width - headerCells.length)).fill('')),
    columns,
    bodyRows: body.length,
    sample: body.slice(0, SAMPLE_ROWS).map((r) => Array.from({ length: width }, (_, i) => cellCut(r.cells[i] || ''))),
    revisionLike,
  };
}

/**
 * Metindeki başlık satırlı tabloları, aynı başlıklılar tek grupta olacak biçimde özetler ve her sütun
 * için rol önerir (id | text | kind | section | method | attribute | ignore). Saf; içe aktarma
 * ekranının "Tablo sütunları" bölümü bunu gösterir, seçilen eşleme `tables` kuralı olarak geri gelir.
 */
export function describeTables(text, opts = {}) {
  const lines = toLines(String(text || ''));
  const lineMeta = Array.isArray(opts.lineMeta) && opts.lineMeta.length === lines.length ? opts.lineMeta : null;
  const groups = new Map();
  let truncated = false;
  for (let i = 0; i < lines.length; i++) {
    const isRow = (k) => (lineMeta ? lineMeta[k]?.table : lines[k].raw.includes('\t')) && lines[k].raw.trim();
    if (!isRow(i)) continue;
    const start = i;
    const block = [];
    while (i < lines.length && isRow(i) && lineMeta?.[i]?.tableIndex === lineMeta?.[start]?.tableIndex) {
      block.push({ ...lines[i], word: lineMeta?.[i] });
      i++;
    }
    i--;
    if (block.length > 500) truncated = true;
    const rows = block.slice(0, 500).map(tableRow);
    const p = proposeColumns(rows, opts.xlsx === true);
    if (!p) continue;
    const g = groups.get(p.signature);
    if (g) {
      g.tables += 1;
      g.bodyRows += p.bodyRows;
      continue;
    }
    if (groups.size >= TABLE_GROUP_LIMIT) {
      truncated = true;
      continue;
    }
    groups.set(p.signature, {
      id: `t${groups.size + 1}`,
      line: start + p.headerRow + 1,
      tables: 1,
      headers: p.headers,
      columns: p.columns,
      bodyRows: p.bodyRows,
      sample: p.sample,
      suggested: !p.revisionLike && !supportingWordTable(rows) && p.columns.some((c) => c.role === 'text'),
      revisionLike: p.revisionLike,
    });
  }
  return { tables: [...groups.values()], truncated };
}
