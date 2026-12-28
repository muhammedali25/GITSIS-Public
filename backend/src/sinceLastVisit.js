// ============================================================================
//  sinceLastVisit.js — Adim 12 (sozlesme 19 §6): "son girisinizden beri".
//    GET  /api/projects/:pid/since-last-visit?since=&limit=
//    POST /api/projects/:pid/mark-visited
//    GET  /api/me/since-last-visit                 (projelerim: yalniz sayilar)
//
//  Kullanici + proje basina son gorulme zamani `ProjectVisit` tablosunda (kucuk;
//  icerik yok). Ziyaret isaretlenirken gorev kutusu sayilari (inbox.js computeWork)
//  da saklanir; sonraki cagri "bekleyen isler farki"ni bu sayilara gore verir.
//
//  Icerik yine gizlilik + okuma izni suzgecli (HAM SQL, kendi kosullari):
//   * yeni ve degisen dokumanlar: baskasinin actigi ya da degistirdigi (istek kapsamli Prisma)
//   * degisen ogeler: sahibi (author) / izledigi (Watch) / atandigi ogeler, baskasinin
//     yazdigi ItemVersion satirlari (since sonrasi), cop kutusu haric
//   * yeni bulgular: bu ogelerde ya da moderatoru oldugum kampanyalarda, baskasinin
//   * yeni baseline'lar: gorunur baseline'lar (+ imzaci oldugum ve imzalamadigim)
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { userPermissions, allowedTypes } from './permissions.js';
import { computeWork } from './inbox.js';
import { myProjectRows } from './reviewCommon.js';
import { getModel, setCurrentModel } from './dataModel.js';
import { resolveActorNames } from './actorNames.js';
import { DOCUMENT_MANAGER_ROLES } from './documentRounds.js';
import { activityActor, DOCUMENT_ACTIVITY_ACTIONS, processReadable } from './overview.js';
import { activeRoleMap, projectRolePermissions } from './projectRoles.js';

const S = Prisma.sql;
const arr = (list) => (list.length ? S`ARRAY[${Prisma.join(list)}]::text[]` : S`ARRAY[]::text[]`);
const DEFAULT_WINDOW_DAYS = 7;
const MAX_LIMIT = 200;

function sinceOf(query, visit) {
  if (query.since) {
    const d = new Date(String(query.since));
    if (Number.isNaN(d.getTime())) throw bad('since geçerli bir tarih olmalı (ISO 8601).', 400, 'INVALID_FIELD');
    return { since: d, source: 'query' };
  }
  if (visit?.lastVisitAt) return { since: visit.lastVisitAt, source: 'lastVisit' };
  return { since: new Date(Date.now() - DEFAULT_WINDOW_DAYS * 86400000), source: 'default' };
}

/** Ilgilendigim ogeler kosulu (e = Requirement | TestCase). */
function mineCond(kind, userId, names) {
  const assign =
    kind === 'requirement'
      ? S`EXISTS (SELECT 1 FROM "RequirementAssignee" ra WHERE ra."requirementId" = e.id AND ra."userId" = ${userId})`
      : S`EXISTS (SELECT 1 FROM "TestCaseAssignee" ta WHERE ta."testCaseId" = e.id AND ta."userId" = ${userId})`;
  const watch = S`EXISTS (SELECT 1 FROM "Watch" w WHERE w."userId" = ${userId} AND w."entityType" = ${kind} AND w."entityId" = e.id)`;
  const own = S`lower(COALESCE(e.author, '')) = ANY(${arr(names)})`;
  return { assign, watch, own };
}

async function changedItems(ctx, kind, since, limit) {
  const { pid, level, userId, names } = ctx;
  const table = Prisma.raw(kind === 'requirement' ? '"Requirement"' : '"TestCase"');
  const types = arr(kind === 'requirement' ? ctx.reqTypes : ctx.testTypes);
  const m = mineCond(kind, userId, names);
  return prisma.$queryRaw`
    SELECT e.id, e.text_id AS code, e.title, e.type, e.version, ${kind} AS "entityType",
           lv."changedAt", lv."changedBy", u.name AS "changedByName", lv.n::int AS changes,
           ${m.assign} AS assigned, ${m.watch} AS watching, ${m.own} AS owner,
           count(*) OVER () AS total
    FROM ${table} e
    CROSS JOIN LATERAL (
      SELECT max(v."changedAt") AS "changedAt", count(*) AS n,
             (array_agg(v."changedBy" ORDER BY v."changedAt" DESC))[1] AS "changedBy"
      FROM "ItemVersion" v
      WHERE v."projectId" = ${pid} AND v."itemKind" = ${kind} AND v."itemId" = e.id AND v."changedAt" > ${since}
        AND v."clearanceLevel" <= ${level} AND v."changedBy" IS DISTINCT FROM ${userId}
    ) lv
    LEFT JOIN "User" u ON u.id = lv."changedBy"
    WHERE e."projectId" = ${pid} AND e."deletedAt" IS NULL AND e."clearanceLevel" <= ${level} AND e.type = ANY(${types})
      AND lv.n > 0 AND (${m.assign} OR ${m.watch} OR ${m.own})
    ORDER BY lv."changedAt" DESC, e.id LIMIT ${limit}`;
}

