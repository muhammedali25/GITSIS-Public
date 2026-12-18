import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { activeProjectSql } from './activeProjects.js';

const S = Prisma.sql;
const DB_NOW = S`timezone('UTC', clock_timestamp())::timestamp(3)`;
export const JOB_LEASE_MS = 60_000;
export const JOB_KINDS = Object.freeze(['quality', 'auditPackage', 'qualityCandidates']);
const retryCodes = new Set(['P1001', 'P1002', 'P1017', 'P2024', 'P2034', 'EIO', 'ETIMEDOUT', 'ECONNRESET']);
const retrySqlStates = new Set(['40001', '40P01', '53300', '57P01', '57P02', '57P03']);

export const jobLeaseLost = () => Object.assign(new Error('İş sahipliği sona erdi.'), { code: 'JOB_LEASE_LOST' });
export const jobCancelled = () => Object.assign(new Error('İş iptal edildi.'), { code: 'JOB_CANCELLED' });
export const jobAccessLost = () => Object.assign(new Error('İş kapsamı değişti.'), { code: 'JOB_ACCESS_LOST' });
export const jobTerminal = (job) => ['done', 'failed', 'cancelled'].includes(job?.state);

export function retryableProjectJob(error) {
  return retryCodes.has(error?.code) || (error?.code === 'P2010' && retrySqlStates.has(error.meta?.code));
}

/** Only validated scope selectors and a permission ceiling belong in the persisted request. */
export async function enqueueProjectJob(
  tx,
  { id = randomUUID(), kind, projectId, actorId, sourceId = null, selectors, access, maxAttempts = 3 },
) {
  const dedupeKey = kind === 'qualityCandidates' ? actorId : '';
  const [row] = await tx.$queryRaw`
    INSERT INTO "ProjectBackgroundJob"
      (id, kind, "projectId", "actorId", "sourceId", "dedupeKey", selectors, access, "maxAttempts",
       "availableAt", "createdAt", "updatedAt")
    VALUES (${id}, ${kind}, ${projectId}, ${actorId}, ${sourceId}, ${dedupeKey},
            ${JSON.stringify(selectors)}::jsonb, ${JSON.stringify(access)}::jsonb, ${maxAttempts},
            ${DB_NOW}, ${DB_NOW}, ${DB_NOW})
    ON CONFLICT DO NOTHING RETURNING *`;
  return row ?? null;
}

export async function loadProjectJob(db, projectId, kind, id) {
  const [row] = await db.$queryRaw`SELECT * FROM "ProjectBackgroundJob"
    WHERE id = ${id} AND "projectId" = ${projectId} AND kind = ${kind}`;
  return row ?? null;
}

export async function activeProjectJob(db, projectId, kind, actorId) {
  const key = kind === 'qualityCandidates' ? actorId : '';
  const [row] = await db.$queryRaw`SELECT * FROM "ProjectBackgroundJob" WHERE
    "projectId" = ${projectId} AND kind = ${kind} AND "dedupeKey" = ${key}
    AND state IN ('queued', 'retry', 'running')`;
  return row ?? null;
}

/**
 * A fresh opaque token fences every attempt, including terminal cleanup for exhausted work.
 * Jobs of an archived (read-only) project are not claimed: they wait and run after unarchiving.
 */
export async function claimProjectJob(db, kinds, { leaseMs = JOB_LEASE_MS, id = null } = {}) {
  const token = randomUUID();
  const [row] = await db.$queryRaw`
    WITH claimable AS (
      SELECT id, "cancelRequestedAt" IS NOT NULL AS cancelled, attempt >= "maxAttempts" AS exhausted
      FROM "ProjectBackgroundJob"
      WHERE kind = ANY(${kinds}::text[]) AND (${id}::text IS NULL OR id = ${id})
        AND ${activeProjectSql('"ProjectBackgroundJob"."projectId"')}
        AND ((state IN ('queued', 'retry') AND "availableAt" <= ${DB_NOW})
          OR (state = 'running' AND "leaseUntil" <= ${DB_NOW}))
      ORDER BY "availableAt", "createdAt", id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE "ProjectBackgroundJob" j SET state = 'running', "leaseToken" = ${token},
      "leaseUntil" = ${DB_NOW} + ${leaseMs}::bigint * interval '1 millisecond',
      attempt = CASE WHEN c.cancelled OR c.exhausted THEN j.attempt ELSE j.attempt + 1 END,
      "startedAt" = COALESCE(j."startedAt", ${DB_NOW}), "updatedAt" = ${DB_NOW}
    FROM claimable c WHERE j.id = c.id RETURNING j.*, c.cancelled, c.exhausted`;
  return row ?? null;
}

