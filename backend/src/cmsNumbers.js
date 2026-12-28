import { documentClassFor } from './documentClassification.js';
import express from 'express';
import { actorOf, assertPerm, audit, bad, optString, prisma, projectTx, wrap } from './chainCommon.js';
import { currentClearance, MAX_DATA_LEVEL } from './access.js';
import { permits } from './permissions.js';
import { cmsAscii, cmsConfig, cmsExchange, validNumber } from './cmsAdapter.js';

const unavailable = () => bad('CMS yapılandırmasını ve gizlilik sınırını kontrol edin.', 409, 'CMS_NOT_READY');
const required = () => bad('Belge numarasının CMS tahsisini doğrulayın.', 409, 'CMS_ALLOCATION_REQUIRED');
const taken = () => bad('Bu belge numarası kullanılamıyor.', 409, 'CMS_NUMBER_TAKEN');
const denied = () => bad('Belge numarası talep yetkiniz yok.', 403, 'CMS_FORBIDDEN');
const projectFields = { id: true, codePrefix: true, archivedAt: true };
const numberView = (row) => ({
  number: row.number,
  requestId: row.id,
  status: row.status,
  allocationId: row.allocationId,
});

// Resolve again after the project lock. The original role may have been revoked during a CMS call.
async function context(db, req, { level = 1, metadata = false } = {}) {
  const pid = req.params.pid;
  const actor = actorOf(req);
  const project = await db.project.findUnique({ where: { id: pid }, select: projectFields });
  if (!project || (!metadata && project.archivedAt)) throw denied();
  const config = cmsConfig(project);
  if (metadata && !config.enabled) return config;
  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId: pid, userId: actor } },
    select: {
      roleKey: true,
      user: { select: { username: true, roleKey: true, isActive: true } },
    },
  });
  const user = member?.user;
  const key = member?.roleKey ?? user?.roleKey;
  if (!user?.isActive || !key || user.roleKey === 'admin' || key === 'admin') throw denied();
  const role = await db.systemRole.findUnique({ where: { key }, select: { permissions: true, isActive: true } });
  if (!role?.isActive || !permits(role.permissions, 'manage_documents')) throw denied();
  const clearance = Math.min(
    currentClearance() ?? req.auth.clearanceLevel ?? 1,
    req.auth.clearanceLevel ?? MAX_DATA_LEVEL,
  );
  if (
    !metadata &&
    (!config.ready || !Number.isInteger(level) || level < 1 || level > config.maxClearance || level > clearance)
  )
    throw unavailable();
  return { ...config, pid, actor, user, clearance };
}

function checkedNumber(value, ctx) {
  const number = cmsAscii(value);
  if (!validNumber(number, ctx.projectCode, ctx.flexible)) {
    throw bad(
      'Belge numarası 3-100 karakter olmalı; harf, rakam, "-", "_" ve "." kullanılabilir (örn. PRJ-SYS-DOC-018).',
      400,
      'CMS_NUMBER_FORMAT',
    );
  }
  return number;
}

// Match ASCII in the database with locale-independent casing. Legacy Unicode
// numbers need the exact same folding as new claims (including multi-letter
// uppercase mappings). Only matches from the input set leave this check.
async function occupiedNumbers(db, numbers) {
  const candidates = await db.$queryRaw`
    SELECT DISTINCT "documentNumber" COLLATE "C" AS value FROM "Document"
     WHERE (octet_length("documentNumber") <> length("documentNumber")
         OR upper(btrim("documentNumber", ${' \t\n\v\f\r'}) COLLATE "C") = ANY(${numbers}::text[]))`;
  const used = new Set();
  for (const { value } of candidates) {
    const canonical = cmsAscii(value);
    if (numbers.includes(canonical)) used.add(canonical);
  }
  return used;
}

async function occupied(db, number) {
  return (await occupiedNumbers(db, [number])).has(number);
}

async function freeLocally(numbers) {
  if (!numbers.length) return [];
  const used = await occupiedNumbers(prisma, numbers);
  const claims = await prisma.cmsNumberRequest.findMany({
    where: { claimKey: { in: numbers } },
    select: { claimKey: true },
  });
  for (const row of claims) used.add(row.claimKey);
  return numbers.filter((number) => !used.has(number));
}

async function lockNumber(tx, number) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cms-number'), hashtext(${number}))`;
}

function owned(row, ctx) {
  return (
    row &&
    row.projectId === ctx.pid &&
    row.createdBy === ctx.actor &&
    row.clearanceLevel <= ctx.clearance &&
    row.clearanceLevel <= ctx.maxClearance &&
    row.status !== 'used' &&
    row.username === ctx.user.username
  );
}

const STATUS_TR = {
  requesting: 'istendi',
  pending: 'bekliyor',
  allocated: 'tahsis edildi',
  used: 'dokümana bağlandı',
  rejected: 'reddedildi',
};

