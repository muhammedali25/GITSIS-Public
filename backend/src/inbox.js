// ============================================================================
//  inbox.js — Faz 2 (IP-2.7): "Bende bekleyenler" gorev kutusu.
//    GET /api/projects/:pid/my-work[?limit=]      -> bu projede
//    GET /api/projects/:pid/my-work/counts
//    GET /api/me/work[?limit=]                    -> uye oldugum tum projelerde
//    GET /api/me/work/counts                      -> rozet sayilari
//  Bolumler: projectAccessRequests, campaignsToReview, findingsToDisposition, findingsToVerify,
//  proposalsAwaitingDecision, approvalVotesRequested (davetlerim + gozden
//  gecirmedeki, oyumu bekleyen kayitlar), approvalsReturned (gorev tanimi 27:
//  gonderdigim / yazdigim, duzenleme istenen ya da reddedilen), needsReview,
//  retestsToDo (eskiyen test kaniti; retestWork.js), myLocks;
//  Faz 3: changeRequestsToAnalyse / ToDecide / ToImplement / ToVerify;
//  Adim 10 (IP-9.7): hazardRisksToAccept, hazardsOwned (yalniz modulu acik projeler).
//  Her bolum en fazla `limit` (1..200, varsayilan 50) satir; `counts` toplam.
//  Gizlilik: istek kapsamli Prisma (db.js) — gorulemeyen kayit sayilmaz;
//  okuma izni proje basina kullanicinin PROJE rolunden.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap } from './chainCommon.js';
import { activeRoleMap, projectRolePermissions } from './projectRoles.js';
import { permits } from './permissions.js';
import {
  loadItemsBulk,
  itemDocumentsBulk,
  itemOwnersBulk,
  memberCanSee,
  myProjectRows,
  projectMembers,
} from './reviewCommon.js';
import { documentWorkFor } from './documentRounds.js';
import { localDocumentWorkFor } from './qdmsWorkflow.js';
import { proposalCode } from './proposals.js';
import { componentKeyOf, getModel, TREE_LINK_TYPE } from './dataModel.js';
import { workflowWorkFor } from './workflowRoutes.js';
import { hazardWorkFor } from './hazardQueries.js';
import { retestWorkFor } from './retestWork.js';
import { allowedActions } from './changeRequests.js';
import { targetsClosedToOwner } from './whatIfPublication.js';
import { NON_PROJECT_ROLE_KEYS, OVERSIGHT_ROLE, PROJECT_LEAD_ROLE } from './systemRoles.js';

const SECTIONS = [
  'projectAccessRequests',
  'campaignsToReview',
  'findingsToDisposition',
  'findingsToVerify',
  'proposalsAwaitingDecision',
  'approvalVotesRequested',
  'approvalsReturned',
  // 07-belge-onayi: onayimi bekleyen belgeler (tur basina tek satir) ve sahibi oldugum, duzeltme istenen belgeler
  'documentApprovals',
  'documentChangesRequested',
  'needsReview',
  // eskiyen test kaniti: yeniden kosulacak / supheli temizlenecek testler
  'retestsToDo',
  'baselineSignaturesRequested',
  // Faz 3: degisiklik talepleri
  'changeRequestsToAnalyse',
  'changeRequestsToDecide',
  'changeRequestsToImplement',
  'changeRequestsToVerify',
  // 5b: rolume kisitli bir yasam dongusu gecisini bekleyen ogeler
  'workflowTransitionsToDo',
  // Adim 10 (IP-9.7): tehlike / risk (yalniz modulu acik projelerde dolar)
  'hazardRisksToAccept',
  'hazardsOwned',
  'myLocks',
];
const SCAN_MAX = 2000;
// search.js ME_PROJECT_CAP ile ayni: Yonetici'nin genel proje kumesi tavani.
const ME_PROJECT_CAP = 50;

