import {
  structuralKinds,
  isStructured,
  refsOf,
  richOpRefs,
  parseStructural,
  structuralGraph,
  applyStructuredEdit,
  validateLocalOrder,
  overlayOperation,
  structuralHash,
} from './whatIfStructuralInput.js';
import { outlineSource, isOutlineDelete } from './whatIfOutline.js';
import { simulateStructure } from './whatIfStructure.js';
import { stable } from './docBaselineCapture.js';
import { permits } from './permissions.js';
import { conversionOptions, convertScenario } from './whatIfConvert.js';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { withAccessScope } from './access.js';
import { bad, projectTx, wrap } from './chainCommon.js';
import { setCurrentModel } from './dataModel.js';
import {
  whatIfEditFields,
  supportedField,
  editSource,
  currentScope,
  prepareValue,
  assertOperationRefs,
  identity,
  currentField,
  safeRich,
} from './whatIfFields.js';
import { authorizedRefs, analysisHeaders, captureAnalysis, readAnalysis, compareAnalyses } from './whatIfAnalysis.js';
import { readEffort, updateEffort } from './whatIfEffort.js';
import { whatIfTargets } from './whatIfTargets.js';
import { insertUsedIdentifiers } from './idGen.js';
import { accessFor, requestAfterLock } from './whatIfAccess.js';
import { encodeCursor, nextSeq, pageArgs } from './reviewCommon.js';

const capabilities = {
  operations: { edit: whatIfEditFields, clause_change: { documentNode: ['body'] } },
  customAttributes: true,
  targetScope: 'readableContext',
  analyse: true,
  effortModel: true,
  convert: true,
};
function capabilitiesFor(a) {
  const types = Object.fromEntries(
    ['requirement', 'testcase'].map((k) => [
      k,
      a[k].filter((v) => permits(a.permissions, 'write', a.model.componentKeyOf(k, v))),
    ]),
  );
  return {
    ...capabilities,
    structural: {
      kinds: structuralKinds,
      localEdits: true,
      documentNodeDelete: permits(a.permissions, 'manage_documents'),
      entityTypes: ['requirement', 'testcase'],
      types,
      localFields: { requirement: whatIfEditFields.requirement, testcase: [...whatIfEditFields.testcase, 'steps'] },
      linkTypes: a.model.linkTypes.filter((v) => v.isActive !== false).map((v) => v.key),
    },
  };
}
const invalid = () => bad('Geçersiz senaryo girdisi.', 400, 'INVALID_FIELD');
const notFound = () => bad('Senaryo bulunamadı.', 404, 'WHAT_IF_NOT_FOUND');
const targetNotFound = () => bad('Hedef bulunamadı.', 404, 'WHAT_IF_TARGET_NOT_FOUND');
const denied = () => bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
const conflict = (currentVersion) => bad('Sürüm değişti.', 409, 'VERSION_CONFLICT', { currentVersion });

function fields(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((k) => !keys.includes(k)))
    throw invalid();
}

function valueText(value, min, max) {
  if (typeof value !== 'string') throw invalid();
  const text = value.trim();
  if (text.length < min || text.length > max || text.includes('\0')) throw invalid();
  return text;
}

function positive(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
}

// Even superseded operations guard the scenario. Missing/trashed sources fail closed.
// This predicate applies before the SELECT projects titles, operation values or a page cursor.
function visible(pid, a) {
  return Prisma.sql`s."projectId" = ${pid} AND s."clearanceLevel" <= ${a.level}
    AND (s.visibility = 'project' OR s."ownerId" = ${a.actor} OR ${a.lead})
    AND NOT EXISTS (SELECT 1 FROM "WhatIfOperation" o WHERE o."projectId"=s."projectId" AND o."scenarioId"=s.id AND NOT
      gitsis_what_if_readable(s."projectId",o."entityType",o."entityId",${a.level}::int,${a.requirement}::text[],${a.testcase}::text[]))
    AND NOT EXISTS (SELECT 1 FROM "WhatIfDependency" d WHERE d."projectId"=s."projectId" AND d."scenarioId"=s.id AND NOT (${authorizedRefs(pid, a)}))`;
}

