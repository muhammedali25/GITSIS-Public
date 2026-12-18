// ============================================================================
//  ocrJobs.js — Faz 1 (OCR ek): uzun suren OCR'in kutuphane belgesi uzerinde
//  ARKA PLAN isi olarak calistirilmasi.
//
//  Neden: 100 sayfalik bir tarama dakikalar surer; HTTP istegi bunu tasiyamaz
//  (nginx proxy_read_timeout 300 sn). Is kuyruga alinir, istek hemen doner,
//  arayuz `GET /documents/:id/ocr` ile ilerlemeyi (pagesDone/pagesTotal) izler.
//
//  Durum modeli (ProjectDocument.textStatus DEGISMEZ — semada yeni sutun yok;
//  eski arayuzler bilinmeyen textStatus degeriyle bozulmasin diye):
//    ocr_required  OCR gerekli, baslatilmadi
//    ocr_pending   kuyrukta            (bellek)
//    ocr_running   calisiyor           (bellek, ilerleme)
//    ocr_done      bitti, metin yazildi (denetim kaydi: guven/sayfa ozeti)
//    ocr_failed    hata / iptal / kesinti (kod + ileti)
//    not_needed    belgenin metin katmani var
//  Kalici iz: AuditLog (DOCUMENT_UPDATE, field 'ocr'); surec yeniden
//  baslarsa 'started' kaydi olup canli is yoksa durum `ocr_failed`
//  (OCR_INTERRUPTED) olur ve yeniden baslatilabilir. Tek sunucu sureci
//  varsayilir (ilerleme bellektedir).
//
//  Metin kurali: OCR metni belgenin extractedText'i BOSKEN bir kez yazilir.
//  Cok az metin katmani (orn. yalniz alt bilgi damgasi) varsa, yalniz bu
//  belgeye dayanan gereksinim ve aktif madde cikarma onerisi YOKSA degistirilir
//  (aksi halde sourceStart/End araliklari kayardi) — degilse OCR_TEXT_EXISTS.
// ============================================================================
import { createPrismaClient } from './db.js';
import { withAccessScope, currentClearance } from './access.js';
import { getOcrProvider, needsOcr } from './textProviders.js';
import { getOcrStatus } from './ocrProvider.js';
import { logger } from './logger.js';
import { projectTxFor } from './chainCommon.js';
import { requestAfterLock } from './whatIfAccess.js';
import { assertPermission } from './permissions.js';

const prisma = createPrismaClient();

const KEEP_FINISHED_MS = 10 * 60_000;
const MAX_QUEUE = 50;
const jobs = new Map(); // `${projectId}:${documentId}` -> job
const queue = [];
let active = 0;
const idleWaiters = [];

const maxJobs = () => Math.min(Math.max(Number.parseInt(process.env.OCR_MAX_JOBS || '1', 10) || 1, 1), 4);
const keyOf = (pid, id) => `${pid}:${id}`;

