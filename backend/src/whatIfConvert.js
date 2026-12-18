import { isStructured, refsOf } from './whatIfStructuralInput.js';
import { structuralDecisions } from './whatIfStructuralImpact.js';
import { randomUUID } from 'node:crypto';
import { bad, authorNameOf } from './chainCommon.js';
import { createDraftChangeRequestTx, impactHash, saveImpactSnapshotTx } from './changeRequests.js';
import { createProposalTx } from './proposals.js';
import { loadItem } from './reviewCommon.js';
import { currentField, identity } from './whatIfFields.js';
import { readAnalysis, fieldDecisions } from './whatIfAnalysis.js';
import { analysisPublication, bindPublished, proposalPublication, richSources } from './whatIfPublication.js';

const stale = () => bad('Analizi güncel planla yeniden çalıştırın.', 409, 'STALE_ANALYSIS');
const invalid = () => bad('Geçersiz dönüşüm girdisi.', 400, 'INVALID_FIELD');
const selection = () =>
  bad('Yalnızca son alan değişikliği öneriye dönüştürülebilir.', 400, 'INVALID_PROPOSAL_SELECTION');
const key = (op) => (op.target ? `${identity(op.target)}:${op.field}` : '');

function parse(body) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some(
      (k) => !['expectedVersion', 'analysisId', 'title', 'description', 'proposalOperationIds'].includes(k),
    )
  )
    throw invalid();
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)
    throw bad('Sürüm gerekli.', 400, 'EXPECTED_VERSION_REQUIRED');
  if (
    typeof body.analysisId !== 'string' ||
    !body.analysisId ||
    body.analysisId.length > 128 ||
    typeof body.title !== 'string' ||
    !body.title.trim() ||
    body.title.length > 250
  )
    throw invalid();
  const description = body.description ?? '',
    ids = body.proposalOperationIds ?? [];
  if (
    typeof description !== 'string' ||
    description.length > 5000 ||
    body.title.includes('\0') ||
    description.includes('\0') ||
    !Array.isArray(ids) ||
    ids.length > 100 ||
    ids.some((id) => typeof id !== 'string' || id.length > 128) ||
    new Set(ids).size !== ids.length
  )
    throw invalid();
  return {
    analysisId: body.analysisId,
    title: body.title.trim(),
    description: description.trim(),
    proposalOperationIds: [...ids].sort(),
  };
}
export function impactProjection(data, params = { direction: 'both', depth: 10, linkTypes: null }) {
  const scenarioTotals = data.totals;
  // Native CRs identify live records. Local draft keys, titles and proposed text stay private.
  if (data.structure) {
    const safePath = (path) => (path.some((step) => step.localKey) ? [] : path);
    const nodes = data.nodes
      .filter((n) => n.entityId)
      .map((n) => ({ ...n, paths: n.paths.map((p) => ({ ...p, path: safePath(p.path) })) }));
    data = {
      ...data,
      nodes,
      origins: data.origins.filter((n) => n.entityId),
      totals: {
        ...data.totals,
        requirements: nodes.filter((n) => n.entityType === 'requirement').length,
        testsToRerun: nodes.filter((n) => n.entityType === 'testcase' && n.rerunNeeded).length,
      },
    };
  }
  const direct = new Set(data.origins.map(identity));
  const origins = data.nodes
    .filter((n) => direct.has(identity(n)))
    .map((n) => ({
      key: `origin:${identity(n)}`,
      id: n.entityId,
      entityType: n.entityType,
      code: n.code,
      title: n.title,
      version: n.version,
      depth: 0,
      direction: 'origin',
    }));
  const nodes = data.nodes.flatMap((n) =>
    n.directions
      .filter((dir) => dir !== 'origin')
      .map((dir) => {
        const path = n.paths.find((p) => p.direction === dir);
        return {
          key: `${dir}:${identity(n)}`,
          id: n.entityId,
          entityType: n.entityType,
          code: n.code,
          title: n.title,
          version: n.version,
          direction: dir,
          depth: path?.depth ?? n.minDepth,
          path: (path?.path ?? []).map((step) =>
            step.redacted ? { redacted: true } : { id: step.entityId, entityType: step.entityType },
          ),
          rerunNeeded: n.rerunNeeded,
        };
      }),
  );
  const groupCount = (name) => (data.groups[name]?.available ? data.groups[name].items.length : null);
  const totals = {
    nodes: nodes.length,
    up: nodes.filter((n) => n.direction === 'up').length,
    down: nodes.filter((n) => n.direction === 'down').length,
    side: nodes.filter((n) => n.direction === 'side').length,
    requirements: data.totals.requirements,
    tests: data.nodes.filter((n) => n.entityType === 'testcase').length,
    customerClauses: groupCount('customerClauses'),
    documents: groupCount('documents'),
    baselines: null,
    signedBaselines: groupCount('signedBaselines'),
    openCampaigns: groupCount('reviews'),
    openProposals: groupCount('proposals'),
    openFindings: null,
    approvalsToReset: data.totals.approvalsToReset,
    approvedAffected: null,
    testsToRerun: data.totals.testsToRerun,
    complianceToReassess: groupCount('compliance'),
    owners: null,
    redacted: data.redacted.total,
  };
  return {
    params,
    origins,
    nodes,
    totals,
    redacted: data.redacted,
    truncated: data.truncated,
    groups: {
      byDocument: (data.groups.documents?.items ?? []).map((d) => ({
        documentId: d.id,
        count: d.affected?.length ?? 0,
      })),
      byLevel: Object.entries(
        data.nodes.reduce((counts, n) => {
          if (n.level) counts[n.level] = (counts[n.level] ?? 0) + 1;
          return counts;
        }, {}),
      ).map(([level, count]) => ({ level, count })),
    },
    sideways: {
      documents: (data.groups.documents?.items ?? []).map((x) => ({ documentId: x.id })),
      baselines: (data.groups.signedBaselines?.items ?? []).map((x) => ({ baselineId: x.id, signed: true })),
      campaigns: (data.groups.reviews?.items ?? []).map((x) => ({ campaignId: x.id })),
      proposals: (data.groups.proposals?.items ?? []).map((x) => ({ id: x.id })),
      changeRequests: (data.groups.changeRequests?.items ?? []).map((x) => ({ id: x.id })),
      findings: [],
      owners: [],
      textReferences: { incoming: [], outgoing: [] },
    },
    whatIf: { formatVersion: 1, totals: scenarioTotals, effort: data.effort },
  };
}
const terminalEdits = (operations) =>
  new Map(
    operations
      .filter((op) => op.target?.entityId && ['edit', 'clause_change'].includes(op.kind))
      .map((op) => [key(op), op.operationId]),
  );
