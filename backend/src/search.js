// ============================================================================
//  search.js — Asama 2b-3 (Y-3, 3.9.9): sunucu tarafi tam metin arama.
//    GET /api/projects/:pid/search?q=&types=&status=&doc=&level=&fields=&limit=&cursor=
//    GET /api/me/search?q=&...            -> uye oldugum tum projelerde
//  Tur: requirement | testcase | glossary | documentNode | document | thread | finding.
//
//  Yalniz PostgreSQL: eklenti (pg_trgm / unaccent) GEREKTIRMEZ. Turkce duyarsiz
//  katlama `lower(translate(x, KAYNAK, HEDEF))` ile hem SQL'de hem JS'te ayni
//  harf esleme tablosuyla yapilir (I/İ/ı/i hepsi `i`, ç→c, ğ→g, ö→o, ş→s, ü→u);
//  esleme harf-harfe uzunluk korudugu icin vurgu araliklari ham metne oturur.
//
//  Guvenlik (AGENTS.md, "LDAP and clearance policy" + degismezler 8/9/24):
//   * HAM SQL: her sorgu kendi `clearanceLevel <= currentClearance()` yuklemini,
//     cop kutusu suzgecini (`deletedAt IS NULL`), proje kapsamini ve TUR BAZLI
//     okuma iznini (rol izni -> izinli gereksinim/test tipleri) tasir.
//   * Yorum ve bulgu, hedef ogesi okunabilir degilse (gizlilik, izin, cop) HIC
//     donmez; kesit (snippet) yalniz okunabilir ogelerden uretilir.
//   * Kesit duz metindir + [baslangic, bitis) araliklari; DB'den HTML donmez.
//   * Tam eslesme yoksa benzer sonuc aranir (ek ve yazim farki). Gevseyen yalniz
//     metin kosuludur: derece, cop, proje ve izin yuklemleri ayni SQL'de kalir.
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { userPermissions, permits, allowedTypes } from './permissions.js';
import { activeRoleMap, projectRolePermissions } from './projectRoles.js';
import { buildOutline } from './specDocuments.js';
import { myProjectRows } from './reviewCommon.js';
import { getModel } from './dataModel.js';
import { FOLD_FROM, FOLD_TO, FOLD_MAP, fold } from './textFold.js';
import { documentStatusSql } from './documentStatus.js';

export const SEARCH_TYPES = [
  'requirement',
  'testcase',
  'glossary',
  'documentNode',
  'document',
  'thread',
  'finding',
  'hazard',
];
export const SEARCH_FIELDS = ['code', 'title', 'description', 'attributes', 'steps', 'source', 'comments'];
const TYPE_RANK = Object.fromEntries(SEARCH_TYPES.map((t, i) => [t, i]));
const MAX_Q = 200;
const MAX_TERMS = 12;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;
const ROW_CAP = 400; // tur basina en fazla (offset + limit + 1)
const ME_PROJECT_CAP = 50;

// --- Katlama (SQL ile JS ayni tablo) ----------------------------------------
// Asama 6: katlama tablosu textFold.js'te (kalite denetimi ve sozluk eslemesi ayni tabloyu kullanir).
export { fold };

