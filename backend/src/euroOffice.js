// An editor callback only stages data. Promotion always requires a fresh,
// authenticated request from the document owner under the project write lock.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { actorOf, assertPerm, audit, bad, prisma, projectTx, wrap } from './chainCommon.js';
import { assertClearance, withAccessScope } from './access.js';
import { assertEditableMany } from './editLocks.js';
import { assertNarrativeEditable, loadDocument, loadDocumentForWrite, withDocumentWriter } from './specDocuments.js';
import { exportDocumentHandler } from './docExport.js';
import { runInternal, cloneRequestContext } from './internalExport.js';
import { createZip } from './zipUtil.js';
import {
  assertOfficeDownload,
  editorConfig,
  fetchOfficeDocument,
  officeSettings,
  signedCallback,
} from './euroOfficeProtocol.js';
import {
  MAX_OFFICE_BYTES,
  officeFileMismatch,
  officeHash,
  readOfficeBytes,
  validateOfficeBytes,
  validateOfficeFile,
} from './euroOfficeStorage.js';

const mime = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const base = '/spec-documents/:docId/euro-office';
const HOUR = 3600000;
const expires = (hours = 8) => new Date(Date.now() + hours * HOUR);
const details = {
  id: true,
  projectId: true,
  documentId: true,
  userId: true,
  key: true,
  tv: true,
  level: true,
  editable: true,
  sourceHash: true,
  state: true,
  revision: true,
  expiresAt: true,
};
const gone = () => bad('Bu düzenleme oturumu artık açık değil.', 410, 'EURO_SESSION_GONE');
const stale = () => bad('Doküman değişti. Taslağı indirip güncel dokümanı açın.', 409, 'EURO_SOURCE_CHANGED');
const denied = () => bad('Bu işlem için doküman sahibi olmanız gerekiyor.', 403, 'EURO_OWNER_ONLY');
const settings = () => {
  const value = officeSettings();
  if (!value) throw bad('Doküman editörü bağlantısı etkin değil.', 409, 'EURO_DISABLED');
  return value;
};
const fileAddress = (s, id) => s.backendUrl + '/api/euro-office/' + id + '/file';
const sessionView = (row) => ({ state: row.state, revision: row.revision });
const noLongerOpen = (row) => !row || row.expiresAt <= new Date();
const inProject = (req, fn) => projectTx(req.params.pid, (tx) => withDocumentWriter(tx, req, req.params.pid, fn));

function documentFormat(doc, lang) {
  if (doc.euroOfficeFormat == null) return 'docx';
  if (doc.euroOfficeFormat !== 'xlsx') throw officeFileMismatch(lang);
  return 'xlsx';
}

// The server generates the key signed in callbacks. Legacy UUIDs are Word
// sessions. A change of document format cannot relabel a recoverable draft.
const sessionLang = (row) => (row.key.startsWith('xlsx-en-') ? 'en' : 'tr');
function sessionFormat(row, doc) {
  const format = row.key.startsWith('xlsx-') ? 'xlsx' : 'docx';
  if (format !== documentFormat(doc, sessionLang(row))) throw stale();
  return format;
}

async function nativeSource(db, doc, lang) {
  if (doc.euroOfficeFormat === 'xlsx' && !doc.euroOfficeSize) throw officeFileMismatch(lang);
  const bytes = await readOfficeBytes(db, doc.projectId, doc.id, doc.euroOfficeHash, lang);
  if (doc.euroOfficeSize != null && doc.euroOfficeSize !== bytes.length) throw officeFileMismatch(lang);
  return bytes;
}

export function isOfficeType(t) {
  return (
    t?.authoringPurpose === 'text' &&
    Array.isArray(t.nodeKinds) &&
    t.nodeKinds.includes('text') &&
    t.nodeKinds.every((k) => k === 'heading' || k === 'text')
  );
}
async function documentFor(tx, req, edit) {
  const { pid, docId } = req.params;
  await assertPerm(req, 'read');
  const doc = await loadDocument(pid, docId, tx);
  assertClearance(doc.clearanceLevel);
  const type = await tx.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: doc.typeKey } } });
  if (!isOfficeType(type)) throw bad('Yalnızca serbest dokümanlar açılabilir.', 409, 'EURO_TEXT_ONLY');
  if (edit) {
    if (!doc.ownerId || doc.ownerId !== actorOf(req)) throw denied();
    await loadDocumentForWrite(pid, doc.id, req, tx);
    await assertNarrativeEditable(tx, pid, doc);
  }
  return doc;
}

