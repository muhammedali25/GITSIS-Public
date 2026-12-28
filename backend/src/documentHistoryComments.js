import { currentClearance, MAX_DATA_LEVEL } from './access.js';

// The caller supplies the read transaction and the nodes already filtered by item type.
// Only interactive readers see short excerpts. Never read edit bodies, anchor quotes or deletion reasons.
function preview(row, at) {
  if (!row?.body || row.deletedAt || (row.editedAt && row.editedAt > at)) return null;
  const value = row.body.replace(/\s+/gu, ' ').trim();
  return value.length > 90 ? value.slice(0, 89) + '…' : value;
}
function context(nodeId, row, parent, at) {
  const text = preview(parent, at);
  return {
    nodeId,
    preview: preview(row, at),
    parentPreview: text ? { actorId: parent.authorId ?? parent.userId, text } : null,
  };
}
const ORDER = [{ createdAt: 'asc' }, { id: 'asc' }];
const REVIEW_ACTIONS = ['DOCUMENT_REVIEW_COMMENT', 'DOCUMENT_REVIEW_RESOLVE', 'DOCUMENT_REVIEW_REOPEN'];
const summaries = {
  COMMENT_CREATE: 'Yorum eklendi.',
  COMMENT_UPDATE: 'Yorum düzenlendi.',
  COMMENT_DELETE: 'Yorum silindi.',
  THREAD_RESOLVE: 'Yorum zinciri çözüldü.',
  THREAD_REOPEN: 'Yorum zinciri yeniden açıldı.',
  QDMS_COMMENT: 'QDMS yorumu eklendi.',
  DOCUMENT_REVIEW_COMMENT: 'Doküman inceleme notu eklendi.',
  DOCUMENT_REVIEW_RESOLVE: 'İnceleme notu çözüldü.',
  DOCUMENT_REVIEW_REOPEN: 'İnceleme notu yeniden açıldı.',
};

function event(documentId, action, key, at, actorId, links, version = null) {
  return {
    id: `comment:${action}:${key}`,
    at,
    action,
    category: 'comment',
    summary:
      links.parentCommentId && action === 'COMMENT_CREATE'
        ? 'Yoruma yanıt eklendi.'
        : links.parentCommentId && action === 'DOCUMENT_REVIEW_COMMENT'
          ? 'İnceleme notuna yanıt eklendi.'
          : summaries[action],
    actorId: actorId ?? null,
    documentId,
    version,
    fields: [],
    nodeId: links.nodeId ?? null,
    preview: links.preview ?? null,
    parentPreview: links.parentPreview ?? null,
    threadId: links.threadId ?? null,
    commentId: links.commentId ?? null,
    parentCommentId: links.parentCommentId ?? null,
  };
}

// A normal transfer creates a fresh node. A baseline move can retain its id.
// Only use the departure audit as a time boundary, never expose the previous document.
export async function commentPlacements(db, { projectId, docId, visibleNodes, level }) {
  const allowed = new Map(visibleNodes.map((n) => [n.id, n]));
  const targets = { documentNode: new Map(), requirement: new Map(), testcase: new Map() };
  if (!allowed.size) return targets;
  const nodes = await db.$queryRaw`
    SELECT n.id, n."requirementId", n."testCaseId",
           GREATEST(n."createdAt", MAX(a."createdAt")) AS since
    FROM "DocumentNode" n
    LEFT JOIN "AuditLog" a ON a."projectId" = n."projectId"
      AND a.action = 'NODE_RESTORE' AND a."entityType" = 'spec-document'
      AND a."entityId" <> n."documentId" AND a."clearanceLevel" <= ${level}
      AND a."oldValue" = '{"nodeId":' || to_json(n.id)::text || '}'
    WHERE n."projectId" = ${projectId} AND n."documentId" = ${docId}
      AND n."clearanceLevel" <= ${level} AND n.id = ANY(${[...allowed.keys()]}::text[])
      AND NOT EXISTS (
        SELECT 1 FROM "AuditLog" hidden
        WHERE hidden."projectId" = n."projectId" AND hidden.action = 'NODE_RESTORE'
          AND hidden."entityType" = 'spec-document' AND hidden."entityId" <> n."documentId"
          AND hidden."oldValue" = '{"nodeId":' || to_json(n.id)::text || '}'
          AND hidden."clearanceLevel" > ${level} AND hidden."createdAt" >= n."createdAt"
      )
    GROUP BY n.id`;
  for (const node of nodes) {
    const visible = allowed.get(node.id);
    if (
      !visible ||
      node.requirementId !== (visible.requirementId ?? null) ||
      node.testCaseId !== (visible.testCaseId ?? null)
    )
      continue;
    targets.documentNode.set(node.id, node);
    if (node.requirementId) targets.requirement.set(node.requirementId, node);
    if (node.testCaseId) targets.testcase.set(node.testCaseId, node);
  }
  return targets;
}

