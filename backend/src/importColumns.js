// ============================================================================
//  importColumns.js  —  Gereksinim tablosu ice almada KOLON TANIMA (saf fonksiyonlar).
//  Tablo aktarimi icin: baslik satiri
//  tespiti, baslik sozlugu (TR/EN/DOORS), icerik tabanli cikarim, kolon basina
//  guven duzeyi, cekirdek alan disindaki kolonlar icin OTOMATIK oznitelik onerisi
//  (veri tipi cikarimi dahil). Veritabani/Express bagimliligi YOKTUR.
// ============================================================================
import { REQ_TYPE } from './constants.js';

// Turkce/Ingilizce karsilastirma anahtari: kucuk harf (tr), aksan/noktalama/bosluk yok.
export const normalizeKey = (value) =>
  String(value ?? '')
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '');

/** Baslik hucresini tek satira indirir (hucre ici satir sonlari, cift bosluk). */
export const cleanHeader = (value) =>
  String(value ?? '')
    .replaceAll('\u0000', '')
    .replace(/\s+/g, ' ')
    .trim();

// Rol -> [normalize edilmis takma adlar]. Sira onemli degildir; agirlik ROLE_WEIGHT'te.
const ROLE_ALIASES = {
  code: ['kod', 'code', 'textid', 'gereksinimkodu', 'requirementcode', 'reqcode'],
  id: [
    'gereksinimno',
    'gereksinimid',
    'gereksinimnumarasi',
    'isterno',
    'isterid',
    'isternumarasi',
    'reqid',
    'reqno',
    'requirementid',
    'requirementno',
    'requirementnumber',
    'id',
    'objectidentifier',
    'absolutenumber',
    'kimlik',
    'tanimlayici',
    'identifier',
  ],
  number: [
    'maddeno',
    'maddenumarasi',
    'bolumno',
    'bolum',
    'sirano',
    'sira',
    'no',
    'numara',
    'section',
    'sectionno',
    'sectionnumber',
    'paragraph',
    'paragrafno',
    'objectnumber',
    'madde',
    'clause',
    'clauseno',
    'item',
    'itemno',
    'satirno',
  ],
  title: [
    'baslik',
    // 2b-2: "Bu gorunumu Excel'e aktar" dosyasinin baslik sutunu (UI etiketi).
    'basliktanim',
    'baslikmetin',
    'title',
    'ad',
    'adi',
    'isim',
    'konu',
    'objectheading',
    'heading',
    'kisabaslik',
    'gereksinimbasligi',
    'gereksinimadi',
    'name',
    'subject',
    'summary',
    'ozet',
    'isterbasligi',
  ],
  description: [
    'tanim',
    'tanimi',
    'aciklama',
    'aciklamasi',
    'gereksinimmetni',
    'gereksinimaciklamasi',
    'gereksinimtanimi',
    'gereksinimifadesi',
    'gereksinimcumlesi',
    'metin',
    'metni',
    'description',
    'requirementtext',
    'requirementstatement',
    'requirementdescription',
    'requirement',
    'statement',
    'gereksinim',
    'ister',
    'istermetni',
    'isteraciklamasi',
    'istertanimi',
    'objecttext',
    'shallstatement',
    'shall',
    'text',
    'icerik',
    'ifade',
    'content',
  ],
  type: [
    'tip',
    'tipi',
    'tur',
    'turu',
    'type',
    'gereksinimtipi',
    'gereksinimturu',
    'requirementtype',
    'seviye',
    'level',
    'gereksinimseviyesi',
    'requirementlevel',
    'kategori',
  ],
  parent: [
    'ustgereksinim',
    'ustgereksinimno',
    'ustgereksinimid',
    'ustgereksinimkodu',
    'ust',
    'ustmadde',
    'ustno',
    'ustkod',
    'ustid',
    'parent',
    'parentid',
    'parentreq',
    'parentrequirement',
    'parentno',
    'parentobject',
    'isterustu',
  ],
  field: ['alan', 'konualani', 'field'],
  // Gereksinimin planlanan dogrulama yontemi (T / G / A / UB / M; birden fazla olabilir).
  method: [
    'dogrulamayontemi',
    'planlanandogrulamayontemi',
    'dogrulamayontemleri',
    'method',
    'verification',
    'verificationmethod',
    'verificationmethods',
    'plannedverificationmethod',
    'vasiflandirmayontemi',
    'qualificationmethod',
  ],
};

