import { bad } from './chainCommon.js';
import { assertItemTypeAllowed, assertNodeKindAllowed, loadDocumentForWrite } from './specDocuments.js';

// Apply the same open-round restriction as the native table importer. Review
// proposals and comments do not mutate the approved document content.
export async function revisionDocumentForWrite(pid, documentId, req, tx) {
  const doc = await loadDocumentForWrite(pid, documentId, req, tx);
  const open = await tx.documentApprovalRound.findFirst({
    where: { documentId, status: 'open' },
    select: { id: true },
  });
  if (open) throw bad('Belgenin açık onay turu tamamlanmadan değişiklik uygulanamaz.', 409, 'IMPORT_DOCUMENT_REVIEW');
  return doc;
}

// A requirement can be readable while its placement is classified. A scoped
// findFirst would mistake an invisible placement for an unplaced item.
export async function revisionPlacement(tx, pid, id, level) {
  const [placement] = await tx.$queryRaw`
    SELECT CASE WHEN GREATEST(n."clearanceLevel", d."clearanceLevel") <= ${level}
                THEN d.id ELSE NULL END AS "documentId"
      FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
     WHERE n."projectId" = ${pid} AND n."requirementId" = ${id} LIMIT 1`;
  if (placement && !placement.documentId) throw bad('Kayıt doğrulanamadı.', 403, 'HIDDEN_MATCH');
  return placement;
}

export async function revisionPlacementType(tx, pid, doc, requestedType) {
  const spec = await tx.documentType.findUnique({
    where: { projectId_key: { projectId: pid, key: doc.typeKey } },
  });
  if (!spec || spec.role === 'test-description')
    throw bad('Bu belgeye gereksinim eklenemiyor.', 409, 'NODE_KIND_NOT_ALLOWED');
  assertNodeKindAllowed(spec, 'requirement');
  const type = requestedType || spec.reqTypes?.[0];
  if (type) assertItemTypeAllowed(spec, 'requirement', type);
  return type;
}
