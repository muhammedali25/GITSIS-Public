import { createHash } from 'node:crypto';
import { compileTerms, matchTerms } from './glossaryMatch.js';
import { claimsOf, excerptAt } from './qualityCandidateClaims.js';
import { fold } from './textFold.js';

export const CANDIDATE_ALGORITHM = 'quality-candidates/1';
export const CANDIDATE_LIMITS = Object.freeze({
  inputItems: 20_000,
  items: 2500,
  itemText: 16_000,
  totalText: 3_000_000,
  sentences: 200,
  claims: 80,
  bucket: 48,
  pairChecks: 120_000,
  findings: 500,
  links: 12_000,
  inputGlossary: 2000,
  glossary: 80,
  keywords: 1600,
  topicsPerCustomer: 6,
  walkDepth: 15,
  walkNodes: 500,
  graphChecks: 120_000,
});

const TYPES = new Set(['requirement', 'testcase', 'documentNode']);
const STOP = new Set(
  (
    'the and or are for with will shall must should when while where from about into within each this that these those ' +
    'system shall be have has been which only also such there their they record records required requirement ' +
    'veya icin ile olan olarak eden sistem olmali olmalidir olacaktir gereklidir gerekebilir tarafindan dolayi ' +
    'diger gerekli kosul zaman sonra once oldugunda halinde deger ilgili uygun'
  ).split(' '),
);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const refKey = (item) => `${item.entityType}:${item.id}`;
const validRef = (item) => TYPES.has(item?.entityType) && typeof item.id === 'string' && item.id.length > 0;
const endpoint = ({ id, entityType, version, type, code, title }) => ({
  id,
  entityType,
  version: version ?? null,
  type: type ?? null,
  code: code ?? null,
  title: title ?? null,
});

function limitsOf(options) {
  return Object.fromEntries(
    Object.entries(CANDIDATE_LIMITS).map(([key, max]) => [
      key,
      Number.isInteger(options?.[key]) && options[key] > 0 ? Math.min(max, options[key]) : max,
    ]),
  );
}

function preparedItems(items, limits, reasons) {
  if (items.length > limits.inputItems) {
    reasons.add('items');
    return [];
  }
  const sorted = items
    .filter(validRef)
    .sort((a, b) => cmp(refKey(a), refKey(b)) || (b.version ?? 0) - (a.version ?? 0));
  const rows = new Map();
  let used = 0;
  for (const row of sorted) {
    const key = refKey(row);
    if (rows.has(key)) continue;
    if (rows.size >= limits.items || used >= limits.totalText) {
      reasons.add('items');
      break;
    }
    const raw = typeof row.text === 'string' ? row.text : '';
    const text = raw.slice(0, Math.min(limits.itemText, limits.totalText - used));
    const complete = row.complete !== false && text.length === raw.length;
    if (!complete) reasons.add('text');
    used += text.length;
    rows.set(key, { ...row, key, text, complete });
  }
  return [...rows.values()];
}

function sameValue(a, b) {
  if (a.rule !== 'numeric') return a.value === b.value;
  if (a.data.dimension !== b.data.dimension) return false;
  const x = a.data.normalized;
  const y = b.data.normalized;
  return Math.abs(x - y) <= Number.EPSILON * Math.max(1, Math.abs(x), Math.abs(y)) * 8;
}

function makeCandidate(rule, a, b, evidence, signature, extraClearance = undefined) {
  const levels = [a.clearanceLevel, b?.clearanceLevel, extraClearance].filter(Number.isInteger);
  return {
    key: digest([CANDIDATE_ALGORITHM, rule, a.key, b?.key ?? null, signature]),
    rule,
    a: endpoint(a),
    b: b ? endpoint(b) : null,
    evidence,
    ...(levels.length ? { clearanceLevel: Math.max(...levels) } : {}),
  };
}

