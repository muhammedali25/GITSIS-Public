// ============================================================================
//  linkSuggestions.js — 50 madde (36): "Bağ kur" önerileri.
//
//    GET /api/projects/:pid/reports/link-suggestions?sourceId=&documentId=&limit=5
//
//  Soldaki secili madde icin dogrudan bagli sag dokumandaki en benzer maddeler.
//  Benzerlik: karakter 4-gram TF-IDF kosinus (paket yok). Turkce: metin tr yereliyle kucuk
//  harfe cevrilir (I -> ı, İ -> i), HTML ve noktalama atilir, kelimeler bosluklarla
//  cevrelenir; 4-gram'lar ek yiginini (-ler, -nin, -dır ...) kokten ayri tutar, boylece
//  "sicaklik" / "sicakligi" / "sicakliktan" ortak kok n-gram'lariyla eslesir — hafif bir
//  govdeleyiciye gerek kalmaz.
//  Sinirlar: aday sayisi CANDIDATE_MAX (asilirsa 413 SUGGEST_TOO_LARGE), madde metni
//  TEXT_MAX karakter, hesap TIME_BUDGET_MS'yi asarsa o ana dek bakilan adaylarla
//  `partial: true` doner. Gizlilik: kaynak ve adaylar istek kapsamli Prisma ile (gizlilik
//  etiketi + cop kutusu SQL'de) ve yalniz okunabilir tiplerden okunur; okunamayan madde
//  hesaba hic girmez, zaten bagli olanlar (her yon, her tip) cikarilir.
// ============================================================================
import { loadMapItemLinks } from './mapItemLinks.js';
import { LINK_TYPE } from './constants.js';
import { bad } from './chainCommon.js';
import { userPermissions, allowedTypes } from './permissions.js';

export const CANDIDATE_MAX = 3000;
export const TEXT_MAX = 2000;
export const TIME_BUDGET_MS = 1500;
const MIN_SCORE = 0.05;
const N = 4;

const strip = (s) =>
  String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');

