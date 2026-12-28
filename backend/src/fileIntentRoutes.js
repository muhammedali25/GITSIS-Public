import express from 'express';
import { assertUuid, audit, auditValue, bad, prisma, projectTx, reasonOf, wrap } from './chainCommon.js';
import { assertEntityPermission, assertPermission } from './permissions.js';
import { assertEditable } from './editLocks.js';
import { assertDocumentEdit } from './documentRounds.js';
import { assertWorkflowAllowsEditTx } from './workflowRoutes.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { prepareRichText } from './richRefs.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import {
  assertNarrativeEditable,
  imagePlacementTx,
  loadDocument,
  loadDocumentForWrite,
  withDocumentWriter,
} from './specDocuments.js';

const fileFields = { id: true, fileName: true, ext: true, size: true, clearanceLevel: true, textStatus: true };
const missing = () => bad('Dosya veya hedef bulunamadı.', 404, 'NOT_FOUND');
const path = '/spec-documents/:docId/file-links';

async function readFile(tx, pid, fileId) {
  const file = await tx.projectDocument.findFirst({
    where: { projectId: pid, id: assertUuid(fileId, 'fileId') },
    select: fileFields,
  });
  if (!file) throw missing();
  // Sınıflandırma değişikliği de bağlantı kurulana kadar aynı satırı beklemeli.
  const [same] = await tx.$queryRaw`SELECT 1 FROM "ProjectDocument"
    WHERE id = ${file.id} AND "projectId" = ${pid} AND "clearanceLevel" = ${file.clearanceLevel} FOR SHARE`;
  if (!same) throw missing();
  return file;
}

async function writableDocument(tx, req, pid, id) {
  const doc = await loadDocumentForWrite(pid, id, req, tx);
  await assertDocumentEdit(req, pid, doc, { db: tx });
  await assertNarrativeEditable(tx, pid, doc);
  await checkBaseline(tx, pid, 'document', id);
  return doc;
}

async function checkBaseline(tx, pid, type, id) {
  if ((await changeRequestBlockedIds(tx, pid, type, [id])).has(id))
    throw bad('İmzalı sürüm için değişiklik talebi gerekiyor.', 409, 'CHANGE_REQUEST_REQUIRED');
}

async function attachmentChanged(tx, documentId) {
  await tx.document.update({ where: { id: documentId }, data: { updatedAt: new Date() } });
  await tx.$executeRaw`SELECT gitsis_doc_round_invalidate(${documentId}, 'content_changed')`;
}

function checkLabel(file, target) {
  if (file.clearanceLevel > target.clearanceLevel)
    throw bad('Dosyanın gizlilik seviyesi hedefin seviyesini aşıyor.', 409, 'ATTACHMENT_CLEARANCE');
}

async function checkHeading(tx, req, doc, id) {
  if (!id) return;
  const heading = await tx.documentNode.findFirst({
    where: { projectId: doc.projectId, documentId: doc.id, id: assertUuid(id, 'headingId'), kind: 'heading' },
  });
  if (!heading) throw missing();
  await assertEditable(tx, 'documentNode', id, req.auth.userId);
}

function write(req, work) {
  const pid = req.params.pid;
  return projectTx(pid, (tx) =>
    withDocumentWriter(tx, req, pid, async (_, fresh) => {
      await assertPermission(tx, fresh, pid, 'read');
      return work(tx, fresh, pid);
    }),
  );
}

async function changeFileLink(req, removing) {
  return write(req, async (tx, fresh, pid) => {
    const doc = await writableDocument(tx, fresh, pid, req.params.docId);
    // Gönderilmiş dokümanda dosya bağlama, görsel ekleme ve ayırma da gerekçe ister.
    await assertReviewReasonTx(tx, doc.id, removing ? req.body?.reason : null);
    const existing = removing
      ? await tx.fileIntentLink.findFirst({
          where: { projectId: pid, documentId: doc.id, id: assertUuid(req.params.linkId) },
        })
      : null;
    if (removing && !existing) throw missing();
    const file = await readFile(tx, pid, removing ? existing.fileId : req.body?.fileId);
    const headingId = removing ? existing.headingId : (req.body?.headingId ?? null);
    if (headingId !== null) assertUuid(headingId, 'headingId');
    await checkHeading(tx, fresh, doc, headingId);
    const actor = fresh.auth.userId;
    const reason = removing ? reasonOf(req, 'Eki ayırma gerekçesi') : undefined;
    if (!removing) checkLabel(file, doc);
    if (!removing && req.body?.inline !== undefined && typeof req.body.inline !== 'boolean')
      throw bad('Görsel ekleme seçimi geçersiz.', 400, 'INVALID_FIELD');
    if (!removing && req.body?.inline === true) {
      if (!headingId) throw bad('Görsel için bir başlık seçin.', 400, 'HEADING_REQUIRED');
      const placement = await imagePlacementTx(tx, doc, headingId);
      const body = await prepareRichText(tx, pid, `<p><img data-file-id="${file.id}" alt=""></p>`, {
        clearanceLevel: doc.clearanceLevel,
      });
      const node = await tx.documentNode.create({
        data: {
          projectId: pid,
          documentId: doc.id,
          ...placement,
          kind: 'text',
          body,
          createdBy: actor,
          clearanceLevel: doc.clearanceLevel,
        },
      });
      await audit(tx, pid, {
        action: 'NODE_ADD',
        entityType: 'document-node',
        entityId: node.id,
        actor,
        newValue: auditValue({ fileId: file.id, headingId }),
        message: 'Başlığa görsel eklendi.',
      });
      return { nodeId: node.id };
    }
    const link = removing
      ? await tx.fileIntentLink.delete({ where: { id: existing.id } })
      : await tx.fileIntentLink.create({
          data: { projectId: pid, documentId: doc.id, fileId: file.id, headingId, createdBy: actor },
        });
    await attachmentChanged(tx, doc.id);
    await audit(tx, pid, {
      action: removing ? 'ATTACHMENT_REMOVE' : 'ATTACHMENT_ADD',
      entityType: 'document',
      entityId: doc.id,
      actor,
      reason,
      [removing ? 'oldValue' : 'newValue']: auditValue({ linkId: link.id, fileId: file.id, headingId }),
      message: removing ? 'Dosya dokümandan ayrıldı.' : 'Dosya dokümana bağlandı.',
    });
    return { id: link.id };
  });
}

