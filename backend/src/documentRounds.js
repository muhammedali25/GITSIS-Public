// ============================================================================
//  documentRounds.js — belge onayi (ANALIZ-2026-12-11/07-belge-onayi-tasarimi).
//
//  Onayin birimi BELGE. Bu modul:
//   - belge haklari (documentRights): sahip / proje yurutucusu / proje teknik
//     yurutucusu / Yonetici = belge yoneticisi; duzenleyen; onaylayan;
//   - katilimcilar (onaylayanlar + duzenleyenler), onay turlari, kararlar,
//     tamamlanma, geri cekme, yeniden bakma istegi;
//   - bekleyen degisiklikler (tasarim 5.1: yonetici disindakinin degisikligi
//     kabul / red bekler; DB tetikleyicisi yazar, bu modul karar verir);
//   - degisiklik izleme API'si (since=round|lastApproval|visit|baseline:<id>|<ISO>);
//   - Islerim satirlari ve belge haritasi rozeti.
//  Gecersizlenme TEK noktadadir: ldap-abac.sql gitsis_doc_track_* tetikleyicileri
//  (yazanin transaction'i). Bildirimler proje transaction'inin sonunda
//  (txHooks.finalizeProjectTx -> flushRoundInvalidationsTx).
// ============================================================================
import { documentExportHint } from './documentExportAccess.js';
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, authorNameOf, optString, reasonOf } from './chainCommon.js';
import { getApprovalPolicy, authorizeSignedAction } from './approvals.js';
import { notify } from './notifications.js';
import { currentClearance, setScopeValue, withAccessScope } from './access.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { isMeaningfulReason, scopeReason } from './reason.js';
import { allowedTypes, isProjectLead, userPermissions } from './permissions.js';
import { activeRoleMap, effectiveRoleKey } from './projectRoles.js';
import { currentModel } from './dataModel.js';
import { localMinute } from './localTime.js';
import { addTxFinalizer } from './txHooks.js';
import { wordDiff } from './wordDiff.js';
import { tadMarks, tadVisibleText } from './tadRich.js';
import { itemUpdater } from './itemUpdaters.js';
import { revertBodyFor } from './itemVersions.js';
import { dueView, deadlineOf } from './approvalDeadlines.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { APPROVAL_NOTE_MAX, isReviewState } from './approvalFlow.js';
import { loadWorkflowModel, effectiveState, transitionsFrom, stateOf } from './workflow.js';
import {
  assertLegacyDocumentAllowed,
  assertQdmsEdit,
  assertQdmsItemEdit,
  qdmsContentLocked,
  qdmsDisplayStatus,
  qdmsGuardOf,
  qdmsGuardsFor,
} from './qdmsGuard.js';

/** Belge yoneticisi rolleri (uyelik rolu ya da uye olmayan Yonetici'nin gozetim rolu). */
export const DOCUMENT_MANAGER_ROLES = Object.freeze(['pm', 'project_technical_lead', 'yonetici']);
const DECISIONS = ['approve', 'changes'];
const COMMENT_MAX = 2000;
const ldapSettings = createLdapSettingsService(prisma);
const elevated = (fn) => withAccessScope(5, fn);

const forbidden = () =>
  bad(
    'Dokümanın izinlerini ve onayını yalnız doküman sahibi, Proje Yürütücüsü, Teknik Yürütücü ve Yönetici yönetir.',
    403,
    'DOCUMENT_PERMISSIONS_FORBIDDEN',
  );

export const isDocumentCompleted = (doc) => Boolean(doc && (doc.status === 'approved' || doc.approvalCompletedAt));

// ---------------------------------------------------------------------------
//  Haklar
// ---------------------------------------------------------------------------

/** Oturum kullanicisi bu belgenin yoneticisi mi (sahip, PY, PTY, Yonetici). */
export function isDocumentManager(req, doc) {
  const uid = req?.auth?.userId;
  if (!uid || !doc) return false;
  if (doc.ownerId && doc.ownerId === uid) return true;
  // Sistem admin'i de belge yoneticisidir; ancak proje guard'i (auth.js AUTH-31) admin'i proje
  // uclarina hic almaz: bu kosul bugun yalniz proje disi cagrilarda etkilidir.
  if (req?.auth?.roleKey === 'admin') return true;
  return DOCUMENT_MANAGER_ROLES.includes(req?.projectAccess?.roleKey);
}

// Belge özelliklerindeki devir, genel katılımcı yönetiminden daha dar kapsamlıdır.
export function canTransferOwnership(req, doc, process = doc.qdmsProcess) {
  const actor = req?.auth?.userId;
  if (!actor || isDocumentCompleted(doc)) return false;
  if (actor === doc.ownerId) return !qdmsContentLocked(process);
  const access = req.projectAccess;
  return !process && access?.projectId === doc.projectId && Boolean(access?.memberId) && isProjectLead(req);
}

export async function openRoundOf(db, documentId) {
  return db.documentApprovalRound.findFirst({ where: { documentId, status: 'open' } });
}

async function openRoundsFor(db, docIds) {
  if (!docIds.length) return new Map();
  const rows = await db.documentApprovalRound.findMany({
    where: { documentId: { in: docIds }, status: 'open' },
    select: { id: true, documentId: true, no: true, approverIds: true },
  });
  return new Map(rows.map((r) => [r.documentId, r]));
}

/** Saf hak hesabi (round: acik tur ya da null). */

export function rightsFrom(req, doc, round, process = doc.qdmsProcess) {
  const uid = req?.auth?.userId ?? null;
  const isOwner = Boolean(uid && doc.ownerId === uid);
  if (process) {
    return {
      qdmsManaged: true,
      canExportDocument: documentExportHint(req, doc),
      isOwner,
      canTransferOwnership: canTransferOwnership(req, doc, process),
      isManager: false,
      canManagePermissions: false,
      isEditor: false,
      isApprover: false,
      roundOpen: false,
      completed: isDocumentCompleted(doc) || ['approved', 'publishing', 'published'].includes(process.stage),
      canEditContent: isOwner && !isDocumentCompleted(doc) && !qdmsContentLocked(process),
      canManageApproval: false,
      canDecide: false,
      editsPending: false,
    };
  }
  const isManager = isDocumentManager(req, doc);
  const approverIds = round ? round.approverIds || [] : doc.approverIds || [];
  const isApprover = Boolean(uid && approverIds.includes(uid));
  const isEditor = false;
  const roundOpen = Boolean(round);
  const completed = isDocumentCompleted(doc);
  const canEditContent = isOwner && !completed && !doc.cloudUrl;
  return {
    isOwner,
    canTransferOwnership: canTransferOwnership(req, doc, process),
    isManager,
    canExportDocument: documentExportHint(req, doc),
    canManagePermissions: isManager,
    isEditor,
    isApprover,
    roundOpen,
    completed,
    canEditContent,
    canManageApproval: isManager && !doc.cloudUrl,
    canDecide: isApprover && roundOpen,
    // Bu kullanicinin icerik degisikligi bekleyen degisiklik olur (tasarim 5.1).
    editsPending: false,
  };
}

export async function documentRights(req, pid, doc, { round, db = prisma } = {}) {
  const r = round === undefined ? await openRoundOf(db, doc.id) : round;
  return rightsFrom(req, doc, r, await qdmsGuardOf(db, doc.id));
}

/** Liste için belge sayısından bağımsız toplu sorgular. */
export async function rightsForDocs(req, docs, guards) {
  const ids = docs.map((d) => d.id);
  const processes = guards ?? (await qdmsGuardsFor(prisma, ids));
  const rounds = await openRoundsFor(prisma, ids);
  return new Map(docs.map((d) => [d.id, rightsFrom(req, d, rounds.get(d.id) ?? null, processes.get(d.id))]));
}

/** İçerik yetkisi belge sahibine aittir. Onay ve proje yönetimi ayrı izinlerdir. */
export async function assertDocumentEdit(req, pid, doc, { db = prisma } = {}) {
  await assertQdmsEdit(db, doc, req.auth?.userId);
  if (doc.cloudUrl) throw bad('İçeriği bulut üzerinden düzenleyin.', 409, 'CLOUD_LINK_ONLY');
  if (isDocumentCompleted(doc)) throw bad('Doküman onaylı. Önce dokümanı yeniden açın.', 409, 'DOCUMENT_APPROVED');
}

/** Madde (gereksinim / test) icin belge hakki: maddenin belgesinde duzenleme hakki var mi. */
export async function itemDocumentEditGrant(req, pid, entityType, itemId, db = prisma) {
  if (!req?.auth?.userId || !itemId) return false;
  const field = entityType === 'requirement' ? 'requirementId' : 'testCaseId';
  const node = await elevated(() =>
    db.documentNode.findFirst({ where: { projectId: pid, [field]: itemId }, select: { documentId: true } }),
  );
  if (!node) return false;
  const doc = await db.document.findFirst({ where: { id: node.documentId, projectId: pid } });
  if (!doc) return false;
  return (await documentRights(req, pid, doc, { db })).canEditContent;
}

/**
 * Toplu: belge hakkiyla duzenlenebilen kimlikler. entity: requirement | testcase | documentNode
 * (dugum kimligi). Belge sayisindan bagimsiz sabit sayida sorgu.
 */
export async function documentEditGrants(req, pid, entity, ids) {
  const out = new Set();
  if (!req?.auth?.userId || !ids?.length) return out;
  const field = entity === 'requirement' ? 'requirementId' : entity === 'testcase' ? 'testCaseId' : 'id';
  const nodes = await elevated(() =>
    prisma.documentNode.findMany({
      where: { projectId: pid, [field]: { in: ids } },
      select: { id: true, documentId: true, requirementId: true, testCaseId: true },
    }),
  );
  if (!nodes.length) return out;
  const docs = await prisma.document.findMany({
    where: { projectId: pid, id: { in: [...new Set(nodes.map((n) => n.documentId))] } },
  });
  const rights = await rightsForDocs(req, docs);
  for (const n of nodes) if (rights.get(n.documentId)?.canEditContent) out.add(n[field]);
  return out;
}

/** Rol izni yoksa belge hakkina bakar; ikisi de yoksa orijinal hatayi atar. */
export async function withItemDocumentGrant(
  req,
  pid,
  entityType,
  itemId,
  check,
  db = prisma,
  guard = () => assertQdmsItemEdit(db, pid, entityType, itemId, req),
) {
  // Rol izni olumlu olsa da uygulanır. 403'ü belge iznine düşen catch bloğu yakalamamalı.
  await guard();
  try {
    await check();
    return 'role';
  } catch (e) {
    if (e?.status === 403 && (await itemDocumentEditGrant(req, pid, entityType, itemId, db))) return 'grant';
    throw e;
  }
}

/**
 * Tur 3 (20): yalniz belge hakkiyla (rol izni yok) yapilan madde guncellemesi icerik alanlariyla sinirlidir.
 * Ust madde, sorumlular ve gizlilik ancak DEGISMEDEN gonderilebilir; aksi 403 DOCUMENT_GRANT_CONTENT_ONLY.
 * current: { parentId, assigneeIds, clearanceLevel }
 */
export function assertGrantContentOnly(b, current) {
  const changed = [];
  if (b.parentId !== undefined && (b.parentId === '' ? null : b.parentId) !== (current.parentId ?? null))
    changed.push('parentId');
  if (b.assigneeIds !== undefined) {
    const next = [...new Set(Array.isArray(b.assigneeIds) ? b.assigneeIds : [])].sort();
    const prev = [...new Set(current.assigneeIds || [])].sort();
    if (JSON.stringify(next) !== JSON.stringify(prev)) changed.push('assigneeIds');
  }
  if (
    b.clearanceLevel !== undefined &&
    b.clearanceLevel !== null &&
    Number(b.clearanceLevel) !== (current.clearanceLevel ?? 1)
  )
    changed.push('clearanceLevel');
  if (changed.length)
    throw bad(
      'Doküman düzenleme izniyle yalnızca içerik alanlarını değiştirebilirsiniz. Üst madde, sorumlular ve gizlilik için rol izni gerekir.',
      403,
      'DOCUMENT_GRANT_CONTENT_ONLY',
      { fields: changed },
    );
}

// ---------------------------------------------------------------------------
//  Ortak okumalar
// ---------------------------------------------------------------------------
async function userNames(ids) {
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
}

async function loadDoc(db, pid, docId) {
  const d = await db.document.findFirst({ where: { id: String(docId), projectId: pid } });
  if (!d) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  if (d.cloudUrl) throw bad('Bulut bağlantısının yerel onay süreci yoktur.', 409, 'CLOUD_LINK_ONLY');
  return d;
}

async function loadLegacyDoc(db, pid, docId) {
  const doc = await loadDoc(db, pid, docId);
  await assertLegacyDocumentAllowed(db, doc.id);
  return doc;
}

/** Belgenin en yuksek gizlilik duzeyi (belge, bloklar, maddeler; ic okuma). */
export async function documentLevel(db, doc) {
  const [r] = await db.$queryRaw`
    SELECT GREATEST(
      ${doc.clearanceLevel ?? 1}::int,
      COALESCE((SELECT MAX(n."clearanceLevel") FROM "DocumentNode" n WHERE n."documentId" = ${doc.id}), 1),
      COALESCE((SELECT MAX(r."clearanceLevel") FROM "DocumentNode" n JOIN "Requirement" r ON r.id = n."requirementId"
                 WHERE n."documentId" = ${doc.id} AND r."deletedAt" IS NULL), 1),
      COALESCE((SELECT MAX(t."clearanceLevel") FROM "DocumentNode" n JOIN "TestCase" t ON t.id = n."testCaseId"
                 WHERE n."documentId" = ${doc.id} AND t."deletedAt" IS NULL), 1)) AS level`;
  return Number(r?.level ?? 1);
}

/** Belgedeki canli gereksinim / test maddeleri (ic okuma). */
export async function documentItemRows(db, doc) {
  return db.$queryRaw`
    SELECT n.id AS "nodeId", n."clearanceLevel" AS "nodeClearanceLevel",
           CASE WHEN n."requirementId" IS NOT NULL THEN 'requirement' ELSE 'testcase' END AS "entityType",
           COALESCE(r.id, t.id) AS id, COALESCE(r.text_id, t.text_id) AS code, COALESCE(r.type, t.type) AS type,
           COALESCE(r."clearanceLevel", t."clearanceLevel") AS "clearanceLevel",
           COALESCE(r."approvalStatus", t."approvalStatus") AS "approvalStatus",
           COALESCE(r.locked, t.locked) AS locked, COALESCE(r.version, t.version) AS version,
           COALESCE(r."workflowState", t."workflowState") AS "workflowState"
      FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
     WHERE n."documentId" = ${doc.id} AND n.kind IN ('requirement', 'testItem') AND (r.id IS NOT NULL OR t.id IS NOT NULL)`;
}

/** Belgedeki canlı blokların sürümü ve yeri. */
export async function snapshotOf(db, docId) {
  const rows = await db.$queryRaw`
    SELECT n.id, n.version, n."parentNodeId", n."sortKey", n.kind,
           COALESCE(n."requirementId", n."testCaseId") AS "itemId", COALESCE(r.version, t.version) AS "itemVersion"
      FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
     WHERE n."documentId" = ${docId}
       AND (n.kind NOT IN ('requirement', 'testItem') OR r.id IS NOT NULL OR t.id IS NOT NULL)`;
  const out = {};
  for (const r of rows)
    out[r.id] = {
      version: r.version,
      parentNodeId: r.parentNodeId,
      sortKey: r.sortKey,
      kind: r.kind,
      itemId: r.itemId,
      itemVersion: r.itemVersion ?? null,
    };
  return out;
}

