import { bad } from './chainCommon.js';
import { impactHash } from './changeRequests.js';

const defaults = { requirementReview: 15, testRerun: 30, documentReview: 15, signedBaselineReview: 30 };
const keys = Object.keys(defaults);
export async function readEffort(tx, pid) {
  const [row] =
    await tx.$queryRaw`SELECT version,coefficients FROM "WhatIfEffortRevision" WHERE "projectId"=${pid} ORDER BY version DESC LIMIT 1`;
  const model = row ?? { version: 1, coefficients: defaults };
  return { ...model, hash: impactHash(model), unit: 'minutes', maxCoefficient: 10080 };
}
export async function updateEffort(tx, pid, a, body) {
  if (!a.lead || !a.write) throw bad('Proje Yürütücüsü yetkisi gerekli.', 403, 'PERMISSION_DENIED');
  if (
    !body ||
    typeof body !== 'object' ||
    Object.keys(body).some((k) => !['expectedVersion', 'reason', 'coefficients'].includes(k))
  )
    throw bad('Geçersiz alan.', 400, 'INVALID_FIELD');
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)
    throw bad('Sürüm gerekli.', 400, 'EXPECTED_VERSION_REQUIRED');
  const model = await readEffort(tx, pid);
  if (body.expectedVersion !== model.version)
    throw bad('Sürüm değişti.', 409, 'VERSION_CONFLICT', { currentVersion: model.version });
  const c = body.coefficients;
  if (
    !c ||
    Array.isArray(c) ||
    typeof c !== 'object' ||
    Object.keys(c).length !== keys.length ||
    !keys.every((k) => Number.isInteger(c[k]) && c[k] >= 0 && c[k] <= model.maxCoefficient)
  )
    throw bad('Geçersiz katsayı.', 400, 'INVALID_FIELD');
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 2000 || reason.includes('\0'))
    throw bad('Gerekçe gerekli.', 400, 'REASON_REQUIRED');
  await tx.$executeRaw`INSERT INTO "WhatIfEffortRevision" ("projectId",version,coefficients,reason,"actorId") VALUES (${pid},${model.version + 1},${JSON.stringify(c)}::jsonb,${reason},${a.actor})`;
  return readEffort(tx, pid);
}
export function estimateEffort(model, totals, groups, partial) {
  const counts = {
    requirementReview: totals.requirements,
    testRerun: totals.testsToRerun,
    documentReview: groups.documents.count,
    signedBaselineReview: groups.signedBaselines.count,
  };
  const terms = keys.map((key) => ({
    key,
    count: counts[key],
    minutesPerItem: model.coefficients[key],
    minutes: counts[key] * model.coefficients[key],
  }));
  return {
    available: true,
    unit: 'minutes',
    modelVersion: model.version,
    modelHash: model.hash,
    terms,
    estimatedMinutes: terms.reduce((sum, t) => sum + t.minutes, 0),
    partial,
  };
}
