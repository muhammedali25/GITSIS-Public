// ============================================================================
//  auditPackages.js — Adim 13 (denetim paketi, is listesi F1): uclar, arka plan
//  uretimi, degistirilemez saklama, indirme ve dogrulama.
//  Sozlesme: denetim/yol-haritasi/21-denetim-paketi-api-sozlesmesi.md
//
//  Yollar (/api/projects/:pid altinda):
//    POST /audit-packages/preflight                     neler girecek, tahmini boyut, uyarilar (yazmaz)
//    POST /audit-packages                               paket uret (proje lideri) -> 202, arka planda
//    GET  /audit-packages                               liste (etiket + uyelik + tip okuma suzgecli)
//    GET  /audit-packages/:id                           ayrinti: ilerleme, manifest, amac tablosu
//    GET  /audit-packages/:id/download                  ZIP (denetlenir)
//    GET  /audit-packages/:id/verify                    ozetleri yeniden hesaplar, manifestle karsilastirir
//    POST /audit-packages/:id/objectives/:key/assessment  elle amac degerlendirmesi (append-only)
//
//  Uretim kalici kuyruktan, baslatanin guncel uyeligi ve donmus erisim kapsami
//  ile calisir. ZIP parcasi ve tamamlanma ayni denemenin kira anahtarini denetler.
//  DEFLATE agirligi zlib'in libuv is parcacigi havuzunda calisir.
//
//  Saklama: ZIP, AuditPackageChunk satirlarinda 4 MB'lik bytea parcalari olarak
//  (tek bytea degerinde yuzlerce MB tutmamak ve indirmeyi akisla yapmak icin);
//  ust sinir AUDIT_PACKAGE_MAX_MB (varsayilan 200). Uretilen paket ve parcalari
//  DB tetikleyicisiyle degistirilemez (ldap-abac.sql gitsis_audit_package_guard,
//  gitsis_audit_package_chunk_guard); yalniz etiket yukseltilebilir.
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { Writable } from 'node:stream';
import { prisma, bad, wrap, projectTx, actorOf, audit, auditValue, assertPerm, authorNameOf } from './chainCommon.js';
import { currentClearance, withAccessScope } from './access.js';
import { userPermissions, allowedTypes, permits } from './permissions.js';
import { activityReadScope } from './verificationActivityAccess.js';
import { createCounter, bumpCounter, insertUsedIdentifiers } from './idGen.js';
import { notify } from './notifications.js';
import { logger } from './logger.js';
import { ZipStreamWriter } from './zipUtil.js';
import { cloneRequestContext } from './internalExport.js';
import {
  buildPlan,
  preflightView,
  generateFiles,
  baselineSummary,
  indexHtml,
  sha256,
  toolVersion,
  markLabel,
  DO330_NOTICE,
} from './auditPackageBuild.js';
import { writeAssessment, assessmentView } from './auditObjectives.js';
import {
  activeProjectJob,
  checkpointProjectJob,
  enqueueProjectJob,
  jobAccessLost,
  settleProjectJob,
} from './projectJobQueue.js';
import { startProjectJobWorker } from './projectJobWorker.js';
import { projectJobActor, rehydrateProjectJobActor, withProjectJobActor } from './projectJobActor.js';
import {
  assertPinnedPackagePlan,
  packageGone,
  packageJobActor,
  packageJobSelectors,
  packageSourceGuard,
} from './auditPackageJobScope.js';

const inflateRaw = promisify(zlib.inflateRaw);
const CODE_KIND = 'auditPackageCode';
const SEQ_SCOPE = 'seq:auditPackage';
export const packageCode = (seq) => `DP-${String(seq).padStart(3, '0')}`;
const activeStatus = (status) => status === 'queued' || status === 'generating';
const PACKAGE_ERRORS = {
  GENERATION_INTERRUPTED: 'Önceki üretimin erişim kapsamı kurtarılamadı.',
  JOB_ATTEMPTS_EXHAUSTED: 'Paket üretimi tamamlanamadı.',
  JOB_ACCESS_LOST: 'Paketin okuma kapsamı değişti.',
  BASELINE_NOT_FOUND: 'Paketin baseline kapsamı artık erişilemiyor.',
  PREVIOUS_BASELINE_NOT_FOUND: 'Paketin baseline kapsamı artık erişilemiyor.',
  HIDDEN_CONTENT: 'Paketin baseline kapsamı artık erişilemiyor.',
  PREFLIGHT_BLOCKED: 'Paket üretimi için gerekli koşullar değişti.',
  PACKAGE_BASELINE_INTEGRITY: 'Baseline bütünlüğü doğrulanamadı.',
  PACKAGE_SCOPE_CHANGED: 'Paket kaynaklarının görünürlüğü değişti.',
  PACKAGE_TOO_LARGE: 'Paket boyut sınırını aştı.',
  GENERATION_FAILED: 'Paket üretimi tamamlanamadı.',
};
let packageWorker;

export function startAuditPackageJobWorker() {
  packageWorker ??= withAccessScope(null, () =>
    startProjectJobWorker(
      prisma,
      { auditPackage: auditPackageJobHandler() },
      {
        concurrency: 1,
        beforeClaim: adoptLegacyAuditPackageJobs,
        onError: ({ code }) => logger.warn('audit_package.job_error', { code }),
      },
    ),
  );
  return packageWorker;
}

