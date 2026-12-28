import express from 'express';
import { actorOf, audit, bad, projectTxFor, wrap } from './chainCommon.js';
import { lockedLeadScope } from './approvalPolicy.js';
import { reconcileApprovalPool } from './approvals.js';
import { permits } from './permissions.js';
import { assertAssignableRole } from './projectRoles.js';
import { OVERSIGHT_ROLE, NON_PROJECT_ROLE_KEYS, sortRoles } from './systemRoles.js';
import { assertHoldsRole, projectRoleKeys, ROLE_ROWS, soleProjectRole } from './userRoles.js';

const invalid = () => bad('Erişim talebindeki alanları kontrol edin.', 400, 'INVALID_FIELD');
const eligible = (roleKey) => roleKey !== OVERSIGHT_ROLE && !NON_PROJECT_ROLE_KEYS.has(roleKey);
const pending = 'pending';
const unavailable = () => bad('Bu erişim talebi artık beklemiyor.', 409, 'ACCESS_REQUEST_CLOSED');

function noteText(value) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > 500 || /[\p{Cc}\p{Cs}]/u.test(value.replace(/[\t\r\n]/g, '')))
    throw invalid();
  return value.trim();
}

async function activeProject(tx, projectId) {
  const [project] = await tx.$queryRaw`SELECT id, "archivedAt" FROM "Project" WHERE id = ${projectId} FOR SHARE`;
  if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  if (project.archivedAt) throw bad('Arşivdeki projeler için erişim talebi işlenemez.', 409, 'PROJECT_ARCHIVED');
}

async function requester(tx, projectId, userId) {
  const [user] = await tx.$queryRaw`
    SELECT id, "roleKey", "isActive" FROM "User" WHERE id = ${userId} FOR SHARE`;
  if (!user?.isActive || !eligible(user.roleKey))
    throw bad('Bu hesap için üyelik talep edilemez.', 403, 'PROJECT_MEMBER_INELIGIBLE');
  const member = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { id: true },
  });
  if (member) throw bad('Kullanıcının zaten proje üyeliği var.', 409, 'ALREADY_MEMBER');
}

// Direct membership grants also close outstanding requests. A later removal
// must never revive an old request or let a second decision overwrite a role.
export async function settleMembershipRequest(tx, member, actor) {
  await tx.projectAccessRequest.updateMany({
    where: { projectId: member.projectId, requesterId: member.userId, status: pending },
    data: { status: 'approved', decidedBy: actor, roleKey: member.roleKey, decidedAt: new Date() },
  });
}

