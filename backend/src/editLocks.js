// ============================================================================
//  editLocks.js — Faz 1 (sahip karari, §8 "Esz. duzenleme"): madde basina
//  KOTUMSER duzenleme kilidi (Polarion tarzi).
//
//  Onay `locked` bayragindan (onaylanmis-dondurulmus kayit) TAMAMEN FARKLIDIR;
//  API'de daima `editLock` / `/lock` adini tasir.
//
//  Kurallar:
//   - Oge: requirement | testcase | documentNode. Ayni anda tek sahip.
//   - POST .../lock: kilidi alir ya da (sahibiyse) yeniler -> { editLock }.
//     Baskasi gecerli kilit tutuyorsa 423 { code:'ITEM_LOCKED', holder }.
//   - DELETE .../lock: sahibi birakir. Proje lideri `?break=1` + gerekce ile
//     baskasinin kilidini kaldirir (LOCK_BREAK denetim satiri).
//   - Hareketsizlikte duser: EDIT_LOCK_TTL_MINUTES (varsayilan 15). Sahibinin
//     her yazmasi (PUT/PATCH) kilidi yeniler.
//   - Sahibinin oturumu iptal edilince (User.tokenVersion artar) ya da hesap
//     pasiflesince kilit GECERSIZDIR (okumada gosterilmez, yazmayi engellemez).
//   - Kilit, iyimser `expectedVersion` denetiminin YERINE degil, EKINE gelir.
//   - Kimse kilit tutmuyorsa yazma serbesttir (kilit istege bagli).
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, actorOf, audit, assertPerm, isProjectLead, reasonOf, authorNameOf } from './chainCommon.js';
import { notify } from './notifications.js';
import { loadItem } from './reviewCommon.js';
import { componentKeyOf } from './dataModel.js';

export const LOCK_ENTITY_TYPES = ['requirement', 'testcase', 'documentNode'];
export const LOCK_LIST_MAX = 1000;

export function lockTtlMs(env = process.env) {
  const m = Number(env.EDIT_LOCK_TTL_MINUTES);
  return (Number.isFinite(m) && m > 0 && m <= 24 * 60 ? m : 15) * 60 * 1000;
}

const view = (l) => (l ? { userId: l.userId, name: l.userName, since: l.acquiredAt, expiresAt: l.expiresAt } : null);

/** Kilit gecerli mi? (sure + sahibin oturum surumu + aktiflik) */
function isLive(lock, now = new Date()) {
  return Boolean(
    lock &&
    lock.expiresAt > now &&
    lock.user &&
    lock.user.isActive !== false &&
    lock.user.tokenVersion === lock.tokenVersion,
  );
}

const USER_SEL = { select: { isActive: true, tokenVersion: true } };

/** Tek ogenin gecerli kilidi (yoksa null). */
export async function liveLock(db, entityType, entityId) {
  const l = await db.editLock.findUnique({
    where: { entityType_entityId: { entityType, entityId } },
    include: { user: USER_SEL },
  });
  return isLive(l) ? l : null;
}

/** Bir projede verilen ogelerin gecerli kilitleri: Map(entityId -> editLock view). */
export async function lockMap(db, pid, entityType, ids = null) {
  const where = { projectId: pid, entityType, expiresAt: { gt: new Date() } };
  if (ids) {
    if (!ids.length) return new Map();
    where.entityId = { in: ids };
  }
  const rows = await db.editLock.findMany({ where, include: { user: USER_SEL }, take: 5000 });
  const out = new Map();
  for (const l of rows) if (isLive(l)) out.set(l.entityId, view(l));
  return out;
}

export const editLockOf = async (db, entityType, entityId) => view(await liveLock(db, entityType, entityId));

const lockedError = (lock) =>
  Object.assign(bad(`Bu madde şu anda "${lock.userName}" tarafından düzenleniyor.`, 423, 'ITEM_LOCKED'), {
    holder: view(lock),
    retryAfterSec: Math.max(1, Math.ceil((new Date(lock.expiresAt) - Date.now()) / 1000)),
  });

/**
 * Yazma yolu denetimi: baskasinin GECERLI kilidi varsa 423 ITEM_LOCKED. Sahibi
 * yaziyorsa kilit yenilenir (hareketsizlik suresi sifirlanir); release=true ise
 * yazmadan sonra birakilir (cagiran `releaseEditLock` ile).
 */
export async function assertEditable(db, entityType, entityId, userId) {
  const l = await liveLock(db, entityType, entityId);
  if (!l) return null;
  if (l.userId !== userId) throw lockedError(l);
  await db.editLock.updateMany({
    where: { id: l.id, userId },
    data: { expiresAt: new Date(Date.now() + lockTtlMs()) },
  });
  return view(l);
}

