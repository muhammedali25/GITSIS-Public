// ============================================================================
//  comments.js  —  Eski duz YORUM uclari (geriye uyumluluk cephesi).
//
//  Faz 2 (IP-2.2): yorumlar artik zincirlidir (threads.js: CommentThread +
//  ThreadComment). Bu router eski sozlesmeyi ayni yanit bicimiyle korur ve
//  zincir tablolarina yazar/okur:
//    GET    /?entityType=&entityId=  -> o kaydin TUM zincirlerindeki yorumlar
//                                       (silinmemis), kronolojik
//    GET    /                        -> projenin okunabilir tum yorumlari (<= 5000)
//    POST   /                        -> yeni zincir; `parentId` (bir yorum
//                                       kimligi) verilirse o yorumun zincirine YANIT
//    PATCH  /:commentId              -> duzelt (yalniz yazan; gecmis tutulur)
//    DELETE /:commentId              -> mezar tasli silme (ZORUNLU gerekce; yazan
//                                       ya da proje lideri)
//  Yanit satiri: { id, projectId, entityType, entityId, authorId, authorName,
//  authorRole, text, createdAt, clearanceLevel, threadId, parentId, editedAt }.
//  Yorumlar onay surecinin PARCASI DEGILDIR (durum/onay/kilit degismez).
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, reasonOf } from './chainCommon.js';
import { loadItem, assertItemReadable, loadReadableItems } from './reviewCommon.js';
import { createThreadTx, addCommentTx, editCommentTx, deleteCommentTx } from './threads.js';

const router = express.Router({ mergeParams: true });
const LEGACY_TYPES = ['requirement', 'testcase', 'glossary', 'documentNode'];
const LIST_MAX = 5000;

const legacyView = (thread, c, rootId) => ({
  id: c.id,
  projectId: thread.projectId,
  entityType: thread.entityType,
  entityId: thread.entityId,
  authorId: c.authorId,
  authorName: c.authorName,
  authorRole: c.authorRole,
  text: c.body,
  createdAt: c.createdAt,
  clearanceLevel: thread.clearanceLevel,
  threadId: thread.id,
  parentId: rootId && rootId !== c.id ? rootId : null,
  editedAt: c.editedAt,
});

async function flatten(threads) {
  const out = [];
  for (const t of threads) {
    const sorted = [...t.comments].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    const rootId = sorted[0]?.id ?? null;
    for (const c of sorted) if (!c.deletedAt) out.push(legacyView(t, c, rootId));
  }
  return out.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

function typeOf(v) {
  if (!LEGACY_TYPES.includes(v)) throw bad('entityType değeri geçersiz.', 400, 'INVALID_ENTITY_TYPE');
  return v;
}

router.get(
  '/',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { entityType, entityId } = req.query || {};
    if (entityType || entityId) {
      if (!entityType || !entityId) throw bad('entityType ve entityId birlikte verilmelidir.', 400, 'INVALID_FIELD');
      const item = await loadItem(prisma, pid, typeOf(String(entityType)), String(entityId));
      await assertItemReadable(req, item);
      const threads = await prisma.commentThread.findMany({
        where: { projectId: pid, entityType: item.entityType, entityId: item.entityId },
        include: { comments: true },
        take: LIST_MAX,
      });
      return res.json(await flatten(threads));
    }
    const threads = await prisma.commentThread.findMany({
      where: { projectId: pid, entityType: { not: 'hazard' } },
      include: { comments: true },
      orderBy: { lastActivityAt: 'desc' },
      take: LIST_MAX,
    });
    const items = await loadReadableItems(req, pid, threads);
    res.json((await flatten(threads.filter((t) => items.has(`${t.entityType}:${t.entityId}`)))).slice(0, LIST_MAX));
  }),
);

router.post(
  '/',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const b = req.body || {};
    const text = String(b.text ?? '').trim();
    if (!text) throw bad('Yorum metni boş olamaz.', 400, 'INVALID_FIELD');
    if (text.length > 5000) throw bad('Yorum en fazla 5.000 karakter olabilir.', 400, 'INVALID_FIELD');
    if (text.includes('\u0000')) throw bad('Yorum geçersiz bir karakter (NUL) içeriyor.', 400, 'INVALID_FIELD');
    if (b.parentId) {
      const parent = await prisma.threadComment.findFirst({ where: { id: String(b.parentId), projectId: pid } });
      if (!parent) throw bad('Yanıtlanan yorum bulunamadı.', 404, 'COMMENT_NOT_FOUND');
      const thread = await prisma.commentThread.findFirst({
        where: { id: parent.threadId, projectId: pid },
        include: { comments: true },
      });
      if (!thread || thread.entityType === 'hazard')
        throw bad('Yanıtlanan yorum bulunamadı.', 404, 'COMMENT_NOT_FOUND');
      const item = await loadItem(prisma, pid, thread.entityType, thread.entityId);
      await assertItemReadable(req, item);
      const c = await projectTx(pid, (tx) =>
        addCommentTx(tx, req, pid, thread, item, { body: text, mentions: b.mentions }),
      );
      const rootId = [...thread.comments].sort((x, y) => x.createdAt - y.createdAt)[0]?.id;
      return res.status(201).json(legacyView(thread, c, rootId));
    }
    const item0 = await loadItem(prisma, pid, typeOf(b.entityType), b.entityId);
    await assertItemReadable(req, item0);
    const { thread, comment } = await projectTx(pid, async (tx) =>
      createThreadTx(tx, req, pid, await loadItem(tx, pid, item0.entityType, item0.entityId), {
        body: text,
        mentions: b.mentions,
      }),
    );
    res.status(201).json(legacyView(thread, comment, comment.id));
  }),
);

async function loadOwn(req) {
  const pid = req.params.pid;
  const c = await prisma.threadComment.findFirst({ where: { id: String(req.params.commentId), projectId: pid } });
  if (!c) throw bad('Yorum bulunamadı.', 404, 'COMMENT_NOT_FOUND');
  const thread = await prisma.commentThread.findFirst({
    where: { id: c.threadId, projectId: pid },
    include: { comments: true },
  });
  if (!thread || thread.entityType === 'hazard') throw bad('Yorum bulunamadı.', 404, 'COMMENT_NOT_FOUND');
  const item = await loadItem(prisma, pid, thread.entityType, thread.entityId);
  await assertItemReadable(req, item);
  const rootId = [...thread.comments].sort((x, y) => x.createdAt - y.createdAt)[0]?.id;
  return { thread, item, comment: c, rootId };
}

router.patch(
  '/:commentId',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { thread, item, comment, rootId } = await loadOwn(req);
    const u = await projectTx(pid, (tx) =>
      editCommentTx(tx, req, pid, thread, item, comment, { body: req.body?.text, mentions: req.body?.mentions }),
    );
    res.json(legacyView(thread, u, rootId));
  }),
);

router.delete(
  '/:commentId',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const { thread, item, comment } = await loadOwn(req);
    const reason = reasonOf(req);
    await projectTx(pid, (tx) => deleteCommentTx(tx, req, pid, thread, item, comment, reason));
    res.json({ ok: true });
  }),
);

export default router;
