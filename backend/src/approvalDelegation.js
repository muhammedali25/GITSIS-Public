// ============================================================================
//  approvalDelegation.js — 50 madde (32): belge onayinin devri.
//
//    POST /api/projects/:pid/spec-documents/:docId/approval/delegate
//         { toId, reason, fromId? }
//
//  Belge listesindeki onaylayan, bekleyen onayini belgenin baska bir uygun uyesine
//  devreder; Proje Yurutucusu herkesin bekleyen onayini ayni yolla devreder (fromId).
//  Kurallar listeye kisi koymakla aynidir (documentApproval.js poolsFor: belgedeki tum
//  bilesenleri onaylayabilen ve maddeleri gorebilen uye); dort goz ilkesi acikken devralan
//  hicbir acik maddenin yazari olamaz. Gerekce zorunlu; liste, bekleyen yuvalarin
//  temizligi, devir kaydi, denetim ve bildirimler TEK transaction'dadir. Onceden verilmis
//  oylar silinmez; listeden cikan kisinin acik maddelerdeki oyu artik sayilmaz (devralan
//  karar verir). Onayli maddeler onayli kalir (dondurulmus onaylayanlar).
// ============================================================================
import { prisma, bad, projectTx, actorOf, audit, authorNameOf, reasonOf } from './chainCommon.js';
import { getApprovalPolicy } from './approvals.js';
import { notify } from './notifications.js';
import { loadDocument } from './specDocuments.js';
import { userRows } from './documentApproval.js';

