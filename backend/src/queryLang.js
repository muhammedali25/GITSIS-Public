import { activePublishedSourceGate } from './whatIfPublication.js';
// ============================================================================
//  queryLang.js — Adim 12 (sorgu ve kullanim destekleri): gelismis sorgu dili.
//  Sozlesme: denetim/yol-haritasi/19-sorgu-ve-kullanim-destekleri-api-sozlesmesi.md §2.
//
//  SAF modul (DB yok): belirtecleme -> ayristirma (AST) -> anlamsal cozumleme
//  (varlik tipine gore alan / yuklem / deger denetimi) -> normallestirilmis metin
//  -> parametreli HAM SQL parcasi (Prisma.sql). Ornek:
//
//    tip = "System Requirement" VE (durum != Approved VEYA DEĞİL suspect)
//    type in (SYS, SW) AND updated >= -7d AND assignee = me AND no:tests
//    attr.priority = High AND linkedTo(SYS-012) AND quality.score < 60
//
//  Guvenlik (AGENTS.md "LDAP and clearance policy", degismez 9):
//   * DEGERLER yalniz bagli parametre olarak gider (Prisma.sql sablonu); asla dize
//     birlestirmeyle SQL'e gomulmez. Alan adlari / kolonlar SABIT beyaz listeden
//     (FIELDS); `attr.<anahtar>` anahtari da parametredir (`attributes ->> $1`).
//   * Derlenen parca yalniz WHERE kosuludur; proje kapsami, `clearanceLevel <= L`,
//     `"deletedAt" IS NULL` ve tip basina okuma izni CAGIRANIN (queryRoutes.js) temel
//     kosuludur. Iliski yuklemleri (has:children, linkedTo, open:findings ...) karsi
//     ucu da AYNI suzgeclerle arar: gorunmeyen oge varligini da ele vermez.
//   * Sinirlar: uzunluk, terim sayisi, ic ice derinlik, `in` listesi (QUERY_TOO_COMPLEX).
// ============================================================================
import { Prisma } from '@prisma/client';
import { documentStatusSql } from './documentStatus.js';
import { fold, FOLD_FROM, FOLD_TO } from './textFold.js';

export const QUERY_LIMITS = Object.freeze({
  maxLength: 2000,
  maxTerms: 40,
  maxDepth: 12,
  maxInValues: 100,
  timeoutMs: 5000,
});

export const QUERY_ENTITIES = Object.freeze(['requirement', 'testcase', 'defect', 'document', 'glossary']);

/** Hata: { code, message, position (0 tabanli), column (1 tabanli), length, expected?, found? } */
export class QueryError extends Error {
  constructor(code, message, { position = 0, length = 1, expected, found, suggestions } = {}) {
    super(message);
    this.code = code;
    this.status = 400;
    this.position = position;
    this.length = Math.max(1, length);
    this.expected = expected;
    this.found = found;
    this.suggestions = suggestions;
  }
  toJSON() {
    return {
      code: this.code,
      message: this.message,
      position: this.position,
      column: this.position + 1,
      length: this.length,
      ...(this.expected ? { expected: this.expected } : {}),
      ...(this.found !== undefined ? { found: this.found } : {}),
      ...(this.suggestions?.length ? { suggestions: this.suggestions } : {}),
    };
  }
}

// ---------------------------------------------------------------------------
//  Anahtar sozcukler (TR + EN; Turkce katlamayla eslenir: "DEĞİL" = "degil")
// ---------------------------------------------------------------------------
const KW = {
  and: ['and', 've'],
  or: ['or', 'veya'],
  not: ['not', 'degil'],
  in: ['in', 'icinde'],
  is: ['is'],
  empty: ['empty', 'bos'],
  contains: ['contains', 'icerir'],
};
const KW_OF = new Map();
for (const [k, list] of Object.entries(KW)) for (const w of list) KW_OF.set(w, k);
const kwOf = (tok) => (tok && tok.type === 'word' ? (KW_OF.get(fold(tok.value)) ?? null) : null);

const OPS = ['>=', '<=', '!=', '!~', '=', '~', '>', '<'];

// ---------------------------------------------------------------------------
//  Alan tablosu: anahtar, es adlar, tur, hangi varliklarda gecerli, etiket.
//  kind: text | enum | number | date | user | ref (belge/bolum/bilesen) | attr
// ---------------------------------------------------------------------------
const ALL = QUERY_ENTITIES;
const CORE = ALL.filter((entity) => entity !== 'glossary');
const RT = ['requirement', 'testcase'];
export const FIELDS = Object.freeze([
  {
    key: 'code',
    aliases: ['kod', 'id', 'textid', 'text_id'],
    kind: 'text',
    entities: ALL,
    label: { tr: 'Kod', en: 'Code' },
  },
  {
    key: 'title',
    aliases: ['baslik', 'ad', 'term', 'terim'],
    kind: 'text',
    entities: ALL,
    label: { tr: 'Başlık', en: 'Title' },
  },
  {
    key: 'description',
    aliases: ['aciklama', 'metin', 'text', 'desc', 'definition', 'tanim'],
    kind: 'text',
    entities: ALL,
    label: { tr: 'Metin', en: 'Text' },
  },
  {
    key: 'type',
    aliases: ['tip', 'tur'],
    kind: 'enum',
    entities: ['requirement', 'testcase', 'document'],
    label: { tr: 'Tip', en: 'Type' },
  },
  {
    key: 'field',
    aliases: ['alan', 'konualani', 'discipline'],
    kind: 'text',
    entities: RT,
    label: { tr: 'Konu alanı', en: 'Subject area' },
  },
  {
    key: 'verification',
    aliases: ['gereksinimdogrulama'],
    kind: 'enum',
    entities: ['requirement'],
    label: { tr: 'Doğrulama durumu', en: 'Verification status' },
  },
  {
    key: 'cycle',
    aliases: ['dongu', 'testdongusu'],
    kind: 'ref',
    entities: ['defect'],
    label: { tr: 'Test döngüsü', en: 'Test cycle' },
  },
  { key: 'status', aliases: ['durum'], kind: 'enum', entities: CORE, label: { tr: 'Durum', en: 'Status' } },
  {
    key: 'approval',
    aliases: ['onay', 'onaydurumu', 'approvalstatus'],
    kind: 'enum',
    entities: RT,
    label: { tr: 'Onay durumu', en: 'Approval status' },
  },
  {
    key: 'lifecycle',
    aliases: ['yasamdongusu', 'state', 'workflowstate', 'asama'],
    kind: 'enum',
    entities: RT,
    label: { tr: 'Yaşam döngüsü durumu', en: 'Lifecycle state' },
  },
  {
    key: 'verdict',
    aliases: ['hukum', 'dogrulama', 'verificationstatus'],
    kind: 'enum',
    entities: ['testcase'],
    label: { tr: 'Doğrulama hükmü', en: 'Verification verdict' },
  },
  {
    key: 'severity',
    aliases: ['onem', 'ciddiyet'],
    kind: 'enum',
    entities: ['defect'],
    label: { tr: 'Önem', en: 'Severity' },
  },
  {
    key: 'priority',
    aliases: ['oncelik'],
    kind: 'attr',
    attrKey: 'priority',
    entities: RT,
    label: { tr: 'Öncelik', en: 'Priority' },
  },
  {
    key: 'assignee',
    aliases: ['atanan', 'sorumlu', 'owner', 'sahip'],
    kind: 'user',
    entities: CORE,
    label: { tr: 'Sahip / atanan', en: 'Owner / assignee' },
  },
  {
    key: 'author',
    aliases: ['olusturan', 'createdby', 'yazar'],
    kind: 'user',
    entities: ALL,
    label: { tr: 'Oluşturan', en: 'Created by' },
  },
  {
    key: 'created',
    aliases: ['olusturma', 'createdat', 'olusturulma'],
    kind: 'date',
    entities: ALL,
    label: { tr: 'Oluşturma tarihi', en: 'Created' },
  },
  {
    key: 'updated',
    aliases: ['degisiklik', 'guncelleme', 'updatedat', 'degistirilme'],
    kind: 'date',
    entities: ALL,
    label: { tr: 'Değişiklik tarihi', en: 'Updated' },
  },
  {
    key: 'version',
    aliases: ['surum'],
    kind: 'number',
    entities: ['requirement', 'testcase', 'defect'],
    label: { tr: 'Sürüm', en: 'Version' },
  },
  {
    key: 'document',
    aliases: ['belge', 'doc', 'dokuman'],
    kind: 'ref',
    entities: RT,
    label: { tr: 'Doküman', en: 'Document' },
  },
  { key: 'section', aliases: ['bolum'], kind: 'ref', entities: RT, label: { tr: 'Bölüm', en: 'Section' } },
  {
    key: 'component',
    aliases: ['bilesen'],
    kind: 'ref',
    entities: ['requirement', 'document'],
    label: { tr: 'Bileşen', en: 'Component' },
  },
  {
    key: 'clearance',
    aliases: ['gizlilik', 'seviye', 'clearancelevel'],
    kind: 'number',
    entities: CORE,
    label: { tr: 'Gizlilik seviyesi', en: 'Clearance level' },
  },
  {
    key: 'quality.score',
    aliases: ['kalite.puan', 'kalite', 'quality', 'kalitepuani'],
    kind: 'number',
    entities: RT,
    label: { tr: 'Yazım kalitesi puanı', en: 'Quality score' },
  },
]);