/** Turkce duyarli normallestirme: tr kucuk harf, harf/rakam disi bosluk. */
export function normalizeTr(text) {
  return strip(text)
    .slice(0, TEXT_MAX)
    .toLocaleLowerCase('tr')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Karakter n-gram sayilari (kelime basina bosluk dolgulu). */
export function ngrams(text, n = N) {
  const out = new Map();
  for (const w of normalizeTr(text).split(' ')) {
    if (!w) continue;
    const s = ` ${w} `;
    if (s.length <= n) {
      out.set(s, (out.get(s) || 0) + 1);
      continue;
    }
    for (let i = 0; i + n <= s.length; i++) {
      const g = s.slice(i, i + n);
      out.set(g, (out.get(g) || 0) + 1);
    }
  }
  return out;
}

/**
 * Kaynak metne gore adaylari puanlar (TF-IDF kosinus).
 * @param {string} sourceText
 * @param {Array<{ id: string, text: string }>} candidates
 * @returns {{ scores: Array<{ id: string, score: number }>, partial: boolean }}
 */
export function rankBySimilarity(sourceText, candidates, { deadline = Infinity, now = () => Date.now() } = {}) {
  const src = ngrams(sourceText);
  if (!src.size) return { scores: [], partial: false };
  const vecs = [];
  const df = new Map();
  let partial = false;
  for (const c of candidates) {
    if (now() > deadline) {
      partial = true;
      break;
    }
    const v = ngrams(c.text);
    vecs.push({ id: c.id, v });
    for (const g of v.keys()) df.set(g, (df.get(g) || 0) + 1);
  }
  for (const g of src.keys()) df.set(g, (df.get(g) || 0) + 1);
  const docs = vecs.length + 1;
  const idf = (g) => Math.log((1 + docs) / (1 + (df.get(g) || 0))) + 1;
  const weigh = (v) => {
    const w = new Map();
    let norm = 0;
    for (const [g, tf] of v) {
      const x = (1 + Math.log(tf)) * idf(g);
      w.set(g, x);
      norm += x * x;
    }
    return { w, norm: Math.sqrt(norm) };
  };
  const s = weigh(src);
  const scores = [];
  for (const { id, v } of vecs) {
    const c = weigh(v);
    if (!c.norm || !s.norm) continue;
    let dot = 0;
    for (const [g, x] of c.w) {
      const y = s.w.get(g);
      if (y) dot += x * y;
    }
    scores.push({ id, score: dot / (c.norm * s.norm) });
  }
  return { scores, partial };
}

const textOf = (r) => `${r.title || ''} ${r.description || ''}`;

// Only show literal overlaps as evidence. Inflectional matches still affect ranking.
const filler = new Set([
  'için',
  'veya',
  'olarak',
  'olan',
  'sistem',
  'olmalıdır',
  'edilmelidir',
  'gereklidir',
  'shall',
  'must',
  'should',
  'with',
  'from',
  'that',
  'this',
  'will',
  'system',
]);
function commonTerms(first, second) {
  const target = new Set(normalizeTr(second).split(' '));
  return [...new Set(normalizeTr(first).split(' '))]
    .filter((word) => word.length >= 3 && word.length <= 32 && !filler.has(word) && target.has(word))
    .sort((a, b) => b.length - a.length)
    .slice(0, 3);
}

/** @param {object} db istek kapsamli Prisma */
export async function linkSuggestions(db, req, pid, query) {
  const started = Date.now();
  const sourceId = typeof query.sourceId === 'string' ? query.sourceId : '';
  const documentId = query.documentId ? String(query.documentId) : null;
  const limit = Math.min(Math.max(Number(query.limit) || 5, 1), 10);
  if (!sourceId) throw bad('sourceId zorunlu.', 400, 'INVALID_ID');
  if (!documentId || query.type != null) throw bad('Hedef dokümanı seçin.', 400, 'INVALID_FIELD');
  const perms = await userPermissions(db, req);
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  const select = { id: true, text_id: true, title: true, description: true, type: true };
  const [srcReq, srcTest] = await Promise.all([
    reqTypes.length
      ? db.requirement.findFirst({ where: { id: sourceId, projectId: pid, type: { in: reqTypes } }, select })
      : null,
    testTypes.length
      ? db.testCase.findFirst({ where: { id: sourceId, projectId: pid, type: { in: testTypes } }, select })
      : null,
  ]);
  const source = srcReq || srcTest;
  if (!source) throw bad('Kaynak madde bulunamadı.', 404, 'NOT_FOUND');
  if (documentId && !(await db.document.findFirst({ where: { id: documentId, projectId: pid }, select: { id: true } })))
    throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  const wantReq = reqTypes;
  const wantTest = srcTest ? [] : testTypes;
  const where = (types, kind) => ({
    projectId: pid,
    type: { in: types },
    id: { not: sourceId },
    documentNode: { is: { documentId, kind } },
  });
  const [nReq, nTest] = await Promise.all([
    wantReq.length ? db.requirement.count({ where: where(wantReq, 'requirement') }) : 0,
    wantTest.length ? db.testCase.count({ where: where(wantTest, 'testItem') }) : 0,
  ]);
  if (nReq + nTest > CANDIDATE_MAX)
    throw bad(
      `Öneri için hedef kaynak çok büyük (${nReq + nTest} madde; en fazla ${CANDIDATE_MAX}). Sağda daha küçük bir doküman seçin.`,
      413,
      'SUGGEST_TOO_LARGE',
      { total: nReq + nTest, max: CANDIDATE_MAX },
    );
  const [reqs, tests, linked] = await Promise.all([
    nReq ? db.requirement.findMany({ where: where(wantReq, 'requirement'), select }) : [],
    nTest ? db.testCase.findMany({ where: where(wantTest, 'testItem'), select }) : [],
    db.traceabilityLink.findMany({
      where: { projectId: pid, OR: [{ fromId: sourceId }, { toId: sourceId }] },
      select: { fromId: true, toId: true },
    }),
  ]);
  const already = new Set(linked.map((l) => (l.fromId === sourceId ? l.toId : l.fromId)));
  const byId = new Map();
  for (const r of reqs) byId.set(r.id, { entityType: 'requirement', row: r });
  for (const t of tests) byId.set(t.id, { entityType: 'testcase', row: t });
  // Apply the same document and direction policy as the write path before ranking.
  const allows = await loadMapItemLinks(db, pid, [sourceId, ...byId.keys()]);
  const candidates = [];
  let excludedLinked = 0;
  for (const entry of byId.values()) {
    const { id } = entry.row;
    if (already.has(id)) {
      excludedLinked++;
      continue;
    }
    const type = srcTest || entry.entityType === 'testcase' ? LINK_TYPE.VERIFIES : LINK_TYPE.SATISFIES;
    if (allows(sourceId, id, type).ok) entry.direction = 'forward';
    else if (allows(id, sourceId, type).ok) entry.direction = 'reverse';
    else continue;
    entry.relationType = type;
    candidates.push({ id, text: textOf(entry.row) });
  }
  const { scores, partial } = rankBySimilarity(textOf(source), candidates, {
    deadline: started + TIME_BUDGET_MS,
  });
  const top = scores
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || byId.get(a.id).row.text_id.localeCompare(byId.get(b.id).row.text_id))
    .slice(0, limit)
    .map(({ id, score }) => {
      const { entityType, row, direction, relationType } = byId.get(id);
      return {
        id,
        entityType,
        direction,
        relationType,
        sharedTerms: commonTerms(textOf(source), textOf(row)),
        text_id: row.text_id,
        title: row.title || '',
        type: row.type,
        score: Math.round(score * 1000) / 1000,
      };
    });
  return {
    sourceId,
    suggestions: top,
    considered: candidates.length,
    excludedLinked,
    partial,
    ms: Date.now() - started,
  };
}
