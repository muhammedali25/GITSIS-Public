// ============================================================================
//  cellEdit.js — Adim 12 (sozlesme 19 §4): tabloda hucrede duzenleme destegi.
//    PATCH /api/projects/:pid/requirements/:id/field  { field, value, expectedVersion, changeNote?, changeRequestId?, extendScope?, cosmetic? }
//    PATCH /api/projects/:pid/testcases/:id/field     (ayni govde)
//    GET|POST /api/projects/:pid/editability?entity=requirement|testcase|documentNode&ids=a,b
//
//  Ayri bir yazma yolu YOKTUR: PATCH, PUT /requirements/:id ve PUT /testcases/:id
//  ile AYNI fonksiyondan (itemUpdaters.js -> updateRequirementItem / updateTestCaseItem)
//  gecer: dogrulama, onay kilidi (403 APPROVAL_LOCKED), duzenleme kilidi (423
//  ITEM_LOCKED), iyimser surum (409 VERSION_CONFLICT), 409 WORKFLOW_LOCKED /
//  WORKFLOW_REQUIRED_FIELDS, 403 WORKFLOW_STATE_ROLE, 409 CHANGE_REQUEST_REQUIRED,
//  400 CHANGE_NOTE_REQUIRED, oy sifirlama, surum + gecmis, supheli isaretleme ve
//  ayni transaction'da denetim. Bu modul yalniz tek alanlik govdeyi kurar.
//
//  Duzenlenebilirlik toplu ucu satir basina istek olmadan (sabit sayida sorgu)
//  her satirin neden duzenlenemeyecegini doner; yazma yolunun kodlariyla ayni.
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { userPermissions, permits, resolveRequestRole, allowedTypes } from './permissions.js';
import { componentKeyOf } from './dataModel.js';
import { itemUpdater } from './itemUpdaters.js';
import { lockMap } from './editLocks.js';
import { getWorkflowModel } from './workflowRoutes.js';
import { effectiveState, stateBlocksEdit } from './workflow.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { shapeRows } from './queryRoutes.js';
import { CONTENT_TRIGGER_FIELDS, ATTRIBUTE_TRIGGER_KEYS } from './versioning.js';
import { TEST_CONTENT_FIELDS } from './testRuns.js';
import { documentEditGrants, isDocumentCompleted } from './documentRounds.js';
import { assertPlacementEdit } from './qdmsGuard.js';

const MAX_IDS = 1000;

/** Hucrede duzenlenebilen alanlar (PUT govdesindeki anahtara esler). */
export const CELL_FIELDS = Object.freeze({
  requirement: ['title', 'description', 'field', 'plannedVerificationMethod', 'componentId', 'assigneeIds', 'parentId'],
  testcase: ['title', 'description', 'field', 'preconditions', 'verificationMethod', 'steps', 'assigneeIds'],
  documentNode: ['heading', 'body', 'clauseNo', 'kind'],
});

/**
 * Yazma yolunun "icerik" saydigi alanlar (updateRequirementItem: versioning.contentFieldsChanged;
 * updateTestCaseItem: TEST_CONTENT_FIELDS). Yasam dongusu kurallari (WORKFLOW_LOCKED,
 * WORKFLOW_STATE_ROLE) yalniz bu alanlarin degisiminde uygulanir.
 */
export const CONTENT_FIELDS = Object.freeze({
  requirement: [...CONTENT_TRIGGER_FIELDS, ...ATTRIBUTE_TRIGGER_KEYS.map((k) => `attr.${k}`)],
  testcase: [...TEST_CONTENT_FIELDS],
  documentNode: ['heading', 'body'],
});
// Degisiklik talebi kapisi (changeRequestGateTx) yazma yolunda alan farki (fieldDiff) varken
// calisir; atama ve agac ustu bu farka girmez.
const CR_FREE_FIELDS = Object.freeze({ requirement: ['assigneeIds', 'parentId'], testcase: ['assigneeIds'] });