/** Kullanicinin aktif uyelikleri -> Map(projectId -> { name, perms }). */
async function myProjects(userId, onlyPid = null) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, roleKey: true, isActive: true, tokenVersion: true },
  });
  if (!user || user.isActive === false || user.roleKey === 'admin') return { user, projects: new Map() };
  // 2.3: uye olmadigi projeler de Yonetici'nin isidir (myProjectRows; 'yonetici' rolu).
  // Tur 2 (R9): uye olmayan Yonetici icin genel kume arama yolundaki tavanla (ME_PROJECT_CAP) sinirlanir.
  const take = !onlyPid && user.roleKey === OVERSIGHT_ROLE ? ME_PROJECT_CAP : null;
  const [rows, roleByKey] = await Promise.all([myProjectRows(prisma, user, { onlyPid, take }), activeRoleMap(prisma)]);
  const projects = new Map();
  for (const m of rows) {
    const key = m.roleKey;
    projects.set(m.projectId, { name: m.project.name, roleKey: key, perms: projectRolePermissions(roleByKey, key) });
  }
  return { user, projects };
}

const canRead = (projects, pid, component) => permits(projects.get(pid)?.perms, 'read', component ?? null);
const canWrite = (projects, pid, item) =>
  item.entityType === 'documentNode' && !item.component
    ? permits(projects.get(pid)?.perms, 'manage_documents')
    : permits(projects.get(pid)?.perms, 'write', item.component ?? null);

async function itemsByProject(rows) {
  const byPid = new Map();
  for (const r of rows) {
    if (!byPid.has(r.projectId)) byPid.set(r.projectId, []);
    byPid.get(r.projectId).push({ entityType: r.entityType, entityId: r.entityId });
  }
  const out = new Map();
  for (const [pid, refs] of byPid)
    for (const [k, v] of await loadItemsBulk(prisma, pid, refs)) out.set(`${pid}:${k}`, v);
  return out;
}
async function ownersByProject(items) {
  const byPid = new Map();
  for (const [key, it] of items) {
    const pid = key.split(':')[0];
    if (!byPid.has(pid)) byPid.set(pid, []);
    byPid.get(pid).push(it);
  }
  const out = new Map();
  for (const [pid, list] of byPid)
    for (const [k, v] of await itemOwnersBulk(prisma, pid, list)) out.set(`${pid}:${k}`, v);
  return out;
}

// Match membership to the request's own project. Recheck the viewer in the same
// statement as the requests so a removed lead cannot see names or reasons.
async function pendingProjectAccess(userId, projects, limit) {
  const ids = [...projects].filter(([, p]) => p.roleKey === PROJECT_LEAD_ROLE).map(([id]) => id);
  const counts = new Map();
  const items = [];
  if (!ids.length) return { counts, items };
  // Same applicant eligibility as projectAccessRequests.js, including legacy null roles.
  const excludedRoles = [...NON_PROJECT_ROLE_KEYS, OVERSIGHT_ROLE];

  // Count before paging, including projects with no rows on this page. A zero
  // limit gives the badge routes just the totals, without request details.
  const rows = await prisma.$queryRaw`
    WITH pending AS (
      SELECT r.id, r."projectId", r."createdAt", r."requesterId", u.name AS "requesterName", r.reason
        FROM "ProjectAccessRequest" r
        JOIN "Project" p ON p.id = r."projectId" AND p."archivedAt" IS NULL
        JOIN "ProjectMember" m ON m."projectId" = r."projectId" AND m."userId" = ${userId}
        JOIN "User" viewer ON viewer.id = m."userId" AND viewer."isActive" AND viewer."roleKey" IS DISTINCT FROM 'admin'
        JOIN "SystemRole" sr ON sr.key = COALESCE(m."roleKey", viewer."roleKey") AND sr."isActive"
        JOIN "User" u ON u.id = r."requesterId" AND u."isActive"
       WHERE r."projectId" = ANY(${ids}::text[]) AND r.status = 'pending' AND sr.key = ${PROJECT_LEAD_ROLE}
         AND (u."roleKey" IS NULL OR u."roleKey" <> ALL(${excludedRoles}::text[]))
         AND NOT EXISTS (
           SELECT 1 FROM "ProjectMember" existing
            WHERE existing."projectId" = r."projectId" AND existing."userId" = r."requesterId"
         )
    ), totals AS (
      SELECT "projectId", count(*)::int AS n FROM pending GROUP BY "projectId"
    ), page AS (
      SELECT * FROM pending ORDER BY "createdAt", id LIMIT ${limit}
    )
    SELECT t."projectId", t.n, a.id, a."requesterId", a."requesterName", a.reason, a."createdAt"
      FROM totals t LEFT JOIN page a ON a."projectId" = t."projectId"
     ORDER BY a."createdAt", a.id`;
  for (const { n, projectId, ...request } of rows) {
    counts.set(projectId, n);
    if (request.id !== null) items.push({ projectId, projectName: projects.get(projectId).name, ...request });
  }
  return { counts, items };
}

