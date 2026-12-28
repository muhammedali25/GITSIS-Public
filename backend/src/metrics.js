// ============================================================================
//  metrics.js — Adim 10, Asama 8 (00 §7 "Raporlar: yapilandirilabilir pano,
//  zaman icinde olcumler, zamanlanmis rapor"; 03 IP-8.1 / IP-8.2 / IP-8.3; 09 3.9.3,
//  3.9.5, 3.9.11, 3.2.6; sozlesme 16 §7–§9).
//
//    Olcum      GET /metrics/current?documentId=   canli sayaclar (okuyanin seviyesine kadar)
//               GET /metrics/trend?from=&to=&documentId=   gunluk anlik goruntuler
//               GET /metrics/volatility?from=&to=  donemde icerigi degisen oge / toplam (ItemVersion'dan)
//               POST /metrics/snapshot             bugunun goruntusu (proje lideri; idempotent)
//               POST /metrics/backfill { days }    gecmis gunler (ItemVersion + olusturma/silme zamanindan)
//    Pano       GET/POST /dashboards, PUT/DELETE /dashboards/:id, GET /dashboards/:id/data
//    Zamanlama  GET/POST /scheduled-reports, PATCH/DELETE /scheduled-reports/:id,
//               POST /scheduled-reports/:id/run, GET /reports/generated, GET /reports/generated/:id
//
//  Sayaçlar derece bazında tutulur. Canlı ölçümler, pano ve raporlar işlem kapsamıyla
//  sınırlıdır. Her alıcının güncel üyeliği ve izinleri denetlenir. E-posta yalnızca
//  kimlik doğrulaması gerektiren indirme bağlantısını taşır.
// ============================================================================
import express from 'express';
import { PassThrough } from 'node:stream';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  reasonOf,
  isProjectLead,
  UUID_RE,
} from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { assertClearance, currentClearance, getScopeValue, withAccessScope, MAX_DATA_LEVEL } from './access.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { addDays, localDay, localDayEnd, localDayStart, localMinute } from './localTime.js';
import { notify } from './notifications.js';
import { projectMembers } from './reviewCommon.js';
import { DEFECT_OPEN, readableDefects } from './verification.js';
import { logger } from './logger.js';
import { getModel } from './dataModel.js';
import { verifiedSql } from './verifiedDefinition.js';
import { ACTIVE_PROJECT, activeProjectIds } from './activeProjects.js';

/** Stored aggregates have no component breakdown, so partial readers cannot consume them. */
async function aggregateReadable(db, pid, perms) {
  if (!permits(perms, 'read')) return false;
  const model = await getModel(db, pid);
  return ['requirement', 'test'].every((kind) =>
    model
      .typesOf(kind)
      .every((type) => permits(perms, 'read', model.componentKeyOf(kind === 'test' ? 'testcase' : kind, type))),
  );
}

async function assertAggregateRead(req) {
  if (!(await aggregateReadable(prisma, req.params.pid, await userPermissions(prisma, req))))
    throw bad('Toplu ölçümler için tüm öğe tiplerini okuma yetkisi gerekir.', 403, 'PERMISSION_DENIED');
}

