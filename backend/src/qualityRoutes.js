// ============================================================================
//  qualityRoutes.js — Asama 6 (IP-6.3 .. IP-6.6): yazim kalitesi API'si.
//  Cozumleyici saf modulde (quality.js); burada ayar, saklama, muafiyet,
//  toplu is, skor / egilim, Excel ve onay kapisi. Sozlesme 14 §4-§8.
//
//  Saklama: her oge icin TEK QualityResult (son cozumleme: itemVersion,
//  settingsHash, skor, dil, EARS) + QualityFinding satirlari. Oge surumu ya da
//  proje ayari / sozluk degisince sonuc BAYAT sayilir (stale) ve okunurken
//  yeniden hesaplanir; elle yeniden hesap gerekmez.
//  Muafiyet (QualityWaiver): oge + kural + spanKey (isaretli parcanin metni);
//  yeni surumlerde de gecerlidir, isaretli parca degisince devre disi kalir.
//  Gizlilik: uc tablo da ogenin etiketini tasir (ldap-abac.sql
//  gitsis_label_item_reference) ve db.js classified kumesindedir; metni
//  okuyamayan bulguyu goremez.
// ============================================================================
import express from 'express';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { currentClearance, withAccessScope } from './access.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  audit,
  actorOf,
  assertUuid,
  isProjectLead,
  resolveRequestRole,
  safeFileName,
} from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { currentModel } from './dataModel.js';
import { loadWorkflowModel, effectiveState } from './workflow.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import {
  RULES,
  RULE_BY_ID,
  SEVERITIES,
  DEFAULT_QUALITY_SETTINGS,
  normalizeQualitySettings,
  analyzeText,
  analyzeItem,
  stepFindings,
  qualityScore,
  findDuplicates,
} from './quality.js';
import { runExtractTask } from './extractWorker.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localDay } from './localTime.js';
import { richPlainText } from './richText.js';
import { linkedAcceptanceFindings } from './qualityAcceptanceFindings.js';
import {
  activeProjectJob,
  checkpointProjectJob,
  enqueueProjectJob,
  jobAccessLost,
  jobTerminal,
  loadProjectJob,
  requestProjectJobCancel,
  settleProjectJob,
} from './projectJobQueue.js';
import { startProjectJobWorker } from './projectJobWorker.js';
import { projectJobActor, rehydrateProjectJobActor, withProjectJobActor } from './projectJobActor.js';
import {
  assertQualityJobDocument,
  qualityBatch,
  qualityJobScopeVisible,
  qualityPlanSources,
  readStableQualityRequirements,
  writeQualityPlan,
  QUALITY_BATCH,
} from './qualityJobPlan.js';

export const QUALITY_ENTITY_TYPES = ['requirement', 'testcase'];
const WORKER_THRESHOLD = 150; // bu kadar ogeden fazlasi worker'da (zaman asimli) cozulur
const level = () => currentClearance() ?? 1;

// ---------------------------------------------------------------------------
//  Ayar + sozluk
// ---------------------------------------------------------------------------
export async function loadQualityContext(db, pid) {
  const [project, glossary] = await Promise.all([
    db.project.findUnique({ where: { id: pid }, select: { qualitySettings: true } }),
    db.glossaryTerm.findMany({ where: { projectId: pid }, select: { term: true }, orderBy: { term: 'asc' } }),
  ]);
  const settings = normalizeQualitySettings(project?.qualitySettings || {});
  const terms = glossary.map((g) => ({ term: g.term }));
  const hash = createHash('sha256')
    .update(JSON.stringify({ settings, terms: terms.map((t) => t.term), v: 5 }))
    .digest('hex')
    .slice(0, 32);
  return { settings, glossary: terms, hash };
}

// ---------------------------------------------------------------------------
//  Oge yukleme
// ---------------------------------------------------------------------------
function readableTypes(perms) {
  const model = currentModel();
  return {
    requirement: new Set(
      model.typesOf('requirement').filter((t) => permits(perms, 'read', model.componentKeyOf('requirement', t))),
    ),
    testcase: new Set(model.typesOf('test').filter((t) => permits(perms, 'read', model.componentKeyOf('testcase', t)))),
  };
}

const ITEM_SELECT = {
  id: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  version: true,
  clearanceLevel: true,
  attributes: true,
};

/** Kapsamdaki gorunur + okunabilir ogeler: [{ entityType, row }]. */
export async function loadScopeItems(db, pid, perms, { documentId = null, items = null, limit = 50_000 } = {}) {
  const types = readableTypes(perms);
  let reqIds = null;
  let testIds = null;
  if (documentId) {
    const nodes = await db.documentNode.findMany({
      where: { projectId: pid, documentId },
      select: { requirementId: true, testCaseId: true },
    });
    reqIds = nodes.map((n) => n.requirementId).filter(Boolean);
    testIds = nodes.map((n) => n.testCaseId).filter(Boolean);
  }
  if (items) {
    reqIds = items.filter((x) => x.entityType === 'requirement').map((x) => x.id);
    testIds = items.filter((x) => x.entityType === 'testcase').map((x) => x.id);
  }
  const [reqs, tests] = await Promise.all([
    reqIds && !reqIds.length
      ? []
      : db.requirement.findMany({
          where: { projectId: pid, ...(reqIds ? { id: { in: reqIds } } : {}) },
          select: { ...ITEM_SELECT, plannedVerificationMethod: true },
          orderBy: { text_id: 'asc' },
          take: limit,
        }),
    testIds && !testIds.length
      ? []
      : db.testCase.findMany({
          where: { projectId: pid, ...(testIds ? { id: { in: testIds } } : {}) },
          select: { ...ITEM_SELECT, steps: true },
          orderBy: { text_id: 'asc' },
          take: limit,
        }),
  ]);
  return [
    ...reqs.filter((r) => types.requirement.has(r.type)).map((row) => ({ entityType: 'requirement', row })),
    ...tests.filter((r) => types.testcase.has(r.type)).map((row) => ({ entityType: 'testcase', row })),
  ];
}

function analysisInput(it) {
  const model = currentModel();
  return {
    key: `${it.entityType}:${it.row.id}`,
    kind: it.entityType,
    level: it.entityType === 'requirement' ? model.levelOf(it.row.type) || 'other' : 'other',
    item: {
      description: it.row.description || '',
      plannedVerificationMethod: it.row.plannedVerificationMethod ?? null,
      attributes: it.row.attributes || {},
      ...(it.entityType === 'testcase' ? { steps: it.row.steps } : {}),
    },
  };
}

/** Coklu cozumleme: kucuk kume ana is parcaciginda, buyugu worker'da (zaman asimli). */
export async function analyzeMany(inputs, ctx, { timeoutMs = 120_000 } = {}) {
  if (inputs.length <= WORKER_THRESHOLD)
    return inputs.map((x) => ({
      key: x.key,
      ...analyzeItem(x.item, { settings: ctx.settings, glossary: ctx.glossary, level: x.level, kind: x.kind }),
    }));
  return runExtractTask(
    'quality-analyze',
    { inputs, settings: ctx.settings, glossary: ctx.glossary },
    { timeoutMs, maxMemoryMb: 512 },
  );
}

