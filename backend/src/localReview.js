import { freezeSubmission, verifySubmission } from './reviewSubmission.js';
import { queueChange } from './qdmsJournal.js';
import { notifyAppendixRevisionTx } from './documentAppendix.js';
import {
  feedbackActions,
  timeActions,
  checkFor,
  recordCheck,
  changeTime,
  timeWindow,
  rosterCoordinator,
  normalizeDeadline,
} from './reviewDecisions.js';
// Yerel işlem ve olay günlüğü aynı proje kilidi altında güncellenir.
// Çağıran yetkileri proje kilidi altında yeniden okur. Aynı kilit yorumlar için de alınır.
import { assertUuid, audit, bad, optString } from './chainCommon.js';
import { notify, notifyDocumentOwner } from './notifications.js';
import { diffReviewContent, emptyReviewContent } from './reviewContent.js';
import { waitingOn } from './documentMilestones.js';
import { reviewMilestone } from './documentReviewHandoff.js';
import { REVIEW_EVENT_TR } from './trLabels.js';
import {
  reviewStatus,
  startRound,
  rebaseRound,
  parseReviewDeadline,
  pruneReads,
  rememberRead,
  rememberSeen,
  reviewChanges,
  changeForNote,
  captureCommentSource,
  identifyReviewEvent,
} from './reviewRounds.js';
import { publishLocalVersion, captureQdmsSource, availableLabel } from './qdmsArtifact.js';
import { captureLocalReviewContent, publicationCover, readableWordPublications } from './wordPublication.js';
import { assertWordPublication } from './wordPublicationValidation.js';
import { summaryForVersion } from './coverSummary.js';
import { DOCUMENT_MANAGER_ROLES, pendingCount } from './documentRounds.js';
import { readOfficeArtifact } from './euroOfficeArtifact.js';
import { attribute, firstChild, openDocxParts, readDocxXml } from './docxSafePackage.js';
import { Prisma } from '@prisma/client';

const denied = () => bad('Bu adımda işlem yetkiniz yok.', 403, 'QDMS_FORBIDDEN');
const changed = () => bad('Süreç değişti. Lütfen yenileyin.', 409, 'QDMS_REVISION_CONFLICT');
const invalid = () => bad('Dokümanı okuyabilen proje üyelerini seçin.', 400, 'QDMS_PARTICIPANTS');
const pending = () => bad('Tüm katılımcıların görüşü ve açık yorumların çözümü bekleniyor.', 409, 'REVIEW_INCOMPLETE');
const required = (raw, max = 2000) => {
  const text = optString(raw, 'Açıklama', max);
  if (!text) throw bad('Açıklama girin.', 400, 'REVIEW_NOTE_REQUIRED');
  return text;
};
const unresolved = (notes) => notes.filter((note) => !note.resolvedAt).length;
const list = (ctx, ids, optional = false) => {
  if (!Array.isArray(ids) || (!optional && !ids.length) || ids.length > 200) throw invalid();
  const result = [...new Set(ids.map((id) => assertUuid(id)))];
  if (result.some((id) => id === ctx.owner || !ctx.members.has(id))) throw invalid();
  return result;
};

export function reviewRights(ctx, open = 0, status = reviewStatus(ctx.flow, null, ctx.members)) {
  const { actor, owner, flow, user, policy } = ctx;
  const state = flow?.localReview;
  const stage = flow?.stage || 'draft';
  const { roster: active, finished, closed, staleIds, shared, needsReviewReturn } = status;
  const editable = ['draft', 'review', 'control'].includes(stage);
  const manager = actor === owner;
  const done = state?.done || {};
  const round = stage === 'review' || stage === 'control';
  // Someone asked for a correction. Until the owner sends it again nobody else has a step to take.
  const waitingOwner = round && Boolean(state?.returned);
  const canRecheck =
    !manager &&
    !waitingOwner &&
    ctx.members.has(actor) &&
    !closed &&
    !needsReviewReturn &&
    shared &&
    staleIds.includes(actor);
  const canComment =
    !manager &&
    ctx.members.has(actor) &&
    active.includes(actor) &&
    !closed &&
    !needsReviewReturn &&
    (!Object.hasOwn(done, actor) || canRecheck);
  const approver = stage === 'approval' && flow.approverId === actor && !manager;
  const eligible = ctx.approvalMemberIds || ctx.members;
  const missingApprover = stage === 'approval' && (!eligible.has(flow.approverId) || flow.approverId === owner);
  const copyBlocked =
    status.invalidCopy ||
    policy.minApprovers !== 1 ||
    (stage === 'approved' && policy.requireSignature && !flow.signatureAt);
  const canApprove = approver && eligible.has(actor) && !copyBlocked;
  const publisher =
    stage === 'approved' &&
    user.roleKey === 'configuration_manager' &&
    user.canPublish &&
    !manager &&
    actor !== flow.approvedBy;
  return {
    canEdit: manager && editable,
    canManage: manager && editable,
    canManageRoster: (manager && editable) || rosterCoordinator(ctx),
    canRespond: manager && active.length > 0,
    canDecide: round && (manager || active.includes(actor) || rosterCoordinator(ctx)),
    canRequestTime: !!timeWindow(ctx).canRequest,
    canRevise: manager && stage === 'published' && !!state && !!flow.baselineId && !!flow.versionLabel,
    canReview: manager && stage === 'draft',
    canComment,
    canFinish: canComment && !canRecheck && !waitingOwner,
    canRecheck,
    canShareChanges:
      manager &&
      !waitingOwner &&
      !shared &&
      !needsReviewReturn &&
      !closed &&
      staleIds.some((id) => ctx.members.has(id)),
    canResubmit: manager && round && (waitingOwner || needsReviewReturn),
    canWithdraw: manager && (round || stage === 'approval'),
    canExtend: manager && active.length > 0,
    canControl: manager && stage === 'review' && finished && !open && !waitingOwner,
    canSubmit: manager && stage === 'control' && finished && !open && !needsReviewReturn && !waitingOwner,
    canReturn:
      (stage === 'control' && ((canComment && !waitingOwner) || (manager && needsReviewReturn))) ||
      approver ||
      (manager && missingApprover) ||
      (publisher && copyBlocked),
    needsControlReturn: Boolean(missingApprover || (['approved', 'approval'].includes(stage) && copyBlocked)),
    canApprove,
    canPublish: publisher && eligible.has(actor) && !copyBlocked,
    finished,
  };
}

const taskTitle = {
  review: 'Dokümanı gözden geçir',
  control: 'Dokümanı kontrol et',
  approval: 'Dokümanı onayla',
  approved: 'Dokümanı yayımla',
};

// İşlerim ve bildirimler aynı işlem yetkilerine bakar. Görev ayrıca saklanmaz.
export function localTaskFor(ctx, actor, status) {
  const { flow, members, pid, doc } = ctx;
  const user = members.get(actor);
  if (!user || !flow?.localReview || !Object.hasOwn(taskTitle, flow.stage)) return null;
  const rights = reviewRights({ ...ctx, user, actor }, 0, status);
  const { done, returned } = flow.localReview;
  // Süre dolunca işlem hakkı kapanır, bekleyen iş listede kalır. Süreyi yalnız sahip uzatır.
  const overdue =
    status.closed &&
    actor !== ctx.owner &&
    !returned &&
    !status.needsReviewReturn &&
    status.roster.includes(actor) &&
    (!Object.hasOwn(done || {}, actor) || status.staleIds.includes(actor));
  if (!overdue && !rights.canFinish && !rights.canRecheck && !rights.canApprove && !rights.canPublish) return null;
  return {
    projectId: pid,
    documentId: doc.id,
    code: doc.code,
    title: doc.title,
    localStage: flow.stage,
    dueAt: flow.deadlineAt,
    ...(overdue && { overdue: true, ownerName: nameOf(members.get(ctx.owner)) }),
    target: { page: 'document', projectId: pid, documentId: doc.id, localStage: flow.stage },
  };
}

