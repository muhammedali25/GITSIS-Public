import { Prisma } from '@prisma/client';
import {
  maskVersionSources,
  visibleTargetProposals,
  assertPublishedChangeAccess,
  readerArtifactWhere,
  impactPublicationGate,
} from './whatIfPublication.js';
// ============================================================================
//  changeRequests.js — Faz 3 (IP-3.5): DEGISIKLIK TALEBI (DT) — birinci sinif kayit.
//  Sozlesme: denetim/yol-haritasi/12-etki-ve-degisiklik-talebi-api-sozlesmesi.md
//
//  Yasam dongusu: draft -> submitted -> in_analysis -> approved | rejected |
//  deferred -> in_implementation -> implemented -> verified -> closed
//  (izinli gecisler CR_TRANSITIONS; kim yapabilir, gerekce zorunlu mu).
//  Kod: "DT-<NNN>" proje icinde tekil ve DEGISMEZ (IdCounter + UsedIdentifier
//  kind='changeRequestCode'; silinen talebin kodu bir daha kullanilmaz).
//  Kapsam (hedefler): her biri amaclanan degisiklik (serbest metin ve/veya bagli
//  degisiklik onerisi). Donmus etki analizi (impactEngine ciktisi + SHA-256),
//  yeniden calistirilabilir ve guncelle karsilastirilabilir. Karar kaydi (kurul,
//  karar, gerekce, tarih, istege bagli e-imza). Uygulama izleme: guncelleme
//  yollari `changeRequestId` kabul eder (changeRequestGateTx); yazilan surum
//  ItemVersion.changeRequestId tasir. Politika `changeRequiresRequest`: imzali
//  belge baseline'indaki ogeyi duzenlemek acik ve onayli talep ister.
//  Her gecis denetim satiri + olay satiri + bildirimle AYNI transaction'da,
//  proje kilidi altinda. Gizlilik: kapsamdaki ogelerin en yuksegi (tetikleyici).
// ============================================================================
import express from 'express';
import crypto from 'node:crypto';
import {
  prisma,
  bad,
  wrap,
  fail,
  projectTx,
  actorOf,
  audit,
  auditValue,
  hasPerm,
  authorNameOf,
  optString,
  isProjectLead,
  safeFileName,
} from './chainCommon.js';
import { userPermissions, permits, resolveRequestRole } from './permissions.js';
import { createCounter, bumpCounter, insertUsedIdentifiers } from './idGen.js';
import { itemDocumentsBulk, loadItem, loadReadableItems, projectMembers } from './reviewCommon.js';
import { notify } from './notifications.js';
import { verifySignature } from './signature.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { computeImpact, impactOrigins, IMPACT_DEFAULT_DEPTH, IMPACT_MAX_DEPTH } from './impactEngine.js';
import { stable } from './docBaselineCapture.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import { SUSPECT_PROPAGATION_MODES, SUSPECT_MAX_DEPTH_LIMIT } from './suspectEngine.js';
import { buildTablesDocx } from './docxTables.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localMinute } from './localTime.js';
import { currentClearance, withAccessScope } from './access.js';
import { currentModel, getModel, setCurrentModel } from './dataModel.js';
import { isValidClearanceLevel } from './constants.js';
import { CR_DECISION_TR, crTr } from './trLabels.js';
import { oversightMember, resolveProjectRole } from './projectRoles.js';
import { MARKS, markText } from './markLabels.js';

const ldapSettings = createLdapSettingsService(prisma);

export const CR_STATUSES = [
  'draft',
  'submitted',
  'in_analysis',
  'approved',
  'rejected',
  'deferred',
  'in_implementation',
  'implemented',
  'verified',
  'closed',
];
export const CR_CATEGORIES = ['requirement', 'test', 'document', 'design', 'process', 'other'];
export const CR_PRIORITIES = ['low', 'medium', 'high', 'critical'];
export const CR_ORIGINS = ['customer', 'internal', 'review_finding', 'test_failure', 'other'];
export const CR_DECISIONS = ['approved', 'rejected', 'deferred'];
export const CR_TARGET_TYPES = ['requirement', 'testcase', 'documentNode'];
export const IMPLEMENTABLE = ['approved', 'in_implementation'];
const OPEN_STATUSES = CR_STATUSES.filter((s) => !['closed', 'rejected'].includes(s));
const SCOPE_EDITABLE = ['draft', 'submitted', 'in_analysis'];
export const CLOSE_WAIVABLE = ['OPEN_SUSPECTS', 'NOT_REAPPROVED'];
const CODE_KIND = 'changeRequestCode';
const SEQ_SCOPE = 'seq:changeRequest';
export const crCode = (seq) => `DT-${String(seq).padStart(3, '0')}`;

/**
 * Izinli gecisler. who: requester | owner | manager (manage_change_requests).
 * reason: gerekce zorunlu mu. Karar gecisleri (approved | rejected | deferred)
 * yalniz POST /decision ile. Gonderilmis talepte karar, analizi de baslatir.
 */
export const CR_TRANSITIONS = [
  { action: 'submit', from: ['draft'], to: 'submitted', who: ['requester', 'manager'], reason: false },
  { action: 'withdraw', from: ['submitted'], to: 'draft', who: ['requester'], reason: false },
  { action: 'return', from: ['submitted'], to: 'draft', who: ['manager'], reason: true },
  { action: 'start_analysis', from: ['submitted'], to: 'in_analysis', who: ['manager'], reason: false },
  { action: 'reject', from: ['submitted'], to: 'rejected', who: ['manager'], reason: true },
  {
    action: 'decide',
    from: ['submitted', 'in_analysis'],
    to: 'approved|rejected|deferred',
    who: ['manager'],
    reason: true,
  },
  { action: 'reopen_analysis', from: ['deferred'], to: 'in_analysis', who: ['manager'], reason: true },
  {
    action: 'start_implementation',
    from: ['approved'],
    to: 'in_implementation',
    who: ['owner', 'manager'],
    reason: false,
  },
  {
    action: 'mark_implemented',
    from: ['in_implementation'],
    to: 'implemented',
    who: ['owner', 'manager'],
    reason: false,
  },
  {
    action: 'reopen_implementation',
    from: ['implemented', 'verified'],
    to: 'in_implementation',
    who: ['owner', 'manager'],
    reason: true,
  },
  { action: 'verify', from: ['implemented'], to: 'verified', who: ['manager'], reason: false },
  { action: 'close', from: ['verified'], to: 'closed', who: ['manager'], reason: false },
  { action: 'close', from: ['rejected', 'deferred'], to: 'closed', who: ['manager'], reason: true },
];

// ---------------------------------------------------------------------------
//  Yardimcilar
// ---------------------------------------------------------------------------
const notFound = () => bad('Değişiklik talebi bulunamadı.', 404, 'CHANGE_REQUEST_NOT_FOUND');

function reasonFrom(body, label, required) {
  const r = normalizeReason(body?.reason ?? body?.rationale);
  if (!r) {
    if (required) throw bad(`${label} zorunludur (en az 3 harf veya rakam).`, 400, 'REASON_REQUIRED');
    return null;
  }
  if (!isMeaningfulReason(r)) throw bad(`${label} zorunludur (en az 3 harf veya rakam).`, 400, 'REASON_REQUIRED');
  if (r.length > 2000) throw bad(`${label} en fazla 2000 karakter olabilir.`, 400, 'INVALID_FIELD');
  return r;
}

function enumOf(v, list, label, def) {
  if (v === undefined || v === null || v === '') return def;
  if (!list.includes(v)) throw bad(`${label} geçersiz. Geçerli değerler: ${list.join(', ')}.`, 400, 'INVALID_FIELD');
  return v;
}

async function loadCr(db, pid, crId) {
  if (typeof crId !== 'string' || !crId) throw notFound();
  const cr = await db.changeRequest.findFirst({ where: { id: crId, projectId: pid } });
  if (!cr) throw notFound();
  return cr;
}

const canManage = (req) => hasPerm(req, 'manage_change_requests');

/** Talep acabilir mi: herhangi bir bilesende `write` ya da belge yonetimi ya da talep yonetimi. */
async function canRaise(req, db = prisma) {
  const perms = await userPermissions(db, req);
  if (permits(perms, 'manage_change_requests') || permits(perms, 'manage_documents')) return true;
  const w = perms?.write;
  return Boolean(w?.enabled && (!Array.isArray(w.components) || w.components.length > 0));
}

async function rolesOf(req, cr) {
  const me = actorOf(req);
  return {
    requester: cr.requesterId === me,
    owner: Boolean(cr.ownerId) && cr.ownerId === me,
    manager: await canManage(req),
  };
}

const allowedBy = (who, roles) => who.some((w) => roles[w]);

async function event(tx, cr, entry) {
  return tx.changeRequestEvent.create({
    data: {
      projectId: cr.projectId,
      changeRequestId: cr.id,
      action: entry.action,
      fromStatus: entry.fromStatus ?? null,
      toStatus: entry.toStatus ?? null,
      reason: entry.reason ?? null,
      actorId: entry.actorId ?? null,
      actorName: entry.actorName ?? null,
      data: entry.data ?? {},
      // Aynı işlemde yazılan iki olay (analiz ve karar) sırasını korur.
      createdAt: new Date(),
    },
  });
}

async function auditCr(tx, cr, entry) {
  return audit(tx, cr.projectId, {
    entityType: 'change-request',
    entityId: cr.id,
    textId: cr.code,
    ...entry,
  });
}

/** Değişiklik taleplerini yöneten etkin üyeler: { id, name }. */
async function managerPeople(db, pid) {
  const members = await projectMembers(db, pid);
  return [...members.values()]
    .filter((m) => permits(m.permissions, 'manage_change_requests'))
    .map((m) => ({ id: m.userId, name: m.name }));
}
const managersOf = async (db, pid) => (await managerPeople(db, pid)).map((m) => m.id);

/** Analizi başlatır. Karar gönderilmiş talepte verilince de aynı kayıtlar oluşur. */
async function startAnalysisTx(tx, cr, actor, actorName, reason = null) {
  const updated = await tx.changeRequest.update({
    where: { id: cr.id },
    data: {
      status: 'in_analysis',
      analysisStartedAt: new Date(),
      ...(cr.ownerId ? {} : { ownerId: actor }),
      version: { increment: 1 },
    },
  });
  await event(tx, cr, {
    action: 'start_analysis',
    fromStatus: cr.status,
    toStatus: 'in_analysis',
    reason,
    actorId: actor,
    actorName,
  });
  await auditCr(tx, cr, {
    action: 'CHANGE_REQUEST_TRANSITION',
    actor,
    field: 'status',
    oldValue: cr.status,
    newValue: 'in_analysis',
    reason,
    message: `${cr.code}: ${cr.status} -> in_analysis (start_analysis).`,
  });
  return updated;
}

const crTarget = (cr, extra = {}) => ({
  page: 'change-request',
  projectId: cr.projectId,
  changeRequestId: cr.id,
  ...extra,
});

async function notifyCr(tx, cr, type, recipients, { actorId, actorName, title, body = '', mailLine }) {
  return notify(tx, {
    projectId: cr.projectId,
    type,
    recipients,
    actorId,
    actorName,
    clearanceLevel: cr.clearanceLevel,
    title,
    body,
    mailLine: mailLine || title,
    target: crTarget(cr),
    groupKey: `change-request:${type}:${cr.id}`,
  });
}

