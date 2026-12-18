// ============================================================================
//  retestWork.js — "Bende bekleyenler" / `retestsToDo`: eskiyen test kaniti.
//  TURETILIR (saklanan gorev yoktur, sema degismez). Aday test: supheli
//  dogrulama bagi olan ya da hukmu 'Stale' olan; hic kosulmamis test haric.
//  Asama:
//    retest  — tanim degisti ('Stale'), son degisiklikten sonra gecerli kosum
//              yok ya da o kosum 'Blocked'. Kosum yetkisi (execute_test) olana.
//    confirm — son degisiklikten sonraki gecerli kosum 'Passed' ama bag hala
//              supheli (hicbir kosum bayragi kendiliginden temizlemez).
//              Supheliyi temizleyebilene (incelenecek ucta `approve`).
//    (yeni kosum 'Failed' ise kanit gunceldir: satir yok.)
//  Sorumlu: testin atananlari -> bagli gereksinimlerin atananlari -> (atanani
//  olmayan testte) olusturan; isi yapabilecek uye iceren ILK halka. Halkalarin
//  hicbirinde yetkili yoksa is kaybolmaz: yetkili her uyeye gorunur.
//  Gizlilik: test, bag ve gereksinim istek kapsamli istemciyle okunur; ham SQL
//  yalniz bu sorgularin dondurdugu kimliklerle calisir.
// ============================================================================
import { prisma } from './chainCommon.js';
import { componentKeyOf, getModel } from './dataModel.js';
import { permits, permitsExecuteTest } from './permissions.js';
import { itemOwnersBulk, projectMembers } from './reviewCommon.js';
import { reviewEnds } from './suspectEngine.js';
import { latestValidRuns } from './testRuns.js';
import { RUN_RESULT, VERIFICATION_STATUS } from './constants.js';

const groupBy = (rows, key, value) => {
  const out = new Map();
  for (const r of rows) {
    if (!out.has(r[key])) out.set(r[key], []);
    out.get(r[key]).push(value(r));
  }
  return out;
};

