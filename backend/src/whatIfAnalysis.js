import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { bad } from './chainCommon.js';
import { CONTENT_FIELDS, editabilityOf } from './cellEdit.js';
import { impactHash } from './changeRequests.js';
import { isStructured } from './whatIfStructuralInput.js';
import { structuralImpact } from './whatIfStructuralImpact.js';
import { stable } from './docBaselineCapture.js';
import { computeImpact, walkGraph } from './impactEngine.js';
import { publishedSourceGate } from './whatIfPublication.js';
import { readEffort, estimateEffort } from './whatIfEffort.js';
import { relatedGroups, requirementBreakdown } from './whatIfGroups.js';
import { applyRunImpact } from './whatIfRunImpact.js';
import { planSuspect, suspectSettings } from './suspectEngine.js';
import { identity } from './whatIfFields.js';

const key = (r) => `${r.kind}:${r.id}`;
const ordered = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const ref = (kind, id) => ({ kind, id });
const unsupported = () => ({ available: false, count: null });
const noAnalysis = () => bad('Analiz bulunamadı.', 404, 'WHAT_IF_NOT_FOUND');
const refRows = (items) => Prisma.join(items.map(({ kind, id }) => Prisma.sql`(${kind}::text,${id}::text)`));

export function authorizedRefs(pid, a) {
  // Both the frozen type/component and all current ancestors still need to be readable.
  return Prisma.sql`d."clearanceLevel"<=${a.level} AND gitsis_what_if_analysis_readable(${pid},d.kind,d."entityId",${a.level}::int,${a.requirement}::text[],${a.testcase}::text[],${a.components}::text[])
    AND ${publishedSourceGate(pid, Prisma.sql`d.kind`, Prisma.sql`d."entityId"`, a.actor, a.level)}
    AND (d.kind NOT IN ('requirement','testcase','snapshotRequirement','snapshotTest','requirementType','testType') OR d."sourceComponent"=ANY(${a.components}::text[]))
    AND (d.kind NOT IN ('hazard','hazardLink') OR ${a.lead || a.requirement.length > 0})
    AND (d.kind<>'compliance' OR ${a.components.includes('req-user')})
    AND (d.kind<>'reviewItem' OR d."sourceComponent"='' OR d."sourceComponent"=ANY(${a.components}::text[]))
    AND (d.kind NOT IN ('requirement','snapshotRequirement','requirementType') OR d."sourceType"=ANY(${a.requirement}::text[]))
    AND (d.kind NOT IN ('testcase','snapshotTest','testType') OR d."sourceType"=ANY(${a.testcase}::text[]))`;
}
function analysisGate(pid, a) {
  return Prisma.sql`h."clearanceLevel"<=${a.level} AND EXISTS (SELECT 1 FROM "WhatIfAnalysisRef" d WHERE d."projectId"=h."projectId" AND d."analysisId"=h.id) AND NOT EXISTS (SELECT 1 FROM "WhatIfAnalysisRef" d WHERE d."projectId"=h."projectId" AND d."analysisId"=h.id AND NOT (${authorizedRefs(pid, a)}))`;
}
const headers = Prisma.sql`h.id,h."scenarioId",h.seq,h."planVersion",h."createdBy",h."createdAt",h.hash`;
export function analysisHeaders(pid, a) {
  // The stored timestamp is UTC; include its zone when PostgreSQL builds JSON directly.
  return Prisma.sql`COALESCE((SELECT jsonb_agg(jsonb_build_object('id',h.id,'seq',h.seq,'planVersion',h."planVersion",'hash',h.hash,'createdAt',h."createdAt" AT TIME ZONE 'UTC') ORDER BY h.seq DESC) FROM "WhatIfAnalysis" h WHERE h."projectId"=s."projectId" AND h."scenarioId"=s.id AND ${analysisGate(pid, a)}),'[]'::jsonb)`;
}