// Ayni rolde birden fazla aday kolon varsa kazananin belirlenmesi icin agirlik (yuksek = guclu).
const DESCRIPTION_WEIGHT = {
  gereksinimmetni: 4,
  requirementtext: 4,
  requirementstatement: 4,
  objecttext: 4,
  shallstatement: 4,
  istermetni: 4,
  gereksinimtanimi: 4,
  gereksinimifadesi: 4,
  gereksinimcumlesi: 4,
  requirementdescription: 4,
  gereksinimaciklamasi: 4,
  isteraciklamasi: 4,
  istertanimi: 4,
  tanim: 3,
  tanimi: 3,
  description: 3,
  statement: 3,
  shall: 3,
  gereksinim: 2,
  requirement: 2,
  ister: 2,
  metin: 2,
  metni: 2,
  text: 2,
  aciklama: 1,
  aciklamasi: 1,
  icerik: 1,
  content: 1,
  ifade: 1,
};

const ALIAS_TO_ROLE = new Map();
for (const [role, list] of Object.entries(ROLE_ALIASES)) for (const a of list) ALIAS_TO_ROLE.set(a, role);
const ALIAS_LONGEST_FIRST = [...ALIAS_TO_ROLE.keys()].filter((a) => a.length >= 5).sort((a, b) => b.length - a.length);

/** Basligin rolu: { role, alias, exact } veya null. Kismi eslesme yalniz uzun takma adlarla. */
export function roleOfHeader(header) {
  // "Requirement Text (Shall Statement)" gibi parantezli basliklar: once ana metin, sonra parantez ici.
  const text = String(header ?? '');
  const paren = /^(.*?)\(([^)]*)\)\s*$/.exec(text);
  if (paren) {
    const hit = roleOfHeaderKey(normalizeKey(paren[1])) || roleOfHeaderKey(normalizeKey(paren[2]));
    if (hit) return hit;
  }
  return roleOfHeaderKey(normalizeKey(text));
}

function roleOfHeaderKey(key) {
  if (!key) return null;
  if (ALIAS_TO_ROLE.has(key)) return { role: ALIAS_TO_ROLE.get(key), alias: key, exact: true };
  // "Gereksinim Metni (TR)", "Req. ID #" gibi: oneki/soneki parantez, no, tr/en
  const stripped = key.replace(/(tr|en|turkce|ingilizce)$/, '');
  if (stripped !== key && ALIAS_TO_ROLE.has(stripped))
    return { role: ALIAS_TO_ROLE.get(stripped), alias: stripped, exact: false };
  for (const alias of ALIAS_LONGEST_FIRST) {
    if (alias.length >= 6 && key.startsWith(alias) && key.length - alias.length <= 3)
      return { role: ALIAS_TO_ROLE.get(alias), alias, exact: false };
  }
  return null;
}

// Mevcut oznitelik tanimiyla es anlamli baslik gruplari (TR <-> EN).
const SYNONYM_GROUPS = [
  ['priority', 'oncelik', 'onem', 'onemderecesi', 'oncelikderecesi', 'prio'],
  ['dallevel', 'dal', 'dalseviyesi', 'tasarimguvencesiseviyesi'],
  ['verificationmethod', 'method', 'dogrulamayontemi', 'dogrulama', 'yontem', 'verification', 'dogrulamametodu'],
  ['source', 'kaynak', 'referans', 'reference', 'kaynakdokuman'],
  ['rationale', 'gerekce', 'dayanak'],
  ['notes', 'not', 'notlar', 'note', 'comment', 'comments', 'yorum', 'aciklamalar', 'remarks'],
  ['status', 'durum'],
  ['owner', 'sorumlu', 'atanan', 'assignee', 'responsible', 'sahip'],
  ['tags', 'etiketler', 'etiket', 'tag', 'anahtarkelime', 'keywords'],
];
const SYNONYM_OF = new Map();
for (const group of SYNONYM_GROUPS) for (const k of group) SYNONYM_OF.set(k, group[0]);
export const canonicalName = (value) => {
  const key = normalizeKey(value);
  return SYNONYM_OF.get(key) || key;
};