// A version stamp for optimistic conflict detection. The owner may have a
// pre-conversion GİTSİS tab open or the workflow may change during editing.
async function fingerprint(db, doc, edit) {
  const nodes = doc.euroOfficeHash
    ? []
    : await db.documentNode.findMany({
        where: { documentId: doc.id, projectId: doc.projectId },
        select: {
          id: true,
          kind: true,
          version: true,
          updatedAt: true,
          sortKey: true,
          parentNodeId: true,
          requirementId: true,
          testCaseId: true,
          clearanceLevel: true,
        },
        orderBy: { id: 'asc' },
      });
  if (!doc.euroOfficeHash) {
    const [all] =
      await db.$queryRaw`SELECT COUNT(*)::int AS total FROM "DocumentNode" WHERE "projectId"=${doc.projectId} AND "documentId"=${doc.id}`;
    if (all.total !== nodes.length)
      throw bad('Görünmeyen içerik olduğu için doküman dönüştürülemedi.', 409, 'EURO_UNSUPPORTED_CONTENT');
  }
  if (
    nodes.some(
      (n) =>
        !['heading', 'text'].includes(n.kind) ||
        n.requirementId ||
        n.testCaseId ||
        n.clearanceLevel > doc.clearanceLevel,
    )
  )
    throw bad('Bu dokümanın tüm içeriği klasik metin düzenlemesine uygun değil.', 409, 'EURO_UNSUPPORTED_CONTENT');
  if (edit && !doc.euroOfficeHash && nodes.length)
    await assertEditableMany(
      db,
      'documentNode',
      nodes.map((n) => n.id),
      doc.ownerId,
    );
  const process = await db.qdmsProcess.findUnique({ where: { documentId: doc.id }, select: { stage: true } });
  return {
    hash: officeHash(
      JSON.stringify([
        doc.id,
        doc.updatedAt,
        doc.euroOfficeHash,
        ...(doc.euroOfficeFormat === 'xlsx' ? ['xlsx', doc.euroOfficeSize] : []),
        doc.ownerId,
        doc.status,
        doc.versionLabel,
        doc.clearanceLevel,
        nodes,
        process,
      ]),
    ),
    empty: !nodes.length,
  };
}

export function blankOfficeFile() {
  return createZip([
    {
      name: '[Content_Types].xml',
      data: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/document.xml',
      data: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
    },
  ]);
}

async function initialFile(req, doc, stamp, lang, fileType) {
  if (doc.euroOfficeHash) {
    // Validate the exact native revision before issuing any editor credentials.
    // Delivery verifies the same digest again under the live access checks.
    const bytes = await nativeSource(prisma, doc, lang);
    await validateOfficeBytes(bytes, fileType, lang);
    return null;
  }
  if (fileType === 'xlsx' || doc.euroOfficeSize != null) throw officeFileMismatch(lang);
  if (stamp.empty) return blankOfficeFile();
  const out = await withAccessScope(doc.clearanceLevel, () =>
    runInternal(
      (request, response) => exportDocumentHandler(request, response, { officePreview: true }),
      cloneRequestContext(req),
      {
        path: '/export/document',
        params: { pid: doc.projectId },
        query: { documentId: doc.id, format: 'docx', template: 'none', include: '', officeSource: '1', lang },
        maxBytes: MAX_OFFICE_BYTES,
      },
    ),
  );
  if (
    out.status === 200 &&
    (out.headers['x-word-losses'] !== '{}' || Number(out.headers['x-classification-level']) !== doc.clearanceLevel)
  )
    throw bad(
      'DOCX aktarımı eksik veya gizlilik derecesi farklı. Kaynak doküman korundu.',
      409,
      'EURO_INCOMPLETE_EXPORT',
    );
  if (out.status !== 200) throw bad('DOCX oluşturulamadı. Özgün doküman korundu.', 409, 'EURO_EXPORT_FAILED');
  return validateOfficeFile(out.body);
}

