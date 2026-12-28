import { Prisma } from '@prisma/client';
import { assertClearance } from './access.js';
import { bad } from './chainCommon.js';
import { versionNumber } from './documentVersion.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { referenceAccess } from './tdkData.js';

// Keep the map authoritative. A related title is visible only when the entire
// target is readable within the source document's output classification.
export async function linkedDocuments(
  db,
  { projectId, documentId, level, perms, approved = false, countOnly = false, withRelations = false },
) {
  if (!permits(perms, 'read') || !documentId || !projectId || !Number.isInteger(level)) return [];
  assertClearance(level);
  const access = referenceAccess(
    projectId,
    level,
    allowedTypes(perms, 'read', 'requirement'),
    allowedTypes(perms, 'read', 'testcase'),
  );
  const approval = approved
    ? Prisma.sql`AND ((p."documentId" IS NULL AND (d.status = 'approved' OR d."approvalCompletedAt" IS NOT NULL))
        OR (p."localReview" IS NOT NULL AND p.stage IN ('approved', 'published')
            AND p."approvedBy" = p."approverId" AND p."approvedAt" IS NOT NULL))`
    : Prisma.empty;
  // Keep one row per visible document, even for reciprocal or differently typed links.
  const relations = withRelations
    ? Prisma.sql`, jsonb_agg(jsonb_build_object(
        'kind', kind, 'outgoing', outgoing,
        'customName', CASE WHEN kind = 'other' THEN "customName" END
      ) ORDER BY outgoing DESC, kind) AS relations`
    : Prisma.empty;
  const rows = await db.$queryRaw`
    WITH edges AS (
      SELECT "toDocumentId" AS peer, kind, "customName", true AS outgoing
      FROM "DocumentLink" WHERE "projectId" = ${projectId} AND "fromDocumentId" = ${documentId}
      UNION ALL
      SELECT "fromDocumentId", kind, "customName", false
      FROM "DocumentLink" WHERE "projectId" = ${projectId} AND "toDocumentId" = ${documentId}
    )
    SELECT d.id, d.code, d."documentNumber", d.title, d."versionLabel", placement.requirements, placement.tests
      ${withRelations ? Prisma.sql`, links.relations` : Prisma.empty}
    FROM "Document" d LEFT JOIN "QdmsProcess" p ON p."documentId" = d.id
    JOIN (SELECT peer ${relations} FROM edges GROUP BY peer) links ON links.peer = d.id
    ${access}
      AND d.id <> ${documentId} AND d.status <> 'obsolete'
      AND (p."documentId" IS NULL OR (p."projectId" = ${projectId} AND p."clearanceLevel" <= ${level}))
      ${approval}
    ORDER BY d.code COLLATE "C", d.id LIMIT 20001`;
  if (rows.length > 20000) throw bad('Referans listesi sınırı aşıldı.', 422, 'TDK_SOURCE');
  return countOnly ? rows : referenceVersions(db, projectId, rows);
}

export async function referenceVersions(db, pid, rows) {
  if (!rows.length) return [];
  const { documentRevisions } = await import('./docBaselines.js');
  const revisions = await documentRevisions(pid, rows, { db });
  return rows.map((row) => ({
    ...row,
    versionLabel: revisions.get(row.id)?.versionLabel ?? versionNumber(row.versionLabel),
  }));
}

export function publicReference({ id, code, documentNumber, title, versionLabel }) {
  return { id, code, documentNumber, title, versionLabel };
}

export async function documentReferenceView(db, req, doc, nodes) {
  // Use visible content only, as in the document's print marking.
  const level = nodes.reduce(
    (max, n) =>
      Math.max(max, n.clearanceLevel ?? 1, n.requirement?.clearanceLevel ?? 1, n.testCase?.clearanceLevel ?? 1),
    doc.clearanceLevel,
  );
  const perms = await userPermissions(db, req);
  const rows = await linkedDocuments(db, {
    projectId: doc.projectId,
    documentId: doc.id,
    level,
    perms,
    withRelations: true,
  });
  return { linkedReferences: rows.map((row) => ({ ...publicReference(row), relations: row.relations })) };
}

export function referenceTable(docs, lang) {
  return {
    headings:
      lang === 'en'
        ? ['Code', 'Document no.', 'Document name', 'Version']
        : ['Kod', 'Doküman no', 'Doküman adı', 'Sürüm'],
    rows: docs.map((d) => [d.code, d.documentNumber || '—', d.title, d.versionLabel || '—']),
  };
}

export async function wordReferenceBlock(db, ctx, table) {
  let docs = [];
  if (ctx.wordPublication) {
    // Legacy snapshots have no version. Never look up today's label for them.
    docs = ctx.docRow.wordReferences ?? [];
  } else if (!ctx.preview && !ctx.source.snapshot && !ctx.qdms && !ctx.roundTrip) {
    docs = await linkedDocuments(db, {
      projectId: ctx.projectId,
      documentId: ctx.docRow.id,
      level: ctx.referenceLevel ?? ctx.marking,
      perms: ctx.perms,
    });
  }
  if (ctx.tdk === 'tdk22') docs = [{ ...ctx.docRow, versionLabel: ctx.wordVersion }, ...docs];
  const { headings, rows } = referenceTable(docs, ctx.lang);
  return table([18, 22, 45, 15], headings, rows);
}
