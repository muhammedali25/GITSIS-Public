// ============================================================================
//  verification.js — Adim 10, Asama 4 kalani (00 §11 satir 10 "test dongusu,
//  kusur, ek"; 03 IP-4.4 / IP-4.5 / IP-4.7; 09 3.13.3, 3.5.16; sozlesme 16 §4–§6).
//
//    Test ortami   GET/POST /test-environments, PATCH /test-environments/:id
//    Test plani    GET/POST /test-plans, GET/PATCH /test-plans/:id,
//                  POST /test-plans/:id/items, POST /test-plans/:id/items/remove
//    Test dongusu  POST /test-plans/:id/cycles, GET/PATCH /test-cycles/:cycleId
//                  (kosum: POST /testcases/:id/runs { cycleId } — testRuns.js)
//    Kusur         GET/POST /defects, GET/PATCH /defects/:id, POST /defects/:id/links,
//                  POST /defects/:id/links/remove
//    Ek            GET/POST /attachments, POST /attachments/:id/invalidate, DELETE /attachments/:id
//
//  Ilkeler: kosumlar append-only kalir (dongu kimligi kosum aninda yazilir); dongu
//  ilerlemesi dongudeki SON kosumdan sayilir (Gecti / Kaldi / Engelli / Kosulmadi, bayat
//  kosum ayrica). Kusur, kosum / test ile `reveals`, gereksinimle `affects` bagi tasir;
//  etiketi baglarinin en yuksegidir (DB tetikleyicisi). Kosum eki silinemez, yalniz bir
//  kez "gecersiz" isaretlenir (DB tetikleyicisi); ek dosyasi ogesinden gizli olamaz.
//  Yeni izin anahtari YOK: plan / dongu / ortam yonetimi = proje lideri ya da herhangi bir
//  test bileseninde `write`; kusur acma = testte `execute_test` (yoksa `write`).
// ============================================================================
import express from 'express';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  authorNameOf,
  reasonOf,
  isProjectLead,
  assertUuid,
} from './chainCommon.js';
import { userPermissions, permits, permitsExecuteTest } from './permissions.js';
import { componentKeyOf, currentModel, VERIFICATION_LINK_TYPE } from './dataModel.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { nextSeq } from './reviewCommon.js';
import { insertUsedIdentifiers } from './idGen.js';
import { contentHashSql, legacyContentHashSql, contentKeySql, runIsCurrent, effectiveResultSql } from './testRuns.js';
import { assertClearance, currentClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { notify } from './notifications.js';
import { DEFECT_STATUS_TR } from './trLabels.js';

export const PLAN_STATUSES = ['draft', 'active', 'closed'];
export const CYCLE_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'];
export const CYCLE_TRANSITIONS = {
  planned: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};
export const DEFECT_SEVERITIES = ['critical', 'major', 'minor', 'trivial'];
export const DEFECT_STATUSES = ['open', 'in_progress', 'resolved', 'verified', 'closed', 'rejected'];
export const DEFECT_OPEN = ['open', 'in_progress', 'resolved'];
// Kusur durum akisi: kimin (her yazma yetkili) ve gerekce gerekip gerekmedigi.
export const DEFECT_TRANSITIONS = {
  open: ['in_progress', 'resolved', 'rejected'],
  in_progress: ['open', 'resolved', 'rejected'],
  resolved: ['verified', 'open'],
  verified: ['closed', 'open'],
  closed: ['open'],
  rejected: ['open'],
};
const REASON_STATUSES = new Set(['rejected']);
const REOPEN_FROM = new Set(['resolved', 'verified', 'closed', 'rejected']);
export const ATTACHMENT_ENTITY_TYPES = ['testrun', 'requirement', 'testcase', 'defect'];
export const DEFECT_LINK_KINDS = ['reveals', 'affects'];
export const LIMITS = Object.freeze({
  planItems: 5000,
  addItems: 1000,
  configKeys: 50,
  list: 500,
  planCycles: 200,
  environments: 500,
  removeItems: 1000,
});

const PLAN_CODE_KIND = 'testPlanCode';
const DEFECT_CODE_KIND = 'defectCode';
const planCode = (seq) => `TP-${String(seq).padStart(3, '0')}`;
const defectCode = (seq) => `DF-${String(seq).padStart(3, '0')}`;

async function nextCode(tx, pid, kind, scope, fmt) {
  for (let i = 0; i < 1000; i++) {
    const seq = await nextSeq(tx, pid, scope);
    const code = fmt(seq);
    const used =
      await tx.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId" = ${pid} AND kind = ${kind} AND value = ${code}`;
    if (used.length) continue;
    await insertUsedIdentifiers(tx, pid, kind, [code]);
    return code;
  }
  throw bad('Kod üretilemedi.', 500);
}

// ---------------------------------------------------------------------------
//  Yetki yardimcilari
// ---------------------------------------------------------------------------
const testComponents = () => {
  const m = currentModel();
  return [...new Set(m.typesOf('test').map((t) => m.componentKeyOf('testcase', t)))];
};
async function permsOf(req) {
  return userPermissions(prisma, req);
}
/** Plan / dongu / ortam yonetimi: proje lideri ya da herhangi bir test bileseninde write. */
async function assertTestManager(req) {
  if (isProjectLead(req)) return;
  const perms = await permsOf(req);
  if (testComponents().some((c) => permits(perms, 'write', c))) return;
  throw bad(
    'Test planı, döngü ve ortamlarını yalnız test yazma yetkisi olanlar yönetebilir.',
    403,
    'PERMISSION_DENIED',
  );
}
async function assertReadTests(req) {
  const perms = await permsOf(req);
  if (!testComponents().some((c) => permits(perms, 'read', c)))
    throw bad('Testleri okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return perms;
}
const readableTest = (perms, t) => permits(perms, 'read', componentKeyOf('testcase', t.type));

function optText(v, label, max) {
  if (v === undefined) return undefined;
  if (v === null) return '';
  if (typeof v !== 'string') throw bad(`${label} metin olmalı.`, 400, 'INVALID_FIELD', { field: label });
  const t = v.trim();
  if (t.length > max) throw bad(`${label} en fazla ${max} karakter.`, 400, 'INVALID_FIELD', { field: label });
  return t;
}
function optDate(v, label) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  if (typeof v !== 'string' || Number.isNaN(d.getTime()))
    throw bad(`${label} ISO-8601 tarih olmalı.`, 400, 'INVALID_FIELD', { field: label });
  return d;
}
function optClearance(v, { min = 1 } = {}) {
  if (v === undefined) return undefined;
  const lvl = Number(v);
  if (!isValidClearanceLevel(lvl)) throw bad('clearanceLevel 1-5 arasında olmalı.', 400, 'INVALID_CLEARANCE');
  if (lvl < min) throw bad('Gizlilik seviyesi düşürülemez.', 400, 'CLEARANCE_DOWNGRADE');
  assertClearance(lvl);
  return lvl;
}
function normalizeConfiguration(v) {
  if (v === undefined) return undefined;
  if (v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('configuration nesne olmalı.', 400, 'INVALID_FIELD');
  const entries = Object.entries(v);
  if (entries.length > LIMITS.configKeys)
    throw bad(`configuration en fazla ${LIMITS.configKeys} anahtar.`, 400, 'INVALID_FIELD');
  const out = {};
  for (const [k, val] of entries) {
    if (!/^[\p{L}\p{N} _.-]{1,60}$/u.test(k))
      throw bad(`configuration anahtarı geçersiz: ${k.slice(0, 40)}`, 400, 'INVALID_FIELD');
    out[k] = String(val ?? '').slice(0, 500);
  }
  return out;
}
const versionConflict = (cur) =>
  Object.assign(bad('Kayıt başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), { currentVersion: cur });

// ---------------------------------------------------------------------------
//  Dongu ilerlemesi (dongudeki son kosum; gecerlilik = test icerigi degismedi)
// ---------------------------------------------------------------------------
/**
 * @returns {{ progress, rows }} rows: plan kalemleri (okunabilir testler) + dongudeki son kosum.
 *  status: 'Passed'|'Failed'|'Blocked'|'Not Run'; stale: son kosum testin eski icerigine ait.
 */
export async function cycleProgress(db, pid, cycle, perms) {
  return (await cycleProgressMany(db, pid, [cycle], perms)).get(cycle.id);
}

/**
 * Birden cok dongunun ilerlemesi SABIT sayida sorguyla (T2-E, belge 25 aday 2): plan kalemleri
 * (plan basina bir kez), kosumlar (tum dongu + test cifti icin tek sorgu) ve icerik ozetleri (tek sorgu).
 * @returns {Map<string,{progress,rows}>} dongu kimligine gore
 */
export async function cycleProgressMany(db, pid, cycles, perms) {
  const result = new Map();
  if (!cycles.length) return result;
  const planIds = [...new Set(cycles.map((c) => c.planId))];
  const allItems = await db.testPlanItem.findMany({
    where: { planId: { in: planIds } },
    orderBy: [{ sortIndex: 'asc' }, { addedAt: 'asc' }],
    include: {
      testCase: {
        select: { id: true, text_id: true, title: true, type: true, version: true, verificationStatus: true },
      },
    },
  });
  const testsOfPlan = new Map(planIds.map((id) => [id, []]));
  for (const i of allItems)
    if (i.testCase && readableTest(perms, i.testCase)) testsOfPlan.get(i.planId).push(i.testCase);
  const ids = [...new Set([...testsOfPlan.values()].flat().map((t) => t.id))];
  const cycleIds = cycles.map((c) => c.id);
  const level = currentClearance() ?? 5;
  const runs = ids.length
    ? await db.$queryRaw`
      SELECT DISTINCT ON (r."cycleId", r."testCaseId") r.id, r."cycleId", r."testCaseId", ${effectiveResultSql} AS result, r."executedAt",
             r."executedByName", r."contentHash", r."contentKey", r."testVersion", r.build, r.environment
        FROM "TestRun" r JOIN "TestCase" t ON t.id = r."testCaseId"
       WHERE r."projectId" = ${pid} AND r."cycleId" = ANY(${cycleIds}::text[]) AND r."testCaseId" = ANY(${ids}::text[])
         AND t."clearanceLevel" <= ${level} AND t."deletedAt" IS NULL
       ORDER BY r."cycleId", r."testCaseId", r.seq DESC`
    : [];
  const hashes = ids.length
    ? await db.$queryRaw`
      SELECT t.id, ${contentHashSql('t')} AS h, ${legacyContentHashSql('t')} AS lh, ${contentKeySql('t')} AS k
        FROM "TestCase" t
       WHERE t.id = ANY(${ids}::text[]) AND t."clearanceLevel" <= ${level}`
    : [];
  const hashOf = new Map(hashes.map((h) => [h.id, h]));
  const runOf = new Map(runs.map((r) => [`${r.cycleId}|${r.testCaseId}`, r]));
  for (const cycle of cycles) {
    const tests = testsOfPlan.get(cycle.planId) ?? [];
    const progress = { total: tests.length, passed: 0, failed: 0, blocked: 0, notRun: 0, stale: 0 };
    const rows = tests.map((t) => {
      const r = runOf.get(`${cycle.id}|${t.id}`);
      const h = hashOf.get(t.id);
      const stale = Boolean(r && h && !runIsCurrent(r, h));
      const status = r ? r.result : 'Not Run';
      if (status === 'Passed') progress.passed += 1;
      else if (status === 'Failed') progress.failed += 1;
      else if (status === 'Blocked') progress.blocked += 1;
      else if (status === 'Provisional') progress.provisional = (progress.provisional ?? 0) + 1;
      else progress.notRun += 1;
      if (stale) progress.stale += 1;
      return {
        testCaseId: t.id,
        code: t.text_id,
        title: t.title,
        type: t.type,
        version: t.version,
        verificationStatus: t.verificationStatus,
        status,
        stale,
        latestRun: r
          ? {
              id: r.id,
              result: r.result,
              executedAt: r.executedAt,
              executedByName: r.executedByName,
              testVersion: r.testVersion,
              build: r.build,
              environment: r.environment,
            }
          : null,
      };
    });
    progress.executed = progress.total - progress.notRun;
    progress.percentExecuted = progress.total ? Math.round((progress.executed / progress.total) * 100) : 0;
    progress.percentPassed = progress.total ? Math.round((progress.passed / progress.total) * 100) : 0;
    result.set(cycle.id, { progress, rows });
  }
  return result;
}

const envView = (e) => ({
  id: e.id,
  name: e.name,
  description: e.description,
  configuration: e.configuration,
  isActive: e.isActive,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
});
const cycleView = (c) => ({
  id: c.id,
  planId: c.planId,
  seq: c.seq,
  name: c.name,
  build: c.build,
  environmentId: c.environmentId,
  environment: c.environment ? { id: c.environment.id, name: c.environment.name } : null,
  status: c.status,
  plannedStart: c.plannedStart,
  plannedEnd: c.plannedEnd,
  startedAt: c.startedAt,
  completedAt: c.completedAt,
  clearanceLevel: c.clearanceLevel,
  version: c.version,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});
const planView = (p, extra = {}) => ({
  id: p.id,
  code: p.code,
  title: p.title,
  description: p.description,
  status: p.status,
  clearanceLevel: p.clearanceLevel,
  version: p.version,
  createdBy: p.createdBy,
  createdByName: p.createdByName,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  ...extra,
});

async function loadPlan(db, pid, id) {
  const p = await db.testPlan.findFirst({ where: { id: String(id), projectId: pid } });
  if (!p) throw bad('Test planı bulunamadı.', 404, 'NOT_FOUND');
  return p;
}
async function loadCycle(db, pid, id) {
  const c = await db.testCycle.findFirst({
    where: { id: String(id), projectId: pid },
    include: { environment: true, plan: { select: { id: true, code: true, title: true, status: true } } },
  });
  // Dongu, planindan daha dusuk etiketli kalmis olabilir (eski satirlar): plan okunamiyorsa dongu de yok.
  if (!c || !(await db.testPlan.findFirst({ where: { id: c.planId, projectId: pid }, select: { id: true } })))
    throw bad('Test döngüsü bulunamadı.', 404, 'NOT_FOUND');
  return c;
}
export { loadCycle as loadVisibleCycle };

/** Eklenecek testler: gorunur, okunabilir, cop kutusunda degil; yoksa 400 listesiyle. */
async function resolveTests(pid, perms, ids) {
  if (!Array.isArray(ids)) throw bad('testCaseIds dizi olmalı.', 400, 'INVALID_FIELD');
  const uniq = [...new Set(ids.map(String))];
  if (uniq.length > LIMITS.addItems) throw bad(`En fazla ${LIMITS.addItems} test.`, 400, 'TOO_MANY_ITEMS');
  const rows = await prisma.testCase.findMany({
    where: { projectId: pid, id: { in: uniq } },
    select: { id: true, type: true, text_id: true },
  });
  const ok = rows.filter((t) => readableTest(perms, t));
  const found = new Set(ok.map((t) => t.id));
  const missing = uniq.filter((id) => !found.has(id));
  if (missing.length) throw bad('Bazı testler bulunamadı.', 400, 'TEST_NOT_FOUND', { missing });
  return ok;
}

// ---------------------------------------------------------------------------
//  Kusur yardimcilari
// ---------------------------------------------------------------------------
const defectView = (d, links = d.links || []) => ({
  id: d.id,
  code: d.code,
  title: d.title,
  description: d.description,
  severity: d.severity,
  status: d.status,
  resolution: d.resolution,
  externalRef: d.externalRef,
  testRunId: d.testRunId,
  testCaseId: d.testCaseId,
  cycleId: d.cycleId,
  stepIndex: d.stepIndex,
  assigneeId: d.assigneeId,
  clearanceLevel: d.clearanceLevel,
  version: d.version,
  createdBy: d.createdBy,
  createdByName: d.createdByName,
  closedAt: d.closedAt,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  links: links.map((l) => ({ id: l.id, entityType: l.entityType, entityId: l.entityId, kind: l.kind })),
});

/**
 * Kusur gorunumleri; bag listesi okuyanin OKUYABILDIGI ogelerle sinirlanir (T2-E, belge 25 aday 6):
 * okunamayan tipteki gereksinim / test (ya da cop kutusu / ust etiket) icin bag kimligi yanitta yer almaz.
 * Sabit sayida sorgu (turde bir).
 */
async function defectViews(db, pid, perms, defects) {
  const all = defects.flatMap((d) => d.links || []);
  const idsOf = (t) => [...new Set(all.filter((l) => l.entityType === t).map((l) => l.entityId))];
  const [reqIds, testIds, runIds] = [idsOf('requirement'), idsOf('testcase'), idsOf('testrun')];
  const [reqs, tests, runs] = await Promise.all([
    reqIds.length
      ? db.requirement.findMany({ where: { projectId: pid, id: { in: reqIds } }, select: { id: true, type: true } })
      : [],
    testIds.length
      ? db.testCase.findMany({ where: { projectId: pid, id: { in: testIds } }, select: { id: true, type: true } })
      : [],
    runIds.length
      ? db.testRun.findMany({
          where: { projectId: pid, id: { in: runIds } },
          select: { id: true, testCase: { select: { id: true, type: true } } },
        })
      : [],
  ]);
  const okReq = new Set(
    reqs.filter((r) => permits(perms, 'read', componentKeyOf('requirement', r.type))).map((r) => r.id),
  );
  const okTest = new Set(tests.filter((t) => readableTest(perms, t)).map((t) => t.id));
  const okRun = new Set(runs.filter((r) => r.testCase && readableTest(perms, r.testCase)).map((r) => r.id));
  const sets = { requirement: okReq, testcase: okTest, testrun: okRun };
  return defects.map((d) =>
    defectView(
      d,
      (d.links || []).filter((l) => sets[l.entityType]?.has(l.entityId)),
    ),
  );
}

async function loadDefect(db, pid, id) {
  const d = await db.defect.findFirst({ where: { id: String(id), projectId: pid }, include: { links: true } });
  if (!d) throw bad('Kusur bulunamadı.', 404, 'NOT_FOUND');
  return d;
}

/**
 * Kusur listesiyle ayni okuma kurali (belge 25, bulgu 1): testi olan kusur, yalniz testinin tipi
 * okunabiliyorsa gorunur (gizlilik SQL'de; burada bilesen izni).
 */
export async function readableDefects(db, pid, perms, rows) {
  const ids = [...new Set(rows.map((d) => d.testCaseId).filter(Boolean))];
  const tests = new Map(
    (ids.length
      ? await db.testCase.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true, type: true } })
      : []
    ).map((t) => [t.id, t]),
  );
  return rows.filter((d) => !d.testCaseId || (tests.has(d.testCaseId) && readableTest(perms, tests.get(d.testCaseId))));
}
/** Tek kusur: test okuma on kosulu + testinin tipi okunabilir; degilse 404 (varlik ayirt edilemez). */
async function loadReadableDefect(req, pid, id) {
  const perms = await assertReadTests(req);
  const d = await loadDefect(prisma, pid, id);
  if (!(await readableDefects(prisma, pid, perms, [d])).length) throw bad('Kusur bulunamadı.', 404, 'NOT_FOUND');
  return d;
}

/**
 * Kusur yazma (T2-E, belge 25 aday 5): kusur bir teste bagliysa `execute_test` (yoksa write) BU TESTIN tipinin
 * bileseninde aranir; baska bilesendeki izin yetmez. Baglı testi olmayan kusurda eski kural: herhangi bir test
 * bileseninde yazma / execute_test. Proje lideri her zaman gecer.
 */
async function assertDefectWriter(req, test) {
  if (isProjectLead(req)) return;
  const perms = await permsOf(req);
  if (test) {
    if (permitsExecuteTest(perms, componentKeyOf('testcase', test.type))) return;
    throw bad('Kusur kaydı açma / değiştirme yetkiniz yok (execute_test).', 403, 'PERMISSION_DENIED');
  }
  if (testComponents().some((c) => permits(perms, 'write', c) || permitsExecuteTest(perms, c))) return;
  throw bad('Kusur kaydı açma / değiştirme yetkiniz yok (execute_test).', 403, 'PERMISSION_DENIED');
}

/** Bag hedefinin gorunur ve okunabilir oldugunu dogrular; etiket icin satiri dondurur. */
async function resolveLinkTarget(db, pid, perms, entityType, entityId) {
  if (entityType === 'requirement') {
    const r = await db.requirement.findFirst({ where: { id: String(entityId), projectId: pid } });
    if (!r || !permits(perms, 'read', componentKeyOf('requirement', r.type)))
      throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    return r;
  }
  if (entityType === 'testcase') {
    const t = await db.testCase.findFirst({ where: { id: String(entityId), projectId: pid } });
    if (!t || !readableTest(perms, t)) throw bad('Test bulunamadı.', 404, 'NOT_FOUND');
    return t;
  }
  if (entityType === 'testrun') {
    const run = await db.testRun.findFirst({
      where: { id: String(entityId), projectId: pid },
      include: { testCase: { select: { id: true, type: true, text_id: true } } },
    });
    if (!run || !readableTest(perms, run.testCase)) throw bad('Koşum bulunamadı.', 404, 'NOT_FOUND');
    return run;
  }
  throw bad('entityType requirement | testcase | testrun olmalı.', 400, 'INVALID_ENTITY_TYPE');
}

/** Acik kusur sayilari (gereksinim basina, `affects` bagi; gizlilik suzgecli). */
export async function openDefectCounts(db, pid, requirementIds) {
  if (!requirementIds.length) return new Map();
  const links = await db.defectLink.findMany({
    where: {
      projectId: pid,
      entityType: 'requirement',
      entityId: { in: requirementIds },
      kind: 'affects',
      defect: { status: { in: DEFECT_OPEN } },
    },
    select: { entityId: true, defectId: true },
  });
  const out = new Map();
  for (const l of links) out.set(l.entityId, (out.get(l.entityId) || 0) + 1);
  return out;
}

// ---------------------------------------------------------------------------
//  Ek yardimcilari
// ---------------------------------------------------------------------------
const attachmentView = (a) => ({
  id: a.id,
  entityType: a.entityType,
  entityId: a.entityId,
  documentId: a.documentId,
  fileName: a.document?.fileName ?? null,
  mimeType: a.document?.mimeType ?? null,
  size: a.document?.size ?? null,
  summary: a.summary,
  clearanceLevel: a.clearanceLevel,
  createdBy: a.createdBy,
  createdByName: a.createdByName,
  createdAt: a.createdAt,
  invalid: Boolean(a.invalidatedAt),
  invalidatedAt: a.invalidatedAt,
  invalidatedBy: a.invalidatedBy,
  invalidReason: a.invalidReason,
});

/** Ekin ogesi: gorunur + okunabilir; yazma icin izin. Doner { label, writeOk }. */
async function attachmentTarget(req, pid, entityType, entityId, { write = false } = {}) {
  const perms = await permsOf(req);
  let label;
  let ok;
  if (entityType === 'testrun') {
    const run = await resolveLinkTarget(prisma, pid, perms, 'testrun', entityId);
    const tc = await prisma.testCase.findFirst({ where: { id: run.testCaseId }, select: { clearanceLevel: true } });
    label = tc?.clearanceLevel ?? 1;
    ok = permitsExecuteTest(perms, componentKeyOf('testcase', run.testCase.type));
  } else if (entityType === 'requirement' || entityType === 'testcase') {
    const row = await resolveLinkTarget(prisma, pid, perms, entityType, entityId);
    label = row.clearanceLevel ?? 1;
    ok = permits(perms, 'write', componentKeyOf(entityType, row.type));
  } else if (entityType === 'defect') {
    const d = await loadReadableDefect(req, pid, entityId);
    label = d.clearanceLevel ?? 1;
    // Tur 2 (A2-4): kusur yazmayla ayni kural (assertDefectWriter) — bagli testin bileseninde execute_test.
    ok = true;
    if (write) {
      const test = d.testCaseId ? await prisma.testCase.findFirst({ where: { id: d.testCaseId } }) : null;
      ok = await assertDefectWriter(req, test).then(
        () => true,
        (e) => {
          if (e?.status === 403) return false;
          throw e;
        },
      );
    }
  } else throw bad('entityType testrun | requirement | testcase | defect olmalı.', 400, 'INVALID_ENTITY_TYPE');
  if (write && !ok) throw bad('Bu kayda ek ekleme yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return { label };
}

// ===========================================================================
//  Rotalar
// ===========================================================================
export function verificationRouter() {
  const r = express.Router({ mergeParams: true });

  // ---- Ortamlar -------------------------------------------------------------
  r.get(
    '/test-environments',
    wrap(async (req, res) => {
      await assertReadTests(req);
      const rows = await prisma.testEnvironment.findMany({
        where: { projectId: req.params.pid, ...(req.query.all === '1' ? {} : { isActive: true }) },
        orderBy: { name: 'asc' },
        take: LIMITS.environments + 1,
      });
      const truncated = rows.length > LIMITS.environments;
      res.set('Cache-Control', 'no-store').json({ data: rows.slice(0, LIMITS.environments).map(envView), truncated });
    }),
  );
  r.post(
    '/test-environments',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const name = optText(b.name, 'name', 120);
      if (!name) throw bad('name zorunlu.', 400, 'INVALID_FIELD', { field: 'name' });
      const row = await projectTx(pid, async (tx) => {
        if (await tx.testEnvironment.findFirst({ where: { projectId: pid, name } }))
          throw bad('Bu adla bir test ortamı zaten var.', 409, 'ENVIRONMENT_EXISTS');
        const e = await tx.testEnvironment.create({
          data: {
            projectId: pid,
            name,
            description: optText(b.description, 'description', 2000) ?? '',
            configuration: normalizeConfiguration(b.configuration) ?? {},
            createdBy: actorOf(req),
          },
        });
        await audit(tx, pid, {
          action: 'TEST_ENVIRONMENT_CREATE',
          entityType: 'test-environment',
          entityId: e.id,
          actor: actorOf(req),
          message: `Test ortamı eklendi: ${e.name}.`,
        });
        return e;
      });
      res.status(201).json(envView(row));
    }),
  );
  r.patch(
    '/test-environments/:id',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const data = {};
      const name = optText(b.name, 'name', 120);
      if (name !== undefined) {
        if (!name) throw bad('name boş olamaz.', 400, 'INVALID_FIELD');
        data.name = name;
      }
      const desc = optText(b.description, 'description', 2000);
      if (desc !== undefined) data.description = desc;
      const conf = normalizeConfiguration(b.configuration);
      if (conf !== undefined) data.configuration = conf;
      if (b.isActive !== undefined) {
        if (typeof b.isActive !== 'boolean') throw bad('isActive true/false olmalı.', 400, 'INVALID_FIELD');
        data.isActive = b.isActive;
      }
      const row = await projectTx(pid, async (tx) => {
        const cur = await tx.testEnvironment.findFirst({ where: { id: String(req.params.id), projectId: pid } });
        if (!cur) throw bad('Test ortamı bulunamadı.', 404, 'NOT_FOUND');
        if (
          data.name &&
          data.name !== cur.name &&
          (await tx.testEnvironment.findFirst({ where: { projectId: pid, name: data.name } }))
        )
          throw bad('Bu adla bir test ortamı zaten var.', 409, 'ENVIRONMENT_EXISTS');
        const e = await tx.testEnvironment.update({ where: { id: cur.id }, data });
        await audit(tx, pid, {
          action: 'TEST_ENVIRONMENT_UPDATE',
          entityType: 'test-environment',
          entityId: e.id,
          actor: actorOf(req),
          field: Object.keys(data).join(','),
          oldValue: auditValue(Object.fromEntries(Object.keys(data).map((k) => [k, cur[k]]))),
          newValue: auditValue(data),
          message: `Test ortamı güncellendi: ${e.name}.`,
        });
        return e;
      });
      res.json(envView(row));
    }),
  );

  // ---- Planlar --------------------------------------------------------------
  r.get(
    '/test-plans',
    wrap(async (req, res) => {
      await assertReadTests(req);
      const pid = req.params.pid;
      const status =
        req.query.status && PLAN_STATUSES.includes(String(req.query.status)) ? String(req.query.status) : null;
      const plans = await prisma.testPlan.findMany({
        where: { projectId: pid, ...(status ? { status } : {}) },
        orderBy: { code: 'asc' },
        take: LIMITS.list,
        include: { _count: { select: { items: true, cycles: true } } },
      });
      res.set('Cache-Control', 'no-store').json({
        data: plans.map((p) => planView(p, { counts: { tests: p._count.items, cycles: p._count.cycles } })),
      });
    }),
  );
  r.post(
    '/test-plans',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const perms = await permsOf(req);
      const title = optText(b.title, 'title', 300);
      if (!title) throw bad('title zorunlu.', 400, 'INVALID_FIELD', { field: 'title' });
      const description = optText(b.description, 'description', 5000) ?? '';
      const clearanceLevel = optClearance(b.clearanceLevel) ?? 1;
      const tests = b.testCaseIds ? await resolveTests(pid, perms, b.testCaseIds) : [];
      const actorName = await authorNameOf(req);
      const plan = await projectTx(pid, async (tx) => {
        const code = await nextCode(tx, pid, PLAN_CODE_KIND, 'test-plan', planCode);
        const p = await tx.testPlan.create({
          data: {
            projectId: pid,
            code,
            title,
            description,
            clearanceLevel,
            createdBy: actorOf(req),
            createdByName: actorName,
          },
        });
        if (tests.length)
          await tx.testPlanItem.createMany({
            data: tests.map((t, i) => ({
              projectId: pid,
              planId: p.id,
              testCaseId: t.id,
              sortIndex: i,
              addedBy: actorOf(req),
            })),
          });
        await audit(tx, pid, {
          action: 'TEST_PLAN_CREATE',
          entityType: 'test-plan',
          entityId: p.id,
          textId: code,
          actor: actorOf(req),
          clearanceLevel,
          newValue: auditValue({ tests: tests.map((t) => t.text_id) }),
          message: `Test planı oluşturuldu: ${code} ${title} (${tests.length} test).`,
        });
        return p;
      });
      res.status(201).json(planView(plan, { counts: { tests: tests.length, cycles: 0 } }));
    }),
  );
  r.get(
    '/test-plans/:id',
    wrap(async (req, res) => {
      const perms = await assertReadTests(req);
      const pid = req.params.pid;
      const p = await loadPlan(prisma, pid, req.params.id);
      const [items, cycles] = await Promise.all([
        prisma.testPlanItem.findMany({
          where: { planId: p.id },
          orderBy: [{ sortIndex: 'asc' }, { addedAt: 'asc' }],
          include: {
            testCase: {
              select: {
                id: true,
                text_id: true,
                title: true,
                type: true,
                version: true,
                verificationStatus: true,
                approvalStatus: true,
              },
            },
          },
        }),
        prisma.testCycle.findMany({
          where: { planId: p.id },
          // Sinir asilirsa EN YENI dongular doner (yeni acilan dongu her zaman gorunur);
          // yanit yine artan sirada verilir.
          orderBy: { seq: 'desc' },
          take: LIMITS.planCycles,
          include: { environment: true },
        }),
      ]);
      cycles.reverse();
      const cyclesTotal = await prisma.testCycle.count({ where: { planId: p.id } });
      const visible = items.filter((i) => i.testCase && readableTest(perms, i.testCase));
      const progressOf = await cycleProgressMany(prisma, pid, cycles, perms);
      const out = cycles.map((c) => ({ ...cycleView(c), progress: progressOf.get(c.id).progress }));
      res.set('Cache-Control', 'no-store').json(
        planView(p, {
          items: visible.map((i) => ({
            testCaseId: i.testCaseId,
            code: i.testCase.text_id,
            title: i.testCase.title,
            type: i.testCase.type,
            version: i.testCase.version,
            verificationStatus: i.testCase.verificationStatus,
            approvalStatus: i.testCase.approvalStatus,
            addedAt: i.addedAt,
          })),
          hiddenItems: items.length - visible.length,
          cycles: out,
          cyclesTruncated: cyclesTotal > out.length,
          cyclesTotal,
        }),
      );
    }),
  );
  r.patch(
    '/test-plans/:id',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const plan = await projectTx(pid, async (tx) => {
        const cur = await loadPlan(tx, pid, req.params.id);
        if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== cur.version)
          throw versionConflict(cur.version);
        const data = {};
        const t = optText(b.title, 'title', 300);
        if (t !== undefined) {
          if (!t) throw bad('title boş olamaz.', 400, 'INVALID_FIELD');
          data.title = t;
        }
        const d = optText(b.description, 'description', 5000);
        if (d !== undefined) data.description = d;
        if (b.status !== undefined) {
          if (!PLAN_STATUSES.includes(b.status))
            throw bad(`status ${PLAN_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
          if (cur.status === 'closed' && b.status !== 'closed') reasonOf(req, 'Planı yeniden açma gerekçesi');
          data.status = b.status;
        }
        const lvl = optClearance(b.clearanceLevel, { min: cur.clearanceLevel });
        if (lvl !== undefined) data.clearanceLevel = lvl;
        if (!Object.keys(data).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
        const p = await tx.testPlan.update({ where: { id: cur.id }, data: { ...data, version: { increment: 1 } } });
        // Belge 25, bulgu 5: dongu planinin etiketinin altinda kalamaz (plan basligi dongu uzerinden sizmasin).
        if (lvl !== undefined)
          await tx.testCycle.updateMany({
            where: { projectId: pid, planId: cur.id, clearanceLevel: { lt: lvl } },
            data: { clearanceLevel: lvl },
          });
        await audit(tx, pid, {
          action: 'TEST_PLAN_UPDATE',
          entityType: 'test-plan',
          entityId: p.id,
          textId: p.code,
          actor: actorOf(req),
          field: Object.keys(data).join(','),
          oldValue: auditValue(Object.fromEntries(Object.keys(data).map((k) => [k, cur[k]]))),
          newValue: auditValue(data),
          clearanceLevel: p.clearanceLevel,
          ...(typeof b.reason === 'string' && b.reason.trim() ? { reason: b.reason.trim().slice(0, 500) } : {}),
          message: `Test planı güncellendi: ${p.code}.`,
        });
        return p;
      });
      res.json(planView(plan));
    }),
  );
  r.post(
    '/test-plans/:id/items',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const perms = await permsOf(req);
      const tests = await resolveTests(pid, perms, (req.body || {}).testCaseIds || []);
      const out = await projectTx(pid, async (tx) => {
        const p = await loadPlan(tx, pid, req.params.id);
        if (p.status === 'closed') throw bad('Kapalı plana test eklenemez.', 409, 'PLAN_CLOSED');
        const have = new Set(
          (await tx.testPlanItem.findMany({ where: { planId: p.id }, select: { testCaseId: true } })).map(
            (x) => x.testCaseId,
          ),
        );
        const add = tests.filter((t) => !have.has(t.id));
        if (have.size + add.length > LIMITS.planItems)
          throw bad(`Bir planda en fazla ${LIMITS.planItems} test.`, 400, 'TOO_MANY_ITEMS');
        const base = have.size;
        if (add.length)
          await tx.testPlanItem.createMany({
            data: add.map((t, i) => ({
              projectId: pid,
              planId: p.id,
              testCaseId: t.id,
              sortIndex: base + i,
              addedBy: actorOf(req),
            })),
          });
        await tx.testPlan.update({ where: { id: p.id }, data: { version: { increment: 1 } } });
        if (add.length)
          await audit(tx, pid, {
            action: 'TEST_PLAN_ITEMS_ADD',
            entityType: 'test-plan',
            entityId: p.id,
            textId: p.code,
            actor: actorOf(req),
            clearanceLevel: p.clearanceLevel,
            newValue: auditValue(add.map((t) => t.text_id)),
            message: `Test planına ${add.length} test eklendi: ${p.code}.`,
          });
        return { added: add.length, skipped: tests.length - add.length };
      });
      res.json(out);
    }),
  );
  r.post(
    '/test-plans/:id/items/remove',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const ids = Array.isArray(req.body?.testCaseIds) ? req.body.testCaseIds.map(String) : null;
      if (!ids?.length) throw bad('testCaseIds zorunlu.', 400, 'INVALID_FIELD');
      if (ids.length > LIMITS.removeItems) throw bad(`En fazla ${LIMITS.removeItems} test.`, 400, 'TOO_MANY_ITEMS');
      const out = await projectTx(pid, async (tx) => {
        const p = await loadPlan(tx, pid, req.params.id);
        if (p.status === 'closed') throw bad('Kapalı plandan test çıkarılamaz.', 409, 'PLAN_CLOSED');
        // Kosumu olan dongulerin kaniti korunur: kosum kayitlari degismez, yalniz plan kapsamindan cikar.
        const n = await tx.testPlanItem.deleteMany({ where: { planId: p.id, testCaseId: { in: ids } } });
        await tx.testPlan.update({ where: { id: p.id }, data: { version: { increment: 1 } } });
        if (n.count)
          await audit(tx, pid, {
            action: 'TEST_PLAN_ITEMS_REMOVE',
            entityType: 'test-plan',
            entityId: p.id,
            textId: p.code,
            actor: actorOf(req),
            clearanceLevel: p.clearanceLevel,
            newValue: auditValue(ids),
            ...(typeof req.body?.reason === 'string' && req.body.reason.trim()
              ? { reason: req.body.reason.trim().slice(0, 500) }
              : {}),
            message: `Test planından ${n.count} test çıkarıldı: ${p.code}.`,
          });
        return { removed: n.count };
      });
      res.json(out);
    }),
  );

  // ---- Donguler --------------------------------------------------------------
  r.post(
    '/test-plans/:id/cycles',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const build = optText(b.build, 'build', 200) ?? '';
      const plannedStart = optDate(b.plannedStart, 'plannedStart') ?? null;
      const plannedEnd = optDate(b.plannedEnd, 'plannedEnd') ?? null;
      if (plannedStart && plannedEnd && plannedEnd < plannedStart)
        throw bad('plannedEnd, plannedStart tarihinden önce olamaz.', 400, 'INVALID_FIELD');
      const cycle = await projectTx(pid, async (tx) => {
        const p = await loadPlan(tx, pid, req.params.id);
        if (p.status === 'closed') throw bad('Kapalı plana döngü eklenemez.', 409, 'PLAN_CLOSED');
        let environmentId = null;
        if (b.environmentId) {
          const e = await tx.testEnvironment.findFirst({ where: { id: String(b.environmentId), projectId: pid } });
          if (!e) throw bad('Test ortamı bulunamadı.', 404, 'ENVIRONMENT_NOT_FOUND');
          if (!e.isActive) throw bad('Test ortamı pasif.', 409, 'ENVIRONMENT_INACTIVE');
          environmentId = e.id;
        }
        const last = await tx.testCycle.findFirst({
          where: { planId: p.id },
          orderBy: { seq: 'desc' },
          select: { seq: true },
        });
        const seq = (last?.seq ?? 0) + 1;
        const name = optText(b.name, 'name', 120) || `Döngü ${seq}`;
        const c = await tx.testCycle.create({
          data: {
            projectId: pid,
            planId: p.id,
            seq,
            name,
            build,
            environmentId,
            plannedStart,
            plannedEnd,
            clearanceLevel: p.clearanceLevel,
            createdBy: actorOf(req),
          },
          include: { environment: true },
        });
        if (p.status === 'draft')
          await tx.testPlan.update({ where: { id: p.id }, data: { status: 'active', version: { increment: 1 } } });
        await audit(tx, pid, {
          action: 'TEST_CYCLE_CREATE',
          entityType: 'test-cycle',
          entityId: c.id,
          textId: `${p.code}/${seq}`,
          actor: actorOf(req),
          clearanceLevel: c.clearanceLevel,
          newValue: auditValue({ name, build, environmentId }),
          message: `Test döngüsü eklendi: ${p.code} ${name}${build ? ` (yapı ${build})` : ''}.`,
        });
        return c;
      });
      res.status(201).json(cycleView(cycle));
    }),
  );
  r.get(
    '/test-cycles/:cycleId',
    wrap(async (req, res) => {
      const perms = await assertReadTests(req);
      const pid = req.params.pid;
      const c = await loadCycle(prisma, pid, req.params.cycleId);
      const { progress, rows } = await cycleProgress(prisma, pid, c, perms);
      res.set('Cache-Control', 'no-store').json({
        ...cycleView(c),
        plan: c.plan,
        progress,
        rows,
      });
    }),
  );
  r.patch(
    '/test-cycles/:cycleId',
    wrap(async (req, res) => {
      await assertTestManager(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const out = await projectTx(pid, async (tx) => {
        const cur = await loadCycle(tx, pid, req.params.cycleId);
        if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== cur.version)
          throw versionConflict(cur.version);
        const data = {};
        const n = optText(b.name, 'name', 120);
        if (n !== undefined) {
          if (!n) throw bad('name boş olamaz.', 400, 'INVALID_FIELD');
          data.name = n;
        }
        const bld = optText(b.build, 'build', 200);
        if (bld !== undefined) data.build = bld;
        const ps = optDate(b.plannedStart, 'plannedStart');
        if (ps !== undefined) data.plannedStart = ps;
        const pe = optDate(b.plannedEnd, 'plannedEnd');
        if (pe !== undefined) data.plannedEnd = pe;
        if (b.environmentId !== undefined) {
          if (b.environmentId === null || b.environmentId === '') data.environmentId = null;
          else {
            const e = await tx.testEnvironment.findFirst({ where: { id: String(b.environmentId), projectId: pid } });
            if (!e) throw bad('Test ortamı bulunamadı.', 404, 'ENVIRONMENT_NOT_FOUND');
            data.environmentId = e.id;
          }
        }
        let reason = null;
        if (b.status !== undefined && b.status !== cur.status) {
          if (!CYCLE_STATUSES.includes(b.status))
            throw bad(`status ${CYCLE_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
          if (!CYCLE_TRANSITIONS[cur.status].includes(b.status))
            throw bad(`Döngü "${cur.status}" durumundan "${b.status}" durumuna geçemez.`, 409, 'CYCLE_TRANSITION', {
              from: cur.status,
              to: b.status,
              allowed: CYCLE_TRANSITIONS[cur.status],
            });
          if (b.status === 'cancelled') reason = reasonOf(req, 'İptal gerekçesi');
          data.status = b.status;
          if (b.status === 'in_progress') data.startedAt = new Date();
          if (b.status === 'completed' || b.status === 'cancelled') data.completedAt = new Date();
        }
        if (['completed', 'cancelled'].includes(cur.status) && Object.keys(data).some((k) => k !== 'status'))
          throw bad('Kapalı döngü düzenlenemez.', 409, 'CYCLE_CLOSED');
        if (!Object.keys(data).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
        const c = await tx.testCycle.update({
          where: { id: cur.id },
          data: { ...data, version: { increment: 1 } },
          include: { environment: true },
        });
        await audit(tx, pid, {
          action: data.status ? 'TEST_CYCLE_STATUS' : 'TEST_CYCLE_UPDATE',
          entityType: 'test-cycle',
          entityId: c.id,
          textId: `${cur.plan.code}/${c.seq}`,
          actor: actorOf(req),
          field: Object.keys(data).join(','),
          oldValue: auditValue(Object.fromEntries(Object.keys(data).map((k) => [k, cur[k]]))),
          newValue: auditValue(data),
          clearanceLevel: c.clearanceLevel,
          ...(reason ? { reason } : {}),
          message: `Test döngüsü güncellendi: ${cur.plan.code} ${c.name}${data.status ? ` → ${data.status}` : ''}.`,
        });
        return c;
      });
      res.json(cycleView(out));
    }),
  );

  // ---- Kusurlar --------------------------------------------------------------
  r.get(
    '/defects',
    wrap(async (req, res) => {
      const perms = await assertReadTests(req);
      const pid = req.params.pid;
      const where = { projectId: pid };
      if (req.query.status === 'open') where.status = { in: DEFECT_OPEN };
      else if (DEFECT_STATUSES.includes(String(req.query.status))) where.status = String(req.query.status);
      if (req.query.testCaseId) where.testCaseId = String(req.query.testCaseId);
      if (req.query.cycleId) where.cycleId = String(req.query.cycleId);
      if (req.query.requirementId)
        where.links = { some: { entityType: 'requirement', entityId: String(req.query.requirementId) } };
      const rows = await prisma.defect.findMany({
        where,
        orderBy: { code: 'desc' },
        take: LIMITS.list,
        include: { links: true },
      });
      // Kusurun testi okunamiyorsa satir gosterilmez (bilesen izni; gizlilik SQL'de).
      const data = await readableDefects(prisma, pid, perms, rows);
      res.set('Cache-Control', 'no-store').json({ data: await defectViews(prisma, pid, perms, data) });
    }),
  );
  r.post(
    '/defects',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const perms = await permsOf(req);
      let run = null;
      let test = null;
      if (b.testRunId) {
        assertUuid(b.testRunId, 'testRunId');
        run = await resolveLinkTarget(prisma, pid, perms, 'testrun', b.testRunId);
        test = await prisma.testCase.findFirst({ where: { id: run.testCaseId } });
      } else if (b.testCaseId) {
        test = await resolveLinkTarget(prisma, pid, perms, 'testcase', b.testCaseId);
      }
      await assertDefectWriter(req, test);
      const severity = b.severity === undefined ? 'major' : b.severity;
      if (!DEFECT_SEVERITIES.includes(severity))
        throw bad(`severity ${DEFECT_SEVERITIES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      const stepIndex =
        b.stepIndex === undefined || b.stepIndex === null
          ? null
          : Number.isInteger(b.stepIndex) && b.stepIndex >= 0 && b.stepIndex < 1000
            ? b.stepIndex
            : (() => {
                throw bad('stepIndex 0..999 tam sayı olmalı.', 400, 'INVALID_FIELD');
              })();
      // Basarisiz adimdan on doldurma (IP-4.5): baslik ve aciklama verilmediyse kosumdan.
      const failedStep =
        run && Array.isArray(run.stepResults)
          ? run.stepResults.find((s) => (stepIndex === null ? s.result === 'Failed' : s.index === stepIndex)) || null
          : null;
      const title =
        optText(b.title, 'title', 300) ||
        (test
          ? `${test.text_id}: ${run ? `koşum başarısız (${run.result})` : 'kusur'}${
              failedStep ? ` — adım ${Number(failedStep.index) + 1}` : ''
            }`
          : '');
      if (!title) throw bad('title zorunlu.', 400, 'INVALID_FIELD', { field: 'title' });
      const description =
        optText(b.description, 'description', 10000) ??
        [run?.notes ? `Koşum notu: ${run.notes}` : '', failedStep?.actual ? `Gerçekleşen: ${failedStep.actual}` : '']
          .filter(Boolean)
          .join('\n');
      const reqIds = Array.isArray(b.requirementIds) ? [...new Set(b.requirementIds.map(String))] : null;
      const reqs = [];
      if (reqIds) for (const id of reqIds) reqs.push(await resolveLinkTarget(prisma, pid, perms, 'requirement', id));
      else if (test) {
        // Varsayilan: testin dogruladigi (gorunur, okunabilir) gereksinimler `affects` alir.
        const links = await prisma.traceabilityLink.findMany({
          where: { projectId: pid, type: VERIFICATION_LINK_TYPE, OR: [{ toId: test.id }, { fromId: test.id }] },
          select: { fromId: true, toId: true },
        });
        const ids = [...new Set(links.map((l) => (l.toId === test.id ? l.fromId : l.toId)))];
        const rows = await prisma.requirement.findMany({ where: { projectId: pid, id: { in: ids } } });
        for (const r0 of rows) if (permits(perms, 'read', componentKeyOf('requirement', r0.type))) reqs.push(r0);
      }
      let assigneeId = null;
      if (b.assigneeId) {
        const m = await prisma.projectMember.findFirst({ where: { projectId: pid, userId: String(b.assigneeId) } });
        if (!m) throw bad('Sorumlu projenin üyesi olmalı.', 400, 'INVALID_ASSIGNEE');
        assigneeId = m.userId;
      }
      const clearanceLevel = optClearance(b.clearanceLevel) ?? 1;
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const defect = await projectTx(pid, async (tx) => {
        const code = await nextCode(tx, pid, DEFECT_CODE_KIND, 'defect', defectCode);
        const d = await tx.defect.create({
          data: {
            projectId: pid,
            code,
            title,
            description,
            severity,
            externalRef: optText(b.externalRef, 'externalRef', 200) ?? '',
            testRunId: run?.id ?? null,
            testCaseId: test?.id ?? null,
            cycleId: run?.cycleId ?? null,
            stepIndex: failedStep ? Number(failedStep.index) : stepIndex,
            assigneeId,
            clearanceLevel,
            createdBy: actor,
            createdByName: actorName,
          },
        });
        const links = [];
        if (run) links.push({ entityType: 'testrun', entityId: run.id, kind: 'reveals' });
        if (test) links.push({ entityType: 'testcase', entityId: test.id, kind: 'reveals' });
        for (const r0 of reqs) links.push({ entityType: 'requirement', entityId: r0.id, kind: 'affects' });
        for (const l of links)
          await tx.defectLink.create({
            data: { projectId: pid, defectId: d.id, ...l, createdBy: actor, clearanceLevel },
          });
        const full = await tx.defect.findUnique({ where: { id: d.id }, include: { links: true } });
        await audit(tx, pid, {
          action: 'DEFECT_CREATE',
          entityType: 'defect',
          entityId: d.id,
          textId: code,
          actor,
          clearanceLevel: full.clearanceLevel,
          newValue: auditValue({
            severity,
            testRunId: run?.id ?? null,
            testCaseId: test?.id ?? null,
            links: links.length,
          }),
          message: `Kusur kaydı açıldı: ${code} ${title}.`,
        });
        if (assigneeId)
          await notify(tx, {
            projectId: pid,
            type: 'defect_assigned',
            recipients: [assigneeId],
            actorId: actor,
            actorName,
            clearanceLevel: full.clearanceLevel,
            title: `${code}: ${title}`.slice(0, 300),
            body: '',
            mailLine: `${code} kusur kaydı size atandı.`,
            target: { page: 'defect', projectId: pid, defectId: d.id },
            groupKey: `defect:${d.id}`,
          });
        return full;
      });
      res.status(201).json((await defectViews(prisma, pid, perms, [defect]))[0]);
    }),
  );
  r.get(
    '/defects/:id',
    wrap(async (req, res) => {
      res
        .set('Cache-Control', 'no-store')
        .json(
          (
            await defectViews(prisma, req.params.pid, await permsOf(req), [
              await loadReadableDefect(req, req.params.pid, req.params.id),
            ])
          )[0],
        );
    }),
  );
  r.patch(
    '/defects/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const d0 = await loadReadableDefect(req, pid, req.params.id);
      const test = d0.testCaseId ? await prisma.testCase.findFirst({ where: { id: d0.testCaseId } }) : null;
      await assertDefectWriter(req, test);
      let assigneeId;
      if (b.assigneeId !== undefined) {
        if (b.assigneeId === null || b.assigneeId === '') assigneeId = null;
        else {
          const m = await prisma.projectMember.findFirst({ where: { projectId: pid, userId: String(b.assigneeId) } });
          if (!m) throw bad('Sorumlu projenin üyesi olmalı.', 400, 'INVALID_ASSIGNEE');
          assigneeId = m.userId;
        }
      }
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const out = await projectTx(pid, async (tx) => {
        const cur = await loadDefect(tx, pid, d0.id);
        if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== cur.version)
          throw versionConflict(cur.version);
        const data = {};
        const t = optText(b.title, 'title', 300);
        if (t !== undefined) {
          if (!t) throw bad('title boş olamaz.', 400, 'INVALID_FIELD');
          data.title = t;
        }
        const desc = optText(b.description, 'description', 10000);
        if (desc !== undefined) data.description = desc;
        if (b.severity !== undefined) {
          if (!DEFECT_SEVERITIES.includes(b.severity))
            throw bad(`severity ${DEFECT_SEVERITIES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
          data.severity = b.severity;
        }
        const resn = optText(b.resolution, 'resolution', 5000);
        if (resn !== undefined) data.resolution = resn;
        const ext = optText(b.externalRef, 'externalRef', 200);
        if (ext !== undefined) data.externalRef = ext;
        if (assigneeId !== undefined) data.assigneeId = assigneeId;
        const lvl = optClearance(b.clearanceLevel, { min: cur.clearanceLevel });
        if (lvl !== undefined) data.clearanceLevel = lvl;
        let reason = null;
        if (b.status !== undefined && b.status !== cur.status) {
          if (!DEFECT_STATUSES.includes(b.status))
            throw bad(`status ${DEFECT_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
          if (!DEFECT_TRANSITIONS[cur.status].includes(b.status))
            throw bad(`Kusur "${cur.status}" durumundan "${b.status}" durumuna geçemez.`, 409, 'DEFECT_TRANSITION', {
              from: cur.status,
              to: b.status,
              allowed: DEFECT_TRANSITIONS[cur.status],
            });
          if (REASON_STATUSES.has(b.status) || (b.status === 'open' && REOPEN_FROM.has(cur.status)))
            reason = reasonOf(req, b.status === 'open' ? 'Yeniden açma gerekçesi' : 'Ret gerekçesi');
          if (b.status === 'resolved' && !(data.resolution ?? cur.resolution))
            throw bad('Çözüldü durumuna geçerken çözüm açıklaması (resolution) zorunlu.', 400, 'RESOLUTION_REQUIRED');
          data.status = b.status;
          data.closedAt = ['closed', 'rejected'].includes(b.status) ? new Date() : null;
        }
        if (!Object.keys(data).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
        await tx.defect.update({ where: { id: cur.id }, data: { ...data, version: { increment: 1 } } });
        const next = await loadDefect(tx, pid, cur.id);
        await audit(tx, pid, {
          action: data.status ? 'DEFECT_STATUS' : 'DEFECT_UPDATE',
          entityType: 'defect',
          entityId: cur.id,
          textId: cur.code,
          actor,
          field: Object.keys(data).join(','),
          oldValue: auditValue(Object.fromEntries(Object.keys(data).map((k) => [k, cur[k]]))),
          newValue: auditValue(data),
          clearanceLevel: next.clearanceLevel,
          ...(reason ? { reason } : {}),
          message: `Kusur güncellendi: ${cur.code}${data.status ? ` (${cur.status} → ${data.status})` : ''}.`,
        });
        const recipients = [assigneeId !== undefined ? assigneeId : null, data.status ? cur.createdBy : null].filter(
          Boolean,
        );
        if (recipients.length)
          await notify(tx, {
            projectId: pid,
            type: assigneeId !== undefined && assigneeId ? 'defect_assigned' : 'defect_updated',
            recipients,
            actorId: actor,
            actorName,
            clearanceLevel: next.clearanceLevel,
            title: `${cur.code}: ${next.title}`.slice(0, 300),
            body: data.status ? `Durum: ${DEFECT_STATUS_TR[data.status] ?? data.status}` : '',
            mailLine: `${cur.code} kusur kaydı güncellendi.`,
            target: { page: 'defect', projectId: pid, defectId: cur.id },
            groupKey: `defect:${cur.id}`,
          });
        return next;
      });
      res.json((await defectViews(prisma, pid, await permsOf(req), [out]))[0]);
    }),
  );
  r.post(
    '/defects/:id/links',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const d0 = await loadReadableDefect(req, pid, req.params.id);
      const test = d0.testCaseId ? await prisma.testCase.findFirst({ where: { id: d0.testCaseId } }) : null;
      await assertDefectWriter(req, test);
      const kind = b.kind || (b.entityType === 'requirement' ? 'affects' : 'reveals');
      if (!DEFECT_LINK_KINDS.includes(kind))
        throw bad(`kind ${DEFECT_LINK_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      const perms = await permsOf(req);
      const target = await resolveLinkTarget(prisma, pid, perms, b.entityType, b.entityId);
      const out = await projectTx(pid, async (tx) => {
        const exists = await tx.defectLink.findFirst({
          where: { defectId: d0.id, entityType: b.entityType, entityId: target.id, kind },
        });
        if (exists) throw bad('Bu bağlantı zaten var.', 409, 'LINK_EXISTS');
        const l = await tx.defectLink.create({
          data: {
            projectId: pid,
            defectId: d0.id,
            entityType: b.entityType,
            entityId: target.id,
            kind,
            createdBy: actorOf(req),
          },
        });
        await audit(tx, pid, {
          action: 'DEFECT_LINK',
          entityType: 'defect',
          entityId: d0.id,
          textId: d0.code,
          actor: actorOf(req),
          newValue: auditValue({ entityType: b.entityType, entityId: target.id, kind }),
          message: `Kusur bağlantısı eklendi: ${d0.code} ${kind} ${target.text_id || target.id}.`,
        });
        return l;
      });
      res.status(201).json({ id: out.id, entityType: out.entityType, entityId: out.entityId, kind: out.kind });
    }),
  );
  r.post(
    '/defects/:id/links/remove',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const d0 = await loadReadableDefect(req, pid, req.params.id);
      const test = d0.testCaseId ? await prisma.testCase.findFirst({ where: { id: d0.testCaseId } }) : null;
      await assertDefectWriter(req, test);
      const reason = reasonOf(req);
      const linkId = String(req.body?.linkId || '');
      const out = await projectTx(pid, async (tx) => {
        const l = await tx.defectLink.findFirst({ where: { id: linkId, defectId: d0.id } });
        if (!l) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
        if (l.entityType === 'testrun' && l.entityId === d0.testRunId)
          throw bad('Kusuru açan koşumun bağlantısı kaldırılamaz.', 409, 'LINK_IMMUTABLE');
        await tx.defectLink.delete({ where: { id: l.id } });
        await audit(tx, pid, {
          action: 'DEFECT_UNLINK',
          entityType: 'defect',
          entityId: d0.id,
          textId: d0.code,
          actor: actorOf(req),
          oldValue: auditValue({ entityType: l.entityType, entityId: l.entityId, kind: l.kind }),
          reason,
          message: `Kusur bağlantısı kaldırıldı: ${d0.code}.`,
        });
        return { ok: true };
      });
      res.json(out);
    }),
  );

  // ---- Ekler -----------------------------------------------------------------
  r.get(
    '/attachments',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const entityType = String(req.query.entityType || '');
      const entityId = String(req.query.entityId || '');
      await attachmentTarget(req, pid, entityType, entityId);
      const rows = await prisma.attachment.findMany({
        where: { projectId: pid, entityType, entityId },
        orderBy: { createdAt: 'asc' },
        include: { document: { select: { fileName: true, mimeType: true, size: true } } },
      });
      res.set('Cache-Control', 'no-store').json({ data: rows.map(attachmentView) });
    }),
  );
  r.post(
    '/attachments',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      const entityType = String(b.entityType || '');
      const { label } = await attachmentTarget(req, pid, entityType, String(b.entityId || ''), { write: true });
      assertUuid(b.documentId, 'documentId');
      const doc = await prisma.projectDocument.findFirst({
        where: { id: b.documentId, projectId: pid },
        select: { id: true, clearanceLevel: true, fileName: true },
      });
      if (!doc) throw bad('Dosya kütüphanede bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      // Ek dosyasi ogesinden daha gizli olamaz (ogeyi gorenler eki de gorebilmeli; sizinti olmaz).
      if ((doc.clearanceLevel ?? 1) > label)
        throw bad('Dosya, eklendiği kayıttan daha yüksek gizlilik seviyesinde.', 409, 'ATTACHMENT_CLEARANCE', {
          documentLevel: doc.clearanceLevel,
          itemLevel: label,
        });
      const summary = optText(b.summary, 'summary', 2000) ?? '';
      const actorName = await authorNameOf(req);
      const out = await projectTx(pid, async (tx) => {
        const dup = await tx.attachment.findFirst({
          where: { projectId: pid, entityType, entityId: String(b.entityId), documentId: doc.id, invalidatedAt: null },
        });
        if (dup) throw bad('Bu dosya bu kayda zaten ekli.', 409, 'ATTACHMENT_EXISTS');
        // Koşu ve hata kimliği hiçbir düğümde olmadığı için onlarda sorulmaz.
        await assertItemReviewReasonTx(tx, [String(b.entityId)]);
        const a = await tx.attachment.create({
          data: {
            projectId: pid,
            entityType,
            entityId: String(b.entityId),
            documentId: doc.id,
            summary,
            clearanceLevel: label,
            createdBy: actorOf(req),
            createdByName: actorName,
          },
          include: { document: { select: { fileName: true, mimeType: true, size: true } } },
        });
        await audit(tx, pid, {
          action: 'ATTACHMENT_ADD',
          entityType,
          entityId: String(b.entityId),
          actor: actorOf(req),
          clearanceLevel: a.clearanceLevel,
          newValue: auditValue({ attachmentId: a.id, documentId: doc.id, fileName: doc.fileName }),
          message: `Ek eklendi: ${doc.fileName} (${entityType}).`,
        });
        return a;
      });
      res.status(201).json(attachmentView(out));
    }),
  );
  r.post(
    '/attachments/:id/invalidate',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const a0 = await prisma.attachment.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!a0 || a0.entityType === 'hazard') throw bad('Ek bulunamadı.', 404, 'NOT_FOUND');
      await attachmentTarget(req, pid, a0.entityType, a0.entityId, { write: true });
      const reason = reasonOf(req);
      const out = await projectTx(pid, async (tx) => {
        const cur = await tx.attachment.findFirst({ where: { id: a0.id } });
        if (cur.invalidatedAt) throw bad('Ek zaten geçersiz işaretli.', 409, 'ATTACHMENT_INVALIDATED');
        const a = await tx.attachment.update({
          where: { id: cur.id },
          data: { invalidatedAt: new Date(), invalidatedBy: actorOf(req), invalidReason: reason },
          include: { document: { select: { fileName: true, mimeType: true, size: true } } },
        });
        await audit(tx, pid, {
          action: 'ATTACHMENT_INVALIDATE',
          entityType: cur.entityType,
          entityId: cur.entityId,
          actor: actorOf(req),
          clearanceLevel: cur.clearanceLevel,
          reason,
          message: `Ek geçersiz işaretlendi: ${a.document?.fileName || cur.id}.`,
        });
        return a;
      });
      res.json(attachmentView(out));
    }),
  );
  r.delete(
    '/attachments/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const a0 = await prisma.attachment.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!a0 || a0.entityType === 'hazard') throw bad('Ek bulunamadı.', 404, 'NOT_FOUND');
      if (a0.entityType === 'testrun')
        throw bad('Koşum eki silinemez; geçersiz işaretleyebilirsiniz.', 409, 'ATTACHMENT_IMMUTABLE');
      await attachmentTarget(req, pid, a0.entityType, a0.entityId, { write: true });
      const reason = reasonOf(req);
      await projectTx(pid, async (tx) => {
        await tx.attachment.delete({ where: { id: a0.id } });
        await audit(tx, pid, {
          action: 'ATTACHMENT_REMOVE',
          entityType: a0.entityType,
          entityId: a0.entityId,
          actor: actorOf(req),
          clearanceLevel: a0.clearanceLevel,
          reason,
          message: `Ek kaldırıldı (${a0.entityType}).`,
        });
      });
      res.json({ ok: true });
    }),
  );

  return r;
}
