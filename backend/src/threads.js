// ============================================================================
//  threads.js — Faz 2 (IP-2.2): zincirli yorumlar (yanit, metin capasi, anma,
//  cozumleme, duzeltme gecmisi, mezar tasli silme) + eski duz Comment
//  satirlarinin kayipsiz gocu.
//
//  Yollar (/api/projects/:pid altinda):
//    GET    /threads?entityType=&entityId= | documentId= &status=active|open|resolved|reopened|all &limit=&cursor=
//    POST   /threads                                   { entityType, entityId, body, mentions?, anchor?, clearanceLevel? }
//    GET    /threads/:threadId
//    POST   /threads/:threadId/comments                { body, mentions? }
//    PATCH  /threads/:threadId/comments/:commentId     { body, mentions? }   (yalniz yazan; gecmis tutulur)
//    DELETE /threads/:threadId/comments/:commentId     { reason }            (yazan ya da proje lideri; mezar tasi)
//    GET    /threads/:threadId/comments/:commentId/history
//    POST   /threads/:threadId/resolve                 { note? }
//    POST   /threads/:threadId/reopen                  { reason? }
//    GET    /mentionable?entityType=&entityId=&q=
//
//  Kurallar:
//   - Ogeyi okuyabilen (gorunur + `read`) yorum yazar ve okur.
//   - Anma: yalniz projenin aktif uyesi, gizlilik seviyesi zincirin etiketine
//     yeten ve ogeyi okuma izni olan kullanici anilabilir; aksi 400
//     MENTION_NOT_ALLOWED (`userIds`). Anma ogeyi gormeyen birine ASLA ogeyi
//     gostermez.
//   - Zincirin gizlilik etiketi ogeninkinden dusuk olamaz (tetikleyici).
//   - Capa: { field, start, end, quote } + yapildigi oge surumu; surum
//     degisince okumada `anchor.outdated = true` (yorum silinmez).
//   - Cozulen zincir varsayilan listede (status=active) gorunmez.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, reasonOf, authorNameOf, isProjectLead } from './chainCommon.js';
import {
  THREAD_ENTITY_TYPES,
  loadItem,
  loadReadableItems,
  assertItemReadable,
  projectMembers,
  memberCanSee,
  pageArgs,
  keysetDesc,
  encodeCursor,
} from './reviewCommon.js';
import { resolveRequestRole, userPermissions, permits } from './permissions.js';
import { notify, notifyDocumentOwner, watchersOf } from './notifications.js';
import { assertLegacyDocumentAllowed, assertLegacyItemAllowed } from './qdmsGuard.js';
import { assertClearance } from './access.js';
import { withHazardAccess } from './hazardScope.js';
import { HAZARD_PERMISSION_KEY } from './systemRoles.js';
import { isValidClearanceLevel } from './constants.js';

export const THREAD_STATUSES = ['open', 'resolved', 'reopened'];

// The separate QDMS comment endpoint enforces the active roster and QDMS cutoff.
// Existing discussions remain readable even when they predate activation.
async function requireClassicDiscussion(tx, pid, item) {
  if (item.entityType === 'documentNode' && item.documentId) {
    await assertLegacyDocumentAllowed(tx, item.documentId);
  } else if (item.entityType === 'requirement' || item.entityType === 'testcase') {
    await assertLegacyItemAllowed(tx, pid, item.entityType, item.entityId);
  }
}
export const COMMENT_BODY_MAX = 5000;
export const MENTION_MAX = 20;
const COMMENTS_PER_THREAD = 500;
const MIGRATION_KEY = 'comment-threads-v1';

const ANCHOR_FIELDS = {
  requirement: ['title', 'description'],
  testcase: ['title', 'description', 'preconditions'],
  documentNode: ['heading', 'body'],
  glossary: ['term', 'definition'],
  hazard: ['title', 'description'],
};

function cleanBody(v) {
  const text = String(v ?? '').trim();
  if (!text) throw bad('Yorum metni boş olamaz.', 400, 'INVALID_FIELD');
  if (text.length > COMMENT_BODY_MAX)
    throw bad(`Yorum en fazla ${COMMENT_BODY_MAX} karakter olabilir.`, 400, 'INVALID_FIELD');
  if (text.includes('\u0000')) throw bad('Yorum geçersiz bir karakter (NUL) içeriyor.', 400, 'INVALID_FIELD');
  return text;
}

function cleanAnchor(item, a) {
  if (a === undefined || a === null) return null;
  if (typeof a !== 'object') throw bad('anchor değeri bir nesne olmalıdır.', 400, 'INVALID_ANCHOR');
  if (!ANCHOR_FIELDS[item.entityType].includes(a.field))
    throw bad(
      `anchor.field değeri şu alanlardan biri olmalıdır: ${ANCHOR_FIELDS[item.entityType].join(', ')}.`,
      400,
      'INVALID_ANCHOR',
    );
  const start = a.start;
  const end = a.end;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end - start > 20000)
    throw bad('anchor.start ve anchor.end değerleri 0 ≤ start < end koşulunu sağlamalıdır.', 400, 'INVALID_ANCHOR');
  const quote = typeof a.quote === 'string' ? a.quote.slice(0, 2000) : '';
  return {
    anchorField: a.field,
    anchorStart: start,
    anchorEnd: end,
    anchorQuote: quote,
    anchorVersion: item.version ?? null,
  };
}

