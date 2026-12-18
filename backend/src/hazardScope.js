import { currentClearance, MAX_DATA_LEVEL, withAccessScope } from './access.js';
import { allowedTypes, permits } from './permissions.js';
import { currentModel, getModel, setCurrentModel } from './dataModel.js';
import { HAZARD_PERMISSION_KEY, PROJECT_LEAD_ROLE } from './systemRoles.js';
import { actorOf, assertUuid, bad } from './chainCommon.js';
import { hazardProjectOf } from './hazardQueries.js';
import { oversightMember } from './projectRoles.js';

export const hazardLevel = () => currentClearance() ?? 1;

export function canReadHazards(perms, lead, model = currentModel()) {
  return (
    lead ||
    model.typesOf('requirement').some((type) => permits(perms, 'read', model.componentKeyOf('requirement', type)))
  );
}

/** Hold current authorization through a hazard-related project transaction. */
export async function withHazardAccess(tx, req, { manage = false }, effect) {
  const pid = req.params.pid;
  const actorId = actorOf(req);
  let [member] = await tx.$queryRaw`
    SELECT u."tokenVersion", COALESCE(m."roleKey", u."roleKey") AS "roleKey"
      FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId"
      WHERE m."projectId" = ${pid} AND u.id = ${actorId}
        AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' FOR SHARE OF m, u`;
  if (!member) {
    // 2.3: uye olmayan Yonetici (proje erisim denetimiyle ayni kural; whatIfAccess.requestAfterLock).
    const o = await oversightMember(tx, pid, actorId, { lock: true });
    if (o) member = { tokenVersion: o.user.tokenVersion, roleKey: o.roleKey };
  }
  if (!member) throw bad('Bu projeye erişim yetkiniz yok.', 403, 'PROJECT_ACCESS_DENIED');
  if ((req.auth.tv ?? 0) !== member.tokenVersion) throw bad('Oturum geçersiz.', 401, 'SESSION_REVOKED');
  const [role] = await tx.$queryRaw`
    SELECT permissions FROM "SystemRole" WHERE key = ${member.roleKey} AND key <> 'admin' AND "isActive" FOR SHARE`;
  const perms = role?.permissions ?? {};
  const lead = Boolean(role) && member.roleKey === PROJECT_LEAD_ROLE;
  const model = await getModel(tx, pid);
  if (!canReadHazards(perms, lead, model) || (manage && !(lead || permits(perms, HAZARD_PERMISSION_KEY))))
    throw bad('Tehlike kaydını değiştirme yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const project = await hazardProjectOf(tx, pid);
  if (!project?.hazardsEnabled)
    throw bad('Tehlike / risk modülü bu projede kapalı.', 409, 'HAZARDS_DISABLED', { enabled: false });
  return withAccessScope(Math.min(hazardLevel(), req.auth.clearanceLevel ?? MAX_DATA_LEVEL), () => {
    setCurrentModel(model);
    return effect({ perms, project, lead, roleKey: member.roleKey });
  });
}

export function withHazardManager(tx, req, effect) {
  return withHazardAccess(tx, req, { manage: true }, effect);
}

export function hazardLinkFilter(query) {
  if (query.requirementId !== undefined && query.testCaseId !== undefined)
    throw bad('Bir bağlı öğe seçin.', 400, 'INVALID_FIELD');
  if (query.requirementId !== undefined)
    return { entityType: 'requirement', entityId: assertUuid(query.requirementId, 'requirementId') };
  if (query.testCaseId !== undefined)
    return { entityType: 'testcase', entityId: assertUuid(query.testCaseId, 'testCaseId') };
  return null;
}

function endpointScope(projectId, perms, entityType) {
  return { projectId, type: { in: allowedTypes(perms, 'read', entityType) }, clearanceLevel: { lte: hazardLevel() } };
}

export function findReadableHazardEndpoint(db, projectId, perms, { entityType, entityId }, { deleted = false } = {}) {
  const table = entityType === 'requirement' ? db.requirement : entityType === 'testcase' ? db.testCase : null;
  if (!table) return null;
  return table.findFirst({
    where: {
      ...endpointScope(projectId, perms, entityType),
      id: entityId,
      deletedAt: deleted ? undefined : null,
    },
    select: { id: true, text_id: true, type: true },
  });
}

export async function visibleHazardEndpoints(db, projectId, perms, links) {
  const load = async (table, entityType, extra) => {
    const ids = [
      ...new Set(
        links
          .filter(
            (link) =>
              link.projectId === projectId && link.clearanceLevel <= hazardLevel() && link.entityType === entityType,
          )
          .map((link) => link.entityId),
      ),
    ];
    if (!ids.length) return new Map();
    // Readable tombstones are kept solely so the relationship can be identified and removed.
    const rows = await table.findMany({
      where: { ...endpointScope(projectId, perms, entityType), id: { in: ids }, deletedAt: undefined },
      select: { id: true, text_id: true, title: true, type: true, deletedAt: true, ...extra },
    });
    return new Map(rows.map((row) => [row.id, row]));
  };
  const [reqs, tests] = await Promise.all([
    load(db.requirement, 'requirement', { status: true, attributes: true }),
    load(db.testCase, 'testcase', { verificationStatus: true }),
  ]);
  return { reqs, tests };
}

export function visibleHazardLinks(projectId, links, items) {
  const visible = [];
  for (const link of links) {
    if (link.projectId !== projectId || link.clearanceLevel > hazardLevel()) continue;
    const rows = link.entityType === 'requirement' ? items.reqs : link.entityType === 'testcase' ? items.tests : null;
    const row = rows?.get(link.entityId);
    if (row) visible.push({ link, row });
  }
  return { visible, partial: visible.length !== links.length };
}

export function hazardTrashPage(query) {
  const bounded = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^\d{1,7}$/.test(value) || Number(value) > max)
      throw bad('Geçersiz sayfalama.', 400, 'INVALID_PAGINATION');
    return Number(value);
  };
  const offset = bounded(query.offset, 0, 1_000_000);
  const limit = bounded(query.limit, 25, 100);
  if (!limit) throw bad('Geçersiz sayfalama.', 400, 'INVALID_PAGINATION');
  return { offset, limit };
}
