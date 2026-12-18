// ============================================================================
//  documentApproval.js — belge onay listesi ve belgeyi onaya gonderme
//  (denetim/yol-haritasi/27).
//
//    GET  /api/projects/:pid/spec-documents/:docId/approval
//    POST /api/projects/:pid/spec-documents/:docId/approval
//         { approverIds: string[], note?, password? }
//
//  Onaylayanlar BELGE duzeyinde belirlenir ve belgedeki tum maddelere uygulanir;
//  madde bazinda degistirilemez. Listeyi ilk gonderimde belgeyi gonderen belirler
//  (maddelerde yazma yetkisi olan uye ya da proje yurutucusu); sonradan yalniz o
//  kisi ve proje yurutucusu degistirir ya da yeniden gonderir. Gonderim, gozden
//  gecirmede olmayan onaysiz maddelere yasam dongusu gecisini uygular; engellenen
//  madde raporlanir (asla zorlanmaz). Onayli maddeler onayli kalir. Liste, gecisler,
//  durum hesabi ve bildirim TEK transaction'dadir.
// ============================================================================
import express from 'express';
import { randomUUID } from 'node:crypto';
import { prisma, bad, wrap, projectTx, actorOf, audit, authorNameOf, reasonOf } from './chainCommon.js';
import { DECISION, entityAuthorIdsBulk, summarizeApprovals, resetVotes, authorizeSignedAction } from './approvals.js';
import { getRequiredVoters } from './cascade.js';
import { itemKey, approverSelection } from './approverLists.js';
import { APPROVAL_ITEM_TYPES } from './approvalFlow.js';
import { notify } from './notifications.js';
import { getModel, componentKeyOf } from './dataModel.js';
import { userPermissions, permits } from './permissions.js';
import { loadWorkflowModel, effectiveState } from './workflow.js';
import { loadDocument, loadDocumentNodes, documentApprovalState } from './specDocuments.js';
import { bulkBatchStore } from './batchContext.js';
import { pendingDocumentApprovers } from './approvalDeadlines.js';
import { withAccessScope } from './access.js';
import { applyApprovalResetTx } from './workflowRoutes.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { delegateDocumentApproval } from './approvalDelegation.js';
import { signOffReport } from './approvalSignOff.js';
import { documentRoundsRouter, isDocumentManager, openRoundOf } from './documentRounds.js';
import { assertLegacyDocumentAllowed, qdmsLegacyApprovalGuard } from './qdmsGuard.js';

const NODE_ITEMS = { requirement: ['requirement', 'requirementId'], testcase: ['testItem', 'testCaseId'] };
const ITEM_SELECT = {
  id: true,
  type: true,
  text_id: true,
  title: true,
  clearanceLevel: true,
  approvalStatus: true,
  workflowState: true,
};
const modelOf = (db, entityType) => (entityType === 'requirement' ? db.requirement : db.testCase);
const approveVote = (a) => (a.decision || DECISION.APPROVE) === DECISION.APPROVE;

/** Belgenin okuyana gorunen, yururlukten kalkmamis gereksinim ve test maddeleri. */
export async function documentItems(req, pid, doc) {
  const [nodes, wfm, model] = await Promise.all([
    loadDocumentNodes(req, doc.id, { withItems: false }),
    loadWorkflowModel(prisma, pid),
    getModel(prisma, pid),
  ]);
  const out = [];
  for (const entityType of APPROVAL_ITEM_TYPES) {
    const [kind, field] = NODE_ITEMS[entityType];
    const ids = nodes.filter((n) => n.kind === kind && n[field]).map((n) => n[field]);
    if (!ids.length) continue;
    const rows = await modelOf(prisma, entityType).findMany({
      where: { projectId: pid, id: { in: ids } },
      select: ITEM_SELECT,
      orderBy: { text_id: 'asc' },
    });
    for (const row of rows) {
      const wf = wfm.workflowFor(row.type);
      const state = wf ? effectiveState(wf, row) : null;
      if (state?.category === 'obsolete') continue;
      out.push({ entityType, row, wf, state, component: componentKeyOf(entityType, row.type, model) });
    }
  }
  return out;
}

/**
 * Onay havuzlari (bilesen basina) ve adaylar: belgedeki TUM bilesenleri onaylayabilen
 * etkin proje uyeleri.
 */
