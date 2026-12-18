import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { Prisma } from '@prisma/client';
import { actorOf, assertUuid, audit, bad, perm, prisma, projectTx, reasonOf, wrap } from './chainCommon.js';
import { runExtractTask } from './extractWorker.js';
import { currentClearance, withAccessScope } from './access.js';
import {
  checkpointProjectJob,
  enqueueProjectJob,
  jobAccessLost,
  loadProjectJob,
  activeProjectJob,
  settleProjectJob,
} from './projectJobQueue.js';
import { projectJobActor, rehydrateProjectJobActor, withProjectJobActor } from './projectJobActor.js';
import { startProjectJobWorker } from './projectJobWorker.js';
import {
  canDecideFinding,
  candidateAccess,
  candidateRef,
  candidateSnapshot,
  candidateUnavailable,
  visibleCandidateCte,
} from './qualityCandidateAccess.js';

const S = Prisma.sql;
const MAX_RUNNING = 8;
const statuses = new Set(['all', 'open', 'waived', 'stale']);
const findingUnavailable = () => bad('Kalite adayı bulunamadı.', 404, 'QUALITY_CANDIDATE_NOT_FOUND');
const stale = () => bad('Kapsam değişti. Adayları yeniden tarayın.', 409, 'QUALITY_CANDIDATE_STALE');
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const orderedSnapshot = (fn) =>
  prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });

function documentScope({ scope, documentId }) {
  if (scope === 'project' && documentId == null) return null;
  if (scope === 'document' && documentId != null) return assertUuid(documentId, 'documentId');
  throw bad('Proje veya belge kapsamı seçin.', 400, 'QUALITY_CANDIDATE_SCOPE');
}

function documentQuery(value) {
  return value === undefined ? null : assertUuid(value, 'documentId');
}

function numbered(value, fallback, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d{1,8}$/.test(value) || Number(value) > max)
    throw bad('Geçersiz sayfa aralığı.', 400, 'INVALID_PAGINATION');
  return Number(value);
}

function jobDto(job) {
  const partialReasons = job.result?.partialReasons ?? [];
  const state = job.state === 'retry' ? 'queued' : job.state === 'cancelled' ? 'failed' : job.state;
  return {
    id: job.id,
    state,
    documentId: job.selectors.documentId,
    ...(state === 'done' ? { partial: partialReasons.length > 0, partialReasons } : {}),
    ...(state === 'failed' ? { errorCode: job.errorCode } : {}),
  };
}

function frozenEndpoint(scope, row) {
  const placement = row.entityType === 'documentNode' || (scope.documentId && row.inScope);
  return {
    kind: row.entityType,
    id: row.id,
    version: row.version,
    type: row.type,
    component: row.entityType === 'requirement' ? scope.componentOf(row.type) : null,
    placementId: placement ? row.placementId : null,
    docId: placement ? row.documentId : null,
    clearance: Math.max(row.clearanceLevel, placement ? row.placementClearance : 1),
  };
}

function pendingFindings(scope, snapshot, result) {
  const sources = new Map(snapshot.items.map((row) => [candidateRef(row), row]));
  const edges = new Map();
  // The snapshot is ordered by descending label within each directed pair.
  for (const edge of snapshot.edges) {
    const key = JSON.stringify([edge.parentId, edge.childId]);
    if (!edges.has(key)) edges.set(key, edge);
  }
  return [...result.contradictions, ...result.gaps].map((candidate) => {
    const source = sources.get(candidateRef(candidate.a));
    const other = candidate.b ? sources.get(candidateRef(candidate.b)) : null;
    const a = frozenEndpoint(scope, source);
    const b = other ? frozenEndpoint(scope, other) : null;
    const edge = candidate.rule === 'lowOverlap' ? edges.get(JSON.stringify([a.id, b.id])) : null;
    const privateGap = candidate.rule === 'unaddressedTopic';
    return {
      id: randomUUID(),
      key: hash([
        candidate.key,
        a.type,
        a.component,
        a.placementId,
        a.docId,
        b?.type,
        b?.component,
        b?.placementId,
        b?.docId,
        edge?.id,
      ]),
      rule: candidate.rule,
      a,
      b,
      edgeId: edge?.id ?? null,
      clearance: Math.max(a.clearance, b?.clearance ?? 1, edge?.clearanceLevel ?? 1),
      evidence: candidate.evidence,
      ownerKey: privateGap ? scope.ownerKey : '',
      coverageHash: privateGap ? snapshot.coverageHash : null,
    };
  });
}

