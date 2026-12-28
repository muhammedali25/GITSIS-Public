import { createHash } from 'node:crypto';

// Internal overlay only: callers must authorize input and redact output before any DTO.
// No database adapter, item allocator or live mutation helper is accepted here.
const kinds = new Set(['requirement', 'testcase']);
const kindOf = (v) => (v === 'req' ? 'requirement' : v === 'tc' || v === 'test' ? 'testcase' : v);
const keyOf = (n) => `${n.entityType}:${n.localKey ? `local:${n.localKey}` : `real:${n.entityId}`}`;
const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
};
const digest = (v) => createHash('sha256').update(stable(v)).digest('hex');
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
const clone = (v) => structuredClone(v);
const sorted = (v) => [...v].sort((a, b) => stable(a).localeCompare(stable(b), 'en'));
function stateOf({
  nodes = [],
  links = [],
  model,
  allowLockedParent = false,
  allowLockedEndpoints = false,
  linkAllowed,
  linkClosed,
  canDetach,
  canDelete,
}) {
  const state = {
    nodes: new Map(),
    links: new Map(),
    model,
    allowLockedParent,
    allowLockedEndpoints,
    linkAllowed,
    linkClosed,
    canDetach,
    canDelete,
  };
  for (const source of nodes) {
    const n = { ...clone(source), entityType: kindOf(source.entityType) };
    if (
      (!kinds.has(n.entityType) && n.entityType !== 'glossary') ||
      !n.entityId ||
      n.localKey ||
      state.nodes.has(keyOf(n))
    )
      fail('INVALID_GRAPH');
    state.nodes.set(keyOf(n), n);
  }
  for (const source of links) {
    const candidates = (id, kind) =>
      [...state.nodes].filter(([, n]) => n.entityId === id && (!kind || n.entityType === kindOf(kind)));
    const from = candidates(source.fromId, source.fromKind),
      to = candidates(source.toId, source.toKind);
    if (!source.id || state.links.has(source.id) || from.length !== 1 || to.length !== 1) fail('INVALID_GRAPH');
    state.links.set(source.id, { ...clone(source), from: from[0][0], to: to[0][0] });
  }
  return state;
}
const copyState = (s) => ({
  model: s.model,
  allowLockedParent: s.allowLockedParent,
  allowLockedEndpoints: s.allowLockedEndpoints,
  linkAllowed: s.linkAllowed,
  linkClosed: s.linkClosed,
  canDetach: s.canDetach,
  canDelete: s.canDelete,
  nodes: new Map([...s.nodes].map(([k, v]) => [k, clone(v)])),
  links: new Map([...s.links].map(([k, v]) => [k, clone(v)])),
});
const refOf = (n) =>
  n.localKey
    ? { entityType: n.entityType, localKey: n.localKey }
    : { entityType: n.entityType, entityId: n.entityId, baseVersion: n.version };
function resolve(s, ref, blocked = new Set()) {
  if (!ref || !kinds.has(ref.entityType) || !!ref.entityId === !!ref.localKey) fail('INVALID_TARGET');
  if (ref.localKey && blocked.has(ref.localKey)) fail('DEPENDENCY_BLOCKED');
  const n = s.nodes.get(keyOf(ref));
  if (!n) fail(ref.localKey ? 'DEPENDENCY_BLOCKED' : 'TARGET_UNAVAILABLE');
  if (n.readable !== true) fail('TARGET_UNAVAILABLE');
  if (!ref.localKey && (!Number.isInteger(ref.baseVersion) || ref.baseVersion !== n.version)) fail('STALE');
  return n;
}
function mutable(n, action = 'edit') {
  const allowed = action === 'delete' ? (n.deletable ?? n.editable) : n.editable;
  if (n.locked || allowed !== true) fail('TARGET_BLOCKED');
}
const children = (s, n) =>
  [...s.nodes.values()].filter(
    (c) => c.entityType === 'requirement' && c.parentId === (n.localKey ? `local:${n.localKey}` : n.entityId),
  );