/** Belgenin icerik ozeti (yapi + her blogun ve maddenin son icerik ozeti). */
async function contentDigest(db, pid, docId) {
  const [r] = await db.$queryRaw`
    SELECT md5(COALESCE(string_agg(n.id || '|' || COALESCE(n."parentNodeId", '') || '|' || n."sortKey" || '|' ||
             COALESCE(nv."contentHash", '') || '|' || COALESCE(iv."contentHash", ''), ',' ORDER BY n.id), '')) AS h
      FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
      LEFT JOIN LATERAL (SELECT v."contentHash" FROM "ItemVersion" v
                          WHERE v."projectId" = ${pid} AND v."itemKind" = 'documentNode' AND v."itemId" = n.id
                          ORDER BY v.version DESC LIMIT 1) nv ON true
      LEFT JOIN LATERAL (SELECT v."contentHash" FROM "ItemVersion" v
                          WHERE v."projectId" = ${pid} AND v."itemKind" IN ('requirement', 'testcase')
                            AND v."itemId" = COALESCE(n."requirementId", n."testCaseId")
                          ORDER BY v.version DESC LIMIT 1) iv ON true
     WHERE n."documentId" = ${docId} AND n."projectId" = ${pid}
       AND (n.kind NOT IN ('requirement', 'testItem') OR r.id IS NOT NULL OR t.id IS NOT NULL)`;
  return r?.h ?? '';
}

export async function pendingCount(db, docId) {
  return db.documentPendingChange.count({ where: { documentId: docId, status: 'pending' } });
}

/**
 * Tur 3 (17): bekleyen degisikliklerin okuyanin gizlilik seviyesine gore gorunur / gizli sayisi
 * (blok ve maddesinin etiketi; ic okuma).
 */
async function pendingSplit(db, docId, level) {
  const [r] = await db.$queryRaw`
    SELECT COUNT(*) FILTER (WHERE vis)::int AS visible, COUNT(*) FILTER (WHERE NOT vis)::int AS hidden FROM (
      SELECT (n.id IS NOT NULL AND n."clearanceLevel" <= ${level}
              AND COALESCE(r."clearanceLevel", 1) <= ${level} AND COALESCE(t."clearanceLevel", 1) <= ${level}) AS vis
        FROM "DocumentPendingChange" p
        LEFT JOIN "DocumentNode" n ON n.id = p."nodeId"
        LEFT JOIN "Requirement" r ON r.id = n."requirementId"
        LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
       WHERE p."documentId" = ${docId} AND p.status = 'pending') x`;
  return { visible: r?.visible ?? 0, hidden: r?.hidden ?? 0 };
}

async function pendingCounts(db, docIds) {
  if (!docIds.length) return new Map();
  const rows = await db.documentPendingChange.groupBy({
    by: ['documentId'],
    where: { documentId: { in: docIds }, status: 'pending' },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.documentId, r._count._all]));
}

const docTarget = (pid, docId, extra = {}) => ({ page: 'document', projectId: pid, documentId: docId, ...extra });

// ---------------------------------------------------------------------------
//  Katilimcilar
// ---------------------------------------------------------------------------

async function activeDocumentMembers(db, pid, userIds) {
  const members = await db.projectMember.findMany({
    where: { projectId: pid, user: { isActive: true }, ...(userIds ? { userId: { in: userIds } } : {}) },
    select: { roleKey: true, user: { select: { id: true, name: true, roleKey: true } } },
  });
  if (!members.length) return [];
  const activeRoles = await activeRoleMap(db);
  return members.filter((m) => {
    const role = effectiveRoleKey(m, m.user);
    return m.user.roleKey !== 'admin' && role !== 'admin' && activeRoles.has(role);
  });
}

