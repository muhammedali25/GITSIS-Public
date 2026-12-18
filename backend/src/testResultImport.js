import express from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { currentClearance, withAccessScope } from './access.js';
import { recomputeStatusesBulk } from './cascade.js';
import { actorOf, assertUuid, audit, authorNameOf, bad, fail, prisma, projectTx, wrap } from './chainCommon.js';
import { isValidClearanceLevel } from './constants.js';
import { componentKeyOf, getModel, setCurrentModel } from './dataModel.js';
import { runExtractTask } from './extractWorker.js';
import { JUNIT_MAX_BYTES, JUNIT_MAX_ROWS } from './junitResultParser.js';
import { digest, fingerprint, matchJunitResults } from './junitResultImportModel.js';
import { allowedTypes, permits, permitsExecuteTest, userPermissions } from './permissions.js';
import { createTestRunTx } from './testRuns.js';
import { requestAfterLock } from './whatIfAccess.js';

const endpoint = '/test-cycles/:cycleId/result-import';
const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: JUNIT_MAX_BYTES + 1, files: 1, fields: 4, parts: 6, fieldSize: 4096 },
}).single('file');
const open = (cycle) => ['planned', 'in_progress'].includes(cycle.status);
const applicationError = () => bad('İçe aktarma kaydına erişilemiyor.', 409, 'IMPORT_UNAVAILABLE');

function readUpload(req, res, next) {
  upload(req, res, (error) =>
    error ? fail(res, bad('JUnit dosya yükleme sınırı aşıldı.', 413, 'JUNIT_LIMIT')) : next(),
  );
}

async function readCycle(db, projectId, cycleId) {
  const cycle = await db.testCycle.findFirst({
    where: {
      id: cycleId,
      projectId,
      plan: { projectId, clearanceLevel: { lte: currentClearance() ?? 1 } },
    },
    select: {
      id: true,
      planId: true,
      name: true,
      version: true,
      status: true,
      build: true,
      clearanceLevel: true,
      environment: { select: { id: true, name: true } },
      plan: { select: { clearanceLevel: true, version: true } },
    },
  });
  if (!cycle) throw bad('Test döngüsü bulunamadı.', 404, 'CYCLE_NOT_FOUND');
  return cycle;
}

async function scopeOf(db, req) {
  const projectId = req.params.pid;
  const cycleId = req.params.cycleId;
  const actorId = actorOf(req);
  const perms = await userPermissions(db, req);
  const types = allowedTypes(perms, 'read', 'testcase');
  const canExecute = (type) => permitsExecuteTest(perms, componentKeyOf('testcase', type));
  if (!types.some(canExecute)) throw bad('Test koşumu kaydetme yetkiniz yok.', 403, 'PERMISSION_DENIED');
  if (!permits(perms, 'write'))
    throw bad('Kanıt dosyasını belge kütüphanesine yükleme yetkiniz yok.', 403, 'IMPORT_UPLOAD_DENIED');
  const cycle = await readCycle(db, projectId, cycleId);
  return { projectId, cycleId, actorId, types, canExecute, cycle };
}

async function authorize(req, res, next) {
  try {
    await scopeOf(prisma, req);
    next();
  } catch (error) {
    fail(res, error);
  }
}

function assertFileClearance(level) {
  if (level > (currentClearance() ?? 1))
    throw bad('Kanıt dosyasının gizlilik derecesi bu işlemin sınırını aşıyor.', 403, 'INVALID_CLEARANCE');
}

function withImportAuthority(req, clearanceLevel, useScope) {
  const { pid } = req.params;
  return projectTx(pid, async (tx) => {
    const fresh = await requestAfterLock(tx, req, pid);
    const level = Math.min(fresh.auth.clearanceLevel, req.auth?.clearanceLevel ?? 1);
    fresh.auth.clearanceLevel = level;
    return withAccessScope(
      level,
      async () => {
        assertFileClearance(clearanceLevel);
        setCurrentModel(await getModel(tx, pid));
        const { cycle, ...scope } = await scopeOf(tx, fresh);
        return useScope(tx, scope, cycle, fresh);
      },
      actorOf(fresh),
    );
  });
}

async function reportOf(req) {
  if (!req.file) throw bad('Bir JUnit XML dosyası seçin.', 400, 'JUNIT_FILE_REQUIRED');
  const name = String(req.file.originalname || '')
    .split(/[\\/]/)
    .at(-1);
  if (name.length > 255 || !name.toLowerCase().endsWith('.xml'))
    throw bad('Yalnızca .xml uzantılı JUnit dosyası içe aktarılabilir.', 415, 'JUNIT_FILE_TYPE');
  const clearanceLevel = Number(req.body.clearanceLevel);
  if (!isValidClearanceLevel(clearanceLevel))
    throw bad('Kanıt dosyasının gizlilik seviyesi 1 ile 5 arasında olmalı.', 400, 'INVALID_CLEARANCE');
  assertFileClearance(clearanceLevel);
  const buffer = req.file.buffer;
  let cases;
  try {
    cases = await runExtractTask('junit-parse', { buffer }, { timeoutMs: 10_000, maxMemoryMb: 128 });
  } catch (error) {
    if (error.code === 'EXTRACT_LIMIT') throw bad('JUnit XML ayrıştırma sınırı aşıldı.', 413, 'JUNIT_LIMIT');
    throw error;
  }
  return { buffer, cases, file: { name, size: buffer.length, sha256: digest(buffer), clearanceLevel } };
}