/** Bir projenin satirlari. `perms`: istegi yapan kullanicinin proje izinleri. */
async function projectRetests(pid, userId, perms, { suspects, staleIds, scanMax }) {
  const model = await getModel(prisma, pid);
  const types = model.verificationLinkTypes;
  const flagged = suspects.filter((l) => types.includes(l.type));
  const candidates = [...new Set([...flagged.map((l) => l.toId), ...staleIds])];
  if (!candidates.length) return [];
  const testComponent = (t) => componentKeyOf('testcase', t.type, model);
  const reqComponent = (r) => componentKeyOf('requirement', r.type, model);
  const tests = (
    await prisma.testCase.findMany({
      where: { projectId: pid, id: { in: candidates } },
      select: { id: true, text_id: true, title: true, type: true, verificationStatus: true, clearanceLevel: true },
      take: scanMax,
    })
  ).filter((t) => t.verificationStatus !== VERIFICATION_STATUS.NOT_RUN && permits(perms, 'read', testComponent(t)));
  if (!tests.length) return [];
  const testIds = tests.map((t) => t.id);
  const links = await prisma.traceabilityLink.findMany({
    where: { projectId: pid, toId: { in: testIds }, type: { in: types } },
    select: {
      id: true,
      fromId: true,
      toId: true,
      isSuspect: true,
      suspectFromSource: true,
      suspectFromTarget: true,
      createdAt: true,
    },
  });
  const reqRows = await prisma.requirement.findMany({
    where: { projectId: pid, id: { in: [...new Set(links.map((l) => l.fromId))] } },
    select: { id: true, text_id: true, type: true, clearanceLevel: true },
  });
  const reqs = new Map(reqRows.filter((r) => permits(perms, 'read', reqComponent(r))).map((r) => [r.id, r]));
  const linksOf = groupBy(
    links.filter((l) => reqs.has(l.fromId)),
    'toId',
    (l) => l,
  );
  const suspectIds = [...linksOf.values()].flatMap((list) => list.filter((l) => l.isSuspect).map((l) => l.id));
  // Asama karari tum acik nedenlere bakar (gizli kaynakli olanlar dahil; zaman disari verilmez),
  // satirda gosterilen tarih yalniz kullanicinin gorebildigi nedenlerdendir.
  const [allCauses, seenCauses, runs] = await Promise.all([
    suspectIds.length
      ? prisma.$queryRaw`SELECT "linkId", MAX("changedAt") AS at FROM "SuspectCause"
          WHERE "linkId" = ANY(${suspectIds}::text[]) AND status = 'open' GROUP BY "linkId"`
      : [],
    suspectIds.length
      ? prisma.suspectCause.findMany({
          where: { projectId: pid, linkId: { in: suspectIds }, status: 'open' },
          select: { linkId: true, changedAt: true },
        })
      : [],
    latestValidRuns(prisma, pid, testIds),
  ]);
  const causeAt = new Map(allCauses.map((c) => [c.linkId, c.at]));
  // Neden kaydi olmayan eski supheli bagda degisiklik ani bilinmez: bagin olusturulmasi ile
  // gereksinimin son degisikliginden yeni olani alinir; bundan yeni basarili kosum 'confirm' asamasina
  // gecirir. (Test tanimi degisikligini gecerli kosum ozeti zaten ayirir.)
  const legacy = [...linksOf.values()].flat().filter((l) => l.isSuspect && !causeAt.has(l.id));
  const changes = legacy.length
    ? await prisma.$queryRaw`SELECT "requirementId" AS id, MAX("changedAt") AS at FROM "RequirementHistory"
        WHERE "projectId" = ${pid} AND "requirementId" = ANY(${legacy.map((l) => l.fromId)}::text[])
        GROUP BY "requirementId"`
    : [];
  const reqChangedAt = new Map(changes.map((c) => [c.id, c.at]));
  for (const l of legacy) {
    const at = reqChangedAt.get(l.fromId);
    causeAt.set(l.id, at > l.createdAt ? at : l.createdAt);
  }
  const seenAt = new Map();
  for (const c of seenCauses)
    if (!seenAt.has(c.linkId) || seenAt.get(c.linkId) < c.changedAt) seenAt.set(c.linkId, c.changedAt);
  const latest = (map, list) =>
    list.reduce((max, l) => (map.has(l.id) && (!max || map.get(l.id) > max) ? map.get(l.id) : max), null);

  const work = [];
  for (const test of tests) {
    const linked = linksOf.get(test.id) || [];
    const open = linked.filter((l) => l.isSuspect);
    const stale = test.verificationStatus === VERIFICATION_STATUS.STALE;
    if (!open.length && !stale) continue;
    const changed = latest(causeAt, open);
    const run = runs.get(test.id);
    let phase = 'retest';
    if (!stale && changed && run && run.createdAt > changed) {
      if (run.result === RUN_RESULT.FAILED) continue;
      if (run.result === RUN_RESULT.PASSED) phase = 'confirm';
    }
    // Eski satirlarda yon yoktur: kaynak (gereksinim) degismis sayilir.
    const bySource = open.filter((l) => l.suspectFromSource || !l.suspectFromTarget);
    work.push({
      test,
      linked,
      open,
      phase,
      reason: bySource.length ? 'requirementChanged' : 'testChanged',
      requirementCodes: bySource.map((l) => reqs.get(l.fromId).text_id).sort(),
      changedAt: latest(seenAt, open),
    });
  }
  if (!work.length) return [];

  const ids = work.map((w) => w.test.id);
  const reqIds = [...new Set(work.flatMap((w) => w.linked.map((l) => l.fromId)))];
  const [members, testAssignees, reqAssignees, owners] = await Promise.all([
    projectMembers(prisma, pid),
    prisma.testCaseAssignee.findMany({
      where: { testCaseId: { in: ids } },
      select: { testCaseId: true, userId: true },
    }),
    prisma.requirementAssignee.findMany({
      where: { requirementId: { in: reqIds } },
      select: { requirementId: true, userId: true },
    }),
    // Atanani olmayan testte olusturani verir (atanan varsa zaten ilk halka odur).
    itemOwnersBulk(
      prisma,
      pid,
      ids.map((entityId) => ({ entityType: 'testcase', entityId })),
    ),
  ]);
  const byTest = groupBy(testAssignees, 'testCaseId', (a) => a.userId);
  const byReq = groupBy(reqAssignees, 'requirementId', (a) => a.userId);

  const out = [];
  for (const w of work) {
    const { test } = w;
    const may =
      w.phase === 'retest'
        ? (p) => permitsExecuteTest(p, testComponent(test))
        : (p) =>
            w.open.some((l) =>
              reviewEnds(l).some((end) =>
                permits(p, 'approve', end === 'to' ? testComponent(test) : reqComponent(reqs.get(l.fromId))),
              ),
            );
    if (!may(perms)) continue;
    // Testi ya da degisen gereksinimi goremeyen (gizlilik / okuma izni) uye sorumlu sayilmaz:
    // is kimseye gorunmeden kalmasin.
    const shown = [
      [test, testComponent(test)],
      ...w.open.map((l) => [reqs.get(l.fromId), reqComponent(reqs.get(l.fromId))]),
    ];
    const eligible = (id) => {
      const m = members.get(id);
      return Boolean(m && may(m.permissions) && shown.every(([, c]) => permits(m.permissions, 'read', c)));
    };
    const level = [
      byTest.get(test.id) || [],
      w.linked.flatMap((l) => byReq.get(l.fromId) || []),
      owners.get(`testcase:${test.id}`) || [],
    ].find((users) => users.some(eligible));
    if (level && !level.includes(userId)) continue;
    out.push({
      projectId: pid,
      entityType: 'testcase',
      entityId: test.id,
      itemCode: test.text_id,
      title: test.title,
      phase: w.phase,
      reason: w.reason,
      requirementCodes: w.requirementCodes,
      changedAt: w.changedAt,
      target:
        w.phase === 'retest'
          ? { page: 'item', projectId: pid, entityType: 'testcase', entityId: test.id }
          : { page: 'suspect', projectId: pid, entityId: test.id },
    });
  }
  return out;
}

