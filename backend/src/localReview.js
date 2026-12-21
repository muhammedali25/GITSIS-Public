import { notifyAppendixRevisionTx } from './documentAppendix.js';
// Belge düzeyinde yerel süreç. Ağ, kuyruk veya QDMS makbuzu yok.
// Çağıran yetkileri proje kilidi altında yeniden okur. Aynı kilit yorumlar için de alınır.
import { assertUuid, audit, bad, optString } from './chainCommon.js';
import { notify, notifyDocumentOwner } from './notifications.js';
import { diffReviewContent } from './reviewContent.js';
import {
  reviewStatus,
  startRound,
  parseReviewDeadline,
  pruneReads,
  rememberRead,
  reviewChanges,
  changeForNote,
  captureCommentSource,
  identifyReviewEvent,
} from './reviewRounds.js';
import { publishLocalVersion, captureQdmsSource, availableLabel } from './qdmsArtifact.js';
import { captureLocalReviewContent, publicationCover, readableWordPublications } from './wordPublication.js';
import { pendingCount } from './documentRounds.js';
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
  const canRecheck =
    !manager && ctx.members.has(actor) && !closed && !needsReviewReturn && shared && staleIds.includes(actor);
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
    canRevise: manager && stage === 'published' && !!state && !!flow.baselineId && !!flow.versionLabel,
    canReview: manager && stage === 'draft',
    canComment,
    canFinish: canComment && !canRecheck,
    canRecheck,
    canShareChanges: manager && !shared && !needsReviewReturn && !closed && staleIds.some((id) => ctx.members.has(id)),
    canExtend: manager && active.length > 0,
    canResolve: manager && active.length > 0,
    canControl: manager && stage === 'review' && finished && !open,
    canSubmit: manager && stage === 'control' && finished && !open && !needsReviewReturn,
    canReturn:
      (stage === 'control' && (canComment || (manager && needsReviewReturn))) ||
      approver ||
      (manager && missingApprover) ||
      (publisher && copyBlocked),
    needsControlReturn: Boolean(missingApprover || (['approved', 'approval'].includes(stage) && copyBlocked)),
    canApprove,
    canPublish: publisher && eligible.has(actor) && !copyBlocked,
    finished,
  };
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
        select: { authorName: true, body: true, createdAt: true },
      },
    },
  });
  return rows.map((t) => ({
    id: t.id,
    legacy: true,
    nodeId: ref.get(t.entityType + ':' + t.entityId),
    authorName: t.createdByName,
    createdAt: t.createdAt,
    body: t.comments[0]?.body || '',
    replies: t.comments.slice(1),
  }));
}

