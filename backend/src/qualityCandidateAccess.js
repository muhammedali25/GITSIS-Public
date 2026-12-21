import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { currentClearance, MAX_DATA_LEVEL } from './access.js';
import { bad } from './chainCommon.js';
import { getModel } from './dataModel.js';
import { permits } from './permissions.js';
import { oversightMember } from './projectRoles.js';
import { normalizeQualitySettings } from './quality.js';
import { CANDIDATE_ALGORITHM, CANDIDATE_LIMITS } from './qualityCandidates.js';

const S = Prisma.sql;
const SOURCE_LIMIT = CANDIDATE_LIMITS.items + 1;
const EDGE_LIMIT = CANDIDATE_LIMITS.links + 1;
const TERM_LIMIT = CANDIDATE_LIMITS.glossary + 1;
const RAW_TEXT_CHARS = 32_000;
const RAW_TEXT_BYTES = 6_000_000;
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const candidateUnavailable = () => bad('Kalite kapsamı bulunamadı.', 404, 'QUALITY_SCOPE_NOT_FOUND');
export const candidateRef = (row) => `${row.entityType}:${row.id}`;

// Reload membership, actor and role, including inside the commit transaction of a scan.
export async function candidateAccess(db, req, documentId) {
  const projectId = req.params.pid;
  const actorId = req.auth.userId;
  const member =
    (await db.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: actorId } },
      select: {
        id: true,
        roleKey: true,
        user: { select: { isActive: true, roleKey: true, tokenVersion: true } },
      },
    })) ?? (await oversightMember(db, projectId, actorId));
  const roleKey = member?.roleKey ?? member?.user.roleKey;
  if (
    !member?.user.isActive ||
    member.user.roleKey === 'admin' ||
    roleKey === 'admin' ||
    (req.auth.tv ?? 0) !== member.user.tokenVersion
  )
    throw candidateUnavailable();
  const [role, model, project] = await Promise.all([
    db.systemRole.findUnique({ where: { key: roleKey }, select: { isActive: true, permissions: true } }),
    getModel(db, projectId),
    db.project.findUnique({ where: { id: projectId }, select: { qualitySettings: true } }),
  ]);
  const perms = role?.isActive ? role.permissions : {};
  if (!project || !permits(perms, 'read')) throw candidateUnavailable();
  const level = Math.min(req.auth.clearanceLevel ?? 1, currentClearance() ?? MAX_DATA_LEVEL);
  if (documentId) {
    const [doc] = await db.$queryRaw`SELECT id FROM "Document"
      WHERE id = ${documentId} AND "projectId" = ${projectId} AND "clearanceLevel" <= ${level}`;
    if (!doc) throw candidateUnavailable();
  }
  const readComponents = Array.isArray(perms.read.components) ? [...new Set(perms.read.components)].sort() : [];
  const reqTypes = model
    .typesOf('requirement')
    .filter((type) => permits(perms, 'read', model.componentKeyOf('requirement', type)))
    .sort();
  const edgeTypes = { tree: model.treeLinkType, derived: model.linkType('derives-from')?.key ?? null };
  return {
    projectId,
    actorId,
    documentId,
    level,
    perms,
    reqTypes,
    readComponents,
    componentOf: (type) => model.componentKeyOf('requirement', type),
    customerTypes: reqTypes.filter((type) => model.levelOf(type) === 'user'),
    edgeTypes,
    ownerKey: hash([actorId, member.id, roleKey, level, readComponents, reqTypes]),
    settingsHash: hash([
      CANDIDATE_ALGORITHM,
      model.version,
      edgeTypes,
      normalizeQualitySettings(project.qualitySettings),
    ]),
  };
}