/** Anma listesi: kimlik dizisi; hepsi uye + gizlilik + okuma izni. */
export async function validateMentions(db, pid, item, mentions, label) {
  if (mentions === undefined || mentions === null) return [];
  if (!Array.isArray(mentions) || mentions.length > MENTION_MAX || !mentions.every((m) => typeof m === 'string' && m))
    throw bad(`mentions listesi en fazla ${MENTION_MAX} kullanıcı kimliği içermelidir.`, 400, 'INVALID_FIELD');
  const ids = [...new Set(mentions)];
  if (!ids.length) return [];
  const members = await projectMembers(db, pid, ids);
  const need = {
    clearanceLevel: Math.max(item.clearanceLevel ?? 1, label ?? 1),
    component: item.component,
    entityType: item.entityType,
  };
  const invalid = ids.filter((id) => !memberCanSee(members.get(id), need));
  if (invalid.length)
    throw bad(
      'Anılan kullanıcılardan bazıları bu öğeye erişemiyor ya da projenin üyesi değil.',
      400,
      'MENTION_NOT_ALLOWED',
      {
        userIds: invalid,
      },
    );
  return ids;
}

function commentView(c, { rootId = null } = {}) {
  const deleted = Boolean(c.deletedAt);
  return {
    id: c.id,
    threadId: c.threadId,
    parentId: rootId && rootId !== c.id ? rootId : null,
    authorId: c.authorId,
    authorName: c.authorName,
    authorRole: c.authorRole,
    body: deleted ? null : c.body,
    mentions: deleted ? [] : c.mentions || [],
    edited: (c.editCount || 0) > 0,
    editCount: c.editCount || 0,
    editedAt: c.editedAt,
    deleted,
    deletedAt: c.deletedAt,
    deletedBy: c.deletedBy,
    createdAt: c.createdAt,
  };
}

export function threadView(t, item, resolvedByName, reopenedByName) {
  const comments = (t.comments || []).slice().sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  const rootId = comments[0]?.id ?? null;
  return {
    id: t.id,
    entityType: t.entityType,
    entityId: t.entityId,
    itemCode: item?.code ?? null,
    status: t.status,
    anchor: t.anchorField
      ? {
          field: t.anchorField,
          start: t.anchorStart,
          end: t.anchorEnd,
          quote: t.anchorQuote,
          version: t.anchorVersion,
          outdated: item?.version != null && t.anchorVersion != null && item.version !== t.anchorVersion,
        }
      : null,
    createdBy: { id: t.createdBy, name: t.createdByName },
    resolvedBy: t.resolvedBy,
    ...(resolvedByName && { resolvedByName }),
    resolvedAt: t.resolvedAt,
    reopenedBy: t.reopenedBy,
    ...(reopenedByName && { reopenedByName }),
    reopenedAt: t.reopenedAt,
    commentCount: comments.filter((c) => !c.deletedAt).length,
    lastActivityAt: t.lastActivityAt,
    clearanceLevel: t.clearanceLevel,
    legacy: Boolean(t.legacyCommentId),
    createdAt: t.createdAt,
    comments: comments.map((c) => commentView(c, { rootId })),
  };
}

async function authorOf(req, db) {
  const id = actorOf(req);
  const u = await db.user.findUnique({ where: { id }, select: { id: true, name: true, role: true } });
  if (!u) throw bad('Geçersiz kimlik.', 401, 'INVALID_ID');
  const resolved = await resolveRequestRole(db, req);
  return { id: u.id, name: u.name, role: resolved?.key ? resolved.name : u.role || null };
}

const itemTarget = (pid, item, extra = {}) => ({
  page:
    item.entityType === 'documentNode'
      ? 'document'
      : item.entityType === 'glossary'
        ? 'glossary'
        : item.entityType === 'changeRequest'
          ? 'change-request'
          : 'item',
  ...(item.entityType === 'changeRequest' ? { changeRequestId: item.entityId } : {}),
  projectId: pid,
  entityType: item.entityType,
  entityId: item.entityId,
  ...(item.documentId ? { documentId: item.documentId } : {}),
  ...(item.entityType === 'documentNode' ? { nodeId: item.entityId } : {}),
  ...extra,
});

