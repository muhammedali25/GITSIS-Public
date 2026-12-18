import { STATUS, VERIFICATION_METHOD } from './constants.js';
import { getModel } from './dataModel.js';
import { permits } from './permissions.js';
import { resolveProjectRole } from './projectRoles.js';
import { activityRequirementVisible } from './verificationActivityAccess.js';

// A requirement may plan several methods ("T,A"): every planned family counts, and tests whose
// method is among the planned ones take part. C (certificate of conformance) has no test method.
// "Participates" depends on the planned family having activity history, even if
// every activity is stale. The calling cascade retains its legacy branch for
// all other requirements.
export async function plannedActivityStatuses(db, projectId, verificationLinkTypes) {
  return db.$queryRaw`
    WITH planned AS MATERIALIZED (
      SELECT r.id, r.text_id, r."clearanceLevel", r.status AS "from", string_to_array(r."plannedVerificationMethod", ',') AS families,
        gitsis_verification_requirement_hash(to_jsonb(r)) AS hash
      FROM "Requirement" r
      WHERE r."projectId" = ${projectId} AND r."deletedAt" IS NULL
        AND string_to_array(r."plannedVerificationMethod", ',') && ARRAY['A', 'I', 'D', 'C']
        AND EXISTS (
          SELECT 1 FROM "RequirementVerificationActivity" a
          WHERE a."projectId" = r."projectId" AND a."requirementId" = r.id AND a.family = ANY(string_to_array(r."plannedVerificationMethod", ','))
        )
    ), latest_by_type AS (
      SELECT DISTINCT ON (a."requirementId", a."activityTypeKey") a."requirementId" AS id, a.result,
        (a."hashVersion" = 1 AND a."contentHash" = p.hash) AS current
      FROM planned p JOIN "RequirementVerificationActivity" a
        ON a."projectId" = ${projectId} AND a."requirementId" = p.id AND a.family = ANY(p.families)
      ORDER BY a."requirementId", a."activityTypeKey", current DESC, a.seq DESC
    ), activity_totals AS (
      SELECT id, count(*) AS participating,
        count(*) FILTER (WHERE current AND result = 'Passed') AS passed,
        bool_or(current AND result = 'Failed') AS failed
      FROM latest_by_type GROUP BY id
    ), tests AS (
      SELECT p.id, l."isSuspect", t."verificationStatus" AS result,
        t."verificationMethod" = ANY(ARRAY(
          SELECT CASE f
            WHEN 'T' THEN ${VERIFICATION_METHOD.TEST}
            WHEN 'A' THEN ${VERIFICATION_METHOD.ANALYSIS}
            WHEN 'I' THEN ${VERIFICATION_METHOD.INSPECTION}
            WHEN 'D' THEN ${VERIFICATION_METHOD.DEMONSTRATION}
          END FROM unnest(p.families) f
        )) AS same_method
      FROM planned p
      JOIN "TraceabilityLink" l ON l."projectId" = ${projectId}
        AND l."fromId" = p.id AND l.type = ANY(${verificationLinkTypes}::text[])
      JOIN "TestCase" t ON t."projectId" = l."projectId" AND t.id = l."toId" AND t."deletedAt" IS NULL
    ), test_totals AS (
      SELECT id, count(*) FILTER (WHERE same_method) AS participating,
        count(*) FILTER (WHERE same_method AND result = 'Passed' AND NOT "isSuspect") AS passed,
        bool_or(result = 'Failed') AS failed
      FROM tests GROUP BY id
    )
    SELECT p.id, p.text_id, p."clearanceLevel", p."from",
      CASE
        WHEN a.failed OR t.failed THEN ${STATUS.REJECTED}
        WHEN a.passed = a.participating AND COALESCE(t.passed = t.participating, TRUE) THEN ${STATUS.APPROVED}
        ELSE ${STATUS.IN_REVIEW}
      END AS "to"
    FROM planned p JOIN activity_totals a ON a.id = p.id LEFT JOIN test_totals t ON t.id = p.id`;
}

// An HTTP caller receives a count of readable activity-based requirement
// transitions. System callers and legacy counts keep the existing contract.
export async function readableActivityTransitionCount(db, projectId, actor, callerLevel, ids) {
  const access = await resolveProjectRole(db, projectId, actor);
  if (!access?.user.isActive || access.user.roleKey === 'admin' || !permits(access.permissions, 'read')) return 0;
  const model = await getModel(db, projectId);
  const components = access.permissions.read.components;
  if (!Array.isArray(components) || !components.length) return 0;
  const scope = {
    projectId,
    actorId: actor,
    level: callerLevel,
    components,
    types: model.requirementTypes().filter((type) => components.includes(model.componentKeyOf('requirement', type))),
  };
  const [row] = await db.$queryRaw`SELECT COUNT(*)::int AS count FROM "Requirement" r
    WHERE r.id = ANY(${ids}::text[]) AND ${activityRequirementVisible(scope)}`;
  return row.count;
}