async function storeFindings(tx, scope, snapshot, result) {
  const values = pendingFindings(scope, snapshot, result);
  if (!values.length) return;
  // Existing findings stay addressable for waiver continuity. A partial pass never removes an unvisited finding.
  await tx.$executeRaw`INSERT INTO "QualityCandidateFinding" (
      id, "projectId", "scopeKey", "documentId", "ownerKey", key, rule, "settingsHash", "coverageHash",
      "aKind", "aId", "aVersion", "aType", "aComponent", "aPlacementId", "aDocId",
      "bKind", "bId", "bVersion", "bType", "bComponent", "bPlacementId", "bDocId",
      "edgeId", evidence, "clearanceLevel"
    )
    SELECT v.id, ${scope.projectId}, ${scope.documentId ?? ''}, ${scope.documentId}, v."ownerKey", v.key, v.rule,
      ${scope.settingsHash}, v."coverageHash", v.a->>'kind', v.a->>'id', (v.a->>'version')::int, v.a->>'type',
      v.a->>'component', v.a->>'placementId', v.a->>'docId', v.b->>'kind', v.b->>'id', (v.b->>'version')::int,
      v.b->>'type', v.b->>'component', v.b->>'placementId', v.b->>'docId', v."edgeId", v.evidence, v.clearance
    FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb) AS
      v(id text, key text, rule text, a jsonb, b jsonb, "edgeId" text, clearance int,
        evidence jsonb, "ownerKey" text, "coverageHash" text)
    ON CONFLICT ("projectId", "scopeKey", "ownerKey", key) DO UPDATE SET
      "aVersion" = EXCLUDED."aVersion", "bVersion" = EXCLUDED."bVersion", evidence = EXCLUDED.evidence,
      "settingsHash" = EXCLUDED."settingsHash", "coverageHash" = EXCLUDED."coverageHash",
      "clearanceLevel" = GREATEST("QualityCandidateFinding"."clearanceLevel", EXCLUDED."clearanceLevel"),
      "updatedAt" = CURRENT_TIMESTAMP`;
}

async function scopeForJob(db, job, actor) {
  const scope = await candidateAccess(db, actor.req, job.selectors.documentId);
  if (scope.ownerKey !== job.selectors.ownerKey) throw jobAccessLost();
  return scope;
}

async function getCandidateJob(req, id) {
  const row = await loadProjectJob(prisma, req.params.pid, 'qualityCandidates', id);
  if (!row || row.actorId !== actorOf(req)) throw candidateUnavailable();
  await authorizeCandidateJob(prisma, row, currentClearance() ?? 1);
  return row;
}

async function authorizeCandidateJob(db, job, ceiling) {
  try {
    const actor = await rehydrateProjectJobActor(db, job, { ceiling });
    await scopeForJob(db, job, actor);
  } catch (error) {
    if (error.code === 'JOB_ACCESS_LOST') throw candidateUnavailable();
    throw error;
  }
}

const defaultAnalysis = (snapshot) =>
  runExtractTask('quality-candidates', snapshot, { timeoutMs: 30_000, maxMemoryMb: 256 });

