import { randomUUID } from 'node:crypto';
import express from 'express';
import { Prisma } from '@prisma/client';
import { actorOf, assertUuid, audit, bad, perm, prisma, projectTx, wrap } from './chainCommon.js';
import { permits, userPermissions } from './permissions.js';
import { recomputeStatusesBulk } from './cascade.js';
import {
  activityReadScope,
  activityRequirementVisible,
  activitySourceJoins,
  activityVisible,
  verificationWriteAccess,
} from './verificationActivityAccess.js';
import {
  ACTIVITY_ACTION,
  ACTIVITY_ENTITY,
  TYPE_ENTITY,
  activityCursorOf,
  activityNotFound,
  parseActivity,
  parseActivityPage,
  parseTypeCreate,
  parseTypeUpdate,
  typeKey,
  versionConflict,
} from './verificationActivityModel.js';

const S = Prisma.sql;
const catalogFields = S`key, family, "nameTr", "nameEn", active, version`;

async function changeTypeAudit(tx, req, after, before) {
  return audit(tx, req.params.pid, {
    entityType: TYPE_ENTITY,
    entityId: after.key,
    action: before ? 'VERIFICATION_TYPE_UPDATE' : 'VERIFICATION_TYPE_CREATE',
    actor: actorOf(req),
    oldValue: before ? JSON.stringify(before) : null,
    newValue: JSON.stringify(after),
  });
}

async function assertManageCatalog(tx, req) {
  const { perms } = await verificationWriteAccess(tx, req);
  if (!permits(perms, 'manage_data_model'))
    throw bad('Doğrulama türlerini yönetme yetkiniz yok.', 403, 'PERMISSION_DENIED');
}

async function readableRequirement(db, scope, id, lock = false) {
  const [row] = await db.$queryRaw`SELECT r.version, r."clearanceLevel",
      gitsis_verification_requirement_component(r."projectId", r.type) AS "permissionComponent"
    FROM "Requirement" r WHERE r.id = ${id} AND ${activityRequirementVisible(scope)}
    ${lock ? S`FOR NO KEY UPDATE` : Prisma.empty}`;
  if (!row) throw activityNotFound();
  return row;
}

export async function activityRows(db, scope, where, limit, replay = false) {
  return db.$queryRaw`SELECT v.id, v.seq, v."requirementId", v."activityTypeKey", v.family,
      v."typeNameTr", v."typeNameEn", v.result, v.notes, v."actorId", v."actorName", v."recordedAt",
      v."requirementVersion", v."hashVersion",
      (v."hashVersion" = 1 AND v."contentHash" = gitsis_verification_requirement_hash(to_jsonb(r))) AS current,
      jsonb_build_object('id', d.id, 'fileName', d."fileName", 'mimeType', d."mimeType") AS evidence
      ${replay ? S`, v."requestFingerprint"` : Prisma.empty}
    FROM "RequirementVerificationActivity" v ${activitySourceJoins}
    WHERE ${activityVisible(scope)} AND (${where})
    ORDER BY v.seq DESC, v.id DESC LIMIT ${limit}`;
}

function activityDto({ seq, requestFingerprint: _fingerprint, ...row }) {
  return { ...row, seq: seq.toString() };
}

function canRecord(perms, requirement) {
  return permits(perms, 'approve', requirement.permissionComponent);
}

function assertCanRecord(perms, requirement) {
  if (!canRecord(perms, requirement))
    throw bad('Bu gereksinime doğrulama sonucu kaydetme yetkiniz yok.', 403, 'PERMISSION_DENIED');
}