async function newFindings(ctx, since, limit) {
  const { pid, level, userId, names } = ctx;
  return prisma.$queryRaw`
    SELECT f.id, 'BLG-' || f.seq AS code, f.severity, f.type AS "findingType", f.status, f."authorName", f."createdAt",
           f."entityType", f."entityId", f."campaignId", COALESCE(e.text_id, t.text_id) AS "itemCode",
           c."moderatorId" = ${userId} AS moderator, count(*) OVER () AS total
    FROM "ReviewFinding" f
    JOIN "ReviewCampaign" c ON c.id = f."campaignId" AND c."projectId" = f."projectId"
    LEFT JOIN "Requirement" e ON f."entityType" = 'requirement' AND e.id = f."entityId" AND e."projectId" = f."projectId"
    LEFT JOIN "TestCase" t ON f."entityType" = 'testcase' AND t.id = f."entityId" AND t."projectId" = f."projectId"
    WHERE f."projectId" = ${pid} AND f."createdAt" > ${since} AND f."clearanceLevel" <= ${level}
      AND c."clearanceLevel" <= ${level}
      AND f."authorId" <> ${userId}
      AND (
        (e.id IS NOT NULL AND e."deletedAt" IS NULL AND e."clearanceLevel" <= ${level} AND e.type = ANY(${arr(ctx.reqTypes)}))
        OR (t.id IS NOT NULL AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level} AND t.type = ANY(${arr(ctx.testTypes)}))
        OR (f."entityType" = 'documentNode' AND ${ctx.readGeneral} AND EXISTS (
          SELECT 1 FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
          WHERE n.id = f."entityId" AND n."projectId" = ${pid} AND n."clearanceLevel" <= ${level} AND d."clearanceLevel" <= ${level}
            AND (n."requirementId" IS NULL OR EXISTS (SELECT 1 FROM "Requirement" nr WHERE nr.id = n."requirementId"
              AND nr."projectId" = ${pid} AND nr."deletedAt" IS NULL AND nr."clearanceLevel" <= ${level} AND nr.type = ANY(${arr(ctx.reqTypes)})))
            AND (n."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" nt WHERE nt.id = n."testCaseId"
              AND nt."projectId" = ${pid} AND nt."deletedAt" IS NULL AND nt."clearanceLevel" <= ${level} AND nt.type = ANY(${arr(ctx.testTypes)})))
        ))
      )
      AND (c."moderatorId" = ${userId}
        OR (e.id IS NOT NULL AND (${S`EXISTS (SELECT 1 FROM "RequirementAssignee" ra WHERE ra."requirementId" = e.id AND ra."userId" = ${userId})`}
            OR EXISTS (SELECT 1 FROM "Watch" w WHERE w."userId" = ${userId} AND w."entityType" = 'requirement' AND w."entityId" = e.id)
            OR lower(COALESCE(e.author, '')) = ANY(${arr(names)})))
        OR (t.id IS NOT NULL AND (${S`EXISTS (SELECT 1 FROM "TestCaseAssignee" ta WHERE ta."testCaseId" = t.id AND ta."userId" = ${userId})`}
            OR EXISTS (SELECT 1 FROM "Watch" w WHERE w."userId" = ${userId} AND w."entityType" = 'testcase' AND w."entityId" = t.id)
            OR lower(COALESCE(t.author, '')) = ANY(${arr(names)}))))
    ORDER BY f."createdAt" DESC LIMIT ${limit}`;
}