async function conversionSources(tx, pid, scenario, a, analysisId, scenarioGate) {
  const record = await readAnalysis(tx, pid, scenario.id, analysisId, a, scenarioGate);
  if (!record.hashValid) throw bad('Analiz bütünlüğü doğrulanamadı.', 409, 'ANALYSIS_INTEGRITY_FAILED');
  const [latest] =
    await tx.$queryRaw`SELECT max(seq) AS seq FROM "WhatIfAnalysis" WHERE "projectId"=${pid} AND "scenarioId"=${scenario.id} AND "planVersion"=${scenario.planVersion}`;
  if (
    record.planVersion !== scenario.planVersion ||
    record.seq !== latest.seq ||
    record.data.operations.some(
      (op) =>
        op.status === 'STALE' ||
        (isStructured(op) && op.status !== 'READY') ||
        op.blockers?.includes('DEPENDENCY_BLOCKED'),
    )
  )
    throw stale();
  const versioned = record.data.nodes.filter((n) => Number.isInteger(n.version));
  if (versioned.length) {
    const [mismatch] =
      await tx.$queryRaw`WITH wanted AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify(versioned.map((n) => ({ kind: n.entityType, id: n.entityId, version: n.version })))}::jsonb) w(kind text,id text,version int))
     SELECT 1 FROM wanted w WHERE w.version IS DISTINCT FROM CASE w.kind
      WHEN 'requirement' THEN (SELECT version FROM "Requirement" WHERE "projectId"=${pid} AND id=w.id)
      WHEN 'testcase' THEN (SELECT version FROM "TestCase" WHERE "projectId"=${pid} AND id=w.id)
      WHEN 'documentNode' THEN (SELECT version FROM "DocumentNode" WHERE "projectId"=${pid} AND id=w.id) END LIMIT 1`;
    if (mismatch) throw stale();
  }
  if (scenario.operations.some(isStructured)) {
    const { operations } = await structuralDecisions(tx, pid, scenario, a, a.request, fieldDecisions);
    if (
      operations.some(
        (op, i) =>
          op.status !== record.data.operations[i]?.status ||
          op.blockers.join() !== record.data.operations[i]?.blockers.join(),
      )
    )
      throw stale();
  }
  const touched = new Map(),
    deleted = new Set();
  function addTouched(r) {
    if (r?.entityId && ['requirement', 'testcase', 'documentNode'].includes(r.entityType))
      touched.set(identity(r), { entityType: r.entityType, entityId: r.entityId });
  }
  for (const op of scenario.operations)
    for (const r of refsOf(op)) {
      if (!r.entityId) continue;
      const live = scenario.targets[identity(r)];
      if (!live || live.version !== r.baseVersion) throw stale();
      addTouched(r);
    }
  for (const delta of record.data.structure?.changes ?? []) {
    for (const n of delta.removed.nodes) {
      addTouched(n);
      if (n.entityId) deleted.add(identity(n));
    }
    for (const membership of delta.unfiled ?? []) addTouched(membership.item);
    for (const n of delta.added.nodes) addTouched(n);
    for (const n of delta.changed) addTouched(n.after);
    for (const e of [...delta.added.links, ...delta.removed.links]) {
      addTouched(e.from);
      addTouched(e.to);
    }
  }
  if (touched.size > 500) throw bad('Çok fazla hedef.', 400, 'TOO_MANY_TARGETS');
  return { record, touched, deleted };
}

