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
  action: S`original.action`,
  actor: S`original.actor`,
  createdAt: S`original."createdAt"`,
  id: S`original.id`,
  message: S`a.message`,
  textId: S`a."textId"`,
};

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
    findMany({ where, orderBy, take }) {
      const order = [].concat(orderBy).map((spec) => {
        const [[field, direction]] = Object.entries(spec);
        if (!['createdAt', 'id'].includes(field) || !['asc', 'desc'].includes(direction))
          throw new Error('Unsupported audit order');
        return S`${columns[field]} ${direction === 'asc' ? S`ASC` : S`DESC`}`;
      });
      return db.$queryRaw`SELECT a.* ${from} AND ${auditFilter(where)}
        ORDER BY ${Prisma.join(order)} LIMIT ${take}`;
    },
    async count({ where }) {
      const [row] = await db.$queryRaw`SELECT COUNT(*)::int AS count ${from} AND ${auditFilter(where)}`;
      return row.count;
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