const nameOf = (person) => person?.name || person?.username || null;

// Panelin sahip için açılacağı bölüm.
const ownerSection = {
  returned: 'resubmit',
  restart: 'resubmit',
  overdue: 'extend',
  share: 'shareChanges',
  comments: 'comments',
  control: 'roster',
  submit: 'roster',
};

/** Sahibin sıradaki tek adımı. Başkasının beklendiği durumda satır yoktur. `open`: çözülmemiş yorum sayısı. */
export function ownerTaskFor(ctx, status, open = 0) {
  const { flow, doc, pid, owner, members } = ctx;
  const state = flow?.localReview;
  if (!state || !['review', 'control'].includes(flow.stage) || !members.has(owner)) return null;
  const { returned, round } = state;
  let step = null;
  if (returned) step = 'returned';
  else if (status.needsReviewReturn) step = 'restart';
  else if (status.closed && !status.finished) step = 'overdue';
  else if (status.staleIds.length && !status.shared) step = 'share';
  else if (status.finished) step = open ? 'comments' : flow.stage === 'review' ? 'control' : 'submit';
  if (!step) return null;
  return {
    projectId: pid,
    documentId: doc.id,
    code: doc.code,
    title: doc.title,
    localStage: flow.stage,
    dueAt: flow.deadlineAt,
    ownerStep: step,
    ...(step === 'overdue' && { overdue: true }),
    // Eski onay turundaki düzeltme satırıyla aynı alanlar.
    ...(step === 'returned' && {
      roundId: 'local:' + round,
      roundNo: round,
      pendingChangeCount: 0,
      requests: [{ userId: returned.by, name: returned.name, comment: returned.note, decidedAt: returned.at }],
    }),
    target: {
      page: 'document',
      projectId: pid,
      documentId: doc.id,
      localStage: flow.stage,
      review: ownerSection[step],
    },
  };
}

/** Onaylanan kopyayı yayımlayabilecek kişiler. Onaydan önce onaylayan, atanmış onaylayandır. */
function publisherIds({ flow, members, owner, approvalMemberIds }) {
  const approver = flow?.stage === 'approved' ? flow.approvedBy : flow?.approverId;
  return [...members.values()]
    .filter(
      (m) =>
        m.roleKey === 'configuration_manager' &&
        m.canPublish &&
        m.id !== owner &&
        m.id !== approver &&
        (approvalMemberIds || members).has(m.id),
    )
    .map((m) => m.id);
}

export function localTaskRecipients(ctx, status) {
  const { flow, members } = ctx;
  const candidates =
    flow?.stage === 'approved' ? members.keys() : flow?.stage === 'approval' ? [flow.approverId] : status.roster;
  return new Set(
    [...candidates].filter((id) => {
      const row = localTaskFor(ctx, id, status);
      return row && !row.overdue;
    }),
  );
}

export const ownerNoticeKey = (docId, notice) => `local-owner:${docId}:${notice}`;

/** Sürecin bir adımını ilgili kişiye bildirir. Arayüz metni `notice` ve `params` ile kendi dilinde kurar. */
export async function notifyStep(
  tx,
  { pid, doc, flow, members, actor = null, user = null },
  { type, recipients, notice, title, body = '', params = {}, review },
) {
  const heading = doc.code + ' · ' + title;
  await notify(tx, {
    projectId: pid,
    type,
    recipients: recipients.filter((id) => members.has(id)),
    actorId: actor,
    actorName: nameOf(user),
    item: { clearanceLevel: flow.clearanceLevel, component: doc.component },
    title: heading,
    body,
    mailLine: heading,
    groupKey: ownerNoticeKey(doc.id, notice),
    target: {
      page: 'document',
      projectId: pid,
      documentId: doc.id,
      documentCode: doc.code,
      localStage: flow.stage,
      notice,
      params,
      ...(review && { review }),
    },
  });
}

async function syncLocalTasks(tx, ctx, previous, content, action, resubmitted) {
  const { pid, doc, flow, actor } = ctx;
  const current = localTaskRecipients(ctx, reviewStatus(flow, content, ctx.members));
  const prefix = 'local-task:' + doc.id + ':';
  const groupKey = prefix + flow.localReview.round + ':' + flow.stage;
  // Keep notification history, but retire unread work for replaced or completed assignments.
  await tx.notification.updateMany({
    where: {
      projectId: pid,
      readAt: null,
      groupKey: { startsWith: prefix },
      ...(current.size && { OR: [{ groupKey: { not: groupKey } }, { userId: { notIn: [...current] } }] }),
    },
    data: { readAt: new Date() },
  });
  const recipients = [...current].filter((id) => !previous.has(id));
  if (!recipients.length) return;
  let heading = taskTitle[flow.stage];
  let body = doc.title;
  if (action === 'shareChanges') {
    heading = 'Değişikliklere yeniden bakın';
    body = 'Son bakışınızdan sonra içerik değişti. Güncel farklara bakın.';
  } else if (resubmitted) {
    const { answered, note } = resubmitted;
    heading = 'Düzeltildi, yeniden bakmanız isteniyor';
    body = [
      answered && `${answered.name} düzeltme istemişti: “${answered.note.slice(0, 400)}”`,
      note && note.slice(0, 400),
      `${flow.localReview.round}. tur.`,
    ]
      .filter(Boolean)
      .join('\n');
  }
  const again = action === 'shareChanges' || Boolean(resubmitted);
  const title = doc.code + ' · ' + heading;
  await notify(tx, {
    projectId: pid,
    type: again ? 'approval_resubmitted' : 'local_document_task',
    recipients,
    actorId: actor,
    actorName: ctx.user.name || ctx.user.username,
    item: { clearanceLevel: flow.clearanceLevel, component: doc.component },
    title,
    body,
    mailLine: title,
    groupKey,
    target: {
      page: 'document',
      projectId: pid,
      documentId: doc.id,
      documentCode: doc.code,
      localStage: flow.stage,
      ...(again && { review: 'changes' }),
      ...(resubmitted && { notice: 'resubmitted', params: { round: flow.localReview.round } }),
    },
  });
}

// Sıranın sahibe veya sonuca geçtiği adımlar. Görevlilere giden bildirim syncLocalTasks içindedir.
async function notifyOutcome(tx, ctx, { action, before, withdrawnFrom, content }) {
  const { flow, owner, user, actor } = ctx;
  const name = nameOf(user);
  if (action === 'finish' || action === 'recheck') {
    if (before.finished || !reviewStatus(flow, content, ctx.members).finished) return;
    const count = unresolved(await notesFor(tx, ctx));
    const step = flow.stage === 'review' ? 'kontrole gönderin' : 'onaya gönderin';
    const { round } = flow.localReview;
    // Bir turun bu haberi listede bir kez durur. Yeniden bakılan turda eskisinin yerini yenisi alır.
    await tx.notification.deleteMany({
      where: {
        projectId: ctx.pid,
        userId: owner,
        groupKey: ownerNoticeKey(ctx.doc.id, 'roundDone'),
        OR: [{ readAt: null }, { target: { path: ['params', 'round'], equals: round } }],
      },
    });
    await notifyStep(tx, ctx, {
      type: 'document_turn',
      recipients: [owner],
      notice: 'roundDone',
      title: 'Herkes görüş verdi',
      body: count ? `${count} açık yorumu inceleyin. Düzeltmeleri kontrol için gönderin.` : `Dokümanı ${step}.`,
      params: { count, round },
      review: count ? 'comments' : 'roster',
    });
  } else if (action === 'return' && actor !== owner) {
    await notifyStep(tx, ctx, {
      type: 'approval_changes_requested',
      recipients: [owner],
      notice: 'returned',
      title: `${name} düzeltme istedi`,
      body: flow.localReview.returned.note,
      params: { name },
      review: 'resubmit',
    });
  } else if (action === 'approve') {
    await notifyStep(tx, ctx, {
      type: 'approval_completed',
      recipients: [owner],
      notice: 'approved',
      title: 'Doküman onaylandı',
      body: `${name} onayladı. Yayımlanınca yürürlüğe girer.`,
      params: { name },
    });
  } else if (action === 'publish') {
    const version = flow.versionLabel;
    await notifyStep(tx, ctx, {
      type: 'document_published',
      recipients: [owner, flow.approvedBy],
      notice: 'published',
      title: `Sürüm ${version} yayımlandı`,
      body: ctx.doc.title,
      params: { version },
    });
  } else if (action === 'withdraw') {
    await notifyStep(tx, ctx, {
      type: 'approval_withdrawn',
      recipients: withdrawnFrom,
      notice: 'withdrawn',
      title: `${name} dokümanı geri çekti`,
      body: flow.localReview.history.at(-1).note,
      params: { name },
    });
  }
}