// ---------------------------------------------------------------------------
//  Saklama
// ---------------------------------------------------------------------------
async function storeResults(tx, pid, pairs, settingsHash) {
  if (!pairs.length) return;
  const byType = { requirement: [], testcase: [] };
  for (const { it } of pairs) byType[it.entityType].push(it.row.id);
  for (const [entityType, ids] of Object.entries(byType)) {
    if (!ids.length) continue;
    await tx.qualityFinding.deleteMany({
      where: { projectId: pid, entityType, entityId: { in: ids }, NOT: { ruleId: 'QA-DUPLICATE' } },
    });
    await tx.qualityResult.deleteMany({ where: { projectId: pid, entityType, entityId: { in: ids } } });
  }
  await tx.qualityResult.createMany({
    data: pairs.map(({ it, res }) => ({
      projectId: pid,
      entityType: it.entityType,
      entityId: it.row.id,
      itemVersion: it.row.version ?? 1,
      settingsHash,
      score: res.score,
      language: res.language,
      earsPattern: res.ears?.pattern ?? null,
      earsConforming: res.ears ? Boolean(res.ears.conforming) : null,
      findingCount: res.findings.length,
      clearanceLevel: it.row.clearanceLevel ?? 1,
    })),
  });
  const rows = [];
  for (const { it, res } of pairs)
    for (const f of res.findings)
      rows.push({
        projectId: pid,
        entityType: it.entityType,
        entityId: it.row.id,
        itemVersion: it.row.version ?? 1,
        ruleId: f.ruleId,
        severity: f.severity,
        message: f.message.slice(0, 1000),
        suggestion: f.suggestion.slice(0, 1000),
        start: f.start,
        end: f.end,
        excerpt: f.excerpt.slice(0, 200),
        spanKey: f.spanKey,
        data: f.data ?? Prisma.DbNull,
        clearanceLevel: it.row.clearanceLevel ?? 1,
      });
  for (let i = 0; i < rows.length; i += 1000) await tx.qualityFinding.createMany({ data: rows.slice(i, i + 1000) });
}

/** Ogenin guncel sonucu (bayatsa yeniden hesaplanip saklanir). */
export async function currentItemQuality(db, pid, it, ctx) {
  const stored = await db.qualityResult.findFirst({
    where: { projectId: pid, entityType: it.entityType, entityId: it.row.id },
  });
  const fresh = stored && stored.itemVersion === (it.row.version ?? 1) && stored.settingsHash === ctx.hash;
  if (!fresh) {
    const [res] = await analyzeMany([analysisInput(it)], ctx);
    await projectTx(pid, (tx) => storeResults(tx, pid, [{ it, res }], ctx.hash));
  }
  const [result, findings, waivers] = await Promise.all([
    db.qualityResult.findFirst({ where: { projectId: pid, entityType: it.entityType, entityId: it.row.id } }),
    db.qualityFinding.findMany({
      where: { projectId: pid, entityType: it.entityType, entityId: it.row.id },
      orderBy: [{ start: 'asc' }, { ruleId: 'asc' }],
    }),
    db.qualityWaiver.findMany({ where: { projectId: pid, entityType: it.entityType, entityId: it.row.id } }),
  ]);
  const shaped = applyWaivers(findings, waivers);
  return {
    entityType: it.entityType,
    entityId: it.row.id,
    code: it.row.text_id,
    itemVersion: it.row.version ?? 1,
    analyzedVersion: result?.itemVersion ?? null,
    stale: false,
    language: result?.language ?? null,
    ears: result?.earsPattern ? { pattern: result.earsPattern, conforming: result.earsConforming } : null,
    score: qualityScore(shaped),
    findings: shaped,
    waivers: waivers.map(waiverView(findings)),
  };
}

const findingView = (f, waiver) => ({
  id: f.id,
  entityType: f.entityType,
  entityId: f.entityId,
  itemVersion: f.itemVersion,
  ruleId: f.ruleId,
  severity: f.severity,
  message: f.message,
  suggestion: f.suggestion,
  start: f.start,
  end: f.end,
  excerpt: f.excerpt,
  spanKey: f.spanKey,
  data: f.data ?? null,
  waived: Boolean(waiver),
  waiverId: waiver?.id ?? null,
});
function applyWaivers(findings, waivers) {
  const byKey = new Map(waivers.map((w) => [`${w.entityType}:${w.entityId}:${w.spanKey}`, w]));
  return findings.map((f) => findingView(f, byKey.get(`${f.entityType}:${f.entityId}:${f.spanKey}`)));
}
const waiverView = (findings) => (w) => ({
  id: w.id,
  entityType: w.entityType,
  entityId: w.entityId,
  ruleId: w.ruleId,
  spanKey: w.spanKey,
  excerpt: w.excerpt,
  reason: w.reason,
  waivedBy: w.waivedBy,
  waivedByName: w.waivedByName,
  waivedAt: w.waivedAt,
  // Isaretli parca hala metinde mi? (degilse muafiyet devre disi)
  active: findings.some((f) => f.spanKey === w.spanKey && f.entityId === w.entityId),
});

// ---------------------------------------------------------------------------
//  Durable bulk jobs. A committed group advances the database checkpoint.
// ---------------------------------------------------------------------------
const WORK_BYTES = 12 * 1024 * 1024;
const DUPLICATE_BYTES = 24 * 1024 * 1024;
const itemKey = ({ entityType, id }) => `${entityType}:${id}`;
const scopeChanged = () => bad('Tarama ayarları değişti.', 409, 'QUALITY_JOB_SETTINGS_CHANGED');
const missingJob = () => bad('İş bulunamadı.', 404, 'NOT_FOUND');

const QUALITY_ERRORS = {
  JOB_CANCELLED: ['QUALITY_JOB_CANCELLED', 'Kalite işi iptal edildi.'],
  JOB_ACCESS_LOST: ['QUALITY_JOB_ACCESS_LOST', 'Kalite işinin okuma kapsamı değişti.'],
  JOB_ATTEMPTS_EXHAUSTED: ['QUALITY_JOB_FAILED', 'Kalite işi tamamlanamadı.'],
  QUALITY_JOB_SETTINGS_CHANGED: ['QUALITY_JOB_SETTINGS_CHANGED', 'Tarama ayarları değişti.'],
  QUALITY_JOB_LIMIT: ['QUALITY_JOB_LIMIT', 'Kalite taraması sınırı aşıldı.'],
  EXTRACT_LIMIT: ['QUALITY_JOB_LIMIT', 'Kalite taraması sınırı aşıldı.'],
  QUALITY_JOB_FAILED: ['QUALITY_JOB_FAILED', 'Kalite işi tamamlanamadı.'],
};

function jobView(job) {
  const terminalError = job.state === 'failed' || job.state === 'cancelled';
  const [code, message] = QUALITY_ERRORS[job.errorCode] ?? QUALITY_ERRORS.QUALITY_JOB_FAILED;
  return {
    id: job.id,
    projectId: job.projectId,
    scope: job.selectors.scope,
    documentId: job.selectors.documentId,
    state: job.state === 'cancelled' ? 'failed' : job.state === 'retry' ? 'queued' : job.state,
    total: job.progress.total ?? 0,
    done: job.progress.done ?? 0,
    duplicatePairs: job.result?.duplicatePairs ?? 0,
    error: terminalError ? { code, message } : null,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
    stats: job.result?.stats ?? null,
  };
}

async function authorizeQualityJob(db, req, row) {
  if (!row || row.actorId !== actorOf(req)) throw missingJob();
  try {
    const actor = await rehydrateProjectJobActor(db, row, { ceiling: level() });
    if (!(await qualityJobScopeVisible(db, row, actor))) throw jobAccessLost();
  } catch (error) {
    if (error.code === 'JOB_ACCESS_LOST') throw missingJob();
    throw error;
  }
  return row;
}

async function liveQualityScope(db, job, options) {
  const actor = await rehydrateProjectJobActor(db, job, options);
  await assertQualityJobDocument(db, job.projectId, actor, job.selectors.documentId);
  return actor;
}

