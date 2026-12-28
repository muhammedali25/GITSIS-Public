import { randomUUID } from 'node:crypto';
import express from 'express';
import { Prisma } from '@prisma/client';
import { actorOf, audit, bad, prisma, projectTx, wrap } from './chainCommon.js';
import { withDocumentWriter } from './specDocuments.js';
import { assertPermission, isProjectLead, readTypeWhere, userPermissions, allowedTypes } from './permissions.js';
import { removalReasonRequiredTx } from './changeNotePolicy.js';
import { requireReason } from './reason.js';
import { TRASH_MODELS } from './softDelete.js';
import { canReadHazards } from './hazardScope.js';
import { archiveDocument, restoreDocument } from './trashDocuments.js';
import { restoreNodesTx } from './trashNodes.js';
import { recomputeProjectApprovals } from './approvals.js';
import { assertDiagramFileUnused } from './richRefs.js';

const missing = () => bad('Kayıt bulunamadı.', 404, 'TRASH_NOT_FOUND');
const conflict = () => bad('Bağlı kayıtlar değişti. İşlem tamamlanamadı.', 409, 'TRASH_CONFLICT');
const inUse = () => bad('Bağlı kayıtlar nedeniyle dosya silinemez.', 409, 'DOCUMENT_IN_USE');

// Only the archive ID identifies a deletion. An old restore request cannot undo a later deletion.
async function locked(req, run) {
  const { pid } = req.params;
  try {
    return await projectTx(pid, (tx) =>
      withDocumentWriter(tx, req, pid, async (_db, fresh) => {
        await assertPermission(tx, fresh, pid, 'read');
        const actor = actorOf(fresh);
        const user = await tx.user.findUniqueOrThrow({ where: { id: actor }, select: { name: true, username: true } });
        return run(tx, fresh, { pid, actor, name: user.name || user.username, level: fresh.auth.clearanceLevel });
      }),
    );
  } catch (e) {
    // A concurrent FK insert or a newly occupied identity must leave the archive/live row intact.
    if (e.code === 'P2003' && req.method === 'DELETE' && req.params.id) throw inUse();
    if (
      ['P2002', 'P2003', 'P2025'].includes(e.code) ||
      (e.code === 'P2010' && ['23505', '23503', '23502', '23514'].includes(e.meta?.code))
    )
      throw conflict();
    throw e;
  }
}

async function authorize(tx, req, kind, restoring = false) {
  const pid = req.params.pid;
  if (!['file', 'document', 'node'].includes(kind)) throw bad('Geçersiz kayıt türü.', 400, 'INVALID_FIELD');
  // Sections belong to the document owner. visible() limits the rows and restoreNodesTx rechecks the document.
  if (kind === 'node') return;
  await assertPermission(tx, req, pid, kind === 'file' ? 'delete' : 'manage_documents');
  if (restoring && kind === 'file') await assertPermission(tx, req, pid, 'write');
}