export const METRIC_KEYS = Object.freeze([
  'requirements',
  'approved',
  'verified',
  'changed',
  'suspectLinks',
  'tbdOpen',
  'openFindings',
  'openChangeRequests',
  'tests',
  'testsPassed',
  'testsFailed',
  'testsBlocked',
  'testsProvisional',
  'testsNotRun',
  'testsStale',
  'openDefects',
]);
export const LEVELS = ['1', '2', '3', '4', '5'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// Ölçüm günü Türkiye günüdür. Eski satırlar UTC gününe göre kapanmıştır, yeniden hesaplanmaz.
export const dayOf = localDay;
const dayStart = localDayStart;
const dayEnd = localDayEnd;

// 50 madde (35): izlenebilirlik kapsama sayaclari. METRIC_KEYS disinda tutulur (pano / rapor
// sozlesmesi degismez); anlik goruntuye yalniz GERCEK gunluk goruntude yazilir (`coverage: 1`).
// Gecmisten doldurma bu sayaclari YAZMAZ: bag gecmisi tutulmadigi icin uydurma olurdu.
//   upstreamExpected = ust bagi beklenen gereksinim (tipi agacta kok olamaz)
//   upstreamCovered  = bunlardan agac bagiyla (ust = canli gereksinim) ya da PBS ust kaydiyla baglananlar
export const COVERAGE_KEYS = Object.freeze(['upstreamExpected', 'upstreamCovered']);
const emptyLevel = () => ({
  ...Object.fromEntries([...METRIC_KEYS, ...COVERAGE_KEYS].map((k) => [k, 0])),
  compliance: {},
});

/**
 * Sayaclari gizlilik seviyesine gore hesaplar (tek sorgu kumesi; N+1 yok).
 * @param {{ documentId?: string|null, maxLevel?: number, day?: string|null }} opts
 *   day verilirse `changed` o gunun ItemVersion satirlarindan; yoksa son 24 saat.
 */
export async function computeMetrics(db, pid, { documentId = null, maxLevel = 5, day = null, capture = false } = {}) {
  maxLevel = Math.min(maxLevel, currentClearance() ?? MAX_DATA_LEVEL);
  const from = day ? dayStart(day) : new Date(Date.now() - 86400000);
  const to = day ? dayEnd(day) : new Date();
  // Belge kimligi SQL metnine yalniz UUID olarak dogrulandiktan sonra girer (enjeksiyon yok).
  if (documentId && !UUID_RE.test(documentId)) throw bad('documentId geçersiz.', 400, 'INVALID_FIELD');
  const inDoc = documentId
    ? `(SELECT COALESCE("requirementId", "testCaseId") FROM "DocumentNode" WHERE "documentId" = '${documentId}' AND "projectId" = $1 AND "clearanceLevel" <= $2)`
    : null;
  const docFilter = documentId ? (col) => `AND ${col} IN ${inDoc}` : () => '';
  // Only live, visible endpoints contribute to derived counters. The aggregate read
  // gate above requires access to every item type (also for stored, untyped snapshots).
  const liveReq = (id) => `EXISTS (SELECT 1 FROM "Requirement" mr WHERE mr.id = ${id}
    AND mr."projectId" = $1 AND mr."deletedAt" IS NULL AND mr."clearanceLevel" <= $2)`;
  const liveTest = (id) => `EXISTS (SELECT 1 FROM "TestCase" mt WHERE mt.id = ${id}
    AND mt."projectId" = $1 AND mt."deletedAt" IS NULL AND mt."clearanceLevel" <= $2)`;
  const liveItem = (id, kind = null) => `(${kind ? `${kind} = 'requirement' AND ` : ''}${liveReq(id)}
    OR ${kind ? `${kind} = 'testcase' AND ` : ''}${liveTest(id)}
    ${
      kind
        ? `OR ${kind} = 'documentNode' AND EXISTS (SELECT 1 FROM "DocumentNode" mn JOIN "Document" md
      ON md.id = mn."documentId" AND md."projectId" = mn."projectId"
      WHERE mn.id = ${id} AND mn."projectId" = $1 AND mn."clearanceLevel" <= $2 AND md."clearanceLevel" <= $2
        AND (mn."requirementId" IS NULL OR ${liveReq('mn."requirementId"')})
        AND (mn."testCaseId" IS NULL OR ${liveTest('mn."testCaseId"')}))`
        : ''
    })`;
  const liveEnd = (id) => `(${liveItem(id)} OR EXISTS (SELECT 1 FROM "GlossaryTerm" mg
    WHERE mg.id = ${id} AND mg."projectId" = $1 AND mg."deletedAt" IS NULL))`;
  const q = (sql, ...params) => db.$queryRawUnsafe(sql, ...params);
  const model = await getModel(db, pid);
  const rootless = model.requirementTypes().filter((type) => model.primaryParentTypesOf(type).length > 0);
  const [reqs, tests, changed, suspects, tbd, findings, crs, defects, compliance] = await Promise.all([
    q(
      `SELECT rq."clearanceLevel" AS l, COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE rq."approvalStatus" = 'Approved')::int AS approved,
              -- 50 madde (37): dogrulanmis = kaskadin turettigi durum (verifiedDefinition.js).
              COUNT(*) FILTER (WHERE ${verifiedSql('rq')})::int AS verified,
              COUNT(*) FILTER (WHERE rq.type = ANY($3::text[]))::int AS "upExpected",
              COUNT(*) FILTER (WHERE rq.type = ANY($3::text[]) AND (
                EXISTS (SELECT 1 FROM "TraceabilityLink" ul WHERE ul."projectId" = $1 AND ul."toId" = rq.id
                          AND ul.type = $4 AND ${liveReq('ul."fromId"')})
                OR (rq."parentId" IS NOT NULL AND ${liveReq('rq."parentId"')})))::int AS "upCovered"
         FROM "Requirement" rq WHERE rq."projectId" = $1 AND rq."deletedAt" IS NULL AND rq."clearanceLevel" <= $2 ${docFilter('rq.id')}
        GROUP BY 1`,
      pid,
      maxLevel,
      rootless,
      model.treeLinkType ?? '',
    ),
    q(
      `SELECT "clearanceLevel" AS l, COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE "verificationStatus" = 'Passed')::int AS passed,
              COUNT(*) FILTER (WHERE "verificationStatus" = 'Failed')::int AS failed,
              COUNT(*) FILTER (WHERE "verificationStatus" = 'Blocked')::int AS blocked,
              COUNT(*) FILTER (WHERE "verificationStatus" = 'Provisional')::int AS provisional,
              COUNT(*) FILTER (WHERE "verificationStatus" = 'Not Run')::int AS notrun,
              COUNT(*) FILTER (WHERE "verificationStatus" = 'Stale')::int AS stale
         FROM "TestCase" WHERE "projectId" = $1 AND "deletedAt" IS NULL AND "clearanceLevel" <= $2 ${docFilter('id')}
        GROUP BY 1`,
      pid,
      maxLevel,
    ),
    q(
      `SELECT v."clearanceLevel" AS l, COUNT(DISTINCT v."itemId")::int AS n
         FROM "ItemVersion" v
        WHERE v."projectId" = $1 AND v."itemKind" IN ('requirement', 'testcase') AND v.version > 1
          AND v."changedAt" >= $3 AND v."changedAt" < $4 AND v."clearanceLevel" <= $2 ${docFilter('v."itemId"')}
          AND ${liveItem('v."itemId"', 'v."itemKind"')}
        GROUP BY 1`,
      pid,
      maxLevel,
      from,
      to,
    ),
    q(
      `SELECT "clearanceLevel" AS l, COUNT(*)::int AS n FROM "TraceabilityLink"
        WHERE "projectId" = $1 AND "isSuspect" = true AND "clearanceLevel" <= $2
          AND ${liveEnd('"fromId"')} AND ${liveEnd('"toId"')}
          ${documentId ? `AND ("fromId" IN ${inDoc} OR "toId" IN ${inDoc})` : ''}
        GROUP BY 1`,
      pid,
      maxLevel,
    ),
    q(
      `SELECT f."clearanceLevel" AS l, COUNT(*)::int AS n FROM "QualityFinding" f
        WHERE f."projectId" = $1 AND f."ruleId" = 'QA-TBD' AND f."clearanceLevel" <= $2 ${docFilter('f."entityId"')}
          AND ${liveItem('f."entityId"', 'f."entityType"')}
          AND NOT EXISTS (SELECT 1 FROM "QualityWaiver" w WHERE w."projectId" = f."projectId"
                          AND w."entityId" = f."entityId" AND w."spanKey" = f."spanKey")
        GROUP BY 1`,
      pid,
      maxLevel,
    ),
    q(
      `SELECT GREATEST(f."clearanceLevel", c."clearanceLevel") AS l, COUNT(*)::int AS n FROM "ReviewFinding" f
         JOIN "ReviewCampaign" c ON c.id = f."campaignId" AND c."projectId" = f."projectId"
        WHERE f."projectId" = $1 AND c.status <> 'cancelled' AND f.status NOT IN ('closed', 'withdrawn')
          AND GREATEST(f."clearanceLevel", c."clearanceLevel") <= $2 ${docFilter('f."entityId"')}
          AND ${liveItem('f."entityId"', 'f."entityType"')}
        GROUP BY 1`,
      pid,
      maxLevel,
    ),
    documentId
      ? Promise.resolve([])
      : q(
          `SELECT c."clearanceLevel" AS l, COUNT(*)::int AS n, array_remove(array_agg(m."publicationId"),NULL) AS sources
            FROM "ChangeRequest" c LEFT JOIN "WhatIfPublicationRef" m ON m."projectId"=c."projectId" AND m.kind='revisionChangeRequest' AND m."entityId"=c.id
            WHERE c."projectId" = $1 AND c."deletedAt" IS NULL AND c.status NOT IN ('closed', 'rejected')
              AND c."clearanceLevel" <= $2 AND ($3::boolean OR m."publicationId" IS NULL OR EXISTS(
                SELECT FROM "WhatIfPublicationReader" r WHERE r."publicationId"=m."publicationId" AND r."userId"=$4 AND r.level=$2::int)) GROUP BY 1`,
          pid,
          maxLevel,
          capture,
          getScopeValue('readerId') ?? null,
        ),
    documentId
      ? Promise.resolve([])
      : q(
          `SELECT "clearanceLevel" AS l, COUNT(*)::int AS n FROM "Defect"
            WHERE "projectId" = $1 AND status = ANY($3::text[]) AND "clearanceLevel" <= $2 GROUP BY 1`,
          pid,
          maxLevel,
          DEFECT_OPEN,
        ),
    q(
      `SELECT "clearanceLevel" AS l, status, COUNT(*)::int AS n FROM "ComplianceRecord"
        WHERE "projectId" = $1 AND "clearanceLevel" <= $2 ${docFilter('"requirementId"')}
          AND ${liveReq('"requirementId"')}
        GROUP BY 1, 2`,
      pid,
      maxLevel,
    ),
  ]);
  const byLevel = Object.fromEntries(LEVELS.map((l) => [l, emptyLevel()]));
  const put = (rows, map) => {
    for (const r of rows) {
      const lvl = byLevel[String(r.l)];
      if (lvl) for (const [k, col] of Object.entries(map)) lvl[k] += Number(r[col]) || 0;
    }
  };
  put(reqs, {
    requirements: 'n',
    approved: 'approved',
    verified: 'verified',
    upstreamExpected: 'upExpected',
    upstreamCovered: 'upCovered',
  });
  put(tests, {
    tests: 'n',
    testsPassed: 'passed',
    testsFailed: 'failed',
    testsBlocked: 'blocked',
    testsProvisional: 'provisional',
    testsNotRun: 'notrun',
    testsStale: 'stale',
  });
  put(changed, { changed: 'n' });
  put(suspects, { suspectLinks: 'n' });
  put(tbd, { tbdOpen: 'n' });
  put(findings, { openFindings: 'n' });
  put(crs, { openChangeRequests: 'n' });
  put(defects, { openDefects: 'n' });
  for (const r of compliance) {
    const lvl = byLevel[String(r.l)];
    if (lvl) lvl.compliance[r.status] = (lvl.compliance[r.status] || 0) + r.n;
  }
  return {
    version: 1,
    byLevel,
    _revisionOpenCrScopes: Object.fromEntries(crs.filter((r) => r.sources?.length).map((r) => [r.l, r.sources])),
  };
}

/** Seviye kirilimindan okuyanin toplami (seviye <= level). */
export function sumForLevel(metrics, level) {
  const out = emptyLevel();
  for (const l of LEVELS) {
    if (Number(l) > level) continue;
    const m = metrics?.byLevel?.[l];
    if (!m) continue;
    for (const k of [...METRIC_KEYS, ...COVERAGE_KEYS]) out[k] += Number(m[k]) || 0;
    for (const [s, n] of Object.entries(m.compliance || {})) out.compliance[s] = (out.compliance[s] || 0) + n;
  }
  out.volatility = out.requirements + out.tests ? round4(out.changed / (out.requirements + out.tests)) : 0;
  out.approvedRatio = out.requirements ? round4(out.approved / out.requirements) : 0;
  out.verifiedRatio = out.requirements ? round4(out.verified / out.requirements) : 0;
  out.upstreamCoveredRatio = out.upstreamExpected ? round4(out.upstreamCovered / out.upstreamExpected) : 0;
  return out;
}
const BACKFILL_TX_TIMEOUT_MS = 30 * 60 * 1000;
const round4 = (x) => Math.round(x * 10000) / 10000;

/**
 * Gunluk anlik goruntu (HTTP kapsami disi; tum seviyeler). Proje + her belge icin bir satir;
 * ayni gun icin yeniden calistirmada satir GUNCELLENIR (cift kayit yok — unique projectId+scopeKey+day).
 */
export async function takeSnapshots(db, pid, { day = dayOf(), backfilled = false, skipScopes = null } = {}) {
  // Dar bir işlem ortak geçmişe eksik sayılar yazamaz.
  assertClearance(MAX_DATA_LEVEL);
  const scopes = [{ scopeKey: 'project', documentId: null }];
  const docs = await db.document.findMany({ where: { projectId: pid }, select: { id: true } });
  for (const d of docs) scopes.push({ scopeKey: d.id, documentId: d.id });
  let n = 0;
  for (const s of scopes) {
    if (skipScopes?.has(s.scopeKey)) continue;
    const metrics = await computeMetrics(db, pid, { documentId: s.documentId, maxLevel: 5, day, capture: true });
    if (backfilled) {
      metrics.backfilled = true;
      // Kapsama gecmisi uydurulmaz: doldurulan gunde kapsama sayaci yok.
      for (const lvl of Object.values(metrics.byLevel)) for (const k of COVERAGE_KEYS) delete lvl[k];
    } else metrics.coverage = 1;
    await db.metricSnapshot.upsert({
      where: { projectId_scopeKey_day: { projectId: pid, scopeKey: s.scopeKey, day } },
      create: { projectId: pid, scopeKey: s.scopeKey, documentId: s.documentId, day, metrics },
      // createdAt = alinma zamani (yeniden alinan goruntude de; gunluk is kapanmis gunu buna gore tanir).
      update: { metrics, createdAt: new Date() },
    });
    n += 1;
  }
  return n;
}

/**
 * Arka plan isi (idempotent). Tur 2 (B2-2): gunun ilk turunda KAPANMIS gun (D-1) tam pencereyle
 * yazilir (gecmis doldurma da yalniz gecmis gunleri yazar).
 * Bir kapsam (proje ya da belge) icin D-1 satiri ancak gun kapandiktan sonra alinmissa tamamdir;
 * gun icinde elle alinmis (kismi) ya da doldurulmus satir yeniden alinir. Tamamlik kapsam bazindadir:
 * proje satirindan sonra dusen bir belge kapsami sonraki turda yeniden denenir. Kapanan gunden
 * sonra olusturulan proje icin satir uydurulmaz.
 * Tur 3 (R3-1): D-1 yetkili kalir; ek olarak BUGUNUN gecici satiri proje basina en fazla saatte bir
 * yazilir (egilim bugune kadar uzanir, bugun acilan proje de bir nokta gorur). Bu gecici satir gun
 * kapanmadan alindigindan ertesi gun D-1 kurali onu yeniden alir. Her turda dusen bir kapsam
 * (proje + gun) en fazla 15 dakikada bir yeniden denenir (bellek ici).
 */
const PROVISIONAL_EVERY_MS = 60 * 60 * 1000;
const SNAPSHOT_RETRY_GAP_MS = 15 * 60 * 1000;
const snapshotFailures = new Map(); // `${projectId}|${day}` -> son hata zamani (ms)
async function snapshotGuarded(db, pid, day, opts, nowMs) {
  const key = `${pid}|${day}`;
  const failedAt = snapshotFailures.get(key);
  if (failedAt !== undefined && nowMs - failedAt < SNAPSHOT_RETRY_GAP_MS) return false;
  try {
    await takeSnapshots(db, pid, { day, ...opts });
    snapshotFailures.delete(key);
    return true;
  } catch (e) {
    snapshotFailures.set(key, nowMs);
    logger.warn('metrics.snapshot_failed', { projectId: pid, day, err: e });
    return false;
  }
}

export async function runDailySnapshots(db, { now = new Date() } = {}) {
  const nowMs = now.getTime();
  for (const [key, at] of snapshotFailures) if (nowMs - at > 86400000) snapshotFailures.delete(key);
  const today = dayOf(now);
  const day = addDays(today, -1);
  const closedAt = dayEnd(day);
  // Arsivdeki proje salt okunur: gunluk goruntu yazilmaz (icerigi zaten degismez).
  const ids = await activeProjectIds(db);
  if (!ids.length) return 0;
  const n = await snapshotClosedDay(db, ids, day, closedAt, nowMs);
  // Bugunun gecici satiri: proje kapsami satiri son bir saatte alinmissa proje atlanir.
  const recent = new Set(
    (
      await db.metricSnapshot.findMany({
        where: {
          day: today,
          scopeKey: 'project',
          projectId: { in: ids },
          createdAt: { gt: new Date(nowMs - PROVISIONAL_EVERY_MS) },
        },
        select: { projectId: true },
      })
    ).map((r) => r.projectId),
  );
  let provisional = 0;
  for (const pid of ids) {
    if (recent.has(pid)) continue;
    if (await snapshotGuarded(db, pid, today, {}, nowMs)) provisional += 1;
  }
  return n + provisional;
}

async function snapshotClosedDay(db, ids, day, closedAt, nowMs) {
  const projects = await db.project.findMany({
    where: { id: { in: ids }, createdAt: { lt: closedAt } },
    select: { id: true },
  });
  if (!projects.length) return 0;
  const pids = projects.map((p) => p.id);
  const done = new Map();
  for (const r of await db.metricSnapshot.findMany({
    where: { day, projectId: { in: pids }, createdAt: { gte: closedAt } },
    select: { projectId: true, scopeKey: true, metrics: true },
  })) {
    if (r.metrics?.backfilled) continue;
    if (!done.has(r.projectId)) done.set(r.projectId, new Set());
    done.get(r.projectId).add(r.scopeKey);
  }
  const scopes = new Map(pids.map((id) => [id, ['project']]));
  for (const d of await db.document.findMany({
    where: { projectId: { in: pids } },
    select: { id: true, projectId: true },
  }))
    scopes.get(d.projectId).push(d.id);
  let n = 0;
  for (const pid of pids) {
    const have = done.get(pid);
    if (have && scopes.get(pid).every((k) => have.has(k))) continue;
    if (await snapshotGuarded(db, pid, day, { skipScopes: have ?? null }, nowMs)) n += 1;
  }
  return n;
}

/** Donem oynakligi, anlik goruntuden BAGIMSIZ: donemde icerigi degisen oge / donem sonu toplam. */
export async function volatilityOf(db, pid, { from, to, maxLevel }) {
  maxLevel = Math.min(maxLevel, currentClearance() ?? MAX_DATA_LEVEL);
  const [r] = await db.$queryRaw`
    SELECT
      (SELECT COUNT(DISTINCT v."itemId")::int FROM "ItemVersion" v
        WHERE v."projectId" = ${pid} AND v."itemKind" IN ('requirement', 'testcase') AND v.version > 1
          AND v."changedAt" >= ${from} AND v."changedAt" < ${to} AND v."clearanceLevel" <= ${maxLevel}
          AND (v."itemKind" = 'requirement' AND EXISTS (SELECT 1 FROM "Requirement" r WHERE r.id = v."itemId"
              AND r."projectId" = ${pid} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${maxLevel})
            OR v."itemKind" = 'testcase' AND EXISTS (SELECT 1 FROM "TestCase" t WHERE t.id = v."itemId"
              AND t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${maxLevel}))) AS changed,
      ((SELECT COUNT(*)::int FROM "Requirement" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "clearanceLevel" <= ${maxLevel})
       + (SELECT COUNT(*)::int FROM "TestCase" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "clearanceLevel" <= ${maxLevel})) AS total`;
  return {
    from,
    to,
    changed: r.changed,
    total: r.total,
    volatility: r.total ? round4(r.changed / r.total) : 0,
  };
}

// ---------------------------------------------------------------------------
//  Pano (IP-8.2)
// ---------------------------------------------------------------------------
export const WIDGET_TYPES = ['counter', 'distribution', 'trend', 'list', 'myWork', 'note'];
export const DISTRIBUTIONS = ['testVerdicts', 'approval', 'compliance', 'verification'];
export const LIST_SOURCES = ['openDefects', 'suspectLinks', 'recentChanges', 'openChangeRequests'];
const WIDGET_MAX = 40;

export function normalizeWidgets(raw) {
  if (!Array.isArray(raw) || raw.length > WIDGET_MAX)
    throw bad(`widgets en fazla ${WIDGET_MAX} öğelik dizi olmalı.`, 400, 'INVALID_DASHBOARD');
  const ids = new Set();
  return raw.map((w, i) => {
    const label = `widgets[${i}]`;
    if (!w || typeof w !== 'object') throw bad(`${label} nesne olmalı.`, 400, 'INVALID_DASHBOARD', { field: label });
    if (!WIDGET_TYPES.includes(w.type))
      throw bad(`${label}.type ${WIDGET_TYPES.join(' | ')} olmalı.`, 400, 'INVALID_DASHBOARD', { field: label });
    const id = typeof w.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(w.id) ? w.id : `w${i + 1}`;
    if (ids.has(id)) throw bad(`${label}.id yinelenmiş.`, 400, 'INVALID_DASHBOARD', { field: label });
    ids.add(id);
    const out = {
      id,
      type: w.type,
      title: typeof w.title === 'string' ? w.title.slice(0, 120) : '',
      x: Number.isInteger(w.x) && w.x >= 0 && w.x < 24 ? w.x : 0,
      y: Number.isInteger(w.y) && w.y >= 0 && w.y < 1000 ? w.y : i,
      w: Number.isInteger(w.w) && w.w >= 1 && w.w <= 12 ? w.w : 4,
      h: Number.isInteger(w.h) && w.h >= 1 && w.h <= 12 ? w.h : 2,
    };
    const docId = typeof w.documentId === 'string' && w.documentId ? w.documentId : null;
    if (w.type === 'counter') {
      if (![...METRIC_KEYS, 'volatility', 'approvedRatio', 'verifiedRatio'].includes(w.metric))
        throw bad(`${label}.metric bilinmiyor.`, 400, 'INVALID_DASHBOARD', { field: `${label}.metric` });
      Object.assign(out, { metric: w.metric, documentId: docId });
    } else if (w.type === 'distribution') {
      if (!DISTRIBUTIONS.includes(w.metric))
        throw bad(`${label}.metric ${DISTRIBUTIONS.join(' | ')} olmalı.`, 400, 'INVALID_DASHBOARD', { field: label });
      Object.assign(out, { metric: w.metric, documentId: docId });
    } else if (w.type === 'trend') {
      const metrics = Array.isArray(w.metrics)
        ? w.metrics.filter((m) => [...METRIC_KEYS, 'volatility'].includes(m))
        : [];
      if (!metrics.length || metrics.length > 6)
        throw bad(`${label}.metrics 1-6 ölçüm olmalı.`, 400, 'INVALID_DASHBOARD', { field: label });
      Object.assign(out, {
        metrics,
        days: Number.isInteger(w.days) && w.days >= 2 && w.days <= 365 ? w.days : 30,
        documentId: docId,
      });
    } else if (w.type === 'list') {
      if (!LIST_SOURCES.includes(w.source))
        throw bad(`${label}.source ${LIST_SOURCES.join(' | ')} olmalı.`, 400, 'INVALID_DASHBOARD', { field: label });
      Object.assign(out, {
        source: w.source,
        limit: Number.isInteger(w.limit) && w.limit >= 1 && w.limit <= 50 ? w.limit : 10,
      });
    } else if (w.type === 'note') {
      if (typeof w.text !== 'string' || w.text.length > 4000)
        throw bad(`${label}.text en fazla 4000 karakter.`, 400, 'INVALID_DASHBOARD', { field: label });
      out.text = w.text;
    }
    return out;
  });
}

const dashboardView = (d) => ({
  id: d.id,
  name: d.name,
  scope: d.ownerId ? 'user' : 'project',
  ownerId: d.ownerId,
  widgets: d.widgets,
  isDefault: d.isDefault,
  version: d.version,
  updatedAt: d.updatedAt,
});

async function trendFor(pid, level, { days, documentId = null, from = null, to = null }, included) {
  const end = to || dayOf();
  const start = from || addDays(end, -(days - 1));
  const actor = getScopeValue('readerId') ?? null;
  const rows = await prisma.$queryRaw`WITH chosen AS MATERIALIZED(
    SELECT s.*,gitsis_revision_metric_sources(s,${level}::int) AS sources FROM "MetricSnapshot" s
     WHERE s."projectId"=${pid} AND s."scopeKey"=${documentId || 'project'} AND s.day BETWEEN ${start} AND ${end}
  ), checked AS MATERIALIZED(SELECT s.*,NOT EXISTS(SELECT FROM unnest(s.sources) p(id) WHERE NOT EXISTS(
    SELECT FROM "WhatIfPublicationReader" r WHERE r."publicationId"=p.id AND r."userId"=${actor} AND r.level=${level}::int)) AS allowed FROM chosen s)
   SELECT s.day,s.metrics->'backfilled' AS backfilled,s.metrics->'coverage' AS coverage,s.allowed,CASE WHEN s.allowed AND ${Boolean(included)} THEN s.sources END AS sources,
     (SELECT jsonb_object_agg(b.k,CASE WHEN s.allowed THEN b.v ELSE b.v-'openChangeRequests' END)
      FROM jsonb_each(s.metrics->'byLevel') b(k,v) WHERE b.k::int<=${level}::int) AS buckets FROM checked s ORDER BY s.day`;
  return rows.map((row) => {
    for (const id of row.sources ?? []) included?.add(id);
    const totals = sumForLevel({ byLevel: row.buckets }, level);
    if (!row.allowed) totals.openChangeRequests = null;
    // 50 madde (35): kapsama yalniz izlendigi (gercek gunluk) goruntude; oncesi null (uydurma yok).
    const tracked = Boolean(row.coverage) && !row.backfilled;
    return {
      day: row.day,
      backfilled: Boolean(row.backfilled),
      ...totals,
      coverageTracked: tracked,
      upstreamCoveredRatio: tracked ? totals.upstreamCoveredRatio : null,
      verifiedCoverageRatio: tracked ? totals.verifiedRatio : null,
    };
  });
}

async function widgetData(req, pid, w, cache) {
  const level = currentClearance() ?? 1;
  if (
    ['counter', 'distribution', 'trend'].includes(w.type) &&
    !(await aggregateReadable(prisma, pid, await userPermissions(prisma, req)))
  )
    return { unavailable: true };
  const live = async (documentId) => {
    const k = documentId || 'project';
    if (!cache.has(k)) {
      if (documentId) {
        const d = await prisma.document.findFirst({ where: { id: documentId, projectId: pid }, select: { id: true } });
        if (!d) return null;
      }
      cache.set(k, sumForLevel(await computeMetrics(prisma, pid, { documentId, maxLevel: level }), level));
    }
    return cache.get(k);
  };
  if (w.type === 'counter') {
    const m = await live(w.documentId);
    return m ? { value: m[w.metric] } : { unavailable: true };
  }
  if (w.type === 'distribution') {
    const m = await live(w.documentId);
    if (!m) return { unavailable: true };
    if (w.metric === 'testVerdicts')
      return {
        buckets: {
          Passed: m.testsPassed,
          Failed: m.testsFailed,
          Blocked: m.testsBlocked,
          'Not Run': m.testsNotRun,
          Stale: m.testsStale,
          ...(m.testsProvisional ? { Provisional: m.testsProvisional } : {}),
        },
      };
    if (w.metric === 'approval') return { buckets: { Approved: m.approved, Pending: m.requirements - m.approved } };
    if (w.metric === 'verification') return { buckets: { Verified: m.verified, Other: m.requirements - m.verified } };
    return { buckets: m.compliance };
  }
  if (w.type === 'trend') {
    // Belge 25, bulgu 3: sayac / dagilim ile ayni kural — okuyanin goremedigi belgenin gecmisi verilmez.
    if (
      w.documentId &&
      !(await prisma.document.findFirst({ where: { id: w.documentId, projectId: pid }, select: { id: true } }))
    )
      return { unavailable: true };
    return { series: await trendFor(pid, level, { days: w.days, documentId: w.documentId }) };
  }
  if (w.type === 'note') return { text: w.text };
  // Gorev kutusu karti: veri istemcide GET /api/me/work ile (kullaniciya ozel; burada baglanti).
  if (w.type === 'myWork') return { link: '/my-work', source: '/api/me/work' };
  // list: istek kapsamli istemci (gizlilik SQL'de) + bilesen okuma izni
  const perms = await userPermissions(prisma, req);
  if (w.source === 'openDefects') {
    // Belge 25, bulgu 2: GET /defects ile ayni kural (test okuma on kosulu + kusurun testinin tipi).
    if (!TEST_COMPONENTS.some((c) => permits(perms, 'read', c))) return { rows: [] };
    const found = await prisma.defect.findMany({
      where: { projectId: pid, status: { in: DEFECT_OPEN } },
      orderBy: { createdAt: 'desc' },
      take: w.limit * 3,
      select: { id: true, code: true, title: true, severity: true, status: true, createdAt: true, testCaseId: true },
    });
    const rows = (await readableDefects(prisma, pid, perms, found))
      .slice(0, w.limit)
      .map(({ testCaseId: _testCaseId, ...d }) => d);
    return { rows };
  }
  if (w.source === 'openChangeRequests') {
    const rows = await prisma.changeRequest.findMany({
      where: { projectId: pid, status: { notIn: ['closed', 'rejected'] } },
      orderBy: { updatedAt: 'desc' },
      take: w.limit,
      select: { id: true, code: true, title: true, status: true, updatedAt: true },
    });
    return { rows };
  }
  if (w.source === 'suspectLinks') {
    const links = await prisma.traceabilityLink.findMany({
      where: { projectId: pid, isSuspect: true },
      orderBy: { createdAt: 'desc' },
      take: w.limit * 3,
      select: { id: true, fromId: true, toId: true, type: true },
    });
    const ids = [...new Set(links.flatMap((l) => [l.fromId, l.toId]))];
    const [reqs, tests] = await Promise.all([
      prisma.requirement.findMany({
        where: { projectId: pid, id: { in: ids } },
        select: { id: true, text_id: true, type: true },
      }),
      prisma.testCase.findMany({
        where: { projectId: pid, id: { in: ids } },
        select: { id: true, text_id: true, type: true },
      }),
    ]);
    const { componentKeyOf } = await import('./dataModel.js');
    const code = new Map();
    for (const r of reqs) if (permits(perms, 'read', componentKeyOf('requirement', r.type))) code.set(r.id, r.text_id);
    for (const t of tests) if (permits(perms, 'read', componentKeyOf('testcase', t.type))) code.set(t.id, t.text_id);
    return {
      rows: links
        .filter((l) => code.has(l.fromId) && code.has(l.toId))
        .slice(0, w.limit)
        .map((l) => ({ id: l.id, type: l.type, from: code.get(l.fromId), to: code.get(l.toId) })),
    };
  }
  // recentChanges
  const vers = await prisma.itemVersion.findMany({
    where: { projectId: pid, itemKind: { in: ['requirement', 'testcase'] }, version: { gt: 1 } },
    orderBy: { changedAt: 'desc' },
    take: w.limit * 3,
    select: { itemId: true, itemKind: true, version: true, changedAt: true, data: true },
  });
  const { componentKeyOf } = await import('./dataModel.js');
  // Belge 25, bulgu 4: cop kutusundaki ogenin surumu listelenmez (istek kapsamli istemci silinmisi suzer).
  const idsOf = (kind) => [...new Set(vers.filter((v) => v.itemKind === kind).map((v) => v.itemId))];
  const aliveOf = async (model, ids) =>
    ids.length
      ? (await model.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true } })).map((x) => x.id)
      : [];
  const alive = new Set([
    ...(await aliveOf(prisma.requirement, idsOf('requirement'))),
    ...(await aliveOf(prisma.testCase, idsOf('testcase'))),
  ]);
  const rows = [];
  for (const v of vers) {
    const type = v.data?.type;
    if (!alive.has(v.itemId) || !permits(perms, 'read', componentKeyOf(v.itemKind, type))) continue;
    rows.push({
      entityType: v.itemKind,
      entityId: v.itemId,
      code: v.data?.text_id ?? null,
      version: v.version,
      changedAt: v.changedAt,
    });
    if (rows.length >= w.limit) break;
  }
  return { rows };
}