/** Toplu yazma yolu (batch delete vb.): ogelerden biri baskasinca kilitliyse 423. */
export async function assertEditableMany(db, entityType, ids, userId) {
  if (!ids?.length) return;
  const rows = await db.editLock.findMany({
    where: { entityType, entityId: { in: ids }, expiresAt: { gt: new Date() } },
    include: { user: USER_SEL },
  });
  const other = rows.find((l) => isLive(l) && l.userId !== userId);
  if (other) throw lockedError(other);
}

/** Sahibin kilidini birakir (yoksa sessiz). */
export async function releaseEditLock(db, entityType, entityId, userId) {
  await db.editLock.deleteMany({ where: { entityType, entityId, userId } });
}

// --- Oge cozumleme (gorunurluk + izin) ----------------------------------------
async function resolveItem(req, entityType, entityId) {
  const pid = req.params.pid;
  if (entityType === 'requirement') {
    const r = await prisma.requirement.findFirst({ where: { id: entityId, projectId: pid } });
    if (!r) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    return { component: componentKeyOf('requirement', r.type), label: r.text_id };
  }
  if (entityType === 'testcase') {
    const t = await prisma.testCase.findFirst({ where: { id: entityId, projectId: pid } });
    if (!t) throw bad('Test bulunamadı.', 404, 'NOT_FOUND');
    return { component: componentKeyOf('testcase', t.type), label: t.text_id };
  }
  if (entityType === 'documentNode') {
    const n = await prisma.documentNode.findFirst({
      where: { id: entityId, projectId: pid },
      include: { requirement: { select: { type: true } }, testCase: { select: { type: true } } },
    });
    if (!n) throw bad('Belge düğümü bulunamadı.', 404, 'NOT_FOUND');
    return { node: n, component: null, label: n.heading || n.clauseNo || n.id };
  }
  throw bad(
    `entityType değeri şunlardan biri olmalıdır: ${LOCK_ENTITY_TYPES.join(' | ')}.`,
    400,
    'INVALID_ENTITY_TYPE',
  );
}

async function assertCanLock(req, entityType, item, entityId) {
  const { assertQdmsItemEdit } = await import('./qdmsGuard.js');
  await assertQdmsItemEdit(prisma, req.params.pid, entityType, entityId, req);
  try {
    if (entityType === 'documentNode') return await assertPerm(req, 'manage_documents');
    return await assertPerm(req, 'write', item.component);
  } catch (e) {
    // 07-belge-onayi: belge sahibi kilit alabilir.
    if (e?.status !== 403) throw e;
    const { documentEditGrants } = await import('./documentRounds.js');
    if ((await documentEditGrants(req, req.params.pid, entityType, [entityId])).has(entityId)) return undefined;
    throw e;
  }
}

async function acquire(req, entityType, entityId) {
  const pid = req.params.pid;
  const item = await resolveItem(req, entityType, entityId);
  await assertCanLock(req, entityType, item, entityId);
  const userId = req.auth.userId;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, tokenVersion: true } });
  const expiresAt = new Date(Date.now() + lockTtlMs());
  return prisma.$transaction(async (tx) => {
    // Ayni oge icin esz. alma denemeleri sirali (satir yoksa da).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`editlock:${entityType}:${entityId}`}))`;
    const cur = await tx.editLock.findUnique({
      where: { entityType_entityId: { entityType, entityId } },
      include: { user: USER_SEL },
    });
    if (isLive(cur) && cur.userId !== userId) throw lockedError(cur);
    const fresh = !isLive(cur) || cur.userId !== userId;
    const row = cur
      ? await tx.editLock.update({
          where: { id: cur.id },
          data: {
            projectId: pid,
            userId,
            userName: user?.name || userId,
            tokenVersion: user?.tokenVersion ?? 0,
            expiresAt,
            ...(fresh ? { acquiredAt: new Date() } : {}),
          },
        })
      : await tx.editLock.create({
          data: {
            projectId: pid,
            entityType,
            entityId,
            userId,
            userName: user?.name || userId,
            tokenVersion: user?.tokenVersion ?? 0,
            expiresAt,
          },
        });
    return { editLock: view(row), acquired: fresh };
  });
}

