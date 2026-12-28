// Only an authorized projection reaches the Word writers. Bind the projection to
// the approval and retain just its access keys alongside the immutable file.
import { Prisma } from '@prisma/client';
import { allowedTypes } from './permissions.js';
import { validPeriod, extensions, interfaceFormats } from './tdkExtensions.js';
import { readDeletedRequirements } from './tdk28.js';
import { versionNumber } from './documentVersion.js';
import { UNAVAILABLE_LABEL } from './richText.js';
import { tadHtml, tadVisibleText } from './tadRich.js';

export const wantsData = (mode, cover) =>
  Object.hasOwn(extensions, mode) || (cover.numbering?.mode === 'tdk28' && ['tdk04', 'tdk15'].includes(mode));
const error = (message) => Object.assign(new Error(message), { status: 422, code: 'TDK_SOURCE' });
const iso = (date) => (date ? new Date(date).toISOString() : null);
const cmp = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
const maxItems = 20000;
function limit(items) {
  if (items.length > maxItems) throw error('Bu kapsam tek bir Word çıktısı için çok büyük. Kapsamı daraltın.');
  return items;
}

function productTree(rows) {
  const nodes = new Map(rows.map((r) => [r.id, r]));
  const code = (r) => r?.partNo || r?.name;
  return rows.map((r) => {
    let current = r;
    const seen = new Set();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      current = nodes.get(current.parentId);
    }
    return {
      code: code(r),
      name: r.name,
      parent: code(nodes.get(r.parentId)),
      level: current ? null : seen.size,
      identifiedAt: iso(r.createdAt),
    };
  });
}

