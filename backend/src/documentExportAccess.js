import { PROJECT_LEAD_ROLE, resolveProjectRole } from './projectRoles.js';
import { permits } from './permissions.js';
import { OVERSIGHT_ROLE } from './systemRoles.js';

const EXPORT_ROLES = [PROJECT_LEAD_ROLE, 'configuration_manager', OVERSIGHT_ROLE];
// Yönetici projenin üyesi olmadan da çalışır.
const belongs = (access) => Boolean(access?.memberId || access?.roleKey === OVERSIGHT_ROLE);

// This gate only narrows materialized outputs. Existing item-level read checks,
// release state, native-file ownership and clearance still run independently.
// Do not authorize from snapshot ownership or the caller's global role.
export function documentExportRole(roleKey, actor, ownerId) {
  return Boolean(actor && (actor === ownerId || EXPORT_ROLES.includes(roleKey)));
}

export function documentExportHint(req, doc) {
  const access = req?.projectAccess;
  return Boolean(
    belongs(access) &&
    access.projectId === doc?.projectId &&
    documentExportRole(access.roleKey, req.auth?.userId, doc.ownerId),
  );
}

const DENIED = [
  'Dışa aktarım için doküman sahibi, bu projenin Proje Yürütücüsü, Konfigürasyon Sorumlusu veya Yönetici olmalısınız.',
  'Only the current owner, project manager, configuration manager or a manager with access to all projects may export this document.',
];

export async function assertDocumentExport(db, req, documentIds) {
  const pid = req.params?.pid;
  const actor = req.auth?.userId;
  const access = req.projectAccess;
  const en = (req.query?.lang ?? req.body?.lang) === 'en';
  // Metin her nedende aynıdır. Sahibi olmayan kişiye sahiplik bilgisi verilmez.
  const deny = () => {
    throw Object.assign(new Error(DENIED[en ? 1 : 0]), {
      status: 403,
      code: 'DOCUMENT_EXPORT_DENIED',
    });
  };
  if (!actor || !pid || !belongs(access) || access.projectId !== pid) deny();
  const role = await resolveProjectRole(db, pid, actor);
  if (
    !role ||
    (role.member?.id ?? null) !== (access.memberId ?? null) ||
    role.roleKey !== access.roleKey ||
    !role.user?.isActive ||
    role.user.id !== actor ||
    role.user.roleKey === 'admin' ||
    !permits(role.permissions, 'read')
  )
    deny();
  if (documentExportRole(role.roleKey, actor, null)) return;
  const ids = [...new Set(Array.isArray(documentIds) ? documentIds : [documentIds])];
  if (!ids.length || ids.some((id) => typeof id !== 'string' || !id)) deny();
  // Projedeki rolü yalnız okumaya izin veren sahip de kendi dokümanını alır. İstenen
  // dokümanların hepsinin güncel sahibi olmalıdır.
  const owned = await db.document.count({ where: { projectId: pid, id: { in: ids }, ownerId: actor } });
  if (owned !== ids.length) deny();
}