function log(tx, row) {
  return audit(tx, row.projectId, {
    action: 'CMS_NUMBER_' + row.status.toUpperCase(),
    entityType: 'cms-number',
    entityId: row.id,
    actor: row.createdBy,
    clearanceLevel: row.clearanceLevel,
    textId: row.number,
    message: 'CMS · ' + row.number + ' · ' + (STATUS_TR[row.status] || 'durumu güncellendi'),
    newValue: JSON.stringify({ requestId: row.id, status: row.status, allocationId: row.allocationId }),
  });
}

// Never hold either transaction lock over HTTP. For a lost response the original UUID
// and requester survive restarts. Only an explicit request can send the allocation command.
async function refresh(req, ctx, row, exchange, request = false) {
  if (!owned(row, ctx)) throw required();
  if (row.status === 'requesting' && !request) return row;
  const result = await exchange(row.status === 'requesting' ? 'request' : 'status', {
    ...row,
    requestId: row.id,
    projectCode: ctx.projectCode,
  });
  return projectTx(ctx.pid, async (tx) => {
    const live = await context(tx, req, { level: row.clearanceLevel });
    checkedNumber(row.number, live);
    const current = await tx.cmsNumberRequest.findUnique({ where: { id: row.id } });
    if (!owned(current, live)) throw required();
    if (current.status === 'rejected') return current;
    if (
      current.status === 'allocated' &&
      (result.status !== 'allocated' || current.allocationId !== result.allocationId)
    )
      throw required();
    if (current.status === result.status) return current;
    const saved = await tx.cmsNumberRequest.update({
      where: { id: current.id },
      data: {
        status: result.status,
        allocationId: result.allocationId,
        ...(result.status === 'rejected' ? { claimKey: null } : {}),
      },
    });
    await log(tx, saved);
    return saved;
  });
}

// New numbers can be reserved before a document exists. For edits, also enforce
// the stored classification even if the form is stale or proposes a downgrade.
async function numberContext(db, req, level) {
  const documentId = req.body?.documentId;
  // Authenticate the project role before reporting any project policy details.
  const ctx = await context(db, req, { level: level ?? 1 });
  if (documentId === undefined) {
    const selected = await documentClassFor(db, ctx.pid, level);
    if (selected > ctx.maxClearance || selected > ctx.clearance) throw unavailable();
    return { ctx, level: selected };
  }
  if (typeof documentId !== 'string' || !documentId) throw denied();
  const doc = await db.document.findFirst({
    where: { id: documentId, projectId: ctx.pid },
    select: { clearanceLevel: true },
  });
  if (!doc) throw denied();
  if (doc.clearanceLevel > ctx.maxClearance || doc.clearanceLevel > ctx.clearance) throw unavailable();
  if (level != null && level !== doc.clearanceLevel) await documentClassFor(db, ctx.pid, level);
  return { ctx, level: Math.max(level ?? doc.clearanceLevel, doc.clearanceLevel) };
}

async function requestNumber(req, requestedLevel, exchange) {
  const { pid } = req.params;
  const { ctx, row } = await projectTx(pid, async (tx) => {
    const { ctx, level } = await numberContext(tx, req, requestedLevel);
    const number = checkedNumber(req.body?.number, ctx);
    await lockNumber(tx, number);
    if (await occupied(tx, number)) throw taken();
    const previous = await tx.cmsNumberRequest.findUnique({ where: { claimKey: number } });
    if (previous) {
      if (!owned(previous, ctx)) throw taken();
      return { ctx, row: previous };
    }
    const row = await tx.cmsNumberRequest.create({
      data: {
        projectId: pid,
        number,
        claimKey: number,
        createdBy: ctx.actor,
        username: ctx.user.username,
        clearanceLevel: level,
      },
    });
    await log(tx, row);
    return { ctx, row };
  });
  return numberView(await refresh(req, ctx, row, exchange, true));
}

async function check(req, level, exchange) {
  const { ctx } = await numberContext(prisma, req, level);
  const number = checkedNumber(req.body?.number, ctx);
  const row = await prisma.cmsNumberRequest.findUnique({ where: { claimKey: number } });
  const used = await occupied(prisma, number);
  if (!used && owned(row, ctx)) return numberView(await refresh(req, ctx, row, exchange));
  const result = await exchange('check', {
    projectId: ctx.pid,
    number,
    projectCode: ctx.projectCode,
    suggest: Boolean(row || used || req.body.suggest),
  });
  const status = used || row ? 'taken' : result.status;
  const suggestions = await freeLocally(result.suggestions);
  // Some bridges can only answer availability. Keep the three-character segment,
  // check at most two extra candidates and never automatically reserve either.
  if (!suggestions.length && (status === 'taken' || req.body.suggest)) {
    const variants = ['2', '3', '4']
      .map((n) => number.slice(0, -1) + n)
      .filter((n) => n !== number)
      .slice(0, 2);
    const available = await freeLocally(variants);
    const alternatives = await Promise.all(
      available.map(async (candidate) => {
        try {
          const answer = await exchange('check', {
            projectId: ctx.pid,
            number: candidate,
            projectCode: ctx.projectCode,
            suggest: false,
          });
          return answer.status === 'available' ? candidate : null;
        } catch {
          return null;
        }
      }),
    );
    suggestions.push(...alternatives.filter(Boolean));
  }
  return { number, status, suggestions };
}