async function notifyComment(tx, pid, item, thread, comment, { author, mentions, isReply, edited = false }) {
  if (item.entityType === 'hazard') return;
  const target = itemTarget(pid, item, {
    threadId: thread.id,
    commentId: comment.id,
    ...(!edited && { commentKind: isReply ? 'reply' : 'comment' }),
  });
  const notified = new Set([author.id]);
  const field = { requirement: 'requirementId', testcase: 'testCaseId', documentNode: 'id' }[item.entityType];
  if (field && !edited) {
    const node = await tx.documentNode.findFirst({
      where: { projectId: pid, [field]: item.entityId },
      select: { id: true, document: { select: { id: true, code: true, ownerId: true, clearanceLevel: true } } },
    });
    if (node) {
      const owner = await notifyDocumentOwner(tx, {
        projectId: pid,
        document: node.document,
        nodeId: node.id,
        threadId: thread.id,
        isReply,
        comment,
        author,
        item,
      });
      if (owner) notified.add(owner);
      mentions = mentions.filter((id) => !notified.has(id));
    }
  }
  if (mentions.length) {
    await notify(tx, {
      projectId: pid,
      type: 'mention',
      recipients: mentions,
      actorId: author.id,
      actorName: author.name,
      item,
      title: `${author.name} sizi ${item.code} üzerinde andı`,
      body: comment.body.slice(0, 300),
      mailLine: `${author.name} sizi ${item.code} üzerindeki bir yorumda andı.`,
      target,
    });
    for (const m of mentions) notified.add(m);
  }
  if (isReply) {
    const rows = await tx.threadComment.findMany({ where: { threadId: thread.id }, select: { authorId: true } });
    const participants = [...new Set([thread.createdBy, ...rows.map((r) => r.authorId)])].filter(
      (id) => !notified.has(id),
    );
    if (participants.length) {
      await notify(tx, {
        projectId: pid,
        type: 'thread_reply',
        recipients: participants,
        actorId: author.id,
        actorName: author.name,
        item,
        title: `${item.code} tartışmasına yanıt (${author.name})`,
        body: comment.body.slice(0, 300),
        mailLine: `${item.code} üzerindeki tartışmaya ${author.name} yanıt verdi.`,
        target,
        groupKey: `thread:${thread.id}`,
      });
      for (const p of participants) notified.add(p);
    }
  }
  if (item.entityType !== 'glossary') {
    const watchers = (await watchersOf(tx, pid, item)).filter((id) => !notified.has(id));
    if (watchers.length)
      await notify(tx, {
        projectId: pid,
        type: 'watched_item_discussion',
        recipients: watchers,
        actorId: author.id,
        actorName: author.name,
        item,
        title: `${item.code} üzerinde ${isReply ? 'yanıt' : 'yorum'} (${author.name})`,
        body: comment.body.slice(0, 300),
        mailLine: `İzlediğiniz ${item.code} üzerinde yeni ${isReply ? 'yanıt' : 'yorum'} (${author.name}).`,
        target,
        groupKey: `discussion:${item.entityType}:${item.entityId}`,
      });
  }
}

function auditDiscussion(tx, pid, item, thread, entry) {
  if (item.entityType !== 'hazard') return audit(tx, pid, entry);
  return audit(tx, pid, {
    action: entry.action,
    actor: entry.actor,
    entityType: 'hazard',
    entityId: item.entityId,
    textId: item.code,
    field: `hazard-thread:${thread.id}`,
    clearanceLevel: thread.clearanceLevel,
    message: `Tehlike tartışması güncellendi: ${item.code}.`,
  });
}

/** Yeni zincir + ilk yorum (cagiranin transaction'inda). */
export async function createThreadTx(tx, req, pid, item, input) {
  await requireClassicDiscussion(tx, pid, item);
  const body = cleanBody(input.body);
  const author = await authorOf(req, tx);
  let clearanceLevel = item.clearanceLevel ?? 1;
  if (input.clearanceLevel !== undefined && input.clearanceLevel !== null) {
    if (!isValidClearanceLevel(input.clearanceLevel))
      throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
    assertClearance(input.clearanceLevel);
    clearanceLevel = Math.max(clearanceLevel, input.clearanceLevel);
  }
  const mentions = await validateMentions(tx, pid, item, input.mentions, clearanceLevel);
  const anchor = cleanAnchor(item, input.anchor);
  const now = new Date();
  const thread = await tx.commentThread.create({
    data: {
      projectId: pid,
      entityType: item.entityType,
      entityId: item.entityId,
      status: 'open',
      createdBy: author.id,
      createdByName: author.name,
      commentCount: 1,
      lastActivityAt: now,
      clearanceLevel,
      ...(anchor || {}),
    },
  });
  const comment = await tx.threadComment.create({
    data: {
      projectId: pid,
      threadId: thread.id,
      authorId: author.id,
      authorName: author.name,
      authorRole: author.role,
      body,
      mentions,
      createdAt: now,
    },
  });
  await auditDiscussion(tx, pid, item, thread, {
    action: 'COMMENT_CREATE',
    entityType: 'comment',
    entityId: comment.id,
    textId: item.code,
    field: `${item.entityType}:${item.entityId}`,
    newValue: body.slice(0, 500),
    actor: author.id,
    message: `Yorum zinciri açıldı (${item.entityType} ${item.code}) — yazar: "${author.name}"${mentions.length ? `, ${mentions.length} kişi anıldı` : ''}.`,
  });
  await notifyComment(tx, pid, item, thread, comment, { author, mentions, isReply: false });
  return { thread: { ...thread, comments: [comment] }, comment };
}