// Active members only. Classification belongs to the document, not its reviewers.
async function candidatesFor(pid) {
  const members = await activeDocumentMembers(prisma, pid);
  return members
    .map((m) => ({ id: m.user.id, name: m.user.name, role: m.roleKey ?? m.user.roleKey ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

/** Devir icin uygun kisiler (kume; yanita donmez). */
export async function candidatesForDelegation(pid) {
  return new Set((await candidatesFor(pid)).map((c) => c.id));
}

function participantsOf(doc) {
  const approvers = doc.approverIds || [];
  return {
    approvers: approvers.map((id) => ({ userId: id, editAlways: false })),
    editors: [],
  };
}

async function participantsView(req) {
  const pid = req.params.pid;
  const doc = await loadLegacyDoc(prisma, pid, req.params.docId);
  if (!isDocumentManager(req, doc)) throw forbidden();
  const [candidates, policy] = await Promise.all([candidatesFor(pid), getApprovalPolicy(prisma, pid)]);
  const p = participantsOf(doc);
  const names = await userNames([...p.approvers.map((a) => a.userId), ...p.editors, doc.ownerId]);
  const eligible = new Set(candidates.map((c) => c.id));
  return {
    documentId: doc.id,
    ownerId: doc.ownerId,
    ownerName: names.get(doc.ownerId) ?? null,
    approvers: p.approvers.map((a) => ({
      ...a,
      name: names.get(a.userId) ?? a.userId,
      eligible: eligible.has(a.userId),
    })),
    editors: p.editors.map((id) => ({ userId: id, name: names.get(id) ?? id, eligible: eligible.has(id) })),
    candidates,
    minApprovers: policy.minApprovers,
    requireFourEyes: policy.requireFourEyes,
  };
}

function parseParticipants(body) {
  const b = body || {};
  if (!Array.isArray(b.approvers) || b.approvers.length > 200)
    throw bad('approvers bir dizi olmalıdır ({ userId, editAlways }).', 400, 'INVALID_FIELD');
  const approvers = [];
  const seen = new Set();
  for (const a of b.approvers) {
    const id = typeof a === 'string' ? a : a?.userId;
    if (typeof id !== 'string' || !id) throw bad('approvers[].userId zorunludur.', 400, 'INVALID_FIELD');
    if (seen.has(id)) continue;
    seen.add(id);
    approvers.push({ userId: id, editAlways: typeof a === 'object' && a.editAlways === true });
  }
  const editorsIn = b.editors === undefined ? [] : b.editors;
  if (!Array.isArray(editorsIn) || editorsIn.length > 200 || editorsIn.some((x) => typeof x !== 'string' || !x))
    throw bad('editors kullanıcı kimliklerinden oluşan bir dizi olmalıdır.', 400, 'INVALID_FIELD');
  if (editorsIn.length || approvers.some((a) => a.editAlways))
    throw bad('İçeriği yalnızca doküman sahibi düzenleyebilir.', 400, 'DOCUMENT_OWNER_ONLY');
  return { approvers, editors: [] };
}

/** Katilimcilari yazar (cagiranin transaction'inda). Acik turda listeyi de esitler. */
async function writeParticipantsTx(tx, req, pid, doc, { approvers, editors }, { candidates, policy, actorName }) {
  const eligible = new Set(candidates.map((c) => c.id));
  const bad1 = [...approvers.map((a) => a.userId), ...editors].find((id) => !eligible.has(id));
  if (bad1)
    throw bad('Seçilen kişilerden biri bu görev için uygun bir proje üyesi değil.', 400, 'APPROVER_INELIGIBLE', {
      userId: bad1,
    });
  if (policy.requireFourEyes && doc.ownerId && approvers.some((a) => a.userId === doc.ownerId))
    throw bad('Dört göz ilkesi gereği doküman sahibi kendi dokümanını onaylayamaz.', 400, 'APPROVER_IS_OWNER');
  const approverIds = approvers.map((a) => a.userId);
  const editorIds = [];
  const before = { approverIds: doc.approverIds || [], editorIds: doc.editorIds || [] };
  await tx.document.update({ where: { id: doc.id }, data: { approverIds, editorIds } });
  const actor = actorOf(req);
  const round = await openRoundOf(tx, doc.id);
  let added = [];
  let removed = [];
  if (round) {
    const prev = round.approverIds || [];
    added = approverIds.filter((id) => !prev.includes(id));
    removed = prev.filter((id) => !approverIds.includes(id));
    await tx.documentApprovalRound.update({ where: { id: round.id }, data: { approverIds } });
    if (removed.length)
      await tx.documentApprovalDecision.deleteMany({ where: { roundId: round.id, userId: { in: removed } } });
    if (added.length)
      await notify(tx, {
        projectId: pid,
        type: 'approval_requested',
        recipients: added,
        actorId: actor,
        actorName,
        clearanceLevel: doc.clearanceLevel ?? 1,
        title: `${doc.code} için onayınız istendi`,
        body: doc.title,
        mailLine: `${doc.code} için onayınız istendi (${actorName}).`,
        target: docTarget(pid, doc.id, { roundId: round.id }),
        groupKey: `approval-request:document:${doc.id}`,
      });
  }
  const names = await userNames(approverIds);
  // Tur 3 (14): duzenleyen listesi yalniz yoneticiye aciktir; denetim satiri yalniz sayisini tasir.
  await audit(tx, pid, {
    action: 'DOCUMENT_PARTICIPANTS',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor,
    clearanceLevel: doc.clearanceLevel ?? 1,
    oldValue: JSON.stringify({ approverIds: before.approverIds, editorCount: before.editorIds.length }),
    newValue: JSON.stringify({ approverIds, editorCount: editorIds.length }),
    message: `${doc.code} katılımcıları güncellendi. Onaylayanlar: ${
      approverIds.map((id) => names.get(id) ?? id).join(', ') || '—'
    }; düzenleyen sayısı: ${editorIds.length}.`,
  });
  return { round, added, removed, approverIds, editorIds };
}

async function putParticipants(req) {
  const pid = req.params.pid;
  const doc0 = await loadLegacyDoc(prisma, pid, req.params.docId);
  if (!isDocumentManager(req, doc0)) throw forbidden();
  const input = parseParticipants(req.body);
  const [candidates, policy, actorName] = await Promise.all([
    candidatesFor(pid),
    getApprovalPolicy(prisma, pid),
    authorNameOf(req),
  ]);
  const out = await projectTx(pid, async (tx) => {
    const doc = await loadLegacyDoc(tx, pid, doc0.id);
    const w = await writeParticipantsTx(tx, req, pid, doc, input, { candidates, policy, actorName });
    const completion = w.round ? await tryCompleteRoundTx(tx, req, pid, w.round.id) : null;
    return { ...w, completion };
  });
  return {
    ...(await participantsView(req)),
    roundUpdated: Boolean(out.round),
    added: out.added,
    removed: out.removed,
    completion: out.completion,
  };
}

// ---------------------------------------------------------------------------
//  Tur: karar, geri alma, yeniden bakma, geri cekme
// ---------------------------------------------------------------------------
async function decide(req) {
  const pid = req.params.pid;
  const body = req.body || {};
  const decision = body.decision;
  if (!DECISIONS.includes(decision)) throw bad('decision approve | changes olmalıdır.', 400, 'INVALID_FIELD');
  const comment = optString(body.comment ?? undefined, 'Yorum', COMMENT_MAX) || null;
  if (decision === 'changes' && !comment) throw bad('Düzeltme isteğinde not zorunludur.', 400, 'COMMENT_REQUIRED');
  const doc0 = await loadLegacyDoc(prisma, pid, req.params.docId);
  const round0 = await openRoundOf(prisma, doc0.id);
  if (!round0) throw bad('Dokümanın açık bir onay turu yok.', 409, 'APPROVAL_NOT_OPEN');
  const actor = actorOf(req);
  if (!(round0.approverIds || []).includes(actor))
    throw bad('Bu dokümanın onaylayanları arasında değilsiniz.', 403, 'NOT_AN_APPROVER');
  const policy = await getApprovalPolicy(prisma, pid);
  if (decision === 'approve' && policy.requireFourEyes && doc0.ownerId === actor)
    throw bad('Dört göz ilkesi gereği doküman sahibi kendi dokümanını onaylayamaz.', 403, 'FOUR_EYES');
  const sig = await authorizeSignedAction(prisma, {
    pid,
    userId: actor,
    password: body.password,
    meaning: decision === 'approve' ? 'approve' : 'changes',
    getDirectory: () => ldapSettings.current(),
  });
  const actorName = await authorNameOf(req);
  return projectTx(pid, async (tx) => {
    const doc = await loadLegacyDoc(tx, pid, doc0.id);
    const round = await openRoundOf(tx, doc.id);
    if (!round || round.id !== round0.id)
      throw bad('Onay turu az önce değişti. Yenileyin.', 409, 'APPROVAL_ROUND_CHANGED');
    if (!(round.approverIds || []).includes(actor))
      throw bad('Bu dokümanın onaylayanları arasında değilsiniz.', 403, 'NOT_AN_APPROVER');
    const digest = await contentDigest(tx, pid, doc.id);
    const data = {
      decision,
      comment,
      decidedAt: new Date(),
      invalidatedAt: null,
      invalidatedReason: null,
      invalidationNotified: false,
      answeredAt: null,
      signedAt: sig?.signedAt ?? null,
      signatureMeaning: sig?.signatureMeaning ?? null,
      versionSummary: { digest },
    };
    const row = await tx.documentApprovalDecision.upsert({
      where: { roundId_userId: { roundId: round.id, userId: actor } },
      create: { projectId: pid, documentId: doc.id, roundId: round.id, userId: actor, ...data },
      update: data,
    });
    await audit(tx, pid, {
      action: 'DOCUMENT_APPROVAL_DECISION',
      entityType: 'spec-document',
      entityId: doc.id,
      textId: doc.code,
      actor,
      clearanceLevel: doc.clearanceLevel ?? 1,
      field: decision,
      newValue: JSON.stringify({ roundId: round.id, roundNo: round.no, decision }),
      message: `${doc.code} (tur ${round.no}): ${actorName} ${decision === 'approve' ? 'onayladı' : 'düzeltme istedi'}.${
        comment ? ` Not: "${comment}"` : ''
      }${sig ? ' (elektronik imzalı)' : ''}`,
    });
    if (decision === 'changes') {
      const to = [doc.ownerId, round.sentById].filter(Boolean);
      await notify(tx, {
        projectId: pid,
        type: 'approval_changes_requested',
        recipients: to,
        actorId: actor,
        actorName,
        clearanceLevel: doc.clearanceLevel ?? 1,
        title: `${doc.code}: ${actorName} düzeltme istedi`,
        body: comment,
        mailLine: `${doc.code} dokümanında ${actorName} düzeltme istedi.`,
        target: docTarget(pid, doc.id, { roundId: round.id }),
        groupKey: `approval-changes:${round.id}`,
      });
    }
    const completion =
      decision === 'approve' ? await tryCompleteRoundTx(tx, req, pid, round.id, { approvalAttempt: true }) : null;
    if (completion?.blockedBy === 'QUALITY_REQUIRED')
      throw bad(
        'Onay için dokümanda açık engelleyici kalite bulgusu olmamalı.',
        409,
        'QUALITY_REQUIRED',
        completion.extra,
      );
    return { decision: decisionView(row, new Map([[actor, actorName]])), completion };
  });
}

/** Tam belgeyi denetler. Hata ayrıntısında yalnızca çağıranın okuyabildiği maddeler yer alır. */
export async function documentQualityBlockers(tx, req, pid, items, readerLevel) {
  if (!items.length) return null;
  const { analyzeMany, loadQualityContext } = await import('./qualityRoutes.js');
  const ids = items.map((x) => x.id);
  const where = { projectId: pid, entityId: { in: ids } };
  const keyOf = ({ entityType, entityId }) => `${entityType}:${entityId}`;
  const [ctx, results, stored, waivers, perms] = await Promise.all([
    loadQualityContext(tx, pid),
    tx.qualityResult.findMany({
      where,
      select: { entityId: true, entityType: true, itemVersion: true, settingsHash: true },
    }),
    tx.qualityFinding.findMany({ where: { ...where, severity: 'blocking' } }),
    tx.qualityWaiver.findMany({ where, select: { entityId: true, entityType: true, spanKey: true } }),
    userPermissions(tx, req),
  ]);
  const versions = new Map(items.map((x) => [`${x.entityType}:${x.id}`, x.version]));
  const fresh = new Set(
    results.filter((r) => r.settingsHash === ctx.hash && r.itemVersion === versions.get(keyOf(r))).map(keyOf),
  );
  const stale = items.filter((x) => !fresh.has(`${x.entityType}:${x.id}`));
  const itemFields = { id: true, type: true, description: true, attributes: true };
  const [requirements, tests] = await Promise.all([
    tx.requirement.findMany({
      where: { projectId: pid, id: { in: stale.filter((x) => x.entityType === 'requirement').map((x) => x.id) } },
      select: { ...itemFields, plannedVerificationMethod: true },
    }),
    tx.testCase.findMany({
      where: { projectId: pid, id: { in: stale.filter((x) => x.entityType === 'testcase').map((x) => x.id) } },
      select: itemFields,
    }),
  ]);
  const inputs = [
    ...requirements.map((item) => ({
      key: `requirement:${item.id}`,
      kind: 'requirement',
      level: currentModel().levelOf(item.type) || 'other',
      item,
    })),
    ...tests.map((item) => ({ key: `testcase:${item.id}`, kind: 'testcase', level: 'other', item })),
  ];
  // The ordinary quality gate refreshes stale caches in its own project transaction.
  // Here the project lock is already held, so analyze stale inputs without writing a cache.
  const analyzed = await analyzeMany(inputs, ctx);
  const waived = new Set(waivers.map((w) => `${keyOf(w)}:${w.spanKey}`));
  const findingsByItem = new Map();
  const add = (key, finding) => {
    if (finding.severity !== 'blocking' || waived.has(`${key}:${finding.spanKey}`)) return;
    if (!findingsByItem.has(key)) findingsByItem.set(key, []);
    findingsByItem
      .get(key)
      .push({ id: finding.id ?? null, ruleId: finding.ruleId, excerpt: finding.excerpt.slice(0, 200) });
  };
  for (const f of stored) {
    const key = keyOf(f);
    if (fresh.has(key) || f.ruleId === 'QA-DUPLICATE') add(key, f);
  }
  for (const result of analyzed) for (const f of result.findings) add(result.key, f);

  const blocked = [];
  let hiddenCount = 0;
  const types = {
    requirement: new Set(allowedTypes(perms, 'read', 'requirement')),
    testcase: new Set(allowedTypes(perms, 'read', 'testcase')),
  };
  for (const x of items) {
    const findings = findingsByItem.get(`${x.entityType}:${x.id}`);
    if (!findings?.length) continue;
    if (Math.max(x.nodeClearanceLevel, x.clearanceLevel) <= readerLevel && types[x.entityType].has(x.type))
      blocked.push({ entityType: x.entityType, entityId: x.id, code: x.code, findings });
    else hiddenCount++;
  }
  return blocked.length || hiddenCount ? { items: blocked, ...(hiddenCount ? { hiddenCount } : {}) } : null;
}

async function withdrawDecision(req) {
  const pid = req.params.pid;
  const doc0 = await loadLegacyDoc(prisma, pid, req.params.docId);
  const actor = actorOf(req);
  return projectTx(pid, async (tx) => {
    await assertLegacyDocumentAllowed(tx, doc0.id);
    const round = await openRoundOf(tx, doc0.id);
    if (!round) throw bad('Dokümanın açık bir onay turu yok.', 409, 'APPROVAL_NOT_OPEN');
    const row = await tx.documentApprovalDecision.findUnique({
      where: { roundId_userId: { roundId: round.id, userId: actor } },
    });
    if (!row) throw bad('Geri çekilecek bir kararınız yok.', 404, 'DECISION_NOT_FOUND');
    await tx.documentApprovalDecision.delete({ where: { id: row.id } });
    await audit(tx, pid, {
      action: 'DOCUMENT_APPROVAL_DECISION_WITHDRAW',
      entityType: 'spec-document',
      entityId: doc0.id,
      textId: doc0.code,
      actor,
      clearanceLevel: doc0.clearanceLevel ?? 1,
      oldValue: row.decision,
      message: `${doc0.code} (tur ${round.no}): karar geri çekildi (${row.decision === 'approve' ? 'Onayla' : 'Düzeltme iste'}).`,
    });
    return { withdrawn: true, roundId: round.id };
  });
}

async function resubmit(req) {
  const pid = req.params.pid;
  const doc0 = await loadLegacyDoc(prisma, pid, req.params.docId);
  if (!isDocumentManager(req, doc0)) throw forbidden();
  const note = optString(req.body?.note ?? undefined, 'Not', APPROVAL_NOTE_MAX) || null;
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  return projectTx(pid, async (tx) => {
    await assertLegacyDocumentAllowed(tx, doc0.id);
    const round = await openRoundOf(tx, doc0.id);
    if (!round) throw bad('Dokümanın açık bir onay turu yok.', 409, 'APPROVAL_NOT_OPEN');
    const open = await tx.documentApprovalDecision.findMany({
      where: { roundId: round.id, decision: 'changes', answeredAt: null },
    });
    if (!open.length) throw bad('Yanıtlanacak düzeltme isteği yok.', 409, 'NOTHING_TO_RESUBMIT');
    await tx.documentApprovalDecision.updateMany({
      where: { id: { in: open.map((x) => x.id) } },
      data: { answeredAt: new Date() },
    });
    const to = open.map((x) => x.userId);
    await notify(tx, {
      projectId: pid,
      type: 'approval_resubmitted',
      recipients: to,
      actorId: actor,
      actorName,
      clearanceLevel: doc0.clearanceLevel ?? 1,
      title: `${doc0.code}: düzeltmeler yapıldı, yeniden bakın`,
      body: note || doc0.title,
      mailLine: `${actorName}, düzeltmelerden sonra ${doc0.code} dokümanını yeniden incelemenizi istiyor.`,
      target: docTarget(pid, doc0.id, { roundId: round.id }),
      groupKey: `approval-resubmit:${round.id}`,
    });
    await audit(tx, pid, {
      action: 'DOCUMENT_APPROVAL_RESUBMIT',
      entityType: 'spec-document',
      entityId: doc0.id,
      textId: doc0.code,
      actor,
      clearanceLevel: doc0.clearanceLevel ?? 1,
      newValue: JSON.stringify({ roundId: round.id, answered: to }),
      message: `${doc0.code} (tur ${round.no}): ${open.length} düzeltme isteği yanıtlandı, yeniden bakılması istendi.${
        note ? ` Not: "${note}"` : ''
      }`,
    });
    return { roundId: round.id, answered: to };
  });
}

async function withdrawRound(req) {
  const pid = req.params.pid;
  const doc0 = await loadLegacyDoc(prisma, pid, req.params.docId);
  if (!isDocumentManager(req, doc0)) throw forbidden();
  // Tur 3 (d): `reason` yoksa `note` gerekce sayilir.
  if (req.body && (req.body.reason == null || req.body.reason === '') && typeof req.body.note === 'string')
    req.body.reason = req.body.note;
  const reason = reasonOf(req, 'Geri çekme gerekçesi');
  const round0 = await openRoundOf(prisma, doc0.id);
  if (!round0) throw bad('Dokümanın açık bir onay turu yok.', 409, 'APPROVAL_NOT_OPEN');
  const expected = req.body?.compatibilityRoundId;
  if (expected !== undefined && expected !== round0.id)
    throw bad('Onay turu değişti. Listeyi yenileyin.', 409, 'APPROVAL_ROUND_CHANGED');
  // Gozden gecirmedeki maddeler taslak durumuna doner (gecis yoksa durum kalir).
  const items = await elevated(() => documentItemRows(prisma, doc0));
  const wfm = await loadWorkflowModel(prisma, pid);
  const requests = [];
  for (const x of items) {
    if (x.approvalStatus === 'Approved') continue;
    const wf = wfm.workflowFor(x.type);
    const state = wf ? effectiveState(wf, x) : null;
    if (!isReviewState(state)) continue;
    const t = transitionsFrom(wf, state.key).find((tr) => {
      const to = stateOf(wf, tr.to);
      return to && to.category !== 'review' && to.category !== 'obsolete' && to.category !== 'approved';
    });
    if (t) requests.push({ entityType: x.entityType, id: x.id, transition: t.key });
  }
  const { prepareTransitions } = await import('./workflowRoutes.js');
  const moves = await prepareTransitions(req, pid, requests, { reason, password: req.body?.password });
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  const out = await projectTx(pid, async (tx) => {
    await assertLegacyDocumentAllowed(tx, doc0.id);
    const round = await openRoundOf(tx, doc0.id);
    if (!round || round.id !== round0.id)
      throw bad('Onay turu az önce değişti. Yenileyin.', 409, 'APPROVAL_ROUND_CHANGED');
    if (expected !== undefined) {
      const current = await loadLegacyDoc(tx, pid, doc0.id);
      if (current.ownerId !== actor || !req.projectAccess?.memberId) throw forbidden();
      if (current.status !== 'draft' || current.approvalCompletedAt || expected !== round.id)
        throw bad('Taslak veya onay turu değişti. Listeyi yenileyin.', 409, 'APPROVAL_ROUND_CHANGED');
    }
    await tx.documentApprovalRound.update({
      where: { id: round.id },
      data: { status: 'withdrawn', closedAt: new Date(), closedById: actor, closeReason: reason },
    });
    await tx.approvalDeadline.deleteMany({ where: { projectId: pid, scope: 'document', targetId: doc0.id } });
    const moved = await moves.apply(tx, {});
    await audit(tx, pid, {
      action: 'DOCUMENT_APPROVAL_WITHDRAW',
      entityType: 'spec-document',
      entityId: doc0.id,
      textId: doc0.code,
      actor,
      reason,
      clearanceLevel: doc0.clearanceLevel ?? 1,
      newValue: JSON.stringify({ roundId: round.id, roundNo: round.no }),
      message: `${doc0.code} onay turu ${round.no} geri çekildi. Gerekçe: "${reason}"`,
    });
    await notify(tx, {
      projectId: pid,
      type: 'approval_withdrawn',
      recipients: round.approverIds || [],
      actorId: actor,
      actorName,
      clearanceLevel: doc0.clearanceLevel ?? 1,
      title: `${doc0.code} onay turu geri çekildi`,
      body: `Gerekçe: ${reason}`,
      mailLine: `${doc0.code} dokümanının onay turu ${actorName} tarafından geri çekildi.`,
      target: docTarget(pid, doc0.id),
      groupKey: `approval-withdrawn:${round.id}`,
    });
    return { roundId: round.id, moved };
  });
  return { ...out, status: 'withdrawn', skipped: moves.skipped.map((s) => ({ code: s.code, reason: s.error.code })) };
}

// ---------------------------------------------------------------------------
//  Tamamlanma (TEK transaction)
// ---------------------------------------------------------------------------

/**
 * Turun tamamlanabilirligi: her onaylayanin gecerli "Onayla" karari, bekleyen degisiklik yok, dort goz,
 * gizlilik. Tamamsa maddeler Onaylandi + kilitli, Approval satirlari, otomasyon, belge kilidi, bildirim.
 * @returns {Promise<{completed:boolean, blockedBy?:string, extra?:object}>}
 */
export async function tryCompleteRoundTx(tx, req, pid, roundId, { approvalAttempt = false } = {}) {
  const readerLevel = currentClearance() ?? req?.auth?.clearanceLevel ?? 1;
  return elevated(async () => {
    const round = await tx.documentApprovalRound.findUnique({ where: { id: roundId, projectId: pid } });
    if (!round || round.status !== 'open') return { completed: false, blockedBy: 'APPROVAL_NOT_OPEN' };
    await assertLegacyDocumentAllowed(tx, round.documentId);
    const approverIds = round.approverIds || [];
    const policy = await getApprovalPolicy(tx, pid);
    const belowMinimum = approverIds.length < Math.max(1, policy.minApprovers);
    const decisions = await tx.documentApprovalDecision.findMany({ where: { roundId } });
    const valid = new Map(
      decisions.filter((d) => d.decision === 'approve' && !d.invalidatedAt).map((d) => [d.userId, d]),
    );
    const waiting = !approverIds.every((id) => valid.has(id));
    if (!approvalAttempt && (belowMinimum || waiting))
      return { completed: false, blockedBy: belowMinimum ? 'APPROVER_MINIMUM' : 'WAITING' };
    const project = await tx.project.findUnique({ where: { id: pid }, select: { approvalRequiresQuality: true } });
    const doc = await tx.document.findUniqueOrThrow({ where: { id: round.documentId } });
    const items = await documentItemRows(tx, doc);
    if (project?.approvalRequiresQuality) {
      const extra = await documentQualityBlockers(tx, req, pid, items, readerLevel);
      if (extra) return { completed: false, blockedBy: 'QUALITY_REQUIRED', extra };
    }
    if (belowMinimum || waiting) return { completed: false, blockedBy: belowMinimum ? 'APPROVER_MINIMUM' : 'WAITING' };
    const pending = await pendingCount(tx, round.documentId);
    if (pending) {
      // Tur 3 (17): istegi yapanin goremedigi bekleyenler ayri sayilir (kimlik verilmez).
      const split = await pendingSplit(tx, round.documentId, req?.auth?.clearanceLevel ?? 1);
      return {
        completed: false,
        blockedBy: 'PENDING_CHANGES',
        extra: { pendingChangeCount: split.visible, hiddenPendingCount: split.hidden },
      };
    }
    // Tur 3 (4): dort goz acikken sahibin karari hic sayilmaz (sahiplik devri / tur ortasinda acilan politika).
    if (policy.requireFourEyes && doc.ownerId && approverIds.includes(doc.ownerId))
      return { completed: false, blockedBy: 'FOUR_EYES', extra: { userId: doc.ownerId } };
    if (policy.requireFourEyes) {
      const [last] = await tx.$queryRaw`
        SELECT v."changedBy" FROM "ItemVersion" v
         WHERE v."projectId" = ${pid} AND v."changedAt" >= ${round.sentAt} AND v."changedBy" IS NOT NULL
           AND v.cosmetic = false
           AND (v."itemId" IN (SELECT id FROM "DocumentNode" WHERE "documentId" = ${round.documentId})
             OR v."itemId" IN (SELECT COALESCE("requirementId", "testCaseId") FROM "DocumentNode"
                                WHERE "documentId" = ${round.documentId}))
         ORDER BY v."changedAt" DESC LIMIT 1`;
      if (last?.changedBy && approverIds.length === 1 && approverIds[0] === last.changedBy)
        return { completed: false, blockedBy: 'FOUR_EYES_LAST_EDITOR', extra: { userId: last.changedBy } };
    }
    const members = await activeDocumentMembers(tx, pid, approverIds);
    const users = members.map((m) => m.user);
    const eligible = new Set(users.map((u) => u.id));
    const ineligible = approverIds.filter((id) => !eligible.has(id));
    if (ineligible.length)
      return { completed: false, blockedBy: 'APPROVER_INELIGIBLE', extra: { userIds: ineligible } };
    if (policy.requireSignature) {
      const unsigned = approverIds.filter((id) => {
        const decision = valid.get(id);
        return !decision.signedAt || decision.signatureMeaning !== 'approve';
      });
      if (unsigned.length) return { completed: false, blockedBy: 'SIGNATURE_REQUIRED', extra: { userIds: unsigned } };
    }
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    const now = new Date();
    const promoted = [];
    for (const x of items) {
      if (x.approvalStatus === 'Approved' && x.locked) continue;
      await tx.approval.deleteMany({ where: { projectId: pid, entityType: x.entityType, entityId: x.id } });
      await tx.approval.createMany({
        data: approverIds.map((uid) => {
          const d = valid.get(uid);
          return {
            projectId: pid,
            entityType: x.entityType,
            entityId: x.id,
            voterId: uid,
            voterName: nameOf.get(uid) ?? uid,
            decision: 'approve',
            comment: d.comment ?? null,
            requested: true,
            signedAt: d.signedAt ?? null,
            signatureMeaning: d.signedAt ? 'approve' : null,
            signedContentVersion: d.signedAt ? x.version : null,
            clearanceLevel: x.clearanceLevel ?? 1,
          };
        }),
      });
      const model = x.entityType === 'requirement' ? tx.requirement : tx.testCase;
      const before = await model.findUnique({ where: { id: x.id } });
      await model.update({ where: { id: x.id }, data: { approvalStatus: 'Approved', locked: true } });
      promoted.push({ entityType: x.entityType, entityId: x.id, before });
    }
    if (promoted.length) {
      const { applyAutomationsTx } = await import('./workflowAutomation.js');
      await applyAutomationsTx(tx, pid, 'consensus', promoted, { reason: 'Doküman onayı tamamlandı.' });
      await tx.approvalDeadline.deleteMany({
        where: {
          projectId: pid,
          scope: { in: ['requirement', 'testcase'] },
          targetId: { in: promoted.map((p) => p.entityId) },
        },
      });
    }
    await tx.$executeRaw`UPDATE "Document" SET "approvalCompletedAt" = now() WHERE id = ${doc.id}`;
    await tx.documentApprovalRound.update({
      where: { id: round.id },
      data: { status: 'completed', completedAt: now, endVersions: await snapshotOf(tx, doc.id) },
    });
    await tx.approvalDeadline.deleteMany({ where: { projectId: pid, scope: 'document', targetId: doc.id } });
    await audit(tx, pid, {
      action: 'DOCUMENT_APPROVAL_COMPLETE',
      entityType: 'spec-document',
      entityId: doc.id,
      textId: doc.code,
      actor: actorOf(req),
      clearanceLevel: doc.clearanceLevel ?? 1,
      newValue: JSON.stringify({ roundId: round.id, roundNo: round.no, items: items.length }),
      message: `${doc.code} onayı tamamlandı (tur ${round.no}): ${items.length} madde onaylandı ve kilitlendi. Onaylayanlar: ${approverIds
        .map((id) => nameOf.get(id) ?? id)
        .join(', ')}.`,
    });
    const to = [...new Set([doc.ownerId, round.sentById].filter(Boolean))];
    await notify(tx, {
      projectId: pid,
      type: 'approval_completed',
      recipients: to,
      actorId: actorOf(req),
      allowSelf: true,
      actorName: null,
      clearanceLevel: doc.clearanceLevel ?? 1,
      title: `${doc.code} dokümanının onayı tamamlandı`,
      body: doc.title,
      mailLine: `${doc.code} dokümanının onayı tamamlandı.`,
      target: docTarget(pid, doc.id, { roundId: round.id }),
      groupKey: `approval-completed:document:${doc.id}`,
    });
    return { completed: true, roundId: round.id, items: items.length };
  });
}

// ---------------------------------------------------------------------------
//  Gecersizlenme bildirimi (proje transaction'inin sonunda)
// ---------------------------------------------------------------------------
const REASON_TEXT = {
  content_changed: 'içerik değişti',
  block_added: 'içerik eklendi',
  block_removed: 'içerik kaldırıldı',
  block_moved: 'içerik taşındı',
  change_rejected: 'bir değişiklik reddedildi',
};

export async function flushRoundInvalidationsTx(tx) {
  const [s] = await tx.$queryRaw`SELECT current_setting('gitsis.round_invalidated', true) AS v`;
  if (!s?.v) return;
  await tx.$executeRaw`SELECT set_config('gitsis.round_invalidated', '', true)`;
  const ids = [...new Set(String(s.v).split(',').filter(Boolean))];
  await notifyInvalidatedTx(tx, ids);
}

async function notifyInvalidatedTx(tx, ids) {
  if (!ids.length) return;
  await elevated(async () => {
    const rows = await tx.documentApprovalDecision.findMany({
      where: { id: { in: ids }, invalidationNotified: false, invalidatedAt: { not: null } },
    });
    if (!rows.length) return;
    const [a] = await tx.$queryRaw`SELECT NULLIF(current_setting('gitsis.actor', true), '') AS actor`;
    const actor = a?.actor ?? null;
    const byDoc = new Map();
    for (const r of rows) {
      if (!byDoc.has(r.documentId)) byDoc.set(r.documentId, []);
      byDoc.get(r.documentId).push(r);
    }
    for (const [docId, list] of byDoc) {
      const doc = await tx.document.findUnique({
        where: { id: docId },
        select: { id: true, projectId: true, code: true, title: true, clearanceLevel: true },
      });
      if (!doc) continue;
      await tx.documentApprovalDecision.updateMany({
        where: { id: { in: list.map((x) => x.id) } },
        data: { invalidationNotified: true },
      });
      const why = REASON_TEXT[list[0].invalidatedReason] ?? 'içerik değişti';
      const names = actor ? await userNames([actor]) : new Map();
      await notify(tx, {
        projectId: doc.projectId,
        type: 'approval_invalidated',
        recipients: list.map((x) => x.userId),
        actorId: actor,
        actorName: names.get(actor) ?? null,
        clearanceLevel: doc.clearanceLevel ?? 1,
        title: `${doc.code}: onayınızdan sonra doküman değişti`,
        body: `${doc.title} — ${why}; yeniden onaylamanız gerekiyor.`,
        mailLine: `${doc.code} dokümanı onayınızdan sonra değişti. Yeniden onay gerekiyor.`,
        target: docTarget(doc.projectId, doc.id, { roundId: list[0].roundId }),
        groupKey: `approval-invalidated:${list[0].roundId}`,
      });
      await audit(tx, doc.projectId, {
        action: 'DOCUMENT_APPROVAL_INVALIDATED',
        entityType: 'spec-document',
        entityId: doc.id,
        textId: doc.code,
        actor,
        clearanceLevel: doc.clearanceLevel ?? 1,
        newValue: JSON.stringify({ roundId: list[0].roundId, userIds: list.map((x) => x.userId) }),
        message: `${doc.code}: ${list.length} onay geçersiz oldu (${why}).`,
      });
    }
  });
}
addTxFinalizer(flushRoundInvalidationsTx);

/** Proje transaction'i disindaki yazimlarin kacirdigi bildirimler (supurme). */
async function sweepInvalidations(pid, docId) {
  const rows = await elevated(() =>
    prisma.documentApprovalDecision.findMany({
      where: { projectId: pid, documentId: docId, invalidationNotified: false, invalidatedAt: { not: null } },
      select: { id: true },
    }),
  );
  if (!rows.length) return;
  await projectTx(pid, async (tx) => {
    const project = await tx.project.findUnique({ where: { id: pid }, select: { archivedAt: true } });
    if (!project || project.archivedAt) return;
    await notifyInvalidatedTx(
      tx,
      rows.map((r) => r.id),
    );
  });
}

// ---------------------------------------------------------------------------
//  Gorunum
// ---------------------------------------------------------------------------
function decisionView(d, names) {
  return {
    userId: d.userId,
    name: names.get(d.userId) ?? d.userId,
    decision: d.decision,
    comment: d.comment,
    decidedAt: d.decidedAt,
    valid: d.decision === 'approve' ? !d.invalidatedAt : !d.answeredAt,
    invalidatedAt: d.invalidatedAt,
    invalidatedReason: d.invalidatedReason,
    answeredAt: d.answeredAt,
    signed: Boolean(d.signedAt),
  };
}

async function roundView(pid, round, names, { withChanges = false, visible = null, removedVisible = null } = {}) {
  const decisions = await prisma.documentApprovalDecision.findMany({
    where: { roundId: round.id },
    orderBy: { decidedAt: 'asc' },
  });
  const views = decisions.map((d) => decisionView(d, names));
  const validApprove = new Set(views.filter((d) => d.decision === 'approve' && d.valid).map((d) => d.userId));
  const start = round.startVersions || {};
  const now = withChanges ? await elevated(() => snapshotOf(prisma, round.documentId)) : null;
  let changeCount = 0;
  if (now) {
    // Tur 3 (9): yalniz okuyanin gordugu bloklar sayilir. Kaldirilan blok: baslangicta gorunur olup
    // olmadigi bilinmez; gorunurlugu okuyanin seviyesinde kalan NODE_DELETE izlemesinden okunur.
    const seen = (id) => !visible || visible.has(id);
    for (const [id, v] of Object.entries(now)) {
      if (!seen(id)) continue;
      const s = start[id];
      if (
        !s ||
        s.version !== v.version ||
        s.itemVersion !== v.itemVersion ||
        s.parentNodeId !== v.parentNodeId ||
        s.sortKey !== v.sortKey
      )
        changeCount += 1;
    }
    for (const id of Object.keys(start)) if (!now[id] && (!visible || removedVisible?.has(id))) changeCount += 1;
  }
  return {
    id: round.id,
    no: round.no,
    status: round.status,
    sentAt: round.sentAt,
    sentBy: round.sentById ? { id: round.sentById, name: names.get(round.sentById) ?? null } : null,
    dueAt: round.dueAt,
    note: round.note,
    completedAt: round.completedAt,
    closedAt: round.closedAt,
    closeReason: round.closeReason,
    approverIds: round.approverIds || [],
    decisions: views,
    approved: (round.approverIds || []).filter((id) => validApprove.has(id)).length,
    total: (round.approverIds || []).length,
    waitingOn: (round.approverIds || [])
      .filter((id) => !validApprove.has(id))
      .map((id) => ({ userId: id, name: names.get(id) ?? id })),
    ...(withChanges ? { changeCountSinceStart: changeCount } : {}),
  };
}

async function approvalView(req) {
  const pid = req.params.pid;
  const doc = await loadDoc(prisma, pid, req.params.docId);
  const process = await qdmsGuardOf(prisma, doc.id);
  if (!process) await sweepInvalidations(pid, doc.id);
  const rounds = await prisma.documentApprovalRound.findMany({
    where: { documentId: doc.id },
    orderBy: { no: 'desc' },
    take: 50,
  });
  const current = process ? null : (rounds.find((r) => r.status === 'open') ?? null);
  const rights = rightsFrom(req, doc, current, process);
  const decisions = rounds.length
    ? await prisma.documentApprovalDecision.findMany({
        where: { roundId: { in: rounds.map((r) => r.id) } },
        select: { userId: true },
      })
    : [];
  const names = await userNames([
    doc.ownerId,
    doc.approvalSentById,
    ...(doc.approverIds || []),
    ...rounds.flatMap((r) => [r.sentById, ...(r.approverIds || [])]),
    ...decisions.map((d) => d.userId),
  ]);
  const [policy, pendingAll, deadline, seen] = await Promise.all([
    getApprovalPolicy(prisma, pid),
    pendingCount(prisma, doc.id),
    deadlineOf(prisma, pid, 'document', doc.id),
    readerSight(req, pid, doc, current),
  ]);
  // Tur 3 (9, 17): sayilar okuyanin gordugu bloklardan; goremedigi bekleyenler ayri sayilir.
  const pending = await visiblePendingCount(doc.id, seen.visible);
  const cur = current
    ? await roundView(pid, current, names, { withChanges: true, visible: seen.visible, removedVisible: seen.removed })
    : null;
  const listIds = process ? [] : current ? current.approverIds || [] : doc.approverIds || [];
  const mine = cur?.decisions.find((d) => d.userId === actorOf(req)) ?? null;
  const out = {
    documentId: doc.id,
    code: doc.code,
    title: doc.title,
    rights,
    owner: doc.ownerId ? { id: doc.ownerId, name: names.get(doc.ownerId) ?? null } : null,
    state: rights.completed ? 'completed' : current ? 'open' : 'draft',
    completedAt: doc.approvalCompletedAt ?? null,
    approvers: listIds.map((id) => {
      const d = cur?.decisions.find((x) => x.userId === id) ?? null;
      return {
        id,
        name: names.get(id) ?? id,
        decision: d?.decision ?? null,
        valid: d ? d.valid : null,
        decidedAt: d?.decidedAt ?? null,
      };
    }),
    currentRound: cur,
    pastRounds: [],
    myDecision: mine,
    pendingChangeCount: pending,
    hiddenPendingCount: Math.max(0, pendingAll - pending),
    policy: {
      minApprovers: policy.minApprovers,
      requireFourEyes: policy.requireFourEyes,
      requireSignature: policy.requireSignature,
    },
    // Geriye donuk alanlar.
    sentAt: current?.sentAt ?? null,
    sentBy: cur?.sentBy ?? null,
    approverIds: listIds,
    canManage: rights.canManageApproval,
    currentUserId: actorOf(req),
    minApprovers: policy.minApprovers,
    requireFourEyes: policy.requireFourEyes,
    ...dueView(current ? deadline : null),
  };
  for (const r of rounds.filter((x) => x.status !== 'open')) out.pastRounds.push(await roundView(pid, r, names));
  if (rights.canManagePermissions) {
    const [candidates, { delegationsView }] = await Promise.all([
      candidatesFor(pid),
      import('./approvalDelegation.js'),
    ]);
    const p = participantsOf(doc);
    out.participants = {
      approvers: p.approvers.map((a) => ({ ...a, name: names.get(a.userId) ?? a.userId })),
      editors: p.editors.map((id) => ({ userId: id, name: names.get(id) ?? id })),
    };
    out.candidates = candidates;
    out.delegations = await delegationsView(prisma, pid, doc.id);
  }
  return out;
}

/** Okuyanin gordugu bloklar ve (since tur gonderimi) kaldirildigini gorebildigi bloklar. */
async function readerSight(req, pid, doc, round) {
  const { loadDocumentNodes } = await import('./specDocuments.js');
  const visible = new Set((await loadDocumentNodes(req, doc.id, { withItems: false })).map((n) => n.id));
  const removed = new Set();
  if (round)
    for (const { x } of await removedAuditEntries(pid, doc, round.sentAt, req.auth?.clearanceLevel ?? 1))
      if (x.id) removed.add(x.id);
  return { visible, removed };
}

async function visiblePendingCount(docId, visible) {
  const rows = await prisma.documentPendingChange.findMany({
    where: { documentId: docId, status: 'pending' },
    select: { nodeId: true },
  });
  return rows.filter((p) => visible.has(p.nodeId)).length;
}

async function roundDetail(req) {
  const pid = req.params.pid;
  const doc = await loadDoc(prisma, pid, req.params.docId);
  const round = await prisma.documentApprovalRound.findFirst({
    where: { id: String(req.params.roundId), documentId: doc.id },
  });
  if (!round) throw bad('Onay turu bulunamadı.', 404, 'ROUND_NOT_FOUND');
  const decisions = await prisma.documentApprovalDecision.findMany({ where: { roundId: round.id } });
  const names = await userNames([
    round.sentById,
    round.closedById,
    ...(round.approverIds || []),
    ...decisions.map((d) => d.userId),
  ]);
  const seen = await readerSight(req, pid, doc, round);
  const view = await roundView(pid, round, names, {
    withChanges: round.status === 'open',
    visible: seen.visible,
    removedVisible: seen.removed,
  });
  const changes = await changesSince(req, pid, doc, {
    kind: 'round',
    at: round.sentAt,
    label: `Tur ${round.no}`,
    round,
  });
  // Tur 3 (9): surum anlik goruntuleri yalniz okuyanin gordugu (ya da kaldirildigini gorebildigi) bloklarla.
  const only = (snap) =>
    snap && typeof snap === 'object'
      ? Object.fromEntries(Object.entries(snap).filter(([id]) => seen.visible.has(id) || seen.removed.has(id)))
      : snap;
  return {
    ...view,
    closedBy: round.closedById ? { id: round.closedById, name: names.get(round.closedById) ?? null } : null,
    startVersions: only(round.startVersions),
    endVersions: only(round.endVersions),
    changes,
  };
}

// ---------------------------------------------------------------------------
//  Degisiklik izleme
// ---------------------------------------------------------------------------
const FIELD_LABELS = {
  title: 'Başlık',
  description: 'Açıklama',
  field: 'Alan',
  attributes: 'Öznitelikler',
  plannedVerificationMethod: 'Planlanan doğrulama yöntemi',
  componentId: 'Bileşen',
  relatedDocuments: 'İlgili dokümanlar',
  preconditions: 'Ön koşullar',
  verificationMethod: 'Doğrulama yöntemi',
  steps: 'Adımlar',
  heading: 'Başlık',
  body: 'Metin',
  clauseNo: 'Madde numarası',
  kind: 'Tür',
  structure: 'Yapı',
};
const KIND_FIELDS = {
  requirement: [
    'title',
    'description',
    'field',
    'plannedVerificationMethod',
    'componentId',
    'relatedDocuments',
    'attributes',
  ],
  testcase: ['title', 'description', 'field', 'preconditions', 'verificationMethod', 'steps', 'attributes'],
  documentNode: ['heading', 'body', 'clauseNo', 'kind'],
};
const HTML_FIELDS = new Set(['description', 'body', 'preconditions']);
// Attributes and steps are compared as text. Show what a reader sees, with a mark
// where a formatted field holds a picture.
const asText = (v, marks) => {
  const seen = (value) => tadVisibleText(value, marks);
  if (v == null) return '';
  if (typeof v === 'string') return seen(v);
  if (Array.isArray(v))
    return v
      .map((s) =>
        typeof s === 'object' && s ? [seen(s.action), seen(s.expected)].filter(Boolean).join(' → ') : String(s),
      )
      .join('\n');
  return JSON.stringify(v);
};
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** `namesOnly`: yalnız değişen alanların adı. Döküm binlerce satırda metin farkı hesaplamaz. */
export function fieldDiffs(kind, before, after, { namesOnly = false } = {}) {
  const out = [];
  const diff = (a, b, html) =>
    namesOnly ? {} : { ops: wordDiff(a, b, { html }).ops.map((o) => ({ op: o.op, text: o.text })) };
  const marks = tadMarks();
  for (const f of KIND_FIELDS[kind] || []) {
    if (f === 'attributes') {
      const a = before?.attributes || {};
      const b = after?.attributes || {};
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (same(a[k], b[k])) continue;
        out.push({
          field: `attributes.${k}`,
          label: k,
          ...diff(asText(a[k], marks), asText(b[k], marks), false),
        });
      }
      continue;
    }
    if (same(before?.[f], after?.[f])) continue;
    const html = HTML_FIELDS.has(f);
    const text = html ? (v) => v ?? '' : (v) => asText(v, marks);
    out.push({
      field: f,
      label: FIELD_LABELS[f] ?? f,
      ...diff(text(before?.[f]), text(after?.[f]), html),
    });
  }
  return out;
}

async function sinceOf(req, pid, doc, raw) {
  const s = typeof raw === 'string' && raw ? raw : 'round';
  if (s === 'round' || s.startsWith('round:')) {
    const id = s.startsWith('round:') ? s.slice(6) : null;
    const round = id
      ? await prisma.documentApprovalRound.findFirst({ where: { id, documentId: doc.id } })
      : ((await openRoundOf(prisma, doc.id)) ??
        (await prisma.documentApprovalRound.findFirst({ where: { documentId: doc.id }, orderBy: { no: 'desc' } })));
    if (round) return { kind: 'round', at: round.sentAt, label: `Tur ${round.no} gönderildiğinden beri`, round };
    return { kind: 'round', at: doc.createdAt, label: 'Doküman oluşturulduğundan beri' };
  }
  if (s === 'lastApproval') {
    const r = await prisma.documentApprovalRound.findFirst({
      where: { documentId: doc.id, status: 'completed' },
      orderBy: { completedAt: 'desc' },
    });
    if (r) return { kind: 'lastApproval', at: r.completedAt, label: `Son onaydan (tur ${r.no}) beri` };
    return { kind: 'lastApproval', at: doc.createdAt, label: 'Doküman oluşturulduğundan beri' };
  }
  if (s === 'visit') {
    const v = await prisma.documentVisit.findUnique({
      where: { documentId_userId: { documentId: doc.id, userId: actorOf(req) } },
    });
    const at = v?.previousAt ?? null;
    return at
      ? { kind: 'visit', at, label: 'Son bakışınızdan beri' }
      : { kind: 'visit', at: doc.createdAt, label: 'Doküman oluşturulduğundan beri' };
  }
  if (s.startsWith('baseline:')) {
    const b = await prisma.projectSnapshot.findFirst({
      where: { id: s.slice(9), projectId: pid },
      select: { createdAt: true, name: true, documentVersionLabel: true },
    });
    if (!b) throw bad('Baseline bulunamadı.', 404, 'BASELINE_NOT_FOUND');
    return { kind: 'baseline', at: b.createdAt, label: `${b.documentVersionLabel || b.name} baseline'ından beri` };
  }
  const t = new Date(s);
  if (Number.isNaN(t.getTime()))
    throw bad('since round | lastApproval | visit | baseline:<id> | ISO tarih olmalıdır.', 400, 'INVALID_FIELD');
  return { kind: 'date', at: t, label: `${localMinute(t)} tarihinden beri` };
}

/** Kaldirilan blok izinin eylemleri: blok silme ve belgedeki maddenin cop kutusuna atilmasi. */
const REMOVAL_ACTIONS = ['NODE_DELETE', 'NODE_ITEM_TRASHED'];

/**
 * Tur 3 (5): kaldirilan bloklarin denetim izi. Belge satiri (belgenin etiketi) belgenin seviyesini
 * asan bloklari yalniz kimlik + etiketle tasir; asanlarin ayrintisi AYRI bir satirda, en yuksek
 * blok etiketiyle saklanir (entityId bos: etiket tetigi degistirmez; belge kimligi newValue'da).
 * entries: [{ id, kind, heading, body, parentNodeId, sortKey, requirementId, testCaseId, code, title, clearanceLevel }]
 */
export async function writeRemovalAuditTx(tx, pid, doc, entries, { action = 'NODE_DELETE', actor, reason, message }) {
  const docLevel = doc.clearanceLevel ?? 1;
  const hidden = entries.filter((x) => (x.clearanceLevel ?? 1) > docLevel);
  await audit(tx, pid, {
    action,
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor,
    reason: reason ?? null,
    oldValue: JSON.stringify(
      entries.map((x) =>
        (x.clearanceLevel ?? 1) > docLevel ? { id: x.id, redacted: true, clearanceLevel: x.clearanceLevel } : x,
      ),
    ),
    message,
  });
  if (!hidden.length) return;
  const level = Math.max(...hidden.map((x) => x.clearanceLevel ?? 1));
  await tx.$executeRaw`
    INSERT INTO "AuditLog" (id, "projectId", action, "entityType", "entityId", "textId", field, "oldValue", "newValue",
                            message, reason, actor, "clearanceLevel", "createdAt")
    VALUES (gen_random_uuid()::text, ${pid}, ${action}, 'spec-document', NULL, ${doc.code}, 'documentId',
            ${JSON.stringify(hidden)}, ${doc.id}, ${`${doc.code}: gizli içerik ayrıntısı (${hidden.length}).`},
            ${reason ?? null}, ${actor ?? null}, ${level}, now())`;
}

/** Okuyanin gorebildigi kaldirilan blok kayitlari (since sonrasi). */
export async function removedAuditEntries(pid, doc, at, level) {
  const rows = await elevated(() =>
    prisma.auditLog.findMany({
      where: {
        projectId: pid,
        action: { in: REMOVAL_ACTIONS },
        createdAt: { gt: at },
        clearanceLevel: { lte: level },
        OR: [{ entityId: doc.id }, { entityId: null, field: 'documentId', newValue: doc.id }],
      },
      orderBy: { createdAt: 'asc' },
      select: { oldValue: true, actor: true, createdAt: true, action: true },
    }),
  );
  const out = [];
  for (const r of rows) {
    let list;
    try {
      list = JSON.parse(r.oldValue || '[]');
    } catch {
      list = [];
    }
    for (const x of Array.isArray(list) ? list : []) {
      if (!x || x.redacted || (x.clearanceLevel ?? 1) > level) continue;
      out.push({ x, r });
    }
  }
  return out;
}

/**
 * Belgedeki degisiklikler (okuyanin gizlilik ve okuma izniyle). Blok basina: eklendi / kaldirildi /
 * tasindi / degisti, alan farki (noktalama duzeyi), duzenlemeler ve bekleyen degisiklikler.
 */
export async function changesSince(req, pid, doc, since, { userId = null, onlyNodeId = null } = {}) {
  const at = since.at;
  const level = req.auth?.clearanceLevel ?? 1;
  const { loadDocumentNodes } = await import('./specDocuments.js');
  const all = (await loadDocumentNodes(req, doc.id, { withItems: true })).filter(
    (n) => !onlyNodeId || n.id === onlyNodeId,
  );
  // Tur 3 (2): maddesi cop kutusundaki blok kaldirilmis sayilir (NODE_ITEM_TRASHED izinden okunur).
  const itemIds0 = all.map((n) => n.requirementId || n.testCaseId).filter(Boolean);
  const trashed = itemIds0.length
    ? new Set(
        (
          await elevated(
            () => prisma.$queryRaw`
              SELECT id FROM "Requirement" WHERE id = ANY(${itemIds0}::text[]) AND "deletedAt" IS NOT NULL
              UNION ALL SELECT id FROM "TestCase" WHERE id = ANY(${itemIds0}::text[]) AND "deletedAt" IS NOT NULL`,
          )
        ).map((r) => r.id),
      )
    : new Set();
  const nodes = all.filter((n) => !trashed.has(n.requirementId || n.testCaseId));
  const visibleIds = new Set(nodes.map((n) => n.id));
  const itemOf = (n) => n.requirementId || n.testCaseId || null;
  const ids = [...nodes.map((n) => n.id), ...nodes.map(itemOf).filter(Boolean)];
  const after = ids.length
    ? await elevated(() =>
        prisma.itemVersion.findMany({
          where: { projectId: pid, itemId: { in: ids }, changedAt: { gt: at }, clearanceLevel: { lte: level } },
          orderBy: [{ itemId: 'asc' }, { version: 'asc' }],
        }),
      )
    : [];
  const touched = [...new Set(after.map((v) => v.itemId))];
  const baseRows = touched.length
    ? await prisma.$queryRaw`
        SELECT DISTINCT ON ("itemKind", "itemId") "itemKind", "itemId", version, data, "contentHash"
          FROM "ItemVersion"
         WHERE "projectId" = ${pid} AND "itemId" = ANY(${touched}::text[]) AND "changedAt" <= ${at}
         ORDER BY "itemKind", "itemId", version DESC`
    : [];
  const base = new Map(baseRows.map((r) => [r.itemId, r]));
  const versionsBy = new Map();
  for (const v of after) {
    if (!versionsBy.has(v.itemId)) versionsBy.set(v.itemId, []);
    versionsBy.get(v.itemId).push(v);
  }
  const moves = nodes.length
    ? await elevated(() =>
        prisma.auditLog.findMany({
          where: {
            projectId: pid,
            action: 'NODE_MOVE',
            entityId: { in: nodes.map((n) => n.id) },
            createdAt: { gt: at },
          },
          orderBy: { createdAt: 'asc' },
          select: { entityId: true, oldValue: true, actor: true, createdAt: true },
        }),
      )
    : [];
  const firstMove = new Map();
  for (const m of moves) if (!firstMove.has(m.entityId)) firstMove.set(m.entityId, m);
  const removedAudits = onlyNodeId ? [] : await removedAuditEntries(pid, doc, at, level);
  // Tur 3 (9): okuyanin goremedigi blogun bekleyeni sayilmaz.
  const pendingRows = (
    await prisma.documentPendingChange.findMany({
      where: { documentId: doc.id, status: 'pending', ...(onlyNodeId ? { nodeId: onlyNodeId } : {}) },
      orderBy: { firstAt: 'asc' },
    })
  ).filter((p) => visibleIds.has(p.nodeId));
  const allUserIds = new Set([
    ...after.map((v) => v.changedBy),
    ...moves.map((m) => m.actor),
    ...removedAudits.map((m) => m.r.actor),
    ...pendingRows.flatMap((p) => p.authorIds || []),
  ]);
  const names = await userNames([...allUserIds]);
  const authorCount = new Map();
  const bump = (uid) => uid && authorCount.set(uid, (authorCount.get(uid) || 0) + 1);
  const pendingBy = new Map();
  for (const p of pendingRows) {
    if (!pendingBy.has(p.nodeId)) pendingBy.set(p.nodeId, []);
    pendingBy.get(p.nodeId).push({
      id: p.id,
      field: p.field,
      kind: p.kind,
      status: p.status,
      authors: (p.authorIds || []).map((id) => ({ userId: id, name: names.get(id) ?? id })),
      firstAt: p.firstAt,
      lastAt: p.lastAt,
    });
  }
  const blocks = [];
  for (const n of nodes) {
    const itemId = itemOf(n);
    const itemKind = n.requirementId ? 'requirement' : n.testCaseId ? 'testcase' : null;
    const nv = versionsBy.get(n.id) || [];
    const iv = itemId ? versionsBy.get(itemId) || [] : [];
    const nodeBase = base.get(n.id);
    const added = nv.length > 0 && !nodeBase;
    const fields = [];
    if (!added) {
      if (nv.length && nodeBase) {
        const lastData = nv[nv.length - 1].data;
        if (nv[nv.length - 1].contentHash !== nodeBase.contentHash)
          fields.push(
            ...fieldDiffs('documentNode', nodeBase.data, lastData).map((f) => ({
              ...f,
              authors: fieldAuthors(f.field, nodeBase.data, nv, names),
            })),
          );
      }
      if (iv.length) {
        const ib = base.get(itemId);
        const last = iv[iv.length - 1];
        if (!ib || last.contentHash !== ib.contentHash)
          fields.push(
            ...fieldDiffs(itemKind, ib?.data ?? {}, last.data).map((f) => ({
              ...f,
              authors: fieldAuthors(f.field, ib?.data ?? {}, iv, names),
            })),
          );
      }
    }
    const mv = firstMove.get(n.id);
    let from = null;
    if (mv && !added) {
      try {
        from = JSON.parse(mv.oldValue || 'null');
      } catch {
        from = null;
      }
      if (from && from.parentNodeId === n.parentNodeId && from.sortKey === n.sortKey) from = null;
    }
    const pending = pendingBy.get(n.id) || [];
    // Tur 3 (c): bekleyen alanin yazarlari bekleyen kaydin yazarlaridir.
    for (const f of fields) {
      const p = pending.find((x) => x.field === f.field && x.kind === 'content');
      if (p) f.authors = p.authors.map((a) => ({ id: a.userId, name: a.name, at: p.lastAt }));
    }
    const change = added ? 'added' : fields.length ? 'changed' : from ? 'moved' : null;
    if (!change && !pending.length) continue;
    const edits = [...nv, ...iv]
      .sort((a, b) => a.changedAt - b.changedAt)
      .map((v) => ({
        version: v.version,
        itemKind: v.itemKind,
        at: v.changedAt,
        userId: v.changedBy,
        name: v.changedBy ? (names.get(v.changedBy) ?? null) : null,
        note: v.changeNote,
        source: v.source,
      }));
    if (mv)
      edits.push({
        version: null,
        itemKind: 'move',
        at: mv.createdAt,
        userId: mv.actor,
        name: names.get(mv.actor) ?? null,
        note: null,
        source: 'move',
      });
    if (
      userId &&
      !edits.some((e) => e.userId === userId) &&
      !pending.some((p) => p.authors.some((a) => a.userId === userId))
    )
      continue;
    for (const e of edits) bump(e.userId);
    const item = n.requirement || n.testCase || null;
    blocks.push({
      nodeId: n.id,
      kind: n.kind,
      itemType: itemKind,
      itemId,
      code: item?.text_id ?? n.clauseNo ?? null,
      title: item?.title ?? n.heading ?? null,
      change: change ?? 'pending',
      fields,
      edits,
      from: from ? { parentNodeId: from.parentNodeId ?? null, sortKey: from.sortKey ?? null } : null,
      to: from ? { parentNodeId: n.parentNodeId, sortKey: n.sortKey } : null,
      removedSnapshot: null,
      pending,
    });
  }
  const removedSeen = new Set();
  for (const { x, r } of removedAudits) {
    {
      if (x.id && (visibleIds.has(x.id) || removedSeen.has(x.id))) continue;
      if (x.id) removedSeen.add(x.id);
      if (userId && r.actor !== userId) continue;
      bump(r.actor);
      blocks.push({
        nodeId: x.id ?? null,
        kind: x.kind,
        itemType: x.requirementId ? 'requirement' : x.testCaseId ? 'testcase' : null,
        itemId: x.requirementId || x.testCaseId || null,
        code: x.code ?? null,
        title: x.title ?? x.heading ?? null,
        change: 'removed',
        fields: [],
        edits: [
          {
            version: null,
            itemKind: 'remove',
            at: r.createdAt,
            userId: r.actor,
            name: names.get(r.actor) ?? null,
            note: null,
            source: 'remove',
          },
        ],
        from:
          x.parentNodeId !== undefined ? { parentNodeId: x.parentNodeId ?? null, sortKey: x.sortKey ?? null } : null,
        to: null,
        removedSnapshot: {
          kind: x.kind,
          heading: x.heading ?? null,
          body: x.body ?? null,
          code: x.code ?? null,
          title: x.title ?? null,
        },
        pending: [],
      });
    }
  }
  return {
    since: { kind: since.kind, at, label: since.label },
    authors: [...authorCount].map(([id, count]) => ({ userId: id, name: names.get(id) ?? id, count })),
    blocks,
    total: blocks.length,
    pendingChangeCount: pendingRows.length,
    // Tur 3 (c): since sonrasi baskasinin degistirdigi blok sayisi (yalniz bekleyeni olan bloklar haric).
    othersSinceCount: blocks.filter(
      (b) => b.change !== 'pending' && b.edits.some((e) => e.userId && e.userId !== actorOf(req)),
    ).length,
  };
}

/** Tur 3 (c): alanin since sonrasi yazarlari (surumleri sirayla yuruyerek; kisi basina son an). */
function fieldAuthors(field, baseData, versions, names) {
  const get = field.startsWith('attributes.') ? (d) => d?.attributes?.[field.slice(11)] : (d) => d?.[field];
  const by = new Map();
  let prev = baseData;
  for (const v of versions) {
    if (!same(get(prev), get(v.data)) && v.changedBy)
      by.set(v.changedBy, { id: v.changedBy, name: names.get(v.changedBy) ?? null, at: v.changedAt });
    prev = v.data;
  }
  return [...by.values()];
}

async function changesRoute(req) {
  const pid = req.params.pid;
  const doc = await loadDoc(prisma, pid, req.params.docId);
  const since = await sinceOf(req, pid, doc, req.query.since);
  const userId = typeof req.query.userId === 'string' && req.query.userId ? req.query.userId : null;
  return changesSince(req, pid, doc, since, { userId });
}

async function visit(req) {
  const pid = req.params.pid;
  const doc = await loadDoc(prisma, pid, req.params.docId);
  const userId = actorOf(req);
  const prev = await prisma.documentVisit.findUnique({ where: { documentId_userId: { documentId: doc.id, userId } } });
  const now = new Date();
  const row = await prisma.documentVisit.upsert({
    where: { documentId_userId: { documentId: doc.id, userId } },
    create: { projectId: pid, documentId: doc.id, userId, visitedAt: now, previousAt: null },
    update: { visitedAt: now, previousAt: prev?.visitedAt ?? null },
  });
  return { visitedAt: row.visitedAt, previousAt: row.previousAt };
}

/**
 * Kararla yazılan not kullanıcının gerekçesidir. Kapsama işlem açılmadan yazılır, çünkü veritabanı
 * kapısı gerekçeyi işlemin başında okur. Not yoksa isteğin kendi gerekçesi kullanılır.
 */
function decisionReason(note) {
  if (isMeaningfulReason(note) && !scopeReason()) setScopeValue('changeReason', note.slice(0, 500));
  return note || scopeReason();
}

/** Bir maddenin / blogun bir alanini (ya da tumunu) since noktasindaki icerige dondurur. */
async function revertChange(req) {
  const pid = req.params.pid;
  const b = req.body || {};
  const doc = await loadDoc(prisma, pid, req.params.docId);
  await assertQdmsEdit(prisma, doc, req.auth?.userId);
  const since = await sinceOf(req, pid, doc, b.since);
  let node = null;
  if (typeof b.nodeId === 'string' && b.nodeId)
    node = await prisma.documentNode.findFirst({ where: { id: b.nodeId, documentId: doc.id } });
  else if (typeof b.itemId === 'string' && b.itemId)
    node = await prisma.documentNode.findFirst({
      where: { documentId: doc.id, OR: [{ requirementId: b.itemId }, { testCaseId: b.itemId }] },
    });
  if (!node) throw bad('İçerik bulunamadı.', 404, 'NODE_NOT_FOUND');
  const field = typeof b.field === 'string' && b.field ? b.field : null;
  const kind = node.requirementId ? 'requirement' : node.testCaseId ? 'testcase' : 'documentNode';
  const id = node.requirementId || node.testCaseId || node.id;
  const [baseRow] = await prisma.$queryRaw`
    SELECT data FROM "ItemVersion" WHERE "projectId" = ${pid} AND "itemId" = ${id} AND "changedAt" <= ${since.at}
     ORDER BY version DESC LIMIT 1`;
  if (!baseRow)
    throw bad('Bu içerik o noktadan sonra eklendi. Geri almak için içeriği kaldırın.', 409, 'REVERT_ADDED_BLOCK');
  const model =
    kind === 'requirement' ? prisma.requirement : kind === 'testcase' ? prisma.testCase : prisma.documentNode;
  const current = await model.findFirst({ where: { id, projectId: pid } });
  if (!current) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
  const oldData = field ? { ...current, [field]: baseRow.data?.[field] ?? null } : baseRow.data;
  if (field?.startsWith('attributes.')) {
    const key = field.slice(11);
    oldData.attributes = { ...(current.attributes || {}), [key]: baseRow.data?.attributes?.[key] ?? null };
    delete oldData[field];
  }
  const { body, notReverted } = await revertBodyFor(prisma, pid, kind, oldData, current);
  if (!Object.keys(body).length) return { reverted: false, notReverted };
  const note = decisionReason(optString(b.note, 'Not', 500));
  // Sistemin yazdığı "… içeriğe dönüldü." metni gerekçe sayılmaz, bu yüzden kural önceden aranır.
  if (!note) await projectTx(pid, (tx) => assertReviewReasonTx(tx, doc.id));
  const result = await itemUpdater(kind)(
    req,
    pid,
    id,
    { ...body, changeNote: note || `${since.label} içeriğe dönüldü.` },
    {
      versionSource: 'revert',
      ...(kind === 'documentNode' ? { documentId: doc.id } : {}),
    },
  );
  if (result?.post) await result.post();
  return { reverted: Boolean(result?.changed), fields: Object.keys(body), notReverted };
}

// ---------------------------------------------------------------------------
//  Bekleyen degisiklikler (tasarim 5.1)
// ---------------------------------------------------------------------------
const pendingView = (p, names) => ({
  id: p.id,
  nodeId: p.nodeId,
  itemType: p.itemType,
  itemId: p.itemId,
  field: p.field,
  kind: p.kind,
  status: p.status,
  authors: (p.authorIds || []).map((id) => ({ userId: id, name: names.get(id) ?? id })),
  firstAt: p.firstAt,
  lastAt: p.lastAt,
  decidedBy: p.decidedById ? { id: p.decidedById, name: names.get(p.decidedById) ?? null } : null,
  decidedAt: p.decidedAt,
  note: p.note,
});

async function pendingList(req) {
  const pid = req.params.pid;
  const doc = await loadDoc(prisma, pid, req.params.docId);
  const status = typeof req.query.status === 'string' ? req.query.status : 'pending';
  const rows = await prisma.documentPendingChange.findMany({
    where: { documentId: doc.id, ...(status === 'all' ? {} : { status }) },
    orderBy: { firstAt: 'asc' },
    take: 2000,
  });
  // Okuyanin goremedigi blogun bekleyen degisikligi listelenmez.
  const { loadDocumentNodes } = await import('./specDocuments.js');
  const visible = new Set((await loadDocumentNodes(req, doc.id, { withItems: false })).map((n) => n.id));
  // Tur 3 (10): gorunurluk her durumda uygulanir. Blogu artik olmayan kayit (kaldirilan / reddedilen
  // ekleme): blogun ve maddesinin son bilinen etiketi (ItemVersion) okuyanin seviyesini asmamali;
  // etiketi bilinmeyen kayit gosterilmez. Blok hala varsa ama gorunmuyorsa gosterilmez.
  const level = req.auth?.clearanceLevel ?? 1;
  const gone = [...new Set(rows.filter((p) => !visible.has(p.nodeId)).map((p) => p.nodeId))];
  const existing = gone.length
    ? new Set((await prisma.$queryRaw`SELECT id FROM "DocumentNode" WHERE id = ANY(${gone}::text[])`).map((r) => r.id))
    : new Set();
  const goneIds = [
    ...new Set(
      rows
        .filter((p) => gone.includes(p.nodeId))
        .flatMap((p) => [p.nodeId, p.itemId])
        .filter(Boolean),
    ),
  ];
  const labels = new Map();
  if (goneIds.length) {
    const lv = await prisma.$queryRaw`
      SELECT "itemId", MAX("clearanceLevel")::int AS level FROM "ItemVersion"
       WHERE "projectId" = ${pid} AND "itemId" = ANY(${goneIds}::text[]) GROUP BY "itemId"`;
    for (const r of lv) labels.set(r.itemId, r.level);
    const items = await prisma.$queryRaw`
      SELECT id, "clearanceLevel" AS level FROM "Requirement" WHERE id = ANY(${goneIds}::text[])
      UNION ALL SELECT id, "clearanceLevel" FROM "TestCase" WHERE id = ANY(${goneIds}::text[])`;
    for (const r of items) labels.set(r.id, Math.max(labels.get(r.id) ?? 1, r.level));
  }
  const goneVisible = (p) => {
    if (existing.has(p.nodeId)) return false;
    const ls = [p.nodeId, p.itemId].filter((id) => labels.has(id)).map((id) => labels.get(id));
    return ls.length > 0 && Math.max(...ls) <= level;
  };
  const names = await userNames(rows.flatMap((p) => [...(p.authorIds || []), p.decidedById]));
  const list = rows
    .filter((p) => visible.has(p.nodeId) || (p.status !== 'pending' && goneVisible(p)))
    .map((p) => pendingView(p, names));
  return { changes: list, total: list.length };
}

/** Önceki konumun üst düğümü tür değiştirmiş, kaldırılmış ya da taşınmış olabilir. */
async function canRestoreUnder(tx, node, parentId, removed = null) {
  if (!parentId) return true;
  const { MAX_NODE_DEPTH } = await import('./specDocuments.js');
  const level = currentClearance() ?? 1;
  const chain = await tx.$queryRaw`
    WITH RECURSIVE ancestors AS (
      SELECT id, kind, "parentNodeId" FROM "DocumentNode"
       WHERE "documentId" = ${node.documentId} AND id = ${parentId} AND "clearanceLevel" <= ${level}
      UNION
      SELECT n.id, n.kind, n."parentNodeId" FROM "DocumentNode" n
       JOIN ancestors a ON n.id = a."parentNodeId"
       WHERE n."documentId" = ${node.documentId} AND n."clearanceLevel" <= ${level}
    )
    SELECT id, kind, "parentNodeId" FROM ancestors`;
  const parent = chain.find((entry) => entry.id === parentId);
  if (
    !parent ||
    chain.length > MAX_NODE_DEPTH ||
    !['heading', 'requirement', 'clause', 'testItem'].includes(parent.kind)
  )
    return false;
  if (node.kind === 'heading' && parent.kind !== 'heading') return false;
  return (
    chain.some((entry) => !entry.parentNodeId) &&
    chain.every((entry) => entry.id !== node.id && !removed?.has(entry.id))
  );
}

async function restorePositionTx(tx, req, pid, doc, node, pos) {
  const { siblings } = await import('./specDocuments.js');
  const { keyAfter } = await import('./sortKey.js');
  const desiredParent = pos?.parentNodeId ?? null;
  const canRestore = await canRestoreUnder(tx, node, desiredParent);
  const parentNodeId = canRestore ? desiredParent : null;
  let sortKey = canRestore ? pos?.sortKey : null;
  if (!sortKey) {
    const list = await siblings(tx, node.documentId, parentNodeId);
    sortKey = list.length ? keyAfter(list[list.length - 1].sortKey) : 'i';
  }
  await tx.documentNode.update({ where: { id: node.id }, data: { parentNodeId, sortKey } });
  if (parentNodeId === node.parentNodeId && sortKey === node.sortKey) return;
  // Kayıtsız kalırsa geçmişe bakma bu içeriği yanlış yerde gösterir.
  await audit(tx, pid, {
    action: 'NODE_MOVE',
    entityType: 'document-node',
    entityId: node.id,
    textId: doc.code,
    actor: actorOf(req),
    field: 'parentNodeId,sortKey',
    oldValue: JSON.stringify({ parentNodeId: node.parentNodeId, sortKey: node.sortKey }),
    newValue: JSON.stringify({ parentNodeId, sortKey }),
    message: `Taşıma geri alındı, içerik eski yerine döndü (${doc.code}).`,
  });
}

/**
 * Tur 3 (6): reddedilen / geri cekilen eklemenin alt agacinda, kendisi bekleyen ekleme OLMAYAN (onceden var
 * olan, sonradan alta tasinmis) bloklar silinmeden once cikarilir: acik turun baslangic yerine (ust blok
 * hala varsa ve silinecek alt agacta degilse), yoksa kaldirilan blogun ustune, onun yerine.
 */
async function rescueChildrenTx(tx, req, pid, doc, root) {
  const { keyBetween, keyAfter } = await import('./sortKey.js');
  const { siblings } = await import('./specDocuments.js');
  const added = new Set(
    (
      await tx.documentPendingChange.findMany({
        where: { documentId: doc.id, kind: 'added', status: 'pending' },
        select: { nodeId: true },
      })
    ).map((x) => x.nodeId),
  );
  added.add(root.id);
  const doomed = new Set([root.id]);
  const rescue = [];
  let frontier = [root.id];
  while (frontier.length) {
    const kids = await tx.documentNode.findMany({ where: { parentNodeId: { in: frontier } } });
    frontier = [];
    for (const k of kids) {
      if (doomed.has(k.id)) continue;
      if (added.has(k.id)) {
        doomed.add(k.id);
        frontier.push(k.id);
      } else rescue.push(k);
    }
  }
  if (!rescue.length) return;
  await assertEditableManyOf(tx, rescue, req.auth.userId);
  const round = await openRoundOf(tx, doc.id);
  const start = round?.startVersions || {};
  const anchor = { key: root.sortKey };
  for (const k of rescue) {
    // Baslangic yeri: acik turun anlik goruntusu; yoksa blogu alta tasiyan son tasimanin eski yeri.
    let s = start[k.id];
    if (!s || !(await canRestoreUnder(tx, k, s.parentNodeId, doomed))) {
      s = null;
      const mv = await tx.auditLog.findFirst({
        where: { projectId: pid, action: 'NODE_MOVE', entityId: k.id },
        orderBy: { createdAt: 'desc' },
        select: { oldValue: true },
      });
      let previous;
      try {
        previous = JSON.parse(mv?.oldValue || 'null');
      } catch {
        /* eski bicim: yok say */
      }
      if (
        previous &&
        typeof previous === 'object' &&
        (previous.parentNodeId == null || typeof previous.parentNodeId === 'string') &&
        (await canRestoreUnder(tx, k, previous.parentNodeId, doomed))
      )
        s = {
          parentNodeId: previous.parentNodeId ?? null,
          sortKey: typeof previous.sortKey === 'string' ? previous.sortKey : null,
        };
    }
    const parentNodeId = s
      ? (s.parentNodeId ?? null)
      : (await canRestoreUnder(tx, k, root.parentNodeId, doomed))
        ? (root.parentNodeId ?? null)
        : null;
    let sortKey = null;
    if (s?.sortKey) {
      const taken = (await siblings(tx, doc.id, parentNodeId)).some((x) => x.sortKey === s.sortKey && x.id !== k.id);
      sortKey = taken ? null : s.sortKey;
    }
    if (!sortKey) {
      const list = (await siblings(tx, doc.id, parentNodeId)).filter((x) => !doomed.has(x.id));
      const atRoot = (parentNodeId ?? null) === (root.parentNodeId ?? null);
      // Kaldirilan blogun yerine (sirayla); baska ust altinda sona.
      const anchorKey = atRoot ? anchor.key : list.length ? list[list.length - 1].sortKey : null;
      const next = atRoot ? list.find((x) => x.sortKey > anchorKey) : null;
      sortKey = anchorKey ? (next ? keyBetween(anchorKey, next.sortKey) : keyAfter(anchorKey)) : 'i';
      if (atRoot) anchor.key = sortKey;
    }
    await tx.documentNode.update({ where: { id: k.id }, data: { parentNodeId, sortKey } });
    await audit(tx, pid, {
      action: 'NODE_MOVE',
      entityType: 'document-node',
      entityId: k.id,
      textId: doc.code,
      actor: actorOf(req),
      field: 'parentNodeId,sortKey',
      oldValue: JSON.stringify({ parentNodeId: k.parentNodeId, sortKey: k.sortKey }),
      newValue: JSON.stringify({ parentNodeId, sortKey }),
      message: `Reddedilen eklemenin altındaki içerik yerine döndü (${doc.code}).`,
    });
  }
}

async function assertEditableManyOf(tx, nodes, userId) {
  const { assertEditableMany } = await import('./editLocks.js');
  await assertEditableMany(
    tx,
    'documentNode',
    nodes.map((n) => n.id),
    userId,
  );
}

/** Reddet / geri cek: son kabul edilmis icerigi normal guncelleme yolundan geri yukler. */
async function restorePendingTx(tx, req, pid, p, note) {
  // Aşağıdaki hazır metinler gerekçe değildir, kural onlardan önce aranır.
  await assertReviewReasonTx(tx, p.documentId, note);
  await tx.$executeRaw`SELECT set_config('gitsis.pending_skip', 'on', true)`;
  try {
    if (p.kind === 'added') {
      const node = await tx.documentNode.findFirst({ where: { id: p.nodeId } });
      if (node) {
        const { deleteNodeSubtreeTx } = await import('./specDocuments.js');
        const doc = await loadDoc(tx, pid, p.documentId);
        // Tur 3 (6): alt agactaki, kendisi bekleyen ekleme olmayan bloklar silinmez; once yerlerine doner.
        await rescueChildrenTx(tx, req, pid, doc, node);
        await deleteNodeSubtreeTx(tx, req, pid, doc, node, {
          reason: note || 'Eklenmesi önerilen içerik reddedildi.',
          system: true,
          checkLocks: true,
        });
      }
    } else if (p.kind === 'moved') {
      const node = await tx.documentNode.findFirst({ where: { id: p.nodeId } });
      if (node) await restorePositionTx(tx, req, pid, await loadDoc(tx, pid, p.documentId), node, p.basePosition);
    } else if (p.kind === 'content') {
      const kind = p.itemType;
      const model = kind === 'requirement' ? tx.requirement : kind === 'testcase' ? tx.testCase : tx.documentNode;
      const current = await model.findFirst({ where: { id: p.itemId } });
      if (current) {
        const oldData = { ...current, [p.field]: p.baseValue ?? null };
        const { body } = await revertBodyFor(tx, pid, kind, oldData, current);
        if (Object.keys(body).length) {
          if (kind === 'documentNode' && p.field === 'kind' && !body.kind) body.kind = p.baseValue;
          await itemUpdater(kind)(
            req,
            pid,
            p.itemId,
            { ...body, changeNote: note || 'Bekleyen değişiklik reddedildi.' },
            { tx, versionSource: 'reject', ...(kind === 'documentNode' ? { documentId: p.documentId } : {}) },
          );
        }
      }
    }
  } finally {
    await tx.$executeRaw`SELECT set_config('gitsis.pending_skip', '', true)`;
  }
}

/** Red sonrasi: icerik onay verilen haliyle ayniysa o onay yeniden gecerli olur. */
async function revalidateTx(tx, pid, docId) {
  const round = await openRoundOf(tx, docId);
  if (!round) return [];
  const rows = await tx.documentApprovalDecision.findMany({
    where: { roundId: round.id, decision: 'approve', invalidatedAt: { not: null } },
  });
  if (!rows.length) return [];
  const digest = await contentDigest(tx, pid, docId);
  const back = rows.filter((r) => r.versionSummary?.digest && r.versionSummary.digest === digest);
  if (back.length) {
    await tx.documentApprovalDecision.updateMany({
      where: { id: { in: back.map((r) => r.id) } },
      data: { invalidatedAt: null, invalidatedReason: null },
    });
    // Bu transaction'da gecersizlenip geri gelen kararin bildirimi yazilmaz.
    const [s] = await tx.$queryRaw`SELECT current_setting('gitsis.round_invalidated', true) AS v`;
    if (s?.v) {
      const keep = String(s.v)
        .split(',')
        .filter((id) => id && !back.some((b) => b.id === id));
      await tx.$executeRaw`SELECT set_config('gitsis.round_invalidated', ${keep.join(',')}, true)`;
    }
  }
  return back.map((r) => r.userId);
}

async function decidePendingTx(tx, req, pid, doc, p, action, note) {
  const actor = actorOf(req);
  if (p.status !== 'pending') throw bad('Bu değişiklik artık bekleyen değil.', 409, 'CHANGE_NOT_PENDING');
  if (action !== 'withdraw' && (p.authorIds || []).includes(actor))
    throw bad('Kendi değişikliğinizi kabul ya da reddedemezsiniz.', 403, 'OWN_CHANGE');
  if (action === 'withdraw' && !(p.authorIds || []).includes(actor))
    throw bad('Yalnız değişikliği yapan geri çekebilir.', 403, 'NOT_CHANGE_AUTHOR');
  let revalidated = [];
  if (action === 'accept') {
    if (p.kind === 'removed') {
      const node = await tx.documentNode.findFirst({ where: { id: p.nodeId } });
      if (node) {
        await assertReviewReasonTx(tx, doc.id, note);
        // Tur 3 (12): kabul onaylanan icerigi degistirir; daha once verilen onaylar duser (tasarim 5.1).
        // Tur 3 (16): baskasinin duzenleme kilidi korunur (423 ITEM_LOCKED).
        const { deleteNodeSubtreeTx } = await import('./specDocuments.js');
        await deleteNodeSubtreeTx(tx, req, pid, doc, node, {
          reason: note || 'Kaldırılması önerilen içerik kaldırıldı.',
          system: true,
          checkLocks: true,
        });
      }
    }
  } else {
    await restorePendingTx(tx, req, pid, p, note);
    revalidated = await revalidateTx(tx, pid, doc.id);
  }
  const status = action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'withdrawn';
  // Kabul edilen silmede satiri tetikleyici 'withdrawn' yapmis olabilir: son karar yazilir.
  await tx.documentPendingChange.update({
    where: { id: p.id },
    data: { status, decidedById: actor, decidedAt: new Date(), note: note || null },
  });
  return { id: p.id, status, revalidated };
}

async function decidePending(req, action) {
  const pid = req.params.pid;
  const doc0 = await loadDoc(prisma, pid, req.params.docId);
  await assertQdmsEdit(prisma, doc0, req.auth?.userId);
  if (action !== 'withdraw' && !isDocumentManager(req, doc0)) throw forbidden();
  const note = decisionReason(optString(req.body?.note ?? undefined, 'Not', 1000) || null);
  const actorName = await authorNameOf(req);
  const out = await projectTx(pid, async (tx) => {
    await assertQdmsEdit(tx, await loadDoc(tx, pid, doc0.id), req.auth?.userId);
    const p = await tx.documentPendingChange.findFirst({
      where: { id: String(req.params.changeId), documentId: doc0.id },
    });
    if (!p) throw bad('Değişiklik bulunamadı.', 404, 'CHANGE_NOT_FOUND');
    const r = await decidePendingTx(tx, req, pid, doc0, p, action, note);
    await afterDecisionsTx(tx, req, pid, doc0, [{ ...p, status: r.status }], action, note, actorName);
    const round = await openRoundOf(tx, doc0.id);
    const completion = round ? await tryCompleteRoundTx(tx, req, pid, round.id) : null;
    return { ...r, completion };
  });
  return { ...out, pendingChangeCount: await pendingCount(prisma, doc0.id) };
}

async function afterDecisionsTx(tx, req, pid, doc, list, action, note, actorName) {
  const actor = actorOf(req);
  const label = { accept: 'kabul edildi', reject: 'reddedildi', withdraw: 'geri çekildi' }[action];
  await audit(tx, pid, {
    action: {
      accept: 'DOCUMENT_CHANGE_ACCEPT',
      reject: 'DOCUMENT_CHANGE_REJECT',
      withdraw: 'DOCUMENT_CHANGE_WITHDRAW',
    }[action],
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor,
    clearanceLevel: doc.clearanceLevel ?? 1,
    ...(note ? { reason: note } : {}),
    newValue: JSON.stringify(list.map((p) => ({ id: p.id, nodeId: p.nodeId, field: p.field, kind: p.kind }))),
    message: `${doc.code}: ${list.length} bekleyen değişiklik ${label}.${note ? ` Not: "${note}"` : ''}`,
  });
  if (action === 'withdraw') return;
  const authors = [...new Set(list.flatMap((p) => p.authorIds || []))];
  if (!authors.length) return;
  await notify(tx, {
    projectId: pid,
    type: action === 'accept' ? 'change_accepted' : 'change_rejected',
    recipients: authors,
    actorId: actor,
    actorName,
    clearanceLevel: doc.clearanceLevel ?? 1,
    title: `${doc.code}: değişikliğiniz ${label}`,
    body: note || doc.title,
    mailLine: `${doc.code} dokümanındaki değişikliğiniz ${actorName} tarafından ${label}.`,
    target: docTarget(pid, doc.id),
    groupKey: `document-change-${action}:${doc.id}`,
  });
}

async function resolvePending(req) {
  const pid = req.params.pid;
  const b = req.body || {};
  const action = b.action;
  if (!['accept', 'reject'].includes(action)) throw bad('action accept | reject olmalıdır.', 400, 'INVALID_FIELD');
  const doc0 = await loadDoc(prisma, pid, req.params.docId);
  await assertQdmsEdit(prisma, doc0, req.auth?.userId);
  if (!isDocumentManager(req, doc0)) throw forbidden();
  const where = { documentId: doc0.id, status: 'pending' };
  if (Array.isArray(b.ids)) {
    if (!b.ids.length || b.ids.some((x) => typeof x !== 'string'))
      throw bad('ids kimlik dizisi olmalıdır.', 400, 'INVALID_FIELD');
    where.id = { in: b.ids };
  } else if (typeof b.userId === 'string' && b.userId) where.authorIds = { has: b.userId };
  else if (b.all !== true) throw bad('ids, userId ya da all:true verin.', 400, 'INVALID_FIELD');
  const note = decisionReason(optString(b.note ?? undefined, 'Not', 1000) || null);
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  const out = await projectTx(pid, async (tx) => {
    await assertQdmsEdit(tx, await loadDoc(tx, pid, doc0.id), req.auth?.userId);
    const rows = await tx.documentPendingChange.findMany({ where, orderBy: { firstAt: 'desc' } });
    const done = [];
    const skipped = [];
    for (const p0 of rows) {
      const p = await tx.documentPendingChange.findUnique({ where: { id: p0.id } });
      if (!p || p.status !== 'pending') continue;
      if ((p.authorIds || []).includes(actor)) {
        skipped.push({ id: p.id, reason: 'OWN_CHANGE' });
        continue;
      }
      await decidePendingTx(tx, req, pid, doc0, p, action, note);
      done.push(p);
    }
    if (done.length) await afterDecisionsTx(tx, req, pid, doc0, done, action, note, actorName);
    if (action === 'reject' && done.length) await revalidateTx(tx, pid, doc0.id);
    const round = await openRoundOf(tx, doc0.id);
    const completion = round ? await tryCompleteRoundTx(tx, req, pid, round.id) : null;
    return { resolved: done.map((p) => p.id), skipped, completion };
  });
  return { ...out, action, pendingChangeCount: await pendingCount(prisma, doc0.id) };
}

/**
 * Yonetici olmayanin blok silmesi: blok silinmez, "silinmesi onerildi" bekleyen degisikligi yazilir
 * (cagiranin transaction'inda). Blok kendisi bekleyen bir ekleme ise gercekten silinir (null doner).
 */
export async function proposeRemovalTx(tx, req, pid, doc, node) {
  await assertQdmsEdit(tx, doc, req.auth?.userId);
  const added = await tx.documentPendingChange.findFirst({
    where: { documentId: doc.id, nodeId: node.id, kind: 'added', status: 'pending' },
  });
  if (added) return null;
  const actor = actorOf(req);
  const existing = await tx.documentPendingChange.findFirst({
    where: { documentId: doc.id, nodeId: node.id, kind: 'removed', status: 'pending' },
  });
  if (existing) {
    if (!(existing.authorIds || []).includes(actor))
      await tx.documentPendingChange.update({
        where: { id: existing.id },
        data: { authorIds: [...(existing.authorIds || []), actor], lastAt: new Date() },
      });
    return existing.id;
  }
  const row = await tx.documentPendingChange.create({
    data: {
      projectId: pid,
      documentId: doc.id,
      nodeId: node.id,
      itemType: 'documentNode',
      itemId: node.id,
      field: 'structure',
      kind: 'removed',
      baseVersion: node.version,
      basePosition: { parentNodeId: node.parentNodeId, sortKey: node.sortKey },
      authorIds: [actor],
    },
  });
  await audit(tx, pid, {
    action: 'NODE_REMOVE_PROPOSED',
    entityType: 'document-node',
    entityId: node.id,
    textId: doc.code,
    actor,
    clearanceLevel: node.clearanceLevel ?? 1,
    message: `İçeriğin kaldırılması önerildi (${doc.code}). Doküman sahibinin kararı bekleniyor.`,
  });
  return row.id;
}

// ---------------------------------------------------------------------------
//  Belge GET: blok bayraklari; Islerim; harita rozeti; madde matrisi
// ---------------------------------------------------------------------------

/** Acik turda blok basina changedSinceRound + son duzenleyen; her blokta pendingChange. */
export async function nodeFlags(pid, doc) {
  const out = new Map();
  const pend = await prisma.documentPendingChange.findMany({
    where: { documentId: doc.id, status: 'pending' },
    select: { nodeId: true, kind: true },
  });
  for (const p of pend) {
    const f = out.get(p.nodeId) ?? {};
    f.pendingChange = true;
    f.pendingKinds = [...new Set([...(f.pendingKinds || []), p.kind])];
    out.set(p.nodeId, f);
  }
  const round = await openRoundOf(prisma, doc.id);
  if (!round) return { flags: out, round: null };
  const start = round.startVersions || {};
  const now = await snapshotOf(prisma, doc.id);
  const changed = Object.entries(now).filter(([id, v]) => {
    const s = start[id];
    return (
      !s ||
      s.version !== v.version ||
      s.itemVersion !== v.itemVersion ||
      s.parentNodeId !== v.parentNodeId ||
      s.sortKey !== v.sortKey
    );
  });
  if (changed.length) {
    const ids = changed.flatMap(([id, v]) => [id, v.itemId].filter(Boolean));
    const rows = await prisma.$queryRaw`
      SELECT DISTINCT ON ("itemId") "itemId", "changedBy", "changedAt" FROM "ItemVersion"
       WHERE "projectId" = ${pid} AND "itemId" = ANY(${ids}::text[]) AND "changedAt" > ${round.sentAt}
       ORDER BY "itemId", "changedAt" DESC`;
    const last = new Map(rows.map((r) => [r.itemId, r]));
    const names = await userNames(rows.map((r) => r.changedBy));
    for (const [id, v] of changed) {
      const a = last.get(id);
      const b = v.itemId ? last.get(v.itemId) : null;
      const pick = !a ? b : !b ? a : a.changedAt > b.changedAt ? a : b;
      const f = out.get(id) ?? {};
      f.changedSinceRound = true;
      f.lastEditor = pick?.changedBy
        ? { userId: pick.changedBy, name: names.get(pick.changedBy) ?? null, at: pick.changedAt }
        : null;
      out.set(id, f);
    }
  }
  return { flags: out, round };
}

/** Islerim: onayimi bekleyen belgeler ve (sahip icin) duzeltme istenen belgeler. */
export async function documentWorkFor(projects, userId) {
  const pids = [...projects.keys()];
  const out = { documentApprovals: [], documentChangesRequested: [] };
  if (!pids.length) return out;
  const rounds = await prisma.documentApprovalRound.findMany({
    where: { projectId: { in: pids }, status: 'open' },
    orderBy: { sentAt: 'asc' },
    take: 2000,
  });
  if (!rounds.length) return out;
  const docs = await prisma.document.findMany({
    where: { id: { in: rounds.map((r) => r.documentId) } },
    select: { id: true, projectId: true, code: true, title: true, ownerId: true, clearanceLevel: true },
  });
  const guards = await qdmsGuardsFor(
    prisma,
    docs.map((d) => d.id),
  );
  const docOf = new Map(docs.filter((d) => !guards.has(d.id)).map((d) => [d.id, d]));
  const decisions = await prisma.documentApprovalDecision.findMany({
    where: { roundId: { in: rounds.map((r) => r.id) } },
  });
  const byRound = new Map();
  for (const d of decisions) {
    if (!byRound.has(d.roundId)) byRound.set(d.roundId, []);
    byRound.get(d.roundId).push(d);
  }
  const pend = await pendingCounts(
    prisma,
    docs.map((d) => d.id),
  );
  const names = await userNames([...rounds.map((r) => r.sentById), ...decisions.map((d) => d.userId)]);
  // Son tarih: ApprovalDeadline (hatirlatici ve pencereyle ayni kaynak); yoksa turun dueAt'i.
  const deadlines = await prisma.approvalDeadline.findMany({
    where: { scope: 'document', targetId: { in: docs.map((d) => d.id) } },
    select: { targetId: true, dueAt: true },
  });
  const dueOf = new Map(deadlines.map((d) => [d.targetId, d.dueAt]));
  const now = new Date();
  for (const r of rounds) {
    const doc = docOf.get(r.documentId);
    if (!doc) continue; // gizlilik: okuyamadigi belge
    const list = byRound.get(r.id) || [];
    const mine = list.find((d) => d.userId === userId) ?? null;
    if ((r.approverIds || []).includes(userId) && !(mine?.decision === 'approve' && !mine.invalidatedAt)) {
      out.documentApprovals.push({
        projectId: r.projectId,
        documentId: doc.id,
        code: doc.code,
        title: doc.title,
        roundId: r.id,
        roundNo: r.no,
        sentBy: r.sentById ? { id: r.sentById, name: names.get(r.sentById) ?? null } : null,
        sentAt: r.sentAt,
        dueAt: dueOf.get(doc.id) ?? r.dueAt,
        overdue: Boolean((dueOf.get(doc.id) ?? r.dueAt) && (dueOf.get(doc.id) ?? r.dueAt) < now),
        myDecision: mine ? mine.decision : null,
        changedSinceMyDecision: Boolean(mine && (mine.invalidatedAt || mine.answeredAt)),
        pendingChangeCount: pend.get(doc.id) ?? 0,
        target: docTarget(r.projectId, doc.id, { roundId: r.id }),
      });
    }
    const asks = list.filter((d) => d.decision === 'changes' && !d.answeredAt);
    if (doc.ownerId === userId && asks.length)
      out.documentChangesRequested.push({
        projectId: r.projectId,
        documentId: doc.id,
        code: doc.code,
        title: doc.title,
        roundId: r.id,
        roundNo: r.no,
        requests: asks.map((d) => ({
          userId: d.userId,
          name: names.get(d.userId) ?? d.userId,
          comment: d.comment,
          decidedAt: d.decidedAt,
        })),
        pendingChangeCount: pend.get(doc.id) ?? 0,
        target: docTarget(r.projectId, doc.id, { roundId: r.id }),
      });
  }
  return out;
}

/** Belge haritasi rozeti: { state, approved, total, waitingForMe }. */
export async function approvalBadges(docs, userId) {
  const ids = docs.map((d) => d.id);
  const out = new Map();
  if (!ids.length) return out;
  const [guards, rounds, rows] = await Promise.all([
    qdmsGuardsFor(prisma, ids),
    prisma.documentApprovalRound.findMany({ where: { documentId: { in: ids }, status: 'open' } }),
    prisma.document.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, approvalCompletedAt: true },
    }),
  ]);
  const decisions = rounds.length
    ? await prisma.documentApprovalDecision.findMany({
        where: { roundId: { in: rounds.map((r) => r.id) }, decision: 'approve', invalidatedAt: null },
        select: { roundId: true, userId: true },
      })
    : [];
  const ok = new Map();
  for (const d of decisions) {
    if (!ok.has(d.roundId)) ok.set(d.roundId, new Set());
    ok.get(d.roundId).add(d.userId);
  }
  const roundOf = new Map(rounds.map((r) => [r.documentId, r]));
  for (const d of rows) {
    if (guards.has(d.id)) {
      const displayStatus = qdmsDisplayStatus(guards.get(d.id));
      const done = displayStatus === 'approved';
      out.set(d.id, {
        state: done ? 'completed' : null,
        approved: done ? 1 : 0,
        total: done ? 1 : 0,
        waitingForMe: false,
        displayStatus,
      });
      continue;
    }
    const r = roundOf.get(d.id);
    if (r) {
      const done = ok.get(r.id) ?? new Set();
      const list = r.approverIds || [];
      out.set(d.id, {
        state: 'open',
        approved: list.filter((id) => done.has(id)).length,
        total: list.length,
        waitingForMe: list.includes(userId) && !done.has(userId),
      });
    } else if (isDocumentCompleted(d))
      out.set(d.id, { state: 'completed', approved: null, total: null, waitingForMe: false });
    else out.set(d.id, { state: null, approved: 0, total: 0, waitingForMe: false });
  }
  return out;
}

