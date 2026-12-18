import express from 'express';
import { prisma, bad, wrap } from './chainCommon.js';
import { assertCurrentAdmin } from './adminMutationGuard.js';

export const RETENTION_KEY = 'reportRetention';
export const MAX_RETENTION_DAYS = 36_500;
export const DEFAULT_REPORT_RETENTION = Object.freeze({
  version: 1,
  generatedReportDays: null,
  auditPackageDays: null,
});
const dayFields = ['generatedReportDays', 'auditPackageDays'];
const validDays = (value) => value === null || (Number.isInteger(value) && value > 0 && value <= MAX_RETENTION_DAYS);

export async function loadReportRetention(db = prisma) {
  const row = await db.systemSetting.findUnique({ where: { key: RETENTION_KEY }, select: { value: true } });
  if (row) {
    try {
      const policy = JSON.parse(row.value);
      if (Number.isInteger(policy?.version) && policy.version >= 1 && dayFields.every((key) => validDays(policy[key])))
        return {
          version: policy.version,
          generatedReportDays: policy.generatedReportDays,
          auditPackageDays: policy.auditPackageDays,
        };
    } catch {
      // An invalid persisted policy has no deletion authority.
    }
  }
  return { ...DEFAULT_REPORT_RETENTION };
}

async function updateReportRetention(db, auth, body) {
  const expectedVersion = body?.expectedVersion;
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1 || !dayFields.every((key) => validDays(body[key])))
    throw bad('Her saklama süresi boş veya pozitif tam gün olmalıdır.', 400, 'INVALID_REPORT_RETENTION');
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('k15-report-retention'))`;
    await assertCurrentAdmin(tx, auth);
    const before = await loadReportRetention(tx);
    if (before.version !== expectedVersion)
      throw bad('Saklama ayarı değişti. Yeniden yükleyin.', 409, 'REPORT_RETENTION_CONFLICT', {
        currentVersion: before.version,
      });
    const policy = {
      version: before.version + 1,
      generatedReportDays: body.generatedReportDays,
      auditPackageDays: body.auditPackageDays,
    };
    const value = JSON.stringify(policy);
    await tx.systemSetting.upsert({
      where: { key: RETENTION_KEY },
      create: { key: RETENTION_KEY, value },
      update: { value },
    });
    await tx.systemAuditLog.create({
      data: {
        userId: auth.userId,
        action: 'report_retention.updated',
        metadata: {
          generatedReportDays: { from: before.generatedReportDays, to: policy.generatedReportDays },
          auditPackageDays: { from: before.auditPackageDays, to: policy.auditPackageDays },
        },
      },
    });
    return policy;
  });
}

export function reportRetentionRouter({ requireAdmin, writeLimit }) {
  const router = express.Router();
  router.get(
    '/report-retention',
    requireAdmin,
    wrap(async (_req, res) => {
      res.set('Cache-Control', 'no-store').json(await loadReportRetention());
    }),
  );
  router.put(
    '/report-retention',
    requireAdmin,
    ...(writeLimit ? [writeLimit] : []),
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store').json(await updateReportRetention(prisma, req.auth, req.body));
    }),
  );
  return router;
}

export async function runReportRetention(db = prisma, { limit = 25 } = {}) {
  const [row] = await db.$queryRaw`SELECT gitsis_expire_project_outputs(${limit}::int) AS result`;
  return row.result;
}

export function startReportRetentionWorker(db = prisma, { intervalMs = 60 * 60 * 1000, onError = () => {} } = {}) {
  let active = null;
  const tick = () => {
    active ??= runReportRetention(db)
      .catch((e) => onError(e))
      .finally(() => {
        active = null;
      });
  };
  const first = setTimeout(tick, 5000);
  const timer = setInterval(tick, intervalMs);
  first.unref?.();
  timer.unref?.();
  return {
    stop: () => {
      clearInterval(timer);
      clearTimeout(first);
      return active;
    },
  };
}
