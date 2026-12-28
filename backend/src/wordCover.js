import { isDeepStrictEqual } from 'node:util';
import { normalizeNumbering, numberingGroups, tdk28Prefix } from './tdk28.js';
import { fieldsByFormat, formatsForKinds, validPeriod } from './tdkExtensions.js';
import { createHash } from 'node:crypto';
import { actorOf, assertPerm, audit, auditValue, bad, isProjectLead } from './chainCommon.js';
import { assertClearance } from './access.js';
import { documentItemRows, documentLevel, openRoundOf } from './documentRounds.js';
import { documentStatusOf } from './documentStatus.js';
import { commonBodyFields } from './systemInfo.js';
import { savedCoverCounts, summaryForVersion, updateSummary } from './coverSummary.js';

const limits = {
  contractName: 300,
  contractNumber: 100,
  cdrl: 100,
  reportNumber: 100,
  projectName: 300,
  documentTitle: 300,
};
const defaults = { language: 'tr', format: '', ...Object.fromEntries(Object.keys(limits).map((k) => [k, ''])) };
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const invalid = () => bad('Geçersiz kapak alanı veya değeri.', 400, 'WORD_COVER_INVALID');
const stale = () => bad('Belge veya kapak değişti. Kapak bilgilerini yeniden açın.', 409, 'WORD_COVER_STALE');

// Read only after resolving the document in the caller's project and clearance scope.
// Raw SQL keeps running Prisma clients compatible during a rolling deployment.
async function coverRow(db, documentId) {
  const [schema] = await db.$queryRaw`SELECT to_regclass('"DocumentWordCover"') IS NOT NULL AS ready`;
  if (!schema.ready) return { ready: false, revision: 0, wordCover: { ...defaults } };
  const [row] = await db.$queryRaw`
    SELECT "wordCover", revision FROM "DocumentWordCover" WHERE "documentId" = ${documentId}`;
  return { ready: true, revision: row?.revision ?? 0, wordCover: { ...defaults, ...row?.wordCover } };
}

export async function readWordCover(db, documentId) {
  const { wordCover } = await coverRow(db, documentId);
  // Keep translations in the editor when switching back to Turkish, but inherit the live names in outputs.
  return wordCover.language === 'en' ? wordCover : { ...wordCover, projectName: '', documentTitle: '' };
}

export function wordCoverFormats(items) {
  if (items.some((item) => !['requirement', 'testcase'].includes(item.entityType))) return [];
  return formatsForKinds(
    items.some((item) => item.entityType === 'requirement'),
    items.some((item) => item.entityType === 'testcase'),
  );
}

// Keep the immutable purpose and internal node mapping out of the editable
// PATCH payload. Only the server can assign section IDs.
function editableCover(cover, versionLabel) {
  const result = { ...cover };
  delete result.revisionNote;
  const summary = summaryForVersion(cover, versionLabel);
  if (summary) result.changeSummary = summary;
  delete result.purposeNodes;
  delete result.purposeKey;
  delete result.tadNumbering;
  delete result.officeAbbreviations;
  return result;
}

function applyDetails(next, values) {
  if (!isObject(values)) throw invalid();
  const fields = fieldsByFormat[next.format] || [];
  const valid = {};
  for (const [key, value] of Object.entries(values)) {
    const field = fields.find((f) => f.key === key);
    if (
      !field ||
      typeof value !== 'string' ||
      value.length > field.max ||
      /[\p{Cc}]/u.test(value.replace(/[\t\n\r]/g, ''))
    )
      throw invalid();
    if (value.trim()) valid[key] = value.trim();
  }
  if (next.format === 'tdk38' && !validPeriod(valid))
    throw bad('Dönemin başlangıç ve bitiş tarihlerini kontrol edin.', 400, 'WORD_COVER_PERIOD');
  if (Object.keys(valid).length) next.details = valid;
  else delete next.details;
}