const summary = (pid, a) =>
  Prisma.sql`s.id,s.code,s.name,s.description,s."ownerId",s.visibility,CASE WHEN s.status='analysed' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(${analysisHeaders(pid, a)}) h WHERE (h->>'planVersion')::int=s."planVersion") THEN 'draft' ELSE s.status END AS status,s.version,s."planVersion",s."clearanceLevel",s."createdAt",s."updatedAt"`;

async function load(tx, pid, id, a, requestedPlan = null) {
  const [row] =
    await tx.$queryRaw`SELECT ${summary(pid, a)}, ${analysisHeaders(pid, a)} AS analyses, COALESCE(${requestedPlan}::int,s."planVersion") AS "viewedPlanVersion",
    COALESCE((SELECT jsonb_agg(CASE WHEN o.structure IS NOT NULL THEN jsonb_build_object('operationId',o."operationId",'kind',o.kind,'spec',o.structure) ELSE jsonb_build_object('operationId',o."operationId",'kind',o.kind,'field',o.field,'proposedValue',o."proposedValue",
      'live',CASE WHEN o."entityType"='requirement' THEN (SELECT jsonb_build_object('code',r.text_id,'title',r.title,'version',r.version) FROM "Requirement" r WHERE r."projectId"=s."projectId" AND r.id=o."entityId") WHEN o."entityType"='testcase' THEN (SELECT jsonb_build_object('code',t.text_id,'title',t.title,'version',t.version) FROM "TestCase" t WHERE t."projectId"=s."projectId" AND t.id=o."entityId") ELSE (SELECT jsonb_build_object('code',concat_ws(' ',d.code,n."clauseNo"),'title',COALESCE(n.heading,n."clauseNo",n.kind),'version',n.version,'kind',n.kind) FROM "DocumentNode" n JOIN "Document" d ON d.id=n."documentId" AND d."projectId"=n."projectId" WHERE n."projectId"=s."projectId" AND n.id=o."entityId") END,
      'target',jsonb_build_object('entityType',o."entityType",'entityId',o."entityId",'baseVersion',o."baseVersion")) END ORDER BY o.position)
      FROM "WhatIfOperation" o WHERE o."projectId"=s."projectId" AND o."scenarioId"=s.id AND o."planVersion"=COALESCE(${requestedPlan}::int,s."planVersion")), '[]'::jsonb) AS operations
    FROM "WhatIfScenario" s WHERE s.id=${id} AND COALESCE(${requestedPlan}::int,s."planVersion")<=s."planVersion" AND ${visible(pid, a)}`;
  if (!row) throw notFound();
  const targets = Object.fromEntries(
    row.operations.filter((op) => !op.spec).map((op) => [identity(op.target), op.live]),
  );
  const operations = row.operations.map(({ live: _live, spec, ...op }) =>
    spec
      ? { ...spec, ...op }
      : { ...op, proposedValue: op.field.startsWith('attributes.') ? JSON.parse(op.proposedValue) : op.proposedValue },
  );
  const refs = operations
    .filter(isStructured)
    .flatMap(refsOf)
    .filter((r) => r.entityId);
  for (const entity of ['requirement', 'testcase', 'documentNode']) {
    const ids = [...new Set(refs.filter((r) => r.entityType === entity).map((r) => r.entityId))];
    if (!ids.length) continue;
    const metadata =
      await tx.$queryRaw`SELECT x.id,x.code,x.title,x.version,x.kind FROM (${entity === 'documentNode' ? outlineSource(pid) : editSource(entity, pid)}) x WHERE x.id=ANY(${ids}::text[]) AND ${currentScope(pid, entity, a)}`;
    if (metadata.length !== ids.length) throw notFound();
    for (const { id: entityId, ...value } of metadata) targets[identity({ entityType: entity, entityId })] = value;
  }
  return {
    ...row,
    targets,
    operations,
    allowedActions:
      ['draft', 'analysed'].includes(row.status) && a.write && (row.ownerId === a.actor || a.lead)
        ? ['edit', 'analyse', ...(row.status === 'analysed' ? ['convert'] : []), 'discard']
        : [],
    capabilities: capabilitiesFor(a),
  };
}

