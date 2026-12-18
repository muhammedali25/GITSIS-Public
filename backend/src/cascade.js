// ============================================================================
//  cascade.js  —  Issue #15: Toplu (bulk) durum ve onay yeniden hesabi.
//  N+1 yerine sabit sayida sorgu: durum icin 1 okuma + <=3 updateMany + 1 audit;
//  onay icin 1 user okuma + 12 parametrik bulk UPDATE (6 bilesen x 2).
//  Sadece degeri DEGISEN satirlar yazilir ("sadece etkilenenler").
//  Issue #97: Onay havuzu tamamen USER tabanlidir — Personnel/Role kalkti.
//  Faz 0: gerekli oy verenler = projenin uyeleri arasindan PROJE ROLU o
//  bilesen icin approve izni tasiyanlar (ProjectMember.roleKey -> SystemRole).
// ============================================================================
import { Prisma } from '@prisma/client';
import { applyConsensusAutomationsTx } from './workflowAutomation.js';
import { projectTxFor } from './chainCommon.js';
import { currentClearance, withAccessScope } from './access.js';
import { REQ_TYPE, TEST_TYPE } from './constants.js';
import { getModel } from './dataModel.js';
import { recomputeTestVerdicts } from './testRuns.js';
import { plannedActivityStatuses, readableActivityTransitionCount } from './verificationActivityPolicy.js';
import { activeRoleMap, canApproveComponent, effectiveRoleKey, projectRolePermissions } from './projectRoles.js';

// --- Bilesen -> varlik tip eslemesi (server.js'teki componentKeyOf ile ayni)
const COMPONENT_TYPES = [
  { key: 'req-system', entityType: 'requirement', model: 'Requirement', types: [REQ_TYPE.GENERIC] },
  { key: 'test-system', entityType: 'testcase', model: 'TestCase', types: [TEST_TYPE.GENERIC] },
];

// ===========================================================================
//  DURUM (cascade): gereksinim durumu <- bagli testlerin DOGRULAMA hukmu
//  K7 (TRC-07/08/22): hukum ONAYDAN degil, en son gecerli KOSUMDAN (TestRun)
//  gelir — testRuns.js recomputeTestVerdicts once calisir.
//    bagli test yok                         -> 'In Review'
//    en az bir test hukmu 'Failed'          -> 'Rejected'
//    tum testlerin hukmu 'Passed'           -> 'Approved' (Dogrulandi)
//    aksi (Not Run / Blocked / Stale)       -> 'In Review'
// ===========================================================================

/**
 * Sadece durumu degisecek gereksinimleri tek SQL'de hesaplar.
 * @returns {Promise<{id,text_id,from,to}[]>}
 */
async function computeStatusChanges(prisma, pid, ver) {
  const rows = await prisma.$queryRaw`
    WITH link_agg AS (
      SELECT l."fromId" AS id,
             COUNT(*)::int AS cnt,
             COUNT(*) FILTER (WHERE t."verificationStatus" = 'Failed')::int AS rejected,
             -- TRC-12 / DOM-13: SUPHELI Verifies bagi (gereksinim metni, test
             -- gecildikten SONRA degisti) dogrulama sayilmaz -> 'In Review'
             -- (yeniden dogrulama gerekir). Failed her durumda 'Rejected'dir.
             COUNT(*) FILTER (WHERE t."verificationStatus" = 'Passed' AND NOT l."isSuspect")::int AS approved
      FROM "TraceabilityLink" l
      JOIN "TestCase" t
        ON t."id" = l."toId" AND t."projectId" = l."projectId" AND t."deletedAt" IS NULL
      WHERE l."projectId" = ${pid} AND l."type" = ANY(${ver}::text[])
      GROUP BY l."fromId"
    ),
    linked AS (
      SELECT r."id" AS id,
             r."text_id" AS text_id,
             r."clearanceLevel" AS level,
             r."status" AS "from",
             CASE
               WHEN la.rejected > 0 THEN 'Rejected'
               WHEN la.approved = la.cnt THEN 'Approved'
               ELSE 'In Review'
             END AS "to"
      FROM "Requirement" r
      JOIN link_agg la ON la.id = r."id"
      WHERE r."projectId" = ${pid} AND r."clearanceLevel" <= ${currentClearance() ?? 5} AND r."deletedAt" IS NULL
    ),
    unlinked AS (
      SELECT r."id" AS id,
             r."text_id" AS text_id,
             r."clearanceLevel" AS level,
             r."status" AS "from",
             'In Review' AS "to"
      FROM "Requirement" r
      WHERE r."projectId" = ${pid} AND r."clearanceLevel" <= ${currentClearance() ?? 5}
        AND r."deletedAt" IS NULL
        AND r."status" <> 'In Review'
        -- TRC-10: cop kutusundaki / olmayan teste giden (yetim) Verifies bagi
        -- "dogrulayan test" sayilmaz; yalniz canli testlere giden baglar.
        AND NOT EXISTS (
          SELECT 1 FROM "TraceabilityLink" l
          JOIN "TestCase" t ON t."id" = l."toId" AND t."projectId" = l."projectId" AND t."deletedAt" IS NULL
          WHERE l."projectId" = ${pid} AND l."type" = ANY(${ver}::text[]) AND l."fromId" = r."id"
        )
    )
    SELECT id, text_id, level, "from", "to" FROM linked WHERE "from" IS DISTINCT FROM "to"
    UNION ALL
    SELECT id, text_id, level, "from", "to" FROM unlinked`;
  return rows.map((r) => ({ id: r.id, text_id: r.text_id, clearanceLevel: r.level, from: r.from, to: r.to }));
}