function mergeCover(current, patch, { formats, projectCode, numberingKind }) {
  if (!isObject(patch) || !Object.keys(patch).length) throw invalid();
  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'details' || key === 'numbering' || key === 'changeSummary') continue;
    if (!Object.hasOwn(defaults, key) || typeof value !== 'string') throw invalid();
    if (key === 'language' || key === 'format') next[key] = value;
    else {
      if (value.length > limits[key] || /\p{Cc}/u.test(value)) throw invalid();
      next[key] = value.trim();
    }
  }
  if (!['tr', 'en'].includes(next.language)) throw invalid();
  if (current.purposeKey && (next.format !== current.purposeKey || next.language !== current.language))
    throw bad('Amaç ve başlık dili oluşturma sırasında belirlenir.', 400, 'WORD_COVER_FORMAT');
  if (next.format !== '' && !formats.includes(next.format))
    throw bad('Şablon belgedeki madde türlerine uygun değil.', 400, 'WORD_COVER_FORMAT');
  if (next.reportNumber && !formats.includes('tdk22') && next.reportNumber !== current.reportNumber) throw invalid();
  applyDetails(
    next,
    Object.hasOwn(patch, 'details') ? patch.details : current.format === next.format ? current.details || {} : {},
  );
  if (Object.hasOwn(patch, 'numbering')) {
    const test = numberingKind === 'test';
    const input = patch.numbering;
    const normalized = normalizeNumbering(test && input?.group === '' ? { ...input, group: '0200' } : input);
    if (normalized.mode === 'existing') delete next.numbering;
    else {
      if (!numberingKind) throw invalid();
      tdk28Prefix(projectCode, normalized, { test });
      next.numbering = normalized;
    }
  }
  return next;
}

// New imports may supply only confirmed contract fields. Keep the same value
// limits, control-character checks and trimming as an edit in the cover form.
export function importCoverFields(input) {
  const keys = ['contractName', 'contractNumber', 'cdrl'];
  if (!isObject(input) || Object.keys(input).some((key) => !keys.includes(key))) throw invalid();
  const next = mergeCover(defaults, input, { formats: [] });
  return Object.fromEntries(Object.keys(input).map((key) => [key, next[key]]));
}

// Both reads and writes use this gate. The writer reloads every input after taking the project lock.
export async function wordCoverState(db, req, doc, types) {
  await assertPerm(req, 'read');
  const pid = doc.projectId;
  const [project, flow, round, row, level, items, type] = await Promise.all([
    db.project.findUniqueOrThrow({ where: { id: pid }, select: { name: true, archivedAt: true, codePrefix: true } }),
    db.qdmsProcess.findUnique({
      where: { documentId: doc.id },
      select: {
        projectId: true,
        stage: true,
        revision: true,
        updatedAt: true,
        clearanceLevel: true,
        approvedAt: true,
        publishedAt: true,
        baselineId: true,
        pending: true,
        sourceHash: true,
      },
    }),
    openRoundOf(db, doc.id),
    coverRow(db, doc.id),
    documentLevel(db, doc),
    documentItemRows(db, doc),
    db.documentType.findUnique({
      where: { projectId_key: { projectId: pid, key: doc.typeKey } },
      select: { nodeKinds: true, authoringPurpose: true },
    }),
  ]);
  const forbidden = () => bad('Kapak bilgileri için yetkiniz yok.', 403, 'WORD_COVER_FORBIDDEN');
  assertClearance(Math.max(level, flow?.clearanceLevel ?? 1));
  const readable = { requirement: new Set(types.req), testcase: new Set(types.test) };
  if ((flow && flow.projectId !== pid) || items.some((item) => !readable[item.entityType]?.has(item.type)))
    throw forbidden();

  const commonFields = await commonBodyFields(db, doc, row.wordCover);
  const counts = doc.euroOfficeHash || doc.cloudUrl ? null : await savedCoverCounts(db, doc, items);
  const actor = actorOf(req);
  const isLead = req.projectAccess?.projectId === pid && req.projectAccess.memberId && isProjectLead(req);
  const allowed = actor && (actor === doc.ownerId || isLead);
  const processLocked =
    flow &&
    (flow.stage !== 'draft' ||
      flow.pending != null ||
      flow.approvedAt ||
      flow.publishedAt ||
      flow.baselineId ||
      flow.sourceHash);
  let blocked = null;
  if (!allowed) blocked = forbidden();
  else if (!row.ready)
    blocked = bad('Kapak bilgileri için veritabanı güncellemesi gerekiyor.', 503, 'WORD_COVER_SETUP');
  else if (
    project.archivedAt ||
    doc.euroOfficeHash ||
    doc.status !== 'draft' ||
    doc.approvalCompletedAt ||
    round ||
    processLocked
  ) {
    blocked = bad('Kapak yalnızca düzenlenebilir taslakta değiştirilebilir.', 409, 'WORD_COVER_LOCKED');
  } else if (doc.workflowState) {
    const { assertDocumentWorkflowAllowsEdit } = await import('./workflowRoutes.js');
    try {
      await assertDocumentWorkflowAllowsEdit(db, pid, doc, req);
    } catch (err) {
      if (![403, 409].includes(err.status)) throw err;
      blocked = err;
    }
  }

  const available = doc.euroOfficeHash ? [] : wordCoverFormats(items);
  const { purposeKey } = row.wordCover;
  // A bound draft can start with headings alone. Publication still requires
  // real requirements/tests when the institutional template requires them.
  const formats =
    purposeKey && !doc.euroOfficeHash
      ? !items.length || available.includes(purposeKey)
        ? [purposeKey]
        : []
      : available;
  const kinds = type?.nodeKinds || [];
  const purpose =
    type?.authoringPurpose ||
    (kinds.includes('requirement') !== kinds.includes('testItem')
      ? kinds.includes('requirement')
        ? 'requirement'
        : 'test'
      : null);
  const numberingKind = doc.euroOfficeHash
    ? null
    : items.length
      ? available.includes('tdk19')
        ? 'requirement'
        : available.includes('tdk21')
          ? 'test'
          : null
      : ['requirement', 'test'].includes(purpose)
        ? purpose
        : null;
  // Placement and item edits do not necessarily touch Document.updatedAt.
  const stamp = [
    doc.id,
    doc.updatedAt,
    doc.ownerId,
    doc.workflowState,
    project.name,
    project.codePrefix,
    numberingKind,
    flow?.revision,
    flow?.updatedAt,
    row.revision,
    formats,
    commonFields,
    counts,
    doc.versionLabel,
    doc.status,
    items.map(({ nodeId, id, version }) => [nodeId, id, version]).sort(),
  ];
  const revision = createHash('sha256').update(JSON.stringify(stamp)).digest('base64url');
  return {
    blocked,
    row,
    commonFields,
    view: {
      ...(purposeKey && { purposeKey }),
      wordCover: { details: {}, numbering: normalizeNumbering(), ...editableCover(row.wordCover, doc.versionLabel) },
      ...(counts && { savedContent: { counts, status: documentStatusOf(doc, flow), versionLabel: doc.versionLabel } }),
      projectCode: project.codePrefix,
      numberingKind: purposeKey === 'tdk21' ? null : numberingKind,
      canDownloadPlanMatrix: formats.includes('tdk14b') && doc.status === 'draft' && !doc.approvalCompletedAt,
      numberingGroups,
      fieldsByFormat: Object.fromEntries(
        formats.map((f) => [f, (fieldsByFormat[f] || []).filter(({ key }) => !commonFields.includes(key))]),
      ),
      revision,
      formats,
      canEdit: !blocked,
      reason: blocked?.code ?? null,
      projectName: project.name,
      documentTitle: doc.title,
      documentNumber: doc.documentNumber,
      configurationDate: flow?.publishedAt ?? null,
    },
  };
}