async function legacyTopics(db, ctx) {
  const { pid, doc } = ctx;
  const nodes = await db.documentNode.findMany({
    where: { projectId: pid, documentId: doc.id },
    select: { id: true, requirementId: true, testCaseId: true },
  });
  const ref = new Map();
  const OR = [];
  for (const [entityType, key] of [
    ['documentNode', 'id'],
    ['requirement', 'requirementId'],
    ['testcase', 'testCaseId'],
  ]) {
    const ids = [];
    for (const node of nodes)
      if (node[key]) {
        ids.push(node[key]);
        ref.set(entityType + ':' + node[key], node.id);
      }
    if (ids.length) OR.push({ entityType, entityId: { in: ids } });
  }
  if (!OR.length) return [];
  const rows = await db.commentThread.findMany({
    where: { projectId: pid, OR, status: { in: ['open', 'reopened'] } },
    select: {
      id: true,
      entityId: true,
      entityType: true,
      createdByName: true,
      createdAt: true,
      comments: {
        where: { deletedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, authorId: true, authorName: true, body: true, createdAt: true },
      },
    },
  });
  return rows.map((t) => {
    const [first, ...replies] = t.comments.map(({ authorId, ...comment }) => ({ ...comment, userId: authorId }));
    return {
      id: t.id,
      legacy: true,
      commentId: first?.id,
      nodeId: ref.get(t.entityType + ':' + t.entityId),
      userId: first?.userId ?? null,
      authorName: t.createdByName,
      createdAt: t.createdAt,
      body: first?.body || '',
      replies,
    };
  });
}

