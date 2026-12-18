import { AsyncLocalStorage } from 'node:async_hooks';
import { isValidClearanceLevel, MAX_CLEARANCE_LEVEL } from './constants.js';

// Classification describes data, never a person's rank. A normal authenticated request
// can address every stored label (including the legacy 5). Scoped jobs and external
// channels may still impose a lower data ceiling. Project/role grants remain separate.
export const MAX_DATA_LEVEL = MAX_CLEARANCE_LEVEL;

const scope = new AsyncLocalStorage();
export const currentClearance = () => scope.getStore()?.clearanceLevel;
export const clearanceWhere = (level = currentClearance() ?? 1) => ({ clearanceLevel: { lte: level } });
// 1b: ic ice kapsam (orn. cascade'in tam seviye kapsami) istek kapsamindaki veri
// modelini (dataModel.js) devralir; yalniz seviye degisir.
export const withAccessScope = (clearanceLevel, fn, readerId = scope.getStore()?.readerId) => {
  const parent = scope.getStore();
  return scope.run({ clearanceLevel, readerId, dataModel: parent?.dataModel }, fn);
};
/** 1b: istek kapsamina ek deger (yalniz dataModel icin kullanilir). Kapsam yoksa yazmaz. */
export const getScopeValue = (key) => scope.getStore()?.[key];
export function setScopeValue(key, value) {
  const store = scope.getStore();
  if (store) store[key] = value;
}

export function accessScope(req, _res, next) {
  const level = req.auth?.clearanceLevel;
  withAccessScope(isValidClearanceLevel(level) ? level : 1, next, req.auth?.userId);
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