/**
 * Degisiklikleri hedef duruma gore gruplayarak toplu yazar + toplu audit.
 */
async function applyStatusChanges(tx, pid, changes, actor = null) {
  if (changes.length === 0) return;
  const byTarget = new Map();
  for (const c of changes) {
    if (!byTarget.has(c.to)) byTarget.set(c.to, []);
    byTarget.get(c.to).push(c.id);
  }
  for (const [status, ids] of byTarget.entries()) {
    await tx.requirement.updateMany({
      where: { projectId: pid, id: { in: ids } },
      data: { status },
    });
  }
  await tx.auditLog.createMany({
    data: changes.map((c) => ({
      projectId: pid,
      action: 'AUTO_STATUS',
      entityType: 'requirement',
      entityId: c.id,
      textId: c.text_id,
      field: 'status',
      oldValue: c.from,
      newValue: c.to,
      message: `Durum otomatik güncellendi: ${c.from} -> ${c.to}.`,
      // Asama 5: etiket kaydin seviyesi (istek kapsami disinda yazilir).
      clearanceLevel: c.clearanceLevel,
      // K4 keeps the triggering actor for legacy transitions. Activity-based
      // transitions are system events even if a competing recompute writes first.
      actor: c.activityDriven ? null : actor,
    })),
  });
}

// TRC-24: ayni projede esz. kaskadlar SIRALANIR (advisory xact lock). Eskiden
// iki esz. /recompute ayni degisiklikleri iki kez yazip cift AUTO_STATUS
// audit'i uretiyordu. Kilit anahtari proje kilidinden (baselines.lockProject)
// farklidir: kaskad, mutasyon transaction'i bittikten SONRA calisir.
const CASCADE_TX_OPTIONS = { maxWait: 15000, timeout: 120000 };

/**
 * Bir projedeki tum gereksinim durumlarini TOPLU yeniden hesaplar.
 * Donus: degisen gereksinim sayisi (eski cascade() ile ayni sozlesme).
 */
