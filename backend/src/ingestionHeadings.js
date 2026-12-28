import { bad } from './chainCommon.js';
import { KEYWORD_HEADING_RE } from './clauseSplitter.js';

export const headingValue = (c) => String(c.explicitTitle ? c.title : c.text).trim();
export function headingForWrite(c) {
  const value = headingValue(c);
  if (!value || value.length > 500)
    throw bad('Başlık metnini 1–500 karakter olarak belirleyin.', 409, 'INGESTION_HEADING_LENGTH');
  return value;
}

const fold = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('tr-TR');
// Numarasiz da olsa bunlar dokumanin bolumudur, adi degildir.
const SECTION_NAMES = new Set(
  (
    'amaç|kapsam|amaç ve kapsam|giriş|genel|önsöz|özet|tanımlar|kısaltmalar|tanımlar ve kısaltmalar|referanslar|' +
    'ilgili dokümanlar|içindekiler|purpose|scope|purpose and scope|introduction|foreword|general|definitions|' +
    'abbreviations|references|summary|contents'
  )
    .split('|')
    .map(fold),
);

/**
 * Dokuman adinin tasindigi ilk baslik bolum degildir: birakilirsa ad 1, Amac 2 olur. Yalniz basta duran, numarasiz
 * ve bolum adi olmayan baslik isaretlenir; karar 'reject' olarak yazilir ve kullanici ayiklamada geri cevirebilir.
 * `previousTitles`: revizyonda onceki surumun kok basliklari. Ayni ad orada baslik olarak duruyorsa dokunulmaz.
 * `marks`: kaynaktaki kapak / onay / icindekiler araliklari. Donus: isaretlenen aday ya da null.
 */
export function markDocumentTitle(candidates, { previousTitles = null, marks = [] } = {}) {
  const marked = candidates.find((c) => c.frontKind === 'title');
  if (marked) return marked;
  const skipped = (c) =>
    c.decision === 'reject' || marks.some((m) => m.kind !== 'uncertain' && m.start < c.end && m.end > c.start);
  const at = candidates.findIndex((c) => c.classification === 'heading' && !skipped(c));
  if (at < 0) return null;
  const title = candidates[at];
  const text = headingValue(title);
  if (
    !candidates.slice(0, at).every(skipped) ||
    title.clauseNo ||
    KEYWORD_HEADING_RE.test(text) ||
    SECTION_NAMES.has(fold(text)) ||
    previousTitles?.some((value) => fold(value) === fold(text))
  )
    return null;
  const next = candidates[at + 1];
  // Ad stili birden cok baslikta kullanilmissa yazar onu bolum stili olarak kullaniyordur.
  const styled = title.docTitle && candidates.filter((c) => c.docTitle).length === 1;
  const followed = next?.classification === 'heading' && next.clauseNo === '1';
  if (!styled && !followed) return null;
  title.frontKind = 'title';
  title.decision = 'reject';
  return title;
}

/** Isaretlenen dokuman adi, on bolum ozetine sayi ve ad onerisi olarak eklenir. */
export function withDocumentTitle(front, title) {
  if (title?.frontKind !== 'title') return front;
  const { counts = {}, suggestions = {}, autoSkipped = 0 } = front.frontMatter ?? {};
  return {
    frontMatter: {
      counts: { cover: 0, approval: 0, revision: 0, index: 0, header: 0, uncertain: 0, ...counts, title: 1 },
      suggestions: { ...suggestions, title: suggestions.title || headingValue(title).slice(0, 300) },
      autoSkipped: autoSkipped + 1,
    },
  };
}

// A matched parent ID represents the entire ancestor path. Never choose the last
// of several headings with the same caption or silently reparent a subtree.
export function matchHeadings(candidates, previous) {
  const byNumber = new Map(),
    byText = new Map(),
    seen = new Set(),
    used = new Set(),
    stack = [],
    changes = [];
  const key = (value) =>
    String(value || '')
      .normalize('NFC')
      .trim()
      .replace(/\s+/g, ' ');
  const add = (map, k, p) => {
    if (!k) return;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(p);
  };
  for (const p of previous) {
    if (p.node.kind !== 'heading') continue;
    add(byNumber, key(p.clauseNo), p);
    add(byText, key(p.text), p);
  }
  let ambiguous = 0;
  for (const c of candidates) {
    delete c.headingTarget;
    if ((c.decision || c.classification) !== 'heading') continue;
    const level = c.level || 1;
    while (stack.length && stack.at(-1).level >= level) stack.pop();
    const parent = stack.at(-1)?.id ?? null;
    const no = key(c.fullClauseNo || c.clauseNo);
    const next = headingValue(c);
    const proposedKey = JSON.stringify([parent, no || key(next)]);
    const candidatesByNo = no && byNumber.get(no);
    const pool = candidatesByNo || byText.get(key(next)) || [];
    const local = pool.filter((p) => (p.node.parentNodeId ?? null) === parent);
    const old = local.length === 1 ? local[0] : null;
    const conflict = seen.has(proposedKey) || (pool.length && !old) || (old && used.has(old.node.id));
    seen.add(proposedKey);
    if (conflict) ambiguous++;
    if (old && !conflict) {
      used.add(old.node.id);
      c.headingTarget = old.node.id;
    }
    if (conflict || !old || old.text !== next || key(old.clauseNo) !== no)
      changes.push({ id: c.id, no, before: old?.text ?? '', after: next, conflict: Boolean(conflict) });
    stack.push({ id: c.headingTarget || 'new-' + c.id, level });
  }
  return { changes, ambiguous };
}