/** Iliski / bayrak yuklemleri. args: 0 | 1 | '1-2' ; entities. */
export const PREDICATES = Object.freeze([
  {
    key: 'inComponent',
    aliases: ['bilesende', 'incomponent'],
    args: 1,
    entities: ['requirement'],
    label: { tr: 'Bileşen ve alt bileşenlerinde', en: 'In component and descendants' },
  },
  {
    key: 'has:parent',
    aliases: ['var:ust'],
    args: 0,
    entities: ['requirement'],
    label: { tr: 'Üstü var', en: 'Has a parent' },
  },
  {
    key: 'has:children',
    aliases: ['var:alt', 'has:child'],
    args: 0,
    entities: ['requirement'],
    label: { tr: 'Altı var', en: 'Has children' },
  },
  {
    key: 'has:tests',
    aliases: ['var:test', 'has:test'],
    args: 0,
    entities: ['requirement'],
    label: { tr: 'Testi var', en: 'Has tests' },
  },
  {
    key: 'has:requirements',
    aliases: ['var:gereksinim', 'has:requirement'],
    args: 0,
    entities: ['testcase'],
    label: { tr: 'Doğruladığı gereksinim var', en: 'Verifies a requirement' },
  },
  {
    key: 'has:links',
    aliases: ['var:bag', 'has:link'],
    args: 0,
    entities: RT,
    label: { tr: 'Bağlantısı var', en: 'Has links' },
  },
  {
    key: 'has:document',
    aliases: ['var:belge', 'var:dokuman'],
    args: 0,
    entities: RT,
    label: { tr: 'Bir dokümanda', en: 'Placed in a document' },
  },
  {
    key: 'has:assignee',
    aliases: ['var:atanan'],
    args: 0,
    entities: ['requirement', 'testcase', 'defect'],
    label: { tr: 'Atananı var', en: 'Has an assignee' },
  },
  {
    key: 'uncovered',
    aliases: ['kapsanmamis', 'gap', 'coverage:gap', 'kapsama:bosluk'],
    args: 0,
    entities: ['requirement'],
    label: { tr: 'Kapsama boşluğu (altı da testi de yok)', en: 'Coverage gap (no children, no tests)' },
  },
  {
    key: 'testgap',
    aliases: ['testeksigi'],
    args: 0,
    entities: ['requirement'],
    label: {
      tr: 'Test yok (yöntemi boş ya da T olup bağlı testi olmayan)',
      en: 'No test (method empty or T, with no linked test)',
    },
  },
  {
    key: 'suspect',
    aliases: ['supheli'],
    args: 0,
    entities: RT,
    label: { tr: 'Şüpheli bağlantısı var', en: 'Has a suspect link' },
  },
  {
    key: 'open:findings',
    aliases: ['acik:bulgu', 'open:finding'],
    args: 0,
    entities: RT,
    label: { tr: 'Açık gözden geçirme bulgusu', en: 'Open review findings' },
  },
  {
    key: 'open:proposals',
    aliases: ['acik:oneri', 'open:proposal'],
    args: 0,
    entities: RT,
    label: { tr: 'Açık değişiklik önerisi', en: 'Open change proposals' },
  },
  {
    key: 'open:defects',
    aliases: ['acik:kusur', 'open:defect'],
    args: 0,
    entities: RT,
    label: { tr: 'Açık kusur', en: 'Open defects' },
  },
  {
    key: 'tbd',
    aliases: ['belirlenecek'],
    args: 0,
    entities: RT,
    label: { tr: 'Belirlenecek (TBD) değer', en: 'Open TBD value' },
  },
  {
    key: 'linked',
    aliases: ['bagli'],
    args: 1,
    entities: RT,
    label: { tr: 'Bu türde bağlantısı var: linked(<bağlantı türü>)', en: 'Has a link of type: linked(<link type>)' },
  },
  {
    key: 'linkedTo',
    aliases: ['baglanan', 'linkedto', 'bagliolan'],
    args: '1-2',
    entities: ['requirement', 'testcase', 'defect'],
    label: {
      tr: 'Şu öğeye bağlı: linkedTo(<kod>[, <bağlantı türü>])',
      en: 'Linked to: linkedTo(<code>[, <link type>])',
    },
  },
  {
    key: 'inBaseline',
    aliases: ['baselinede', 'inbaseline'],
    args: 1,
    entities: RT,
    label: { tr: 'Baseline içinde: inBaseline(<ad>)', en: 'Captured in baseline: inBaseline(<name>)' },
  },
  {
    key: 'changedSince',
    aliases: ['degisti', 'changedsince', 'degistigindenberi'],
    args: 1,
    entities: CORE,
    label: {
      tr: 'Şundan beri değişti: changedSince(<tarih | baseline>)',
      en: 'Changed since: changedSince(<date | baseline>)',
    },
  },
]);

const FIELD_INDEX = new Map();
for (const f of FIELDS) for (const n of [f.key, ...f.aliases]) FIELD_INDEX.set(fold(n).replace(/[\s_-]/g, ''), f);
const PRED_INDEX = new Map();
for (const p of PREDICATES) for (const n of [p.key, ...p.aliases]) PRED_INDEX.set(fold(n), p);
// no:<x> = NOT has:<x> (yok:<x> Turkce)
const NEGATED_PREFIX = ['no:', 'yok:'];

const fieldKey = (name) => fold(name).replace(/[\s_-]/g, '');
export function lookupField(name) {
  const n = String(name);
  // Denetim karakteri (bos bayt vb.) tasiyan ad bilinmeyen alandir: oznitelik anahtari ham
  // SQL parametresi olur ve PostgreSQL 0x00 tasiyamaz (oneri ucu, siralama).
  if (CONTROL_CHARS.test(n)) return null;
  const f = fold(n);
  for (const p of ['attr.', 'oznitelik.', 'attribute.']) {
    if (f.startsWith(p) && n.length > p.length)
      return { key: 'attr', kind: 'attr', attrKey: n.slice(p.length), entities: RT };
  }
  return FIELD_INDEX.get(fieldKey(n)) ?? null;
}
export function lookupPredicate(name) {
  const f = fold(name);
  for (const pre of NEGATED_PREFIX) {
    if (f.startsWith(pre)) {
      const base = PRED_INDEX.get(`has:${f.slice(pre.length)}`) || PRED_INDEX.get(`var:${f.slice(pre.length)}`);
      return base ? { pred: base, negated: true } : null;
    }
  }
  const p = PRED_INDEX.get(f);
  return p ? { pred: p, negated: false } : null;
}