/** Madde matrisi: maddenin belgesinin turu (acik ya da son tur). */
export async function documentRoundOfItem(pid, doc) {
  if (!doc) return null;
  if (await qdmsGuardOf(prisma, doc.id)) return null;
  const round =
    (await openRoundOf(prisma, doc.id)) ??
    (await prisma.documentApprovalRound.findFirst({ where: { documentId: doc.id }, orderBy: { no: 'desc' } }));
  if (!round)
    return { documentId: doc.id, code: doc.code, title: doc.title, roundNo: null, status: null, approved: 0, total: 0 };
  const ok = await prisma.documentApprovalDecision.count({
    where: { roundId: round.id, decision: 'approve', invalidatedAt: null, userId: { in: round.approverIds || [] } },
  });
  return {
    documentId: doc.id,
    code: doc.code,
    title: doc.title,
    roundId: round.id,
    roundNo: round.no,
    status: round.status,
    approved: ok,
    total: (round.approverIds || []).length,
  };
}

/** Revizyon damgasi icin: tur ve bekleyen degisiklik durumunun ozeti. */
export async function approvalStamp(docId) {
  const [r] = await prisma.$queryRaw`
    SELECT (SELECT COUNT(*)::int FROM "DocumentPendingChange" WHERE "documentId" = ${docId} AND status = 'pending') AS p,
           (SELECT MAX("lastAt") FROM "DocumentPendingChange" WHERE "documentId" = ${docId}) AS pl,
           (SELECT MAX(x."decidedAt") FROM "DocumentApprovalDecision" x WHERE x."documentId" = ${docId}) AS d,
           (SELECT MAX(x."invalidatedAt") FROM "DocumentApprovalDecision" x WHERE x."documentId" = ${docId}) AS i,
           (SELECT MAX("updatedAt") FROM "DocumentApprovalRound" WHERE "documentId" = ${docId}) AS r,
           (SELECT "updatedAt" FROM "QdmsProcess" WHERE "documentId" = ${docId}) AS q`;
  if (!r) return [];
  const stamp = [r.p, r.pl, r.d, r.i, r.r];
  if (r.q) stamp.push(r.q);
  return stamp;
}

