// ============================================================================
//  approverLists.js — belge onay listesi (gorev tanimi 27): bir maddenin onayi
//  KIMLERDEN beklenir sorusunun belge tarafi.
//
//    1. Onayli madde, listeyle onaylandiysa: onayi veren kisiler dondurulur
//       (Approval.requested). Liste sonradan degisse ya da madde belgeden ciksa
//       bile onay gecerli kalir.
//    2. Aksi halde madde, listesi olan bir belgedeyse: YALNIZ o liste (belgedeki
//       tum maddeler icin ayni; madde bazinda degistirilemez).
//    3. Liste yoksa: tum onay havuzu.
//
//  Bu bir KURALDIR ve okuyanin belge yetkisine bagli olamaz; bu yuzden ham sorgu
//  kullanilir. Buradan belge kodu ya da basligi disari verilmez.
// ============================================================================
import { Prisma } from '@prisma/client';

const NODE_KIND = { requirement: 'requirement', testcase: 'testItem' };
const NODE_FIELD = { requirement: 'requirementId', testcase: 'testCaseId' };

export const itemKey = (entityType, entityId) => `${entityType}:${entityId}`;

/**
 * Projede belge icinde duran maddeler.
 * @param {{ entityId?: string, onlyListed?: boolean }} opts
 * @returns {Promise<Map<string, { documentId: string, approverIds: string[] }>>} `${tip}:${id}` -> belge
 */
export async function documentPlacements(db, pid, { entityId = null, onlyListed = false } = {}) {
  const rows = await db.$queryRaw`
    SELECT n."kind", n."requirementId", n."testCaseId", d.id AS "documentId", d."approverIds"
    FROM "DocumentNode" n
    JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
    WHERE d."projectId" = ${pid}
      AND n."kind" IN (${NODE_KIND.requirement}, ${NODE_KIND.testcase})
      ${entityId ? Prisma.sql`AND (n."requirementId" = ${entityId} OR n."testCaseId" = ${entityId})` : Prisma.empty}
      ${onlyListed ? Prisma.sql`AND cardinality(d."approverIds") > 0` : Prisma.empty}`;
  const out = new Map();
  for (const r of rows) {
    const entityType = r.kind === NODE_KIND.testcase ? 'testcase' : 'requirement';
    const id = r[NODE_FIELD[entityType]];
    if (id) out.set(itemKey(entityType, id), { documentId: r.documentId, approverIds: r.approverIds || [] });
  }
  return out;
}

/** Maddenin bulundugu belge (yoksa null). Listesi bos olabilir. */
export async function documentPlacementOf(db, pid, entityType, entityId) {
  const found = await documentPlacements(db, pid, { entityId });
  return found.get(itemKey(entityType, entityId)) ?? null;
}

/** Belgede olmayan ya da belgesinin listesi bos madde icin null. */
export async function listedApprovers(db, pid, entityType, entityId) {
  const list = (await documentPlacementOf(db, pid, entityType, entityId))?.approverIds;
  return list?.length ? new Set(list) : null;
}

/**
 * summarizeApprovals secenekleri: { selection: Set|null, frozen: boolean }.
 * Onayli maddede belge listesi onayi geri almaz: dondurulmus onaylayanlar, onlar
 * yoksa (liste oncesi onay, eski kayit) onayi veren kisiler gecerlidir.
 * @param {string} approvalStatus maddenin su anki onay durumu
 * @param {Array<object>} approvals maddenin Approval satirlari
 * @param {Iterable<string>|null} list belge listesi (yoksa null)
 */
export function approverSelection(approvalStatus, approvals, list) {
  const listed = list ? new Set(list) : null;
  if (approvalStatus === 'Approved') {
    const frozen = approvals.filter((a) => a.requested);
    const kept =
      frozen.length || !listed?.size ? frozen : approvals.filter((a) => (a.decision || 'approve') === 'approve');
    if (kept.length) return { selection: new Set(kept.map((a) => a.voterId)), frozen: true };
  }
  return { selection: listed?.size ? listed : null, frozen: false };
}

/** Yeni onayda onaylayanlarin yazilmasi gerekiyor mu (zaten dondurulmus degilse). */
export const needsFreeze = (chosen, approvals) =>
  Boolean(chosen.selection) && !(chosen.frozen && approvals.some((a) => a.requested));

/** Tek madde icin approverSelection (listeyi okur). */
export async function approverSelectionOf(db, pid, entityType, entity, approvals) {
  const list = await listedApprovers(db, pid, entityType, entity.id);
  return approverSelection(entity.approvalStatus, approvals, list);
}

/**
 * Listeyle onaylanan maddenin onaylayanlarini dondurur. Ham sorgu: oyun tarihi
 * (updatedAt) degismemelidir.
 */
export async function freezeApproversTx(tx, pid, entityType, entityId, voterIds) {
  await tx.$executeRaw`
    UPDATE "Approval" SET "requested" = ("voterId" = ANY(${voterIds}::text[]))
    WHERE "projectId" = ${pid} AND "entityType" = ${entityType} AND "entityId" = ${entityId}`;
}

/**
 * Onay listesi olan belgeden ONAYSIZ maddeyi cikarmak / tasimak, onaylayanlarini
 * degistirmek demektir: yalniz belgeyi onaya gonderen kisi ve proje yurutucusu.
 * Cagiranin transaction'inda; belge yeniden okunur.
 * @param {{ nodeIds?: string[]|null, actor: string, lead: boolean }} opts
 */
export async function assertMayUnlistTx(tx, documentId, { nodeIds = null, actor, lead }) {
  const doc = await tx.document.findFirst({
    where: { id: documentId },
    select: { approverIds: true, approvalSentById: true },
  });
  if (!doc?.approverIds?.length || lead || doc.approvalSentById === actor) return;
  const [open] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n FROM "DocumentNode" n
    LEFT JOIN "Requirement" r ON r.id = n."requirementId"
    LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
    WHERE n."documentId" = ${documentId}
      ${nodeIds ? Prisma.sql`AND n.id = ANY(${nodeIds}::text[])` : Prisma.empty}
      AND n."kind" IN (${NODE_KIND.requirement}, ${NODE_KIND.testcase})
      AND (r.id IS NOT NULL OR t.id IS NOT NULL)
      AND COALESCE(r."approvalStatus", t."approvalStatus") IS DISTINCT FROM 'Approved'`;
  if (!open.n) return;
  throw Object.assign(
    new Error(
      'Bu belgenin onay listesi var: onaysız maddeyi belgeden yalnız belgeyi onaya gönderen kişi ve Proje Yürütücüsü çıkarabilir ya da taşıyabilir.',
    ),
    { status: 403, code: 'APPROVAL_UNLIST_FORBIDDEN' },
  );
}

/** Ozetteki "gerekli ve onaylamis" kisiler (dondurulacaklar). */
export const approvedRequiredIds = (summary) =>
  summary.rows.filter((r) => r.required && r.decision === 'approve').map((r) => r.voterId);
