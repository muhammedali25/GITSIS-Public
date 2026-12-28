import express from 'express';
import { currentClearance, getScopeValue, setScopeValue, withAccessScope } from './access.js';
import { archivedProjectGuard, projectArchiveRefusal } from './adminPlus.js';
import { assertCurrentAdmin } from './adminMutationGuard.js';
import { getApprovalPolicy } from './approvals.js';
import { audit, authorNameOf, bad, fail, prisma, projectTx, wrap } from './chainCommon.js';
import { dataModelScope } from './dataModel.js';
import { documentRoundsRouter, openRoundOf } from './documentRounds.js';
import { addTxFinalizer } from './txHooks.js';
import { assertLegacyDocumentAllowed } from './qdmsGuard.js';
import { assertNoOpenDraft, notifyNewOwner } from './specDocuments.js';

const documentNotFound = () => bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
const projectNotFound = () => bad('Proje bulunamadı.', 404, 'NOT_FOUND');

async function wholeDocumentLevel(tx, pid, doc) {
  const [labels] = await tx.$queryRaw`
    SELECT GREATEST(${doc.clearanceLevel}::int, MAX(n."clearanceLevel"), MAX(r."clearanceLevel"), MAX(t."clearanceLevel")) AS level
    FROM "DocumentNode" n
    LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
    LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
    WHERE n."projectId" = ${pid} AND n."documentId" = ${doc.id}`;
  return labels.level;
}

function eligibleMembers(pid) {
  return {
    projectId: pid,
    OR: [{ roleKey: null }, { roleKey: { not: 'admin' } }],
    user: {
      isActive: true,
      OR: [{ roleKey: null }, { roleKey: { not: 'admin' } }],
    },
  };
}