// Separate from /projects. That collection must keep returning only enterable
// projects since it also drives route guards, searches and background queries.
export async function accessCatalog(db, auth) {
  if (!eligible(auth.roleKey)) return { projects: [] };
  const rows = await db.project.findMany({
    where: { members: { none: { userId: auth.userId } } },
    select: {
      id: true,
      name: true,
      archivedAt: true,
      accessRequests: {
        where: { requesterId: auth.userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { status: true, note: true },
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return {
    projects: rows.map(({ id, name, archivedAt, accessRequests: [last] }) => ({
      id,
      name,
      archived: !!archivedAt,
      status: last && ['pending', 'rejected'].includes(last.status) ? last.status : null,
      ...(last?.status === 'rejected' && last.note ? { decisionNote: last.note } : {}),
    })),
  };
}

export async function requestProjectAccess(tx, req) {
  const projectId = req.params.projectId;
  const requesterId = actorOf(req);
  if (Object.keys(req.body || {}).some((key) => key !== 'reason')) throw invalid();
  const reason = noteText(req.body?.reason);
  await activeProject(tx, projectId);
  await requester(tx, projectId, requesterId);
  const where = { projectId, requesterId, status: pending };
  if (await tx.projectAccessRequest.findFirst({ where, select: { id: true } })) return { status: pending };
  const row = await tx.projectAccessRequest.create({ data: { projectId, requesterId, reason } });
  await audit(tx, projectId, {
    action: 'PROJECT_ACCESS_REQUEST',
    entityType: 'project-access',
    entityId: row.id,
    actor: requesterId,
    message: 'Projeye erişim talep edildi.',
  });
  return { status: pending };
}

export async function decideProjectAccess(tx, req) {
  const { projectId, requestId } = req.params;
  const actor = actorOf(req);
  await lockedLeadScope(tx, req, projectId);
  await activeProject(tx, projectId);
  const { decision, roleKey } = req.body || {};
  if (
    !['approve', 'reject'].includes(decision) ||
    Object.keys(req.body).some((key) => !['decision', 'roleKey', 'note'].includes(key))
  )
    throw invalid();
  const note = noteText(req.body.note);
  const where = { id: requestId, projectId, status: pending };
  const row = await tx.projectAccessRequest.findFirst({ where, select: { requesterId: true } });
  if (!row) throw unavailable();
  const userId = row.requesterId;
  if (userId === actor) throw bad('Kendi talebinizi sonuçlandıramazsınız.', 403, 'SELF_APPROVAL');
  let role = null;
  if (decision === 'approve') {
    await requester(tx, projectId, userId);
    if (typeof roleKey !== 'string' || !roleKey.trim()) throw bad('Bir rol seçin.', 400, 'ROLE_REQUIRED');
    await tx.$queryRaw`SELECT id FROM "SystemRole" WHERE key = ${roleKey.trim()} FOR SHARE`;
    role = await assertAssignableRole(tx, roleKey);
    if (!permits(role.permissions, 'read')) throw bad('Okuma yetkisi olan bir rol seçin.', 400, 'INVALID_PROJECT_ROLE');
    await assertHoldsRole(tx, userId, role.key);
  }
  const status = role ? 'approved' : 'rejected';
  const result = await tx.projectAccessRequest.updateMany({
    where,
    data: { status, decidedAt: new Date(), decidedBy: actor, note: note || null, roleKey: role?.key ?? null },
  });
  if (result.count !== 1) throw unavailable();
  if (role) {
    const member = await tx.projectMember.create({ data: { projectId, userId, roleKey: role.key } });
    await audit(tx, projectId, {
      action: 'MEMBER_ADD',
      entityType: 'member',
      entityId: member.id,
      field: 'roleKey',
      newValue: role.key,
      actor,
      message: 'Erişim talebiyle üye eklendi. Rol · ' + role.name,
    });
  }
  await audit(tx, projectId, {
    action: role ? 'PROJECT_ACCESS_APPROVE' : 'PROJECT_ACCESS_REJECT',
    entityType: 'project-access',
    entityId: requestId,
    actor,
    message: role ? 'Projeye erişim talebi onaylandı.' : 'Projeye erişim talebi reddedildi.',
  });
  return { status };
}

export function projectAccessRequestsRouter(db) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get(
    '/catalog',
    wrap(async (req, res) => res.json(await accessCatalog(db, req.auth))),
  );
  router.post(
    '/:projectId/request',
    wrap(async (req, res) => {
      res.json(await projectTxFor(db, req.params.projectId, (tx) => requestProjectAccess(tx, req)));
    }),
  );
  router.get(
    '/:projectId/roles',
    wrap(async (req, res) => {
      const { requestId } = req.query;
      if (requestId !== undefined && typeof requestId !== 'string') throw invalid();
      const result = await db.$transaction(async (tx) => {
        await lockedLeadScope(tx, req, req.params.projectId);
        await activeProject(tx, req.params.projectId);
        const rows = await tx.systemRole.findMany({
          where: { isActive: true },
          select: { key: true, name: true, permissions: true, isSystem: true },
        });
        const readable = sortRoles(rows.filter((r) => eligible(r.key) && permits(r.permissions, 'read')));
        const list = (roles) => roles.map(({ key, name }) => ({ key, name }));
        if (requestId === undefined) return { roles: list(readable), defaultRoleKey: null };
        // Yalniz talep sahibinin tasidigi roller secilebilir.
        const request = await tx.projectAccessRequest.findFirst({
          where: { id: requestId, projectId: req.params.projectId, status: pending },
          select: { requesterId: true },
        });
        if (!request) throw unavailable();
        const user = await tx.user.findUnique({
          where: { id: request.requesterId },
          select: { roleKey: true, roleRows: ROLE_ROWS },
        });
        const open = new Set(readable.map((r) => r.key));
        const held = projectRoleKeys(user, open);
        return {
          roles: list(readable.filter((r) => held.includes(r.key))),
          defaultRoleKey: soleProjectRole(user, open),
        };
      });
      res.json(result);
    }),
  );
  router.post(
    '/:projectId/:requestId/decide',
    wrap(async (req, res) => {
      const pid = req.params.projectId;
      const result = await projectTxFor(db, pid, (tx) => decideProjectAccess(tx, req));
      if (result.status === 'approved')
        await reconcileApprovalPool(db, pid, { actor: actorOf(req), why: 'Erişim talebi onaylandı.' });
      res.json(result);
    }),
  );
  return router;
}
