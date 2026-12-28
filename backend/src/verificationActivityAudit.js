import { Prisma } from '@prisma/client';
import { activityAuditVisible, activityReadScope } from './verificationActivityAccess.js';
import { ACTIVITY_ENTITY } from './verificationActivityModel.js';
import { auditPublicationGate } from './whatIfPublication.js';
import { HAZARD_AUDIT_TYPES, hazardAuditReadScope, hazardAuditVisible } from './hazardAuditScope.js';

const S = Prisma.sql;
const columns = {
  projectId: S`original."projectId"`,
  entityType: S`original."entityType"`,
  entityId: S`a."entityId"`,
  // Component document links were recorded as UPDATE. Classify the visible
  // projection once for the label, filter and count, leaving the audit intact.
  action: S`CASE WHEN a.action = 'UPDATE' AND a."entityType" = 'component' AND a.field = 'documents'
    THEN CASE
      WHEN a."newValue" IS NOT NULL AND a."oldValue" IS NULL THEN 'LINK'
      WHEN a."newValue" IS NULL AND (a."oldValue" IS NOT NULL OR a.message LIKE 'Bileşenin belge bağlantısı kaldırıldı:%') THEN 'UNLINK'
      ELSE a.action END
    ELSE a.action END`,
  actor: S`original.actor`,
  createdAt: S`original."createdAt"`,
  id: S`original.id`,
  message: S`a.message`,
  textId: S`a."textId"`,
  reason: S`a.reason`,
};

// Rows about project setup, and rows that only hold names the project already shows, are stored at the
// level of the person who acted. For the marking of an output they count with the level of what they name.
// The stored level still decides who reads a row.
const ADMINISTRATIVE = [
  'PROJECT_CREATE',
  'MEMBER_ADD',
  'MEMBER_REMOVE',
  'MEMBER_ROLE_CHANGE',
  'PROJECT_ACCESS_REQUEST',
  'PROJECT_ACCESS_APPROVE',
  'PROJECT_ACCESS_REJECT',
];
const printedLevel = S`LEAST(a."clearanceLevel", COALESCE(CASE
    WHEN a.action = ANY(${ADMINISTRATIVE}::text[]) THEN 1
    WHEN a.action IN ('EXPORT', 'AUDIT_EXPORT') THEN substring(a."newValue" from '"marking":([1-5])')::int
    WHEN a.action IN ('BASELINE_CREATE', 'SNAPSHOT_CREATE') AND a."entityType" = 'snapshot' THEN (
      SELECT s."clearanceLevel" FROM "ProjectSnapshot" s
       WHERE s.id = a."entityId" AND s."projectId" = original."projectId")
    WHEN a.action = 'DOCTYPE_CREATE' AND a."entityType" = 'document-type' THEN (
      SELECT COALESCE(MAX(d."clearanceLevel"), 1) FROM "DocumentType" t
        LEFT JOIN "Document" d ON d."projectId" = t."projectId" AND d."typeKey" = t.key
       WHERE t.id = a."entityId" AND t."projectId" = original."projectId"
         AND POSITION(t.name IN a.message) > 0
       GROUP BY t.id)
  END, a."clearanceLevel"))`;

// The shared audit filters/keyset use a deliberately small predicate grammar.
// Reject unsupported clauses so a new filter cannot silently expand a query.
function auditFilter(where) {
  const terms = Object.entries(where).map(([field, value]) => {
    if (field === 'AND' || field === 'OR') {
      const clauses = [].concat(value).map(auditFilter);
      return S`(${Prisma.join(clauses, field === 'AND' ? ' AND ' : ' OR ')})`;
    }
    const column = Object.hasOwn(columns, field) ? columns[field] : null;
    if (column == null) throw new Error('Unsupported audit filter');
    if (typeof value === 'string' || value instanceof Date) return S`${column} = ${value}`;
    const filters = Object.entries(value)
      .filter(([operator]) => operator !== 'mode')
      .map(([operator, operand]) => {
        if (operator === 'in') return S`${column} = ANY(${operand}::text[])`;
        if (operator === 'contains' && value.mode === 'insensitive') return S`${column} ILIKE ${`%${operand}%`}`;
        if (operator === 'gte') return S`${column} >= ${operand}`;
        if (operator === 'lt') return S`${column} < ${operand}`;
        if (operator === 'lte') return S`${column} <= ${operand}`;
        if (operator === 'gt') return S`${column} > ${operand}`;
        throw new Error('Unsupported audit filter operator');
      });
    return S`(${Prisma.join(filters, ' AND ')})`;
  });
  return S`(${Prisma.join(terms, ' AND ')})`;
}

