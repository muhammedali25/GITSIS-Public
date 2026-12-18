import { prisma } from './chainCommon.js';
import { effectiveStage } from './qdmsState.js';

// Called with documents already visible to this reader. Keep participant names,
// decisions and the review history out of both public projections.
export async function documentMilestones(pid, ids) {
  const out = new Map();
  if (!ids.length) return out;
  const [flows, baselines] = await Promise.all([
    prisma.qdmsProcess.findMany({
      where: { projectId: pid, documentId: { in: ids } },
      select: {
        documentId: true,
        stage: true,
        deadlineAt: true,
        localReview: true,
        reviewerIds: true,
        controllerIds: true,
      },
    }),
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
  const ready = new Set(finished);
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
