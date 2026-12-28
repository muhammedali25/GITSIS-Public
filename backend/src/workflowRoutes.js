// ============================================================================
//  workflowRoutes.js — 5b (IP-5.1): yasam dongusu yonetimi ve gecis ucu
//  (/api/projects/:pid altinda; sozlesme 15).
//
//    GET    /workflows                          model (yerlesik ya da proje satirlari) + kullanim
//    GET    /workflows/check                    gecersiz saklanan durumlar (tanimsiz durum / tip)
//    POST   /workflows/validate                 tanimi dogrula (yazmaz)
//    POST   /workflows                          yeni yasam dongusu          (manage_data_model)
//    PUT    /workflows/:key                     degistir (expectedVersion, force + reason)
//    DELETE /workflows/:key                     kullanilmayan, varsayilan olmayani sil (reason)
//    GET    /workflow/item-states?entityType=&ids=   etkin durumlar (toplu)
//    GET    /workflow/items/:entityType/:id     durum + kullanilabilir gecisler (engelleriyle)
//    GET    /workflow/items/:entityType/:id/history  gecis kaydi
//    POST   /workflow/items/:entityType/:id/transition  { transition | to, reason?, password?, expectedVersion? }
//    POST   /workflow/bulk-transition           Adim 10: toplu gecis (tek transaction, satir bazinda sonuc)
//
//  Adim 10 (sozlesme 15 ek A): belge yasam dongusu (entityType 'document'; yalniz
//  `appliesTo` icinde document:* / document:<tip> olan tanimla), durum bazli zorunlu
//  alan (requiredFields) ve yazma rolu (editRoles), noOpenTbd kosulu, otomatik gecis
//  (gozden gecirme kapanisi, oy birligi; gecmiste automatic), disa aktarimda durum.
//
//  Kurallar: tanim degisikligi manage_data_model + ayni transaction'da denetim
//  (WORKFLOW_*) + Project.workflowVersion artar; ilk degisiklik profilin yerlesik
//  yasam dongusunu satira donusturur. Gecis: okuma + yazma izni (bilesen), rol,
//  gerekce, e-imza (signature.js), duzenleme kilidi (423), iyimser surum (409),
//  kosullar (409 WORKFLOW_CONDITIONS) — sonra TEK transaction'da durum + append-only
//  WorkflowTransition + AuditLog + bildirim. Surum ARTMAZ (durum icerik degildir;
//  bugunku onay durumu gibi): gozden gecirme kapsami, oneri ve test kosumu gecerli kalir.
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  hasPerm,
  authorNameOf,
  reasonOf,
} from './chainCommon.js';
import { currentModel, componentKeyOf, getModel } from './dataModel.js';
import { allowedTypes, resolveRequestRole, userPermissions } from './permissions.js';
import { currentClearance } from './access.js';
import { assertEditable, liveLock } from './editLocks.js';
import { verifySignature } from './signature.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { notify } from './notifications.js';
import { itemOwners } from './reviewCommon.js';
import { bulkBatchStore } from './batchContext.js';
import { analyzeText, normalizeQualitySettings } from './quality.js';
import { randomUUID } from 'node:crypto';
import {
  CONDITION_KINDS,
  STATE_CATEGORIES,
  WORKFLOW_ENTITY_TYPES,
  ITEM_ENTITY_TYPES,
  AUTOMATION_EVENTS,
  DOCUMENT_STATUS_OF_CATEGORY,
  conditionsOf,
  RESET_TRANSITION_KEY,
  builtinWorkflowsFor,
  buildWorkflowModel,
  normalizeWorkflow,
  effectiveState,
  transitionsFrom,
  stateOf,
  stateBlocksEdit,
  missingFields,
  loadWorkflowModel,
  REQUIRED_FIELD_KEYS,
} from './workflow.js';

const ldapSettings = createLdapSettingsService(prisma);
const TABLE = { requirement: 'Requirement', testcase: 'TestCase', document: 'Document' };
const modelOf = (db, entityType) =>
  entityType === 'requirement' ? db.requirement : entityType === 'document' ? db.document : db.testCase;
const LABEL = { requirement: 'Gereksinim', testcase: 'Test', document: 'Belge' };
export { AUTOMATIC_TRANSITION_KEY, applyAutomationsTx } from './workflowAutomation.js';
export const BULK_TRANSITION_MAX = 500;
const FIELD_LABEL = {
  title: 'Başlık',
  description: 'Metin',
  plannedVerificationMethod: 'Planlanan doğrulama yöntemi',
  verificationMethod: 'Doğrulama yöntemi',
  preconditions: 'Ön koşullar',
  steps: 'Adımlar',
  versionLabel: 'Sürüm etiketi',
};

// ---------------------------------------------------------------------------
//  Model okuma
// ---------------------------------------------------------------------------
/** Projenin yasam dongusu modeli (satir yoksa profilin yerlesigi). */
export const getWorkflowModel = loadWorkflowModel;

const itemTypeKeys = (model = currentModel()) =>
  new Set(model.itemTypes.filter((t) => t.kind === 'requirement' || t.kind === 'test').map((t) => t.key));

const assertEntityType = (t) => {
  if (!WORKFLOW_ENTITY_TYPES.includes(t))
    throw bad('entityType requirement | testcase | document olmalı.', 400, 'INVALID_ENTITY_TYPE');
};

export function documentWorkflowApprovalStatus(doc) {
  return doc.approvalCompletedAt || doc.status === 'approved' ? 'Approved' : 'Pending';
}

/** Belge onayi, maddelerin durumundan ve okuyanin madde kapsamindan bagimsizdir. */
export async function documentApprovalStatuses(db, pid, docIds) {
  if (!docIds.length) return new Map();
  const docs = await db.document.findMany({
    where: { projectId: pid, id: { in: docIds } },
    select: { id: true, status: true, approvalCompletedAt: true },
  });
  const rows = new Map(docs.map((doc) => [doc.id, documentWorkflowApprovalStatus(doc)]));
  return new Map(docIds.map((id) => [id, rows.get(id) ?? 'Pending']));
}

export async function documentApprovalStatus(db, pid, docId) {
  return (await documentApprovalStatuses(db, pid, [docId])).get(docId);
}

/** Belge satiri -> yasam dongusunun ortak oge bicimi (code = belge kodu, type = belge tipi). */
function docRow(doc) {
  const approvalStatus = documentWorkflowApprovalStatus(doc);
  return {
    ...doc,
    text_id: doc.code,
    type: doc.typeKey,
    version: 0,
    approvalStatus,
    locked: approvalStatus === 'Approved',
    attributes: {},
  };
}

async function loadRow(db, pid, entityType, id) {
  if (entityType === 'document') {
    const d = await db.document.findFirst({ where: { id: String(id), projectId: pid } });
    if (!d) throw bad('Belge bulunamadı.', 404, 'NOT_FOUND');
    return docRow(d);
  }
  const row = await modelOf(db, entityType).findFirst({ where: { id: String(id), projectId: pid } });
  if (!row) throw bad(`${LABEL[entityType]} bulunamadı.`, 404, 'NOT_FOUND');
  return row;
}

const componentOf = (entityType, row) => (entityType === 'document' ? null : componentKeyOf(entityType, row.type));
const readPermOf = (_entityType) => 'read';
const writePermOf = (entityType) => (entityType === 'document' ? 'manage_documents' : 'write');

/** Ogenin yasam dongusu (belge icin `appliesTo` belge anahtari yoksa null). */
const workflowOfRow = (wfm, entityType, row) =>
  entityType === 'document' ? wfm.workflowForDocument(row.type) : wfm.workflowFor(row.type);

function requireWorkflow(wf, entityType) {
  if (!wf)
    throw bad(
      entityType === 'document'
        ? 'Bu doküman türüne bir yaşam döngüsü uygulanmıyor (appliesTo içinde document:* ya da document:<tip> yok).'
        : 'Bu öğe tipine uygulanan yaşam döngüsü yok.',
      400,
      'WORKFLOW_NOT_APPLICABLE',
    );
  return wf;
}