/** Hedef referansini cozer (gorunur + okunur olmali). */
async function resolveTarget(req, pid, t, db = prisma) {
  if (!t || typeof t !== 'object')
    throw bad('Hedef { entityType, entityId } biçiminde olmalıdır.', 400, 'INVALID_TARGET');
  if (!CR_TARGET_TYPES.includes(t.entityType))
    throw bad(`Hedef türü geçersiz (${CR_TARGET_TYPES.join(' | ')}).`, 400, 'INVALID_TARGET');
  const item = await loadItem(db, pid, t.entityType, t.entityId);
  const perms = await userPermissions(db, req);
  if (!permits(perms, 'read', item.component ?? null))
    throw bad('Bu öğeyi okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const intendedChange = optString(t.intendedChange, 'intendedChange', 5000) ?? '';
  let proposalId = null;
  if (t.proposalId) {
    const p = await db.changeProposal.findFirst({
      where: { id: String(t.proposalId), projectId: pid, entityType: t.entityType, entityId: t.entityId },
      select: { id: true },
    });
    if (!p) throw bad('Bağlı öneri bu öğeye ait değil veya bulunamadı.', 400, 'INVALID_PROPOSAL');
    proposalId = p.id;
  }
  return { item, intendedChange, proposalId };
}

async function addTargetsTx(tx, cr, resolved, { actor, scopeExtension = false }) {
  const created = [];
  for (const { item, intendedChange, proposalId } of resolved) {
    const exists = await tx.changeRequestTarget.findFirst({
      where: { changeRequestId: cr.id, entityType: item.entityType, entityId: item.entityId },
    });
    if (exists) continue;
    created.push(
      await tx.changeRequestTarget.create({
        data: {
          projectId: cr.projectId,
          changeRequestId: cr.id,
          entityType: item.entityType,
          entityId: item.entityId,
          code: item.code,
          label: item.title,
          intendedChange,
          proposalId,
          scopeExtension,
          baseVersion: item.version ?? null,
          addedBy: actor,
        },
      }),
    );
  }
  return created;
}

function targetView(t, item, links) {
  const proposalIds = links.get(t.id) ?? [];
  return {
    id: t.id,
    entityType: t.entityType,
    entityId: t.entityId,
    code: item?.code ?? t.code,
    title: item?.title ?? t.label,
    currentVersion: item?.version ?? null,
    approvalStatus: item?.row?.approvalStatus ?? null,
    locked: item?.row?.locked ?? null,
    visible: Boolean(item),
    intendedChange: t.intendedChange,
    proposalId: proposalIds[0] ?? null,
    proposalIds,
    status: t.status,
    scopeExtension: t.scopeExtension,
    baseVersion: t.baseVersion,
    implementedVersion: t.implementedVersion,
    implementedAt: t.implementedAt,
    implementedBy: t.implementedBy,
    waivedReason: t.waivedReason,
    waivedBy: t.waivedBy,
    waivedAt: t.waivedAt,
    addedBy: t.addedBy,
    createdAt: t.createdAt,
  };
}

function crSummary(cr) {
  return {
    id: cr.id,
    code: cr.code,
    title: cr.title,
    status: cr.status,
    category: cr.category,
    priority: cr.priority,
    originKind: cr.originKind,
    requesterId: cr.requesterId,
    requesterName: cr.requesterName,
    ownerId: cr.ownerId,
    decision: cr.decision,
    clearanceLevel: cr.clearanceLevel,
    version: cr.version,
    createdAt: cr.createdAt,
    updatedAt: cr.updatedAt,
    submittedAt: cr.submittedAt,
    decidedAt: cr.decidedAt,
    implementedAt: cr.implementedAt,
    closedAt: cr.closedAt,
  };
}

/** Kapanis engelleri (verified -> closed). */
export async function closeBlockers(db, cr, { waive = [] } = {}) {
  const targets = await db.changeRequestTarget.findMany({ where: { changeRequestId: cr.id } });
  const blockers = [];
  const pending = targets.filter((t) => t.status === 'pending');
  if (pending.length)
    blockers.push({
      code: 'TARGETS_PENDING',
      waivable: false,
      count: pending.length,
      targets: pending.map((t) => ({ id: t.id, entityType: t.entityType, entityId: t.entityId, code: t.code })),
    });
  const active = targets.filter((t) => t.status === 'implemented');
  const ids = active.map((t) => t.entityId);
  const project = await db.project.findUnique({
    where: { id: cr.projectId },
    select: { changeRequestCloseRequiresApproval: true },
  });
  if (project?.changeRequestCloseRequiresApproval && ids.length) {
    const [reqs, tests] = await Promise.all([
      db.requirement.findMany({
        where: { projectId: cr.projectId, id: { in: ids } },
        select: { id: true, text_id: true, approvalStatus: true },
      }),
      db.testCase.findMany({
        where: { projectId: cr.projectId, id: { in: ids } },
        select: { id: true, text_id: true, approvalStatus: true },
      }),
    ]);
    const notApproved = [...reqs, ...tests].filter((r) => r.approvalStatus !== 'Approved');
    if (notApproved.length)
      blockers.push({
        code: 'NOT_REAPPROVED',
        waivable: true,
        waived: waive.includes('NOT_REAPPROVED'),
        count: notApproved.length,
        items: notApproved.map((r) => ({ id: r.id, code: r.text_id, approvalStatus: r.approvalStatus })),
      });
  }
  if (ids.length) {
    const links = await db.traceabilityLink.findMany({
      where: { projectId: cr.projectId, isSuspect: true, OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] },
      select: { id: true, type: true, fromId: true, toId: true },
      take: 500,
    });
    if (links.length)
      blockers.push({
        code: 'OPEN_SUSPECTS',
        waivable: true,
        waived: waive.includes('OPEN_SUSPECTS'),
        count: links.length,
        links: links.map((l) => ({ linkId: l.id, type: l.type, fromId: l.fromId, toId: l.toId })),
      });
  }
  return blockers;
}

async function crView(req, cr, { full = true } = {}) {
  const pid = cr.projectId;
  const out = crSummary(cr);
  if (!full) return out;
  const [targets, events, impacts, threads] = await Promise.all([
    prisma.changeRequestTarget.findMany({ where: { changeRequestId: cr.id }, orderBy: { createdAt: 'asc' } }),
    prisma.changeRequestEvent.findMany({ where: { changeRequestId: cr.id }, orderBy: { createdAt: 'asc' } }),
    prisma.changeRequestImpact.findMany({
      where: { changeRequestId: cr.id },
      select: { id: true, seq: true, hash: true, summary: true, createdAt: true, createdBy: true, createdByName: true },
      orderBy: { seq: 'desc' },
    }),
    prisma.commentThread.count({ where: { projectId: pid, entityType: 'changeRequest', entityId: cr.id } }),
  ]);
  const items = await loadReadableItems(
    req,
    pid,
    targets.map((t) => ({ entityType: t.entityType, entityId: t.entityId })),
  );
  const visibleTargetIds = new Set(targets.filter((t) => items.has(`${t.entityType}:${t.entityId}`)).map((t) => t.id));
  const totalImpacts =
    await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM "ChangeRequestImpact" i WHERE i."changeRequestId" = ${cr.id} AND ${impactPublicationGate(Prisma.sql`i.id`, pid, actorOf(req), currentClearance())}`;
  const proposalLinks = await visibleTargetProposals(prisma, pid, targets, actorOf(req), currentClearance());
  const roles = await rolesOf(req, cr);
  const { requireFourEyes: fourEyes = false } =
    (await prisma.project.findUnique({ where: { id: pid }, select: { requireFourEyes: true } })) ?? {};
  // Kararı verebilecek kişiler. Dört göz açıkken talep eden bu listede yoktur. Kişi adını yalnız talep eden,
  // sorumlu ve talepleri yönetenler alır (D5); başka okuyucunun yanıtında alan hiç bulunmaz.
  const involved = roles.requester || roles.owner || roles.manager;
  const deciders =
    involved && ['submitted', 'in_analysis'].includes(cr.status)
      ? (await managerPeople(prisma, pid)).filter((m) => !fourEyes || m.id !== cr.requesterId)
      : [];
  const userIds = [cr.ownerId, cr.decidedBy].filter(Boolean);
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const docs = cr.attachmentIds.length
    ? await prisma.projectDocument.findMany({
        where: { projectId: pid, id: { in: cr.attachmentIds } },
        select: { id: true, name: true },
      })
    : [];
  const baselineIds = [cr.raisedAgainstBaselineId, cr.incorporatedInBaselineId].filter(Boolean);
  const baselines = baselineIds.length
    ? await prisma.projectSnapshot.findMany({
        where: { projectId: pid, id: { in: baselineIds } },
        select: { id: true, name: true, documentVersionLabel: true, label: true, documentId: true, createdAt: true },
      })
    : [];
  const bOf = new Map(baselines.map((b) => [b.id, b]));
  const bView = (id) =>
    id
      ? bOf.has(id)
        ? {
            id,
            name: bOf.get(id).name,
            versionLabel: bOf.get(id).documentVersionLabel ?? bOf.get(id).label,
            documentId: bOf.get(id).documentId,
            createdAt: bOf.get(id).createdAt,
          }
        : { id, hidden: true }
      : null;
  return {
    ...out,
    description: cr.description,
    justification: cr.justification,
    originRef: cr.originRef,
    originFindingId: cr.originFindingId,
    originTestRunId: cr.originTestRunId,
    ownerName: cr.ownerId ? (nameOf.get(cr.ownerId) ?? null) : null,
    effortNotes: cr.effortNotes,
    riskNotes: cr.riskNotes,
    decisionRecord: cr.decision
      ? {
          decision: cr.decision,
          rationale: cr.decisionRationale,
          board: cr.decisionBoard,
          decidedBy: cr.decidedBy,
          decidedByName: cr.decidedByName,
          decidedAt: cr.decidedAt,
          signed: Boolean(cr.decisionSignedAt),
          signedAt: cr.decisionSignedAt,
          signatureMeaning: cr.decisionSignatureMeaning,
        }
      : null,
    raisedAgainstBaseline: bView(cr.raisedAgainstBaselineId),
    incorporatedInBaseline: bView(cr.incorporatedInBaselineId),
    attachments: cr.attachmentIds.map((id) => {
      const d = docs.find((x) => x.id === id);
      return d ? { id, name: d.name } : { id, hidden: true };
    }),
    threadCount: threads,
    closeReason: cr.closeReason,
    waivers: cr.waivers,
    timestamps: {
      submittedAt: cr.submittedAt,
      analysisStartedAt: cr.analysisStartedAt,
      decidedAt: cr.decidedAt,
      implementationStartedAt: cr.implementationStartedAt,
      implementedAt: cr.implementedAt,
      verifiedAt: cr.verifiedAt,
      closedAt: cr.closedAt,
    },
    targets: targets.map((t) => targetView(t, items.get(`${t.entityType}:${t.entityId}`), proposalLinks)),
    hiddenTargets: targets.filter((t) => !items.has(`${t.entityType}:${t.entityId}`)).length,
    impactAnalyses: impacts.map((i) => ({
      id: i.id,
      seq: i.seq,
      hash: i.hash,
      summary: i.summary,
      createdAt: i.createdAt,
      createdBy: i.createdBy,
      createdByName: i.createdByName,
    })),
    hiddenImpactAnalyses: (totalImpacts[0]?.n ?? 0) - impacts.length,
    events: events.map((e) => ({
      id: e.id,
      action: e.action,
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      reason: e.reason,
      actorId: e.actorId,
      actorName: e.actorName,
      data:
        e.action === 'targets_added' && Array.isArray(e.data?.targetIds)
          ? { ...e.data, targetIds: e.data.targetIds.filter((id) => visibleTargetIds.has(id)) }
          : e.data,
      createdAt: e.createdAt,
    })),
    allowedActions: allowedActions(cr, roles, { fourEyes }),
    ...(involved && { deciders }),
    roles,
    closeBlockers: cr.status === 'verified' ? await closeBlockers(prisma, cr) : [],
  };
}

export function allowedActions(cr, roles, { fourEyes = false } = {}) {
  const out = [];
  for (const t of CR_TRANSITIONS) {
    if (t.action === 'decide' && fourEyes && roles.requester) continue;
    if (t.from.includes(cr.status) && allowedBy(t.who, roles) && !out.includes(t.action)) out.push(t.action);
  }
  if (cr.status === 'draft' && (roles.requester || roles.manager)) out.push('edit', 'delete');
  else if (SCOPE_EDITABLE.includes(cr.status) && roles.manager) out.push('edit');
  if (['submitted', 'in_analysis'].includes(cr.status) && (roles.manager || roles.owner)) out.push('impact_analysis');
  return out;
}

async function nextCode(tx, pid) {
  await createCounter(tx, pid, SEQ_SCOPE, 0);
  for (let i = 0; i < 1000; i++) {
    const seq = await bumpCounter(tx, pid, SEQ_SCOPE, 1);
    const code = crCode(seq);
    const used =
      await tx.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId" = ${pid} AND kind = ${CODE_KIND} AND value = ${code}`;
    if (used.length) continue;
    await insertUsedIdentifiers(tx, pid, CODE_KIND, [code]);
    return { seq, code };
  }
  throw bad('Talep kodu üretilemedi.', 500);
}

async function validateBaselineRef(pid, id, label) {
  if (id === undefined) return undefined;
  if (id === null || id === '') return null;
  const s = await prisma.projectSnapshot.findFirst({
    where: { id: String(id), projectId: pid, isBaseline: true },
    select: { id: true },
  });
  if (!s) throw bad(`${label} bir baseline olmalıdır.`, 400, 'INVALID_BASELINE');
  return s.id;
}

async function validateAttachments(pid, ids) {
  if (ids === undefined) return undefined;
  if (!Array.isArray(ids) || ids.length > 50)
    throw bad('attachmentIds en fazla 50 kimlik içeren bir dizi olmalıdır.', 400, 'INVALID_FIELD');
  const list = [...new Set(ids.map(String))];
  if (!list.length) return [];
  const docs = await prisma.projectDocument.findMany({
    where: { projectId: pid, id: { in: list } },
    select: { id: true },
  });
  if (docs.length !== list.length) throw bad('Ek kütüphanedeki bir belge olmalıdır.', 400, 'INVALID_ATTACHMENT');
  return list;
}

async function validateOwner(pid, ownerId) {
  if (ownerId === undefined) return undefined;
  if (ownerId === null || ownerId === '') return null;
  const members = await projectMembers(prisma, pid, [String(ownerId)]);
  if (!members.has(String(ownerId))) throw bad('Sorumlu projenin aktif üyesi olmalıdır.', 400, 'OWNER_NOT_MEMBER');
  return String(ownerId);
}

function fieldsFrom(body, { create = false } = {}) {
  const data = {};
  const title = optString(body.title, 'title', 300);
  if (create && !title) throw bad('Başlık zorunludur.', 400, 'INVALID_FIELD');
  if (title !== undefined) {
    if (!title) throw bad('Başlık boş olamaz.', 400, 'INVALID_FIELD');
    data.title = title;
  }
  for (const [k, max] of [
    ['description', 20000],
    ['justification', 20000],
    ['originRef', 500],
    ['effortNotes', 5000],
    ['riskNotes', 5000],
  ]) {
    const v = optString(body[k], k, max);
    if (v !== undefined) data[k] = v ?? '';
  }
  if (body.category !== undefined) data.category = enumOf(body.category, CR_CATEGORIES, 'category', 'other');
  if (body.priority !== undefined) data.priority = enumOf(body.priority, CR_PRIORITIES, 'priority', 'medium');
  if (body.originKind !== undefined) data.originKind = enumOf(body.originKind, CR_ORIGINS, 'originKind', 'internal');
  for (const k of ['originFindingId', 'originTestRunId'])
    if (body[k] !== undefined) data[k] = body[k] ? String(body[k]) : null;
  if (body.code !== undefined) throw bad('Talep kodu değiştirilemez.', 400, 'IMMUTABLE_FIELD');
  return data;
}

