// ============================================================================
//  memberWork.js — Projeden çıkarılacak kişinin açık işleri (X23).
//
//  Sayım, kişinin bu projede hâlâ beklenen yerlerini bulur. Ham SQL kullanılır: çıkaran kişinin
//  göremediği kayıt da sayılır ama yalnız sayısı çıkar, kodu ve adı hiçbir yanıta yazılmaz.
//
//  Yerine geçecek kişi yalnız çıkaranın kendi yetkisiyle değiştirebileceği işleri alır: maddelerin
//  sorumluluğu ve açık hatalar. Doküman sahipliği, gözden geçirme ve onay yerleri dokümanın kendi
//  panelinde değişir (oradaki yetki kuralları geçerlidir) ve yanıtta kalan iş olarak bildirilir.
// ============================================================================
import { bad, audit } from './chainCommon.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { linkEndStates, parentWriteIssue } from './linkStage.js';
import { permits, userPermissions } from './permissions.js';
import { componentKeyOf } from './dataModel.js';
import { DEFECT_OPEN } from './verification.js';
import { HAZARD_OPEN_STATUSES } from './hazards.js';
import { getAssigneeIdsMap, resolveAssigneeIds, setAssigneesBulk, auditAssignmentsBulk } from './assignees.js';

export async function memberOpenWork(tx, pid, userId) {
  const [row] = await tx.$queryRaw`
    SELECT
      (SELECT COUNT(*) FROM "Document" d
        WHERE d."projectId" = ${pid} AND d."ownerId" = ${userId} AND d.status <> 'obsolete')::int AS "documentsOwned",
      (SELECT COUNT(*) FROM "QdmsProcess" q
        WHERE q."projectId" = ${pid}
          AND ((q.stage IN ('draft', 'review') AND ${userId} = ANY(q."reviewerIds"))
            OR (q.stage IN ('draft', 'review', 'control') AND ${userId} = ANY(q."controllerIds"))
            OR (q.stage IN ('draft', 'review', 'control', 'approval') AND q."approverId" = ${userId})
            OR (q.stage <> 'published' AND q."publisherId" = ${userId})))::int AS "documentTasks",
      (SELECT COUNT(*) FROM "DocumentApprovalRound" r
        WHERE r."projectId" = ${pid} AND r.status = 'open' AND ${userId} = ANY(r."approverIds")
          AND NOT EXISTS (SELECT 1 FROM "QdmsProcess" q WHERE q."documentId" = r."documentId")
          AND NOT EXISTS (SELECT 1 FROM "DocumentApprovalDecision" x
                           WHERE x."roundId" = r.id AND x."userId" = ${userId} AND x.decision = 'approve' AND x."invalidatedAt" IS NULL))::int AS "approvals",
      (SELECT COUNT(*) FROM "ReviewParticipant" p JOIN "ReviewCampaign" c ON c.id = p."campaignId"
        WHERE p."projectId" = ${pid} AND p."userId" = ${userId} AND p.verdict IS NULL AND NOT p.waived
          AND p."removedAt" IS NULL AND c."closedAt" IS NULL AND c."cancelledAt" IS NULL)::int AS "reviews",
      ((SELECT COUNT(*) FROM "Requirement" i WHERE i."projectId" = ${pid} AND i."deletedAt" IS NULL
          AND (i."assigneeId" = ${userId} OR EXISTS (SELECT 1 FROM "RequirementAssignee" a
                WHERE a."requirementId" = i.id AND a."userId" = ${userId})))
       + (SELECT COUNT(*) FROM "TestCase" i WHERE i."projectId" = ${pid} AND i."deletedAt" IS NULL
          AND (i."assigneeId" = ${userId} OR EXISTS (SELECT 1 FROM "TestCaseAssignee" a
                WHERE a."testCaseId" = i.id AND a."userId" = ${userId}))))::int AS "items",
      (SELECT COUNT(*) FROM "Defect" d WHERE d."projectId" = ${pid} AND d."assigneeId" = ${userId}
          AND d.status = ANY(${DEFECT_OPEN}::text[]))::int AS "defects",
      (SELECT COUNT(*) FROM "ChangeRequest" c WHERE c."projectId" = ${pid} AND c."ownerId" = ${userId}
          AND c."deletedAt" IS NULL AND c.status NOT IN ('closed', 'rejected'))::int AS "changeRequests",
      (SELECT COUNT(*) FROM "Hazard" h WHERE h."projectId" = ${pid} AND h."ownerId" = ${userId}
          AND h."deletedAt" IS NULL AND h.status = ANY(${HAZARD_OPEN_STATUSES}::text[]))::int AS "hazards"`;
  return { ...row, total: Object.values(row).reduce((sum, n) => sum + n, 0) };
}