const itemOf = (entityType, row) => ({
  entityType,
  entityId: row.id,
  code: row.text_id,
  title: row.title || '',
  clearanceLevel: row.clearanceLevel,
  component: componentOf(entityType, row),
});

const stateView = (s) =>
  s
    ? {
        key: s.key,
        name: s.name,
        nameEn: s.nameEn,
        category: s.category,
        locksContent: s.locksContent,
        approval: s.approval,
        requiresApproval: s.requiresApproval,
        color: s.color,
        requiredFields: s.requiredFields || [],
        editRoles: s.editRoles || [],
      }
    : null;

// ---------------------------------------------------------------------------
//  Kosullar
// ---------------------------------------------------------------------------
/** Belgedeki gereksinim / test kimlikleri (cop kutusu haric). */
async function documentItemIds(db, pid, docId) {
  const rows = await db.$queryRaw`
    SELECT COALESCE(n."requirementId", n."testCaseId") AS id, n.id AS "nodeId",
           COALESCE(q."approvalStatus", t."approvalStatus") AS "approvalStatus",
           CASE WHEN n."requirementId" IS NOT NULL THEN 'requirement' ELSE 'testcase' END AS "entityType"
      FROM "DocumentNode" n
      LEFT JOIN "Requirement" q ON q.id = n."requirementId"
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
     WHERE n."projectId" = ${pid} AND n."documentId" = ${docId}
       AND ((q.id IS NOT NULL AND q."deletedAt" IS NULL) OR (t.id IS NOT NULL AND t."deletedAt" IS NULL))`;
  return rows;
}

const TBD_SETTINGS = normalizeQualitySettings({ enabled: true });
const escHtml = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * Muaf tutulmamis TBD/TBC/belirlenecek sayisi (quality.js QA-TBD; proje ayarinda kural kapali
 * olsa da kosul icin calisir). Muafiyetler (QualityWaiver, ruleId QA-TBD) spanKey ile duser.
 */
export async function openTbdCount(db, pid, items) {
  if (!items.length) return 0;
  const waivers = await db.qualityWaiver.findMany({
    where: { projectId: pid, ruleId: 'QA-TBD', entityId: { in: items.map((i) => i.id) } },
    select: { entityId: true, spanKey: true },
  });
  const waived = new Set(waivers.map((w) => `${w.entityId}:${w.spanKey}`));
  let n = 0;
  for (const it of items) {
    for (const text of [escHtml(it.title), it.description || '']) {
      if (!text) continue;
      for (const f of analyzeText(text, { settings: TBD_SETTINGS }).findings)
        if (f.ruleId === 'QA-TBD' && !waived.has(`${it.id}:${f.spanKey}`)) n += 1;
    }
  }
  return n;
}

const LEGACY_REVIEW_CONDITIONS = new Set(['closedReview', 'noBlockingFindings']);
export const activeWorkflowConditions = (wf, transition) =>
  conditionsOf(wf, transition).filter((condition) => !LEGACY_REVIEW_CONDITIONS.has(condition.kind));

/**
 * Kosullari degerlendirir; saglanmayanlarin listesi (bos = gecer). `conds` dizisi ya da
 * gecis nesnesi (o zaman yalniz tanimli kosullari). Sayimlar icerik dondurmez.
 */
export async function evaluateConditions(db, pid, entityType, row, condsOrTransition) {
  const conds = Array.isArray(condsOrTransition) ? condsOrTransition : condsOrTransition?.conditions || [];
  const unmet = [];
  const isDoc = entityType === 'document';
  let docItems = null;
  const itemsOfDoc = async () => (docItems ??= await documentItemIds(db, pid, row.id));
  const idsOfScope = async () => (isDoc ? (await itemsOfDoc()).map((x) => x.id) : [row.id]);
  for (const c of conds) {
    // Tur 3 (18): gozden gecirme kampanyasi / bulgu kosullari artik gecisi engellemez (onay belge turuyla);
    // tanimli kalan kosul her zaman saglanmis sayilir.
    if (LEGACY_REVIEW_CONDITIONS.has(c.kind)) continue;
    if (c.kind === 'requiredFields') {
      const missing = missingFields(c.fields, row);
      if (missing.length)
        unmet.push({
          kind: c.kind,
          code: 'REQUIRED_FIELDS',
          fields: missing,
          ...(c.inState ? { inState: c.inState } : {}),
          message: `Zorunlu alanlar boş: ${missing.map((f) => FIELD_LABEL[f] || f).join(', ')}.`,
        });
    } else if (c.kind === 'noOpenSuspects') {
      const ids = await idsOfScope();
      const [r] = ids.length
        ? await db.$queryRaw`
        SELECT COUNT(*)::int AS n FROM "TraceabilityLink"
         WHERE "projectId" = ${pid} AND ("fromId" = ANY(${ids}::text[]) OR "toId" = ANY(${ids}::text[]))
           AND "isSuspect" = true`
        : [{ n: 0 }];
      if (r?.n)
        unmet.push({
          kind: c.kind,
          code: 'OPEN_SUSPECTS',
          count: r.n,
          message: isDoc
            ? `Belgedeki öğelere dokunan ${r.n} şüpheli bağlantı var.`
            : `Öğeye dokunan ${r.n} şüpheli bağlantı var.`,
        });
    } else if (c.kind === 'approved') {
      const items = isDoc ? await itemsOfDoc() : [row];
      if (!items.length || items.some((item) => item.approvalStatus !== 'Approved'))
        unmet.push({
          kind: c.kind,
          code: 'NOT_APPROVED',
          message: isDoc ? 'Belgedeki öğelerin tümü onaylı değil.' : 'Öğe onaylı değil.',
        });
    } else if (c.kind === 'noOpenTbd') {
      let items;
      if (isDoc) {
        const ids = (await itemsOfDoc()).map((x) => x.id);
        items = ids.length
          ? await db.$queryRaw`
            SELECT id, title, description FROM "Requirement" WHERE id = ANY(${ids}::text[])
            UNION ALL SELECT id, title, description FROM "TestCase" WHERE id = ANY(${ids}::text[])`
          : [];
      } else items = [{ id: row.id, title: row.title, description: row.description }];
      const n = await openTbdCount(db, pid, items);
      if (n)
        unmet.push({
          kind: c.kind,
          code: 'OPEN_TBD',
          count: n,
          message: `Metinde ${n} açık "belirlenecek" (TBD/TBC) ifadesi var.`,
        });
    }
  }
  return unmet;
}

// ---------------------------------------------------------------------------
//  Guncelleme yollarinin kancalari (server.js / itemUpdaters)
// ---------------------------------------------------------------------------
/** Durumun yazma rolu kurali: rol listede degilse 403 WORKFLOW_STATE_ROLE. */
async function assertStateRole(req, s, entityType, wf) {
  if (!s?.editRoles?.length) return;
  const roleKey = req ? await roleKeyOf(req) : null;
  if (!s.editRoles.includes(roleKey))
    throw bad(
      `${LABEL[entityType]} "${s.name}" durumunda; içeriği yalnız şu roller değiştirebilir: ${s.editRoles.join(', ')}.`,
      403,
      'WORKFLOW_STATE_ROLE',
      { state: s.key, stateName: s.name, roles: s.editRoles, roleKey, workflowKey: wf.key },
    );
}

/**
 * Icerik degisikliginden once (ayni transaction): oge onay disi icerik kilitleyen bir
 * durumdaysa (orn. "Geçersiz") 409 WORKFLOW_LOCKED. Saklanan durum yoksa sorgu YOK
 * (baslangic ve onay durumu durum bazli kural tasiyamaz; onayli oge zaten `locked`) —
 * varsayilan projede davranis aynidir.
 * Adim 10: durumun `editRoles` listesi (403 WORKFLOW_STATE_ROLE) ve `requiredFields`
 * (degisiklik sonrasi bos kalirsa 409 WORKFLOW_REQUIRED_FIELDS; `opts.next` = yeni satir).
 */