function canConvert(scenario, a) {
  if (!a.write || (scenario.ownerId !== a.actor && !a.lead))
    throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
}

export async function conversionOptions(tx, pid, scenario, a, analysisId, gate) {
  canConvert(scenario, a);
  if (scenario.status !== 'analysed') throw stale();
  if (typeof analysisId !== 'string' || !analysisId || analysisId.length > 128) throw invalid();
  const { deleted } = await conversionSources(tx, pid, scenario, a, analysisId, gate);
  const terminal = terminalEdits(scenario.operations);
  const proposalOperationIds = [];
  for (const op of scenario.operations) {
    if (!op.target?.entityId || deleted.has(identity(op.target)) || terminal.get(key(op)) !== op.operationId) continue;
    try {
      const current = await currentField(tx, pid, op.target.entityType, op.target.entityId, op.field, a);
      if (impactHash(current.value ?? null) !== impactHash(op.proposedValue ?? null))
        proposalOperationIds.push(op.operationId);
    } catch (e) {
      if (e.code !== 'WHAT_IF_TARGET_NOT_FOUND') throw e;
    }
  }
  return { analysisId, expectedVersion: scenario.version, proposalOperationIds };
}
async function readReceipt(tx, pid, scenarioId, { actor, level }) {
  // Reject an absent, trashed or classified carrier before invoking recursive publication checks.
  const [carrier] = await tx.$queryRaw`
    SELECT c."publicationId" FROM "WhatIfConversion" c
    JOIN "ChangeRequest" cr ON cr."projectId" = c."projectId" AND cr.id = c."changeRequestId"
    WHERE c."projectId" = ${pid} AND c."scenarioId" = ${scenarioId}
      AND cr."deletedAt" IS NULL AND cr."clearanceLevel" <= ${level}::int`;
  if (!carrier) return null;

  // Resolve the frozen selection first. A missing proposal or binding leaves a NULL
  // publication, which has no reader. Probe the view once per distinct required publication.
  const [row] = await tx.$queryRaw`
    SELECT c."requestHash", c.receipt FROM "WhatIfConversion" c
    JOIN "ChangeRequest" cr ON cr."projectId" = c."projectId" AND cr.id = c."changeRequestId"
    WHERE c."projectId" = ${pid} AND c."scenarioId" = ${scenarioId} AND c."publicationId" = ${carrier.publicationId}
      AND cr."deletedAt" IS NULL AND cr."clearanceLevel" <= ${level}::int
      AND NOT EXISTS (
        WITH required(id) AS MATERIALIZED (
          SELECT c."publicationId"
          UNION
          SELECT b."publicationId" FROM jsonb_array_elements_text(c.receipt->'proposalIds') selected(id)
          LEFT JOIN "ChangeProposal" p ON p.id = selected.id AND p."projectId" = c."projectId"
            AND p."clearanceLevel" <= ${level}::int
          LEFT JOIN "WhatIfPublishedArtifact" b ON b."projectId" = p."projectId" AND b."proposalId" = p.id
        )
        SELECT 1 FROM required
        LEFT JOIN LATERAL (
          SELECT true AS allowed FROM "WhatIfPublicationReader" r
          WHERE r."publicationId" = required.id AND r."userId" = ${actor} AND r.level = ${level}::int
          LIMIT 1
        ) reader ON true
        WHERE reader.allowed IS NULL
      )`;
  return row;
}

