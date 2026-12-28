import { Prisma } from '@prisma/client';
import { prisma } from './chainCommon.js';
import { resolveActorNames } from './actorNames.js';
import { effectiveStage } from './qdmsState.js';
import { reviewMilestone } from './documentReviewHandoff.js';
import { currentClearance } from './access.js';
import { userPermissions } from './permissions.js';

const WAITING_NAMES = 3;

/** SQL: the last publication in the review history as { baselineId, versionLabel, at }, or null. */
export const lastPublicationSql = Prisma.sql`(
  SELECT jsonb_build_object('baselineId', h.x->'baselineId', 'versionLabel', h.x->'versionLabel', 'at', h.x->'at')
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof("localReview"->'history') = 'array'
           THEN "localReview"->'history' END) WITH ORDINALITY h(x, n)
   WHERE h.x->>'action' = 'publish' AND h.x->>'baselineId' IS NOT NULL ORDER BY h.n DESC LIMIT 1)`;

/** The published version that stays in effect while a later draft or approval is open. */
export function effectiveVersion(stage, publication) {
  if (stage === 'published' || !publication?.baselineId) return null;
  const { baselineId, versionLabel, at } = publication;
  return { baselineId, versionLabel, publishedAt: at };
}

/**
 * Whose step it is in the local process: { on, ids, overdue }, or null when nobody is awaited.
 * `on`: participants, owner, approver or publisher. A publisher is a role, so `ids` is empty.
 * Used by the document list, the overview and the reminders.
 */
export function waitingOn(flow, now = new Date()) {
  const { stage, localReview: state } = flow;
  if (!state) return null;
  if (stage === 'approval') return { on: 'approver', ids: [flow.approverId].filter(Boolean), overdue: false };
  if (stage === 'approved') return { on: 'publisher', ids: [], overdue: false };
  if (stage !== 'review' && stage !== 'control') return null;
  const done = state.done || {};
  // After the owner shares a change, an answer about the older text no longer counts.
  const answered = (id) => Object.hasOwn(done, id) && (!state.sharedHash || done[id]?.contentHash === state.sharedHash);
  const roster = (stage === 'review' ? flow.reviewerIds : flow.controllerIds) || [];
  const ids = state.returned ? [] : roster.filter((id) => !answered(id));
  if (!ids.length) return { on: 'owner', ids: [flow.ownerId].filter(Boolean), overdue: false };
  return { on: 'participants', ids, overdue: Boolean(flow.deadlineAt && new Date(flow.deadlineAt) <= now) };
}

// Names, counts and deadlines go to the owner, the participants and the roles
// that manage documents. Every other reader gets no field at all.
async function waitingFor(flows, req) {
  const { DOCUMENT_MANAGER_ROLES } = await import('./documentRounds.js');
  const actor = req?.auth?.userId;
  const manager = DOCUMENT_MANAGER_ROLES.includes(req?.projectAccess?.roleKey);
  const clearance = currentClearance();
  const rows = new Map();
  for (const flow of flows) {
    const involved = [flow.ownerId, flow.approverId, flow.publisherId, ...flow.reviewerIds, ...flow.controllerIds];
    if (!actor || (!manager && !involved.includes(actor))) continue;
    if (clearance != null && flow.clearanceLevel > clearance) continue;
    const next = waitingOn(flow);
    if (next) rows.set(flow.documentId, { flow, next });
  }
  const names = await resolveActorNames(
    prisma,
    [...rows.values()].flatMap(({ next }) => next.ids.slice(0, WAITING_NAMES)),
  );
  const out = new Map();
  for (const [id, { flow, next }] of rows)
    out.set(id, {
      stage: flow.stage,
      on: next.on,
      dueAt: flow.deadlineAt,
      overdue: next.overdue,
      count: next.on === 'publisher' ? 1 : next.ids.length,
      names: next.ids
        .slice(0, WAITING_NAMES)
        .map((userId) => names.get(userId))
        .filter(Boolean)
        .map((person) => person.name || person.username),
    });
  return out;
}

