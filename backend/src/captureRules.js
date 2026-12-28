// ============================================================================
//  captureRules.js — 7a: musteri belgesinden madde cikarmada KULLANICI
//  YAKALAMA KURALLARI (saf kisim: dogrulama, derleme, hazir kaliplar).
//
//  Kural seti VERIDIR (JSON; CaptureRuleSet.rules). clauseSplitter.splitClauses
//  `rules` secenegiyle derlenmis kurallari uygular; kural verilmezse ya da
//  DEFAULT_RULE_SET verilirse davranis yerlesik sezgilerle BIREBIR aynidir.
//
//  Sema (schema: 1):
//    builtin        { clauseNumbering, headings, obligation } — yerlesik sezgiler acik/kapali
//    clauseNumbering{ presets: ['decimal'|'madde'|'req-id'|'bracket-id'|'lettered'],
//                     patterns: [{ id, regex, absolute? }] }   (adlandirilmis gruplar: no, text)
//    obligation     { words: [{ id, text, match: 'word'|'suffix'|'regex', strength: 'strong'|'weak' }],
//                     disable: ['obligation-tr'|'obligation-en'|'future-tr'|'should-en'|'will-en'|'measurable'] }
//    headings       { styles: [{ id, style, level? }], patterns: [{ id, regex, level? }] }
//    table          null | { id, headerRow, rowsAreClauses, columns: { id, text, kind, section,
//                     attributes: [{ column, key? | target?, label? }] }, strictHeaders? }
//                     (sutun: baslik adi ya da 1-tabanli sira)
//    tables         [ table, ... ]  (2.2, istege bagli: farkli basliklı tablolar icin ek eslemeler;
//                     once bunlar, sonra `table` denenir)
//    attributes     [{ id, regex, target: 'attribute:<anahtar>'|'plannedVerificationMethod', strip }]
//    ignore         [{ id, kind: 'pattern'|'repeatedLine'|'toc'|'revisionTable', regex?, minRepeats? }]
//    classify       [{ id, regex? | style?, as: 'requirement'|'information'|'heading' }]
//  Kullanici duzenli ifadeleri worker thread'de (zaman asimli) calistirilir (ingestion.js).
// ============================================================================

import { workbookRoles } from './xlsxRequirementColumns.js';

const bad = (message, status = 400, code = 'INVALID_RULES') => Object.assign(new Error(message), { status, code });

export const RULE_SCHEMA = 1;
export const BUILTIN_FAMILIES = ['obligation-tr', 'obligation-en', 'future-tr', 'should-en', 'will-en', 'measurable'];
export const IGNORE_KINDS = ['pattern', 'repeatedLine', 'toc', 'revisionTable'];
export const CLASSES = ['requirement', 'information', 'heading'];

export const CLAUSE_PRESETS = {
  decimal: { regex: '^(?<no>\\d+(?:\\.\\d+)+)\\.?\\s+(?<text>\\S.*)$', absolute: true, label: '3.2.1 Metin' },
  madde: {
    regex: '^(?:MADDE|Madde|madde)\\s+(?<no>\\d+(?:\\.\\d+)*)\\s*[-–—:.)]?\\s*(?<text>\\S.*)$',
    absolute: true,
    label: 'Madde 5 – Metin',
  },
  'req-id': {
    regex: '^(?<no>[A-ZÇĞİÖŞÜ]{2,10}(?:[-_][A-Z0-9]{1,10})*[-_]\\d{1,6})\\s*[:.\\-–)]?\\s+(?<text>\\S.*)$',
    absolute: true,
    idLike: true,
    label: 'REQ-001 Metin',
  },
  'bracket-id': {
    regex: '^\\[(?<no>[A-ZÇĞİÖŞÜ]{2,10}(?:[-_][A-Z0-9]{1,10})*[-_]\\d{1,6})\\]\\s*(?<text>\\S.*)$',
    absolute: true,
    idLike: true,
    label: '[SRS-12] Metin',
  },
  lettered: { regex: '^\\(?(?<no>[a-zçğıöşü])[.)]\\s+(?<text>\\S.*)$', absolute: false, label: 'a) Metin' },
};
export const OBLIGATION_PRESETS = {
  'tr-mali': [
    { text: 'malı', match: 'suffix', strength: 'strong' },
    { text: 'meli', match: 'suffix', strength: 'strong' },
  ],
  'tr-acak': [
    { text: 'acak', match: 'suffix', strength: 'weak' },
    { text: 'ecek', match: 'suffix', strength: 'weak' },
  ],
  'en-shall': [{ text: 'shall', match: 'word', strength: 'strong' }],
  'en-must': [{ text: 'must', match: 'word', strength: 'strong' }],
};

