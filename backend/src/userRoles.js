// ============================================================================
//  userRoles.js — tek rol modeli: kişiye verilmiş roller (UserRole).
//
//   - Kişiye rolü yalnız yönetim konsolu verir. Projedeki etkin rolün tek kaynağı
//     ProjectMember.roleKey'dir; birden çok rol proje içinde birleşmez.
//   - User.roleKey birincil rolün aynasıdır. Ayna ile satırlar uyuşmazsa sonuç dardır:
//     yalnız ayna ve projeden taşınan roller sayılır.
//   - carried = yalnız projeden taşındı: projede seçilir, sistem yetkisi (proje açma) vermez.
//   - 'admin' tek başınadır. 'admin' ve 'yonetici' carried olmaz, üyeliğe yazılmaz.
//   - Kilit sırası her yerde önce proje, sonra kişi satırıdır.
// ============================================================================
import {
  compareRoleKeys,
  isLegacyRole,
  NON_PROJECT_ROLE_KEYS,
  OVERSIGHT_ROLE,
  PROJECT_LEAD_ROLE,
} from './systemRoles.js';
import { activeLeads } from './projectRoles.js';

export const USER_ROLES_MIGRATION_KEY = 'user-roles-v1';

const ADMIN_ROLE = 'admin';
const bad = (message, status = 400, code, extra) =>
  Object.assign(new Error(message), { status, ...(code ? { code } : {}), ...(extra ? { extra } : {}) });

/** server.js hata ara katmanı: bu kodlar ve `extra` alanları yanıta yazılır. */
export const ROLE_ERROR_CODES = Object.freeze([
  'ROLE_NOT_HELD',
  'ROLE_USED_IN_PROJECTS',
  'ROLE_CLOSE_CONFIRM',
  'ROLE_GRANT_REQUIRED',
  'ADMIN_ROLE_EXCLUSIVE',
  'LEGACY_ROLE',
]);

/** Üyeliğe yazılabilen anahtar mı ('admin' ve 'yonetici' hiçbir yolla yazılmaz)? */
export const isProjectRoleKey = (key) => Boolean(key) && key !== OVERSIGHT_ROLE && !NON_PROJECT_ROLE_KEYS.has(key);

/** Prisma select/include parçası: heldRoles bu alanları okur. */
export const ROLE_ROWS = Object.freeze({ select: { roleKey: true, isPrimary: true, carried: true } });

// --- Okuma ---------------------------------------------------------------------
/** Kişinin rolleri [{ roleKey, carried }], birincil önce. `user.roleRows` yüklenmiş olmalıdır. */
export function heldRoles(user) {
  const mirror = user?.roleKey ?? null;
  if (mirror === ADMIN_ROLE) return [{ roleKey: ADMIN_ROLE, carried: false }];
  const rows = (user?.roleRows ?? []).filter((r) => r.roleKey !== ADMIN_ROLE);
  const matches = rows.some((r) => r.isPrimary && !r.carried && r.roleKey === mirror);
  const others = rows.filter(
    (r) => r.roleKey !== mirror && (r.carried ? isProjectRoleKey(r.roleKey) : matches && r.roleKey !== OVERSIGHT_ROLE),
  );
  return [
    ...(mirror ? [{ roleKey: mirror, carried: false }] : []),
    ...others
      .map((r) => ({ roleKey: r.roleKey, carried: r.carried }))
      .sort((a, b) => compareRoleKeys(a.roleKey, b.roleKey)),
  ];
}
export const heldRoleKeys = (user) => heldRoles(user).map((r) => r.roleKey);
/** Yöneticinin verdiği roller (yalnız projeden taşınanlar hariç): sistem yetkisi bunlardan okunur. */
export const grantedRoleKeys = (user) =>
  heldRoles(user)
    .filter((r) => !r.carried)
    .map((r) => r.roleKey);

/** Kişinin projede verilebilen açık rolleri. `openKeys`: açık rol anahtarları. */
export const projectRoleKeys = (user, openKeys) =>
  heldRoleKeys(user).filter((key) => isProjectRoleKey(key) && openKeys.has(key));
/** Projede verilebilen TEK açık rol; yoksa ya da birden çoksa null. */
export function soleProjectRole(user, openKeys) {
  const keys = projectRoleKeys(user, openKeys);
  return keys.length === 1 ? keys[0] : null;
}

export const loadRoleRows = (db, userId) => db.userRole.findMany({ where: { userId }, ...ROLE_ROWS });