// Called with documents already visible to this reader. Comments, answers and the
// review history stay out of every projection. Only `waiting` names people, see waitingFor.
export async function documentMilestones(pid, ids, req, { waiting = false } = {}) {
  const out = new Map();
  if (!ids.length) return out;
  const [flows, baselines] = await Promise.all([
    // Keep snapshots, excerpts and the audit journal out of the map query.
    prisma.$queryRaw`
      SELECT "documentId", stage, p."clearanceLevel", "deadlineAt", "reviewerIds", "controllerIds",
          "approverId", "publisherId", d."ownerId",
          CASE WHEN "localReview" IS NOT NULL THEN jsonb_build_object(
            'done', "localReview"->'done', 'reviewedHash', "localReview"->'reviewedHash',
            'sharedHash', "localReview"->'sharedHash', 'returned', "localReview" ? 'returned')
          END AS "localReview",
          ${lastPublicationSql} AS publication
      FROM "QdmsProcess" p JOIN "Document" d ON d.id = p."documentId"
      WHERE p."projectId" = ${pid} AND p."documentId" = ANY(${ids}::text[])`,
    prisma.projectSnapshot.findMany({
      where: { projectId: pid, documentId: { in: ids }, scope: 'document', isBaseline: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      distinct: ['documentId'],
      select: { documentId: true, documentVersionLabel: true, version: true },
    }),
  ]);
  for (const s of baselines) out.set(s.documentId, { baseline: { number: s.version, label: s.documentVersionLabel } });
  const finished = flows
    .filter((f) => {
      const roster = f.stage === 'review' ? f.reviewerIds : f.stage === 'control' ? f.controllerIds : [];
      return f.localReview && roster.length && roster.every((id) => Object.hasOwn(f.localReview.done || {}, id));
    })
    .map((f) => f.documentId);
  const open = new Set();
  if (finished.length) {
    const notes = await prisma.documentReviewNote.findMany({
      where: { documentId: { in: finished }, parentId: null, resolvedAt: null },
      select: { documentId: true },
      distinct: ['documentId'],
    });
    for (const n of notes) open.add(n.documentId);
    // Older discussion threads also block the hand-off in localReview.
    const threads = await prisma.commentThread.findMany({
      where: {
        projectId: pid,
        status: { in: ['open', 'reopened'] },
        entityType: { in: ['documentNode', 'requirement', 'testcase'] },
      },
      select: { entityId: true, entityType: true },
    });
    if (threads.length) {
      const ofType = (type) => threads.filter((t) => t.entityType === type).map((t) => t.entityId);
      const nodes = await prisma.documentNode.findMany({
        where: {
          projectId: pid,
          documentId: { in: finished },
          OR: [
            { id: { in: ofType('documentNode') } },
            { requirementId: { in: ofType('requirement') } },
            { testCaseId: { in: ofType('testcase') } },
          ],
        },
        select: { documentId: true },
        distinct: ['documentId'],
      });
      for (const n of nodes) open.add(n.documentId);
    }
  }
  const awaited = waiting
    ? await waitingFor(
        flows.filter((f) => f.localReview),
        req,
      )
    : new Map();
  const ready = new Set();
  // Never project an outdated response as completed. Only fully answered
  // rounds need the live comparison. Bound concurrency for large maps.
  if (finished.length) {
    const permissions = req ? await userPermissions(prisma, req) : null;
    const { documentItemRows, documentLevel } = await import('./documentRounds.js');
    const { captureLocalReviewContent } = await import('./wordPublication.js');
    const { reviewStatus } = await import('./reviewRounds.js');
    const indexed = new Map(flows.map((flow) => [flow.documentId, flow]));
    const docs = await prisma.document.findMany({ where: { projectId: pid, id: { in: finished } } });
    const members = new Set(
      (
        await prisma.projectMember.findMany({
          where: { projectId: pid, user: { isActive: true } },
          select: { userId: true },
        })
      ).map((m) => m.userId),
    );
    const inspect = async (doc) => {
      const flow = indexed.get(doc.id);
      const level = Math.max(flow.clearanceLevel || 1, await documentLevel(prisma, doc));
      if (currentClearance() != null && level > currentClearance()) return;
      const items = await documentItemRows(prisma, doc);
      try {
        const content = await captureLocalReviewContent(prisma, { pid, doc, level, items, user: { permissions } });
        const status = reviewStatus(flow, content, members);
        if (status.finished && !status.needsReviewReturn) ready.add(doc.id);
      } catch (error) {
        // If a placement changed during a read, keep the active stage until refresh.
        if (![403, 404, 409, 422].includes(error?.status)) throw error;
      }
    };
    for (let i = 0; i < docs.length; i += 3) await Promise.all(docs.slice(i, i + 3).map(inspect));
  }
  for (const f of flows) {
    const stage = f.localReview ? f.stage : effectiveStage(f);
    const milestone = reviewMilestone(stage, ready.has(f.documentId), open.has(f.documentId));
    const effective = f.localReview && effectiveVersion(stage, f.publication);
    const pendingOn = awaited.get(f.documentId);
    out.set(f.documentId, {
      ...out.get(f.documentId),
      milestone,
      ...(effective && { effectiveLabel: effective.versionLabel }),
      ...(pendingOn && { waiting: pendingOn }),
    });
  }
  return out;
}
