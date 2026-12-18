// ============================================================================
//  impact.js — Etki Analizi (Impact Analysis) backend tarafinda.
//  Recursive CTE ile PostgreSQL uzerinde etki agaci (Issue #46).
//  Guvenlik: projectId/reqId UUID formatinda olmali (SQL injection guard).
//  Döngü koruması: Recursive CTE'de depth limit (MAX_DEPTH=50) ile sonsuz
//  döngü engellenir (Issue #46 acceptance criteria: dongude sonsuz donguye
//  girmez).
// ============================================================================
import { Prisma } from '@prisma/client';
import { createPrismaClient } from './db.js';
import { currentClearance } from './access.js';
import { flatten, flattenAll } from './attributes.js';
import { allowedTypes } from './permissions.js';
import { getModel, TREE_LINK_TYPE } from './dataModel.js';

const prisma = createPrismaClient();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_DEPTH = 50;

// Soft-delete (deletedAt) alani eklendiginde TEK noktadan acilir:
//   REQ_ALIVE_SQL   -> Prisma.sql`AND r."deletedAt" IS NULL`   (ham SQL; takma ad `r` = "Requirement")
//   REQ_ALIVE_WHERE -> { deletedAt: null }                      (Prisma where)
//   TEST_ALIVE_WHERE-> { deletedAt: null }
const REQ_ALIVE_SQL = Prisma.sql`AND r."deletedAt" IS NULL`;
const REQ_ALIVE_WHERE = { deletedAt: null };
const TEST_ALIVE_WHERE = { deletedAt: null };

function badRequest(msg) {
  return Object.assign(new Error(msg), { status: 400 });
}

function assertUuid(name, value) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw badRequest(`invalid ${name}: must be UUID`);
  }
}

/**
 * Asagi yon: Satisfies (from=ust -> to=alt) + PBS parentId agaci uzerinden torunlar.
 * UNION (UNION ALL degil) + depth siniri: dongu/paralel yollarda satir sayisi
 * en cok dugum*MAX_DEPTH*2 ile sinirlidir (ustel buyume yok).
 * K13: agac kenari == birincil Satisfies bagi. Ayni (ust, alt) cifti icin
 * parentId kenari YALNIZ eslesen Satisfies bagi yoksa (uzlastirilmamis eski
 * veri) eklenir -> bir kenar iki kez yurunmez/sayilmaz; dugumler zaten
 * req_id bazinda tekillestirilir.
 */
function queryDownstream(projectId, reqId, level, types = null) {
  return prisma.$queryRaw`
    WITH RECURSIVE edges AS (
      SELECT tl."fromId" AS parent_id, tl."toId" AS child_id, 'Satisfies'::text AS via
      FROM "TraceabilityLink" tl
      JOIN "Requirement" r ON r.id = tl."toId"
      WHERE tl."projectId" = ${projectId}::text
        AND tl.type = ${TREE_LINK_TYPE}
        AND tl."clearanceLevel" <= ${level}::int
        AND r."projectId" = ${projectId}::text
        AND r."clearanceLevel" <= ${level}::int
        ${types ? Prisma.sql`AND r.type = ANY(${types}::text[])` : Prisma.empty}
        ${REQ_ALIVE_SQL}
      UNION ALL
      SELECT r."parentId", r.id, 'parent'::text
      FROM "Requirement" r
      WHERE r."projectId" = ${projectId}::text
        AND r."parentId" IS NOT NULL
        AND r."clearanceLevel" <= ${level}::int
        ${types ? Prisma.sql`AND r.type = ANY(${types}::text[])` : Prisma.empty}
        ${REQ_ALIVE_SQL}
        AND NOT EXISTS (
          SELECT 1 FROM "TraceabilityLink" pl
          WHERE pl."projectId" = ${projectId}::text AND pl.type = ${TREE_LINK_TYPE}
            AND pl."fromId" = r."parentId" AND pl."toId" = r.id
            AND pl."clearanceLevel" <= ${level}::int
        )
    ),
    walk AS (
      SELECT e.child_id AS req_id, 1 AS depth, e.via
      FROM edges e
      WHERE e.parent_id = ${reqId}::text
      UNION
      SELECT e.child_id, w.depth + 1, e.via
      FROM edges e
      INNER JOIN walk w ON e.parent_id = w.req_id
      WHERE w.depth < ${MAX_DEPTH}::int
    )
    SELECT req_id, MIN(depth)::int AS depth, (array_agg(via ORDER BY depth, via))[1] AS via
    FROM walk
    WHERE req_id <> ${reqId}::text
    GROUP BY req_id
    ORDER BY MIN(depth), req_id;
  `;
}