/** Kişi satırını FOR SHARE kilitler; etkinliği ve rolleri kilit altında yeniden okur. */
export async function lockRoleHolder(tx, userId, ineligibleCode = 'PROJECT_MEMBER_INELIGIBLE') {
  const [user] = await tx.$queryRaw`
    SELECT id, name, "roleKey", "isActive" FROM "User" WHERE id = ${userId} FOR SHARE`;
  if (!user) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
  if (!user.isActive || user.roleKey === ADMIN_ROLE) throw bad('Bu hesap projede görev alamaz.', 400, ineligibleCode);
  return { ...user, roleRows: await loadRoleRows(tx, userId) };
}

export function assertHeld(user, roleKey) {
  if (!heldRoleKeys(user).includes(roleKey))
    throw bad('Bu kişide seçilen rol yok. Rolü Admin verir.', 400, 'ROLE_NOT_HELD');
}

/** Kişi seçilen rolü taşımalı (carried yeter). Proje kilidinden SONRA çağrılır. */
export async function assertHoldsRole(tx, userId, roleKey, ineligibleCode) {
  const user = await lockRoleHolder(tx, userId, ineligibleCode);
  assertHeld(user, roleKey);
  return user;
}

/** Rol anahtarı -> { people, activePeople, projects, members }. Kişi: UserRole ile aynanın birleşimi. */
export async function roleUsage(db) {
  const [people, members] = await Promise.all([
    db.$queryRaw`
      SELECT held.key, COUNT(*)::int AS people, COUNT(*) FILTER (WHERE held.active)::int AS "activePeople"
      FROM (SELECT r."roleKey" AS key, u.id, u."isActive" AS active
              FROM "UserRole" r JOIN "User" u ON u.id = r."userId"
            UNION
            SELECT u."roleKey", u.id, u."isActive" FROM "User" u WHERE u."roleKey" IS NOT NULL) held
      GROUP BY held.key`,
    db.$queryRaw`
      SELECT COALESCE(m."roleKey", u."roleKey") AS key, COUNT(*)::int AS members,
             COUNT(DISTINCT m."projectId")::int AS projects
      FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId"
      WHERE COALESCE(m."roleKey", u."roleKey") IS NOT NULL
      GROUP BY 1`,
  ]);
  const usage = new Map();
  const at = (key) => {
    if (!usage.has(key)) usage.set(key, { people: 0, activePeople: 0, projects: 0, members: 0 });
    return usage.get(key);
  };
  for (const { key, ...n } of [...people, ...members]) Object.assign(at(key), n);
  return { of: (key) => usage.get(key) ?? { people: 0, activePeople: 0, projects: 0, members: 0 } };
}

/** Rolü herhangi bir yoldan (ayna, UserRole, üyelik) taşıyan herkesin oturumunu düşürür. */
export const revokeRoleHolders = (tx, roleKey) =>
  tx.user.updateMany({
    where: { OR: [{ roleKey }, { roleRows: { some: { roleKey } } }, { memberships: { some: { roleKey } } }] },
    data: { tokenVersion: { increment: 1 } },
  });

// --- Yazma ---------------------------------------------------------------------
/** Birincil rol: admin, yonetici, pm, hâlâ taşınan bugünkü birincil, liste sırası. */
export function primaryOf(granted, current = null) {
  const first = [ADMIN_ROLE, OVERSIGHT_ROLE, PROJECT_LEAD_ROLE, current].find((key) => key && granted.includes(key));
  return first ?? [...granted].sort(compareRoleKeys)[0] ?? null;
}

function stringList(value, field) {
  if (!Array.isArray(value) || value.length > 500 || value.some((v) => typeof v !== 'string' || !v.trim()))
    throw bad(`${field} alanı metinlerden oluşan bir liste olmalıdır.`, 400, 'INVALID_FIELD');
  return [...new Set(value.map((v) => v.trim()))];
}

/** İstek gövdesindeki rol alanları. Rol alanı yoksa null; `roleKey` tek başına eski sözleşmedir. */
export function roleInputOf(body) {
  const { roleKey, roleKeys, grantRoleKeys, removeMemberships } = body;
  if (roleKeys === undefined && grantRoleKeys === undefined && removeMemberships === undefined)
    return roleKey === undefined ? null : { legacy: true, roleKey: roleKey === null ? null : String(roleKey) };
  if (roleKey !== undefined) throw bad('roleKey ile roleKeys birlikte gönderilemez.', 400, 'INVALID_FIELD');
  if (roleKeys === undefined && grantRoleKeys === undefined)
    throw bad('removeMemberships yalnızca rol değişikliğiyle gönderilir.', 400, 'INVALID_FIELD');
  const input = {
    legacy: false,
    roleKeys: roleKeys === undefined ? null : stringList(roleKeys, 'roleKeys'),
    grantRoleKeys: grantRoleKeys === undefined ? [] : stringList(grantRoleKeys, 'grantRoleKeys'),
    removeMemberships: removeMemberships === undefined ? [] : stringList(removeMemberships, 'removeMemberships'),
  };
  if (input.roleKeys?.length === 0) throw bad('En az bir rol seçin.', 400, 'ROLE_REQUIRED');
  return input;
}

