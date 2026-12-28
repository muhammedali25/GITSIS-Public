import express from 'express';
import { Prisma } from '@prisma/client';
import { currentClearance, MAX_DATA_LEVEL, withAccessScope } from './access.js';
import { resolveActorNames } from './actorNames.js';
import { audit, auditValue, bad, prisma, wrap } from './chainCommon.js';
import { getModel } from './dataModel.js';
import { waitingOn } from './documentMilestones.js';
import { DOCUMENT_MANAGER_ROLES, isDocumentCompleted } from './documentRounds.js';
import { APPROVED_STAGES, documentStatusOf } from './documentStatus.js';
import { addDays, localDay, localDayEnd, localDayStart } from './localTime.js';
import { LEVELS, sumForLevel } from './metrics.js';
import { permits } from './permissions.js';
import { PROJECT_LEAD_ROLE, resolveProjectRole } from './projectRoles.js';
import { loadQualityContext } from './qualityRoutes.js';
import { canBeRoot, myDocuments, parentDocuments, PARENT_KINDS } from './requirementParents.js';
import { rosterFor } from './reviewRounds.js';
import { DOC_LIST_MAX } from './specDocuments.js';
import { VERIFIED_STATUS } from './verifiedDefinition.js';

const DAY = 86_400_000;
const MAX_DAYS = 366;
const EARLIEST_DAY = '0001-01-01';
const ACTIVITY_LIMIT = 100;
const LINK_LIMIT = 5000;
const OVERDUE_LIMIT = 20;
const OVERDUE_NAMES = 3;
const EXPORT_FIELDS = {
  'report-pdf': 'Proje raporu yazdırılmak üzere hazırlandı.',
  'overview-png': 'Ayrıntılı analiz PNG olarak aktarıldı.',
  'overview-svg': 'Ayrıntılı analiz SVG olarak aktarıldı.',
};
const isSnapshotCount = (count) => Number.isSafeInteger(count) && count >= 0;
/** Dokümanın kendisini ya da adımını değiştiren olaylar. Ziyaret özeti de aynı listeyi okur. */
export const DOCUMENT_ACTIVITY_ACTIONS = [
  'DOCUMENT_CREATE',
  'DOCUMENT_UPDATE',
  'DOCUMENT_APPROVAL_REQUEST',
  'DOCUMENT_APPROVAL_RESUBMIT',
  'DOCUMENT_APPROVAL_WITHDRAW',
  'DOCUMENT_APPROVAL_COMPLETE',
  // Yalnız adım değiştiren süreç olayları. Yorum, görüş ve katılımcı olayları özet listesine girmez.
  'DOCUMENT_REVIEW_REVIEW',
  'DOCUMENT_REVIEW_CONTROL',
  'DOCUMENT_REVIEW_SUBMIT',
  'DOCUMENT_REVIEW_RETURN',
  'DOCUMENT_REVIEW_APPROVE',
  'DOCUMENT_REVIEW_PUBLISH',
  'DOCUMENT_REVIEW_REVISE',
];
const OVERVIEW_STATUS = { draft: 'draft', in_review: 'inReview', approved: 'completed', obsolete: 'obsolete' };
// Gün metni takvim günüdür, UTC yalnız doğrulama ve gün sayısı içindir.
const midnight = (day) => new Date(`${day}T00:00:00.000Z`);
const utcDay = (date) => date.toISOString().slice(0, 10);
const daysBefore = (day, n) => {
  const before = addDays(day, -n);
  return before < EARLIEST_DAY ? EARLIEST_DAY : before;
};

function parseDay(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = midnight(value);
    if (Number.isFinite(date.getTime()) && date.getUTCFullYear() > 0 && utcDay(date) === value) return value;
  }
  throw bad('Tarih YYYY-MM-DD biçiminde ve geçerli bir gün olmalıdır.', 400, 'INVALID_FIELD');
}

function overviewQuery(query, now) {
  const scope = query.scope === undefined ? 'project' : query.scope;
  if (scope !== 'project' && scope !== 'mine') throw bad('scope project veya mine olmalıdır.', 400, 'INVALID_FIELD');
  const to = query.to === undefined ? localDay(now) : parseDay(query.to);
  const from = query.from === undefined ? daysBefore(to, 29) : parseDay(query.from);
  const days = (midnight(to) - midnight(from)) / DAY + 1;
  if (days < 1 || days > MAX_DAYS)
    throw bad('Tarih aralığı sıralı ve en fazla 366 gün olmalıdır.', 400, 'INVALID_FIELD');
  return {
    scope,
    from,
    to,
    start: localDayStart(from),
    end: localDayEnd(to),
    previousFrom: daysBefore(from, days),
  };
}