function assertMatchingSettings(row, actor, ctx) {
  if (row.progress.settingsHash !== ctx.hash || row.progress.modelVersion !== actor.model.version) throw scopeChanged();
}

async function initializeQualityPlan(job) {
  return projectTx(job.projectId, (tx) =>
    checkpointProjectJob(tx, job, async (row) => {
      const actor = await liveQualityScope(tx, job, { lock: true });
      if (row.progress.initialized) return { value: row.progress };
      const ctx = await loadQualityContext(tx, job.projectId);
      const items = await qualityPlanSources(tx, job.projectId, actor, job.selectors);
      await writeQualityPlan(tx, job, items);
      const progress = {
        initialized: true,
        settingsHash: ctx.hash,
        modelVersion: actor.model.version,
        total: items.length,
        done: 0,
        analyzed: 0,
        skipped: 0,
      };
      return { progress, value: progress };
    }),
  );
}

function boundedBatch(refs, visible) {
  const bytesOf = new Map(visible.map((row) => [itemKey(row), row.descriptionBytes]));
  let bytes = 0;
  let end = 0;
  for (const ref of refs) {
    bytes += bytesOf.get(itemKey(ref)) ?? 0;
    if (bytes > WORK_BYTES && end > 0) break;
    end += 1;
  }
  return refs.slice(0, end);
}

async function prepareQualityBatch(job, actor, ctx, done) {
  const refs = await qualityBatch(prisma, job, done);
  if (!refs.length) throw Object.assign(new Error('Kalite iş kapsamı okunamadı.'), { code: 'QUALITY_JOB_FAILED' });
  const visible = await qualityPlanSources(
    prisma,
    job.projectId,
    actor,
    { ...job.selectors, items: refs },
    { withBytes: true },
  );
  const selected = boundedBatch(refs, visible);
  const versions = new Map(selected.map((ref) => [itemKey(ref), ref.version]));
  const rows = await loadScopeItems(prisma, job.projectId, actor.perms, { items: selected });
  const items = rows.filter(({ entityType, row }) => row.version === versions.get(itemKey({ entityType, id: row.id })));
  const stored =
    job.selectors.force || !items.length
      ? []
      : await prisma.qualityResult.findMany({
          where: {
            projectId: job.projectId,
            settingsHash: ctx.hash,
            OR: QUALITY_ENTITY_TYPES.map((entityType) => ({
              entityType,
              entityId: { in: items.filter((it) => it.entityType === entityType).map((it) => it.row.id) },
            })),
          },
          select: { entityType: true, entityId: true, itemVersion: true },
        });
  const fresh = new Map(
    stored.map((row) => [itemKey({ entityType: row.entityType, id: row.entityId }), row.itemVersion]),
  );
  const pending = items.filter(({ entityType, row }) => fresh.get(itemKey({ entityType, id: row.id })) !== row.version);
  return { selected, pending };
}

async function commitQualityBatch(job, ctx, selected, pairs) {
  return projectTx(job.projectId, (tx) =>
    checkpointProjectJob(tx, job, async (row) => {
      const actor = await liveQualityScope(tx, job, { lock: true });
      assertMatchingSettings(row, actor, await loadQualityContext(tx, job.projectId));
      if (row.progress.settingsHash !== ctx.hash) throw scopeChanged();
      const visible = await qualityPlanSources(tx, job.projectId, actor, { ...job.selectors, items: selected });
      if (visible.length !== selected.length) throw jobAccessLost();
      const byKey = new Map(visible.map((item) => [itemKey(item), item]));
      const stable = pairs.filter(
        ({ it }) => it.row.version === byKey.get(itemKey({ entityType: it.entityType, id: it.row.id }))?.version,
      );
      const currentPairs = stable.map(({ it, res }) => ({
        it: {
          ...it,
          row: {
            ...it.row,
            clearanceLevel: byKey.get(itemKey({ entityType: it.entityType, id: it.row.id })).clearanceLevel,
          },
        },
        res,
      }));
      await storeResults(tx, job.projectId, currentPairs, ctx.hash);
      const progress = {
        ...row.progress,
        done: selected.at(-1).seq,
        analyzed: row.progress.analyzed + stable.length,
        skipped: row.progress.skipped + selected.length - stable.length,
      };
      return { progress, value: progress };
    }),
  );
}

async function qualityDuplicateInputs(job, actor, signal) {
  const stable = await readStableQualityRequirements(prisma, job, actor);
  const refs = [];
  const items = [];
  let used = 0;
  for (let i = 0; i < stable.length; i += 40) {
    signal.throwIfAborted();
    const plan = stable.slice(i, i + 40);
    const versions = new Map(plan.map((row) => [row.id, row.version]));
    const batch = await loadScopeItems(prisma, job.projectId, actor.perms, {
      items: plan.map((row) => ({ ...row, entityType: 'requirement' })),
    });
    for (const { row } of batch) {
      if (row.version !== versions.get(row.id)) continue;
      const text = richPlainText(row.description || '');
      used += Buffer.byteLength(text);
      if (used > DUPLICATE_BYTES) return { refs, items, partial: true };
      refs.push({ ...row, description: undefined });
      items.push({ id: row.id, text });
    }
  }
  return { refs, items, partial: false };
}

async function replaceDuplicates(tx, job, ctx, actor, scanned, pairs) {
  const live = new Map((await readStableQualityRequirements(tx, job, actor)).map((item) => [item.id, item]));
  const byId = new Map(scanned.filter((row) => row.version === live.get(row.id)?.version).map((row) => [row.id, row]));
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += QUALITY_BATCH) {
    await tx.$executeRaw`DELETE FROM "QualityFinding" q
      WHERE q."projectId" = ${job.projectId} AND q."entityType" = 'requirement' AND q."ruleId" = 'QA-DUPLICATE'
        AND q."clearanceLevel" <= ${actor.level} AND q."entityId" = ANY(${ids.slice(i, i + QUALITY_BATCH)}::text[])
        AND q.data->>'otherId' = ANY(${ids}::text[])`;
  }
  const valid = pairs.filter((pair) => byId.has(pair.a) && byId.has(pair.b));
  const def = RULE_BY_ID.get('QA-DUPLICATE');
  const rows = [];
  for (const p of valid) {
    for (const [self, other] of [
      [p.a, p.b],
      [p.b, p.a],
    ]) {
      const r = live.get(self);
      const o = live.get(other);
      rows.push({
        projectId: job.projectId,
        entityType: 'requirement',
        entityId: self,
        itemVersion: r.version,
        ruleId: 'QA-DUPLICATE',
        severity: ctx.settings.rules?.['QA-DUPLICATE']?.severity || def.severity,
        message: def.explanation.tr,
        suggestion: def.suggestion.tr,
        start: 0,
        end: 0,
        excerpt: byId.get(other).text_id,
        spanKey: `QA-DUPLICATE:${other}`,
        data: { otherId: other, otherCode: byId.get(other).text_id, similarity: p.similarity },
        clearanceLevel: Math.max(r.clearanceLevel, o.clearanceLevel),
      });
    }
  }
  for (let i = 0; i < rows.length; i += 1000) await tx.qualityFinding.createMany({ data: rows.slice(i, i + 1000) });
  return valid.length;
}

