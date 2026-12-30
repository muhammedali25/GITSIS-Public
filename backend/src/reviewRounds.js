// A response is about a revision of the whole document. No item decision is stored.
import { randomUUID } from 'node:crypto';
import { bad } from './chainCommon.js';
import { diffReviewContent } from './reviewContent.js';
import { roundComplete } from './documentReviewHandoff.js';

export const rosterFor = (flow) =>
  flow?.stage === 'review' ? flow.reviewerIds : flow?.stage === 'control' ? flow.controllerIds : [];

export function reviewStatus(flow, content, members) {
  const state = flow?.localReview;
  const roster = rosterFor(flow);
  const done = state?.done || {};
  const hash = content?.hash;
  // Old completed responses without evidence must not silently certify today's content.
  const staleIds = roster.filter(
    (id) => Object.hasOwn(done, id) && (!roundComplete([id], hash, done, 0) || (members && !members.has(id))),
  );
  const finished = !staleIds.length && roundComplete(roster, hash, done, 0);
  const needsReviewReturn = Boolean(flow?.stage === 'control' && hash && state?.reviewedHash !== hash);
  const shared = !!hash && state?.sharedHash === hash;
  const invalidCopy = Boolean(['approval', 'approved'].includes(flow?.stage) && hash && state?.submittedHash !== hash);
  const closed = Boolean(flow?.deadlineAt && !(new Date(flow.deadlineAt).getTime() > Date.now()));
  return { roster, staleIds, finished, needsReviewReturn, shared, closed, invalidCopy };
}

export function parseReviewDeadline(value, previous = null) {
  if (!value && !previous) return null;
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !(Date.parse(value) > Math.max(Date.now(), previous ? new Date(previous).getTime() : 0))
  )
    throw bad('Geçerli ve ileri bir son tarih seçin.', 400, 'REVIEW_DEADLINE');
  return new Date(value);
}

// A comparison copy survives as long as a response or a last look refers to it.
function keepStart(state) {
  if (!state.start?.hash) return;
  state.reads ??= {};
  state.reads[state.start.hash] ??= state.start;
  pruneReads(state);
}

export function startRound(state, content) {
  // Keep the prior copy on a justified return. Participants need to see
  // what changed before the return, not just edits made after the restart.
  state.previous = state.start && state.start.hash !== content.hash ? state.start : null;
  state.round++;
  state.done = {};
  keepStart(state);
  state.start = content;
  state.sharedHash = null;
}

// The owner corrected the text before anyone looked at this round again.
// The round and its people stay, only the comparison base moves.
export function rebaseRound(state, content) {
  keepStart(state);
  state.previous = state.start;
  state.start = content;
  state.sharedHash = null;
}

// The content each person last responded to, across rounds and stages.
export function rememberSeen(state, actor, content, action, at) {
  state.last ??= {};
  state.last[actor] = { hash: content.hash, at, action };
  if (content.hash !== state.start?.hash) {
    state.reads ??= {};
    state.reads[content.hash] ??= content;
  }
  pruneReads(state);
}

// Share one copy per distinct revision. Old evidence remains in the audit trail
// by hash while only the current participants' comparison copies are retained.
export function rememberRead(state, actor, content, answer, time) {
  state.done[actor] = { answer, at: time, contentHash: content.hash };
  if (content.hash !== state.start?.hash) {
    state.reads ??= {};
    state.reads[content.hash] = content;
  }
  pruneReads(state);
}

export function pruneReads(state) {
  const needed = new Set([
    ...Object.values(state.done || {}).map((d) => d.contentHash),
    ...Object.values(state.last || {}).map((seen) => seen.hash),
  ]);
  for (const hash of Object.keys(state.reads || {})) if (!needed.has(hash)) delete state.reads[hash];
}

function previousCopy(state, actor) {
  const hash = state.done?.[actor]?.contentHash;
  return state.reads?.[hash] || state.start || null;
}

export function reviewChanges(state, actor, current, status) {
  if (!current || !state) return [];
  if (status.staleIds.includes(actor)) {
    const seen = previousCopy(state, actor);
    if (seen && state.done[actor].contentHash === seen.hash) return diffReviewContent(seen, current);
    // A pre-upgrade response with no copy cannot be compared.
    return [{ id: 'document', code: 'DOC', before: '', after: '', kind: 'changed' }];
  }
  // Someone who has looked before sees only what changed since that look.
  const seen = state.last?.[actor];
  const copy =
    seen && (state.reads?.[seen.hash] || [state.start, state.previous].find((prior) => prior?.hash === seen.hash));
  if (copy) return copy.hash === current.hash ? [] : diffReviewContent(copy, current);
  // A document may have gone A -> B -> A. Someone who saw B still needs to
  // review it even though a start-to-current comparison would be empty.
  const from = [state.previous, state.start, ...status.staleIds.map((id) => previousCopy(state, id))];
  const changes = new Map();
  for (const prior of new Set(from)) {
    if (!prior || prior.hash === current.hash) continue;
    for (const d of diffReviewContent(prior, current)) if (!changes.has(d.id)) changes.set(d.id, d);
  }
  return [...changes.values()];
}

export function captureCommentSource(state, commentId, nodeId, content) {
  if (!nodeId || !content) return;
  const row = content.rows.find((item) => item.id === nodeId);
  if (row) {
    state.noteSources ??= {};
    state.noteSources[commentId] = row;
  }
}

export function changeForNote(state, note, current, index) {
  if (!current || !note.nodeId) return null;
  const resolved = state.noteChanges?.[note.id];
  if (resolved) return resolved;
  if (note.resolvedAt) return null;
  const prior =
    state.noteSources?.[note.id] ||
    (index ? index.start.get(note.nodeId) : state.start?.rows.find((row) => row.id === note.nodeId));
  if (!prior) return null;
  const row = index ? index.live.get(note.nodeId) : current.rows.find((r) => r.id === note.nodeId);
  if (row?.hash === prior.hash) return null;
  return {
    id: prior.id,
    code: prior.code,
    before: prior.text,
    after: row?.text || '',
    kind: row ? 'changed' : 'removed',
  };
}

// Persist these identifiers in the same transaction as the local operation.
// This journal has no sender. Draft keystrokes, passwords and authentication
// data are intentionally excluded. An eventual adapter can use eventId to deduplicate.
const reviewEvents = Object.freeze({
  participants: 'participants.update',
  review: 'review.start',
  control: 'control.start',
  submit: 'approval.start',
  approve: 'approval.approved',
  publish: 'publication.completed',
  revise: 'version.opened',
  extend: 'round.extended',
  requestTime: 'round.extension.requested',
  acceptTime: 'round.extension.accepted',
  declineTime: 'round.extension.declined',
  reportFix: 'comment.verification.requested',
  rejectFix: 'comment.verification.rejected',
  delegateCheck: 'comment.verification.assigned',
  return: 'stage.returned',
  resubmit: 'document.resubmitted',
  withdraw: 'stage.withdrawn',
  shareChanges: 'document.changed',
  recheck: 'changes.reviewed',
  finish: 'review.response',
  comment: 'comment.created',
  editComment: 'comment.edited',
  resolve: 'comment.resolved',
  reopen: 'comment.reopened',
});

export function identifyReviewEvent(state, update, stage, content, action, details) {
  return {
    eventId: randomUUID(),
    eventType: action === 'comment' && details.parentId ? 'comment.replied' : reviewEvents[action],
    sequence: state.history.length + 1,
    nextStage: update.stage || stage,
    contentHash: content?.hash || null,
  };
}