async function lockRoles(tx, keys) {
  if (!keys.length) return new Map();
  const rows = await tx.$queryRaw`
    SELECT key, name, "isActive", "isSystem", permissions FROM "SystemRole"
    WHERE key = ANY(${keys}::text[]) ORDER BY key FOR SHARE`;
  return new Map(rows.map((r) => [r.key, r]));
}
const closedRole = () => bad('Rol geçersiz veya devre dışı.', 400, 'INVALID_FIELD');
/** Yalnız bu roller sistem yetkisi taşır; carried farkı diğerlerinde anlamsızdır. */
const givesSystemRights = (role) =>
  role.key === PROJECT_LEAD_ROLE || Boolean(role.permissions?.create_project?.enabled);
const fillable = (user) => (isProjectRoleKey(user.roleKey) ? user.roleKey : null);

/**
 * Yeni rol kümesini hesaplar ve doğrular, YAZMAZ. Değişiklik yoksa null.
 * `user`: kilitli kişi satırı + roleRows; yeni hesapta { roleKey: null, roleRows: [] }.
 * @returns {Promise<null|{legacy,rows,roleKey,roleName,mirrorChanged,changed,from,to,granted}>}
 */
export async function planUserRoles(tx, user, input) {
  if (!input) return null;
  const current = heldRoles(user);
  const mirror = user.roleKey ?? null;
  const plan = (rows, roleKey, roles, extra) => {
    const from = current.map((r) => r.roleKey);
    const to = rows.map((r) => r.roleKey).sort((a, b) => (b === roleKey) - (a === roleKey) || compareRoleKeys(a, b));
    return {
      rows: rows.map((r) => ({ ...r, isPrimary: r.roleKey === roleKey })),
      roleKey,
      roleName: roles.get(roleKey)?.name ?? null,
      mirrorChanged: roleKey !== mirror,
      changed: from.length !== to.length || to.some((key) => !from.includes(key)),
      from,
      to,
      ...extra,
    };
  };

  if (input.legacy) {
    // Eski istemci her kayıtta roleKey yollar: aynı değer ek rollere dokunmaz.
    if (input.roleKey === mirror) return null;
    const own = input.roleKey === null ? [] : [input.roleKey];
    const roles = await lockRoles(tx, own);
    if (own.length && !roles.get(input.roleKey)?.isActive) throw closedRole();
    const members =
      user.id && input.roleKey !== ADMIN_ROLE
        ? await tx.projectMember.findMany({ where: { userId: user.id }, select: { roleKey: true } })
        : [];
    const inProjects = [...new Set(members.map((m) => m.roleKey ?? fillable(user)))].filter(
      (key) => isProjectRoleKey(key) && key !== input.roleKey,
    );
    const known = await lockRoles(tx, inProjects);
    const rows = [
      ...own.map((roleKey) => ({ roleKey, carried: false })),
      ...[...known.keys()].map((roleKey) => ({ roleKey, carried: true })),
    ];
    return plan(rows, input.roleKey, roles, { legacy: true, granted: [] });
  }

  const held = new Map(current.map((r) => [r.roleKey, r]));
  const keys = input.roleKeys ?? [...held.keys()];
  if (keys.includes(ADMIN_ROLE) && keys.length > 1)
    throw bad('Admin rolü başka rolle birlikte verilemez.', 400, 'ADMIN_ROLE_EXCLUSIVE');
  if (input.grantRoleKeys.some((key) => !keys.includes(key)))
    throw bad('grantRoleKeys yalnızca kişinin rollerinden seçilebilir.', 400, 'INVALID_FIELD');
  const grants = new Set(input.grantRoleKeys.filter((key) => held.get(key)?.carried));
  const same = keys.length === held.size && keys.every((key) => held.has(key));
  if (same && !input.grantRoleKeys.length) return null;

  const roles = await lockRoles(tx, keys);
  for (const key of keys) {
    const role = roles.get(key);
    if ((!held.has(key) || grants.has(key)) && !role?.isActive) throw closedRole();
    if (!held.has(key) && isLegacyRole(role)) throw bad('Bu eski rol yeni kişilere verilmiyor.', 400, 'LEGACY_ROLE');
  }
  // Silinmiş bir role ait eski anahtar satıra yazılamaz, listeden düşer.
  const rows = keys
    .filter((key) => roles.has(key))
    .map((roleKey) => ({
      roleKey,
      carried: Boolean(held.get(roleKey)?.carried) && !grants.has(roleKey) && givesSystemRights(roles.get(roleKey)),
    }));
  const granted = rows.filter((r) => !r.carried).map((r) => r.roleKey);
  if (!granted.length)
    throw bad(
      'Kişide başka rol kalmıyor. Yeni proje açma yetkisini verin ya da başka bir rol seçin.',
      400,
      'ROLE_GRANT_REQUIRED',
    );
  return plan(rows, primaryOf(granted, mirror), roles, { legacy: false, granted: [...grants] });
}