/** Authorized endpoint set shared by scan, write revalidation and list SQL. */
export function candidateSources(scope, { withText = false } = {}) {
  const { projectId, documentId, level, reqTypes, customerTypes } = scope;
  return S`
    SELECT 'requirement'::text AS "entityType", r.id, r.text_id AS code, r.title, r.type, r.version,
      r."clearanceLevel", p.id AS "placementId", p."documentId",
      p."clearanceLevel" AS "placementClearance",
      (${documentId}::text IS NULL OR p."documentId" IS NOT DISTINCT FROM ${documentId}) AS "inScope",
      (COALESCE(p.customer, false) OR r.type = ANY(${customerTypes}::text[])) AS customer
      ${withText ? S`, r.description AS html` : Prisma.empty}
    FROM "Requirement" r
    LEFT JOIN LATERAL (
      SELECT n.id, n."documentId", GREATEST(n."clearanceLevel", d."clearanceLevel") AS "clearanceLevel",
        COALESCE(dt.role = 'customer', d."typeKey" = 'customer-requirements') AS customer
      FROM "DocumentNode" n
      JOIN "Document" d ON d."projectId" = n."projectId" AND d.id = n."documentId"
      LEFT JOIN "DocumentType" dt ON dt."projectId" = d."projectId" AND dt.key = d."typeKey"
      WHERE n."projectId" = r."projectId" AND n."requirementId" = r.id
        AND n."clearanceLevel" <= ${level} AND d."clearanceLevel" <= ${level}
    ) p ON true
    WHERE r."projectId" = ${projectId} AND r."deletedAt" IS NULL
      AND r."clearanceLevel" <= ${level} AND r.type = ANY(${reqTypes}::text[])
    UNION ALL
    SELECT 'documentNode', n.id, n."clauseNo" AS code, n.heading AS title, d."typeKey" AS type, n.version,
      GREATEST(n."clearanceLevel", d."clearanceLevel"), n.id, d.id,
      GREATEST(n."clearanceLevel", d."clearanceLevel"),
      (${documentId}::text IS NULL OR d.id IS NOT DISTINCT FROM ${documentId}),
      false
      ${withText ? S`, COALESCE(n.body, '')` : Prisma.empty}
    FROM "DocumentNode" n
    JOIN "Document" d ON d."projectId" = n."projectId" AND d.id = n."documentId"
    WHERE n."projectId" = ${projectId} AND n.kind = 'clause'
      AND n."requirementId" IS NULL AND n."testCaseId" IS NULL
      AND n."clearanceLevel" <= ${level} AND d."clearanceLevel" <= ${level}`;
}

function directedEdges(scope) {
  const { projectId, level, edgeTypes } = scope;
  return S`SELECT l.id, l.type, l."clearanceLevel",
      CASE WHEN l.type = ${edgeTypes.tree} THEN l."fromId" ELSE l."toId" END AS "parentId",
      CASE WHEN l.type = ${edgeTypes.tree} THEN l."toId" ELSE l."fromId" END AS "childId"
    FROM "TraceabilityLink" l
    WHERE l."projectId" = ${projectId} AND l."clearanceLevel" <= ${level}
      AND (l.type = ${edgeTypes.tree} OR l.type = ${edgeTypes.derived})`;
}

async function sourceTexts(db, scope, items) {
  const reqIds = items.filter((i) => i.entityType === 'requirement').map((i) => i.id);
  const nodeIds = items.filter((i) => i.entityType === 'documentNode').map((i) => i.id);
  // Restrict both transfer and work even if a valid source contains a large rich-text table.
  const rows = await db.$queryRaw`WITH source AS NOT MATERIALIZED (${candidateSources(scope, { withText: true })}),
    capped AS (
      SELECT "entityType", id, "inScope", LEFT(html, ${RAW_TEXT_CHARS}::int) AS fragment,
        char_length(html) <= ${RAW_TEXT_CHARS} AS complete
      FROM source WHERE ("entityType" = 'requirement' AND id = ANY(${reqIds}::text[]))
        OR ("entityType" = 'documentNode' AND id = ANY(${nodeIds}::text[]))
    ), budget AS (
      SELECT *, sum(octet_length(fragment)) OVER (ORDER BY "inScope" DESC, "entityType", id) AS used FROM capped
    )
    SELECT "entityType", id, complete AND used <= ${RAW_TEXT_BYTES} AS complete,
      CASE WHEN used <= ${RAW_TEXT_BYTES} THEN fragment ELSE '' END AS html
    FROM budget`;
  const keyed = new Map(rows.map((row) => [candidateRef(row), row]));
  return items.map((item) => ({
    ...item,
    html: keyed.get(candidateRef(item))?.html ?? '',
    complete: keyed.get(candidateRef(item))?.complete === true,
  }));
}

