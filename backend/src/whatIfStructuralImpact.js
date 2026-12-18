import { CONTENT_FIELDS } from './cellEdit.js';
import { richContentForm } from './richText.js';
import { planSuspect, suspectSettings } from './suspectEngine.js';
import { isOutlineDelete, outlineDecisions } from './whatIfOutline.js';
import { walkGraph } from './impactEngine.js';
import {
  structuralGraph,
  refsOf,
  isStructured,
  applyStructuredEdit,
  overlayOperation,
  structuralHash,
} from './whatIfStructuralInput.js';
import { simulateStructure } from './whatIfStructure.js';
import { relatedGroups } from './whatIfGroups.js';
import { estimateEffort, readEffort } from './whatIfEffort.js';
import { identity } from './whatIfFields.js';
import { stable } from './docBaselineCapture.js';

const privateKey = (n) => `${n.entityType}:${n.localKey ? `local:${n.localKey}` : `real:${n.entityId}`}`;
const ref = (n) =>
  n.localKey ? { entityType: n.entityType, localKey: n.localKey } : { entityType: n.entityType, entityId: n.entityId };
const phaseOrder = (l, r) => stable(l).localeCompare(stable(r), 'en');
export async function expectedStructure(tx, pid, s, graph) {
  const rows =
    await tx.$queryRaw`SELECT "operationId","structuralHash" FROM "WhatIfOperation" WHERE "projectId"=${pid} AND "scenarioId"=${s.id} AND "planVersion"=${s.planVersion} AND structure IS NOT NULL`;
  const hashes = new Map(rows.map((r) => [r.operationId, r.structuralHash]));
  return new Set(
    s.operations
      .filter(isStructured)
      .filter((o) => hashes.get(o.operationId) !== structuralHash(graph, o))
      .map((o) => o.operationId),
  );
}
function graphState(snapshot) {
  return {
    nodes: new Map(snapshot.nodes.map((n) => [privateKey(n), n])),
    links: new Map(snapshot.links.map((l) => [l.id, l])),
  };
}
function advance(state, delta) {
  for (const [k, key] of [
    ['nodes', privateKey],
    ['links', (e) => e.id],
  ]) {
    for (const x of delta[k].removed) state[k].delete(key(x));
    for (const x of [...delta[k].added, ...delta[k].changed.map((p) => p.after)]) state[k].set(key(x), x);
  }
}
function publicNode(n) {
  const out = {
    ...ref(n),
    code: n.code ?? null,
    title: n.title ?? null,
    version: n.localKey ? null : (n.version ?? null),
  };
  if (n.entityType !== 'documentNode') {
    out.level =
      n.level ?? (n.entityType === 'testcase' ? 'test' : n.entityType === 'glossary' ? 'glossary' : undefined);
    out.customerClause = Boolean(n.customerClause);
  }
  if (n.localKey)
    out.fields = Object.fromEntries(
      [
        'title',
        'description',
        'attributes',
        'plannedVerificationMethod',
        'verificationMethod',
        'preconditions',
        'steps',
      ]
        .filter((k) => n[k] !== undefined)
        .map((k) => [k, n[k]]),
    );
  return out;
}
function changeView(n, state) {
  const parent =
    n.parentId &&
    [...state.nodes.values()].find(
      (p) => p.entityType === 'requirement' && (p.localKey ? `local:${p.localKey}` : p.entityId) === n.parentId,
    );
  return {
    ...publicNode(n),
    ...(n.entityType === 'requirement'
      ? { parent: n.parentId ? (parent?.readable ? ref(parent) : { redacted: true }) : null }
      : {}),
    clearanceLevel: n.clearanceLevel ?? 1,
  };
}
function viewDelta(state, delta, before) {
  const nodeValues = before ? delta.nodes.removed : delta.nodes.added,
    edges = before ? delta.links.removed : delta.links.added;
  const nodes = nodeValues.filter((n) => n.readable).map((n) => changeView(n, state));
  const links = [];
  for (const e of edges) {
    const from = state.nodes.get(e.from),
      to = state.nodes.get(e.to);
    if (!from?.readable || !to?.readable || !e.readable) continue;
    links.push({ from: ref(from), to: ref(to), type: e.type, ...(e.virtual ? { virtual: true } : { id: e.id }) });
  }
  return { nodes, links };
}
async function walkPhase(tx, pid, state, seedKeys, model, phase, op, acc) {
  const seeds = seedKeys.map((k) => state.nodes.get(k)).filter((n) => n?.readable);
  if (!seeds.length) return;
  const info = new Map(
    [...state.nodes].map(([id, n]) => [
      id,
      { id, kind: n.entityType, type: n.type, visible: n.readable, trashed: false },
    ]),
  );
  const adjacency = new Map();
  for (const l of state.links.values()) {
    const row = { ...l, fromId: l.from, toId: l.to };
    for (const k of [l.from, l.to]) {
      if (!adjacency.has(k)) adjacency.set(k, []);
      adjacency.get(k).push(row);
    }
  }
  const overlay = {
    info,
    linksAt(ids, types) {
      const selected = new Map();
      for (const id of ids)
        for (const edge of adjacency.get(id) ?? []) if (types.includes(edge.type)) selected.set(edge.id, edge);
      return [...selected.values()].sort((a, b) => a.id.localeCompare(b.id, 'en'));
    },
  };
  const walk = await walkGraph(
    tx,
    pid,
    seeds.map((n) => ({ id: privateKey(n), kind: n.entityType })),
    { model, overlay },
  );
  function record(n, direction, depth, path) {
    if (!n.readable) {
      acc.hidden.add(privateKey(n));
      return;
    }
    const k = identity(n);
    const current = acc.nodes.get(k) ?? {
      ...publicNode(n),
      directions: [],
      operationIds: [],
      paths: [],
      minDepth: depth,
      rerunNeeded: false,
      runsInvalidated: false,
      approvalsWouldReset: 0,
    };
    if (n.localKey) Object.assign(current, publicNode(n));
    if (!current.level)
      current.level =
        n.entityType === 'requirement'
          ? (model.levelOf(n.type) ?? 'other')
          : n.entityType === 'testcase'
            ? 'test'
            : 'glossary';
    if (!current.directions.includes(direction)) current.directions.push(direction);
    if (!current.operationIds.includes(op.operationId)) current.operationIds.push(op.operationId);
    current.minDepth = Math.min(current.minDepth, depth);
    if (path) {
      const value = { phase, direction, depth, operationIds: [op.operationId], path };
      if (!current.paths.some((x) => stable(x) === stable(value))) current.paths.push(value);
    }
    if (n.entityType === 'testcase' && direction === 'down' && op.contentChange) current.rerunNeeded = true;
    acc.nodes.set(k, current);
    if (!n.localKey) acc.pins.set(k, { kind: n.entityType, id: n.entityId });
  }
  for (const result of walk.results) {
    const origin = state.nodes.get(result.origin.id);
    record(origin, 'origin', 0, null);
    acc.origins.set(identity(origin), ref(origin));
    acc.phases[phase].set(identity(origin), ref(origin));
    acc.truncated ||= result.truncated;
    for (const step of result.reached.values()) {
      const n = state.nodes.get(step.id);
      if (!n.readable) {
        acc.hidden.add(step.id);
        continue;
      }
      const chain = [];
      let row = step;
      while (row) {
        chain.unshift(row);
        row = row.parentKey ? result.reached.get(row.parentKey) : null;
      }
      const path = [ref(origin)];
      for (const hop of chain) {
        const node = state.nodes.get(hop.id),
          link = state.links.get(hop.linkId);
        if ((!link?.readable || !node.readable) && !path.at(-1)?.redacted) path.push({ redacted: true });
        if (node.readable) path.push(ref(node));
        if (
          link?.readable &&
          !link.virtual &&
          state.nodes.get(link.from)?.readable &&
          state.nodes.get(link.to)?.readable
        )
          acc.pins.set(`link:${link.id}`, { kind: 'link', id: link.id });
      }
      record(n, step.dir, step.depth, path);
    }
  }
}
export async function structuralDecisions(tx, pid, s, a, req, fieldDecisions) {
  const graph = await structuralGraph(tx, pid, s.operations, a);
  const stale = await expectedStructure(tx, pid, s, graph);
  const realFields = s.operations.filter((op) => !isStructured(op));
  const nativeDecisions = await fieldDecisions(tx, req, pid, realFields, s.targets);
  const nativeById = new Map(nativeDecisions.map((d) => [d.operationId, d]));
  const simulation = simulateStructure(
    graph,
    s.operations.filter((o) => o.target?.entityType !== 'documentNode').map(overlayOperation),
    {
      applyEdit: applyStructuredEdit,
      preflight(op) {
        if (stale.has(op.operationId)) return 'STALE';
        if (op.kind === 'add' && !graph.canCreate(op.entityType, op.type)) return 'PERMISSION_DENIED';
        const normal = nativeById.get(op.operationId);
        return normal?.status === 'STALE' ? 'STALE' : normal?.status === 'BLOCKED' ? 'DEPENDENCY_BLOCKED' : null;
      },
    },
  );
  const calculated = new Map(simulation.operations.map((r) => [r.operationId, r]));
  const outline = outlineDecisions(s.operations, graph, stale);
  const operations = s.operations.map((op) => {
    const document = outline.get(op.operationId);
    if (document)
      return {
        ...op,
        status: document.status,
        blockers: document.blockers,
        contentChange: false,
        needsChangeRequest: false,
      };
    const native = nativeById.get(op.operationId),
      r = calculated.get(op.operationId);
    if (native && (!r || r.status === 'READY' || native.status !== 'READY')) return native;
    const pair = r?.delta?.nodes.changed[0];
    let contentChange = r.status === 'READY' && op.kind !== 'reparent';
    if (op.kind === 'edit' && op.target.localKey) {
      contentChange = Boolean(
        pair && CONTENT_FIELDS[op.target.entityType].includes(op.field.replace(/^attributes\./, 'attr.')),
      );
      if (contentChange && op.field === 'description')
        contentChange = richContentForm(pair.before.description) !== richContentForm(pair.after.description);
    }
    return {
      ...op,
      status: r.status,
      blockers: r.code ? [r.code] : [],
      contentChange,
      needsChangeRequest: false,
    };
  });
  return { graph, realFields, nativeDecisions, calculated, outline, operations };
}
export async function structuralImpact(tx, pid, s, a, req, { fieldDecisions, projectImpact }) {
  const { graph, realFields, nativeDecisions, calculated, outline, operations } = await structuralDecisions(
    tx,
    pid,
    s,
    a,
    req,
    fieldDecisions,
  );
  const realById = new Map(operations.map((d) => [d.operationId, d]));
  const { data, pins } = await projectImpact(
    tx,
    pid,
    { ...s, operations: realFields },
    a,
    nativeDecisions.map((d) => realById.get(d.operationId)),
    { direction: 'none', overlaySuspect: true },
  );
  const state = graphState(simulateStructure(graph, [])),
    acc = {
      nodes: new Map(),
      hidden: new Set(),
      truncated: false,
      origins: new Map(),
      phases: { before: new Map(), after: new Map() },
      pins,
    };
  // Document-node text edits retain the ordinary document-only projection.
  for (const n of data.nodes.filter((n) => n.entityType === 'documentNode')) acc.nodes.set(identity(n), n);
  for (const n of data.origins.filter((n) => n.entityType === 'documentNode')) acc.origins.set(identity(n), n);
  const changes = [],
    unfiledNodes = new Set(),
    suspects = new Map();
  const settings = await suspectSettings(tx, pid);
  for (const op of operations) {
    for (const r of refsOf(op)) if (r.entityId) pins.set(identity(r), { kind: r.entityType, id: r.entityId });
    if (op.kind === 'add')
      pins.set(`type:${op.entityType}:${op.type}`, {
        kind: op.entityType === 'requirement' ? 'requirementType' : 'testType',
        id: op.type,
      });
    if (op.status === 'READY' && op.target?.entityType === 'documentNode' && !isOutlineDelete(op)) {
      for (const p of ['before', 'after']) acc.phases[p].set(identity(op.target), ref(op.target));
      const seeds = [];
      for (const row of graph.outlines.get(op.target.entityId)?.members ?? []) {
        if (unfiledNodes.has(row.id)) continue;
        const attachment = row.requirementId
          ? { entityType: 'requirement', entityId: row.requirementId }
          : row.testCaseId
            ? { entityType: 'testcase', entityId: row.testCaseId }
            : null;
        if (!attachment) continue;
        if (!row.allowed) {
          acc.hidden.add(privateKey(attachment));
          continue;
        }
        pins.set('documentNode:' + row.id, { kind: 'documentNode', id: row.id });
        seeds.push(privateKey(attachment));
      }
      await walkPhase(tx, pid, state, seeds, graph.model, 'before', op, acc);
      await walkPhase(tx, pid, state, seeds, graph.model, 'after', op, acc);
    }
    if (isOutlineDelete(op) && op.status === 'READY') {
      const removed = [],
        unfiled = [],
        seeds = [];
      for (const row of outline.get(op.operationId).members) {
        const node = {
          entityType: 'documentNode',
          entityId: row.id,
          title: row.title,
          code: row.code,
          version: row.version,
        };
        removed.push(node);
        unfiledNodes.add(row.id);
        pins.set(identity(node), { kind: 'documentNode', id: row.id });
        const prior = acc.nodes.get(identity(node));
        acc.nodes.set(identity(node), {
          ...node,
          operationIds: [...new Set([...(prior?.operationIds ?? []), op.operationId])],
          directions: ['origin'],
          minDepth: 0,
          paths: [],
          rerunNeeded: false,
          runsInvalidated: false,
          approvalsWouldReset: 0,
        });
        acc.origins.set(identity(node), ref(node));
        acc.phases.before.set(identity(node), ref(node));
        const item = row.requirementId
          ? { entityType: 'requirement', entityId: row.requirementId }
          : row.testCaseId
            ? { entityType: 'testcase', entityId: row.testCaseId }
            : null;
        if (item && state.nodes.has(privateKey(item))) {
          seeds.push(privateKey(item));
          unfiled.push({ documentId: row.documentId, nodeId: row.id, item });
          pins.set(identity(item), { kind: item.entityType, id: item.entityId });
        }
      }
      await walkPhase(tx, pid, state, seeds, graph.model, 'before', op, acc);
      await walkPhase(tx, pid, state, seeds, graph.model, 'after', op, acc);
      changes.push({
        operationId: op.operationId,
        removed: { nodes: removed, links: [] },
        added: { nodes: [], links: [] },
        changed: [],
        unfiled,
      });
      continue;
    }
    const r = calculated.get(op.operationId);
    if (!r?.delta || op.status !== 'READY') continue;
    const before = viewDelta(state, r.delta, true);
    const previous = new Map(
      r.delta.nodes.changed
        .filter((p) => p.before.readable)
        .map((p) => [privateKey(p.before), changeView(p.before, state)]),
    );
    await walkPhase(tx, pid, state, r.seeds.before, graph.model, 'before', op, acc);
    advance(state, r.delta);
    for (const e of r.delta.links.removed) suspects.delete(e.id);
    if (op.kind === 'edit' && op.contentChange) {
      const links = [...state.links.values()].map((e) => ({ ...e, fromId: e.from, toId: e.to }));
      const overlay = {
        alive: (id) => state.nodes.has(id),
        linksAt(ids, types, side) {
          const set = new Set(ids);
          return links.filter(
            (e) => types.includes(e.type) && ((side !== 'to' && set.has(e.from)) || (side !== 'from' && set.has(e.to))),
          );
        },
      };
      const plan = await planSuspect(tx, pid, [{ kind: op.target.entityType, id: privateKey(op.target) }], {
        mode: settings.suspectPropagation,
        maxDepth: settings.suspectMaxDepth,
        model: graph.model,
        overlay,
      });
      for (const entry of plan) {
        const e = state.links.get(entry.linkId),
          from = state.nodes.get(e.from),
          to = state.nodes.get(e.to);
        if (!e.readable || !from.readable || !to.readable) continue;
        const dto = suspects.get(e.id) ?? {
          ...(e.virtual ? { virtual: true, type: e.type, from: ref(from), to: ref(to) } : { id: e.id }),
          sides: [],
          operationIds: [],
        };
        if (!dto.sides.includes(entry.side)) dto.sides.push(entry.side);
        if (!dto.operationIds.includes(op.operationId)) dto.operationIds.push(op.operationId);
        suspects.set(e.id, dto);
      }
    }
    const after = viewDelta(state, r.delta, false);
    await walkPhase(tx, pid, state, r.seeds.after, graph.model, 'after', op, acc);
    if (isStructured(op)) {
      const changed = r.delta.nodes.changed
        .filter((p) => p.before.readable && p.after.readable)
        .map((p) => ({ before: previous.get(privateKey(p.before)), after: changeView(p.after, state) }));
      changes.push({ operationId: op.operationId, removed: before, added: after, changed });
    }
  }
  const metrics = new Map(data.nodes.map((n) => [identity(n), n]));
  for (const n of acc.nodes.values()) {
    const virtual = n.localKey && state.nodes.get(privateKey(n));
    if (virtual) {
      Object.assign(n, publicNode(virtual));
      if (virtual.entityType === 'requirement') n.level = graph.model.levelOf(virtual.type) ?? 'other';
    }
    const info = metrics.get(identity(n));
    if (info) {
      n.approvalsWouldReset = info.approvalsWouldReset;
      n.rerunNeeded ||= info.rerunNeeded;
      n.runsInvalidated = info.runsInvalidated;
      n.customerClause = info.customerClause;
      n.level = info.level;
    }
    n.directions.sort();
    n.operationIds.sort();
    n.paths.sort(phaseOrder);
  }
  data.nodes = [...acc.nodes.values()].sort((l, r) => identity(l).localeCompare(identity(r), 'en'));
  data.origins = [...acc.origins.values()].sort(phaseOrder);
  data.operations = operations;
  data.conflicts = operations.filter((d) => d.status !== 'READY').map((d) => d.operationId);
  data.convertible = !operations.some(
    (d) =>
      d.status === 'STALE' || (isStructured(d) && d.status !== 'READY') || d.blockers.includes('DEPENDENCY_BLOCKED'),
  );
  data.structure = {
    changes,
    origins: Object.fromEntries(
      Object.entries(acc.phases).map(([p, refs]) => [p, [...refs.values()].sort(phaseOrder)]),
    ),
  };
  data.suspectLinks = [...suspects.values()].sort(phaseOrder);
  const pinNode = (n) => {
    if (n?.entityId) pins.set(identity(n), { kind: n.entityType, id: n.entityId });
  };
  for (const d of changes) {
    for (const n of [...d.added.nodes, ...d.removed.nodes, ...d.changed.flatMap((c) => [c.before, c.after])]) {
      pinNode(n);
      pinNode(n.parent);
    }
    for (const edge of [...d.added.links, ...d.removed.links]) {
      if (edge.id) pins.set('link:' + edge.id, { kind: 'link', id: edge.id });
      pinNode(edge.from);
      pinNode(edge.to);
    }
    for (const entry of d.unfiled ?? []) {
      pinNode(entry.item);
      pins.set('document:' + entry.documentId, { kind: 'document', id: entry.documentId });
    }
  }
  for (const link of data.suspectLinks) {
    if (link.id) pins.set('link:' + link.id, { kind: 'link', id: link.id });
    pinNode(link.from);
    pinNode(link.to);
  }
  data.redacted.total = acc.hidden.size;
  data.truncated = acc.truncated;
  const real = data.nodes.filter((n) => !n.localKey);
  data.groups = await relatedGroups(tx, pid, a, real, pins);
  data.totals = {
    ...data.totals,
    suspectLinks: data.suspectLinks.length,
    nodes: data.nodes.length,
    requirements: data.nodes.filter((n) => n.entityType === 'requirement').length,
    testsToRerun: data.nodes.filter((n) => n.rerunNeeded).length,
  };
  data.effort = estimateEffort(
    await readEffort(tx, pid),
    data.totals,
    data.groups,
    Boolean(acc.truncated || acc.hidden.size || Object.values(data.groups).some((g) => g.redacted)),
  );
  return { data, pins };
}
