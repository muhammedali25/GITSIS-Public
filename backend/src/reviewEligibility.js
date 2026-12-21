import { currentClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { allowedTypes, permits } from './permissions.js';

// Approval captures the external end of each incident trace. Project only
// the required type pairs, never endpoint identifiers, codes or titles.
async function externalTypes(db, { pid, doc, items, level }) {
  if (doc.euroOfficeHash || !items.length) return [];
  const ids = items.map((item) => item.id);
  return db.$queryRaw`
    WITH placed AS (
      SELECT COALESCE(n."requirementId", n."testCaseId") AS id
        FROM "DocumentNode" n
       WHERE n."projectId" = ${pid} AND n."documentId" = ${doc.id}
         AND n."clearanceLevel" <= ${level}
         AND COALESCE(n."requirementId", n."testCaseId") = ANY(${ids}::text[])
    ), linked AS (
      SELECT l."toId" AS id, l."clearanceLevel" AS label
        FROM "TraceabilityLink" l JOIN placed p ON p.id = l."fromId"
       WHERE l."projectId" = ${pid}
      UNION
      SELECT l."fromId", l."clearanceLevel"
        FROM "TraceabilityLink" l JOIN placed p ON p.id = l."toId"
       WHERE l."projectId" = ${pid}
    )
    SELECT DISTINCT
      CASE WHEN r.id IS NOT NULL THEN 'requirement' WHEN t.id IS NOT NULL THEN 'testcase' END AS "entityType",
      CASE WHEN GREATEST(l.label, r."clearanceLevel", t."clearanceLevel") <= ${level}
           THEN COALESCE(r.type, t.type) END AS type
      FROM linked l
      LEFT JOIN "Requirement" r ON r.id = l.id AND r."projectId" = ${pid} AND r."deletedAt" IS NULL
      LEFT JOIN "TestCase" t ON t.id = l.id AND t."projectId" = ${pid} AND t."deletedAt" IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM placed p WHERE p.id = l.id)
       AND (r.id IS NOT NULL OR t.id IS NOT NULL OR l.label > ${level})`;
}

// Call after loadContext's document access check, including under the write
// lock. This subset is for source capture only. Preserve membership, review,
// return, separation of duties and baseline grants as independent checks.
export async function localApprovalMemberIds(db, ctx) {
  const { pid, doc, items, level, members } = ctx;
  const eligible = new Set();
  if (
    !pid ||
    !doc?.id ||
    doc.projectId !== pid ||
    !isValidClearanceLevel(level) ||
    level > (currentClearance() ?? level) ||
    doc.clearanceLevel > level
  )
    return eligible;
  const required = { requirement: new Set(), testcase: new Set() };
  for (const item of items) required[item.entityType].add(item.type);
  for (const { entityType, type } of await externalTypes(db, ctx)) {
    // The full capture rejects links above the operation ceiling for everyone.
    if (!type) return eligible;
    required[entityType].add(type);
  }
  const byPermissions = new Map();
  for (const [id, { permissions }] of members) {
    if (!byPermissions.has(permissions)) {
      const readable =
        permits(permissions, 'read') &&
        Object.entries(required).every(([kind, types]) => {
          const allowed = new Set(allowedTypes(permissions, 'read', kind));
          return [...types].every((type) => allowed.has(type));
        });
      byPermissions.set(permissions, readable);
    }
    if (byPermissions.get(permissions)) eligible.add(id);
  }
  return eligible;
}