export const DEFAULT_RULE_SET = Object.freeze({
  schema: RULE_SCHEMA,
  builtin: { clauseNumbering: true, headings: true, obligation: true },
  clauseNumbering: { presets: [], patterns: [] },
  obligation: { words: [], disable: [] },
  headings: { styles: [], patterns: [] },
  table: null,
  attributes: [],
  ignore: [],
  classify: [],
});

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const MAX_RULES = 100;
export const MAX_TABLE_MAPS = 20;
function regexOf(src, label) {
  if (typeof src !== 'string' || !src || src.length > 300) throw bad(`${label}: düzenli ifade 1-300 karakter olmalı.`);
  try {
    return new RegExp(src, 'iu');
  } catch (e) {
    throw bad(`${label}: geçersiz düzenli ifade (${e.message.slice(0, 120)}).`);
  }
}
const bool = (v, d) => (v === undefined ? d : v === true);
const list = (v, label) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_RULES) throw bad(`${label} en fazla ${MAX_RULES} öğeli dizi olmalı.`);
  return v;
};

/** Kural setini dogrular ve saklanacak (kanonik) JSON'a cevirir; eksik kimlikleri uretir. */
export function normalizeRules(input) {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!raw) throw bad('rules bir nesne olmalı.');
  const used = new Set();
  const idOf = (r, prefix) => {
    let id = r?.id === undefined || r?.id === null || r?.id === '' ? null : String(r.id);
    if (id !== null && !ID_RE.test(id)) throw bad(`Geçersiz kural kimliği: ${id.slice(0, 40)}`);
    if (!id) {
      let n = 1;
      while (used.has(`${prefix}-${n}`)) n++;
      id = `${prefix}-${n}`;
    }
    if (used.has(id)) throw bad(`Yinelenen kural kimliği: ${id}`);
    used.add(id);
    return id;
  };
  const b = raw.builtin || {};
  const out = {
    schema: RULE_SCHEMA,
    builtin: {
      clauseNumbering: bool(b.clauseNumbering, true),
      headings: bool(b.headings, true),
      obligation: bool(b.obligation, true),
    },
    clauseNumbering: { presets: [], patterns: [] },
    obligation: { words: [], disable: [] },
    headings: { styles: [], patterns: [] },
    table: null,
    attributes: [],
    ignore: [],
    classify: [],
  };
  const cn = raw.clauseNumbering || {};
  for (const p of list(cn.presets, 'clauseNumbering.presets')) {
    if (!CLAUSE_PRESETS[p]) throw bad(`Bilinmeyen madde numarası kalıbı: ${String(p).slice(0, 30)}`);
    if (!out.clauseNumbering.presets.includes(p)) out.clauseNumbering.presets.push(p);
  }
  for (const r of list(cn.patterns, 'clauseNumbering.patterns')) {
    regexOf(r?.regex, 'clauseNumbering');
    out.clauseNumbering.patterns.push({ id: idOf(r, 'clause'), regex: r.regex, absolute: r.absolute !== false });
  }
  const ob = raw.obligation || {};
  for (const w of list(ob.words, 'obligation.words')) {
    const match = w?.match || 'word';
    if (!['word', 'suffix', 'regex'].includes(match))
      throw bad('obligation.words[].match word | suffix | regex olmalı.');
    if (typeof w?.text !== 'string' || !w.text.trim() || w.text.length > 100)
      throw bad('obligation.words[].text 1-100 karakter.');
    if (match === 'regex') regexOf(w.text, 'obligation');
    const strength = w.strength || 'strong';
    if (!['strong', 'weak'].includes(strength)) throw bad('strength strong | weak olmalı.');
    out.obligation.words.push({ id: idOf(w, 'obligation'), text: w.text.trim(), match, strength });
  }
  for (const f of list(ob.disable, 'obligation.disable')) {
    if (!BUILTIN_FAMILIES.includes(f)) throw bad(`Bilinmeyen yerleşik aile: ${String(f).slice(0, 30)}`);
    if (!out.obligation.disable.includes(f)) out.obligation.disable.push(f);
  }
  const hd = raw.headings || {};
  const level = (v) => {
    if (v === undefined || v === null) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 9) throw bad('level 1-9 olmalı.');
    return n;
  };
  for (const r of list(hd.styles, 'headings.styles')) {
    if (typeof r?.style !== 'string' || !r.style.trim() || r.style.length > 100)
      throw bad('headings.styles[].style zorunlu.');
    out.headings.styles.push({ id: idOf(r, 'style'), style: r.style.trim(), level: level(r.level) });
  }
  for (const r of list(hd.patterns, 'headings.patterns')) {
    regexOf(r?.regex, 'headings');
    out.headings.patterns.push({ id: idOf(r, 'heading'), regex: r.regex, level: level(r.level) });
  }
  const tableOf = (t, where) => {
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw bad(`${where} bir nesne olmalı.`);
    const c = t.columns || {};
    const col = (v, k) => {
      if (v === undefined || v === null || v === '') return null;
      if (Number.isInteger(v) && v >= 1 && v <= 200) return v;
      if (typeof v === 'string' && v.trim() && v.length <= 100) return v.trim();
      throw bad(`${where}.columns.${k} başlık adı ya da 1-tabanlı sıra olmalı.`);
    };
    if (col(c.text, 'text') === null) throw bad(`${where}.columns.text zorunlu.`);
    const workbook = {};
    for (const key of workbookRoles) {
      const ref = col(c[key], key);
      if (ref !== null) workbook[key] = ref;
    }
    if (workbook.sourceId && col(c.id, 'id'))
      throw bad('Kaynak kimliği ve madde numarası için tek bir kimlik sütunu seçin.');
    const attrs = list(c.attributes, `${where}.columns.attributes`).map((a) => {
      const target = a?.target ? String(a.target) : a?.key ? `attribute:${a.key}` : null;
      if (!target || !(target === 'plannedVerificationMethod' || /^attribute:[a-z0-9_]{1,64}$/i.test(target)))
        throw bad(`${where}.columns.attributes[] key (öznitelik anahtarı) ya da target olmalı.`);
      // 2.2: yeni öznitelik tanımının görünen adı (ör. "Doğrulanacağı Faz"); yalnız verilirse saklanır.
      const label = typeof a?.label === 'string' ? a.label.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
      if (label && target === 'plannedVerificationMethod')
        throw bad(`${where}.columns.attributes[].label yalnız öznitelik hedefinde kullanılır.`);
      return { column: col(a.column, 'attributes.column'), target, ...(label ? { label } : {}) };
    });
    return {
      id: idOf(t, 'table'),
      headerRow: t.headerRow !== false,
      rowsAreClauses: t.rowsAreClauses === true,
      // 2.2: yalnız adı verilen BÜTÜN sütunlar başlık satırında varsa eşleşir (içe aktarma ekranındaki eşleme).
      ...(t.strictHeaders === true ? { strictHeaders: true } : {}),
      columns: {
        id: col(c.id, 'id'),
        text: col(c.text, 'text'),
        kind: col(c.kind, 'kind'),
        section: col(c.section, 'section'),
        ...workbook,
        attributes: attrs,
      },
    };
  };
  if (raw.table) out.table = tableOf(raw.table, 'table');
  // 2.2: ek tablo eşlemeleri (farklı başlıklı tablolar). Boşsa alan hiç yazılmaz: eski kural setleri değişmez.
  const extraTables = list(raw.tables, 'tables');
  if (extraTables.length > MAX_TABLE_MAPS) throw bad(`tables en fazla ${MAX_TABLE_MAPS} öğe olabilir.`);
  if (extraTables.length) out.tables = extraTables.map((t, i) => tableOf(t, `tables[${i}]`));
  for (const r of list(raw.attributes, 'attributes')) {
    regexOf(r?.regex, 'attributes');
    const target = String(r?.target || '');
    if (!(target === 'plannedVerificationMethod' || /^attribute:[a-z0-9_]{1,64}$/i.test(target)))
      throw bad('attributes[].target attribute:<anahtar> ya da plannedVerificationMethod olmalı.');
    out.attributes.push({ id: idOf(r, 'attr'), regex: r.regex, target, strip: r.strip !== false });
  }
  for (const r of list(raw.ignore, 'ignore')) {
    if (!IGNORE_KINDS.includes(r?.kind)) throw bad(`ignore[].kind ${IGNORE_KINDS.join(' | ')} olmalı.`);
    const item = { id: idOf(r, 'ignore'), kind: r.kind };
    if (r.kind === 'pattern') {
      regexOf(r.regex, 'ignore');
      item.regex = r.regex;
    }
    if (r.kind === 'repeatedLine') {
      const n = r.minRepeats === undefined ? 3 : Number(r.minRepeats);
      if (!Number.isInteger(n) || n < 2 || n > 1000) throw bad('minRepeats 2-1000 olmalı.');
      item.minRepeats = n;
    }
    out.ignore.push(item);
  }
  for (const r of list(raw.classify, 'classify')) {
    if (!CLASSES.includes(r?.as)) throw bad('classify[].as requirement | information | heading olmalı.');
    if (!r.regex && !r.style) throw bad('classify[] regex ya da style ister.');
    if (r.regex) regexOf(r.regex, 'classify');
    out.classify.push({
      id: idOf(r, 'classify'),
      ...(r.regex ? { regex: r.regex } : {}),
      ...(r.style ? { style: String(r.style).trim().slice(0, 100) } : {}),
      as: r.as,
    });
  }
  return out;
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Kanonik kural setini splitter'in kullandigi derlenmis bicime cevirir (saf; her cagri yeni sayaclar). */
export function compileRules(json) {
  const r = normalizeRules(json);
  const list2 = [];
  const reg = (id, kind) => list2.push({ id, kind });
  const clausePatterns = [];
  for (const p of r.clauseNumbering.presets) {
    const pr = CLAUSE_PRESETS[p];
    clausePatterns.push({
      id: `preset:${p}`,
      re: new RegExp(pr.regex, 'u'),
      absolute: pr.absolute,
      idLike: Boolean(pr.idLike),
    });
    reg(`preset:${p}`, 'clauseNumbering');
  }
  for (const p of r.clauseNumbering.patterns) {
    clausePatterns.push({ id: p.id, re: new RegExp(p.regex, 'iu'), absolute: p.absolute, idLike: false });
    reg(p.id, 'clauseNumbering');
  }
  const obligations = r.obligation.words.map((w) => {
    reg(w.id, 'obligation');
    const src =
      w.match === 'regex'
        ? w.text
        : w.match === 'suffix'
          ? `\\p{L}${escRe(w.text)}\\p{L}*`
          : `(?<![\\p{L}\\p{N}])${escRe(w.text)}(?![\\p{L}\\p{N}])`;
    return { id: w.id, re: new RegExp(src, 'iu'), strength: w.strength };
  });
  const disabled = new Set(r.builtin.obligation ? r.obligation.disable : BUILTIN_FAMILIES);
  const headingStyles = r.headings.styles.map((h) => {
    reg(h.id, 'headingStyle');
    return { id: h.id, style: h.style.toLocaleLowerCase('tr'), styleId: h.style.toLowerCase(), level: h.level };
  });
  const headingPatterns = r.headings.patterns.map((h) => {
    reg(h.id, 'headingPattern');
    return { id: h.id, re: new RegExp(h.regex, 'iu'), level: h.level };
  });
  // Önce ek eşlemeler (içe aktarma ekranında seçilen), sonra kural setinin kendi tablosu.
  const tables = [...(r.tables || []), ...(r.table ? [r.table] : [])];
  for (const t of tables) reg(t.id, 'table');
  const attributes = r.attributes.map((a) => {
    reg(a.id, 'attribute');
    return { id: a.id, re: new RegExp(a.regex, 'iu'), target: a.target, strip: a.strip };
  });
  const ignore = r.ignore.map((i) => {
    reg(i.id, 'ignore');
    return { ...i, re: i.regex ? new RegExp(i.regex, 'iu') : null };
  });
  const classify = r.classify.map((c) => {
    reg(c.id, 'classify');
    return {
      id: c.id,
      re: c.regex ? new RegExp(c.regex, 'iu') : null,
      style: c.style ? c.style.toLocaleLowerCase('tr') : null,
      as: c.as,
    };
  });
  const hits = new Map();
  return {
    // Stil kurali varsa Word stili degisen satir yeni paragraf sayilir (yoksa yerlesik birlestirme).
    styleAware: headingStyles.length > 0 || classify.some((c) => c.style),
    builtin: r.builtin,
    clausePatterns,
    obligations,
    disabled,
    headingStyles,
    headingPatterns,
    table: r.table,
    tables,
    attributes,
    ignore,
    classify,
    list: list2,
    hits,
    ignoredBy: new Map(),
    hit(id, n = 1) {
      hits.set(id, (hits.get(id) || 0) + n);
    },
  };
}

/** Kural seti yokken "eslesmeyen metin": yalniz yedek kuralla (no-obligation/too-short) kalan adaylar. */
export function unmatchedOf(candidates, limit = 200) {
  return candidates
    .filter((c) => c.classification !== 'heading' && ['no-obligation', 'too-short'].includes(c.rule))
    .slice(0, limit)
    .map((c) => ({ id: c.id, start: c.start, end: c.end, page: c.page, text: c.text.slice(0, 300) }));
}

export const RULE_EXPORT_FORMAT = 'gitsis-capture-rules';