// Check physical references, including hidden rows and soft-deleted items. Never reveal
// their IDs, labels or titles. The file row is already locked against new FK references.
async function checkFile(tx, req, { pid, level }, id, ext) {
  if (ext === '.png') await assertDiagramFileUnused(tx, pid, id);
  const perms = await userPermissions(tx, req);
  const readRisk = canReadHazards(perms, isProjectLead(req));
  const [links] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n, BOOL_AND(e."projectId" = ${pid} AND e."clearanceLevel" <= ${level}
      AND e."entityType" = 'hazard' AND ${readRisk} AND EXISTS (
        SELECT 1 FROM "Hazard" h JOIN "Project" p ON p.id = h."projectId" AND p."hazardsEnabled"
        WHERE h."projectId" = e."projectId" AND h.id = e."entityId" AND h."deletedAt" IS NULL
          AND h."clearanceLevel" <= ${level}
      )) AS visible FROM "Attachment" e WHERE e."documentId" = ${id}`;
  if (links.n)
    throw bad(
      'Kanıt olarak bağlı dosya silinemez.',
      409,
      'ATTACHMENT_IN_USE',
      links.visible ? { count: links.n } : undefined,
    );
  const [template] = await tx.$queryRaw`SELECT 1 FROM "DocumentTemplate" WHERE "fileId" = ${id} LIMIT 1`;
  if (template) throw bad('Şablon olarak kullanılan dosya silinemez.', 409, 'TEMPLATE_IN_USE');

  const [used] = await tx.$queryRaw`
    SELECT 1 WHERE EXISTS (SELECT FROM "Requirement" WHERE "sourceDocumentId" = ${id})
      OR EXISTS (SELECT FROM "Document" WHERE "sourceDocumentId" = ${id})
      OR EXISTS (SELECT FROM "IngestionProposal" WHERE "sourceDocumentId" = ${id})
      OR EXISTS (SELECT FROM "DocxDerivedImage" WHERE "sourceDocumentId" = ${id} OR "imageDocumentId" = ${id})
      OR EXISTS (SELECT FROM "FileIntentLink" WHERE "fileId" = ${id})
      OR EXISTS (SELECT FROM "TestRun" WHERE "evidenceDocumentId" = ${id})
      OR EXISTS (SELECT FROM "TestResultImportBatch" WHERE "sourceDocumentId" = ${id})
      OR EXISTS (SELECT FROM "RequirementVerificationActivity" WHERE "evidenceDocumentId" = ${id})
      OR EXISTS (SELECT FROM "AuditObjectiveAssessment" WHERE "fileId" = ${id})
      OR EXISTS (SELECT FROM "TrashArchive" WHERE "projectId" = ${pid} AND kind = 'document'
        AND (payload->'document'->>'sourceDocumentId' = ${id} OR payload->'files' ? ${id}))
      OR EXISTS (SELECT FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
        WHERE s."projectId" = ${pid} AND s."isBaseline" AND position(${id} in i.data::text) > 0)
      OR EXISTS (SELECT FROM "Requirement" WHERE "projectId" = ${pid} AND position(${id} in description) > 0)
      OR EXISTS (SELECT FROM "TestCase" WHERE "projectId" = ${pid}
        AND position(${id} in concat(description, preconditions, steps::text, attributes::text)) > 0)
      OR EXISTS (SELECT FROM "DocumentNode" WHERE "projectId" = ${pid} AND position(${id} in body) > 0)
      OR EXISTS (SELECT FROM "Hazard" WHERE "projectId" = ${pid} AND position(${id} in description) > 0)
      OR EXISTS (SELECT FROM "DocumentPendingChange" WHERE "projectId" = ${pid} AND position(${id} in "baseValue"::text) > 0)
      OR EXISTS (SELECT FROM "IngestionProposal" i WHERE i."projectId" = ${pid} AND position(${id} in to_jsonb(i)::text) > 0)`;
  if (used) throw inUse();
}

async function archiveFile(tx, req, ctx) {
  const { pid, actor, name, level, archiveId } = ctx;
  const id = req.params.id;
  const [file] =
    await tx.$queryRaw`SELECT "fileName", ext, size = octet_length(content) AS intact FROM "ProjectDocument"
    WHERE id = ${id} AND "projectId" = ${pid} AND "clearanceLevel" <= ${level} FOR UPDATE`;
  if (!file) throw bad('Dosya bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  await authorize(tx, req, 'file');
  const reason = requireReason(req);
  await checkFile(tx, req, ctx, id, file.ext);
  if (!file.intact) throw conflict();
  // Transfer bytes within PostgreSQL. They never enter a list, audit payload or HTTP response.
  const n = await tx.$executeRaw`INSERT INTO "TrashArchive"
    (id, "projectId", kind, "originalId", title, "clearanceLevel", "deletedBy", "deletedByName", "deleteReason", payload, content)
    SELECT ${archiveId}, f."projectId", 'file', f.id, f."fileName", f."clearanceLevel", ${actor}, ${name}, ${reason},
      to_jsonb(meta), f.content
    FROM "ProjectDocument" f CROSS JOIN LATERAL (
      SELECT f.id, f."projectId", f."fileName", f.ext, f."mimeType", f.size, f.description, f."uploadedBy",
        f."extractedText", f."textStatus", f."clearanceLevel", f."createdAt"
    ) meta WHERE f."projectId" = ${pid} AND f.id = ${id}`;
  if (n !== 1) throw conflict();
  const removed = await tx.projectDocument.deleteMany({ where: { projectId: pid, id } });
  if (removed.count !== 1) throw conflict();
  await audit(tx, pid, {
    actor,
    reason,
    action: 'DOCUMENT_DELETE',
    entityType: 'document',
    entityId: id,
    message: `Dosya çöp kutusuna taşındı. ${file.fileName}`,
  });
  return { ok: true };
}

export function moveToTrash(req, kind) {
  return locked(req, async (tx, fresh, ctx) => {
    const entry = { ...ctx, archiveId: randomUUID() };
    if (kind === 'file') return archiveFile(tx, fresh, entry);
    await authorize(tx, fresh, kind);
    const required = await removalReasonRequiredTx(tx, fresh.params.docId, ctx.actor);
    return archiveDocument(tx, fresh, { ...entry, reason: requireReason(fresh, { required }) });
  });
}

async function restoreFile(tx, ctx, row) {
  const { pid } = ctx;
  const n = await tx.$executeRaw`INSERT INTO "ProjectDocument"
    (id, "projectId", "fileName", ext, "mimeType", size, description, "uploadedBy", "extractedText",
      "textStatus", "clearanceLevel", "createdAt", content)
    SELECT f.id, f."projectId", f."fileName", f.ext, f."mimeType", f.size, f.description, f."uploadedBy",
      f."extractedText", f."textStatus", f."clearanceLevel", f."createdAt", a.content
    FROM "TrashArchive" a CROSS JOIN LATERAL jsonb_populate_record(NULL::"ProjectDocument", a.payload) f
    WHERE a.id = ${row.id} AND a.kind = 'file' AND a."projectId" = ${pid} AND f."projectId" = a."projectId"
      AND f.id = a."originalId" AND f."clearanceLevel" = a."clearanceLevel" AND f.size = octet_length(a.content)`;
  if (n !== 1) throw conflict();
}

// Filter before paging. The frozen cap covers the original graph. Recheck live
// typed items too, since roles and classifications can change during retention.
async function visible(tx, req, ctx) {
  const perms = await userPermissions(tx, req);
  const requirements = allowedTypes(perms, 'read', 'requirement');
  const tests = allowedTypes(perms, 'read', 'testcase');
  const { pid, level, actor } = ctx;
  return Prisma.sql`a."projectId" = ${pid} AND a."clearanceLevel" <= ${level} AND
    (a.kind = 'file' OR (
      COALESCE(a.payload->'requirementTypes', '[]'::jsonb) <@ to_jsonb(${requirements}::text[]) AND
      COALESCE(a.payload->'testcaseTypes', '[]'::jsonb) <@ to_jsonb(${tests}::text[]) AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(a.payload->'nodes') AS n
      LEFT JOIN "Requirement" r ON r.id = n->>'requirementId' AND r."projectId" = a."projectId"
      LEFT JOIN "TestCase" t ON t.id = n->>'testCaseId' AND t."projectId" = a."projectId"
      WHERE (r.id IS NOT NULL AND (r."clearanceLevel" > ${level} OR NOT (r.type = ANY(${requirements}::text[]))))
         OR (t.id IS NOT NULL AND (t."clearanceLevel" > ${level} OR NOT (t.type = ANY(${tests}::text[]))))
    ) AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(a.payload->'links') l
      JOIN "Document" d ON d.id IN (l->>'fromDocumentId', l->>'toDocumentId')
      WHERE d."projectId" <> a."projectId" OR d."clearanceLevel" > ${level}
    ) AND NOT EXISTS (
      SELECT FROM "ProjectDocument" f WHERE f."projectId" = a."projectId"
        AND f."clearanceLevel" > ${level} AND a.payload->'files' ? f.id
    ) AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(a.payload->'components') c
      JOIN "Component" k ON k.id = c->>'componentId'
      WHERE k."projectId" <> a."projectId" OR k."clearanceLevel" > ${level}
    ))) AND (a.kind <> 'node' OR (EXISTS (
      SELECT FROM "Document" d WHERE d.id = a.payload->>'documentId' AND d."projectId" = a."projectId"
        AND d."clearanceLevel" <= ${level} AND d."ownerId" = ${actor}
    ) AND NOT EXISTS (SELECT FROM "DocumentNode" n WHERE n.id = a."originalId")))`;
}

async function list(tx, req, ctx) {
  const { kind, cursor } = req.query;
  await authorize(tx, req, kind);
  const limit = Number(req.query.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor != null && typeof cursor !== 'string'))
    throw bad('Geçersiz sayfa.', 400, 'INVALID_FIELD');
  const scope = await visible(tx, req, ctx);
  const page = cursor
    ? Prisma.sql`AND (a."deletedAt", a.id) < (
    SELECT a."deletedAt", a.id FROM "TrashArchive" a WHERE ${scope} AND a.kind = ${kind} AND a.id = ${cursor}
  )`
    : Prisma.empty;
  const rows = await tx.$queryRaw`
    SELECT a.id, a.code AS text_id, a.title, a."deletedByName", a."deletedAt", a."deleteReason",
      CASE WHEN a.kind = 'file' THEN a.payload->>'ext' END AS ext
    FROM "TrashArchive" a WHERE ${scope} AND a.kind = ${kind} ${page}
    ORDER BY a."deletedAt" DESC, a.id DESC LIMIT ${limit + 1}`;
  const data = rows.slice(0, limit);
  return {
    data,
    nextCursor: rows.length > limit ? data.at(-1).id : null,
    total: await countArchived(tx, scope, kind),
  };
}

async function countArchived(tx, scope, kind) {
  const [row] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n FROM "TrashArchive" a WHERE ${scope} AND a.kind = ${kind}`;
  return row.n;
}

