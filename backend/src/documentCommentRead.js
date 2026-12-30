import { workflowEnabled } from './qdmsJournal.js';
import { currentClearance, getScopeValue, MAX_DATA_LEVEL } from './access.js';
import { permits } from './permissions.js';
import { effectiveRoleKey } from './projectRoles.js';
import {
  historyDigest,
  historyFilters,
  historyNames,
  historyPage,
  mayReadProcess,
  visibleNodes,
} from './documentHistory.js';
import { commentPlacements, commentTargetIds, legacyComments, noteIndex } from './documentHistoryComments.js';

// Check ancestors before applying itemId. A missing or cyclic parent must not
// turn a nested item into a readable root.
function selectedNodes(rows, itemId) {
  const nodes = new Map(rows.map((n) => [n.id, n]));
  const known = new Map();
  return rows.filter((node) => {
    if (itemId && ![node.id, node.requirementId, node.testCaseId].includes(itemId)) return false;
    const path = new Set();
    let id = node.id;
    while (id != null && !known.has(id) && !path.has(id)) {
      path.add(id);
      const n = nodes.get(id);
      if (!n || (n.kind === 'requirement' && !n.requirementId) || (n.kind === 'testItem' && !n.testCaseId)) break;
      id = n.parentNodeId;
    }
    const visible = id == null || known.get(id) === true;
    for (const key of path) known.set(key, visible);
    return visible;
  });
}

function candidate(source, row, documentId, node, links = {}) {
  return {
    id: historyDigest([source, row.id]),
    source,
    documentId,
    nodeId: node?.id ?? null,
    itemId: node?.requirementId ?? node?.testCaseId ?? node?.id ?? null,
    threadId: links.threadId ?? null,
    commentId: row.id,
    parentCommentId: links.parentCommentId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.editedAt ?? null,
    resolved: links.resolved ?? null,
    resolvedAt: links.resolvedAt ?? null,
  };
}

async function discussions(db, { projectId, level }, docId, targets, rows) {
  if (!targets.documentNode.size) return;
  const ids = commentTargetIds(targets);
  const threads = await db.commentThread.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      OR: Object.entries(ids).map(([entityType, list]) => ({ entityType, entityId: { in: list } })),
      comments: { none: { projectId: { not: projectId } } },
    },
    select: {
      id: true,
      entityType: true,
      entityId: true,
      createdAt: true,
      status: true,
      resolvedAt: true,
      comments: {
        where: { projectId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, createdAt: true, editedAt: true, deletedAt: true },
      },
    },
  });
  for (const thread of threads) {
    const node = targets[thread.entityType].get(thread.entityId);
    // Keep tombstones in the ordering until the real root has been checked.
    const root = thread.comments[0];
    if (!node || !root || root.deletedAt || thread.createdAt < node.since || root.createdAt < node.since) continue;
    const resolved = thread.status === 'resolved';
    for (const row of thread.comments) {
      if (row.deletedAt) continue;
      rows.push(
        candidate('thread', row, docId, node, {
          threadId: thread.id,
          parentCommentId: row === root ? null : root.id,
          resolved,
          resolvedAt: resolved ? thread.resolvedAt : null,
        }),
      );
    }
  }
  for (const row of await legacyComments(db, { projectId, level }, ids)) {
    const node = targets[row.entityType].get(row.entityId);
    if (node && row.createdAt >= node.since) rows.push(candidate('legacy', row, docId, node));
  }
}

// Full review text follows the workflow panel's roster, stage and round gates.
// A grant to read document history alone never confers access to these bodies.
async function processComments(db, cfg, perms, doc, targets, itemId, rows) {
  if (doc.cloudUrl || (itemId && !targets.documentNode.size)) return;
  const { projectId, level, userId, membershipId } = cfg;
  const process = { projectId, documentId: doc.id, clearanceLevel: { lte: level } };
  // localReview also holds snapshots and an internal journal. Project only
  // the round boundary and whether the caller belongs to the active roster.
  const [flow] = await db.$queryRaw`
    SELECT stage, jsonb_typeof("localReview") AS kind, "localReview"->'firstRound' AS "firstRound",
           (${userId} = ANY("reviewerIds") OR ${userId} = ANY("controllerIds")
             OR ${userId} = "approverId" OR ${userId} = "publisherId") AS participant
    FROM "QdmsProcess"
    WHERE "projectId" = ${projectId} AND "documentId" = ${doc.id} AND "clearanceLevel" <= ${level}`;
  if (!flow || ![null, 'null', 'object'].includes(flow.kind)) return;
  const local = flow.kind === 'object';
  if (local && flow.stage === 'draft') return;
  if (doc.ownerId !== userId && !flow.participant) {
    if (!local || !['approved', 'published'].includes(flow.stage)) return;
    const member = await db.projectMember.findFirst({
      where: { id: membershipId, projectId, userId },
      select: { roleKey: true, user: { select: { roleKey: true } } },
    });
    if (effectiveRoleKey(member, member?.user) !== 'configuration_manager') return;
  }
  if (!(await mayReadProcess(db, doc, cfg, perms))) return;
  const byNode = targets.documentNode;
  const where = {
    documentId: doc.id,
    process: { is: process },
    OR: [...(itemId ? [] : [{ nodeId: null }]), { nodeId: { in: [...byNode.keys()] } }],
  };
  const select = { id: true, nodeId: true, createdAt: true };
  const current = (c) => c.nodeId === null || c.createdAt >= byNode.get(c.nodeId)?.since;
  if (!local) {
    const comments = await db.qdmsComment.findMany({ where, select });
    for (const c of comments) {
      if (current(c)) rows.push(candidate('qdms', c, doc.id, byNode.get(c.nodeId)));
    }
    return;
  }
  const firstRound = flow.firstRound ?? 0;
  if (!Number.isInteger(firstRound) || firstRound < 0) return;
  const notes = await db.documentReviewNote.findMany({
    where: { ...where, round: { gte: firstRound } },
    select: { ...select, parentId: true, resolvedAt: true },
  });
  const index = noteIndex(notes.filter(current));
  const verifications = new Map();
  if (workflowEnabled(cfg) && index.size) {
    const checks = await db.$queryRaw`SELECT c.key, c.value->>'status' AS status,
       c.value->>'assigneeId' AS "assigneeId", c.value->>'hash' AS hash
       FROM "QdmsProcess" q CROSS JOIN LATERAL jsonb_each(q."localReview"->'checks') c
       WHERE q."projectId"=${projectId} AND q."documentId"=${doc.id}
         AND q."clearanceLevel"<=${level} AND c.key=ANY(${[...index.keys()]}::text[])`;
    for (const row of checks) verifications.set(row.key, row);
  }
  for (const { row, links } of index.values()) {
    const { resolvedAt } = index.get(links.threadId).row;
    const item = candidate('review', row, doc.id, byNode.get(row.nodeId), {
      ...links,
      resolved: resolvedAt != null,
      resolvedAt,
    });
    if (workflowEnabled(cfg)) {
      const check = verifications.get(links.threadId);
      item.verification = {
        status: resolvedAt ? 'resolved' : (check?.status ?? 'open'),
        ...(cfg.authorIds === true && { assigneeId: check?.assigneeId ?? null }),
        contentHash: check?.hash ?? null,
      };
    }
    rows.push(item);
  }
}