export async function assertWorkflowAllowsEditTx(tx, pid, entityType, row, opts = {}) {
  if (opts.req && row?.id && ['requirement', 'testcase'].includes(entityType)) {
    const { assertQdmsItemEdit } = await import('./qdmsGuard.js');
    await assertQdmsItemEdit(tx, pid, entityType, row.id, opts.req);
  }
  if (!row?.workflowState) return;
  const wfm = await getWorkflowModel(tx, pid);
  const wf = wfm.workflowFor(row.type);
  if (!wf) return;
  const s = effectiveState(wf, row);
  if (stateBlocksEdit(s))
    throw bad(
      `${LABEL[entityType]} "${s.name}" durumunda; içerik düzenlenemez (önce durumunu değiştirin).`,
      409,
      'WORKFLOW_LOCKED',
      { state: s.key, stateName: s.name, workflowKey: wf.key },
    );
  await assertStateRole(opts.req, s, entityType, wf);
  if (s.requiredFields?.length && opts.next) {
    const missing = missingFields(s.requiredFields, opts.next);
    if (missing.length)
      throw bad(
        `"${s.name}" durumunda şu alanlar boş bırakılamaz: ${missing.map((f) => FIELD_LABEL[f] || f).join(', ')}.`,
        409,
        'WORKFLOW_REQUIRED_FIELDS',
        { state: s.key, stateName: s.name, fields: missing, workflowKey: wf.key },
      );
  }
}

/**
 * Adim 10: belge yazma yollarinin kancasi (belge meta verisi ve dugum islemleri).
 * Saklanan durum yoksa sorgu YOK; belgeye uygulanan yasam dongusu yoksa bugunku gibi.
 */
export async function assertDocumentWorkflowAllowsEdit(db, pid, doc, req) {
  if (documentWorkflowApprovalStatus(doc) === 'Approved')
    throw bad('Belge onaylı. Düzenlemek için önce belgeyi yeniden açın.', 409, 'DOCUMENT_APPROVED', {
      documentId: doc.id,
    });
  if (!doc?.workflowState) return;
  const wfm = await getWorkflowModel(db, pid);
  const wf = wfm.workflowForDocument(doc.typeKey);
  if (!wf) return;
  const s = effectiveState(wf, {
    workflowState: doc.workflowState,
    approvalStatus: documentWorkflowApprovalStatus(doc),
  });
  if (stateBlocksEdit(s))
    throw bad(
      `Belge "${s.name}" durumunda; yapısı ve bilgileri düzenlenemez (önce durumunu değiştirin).`,
      409,
      'WORKFLOW_LOCKED',
      { state: s.key, stateName: s.name, workflowKey: wf.key },
    );
  await assertStateRole(req, s, 'document', wf);
}

/** Adim 10: belge tipine yasam dongusu uygulaniyor mu (PATCH status reddi icin). */
export async function documentHasWorkflow(db, pid, typeKey) {
  const wfm = await getWorkflowModel(db, pid);
  return Boolean(wfm.workflowForDocument(typeKey));
}

/**
 * PM kilit actiginda (onay -> Beklemede, ayni transaction): yasam dongusunun resetState'i
 * varsa ve oge onay durumundaydi ise saklanan durum resetState olur ve otomatik gecis kaydi
 * yazilir. Onay / oy davranisi DEGISMEZ.
 */
export async function applyApprovalResetTx(tx, pid, entityType, row, { actor, actorName, reason } = {}) {
  const wfm = await getWorkflowModel(tx, pid);
  const wf = wfm.workflowFor(row.type);
  if (!wf?.resetState) return null;
  const before = effectiveState(wf, row);
  if (!before?.approval && !before?.requiresApproval) return null;
  await modelOf(tx, entityType).updateMany({ where: { id: row.id }, data: { workflowState: wf.resetState } });
  return tx.workflowTransition.create({
    data: {
      projectId: pid,
      entityType,
      entityId: row.id,
      itemCode: row.text_id || '',
      itemVersion: row.version,
      workflowKey: wf.key,
      transitionKey: RESET_TRANSITION_KEY,
      fromState: before.key,
      toState: wf.resetState,
      automatic: true,
      reason: reason || null,
      actorId: actor ?? null,
      actorName: actorName ?? null,
      clearanceLevel: row.clearanceLevel ?? 1,
    },
  });
}

// ---------------------------------------------------------------------------
//  Gecis
// ---------------------------------------------------------------------------
async function roleKeyOf(req) {
  try {
    return (await resolveRequestRole(prisma, req)).key ?? null;
  } catch {
    return null;
  }
}

/** Bir gecisin bu kullanici icin engelleri (kosullar dahil). */
async function blockersFor(req, pid, entityType, row, t, wf, { roleKey, canWrite, lock, checkDocumentConditions }) {
  const blockers = [];
  if (!canWrite) blockers.push({ code: 'PERMISSION_DENIED', message: 'Bu öğeyi değiştirme yetkiniz yok.' });
  if (t.roles.length && !t.roles.includes(roleKey))
    blockers.push({
      code: 'WORKFLOW_ROLE',
      roles: t.roles,
      message: `Bu geçişi yalnız şu roller yapabilir: ${t.roles.join(', ')}.`,
    });
  if (lock && lock.userId !== req.auth.userId)
    blockers.push({ code: 'ITEM_LOCKED', holder: lock, message: `Öğe "${lock.name}" tarafından düzenleniyor.` });
  const conditions = activeWorkflowConditions(wf, t);
  const unmet = checkDocumentConditions
    ? await checkDocumentConditions(conditions)
    : await evaluateConditions(prisma, pid, entityType, row, conditions);
  for (const u of unmet) blockers.push({ code: 'WORKFLOW_CONDITIONS', ...u });
  return blockers;
}

const lockView = (l) =>
  l ? { userId: l.userId, name: l.userName, since: l.acquiredAt, expiresAt: l.expiresAt } : null;

async function itemWorkflowView(req, pid, entityType, id) {
  const row = await loadRow(prisma, pid, entityType, id);
  const component = componentOf(entityType, row);
  await assertPerm(req, readPermOf(entityType), component, 'Bu öğeyi okuma yetkiniz yok.');
  const wfm = await getWorkflowModel(prisma, pid);
  const wf = workflowOfRow(wfm, entityType, row);
  if (!wf && entityType === 'document')
    return {
      entityType,
      entityId: row.id,
      code: row.text_id,
      version: 0,
      workflow: null,
      state: null,
      storedState: row.workflowState ?? null,
      status: row.status,
      approvalStatus: row.approvalStatus,
      locked: row.locked,
      editBlocked: row.locked,
      transitions: [],
    };
  const cur = effectiveState(wf, row);
  const available = transitionsFrom(wf, cur.key);
  const ctx = {
    roleKey: await roleKeyOf(req),
    canWrite: await hasPerm(req, writePermOf(entityType), component),
    lock: entityType === 'document' ? null : lockView(await liveLock(prisma, entityType, row.id)),
  };
  if (entityType === 'document' && available.some((t) => activeWorkflowConditions(wf, t).length)) {
    const { documentTransitionReadChecks } = await import('./docInsights.js');
    ctx.checkDocumentConditions = await documentTransitionReadChecks(req, row);
  }
  const transitions = [];
  for (const t of available) {
    const blockers = await blockersFor(req, pid, entityType, row, t, wf, ctx);
    transitions.push({
      key: t.key,
      name: t.name,
      nameEn: t.nameEn,
      to: t.to,
      toState: stateView(stateOf(wf, t.to)),
      requiresReason: t.requiresReason,
      requiresSignature: t.requiresSignature,
      signatureMeaning: t.signatureMeaning,
      roles: t.roles,
      conditions: activeWorkflowConditions(wf, t),
      allowed: blockers.length === 0,
      blockers,
    });
  }
  const roleBlocked = cur.editRoles?.length ? !cur.editRoles.includes(ctx.roleKey) : false;
  return {
    entityType,
    entityId: row.id,
    code: row.text_id,
    version: row.version,
    workflow: { key: wf.key, name: wf.name, isBuiltin: wfm.isBuiltin, version: wfm.version },
    state: stateView(cur),
    storedState: row.workflowState ?? null,
    ...(entityType === 'document' ? { status: row.status } : {}),
    approvalStatus: row.approvalStatus,
    locked: row.locked,
    editBlocked: stateBlocksEdit(cur) || row.locked || roleBlocked,
    transitions,
  };
}