async function newBaselines(ctx, since, limit) {
  const { pid, level, userId } = ctx;
  return prisma.$queryRaw`
    SELECT s.id, s.name, s.label, s.scope, s."documentId", s."documentVersionLabel", s."createdAt",
           d.code AS "documentCode",
           EXISTS (SELECT 1 FROM "BaselineSignatory" g WHERE g."snapshotId" = s.id AND g."userId" = ${userId}
             AND NOT EXISTS (SELECT 1 FROM "BaselineSignature" x WHERE x."snapshotId" = s.id AND x."signerId" = ${userId} AND x.meaning = g.meaning)) AS "awaitingMySignature",
           count(*) OVER () AS total
    FROM "ProjectSnapshot" s
    LEFT JOIN "Document" d ON d.id = s."documentId" AND d."projectId" = s."projectId" AND d."clearanceLevel" <= ${level}
    WHERE s."projectId" = ${pid} AND s."isBaseline" = TRUE AND s."createdAt" > ${since} AND s."clearanceLevel" <= ${level} AND ${ctx.readGeneral}
    ORDER BY s."createdAt" DESC LIMIT ${limit}`;
}

/** Başkalarının açtığı ya da değiştirdiği dokümanlar. Doküman başına son olay döner. */
async function documentChanges(ctx, since, limit) {
  const { pid, level, userId } = ctx;
  if (!ctx.readGeneral) return { rows: [], total: 0 };
  const where = {
    projectId: pid,
    entityType: 'spec-document',
    createdAt: { gt: since },
    action: { in: DOCUMENT_ACTIVITY_ACTIONS },
    clearanceLevel: { lte: level },
    OR: [{ actor: null }, { actor: { not: userId } }],
  };
  const touched = await prisma.auditLog.groupBy({ by: ['entityId'], where });
  const docs = await prisma.document.findMany({
    where: {
      projectId: pid,
      id: { in: touched.map((row) => row.entityId).filter(Boolean) },
      clearanceLevel: { lte: level },
    },
    select: { id: true, code: true, title: true, createdAt: true, ownerId: true },
  });
  if (!docs.length || !limit) return { rows: [], total: docs.length };
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const last = await prisma.auditLog.findMany({
    where: { ...where, entityId: { in: [...byId.keys()] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    distinct: ['entityId'],
    take: limit,
    select: { entityId: true, action: true, actor: true, createdAt: true },
  });
  const [names, readable] = await Promise.all([
    resolveActorNames(
      prisma,
      last.map((row) => row.actor),
    ),
    processReadable(
      prisma,
      pid,
      last.map((row) => byId.get(row.entityId)),
      { actor: userId, manager: DOCUMENT_MANAGER_ROLES.includes(ctx.roleKey), level },
    ),
  ]);
  return {
    total: docs.length,
    rows: last.map((row) => {
      const doc = byId.get(row.entityId);
      return {
        documentId: doc.id,
        code: doc.code,
        title: doc.title,
        action: row.action,
        actorName: activityActor(names, row, readable),
        at: row.createdAt,
        isNew: doc.createdAt > since,
      };
    }),
  };
}

const num = (rows) => (rows.length ? Number(rows[0].total) : 0);
const clean = (rows) =>
  rows.map(({ total: _t, ...r }) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])),
  );

/** Tek proje ozeti. perms: proje rolunun izinleri; currentModel istek kapsamindaki model olmalidir. */
async function summarize(pid, userId, perms, since, { limit = 50, withLists = true, roleKey = null } = {}) {
  const level = currentClearance() ?? 1;
  // author alani ad (ya da kullanici adi) metni; karsilastirma kucuk harfle (fold degil: yazim korunur).
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, username: true } });
  const names = u
    ? [...new Set([(u.name || '').trim() || u.username, u.username].filter(Boolean).map((n) => n.toLowerCase()))]
    : [];
  const ctx = {
    pid,
    level,
    userId,
    names,
    roleKey,
    reqTypes: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
    readGeneral: Boolean(perms?.read?.enabled),
  };
  const take = withLists ? limit : 1;
  const [documents, reqs, tests, findings, baselines] = await Promise.all([
    documentChanges(ctx, since, withLists ? limit : 0),
    changedItems(ctx, 'requirement', since, take),
    changedItems(ctx, 'testcase', since, take),
    newFindings(ctx, since, take),
    newBaselines(ctx, since, take),
  ]);
  const counts = {
    changedDocuments: documents.total,
    changedRequirements: num(reqs),
    changedTests: num(tests),
    newFindings: num(findings),
    newBaselines: num(baselines),
  };
  counts.total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  if (!withLists) return { counts };
  const items = [...clean(reqs), ...clean(tests)]
    .map((r) => ({ ...r, reasons: ['assigned', 'watching', 'owner'].filter((k) => r[k]) }))
    .map(({ assigned: _a, watching: _w, owner: _o, ...r }) => r)
    .sort((a, b) => b.changedAt - a.changedAt)
    .slice(0, limit);
  return {
    counts,
    changedDocuments: documents.rows,
    changedItems: items,
    newFindings: clean(findings),
    newBaselines: clean(baselines),
  };
}