export async function poolsFor(db, pid, items) {
  const pools = new Map();
  for (const { component } of items)
    if (!pools.has(component)) pools.set(component, await getRequiredVoters(db, pid, component));
  const lists = [...pools.values()];
  const capable = (lists[0] ?? []).filter((v) => lists.every((pool) => pool.some((x) => x.id === v.id)));
  return { pools, candidates: capable };
}

export async function authorsFor(db, pid, items, policy) {
  const out = new Map();
  if (!policy.requireFourEyes) return out;
  for (const entityType of APPROVAL_ITEM_TYPES) {
    const ids = items.filter((x) => x.entityType === entityType).map((x) => x.row.id);
    for (const [id, set] of await entityAuthorIdsBulk(db, pid, entityType, ids)) out.set(id, set);
  }
  return out;
}

export async function votesFor(db, pid, items) {
  const rows = items.length
    ? await db.approval.findMany({ where: { projectId: pid, entityId: { in: items.map((x) => x.row.id) } } })
    : [];
  const out = new Map();
  for (const a of rows) {
    const key = itemKey(a.entityType, a.entityId);
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(a);
  }
  return out;
}

/** Maddelerin guncel satirlari ve etkin durumlari. */
export async function freshItems(db, pid, items) {
  const out = [];
  for (const entityType of APPROVAL_ITEM_TYPES) {
    const typed = items.filter((x) => x.entityType === entityType);
    if (!typed.length) continue;
    const rows = await modelOf(db, entityType).findMany({
      where: { projectId: pid, id: { in: typed.map((x) => x.row.id) } },
      select: ITEM_SELECT,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const x of typed) {
      const row = byId.get(x.row.id);
      if (row) out.push({ ...x, row, state: x.wf ? effectiveState(x.wf, row) : null });
    }
  }
  return out;
}

export async function userRows(db, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u]));
}

/** Her madde icin onay ozeti (belge listesine gore). */
export async function summaries(db, pid, items, list, policy, pools) {
  const [votes, authors] = await Promise.all([votesFor(db, pid, items), authorsFor(db, pid, items, policy)]);
  return items.map((item) => {
    const rows = votes.get(itemKey(item.entityType, item.row.id)) || [];
    const summary = summarizeApprovals(pools.get(item.component) || [], rows, {
      requireFourEyes: policy.requireFourEyes,
      authorIds: authors.get(item.row.id),
      minApprovers: policy.minApprovers,
      ...approverSelection(item.row.approvalStatus, rows, list),
    });
    return { ...item, votes: rows, summary };
  });
}

// 07-belge-onayi: liste, gonderim, kararlar ve gorunum documentRounds.js'tedir (onay turu).

// ---------------------------------------------------------------------------
//  L19: "Bekleyenlere hatirlat" — kararini vermemis listedeki onaylayanlara bildirim.
//  Yetki ve hiz siniri kampanya hatirlatmasiyla ayni modeldir (reviews.js /remind):
//  listeyi yonetebilen (gonderen ya da Proje Yurutucusu); kisi basina en sik
//  REVIEW_REMIND_MIN_HOURS (varsayilan 4 saat). Son hatirlatma zamani denetim
//  kaydindan (DOCUMENT_APPROVAL_REMIND) okunur: sema degisikligi yok.
// ---------------------------------------------------------------------------
const REMIND_ACTION = 'DOCUMENT_APPROVAL_REMIND';