async function release(req, entityType, entityId) {
  const pid = req.params.pid;
  await resolveItem(req, entityType, entityId);
  const userId = req.auth.userId;
  const cur = await liveLock(prisma, entityType, entityId);
  if (!cur) {
    await prisma.editLock.deleteMany({ where: { entityType, entityId } }); // bayat satir
    return { released: false, editLock: null };
  }
  if (cur.userId === userId) {
    await prisma.editLock.deleteMany({ where: { id: cur.id } });
    return { released: true, editLock: null };
  }
  const force = String(req.query.break ?? req.body?.break ?? '') === '1' || req.body?.break === true;
  if (!force) throw lockedError(cur);
  if (!isProjectLead(req))
    throw bad('Başkasının kilidini yalnızca Proje Yürütücüsü kaldırabilir.', 403, 'PROJECT_LEAD_REQUIRED');
  const reason = reasonOf(req, 'Kilit kaldırma gerekçesi');
  await prisma.$transaction(async (tx) => {
    await tx.editLock.deleteMany({ where: { id: cur.id } });
    await audit(tx, pid, {
      action: 'LOCK_BREAK',
      entityType:
        entityType === 'testcase' ? 'testcase' : entityType === 'requirement' ? 'requirement' : 'document-node',
      entityId,
      actor: actorOf(req),
      reason,
      field: 'editLock',
      oldValue: JSON.stringify({ userId: cur.userId, name: cur.userName, since: cur.acquiredAt }),
      message: `Düzenleme kilidi proje lideri tarafından kaldırıldı (sahip: ${cur.userName}).`,
    });
    // Faz 2 (IP-2.3): kilit sahibine bildirim.
    const item = await loadItem(tx, pid, entityType, entityId).catch(() => null);
    if (item) {
      const actorName = await authorNameOf(req);
      await notify(tx, {
        projectId: pid,
        type: 'edit_lock_broken',
        recipients: [cur.userId],
        actorId: actorOf(req),
        actorName,
        item,
        title: `${item.code} üzerindeki düzenleme kilidiniz kaldırıldı (${actorName})`,
        body: reason,
        mailLine: `${item.code} üzerindeki düzenleme kilidiniz Proje Yürütücüsü ${actorName} tarafından kaldırıldı.`,
        target: {
          page: entityType === 'documentNode' ? 'document' : 'item',
          projectId: pid,
          entityType,
          entityId,
          ...(item.documentId ? { documentId: item.documentId } : {}),
        },
      });
    }
  });
  return { released: true, broken: true, editLock: null };
}

// --- Yollar (/api/projects/:pid altinda) --------------------------------------
export function editLockRouter() {
  const r = express.Router({ mergeParams: true });
  const pathFor = [
    ['requirement', '/requirements/:id/lock'],
    ['testcase', '/testcases/:id/lock'],
    ['documentNode', '/spec-documents/:docId/nodes/:id/lock'],
  ];
  for (const [type, path] of pathFor) {
    r.post(
      path,
      wrap(async (req, res) => res.json(await acquire(req, type, String(req.params.id)))),
    );
    r.delete(
      path,
      wrap(async (req, res) => res.json(await release(req, type, String(req.params.id)))),
    );
    r.get(
      path,
      wrap(async (req, res) => {
        await resolveItem(req, type, String(req.params.id));
        res.json({ editLock: await editLockOf(prisma, type, String(req.params.id)) });
      }),
    );
  }
  // Genel bicim: POST /locks { entityType, entityId } ; DELETE /locks/:entityType/:entityId
  r.post(
    '/locks',
    wrap(async (req, res) => {
      const { entityType, entityId } = req.body || {};
      if (!LOCK_ENTITY_TYPES.includes(entityType))
        throw bad(
          `entityType değeri şunlardan biri olmalıdır: ${LOCK_ENTITY_TYPES.join(' | ')}.`,
          400,
          'INVALID_ENTITY_TYPE',
        );
      if (typeof entityId !== 'string' || !entityId) throw bad('entityId alanı zorunludur.', 400, 'INVALID_ID');
      res.json(await acquire(req, entityType, entityId));
    }),
  );
  r.delete(
    '/locks/:entityType/:entityId',
    wrap(async (req, res) => {
      const { entityType, entityId } = req.params;
      if (!LOCK_ENTITY_TYPES.includes(entityType))
        throw bad(
          `entityType değeri şunlardan biri olmalıdır: ${LOCK_ENTITY_TYPES.join(' | ')}.`,
          400,
          'INVALID_ENTITY_TYPE',
        );
      res.json(await release(req, entityType, entityId));
    }),
  );
  // Projedeki gecerli kilitler (yalniz okunabilir ogeler; sinirli liste).
  r.get(
    '/locks',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const rows = await prisma.editLock.findMany({
        where: { projectId: pid, expiresAt: { gt: new Date() } },
        include: { user: USER_SEL },
        orderBy: { acquiredAt: 'asc' },
        take: LOCK_LIST_MAX,
      });
      const live = rows.filter((l) => isLive(l));
      const ids = (t) => live.filter((l) => l.entityType === t).map((l) => l.entityId);
      const [reqs, tests, nodes] = await Promise.all([
        prisma.requirement.findMany({
          where: { projectId: pid, id: { in: ids('requirement') } },
          select: { id: true },
        }),
        prisma.testCase.findMany({ where: { projectId: pid, id: { in: ids('testcase') } }, select: { id: true } }),
        prisma.documentNode.findMany({
          where: { projectId: pid, id: { in: ids('documentNode') } },
          select: { id: true },
        }),
      ]);
      const visible = new Set([...reqs, ...tests, ...nodes].map((x) => x.id));
      res.json({
        ttlMinutes: lockTtlMs() / 60000,
        locks: live
          .filter((l) => visible.has(l.entityId))
          .map((l) => ({ entityType: l.entityType, entityId: l.entityId, editLock: view(l) })),
      });
    }),
  );
  return r;
}
