import { createHash } from 'node:crypto';
import { currentClearance, MAX_DATA_LEVEL } from './access.js';
import { allowedTypes, permits } from './permissions.js';

const key = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const digest = (values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');

// Document links precede item links. IDs are unique within each family, not across both.
// The cursor binds the position to the grant and document. It never grants access.
function pagination(query, scope) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) return null;
  const { limit = '25', after } = query;
  if (
    Object.keys(query).some((k) => k !== 'limit' && k !== 'after') ||
    typeof limit !== 'string' ||
    !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)
  )
    return null;
  const cursor = ({ kind, id }) => `${kind}.${id}.${digest([...scope, kind, id])}`;
  if (after === undefined) return { limit: Number(limit), cursor };
  if (typeof after !== 'string') return null;
  const match = /^(document|item)\.([a-zA-Z0-9_-]{1,128})\.[a-f0-9]{64}$/.exec(after);
  if (!match || cursor({ kind: match[1], id: match[2] }) !== after) return null;
  return { limit: Number(limit), cursor, family: match[1], last: match[2] };
}

function edge(docId, id, kind, type, source, target) {
  const direction = source.documentId !== docId ? 'incoming' : target.documentId === docId ? 'internal' : 'outgoing';
  return { id, kind, type, direction, source, target };
}
const documentEnd = (id) => ({ kind: 'document', id, documentId: id, nodeId: null });

async function mapLinks(db, projectId, level, docId, page) {
  const visible = { projectId, clearanceLevel: { lte: level } };
  const links = await db.documentLink.findMany({
    where: {
      projectId,
      OR: [{ fromDocumentId: docId }, { toDocumentId: docId }],
      fromDocument: { is: visible },
      toDocument: { is: visible },
      ...(page.last && { id: { gt: page.last } }),
    },
    select: { id: true, kind: true, fromDocumentId: true, toDocumentId: true },
    orderBy: { id: 'asc' },
    take: page.limit + 1,
  });
  return links.map((l) =>
    edge(docId, l.id, 'document', l.kind, documentEnd(l.fromDocumentId), documentEnd(l.toDocumentId)),
  );
}

async function itemLinks(db, projectId, level, docId, perms, last, take) {
  const requirements = allowedTypes(perms, 'read', 'requirement');
  const tests = allowedTypes(perms, 'read', 'testcase');
  if (!requirements.length && !tests.length) return [];
  // TraceabilityLink stores untyped IDs. Require a live readable placement, item
  // and document at BOTH ends, before pagination. Never infer a missing endpoint
  // from the link's label, the document map or the other endpoint.
  const links = await db.$queryRaw`
    WITH local_ids AS (
      SELECT COALESCE(n."requirementId", n."testCaseId") AS id
      FROM "DocumentNode" n
      WHERE n."projectId" = ${projectId} AND n."documentId" = ${docId}
        AND n.kind IN ('requirement', 'testItem') AND n."clearanceLevel" <= ${level}
    ), candidates AS (
      SELECT l.id, l.type, l."fromId", l."toId"
      FROM "TraceabilityLink" l
      WHERE l."projectId" = ${projectId} AND l."clearanceLevel" <= ${level} AND l.id > ${last}
        AND (l."fromId" IN (SELECT id FROM local_ids) OR l."toId" IN (SELECT id FROM local_ids))
    ), endpoint_ids AS (
      SELECT "fromId" AS id FROM candidates UNION SELECT "toId" FROM candidates
    ), placements AS (
      SELECT n.id AS "nodeId", n."documentId", n.kind, n."requirementId", n."testCaseId"
      FROM "DocumentNode" n
      JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
      WHERE n."projectId" = ${projectId} AND n."clearanceLevel" <= ${level} AND d."clearanceLevel" <= ${level}
        AND (n."requirementId" IN (SELECT id FROM endpoint_ids) OR n."testCaseId" IN (SELECT id FROM endpoint_ids))
        -- An untyped link cannot safely resolve a reused ID, even if only one row is visible.
        AND NOT EXISTS (SELECT 1 FROM "GlossaryTerm" g
          WHERE g."projectId" = n."projectId" AND g.id = COALESCE(n."requirementId", n."testCaseId"))
    ), readable AS (
      SELECT r.id, 'requirement' AS kind, p."nodeId", p."documentId"
      FROM placements p JOIN "Requirement" r ON r.id = p."requirementId"
      WHERE p.kind = 'requirement' AND p."testCaseId" IS NULL
        AND r."projectId" = ${projectId} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${level}
        AND r.type = ANY(${requirements}::text[])
        AND NOT EXISTS (SELECT 1 FROM "TestCase" x WHERE x."projectId" = r."projectId" AND x.id = r.id)
      UNION ALL
      SELECT t.id, 'testcase', p."nodeId", p."documentId"
      FROM placements p JOIN "TestCase" t ON t.id = p."testCaseId"
      WHERE p.kind = 'testItem' AND p."requirementId" IS NULL
        AND t."projectId" = ${projectId} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level}
        AND t.type = ANY(${tests}::text[])
        AND NOT EXISTS (SELECT 1 FROM "Requirement" x WHERE x."projectId" = t."projectId" AND x.id = t.id)
    )
    SELECT l.id, l.type,
           a.id AS "fromId", a.kind AS "fromKind", a."documentId" AS "fromDoc", a."nodeId" AS "fromNode",
           b.id AS "toId", b.kind AS "toKind", b."documentId" AS "toDoc", b."nodeId" AS "toNode"
    FROM candidates l
    JOIN readable a ON a.id = l."fromId"
    JOIN readable b ON b.id = l."toId"
    WHERE a."documentId" = ${docId} OR b."documentId" = ${docId}
    ORDER BY l.id ASC
    LIMIT ${take}`;
  return links.map((l) =>
    edge(
      docId,
      l.id,
      'item',
      l.type,
      { kind: l.fromKind, id: l.fromId, documentId: l.fromDoc, nodeId: l.fromNode },
      { kind: l.toKind, id: l.toId, documentId: l.toDoc, nodeId: l.toNode },
    ),
  );
}

// Called inside the same authorized, read-only transaction as the document content.
export async function readDocumentLinks(db, cfg, perms, id, query = {}) {
  if (
    cfg?.scope !== 'content' ||
    cfg.links !== true ||
    !permits(perms, 'read') ||
    !key(cfg.projectId) ||
    !Number.isInteger(cfg.level) ||
    cfg.level < 1 ||
    cfg.level > MAX_DATA_LEVEL
  )
    return { status: 403 };
  const { projectId } = cfg;
  const level = Math.min(cfg.level, currentClearance() ?? cfg.level);
  const page = pagination(query, ['links', projectId, id, cfg.userId, cfg.membershipId, level]);
  if (!key(id) || !page) return { status: 400 };
  const doc = await db.document.findFirst({
    where: { projectId, id, clearanceLevel: { lte: level } },
    select: { id: true },
  });
  if (!doc) return { status: 404 };
  const items = page.family === 'item' ? [] : await mapLinks(db, projectId, level, id, page);
  const take = page.limit + 1 - items.length;
  if (take > 0) {
    const last = page.family === 'item' ? page.last : '';
    items.push(...(await itemLinks(db, projectId, level, id, perms, last, take)));
  }
  const more = items.length > page.limit;
  if (more) items.pop();
  return { data: { items, nextAfter: more ? page.cursor(items.at(-1)) : null } };
}
