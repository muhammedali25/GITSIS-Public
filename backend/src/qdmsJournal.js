import { createHash } from 'node:crypto';
import { permits } from './permissions.js';
import { mayReadProcess } from './documentHistory.js';
import { currentClearance, getScopeValue } from './access.js';

export const workflowEnabled = (grant) =>
  grant?.level === 1 &&
  grant.scope === 'content' &&
  grant.history === true &&
  grant.comments === true &&
  grant.workflow === true;

const digest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

// A delivery cursor is private to this pilot membership. Never replay an old
// backlog to a different recipient, even if the project is the same.
export const destinationId = (grant, url) => digest([grant.projectId, grant.membershipId, grant.userId, url]);

export function queueChange(state, destination, sequence) {
  if (!destination) return;
  if (!state.delivery || state.delivery.destination !== destination) state.delivery = { destination, next: sequence };
  state.delivery.last = sequence;
}

// Project only event identifiers. No saved copies, messages, signatures or
// participants' private history may cross the boundary via notifications.
export function publicEvent(docId, event, sequence) {
  const { eventId, eventType, nextStage, round, at } = event;
  return {
    eventId: eventId || digest([docId, sequence, at]),
    sequence,
    eventType: eventType || 'workflow.changed',
    stage: nextStage ?? null,
    round: round ?? null,
    at: at ?? null,
    ...(!event.legacy && event.commentId && { commentId: event.commentId }),
  };
}

export async function readWorkflow(db, cfg, perms, id, query = {}) {
  const reader = getScopeValue('readerId');
  if (
    !permits(perms, 'read') ||
    !workflowEnabled(cfg) ||
    !cfg.membershipId ||
    !cfg.userId ||
    (reader != null && reader !== cfg.userId) ||
    (currentClearance() != null && currentClearance() < cfg.level)
  )
    return { status: 403 };
  const { after = '0', limit = '25' } = query;
  if (
    Object.keys(query).some((k) => !['after', 'limit'].includes(k)) ||
    typeof after !== 'string' ||
    !/^(0|[1-9]\d{0,12})$/.test(after) ||
    typeof limit !== 'string' ||
    !/^([1-9]|[1-4]\d|50)$/.test(limit)
  )
    return { status: 400 };
  const projectId = cfg.projectId;
  const doc = await db.document.findFirst({
    where: { id, projectId, clearanceLevel: { lte: cfg.level } },
    select: { id: true, ownerId: true, projectId: true, clearanceLevel: true },
  });
  if (!doc || !(await mayReadProcess(db, doc, cfg, perms))) return { status: 404 };
  const { pilotProgress } = await import('./qdmsWorkflow.js');
  let current;
  try {
    current = await pilotProgress(db, cfg, id);
  } catch (error) {
    if ([403, 404].includes(error?.status)) return { status: 404 };
    if (error?.status === 409) return { status: 409 };
    throw error;
  }
  if (!current) return { status: 404 };
  const { flow, progress } = current;
  const {
    localReview: state,
    stage,
    revision,
    deadlineAt,
    reviewerIds,
    controllerIds,
    approverId,
    publisherId,
    approvedAt,
    publishedAt,
  } = flow;
  const summary = {
    stage,
    revision,
    deadlineAt,
    reviewerIds,
    controllerIds,
    approverId,
    publisherId,
    approvedAt,
    publishedAt,
  };
  const history = state.history ?? [];
  const offset = Number(after);
  if (offset > history.length) return { status: 409 };
  const items = history.slice(offset, offset + Number(limit)).map((e, i) => publicEvent(id, e, offset + i + 1));
  const next = offset + items.length;
  return {
    data: {
      documentId: id,
      ...summary,
      ...progress,
      round: state.round,
      returned: !!state.returned,
      sequence: history.length,
      items,
      nextAfter: next < history.length ? next : null,
    },
  };
}