/** Zincire yanit (cagiranin transaction'inda). */
export async function addCommentTx(tx, req, pid, thread, item, input) {
  await requireClassicDiscussion(tx, pid, item);
  const body = cleanBody(input.body);
  const author = await authorOf(req, tx);
  const mentions = await validateMentions(tx, pid, item, input.mentions, thread.clearanceLevel);
  const comment = await tx.threadComment.create({
    data: {
      projectId: pid,
      threadId: thread.id,
      authorId: author.id,
      authorName: author.name,
      authorRole: author.role,
      body,
      mentions,
    },
  });
  await tx.commentThread.update({
    where: { id: thread.id },
    data: { commentCount: { increment: 1 }, lastActivityAt: new Date() },
  });
  await auditDiscussion(tx, pid, item, thread, {
    action: 'COMMENT_CREATE',
    entityType: 'comment',
    entityId: comment.id,
    textId: item.code,
    field: `${item.entityType}:${item.entityId}`,
    newValue: body.slice(0, 500),
    actor: author.id,
    message: `Yoruma yanıt (${item.entityType} ${item.code}) — yazar: "${author.name}".`,
  });
  await notifyComment(tx, pid, item, thread, comment, { author, mentions, isReply: true });
  return comment;
}

export async function editCommentTx(tx, req, pid, thread, item, comment, input) {
  await requireClassicDiscussion(tx, pid, item);
  const author = await authorOf(req, tx);
  if (comment.authorId !== author.id)
    throw bad('Yalnızca kendi yorumunuzu düzenleyebilirsiniz.', 403, 'PERMISSION_DENIED');
  if (comment.deletedAt) throw bad('Silinmiş yorum düzenlenemez.', 409, 'COMMENT_DELETED');
  const body = cleanBody(input.body);
  const mentions =
    input.mentions === undefined
      ? comment.mentions || []
      : await validateMentions(tx, pid, item, input.mentions, thread.clearanceLevel);
  if (body === comment.body && JSON.stringify(mentions) === JSON.stringify(comment.mentions || [])) return comment;
  await tx.threadCommentEdit.create({
    data: {
      commentId: comment.id,
      previousBody: comment.body,
      previousMentions: comment.mentions || [],
      editedBy: author.id,
    },
  });
  const updated = await tx.threadComment.update({
    where: { id: comment.id },
    data: { body, mentions, editCount: { increment: 1 }, editedAt: new Date() },
  });
  await auditDiscussion(tx, pid, item, thread, {
    action: 'COMMENT_UPDATE',
    entityType: 'comment',
    entityId: comment.id,
    textId: item.code,
    field: `${item.entityType}:${item.entityId}`,
    oldValue: comment.body.slice(0, 500),
    newValue: body.slice(0, 500),
    actor: author.id,
    message: `Yorum düzeltildi (${item.entityType} ${item.code}) — yazar: "${comment.authorName}".`,
  });
  const added = mentions.filter((m) => !(comment.mentions || []).includes(m));
  if (added.length)
    await notifyComment(tx, pid, item, thread, updated, { author, mentions: added, isReply: false, edited: true });
  return updated;
}

export async function deleteCommentTx(tx, req, pid, thread, item, comment, reason) {
  await requireClassicDiscussion(tx, pid, item);
  const actor = actorOf(req);
  if (comment.authorId !== actor && !isProjectLead(req))
    throw bad('Başkasının yorumunu silemezsiniz.', 403, 'PERMISSION_DENIED');
  if (comment.deletedAt) return comment;
  const updated = await tx.threadComment.update({
    where: { id: comment.id },
    data: { deletedAt: new Date(), deletedBy: actor, deleteReason: reason },
  });
  await auditDiscussion(tx, pid, item, thread, {
    action: 'COMMENT_DELETE',
    entityType: 'comment',
    entityId: comment.id,
    textId: item.code,
    field: `${item.entityType}:${item.entityId}`,
    oldValue: comment.body.slice(0, 500),
    actor,
    reason,
    message: `Yorum silindi (${item.entityType} ${item.code}) — yazar: "${comment.authorName}".`,
  });
  return updated;
}

async function canModerateThread(req, thread, item, db = prisma) {
  const key = { documentNode: 'id', requirement: 'requirementId', testcase: 'testCaseId' }[item.entityType];
  if (key) {
    const node = await db.documentNode.findFirst({
      where: { projectId: thread.projectId, [key]: item.entityId },
      select: { document: { select: { ownerId: true } } },
    });
    if (node) return Boolean(node.document?.ownerId && node.document.ownerId === actorOf(req));
  }
  if (thread.createdBy === actorOf(req) || isProjectLead(req)) return true;
  const perms = await userPermissions(db, req);
  if (item.entityType === 'hazard') return permits(perms, HAZARD_PERMISSION_KEY);
  if (item.entityType === 'documentNode' && !item.component) return permits(perms, 'manage_documents');
  return permits(perms, 'write', item.component ?? null);
}

