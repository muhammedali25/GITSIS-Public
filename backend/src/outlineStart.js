import multer from 'multer';
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { actorOf, assertPerm, audit, bad, fail, isProjectLead, prisma, projectTx, wrap } from './chainCommon.js';
import { assertClearance } from './access.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { assertDocumentEdit } from './documentRounds.js';
import { TEMPLATE_LIMITS } from './docxTemplate.js';
import { isValidSortKey, keyAfter } from './sortKey.js';
import { storePurpose } from './documentPurpose.js';
import { commonSectionBodies } from './systemInfo.js';
import { addIntroBodies } from './documentIntro.js';
import { buildOutlinePlan, digest, documentOutline, invalidPlan, limitError } from './outlinePlan.js';
import {
  assertNarrativeEditable,
  assertNodeKindAllowed,
  DOC_NODE_MAX,
  loadDocumentForWrite,
  withDocumentWriter,
} from './specDocuments.js';

const multipart = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fields: 1, parts: 3, fileSize: TEMPLATE_LIMITS.maxFileBytes, fieldSize: 1024 * 1024 },
}).single('file');

// One JSON payload plus the original Word bytes. No preview files or tokens
// persist, and final creation always repeats validation on the uploaded bytes.
export function outlineUpload(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  return multipart(req, res, (err) => {
    if (err) return fail(res, err.code?.startsWith('LIMIT_') ? limitError() : invalidPlan());
    try {
      const payload = JSON.parse(req.body.payload);
      if (!req.file || !payload?.outline || Array.isArray(payload)) throw invalidPlan();
      req.body = payload;
    } catch {
      return fail(res, invalidPlan());
    }
    return next();
  });
}

let workers = 0;
async function readWord(file) {
  const ext = /\.(docx|dotx)$/i.exec(file.originalname || '')?.[1].toLowerCase();
  const invalid = () => bad('Güvenli bir DOCX veya DOTX dosyası seçin.', 422, 'OUTLINE_FILE');
  if (!ext || !file.buffer?.length) throw invalid();
  if (workers >= 3) throw bad('Word işleme kapasitesi dolu. Yeniden deneyin.', 429, 'OUTLINE_BUSY');
  const worker = new Worker(new URL('./outlineWord.js', import.meta.url), {
    workerData: { outlineStart: true, buffer: file.buffer, dotx: ext === 'dotx' },
    resourceLimits: { maxOldGenerationSizeMb: 384 },
  });
  workers++;
  let timer;
  try {
    const data = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(limitError()), 30000);
      worker.once('message', resolve);
      worker.once('error', () => reject(invalid()));
      worker.once('exit', () => reject(invalid()));
    });
    if (data.error === 'OUTLINE_LIMIT') throw limitError();
    if (data.error === 'OUTLINE_EMPTY')
      throw bad(
        'Başlık bulunamadı. Word’de bir başlık yazıp Başlık 1 stilini uygulayın ve dosyayı yeniden seçin.',
        422,
        'OUTLINE_EMPTY',
      );
    if (data.error === 'OUTLINE_MACRO') throw bad('Makro içeren dosyalar kabul edilmez.', 422, 'OUTLINE_MACRO');
    if (data.error) throw invalid();
    return { ...data, digest: digest(file.buffer), dotx: ext === 'dotx' };
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    workers--;
  }
}

export async function prepareOutline(req) {
  const input = req.body?.outline;
  if (input === undefined && !req.file) return null;
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalidPlan();
  if (req.file) {
    if (input.sourceId != null) throw invalidPlan();
    return { input, word: await readWord(req.file) };
  }
  if (typeof input.sourceId !== 'string' || !input.sourceId || input.sourceId.length > 128) throw invalidPlan();
  return { input };
}

async function sourceOf(tx, req, pid, prepared, targetId) {
  if (!prepared) throw invalidPlan();
  if (prepared.word) return prepared.word;
  if (prepared.input.sourceId === targetId) throw invalidPlan();
  return documentOutline(tx, req, pid, prepared.input.sourceId);
}

async function targetForWrite(tx, req, pid, id) {
  const doc = await loadDocumentForWrite(pid, id, req, tx);
  await assertDocumentEdit(req, pid, doc, { db: tx });
  await assertNarrativeEditable(tx, pid, doc);
  if ((await changeRequestBlockedIds(tx, pid, 'document', [doc.id])).has(doc.id))
    throw bad('İmzalı sürüme bölüm eklemek için değişiklik talebi gerekiyor.', 409, 'CHANGE_REQUEST_REQUIRED');
  return doc;
}

// Only a newly allocated dedicated type can receive version 1. Never replace
// a shared or existing type's active template. activeTemplateOf reads this pair.
async function installFormat(tx, req, doc, type, format) {
  if (!isProjectLead(req)) throw bad('Şablon için proje yürütücüsü yetkisi gerekli.', 403, 'PROJECT_LEAD_REQUIRED');
  await assertPerm(req, 'manage_documents');
  if (!type.dedicated || !format) throw invalidPlan();
  const projectId = doc.projectId;
  const clearanceLevel = doc.clearanceLevel;
  const actor = actorOf(req);
  const content = Buffer.from(format.buffer);
  const fileName = 'outline.dotx';
  const file = await tx.projectDocument.create({
    data: {
      projectId,
      clearanceLevel,
      fileName,
      ext: '.dotx',
      size: content.length,
      content,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
      uploadedBy: actor,
      textStatus: 'unsupported',
      description: `Word şablonu: ${type.name} v1`,
    },
    select: { id: true },
  });
  const tpl = await tx.documentTemplate.create({
    data: {
      projectId,
      typeKey: type.key,
      version: 1,
      fileId: file.id,
      fileName,
      report: format.report,
      placeholders: [...new Set(format.report.placeholders.map((p) => p.name))],
      clearanceLevel,
      createdBy: actor,
      isActive: true,
    },
  });
  await audit(tx, projectId, {
    actor,
    action: 'TEMPLATE_UPLOAD',
    clearanceLevel,
    entityType: 'document-template',
    entityId: tpl.id,
    textId: type.key + ' v1',
    message: 'Dokümana özel Word şablonu oluşturuldu.',
  });
}