// Published releases are identified by approval evidence. An ordinary baseline
// or the current working copy does not prove that an issue went to the library.
async function report(db, projectId, ids, level, details, scope, data) {
  if (!validPeriod(details)) throw error('Kapak Bilgileri bölümünde geçerli bir rapor dönemi kaydedin.');
  const start = new Date(details.periodStart + 'T00:00:00+03:00');
  const until = new Date(Date.parse(details.periodEnd + 'T00:00:00+03:00') + 86400000);
  const rows = limit(
    await db.$queryRaw`
    SELECT s.id,s."documentId",s."createdAt",s."documentVersionLabel",d.data->>'code' AS code,
           d.data->>'title' AS title,d.data->>'documentNumber' AS number
      FROM "ProjectSnapshot" s
      JOIN "SnapshotItem" m ON m."snapshotId"=s.id AND m."entityId"=s.id AND m."entityType"='captureMeta'
      JOIN "SnapshotItem" d ON d."snapshotId"=s.id AND d."entityId"=s."documentId" AND d."entityType"='document'
     WHERE s."projectId"=${projectId} AND s."documentId"=ANY(${ids}::text[]) AND s.scope='document'
       AND s."isBaseline" AND s.kind='baseline' AND s."clearanceLevel" <= ${level}
       AND s."createdAt" < ${until} AND s."documentVersionLabel" IS NOT NULL
       AND m.data->>'documentId'=s."documentId" AND m.data->>'versionLabel'=s."documentVersionLabel"
       AND m.data->>'contentHash'=s."contentHash"
       AND m.data->'localApproval'->>'decision'='approved'
       AND m.data->'localApproval'->>'approvedBy' IS NOT NULL
       AND m.data->'localApproval'->>'publisherId'=s."createdBy"
     ORDER BY s."createdAt",s.id LIMIT 20001`,
  );
  const latest = new Map();
  for (const r of rows) {
    const prev = latest.get(r.documentId);
    const record = {
      code: r.code,
      title: r.title,
      documentNumber: r.number,
      versionLabel: versionNumber(r.documentVersionLabel),
      date: iso(r.createdAt),
      previousVersion: prev?.versionLabel,
    };
    latest.set(r.documentId, record);
    if (new Date(r.createdAt) >= start) data.issues.push(record);
    scope.push({ kind: 'snapshot', id: r.id });
  }
  data.releases = [...latest.values()].sort(cmp);
  const changes = limit(
    await db.changeRequest.findMany({
      where: {
        projectId,
        clearanceLevel: { lte: level },
        deletedAt: null,
        createdAt: { lt: until },
        OR: [{ closedAt: null }, { closedAt: { gte: start } }],
      },
      select: { id: true, code: true, title: true, status: true, createdAt: true, closedAt: true, updatedAt: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      take: maxItems + 1,
    }),
  );
  data.changes = changes.map((c) => {
    scope.push({ kind: 'change', id: c.id });
    return {
      code: c.code,
      title: c.title,
      openedAt: iso(c.createdAt),
      closedAt: c.closedAt < until ? iso(c.closedAt) : null,
      status: c.updatedAt < until ? c.status : null,
    };
  });
}
// A related title is eligible only when the reader can see the document and
// all its placements. Reuse the live portion of this gate on every download.
export function referenceAccess(pid, clearance, reqTypes, testTypes) {
  return Prisma.sql`
    CROSS JOIN LATERAL (
      SELECT COALESCE(array_agg(DISTINCT r.type ORDER BY r.type) FILTER (WHERE r.id IS NOT NULL), '{}') AS requirements,
             COALESCE(array_agg(DISTINCT t.type ORDER BY t.type) FILTER (WHERE t.id IS NOT NULL), '{}') AS tests,
             bool_or(n."clearanceLevel" > ${clearance} OR
               (n."requirementId" IS NOT NULL AND (r.id IS NULL OR r."clearanceLevel" > ${clearance})) OR
               (n."testCaseId" IS NOT NULL AND (t.id IS NULL OR t."clearanceLevel" > ${clearance}))) AS hidden
        FROM "DocumentNode" n
        LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."projectId" = d."projectId" AND r."deletedAt" IS NULL
        LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."projectId" = d."projectId" AND t."deletedAt" IS NULL
       WHERE n."documentId" = d.id AND n."projectId" = d."projectId"
    ) placement
    WHERE d."projectId" = ${pid} AND d."clearanceLevel" <= ${clearance}
      AND placement.hidden IS NOT TRUE
      AND placement.requirements <@ ${reqTypes}::text[] AND placement.tests <@ ${testTypes}::text[]`;
}

export async function collectTdkData(db, { projectId, documentId, mode, cover, level, perms, approvedIds }) {
  const data = {
    references: [],
    components: [],
    requirements: [],
    tests: [],
    changes: [],
    releases: [],
    issues: [],
    retired: [],
  };
  const scope = [],
    documents = [];
  const result = { data, scope, documents };
  if (!wantsData(mode, cover)) return result;
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  if (['tdk04', 'tdk15', 'tdk17', 'tdk19'].includes(mode) && cover.numbering?.mode === 'tdk28') {
    const ids = await readDeletedRequirements(db, { id: documentId, projectId }, reqTypes, level);
    data.retired = ids.map((row) => row.text_id);
    for (const row of ids) scope.push({ kind: 'retired', id: row.text_id });
  }
  if (!Object.hasOwn(extensions, mode)) return result;
  const reportMode = mode === 'tdk38';
  const fields = mode === cover.format ? cover.details : undefined;
  if (reportMode && !validPeriod(fields)) throw error('Kapak Bilgileri bölümünde rapor dönemini kaydedin.');
  const project = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  data.projectName = cover.projectName || project.name;
  const links = await db.documentLink.findMany({
    where: { projectId, OR: [{ fromDocumentId: documentId }, { toDocumentId: documentId }] },
    select: { fromDocumentId: true, toDocumentId: true },
  });
  const related = new Set(links.flatMap((x) => [x.fromDocumentId, x.toDocumentId]));
  related.delete(documentId);
  const readable = limit(
    await db.$queryRaw`
    SELECT d.id, d.code,d.title,d."versionLabel",d."documentNumber",d."typeKey",d."componentId",
           d."approvalCompletedAt",p."publishedAt", placement.requirements,placement.tests
      FROM "Document" d LEFT JOIN "QdmsProcess" p ON p."documentId"=d.id
      ${referenceAccess(projectId, level, reqTypes, testTypes)}
       AND (p."documentId" IS NULL OR (p."projectId"=${projectId} AND p."clearanceLevel"<=${level}))
       AND (d.status <> 'obsolete' OR ${reportMode})
     ORDER BY d.code COLLATE "C",d.id LIMIT 20001`,
  );
  const docIds = readable.map((d) => d.id);
  const relatedDocs = readable.filter((d) => related.has(d.id) && (!approvedIds || approvedIds.has(d.id)));
  const saveDoc = new Set(relatedDocs.map((d) => d.id));
  const materials = relatedDocs.length
    ? await (await import('./docBaselines.js')).documentRevisions(projectId, relatedDocs, { db })
    : new Map();
  data.references = relatedDocs.map((d) => ({
    code: d.code,
    title: d.title,
    documentNumber: d.documentNumber,
    kind: d.typeKey,
    versionLabel: materials.get(d.id)?.versionLabel ?? versionNumber(d.versionLabel),
    date: materials.get(d.id)?.versionState === 'baselined' ? iso(d.publishedAt || d.approvalCompletedAt) : null,
  }));
  // A software release describes an explicitly chosen product build. Never
  // infer its version, binaries or defects from the document revision.
  if (mode === 'tdk24') {
    for (const d of relatedDocs) documents.push({ id: d.id, requirements: d.requirements, tests: d.tests });
    return result;
  }
  if (interfaceFormats.has(mode)) {
    const { interfaceProjection } = await import('./interfacesAccess.js');
    const resolved = await interfaceProjection(db, { projectId, documentId, level, perms, approvedIds });
    data.interfaces = limit(resolved.interfaces);
    for (const ref of resolved.scope) scope.push(ref);
    for (const row of data.interfaces) for (const id of row.documentIds) saveDoc.add(id);
  }
  const source = { projectId, clearanceLevel: { lte: level } };
  const components = limit(
    await db.component.findMany({
      where: {
        ...source,
        ...(reportMode
          ? { createdAt: { lt: new Date(Date.parse(fields.periodEnd + 'T00:00:00+03:00') + 86400000) } }
          : {}),
      },
      orderBy: [{ sortIndex: 'asc' }, { id: 'asc' }],
      take: maxItems + 1,
      select: { id: true, parentId: true, partNo: true, name: true, createdAt: true },
    }),
  );
  const componentMap = new Map(components.map((c) => [c.id, c]));
  const usedComponents = new Set();
  for (const row of data.interfaces ?? []) {
    usedComponents.add(row.sourceId);
    usedComponents.add(row.targetId);
  }
  if (reportMode) {
    await report(db, projectId, docIds, level, fields, scope, data);
    const codes = new Set(data.releases.map((r) => r.code));
    for (const d of readable) if (codes.has(d.code)) saveDoc.add(d.id);
  } else {
    // Only the root, direct neighbours and authorized trace endpoints may
    // contribute. The total number of unrelated project nodes is immaterial.
    const anchors = new Set([documentId, ...related]);
    const nodes = limit(
      await db.documentNode.findMany({
        where: {
          ...source,
          documentId: { in: docIds.filter((id) => anchors.has(id)) },
          OR: [{ requirementId: { not: null } }, { testCaseId: { not: null } }],
        },
        select: { documentId: true, requirementId: true, testCaseId: true },
        take: maxItems + 1,
        orderBy: [{ documentId: 'asc' }, { id: 'asc' }],
      }),
    );
    const reqIds = new Set(),
      testIds = new Set();
    for (const n of nodes) {
      if (n.documentId !== documentId && (mode === 'tdk19' || mode === 'tdk17' || !related.has(n.documentId))) continue;
      if (n.requirementId) reqIds.add(n.requirementId);
      if (n.testCaseId) testIds.add(n.testCaseId);
    }
    // One explicit trace hop. Never infer coverage from a similar title or from a component.
    const edges = limit(
      await db.traceabilityLink.findMany({
        where: {
          ...source,
          type: { in: ['Verifies', 'Satisfies'] },
          OR: [{ fromId: { in: [...reqIds] } }, { toId: { in: [...testIds, ...reqIds] } }],
        },
        select: { id: true, type: true, fromId: true, toId: true, isSuspect: true },
        orderBy: { id: 'asc' },
        take: maxItems + 1,
      }),
    );
    const endpoints = [...new Set(edges.flatMap((e) => [e.fromId, e.toId]))];
    const extra = endpoints.length
      ? limit(
          await db.documentNode.findMany({
            where: {
              ...source,
              documentId: { in: docIds },
              OR: [{ requirementId: { in: endpoints } }, { testCaseId: { in: endpoints } }],
            },
            select: { documentId: true, requirementId: true, testCaseId: true },
            take: maxItems + 1,
            orderBy: [{ documentId: 'asc' }, { id: 'asc' }],
          }),
        )
      : [];
    const ids = new Set([...reqIds, ...testIds, ...extra.map((n) => n.requirementId || n.testCaseId)]);
    const where = { ...source, id: { in: [...ids] }, deletedAt: null };
    const reqs = await db.requirement.findMany({
      where: { ...where, type: { in: reqTypes } },
      select: { id: true, text_id: true, title: true, type: true, plannedVerificationMethod: true, componentId: true },
      orderBy: { text_id: 'asc' },
    });
    const tests = await db.testCase.findMany({
      where: { ...where, type: { in: testTypes } },
      select: { id: true, text_id: true, title: true, type: true, preconditions: true, status: true },
      orderBy: { text_id: 'asc' },
    });
    const byReq = new Map(
      reqs.map((r) => {
        const c = componentMap.get(r.componentId);
        if (c) usedComponents.add(c.id);
        scope.push({ kind: 'requirement', id: r.id, type: r.type });
        return [
          r.id,
          {
            code: r.text_id,
            title: r.title,
            method: r.plannedVerificationMethod,
            component: c?.partNo || c?.name,
            tests: [],
            parents: [],
          },
        ];
      }),
    );
    const byTest = new Map(
      tests.map((t) => {
        scope.push({ kind: 'testcase', id: t.id, type: t.type });
        return [
          t.id,
          { code: t.text_id, title: t.title, status: t.status, preconditions: t.preconditions, requirements: [] },
        ];
      }),
    );
    for (const n of [...nodes, ...extra])
      if (byReq.has(n.requirementId) || byTest.has(n.testCaseId)) saveDoc.add(n.documentId);
    projectTraces(edges, byReq, byTest, scope, data, mode);
    data.requirements = [...byReq.values()].sort(cmp);
    data.tests = [...byTest.values()].sort(cmp);
  }
  const anchorComponents = await db.componentDocument.findMany({
    where: { projectId, documentId },
    select: { componentId: true },
  });
  const direct = new Set(
    [...anchorComponents.map((c) => c.componentId), readable.find((d) => d.id === documentId)?.componentId].filter(
      (id) => componentMap.has(id),
    ),
  );
  // A system architecture without a narrower allocation represents the product tree.
  const allComponents = reportMode || (mode === 'tdk16' && !direct.size);
  if (['tdk16', 'tdk20', 'tdk29'].includes(mode) && direct.size) {
    const children = new Map();
    for (const c of components) {
      if (!children.has(c.parentId)) children.set(c.parentId, []);
      children.get(c.parentId).push(c.id);
    }
    for (const id of direct) for (const cid of children.get(id) || []) direct.add(cid);
  }
  for (const id of direct) usedComponents.add(id);
  for (const id of usedComponents) {
    const parent = componentMap.get(id)?.parentId;
    if (parent && componentMap.has(parent)) usedComponents.add(parent);
  }
  const selected = components.filter((c) => allComponents || usedComponents.has(c.id));
  data.components = productTree(selected).sort((a, b) => cmp(a, b));
  for (const c of selected) scope.push({ kind: 'component', id: c.id });
  for (const d of readable)
    if (saveDoc.has(d.id) && d.id !== documentId)
      documents.push({ id: d.id, requirements: d.requirements, tests: d.tests });
  return result;
}

// Tests of linked documents are outside the printed body, so the marking does not
// cover the targets named in their preconditions. Resolve these on a copy, inside
// the caller's access scope. The approval fingerprint keeps the stored text.
export async function readablePreconditions(db, { projectId, perms, lang }, tests = []) {
  const { collectRichRefs, loadRichContext } = await import('./richRefs.js');
  const ids = collectRichRefs(tests.map((t) => tadHtml(t.preconditions)));
  const { refs } = await loadRichContext(db, projectId, ids, perms, { withFiles: false });
  let hidden = 0;
  const unavailable = () => {
    hidden++;
    return lang === 'en' ? 'unavailable item' : UNAVAILABLE_LABEL;
  };
  return {
    tests: tests.map((t) => ({ ...t, preconditions: tadVisibleText(t.preconditions, { refs, unavailable }) })),
    hidden,
  };
}

export function projectTraces(edges, byReq, byTest, scope, data, mode) {
  for (const e of edges) {
    // Persisted direction is parent requirement -> child requirement / test.
    const parent = byReq.get(e.fromId);
    const test = e.type === 'Verifies';
    const child = (test ? byTest : byReq).get(e.toId);
    if (!parent || !child) continue;
    scope.push({ kind: 'link', id: e.id });
    const mark = e.isSuspect && mode !== 'tdk19' ? ' *' : '';
    if (test) {
      child.requirements.push(parent.code);
      parent.tests.push(child.code);
      if (e.isSuspect) (data.suspect ||= []).push([child.code, parent.code]);
    } else child.parents.push(parent.code + mark);
  }
}