/**
 * Gorev kutusu hesabi.
 * @returns {Promise<{ counts: object, sections: object, projects: Map, byProject: Array }>}
 */
export async function computeWork(userId, { onlyPid = null, limit = 50, countsOnly = false } = {}) {
  const { user, projects } = await myProjects(userId, onlyPid);
  const pids = [...projects.keys()];
  const sections = Object.fromEntries(SECTIONS.map((s) => [s, []]));
  if (!pids.length) {
    const counts = { ...Object.fromEntries(SECTIONS.map((s) => [s, 0])), total: 0 };
    return { counts, sections, projects, byProject: [] };
  }

  // Tur 3 (19): gozden gecirme kampanyalari / bulgular / madde basi oy artik onayi ve baseline'i
  // belirlemez (belge onay turu); bu bolumler hesaplanmaz, bos dizi kalir (istemci uyumu).
  sections.campaignsToReview = [];
  sections.findingsToDisposition = [];
  sections.findingsToVerify = [];

  // 4) Karar bekleyen oneriler.
  const openProposals = await prisma.changeProposal.findMany({
    where: { projectId: { in: pids }, status: 'open', proposerId: { not: userId } },
    orderBy: [{ createdAt: 'asc' }],
    take: SCAN_MAX,
  });
  const items = await itemsByProject(openProposals);
  const owners = await ownersByProject(items);
  for (const p of openProposals) {
    const key = `${p.projectId}:${p.entityType}:${p.entityId}`;
    const it = items.get(key);
    if (!it || !canRead(projects, p.projectId, it.component) || !canWrite(projects, p.projectId, it)) continue;
    if (!(owners.get(key) || []).includes(userId)) continue;
    sections.proposalsAwaitingDecision.push({
      projectId: p.projectId,
      proposalId: p.id,
      code: proposalCode(p),
      entityType: p.entityType,
      entityId: p.entityId,
      itemCode: it.code,
      field: p.field,
      proposer: { id: p.proposerId, name: p.proposerName },
      findingId: p.findingId,
      campaignId: p.campaignId,
      createdAt: p.createdAt,
      target: {
        page: 'proposal',
        projectId: p.projectId,
        proposalId: p.id,
        entityType: p.entityType,
        entityId: p.entityId,
      },
    });
  }

  // 5) Onayimi bekleyenler (davetler + gozden gecirmedeki kayitlar) ve bana geri donenler.
  // 07-belge-onayi (5.2): madde basi onay satiri yok; onay belge turuyla (tek satir) verilir.
  {
    const work = await documentWorkFor(projects, userId);
    sections.approvalVotesRequested = [];
    sections.approvalsReturned = [];
    const local = await localDocumentWorkFor(prisma, projects, userId);
    const assigned = new Set(local.map((row) => row.documentId));
    const classic = (rows) => rows.filter((row) => !assigned.has(row.documentId));
    // Geri çevrilen doküman sahibinin düzeltme listesine, diğer adımlar iş listesine girer.
    const returned = (row) => row.ownerStep === 'returned';
    sections.documentApprovals = [...local.filter((row) => !returned(row)), ...classic(work.documentApprovals)];
    sections.documentChangesRequested = [...local.filter(returned), ...classic(work.documentChangesRequested)];
  }

  // 6) Yeniden gozden gecirme gereken (supheli gostergesi) gereksinimler: bana atanmis ya da sahipsiz.
  const assigned = await prisma.requirementAssignee.findMany({
    where: { userId, requirement: { projectId: { in: pids } } },
    select: { requirementId: true },
    take: 20000,
  });
  // Sorumlusu olmayan gereksinimin şüphelisi, bulunduğu dokümanın sahibine düşer.
  const unassigned = await prisma.documentNode.findMany({
    where: {
      projectId: { in: pids },
      requirementId: { not: null },
      document: { ownerId: userId },
      requirement: { assigneeId: null, assignees: { none: {} } },
    },
    select: { requirementId: true },
    take: 20000,
  });
  const mine = [...new Set([...assigned, ...unassigned].map((row) => row.requirementId))];
  if (mine.length) {
    // Faz 3: agac bagina ek olarak ozel bag tipleri de (dogrulama bagi haric)
    // sayilir — gereksinim satirindaki `suspect.linked` ile ayni kural.
    const links = await prisma.traceabilityLink.findMany({
      where: {
        projectId: { in: pids },
        isSuspect: true,
        OR: [
          { fromId: { in: mine }, suspectFromTarget: true },
          { toId: { in: mine }, suspectFromSource: true },
          { toId: { in: mine }, suspectFromSource: false, suspectFromTarget: false },
        ],
      },
      select: {
        projectId: true,
        type: true,
        fromId: true,
        toId: true,
        suspectFromSource: true,
        suspectFromTarget: true,
      },
      take: SCAN_MAX,
    });
    const linkModels = new Map();
    for (const p of new Set(links.map((l) => l.projectId))) linkModels.set(p, await getModel(prisma, p));
    const counts = new Map();
    const bump = (id, k) => {
      if (!counts.has(id)) counts.set(id, { fromChildren: 0, fromParent: 0 });
      const c = counts.get(id);
      c[k] = (c[k] || 0) + 1;
    };
    const set = new Set(mine);
    for (const l of links) {
      const m = linkModels.get(l.projectId);
      const tree = l.type === (m?.treeLinkType ?? TREE_LINK_TYPE);
      if (!tree && m?.verificationLinkTypes.includes(l.type)) continue;
      const k1 = tree ? 'fromChildren' : 'linked';
      const k2 = tree ? 'fromParent' : 'linked';
      if (set.has(l.fromId) && l.suspectFromTarget) bump(l.fromId, k1);
      if (set.has(l.toId) && (l.suspectFromSource || (!l.suspectFromSource && !l.suspectFromTarget))) bump(l.toId, k2);
    }
    if (counts.size) {
      const reqs = await prisma.requirement.findMany({
        where: { id: { in: [...counts.keys()] } },
        select: { id: true, projectId: true, text_id: true, title: true, type: true },
      });
      // 1b: projeler arasi liste — her kaydin bileseni KENDI projesinin modelinden.
      const models = new Map();
      for (const p of new Set(reqs.map((r) => r.projectId))) models.set(p, await getModel(prisma, p));
      sections.needsReview = reqs
        .filter((r) => canRead(projects, r.projectId, componentKeyOf('requirement', r.type, models.get(r.projectId))))
        .map((r) => ({
          projectId: r.projectId,
          entityType: 'requirement',
          entityId: r.id,
          itemCode: r.text_id,
          title: r.title,
          suspect: counts.get(r.id),
          target: { page: 'item', projectId: r.projectId, entityType: 'requirement', entityId: r.id },
        }));
    }
  }

  // 6a) Yeniden kosulacak testler ve yeni kosumdan sonra temizlenecek supheliler.
  sections.retestsToDo = await retestWorkFor(projects, userId, { scanMax: SCAN_MAX });

  // 6b) 5a: imzam beklenen belge baseline'lari (imzaci atanmis, henuz imzalanmamis).
  const slots = await prisma.baselineSignatory.findMany({
    where: { userId, projectId: { in: pids }, snapshot: { isBaseline: true } },
    include: {
      snapshot: {
        select: {
          id: true,
          name: true,
          documentId: true,
          documentVersionLabel: true,
          createdAt: true,
          createdBy: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
    take: SCAN_MAX,
  });
  if (slots.length) {
    const signed = await prisma.baselineSignature.findMany({
      where: { signerId: userId, snapshotId: { in: slots.map((x) => x.snapshotId) } },
      select: { snapshotId: true, meaning: true },
    });
    const done = new Set(signed.map((x) => `${x.snapshotId}|${x.meaning}`));
    const docIds = [...new Set(slots.map((x) => x.snapshot.documentId).filter(Boolean))];
    const docs = docIds.length
      ? await prisma.document.findMany({ where: { id: { in: docIds } }, select: { id: true, code: true, title: true } })
      : [];
    const docOf = new Map(docs.map((d) => [d.id, d]));
    sections.baselineSignaturesRequested = slots
      .filter((x) => !done.has(`${x.snapshotId}|${x.meaning}`) && canRead(projects, x.projectId, null))
      .map((x) => ({
        projectId: x.projectId,
        baselineId: x.snapshotId,
        name: x.snapshot.name,
        versionLabel: x.snapshot.documentVersionLabel,
        documentId: x.snapshot.documentId,
        documentCode: docOf.get(x.snapshot.documentId)?.code ?? null,
        documentTitle: docOf.get(x.snapshot.documentId)?.title ?? null,
        meaning: x.meaning,
        meaningLabel: x.meaningLabel,
        signatoryId: x.id,
        createdAt: x.createdAt,
        target: {
          page: 'document',
          projectId: x.projectId,
          documentId: x.snapshot.documentId,
          baselineId: x.snapshotId,
        },
      }));
  }

  // 6c) Faz 3: degisiklik talepleri (analiz / karar / uygulama / dogrulama).
  const crRows = await prisma.changeRequest.findMany({
    where: {
      projectId: { in: pids },
      status: { in: ['submitted', 'in_analysis', 'approved', 'in_implementation', 'implemented'] },
    },
    select: {
      id: true,
      projectId: true,
      code: true,
      title: true,
      status: true,
      priority: true,
      ownerId: true,
      requesterId: true,
      updatedAt: true,
      _count: { select: { impacts: true } },
    },
    orderBy: { seq: 'asc' },
    take: SCAN_MAX,
  });
  const manages = (pid) => permits(projects.get(pid)?.perms, 'manage_change_requests');
  const crItem = (c) => ({
    projectId: c.projectId,
    changeRequestId: c.id,
    code: c.code,
    title: c.title,
    status: c.status,
    priority: c.priority,
    ownerId: c.ownerId,
    updatedAt: c.updatedAt,
    target: { page: 'change-request', projectId: c.projectId, changeRequestId: c.id },
  });
  // Bir talep tek baslikta durur. Karar verebilen kisi gonderilmis ve analizdeki talebi yalniz ToDecide altinda
  // gorur, olcut talep sayfasindaki karar dugmesiyle aynidir (allowedActions). Karar veremeyen sorumlu, etki
  // analizi kaydedilene kadar ToAnalyse altinda gorur.
  const undecided = ['submitted', 'in_analysis'];
  const fourEyesIds = crRows.some((c) => undecided.includes(c.status) && c.requesterId === userId)
    ? await prisma.project.findMany({ where: { id: { in: pids }, requireFourEyes: true }, select: { id: true } })
    : [];
  const fourEyes = new Set(fourEyesIds.map((p) => p.id));
  const canDecide = (c) =>
    allowedActions(
      c,
      { requester: c.requesterId === userId, manager: manages(c.projectId) },
      { fourEyes: fourEyes.has(c.projectId) },
    ).includes('decide');
  // Uygulama isi, icerigi degistirebilen dokuman sahibine duser. Talep sorumlusu satiri bekleyen
  // hedef kalmayinca ya da hedefi okuyup uygulayabilecek etkin bir dokuman sahibi yoksa gorur.
  const implementing = ['approved', 'in_implementation'];
  const openIds = crRows.filter((c) => implementing.includes(c.status)).map((c) => c.id);
  const openTargets = openIds.length
    ? await prisma.changeRequestTarget.findMany({
        where: { changeRequestId: { in: openIds }, status: 'pending' },
        select: {
          id: true,
          changeRequestId: true,
          projectId: true,
          entityType: true,
          entityId: true,
          intendedChange: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    : [];
  const targetDocs = await itemDocumentsBulk(prisma, openTargets);
  const targetsOf = new Map();
  const ownersOf = new Map();
  const owned = [];
  for (const t of openTargets) {
    const doc = targetDocs.get(`${t.entityType}:${t.entityId}`);
    if (!targetsOf.has(t.changeRequestId)) targetsOf.set(t.changeRequestId, []);
    targetsOf.get(t.changeRequestId).push({ id: t.id, doc, intendedChange: t.intendedChange });
    if (!doc?.ownerId) continue;
    owned.push({ id: t.id, ownerId: doc.ownerId });
    if (!ownersOf.has(t.projectId)) ownersOf.set(t.projectId, new Set());
    ownersOf.get(t.projectId).add(doc.ownerId);
  }
  const closedTargets = await targetsClosedToOwner(prisma, owned);
  const activeOwners = new Map();
  const ownerModels = new Map();
  for (const [pid, ids] of ownersOf) {
    activeOwners.set(pid, await projectMembers(prisma, pid, [...ids]));
    ownerModels.set(pid, await getModel(prisma, pid));
  }
  const ownerSees = (pid, { id, doc }) => {
    const owner = activeOwners.get(pid)?.get(doc?.ownerId);
    if (!owner || closedTargets.has(id)) return false;
    const component = doc.itemType ? componentKeyOf(doc.itemKind, doc.itemType, ownerModels.get(pid)) : null;
    return memberCanSee(owner, { component });
  };
  for (const c of crRows) {
    const mineOrFree = c.ownerId === userId || (!c.ownerId && manages(c.projectId));
    if (undecided.includes(c.status)) {
      if (canDecide(c)) sections.changeRequestsToDecide.push(crItem(c));
      else if (c.ownerId === userId && !c._count.impacts && canRead(projects, c.projectId))
        sections.changeRequestsToAnalyse.push(crItem(c));
    } else if (implementing.includes(c.status)) {
      const targets = targetsOf.get(c.id) ?? [];
      const listed = new Set();
      let free = !targets.length;
      for (const target of targets) {
        const { doc, intendedChange } = target;
        if (!ownerSees(c.projectId, target)) free = true;
        else if (doc.ownerId === userId && !listed.has(doc.id)) {
          listed.add(doc.id);
          sections.changeRequestsToImplement.push({
            ...crItem(c),
            documentId: doc.id,
            documentCode: doc.code,
            documentTitle: doc.title,
            intendedChange,
            target: {
              page: 'document',
              projectId: c.projectId,
              documentId: doc.id,
              // Asil dosyasi DOCX / XLSX olan dokumanda dugum acilamaz.
              ...(doc.native ? {} : { nodeId: doc.nodeId }),
            },
          });
        }
      }
      if (mineOrFree && free) sections.changeRequestsToImplement.push(crItem(c));
    } else if (c.status === 'implemented' && manages(c.projectId)) sections.changeRequestsToVerify.push(crItem(c));
  }

  // 6b) 5b: rolume kisitli bir yasam dongusu gecisini bekleyen ogeler (yalniz ozel tanimli projeler).
  sections.workflowTransitionsToDo = await workflowWorkFor(prisma, projects, { scanMax: SCAN_MAX });

  // 6d) Adim 10: kalinti risk kabulu bekleyen ve sahibi oldugum acik tehlikeler.
  {
    const hz = await hazardWorkFor(prisma, projects, userId, { scanMax: SCAN_MAX, permits });
    sections.hazardRisksToAccept = hz.toAccept;
    sections.hazardsOwned = hz.owned;
  }

  // 7) Duzenleme kilitlerim (gecerli).
  const locks = await prisma.editLock.findMany({
    where: { userId, projectId: { in: pids }, expiresAt: { gt: new Date() }, tokenVersion: user.tokenVersion },
    orderBy: { acquiredAt: 'asc' },
    take: 1000,
  });
  sections.myLocks = locks.map((l) => ({
    projectId: l.projectId,
    entityType: l.entityType,
    entityId: l.entityId,
    since: l.acquiredAt,
    expiresAt: l.expiresAt,
  }));

  const access = await pendingProjectAccess(userId, projects, countsOnly ? 0 : limit);
  sections.projectAccessRequests = access.items;
  const counts = Object.fromEntries(SECTIONS.map((s) => [s, sections[s].length]));
  counts.projectAccessRequests = [...access.counts.values()].reduce((sum, n) => sum + n, 0);
  counts.total = SECTIONS.filter((s) => s !== 'myLocks').reduce((n, s) => n + counts[s], 0);
  const byProject = onlyPid ? [] : perProjectCounts(sections, projects, access.counts);
  if (!countsOnly) for (const s of SECTIONS) sections[s] = sections[s].slice(0, limit);
  return { counts, sections, projects, byProject };
}

const limitOf = (q) => {
  if (q.limit === undefined) return 50;
  const n = Number(q.limit);
  if (!Number.isInteger(n) || n < 1 || n > 200)
    throw bad('limit 1 ile 200 arasında bir tam sayı olmalıdır.', 400, 'INVALID_PAGINATION');
  return n;
};

function perProjectCounts(sections, projects, accessCounts) {
  return [...projects.entries()].map(([projectId, p]) => {
    const counts = Object.fromEntries(
      SECTIONS.map((s) => [s, sections[s].filter((x) => x.projectId === projectId).length]),
    );
    counts.projectAccessRequests = accessCounts.get(projectId) ?? 0;
    counts.total = SECTIONS.filter((s) => s !== 'myLocks').reduce((n, s) => n + counts[s], 0);
    return { projectId, name: p.name, roleKey: p.roleKey, counts };
  });
}

export function projectInboxRouter() {
  const r = express.Router({ mergeParams: true });
  r.get(
    '/my-work',
    wrap(async (req, res) => {
      const { counts, sections } = await computeWork(req.auth.userId, {
        onlyPid: req.params.pid,
        limit: limitOf(req.query || {}),
      });
      res.json({ projectId: req.params.pid, counts, ...sections });
    }),
  );
  r.get(
    '/my-work/counts',
    wrap(async (req, res) => {
      const { counts } = await computeWork(req.auth.userId, { onlyPid: req.params.pid, countsOnly: true });
      res.json({ projectId: req.params.pid, counts });
    }),
  );
  return r;
}

export function meInboxRouter() {
  const r = express.Router();
  r.get(
    '/work',
    wrap(async (req, res) => {
      const { counts, sections, byProject } = await computeWork(req.auth.userId, { limit: limitOf(req.query || {}) });
      res.json({ counts, byProject, ...sections });
    }),
  );
  r.get(
    '/work/counts',
    wrap(async (req, res) => {
      const { counts, byProject } = await computeWork(req.auth.userId, { countsOnly: true });
      res.json({ counts, byProject });
    }),
  );
  return r;
}