export function adoptLegacyAuditPackageJobs(db = prisma) {
  return db.$queryRaw`SELECT gitsis_adopt_legacy_audit_package_jobs(25)`;
}

export async function auditPackageQueueIdle() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const outstanding = await prisma.$queryRaw`SELECT 1 FROM "ProjectBackgroundJob"
      WHERE kind = 'auditPackage' AND state IN ('queued', 'running', 'retry') LIMIT 1`;
    if (!outstanding.length) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// ---------------------------------------------------------------------------
//  ZIP baytlarini parca parca DB'ye yazan akis (SHA-256 + boyut siniri)
// ---------------------------------------------------------------------------
class ChunkSink extends Writable {
  constructor(writeChunk, { chunkBytes, maxBytes }) {
    super({ highWaterMark: chunkBytes });
    this.writeChunk = writeChunk;
    this.chunkBytes = chunkBytes;
    this.maxBytes = maxBytes;
    this.pending = [];
    this.pendingSize = 0;
    this.size = 0;
    this.seq = 0;
    this.hash = crypto.createHash('sha256');
  }
  async flush(all) {
    while (this.pendingSize >= this.chunkBytes || (all && this.pendingSize > 0)) {
      const buf = Buffer.concat(this.pending);
      const take = Math.min(this.chunkBytes, buf.length);
      const part = buf.subarray(0, take);
      const rest = buf.subarray(take);
      this.pending = rest.length ? [rest] : [];
      this.pendingSize = rest.length;
      await this.writeChunk(this.seq, Buffer.from(part));
      this.seq += 1;
    }
  }
  _write(chunk, _enc, cb) {
    this.size += chunk.length;
    if (this.size > this.maxBytes) {
      cb(
        Object.assign(new Error(`Paket boyut sınırını (${Math.round(this.maxBytes / 1048576)} MB) aştı.`), {
          code: 'PACKAGE_TOO_LARGE',
        }),
      );
      return;
    }
    this.hash.update(chunk);
    this.pending.push(chunk);
    this.pendingSize += chunk.length;
    this.flush(false).then(() => cb(), cb);
  }
  _final(cb) {
    this.flush(true).then(() => cb(), cb);
  }
}