export function commentTargetIds(targets) {
  return Object.fromEntries(Object.entries(targets).map(([kind, index]) => [kind, [...index.keys()]]));
}

export async function legacyComments(db, { projectId, level }, ids) {
  // Migration retains Comment and copies its id. A higher-classified or re-targeted
  // thread must suppress the legacy copy even when that thread wasn't returned above.
  return db.$queryRaw`
    SELECT c.id, c."entityType", c."entityId", c."authorId", c."createdAt"
    FROM "Comment" c
    WHERE c."projectId" = ${projectId} AND c."clearanceLevel" <= ${level}
      AND ((c."entityType" = 'requirement' AND c."entityId" = ANY(${ids.requirement}::text[]))
        OR (c."entityType" = 'testcase' AND c."entityId" = ANY(${ids.testcase}::text[]))
        OR (c."entityType" = 'documentNode' AND c."entityId" = ANY(${ids.documentNode}::text[])))
      AND NOT EXISTS (SELECT 1 FROM "CommentThread" t WHERE t."legacyCommentId" = c.id)
      AND NOT EXISTS (SELECT 1 FROM "ThreadComment" tc WHERE tc.id = c.id)`;
}

async function discussions(db, ctx, targets, events) {
  const { projectId, docId, level } = ctx;
  const threads = new Map();
  if (!targets.documentNode.size) return threads;
  const ids = commentTargetIds(targets);
  const rows = await db.commentThread.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      OR: Object.entries(ids).map(([entityType, list]) => ({ entityType, entityId: { in: list } })),
    },
    select: {
      id: true,
      entityType: true,
      entityId: true,
      createdAt: true,
      createdBy: true,
      resolvedAt: true,
      resolvedBy: true,
      reopenedAt: true,
      reopenedBy: true,
      comments: {
        where: { projectId },
        orderBy: ORDER,
        select: {
          id: true,
          authorId: true,
          ...(ctx.interactive ? { body: true } : {}),
          createdAt: true,
          deletedBy: true,
          deletedAt: true,
          editedAt: true,
          edits: { select: { id: true, editedBy: true, editedAt: true } },
        },
      },
    },
  });
  for (const thread of rows) {
    const node = targets[thread.entityType].get(thread.entityId);
    if (!node || thread.createdAt < node.since) continue;
    const root = thread.comments[0];
    if (root && root.createdAt < node.since) continue;
    const links = { threadId: thread.id, commentId: root?.id ?? null, nodeId: node.id };
    threads.set(thread.id, { row: thread, links, nodeId: node.id, transitions: [] });
    if (!root) {
      events.push(event(docId, 'COMMENT_CREATE', 'thread:' + thread.id, thread.createdAt, thread.createdBy, links));
    }
    for (const c of thread.comments) {
      // The classic model is flat. Match threadView's first-comment convention.
      const ref = {
        threadId: thread.id,
        commentId: c.id,
        parentCommentId: c === root ? null : root.id,
        nodeId: node.id,
      };
      events.push(
        event(docId, 'COMMENT_CREATE', c.id, c.createdAt, c.authorId, {
          ...ref,
          ...context(node.id, c, c === root ? null : root, c.createdAt),
        }),
      );
      const validEdit = (at) => at >= c.createdAt && (!c.deletedAt || at <= c.deletedAt);
      for (const edit of c.edits) {
        if (!validEdit(edit.editedAt)) continue;
        events.push(
          event(docId, 'COMMENT_UPDATE', edit.id, edit.editedAt, edit.editedBy, {
            ...ref,
            preview: +edit.editedAt === +c.editedAt ? preview(c, edit.editedAt) : null,
          }),
        );
      }
      if (!c.edits.length && c.editedAt && validEdit(c.editedAt)) {
        events.push(
          event(docId, 'COMMENT_UPDATE', 'last:' + c.id, c.editedAt, c.authorId, {
            ...ref,
            preview: preview(c, c.editedAt),
          }),
        );
      }
      if (c.deletedAt && c.deletedAt >= c.createdAt) {
        events.push(event(docId, 'COMMENT_DELETE', c.id, c.deletedAt, c.deletedBy, ref));
      }
    }
  }

  const legacy = await legacyComments(db, ctx, ids);
  for (const c of legacy) {
    const node = targets[c.entityType].get(c.entityId);
    if (node && c.createdAt >= node.since) {
      events.push(event(docId, 'COMMENT_CREATE', c.id, c.createdAt, c.authorId, { commentId: c.id, nodeId: node.id }));
    }
  }
  if (threads.size) {
    const changes = await db.auditLog.findMany({
      where: {
        projectId,
        clearanceLevel: { lte: level },
        entityType: 'comment-thread',
        entityId: { in: [...threads.keys()] },
        action: { in: ['THREAD_RESOLVE', 'THREAD_REOPEN'] },
      },
      select: {
        id: true,
        action: true,
        entityId: true,
        createdAt: true,
        actor: true,
        ...(ctx.interactive ? { reason: true } : {}),
      },
      orderBy: ORDER,
    });
    for (const change of changes) {
      const target = threads.get(change.entityId);
      if (!target || change.createdAt < target.row.createdAt) continue;
      const transition = event(
        docId,
        change.action,
        'audit:' + change.id,
        change.createdAt,
        change.actor,
        target.links,
      );
      // Use this resolution's own note, never a later cycle's reason or the raw audit message.
      if (ctx.interactive && change.action === 'THREAD_RESOLVE' && change.reason) transition.reason = change.reason;
      target.transitions.push(transition);
    }
  }
  return threads;
}

