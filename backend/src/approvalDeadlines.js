// ============================================================================
//  approvalDeadlines.js — 50 madde (31): onay son tarihi.
//
//  Onaya gonderen (belge onay listesi: documentApproval.js; sade akis: approvalFlow.js)
//  istege bagli bir son tarih verir. Tarih ApprovalDeadline satirinda tutulur:
//    scope 'document'                -> belge listesindeki tum maddeler icin
//    scope 'requirement' | 'testcase' -> belgede olmayan tek kayit icin
//  Is kutusu satiri ve belge onay penceresi `dueAt` / `overdue` tasir.
//
//  Hatirlatici: gozden gecirme kampanyalarinin AYNI dongusu ve kurali (reviews.js
//  runReviewReminders): server.js arka plan gorev listesinde hemen arkasindan calisir,
//  REVIEW_DUE_SOON_HOURS (varsayilan 24 saat) penceresi, "bildirildi" damgasiyla tek
//  sefer, mevcut bildirim tipleri campaign_due_soon / campaign_overdue (kullanicinin
//  "son tarih yaklasiyor / gecti" tercihleri aynen gecerli). Alicilar: hala karar
//  vermemis onaylayanlar. HTTP kapsami disinda calisir; icerik suzgeci notify()
//  icinde alici basina uygulanir.
// ============================================================================
import { bad } from './chainCommon.js';
import { notify } from './notifications.js';
import { getRequiredVoters } from './cascade.js';
import { getModel, componentKeyOf } from './dataModel.js';
import { ACTIVE_PROJECT } from './activeProjects.js';

export const DEADLINE_SCOPES = ['document', 'requirement', 'testcase'];
const DAY_MS = 86400000;

/**
 * Govdedeki `dueAt`: undefined = dokunma, null / '' = kaldir, aksi halde gelecekte bir tarih.
 * Yalniz gun verilirse (YYYY-MM-DD) o gunun sonu (UTC 23:59:59) kabul edilir.
 */