export function qualityJobHandler({ afterBatch = async () => {}, analyze = analyzeMany } = {}) {
  return {
    errorCode: (error) => (Object.hasOwn(QUALITY_ERRORS, error?.code) ? error.code : 'QUALITY_JOB_FAILED'),
    run: async (job, signal) => {
      const actor = await liveQualityScope(prisma, job);
      return withProjectJobActor(actor, async () => {
        let progress = await initializeQualityPlan(job);
        const ctx = await loadQualityContext(prisma, job.projectId);
        assertMatchingSettings({ progress }, actor, ctx);
        while (progress.done < progress.total) {
          signal.throwIfAborted();
          const { selected, pending } = await prepareQualityBatch(job, actor, ctx, progress.done);
          const analyzed = new Map(
            (pending.length ? await analyze(pending.map(analysisInput), ctx) : []).map((res) => [res.key, res]),
          );
          const pairs = pending.map((it) => ({
            it,
            res: analyzed.get(itemKey({ entityType: it.entityType, id: it.row.id })),
          }));
          if (pairs.some(({ res }) => !res))
            throw Object.assign(new Error('Eksik tarama sonucu.'), { code: 'QUALITY_JOB_FAILED' });
          progress = await commitQualityBatch(job, ctx, selected, pairs);
          await afterBatch(job, progress);
        }
        signal.throwIfAborted();
        const includeDuplicates = job.selectors.duplicates && ruleOn(ctx.settings, 'QA-DUPLICATE');
        const input = includeDuplicates ? await qualityDuplicateInputs(job, actor, signal) : null;
        const threshold = ctx.settings.duplicateThreshold;
        const pairs = !input
          ? []
          : input.items.length > WORKER_THRESHOLD
            ? await runExtractTask(
                'quality-duplicates',
                { items: input.items, threshold },
                { timeoutMs: 180_000, maxMemoryMb: 768 },
              )
            : findDuplicates(input.items, { threshold });
        return projectTx(job.projectId, (tx) =>
          settleProjectJob(tx, job, { state: 'done' }, async (row) => {
            const current = await liveQualityScope(tx, job, { lock: true });
            assertMatchingSettings(row, current, await loadQualityContext(tx, job.projectId));
            if (!(await qualityJobScopeVisible(tx, row, current))) throw jobAccessLost();
            const duplicatePairs = input ? await replaceDuplicates(tx, job, ctx, current, input.refs, pairs) : 0;
            await audit(tx, job.projectId, {
              action: 'QUALITY_ANALYSIS',
              entityType: 'project',
              entityId: job.projectId,
              actor: job.actorId,
            });
            return {
              duplicatePairs,
              stats: {
                analyzed: row.progress.analyzed,
                skipped: row.progress.skipped,
                ms: Date.now() - row.createdAt.getTime(),
                ...(input?.partial ? { duplicatesPartial: true } : {}),
              },
            };
          }),
        );
      });
    },
  };
}

let qualityWorker;
export function startQualityJobWorker() {
  qualityWorker ??= withAccessScope(null, () =>
    startProjectJobWorker(prisma, { quality: qualityJobHandler() }, { concurrency: 1 }),
  );
  return qualityWorker;
}

async function waitForQualityJob(row) {
  const deadline = Date.now() + 120_000;
  while (!jobTerminal(row) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    row = await loadProjectJob(prisma, row.projectId, 'quality', row.id);
    if (!row) throw missingJob();
  }
  return row;
}

const ruleOn = (settings, id) => settings.enabled && settings.rules?.[id]?.enabled !== false;

// ---------------------------------------------------------------------------
//  Ozet / skor
// ---------------------------------------------------------------------------
/** Kapsamin (belge / proje) kalite ozeti. Bayat ogeler sayilir ama skora girmez. */
export async function qualitySummary(db, pid, perms, { documentId = null } = {}) {
  const ctx = await loadQualityContext(db, pid);
  const items = await loadScopeItems(db, pid, perms, { documentId });
  const ids = items.map((x) => x.row.id);
  const [results, findings, waivers] = ids.length
    ? await Promise.all([
        db.qualityResult.findMany({ where: { projectId: pid, entityId: { in: ids } } }),
        db.qualityFinding.findMany({
          where: { projectId: pid, entityId: { in: ids } },
          select: {
            id: true,
            entityType: true,
            entityId: true,
            ruleId: true,
            severity: true,
            spanKey: true,
            itemVersion: true,
          },
        }),
        db.qualityWaiver.findMany({ where: { projectId: pid, entityId: { in: ids } } }),
      ])
    : [[], [], []];
  const resBy = new Map(results.map((r) => [`${r.entityType}:${r.entityId}`, r]));
  const waived = new Set(waivers.map((w) => `${w.entityType}:${w.entityId}:${w.spanKey}`));
  const byItem = new Map();
  for (const f of findings) {
    const k = `${f.entityType}:${f.entityId}`;
    if (!byItem.has(k)) byItem.set(k, []);
    byItem.get(k).push({ ...f, waived: waived.has(`${k}:${f.spanKey}`) });
  }
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  const byRule = {};
  let analyzed = 0;
  let stale = 0;
  let notAnalyzed = 0;
  let scoreSum = 0;
  let openBlocking = 0;
  let waivedCount = 0;
  for (const it of items) {
    const k = `${it.entityType}:${it.row.id}`;
    const r = resBy.get(k);
    if (!r) {
      notAnalyzed += 1;
      continue;
    }
    if (r.itemVersion !== (it.row.version ?? 1) || r.settingsHash !== ctx.hash) {
      stale += 1;
      continue;
    }
    analyzed += 1;
    const fs = byItem.get(k) || [];
    scoreSum += qualityScore(fs);
    for (const f of fs) {
      if (f.waived) {
        waivedCount += 1;
        continue;
      }
      bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
      byRule[f.ruleId] = (byRule[f.ruleId] || 0) + 1;
      if (f.severity === 'blocking') openBlocking += 1;
    }
  }
  const linked = await linkedAcceptanceFindings(db, pid, readableTypes(perms), items, ctx.settings, { documentId });
  for (const f of linked) {
    bySeverity[f.severity] += 1;
    byRule[f.ruleId] = (byRule[f.ruleId] || 0) + 1;
  }
  return {
    scope: documentId ? 'document' : 'project',
    documentId,
    items: items.length,
    analyzed,
    stale,
    notAnalyzed,
    score: analyzed ? Math.round((scoreSum / analyzed) * 10) / 10 : null,
    openFindings: Object.values(bySeverity).reduce((a, b) => a + b, 0),
    openBlocking,
    waived: waivedCount,
    bySeverity,
    byRule,
    settingsHash: ctx.hash,
  };
}

/** Onay kapisi: politika aciksa ogenin acik engelleyici kalite bulgusu yok olmali. */
export async function assertQualityGate(db, req, pid, entityType, entityId) {
  if (!QUALITY_ENTITY_TYPES.includes(entityType)) return;
  const p = await db.project.findUnique({ where: { id: pid }, select: { approvalRequiresQuality: true } });
  if (!p?.approvalRequiresQuality) return;
  const row =
    entityType === 'requirement'
      ? await db.requirement.findFirst({
          where: { id: entityId, projectId: pid },
          select: { ...ITEM_SELECT, plannedVerificationMethod: true },
        })
      : await db.testCase.findFirst({
          where: { id: entityId, projectId: pid },
          select: { ...ITEM_SELECT, steps: true },
        });
  if (!row) return;
  const ctx = await loadQualityContext(db, pid);
  const q = await currentItemQuality(db, pid, { entityType, row }, ctx);
  const open = q.findings.filter((f) => f.severity === 'blocking' && !f.waived);
  if (open.length)
    throw bad(`Onay için açık engelleyici kalite bulgusu olmamalı (${open.length}).`, 409, 'QUALITY_REQUIRED', {
      findings: open.map((f) => ({ id: f.id, ruleId: f.ruleId, excerpt: f.excerpt })),
    });
}