export class OcrJobError extends Error {
  constructor(code, message, status = 409) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function auditOcr(tx, job, payload, message, clearanceLevel) {
  await tx.auditLog.create({
    data: {
      projectId: job.projectId,
      action: 'DOCUMENT_UPDATE',
      entityType: 'document',
      entityId: job.documentId,
      field: 'ocr',
      newValue: JSON.stringify(payload),
      actor: job.actor,
      clearanceLevel,
      message,
    },
  });
}

const errInfo = (e) =>
  e instanceof OcrJobError || e?.name === 'OcrError'
    ? { code: e.code, message: e.message }
    : { code: 'OCR_FAILED', message: 'OCR işlemi tamamlanamadı. Belge erişiminizi kontrol edip yeniden deneyin.' };

function pruneFinished() {
  const now = Date.now();
  for (const [k, j] of jobs)
    if ((j.state === 'ocr_done' || j.state === 'ocr_failed') && now - j.finishedAt > KEEP_FINISHED_MS) jobs.delete(k);
}

export async function canReplaceText(tx, projectId, documentId) {
  const [reqs, props, nodes] = await Promise.all([
    tx.requirement.count({
      where: {
        projectId,
        sourceDocumentId: documentId,
        deletedAt: undefined,
        OR: [{ deletedAt: null }, { deletedAt: { not: null } }],
      },
    }),
    tx.ingestionProposal.count({
      where: { projectId, sourceDocumentId: documentId, status: { in: ['draft', 'committed'] } },
    }),
    tx.documentNode.count({
      where: {
        projectId,
        document: { sourceDocumentId: documentId },
        OR: [{ sourceStart: { not: null } }, { sourceEnd: { not: null } }, { sourcePage: { not: null } }],
      },
    }),
  ]);
  return reqs === 0 && props === 0 && nodes === 0;
}

// Arsivdeki proje salt okunur: OCR metni yazilmaz (is basinda ve yazmadan hemen once denetlenir).
const archivedError = () =>
  new OcrJobError('PROJECT_ARCHIVED', 'Proje arşivde. Arşivden çıkınca yeniden deneyin.', 409);

async function authorizedJobTx(job, fn) {
  return projectTxFor(prisma, job.projectId, async (tx) => {
    const active = await tx.$queryRaw`SELECT id FROM "Project"
      WHERE id = ${job.projectId} AND "archivedAt" IS NULL FOR SHARE`;
    if (!active.length) throw archivedError();
    const req = { auth: { userId: job.actor, tv: job.tokenVersion }, params: { pid: job.projectId } };
    const fresh = await requestAfterLock(tx, req, job.projectId);
    await assertPermission(tx, fresh, job.projectId, 'write');
    const level = fresh.auth.clearanceLevel;
    const [row] = await tx.$queryRaw`SELECT "clearanceLevel" FROM "ProjectDocument"
      WHERE id = ${job.documentId} AND "projectId" = ${job.projectId} AND "clearanceLevel" <= ${level} FOR UPDATE`;
    if (!row) throw new OcrJobError('DOCUMENT_NOT_FOUND', 'Belge bulunamadı.', 404);
    return withAccessScope(level, () => fn(tx, row.clearanceLevel), job.actor);
  });
}

async function execute(job) {
  const { projectId, documentId } = job;
  job.state = 'ocr_running';
  job.startedAt = Date.now();
  try {
    const provider = getOcrProvider();
    if (!provider?.recognize) throw new OcrJobError('OCR_UNAVAILABLE', 'OCR saglayicisi kayitli degil.', 503);
    const doc = await authorizedJobTx(job, async (tx, level) => {
      await auditOcr(tx, job, { state: 'started' }, 'OCR başladı.', level);
      return tx.projectDocument.findFirst({
        where: { id: documentId, projectId },
        select: { content: true, ext: true, fileName: true, extractedText: true },
      });
    });
    if (!doc) throw new OcrJobError('DOCUMENT_NOT_FOUND', 'Belge bulunamadi.', 404);
    const out = await provider.recognize({
      buffer: Buffer.from(doc.content),
      ext: doc.ext,
      fileName: doc.fileName,
      languages: ['tur', 'eng'],
      signal: job.abort.signal,
      onProgress: ({ pagesDone, pagesTotal }) => {
        job.pagesDone = pagesDone;
        job.pagesTotal = pagesTotal;
      },
    });
    const text = String(out?.text || '').replace(/\r\n?/g, '\n');
    if (!text.trim()) throw new OcrJobError('OCR_EMPTY', 'OCR metin uretemedi (sayfalar bos ya da okunamadi).', 422);
    const result = {
      engine: out.engine || { name: provider.name },
      pagesTotal: out.pagesTotal ?? out.pages?.length ?? null,
      pagesOcr: out.pagesOcr ?? null,
      meanConfidence: out.meanConfidence ?? null,
      lowConfidencePages: out.lowConfidencePages || [],
      pagesWithoutText: out.pagesWithoutText || [],
      unscoredPages: out.unscoredPages || [],
      retainedLayerPages: out.retainedLayerPages || [],
      pages: (out.pageInfo || [])
        .slice(0, 5000)
        .map((p) => ({ page: p.page, source: p.source, confidence: p.confidence })),
      chars: text.length,
      pageStarts: pageStartsOfPages(text, out.pages),
    };
    await authorizedJobTx(job, async (tx, level) => {
      if (doc.extractedText !== text) {
        // Gizli dayanakların varlığı da sabit metni korur. Yalnız evet/hayır okunur.
        const replace = await withAccessScope(5, () => canReplaceText(tx, projectId, documentId));
        if (!replace) throw new OcrJobError('OCR_TEXT_EXISTS', 'Mevcut metne dayanan kayıtlar var.');
      }
      if (job.abort.signal.aborted) throw new OcrJobError('OCR_CANCELLED', 'OCR iptal edildi.');
      const upd = await tx.projectDocument.updateMany({
        where: { id: documentId, projectId, extractedText: doc.extractedText },
        data: { extractedText: text, textStatus: 'ready' },
      });
      if (upd.count !== 1) throw new OcrJobError('OCR_TEXT_EXISTS', 'Belge metni bu sırada değişti.');
      await auditOcr(tx, job, { state: 'done', ...result }, 'OCR tamamlandı.', level);
    });
    job.result = result;
    job.state = 'ocr_done';
    job.pagesDone = job.pagesTotal = job.result.pagesTotal ?? job.pagesTotal;
  } catch (e) {
    job.state = 'ocr_failed';
    job.error = errInfo(e);
    logger.warn('ocr.job_failed', { documentId, code: job.error.code, err: e });
    // Arsivlenmis projeye denetim satiri da yazilmaz.
    if (job.error.code !== 'PROJECT_ARCHIVED')
      await authorizedJobTx(job, (tx, level) =>
        auditOcr(tx, job, { state: 'failed', ...job.error }, 'OCR tamamlanamadı.', level),
      ).catch(() => logger.warn('ocr.audit_failed', { documentId }));
  } finally {
    job.finishedAt = Date.now();
  }
}

function pump() {
  while (active < maxJobs() && queue.length) {
    const job = queue.shift();
    if (job.state !== 'ocr_pending') continue;
    active += 1;
    withAccessScope(job.clearanceLevel, () => execute(job), job.actor).finally(() => {
      active -= 1;
      pump();
      if (!active && !queue.length) while (idleWaiters.length) idleWaiters.shift()();
    });
  }
}

/** Tum isler bitene kadar bekler (testler / kapatma). */
export function waitForOcrIdle() {
  if (!active && !queue.length) return Promise.resolve();
  return new Promise((r) => idleWaiters.push(r));
}
export function resetOcrJobs() {
  for (const j of jobs.values()) j.abort?.abort();
  jobs.clear();
  queue.length = 0;
}

/**
 * Yetkilendirilmis, HAFIF belge satiri (icerik ve tam metin okunmaz): { id, ext, fileName, extractedText: ilk 4000 karakter }.
 * Istek kapsami gizlilik suzgeci hem Prisma sorgusunda hem ham SQL'de uygulanir; gorunmeyen belge => null.
 */
export async function loadDocForOcr(projectId, id) {
  const meta = await prisma.projectDocument.findFirst({
    where: { id, projectId },
    select: { id: true, ext: true, fileName: true, clearanceLevel: true },
  });
  if (!meta) return null;
  const level = currentClearance() ?? 1;
  const rows = await prisma.$queryRaw`
    SELECT substring(coalesce("extractedText", '') from 1 for 4000) AS head,
      ("extractedText" IS NOT NULL AND "extractedText" <> '') AS "hasStoredText"
    FROM "ProjectDocument"
    WHERE "id" = ${id} AND "projectId" = ${projectId} AND "clearanceLevel" <= ${level}`;
  return rows.length ? { ...meta, extractedText: rows[0].head, hasStoredText: rows[0].hasStoredText } : null;
}

/** Sayfa baslangic konumlari: sayfa metinleri '\n\n' ile birlestirilmisse kesin, degilse null. */
export function pageStartsOfPages(text, pages) {
  if (!Array.isArray(pages) || !pages.length || pages.join('\n\n') !== text) return null;
  const starts = [];
  let at = 0;
  for (const p of pages) {
    starts.push(at);
    at += String(p).length + 2;
  }
  return starts;
}

const jobView = (j) => ({
  state: j.state,
  pagesDone: j.pagesDone,
  pagesTotal: j.pagesTotal,
  startedAt: j.startedAt ? new Date(j.startedAt).toISOString() : null,
  finishedAt: j.finishedAt ? new Date(j.finishedAt).toISOString() : null,
  ...(j.result ? { ...j.result, pages: undefined } : {}),
  ...(j.error ? { error: j.error } : {}),
});

/**
 * Belgenin OCR gorunumu.
 * @param {{ id: string, ext: string, extractedText?: string|null }} doc  yetkilendirilmis belge (icerik gerekmez)
 */
export async function ocrView(projectId, doc) {
  pruneFinished();
  const text = String(doc.extractedText || '');
  const status = await getOcrStatus();
  const engine = {
    available: status.available,
    state: status.state,
    pdf: status.pdf,
    missingLanguages: status.languages.missing,
    reasons: status.reasons,
  };
  const base = { documentId: doc.id, engine, needsOcr: needsOcr({ ext: doc.ext, text, numPages: 1 }) };
  const live = jobs.get(keyOf(projectId, doc.id));
  if (live)
    return { ...base, ...jobView(live), engine: live.result ? { ...engine, used: live.result.engine } : engine };
  // Kalici iz (son OCR denetim kaydi)
  const last = await prisma.auditLog.findFirst({
    where: { projectId, entityType: 'document', entityId: doc.id, action: 'DOCUMENT_UPDATE', field: 'ocr' },
    orderBy: { createdAt: 'desc' },
    select: { newValue: true, createdAt: true },
  });
  const rec = (() => {
    try {
      return last?.newValue ? JSON.parse(last.newValue) : null;
    } catch {
      return null;
    }
  })();
  if (rec?.state === 'done' && (doc.hasStoredText || text.trim()))
    return {
      ...base,
      state: 'ocr_done',
      pagesDone: rec.pagesTotal ?? null,
      pagesTotal: rec.pagesTotal ?? null,
      finishedAt: last.createdAt.toISOString(),
      meanConfidence: rec.meanConfidence ?? null,
      lowConfidencePages: rec.lowConfidencePages || [],
      pagesWithoutText: rec.pagesWithoutText || [],
      unscoredPages: rec.unscoredPages || [],
      retainedLayerPages: rec.retainedLayerPages || [],
      pagesOcr: rec.pagesOcr ?? null,
      pageStarts: rec.pageStarts ?? null,
      engine: { ...engine, ...(rec.engine ? { used: rec.engine } : {}) },
    };
  if (rec?.state === 'failed')
    return {
      ...base,
      state: 'ocr_failed',
      error: { code: rec.code, message: rec.message },
      finishedAt: last.createdAt.toISOString(),
    };
  if (rec?.state === 'started')
    return {
      ...base,
      state: 'ocr_failed',
      error: { code: 'OCR_INTERRUPTED', message: 'Sunucu yeniden başladığı için OCR yarım kaldı. Yeniden başlatın.' },
    };
  return { ...base, state: base.needsOcr ? 'ocr_required' : 'not_needed' };
}

/** OCR'i tamamlanmis belge icin gorunum (aksi halde null): ingestion textSource / sayfa baslangici / guven icin. */
export async function ocrResultOf(projectId, doc) {
  const v = await ocrView(projectId, doc);
  return v.state === 'ocr_done' ? v : null;
}

/**
 * OCR'i kuyruga alir (bos/durum uygunsa). Zaten pending/running ise mevcut isi dondurur.
 * @param {{ projectId:string, doc:{id:string,ext:string,extractedText?:string|null}, actor?:string|null, retry?:boolean }} p
 */
export async function requestOcr({ projectId, doc, actor = null, retry = false, pagesWithoutText, tokenVersion }) {
  const status = await getOcrStatus();
  const provider = getOcrProvider();
  const key = keyOf(projectId, doc.id);
  const live = jobs.get(key);
  if (live && (live.state === 'ocr_pending' || live.state === 'ocr_running')) return ocrView(projectId, doc);
  if (!status.available || !provider?.recognize)
    throw new OcrJobError(
      'OCR_UNAVAILABLE',
      `Bu sunucuda OCR kullanilamiyor (${status.state}). Yonetici OCR motorunu kurmali (OPERATIONS.md).`,
      503,
    );
  const view = await ocrView(projectId, doc);
  const missingLayers = doc.ext === '.pdf' && Array.isArray(pagesWithoutText) && pagesWithoutText.length > 0;
  if (view.state === 'ocr_done' || (view.state === 'not_needed' && !missingLayers)) return view;
  if (view.state === 'ocr_failed' && !retry) return view;
  const user = actor && (await prisma.user.findUnique({ where: { id: actor }, select: { tokenVersion: true } }));
  if (!user) throw new OcrJobError('PERMISSION_DENIED', 'OCR için proje yazma yetkisi gerekiyor.', 403);
  const existing = jobs.get(key);
  if (existing && existing !== live) return ocrView(projectId, doc);
  if (queue.length >= MAX_QUEUE)
    throw new OcrJobError('OCR_QUEUE_FULL', 'OCR kuyrugu dolu; sonra tekrar deneyin.', 429);
  const job = {
    projectId,
    documentId: doc.id,
    actor,
    tokenVersion: tokenVersion ?? user.tokenVersion,
    clearanceLevel: currentClearance() ?? 1,
    state: 'ocr_pending',
    pagesDone: 0,
    pagesTotal: null,
    abort: new AbortController(),
    createdAt: Date.now(),
  };
  jobs.set(key, job);
  queue.push(job);
  pump();
  return ocrView(projectId, doc);
}

/** Calisan/bekleyen isi iptal eder. */
export async function cancelOcr({ projectId, doc }) {
  const j = jobs.get(keyOf(projectId, doc.id));
  if (!j || (j.state !== 'ocr_pending' && j.state !== 'ocr_running'))
    throw new OcrJobError('OCR_NOT_RUNNING', 'Bu belge icin calisan OCR yok.', 409);
  if (j.state === 'ocr_pending') {
    j.state = 'ocr_failed';
    j.error = { code: 'OCR_CANCELLED', message: 'OCR iptal edildi.' };
    j.finishedAt = Date.now();
    const index = queue.indexOf(j);
    if (index >= 0) queue.splice(index, 1);
    await authorizedJobTx(j, (tx, level) =>
      auditOcr(tx, j, { state: 'failed', ...j.error }, 'OCR kuyrukta iptal edildi.', level),
    ).catch(() => logger.warn('ocr.audit_failed', { documentId: doc.id }));
  } else j.abort.abort();
  return ocrView(projectId, doc);
}

export const ocrQueueStats = () => ({ active, pending: queue.filter((j) => j.state === 'ocr_pending').length });