async function remindDocument(req) {
  const pid = req.params.pid;
  const doc = await loadDocument(pid, req.params.docId);
  await assertLegacyDocumentAllowed(prisma, doc.id);
  if (!isDocumentManager(req, doc))
    throw bad('Hatırlatmayı yalnız belge yöneticisi gönderir.', 403, 'DOCUMENT_PERMISSIONS_FORBIDDEN');
  const round = await openRoundOf(prisma, doc.id);
  if (!round && (doc.status === 'approved' || doc.approvalCompletedAt))
    throw bad('Belgenin onayı tamamlandı; hatırlatılacak kimse yok.', 409, 'NOTHING_PENDING');
  if (!round) throw bad('Belgenin açık bir onay turu yok.', 409, 'APPROVAL_NOT_SENT');
  doc.approverIds = round.approverIds || [];
  const raw = req.body?.userId;
  if (raw !== undefined && raw !== null && (typeof raw !== 'string' || !raw))
    throw bad('userId bir kullanıcı kimliği olmalıdır.', 400, 'INVALID_FIELD');
  const one = raw || null;
  if (one && !doc.approverIds.includes(one))
    throw bad('Kişi bu belgenin onaylayan listesinde yok.', 404, 'APPROVER_NOT_FOUND');
  const { reminderMinMs } = await import('./reviews.js');
  const minMs = reminderMinMs();
  const now = Date.now();
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  const users = await userRows(prisma, doc.approverIds);
  const reminded = [];
  const skipped = [];
  await projectTx(pid, async (tx) => {
    await assertLegacyDocumentAllowed(tx, doc.id);
    const current = await tx.document.findFirst({ where: { id: doc.id, projectId: pid } });
    if (!current) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
    const list = doc.approverIds;
    // Bekleyen hesabi ve hiz siniri okuyanin gizlilik duzeyinden bagimsizdir (sistem kurali).
    const [{ recipients }, recent] = await withAccessScope(5, () =>
      Promise.all([
        pendingDocumentApprovers(tx, current),
        tx.auditLog.findMany({
          where: { projectId: pid, entityId: doc.id, action: REMIND_ACTION, createdAt: { gte: new Date(now - minMs) } },
          select: { newValue: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        }),
      ]),
    );
    const pending = new Set(recipients);
    const lastAt = new Map();
    for (const row of recent) {
      let ids;
      try {
        ids = JSON.parse(row.newValue || '{}').reminded || [];
      } catch {
        ids = [];
      }
      for (const id of ids) if (!lastAt.has(id)) lastAt.set(id, row.createdAt.getTime());
    }
    for (const userId of one ? [one] : list) {
      const name = users.get(userId)?.name ?? userId;
      if (!list.includes(userId)) {
        skipped.push({ userId, name, reason: 'APPROVER_NOT_FOUND' });
        continue;
      }
      if (userId === actor) {
        skipped.push({ userId, name, reason: 'SELF' });
        continue;
      }
      if (!pending.has(userId)) {
        skipped.push({ userId, name, reason: 'NOTHING_PENDING' });
        continue;
      }
      const last = lastAt.get(userId);
      if (last && now - last < minMs) {
        skipped.push({
          userId,
          name,
          reason: 'REMINDER_TOO_SOON',
          retryAfterSeconds: Math.ceil((minMs - (now - last)) / 1000),
        });
        continue;
      }
      reminded.push(userId);
    }
    if (!reminded.length) return;
    await notify(tx, {
      projectId: pid,
      type: 'approval_reminder',
      recipients: reminded,
      actorId: actor,
      actorName,
      clearanceLevel: current.clearanceLevel ?? 1,
      title: `Hatırlatma: ${current.code} için onayınız bekleniyor`,
      body: current.title,
      mailLine: `${current.code} belgesinde onayınız bekleniyor (${actorName}).`,
      target: { page: 'document', projectId: pid, documentId: doc.id, roundId: round.id },
      groupKey: `approval-remind:document:${doc.id}`,
    });
    await audit(tx, pid, {
      action: REMIND_ACTION,
      entityType: 'spec-document',
      entityId: doc.id,
      textId: current.code,
      actor,
      clearanceLevel: current.clearanceLevel ?? 1,
      newValue: JSON.stringify({ reminded }),
      message: `Onay hatırlatması gönderildi (${current.code}): ${reminded.length} kişi.`,
    });
  });
  if (one && skipped[0]?.reason === 'REMINDER_TOO_SOON')
    throw bad('Bu kişiye kısa süre önce hatırlatma gönderildi.', 429, 'REMINDER_TOO_SOON', {
      retryAfterSeconds: skipped[0].retryAfterSeconds,
    });
  if (one && skipped[0]) throw bad('Bu kişiye hatırlatma gerekmiyor.', 409, skipped[0].reason);
  return { reminded, skipped };
}

// ---------------------------------------------------------------------------
//  B2-3: onayli belgeyi yeniden ac. Onay madde duzeyindedir (belge durumu maddelerden
//  turetilir); bu yuzden yeniden acma belgedeki onayli maddelerin her birine PM
//  "kilit ac" (POST /approvals/unlock) ile ayni etkiyi uygular: oylar sifirlanir, durum
//  Beklemede, kilit kalkar, yasam dongusunun resetState'i uygulanir. Saklanan durum
//  'approved' ise 'draft' olur. Onaylayan listesi kalir: belge duzenlenip ayni ya da yeni
//  listeyle yeniden gonderilir. Yasam dongusu olan belge gecislerle yonetilir (409).
// ---------------------------------------------------------------------------
const ldapSettings = createLdapSettingsService(prisma);
const notApproved = () => bad('Belge onaylı değil; yeniden açılacak bir onay yok.', 409, 'DOCUMENT_NOT_APPROVED');

async function reopenDocument(req, { recompute }) {
  const pid = req.params.pid;
  const doc = await loadDocument(pid, req.params.docId);
  await assertLegacyDocumentAllowed(prisma, doc.id);
  // Dongu 2: kilit saklanan bilgidir (durum 'approved' ya da approvalCompletedAt); kilitli olmayan
  // belgede (or. onayli maddelerle kurulmus yeni taslak) sifirlanacak bir belge onayi yoktur.
  const state = await documentApprovalState(prisma, pid, doc);
  if (state.managed)
    throw bad(
      'Bu belgenin durumu yaşam döngüsüyle yönetiliyor; yeniden açmak için durum geçişini kullanın.',
      409,
      'WORKFLOW_MANAGED_STATUS',
    );
  if (!state.approved) throw notApproved();
  const perms = await userPermissions(prisma, req);
  // 07-belge-onayi: yeniden acan belge yoneticisidir (sahip, PY, PTY, Yonetici), gerekce zorunlu.
  if (!isDocumentManager(req, doc))
    throw bad(
      'Onaylı belgeyi yalnız belge sahibi, Proje Yürütücüsü, Proje Teknik Yürütücüsü ve Yönetici yeniden açabilir.',
      403,
      'REOPEN_FORBIDDEN',
    );
  const reason = reasonOf(req, 'Yeniden açma gerekçesi');
  // Okuyanin goremedigi onayli madde varsa sifirlanmaz (gizli kaydi degistirmek yok).
  const level = req.auth?.clearanceLevel ?? 1;
  const approvedAll = await withAccessScope(5, async () => {
    const nodes = await prisma.documentNode.findMany({
      where: { projectId: pid, documentId: doc.id, kind: { in: ['requirement', 'testItem'] } },
      select: { requirementId: true, testCaseId: true },
    });
    const out = [];
    for (const entityType of APPROVAL_ITEM_TYPES) {
      const ids = nodes.map((n) => (entityType === 'requirement' ? n.requirementId : n.testCaseId)).filter(Boolean);
      if (!ids.length) continue;
      const rows = await modelOf(prisma, entityType).findMany({
        where: { projectId: pid, id: { in: ids }, deletedAt: null, approvalStatus: 'Approved' },
        select: { ...ITEM_SELECT, version: true, locked: true },
      });
      for (const row of rows) out.push({ entityType, row });
    }
    return out;
  });
  const model = await getModel(prisma, pid);
  if (
    approvedAll.some(
      (x) =>
        (x.row.clearanceLevel ?? 1) > level || !permits(perms, 'read', componentKeyOf(x.entityType, x.row.type, model)),
    )
  )
    throw bad('Belgede göremediğiniz onaylı maddeler var; yeniden açılamaz.', 403, 'HIDDEN_ITEMS');
  const sig = await authorizeSignedAction(prisma, {
    pid,
    userId: actorOf(req),
    password: req.body?.password,
    meaning: 'unlock',
    getDirectory: () => ldapSettings.current(),
  });
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  const result = await bulkBatchStore.run({ batchId: randomUUID() }, () =>
    projectTx(pid, async (tx) => {
      await assertLegacyDocumentAllowed(tx, doc.id);
      // K2-7: kilit durumu satir kilidi altinda yeniden okunur; es zamanli ikinci acma 409 alir
      // (ikinci denetim kaydi / bildirim / imza yok).
      await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${doc.id} AND "projectId" = ${pid} FOR UPDATE`;
      const current = await tx.document.findFirst({ where: { id: doc.id, projectId: pid } });
      if (!current) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      if (current.status !== 'approved' && !current.approvalCompletedAt) throw notApproved();
      // Onceki onaylayanlar (bildirim): sifirlanmadan once verilmis onay oylari + liste.
      const votes = approvedAll.length
        ? await tx.approval.findMany({
            where: { projectId: pid, entityId: { in: approvedAll.map((x) => x.row.id) } },
            select: { voterId: true, decision: true },
          })
        : [];
      const approvers = new Set([...votes.filter(approveVote).map((v) => v.voterId), ...(current.approverIds || [])]);
      let reset = 0;
      for (const x of approvedAll) {
        const m = x.entityType === 'requirement' ? 'requirement' : 'testCase';
        const before = await tx[m].findUnique({ where: { id: x.row.id } });
        if (!before || before.approvalStatus !== 'Approved') continue;
        const count = await resetVotes(tx, pid, x.entityType, before.id);
        await tx[m].update({ where: { id: before.id }, data: { approvalStatus: 'Pending', locked: false } });
        await applyApprovalResetTx(tx, pid, x.entityType, before, { actor, actorName, reason });
        await audit(tx, pid, {
          action: 'UNLOCK',
          entityType: x.entityType,
          entityId: before.id,
          textId: before.text_id,
          actor,
          reason,
          clearanceLevel: before.clearanceLevel ?? 1,
          oldValue: String(count),
          message: `Belge yeniden açıldı (${current.code}): kilit açıldı ve ${count} oy sıfırlandı. Durum Beklemede.${sig ? ' (elektronik imzalı)' : ''}`,
        });
        await recompute(tx, pid, x.entityType, before.id);
        reset += 1;
      }
      const statusBefore = current.status;
      // Saklanan onay bilgisi temizlenir (ham SQL: updatedAt / surum turetmesi degismez).
      await tx.$executeRaw`UPDATE "Document" SET "approvalCompletedAt" = NULL WHERE id = ${current.id}`;
      if (current.status === 'approved')
        await tx.document.update({ where: { id: current.id }, data: { status: 'draft' } });
      await audit(tx, pid, {
        action: 'DOCUMENT_REOPEN',
        entityType: 'spec-document',
        entityId: current.id,
        textId: current.code,
        actor,
        reason,
        clearanceLevel: current.clearanceLevel ?? 1,
        field: 'status',
        oldValue: statusBefore,
        newValue: statusBefore === 'approved' ? 'draft' : statusBefore,
        message: `${current.code} yeniden açıldı: ${reset} onaylı madde Beklemede'ye döndü.${sig ? ' (elektronik imzalı)' : ''}`,
      });
      approvers.delete(actor);
      if (approvers.size)
        await notify(tx, {
          projectId: pid,
          type: 'document_reopened',
          recipients: [...approvers],
          actorId: actor,
          actorName,
          clearanceLevel: current.clearanceLevel ?? 1,
          title: `${current.code} yeniden açıldı; yeniden onay gerekecek`,
          body: `Gerekçe: ${reason}`,
          mailLine: `${current.code} belgesi ${actorName} tarafından yeniden açıldı.`,
          target: { page: 'document', projectId: pid, documentId: current.id },
          groupKey: `document-reopened:${current.id}`,
        });
      return { reset, notified: [...approvers], status: statusBefore === 'approved' ? 'draft' : statusBefore };
    }),
  );
  return {
    documentId: doc.id,
    reopened: true,
    itemsReset: result.reset,
    status: result.status,
    notified: result.notified,
  };
}