async function existingSubmission(tx, pid, requirementId, actorId, input, scope) {
  const key = S`v."projectId" = ${pid} AND v."requirementId" = ${requirementId}
    AND v."actorId" = ${actorId} AND v."requestId" = ${input.requestId}`;
  const [exists] = await tx.$queryRaw`SELECT 1 FROM "RequirementVerificationActivity" v WHERE ${key}`;
  if (!exists) return null;
  const [previous] = await activityRows(tx, scope, key, 1, true);
  if (!previous) throw activityNotFound();
  if (previous.requestFingerprint !== input.fingerprint)
    throw bad('Bu istek kimliği başka doğrulama girdisiyle kullanılmış.', 409, 'ACTIVITY_REQUEST_CONFLICT');
  return previous;
}

async function writeActivity(tx, req, requirementId, input) {
  const { perms, scope } = await verificationWriteAccess(tx, req);
  const pid = req.params.pid;
  const actorId = actorOf(req);
  assertCanRecord(perms, await readableRequirement(tx, scope, requirementId));
  const replay = await existingSubmission(tx, pid, requirementId, actorId, input, scope);
  if (replay) return { replay: true, row: replay };

  // Library clearance changes can lock evidence and then referenced requirements.
  const [evidence] = await tx.$queryRaw`SELECT "clearanceLevel" FROM "ProjectDocument"
    WHERE "projectId" = ${pid} AND id = ${input.evidenceDocumentId} AND "clearanceLevel" <= ${scope.level}
    FOR SHARE`;
  if (!evidence) throw activityNotFound();
  const requirement = await readableRequirement(tx, scope, requirementId, true);
  assertCanRecord(perms, requirement);
  if (requirement.version !== input.expectedVersion) throw versionConflict(requirement.version);
  if (evidence.clearanceLevel > requirement.clearanceLevel)
    throw bad('Kanıtın gizlilik seviyesi gereksinimi aşamaz.', 409, 'ACTIVITY_EVIDENCE_CLEARANCE');

  const [type] = await tx.$queryRaw`SELECT key FROM "VerificationActivityType"
    WHERE "projectId" = ${pid} AND key = ${input.activityTypeKey} AND active FOR SHARE`;
  if (!type) throw bad('Etkin bir doğrulama türü seçin.', 409, 'ACTIVITY_TYPE_UNAVAILABLE');

  const id = randomUUID();
  // The database fills the frozen source/type fields and hash from locked rows.
  await tx.$executeRaw`INSERT INTO "RequirementVerificationActivity"
    (id, "projectId", "requirementId", "activityTypeKey", result, notes,
     "evidenceDocumentId", "actorId", "requirementVersion", "requestId", "requestFingerprint")
    VALUES (${id}, ${pid}, ${requirementId}, ${type.key}, ${input.result}, ${input.notes},
     ${input.evidenceDocumentId}, ${actorId}, ${requirement.version}, ${input.requestId}, ${input.fingerprint})`;
  const entry = await audit(tx, pid, {
    entityType: ACTIVITY_ENTITY,
    entityId: id,
    action: ACTIVITY_ACTION,
    actor: actorId,
  });
  await tx.$executeRaw`INSERT INTO "VerificationActivityAuditScope" ("projectId", "auditId", "activityId")
    VALUES (${pid}, ${entry.id}, ${id})`;
  const [row] = await activityRows(tx, scope, S`v.id = ${id}`, 1);
  if (!row) throw activityNotFound();
  return { replay: false, row };
}

