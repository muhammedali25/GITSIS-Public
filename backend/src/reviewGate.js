// ============================================================================
//  reviewGate.js — Faz 2 (IP-2.5 / yol haritasi Bolum 4 madde 5): onay ile
//  gozden gecirme baglantisi.
//
//  - Proje politikasi `approvalRequiresClosedReview` (varsayilan KAPALI) acikken
//    bir kayda ONAY oyu yalniz su kosullarda verilir:
//      (a) kayit, KAPANMIS bir kampanyada GUNCEL surumuyle kapsanmis
//          (ReviewItem.versionAtClose = kaydin surumu), ve
//      (b) iptal edilmemis hicbir kampanyada kayit uzerinde acik (closed /
//          withdrawn olmayan) engelleyici ya da onemli bulgu yok.
//    Aksi 409 REVIEW_REQUIRED (`reason`: NOT_REVIEWED | OPEN_FINDINGS). Ret oyu
//    ve geri cekme etkilenmez. Denetim ham SQL'dir (gizlilikten bagimsiz sayim).
//  - "Belgeyi onayla": POST /spec-documents/:docId/approve — cagiranin onay
//    oyunu belgedeki tum uygun gereksinim / test maddelerine tek denetimli
//    islemle verir; her madde icin oy ucuyla AYNI kurallar (onay izni, onay
//    kilidi, dort goz, gozden gecirme kapisi; imza politikasi aciksa parola bir
//    kez dogrulanir). Uygun olmayanlar `skipped` listesinde gerekcesiyle doner.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit } from './chainCommon.js';
import { componentKeyOf } from './dataModel.js';
import {
  DECISION,
  decisionOf,
  getApprovalPolicy,
  entityAuthorIdsBulk,
  recomputeProjectApprovals,
} from './approvals.js';
import { verifySignature } from './signature.js';
import { resolveProjectRole, canApproveComponent } from './projectRoles.js';
import { loadDocumentNodes } from './specDocuments.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { currentClearance } from './access.js';

const ldapSettings = createLdapSettingsService(prisma);

/**
 * Projede kapanmis gozden gecirme sarti acik mi?
 * Tur 3 (18): onay belge turuyla verilir; gozden gecirme kampanyasi / bulgulari onayi engellemez.
 * approvalRequiresClosedReview ayari saklanir ve okunur ama UYGULANMAZ (her zaman false).
 */
export async function reviewGateEnabled(_db, _pid) {
  return false;
}

/**
 * Toplu kapi degerlendirmesi.
 * @param {Array<{ entityType:'requirement'|'testcase', id:string, version:number }>} entities
 * @returns {Promise<Map<string, null | { reason:string, findings?:object[] }>>} id -> engel (null = gecer)
 */
export async function reviewGateBulk(db, pid, entities) {
  const out = new Map(entities.map((e) => [e.id, null]));
  if (!entities.length) return out;
  const ids = entities.map((e) => e.id);
  const level = currentClearance() ?? 5;
  const covered = await db.$queryRaw`
    SELECT i."entityId", i."versionAtClose" FROM "ReviewItem" i JOIN "ReviewCampaign" c ON c.id = i."campaignId" AND c."projectId" = i."projectId"
    WHERE i."projectId" = ${pid} AND c.status = 'closed' AND i."entityId" = ANY(${ids}) AND i."versionAtClose" IS NOT NULL
      AND i."removedAt" IS NULL`;
  const open = await db.$queryRaw`
    WITH blockers AS (
      SELECT f.*, GREATEST(f."clearanceLevel", c."clearanceLevel") <= ${level} AS visible
      FROM "ReviewFinding" f
      JOIN "ReviewCampaign" c ON c.id = f."campaignId" AND c."projectId" = f."projectId"
      WHERE f."projectId" = ${pid} AND f."entityId" = ANY(${ids}) AND c.status <> 'cancelled'
        AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn')
    )
    SELECT id, seq, "entityId", severity, status, "campaignId" FROM blockers WHERE visible
    UNION ALL
    SELECT NULL, NULL, "entityId", NULL, NULL, NULL FROM blockers WHERE NOT visible GROUP BY "entityId"`;
  for (const e of entities) {
    const findings = open.filter((f) => f.entityId === e.id);
    if (findings.length) {
      out.set(e.id, {
        reason: 'OPEN_FINDINGS',
        findings: findings
          .filter((f) => f.id !== null)
          .map((f) => ({
            findingId: f.id,
            code: `BLG-${f.seq}`,
            severity: f.severity,
            status: f.status,
            campaignId: f.campaignId,
          })),
      });
      continue;
    }
    if (!covered.some((c) => c.entityId === e.id && c.versionAtClose === e.version))
      out.set(e.id, { reason: 'NOT_REVIEWED' });
  }
  return out;
}