/**
 * @param {Map<string, {perms: object}>} projects  kullanicinin aktif uyelikleri
 * @returns {Promise<object[]>} en eski degisiklik once
 */
export async function retestWorkFor(projects, userId, { scanMax }) {
  const pids = [...projects.keys()];
  const [suspects, stale] = await Promise.all([
    prisma.traceabilityLink.findMany({
      where: { projectId: { in: pids }, isSuspect: true },
      select: { projectId: true, type: true, toId: true },
      take: scanMax * 5,
    }),
    prisma.testCase.findMany({
      where: { projectId: { in: pids }, verificationStatus: VERIFICATION_STATUS.STALE },
      select: { id: true, projectId: true },
      take: scanMax,
    }),
  ]);
  const suspectsBy = groupBy(suspects, 'projectId', (l) => l);
  const staleBy = groupBy(stale, 'projectId', (t) => t.id);
  const out = [];
  for (const pid of new Set([...suspectsBy.keys(), ...staleBy.keys()]))
    out.push(
      ...(await projectRetests(pid, userId, projects.get(pid)?.perms, {
        suspects: suspectsBy.get(pid) || [],
        staleIds: staleBy.get(pid) || [],
        scanMax,
      })),
    );
  const at = (x) => x.changedAt?.getTime() ?? Infinity;
  return out.sort((a, b) => at(a) - at(b) || String(a.itemCode).localeCompare(String(b.itemCode), 'tr'));
}