// ---------------------------------------------------------------------------
//  Zamanlanmis rapor (IP-8.3)
// ---------------------------------------------------------------------------
const TEST_COMPONENTS = ['test-acceptance', 'test-system', 'test-subsystem'];
export const REPORT_KINDS = ['metrics_xlsx', 'defects_xlsx', 'cycle_progress_xlsx'];
const FREQUENCIES = ['daily', 'weekly'];

/** Bir sonraki calisma (UTC saatiyle). */
export function nextRunAfter(s, from = new Date()) {
  const d = new Date(from);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), s.hour, 0, 0));
  if (next <= d) next.setUTCDate(next.getUTCDate() + 1);
  if (s.frequency === 'weekly') {
    const wd = Number.isInteger(s.weekday) ? s.weekday : 1;
    while (next.getUTCDay() !== wd) next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

async function toBuffer(build) {
  const pt = new PassThrough();
  const chunks = [];
  pt.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    pt.on('end', resolve);
    pt.on('error', reject);
  });
  await build(pt);
  pt.end();
  await done;
  return Buffer.concat(chunks);
}

/** Raporu ALICININ proje izinleriyle uretir. Doner { fileName, buffer } | null. */
async function buildReportFor(member, pid, s, level) {
  return withAccessScope(
    level,
    async () => {
      const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
      const stamp = dayOf();
      if (s.kind === 'metrics_xlsx') {
        if (!(await aggregateReadable(prisma, pid, member.permissions))) return null;
        const measurements = await computeMetrics(prisma, pid, { maxLevel: level });
        const sources = new Set(Object.values(measurements._revisionOpenCrScopes).flat());
        const cur = sumForLevel(measurements, level);
        const days = Number(s.params?.days);
        const trend = await trendFor(
          pid,
          level,
          { days: Number.isInteger(days) && days >= 2 && days <= 365 ? days : 30 },
          sources,
        );
        const buffer = await toBuffer(async (out) => {
          const x = new XlsxStreamWriter(out, ['Özet', 'Eğilim']);
          await x.start();
          await x.addSheet('Özet', { widths: [32, 16] }, async (sh) => {
            await sh.addRow([`${project?.name || ''} — ölçümler (${stamp})`], XLSX_STYLE.TITLE);
            await sh.addRow(['Ölçüm', 'Değer'], XLSX_STYLE.HEADER_BLUE);
            for (const k of [...METRIC_KEYS, 'volatility', 'approvedRatio', 'verifiedRatio'])
              await sh.addRow([k, cur[k]]);
          });
          await x.addSheet('Eğilim', { widths: [14, ...METRIC_KEYS.map(() => 12)] }, async (sh) => {
            await sh.addRow(['Gün', ...METRIC_KEYS, 'volatility'], XLSX_STYLE.HEADER_BLUE);
            for (const t of trend)
              await sh.addRow([
                t.day,
                ...METRIC_KEYS.map((k) => (t[k] === null ? 'Kullanılamıyor' : t[k])),
                t.volatility,
              ]);
          });
          await x.finish();
        });
        return { fileName: `olcumler_${stamp}.xlsx`, buffer, sources: [...sources] };
      }
      if (s.kind === 'defects_xlsx') {
        if (!TEST_COMPONENTS.some((c) => permits(member.permissions, 'read', c))) return null;
        const found = await prisma.defect.findMany({
          where: { projectId: pid, ...(s.params?.openOnly === false ? {} : { status: { in: DEFECT_OPEN } }) },
          orderBy: { code: 'asc' },
          take: 5000,
        });
        // Belge 25, bulgu 2: alicinin okuyamadigi tipteki testin kusuru rapora girmez.
        const rows = await readableDefects(prisma, pid, member.permissions, found);
        const buffer = await toBuffer(async (out) => {
          const x = new XlsxStreamWriter(out, ['Kusurlar']);
          await x.start();
          await x.addSheet('Kusurlar', { widths: [10, 50, 12, 12, 20] }, async (sh) => {
            await sh.addRow(['Kod', 'Başlık', 'Önem', 'Durum', 'Açılış'], XLSX_STYLE.HEADER_BLUE);
            for (const d of rows) await sh.addRow([d.code, d.title, d.severity, d.status, localMinute(d.createdAt)]);
          });
          await x.finish();
        });
        return { fileName: `kusurlar_${stamp}.xlsx`, buffer };
      }
      // cycle_progress_xlsx
      // Belge 25, bulgu 6: GET /test-cycles/:id ile ayni on kosul (test okuma) ve plan gorunurlugu.
      if (!TEST_COMPONENTS.some((c) => permits(member.permissions, 'read', c))) return null;
      const { cycleProgress, loadVisibleCycle } = await import('./verification.js');
      const cycle = s.params?.cycleId
        ? await loadVisibleCycle(prisma, pid, String(s.params.cycleId)).catch(() => null)
        : null;
      if (!cycle) return null;
      const { progress, rows } = await cycleProgress(prisma, pid, cycle, member.permissions);
      const buffer = await toBuffer(async (out) => {
        const x = new XlsxStreamWriter(out, ['Döngü']);
        await x.start();
        await x.addSheet('Döngü', { widths: [16, 50, 12, 10] }, async (sh) => {
          await sh.addRow([`${cycle.name}: ${progress.passed}/${progress.total} geçti`], XLSX_STYLE.TITLE);
          await sh.addRow(['Test', 'Başlık', 'Sonuç', 'Güncel değil'], XLSX_STYLE.HEADER_BLUE);
          for (const r of rows) await sh.addRow([r.code, r.title, r.status, r.stale ? 'evet' : '']);
        });
        await x.finish();
      });
      return { fileName: `dongu_${cycle.seq}_${stamp}.xlsx`, buffer };
    },
    member.userId,
  );
}

