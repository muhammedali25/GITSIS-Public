import { actorOf, audit, auditValue, bad, prisma, projectTx, wrap } from './chainCommon.js';
import { hazardLevel, hazardTrashPage, withHazardManager } from './hazardScope.js';
import { HAZARD_LOCKED_STATUSES } from './hazards.js';

const dimensions = ['severity', 'occurrence', 'detection'];

function fmeaInput(body) {
  const version = body?.expectedVersion;
  if (!Number.isInteger(version) || version < 1) throw bad('Beklenen sürüm zorunludur.', 400, 'INVALID_VERSION');
  const scores = Object.fromEntries(dimensions.map((key) => [key, body[key]]));
  for (const [field, value] of Object.entries(scores)) {
    if (value !== null && (!Number.isInteger(value) || value < 1 || value > 10))
      throw bad('Puan 1 ile 10 arasında tam sayı olmalıdır.', 400, 'INVALID_FMEA_SCORE', { field });
  }
  return { version, scores };
}

function view(row) {
  const { id, code, title, status, version, severity, occurrence, detection } = row;
  const rpn = [severity, occurrence, detection].every((part) => part !== null)
    ? severity * occurrence * detection
    : null;
  return {
    id,
    code,
    title,
    status,
    version,
    scores: { severity, occurrence, detection },
    rpn,
    locked: HAZARD_LOCKED_STATUSES.has(status),
  };
}

export function mountHazardFmea(router, { assertRead, enabledProject }) {
  router.get(
    '/hazard-reports/fmea',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const level = hazardLevel();
      const { offset, limit } = hazardTrashPage(req.query);
      const { rows, total } = await prisma.$transaction(
        async (db) => {
          const rows = await db.$queryRaw`
        SELECT h.id, h.code, h.title, h.status, h.version, h."fmeaSeverity" AS severity,
          h."fmeaOccurrence" AS occurrence, h."fmeaDetection" AS detection
        FROM "Hazard" h JOIN "Project" p ON p.id = h."projectId" AND p."hazardsEnabled"
        WHERE h."projectId" = ${pid} AND h."deletedAt" IS NULL AND h."clearanceLevel" <= ${level}
        ORDER BY h."fmeaSeverity" * h."fmeaOccurrence" * h."fmeaDetection" DESC NULLS LAST, h.code, h.id
        OFFSET ${offset} LIMIT ${limit}`;
          const total = await db.hazard.count({
            where: {
              projectId: pid,
              project: { hazardsEnabled: true },
              deletedAt: null,
              clearanceLevel: { lte: level },
            },
          });
          return { rows, total };
        },
        { isolationLevel: 'RepeatableRead' },
      );
      res.set('Cache-Control', 'no-store').json({ data: rows.map(view), total });
    }),
  );

  router.put(
    '/hazards/:id/fmea',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertRead(req);
      await enabledProject(pid);
      const { version, scores } = fmeaInput(req.body);
      const output = await projectTx(pid, (tx) =>
        withHazardManager(tx, req, async () => {
          const [row] = await tx.$queryRaw`
        SELECT id, code, title, status, version, "clearanceLevel", "fmeaSeverity" AS severity,
          "fmeaOccurrence" AS occurrence, "fmeaDetection" AS detection FROM "Hazard"
        WHERE "projectId" = ${pid} AND id = ${req.params.id} AND "deletedAt" IS NULL AND "clearanceLevel" <= ${hazardLevel()}
        FOR UPDATE`;
          if (!row) throw bad('Tehlike kaydı bulunamadı.', 404, 'NOT_FOUND');
          if (HAZARD_LOCKED_STATUSES.has(row.status))
            throw bad('Bu durumdaki tehlikenin puanları değiştirilemez.', 409, 'HAZARD_LOCKED');
          if (row.version !== version)
            throw Object.assign(bad('Kayıt başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
              currentVersion: row.version,
            });
          if (dimensions.every((key) => scores[key] === row[key])) return view(row);
          await tx.$executeRaw`UPDATE "Hazard" SET "fmeaSeverity" = ${scores.severity}, "fmeaOccurrence" = ${scores.occurrence},
        "fmeaDetection" = ${scores.detection}, version = version + 1, "updatedAt" = now()
        WHERE "projectId" = ${pid} AND id = ${row.id}`;
          await audit(tx, pid, {
            action: 'HAZARD_FMEA_UPDATE',
            entityType: 'hazard',
            entityId: row.id,
            textId: row.code,
            actor: actorOf(req),
            clearanceLevel: row.clearanceLevel,
            field: 'fmea',
            oldValue: auditValue(view(row).scores),
            newValue: auditValue(scores),
            message: `FMEA puanları güncellendi: ${row.code}.`,
          });
          return view({ ...row, ...scores, version: version + 1 });
        }),
      );
      res.json(output);
    }),
  );
}