// Resolve the complete parent chain without recursion. Missing, hidden, cyclic
// or cross-node parents invalidate the branch rather than making it a new root.
export function noteIndex(rows) {
  const byId = new Map(rows.map((n) => [n.id, n]));
  const roots = new Map();
  const notes = new Map();
  for (const row of rows) {
    let current = row;
    const path = new Set();
    while (current && !roots.has(current.id) && !path.has(current.id)) {
      path.add(current.id);
      if (current.parentId == null) break;
      const parent = byId.get(current.parentId);
      current = parent && parent.nodeId === row.nodeId && parent.createdAt <= current.createdAt ? parent : null;
    }
    const root = current && (current.parentId == null ? current.id : roots.get(current.id));
    for (const id of path) roots.set(id, root || null);
    if (!root) continue;
    const links = { threadId: root, commentId: row.id, parentCommentId: row.parentId, nodeId: row.nodeId };
    notes.set(row.id, { row, links, nodeId: row.nodeId, transitions: [], version: null });
  }
  return notes;
}

function reviewPayload(audit, projectId, docId) {
  // The review audit stores its links and version alongside free-form details.
  // Only return the explicitly needed structured fields, never the original object.
  let data;
  try {
    data = JSON.parse(audit.newValue);
  } catch {
    return null;
  }
  if (
    !data ||
    typeof data.commentId !== 'string' ||
    (data.projectId != null && data.projectId !== projectId) ||
    (data.documentId != null && data.documentId !== docId) ||
    (data.actor != null && data.actor !== audit.actor) ||
    (data.action != null && data.action !== audit.action.slice('DOCUMENT_REVIEW_'.length).toLowerCase())
  )
    return null;
  const { commentId, parentId, nodeId, legacy, eventId, versionLabel } = data;
  return {
    commentId,
    parentId,
    nodeId,
    legacy: legacy === true,
    eventId,
    version: typeof versionLabel === 'string' && versionLabel.trim() ? versionLabel.trim() : null,
  };
}