function contradictionCandidates(items, limits, reasons) {
  const outcomes = new Map();
  const index = new Map();
  let checked = 0;
  for (const item of items) {
    if (!item.complete) continue;
    const extracted = claimsOf(item.text, { maxSentences: limits.sentences, maxClaims: limits.claims });
    if (extracted.truncated) reasons.add('claims');
    for (const claim of extracted.claims) {
      const key = JSON.stringify([claim.rule, claim.key]);
      const previous = index.get(key) ?? [];
      for (const other of previous) {
        if (other.item === item || (other.item.inScope === false && item.inScope === false)) continue;
        if (++checked > limits.pairChecks) {
          reasons.add('pairChecks');
          return { findings: [...outcomes.values()], checked: checked - 1 };
        }
        if (sameValue(other.claim, claim)) continue;
        const finding = makeCandidate(
          claim.rule,
          other.item,
          item,
          { a: { ...other.claim.data, excerpt: other.claim.excerpt }, b: { ...claim.data, excerpt: claim.excerpt } },
          [claim.key, other.claim.value, claim.value],
        );
        if (outcomes.size === limits.findings && !outcomes.has(finding.key)) {
          reasons.add('findings');
          return { findings: [...outcomes.values()], checked };
        }
        outcomes.set(finding.key, finding);
      }
      if (previous.length < limits.bucket) {
        previous.push({ item, claim });
        index.set(key, previous);
      } else reasons.add('bucket');
    }
  }
  return { findings: [...outcomes.values()], checked };
}

