import { Prisma } from '@prisma/client';
import { componentKeyOf, REQUIREMENT_COMPONENTS, TEST_COMPONENTS } from './dataModel.js';
import { allowedTypes, permits } from './permissions.js';

const S = Prisma.sql;
export const HAZARD_AUDIT_TYPES = Object.freeze(['hazard', 'hazard-log']);

export function hazardAuditReadScope(perms) {
  const canRead = (component) => permits(perms, 'read', component);
  return {
    requirementTypes: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
    components: [...REQUIREMENT_COMPONENTS, ...TEST_COMPONENTS].filter(canRead),
  };
}

/** Serialize a server-checked endpoint binding at event time. */
export function hazardEndpointAuditValue(link, endpoint) {
  return {
    entityType: link.entityType,
    entityId: link.entityId,
    kind: link.kind,
    permissionComponent: componentKeyOf(link.entityType, endpoint.type),
  };
}

export const nonHazardAuditRow = () =>
  S`(a."entityType" IS DISTINCT FROM 'hazard' AND a."entityType" IS DISTINCT FROM 'hazard-log')`;

// Exact bounded grammars for the server-written historical and current JSON
// tuples. A malformed historical value has no fallback to today's component.
const ENDPOINT_TUPLE =
  '^[{]"entityType":"(requirement|testcase)","entityId":"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})","kind":"(mitigation|related)"(?:,"permissionComponent":"(req-user|req-system|req-subsystem|test-acceptance|test-system|test-subsystem)")?[}]$';

function linkEndpointVisible(hazards) {
  // A legacy tuple lacks its capture component. Require every component in
  // the family within both the original and the current access scope.
  const frozen = (family) => S`(CASE WHEN binding.parts[4] IS NULL THEN ${family}::text[] <@ reader.components
    ELSE binding.parts[4] = ANY(${family}::text[]) AND binding.parts[4] = ANY(reader.components) END)`;
  return S`EXISTS (
    SELECT 1 FROM (SELECT regexp_match(
      LEFT(CASE a.action WHEN 'HAZARD_LINK' THEN a."newValue" ELSE a."oldValue" END, 201),
      ${ENDPOINT_TUPLE}
    ) AS parts) binding
    WHERE (binding.parts[1] = 'requirement' AND ${frozen(REQUIREMENT_COMPONENTS)}
      AND EXISTS (SELECT 1 FROM "Requirement" r WHERE r."projectId" = a."projectId" AND r.id = binding.parts[2]
        AND r."deletedAt" IS NULL AND r."clearanceLevel" <= reader.level AND r.type = ANY(${hazards.requirementTypes}::text[])
        AND gitsis_what_if_component(r."projectId", 'requirement', r.type) = ANY(reader.components)))
      OR (binding.parts[1] = 'testcase' AND binding.parts[3] = 'related' AND ${frozen(TEST_COMPONENTS)}
        AND EXISTS (SELECT 1 FROM "TestCase" t WHERE t."projectId" = a."projectId" AND t.id = binding.parts[2]
          AND t."deletedAt" IS NULL AND t."clearanceLevel" <= reader.level AND t.type = ANY(${hazards.testTypes}::text[])
          AND gitsis_what_if_component(t."projectId", 'testcase', t.type) = ANY(reader.components)))
  )`;
}

/** Conjoin before audit predicates, paging, counts, actor lookup and export. */
export function hazardAuditVisible(scope) {
  const { hazards, actorId, projectId, level, tokenVersion, expiresAt } = scope;
  if (
    hazards?.enabled !== true ||
    !hazards.requirementTypes.length ||
    !actorId ||
    !projectId ||
    !Number.isInteger(tokenVersion) ||
    !Number.isFinite(expiresAt)
  )
    return nonHazardAuditRow();
  // A retained report reader keeps the request's initial ceiling, but
  // reevaluates current membership, authorization and source records each page.
  // 2.3: uye olmayan Yonetici ('yonetici' sistem rolu) proje erisim denetimindeki kuralla okur.
  return S`(${nonHazardAuditRow()} OR EXISTS (
    SELECT 1 FROM "Project" p JOIN "User" u ON u.id = ${actorId}
    LEFT JOIN "ProjectMember" m ON m."projectId" = p.id AND m."userId" = u.id
    JOIN "SystemRole" role ON role.key = COALESCE(m."roleKey", u."roleKey")
    CROSS JOIN LATERAL (
      SELECT ${level}::int AS level, ARRAY(
        SELECT c.key FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(role.permissions->'read'->'components') = 'array'
            THEN role.permissions->'read'->'components' ELSE '[]'::jsonb END
        ) c(key) WHERE c.key = ANY(${hazards.components}::text[])
      ) AS components
    ) reader
    WHERE a."entityType" IN ('hazard', 'hazard-log')
      AND p.id = a."projectId" AND p.id = ${projectId} AND p."hazardsEnabled" AND u.id = ${actorId}
      AND (m.id IS NOT NULL OR u."roleKey" = 'yonetici')
      AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' AND role.key <> 'admin' AND role."isActive"
      AND (u."authProvider" IS DISTINCT FROM 'local' OR NOT u."mustChangePassword")
      AND u."tokenVersion" = ${tokenVersion} AND statement_timestamp() < to_timestamp(${expiresAt})
      AND role.permissions->'read'->>'enabled' = 'true' AND a."clearanceLevel" <= reader.level
      AND gitsis_what_if_grants(p.id, 'requirement', reader.components) && ${hazards.requirementTypes}::text[]
      AND ((a."entityType" = 'hazard-log' AND (
        a.action <> 'EXPORT' OR a.field IS NULL OR a.field NOT IN ('hazard-log-xlsx', 'hazard-log-docx')
        OR (a.field = 'hazard-log-xlsx' AND a."newValue" = '{"format":"xlsx"}')
        OR (a.field = 'hazard-log-docx' AND a."newValue" = '{"format":"docx"}')
      )) OR (
        a."entityType" = 'hazard' AND EXISTS (SELECT 1 FROM "Hazard" h WHERE h."projectId" = a."projectId" AND h.id = a."entityId"
          AND h."deletedAt" IS NULL AND h."clearanceLevel" <= reader.level)
        AND (a.action NOT IN ('HAZARD_LINK', 'HAZARD_UNLINK') OR ${linkEndpointVisible(hazards)})
        AND (a.field IS NULL OR a.field NOT LIKE 'hazard-thread:%' OR EXISTS (
          SELECT 1 FROM "CommentThread" t WHERE t."projectId" = a."projectId" AND t."entityType" = 'hazard'
            AND t."entityId" = a."entityId" AND t.id = substring(a.field FROM length('hazard-thread:') + 1)
            AND t."clearanceLevel" <= reader.level))
        AND (a.field IS NULL OR a.field NOT LIKE 'hazard-evidence:%' OR EXISTS (
          SELECT 1 FROM "Attachment" e JOIN "ProjectDocument" d ON d.id = e."documentId" AND d."projectId" = e."projectId"
            WHERE e."projectId" = a."projectId" AND e."entityType" = 'hazard' AND e."entityId" = a."entityId"
              AND e.id = substring(a.field FROM length('hazard-evidence:') + 1)
              AND e."clearanceLevel" <= reader.level AND d."clearanceLevel" <= reader.level))
        AND (a.action <> 'EXPORT' OR a.field IS NULL OR a.field NOT IN ('hazard-impact-xlsx', 'hazard-impact-docx')
          OR a."newValue" IN ('{"format":"xlsx"}', '{"format":"docx"}'))
      ))
  ))`;
}
