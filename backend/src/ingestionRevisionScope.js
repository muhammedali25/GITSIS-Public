import { Prisma } from '@prisma/client';
import { currentClearance } from './access.js';
import { bad } from './chainCommon.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { withDocxWriteScope } from './docxWriteScope.js';

export const missingRevision = () => bad('Madde cikarma onerisi bulunamadi.', 404, 'INGESTION_NOT_FOUND');

export function withIngestionReader(tx, req, pid, run) {
  return withDocxWriteScope(tx, req, pid, async (scoped) => {
    const perms = await userPermissions(tx, scoped);
    if (!permits(perms, 'ingest_document')) throw bad('Madde çıkarma yetkisi gerekir.', 403, 'PERMISSION_DENIED');
    return run(scoped);
  });
}

async function readGrants(tx, req) {
  const perms = await userPermissions(tx, req);
  return {
    level: currentClearance() ?? 1,
    canRead: permits(perms, 'read'),
    types: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
    components: permits(perms, 'read') ? (perms.read.components ?? []) : [],
  };
}

export async function guardedIngestions(
  tx,
  req,
  pid,
  { id, sourceDocumentId, status, limit = 1, headers = false } = {},
) {
  const { level, types, testTypes, components, canRead } = await readGrants(tx, req);
  const projection = headers
    ? Prisma.sql`
    p.id,p."projectId",p.status,p."sourceDocumentId",p."sourceFileName",p."previousDocumentId",p."targetDocumentId",
    p."textSource",p."captureRuleSetId",p."captureRuleSetVersion",p.summary-'_revisionReadScope'-'_docxSourceDigest'-'_revisionDiscardReason'-'_targetDigest' AS summary,
    p.version,p."clearanceLevel",p."createdBy",p."createdAt",p."updatedAt",p."committedAt"`
    : Prisma.sql`p.*`;
  return tx.$queryRaw`SELECT ${projection} FROM "IngestionProposal" p
    WHERE p."projectId"=${pid} AND (p."previousDocumentId" IS NULL OR ${canRead}) AND gitsis_ingestion_revision_visible(p,${level}::int,${types}::text[],${components}::text[])
    AND (p.summary->>'testRevision' IS DISTINCT FROM 'true' OR (
      jsonb_typeof(p.summary->'_revisionReadScope'->'tests')='array'
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(p.summary->'_revisionReadScope'->'tests') captured(v)
        LEFT JOIN "DocumentNode" n ON n.id=v->>0 AND n."projectId"=p."projectId"
          AND n."documentId"=p."previousDocumentId" AND n.kind='testItem' AND n."testCaseId"=v->>1
        LEFT JOIN "TestCase" t ON t.id=n."testCaseId" AND t."projectId"=p."projectId" AND t."deletedAt" IS NULL
        WHERE t.id IS NULL OR n."clearanceLevel">${level} OR t."clearanceLevel">${level}
          OR NOT COALESCE(t.type=ANY(${testTypes}::text[]) AND v->>2=ANY(${testTypes}::text[])
            AND v->>3=ANY(${components}::text[]), false)
      )
    ))
    ${id === undefined ? Prisma.empty : Prisma.sql`AND p.id=${String(id)}`}
    ${sourceDocumentId ? Prisma.sql`AND p."sourceDocumentId"=${String(sourceDocumentId)}` : Prisma.empty}
    ${status ? Prisma.sql`AND p.status=${String(status)}` : Prisma.empty}
    ORDER BY p."createdAt" DESC,p.id DESC LIMIT ${limit}`;
}

export async function guardedIngestion(tx, req, pid, id) {
  const [row] = await guardedIngestions(tx, req, pid, { id });
  if (!row) throw missingRevision();
  return row;
}

export async function captureRevisionScope(tx, req, pid, fid, did, prior, legacy = false) {
  const { level, types, components, canRead } = await readGrants(tx, req);
  if (!canRead) throw bad('Önceki belgeye erişim doğrulanamadı.', 403, 'PERMISSION_DENIED');
  // Stabilize all memberships, the type-to-component mapping and live labels
  // before comparing original document bodies. The native caller holds the project lock.
  await tx.$queryRaw`SELECT gitsis_lock_ingestion_revision(${pid},${fid},${did})::text AS locked`;
  const [evidence] =
    await tx.$queryRaw`WITH source AS MATERIALIZED (SELECT * FROM gitsis_ingestion_revision_sources(${pid},${fid},${did}))
    SELECT CASE WHEN count(*) FILTER(WHERE k IN ('file','document'))=2
      AND bool_and(lvl<=${level}::int AND (k<>'requirement' OR COALESCE(ty=ANY(${types}::text[]) AND component=ANY(${components}::text[]),false)))
      AND NOT EXISTS(SELECT 1 FROM "DocumentNode" n WHERE n."documentId"=${did} AND n."projectId"<>${pid})
      AND NOT EXISTS(SELECT 1 FROM "DocumentNode" n WHERE n."projectId"=${pid} AND n."documentId"=${did} AND n.kind IN ('requirement','heading','clause','text')
        AND (n.kind='requirement' OR n."requirementId" IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM source s WHERE s.k='requirement' AND s.attachment=n.id))
      THEN jsonb_agg(jsonb_build_array(k,id,attachment,ty,component,lvl) ORDER BY k,id) END AS refs FROM source`;
  if (!evidence.refs) throw bad('Önceki belgeye erişim doğrulanamadı.', 403, 'PERMISSION_DENIED');
  const union = new Map((prior?.refs ?? []).map((ref) => [JSON.stringify(ref), ref]));
  for (const ref of evidence.refs) union.set(JSON.stringify(ref), ref);
  return {
    version: 1,
    file: fid,
    document: did,
    legacy: prior?.legacy ?? legacy,
    refs: [...union.values()],
    ...(prior?.tests ? { tests: prior.tests } : {}),
  };
}