function mutation(row, a, expected) {
  if (!a.write || (row.ownerId !== a.actor && !a.lead)) throw denied();
  if (!positive(expected)) throw bad('Senaryo sürümü gerekli.', 400, 'EXPECTED_VERSION_REQUIRED');
  if (row.version !== expected) throw conflict(row.version);
  if (!['draft', 'analysed'].includes(row.status)) throw bad('Senaryo kapalı.', 409, 'SCENARIO_CLOSED');
}

async function event(tx, pid, id, actor, action, reason = null) {
  await tx.$executeRaw`INSERT INTO "WhatIfEvent" (id,"projectId","scenarioId","actorId",action,reason)
    VALUES (${randomUUID()},${pid},${id},${actor},${action},${reason})`;
}

async function create(tx, pid, a, input) {
  if (!a.write) throw denied();
  fields(input, ['name', 'description', 'visibility']);
  const name = valueText(input.name, 1, 250);
  const description = valueText(input.description ?? '', 0, 5000);
  const visibility = input.visibility ?? 'private';
  if (!['private', 'project'].includes(visibility)) throw invalid();
  const id = randomUUID();
  let seq, code, reserved;
  do {
    seq = await nextSeq(tx, pid, 'what-if:scenario');
    code = `SN-${String(seq).padStart(3, '0')}`;
    [reserved] =
      await tx.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId"=${pid} AND kind='whatIfScenario' AND value=${code}`;
  } while (reserved);
  await insertUsedIdentifiers(tx, pid, 'whatIfScenario', [code]);
  await tx.$executeRaw`INSERT INTO "WhatIfScenario" (id,"projectId",seq,code,name,description,visibility,"ownerId")
    VALUES (${id},${pid},${seq},${code},${name},${description},${visibility},${a.actor})`;
  await event(tx, pid, id, a.actor, 'WHAT_IF_CREATE');
  return load(tx, pid, id, a);
}

function parseOperation(input, previous, seen) {
  fields(input, ['operationId', 'kind', 'target', 'field', 'proposedValue']);
  fields(input.target, ['entityType', 'entityId', 'baseVersion']);
  const { entityType, entityId, baseVersion } = input.target;
  if (
    !['requirement', 'testcase', 'documentNode'].includes(entityType) ||
    !(
      (input.kind === 'edit' && supportedField(entityType, input.field)) ||
      (input.kind === 'clause_change' && entityType === 'documentNode' && input.field === 'body')
    )
  )
    throw bad('Bu işlem henüz desteklenmiyor.', 400, 'UNSUPPORTED_OPERATION');
  valueText(entityId, 1, 128);
  if (!positive(baseVersion) || !Object.hasOwn(input, 'proposedValue')) throw invalid();
  const operationId = input.operationId === undefined ? randomUUID() : input.operationId;
  if ((input.operationId !== undefined && !previous.has(operationId)) || seen.has(operationId)) throw invalid();
  seen.add(operationId);
  return {
    operationId,
    kind: input.kind,
    field: input.field,
    proposedValue: input.proposedValue,
    target: { entityType, entityId, baseVersion },
  };
}

