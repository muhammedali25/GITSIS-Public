// ============================================================================
//  projectRoles.js — Faz 0 (Karar 4; Y-1, Y-6): proje bazli rol ve erisim.
//
//  Kurallar (tek dogruluk kaynagi):
//   - Rol UYELIGE baglidir: ProjectMember.roleKey (SystemRole.key; SystemRole
//     rol SABLONLARI katalogudur). Bir kisi bir projede proje lideri, digerinde
//     sistem muhendisi, ucuncusunde test sorumlusu olabilir.
//   - Proje icindeki ETKIN rol = uyelik.roleKey; NULL (goc oncesi satir) ise
//     User.roleKey'e duser — migrateProjectRoles bu satirlari kalici doldurur.
//   - Projeye kisinin TASIDIGI rollerden biri yazilir (userRoles.js). SISTEM
//     seviyesi yetenekler (proje acma = create_project) yoneticinin verdigi
//     rollerden gelir; User.roleKey birincil rolun aynasidir.
//   - Proje lideri = proje rolu 'pm'. Her projede en az bir AKTIF proje lideri
//     kalmalidir (son lideri cikarma / dusurme / pasiflestirme 409
//     LAST_PROJECT_LEAD). Admin, lidersiz projeye yeni lider atayabilir
//     (POST /api/admin/projects/:projectId/lead) ama proje icerigini okuyamaz.
//   - 'admin' proje rolu olamaz; admin sistem rolundeki kullanici projeye
//     erisemez (AUTH-31, guard).
//   - Gizlilik (clearance) kurallari degismez; ayrica uygulanir.
// ============================================================================
import { PROJECT_LEAD_ROLE, NON_PROJECT_ROLE_KEYS, OVERSIGHT_ROLE } from './systemRoles.js';
import { grantedRoleKeys, loadRoleRows } from './userRoles.js';

export { PROJECT_LEAD_ROLE };

export const MIGRATION_KEY = 'project-roles-v1';

const bad = (msg, status = 400, code) => Object.assign(new Error(msg), { status, ...(code ? { code } : {}) });

/** Uyeligin etkin proje rol anahtari (NULL uyelik rolu -> kullanicinin varsayilan rolu). */
export function effectiveRoleKey(member, user) {
  return member?.roleKey ?? user?.roleKey ?? null;
}

/** Aktif rollerin anahtar -> satir haritasi. */
export async function activeRoleMap(db) {
  const roles = await db.systemRole.findMany({ where: { isActive: true } });
  return new Map(roles.map((r) => [r.key, r]));
}

/** Bir rol anahtarinin PROJE icindeki izinleri (admin / pasif / bilinmeyen -> bos). */
export function projectRolePermissions(roleByKey, key) {
  if (!key || NON_PROJECT_ROLE_KEYS.has(key)) return {};
  return roleByKey.get(key)?.permissions || {};
}

/** Approve izni o bilesende acik mi? (saf) */
export function canApproveComponent(perms, componentKey) {
  const p = perms?.approve;
  return Boolean(p?.enabled) && Array.isArray(p.components) && p.components.includes(componentKey);
}

/**
 * 2.3: Üye olmayan Yönetici (sistem rolü 'yonetici') için proje rolü; proje erişim
 * denetimiyle (projectAccessGuard) aynı kural. Diğer herkes için null.
 */
async function oversightRole(db, projectId, userId) {
  const m = await oversightMember(db, projectId, userId);
  if (!m) return null;
  const role = await db.systemRole.findUnique({ where: { key: OVERSIGHT_ROLE } });
  return {
    roleKey: OVERSIGHT_ROLE,
    roleName: role?.name ?? 'Yönetici',
    permissions: role?.isActive ? role.permissions || {} : {},
    isProjectLead: false,
    member: null,
    user: m.user,
  };
}

/**
 * Kullanicinin projedeki rolunu cozer (uyelik yoksa null; üye olmayan Yönetici için 'yonetici' rolü).
 * @returns {Promise<null|{roleKey,roleName,permissions,isProjectLead,member,user}>}
 */