export async function readAnalysis(tx, pid, sid, aid, a, scenarioGate) {
  const [record] =
    await tx.$queryRaw`SELECT ${headers},h.data FROM "WhatIfAnalysis" h JOIN "WhatIfScenario" s ON s."projectId"=h."projectId" AND s.id=h."scenarioId"
    WHERE h."projectId"=${pid} AND h."scenarioId"=${sid} AND h.id=${aid} AND ${scenarioGate} AND ${analysisGate(pid, a)}`;
  if (!record) throw noAnalysis();
  return { ...record, hashValid: impactHash(record.data) === record.hash };
}
function diffRows(before, after, identify, identifyAfter = identify) {
  const l = new Map(before.map((v) => [identify(v), v])),
    r = new Map(after.map((v) => [identifyAfter(v), v]));
  const added = [],
    removed = [],
    changed = [];
  for (const k of Array.from(new Set([...l.keys(), ...r.keys()])).sort(ordered)) {
    if (!l.has(k)) added.push(r.get(k));
    else if (!r.has(k)) removed.push(l.get(k));
    else if (stable(l.get(k)) !== stable(r.get(k))) changed.push({ before: l.get(k), after: r.get(k) });
  }
  return { added, removed, changed };
}
export function compareAnalyses(from, to) {
  if (!from.hashValid || !to.hashValid) throw bad('Analiz bütünlüğü doğrulanamadı.', 409, 'ANALYSIS_INTEGRITY_FAILED');
  const a = from.data,
    b = to.data;
  const before = a.requirementBreakdown ?? { available: false },
    after = b.requirementBreakdown ?? { available: false };
  return {
    requirementBreakdown: { before, after, changed: stable(before) !== stable(after) },
    from: { scenarioId: from.scenarioId, analysisId: from.id, hash: from.hash },
    to: { scenarioId: to.scenarioId, analysisId: to.id, hash: to.hash },
    nodes: diffRows(
      a.nodes,
      b.nodes,
      (r) => (r.localKey ? from.scenarioId + ':' + identity(r) : identity(r)),
      (r) => (r.localKey ? to.scenarioId + ':' + identity(r) : identity(r)),
    ),
    ...(a.structure || b.structure
      ? { structure: diffRows(a.structure?.changes ?? [], b.structure?.changes ?? [], (r) => r.operationId) }
      : {}),
    operations: diffRows(a.operations, b.operations, (r) => r.operationId),
    groups: Object.fromEntries(
      Object.keys({ ...a.groups, ...b.groups }).map((k) => {
        const before = a.groups[k],
          after = b.groups[k];
        return [
          k,
          {
            ...diffRows(before?.items ?? [], after?.items ?? [], (r) => r.id),
            availability:
              before?.available === after?.available
                ? null
                : { before: before?.available ?? false, after: after?.available ?? false },
          },
        ];
      }),
    ),
    suspectLinks: diffRows(
      a.suspectLinks ?? [],
      b.suspectLinks ?? [],
      (v) => v.id ?? from.scenarioId + stable([v.from, v.to, v.type]),
      (v) => v.id ?? to.scenarioId + stable([v.from, v.to, v.type]),
    ),
    totals: stable(a.totals) === stable(b.totals) ? null : { before: a.totals, after: b.totals },
    effort: stable(a.effort) === stable(b.effort) ? null : { before: a.effort, after: b.effort },
  };
}
async function readable(tx, pid, a, refs) {
  if (!refs.length) return new Set();
  const rows = await tx.$queryRaw`SELECT kind,id FROM (VALUES ${refRows(refs)}) q(kind,id)
    WHERE gitsis_what_if_analysis_readable(${pid},kind,id,${a.level}::int,${a.requirement}::text[],${a.testcase}::text[],${a.components}::text[])`;
  return new Set(rows.map(key));
}
async function operationOrigins(tx, pid, ops) {
  const byOperation = new Map(ops.map((op) => [op.operationId, [ref(op.target.entityType, op.target.entityId)]]));
  const ids = [...new Set(ops.filter((op) => op.target.entityType === 'documentNode').map((op) => op.target.entityId))];
  if (!ids.length) return byOperation;
  const rows =
    await tx.$queryRaw`WITH RECURSIVE subtree(root,id) AS (SELECT id,id FROM "DocumentNode" WHERE "projectId"=${pid} AND id=ANY(${ids}::text[])
    UNION SELECT s.root,c.id FROM subtree s JOIN "DocumentNode" c ON c."projectId"=${pid} AND c."parentNodeId"=s.id)
    SELECT s.root,CASE WHEN n."requirementId" IS NOT NULL THEN 'requirement' ELSE 'testcase' END AS kind,COALESCE(n."requirementId",n."testCaseId") AS id
    FROM subtree s JOIN "DocumentNode" n ON n."projectId"=${pid} AND n.id=s.id WHERE n."requirementId" IS NOT NULL OR n."testCaseId" IS NOT NULL ORDER BY s.root,kind,id`;
  for (const op of ops.filter((op) => op.target.entityType === 'documentNode'))
    byOperation
      .get(op.operationId)
      .push(...rows.filter((r) => r.root === op.target.entityId).map((r) => ref(r.kind, r.id)));
  return byOperation;
}