/** Bir zamanlanmis raporu calistirir (arka plan ya da "simdi calistir"). */
export async function runScheduledReport(s, { now = new Date() } = {}) {
  // Uretimden ONCE sahiplen: okunan nextRunAt hala gecerliyse ilerletilir. Esz. bir calisma
  // (arka plan + "simdi calistir") ayni zamani ikinci kez sahiplenemez: cift rapor yok.
  const claim = await prisma.scheduledReport.updateMany({
    where: { id: s.id, nextRunAt: s.nextRunAt },
    data: { nextRunAt: nextRunAfter(s, now), lastRunAt: now },
  });
  if (claim.count !== 1)
    throw bad('Zamanlanmış rapor şu anda çalışıyor ya da değişti. Yenileyin.', 409, 'SCHEDULED_REPORT_BUSY');
  const claimedNext = nextRunAfter(s, now);
  try {
    return await produceScheduledReport(s, now);
  } catch (e) {
    // Tur 2 (R5): sahiplenme lastRunAt'i ilerletti; uretim duserse onceki "ok" durumu kalmasin.
    // Yalniz sahiplenme hala bizdeyse yazilir (arada baska bir calisma sahiplendiyse ezilmez).
    await prisma.scheduledReport
      .updateMany({
        where: { id: s.id, lastRunAt: now, nextRunAt: claimedNext },
        data: { lastStatus: 'error', lastError: String(e?.message || e).slice(0, 400) },
      })
      .catch((err) => logger.warn('report.scheduled_status_failed', { id: s.id, err }));
    throw e;
  }
}