async function targetsFor(tx, pid, a, operations) {
  const targets = new Map();
  for (const entity of ['requirement', 'testcase', 'documentNode']) {
    const ids = [...new Set(operations.filter((o) => o.target.entityType === entity).map((o) => o.target.entityId))];
    if (!ids.length) continue;
    const projection =
      entity === 'documentNode'
        ? Prisma.sql`x.heading,${safeRich(pid, Prisma.sql`x.body`, a)} AS body`
        : entity === 'testcase'
          ? Prisma.sql`x.attributes,x.preconditions,x."verificationMethod",${safeRich(pid, Prisma.sql`x.description`, a)} AS description`
          : Prisma.sql`x.attributes,x."plannedVerificationMethod",${safeRich(pid, Prisma.sql`x.description`, a)} AS description`;
    const rows =
      await tx.$queryRaw`SELECT x.id,x.code,x.title,x.type,x.version,x.kind,${projection} FROM (${editSource(entity, pid)}) x WHERE x.id=ANY(${ids}::text[]) AND ${currentScope(pid, entity, a)}`;
    if (rows.length !== ids.length) throw targetNotFound();
    for (const row of rows) targets.set(`${entity}:${row.id}`, row);
  }
  return targets;
}

function sameOperation(a, b) {
  if (isStructured(a) || isStructured(b)) return !!a && stable(a) === stable(b);
  return (
    a &&
    a.operationId === b.operationId &&
    a.kind === b.kind &&
    a.field === b.field &&
    JSON.stringify(a.proposedValue) === JSON.stringify(b.proposedValue) &&
    a.target.entityType === b.target.entityType &&
    a.target.entityId === b.target.entityId &&
    a.target.baseVersion === b.target.baseVersion
  );
}

// Rich-text references are data dependencies too: never put a hidden file/node ID into a shared draft.
async function validateRichRefs(tx, pid, a, groups) {
  const requested = new Map();
  for (const refs of groups)
    for (const [set, kind] of [
      ['itemIds', 'item'],
      ['docIds', 'document'],
      ['nodeIds', 'documentNode'],
      ['fileIds', 'file'],
    ]) {
      for (const id of refs[set]) requested.set(`${kind}:${id}`, { kind, id });
    }
  if (!requested.size) return;
  if (requested.size > 500) throw bad('Çok fazla kaynak başvurusu.', 400, 'INVALID_FIELD');
  const values = [...requested.values()].map(({ kind, id }) => Prisma.sql`(${kind}::text,${id}::text)`);
  const found = await tx.$queryRaw`WITH requested(kind,id) AS (VALUES ${Prisma.join(values)}), typed AS (
      SELECT CASE WHEN kind<>'item' THEN kind WHEN EXISTS (SELECT 1 FROM "Requirement" r WHERE r."projectId"=${pid} AND r.id=requested.id) THEN 'requirement' ELSE 'testcase' END AS kind,id FROM requested)
    SELECT kind,id FROM typed WHERE gitsis_what_if_readable(${pid},kind,id,${a.level}::int,${a.requirement}::text[],${a.testcase}::text[]) ORDER BY kind,id`;
  if (found.length !== requested.size) throw targetNotFound();
}