/**
 * Son tarihin takvim günü. Saati seçilmiş son tarih Türkiye gününe yazılır. Yalnız gün girilmişse
 * (approvalDeadlines.js, 23:59:59Z) girilen gün kalır, çevrilirse ertesi güne kayardı.
 */
function dueDay(dueAt) {
  const iso = dueAt.toISOString();
  return /T23:59:59\.\d{3}Z$/.test(iso) ? iso.slice(0, 10) : localDay(dueAt);
}

function dueInRange(dueAt, range) {
  if (!dueAt) return false;
  const day = dueDay(dueAt);
  return day >= range.from && day <= range.to;
}

async function projectIdentity(db, pid) {
  const [project, lead] = await Promise.all([
    db.project.findUnique({ where: { id: pid }, select: { id: true, name: true, description: true } }),
    db.projectMember.findFirst({
      where: {
        projectId: pid,
        user: { isActive: true, OR: [{ roleKey: null }, { roleKey: { not: 'admin' } }] },
        OR: [{ roleKey: PROJECT_LEAD_ROLE }, { roleKey: null, user: { roleKey: PROJECT_LEAD_ROLE } }],
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: { user: { select: { name: true } } },
    }),
  ]);
  if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  return { ...project, ownerName: lead?.user.name ?? null };
}

function loadDocuments(db, pid, actor, scope) {
  return db.document.findMany({
    where: scope === 'mine' ? myDocuments(pid, actor) : { projectId: pid },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: DOC_LIST_MAX + 1,
    select: {
      id: true,
      title: true,
      code: true,
      ownerId: true,
      componentId: true,
      status: true,
      approvalCompletedAt: true,
      clearanceLevel: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

async function documentProducts(db, pid, docs, scope) {
  const ids = docs.map((doc) => doc.id);
  const primary = docs.map((doc) => doc.componentId).filter(Boolean);
  const joins = { projectId: pid, documentId: { in: ids } };
  const components = await db.component.findMany({
    where: {
      projectId: pid,
      ...(scope === 'mine' ? { OR: [{ id: { in: primary } }, { documentLinks: { some: joins } }] } : {}),
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, clearanceLevel: true },
    take: DOC_LIST_MAX + 1,
  });
  const shown = components.slice(0, DOC_LIST_MAX);
  const products = new Map(shown.map(({ id, name }) => [id, { id, name, documentIds: new Set() }]));
  const links = await db.componentDocument.findMany({
    where: { ...joins, componentId: { in: [...products.keys()] } },
    select: { componentId: true, documentId: true },
    orderBy: [{ componentId: 'asc' }, { documentId: 'asc' }],
    take: LINK_LIMIT + 1,
  });
  const byDoc = new Map(ids.map((id) => [id, new Set()]));
  for (const { componentId, documentId } of [
    ...links.slice(0, LINK_LIMIT),
    ...docs.map((doc) => ({ componentId: doc.componentId, documentId: doc.id })),
  ]) {
    const product = products.get(componentId);
    if (!product) continue;
    product.documentIds.add(documentId);
    byDoc.get(documentId).add(componentId);
  }
  return {
    products: [...products.values()].map((p) => ({ ...p, documentIds: [...p.documentIds] })),
    byDoc,
    level: Math.max(1, ...shown.map((c) => c.clearanceLevel)),
    truncated: components.length > DOC_LIST_MAX || links.length > LINK_LIMIT,
  };
}

// Yalnız kimin adımı olduğunu hesaplayan alanlar okunur. Gönderilen kopya, yorum ve geçmiş okunmaz.
function documentFlows(db, pid, ids) {
  return db.$queryRaw`
    SELECT "documentId", stage, "clearanceLevel", "deadlineAt", "reviewerIds", "controllerIds", "approverId",
      "publisherId",
      CASE WHEN "localReview" IS NOT NULL THEN jsonb_build_object(
        'done', "localReview"->'done', 'reviewedHash', "localReview"->'reviewedHash',
        'sharedHash', "localReview"->'sharedHash', 'returned', "localReview" ? 'returned')
      END AS "localReview"
    FROM "QdmsProcess" WHERE "projectId" = ${pid} AND "documentId" = ANY(${ids}::text[])`;
}

// Sürecin kişilerini, sayılarını ve son tarihini yalnız dokümanın sahibi, süreçte görevi olanlar
// ve doküman yönetici rolleri görür. Süreci yükseltilmiş dokümanda okuyanın sınırı da yetmelidir.
function mayReadProcess(doc, flow, round, { actor, manager, level }) {
  if ((flow?.clearanceLevel ?? 1) > level) return false;
  if (manager || doc.ownerId === actor) return true;
  const people = flow ? [...flow.reviewerIds, ...flow.controllerIds, flow.approverId, flow.publisherId] : [];
  return people.includes(actor) || Boolean(round?.approverIds.includes(actor));
}

/** Süreç olaylarını yapanın adını okuyabileceği dokümanlar. */
export async function processReadable(db, pid, docs, authority) {
  const ids = docs.map((doc) => doc.id);
  if (!ids.length) return new Set();
  const [flows, rounds] = await Promise.all([
    documentFlows(db, pid, ids),
    db.documentApprovalRound.findMany({
      where: { projectId: pid, documentId: { in: ids } },
      orderBy: [{ documentId: 'asc' }, { no: 'desc' }],
      distinct: ['documentId'],
      select: { documentId: true, approverIds: true },
    }),
  ]);
  const flowOf = new Map(flows.map((flow) => [flow.documentId, flow]));
  const roundOf = new Map(rounds.map((round) => [round.documentId, round]));
  return new Set(
    docs.filter((doc) => mayReadProcess(doc, flowOf.get(doc.id), roundOf.get(doc.id), authority)).map((doc) => doc.id),
  );
}

/** Olayı yapanın adı. Süreç olayında (gönderme, gözden geçirme, onay) yalnız süreci okuyabilene verilir. */
export function activityActor(names, row, readable) {
  if (/^DOCUMENT_(REVIEW|APPROVAL)_/.test(row.action) && !readable.has(row.entityId)) return null;
  const person = names.get(row.actor);
  return person ? person.name || person.username : null;
}

// Adım adım ilerleme. Kişi adı ve kimliği bu satıra girmez, geciken işteki adlar `overdue` içindedir.
function flowApproval(doc, flow, authority) {
  if (flow.stage === 'draft' || !mayReadProcess(doc, flow, null, authority)) return null;
  const row = { documentId: doc.id, title: doc.title, stage: flow.stage };
  if (['review', 'control'].includes(flow.stage)) {
    const total = rosterFor(flow).length;
    // Geri çevrilen turda da sayı, güncel metne verilmiş yanıtlardır.
    const next = waitingOn(
      flow.localReview ? { ...flow, localReview: { ...flow.localReview, returned: false } } : flow,
    );
    const decided = next && total - (next.on === 'participants' ? next.ids.length : 0);
    return { ...row, decided, total, status: 'open' };
  }
  const done = APPROVED_STAGES.includes(flow.stage);
  return { ...row, decided: done ? 1 : 0, total: 1, status: done ? 'completed' : 'open' };
}

async function documentRounds(db, pid, docs, authority, range, asOf) {
  const ids = docs.map((doc) => doc.id);
  if (!ids.length)
    return {
      roundOf: new Map(),
      processOf: new Map(),
      dueAtOf: new Map(),
      approvals: [],
      deadlines: [],
      overdue: [],
      level: 1,
    };
  const processOf = new Map((await documentFlows(db, pid, ids)).map((flow) => [flow.documentId, flow]));
  const classic = docs.filter((doc) => !processOf.has(doc.id));
  const active = classic.filter((doc) => !isDocumentCompleted(doc)).map((doc) => doc.id);
  const completed = classic.filter(isDocumentCompleted).map((doc) => doc.id);
  const [rounds, dueDates] = await Promise.all([
    db.$queryRaw`
      SELECT DISTINCT ON (r."documentId") r.id, r."documentId", r.status, r."approverIds", r."dueAt"
      FROM "DocumentApprovalRound" r
      WHERE r."projectId" = ${pid}
        AND ((r.status = 'open' AND r."documentId" = ANY(${active}::text[]))
          OR (r.status = 'completed' AND r."documentId" = ANY(${completed}::text[])))
      ORDER BY r."documentId", r.no DESC`,
    db.approvalDeadline.findMany({
      where: { projectId: pid, scope: 'document', targetId: { in: active } },
      select: { id: true, targetId: true, dueAt: true },
    }),
  ]);
  const roundOf = new Map(rounds.map((r) => [r.documentId, r]));
  const dueOf = new Map(dueDates.map((d) => [d.targetId, d]));
  const detailed = classic.filter((doc) => {
    const round = roundOf.get(doc.id);
    return (
      round && (authority.manager || doc.ownerId === authority.actor || round.approverIds.includes(authority.actor))
    );
  });
  const roundIds = detailed.map((doc) => roundOf.get(doc.id).id);
  const decisions = roundIds.length
    ? await db.$queryRaw`
        SELECT d."roundId", count(*)::int AS decided
        FROM "DocumentApprovalDecision" d
        JOIN "DocumentApprovalRound" r ON r.id = d."roundId" AND r."projectId" = d."projectId"
          AND r."documentId" = d."documentId"
        WHERE d."projectId" = ${pid} AND d."roundId" = ANY(${roundIds}::text[])
          AND d."userId" = ANY(r."approverIds") AND d.decision = 'approve' AND d."invalidatedAt" IS NULL
        GROUP BY d."roundId"`
    : [];
  const decidedOf = new Map(decisions.map((d) => [d.roundId, d.decided]));
  const approvals = [];
  const deadlines = [];
  const late = [];
  const dueAtOf = new Map();
  let level = 1;
  for (const doc of detailed) {
    const r = roundOf.get(doc.id);
    approvals.push({
      documentId: doc.id,
      title: doc.title,
      decided: decidedOf.get(r.id) ?? 0,
      total: r.approverIds.length,
      status: r.status,
    });
    if (r.status !== 'open') continue;
    const deadline = dueOf.get(doc.id);
    const dueAt = deadline?.dueAt ?? r.dueAt;
    dueAtOf.set(doc.id, dueAt);
    if (dueInRange(dueAt, range))
      deadlines.push({ id: deadline?.id ?? r.id, documentId: doc.id, title: doc.title, dueAt });
  }
  for (const doc of docs) {
    const flow = processOf.get(doc.id);
    const approval = flow && flowApproval(doc, flow, authority);
    if (!approval) continue;
    approvals.push(approval);
    level = Math.max(level, flow.clearanceLevel ?? 1);
    const dueAt = ['review', 'control'].includes(flow.stage) ? flow.deadlineAt : null;
    dueAtOf.set(doc.id, dueAt);
    const next = waitingOn(flow, asOf);
    if (next?.overdue) late.push({ doc, stage: flow.stage, dueAt, ids: next.ids });
    if (dueInRange(dueAt, range)) deadlines.push({ id: doc.id, documentId: doc.id, title: doc.title, dueAt });
  }
  late.sort((a, b) => a.dueAt - b.dueAt || a.doc.id.localeCompare(b.doc.id));
  late.splice(OVERDUE_LIMIT);
  const names = await resolveActorNames(
    db,
    late.flatMap(({ ids: waiting }) => waiting.slice(0, OVERDUE_NAMES)),
  );
  return {
    roundOf,
    processOf,
    dueAtOf,
    level,
    approvals,
    overdue: late.map(({ doc, stage, dueAt, ids: waiting }) => ({
      documentId: doc.id,
      code: doc.code,
      title: doc.title,
      stage,
      dueAt,
      waiting: waiting.length,
      names: waiting
        .slice(0, OVERDUE_NAMES)
        .map((id) => names.get(id))
        .filter(Boolean)
        .map((person) => person.name || person.username),
    })),
    deadlines: deadlines.sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id)),
  };
}

async function documentActivity(db, pid, docs, range, readable) {
  const titles = new Map(docs.map((doc) => [doc.id, doc.title]));
  if (!titles.size) return { rows: [], level: 1, truncated: false };
  const rows = await db.auditLog.findMany({
    where: {
      projectId: pid,
      entityType: 'spec-document',
      entityId: { in: [...titles.keys()] },
      action: { in: DOCUMENT_ACTIVITY_ACTIONS },
      createdAt: { gte: range.start, lt: range.end },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: ACTIVITY_LIMIT + 1,
    select: { id: true, createdAt: true, action: true, entityId: true, actor: true, clearanceLevel: true },
  });
  const shown = rows.slice(0, ACTIVITY_LIMIT);
  const names = await resolveActorNames(
    db,
    shown.map((row) => row.actor),
  );
  // Round audit messages can contain names, notes and counts of higher-classification items.
  return {
    rows: shown.map((row) => ({
      id: row.id,
      timestamp: row.createdAt,
      action: row.action,
      documentId: row.entityId,
      message: titles.get(row.entityId),
      actorName: activityActor(names, row, readable),
    })),
    level: Math.max(1, ...shown.map((row) => row.clearanceLevel)),
    truncated: rows.length > ACTIVITY_LIMIT,
  };
}

async function historyFor(db, pid, range, completeAccess) {
  if (range.scope === 'mine' || !completeAccess) return { series: [], prior: null };
  // Like /metrics/trend, use the project snapshot and its per-clearance buckets.
  // This projection never emits publication-dependent metrics such as openChangeRequests.
  const snapshots = await db.$queryRaw`
    SELECT day, metrics->'coverage' AS coverage, metrics->'byLevel' AS "byLevel"
    FROM "MetricSnapshot"
    WHERE "projectId" = ${pid} AND "scopeKey" = 'project' AND "documentId" IS NULL
      AND day BETWEEN ${range.previousFrom} AND ${range.to}
      AND (metrics->>'backfilled') IS DISTINCT FROM 'true'
      AND jsonb_typeof(metrics->'byLevel') = 'object'
    ORDER BY day`;
  const points = snapshots.flatMap((s) => {
    const fields = ['requirements', 'verified', 'tests'];
    const hasCoverage = Boolean(s.coverage);
    if (hasCoverage) fields.push('upstreamCovered', 'upstreamExpected');
    const buckets = Object.entries(s.byLevel);
    if (
      !buckets.length ||
      buckets.some(
        ([level, bucket]) => !LEVELS.includes(level) || fields.some((key) => !isSnapshotCount(bucket?.[key])),
      )
    )
      return [];
    const totals = sumForLevel(s, 5);
    if (fields.some((key) => !isSnapshotCount(totals[key]))) return [];
    const { requirements, verified, tests, upstreamCovered, upstreamExpected } = totals;
    return [
      {
        day: s.day,
        requirements,
        verified,
        tests,
        covered: hasCoverage ? upstreamCovered : null,
        coverageExpected: hasCoverage ? upstreamExpected : null,
      },
    ];
  });
  return {
    series: points.filter((p) => p.day >= range.from),
    prior: points.findLast((p) => p.day < range.from) ?? null,
  };
}

async function itemAndDocumentStats(db, ctx, docs, qualityHash) {
  const { pid, level, range, reqTypes, testTypes, coverageTypes, treeLinkType, completeAccess } = ctx;
  const ids = docs.map((doc) => doc.id);
  const projectScope = range.scope === 'project';
  // Kartların kırpılmış bağlantı listesi kişisel kapsam dışındaki görünür üstleri içermez.
  const visible = { projectId: pid, clearanceLevel: { lte: level } };
  const edges =
    ids.length && coverageTypes.length
      ? await db.documentLink.findMany({
          where: {
            projectId: pid,
            kind: { in: PARENT_KINDS },
            fromDocument: visible,
            toDocument: visible,
            OR: [{ fromDocumentId: { in: ids } }, { toDocumentId: { in: ids } }],
          },
          select: { fromDocumentId: true, toDocumentId: true, kind: true },
        })
      : [];
  const pairs = [...parentDocuments(edges)].flatMap(([child, parents]) =>
    [...parents].map((parent) => [child, parent]),
  );
  const [row] = await db.$queryRaw`
    WITH rq AS MATERIALIZED (
      SELECT r.id, r.type, r."parentId", r.status, r.version, r."updatedAt", r."clearanceLevel"
      FROM "Requirement" r WHERE r."projectId" = ${pid} AND r."deletedAt" IS NULL
        AND r."clearanceLevel" <= ${level} AND r.type = ANY(${reqTypes}::text[])
    ), tc AS MATERIALIZED (
      SELECT t.id, t.version, t."updatedAt", t."clearanceLevel"
      FROM "TestCase" t WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL
        AND t."clearanceLevel" <= ${level} AND t.type = ANY(${testTypes}::text[])
    ), nodes AS MATERIALIZED (
      SELECT n.id, n."documentId", n.kind, COALESCE(rq.id, tc.id) AS "itemId",
        COALESCE(rq.version, tc.version) AS "itemVersion",
        CASE WHEN rq.id IS NOT NULL THEN 'requirement' WHEN tc.id IS NOT NULL THEN 'testcase' END AS "itemType",
        GREATEST(n."updatedAt", rq."updatedAt", tc."updatedAt") AS "updatedAt",
        GREATEST(n."clearanceLevel", rq."clearanceLevel", tc."clearanceLevel") AS "clearanceLevel"
      FROM "DocumentNode" n
      LEFT JOIN rq ON rq.id = n."requirementId"
      LEFT JOIN tc ON tc.id = n."testCaseId"
      WHERE n."projectId" = ${pid} AND n."documentId" = ANY(${ids}::text[]) AND n."clearanceLevel" <= ${level}
        AND (n."requirementId" IS NULL OR rq.id IS NOT NULL)
        AND (n."testCaseId" IS NULL OR tc.id IS NOT NULL)
    ), req_scope AS MATERIALIZED (
      SELECT r.* FROM rq r
      WHERE ${projectScope} OR EXISTS (SELECT FROM nodes n WHERE n."itemId" = r.id AND n."itemType" = 'requirement')
    ), test_scope AS MATERIALIZED (
      SELECT t.id, t."clearanceLevel" FROM tc t
      WHERE ${projectScope} OR EXISTS (SELECT FROM nodes n WHERE n."itemId" = t.id AND n."itemType" = 'testcase')
    ), ends AS MATERIALIZED (
      SELECT id FROM req_scope UNION ALL SELECT id FROM test_scope
      UNION ALL SELECT g.id FROM "GlossaryTerm" g WHERE ${projectScope} AND g."projectId" = ${pid} AND g."deletedAt" IS NULL
    ), suspects AS MATERIALIZED (
      SELECT l.id, l."fromId", l."toId", l."clearanceLevel"
      FROM "TraceabilityLink" l JOIN ends f ON f.id = l."fromId" JOIN ends t ON t.id = l."toId"
      WHERE l."projectId" = ${pid} AND l."clearanceLevel" <= ${level} AND l."isSuspect"
    ), expected AS (
      SELECT r.id, r."parentId" FROM req_scope r WHERE r.type = ANY(${coverageTypes}::text[])
    ), parent_docs AS MATERIALIZED (
      SELECT * FROM unnest(${pairs.map(([child]) => child)}::text[], ${pairs.map(([, parent]) => parent)}::text[]) AS p(child, parent)
    ), missing_parents AS (
      SELECT e.id FROM expected e JOIN nodes n ON n."itemId" = e.id AND n.kind = 'requirement'
      WHERE EXISTS (SELECT FROM parent_docs d WHERE d.child = n."documentId")
        AND NOT EXISTS (
          SELECT FROM "TraceabilityLink" l JOIN rq p ON p.id = l."fromId"
          JOIN "DocumentNode" pn ON pn."requirementId" = p.id AND pn.kind = 'requirement'
          JOIN parent_docs d ON d.child = n."documentId" AND d.parent = pn."documentId"
          WHERE l."projectId" = ${pid} AND l."toId" = e.id AND l.type = ${treeLinkType}
            AND l."clearanceLevel" <= ${level} AND pn."projectId" = ${pid} AND pn."clearanceLevel" <= ${level}
        )
    ), coverage_parents AS (
      SELECT e.id FROM expected e JOIN req_scope p ON p.id = e."parentId"
      UNION
      SELECT e.id FROM expected e JOIN "TraceabilityLink" l ON l."toId" = e.id
      JOIN req_scope p ON p.id = l."fromId"
      WHERE l."projectId" = ${pid} AND l.type = ${treeLinkType} AND l."clearanceLevel" <= ${level}
    ), coverage AS MATERIALIZED (
      SELECT e.id, cp.id IS NOT NULL AS covered FROM expected e LEFT JOIN coverage_parents cp ON cp.id = e.id
    ), links AS MATERIALIZED (
      SELECT l."fromDocumentId", l."toDocumentId" FROM "DocumentLink" l
      WHERE l."projectId" = ${pid} AND l."fromDocumentId" = ANY(${ids}::text[]) AND l."toDocumentId" = ANY(${ids}::text[])
    ), document_suspects AS (
      SELECT n."documentId", count(DISTINCT s.id)::int AS n
      FROM nodes n JOIN (
        SELECT id, "fromId" AS "itemId" FROM suspects UNION ALL SELECT id, "toId" FROM suspects
      ) s ON s."itemId" = n."itemId"
      GROUP BY n."documentId"
    ), pending AS (
      SELECT p."documentId", count(*)::int AS n
      FROM "DocumentPendingChange" p JOIN nodes n ON n.id = p."nodeId" AND n."documentId" = p."documentId"
      WHERE p."projectId" = ${pid} AND p.status = 'pending'
      GROUP BY p."documentId"
    ), fresh AS MATERIALIZED (
      SELECT n."documentId", n."itemId", n."itemType", n."itemVersion", q.id IS NOT NULL AS analyzed
      FROM nodes n LEFT JOIN "QualityResult" q ON q."projectId" = ${pid} AND q."entityId" = n."itemId"
        AND q."entityType" = n."itemType" AND q."itemVersion" = n."itemVersion" AND q."settingsHash" = ${qualityHash}
        AND q."clearanceLevel" <= ${level}
      WHERE ${qualityHash !== null} AND n."itemId" IS NOT NULL
    ), quality AS (
      SELECT fr."documentId", count(f.id)::int AS n
      FROM fresh fr
      LEFT JOIN "QualityFinding" f ON f."projectId" = ${pid} AND f."entityId" = fr."itemId"
        AND f."entityType" = fr."itemType" AND f."itemVersion" = fr."itemVersion" AND f."clearanceLevel" <= ${level}
        AND NOT EXISTS (
          SELECT FROM "QualityWaiver" w WHERE w."projectId" = f."projectId" AND w."entityId" = f."entityId"
            AND w."entityType" = f."entityType" AND w."spanKey" = f."spanKey" AND w."clearanceLevel" <= ${level}
        )
      GROUP BY fr."documentId" HAVING bool_and(fr.analyzed)
    )
    SELECT GREATEST((SELECT max("clearanceLevel") FROM req_scope), (SELECT max("clearanceLevel") FROM test_scope),
        (SELECT max("clearanceLevel") FROM nodes), (SELECT max("clearanceLevel") FROM suspects))::int AS "itemLevel",
      (SELECT count(*)::int FROM req_scope) AS requirements,
      (SELECT count(*)::int FROM test_scope) AS tests,
      CASE WHEN ${completeAccess} THEN (SELECT count(*)::int FROM req_scope WHERE status = ${VERIFIED_STATUS}) END AS verified,
      (SELECT count(*)::int FROM coverage) AS "coverageExpected",
      (SELECT count(*)::int FROM coverage WHERE covered) AS covered,
      (SELECT count(DISTINCT id)::int FROM missing_parents) AS "noParent",
      (SELECT jsonb_object_agg("documentId", jsonb_build_object('coverageExpected', expected, 'coverageCovered', covered))
       FROM (
         SELECT n."documentId", count(*)::int AS expected, count(*) FILTER (WHERE c.covered)::int AS covered
         FROM nodes n JOIN coverage c ON c.id = n."itemId" AND n."itemType" = 'requirement'
         GROUP BY n."documentId"
       ) by_doc) AS "docCoverage",
      (SELECT count(*)::int FROM suspects) AS "suspectLinks",
      ARRAY(SELECT "fromDocumentId" FROM links UNION SELECT "toDocumentId" FROM links) AS "linkedDocuments",
      (SELECT jsonb_object_agg("documentId", n) FROM pending) AS pending,
      (SELECT jsonb_object_agg("documentId", n) FROM quality) AS quality,
      (SELECT jsonb_object_agg("documentId", n) FROM document_suspects) AS "suspectByDoc",
      (SELECT jsonb_object_agg("documentId", "updatedAt" AT TIME ZONE 'UTC') FROM (
        SELECT "documentId", MAX("updatedAt") AS "updatedAt" FROM nodes GROUP BY "documentId"
      ) updates) AS "nodeUpdates"`;
  return row;
}

async function buildOverview(db, role, actor, pid, level, range, asOf) {
  const model = await getModel(db, pid);
  const types = (kind, entity) =>
    model.typesOf(kind).filter((type) => permits(role.permissions, 'read', model.componentKeyOf(entity, type)));
  const reqTypes = types('requirement', 'requirement');
  const testTypes = types('test', 'testcase');
  const completeAccess =
    level === MAX_DATA_LEVEL &&
    reqTypes.length === model.typesOf('requirement').length &&
    testTypes.length === model.typesOf('test').length;
  const context = {
    pid,
    level,
    range,
    reqTypes,
    testTypes,
    completeAccess,
    coverageTypes: reqTypes.filter((type) => !canBeRoot(model, type)),
    treeLinkType: model.treeLinkType,
  };
  const [project, found, history] = await Promise.all([
    projectIdentity(db, pid),
    loadDocuments(db, pid, actor, range.scope),
    historyFor(db, pid, range, completeAccess),
  ]);
  const docs = found.slice(0, DOC_LIST_MAX);
  const truncated = found.length > DOC_LIST_MAX;
  const ownerIds = [...new Set(docs.map((doc) => doc.ownerId).filter(Boolean))];
  const manager = DOCUMENT_MANAGER_ROLES.includes(role.roleKey);
  const qualityHash = completeAccess && docs.length ? (await loadQualityContext(db, pid)).hash : null;
  const docIds = docs.map((d) => d.id);
  const authority = { actor, manager, level };
  const [productView, rounds, activity, stats, owners, links] = await Promise.all([
    documentProducts(db, pid, docs, range.scope),
    documentRounds(db, pid, docs, authority, range, asOf),
    processReadable(db, pid, docs, authority).then((readable) => documentActivity(db, pid, docs, range, readable)),
    itemAndDocumentStats(db, context, docs, qualityHash),
    db.user.findMany({
      where: { id: { in: ownerIds } },
      select: { id: true, name: true },
    }),
    db.documentLink.findMany({
      where: { projectId: pid, fromDocumentId: { in: docIds }, toDocumentId: { in: docIds } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: LINK_LIMIT + 1,
      select: { id: true, fromDocumentId: true, toDocumentId: true, kind: true, customName: true, createdAt: true },
    }),
  ]);
  const names = new Map(owners.map((u) => [u.id, u.name]));
  const linked = new Set(stats.linkedDocuments);
  const documents = docs.map((d) => {
    const nodeUpdate = stats.nodeUpdates?.[d.id];
    const latest = nodeUpdate ? new Date(nodeUpdate) : null;
    const coverage = stats.docCoverage?.[d.id];
    return {
      id: d.id,
      title: d.title,
      code: d.code,
      ownerId: names.has(d.ownerId) ? d.ownerId : null,
      ownerName: names.get(d.ownerId) ?? null,
      status:
        rounds.roundOf.get(d.id)?.status === 'open'
          ? 'inReview'
          : (OVERVIEW_STATUS[documentStatusOf(d, rounds.processOf.get(d.id))] ?? 'draft'),
      dueAt: rounds.dueAtOf.get(d.id) ?? null,
      pendingChanges: stats.pending?.[d.id] ?? 0,
      qualityIssues: stats.quality?.[d.id] ?? null,
      componentIds: [...productView.byDoc.get(d.id)],
      createdAt: d.createdAt,
      updatedAt: latest > d.updatedAt ? latest : d.updatedAt,
      coverageExpected:
        !reqTypes.length || (truncated && range.scope === 'mine') ? null : (coverage?.coverageExpected ?? 0),
      coverageCovered:
        !reqTypes.length || (truncated && range.scope === 'mine') ? null : (coverage?.coverageCovered ?? 0),
      suspectLinks: truncated && range.scope === 'mine' ? null : (stats.suspectByDoc?.[d.id] ?? 0),
      orphan: linked.has(d.id) ? false : truncated ? null : true,
    };
  });
  const { requirements, tests, verified, coverageExpected, covered, suspectLinks } = stats;
  const counts = {
    documents: truncated ? null : documents.length,
    draft: truncated ? null : documents.filter((d) => d.status === 'draft').length,
    inReview: truncated ? null : documents.filter((d) => d.status === 'inReview').length,
    completed: truncated ? null : documents.filter((d) => d.status === 'completed').length,
    obsolete: truncated ? null : documents.filter((d) => d.status === 'obsolete').length,
    pendingChanges: truncated ? null : documents.reduce((n, d) => n + d.pendingChanges, 0),
    orphans: truncated ? null : documents.filter((d) => d.orphan).length,
    noParent: truncated || !reqTypes.length ? null : stats.noParent,
    ...(truncated && range.scope === 'mine'
      ? { requirements: null, tests: null, verified: null, coverageExpected: null, covered: null, suspectLinks: null }
      : {
          requirements: reqTypes.length ? requirements : null,
          tests: testTypes.length ? tests : null,
          verified,
          coverageExpected: reqTypes.length ? coverageExpected : null,
          covered: reqTypes.length ? covered : null,
          suspectLinks,
        }),
  };
  return {
    asOf,
    project,
    // Yanıta giren kayıtların en yüksek derecesi. Rapor ve resim bu işaretle çıkar.
    marking: Math.max(
      1,
      ...docs.map((d) => d.clearanceLevel),
      productView.level,
      rounds.level,
      activity.level,
      stats.itemLevel ?? 1,
    ),
    scope: range.scope,
    range: { from: range.from, to: range.to },
    counts,
    ...history,
    targets: { coverage: null, verified: null },
    documents,
    products: productView.products,
    links: links.slice(0, LINK_LIMIT),
    approvals: rounds.approvals,
    deadlines: rounds.deadlines,
    overdue: rounds.overdue,
    activity: activity.rows,
    availability: {
      history: history.series.length > 0 || history.prior !== null,
      quality: documents.some((d) => d.qualityIssues !== null),
      aggregates: !truncated,
      truncated: truncated || productView.truncated || links.length > LINK_LIMIT || activity.truncated,
    },
  };
}

async function readOverview(req, exportField) {
  const asOf = new Date();
  const range = overviewQuery(req.query, asOf);
  const pid = req.params.pid;
  const actor = req.auth.userId;
  return prisma.$transaction(
    async (db) => {
      const role = await resolveProjectRole(db, pid, actor);
      if (!role?.user?.isActive || role.user.roleKey === 'admin')
        throw bad('Bu projeye erişim yetkiniz yok.', 403, 'PROJECT_ACCESS_DENIED');
      if (!permits(role.permissions, 'read')) throw bad('Bu projeyi okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const level = Math.min(currentClearance() ?? 1, req.auth.clearanceLevel ?? MAX_DATA_LEVEL);
      return withAccessScope(
        level,
        async () => {
          const result = await buildOverview(db, role, actor, pid, level, range, asOf);
          // Kayıt çıktının derecesiyle yazılır. Yazılamazsa yanıt dönmez, çıktı da üretilmez.
          if (exportField)
            await withAccessScope(result.marking, async () => {
              await audit(db, pid, {
                action: 'EXPORT',
                entityType: 'project',
                entityId: pid,
                actor,
                field: exportField,
                clearanceLevel: result.marking,
                newValue: auditValue({ scope: range.scope, from: range.from, to: range.to, marking: result.marking }),
                message: EXPORT_FIELDS[exportField],
              });
            });
          return result;
        },
        actor,
      );
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20_000 },
  );
}

export function overviewRouter() {
  const router = express.Router({ mergeParams: true });
  router.get(
    '/overview',
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.json(await readOverview(req));
    }),
  );
  // Tarayıcıda üretilen çıktıdan önce çağrılır: rapor ve resim bu yanıtın verisi ve derecesiyle çıkar.
  router.get(
    '/overview/export',
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const { field } = req.query;
      if (typeof field !== 'string' || !Object.hasOwn(EXPORT_FIELDS, field))
        throw bad('field report-pdf, overview-png veya overview-svg olmalıdır.', 400, 'INVALID_FIELD');
      res.json(await readOverview(req, field));
    }),
  );
  return router;
}