async function processComments(db, ctx, targets, threads, events) {
  const { projectId, docId, level } = ctx;
  const nodeIds = [...targets.documentNode.keys()];
  const where = {
    documentId: docId,
    process: { is: { projectId, documentId: docId, clearanceLevel: { lte: level } } },
    OR: [{ nodeId: null }, { nodeId: { in: nodeIds } }],
  };
  const select = { id: true, nodeId: true, createdAt: true, userId: true, ...(ctx.interactive ? { body: true } : {}) };
  const current = (c) => c.nodeId === null || c.createdAt >= targets.documentNode.get(c.nodeId)?.since;
  const qdms = await db.qdmsComment.findMany({ where, select });
  for (const c of qdms) {
    if (current(c))
      events.push(
        event(docId, 'QDMS_COMMENT', c.id, c.createdAt, c.userId, {
          commentId: c.id,
          nodeId: c.nodeId,
          preview: preview(c, c.createdAt),
        }),
      );
  }
  const rows = await db.documentReviewNote.findMany({
    where,
    select: { ...select, parentId: true, resolvedAt: true, resolvedBy: true },
  });
  const notes = noteIndex(rows.filter(current));
  const changes = await db.auditLog.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      entityType: 'spec-document',
      entityId: docId,
      action: { in: REVIEW_ACTIONS },
    },
    select: { id: true, action: true, actor: true, createdAt: true, newValue: true },
    orderBy: ORDER,
  });
  const seen = new Set();
  for (const a of changes) {
    const p = reviewPayload(a, projectId, docId);
    if (!p || (p.legacy && (a.action !== 'DOCUMENT_REVIEW_RESOLVE' || !p.nodeId))) continue;
    const target = (p.legacy ? threads : notes).get(p.commentId);
    if (
      !target ||
      a.createdAt < target.row.createdAt ||
      (p.nodeId !== undefined && p.nodeId !== target.nodeId) ||
      (p.parentId !== undefined && p.parentId !== (target.links.parentCommentId ?? null))
    )
      continue;
    if (a.action === 'DOCUMENT_REVIEW_COMMENT') {
      if (a.actor === target.row.userId) target.version ??= p.version;
      continue;
    }
    // Only root notes can be resolved. A copied audit must not count twice.
    if (target.links.parentCommentId || (p.eventId && seen.has(p.eventId))) continue;
    if (p.eventId) seen.add(p.eventId);
    target.transitions.push(event(docId, a.action, 'audit:' + a.id, a.createdAt, a.actor, target.links, p.version));
  }
  for (const note of notes.values()) {
    const { row, links, version } = note;
    events.push(
      event(
        docId,
        'DOCUMENT_REVIEW_COMMENT',
        row.id,
        row.createdAt,
        row.userId,
        {
          ...links,
          ...context(row.nodeId, row, notes.get(row.parentId)?.row, row.createdAt),
        },
        version,
      ),
    );
    if (!links.parentCommentId) transitions(docId, note, events, true);
  }
}

// The row keeps only the last state. Use the audit trail for all cycles and
// supplement it only when an older installation has no corresponding audit.
function transitions(docId, target, events, review = false) {
  const { row, links, transitions: history } = target;
  const seen = new Set();
  for (const change of history) {
    const key = JSON.stringify([change.action, change.at, change.actorId]);
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(change);
  }
  if (row.resolvedAt && row.resolvedAt >= row.createdAt && !history.some((e) => e.action.endsWith('_RESOLVE'))) {
    const action = review ? 'DOCUMENT_REVIEW_RESOLVE' : 'THREAD_RESOLVE';
    events.push(event(docId, action, 'state:' + row.id, row.resolvedAt, row.resolvedBy, links));
  }
  if (row.reopenedAt && row.reopenedAt >= row.createdAt && !history.some((e) => e.action === 'THREAD_REOPEN')) {
    events.push(event(docId, 'THREAD_REOPEN', 'state:' + row.id, row.reopenedAt, row.reopenedBy, links));
  }
}

export async function commentHistory(
  db,
  { projectId, docId, doc, visibleNodes, canSeeProcess, level, interactive = false },
) {
  if (
    !projectId ||
    !docId ||
    doc?.id !== docId ||
    doc.projectId !== projectId ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > MAX_DATA_LEVEL ||
    level > (currentClearance() ?? MAX_DATA_LEVEL) ||
    doc.clearanceLevel > level
  )
    return [];
  const ctx = { projectId, docId, level, visibleNodes, interactive };
  const targets = await commentPlacements(db, ctx);
  const events = [];
  const threads = await discussions(db, ctx, targets, events);
  if (canSeeProcess === true) await processComments(db, ctx, targets, threads, events);
  for (const thread of threads.values()) transitions(docId, thread, events);
  return events.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