// ---------------------------------------------------------------------------
//  Uygulama izleme: guncelleme yollarinin kapisi (server.js / specDocuments.js)
// ---------------------------------------------------------------------------
/**
 * Bir ogeyi guncellemeden once (ayni transaction'da) cagrilir.
 *  - `changeRequestId` verilmisse: talep uygulanabilir durumda (approved |
 *    in_implementation) olmali; oge kapsamda olmali ya da `extendScope` ile
 *    (talep sahibi / yoneticisi) kapsam genisletilir. approved ise talep
 *    in_implementation'a gecer.
 *  - Verilmemisse ve proje politikasi `changeRequiresRequest` aciksa: oge imzali
 *    bir belge baseline'indaysa 409 CHANGE_REQUEST_REQUIRED.
 *  - Verilmemisse ve `autoLink` ise: ogeyi kapsayan TEK uygulanabilir talep
 *    kendiliginden baglanir (auto: true). Birden coksa tahmin edilmez.
 *    Dosyadan gelen degisiklik `autoLink: false` verir: bagi yalniz acik secim kurar.
 * @returns {Promise<{ cr, target, auto?: boolean } | null>}
 */
export async function changeRequestGateTx(
  tx,
  req,
  pid,
  entityType,
  itemId,
  { changeRequestId, extendScope = false, autoLink = false } = {},
) {
  const actor = actorOf(req);
  if (changeRequestId !== undefined && changeRequestId !== null && changeRequestId !== '') {
    const cr = await tx.changeRequest.findFirst({ where: { id: String(changeRequestId), projectId: pid } });
    if (!cr) throw bad('Değişiklik talebi bulunamadı.', 404, 'CHANGE_REQUEST_NOT_FOUND');
    if (!IMPLEMENTABLE.includes(cr.status))
      throw bad(
        `Değişiklik talebi uygulanabilir durumda değil (${cr.status}). Talep onaylı olmalıdır.`,
        409,
        'CHANGE_REQUEST_NOT_IMPLEMENTABLE',
        { status: cr.status, changeRequestId: cr.id },
      );
    let target = await tx.changeRequestTarget.findFirst({
      where: { changeRequestId: cr.id, entityType, entityId: itemId },
    });
    const actorName = await authorNameOf(req, tx);
    if (!target) {
      if (!extendScope)
        throw bad(
          'Öğe bu değişiklik talebinin kapsamında değil. Kapsamı extendScope ile genişletebilirsiniz.',
          409,
          'CHANGE_REQUEST_SCOPE',
          {
            changeRequestId: cr.id,
          },
        );
      const roles = await rolesOf(req, cr);
      if (!roles.manager && !roles.owner)
        throw bad('Kapsamı yalnızca talep sorumlusu veya yöneticisi genişletebilir.', 403, 'PERMISSION_DENIED');
      const item = await loadItem(tx, pid, entityType, itemId);
      [target] = await addTargetsTx(tx, cr, [{ item, intendedChange: '', proposalId: null }], {
        actor,
        scopeExtension: true,
      });
      await event(tx, cr, {
        action: 'SCOPE_EXTENDED',
        actorId: actor,
        actorName,
        data: { entityType, entityId: itemId, code: item.code },
      });
      await auditCr(tx, cr, {
        action: 'CHANGE_REQUEST_SCOPE_ADD',
        actor,
        field: 'targets',
        newValue: auditValue({ entityType, entityId: itemId, code: item.code, scopeExtension: true }),
        message: `${cr.code}: uygulama sırasında kapsam genişletildi (${item.code}).`,
      });
    }
    await startImplementationTx(tx, cr, actor, actorName);
    return { cr, target };
  }
  const policy = await tx.$queryRaw`SELECT "changeRequiresRequest" AS on FROM "Project" WHERE id = ${pid}`;
  const signed = policy[0]?.on ? await signedBaselinesContaining(tx, pid, entityType, itemId) : [];
  if (signed.length)
    throw bad(
      'Bu öğe imzalı bir belge baseline kapsamındadır. Öğeyi değiştirmek için açık ve onaylı bir değişiklik talebi gerekir (changeRequestId).',
      409,
      'CHANGE_REQUEST_REQUIRED',
      { signedBaselines: signed.length },
    );
  return autoLink ? coveringRequestTx(tx, req, pid, entityType, itemId) : null;
}

/** Onayli talep, ilk bagli degisiklikle uygulamaya gecer. */
async function startImplementationTx(tx, cr, actor, actorName) {
  if (cr.status !== 'approved') return;
  await tx.changeRequest.update({
    where: { id: cr.id },
    data: { status: 'in_implementation', implementationStartedAt: new Date(), version: { increment: 1 } },
  });
  await event(tx, cr, {
    action: 'start_implementation',
    fromStatus: 'approved',
    toStatus: 'in_implementation',
    actorId: actor,
    actorName,
    data: { automatic: true },
  });
  await auditCr(tx, cr, {
    action: 'CHANGE_REQUEST_TRANSITION',
    actor,
    field: 'status',
    oldValue: 'approved',
    newValue: 'in_implementation',
    message: `${cr.code}: uygulama başladı (ilk bağlı değişiklik).`,
  });
}

/**
 * Uygulanabilir talepler ve muaf tutulmamis hedefleri. Iki ayri ust duzey sorgu:
 * gizlilik ve yayin suzgeci (db.js) kullanicinin goremedigi talebi ve hedefi eler.
 * @returns {Promise<Array<{ cr, targets: object[] }>>}
 */
