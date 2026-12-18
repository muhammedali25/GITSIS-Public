import { Prisma } from '@prisma/client';
import { bad, isProjectLead } from './chainCommon.js';
import { rehydrateProjectJobActor } from './projectJobActor.js';
import { jobAccessLost } from './projectJobQueue.js';

const S = Prisma.sql;
const SOURCES = {
  ProjectSnapshot: { table: S`"ProjectSnapshot"` },
  ProjectDocument: { table: S`"ProjectDocument"` },
  ReviewRecord: { table: S`"ReviewRecord"` },
  Defect: { table: S`"Defect"` },
  TestCase: { table: S`"TestCase"`, alive: true, typed: true },
  ChangeRequest: { table: S`"ChangeRequest"`, alive: true },
  AuditLog: { table: S`"AuditLog"` },
  AuditObjectiveAssessment: { table: S`"AuditObjectiveAssessment"` },
};

export const packageGone = () => bad('Denetim paketi bulunamadı.', 404, 'AUDIT_PACKAGE_NOT_FOUND');
const changed = () => bad('Paket kaynaklarının görünürlüğü değişti.', 409, 'PACKAGE_SCOPE_CHANGED');

export function packageJobSelectors(plan) {
  const previousSelection = Object.fromEntries(
    plan.baselines.map(({ snap, prev, prevHidden, prevAt }) => [
      snap.id,
      { id: prev?.id ?? null, hiddenAt: prevHidden ? prevAt : null },
    ]),
  );
  return {
    options: plan.options,
    baselineIds: plan.baselines.map(({ snap }) => snap.id),
    baselineHashes: plan.baselines.map(({ integrity }) => integrity.hash ?? null),
    previousSelection,
  };
}

export async function packageJobActor(db, job, options) {
  if (job.access.legacy) throw bad('Önceki üretimin erişim kapsamı kurtarılamadı.', 409, 'GENERATION_INTERRUPTED');
  const actor = await rehydrateProjectJobActor(db, job, options);
  if (!isProjectLead(actor.req)) throw jobAccessLost();
  return actor;
}

export function assertPinnedPackagePlan(job, plan) {
  const expected = job.selectors;
  for (const [index, baseline] of plan.baselines.entries()) {
    if (baseline.integrity.ok === false || (baseline.integrity.hash ?? null) !== expected.baselineHashes[index])
      throw bad('Baseline bütünlüğü doğrulanamadı.', 409, 'PACKAGE_BASELINE_INTEGRITY');
    const previous = expected.previousSelection[baseline.snap.id];
    if ((baseline.prev?.id ?? null) !== previous.id) throw changed();
  }
}

/** Only rows that actually contributed content are checked at final publication. */
export function packageSourceGuard(plan) {
  const observed = new Map();
  const observe = (name, rows) => {
    const bucket = observed.get(name) ?? new Map();
    for (const row of rows) {
      if (row?.id && Number.isInteger(row.clearanceLevel) && !bucket.has(row.id))
        bucket.set(row.id, { clearanceLevel: row.clearanceLevel, type: row.type });
    }
    if (bucket.size) observed.set(name, bucket);
  };
  observe(
    'ProjectSnapshot',
    plan.baselines.flatMap(({ snap, prev }) => (prev ? [snap, prev] : [snap])),
  );
  observe('ReviewRecord', plan.records);
  return {
    observe,
    validate: async (tx, actor, pid) => {
      for (const [name, expected] of observed) {
        const { table, alive, typed } = SOURCES[name];
        const keys = [...expected.keys()];
        const rows = await tx.$queryRaw`SELECT id, "clearanceLevel" ${typed ? S`, type` : Prisma.empty}
          FROM ${table} WHERE "projectId" = ${pid} AND id = ANY(${keys}::text[])
          AND "clearanceLevel" <= ${actor.level} ${alive ? S`AND "deletedAt" IS NULL` : Prisma.empty}
          FOR SHARE`;
        if (rows.length !== keys.length) throw changed();
        for (const row of rows) {
          const frozen = expected.get(row.id);
          if (row.clearanceLevel !== frozen.clearanceLevel || (typed && row.type !== frozen.type)) throw changed();
        }
      }
    },
  };
}