/** Gecisi govdeden cozer (izin, tanim, rol). Hata firlatir; transaction disi. */
async function resolveTransition(req, pid, entityType, row0, wfm0, body, roleKey) {
  const component = componentOf(entityType, row0);
  await assertPerm(req, readPermOf(entityType), component, 'Bu öğeyi okuma yetkiniz yok.');
  await assertPerm(req, writePermOf(entityType), component, 'Bu öğeyi değiştirme yetkiniz yok.');
  const wf0 = requireWorkflow(workflowOfRow(wfm0, entityType, row0), entityType);
  const from0 = effectiveState(wf0, row0);
  const wanted = typeof body.transition === 'string' ? body.transition : null;
  const to = typeof body.to === 'string' ? body.to : null;
  if (!wanted && !to) throw bad('transition ya da to zorunlu.', 400, 'INVALID_FIELD');
  const candidates = transitionsFrom(wf0, from0.key);
  const t = wanted ? candidates.find((x) => x.key === wanted) : candidates.find((x) => x.to === to);
  if (!t) {
    const target = stateOf(wf0, wanted ? null : to);
    if (target?.approval)
      throw bad(
        'Onay durumuna elle geçilemez; öğe oraya yalnız oy birliğiyle geçer.',
        400,
        'WORKFLOW_AUTOMATIC_STATE',
        { state: target.key },
      );
    throw bad(`"${from0.name}" durumundan bu geçiş tanımlı değil.`, 400, 'WORKFLOW_TRANSITION_UNDEFINED', {
      from: from0.key,
      transition: wanted,
      to,
      available: candidates.map((x) => x.key),
    });
  }
  if (t.roles.length && !t.roles.includes(roleKey))
    throw bad(`Bu geçişi yalnız şu roller yapabilir: ${t.roles.join(', ')}.`, 403, 'WORKFLOW_ROLE', {
      roles: t.roles,
      roleKey,
    });
  return { wf0, from0, t };
}

/**
 * Tek ogenin gecisi (cagiranin transaction'inda, proje kilidi altinda). Durum, kilit,
 * surum ve kosullar burada yeniden dogrulanir; engel varsa HICBIR SEY yazilmadan hata
 * firlatilir (toplu geciste satir "engellendi" olarak raporlanir).
 */
async function transitionTx(tx, req, pid, entityType, { row0, wf0, from0, t }, ctx) {
  const { actor, actorName, reason, signedAt, expectedVersion, quietFor = null } = ctx;
  await tx.$queryRawUnsafe(
    `SELECT id FROM "${TABLE[entityType]}" WHERE id = $1 AND "projectId" = $2 FOR UPDATE`,
    row0.id,
    pid,
  );
  const cur = await loadRow(tx, pid, entityType, row0.id);
  const wfm = await getWorkflowModel(tx, pid);
  const wf = workflowOfRow(wfm, entityType, cur);
  const from = wf ? effectiveState(wf, cur) : null;
  if (!wf || wf.key !== wf0.key || from.key !== from0.key)
    throw bad('Öğenin durumu bu arada değişti; yenileyin.', 409, 'WORKFLOW_STATE_CHANGED', {
      state: from?.key ?? null,
    });
  const tt = wf.transitions.find((x) => x.key === t.key && x.from.includes(from.key));
  if (!tt) throw bad('Geçiş tanımı bu arada değişti; yenileyin.', 409, 'WORKFLOW_STATE_CHANGED');
  if (entityType !== 'document') await assertEditable(tx, entityType, cur.id, req.auth.userId);
  if (entityType !== 'document' && expectedVersion !== undefined && expectedVersion !== cur.version)
    throw Object.assign(bad('Kayıt başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
      currentVersion: cur.version,
    });
  const unmet = await evaluateConditions(tx, pid, entityType, cur, conditionsOf(wf, tt));
  if (unmet.length)
    throw bad('Geçiş koşulları sağlanmıyor.', 409, 'WORKFLOW_CONDITIONS', { unmet, transition: tt.key });
  const toState = stateOf(wf, tt.to);
  // Tur 3 (3): maddeli belge "onaylandi" kategorisine yalniz onay turu tamamlandiktan sonra gecer.
  if (
    entityType === 'document' &&
    DOCUMENT_STATUS_OF_CATEGORY[toState.category] === 'approved' &&
    cur.status !== 'approved' &&
    !cur.approvalCompletedAt
  ) {
    const [{ n }] = await tx.$queryRaw`
      SELECT COUNT(*)::int AS n FROM "DocumentNode" WHERE "documentId" = ${cur.id} AND kind IN ('requirement', 'testItem')`;
    if (n)
      throw bad(
        'Belge onayı yalnız onay turuyla tamamlanır (Onaya gönder → onaylayanların kararı).',
        409,
        'APPROVAL_VIA_ROUND',
        { documentId: cur.id },
      );
  }
  if (entityType === 'document') {
    // Belge: eski `status` alani kategoriden aynalanir (rozet ve listeler bugunku gibi okur).
    await tx.document.update({
      where: { id: cur.id },
      data: { workflowState: tt.to, status: DOCUMENT_STATUS_OF_CATEGORY[toState.category] || cur.status },
    });
  } else {
    const n = await modelOf(tx, entityType).updateMany({
      where: { id: cur.id, version: cur.version },
      data: { workflowState: tt.to },
    });
    if (n.count !== 1)
      throw Object.assign(bad('Kayıt başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
        currentVersion: cur.version,
      });
  }
  const rec = await tx.workflowTransition.create({
    data: {
      projectId: pid,
      entityType,
      entityId: cur.id,
      itemCode: cur.text_id || '',
      itemVersion: cur.version ?? 0,
      workflowKey: wf.key,
      transitionKey: tt.key,
      fromState: from.key,
      toState: tt.to,
      reason,
      actorId: actor,
      actorName,
      signed: Boolean(signedAt),
      signatureMeaning: signedAt ? tt.signatureMeaning : null,
      signedAt,
      clearanceLevel: cur.clearanceLevel ?? 1,
    },
  });
  await audit(tx, pid, {
    action: 'WORKFLOW_TRANSITION',
    entityType: entityType === 'document' ? 'spec-document' : entityType,
    entityId: cur.id,
    textId: cur.text_id,
    actor,
    field: 'workflowState',
    oldValue: from.key,
    newValue: tt.to,
    clearanceLevel: cur.clearanceLevel ?? 1,
    ...(reason ? { reason } : {}),
    message: `${LABEL[entityType]} ${cur.text_id}: ${from.name} → ${toState.name} (${tt.name})${
      signedAt ? ' (elektronik imzalı)' : ''
    }.`,
  });
  const item = itemOf(entityType, cur);
  const owners =
    entityType === 'document'
      ? cur.ownerId
        ? [cur.ownerId]
        : cur.createdBy
          ? [cur.createdBy]
          : []
      : await itemOwners(tx, pid, { ...item, row: cur });
  await notify(tx, {
    projectId: pid,
    type: 'workflow_transition',
    // quietFor: ayni islem icinde zaten bildirim alacak kisiler (belge onaya gonderme).
    recipients: quietFor ? owners.filter((id) => !quietFor.has(id)) : owners,
    actorId: actor,
    actorName,
    item: entityType === 'document' ? undefined : item,
    clearanceLevel: cur.clearanceLevel ?? 1,
    title: `${cur.text_id}: ${from.name} → ${toState.name}`,
    body: item.title,
    mailLine: `${cur.text_id} öğesinin durumu ${toState.name} oldu (${actorName}).`,
    target:
      entityType === 'document'
        ? { page: 'document', projectId: pid, documentId: cur.id }
        : { page: 'item', projectId: pid, entityType, entityId: cur.id },
    groupKey: `workflow:${entityType}:${cur.id}`,
  });
  return { rec, from, toState, wf, version: cur.version, code: cur.text_id };
}