export async function resolveProjectRole(db, projectId, userId) {
  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    include: { user: { select: { id: true, name: true, roleKey: true, isActive: true } } },
  });
  if (!member || !member.user) return oversightRole(db, projectId, userId);
  const key = effectiveRoleKey(member, member.user);
  const role = key && !NON_PROJECT_ROLE_KEYS.has(key) ? await db.systemRole.findUnique({ where: { key } }) : null;
  const active = role && role.isActive;
  return {
    roleKey: key,
    roleName: role?.name ?? key,
    permissions: active ? role.permissions || {} : {},
    isProjectLead: key === PROJECT_LEAD_ROLE,
    member,
    user: member.user,
  };
}

/** Proje rolu olarak atanabilir mi? Gecerliyse SystemRole satirini doner, degilse 400. */
export async function assertAssignableRole(db, roleKey) {
  if (typeof roleKey !== 'string' || !roleKey.trim()) throw bad('roleKey alanı zorunludur.', 400, 'ROLE_REQUIRED');
  const key = roleKey.trim();
  if (NON_PROJECT_ROLE_KEYS.has(key)) throw bad('Admin rolü projede verilemez.', 400, 'INVALID_PROJECT_ROLE');
  // 2.3: Yönetici sistem düzeyinde bir gözetim rolüdür; projeye üye rolü olarak verilmez.
  if (key === 'yonetici')
    throw bad('Yönetici rolü projede verilemez. Bütün projeleri zaten görür.', 400, 'INVALID_PROJECT_ROLE');
  const role = await db.systemRole.findUnique({ where: { key } });
  if (!role || !role.isActive) throw bad('Geçersiz veya pasif rol.', 400, 'INVALID_PROJECT_ROLE');
  return role;
}

/** Projenin AKTIF proje liderleri (admin sistem rolundekiler sayilmaz: projeye erisemezler). */
export async function activeLeads(db, projectId) {
  const rows = await db.projectMember.findMany({
    where: { projectId },
    include: { user: { select: { id: true, name: true, username: true, roleKey: true, isActive: true } } },
  });
  return rows.filter(
    (m) =>
      m.user &&
      m.user.isActive !== false &&
      m.user.roleKey !== 'admin' &&
      effectiveRoleKey(m, m.user) === PROJECT_LEAD_ROLE,
  );
}

export const lastLeadError = (projectName) =>
  bad(
    `Projenin son aktif Proje Yürütücüsü${projectName ? ` ("${projectName}")` : ''} çıkarılamaz, rolü düşürülemez veya hesabı pasifleştirilemez. ` +
      'Önce başka bir üyeye Proje Yürütücüsü rolü verin.',
    409,
    'LAST_PROJECT_LEAD',
  );

/**
 * userId'nin projeden cikarilmasi / lider olmaktan cikmasi / erisimini
 * kaybetmesi projeyi lidersiz birakir mi? Birakiyorsa 409 LAST_PROJECT_LEAD.
 */
export async function assertNotLastLead(db, projectId, userId) {
  const leads = await activeLeads(db, projectId);
  if (!leads.some((m) => m.userId === userId)) return; // zaten aktif lider degil
  if (leads.length > 1) return;
  const p = await db.project.findUnique({ where: { id: projectId }, select: { name: true } });
  throw lastLeadError(p?.name);
}

/**
 * Kullanici pasiflestirilir / silinir / admin yapilirsa SON aktif lideri
 * oldugu projeler (bos dizi = engel yok).
 */
export async function projectsWhereSoleLead(db, userId) {
  const mine = await db.projectMember.findMany({ where: { userId }, select: { projectId: true } });
  const out = [];
  for (const { projectId } of mine) {
    const leads = await activeLeads(db, projectId);
    if (leads.length === 1 && leads[0].userId === userId) {
      const p = await db.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
      if (p) out.push(p);
    }
  }
  return out;
}

// --- Sistem seviyesi yetenekler ----------------------------------------------
/** { createProject, projectDeletions, admin }: yoneticinin VERDIGI rollerden (projeden tasinan sayilmaz). */
export async function capabilitiesOf(db, user) {
  if (user?.roleKey === 'admin') return { createProject: false, projectDeletions: false, admin: true };
  if (!user?.id) return { createProject: false, projectDeletions: false, admin: false };
  const granted = grantedRoleKeys({ ...user, roleRows: await loadRoleRows(db, user.id) });
  const roles = granted.length
    ? await db.systemRole.findMany({
        where: { key: { in: granted }, isActive: true },
        select: { permissions: true },
      })
    : [];
  return {
    createProject: roles.some((r) => Boolean(r.permissions?.create_project?.enabled)),
    projectDeletions: granted.includes(PROJECT_LEAD_ROLE),
    admin: false,
  };
}

