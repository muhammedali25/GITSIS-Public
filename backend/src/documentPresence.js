import { actorOf, assertPerm, assertUuid, bad, prisma, wrap } from './chainCommon.js';
import { readableTypes } from './specDocuments.js';
import { addLivePreview } from './liveCommentPreview.js';

// Short leases, per server process. No drafts, keystrokes or browsing history.
// The connection id is random per mount and always scoped to the authenticated actor.
const TTL = 16000;
const entries = new Map();
function expire(now) {
  for (const [key, value] of entries) if (value.until <= now) entries.delete(key);
}
setInterval(() => expire(Date.now()), TTL).unref();

function record(pid, actor, body, activity) {
  const tab = String(body?.tab || '');
  const seq = body?.seq;
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(tab) || !Number.isSafeInteger(seq) || seq < 1)
    throw bad('Geçersiz oturum.', 400, 'INVALID_FIELD');
  const key = [pid, actor, tab].join(':');
  if (entries.get(key)?.seq >= seq) return;
  expire(Date.now());
  const own = [...entries].filter(([, v]) => v.actor === actor);
  if (!entries.has(key) && own.length >= 12) entries.delete(own[0][0]);
  entries.delete(key);
  // Retain a short-lived tombstone so a slow heartbeat cannot undo a leave.
  entries.set(key, { pid, actor, seq, until: Date.now() + TTL, ...activity });
}

async function visibleNodes(req, nodes) {
  if (!nodes.size) return new Map();
  const types = await readableTypes(req);
  const rows = await prisma.documentNode.findMany({
    where: {
      projectId: req.params.pid,
      id: { in: [...nodes] },
      AND: [
        { OR: [{ requirementId: null }, { requirement: { type: { in: types.req } } }] },
        { OR: [{ testCaseId: null }, { testCase: { type: { in: types.test } } }] },
      ],
    },
    select: { id: true, documentId: true },
  });
  return new Map(rows.map((n) => [n.id, n.documentId]));
}

async function roster(req, documentId) {
  const pid = req.params.pid;
  const now = Date.now();
  const last = new Map();
  for (const e of entries.values()) {
    if (e.pid !== pid || e.until <= now || !e.documentId || (documentId && e.documentId !== documentId)) continue;
    last.set(e.documentId + ':' + e.actor, e);
  }
  const active = [...last.values()];
  if (!active.length) return [];
  const [docs, users, nodes] = await Promise.all([
    prisma.document.findMany({
      where: { projectId: pid, id: { in: [...new Set(active.map((e) => e.documentId))] } },
      select: { id: true, ownerId: true },
    }),
    prisma.user.findMany({
      where: {
        id: { in: [...new Set(active.map((e) => e.actor))] },
        isActive: true,
        OR: [{ memberships: { some: { projectId: pid } } }, { roleKey: { in: ['admin', 'yonetici'] } }],
      },
      select: { id: true, name: true, username: true },
    }),
    visibleNodes(req, new Set(active.map((e) => e.nodeId).filter(Boolean))),
  ]);
  const readable = new Map(docs.map((d) => [d.id, d.ownerId]));
  const names = new Map(users.map((u) => [u.id, u.name || u.username]));
  return active
    .flatMap((e) => {
      if (!readable.has(e.documentId) || !names.has(e.actor)) return [];
      // Navigation uses only authorized row identifiers. The roster has no preview data.
      const visible = !e.nodeId || nodes.get(e.nodeId) === e.documentId;
      const allowed = visible && (e.mode !== 'edit' || readable.get(e.documentId) === e.actor);
      const mode = allowed && (documentId || e.mode === 'comment' || e.mode === 'edit') ? e.mode : 'read';
      const peer = { documentId: e.documentId, userId: e.actor, name: names.get(e.actor), mode };
      if (allowed && (documentId || mode === 'edit' || mode === 'comment')) peer.nodeId = e.nodeId;
      return [peer];
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'tr') || a.userId.localeCompare(b.userId));
}

export function addPresenceRoutes(router) {
  const path = '/document-presence';
  addLivePreview(router, path, visibleNodes, (pid, id, user, tab) => {
    const active = (e) =>
      e?.pid === pid &&
      e.documentId === id &&
      e.actor === user &&
      e.until > Date.now() &&
      !['history', 'table'].includes(e.mode);
    if (tab !== undefined) return active(entries.get([pid, user, tab].join(':')));
    return [...entries.values()].some(active);
  });
  router.get(
    path,
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      res.set('Cache-Control', 'no-store').json({ people: await roster(req, null) });
    }),
  );
  router.post(
    path,
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      const pid = req.params.pid;
      const actor = actorOf(req);
      const body = req.body;
      res.set('Cache-Control', 'no-store');
      if (body?.leave === true) {
        record(pid, actor, body, null);
        return res.status(204).end();
      }
      const documentId = assertUuid(body?.documentId);
      const nodeId = body.nodeId ? assertUuid(body.nodeId) : null;
      const mode = ['comment', 'history', 'table', 'edit'].includes(body.mode) ? body.mode : 'read';
      const doc = await prisma.document.findFirst({
        where: { projectId: pid, id: documentId },
        select: { id: true, ownerId: true },
      });
      if (!doc) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const allowed = !nodeId || (await visibleNodes(req, new Set([nodeId]))).get(nodeId) === documentId;
      record(pid, actor, body, {
        documentId,
        nodeId: allowed ? nodeId : null,
        mode: allowed && (mode !== 'edit' || doc.ownerId === actor) ? mode : 'read',
      });
      res.json({ people: await roster(req, documentId) });
    }),
  );
}
