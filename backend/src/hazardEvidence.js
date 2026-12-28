import { actorOf, assertUuid, audit, authorNameOf, bad, prisma, projectTx, reasonOf, wrap } from './chainCommon.js';
import { HAZARD_LOCKED_STATUSES } from './hazards.js';
import { hazardLevel, withHazardManager } from './hazardScope.js';
import { withLibraryOrigins } from './documents.js';
import { pageArgs, keysetDesc, encodeCursor } from './reviewCommon.js';

const fileSelect = { id: true, fileName: true, ext: true, mimeType: true, size: true };
const fileScope = (projectId) => ({ projectId, clearanceLevel: { lte: hazardLevel() } });
const evidenceScope = (projectId, entityId) => ({
  projectId,
  entityId,
  entityType: 'hazard',
  document: fileScope(projectId),
});

async function evidenceParent(db, projectId, id, write = false) {
  const hazard = await db.hazard.findFirst({
    where: {
      projectId,
      id,
      deletedAt: null,
      project: { hazardsEnabled: true },
      clearanceLevel: { lte: hazardLevel() },
    },
    select: { id: true, code: true, clearanceLevel: true, status: true },
  });
  if (!hazard) throw bad('Tehlike kaydı bulunamadı.', 404, 'NOT_FOUND');
  if (write && HAZARD_LOCKED_STATUSES.has(hazard.status))
    throw bad('Bu durumdaki tehlikenin kanıtları değiştirilemez.', 409, 'HAZARD_LOCKED');
  return hazard;
}

const evidenceView = ({ id, document, summary, createdAt, invalidatedAt, invalidReason }) => ({
  id,
  document,
  summary,
  createdAt,
  invalidatedAt,
  invalidReason,
});

function evidenceAudit(tx, projectId, hazard, req, action, attachment) {
  return audit(tx, projectId, {
    action,
    entityType: 'hazard',
    entityId: hazard.id,
    textId: hazard.code,
    actor: actorOf(req),
    clearanceLevel: attachment.clearanceLevel,
    field: `hazard-evidence:${attachment.id}`,
    message: `Tehlike kanıtları güncellendi: ${hazard.code}.`,
  });
}

export function mountHazardEvidence(router, { assertRead, enabledProject }) {
  router.get(
    '/hazards/:id/evidence',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const { limit, cursor } = pageArgs(req.query, { def: 30, max: 100 });
      const page = keysetDesc(cursor, 'createdAt');
      const data = await prisma.$transaction(
        async (db) => {
          const parent = await evidenceParent(db, pid, req.params.id);
          const rows = await db.attachment.findMany({
            where: { ...evidenceScope(pid, parent.id), ...(page ? { AND: page } : {}) },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: limit + 1,
            include: { document: { select: fileSelect } },
          });
          const files = await withLibraryOrigins(
            db,
            pid,
            hazardLevel(),
            rows.map((row) => row.document),
          );
          return rows.map((row, i) => ({ ...row, document: files[i] }));
        },
        { isolationLevel: 'RepeatableRead' },
      );
      const more = data.length > limit;
      const items = data.slice(0, limit);
      const last = items.at(-1);
      res
        .set('Cache-Control', 'no-store')
        .json({ data: items.map(evidenceView), nextCursor: more ? encodeCursor(last.createdAt, last.id) : null });
    }),
  );

  router.post(
    '/hazards/:id/evidence',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const documentId = assertUuid(req.body?.documentId, 'documentId');
      const rawSummary = req.body?.summary;
      if (rawSummary !== undefined && (typeof rawSummary !== 'string' || rawSummary.length > 2000))
        throw bad('Kanıt açıklaması en fazla 2000 karakter olmalıdır.', 400, 'INVALID_FIELD', { field: 'summary' });
      const made = await projectTx(pid, (tx) =>
        withHazardManager(tx, req, async () => {
          const hazard = await evidenceParent(tx, pid, req.params.id, true);
          const [file] = await tx.$queryRaw`SELECT id, "clearanceLevel" FROM "ProjectDocument"
        WHERE id = ${documentId} AND "projectId" = ${pid} AND "clearanceLevel" <= ${hazardLevel()} FOR SHARE`;
          if (!file) throw bad('Dosya kütüphanede bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
          if (file.clearanceLevel > hazard.clearanceLevel)
            throw bad('Dosya, eklendiği kayıttan daha yüksek gizlilik seviyesinde.', 409, 'ATTACHMENT_CLEARANCE');
          const where = evidenceScope(pid, hazard.id);
          if (
            await tx.attachment.findFirst({
              where: { ...where, documentId, invalidatedAt: null },
              select: { id: true },
            })
          )
            throw bad('Bu dosya bu kayda zaten ekli.', 409, 'ATTACHMENT_EXISTS');
          const row = await tx.attachment.create({
            data: {
              projectId: pid,
              entityId: hazard.id,
              entityType: 'hazard',
              documentId,
              summary: rawSummary?.trim() ?? '',
              clearanceLevel: hazard.clearanceLevel,
              createdBy: actorOf(req),
              createdByName: await authorNameOf(req, tx),
            },
            include: { document: { select: fileSelect } },
          });
          await evidenceAudit(tx, pid, hazard, req, 'ATTACHMENT_ADD', row);
          return row;
        }),
      );
      res.status(201).json(evidenceView(made));
    }),
  );

  router.post(
    '/hazards/:id/evidence/:attachmentId/invalidate',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const reason = reasonOf(req);
      const result = await projectTx(pid, (tx) =>
        withHazardManager(tx, req, async () => {
          const hazard = await evidenceParent(tx, pid, req.params.id, true);
          const attachment = await tx.attachment.findFirst({
            where: { ...evidenceScope(pid, hazard.id), id: req.params.attachmentId },
          });
          if (!attachment) throw bad('Ek bulunamadı.', 404, 'NOT_FOUND');
          if (attachment.invalidatedAt) throw bad('Ek zaten geçersiz işaretli.', 409, 'ATTACHMENT_INVALIDATED');
          const row = await tx.attachment.update({
            where: { id: attachment.id },
            data: { invalidatedAt: new Date(), invalidatedBy: actorOf(req), invalidReason: reason },
            include: { document: { select: fileSelect } },
          });
          await evidenceAudit(tx, pid, hazard, req, 'ATTACHMENT_INVALIDATE', row);
          return row;
        }),
      );
      res.json(evidenceView(result));
    }),
  );
}