function itemTopics(items, rawGlossary, limits, reasons) {
  const glossaryInput = rawGlossary.length <= limits.inputGlossary ? rawGlossary : [];
  if (glossaryInput.length !== rawGlossary.length) reasons.add('glossary');
  const glossary = [
    ...new Set(
      glossaryInput
        .map((value) => (typeof value === 'string' ? value : value?.term))
        .filter((value) => typeof value === 'string' && value.length <= 120)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ].sort(cmp);
  if (glossary.length > limits.glossary) reasons.add('glossary');
  const compiled = compileTerms(glossary.slice(0, limits.glossary).map((term) => ({ term })));
  const occurrences = new Map();
  for (const item of items) {
    item.keywords = new Map();
    item.terms = new Map();
    const normalized = fold(item.text);
    for (const match of normalized.matchAll(/\p{L}{4,}/gu)) {
      const word = match[0];
      if (word.length > 32 || STOP.has(word) || item.keywords.has(word)) continue;
      if (item.keywords.size >= limits.keywords) {
        item.complete = false;
        reasons.add('keywords');
        break;
      }
      item.keywords.set(word, { start: match.index, end: match.index + word.length });
      occurrences.set(word, (occurrences.get(word) ?? 0) + 1);
    }
    for (const match of compiled.length ? matchTerms(item.text, compiled) : []) {
      const key = fold(match.term);
      if (!item.terms.has(key)) item.terms.set(key, match);
    }
  }
  return occurrences;
}

function acceptedEdges(links, byKey, max, reasons) {
  if (links.length > max) {
    reasons.add('links');
    return [];
  }
  const found = new Map();
  for (const link of links) {
    if (!validRef(link?.parent) || !validRef(link?.child)) continue;
    const parent = byKey.get(refKey(link.parent));
    const child = byKey.get(refKey(link.child));
    if (!parent || !child || parent === child) continue;
    const key = JSON.stringify([parent.key, child.key]);
    const prior = found.get(key)?.clearanceLevel;
    if (prior != null && (link.clearanceLevel ?? 0) <= prior) continue;
    found.set(key, { parent, child, clearanceLevel: link.clearanceLevel });
  }
  return [...found.values()].sort((a, b) => cmp(a.parent.key, b.parent.key) || cmp(a.child.key, b.child.key));
}

function overlap(parent, child) {
  const source = parent.keywords;
  const target = child.keywords;
  if (Math.min(source.size, target.size) < 3) return null;
  let shared = 0;
  for (const token of source.keys()) if (target.has(token)) shared += 1;
  return {
    shared,
    aCount: source.size,
    bCount: target.size,
    similarity: shared / (source.size + target.size - shared),
  };
}

function collectDescendants(start, edges, limits, budget) {
  const seen = new Set([start.key]);
  const queue = [{ item: start, depth: 0 }];
  for (let at = 0; at < queue.length; at++) {
    const { item, depth } = queue[at];
    for (const child of edges.get(item.key) || []) {
      if (--budget.remaining < 0) return null;
      if (seen.has(child.key)) continue;
      if (seen.size > limits.walkNodes || depth >= limits.walkDepth || !child.complete) return null;
      seen.add(child.key);
      queue.push({ item: child, depth: depth + 1 });
    }
  }
  return queue.slice(1).map((entry) => entry.item);
}

function scopeTopics(item, occurrences, count, limit) {
  const terms = [...item.terms].map(([key, match]) => ({ key, label: match.term, match, source: 'glossary' }));
  const mostCommon = Math.max(2, Math.floor(count * 0.6));
  const keywords = [...item.keywords]
    .filter(([key]) => key.length >= 6 && !item.terms.has(key) && occurrences.get(key) <= mostCommon)
    .sort(([a], [b]) => occurrences.get(a) - occurrences.get(b) || cmp(a, b))
    .map(([key, match]) => ({ key, label: item.text.slice(match.start, match.end), match, source: 'keyword' }));
  return [...terms, ...keywords].slice(0, limit);
}

function coverageCandidates(items, links, glossary, limits, reasons, graphComplete) {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const edges = acceptedEdges(links, byKey, limits.links, reasons);
  const occurrences = itemTopics(items, glossary, limits, reasons);
  const byParent = new Map();
  const candidates = [];
  const budget = { remaining: limits.graphChecks };
  for (const { parent, child, clearanceLevel } of edges) {
    const children = byParent.get(parent.key) ?? [];
    children.push(child);
    byParent.set(parent.key, children);
    if (parent.inScope === false || !parent.complete || !child.complete) continue;
    const measure = overlap(parent, child);
    if (!measure || measure.similarity >= 0.12) continue;
    if (candidates.length >= limits.findings) {
      reasons.add('findings');
      return { findings: candidates, checked: edges.length, walked: 0 };
    }
    candidates.push(
      makeCandidate(
        'lowOverlap',
        parent,
        child,
        {
          ...measure,
          a: { excerpt: excerptAt(parent.text, 0, Math.min(parent.text.length, 120)) },
          b: { excerpt: excerptAt(child.text, 0, Math.min(child.text.length, 120)) },
        },
        [digest(parent.text), digest(child.text)],
        clearanceLevel,
      ),
    );
  }

  if (!graphComplete || ['items', 'links', 'glossary', 'text', 'keywords'].some((reason) => reasons.has(reason)))
    return { findings: candidates, checked: edges.length, walked: 0 };

  for (const parent of items) {
    if (parent.inScope === false || !parent.customer || !parent.complete || !parent.text.trim()) continue;
    const topics = scopeTopics(parent, occurrences, items.length, limits.topicsPerCustomer);
    if (!topics.length) continue;
    const cells = collectDescendants(parent, byParent, limits, budget);
    if (!cells) {
      reasons.add('walk');
      if (budget.remaining < 0) break;
      continue;
    }
    const coverageKey = digest(cells.map((item) => [item.key, item.version ?? null]).sort(([a], [b]) => cmp(a, b)));
    for (const topic of topics) {
      const stillCovered = cells.some((child) =>
        topic.source === 'glossary' ? child.terms.has(topic.key) : child.keywords.has(topic.key),
      );
      if (stillCovered) continue;
      if (candidates.length >= limits.findings) {
        reasons.add('findings');
        return { findings: candidates, checked: edges.length, walked: limits.graphChecks - budget.remaining };
      }
      const excerpt = excerptAt(parent.text, topic.match.start, topic.match.end);
      candidates.push(
        makeCandidate(
          'unaddressedTopic',
          parent,
          null,
          {
            topic: topic.label,
            source: topic.source,
            a: { excerpt },
            coverageKey,
            visibleOnly: true,
          },
          [topic.source, topic.key, fold(excerpt.text).replace(/\s+/gu, ' ').trim()],
        ),
      );
    }
  }
  return {
    findings: candidates,
    checked: edges.length,
    walked: Math.min(limits.graphChecks, limits.graphChecks - budget.remaining),
  };
}

/**
 * Input must already be scoped by the caller's permission filters, with one row for each
 * current typed item. Edges describe direct parent-to-child derivation among visible items.
 */
export function analyzeQualityCandidates(
  { items = [], links = [], glossary = [], graphComplete = true } = {},
  options,
) {
  const limits = limitsOf(options);
  const reasons = new Set();
  if (!graphComplete) reasons.add('graph');
  const visible = preparedItems(items, limits, reasons);
  const contradictions = contradictionCandidates(visible, limits, reasons);
  const gaps = coverageCandidates(visible, links, glossary, limits, reasons, graphComplete);
  return {
    algorithm: CANDIDATE_ALGORITHM,
    contradictions: contradictions.findings,
    gaps: gaps.findings,
    partial: reasons.size > 0,
    partialReasons: [...reasons].sort(),
    stats: { items: visible.length, pairChecks: contradictions.checked, links: gaps.checked, graphChecks: gaps.walked },
  };
}