function selectionOf(body = {}) {
  const { requestId, previewKey } = body;
  assertUuid(requestId, 'requestId');
  let rowIndices;
  try {
    rowIndices = JSON.parse(body.rowIndices);
  } catch {
    rowIndices = null;
  }
  if (
    typeof previewKey !== 'string' ||
    !/^[0-9a-f]{64}$/.test(previewKey) ||
    !Array.isArray(rowIndices) ||
    !rowIndices.length ||
    rowIndices.length > JUNIT_MAX_ROWS ||
    rowIndices.some((index) => !Number.isInteger(index) || index < 0 || index >= JUNIT_MAX_ROWS) ||
    new Set(rowIndices).size !== rowIndices.length
  )
    throw bad('İçe aktarılacak satırların seçimi geçersiz.', 400, 'IMPORT_INVALID_SELECTION');
  return { requestId, previewKey, rowIndices: rowIndices.sort((a, b) => a - b) };
}

const testScope = ({ projectId, types }, cycle) => ({
  projectId,
  deletedAt: null,
  type: { in: types },
  planItems: { some: { projectId, planId: cycle.planId } },
});

async function buildPreview(db, scope, cycle, { cases, file }) {
  if (!open(cycle)) throw bad('Kapalı test döngüsüne koşum eklenemez.', 409, 'CYCLE_CLOSED');
  const codes = [...new Set(cases.flatMap(({ name, externalId }) => [name, externalId]).filter(Boolean))];
  const candidates = await db.testCase.findMany({
    where: { ...testScope(scope, cycle), text_id: { in: codes } },
    select: { id: true, text_id: true, title: true, version: true, type: true, clearanceLevel: true },
  });
  const cycleLevel = Math.max(cycle.clearanceLevel, cycle.plan.clearanceLevel);
  const { rows, counts, minimumClearance } = matchJunitResults(
    cases,
    candidates,
    scope.canExecute,
    file.clearanceLevel,
    cycleLevel,
  );
  if (file.clearanceLevel < minimumClearance)
    throw bad(
      'Kanıt dosyasının gizlilik seviyesi döngü ve eşleşen testler için yetersiz.',
      409,
      'IMPORT_EVIDENCE_CLEARANCE',
      {
        minimumClearance,
      },
    );
  const previewKey = fingerprint([
    scope.projectId,
    scope.actorId,
    cycle,
    file,
    rows.map(({ index, result, status, target }) => [index, result, status, target]),
  ]);
  return { cycleId: cycle.id, file, previewKey, counts, rows };
}

function replay(cycle, batch, requestHash) {
  if (batch.requestHash !== requestHash)
    throw bad('İstek kimliği farklı bir içe aktarma için kullanılmış.', 409, 'IMPORT_REQUEST_CONFLICT');
  if (!Array.isArray(batch.applied)) throw applicationError();
  return { cycleId: cycle.id, sourceDocumentId: batch.sourceDocumentId, applied: batch.applied, replayed: true };
}

const RESULT_NOTE = {
  failure: 'JUnit raporunda başarısız test.',
  error: 'JUnit raporunda test hatası.',
  skipped: 'JUnit raporunda atlanan test.',
};