// ---------------------------------------------------------------------------
//  Uretim isi
// ---------------------------------------------------------------------------
async function runAuditPackageJob(job, signal, { createFiles, afterChunk, chunkBytes }) {
  const pid = job.projectId;
  const id = job.sourceId;
  const actor = await packageJobActor(prisma, job);
  return withProjectJobActor(actor, async () => {
    const pkg = await prisma.auditPackage.findFirst({ where: { id, projectId: pid } });
    if (!pkg || !activeStatus(pkg.status)) throw packageGone();
    const { baselineIds, options, previousSelection } = job.selectors;
    const { view, plan } = await preflightView(
      actor.req,
      pid,
      { baselineIds, options, title: pkg.title },
      { previousSelection },
    );
    assertPinnedPackagePlan(job, plan);
    if (!view.canCreate) throw bad('Paket üretimi için gerekli koşullar değişti.', 409, 'PREFLIGHT_BLOCKED');
    const sources = packageSourceGuard(plan);
    const ctx = cloneRequestContext(actor.req);
    const liveAt = await projectTx(pid, (tx) =>
      checkpointProjectJob(tx, job, async () => {
        signal.throwIfAborted();
        const current = await packageJobActor(tx, job, { lock: true });
        await sources.validate(tx, current, pid);
        const [{ at }] = await tx.$queryRaw`SELECT timezone('UTC', clock_timestamp()) AS at`;
        await tx.auditPackageChunk.deleteMany({ where: { packageId: id } });
        const progress = { step: 'start', done: 0, total: 1 };
        const changed = await tx.auditPackage.updateMany({
          where: { id, projectId: pid, status: { in: ['queued', 'generating'] } },
          data: { status: 'generating', startedAt: at, progress },
        });
        if (changed.count !== 1) throw packageGone();
        return { value: at, progress };
      }),
    );
    const writeChunk = async (seq, data) => {
      signal.throwIfAborted();
      await projectTx(pid, (tx) =>
        checkpointProjectJob(tx, job, async () => {
          await packageJobActor(tx, job, { lock: true });
          await tx.auditPackageChunk.create({ data: { packageId: id, seq, size: data.length, data } });
        }),
      );
      await afterChunk(job, seq);
    };
    const sink = new ChunkSink(writeChunk, {
      ...plan.limits,
      chunkBytes: chunkBytes ?? plan.limits.chunkBytes,
    });
    const sinkDone = new Promise((resolve, reject) => {
      sink.on('finish', resolve);
      sink.on('error', reject);
    });
    sinkDone.catch(() => {});
    try {
      const zip = new ZipStreamWriter(sink);
      const files = [];
      const add = async (path, buf, meta = {}) => {
        const { kind, basis, liveAt: la, ...extra } = meta;
        files.push({
          path,
          kind,
          basis,
          ...(basis === 'live' ? { liveAt: (la || liveAt).toISOString() } : {}),
          size: buf.length,
          sha256: sha256(buf),
          ...extra,
        });
        await zip.addFile(path, buf);
      };
      let lastProgress = 0;
      const progress = async (p) => {
        const now = Date.now();
        if (now - lastProgress < 250 && p.step !== 'index') return;
        lastProgress = now;
        const value = { ...p, files: files.length, bytes: sink.size };
        await projectTx(pid, (tx) =>
          checkpointProjectJob(tx, job, async () => {
            await packageJobActor(tx, job, { lock: true });
            await tx.auditPackage.update({ where: { id }, data: { progress: value } });
            return { progress: value };
          }),
        );
      };
      const gen = await createFiles(plan, ctx, { add, progress, liveAt, observe: sources.observe });
      gen.clearance = Math.max(gen.clearance, pkg.clearanceLevel);
      if (gen.clearance > actor.level) throw jobAccessLost();
      const manifest = {
        format: 'gitsis-audit-package/1',
        code: pkg.code,
        title: plan.title,
        tool: { name: 'GITSIS', version: toolVersion(), qualification: DO330_NOTICE },
        project: {
          id: plan.project.id,
          name: plan.project.name,
          profile: plan.project.profile,
          codePrefix: plan.project.codePrefix,
        },
        generatedAt: new Date().toISOString(),
        generatedBy: { id: pkg.createdBy, name: pkg.createdByName },
        liveAt: liveAt.toISOString(),
        clearanceLevel: gen.clearance,
        clearanceLabel: markLabel(gen.clearance),
        options: plan.options,
        baselines: plan.baselines.map(baselineSummary),
        documents: [...plan.merged.docs.values()].map((d) => ({
          id: d.id,
          code: d.code,
          title: d.title,
          versionLabel: d.versionLabel,
          typeKey: d.typeKey,
          clearanceLevel: d.clearanceLevel,
        })),
        objectives: gen.objectives
          ? { level: gen.objectives.level, summary: gen.objectives.summary, file: '10-amaclar/amac-kanit-tablosu.json' }
          : null,
        files,
        skipped: gen.skipped,
        // On kontrol uyarilari (imza, butunluk, onceki baseline ...) + uretim uyarilari.
        warnings: [...view.warnings, ...gen.warnings],
      };
      // Icindekiler (HTML) kendi ozetiyle manifeste girer; manifest.json'un ozeti paket kaydinda.
      const html = Buffer.from(indexHtml({ ...manifest, files: [...files] }), 'utf8');
      await add('00-icindekiler.html', html, { kind: 'index', basis: 'package' });
      const manifestBuf = Buffer.from(JSON.stringify({ ...manifest, files }, null, 2), 'utf8');
      await zip.addFile('manifest.json', manifestBuf);
      await zip.finish({ endStream: true });
      await sinkDone;
      const contentHash = sink.hash.digest('hex');
      const finalManifest = JSON.parse(manifestBuf.toString('utf8'));
      const fileName = `${pkg.code}_denetim_paketi.zip`;
      signal.throwIfAborted();
      return await projectTx(pid, (tx) =>
        settleProjectJob(tx, job, { state: 'done', progress: { step: 'done', done: 1, total: 1 } }, async () => {
          const current = await packageJobActor(tx, job, { lock: true });
          if (gen.clearance > current.level) throw jobAccessLost();
          await sources.validate(tx, current, pid);
          const [{ at }] = await tx.$queryRaw`SELECT timezone('UTC', clock_timestamp()) AS at`;
          await tx.auditPackage.update({
            where: { id },
            data: {
              status: 'ready',
              manifest: finalManifest,
              objectives: gen.objectives ?? undefined,
              warnings: manifest.warnings,
              contentHash,
              manifestHash: sha256(manifestBuf),
              size: sink.size,
              chunkCount: sink.seq,
              fileName,
              clearanceLevel: gen.clearance,
              contentTypes: gen.contentTypes,
              completedAt: at,
              progress: { step: 'done', done: 1, total: 1, files: files.length + 1, bytes: sink.size },
            },
          });
          await audit(tx, pid, {
            action: 'AUDIT_PACKAGE_READY',
            entityType: 'auditPackage',
            entityId: id,
            textId: pkg.code,
            actor: pkg.createdBy,
            clearanceLevel: gen.clearance,
            newValue: auditValue({ contentHash, size: sink.size, files: files.length + 1 }),
            message: `Denetim paketi üretildi: ${pkg.code} (${files.length + 1} dosya, ${sink.size} bayt).`,
          });
          await notify(tx, {
            projectId: pid,
            type: 'audit_package_ready',
            recipients: [pkg.createdBy],
            allowSelf: true,
            clearanceLevel: gen.clearance,
            title: `Denetim paketi hazır: ${pkg.code}`,
            body: pkg.code,
            mailLine: `${pkg.code} denetim paketi hazır; indirmek için bağlantıyı açın.`,
            target: { page: 'auditPackage', projectId: pid, packageId: id },
          });
        }),
      );
    } catch (error) {
      sink.destroy();
      throw error;
    }
  });
}