export async function applyOutlineTx(tx, req, doc, type, prepared, creating = false) {
  const pid = doc.projectId;
  const { input } = prepared;
  assertClearance(doc.clearanceLevel);
  if (creating) await targetForWrite(tx, req, pid, doc.id);
  if (!type || type.generated || !type.isActive) throw bad('Doküman türü düzenlenemez.', 409, 'DOCUMENT_TYPE_INACTIVE');
  assertNodeKindAllowed(type, 'heading');
  const source = await sourceOf(tx, req, pid, prepared, doc.id);
  const plan = buildOutlinePlan(source, input, doc.clearanceLevel);
  if (plan.some((row) => row.body)) assertNodeKindAllowed(type, 'text');
  if (input.keepFormat) {
    if (!creating || !source.dotx) throw invalidPlan();
    await installFormat(tx, req, doc, type, source.format);
  }
  return appendPlanTx(tx, req, doc, plan, prepared.word ? 'word' : 'document');
}

export async function applyPurposeTx(tx, req, doc, type, purpose, ids) {
  assertClearance(doc.clearanceLevel);
  await targetForWrite(tx, req, doc.projectId, doc.id);
  assertNodeKindAllowed(type, 'heading');
  const generated = await commonSectionBodies(tx, doc, purpose.cover, purpose.plan);
  addIntroBodies(generated, doc, purpose);
  return appendPlanTx(tx, req, doc, purpose.plan, purpose.cover.purposeKey, purpose.cover, ids, generated);
}

async function appendPlanTx(tx, req, doc, plan, source, cover = null, ids = new Map(), generated = new Map()) {
  const pid = doc.projectId;
  // Include invisible siblings in capacity and ordering, without returning their keys.
  const [state] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n, MAX("sortKey" COLLATE "C") FILTER (WHERE "parentNodeId" IS NULL) AS last
      FROM "DocumentNode" WHERE "projectId" = ${pid} AND "documentId" = ${doc.id}`;
  const last = new Map([[null, state.last]]);
  const rows = [];
  const actor = actorOf(req);
  function append(parentNodeId, fields) {
    const sortKey = keyAfter(last.get(parentNodeId));
    if (!isValidSortKey(sortKey)) throw limitError();
    last.set(parentNodeId, sortKey);
    const id = randomUUID();
    rows.push({
      id,
      projectId: pid,
      documentId: doc.id,
      parentNodeId,
      sortKey,
      createdBy: actor,
      clearanceLevel: doc.clearanceLevel,
      ...fields,
    });
    return id;
  }
  for (const row of plan) {
    const id = append(row.parent === null ? null : ids.get(row.parent), { kind: 'heading', heading: row.title });
    ids.set(row.key, id);
    if (row.body) append(id, { kind: 'text', body: row.body });
    else if (generated.has(row.key)) append(id, { kind: 'text', ...generated.get(row.key) });
  }
  if (state.n + rows.length > DOC_NODE_MAX) throw limitError();
  await tx.documentNode.createMany({ data: rows });
  if (cover) await storePurpose(tx, doc.id, cover, ids);
  await audit(tx, pid, {
    actor,
    action: 'DOCUMENT_OUTLINE_APPEND',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    clearanceLevel: doc.clearanceLevel,
    message: `Dokümana ${plan.length} başlık ve ${rows.length - plan.length} metin bloğu eklendi.`,
    newValue: JSON.stringify({
      source,
      headings: plan.length,
      nodes: rows.length,
    }),
  });
  return { headings: plan.length, nodes: rows.length };
}

export function mountOutlineRoutes(router) {
  const run = (preview) =>
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      if (docId) await targetForWrite(prisma, req, pid, docId);
      else await assertPerm(req, 'manage_documents');
      const prepared = await prepareOutline(req);
      if (!prepared) throw invalidPlan();
      const result = await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (_, fresh) => {
          const doc = docId ? await targetForWrite(tx, fresh, pid, docId) : null;
          if (!doc) await assertPerm(fresh, 'manage_documents');
          if (preview) {
            const source = await sourceOf(tx, fresh, pid, prepared, docId);
            return {
              rows: source.rows,
              digest: source.digest,
              dotx: Boolean(source.dotx),
              canKeepFormat: !doc && Boolean(source.format) && isProjectLead(fresh),
              hasCover: Boolean(source.format?.hasCover),
            };
          }
          const type = await tx.documentType.findUnique({
            where: { projectId_key: { projectId: pid, key: doc.typeKey } },
          });
          return applyOutlineTx(tx, fresh, doc, type, prepared);
        }),
      );
      res.set('Cache-Control', 'no-store').json(result);
    });
  router.post('/spec-documents/outline-preview', outlineUpload, run(true));
  router.post('/spec-documents/:docId/outline-preview', outlineUpload, run(true));
  router.post('/spec-documents/:docId/outline', outlineUpload, run(false));
}