export async function candidateSnapshot(db, scope, { withText = false } = {}) {
  const rows = await db.$queryRaw`WITH source AS NOT MATERIALIZED (${candidateSources(scope)})
    SELECT * FROM source ORDER BY "inScope" DESC, "entityType", id LIMIT ${SOURCE_LIMIT}`;
  const items = rows.slice(0, CANDIDATE_LIMITS.items);
  const ids = items.filter((i) => i.entityType === 'requirement').map((i) => i.id);
  const [edgeRows, glossary] = await Promise.all([
    db.$queryRaw`SELECT * FROM (${directedEdges(scope)}) e
      WHERE "parentId" = ANY(${ids}::text[]) AND "childId" = ANY(${ids}::text[]) AND "parentId" <> "childId"
      ORDER BY "parentId", "childId", "clearanceLevel" DESC, id LIMIT ${EDGE_LIMIT}`,
    db.$queryRaw`SELECT id, term FROM "GlossaryTerm" WHERE "projectId" = ${scope.projectId}
      AND "deletedAt" IS NULL ORDER BY id LIMIT ${TERM_LIMIT}`,
  ]);
  const edges = edgeRows.slice(0, CANDIDATE_LIMITS.links);
  const partialReasons = [
    ...(rows.length >= SOURCE_LIMIT ? ['items'] : []),
    ...(edgeRows.length >= EDGE_LIMIT ? ['links'] : []),
    ...(glossary.length >= TERM_LIMIT ? ['glossary'] : []),
  ];
  const graphComplete = partialReasons.length === 0;
  const coverageHash = hash([
    scope.settingsHash,
    items.map((i) => [i.entityType, i.id, i.version, i.type, i.customer, i.inScope, i.placementId, i.documentId]),
    edges,
    glossary,
    graphComplete,
  ]);
  return {
    items: withText ? await sourceTexts(db, scope, items) : items,
    edges,
    glossary,
    graphComplete,
    coverageHash,
    partialReasons,
  };
}

function frozenEndpoint(alias, scope) {
  const fields =
    alias === 'a'
      ? {
          kind: S`f."aKind"`,
          type: S`f."aType"`,
          comp: S`f."aComponent"`,
          placement: S`f."aPlacementId"`,
          doc: S`f."aDocId"`,
          live: S`a`,
        }
      : {
          kind: S`f."bKind"`,
          type: S`f."bType"`,
          comp: S`f."bComponent"`,
          placement: S`f."bPlacementId"`,
          doc: S`f."bDocId"`,
          live: S`b`,
        };
  return S`(
    (${fields.kind} = 'documentNode' OR (${fields.type} = ANY(${scope.reqTypes}::text[])
      AND ${fields.comp} = ANY(${scope.readComponents}::text[])))
    AND (${fields.placement} IS NULL OR (
      ${fields.live}."placementId" = ${fields.placement} AND ${fields.live}."documentId" = ${fields.doc}
    ))
  )`;
}

