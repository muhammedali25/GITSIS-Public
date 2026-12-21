import { prisma } from './chainCommon.js';
import { effectiveStage } from './qdmsState.js';
import { currentClearance } from './access.js';
import { userPermissions } from './permissions.js';

// Called with documents already visible to this reader. Keep participant names,
// decisions and the review history out of both public projections.
export async function documentMilestones(pid, ids, req) {
  const out = new Map();
  if (!ids.length) return out;
  const [flows, baselines] = await Promise.all([
    // Keep snapshots, excerpts and the audit journal out of the map query.
    prisma.$queryRaw`
      SELECT "documentId", stage, "clearanceLevel", "deadlineAt", "reviewerIds", "controllerIds",
          CASE WHEN "localReview" IS NOT NULL THEN jsonb_build_object(
            'done', "localReview"->'done', 'reviewedHash', "localReview"->'reviewedHash')
          END AS "localReview"
      FROM "QdmsProcess" WHERE "projectId" = ${pid} AND "documentId" = ANY(${ids}::text[])`,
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
    const milestone = ready.has(f.documentId)
      ? open.has(f.documentId)
        ? stage + '_comments'
        : stage === 'review'
          ? 'reviewed'
          : 'checked'
      : stage;
    out.set(f.documentId, { ...out.get(f.documentId), milestone });
  }
  return out;
}