/** Kişinin maddeleri ve hataları, yalnız isteği yapanın değiştirebildikleri. */
export async function handOverWorkTx(tx, req, pid, userId, replacementId) {
  if (typeof replacementId !== 'string' || !replacementId.trim() || replacementId === userId)
    throw bad('Yerine geçecek kişiyi projenin öteki üyelerinden seçin.', 400, 'INVALID_REPLACEMENT');
  const heir = await tx.projectMember.findUnique({
    where: { projectId_userId: { projectId: pid, userId: replacementId } },
    select: { user: { select: { isActive: true } } },
  });
  if (!heir?.user?.isActive)
    throw bad('Yerine geçecek kişi projenin etkin bir üyesi olmalı.', 400, 'INVALID_REPLACEMENT');
  await resolveAssigneeIds(tx, pid, { assigneeIds: [replacementId] });
  const actor = req.auth.userId;
  const perms = await userPermissions(tx, req);
  const moved = { items: 0, defects: 0 };
  for (const [entity, model] of [
    ['requirement', 'requirement'],
    ['testcase', 'testCase'],
  ]) {
    const rows = await tx[model].findMany({
      where: {
        projectId: pid,
        deletedAt: null,
        locked: false,
        OR: [{ assigneeId: userId }, { assignees: { some: { userId } } }],
      },
    });
    const states = await linkEndStates(
      tx,
      pid,
      rows.map((r) => r.id),
    );
    // Dokümanın içerik kuralı atamayı da korur. Kapalı maddeye dokunulmaz, kalan işte sayılır.
    const open = rows.filter(
      (r) => permits(perms, 'write', componentKeyOf(entity, r.type)) && !parentWriteIssue(states.get(r.id), actor),
    );
    if (!open.length) continue;
    const ids = open.map((r) => r.id);
    await assertItemReviewReasonTx(tx, ids);
    const before = await getAssigneeIdsMap(tx, entity, ids);
    const changes = open.map((row) => {
      const old = before.get(row.id)?.length ? before.get(row.id) : [userId];
      return { row, before: old, after: [...new Set(old.map((id) => (id === userId ? replacementId : id)))] };
    });
    await setAssigneesBulk(tx, entity, new Map(changes.map((c) => [c.row.id, c.after])));
    await auditAssignmentsBulk(tx, pid, entity, changes, actor);
    moved.items += open.length;
  }
  // Uç yalnız Proje Yürütücüsü ve Yönetici içindir (requirePM), ikisi de kusur sorumlusunu değiştirebilir.
  const defects = await tx.defect.findMany({
    where: { projectId: pid, assigneeId: userId, status: { in: DEFECT_OPEN } },
  });
  for (const d of defects) {
    await tx.defect.update({ where: { id: d.id }, data: { assigneeId: replacementId, version: { increment: 1 } } });
    await audit(tx, pid, {
      action: 'DEFECT_UPDATE',
      entityType: 'defect',
      entityId: d.id,
      textId: d.code,
      actor,
      field: 'assigneeId',
      oldValue: userId,
      newValue: replacementId,
      clearanceLevel: d.clearanceLevel,
      message: `Kusur güncellendi: ${d.code}. Önceki sorumlu projeden çıkarıldı.`,
    });
  }
  moved.defects = defects.length;
  return moved;
}