/** Zincir + ogesi (gorunur + okunabilir). */
export async function loadThread(req, pid, threadId, db = prisma) {
  const t = await db.commentThread.findFirst({
    where: { id: String(threadId), projectId: pid },
    include: { comments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: COMMENTS_PER_THREAD } },
  });
  const absent = () => bad('Yorum zinciri bulunamadı.', 404, 'THREAD_NOT_FOUND');
  if (!t) throw absent();
  try {
    const item = await loadItem(db, pid, t.entityType, t.entityId);
    await assertItemReadable(req, item, db);
    return { thread: t, item };
  } catch (error) {
    if (t.entityType === 'hazard' && [403, 404].includes(error.status)) throw absent();
    throw error;
  }
}

/** Zincir listesi (sayfali). Okuma izni olmayan ogelerin zincirleri donmez. */
export async function listThreads(req, pid, q) {
  const { limit, cursor } = pageArgs(q, { def: 50, max: 200 });
  const where = { projectId: pid, entityType: { not: 'hazard' } };
  if (q.entityType || q.entityId) {
    if (!THREAD_ENTITY_TYPES.includes(q.entityType) || typeof q.entityId !== 'string' || !q.entityId)
      throw bad('entityType ve entityId birlikte verilmeli.', 400, 'INVALID_FIELD');
    const item = await loadItem(prisma, pid, q.entityType, q.entityId);
    await assertItemReadable(req, item);
    where.entityType = q.entityType;
    where.entityId = q.entityId;
  } else if (typeof q.documentId === 'string' && q.documentId) {
    const doc = await prisma.document.findFirst({ where: { id: q.documentId, projectId: pid }, select: { id: true } });
    if (!doc) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
    const nodes = await prisma.documentNode.findMany({
      where: { documentId: doc.id },
      select: { id: true, requirementId: true, testCaseId: true },
    });
    where.OR = [
      { entityType: 'documentNode', entityId: { in: nodes.map((n) => n.id) } },
      { entityType: 'requirement', entityId: { in: nodes.filter((n) => n.requirementId).map((n) => n.requirementId) } },
      { entityType: 'testcase', entityId: { in: nodes.filter((n) => n.testCaseId).map((n) => n.testCaseId) } },
    ];
  }
  const status = typeof q.status === 'string' && q.status ? q.status : 'active';
  if (status === 'active') where.status = { in: ['open', 'reopened'] };
  else if (status !== 'all') {
    const list = status.split(',').filter((s) => THREAD_STATUSES.includes(s));
    if (!list.length)
      throw bad('status değeri active, open, resolved, reopened veya all olmalıdır.', 400, 'INVALID_FIELD');
    where.status = { in: list };
  }
  const kw = keysetDesc(cursor, 'lastActivityAt');
  const rows = await prisma.commentThread.findMany({
    where: kw ? { ...where, AND: kw } : where,
    orderBy: [{ lastActivityAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: { comments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: COMMENTS_PER_THREAD } },
  });
  const more = rows.length > limit;
  if (more) rows.length = limit;
  const items = await loadReadableItems(req, pid, rows);
  const readable = rows.filter((t) => items.has(`${t.entityType}:${t.entityId}`));
  const present = await threadPresenter(pid, readable);
  return {
    data: readable.map((t) => present(t, items.get(`${t.entityType}:${t.entityId}`))),
    nextCursor: more ? encodeCursor(rows[rows.length - 1].lastActivityAt, rows[rows.length - 1].id) : null,
  };
}

// Only project the latest resolution for threads that already passed the read checks.
async function threadPresenter(pid, readable) {
  const ids = [...new Set(readable.flatMap((t) => [t.resolvedBy, t.reopenedBy]).filter(Boolean))];
  const closed = readable.filter((t) => t.status === 'resolved' && t.resolvedAt).map((t) => t.id);
  const [actors, events] = await Promise.all([
    ids.length ? prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [],
    closed.length
      ? prisma.auditLog.findMany({
          where: { projectId: pid, entityType: 'comment-thread', entityId: { in: closed }, action: 'THREAD_RESOLVE' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          distinct: ['entityId'],
          select: { entityId: true, actor: true, reason: true },
        })
      : [],
  ]);
  const names = new Map(actors.map((u) => [u.id, u.name]));
  const resolutions = new Map(events.map((e) => [e.entityId, e]));
  return (thread, item) => {
    const view = threadView(thread, item, names.get(thread.resolvedBy), names.get(thread.reopenedBy));
    const event = resolutions.get(thread.id);
    if (event?.reason && event.actor === thread.resolvedBy) view.resolutionNote = event.reason;
    return view;
  };
}

/**
 * Zincir durumunu degistirir (cozuldu / yeniden acildi) + denetim + bildirim; cagiranin transaction'inda.
 * Yetki ve durum denetimi cagirana aittir (rota / bulgu dogrulamasi).
 */
export async function applyThreadStateTx(tx, req, pid, thread, item, to, note = null) {
  await requireClassicDiscussion(tx, pid, item);
  const actor = actorOf(req);
  const actorName = await authorNameOf(req, tx);
  const u = await tx.commentThread.update({
    where: { id: thread.id },
    data:
      to === 'resolved'
        ? { status: 'resolved', resolvedBy: actor, resolvedAt: new Date(), lastActivityAt: new Date() }
        : { status: 'reopened', reopenedBy: actor, reopenedAt: new Date(), lastActivityAt: new Date() },
    include: { comments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: COMMENTS_PER_THREAD } },
  });
  await auditDiscussion(tx, pid, item, thread, {
    action: to === 'resolved' ? 'THREAD_RESOLVE' : 'THREAD_REOPEN',
    entityType: 'comment-thread',
    entityId: thread.id,
    textId: item.code,
    actor,
    reason: note,
    message: `Yorum zinciri ${to === 'resolved' ? 'çözüldü' : 'yeniden açıldı'} (${item.code}) — ${actorName}.`,
  });
  if (to === 'resolved' && item.entityType !== 'hazard') {
    const authors = [...new Set([thread.createdBy, ...thread.comments.map((c) => c.authorId)])];
    await notify(tx, {
      projectId: pid,
      type: 'thread_resolved',
      recipients: authors,
      actorId: actor,
      actorName,
      item,
      title: `${item.code} tartışması çözüldü (${actorName})`,
      body: note || '',
      mailLine: `${item.code} üzerindeki tartışma çözüldü (${actorName}).`,
      target: itemTarget(pid, item, { threadId: thread.id }),
    });
  }
  return u;
}

/** Bulgu doğrulamasında eski QDMS tartışması okunabilir, ancak çözülemez. */
export async function mayResolveThread(req, thread, item, db = prisma) {
  if (!(await canModerateThread(req, thread, item, db))) return false;
  try {
    await requireClassicDiscussion(db, thread.projectId, item);
    return true;
  } catch (error) {
    if (error.code === 'QDMS_MANAGED') return false;
    throw error;
  }
}

// ---------------------------------------------------------------------------
//  Baseline kaniti (Faz 11): tartisma zincirleri + yorumlar snapshot ogeleri
// ---------------------------------------------------------------------------
/**
 * Bir proje (ve istege bagli oge kumesi) icin baseline/snapshot ogeleri: her zincir TEK
 * oge ({ entityType: 'thread', entityId: zincirKimligi, data }) olarak yorumlariyla gelir.
 * Yorum metni yalniz silinmemis yorumlarda bulunur (mezar tasi: body null). Gizlilik: cagiran
 * `db`yi nasil verirse (istek kapsamli istemci) clearance suzgeci uygulanir; her oge kendi
 * etiketini (`clearanceLevel`) tasir. Salt okunur kanittir; geri yuklemede kullanilmaz.
 * @param {object} db prisma ya da tx
 * @param {string} pid
 * @param {{ entityIds?: string[]|Set<string>|null }} [opts] verilirse yalniz bu ogelerdeki zincirler
 * @returns {Promise<Array<{ entityType: 'thread', entityId: string, data: object }>>}
 */
export async function threadSnapshotItems(db, pid, { entityIds = null } = {}) {
  const ids = entityIds ? [...entityIds] : null;
  if (ids && !ids.length) return [];
  const rows = await db.commentThread.findMany({
    where: { projectId: pid, entityType: { not: 'hazard' }, ...(ids ? { entityId: { in: ids } } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: { comments: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
  });
  return rows.map((t) => ({
    entityType: 'thread',
    entityId: t.id,
    data: {
      id: t.id,
      entityType: t.entityType,
      entityId: t.entityId,
      status: t.status,
      anchor: t.anchorField
        ? {
            field: t.anchorField,
            start: t.anchorStart,
            end: t.anchorEnd,
            quote: t.anchorQuote,
            version: t.anchorVersion,
          }
        : null,
      createdBy: t.createdBy,
      createdByName: t.createdByName,
      createdAt: t.createdAt,
      resolvedBy: t.resolvedBy,
      resolvedAt: t.resolvedAt,
      reopenedBy: t.reopenedBy,
      reopenedAt: t.reopenedAt,
      lastActivityAt: t.lastActivityAt,
      clearanceLevel: t.clearanceLevel,
      legacy: Boolean(t.legacyCommentId),
      commentCount: t.comments.filter((c) => !c.deletedAt).length,
      comments: t.comments.map((c) => ({
        id: c.id,
        authorId: c.authorId,
        authorName: c.authorName,
        authorRole: c.authorRole,
        body: c.deletedAt ? null : c.body,
        mentions: c.deletedAt ? [] : c.mentions || [],
        editCount: c.editCount || 0,
        editedAt: c.editedAt,
        deleted: Boolean(c.deletedAt),
        deletedAt: c.deletedAt,
        deletedBy: c.deletedBy,
        createdAt: c.createdAt,
      })),
    },
  }));
}

function hazardThreadTx(tx, req, effect) {
  return withHazardAccess(tx, req, {}, ({ roleKey }) =>
    effect({
      auth: req.auth,
      params: req.params,
      projectAccess: { ...req.projectAccess, roleKey },
    }),
  );
}

function mutateThread(req, prior, effect) {
  const pid = req.params.pid;
  return projectTx(pid, (tx) => {
    if (prior.item.entityType !== 'hazard') return effect(tx, req, prior);
    return hazardThreadTx(tx, req, async (activeReq) => {
      const fresh = await loadThread(activeReq, pid, prior.thread.id, tx);
      const comment =
        prior.comment &&
        (await tx.threadComment.findFirst({
          where: { id: prior.comment.id, threadId: fresh.thread.id, projectId: pid },
        }));
      if (prior.comment && !comment) throw bad('Yorum bulunamadı.', 404, 'COMMENT_NOT_FOUND');
      return effect(tx, activeReq, { ...fresh, comment });
    });
  });
}

export function threadRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/threads',
    wrap(async (req, res) => res.json(await listThreads(req, req.params.pid, req.query || {}))),
  );

  r.post(
    '/threads',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const item0 = await loadItem(prisma, pid, b.entityType, b.entityId);
      await assertItemReadable(req, item0);
      const { thread } = await projectTx(pid, (tx) => {
        const create = async (activeReq) =>
          createThreadTx(tx, activeReq, pid, await loadItem(tx, pid, b.entityType, b.entityId), b);
        return item0.entityType === 'hazard' ? hazardThreadTx(tx, req, create) : create(req);
      });
      res.status(201).json(threadView(thread, item0));
    }),
  );

  r.get(
    '/threads/:threadId',
    wrap(async (req, res) => {
      const { thread, item } = await loadThread(req, req.params.pid, req.params.threadId);
      const present = await threadPresenter(req.params.pid, [thread]);
      res.json(present(thread, item));
    }),
  );

  r.post(
    '/threads/:threadId/comments',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const { thread, item } = await loadThread(req, pid, req.params.threadId);
      const comment = await mutateThread(req, { thread, item }, (tx, activeReq, current) =>
        addCommentTx(tx, activeReq, pid, current.thread, current.item, req.body || {}),
      );
      res.status(201).json(commentView(comment, { rootId: thread.comments[0]?.id }));
    }),
  );

  const loadComment = async (req) => {
    const { thread, item } = await loadThread(req, req.params.pid, req.params.threadId);
    const c = await prisma.threadComment.findFirst({
      where: { id: String(req.params.commentId), threadId: thread.id },
    });
    if (!c) throw bad('Yorum bulunamadı.', 404, 'COMMENT_NOT_FOUND');
    return { thread, item, comment: c };
  };

  r.patch(
    '/threads/:threadId/comments/:commentId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const { thread, item, comment } = await loadComment(req);
      const u = await mutateThread(req, { thread, item, comment }, (tx, activeReq, current) =>
        editCommentTx(tx, activeReq, pid, current.thread, current.item, current.comment, req.body || {}),
      );
      res.json(commentView(u, { rootId: thread.comments[0]?.id }));
    }),
  );

  r.delete(
    '/threads/:threadId/comments/:commentId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const { thread, item, comment } = await loadComment(req);
      const reason = reasonOf(req, 'Silme gerekçesi');
      const u = await mutateThread(req, { thread, item, comment }, (tx, activeReq, current) =>
        deleteCommentTx(tx, activeReq, pid, current.thread, current.item, current.comment, reason),
      );
      res.json(commentView(u, { rootId: thread.comments[0]?.id }));
    }),
  );

  r.get(
    '/threads/:threadId/comments/:commentId/history',
    wrap(async (req, res) => {
      const { comment } = await loadComment(req);
      const edits = await prisma.threadCommentEdit.findMany({
        where: { commentId: comment.id },
        orderBy: { editedAt: 'asc' },
        take: 500,
      });
      res.json({
        commentId: comment.id,
        current: comment.deletedAt ? null : comment.body,
        deleted: Boolean(comment.deletedAt),
        edits:
          comment.deletedAt && comment.authorId !== actorOf(req) && !isProjectLead(req)
            ? edits.map((e) => ({ editedAt: e.editedAt, editedBy: e.editedBy, previousBody: null }))
            : edits.map((e) => ({
                editedAt: e.editedAt,
                editedBy: e.editedBy,
                previousBody: e.previousBody,
                previousMentions: e.previousMentions,
              })),
      });
    }),
  );

  for (const [path, to] of [
    ['resolve', 'resolved'],
    ['reopen', 'reopened'],
  ]) {
    r.post(
      `/threads/:threadId/${path}`,
      wrap(async (req, res) => {
        const pid = req.params.pid;
        const { thread, item } = await loadThread(req, pid, req.params.threadId);
        const note =
          typeof (req.body?.note ?? req.body?.reason) === 'string'
            ? String(req.body.note ?? req.body.reason)
                .trim()
                .slice(0, 500)
            : null;
        const updated = await mutateThread(req, { thread, item }, async (tx, activeReq, current) => {
          if (to === 'resolved' && current.thread.status === 'resolved')
            throw bad('Zincir zaten çözülmüş.', 409, 'THREAD_ALREADY_RESOLVED');
          if (to === 'reopened' && current.thread.status !== 'resolved')
            throw bad('Zincir henüz çözülmedi.', 409, 'THREAD_NOT_RESOLVED');
          if (!(await canModerateThread(activeReq, current.thread, current.item, tx)))
            throw bad(
              'Bu yorumu çözme yetkiniz yok. Belge yorumlarını yalnızca belge sahibi çözebilir.',
              403,
              'PERMISSION_DENIED',
            );
          return applyThreadStateTx(tx, activeReq, pid, current.thread, current.item, to, note);
        });
        const present = await threadPresenter(pid, [updated]);
        res.json(present(updated, item));
      }),
    );
  }

  r.get(
    '/mentionable',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const q = req.query || {};
      const item = await loadItem(prisma, pid, q.entityType, q.entityId);
      await assertItemReadable(req, item);
      const members = await projectMembers(prisma, pid);
      const term = typeof q.q === 'string' ? q.q.trim().toLocaleLowerCase('tr') : '';
      const users = await prisma.user.findMany({
        where: { id: { in: [...members.keys()] } },
        select: { id: true, username: true, name: true },
      });
      const byId = new Map(users.map((u) => [u.id, u]));
      const data = [...members.values()]
        .filter((m) => memberCanSee(m, item))
        .map((m) => ({
          userId: m.userId,
          name: m.name,
          username: byId.get(m.userId)?.username || null,
          roleKey: m.roleKey,
          roleName: m.roleName,
        }))
        .filter((m) => !term || `${m.name} ${m.username}`.toLocaleLowerCase('tr').includes(term))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
        .slice(0, 50);
      res.json({ data });
    }),
  );
  return r;
}