/** Belgenin devir gecmisi (yeniden eskiye), adlarla. */
export async function delegationsView(db, pid, documentId) {
  const rows = await db.approvalDelegation.findMany({
    where: { projectId: pid, documentId },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  if (!rows.length) return [];
  const users = await userRows(
    db,
    rows.flatMap((r) => [r.fromUserId, r.toUserId, r.byUserId]),
  );
  const nameOf = (id) => users.get(id)?.name ?? id;
  return rows.map((r) => ({
    id: r.id,
    fromId: r.fromUserId,
    fromName: nameOf(r.fromUserId),
    toId: r.toUserId,
    toName: nameOf(r.toUserId),
    byId: r.byUserId,
    byName: nameOf(r.byUserId),
    reason: r.reason,
    at: r.createdAt,
  }));
}

/**
 * 07-belge-onayi: acik turun onaylayani kendi bekleyen onayini, belge yoneticisi herkesinkini devreder.
 * Devralan projenin etkin bir uyesi olmali (aday listesi yanita
 * donmez; yalniz secilen kisi denetlenir). Tur ve belge listesinde kisi degisir, devredenin karari silinir.
 */
export async function delegateDocumentApproval(req) {
  const pid = req.params.pid;
  const body = req.body || {};
  const actor = actorOf(req);
  const doc = await loadDocument(pid, req.params.docId);
  const { isDocumentManager, openRoundOf, candidatesForDelegation, tryCompleteRoundTx } =
    await import('./documentRounds.js');
  const manager = isDocumentManager(req, doc);
  const fromId = typeof body.fromId === 'string' && body.fromId ? body.fromId : actor;
  const toId = typeof body.toId === 'string' && body.toId ? body.toId : null;
  if (!toId) throw bad('Devralacak kişiyi seçin.', 400, 'INVALID_FIELD');
  if (fromId !== actor && !manager)
    throw bad('Başkasının onayını yalnız belge yöneticisi devredebilir.', 403, 'DELEGATE_FORBIDDEN');
  if (toId === fromId) throw bad('Onay aynı kişiye devredilemez.', 400, 'DELEGATE_SAME_PERSON');
  const reason = reasonOf(req, 'Devir gerekçesi');
  const round0 = await openRoundOf(prisma, doc.id);
  if (!round0) throw bad('Belgenin açık bir onay turu yok.', 409, 'APPROVAL_NOT_SENT');
  const list0 = round0.approverIds || [];
  if (!list0.includes(fromId)) throw bad('Bu kişi belgenin onaylayanları arasında değil.', 409, 'NOT_AN_APPROVER');
  if (list0.includes(toId)) throw bad('Bu kişi zaten onaylayanlar arasında.', 409, 'DELEGATE_ALREADY_LISTED');
  if (!(await candidatesForDelegation(pid, doc)).has(toId))
    throw bad('Seçilen kişi bu görev için uygun bir proje üyesi değil.', 400, 'APPROVER_INELIGIBLE');
  const policy = await getApprovalPolicy(prisma, pid);
  if (policy.requireFourEyes && doc.ownerId === toId)
    throw bad('Dört göz ilkesi: belge sahibi kendi belgesinin onaylayanı olamaz.', 400, 'DELEGATE_IS_AUTHOR');
  const actorName = await authorNameOf(req);
  const users = await userRows(prisma, [fromId, toId]);
  const fromName = users.get(fromId)?.name ?? fromId;
  const toName = users.get(toId)?.name ?? toId;

  const result = await projectTx(pid, async (tx) => {
    const round = await openRoundOf(tx, doc.id);
    if (!round || round.id !== round0.id)
      throw bad('Onay turu az önce değişti. Yenileyin.', 409, 'APPROVAL_LIST_CHANGED');
    const now = round.approverIds || [];
    if (!now.includes(fromId) || now.includes(toId))
      throw bad('Onaylayan listesi az önce değişti. Pencereyi kapatıp yeniden açın.', 409, 'APPROVAL_LIST_CHANGED');
    const mine = await tx.documentApprovalDecision.findUnique({
      where: { roundId_userId: { roundId: round.id, userId: fromId } },
    });
    if (mine?.decision === 'approve' && !mine.invalidatedAt)
      throw bad('Devredilecek bekleyen onay yok.', 409, 'NOTHING_TO_DELEGATE');
    const next = now.map((id) => (id === fromId ? toId : id));
    const current = await tx.document.findUnique({ where: { id: doc.id } });
    const docList = (current.approverIds || []).map((id) => (id === fromId ? toId : id));
    // Tur 3 (7): devir yalniz onay hakkini tasir; duzenleyen listesi degismez.
    await tx.documentApprovalRound.update({ where: { id: round.id }, data: { approverIds: next } });
    await tx.document.update({ where: { id: doc.id }, data: { approverIds: docList } });
    if (mine) await tx.documentApprovalDecision.delete({ where: { id: mine.id } });
    const row = await tx.approvalDelegation.create({
      data: { projectId: pid, documentId: doc.id, fromUserId: fromId, toUserId: toId, byUserId: actor, reason },
    });
    await audit(tx, pid, {
      action: 'APPROVAL_DELEGATE',
      entityType: 'spec-document',
      entityId: doc.id,
      textId: doc.code,
      actor,
      clearanceLevel: doc.clearanceLevel ?? 1,
      reason,
      oldValue: JSON.stringify(now),
      newValue: JSON.stringify(next),
      message:
        fromId === actor
          ? `${doc.code}: ${fromName} onayını ${toName} kişisine devretti. Gerekçe: "${reason}"`
          : `${doc.code}: ${fromName} kişisinin onayı ${toName} kişisine devredildi (${actorName}). Gerekçe: "${reason}"`,
    });
    const base = {
      projectId: pid,
      type: 'approval_requested',
      actorId: actor,
      actorName,
      clearanceLevel: doc.clearanceLevel ?? 1,
      target: { page: 'document', projectId: pid, documentId: doc.id, roundId: round.id },
    };
    await notify(tx, {
      ...base,
      recipients: [toId],
      title: `${doc.code} için onay size devredildi (${fromName})`,
      body: `${doc.title} — Gerekçe: ${reason}`,
      mailLine: `${doc.code} belgesinin onayı size devredildi (${fromName}).`,
      groupKey: `approval-request:document:${doc.id}`,
    });
    const informed = [round.sentById, doc.ownerId, fromId !== actor ? fromId : null].filter((id) => id && id !== toId);
    if (informed.length)
      await notify(tx, {
        ...base,
        recipients: [...new Set(informed)],
        title: `${doc.code}: onay devredildi — ${fromName} → ${toName}`,
        body: `Gerekçe: ${reason}`,
        mailLine: `${doc.code} belgesinde ${fromName} kişisinin onayı ${toName} kişisine devredildi.`,
      });
    await tryCompleteRoundTx(tx, req, pid, round.id);
    return { id: row.id, approverIds: next };
  });
  return { ...result, from: { id: fromId, name: fromName }, to: { id: toId, name: toName }, reason };
}