async function failAuditPackage(tx, job, state, code) {
  if (state === 'retry') return;
  const pkg = await tx.auditPackage.findFirst({ where: { id: job.sourceId, projectId: job.projectId } });
  if (!pkg || !activeStatus(pkg.status)) return;
  await tx.auditPackageChunk.deleteMany({ where: { packageId: pkg.id } });
  await tx.auditPackage.update({
    where: { id: pkg.id },
    data: {
      status: 'failed',
      errorCode: code,
      error: PACKAGE_ERRORS[code] ?? PACKAGE_ERRORS.GENERATION_FAILED,
      completedAt: new Date(),
    },
  });
  await audit(tx, job.projectId, {
    action: 'AUDIT_PACKAGE_FAILED',
    entityType: 'auditPackage',
    entityId: pkg.id,
    textId: pkg.code,
    actor: job.actorId,
    clearanceLevel: pkg.clearanceLevel,
    newValue: auditValue({ code }),
    message: 'Denetim paketi üretimi tamamlanamadı.',
  });
}

export function auditPackageJobHandler({ createFiles = generateFiles, afterChunk = async () => {}, chunkBytes } = {}) {
  return {
    run: (job, signal) => runAuditPackageJob(job, signal, { createFiles, afterChunk, chunkBytes }),
    transaction: (effect, job) => withAccessScope(null, () => projectTx(job.projectId, effect)),
    errorCode: (error) => (Object.hasOwn(PACKAGE_ERRORS, error?.code) ? error.code : 'GENERATION_FAILED'),
    failure: failAuditPackage,
  };
}

// ---------------------------------------------------------------------------
//  Okuma yardimcilari
// ---------------------------------------------------------------------------
async function readableTypesOf(req, db = prisma) {
  const perms = await userPermissions(db, req);
  return {
    requirement: new Set(allowedTypes(perms, 'read', 'requirement')),
    testcase: new Set(allowedTypes(perms, 'read', 'testcase')),
  };
}
const canReadAll = (pkg, readable) => {
  const ct = pkg.contentTypes && typeof pkg.contentTypes === 'object' ? pkg.contentTypes : {};
  return (
    (ct.requirement || []).every((t) => readable.requirement.has(t)) &&
    (ct.testcase || []).every((t) => readable.testcase.has(t)) &&
    // Kusur dosyasi: GET /defects ile ayni on kosul (en az bir test bileseni okunabilir).
    (!ct.defects || readable.testcase.size > 0)
  );
};

const sourcesAt = (level) => Prisma.sql`NOT EXISTS (
  SELECT 1 FROM unnest(p."baselineIds" || ARRAY(
    SELECT value->>'id' FROM jsonb_each(COALESCE(j.selectors->'previousSelection', '{}'::jsonb))
    WHERE value->>'id' IS NOT NULL
  ) || ARRAY(
    SELECT baseline->'previousBaseline'->>'id'
    FROM jsonb_array_elements(COALESCE(p.manifest->'baselines', '[]'::jsonb)) baseline
    WHERE baseline->'previousBaseline'->>'id' IS NOT NULL
  )) source(id)
  WHERE NOT EXISTS (
    SELECT 1 FROM "ProjectSnapshot" s WHERE s.id = source.id
      AND s."projectId" = p."projectId" AND s."clearanceLevel" <= ${level}
  )
)`;

const packageJobJoin = Prisma.sql`LEFT JOIN "ProjectBackgroundJob" j
  ON j."projectId" = p."projectId" AND j."sourceId" = p.id AND j.kind = 'auditPackage'`;

const packageScope = async (req, db = prisma) => activityReadScope(req, await userPermissions(db, req));
const ingestionAt = (scope, pkg = Prisma.sql`p`) => Prisma.sql`gitsis_ingestion_package_allowed(
  ${pkg}, ${scope.actorId}, ${scope.level}::int, ${scope.types}::text[], ${scope.components}::text[],
  ${scope.canReadIngestion}, ${scope.tokenVersion}::int, ${scope.expiresAt}::double precision)`;

async function assertPackageExport(db, req, pkg) {
  const { assertDocumentExport } = await import('./documentExportAccess.js');
  const ids = new Set(pkg.documentIds ?? []);
  for (const file of pkg.manifest?.files ?? []) {
    if (file.kind === 'documents') ids.add(file.documentId);
  }
  // Archive contents can outlive a transfer or a project membership change.
  if (ids.size) await assertDocumentExport(db, req, [...ids]);
}