// ---------------------------------------------------------------------------
//  Eski duz yorumlarin gocu (kayipsiz, idempotent, defterli)
// ---------------------------------------------------------------------------
/**
 * Her eski Comment satiri -> tek yorumlu bir CommentThread + ayni KIMLIKLI
 * ThreadComment (yazar, rol, metin, tarih, gizlilik etiketi korunur). Zaten
 * tasinmis satirlar atlanir (legacyCommentId / ayni kimlik). Ilk kosuda
 * SystemMigration defterine 'comment-threads-v1' ve SystemAuditLog'a rapor
 * yazilir; sonraki kosular yalniz (varsa) yeni eski satirlari kopyalar.
 * Eski Comment tablosu SILINMEZ (baseline yakalama/geri yukleme onu okur).
 * @returns {Promise<{ ledgered: boolean, threads: number, comments: number }>}
 */
export async function migrateCommentThreads(client, { log = () => {} } = {}) {
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('migration:comment-threads-v1'))`;
      const threads = await tx.$executeRaw`
        INSERT INTO "CommentThread" (id, "projectId", "entityType", "entityId", status, "createdBy", "createdByName",
          "commentCount", "lastActivityAt", "legacyCommentId", "clearanceLevel", "createdAt", "updatedAt")
        SELECT gen_random_uuid()::text, c."projectId", c."entityType", c."entityId", 'open', c."authorId", c."authorName",
          1, c."createdAt", c.id, c."clearanceLevel", c."createdAt", c."createdAt"
        FROM "Comment" c
        WHERE NOT EXISTS (SELECT 1 FROM "CommentThread" t WHERE t."legacyCommentId" = c.id)
          AND NOT EXISTS (SELECT 1 FROM "ThreadComment" x WHERE x.id = c.id)`;
      const comments = await tx.$executeRaw`
        INSERT INTO "ThreadComment" (id, "projectId", "threadId", "authorId", "authorName", "authorRole", body, "createdAt")
        SELECT c.id, c."projectId", t.id, c."authorId", c."authorName", c."authorRole", c.text, c."createdAt"
        FROM "Comment" c JOIN "CommentThread" t ON t."legacyCommentId" = c.id
        WHERE NOT EXISTS (SELECT 1 FROM "ThreadComment" x WHERE x.id = c.id)`;
      const done = await tx.systemMigration.findUnique({ where: { key: MIGRATION_KEY } });
      if (!done) {
        const [{ total }] = await tx.$queryRaw`SELECT COUNT(*)::int AS total FROM "Comment"`;
        await tx.systemAuditLog.create({
          data: {
            userId: null,
            action: 'migration.comment_threads',
            metadata: {
              key: MIGRATION_KEY,
              legacyComments: total,
              threadsCreated: Number(threads),
              commentsCopied: Number(comments),
            },
          },
        });
        await tx.systemMigration.create({ data: { key: MIGRATION_KEY } });
      }
      log(`[comment-threads] zincir: ${Number(threads)}, yorum: ${Number(comments)}${done ? '' : ' (defter yazildi)'}`);
      return { ledgered: !done, threads: Number(threads), comments: Number(comments) };
    },
    { maxWait: 10000, timeout: 300000 },
  );
}