export function visibleCandidateCte(scope, coverageHash) {
  return S`WITH source AS NOT MATERIALIZED (${candidateSources(scope)}),
  edges AS NOT MATERIALIZED (${directedEdges(scope)}),
  visible AS (
    SELECT f.id, f.rule, f.evidence, f."aKind", f."aId", f."aType", f."bKind", f."bId", f."bType", f."clearanceLevel",
      f."updatedAt", f."settingsHash", f."coverageHash", f."aVersion", f."bVersion",
      a.type AS "currentAType", b.type AS "currentBType",
      jsonb_build_object('id', a.id, 'entityType', a."entityType", 'type', a.type, 'code', a.code, 'title', a.title,
        'version', a.version, 'documentId', a."documentId", 'nodeId', a."placementId") AS a,
      CASE WHEN b.id IS NOT NULL THEN jsonb_build_object('id', b.id, 'entityType', b."entityType", 'type', b.type,
        'code', b.code, 'title', b.title, 'version', b.version, 'documentId', b."documentId", 'nodeId', b."placementId") END AS b,
      (f."settingsHash" = ${scope.settingsHash} AND f."aVersion" = a.version AND f."aType" = a.type
        AND (f."bKind" IS NULL OR (f."bVersion" = b.version AND f."bType" = b.type))
        AND (f."ownerKey" = '' OR f."coverageHash" = ${coverageHash})) AS fresh,
      w.action, w.reason, w."createdAt" AS "decisionAt"
    FROM "QualityCandidateFinding" f
    JOIN source a ON a."entityType" = f."aKind" AND a.id = f."aId"
    JOIN "ItemVersion" av ON av."projectId" = f."projectId" AND av."itemKind" = f."aKind"
      AND av."itemId" = f."aId" AND av.version = f."aVersion" AND av."clearanceLevel" <= ${scope.level}
      AND (CASE WHEN f."aKind" = 'requirement' THEN av.data->>'type' = f."aType" ELSE av.data->>'kind' = 'clause' END)
    LEFT JOIN source b ON b."entityType" = f."bKind" AND b.id = f."bId"
    LEFT JOIN "ItemVersion" bv ON bv."projectId" = f."projectId" AND bv."itemKind" = f."bKind"
      AND bv."itemId" = f."bId" AND bv.version = f."bVersion" AND bv."clearanceLevel" <= ${scope.level}
      AND (CASE WHEN f."bKind" = 'requirement' THEN bv.data->>'type' = f."bType" ELSE bv.data->>'kind' = 'clause' END)
    LEFT JOIN edges e ON e.id = f."edgeId" AND e."parentId" = a.id AND e."childId" = b.id
    LEFT JOIN LATERAL (
      SELECT action, reason, "createdAt" FROM "QualityCandidateDecision" w
      WHERE w."projectId" = f."projectId" AND w."findingId" = f.id AND w."settingsHash" = f."settingsHash"
        AND w."coverageHash" IS NOT DISTINCT FROM f."coverageHash"
        AND w."clearanceLevel" <= ${scope.level} ORDER BY seq DESC LIMIT 1
    ) w ON true
    WHERE f."projectId" = ${scope.projectId} AND f."documentId" IS NOT DISTINCT FROM ${scope.documentId}::text
      AND f."clearanceLevel" <= ${scope.level} AND f."ownerKey" IN ('', ${scope.ownerKey})
      AND ${frozenEndpoint('a', scope)}
      AND (f."bKind" IS NULL OR (b.id IS NOT NULL AND bv.id IS NOT NULL AND ${frozenEndpoint('b', scope)}))
      AND (f.rule <> 'lowOverlap' OR e.id IS NOT NULL)
      AND (a."inScope" OR (f.rule IN ('numeric', 'polarity', 'acronym') AND b."inScope"))
  )`;
}

export function canDecideFinding(scope, row) {
  const mayWrite = (kind, type) =>
    kind === 'documentNode'
      ? permits(scope.perms, 'manage_documents')
      : permits(scope.perms, 'write', scope.componentOf(type));
  return mayWrite(row.aKind, row.currentAType) && (!row.bKind || mayWrite(row.bKind, row.currentBType));
}
