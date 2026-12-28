import { abbreviationKey, abbreviationOf, compileTerms, matchTerms } from './glossaryMatch.js';
import { decodeEntities, richPlainText } from './richText.js';
import { tadValues } from './tadFields.js';

const termPattern =
  /(?<![\p{L}\p{N}_.-])(?:\p{Lu}\.){2,10}|(?<![\p{L}\p{N}_-])[\p{Lu}0-9][\p{Lu}0-9-]{1,21}(?![\p{L}\p{N}_-])/gu;
const common = new Set(
  'VE İLE VEYA YA DA BİR OLAN İÇİN BU ŞU TESTİ TEST TESTLERİ KAPSAM TANIM NOT NOTLAR SİSTEM SİSTEMİ DOKÜMANI AÇIKLAMA TASNİF DIŞI THE AND FOR OF IN TO FROM ON IS BY TESTS SYSTEM'.split(
    ' ',
  ),
);
export function findAbbreviations(parts) {
  const hits = new Map();
  for (const text of parts) {
    for (const [word] of String(text || '')
      .normalize('NFC')
      .matchAll(termPattern)) {
      const key = word.replaceAll('.', '');
      if (!/\p{Lu}.*\p{Lu}/u.test(key) || /-\d+$|-.*-|-$/.test(key) || common.has(key)) continue;
      if (!hits.has(key)) checkLimit(hits.size + 1);
      hits.set(key, (hits.get(key) || 0) + 1);
    }
  }
  return [...hits].sort(([a], [b]) => a.localeCompare(b, 'tr')).map(([term, count]) => ({ term, count }));
}

function checkLimit(size) {
  if (size > 500)
    throw Object.assign(new Error('Kısaltma adayı sayısı 500’ü aşıyor.'), {
      status: 413,
      code: 'ABBREVIATIONS_LIMIT',
    });
}

// Labels of restricted or stale references can survive in stored markup.
function plain(text) {
  if (!text.includes('<')) return text;
  return richPlainText(text.replace(/<a\b[^>]*\sdata-(?:item|doc|node)-id=[^>]*>[\s\S]*?<\/a>/gi, ' '));
}

export { plain as abbreviationPlainText };

export function abbreviationHeading(nodes, cover) {
  return (
    nodes.find((n) => n.kind === 'heading' && n.id === cover?.purposeNodes?.kisaltmalar) ||
    nodes.find(
      (n) =>
        n.kind === 'heading' &&
        (n.heading?.trim().toLocaleLowerCase('tr') === 'kısaltmalar' || /^abbreviations$/iu.test(n.heading?.trim())),
    )
  );
}

function* nodeParts(nodes, heading) {
  for (const node of nodes) {
    if (heading && (node.id === heading.id || node.parentNodeId === heading.id)) continue;
    const item = node.requirement ?? node.testCase;
    if (item?.deletedAt) continue;
    for (const field of [
      node.heading,
      node.body,
      item?.title,
      item?.description,
      item?.preconditions,
      ...Object.values(node.testCase ? tadValues(item?.attributes) : (item?.attributes ?? {})),
      ...(Array.isArray(item?.steps) ? item.steps.flatMap((s) => [s?.action, s?.expected]) : []),
    ])
      if (typeof field === 'string' && field) yield plain(field);
  }
}

const keyOf = (term) => term.trim().normalize('NFC').replaceAll('.', '');
const validMeaning = (value) => !!value && !/^(?:[-–—]+|\{\{[^{}]+\}\})$/u.test(value);
export const isDefinition = (term, meaning) =>
  validMeaning(meaning) && abbreviationKey(term) !== abbreviationKey(meaning);

// Recognize the existing editable list and hand-written lines without
// rewriting rich content or interpreting prose outside the abbreviation section.
export function definedTerms(text) {
  const terms = new Set();
  for (const line of plain(String(text ?? '')).split(/\r?\n/)) {
    const match = /^(\S+?)\s*(?:—|–|:|\t| - |\|)\s*(.+)$/u.exec(line.trim());
    if (match && validMeaning(match[2].trim()) && match[1] !== match[2].trim()) terms.add(keyOf(match[1]));
  }
  return terms;
}

function declaredKeys(nodes, cover, heading) {
  const defined = new Set();
  const add = (text) => {
    for (const term of definedTerms(text)) defined.add(term);
  };
  if (heading)
    for (const n of nodes) if (n.parentNodeId === heading.id && ['text', 'clause'].includes(n.kind)) add(n.body);
  add(cover?.details?.kisaltmalar);
  add(cover?.details?.abbreviations);
  return defined;
}

export function structuredCandidates(nodes, cover) {
  const heading = abbreviationHeading(nodes, cover);
  const defined = declaredKeys(nodes, cover, heading);
  return findAbbreviations(nodeParts(nodes, heading)).map((row) => ({ ...row, defined: defined.has(row.term) }));
}

