// ============================================================================
//  localReviewReminders.js — Yerel gözden geçirme ve kontrol son tarihi için hatırlatma.
//
//  Son tarih QdmsProcess.deadlineAt alanındadır, approvalDeadlines.js onu görmez.
//  Her son tarih için bir "yaklaşıyor", bir "doldu" bildirimi gider. Damga
//  localReview.reminded içindedir ve son tarihi taşır, süre uzayınca yeniden çalışır.
//  Doküman içeriğine, sürüm numarasına ve yanıtlara yazılmaz.
// ============================================================================
import { Prisma } from '@prisma/client';
import { lockProject } from './baselines.js';
import { MAX_DATA_LEVEL, withAccessScope } from './access.js';
import { projectMembers } from './reviewCommon.js';
import { resolveActorNames } from './actorNames.js';
import { waitingOn } from './documentMilestones.js';
import { notifyStep } from './localReview.js';
import { localMinute } from './localTime.js';
import { logger } from './logger.js';

const MAX_ROWS = 200;
const FIELD = { soon: 'soonAt', overdue: 'overdueAt' };

const inUtc = (date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

// Damga yalnız kendi son tarihi için geçerlidir.
const unmarked = (key) => Prisma.sql`NOT COALESCE(
  (p."localReview"->'reminded'->>'dueAt')::timestamptz = p."deadlineAt" AT TIME ZONE 'UTC'
  AND p."localReview"->'reminded'->>${key}::text IS NOT NULL, false)`;

const candidate = (now, soon) => Prisma.sql`
  p.stage IN ('review', 'control') AND jsonb_typeof(p."localReview") = 'object'
  AND NOT (p."localReview" ? 'returned')
  AND ((p."deadlineAt" <= ${inUtc(now)} AND ${unmarked(FIELD.overdue)})
    OR (p."deadlineAt" > ${inUtc(now)} AND p."deadlineAt" <= ${inUtc(soon)} AND ${unmarked(FIELD.soon)}))
  AND EXISTS (SELECT 1 FROM "Project" pr WHERE pr.id = p."projectId" AND pr."archivedAt" IS NULL)`;

async function remind(tx, { documentId, projectId }, now, soon) {
  await lockProject(tx, projectId);
  // Kilit beklenirken süre uzamış, görüş gelmiş veya doküman geri çevrilmiş olabilir.
  const [flow] = await tx.$queryRaw`
    SELECT p."documentId", p.stage, p."clearanceLevel", p."deadlineAt", p."reviewerIds", p."controllerIds",
           p."approverId", d."ownerId", d.code,
           p."localReview" - ARRAY['reads','start','previous','lastPublished','history']::text[] AS "localReview"
      FROM "QdmsProcess" p JOIN "Document" d ON d.id = p."documentId"
     WHERE p."documentId" = ${documentId} AND p."projectId" = ${projectId} AND ${candidate(now, soon)}`;
  if (!flow) return;
  const late = flow.deadlineAt <= now;
  const notice = late ? 'overdue' : 'soon';
  const dueAt = flow.deadlineAt.toISOString();
  const last = flow.localReview.reminded;
  const mark = { ...(last?.dueAt === dueAt ? last : {}), dueAt, [FIELD[notice]]: now.toISOString() };
  const marked = await tx.$executeRaw`
    UPDATE "QdmsProcess" SET "localReview" = jsonb_set("localReview", '{reminded}', ${JSON.stringify(mark)}::jsonb)
     WHERE "documentId" = ${documentId} AND "deadlineAt" = ${inUtc(flow.deadlineAt)}`;
  if (!marked) return;

  const next = waitingOn(flow, now);
  if (next?.on !== 'participants') return;
  const people = await projectMembers(tx, projectId, [...next.ids, flow.ownerId].filter(Boolean));
  const names = await resolveActorNames(tx, [...next.ids, flow.ownerId]);
  const nameOf = (id) => names.get(id)?.name || names.get(id)?.username || null;
  const doc = { id: documentId, code: flow.code };
  const ctx = { pid: projectId, doc, flow, members: people };
  const owner = nameOf(flow.ownerId);
  await notifyStep(tx, ctx, {
    type: late ? 'campaign_overdue' : 'campaign_due_soon',
    recipients: next.ids,
    notice,
    title: late ? 'Süre doldu' : 'Son tarih yaklaşıyor',
    body: late
      ? `Görüşünüz alınmadı. ${owner ? `Süreyi ${owner} uzatabilir.` : 'Süreyi doküman sahibi uzatabilir.'}`
      : `Son tarih: ${localMinute(flow.deadlineAt)}`,
    params: late ? { name: owner } : { dueAt },
  });
  if (!late || !flow.ownerId) return;
  const waiting = next.ids.map(nameOf).filter(Boolean);
  await notifyStep(tx, ctx, {
    type: 'campaign_overdue',
    recipients: [flow.ownerId],
    notice,
    title: 'Süre doldu',
    body: `${waiting.join(', ')} görüş bildirmedi. Süreyi uzatın veya katılımcıyı değiştirin.`,
    params: { names: waiting, count: next.ids.length },
    review: 'extend',
  });
}

/**
 * Zamanı gelen son tarihler için hatırlatma. Aynı son tarihte her bildirim bir kez gider.
 * @returns {Promise<number>} işlenen doküman sayısı
 */
export async function runLocalReviewReminders(db, now = new Date()) {
  const hours = Number(process.env.REVIEW_DUE_SOON_HOURS) > 0 ? Number(process.env.REVIEW_DUE_SOON_HOURS) : 24;
  const soon = new Date(now.getTime() + hours * 3600 * 1000);
  const rows = await db.$queryRaw`
    SELECT p."documentId", p."projectId" FROM "QdmsProcess" p
     WHERE ${candidate(now, soon)} ORDER BY p."deadlineAt", p."documentId" LIMIT ${MAX_ROWS}`;
  let done = 0;
  for (const row of rows) {
    try {
      await withAccessScope(MAX_DATA_LEVEL, () => db.$transaction((tx) => remind(tx, row, now, soon)));
      done += 1;
    } catch (e) {
      // Hatalı satır sırada hep başa gelir, diğer projelerin hatırlatmasını kesmemelidir.
      logger.error('localReview.reminder_failed', { documentId: row.documentId, projectId: row.projectId, err: e });
    }
  }
  return done;
}
