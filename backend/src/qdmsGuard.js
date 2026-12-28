import { Prisma } from '@prisma/client';
import { bad, fail, prisma } from './chainCommon.js';

export { documentStatusOf, qdmsDisplayStatus } from './documentStatus.js';

// Aktivasyon belge bazlı ve kalıcıdır. ENV, son tarih ve proje ayarları bu kapıyı açamaz.
const guardFields = { documentId: true, stage: true };

export function qdmsGuardOf(db, documentId) {
  return db.qdmsProcess.findUnique({ where: { documentId }, select: guardFields });
}

export async function qdmsGuardsFor(db, documentIds) {
  if (!documentIds.length) return new Map();
  const rows = await db.qdmsProcess.findMany({
    where: { documentId: { in: documentIds } },
    select: guardFields,
  });
  return new Map(rows.map((row) => [row.documentId, row]));
}

export function qdmsContentLocked(process) {
  return Boolean(process && !['draft', 'review', 'control'].includes(process.stage));
}

function managedError() {
  return bad('Bu işlem için dokümanın kendi süreç panelini kullanın.', 409, 'QDMS_MANAGED');
}

// Belgeyi önce mevcut proje/gizlilik kurallarıyla yükleyen çağrılar içindir.
export async function assertLegacyDocumentAllowed(db, documentId) {
  if (await qdmsGuardOf(db, documentId)) throw managedError();
}

function requireOwner(process, ownerId, userId) {
  if (!userId || userId !== ownerId) throw bad('İçeriği yalnız doküman sahibi düzenleyebilir.', 403, 'QDMS_OWNER_ONLY');
  if (qdmsContentLocked(process)) {
    const message =
      process.stage === 'approval'
        ? 'Doküman onay bekliyor. İçeriği ve bağlantıları değiştirmek için dokümanı düzenlemeye geri gönderin.'
        : 'Doküman bu aşamada kilitli. İçeriği ve bağlantıları değiştirmek için taslak bir sürüm kullanın.';
    throw bad(message, 409, 'QDMS_CONTENT_LOCKED');
  }
}

export async function assertQdmsEdit(db, doc, userId, patch = {}) {
  const process = await qdmsGuardOf(db, doc.id);
  if (!process) {
    // Katılımcı ve sınıflandırma işlemleri ayrı yönetim izni gerektirir.
    const keys = Object.keys(patch);
    if (keys.length && keys.every((k) => ['ownerId', 'clearanceLevel', 'reason', 'expectedVersion'].includes(k)))
      return;
    if (!userId || userId !== doc.ownerId) throw ownerError();
    return;
  }
  requireOwner(process, doc.ownerId, userId);
  if ((patch.status !== undefined && patch.status !== doc.status) || patch.ownerId === null) throw managedError();
  if (patch.ownerId !== undefined && patch.ownerId !== doc.ownerId) {
    // Yeniden deneme hem ilk aktörü hem güncel sahibi gerektirir. Olay içeriğini yükleme.
    const pending = await db.qdmsProcess.findFirst({
      where: { documentId: doc.id, pending: { not: Prisma.AnyNull } },
      select: { documentId: true },
    });
    if (pending) throw managedError();
  }
}

// İç denetim. Gizli veya çöp kutusundaki maddeyi yerleştirilmemiş sayma.
// Bu sorgu erişim vermez ve belge kimliğini istemciye döndürmez.
const ownerError = () => bad('İçeriği yalnız doküman sahibi düzenleyebilir.', 403, 'DOCUMENT_OWNER_ONLY');

async function itemGuard(db, pid, entityType, itemId) {
  const [row] = await db.$queryRaw`
    SELECT q.stage, d."ownerId", d.status, d."approvalCompletedAt"
      FROM "DocumentNode" n
      JOIN "Document" d ON d.id = n."documentId"
      LEFT JOIN "QdmsProcess" q ON q."documentId" = d.id
     WHERE n."projectId" = ${pid}
       AND ((${entityType} = 'requirement' AND n."requirementId" = ${itemId})
         OR (${entityType} = 'documentNode' AND n.id = ${itemId})
         OR (${entityType} = 'testcase' AND n."testCaseId" = ${itemId}))`;
  return row;
}

export async function assertQdmsItemEdit(db, pid, entityType, itemId, req) {
  const row = await itemGuard(db, pid, entityType, itemId);
  if (row) assertPlacementEdit(row, req.auth?.userId);
}

// Üst maddeyi değiştirmek ağaçta taşımaktır. Süreci başlamamış, onaylanmamış dokümanda
// yazma izni yeter. Öbür dokümanlarda içerik kuralı geçerlidir.
export async function assertQdmsItemMove(db, pid, itemId, req) {
  const row = await itemGuard(db, pid, 'requirement', itemId);
  if (row && (row.stage || row.status === 'approved' || row.approvalCompletedAt))
    assertPlacementEdit(row, req.auth?.userId);
}

// Shared by single writes and all document placements in a bulk deletion.
export function assertPlacementEdit(row, userId) {
  if (row.stage) return requireOwner(row, row.ownerId, userId);
  if (!row.ownerId || row.ownerId !== userId) throw ownerError();
  if (row.status === 'approved' || row.approvalCompletedAt)
    throw bad('Doküman onaylı. Önce dokümanı yeniden açın.', 409, 'DOCUMENT_APPROVED');
}

export async function assertLegacyItemAllowed(db, pid, entityType, itemId) {
  if ((await itemGuard(db, pid, entityType, itemId))?.stage) throw managedError();
}

export async function assertProposalTarget(db, pid, item, actorId) {
  if (!['requirement', 'testcase', 'documentNode'].includes(item.entityType)) return;
  const row = await itemGuard(db, pid, item.entityType, item.entityId);
  if (row && (!actorId || actorId !== row.ownerId)) {
    throw bad('Dokümandaki bir madde için değişiklik isteğinizi yorum olarak iletin.', 409, 'DOCUMENT_COMMENTS_ONLY');
  }
}

// Yalnız klasik onay yazma uçlarına, proje erişim kontrolünden sonra bağlanır.
export async function qdmsLegacyApprovalGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  try {
    const { pid, docId } = req.params;
    if (docId) {
      const doc = await prisma.document.findFirst({ where: { id: docId, projectId: pid }, select: { id: true } });
      if (!doc) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      await assertLegacyDocumentAllowed(prisma, doc.id);
    } else {
      const { entityId, entityType } = req.body ?? {};
      // /approvals/reject yalnız test kimliği alır. Gövdedeki türle değiştirilemez.
      const type = /\/reject\/?$/i.test(req.originalUrl.split('?')[0]) ? 'testcase' : entityType;
      if (typeof entityId === 'string' && ['requirement', 'testcase'].includes(type)) {
        const model = type === 'requirement' ? prisma.requirement : prisma.testCase;
        const item = await model.findFirst({ where: { id: entityId, projectId: pid }, select: { id: true } });
        if (item) await assertLegacyItemAllowed(prisma, pid, type, item.id);
      }
    }
  } catch (e) {
    return fail(res, e);
  }
  next();
}