async function open(req, res) {
  const s = settings(),
    edit = req.body?.edit === true,
    lang = req.body?.lang === 'en' ? 'en' : 'tr';
  const theme = req.body?.theme === 'dark' ? 'dark' : 'light';
  const before = await documentFor(prisma, req, edit);
  const fileType = documentFormat(before, lang);
  const stamp = await fingerprint(prisma, before, edit);
  const initial = await initialFile(req, before, stamp, lang, fileType);
  const resp = await inProject(req, async (tx, fresh) => {
    const doc = await documentFor(tx, fresh, edit);
    if (documentFormat(doc, lang) !== fileType || (await fingerprint(tx, doc, edit)).hash !== stamp.hash) throw stale();
    const userId = actorOf(fresh);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
    const where = { documentId: doc.id, projectId: doc.projectId, userId };
    await tx.euroOfficeSession.deleteMany({ where: { ...where, expiresAt: { lte: new Date() } } });
    if (edit) {
      const prior = await tx.euroOfficeSession.findFirst({
        where: { ...where, editable: true, state: { in: ['editing', 'ready', 'failed'] } },
        select: details,
        orderBy: { createdAt: 'desc' },
      });
      if (prior) throw bad('Önceki düzenleme oturumunu tamamlayın.', 409, 'EURO_DRAFT_EXISTS', { sessionId: prior.id });
    } else {
      const views = await tx.euroOfficeSession.findMany({
        where: { ...where, editable: false },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        skip: 2,
      });
      if (views.length) await tx.euroOfficeSession.deleteMany({ where: { id: { in: views.map((v) => v.id) } } });
    }
    const session = await tx.euroOfficeSession.create({
      data: {
        ...where,
        editable: edit,
        tv: fresh.auth.tv ?? 0,
        level: fresh.auth.clearanceLevel,
        key: fileType === 'xlsx' ? `xlsx-${lang}-${randomUUID()}` : randomUUID(),
        initial,
        sourceHash: stamp.hash,
        expiresAt: expires(),
      },
      select: details,
    });
    const config = editorConfig(s, {
      key: session.key,
      fileType,
      title: doc.title,
      userId,
      name: user?.name || 'GİTSİS',
      theme,
      lang,
      edit,
      fileUrl: fileAddress(s, session.id),
      callbackUrl: s.backendUrl + '/api/euro-office/' + session.id + '/callback',
    });
    return { id: session.id, config, editable: edit, officeHash: doc.euroOfficeHash ?? null };
  });
  res.set('Cache-Control', 'no-store').json(resp);
}

async function owned(tx, req, withDraft = false) {
  const { pid, docId, sid } = req.params;
  const row = await tx.euroOfficeSession.findFirst({
    where: { id: sid, projectId: pid, documentId: docId, userId: actorOf(req) },
    select: { ...details, ...(withDraft ? { draft: true } : {}) },
  });
  if (noLongerOpen(row)) throw gone();
  const doc = await documentFor(tx, req, false);
  if (row.editable && doc.ownerId !== actorOf(req)) throw denied();
  return { row, doc };
}

// A forced save can be followed by another file request or a close with no
// final upload. Bind the staged workbook digest alongside the original stamp
// in the same session update. A legacy Word session has only the first digest.
const sourceStamp = (row) => (row.key.startsWith('xlsx-') ? row.sourceHash.split(':', 1)[0] : row.sourceHash);
async function validatedDraft(row, doc) {
  const format = sessionFormat(row, doc);
  const bytes = Buffer.from(row.draft);
  const lang = sessionLang(row);
  const hash = officeHash(bytes);
  if (format === 'xlsx' && row.sourceHash !== sourceStamp(row) + ':' + hash) throw officeFileMismatch(lang);
  await validateOfficeBytes(bytes, format, lang);
  return { bytes, format, hash };
}

function assertReady(row, revision) {
  if (!row.editable || row.state !== 'ready' || !row.draft || row.revision !== revision) throw stale();
}