// Only materialize text for the authorized page, in the same read snapshot.
// Neither edits, anchors, deletion reasons nor resolution messages are selected.
async function fillPage(db, { projectId, level, authorIds }, documentId, page) {
  const process = { is: { projectId, documentId, clearanceLevel: { lte: level } } };
  const sources = {
    thread: [
      db.threadComment,
      { projectId, deletedAt: null, thread: { is: { projectId, clearanceLevel: { lte: level } } } },
    ],
    legacy: [db.comment, { projectId, clearanceLevel: { lte: level } }],
    review: [db.documentReviewNote, { documentId, process }],
    qdms: [db.qdmsComment, { documentId, process }],
  };
  const authors = new Map();
  for (const [source, [model, where]] of Object.entries(sources)) {
    const group = page.items.filter((item) => item.source === source);
    if (!group.length) continue;
    const field = source === 'legacy' ? 'text' : 'body';
    const actor = source === 'thread' || source === 'legacy' ? 'authorId' : 'userId';
    const records = await model.findMany({
      where: { ...where, id: { in: group.map((item) => item.commentId) } },
      select: { id: true, [actor]: true, [field]: true },
    });
    const byId = new Map(records.map((row) => [row.id, row]));
    for (const item of group) {
      const row = byId.get(item.commentId);
      if (!row) continue;
      item.body = row[field];
      authors.set(item.id, row[actor]);
    }
  }
  page.items = page.items.filter((item) => typeof item.body === 'string');
  const names = await historyNames(db, [...authors.values()]);
  for (const item of page.items) {
    const author = authors.get(item.id);
    item.author = names.get(author) ?? null;
    if (authorIds === true && level === 1) item.authorId = names.has(author) ? author : null;
  }
  return page;
}

export async function readDocumentComments(db, cfg, perms, docId, query = {}) {
  const { projectId, level, userId, membershipId } = cfg ?? {};
  const reader = getScopeValue('readerId');
  if (
    cfg?.scope !== 'content' ||
    cfg.comments !== true ||
    !permits(perms, 'read') ||
    !projectId ||
    !userId ||
    !membershipId ||
    (reader != null && reader !== userId) ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > MAX_DATA_LEVEL ||
    level > (currentClearance() ?? MAX_DATA_LEVEL)
  )
    return { status: 403 };
  const params = historyFilters(query, true);
  if (!params || !docId) return { status: 400 };
  const binding = historyDigest(['document-comments', projectId, docId, userId, membershipId, level, params.itemId]);
  if (params.after && !params.after.endsWith('.' + binding)) return { status: 400 };
  const doc = await db.document.findFirst({
    where: { id: docId, projectId, clearanceLevel: { lte: level } },
    select: { id: true, projectId: true, ownerId: true, clearanceLevel: true, cloudUrl: true },
  });
  if (!doc) return { status: 404 };
  const nodes = await db.documentNode.findMany({
    where: visibleNodes(cfg, perms, docId),
    select: { id: true, parentNodeId: true, requirementId: true, testCaseId: true, kind: true },
  });
  const targets = await commentPlacements(db, {
    projectId,
    docId,
    level,
    visibleNodes: selectedNodes(nodes, params.itemId),
  });
  const rows = [];
  await discussions(db, cfg, docId, targets, rows);
  await processComments(db, cfg, perms, doc, targets, params.itemId, rows);
  const page = historyPage(rows, params, binding, 'createdAt');
  return { data: await fillPage(db, cfg, docId, page) };
}
