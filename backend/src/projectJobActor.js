import { createHash } from 'node:crypto';
import { setCurrentModel, getModel } from './dataModel.js';
import { permits, userPermissions } from './permissions.js';
import { currentClearance, MAX_DATA_LEVEL, withAccessScope } from './access.js';
import { jobAccessLost } from './projectJobQueue.js';
import { oversightMember } from './projectRoles.js';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}

const hash = (value) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');

/** Build an internal request-shaped identity from current membership. Never serialize the request. */
export async function projectJobActor(db, projectId, actorId, ceiling = MAX_DATA_LEVEL, { lock = false } = {}) {
  // The caller holds the job and project locks on write paths. These shared
  // locks also serialize global authorization changes outside that project lock.
  if (lock) {
    await db.$queryRaw`SELECT id FROM "User" WHERE id = ${actorId} FOR SHARE`;
    await db.$queryRaw`SELECT id FROM "ProjectMember"
      WHERE "projectId" = ${projectId} AND "userId" = ${actorId} FOR SHARE`;
  }
  const member =
    (await db.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: actorId } },
      select: {
        id: true,
        roleKey: true,
        user: { select: { id: true, roleKey: true, isActive: true, tokenVersion: true } },
      },
    })) ?? (await oversightMember(db, projectId, actorId, { lock }));
  const roleKey = member?.roleKey ?? member?.user?.roleKey;
  if (!member?.user?.isActive || member.user.roleKey === 'admin' || !roleKey || roleKey === 'admin')
    throw jobAccessLost();
  if (lock) await db.$queryRaw`SELECT key FROM "SystemRole" WHERE key = ${roleKey} FOR SHARE`;
  const level = Math.min(ceiling, currentClearance() ?? MAX_DATA_LEVEL, MAX_DATA_LEVEL);
  const req = {
    auth: { userId: actorId, clearanceLevel: level, roleKey: member.user.roleKey, tv: member.user.tokenVersion },
    projectAccess: { projectId, roleKey, memberId: member.id },
    params: { pid: projectId },
  };
  const [perms, model] = await Promise.all([userPermissions(db, req), getModel(db, projectId)]);
  if (!permits(perms, 'read')) throw jobAccessLost();

  const readable = (kind, entity) =>
    model
      .typesOf(kind)
      .map((type) => [type, model.componentKeyOf(entity, type)])
      .filter(([, component]) => permits(perms, 'read', component))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const access = {
    memberId: member.id,
    roleKey,
    level,
    permissions: hash(perms),
    requirement: readable('requirement', 'requirement'),
    testcase: readable('test', 'testcase'),
  };
  return { req, access, perms, model, level };
}

/** Exact grant identity keeps an already queued job from widening after a grant change. */
export async function rehydrateProjectJobActor(db, job, { ceiling = MAX_DATA_LEVEL, lock = false } = {}) {
  const actor = await projectJobActor(db, job.projectId, job.actorId, Math.min(ceiling, job.access.level), { lock });
  if (hash(actor.access) !== hash(job.access)) throw jobAccessLost();
  return actor;
}

export function withProjectJobActor(actor, effect) {
  if (actor.level > (currentClearance() ?? MAX_DATA_LEVEL)) throw jobAccessLost();
  return withAccessScope(actor.level, () => {
    setCurrentModel(actor.model);
    return effect(actor);
  });
}