function parentOf(s, n) {
  if (!n.parentId) return null;
  const p = [...s.nodes.values()].find(
    (r) => r.entityType === 'requirement' && (r.localKey ? `local:${r.localKey}` : r.entityId) === n.parentId,
  );
  if (!p) fail('TARGET_UNAVAILABLE');
  return p;
}
function ancestors(s, n) {
  const seen = new Set([keyOf(n)]),
    rows = [];
  while ((n = parentOf(s, n))) {
    if (seen.has(keyOf(n))) fail('HIERARCHY_CYCLE');
    seen.add(keyOf(n));
    rows.push(n);
  }
  return rows;
}
function readable(rows) {
  if (rows.some((n) => n.readable !== true)) fail('TARGET_UNAVAILABLE');
}
function validateParent(s, child, parent) {
  readable(parent ? [parent, ...ancestors(s, parent)] : []);
  if (parent && (keyOf(parent) === keyOf(child) || ancestors(s, parent).some((n) => keyOf(n) === keyOf(child))))
    fail('HIERARCHY_CYCLE');
  const result = s.model?.validateParentType?.(
    { ...child, id: keyOf(child) },
    parent ? { ...parent, id: keyOf(parent) } : null,
  );
  if (!result?.ok) fail('PARENT_RULE_FORBIDDEN');
}
function validateLink(s, from, to, type) {
  const result = s.model?.validateLink?.(
    { ...from, id: keyOf(from) },
    { ...to, id: keyOf(to) },
    type,
    to.entityType === 'testcase' ? 'test' : 'requirement',
    { fromKind: from.entityType === 'testcase' ? 'test' : 'requirement', forCreate: true },
  );
  if (!result?.ok) fail(result?.code || 'LINK_RULE_FORBIDDEN');
}
// Senaryoda eklenen bağın tarihi yoktur, en yeni sayılır.
const linkAge = (e) => (e.createdAt ? new Date(e.createdAt).getTime() : Number.MAX_SAFE_INTEGER);
const edgeIsPrimary = (s, e) =>
  e.type === s.model.treeLinkType &&
  s.nodes.get(e.to)?.entityType === 'requirement' &&
  s.nodes.get(e.from)?.entityType === 'requirement' &&
  parentOf(s, s.nodes.get(e.to)) &&
  keyOf(parentOf(s, s.nodes.get(e.to))) === e.from;
