import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { currentClearance, getScopeValue } from './access.js';
import { bad } from './chainCommon.js';

const fields = new Set([
  'changeRequestId',
  'targetId',
  'eventId',
  'impactId',
  'proposalId',
  'auditId',
  'notificationId',
  'mailId',
]);
export function bindPublished(tx, pid, publicationId, field, id) {
  if (!fields.has(field)) throw new TypeError('Unknown publication binding');
  return tx.$executeRaw`INSERT INTO "WhatIfPublishedArtifact" (id,"projectId","publicationId",${Prisma.raw(`"${field}"`)}) VALUES (${randomUUID()},${pid},${publicationId},${id})`;
}
// Use in hand-written SQL before projecting or filtering audit fields, grouping or pagination.
export const auditPublicationGate = (
  auditId,
  pid,
  readerId,
  level,
) => Prisma.sql`NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" wb
 WHERE wb."projectId"=${pid} AND wb."auditId"=${auditId} AND NOT EXISTS (SELECT 1 FROM "WhatIfPublicationReader" wr
 WHERE wr."publicationId"=wb."publicationId" AND wr."userId"=${readerId ?? null} AND wr.level=${level ?? 0}::int))`;

export async function analysisPublication(tx, pid, sid, analysisId, opIds) {
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO "WhatIfPublication" ("projectId",id) VALUES(${pid},${id})`;
  const count =
    await tx.$executeRaw`INSERT INTO "WhatIfPublicationRef" ("projectId","publicationId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
    SELECT "projectId",${id},kind,"entityId","sourceType","sourceComponent","clearanceLevel" FROM "WhatIfAnalysisRef" WHERE "projectId"=${pid} AND "analysisId"=${analysisId}`;
  if (!count) throw bad('Analiz kaynakları doğrulanamadı.', 409, 'STALE_ANALYSIS');
  await bindOperationHistory(tx, pid, sid, id, opIds);
  return id;
}
export async function proposalPublication(tx, pid, sid, opId, refs) {
  const publicationId = randomUUID();
  await tx.$executeRaw`INSERT INTO "WhatIfPublication" ("projectId",id) VALUES(${pid},${publicationId})`;
  for (const { kind, id } of refs) {
    const count =
      await tx.$executeRaw`WITH closure AS MATERIALIZED(SELECT kind,id,item_type,lvl FROM gitsis_what_if_scope(${pid},${kind},${id})),
      versions AS (SELECT c.kind,c.id,COALESCE(c.item_type,'') source_type,gitsis_what_if_component(${pid},c.kind,c.item_type) component,c.lvl FROM closure c
      UNION ALL SELECT d.kind,d."entityId",d."sourceType",d."sourceComponent",d."clearanceLevel" FROM "WhatIfDependency" d JOIN closure c ON c.kind=d.kind AND c.id=d."entityId" WHERE d."projectId"=${pid} AND d."scenarioId"=${sid})
      INSERT INTO "WhatIfPublicationRef" ("projectId","publicationId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
      SELECT ${pid},${publicationId},kind,id,source_type,component,max(lvl) FROM versions GROUP BY kind,id,source_type,component
      ON CONFLICT ("publicationId",kind,"entityId","sourceType","sourceComponent") DO UPDATE SET "clearanceLevel"=greatest(EXCLUDED."clearanceLevel","WhatIfPublicationRef"."clearanceLevel")`;
    if (!count) throw bad('Öneri kaynağı doğrulanamadı.', 409, 'STALE_ANALYSIS');
  }
  await bindOperationHistory(tx, pid, sid, publicationId, [opId]);
  return publicationId;
}
export async function recipientAccess(tx, publicationId, ids) {
  if (!ids.length) return new Set();
  const rows =
    await tx.$queryRaw`SELECT DISTINCT "userId" FROM "WhatIfPublicationReader" WHERE "publicationId"=${publicationId} AND "userId"=ANY(${ids}::text[])`;
  return new Set(rows.map((r) => r.userId));
}

/**
 * Yayin kapsami dokuman sahibine kapali olan talep hedefleri. db.js suzgeci yalniz istegi yapana bakar.
 * @param {Array<{ id: string, ownerId: string }>} targets
 * @returns {Promise<Set<string>>} hedef kimlikleri
 */
export async function targetsClosedToOwner(db, targets) {
  const out = new Set();
  if (!targets.length) return out;
  const ids = targets.map((t) => t.id);
  // Talebin basligi da kapali olabilir (revisionChangeRequest).
  const bound = await db.$queryRaw`
    SELECT t.id, b."publicationId" FROM "ChangeRequestTarget" t
      JOIN "WhatIfPublishedArtifact" b ON b."targetId" = t.id WHERE t.id = ANY(${ids}::text[])
    UNION SELECT t.id, b."publicationId" FROM "ChangeRequestTarget" t
      JOIN "WhatIfPublishedArtifact" b ON b."changeRequestId" = t."changeRequestId"
      JOIN "WhatIfPublicationRef" m ON m."publicationId" = b."publicationId" AND m.kind = 'revisionChangeRequest'
     WHERE t.id = ANY(${ids}::text[])`;
  const ownerOf = new Map(targets.map((t) => [t.id, t.ownerId]));
  for (const publicationId of new Set(bound.map((b) => b.publicationId))) {
    const own = bound.filter((b) => b.publicationId === publicationId).map((b) => b.id);
    const readers = await recipientAccess(db, publicationId, [...new Set(own.map((id) => ownerOf.get(id)))]);
    for (const id of own) if (!readers.has(ownerOf.get(id))) out.add(id);
  }
  return out;
}

export async function visibleTargetProposals(db, pid, targets, actor, level) {
  if (!targets.length) return new Map();
  const ids = targets.map((t) => t.id);
  const rows = await db.$queryRaw`WITH linked AS (
    SELECT t.id AS target_id,t."proposalId" AS proposal_id,-1 AS position FROM "ChangeRequestTarget" t WHERE t."projectId"=${pid} AND t.id=ANY(${ids}::text[]) AND t."proposalId" IS NOT NULL
    UNION ALL SELECT l."targetId",l."proposalId",l.position FROM "WhatIfTargetProposal" l JOIN "ChangeRequestTarget" t ON t.id=l."targetId" AND t."projectId"=${pid} WHERE l."targetId"=ANY(${ids}::text[]))
    SELECT l.target_id,l.proposal_id,min(l.position) AS position FROM linked l JOIN "ChangeProposal" p ON p.id=l.proposal_id AND p."projectId"=${pid} AND p."clearanceLevel"<=${level ?? 1}
    WHERE NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b WHERE b."proposalId"=p.id AND NOT EXISTS(
      SELECT 1 FROM "WhatIfPublicationReader" r WHERE r."publicationId"=b."publicationId" AND r."userId"=${actor} AND r.level=${level ?? 1}::int))
    GROUP BY l.target_id,l.proposal_id ORDER BY l.target_id,position,l.proposal_id`;
  const byTarget = new Map();
  for (const row of rows) {
    if (!byTarget.has(row.target_id)) byTarget.set(row.target_id, []);
    byTarget.get(row.target_id).push(row.proposal_id);
  }
  return byTarget;
}
export async function assertPublishedChangeAccess(db, pid, id, actor, level) {
  const [denied] =
    await db.$queryRaw`SELECT EXISTS(SELECT FROM "WhatIfPublicationRef" m WHERE m."publicationId"=b."publicationId" AND m.kind='revisionChangeRequest') AS legacy
    FROM "WhatIfPublishedArtifact" b WHERE b."projectId"=${pid} AND b."changeRequestId"=${id} AND NOT EXISTS(
    SELECT 1 FROM "WhatIfPublicationReader" r WHERE r."publicationId"=b."publicationId" AND r."userId"=${actor} AND r.level=${level ?? 1}::int)`;
  if (denied?.legacy) throw bad('Degisiklik talebi bulunamadi.', 404, 'CHANGE_REQUEST_NOT_FOUND');
  if (denied) throw bad('Bu talep kapsamına erişiminiz yok.', 403, 'PERMISSION_DENIED');
}

async function bindOperationHistory(tx, pid, sid, publicationId, opIds) {
  // A pre-24.3 plan stores durable scope at scenario level only. Preserve that evidence
  // when no per-operation association exists. Newly saved revisions use their exact sources.
  await tx.$executeRaw`WITH revisions AS MATERIALIZED(SELECT id FROM "WhatIfOperation" WHERE "projectId"=${pid} AND "scenarioId"=${sid} AND "operationId"=ANY(${opIds}::text[])),
    selected AS (
      SELECT r.kind,r."entityId",r."sourceType",r."sourceComponent" FROM revisions o JOIN "WhatIfOperationRef" r ON r."rowId"=o.id
    ), needs_legacy AS (SELECT 1 FROM revisions o WHERE NOT EXISTS(SELECT 1 FROM "WhatIfOperationRef" r WHERE r."rowId"=o.id))
    INSERT INTO "WhatIfPublicationRef" ("projectId","publicationId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
    SELECT d."projectId",${publicationId},d.kind,d."entityId",d."sourceType",d."sourceComponent",d."clearanceLevel" FROM "WhatIfDependency" d
     WHERE d."projectId"=${pid} AND d."scenarioId"=${sid} AND (EXISTS(SELECT 1 FROM needs_legacy) OR EXISTS(SELECT 1 FROM selected o WHERE
     (o.kind,o."entityId",o."sourceType",o."sourceComponent")=(d.kind,d."entityId",d."sourceType",d."sourceComponent")))
    ON CONFLICT ("publicationId",kind,"entityId","sourceType","sourceComponent") DO UPDATE SET "clearanceLevel"=greatest(EXCLUDED."clearanceLevel","WhatIfPublicationRef"."clearanceLevel")`;
}

export const publishedSourceGate = (
  pid,
  kind,
  id,
  actor,
  level,
) => Prisma.sql`((${kind}<>'changeRequest' OR gitsis_revision_header_visible(${pid},${id},${actor ?? null},${level}::int)) AND NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b
 WHERE b."projectId"=${pid} AND ((${kind}='proposal' AND b."proposalId"=${id}) OR (${kind}='changeRequest' AND b."changeRequestId"=${id}) OR (${kind}='changeTarget' AND b."targetId"=${id}))
 AND NOT EXISTS(SELECT 1 FROM "WhatIfPublicationReader" reader WHERE reader."publicationId"=b."publicationId" AND reader."userId"=${actor ?? null} AND reader.level=${level}::int)))`;

export const impactPublicationGate = (
  id,
  pid,
  actor,
  level,
) => Prisma.sql`NOT EXISTS(SELECT 1 FROM "WhatIfPublishedArtifact" b
 WHERE b."projectId"=${pid} AND b."impactId"=${id} AND NOT EXISTS(SELECT 1 FROM "WhatIfPublicationReader" r
 WHERE r."publicationId"=b."publicationId" AND r."userId"=${actor ?? null} AND r.level=${level ?? 0}::int))`;
export const activePublishedSourceGate = (pid, kind, id, level) =>
  publishedSourceGate(pid, kind, id, getScopeValue('readerId'), level);
export const readerArtifactWhere = (userId, level) => ({
  OR: [
    { whatIfBinding: { is: null } },
    { whatIfBinding: { is: { publication: { readers: { some: { userId, level } } } } } },
  ],
});

// Keep the ordinary item revision readable. Its link to a published decision has
// a separate disclosure scope. Portable snapshots carry no private attribution.
export async function maskVersionSources(db, pid, rows, { portable = false } = {}) {
  const ids = [...new Set(rows.flatMap((row) => [row.changeProposalId, row.changeRequestId]).filter(Boolean))];
  if (!ids.length) return;
  const actor = getScopeValue('readerId');
  const level = currentClearance();
  const hidden = await db.$queryRaw`SELECT "proposalId","changeRequestId" FROM "WhatIfPublishedArtifact" b
   WHERE b."projectId"=${pid} AND (b."proposalId"=ANY(${ids}::text[]) OR b."changeRequestId"=ANY(${ids}::text[]))
    AND (${portable} OR NOT EXISTS(SELECT 1 FROM "WhatIfPublicationReader" r WHERE r."publicationId"=b."publicationId" AND r."userId"=${actor ?? null} AND r.level=${level ?? 0}::int))`;
  const missingHeaders = await db.$queryRaw`SELECT m."entityId" AS id FROM "WhatIfPublicationRef" m
   WHERE m."projectId"=${pid} AND m.kind='revisionChangeRequest' AND m."entityId"=ANY(${ids}::text[])
    AND NOT EXISTS(SELECT FROM "ChangeRequest" c WHERE c.id=m."entityId" AND c."projectId"=m."projectId")`;
  const denied = new Set([
    ...missingHeaders.map((r) => r.id),
    ...hidden.flatMap((row) => [row.proposalId, row.changeRequestId]).filter(Boolean),
  ]);
  for (const row of rows) {
    if (denied.has(row.changeProposalId)) {
      row.changeProposalId = null;
      if (Object.hasOwn(row, 'changeNote')) row.changeNote = null;
      if (row.source === 'proposal') row.source = 'update';
    }
    if (denied.has(row.changeRequestId)) row.changeRequestId = null;
  }
}

export async function richSources(tx, pid, htmls) {
  const { collectRichRefs } = await import('./richRefs.js');
  const refs = collectRichRefs(htmls);
  const typed = [...refs.docIds]
    .map((id) => ({ kind: 'document', id }))
    .concat(
      [...refs.nodeIds].map((id) => ({ kind: 'documentNode', id })),
      [...refs.fileIds].map((id) => ({ kind: 'file', id })),
    );
  if (refs.itemIds.size) {
    const ids = [...refs.itemIds];
    const rows =
      await tx.$queryRaw`SELECT 'requirement' AS kind,id FROM "Requirement" WHERE "projectId"=${pid} AND id=ANY(${ids}::text[]) UNION ALL SELECT 'testcase',id FROM "TestCase" WHERE "projectId"=${pid} AND id=ANY(${ids}::text[])`;
    if (rows.length !== ids.length) throw bad('Kaynak bulunamadı.', 404, 'WHAT_IF_TARGET_NOT_FOUND');
    typed.push(...rows);
  }
  return typed;
}
// Normal acceptance may publish the approved value at the item's existing level.
// Integrity checks may depend on higher-classification historical or rich sources.
export async function checkProposalApplication(db, pid, pidOfProposal, actor, itemLevel, richPartial) {
  // Hold each root and the current supporting rows through the native update.
  // Lock the project model, historical roots, then current parent/type closure;
  // a winning concurrent change causes retry or a fresh disclosure check.
  const [pub] =
    await db.$queryRaw`SELECT "publicationId" AS id FROM "WhatIfPublishedArtifact" WHERE "projectId"=${pid} AND "proposalId"=${pidOfProposal}`;
  if (!pub) return false;
  await db.$executeRawUnsafe('SET LOCAL jit = off');
  await db.$queryRaw`SELECT id FROM "Project" WHERE id=${pid} FOR SHARE`;
  const roots =
    await db.$queryRaw`SELECT DISTINCT kind,"entityId" FROM "WhatIfPublicationRef" WHERE "projectId"=${pid} AND "publicationId"=${pub.id} ORDER BY kind,"entityId"`;
  if (richPartial !== undefined) {
    const extra = await richSources(db, pid, [richPartial]);
    roots.push(...extra.map((r) => ({ kind: r.kind, entityId: r.id })));
  }
  for (const r of roots)
    await db.$queryRaw`SELECT gitsis_what_if_pin_published(${pid},${pub.id},${r.kind},${r.entityId})`;
  const [binding] =
    await db.$queryRaw`SELECT EXISTS(SELECT 1 FROM "WhatIfPublicationReader" r WHERE r."publicationId"=b."publicationId" AND r."userId"=${actor} AND r.level=${Math.min(itemLevel ?? 1, currentClearance() ?? 1)}::int) AS allowed
   FROM "WhatIfPublishedArtifact" b WHERE b."projectId"=${pid} AND b."proposalId"=${pidOfProposal}`;
  if (binding && !binding.allowed)
    throw bad('Önerinin kaynak sınıflandırması hedef alanını aşıyor.', 409, 'SOURCE_CLASSIFICATION_MISMATCH');
  return Boolean(binding);
}

export async function sourceAssociationVisible(db, pid, kind, id) {
  const [row] =
    await db.$queryRaw`SELECT ${activePublishedSourceGate(pid, kind, id, currentClearance() ?? 0)} AS visible`;
  return row.visible;
}