async function loadPackage(req, pid, id, db) {
  const read = async (tx) => {
    const perms = await userPermissions(tx, req);
    if (!permits(perms, 'read')) throw bad('Bu islem icin yetkiniz yok (read).', 403, 'PERMISSION_DENIED');
    const scope = activityReadScope(req, perms);
    const where = { id: String(id), projectId: pid };
    const [visible] = await tx.$queryRaw`SELECT p.id FROM "AuditPackage" p ${packageJobJoin}
      WHERE p."projectId" = ${where.projectId} AND p.id = ${where.id} AND p."clearanceLevel" <= ${scope.level}
        AND ${sourcesAt(scope.level)} AND ${ingestionAt(scope)}`;
    if (!visible) throw packageGone();
    const pkg = await tx.auditPackage.findFirst({ where });
    if (!pkg || !canReadAll(pkg, await readableTypesOf(req, tx))) throw packageGone();
    return pkg;
  };
  return db ? read(db) : prisma.$transaction(read, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

const legacyAuditWorkbook = (pkg) =>
  pkg.manifest?.files?.some(
    (file) =>
      (file.kind === 'auditTrail' &&
        file.path === '09-denetim-izi/denetim-izi-ozeti.xlsx' &&
        (file.revisionAuditProjection !== 'portable-v1' || file.revisionSplitProjection !== 'portable-v1')) ||
      (file.kind === 'changeRequests' &&
        file.path === '06-degisiklik/degisiklik-talepleri.xlsx' &&
        file.revisionScope !== 'portable-v1'),
  );

export async function assertLegacyPackageAccess(db, pkg, scope) {
  if (!legacyAuditWorkbook(pkg)) return;
  const capture = JSON.stringify({
    id: pkg.id,
    projectId: pkg.projectId,
    baselineIds: pkg.baselineIds,
    clearanceLevel: pkg.clearanceLevel,
    manifest: pkg.manifest,
  });
  const original = Prisma.sql`jsonb_populate_record(NULL::"AuditPackage", ${capture}::jsonb)`;
  // Retention can remove the physical package while the cursor still owns its bytes.
  // Check today's authority against the captured immutable manifest and sources.
  // 2.3: uye olmayan Yonetici ('yonetici' sistem rolu) proje erisim denetimindeki kuralla okur.
  const [result] = await db.$queryRaw`SELECT EXISTS (
    SELECT 1 FROM "User" u LEFT JOIN "ProjectMember" m ON m."projectId" = ${pkg.projectId} AND m."userId" = u.id
    JOIN "SystemRole" r ON r.key = COALESCE(m."roleKey", u."roleKey")
    WHERE u.id = ${scope.actorId} AND (m.id IS NOT NULL OR u."roleKey" = 'yonetici')
      AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' AND r.key <> 'admin' AND r."isActive"
      AND (u."authProvider" IS DISTINCT FROM 'local' OR NOT u."mustChangePassword")
      AND u."tokenVersion" = ${scope.tokenVersion}::int
      AND clock_timestamp() < to_timestamp(${scope.expiresAt}::double precision)
      AND ${scope.level}::int >= COALESCE(
        (SELECT "clearanceLevel" FROM "AuditPackage" WHERE id = ${pkg.id} AND "projectId" = ${pkg.projectId}),
        ${pkg.clearanceLevel}::int)
      AND r.permissions->'read'->>'enabled' = 'true' AND ${ingestionAt(scope, original)}
  ) AS ok`;
  if (!result.ok) throw packageGone();
}

function packageView(p, { full = false, showProgress = true } = {}) {
  const base = {
    id: p.id,
    code: p.code,
    title: p.title,
    status: p.status,
    progress: showProgress ? p.progress : null,
    baselineIds: p.baselineIds,
    documentIds: p.documentIds,
    options: p.options,
    clearanceLevel: p.clearanceLevel,
    clearanceLabel: markLabel(p.clearanceLevel),
    contentHash: p.contentHash,
    manifestHash: p.manifestHash,
    size: p.size,
    fileName: p.fileName,
    errorCode: p.errorCode,
    error: p.error,
    warnings: showProgress ? p.warnings : [],
    createdBy: p.createdBy,
    createdByName: p.createdByName,
    createdAt: p.createdAt,
    startedAt: p.startedAt,
    completedAt: p.completedAt,
    fileCount: Array.isArray(p.manifest?.files) ? p.manifest.files.length + 1 : null,
  };
  if (!full) return base;
  return { ...base, manifest: p.manifest, objectives: p.objectives };
}

// ---------------------------------------------------------------------------
//  Kod (DP-NNN): degismez, yeniden kullanilmaz
// ---------------------------------------------------------------------------
async function nextCode(tx, pid) {
  await createCounter(tx, pid, SEQ_SCOPE, 0);
  for (let i = 0; i < 1000; i++) {
    const seq = await bumpCounter(tx, pid, SEQ_SCOPE, 1);
    const code = packageCode(seq);
    const used =
      await tx.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId" = ${pid} AND kind = ${CODE_KIND} AND value = ${code}`;
    if (used.length) continue;
    const taken = await tx.$queryRaw`SELECT 1 FROM "AuditPackage" WHERE "projectId" = ${pid} AND code = ${code}`;
    if (taken.length) continue;
    await insertUsedIdentifiers(tx, pid, CODE_KIND, [code]);
    return { seq, code };
  }
  throw bad('Paket kodu üretilemedi.', 500);
}

// ---------------------------------------------------------------------------
//  ZIP dogrulama (merkezi dizin; DEFLATE acma is parcacigi havuzunda)
// ---------------------------------------------------------------------------
async function zipEntryHashes(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw bad('Paket geçerli bir ZIP değil.', 422, 'PACKAGE_CORRUPT');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw bad('ZIP merkezi dizini bozuk.', 422, 'PACKAGE_CORRUPT');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (buf.readUInt32LE(local) !== 0x04034b50) throw bad('ZIP yerel başlığı bozuk.', 422, 'PACKAGE_CORRUPT');
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    const data = method === 8 ? await inflateRaw(raw) : method === 0 ? raw : null;
    if (!data) throw bad('Desteklenmeyen ZIP sıkıştırma yöntemi.', 422, 'PACKAGE_CORRUPT');
    out.set(name, { size: data.length, sha256: sha256(data), data: name === 'manifest.json' ? data : null });
  }
  return out;
}

async function readPackageBytes(pkg, db = prisma) {
  const parts = [];
  for (let seq = 0; seq < pkg.chunkCount; seq++) {
    const c = await db.auditPackageChunk.findUnique({ where: { packageId_seq: { packageId: pkg.id, seq } } });
    if (!c) break;
    parts.push(Buffer.from(c.data));
  }
  return { buf: Buffer.concat(parts), chunks: parts.length };
}

export async function verifyPackage(pkg, input) {
  const { buf, chunks } = input ?? (await readPackageBytes(pkg));
  const actualHash = sha256(buf);
  const result = {
    checkedAt: new Date().toISOString(),
    package: { expected: pkg.contentHash, actual: actualHash, ok: actualHash === pkg.contentHash, size: buf.length },
    chunks: { expected: pkg.chunkCount, actual: chunks, ok: chunks === pkg.chunkCount },
    manifest: { expected: pkg.manifestHash, actual: null, ok: false },
    files: [],
    missing: [],
    unexpected: [],
  };
  let entries;
  try {
    entries = await zipEntryHashes(buf);
  } catch (e) {
    result.error = e.message;
    result.ok = false;
    return result;
  }
  const m = entries.get('manifest.json');
  let manifest = null;
  if (m) {
    result.manifest.actual = m.sha256;
    result.manifest.ok = m.sha256 === pkg.manifestHash;
    try {
      manifest = JSON.parse(m.data.toString('utf8'));
    } catch {
      manifest = null;
    }
  }
  const listed = new Set();
  for (const f of manifest?.files || []) {
    listed.add(f.path);
    const e = entries.get(f.path);
    if (!e) {
      result.missing.push(f.path);
      continue;
    }
    result.files.push({
      path: f.path,
      size: e.size,
      expected: f.sha256,
      actual: e.sha256,
      ok: e.sha256 === f.sha256 && e.size === f.size,
    });
  }
  // Kayittaki manifest (DB) ile ZIP'teki manifest ayni dosya listesini tasimali.
  const dbFiles = new Map((pkg.manifest?.files || []).map((f) => [f.path, f.sha256]));
  const dbMismatch = (manifest?.files || []).filter((f) => dbFiles.get(f.path) !== f.sha256).map((f) => f.path);
  if (dbFiles.size !== (manifest?.files || []).length) dbMismatch.push('(dosya sayısı)');
  result.recordManifest = { ok: dbMismatch.length === 0, mismatched: dbMismatch };
  for (const name of entries.keys()) if (name !== 'manifest.json' && !listed.has(name)) result.unexpected.push(name);
  result.ok =
    result.package.ok &&
    result.chunks.ok &&
    result.manifest.ok &&
    result.recordManifest.ok &&
    !result.missing.length &&
    !result.unexpected.length &&
    result.files.every((f) => f.ok);
  return result;
}

function readyPackageSnapshot(req, id, read) {
  return prisma.$transaction(
    async (tx) => {
      const pkg = await loadPackage(req, req.params.pid, id, tx);
      if (pkg.status !== 'ready') throw bad('Paket henüz hazır değil.', 409, 'PACKAGE_NOT_READY');
      return read(tx, pkg);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 180_000 },
  );
}

async function openReadyPackageChunks(tx, pkg) {
  await tx.$executeRaw`DECLARE audit_package_chunks NO SCROLL CURSOR FOR
    SELECT c.seq, c.data, bounds.* FROM "AuditPackageChunk" c CROSS JOIN (
      SELECT count(*)::int AS count, COALESCE(sum(octet_length(data)), 0)::int AS bytes,
        min(seq) AS first, max(seq) AS last, bool_and(octet_length(data) > 0) AS nonempty
      FROM "AuditPackageChunk" WHERE "packageId" = ${pkg.id}
    ) bounds WHERE c."packageId" = ${pkg.id} ORDER BY c.seq`;
  const [row] = await tx.$queryRaw`FETCH NEXT FROM audit_package_chunks`;
  if (!row) {
    const [present] =
      await tx.$queryRaw`SELECT id FROM "AuditPackage" WHERE id = ${pkg.id} AND "projectId" = ${pkg.projectId}`;
    if (!present) throw packageGone();
  }
  if (
    !row ||
    !row.nonempty ||
    row.count !== pkg.chunkCount ||
    row.bytes !== pkg.size ||
    row.first !== 0 ||
    row.last !== pkg.chunkCount - 1
  )
    throw bad('Paket parçaları eksik.', 422, 'PACKAGE_CORRUPT');
  return row;
}

function setDownloadHeaders(res, pkg) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${pkg.fileName}"`);
  res.setHeader('Content-Length', String(pkg.size));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Hash', pkg.contentHash);
  res.setHeader('X-Classification-Level', String(pkg.clearanceLevel));
}