// ---------------------------------------------------------------------------
//  Onaydan once acik bulgu ozeti (belge onay pencereleri)
// ---------------------------------------------------------------------------
const OPEN_ITEMS_MAX = 50;
const OPEN_ITEM_FINDINGS = 3;
const bySeverityOrder = (a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity);

/** Yururlukte olan ve onaylanmamis kapsam ogeleri. */
async function unapprovedItems(db, pid, items) {
  const wfm = await loadWorkflowModel(db, pid);
  const live = new Set();
  for (const entityType of QUALITY_ENTITY_TYPES) {
    const ids = items.filter((x) => x.entityType === entityType).map((x) => x.row.id);
    if (!ids.length) continue;
    const model = entityType === 'requirement' ? db.requirement : db.testCase;
    const rows = await model.findMany({
      where: { projectId: pid, id: { in: ids } },
      select: { id: true, type: true, approvalStatus: true, workflowState: true },
    });
    for (const row of rows) {
      if (row.approvalStatus === 'Approved') continue;
      const wf = wfm.workflowFor(row.type);
      if (wf && effectiveState(wf, row)?.category === 'obsolete') continue;
      live.add(`${entityType}:${row.id}`);
    }
  }
  return items.filter((it) => live.has(`${it.entityType}:${it.row.id}`));
}

/**
 * Belgenin onaysiz maddelerindeki acik (muaf olmayan, 'info' disi) bulgular. Anlik cozumlenir,
 * veritabanina YAZMAZ; yakin kopya (proje taramasi urunu) dahil degildir.
 */
export async function openDocumentFindings(db, pid, perms, documentId) {
  const ctx = await loadQualityContext(db, pid);
  const items = await unapprovedItems(db, pid, await loadScopeItems(db, pid, perms, { documentId }));
  const [results, waivers] = items.length
    ? await Promise.all([
        analyzeMany(items.map(analysisInput), ctx),
        db.qualityWaiver.findMany({ where: { projectId: pid, entityId: { in: items.map((x) => x.row.id) } } }),
      ])
    : [[], []];
  const resultBy = new Map(results.map((r) => [r.key, r]));
  const linked = await linkedAcceptanceFindings(db, pid, readableTypes(perms), items, ctx.settings, { documentId });
  for (const f of linked) resultBy.get(`${f.entityType}:${f.entityId}`)?.findings.push(f);
  const waived = new Set(waivers.map((w) => `${w.entityType}:${w.entityId}:${w.spanKey}`));
  const bySeverity = Object.fromEntries(SEVERITIES.filter((s) => s !== 'info').map((s) => [s, 0]));
  const listed = [];
  for (const { entityType, row } of items) {
    const key = `${entityType}:${row.id}`;
    const open = (resultBy.get(key)?.findings || [])
      .filter((f) => f.severity !== 'info' && !waived.has(`${key}:${f.spanKey}`))
      .sort(bySeverityOrder);
    if (!open.length) continue;
    for (const f of open) bySeverity[f.severity] += 1;
    listed.push({
      entityType,
      entityId: row.id,
      code: row.text_id,
      total: open.length,
      findings: open
        .slice(0, OPEN_ITEM_FINDINGS)
        .map(({ ruleId, severity, excerpt, messages }) => ({ ruleId, severity, excerpt, messages })),
    });
  }
  listed.sort(
    (a, b) =>
      bySeverityOrder(a.findings[0], b.findings[0]) ||
      String(a.code).localeCompare(String(b.code), undefined, { numeric: true }),
  );
  return {
    documentId,
    checked: items.length,
    itemsWithFindings: listed.length,
    total: listed.reduce((n, it) => n + it.total, 0),
    bySeverity,
    items: listed.slice(0, OPEN_ITEMS_MAX),
  };
}

// ---------------------------------------------------------------------------
//  Rotalar
// ---------------------------------------------------------------------------
async function assertLead(req) {
  const role = await resolveRequestRole(prisma, req);
  if (role.key === 'pm' || isProjectLead(req)) return;
  throw bad('Kalite ayarlarını yalnız Proje Yürütücüsü değiştirebilir.', 403, 'PERMISSION_DENIED');
}
async function readPerms(req) {
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read')) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return perms;
}
function reasonFrom(body, label = 'Gerekce') {
  const reason = normalizeReason(body?.reason);
  if (!isMeaningfulReason(reason)) throw bad(`${label} zorunludur (en az 3 harf/rakam).`, 400, 'REASON_REQUIRED');
  return reason.slice(0, 500);
}
async function loadOneItem(pid, perms, entityType, id) {
  if (!QUALITY_ENTITY_TYPES.includes(entityType))
    throw bad('entityType requirement | testcase olmalı.', 400, 'VALIDATION');
  assertUuid(id, 'id');
  const items = await loadScopeItems(prisma, pid, perms, { items: [{ entityType, id }] });
  if (!items.length) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
  return items[0];
}

function filterFindings(list, q) {
  return list.filter(
    (f) =>
      (!q.ruleId || f.ruleId === q.ruleId) &&
      (!q.severity || f.severity === q.severity) &&
      (!q.entityType || f.entityType === q.entityType) &&
      (q.status === 'all' || (q.status === 'waived' ? f.waived : !f.waived)),
  );
}

/** Kapsamdaki taze bulgular (bayat ogelerinki atlanir; `stale` sayilir). */
async function scopeFindings(pid, perms, q) {
  const ctx = await loadQualityContext(prisma, pid);
  const items = await loadScopeItems(prisma, pid, perms, { documentId: q.documentId || null });
  const byId = new Map(items.map((x) => [x.row.id, x]));
  const ids = [...byId.keys()];
  if (!ids.length) return { findings: [], stale: 0, items: 0 };
  const [results, findings, waivers] = await Promise.all([
    prisma.qualityResult.findMany({ where: { projectId: pid, entityId: { in: ids } } }),
    prisma.qualityFinding.findMany({
      where: { projectId: pid, entityId: { in: ids } },
      orderBy: [{ entityId: 'asc' }, { start: 'asc' }],
    }),
    prisma.qualityWaiver.findMany({ where: { projectId: pid, entityId: { in: ids } } }),
  ]);
  const fresh = new Set(
    results
      .filter((r) => byId.get(r.entityId) && r.itemVersion === (byId.get(r.entityId).row.version ?? 1))
      .filter((r) => r.settingsHash === ctx.hash)
      .map((r) => `${r.entityType}:${r.entityId}`),
  );
  const stale = results.length - fresh.size;
  const shaped = applyWaivers(
    findings.filter((f) => fresh.has(`${f.entityType}:${f.entityId}`)),
    waivers,
  ).map((f) => {
    const it = byId.get(f.entityId);
    return { ...f, code: it?.row.text_id ?? null, title: it?.row.title ?? '' };
  });
  const linked = await linkedAcceptanceFindings(prisma, pid, readableTypes(perms), items, ctx.settings, q);
  return { findings: filterFindings([...linked, ...shaped], { status: 'open', ...q }), stale, items: items.length };
}

// Attach peer evidence only to interactive reads, never to the score, approval gate or AI input.
async function itemQualityResponse(req, res) {
  const { pid, entityType, id } = req.params;
  const perms = await readPerms(req);
  const it = await loadOneItem(pid, perms, entityType, id);
  const ctx = await loadQualityContext(prisma, pid);
  const result = await currentItemQuality(prisma, pid, it, ctx);
  const linked = await linkedAcceptanceFindings(prisma, pid, readableTypes(perms), [it], ctx.settings);
  res.json({ ...result, findings: [...linked, ...result.findings] });
}