export function qualityCandidateJobHandler({ runAnalysis = defaultAnalysis } = {}) {
  return {
    errorCode: (error) =>
      error?.code === 'EXTRACT_LIMIT'
        ? 'QUALITY_CANDIDATE_LIMIT'
        : error?.code === 'QUALITY_CANDIDATE_STALE'
          ? error.code
          : 'QUALITY_CANDIDATE_SCAN_FAILED',
    run: async (job, signal) => {
      const actor = await rehydrateProjectJobActor(prisma, job);
      return withProjectJobActor(actor, async () => {
        const initial = await projectTx(job.projectId, (tx) =>
          checkpointProjectJob(tx, job, async (row) => {
            const currentActor = await rehydrateProjectJobActor(tx, job, { lock: true });
            const scope = await scopeForJob(tx, job, currentActor);
            const snapshot = await candidateSnapshot(tx, scope, { withText: true });
            if (row.progress.coverageHash && row.progress.coverageHash !== snapshot.coverageHash) throw stale();
            return { progress: { coverageHash: snapshot.coverageHash }, value: snapshot };
          }),
        );
        signal.throwIfAborted();
        const result = await runAnalysis(initial);
        signal.throwIfAborted();
        return projectTx(job.projectId, (tx) =>
          settleProjectJob(tx, job, { state: 'done', result: { partialReasons: result.partialReasons } }, async () => {
            const currentActor = await rehydrateProjectJobActor(tx, job, { lock: true });
            const scope = await scopeForJob(tx, job, currentActor);
            const current = await candidateSnapshot(tx, scope);
            if (current.coverageHash !== initial.coverageHash) throw stale();
            await storeFindings(tx, scope, current, result);
            await audit(tx, job.projectId, {
              entityType: 'project',
              entityId: job.projectId,
              action: 'QUALITY_CONSISTENCY_SCAN',
              actor: job.actorId,
            });
          }),
        );
      });
    },
  };
}

let consistencyWorker;
export function startQualityCandidateJobWorker() {
  consistencyWorker ??= withAccessScope(null, () =>
    startProjectJobWorker(prisma, { qualityCandidates: qualityCandidateJobHandler() }, { concurrency: 1 }),
  );
  return consistencyWorker;
}

const isWaived = S`fresh AND COALESCE(action = 'waive', false)`;
const statusFilter = {
  all: S`true`,
  open: S`fresh AND NOT (${isWaived})`,
  waived: isWaived,
  stale: S`NOT fresh`,
};
const contradiction = S`rule IN ('numeric', 'polarity', 'acronym')`;

function findingsPage(db, scope, coverageHash, { family, status, offset, limit }) {
  const filter = family === 'contradiction' ? contradiction : S`NOT (${contradiction})`;
  return db.$queryRaw`${visibleCandidateCte(scope, coverageHash)}
    , eligible AS MATERIALIZED (SELECT * FROM visible WHERE ${filter} AND ${statusFilter[status]}),
    page AS (SELECT * FROM eligible ORDER BY "updatedAt" DESC, id LIMIT ${limit} OFFSET ${offset})
    SELECT (SELECT count(*)::int FROM eligible) AS total,
      COALESCE(jsonb_agg(to_jsonb(page) ORDER BY "updatedAt" DESC, id), '[]'::jsonb) AS rows FROM page`;
}

function findingDto(scope, row) {
  const { coverageKey: _coverageKey, ...evidence } = row.evidence;
  return {
    id: row.id,
    rule: row.rule,
    a: row.a,
    b: row.b,
    status: !row.fresh ? 'stale' : row.action === 'waive' ? 'waived' : 'open',
    evidence: row.fresh ? evidence : null,
    decision: row.fresh && row.action === 'waive' ? { reason: row.reason, at: row.decisionAt } : null,
    canDecide: row.fresh && canDecideFinding(scope, row),
  };
}

