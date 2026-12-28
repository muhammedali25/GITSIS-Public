// An editor callback only stages data. Promotion always requires a fresh,
// authenticated request from the document owner under the project write lock.
import express from 'express';
import { randomUUID } from 'node:crypto';
import { actorOf, assertPerm, audit, bad, prisma, projectTx, wrap } from './chainCommon.js';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { assertEditableMany } from './editLocks.js';
import { assertNarrativeEditable, loadDocument, loadDocumentForWrite, withDocumentWriter } from './specDocuments.js';
import { exportDocumentHandler, L, markText } from './docExport.js';
import { withCurrentMarks } from './officeMarking.js';
import { blankGeneralWord, visibleGeneralCover } from './generalWord.js';
import { readWordCover } from './wordCover.js';
import { runInternal, cloneRequestContext } from './internalExport.js';
import { createZip, readZipEntries } from './zipUtil.js';
import { localMinute } from './localTime.js';
import { logger } from './logger.js';
import {
  assertOfficeDownload,
  convertOfficeToPdf,
  editorConfig,
  fetchOfficeDocument,
  officeSettings,
  requestForceSave,
  signedCallback,
} from './euroOfficeProtocol.js';
import {
  isOfficePackage,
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
const VIEW_HOURS = 8;
const DAY = 24;
// A draft that waits for its owner, and an open editor nobody has typed in, are both kept for a week.
const KEPT = 7 * DAY;
// The page closes an idle editor and its draft is kept. The extra day lets that last copy still arrive.
const OPEN = KEPT + DAY;
const expires = (hours) => new Date(Date.now() + hours * HOUR);
const isIdle = (row) => row.editable && row.state === 'editing' && row.expiresAt <= expires(OPEN - KEPT);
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
const moved = () => bad('Kayıt sırasında yeni bir değişiklik geldi.', 409, 'EURO_DRAFT_MOVED');
const denied = () => bad('Bu işlem için doküman sahibi olmanız gerekiyor.', 403, 'EURO_OWNER_ONLY');
const settings = () => {
  const value = officeSettings();
  if (!value) throw bad('Doküman editörü bağlantısı etkin değil.', 409, 'EURO_DISABLED');
  return value;
};
const fileAddress = (s, id) => s.backendUrl + '/api/euro-office/' + id + '/file';
const sessionView = (row) => {
  const refused = rejection(row);
  return {
    state: row.state,
    revision: row.revision,
    expiresAt: row.expiresAt,
    ...(isIdle(row) ? { idle: true } : {}),
    ...(isSaved(row) ? { saved: true } : {}),
    ...(refused && refused.note !== OUTDATED ? { rejected: true, ...refusedCells(refused.note) } : {}),
    ...(refused?.note === LIMIT ? { limit: true } : {}),
  };
};
const noLongerOpen = (row) => !row || row.expiresAt <= new Date();
const inProject = (req, fn) => projectTx(req.params.pid, (tx) => withDocumentWriter(tx, req, req.params.pid, fn));

function documentFormat(doc, lang) {
  if (doc.euroOfficeFormat == null) return 'docx';
  if (doc.euroOfficeFormat !== 'xlsx') throw officeFileMismatch(lang);
  return 'xlsx';
}

// The server generates the key signed in callbacks. Legacy UUIDs are Word
// sessions. A change of document format cannot relabel a recoverable draft.
const keyFormat = (row) => (row.key.startsWith('xlsx-') ? 'xlsx' : 'docx');
const sessionLang = (row) => (row.key.startsWith('xlsx-en-') ? 'en' : 'tr');
const newKey = (format, lang) => (format === 'xlsx' ? `xlsx-${lang}-` : '') + randomUUID();
function sessionFormat(row, doc) {
  const format = keyFormat(row);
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

// The cover template carries English proofing marks. Only a new writing copy is changed.
export function setProofingLang(bytes, lang) {
  const value = lang === 'en' ? 'en-GB' : 'tr-TR';
  return createZip(
    readZipEntries(bytes).map(({ name, read }) => ({
      name,
      data: /^word\/(?:document|styles|header\d*|footer\d*)\.xml$/.test(name)
        ? read()
            .toString('utf8')
            .replace(/<w:lang\b[^>]*>/g, (tag) => tag.replace(/(\sw:val=")[^"]*"/, `$1${value}"`))
        : read(),
    })),
  );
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
  if (stamp.empty) {
    // Only seed an empty, unconverted document. Never overlay a saved file
    // or bring an uploaded template into the editor via this path.
    const [cover, custom] = await Promise.all([
      readWordCover(prisma, doc.id),
      prisma.documentTemplate.findFirst({
        where: { projectId: doc.projectId, typeKey: doc.typeKey, isActive: true },
        select: { id: true },
      }),
    ]);
    if (cover.purposeKey || cover.format || custom) return blankOfficeFile();
    const project = await prisma.project.findUniqueOrThrow({ where: { id: doc.projectId }, select: { name: true } });
    const fields = await visibleGeneralCover(prisma, req, doc, cover, { req: [], test: [] });
    const bytes = await blankGeneralWord(doc, project, fields, lang, markText(L[lang], doc.clearanceLevel));
    return validateOfficeFile(setProofingLang(bytes, lang));
  }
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

const appearance = (req) => ({
  lang: req.body?.lang === 'en' ? 'en' : 'tr',
  theme: req.body?.theme === 'dark' ? 'dark' : 'light',
});
async function openedSession(tx, s, session, doc, look) {
  const user = await tx.user.findUnique({ where: { id: session.userId }, select: { name: true } });
  const config = editorConfig(s, {
    key: session.key,
    fileType: keyFormat(session),
    title: doc.title,
    userId: session.userId,
    name: user?.name || 'GİTSİS',
    ...look,
    edit: session.editable,
    fileUrl: fileAddress(s, session.id),
    callbackUrl: s.backendUrl + '/api/euro-office/' + session.id + '/callback',
  });
  return { id: session.id, config, editable: session.editable };
}

async function open(req, res) {
  const s = settings(),
    edit = req.body?.edit === true,
    look = appearance(req),
    { lang } = look;
  const before = await documentFor(prisma, req, edit);
  const fileType = documentFormat(before, lang);
  const stamp = await fingerprint(prisma, before, edit);
  const initial = await initialFile(req, before, stamp, lang, fileType);
  const resp = await inProject(req, async (tx, fresh) => {
    const doc = await documentFor(tx, fresh, edit);
    if (documentFormat(doc, lang) !== fileType || (await fingerprint(tx, doc, edit)).hash !== stamp.hash) throw stale();
    const userId = actorOf(fresh);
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
        // A PDF may be in preparation while the document is opened. See officePdf.
        where: { ...where, editable: false, NOT: { key: { contains: 'pdf-' } } },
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
        key: newKey(fileType, lang),
        initial,
        sourceHash: stamp.hash,
        expiresAt: expires(edit ? OPEN : VIEW_HOURS),
      },
      select: details,
    });
    return { ...(await openedSession(tx, s, session, doc, look)), officeHash: doc.euroOfficeHash ?? null };
  });
  res.set('Cache-Control', 'no-store').json(resp);
}

async function owned(tx, req, withDraft = false) {
  const { pid, docId, sid } = req.params;
  const row = await tx.euroOfficeSession.findFirst({
    where: { id: sid, projectId: pid, documentId: docId, userId: actorOf(req) },
    select: { ...details, ...(withDraft ? { draft: true } : {}) },
  });
  if (noLongerOpen(row) || isPdfSession(row)) throw gone();
  const doc = await documentFor(tx, req, false);
  if (row.editable && doc.ownerId !== actorOf(req)) throw denied();
  return { row, doc };
}

// A forced save can be followed by another file request or a close with no
// final upload. Bind the staged workbook digest alongside the original stamp
// in the same session update. A Word session has only the first digest. A copy
// that failed validation is bound as `stamp:rejected:digest` in both formats.
// A note may follow. `limit` says the file was too large to accept. `outdated`
// says a later save never arrived, so the rejection no longer explains the state.
// `rule.data` names the refused cells for the author. It never enters the log.
// `stamp:saved` follows a save of the open editor. The document then holds every
// change the editor has sent, so its unmodified final save brings nothing new.
const REJECTED = ':rejected:';
const SAVED = ':saved';
const LIMIT = 'limit';
const OUTDATED = 'outdated';
const sourceStamp = (row) => row.sourceHash.split(':', 1)[0];
const isSaved = (row) => row.sourceHash === sourceStamp(row) + SAVED;
const rejection = (row) => {
  if (!row.sourceHash.startsWith(sourceStamp(row) + REJECTED)) return null;
  const [, , digest, note] = row.sourceHash.split(':');
  return { digest, note };
};
const outdated = (row) => {
  const refused = rejection(row);
  return refused ? sourceStamp(row) + REJECTED + refused.digest + ':' + OUTDATED : row.sourceHash;
};
const cellNote = ({ reason, cells, total } = {}) =>
  cells?.length ? ':' + reason + '.' + Buffer.from(JSON.stringify({ cells, total })).toString('base64url') : '';
function refusedCells(note) {
  const [reason, data] = note?.split('.') ?? [];
  if (!data) return {};
  try {
    const { cells, total } = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    return { reason, cells, total };
  } catch {
    return {};
  }
}
async function validatedDraft(row, doc, { recovery = false } = {}) {
  const format = sessionFormat(row, doc);
  const bytes = Buffer.from(row.draft);
  const lang = sessionLang(row);
  const hash = officeHash(bytes);
  const refused = rejection(row);
  if (refused) {
    // The author may take this copy back. It is never opened, applied or shown to others.
    if (!recovery || refused.digest !== hash) throw officeFileMismatch(lang);
    return { bytes, format, hash };
  }
  if (format === 'xlsx' && row.sourceHash !== sourceStamp(row) + ':' + hash) throw officeFileMismatch(lang);
  await validateOfficeBytes(bytes, format, lang);
  return { bytes, format, hash };
}

// `live` saves the draft of an editor that stays open. A newer draft is then no
// conflict: the caller reads the state again and saves that one.
function assertReady(row, revision, live = false) {
  if (row.editable && row.state === (live ? 'editing' : 'ready') && row.draft && row.revision === revision) return;
  throw live && row.editable ? moved() : stale();
}
const draftRevision = (req) => {
  const revision = req.body?.revision;
  if (!Number.isSafeInteger(revision) || revision <= 0) throw stale();
  return revision;
};

async function apply(req, res) {
  const revision = draftRevision(req);
  const live = req.body?.live === true;
  // Keep workbook validation outside the project lock. Recheck the exact
  // bytes, version, live permissions and ownership before promotion.
  const pending = await owned(prisma, req, true);
  assertReady(pending.row, revision, live);
  const { bytes: content, hash } = await validatedDraft(pending.row, pending.doc);
  const saved = await inProject(req, async (tx, fresh) => {
    const { row } = await owned(tx, fresh, true);
    assertReady(row, revision, live);
    const doc = await documentFor(tx, fresh, true);
    const format = sessionFormat(row, doc);
    if (row.sourceHash !== pending.row.sourceHash || row.key !== pending.row.key || officeHash(row.draft) !== hash)
      throw live ? moved() : stale();
    if ((await fingerprint(tx, doc, true)).hash !== sourceStamp(row)) throw stale();
    // An open editor may be saved again and again. The same content is not a new version.
    if (live && hash === doc.euroOfficeHash) return continued(tx, row, doc);
    // A missing reason rolls back too. The draft stays ready and the editor asks for it.
    await assertReviewReasonTx(tx, doc.id);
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
    if (hash !== doc.euroOfficeHash) {
      // A choice error rolls back the whole save. The draft stays ready.
      const { implementDocumentTargetsTx } = await import('./changeRequests.js');
      await implementDocumentTargetsTx(tx, fresh, doc, { hash, changeRequestIds: req.body?.changeRequestIds });
    }
    await tx.document.update({ where: { id: doc.id }, data: { euroOfficeHash: hash, euroOfficeSize: content.length } });
    if (!live)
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
    if (live) return continued(tx, row, await loadDocument(projectId, doc.id, tx));
    return { state: 'applied', revision: row.revision };
  });
  res.json(saved);
}

// The editor stays open after its draft became the document. The next save is
// measured against the document as it is now.
async function continued(tx, row, doc) {
  const { hash } = await fingerprint(tx, doc, true);
  await tx.euroOfficeSession.update({
    where: { id: row.id },
    data: { initial: null, draft: null, revision: 0, sourceHash: hash + SAVED, expiresAt: expires(OPEN) },
  });
  return { state: 'editing', revision: 0, officeHash: doc.euroOfficeHash, savedAt: new Date().toISOString() };
}

// Opens the kept draft in a new editor. The draft stays until it is saved or
// thrown away, so closing the editor again loses nothing.
async function resume(req, res) {
  const s = settings();
  const revision = draftRevision(req);
  const look = appearance(req);
  const pending = await owned(prisma, req, true);
  assertReady(pending.row, revision);
  const { format, hash } = await validatedDraft(pending.row, pending.doc);
  const resp = await inProject(req, async (tx, fresh) => {
    const { row } = await owned(tx, fresh, true);
    assertReady(row, revision);
    const doc = await documentFor(tx, fresh, true);
    if (
      sessionFormat(row, doc) !== format ||
      row.sourceHash !== pending.row.sourceHash ||
      row.key !== pending.row.key ||
      officeHash(row.draft) !== hash ||
      (await fingerprint(tx, doc, true)).hash !== sourceStamp(row)
    )
      throw stale();
    const session = await tx.euroOfficeSession.update({
      where: { id: row.id },
      data: {
        state: 'editing',
        initial: row.draft,
        key: newKey(format, look.lang),
        tv: fresh.auth.tv ?? 0,
        level: fresh.auth.clearanceLevel,
        expiresAt: expires(OPEN),
      },
      select: details,
    });
    return { ...(await openedSession(tx, s, session, doc, look)), officeHash: null, revision };
  });
  res.set('Cache-Control', 'no-store').json(resp);
}

const missingSave = () => bad('Kayıt bulunamadı. Geçmiş’i yenileyip yeniden deneyin.', 404, 'EURO_SAVE_NOT_FOUND');
function saveOf(saves, id) {
  const save = saves.find((s) => s.saveId === id);
  // A save above the reader's access is not in the history either. Never confirm that it exists.
  if (!save || (currentClearance() != null && save.level > currentClearance())) throw missingSave();
  return save;
}

// Returns the document to one of its earlier saves. Nothing is removed: the
// return itself is a new save, so the history only grows.
async function revert(req, res) {
  const { saveId, expectedSaveId, changeRequestIds } = req.body ?? {};
  if (typeof saveId !== 'string' || typeof expectedSaveId !== 'string') throw missingSave();
  const { officeSaves } = await import('./docInsights.js');
  // Read and validate the file outside the project lock. The hash binds it below.
  const before = await documentFor(prisma, req, true);
  if (!before.euroOfficeHash) throw missingSave();
  const { hash } = saveOf(await officeSaves(prisma, before), saveId);
  const format = documentFormat(before);
  const bytes = await readOfficeBytes(prisma, before.projectId, before.id, hash);
  await validateOfficeBytes(bytes, format);
  const out = await inProject(req, async (tx, fresh) => {
    const doc = await documentFor(tx, fresh, true);
    const saves = await officeSaves(tx, doc);
    const save = saveOf(saves, saveId);
    if (saves.at(-1).saveId !== expectedSaveId || save.hash !== hash || documentFormat(doc) !== format)
      throw bad('Bu arada yeni bir kayıt yapılmış. Geçmiş’i yenileyip yeniden deneyin.', 409, 'EURO_SOURCE_CHANGED');
    if (save.level > doc.clearanceLevel)
      throw bad(
        'Bu kayıt dokümanın bugünkü derecesinden yüksek. Önce dokümanın derecesini yükseltin.',
        409,
        'SAVE_CLASSIFICATION',
      );
    const draft = await tx.euroOfficeSession.findFirst({
      where: {
        projectId: doc.projectId,
        documentId: doc.id,
        editable: true,
        state: { in: ['editing', 'ready', 'failed'] },
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (draft)
      throw bad(
        'Doküman düzenleniyor veya kaydedilmemiş değişiklik var. Önce düzenlemeyi kaydedin veya kapatın.',
        409,
        'EURO_DRAFT_EXISTS',
      );
    if (hash === doc.euroOfficeHash) throw bad('Doküman zaten bu kayıttaki halinde.', 400, 'NO_CHANGE');
    await assertReviewReasonTx(tx, doc.id);
    const { implementDocumentTargetsTx } = await import('./changeRequests.js');
    await implementDocumentTargetsTx(tx, fresh, doc, { hash, changeRequestIds });
    await tx.document.update({ where: { id: doc.id }, data: { euroOfficeHash: hash, euroOfficeSize: bytes.length } });
    await audit(tx, doc.projectId, {
      action: 'DOCUMENT_UPDATE',
      entityType: 'spec-document',
      entityId: doc.id,
      textId: doc.code,
      actor: actorOf(fresh),
      field: 'euroOfficeHash',
      oldValue: doc.euroOfficeHash,
      newValue: hash,
      clearanceLevel: doc.clearanceLevel,
      message: `${doc.code} dokümanı ${localMinute(save.at)} tarihli kayda döndürüldü.`,
    });
    return { officeHash: hash };
  });
  res.json(out);
}

const PDF_MINUTES = 5;
// `pdf-<level>-<uuid>`, or the same after `xlsx-<lang>-` for a workbook. The
// format comes from the key, because a frozen version may differ from the live document.
const pdfLevel = (row) => Number(/^(?:xlsx-(?:tr|en)-)?pdf-(\d+)-/.exec(row.key)?.[1] ?? 0);
const isPdfSession = (row) => pdfLevel(row) > 0;

// Reading a PDF is not a write, so an archived project is not refused here.
const pdfScope = (req, docId, fn) =>
  projectTx(req.params.pid, (tx) =>
    withDocxWriteScope(tx, req, req.params.pid, async (fresh) => {
      await assertPerm(fresh, 'read');
      const doc = await loadDocument(req.params.pid, docId, tx);
      assertClearance(doc.clearanceLevel);
      return fn(tx, fresh, doc);
    }),
  );

/**
 * Converts a marked copy to PDF and returns it as a Buffer. docExport.js decides who may
 * have it, before and after this call, and writes the audit row. The stored file is never sent.
 */
export async function officePdf(req, { doc, bytes, fileType, lang, marking }) {
  const s = officeSettings();
  if (!s) throw bad('Doküman editörü kullanıma kapalı.', 503, 'EURO_OFFICE_DISABLED');
  await validateOfficeBytes(bytes, fileType, lang);
  const row = await pdfScope(req, doc.id, async (tx, fresh, live) => {
    assertClearance(marking);
    return tx.euroOfficeSession.create({
      data: {
        projectId: live.projectId,
        documentId: live.id,
        userId: actorOf(fresh),
        editable: false,
        tv: fresh.auth.tv ?? 0,
        level: fresh.auth.clearanceLevel,
        key: `${fileType === 'xlsx' ? `xlsx-${lang === 'en' ? 'en' : 'tr'}-` : ''}pdf-${marking}-${randomUUID()}`,
        initial: bytes,
        sourceHash: officeHash(bytes),
        expiresAt: expires(PDF_MINUTES / 60),
      },
      select: details,
    });
  });
  try {
    return await convertOfficeToPdf(s, { key: row.key, url: fileAddress(s, row.id), fileType });
  } catch (error) {
    logger.warn('euro_office.pdf_failed', {
      requestId: req.id,
      projectId: row.projectId,
      documentId: row.documentId,
      code: error?.cause?.code ?? error?.code,
    });
    throw error;
  } finally {
    // An expired row is also removed by the hourly cleanup.
    await prisma.euroOfficeSession.deleteMany({ where: { id: row.id } }).catch(() => {});
  }
}

// The signed request of DocumentServer for that copy, checked again as its reader.
function pdfSource(row) {
  const req = {
    params: { pid: row.projectId },
    auth: { userId: row.userId, tv: row.tv, clearanceLevel: row.level },
  };
  return withAccessScope(
    row.level,
    () =>
      pdfScope(req, row.documentId, async (tx) => {
        assertClearance(pdfLevel(row));
        const file = await tx.euroOfficeSession.findUnique({
          where: { id: row.id },
          select: { ...details, initial: true },
        });
        if (noLongerOpen(file) || !file.initial) throw gone();
        const bytes = Buffer.from(file.initial);
        if (officeHash(bytes) !== file.sourceHash) throw officeFileMismatch(sessionLang(row));
        return { bytes, format: keyFormat(row) };
      }),
    row.userId,
  );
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
      // The page of an open editor asks every few seconds and says whether its owner has typed since.
      // Only typing extends the session, so a forgotten editor ends after a week.
      // After a new password its owner is signed in anew. The callbacks then act for that sign-in.
      const tv = req.auth.tv ?? 0;
      const typed = req.query.typed === '1' && row.expiresAt < expires(OPEN - 1);
      if (row.editable && row.state === 'editing' && (typed || row.tv !== tv)) {
        if (typed) row.expiresAt = expires(OPEN);
        await prisma.euroOfficeSession.updateMany({
          where: { id: row.id, key: row.key, state: 'editing' },
          data: { expiresAt: row.expiresAt, tv },
        });
      }
      res.set('Cache-Control', 'no-store').json(sessionView(row));
    }),
  );
  r.get(
    base + '/session/:sid/download',
    wrap(async (req, res) => {
      const { row, doc } = await owned(prisma, req, true);
      if (!row.editable || !row.draft) throw gone();
      const { bytes, format, hash } = await validatedDraft(row, doc, { recovery: true });
      // Recheck ownership and the exact revision after asynchronous validation.
      // Recovery remains possible when the live document has since changed.
      await inProject(req, async (tx, fresh) => {
        const { row: latest, doc: current } = await owned(tx, fresh, true);
        if (
          !latest.editable ||
          !latest.draft ||
          latest.key !== row.key ||
          latest.revision !== row.revision ||
          latest.state !== row.state ||
          latest.sourceHash !== row.sourceHash ||
          sessionFormat(latest, current) !== format ||
          officeHash(latest.draft) !== hash
        )
          throw stale();
        if (req.method === 'HEAD') return;
        await withAccessScope(current.clearanceLevel, async () => {
          await audit(tx, current.projectId, {
            action: 'EXPORT',
            entityType: 'spec-document',
            entityId: current.id,
            actor: actorOf(fresh),
            field: format,
            clearanceLevel: current.clearanceLevel,
            newValue: JSON.stringify({
              format,
              documentId: current.id,
              officeDraft: true,
              revision: latest.revision,
              completed: true,
              ...(rejection(latest) ? { rejected: true } : {}),
            }),
            message: `Office taslağı dışa aktarıldı (${format.toUpperCase()}).`,
          });
        });
      });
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
  r.post(base + '/session/:sid/resume', wrap(resume));
  // Only asks. The file comes with the callback below and is applied by its owner.
  // The copy asked for has a higher number than `revision`, even if it comes before this answer.
  r.post(
    base + '/session/:sid/save',
    wrap(async (req, res) => {
      const s = settings();
      const { row } = await owned(prisma, req);
      if (!row.editable || row.state !== 'editing') throw gone();
      await documentFor(prisma, req, true);
      let result;
      try {
        result = await requestForceSave(s, row.key);
      } finally {
        // A copy may be on its way. If it never comes, the final save must be kept.
        if (result !== 'unchanged') await unsettled(prisma, row);
      }
      const { row: now } = await owned(prisma, req);
      const { revision } = result === 'requested' ? row : now;
      res.set('Cache-Control', 'no-store').json({ result, revision });
    }),
  );
  r.post(base + '/revert', wrap(revert));
  // Ends a session without changes. The row stays, because the editor may still
  // hold a change it never reported. The callback below keeps such a final save.
  // `key` names the editor of a continued draft that never opened. Its draft waits again.
  r.post(
    base + '/session/:sid/close',
    wrap(async (req, res) => {
      const closed = await inProject(req, async (tx, fresh) => {
        const { row } = await owned(tx, fresh);
        if (row.editable && row.state === 'closed' && row.revision === 0) return true;
        const waiting = req.body?.key === row.key && row.revision > 0;
        const { count } = await tx.euroOfficeSession.updateMany({
          where: { id: row.id, editable: true, state: 'editing', ...(waiting ? { key: row.key } : { revision: 0 }) },
          data: waiting
            ? { state: 'ready', initial: null, expiresAt: expires(KEPT) }
            : { state: 'closed', initial: null, expiresAt: expires(1) },
        });
        return count > 0;
      });
      if (!closed) throw bad('Oturumda kaydedilmemiş değişiklik var.', 409, 'EURO_SESSION_CHANGED');
      res.status(204).end();
    }),
  );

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

// The last copy of an editor whose owner has meanwhile lost the sign-in, the role or the project.
// It is only put aside. Opening, downloading or saving it goes through `owned` and `documentFor`,
// so nobody but its owner reaches it, and only with the rights of that day.
const LOST_ACCESS = ['PROJECT_ARCHIVED', 'PROJECT_ACCESS_DENIED', 'PERMISSION_DENIED', 'PASSWORD_CHANGE_REQUIRED'];
const lostAccess = (error) => error?.status === 401 || LOST_ACCESS.includes(error?.code);
const setAside = (row, fn) =>
  withAccessScope(
    row.level,
    () =>
      projectTx(row.projectId, async (tx) => {
        const current = await tx.euroOfficeSession.findUnique({ where: { id: row.id }, select: details });
        if (noLongerOpen(current) || current.key !== row.key || !current.editable) throw gone();
        const doc = await loadDocument(row.projectId, row.documentId, tx);
        if (doc.ownerId !== current.userId) throw denied();
        assertClearance(doc.clearanceLevel);
        return fn(tx, current, doc, sessionFormat(current, doc));
      }),
    row.userId,
  );

// Each session takes its callbacks in the order they arrive. A slow, older
// file can then never replace a newer one.
const turns = new Map();
async function inTurn(id, fn) {
  const turn = (turns.get(id) ?? Promise.resolve()).then(fn, fn);
  turns.set(id, turn);
  try {
    return await turn;
  } finally {
    if (turns.get(id) === turn) turns.delete(id);
  }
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
      if (isPdfSession(row)) {
        const { bytes, format } = await pdfSource(row);
        return sendFile(res, bytes, format);
      }
      const { bytes, format, kept } = await recheck(row, async (tx, current, doc, format) => {
        if (current.state !== 'editing') throw gone();
        const file = await tx.euroOfficeSession.findUnique({ where: { id: row.id }, select: { initial: true } });
        // A continued draft or the first Word copy. Otherwise the saved file of the document.
        if (file?.initial) return { bytes: Buffer.from(file.initial), format, kept: true };
        if (!doc.euroOfficeHash) throw gone();
        return { bytes: await nativeSource(tx, doc, sessionLang(current)), format };
      });
      if (kept) await validateOfficeBytes(bytes, format, sessionLang(row));
      sendFile(res, format === 'docx' ? withCurrentMarks(bytes) : bytes, format);
    }),
  );
  r.post(
    '/:sid/callback',
    wrap((req, res) => inTurn(req.params.sid, () => callback(req, res))),
  );
  return r;
}

async function callback(req, res) {
  const s = settings();
  const row = await prisma.euroOfficeSession.findUnique({ where: { id: req.params.sid }, select: details });
  if (noLongerOpen(row) || isPdfSession(row)) throw gone();
  const body = signedCallback(s, req, row.key);
  const status = body.status;
  if (![1, 2, 3, 4, 6, 7].includes(status)) throw bad('Geçersiz durum.', 400, 'EURO_STATUS');
  // A final save is never dropped, even if the session was closed as unchanged.
  const canStage = ({ state, editable }) =>
    state === 'editing' || (status === 2 && (state === 'failed' || (state === 'closed' && editable)));
  if (!canStage(row) || status === 1) {
    if (status === 6 && row.state === 'closed') await unsettled(prisma, row);
    return res.json({ error: 0 });
  }
  if (!row.editable && status !== 4) throw denied();
  // The owner has saved and the editor changed nothing since. There is nothing to keep.
  const settled = status === 2 && body.notmodified === true && isSaved(row);
  const upload = (status === 2 && !settled) || status === 6;
  // Fixed names and identifiers only. Error messages, addresses, titles and
  // file content stay out of the log.
  const logFailure = (stage, error, extra) =>
    logger.warn('euro_office.save_failed', {
      requestId: req.id,
      projectId: row.projectId,
      documentId: row.documentId,
      sessionId: row.id,
      callbackStatus: status,
      stage,
      code: error?.code,
      status: error?.status,
      reason: error?.reason,
      errorName: error?.name,
      ...extra,
    });
  if (status === 3 || status === 7) logFailure('editor');
  // Only a final copy is put aside. A save asked for by the page needs the rights of today.
  const staged = async (fn) => {
    try {
      return await recheck(row, fn, { staging: true });
    } catch (error) {
      if (status === 6 || !row.editable || !lostAccess(error)) throw error;
      return setAside(row, fn);
    }
  };
  let draft;
  let seal;
  let failure;
  if (upload) {
    // Only a signed callback from a still-authorized session may fetch a
    // cache object. Recheck after the network and validation work too.
    const format = await staged((_tx, current, _doc, type) => {
      if (!canStage(current) || !current.editable) throw gone();
      return type;
    });
    let stage = 'type';
    try {
      for (const declared of [body.filetype, body.fileType]) {
        if (declared != null && declared !== format) throw officeFileMismatch(sessionLang(row));
      }
      stage = 'download';
      draft = await fetchOfficeDocument(s, body.url);
      stage = 'validate';
      await validateOfficeBytes(draft, format, sessionLang(row));
    } catch (error) {
      failure = error;
      const bytes = draft?.length;
      // Keep a readable copy for its author. A busy validator says nothing about the file.
      if (!(error?.status < 500) || !isOfficePackage(draft, format)) draft = undefined;
      logFailure(stage, error, { format, bytes, kept: Boolean(draft) });
    }
    if (failure && !draft) {
      // A failed autosave must not prevent a later, valid final save.
      await staged((tx, current) =>
        status === 2
          ? tx.euroOfficeSession.updateMany({
              where: { id: row.id, state: { in: ['editing', 'closed'] }, revision: row.revision },
              data: { state: 'failed', initial: null, expiresAt: expires(KEPT), sourceHash: outdated(current) },
            })
          : unsettled(tx, current),
      );
      // DocumentServer repeats a callback only after an HTTP error.
      return res.status(failure.status < 500 ? 200 : 503).json({ error: 1 });
    }
    // The suffix of `sourceHash`. An accepted save also clears an earlier rejection.
    const digest = officeHash(draft);
    if (failure) seal = REJECTED + digest + (failure.status === 413 ? ':' + LIMIT : cellNote(failure.extra));
    else seal = format === 'xlsx' ? ':' + digest : '';
  }
  await staged(async (tx, current) => {
    if (!canStage(current)) return;
    if (settled && !isSaved(current)) throw bad('Kayıt yeniden istenecek.', 503, 'EURO_RETRY');
    // A live save may have taken the previous draft meanwhile. This file is newer and stays.
    if (status === 6 && current.revision !== row.revision && !isSaved(current)) return;
    if (status === 7) return unsettled(tx, current);
    const data = {};
    if (upload) Object.assign(data, { draft, revision: { increment: 1 }, sourceHash: sourceStamp(current) + seal });
    else if (status === 3) data.sourceHash = outdated(current);
    if (status === 2 || status === 3 || status === 4) {
      const lost = status === 3 || failure || (status === 4 && rejection(current));
      data.state = lost ? 'failed' : upload || current.revision > 0 ? 'ready' : 'closed';
      data.initial = null;
      data.expiresAt = expires(data.state === 'closed' ? 1 : KEPT);
    }
    await tx.euroOfficeSession.update({ where: { id: row.id }, data, select: { id: true } });
  });
  res.json({ error: failure ? 1 : 0 });
}

// The editor holds a change that did not arrive. Its final save counts even if nothing is typed after it.
const unsettled = (tx, row) =>
  isSaved(row) &&
  tx.euroOfficeSession.updateMany({
    where: { id: row.id, sourceHash: row.sourceHash },
    data: { sourceHash: sourceStamp(row) },
  });