// Activity scopes disappear with their project. Native publication archives keep
// a content-free audit stub through the existing archival SELECT.
export const archivableActivityAuditWhere = () => S`a."entityType" IS DISTINCT FROM ${ACTIVITY_ENTITY}`;

export async function projectAuditReader(db, req, perms) {
  const scope = activityReadScope(req, perms);
  const hazards = hazardAuditReadScope(perms);
  // Capture module eligibility before rendering the first report page.
  const project =
    scope.projectId && hazards.requirementTypes.length
      ? await db.project.findUnique({ where: { id: scope.projectId }, select: { hazardsEnabled: true } })
      : null;
  return verificationAuditReader(db, {
    ...scope,
    hazards: { ...hazards, enabled: project?.hazardsEnabled === true },
  });
}

export function verificationAuditReader(db, scope) {
  const from = S`FROM "AuditLog" original
    CROSS JOIN LATERAL gitsis_reader_ingestion_audit(original,${scope.actorId},${scope.level}::int,
      ${scope.types}::text[],${scope.components}::text[],${scope.canReadIngestion ?? false},
      ${scope.tokenVersion ?? null}::int,${scope.expiresAt ?? null}::double precision) a
    WHERE original."projectId" = ${scope.projectId}
    AND a."clearanceLevel" <= ${scope.level} AND ${activityAuditVisible(scope)}
    AND ${auditPublicationGate(S`a.id`, scope.projectId, scope.actorId, scope.level)}
    AND ${hazardAuditVisible(scope)}`;
  return {
    findMany({ where, orderBy, take, printed = false }) {
      const order = [].concat(orderBy).map((spec) => {
        const [[field, direction]] = Object.entries(spec);
        if (!['createdAt', 'id'].includes(field) || !['asc', 'desc'].includes(direction))
          throw new Error('Unsupported audit order');
        return S`${columns[field]} ${direction === 'asc' ? S`ASC` : S`DESC`}`;
      });
      return db.$queryRaw`SELECT a.*, ${columns.action} AS "displayAction"${printed ? S`, ${printedLevel} AS "printedLevel"` : S``} ${from} AND ${auditFilter(where)}
        ORDER BY ${Prisma.join(order)} LIMIT ${take}`;
    },
    async count({ where }) {
      const [row] = await db.$queryRaw`SELECT COUNT(*)::int AS count ${from} AND ${auditFilter(where)}`;
      return row.count;
    },
    /** Süzülen satırların en yüksek derecesi. Dökümün damgası budur. */
    async maxClearance({ where }) {
      const [row] =
        await db.$queryRaw`SELECT COALESCE(MAX(${printedLevel}),1)::int AS level ${from} AND ${auditFilter(where)}`;
      return row.level;
    },
  };
}

const valuesOf = (filter) => (typeof filter === 'string' ? [filter] : (filter?.in ?? []));

const protectedTypes = new Set([
  ACTIVITY_ENTITY,
  ...HAZARD_AUDIT_TYPES,
  'ingestion',
  'spec-document',
  'change-request',
  'changeRequest',
  'change-proposal',
  'changeProposal',
]);
const publicActions = new Set(['CREATE', 'UPDATE', 'DELETE', 'LINK', 'UNLINK']);

export function exportAuditMetadata({ format, order, filters, entityTypes, actions }) {
  const types = valuesOf(entityTypes);
  if (types.length && types.every((type) => !protectedTypes.has(type))) return { format, order, filters };

  // Publication audit can use any action. Retain recognized action labels only
  // as selector metadata on queries that could include scoped events.
  const actionNames = valuesOf(actions);
  const safeFilters =
    actionNames.length && actionNames.every((action) => publicActions.has(action))
      ? { action: actionNames.join(',') }
      : {};
  return { format, order, filters: safeFilters, filterNames: Object.keys(filters) };
}