async function changeDecision(tx, req, id, documentId, action) {
  const scope = await candidateAccess(tx, req, documentId);
  const { coverageHash } = await candidateSnapshot(tx, scope);
  const query = visibleCandidateCte(scope, coverageHash);
  const [row] = await tx.$queryRaw`${query} SELECT * FROM visible WHERE id = ${id}`;
  if (!row) throw findingUnavailable();
  if (!canDecideFinding(scope, row)) throw bad('Bu aday için yazma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  if (!row.fresh) throw stale();
  const reason = reasonOf(req);
  if ((row.action === 'waive') !== (action === 'waive')) {
    await tx.$executeRaw`INSERT INTO "QualityCandidateDecision"
      (id, "projectId", "findingId", "settingsHash", "coverageHash", action, reason, "actorId", "clearanceLevel")
      VALUES (${randomUUID()}, ${scope.projectId}, ${id}, ${row.settingsHash}, ${row.coverageHash}, ${action},
        ${reason}, ${scope.actorId}, ${row.clearanceLevel})`;
  }
  const [updated] = await tx.$queryRaw`${query} SELECT * FROM visible WHERE id = ${id}`;
  return findingDto(scope, updated);
}

export function qualityCandidateRouter() {
  const router = express.Router({ mergeParams: true });
  const path = '/quality/consistency';

  router.post(
    `${path}/jobs`,
    perm('read'),
    wrap(async (req, res) => {
      const documentId = documentScope(req.body ?? {});
      const queued = await projectTx(req.params.pid, async (tx) => {
        const actor = await projectJobActor(tx, req.params.pid, actorOf(req), currentClearance() ?? 1, { lock: true });
        const scope = await candidateAccess(tx, req, documentId);
        const existing = await activeProjectJob(tx, scope.projectId, 'qualityCandidates', scope.actorId);
        if (existing?.selectors.ownerKey === scope.ownerKey && existing.selectors.documentId === documentId) {
          try {
            await authorizeCandidateJob(tx, existing, scope.level);
            return existing;
          } catch (error) {
            if (error.status !== 404) throw error;
          }
        }
        const busy = () =>
          bad('Kalite taraması sırası dolu. Biraz sonra yeniden deneyin.', 429, 'QUALITY_CANDIDATE_BUSY');
        if (existing) throw busy();
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('k15-quality-candidate-admission'))`;
        const [active] = await tx.$queryRaw`SELECT count(*)::int AS total FROM "ProjectBackgroundJob"
          WHERE kind = 'qualityCandidates' AND state IN ('queued', 'retry', 'running')`;
        if (active.total >= MAX_RUNNING) throw busy();
        const job = await enqueueProjectJob(tx, {
          kind: 'qualityCandidates',
          projectId: scope.projectId,
          actorId: scope.actorId,
          selectors: { documentId, ownerKey: scope.ownerKey },
          access: actor.access,
        });
        if (!job) throw busy();
        return job;
      });
      res.status(202).json(jobDto(queued));
      startQualityCandidateJobWorker().wake();
    }),
  );

  router.get(
    `${path}/jobs/:jobId`,
    perm('read'),
    wrap(async (req, res) => {
      const job = await getCandidateJob(req, assertUuid(req.params.jobId, 'jobId'));
      res.json(jobDto(job));
    }),
  );

  router.get(
    `${path}/findings`,
    perm('read'),
    wrap(async (req, res) => {
      const documentId = documentQuery(req.query.documentId);
      const family = req.query.family ?? 'contradiction';
      const status = req.query.status ?? 'open';
      if (!['contradiction', 'gap'].includes(family) || !statuses.has(status))
        throw bad('Geçersiz aday süzgeci.', 400, 'QUALITY_CANDIDATE_FILTER');
      const offset = numbered(req.query.offset, 0, 1_000_000);
      const limit = numbered(req.query.limit, 50, 100);
      if (!limit) throw bad('Geçersiz sayfa aralığı.', 400, 'INVALID_PAGINATION');
      const dto = await orderedSnapshot(async (tx) => {
        const scope = await candidateAccess(tx, req, documentId);
        const { coverageHash } = family === 'gap' ? await candidateSnapshot(tx, scope) : { coverageHash: null };
        const [page] = await findingsPage(tx, scope, coverageHash, { family, status, offset, limit });
        return { items: page.rows.map((row) => findingDto(scope, row)), total: page.total, offset, limit };
      });
      res.json(dto);
    }),
  );

  for (const action of ['waive', 'restore']) {
    router.post(
      `${path}/findings/:findingId/${action}`,
      perm('read'),
      wrap(async (req, res) => {
        const id = assertUuid(req.params.findingId, 'findingId');
        const documentId = documentQuery(req.query.documentId);
        const dto = await projectTx(req.params.pid, (tx) => changeDecision(tx, req, id, documentId, action));
        res.json(dto);
      }),
    );
  }
  return router;
}