export function qualityRouter() {
  const router = express.Router({ mergeParams: true });

  router.get(
    '/quality/rules',
    wrap(async (req, res) => {
      await readPerms(req);
      const ctx = await loadQualityContext(prisma, req.params.pid);
      res.json({
        rules: RULES.map((r) => ({
          ...r,
          enabled: ctx.settings.enabled && ctx.settings.rules?.[r.id]?.enabled !== false,
          effectiveSeverity: ctx.settings.rules?.[r.id]?.severity || r.severity,
        })),
        severities: SEVERITIES,
      });
    }),
  );

  router.get(
    '/quality/settings',
    wrap(async (req, res) => {
      await readPerms(req);
      const ctx = await loadQualityContext(prisma, req.params.pid);
      res.json({ settings: ctx.settings, defaults: DEFAULT_QUALITY_SETTINGS, settingsHash: ctx.hash });
    }),
  );

  router.put(
    '/quality/settings',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertLead(req);
      const body = req.body || {};
      if (!body.settings || typeof body.settings !== 'object')
        throw bad('settings nesnesi zorunlu.', 400, 'VALIDATION');
      const reason = reasonFrom(body);
      // Tur 2 (F2-15): istege bagli iyimser denetim. expectedHash = GET'in settingsHash'i;
      // proje kilidi altinda guncel ozetle karsilastirilir (verilmezse son yazan kazanir).
      if (body.expectedHash !== undefined && typeof body.expectedHash !== 'string')
        throw bad('expectedHash metin olmalı.', 400, 'VALIDATION');
      let before = await loadQualityContext(prisma, pid);
      const next = normalizeQualitySettings(body.settings);
      await projectTx(pid, async (tx) => {
        if (body.expectedHash !== undefined) {
          before = await loadQualityContext(tx, pid);
          if (before.hash !== body.expectedHash)
            throw bad('Kalite ayarları siz düzenlerken değişti. Yenileyip tekrar deneyin.', 409, 'VERSION_CONFLICT', {
              settingsHash: before.hash,
            });
        }
        await tx.project.update({ where: { id: pid }, data: { qualitySettings: next } });
        await audit(tx, pid, {
          action: 'QUALITY_SETTINGS_UPDATE',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          oldValue: JSON.stringify(before.settings),
          newValue: JSON.stringify(next),
          reason,
          message: 'Yazım kalitesi ayarları güncellendi.',
        });
      });
      const after = await loadQualityContext(prisma, pid);
      res.json({ settings: after.settings, settingsHash: after.hash });
    }),
  );

  // Proje belirsiz sozcuk listesi: JSON alisverisi.
  router.get(
    '/quality/ambiguity-words',
    wrap(async (req, res) => {
      await readPerms(req);
      const ctx = await loadQualityContext(prisma, req.params.pid);
      res.json({ format: 'gitsis-ambiguity-words/1', words: ctx.settings.ambiguityWords });
    }),
  );
  router.post(
    '/quality/ambiguity-words/import',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertLead(req);
      const body = req.body || {};
      const reason = reasonFrom(body);
      const mode = body.mode === 'replace' ? 'replace' : 'merge';
      const words = body.words && typeof body.words === 'object' ? body.words : null;
      if (!words || (!Array.isArray(words.tr) && !Array.isArray(words.en)))
        throw bad('words { tr: [], en: [] } zorunlu.', 400, 'VALIDATION');
      const before = await loadQualityContext(prisma, pid);
      const cur = before.settings.ambiguityWords;
      const merged = {
        tr: mode === 'replace' ? words.tr || [] : [...cur.tr, ...(words.tr || [])],
        en: mode === 'replace' ? words.en || [] : [...cur.en, ...(words.en || [])],
      };
      const next = normalizeQualitySettings({ ...before.settings, ambiguityWords: merged });
      await projectTx(pid, async (tx) => {
        await tx.project.update({ where: { id: pid }, data: { qualitySettings: next } });
        await audit(tx, pid, {
          action: 'QUALITY_SETTINGS_UPDATE',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          field: 'ambiguityWords',
          oldValue: JSON.stringify(cur),
          newValue: JSON.stringify(next.ambiguityWords),
          reason,
          message: `Belirsiz sözcük listesi içe aktarıldı (${mode}).`,
        });
      });
      res.json({ words: next.ambiguityWords });
    }),
  );

  // Canli editor ipucu: tek metin, DB'ye yazmaz. entityType + entityId verilirse
  // (okunabilir kayitli oge) o ogenin muafiyetli bulgulari isaretlenir.
  router.post(
    '/quality/analyze-text',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const body = req.body || {};
      const text = body.html ?? body.text;
      if (typeof text !== 'string') throw bad('text ya da html metin olmalı.', 400, 'VALIDATION');
      if (text.length > 100_000) throw bad('Metin en fazla 100000 karakter.', 413, 'TEXT_TOO_LARGE');
      const item = body.entityId ? await loadOneItem(pid, perms, body.entityType, String(body.entityId)) : null;
      const ctx = await loadQualityContext(prisma, pid);
      const levelArg =
        body.level ||
        (body.itemType && currentModel().levelOf(String(body.itemType))) ||
        (body.entityType === 'testcase' ? 'other' : null);
      const kind = item?.entityType || body.entityType;
      const r = analyzeText(text, {
        kind,
        settings: ctx.settings,
        glossary: ctx.glossary,
        level: levelArg,
        language: body.language,
      });
      let { findings, score } = r;
      if (kind === 'testcase' && body.steps !== undefined) {
        const steps = body.steps;
        if (
          !Array.isArray(steps) ||
          steps.length > 200 ||
          steps.some(
            (row) => !row || ['action', 'expected'].some((k) => typeof row[k] !== 'string' || row[k].length > 4000),
          )
        ) {
          throw bad('Geçersiz test adımları.', 400, 'VALIDATION');
        }
        findings = [...findings, ...stepFindings(steps, ctx.settings, r.language)];
        score = qualityScore(findings);
      }
      if (item) {
        const waivers = await prisma.qualityWaiver.findMany({
          where: { projectId: pid, entityType: item.entityType, entityId: item.row.id },
          select: { spanKey: true },
        });
        const waived = new Set(waivers.map((w) => w.spanKey));
        findings = findings.map((f) => (waived.has(f.spanKey) ? { ...f, waived: true } : f));
        score = qualityScore(findings);
      }
      res.json({ language: r.language, score, ears: r.ears, stats: r.stats, findings });
    }),
  );

  router.get(
    '/quality/open-findings',
    wrap(async (req, res) => {
      const perms = await readPerms(req);
      const documentId = assertUuid(String(req.query.documentId || ''), 'documentId');
      res.json(await openDocumentFindings(prisma, req.params.pid, perms, documentId));
    }),
  );

  router.get('/quality/items/:entityType/:id', wrap(itemQualityResponse));
  router.post('/quality/items/:entityType/:id/analyze', wrap(itemQualityResponse));

  router.post(
    '/quality/jobs',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await readPerms(req);
      const body = req.body || {};
      const scope = ['project', 'document', 'selection'].includes(body.scope) ? body.scope : 'project';
      const documentId = scope === 'document' ? assertUuid(String(body.documentId || ''), 'documentId') : null;
      let items = null;
      if (scope === 'selection') {
        if (!Array.isArray(body.items) || !body.items.length || body.items.length > 5000)
          throw bad('items 1..5000 { entityType, id } olmalı.', 400, 'VALIDATION');
        items = body.items.map((x) => {
          if (!QUALITY_ENTITY_TYPES.includes(x?.entityType)) throw bad('Geçersiz entityType.', 400, 'VALIDATION');
          return { entityType: x.entityType, id: assertUuid(String(x.id), 'id') };
        });
      }
      const selectors = {
        scope,
        documentId,
        items,
        force: body.force === true,
        duplicates: body.duplicates !== false && scope !== 'selection',
      };
      const queued = await projectTx(pid, async (tx) => {
        const actorId = actorOf(req);
        const actor = await projectJobActor(tx, pid, actorId, level(), { lock: true });
        try {
          await assertQualityJobDocument(tx, pid, actor, documentId);
        } catch (error) {
          if (error.code === 'JOB_ACCESS_LOST') throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
          throw error;
        }
        const previous = await activeProjectJob(tx, pid, 'quality', actorId);
        if (previous) {
          let visible;
          try {
            visible = jobView(await authorizeQualityJob(tx, req, previous));
          } catch (error) {
            if (error.status !== 404) throw error;
          }
          throw bad(
            'Bu projede çalışan bir kalite işi var.',
            409,
            'QUALITY_JOB_RUNNING',
            visible ? { job: visible } : undefined,
          );
        }
        if (items) {
          const visible = await qualityPlanSources(tx, pid, actor, selectors);
          selectors.items = visible.map(({ entityType, id }) => ({ entityType, id }));
        }
        const job = await enqueueProjectJob(tx, {
          kind: 'quality',
          projectId: pid,
          actorId,
          selectors,
          access: actor.access,
        });
        if (!job) throw bad('Bu projede çalışan bir kalite işi var.', 409, 'QUALITY_JOB_RUNNING');
        return job;
      });
      res.status(202).json(jobView(queued));
      startQualityJobWorker().wake();
    }),
  );
  router.get(
    '/quality/jobs/:jobId',
    wrap(async (req, res) => {
      await readPerms(req);
      const load = loadProjectJob(prisma, req.params.pid, 'quality', String(req.params.jobId));
      let row = await authorizeQualityJob(prisma, req, await load);
      if (req.query.wait === '1') row = await authorizeQualityJob(prisma, req, await waitForQualityJob(row));
      res.json(jobView(row));
    }),
  );
  router.delete(
    '/quality/jobs/:jobId',
    wrap(async (req, res) => {
      await readPerms(req);
      const pid = req.params.pid;
      const row = await projectTx(pid, async (tx) => {
        const stored = await loadProjectJob(tx, pid, 'quality', String(req.params.jobId));
        return requestProjectJobCancel(tx, await authorizeQualityJob(tx, req, stored));
      });
      res.json(jobView(row));
      startQualityJobWorker().wake();
    }),
  );

  router.get(
    '/quality/summary',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      if (documentId) assertUuid(documentId, 'documentId');
      res.json(await qualitySummary(prisma, pid, perms, { documentId }));
    }),
  );

  router.get(
    '/quality/findings',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const q = {
        documentId: req.query.documentId ? String(req.query.documentId) : null,
        ruleId: req.query.ruleId ? String(req.query.ruleId) : null,
        severity: req.query.severity ? String(req.query.severity) : null,
        entityType: req.query.entityType ? String(req.query.entityType) : null,
        status: ['open', 'waived', 'all'].includes(req.query.status) ? req.query.status : 'open',
      };
      if (q.documentId) assertUuid(q.documentId, 'documentId');
      if (req.query.format === 'xlsx' && q.documentId) {
        const { assertDocumentExport } = await import('./documentExportAccess.js');
        await assertDocumentExport(prisma, req, q.documentId);
      }
      const { findings, stale, items } = await scopeFindings(pid, perms, q);
      if (req.query.format === 'xlsx') return writeFindingsXlsx(req, res, pid, findings, req.query.lang);
      const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 200, 1), 2000);
      res.json({
        total: findings.length,
        offset,
        limit,
        stale,
        items,
        findings: findings.slice(offset, offset + limit),
      });
    }),
  );

  router.get(
    '/quality/tbd',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      const { findings } = await scopeFindings(pid, perms, { documentId, ruleId: 'QA-TBD', status: 'all' });
      const byItem = new Map();
      for (const f of findings) {
        const k = `${f.entityType}:${f.entityId}`;
        if (!byItem.has(k))
          byItem.set(k, { entityType: f.entityType, entityId: f.entityId, code: f.code, title: f.title, tokens: [] });
        byItem.get(k).tokens.push({ text: f.excerpt, start: f.start, waived: f.waived });
      }
      res.json({ total: byItem.size, items: [...byItem.values()] });
    }),
  );

  router.get(
    '/quality/duplicates',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      const { findings } = await scopeFindings(pid, perms, { documentId, ruleId: 'QA-DUPLICATE', status: 'all' });
      const seen = new Set();
      const pairs = [];
      for (const f of findings) {
        const other = f.data?.otherId;
        const k = [f.entityId, other].sort().join(':');
        if (!other || seen.has(k)) continue;
        seen.add(k);
        pairs.push({
          a: { id: f.entityId, code: f.code },
          b: { id: other, code: f.data.otherCode },
          similarity: f.data.similarity,
          waived: f.waived,
        });
      }
      pairs.sort((x, y) => y.similarity - x.similarity);
      res.json({ total: pairs.length, pairs });
    }),
  );

  router.get(
    '/quality/trend',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      if (documentId) assertUuid(documentId, 'documentId');
      res.json(await qualityTrend(pid, perms, documentId));
    }),
  );

  router.post(
    '/quality/waivers',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const body = req.body || {};
      const it = await loadOneItem(pid, perms, body.entityType, String(body.entityId || ''));
      const comp = currentModel().componentKeyOf(it.entityType, it.row.type);
      if (!permits(perms, 'write', comp)) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const reason = reasonFrom(body, 'Muafiyet gerekcesi');
      const findingId = body.findingId ? String(body.findingId) : null;
      const f = findingId
        ? await prisma.qualityFinding.findFirst({
            where: { id: findingId, projectId: pid, entityType: it.entityType, entityId: it.row.id },
          })
        : await prisma.qualityFinding.findFirst({
            where: {
              projectId: pid,
              entityType: it.entityType,
              entityId: it.row.id,
              spanKey: String(body.spanKey || ''),
            },
          });
      if (!f) throw bad('Kalite bulgusu bulunamadı.', 404, 'NOT_FOUND');
      const role = await resolveRequestRole(prisma, req);
      const name = req.auth?.name || role?.userName || null;
      const w = await projectTx(pid, async (tx) => {
        const existing = await tx.qualityWaiver.findFirst({
          where: { projectId: pid, entityType: it.entityType, entityId: it.row.id, spanKey: f.spanKey },
        });
        if (existing) throw bad('Bu bulgu zaten muaf.', 409, 'ALREADY_WAIVED');
        const created = await tx.qualityWaiver.create({
          data: {
            projectId: pid,
            entityType: it.entityType,
            entityId: it.row.id,
            ruleId: f.ruleId,
            spanKey: f.spanKey,
            excerpt: f.excerpt,
            reason,
            waivedBy: actorOf(req),
            waivedByName: name,
            clearanceLevel: it.row.clearanceLevel ?? 1,
          },
        });
        await audit(tx, pid, {
          action: 'QUALITY_WAIVE',
          entityType: it.entityType,
          entityId: it.row.id,
          textId: it.row.text_id,
          actor: actorOf(req),
          field: f.ruleId,
          newValue: f.excerpt,
          reason,
          message: `Kalite bulgusu muaf tutuldu (${f.ruleId}): "${f.excerpt.slice(0, 80)}".`,
        });
        return created;
      });
      res.status(201).json(waiverView([f])(w));
    }),
  );
  router.delete(
    '/quality/waivers/:waiverId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await readPerms(req);
      const w = await prisma.qualityWaiver.findFirst({ where: { id: String(req.params.waiverId), projectId: pid } });
      if (!w) throw bad('Muafiyet bulunamadı.', 404, 'NOT_FOUND');
      const it = await loadOneItem(pid, perms, w.entityType, w.entityId);
      if (!permits(perms, 'write', currentModel().componentKeyOf(it.entityType, it.row.type)))
        throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const reason = reasonFrom(req.body || {});
      await projectTx(pid, async (tx) => {
        await tx.qualityWaiver.delete({ where: { id: w.id } });
        await audit(tx, pid, {
          action: 'QUALITY_UNWAIVE',
          entityType: w.entityType,
          entityId: w.entityId,
          textId: it.row.text_id,
          actor: actorOf(req),
          field: w.ruleId,
          oldValue: w.excerpt,
          reason,
          message: `Kalite muafiyeti kaldırıldı (${w.ruleId}).`,
        });
      });
      res.json({ ok: true });
    }),
  );

  return router;
}

