// Only QDMS sets the two cutoffs. Closing a comment window never starts another task.
export function effectiveStage(flow, now = Date.now()) {
  if (!flow) return 'inactive';
  if (flow.stage === 'review' || flow.stage === 'control') {
    const end = flow.deadlineAt && new Date(flow.deadlineAt).getTime();
    if (!Number.isFinite(end) || end <= now) return flow.stage + '_closed';
  }
  return flow.stage;
}

export function qdmsRights({
  flow,
  actor,
  owner,
  canPublish,
  roleKey,
  publisherUnavailable = false,
  handoffVerified = false,
  enabled,
  ready,
  now = Date.now(),
}) {
  const stage = effectiveStage(flow, now);
  const editable = ['draft', 'review', 'review_closed', 'control', 'control_closed'].includes(stage);
  const free = enabled && !flow?.pending;
  const online = free && ready;
  const isOwner = Boolean(actor && actor === owner);
  const active = stage === 'review' ? flow.reviewerIds : stage === 'control' ? flow.controllerIds : [];
  const pending = flow?.pending;
  return {
    canManage: free && isOwner && stage !== 'published' && stage !== 'publishing',
    canEdit: isOwner && (editable || !flow),
    canComment: free && active.includes(actor) && !isOwner,
    canReview: online && isOwner && stage === 'draft',
    canControl: online && isOwner && stage === 'review_closed' && handoffVerified,
    canSubmit: online && isOwner && stage === 'control_closed' && handoffVerified,
    canApprove: online && stage === 'approval' && flow.approverId === actor,
    canPublish: online && stage === 'approved' && flow.publisherId === actor && canPublish,
    // Only resume the existing command. This grants no participant or download rights.
    canRecover: Boolean(
      enabled &&
      ready &&
      stage === 'publishing' &&
      pending?.action === 'publish' &&
      pending.actorId === flow.publisherId &&
      publisherUnavailable &&
      roleKey === 'configuration_manager' &&
      canPublish &&
      actor &&
      !isOwner &&
      actor !== flow.publisherId &&
      actor !== flow.approverId &&
      actor !== flow.approvedBy,
    ),
    canRetry: Boolean(
      enabled &&
      ready &&
      pending &&
      pending.actorId === actor &&
      (pending.action === 'publish'
        ? canPublish && flow.publisherId === actor
        : pending.action === 'approve'
          ? flow.approverId === actor
          : isOwner),
    ),
    canDownload: Boolean(
      flow?.fileHash &&
      stage !== 'preparing' &&
      (isOwner || flow.approverId === actor || (flow.publisherId === actor && canPublish)),
    ),
  };
}

export function isRevisionCurrent(flow, revision) {
  return Number.isSafeInteger(revision) && revision === (flow?.revision ?? 0);
}

// A revision is a state transition, never a comment. Concurrent reviewers use the same revision.
export function recipientsFor(action, stage, roster) {
  switch (action) {
    case 'review':
      return roster.reviewerIds;
    case 'control':
      return roster.controllerIds;
    case 'participants':
      return stage === 'review' ? roster.reviewerIds : roster.controllerIds;
    case 'submit':
      return [roster.approverId];
    case 'approve':
      return [roster.publisherId];
    case 'publish':
      return [];
    default:
      throw new Error('Unknown QDMS action');
  }
}

export const eventTypes = Object.freeze({
  review: 'review.start',
  control: 'control.start',
  participants: 'participants.update',
  submit: 'approval.start',
  approve: 'approval.approved',
  publish: 'publication.completed',
});