function addEdge(s, from, to, type, operationId) {
  validateLink(s, from, to, type);
  const existing = [...s.links.values()].find((e) => e.from === keyOf(from) && e.to === keyOf(to) && e.type === type);
  if (existing) fail(existing.readable === true ? 'LINK_EXISTS' : 'TARGET_UNAVAILABLE');
  const id = `local-link:${operationId}:${keyOf(from)}:${type}:${keyOf(to)}`;
  s.links.set(id, {
    id,
    type,
    from: keyOf(from),
    to: keyOf(to),
    virtual: true,
    readable: true,
    clearanceLevel: Math.max(from.clearanceLevel ?? 1, to.clearanceLevel ?? 1),
  });
}
function raiseDescendantLabels(s, source) {
  const raised = new Set([keyOf(source)]);
  for (const n of subtree(s, source)) {
    const level = Math.max(n.clearanceLevel ?? 1, parentOf(s, n)?.clearanceLevel ?? 1);
    if (level > (n.clearanceLevel ?? 1)) {
      n.clearanceLevel = level;
      raised.add(keyOf(n));
    }
  }
  for (const edge of s.links.values())
    if (raised.has(edge.from) || raised.has(edge.to)) {
      const level = Math.max(
        edge.clearanceLevel ?? 1,
        s.nodes.get(edge.from).clearanceLevel ?? 1,
        s.nodes.get(edge.to).clearanceLevel ?? 1,
      );
      if (level > (edge.clearanceLevel ?? 1)) edge.clearanceLevel = level;
    }
}
function setParent(s, n, parent, operationId) {
  mutable(n);
  validateParent(s, n, parent);
  const nextParentId = parent ? (parent.localKey ? `local:${parent.localKey}` : parent.entityId) : null;
  const oldParent = parentOf(s, n);
  readable(oldParent ? [oldParent] : []);
  if ((n.parentId ?? null) === nextParentId) {
    if (
      parent &&
      ![...s.links.values()].some(
        (e) => e.from === keyOf(parent) && e.to === keyOf(n) && e.type === s.model.treeLinkType,
      )
    )
      addEdge(s, parent, n, s.model.treeLinkType, operationId);
    return;
  }
  if (!s.allowLockedParent && [oldParent, parent].some((p) => p?.locked)) fail('LOCKED_PARENT');
  for (const [id, e] of s.links)
    if (e.to === keyOf(n) && edgeIsPrimary(s, e)) {
      if (e.readable !== true) fail('TARGET_UNAVAILABLE');
      s.links.delete(id);
    }
  n.parentId = nextParentId;
  n.clearanceLevel = Math.max(n.clearanceLevel ?? 1, parent?.clearanceLevel ?? 1);
  raiseDescendantLabels(s, n);
  if (parent) {
    const existing = [...s.links.values()].find(
      (e) => e.from === keyOf(parent) && e.to === keyOf(n) && e.type === s.model.treeLinkType,
    );
    if (existing && existing.readable !== true) fail('TARGET_UNAVAILABLE');
    if (!existing) addEdge(s, parent, n, s.model.treeLinkType, operationId);
  }
}
function newNode(s, op, fields, parent, type, localKey, reserved, split = false) {
  if (typeof localKey !== 'string' || !localKey.trim() || localKey.length > 100 || reserved.has(localKey))
    fail('DUPLICATE_LOCAL_KEY');
  reserved.add(localKey);
  if (!kinds.has(op.entityType)) fail('INVALID_TARGET');
  const def = s.model?.itemType?.(type);
  if (!def?.isActive || kindOf(def.kind) !== op.entityType) fail('ITEM_TYPE_INACTIVE');
  if (!fields || typeof fields.title !== 'string' || !fields.title.trim() || fields.title.length > 2000)
    fail('INVALID_TITLE');
  const n = {
    ...clone(fields),
    entityType: op.entityType,
    localKey,
    version: 1,
    type,
    readable: true,
    editable: true,
    deletable: s.canDelete ? s.canDelete(op.entityType, type) : true,
    locked: false,
    parentId: null,
  };
  for (const key of ['id', 'entityId', 'text_id', 'partNo', 'code', 'deletedAt']) delete n[key];
  if (op.entityType === 'testcase' && parent) fail('PARENT_RULE_FORBIDDEN');
  if (op.entityType === 'requirement') validateParent(s, n, parent);
  if (parent?.locked && !s.allowLockedParent && !split) fail('LOCKED_PARENT');
  s.nodes.set(keyOf(n), n);
  if (parent) {
    n.parentId = parent.localKey ? `local:${parent.localKey}` : parent.entityId;
    n.clearanceLevel = Math.max(n.clearanceLevel ?? 1, parent.clearanceLevel ?? 1);
    addEdge(s, parent, n, s.model.treeLinkType, op.operationId);
  }
  return n;
}
function subtree(s, n) {
  const result = [],
    seen = new Set(),
    stack = [n];
  while (stack.length) {
    const row = stack.pop();
    if (seen.has(keyOf(row))) fail('HIERARCHY_CYCLE');
    seen.add(keyOf(row));
    result.push(row);
    stack.push(...children(s, row));
  }
  return result;
}
function refsIn(op) {
  return [op.target, op.parent, op.newParent, op.from, op.to].filter(Boolean);
}
function apply(s, op, blocked, reserved, options) {
  if (!op || typeof op.operationId !== 'string' || !op.operationId) fail('INVALID_OPERATION');
  if (op.kind === 'add') {
    const parent = op.parent ? resolve(s, op.parent, blocked) : null;
    newNode(s, op, op.fields, parent, op.type, op.localKey, reserved);
    return;
  }
  if (op.kind === 'link_add' || op.kind === 'link_remove') {
    const from = resolve(s, op.from, blocked),
      to = resolve(s, op.to, blocked);
    if (s.linkAllowed) {
      if (!s.linkAllowed(op.type, from, to)) fail('PERMISSION_DENIED');
      // Ekleme ve kaldırma kuralı ayrıdır (linkStage.js).
      if (
        op.kind === 'link_remove' && s.linkClosed
          ? s.linkClosed(from) || s.linkClosed(to)
          : (from.locked || to.locked) && !s.allowLockedEndpoints
      )
        fail('LOCKED_ENDPOINT');
    } else {
      mutable(from);
      mutable(to);
    }
    const existing = [...s.links.values()].filter(
      (e) => e.from === keyOf(from) && e.to === keyOf(to) && e.type === op.type,
    );
    if (op.kind === 'link_add') {
      if (existing.length) fail(existing.some((e) => e.readable !== true) ? 'TARGET_UNAVAILABLE' : 'LINK_EXISTS');
      validateLink(s, from, to, op.type);
      const primary = op.type === s.model.treeLinkType && s.model.primaryParentTypesOf?.(to.type)?.includes(from.type);
      addEdge(s, from, to, op.type, op.operationId);
      if (
        primary &&
        to.entityType === 'requirement' &&
        !to.parentId &&
        (from.clearanceLevel ?? 1) <= (to.clearanceLevel ?? 1) &&
        !ancestors(s, from).some((a) => keyOf(a) === keyOf(to))
      ) {
        to.parentId = from.localKey ? `local:${from.localKey}` : from.entityId;
      }
    } else {
      if (existing.length !== 1 || existing[0].readable !== true) fail('LINK_UNAVAILABLE');
      if (op.linkId && op.linkId !== existing[0].id) fail('STALE');
      if (edgeIsPrimary(s, existing[0])) {
        const candidates = [...s.links.values()]
          .filter((e) => e.id !== existing[0].id && e.to === keyOf(to) && e.type === s.model.treeLinkType)
          .map((e) => ({ edge: e, node: s.nodes.get(e.from) }))
          .filter(
            ({ node }) =>
              node.entityType === 'requirement' &&
              s.model.primaryParentTypesOf(to.type).includes(node.type) &&
              (node.clearanceLevel ?? 1) <= (to.clearanceLevel ?? 1),
          )
          .sort((a, b) => linkAge(a.edge) - linkAge(b.edge) || (a.edge.id < b.edge.id ? -1 : 1));
        // hierarchy.js beforePrimaryLinkRemovalTx ile aynı: döngü kurmayan en eski bağ, yoksa üstsüz.
        const next = candidates.find(({ node }) => ![node, ...ancestors(s, node)].some((n) => keyOf(n) === keyOf(to)));
        if (!next) {
          if (!(s.canDetach ? s.canDetach(to) : to.editable === true)) fail('PERMISSION_DENIED');
          to.parentId = null;
        } else {
          if (next.edge.readable !== true) fail('TARGET_UNAVAILABLE');
          validateParent(s, to, next.node);
          to.parentId = next.node.localKey ? `local:${next.node.localKey}` : next.node.entityId;
        }
      }
      s.links.delete(existing[0].id);
    }
    return;
  }
  const n = resolve(s, op.target, blocked);
  mutable(n, op.kind);
  if (op.kind === 'edit') {
    if (typeof options.applyEdit !== 'function') fail('UNSUPPORTED_OPERATION');
    const updated = options.applyEdit(clone(n), clone(op));
    const allowed = new Set([
      'title',
      'description',
      'field',
      'attributes',
      'plannedVerificationMethod',
      'verificationMethod',
      'preconditions',
      'steps',
    ]);
    if (
      !updated ||
      typeof updated !== 'object' ||
      Array.isArray(updated) ||
      typeof updated.then === 'function' ||
      Object.keys(updated).some((k) => !allowed.has(k))
    )
      fail('INVALID_FIELD');
    Object.assign(n, clone(updated));
  } else if (op.kind === 'reparent') {
    if (n.entityType !== 'requirement' || !Object.hasOwn(op, 'parent')) fail('UNSUPPORTED_OPERATION');
    setParent(s, n, op.parent ? resolve(s, op.parent, blocked) : null, op.operationId);
  } else if (op.kind === 'split') {
    if (n.entityType !== 'requirement' || !Array.isArray(op.parts) || !op.parts.length || op.parts.length > 50)
      fail('INVALID_SPLIT');
    const parent = parentOf(s, n);
    readable(parent ? [parent] : []);
    for (const part of op.parts) {
      if (!part || typeof part.title !== 'string' || !part.title.trim() || part.title.trim().length > 500)
        fail('INVALID_TITLE');
      const fields = {
        title: part.title.trim(),
        field: n.field,
        attributes: n.attributes ?? {},
        clearanceLevel: n.clearanceLevel,
        componentId: n.componentId ?? null,
        description: '',
        status: 'In Review',
        approvalStatus: 'Pending',
        locked: false,
      };
      newNode(s, { ...op, entityType: 'requirement' }, fields, parent, n.type, part.localKey, reserved, true);
    }
  } else if (op.kind === 'delete') {
    let removed = [n];
    if (n.entityType === 'requirement') {
      if (!['reject', 'reparent', 'cascade'].includes(op.childPolicy)) fail('INVALID_CHILD_POLICY');
      const direct = children(s, n);
      readable(direct);
      if (op.childPolicy === 'reject' && direct.length) fail('HAS_CHILDREN');
      if (op.childPolicy === 'cascade') removed = subtree(s, n);
      if (op.childPolicy === 'reparent') {
        const parent = Object.hasOwn(op, 'newParent')
          ? op.newParent
            ? resolve(s, op.newParent, blocked)
            : null
          : parentOf(s, n);
        if (parent && subtree(s, n).some((r) => keyOf(r) === keyOf(parent))) fail('HIERARCHY_CYCLE');
        for (const child of direct) setParent(s, child, parent, op.operationId);
      }
    } else if (Object.hasOwn(op, 'childPolicy') || Object.hasOwn(op, 'newParent')) fail('INVALID_CHILD_POLICY');
    readable(removed);
    removed.forEach((n) => mutable(n, 'delete'));
    const ids = new Set(removed.map(keyOf));
    for (const [id, e] of s.links) if (ids.has(e.from) || ids.has(e.to)) s.links.delete(id);
    for (const id of ids) s.nodes.delete(id);
  } else fail('UNSUPPORTED_OPERATION');
}
function diff(before, after) {
  const compare = (a, b) => ({
    added: sorted([...b].filter(([k]) => !a.has(k)).map(([, v]) => v)),
    removed: sorted([...a].filter(([k]) => !b.has(k)).map(([, v]) => v)),
    changed: sorted(
      [...b]
        .filter(([k, v]) => a.has(k) && stable(v) !== stable(a.get(k)))
        .map(([k, v]) => ({ before: a.get(k), after: v })),
    ),
  });
  return { nodes: compare(before.nodes, after.nodes), links: compare(before.links, after.links) };
}
function seeds(before, after, delta) {
  const ids = new Set();
  for (const n of [...delta.nodes.added, ...delta.nodes.removed]) ids.add(keyOf(n));
  for (const pair of delta.nodes.changed) ids.add(keyOf(pair.after));
  for (const e of [...delta.links.added, ...delta.links.removed]) {
    ids.add(e.from);
    ids.add(e.to);
  }
  return {
    before: [...ids].filter((id) => before.nodes.has(id)).sort(),
    after: [...ids].filter((id) => after.nodes.has(id)).sort(),
  };
}
function graphOf(s) {
  return {
    nodes: sorted([...s.nodes.values()]),
    links: sorted(
      [...s.links.values()].map((e) => ({
        ...e,
        fromRef: refOf(s.nodes.get(e.from)),
        toRef: refOf(s.nodes.get(e.to)),
      })),
    ),
  };
}

