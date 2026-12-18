import { Prisma } from '@prisma/client';
import { jobAccessLost } from './projectJobQueue.js';

const S = Prisma.sql;
export const QUALITY_PLAN_LIMIT = 50_000;
export const QUALITY_BATCH = 500;

export function qualitySourceQuery(projectId, actor, { documentId, items }, { kind, withBytes = false } = {}) {
  const branch = (entityType, table, placementField) => {
    const types = actor.access[entityType].map(([type]) => type);
    const ids = items?.filter((row) => row.entityType === entityType).map(({ id }) => id);
    return S`
      SELECT ${entityType}::text AS "entityType", i.id, i.version, i.type, i."clearanceLevel"
        ${withBytes ? S`, octet_length(i.description) AS "descriptionBytes"` : Prisma.empty}
      FROM ${table} i
      WHERE i."projectId" = ${projectId} AND i."deletedAt" IS NULL
        AND i."clearanceLevel" <= ${actor.level} AND i.type = ANY(${types}::text[])
        ${ids ? S`AND i.id = ANY(${ids}::text[])` : Prisma.empty}
        ${
          documentId
            ? S`AND EXISTS (
          SELECT 1 FROM "DocumentNode" n
          JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
          WHERE n."projectId" = i."projectId" AND n."documentId" = ${documentId}
            AND n.${placementField} = i.id AND n."clearanceLevel" <= ${actor.level}
            AND d."clearanceLevel" <= ${actor.level}
        )`
            : Prisma.empty
        }`;
  };
  const requirement = branch('requirement', S`"Requirement"`, S`"requirementId"`);
  const testcase = branch('testcase', S`"TestCase"`, S`"testCaseId"`);
  return kind === 'requirement' ? requirement : S`${requirement} UNION ALL ${testcase}`;
}

export async function qualityPlanSources(db, projectId, actor, selectors, options) {
  return db.$queryRaw`${qualitySourceQuery(projectId, actor, selectors, options)} ORDER BY "entityType", id
    LIMIT ${QUALITY_PLAN_LIMIT + 1}`;
}

export async function assertQualityJobDocument(db, projectId, actor, id) {
  if (id == null) return;
  const [row] = await db.$queryRaw`SELECT id FROM "Document" WHERE "projectId" = ${projectId}
    AND id = ${id} AND "clearanceLevel" <= ${actor.level}`;
  if (!row) throw jobAccessLost();
}

export async function writeQualityPlan(tx, job, items) {
  if (items.length > QUALITY_PLAN_LIMIT)
    throw Object.assign(new Error('Kalite taraması öğe sınırını aştı.'), { code: 'QUALITY_JOB_LIMIT' });
  if (!items.length) return;
  const refs = items.map(({ entityType, id, version }, index) => ({ entityType, id, version, seq: index + 1 }));
  await tx.$executeRaw`INSERT INTO "ProjectBackgroundJobItem" ("jobId", seq, "entityType", "entityId", version)
    SELECT ${job.id}, r.seq, r."entityType", r.id, r.version
    FROM jsonb_to_recordset(${JSON.stringify(refs)}::jsonb) r("entityType" text, id text, version int, seq int)`;
}

export function qualityBatch(db, job, done) {
  return db.$queryRaw`SELECT i."entityType", i."entityId" AS id, i.version, i.seq
    FROM "ProjectBackgroundJobItem" i WHERE i."jobId" = ${job.id} AND i.seq > ${done}
    ORDER BY i.seq LIMIT ${QUALITY_BATCH}`;
}

export async function qualityJobScopeVisible(db, job, actor) {
  await assertQualityJobDocument(db, job.projectId, actor, job.selectors.documentId);
  if (job.progress.initialized) {
    const [row] = await db.$queryRaw`WITH readable AS NOT MATERIALIZED
        (${qualitySourceQuery(job.projectId, actor, job.selectors)})
      SELECT count(*)::int AS total FROM "ProjectBackgroundJobItem" i
      JOIN readable r ON r."entityType" = i."entityType" AND r.id = i."entityId"
      WHERE i."jobId" = ${job.id}`;
    return row.total === job.progress.total;
  }
  if (!job.selectors.items) return true;
  return (await qualityPlanSources(db, job.projectId, actor, job.selectors)).length === job.selectors.items.length;
}

export async function readStableQualityRequirements(db, job, actor) {
  return db.$queryRaw`WITH readable AS NOT MATERIALIZED
      (${qualitySourceQuery(job.projectId, actor, job.selectors, { kind: 'requirement' })})
    SELECT r.id, r.version, r.type, r."clearanceLevel" FROM readable r
    JOIN "ProjectBackgroundJobItem" i ON i."jobId" = ${job.id} AND i."entityType" = 'requirement' AND i."entityId" = r.id
      AND i.version = r.version ORDER BY i.seq`;
}