/** Bir nedenin bir hucre alanina uygulanip uygulanmadigi (gercek yazma kuralina gore). */
function reasonApplies(entity, reason, field) {
  if (reason.contentOnly) return CONTENT_FIELDS[entity].includes(field);
  if (reason.code === 'CHANGE_REQUEST_REQUIRED') return !CR_FREE_FIELDS[entity].includes(field);
  return true;
}

function bodyFor(entity, b) {
  const field = typeof b.field === 'string' ? b.field.trim() : '';
  if (!field) throw bad('field zorunlu.', 400, 'INVALID_FIELD');
  if (!Object.prototype.hasOwnProperty.call(b, 'value'))
    throw bad('value zorunlu (temizlemek için null).', 400, 'INVALID_FIELD');
  if (!Number.isInteger(b.expectedVersion))
    throw bad('expectedVersion zorunlu (hücre düzenlemesi iyimser sürümle yapılır).', 400, 'EXPECTED_VERSION_REQUIRED');
  const out = { expectedVersion: b.expectedVersion };
  for (const k of ['changeNote', 'changeRequestId', 'extendScope', 'cosmetic']) if (b[k] !== undefined) out[k] = b[k];
  const attr = /^attr[.:](.{1,60})$/.exec(field);
  if (attr) {
    out.attributes = { [attr[1]]: b.value };
    return { field: `attr.${attr[1]}`, body: out };
  }
  if (!CELL_FIELDS[entity].includes(field))
    throw bad(
      `"${field}" alanı hücrede düzenlenemez. Düzenlenebilen alanlar: ${CELL_FIELDS[entity].join(', ')}, attr.<anahtar>.`,
      400,
      'FIELD_NOT_EDITABLE',
      { field, editable: CELL_FIELDS[entity] },
    );
  out[field] = b.value === null && ['title', 'description', 'preconditions'].includes(field) ? '' : b.value;
  return { field, body: out };
}

async function patchField(req, res, entity) {
  const pid = req.params.pid;
  const { field, body } = bodyFor(entity, req.body || {});
  const result = await itemUpdater(entity)(req, pid, String(req.params.id), body);
  const [row] = await shapeRows(entity, pid, [result.row.id], req);
  res.json({
    field,
    changed: result.changed,
    contentChanged: Boolean(result.contentChanged),
    version: row?.version,
    row,
  });
}

// ---------------------------------------------------------------------------
//  Toplu duzenlenebilirlik
// ---------------------------------------------------------------------------
/**
 * Dokümandaki maddelerin yazma engeli: kimlik -> { code, message }. Kuralı yazma yolundaki denetim verir
 * (qdmsGuard.assertPlacementEdit). Satır sayısından bağımsız tek sorgu. Kişinin göremediği doküman da
 * engeldir, bu yüzden yanıtta dokümanın kodu ve adı yoktur.
 */
async function placementReasons(db, pid, entity, ids, userId) {
  const out = new Map();
  if (!ids.length) return out;
  const item = Prisma.raw(entity === 'testcase' ? 'n."testCaseId"' : 'n."requirementId"');
  const rows = await db.$queryRaw`
    SELECT ${item} AS id, q.stage, d."ownerId", d.status, d."approvalCompletedAt"
      FROM "DocumentNode" n
      JOIN "Document" d ON d.id = n."documentId"
      LEFT JOIN "QdmsProcess" q ON q."documentId" = d.id
     WHERE n."projectId" = ${pid} AND ${item} = ANY(${ids}::text[])`;
  for (const row of rows)
    try {
      assertPlacementEdit(row, userId);
    } catch (e) {
      if (!e?.code) throw e;
      out.set(row.id, { code: e.code, message: e.message });
    }
  return out;
}

/**
 * @returns Array<{ id, editable, version, reasons: [{ code, message, ...extra }] }>
 * Sira girdi sirasidir; gorunmeyen / olmayan kimlik `NOT_FOUND` (gizli ile ayirt edilmez).
 * `placement`: maddenin dokümanından gelen yazma engeli de nedenlere girer. Senaryo hesabı kaydetmeden
 * denediği için bunu istemez.
 */
