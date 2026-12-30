// Only official local review threads use verification. General discussions keep their own rules.
import { assertUuid, bad, optString } from './chainCommon.js';
import { permits } from './permissions.js';
import { rosterFor } from './reviewRounds.js';

export const feedbackActions = ['reportFix', 'rejectFix', 'delegateCheck', 'resolve', 'reopen'];
export const timeActions = ['requestTime', 'acceptTime', 'declineTime'];
const conflict = () => bad('Süreç değişti. Lütfen yenileyin.', 409, 'QDMS_REVISION_CONFLICT');
const forbidden = () => bad('Bu işlem için yetkiniz yok.', 403, 'QDMS_FORBIDDEN');
const rationale = (value) => {
  const reason = optString(value, 'Gerekçe', 1000);
  if (!reason) throw bad('Gerekçe girin.', 400, 'REVIEW_NOTE_REQUIRED');
  return reason;
};

export function rosterCoordinator({ flow, actor, user, members }) {
  return Boolean(
    flow?.localReview &&
    ['review', 'control'].includes(flow.stage) &&
    members.has(actor) &&
    ['quality_assurance_lead', 'yonetici'].includes(user.roleKey) &&
    permits(user.permissions, 'manage_reviews'),
  );
}

export function checkFor(ctx, thread, contentHash) {
  const { flow, owner, actor, members } = ctx;
  const roster = rosterFor(flow);
  const active = roster.length > 0 && members.has(actor);
  if (thread.legacy) return { canResolve: active && actor === owner && !thread.resolvedAt };
  const verification = flow.localReview.checks?.[thread.id];
  const assigneeId = verification?.assigneeId ?? thread.userId;
  const valid = assigneeId !== owner && roster.includes(assigneeId) && members.has(assigneeId);
  const mine = active && valid && actor === assigneeId;
  const open = !thread.resolvedAt;
  const current = verification?.hash === contentHash;
  const waiting = verification?.status === 'waiting' && current;
  const status = !open ? 'resolved' : waiting ? 'waiting' : verification?.status === 'rejected' ? 'rejected' : 'open';
  return {
    status,
    assigneeId,
    displaced: !valid && open,
    reason: current || status === 'rejected' ? verification?.reason : undefined,
    canReport: active && open && actor === owner && !waiting,
    canReject: mine && open && waiting,
    canResolve: mine && open && (waiting || !verification?.status || verification.status === 'reopened'),
    canReopen: mine && !open && (verification?.decisionRound ?? thread.round) === flow.localReview.round,
    locked: !!verification?.status,
    candidates:
      open && active && !valid && (actor === owner || rosterCoordinator(ctx))
        ? roster.filter((id) => id !== actor && id !== owner && members.has(id))
        : [],
  };
}

export function recordCheck(ctx, thread, contentHash, body, action) {
  const { flow, actor } = ctx;
  const check = checkFor(ctx, thread, contentHash);
  const allowed = {
    reportFix: check.canReport,
    rejectFix: check.canReject,
    delegateCheck: check.candidates?.length,
    resolve: check.canResolve,
    reopen: check.canReopen,
  };
  if (!allowed[action]) throw forbidden();
  if (body.replies != null && body.replies !== thread.replies.length) throw conflict();
  if (thread.legacy) return {};
  const state = flow.localReview;
  state.checks ??= {};
  const previous = state.checks[thread.id];
  if (action === 'delegateCheck') {
    const to = assertUuid(body.assigneeId);
    if (!check.candidates.includes(to) || actor === to) throw forbidden();
    const note = rationale(body.note);
    state.checks[thread.id] = { ...previous, assigneeId: to };
    return { previousAssigneeId: check.assigneeId, assigneeId: to, note };
  }
  const assigneeId = check.assigneeId;
  if (action === 'resolve' || action === 'reopen') {
    state.checks[thread.id] = {
      assigneeId,
      decisionRound: state.round,
      status: action === 'reopen' ? 'reopened' : 'resolved',
      hash: contentHash,
    };
    return { assigneeId };
  }
  const reply = action === 'reportFix' && !body.note?.trim?.() && thread.replies.findLast((r) => r.userId === actor);
  const note = rationale(reply ? reply.body.slice(0, 1000).replace(/[\uD800-\uDBFF]$/, '') : body.note);
  state.checks[thread.id] = {
    assigneeId,
    status: action === 'reportFix' ? 'waiting' : 'rejected',
    hash: contentHash,
    reason: note,
  };
  return { assigneeId, note, ...(reply && { noteFrom: 'reply' }) };
}

// A portal day is inclusive. Convert it to an exclusive instant; never
// silently interpret a missing time zone as the server's local time.
export function normalizeDeadline(body) {
  if (body.deadlineDay == null) return body;
  const day = body.deadlineDay;
  const utc = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN;
  if (body.deadlineAt != null || !Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== day)
    throw bad('Son gün geçersiz.', 400, 'REVIEW_DEADLINE');
  return { ...body, deadlineAt: new Date(utc + 21 * 3600000).toISOString() };
}

// The review deadline is one shared instant. Türkiye uses a fixed UTC+03:00.
export function timeWindow(ctx) {
  const { flow, actor, owner, members } = ctx;
  if (!flow?.localReview || flow.stage !== 'review' || !flow.deadlineAt || flow.localReview.returned) return {};
  const roster = flow.reviewerIds;
  const shared = new Date(flow.deadlineAt).toISOString();
  const state = flow.localReview;
  const requests = state.timeRound === state.round ? state.timeRequests || [] : [];
  const available = Date.parse(shared) > Date.now();
  const mine = requests.find((r) => r.userId === actor);
  const current = (r) =>
    r.status === 'pending' && available && r.base === shared && roster.includes(r.userId) && members.has(r.userId);
  return {
    canRequest:
      available && !mine && actor !== owner && members.has(actor) && roster.includes(actor) && !state.done?.[actor],
    requests: requests
      .filter((r) => actor === owner || actor === r.userId)
      .map((r) => ({
        ...r,
        status: r.status === 'pending' && !current(r) ? 'expired' : r.status,
      })),
  };
}

export function changeTime(ctx, body, action, update) {
  const { flow, actor, owner } = ctx;
  const state = flow.localReview;
  const { canRequest, requests } = timeWindow(ctx);
  if (action === 'requestTime') {
    if (!canRequest) throw forbidden();
    if (state.timeRound !== state.round) {
      state.timeRequests = [];
      state.timeRound = state.round;
    }
    const base = new Date(flow.deadlineAt).toISOString();
    const entry = { userId: actor, base, requestedAt: new Date().toISOString(), status: 'pending' };
    state.timeRequests.push(entry);
    return { requesterId: actor, previousDeadline: base };
  }
  if (actor !== owner) throw forbidden();
  const id = assertUuid(body.requesterId);
  if (!requests?.some((r) => r.userId === id && r.status === 'pending')) throw conflict();
  const request = state.timeRequests.find((r) => r.userId === id);
  request.status = action === 'acceptTime' ? 'accepted' : 'declined';
  if (action === 'acceptTime') update.deadlineAt = new Date(Date.parse(request.base) + 2 * 86400000);
  return {
    requesterId: id,
    previousDeadline: request.base,
    deadlineAt: update.deadlineAt?.toISOString() ?? request.base,
  };
}