function workDelta(now, before) {
  const out = {};
  for (const [k, v] of Object.entries(now || {})) {
    const prev = before && typeof before[k] === 'number' ? before[k] : null;
    out[k] = { now: v, before: prev, delta: prev === null ? null : v - prev };
  }
  return out;
}

export function sinceLastVisitRouter() {
  const r = express.Router({ mergeParams: true });
  r.get(
    '/since-last-visit',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const userId = req.auth.userId;
      const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
      const visit = await prisma.projectVisit.findUnique({ where: { userId_projectId: { userId, projectId: pid } } });
      const { since, source } = sinceOf(req.query || {}, visit);
      const perms = await userPermissions(prisma, req);
      const out = await summarize(pid, userId, perms, since, { limit, roleKey: req.projectAccess?.roleKey });
      const work = await computeWork(userId, { onlyPid: pid, countsOnly: true });
      res.set('Cache-Control', 'no-store').json({
        projectId: pid,
        since,
        sinceSource: source,
        lastVisitAt: visit?.lastVisitAt ?? null,
        previousVisitAt: visit?.previousVisitAt ?? null,
        ...out,
        work: workDelta(work.counts, source === 'lastVisit' ? visit?.workCounts : null),
      });
    }),
  );
  r.post(
    '/mark-visited',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const userId = req.auth.userId;
      const at = new Date();
      const work = await computeWork(userId, { onlyPid: pid, countsOnly: true });
      const prev = await prisma.projectVisit.findUnique({ where: { userId_projectId: { userId, projectId: pid } } });
      const row = await prisma.projectVisit.upsert({
        where: { userId_projectId: { userId, projectId: pid } },
        create: { userId, projectId: pid, lastVisitAt: at, previousVisitAt: null, workCounts: work.counts },
        update: { lastVisitAt: at, previousVisitAt: prev?.lastVisitAt ?? null, workCounts: work.counts },
      });
      res.json({ projectId: pid, lastVisitAt: row.lastVisitAt, previousVisitAt: row.previousVisitAt });
    }),
  );
  return r;
}

/** /api/me/since-last-visit — uye oldugum projelerde yalniz sayilar (her proje kendi rolu + modeliyle). */
export function meSinceLastVisitRouter() {
  const r = express.Router();
  r.get(
    '/since-last-visit',
    wrap(async (req, res) => {
      const userId = req.auth.userId;
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, roleKey: true, isActive: true },
      });
      // Yonetici rolu yalniz konsol rolu: proje erisimi yok (makeProjectAccessGuard, search.js,
      // inbox.js ile ayni kural) — artik uyelik satiri kalmis olsa da proje adi / sayisi donmez.
      if (!user || user.isActive === false || user.roleKey === 'admin')
        return res.json({ projects: [], counts: { total: 0 } });
      const [members, roleByKey, visits] = await Promise.all([
        // 2.3: Yonetici uye olmadigi projeleri de gorur ('yonetici' rolu; myProjectRows).
        myProjectRows(prisma, user, { take: 100 }),
        activeRoleMap(prisma),
        prisma.projectVisit.findMany({ where: { userId } }),
      ]);
      const visitOf = new Map(visits.map((v) => [v.projectId, v]));
      const projects = [];
      const total = {
        changedDocuments: 0,
        changedRequirements: 0,
        changedTests: 0,
        newFindings: 0,
        newBaselines: 0,
        total: 0,
      };
      for (const m of members) {
        const perms = projectRolePermissions(roleByKey, m.roleKey);
        setCurrentModel(await getModel(prisma, m.projectId));
        const visit = visitOf.get(m.projectId);
        const { since, source } = sinceOf({}, visit);
        const { counts } = await summarize(m.projectId, userId, perms, since, { withLists: false });
        for (const k of Object.keys(total)) total[k] += counts[k] || 0;
        projects.push({ projectId: m.projectId, name: m.project.name, since, sinceSource: source, counts });
      }
      res.set('Cache-Control', 'no-store').json({ projects, counts: total });
    }),
  );
  return r;
}