/** @param {{ recompute: Function }} deps kaydin onay durumunu yeniden hesaplayan islev (server.js) */
export function documentApprovalRouter(deps) {
  const r = express.Router({ mergeParams: true });
  // 07-belge-onayi: katilimcilar, tur, kararlar, bekleyen degisiklikler, degisiklik izleme.
  r.use(documentRoundsRouter());
  // L19: bekleyenlere hatirlat (kampanya hatirlatmasiyla ayni yetki / hiz siniri).
  r.post(
    '/spec-documents/:docId/approval/remind',
    wrap(async (req, res) => res.json(await remindDocument(req))),
  );
  // B2-3: onayli belgeyi yeniden ac (zorunlu gerekce; onaylar sifirlanir).
  r.post(
    '/spec-documents/:docId/reopen',
    wrap(async (req, res) => res.json(await reopenDocument(req, deps))),
  );
  // 50 madde (32): bekleyen onayin devri.
  r.post(
    '/spec-documents/:docId/approval/delegate',
    qdmsLegacyApprovalGuard,
    wrap(async (req, res) => res.json(await delegateDocumentApproval(req, deps))),
  );
  // 50 madde (33): onay imza ozeti (json | html yazdirma gorunumu | xlsx).
  r.get(
    '/spec-documents/:docId/approval/sign-off',
    wrap(async (req, res) => signOffReport(req, res)),
  );
  return r;
}