export async function fieldDecisions(tx, req, pid, ops, targets) {
  const permissions = new Map();
  for (const kind of ['requirement', 'testcase', 'documentNode']) {
    const ids = [...new Set(ops.filter((o) => o.target.entityType === kind).map((o) => o.target.entityId))];
    if (ids.length)
      for (const row of await editabilityOf(req, pid, kind, ids, tx)) permissions.set(`${kind}:${row.id}`, row);
  }
  const failedFields = new Set();
  return ops.map((op) => {
    const target = targets[identity(op.target)];
    const content = CONTENT_FIELDS[op.target.entityType].includes(op.field.replace(/^attributes\./, 'attr.'));
    const reasons = permissions.get(identity(op.target))?.reasons ?? [{ code: 'NOT_FOUND' }];
    const blockers = reasons
      .filter((r) => !r.resolvable && (!r.contentOnly || content))
      .map((r) => r.code)
      .sort(ordered);
    const fieldKey = `${identity(op.target)}:${op.field}`;
    if (failedFields.has(fieldKey)) blockers.push('DEPENDENCY_BLOCKED');
    const stale = target.version !== op.target.baseVersion;
    if (stale || blockers.length) failedFields.add(fieldKey);
    return {
      operationId: op.operationId,
      kind: op.kind,
      field: op.field,
      target: op.target,
      proposedValue: op.proposedValue,
      currentVersion: target.version,
      contentChange: content,
      status: stale ? 'STALE' : blockers.length ? 'BLOCKED' : 'READY',
      blockers,
      needsChangeRequest: reasons.some((r) => r.code === 'CHANGE_REQUEST_REQUIRED'),
    };
  });
}