/** Server-private relevant adjacency fingerprint, never a public operation/hash field. */
export function structuralPrecondition(graph, op) {
  const s = stateOf(graph),
    selected = new Set(),
    adjacency = new Set();
  const linkOperation = ['link_add', 'link_remove'].includes(op.kind);
  const target = op.target ? s.nodes.get(keyOf(op.target)) : null;
  for (const ref of refsIn(op))
    if (!ref.localKey) {
      const n = s.nodes.get(keyOf(ref));
      selected.add(keyOf(ref));
      if (!n) continue;
      for (const a of ancestors(s, n)) selected.add(keyOf(a));
    }
  if (target && ['delete', 'split', 'reparent'].includes(op.kind)) {
    for (const n of subtree(s, target)) {
      selected.add(keyOf(n));
      adjacency.add(keyOf(n));
    }
  }
  const exactEdge = (e) => op.from && op.to && e.from === keyOf(op.from) && e.to === keyOf(op.to) && e.type === op.type;
  const removingPrimary =
    linkOperation &&
    op.kind === 'link_remove' &&
    [...s.links.values()].some((e) => exactEdge(e) && edgeIsPrimary(s, e));
  const relevantEdge = (e) =>
    linkOperation
      ? exactEdge(e) || (removingPrimary && e.to === keyOf(op.to) && e.type === s.model.treeLinkType)
      : adjacency.has(e.from) ||
        adjacency.has(e.to) ||
        (selected.has(e.from) && selected.has(e.to) && edgeIsPrimary(s, e));
  const edges = [...s.links.values()].filter(relevantEdge).map((e) => {
    selected.add(e.from);
    selected.add(e.to);
    return { id: e.id, type: e.type, from: e.from, to: e.to };
  });
  const ns = [...selected].map((k) => {
    const n = s.nodes.get(k);
    return n
      ? {
          key: k,
          type: n.type,
          parentId: n.parentId ?? null,
          clearanceLevel: n.clearanceLevel,
          locked: n.locked ?? false,
        }
      : { key: k, missing: true };
  });
  const types = new Set(ns.map((n) => n.type).filter(Boolean));
  if (op.kind === 'add') types.add(op.type);
  const descriptors = [...types].map((type) => graph.model?.itemType?.(type) ?? { key: type, missing: true });
  const requestedLink = linkOperation ? op.type : graph.model?.treeLinkType;
  const rules =
    graph.model?.rules?.filter(
      (r) =>
        r.linkTypeKey === requestedLink &&
        (linkOperation
          ? r.fromItemType === s.nodes.get(keyOf(op.from))?.type && r.toItemType === s.nodes.get(keyOf(op.to))?.type
          : r.isPrimaryParentRule && types.has(r.toItemType)),
    ) ?? [];
  return digest({
    nodes: sorted(ns),
    links: sorted(edges),
    types: sorted(descriptors),
    rules: sorted(rules),
    linkType: graph.model?.linkType?.(requestedLink) ?? null,
  });
}