// ---------------------------------------------------------------------------
//  Egilim: belge baseline'lari boyunca skor (dondurulmus icerik cozulur; yazmaz)
// ---------------------------------------------------------------------------
async function qualityTrend(pid, perms, documentId) {
  const ctx = await loadQualityContext(prisma, pid);
  const types = readableTypes(perms);
  const snaps = await prisma.projectSnapshot.findMany({
    where: { projectId: pid, ...(documentId ? { documentId } : { documentId: { not: null } }) },
    select: { id: true, name: true, documentVersionLabel: true, createdAt: true, documentId: true },
    orderBy: { createdAt: 'asc' },
    take: 50,
  });
  const model = currentModel();
  const points = [];
  for (const s of snaps) {
    const items = await prisma.snapshotItem.findMany({
      where: { snapshotId: s.id, entityType: { in: ['requirement', 'testcase'] } },
      select: { entityType: true, data: true },
    });
    let sum = 0;
    let n = 0;
    for (const x of items) {
      const d = x.data || {};
      if (!types[x.entityType]?.has(d.type) || (d.clearanceLevel ?? 1) > level()) continue;
      const r = analyzeItem(
        {
          description: d.description || '',
          plannedVerificationMethod: d.plannedVerificationMethod ?? null,
          attributes: d.attributes || {},
          steps: d.steps,
        },
        {
          settings: ctx.settings,
          glossary: ctx.glossary,
          level: x.entityType === 'requirement' ? model.levelOf(d.type) || 'other' : 'other',
          kind: x.entityType,
        },
      );
      sum += r.score;
      n += 1;
    }
    points.push({
      baselineId: s.id,
      name: s.name,
      versionLabel: s.documentVersionLabel || null,
      documentId: s.documentId,
      createdAt: s.createdAt,
      items: n,
      score: n ? Math.round((sum / n) * 10) / 10 : null,
    });
  }
  const current = await qualitySummary(prisma, pid, perms, { documentId });
  return { documentId, points, current: { score: current.score, items: current.items, analyzed: current.analyzed } };
}