export async function convertScenario(tx, pid, scenario, a, req, scenarioGate) {
  const input = parse(req.body);
  canConvert(scenario, a);
  const requestHash = impactHash(input);
  const old = await readReceipt(tx, pid, scenario.id, a);
  if (old) {
    if (old.requestHash !== requestHash) throw bad('Senaryo zaten dönüştürüldü.', 409, 'ALREADY_CONVERTED');
    return { status: 200, body: old.receipt };
  }
  if (scenario.status === 'converted') throw bad('Senaryo bulunamadı.', 404, 'WHAT_IF_NOT_FOUND');
  if (scenario.status === 'discarded') throw bad('Senaryo kapalı.', 409, 'SCENARIO_CLOSED');
  if (scenario.version !== req.body.expectedVersion)
    throw bad('Sürüm değişti.', 409, 'VERSION_CONFLICT', { currentVersion: scenario.version });
  const { record, touched, deleted } = await conversionSources(tx, pid, scenario, a, input.analysisId, scenarioGate);
  const terminal = terminalEdits(scenario.operations);
  const selected = [];
  for (const id of input.proposalOperationIds) {
    const op = scenario.operations.find((x) => x.operationId === id);
    if (
      !op?.target?.entityId ||
      deleted.has(identity(op.target)) ||
      !['edit', 'clause_change'].includes(op.kind) ||
      terminal.get(key(op)) !== id
    )
      throw selection();
    const kind = op.target.entityType;
    const current = await currentField(tx, pid, kind, op.target.entityId, op.field, a);
    if (impactHash(current.value ?? null) === impactHash(op.proposedValue ?? null))
      throw bad('Önerilen değer güncel değerle aynı.', 400, 'NO_CHANGE');
    const item = await loadItem(tx, pid, kind, op.target.entityId);
    const refs = [{ kind, id: item.entityId }];
    if (['body', 'description'].includes(op.field))
      refs.push(...(await richSources(tx, pid, [current.value, op.proposedValue])));
    selected.push({ op, item, refs });
  }
  const publicationId = await analysisPublication(
    tx,
    pid,
    scenario.id,
    record.id,
    scenario.operations.map((op) => op.operationId),
  );
  const cr = await createDraftChangeRequestTx(
    tx,
    req,
    pid,
    { title: input.title, description: input.description, targets: [...touched.values()] },
    {
      auditContext: {
        redactSourceMetadata: true,
        bind: async (db, { changeRequestId, eventId, auditId }) => {
          await bindPublished(db, pid, publicationId, 'changeRequestId', changeRequestId);
          await bindPublished(db, pid, publicationId, 'eventId', eventId);
          await bindPublished(db, pid, publicationId, 'auditId', auditId);
          const targets = await db.changeRequestTarget.findMany({
            where: { changeRequestId, projectId: pid },
            select: { id: true },
          });
          for (const t of targets) await bindPublished(db, pid, publicationId, 'targetId', t.id);
        },
      },
    },
  );
  const targets = await tx.changeRequestTarget.findMany({
    where: { projectId: pid, changeRequestId: cr.id },
    select: { id: true, entityType: true, entityId: true },
  });
  if (targets.length !== touched.size) throw stale();
  const targetIds = new Map(targets.map((t) => [identity(t), t.id]));
  const proposalIds = [],
    positions = new Map();
  for (const { op, item, refs } of selected.sort(
    (l, r) => scenario.operations.indexOf(l.op) - scenario.operations.indexOf(r.op),
  )) {
    const published = await proposalPublication(tx, pid, scenario.id, op.operationId, refs);
    const p = await createProposalTx(
      tx,
      req,
      pid,
      item,
      { field: op.field, proposedValue: op.proposedValue, baseVersion: op.target.baseVersion },
      { publicationId: published },
    );
    const t = targetIds.get(identity(op.target)),
      position = positions.get(t) ?? 0;
    await tx.$executeRaw`INSERT INTO "WhatIfTargetProposal" ("targetId","proposalId",position) VALUES(${t},${p.id},${position})`;
    if (!position) await tx.changeRequestTarget.update({ where: { id: t }, data: { proposalId: p.id } });
    positions.set(t, position + 1);
    proposalIds.push(p.id);
  }
  const data = impactProjection(record.data);
  const [floor] =
    await tx.$queryRaw`SELECT max("clearanceLevel") AS level FROM "WhatIfPublicationRef" WHERE "publicationId"=${publicationId}`;
  await saveImpactSnapshotTx(
    tx,
    pid,
    { ...cr, projectId: pid },
    data,
    a.actor,
    await authorNameOf(req, tx),
    floor.level,
  );
  const receipt = {
    changeRequest: { id: cr.id, code: cr.code, status: 'draft' },
    impactSeq: 1,
    proposalIds,
    version: scenario.version + 1,
  };
  await tx.$executeRaw`INSERT INTO "WhatIfConversion" ("projectId","scenarioId","analysisId","publicationId","changeRequestId","requestHash",receipt) VALUES(${pid},${scenario.id},${record.id},${publicationId},${cr.id},${requestHash},${JSON.stringify(receipt)}::jsonb)`;
  await tx.$executeRaw`UPDATE "WhatIfScenario" SET status='converted',version=version+1,"updatedAt"=now() WHERE "projectId"=${pid} AND id=${scenario.id}`;
  await tx.$executeRaw`INSERT INTO "WhatIfEvent" (id,"projectId","scenarioId","actorId",action) VALUES(${randomUUID()},${pid},${scenario.id},${a.actor},'WHAT_IF_CONVERT')`;
  return { status: 201, body: receipt };
}