/** Yukari yon: yalnizca Satisfies (to=alt -> from=ust). */
function queryUpstream(projectId, reqId, level, types = null) {
  return prisma.$queryRaw`
    WITH RECURSIVE upstream AS (
      SELECT tl."fromId" AS req_id, 1 AS depth
      FROM "TraceabilityLink" tl
      JOIN "Requirement" r ON r.id = tl."fromId"
      WHERE tl."projectId" = ${projectId}::text
        AND tl.type = ${TREE_LINK_TYPE}
        AND tl."clearanceLevel" <= ${level}::int
        AND r."projectId" = ${projectId}::text
        AND r."clearanceLevel" <= ${level}::int
        ${types ? Prisma.sql`AND r.type = ANY(${types}::text[])` : Prisma.empty}
        ${REQ_ALIVE_SQL}
        AND tl."toId" = ${reqId}::text
      UNION
      SELECT tl."fromId", u.depth + 1
      FROM "TraceabilityLink" tl
      INNER JOIN upstream u ON tl."toId" = u.req_id
      JOIN "Requirement" r ON r.id = tl."fromId"
      WHERE tl."projectId" = ${projectId}::text
        AND tl.type = ${TREE_LINK_TYPE}
        AND tl."clearanceLevel" <= ${level}::int
        AND r."projectId" = ${projectId}::text
        AND r."clearanceLevel" <= ${level}::int
        ${types ? Prisma.sql`AND r.type = ANY(${types}::text[])` : Prisma.empty}
        ${REQ_ALIVE_SQL}
        AND u.depth < ${MAX_DEPTH}::int
    )
    SELECT req_id, MIN(depth)::int AS depth
    FROM upstream
    WHERE req_id <> ${reqId}::text
    GROUP BY req_id
    ORDER BY MIN(depth), req_id;
  `;
}

const reqBrief = (r, depth, via) => ({
  id: r.id,
  text_id: r.text_id,
  title: r.title,
  type: r.type,
  status: r.status,
  depth,
  ...(via ? { via } : {}),
});

/**
 * Bir gereksinim icin etki agacini Recursive CTE ile sorgular.
 * @param {string} projectId
 * @param {string} reqId
 * @returns {Promise<object|null>} root/parents/tests/summary (eski) + downstream/upstream (yeni)
 */
export async function getImpactTree(projectId, reqId, reader = null) {
  const reqTypes = reader ? allowedTypes(reader, 'read', 'requirement') : null;
  const testTypes = reader ? allowedTypes(reader, 'read', 'testcase') : null;
  const reqRead = reqTypes ? { type: { in: reqTypes } } : {};
  const testRead = testTypes ? { type: { in: testTypes } } : {};
  const level = currentClearance() ?? 5;
  assertUuid('projectId', projectId);
  assertUuid('reqId', reqId);

  const root = await prisma.requirement.findFirst({
    where: { id: reqId, projectId, ...REQ_ALIVE_WHERE, ...reqRead },
  });
  if (!root) return null;

  const [upRows, downRows] = await Promise.all([
    queryUpstream(projectId, reqId, level, reqTypes),
    queryDownstream(projectId, reqId, level, reqTypes),
  ]);

  const upDepth = new Map(upRows.map((r) => [r.req_id, r.depth]));
  const downMeta = new Map(downRows.map((r) => [r.req_id, r]));
  const related = [...new Set([...upDepth.keys(), ...downMeta.keys()])];
  const relatedReqs =
    related.length > 0
      ? await prisma.requirement.findMany({ where: { projectId, id: { in: related }, ...REQ_ALIVE_WHERE, ...reqRead } })
      : [];
  const byId = new Map(relatedReqs.map((r) => [r.id, r]));

  const parents = upRows.map((r) => byId.get(r.req_id)).filter(Boolean);
  const downReqs = downRows
    .map((r) => (byId.has(r.req_id) ? reqBrief(byId.get(r.req_id), r.depth, r.via) : null))
    .filter(Boolean);
  const upReqs = upRows
    .map((r) => (byId.has(r.req_id) ? reqBrief(byId.get(r.req_id), r.depth, 'Satisfies') : null))
    .filter(Boolean);

  // Verifies testleri: kok + tum torunlar. (Eski `tests` alani yalniz kokunkileri tutar.)
  const scopeIds = [reqId, ...downReqs.map((r) => r.id)];
  const verifyLinks = await prisma.traceabilityLink.findMany({
    where: {
      projectId,
      fromId: { in: scopeIds },
      type: { in: (await getModel(prisma, projectId)).verificationLinkTypes },
    },
    select: { fromId: true, toId: true },
  });
  const testIds = [...new Set(verifyLinks.map((l) => l.toId).filter(Boolean))];
  const allTests =
    testIds.length > 0
      ? await prisma.testCase.findMany({ where: { projectId, id: { in: testIds }, ...TEST_ALIVE_WHERE, ...testRead } })
      : [];
  const testById = new Map(allTests.map((t) => [t.id, t]));
  const textIdOf = new Map([[reqId, root.text_id], ...downReqs.map((r) => [r.id, r.text_id])]);

  const downTests = [];
  const seen = new Set();
  for (const fid of scopeIds) {
    for (const l of verifyLinks) {
      if (l.fromId !== fid) continue;
      const t = testById.get(l.toId);
      const key = `${fid}|${l.toId}`;
      if (!t || seen.has(key)) continue;
      seen.add(key);
      downTests.push({
        id: t.id,
        text_id: t.text_id,
        title: t.title,
        type: t.type,
        status: t.status,
        verifies: textIdOf.get(fid),
      });
    }
  }
  const rootTests = verifyLinks
    .filter((l) => l.fromId === reqId)
    .map((l) => testById.get(l.toId))
    .filter(Boolean);
  const tests = [...new Map(rootTests.map((t) => [t.id, t])).values()];

  return {
    root: flatten(root),
    parents: parents.map((r) => ({
      requirement: flatten(r),
      tests: [],
      documents: r.relatedDocuments || [],
    })),
    tests: flattenAll(tests),
    summary: {
      testCount: tests.length,
      parentCount: parents.length,
      documentCount: (root.relatedDocuments || []).length,
      downstreamRequirementCount: downReqs.length,
      downstreamTestCount: downTests.length,
    },
    downstream: { requirements: downReqs, tests: downTests },
    upstream: { requirements: upReqs },
  };
}