export async function projectImpact(tx, pid, s, a, operations, graphOptions = {}) {
  const ready = operations.filter((op) => op.status === 'READY');
  const byOperation = await operationOrigins(tx, pid, ready);
  const allOrigins = new Map([...byOperation.values()].flat().map((r) => [key(r), r]));
  const allowedOrigins = await readable(tx, pid, a, [...allOrigins.values()]);
  const origins = [...allOrigins.values()].filter((r) => allowedOrigins.has(key(r)));
  const graphOrigins = origins.filter((r) => r.kind !== 'documentNode');
  const walk = await walkGraph(tx, pid, graphOrigins, { model: a.model, level: a.level, ...graphOptions });
  const graphRefs = new Map(),
    edgeRefs = new Map();
  for (const result of walk.results)
    for (const e of result.reached.values()) {
      graphRefs.set(key(e), ref(e.kind, e.id));
      edgeRefs.set(e.linkId, ref('link', e.linkId));
    }
  const visible = await readable(tx, pid, a, [...graphRefs.values(), ...edgeRefs.values()]);
  const hidden = new Set([...allOrigins.keys()].filter((k) => !allowedOrigins.has(k)));
  // Diagnostic operations may have no applied effects but still disclose their target and value.
  const pins = new Map(s.operations.map((op) => [identity(op.target), ref(op.target.entityType, op.target.entityId)]));
  for (const r of origins) pins.set(key(r), r);
  const nodes = new Map();
  function merge(row, opIds, direction, depth, path, content) {
    const k = identity(row);
    let node = nodes.get(k);
    if (!node) {
      node = {
        ...row,
        operationIds: [],
        directions: [],
        minDepth: depth,
        paths: [],
        rerunNeeded: false,
        runsInvalidated: false,
        approvalsWouldReset: 0,
      };
      nodes.set(k, node);
    }
    node.operationIds.push(...opIds);
    node.directions.push(direction);
    node.minDepth = Math.min(node.minDepth, depth);
    node.rerunNeeded ||= row.entityType === 'testcase' && content;
    if (path) node.paths.push({ direction, depth, operationIds: opIds, path });
    pins.set(k, ref(row.entityType, row.entityId));
  }
  for (const r of origins.filter((r) => r.kind === 'documentNode')) {
    const live = s.targets[key(r)];
    const ids = ready.filter((op) => identity(op.target) === key(r)).map((op) => op.operationId);
    merge(
      { entityType: r.kind, entityId: r.id, code: live.code, title: live.title, version: live.version },
      ids,
      'origin',
      0,
      null,
      false,
    );
  }
  for (const result of walk.results) {
    const supportedOps = ready.filter((op) =>
      byOperation.get(op.operationId).some((r) => key(r) === key(result.origin)),
    );
    const opIds = supportedOps.map((op) => op.operationId);
    const content = supportedOps.some((op) => op.contentChange && op.status === 'READY');
    // Do not hydrate a candidate whose parent, document, type or component is hidden.
    for (const e of result.reached.values()) {
      e.visible = visible.has(key(e));
      if (!e.visible) hidden.add(key(e));
    }
    const single = { ...walk, results: [result] };
    const report = await computeImpact(tx, pid, [result.origin], {
      precomputedWalk: single,
      perms: a.permissions,
      include: [],
      contentChange: content,
    });
    for (const v of [...report.origins, ...report._all()]) {
      const path = v.path?.flatMap((step, i, steps) => {
        if (step.redacted) return [{ redacted: true }];
        const marker = step.linkId && !visible.has(`link:${step.linkId}`) && !steps[i - 1]?.redacted;
        if (step.linkId && visible.has(`link:${step.linkId}`))
          pins.set(`link:${step.linkId}`, ref('link', step.linkId));
        return [...(marker ? [{ redacted: true }] : []), { entityType: step.entityType, entityId: step.id }];
      });
      merge(
        {
          entityType: v.entityType,
          entityId: v.id,
          title: v.title,
          code: v.code,
          version: v.version,
          level: v.level,
          customerClause: Boolean(v.customerClause),
        },
        opIds,
        v.direction,
        v.depth,
        path,
        content && v.direction === 'down',
      );
    }
  }
  await applyRunImpact(tx, pid, a, operations, nodes, pins);
  const affected = [...nodes.values()].sort((l, r) => ordered(identity(l), identity(r)));
  for (const n of affected) {
    n.directions = [...new Set(n.directions)].sort(ordered);
    n.operationIds = [...new Set(n.operationIds)].sort(ordered);
    n.paths.sort((l, r) => ordered(stable(l), stable(r)));
  }
  const changed = operations.filter(
    (op) => op.status === 'READY' && op.contentChange && op.target.entityType !== 'documentNode',
  );
  if (changed.length) {
    const refs = new Map(changed.map((op) => [identity(op.target), ref(op.target.entityType, op.target.entityId)]));
    const votes =
      await tx.$queryRaw`SELECT v.id,v."entityType",v."entityId" FROM "Approval" v JOIN (VALUES ${refRows([...refs.values()])}) q(kind,id) ON q.kind=v."entityType" AND q.id=v."entityId"
      WHERE v."projectId"=${pid} AND v."clearanceLevel"<=${a.level} AND v.decision IN ('approve','reject','changes')`;
    for (const vote of votes) {
      pins.set(`approval:${vote.id}`, ref('approval', vote.id));
      nodes.get(identity(vote)).approvalsWouldReset++;
    }
  }
  // A suspect plan only describes proposed changes. A masked link is never emitted or pinned.
  const sources = new Map(changed.map((op) => [identity(op.target), ref(op.target.entityType, op.target.entityId)]));
  const settings = await suspectSettings(tx, pid);
  const suspectPlan = graphOptions.overlaySuspect
    ? []
    : await planSuspect(tx, pid, [...sources.values()], {
        mode: settings.suspectPropagation,
        maxDepth: settings.suspectMaxDepth,
        model: a.model,
      });
  const candidateLinks = new Map(suspectPlan.map((item) => [item.linkId, ref('link', item.linkId)]));
  const readableLinks = await readable(tx, pid, a, [...candidateLinks.values()]);
  const suspects = new Map();
  for (const entry of suspectPlan) {
    if (!readableLinks.has(`link:${entry.linkId}`)) continue;
    pins.set(`link:${entry.linkId}`, ref('link', entry.linkId));
    const reasons = changed
      .filter((op) => identity(op.target) === `${entry.originType}:${entry.originId}`)
      .map((op) => op.operationId);
    const link = suspects.get(entry.linkId) ?? { id: entry.linkId, sides: [], operationIds: [] };
    link.sides.push(entry.side);
    link.operationIds.push(...reasons);
    suspects.set(entry.linkId, link);
  }
  const suspectLinks = [...suspects.values()]
    .sort((l, r) => ordered(l.id, r.id))
    .map((l) => ({
      ...l,
      sides: [...new Set(l.sides)].sort(ordered),
      operationIds: [...new Set(l.operationIds)].sort(ordered),
    }));
  const groups = await relatedGroups(tx, pid, a, affected, pins);
  const data = {
    formatVersion: 1,
    planVersion: s.planVersion,
    operations,
    origins: origins
      .map((r) => ({ entityType: r.kind, entityId: r.id }))
      .sort((l, r) => ordered(identity(l), identity(r))),
    nodes: affected,
    suspectLinks,
    totals: {
      suspectLinks: suspectLinks.length,
      nodes: affected.length,
      requirements: affected.filter((n) => n.entityType === 'requirement').length,
      testsToRerun: affected.filter((n) => n.rerunNeeded).length,
      approvalsToReset: affected.reduce((count, n) => count + n.approvalsWouldReset, 0),
    },
    redacted: { total: hidden.size },
    truncated: walk.results.some((r) => r.truncated),
    effort: unsupported(),
    groups,
    conflicts: operations.filter((op) => op.status !== 'READY').map((op) => op.operationId),
    convertible: operations.every((op) => op.status !== 'STALE' && !op.blockers.includes('DEPENDENCY_BLOCKED')),
  };
  data.effort = estimateEffort(
    await readEffort(tx, pid),
    data.totals,
    groups,
    Boolean(data.redacted.total || data.truncated || Object.values(groups).some((g) => g.redacted)),
  );
  return { data, pins };
}
export async function captureAnalysis(tx, pid, s, a, req, scenarioGate) {
  if (!s.operations.length) throw bad('Analiz için senaryo işlemi gerekli.', 409, 'EMPTY_SCENARIO');
  let capture;
  if (s.operations.some(isStructured))
    capture = await structuralImpact(tx, pid, s, a, req, { fieldDecisions, projectImpact });
  else {
    const ops = await fieldDecisions(tx, req, pid, s.operations, s.targets);
    capture = await projectImpact(tx, pid, s, a, ops);
  }
  const { data, pins } = capture;
  data.requirementBreakdown = requirementBreakdown(data);
  const id = randomUUID(),
    hash = impactHash(data);
  await tx.$executeRaw`INSERT INTO "WhatIfAnalysis" (id,"projectId","scenarioId",seq,"planVersion","clearanceLevel",data,hash,"createdBy")
    SELECT ${id},${pid},${s.id},COALESCE(max(seq),0)+1,${s.planVersion},${s.clearanceLevel},${JSON.stringify(data)}::jsonb,${hash},${a.actor} FROM "WhatIfAnalysis" WHERE "projectId"=${pid} AND "scenarioId"=${s.id}`;
  await tx.$queryRaw`SELECT gitsis_what_if_pin_to(${pid},${s.id},k,id,${id}) FROM (VALUES ${refRows([...pins.values()])}) q(k,id) ORDER BY k,id`;
  await tx.$executeRaw`UPDATE "WhatIfScenario" SET status='analysed',version=version+1,"updatedAt"=now() WHERE "projectId"=${pid} AND id=${s.id}`;
  return readAnalysis(tx, pid, s.id, id, a, scenarioGate);
}