export async function saveWordCover(tx, req, doc, state, body) {
  if (state.blocked) throw state.blocked;
  if (!isObject(body) || Object.keys(body).some((key) => !['expectedRevision', 'wordCover'].includes(key)))
    throw invalid();
  const { row, view, commonFields } = state;
  if (body.expectedRevision !== view.revision) throw stale();
  if (commonFields.some((key) => Object.hasOwn(body.wordCover?.details ?? {}, key))) throw invalid();
  const next = mergeCover(row.wordCover, body.wordCover, view);
  if (Object.hasOwn(body.wordCover, 'changeSummary')) {
    if (!view.savedContent) throw invalid();
    updateSummary(next, body.wordCover.changeSummary, doc.versionLabel);
  }
  const changed = [...Object.keys(defaults), 'details', 'numbering', 'revisionNote'].filter(
    (k) => !isDeepStrictEqual(row.wordCover[k], next[k]),
  );
  if (!changed.length) return { wordCover: editableCover(row.wordCover, doc.versionLabel) };

  await writeCoverRevision(tx, doc.id, row.revision, next);
  const values = (cover) => auditValue(Object.fromEntries(changed.map((key) => [key, cover[key]])));
  await audit(tx, doc.projectId, {
    action: 'DOCUMENT_UPDATE',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor: actorOf(req),
    field: 'wordCover',
    oldValue: values(row.wordCover),
    newValue: values(next),
    message: `Kapak bilgileri güncellendi (${changed.join(', ')}).`,
  });
  return { wordCover: editableCover(next, doc.versionLabel) };
}

// Creating revision 1 and updating an existing one are deliberately distinct.
// A stale writer may neither replace someone else's insert nor revive a deleted cover.
export async function writeCoverRevision(tx, id, revision, next) {
  const json = JSON.stringify(next);
  const count =
    revision === 0
      ? await tx.$executeRaw`
        INSERT INTO "DocumentWordCover" ("documentId", "wordCover")
        VALUES (${id}, ${json}::jsonb) ON CONFLICT ("documentId") DO NOTHING`
      : await tx.$executeRaw`
        UPDATE "DocumentWordCover" SET "wordCover" = ${json}::jsonb,
          revision = revision + 1, "updatedAt" = CURRENT_TIMESTAMP
        WHERE "documentId" = ${id} AND revision = ${revision}`;
  if (count !== 1) throw stale();
}