/**
 * Faz 0 (IP-0.3, D-3): bir TEST SENARYOSUNDAN etki. Testin dogruladigi
 * gereksinimler (Verifies: from=gereksinim -> to=test; depth 1, via 'Verifies')
 * ve onlarin Satisfies ust zinciri (depth+1, via 'Satisfies'). Gizlilik:
 * gorunmeyen bag/gereksinim (clearance) sonuca girmez.
 * @returns {Promise<object|null>} root(test)/rootType/verifies/parents/tests/summary/upstream/downstream
 */
export async function getTestImpactTree(projectId, testId, reader = null) {
  const reqTypes = reader ? allowedTypes(reader, 'read', 'requirement') : null;
  const testTypes = reader ? allowedTypes(reader, 'read', 'testcase') : null;
  const reqRead = reqTypes ? { type: { in: reqTypes } } : {};
  const testRead = testTypes ? { type: { in: testTypes } } : {};
  const level = currentClearance() ?? 5;
  assertUuid('projectId', projectId);
  assertUuid('testId', testId);
  const root = await prisma.testCase.findFirst({ where: { id: testId, projectId, ...TEST_ALIVE_WHERE, ...testRead } });
  if (!root) return null;
  const links = await prisma.traceabilityLink.findMany({
    where: { projectId, toId: testId, type: { in: (await getModel(prisma, projectId)).verificationLinkTypes } },
    select: { fromId: true, isSuspect: true, suspectFromSource: true, suspectFromTarget: true },
  });
  const verifiedIds = [...new Set(links.map((l) => l.fromId))];
  const verified = verifiedIds.length
    ? await prisma.requirement.findMany({
        where: { projectId, id: { in: verifiedIds }, ...REQ_ALIVE_WHERE, ...reqRead },
      })
    : [];
  const suspectOf = new Map(links.map((l) => [l.fromId, Boolean(l.isSuspect)]));
  // Her dogrulanan gereksinimin ust zinciri (MIN derinlik; dogrulanan = 1).
  const upDepth = new Map(verified.map((r) => [r.id, { depth: 1, via: 'Verifies' }]));
  for (const r of verified) {
    for (const u of await queryUpstream(projectId, r.id, level, reqTypes)) {
      const d = u.depth + 1;
      const cur = upDepth.get(u.req_id);
      if (!cur || d < cur.depth) upDepth.set(u.req_id, { depth: d, via: 'Satisfies' });
    }
  }
  const upIds = [...upDepth.keys()];
  const upReqsRaw = upIds.length
    ? await prisma.requirement.findMany({ where: { projectId, id: { in: upIds }, ...REQ_ALIVE_WHERE, ...reqRead } })
    : [];
  const byId = new Map(upReqsRaw.map((r) => [r.id, r]));
  const upReqs = upIds
    .filter((id) => byId.has(id))
    .map((id) => ({
      ...reqBrief(byId.get(id), upDepth.get(id).depth, upDepth.get(id).via),
      ...(suspectOf.has(id) ? { suspect: suspectOf.get(id) } : {}),
    }))
    .sort((a, b) => a.depth - b.depth || String(a.text_id).localeCompare(String(b.text_id)));
  const ancestors = upReqs.filter((r) => r.via === 'Satisfies');
  return {
    rootType: 'testcase',
    root: flatten(root),
    verifies: flattenAll(verified),
    parents: ancestors.map((r) => ({ requirement: flatten(byId.get(r.id)), tests: [], documents: [] })),
    tests: [],
    summary: {
      testCount: 0,
      parentCount: ancestors.length,
      verifiedRequirementCount: verified.length,
      upstreamRequirementCount: upReqs.length,
      documentCount: 0,
      downstreamRequirementCount: 0,
      downstreamTestCount: 0,
    },
    downstream: { requirements: [], tests: [] },
    upstream: { requirements: upReqs },
  };
}

// Faz 3 (IP-3.2): genel uctan uca etki motoru (yukari / asagi / yanal, tum bag tipleri).
export { walkGraph, computeImpact } from './impactEngine.js';