// --- Kod oneki onerisi (Y-8) -------------------------------------------------
const TR_ASCII = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };

/**
 * Proje adindan ASCII buyuk harf bas harfler (<= 8). Tek kelimede (ya da
 * bas harfler 2'den kisa kalirsa) ilk kelimenin ilk 4 harfi. Bos -> 'PRJ'.
 * Ornek: "Veri Analiz Modulu" -> "VAM".
 */
export function suggestCodePrefix(name) {
  const ascii = String(name ?? '')
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_ASCII[c])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
  const words = ascii.split(/[^A-Z0-9]+/).filter(Boolean);
  if (!words.length) return 'PRJ';
  let out = words.length >= 2 ? words.map((w) => w[0]).join('') : '';
  if (out.length < 2) out = words[0].slice(0, 4);
  return out.slice(0, 8);
}

// --- Veri gocu (idempotent, SystemMigration defteri) --------------------------
/**
 * Faz 0 veri gocu — kayipsiz ve otomatik:
 *  1) roleKey'i NULL olan her ProjectMember -> kullanicinin O ANKI User.roleKey'i
 *     (NULL ise NULL kalir: eskiden de izinsizdi; admin ise 'admin' kopyalanir
 *     ama proje rolu olarak izin vermez, raporda isaretlenir).
 *  2) Her projede en az bir proje lideri (etkin rol 'pm'):
 *     a) projeyi olusturan (PROJECT_CREATE denetim satirinin aktoru), aktif ve
 *        admin degilse -> uye yapilir/yukseltilir;
 *     b) yoksa: PM sistem rolundeki MEVCUT uyeler zaten lider sayilir;
 *     c) hic PM uye yoksa: en eski olusturulmus aktif PM kullanici.
 *     Hicbiri yoksa proje lidersiz kalir (admin atar) — raporda.
 *  Uye OLMAYAN PM'ler projelere sessizce EKLENMEZ (aksi halde Y-1/Y-6 hatasi
 *  kalici olurdu). Her proje icin sistem denetimine bir satir
 *  (migration.project_roles) yazilir; defter anahtari: 'project-roles-v1'.
 * @returns {Promise<{skipped:boolean, membersBackfilled:number, report:object[]}>}
 */