async function produceScheduledReport(s, now) {
  // Arka plan görevi tam kapsamla başlar. Dar bir işlemde okuma ve çıktı aynı sınırı kullanır.
  const level = Math.min(currentClearance() ?? MAX_DATA_LEVEL, MAX_DATA_LEVEL);
  const ids = Array.isArray(s.recipients) ? s.recipients.map(String) : [];
  const members = await projectMembers(prisma, s.projectId, ids);
  let produced = 0;
  let skipped = 0;
  for (const id of ids) {
    const m = members.get(id);
    // Uyeligi ya da okuma izni dusen aliciya rapor uretilmez (yetki o anki haliyle).
    if (!m || !permits(m.permissions, 'read')) {
      skipped += 1;
      continue;
    }
    const out = await buildReportFor(m, s.projectId, s, level);
    if (!out) {
      skipped += 1;
      continue;
    }
    await withAccessScope(
      level,
      () =>
        prisma.$transaction(async (tx) => {
          const g = await tx.generatedReport.create({
            data: {
              projectId: s.projectId,
              scheduledReportId: s.id,
              recipientId: id,
              kind: s.kind,
              fileName: out.fileName,
              mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              content: out.buffer,
              size: out.buffer.length,
              clearanceLevel: level,
            },
          });
          if (out.sources) {
            const [p] =
              await tx.$queryRaw`INSERT INTO "WhatIfPublication"(id,"projectId") VALUES(gen_random_uuid()::text,${s.projectId}) RETURNING id`;
            await tx.$executeRaw`INSERT INTO "WhatIfPublicationRef"("projectId","publicationId",kind,"entityId") VALUES(${s.projectId},${p.id},'revisionMetricReport',${g.id})`;
            if (out.sources.length)
              await tx.$executeRaw`INSERT INTO "WhatIfPublicationRef"("projectId","publicationId",kind,"entityId")
              SELECT m."projectId",${p.id},'changeRequest',m."entityId" FROM "WhatIfPublicationRef" m
              WHERE m."projectId"=${s.projectId} AND m.kind='revisionChangeRequest' AND m."publicationId"=ANY(${out.sources}::text[])`;
          }
          await notify(tx, {
            projectId: s.projectId,
            type: 'report_ready',
            recipients: [id],
            allowSelf: true,
            clearanceLevel: 1,
            title: `Rapor hazır: ${s.name}`.slice(0, 300),
            body: out.fileName,
            mailLine: `"${s.name}" raporu hazır; indirmek için bağlantıyı açın.`,
            target: { page: 'report', projectId: s.projectId, reportId: g.id },
          });
        }),
      m.userId,
    );
    produced += 1;
  }
  // Calisma sirasinda silinen zamanlama hata degildir (updateMany: satir yoksa 0).
  await prisma.scheduledReport.updateMany({
    where: { id: s.id },
    data: {
      lastRunAt: now,
      lastStatus: `ok: ${produced} üretildi, ${skipped} atlandı`,
      lastError: null,
    },
  });
  return { produced, skipped };
}

