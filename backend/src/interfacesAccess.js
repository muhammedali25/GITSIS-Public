import { Prisma } from '@prisma/client';
import { isValidClearanceLevel } from './constants.js';
import { allowedTypes, permits } from './permissions.js';
import { visibleInterface } from './interfacesModel.js';

const sql = Prisma.sql;
const index = (rows) => new Map(rows.map((r) => [r.id, r]));

export async function interfacesInstalled(db) {
  // An undefined-table exception would abort an enclosing publication transaction.
  const [row] = await db.$queryRaw`SELECT to_regclass('"ProjectInterface"') IS NOT NULL AS installed`;
  return row.installed;
}

export async function interfaceRows(db, projectId, { documentId, ids, lock = false } = {}) {
  return db.$queryRaw`
    SELECT id, code, name, "sourceId", "targetId", kind, protocol, "messageId", signal, unit,
           "periodMs", description, "documentIds", "requirementIds", "testIds", revision, "needsReview",
           "impactDocumentIds", "impactRequirementIds", "impactTestIds"
      FROM "ProjectInterface" WHERE "projectId" = ${projectId}
      ${documentId ? sql`AND "documentIds" @> ARRAY[${documentId}]::text[]` : Prisma.empty}
      ${ids ? sql`AND id = ANY(${ids}::text[])` : Prisma.empty}
     ORDER BY code COLLATE "C", id ${lock ? sql`FOR UPDATE` : Prisma.empty}`;
}

// A patch must cover both the old row and the proposed row. Reads for publication
// request only their dependencies. An omitted rows argument loads the page selectors.
export async function interfaceResources(db, { projectId, level, perms }, rows, lock = false) {
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  const subset = (column, ...keys) => {
    if (!rows) return Prisma.empty;
    const ids = [...new Set(rows.flatMap((row) => keys.flatMap((key) => row[key] ?? [])))];
    return sql`AND ${column} = ANY(${ids}::text[])`;
  };
  const hold = lock ? sql`FOR SHARE` : Prisma.empty;
  // Reuse the same document + placement gate as the approval and Word download paths.
  const { referenceAccess } = await import('./tdkData.js');
  const components = await db.$queryRaw`
    SELECT id, "partNo", name, "parentId" FROM "Component"
     WHERE "projectId" = ${projectId} AND "clearanceLevel" <= ${level}
       ${subset(sql`id`, 'sourceId', 'targetId')}
     ORDER BY "sortIndex", "createdAt", id ${hold}`;
  const documents = await db.$queryRaw`
    SELECT d.id, d.code, d.title FROM "Document" d
      ${referenceAccess(projectId, level, reqTypes, testTypes)}
      AND d.status <> 'obsolete'
      AND NOT EXISTS (SELECT FROM "QdmsProcess" p WHERE p."documentId" = d.id
        AND (p."projectId" <> ${projectId} OR p."clearanceLevel" > ${level}))
      ${subset(sql`d.id`, 'documentIds', 'impactDocumentIds')}
    ORDER BY d.code COLLATE "C", d.id ${lock ? sql`FOR SHARE OF d` : Prisma.empty}`;
  const items = (table, types, key, impact) => db.$queryRaw`
    SELECT id, text_id AS code, title, type FROM ${table}
     WHERE "projectId" = ${projectId} AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level}
       AND type = ANY(${types}::text[]) ${subset(sql`id`, key, impact)}
     ORDER BY text_id COLLATE "C", id ${hold}`;
  const requirements = await items(sql`"Requirement"`, reqTypes, 'requirementIds', 'impactRequirementIds');
  const tests = await items(sql`"TestCase"`, testTypes, 'testIds', 'impactTestIds');
  return {
    components: index(components),
    documents: index(documents),
    requirements: index(requirements),
    tests: index(tests),
  };
}

async function readableRows(db, access, filter) {
  const { projectId, level, perms } = access;
  if (!projectId || !isValidClearanceLevel(level) || !permits(perms, 'read') || !(await interfacesInstalled(db)))
    return { rows: [] };
  const rows = await interfaceRows(db, projectId, filter);
  if (!rows.length) return { rows };
  const resources = await interfaceResources(db, access, rows);
  return { rows: rows.filter((row) => visibleInterface(row, resources)), resources };
}

// For contextScope's 'interface' entries. The caller must also check the frozen
// component / typed item entries, independently of any later endpoint changes.
export async function readableInterfaceScope(db, projectId, ids, level, perms) {
  const selected = [...new Set(ids ?? [])];
  if (!selected.length) return [];
  const { rows } = await readableRows(db, { projectId, level, perms }, { ids: selected });
  return rows.map((row) => row.id);
}

export async function interfaceProjection(db, { projectId, documentId, level, perms, approvedIds }) {
  const scope = [];
  const interfaces = [];
  if (!documentId) return { interfaces, scope };
  const { rows, resources } = await readableRows(db, { projectId, level, perms }, { documentId });
  const seen = new Set();
  function remember(kind, id, type) {
    const key = kind + ':' + id;
    if (seen.has(key)) return;
    seen.add(key);
    scope.push(type === undefined ? { kind, id } : { kind, id, type });
  }
  function label(id) {
    const c = resources.components.get(id);
    remember('component', id);
    return [c.partNo, c.name].filter(Boolean).join(' ');
  }
  function codes(kind, ids, map) {
    return ids
      .map((id) => {
        const item = map.get(id);
        remember(kind, id, item.type);
        return item.code;
      })
      .sort();
  }
  for (const { impactDocumentIds: _d, impactRequirementIds: _r, impactTestIds: _t, ...row } of rows) {
    remember('interface', row.id);
    // approvedIds contains neighbouring documents only. The root is never in that set.
    interfaces.push({
      ...row,
      documentIds: row.documentIds.filter((id) => id === documentId || !approvedIds || approvedIds.has(id)),
      source: label(row.sourceId),
      target: label(row.targetId),
      requirements: codes('requirement', row.requirementIds, resources.requirements),
      tests: codes('testcase', row.testIds, resources.tests),
    });
  }
  return { interfaces, scope };
}