export function liveGlossary(db, projectId) {
  return db.glossaryTerm.findMany({
    where: { projectId, deletedAt: null },
    select: { term: true, definition: true },
    orderBy: [{ term: 'asc' }, { id: 'asc' }],
  });
}

export const normalizeMeaning = (text) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
const definitionText = (text) => (text.includes('<') ? plain(text) : decodeEntities(text));

// Keep empty and conflicting entries in the index too: their names are occupied.
export function glossaryIndex(rows, wanted) {
  const definitions = new Map();
  for (const row of rows) {
    const { abbreviation, expansion } = abbreviationOf(row.term.normalize('NFC'));
    const term = abbreviation || row.term;
    const key = abbreviationKey(term);
    if (wanted && !wanted.has(key)) continue;
    const value = normalizeMeaning(abbreviation && expansion ? expansion : definitionText(row.definition || ''));
    if (!definitions.has(key)) definitions.set(key, new Set());
    if (isDefinition(term, value)) definitions.get(key).add(value);
  }
  return definitions;
}

// An ambiguous or oversized expansion needs an explicit decision. Never truncate it.
export async function glossarySuggestions(db, projectId, candidates, rows) {
  if (!candidates.length) return [];
  const wanted = new Set(candidates.map((row) => abbreviationKey(row.term)));
  const definitions = glossaryIndex(rows ?? (await liveGlossary(db, projectId)), wanted);
  return candidates.map(({ term, count }) => {
    const choices = definitions.get(abbreviationKey(term));
    const meaning = choices?.size === 1 ? [...choices][0] : '';
    return {
      term,
      count,
      glossaryMeaning: meaning.length <= 300 && !/\p{Cc}/u.test(meaning) ? meaning : '',
      ambiguous: choices?.size > 1,
      inGlossary: !!choices,
    };
  });
}

// Reuse the project matcher for explicit glossary terms even if the heuristic
// would skip them (a single occurrence, a stop word or a written-out name).
// Ordinary glossary phrases are context, never new rows in the editable list.
export async function reviewAbbreviations(db, projectId, { nodes = [], entries = [], cover, officeParts }) {
  const terms = await liveGlossary(db, projectId);
  const compiled = compileTerms(terms);
  const heading = abbreviationHeading(nodes, cover);
  const defined = declaredKeys(nodes, cover, heading);
  const saved = new Map(entries.map((entry) => [abbreviationKey(entry.term), entry.term]));
  const known = new Map();
  const phrases = new Map();
  function* scan() {
    for (const part of officeParts ?? nodeParts(nodes, heading)) {
      const text = part.normalize('NFC');
      if (compiled.length) {
        for (const hit of matchTerms(text, compiled)) {
          const { abbreviation } = abbreviationOf(hit.term);
          if (!abbreviation) {
            phrases.set(hit.term, (phrases.get(hit.term) || 0) + 1);
            continue;
          }
          const key = abbreviationKey(abbreviation);
          const row = known.get(key) ?? { term: abbreviation, count: 0 };
          row.count++;
          known.set(key, row);
        }
      }
      yield text;
    }
  }
  const detected = findAbbreviations(scan());
  for (const row of detected) {
    const key = abbreviationKey(row.term);
    // The matcher and heuristic usually saw the same occurrence.
    if (!known.has(key) || known.get(key).count < row.count) known.set(key, row);
  }
  const candidates = [];
  for (const [key, row] of known) {
    if (defined.has(keyOf(row.term)) && !saved.has(key)) continue;
    candidates.push({ ...row, term: saved.get(key) ?? row.term });
  }
  for (const [key, term] of saved) if (!known.has(key)) candidates.push({ term, count: 0 });
  checkLimit(candidates.length);
  candidates.sort((a, b) => a.term.localeCompare(b.term, 'tr'));
  const matchedTerms = [];
  for (const row of terms) {
    const key = abbreviationKey(row.term);
    if (!phrases.has(row.term) || known.has(key) || saved.has(key)) continue;
    matchedTerms.push({
      term: row.term,
      count: phrases.get(row.term),
      definition: definitionText(row.definition || '').slice(0, 2000),
    });
  }
  return { candidates: await glossarySuggestions(db, projectId, candidates, terms), matchedTerms };
}

// A frozen capture also contains linked documents and trace endpoints.
// Only placements in the root document belong to the approved text.
export function capturedAbbreviationNodes(items, documentId) {
  const requirements = new Map();
  const tests = new Map();
  const nodes = [];
  for (const { entityType, data } of items) {
    if (entityType === 'documentNode' && data.documentId === documentId) nodes.push(data);
    if (data.documentId && data.documentId !== documentId) continue;
    if (entityType === 'requirement') requirements.set(data.id, data);
    if (entityType === 'testcase') tests.set(data.id, data);
  }
  return nodes.map((node) => ({
    ...node,
    requirement: requirements.get(node.requirementId),
    testCase: tests.get(node.testCaseId),
  }));
}