async function prepareStructure(tx, pid, sid, version, ops, previous, rebased, a) {
  validateLocalOrder(ops);
  const graph = await structuralGraph(tx, pid, ops, a);
  const rows =
    await tx.$queryRaw`SELECT "operationId","structuralHash" FROM "WhatIfOperation" WHERE "projectId"=${pid} AND "scenarioId"=${sid} AND "planVersion"=${version} AND structure IS NOT NULL`;
  const hashes = new Map(rows.map((r) => [r.operationId, r.structuralHash]));
  const sim = simulateStructure(
    graph,
    ops.filter((o) => o.target?.entityType !== 'documentNode').map(overlayOperation),
    { applyEdit: applyStructuredEdit },
  );
  for (const [i, op] of ops.entries()) {
    if (!isStructured(op)) continue;
    if (isOutlineDelete(op)) {
      const outline = graph.outlines.get(op.target.entityId),
        unchanged = sameOperation(previous.get(op.operationId), op) && !rebased.has(op.operationId);
      if (!outline?.root.allowed) throw targetNotFound();
      if (!unchanged) {
        if (outline.root.version !== op.target.baseVersion) throw conflict(outline.root.version);
        hashes.set(op.operationId, outline.hash);
      }
      continue;
    }
    const result = sim.operations.find((r) => r.operationId === op.operationId);
    const unchanged = sameOperation(previous.get(op.operationId), op) && !rebased.has(op.operationId);
    if (
      result?.code === 'DEPENDENCY_BLOCKED' &&
      refsOf(op).some((r) => r.localKey) &&
      !ops.slice(0, i).some((before) => before.localKey || before.parts?.length)
    )
      throw invalid();
    if (!unchanged) {
      for (const r of refsOf(op).filter((v) => v.entityId)) {
        const live = graph.nodes.find((n) => n.entityType === r.entityType && n.entityId === r.entityId);
        if (!live?.readable) throw targetNotFound();
        if (live.version !== r.baseVersion) throw conflict(live.version);
      }
      if (result?.status === 'STALE') throw bad('Kaynak sürümü değişti.', 409, 'VERSION_CONFLICT');
      if (result?.code === 'LINK_UNAVAILABLE') throw targetNotFound();
      if (
        result?.status !== 'READY' &&
        ![
          'TARGET_BLOCKED',
          'LOCKED_PARENT',
          'LOCKED_ENDPOINT',
          'PERMISSION_DENIED',
          'HAS_CHILDREN',
          'TARGET_UNAVAILABLE',
          'DEPENDENCY_BLOCKED',
        ].includes(result?.code)
      )
        throw bad('Yapısal işlem uygulanamıyor.', 400, result?.code ?? 'INVALID_FIELD');
      hashes.set(op.operationId, structuralHash(graph, op));
    }
  }
  return hashes;
}
async function replacePlan(tx, pid, id, a, body) {
  const row = await load(tx, pid, id, a);
  fields(body, ['expectedVersion', 'operations']);
  mutation(row, a, body.expectedVersion);
  if (!Array.isArray(body.operations) || body.operations.length > 100) throw invalid();
  const previous = new Map(row.operations.map((op) => [op.operationId, op]));
  const seen = new Set();
  const rebased = new Set();
  const operations = body.operations.map((input) => {
    if (!isStructured(input)) return parseOperation(input, previous, seen);
    const { rebase, ...spec } = input;
    if (rebase !== undefined && (rebase !== true || !previous.has(spec.operationId))) throw invalid();
    const op = parseStructural(spec, previous, seen, a);
    if (rebase) rebased.add(op.operationId);
    return op;
  });
  if (
    !rebased.size &&
    row.operations.length === operations.length &&
    operations.every((op, i) => sameOperation(row.operations[i], op))
  )
    return row;
  const targets = await targetsFor(
    tx,
    pid,
    a,
    operations.filter((op) => !isStructured(op)),
  );
  const mixed = operations.some(isStructured);
  const structural = mixed
    ? await prepareStructure(tx, pid, id, row.planVersion, operations, previous, rebased, a)
    : new Map();
  const projected = new Map();
  const entries = [];
  const richRefs = [];
  for (const [position, op] of operations.entries()) {
    if (isStructured(op)) {
      const { kind, operationId, ...spec } = op;
      richRefs.push(richOpRefs(op));
      entries.push(
        Prisma.sql`(${randomUUID()},${pid},${id},${row.planVersion + 1},${position},${operationId},${kind},'','',1,'structure','','','',${JSON.stringify(spec)}::jsonb,${structural.get(operationId)})`,
      );
      continue;
    }
    const { entityType, entityId, baseVersion } = op.target;
    const target = targets.get(identity(op.target));
    if (op.kind === 'clause_change' && target.kind !== 'clause') throw invalid();
    const value = prepareValue(op, target);
    const key = `${identity(op.target)}:${op.field}`;
    const unchanged = sameOperation(previous.get(op.operationId), op);
    if (!unchanged) assertOperationRefs(op, target, value.stored);
    if (!unchanged && value.base === undefined) throw targetNotFound();
    if (!unchanged && target.version !== baseVersion) throw conflict(target.version);
    if ((!unchanged || projected.has(key)) && value.stored === (projected.get(key) ?? value.base))
      throw bad('Önerilen değer önceki değerle aynı.', 400, 'NO_CHANGE');
    projected.set(key, value.stored);
    if (value.refs) richRefs.push(value.refs);
    entries.push(
      Prisma.sql`(${randomUUID()},${pid},${id},${row.planVersion + 1},${position},${op.operationId},${op.kind},${entityType},${entityId},${baseVersion},${op.field},${value.stored},${target.type ?? ''},${target.type ? a.model.componentKeyOf(entityType, target.type) : ''},NULL::jsonb,NULL)`,
    );
  }
  await validateRichRefs(tx, pid, a, richRefs);
  for (const entry of entries)
    await tx.$executeRaw`INSERT INTO "WhatIfOperation" (id,"projectId","scenarioId","planVersion",position,"operationId",kind,"entityType","entityId","baseVersion",field,"proposedValue","sourceType","sourceComponent",structure,"structuralHash") VALUES ${entry}`;
  await tx.$executeRaw`UPDATE "WhatIfScenario" SET status='draft',version=version+1,"planVersion"="planVersion"+1,"updatedAt"=now() WHERE id=${id} AND "projectId"=${pid}`;
  return load(tx, pid, id, a);
}