export async function recomputeStatusesBulk(prisma, pid, { actor = null, inTransaction = false } = {}) {
  // TRC-09 (Asama 5): turetilmis durum SISTEMIN isidir; tetikleyen kullanicinin
  // gizlilik seviyesiyle SINIRLANMAZ. Dusuk seviyeli bir kullanicinin kosumu /
  // bag degisikligi, gormedigi ust seviyeli gereksinimin durumunu da gunceller.
  // Bu yuzden hesap istek kapsami DISINDA (seviye suzgeci yok) calisir; otomatik
  // audit satirlari (AUTO_STATUS / AUTO_VERDICT) istegin degil ilgili KAYDIN
  // seviyesiyle etiketlenir (dusuk seviyeli kullaniciya sizmaz). Donen sayi
  // yalniz cagiranin gorebildigi degisiklikleri sayar.
  const callerLevel = currentClearance();
  const run = async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cascade:${pid}`}))`;
    // K7: once test hukumleri kosumlardan tazelenir (bayat kosum sayilmaz).
    await recomputeTestVerdicts(tx, pid, { actor, inTransaction: true });
    // The pre-activity query remains the source of status for every requirement
    // without direct history for its current planned method.
    const verificationLinkTypes = (await getModel(tx, pid)).verificationLinkTypes;
    const legacy = await computeStatusChanges(tx, pid, verificationLinkTypes);
    const methodStatuses = await plannedActivityStatuses(tx, pid, verificationLinkTypes);
    const participating = new Set(methodStatuses.map(({ id }) => id));
    const list = legacy
      .filter(({ id }) => !participating.has(id))
      .concat(
        methodStatuses.filter(({ from, to }) => from !== to).map((change) => ({ ...change, activityDriven: true })),
      );
    await applyStatusChanges(tx, pid, list, actor);
    return list;
  };
  const changes = await withAccessScope(undefined, () =>
    inTransaction ? run(prisma) : prisma.$transaction(run, CASCADE_TX_OPTIONS),
  );
  const visibleByLabel = changes.filter((c) => c.clearanceLevel <= (callerLevel ?? 5));
  if (callerLevel == null) return visibleByLabel.length;
  const activityIds = visibleByLabel.filter((c) => c.activityDriven).map((c) => c.id);
  const legacyCount = visibleByLabel.length - activityIds.length;
  if (!actor || !activityIds.length) return legacyCount;
  return legacyCount + (await readableActivityTransitionCount(prisma, pid, actor, callerLevel, activityIds));
}

// ===========================================================================
//  ONAY (consensus): approvalStatus/locked <- proje uyelerinin oylari
//  Faz 0 (Y-1, Karar 4): gerekli oy verenler = projenin AKTIF uyelerinden
//  PROJE ROLU o bilesende approve izni tasiyanlar. Kurulustaki diger PM'ler
//  (uye olmadiklari projede) havuza GIRMEZ. Davetliler (Approval.invitedById)
//  approvals.js'te havuza ek olarak bloklayici yuva sayilir.
//  Bu toplu SQL yalniz belge onay listesi OLMAYAN projede calisir
//  (approvals.recomputeProjectApprovals).
//  Hepsi oy verdiyse Approved+locked; degilse Pending+unlocked.
// ===========================================================================
/**
 * Oy veren havuzu = projenin aktif uyeleri x proje rolunun approve izni.
 *  - Uyelik rolu NULL ise (goc oncesi satir) User.roleKey'e duser.
 *  - 'admin' proje rolu / admin sistem rolu havuza giremez (projeye erisemez).
 *  - Projeden cikarilan uye havuzdan otomatik duser (kayit silindigi icin);
 *    eski Approval kayitlari ise kalir (gecmis — matrix 'departed' gosterir).
 * @returns {Promise<Array<{id,name,roleName}>>} gerekli oy verenler
 */
export async function getRequiredVoters(prisma, pid, componentKey) {
  // 2 sorgu (N+1 yok): uyeler(+user) + aktif sistem rolleri (rol sablonlari).
  const [members, roleByKey] = await Promise.all([
    prisma.projectMember.findMany({ where: { projectId: pid }, include: { user: true }, orderBy: { joinedAt: 'asc' } }),
    activeRoleMap(prisma),
  ]);
  const voters = [];
  for (const m of members) {
    const u = m.user;
    if (!u || !u.isActive || u.roleKey === 'admin') continue;
    const key = effectiveRoleKey(m, u);
    if (!key) continue;
    if (canApproveComponent(projectRolePermissions(roleByKey, key), componentKey)) {
      voters.push({ id: u.id, name: u.name, roleName: roleByKey.get(key)?.name || key });
    }
  }
  return voters;
}

export async function recomputeApprovalsBulk(prisma, pid) {
  await projectTxFor(prisma, pid, (tx) => recomputeApprovalsBulkTx(tx, pid));
}

