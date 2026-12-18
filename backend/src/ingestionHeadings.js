import { bad } from './chainCommon.js';

export const headingValue = (c) => String(c.explicitTitle ? c.title : c.text).trim();
export function headingForWrite(c) {
  const value = headingValue(c);
  if (!value || value.length > 500)
    throw bad('Başlık metnini 1–500 karakter olarak belirleyin.', 409, 'INGESTION_HEADING_LENGTH');
  return value;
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