// --- Baslik satiri tespiti --------------------------------------------------
const isNumericText = (v) => /^[+-]?\d+([.,]\d+)?$/.test(String(v).trim());

/**
 * Ilk `limit` satir arasindan baslik satirinin 0-tabanli indeksini bulur.
 * Baslik satiri: cok sayida kolon basligi sozlugunden bilinen/metin hucre, altinda veri var.
 * Ust satirlardaki tek hucreli baslik/aciklama (birlesik hucre) satirlari elenir.
 * @returns {{ index:number, score:number }}
 */
export function detectHeaderRow(matrix, limit = 40) {
  let best = { index: 0, score: -1 };
  const last = Math.min(matrix.length, limit);
  let firstFilled = -1;
  for (let r = 0; r < last; r++) {
    const cells = (matrix[r] || []).map((c) => cleanHeader(c));
    const filled = cells.filter(Boolean);
    if (!filled.length) continue;
    if (firstFilled < 0) firstFilled = r;
    const recognized = filled.filter((c) => roleOfHeader(c)).length;
    const textual = filled.filter((c) => !isNumericText(c) && c.length <= 80).length;
    const below = matrix.slice(r + 1, r + 4).filter((row) => (row || []).some((c) => cleanHeader(c))).length;
    if (!below) continue;
    // Tek dolu hucre = baslik/aciklama satiri (cogunlukla birlesik hucre): baslik olamaz.
    let score = recognized * 10 + (filled.length >= 2 ? textual : 0) - (filled.length < 2 ? 50 : 0);
    // Cok uzun metin iceren satir veri satirina benzer.
    if (filled.some((c) => c.length > 120)) score -= 15;
    if (score > best.score) best = { index: r, score };
  }
  if (best.score < 0) return { index: Math.max(0, firstFilled), score: 0 };
  return best;
}

// --- Icerik analizi ---------------------------------------------------------
const nonEmpty = (values) => values.filter((v) => v !== '' && v != null);

export function columnStats(values) {
  const vals = nonEmpty(values).map((v) => String(v));
  const n = vals.length;
  const avgLen = n ? vals.reduce((s, v) => s + v.length, 0) / n : 0;
  const distinct = new Set(vals.map((v) => v.toLocaleLowerCase('tr')));
  return { n, avgLen, distinct: distinct.size, vals };
}

// 3.2.1 / 4.1 / 1 / 2.
export const SECTION_NO_RE = /^\d+(\.\d+)*\.?$/;
export const looksLikeSectionNo = (v) => SECTION_NO_RE.test(String(v).trim()) && String(v).includes('.');

// Eski dosyalardaki adları okuyabiliriz, ancak yeni bir alt tür üretmeyiz.
export function parseRequirementType(value) {
  const key = normalizeKey(value);
  return /^(requirement|gereksinim|user|kullanici|musteri|customer|stakeholder|operator|usr|uc|ur|system|sistem|sys|sr|software|yazilim|sw|subsystem|altsistem|csci|swr|hardware|donanim|hw|elektronik|mekanik|hwr|interface|arayuz)/.test(
    key,
  )
    ? REQ_TYPE.GENERIC
    : null;
}

