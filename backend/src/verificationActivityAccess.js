import { Prisma } from '@prisma/client';
import { currentClearance, MAX_DATA_LEVEL, withAccessScope } from './access.js';
import { bad } from './chainCommon.js';
import { getModel, setCurrentModel } from './dataModel.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { oversightMember, resolveProjectRole } from './projectRoles.js';
import { ACTIVITY_ENTITY } from './verificationActivityModel.js';

const S = Prisma.sql;
const activityLevel = (req) => Math.min(currentClearance() ?? 0, req.auth?.clearanceLevel ?? MAX_DATA_LEVEL);

export function activityReadScope(req, perms) {
  const components = perms?.read?.components;
  return {
    projectId: req.projectAccess?.projectId ?? null,
    actorId: req.auth?.userId ?? null,
    canReadIngestion: permits(perms, 'read') && permits(perms, 'ingest_document'),
    tokenVersion: req.auth?.tv ?? 0,
    expiresAt: req.auth?.exp ?? null,
    level: activityLevel(req),
    types: allowedTypes(perms, 'read', 'requirement'),
    components: permits(perms, 'read') && Array.isArray(components) ? components : [],
  };
}

/** Bind a write to access read under the project lock and held through commit. */
export async function verificationWriteAccess(tx, req) {
  const pid = req.params.pid;
  let [actor] = await tx.$queryRaw`
    SELECT COALESCE(m."roleKey", u."roleKey") AS "roleKey"
    FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId"
    WHERE m."projectId" = ${pid} AND u.id = ${req.auth.userId}
      AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin'
    FOR SHARE OF m, u`;
  if (!actor) {
    // 2.3: uye olmayan Yonetici (whatIfAccess.requestAfterLock ile ayni kural).
    const o = await oversightMember(tx, pid, req.auth.userId, { lock: true });
    if (o) actor = { roleKey: o.roleKey };
  }
  if (!actor) throw bad('Bu projeye erişim yetkiniz yok.', 403, 'PROJECT_ACCESS_DENIED');
  const [role] = await tx.$queryRaw`SELECT permissions FROM "SystemRole"
    WHERE key = ${actor.roleKey} AND key <> 'admin' AND "isActive" FOR SHARE`;
  const perms = role?.permissions ?? {};
  setCurrentModel(await getModel(tx, pid));
  return { perms, scope: activityReadScope(req, perms) };
}

// The report middleware authorizes the request before opening its repeatable
// read. Resolve the actor in that snapshot and retain only grants common to
// both scopes before loading any graph rows or private evidence.
export async function withMatrixReadScope(tx, req, requiredComponents, read) {
  const projectId = req.params.pid;
  const access = await resolveProjectRole(tx, projectId, req.auth.userId);
  const requested = await userPermissions(tx, req);
  const components = (requested.read?.components ?? []).filter((component) =>
    permits(access?.permissions, 'read', component),
  );
  if (
    !access?.user.isActive ||
    access.user.roleKey === 'admin' ||
    !requiredComponents.some((component) => components.includes(component))
  )
    throw bad('Bu işlem için okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return withAccessScope(activityLevel(req), async () => {
    setCurrentModel(await getModel(tx, projectId));
    return read({ read: { enabled: true, components } });
  });
}

// The live requirement and evidence joins are shared by every activity projection.
export const activitySourceJoins = S`
  JOIN "Requirement" r ON r."projectId" = v."projectId" AND r.id = v."requirementId"
  JOIN "ProjectDocument" d ON d."projectId" = v."projectId" AND d.id = v."evidenceDocumentId"`;

// A streamed export reuses its initial request scope. Recheck the same reader
// in every SQL snapshot so a later page cannot outlive a component grant.
function currentReader(scope, withActivity) {
  const sourceTypes = withActivity ? S`ARRAY[r.type, v."requirementType"]` : S`ARRAY[r.type]`;
  // 2.3: uye olmayan Yonetici ('yonetici' sistem rolu) proje erisim denetimindeki kuralla okur.
  return S`EXISTS (
    SELECT 1 FROM "User" u LEFT JOIN "ProjectMember" m ON m."projectId" = ${scope.projectId} AND m."userId" = u.id
    JOIN "SystemRole" role ON role.key = COALESCE(m."roleKey", u."roleKey")
    CROSS JOIN LATERAL (SELECT ARRAY(SELECT jsonb_array_elements_text(role.permissions->'read'->'components')) AS components) granted
    WHERE u.id = ${scope.actorId} AND (m.id IS NOT NULL OR u."roleKey" = 'yonetici')
      AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' AND role.key <> 'admin' AND role."isActive"
      AND role.permissions->'read'->>'enabled' = 'true'
      AND ${sourceTypes} <@ gitsis_what_if_grants(${scope.projectId}::text, 'requirement', granted.components)
      ${withActivity ? S`AND v."permissionComponent" = ANY(granted.components)` : Prisma.empty}
  )`;
}

export function activityRequirementVisible(scope, withActivity = false) {
  const { projectId, level, types, components } = scope;
  return S`r."projectId" = ${projectId} AND r."deletedAt" IS NULL
    AND r."clearanceLevel" <= ${level} AND r.type = ANY(${types}::text[])
    AND gitsis_verification_requirement_component(r."projectId", r.type) = ANY(${components}::text[])
    AND ${currentReader(scope, withActivity)}`;
}

export function activityVisible(scope) {
  return S`v."projectId" = ${scope.projectId} AND ${activityRequirementVisible(scope, true)}
    AND v."permissionComponent" = ANY(${scope.components}::text[])
    AND v."requirementType" = ANY(${scope.types}::text[])
    AND gitsis_verification_requirement_component(v."projectId", v."requirementType") = ANY(${scope.components}::text[])
    AND v."clearanceLevel" <= ${scope.level} AND d."clearanceLevel" <= ${scope.level}`;
}

export function activityAuditVisible(scope) {
  return S`(a."entityType" IS DISTINCT FROM ${ACTIVITY_ENTITY} OR EXISTS (
    SELECT 1 FROM "VerificationActivityAuditScope" s
    JOIN "RequirementVerificationActivity" v ON v."projectId" = s."projectId" AND v.id = s."activityId"
    ${activitySourceJoins}
    WHERE s."projectId" = a."projectId" AND s."auditId" = a.id AND v.id = a."entityId"
      AND ${activityVisible(scope)}
  ))`;
}