/** Atomic per operation, sequential across operations; never mutates supplied graph. */
export function simulateStructure(graph, operations, options = {}) {
  if (!Array.isArray(operations) || operations.length > 100) fail('TOO_MANY_OPERATIONS');
  const initial = stateOf(graph),
    blocked = new Set(),
    reserved = new Set(),
    operationIds = new Set(),
    results = [];
  let current = initial;
  for (const op of operations) {
    const next = copyState(current),
      nextReserved = new Set(reserved);
    try {
      if (!op || typeof op !== 'object' || Array.isArray(op)) fail('INVALID_OPERATION');
      if (operationIds.has(op.operationId)) fail('DUPLICATE_OPERATION');
      operationIds.add(op.operationId);
      const blockedBy = options.preflight?.(op);
      if (blockedBy) fail(blockedBy);
      apply(next, op, blocked, nextReserved, options);
      const delta = diff(current, next);
      results.push({
        operationId: op.operationId,
        status: 'READY',
        code: null,
        delta,
        seeds: seeds(current, next, delta),
      });
      current = next;
      for (const k of nextReserved) reserved.add(k);
    } catch (err) {
      if (!err.code) throw err;
      for (const k of [op?.localKey, ...(Array.isArray(op?.parts) ? op.parts.map((p) => p?.localKey) : [])])
        if (k && !reserved.has(k)) {
          blocked.add(k);
          reserved.add(k);
        }
      results.push({
        operationId: op?.operationId ?? null,
        status: err.code === 'STALE' ? 'STALE' : 'BLOCKED',
        code: err.code,
        delta: null,
        seeds: { before: [], after: [] },
      });
    }
  }
  return { ...graphOf(current), operations: results, delta: diff(initial, current) };
}