async function apply(req, res) {
  const revision = req.body?.revision;
  if (!Number.isSafeInteger(revision) || revision <= 0) throw stale();
  // Keep workbook validation outside the project lock. Recheck the exact
  // bytes, version, live permissions and ownership before promotion.
  const pending = await owned(prisma, req, true);
  assertReady(pending.row, revision);
  const { bytes: content, hash } = await validatedDraft(pending.row, pending.doc);
  const saved = await inProject(req, async (tx, fresh) => {
    const { row } = await owned(tx, fresh, true);
    assertReady(row, revision);
    const doc = await documentFor(tx, fresh, true);
    const format = sessionFormat(row, doc);
    if (
      row.sourceHash !== pending.row.sourceHash ||
      row.key !== pending.row.key ||
      officeHash(row.draft) !== hash ||
      (await fingerprint(tx, doc, true)).hash !== sourceStamp(row)
    )
      throw stale();
    if (doc.euroOfficeHash) await nativeSource(tx, doc, sessionLang(row));
    const projectId = doc.projectId;
    const ref = { projectId, documentId: doc.id, hash };
    const stored = await tx.euroOfficeFile.upsert({
      where: { projectId_documentId_hash: ref },
      create: { ...ref, content },
      update: {},
      select: { content: true },
    });
    if (officeHash(stored.content) !== hash) throw officeFileMismatch(sessionLang(row));
    await tx.document.update({ where: { id: doc.id }, data: { euroOfficeHash: hash, euroOfficeSize: content.length } });
    await tx.euroOfficeSession.update({
      where: { id: row.id },
      data: { initial: null, draft: null, state: 'applied', expiresAt: expires(1) },
    });
    await audit(tx, projectId, {
      action: 'DOCUMENT_UPDATE',
      entityType: 'spec-document',
      entityId: doc.id,
      textId: doc.code,
      actor: actorOf(fresh),
      field: 'euroOfficeHash',
      oldValue: doc.euroOfficeHash ?? null,
      newValue: hash,
      clearanceLevel: doc.clearanceLevel,
      message: `Doküman ${format.toUpperCase()} olarak kaydedildi.`,
    });
    return { state: 'applied', revision: row.revision };
  });
  res.json(saved);
}
function sendFile(res, bytes, format) {
  res
    .set({
      'Content-Type': mime[format],
      'Content-Disposition': `attachment; filename="GITSIS.${format}"`,
      'Cache-Control': 'no-store',
    })
    .send(bytes);
}

export function euroOfficeRouter() {
  const r = express.Router({ mergeParams: true });
  r.post(base + '/session', wrap(open));
  r.get(
    base + '/session/:sid',
    wrap(async (req, res) => {
      const { row } = await owned(prisma, req);
      res.set('Cache-Control', 'no-store').json(sessionView(row));
    }),
  );
  r.get(
    base + '/session/:sid/download',
    wrap(async (req, res) => {
      const { row, doc } = await owned(prisma, req, true);
      if (!row.editable || !row.draft) throw gone();
      const { bytes, format } = await validatedDraft(row, doc);
      if (format === 'xlsx') {
        // Workbook inspection is asynchronous. Do not serve a replaced draft
        // or authorize recovery using a former owner's membership.
        await inProject(req, async (tx, fresh) => {
          const latest = await owned(tx, fresh);
          if (
            latest.row.key !== row.key ||
            latest.row.revision !== row.revision ||
            latest.row.state !== row.state ||
            latest.row.sourceHash !== row.sourceHash ||
            sessionFormat(latest.row, latest.doc) !== format
          )
            throw stale();
        });
      }
      sendFile(res, bytes, format);
    }),
  );
  r.delete(
    base + '/session/:sid',
    wrap(async (req, res) => {
      await inProject(req, async (tx, fresh) => {
        const { row } = await owned(tx, fresh);
        await tx.euroOfficeSession.delete({ where: { id: row.id } });
      });
      res.status(204).end();
    }),
  );
  r.post(base + '/session/:sid/apply', wrap(apply));

  return r;
}