/** Asama 6: approvalRequiresQuality acikken acik engelleyici kalite bulgusu olan oge atlanir. */
async function qualityBlocked(req, pid, e) {
  const { assertQualityGate } = await import('./qualityRoutes.js');
  try {
    await assertQualityGate(prisma, req, pid, e.entityType, e.row.id);
    return false;
  } catch (err) {
    if (err?.code === 'QUALITY_REQUIRED') return true;
    throw err;
  }
}

/** Tek kayit: politika aciksa ve kapi kapaliysa 409 REVIEW_REQUIRED. */
export async function assertReviewGate(db, pid, entityType, entity) {
  if (!(await reviewGateEnabled(db, pid))) return;
  const block = (await reviewGateBulk(db, pid, [{ entityType, id: entity.id, version: entity.version }])).get(
    entity.id,
  );
  if (!block) return;
  throw Object.assign(
    new Error(
      block.reason === 'OPEN_FINDINGS'
        ? 'Kayıtta açık engelleyici veya önemli gözden geçirme bulgusu olduğu için onay verilemiyor.'
        : 'Kaydın güncel sürümü kapanmış bir gözden geçirme kapsamında olmadığı için onay verilemiyor.',
    ),
    {
      status: 409,
      code: 'REVIEW_REQUIRED',
      extra: { reason: block.reason, ...(block.findings ? { findings: block.findings } : {}) },
    },
  );
}