const usedInProjects = (projects) =>
  bad('Bu rol kişinin projelerinde kullanılıyor.', 409, 'ROLE_USED_IN_PROJECTS', { projects });

/**
 * Planı yazar (aynayı çağıran yazar). Alınan rolle bulunulan her proje `removeMemberships` içinde
 * olmalıdır; bu projeler ve sonra kişi satırı çağıran tarafından kilitlenmiştir.
 * @returns {Promise<{projectId,roleKey}[]>} silinen üyelikler
 */
export async function writeUserRoles(tx, user, plan, { removeMemberships = [], actorId = null } = {}) {
  // Rolsüz (eski) üyelikler bugünkü rolü saklar: yeni hesap rolü eski projelere sessizce geçmesin.
  if (fillable(user))
    await tx.projectMember.updateMany({ where: { userId: user.id, roleKey: null }, data: { roleKey: user.roleKey } });
  const removed = [];
  if (plan.roleKey !== ADMIN_ROLE) {
    const next = new Set(plan.rows.map((r) => r.roleKey));
    const members = await tx.projectMember.findMany({
      where: { userId: user.id },
      select: { id: true, projectId: true, roleKey: true, project: { select: { name: true } } },
      orderBy: { projectId: 'asc' },
    });
    const used = members.filter((m) =>
      m.roleKey === null ? plan.mirrorChanged && plan.roleKey !== null : !plan.legacy && !next.has(m.roleKey),
    );
    const allowed = new Set(removeMemberships);
    if (used.some((m) => !allowed.has(m.projectId)))
      throw usedInProjects(
        used.map((m) => ({ id: m.projectId, name: m.project.name, roleKey: m.roleKey ?? user.roleKey ?? null })),
      );
    const sole = [];
    for (const m of used) {
      const leads = await activeLeads(tx, m.projectId);
      if (leads.length === 1 && leads[0].userId === user.id) sole.push({ id: m.projectId, name: m.project.name });
    }
    if (sole.length)
      throw Object.assign(
        bad(
          `Kullanıcı ${sole.length} projenin son aktif Proje Yürütücüsü (${sole.map((p) => `"${p.name}"`).join(', ')}). ` +
            'Önce bu projelere başka bir Proje Yürütücüsü atayın.',
          409,
          'LAST_PROJECT_LEAD',
        ),
        { projects: sole },
      );
    for (const m of used) {
      const { count } = await tx.projectMember.deleteMany({ where: { id: m.id } });
      if (!count) continue;
      await tx.editLock.deleteMany({ where: { projectId: m.projectId, userId: user.id } });
      const roleKey = m.roleKey ?? user.roleKey ?? null;
      removed.push({ projectId: m.projectId, roleKey });
      await tx.auditLog.create({
        data: {
          projectId: m.projectId,
          action: 'MEMBER_REMOVE',
          entityType: 'member',
          entityId: m.id,
          field: 'roleKey',
          oldValue: roleKey,
          actor: actorId,
          clearanceLevel: 1,
          message: `Üye çıkarıldı (rolü yönetim konsolundan alındı): "${user.name}" (${user.username}).`,
        },
      });
    }
  }
  await tx.userRole.deleteMany({ where: { userId: user.id, roleKey: { notIn: plan.rows.map((r) => r.roleKey) } } });
  for (const { roleKey, isPrimary, carried } of plan.rows)
    await tx.userRole.upsert({
      where: { userId_roleKey: { userId: user.id, roleKey } },
      create: { userId: user.id, roleKey, isPrimary, carried, createdBy: actorId },
      update: { isPrimary, carried },
    });
  return removed;
}

/**
 * Proje açan kişi o projede bu rolle çalışır; rolü taşımıyorsa yalnız projeden taşınmış olarak yazılır
 * (yeni yetki doğmaz). Üyelik satırından ÖNCE çağrılır.
 */