const BOOL_TRUE = new Set(['true', 'evet', 'yes', 'dogru', 'var', 'e', 'y']);
const BOOL_FALSE = new Set(['false', 'hayir', 'no', 'yanlis', 'yok', 'h', 'n']);
const DATE_TR_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/;
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateText = (v) => DATE_ISO_RE.test(String(v).trim()) || DATE_TR_RE.test(String(v).trim());
const NUM_TXT_RE = /^[+-]?(\d+([.,]\d+)?|\d{1,3}(\.\d{3})+(,\d+)?)$/;

/**
 * Kolon degerlerinden oznitelik veri tipi: number / date / boolean / select / text.
 * select yalniz az sayida ve tekrar eden degerde (kucuk bir sabit liste) onerilir.
 */
export function inferDataType(values, header = '') {
  const vals = nonEmpty(values).map((v) => String(v).trim());
  const n = vals.length;
  if (!n) return { dataType: 'text' };
  if (vals.every((v) => BOOL_TRUE.has(normalizeKey(v)) || BOOL_FALSE.has(normalizeKey(v))) && n >= 2) {
    const distinct = new Set(vals.map(normalizeKey));
    if (distinct.size <= 2 && vals.every((v) => v.length <= 6)) return { dataType: 'boolean' };
  }
  if (vals.every((v) => isDateText(v))) return { dataType: 'date' };
  // 001, 007 gibi sifir ile baslayan kimlikler sayi degildir.
  if (vals.every((v) => NUM_TXT_RE.test(v) && !/^[+-]?0\d/.test(v) && v.replace(/\D/g, '').length <= 15))
    return { dataType: 'number' };
  const distinct = [];
  const seen = new Set();
  for (const v of vals) {
    const k = v.toLocaleLowerCase('tr');
    if (!seen.has(k)) {
      seen.add(k);
      distinct.push(v);
    }
  }
  const shortValues = vals.every((v) => v.length <= 60 && !/[\n\r|]/.test(v));
  // Kisi adi/not/kaynak gibi serbest metin kolonlari az degerli olsa da secim listesi yapilmaz.
  const freeText = ['owner', 'notes', 'source'].includes(canonicalName(header));
  // Basligi zaten bir sabit liste anlamina gelen kolonlar (dogrulama yontemi, durum, oncelik) az satirda da secim olur.
  const enumLike = ['verificationmethod', 'status', 'priority', 'dallevel'].includes(canonicalName(header));
  if (
    !freeText &&
    shortValues &&
    ((distinct.length <= 10 && n >= 4 && distinct.length * 2 <= n) || (enumLike && n >= 2 && distinct.length <= 8))
  )
    return { dataType: 'select', options: distinct };
  return { dataType: 'text' };
}

/** Hucre degerini oznitelik tanimina gore normallestirir (TR ondalik, tarih, evet/hayir, secenek). */
export function normalizeCellForDef(def, raw) {
  const value = String(raw ?? '').trim();
  if (!value) return value;
  switch (def.dataType) {
    case 'number': {
      if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(value)) return value.replace(/\./g, '').replace(',', '.');
      if (/^[+-]?\d+,\d+$/.test(value)) return value.replace(',', '.');
      return value;
    }
    case 'date': {
      const m = DATE_TR_RE.exec(value);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      return value;
    }
    case 'boolean': {
      const k = normalizeKey(value);
      if (BOOL_TRUE.has(k) || k === 'x') return 'true';
      if (BOOL_FALSE.has(k)) return 'false';
      return value;
    }
    case 'select': {
      const options = def.options || [];
      const match = (v) => {
        const k = normalizeKey(v);
        return options.find((o) => normalizeKey(o.value) === k || normalizeKey(o.label) === k)?.value;
      };
      const one = (v) => {
        const hit = match(v);
        if (hit !== undefined) return hit;
        // Oncelik gibi Yuksek/Orta/Dusuk <-> High/Medium/Low
        const k = normalizeKey(v);
        const map = { yuksek: 'high', orta: 'medium', dusuk: 'low', kritik: 'critical', normal: 'medium' };
        if (map[k]) return match(map[k]) ?? v;
        return v;
      };
      if (def.multiple) {
        return value
          .split(/[|;\n]/)
          .map((v) => one(v.trim()))
          .filter(Boolean);
      }
      return one(value);
    }
    default:
      return value;
  }
}

