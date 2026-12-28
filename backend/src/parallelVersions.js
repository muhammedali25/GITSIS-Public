import { diagramComparison, wordDiff, htmlToText } from './wordDiff.js';

// Both inputs come from the same permission-scoped reads as the detailed diff.
// Project only the fields needed for reading. Never serialize the captured state.
export function versionLines(st, docId) {
  return [...st.nodes.values()]
    .filter((n) => n.documentId === docId)
    .sort((a, b) => a.order - b.order)
    .flatMap((n) => {
      const id = n.requirementId || n.testCaseId;
      const item = st.items.get(id)?.data;
      if (id && !item) return [];
      return [
        {
          nodeId: n.id,
          id,
          kind: n.kind,
          code: item?.text_id,
          section: n.number || n.clauseNo || n.sectionNumber,
          title: item ? item.title : n.heading,
          description: item ? item.description : n.body,
          preconditions: item?.preconditions,
          steps: item?.steps,
        },
      ];
    });
}

function printable(n, project) {
  if (!n) return null;
  const steps = Array.isArray(n.steps)
    ? n.steps.map((s, i) => i + 1 + '. ' + [s?.action, s?.expected].filter(Boolean).join(' → '))
    : [];
  return {
    kind: n.kind,
    code: n.code || '',
    section: n.section || '',
    title: n.title ?? n.heading ?? '',
    body: [n.description ?? n.body, n.preconditions, ...steps]
      .filter(Boolean)
      .map((value) => htmlToText(project(value)))
      .join('\n'),
  };
}

function decorate({ left, right, change, moved, positions }, index) {
  const project = diagramComparison();
  const a = printable(left, project);
  const b = printable(right, project);
  if (a && b && positions) {
    a.position = positions[0];
    b.position = positions[1];
  }
  const delta = {};
  if (a && b && change === 'changed') {
    for (const key of ['title', 'body']) {
      if (a[key] !== b[key]) delta[key] = wordDiff(a[key], b[key], { html: false }).ops;
    }
  }
  return { index, left: a, right: b, change, moved, delta };
}

// Order by the right-hand edition. A deletion sits immediately before its next
// surviving neighbour. Inserting a paragraph never shifts every comparison below it.
// `moves: false`: Word dosyasında taşıma ayırt edilemez, sayaç 0 yerine null döner.
export function parallelPage(left, right, changes, query, { moves = true } = {}) {
  const before = new Map(left.map((n) => [n.nodeId, n]));
  const after = new Set(right.map((n) => n.nodeId));
  const moved = new Set(),
    edited = new Set(),
    items = new Set();
  for (const c of changes) {
    if (c.change === 'moved' || c.moved) moved.add(c.nodeId);
    if (c.change === 'changed' && c.nodeId) edited.add(c.nodeId);
    if (c.kind === 'item' && c.change === 'changed') items.add(c.entityId);
  }
  const gaps = new Map();
  let removed = [];
  for (const n of left) {
    if (!after.has(n.nodeId)) removed.push({ left: n, change: 'removed' });
    else if (removed.length) {
      gaps.set(n.nodeId, removed);
      removed = [];
    }
  }
  const all = [];
  const positions = new Map();
  if (moved.size) left.forEach((n, index) => positions.set(n.nodeId, index + 1));
  for (const [rightIndex, n] of right.entries()) {
    for (const gap of gaps.get(n.nodeId) || []) all.push(gap);
    const prev = before.get(n.nodeId);
    const different = prev && (prev.id !== n.id || prev.code !== n.code || edited.has(n.nodeId) || items.has(n.id));
    const shifted = moved.has(n.nodeId);
    all.push({
      left: prev,
      right: n,
      moved: shifted,
      // Ordinals in the readable editions, before paging and gap insertion.
      // Never expose database order keys or infer hidden rows from them.
      positions: shifted && prev ? [positions.get(n.nodeId), rightIndex + 1] : null,
      change: !prev ? 'added' : different ? 'changed' : shifted ? 'moved' : null,
    });
  }
  for (const gap of removed) all.push(gap);
  const changedIndices = [];
  const counts = { added: 0, removed: 0, changed: 0, moved: 0 };
  all.forEach((r, i) => {
    if (!r.change) return;
    changedIndices.push(i);
    counts[r.change]++;
    if (r.moved && r.change !== 'moved') counts.moved++;
  });
  if (!moves) counts.moved = null;
  const limit = 100;
  const offset = Math.min(
    Math.max(0, Math.floor((Number(query.parallelOffset) || 0) / limit)) * limit,
    Math.max(0, Math.floor((all.length - 1) / limit) * limit),
  );
  const slice = all.slice(offset, offset + limit);
  // Page by comparison pairs as before. Supply the original reading order of
  // just this page's left cells, including deletions and moved subtrees. Only
  // public pair indices cross the wire, never node IDs or database order keys.
  const leftOrder = slice.some((r) => r.positions)
    ? slice
        .flatMap((r, i) => (r.left ? [i] : []))
        .sort((a, b) => positions.get(slice[a].left.nodeId) - positions.get(slice[b].left.nodeId))
        .map((i) => offset + i)
    : null;
  return {
    total: all.length,
    offset,
    limit,
    counts,
    changedIndices,
    ...(leftOrder && { leftOrder }),
    rows: slice.map((r, i) => decorate(r, i + offset)),
  };
}
