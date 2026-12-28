import { AsyncLocalStorage } from 'node:async_hooks';
import { isValidClearanceLevel, MAX_CLEARANCE_LEVEL } from './constants.js';
import { isMeaningfulReason } from './reason.js';

// Classification describes data, never a person's rank. A normal authenticated request
// can address every stored label (including the legacy 5). Scoped jobs and external
// channels may still impose a lower data ceiling. Project/role grants remain separate.
export const MAX_DATA_LEVEL = MAX_CLEARANCE_LEVEL;

const scope = new AsyncLocalStorage();
export const currentClearance = () => scope.getStore()?.clearanceLevel;
export const clearanceWhere = (level = currentClearance() ?? 1) => ({ clearanceLevel: { lte: level } });
// 1b: ic ice kapsam (orn. cascade'in tam seviye kapsami) istek kapsamindaki veri
// modelini (dataModel.js) ve degisiklik gerekcesini devralir; yalniz seviye degisir.
export const withAccessScope = (clearanceLevel, fn, readerId = scope.getStore()?.readerId) => {
  const parent = scope.getStore();
  return scope.run({ clearanceLevel, readerId, dataModel: parent?.dataModel, changeReason: parent?.changeReason }, fn);
};
/**
 * 1b: istek kapsamina ek deger (dataModel, changeReason). Kapsam yoksa yazmaz. changeReason işlem
 * açılmadan önce yazılmalıdır, çünkü baselines.js bindRequestTx değeri işlemin başında okur.
 */
export const getScopeValue = (key) => scope.getStore()?.[key];
export function setScopeValue(key, value) {
  const store = scope.getStore();
  if (store) store[key] = value;
}

/**
 * İsteğin değişiklik gerekçesi. Başlık önce gelir, çünkü dosya yükleyen uçlarda gövde bu noktada
 * okunmamıştır. Anlamsız değer boş sayılır, uzunluğu reason.js scopeReason denetler.
 */
export function requestReason(req) {
  let header = req.headers?.['x-change-note'];
  try {
    header = decodeURIComponent(header ?? '');
  } catch {
    header = '';
  }
  return [header, req.body?.changeNote, req.body?.reason].find((v) => isMeaningfulReason(v)) ?? null;
}

export function accessScope(req, _res, next) {
  const level = req.auth?.clearanceLevel;
  withAccessScope(
    isValidClearanceLevel(level) ? level : 1,
    () => {
      setScopeValue('changeReason', requestReason(req));
      next();
    },
    req.auth?.userId,
  );
}

export function assertClearance(level) {
  const allowed = currentClearance();
  if (allowed != null && level > allowed) {
    throw Object.assign(new Error('Bu işlem için izin verilen gizlilik sınırı aşıldı.'), {
      status: 403,
      code: 'INVALID_CLEARANCE',
    });
  }
}

export async function assertFullProjectClearance(prisma, projectId) {
  const [result] = await prisma.$queryRaw`
    SELECT GREATEST(
      COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = ${projectId}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = ${projectId}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = ${projectId}), 1)
    ) AS level`;
  assertClearance(result.level);
  return result.level;
}
