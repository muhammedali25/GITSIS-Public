import { actorOf, bad, isProjectLead } from './chainCommon.js';
import { currentClearance, MAX_DATA_LEVEL } from './access.js';
import { getModel } from './dataModel.js';
import { permits, userPermissions } from './permissions.js';
import { oversightMember } from './projectRoles.js';

const operationLevel = (req) => Math.min(req.auth?.clearanceLevel ?? MAX_DATA_LEVEL, currentClearance() ?? 1);

// The outer HTTP membership check may predate a queued project transaction.
export async function requestAfterLock(tx, req, pid) {
  let [member] =
    await tx.$queryRaw`SELECT m.id,COALESCE(m."roleKey",u."roleKey") AS role,u."tokenVersion",u."mustChangePassword",u."authProvider"
    FROM "ProjectMember" m JOIN "User" u ON u.id=m."userId"
    WHERE m."projectId"=${pid} AND m."userId"=${actorOf(req)} AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' FOR SHARE OF m,u`;
  if (!member) {
    // 2.3: üye olmayan Yönetici.
    const o = await oversightMember(tx, pid, actorOf(req), { lock: true });
    if (o)
      member = {
        id: null,
        role: o.roleKey,
        tokenVersion: o.user.tokenVersion,
        mustChangePassword: o.user.mustChangePassword,
        authProvider: o.user.authProvider,
      };
  }
  if (!member) throw bad('Bu projeye erişim yetkiniz yok.', 403, 'PROJECT_ACCESS_DENIED');
  if ((req.auth?.tv ?? 0) !== member.tokenVersion) throw bad('Oturum sonlandırıldı.', 401, 'SESSION_REVOKED');
  if (member.authProvider === 'local' && member.mustChangePassword)
    throw bad('Parolanızı değiştirin.', 403, 'PASSWORD_CHANGE_REQUIRED');
  await tx.$queryRaw`SELECT key FROM "SystemRole" WHERE key=${member.role} FOR SHARE`;
  return {
    params: req.params,
    query: req.query,
    body: req.body,
    auth: { ...req.auth, clearanceLevel: operationLevel(req) },
    projectAccess: { projectId: pid, roleKey: member.role, memberId: member.id },
  };
}

export async function accessFor(tx, req, pid) {
  const permissions = await userPermissions(tx, req);
  if (!permits(permissions, 'read')) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const model = await getModel(tx, pid);
  const types = (kind, entity) =>
    model.typesOf(kind).filter((type) => permits(permissions, 'read', model.componentKeyOf(entity, type)));
  return {
    actor: actorOf(req),
    request: req,
    permissions,
    lead: isProjectLead(req),
    level: operationLevel(req),
    components: permissions.read.components ?? [],
    requirement: types('requirement', 'requirement'),
    testcase: types('test', 'testcase'),
    model,
    write: Boolean(permissions.write?.enabled && permissions.write.components?.length),
  };
}
