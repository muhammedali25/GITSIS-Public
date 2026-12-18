import {notifyAppendixRevisionTx} from './documentAppendix.js';
// Belge düzeyinde yerel süreç. Ağ, kuyruk veya QDMS makbuzu yok.
// Çağıran yetkileri proje kilidi altında yeniden okur. Aynı kilit yorumlar için de alınır.
import { assertUuid, audit, bad, optString } from './chainCommon.js';
import { notifyDocumentOwner } from './notifications.js';
import { publishLocalBaseline, captureQdmsSource, availableLabel } from './qdmsArtifact.js';
import { pendingCount } from './documentRounds.js';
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

export function reviewRights(ctx, open = 0) {
  const { actor, owner, flow, user, policy } = ctx;
  const state = flow?.localReview;
  const stage = flow?.stage || 'draft';
  const active = stage === 'review' ? flow.reviewerIds : stage === 'control' ? flow.controllerIds : [];
  const editable = ['draft', 'review', 'control'].includes(stage);
  const manager = actor === owner;
  const done = state?.done || {};
  const finished = active.length > 0 && active.every((id) => Object.hasOwn(done, id));
  const inTime = !flow?.deadlineAt || new Date(flow.deadlineAt).getTime() > Date.now();
  const canComment = !manager && active.includes(actor) && !Object.hasOwn(done, actor) && inTime;
  const canApprove = stage === 'approval' && flow.approverId === actor && !manager && policy.minApprovers === 1;
  const canPublish =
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
    canFinish: canComment,
    canResolve: manager && active.length > 0,
    canControl: manager && stage === 'review' && finished && !open,
    canSubmit: manager && stage === 'control' && finished && !open,
    canReturn: (stage === 'control' && canComment) || canApprove,
    canApprove,
    canPublish,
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
    where: { documentId: ctx.doc.id, round: {gte:ctx.flow?.localReview?.firstRound ?? 0} },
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
  const rights = reviewRights(ctx, open);
  if (!flow && !ctx.rights.canManage)
    return { managed: false, enabled: false, legacy: true, rights: {}, stage: 'inactive' };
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
    reviewerIds: visible ? reviewerIds : [],
    controllerIds: visible ? controllerIds : [],
    approverId: visible ? flow?.approverId : null,
    requiresSignature: policy.requireSignature,
    minApprovers: policy.minApprovers,
    round: local?.round || 0,
    done: visible ? local?.done || {} : {},
    history: visible ? local?.history || [] : [],
    deadlineAt: flow?.deadlineAt,
    versionLabel: flow?.versionLabel,
    baselineId: visible ? flow?.baselineId : null,
    members: [...members.values()]
      .filter((m) => manager || (visible && participants.has(m.id)))
      .map((m) => ({ id: m.id, name: m.name || m.username, selectable: m.id !== owner }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
  };
}

const permission = {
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

async function addNote(tx, ctx, body, state, rights) {
  const { pid, actor, user, doc, flow } = ctx;
  const documentId = doc.id;
  const parentId = body.parentId ? assertUuid(body.parentId) : null;
  let nodeId = body.nodeId ? assertUuid(body.nodeId) : null;
  if (parentId) {
    const root = await tx.documentReviewNote.findFirst({ where: { id: parentId, documentId, parentId: null } });
    if (!root || root.round < (state.firstRound ?? 0) || root.resolvedAt || (!rights.canResolve && root.round !== state.round)) throw changed();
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
    where: { id, documentId: ctx.doc.id, parentId: null, round:{gte:ctx.flow.localReview.firstRound ?? 0}, resolvedAt: reopen ? { not: null } : null },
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
  const open = moving && (await notesFor(tx, ctx)).some((c) => !c.resolvedAt);
  const rights = reviewRights(ctx, open);
  if (!rights[permission[action]] && !(action === 'comment' && body.parentId && rights.canResolve)) {
    if (
      actor === owner &&
      ((action === 'control' && flow?.stage === 'review') || (action === 'submit' && flow?.stage === 'control'))
    )
      throw pending();
    throw denied();
  }
  if (open) throw pending();
  const update = { clearanceLevel: ctx.level, localReview: state };
  const stage = flow?.stage || 'draft';
  let details = {};
  if (action === 'revise') {
    // Open an editable draft under the same project lock. Keep the published snapshot and approval proof immutable.
    const previous = await tx.projectSnapshot.findFirst({where:{id:flow.baselineId, projectId:pid, scope:'document', documentId:doc.id, isBaseline:true, documentVersionLabel:flow.versionLabel},select:{id:true}});
    if(!previous || flow.versionLabel !== doc.versionLabel || !flow.publishedAt) throw changed();
    const next = await availableLabel(tx,pid,doc,true);
    details = {previousVersion:flow.versionLabel, versionLabel:next, baselineId:previous.id, approvedBy:flow.approvedBy, publisherId:flow.publisherId, publishedAt:flow.publishedAt.toISOString()};
    state.firstRound = state.round + 1;
    state.done={};
    Object.assign(update,{stage:'draft',deadlineAt:null,publisherId:null,sourceHash:null,versionLabel:null,verificationEvidence:Prisma.DbNull,approvedBy:null,approvedAt:null,signatureAt:null,baselineId:null,destination:null,storagePath:null,publishedAt:null});
  } else if (action === 'participants' || action === 'review') {
    if (!flow && (await pendingCount(tx, doc.id)))
      throw bad('Bekleyen değişiklikleri sonuçlandırın.', 409, 'PENDING_CHANGES');
    const reviewerIds = stage === 'control' ? flow.reviewerIds : list(ctx, body.reviewerIds);
    const controllerIds = list(ctx, body.controllerIds ?? [], stage !== 'control');
    const approverId = body.approverId ? list(ctx, [body.approverId])[0] : null;
    Object.assign(update, { reviewerIds, controllerIds, approverId });
    details = { reviewerIds, controllerIds, approverId };
    if (action === 'review') {
      update.stage = 'review';
      state.round++;
      state.done = {};
    } else {
      const current = stage === 'control' ? controllerIds : reviewerIds;
      state.done = Object.fromEntries(Object.entries(state.done).filter(([id]) => current.includes(id)));
    }
  } else if (action === 'comment') {
    details = await addNote(tx, ctx, body, state, rights);
  } else if (action === 'finish') {
    const count = await tx.documentReviewNote.count({ where: { ...where, round: state.round, userId: actor } });
    const answer = count ? 'commented' : 'none';
    if (body.answer !== answer) throw changed();
    state.done[actor] = { answer, at: new Date().toISOString() };
    details = { answer };
  } else if (action === 'resolve' || action === 'reopen') {
    details = await resolve(tx, ctx, body, action === 'reopen');
  } else if (action === 'control') {
    update.controllerIds = list(ctx, body.controllerIds);
    update.stage = 'control';
    details = { controllerIds: update.controllerIds };
    state.round++;
    state.done = {};
    update.deadlineAt = null;
  } else if (action === 'return') {
    details = { note: required(body.note, 1000) };
    update.stage = stage === 'approval' ? 'control' : 'review';
    state.round++;
    state.done = {};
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
    const fixedLabel = action === 'submit' ? await availableLabel(tx,pid,doc,true) : flow.versionLabel;
    const source = await captureQdmsSource(tx, req, doc, flow.verificationEvidence, {fixedLabel});
    if (action === 'submit') {
      Object.assign(update, source, {
        stage: 'approval',
        approverId,
        deadlineAt: null,
        clearanceLevel: Math.max(ctx.level, source.clearanceLevel),
      });
      details = { approverId, sourceHash: source.sourceHash };
    } else {
      if (policy.requireSignature && !signature?.signedAt) throw denied();
      if (flow.sourceHash !== source.sourceHash || flow.versionLabel !== source.versionLabel)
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
    const baselineId = await publishLocalBaseline(tx, req, doc, flow);
    Object.assign(update, {
      stage: 'published',
      publisherId: actor,
      baselineId,
      destination: 'GITSIS',
      storagePath: 'baseline/' + baselineId,
      publishedAt: new Date(),
    });
    details = { baselineId, versionLabel: flow.versionLabel };
  }
  const event = {
    action,
    actor,
    name: ctx.user.name || ctx.user.username,
    at: new Date().toISOString(),
    stage,
    round: state.round,
    ...details,
  };
  state.history.push(event);
  if (flow) {
    // Parallel submissions by different reviewers share the same roster revision.
    if (!['comment', 'finish'].includes(action)) update.revision = { increment: 1 };
    await tx.qdmsProcess.update({ where, data: update });
    if(action === 'revise') {
      const revised=await tx.document.update({where:{id:doc.id},data:{versionLabel:details.versionLabel}});
      await notifyAppendixRevisionTx(tx,pid,actor,doc,revised);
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