export function whatIfRouter() {
  const r = Router({ mergeParams: true });
  const route = (handler, status = 200, isolationLevel = undefined) =>
    wrap(async (req, res) => {
      const { pid, id } = req.params;
      const result = await projectTx(
        pid,
        async (tx) => {
          // Recursive visibility predicates run many small indexed probes per request.
          await tx.$executeRaw`SET LOCAL jit=off`;
          const fresh = await requestAfterLock(tx, req, pid);
          return withAccessScope(fresh.auth.clearanceLevel, async () => {
            const access = await accessFor(tx, fresh, pid);
            setCurrentModel(access.model);
            return handler(tx, pid, id, access, fresh);
          });
        },
        isolationLevel,
      ).catch((error) => {
        if (error?.meta?.code === '40001' || error?.code === 'P2034')
          throw bad('Kaynak kapsamı değişti. Yenileyin.', 409, 'SOURCE_SCOPE_CHANGED');
        throw error;
      });
      if (status === null) res.status(result.status).json(result.body);
      else res.status(status).json(result);
    });
  r.get(
    '/what-if-effort-model',
    route((tx, pid) => readEffort(tx, pid)),
  );
  r.put(
    '/what-if-effort-model',
    route((tx, pid, _sid, a, req) => updateEffort(tx, pid, a, req.body)),
  );
  r.get(
    '/what-if-targets/:entity/:targetId',
    route(async (tx, pid, _sid, a, req) => {
      const { entity, targetId } = req.params;
      if (req.query.field !== undefined) return currentField(tx, pid, entity, targetId, req.query.field, a);
      if (!['requirement', 'testcase', 'documentNode'].includes(entity)) throw targetNotFound();
      const [r] =
        await tx.$queryRaw`SELECT x.id,x.version,x.code,x.title,x.kind FROM (${entity === 'documentNode' ? outlineSource(pid) : editSource(entity, pid)}) x WHERE x.id=${targetId} AND ${currentScope(pid, entity, a)}`;
      if (!r) throw targetNotFound();
      return { ...r, entityType: entity };
    }),
  );
  r.get(
    '/what-if-targets',
    route((tx, pid, _id, a, req) => whatIfTargets(tx, pid, a, req.query)),
  );
  r.get(
    '/what-if',
    route(async (tx, pid, _id, a, req) => {
      const { limit, cursor } = pageArgs(req.query);
      let after = Prisma.empty;
      if (cursor) {
        const date = new Date(cursor[0]);
        if (!Number.isFinite(date.getTime()) || typeof cursor[1] !== 'string')
          throw bad('Geçersiz imleç.', 400, 'INVALID_PAGINATION');
        after = Prisma.sql`AND (s."createdAt",s.id) < (${date},${cursor[1]})`;
      }
      const rows =
        await tx.$queryRaw`SELECT ${summary(pid, a)} FROM "WhatIfScenario" s WHERE ${visible(pid, a)} ${after} ORDER BY s."createdAt" DESC,s.id DESC LIMIT ${limit + 1}`;
      const more = rows.length > limit;
      const data = rows.slice(0, limit);
      return {
        data,
        nextCursor: more ? encodeCursor(data.at(-1).createdAt, data.at(-1).id) : null,
        capabilities: capabilitiesFor(a),
      };
    }),
  );
  r.post(
    '/what-if',
    route((tx, pid, _id, a, req) => create(tx, pid, a, req.body), 201),
  );
  r.get(
    '/what-if/:id',
    route((tx, pid, id, a, req) => {
      const plan = req.query.planVersion === undefined ? null : Number(req.query.planVersion);
      if (plan !== null && !positive(plan)) throw invalid();
      return load(tx, pid, id, a, plan);
    }),
  );
  r.put(
    '/what-if/:id/operations',
    route((tx, pid, id, a, req) => replacePlan(tx, pid, id, a, req.body), 200, 'RepeatableRead'),
  );
  r.post(
    '/what-if/:id/analyse',
    route(
      async (tx, pid, id, a, req) => {
        const scenario = await load(tx, pid, id, a);
        fields(req.body, ['expectedVersion']);
        mutation(scenario, a, req.body.expectedVersion);
        return captureAnalysis(tx, pid, scenario, a, req, visible(pid, a));
      },
      201,
      'RepeatableRead',
    ),
  );
  r.get(
    '/what-if/:id/analyses/:analysisId',
    route((tx, pid, id, a, req) => readAnalysis(tx, pid, id, req.params.analysisId, a, visible(pid, a))),
  );
  r.get(
    '/what-if/:id/analyses/:analysisId/diff',
    route(
      async (tx, pid, id, a, req) => {
        const otherId = valueText(req.query.otherScenarioId, 1, 128),
          otherAnalysis = valueText(req.query.otherAnalysisId, 1, 128);
        const gate = visible(pid, a);
        const left = await readAnalysis(tx, pid, id, req.params.analysisId, a, gate);
        const right = await readAnalysis(tx, pid, otherId, otherAnalysis, a, gate);
        return compareAnalyses(left, right);
      },
      200,
      'RepeatableRead',
    ),
  );
  r.get(
    '/what-if/:id/conversion-options',
    route(
      async (tx, pid, id, a, req) =>
        conversionOptions(tx, pid, await load(tx, pid, id, a), a, req.query.analysisId, visible(pid, a)),
      200,
      'RepeatableRead',
    ),
  );
  r.post(
    '/what-if/:id/convert',
    route(
      async (tx, pid, id, a, req) => {
        const scenario = await load(tx, pid, id, a);
        return convertScenario(tx, pid, scenario, a, req, visible(pid, a));
      },
      null,
      'RepeatableRead',
    ),
  );
  r.post(
    '/what-if/:id/discard',
    route(async (tx, pid, id, a, req) => {
      const row = await load(tx, pid, id, a);
      fields(req.body, ['expectedVersion', 'reason']);
      mutation(row, a, req.body.expectedVersion);
      const reason = valueText(req.body.reason, 3, 2000);
      await tx.$executeRaw`UPDATE "WhatIfScenario" SET status='discarded',version=version+1,"updatedAt"=now() WHERE "projectId"=${pid} AND id=${id}`;
      await event(tx, pid, id, a.actor, 'WHAT_IF_DISCARD', reason);
      return load(tx, pid, id, a);
    }),
  );
  return r;
}