export function reviewGateRouter() {
  const r = express.Router({ mergeParams: true });
  r.post(
    '/spec-documents/:docId/approve',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const actor = actorOf(req);
      const doc = await prisma.document.findFirst({ where: { id: String(req.params.docId), projectId: pid } });
      if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      // 07-belge-onayi: belge maddeleri belge onay turuyla onaylanir (POST .../approval/decision).
      if (actor)
        throw bad(
          'Belge maddeleri belgenin onay turuyla onaylanır (Onayla / Düzeltme iste).',
          409,
          'APPROVAL_VIA_DOCUMENT',
          { documentId: doc.id },
        );
      const role = await resolveProjectRole(prisma, pid, actor);
      if (!role || role.user?.isActive === false) throw bad('Bu projede onay yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const nodes = await loadDocumentNodes(req, doc.id, { withItems: true });
      const entities = [];
      for (const n of nodes) {
        if (n.kind === 'requirement' && n.requirement) entities.push({ entityType: 'requirement', row: n.requirement });
        else if (n.kind === 'testItem' && n.testCase) entities.push({ entityType: 'testcase', row: n.testCase });
      }
      if (!entities.length) throw bad('Belgede onaylanacak gereksinim/test maddesi yok.', 400, 'NOTHING_TO_APPROVE');
      const policy = await getApprovalPolicy(prisma, pid);
      const gateOn = await reviewGateEnabled(prisma, pid);
      const gate = gateOn
        ? await reviewGateBulk(
            prisma,
            pid,
            entities.map((e) => ({ entityType: e.entityType, id: e.row.id, version: e.row.version })),
          )
        : new Map();
      const authors = new Map();
      if (policy.requireFourEyes) {
        for (const t of ['requirement', 'testcase']) {
          const ids = entities.filter((e) => e.entityType === t).map((e) => e.row.id);
          for (const [k, v] of await entityAuthorIdsBulk(prisma, pid, t, ids)) authors.set(k, v);
        }
      }
      const existing = await prisma.approval.findMany({
        where: { projectId: pid, voterId: actor, entityId: { in: entities.map((e) => e.row.id) } },
      });
      const mine = new Map(existing.map((a) => [a.entityId, a]));
      // Belge onay listesi: listede olmayan kullanici toplu onay veremez (davet listeyi genisletmez).
      const listed = !doc.approverIds?.length || doc.approverIds.includes(actor);
      const eligible = [];
      const skipped = [];
      for (const e of entities) {
        const ref = { entityType: e.entityType, entityId: e.row.id, text_id: e.row.text_id };
        const own = mine.get(e.row.id);
        if (!own?.invitedById && !canApproveComponent(role.permissions, componentKeyOf(e.entityType, e.row.type)))
          skipped.push({ ...ref, reason: 'NO_APPROVE_PERMISSION' });
        else if (e.row.locked) skipped.push({ ...ref, reason: 'LOCKED' });
        else if (own && decisionOf(own) === DECISION.APPROVE) skipped.push({ ...ref, reason: 'ALREADY_APPROVED' });
        else if (!listed) skipped.push({ ...ref, reason: 'NOT_APPROVER' });
        else if (policy.requireFourEyes && authors.get(e.row.id)?.has(actor))
          skipped.push({ ...ref, reason: 'FOUR_EYES' });
        else if (gate.get(e.row.id))
          skipped.push({ ...ref, reason: 'REVIEW_REQUIRED', detail: gate.get(e.row.id).reason });
        else if (await qualityBlocked(req, pid, e)) skipped.push({ ...ref, reason: 'QUALITY_REQUIRED' });
        else eligible.push({ ...e, own });
      }
      let sig = { signedAt: null, signatureMeaning: null, signedContentVersion: null };
      if (eligible.length && policy.requireSignature) {
        await verifySignature(prisma, {
          userId: actor,
          password: req.body?.password,
          pid,
          getDirectory: () => ldapSettings.current(),
        });
        sig = { signedAt: new Date(), signatureMeaning: DECISION.APPROVE, signedContentVersion: null };
      }
      const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim().slice(0, 1000) || null : null;
      if (eligible.length) {
        const user = await prisma.user.findUnique({ where: { id: actor }, select: { name: true } });
        await projectTx(pid, async (tx) => {
          // Kilit altinda yeniden: liste bu arada degismis olabilir.
          const current = await tx.document.findFirst({ where: { id: doc.id }, select: { approverIds: true } });
          if (current?.approverIds?.length && !current.approverIds.includes(actor))
            throw bad('Bu belgedeki onaylayanlar arasında değilsiniz.', 403, 'APPROVER_NOT_LISTED');
          for (const e of eligible) {
            const data = {
              decision: DECISION.APPROVE,
              ...sig,
              ...(sig.signedAt ? { signedContentVersion: e.row.version } : {}),
              ...(comment
                ? { comment }
                : // Kendi duzenleme istegimin metni toplu onaya tasinmaz.
                  e.own && decisionOf(e.own) === DECISION.CHANGES
                  ? { comment: null }
                  : {}),
            };
            if (e.own) await tx.approval.update({ where: { id: e.own.id }, data });
            else
              await tx.approval.create({
                data: {
                  projectId: pid,
                  entityType: e.entityType,
                  entityId: e.row.id,
                  voterId: actor,
                  voterName: user?.name || actor,
                  ...data,
                },
              });
          }
          await tx.auditLog.createMany({
            data: eligible.map((e) => ({
              projectId: pid,
              action: 'APPROVAL_VOTE',
              entityType: e.entityType,
              entityId: e.row.id,
              textId: e.row.text_id,
              actor,
              message: `Onaylandı: ${user?.name || actor} (belge onayı ${doc.code}).${sig.signedAt ? ' (elektronik imzalı)' : ''}`,
            })),
          });
          await audit(tx, pid, {
            action: 'DOCUMENT_APPROVE',
            entityType: 'spec-document',
            entityId: doc.id,
            textId: doc.code,
            actor,
            newValue: JSON.stringify({ voted: eligible.length, skipped: skipped.length }),
            message: `Belge onayı (${doc.code}): ${eligible.length} maddeye onay oyu verildi, ${skipped.length} madde atlandı.`,
          });
        });
        await recomputeProjectApprovals(prisma, pid, { actor });
      }
      const after = eligible.length
        ? await prisma.requirement.findMany({
            where: { id: { in: eligible.map((e) => e.row.id) } },
            select: { id: true, approvalStatus: true },
          })
        : [];
      const afterT = eligible.length
        ? await prisma.testCase.findMany({
            where: { id: { in: eligible.map((e) => e.row.id) } },
            select: { id: true, approvalStatus: true },
          })
        : [];
      const statusOf = new Map([...after, ...afterT].map((x) => [x.id, x.approvalStatus]));
      res.json({
        documentId: doc.id,
        code: doc.code,
        voted: eligible.map((e) => ({
          entityType: e.entityType,
          entityId: e.row.id,
          text_id: e.row.text_id,
          approvalStatus: statusOf.get(e.row.id) || null,
        })),
        skipped,
        signed: Boolean(sig.signedAt),
      });
    }),
  );
  return r;
}
