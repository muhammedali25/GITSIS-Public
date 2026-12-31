// ============================================================================
//  permissions.js  —  Sunucu tarafi izin matrisi zorlamasi (AUTHZ-01/02).
//  12 kademeli izin matrisi (frontend/src/utils/permissions.js) artik yalniz
//  arayuzde degil, proje-kapsamli veri uclarinda da uygulanir.
//
//  Kurallar:
//   - Rol HER istekte DB'den cozulur (resolveUserRole); token'daki roleKey'e
//     yetki icin guvenilmez. Cozum istek boyunca req uzerinde onbelleklenir
//     (istek basina en fazla 2 ek sorgu: User + SystemRole).
//   - PM (roleKey='pm') de matris uzerinden degerlendirilir (PM rolunun
//     izinleri ALL_PERMS oldugu icin pratikte her sey aciktir).
//   - Izin `enabled` olmalidir; componentKey verilmisse izin `components`
//     listesi o anahtari icermelidir. componentKey null ise `enabled` yeter.
//   - Proje uyeligi (IDOR) app.param('pid', projectAccessGuard) ile ayrica
//     denetlenir; bu modul yalniz ROL izinlerini denetler.
//   - Faz 0 (Karar 4): PROJE baglaminda (guard req.projectAccess'i doldurdu)
//     rol, kullanicinin O PROJEDEKI uyelik rolunden (ProjectMember.roleKey)
//     cozulur. Proje disi uclarda (or. /api/auth/me) sistem rolu (User.roleKey).
// ============================================================================
import { resolveUserRole, PROJECT_LEAD_ROLE, NON_PROJECT_ROLE_KEYS } from './systemRoles.js';
import { componentKeyOf, currentModel } from './dataModel.js';

const forbidden = (msg = 'Bu işlem için yetkiniz yok.') =>
  Object.assign(new Error(msg), { status: 403, code: 'PERMISSION_DENIED' });

const ROLE_CACHE = Symbol('resolvedRole');

/** Carry a locked project role into the ordinary request-based validators. */
export function requestWithProjectRole(req, projectId, role, clearanceLevel, model) {
  const scoped = Object.create(req);
  scoped.auth = { ...req.auth, clearanceLevel };
  scoped.projectAccess = { ...req.projectAccess, projectId, roleKey: role.roleKey };
  scoped.dataModel = model;
  scoped[ROLE_CACHE] = {
    key: role.roleKey,
    name: role.roleName,
    permissions: role.permissions,
    scope: 'project',
    projectId,
    isProjectLead: role.isProjectLead,
    userId: role.user.id,
  };
  return scoped;
}

/** Oturum kullanicisinin rolunu DB'den cozer (istek icinde onbellekli). */
export async function resolveRequestRole(prisma, req) {
  if (req[ROLE_CACHE]) return req[ROLE_CACHE];
  const userId = req.auth?.userId;
  if (!userId) throw Object.assign(new Error('Geçersiz kimlik.'), { status: 401 });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, roleKey: true, isActive: true },
  });
  if (!user || user.isActive === false)
    throw Object.assign(new Error('Kullanıcı bulunamadı veya devre dışı.'), { status: 401 });
  const access = req.projectAccess;
  if (access) {
    // Proje rolu: admin / pasif / bilinmeyen anahtar izin VERMEZ.
    const key = access.roleKey;
    const sr = key && !NON_PROJECT_ROLE_KEYS.has(key) ? await prisma.systemRole.findUnique({ where: { key } }) : null;
    const ok = sr && sr.isActive;
    req[ROLE_CACHE] = {
      key: ok ? sr.key : (key ?? 'developer'),
      name: ok ? sr.name : (key ?? 'Developer'),
      permissions: ok ? sr.permissions || {} : {},
      system: ok ? sr.isSystem : false,
      scope: 'project',
      projectId: access.projectId,
      isProjectLead: key === PROJECT_LEAD_ROLE,
      userId: user.id,
    };
    return req[ROLE_CACHE];
  }
  const resolved = await resolveUserRole(prisma, user);
  req[ROLE_CACHE] = { ...resolved, permissions: resolved.permissions || {}, scope: 'system', userId: user.id };
  return req[ROLE_CACHE];
}

// Belge gizlilik sinifini (herhangi bir seviyeye, yukari ya da asagi) degistirebilen proje rolleri:
// Proje Yurutucusu, Proje Teknik Yurutucusu ve (tum projeleri duzenleyen) Yonetici.
export const CLASSIFIER_ROLES = Object.freeze(['pm', 'project_technical_lead', 'yonetici']);
export function canClassify(req) {
  return CLASSIFIER_ROLES.includes(req?.projectAccess?.roleKey);
}

/** Proje baglaminda: oturum kullanicisi bu projenin lideri mi? (guard doldurur) */
export function isProjectLead(req) {
  return req?.projectAccess?.roleKey === PROJECT_LEAD_ROLE;
}

// SystemSetting satiri { "userIds": [...] }: kimlik (text_id) duzenleyebilen hesaplar.
// Yalniz scripts/text-id-editors.mjs yazar; satir yoksa ya da bozuksa kimse listede degildir.
export const TEXT_ID_EDITORS_KEY = 'text_id_editors';
export function parseTextIdEditors(value) {
  try {
    const ids = JSON.parse(value || '{}')?.userIds;
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id) : [];
  } catch {
    return [];
  }
}
async function isTextIdEditor(db, userId) {
  const row = await db.systemSetting.findUnique({ where: { key: TEXT_ID_EDITORS_KEY } });
  return parseTextIdEditors(row?.value).includes(userId);
}