/**
 * Kolon icin kisa onizleme ornekleri (ilk n bos olmayan, kisaltilmis).
 */
export const sampleValues = (values, n = 3) =>
  nonEmpty(values)
    .slice(0, n)
    .map((v) => {
      const s = String(v).replace(/\s+/g, ' ');
      return s.length > 60 ? `${s.slice(0, 57)}...` : s;
    });

/**
 * Her kolon icin ONERILEN hedef.
 * @param {string[]} headers
 * @param {string[][]} columns  columns[i] = o kolonun veri hucreleri
 * @param {object} ctx { defs, canCreate, codeRe: (value)=>boolean }
 * @returns {Array<{column, role, reason, confidence, match?: def}>}
 *   role: code|id|number|title|description|type|parent|field|attribute|empty
 *   confidence: 'high'|'medium'|'low'
 */
export function proposeColumnRoles(headers, columns, ctx) {
  const defs = ctx.defs || [];
  const info = headers.map((header, i) => {
    const hit = roleOfHeader(header);
    const stats = columnStats(columns[i] || []);
    return { column: i, header, hit, stats, role: null, reason: null, confidence: 'low' };
  });
  const take = (item, role, reason, confidence) => {
    item.role = role;
    item.reason = reason;
    item.confidence = confidence;
  };
  const isTaken = (role) => info.some((x) => x.role === role);
  const empties = info.filter((x) => !x.stats.n && !x.header);
  for (const x of empties) take(x, 'empty', 'empty', 'high');
  // 2b-2: "Bu gorunumu Excel'e aktar" dosyasinin gizli kimlik sutunu (id|surum) ice alinmaz.
  for (const x of info)
    if (!x.role && normalizeKey(x.header).startsWith('gitsisid')) take(x, 'empty', 'view-id', 'high');

  // 1) Aciklayici metin: tanim / baslik adaylari (uzunluga gore).
  const textCandidates = info.filter((x) => x.hit && ['description', 'title'].includes(x.hit.role) && x.stats.n);
  const descCands = textCandidates.filter((x) => x.hit.role === 'description');
  const titleCands = textCandidates.filter((x) => x.hit.role === 'title');
  let desc = null;
  if (descCands.length) {
    desc = [...descCands].sort(
      (a, b) =>
        (DESCRIPTION_WEIGHT[b.hit.alias] || 0) - (DESCRIPTION_WEIGHT[a.hit.alias] || 0) ||
        b.stats.avgLen - a.stats.avgLen ||
        a.column - b.column,
    )[0];
    // "Gereksinim" + "Aciklama": uzun olan tanimdir, kisa olan baslik olur.
    const other = descCands.find((x) => x !== desc);
    if (other && !titleCands.length && other.stats.avgLen > desc.stats.avgLen * 1.5) {
      const swap = other;
      take(desc, 'title', 'alias', 'medium');
      desc = swap;
    }
    take(desc, 'description', desc.hit.exact ? 'alias' : 'fuzzy', desc.hit.exact ? 'high' : 'medium');
  } else if (titleCands.length) {
    // Yalniz baslik sutunu var: baslik+tanim ayri degil -> en uzun baslik sutunu tanim olur.
    const longest = [...titleCands].sort((a, b) => b.stats.avgLen - a.stats.avgLen)[0];
    if (titleCands.length === 1) {
      take(longest, 'description', 'alias-title', 'medium');
      desc = longest;
    }
  }
  if (!desc) {
    // Icerik tabanli: en uzun ortalama metne sahip, sayisal olmayan kolon.
    const pool = info.filter((x) => !x.role && x.stats.n && x.stats.avgLen >= 20 && !x.hit);
    const longest = pool.sort((a, b) => b.stats.avgLen - a.stats.avgLen)[0];
    if (longest) {
      take(longest, 'description', 'content', 'medium');
      desc = longest;
    }
  }
  if (!info.some((x) => x.role === 'title')) {
    const t = [...titleCands].filter((x) => !x.role).sort((a, b) => a.column - b.column)[0];
    if (t) take(t, 'title', t.hit.exact ? 'alias' : 'fuzzy', t.hit.exact ? 'high' : 'medium');
  }

  // 2) Kimlik / numara kolonlari.
  for (const x of info.filter((i) => !i.role && i.hit && ['code', 'id', 'number'].includes(i.hit.role) && i.stats.n)) {
    const sectionLike = x.stats.vals.filter(looksLikeSectionNo).length >= x.stats.n * 0.6;
    const fitsCode = ctx.codeRe && x.stats.vals.every((v) => ctx.codeRe(v));
    // "KOD"/"Code" acikca GITSIS kodudur (hatali degerler satir hatasi olur); "Gereksinim No" gibi
    // kimlik basliklari yalniz TUM degerler proje kod bicimine uyuyorsa kod sayilir.
    if (x.hit.role === 'code' && !isTaken('code')) take(x, 'code', 'alias', 'high');
    else if (fitsCode && !isTaken('code')) take(x, 'code', 'alias+format', 'high');
    else if (x.hit.role === 'number' || sectionLike) {
      if (sectionLike && !isTaken('number')) take(x, 'number', x.hit.exact ? 'alias+content' : 'fuzzy', 'high');
      else if (!isTaken('id')) take(x, 'id', 'alias', 'medium');
      else if (!isTaken('number')) take(x, 'number', 'alias', 'medium');
    } else if (!isTaken('id')) take(x, 'id', x.hit.exact ? 'alias' : 'fuzzy', x.hit.exact ? 'high' : 'medium');
  }

  // 3) Tip: degerlerin cogu tanimli tip sozlugundendir.
  for (const x of info.filter((i) => !i.role && i.hit?.role === 'type' && i.stats.n)) {
    const ok = x.stats.vals.filter((v) => parseRequirementType(v)).length;
    if (!isTaken('type') && ok >= x.stats.n * 0.6) take(x, 'type', 'alias+content', 'high');
  }
  // 4) Ust gereksinim, alan.
  for (const x of info.filter((i) => !i.role && i.hit?.role === 'parent' && i.stats.n)) {
    if (!isTaken('parent')) take(x, 'parent', x.hit.exact ? 'alias' : 'fuzzy', x.hit.exact ? 'high' : 'medium');
  }
  for (const x of info.filter((i) => !i.role && i.hit?.role === 'field' && i.stats.n)) {
    if (!isTaken('field')) take(x, 'field', 'alias', 'high');
  }
  for (const x of info.filter((i) => !i.role && i.hit?.role === 'method' && i.hit.exact && i.stats.n)) {
    if (!isTaken('method')) take(x, 'method', 'alias', 'high');
  }

  // 5) Kalan her kolon: OTOMATIK oznitelik (mevcut tanimla ad esleme veya yeni).
  for (const x of info.filter((i) => !i.role)) {
    if (!x.stats.n) {
      take(x, 'empty', 'empty-column', 'high');
      continue;
    }
    const canon = canonicalName(x.header);
    const exact = defs.filter((d) => [d.key, d.label].some((v) => normalizeKey(v) === normalizeKey(x.header)));
    const candidates = exact.length
      ? exact
      : defs.filter((d) => [d.key, d.label].some((v) => canonicalName(v) === canon));
    const match = x.header && candidates.length === 1 ? candidates[0] : null;
    x.role = 'attribute';
    if (match) {
      x.match = match;
      x.reason = 'attribute-match';
      x.confidence = normalizeKey(match.label) === normalizeKey(x.header) ? 'high' : 'medium';
    } else {
      x.reason = x.stats.n ? 'auto-attribute' : 'empty-column';
      x.confidence = 'low';
    }
  }
  return info.map(({ column, role, reason, confidence, match, stats, hit }) => ({
    column,
    role,
    reason,
    confidence,
    match,
    stats,
    hit,
  }));
}