/** Mark cancellation after authorizing the exact job. The worker owns terminal effects. */
export async function requestProjectJobCancel(tx, job) {
  const [row] = await tx.$queryRaw`
    UPDATE "ProjectBackgroundJob" SET "cancelRequestedAt" = COALESCE("cancelRequestedAt", ${DB_NOW}),
      "availableAt" = LEAST("availableAt", ${DB_NOW}), "updatedAt" = ${DB_NOW}
    WHERE id = ${job.id} AND "projectId" = ${job.projectId} AND kind = ${job.kind}
      AND state IN ('queued', 'retry', 'running') RETURNING *`;
  return row ?? loadProjectJob(tx, job.projectId, job.kind, job.id);
}

function currentClaim(job) {
  return S`id = ${job.id} AND "projectId" = ${job.projectId} AND kind = ${job.kind}
    AND state = 'running' AND "leaseToken" = ${job.leaseToken}`;
}

async function checkedClaim(tx, job, { allowCancel = false, lock = false } = {}) {
  if (lock) {
    const [holder] = await tx.$queryRaw`SELECT id FROM "ProjectBackgroundJob" WHERE ${currentClaim(job)} FOR UPDATE`;
    if (!holder) throw jobLeaseLost();
  }
  // Check the clock after taking the row lock. A query can wait on another transaction until the lease expires.
  const [row] = await tx.$queryRaw`SELECT * FROM "ProjectBackgroundJob"
    WHERE ${currentClaim(job)} AND "leaseUntil" > ${DB_NOW}`;
  if (!row) throw jobLeaseLost();
  if (row.cancelRequestedAt && !allowCancel) throw jobCancelled();
  return row;
}

export async function renewProjectJobLease(db, job, { leaseMs = JOB_LEASE_MS } = {}) {
  return db.$transaction(async (tx) => {
    await checkedClaim(tx, job, { lock: true });
    const [row] = await tx.$queryRaw`UPDATE "ProjectBackgroundJob"
      SET "leaseUntil" = ${DB_NOW} + ${leaseMs}::bigint * interval '1 millisecond', "updatedAt" = ${DB_NOW}
      WHERE ${currentClaim(job)} AND "leaseUntil" > ${DB_NOW} RETURNING "leaseUntil"`;
    if (!row) throw jobLeaseLost();
    return row.leaseUntil;
  });
}

/** Work, optional checkpoint, and the final expiry check share the caller's transaction. */
export async function checkpointProjectJob(tx, job, effect) {
  const row = await checkedClaim(tx, job, { lock: true });
  const { progress, value } = (await effect(row)) ?? {};
  if (progress !== undefined) {
    const changed = await tx.$executeRaw`UPDATE "ProjectBackgroundJob"
      SET progress = ${JSON.stringify(progress)}::jsonb, "updatedAt" = ${DB_NOW}
      WHERE ${currentClaim(job)} AND "leaseUntil" > ${DB_NOW}`;
    if (changed !== 1) throw jobLeaseLost();
  } else {
    await checkedClaim(tx, job);
  }
  return value;
}

/** Final (or retry) state and domain effects commit together, including cleanup on terminal failure. */
export async function settleProjectJob(tx, job, outcome, effect) {
  const row = await checkedClaim(tx, job, { lock: true, allowCancel: outcome.state !== 'done' });
  const state = row.cancelRequestedAt && outcome.state !== 'done' ? 'cancelled' : outcome.state;
  const errorCode = state === 'cancelled' ? 'JOB_CANCELLED' : (outcome.errorCode ?? null);
  const output = await effect?.(row, state, errorCode);
  const progress = outcome.progress ?? row.progress;
  const [updated] = await tx.$queryRaw`UPDATE "ProjectBackgroundJob"
    SET state = ${state}, "leaseToken" = NULL, "leaseUntil" = NULL, "errorCode" = ${errorCode},
      progress = ${JSON.stringify(progress)}::jsonb, result = ${JSON.stringify(outcome.result ?? output ?? null)}::jsonb,
      "availableAt" = ${DB_NOW} + ${outcome.delayMs ?? 0}::bigint * interval '1 millisecond',
      "finishedAt" = CASE WHEN ${state} = 'retry' THEN NULL ELSE ${DB_NOW} END, "updatedAt" = ${DB_NOW}
    WHERE ${currentClaim(job)} AND "leaseUntil" > ${DB_NOW} RETURNING *`;
  if (!updated) throw jobLeaseLost();
  return updated;
}