/** Bu sürümün kök yorumları, yanıtlarıyla. Eski tartışmalar da bu listededir. */
export async function notesFor(db, ctx) {
  const notes = await db.documentReviewNote.findMany({
    where: { documentId: ctx.doc.id, round: { gte: ctx.flow?.localReview?.firstRound ?? 0 } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const byId = new Map(notes.filter((n) => !n.parentId).map((n) => [n.id, { ...n, replies: [] }]));
  for (const note of notes) if (note.parentId) byId.get(note.parentId)?.replies.push(note);
  return [...byId.values(), ...(await legacyTopics(db, ctx))];
}

export async function localView(db, ctx) {
  const { flow, actor, owner, members, policy, user } = ctx;
  const local = flow?.localReview;
  const manager = actor === owner;
  const reviewerIds = flow?.reviewerIds || [];
  const controllerIds = flow?.controllerIds || [];
  const participants = new Set([owner, ...reviewerIds, ...controllerIds, flow?.approverId, flow?.publisherId]);
  const visible =
    participants.has(actor) ||
    (['approved', 'published'].includes(flow?.stage) && user.roleKey === 'configuration_manager');
  // Geri çekilen taslakta yorumlar okunur kalır. Yeni sürüm taslağında henüz tur yoktur.
  const started = flow && (flow.stage !== 'draft' || (local?.round > 0 && local.round >= (local.firstRound ?? 1)));
  const comments = visible && started ? await notesFor(db, ctx) : [];
  const open = unresolved(comments);
  if (!flow && !ctx.rights.canManage)
    return { managed: false, enabled: false, legacy: true, rights: {}, stage: 'inactive' };
  const cover = visible ? await publicationCover(db, ctx.doc) : null;
  const content = visible ? await captureLocalReviewContent(db, ctx, cover) : null;
  const status = reviewStatus(flow, content, members);
  const rights = reviewRights(ctx, open, status);
  const reviewSummary =
    rights.canReview && members.has(actor) && !ctx.doc.euroOfficeHash && summaryForVersion(cover, ctx.doc.versionLabel);
  const blockers = visible && (manager || rights.canApprove || rights.canPublish) ? (await ctx.blockers?.()) || [] : [];
  if (visible && status.needsReviewReturn) blockers.push('REVIEW_RETURN_REQUIRED');
  if (visible && rights.needsControlReturn) blockers.push('CONTROL_RETURN_REQUIRED');
  if (
    visible &&
    ctx.approvalMemberIds &&
    !ctx.approvalMemberIds.has(actor) &&
    ((manager && flow?.stage === 'control') || (flow?.stage === 'approved' && user.roleKey === 'configuration_manager'))
  )
    blockers.push('HIDDEN_CONTENT');
  if (visible && status.closed && !status.finished) blockers.push('REVIEW_EXPIRED');
  // Yayımlayabilecek kişilerin adı onaydan önce de yazılır. Adları sahip, katılımcılar, yayımlayabilecek kişi
  // ve yönetici rolleri görür. Alan yoksa ekran rol adını yazar, boş dizi "kimse yok" demektir.
  const mayPublish = publisherIds(ctx);
  let showPublishers =
    ['review', 'control', 'approval', 'approved'].includes(flow?.stage) &&
    !rights.needsControlReturn &&
    (participants.has(actor) || rights.canPublish || DOCUMENT_MANAGER_ROLES.includes(user.roleKey));
  // Süreçte olmayan yöneticinin yanıtında içerik yoktur. İade bekleyen kopyada ona da ad verilmez.
  if (showPublishers && !visible) {
    const copy = await captureLocalReviewContent(db, ctx, await publicationCover(db, ctx.doc));
    showPublishers = !reviewRights(ctx, open, reviewStatus(flow, copy, members)).needsControlReturn;
  }
  const done = {};
  if (visible)
    for (const [id, entry] of Object.entries(local?.done || {})) {
      done[id] = {
        at: entry.at,
        answer: entry.answer,
        ...(entry.verdict && { verdict: entry.verdict }),
        stale: status.staleIds.includes(id),
      };
    }
  const seen = visible ? local?.last?.[actor] : null;
  const rowMap = (copy) => new Map((copy?.rows || []).map((row) => [row.id, row]));
  const index = { live: rowMap(content), start: rowMap(local?.start) };
  // A removed or reclassified node may no longer be readable by the viewer.
  // Keep its change visible without replaying the old code or text.
  const safeChange = (change) =>
    index.live.has(change.id) && change.kind !== 'removed'
      ? change
      : { id: change.id, kind: 'removed', code: '', before: '', after: '' };
  const textReview = Boolean(
    visible &&
    flow &&
    ctx.doc.euroOfficeFormat !== 'xlsx' &&
    (ctx.doc.euroOfficeHash ||
      (
        await db.documentType.findUnique({
          where: { projectId_key: { projectId: ctx.pid, key: ctx.doc.typeKey } },
          select: { authoringPurpose: true },
        })
      )?.authoringPurpose === 'text'),
  );
  const cellSource = visible && flow && ctx.doc.euroOfficeFormat === 'xlsx' && ctx.doc.euroOfficeHash;
  for (const note of comments) {
    note.check = checkFor(ctx, note, content?.hash); // Never infer a decision from the owner role.
    const anchor = local?.textAnchors?.[note.id];
    if (textReview && anchor) {
      const { source, ...range } = anchor;
      note.textAnchor = { ...range, current: source === (ctx.doc.euroOfficeHash || content.hash) };
    }
    const cell = local?.cellAnchors?.[note.id];
    if (cellSource && cell) {
      note.cellAnchor = { sheet: cell.sheet, cell: cell.cell, current: cell.source === cellSource };
    }
    const suggestion = local?.suggestions?.[note.id];
    if (suggestion) {
      const { nodeId, text, hash } = suggestion;
      note.suggestion = { text, current: index.live.get(nodeId)?.hash === hash };
    }
    const change = changeForNote(local, note, content, index);
    if (change) note.change = safeChange(change);
  }
  const comparing = visible && local?.lastPublished && flow.stage !== 'published';
  return {
    local: true,
    managed: !!flow,
    enabled: false,
    ready: false,
    stage: flow?.stage || 'draft',
    milestone: visible
      ? reviewMilestone(flow?.stage || 'draft', status.finished && !status.needsReviewReturn, open)
      : null,
    revision: flow?.revision ?? 0,
    rights,
    visible,
    open,
    comments,
    ...(textReview && { textReview: true }),
    ...(cellSource && { cellSource }),
    timeRequests: visible ? (timeWindow(ctx).requests ?? []) : [],
    reviewerIds: visible || rights.canManageRoster ? reviewerIds : [],
    controllerIds: visible || rights.canManageRoster ? controllerIds : [],
    approverId: visible || rights.canManageRoster ? flow?.approverId : null,
    requiresSignature: policy.requireSignature,
    minApprovers: policy.minApprovers,
    round: local?.round || 0,
    done,
    blockers,
    contentHash: content?.hash ?? null,
    ...(reviewSummary && { reviewSummary }),
    changes: visible ? reviewChanges(local, actor, content, status).map(safeChange) : [],
    staleIds: visible ? status.staleIds : [],
    needsReviewReturn: visible && status.needsReviewReturn,
    returned: visible ? (local?.returned ?? null) : null,
    ...(seen && { sinceYou: { at: seen.at, action: seen.action } }),
    approvalSummary: visible
      ? {
          hash: flow?.sourceHash || null,
          versionLabel: flow?.versionLabel || ctx.doc.versionLabel,
          approvedAt: flow?.approvedAt || null,
          approverName: members.get(flow?.approvedBy || flow?.approverId)?.name || null,
          changes: comparing ? diffReviewContent(local.lastPublished, content).map(safeChange) : [],
        }
      : null,
    history: visible ? local?.history || [] : [],
    deadlineAt: flow?.deadlineAt,
    versionLabel: flow?.versionLabel,
    baselineId: visible ? flow?.baselineId : null,
    wordPublications: await readableWordPublications(db, ctx),
    ...(showPublishers && {
      publishers: mayPublish
        .map((id) => ({ id, name: members.get(id).name || members.get(id).username }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    }),
    members: [...members.values()]
      .filter((m) => rights.canManageRoster || (visible && participants.has(m.id)))
      .map((m) => ({
        id: m.id,
        name: m.name || m.username,
        selectable: m.id !== owner,
        canApprove: m.id !== owner && (ctx.approvalMemberIds || members).has(m.id),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
  };
}

const permission = {
  recheck: 'canRecheck',
  shareChanges: 'canShareChanges',
  extend: 'canExtend',
  revise: 'canRevise',
  review: 'canReview',
  participants: 'canManageRoster',
  comment: 'canComment',
  finish: 'canFinish',
  resolve: 'canDecide',
  reopen: 'canDecide',
  reportFix: 'canRespond',
  rejectFix: 'canDecide',
  delegateCheck: 'canDecide',
  requestTime: 'canRequestTime',
  acceptTime: 'canExtend',
  declineTime: 'canExtend',
  control: 'canControl',
  submit: 'canSubmit',
  approve: 'canApprove',
  publish: 'canPublish',
  return: 'canReturn',
  resubmit: 'canResubmit',
  withdraw: 'canWithdraw',
  editComment: 'canComment',
};

// The quote belongs to the review note, never to a DOCX editing session.
// Only validated plain text and offsets enter the private review state.
async function reviewCell(tx, { doc, pid }, body) {
  const a = body.cellAnchor;
  const invalidCell = () => bad('Geçerli bir hücre seçin.', 400, 'REVIEW_CELL_SELECTION');
  if (
    doc.euroOfficeFormat !== 'xlsx' ||
    !doc.euroOfficeHash ||
    !body.contentHash ||
    body.parentId != null ||
    body.nodeId != null ||
    body.textAnchor != null ||
    typeof a.sheet !== 'string' ||
    !a.sheet.trim() ||
    a.sheet.length > 31 ||
    /[\p{Cc}:\\/?*[\]]|^'|'$/u.test(a.sheet) ||
    typeof a.cell !== 'string' ||
    typeof a.source !== 'string'
  )
    throw invalidCell();
  const address = /^([A-Za-z]{1,3})([1-9]\d{0,6})$/.exec(a.cell);
  if (!address || (address[1].length === 3 && address[1].toUpperCase() > 'XFD') || +address[2] > 1048576)
    throw invalidCell();
  if (a.source !== doc.euroOfficeHash)
    throw bad('Hesap tablosu değişti. Hücreyi tekrar seçin.', 409, 'REVIEW_CONTENT_CHANGED');

  // A blank cell is a valid target. Only the workbook directory is needed to
  // verify that the named sheet exists and is visible in this exact revision.
  const pkg = openDocxParts(await readOfficeArtifact(tx, pid, doc));
  const workbook = readDocxXml(pkg.readSourceXml('xl/workbook.xml')).find((n) => n.name === 'foreign:workbook');
  const sheets = firstChild(workbook, 'foreign:sheets');
  const sheet = sheets?.children.find((n) => n.name === 'foreign:sheet' && attribute(n, 'name') === a.sheet);
  if (!sheet || (attribute(sheet, 'state') ?? 'visible') !== 'visible') throw invalidCell();
  return { sheet: a.sheet, cell: a.cell.toUpperCase(), source: doc.euroOfficeHash };
}

async function reviewAnchor(tx, ctx, body) {
  const a = body.textAnchor;
  if (a == null) return null;
  const invalidAnchor = () => bad('Geçerli bir metin seçin.', 400, 'REVIEW_TEXT_SELECTION');
  if (
    ctx.doc.euroOfficeFormat === 'xlsx' ||
    body.parentId ||
    body.nodeId ||
    !body.contentHash ||
    typeof a.quote !== 'string' ||
    !a.quote.trim() ||
    a.quote.length > 1000 ||
    Array.from(a.quote).some((ch) => ch.charCodeAt(0) < 32 && !'\t\n\r'.includes(ch))
  )
    throw invalidAnchor();
  const { doc, pid } = ctx;
  if (!doc.euroOfficeHash) {
    const type = await tx.documentType.findUnique({
      where: { projectId_key: { projectId: pid, key: doc.typeKey } },
      select: { authoringPurpose: true },
    });
    if (type?.authoringPurpose !== 'text') throw invalidAnchor();
  }
  if (a.source !== (doc.euroOfficeHash || body.contentHash))
    throw bad('Doküman değişti. Güncel dokümandan tekrar seçin.', 409, 'REVIEW_CONTENT_CHANGED');
  const result = { quote: a.quote, source: a.source };
  if (a.start != null || a.end != null) {
    if (
      !Number.isSafeInteger(a.start) ||
      !Number.isSafeInteger(a.end) ||
      a.start < 0 ||
      a.end <= a.start ||
      a.end > 100000000 ||
      a.end - a.start > 8192
    )
      throw invalidAnchor();
    result.start = a.start;
    result.end = a.end;
  }
  return result;
}

// Proposed text stays a comment. Only the owner changes the document.
async function reviewSuggestion(tx, { doc, pid }, body, content) {
  if (body.suggestion == null) return null;
  const invalidSuggestion = () =>
    bad('Yeni metin yalnız dokümandaki bir maddeye önerilebilir.', 400, 'REVIEW_SUGGESTION');
  const text = optString(body.suggestion, 'Yeni metin', 5000);
  if (!text || body.parentId || !body.nodeId || doc.euroOfficeHash) throw invalidSuggestion();
  const node = await tx.documentNode.findFirst({
    where: { id: assertUuid(body.nodeId), projectId: pid, documentId: doc.id },
    select: { id: true, kind: true },
  });
  const row = content.rows.find((entry) => entry.id === node?.id);
  if (!row || !['heading', 'text', 'clause', 'requirement'].includes(node.kind)) throw invalidSuggestion();
  return { nodeId: node.id, text, hash: row.hash };
}

// Yorumun yazarına ve yanıtlayanlara. Sahibin yanıt bildirimi notifyDocumentOwner içindedir.
async function notifyThread(tx, ctx, thread, { type, title, body, commentId, except = [] }) {
  const { pid, doc, actor, user, members, level } = ctx;
  const people = new Set([thread.userId, ...thread.replies.map((reply) => reply.userId)]);
  const heading = doc.code + ' · ' + title;
  await notify(tx, {
    projectId: pid,
    type,
    recipients: [...people].filter((id) => id !== actor && !except.includes(id) && members.has(id)),
    actorId: actor,
    actorName: nameOf(user),
    item: { clearanceLevel: level, component: doc.component },
    title: heading,
    body: body.slice(0, 300),
    mailLine: heading,
    target: {
      page: 'document',
      projectId: pid,
      documentId: doc.id,
      documentCode: doc.code,
      nodeId: thread.nodeId,
      ...(thread.legacy ? { threadId: thread.id } : { localStage: ctx.flow.stage, review: 'comments' }),
      commentId,
      notice: type === 'thread_reply' ? 'replied' : 'resolved',
      params: { name: nameOf(user) },
    },
  });
}

// The author may correct a note until someone answers it. The old text stays in the review history.
async function editNote(tx, ctx, body, state) {
  const id = assertUuid(body.commentId);
  const documentId = ctx.doc.id;
  const note = await tx.documentReviewNote.findFirst({
    where: { id, documentId, userId: ctx.actor, round: state.round },
  });
  if (!note) throw denied();
  const root = note.parentId
    ? await tx.documentReviewNote.findFirst({ where: { id: note.parentId, documentId } })
    : note;
  const later = await tx.documentReviewNote.count({
    where: { documentId, parentId: root?.id, id: { not: id }, createdAt: { gte: note.createdAt } },
  });
  if (!root || root.resolvedAt || later || state.checks?.[root.id]?.status) throw changed();
  await tx.documentReviewNote.update({ where: { id }, data: { body: required(body.body) } });
  return { commentId: id, parentId: note.parentId, nodeId: note.nodeId, previousBody: note.body };
}

async function addNote(tx, ctx, body, state, rights) {
  const { pid, actor, user, doc, flow } = ctx;
  const documentId = doc.id;
  const parentId = body.parentId ? assertUuid(body.parentId) : null;
  let nodeId = body.nodeId ? assertUuid(body.nodeId) : null;
  let root = null;
  if (parentId) {
    root = await tx.documentReviewNote.findFirst({ where: { id: parentId, documentId, parentId: null } });
    if (
      !root ||
      root.round < (state.firstRound ?? 0) ||
      root.resolvedAt ||
      (!rights.canRespond && root.round !== state.round)
    )
      throw changed();
    nodeId = root.nodeId;
  } else if (!rights.canComment) throw denied();
  if (nodeId && !parentId && !(await tx.documentNode.count({ where: { projectId: pid, documentId, id: nodeId } })))
    throw changed();
  const comment = await tx.documentReviewNote.create({
    data: {
      documentId,
      stage: flow.stage,
      round: state.round,
      parentId,
      nodeId,
      userId: actor,
      authorName: user.name || user.username,
      body: required(body.body),
    },
  });
  await notifyDocumentOwner(tx, {
    projectId: pid,
    document: doc,
    nodeId,
    comment,
    author: { id: actor, name: comment.authorName },
    item: { clearanceLevel: ctx.level, component: doc.component },
  });
  if (root) {
    const replies = await tx.documentReviewNote.findMany({
      where: { documentId, parentId },
      select: { userId: true },
    });
    await notifyThread(
      tx,
      ctx,
      { ...root, replies },
      {
        type: 'thread_reply',
        title: `${comment.authorName} yorumunuza yanıt verdi`,
        body: comment.body,
        commentId: comment.id,
        except: [ctx.owner],
      },
    );
  }
  return { commentId: comment.id, parentId, nodeId };
}

async function resolve(tx, ctx, body, reopen, notes) {
  const id = assertUuid(body.commentId);
  const thread = notes.find((c) => c.id === id && Boolean(c.legacy) === (body.legacy === true));
  let resolution = optString(body.note, 'Açıklama', 1000);
  // Yanıtı yazan kişi aynı metni yeniden yazmaz. Son yanıtı çözüm açıklaması olur.
  const answer = !resolution && !reopen && thread?.replies.findLast((reply) => reply.userId === ctx.actor);
  if (answer) resolution = answer.body.slice(0, 1000).replace(/[\uD800-\uDBFF]$/, '');
  resolution = required(resolution, 1000);
  const source = answer ? { noteFrom: 'reply' } : {};
  const at = new Date();
  const announce = () =>
    notifyThread(tx, ctx, thread, {
      type: 'thread_resolved',
      title: 'Yorumunuz çözüldü',
      body: resolution,
      commentId: thread.legacy ? thread.commentId : id,
    });
  if (body.legacy === true) {
    if (reopen) throw changed();
    const topic = thread;
    if (!topic || (body.replies != null && topic.replies.length !== body.replies)) throw changed();
    const result = await tx.commentThread.updateMany({
      where: { projectId: ctx.pid, id, status: { in: ['open', 'reopened'] } },
      data: { status: 'resolved', resolvedAt: at, resolvedBy: ctx.actor, lastActivityAt: at },
    });
    if (result.count !== 1) throw changed();
    await announce();
    return { commentId: id, legacy: true, nodeId: topic.nodeId, note: resolution, ...source };
  }
  if (
    body.replies != null &&
    body.replies !== (await tx.documentReviewNote.count({ where: { documentId: ctx.doc.id, parentId: id } }))
  )
    throw changed();
  const result = await tx.documentReviewNote.updateMany({
    where: {
      id,
      documentId: ctx.doc.id,
      parentId: null,
      round: { gte: ctx.flow.localReview.firstRound ?? 0 },
      resolvedAt: reopen ? { not: null } : null,
    },
    data: reopen
      ? { resolvedAt: null, resolvedBy: null, resolution: null }
      : { resolvedAt: at, resolvedBy: ctx.actor, resolution },
  });
  if (result.count !== 1 || !thread) throw changed();
  return { commentId: id, note: resolution, ...source };
}

// A project transaction encloses the roster, comment count, content fingerprint and decision.
export async function runLocalReview(tx, req, ctx, action, signature, assertApprovable) {
  const { flow, actor, doc, pid, policy, owner } = ctx;
  const body = normalizeDeadline({ ...req.body });
  if ((flow && !flow.localReview) || (!flow && !ctx.rights.canManage) || !Object.hasOwn(permission, action))
    throw denied();
  if (body.revision !== (flow?.revision ?? 0) || (body.round != null && body.round !== (flow?.localReview?.round ?? 0)))
    throw changed();
  const where = { documentId: doc.id };
  const state = flow?.localReview ?? { round: 0, done: {}, history: [] };
  const moving = ['control', 'submit', 'approve', 'publish'].includes(action);
  const feedback = feedbackActions.includes(action);
  const notes = moving || feedback ? await notesFor(tx, ctx) : [];
  const open = moving && notes.some((c) => !c.resolvedAt);
  const cover = await publicationCover(tx, doc);
  // Keep the authorized placement list local to this transition. It must
  // never be persisted in the review excerpts, audit trail or response.
  let reviewNodes;
  const content = await captureLocalReviewContent(
    tx,
    ctx,
    cover,
    action === 'review'
      ? (nodes) => {
          reviewNodes = nodes;
        }
      : undefined,
  );
  const status = reviewStatus(flow, content, ctx.members);
  const rights = reviewRights(ctx, open, status);
  // A configuration manager cannot discard an otherwise valid approval.
  // If the full evidence (e.g. a pinned test run) changed independently of
  // the review text, prove the mismatch again under the project lock.
  if (action === 'return' && flow?.stage === 'approved' && rights.canPublish) {
    try {
      const copy = await captureQdmsSource(tx, req, doc, flow.verificationEvidence, {
        fixedLabel: flow.versionLabel,
        localWord: { cover, flow },
      });
      rights.canReturn = copy.sourceHash !== flow.sourceHash || copy.versionLabel !== flow.versionLabel;
    } catch (error) {
      if (error?.code !== 'QDMS_SOURCE_CHANGED') throw error;
      rights.canReturn = true;
    }
  }
  if (action === 'comment' && status.closed) throw bad('Yorum süresi sona erdi.', 403, 'REVIEW_EXPIRED');
  if (!rights[permission[action]] && !(action === 'comment' && body.parentId && rights.canRespond)) {
    if (
      status.invalidCopy &&
      ((action === 'approve' && actor === flow.approverId) ||
        (action === 'publish' && ctx.user.roleKey === 'configuration_manager'))
    )
      throw bad('Onay kopyası doğrulanamadı. Kontrole iade edin.', 409, 'QDMS_SOURCE_CHANGED');
    if (actor === owner && action === 'submit' && status.needsReviewReturn)
      throw bad('Değişen kapsamı yeniden gözden geçirmeye gönderin.', 409, 'REVIEW_RETURN_REQUIRED');
    if (
      actor === owner &&
      ((action === 'control' && flow?.stage === 'review') || (action === 'submit' && flow?.stage === 'control'))
    )
      throw pending();
    throw denied();
  }
  if (open) throw pending();
  // Both the workflow revision and the content shown to the actor must still match.
  if (
    (body.contentHash != null ||
      moving ||
      feedback ||
      ['review', 'finish', 'shareChanges', 'recheck', 'resubmit'].includes(action)) &&
    body.contentHash !== content.hash
  )
    throw bad('İçerik değişti. Güncel dokümanı inceleyin.', 409, 'REVIEW_CONTENT_CHANGED');
  if (moving || ['review', 'shareChanges', 'resubmit'].includes(action)) await ctx.guardTransition?.(action);
  const taskChange = !feedback && !['comment', 'editComment', 'requestTime', 'declineTime'].includes(action);
  const previous = taskChange ? localTaskRecipients(ctx, status) : null;
  // Süresi dolduğu veya görüşünü verdiği için görevi kalmayan kişi de geri çekildiğini öğrenir.
  const withdrawnFrom =
    action === 'withdraw' ? [...new Set([...status.roster, flow.stage === 'approval' && flow.approverId])] : [];
  const update = { clearanceLevel: ctx.level, localReview: state };
  const stage = flow?.stage || 'draft';
  let details = {};
  // Yalnız katılımcıların gördüğü geçmişe girer, genel denetim kaydına yazılmaz.
  let internal = null;
  let resubmitted = null;
  let submission;
  if (action === 'revise') {
    // Open an editable draft under the same project lock. Keep the published snapshot and approval proof immutable.
    const previous = await tx.projectSnapshot.findFirst({
      where: {
        id: flow.baselineId,
        projectId: pid,
        scope: 'document',
        documentId: doc.id,
        isBaseline: true,
        documentVersionLabel: flow.versionLabel,
      },
      select: { id: true },
    });
    if (!previous || flow.versionLabel !== doc.versionLabel || !flow.publishedAt) throw changed();
    const next = await availableLabel(tx, pid, doc, true);
    details = {
      previousVersion: flow.versionLabel,
      versionLabel: next,
      baselineId: previous.id,
      approvedBy: flow.approvedBy,
      publisherId: flow.publisherId,
      publishedAt: flow.publishedAt.toISOString(),
    };
    state.lastPublished ??= content;
    state.firstRound = state.round + 1;
    delete state.checks;
    delete state.timeRequests;
    delete state.timeRound;
    state.done = {};
    for (const key of [
      'reads',
      'start',
      'previous',
      'noteSources',
      'noteChanges',
      'reviewedHash',
      'sharedHash',
      'submittedHash',
      'returned',
      'last',
      'reminded',
    ])
      delete state[key];
    Object.assign(update, {
      stage: 'draft',
      deadlineAt: null,
      publisherId: null,
      sourceHash: null,
      versionLabel: null,
      verificationEvidence: Prisma.DbNull,
      approvedBy: null,
      approvedAt: null,
      signatureAt: null,
      baselineId: null,
      destination: null,
      storagePath: null,
      publishedAt: null,
    });
  } else if (action === 'participants' || action === 'review') {
    if (!flow && (await pendingCount(tx, doc.id)))
      throw bad('Bekleyen değişiklikleri sonuçlandırın.', 409, 'PENDING_CHANGES');
    const reviewerIds = stage === 'control' ? flow.reviewerIds : list(ctx, body.reviewerIds);
    const controllerIds = list(ctx, body.controllerIds ?? [], stage !== 'control');
    const approverId = body.approverId ? list(ctx, [body.approverId])[0] : null;
    if (approverId && !ctx.approvalMemberIds.has(approverId)) throw invalid();
    Object.assign(update, { reviewerIds, controllerIds, approverId });
    details = { reviewerIds, controllerIds, approverId };
    if (action === 'participants' && flow)
      internal = {
        previousParticipants: {
          reviewerIds: flow.reviewerIds,
          controllerIds: flow.controllerIds,
          approverId: flow.approverId,
        },
      };
    if (action === 'review') {
      const empty = emptyReviewContent(content) || Boolean(ctx.emptyWord);
      if (empty && body.confirmEmpty !== true) throw bad('Dokümanda yazı yok.', 409, 'DOCUMENT_EMPTY');
      if (empty) details.empty = true;
      // The cover becomes read-only after this transition. Report omissions
      // while the owner can still correct them in the draft.
      if (cover && !doc.euroOfficeHash) assertWordPublication(doc, cover, { nodes: reviewNodes });
      const note = optString(body.note, 'Gönderim notu', 2000);
      if (note) internal = { note };
      update.stage = 'review';
      // İlk gönderim bir kez yazılır. Geri çekme ve yeni sürüm bu tarihi değiştirmez.
      if (!flow?.submittedAt) update.submittedAt = new Date();
      startRound(state, content);
      update.deadlineAt = parseReviewDeadline(body.deadlineAt);
      details.deadlineAt = update.deadlineAt?.toISOString() ?? null;
    } else {
      const current = stage === 'control' ? controllerIds : reviewerIds;
      if (actor !== owner) {
        if (!rosterCoordinator(ctx) || !status.roster.length) throw denied();
        // A coordinator must not assign themselves to a new decision or view their own additions.
        if (
          (!flow.reviewerIds.includes(actor) && reviewerIds.includes(actor)) ||
          (!flow.controllerIds.includes(actor) && controllerIds.includes(actor)) ||
          (approverId === actor && flow.approverId !== actor)
        )
          throw denied();
        details.note = required(body.note, 1000);
      }
      if (
        status.roster.length &&
        (flow.reviewerIds.some((id) => !reviewerIds.includes(id)) ||
          flow.controllerIds.some((id) => !controllerIds.includes(id)) ||
          (flow.approverId && flow.approverId !== approverId))
      )
        details.note = required(body.note, 1000);
      state.done = Object.fromEntries(Object.entries(state.done).filter(([id]) => current.includes(id)));
      pruneReads(state);
    }
  } else if (timeActions.includes(action)) {
    details = changeTime(ctx, body, action, update);
    const request = action === 'requestTime';
    await notifyStep(tx, ctx, {
      type: 'local_document_task',
      recipients: [request ? owner : details.requesterId],
      notice: action,
      review: 'extend',
      title: REVIEW_EVENT_TR[action],
      body: doc.title,
    });
  } else if (action === 'extend') {
    update.deadlineAt = parseReviewDeadline(body.deadlineAt, flow.deadlineAt || new Date());
    details = { deadlineAt: update.deadlineAt.toISOString(), previousDeadline: flow.deadlineAt?.toISOString() ?? null };
    if (body.note != null) internal = { note: required(body.note, 1000) };
  } else if (action === 'shareChanges') {
    const recipients = status.staleIds.filter((id) => ctx.members.has(id));
    state.sharedHash = content.hash;
    details = {
      recipients,
      previousHashes: [...new Set(recipients.map((id) => state.done[id].contentHash).filter(Boolean))],
      changes: reviewChanges(state, actor, content, status).map(({ id, kind }) => ({ id, kind })),
    };
  } else if (action === 'editComment') {
    const { previousBody, ...edited } = await editNote(tx, ctx, body, state);
    details = edited;
    internal = { previousBody };
  } else if (action === 'comment') {
    if (body.itemId != null && !body.parentId) {
      const item = assertUuid(body.itemId);
      const matches = await tx.documentNode.findMany({
        where: {
          documentId: doc.id,
          projectId: pid,
          ...(body.nodeId && { id: assertUuid(body.nodeId) }),
          OR: [{ id: item }, { requirementId: item }, { testCaseId: item }],
        },
        select: { id: true },
        take: 2,
      });
      if (matches.length !== 1) throw bad('Yorum için tek bir belge satırı seçin.', 409, 'REVIEW_TARGET_AMBIGUOUS');
      body.nodeId = matches[0].id;
    }
    const cell = body.cellAnchor != null && (await reviewCell(tx, ctx, body));
    const anchor = await reviewAnchor(tx, ctx, body);
    const suggestion = await reviewSuggestion(tx, ctx, body, content);
    details = await addNote(tx, ctx, body, state, rights);
    if (suggestion) {
      state.suggestions ??= {};
      state.suggestions[details.commentId] = suggestion;
    }
    if (anchor) {
      state.textAnchors ??= {};
      state.textAnchors[details.commentId] = anchor;
    }
    if (cell) {
      state.cellAnchors ??= {};
      state.cellAnchors[details.commentId] = cell;
    }
    if (!details.parentId) captureCommentSource(state, details.commentId, details.nodeId, content);
  } else if (action === 'finish' || action === 'recheck') {
    const verdict = body.verdict ?? null;
    if (verdict !== null && !['ok', 'changes'].includes(verdict)) throw bad('Geçersiz görüş.', 400, 'INVALID_FIELD');
    const opinion = optString(body.note, 'Yorum', 2000);
    const responseNote = opinion && (await addNote(tx, ctx, { body: opinion }, state, rights));
    const mine = { ...where, round: state.round, userId: actor };
    const count = await tx.documentReviewNote.count({ where: mine });
    const answer = count ? 'commented' : 'none';
    if (action === 'finish' && body.answer !== answer) throw changed();
    // Bu bir oy değildir. Düzeltme isteyen, neyin düzeltileceğini açık bir yorumla söyler.
    if (
      verdict === 'changes' &&
      !(await tx.documentReviewNote.count({ where: { ...mine, parentId: null, resolvedAt: null } }))
    )
      throw bad('Neyin düzeltilmesi gerektiğini yazın.', 400, 'REVIEW_NOTE_REQUIRED');
    const at = new Date().toISOString();
    rememberRead(state, actor, content, answer, at);
    rememberSeen(state, actor, content, action, at);
    if (verdict) state.done[actor].verdict = verdict;
    details = { answer, ...(verdict && { verdict }), ...(responseNote && { commentId: responseNote.commentId }) };
  } else if (feedback) {
    const id = assertUuid(body.commentId);
    const note = notes.find((n) => n.id === id && !!n.legacy === (body.legacy === true));
    if (!note) throw changed();
    const result = recordCheck(ctx, note, content.hash, body, action);
    details = { commentId: id, nodeId: note.nodeId, ...result };
    if (action === 'resolve' || action === 'reopen') {
      Object.assign(details, await resolve(tx, ctx, body, action === 'reopen', notes));
      state.noteChanges ??= {};
      if (action === 'reopen') delete state.noteChanges[note.id];
      else state.noteChanges[note.id] = changeForNote(state, note, content);
    }
    if (!note.legacy) {
      const sendTo = ['reportFix', 'delegateCheck'].includes(action) ? details.assigneeId : owner;
      if (ctx.members.has(sendTo) && sendTo !== actor && (sendTo === owner || status.roster.includes(sendTo))) {
        const title = doc.code + ' · ' + REVIEW_EVENT_TR[action];
        await notify(tx, {
          projectId: pid,
          type: action === 'resolve' ? 'thread_resolved' : 'thread_reply',
          actorId: actor,
          actorName: nameOf(ctx.user),
          recipients: [sendTo],
          title,
          mailLine: title,
          body: doc.title,
          item: { clearanceLevel: ctx.level, component: doc.component },
          target: {
            page: 'document',
            notice: action === 'resolve' ? 'resolved' : action,
            ...(action === 'resolve' && { params: { verifiedByReviewer: true } }),
            projectId: pid,
            documentId: doc.id,
            documentCode: doc.code,
            localStage: stage,
            review: 'comments',
            commentId: id,
            nodeId: note.nodeId,
          },
        });
      }
    }
    if (details.noteFrom || !['resolve', 'reopen'].includes(action)) {
      internal = { note: details.note };
      delete details.note;
    }
  } else if (action === 'control') {
    update.controllerIds = list(ctx, body.controllerIds);
    update.stage = 'control';
    details = { controllerIds: update.controllerIds };
    state.reviewedHash = content.hash;
    startRound(state, content);
    update.deadlineAt = parseReviewDeadline(body.deadlineAt);
    details.deadlineAt = update.deadlineAt?.toISOString() ?? null;
  } else if (action === 'return') {
    const at = new Date().toISOString();
    details = { note: required(body.note, 1000), previousRound: state.round };
    update.stage = stage === 'control' ? 'review' : 'control';
    if (stage === 'approved') {
      details.previousDecision = {
        approvedAt: flow.approvedAt.toISOString(),
        approvedBy: flow.approvedBy,
        sourceHash: flow.sourceHash,
        versionLabel: flow.versionLabel,
      };
      Object.assign(update, { approvedAt: null, approvedBy: null, signatureAt: null });
    }
    // Düzeltme sahibinde bekler. Diğerleri ancak yeniden gönderilince görev alır.
    delete state.returned;
    if (actor !== owner) {
      state.returned = { by: actor, name: nameOf(ctx.user), note: details.note, at, from: stage };
      rememberSeen(state, actor, content, action, at);
    }
    startRound(state, content);
    delete state.submittedHash;
    if (update.stage === 'review') delete state.reviewedHash;
    Object.assign(update, {
      deadlineAt: null,
      sourceHash: null,
      verificationEvidence: Prisma.DbNull,
      versionLabel: null,
    });
  } else if (action === 'resubmit') {
    const note = optString(body.note, 'Not', 1000);
    if (note) internal = { note };
    const answered = state.returned;
    if (answered) details.answersTo = answered.by;
    resubmitted = { answered, note };
    delete state.returned;
    // Onay istenirken ya da onaydan sonra geri çevrildiyse metin değişmese de herkes yeniden bakar. Adım atlanmaz.
    const all = ['approval', 'approved'].includes(answered?.from);
    if (stage === 'control' && (all || state.reviewedHash !== content.hash)) {
      update.stage = 'review';
      startRound(state, content);
      delete state.reviewedHash;
    } else if (state.start?.hash !== content.hash) rebaseRound(state, content);
    update.deadlineAt = parseReviewDeadline(body.deadlineAt);
    details.deadlineAt = update.deadlineAt?.toISOString() ?? null;
  } else if (action === 'withdraw') {
    details = { note: required(body.note, 1000) };
    delete state.returned;
    update.deadlineAt = null;
    if (stage === 'approval') {
      // Kontrol yanıtları geçerli kalır. İçerik değişmediyse sahip hemen yeniden gönderebilir.
      update.stage = 'control';
      delete state.submittedHash;
      Object.assign(update, { sourceHash: null, verificationEvidence: Prisma.DbNull, versionLabel: null });
    } else {
      update.stage = 'draft';
      state.done = {};
      state.sharedHash = null;
      delete state.reviewedHash;
      pruneReads(state);
    }
  } else if (action === 'submit' || action === 'approve') {
    if (policy.minApprovers > 1) throw bad('Proje birden fazla onay gerektiriyor.', 409, 'APPROVER_MINIMUM');
    await assertApprovable();
    const approverId = list(ctx, [action === 'submit' ? body.approverId : flow.approverId])[0];
    if (!ctx.approvalMemberIds.has(approverId)) throw invalid();
    if (!ctx.approvalMemberIds.has(actor))
      throw bad('Dokümanın tüm bağlantılarını okuma izni gerekiyor.', 403, 'HIDDEN_CONTENT');
    const fixedLabel = action === 'submit' ? await availableLabel(tx, pid, doc, true) : flow.versionLabel;
    const source = await captureQdmsSource(tx, req, doc, flow.verificationEvidence, {
      fixedLabel,
      onCapture: (captured) => {
        if (action === 'submit') submission = captured;
      },
      localWord: { cover, flow: { ...flow, approverId }, members: action === 'submit' ? ctx.members : null },
    });
    if (action === 'submit') {
      state.submittedHash = content.hash;
      Object.assign(update, source, {
        stage: 'approval',
        approverId,
        deadlineAt: null,
        clearanceLevel: Math.max(ctx.level, source.clearanceLevel),
      });
      details = { approverId, sourceHash: source.sourceHash };
    } else {
      if (policy.requireSignature && !signature?.signedAt) throw denied();
      await verifySubmission(tx, flow);
      if (
        state.submittedHash !== content.hash ||
        flow.sourceHash !== source.sourceHash ||
        flow.versionLabel !== source.versionLabel
      )
        throw bad('Doküman değişti. Kontrole geri gönderin.', 409, 'QDMS_SOURCE_CHANGED');
      Object.assign(update, {
        stage: 'approved',
        approvedAt: new Date(),
        approvedBy: actor,
        signatureAt: signature?.signedAt ?? null,
      });
      rememberSeen(state, actor, content, action, update.approvedAt.toISOString());
      details = { sourceHash: source.sourceHash };
    }
  } else if (action === 'publish') {
    if ((policy.requireSignature && !flow.signatureAt) || policy.minApprovers > 1) throw denied();
    if (state.submittedHash !== content.hash) throw bad('Onaylanan içerik değişti.', 409, 'QDMS_SOURCE_CHANGED');
    const { baselineId, publishedAt, hasWord } = await publishLocalVersion(tx, req, doc, flow);
    if (hasWord) state.hasWordPublications = true;
    state.lastPublished = content;
    Object.assign(update, {
      stage: 'published',
      publisherId: actor,
      baselineId,
      destination: 'GITSIS',
      storagePath: 'baseline/' + baselineId,
      publishedAt,
    });
    details = { baselineId, versionLabel: flow.versionLabel };
  }
  const event = {
    ...identifyReviewEvent(state, update, stage, content, action, details),
    projectId: pid,
    documentId: doc.id,
    versionLabel: update.versionLabel || flow?.versionLabel || doc.versionLabel,
    action,
    actor,
    name: ctx.user.name || ctx.user.username,
    at: (update.publishedAt ?? new Date()).toISOString(),
    stage,
    round: state.round,
    ...details,
  };
  // The sender's optional text and comment text belong to the participants' history only.
  // Keep the ordinary audit event and the saved revision summary independent.
  state.history.push(internal ? { ...event, ...internal } : event);
  if (action === 'publish') await verifySubmission(tx, flow);
  if (action === 'submit') await freezeSubmission(tx, req, { ...flow, ...update }, submission, cover, event.eventId);
  if (state.approvalCopy && ['return', 'withdraw', 'revise'].includes(action)) {
    await tx.qdmsArtifact.deleteMany({ where: { documentId: doc.id, fileName: state.approvalCopy.fileName } });
    delete state.approvalCopy;
  }
  const increment = !!flow && !['comment', 'editComment', 'finish', 'recheck'].includes(action);
  const receipt = {
    eventId: event.eventId,
    sequence: event.sequence,
    stage: event.nextStage,
    round: state.round,
    revision: flow ? flow.revision + Number(increment) : 1,
  };
  if (ctx.command) {
    state.receipts ??= {};
    state.receipts[ctx.command.key] = { digest: ctx.command.digest, receipt };
  }
  queueChange(state, ctx.destination?.(pid, update.clearanceLevel), event.sequence);
  if (flow) {
    // Parallel submissions by different reviewers share the same roster revision.
    if (increment) update.revision = { increment: 1 };
    await tx.qdmsProcess.update({ where, data: update });
    if (action === 'revise') {
      const revised = await tx.document.update({ where: { id: doc.id }, data: { versionLabel: details.versionLabel } });
      await notifyAppendixRevisionTx(tx, pid, actor, doc, revised);
    }
  } else {
    await tx.qdmsProcess.create({ data: { ...where, projectId: pid, ...update } });
  }
  if (taskChange) {
    const moved = update.stage !== undefined && update.stage !== stage;
    if (moved) previous.clear();
    const next = { ...ctx, flow: { ...flow, ...update } };
    await syncLocalTasks(tx, next, previous, content, action, resubmitted);
    // Süreç ilerledi veya sahip işlem yaptı: sahibin eski adım bildirimleri kapanır.
    if (moved || actor === owner)
      await tx.notification.updateMany({
        where: {
          projectId: pid,
          userId: owner,
          readAt: null,
          groupKey: { in: ['roundDone', 'returned', 'overdue'].map((notice) => ownerNoticeKey(doc.id, notice)) },
        },
        data: { readAt: new Date() },
      });
    // Son tarih hatırlatması yalnız hâlâ görüşü beklenen kişide ve geçerli tarih için açık kalır.
    const waiting = moved || ['extend', 'acceptTime', 'resubmit'].includes(action) ? null : waitingOn(next.flow);
    const awaited = waiting?.on === 'participants' ? [...waiting.ids, owner] : [];
    await tx.notification.updateMany({
      where: {
        projectId: pid,
        readAt: null,
        groupKey: { in: ['soon', 'overdue'].map((notice) => ownerNoticeKey(doc.id, notice)) },
        userId: { notIn: awaited.filter(Boolean) },
      },
      data: { readAt: new Date() },
    });
    await notifyOutcome(tx, next, { action, before: status, withdrawnFrom, content });
  }
  await audit(tx, pid, {
    action: 'DOCUMENT_REVIEW_' + action.toUpperCase(),
    actor,
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    clearanceLevel: update.clearanceLevel,
    message: doc.code + ' · ' + (REVIEW_EVENT_TR[action] || 'Doküman süreci güncellendi'),
    newValue: JSON.stringify(event),
  });
  return receipt;
}