async function implementableTargetsTx(tx, pid, where) {
  const crs = await tx.changeRequest.findMany({
    where: { projectId: pid, status: { in: IMPLEMENTABLE } },
    orderBy: { seq: 'asc' },
  });
  if (!crs.length) return [];
  const targets = await tx.changeRequestTarget.findMany({
    where: { ...where, projectId: pid, changeRequestId: { in: crs.map((c) => c.id) }, status: { not: 'waived' } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return crs
    .map((cr) => ({ cr, targets: targets.filter((t) => t.changeRequestId === cr.id) }))
    .filter((x) => x.targets.length);
}

/** Ogeyi kapsayan tek uygulanabilir talep; sifir ya da birden coksa null. */
async function coveringRequestTx(tx, req, pid, entityType, itemId) {
  const covering = await implementableTargetsTx(tx, pid, { entityType, entityId: itemId });
  if (covering.length !== 1) return null;
  const [{ cr, targets }] = covering;
  await startImplementationTx(tx, cr, actorOf(req), await authorNameOf(req, tx));
  return { cr, target: targets[0], auto: true };
}

/** Ogeyi iceren ve imzasi tamamlanmis belge baseline'lari (ham SQL; karar tum baseline'lara gore). */
export async function signedBaselinesContaining(db, pid, entityType, itemId) {
  const snaps = await db.$queryRaw`
    SELECT DISTINCT s.id FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
     WHERE s."projectId" = ${pid} AND s.scope = 'document' AND s."isBaseline" = true
       AND i."entityType" = ${entityType} AND i."entityId" = ${itemId}`;
  if (!snaps.length) return [];
  const ids = snaps.map((s) => s.id);
  const [project, signatories, signatures] = await Promise.all([
    db.$queryRaw`SELECT "baselineSignatureRoles" AS roles FROM "Project" WHERE id = ${pid}`,
    db.$queryRaw`SELECT "snapshotId", meaning, "userId" FROM "BaselineSignatory" WHERE "snapshotId" = ANY(${ids}::text[])`,
    db.$queryRaw`SELECT "snapshotId", meaning, "signerId", decision FROM "BaselineSignature" WHERE "snapshotId" = ANY(${ids}::text[])`,
  ]);
  const { signatureRolesOf, signatureSummary } = await import('./docBaselines.js');
  const roles = signatureRolesOf({ baselineSignatureRoles: project[0]?.roles ?? null });
  return ids.filter(
    (id) =>
      signatureSummary(
        roles,
        signatories.filter((x) => x.snapshotId === id),
        signatures.filter((x) => x.snapshotId === id),
      ).status === 'signed',
  );
}

/**
 * Toplu: verilen ogelerden imzasi tamamlanmis bir belge baseline'inda bulunanlar (Set).
 * Ice aktarma yollarinin on izlemesi icin (changeRequiresRequest kapisinin toplu karsiligi).
 * Politika kapaliysa bos kume.
 */
export async function changeRequestBlockedIds(db, pid, entityType, ids) {
  if (!ids?.length) return new Set();
  const policy = await db.$queryRaw`SELECT "changeRequiresRequest" AS on FROM "Project" WHERE id = ${pid}`;
  if (!policy[0]?.on) return new Set();
  const rows = await db.$queryRaw`
    SELECT DISTINCT s.id AS "snapshotId", i."entityId" FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
     WHERE s."projectId" = ${pid} AND s.scope = 'document' AND s."isBaseline" = true
       AND i."entityType" = ${entityType} AND i."entityId" = ANY(${ids}::text[])`;
  if (!rows.length) return new Set();
  const snapIds = [...new Set(rows.map((r) => r.snapshotId))];
  const [project, signatories, signatures] = await Promise.all([
    db.$queryRaw`SELECT "baselineSignatureRoles" AS roles FROM "Project" WHERE id = ${pid}`,
    db.$queryRaw`SELECT "snapshotId", meaning, "userId" FROM "BaselineSignatory" WHERE "snapshotId" = ANY(${snapIds}::text[])`,
    db.$queryRaw`SELECT "snapshotId", meaning, "signerId", decision FROM "BaselineSignature" WHERE "snapshotId" = ANY(${snapIds}::text[])`,
  ]);
  const { signatureRolesOf, signatureSummary } = await import('./docBaselines.js');
  const roles = signatureRolesOf({ baselineSignatureRoles: project[0]?.roles ?? null });
  const signed = new Set(
    snapIds.filter(
      (id) =>
        signatureSummary(
          roles,
          signatories.filter((x) => x.snapshotId === id),
          signatures.filter((x) => x.snapshotId === id),
        ).status === 'signed',
    ),
  );
  return new Set(rows.filter((r) => signed.has(r.snapshotId)).map((r) => r.entityId));
}

/**
 * Basarili guncellemeden sonra (ayni transaction): hedef uygulandi + olay.
 * `document`: asil dosyasi DOCX / XLSX olan dokumanin kaydi (dugum surumu yoktur).
 */
export async function markTargetImplementedTx(tx, req, gate, { version = null, document = null }) {
  if (!gate?.target) return;
  const actor = actorOf(req);
  await tx.changeRequestTarget.update({
    where: { id: gate.target.id },
    data: { status: 'implemented', implementedVersion: version, implementedAt: new Date(), implementedBy: actor },
  });
  // Kendiliginden baglanan sonraki kayitlar olay gecmisini doldurmaz.
  if (gate.auto && gate.target.status === 'implemented') return;
  await event(tx, gate.cr, {
    action: 'ITEM_CHANGED',
    actorId: actor,
    actorName: await authorNameOf(req, tx),
    data: {
      targetId: gate.target.id,
      entityType: gate.target.entityType,
      entityId: gate.target.entityId,
      code: gate.target.code,
      version,
      ...document,
    },
  });
}

/**
 * DOCX / XLSX kaydi (euroOffice.js, ayni transaction): dokumanin bekleyen hedefleri
 * uygulandi olur. Dosyada neyin degistigi bilinmez: dokumani tek talep kapsiyorsa o
 * baglanir, birden coksa sahibi secer (409 CHANGE_REQUEST_CHOICE; [] = hicbiri).
 */
export async function implementDocumentTargetsTx(tx, req, doc, { hash, changeRequestIds }) {
  if (
    changeRequestIds !== undefined &&
    (!Array.isArray(changeRequestIds) ||
      changeRequestIds.length > 100 ||
      changeRequestIds.some((id) => typeof id !== 'string'))
  )
    throw bad('changeRequestIds en fazla 100 kimlik içeren bir dizi olmalıdır.', 400, 'INVALID_FIELD');
  const all = await implementableTargetsTx(tx, doc.projectId, { entityType: 'documentNode' });
  if (!all.length) return;
  const nodes = await tx.documentNode.findMany({
    where: {
      projectId: doc.projectId,
      documentId: doc.id,
      id: { in: [...new Set(all.flatMap((x) => x.targets.map((t) => t.entityId)))] },
    },
    select: { id: true },
  });
  const own = new Set(nodes.map((n) => n.id));
  const covering = all
    .map(({ cr, targets }) => ({ cr, targets: targets.filter((t) => own.has(t.entityId)) }))
    .filter((x) => x.targets.length);
  const waiting = covering
    .map(({ cr, targets }) => ({ cr, targets: targets.filter((t) => t.status === 'pending') }))
    .filter((x) => x.targets.length);
  if (!waiting.length) return;
  const waitingIds = new Set(waiting.map((x) => x.cr.id));
  if (changeRequestIds ? changeRequestIds.some((id) => !waitingIds.has(id)) : covering.length > 1)
    throw bad(
      'Bu dokümanı birden çok değişiklik talebi kapsıyor. Kaydın uyguladığı talepleri seçin.',
      409,
      'CHANGE_REQUEST_CHOICE',
      {
        changeRequests: waiting.map(({ cr, targets }) => ({
          id: cr.id,
          code: cr.code,
          title: cr.title,
          intendedChange: targets[0].intendedChange,
        })),
      },
    );
  const chosen = changeRequestIds ? waiting.filter((x) => changeRequestIds.includes(x.cr.id)) : waiting;
  if (!chosen.length) return;
  const actor = actorOf(req);
  const actorName = await authorNameOf(req, tx);
  const document = {
    documentId: doc.id,
    documentCode: doc.code,
    versionLabel: doc.versionLabel,
    officeHash: hash,
  };
  for (const { cr, targets } of chosen) {
    await startImplementationTx(tx, cr, actor, actorName);
    for (const target of targets) await markTargetImplementedTx(tx, req, { cr, target }, { document });
  }
}

/** Bir oneri bir talep hedefine bagliysa ve talep uygulanabilirse talebin kimligi. */
export async function changeRequestForProposal(db, pid, proposalId) {
  const t = await db.changeRequestTarget.findFirst({
    where: {
      projectId: pid,
      OR: [{ proposalId }, { proposalLinks: { some: { proposalId } } }],
      changeRequest: { status: { in: IMPLEMENTABLE } },
    },
    select: { changeRequestId: true },
  });
  return t?.changeRequestId ?? null;
}

// ---------------------------------------------------------------------------
//  Etki analizi anlik goruntusu
// ---------------------------------------------------------------------------
async function runAnalysis(req, pid, cr, params) {
  const targets = await prisma.changeRequestTarget.findMany({
    where: { projectId: pid, changeRequestId: cr.id },
    select: { entityType: true, entityId: true },
  });
  const perms = await userPermissions(prisma, req);
  const { origins, hiddenOrigins, originLimitReached } = await impactOrigins(prisma, pid, targets, perms);
  const result = await computeImpact(prisma, pid, origins, {
    portableCrSnapshot: true,
    direction: params.direction,
    depth: params.depth,
    linkTypes: params.linkTypes,
    perms,
    limit: 1,
    treeLimit: 0,
  });
  const nodes = result._all();
  return {
    params,
    origins: result.origins,
    totals: result.totals,
    redacted: result.redacted,
    truncated: result.truncated,
    truncatedCount: result.truncatedCount,
    nodes,
    groups: result.groups,
    sideways: result.sideways,
    hiddenOrigins,
    ...(originLimitReached ? { originLimitReached } : {}),
  };
}

function analysisParams(body) {
  const direction = ['up', 'down', 'both'].includes(body?.direction) ? body.direction : 'both';
  const depth = Number.isInteger(body?.depth)
    ? Math.min(Math.max(body.depth, 1), IMPACT_MAX_DEPTH)
    : IMPACT_DEFAULT_DEPTH;
  const linkTypes =
    Array.isArray(body?.linkTypes) && body.linkTypes.length ? body.linkTypes.map(String).slice(0, 50) : null;
  return { direction, depth, linkTypes };
}

export const impactHash = (data) => crypto.createHash('sha256').update(stable(data)).digest('hex');

export async function saveImpactSnapshotTx(tx, pid, cr, data, actor, actorName, clearanceLevel) {
  const hash = impactHash(data);
  const itemIds = [...new Set([...data.origins, ...data.nodes].map((node) => node.id))];
  const seq =
    (
      await tx.$queryRaw`SELECT COALESCE(MAX(seq), 0)::int AS n FROM "ChangeRequestImpact" WHERE "changeRequestId" = ${cr.id}`
    )[0].n + 1;
  const row = await tx.changeRequestImpact.create({
    data: {
      projectId: pid,
      changeRequestId: cr.id,
      seq,
      data: { ...data, generatedAt: new Date().toISOString(), generatedBy: actor },
      hash,
      itemIds,
      summary: data.totals,
      createdBy: actor,
      createdByName: actorName,
      ...(clearanceLevel ? { clearanceLevel } : {}),
    },
  });
  await event(tx, cr, {
    action: 'impact_analysis',
    actorId: actor,
    actorName,
    data: { seq, hash, totals: data.totals },
  });
  await auditCr(tx, cr, {
    action: 'CHANGE_REQUEST_IMPACT',
    actor,
    field: 'impactAnalysis',
    newValue: auditValue({ seq, hash, totals: data.totals }),
    message: `${cr.code}: etki analizi #${seq} kaydedildi (${data.totals.nodes} etkilenen, SHA-256 ${hash.slice(0, 12)}).`,
  });
  return row;
}

async function hasPublication(db, pid, crId) {
  const [row] =
    await db.$queryRaw`SELECT 1 FROM "WhatIfPublishedArtifact" WHERE "projectId"=${pid} AND "changeRequestId"=${crId}`;
  return Boolean(row);
}

/** Iki etki goruntusunun farki (anahtar = yon:oge). */
export function diffImpact(a, b) {
  const map = (x) => new Map((x?.nodes || []).map((n) => [n.key, n]));
  const A = map(a);
  const B = map(b);
  const brief = (n) => ({
    key: n.key,
    id: n.id,
    entityType: n.entityType,
    code: n.code,
    title: n.title,
    direction: n.direction,
    depth: n.depth,
  });
  const added = [...B.values()].filter((n) => !A.has(n.key)).map(brief);
  const removed = [...A.values()].filter((n) => !B.has(n.key)).map(brief);
  const changed = [];
  for (const [k, n] of B) {
    const o = A.get(k);
    if (!o) continue;
    const fields = [];
    for (const f of ['version', 'approvalStatus', 'verificationStatus', 'depth', 'locked'])
      if ((o[f] ?? null) !== (n[f] ?? null)) fields.push({ field: f, from: o[f] ?? null, to: n[f] ?? null });
    if ((o.reason?.linkSuspect ?? false) !== (n.reason?.linkSuspect ?? false))
      fields.push({ field: 'linkSuspect', from: o.reason?.linkSuspect ?? false, to: n.reason?.linkSuspect ?? false });
    const ob = (o.baselines || [])
      .map((x) => x.baselineId)
      .sort()
      .join(',');
    const nb = (n.baselines || [])
      .map((x) => x.baselineId)
      .sort()
      .join(',');
    if (ob !== nb) fields.push({ field: 'baselines', from: o.baselines?.length ?? 0, to: n.baselines?.length ?? 0 });
    if (fields.length) changed.push({ ...brief(n), fields });
  }
  return {
    identical: !added.length && !removed.length && !changed.length,
    added,
    removed,
    changed,
    totals: { from: a?.totals ?? null, to: b?.totals ?? null },
  };
}

// ---------------------------------------------------------------------------
//  Gecis uygulayicisi
// ---------------------------------------------------------------------------
async function applyTransition(req, pid, crId, action, body = {}) {
  const cr0 = await loadCr(prisma, pid, crId);
  const roles = await rolesOf(req, cr0);
  const defs = CR_TRANSITIONS.filter((t) => t.action === action && t.action !== 'decide');
  if (!defs.length) throw bad(`Bilinmeyen geçiş: ${action}.`, 400, 'INVALID_TRANSITION');
  const def = defs.find((t) => t.from.includes(cr0.status));
  const project = await prisma.project.findUnique({ where: { id: pid }, select: { requireFourEyes: true } });
  if (!def)
    throw bad(`"${action}" geçişi ${cr0.status} durumunda yapılamaz.`, 409, 'INVALID_TRANSITION', {
      status: cr0.status,
      allowedActions: allowedActions(cr0, roles, { fourEyes: project?.requireFourEyes }),
    });
  if (!allowedBy(def.who, roles)) throw bad('Bu geçiş için yetkiniz yok.', 403, 'PERMISSION_DENIED', { who: def.who });
  const reason = reasonFrom(body, 'Gerekçe', def.reason);
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  let waivers = null;
  const out = await projectTx(pid, async (tx) => {
    const cr = await loadCr(tx, pid, crId);
    if (cr.status !== cr0.status)
      throw bad('Talep değişti. Yeniden deneyin.', 409, 'VERSION_CONFLICT', { currentVersion: cr.version });
    if (body.expectedVersion !== undefined && body.expectedVersion !== cr.version)
      throw Object.assign(bad('Talep değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: cr.version });
    if (action === 'start_analysis') return startAnalysisTx(tx, cr, actor, actorName, reason);
    const data = { status: def.to, version: { increment: 1 } };
    const now = new Date();
    if (action === 'submit') {
      const n = await tx.changeRequestTarget.count({ where: { changeRequestId: cr.id } });
      if (!n) throw bad('Göndermeden önce en az bir hedef öğe ekleyin.', 400, 'TARGETS_REQUIRED');
      if (!cr.description.trim() && !cr.justification.trim())
        throw bad('Açıklama veya gerekçe zorunludur.', 400, 'DESCRIPTION_REQUIRED');
      data.submittedAt = now;
    }
    if (action === 'start_implementation') data.implementationStartedAt = now;
    if (action === 'mark_implemented') {
      const pending = await tx.changeRequestTarget.findMany({
        where: { changeRequestId: cr.id, status: 'pending' },
        select: { id: true, code: true, entityType: true, entityId: true },
      });
      if (pending.length)
        throw bad('Uygulanmamış hedef var. Hedefi uygulayın veya gerekçeyle muaf tutun.', 409, 'TARGETS_PENDING', {
          targets: pending,
        });
      data.implementedAt = now;
    }
    if (action === 'verify') {
      if (project?.requireFourEyes) {
        const impl = await tx.changeRequestEvent.findFirst({
          where: { changeRequestId: cr.id, action: 'mark_implemented' },
          orderBy: { createdAt: 'desc' },
        });
        if (impl?.actorId === actor)
          throw bad('Dört göz ilkesine göre uygulandığını bildiren kişi doğrulayamaz.', 403, 'FOUR_EYES');
      }
      data.verifiedAt = now;
    }
    if (action === 'close') {
      if (cr.status === 'verified') {
        const waive = Array.isArray(body.waive) ? body.waive.filter((w) => CLOSE_WAIVABLE.includes(w)) : [];
        const blockers = await closeBlockers(tx, cr, { waive });
        const open = blockers.filter((b) => !b.waived);
        if (open.length)
          throw bad('Kapanış engelleri nedeniyle talep kapatılamaz.', 409, 'CLOSE_BLOCKED', { blockers });
        const used = blockers.filter((b) => b.waived);
        if (used.length) {
          const r = reasonFrom(body, 'Muafiyet gerekçesi', true);
          waivers = used.map((b) => ({
            code: b.code,
            count: b.count,
            reason: r,
            by: actor,
            byName: actorName,
            at: now,
          }));
          data.waivers = [...(Array.isArray(cr.waivers) ? cr.waivers : []), ...waivers];
        }
      }
      data.closedAt = now;
      if (reason) data.closeReason = reason;
      if (body.incorporatedInBaselineId !== undefined)
        data.incorporatedInBaselineId = await validateBaselineRef(
          pid,
          body.incorporatedInBaselineId,
          'incorporatedInBaselineId',
        );
    }
    if (action === 'return' || action === 'reopen_analysis' || action === 'reopen_implementation') {
      if (action === 'reopen_implementation') {
        data.implementedAt = null;
        data.verifiedAt = null;
      }
    }
    const updated = await tx.changeRequest.update({ where: { id: cr.id }, data });
    await event(tx, cr, {
      action,
      fromStatus: cr.status,
      toStatus: def.to,
      reason,
      actorId: actor,
      actorName,
      data: waivers ? { waivers } : {},
    });
    await auditCr(tx, cr, {
      action: 'CHANGE_REQUEST_TRANSITION',
      actor,
      field: 'status',
      oldValue: cr.status,
      newValue: def.to,
      reason,
      message: `${cr.code}: ${cr.status} -> ${def.to} (${action}).${waivers ? ` Muafiyet: ${waivers.map((w) => w.code).join(', ')}.` : ''}`,
    });
    if (waivers)
      await auditCr(tx, cr, {
        action: 'CHANGE_REQUEST_WAIVE',
        actor,
        field: 'closeBlockers',
        newValue: auditValue(waivers),
        reason: waivers[0].reason,
        message: `${cr.code}: kapanış engeli muaf tutuldu (${waivers.map((w) => w.code).join(', ')}).`,
      });
    if (action === 'submit') {
      const managers = await managersOf(tx, pid);
      await notifyCr(tx, updated, 'change_request_submitted', [...managers, updated.ownerId], {
        actorId: actor,
        actorName,
        title: `${cr.code} analiz bekliyor: ${cr.title}`,
        mailLine: `${cr.code} değişiklik talebi gönderildi (${actorName}).`,
      });
    }
    if (action === 'return')
      await notifyCr(tx, updated, 'change_request_returned', [updated.requesterId], {
        actorId: actor,
        actorName,
        title: `${cr.code} size geri gönderildi: ${cr.title}`,
        body: reason,
        mailLine: `${cr.code} değişiklik talebi geri gönderildi (${actorName}).`,
      });
    // Geri çekilen talep yöneticilerin iş listesinden düşer, okunmamış bildirimi de kapanır.
    if (action === 'withdraw')
      await tx.notification.updateMany({
        where: {
          projectId: pid,
          readAt: null,
          groupKey: { startsWith: `change-request:change_request_submitted:${cr.id}` },
        },
        data: { readAt: now },
      });
    if (action === 'mark_implemented') {
      const managers = await managersOf(tx, pid);
      await notifyCr(tx, updated, 'change_request_implemented', [updated.requesterId, ...managers], {
        actorId: actor,
        actorName,
        title: `${cr.code} uygulandı. Doğrulama bekliyor.`,
        mailLine: `${cr.code} değişiklik talebi uygulandı (${actorName}).`,
      });
    }
    if (action === 'reject') {
      await tx.changeRequest.update({
        where: { id: cr.id },
        data: {
          decision: 'rejected',
          decisionRationale: reason,
          decidedBy: actor,
          decidedByName: actorName,
          decidedAt: now,
        },
      });
      await notifyCr(tx, updated, 'change_request_decided', [updated.requesterId, updated.ownerId], {
        actorId: actor,
        actorName,
        title: `${cr.code} reddedildi`,
        body: reason || '',
      });
    }
    return tx.changeRequest.findUnique({ where: { id: cr.id } });
  });
  return out;
}

// ---------------------------------------------------------------------------
//  Yollar
// ---------------------------------------------------------------------------
async function prepareDraftChangeRequest(req, pid, input, db, preparedActorName) {
  if (!(await canRaise(req, db))) throw bad('Değişiklik talebi açma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const data = fieldsFrom(
    {
      title: input.title,
      description: input.description || '',
      justification: input.justification || '',
      category: input.category || 'requirement',
      priority: input.priority || 'medium',
      originKind: input.originKind || 'internal',
      originRef: input.originRef || '',
    },
    { create: true },
  );
  const resolved = [];
  for (const t of (input.targets || []).slice(0, 500)) resolved.push(await resolveTarget(req, pid, t, db));
  const actor = actorOf(req);
  let actorName = preparedActorName;
  if (actorName !== undefined) {
    // The transaction participant already locked and resolved this actor.
  } else if (db === prisma) actorName = await authorNameOf(req);
  else {
    const user = req.auth?.userId
      ? await db.user.findUnique({ where: { id: req.auth.userId }, select: { name: true, username: true } })
      : null;
    actorName = req.auth?.userId ? (user?.name || '').trim() || user?.username || req.auth.userId : 'unknown';
  }
  return { data, resolved, actor, actorName };
}

async function writeDraftChangeRequestTx(tx, pid, prepared, auditContext) {
  const { data, resolved, actor, actorName } = prepared;
  const restricted = auditContext?.redactSourceMetadata === true;
  if (restricted && typeof auditContext.bind !== 'function')
    throw new TypeError('An internal audit-scope binder is required for restricted source metadata.');
  const { seq, code } = await nextCode(tx, pid);
  const created = await tx.changeRequest.create({
    data: { projectId: pid, seq, code, ...data, requesterId: actor, requesterName: actorName, attachmentIds: [] },
  });
  await addTargetsTx(tx, created, resolved, { actor });
  const createdEvent = await event(tx, created, {
    action: 'create',
    toStatus: 'draft',
    actorId: actor,
    actorName,
    data: restricted ? { automatic: true } : { targets: resolved.length, automatic: true },
  });
  const createdAudit = await auditCr(tx, created, {
    action: 'CHANGE_REQUEST_CREATE',
    actor,
    newValue: auditValue(
      restricted
        ? { automatic: true, restrictedSource: true }
        : { title: created.title, origin: created.originKind, targets: resolved.map((x) => x.item.code) },
    ),
    message: restricted
      ? `Değişiklik talebi oluşturuldu: ${code} (otomatik taslak).`
      : `Değişiklik talebi oluşturuldu: ${code} "${created.title}" (otomatik taslak).`,
  });
  if (restricted)
    await auditContext.bind(tx, { changeRequestId: created.id, auditId: createdAudit.id, eventId: createdEvent.id });
  return { id: created.id, code: created.code, status: created.status, targets: resolved.length };
}

/** Internal transaction participant: normal draft validation, IDs, events and audit remain atomic.
 * auditContext is server-generated only. A restricted-source caller must bind its audit scope in this transaction.
 */
export async function createDraftChangeRequestTx(tx, req, pid, input, { auditContext } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw bad('Geçersiz talep girdisi.', 400, 'INVALID_FIELD');
  if (input.targets !== undefined && !Array.isArray(input.targets))
    throw bad('Hedefler bir dizi olmalı.', 400, 'INVALID_TARGET');
  if ((input.targets?.length ?? 0) > 500) throw bad('Tek talepte en fazla 500 hedef olabilir.', 400, 'LIMIT_EXCEEDED');
  // The caller holds the project lock. Recheck membership without request-cached role symbols.
  let [member] = await tx.$queryRaw`
    SELECT u.id,u.name,u.username,u."roleKey" AS "systemRoleKey",u."tokenVersion",
      u."mustChangePassword",u."authProvider",m.id AS "memberId",COALESCE(m."roleKey",u."roleKey") AS "roleKey"
    FROM "ProjectMember" m JOIN "User" u ON u.id=m."userId"
    WHERE m."projectId"=${pid} AND m."userId"=${actorOf(req)} AND u."isActive"=true
    FOR SHARE OF m,u`;
  if (!member) {
    // 2.3: üye olmayan Yönetici.
    const o = await oversightMember(tx, pid, actorOf(req), { lock: true });
    if (o) member = { ...o.user, systemRoleKey: o.user.roleKey, memberId: null, roleKey: o.roleKey };
  }
  if (!member || member.systemRoleKey === 'admin')
    throw bad('Bu projeye erişim yetkiniz yok.', 403, 'PROJECT_ACCESS_DENIED');
  if ((req.auth?.tv ?? 0) !== member.tokenVersion)
    throw bad('Oturum sonlandırıldı; yeniden giriş yapın.', 401, 'SESSION_REVOKED');
  if (member.authProvider === 'local' && member.mustChangePassword)
    throw bad('Devam etmeden önce parolanızı değiştirin.', 403, 'PASSWORD_CHANGE_REQUIRED');
  await tx.$queryRaw`SELECT key FROM "SystemRole" WHERE key=${member.roleKey} FOR SHARE`;
  const levels = [req.auth?.clearanceLevel, currentClearance()].filter(isValidClearanceLevel);
  const level = levels.length ? Math.min(...levels) : 1;
  const fresh = {
    auth: { ...req.auth, clearanceLevel: level, roleKey: member.systemRoleKey },
    params: { pid },
    projectAccess: { projectId: pid, roleKey: member.roleKey, memberId: member.memberId },
  };
  return withAccessScope(level, async () => {
    setCurrentModel(await getModel(tx, pid));
    const name = (member.name || '').trim() || member.username || member.id;
    const prepared = await prepareDraftChangeRequest(fresh, pid, input, tx, name);
    return writeDraftChangeRequestTx(tx, pid, prepared, auditContext);
  });
}

/**
 * 7a: iceriden TASLAK degisiklik talebi (orn. musteri revizyonu ice alimi). POST /change-requests
 * ile ayni kurallar (kod, hedefler, olay, denetim) — kendi proje transaction'inda.
 * @param input { title, description?, justification?, category?, priority?, originKind?, originRef?, targets:[{entityType, entityId, intendedChange?}] }
 */
export async function createDraftChangeRequest(req, pid, input) {
  const prepared = await prepareDraftChangeRequest(req, pid, input, prisma);
  return projectTx(pid, (tx) => writeDraftChangeRequestTx(tx, pid, prepared));
}

export function changeRequestRouter() {
  const r = express.Router({ mergeParams: true });
  r.use('/change-requests/:crId', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    return assertPublishedChangeAccess(prisma, req.params.pid, req.params.crId, actorOf(req), currentClearance()).then(
      () => next(),
      (e) => fail(res, e),
    );
  });

  // --- Politika (supheli yayilimi + talep kurallari) ------------------------
  r.get(
    '/change-policy',
    wrap(async (req, res) => {
      res.json(await policyOf(req.params.pid));
    }),
  );
  r.put(
    '/change-policy',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await resolveRequestRole(prisma, req);
      if (!isProjectLead(req)) throw bad('Yalnızca Proje Yürütücüsü değiştirebilir.', 403, 'PROJECT_LEAD_REQUIRED');
      const b = req.body || {};
      const reason = reasonFrom(b, 'Politika değişikliği gerekçesi', true);
      const data = {};
      if (b.suspectPropagation !== undefined)
        data.suspectPropagation = enumOf(b.suspectPropagation, SUSPECT_PROPAGATION_MODES, 'suspectPropagation');
      if (b.suspectMaxDepth !== undefined) {
        if (
          !Number.isInteger(b.suspectMaxDepth) ||
          b.suspectMaxDepth < 1 ||
          b.suspectMaxDepth > SUSPECT_MAX_DEPTH_LIMIT
        )
          throw bad(
            `suspectMaxDepth 1-${SUSPECT_MAX_DEPTH_LIMIT} arasında bir tam sayı olmalıdır.`,
            400,
            'INVALID_FIELD',
          );
        data.suspectMaxDepth = b.suspectMaxDepth;
      }
      for (const k of ['changeRequiresRequest', 'changeRequestCloseRequiresApproval'])
        if (b[k] !== undefined) {
          if (typeof b[k] !== 'boolean') throw bad(`${k} değeri true veya false olmalıdır.`, 400, 'INVALID_FIELD');
          data[k] = b[k];
        }
      if (!Object.keys(data).length) throw bad('Değiştirilecek alan yok.', 400, 'NO_CHANGE');
      const before = await policyOf(pid);
      await projectTx(pid, async (tx) => {
        await tx.project.update({ where: { id: pid }, data });
        await audit(tx, pid, {
          action: 'CHANGE_POLICY_UPDATE',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          field: Object.keys(data).join(','),
          oldValue: auditValue(before),
          newValue: auditValue({ ...before, ...data }),
          reason,
          message: `Değişiklik politikası güncellendi (${Object.keys(data).join(', ')}).`,
        });
      });
      res.json(await policyOf(pid));
    }),
  );

  r.get(
    '/change-requests/meta',
    wrap(async (req, res) => {
      res.json({
        statuses: CR_STATUSES,
        transitions: CR_TRANSITIONS,
        categories: CR_CATEGORIES,
        priorities: CR_PRIORITIES,
        origins: CR_ORIGINS,
        decisions: CR_DECISIONS,
        targetTypes: CR_TARGET_TYPES,
        closeWaivable: CLOSE_WAIVABLE,
        policy: await policyOf(req.params.pid),
        canManage: await canManage(req),
        canCreate: await canRaise(req),
      });
    }),
  );

  r.get(
    '/change-requests',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const q = req.query || {};
      const where = { projectId: pid };
      if (q.status) {
        const list = String(q.status)
          .split(',')
          .filter((s) => CR_STATUSES.includes(s));
        if (list.length) where.status = { in: list };
      } else if (q.open === 'true') where.status = { in: OPEN_STATUSES };
      if (q.mine === 'true') where.OR = [{ requesterId: actorOf(req) }, { ownerId: actorOf(req) }];
      if (q.ownerId) where.ownerId = String(q.ownerId);
      if (q.entityId)
        where.targets = {
          some: { entityId: String(q.entityId), ...readerArtifactWhere(actorOf(req), currentClearance() ?? 1) },
        };
      if (q.q) {
        const term = String(q.q).slice(0, 100);
        where.AND = [
          {
            OR: [{ title: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }],
          },
        ];
      }
      const offset = Math.max(0, Number.parseInt(q.offset, 10) || 0);
      const limit = Math.min(Math.max(Number.parseInt(q.limit, 10) || 50, 1), 200);
      const [total, rows] = await Promise.all([
        prisma.changeRequest.count({ where }),
        prisma.changeRequest.findMany({
          where,
          orderBy: [{ seq: 'desc' }],
          skip: offset,
          take: limit,
          include: { _count: { select: { targets: true } } },
        }),
      ]);
      res.json({
        total,
        offset,
        limit,
        nextOffset: offset + limit < total ? offset + limit : null,
        data: rows.map((x) => ({ ...crSummary(x), targetCount: x._count.targets })),
      });
    }),
  );

  r.post(
    '/change-requests',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      if (!(await canRaise(req))) throw bad('Değişiklik talebi açma yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const b = req.body || {};
      const data = fieldsFrom(b, { create: true });
      const ownerId = await validateOwner(pid, b.ownerId);
      const raisedAgainstBaselineId = await validateBaselineRef(
        pid,
        b.raisedAgainstBaselineId,
        'raisedAgainstBaselineId',
      );
      const attachmentIds = await validateAttachments(pid, b.attachmentIds);
      if (b.targets !== undefined && (!Array.isArray(b.targets) || b.targets.length > 500))
        throw bad('targets en fazla 500 öğe içeren bir dizi olmalıdır.', 400, 'INVALID_FIELD');
      const resolved = [];
      for (const t of b.targets || []) resolved.push(await resolveTarget(req, pid, t));
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const cr = await projectTx(pid, async (tx) => {
        const { seq, code } = await nextCode(tx, pid);
        const created = await tx.changeRequest.create({
          data: {
            projectId: pid,
            seq,
            code,
            ...data,
            requesterId: actor,
            requesterName: actorName,
            ownerId: ownerId ?? null,
            raisedAgainstBaselineId: raisedAgainstBaselineId ?? null,
            attachmentIds: attachmentIds ?? [],
          },
        });
        await addTargetsTx(tx, created, resolved, { actor });
        await event(tx, created, {
          action: 'create',
          toStatus: 'draft',
          actorId: actor,
          actorName,
          data: { targets: resolved.length },
        });
        await auditCr(tx, created, {
          action: 'CHANGE_REQUEST_CREATE',
          actor,
          newValue: auditValue({
            title: created.title,
            category: created.category,
            priority: created.priority,
            targets: resolved.map((x) => x.item.code),
          }),
          message: `Değişiklik talebi oluşturuldu: ${code} "${created.title}".`,
        });
        if (ownerId && ownerId !== actor)
          await notifyCr(tx, created, 'change_request_assigned', [ownerId], {
            actorId: actor,
            actorName,
            title: `${code} size atandı`,
          });
        return created;
      });
      let final = cr;
      if (b.submit === true) final = await applyTransition(req, pid, cr.id, 'submit', {});
      res.status(201).json(await crView(req, await loadCr(prisma, pid, final.id)));
    }),
  );

  r.get(
    '/change-requests/:crId',
    wrap(async (req, res) => {
      const cr = await loadCr(prisma, req.params.pid, req.params.crId);
      res.json(await crView(req, cr));
    }),
  );

  r.patch(
    '/change-requests/:crId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      const b = req.body || {};
      const data = fieldsFrom(b);
      const contentKeys = Object.keys(data).filter((k) => !['effortNotes', 'riskNotes'].includes(k));
      if (contentKeys.length) {
        const editable =
          (cr0.status === 'draft' && (roles.requester || roles.manager)) ||
          (SCOPE_EDITABLE.includes(cr0.status) && roles.manager);
        if (!editable)
          throw bad(
            `Talep ${cr0.status} durumunda düzenlenemez.`,
            cr0.status === 'draft' ? 403 : 409,
            cr0.status === 'draft' ? 'PERMISSION_DENIED' : 'NOT_EDITABLE',
          );
      }
      if (
        (data.effortNotes !== undefined || data.riskNotes !== undefined) &&
        !(roles.manager || roles.owner || (cr0.status === 'draft' && roles.requester))
      )
        throw bad('Efor ve risk notlarını yalnızca sorumlu veya yönetici yazabilir.', 403, 'PERMISSION_DENIED');
      if (cr0.status === 'closed') throw bad('Kapalı talep düzenlenemez.', 409, 'NOT_EDITABLE');
      const ownerId = await validateOwner(pid, b.ownerId);
      if (ownerId !== undefined) {
        if (!roles.manager && !(cr0.status === 'draft' && roles.requester))
          throw bad('Sorumluyu yalnızca yönetici atayabilir.', 403, 'PERMISSION_DENIED');
        data.ownerId = ownerId;
      }
      const raised = await validateBaselineRef(pid, b.raisedAgainstBaselineId, 'raisedAgainstBaselineId');
      if (raised !== undefined) data.raisedAgainstBaselineId = raised;
      const incorporated = await validateBaselineRef(pid, b.incorporatedInBaselineId, 'incorporatedInBaselineId');
      if (incorporated !== undefined) {
        if (!roles.manager) throw bad('Yalnızca yönetici atayabilir.', 403, 'PERMISSION_DENIED');
        data.incorporatedInBaselineId = incorporated;
      }
      const attachments = await validateAttachments(pid, b.attachmentIds);
      if (attachments !== undefined) data.attachmentIds = attachments;
      if (!Object.keys(data).length) throw bad('Değiştirilecek alan yok.', 400, 'NO_CHANGE');
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        const cr = await loadCr(tx, pid, cr0.id);
        if (b.expectedVersion !== undefined && b.expectedVersion !== cr.version)
          throw Object.assign(bad('Talep değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: cr.version });
        const updated = await tx.changeRequest.update({
          where: { id: cr.id },
          data: { ...data, version: { increment: 1 } },
        });
        const fields = Object.keys(data);
        await event(tx, cr, { action: 'edit', actorId: actor, actorName, data: { fields } });
        await auditCr(tx, cr, {
          action: 'CHANGE_REQUEST_UPDATE',
          actor,
          field: fields.join(','),
          oldValue: auditValue(Object.fromEntries(fields.map((f) => [f, cr[f]]))),
          newValue: auditValue(data),
          message: `${cr.code} güncellendi (${fields.join(', ')}).`,
        });
        if (data.ownerId && data.ownerId !== cr.ownerId && data.ownerId !== actor)
          await notifyCr(tx, updated, 'change_request_assigned', [data.ownerId], {
            actorId: actor,
            actorName,
            title: `${cr.code} size atandı`,
          });
      });
      res.json(await crView(req, await loadCr(prisma, pid, cr0.id)));
    }),
  );

  r.delete(
    '/change-requests/:crId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      if (cr0.status !== 'draft') throw bad('Yalnızca taslak talep silinebilir.', 409, 'NOT_DRAFT');
      if (!roles.requester && !roles.manager) throw bad('Silme yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const reason = reasonFrom(req.body, 'Silme gerekçesi', true);
      const actor = actorOf(req);
      await projectTx(pid, async (tx) => {
        await tx.changeRequest.update({
          where: { id: cr0.id },
          data: { deletedAt: new Date(), deletedBy: actor, deleteReason: reason },
        });
        await event(tx, cr0, { action: 'delete', reason, actorId: actor, actorName: await authorNameOf(req) });
        await auditCr(tx, cr0, {
          action: 'CHANGE_REQUEST_DELETE',
          actor,
          reason,
          message: `${cr0.code} (taslak) silindi.`,
        });
      });
      res.json({ ok: true, id: cr0.id, code: cr0.code });
    }),
  );

  // --- Kapsam (hedefler) ------------------------------------------------------
  r.post(
    '/change-requests/:crId/targets',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      const b = req.body || {};
      const list = Array.isArray(b.targets) ? b.targets : [b];
      if (!list.length || list.length > 500)
        throw bad('targets 1 ile 500 arasında öğe içeren bir dizi olmalıdır.', 400, 'INVALID_FIELD');
      let scopeExtension = false;
      if (cr0.status === 'draft') {
        if (!roles.requester && !roles.manager) throw bad('Yetkiniz yok.', 403, 'PERMISSION_DENIED');
      } else if (SCOPE_EDITABLE.includes(cr0.status)) {
        if (!roles.manager) throw bad('Kapsamı yalnızca yönetici değiştirebilir.', 403, 'PERMISSION_DENIED');
      } else if (IMPLEMENTABLE.includes(cr0.status)) {
        if (!roles.manager && !roles.owner)
          throw bad('Kapsamı yalnızca sorumlu veya yönetici genişletebilir.', 403, 'PERMISSION_DENIED');
        scopeExtension = true;
      } else throw bad(`Talep ${cr0.status} durumunda kapsam değiştirilemez.`, 409, 'NOT_EDITABLE');
      const reason = reasonFrom(b, 'Kapsam genişletme gerekçesi', scopeExtension);
      const resolved = [];
      for (const t of list) resolved.push(await resolveTarget(req, pid, t));
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const created = await projectTx(pid, async (tx) => {
        const cr = await loadCr(tx, pid, cr0.id);
        const rows = await addTargetsTx(tx, cr, resolved, { actor, scopeExtension });
        if (rows.length) {
          await tx.changeRequest.update({ where: { id: cr.id }, data: { version: { increment: 1 } } });
          await event(tx, cr, {
            action: scopeExtension ? 'SCOPE_EXTENDED' : 'targets_added',
            reason,
            actorId: actor,
            actorName,
            // A heading and text in the same document can have the same code.
            // Keep the old codes and link to the target rows, never copy their content.
            data: { codes: rows.map((x) => x.code), ...(!scopeExtension && { targetIds: rows.map((x) => x.id) }) },
          });
          await auditCr(tx, cr, {
            action: 'CHANGE_REQUEST_SCOPE_ADD',
            actor,
            reason,
            field: 'targets',
            newValue: auditValue(
              rows.map((x) => ({ entityType: x.entityType, entityId: x.entityId, code: x.code, scopeExtension })),
            ),
            message: `${cr.code}: ${rows.length} hedef eklendi${scopeExtension ? ' (kapsam genişletme)' : ''}.`,
          });
        }
        return rows;
      });
      res.status(201).json({ added: created.length, ...(await crView(req, await loadCr(prisma, pid, cr0.id))) });
    }),
  );

  r.patch(
    '/change-requests/:crId/targets/:targetId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      const t0 = await prisma.changeRequestTarget.findFirst({
        where: { id: req.params.targetId, changeRequestId: cr0.id },
      });
      if (!t0) throw bad('Hedef bulunamadı.', 404, 'TARGET_NOT_FOUND');
      const b = req.body || {};
      const data = {};
      let reason = null;
      // Tur 2 (B2-10): talep durumu / rol denetimi; proje kilidi altinda taze satirla yinelenir.
      const assertTargetEdit = (cr, rl) => {
        if (b.intendedChange !== undefined || b.proposalId !== undefined) {
          const editable =
            (cr.status === 'draft' && (rl.requester || rl.manager)) ||
            (OPEN_STATUSES.includes(cr.status) && (rl.manager || rl.owner));
          if (!editable) throw bad('Hedefi düzenleme yetkiniz yok.', 403, 'PERMISSION_DENIED');
        }
        if (b.status !== undefined && ['pending', 'implemented', 'waived'].includes(b.status)) {
          if (!IMPLEMENTABLE.includes(cr.status) && !(cr.status === 'implemented' && b.status === 'waived'))
            throw bad('Hedef durumu yalnızca uygulama sırasında değiştirilebilir.', 409, 'NOT_IMPLEMENTING');
          if (!rl.manager && !rl.owner)
            throw bad('Bu işlemi yalnızca sorumlu veya yönetici yapabilir.', 403, 'PERMISSION_DENIED');
        }
      };
      if (b.intendedChange !== undefined || b.proposalId !== undefined) {
        assertTargetEdit(cr0, roles);
        if (b.intendedChange !== undefined)
          data.intendedChange = optString(b.intendedChange, 'intendedChange', 5000) ?? '';
        if (b.proposalId !== undefined) {
          if (b.proposalId === null) data.proposalId = null;
          else {
            const p = await prisma.changeProposal.findFirst({
              where: { id: String(b.proposalId), projectId: pid, entityType: t0.entityType, entityId: t0.entityId },
              select: { id: true },
            });
            if (!p) throw bad('Bağlı öneri bu öğeye ait değil.', 400, 'INVALID_PROPOSAL');
            data.proposalId = p.id;
          }
        }
      }
      if (b.status !== undefined) {
        if (!['pending', 'implemented', 'waived'].includes(b.status))
          throw bad('status değeri pending, implemented veya waived olmalıdır.', 400, 'INVALID_FIELD');
        if (!IMPLEMENTABLE.includes(cr0.status) && !(cr0.status === 'implemented' && b.status === 'waived'))
          throw bad('Hedef durumu yalnızca uygulama sırasında değiştirilebilir.', 409, 'NOT_IMPLEMENTING');
        if (!roles.manager && !roles.owner)
          throw bad('Bu işlemi yalnızca sorumlu veya yönetici yapabilir.', 403, 'PERMISSION_DENIED');
        data.status = b.status;
        if (b.status === 'waived') {
          reason = reasonFrom(b, 'Muafiyet gerekçesi', true);
          Object.assign(data, { waivedReason: reason, waivedBy: actorOf(req), waivedAt: new Date() });
        } else if (b.status === 'implemented') {
          const item = await loadItem(prisma, pid, t0.entityType, t0.entityId);
          Object.assign(data, {
            implementedVersion: item.version ?? null,
            implementedAt: new Date(),
            implementedBy: actorOf(req),
          });
        } else
          Object.assign(data, {
            implementedVersion: null,
            implementedAt: null,
            implementedBy: null,
            waivedReason: null,
            waivedBy: null,
            waivedAt: null,
          });
      }
      if (!Object.keys(data).length) throw bad('Değiştirilecek alan yok.', 400, 'NO_CHANGE');
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      await projectTx(pid, async (tx) => {
        const cr1 = await loadCr(tx, pid, cr0.id);
        assertTargetEdit(cr1, await rolesOf(req, cr1));
        const t1 = await tx.changeRequestTarget.findFirst({ where: { id: t0.id, changeRequestId: cr1.id } });
        if (!t1) throw bad('Hedef bulunamadı.', 404, 'TARGET_NOT_FOUND');
        const publicData = { ...data };
        if (data.proposalId) {
          const [restricted] =
            await tx.$queryRaw`SELECT 1 FROM "WhatIfPublishedArtifact" WHERE "projectId"=${pid} AND "proposalId"=${data.proposalId}`;
          if (restricted) delete publicData.proposalId;
        }
        if (Object.hasOwn(data, 'proposalId'))
          await tx.$executeRaw`DELETE FROM "WhatIfTargetProposal" WHERE "targetId"=${t0.id}`;
        await tx.changeRequestTarget.update({ where: { id: t0.id }, data });
        await event(tx, cr0, {
          action: 'target_updated',
          reason,
          actorId: actor,
          actorName,
          data: { targetId: t0.id, code: t0.code, fields: Object.keys(data) },
        });
        await auditCr(tx, cr0, {
          action: data.status === 'waived' ? 'CHANGE_REQUEST_TARGET_WAIVE' : 'CHANGE_REQUEST_TARGET_UPDATE',
          actor,
          reason,
          field: Object.keys(data).join(','),
          newValue: auditValue({ targetId: t0.id, code: t0.code, ...publicData }),
          message: `${cr0.code}: hedef ${t0.code} güncellendi (${Object.keys(data).join(', ')}).`,
        });
      });
      res.json(await crView(req, await loadCr(prisma, pid, cr0.id)));
    }),
  );

  r.delete(
    '/change-requests/:crId/targets/:targetId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      const t0 = await prisma.changeRequestTarget.findFirst({
        where: { id: req.params.targetId, changeRequestId: cr0.id },
      });
      if (!t0) throw bad('Hedef bulunamadı.', 404, 'TARGET_NOT_FOUND');
      if (!SCOPE_EDITABLE.includes(cr0.status))
        throw bad(
          'Hedef yalnızca analiz tamamlanmadan çıkarılabilir. Daha sonra hedefi muaf tutun.',
          409,
          'NOT_EDITABLE',
        );
      if (!(cr0.status === 'draft' && roles.requester) && !roles.manager)
        throw bad('Yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const reason = reasonFrom(req.body, 'Çıkarma gerekçesi', cr0.status !== 'draft');
      const actor = actorOf(req);
      await projectTx(pid, async (tx) => {
        await tx.changeRequestTarget.delete({ where: { id: t0.id } });
        await tx.changeRequest.update({ where: { id: cr0.id }, data: { version: { increment: 1 } } });
        await event(tx, cr0, {
          action: 'target_removed',
          reason,
          actorId: actor,
          actorName: await authorNameOf(req),
          data: { code: t0.code },
        });
        await auditCr(tx, cr0, {
          action: 'CHANGE_REQUEST_SCOPE_REMOVE',
          actor,
          reason,
          field: 'targets',
          oldValue: auditValue({ entityType: t0.entityType, entityId: t0.entityId, code: t0.code }),
          message: `${cr0.code}: hedef çıkarıldı (${t0.code}).`,
        });
      });
      res.json(await crView(req, await loadCr(prisma, pid, cr0.id)));
    }),
  );

  // --- Gecisler ---------------------------------------------------------------
  r.post(
    '/change-requests/:crId/transition',
    wrap(async (req, res) => {
      const b = req.body || {};
      const action = typeof b.action === 'string' ? b.action : null;
      if (!action) throw bad('action alanı zorunludur.', 400, 'INVALID_TRANSITION');
      if (action === 'decide') throw bad('Karar için POST /decision kullanın.', 400, 'INVALID_TRANSITION');
      const cr = await applyTransition(req, req.params.pid, req.params.crId, action, b);
      res.json(await crView(req, cr));
    }),
  );

  r.post(
    '/change-requests/:crId/decision',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      if (!roles.manager) throw bad('Karar yetkiniz yok (manage_change_requests).', 403, 'PERMISSION_DENIED');
      if (!['submitted', 'in_analysis'].includes(cr0.status))
        throw bad('Karar yalnız gönderilmiş veya analiz aşamasındaki talepte verilebilir.', 409, 'INVALID_TRANSITION', {
          status: cr0.status,
        });
      const b = req.body || {};
      const decision = enumOf(b.decision, CR_DECISIONS, 'decision');
      if (!decision)
        throw bad('decision alanı zorunludur ve approved, rejected veya deferred olmalıdır.', 400, 'INVALID_FIELD');
      const rationale = reasonFrom({ reason: b.rationale ?? b.reason }, 'Karar gerekçesi', true);
      const project = await prisma.project.findUnique({
        where: { id: pid },
        select: { requireFourEyes: true, requireSignature: true },
      });
      const me = actorOf(req);
      if (project?.requireFourEyes && cr0.requesterId === me)
        throw bad('Dört göz ilkesine göre talep sahibi kendi talebine karar veremez.', 403, 'FOUR_EYES');
      if (decision === 'approved') {
        const n =
          await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM "ChangeRequestImpact" WHERE "changeRequestId" = ${cr0.id}`;
        if (!n[0]?.n) throw bad('Onaydan önce etki analizi kaydedilmelidir.', 409, 'IMPACT_ANALYSIS_REQUIRED');
      }
      if (b.board !== undefined && (!Array.isArray(b.board) || b.board.length > 50))
        throw bad('board en fazla 50 kullanıcı içeren bir dizi olmalıdır.', 400, 'INVALID_FIELD');
      const boardIds = [...new Set((b.board || []).map(String))];
      const members = boardIds.length ? await projectMembers(prisma, pid, boardIds) : new Map();
      const missing = boardIds.filter((id) => !members.has(id));
      if (missing.length)
        throw bad('Kurul üyeleri projenin aktif üyeleri olmalıdır.', 400, 'BOARD_MEMBER_INVALID', { userIds: missing });
      const board = boardIds.map((id) => ({
        userId: id,
        name: members.get(id).name,
        roleKey: members.get(id).roleKey,
      }));
      const wantSign = b.password !== undefined || project?.requireSignature;
      if (wantSign)
        await verifySignature(prisma, {
          userId: me,
          password: b.password,
          pid,
          getDirectory: () => ldapSettings.current(),
        });
      const actorName = await authorNameOf(req);
      const now = new Date();
      await projectTx(pid, async (tx) => {
        let cr = await loadCr(tx, pid, cr0.id);
        if (!['submitted', 'in_analysis'].includes(cr.status))
          throw bad('Talep değişti.', 409, 'VERSION_CONFLICT', { currentVersion: cr.version });
        if (b.expectedVersion !== undefined && b.expectedVersion !== cr.version)
          throw Object.assign(bad('Talep değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: cr.version });
        // Kilit beklenirken rol alınmış, kural açılmış veya analiz kaybolmuş olabilir. İstek önbelleği kullanılmaz.
        const role = await resolveProjectRole(tx, pid, me);
        if (!permits(role?.permissions, 'manage_change_requests'))
          throw bad('Karar yetkiniz yok (manage_change_requests).', 403, 'PERMISSION_DENIED');
        const rule = await tx.project.findUnique({ where: { id: pid }, select: { requireFourEyes: true } });
        if (rule?.requireFourEyes && cr.requesterId === me)
          throw bad('Dört göz ilkesine göre talep sahibi kendi talebine karar veremez.', 403, 'FOUR_EYES');
        if (decision === 'approved') {
          const [saved] =
            await tx.$queryRaw`SELECT COUNT(*)::int AS n FROM "ChangeRequestImpact" WHERE "changeRequestId" = ${cr.id}`;
          if (!saved?.n) throw bad('Onaydan önce etki analizi kaydedilmelidir.', 409, 'IMPACT_ANALYSIS_REQUIRED');
        }
        if (cr.status === 'submitted') cr = await startAnalysisTx(tx, cr, me, actorName);
        const updated = await tx.changeRequest.update({
          where: { id: cr.id },
          data: {
            status: decision,
            decision,
            decisionRationale: rationale,
            decisionBoard: board,
            decidedBy: me,
            decidedByName: actorName,
            decidedAt: now,
            decisionSignedAt: wantSign ? now : null,
            decisionSignatureMeaning: wantSign ? `change_request_${decision}` : null,
            version: { increment: 1 },
          },
        });
        await event(tx, cr, {
          action: 'decide',
          fromStatus: 'in_analysis',
          toStatus: decision,
          reason: rationale,
          actorId: me,
          actorName,
          data: { decision, board, signed: Boolean(wantSign) },
        });
        await auditCr(tx, cr, {
          action: 'CHANGE_REQUEST_DECISION',
          actor: me,
          field: 'status',
          oldValue: 'in_analysis',
          newValue: decision,
          reason: rationale,
          message: `${cr.code} kararı: ${decision}${wantSign ? ' (e-imzalı)' : ''}. Kurul: ${board.map((x) => x.name).join(', ') || '-'}.`,
        });
        await notifyCr(tx, updated, 'change_request_decided', [cr.requesterId, cr.ownerId, ...boardIds], {
          actorId: me,
          actorName,
          title: `${cr.code} kararı: ${CR_DECISION_TR[decision]}`,
          body: rationale,
          mailLine: `${cr.code} değişiklik talebi karara bağlandı: ${CR_DECISION_TR[decision]}.`,
        });
        if (decision === 'approved') {
          // Icerigi yalniz dokuman sahibi degistirebilir: is ona duyurulur.
          const pending = await tx.changeRequestTarget.findMany({
            where: { changeRequestId: cr.id, status: 'pending' },
            select: { entityType: true, entityId: true },
          });
          const docs = await itemDocumentsBulk(tx, pending);
          const owners = [...docs.values()].map((d) => d.ownerId).filter((id) => id && id !== cr.ownerId);
          await notifyCr(tx, updated, 'change_request_assigned', owners, {
            actorId: me,
            actorName,
            title: `${cr.code}: dokümanınızda uygulanacak değişiklik var`,
            body: cr.title,
          });
        }
      });
      res.json(await crView(req, await loadCr(prisma, pid, cr0.id)));
    }),
  );

  // --- Etki analizi (dondurulmus) ----------------------------------------------
  r.post(
    '/change-requests/:crId/impact-analysis',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr0 = await loadCr(prisma, pid, req.params.crId);
      const roles = await rolesOf(req, cr0);
      const mayRecord = (r) => {
        if (!r.manager && !r.owner)
          throw bad('Etki analizini talebin sorumlusu veya yönetici kaydedebilir.', 403, 'PERMISSION_DENIED');
      };
      mayRecord(roles);
      if (!['submitted', 'in_analysis'].includes(cr0.status))
        throw bad(`Etki analizi yalnızca analiz aşamasında kaydedilebilir (${cr0.status}).`, 409, 'NOT_IN_ANALYSIS');
      const params = analysisParams(req.body);
      const bound = await hasPublication(prisma, pid, cr0.id);
      const legacy = bound ? null : await runAnalysis(req, pid, cr0, params);
      const saved = await projectTx(
        pid,
        async (tx) => {
          const cr = await loadCr(tx, pid, cr0.id);
          if (!['submitted', 'in_analysis'].includes(cr.status))
            throw bad('Talep analiz aşamasında değil.', 409, 'NOT_IN_ANALYSIS');
          // Sorumlu bu arada değişmiş olabilir.
          mayRecord(await rolesOf(req, cr));
          const { data, actorName } = bound
            ? await (await import('./whatIfPublishedImpact.js')).publishedImpact(tx, req, pid, cr, params, true)
            : { data: legacy, actorName: await authorNameOf(req, tx) };
          return saveImpactSnapshotTx(tx, pid, cr, data, actorOf(req), actorName);
        },
        bound ? 'RepeatableRead' : undefined,
      );
      res.status(201).json(impactSnapshotView(saved));
    }),
  );

  r.get(
    '/change-requests/:crId/impact-analysis',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr = await loadCr(prisma, pid, req.params.crId);
      const row = await snapshotRow(cr, req.query.seq);
      await assertImpactReadable(req, row);
      res.json(impactSnapshotView(row));
    }),
  );

  r.get(
    '/change-requests/:crId/impact-analysis/diff',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr = await loadCr(prisma, pid, req.params.crId);
      let row, current;
      if (await hasPublication(prisma, pid, cr.id)) {
        const { publishedImpact } = await import('./whatIfPublishedImpact.js');
        const comparison = await projectTx(
          pid,
          (tx) => publishedImpact(tx, req, pid, cr, analysisParams({}), false, req.query.seq),
          'RepeatableRead',
        );
        row = comparison.snapshot;
        current = comparison.data;
      } else {
        row = await snapshotRow(cr, req.query.seq);
        await assertImpactReadable(req, row);
        current = await runAnalysis(req, pid, cr, row.data.params || analysisParams({}));
      }
      res.json({
        changeRequestId: cr.id,
        seq: row.seq,
        snapshotHash: row.hash,
        hashValid: impactHash(stripGen(row.data)) === row.hash,
        currentHash: impactHash(current),
        ...diffImpact(row.data, current),
      });
    }),
  );

  // --- Uygulama izleme -----------------------------------------------------------
  r.get(
    '/change-requests/:crId/changes',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr = await loadCr(prisma, pid, req.params.crId);
      res.json({
        changeRequestId: cr.id,
        code: cr.code,
        versions: await crVersions(req, pid, cr),
      });
    }),
  );

  r.get(
    '/item-change-requests',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const entityType = String(req.query.entityType || '');
      const entityId = String(req.query.entityId || '');
      const item = await loadItem(prisma, pid, entityType, entityId);
      const perms = await userPermissions(prisma, req);
      if (!permits(perms, 'read', item.component ?? null))
        throw bad('Bu ogeyi okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const targets = await prisma.changeRequestTarget.findMany({
        where: { projectId: pid, entityType, entityId },
        include: { changeRequest: true },
        orderBy: { createdAt: 'desc' },
      });
      const proposalLinks = await visibleTargetProposals(prisma, pid, targets, actorOf(req), currentClearance());
      const versions = await versionsOf(req, pid, {
        itemKind: entityType,
        itemId: entityId,
        changeRequestId: { not: null },
      });
      res.json({
        entityType,
        entityId,
        code: item.code,
        changeRequests: targets.map((t) => ({
          ...crSummary(t.changeRequest),
          target: targetView(t, item, proposalLinks),
        })),
        versions,
      });
    }),
  );

  // --- Disa aktarma ---------------------------------------------------------------
  r.get(
    '/change-requests/:crId/export',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const cr = await loadCr(prisma, pid, req.params.crId);
      const format = String(req.query.format || 'docx');
      if (format !== 'docx') throw bad('format değeri docx olmalıdır.', 400, 'INVALID_FORMAT');
      const view = await crView(req, cr);
      const versions = await crVersions(req, pid, cr);
      const latest = view.impactAnalyses[0]
        ? await snapshotRow(cr, String(view.impactAnalyses[0].seq)).catch(() => null)
        : null;
      const buf = changeRequestDocx(view, versions, latest);
      await audit(prisma, pid, {
        action: 'EXPORT',
        entityType: 'change-request',
        entityId: cr.id,
        textId: cr.code,
        actor: actorOf(req),
        field: 'form-docx',
        message: `${cr.code} talep formu dışa aktarıldı (docx).`,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Classification-Level', String(cr.clearanceLevel));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeFileName(`${cr.code}_Degisiklik_Talebi`)}.docx"`,
      );
      res.end(buf);
    }),
  );

  r.get(
    '/change-log/export',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const q = req.query || {};
      const format = String(q.format || 'xlsx');
      const log = await changeLog(req, pid, q);
      if (format === 'json') return res.json(log);
      if (format !== 'xlsx') throw bad('format değeri xlsx veya json olmalıdır.', 400, 'INVALID_FORMAT');
      await audit(prisma, pid, {
        action: 'EXPORT',
        entityType: 'change-log',
        entityId: pid,
        actor: actorOf(req),
        field: 'change-log-xlsx',
        newValue: auditValue({
          from: log.from,
          to: log.to,
          requests: log.requests.length,
          versions: log.versions.length,
        }),
        message: `Değişiklik günlüğü dışa aktarıldı (${log.requests.length} talep, ${log.versions.length} sürüm).`,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="Degisiklik_Gunlugu.xlsx"`);
      const x = new XlsxStreamWriter(res, ['Talepler', 'Sürümler']);
      await x.start();
      await x.addSheet(
        'Talepler',
        { widths: [12, 40, 16, 14, 20, 20, 20, 10, 10, 30], freezeHeader: true },
        async (s) => {
          await s.addRow(
            [
              'Kod',
              'Başlık',
              'Durum',
              'Karar',
              'Karar tarihi',
              'Uygulandı',
              'Kapandı',
              'Öğe',
              'Sürüm',
              'İçeren baseline',
            ],
            XLSX_STYLE.HEADER_BLUE,
          );
          for (const r0 of log.requests)
            await s.addRow([
              r0.code,
              r0.title,
              r0.status,
              r0.decision || '',
              r0.decidedAt ? new Date(r0.decidedAt).toISOString() : '',
              r0.implementedAt ? new Date(r0.implementedAt).toISOString() : '',
              r0.closedAt ? new Date(r0.closedAt).toISOString() : '',
              r0.items,
              r0.versions,
              r0.incorporatedInBaselineId || '',
            ]);
        },
      );
      await x.addSheet('Sürümler', { widths: [12, 16, 14, 8, 22, 24, 30, 12], freezeHeader: true }, async (s) => {
        await s.addRow(
          ['Talep', 'Öğe', 'Tür', 'Sürüm', 'Tarih', 'Değiştiren', 'Not', 'Kaynak'],
          XLSX_STYLE.HEADER_BLUE,
        );
        for (const v of log.versions)
          await s.addRow([
            v.changeRequestCode,
            v.code,
            v.itemKind,
            v.version,
            new Date(v.changedAt).toISOString(),
            v.changedByName || v.changedBy || '',
            v.changeNote || '',
            v.source,
          ]);
      });
      await x.finish();
    }),
  );

  return r;
}

const stripGen = (data) => {
  const { generatedAt: _a, generatedBy: _b, ...rest } = data || {};
  return rest;
};

export async function snapshotRow(cr, seqRaw, db = prisma) {
  const where = { changeRequestId: cr.id };
  if (seqRaw !== undefined && seqRaw !== null && seqRaw !== '') {
    const seq = Number.parseInt(String(seqRaw), 10);
    if (!Number.isInteger(seq) || seq < 1) throw bad('seq değeri geçersiz.', 400, 'INVALID_FIELD');
    where.seq = seq;
  }
  const row = await db.changeRequestImpact.findFirst({ where, orderBy: { seq: 'desc' } });
  if (!row) throw bad('Etki analizi bulunamadı veya erişilemiyor.', 404, 'IMPACT_ANALYSIS_NOT_FOUND');
  return row;
}

// Frozen ordinary captures can contain both directions under a different reader.
// Keep the original hash and payload intact. Published scenarios have their own
// frozen + current scope gate on the request-scoped database client.
async function assertImpactReadable(req, row) {
  if (row.data.whatIf) return;
  const perms = await userPermissions(prisma, req);
  const model = currentModel();
  for (const n of [...(row.data.origins ?? []), ...(row.data.nodes ?? [])]) {
    const component = n.entityType === 'glossary' ? null : model.componentKeyOf(n.entityType, n.type);
    if (!permits(perms, 'read', component))
      throw bad('Etki analizi bulunamadı veya erişilemiyor.', 404, 'IMPACT_ANALYSIS_NOT_FOUND');
  }
}

function impactSnapshotView(row) {
  // Earlier captures omitted the code of a hidden hop but retained its IDs.
  // Mask only the read projection. Validate the original record below.
  const data = row.data;
  const nodes = data.nodes?.map((n) => {
    if (n.reason?.fromCode !== null && !n.path?.some((step) => step.redacted)) return n;
    const path = n.path?.map((step, i) => (n.path[i - 1]?.redacted && step.linkId ? { ...step, linkId: null } : step));
    const reason =
      n.reason && (n.reason.fromCode === null || path?.at(-2)?.redacted)
        ? { ...n.reason, fromId: null, linkId: null, linkSuspect: false }
        : n.reason;
    return { ...n, path, reason };
  });
  return {
    id: row.id,
    changeRequestId: row.changeRequestId,
    seq: row.seq,
    hash: row.hash,
    hashValid: impactHash(stripGen(row.data)) === row.hash,
    clearanceLevel: row.clearanceLevel,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    createdByName: row.createdByName,
    summary: row.summary,
    data: nodes ? { ...data, nodes } : data,
  };
}

async function policyOf(pid) {
  const rows =
    await prisma.$queryRaw`SELECT "suspectPropagation", "suspectMaxDepth", "changeRequiresRequest", "changeRequestCloseRequiresApproval"
    FROM "Project" WHERE id = ${pid}`;
  const p = rows[0] || {};
  return {
    suspectPropagation: p.suspectPropagation ?? 'direct',
    suspectMaxDepth: p.suspectMaxDepth ?? 10,
    changeRequiresRequest: Boolean(p.changeRequiresRequest),
    changeRequestCloseRequiresApproval: Boolean(p.changeRequestCloseRequiresApproval),
  };
}

/** ItemVersion satirlari (istek kapsami: gizlilik SQL'de) + kod + ad. */
async function versionsOf(req, pid, where) {
  const rows = await prisma.itemVersion.findMany({
    where: { projectId: pid, ...where },
    orderBy: [{ changedAt: 'asc' }, { version: 'asc' }],
    take: 5000,
    select: {
      itemKind: true,
      itemId: true,
      version: true,
      changedAt: true,
      changedBy: true,
      changeNote: true,
      changeProposalId: true,
      changeRequestId: true,
      source: true,
      cosmetic: true,
      contentHash: true,
      data: true,
    },
  });
  await maskVersionSources(prisma, pid, rows);
  const crIds = [...new Set(rows.map((r) => r.changeRequestId).filter(Boolean))];
  const [crs, users] = await Promise.all([
    crIds.length
      ? prisma.changeRequest.findMany({ where: { id: { in: crIds } }, select: { id: true, code: true } })
      : [],
    prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.changedBy).filter(Boolean))] } },
      select: { id: true, name: true },
    }),
  ]);
  const crCodeOf = new Map(crs.map((c) => [c.id, c.code]));
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const perms = await userPermissions(prisma, req);
  const { componentKeyOf } = await import('./dataModel.js');
  return rows
    .filter(
      (r) =>
        (!where.changeRequestId || r.changeRequestId) &&
        (r.itemKind === 'documentNode' || permits(perms, 'read', componentKeyOf(r.itemKind, r.data?.type))),
    )
    .map((r) => ({
      itemKind: r.itemKind,
      itemId: r.itemId,
      code: r.data?.text_id ?? r.data?.heading ?? null,
      version: r.version,
      changedAt: r.changedAt,
      changedBy: r.changedBy,
      changedByName: nameOf.get(r.changedBy) ?? null,
      changeNote: r.changeNote,
      changeProposalId: r.changeProposalId,
      changeRequestId: r.changeRequestId,
      changeRequestCode: r.changeRequestId ? (crCodeOf.get(r.changeRequestId) ?? null) : null,
      source: r.source,
      cosmetic: r.cosmetic,
      contentHash: r.contentHash,
    }));
}

/** Talebin surumleri ve ona baglanan DOCX / XLSX kayitlari (bunlarda oge surumu degil dokuman surumu vardir). */
async function crVersions(req, pid, cr) {
  const [versions, events] = await Promise.all([
    versionsOf(req, pid, { changeRequestId: cr.id }),
    prisma.changeRequestEvent.findMany({
      where: { projectId: pid, changeRequestId: cr.id, action: 'ITEM_CHANGED' },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  // Bir kayit birden cok hedefi tamamlayabilir: dokuman + dosya basina tek satir.
  const files = new Map();
  for (const e of events) {
    const { documentId, documentCode, versionLabel, officeHash } = e.data || {};
    const key = `${documentId}:${officeHash}`;
    if (!officeHash || files.has(key)) continue;
    files.set(key, {
      itemKind: 'document',
      itemId: documentId,
      code: documentCode,
      version: null,
      versionLabel,
      changedAt: e.createdAt,
      changedBy: e.actorId,
      changedByName: e.actorName,
      changeNote: null,
      changeRequestId: cr.id,
      changeRequestCode: cr.code,
    });
  }
  return [...versions, ...files.values()].sort((a, b) => a.changedAt - b.changedAt);
}

/** Baseline araligi (ya da tarih araligi) degisiklik gunlugu. */
export async function changeLog(req, pid, q) {
  const bound = async (id, label) => {
    if (!id) return null;
    if (id === 'live') return { id: 'live', at: new Date() };
    const s = await prisma.projectSnapshot.findFirst({
      where: { id: String(id), projectId: pid, isBaseline: true },
      select: { id: true, name: true, createdAt: true, documentVersionLabel: true, label: true },
    });
    if (!s) throw bad(`${label} bulunamadı.`, 404, 'BASELINE_NOT_FOUND');
    return { id: s.id, name: s.name, versionLabel: s.documentVersionLabel ?? s.label, at: s.createdAt };
  };
  // Adim 13 (denetim paketi): istege bagli kapsam (scopeIds: oge / dugum kimlikleri) ve
  // yalniz zaman olarak alt sinir (fromAt). Verilmezse davranis aynen eskisidir.
  const scope = Array.isArray(q.scopeIds) ? q.scopeIds.map(String) : null;
  const from = q.fromAt ? { id: null, at: new Date(q.fromAt) } : await bound(q.fromBaselineId, 'fromBaselineId');
  const to = (await bound(q.toBaselineId, 'toBaselineId')) ?? { id: 'live', at: new Date() };
  const changedAt = { ...(from ? { gt: from.at } : {}), lte: to.at };
  const versions = await versionsOf(req, pid, {
    changeRequestId: { not: null },
    changedAt,
    ...(scope ? { itemId: { in: scope } } : {}),
  });
  const crIds = new Set(versions.map((v) => v.changeRequestId));
  if (scope && scope.length) {
    // Kapsamdaki bir ogeyi hedefleyen ve aralikta acik olan talepler (surum yazmamis olsa da).
    const targeted = await prisma.changeRequestTarget.findMany({
      where: { projectId: pid, entityId: { in: scope } },
      select: { changeRequestId: true },
    });
    const ids = [...new Set(targeted.map((t) => t.changeRequestId))].filter((id) => !crIds.has(id));
    if (ids.length) {
      const open = await prisma.changeRequest.findMany({
        where: {
          projectId: pid,
          id: { in: ids },
          createdAt: { lte: to.at },
          ...(from ? { OR: [{ closedAt: null }, { closedAt: { gt: from.at } }] } : {}),
        },
        select: { id: true },
      });
      for (const c of open) crIds.add(c.id);
    }
  }
  const incorporated =
    to.id !== 'live'
      ? await prisma.changeRequest.findMany({
          where: { projectId: pid, incorporatedInBaselineId: to.id },
          select: { id: true },
        })
      : [];
  for (const c of incorporated) crIds.add(c.id);
  const crs = crIds.size
    ? await prisma.changeRequest.findMany({
        where: { projectId: pid, id: { in: [...crIds] } },
        orderBy: { seq: 'asc' },
        include: { _count: { select: { targets: true } } },
      })
    : [];
  return {
    from,
    to,
    requests: crs.map((c) => ({
      ...crSummary(c),
      incorporatedInBaselineId: c.incorporatedInBaselineId,
      items: new Set(versions.filter((v) => v.changeRequestId === c.id).map((v) => v.itemId)).size || c._count.targets,
      versions: versions.filter((v) => v.changeRequestId === c.id).length,
    })),
    versions,
  };
}

function changeRequestDocx(v, versions, impact) {
  const d = localMinute;
  return buildTablesDocx({
    title: `${v.code} — Değişiklik Talebi`,
    subtitle: v.title,
    info: [
      ['Durum', crTr('status', v.status)],
      ['Kategori / Öncelik', `${crTr('category', v.category)} / ${crTr('priority', v.priority)}`],
      ['Kaynak', `${crTr('origin', v.originKind)}${v.originRef ? ` — ${v.originRef}` : ''}`],
      ['Talep eden', v.requesterName],
      ['Sorumlu', v.ownerName || '-'],
      ['Oluşturma', d(v.createdAt)],
      ['Karşı alındığı baseline', v.raisedAgainstBaseline?.name || '-'],
      ['İçeren baseline', v.incorporatedInBaseline?.name || '-'],
    ],
    tables: [
      {
        heading: 'Açıklama ve gerekçe',
        columns: [
          { head: 'Alan', width: 2600 },
          { head: 'Değer', width: 11900 },
        ],
        rows: [
          ['Açıklama', v.description || ''],
          ['Gerekçe', v.justification || ''],
          ['Efor notu', v.effortNotes || ''],
          ['Risk notu', v.riskNotes || ''],
        ],
      },
      {
        heading: 'Kapsam (hedef öğeler)',
        columns: [
          { head: 'Kod', width: 2200 },
          { head: 'Başlık', width: 4300 },
          { head: 'Amaçlanan değişiklik', width: 4500 },
          { head: 'Durum', width: 1500 },
          { head: 'Sürüm', width: 2000 },
        ],
        rows: v.targets.map((t) => [
          t.code,
          t.title,
          t.intendedChange || (t.proposalId ? 'Bağlı öneri' : ''),
          `${crTr('target', t.status)}${t.scopeExtension ? ' (genişletme)' : ''}`,
          `${t.baseVersion ?? '-'} → ${t.implementedVersion ?? '-'}`,
        ]),
        emptyText: 'Hedef yok.',
      },
      {
        heading: 'Etki analizi',
        note: impact
          ? `#${impact.seq} · ${d(impact.createdAt)} · SHA-256 ${impact.hash}`
          : 'Kaydedilmiş etki analizi yok.',
        columns: [
          { head: 'Ölçü', width: 6000 },
          { head: 'Adet', width: 2000 },
        ],
        rows: impact ? Object.entries(impact.summary || {}).map(([k, n]) => [crTr('impact', k), String(n)]) : [],
        emptyText: '-',
      },
      {
        heading: 'Karar kaydı',
        columns: [
          { head: 'Alan', width: 2600 },
          { head: 'Değer', width: 11900 },
        ],
        rows: v.decisionRecord
          ? [
              ['Karar', crTr('status', v.decisionRecord.decision)],
              ['Gerekçe', v.decisionRecord.rationale || ''],
              ['Karar veren', `${v.decisionRecord.decidedByName || ''} · ${d(v.decisionRecord.decidedAt)}`],
              ['Kurul', (v.decisionRecord.board || []).map((b) => b.name).join(', ')],
              ['E-imza', v.decisionRecord.signed ? `Evet (${d(v.decisionRecord.signedAt)})` : 'Hayır'],
            ]
          : [],
        emptyText: 'Henüz karar verilmedi.',
      },
      {
        heading: 'Uygulanan sürümler',
        columns: [
          { head: 'Öğe', width: 2600 },
          { head: 'Tür', width: 1800 },
          { head: 'Sürüm', width: 1200 },
          { head: 'Tarih', width: 2400 },
          { head: 'Değiştiren', width: 2500 },
          { head: 'Not', width: 4000 },
        ],
        rows: versions.map((x) => [
          x.code || x.itemId,
          crTr('item', x.itemKind),
          x.version == null ? x.versionLabel || '' : String(x.version),
          d(x.changedAt),
          x.changedByName || '',
          x.changeNote || '',
        ]),
        emptyText: 'Bu talebe bağlı sürüm yok.',
      },
      {
        heading: 'Olay geçmişi',
        columns: [
          { head: 'Tarih', width: 2400 },
          { head: 'Olay', width: 2600 },
          { head: 'Durum', width: 3000 },
          { head: 'Kim', width: 2500 },
          { head: 'Gerekçe', width: 4000 },
        ],
        rows: v.events.map((e) => [
          d(e.createdAt),
          crTr('event', e.action),
          e.fromStatus || e.toStatus ? `${crTr('status', e.fromStatus)} → ${crTr('status', e.toStatus)}` : '',
          e.actorName || '',
          e.reason || '',
        ]),
      },
    ],
    marking: markText(MARKS.tr, v.clearanceLevel),
  });
}