/** Arka plan isi: zamani gelen raporlar. */
export async function runDueScheduledReports(db, { now = new Date() } = {}) {
  // Arsivdeki projenin zamanlanmis raporu calismaz (sorguda elenir: kotayi doldurmaz; arsivden cikinca devam).
  const due = await db.scheduledReport.findMany({
    where: { isActive: true, nextRunAt: { lte: now }, project: ACTIVE_PROJECT },
    take: 20,
  });
  for (const s of due) {
    try {
      await runScheduledReport(s, { now });
    } catch (e) {
      // Baska bir calisma sahiplendi: hata degil.
      if (e?.code === 'SCHEDULED_REPORT_BUSY') continue;
      logger.warn('report.scheduled_failed', { id: s.id, err: e });
      // updateMany: calisma sirasinda silinen zamanlama P2025 ile tum toplu isi durdurmaz.
      await db.scheduledReport
        .updateMany({
          where: { id: s.id },
          data: { lastRunAt: now, lastStatus: 'error', lastError: String(e?.message || e).slice(0, 400) },
        })
        .catch((err) => logger.warn('report.scheduled_status_failed', { id: s.id, err }));
      // Sahiplenmeden once dusen calisma da ayni zamani tekrar tekrar denemesin.
      await db.scheduledReport
        .updateMany({ where: { id: s.id, nextRunAt: s.nextRunAt }, data: { nextRunAt: nextRunAfter(s, now) } })
        .catch(() => {});
    }
  }
  return due.length;
}

function normalizeSchedule(b, { partial = false } = {}) {
  const out = {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 120)
      throw bad('name zorunlu (en fazla 120).', 400, 'INVALID_FIELD', { field: 'name' });
    out.name = b.name.trim();
  }
  if (b.kind !== undefined || !partial) {
    if (!REPORT_KINDS.includes(b.kind)) throw bad(`kind ${REPORT_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
    out.kind = b.kind;
  }
  if (b.frequency !== undefined || !partial) {
    const f = b.frequency ?? 'weekly';
    if (!FREQUENCIES.includes(f)) throw bad(`frequency ${FREQUENCIES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
    out.frequency = f;
  }
  if (b.weekday !== undefined) {
    if (b.weekday !== null && !(Number.isInteger(b.weekday) && b.weekday >= 0 && b.weekday <= 6))
      throw bad('weekday 0 (Pazar) – 6 olmalı.', 400, 'INVALID_FIELD');
    out.weekday = b.weekday;
  }
  if (b.hour !== undefined || !partial) {
    const h = b.hour ?? 7;
    if (!Number.isInteger(h) || h < 0 || h > 23) throw bad('hour 0-23 olmalı (UTC).', 400, 'INVALID_FIELD');
    out.hour = h;
  }
  if (b.params !== undefined) {
    if (!b.params || typeof b.params !== 'object' || Array.isArray(b.params))
      throw bad('params nesne olmalı.', 400, 'INVALID_FIELD');
    out.params = b.params;
  }
  if (b.isActive !== undefined) {
    if (typeof b.isActive !== 'boolean') throw bad('isActive true/false olmalı.', 400, 'INVALID_FIELD');
    out.isActive = b.isActive;
  }
  return out;
}

async function assertRecipients(pid, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 50)
    throw bad('recipients 1-50 kullanıcı olmalı.', 400, 'INVALID_FIELD', { field: 'recipients' });
  const uniq = [...new Set(ids.map(String))];
  const members = await projectMembers(prisma, pid, uniq);
  const missing = uniq.filter((id) => !members.has(id));
  if (missing.length) throw bad('Alıcılar projenin aktif üyesi olmalı.', 400, 'INVALID_RECIPIENT', { missing });
  return uniq;
}

/**
 * Rapor tanimlarini yalniz proje lideri, tanimi olusturan ve alicilar gorur (T2-E, belge 25 aday 4).
 * Lider: tum tanimlar. Digerleri: kendi tanimi ya da kendisinin alici oldugu tanim; baska uyeler icin
 * tanim listede yoktur, tekil okuma 404 verir.
 */
// Tur 2 (A2-7): okuma kapsami yazma kapisiyla (assertLead) AYNI yuklem: lider ya da manage_projects.
async function isLeadEquivalent(req) {
  if (isProjectLead(req)) return true;
  return permits(await userPermissions(prisma, req), 'manage_projects');
}
const scheduleScope = (req, pid, lead) => {
  if (lead) return { projectId: pid };
  const me = actorOf(req);
  return { projectId: pid, OR: [{ ownerId: me }, { recipients: { array_contains: [me] } }] };
};
/** Alici diger alicilarin kimligini gormez: yalniz kendi alicilgi + sayi. */
const scheduleViewFor = (req, s, lead) => {
  const v = scheduleView(s);
  const all = Array.isArray(s.recipients) ? s.recipients.map(String) : [];
  const me = actorOf(req);
  v.recipientCount = all.length;
  if (!lead && s.ownerId !== me) {
    v.recipients = all.includes(me) ? [me] : [];
    v.lastError = null;
  }
  return v;
};

const scheduleView = (s) => ({
  id: s.id,
  name: s.name,
  kind: s.kind,
  params: s.params,
  frequency: s.frequency,
  weekday: s.weekday,
  hour: s.hour,
  recipients: s.recipients,
  ownerId: s.ownerId,
  isActive: s.isActive,
  lastRunAt: s.lastRunAt,
  nextRunAt: s.nextRunAt,
  lastStatus: s.lastStatus,
  lastError: s.lastError,
  updatedAt: s.updatedAt,
});

// ---------------------------------------------------------------------------
//  Rotalar
// ---------------------------------------------------------------------------
async function assertRead(req) {
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read')) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return perms;
}
async function assertLead(req) {
  if (await isLeadEquivalent(req)) return;
  throw bad('Bu işlemi yalnız Proje Yürütücüsü yapabilir.', 403, 'PERMISSION_DENIED');
}
const parseDay = (v, label) => {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !DAY_RE.test(v)) throw bad(`${label} YYYY-MM-DD olmalı.`, 400, 'INVALID_FIELD');
  return v;
};