// 07-belge-onayi: bir belgedeki madde yalniz belge onay turuyla onaylanir / onayini kaybeder;
// madde basi oy hesabi belgedeki maddelere dokunmaz (iki UPDATE de belgedeki maddeyi atlar).
export async function recomputeApprovalsBulkTx(prisma, pid) {
  const promoted = [];
  // 1b: bilesene dusen tipler projenin modelinden (ozel tipler permissionComponent ile).
  const model = await getModel(prisma, pid);
  const components = model.isBuiltin
    ? COMPONENT_TYPES
    : COMPONENT_TYPES.map((c) => ({ ...c, types: model.typesOfComponent(c.key, c.entityType) }));
  // Oy veren havuzu projede TEK SEFERDE bilesen basina okunur (eskisi N kez okuyordu).
  for (const comp of components) {
    const voters = await getRequiredVoters(prisma, pid, comp.key);
    const voterIds = voters.map((v) => v.id);
    const table = Prisma.raw(`"${comp.model}"`);
    // Oy veren havuzu bos olabilir (proje uyesi yok) -> hicbir kayit Approved olamaz.
    if (voterIds.length === 0) continue;
    // Eksik oyu / bloklayan satiri (reject veya bekleyen davet) olanlar ->
    // Pending. Iki UPDATE birbirinin TAM TUMLEYENIDIR (approvals.js ile ayni
    // kural): Approved  <=>  havuzun tamami 'approve' VE bloklayan satir yok.
    await prisma.$executeRaw`
      UPDATE ${table}
      SET "approvalStatus" = 'Pending', "locked" = false, "updatedAt" = now()
      WHERE "projectId" = ${pid}
        AND "clearanceLevel" <= ${currentClearance() ?? 5}
        AND "deletedAt" IS NULL
        AND "type" = ANY(${comp.types}::text[])
        AND ("approvalStatus" IS DISTINCT FROM 'Pending' OR "locked" IS DISTINCT FROM false)
        AND NOT EXISTS (SELECT 1 FROM "DocumentNode" dn WHERE dn."projectId" = ${pid}
                         AND (dn."requirementId" = ${table}."id" OR dn."testCaseId" = ${table}."id"))
        AND "id" NOT IN (
          SELECT a."entityId" FROM "Approval" a
          WHERE a."projectId" = ${pid}
            AND a."entityType" = ${comp.entityType}
            AND COALESCE(a."decision", 'approve') = 'approve'
            AND a."voterId" = ANY(${voterIds}::text[])
            AND a."entityId" NOT IN (
              SELECT b."entityId" FROM "Approval" b
              WHERE b."projectId" = ${pid}
                AND b."entityType" = ${comp.entityType}
                AND COALESCE(b."decision", 'approve') <> 'approve'
            )
          GROUP BY a."entityId"
          HAVING COUNT(DISTINCT a."voterId") = ${voterIds.length}
        )`;
    // Read the old status while locking each eligible row: repairing an already approved lock is not a new consensus.
    const rows = await prisma.$queryRaw`
      WITH eligible AS MATERIALIZED (
        SELECT id, "approvalStatus" FROM ${table}
        WHERE "projectId" = ${pid}
          AND "clearanceLevel" <= ${currentClearance() ?? 5}
          AND "deletedAt" IS NULL
          AND "type" = ANY(${comp.types}::text[])
          AND ("approvalStatus" IS DISTINCT FROM 'Approved' OR "locked" IS DISTINCT FROM true)
          AND NOT EXISTS (SELECT 1 FROM "DocumentNode" dn WHERE dn."projectId" = ${pid}
                           AND (dn."requirementId" = ${table}."id" OR dn."testCaseId" = ${table}."id"))
          AND "id" IN (
            SELECT a."entityId" FROM "Approval" a
            WHERE a."projectId" = ${pid}
              AND a."entityType" = ${comp.entityType}
              AND COALESCE(a."decision", 'approve') = 'approve'
              AND a."voterId" = ANY(${voterIds}::text[])
            GROUP BY a."entityId"
            HAVING COUNT(DISTINCT a."voterId") = ${voterIds.length}
          )
          AND "id" NOT IN (
            SELECT a."entityId" FROM "Approval" a
            WHERE a."projectId" = ${pid}
              AND a."entityType" = ${comp.entityType}
              AND COALESCE(a."decision", 'approve') <> 'approve'
          )
        FOR UPDATE
      ), updated AS (
        UPDATE ${table} e SET "approvalStatus" = 'Approved', "locked" = true, "updatedAt" = now()
        FROM eligible WHERE e.id = eligible.id
        RETURNING e.id, eligible."approvalStatus" AS previous
      )
      SELECT id FROM updated WHERE previous IS DISTINCT FROM 'Approved'`;
    for (const row of rows) promoted.push({ entityType: comp.entityType, entityId: row.id });
  }
  if (promoted.length) {
    // Tur 2 (B2-4): dongusel ice aktarmayi onlemek icin dinamik.
    const { clearDeadlinesTx } = await import('./approvalDeadlines.js');
    await clearDeadlinesTx(prisma, pid, promoted);
  }
  await applyConsensusAutomationsTx(prisma, pid, promoted);
}
