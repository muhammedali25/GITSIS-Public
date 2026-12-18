// ============================================================================
//  hazardQueries.js — Adim 10 (IP-9.7): tehlike modulunun paylasilan okumalari
//  (rotalar, etki motoru, belge baseline yakalamasi). Hepsi istek kapsamli
//  istemciyle (db.js) calisir: gizlilik SQL'de; ham sorgular kendi kosulunu tasir.
// ============================================================================
import { currentClearance } from './access.js';
import { effectiveHazardSettings, classOf, HAZARD_OPEN_STATUSES } from './hazards.js';

const chunk = (arr, n = 5000) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

/** Projenin modul bayragi + etkin ayarlari. */
export async function hazardProjectOf(db, pid) {
  const p = await db.project.findUnique({
    where: { id: pid },
    select: {
      id: true,
      profile: true,
      hazardsEnabled: true,
      hazardSettings: true,
      hazardSettingsVersion: true,
      requireFourEyes: true,
      requireSignature: true,
    },
  });
  if (!p) return null;
  return { ...p, settings: effectiveHazardSettings(p.hazardSettings, p.profile) };
}

/** Modul acik mi (yalniz bayrak; etki motoru ve yakalama icin ucuz denetim). */
export async function hazardsEnabled(db, pid) {
  const p = await db.project.findUnique({ where: { id: pid }, select: { hazardsEnabled: true } });
  return Boolean(p?.hazardsEnabled);
}

/**
 * Verilen ogelere (gereksinim / test) bagli tehlikeler. Gorunmeyen tehlike yalniz SAYI
 * olarak doner (`redacted`); cop kutusundaki tehlike hic sayilmaz.
 * @returns {Promise<{ hazards: Array<object>, redacted: number, links: Array<object> }>}
 */
export async function hazardsTouching(db, pid, { requirementIds, testCaseIds }) {
  const reqIds = [...new Set(requirementIds)];
  const testIds = [...new Set(testCaseIds)];
  if (!reqIds.length && !testIds.length) return { hazards: [], redacted: 0, links: [] };
  const level = currentClearance() ?? 5;
  const links = [];
  for (const [entityType, ids] of [
    ['requirement', reqIds],
    ['testcase', testIds],
  ]) {
    for (const part of chunk(ids)) {
      links.push(
        ...(await db.hazardLink.findMany({
          where: { projectId: pid, entityType, entityId: { in: part } },
          select: { id: true, hazardId: true, entityType: true, entityId: true, kind: true },
        })),
      );
    }
  }
  const hazardIds = [...new Set(links.map((l) => l.hazardId))];
  const rows = hazardIds.length
    ? await db.hazard.findMany({
        where: { projectId: pid, id: { in: hazardIds } },
        select: {
          id: true,
          code: true,
          title: true,
          status: true,
          initialRiskClass: true,
          residualRiskClass: true,
          clearanceLevel: true,
        },
        orderBy: { code: 'asc' },
      })
    : [];
  // Gizli (seviyenin ustunde) ama cop kutusunda olmayan tehlikeler: yalniz sayi (ham SQL, kendi kosulu).
  const [hid] = await db.$queryRaw`
    SELECT COUNT(DISTINCT h.id)::int AS n FROM "HazardLink" l JOIN "Hazard" h ON h.id = l."hazardId"
     WHERE l."projectId" = ${pid} AND h."projectId" = l."projectId"
       AND ((l."entityType" = 'requirement' AND l."entityId" = ANY(${reqIds}::text[]))
         OR (l."entityType" = 'testcase' AND l."entityId" = ANY(${testIds}::text[])))
       AND h."deletedAt" IS NULL AND h."clearanceLevel" > ${level}`;
  const shown = new Map(rows.map((h) => [h.id, h]));
  const hazards = rows.map((h) => ({
    hazardId: h.id,
    code: h.code,
    title: h.title,
    status: h.status,
    initialRiskClass: h.initialRiskClass,
    residualRiskClass: h.residualRiskClass,
    clearanceLevel: h.clearanceLevel,
    via: links
      .filter((l) => l.hazardId === h.id)
      .map((l) => ({ entityType: l.entityType, entityId: l.entityId, kind: l.kind })),
  }));
  return { hazards, redacted: hid?.n ?? 0, links: links.filter((l) => shown.has(l.hazardId)) };
}

/**
 * Gorev kutusu (inbox.js): kalinti riski kabulumu bekleyen tehlikeler ve sahibi oldugum
 * acik tehlikeler — yalniz modulu ACIK projelerde (kapaliyken bos; bugunku yanit).
 * @param {Map<string,{roleKey:string, perms:object}>} projects
 */
export async function hazardWorkFor(db, projects, userId, { scanMax = 2000, permits } = {}) {
  const out = { toAccept: [], owned: [] };
  const pids = [...projects.keys()];
  if (!pids.length) return out;
  const enabled = await db.project.findMany({
    where: { id: { in: pids }, hazardsEnabled: true },
    select: { id: true, profile: true, hazardSettings: true, requireFourEyes: true },
  });
  for (const p of enabled) {
    const proj = projects.get(p.id);
    if (!proj || !permits(proj.perms, 'read')) continue;
    const settings = effectiveHazardSettings(p.hazardSettings, p.profile);
    const fourEyes = p.requireFourEyes || settings.acceptance.fourEyes;
    const rows = await db.hazard.findMany({
      where: {
        projectId: p.id,
        OR: [
          { status: 'controlled', acceptanceId: null, residualRiskClass: { not: null } },
          { ownerId: userId, status: { in: HAZARD_OPEN_STATUSES } },
        ],
      },
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        ownerId: true,
        residualRiskClass: true,
        updatedAt: true,
      },
      orderBy: { code: 'asc' },
      take: scanMax,
    });
    for (const h of rows) {
      const cls = h.residualRiskClass ? classOf(settings, h.residualRiskClass) : null;
      const item = {
        projectId: p.id,
        hazardId: h.id,
        code: h.code,
        title: h.title,
        status: h.status,
        residualRiskClass: h.residualRiskClass,
        riskClassLabel: cls?.label ?? null,
        updatedAt: h.updatedAt,
        target: { page: 'hazard', projectId: p.id, hazardId: h.id },
      };
      if (h.status === 'controlled' && cls?.acceptability === 'requires_acceptance') {
        const authorized = cls.acceptanceRoles.length
          ? cls.acceptanceRoles.includes(proj.roleKey)
          : proj.roleKey === 'pm' || permits(proj.perms, 'manage_hazards');
        if (authorized && !(fourEyes && h.ownerId === userId)) out.toAccept.push(item);
      }
      if (h.ownerId === userId && HAZARD_OPEN_STATUSES.includes(h.status)) out.owned.push(item);
    }
  }
  return out;
}