function waitForDrain(res) {
  return new Promise((resolve) => {
    const done = () => {
      res.off('drain', done);
      res.off('close', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
    if (res.destroyed) done();
  });
}

// ---------------------------------------------------------------------------
//  Uclar
// ---------------------------------------------------------------------------
export function auditPackageRouter() {
  const r = express.Router({ mergeParams: true });

  r.post(
    '/audit-packages/preflight',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const { view } = await preflightView(req, pid, req.body || {});
      res.set('Cache-Control', 'no-store').json(view);
    }),
  );

  r.post(
    '/audit-packages',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const actorId = actorOf(req);
      const actor = await projectJobActor(prisma, pid, actorId, currentClearance() ?? 1);
      const { view, plan } = await withProjectJobActor(actor, () => preflightView(actor.req, pid, req.body || {}));
      if (!view.canCreate)
        throw bad('Paket üretilemez: engelleyici uyarı var.', 409, 'PREFLIGHT_BLOCKED', { warnings: view.warnings });
      const name = await authorNameOf(req);
      const pkg = await projectTx(pid, async (tx) => {
        const current = await rehydrateProjectJobActor(
          tx,
          { projectId: pid, actorId, access: actor.access },
          { lock: true },
        );
        await packageSourceGuard(plan).validate(tx, current, pid);
        await assertPackageExport(tx, req, { documentIds: [...plan.merged.docs.keys()] });
        const active = await activeProjectJob(tx, pid, 'auditPackage', actorId);
        const old = await tx.$queryRaw`SELECT 1 FROM "AuditPackage"
          WHERE "projectId" = ${pid} AND status IN ('queued', 'generating') LIMIT 1`;
        if (active || old.length)
          throw bad('Bu projede üretimi süren bir denetim paketi var.', 409, 'PACKAGE_IN_PROGRESS');
        const { seq, code } = await nextCode(tx, pid);
        const row = await tx.auditPackage.create({
          data: {
            projectId: pid,
            seq,
            code,
            title: plan.title,
            baselineIds: plan.baselines.map((b) => b.snap.id),
            documentIds: [...plan.merged.docs.keys()],
            options: plan.options,
            status: 'queued',
            progress: { step: 'queued', done: 0, total: 1 },
            contentTypes: plan.contentTypes,
            clearanceLevel: plan.clearance,
            warnings: view.warnings,
            createdBy: actorOf(req),
            createdByName: name,
          },
        });
        await audit(tx, pid, {
          action: 'AUDIT_PACKAGE_CREATE',
          entityType: 'auditPackage',
          entityId: row.id,
          textId: code,
          actor: actorOf(req),
          clearanceLevel: row.clearanceLevel,
          newValue: auditValue({ baselineIds: row.baselineIds, options: plan.options }),
          message: `Denetim paketi üretimi başlatıldı: ${code} (${plan.baselines.length} baseline).`,
        });
        const job = await enqueueProjectJob(tx, {
          kind: 'auditPackage',
          projectId: pid,
          sourceId: row.id,
          actorId,
          selectors: packageJobSelectors(plan),
          access: actor.access,
        });
        if (!job) throw bad('Bu projede üretimi süren bir denetim paketi var.', 409, 'PACKAGE_IN_PROGRESS');
        return row;
      });
      res.status(202).json(packageView(pkg));
      startAuditPackageJobWorker().wake();
    }),
  );

  r.get(
    '/audit-packages',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read');
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
      const { requirement, testcase } = await readableTypesOf(req);
      const scope = await packageScope(req);
      const level = scope.level;
      const status = req.query.status ? String(req.query.status) : null;
      // The package's frozen grants and all source labels are resolved before applying the page size.
      const rows = await prisma.$queryRaw`SELECT p.id, p.code, p.title, p.status, p.progress, p."baselineIds",
        p."documentIds", p.options, p."clearanceLevel", p."contentHash", p."manifestHash", p.size, p."fileName",
        p."errorCode", p.error, p.warnings, p."createdBy", p."createdByName", p."createdAt", p."startedAt", p."completedAt"
        FROM "AuditPackage" p ${packageJobJoin}
        WHERE p."projectId" = ${pid} AND p."clearanceLevel" <= ${level}
          AND (${status}::text IS NULL OR p.status = ${status})
          AND (p.status IN ('ready', 'failed') OR p."createdBy" = ${actorOf(req)})
          AND ${sourcesAt(level)} AND ${ingestionAt(scope)}
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(p."contentTypes"->'requirement', '[]')) t
            WHERE t <> ALL(${[...requirement]}::text[]))
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(p."contentTypes"->'testcase', '[]')) t
            WHERE t <> ALL(${[...testcase]}::text[]))
          AND (p."contentTypes"->'defects' IS DISTINCT FROM 'true'::jsonb OR ${testcase.size > 0})
        ORDER BY p."createdAt" DESC, p.id DESC LIMIT ${limit}`;
      res.set('Cache-Control', 'no-store').json({ data: rows.map((row) => packageView(row)) });
    }),
  );

  r.get(
    '/audit-packages/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      let pkg = await loadPackage(req, pid, req.params.id);
      if (req.query.wait === '1' && process.env.NODE_ENV === 'test') {
        const deadline = Date.now() + 120_000;
        while (activeStatus(pkg.status) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          pkg = await loadPackage(req, pid, req.params.id);
        }
      }
      res.set('Cache-Control', 'no-store').json(
        packageView(pkg, {
          full: true,
          showProgress: !activeStatus(pkg.status) || pkg.createdBy === actorOf(req),
        }),
      );
    }),
  );

  r.get(
    '/audit-packages/:id/download',
    wrap(async (req, res) => {
      try {
        // The cursor keeps a stable chunk snapshot. Other statements on the
        // same READ COMMITTED connection see current authority after waits.
        const last = await prisma.$transaction(
          async (tx) => {
            const pkg = await loadPackage(req, req.params.pid, req.params.id, tx);
            if (pkg.status !== 'ready') throw bad('Paket henüz hazır değil.', 409, 'PACKAGE_NOT_READY');
            await assertPackageExport(tx, req, pkg);
            const scope = await packageScope(req, tx);
            let chunk = await openReadyPackageChunks(tx, pkg);
            await assertLegacyPackageAccess(tx, pkg, scope);
            const receipt = await audit(tx, pkg.projectId, {
              action: 'AUDIT_PACKAGE_DOWNLOAD',
              entityType: 'auditPackage',
              entityId: pkg.id,
              textId: pkg.code,
              actor: actorOf(req),
              clearanceLevel: pkg.clearanceLevel,
              newValue: auditValue({ contentHash: pkg.contentHash, size: pkg.size }),
              message: `Denetim paketi indirildi: ${pkg.code}.`,
            });
            await assertLegacyPackageAccess(tx, pkg, scope);
            for (let seq = 0; seq < pkg.chunkCount && !res.destroyed; seq++) {
              if (seq > 0) {
                await assertLegacyPackageAccess(tx, pkg, scope);
                [chunk] = await tx.$queryRaw`FETCH NEXT FROM audit_package_chunks`;
                await assertLegacyPackageAccess(tx, pkg, scope);
              }
              if (chunk?.seq !== seq) throw bad('Paket parçaları eksik.', 422, 'PACKAGE_CORRUPT');
              await assertPackageExport(tx, req, pkg);
              // A client can finish at Content-Length without waiting for res.end().
              // Keep the last chunk (and single-chunk headers) until the audit commits.
              if (seq === pkg.chunkCount - 1) return { pkg, scope, data: chunk.data, auditId: receipt.id };
              if (seq === 0) setDownloadHeaders(res, pkg);
              if (!res.write(Buffer.from(chunk.data))) await waitForDrain(res);
            }
            return null;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 180_000 },
        );
        if (!last || res.destroyed) return;
        // A deferred database constraint can still roll back a successful INSERT.
        // Confirm this exact receipt from outside the download transaction.
        const committed = await prisma.auditLog.findFirst({
          where: {
            id: last.auditId,
            projectId: last.pkg.projectId,
            entityId: last.pkg.id,
            action: 'AUDIT_PACKAGE_DOWNLOAD',
          },
          select: { id: true },
        });
        if (!committed) throw bad('İndirme kaydı doğrulanamadı.', 500, 'AUDIT_DOWNLOAD_NOT_RECORDED');
        await assertLegacyPackageAccess(prisma, last.pkg, last.scope);
        await assertPackageExport(prisma, req, last.pkg);
        if (res.destroyed) return;
        if (!res.headersSent) setDownloadHeaders(res, last.pkg);
        res.end(Buffer.from(last.data));
      } catch (error) {
        if (!res.headersSent && !res.destroyed) throw error;
        if (!res.destroyed) res.destroy();
      }
    }),
  );

  r.get(
    '/audit-packages/:id/verify',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const { pkg, bytes } = await readyPackageSnapshot(req, req.params.id, async (tx, pkg) => ({
        pkg,
        bytes: await readPackageBytes(pkg, tx),
      }));
      const result = await verifyPackage(pkg, bytes);
      const scope = await packageScope(req);
      await assertLegacyPackageAccess(prisma, pkg, scope);
      await prisma.$transaction(
        async (tx) => {
          await audit(tx, pid, {
            action: 'AUDIT_PACKAGE_VERIFY',
            entityType: 'auditPackage',
            entityId: pkg.id,
            textId: pkg.code,
            actor: actorOf(req),
            newValue: auditValue({ ok: result.ok }),
            message: `Denetim paketi doğrulandı: ${pkg.code} → ${result.ok ? 'tutarlı' : 'TUTARSIZ'}.`,
          });
          await assertLegacyPackageAccess(tx, pkg, scope);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
      res.set('Cache-Control', 'no-store').json({ id: pkg.id, code: pkg.code, ...result });
    }),
  );

  r.post(
    '/audit-packages/:id/objectives/:key/assessment',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const pkg = await loadPackage(req, pid, req.params.id);
      const row = await writeAssessment(req, pid, String(req.params.key), req.body, {
        packageId: pkg.id,
        packageLevel: pkg.clearanceLevel,
      });
      res.status(201).json(assessmentView(row));
    }),
  );

  return r;
}

export { buildPlan };