// DocumentServer has no browser login. Only its signed requests can reach
// these two routes. Membership, owner, role and content locks are checked
// again in the original user's scope. No network call occurs inside a lock.
async function recheck(row, fn, { staging = false } = {}) {
  const req = {
    params: { pid: row.projectId, docId: row.documentId },
    auth: { userId: row.userId, tv: row.tv, clearanceLevel: row.level },
  };
  return withAccessScope(
    row.level,
    () =>
      inProject(req, async (tx, fresh) => {
        const current = await tx.euroOfficeSession.findUnique({ where: { id: row.id }, select: details });
        if (noLongerOpen(current) || current.key !== row.key) throw gone();
        // Preserve a recoverable draft on workflow changes, without granting a write to the document.
        const doc = await documentFor(tx, fresh, current.editable && !staging);
        if (current.editable && doc.ownerId !== current.userId) throw denied();
        const format = sessionFormat(current, doc);
        if (!staging && (await fingerprint(tx, doc, current.editable)).hash !== sourceStamp(current)) throw stale();
        return fn(tx, current, doc, format);
      }),
    row.userId,
  );
}

export function euroOfficeServerRouter() {
  const r = express.Router();
  r.get(
    '/:sid/file',
    wrap(async (req, res) => {
      const s = settings();
      assertOfficeDownload(s, req, fileAddress(s, req.params.sid));
      const row = await prisma.euroOfficeSession.findUnique({ where: { id: req.params.sid }, select: details });
      if (noLongerOpen(row) || row.state !== 'editing') throw gone();
      const { bytes, format } = await recheck(row, async (tx, current, doc, format) => {
        if (current.state !== 'editing') throw gone();
        if (doc.euroOfficeHash) return { bytes: await nativeSource(tx, doc, sessionLang(current)), format };
        const file = await tx.euroOfficeSession.findUnique({ where: { id: row.id }, select: { initial: true } });
        if (format !== 'docx' || !file?.initial) throw gone();
        return { bytes: validateOfficeFile(Buffer.from(file.initial)), format };
      });
      sendFile(res, bytes, format);
    }),
  );
  r.post(
    '/:sid/callback',
    wrap(async (req, res) => {
      const s = settings();
      const row = await prisma.euroOfficeSession.findUnique({ where: { id: req.params.sid }, select: details });
      if (noLongerOpen(row)) throw gone();
      const body = signedCallback(s, req, row.key);
      const status = body.status;
      if (![1, 2, 3, 4, 6, 7].includes(status)) throw bad('Geçersiz durum.', 400, 'EURO_STATUS');
      const canStage = (state) => state === 'editing' || (status === 2 && state === 'failed');
      if (!canStage(row.state) || status === 1) return res.json({ error: 0 });
      if (!row.editable && status !== 4) throw denied();
      const upload = status === 2 || status === 6;
      let draft;
      let draftHash;
      if (upload) {
        // Only a signed callback from a still-authorized session may fetch a
        // cache object. Recheck after the network and validation work too.
        const format = await recheck(
          row,
          (_tx, current, _doc, type) => {
            if (!canStage(current.state) || !current.editable) throw gone();
            return type;
          },
          { staging: true },
        );
        try {
          for (const declared of [body.filetype, body.fileType]) {
            if (declared != null && declared !== format) throw officeFileMismatch(sessionLang(row));
          }
          draft = await validateOfficeBytes(await fetchOfficeDocument(s, body.url), format, sessionLang(row));
          if (format === 'xlsx') draftHash = officeHash(draft);
        } catch {
          // A failed autosave must not prevent a later, valid final save.
          if (status === 2)
            await recheck(
              row,
              (tx) =>
                tx.euroOfficeSession.updateMany({
                  where: { id: row.id, state: 'editing', revision: row.revision },
                  data: { state: 'failed', initial: null, expiresAt: expires(24) },
                }),
              { staging: true },
            );
          return res.json({ error: 1 });
        }
      }
      await recheck(
        row,
        async (tx, current) => {
          if (!canStage(current.state)) return;
          if (status === 6 && current.revision !== row.revision) return;
          const data = {};
          if (upload) Object.assign(data, { draft, revision: { increment: 1 } });
          if (draftHash) data.sourceHash = sourceStamp(current) + ':' + draftHash;
          if (status === 2 || status === 3 || status === 4) {
            data.state = status === 3 ? 'failed' : status === 2 || current.revision > 0 ? 'ready' : 'closed';
            data.initial = null;
            data.expiresAt = expires(data.state === 'closed' ? 1 : 24);
          }
          await tx.euroOfficeSession.update({ where: { id: row.id }, data, select: { id: true } });
        },
        { staging: true },
      );
      res.json({ error: 0 });
    }),
  );
  return r;
}