async function notesFor(db, ctx) {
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
  const comments = visible && flow && flow.stage !== 'draft' ? await notesFor(db, ctx) : [];
  const open = comments.filter((c) => !c.resolvedAt).length;
  if (!flow && !ctx.rights.canManage)
    return { managed: false, enabled: false, legacy: true, rights: {}, stage: 'inactive' };
  const content = visible ? await captureLocalReviewContent(db, ctx) : null;
  const status = reviewStatus(flow, content, members);
  const rights = reviewRights(ctx, open, status);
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
  const done = {};
  if (visible)
    for (const [id, entry] of Object.entries(local?.done || {})) {
      done[id] = { at: entry.at, answer: entry.answer, stale: status.staleIds.includes(id) };
    }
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
    const anchor = local?.textAnchors?.[note.id];
    if (textReview && anchor) {
      const { source, ...range } = anchor;
      note.textAnchor = { ...range, current: source === (ctx.doc.euroOfficeHash || content.hash) };
    }
    const cell = local?.cellAnchors?.[note.id];
    if (cellSource && cell) {
      note.cellAnchor = { sheet: cell.sheet, cell: cell.cell, current: cell.source === cellSource };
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
    revision: flow?.revision ?? 0,
    rights,
    visible,
    open,
    comments,
    ...(textReview && { textReview: true }),
    ...(cellSource && { cellSource }),
    reviewerIds: visible ? reviewerIds : [],
    controllerIds: visible ? controllerIds : [],
    approverId: visible ? flow?.approverId : null,
    requiresSignature: policy.requireSignature,
    minApprovers: policy.minApprovers,
    round: local?.round || 0,
    done,
    blockers,
    contentHash: content?.hash ?? null,
    changes: visible ? reviewChanges(local, actor, content, status).map(safeChange) : [],
    staleIds: visible ? status.staleIds : [],
    needsReviewReturn: visible && status.needsReviewReturn,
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
    members: [...members.values()]
      .filter((m) => manager || (visible && participants.has(m.id)))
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
  participants: 'canManage',
  comment: 'canComment',
  finish: 'canFinish',
  resolve: 'canResolve',
  reopen: 'canResolve',
  control: 'canControl',
  submit: 'canSubmit',
  approve: 'canApprove',
  publish: 'canPublish',
  return: 'canReturn',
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

async function addNote(tx, ctx, body, state, rights) {
  const { pid, actor, user, doc, flow } = ctx;
  const documentId = doc.id;
  const parentId = body.parentId ? assertUuid(body.parentId) : null;
  let nodeId = body.nodeId ? assertUuid(body.nodeId) : null;
  if (parentId) {
    const root = await tx.documentReviewNote.findFirst({ where: { id: parentId, documentId, parentId: null } });
    if (
      !root ||
      root.round < (state.firstRound ?? 0) ||
      root.resolvedAt ||
      (!rights.canResolve && root.round !== state.round)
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
  return { commentId: comment.id, parentId, nodeId };
}

async function resolve(tx, ctx, body, reopen) {
  const id = assertUuid(body.commentId);
  const resolution = required(body.note, 1000);
  const at = new Date();
  if (body.legacy === true) {
    if (reopen) throw changed();
    const topic = (await legacyTopics(tx, ctx)).find((t) => t.id === id);
    if (!topic || (body.replies != null && topic.replies.length !== body.replies)) throw changed();
    const result = await tx.commentThread.updateMany({
      where: { projectId: ctx.pid, id, status: { in: ['open', 'reopened'] } },
      data: { status: 'resolved', resolvedAt: at, resolvedBy: ctx.actor, lastActivityAt: at },
    });
    if (result.count !== 1) throw changed();
    return { commentId: id, legacy: true, nodeId: topic.nodeId, note: resolution };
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
  if (result.count !== 1) throw changed();
  return { commentId: id, note: resolution };
}

// A project transaction encloses the roster, comment count, content fingerprint and decision.
export async function runLocalReview(tx, req, ctx, action, signature, assertApprovable) {
  const { flow, actor, doc, pid, policy, owner } = ctx;
  const body = req.body;
  if ((flow && !flow.localReview) || (!flow && !ctx.rights.canManage) || !Object.hasOwn(permission, action))
    throw denied();
  if (body.revision !== (flow?.revision ?? 0)) throw changed();
  const where = { documentId: doc.id };
  const state = flow?.localReview ?? { round: 0, done: {}, history: [] };
  const moving = ['control', 'submit', 'approve', 'publish'].includes(action);
  const notes = moving || ['resolve', 'reopen'].includes(action) ? await notesFor(tx, ctx) : [];
  const open = moving && notes.some((c) => !c.resolvedAt);
  const cover = await publicationCover(tx, doc);
  const content = await captureLocalReviewContent(tx, ctx, cover);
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
  if (!rights[permission[action]] && !(action === 'comment' && body.parentId && rights.canResolve)) {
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
    (body.contentHash != null || moving || ['review', 'finish', 'shareChanges', 'recheck'].includes(action)) &&
    body.contentHash !== content.hash
  )
    throw bad('İçerik değişti. Güncel dokümanı inceleyin.', 409, 'REVIEW_CONTENT_CHANGED');
  if (action === 'review' || action === 'shareChanges' || moving) await ctx.guardTransition?.(action);
  const update = { clearanceLevel: ctx.level, localReview: state };
  const stage = flow?.stage || 'draft';
  let details = {};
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
    if (action === 'review') {
      update.stage = 'review';
      startRound(state, content);
      update.deadlineAt = parseReviewDeadline(body.deadlineAt);
      details.deadlineAt = update.deadlineAt?.toISOString() ?? null;
    } else {
      const current = stage === 'control' ? controllerIds : reviewerIds;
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
  } else if (action === 'extend') {
    update.deadlineAt = parseReviewDeadline(body.deadlineAt, flow.deadlineAt || new Date());
    details = { deadlineAt: update.deadlineAt.toISOString(), previousDeadline: flow.deadlineAt?.toISOString() ?? null };
  } else if (action === 'shareChanges') {
    const recipients = status.staleIds.filter((id) => ctx.members.has(id));
    state.sharedHash = content.hash;
    details = {
      recipients,
      previousHashes: [...new Set(recipients.map((id) => state.done[id].contentHash).filter(Boolean))],
      changes: reviewChanges(state, actor, content, status).map(({ id, kind }) => ({ id, kind })),
    };
    await notify(tx, {
      projectId: pid,
      type: 'approval_resubmitted',
      recipients,
      actorId: actor,
      actorName: ctx.user.name || ctx.user.username,
      item: { clearanceLevel: ctx.level, component: doc.component },
      title: doc.code + ' · Değişiklikleri İnceleyin',
      body: 'Önceki incelemenizden sonra içerik değişti. Güncel farkları inceleyin.',
      target: { page: 'document', projectId: pid, documentId: doc.id },
    });
  } else if (action === 'comment') {
    const cell = body.cellAnchor != null && (await reviewCell(tx, ctx, body));
    const anchor = await reviewAnchor(tx, ctx, body);
    details = await addNote(tx, ctx, body, state, rights);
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
    const count = await tx.documentReviewNote.count({ where: { ...where, round: state.round, userId: actor } });
    const answer = count ? 'commented' : 'none';
    if (action === 'finish' && body.answer !== answer) throw changed();
    rememberRead(state, actor, content, answer, new Date().toISOString());
    details = { answer };
  } else if (action === 'resolve' || action === 'reopen') {
    details = await resolve(tx, ctx, body, action === 'reopen');
    const note = notes.find((c) => c.id === details.commentId);
    if (note) {
      state.noteChanges ??= {};
      details.nodeId = note.nodeId;
      if (action === 'reopen') delete state.noteChanges[note.id];
      else state.noteChanges[note.id] = changeForNote(state, note, content);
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
    startRound(state, content);
    delete state.submittedHash;
    if (update.stage === 'review') delete state.reviewedHash;
    Object.assign(update, {
      deadlineAt: null,
      sourceHash: null,
      verificationEvidence: Prisma.DbNull,
      versionLabel: null,
    });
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
  state.history.push(event);
  if (flow) {
    // Parallel submissions by different reviewers share the same roster revision.
    if (!['comment', 'finish', 'recheck'].includes(action)) update.revision = { increment: 1 };
    await tx.qdmsProcess.update({ where, data: update });
    if (action === 'revise') {
      const revised = await tx.document.update({ where: { id: doc.id }, data: { versionLabel: details.versionLabel } });
      await notifyAppendixRevisionTx(tx, pid, actor, doc, revised);
    }
  } else {
    await tx.qdmsProcess.create({ data: { ...where, projectId: pid, ...update } });
  }
  await audit(tx, pid, {
    action: 'DOCUMENT_REVIEW_' + action.toUpperCase(),
    actor,
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    clearanceLevel: update.clearanceLevel,
    message: 'GİTSİS · ' + doc.code + ' · ' + action,
    newValue: JSON.stringify(event),
  });
}