// This fixed capability supplements normal project membership, visibility and edit checks.
// Never trust a display name, a client role, or a custom matrix entry with the same key.
export async function canChangeTextId(db, req, pid) {
  const userId = req.auth?.userId;
  if (!userId || !pid || req.projectAccess?.projectId !== pid) return false;
  const account = await db.user.findUnique({
    where: { id: userId },
    select: { roleKey: true, isActive: true },
  });
  if (!account?.isActive) return false;
  const membership = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId: pid, userId } },
    select: { id: true, roleKey: true },
  });
  if (!membership && !(req.projectAccess.oversight && account.roleKey === 'yonetici')) return false;
  const key = membership?.roleKey ?? account.roleKey;
  if (!key || key !== req.projectAccess.roleKey || (membership && membership.id !== req.projectAccess.memberId))
    return false;
  const listed = key !== 'yonetici' && (await isTextIdEditor(db, userId));
  if (key !== 'yonetici' && !['admin', 'yonetici'].includes(account.roleKey) && !listed) return false;
  if (NON_PROJECT_ROLE_KEYS.has(key)) return false;
  const role = await db.systemRole.findUnique({ where: { key }, select: { isActive: true } });
  if (!role?.isActive) return false;
  if (key === 'yonetici' || listed) return true;
  const systemRole = await db.systemRole.findUnique({ where: { key: account.roleKey }, select: { isActive: true } });
  return systemRole?.isActive === true;
}

/** Cozumlenmis izin nesnesi (okuma filtreleri icin). */
export async function userPermissions(prisma, req) {
  return (await resolveRequestRole(prisma, req)).permissions;
}

/** Saf kontrol: izin nesnesinde permKey (ve varsa componentKey) acik mi? */
export function permits(perms, permKey, componentKey = null) {
  const p = perms?.[permKey];
  if (!p || !p.enabled) return false;
  if (componentKey == null) return true;
  return Array.isArray(p.components) && p.components.includes(componentKey);
}

/**
 * `execute_test` (test kosumu kaydetme) icin ETKIN izin. Rolde anahtar hic
 * tanimli degilse (gecis oncesi kayit) eski kural uygulanir: bileseninde
 * `write` izni olan kosum kaydedebilir — ensureSystemRoles / migrate-system-role
 * goc kurali ile ayni sonuc. Anahtar tanimliysa (enabled:false dahil) YALNIZ o gecerli.
 */
export function permitsExecuteTest(perms, componentKey) {
  if (perms && Object.prototype.hasOwnProperty.call(perms, 'execute_test')) {
    return permits(perms, 'execute_test', componentKey);
  }
  return permits(perms, 'write', componentKey);
}

/** Test kosumu kaydetme izni yoksa 403 PERMISSION_DENIED. */
export async function assertExecuteTest(prisma, req, componentKey) {
  const perms = await userPermissions(prisma, req);
  if (!permitsExecuteTest(perms, componentKey)) throw forbidden('Test koşumu kaydetme yetkiniz yok (execute_test).');
}

/**
 * Yetki yoksa {status:403} tasiyan Error firlatir.
 * @param {*} _pid  proje kimligi (uyelik projectAccessGuard'da denetlenir; imza uyumu icin)
 */
export async function assertPermission(prisma, req, _pid, permKey, componentKey = null) {
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, permKey, componentKey)) throw forbidden();
}

/**
 * Express ara katmani. componentResolver(req) -> componentKey | null | string[]
 * (dizi: hepsi icin izin gerekir). Async olabilir.
 */
export function requirePermission(prisma, permKey, componentResolver) {
  return async function permissionGate(req, res, next) {
    try {
      const comp = componentResolver ? await componentResolver(req) : null;
      const keys = Array.isArray(comp) ? comp : [comp];
      for (const k of keys) await assertPermission(prisma, req, req.params?.pid, permKey, k ?? null);
      next();
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    }
  };
}

/** Kullanicinin permKey izniyle erisebildigi gereksinim tipleri. */
export function allowedTypes(perms, permKey, entityType, model = currentModel()) {
  const all = model.typesOf(entityType === 'requirement' ? 'requirement' : 'test');
  return all.filter((t) => permits(perms, permKey, componentKeyOf(entityType, t, model)));
}

/**
 * Okuma filtresi icin Prisma where parcasi. Tum tipler aciksa null (filtre yok).
 * Hicbiri acik degilse { type: { in: [] } } (bos sonuc).
 */
export async function readTypeWhere(prisma, req, entityType, permKey = 'read') {
  const perms = await userPermissions(prisma, req);
  const all = currentModel().typesOf(entityType === 'requirement' ? 'requirement' : 'test');
  const types = allowedTypes(perms, permKey, entityType);
  if (types.length === all.length) return null;
  return { type: { in: types } };
}

/** Tekil kayit icin: kaydin tipine gore bileseni denetle. */
export async function assertEntityPermission(prisma, req, permKey, entityType, entity) {
  return assertPermission(prisma, req, req.params?.pid, permKey, componentKeyOf(entityType, entity?.type));
}