async function writeFindingsXlsx(req, res, pid, findings, langRaw) {
  const lang = langRaw === 'en' ? 'en' : 'tr';
  const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
  const H =
    lang === 'en'
      ? ['ID', 'Title', 'Rule', 'Severity', 'Excerpt', 'Explanation', 'Suggestion', 'Version', 'Waived']
      : ['ID', 'Başlık', 'Kural', 'Ciddiyet', 'Alıntı', 'Açıklama', 'Öneri', 'Sürüm', 'Muaf'];
  const SEV = {
    tr: { blocking: 'Engelleyici', major: 'Önemli', minor: 'Küçük', info: 'Bilgi' },
    en: { blocking: 'Blocking', major: 'Major', minor: 'Minor', info: 'Info' },
  };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="Kalite_Bulgulari_${safeFileName(project?.name)}_${localDay()}.xlsx"`,
  );
  res.setHeader('Cache-Control', 'no-store');
  const sheet = lang === 'en' ? 'Quality findings' : 'Kalite bulguları';
  const xlsx = new XlsxStreamWriter(res, [sheet]);
  await xlsx.start();
  await xlsx.addSheet(sheet, { widths: [16, 30, 22, 12, 40, 50, 40, 8, 8] }, async (s) => {
    await s.addRow(H, XLSX_STYLE.HEADER_BLUE);
    for (const f of findings)
      await s.addRow([
        f.code || '',
        f.title || '',
        `${f.ruleId} — ${RULE_BY_ID.get(f.ruleId)?.title?.[lang] || ''}`,
        SEV[lang][f.severity] || f.severity,
        f.excerpt,
        f.messages?.[lang] ?? f.message,
        f.suggestions?.[lang] ?? f.suggestion,
        f.itemVersion,
        f.waived ? (lang === 'en' ? 'Yes' : 'Evet') : '',
      ]);
  });
  await xlsx.finish();
  await prisma.auditLog
    .create({
      data: {
        projectId: pid,
        action: 'EXPORT',
        entityType: 'project',
        entityId: pid,
        actor: actorOf(req),
        message: `Kalite bulguları dışa aktarıldı (xlsx): ${findings.length} satır.`,
      },
    })
    .catch(() => {});
}

/**
 * Saklanmis sonuclardan hizli ozet (yeniden hesaplamaz): gozden gecirme
 * kampanyasi ayrintisi icin. refs: [{ entityType, entityId, version }]
 */
export async function storedQualitySummary(db, pid, refs) {
  const list = refs.filter((r) => QUALITY_ENTITY_TYPES.includes(r.entityType));
  const out = { items: list.length, analyzed: 0, stale: 0, notAnalyzed: 0, score: null, openBlocking: 0, openMajor: 0 };
  if (!list.length) return out;
  const ids = list.map((r) => r.entityId);
  const [results, findings, waivers] = await Promise.all([
    db.qualityResult.findMany({ where: { projectId: pid, entityId: { in: ids } } }),
    db.qualityFinding.findMany({
      where: { projectId: pid, entityId: { in: ids } },
      select: { entityId: true, severity: true, spanKey: true },
    }),
    db.qualityWaiver.findMany({
      where: { projectId: pid, entityId: { in: ids } },
      select: { entityId: true, spanKey: true },
    }),
  ]);
  const res = new Map(results.map((r) => [r.entityId, r]));
  const waived = new Set(waivers.map((w) => `${w.entityId}:${w.spanKey}`));
  let sum = 0;
  const fresh = new Set();
  for (const r of list) {
    const q = res.get(r.entityId);
    if (!q) out.notAnalyzed += 1;
    else if (r.version != null && q.itemVersion !== r.version) out.stale += 1;
    else {
      out.analyzed += 1;
      fresh.add(r.entityId);
    }
  }
  const byItem = new Map();
  for (const f of findings) {
    if (!fresh.has(f.entityId)) continue;
    const w = waived.has(`${f.entityId}:${f.spanKey}`);
    if (!byItem.has(f.entityId)) byItem.set(f.entityId, []);
    byItem.get(f.entityId).push({ severity: f.severity, waived: w });
    if (!w && f.severity === 'blocking') out.openBlocking += 1;
    if (!w && f.severity === 'major') out.openMajor += 1;
  }
  for (const id of fresh) sum += qualityScore(byItem.get(id) || []);
  out.score = out.analyzed ? Math.round((sum / out.analyzed) * 10) / 10 : null;
  return out;
}