export function metricsRouter() {
  const r = express.Router({ mergeParams: true });
  r.use(['/metrics', '/dashboards', '/scheduled-reports', '/reports/generated'], (req, _res, next) => {
    const level = Math.min(currentClearance() ?? 1, req.auth?.clearanceLevel ?? MAX_DATA_LEVEL);
    return level === currentClearance() ? next() : withAccessScope(level, next);
  });

  r.get(
    '/metrics/current',
    wrap(async (req, res) => {
      await assertAggregateRead(req);
      const pid = req.params.pid;
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      if (
        documentId &&
        !(await prisma.document.findFirst({ where: { id: documentId, projectId: pid }, select: { id: true } }))
      )
        throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const level = currentClearance() ?? 1;
      const m = await computeMetrics(prisma, pid, { documentId, maxLevel: level });
      res.set('Cache-Control', 'no-store').json({ at: new Date(), documentId, ...sumForLevel(m, level) });
    }),
  );
  r.get(
    '/metrics/trend',
    wrap(async (req, res) => {
      await assertAggregateRead(req);
      const pid = req.params.pid;
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      if (
        documentId &&
        !(await prisma.document.findFirst({ where: { id: documentId, projectId: pid }, select: { id: true } }))
      )
        throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const to = parseDay(req.query.to, 'to') || dayOf();
      const from = parseDay(req.query.from, 'from') || addDays(to, -29);
      if (from > to) throw bad('from, to tarihinden sonra olamaz.', 400, 'INVALID_FIELD');
      const level = currentClearance() ?? 1;
      // 50 madde (35): kapsama gecmisinin basladigi gun (ozellik yayinlandiktan sonraki ilk gercek goruntu).
      const [since] = await prisma.$queryRaw`SELECT MIN(day) AS day FROM "MetricSnapshot"
        WHERE "projectId" = ${pid} AND "scopeKey" = ${documentId || 'project'} AND metrics ? 'coverage'`;
      res.set('Cache-Control', 'no-store').json({
        from,
        to,
        documentId,
        coverageSince: since?.day ?? null,
        series: await trendFor(pid, level, { from, to, documentId }),
      });
    }),
  );
  r.get(
    '/metrics/volatility',
    wrap(async (req, res) => {
      await assertAggregateRead(req);
      const to = parseDay(req.query.to, 'to') || dayOf();
      const from = parseDay(req.query.from, 'from') || addDays(to, -29);
      res.json(
        await volatilityOf(prisma, req.params.pid, {
          from: dayStart(from),
          to: dayEnd(to),
          maxLevel: currentClearance() ?? 1,
        }),
      );
    }),
  );
  r.post(
    '/metrics/snapshot',
    wrap(async (req, res) => {
      await assertLead(req);
      const pid = req.params.pid;
      const day = dayOf();
      // Tum seviyeler sayilir (anlik goruntu okuyana gore suzulerek okunur).
      const n = await takeSnapshots(prisma, pid, { day });
      await audit(prisma, pid, {
        action: 'METRIC_SNAPSHOT',
        entityType: 'metrics',
        entityId: pid,
        actor: actorOf(req),
        message: `Ölçüm anlık görüntüsü alındı (${day}, ${n} kapsam).`,
      });
      res.json({ day, scopes: n });
    }),
  );
  r.post(
    '/metrics/backfill',
    wrap(async (req, res) => {
      await assertLead(req);
      const pid = req.params.pid;
      const days = Number(req.body?.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) throw bad('days 1-365 olmalı.', 400, 'INVALID_FIELD');
      // Proje basina TEK doldurma: islem boyunca tutulan, bekletmeyen (try) transaction kilidi.
      // Veritabani duzeyinde oldugu icin cok surecli kurulumda da gecerlidir; kilit proje yazma
      // kilidinden (lockProject) ayridir, baska yazmalari engellemez. Ikinci istek beklemez, reddedilir.
      const created = await prisma.$transaction(
        async (lockTx) => {
          const [lock] =
            await lockTx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtext(${`metrics-backfill:${pid}`})) AS held`;
          if (!lock.held)
            throw bad('Bu projede ölçüm geçmişi doldurma zaten sürüyor.', 409, 'METRICS_BACKFILL_IN_PROGRESS');
          const have = new Set(
            (
              await lockTx.metricSnapshot.findMany({
                where: { projectId: pid, scopeKey: 'project' },
                select: { day: true },
              })
            ).map((x) => x.day),
          );
          let made = 0;
          for (let i = days; i >= 1; i--) {
            const day = dayOf(new Date(Date.now() - i * 86400000));
            if (have.has(day)) continue;
            // Gecmis gun: degisen sayisi ItemVersion'dan kesin; durum sayaclari bugunku halden (yaklasik).
            // Kilidi tutan baglanti kullanilir: ayri baglanti istemek tek baglantili havuzda
            // (DATABASE_POOL_SIZE=1) kendi kendini bekletirdi.
            await takeSnapshots(lockTx, pid, { day, backfilled: true });
            made += 1;
          }
          return made;
        },
        { maxWait: 5000, timeout: BACKFILL_TX_TIMEOUT_MS },
      );
      const n = created;
      await audit(prisma, pid, {
        action: 'METRIC_BACKFILL',
        entityType: 'metrics',
        entityId: pid,
        actor: actorOf(req),
        newValue: auditValue({ days, created: n }),
        message: `Ölçüm geçmişi dolduruldu: ${n} gün.`,
      });
      res.json({ created: n });
    }),
  );

  // ---- Panolar ---------------------------------------------------------------
  r.get(
    '/dashboards',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const rows = await prisma.dashboard.findMany({
        where: { projectId: pid, OR: [{ ownerId: null }, { ownerId: actorOf(req) }] },
        orderBy: [{ ownerId: 'asc' }, { name: 'asc' }],
      });
      res.set('Cache-Control', 'no-store').json({
        data: rows.map(dashboardView),
        catalog: {
          widgetTypes: WIDGET_TYPES,
          metrics: [...METRIC_KEYS, 'volatility', 'approvedRatio', 'verifiedRatio'],
          distributions: DISTRIBUTIONS,
          listSources: LIST_SOURCES,
        },
      });
    }),
  );
  r.post(
    '/dashboards',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const scope = b.scope === 'project' ? 'project' : 'user';
      if (scope === 'project') await assertLead(req);
      if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 120)
        throw bad('name zorunlu (en fazla 120).', 400, 'INVALID_FIELD', { field: 'name' });
      const widgets = normalizeWidgets(b.widgets ?? []);
      const d = await projectTx(pid, async (tx) => {
        const ownerId = scope === 'project' ? null : actorOf(req);
        if (b.isDefault === true)
          await tx.dashboard.updateMany({ where: { projectId: pid, ownerId }, data: { isDefault: false } });
        const row = await tx.dashboard.create({
          data: {
            projectId: pid,
            ownerId,
            name: b.name.trim(),
            widgets,
            isDefault: b.isDefault === true,
            createdBy: actorOf(req),
            updatedBy: actorOf(req),
          },
        });
        if (scope === 'project')
          await audit(tx, pid, {
            action: 'DASHBOARD_CREATE',
            entityType: 'dashboard',
            entityId: row.id,
            actor: actorOf(req),
            message: `Proje panosu oluşturuldu: ${row.name}.`,
          });
        return row;
      });
      res.status(201).json(dashboardView(d));
    }),
  );
  const loadDashboard = async (req, pid, id, { write = false } = {}) => {
    const d = await prisma.dashboard.findFirst({ where: { id: String(id), projectId: pid } });
    if (!d || (d.ownerId && d.ownerId !== actorOf(req))) throw bad('Pano bulunamadı.', 404, 'NOT_FOUND');
    if (write && !d.ownerId) await assertLead(req);
    return d;
  };
  r.put(
    '/dashboards/:id',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const d0 = await loadDashboard(req, pid, req.params.id, { write: true });
      if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== d0.version)
        throw Object.assign(bad('Pano başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
          currentVersion: d0.version,
        });
      const data = {};
      if (b.name !== undefined) {
        if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 120)
          throw bad('name zorunlu (en fazla 120).', 400, 'INVALID_FIELD');
        data.name = b.name.trim();
      }
      if (b.widgets !== undefined) data.widgets = normalizeWidgets(b.widgets);
      if (b.isDefault !== undefined) data.isDefault = b.isDefault === true;
      const d = await projectTx(pid, async (tx) => {
        // Surum denetimi yazmayla ATOMIK: kosullu guncelleme (expectedVersion verildiyse).
        const claimed = await tx.dashboard.updateMany({
          where: {
            id: d0.id,
            projectId: pid,
            ...(Number.isInteger(b.expectedVersion) ? { version: b.expectedVersion } : {}),
          },
          data: { ...data, updatedBy: actorOf(req), version: { increment: 1 } },
        });
        if (claimed.count !== 1) {
          const cur = await tx.dashboard.findFirst({ where: { id: d0.id, projectId: pid }, select: { version: true } });
          if (!cur) throw bad('Pano bulunamadı.', 404, 'NOT_FOUND');
          throw Object.assign(bad('Pano başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
            currentVersion: cur.version,
          });
        }
        if (data.isDefault)
          await tx.dashboard.updateMany({
            where: { projectId: pid, ownerId: d0.ownerId, id: { not: d0.id } },
            data: { isDefault: false },
          });
        const row = await tx.dashboard.findUnique({ where: { id: d0.id } });
        if (!d0.ownerId)
          await audit(tx, pid, {
            action: 'DASHBOARD_UPDATE',
            entityType: 'dashboard',
            entityId: row.id,
            actor: actorOf(req),
            field: Object.keys(data).join(','),
            message: `Proje panosu güncellendi: ${row.name}.`,
          });
        return row;
      });
      res.json(dashboardView(d));
    }),
  );
  r.delete(
    '/dashboards/:id',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const d0 = await loadDashboard(req, pid, req.params.id, { write: true });
      await projectTx(pid, async (tx) => {
        await tx.dashboard.delete({ where: { id: d0.id } });
        if (!d0.ownerId)
          await audit(tx, pid, {
            action: 'DASHBOARD_DELETE',
            entityType: 'dashboard',
            entityId: d0.id,
            actor: actorOf(req),
            message: `Proje panosu silindi: ${d0.name}.`,
          });
      });
      res.json({ ok: true });
    }),
  );
  r.get(
    '/dashboards/:id/data',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const d = await loadDashboard(req, pid, req.params.id);
      const cache = new Map();
      const widgets = [];
      for (const w of Array.isArray(d.widgets) ? d.widgets : [])
        widgets.push({ id: w.id, type: w.type, data: await widgetData(req, pid, w, cache) });
      res.set('Cache-Control', 'no-store').json({ id: d.id, at: new Date(), widgets });
    }),
  );

  // ---- Zamanlanmis raporlar ----------------------------------------------------
  r.get(
    '/scheduled-reports',
    wrap(async (req, res) => {
      await assertRead(req);
      const lead = await isLeadEquivalent(req);
      const rows = await prisma.scheduledReport.findMany({
        where: scheduleScope(req, req.params.pid, lead),
        orderBy: { name: 'asc' },
      });
      res
        .set('Cache-Control', 'no-store')
        .json({ data: rows.map((x) => scheduleViewFor(req, x, lead)), kinds: REPORT_KINDS });
    }),
  );
  r.get(
    '/scheduled-reports/:id',
    wrap(async (req, res) => {
      await assertRead(req);
      const lead = await isLeadEquivalent(req);
      const s0 = await prisma.scheduledReport.findFirst({
        where: { ...scheduleScope(req, req.params.pid, lead), id: String(req.params.id) },
      });
      if (!s0) throw bad('Zamanlanmış rapor bulunamadı.', 404, 'NOT_FOUND');
      res.set('Cache-Control', 'no-store').json(scheduleViewFor(req, s0, lead));
    }),
  );
  r.post(
    '/scheduled-reports',
    wrap(async (req, res) => {
      await assertLead(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const data = normalizeSchedule(b);
      if (data.kind === 'cycle_progress_xlsx') {
        const c = b.params?.cycleId
          ? await prisma.testCycle.findFirst({
              where: { id: String(b.params.cycleId), projectId: pid },
              select: { id: true },
            })
          : null;
        if (!c) throw bad('cycle_progress_xlsx için params.cycleId geçerli bir döngü olmalı.', 400, 'INVALID_FIELD');
      }
      const recipients = await assertRecipients(pid, b.recipients);
      const s = await projectTx(pid, async (tx) => {
        const row = await tx.scheduledReport.create({
          data: {
            projectId: pid,
            ownerId: actorOf(req),
            ...data,
            params: data.params || {},
            recipients,
            nextRunAt: nextRunAfter({ ...data, weekday: data.weekday ?? null }),
          },
        });
        await audit(tx, pid, {
          action: 'SCHEDULED_REPORT_CREATE',
          entityType: 'scheduled-report',
          entityId: row.id,
          actor: actorOf(req),
          newValue: auditValue({ kind: row.kind, frequency: row.frequency, recipients: recipients.length }),
          message: `Zamanlanmış rapor eklendi: ${row.name}.`,
        });
        return row;
      });
      res.status(201).json(scheduleViewFor(req, s, true));
    }),
  );
  r.patch(
    '/scheduled-reports/:id',
    wrap(async (req, res) => {
      await assertLead(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const s0 = await prisma.scheduledReport.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!s0) throw bad('Zamanlanmış rapor bulunamadı.', 404, 'NOT_FOUND');
      const data = normalizeSchedule(b, { partial: true });
      if (b.recipients !== undefined) data.recipients = await assertRecipients(pid, b.recipients);
      const merged = { ...s0, ...data };
      const s = await projectTx(pid, async (tx) => {
        const row = await tx.scheduledReport.update({
          where: { id: s0.id },
          data: { ...data, nextRunAt: nextRunAfter(merged) },
        });
        await audit(tx, pid, {
          action: 'SCHEDULED_REPORT_UPDATE',
          entityType: 'scheduled-report',
          entityId: row.id,
          actor: actorOf(req),
          field: Object.keys(data).join(','),
          message: `Zamanlanmış rapor güncellendi: ${row.name}.`,
        });
        return row;
      });
      res.json(scheduleViewFor(req, s, true));
    }),
  );
  r.delete(
    '/scheduled-reports/:id',
    wrap(async (req, res) => {
      await assertLead(req);
      const pid = req.params.pid;
      const s0 = await prisma.scheduledReport.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!s0) throw bad('Zamanlanmış rapor bulunamadı.', 404, 'NOT_FOUND');
      const reason = reasonOf(req);
      await projectTx(pid, async (tx) => {
        await tx.scheduledReport.delete({ where: { id: s0.id } });
        await audit(tx, pid, {
          action: 'SCHEDULED_REPORT_DELETE',
          entityType: 'scheduled-report',
          entityId: s0.id,
          actor: actorOf(req),
          reason,
          message: `Zamanlanmış rapor silindi: ${s0.name}.`,
        });
      });
      res.json({ ok: true });
    }),
  );
  r.post(
    '/scheduled-reports/:id/run',
    wrap(async (req, res) => {
      await assertLead(req);
      const pid = req.params.pid;
      const s0 = await prisma.scheduledReport.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!s0) throw bad('Zamanlanmış rapor bulunamadı.', 404, 'NOT_FOUND');
      const out = await runScheduledReport(s0);
      await audit(prisma, pid, {
        action: 'SCHEDULED_REPORT_RUN',
        entityType: 'scheduled-report',
        entityId: s0.id,
        actor: actorOf(req),
        newValue: auditValue(out),
        message: `Zamanlanmış rapor elle çalıştırıldı: ${s0.name} (${out.produced} üretildi).`,
      });
      res.json(out);
    }),
  );
  r.get(
    '/reports/generated',
    wrap(async (req, res) => {
      const canReadMetrics = await aggregateReadable(prisma, req.params.pid, await userPermissions(prisma, req));
      const actor = actorOf(req),
        level = currentClearance() ?? 1,
        pid = req.params.pid;
      const rows =
        await prisma.$queryRaw`SELECT g.id,g.kind,g."fileName",g.size,g."scheduledReportId",g."createdAt" FROM "GeneratedReport" g
        WHERE g."projectId"=${pid} AND g."recipientId"=${actor} AND g."clearanceLevel"<=${level}::int AND (${canReadMetrics} OR g.kind<>'metrics_xlsx')
         AND gitsis_revision_report_allowed(g,${actor},${level}::int) ORDER BY g."createdAt" DESC,g.id DESC LIMIT 100`;
      res.set('Cache-Control', 'no-store').json({ data: rows });
    }),
  );
  r.get(
    '/reports/generated/:id',
    wrap(async (req, res) => {
      const canReadMetrics = await aggregateReadable(prisma, req.params.pid, await userPermissions(prisma, req));
      // Yalniz alicisi indirir; etiket alicinin uretim anindaki seviyesi (gizlilik SQL'de).
      const actor = actorOf(req),
        level = currentClearance() ?? 1,
        pid = req.params.pid;
      const [g] =
        await prisma.$queryRaw`SELECT g.* FROM "GeneratedReport" g WHERE g.id=${String(req.params.id)} AND g."projectId"=${pid}
       AND g."recipientId"=${actor} AND g."clearanceLevel"<=${level}::int AND (${canReadMetrics} OR g.kind<>'metrics_xlsx')
       AND gitsis_revision_report_allowed(g,${actor},${level}::int)`;
      if (!g) throw bad('Rapor bulunamadı.', 404, 'NOT_FOUND');
      res
        .set('Content-Type', g.mimeType)
        .set('Content-Disposition', `attachment; filename="${g.fileName}"`)
        .set('Cache-Control', 'no-store')
        .send(Buffer.from(g.content));
    }),
  );
  return r;
}