async function saveImport(tx, scope, cycle, report, selection, actor) {
  const { projectId, cycleId, actorId } = scope;
  const { file, buffer } = report;
  const { requestId, previewKey, rowIndices } = selection;
  const requestHash = fingerprint([file, previewKey, rowIndices]);
  const level = currentClearance() ?? 1;
  const executableTypes = scope.types.filter(scope.canExecute);
  const [prior] = await tx.$queryRaw`
    SELECT b."requestHash", b."sourceDocumentId", b.applied
    FROM "TestResultImportBatch" b
    WHERE b."projectId" = ${projectId} AND b."cycleId" = ${cycleId}
      AND b."actorId" = ${actorId} AND b."requestId" = ${requestId} AND b."clearanceLevel" <= ${level}
      AND EXISTS (
        SELECT 1 FROM "ProjectDocument" d
        WHERE d.id = b."sourceDocumentId" AND d."projectId" = b."projectId" AND d."clearanceLevel" <= ${level}
      )
      AND NOT EXISTS (
        SELECT 1 FROM unnest(b."testCaseIds") AS target(id)
        WHERE NOT EXISTS (
          SELECT 1 FROM "TestCase" t JOIN "TestPlanItem" p ON p."testCaseId" = t.id
          WHERE t.id = target.id AND t."projectId" = b."projectId" AND t."deletedAt" IS NULL
            AND t."clearanceLevel" <= ${level} AND t.type = ANY(${executableTypes}::text[])
            AND p."projectId" = b."projectId" AND p."planId" = ${cycle.planId}
        )
      )
  `;
  if (prior) return replay(cycle, prior, requestHash);

  const preview = await buildPreview(tx, scope, cycle, report);
  if (preview.previewKey !== previewKey)
    throw bad('Önizleme değişti. Yeni bir önizleme oluşturun.', 409, 'IMPORT_PREVIEW_STALE');
  const targets = new Set(rowIndices);
  const rows = preview.rows.filter((row) => targets.has(row.index) && row.status === 'ready');
  if (rows.length !== rowIndices.length)
    throw bad('Yalnız uygun satırlar içe aktarılabilir.', 400, 'IMPORT_INVALID_SELECTION');
  const evidence = await tx.projectDocument.create({
    data: {
      projectId,
      fileName: file.name,
      ext: '.xml',
      mimeType: 'application/xml',
      size: file.size,
      content: buffer,
      textStatus: 'unsupported',
      clearanceLevel: file.clearanceLevel,
      uploadedBy: actor.name,
      description: 'JUnit XML sonuç raporu',
    },
    select: { id: true },
  });
  await audit(tx, projectId, {
    action: 'DOCUMENT_UPLOAD',
    entityType: 'document',
    entityId: evidence.id,
    actor: actorId,
    message: 'JUnit sonuç raporu kanıt dosyası olarak kaydedildi.',
  });

  const applied = [];
  for (const row of rows) {
    const { run } = await createTestRunTx({
      tx,
      pid: projectId,
      testCaseId: row.target.id,
      actor,
      body: {
        result: row.result,
        notes: RESULT_NOTE[row.sourceResult] || '',
        cycleId,
        evidenceDocumentId: evidence.id,
        expectedVersion: row.target.version,
      },
      audit: (pid, entry, client) => audit(client, pid, entry),
      source: 'JUnit XML',
    });
    await tx.attachment.create({
      data: {
        projectId,
        entityType: 'testrun',
        entityId: run.id,
        documentId: evidence.id,
        summary: 'JUnit XML sonuç raporu',
        clearanceLevel: file.clearanceLevel,
        createdBy: actor.id,
        createdByName: actor.name,
      },
      select: { id: true },
    });
    await audit(tx, projectId, {
      action: 'ATTACHMENT_ADD',
      entityType: 'testrun',
      entityId: run.id,
      actor: actorId,
      message: 'JUnit sonuç raporu koşuma kanıt olarak eklendi.',
    });
    applied.push({ index: row.index, runId: run.id, testCaseId: row.target.id });
  }
  const testCaseIds = [...new Set(applied.map((row) => row.testCaseId))];
  const inserted = await tx.$executeRaw`
    INSERT INTO "TestResultImportBatch"
      (id, "projectId", "cycleId", "actorId", "requestId", "requestHash",
       "sourceDocumentId", "testCaseIds", applied, "clearanceLevel")
    VALUES
      (${randomUUID()}, ${projectId}, ${cycleId}, ${actorId}, ${requestId}, ${requestHash},
       ${evidence.id}, ${testCaseIds}::text[], ${JSON.stringify(applied)}::jsonb, ${file.clearanceLevel})
    ON CONFLICT ("projectId", "cycleId", "actorId", "requestId") DO NOTHING
  `;
  if (!inserted) throw applicationError();
  return { cycleId, sourceDocumentId: evidence.id, applied, replayed: false };
}

export function testResultImportRouter() {
  const router = express.Router({ mergeParams: true });
  router.post(
    `${endpoint}/preview`,
    authorize,
    readUpload,
    wrap(async (req, res) => {
      const report = await reportOf(req);
      const preview = await withImportAuthority(req, report.file.clearanceLevel, (tx, scope, cycle) =>
        buildPreview(tx, scope, cycle, report),
      );
      res.set('Cache-Control', 'no-store').json(preview);
    }),
  );
  router.post(
    `${endpoint}/apply`,
    authorize,
    readUpload,
    wrap(async (req, res) => {
      const selection = selectionOf(req.body);
      const report = await reportOf(req);
      const response = await withImportAuthority(req, report.file.clearanceLevel, async (tx, scope, cycle, fresh) => {
        const actor = { id: scope.actorId, name: await authorNameOf(fresh, tx) };
        return saveImport(tx, scope, cycle, report, selection, actor);
      });
      await recomputeStatusesBulk(prisma, req.params.pid, { actor: actorOf(req) });
      res
        .set('Cache-Control', 'no-store')
        .status(response.replayed ? 200 : 201)
        .json(response);
    }),
  );
  return router;
}