// Bu yol da standart gereksinim ekini üretir. Dosya yüklenirken değişebilecek
// yetkileri, öğe kilidini ve doküman durumunu aynı proje işlemi içinde oku.
async function attachToRequirement(req) {
  return write(req, async (tx, fresh, pid) => {
    const id = assertUuid(req.params.requirementId);
    const row = await tx.requirement.findFirst({ where: { projectId: pid, id, deletedAt: null } });
    if (!row) throw missing();
    await assertEntityPermission(tx, fresh, 'read', 'requirement', row);
    await assertEntityPermission(tx, fresh, 'write', 'requirement', row);
    if (row.locked || row.approvalStatus === 'Approved') throw bad('Gereksinim kilitli.', 409, 'ITEM_LOCKED');
    await assertEditable(tx, 'requirement', id, fresh.auth.userId);
    await assertWorkflowAllowsEditTx(tx, pid, 'requirement', row, { req: fresh });
    await checkBaseline(tx, pid, 'requirement', id);
    const [parent] = await tx.$queryRaw`SELECT id, "documentId" FROM "DocumentNode"
      WHERE "projectId" = ${pid} AND "requirementId" = ${id}`;
    if (parent) {
      await writableDocument(tx, fresh, pid, parent.documentId);
      await assertEditable(tx, 'documentNode', parent.id, fresh.auth.userId);
    }
    await assertItemReviewReasonTx(tx, [id]);
    const file = await readFile(tx, pid, req.body?.fileId);
    checkLabel(file, row);
    const target = { projectId: pid, entityType: 'requirement', entityId: id, documentId: file.id };
    if (await tx.attachment.findFirst({ where: { ...target, invalidatedAt: null } }))
      throw bad('Bu dosya zaten ekli.', 409, 'ATTACHMENT_EXISTS');
    const actor = fresh.auth.userId;
    const user = await tx.user.findUniqueOrThrow({ where: { id: actor }, select: { name: true } });
    const link = await tx.attachment.create({
      data: { ...target, createdBy: actor, createdByName: user.name, clearanceLevel: row.clearanceLevel },
    });
    if (parent) await attachmentChanged(tx, parent.documentId);
    await audit(tx, pid, {
      action: 'ATTACHMENT_ADD',
      entityType: 'requirement',
      entityId: id,
      actor,
      newValue: auditValue({ attachmentId: link.id, documentId: file.id }),
      message: 'Gereksinime dosya eklendi.',
    });
    return { id: link.id };
  });
}

export function fileIntentRouter() {
  const router = express.Router({ mergeParams: true });
  router.get(
    path,
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      await assertPermission(prisma, req, pid, 'read');
      await loadDocument(pid, docId);
      const links = await prisma.fileIntentLink.findMany({
        where: { projectId: pid, documentId: docId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const files = await prisma.projectDocument.findMany({
        where: { projectId: pid, id: { in: links.map((l) => l.fileId) } },
        select: fileFields,
      });
      const headings = await prisma.documentNode.findMany({
        where: {
          projectId: pid,
          documentId: docId,
          kind: 'heading',
          id: { in: links.map((l) => l.headingId).filter(Boolean) },
        },
        select: { id: true },
      });
      const visible = new Map(files.map((file) => [file.id, file]));
      const anchors = new Set(headings.map((h) => h.id));
      const data = links
        .filter((l) => visible.has(l.fileId) && (!l.headingId || anchors.has(l.headingId)))
        .map(({ id, fileId, headingId }) => ({ id, headingId, file: visible.get(fileId) }));
      res.set('Cache-Control', 'no-store').json({ data });
    }),
  );
  router.post(
    path,
    wrap(async (req, res) => res.status(201).json(await changeFileLink(req, false))),
  );
  router.delete(
    `${path}/:linkId`,
    wrap(async (req, res) => res.json(await changeFileLink(req, true))),
  );
  router.post(
    '/requirements/:requirementId/file-links',
    wrap(async (req, res) => res.status(201).json(await attachToRequirement(req))),
  );
  return router;
}