/** Sekme başına sayı. Her sayı o sekmenin liste süzgeciyle hesaplanır, açılamayan sekme hiç dönmez. */
async function counts(tx, req, ctx) {
  const { pid } = ctx;
  const out = {};
  for (const [kind, model] of Object.entries(TRASH_MODELS)) {
    const types = kind === 'glossary' ? null : await readTypeWhere(tx, req, kind);
    out[kind] = await tx[model].count({ where: { projectId: pid, deletedAt: { not: null }, ...(types ?? {}) } });
  }
  const scope = await visible(tx, req, ctx);
  for (const kind of ['file', 'document', 'node']) {
    try {
      await authorize(tx, req, kind);
    } catch (e) {
      if (e?.status === 403) continue;
      throw e;
    }
    out[kind] = await countArchived(tx, scope, kind);
  }
  return { counts: out };
}

async function restore(tx, req, ctx) {
  const { pid, actor } = ctx;
  const scope = await visible(tx, req, ctx);
  const [row] = await tx.$queryRaw`SELECT a.id, a.kind, a."originalId", a."clearanceLevel",
      CASE WHEN a.kind IN ('document', 'node') THEN a.payload END AS payload
    FROM "TrashArchive" a WHERE ${scope} AND a.id = ${req.params.id} FOR UPDATE OF a`;
  if (!row) throw missing();
  await authorize(tx, req, row.kind, true);
  const reason = requireReason(req, { label: 'Geri yükleme gerekçesi' });
  let out = { ok: true, id: row.originalId };
  if (row.kind === 'file') await restoreFile(tx, ctx, row);
  else if (row.kind === 'document') await restoreDocument(tx, req, { ...ctx, reason }, row);
  else out = await restoreNodesTx(tx, req, { ...ctx, reason }, row);
  // Restored sections write their own NODE_RESTORE entry with the block list.
  if (row.kind !== 'node')
    await audit(tx, pid, {
      action: 'DOCUMENT_RESTORE',
      entityType: row.kind === 'file' ? 'document' : 'spec-document',
      entityId: row.originalId,
      actor,
      reason,
      message: row.kind === 'file' ? 'Dosya geri yüklendi.' : 'Doküman geri yüklendi.',
    });
  const count = await tx.$executeRaw`DELETE FROM "TrashArchive" WHERE id = ${row.id} AND "projectId" = ${pid}`;
  if (count !== 1) throw conflict();
  return out;
}

export function trashPlusRouter() {
  const router = express.Router({ mergeParams: true });
  const handle = (action) =>
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store').json(await locked(req, action));
    });
  router.get('/trash-plus', handle(list));
  router.get('/trash/counts', handle(counts));
  router.post(
    '/trash-plus/:id/restore',
    wrap(async (req, res) => {
      const { recompute, ...out } = await locked(req, restore);
      if (recompute) await recomputeProjectApprovals(prisma, req.params.pid);
      res.set('Cache-Control', 'no-store').json(out);
    }),
  );
  return router;
}