/** HTML -> duz metin (SQL `STRIP` ile ayni adimlar). */
export function stripHtml(html) {
  return String(html ?? '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const sqlFold = (expr) =>
  Prisma.sql`lower(translate(COALESCE(${expr}, ''), ${Prisma.raw(`'${FOLD_FROM}'`)}, ${Prisma.raw(`'${FOLD_TO}'`)}))`;
/** Govde: yalniz etiketler bosluga cevrilir (katlama yok; eslesme `~` ile). */
const lightStrip = (expr) => Prisma.sql`regexp_replace(COALESCE(${expr}, ''), '<[^>]*>', ' ', 'g')`;

// --- Sorgu cozumleme ---------------------------------------------------------
const TYPE_ALIAS = {
  requirement: 'requirement',
  req: 'requirement',
  gereksinim: 'requirement',
  testcase: 'testcase',
  test: 'testcase',
  glossary: 'glossary',
  term: 'glossary',
  terim: 'glossary',
  sozluk: 'glossary',
  documentnode: 'documentNode',
  node: 'documentNode',
  section: 'documentNode',
  bolum: 'documentNode',
  document: 'document',
  belge: 'document',
  dokuman: 'document',
  thread: 'thread',
  comment: 'thread',
  yorum: 'thread',
  finding: 'finding',
  bulgu: 'finding',
  hazard: 'hazard',
  risk: 'hazard',
  tehlike: 'hazard',
};
const STATUS_ALIAS = {
  onayli: 'approved',
  onaylandi: 'approved',
  beklemede: 'pending',
  bekliyor: 'pending',
  taslak: 'draft',
  reddedildi: 'rejected',
  basarili: 'passed',
  basarisiz: 'failed',
  kosulmadi: 'not run',
  acik: 'open',
  cozuldu: 'resolved',
  kapali: 'closed',
};
const LEVEL_ALIAS = {
  user: 'user',
  kullanici: 'user',
  system: 'system',
  sistem: 'system',
  software: 'software',
  yazilim: 'software',
  hardware: 'hardware',
  donanim: 'hardware',
  subsystem: 'sub-system',
  altsistem: 'sub-system',
  acceptance: 'acceptance',
  kabul: 'acceptance',
};

/** "ucus -gecici \"tam ifade\" type:requirement status:approved doc:SGD" -> yapi. */
export function parseQuery(raw) {
  const q = String(raw ?? '');
  const out = {
    pos: [],
    neg: [],
    phrases: new Set(), // `pos` icindeki tirnakli ifadeler
    types: null,
    status: [],
    doc: [],
    level: [],
    rawFolded: fold(q).trim(),
  };
  const re = /(-?)(?:([\p{L}\p{N}_]+):)?(?:"([^"]*)"|(\S+))/gu;
  let m;
  while ((m = re.exec(q))) {
    const negative = m[1] === '-';
    const key = m[2] ? fold(m[2]) : null;
    const value = (m[3] ?? m[4] ?? '').trim();
    if (!value) continue;
    const f = fold(value).replace(/\s+/g, ' ');
    if (key && ['type', 'status', 'doc', 'level', 'tur', 'durum', 'belge', 'dokuman', 'seviye'].includes(key)) {
      if (negative) continue;
      const k = { tur: 'type', durum: 'status', belge: 'doc', dokuman: 'doc', seviye: 'level' }[key] || key;
      if (k === 'type') {
        const t = TYPE_ALIAS[f.replace(/\s/g, '')] || 'none';
        (out.types ??= new Set()).add(t);
      } else if (k === 'status') out.status.push(STATUS_ALIAS[f] || f);
      else if (k === 'doc') out.doc.push(f);
      else out.level.push(LEVEL_ALIAS[f.replace(/[\s-]/g, '')] || f);
      continue;
    }
    // "kod:deger" bilinmeyen on ek ise duz terim sayilir (iki nokta dahil).
    const text = m[2] && !m[3] ? fold(`${m[2]}:${value}`) : f;
    const isPhrase = m[3] != null;
    if (!isPhrase && text.length < 2) continue;
    if (isPhrase && text.length < 1) continue;
    if (isPhrase && !negative) out.phrases.add(text);
    (negative ? out.neg : out.pos).push(text);
  }
  out.pos = [...new Set(out.pos)].slice(0, MAX_TERMS);
  out.neg = [...new Set(out.neg)].slice(0, MAX_TERMS);
  return out;
}

const hasQualifier = (p) => p.types || p.status.length || p.doc.length || p.level.length;

// --- Benzer sonuc: ek ve yazim farki -------------------------------------------
// Katlanmis cogul, iyelik ve hal ekleri. En uzun uyan bir kez atilir.
const SUFFIXES = [
  ...['lar', 'ler', 'lari', 'leri', 'larin', 'lerin', 'larda', 'lerde', 'lardan', 'lerden'],
  ...['larina', 'lerine', 'larini', 'lerini'],
  ...['i', 'u', 'a', 'e', 'in', 'un', 'im', 'um', 'si', 'su', 'yi', 'yu', 'ya', 'ye'],
  ...['na', 'ne', 'ni', 'nu', 'nin', 'nun', 'da', 'de', 'ta', 'te', 'dan', 'den', 'tan', 'ten'],
].sort((a, b) => b.length - a.length);
const MIN_ROOT = 4;
const SOFTENS = { b: 'p', p: 'b', d: 't', t: 'd', g: 'k', k: 'g' };

/** Terim, eki atilmis koku ve kokun sonundaki b/p, d/t, g/k degisimi ("talebi" -> "talep"). */
export function stemVariants(term) {
  const suffix = SUFFIXES.find((s) => term.length - s.length >= MIN_ROOT && term.endsWith(s));
  const root = suffix ? term.slice(0, -suffix.length) : term;
  const out = new Set([term, root]);
  const swap = root.length >= MIN_ROOT && SOFTENS[root.at(-1)];
  if (swap) out.add(root.slice(0, -1) + swap);
  return [...out];
}

const TYPO_MIN = 5;
const TYPO_MAX = 20;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Bir harfi eksik, fazla, yanlis ya da yeri degismis bicimler: sozcuk basinda aranan tek POSIX ifadesi.
 * Yalniz katlanmis kod ve baslikta kullanilir. Cok kisa ya da cok uzun terimde ve rakamli kodda null:
 * SR-001 ile SR-002 ayri kayitlardir.
 */
export function typoPattern(term) {
  if (term.length < TYPO_MIN || term.length > TYPO_MAX || /\d/.test(term)) return null;
  const forms = new Set();
  for (let i = 0; i < term.length; i++) {
    const before = escapeRegex(term.slice(0, i));
    const after = escapeRegex(term.slice(i + 1));
    forms.add(before + after);
    forms.add(`${before}\\S${after}`);
    forms.add(`${before}\\S${escapeRegex(term.slice(i))}`);
    if (i + 1 < term.length) forms.add(before + escapeRegex(term[i + 1] + term[i] + term.slice(i + 2)));
  }
  return `(^|[^a-z0-9])(${[...forms].join('|')})`;
}

/**
 * Aramanin gevsetilmis bicimi. 1: tirnaksiz her terim ek ya da yazim farkiyla gecer. 2: bu terimlerden
 * biri yeter. Tirnakli ifade, -dislama ve nitelikler hicbir adimda gevsemez. Gevseyecek terim yoksa null.
 */
export function relax(parsed, step) {
  const strict = parsed.pos.filter((t) => parsed.phrases.has(t));
  const any = parsed.pos
    .filter((t) => !parsed.phrases.has(t))
    .map((t) => ({ variants: stemVariants(t), typo: typoPattern(t) }));
  if (step === 1 ? !any.some((a) => a.typo || a.variants.length > 1) : any.length < 2) return null;
  const pos = [...new Set([...strict, ...any.flatMap((a) => a.variants)])];
  return { ...parsed, pos, strict, any, oneOf: step === 2 };
}

// --- Vurgu ve kesit ----------------------------------------------------------
export function highlightRanges(text, terms) {
  const folded = fold(text);
  const ranges = [];
  for (const t of terms) {
    if (!t) continue;
    let from = 0;
    for (;;) {
      const at = folded.indexOf(t, from);
      if (at < 0) break;
      ranges.push([at, at + t.length]);
      from = at + t.length;
      if (ranges.length > 200) break;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

const SNIPPET_BEFORE = 60;
const SNIPPET_LEN = 180;

/** Kesit: eslesen ilk alanin etrafinda pencere; araliklar pencereye gore. */
export function makeSnippet(fields, terms) {
  for (const f of fields) {
    const text = f.text;
    if (!text) continue;
    const all = highlightRanges(text, terms);
    if (!all.length) continue;
    let start = Math.max(0, all[0][0] - SNIPPET_BEFORE);
    if (start > 0) {
      const sp = text.indexOf(' ', start);
      if (sp > 0 && sp < all[0][0]) start = sp + 1;
    }
    let end = Math.min(text.length, start + SNIPPET_LEN);
    if (end < text.length) {
      const sp = text.lastIndexOf(' ', end);
      if (sp > all[0][1]) end = sp;
    }
    const slice = text.slice(start, end);
    const ranges = all
      .filter(([s, e]) => e > start && s < end)
      .map(([s, e]) => [Math.max(s, start) - start, Math.min(e, end) - start]);
    return { field: f.name, text: slice, ranges, before: start > 0, after: end < text.length };
  }
  return null;
}

function leadSnippet(fields) {
  for (const f of fields)
    if (f.text) {
      const end = Math.min(f.text.length, SNIPPET_LEN);
      return { field: f.name, text: f.text.slice(0, end), ranges: [], before: false, after: end < f.text.length };
    }
  return null;
}

// --- SQL parcalari -----------------------------------------------------------
const arr = (list) => (list.length ? Prisma.sql`ARRAY[${Prisma.join(list)}]::text[]` : Prisma.sql`ARRAY[]::text[]`);

function scoreSql(parsed) {
  if (!parsed.pos.length) return Prisma.sql`0`;
  const P = arr(parsed.pos);
  return Prisma.sql`GREATEST(
    CASE WHEN f.fc <> '' AND (f.fc = ANY(${P}) OR f.fc = ${parsed.rawFolded}) THEN 100 ELSE 0 END,
    CASE WHEN f.fc <> '' AND EXISTS (SELECT 1 FROM unnest(${P}) t WHERE starts_with(f.fc, t)) THEN 80 ELSE 0 END,
    CASE WHEN f.fc <> '' AND EXISTS (SELECT 1 FROM unnest(${P}) t WHERE strpos(f.fc, t) > 0) THEN 60 ELSE 0 END,
    CASE WHEN f.ft <> '' AND EXISTS (SELECT 1 FROM unnest(${P}) t WHERE strpos(f.ft, t) > 0) THEN 40 ELSE 0 END,
    CASE WHEN f.fb <> '' THEN 20 ELSE 0 END
  ) + (SELECT COUNT(*)::int FROM unnest(${P}) t WHERE strpos(f.ft, t) > 0)`;
}

/** Terim -> Turkce duyarsiz POSIX duzenli ifadesi (harf siniflari; govde metni icin). */
const REVERSE = new Map();
for (const [from, to] of FOLD_MAP) {
  const k = to.toLowerCase();
  if (!REVERSE.has(k)) REVERSE.set(k, new Set());
  REVERSE.get(k).add(from);
}
export function termPattern(term) {
  let out = '';
  for (const ch of term) {
    if (/\s/.test(ch)) {
      if (!out.endsWith('(\\s|&nbsp;)+')) out += '(\\s|&nbsp;)+';
      continue;
    }
    const set = new Set(
      [ch, ch.toUpperCase(), ch.toLowerCase(), ...(REVERSE.get(ch.toLowerCase()) ?? [])].filter((c) => c.length === 1),
    );
    out += set.size > 1 ? `[${[...set].join('')}]` : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return out;
}

function matchAny(term) {
  return Prisma.sql`(strpos(f.fc, ${term}) > 0 OR strpos(f.ft, ${term}) > 0 OR f.fb ~ ${termPattern(term)})`;
}

/** Gevsetilmis terim: bicimlerinden biri herhangi bir yerde ya da yazim farkiyla kod/baslikta. */
function matchLoose({ variants, typo }) {
  const c = variants.map(matchAny);
  if (typo) c.push(Prisma.sql`f.fc ~ ${typo}`, Prisma.sql`f.ft ~ ${typo}`);
  return Prisma.sql`(${Prisma.join(c, ' OR ')})`;
}

function textConds(parsed) {
  const c = [];
  for (const t of parsed.any ? parsed.strict : parsed.pos) c.push(matchAny(t));
  if (parsed.any) {
    const loose = parsed.any.map(matchLoose);
    if (parsed.oneOf) c.push(Prisma.sql`(${Prisma.join(loose, ' OR ')})`);
    else c.push(...loose);
  }
  for (const t of parsed.neg) c.push(Prisma.sql`NOT ${matchAny(t)}`);
  return c;
}

/** status:/level:/doc: nitelikleri. statusExpr / typeExpr yoksa o tur elenir. */
function qualConds(parsed, { statusCol, typeCol, docCodeCol, docTitleCol }) {
  const c = [];
  for (const s of parsed.status) c.push(statusCol ? Prisma.sql`strpos(f.fs, ${s}) > 0` : Prisma.sql`FALSE`);
  for (const l of parsed.level) c.push(typeCol ? Prisma.sql`strpos(f.fty, ${l}) > 0` : Prisma.sql`FALSE`);
  for (const d of parsed.doc) {
    if (!docCodeCol) c.push(Prisma.sql`FALSE`);
    else
      c.push(
        Prisma.sql`(${sqlFold(docCodeCol)} = ${d} OR strpos(${sqlFold(docCodeCol)}, ${d}) > 0 OR strpos(${sqlFold(docTitleCol)}, ${d}) > 0)`,
      );
  }
  return c;
}

const useField = (fields, name) => !fields || fields.has(name);
const joinBody = (parts) => (parts.length ? Prisma.sql`concat_ws(' ', ${Prisma.join(parts)})` : Prisma.sql`''`);

const attrValues = (col) =>
  Prisma.sql`(CASE WHEN jsonb_typeof(${col}) = 'object' THEN (SELECT string_agg(value, ' ') FROM jsonb_each_text(${col})) ELSE '' END)`;
const stepsText = (col) =>
  Prisma.sql`(SELECT string_agg(coalesce(s->>'action','') || ' ' || coalesce(s->>'expected',''), ' ')
     FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${col}) = 'array' THEN ${col} ELSE '[]'::jsonb END) s)`;

/** Yorum/bulgu hedef ogesi: coz + okunabilirlik (gizlilik, izin, cop). */
function itemJoins(alias, ctx) {
  const L = ctx.level;
  const rt = arr(ctx.reqTypes);
  const tt = arr(ctx.testTypes);
  const joins = Prisma.sql`
    LEFT JOIN "Requirement" ir ON ${Prisma.raw(alias)}."entityType" = 'requirement' AND ir.id = ${Prisma.raw(alias)}."entityId"
    LEFT JOIN "TestCase" it ON ${Prisma.raw(alias)}."entityType" = 'testcase' AND it.id = ${Prisma.raw(alias)}."entityId"
    LEFT JOIN "GlossaryTerm" ig ON ${Prisma.raw(alias)}."entityType" = 'glossary' AND ig.id = ${Prisma.raw(alias)}."entityId"
    LEFT JOIN "DocumentNode" idn ON ${Prisma.raw(alias)}."entityType" = 'documentNode' AND idn.id = ${Prisma.raw(alias)}."entityId"
    LEFT JOIN "Requirement" nr ON nr.id = idn."requirementId"
    LEFT JOIN "TestCase" nt ON nt.id = idn."testCaseId"
    LEFT JOIN "DocumentNode" pn ON pn.id = idn.id OR pn."requirementId" = ir.id OR pn."testCaseId" = it.id
    LEFT JOIN "Document" d ON d.id = pn."documentId" AND d."clearanceLevel" <= ${L}`;
  const readable = Prisma.sql`(
    (ir.id IS NOT NULL AND ir."deletedAt" IS NULL AND ir."clearanceLevel" <= ${L} AND ir.type = ANY(${rt}))
    OR (it.id IS NOT NULL AND it."deletedAt" IS NULL AND it."clearanceLevel" <= ${L} AND it.type = ANY(${tt}))
    OR (ig.id IS NOT NULL AND ig."deletedAt" IS NULL AND ${ctx.readGeneral})
    OR (idn.id IS NOT NULL AND idn."clearanceLevel" <= ${L}
        AND (idn."requirementId" IS NULL OR (nr."deletedAt" IS NULL AND nr."clearanceLevel" <= ${L} AND nr.type = ANY(${rt})))
        AND (idn."testCaseId" IS NULL OR (nt."deletedAt" IS NULL AND nt."clearanceLevel" <= ${L} AND nt.type = ANY(${tt})))
        AND (idn."requirementId" IS NOT NULL OR idn."testCaseId" IS NOT NULL OR ${ctx.readGeneral}))
  )`;
  const targetCode = Prisma.sql`COALESCE(ir.text_id, it.text_id, ig.text_id, nr.text_id, nt.text_id,
    CASE WHEN idn.id IS NOT NULL THEN d.code || COALESCE(' ' || idn."clauseNo", '') END)`;
  const targetTitle = Prisma.sql`COALESCE(NULLIF(ir.title, ''), NULLIF(it.title, ''), ig.term, NULLIF(nr.title, ''), NULLIF(nt.title, ''), idn.heading)`;
  return { joins, readable, targetCode, targetTitle };
}

// --- Tur tanimlari -----------------------------------------------------------
/**
 * Her tur: from (SQL), where (temel), lateral (katlanmis kolonlar), select
 * (ham alanlar), fieldsOf(row) -> kesit alanlari. `parsed` + `fields` + `ctx`.
 */
function buildType(type, parsed, fields, ctx) {
  const L = ctx.level;
  const pid = ctx.pid;
  const SCL = Prisma.sql`CROSS JOIN LATERAL (SELECT ${scoreSql(parsed)} AS score OFFSET 0) sc`;
  const code = (e) => (useField(fields, 'code') ? e : Prisma.sql`''`);
  const title = (e) => (useField(fields, 'title') ? e : Prisma.sql`''`);
  const docBits = (codeCol, titleCol) => ({ docCodeCol: codeCol, docTitleCol: sqlFold(titleCol) });

  if (type === 'requirement') {
    // Cagiranin gorebildigi dogrulayan testler (bag ve test etiketi, cop kutusu, tur izni).
    const verifiers = Prisma.sql`FROM "TraceabilityLink" l
          JOIN "TestCase" vt ON vt.id = l."toId" AND vt."projectId" = l."projectId" AND vt."deletedAt" IS NULL
            AND vt."clearanceLevel" <= ${L} AND vt.type = ANY(${arr(ctx.testTypes)})
          WHERE l."projectId" = ${pid} AND l."fromId" = r.id AND l."clearanceLevel" <= ${L}
            AND l.type = ANY(${arr(ctx.verTypes)})`;
    const body = joinBody(
      [
        useField(fields, 'description') && Prisma.raw('r.description'),
        useField(fields, 'attributes') && attrValues(Prisma.raw('r.attributes')),
        useField(fields, 'source') && Prisma.sql`concat_ws(' ', r."sourceQuote", dn."clauseNo")`,
      ].filter(Boolean),
    );
    return {
      sql: Prisma.sql`
        SELECT r.id, r.text_id AS code, r.title, r.status, r."approvalStatus", r.type, r."updatedAt", r.description,
               r.attributes, r."sourceQuote", dn.id AS "nodeId", dn."clauseNo", d.id AS "documentId", d.code AS "documentCode",
               d.title AS "documentTitle", r."plannedVerificationMethod",
               EXISTS (SELECT 1 ${verifiers}) AS "hasVerifier",
               EXISTS (SELECT 1 ${verifiers} AND l."isSuspect") AS "suspectVerifier",
               sc.score, count(*) OVER () AS total
        FROM "Requirement" r
        LEFT JOIN "DocumentNode" dn ON dn."requirementId" = r.id AND dn."clearanceLevel" <= ${L}
        LEFT JOIN "Document" d ON d.id = dn."documentId" AND d."clearanceLevel" <= ${L}
        CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.raw('r.text_id')))} AS fc, ${sqlFold(title(Prisma.raw('r.title')))} AS ft,
          ${lightStrip(body)} AS fb, ${sqlFold(Prisma.sql`r."approvalStatus" || CASE WHEN r.status = 'Rejected' THEN ' rejected failed' ELSE '' END`)} AS fs,
          ${sqlFold(Prisma.raw('r.type'))} AS fty OFFSET 0) f ${SCL}
        WHERE r."projectId" = ${pid} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${L}
          AND r.type = ANY(${arr(ctx.reqTypes)})`,
      qual: { statusCol: true, typeCol: true, ...docBits(Prisma.raw('d.code'), Prisma.raw('d.title')) },
      fieldsOf: (r) => [
        { name: 'description', text: stripHtml(r.description) },
        ...Object.entries(r.attributes && typeof r.attributes === 'object' ? r.attributes : {}).map(([k, v]) => ({
          name: `attributes.${k}`,
          text: stripHtml(typeof v === 'string' ? v : JSON.stringify(v)),
        })),
        { name: 'source', text: [r.sourceQuote, r.clauseNo].filter(Boolean).join(' ') },
      ],
      shape: (r) => ({
        code: r.code,
        title: r.title,
        status: r.status,
        approvalStatus: r.approvalStatus,
        plannedVerificationMethod: r.plannedVerificationMethod,
        hasVerifier: r.hasVerifier,
        suspectVerifier: r.suspectVerifier,
        subtype: r.type,
        ...placement(r),
      }),
    };
  }

  if (type === 'testcase') {
    const body = joinBody(
      [
        useField(fields, 'description') && Prisma.raw('t.description'),
        useField(fields, 'steps') &&
          Prisma.sql`concat_ws(' ', ${Prisma.raw('t.preconditions')}, ${stepsText(Prisma.raw('t.steps'))})`,
        useField(fields, 'attributes') && attrValues(Prisma.raw('t.attributes')),
      ].filter(Boolean),
    );
    return {
      sql: Prisma.sql`
        SELECT t.id, t.text_id AS code, t.title, t.status, t."approvalStatus", t."verificationStatus", t.type, t."updatedAt",
               t.description, t.preconditions, t.steps, t.attributes, dn.id AS "nodeId", dn."clauseNo", d.id AS "documentId",
               d.code AS "documentCode", d.title AS "documentTitle", sc.score, count(*) OVER () AS total
        FROM "TestCase" t
        LEFT JOIN "DocumentNode" dn ON dn."testCaseId" = t.id AND dn."clearanceLevel" <= ${L}
        LEFT JOIN "Document" d ON d.id = dn."documentId" AND d."clearanceLevel" <= ${L}
        CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.raw('t.text_id')))} AS fc, ${sqlFold(title(Prisma.raw('t.title')))} AS ft,
          ${lightStrip(body)} AS fb, ${sqlFold(Prisma.sql`t."approvalStatus" || ' ' || t."verificationStatus"`)} AS fs,
          ${sqlFold(Prisma.raw('t.type'))} AS fty OFFSET 0) f ${SCL}
        WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${L}
          AND t.type = ANY(${arr(ctx.testTypes)})`,
      qual: { statusCol: true, typeCol: true, ...docBits(Prisma.raw('d.code'), Prisma.raw('d.title')) },
      fieldsOf: (r) => [
        { name: 'description', text: stripHtml(r.description) },
        { name: 'preconditions', text: stripHtml(r.preconditions) },
        ...(Array.isArray(r.steps) ? r.steps : []).flatMap((s, i) => [
          { name: `steps.${i + 1}.action`, text: stripHtml(s?.action) },
          { name: `steps.${i + 1}.expected`, text: stripHtml(s?.expected) },
        ]),
        ...Object.entries(r.attributes && typeof r.attributes === 'object' ? r.attributes : {}).map(([k, v]) => ({
          name: `attributes.${k}`,
          text: stripHtml(typeof v === 'string' ? v : JSON.stringify(v)),
        })),
      ],
      shape: (r) => ({
        code: r.code,
        title: r.title,
        status: r.status,
        approvalStatus: r.approvalStatus,
        verificationStatus: r.verificationStatus,
        subtype: r.type,
        ...placement(r),
      }),
    };
  }

  if (type === 'glossary') {
    if (!ctx.readGeneralBool) return null;
    const body = joinBody([useField(fields, 'description') && Prisma.raw('g.definition')].filter(Boolean));
    return {
      sql: Prisma.sql`
        SELECT g.id, g.text_id AS code, g.term AS title, g.definition, g."updatedAt", sc.score, count(*) OVER () AS total
        FROM "GlossaryTerm" g
        CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.raw('g.text_id')))} AS fc, ${sqlFold(title(Prisma.raw('g.term')))} AS ft,
          ${lightStrip(body)} AS fb, '' AS fs, '' AS fty OFFSET 0) f ${SCL}
        WHERE g."projectId" = ${pid} AND g."deletedAt" IS NULL`,
      qual: {},
      fieldsOf: (r) => [{ name: 'description', text: stripHtml(r.definition) }],
      shape: (r) => ({ code: r.code, title: r.title }),
    };
  }

  if (type === 'documentNode') {
    if (!ctx.readGeneralBool) return null;
    const body = joinBody(
      [
        useField(fields, 'description') && Prisma.raw('n.body'),
        useField(fields, 'source') && Prisma.raw('n."clauseNo"'),
      ].filter(Boolean),
    );
    return {
      sql: Prisma.sql`
        SELECT n.id, d.code || COALESCE(' ' || n."clauseNo", '') AS code, n.heading AS title, n.body, n."clauseNo", n.kind,
               n."updatedAt", n.id AS "nodeId", d.id AS "documentId", d.code AS "documentCode", d.title AS "documentTitle",
               sc.score, count(*) OVER () AS total
        FROM "DocumentNode" n
        JOIN "Document" d ON d.id = n."documentId" AND d."clearanceLevel" <= ${L}
        CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.raw(`d.code || COALESCE(' ' || n."clauseNo", '')`)))} AS fc,
          ${sqlFold(title(Prisma.raw('n.heading')))} AS ft, ${lightStrip(body)} AS fb, '' AS fs, '' AS fty OFFSET 0) f ${SCL}
        WHERE n."projectId" = ${pid} AND n."clearanceLevel" <= ${L} AND n.kind IN ('heading', 'text', 'clause')`,
      qual: { ...docBits(Prisma.raw('d.code'), Prisma.raw('d.title')) },
      fieldsOf: (r) => [
        { name: 'description', text: stripHtml(r.body) },
        { name: 'source', text: r.clauseNo || '' },
      ],
      shape: (r) => ({ code: r.code, title: r.title || '', subtype: r.kind, ...placement(r) }),
    };
  }

  if (type === 'document') {
    if (!ctx.readGeneralBool) return null;
    const body = joinBody(
      [
        useField(fields, 'description') && Prisma.sql`concat_ws(' ', ${Prisma.raw('d.description')}, d."versionLabel")`,
      ].filter(Boolean),
    );
    const status = documentStatusSql(Prisma.raw('d'));
    return {
      sql: Prisma.sql`
        SELECT d.id, d.code, d.title, ${status} AS status, d.description, d."versionLabel", d."updatedAt", d.id AS "documentId",
               d.code AS "documentCode", d.title AS "documentTitle", sc.score, count(*) OVER () AS total
        FROM "Document" d
        CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.raw('d.code')))} AS fc, ${sqlFold(title(Prisma.raw('d.title')))} AS ft,
          ${lightStrip(body)} AS fb, ${sqlFold(status)} AS fs, '' AS fty OFFSET 0) f ${SCL}
        WHERE d."projectId" = ${pid} AND d."clearanceLevel" <= ${L}`,
      qual: { statusCol: true, ...docBits(Prisma.raw('d.code'), Prisma.raw('d.title')) },
      fieldsOf: (r) => [{ name: 'description', text: stripHtml(`${r.description || ''} ${r.versionLabel || ''}`) }],
      shape: (r) => ({ code: r.code, title: r.title, status: r.status, documentCode: r.code, documentTitle: r.title }),
    };
  }

  if (type === 'thread') {
    const ij = itemJoins('th', ctx);
    const body = useField(fields, 'comments')
      ? Prisma.sql`(SELECT string_agg(${Prisma.raw('c.body')}, ' ') FROM "ThreadComment" c WHERE c."threadId" = th.id AND c."deletedAt" IS NULL)`
      : Prisma.sql`''`;
    return {
      sql: Prisma.sql`
        SELECT th.id, th.status, th."entityType", th."entityId", th."anchorQuote", th."lastActivityAt" AS "updatedAt",
               ${ij.targetCode} AS "targetCode", ${ij.targetTitle} AS "targetTitle", COALESCE(ir.type, it.type, nr.type, nt.type) AS "targetType", d.id AS "documentId", d.code AS "documentCode",
               d.title AS "documentTitle", pn.id AS "nodeId",
               (SELECT jsonb_agg(jsonb_build_object('body', c.body, 'author', c."authorName") ORDER BY c."createdAt")
                  FROM "ThreadComment" c WHERE c."threadId" = th.id AND c."deletedAt" IS NULL) AS comments,
               sc.score, count(*) OVER () AS total
        FROM "CommentThread" th ${ij.joins}
        CROSS JOIN LATERAL (SELECT '' AS fc, ${sqlFold(title(Prisma.sql`${ij.targetCode}`))} AS ft, ${lightStrip(body)} AS fb,
          ${sqlFold(Prisma.raw('th.status'))} AS fs, '' AS fty OFFSET 0) f ${SCL}
        WHERE th."projectId" = ${pid} AND th."clearanceLevel" <= ${L} AND ${ij.readable}`,
      qual: { statusCol: true, ...docBits(Prisma.raw('d.code'), Prisma.raw('d.title')) },
      fieldsOf: (r) =>
        (Array.isArray(r.comments) ? r.comments : []).map((c, i) => ({
          name: `comments.${i + 1}`,
          text: stripHtml(c?.body),
          author: c?.author,
        })),
      shape: (r) => ({
        code: r.targetCode || '',
        title: r.targetTitle || '',
        status: r.status,
        target: { entityType: r.entityType, entityId: r.entityId, subtype: r.targetType || null },
        ...placement(r),
      }),
    };
  }

  if (type === 'finding') {
    const ij = itemJoins('fi', ctx);
    const body = useField(fields, 'comments')
      ? Prisma.sql`concat_ws(' ', fi.text, fi."dispositionRationale", fi."anchorQuote")`
      : Prisma.sql`''`;
    return {
      sql: Prisma.sql`
        SELECT fi.id, 'BLG-' || fi.seq AS code, fi.status, fi.severity, fi.type AS "findingType", fi.text, fi."dispositionRationale",
               fi."anchorQuote", fi."entityType", fi."entityId", fi."campaignId", fi."updatedAt",
               ${ij.targetCode} AS "targetCode", ${ij.targetTitle} AS "targetTitle", COALESCE(ir.type, it.type, nr.type, nt.type) AS "targetType", d.id AS "documentId", d.code AS "documentCode",
               d.title AS "documentTitle", pn.id AS "nodeId", sc.score, count(*) OVER () AS total
        FROM "ReviewFinding" fi ${ij.joins}
        CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.sql`'BLG-' || fi.seq`))} AS fc, ${sqlFold(title(ij.targetCode))} AS ft,
          ${lightStrip(body)} AS fb, ${sqlFold(Prisma.sql`fi.status || ' ' || fi.severity`)} AS fs, '' AS fty OFFSET 0) f ${SCL}
        WHERE fi."projectId" = ${pid} AND fi."clearanceLevel" <= ${L} AND ${ij.readable}
          AND EXISTS (SELECT 1 FROM "ReviewCampaign" c WHERE c.id = fi."campaignId"
            AND c."projectId" = fi."projectId" AND c."clearanceLevel" <= ${L})`,
      qual: { statusCol: true, ...docBits(Prisma.raw('d.code'), Prisma.raw('d.title')) },
      fieldsOf: (r) => [
        { name: 'comments', text: stripHtml(r.text) },
        { name: 'rationale', text: stripHtml(r.dispositionRationale) },
        { name: 'quote', text: stripHtml(r.anchorQuote) },
      ],
      shape: (r) => ({
        code: r.code,
        title: r.targetCode ? `${r.targetCode}${r.targetTitle ? ` — ${r.targetTitle}` : ''}` : '',
        status: r.status,
        severity: r.severity,
        subtype: r.findingType,
        target: { entityType: r.entityType, entityId: r.entityId, subtype: r.targetType || null },
        campaignId: r.campaignId,
        ...placement(r),
      }),
    };
  }
  if (type === 'hazard' && ctx.reqTypes.length) {
    const body = joinBody(
      [
        useField(fields, 'description') && Prisma.sql`safe.description`,
        useField(fields, 'attributes') &&
          Prisma.sql`concat_ws(' ', h.phase, h.category, h.causes::text, h.effects::text)`,
      ].filter(Boolean),
    );
    return {
      sql: Prisma.sql`
        SELECT h.id, h.code, h.title, h.status, h.category, h.phase, h.causes, h.effects,
               safe.description, h."updatedAt", sc.score, count(*) OVER () AS total
          FROM "Hazard" h JOIN "Project" p ON p.id = h."projectId" AND p."hazardsEnabled"
          CROSS JOIN LATERAL (SELECT CASE WHEN gitsis_what_if_rich_readable(
            h."projectId", h.description, ${L}::int, ${arr(ctx.reqTypes)}, ${arr(ctx.testTypes)})
            THEN h.description ELSE '' END AS description OFFSET 0) safe
          CROSS JOIN LATERAL (SELECT ${sqlFold(code(Prisma.raw('h.code')))} AS fc, ${sqlFold(title(Prisma.raw('h.title')))} AS ft,
            ${lightStrip(body)} AS fb, ${sqlFold(Prisma.sql`h.status`)} AS fs, '' AS fty OFFSET 0) f ${SCL}
          WHERE h."projectId" = ${pid} AND h."deletedAt" IS NULL AND h."clearanceLevel" <= ${L}`,
      qual: { statusCol: true },
      fieldsOf: (row) => [
        { name: 'description', text: stripHtml(row.description) },
        { name: 'category', text: row.category },
        { name: 'phase', text: row.phase },
        { name: 'causes', text: Array.isArray(row.causes) ? row.causes.join(' ') : '' },
        { name: 'effects', text: Array.isArray(row.effects) ? row.effects.join(' ') : '' },
      ],
      shape: (row) => ({ code: row.code, title: row.title, status: row.status }),
    };
  }
  return null;
}

function placement(r) {
  return {
    documentId: r.documentId || null,
    documentCode: r.documentCode || null,
    documentTitle: r.documentTitle || null,
    nodeId: r.nodeId || null,
  };
}

async function runType(type, parsed, fields, ctx, take) {
  const def = buildType(type, parsed, fields, ctx);
  if (!def) return { rows: [], total: 0, def: null };
  const conds = [...textConds(parsed), ...qualConds(parsed, def.qual)];
  const where = conds.length ? Prisma.sql` AND ${Prisma.join(conds, ' AND ')}` : Prisma.empty;
  const scored = Prisma.sql`${def.sql}${where} ORDER BY sc.score DESC, "updatedAt" DESC, id LIMIT ${take}`;
  const rows = await prisma.$queryRaw(scored);
  return { rows, total: rows.length ? Number(rows[0].total) : 0, def };
}

// --- Cekirdek ---------------------------------------------------------------
function contextFor(pid, perms, level) {
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  const readGeneralBool = permits(perms, 'read', null);
  return {
    pid,
    level,
    reqTypes,
    testTypes,
    readGeneralBool,
    readGeneral: readGeneralBool ? Prisma.sql`TRUE` : Prisma.sql`FALSE`,
  };
}

/** Skoru dogru hesaplamak icin: ORDER BY ifadesi `f.*` kolonlarini kullanir (lateral takma adi `f`). */
export async function searchProject({ pid, perms, level, parsed, types, fields, take }) {
  const ctx = contextFor(pid, perms, level);
  ctx.verTypes = (await getModel(prisma, pid)).verificationLinkTypes;
  const result = [];
  const counts = {};
  const wanted = SEARCH_TYPES.filter((t) => types.has(t));
  const lists = await Promise.all(wanted.map((t) => runType(t, parsed, fields, ctx, take)));
  wanted.forEach((type, i) => {
    const { rows, total, def } = lists[i];
    if (type !== 'hazard' || total > 0) counts[type] = total;
    if (!def) return;
    for (const r of rows) result.push({ type, row: r, def });
  });
  return { result, counts };
}

const sumCounts = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

/**
 * Tam arama bos donerse sirayla gevsetilmis aramalari dener (0: tam, 1 ve 2: relax). `step` verilmisse
 * yalniz o adim calisir: sonraki sayfa ilk sayfanin aramasini surdurur.
 * @param {(parsed: object) => Promise<{counts: object}>} run
 */
async function searchWithFallback(run, parsed, step) {
  let empty = null;
  for (const s of step == null ? [0, 1, 2] : [step]) {
    const used = s ? relax(parsed, s) : parsed;
    if (!used) continue;
    const found = await run(used);
    const total = sumCounts(found.counts);
    if (total > 0) return { ...found, total, used, step: s };
    empty ??= found;
  }
  return { result: [], counts: {}, ...empty, total: 0, used: parsed, step: 0 };
}

/** Ham satir -> API ogesi (kesit + vurgu). */
function toItem(type, row, def, parsed, pid) {
  const shape = def.shape(row);
  const code = shape.code || '';
  const title = shape.title || '';
  const fields = def.fieldsOf(row);
  const snippet = parsed.pos.length ? makeSnippet(fields, parsed.pos) : leadSnippet(fields);
  const { documentCode, documentTitle, documentId, nodeId, ...rest } = shape;
  return {
    type,
    id: row.id,
    projectId: pid,
    code,
    codeRanges: parsed.pos.length ? highlightRanges(code, parsed.pos) : [],
    title,
    titleRanges: parsed.pos.length ? highlightRanges(title, parsed.pos) : [],
    ...rest,
    documentId: documentId || null,
    documentCode: documentCode || null,
    documentTitle: documentTitle || null,
    nodeId: nodeId || null,
    sectionNumber: null,
    breadcrumb: [],
    snippet: snippet && snippet.text ? { ...snippet, text: snippet.text } : null,
    score: Number(row.score ?? 0),
    updatedAt: row.updatedAt,
  };
}

/** Sayfadaki ogelere belge > bolum izi ve bolum numarasi ekler (tek toplu sorgu / belge). */
async function addBreadcrumbs(items) {
  const docIds = [...new Set(items.map((i) => i.documentId).filter(Boolean))];
  if (!docIds.length) return;
  const nodes = await prisma.documentNode.findMany({
    where: { documentId: { in: docIds }, clearanceLevel: { lte: currentClearance() ?? 1 } },
    select: { id: true, documentId: true, parentNodeId: true, sortKey: true, kind: true, heading: true },
  });
  const byDoc = new Map();
  for (const n of nodes) {
    if (!byDoc.has(n.documentId)) byDoc.set(n.documentId, []);
    byDoc.get(n.documentId).push(n);
  }
  const outlines = new Map();
  for (const [docId, list] of byDoc) {
    const outline = buildOutline(list);
    outlines.set(docId, new Map(outline.map((n) => [n.id, n])));
  }
  for (const it of items) {
    if (!it.documentId || !it.nodeId) {
      if (it.documentId) it.breadcrumb = [it.documentCode].filter(Boolean);
      continue;
    }
    const map = outlines.get(it.documentId);
    const node = map?.get(it.nodeId);
    if (!node) continue;
    it.sectionNumber = node.sectionNumber || null;
    const trail = [];
    let cur = node.kind === 'heading' ? node : map.get(node.parentNodeId);
    let guard = 0;
    while (cur && guard++ < 60) {
      if (cur.kind === 'heading' && cur.heading) trail.unshift(`${cur.number ? `${cur.number} ` : ''}${cur.heading}`);
      cur = cur.parentNodeId ? map.get(cur.parentNodeId) : null;
    }
    it.breadcrumb = [it.documentCode, ...trail].filter(Boolean);
  }
}

// --- Parametreler -------------------------------------------------------------
function readOptions(query) {
  const raw = query.q;
  if (typeof raw !== 'string') throw bad('q parametresi zorunludur.', 400, 'SEARCH_QUERY_REQUIRED');
  if (raw.length > MAX_Q) throw bad(`Arama ifadesi en fazla ${MAX_Q} karakter olabilir.`, 400, 'SEARCH_QUERY_TOO_LONG');
  const list = (v) =>
    String(v ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const parsed = parseQuery(raw);
  for (const d of list(query.doc)) parsed.doc.push(fold(d));
  for (const s of list(query.status)) parsed.status.push(STATUS_ALIAS[fold(s)] || fold(s));
  for (const l of list(query.level)) parsed.level.push(LEVEL_ALIAS[fold(l).replace(/[\s-]/g, '')] || fold(l));

  let types = new Set(SEARCH_TYPES);
  if (query.types != null && query.types !== '') {
    const given = list(query.types);
    const unknown = given.filter((t) => !TYPE_ALIAS[fold(t)]);
    if (unknown.length) throw bad(`Bilinmeyen tür: ${unknown.join(', ')}.`, 400, 'SEARCH_BAD_TYPE');
    types = new Set(given.map((t) => TYPE_ALIAS[fold(t)]));
  }
  if (parsed.types) types = new Set([...types].filter((t) => parsed.types.has(t)));

  let fields = null;
  if (query.fields != null && query.fields !== '') {
    const given = list(query.fields);
    const unknown = given.filter((f) => !SEARCH_FIELDS.includes(f));
    if (unknown.length) throw bad(`Bilinmeyen alan: ${unknown.join(', ')}.`, 400, 'SEARCH_BAD_FIELD');
    fields = new Set(given);
  }
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(query.limit, 10) || DEFAULT_LIMIT));
  let offset = 0;
  let step = null; // ilk sayfa: gerekirse benzer sonuclar da denenir
  if (query.cursor) {
    try {
      const cursor = JSON.parse(Buffer.from(String(query.cursor), 'base64url').toString('utf8'));
      offset = Number(cursor.o);
      step = cursor.s ?? 0; // eski imlecte adim yoktur
    } catch {
      offset = NaN;
    }
    if (!Number.isInteger(offset) || offset < 0 || offset > ROW_CAP || ![0, 1, 2].includes(step))
      throw bad('cursor değeri geçersiz.', 400, 'SEARCH_BAD_CURSOR');
  }
  return { parsed, types, fields, limit, offset, step };
}

const encodeCursor = (o, s) => Buffer.from(JSON.stringify({ o, s })).toString('base64url');
const usable = (p) => p.pos.length > 0 || hasQualifier(p);

function mergeAndPage(entries, offset, limit) {
  entries.sort(
    (a, b) =>
      b.row.score - a.row.score ||
      TYPE_RANK[a.type] - TYPE_RANK[b.type] ||
      new Date(b.row.updatedAt) - new Date(a.row.updatedAt) ||
      String(a.row.id).localeCompare(String(b.row.id)),
  );
  return { page: entries.slice(offset, offset + limit), more: entries.length > offset + limit };
}

function publicParsed(p) {
  return {
    terms: p.pos,
    excluded: p.neg,
    types: p.types ? [...p.types] : null,
    status: p.status,
    doc: p.doc,
    level: p.level,
  };
}

// --- Yonlendiriciler -----------------------------------------------------------
/** /api/projects/:pid/search (mergeParams: pid). */
export const searchRouter = express.Router({ mergeParams: true });

searchRouter.get(
  '/',
  wrap(async (req, res) => {
    const { parsed, types, fields, limit, offset, step } = readOptions(req.query);
    if (!usable(parsed))
      return res.json({ q: req.query.q, query: publicParsed(parsed), items: [], counts: {}, nextCursor: null });
    const pid = req.params.pid;
    const perms = await userPermissions(prisma, req);
    const take = Math.min(ROW_CAP, offset + limit + 1);
    const level = currentClearance() ?? 1;
    const found = await searchWithFallback(
      (used) => searchProject({ pid, perms, level, parsed: used, types, fields, take }),
      parsed,
      step,
    );
    const { page, more } = mergeAndPage(found.result, offset, limit);
    const items = page.map((e) => toItem(e.type, e.row, e.def, found.used, pid));
    await addBreadcrumbs(items);
    res.json({
      q: req.query.q,
      query: publicParsed(parsed),
      items,
      counts: found.counts,
      total: found.total,
      ...(found.step > 0 && { similar: true }),
      nextCursor: more && offset + limit < ROW_CAP ? encodeCursor(offset + limit, found.step) : null,
    });
  }),
);

/** /api/me/search — caller'in uye oldugu projelerde (her projede ayni kurallar). */
export const meSearchRouter = express.Router();

meSearchRouter.get(
  '/',
  wrap(async (req, res) => {
    const { parsed, types, fields, limit, offset, step } = readOptions(req.query);
    if (!usable(parsed))
      return res.json({ q: req.query.q, query: publicParsed(parsed), items: [], counts: {}, nextCursor: null });
    const userId = req.auth?.userId;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, roleKey: true, isActive: true },
    });
    if (!user || user.isActive === false || user.roleKey === 'admin')
      return res.json({ q: req.query.q, query: publicParsed(parsed), items: [], counts: {}, nextCursor: null });
    // 2.3: Yonetici uye olmadigi projelerde de arar ('yonetici' rolu; myProjectRows).
    const [members, roleByKey] = await Promise.all([
      myProjectRows(prisma, user, { take: ME_PROJECT_CAP }),
      activeRoleMap(prisma),
    ]);
    const take = Math.min(ROW_CAP, offset + limit + 1);
    const level = currentClearance() ?? 1;
    const searchAll = async (used) => {
      const result = [];
      const counts = {};
      const projectCounts = {};
      for (const m of members) {
        const perms = projectRolePermissions(roleByKey, m.roleKey);
        const found = await searchProject({ pid: m.projectId, perms, level, parsed: used, types, fields, take });
        for (const e of found.result) result.push({ ...e, projectId: m.projectId, projectName: m.project.name });
        for (const [k, v] of Object.entries(found.counts)) counts[k] = (counts[k] || 0) + v;
        projectCounts[m.projectId] = sumCounts(found.counts);
      }
      return { result, counts, projectCounts };
    };
    const found = await searchWithFallback(searchAll, parsed, step);
    const { page, more } = mergeAndPage(found.result, offset, limit);
    const items = page.map((e) => ({
      ...toItem(e.type, e.row, e.def, found.used, e.projectId),
      projectName: e.projectName,
    }));
    await addBreadcrumbs(items);
    res.json({
      q: req.query.q,
      query: publicParsed(parsed),
      items,
      counts: found.counts,
      projectCounts: found.projectCounts,
      total: found.total,
      ...(found.step > 0 && { similar: true }),
      nextCursor: more && offset + limit < ROW_CAP ? encodeCursor(offset + limit, found.step) : null,
    });
  }),
);