export function verificationActivityRouter() {
  const router = express.Router({ mergeParams: true });

  router.get(
    '/verification-activity-types',
    perm('read'),
    wrap(async (req, res) => {
      res.json(
        await prisma.$queryRaw`SELECT ${catalogFields} FROM "VerificationActivityType"
      WHERE "projectId" = ${req.params.pid} ORDER BY family, key`,
      );
    }),
  );

  router.post(
    '/verification-activity-types',
    perm('manage_data_model'),
    wrap(async (req, res) => {
      const type = parseTypeCreate(req.body);
      const pid = req.params.pid;
      const row = await projectTx(pid, async (tx) => {
        await assertManageCatalog(tx, req);
        const [created] = await tx.$queryRaw`INSERT INTO "VerificationActivityType"
        ("projectId", key, family, "nameTr", "nameEn") VALUES (${pid}, ${type.key}, ${type.family}, ${type.nameTr}, ${type.nameEn})
        ON CONFLICT ("projectId", key) DO NOTHING RETURNING ${catalogFields}`;
        if (!created) throw bad('Bu doğrulama türü anahtarı zaten var.', 409, 'ACTIVITY_TYPE_EXISTS');
        await changeTypeAudit(tx, req, created);
        return created;
      });
      res.status(201).json(row);
    }),
  );

  router.patch(
    '/verification-activity-types/:key',
    perm('manage_data_model'),
    wrap(async (req, res) => {
      const key = typeKey(req.params.key);
      const { version, changes } = parseTypeUpdate(req.body);
      const pid = req.params.pid;
      const row = await projectTx(pid, async (tx) => {
        await assertManageCatalog(tx, req);
        const [before] = await tx.$queryRaw`SELECT ${catalogFields} FROM "VerificationActivityType"
        WHERE "projectId" = ${pid} AND key = ${key} FOR UPDATE`;
        if (!before) throw bad('Doğrulama türü bulunamadı.', 404, 'NOT_FOUND');
        if (before.version !== version) throw versionConflict(before.version);
        if (Object.entries(changes).every(([field, value]) => before[field] === value)) return before;
        const [updated] = await tx.$queryRaw`UPDATE "VerificationActivityType"
        SET "nameTr" = ${changes.nameTr ?? before.nameTr}, "nameEn" = ${changes.nameEn ?? before.nameEn},
          active = ${changes.active ?? before.active}, version = version + 1
        WHERE "projectId" = ${pid} AND key = ${key} RETURNING ${catalogFields}`;
        await changeTypeAudit(tx, req, updated, before);
        return updated;
      });
      res.json(row);
    }),
  );

  router.get(
    '/requirements/:id/verification-activities',
    wrap(async (req, res) => {
      const id = assertUuid(req.params.id);
      const { limit, cursor } = parseActivityPage(req.query);
      const perms = await userPermissions(prisma, req);
      const scope = activityReadScope(req, perms);
      const requirement = await readableRequirement(prisma, scope, id);
      const before = cursor ? S`AND (v.seq, v.id) < (${cursor[0]}, ${cursor[1]})` : Prisma.empty;
      const rows = await activityRows(prisma, scope, S`v."requirementId" = ${id} ${before}`, limit + 1);
      const hasMore = rows.length > limit;
      if (hasMore) rows.pop();
      res.set('Cache-Control', 'no-store').json({
        data: rows.map(activityDto),
        canRecord: canRecord(perms, requirement),
        nextCursor: hasMore ? activityCursorOf(rows[rows.length - 1]) : null,
      });
    }),
  );

  router.get(
    '/requirements/:id/verification-activities/:activityId',
    wrap(async (req, res) => {
      const id = assertUuid(req.params.id);
      const activityId = assertUuid(req.params.activityId);
      const scope = activityReadScope(req, await userPermissions(prisma, req));
      const [row] = await activityRows(prisma, scope, S`v."requirementId" = ${id} AND v.id = ${activityId}`, 1);
      if (!row) throw activityNotFound();
      res.set('Cache-Control', 'no-store').json(activityDto(row));
    }),
  );

  router.post(
    '/requirements/:id/verification-activities',
    wrap(async (req, res) => {
      const id = assertUuid(req.params.id);
      const input = parseActivity(req.body);
      const pid = req.params.pid;
      const saved = await projectTx(pid, (tx) => writeActivity(tx, req, id, input));
      // A replay can repair a failed post-commit cascade. The ordinary status
      // audit carries neither the private signer nor any activity identity.
      await recomputeStatusesBulk(prisma, pid, { actor: null });
      res
        .set('Cache-Control', 'no-store')
        .status(saved.replay ? 200 : 201)
        .json(activityDto(saved.row));
    }),
  );

  return router;
}