/** Gecis gerekcesi ve imzasi (transaction disi; toplu geciste bir kez). */
async function gateReasonAndSignature(req, pid, t, body) {
  const actor = actorOf(req);
  const reason = t.requiresReason
    ? reasonOf(req, 'Geçiş gerekçesi')
    : typeof body.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 2000)
      : null;
  let signedAt = null;
  if (t.requiresSignature) {
    await verifySignature(prisma, {
      userId: actor,
      password: body.password,
      pid,
      getDirectory: () => ldapSettings.current(),
    });
    signedAt = new Date();
  }
  return { reason, signedAt };
}

/**
 * Gecisi uygular. Onay kontrolleri transaction disinda (izin, rol, gerekce, imza);
 * durum, kilit, surum ve kosullar transaction icinde yeniden dogrulanir.
 * `after(tx)`: gecisle ayni transaction'da yazilacak ek kayitlar (onaya gonderme bildirimi).
 */
export async function performTransition(req, pid, entityType, id, body = {}, { after } = {}) {
  assertEntityType(entityType);
  const actor = actorOf(req);
  const row0 = await loadRow(prisma, pid, entityType, id);
  const wfm0 = await getWorkflowModel(prisma, pid);
  const roleKey = await roleKeyOf(req);
  const plan = await resolveTransition(req, pid, entityType, row0, wfm0, body, roleKey);
  const { reason, signedAt } = await gateReasonAndSignature(req, pid, plan.t, body);
  const expectedVersion = Number.isInteger(body.expectedVersion) ? body.expectedVersion : undefined;
  const actorName = await authorNameOf(req);
  const out = await projectTx(pid, async (tx) => {
    const result = await transitionTx(
      tx,
      req,
      pid,
      entityType,
      { row0, ...plan },
      { actor, actorName, reason, signedAt, expectedVersion },
    );
    if (after) await after(tx);
    return result;
  });
  return {
    ok: true,
    entityType,
    entityId: row0.id,
    transitionId: out.rec.id,
    transition: plan.t.key,
    from: stateView(out.from),
    to: stateView(out.toState),
    workflowKey: out.wf.key,
    version: out.version,
    signed: Boolean(signedAt),
  };
}

/**
 * Belge onaya gonderme: cozulmus gecisleri CAGIRANIN transaction'inda uygular. Izin, rol,
 * gerekce ve imza once (hicbir sey yazilmadan) denetlenir; engelli satir `skipped` olur.
 * @param {Array<{entityType:string, id:string, transition:string}>} requests
 * @returns {Promise<{ skipped: Array<object>, apply: (tx, opts) => Promise<number> }>}
 */
export async function prepareTransitions(req, pid, requests, body = {}) {
  const wfm = await getWorkflowModel(prisma, pid);
  const roleKey = await roleKeyOf(req);
  const actorName = await authorNameOf(req);
  const actor = actorOf(req);
  const skipped = [];
  const plans = [];
  const block = (item, code, error) => {
    if (!error?.status || error.status >= 500) throw error;
    skipped.push({ ...item, code, error: errorView(error) });
  };
  for (const item of requests) {
    let row0 = null;
    try {
      row0 = await loadRow(prisma, pid, item.entityType, item.id);
      const plan = await resolveTransition(
        req,
        pid,
        item.entityType,
        row0,
        wfm,
        { ...body, transition: item.transition },
        roleKey,
      );
      plans.push({ item, row0, plan });
    } catch (e) {
      block(item, row0?.text_id ?? null, e);
    }
  }
  const gate = plans.length
    ? await gateReasonAndSignature(
        req,
        pid,
        {
          requiresReason: plans.some((p) => p.plan.t.requiresReason),
          requiresSignature: plans.some((p) => p.plan.t.requiresSignature),
        },
        body,
      )
    : { reason: null, signedAt: null };
  return {
    skipped,
    async apply(tx, { quietFor = null } = {}) {
      let applied = 0;
      for (const { item, row0, plan } of plans) {
        try {
          await transitionTx(
            tx,
            req,
            pid,
            item.entityType,
            { row0, ...plan },
            {
              actor,
              actorName,
              reason: gate.reason,
              signedAt: plan.t.requiresSignature ? gate.signedAt : null,
              quietFor,
            },
          );
          applied += 1;
        } catch (e) {
          block(item, row0.text_id, e);
        }
      }
      return applied;
    },
  };
}

const errorView = (e) => {
  const view = { code: typeof e?.code === 'string' ? e.code : 'ERROR', message: e?.message || 'Hata.' };
  if (e?.currentVersion !== undefined) view.currentVersion = e.currentVersion;
  if (e?.holder) view.holder = e.holder;
  if (e?.extra && typeof e.extra === 'object') Object.assign(view, e.extra);
  return view;
};

/**
 * Adim 10: toplu gecis. Tum uygun satirlar TEK transaction'da (proje kilidi) yazilir; her
 * satirin engeli (izin, rol, tanimsiz gecis, kilit, surum, kosul) once denetlenir ve o satir
 * icin HICBIR SEY yazilmaz — engelli satir raporlanir, asla zorlanmaz. `abortOnError: true`
 * ile tek engel tum islemi geri alir (409 BULK_TRANSITION_BLOCKED, satir sonuclariyla).
 * Gerekce / imza bir kez istenir (cozulen gecislerden biri gerektiriyorsa).
 */
export async function performBulkTransition(req, pid, body = {}) {
  const entityType = String(body.entityType || '');
  assertEntityType(entityType);
  const list = Array.isArray(body.items)
    ? body.items.map((x) => ({ id: String(x?.id ?? ''), expectedVersion: x?.expectedVersion }))
    : Array.isArray(body.ids)
      ? body.ids.map((id) => ({ id: String(id) }))
      : null;
  if (!list || !list.length) throw bad('ids ya da items zorunlu.', 400, 'INVALID_FIELD');
  if (list.length > BULK_TRANSITION_MAX)
    throw bad(`Tek istekte en fazla ${BULK_TRANSITION_MAX} öğe.`, 400, 'TOO_MANY_ITEMS', { max: BULK_TRANSITION_MAX });
  const seen = new Set();
  const rows = list.filter((x) => x.id && !seen.has(x.id) && seen.add(x.id));
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  const roleKey = await roleKeyOf(req);
  const wfm0 = await getWorkflowModel(prisma, pid);
  const results = new Map();
  const plans = [];
  for (const it of rows) {
    try {
      const row0 = await loadRow(prisma, pid, entityType, it.id);
      const plan = await resolveTransition(req, pid, entityType, row0, wfm0, body, roleKey);
      plans.push({ it, row0, plan });
    } catch (e) {
      if (!e?.status || e.status >= 500) throw e;
      results.set(it.id, { id: it.id, ok: false, error: errorView(e) });
    }
  }
  let gate = { reason: null, signedAt: null };
  if (plans.length) {
    const needReason = plans.some((p) => p.plan.t.requiresReason);
    const needSig = plans.some((p) => p.plan.t.requiresSignature);
    gate = await gateReasonAndSignature(req, pid, { requiresReason: needReason, requiresSignature: needSig }, body);
  }
  const abortOnError = body.abortOnError === true;
  if (abortOnError && results.size)
    throw bad('Toplu geçiş durduruldu: bazı öğeler engelli.', 409, 'BULK_TRANSITION_BLOCKED', {
      results: rows.map((x) => results.get(x.id) || { id: x.id, ok: null }),
    });
  const batchId = randomUUID();
  await bulkBatchStore.run({ batchId }, () =>
    projectTx(pid, async (tx) => {
      for (const { it, row0, plan } of plans) {
        try {
          const ev = Number.isInteger(it.expectedVersion) ? it.expectedVersion : undefined;
          const out = await transitionTx(
            tx,
            req,
            pid,
            entityType,
            { row0, ...plan },
            {
              actor,
              actorName,
              reason: gate.reason,
              signedAt: plan.t.requiresSignature ? gate.signedAt : null,
              expectedVersion: ev,
            },
          );
          results.set(it.id, {
            id: it.id,
            code: out.code,
            ok: true,
            transition: plan.t.key,
            transitionId: out.rec.id,
            from: out.from.key,
            to: out.toState.key,
          });
        } catch (e) {
          if (!e?.status || e.status >= 500) throw e;
          results.set(it.id, { id: it.id, code: row0.text_id, ok: false, error: errorView(e) });
        }
      }
      const blocked = [...results.values()].filter((r) => !r.ok);
      if (abortOnError && blocked.length)
        throw bad('Toplu geçiş durduruldu: bazı öğeler engelli.', 409, 'BULK_TRANSITION_BLOCKED', {
          results: rows.map((x) => results.get(x.id)),
        });
      const applied = [...results.values()].filter((r) => r.ok).length;
      if (applied)
        await audit(tx, pid, {
          action: 'WORKFLOW_BULK_TRANSITION',
          entityType: entityType === 'document' ? 'spec-document' : entityType,
          entityId: batchId,
          actor,
          newValue: auditValue({
            applied,
            blocked: blocked.length,
            transition: body.transition ?? null,
            to: body.to ?? null,
          }),
          ...(gate.reason ? { reason: gate.reason } : {}),
          message: `Toplu yaşam döngüsü geçişi: ${applied} öğe geçti, ${blocked.length} öğe engelli.`,
        });
    }),
  );
  const out = rows.map((x) => results.get(x.id));
  return {
    ok: true,
    batchId,
    applied: out.filter((r) => r.ok).length,
    blocked: out.filter((r) => !r.ok).length,
    signed: Boolean(gate.signedAt),
    results: out,
  };
}