export async function addCarriedRole(tx, userId, roleKey, { actorId = null, projectId = null } = {}) {
  if (!isProjectRoleKey(roleKey)) throw bad('Bu rol projede verilemez.', 400, 'INVALID_PROJECT_ROLE');
  const user = await lockRoleHolder(tx, userId);
  if (heldRoleKeys(user).includes(roleKey)) return false;
  await tx.userRole.upsert({
    where: { userId_roleKey: { userId, roleKey } },
    create: { userId, roleKey, carried: true, createdBy: actorId },
    update: { isPrimary: false, carried: true },
  });
  await tx.systemAuditLog.create({
    data: { userId: actorId, action: 'user.role.carried', metadata: { targetUserId: userId, roleKey, projectId } },
  });
  return true;
}

// --- Açılış uzlaştırması ----------------------------------------------------------
/**
 * Her açılışta çalışır, tekrarı zararsızdır: kişinin rolleri = hesap rolü ∪ üyeliklerindeki roller.
 * Ayna uymuyorsa (eski sürümde verilmiş karar) ek roller silinir. tokenVersion değişmez.
 * JOIN "SystemRole": silinmiş bir role ait eski anahtar açılışı durdurmaz, sayılır.
 */
export async function reconcileUserRoles(prisma, { log = () => {} } = {}) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('user-roles'))`;
      const nullMembersFilled = await tx.$executeRaw`
        UPDATE "ProjectMember" m SET "roleKey" = u."roleKey" FROM "User" u
        WHERE u.id = m."userId" AND m."roleKey" IS NULL
          AND u."roleKey" IS NOT NULL AND u."roleKey" NOT IN ('admin', 'yonetici')`;
      // Aynası uymayan kişi: bilinen hesap rolünde bütün satırlar, yoksa yalnız verilmiş roller silinir.
      await tx.$executeRaw`
        DELETE FROM "UserRole" r USING "User" u LEFT JOIN "SystemRole" s ON s.key = u."roleKey"
        WHERE r."userId" = u.id AND (s.key IS NOT NULL OR NOT r.carried)
          AND NOT EXISTS (SELECT 1 FROM "UserRole" p WHERE p."userId" = u.id
            AND p."isPrimary" AND NOT p.carried AND p."roleKey" = u."roleKey")`;
      const users = await tx.$executeRaw`
        INSERT INTO "UserRole" ("userId", "roleKey", "isPrimary", carried)
        SELECT u.id, s.key, true, false FROM "User" u JOIN "SystemRole" s ON s.key = u."roleKey"
        ON CONFLICT DO NOTHING`;
      const carried = await tx.$executeRaw`
        INSERT INTO "UserRole" ("userId", "roleKey", "isPrimary", carried)
        SELECT DISTINCT m."userId", s.key, false, true
        FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId" JOIN "SystemRole" s ON s.key = m."roleKey"
        WHERE s.key NOT IN ('admin', 'yonetici') AND u."roleKey" IS DISTINCT FROM 'admin'
        ON CONFLICT DO NOTHING`;
      const result = { users, carried, nullMembersFilled };
      if (!(await tx.systemMigration.findUnique({ where: { key: USER_ROLES_MIGRATION_KEY } }))) {
        const [{ skippedUnknown }] = await tx.$queryRaw`
          SELECT ((SELECT COUNT(*) FROM "User" u WHERE u."roleKey" IS NOT NULL
                     AND NOT EXISTS (SELECT 1 FROM "SystemRole" s WHERE s.key = u."roleKey"))
                + (SELECT COUNT(*) FROM "ProjectMember" m WHERE m."roleKey" IS NOT NULL
                     AND NOT EXISTS (SELECT 1 FROM "SystemRole" s WHERE s.key = m."roleKey"))
          )::int AS "skippedUnknown"`;
        const carriedCapability = await tx.$queryRaw`
          SELECT r."userId", r."roleKey" FROM "UserRole" r JOIN "SystemRole" s ON s.key = r."roleKey"
          WHERE r.carried AND (s.key = 'pm' OR s.permissions #>> '{create_project,enabled}' = 'true')
          ORDER BY r."userId", r."roleKey"`;
        const metadata = { ...result, skippedUnknown, carriedCapability };
        await tx.systemAuditLog.create({ data: { userId: null, action: 'migration.user_roles', metadata } });
        await tx.systemMigration.create({ data: { key: USER_ROLES_MIGRATION_KEY } });
        log(metadata);
        return { ...metadata, first: true };
      }
      return { ...result, first: false };
    },
    { maxWait: 10000, timeout: 300000 },
  );
}