// The clearance decision and *all* participant metadata use the same database snapshot.
async function readAdminParticipants(tx, req) {
  const { pid, docId } = req.params;
  const actor = await tx.user.findFirst({
    where: { id: req.auth.userId, isActive: true, roleKey: 'admin' },
    select: { id: true },
  });
  const doc = await tx.document.findFirst({
    where: { projectId: pid, id: docId },
    select: { id: true, clearanceLevel: true, ownerId: true, approverIds: true },
  });
  if (!actor || !doc) throw documentNotFound();
  const level = await wholeDocumentLevel(tx, pid, doc);
  if (level > (currentClearance() ?? 1)) throw documentNotFound();
  await assertLegacyDocumentAllowed(tx, doc.id);

  const members = await tx.projectMember.findMany({
    where: eligibleMembers(pid),
    select: { roleKey: true, user: { select: { id: true, name: true, roleKey: true } } },
  });
  const candidates = members
    .map(({ roleKey, user }) => ({ id: user.id, name: user.name, role: roleKey ?? user.roleKey }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const eligible = new Set(candidates.map((c) => c.id));
  const selected = [...new Set([doc.ownerId, ...doc.approverIds].filter(Boolean))];
  const people = await tx.user.findMany({ where: { id: { in: selected } }, select: { id: true, name: true } });
  const names = new Map(people.map((u) => [u.id, u.name]));
  const entry = (userId) => ({ userId, name: names.get(userId) ?? userId, eligible: eligible.has(userId) });
  const { minApprovers, requireFourEyes } = await getApprovalPolicy(tx, pid);
  return {
    documentId: doc.id,
    ownerId: doc.ownerId,
    ownerName: names.get(doc.ownerId) ?? null,
    approvers: doc.approverIds.map((id) => ({ ...entry(id), editAlways: false })),
    editors: [],
    candidates,
    minApprovers,
    requireFourEyes,
  };
}

// Participant writes can complete an open round. Check the whole affected document
// and recipient eligibility under the same project lock as the durable mutation.
async function validateGrant(tx, { pid, docId, recipients }) {
  const doc = await tx.document.findFirst({
    where: { projectId: pid, id: docId },
    select: { id: true, ownerId: true, approverIds: true, code: true, clearanceLevel: true },
  });
  if (!doc) throw documentNotFound();
  const project = await tx.project.findUnique({
    where: { id: pid },
    select: { archivedAt: true, requireFourEyes: true },
  });
  if (!project) throw projectNotFound();
  if (project.archivedAt) throw projectArchiveRefusal();
  const level = await wholeDocumentLevel(tx, pid, doc);
  if (level > (currentClearance() ?? 1))
    throw bad('Dokümanın tamamı bu işlem kapsamında olmalıdır.', 403, 'HIDDEN_ITEMS');
  await assertLegacyDocumentAllowed(tx, doc.id);
  const memberCount = await tx.projectMember.count({
    where: { ...eligibleMembers(pid), userId: { in: recipients } },
  });
  if (memberCount !== recipients.length)
    throw bad('Seçilen kişi bu doküman için uygun bir proje üyesi değil.', 400, 'APPROVER_INELIGIBLE');
  return { doc, project };
}

// The shared participants handler owns its transaction. Its finalizer runs before
// commit, so a concurrent archive, reclassification or removal rolls back every side effect.
addTxFinalizer(async (tx) => {
  const grant = getScopeValue('adminDocumentParticipantWrite');
  if (!grant) return;
  await assertCurrentAdmin(tx, grant.auth, 'ADMIN_REQUIRED');
  const { doc, project } = await validateGrant(tx, grant);
  if (project.requireFourEyes && doc.approverIds.includes(doc.ownerId))
    throw bad('Belge sahibi onaylayan olamaz.', 400, 'APPROVER_IS_OWNER');
});

export function adminDocumentPermissionsRouter(activeAdmin) {
  const router = express.Router();
  const project = express.Router({ mergeParams: true });
  const participants = documentRoundsRouter();
  router.use(
    '/:pid',
    async (req, res, next) => {
      try {
        const admin = await activeAdmin(req);
        const pid = req.params.pid;
        if (!(await prisma.project.count({ where: { id: pid } }))) throw projectNotFound();
        req.projectAccess = { projectId: pid, roleKey: 'admin', memberId: null };
        const clearanceLevel = Math.min(currentClearance() ?? 1, req.auth.clearanceLevel);
        req.auth = { ...req.auth, clearanceLevel };
        withAccessScope(clearanceLevel, next, admin.id);
      } catch (e) {
        fail(res, e);
      }
    },
    archivedProjectGuard,
    dataModelScope(prisma),
    project,
  );

  project.get(
    '/spec-documents',
    wrap(async (req, res) => {
      const docs = await prisma.document.findMany({
        where: { projectId: req.params.pid, qdmsProcess: { is: null } },
        select: {
          id: true,
          code: true,
          title: true,
          _count: { select: { approvalRounds: { where: { status: 'open' } } } },
        },
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
      });
      res.json(docs.map(({ _count, ...doc }) => ({ ...doc, roundOpen: _count.approvalRounds > 0 })));
    }),
  );
  // Exact method and path dispatch: the rest of the approval/content router is unreachable.
  const path = '/spec-documents/:docId/participants';
  project.get(
    path,
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const view = await prisma.$transaction((tx) => readAdminParticipants(tx, req), {
        isolationLevel: 'RepeatableRead',
      });
      res.json(view);
    }),
  );
  project.put(
    path,
    async (req, res, next) => {
      const { approvers, editors = [] } = req.body ?? {};
      if (
        !Array.isArray(approvers) ||
        !Array.isArray(editors) ||
        approvers.length > 200 ||
        editors.length > 200 ||
        Object.keys(req.body).some((k) => !['approvers', 'editors'].includes(k))
      )
        return fail(res, bad('Geçersiz katılımcı alanları.', 400, 'INVALID_FIELD'));
      const recipients = [...new Set([...approvers.map((a) => (typeof a === 'string' ? a : a?.userId)), ...editors])];
      if (recipients.some((id) => typeof id !== 'string' || !id))
        return fail(res, bad('Geçersiz katılımcı kimliği.', 400, 'INVALID_FIELD'));
      const grant = { ...req.params, auth: req.auth, recipients };
      try {
        await validateGrant(prisma, grant);
      } catch (e) {
        return fail(res, e);
      }
      setScopeValue('adminDocumentParticipantWrite', grant);
      // The console only needs an acknowledgement. The ordinary success payload may
      // include workflow diagnostics. Preserve the shared handler's validation errors.
      const json = res.json.bind(res);
      res.json = (body) => (res.statusCode === 200 ? res.status(204).end() : json(body));
      next();
    },
    participants,
  );
  project.put(
    '/spec-documents/:docId/owner',
    wrap(async (req, res) => {
      const { ownerId } = req.body ?? {};
      if (typeof ownerId !== 'string' || !ownerId.trim() || Object.keys(req.body).length !== 1)
        throw bad('Yeni belge sahibi gereklidir.', 400, 'INVALID_FIELD');
      const { pid, docId } = req.params;
      const actor = req.auth.userId;
      await projectTx(pid, async (tx) => {
        await assertCurrentAdmin(tx, req.auth, 'ADMIN_REQUIRED');
        const { doc, project } = await validateGrant(tx, { pid, docId, recipients: [ownerId] });
        if (doc.ownerId === ownerId) return;
        if (
          project.requireFourEyes &&
          (doc.approverIds.includes(ownerId) || (await openRoundOf(tx, docId))?.approverIds.includes(ownerId))
        )
          throw bad('Onaylayan belge sahibi olamaz.', 409, 'FOUR_EYES');
        await assertNoOpenDraft(tx, doc);
        const moved = await tx.document.update({ where: { id: docId, projectId: pid }, data: { ownerId } });
        await notifyNewOwner(tx, moved, actor, await authorNameOf(req, tx));
        await audit(tx, pid, {
          action: 'DOCUMENT_UPDATE',
          entityType: 'spec-document',
          entityId: docId,
          textId: doc.code,
          actor,
          field: 'ownerId',
          oldValue: JSON.stringify({ ownerId: doc.ownerId }),
          newValue: JSON.stringify({ ownerId }),
          message: `Belge sahibi değişti: ${doc.code}.`,
        });
      });
      res.json({ ownerId });
    }),
  );
  return router;
}