// ---------------------------------------------------------------------------
//  Belirtecleme
// ---------------------------------------------------------------------------
const WORD_CHAR = /[\p{L}\p{N}_.:\-+*/@#'’]/u;
// eslint-disable-next-line no-control-regex
export const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function tokenize(text) {
  const src = String(text ?? '');
  if (src.length > QUERY_LIMITS.maxLength)
    throw new QueryError('QUERY_TOO_COMPLEX', `Sorgu en fazla ${QUERY_LIMITS.maxLength} karakter olabilir.`, {
      position: QUERY_LIMITS.maxLength,
    });
  // Bos bayt ve denetim karakterleri (sekme / satir sonu disinda) hicbir yerde gecerli degil
  // (PostgreSQL metin parametresi 0x00 tasiyamaz -> 500 yerine konumlu QUERY_SYNTAX).
  const ctl = CONTROL_CHARS.exec(src);
  if (ctl)
    throw new QueryError('QUERY_SYNTAX', 'Sorguda denetim karakteri (ör. boş bayt) kullanılamaz.', {
      position: ctl.index,
      length: 1,
      found: `U+${ctl[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
    });
  const out = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === ',') {
      out.push({ type: ch === '(' ? 'lparen' : ch === ')' ? 'rparen' : 'comma', value: ch, pos: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === '“' || ch === '”') {
      let j = i + 1;
      let value = '';
      while (j < src.length && !['"', '“', '”'].includes(src[j])) {
        if (src[j] === '\\' && j + 1 < src.length) {
          value += src[j + 1];
          j += 2;
          continue;
        }
        value += src[j];
        j += 1;
      }
      if (j >= src.length)
        throw new QueryError('QUERY_SYNTAX', 'Tırnak kapatılmamış.', {
          position: i,
          length: src.length - i,
          expected: ['"'],
        });
      out.push({ type: 'string', value, pos: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    // "-7d" gibi goreli tarih bir deger; isleclerden '-' yok, sorun cikmaz.
    if (op) {
      out.push({ type: 'op', value: op, pos: i, end: i + op.length });
      i += op.length;
      continue;
    }
    if (ch === '!') {
      throw new QueryError('QUERY_SYNTAX', 'Beklenmeyen "!" karakteri.', {
        position: i,
        expected: ['!=', '!~'],
        found: '!',
      });
    }
    if (WORD_CHAR.test(ch)) {
      let j = i;
      while (j < src.length && WORD_CHAR.test(src[j])) j += 1;
      out.push({ type: 'word', value: src.slice(i, j), pos: i, end: j });
      i = j;
      continue;
    }
    throw new QueryError('QUERY_SYNTAX', `Beklenmeyen karakter: "${ch}".`, { position: i, found: ch });
  }
  out.push({ type: 'eof', value: '', pos: src.length, end: src.length });
  return out;
}

// ---------------------------------------------------------------------------
//  Ayristirici (ozyinelemeli inis). Oncelik: DEĞİL > VE (ya da yan yana) > VEYA.
// ---------------------------------------------------------------------------
const PRIMARY_START = ['word', 'string', 'lparen'];

export function parse(text) {
  const tokens = tokenize(text);
  let k = 0;
  let leaves = 0;
  const peek = (o = 0) => tokens[Math.min(k + o, tokens.length - 1)];
  const next = () => tokens[k++];
  const describe = (t) => (t.type === 'eof' ? 'sorgu sonu' : `"${t.value}"`);
  const expect = (type, expected) => {
    const t = peek();
    if (t.type !== type)
      throw new QueryError('QUERY_SYNTAX', `${expected.join(' ya da ')} bekleniyordu, ${describe(t)} bulundu.`, {
        position: t.pos,
        length: t.end - t.pos || 1,
        expected,
        found: t.value,
      });
    return next();
  };
  const leaf = (node) => {
    leaves += 1;
    if (leaves > QUERY_LIMITS.maxTerms)
      throw new QueryError('QUERY_TOO_COMPLEX', `Sorgu en fazla ${QUERY_LIMITS.maxTerms} terim içerebilir.`, {
        position: node.pos,
      });
    return node;
  };

  function parseOr(depth) {
    if (depth > QUERY_LIMITS.maxDepth)
      throw new QueryError('QUERY_TOO_COMPLEX', `İç içe parantez derinliği en fazla ${QUERY_LIMITS.maxDepth}.`, {
        position: peek().pos,
      });
    const items = [parseAnd(depth)];
    while (kwOf(peek()) === 'or') {
      next();
      items.push(parseAnd(depth));
    }
    return items.length === 1 ? items[0] : { kind: 'or', items, pos: items[0].pos, end: items.at(-1).end };
  }
  function parseAnd(depth) {
    const items = [parseNot(depth)];
    for (;;) {
      const t = peek();
      if (kwOf(t) === 'and') {
        next();
        items.push(parseNot(depth));
        continue;
      }
      // Yan yana terimler = VE. (VEYA / ")" / sorgu sonu durdurur.)
      if (PRIMARY_START.includes(t.type) && kwOf(t) !== 'or') {
        items.push(parseNot(depth));
        continue;
      }
      break;
    }
    return items.length === 1 ? items[0] : { kind: 'and', items, pos: items[0].pos, end: items.at(-1).end };
  }
  function parseNot(depth) {
    const t = peek();
    if (kwOf(t) === 'not') {
      // DEĞİL zinciri de derinlik sayar (parantezsiz "not not not ..." sinirsiz ic ice olmasin).
      if (depth + 1 > QUERY_LIMITS.maxDepth)
        throw new QueryError(
          'QUERY_TOO_COMPLEX',
          `İç içe derinlik (parantez / DEĞİL) en fazla ${QUERY_LIMITS.maxDepth}.`,
          {
            position: t.pos,
          },
        );
      next();
      const item = parseNot(depth + 1);
      return { kind: 'not', item, pos: t.pos, end: item.end };
    }
    return parsePrimary(depth);
  }
  function parseValue() {
    const t = peek();
    if (t.type === 'string') {
      next();
      return { value: t.value, quoted: true, pos: t.pos, end: t.end };
    }
    if (t.type === 'word' && !['and', 'or'].includes(kwOf(t))) {
      next();
      return { value: t.value, quoted: false, pos: t.pos, end: t.end };
    }
    throw new QueryError('QUERY_SYNTAX', `Bir değer bekleniyordu, ${describe(t)} bulundu.`, {
      position: t.pos,
      length: t.end - t.pos || 1,
      expected: ['değer', '"metin"'],
      found: t.value,
    });
  }
  function parseList() {
    expect('lparen', ['(']);
    const values = [parseValue()];
    while (peek().type === 'comma') {
      next();
      values.push(parseValue());
      if (values.length > QUERY_LIMITS.maxInValues)
        throw new QueryError('QUERY_TOO_COMPLEX', `Liste en fazla ${QUERY_LIMITS.maxInValues} değer içerebilir.`, {
          position: peek().pos,
        });
    }
    expect('rparen', [')', ',']);
    return values;
  }
  function parsePrimary(depth) {
    const t = peek();
    if (t.type === 'lparen') {
      next();
      const inner = parseOr(depth + 1);
      const close = expect('rparen', [')']);
      return { kind: 'group', item: inner, pos: t.pos, end: close.end };
    }
    if (t.type === 'string') {
      next();
      return leaf({ kind: 'text', value: t.value, phrase: true, pos: t.pos, end: t.end });
    }
    if (t.type !== 'word' || ['and', 'or'].includes(kwOf(t)))
      throw new QueryError('QUERY_SYNTAX', `Bir terim bekleniyordu, ${describe(t)} bulundu.`, {
        position: t.pos,
        length: t.end - t.pos || 1,
        expected: ['alan', 'yüklem', '"metin"', '('],
        found: t.value,
      });
    next();
    const n1 = peek();
    // Yuklem cagrisi: linked(...), linkedTo(...), inBaseline(...), changedSince(...)
    if (n1.type === 'lparen' && (n1.pos === t.end || (lookupPredicate(t.value)?.pred.args ?? 0) !== 0)) {
      const args = parseList();
      return leaf({ kind: 'pred', name: t.value, args, pos: t.pos, end: tokens[k - 1].end });
    }
    // Karsilastirma
    if (n1.type === 'op') {
      next();
      const value = parseValue();
      return leaf({ kind: 'cmp', field: t.value, op: n1.value, value, pos: t.pos, end: value.end });
    }
    const kw1 = kwOf(n1);
    if (kw1 === 'contains') {
      next();
      const value = parseValue();
      return leaf({ kind: 'cmp', field: t.value, op: '~', value, pos: t.pos, end: value.end });
    }
    if (kw1 === 'in') {
      next();
      const values = parseList();
      return leaf({ kind: 'in', field: t.value, values, negated: false, pos: t.pos, end: tokens[k - 1].end });
    }
    // alan not in (...)  |  alan değil içinde (...)
    if (kw1 === 'not' && kwOf(peek(1)) === 'in') {
      next();
      next();
      const values = parseList();
      return leaf({ kind: 'in', field: t.value, values, negated: true, pos: t.pos, end: tokens[k - 1].end });
    }
    // alan is [not] empty
    if (kw1 === 'is') {
      next();
      let negated = false;
      if (kwOf(peek()) === 'not') {
        next();
        negated = true;
      }
      const e = peek();
      if (kwOf(e) !== 'empty')
        throw new QueryError('QUERY_SYNTAX', `"empty" bekleniyordu, ${describe(e)} bulundu.`, {
          position: e.pos,
          length: e.end - e.pos || 1,
          expected: ['empty', 'not empty'],
          found: e.value,
        });
      next();
      return leaf({ kind: 'empty', field: t.value, negated, pos: t.pos, end: e.end });
    }
    // alan boş  |  alan boş değil
    if (kw1 === 'empty') {
      next();
      // "boş değil": hemen ardindaki DEĞİL her zaman bosluk denetimini olumsuzlar.
      let negated = false;
      if (kwOf(peek()) === 'not') {
        next();
        negated = true;
      }
      return leaf({ kind: 'empty', field: t.value, negated, pos: t.pos, end: tokens[k - 1].end });
    }
    // Ciplak yuklem (suspect, tbd, has:parent, no:tests, open:findings) ya da serbest metin.
    return leaf({ kind: 'word', value: t.value, pos: t.pos, end: t.end });
  }

  const first = peek();
  if (first.type === 'eof') return { ast: null, leaves: 0 };
  const ast = parseOr(0);
  const rest = peek();
  if (rest.type !== 'eof')
    throw new QueryError(
      'QUERY_SYNTAX',
      rest.type === 'rparen' ? 'Fazladan ")" var.' : `Beklenmeyen belirteç: ${describe(rest)}.`,
      {
        position: rest.pos,
        length: rest.end - rest.pos || 1,
        expected: ['VE', 'VEYA', 'sorgu sonu'],
        found: rest.value,
      },
    );
  return { ast, leaves };
}

// ---------------------------------------------------------------------------
//  Tarih degerleri (UTC). Gun hassasiyetli degerler bir ARALIKTIR [from, to).
// ---------------------------------------------------------------------------
const DAY = 86400000;
// Gecerli yil araligi 100..9999 (dort basamakli ISO yili; PostgreSQL timestamptz). 0000 ve
// iki basamakli yillar (0001-0099: Date.UTC bunlari 1900'lere kaydirirdi) ile aralik disi
// goreli tarih (-9999y) -> null (QUERY_BAD_VALUE).
const YEAR_MIN = 100;
const YEAR_MAX = 9999;
const inYearRange = (d) =>
  !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= YEAR_MIN && d.getUTCFullYear() <= YEAR_MAX;
const startOfUtcDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export function parseDateValue(raw, now = new Date()) {
  const v = fold(String(raw).trim());
  if (['today', 'bugun'].includes(v)) {
    const from = startOfUtcDay(now);
    return { from, to: new Date(from.getTime() + DAY) };
  }
  if (['yesterday', 'dun'].includes(v)) {
    const to = startOfUtcDay(now);
    return { from: new Date(to.getTime() - DAY), to };
  }
  if (['now', 'simdi'].includes(v)) return { from: now, to: now };
  // Goreli: -7d (gun), -2w (hafta), -3m (ay), -1y (yil), -12h (saat); Turkce g (gun), a (ay), s (saat).
  const rel = /^-(\d{1,4})([hdwmygas])$/.exec(v);
  if (rel) {
    const n = Number(rel[1]);
    const unit = { g: 'd', a: 'm', s: 'h' }[rel[2]] || rel[2];
    if (unit === 'h') {
      const at = new Date(now.getTime() - n * 3600000);
      return { from: at, to: at };
    }
    const d = startOfUtcDay(now);
    if (unit === 'd') d.setUTCDate(d.getUTCDate() - n);
    else if (unit === 'w') d.setUTCDate(d.getUTCDate() - 7 * n);
    else if (unit === 'm') d.setUTCMonth(d.getUTCMonth() - n);
    else if (unit === 'y') d.setUTCFullYear(d.getUTCFullYear() - n);
    else return null;
    return inYearRange(d) ? { from: d, to: new Date(d.getTime() + DAY) } : null;
  }
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (day) {
    const [y, m, dd] = [Number(day[1]), Number(day[2]), Number(day[3])];
    // Date.UTC 0..99 yillarini 1900'e kaydirir: yil ayrica kurulur, 100..9999 disi reddedilir.
    if (y < YEAR_MIN || y > YEAR_MAX) return null;
    const from = new Date(0);
    from.setUTCFullYear(y, m - 1, dd);
    if (Number.isNaN(from.getTime()) || from.getUTCDate() !== dd || from.getUTCMonth() !== m - 1) return null;
    return { from, to: new Date(from.getTime() + DAY) };
  }
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(z|[+-]\d{2}:?\d{2})?$/.test(v)) {
    const y = Number(v.slice(0, 4));
    if (y < YEAR_MIN || y > YEAR_MAX) return null;
    const at = new Date(String(raw).trim());
    if (Number.isNaN(at.getTime()) || !inYearRange(at)) return null;
    return { from: at, to: at };
  }
  return null;
}

// ---------------------------------------------------------------------------
//  Anlamsal cozumleme: alan / yuklem / deger denetimi (varlik tipine gore).
//  Cikti: cozulmus AST + toplanacak "ihtiyaclar" (kullanici, belge, bolum, kod,
//  baseline adlari) — cagiran DB'den cozer, compile() ctx.resolved ile alir.
// ---------------------------------------------------------------------------
function similar(name, candidates) {
  const f = fold(name);
  return candidates
    .map((c) => ({ c, d: levenshtein(f, fold(c)) }))
    .filter((x) => x.d <= Math.max(2, Math.floor(f.length / 3)) || fold(x.c).startsWith(f.slice(0, 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map((x) => x.c);
}
function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

const ORDER_OPS = ['>', '>=', '<', '<='];

/**
 * @param {object} ast parse().ast
 * @param {string} entity requirement | testcase | defect | document
 * @param {{ attrKeys?: string[] }} [schema]  bilinen oznitelik anahtarlari (yoksa her anahtar kabul)
 * @returns {{ node, needs: { users:Set, documents:Set, sections:Set, components:Set, codes:Set, baselines:Set, linkTypes:Set, types:Set, states:Set } , warnings: [] }}
 */
export function analyze(ast, entity, schema = {}) {
  if (!QUERY_ENTITIES.includes(entity))
    throw new QueryError('QUERY_BAD_ENTITY', `Bilinmeyen varlık: ${entity}.`, { position: 0 });
  const needs = {
    users: new Set(),
    documents: new Set(),
    sections: new Set(),
    components: new Set(),
    codes: new Set(),
    baselines: new Set(),
    linkTypes: new Set(),
  };
  const warnings = [];
  const fieldNames = FIELDS.filter((f) => f.entities.includes(entity)).flatMap((f) => [f.key]);
  const predNames = PREDICATES.filter((p) => p.entities.includes(entity)).map((p) => p.key);
  const attrKeys = schema.attrKeys ? new Set(schema.attrKeys.map((k) => String(k))) : null;

  const unknownField = (node, name) =>
    new QueryError('QUERY_UNKNOWN_FIELD', `Bilinmeyen alan: "${name}".`, {
      position: node.pos,
      length: String(name).length,
      found: name,
      expected: fieldNames,
      suggestions: similar(name, [...fieldNames, ...(attrKeys ? [...attrKeys].map((a) => `attr.${a}`) : [])]),
    });
  const badValue = (v, msg, expected) =>
    new QueryError('QUERY_BAD_VALUE', msg, { position: v.pos, length: v.end - v.pos, found: v.value, expected });

  function resolveField(node, name) {
    const f = lookupField(name);
    if (!f) throw unknownField(node, name);
    if (!f.entities.includes(entity))
      throw new QueryError('QUERY_UNKNOWN_FIELD', `"${name}" alanı bu tabloda (${entity}) kullanılamaz.`, {
        position: node.pos,
        length: String(name).length,
        found: name,
        expected: fieldNames,
      });
    if (f.kind === 'attr') {
      const key = f.attrKey;
      if (!/^[\p{L}\p{N}_.-]{1,60}$/u.test(key)) throw unknownField(node, name);
      if (attrKeys && !attrKeys.has(key)) {
        const hit = [...attrKeys].find((a) => fold(a) === fold(key));
        if (!hit) throw unknownField(node, name);
        return { ...f, attrKey: hit };
      }
    }
    return f;
  }

  function checkValue(f, op, v) {
    if (f.kind === 'date') {
      const d = parseDateValue(v.value);
      if (!d)
        throw badValue(v, `"${v.value}" geçerli bir tarih değil (ör. 2026-01-31, -7d, today, bugün).`, [
          'YYYY-MM-DD',
          '-7d',
          'today',
        ]);
      return { ...v, date: d };
    }
    if (f.kind === 'number') {
      if (!/^-?\d{1,9}(\.\d{1,4})?$/.test(v.value)) throw badValue(v, `"${v.value}" bir sayı değil.`, ['sayı']);
      return { ...v, number: Number(v.value) };
    }
    if (ORDER_OPS.includes(op) && f.kind !== 'attr')
      throw badValue(v, `"${op}" işleci yalnız sayı ve tarih alanlarında kullanılır.`, ['=', '!=', '~']);
    if (f.kind === 'user' && !['~', '!~'].includes(op)) needs.users.add(v.value);
    if (f.key === 'document' && !['~', '!~'].includes(op)) needs.documents.add(v.value);
    if (f.key === 'section') needs.sections.add(v.value);
    if (f.key === 'component' && !['~', '!~'].includes(op)) needs.components.add(v.value);
    return { ...v };
  }

  function walk(node) {
    switch (node.kind) {
      case 'or':
      case 'and': {
        // Yok sayilan (cok kisa) terimler budanir.
        const items = node.items.map(walk).filter((i) => i.kind !== 'true');
        if (!items.length) return { kind: 'true', pos: node.pos };
        return items.length === 1 ? items[0] : { ...node, items };
      }
      case 'not':
      case 'group': {
        const item = walk(node.item);
        // Yok sayilan terimin olumsuzu da yok sayilir (NOT TRUE = FALSE olmasin).
        if (item.kind === 'true') return item;
        return { ...node, item };
      }
      case 'cmp': {
        const f = resolveField(node, node.field);
        if (f.kind === 'user' && f.key === 'author' && ['>', '<', '>=', '<='].includes(node.op))
          throw badValue(node.value, 'Kullanıcı alanında sıralama işleci kullanılamaz.', ['=', '!=']);
        if (f.key === 'section' && !['=', '!=', '~', '!~'].includes(node.op))
          throw badValue(node.value, 'Bölüm alanında yalnız =, != ve ~ kullanılır.', ['=', '!=', '~']);
        return { ...node, f, value: checkValue(f, node.op, node.value) };
      }
      case 'in': {
        const f = resolveField(node, node.field);
        if (f.kind === 'date' || f.key === 'section')
          throw new QueryError('QUERY_BAD_VALUE', `"${node.field}" alanında "in" kullanılamaz.`, {
            position: node.pos,
          });
        return { ...node, f, values: node.values.map((v) => checkValue(f, '=', v)) };
      }
      case 'empty': {
        const f = resolveField(node, node.field);
        if (
          [
            'code',
            'created',
            'updated',
            'version',
            'clearance',
            'status',
            'type',
            'approval',
            'lifecycle',
            'verdict',
            'verification',
            'severity',
          ].includes(f.key)
        )
          throw new QueryError('QUERY_BAD_VALUE', `"${node.field}" alanı hiçbir zaman boş değildir.`, {
            position: node.pos,
            length: String(node.field).length,
          });
        return { ...node, f };
      }
      case 'pred': {
        const hit = lookupPredicate(node.name);
        if (!hit || hit.pred.args === 0)
          throw new QueryError('QUERY_UNKNOWN_FIELD', `Bilinmeyen yüklem: "${node.name}(...)".`, {
            position: node.pos,
            length: String(node.name).length,
            found: node.name,
            expected: predNames.filter((p) => PREDICATES.find((x) => x.key === p).args !== 0),
            suggestions: similar(node.name, ['linked', 'linkedTo', 'inBaseline', 'changedSince']),
          });
        const p = hit.pred;
        if (!p.entities.includes(entity))
          throw new QueryError('QUERY_UNKNOWN_FIELD', `"${p.key}" bu tabloda (${entity}) kullanılamaz.`, {
            position: node.pos,
            length: String(node.name).length,
          });
        const [min, max] = p.args === '1-2' ? [1, 2] : [p.args, p.args];
        if (node.args.length < min || node.args.length > max)
          throw new QueryError('QUERY_SYNTAX', `"${p.key}" ${min === max ? min : `${min}-${max}`} değer alır.`, {
            position: node.pos,
            length: node.end - node.pos,
          });
        const args = node.args;
        if (p.key === 'inComponent' && !String(args[0].value).trim())
          throw badValue(args[0], 'Bileşen kimliği, adı veya parça numarası boş olamaz.', ['bileşen']);
        if (p.key === 'linked') needs.linkTypes.add(args[0].value);
        if (p.key === 'linkedTo') {
          needs.codes.add(args[0].value);
          if (args[1]) needs.linkTypes.add(args[1].value);
        }
        if (p.key === 'inBaseline') needs.baselines.add(args[0].value);
        let since = null;
        if (p.key === 'changedSince') {
          since = parseDateValue(args[0].value);
          if (!since) {
            if (entity === 'defect' || entity === 'document')
              throw badValue(args[0], 'Bu tabloda changedSince yalnız tarih alır.', ['YYYY-MM-DD', '-7d']);
            needs.baselines.add(args[0].value);
          }
        }
        return { ...node, p, negated: false, since };
      }
      case 'word': {
        const hit = lookupPredicate(node.value);
        if (hit) {
          if (hit.pred.args !== 0)
            throw new QueryError(
              'QUERY_SYNTAX',
              `"${hit.pred.key}" parantez içinde değer alır: ${hit.pred.key}(...).`,
              {
                position: node.pos,
                length: node.end - node.pos,
                expected: ['('],
              },
            );
          if (!hit.pred.entities.includes(entity))
            throw new QueryError('QUERY_UNKNOWN_FIELD', `"${hit.pred.key}" bu tabloda (${entity}) kullanılamaz.`, {
              position: node.pos,
              length: node.end - node.pos,
              expected: predNames,
            });
          return {
            kind: 'pred',
            p: hit.pred,
            negated: hit.negated,
            args: [],
            pos: node.pos,
            end: node.end,
            name: node.value,
          };
        }
        // has:/no:/open: ile baslayan ama taninmayan bir sozcuk kullanici hatasidir.
        if (/^(has|no|open|var|yok|acik):/.test(fold(node.value)))
          throw new QueryError('QUERY_UNKNOWN_FIELD', `Bilinmeyen yüklem: "${node.value}".`, {
            position: node.pos,
            length: node.end - node.pos,
            found: node.value,
            expected: predNames,
            suggestions: similar(node.value, predNames),
          });
        // "-sozcuk" = sozcugu ICERMEYEN (search.js ile ayni kisa yol); "-7d" gibi degerler burada gelmez.
        if (node.value.length > 2 && node.value.startsWith('-') && !/^-\d/.test(node.value))
          return {
            kind: 'not',
            item: { kind: 'text', value: node.value.slice(1), phrase: false, pos: node.pos + 1, end: node.end },
            pos: node.pos,
          };
        const t = fold(node.value).trim();
        if (t.length < 2) {
          warnings.push({
            code: 'QUERY_SHORT_TERM',
            message: `"${node.value}" çok kısa; yok sayıldı.`,
            position: node.pos,
          });
          return { kind: 'true', pos: node.pos };
        }
        return { kind: 'text', value: node.value, phrase: false, pos: node.pos, end: node.end };
      }
      case 'text': {
        if (!fold(node.value).trim()) return { kind: 'true', pos: node.pos };
        return node;
      }
      default:
        return node;
    }
  }
  return { node: ast ? walk(ast) : null, needs, warnings };
}

// ---------------------------------------------------------------------------
//  Normallestirilmis metin (kanonik Ingilizce anahtar sozcukler, alan anahtarlari)
// ---------------------------------------------------------------------------
const quoteIfNeeded = (v) =>
  v.quoted || !/^[\p{L}\p{N}_.:\-+*/@#]+$/u.test(v.value) ? JSON.stringify(v.value) : v.value;
export function normalize(node) {
  if (!node) return '';
  const fname = (n) => (n.f?.kind === 'attr' && n.f.key === 'attr' ? `attr.${n.f.attrKey}` : (n.f?.key ?? n.field));
  const wrapIf = (child, parentKind) => {
    const s = normalize(child);
    return (parentKind === 'and' && child.kind === 'or') || (parentKind === 'not' && ['and', 'or'].includes(child.kind))
      ? `(${s})`
      : s;
  };
  switch (node.kind) {
    case 'or':
      return node.items.map((i) => normalize(i)).join(' OR ');
    case 'and':
      return node.items.map((i) => wrapIf(i, 'and')).join(' AND ');
    case 'not':
      return `NOT ${wrapIf(node.item, 'not')}`;
    case 'group':
      return ['or', 'and'].includes(node.item.kind) ? `(${normalize(node.item)})` : normalize(node.item);
    case 'cmp':
      return `${fname(node)} ${node.op} ${quoteIfNeeded(node.value)}`;
    case 'in':
      return `${fname(node)} ${node.negated ? 'NOT IN' : 'IN'} (${node.values.map(quoteIfNeeded).join(', ')})`;
    case 'empty':
      return `${fname(node)} IS ${node.negated ? 'NOT ' : ''}EMPTY`;
    case 'pred': {
      const key = node.p?.key ?? node.name;
      if (node.args?.length) return `${key}(${node.args.map(quoteIfNeeded).join(', ')})`;
      if (node.negated) return `no:${key.replace(/^has:/, '')}`;
      return key;
    }
    case 'text':
      return node.phrase ? JSON.stringify(node.value) : node.value;
    case 'word':
      return node.value;
    case 'true':
      return '';
    default:
      return '';
  }
}

/** Arayuz icin sade agac (konumlarla). */
export function publicTree(node) {
  if (!node) return null;
  switch (node.kind) {
    case 'or':
    case 'and':
      return { kind: node.kind, items: node.items.map(publicTree), position: node.pos, end: node.end };
    case 'not':
      return { kind: 'not', item: publicTree(node.item), position: node.pos, end: node.end };
    case 'group':
      return { kind: 'group', item: publicTree(node.item), position: node.pos, end: node.end };
    case 'cmp':
      return {
        kind: 'comparison',
        field: node.f?.kind === 'attr' && node.f.key === 'attr' ? `attr.${node.f.attrKey}` : node.f?.key,
        operator: node.op,
        value: node.value.value,
        position: node.pos,
        end: node.end,
      };
    case 'in':
      return {
        kind: 'in',
        field: node.f?.kind === 'attr' && node.f.key === 'attr' ? `attr.${node.f.attrKey}` : node.f?.key,
        negated: node.negated,
        values: node.values.map((v) => v.value),
        position: node.pos,
        end: node.end,
      };
    case 'empty':
      return {
        kind: 'empty',
        field: node.f?.kind === 'attr' && node.f.key === 'attr' ? `attr.${node.f.attrKey}` : node.f?.key,
        negated: node.negated,
        position: node.pos,
        end: node.end,
      };
    case 'pred':
      return {
        kind: 'predicate',
        name: node.p.key,
        negated: Boolean(node.negated),
        args: (node.args || []).map((a) => a.value),
        position: node.pos,
        end: node.end,
      };
    case 'text':
      return { kind: 'text', value: node.value, phrase: Boolean(node.phrase), position: node.pos, end: node.end };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
//  SQL derleyici. Ana tablo takma adi `e`. ctx:
//   { entity, pid, level, reqTypes, testTypes, readGeneral, verificationTypes, treeLinkType,
//     resolved: { users: Map(raw -> {ids, names}), documents: Map(raw -> ids[]), sections: Map(raw -> itemIds[]),
//                 components: Map(raw -> ids[]), codes: Map(raw -> ids[]), baselines: Map(raw -> snapshotIds[]),
//                 linkTypes: Map(raw -> key|null), types: (raw) -> keys[], states: (raw) -> SQL | null },
//     lifecycleSql: (stateRaw) -> Prisma.sql, now }
// ---------------------------------------------------------------------------
const S = Prisma.sql;
const R = Prisma.raw;
const FOLD_A = R(`'${FOLD_FROM}'`);
const FOLD_B = R(`'${FOLD_TO}'`);
export const sqlFold = (expr) => S`lower(translate(COALESCE(${expr}, ''), ${FOLD_A}, ${FOLD_B}))`;
const stripped = (expr) =>
  S`regexp_replace(replace(replace(COALESCE(${expr}, ''), '&nbsp;', ' '), '&amp;', '&'), '<[^>]*>', ' ', 'g')`;
const arr = (list) => (list.length ? S`ARRAY[${Prisma.join(list)}]::text[]` : S`ARRAY[]::text[]`);
const TRUE = S`TRUE`;
const FALSE = S`FALSE`;

/** Gorunur gereksinim / test (karsi uc): gizlilik + cop + okuma izni. */
function visReq(alias, ctx) {
  const a = R(alias);
  return S`${a}."projectId" = ${ctx.pid} AND ${a}."deletedAt" IS NULL AND ${a}."clearanceLevel" <= ${ctx.level} AND ${a}.type = ANY(${arr(ctx.reqTypes)})`;
}
function visTest(alias, ctx) {
  const a = R(alias);
  return S`${a}."projectId" = ${ctx.pid} AND ${a}."deletedAt" IS NULL AND ${a}."clearanceLevel" <= ${ctx.level} AND ${a}.type = ANY(${arr(ctx.testTypes)})`;
}
/** id ifadesi gorunur bir gereksinim ya da test mi? */
function visAny(idExpr, ctx) {
  return S`(EXISTS (SELECT 1 FROM "Requirement" x WHERE x.id = ${idExpr} AND ${visReq('x', ctx)})
    OR EXISTS (SELECT 1 FROM "TestCase" y WHERE y.id = ${idExpr} AND ${visTest('y', ctx)}))`;
}
/**
 * Supheli bag ucu okuyana gorunur mu? Gorunur gereksinim / test ya da cop disi sozluk terimi
 * (GET /suspects ve belge sagligi / hazirlik ile ayni kural). `suspect` yuklemi ve satir
 * supheli sayaclari (queryRoutes.visibleSuspectCounts) bunu kullanir.
 */
export function visibleLinkEnd(idExpr, ctx) {
  return S`(${visAny(idExpr, ctx)}
    OR EXISTS (SELECT 1 FROM "GlossaryTerm" g WHERE g.id = ${idExpr} AND g."projectId" = ${ctx.pid} AND g."deletedAt" IS NULL))`;
}
const itemKindOf = (entity) => (entity === 'testcase' ? 'testcase' : 'requirement');

function col(entity, key) {
  switch (key) {
    case 'code':
      return entity === 'defect' || entity === 'document' ? R('e.code') : R('e.text_id');
    case 'title':
      return entity === 'glossary' ? R('e.term') : R('e.title');
    case 'description':
      return entity === 'glossary' ? R('e.definition') : R('e.description');
    case 'type':
      return entity === 'document' ? R('e."typeKey"') : R('e.type');
    case 'field':
      return R('e.field');
    case 'verification':
    case 'status':
      return entity === 'document' ? documentStatusSql(R('e')) : R('e.status');
    case 'approval':
      return R('e."approvalStatus"');
    case 'verdict':
      return R('e."verificationStatus"');
    case 'severity':
      return R('e.severity');
    case 'created':
      return R('e."createdAt"');
    case 'updated':
      return R('e."updatedAt"');
    case 'version':
      return R('e.version');
    case 'clearance':
      return R('e."clearanceLevel"');
    default:
      return null;
  }
}

function textCmp(expr, op, raw, { folded = true, strip = false } = {}) {
  const base = strip ? stripped(expr) : expr;
  const lhs = folded ? sqlFold(base) : base;
  const v = fold(String(raw)).trim().replace(/\s+/g, ' ');
  const vv = folded ? v : String(raw);
  if (op === '=') return S`btrim(regexp_replace(${lhs}, '\\s+', ' ', 'g')) = ${vv}`;
  if (op === '!=') return S`btrim(regexp_replace(${lhs}, '\\s+', ' ', 'g')) <> ${vv}`;
  if (op === '~') return S`strpos(${lhs}, ${vv}) > 0`;
  if (op === '!~') return S`strpos(${lhs}, ${vv}) = 0`;
  return FALSE;
}

function dateCmp(expr, op, d) {
  const { from, to } = d;
  const instant = from.getTime() === to.getTime();
  switch (op) {
    case '=':
      return instant ? S`${expr} >= ${from}` : S`(${expr} >= ${from} AND ${expr} < ${to})`;
    case '!=':
      return instant ? S`${expr} < ${from}` : S`(${expr} < ${from} OR ${expr} >= ${to})`;
    case '>':
      return instant ? S`${expr} > ${from}` : S`${expr} >= ${to}`;
    case '>=':
      return S`${expr} >= ${from}`;
    case '<':
      return S`${expr} < ${from}`;
    case '<=':
      return instant ? S`${expr} <= ${from}` : S`${expr} < ${to}`;
    default:
      return FALSE;
  }
}
const NUM_OPS = { '=': '=', '!=': '<>', '>': '>', '>=': '>=', '<': '<', '<=': '<=' };
function numCmp(expr, op, n) {
  const o = NUM_OPS[op];
  if (!o) throw new QueryError('QUERY_BAD_VALUE', `"${op}" sayı alanında kullanılamaz.`, {});
  return S`${expr} ${R(o)} ${n}`;
}

/** Oznitelik degeri: metin olarak (dizi ise elemanlari), sayisal karsilastirmada guvenli cast. */
function attrCmp(key, op, v) {
  const txt = S`(e.attributes ->> ${key})`;
  const asNum = S`(CASE WHEN (e.attributes ->> ${key}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (e.attributes ->> ${key})::numeric END)`;
  if (ORDER_OPS.includes(op)) {
    if (/^-?\d{1,9}(\.\d{1,4})?$/.test(v.value)) return numCmp(asNum, op, Number(v.value));
    const d = parseDateValue(v.value);
    if (d)
      // Guvenli donusturme (prisma/ldap-abac.sql gitsis_try_timestamptz): gecersiz deger
      // ('2026-02-30', '2026-01-01 karar verilmedi') NULL olur ve hicbir karsilastirmayla eslesmez.
      return dateCmp(
        S`(CASE WHEN (e.attributes ->> ${key}) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN gitsis_try_timestamptz(e.attributes ->> ${key}) END)`,
        op,
        d,
      );
    throw new QueryError('QUERY_BAD_VALUE', `"${v.value}" sayı ya da tarih değil.`, {
      position: v.pos,
      length: v.end - v.pos,
    });
  }
  // Dizi (coklu secim) ise elemanlardan biri esit/icerir.
  const arrayAny = (cond) =>
    S`(jsonb_typeof(e.attributes -> ${key}) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(e.attributes -> ${key}) av WHERE ${cond}))`;
  const fv = fold(String(v.value)).trim();
  if (op === '=') return S`(${sqlFold(txt)} = ${fv} OR ${arrayAny(S`${sqlFold(R('av.value'))} = ${fv}`)})`;
  if (op === '!=') return S`NOT (${sqlFold(txt)} = ${fv} OR ${arrayAny(S`${sqlFold(R('av.value'))} = ${fv}`)})`;
  if (op === '~') return S`strpos(${sqlFold(txt)}, ${fv}) > 0`;
  if (op === '!~') return S`strpos(${sqlFold(txt)}, ${fv}) = 0`;
  return FALSE;
}
const attrEmpty = (key) =>
  S`(e.attributes -> ${key} IS NULL OR jsonb_typeof(e.attributes -> ${key}) = 'null'
     OR (jsonb_typeof(e.attributes -> ${key}) = 'string' AND btrim(e.attributes ->> ${key}) = '')
     OR (jsonb_typeof(e.attributes -> ${key}) = 'array' AND jsonb_array_length(e.attributes -> ${key}) = 0))`;

function placementNode(ctx) {
  const n = ctx.entity === 'testcase' ? R('dn."testCaseId"') : R('dn."requirementId"');
  return S`SELECT 1 FROM "DocumentNode" dn JOIN "Document" dd ON dd.id = dn."documentId" AND dd."clearanceLevel" <= ${ctx.level}
    WHERE ${n} = e.id AND dn."clearanceLevel" <= ${ctx.level}`;
}

function userCond(ctx, f, op, raw) {
  const r = ctx.resolved.users.get(raw) || { ids: [], names: [] };
  const ids = arr(r.ids);
  const names = arr(r.names.map((n) => fold(n)));
  if (op === '~' || op === '!~') {
    // Kisi adinda/kullanici adinda gecen
    const t = fold(String(raw)).trim();
    const byName = (idExpr) =>
      S`EXISTS (SELECT 1 FROM "User" u WHERE u.id = ${idExpr} AND (strpos(${sqlFold(R('u.name'))}, ${t}) > 0 OR strpos(${sqlFold(R('u.username'))}, ${t}) > 0))`;
    let c;
    if (f.key === 'assignee') c = assigneeExists(ctx, (uid) => byName(uid));
    else if (['requirement', 'testcase', 'glossary'].includes(ctx.entity))
      c = S`strpos(${sqlFold(R('e.author'))}, ${t}) > 0`;
    else c = byName(R('e."createdBy"'));
    return op === '~' ? c : S`NOT ${c}`;
  }
  let c;
  if (f.key === 'assignee') c = assigneeExists(ctx, (uid) => S`${uid} = ANY(${ids})`);
  else if (['requirement', 'testcase', 'glossary'].includes(ctx.entity))
    c = S`(${sqlFold(R('e.author'))} = ANY(${names}))`;
  else c = S`e."createdBy" = ANY(${ids})`;
  return op === '!=' ? S`NOT ${c}` : c;
}
function assigneeExists(ctx, condOnUserId) {
  if (ctx.entity === 'requirement')
    return S`EXISTS (SELECT 1 FROM "RequirementAssignee" ra WHERE ra."requirementId" = e.id AND ${condOnUserId(R('ra."userId"'))})`;
  if (ctx.entity === 'testcase')
    return S`EXISTS (SELECT 1 FROM "TestCaseAssignee" ta WHERE ta."testCaseId" = e.id AND ${condOnUserId(R('ta."userId"'))})`;
  if (ctx.entity === 'defect') return S`(e."assigneeId" IS NOT NULL AND ${condOnUserId(R('e."assigneeId"'))})`;
  return S`(e."ownerId" IS NOT NULL AND ${condOnUserId(R('e."ownerId"'))})`;
}
function assigneeEmpty(ctx) {
  if (ctx.entity === 'requirement')
    return S`NOT EXISTS (SELECT 1 FROM "RequirementAssignee" ra WHERE ra."requirementId" = e.id)`;
  if (ctx.entity === 'testcase')
    return S`NOT EXISTS (SELECT 1 FROM "TestCaseAssignee" ta WHERE ta."testCaseId" = e.id)`;
  if (ctx.entity === 'defect') return S`e."assigneeId" IS NULL`;
  return S`e."ownerId" IS NULL`;
}

function enumCmp(ctx, f, op, v) {
  const raw = String(v.value);
  if (f.key === 'type') {
    const keys = ctx.resolveType(raw);
    const c = keys.length ? S`${col(ctx.entity, 'type')} = ANY(${arr(keys)})` : FALSE;
    if (op === '=') return c;
    if (op === '!=') return S`NOT ${c}`;
    if (op === '~' || op === '!~') {
      const t = fold(raw).trim();
      const cc = S`strpos(${sqlFold(col(ctx.entity, 'type'))}, ${t}) > 0`;
      return op === '~' ? cc : S`NOT ${cc}`;
    }
  }
  if (f.key === 'lifecycle') {
    const c = ctx.lifecycleSql(raw);
    if (op === '=') return c;
    if (op === '!=') return S`NOT ${c}`;
    throw new QueryError('QUERY_BAD_VALUE', 'Yaşam döngüsü alanında yalnız = ve != kullanılır.', {
      position: v.pos,
      length: v.end - v.pos,
    });
  }
  const expr = col(ctx.entity, f.key);
  const val = ctx.resolveEnum(f.key, raw);
  if (op === '=' || op === '!=') {
    const c = S`${sqlFold(expr)} = ${fold(val)}`;
    return op === '=' ? c : S`NOT ${c}`;
  }
  if (op === '~' || op === '!~') return textCmp(expr, op, val);
  return FALSE;
}

function visibleCycle(ctx) {
  return S`SELECT 1 FROM "TestCycle" qc WHERE qc.id = e."cycleId" AND qc."projectId" = ${ctx.pid} AND qc."clearanceLevel" <= ${ctx.level}
     AND EXISTS (SELECT 1 FROM "TestPlan" qp WHERE qp.id = qc."planId" AND qp."clearanceLevel" <= ${ctx.level})`;
}

function refCmp(ctx, f, op, raw) {
  if (f.key === 'cycle') {
    // Both positive and negative queries see only project-local, readable cycles.
    const match =
      op === '~' || op === '!~'
        ? S`strpos(${sqlFold(R('qc.name'))}, ${fold(String(raw)).trim()}) > 0`
        : S`(qc.id = ${String(raw)} OR ${sqlFold(R('qc.name'))} = ${fold(String(raw)).trim()})`;
    const c = S`EXISTS (${visibleCycle(ctx)} AND ${match})`;
    return op === '!=' || op === '!~' ? S`NOT ${c}` : c;
  }
  if (f.key === 'document') {
    if (op === '~' || op === '!~') {
      const t = fold(String(raw)).trim();
      const c = S`EXISTS (${placementNode(ctx)} AND (strpos(${sqlFold(R('dd.code'))}, ${t}) > 0 OR strpos(${sqlFold(R('dd.title'))}, ${t}) > 0))`;
      return op === '~' ? c : S`NOT ${c}`;
    }
    const ids = ctx.resolved.documents.get(raw) || [];
    const c = S`EXISTS (${placementNode(ctx)} AND dd.id = ANY(${arr(ids)}))`;
    return op === '!=' ? S`NOT ${c}` : c;
  }
  if (f.key === 'section') {
    const ids = ctx.resolved.sections.get(raw) || [];
    const c = S`e.id = ANY(${arr(ids)})`;
    return op === '!=' || op === '!~' ? S`NOT ${c}` : c;
  }
  if (f.key === 'component') {
    if (op === '~' || op === '!~') {
      const t = fold(String(raw)).trim();
      const c = S`EXISTS (SELECT 1 FROM "Component" c WHERE c.id = e."componentId" AND c."clearanceLevel" <= ${ctx.level} AND strpos(${sqlFold(R('c.name'))}, ${t}) > 0)`;
      return op === '~' ? c : S`NOT ${c}`;
    }
    const ids = ctx.resolved.components.get(raw) || [];
    const c = S`e."componentId" = ANY(${arr(ids)})`;
    return op === '!=' ? S`(e."componentId" IS NULL OR NOT ${c})` : c;
  }
  return FALSE;
}

function qualityExpr(ctx) {
  return S`(SELECT q.score FROM "QualityResult" q WHERE q."projectId" = ${ctx.pid} AND q."entityType" = ${itemKindOf(ctx.entity)} AND q."entityId" = e.id AND q."clearanceLevel" <= ${ctx.level})`;
}

function cmpSql(node, ctx) {
  const { f, op, value: v } = node;
  if (f.kind === 'attr') return attrCmp(f.attrKey, op, v);
  if (f.key === 'quality.score') return S`COALESCE(${numCmp(qualityExpr(ctx), op, v.number)}, FALSE)`;
  if (f.kind === 'text') {
    if (!['=', '!=', '~', '!~'].includes(op)) return FALSE;
    return textCmp(col(ctx.entity, f.key), op, v.value, { strip: f.key === 'description' });
  }
  if (f.kind === 'number') return numCmp(col(ctx.entity, f.key), op, v.number);
  if (f.kind === 'date') return dateCmp(col(ctx.entity, f.key), op, v.date);
  if (f.kind === 'user') return userCond(ctx, f, op, v.value);
  if (f.kind === 'enum') return enumCmp(ctx, f, op, v);
  if (f.kind === 'ref') return refCmp(ctx, f, op, v.value);
  return FALSE;
}

function emptySql(node, ctx) {
  const f = node.f;
  let c;
  if (f.kind === 'attr') c = attrEmpty(f.attrKey);
  else if (f.key === 'quality.score') c = S`${qualityExpr(ctx)} IS NULL`;
  else if (f.key === 'title') c = S`btrim(COALESCE(${col(ctx.entity, 'title')}, '')) = ''`;
  else if (f.key === 'description') c = S`btrim(${stripped(col(ctx.entity, 'description'))}) = ''`;
  else if (f.key === 'assignee') c = assigneeEmpty(ctx);
  else if (f.key === 'author')
    c = ['requirement', 'testcase', 'glossary'].includes(ctx.entity)
      ? S`btrim(COALESCE(e.author, '')) = ''`
      : S`e."createdBy" IS NULL`;
  else if (f.key === 'document' || f.key === 'section') c = S`NOT EXISTS (${placementNode(ctx)})`;
  else if (f.key === 'component') c = S`e."componentId" IS NULL`;
  else if (f.key === 'field') c = S`btrim(COALESCE(e.field, '')) = ''`;
  else if (f.key === 'cycle') c = S`NOT EXISTS (${visibleCycle(ctx)})`;
  else c = FALSE;
  return node.negated ? S`NOT ${c}` : c;
}

/** Bag uclari: e'nin bagli oldugu gorunur ogeler (bag de gorunur). types: null = hepsi */
function linkExists(ctx, { types = null, otherIds = null } = {}) {
  // Iliskisiz yari birlesim (IN alt sorgusu): PostgreSQL bir kez hesaplayip karmalar;
  // satir basina iliskili EXISTS'ten (20k satirda) cok daha hizli.
  const t = types ? S` AND l.type = ANY(${arr(types)})` : Prisma.empty;
  const base = S`l."projectId" = ${ctx.pid} AND l."clearanceLevel" <= ${ctx.level}${t}`;
  if (otherIds)
    // Karsi uc kodu zaten gorunur kimliklere cozuldu (resolveItemCodes).
    return S`(e.id IN (SELECT l."fromId" FROM "TraceabilityLink" l WHERE ${base} AND l."toId" = ANY(${arr(otherIds)}))
      OR e.id IN (SELECT l."toId" FROM "TraceabilityLink" l WHERE ${base} AND l."fromId" = ANY(${arr(otherIds)})))`;
  return S`(e.id IN (SELECT l."fromId" FROM "TraceabilityLink" l WHERE ${base} AND ${visAny(R('l."toId"'), ctx)})
    OR e.id IN (SELECT l."toId" FROM "TraceabilityLink" l WHERE ${base} AND ${visAny(R('l."fromId"'), ctx)}))`;
}
function testsExist(ctx) {
  return S`e.id IN (SELECT l."fromId" FROM "TraceabilityLink" l JOIN "TestCase" vt ON vt.id = l."toId"
    WHERE l."projectId" = ${ctx.pid} AND l.type = ANY(${arr(ctx.verificationTypes)})
      AND l."clearanceLevel" <= ${ctx.level} AND ${visTest('vt', ctx)})`;
}
function childrenExist(ctx) {
  return S`e.id IN (SELECT ch."parentId" FROM "Requirement" ch WHERE ch."parentId" IS NOT NULL AND ${visReq('ch', ctx)})`;
}
function baselineItemExists(ctx, snapIds, extra = Prisma.empty) {
  return S`EXISTS (SELECT 1 FROM "SnapshotItem" si JOIN "ProjectSnapshot" ps ON ps.id = si."snapshotId"
    WHERE si."snapshotId" = ANY(${arr(snapIds)}) AND ps."projectId" = ${ctx.pid} AND ps."clearanceLevel" <= ${ctx.level}
      AND si."entityType" = ${itemKindOf(ctx.entity)} AND si."entityId" = e.id${extra})`;
}

function predSql(node, ctx) {
  const key = node.p.key;
  const args = node.args || [];
  let c;
  switch (key) {
    case 'inComponent': {
      const raw = String(args[0].value);
      const name = fold(raw).trim();
      c = S`EXISTS (WITH RECURSIVE component_scope AS (
        SELECT c.id FROM "Component" c WHERE c."projectId" = ${ctx.pid} AND c."clearanceLevel" <= ${ctx.level}
          AND (c.id = ${raw} OR ${sqlFold(R('c.name'))} = ${name} OR ${sqlFold(R('c."partNo"'))} = ${name})
        UNION
        SELECT c.id FROM "Component" c JOIN component_scope p ON c."parentId" = p.id
          WHERE c."projectId" = ${ctx.pid} AND c."clearanceLevel" <= ${ctx.level}
      ) SELECT 1 FROM component_scope sc WHERE sc.id = e."componentId")`;
      break;
    }
    case 'has:parent':
      c = S`EXISTS (SELECT 1 FROM "Requirement" pr WHERE pr.id = e."parentId" AND ${visReq('pr', ctx)})`;
      break;
    case 'has:children':
      c = childrenExist(ctx);
      break;
    case 'has:tests':
      c = testsExist(ctx);
      break;
    case 'has:requirements':
      c = S`EXISTS (SELECT 1 FROM "TraceabilityLink" l JOIN "Requirement" vr ON vr.id = l."fromId"
        WHERE l."projectId" = ${ctx.pid} AND l."toId" = e.id AND l.type = ANY(${arr(ctx.verificationTypes)})
          AND l."clearanceLevel" <= ${ctx.level} AND ${visReq('vr', ctx)})`;
      break;
    case 'has:links':
      c = linkExists(ctx);
      break;
    case 'has:document':
      c = S`EXISTS (${placementNode(ctx)})`;
      break;
    case 'has:assignee':
      c = S`NOT ${assigneeEmpty(ctx)}`;
      break;
    case 'uncovered':
      c = S`(NOT ${childrenExist(ctx)} AND NOT ${testsExist(ctx)})`;
      break;
    case 'testgap':
      // On yuzdeki "Test yok" eksigi ile ayni kume (utils/verification.js hasTestGap).
      c = S`(NOT ${testsExist(ctx)} AND (COALESCE(e."plannedVerificationMethod", '') = ''
        OR e."plannedVerificationMethod" LIKE '%T%'))`;
      break;
    case 'suspect':
      // Karsi uc gorunur olmali (cop / gizli / izin disi tipe giden supheli bag sayilmaz).
      c = S`(e.id IN (SELECT l."fromId" FROM "TraceabilityLink" l WHERE l."projectId" = ${ctx.pid} AND l."isSuspect" = TRUE
          AND l."clearanceLevel" <= ${ctx.level} AND ${visibleLinkEnd(R('l."toId"'), ctx)})
        OR e.id IN (SELECT l."toId" FROM "TraceabilityLink" l WHERE l."projectId" = ${ctx.pid} AND l."isSuspect" = TRUE
          AND l."clearanceLevel" <= ${ctx.level} AND ${visibleLinkEnd(R('l."fromId"'), ctx)}))`;
      break;
    case 'open:findings':
      c = S`EXISTS (SELECT 1 FROM "ReviewFinding" rf WHERE rf."projectId" = ${ctx.pid} AND rf."entityType" = ${itemKindOf(ctx.entity)}
        AND rf."entityId" = e.id AND rf.status NOT IN ('closed', 'withdrawn') AND rf."clearanceLevel" <= ${ctx.level}
        AND EXISTS (SELECT 1 FROM "ReviewCampaign" rc WHERE rc.id = rf."campaignId" AND rc."clearanceLevel" <= ${ctx.level}))`;
      break;
    case 'open:proposals':
      c = S`EXISTS (SELECT 1 FROM "ChangeProposal" cp WHERE ${activePublishedSourceGate(ctx.pid, 'proposal', S`cp.id`, ctx.level)} AND cp."projectId" = ${ctx.pid} AND cp."entityType" = ${itemKindOf(ctx.entity)}
        AND cp."entityId" = e.id AND cp.status = 'open' AND cp."clearanceLevel" <= ${ctx.level})`;
      break;
    case 'open:defects': {
      const viaTest = ctx.entity === 'testcase' ? S` OR df."testCaseId" = e.id` : Prisma.empty;
      // GET /defects (baseWhere defect) ile ayni gorunurluk: kusurun testi okunabilir olmali.
      c = S`EXISTS (SELECT 1 FROM "Defect" df WHERE df."projectId" = ${ctx.pid} AND df.status IN ('open', 'in_progress', 'resolved')
        AND df."clearanceLevel" <= ${ctx.level}
        AND (df."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" dt WHERE dt.id = df."testCaseId" AND ${visTest('dt', ctx)}))
        AND (EXISTS (SELECT 1 FROM "DefectLink" dl WHERE dl."defectId" = df.id AND dl."entityType" = ${itemKindOf(ctx.entity)} AND dl."entityId" = e.id)${viaTest}))`;
      break;
    }
    case 'tbd':
      c = S`(${sqlFold(S`COALESCE(e.title, '') || ' ' || ${stripped(R('e.description'))}`)} ~ '(^|[^[:alnum:]_])(tbd|tbc|tbr|tba|belirlenecek(tir)?|netlestirilecek(tir)?|kararlastirilacak(tir)?)([^[:alnum:]_]|$)')`;
      break;
    case 'linked': {
      const lt = ctx.resolved.linkTypes.get(args[0].value);
      c = lt ? linkExists(ctx, { types: [lt] }) : FALSE;
      break;
    }
    case 'linkedTo': {
      const ids = ctx.resolved.codes.get(args[0].value) || [];
      const lt = args[1] ? ctx.resolved.linkTypes.get(args[1].value) : null;
      if (!ids.length || (args[1] && !lt)) c = FALSE;
      else if (ctx.entity === 'defect')
        c = S`EXISTS (SELECT 1 FROM "DefectLink" dl WHERE dl."defectId" = e.id AND dl."entityId" = ANY(${arr(ids)}))`;
      else c = linkExists(ctx, { types: lt ? [lt] : null, otherIds: ids });
      break;
    }
    case 'inBaseline': {
      const snaps = ctx.resolved.baselines.get(args[0].value) || [];
      c = snaps.length ? baselineItemExists(ctx, snaps) : FALSE;
      break;
    }
    case 'changedSince': {
      if (node.since) {
        if (ctx.entity === 'requirement' || ctx.entity === 'testcase')
          c = S`EXISTS (SELECT 1 FROM "ItemVersion" iv WHERE iv."itemKind" = ${itemKindOf(ctx.entity)} AND iv."itemId" = e.id
            AND iv."projectId" = ${ctx.pid} AND ${dateCmp(R('iv."changedAt"'), '>=', node.since)})`;
        else c = dateCmp(R('e."updatedAt"'), '>=', node.since);
      } else {
        const snaps = ctx.resolved.baselines.get(args[0].value) || [];
        // Baseline'da ayni surumle yoksa (yeni ya da degismis) -> degisti.
        c = snaps.length
          ? S`NOT ${baselineItemExists(ctx, snaps.slice(0, 1), S` AND (si.data ->> 'version') = e.version::text`)}`
          : FALSE;
      }
      break;
    }
    default:
      c = FALSE;
  }
  return node.negated ? S`NOT ${c}` : c;
}

function textSql(node, ctx) {
  const t = fold(String(node.value)).trim().replace(/\s+/g, ' ');
  const codeCol = col(ctx.entity, 'code');
  return S`(strpos(${sqlFold(codeCol)}, ${t}) > 0 OR strpos(${sqlFold(col(ctx.entity, 'title'))}, ${t}) > 0
    OR strpos(regexp_replace(${sqlFold(stripped(col(ctx.entity, 'description')))}, '\\s+', ' ', 'g'), ${t}) > 0)`;
}

/** Cozulmus AST -> WHERE parcasi (Prisma.sql). Bos sorgu = TRUE. */
export function compile(node, ctx) {
  if (!node) return TRUE;
  switch (node.kind) {
    case 'or':
      return S`(${Prisma.join(
        node.items.map((i) => compile(i, ctx)),
        ' OR ',
      )})`;
    case 'and':
      return S`(${Prisma.join(
        node.items.map((i) => compile(i, ctx)),
        ' AND ',
      )})`;
    case 'not':
      return S`NOT (${compile(node.item, ctx)})`;
    case 'group':
      return compile(node.item, ctx);
    case 'cmp':
      return S`(${cmpSql(node, ctx)})`;
    case 'in': {
      const parts = node.values.map((v) => cmpSql({ ...node, kind: 'cmp', op: '=', value: v }, ctx));
      const c = S`(${Prisma.join(parts, ' OR ')})`;
      return node.negated ? S`NOT ${c}` : c;
    }
    case 'empty':
      return S`(${emptySql(node, ctx)})`;
    case 'pred':
      return S`(${predSql(node, ctx)})`;
    case 'text':
      return textSql(node, ctx);
    case 'true':
      return TRUE;
    default:
      return FALSE;
  }
}

/** Serbest metin terimleri (vurgu icin). */
export function textTerms(node, out = []) {
  if (!node) return out;
  if (node.kind === 'text') out.push(fold(node.value).trim());
  for (const c of node.items || []) textTerms(c, out);
  if (node.item && node.kind !== 'not') textTerms(node.item, out);
  return out;
}

/** Ayristir + cozumle + normallestir (DB'siz) — /query/validate ve /query'nin ilk adimi. */
export function prepareQuery(text, entity, schema = {}) {
  const { ast } = parse(text);
  const { node, needs, warnings } = analyze(ast, entity, schema);
  return { node, needs, warnings, normalized: normalize(node) };
}
