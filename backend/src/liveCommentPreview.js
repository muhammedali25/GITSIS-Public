import { actorOf, assertPerm, assertUuid, bad, prisma, wrap } from './chainCommon.js';

// One transient room per (project, document, owner). No database write, notification,
// integration event, transcript, or saved draft. The public roster never reads this map.
const rooms = new Map();
const maxIdle = 5500;
const denied = () => bad('Canlı yorum görüntülenemiyor.', 403, 'LIVE_COMMENT_FORBIDDEN');
const roomKey = (pid, doc, owner) => [pid, doc, owner].join(':');

function changed(room) {
  room.rev++;
  for (const notify of room.waiters) notify();
}
function remove(room, actor) {
  if (room.drafts.delete(actor)) changed(room);
}
function maintain() {
  const time = Date.now();
  for (const [key, room] of rooms) {
    if (!room.waiters.size && time - room.lastWatch > 2000) {
      rooms.delete(key);
      continue;
    }
    for (const [actor, d] of room.drafts) if (d.until <= time) remove(room, actor);
  }
}
setInterval(maintain, 500).unref();

function awaitChange(room, res) {
  if (res.destroyed || room.waiters.size >= 12) return Promise.resolve();
  return new Promise((resolve) => {
    function finish() {
      clearTimeout(timer);
      res.off('close', finish);
      room.waiters.delete(finish);
      resolve();
    }
    const timer = setTimeout(finish, 4200);
    room.waiters.add(finish);
    res.once('close', finish);
  });
}
async function ownerOf(pid, id) {
  const doc = await prisma.document.findFirst({ where: { projectId: pid, id }, select: { ownerId: true } });
  if (!doc?.ownerId) throw denied();
  return doc.ownerId;
}
async function canSend(pid, documentId, actor, nodeId, review) {
  const flow = await prisma.qdmsProcess.findFirst({
    where: { projectId: pid, documentId },
    select: {
      stage: true,
      reviewerIds: true,
      controllerIds: true,
      deadlineAt: true,
      localReview: true,
    },
  });
  if (!flow) return !review && !!nodeId;
  if (!review || !flow.localReview || (flow.deadlineAt && flow.deadlineAt.getTime() <= Date.now())) return false;
  const active = flow.stage === 'review' ? flow.reviewerIds : flow.stage === 'control' ? flow.controllerIds : [];
  if (!active.includes(actor)) return false;
  // Preview is ephemeral and owner-only. Only reopen it for an explicit new
  // sharing round. The persisted comment rechecks the live hash under lock.
  const { done, sharedHash } = flow.localReview;
  return !Object.hasOwn(done || {}, actor) || Boolean(sharedHash && sharedHash !== done[actor].contentHash);
}
export function addLivePreview(router, path, visibleNodes, inside) {
  const endpoint = path + '/live-comment';
  router.post(
    endpoint,
    wrap(async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      const pid = req.params.pid;
      const actor = actorOf(req);
      const { documentId: raw, watch, tab, rev, nodeId: target, review, text, ownerId } = req.body || {};
      const documentId = assertUuid(raw);
      await assertPerm(req, 'read');
      const owner = await ownerOf(pid, documentId);
      const key = roomKey(pid, documentId, owner);
      if (watch === true) {
        if (owner !== actor || typeof tab !== 'string') throw denied();
        const viewing = () => inside(pid, documentId, actor, tab);
        if (!viewing()) return res.json({ rev: 0, drafts: [], waiting: true });
        const room = rooms.get(key) || { waiters: new Set(), drafts: new Map(), rev: 0 };
        rooms.set(key, room);
        room.lastWatch = Date.now();
        if (room.waiters.size >= 12) throw bad('Çok fazla açık doküman.', 429, 'RATE_LIMITED');
        if (room.rev === rev) await awaitChange(room, res);
        if (res.destroyed) return;
        if (!viewing()) return res.json({ rev: 0, drafts: [], waiting: true });
        room.lastWatch = Date.now();
        const revision = room.rev;
        const drafts = [...room.drafts.values()].filter(
          (d) => d.until > Date.now() && inside(pid, documentId, d.userId),
        );
        if (!drafts.length) return res.json({ rev: revision, drafts: [] });
        // Recheck the recipient after the wait. Ownership can change while typing.
        const [recipient, allowed, users] = await Promise.all([
          ownerOf(pid, documentId),
          visibleNodes(req, new Set(drafts.map((d) => d.nodeId).filter(Boolean))),
          prisma.user.findMany({
            where: {
              id: { in: drafts.map((d) => d.userId) },
              isActive: true,
              OR: [{ memberships: { some: { projectId: pid } } }, { roleKey: { in: ['admin', 'yonetici'] } }],
            },
            select: { id: true, name: true, username: true },
          }),
        ]);
        if (recipient !== actor) throw denied();
        if (!viewing()) return res.json({ rev: 0, drafts: [], waiting: true });
        const names = new Map(users.map((u) => [u.id, u.name || u.username]));
        return res.json({
          rev: revision,
          drafts: drafts
            .filter(
              (d) =>
                room.drafts.get(d.userId) === d &&
                names.has(d.userId) &&
                (!d.nodeId || allowed.get(d.nodeId) === documentId),
            )
            .map((d) => ({ userId: d.userId, name: names.get(d.userId), nodeId: d.nodeId, text: d.text })),
        });
      }
      if (
        actor === owner ||
        ownerId !== owner ||
        typeof text !== 'string' ||
        text.length > (review === true ? 2000 : 5000)
      )
        throw denied();
      const room = rooms.get(key);
      if (!room) return res.status(204).end();
      if (!text.trim()) {
        remove(room, actor);
        return res.status(204).end();
      }
      const nodeId = target == null ? null : assertUuid(target);
      if (!inside(pid, documentId, actor) || !inside(pid, documentId, owner)) return res.status(204).end();
      if (nodeId && (await visibleNodes(req, new Set([nodeId]))).get(nodeId) !== documentId) throw denied();
      if (!(await canSend(pid, documentId, actor, nodeId, review === true))) throw denied();
      room.drafts.set(actor, { nodeId, userId: actor, text, until: Date.now() + maxIdle });
      changed(room);
      res.status(204).end();
    }),
  );
}