export function parseDueAt(v, now = new Date()) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || v.length > 40) throw bad('dueAt geçerli bir tarih olmalı (ISO).', 400, 'INVALID_FIELD');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T23:59:59.000Z`) : new Date(v);
  if (Number.isNaN(d.getTime())) throw bad('dueAt geçerli bir tarih olmalı (ISO).', 400, 'INVALID_FIELD');
  if (d.getTime() <= now.getTime()) throw bad('Son tarih gelecekte olmalı.', 400, 'DUE_IN_PAST');
  if (d.getTime() > now.getTime() + 3 * 365 * DAY_MS)
    throw bad('Son tarih en fazla üç yıl sonrası olabilir.', 400, 'INVALID_FIELD');
  return d;
}

export const isOverdue = (dueAt, now = new Date()) => Boolean(dueAt) && new Date(dueAt).getTime() <= now.getTime();
export const dueView = (row, now = new Date()) =>
  row ? { dueAt: row.dueAt, overdue: isOverdue(row.dueAt, now) } : { dueAt: null, overdue: false };

/**
 * Son tarihi yazar ya da kaldirir (cagiranin transaction'inda). Tarih degisince
 * "bildirildi" damgalari sifirlanir. Degisiklik yoksa null doner.
 * @returns {Promise<{ before: Date|null, after: Date|null }|null>}
 */
export async function setDeadlineTx(tx, pid, scope, targetId, dueAt, actor, now = new Date()) {
  const where = { projectId_scope_targetId: { projectId: pid, scope, targetId } };
  if (dueAt === undefined) {
    // Tur 2 (B2-4): yeni onay istegi, suresi gecmis (onceki turdan kalan, "gecti" damgali) son
    // tarihi devralmaz; gecerli (gelecekteki) tarih korunur.
    const old = await tx.approvalDeadline.findUnique({ where });
    if (!old || old.dueAt.getTime() > now.getTime()) return null;
    await tx.approvalDeadline.delete({ where });
    return { before: old.dueAt, after: null };
  }
  const cur = await tx.approvalDeadline.findUnique({ where });
  const before = cur?.dueAt ?? null;
  if ((before?.getTime() ?? null) === (dueAt?.getTime() ?? null)) return null;
  if (!dueAt) await tx.approvalDeadline.delete({ where });
  else
    await tx.approvalDeadline.upsert({
      where,
      create: { projectId: pid, scope, targetId, dueAt, setById: actor },
      update: { dueAt, setById: actor, dueSoonNotifiedAt: null, overdueNotifiedAt: null },
    });
  return { before, after: dueAt };
}

/**
 * Tur 2 (B2-4): onayi TAMAMLANAN kayitlarin son tarihi (cagiranin transaction'inda) silinir; belge
 * son tarihi, belgede onaysiz canli madde kalmadiysa silinir. Sonraki onay turu eski tarihi ve
 * "bildirildi" damgalarini devralmaz.
 * @param {Array<{ entityType: string, entityId: string }>} items yeni onaylanan kayitlar
 */
export async function clearDeadlinesTx(tx, pid, items) {
  const list = (items || []).filter((x) => x && (x.entityType === 'requirement' || x.entityType === 'testcase'));
  if (!list.length) return 0;
  let n = 0;
  for (const scope of ['requirement', 'testcase']) {
    const ids = list.filter((x) => x.entityType === scope).map((x) => String(x.entityId));
    if (ids.length)
      n += (await tx.approvalDeadline.deleteMany({ where: { projectId: pid, scope, targetId: { in: ids } } })).count;
  }
  const ids = list.map((x) => String(x.entityId));
  const done = await tx.$queryRaw`
    SELECT d."targetId" AS id FROM "ApprovalDeadline" d
     WHERE d."projectId" = ${pid} AND d.scope = 'document'
       AND EXISTS (SELECT 1 FROM "DocumentNode" n WHERE n."documentId" = d."targetId" AND n."projectId" = ${pid}
                     AND COALESCE(n."requirementId", n."testCaseId") = ANY(${ids}::text[]))
       AND NOT EXISTS (
         SELECT 1 FROM "DocumentNode" n
           LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
           LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
          WHERE n."documentId" = d."targetId" AND n."projectId" = ${pid}
            AND n."kind" IN ('requirement', 'testItem')
            AND (r.id IS NOT NULL OR t.id IS NOT NULL)
            AND COALESCE(r."approvalStatus", t."approvalStatus") IS DISTINCT FROM 'Approved')`;
  if (done.length)
    n += (
      await tx.approvalDeadline.deleteMany({
        where: { projectId: pid, scope: 'document', targetId: { in: done.map((r) => r.id) } },
      })
    ).count;
  return n;
}

/** Bir kaydin son tarihi (yoksa null). */
export async function deadlineOf(db, pid, scope, targetId) {
  return db.approvalDeadline.findUnique({
    where: { projectId_scope_targetId: { projectId: pid, scope, targetId } },
  });
}

/**
 * Toplu okuma: `${scope}:${targetId}` -> satir. Proje basina tek sorgu.
 * @param {Array<{ scope: string, targetId: string }>} keys
 */
export async function deadlinesFor(db, pid, keys) {
  const out = new Map();
  const ids = [...new Set(keys.map((k) => k.targetId).filter(Boolean))];
  if (!ids.length) return out;
  const rows = await db.approvalDeadline.findMany({ where: { projectId: pid, targetId: { in: ids } } });
  for (const r of rows) out.set(`${r.scope}:${r.targetId}`, r);
  return out;
}

export const dueText = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

// ---------------------------------------------------------------------------
//  Hatirlatici (arka plan; HTTP kapsami disi)
// ---------------------------------------------------------------------------

/**
 * Belge onayi (07-belge-onayi): acik turun onaylayanlarindan gecerli "Onayla" karari olmayanlar.
 * `open` = acik tur varsa 1, yoksa 0 (tur yoksa hatirlatilacak kimse yoktur).
 */
export async function pendingDocumentApprovers(db, doc) {
  const [round] = await db.$queryRaw`
    SELECT id, "approverIds" FROM "DocumentApprovalRound" WHERE "documentId" = ${doc.id} AND status = 'open' LIMIT 1`;
  if (!round) return { recipients: [], open: 0 };
  const ok = await db.$queryRaw`
    SELECT "userId" FROM "DocumentApprovalDecision"
     WHERE "roundId" = ${round.id} AND decision = 'approve' AND "invalidatedAt" IS NULL`;
  const done = new Set(ok.map((r) => r.userId));
  return { recipients: (round.approverIds || []).filter((id) => !done.has(id)), open: 1 };
}

/** Belgenin onayi tamamlandi mi (saklanan kilit ya da durum). */
export async function completedDocument(db, doc) {
  const [r] = await db.$queryRaw`
    SELECT "status", "approvalCompletedAt" FROM "Document" WHERE id = ${doc.id}`;
  return Boolean(r && (r.status === 'approved' || r.approvalCompletedAt));
}

/** Belgede olmayan tek kayit: onay havuzundan henuz karar vermemis olanlar (davetliler dahil). */
async function pendingItemApprovers(db, pid, entityType, entityId) {
  const model = entityType === 'requirement' ? db.requirement : db.testCase;
  const row = await model.findFirst({
    where: { id: entityId, projectId: pid, deletedAt: null },
    select: { id: true, type: true, text_id: true, title: true, clearanceLevel: true, approvalStatus: true },
  });
  if (!row || row.approvalStatus === 'Approved')
    return { row: null, recipients: [], approved: row?.approvalStatus === 'Approved' };
  const component = componentKeyOf(entityType, row.type, await getModel(db, pid));
  const [voters, votes] = await Promise.all([
    getRequiredVoters(db, pid, component),
    db.approval.findMany({
      where: { projectId: pid, entityType, entityId },
      select: { voterId: true, decision: true },
    }),
  ]);
  const decided = new Set(votes.filter((v) => (v.decision || 'approve') !== 'pending').map((v) => v.voterId));
  const invited = votes.filter((v) => v.decision === 'pending').map((v) => v.voterId);
  const recipients = [...new Set([...voters.map((v) => v.id), ...invited])].filter((id) => !decided.has(id));
  return { row, component, recipients };
}

/**
 * Zamani gelen onay son tarihleri icin hatirlatma (idempotent; damga transaction'da alinir).
 * @returns {Promise<number>} olusan / birlesen bildirim sayisi
 */
export async function runApprovalReminders(db, now = new Date()) {
  const hours = Number(process.env.REVIEW_DUE_SOON_HOURS) > 0 ? Number(process.env.REVIEW_DUE_SOON_HOURS) : 24;
  const soon = new Date(now.getTime() + hours * 3600 * 1000);
  // Yalniz GERCEKTEN bildirim bekleyen satirlar: zaten "yaklasiyor" bildirimi gitmis (henuz gecmemis)
  // satirlar `take` kotasini doldurup gecmis satirlari geciktirmesin. Arsivdeki proje salt okunurdur
  // (oy verilemez): hatirlatma gitmez, damga da atilmaz (arsivden cikinca calisir).
  const rows = await db.approvalDeadline.findMany({
    where: {
      project: ACTIVE_PROJECT,
      OR: [
        { dueAt: { lte: now }, overdueNotifiedAt: null },
        { dueAt: { gt: now, lte: soon }, dueSoonNotifiedAt: null },
      ],
    },
    orderBy: { dueAt: 'asc' },
    take: 200,
  });
  let sent = 0;
  for (const d of rows) {
    const overdue = d.dueAt <= now;
    if (overdue ? d.overdueNotifiedAt : d.dueSoonNotifiedAt) continue;
    const type = overdue ? 'campaign_overdue' : 'campaign_due_soon';
    const when = dueText(d.dueAt);
    let event = null;
    if (d.scope === 'document') {
      const doc = await db.document.findFirst({
        where: { id: d.targetId, projectId: d.projectId },
        select: { id: true, projectId: true, code: true, title: true, clearanceLevel: true, approverIds: true },
      });
      if (doc) {
        const { recipients, open } = await pendingDocumentApprovers(db, doc);
        // Tur 2 (B2-4): tamamlanmis onayin son tarihi kalmaz (tamamlama yolu silmediyse de).
        if (!open && (await completedDocument(db, doc))) {
          await db.approvalDeadline.deleteMany({ where: { id: d.id } });
          continue;
        }
        event = {
          recipients,
          clearanceLevel: doc.clearanceLevel ?? 1,
          title: `${doc.code} onayının son tarihi ${overdue ? 'geçti' : 'yaklaşıyor'}: ${doc.title}`,
          mailLine: `${doc.code} belgesinin onay son tarihi ${overdue ? 'geçti' : 'yaklaşıyor'} (${when}).`,
          target: { page: 'document', projectId: d.projectId, documentId: doc.id },
        };
      }
    } else if (d.scope === 'requirement' || d.scope === 'testcase') {
      const { row, component, recipients, approved } = await pendingItemApprovers(db, d.projectId, d.scope, d.targetId);
      if (approved) {
        await db.approvalDeadline.deleteMany({ where: { id: d.id } });
        continue;
      }
      if (row)
        event = {
          recipients,
          item: {
            entityType: d.scope,
            entityId: row.id,
            code: row.text_id,
            clearanceLevel: row.clearanceLevel ?? 1,
            component,
          },
          title: `${row.text_id} onayının son tarihi ${overdue ? 'geçti' : 'yaklaşıyor'}`,
          mailLine: `${row.text_id} onayının son tarihi ${overdue ? 'geçti' : 'yaklaşıyor'} (${when}).`,
          target: { page: 'item', projectId: d.projectId, entityType: d.scope, entityId: row.id },
        };
    }
    await db.$transaction(async (tx) => {
      const claimed = await tx.approvalDeadline.updateMany({
        where: { id: d.id, ...(overdue ? { overdueNotifiedAt: null } : { dueSoonNotifiedAt: null }) },
        data: overdue
          ? { overdueNotifiedAt: now, ...(d.dueSoonNotifiedAt ? {} : { dueSoonNotifiedAt: now }) }
          : { dueSoonNotifiedAt: now },
      });
      if (!claimed.count || !event?.recipients.length) return;
      const r = await notify(tx, {
        projectId: d.projectId,
        type,
        actorId: null,
        actorName: null,
        body: '',
        ...event,
        title: event.title.slice(0, 300),
      });
      sent += r.created + r.batched;
    });
  }
  return sent;
}