export async function editabilityOf(req, pid, entity, ids, db = prisma, { placement = false } = {}) {
  if (entity === 'documentNode') return documentNodeEditability(req, pid, ids, db);
  const perms = await userPermissions(db, req);
  const level = currentClearance() ?? 1;
  const model = entity === 'testcase' ? db.testCase : db.requirement;
  const rows = await model.findMany({
    where: { projectId: pid, id: { in: ids }, clearanceLevel: { lte: level } },
    select: { id: true, type: true, version: true, locked: true, approvalStatus: true, workflowState: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const readable = rows.filter((r) => permits(perms, 'read', componentKeyOf(entity, r.type)));
  const me = req.auth?.userId;
  const [locks, wfm, crBlocked, role, placed] = await Promise.all([
    lockMap(
      db,
      pid,
      entity,
      readable.map((r) => r.id),
    ),
    readable.some((r) => r.workflowState) ? getWorkflowModel(db, pid) : null,
    changeRequestBlockedIds(
      db,
      pid,
      entity,
      readable.map((r) => r.id),
    ),
    resolveRequestRole(db, req).catch(() => null),
    placementReasons(db, pid, entity, placement ? readable.map((r) => r.id) : [], me),
  ]);
  // 07-belge-onayi: rol izni olmayan maddede belge hakki (duzenleyen / onaydaki onaylayan).
  const granted = await documentEditGrants(
    req,
    pid,
    entity,
    readable.filter((r) => !permits(perms, 'write', componentKeyOf(entity, r.type))).map((r) => r.id),
  );
  return ids.map((id) => {
    const r = byId.get(id);
    if (!r || !permits(perms, 'read', componentKeyOf(entity, r.type)))
      return {
        id,
        editable: false,
        version: null,
        reasons: [{ code: 'NOT_FOUND', message: 'Öğe bulunamadı.' }],
        fieldEditable: Object.fromEntries(CELL_FIELDS[entity].map((f) => [f, false])),
      };
    // Yazma yolundaki sıra: önce maddenin dokümanı, sonra rol izni.
    const reasons = placed.has(id) ? [placed.get(id)] : [];
    if (!permits(perms, 'write', componentKeyOf(entity, r.type)) && !granted.has(r.id))
      reasons.push({ code: 'PERMISSION_DENIED', message: 'Bu tipte öğeleri düzenleme yetkiniz yok.' });
    if (r.locked)
      reasons.push({ code: 'APPROVAL_LOCKED', message: 'Onaylandı ve kilitli; önce Proje Yürütücüsü kilidi açmalı.' });
    const lock = locks.get(id);
    if (lock && lock.userId !== me)
      reasons.push({ code: 'ITEM_LOCKED', message: `Şu anda "${lock.name}" düzenliyor.`, holder: lock });
    if (r.workflowState && wfm) {
      const wf = wfm.workflowFor(r.type);
      const s = wf ? effectiveState(wf, r) : null;
      if (s && stateBlocksEdit(s))
        reasons.push({
          code: 'WORKFLOW_LOCKED',
          message: `"${s.name}" durumunda içerik düzenlenemez.`,
          state: s.key,
          stateName: s.name,
          contentOnly: true,
        });
      else if (s?.editRoles?.length && !s.editRoles.includes(role?.key))
        reasons.push({
          code: 'WORKFLOW_STATE_ROLE',
          message: `"${s.name}" durumunda yalnız şu roller düzenler: ${s.editRoles.join(', ')}.`,
          state: s.key,
          roles: s.editRoles,
          contentOnly: true,
        });
    }
    // Uyari niteliginde: onayli bir degisiklik talebiyle (changeRequestId) duzenlenebilir.
    if (crBlocked.has(id))
      reasons.push({
        code: 'CHANGE_REQUEST_REQUIRED',
        message: "İmzalı bir belge baseline'ında; düzenleme onaylı bir değişiklik talebi gerektirir.",
        resolvable: true,
      });
    const blocking = reasons.filter((x) => !x.resolvable);
    return {
      id,
      editable: blocking.length === 0 && reasons.length === 0,
      needsChangeRequest: crBlocked.has(id) && blocking.length === 0,
      version: r.version,
      reasons,
      // Alan bazinda: yasam dongusu nedenleri (contentOnly) yalniz icerik alanlarini, talep
      // kapisi atama / agac ustu disindaki alanlari, digerleri tum alanlari kapatir.
      fieldEditable: Object.fromEntries(
        CELL_FIELDS[entity].map((f) => [f, !reasons.some((x) => reasonApplies(entity, x, f))]),
      ),
    };
  });
}

/** Belge düğümünün normal PATCH yolu: belge yaşam döngüsü tüm alanları kapatır. */
async function documentNodeEditability(req, pid, ids, db) {
  const perms = await userPermissions(db, req);
  const notFound = (id) => ({
    id,
    editable: false,
    version: null,
    reasons: [{ code: 'NOT_FOUND', message: 'Öğe bulunamadı.' }],
    fieldEditable: Object.fromEntries(CELL_FIELDS.documentNode.map((f) => [f, false])),
  });
  if (!permits(perms, 'read')) return ids.map(notFound);
  const level = currentClearance() ?? 1;
  const rows = await db.documentNode.findMany({
    where: {
      projectId: pid,
      id: { in: ids },
      clearanceLevel: { lte: level },
      document: { projectId: pid, clearanceLevel: { lte: level } },
      AND: [
        {
          OR: [
            { requirementId: null },
            {
              requirement: {
                projectId: pid,
                deletedAt: null,
                clearanceLevel: { lte: level },
                type: { in: allowedTypes(perms, 'read', 'requirement') },
              },
            },
          ],
        },
        {
          OR: [
            { testCaseId: null },
            {
              testCase: {
                projectId: pid,
                deletedAt: null,
                clearanceLevel: { lte: level },
                type: { in: allowedTypes(perms, 'read', 'testcase') },
              },
            },
          ],
        },
      ],
    },
    select: {
      id: true,
      kind: true,
      version: true,
      documentId: true,
      requirementId: true,
      testCaseId: true,
      requirement: { select: { type: true } },
      testCase: { select: { type: true } },
    },
  });
  const documents = await db.document.findMany({
    where: { projectId: pid, id: { in: [...new Set(rows.map((r) => r.documentId))] } },
    select: { id: true, typeKey: true, workflowState: true, status: true, approvalCompletedAt: true },
  });
  const docs = new Map(documents.map((d) => [d.id, d]));
  const visible = rows.filter(
    (r) =>
      docs.has(r.documentId) &&
      (!r.requirementId ||
        (r.requirement && permits(perms, 'read', componentKeyOf('requirement', r.requirement.type)))) &&
      (!r.testCaseId || (r.testCase && permits(perms, 'read', componentKeyOf('testcase', r.testCase.type)))),
  );
  const byId = new Map(visible.map((r) => [r.id, r]));
  const open = visible.filter((r) => !isDocumentCompleted(docs.get(r.documentId)));
  const openIds = open.map((r) => r.id);
  const [locks, crBlocked, role, wfm] = await Promise.all([
    lockMap(db, pid, 'documentNode', openIds),
    changeRequestBlockedIds(db, pid, 'documentNode', openIds),
    resolveRequestRole(db, req).catch(() => null),
    open.some((r) => docs.get(r.documentId).workflowState) ? getWorkflowModel(db, pid) : null,
  ]);
  const granted = permits(perms, 'manage_documents')
    ? new Set()
    : await documentEditGrants(req, pid, 'documentNode', openIds);
  return ids.map((id) => {
    const r = byId.get(id);
    if (!r) return notFound(id);
    const doc = docs.get(r.documentId);
    if (isDocumentCompleted(doc))
      return {
        id,
        kind: r.kind,
        editable: false,
        version: r.version,
        needsChangeRequest: false,
        reasons: [{ code: 'DOCUMENT_APPROVED', message: 'Belge onaylı. Değişiklik için önce belgeyi yeniden açın.' }],
        fieldEditable: Object.fromEntries(CELL_FIELDS.documentNode.map((f) => [f, false])),
      };
    const reasons = [];
    if (!permits(perms, 'manage_documents') && !granted.has(r.id))
      reasons.push({ code: 'PERMISSION_DENIED', message: 'Belge düğümlerini düzenleme yetkiniz yok.' });
    const lock = locks.get(id);
    if (lock && lock.userId !== req.auth?.userId)
      reasons.push({ code: 'ITEM_LOCKED', message: `Şu anda "${lock.name}" düzenliyor.`, holder: lock });
    const wf = doc.workflowState && wfm?.workflowForDocument(doc.typeKey);
    const state = wf && effectiveState(wf, { workflowState: doc.workflowState, approvalStatus: 'Pending' });
    if (state && stateBlocksEdit(state))
      reasons.push({
        code: 'WORKFLOW_LOCKED',
        message: `Belge "${state.name}" durumunda; düzenlenemez.`,
        state: state.key,
        stateName: state.name,
      });
    else if (state?.editRoles?.length && !state.editRoles.includes(role?.key))
      reasons.push({
        code: 'WORKFLOW_STATE_ROLE',
        message: `Belge "${state.name}" durumunda yalnız şu roller düzenler: ${state.editRoles.join(', ')}.`,
        state: state.key,
        roles: state.editRoles,
      });
    if (crBlocked.has(id))
      reasons.push({
        code: 'CHANGE_REQUEST_REQUIRED',
        message: "İmzalı bir belge baseline'ında; düzenleme onaylı bir değişiklik talebi gerektirir.",
        resolvable: true,
      });
    // clauseNo normal yazma yolunda bütün türlerde desteklenir. Bağlı öğenin
    // gerçek içeriği requirement/testcase yazma yolunda düzenlenir.
    const supported = {
      heading: r.kind === 'heading',
      body: ['text', 'clause'].includes(r.kind),
      clauseNo: true,
      kind: ['text', 'clause'].includes(r.kind),
    };
    return {
      id,
      kind: r.kind,
      editable: reasons.length === 0,
      needsChangeRequest: crBlocked.has(id) && reasons.every((x) => x.resolvable),
      version: r.version,
      reasons,
      fieldEditable: Object.fromEntries(CELL_FIELDS.documentNode.map((f) => [f, supported[f] && reasons.length === 0])),
    };
  });
}

export function cellEditRouter() {
  const r = express.Router({ mergeParams: true });
  r.patch(
    '/requirements/:id/field',
    wrap((req, res) => patchField(req, res, 'requirement')),
  );
  r.patch(
    '/testcases/:id/field',
    wrap((req, res) => patchField(req, res, 'testcase')),
  );
  const editability = wrap(async (req, res) => {
    const src = req.method === 'GET' ? req.query : req.body || {};
    const entity =
      src.entity === 'testcase' || src.entity === 'test'
        ? 'testcase'
        : src.entity === 'documentNode'
          ? 'documentNode'
          : src.entity == null || src.entity === 'requirement'
            ? 'requirement'
            : null;
    if (!entity) throw bad('entity requirement | testcase | documentNode olmalı.', 400, 'INVALID_FIELD');
    const raw = Array.isArray(src.ids) ? src.ids : String(src.ids ?? '').split(',');
    const ids = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))];
    if (!ids.length) throw bad('ids zorunlu.', 400, 'INVALID_FIELD');
    if (ids.length > MAX_IDS) throw bad(`En fazla ${MAX_IDS} kimlik.`, 400, 'TOO_MANY_IDS');
    const items = await editabilityOf(req, req.params.pid, entity, ids, prisma, { placement: true });
    res.set('Cache-Control', 'no-store').json({
      entity,
      fields: CELL_FIELDS[entity],
      contentFields: CONTENT_FIELDS[entity],
      items,
      summary: { total: items.length, editable: items.filter((i) => i.editable).length },
    });
  });
  r.get('/editability', editability);
  r.post('/editability', editability);
  return r;
}