// ---------------------------------------------------------------------------
//  Adim 10: disa aktarimlarda durum sutunu
// ---------------------------------------------------------------------------
/** Projede yasam dongusu kullaniliyor mu (satir var ya da herhangi bir ogede saklanan durum). */
export async function lifecycleInUse(db, pid, reader = null) {
  const p = await db.project.findUnique({ where: { id: pid }, select: { workflowVersion: true } });
  if (p?.workflowVersion) return true;
  const level = currentClearance() ?? 5;
  const [r] = await db.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "Requirement" WHERE "projectId" = ${pid} AND "workflowState" IS NOT NULL
      AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level}
      ${reader ? Prisma.sql`AND type = ANY(${reader.reqTypes}::text[])` : Prisma.empty})
        OR EXISTS (SELECT 1 FROM "TestCase" WHERE "projectId" = ${pid} AND "workflowState" IS NOT NULL
      AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level}
      ${reader ? Prisma.sql`AND type = ANY(${reader.testTypes}::text[])` : Prisma.empty}) AS used`;
  return Boolean(r?.used);
}

/** Satirlarin etkin durum adi/anahtari: Map(id -> { key, name, nameEn }). rows: { id, type, workflowState, approvalStatus } */
export async function effectiveStateMap(db, pid, entityType, rows) {
  const wfm = await getWorkflowModel(db, pid);
  const out = new Map();
  for (const r0 of rows) {
    const wf = wfm.workflowFor(r0.type);
    if (!wf) continue;
    const s = effectiveState(wf, r0);
    out.set(r0.id, { key: s.key, name: s.name, nameEn: s.nameEn });
  }
  return out;
}

// ---------------------------------------------------------------------------
//  Tanim yonetimi
// ---------------------------------------------------------------------------
/** Saklanan durumlarin tip x durum dagilimi (sayim; icerik yok, cop kutusu haric). */
async function storedStateCounts(db, pid, reader = null) {
  const level = currentClearance() ?? 5;
  const reqRead = reader
    ? Prisma.sql`AND "clearanceLevel" <= ${level} AND type = ANY(${allowedTypes(reader, 'read', 'requirement')}::text[])`
    : Prisma.empty;
  const testRead = reader
    ? Prisma.sql`AND "clearanceLevel" <= ${level} AND type = ANY(${allowedTypes(reader, 'read', 'testcase')}::text[])`
    : Prisma.empty;
  const docRead = reader
    ? Prisma.sql`AND "clearanceLevel" <= ${level} AND ${Boolean(reader?.read?.enabled)}`
    : Prisma.empty;
  const rows = await db.$queryRaw`
    SELECT 'requirement' AS "entityType", type, "workflowState" AS state, COUNT(*)::int AS n FROM "Requirement"
     WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "workflowState" IS NOT NULL ${reqRead} GROUP BY type, "workflowState"
    UNION ALL
    SELECT 'testcase', type, "workflowState", COUNT(*)::int FROM "TestCase"
     WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "workflowState" IS NOT NULL ${testRead} GROUP BY type, "workflowState"
    UNION ALL
    SELECT 'document', "typeKey", "workflowState", COUNT(*)::int FROM "Document"
     WHERE "projectId" = ${pid} AND "workflowState" IS NOT NULL ${docRead} GROUP BY "typeKey", "workflowState"`;
  return rows;
}

/** Sayim satirinin yasam dongusu (belge satiri belge tipine gore). */
const wfOfCount = (model, c) =>
  c.entityType === 'document' ? model.workflowForDocument(c.type) : model.workflowFor(c.type);

/** Modelin her yasam dongusu icin saklanan durum sayilari. */
function usageOf(wfm, counts) {
  const usage = new Map(wfm.workflows.map((w) => [w.key, {}]));
  const invalid = [];
  for (const c of counts) {
    const wf = wfOfCount(wfm, c);
    if (!wf || !stateOf(wf, c.state)) {
      invalid.push({
        entityType: c.entityType,
        type: c.type,
        state: c.state,
        count: c.n,
        workflowKey: wf?.key ?? null,
      });
      continue;
    }
    const u = usage.get(wf.key);
    u[c.state] = (u[c.state] || 0) + c.n;
  }
  return { usage, invalid };
}

const workflowView = (w, usage) => ({
  key: w.key,
  name: w.name,
  description: w.description,
  appliesTo: w.appliesTo,
  isDefault: w.isDefault,
  isActive: w.isActive,
  states: w.states,
  transitions: w.transitions,
  resetState: w.resetState,
  automations: w.automations || [],
  version: w.version ?? 0,
  updatedAt: w.updatedAt ?? null,
  updatedBy: w.updatedBy ?? null,
  storedStateCounts: usage?.get(w.key) || {},
});

/**
 * Tanim degisikligi: proje kilidi altinda, gerekirse yerlesigi satira donusturur, fn'i
 * calistirir, Project.workflowVersion'i artirir ve denetim satirlarini yazar.
 * fn(tx, { rows, model }) -> { audit: [entry], result }
 */
async function mutateWorkflows(req, fn) {
  const pid = req.params.pid;
  const actor = actorOf(req);
  return projectTx(pid, async (tx) => {
    let rows = await tx.workflow.findMany({ where: { projectId: pid } });
    const project = await tx.project.findUnique({ where: { id: pid }, select: { profile: true } });
    const entries = [];
    if (!rows.length) {
      for (const w of builtinWorkflowsFor(project.profile))
        await tx.workflow.create({
          data: {
            projectId: pid,
            key: w.key,
            name: w.name,
            description: w.description,
            appliesTo: w.appliesTo,
            isDefault: w.isDefault,
            isActive: w.isActive,
            states: w.states,
            transitions: w.transitions,
            resetState: w.resetState,
            automations: w.automations || [],
            createdBy: actor,
            updatedBy: actor,
          },
        });
      rows = await tx.workflow.findMany({ where: { projectId: pid } });
      entries.push({
        action: 'WORKFLOW_MATERIALIZE',
        entityType: 'workflow',
        entityId: pid,
        newValue: auditValue({ profile: project.profile, workflows: rows.map((r) => r.key) }),
        message: `Yaşam döngüsü: kurum profilinin (${project.profile}) yerleşik tanımı projeye alındı.`,
      });
    }
    const model = await getWorkflowModel(tx, pid);
    const out = await fn(tx, { rows, model });
    const p = await tx.project.update({
      where: { id: pid },
      data: { workflowVersion: { increment: 1 } },
      select: { workflowVersion: true },
    });
    for (const e of [...entries, ...(out.audit || [])]) await audit(tx, pid, { actor, ...e });
    return { ...out, version: p.workflowVersion };
  });
}

const rowData = (w, actor) => ({
  name: w.name,
  description: w.description,
  appliesTo: w.appliesTo,
  isDefault: w.isDefault,
  isActive: w.isActive,
  states: w.states,
  transitions: w.transitions,
  resetState: w.resetState,
  automations: w.automations || [],
  updatedBy: actor,
});

/** Tip baska bir (varsayilan olmayan, etkin) yasam dongusunde mi? */
function assertTypesFree(model, wf) {
  if (wf.isDefault || !wf.isActive) return;
  for (const t of wf.appliesTo) {
    const other = model.workflows.find(
      (w) => w.key !== wf.key && w.isActive && !w.isDefault && w.appliesTo.includes(t),
    );
    if (other)
      throw bad(`"${t}" tipi zaten "${other.name}" yaşam döngüsünde.`, 409, 'WORKFLOW_TYPE_TAKEN', {
        type: t,
        workflowKey: other.key,
      });
  }
}

export function workflowRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/workflows',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const wfm = await getWorkflowModel(prisma, pid);
      const { usage, invalid } = usageOf(wfm, await storedStateCounts(prisma, pid, await userPermissions(prisma, req)));
      res.set('Cache-Control', 'no-store').json({
        version: wfm.version,
        isBuiltin: wfm.isBuiltin,
        profile: wfm.profile,
        defaultWorkflow: wfm.defaultWorkflow?.key ?? null,
        workflows: wfm.workflows.map((w) => workflowView(w, usage)),
        invalidStoredStates: invalid,
        catalog: {
          categories: STATE_CATEGORIES,
          conditionKinds: CONDITION_KINDS,
          entityTypes: WORKFLOW_ENTITY_TYPES,
          automationEvents: AUTOMATION_EVENTS,
          requiredFieldKeys: REQUIRED_FIELD_KEYS,
        },
      });
    }),
  );

  r.get(
    '/workflows/check',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const wfm = await getWorkflowModel(prisma, pid);
      const { invalid } = usageOf(wfm, await storedStateCounts(prisma, pid, await userPermissions(prisma, req)));
      res.json({ ok: invalid.length === 0, invalidStoredStates: invalid, version: wfm.version });
    }),
  );

  r.post(
    '/workflows/validate',
    wrap(async (req, res) => {
      try {
        const w = normalizeWorkflow(req.body?.workflow ?? req.body, { typeKeys: itemTypeKeys() });
        res.json({ ok: true, workflow: w });
      } catch (e) {
        if (e.code !== 'INVALID_WORKFLOW') throw e;
        res.json({ ok: false, error: { code: e.code, message: e.message, ...(e.extra || {}) } });
      }
    }),
  );

  r.post(
    '/workflows',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const w = normalizeWorkflow({ ...(req.body || {}), isDefault: false }, { typeKeys: itemTypeKeys() });
      const actor = actorOf(req);
      const out = await mutateWorkflows(req, async (tx, { model }) => {
        if (model.workflows.some((x) => x.key === w.key))
          throw bad('Bu anahtarla bir yaşam döngüsü zaten var.', 409, 'WORKFLOW_EXISTS');
        assertTypesFree(model, w);
        await tx.workflow.create({
          data: { projectId: req.params.pid, key: w.key, ...rowData(w, actor), createdBy: actor },
        });
        return {
          audit: [
            {
              action: 'WORKFLOW_CREATE',
              entityType: 'workflow',
              entityId: w.key,
              newValue: auditValue({ key: w.key, appliesTo: w.appliesTo, states: w.states.map((s) => s.key) }),
              message: `Yaşam döngüsü eklendi: ${w.name} (${w.key}).`,
            },
          ],
        };
      });
      const wfm = await getWorkflowModel(prisma, req.params.pid);
      res
        .status(201)
        .json({ version: out.version, workflow: workflowView(wfm.workflows.find((x) => x.key === w.key)) });
    }),
  );

  r.put(
    '/workflows/:key',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const pid = req.params.pid;
      const b = req.body || {};
      const actor = actorOf(req);
      const force = b.force === true;
      const reason = force ? reasonOf(req) : typeof b.reason === 'string' ? b.reason.trim().slice(0, 2000) : null;
      const out = await mutateWorkflows(req, async (tx, { rows, model }) => {
        const row = rows.find((x) => x.key === req.params.key);
        if (!row) throw bad('Yaşam döngüsü bulunamadı.', 404, 'WORKFLOW_NOT_FOUND');
        if (b.expectedVersion !== undefined && b.expectedVersion !== row.version)
          throw Object.assign(bad('Yaşam döngüsü başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
            currentVersion: row.version,
          });
        const old = model.workflows.find((x) => x.key === row.key);
        const next = normalizeWorkflow(
          {
            ...old,
            ...Object.fromEntries(
              [
                'name',
                'description',
                'appliesTo',
                'isDefault',
                'isActive',
                'states',
                'transitions',
                'resetState',
                'automations',
              ]
                .filter((k) => b[k] !== undefined)
                .map((k) => [k, b[k]]),
            ),
            key: row.key,
          },
          { typeKeys: itemTypeKeys() },
        );
        if (old.isDefault && !next.isDefault)
          throw bad(
            'Varsayılan yaşam döngüsü kaldırılamaz; başka birini varsayılan yapın.',
            409,
            'WORKFLOW_DEFAULT_REQUIRED',
          );
        if (next.isDefault && !next.isActive)
          throw bad('Varsayılan yaşam döngüsü pasif olamaz.', 409, 'WORKFLOW_DEFAULT_REQUIRED');
        assertTypesFree(model, next);
        // Kullanimdaki durumlar: kaldirilan ya da (tip degisimiyle) bu yasam dongusunden cikan.
        const after = buildWorkflowModel({
          workflows: model.workflows.map((x) =>
            x.key === next.key ? next : next.isDefault ? { ...x, isDefault: false } : x,
          ),
        });
        const counts = await storedStateCounts(tx, pid);
        const lost = [];
        for (const c of counts) {
          const beforeWf = wfOfCount(model, c);
          const afterWf = wfOfCount(after, c);
          if (beforeWf?.key !== next.key && afterWf?.key !== next.key) continue;
          if (!afterWf || !stateOf(afterWf, c.state))
            lost.push({ entityType: c.entityType, type: c.type, state: c.state, count: c.n });
        }
        if (lost.length && !force)
          throw bad(
            'Kaldırılan durumlarda öğe var; force ve gerekçe ile onaylayın (öğeler silinmez, etkin durumları hesaplanır).',
            409,
            'WORKFLOW_STATE_IN_USE',
            { inUse: lost },
          );
        if (next.isDefault && !old.isDefault)
          await tx.workflow.updateMany({ where: { projectId: pid, isDefault: true }, data: { isDefault: false } });
        await tx.workflow.update({
          where: { id: row.id },
          data: { ...rowData(next, actor), version: { increment: 1 } },
        });
        return {
          lost,
          audit: [
            {
              action: 'WORKFLOW_UPDATE',
              entityType: 'workflow',
              entityId: row.key,
              oldValue: auditValue({
                states: old.states.map((s) => s.key),
                transitions: old.transitions.map((t) => t.key),
                appliesTo: old.appliesTo,
              }),
              newValue: auditValue({
                states: next.states.map((s) => s.key),
                transitions: next.transitions.map((t) => t.key),
                appliesTo: next.appliesTo,
                lost,
              }),
              ...(reason ? { reason } : {}),
              message: `Yaşam döngüsü güncellendi: ${next.name} (${row.key})${lost.length ? `; ${lost.reduce((n, l) => n + l.count, 0)} öğenin saklanan durumu artık tanımsız` : ''}.`,
            },
          ],
        };
      });
      const wfm = await getWorkflowModel(prisma, pid);
      res.json({
        version: out.version,
        workflow: workflowView(wfm.workflows.find((x) => x.key === req.params.key)),
        orphanedStates: out.lost,
      });
    }),
  );

  r.delete(
    '/workflows/:key',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_data_model');
      const pid = req.params.pid;
      const reason = reasonOf(req);
      const out = await mutateWorkflows(req, async (tx, { rows, model }) => {
        const row = rows.find((x) => x.key === req.params.key);
        if (!row) throw bad('Yaşam döngüsü bulunamadı.', 404, 'WORKFLOW_NOT_FOUND');
        if (row.isDefault) throw bad('Varsayılan yaşam döngüsü silinemez.', 409, 'WORKFLOW_DEFAULT_REQUIRED');
        const wf = model.workflows.find((x) => x.key === row.key);
        const counts = (await storedStateCounts(tx, pid)).filter((c) => wfOfCount(model, c)?.key === wf.key);
        if (counts.length)
          throw bad(
            'Bu yaşam döngüsünde saklanan durumu olan öğeler var; silmek yerine pasifleştirin.',
            409,
            'WORKFLOW_IN_USE',
            { inUse: counts.map((c) => ({ entityType: c.entityType, type: c.type, state: c.state, count: c.n })) },
          );
        await tx.workflow.delete({ where: { id: row.id } });
        return {
          audit: [
            {
              action: 'WORKFLOW_DELETE',
              entityType: 'workflow',
              entityId: row.key,
              reason,
              message: `Yaşam döngüsü silindi: ${row.name} (${row.key}).`,
            },
          ],
        };
      });
      res.json({ ok: true, version: out.version });
    }),
  );

  // ---- Ogeler ---------------------------------------------------------------
  r.get(
    '/workflow/item-states',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const entityType = String(req.query.entityType || '');
      assertEntityType(entityType);
      const ids =
        typeof req.query.ids === 'string' && req.query.ids
          ? req.query.ids.split(',').filter(Boolean).slice(0, 5000)
          : null;
      const { permits } = await import('./permissions.js');
      const perms = await userPermissions(prisma, req);
      const wfm = await getWorkflowModel(prisma, pid);
      const data = [];
      if (entityType === 'document') {
        if (!permits(perms, 'read')) return res.set('Cache-Control', 'no-store').json({ version: wfm.version, data });
        const docs = await prisma.document.findMany({
          where: { projectId: pid, ...(ids ? { id: { in: ids } } : {}) },
          select: { id: true, typeKey: true, workflowState: true, status: true, approvalCompletedAt: true },
          take: 5000,
        });
        const roleKey = await roleKeyOf(req);
        for (const d of docs) {
          const wf = wfm.workflowForDocument(d.typeKey);
          if (!wf) continue;
          const row = docRow(d);
          const s = effectiveState(wf, row);
          data.push({
            id: d.id,
            workflowKey: wf.key,
            state: s.key,
            category: s.category,
            locksContent: row.locked || s.locksContent,
            storedState: d.workflowState ?? null,
            // assertDocumentWorkflowAllowsEdit ile ayni kural: bu kullanici belgeye yazamaz.
            editBlocked:
              row.locked ||
              Boolean(
                d.workflowState && (stateBlocksEdit(s) || (s.editRoles?.length && !s.editRoles.includes(roleKey))),
              ),
          });
        }
        return res.set('Cache-Control', 'no-store').json({ version: wfm.version, data });
      }
      const rows = await modelOf(prisma, entityType).findMany({
        where: { projectId: pid, ...(ids ? { id: { in: ids } } : {}) },
        select: { id: true, type: true, approvalStatus: true, workflowState: true },
        take: 20000,
      });
      for (const r0 of rows) {
        if (!permits(perms, 'read', componentKeyOf(entityType, r0.type))) continue;
        const wf = wfm.workflowFor(r0.type);
        const s = effectiveState(wf, r0);
        data.push({
          id: r0.id,
          workflowKey: wf.key,
          state: s.key,
          category: s.category,
          locksContent: s.locksContent,
          storedState: r0.workflowState ?? null,
        });
      }
      res.set('Cache-Control', 'no-store').json({ version: wfm.version, data });
    }),
  );

  r.post(
    '/workflow/bulk-transition',
    wrap(async (req, res) => {
      res.json(await performBulkTransition(req, req.params.pid, req.body || {}));
    }),
  );

  r.get(
    '/workflow/items/:entityType/:id',
    wrap(async (req, res) => {
      assertEntityType(req.params.entityType);
      res
        .set('Cache-Control', 'no-store')
        .json(await itemWorkflowView(req, req.params.pid, req.params.entityType, req.params.id));
    }),
  );

  r.get(
    '/workflow/items/:entityType/:id/history',
    wrap(async (req, res) => {
      const { pid, entityType, id } = req.params;
      assertEntityType(entityType);
      const row = await loadRow(prisma, pid, entityType, id);
      await assertPerm(req, readPermOf(entityType), componentOf(entityType, row), 'Bu öğeyi okuma yetkiniz yok.');
      const data = await prisma.workflowTransition.findMany({
        where: { projectId: pid, entityType, entityId: row.id },
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      res.set('Cache-Control', 'no-store').json({
        data: data.map((x) => ({
          id: x.id,
          transition: x.transitionKey,
          from: x.fromState,
          to: x.toState,
          automatic: x.automatic,
          reason: x.reason,
          actor: x.actorId ? { id: x.actorId, name: x.actorName } : null,
          signed: x.signed,
          signatureMeaning: x.signatureMeaning,
          signedAt: x.signedAt,
          itemVersion: x.itemVersion,
          workflowKey: x.workflowKey,
          createdAt: x.createdAt,
        })),
      });
    }),
  );

  r.post(
    '/workflow/items/:entityType/:id/transition',
    wrap(async (req, res) => {
      res.json(await performTransition(req, req.params.pid, req.params.entityType, req.params.id, req.body || {}));
    }),
  );

  return r;
}

// ---------------------------------------------------------------------------
//  Gorev kutusu (inbox.js): rolume kisitli bir gecisi bekleyen ogeler
// ---------------------------------------------------------------------------
/**
 * @param {Map<string,{roleKey,perms}>} projects kullanicinin projeleri
 * @returns {Promise<object[]>} satirlar (projectId, entityType, entityId, code, title, state, transitions[])
 */
export async function workflowWorkFor(db, projects, { scanMax = 2000 } = {}) {
  const out = [];
  const pids = [...projects.keys()];
  if (!pids.length) return out;
  const custom = await db.project.findMany({
    where: { id: { in: pids }, workflowVersion: { gt: 0 } },
    select: { id: true },
  });
  const { permits } = await import('./permissions.js');
  for (const { id: pid } of custom) {
    const p = projects.get(pid);
    if (!p?.roleKey) continue;
    const wfm = await getWorkflowModel(db, pid);
    const dm = await getModel(db, pid);
    for (const entityType of ITEM_ENTITY_TYPES) {
      // Rolume kisitli gecislerin cikis durumlari, yasam dongusune gore.
      const waiting = [];
      for (const wf of wfm.workflows.filter((w) => w.isActive)) {
        const states = new Set();
        for (const t of wf.transitions) if (t.roles.includes(p.roleKey)) for (const f of t.from) states.add(f);
        for (const s of [...states]) {
          const st = stateOf(wf, s);
          if (st?.approval) states.delete(s); // onay durumu turetilir; saklanan durumla aranmaz
        }
        if (states.size) waiting.push({ wf, states: [...states] });
      }
      if (!waiting.length) continue;
      const stateKeys = [...new Set(waiting.flatMap((w) => w.states))];
      const rows = await modelOf(db, entityType).findMany({
        where: { projectId: pid, workflowState: { in: stateKeys } },
        select: {
          id: true,
          type: true,
          text_id: true,
          title: true,
          approvalStatus: true,
          workflowState: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: 'asc' },
        take: scanMax,
      });
      for (const r0 of rows) {
        const component = componentKeyOf(entityType, r0.type, dm);
        if (!permits(p.perms, 'read', component) || !permits(p.perms, 'write', component)) continue;
        const wf = wfm.workflowFor(r0.type);
        if (!wf) continue;
        const s = effectiveState(wf, r0);
        const ts = transitionsFrom(wf, s.key).filter((t) => t.roles.includes(p.roleKey));
        if (!ts.length) continue;
        out.push({
          projectId: pid,
          entityType,
          entityId: r0.id,
          code: r0.text_id,
          title: r0.title || '',
          workflowKey: wf.key,
          state: s.key,
          stateName: s.name,
          transitions: ts.map((t) => ({ key: t.key, name: t.name, to: t.to })),
          updatedAt: r0.updatedAt,
          target: { page: 'item', projectId: pid, entityType, entityId: r0.id },
        });
      }
    }
  }
  return out;
}