// ---------------------------------------------------------------------------
//  Yonlendirici
// ---------------------------------------------------------------------------
export function documentRoundsRouter() {
  const r = express.Router({ mergeParams: true });
  const base = '/spec-documents/:docId';
  r.get(
    `${base}/participants`,
    wrap(async (req, res) => res.json(await participantsView(req))),
  );
  r.put(
    `${base}/participants`,
    wrap(async (req, res) => res.json(await putParticipants(req))),
  );
  r.get(
    `${base}/approval`,
    wrap(async (req, res) => res.json(await approvalView(req))),
  );
  r.post(
    `${base}/approval`,
    wrap(async () => {
      throw bad('Belgeyi önce gözden geçirmeye gönderin.', 409, 'DOCUMENT_REVIEW_REQUIRED');
    }),
  );
  r.post(
    `${base}/approval/decision`,
    wrap(async (req, res) => res.json(await decide(req))),
  );
  r.delete(
    `${base}/approval/decision`,
    wrap(async (req, res) => res.json(await withdrawDecision(req))),
  );
  r.post(
    `${base}/approval/resubmit`,
    wrap(async (req, res) => res.json(await resubmit(req))),
  );
  r.post(
    `${base}/approval/withdraw`,
    wrap(async (req, res) => res.json(await withdrawRound(req))),
  );
  r.get(
    `${base}/approval/rounds/:roundId`,
    wrap(async (req, res) => res.json(await roundDetail(req))),
  );
  r.get(
    `${base}/changes`,
    wrap(async (req, res) => res.json(await changesRoute(req))),
  );
  r.get(
    `${base}/changes/pending`,
    wrap(async (req, res) => res.json(await pendingList(req))),
  );
  r.post(
    `${base}/changes/revert`,
    wrap(async (req, res) => res.json(await revertChange(req))),
  );
  r.post(
    `${base}/changes/resolve`,
    wrap(async (req, res) => res.json(await resolvePending(req))),
  );
  r.post(
    `${base}/changes/:changeId/accept`,
    wrap(async (req, res) => res.json(await decidePending(req, 'accept'))),
  );
  r.post(
    `${base}/changes/:changeId/reject`,
    wrap(async (req, res) => res.json(await decidePending(req, 'reject'))),
  );
  r.post(
    `${base}/changes/:changeId/withdraw`,
    wrap(async (req, res) => res.json(await decidePending(req, 'withdraw'))),
  );
  r.post(
    `${base}/visit`,
    wrap(async (req, res) => res.json(await visit(req))),
  );
  return r;
}