export function cmsNumberRouter({ exchange = cmsExchange } = {}) {
  const router = express.Router({ mergeParams: true });
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get(
    '/',
    wrap(async (req, res) => {
      const ctx = await context(prisma, req, { metadata: true });
      if (ctx.enabled) await assertPerm(req, 'manage_documents');
      const requests = ctx.ready
        ? await prisma.cmsNumberRequest.findMany({
            where: {
              projectId: ctx.pid,
              createdBy: ctx.actor,
              username: ctx.user.username,
              clearanceLevel: { lte: Math.min(ctx.maxClearance, ctx.clearance) },
              status: { in: ['requesting', 'pending', 'allocated'] },
            },
            orderBy: { updatedAt: 'desc' },
            take: 30,
          })
        : [];
      res.json({
        enabled: ctx.enabled,
        ready: ctx.ready,
        flexible: ctx.flexible,
        projectCode: ctx.projectCode,
        maxClearance: ctx.maxClearance,
        requests: requests.map(numberView),
      });
    }),
  );
  router.post(
    '/check',
    wrap(async (req, res) => {
      res.json(await check(req, req.body?.clearanceLevel, exchange));
    }),
  );
  router.post(
    '/request',
    wrap(async (req, res) => {
      res.json(await requestNumber(req, req.body?.clearanceLevel, exchange));
    }),
  );
  return router;
}

// Resolve the official receipt immediately before saving. The final transaction
// consumes it exactly once, even when two browser tabs submit concurrently.
export async function prepareCmsNumber(req, level, before = null, exchange = cmsExchange) {
  const raw = optString(req.body?.documentNumber, 'documentNumber', 120) || '';
  if (before && (req.body?.documentNumber === undefined || raw === before.documentNumber)) return null;
  if (before?.cmsNumberRequestId) throw bad('Tahsis edilmiş numara değiştirilemez.', 409, 'CMS_NUMBER_FIXED');
  const project = await prisma.project.findUnique({ where: { id: req.params.pid }, select: projectFields });
  if (!project) throw denied();
  if (!cmsConfig(project).enabled) {
    if (req.body?.cmsRequestId) throw unavailable();
    return { number: raw };
  }
  const effectiveLevel = Math.max(level, before?.clearanceLevel ?? 1);
  const ctx = await context(prisma, req, { level: effectiveLevel });
  const number = checkedNumber(raw, ctx);
  const row = await prisma.cmsNumberRequest.findUnique({ where: { claimKey: number } });
  if (!owned(row, ctx) || row.id !== req.body.cmsRequestId || row.status !== 'allocated') throw required();
  const receipt = await refresh(req, ctx, row, exchange);
  if (receipt.status !== 'allocated') throw required();
  return { number, requestId: row.id, allocationId: receipt.allocationId, level: effectiveLevel };
}

export async function consumeCmsNumber(tx, req, proof, doc = null) {
  if (!proof) return {};
  if (doc?.cmsNumberRequestId) throw required();
  if (!proof.requestId) {
    const canonical = cmsAscii(proof.number);
    if (canonical) {
      await lockNumber(tx, canonical);
      if (await tx.cmsNumberRequest.count({ where: { claimKey: canonical } })) throw taken();
    }
    return { documentNumber: proof.number };
  }
  const ctx = await context(tx, req, { level: Math.max(proof.level, doc?.clearanceLevel || 1) });
  const number = checkedNumber(proof.number, ctx);
  await lockNumber(tx, number);
  if (await occupied(tx, number)) throw taken();
  const result = await tx.cmsNumberRequest.updateMany({
    where: {
      id: proof.requestId,
      createdBy: ctx.actor,
      projectId: ctx.pid,
      username: ctx.user.username,
      number,
      claimKey: number,
      status: 'allocated',
      allocationId: proof.allocationId,
    },
    data: { status: 'used' },
  });
  if (result.count !== 1) throw required();
  await log(tx, await tx.cmsNumberRequest.findUnique({ where: { id: proof.requestId } }));
  return { documentNumber: number, cmsNumberRequestId: proof.requestId };
}