export async function migrateProjectRoles(prisma, { log = () => {} } = {}) {
  const done = await prisma.systemMigration.findUnique({ where: { key: MIGRATION_KEY } });
  if (done) {
    log(`[project-roles] defterde '${MIGRATION_KEY}' var — atlandi.`);
    return { skipped: true, membersBackfilled: 0, report: [] };
  }
  return prisma.$transaction(
    async (tx) => {
      // Esz. iki goc kosusu ayni anda calismasin.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('migration:project-roles-v1'))`;
      if (await tx.systemMigration.findUnique({ where: { key: MIGRATION_KEY } })) {
        return { skipped: true, membersBackfilled: 0, report: [] };
      }
      // 1) Uyelik rolu = kullanicinin mevcut sistem rolu (tek SQL, kayipsiz).
      const membersBackfilled = await tx.$executeRaw`
        UPDATE "ProjectMember" m SET "roleKey" = u."roleKey"
        FROM "User" u
        WHERE u."id" = m."userId" AND m."roleKey" IS NULL AND u."roleKey" IS NOT NULL`;

      const projects = await tx.project.findMany({ select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });
      const earliestPm = await tx.user.findFirst({
        where: { roleKey: PROJECT_LEAD_ROLE, isActive: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, username: true },
      });
      const report = [];
      for (const p of projects) {
        const members = await tx.projectMember.findMany({
          where: { projectId: p.id },
          include: { user: { select: { id: true, name: true, username: true, roleKey: true, isActive: true } } },
        });
        const adminRoleMembers = members.filter((m) => m.roleKey === 'admin').map((m) => m.user?.username);
        const create = await tx.auditLog.findFirst({
          where: { projectId: p.id, action: 'PROJECT_CREATE' },
          orderBy: { createdAt: 'asc' },
          select: { actor: true },
        });
        const creator = create?.actor
          ? await tx.user.findUnique({
              where: { id: create.actor },
              select: { id: true, name: true, username: true, roleKey: true, isActive: true },
            })
          : null;
        const isLead = (m) =>
          m.user && m.user.isActive !== false && m.user.roleKey !== 'admin' && m.roleKey === PROJECT_LEAD_ROLE;
        let rule;
        let leads;
        const promote = async (user) => {
          const existing = members.find((m) => m.userId === user.id);
          if (existing) {
            await tx.projectMember.update({ where: { id: existing.id }, data: { roleKey: PROJECT_LEAD_ROLE } });
          } else {
            await tx.projectMember.create({ data: { projectId: p.id, userId: user.id, roleKey: PROJECT_LEAD_ROLE } });
          }
          await tx.auditLog.create({
            data: {
              projectId: p.id,
              action: existing ? 'MEMBER_ROLE_CHANGE' : 'MEMBER_ADD',
              entityType: 'member',
              entityId: user.id,
              field: 'roleKey',
              oldValue: existing ? (existing.roleKey ?? null) : null,
              newValue: PROJECT_LEAD_ROLE,
              actor: null,
              clearanceLevel: 1,
              message: `Göç (project-roles-v1): "${user.name}" (${user.username}) proje lideri yapıldı.`,
            },
          });
          return { userId: user.id, username: user.username, added: !existing };
        };
        if (creator && creator.isActive && creator.roleKey !== 'admin') {
          rule = 'creator';
          const already = members.find((m) => m.userId === creator.id && isLead(m));
          leads = already
            ? [{ userId: creator.id, username: creator.username, added: false, unchanged: true }]
            : [await promote(creator)];
        } else if (members.some(isLead)) {
          rule = 'existing_pm_members';
          leads = members.filter(isLead).map((m) => ({ userId: m.userId, username: m.user.username, unchanged: true }));
        } else if (earliestPm) {
          rule = 'earliest_active_pm';
          leads = [await promote(earliestPm)];
        } else {
          rule = 'none_orphaned';
          leads = [];
        }
        const entry = {
          projectId: p.id,
          projectName: p.name,
          rule,
          leads,
          memberCount: members.length + leads.filter((l) => l.added).length,
          ...(adminRoleMembers.length ? { adminRoleMembers } : {}),
        };
        report.push(entry);
        await tx.systemAuditLog.create({ data: { userId: null, action: 'migration.project_roles', metadata: entry } });
      }
      await tx.systemAuditLog.create({
        data: {
          userId: null,
          action: 'migration.project_roles.summary',
          metadata: {
            key: MIGRATION_KEY,
            projects: projects.length,
            membersBackfilled: Number(membersBackfilled),
            orphaned: report.filter((r) => r.rule === 'none_orphaned').map((r) => r.projectId),
          },
        },
      });
      await tx.systemMigration.create({ data: { key: MIGRATION_KEY } });
      for (const r of report) {
        log(
          `[project-roles] ${r.projectName} (${r.projectId}): kural=${r.rule} lider=${
            r.leads.map((l) => `${l.username}${l.added ? '+' : ''}`).join(',') || '-'
          }`,
        );
      }
      log(`[project-roles] uyelik rolu doldurulan satir: ${Number(membersBackfilled)}; proje: ${projects.length}`);
      return { skipped: false, membersBackfilled: Number(membersBackfilled), report };
    },
    { maxWait: 10000, timeout: 300000 },
  );
}

/**
 * 2.3: üyelik bulunamadığında Yönetici için üyelik yerine geçen satır. Üyelik satırı
 * bekleyen yardımcılar (arka plan işi, kalite taraması, değişiklik talebi, ya-olursa) aynı
 * biçimi alır: { id: null, roleKey: 'yonetici', user }. Yönetici değilse null.
 * `lock`: işlem içinde kullanıcı satırını FOR SHARE kilitler (üyelik kilidinin karşılığı).
 */
export async function oversightMember(db, projectId, userId, { lock = false } = {}) {
  if (lock) await db.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR SHARE`;
  const [user, project] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        username: true,
        roleKey: true,
        isActive: true,
        tokenVersion: true,
        mustChangePassword: true,
        authProvider: true,
      },
    }),
    db.project.count({ where: { id: projectId } }),
  ]);
  if (!project || !user || user.isActive === false || user.roleKey !== OVERSIGHT_ROLE) return null;
  return { id: null, roleKey: OVERSIGHT_ROLE, user };
}
