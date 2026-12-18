import {
  activityReadScope,
  activityRequirementVisible,
  activitySourceJoins,
  activityVisible,
} from './verificationActivityAccess.js';
import { getModel } from './dataModel.js';
import { allowedTypes } from './permissions.js';

// The completeness projection contains only a boolean. Details are ranked
// separately after the same scope checks used by the result and audit routes.
export async function loadVerificationActivityCoverage(db, req, requirementIds, perms) {
  if (!requirementIds.length) return new Map();
  const scope = activityReadScope(req, perms);
  const nativeTypes = allowedTypes(perms, 'read', 'testcase');
  const verificationLinkTypes = (await getModel(db, scope.projectId)).verificationLinkTypes;
  const rows = await db.$queryRaw`
    WITH planned AS MATERIALIZED (
      SELECT r.id, string_to_array(r."plannedVerificationMethod", ',') AS families,
        gitsis_verification_requirement_hash(to_jsonb(r)) AS hash
      FROM "Requirement" r
      WHERE r.id = ANY(${requirementIds}::text[]) AND ${activityRequirementVisible(scope)}
        AND string_to_array(r."plannedVerificationMethod", ',') && ARRAY['A', 'I', 'D', 'C']
        AND EXISTS (
          SELECT 1 FROM "RequirementVerificationActivity" v
          WHERE v."projectId" = r."projectId" AND v."requirementId" = r.id AND v.family = ANY(string_to_array(r."plannedVerificationMethod", ','))
        )
    ), readable_activity AS (
      SELECT DISTINCT ON (v."requirementId", v."activityTypeKey")
        v."requirementId", v.id, v."activityTypeKey", v.family, v."typeNameTr", v."typeNameEn", v."recordedAt", v.result,
        (v."hashVersion" = 1 AND v."contentHash" = p.hash) AS current,
        jsonb_build_object('id', d.id, 'fileName', d."fileName") AS evidence
      FROM "RequirementVerificationActivity" v ${activitySourceJoins}
      JOIN planned p ON p.id = v."requirementId" AND v.family = ANY(p.families)
      WHERE ${activityVisible(scope)}
      ORDER BY v."requirementId", v."activityTypeKey", current DESC, v.seq DESC
    ), coverage AS (
      SELECT p.id, (
        EXISTS (
          SELECT 1 FROM "RequirementVerificationActivity" v
          JOIN "Requirement" r ON r."projectId" = v."projectId" AND r.id = v."requirementId"
          LEFT JOIN "ProjectDocument" d ON d."projectId" = v."projectId" AND d.id = v."evidenceDocumentId"
          WHERE v."projectId" = ${scope.projectId} AND v."requirementId" = p.id AND v.family = ANY(p.families)
            AND NOT COALESCE((${activityVisible(scope)}), false)
        ) OR EXISTS (
          SELECT 1 FROM "TraceabilityLink" l
          JOIN "TestCase" t ON t."projectId" = l."projectId" AND t.id = l."toId" AND t."deletedAt" IS NULL
          WHERE l."projectId" = ${scope.projectId} AND l."fromId" = p.id AND l.type = ANY(${verificationLinkTypes}::text[])
            AND (l."clearanceLevel" > ${scope.level} OR t."clearanceLevel" > ${scope.level} OR NOT (t.type = ANY(${nativeTypes}::text[])))
        )
      ) AS partial
      FROM planned p
    )
    SELECT c.id AS "requirementId", c.partial,
      v.id, v."activityTypeKey", v.family, v."typeNameTr", v."typeNameEn", v."recordedAt",
      v.result, v.current, v.evidence
    FROM coverage c LEFT JOIN readable_activity v ON v."requirementId" = c.id
    ORDER BY c.id, v."activityTypeKey"`;
  const byRequirement = new Map();
  for (const { requirementId, partial, ...activity } of rows) {
    if (!byRequirement.has(requirementId)) byRequirement.set(requirementId, { partial, activities: [] });
    if (activity.id)
      byRequirement.get(requirementId).activities.push({
        ...activity,
        verdict: activity.current ? activity.result : 'Stale',
      });
  }
  return byRequirement;
}

export function activityCoverageVerification(coverage, plannedMethod, visibleTests) {
  if (
    coverage.activities.some((activity) => activity.verdict === 'Failed') ||
    visibleTests.some((test) => test.verificationStatus === 'Failed')
  )
    return 'Failed';
  const verdicts = [
    ...coverage.activities.map((activity) => activity.verdict),
    ...visibleTests
      .filter((test) =>
        String(plannedMethod || '')
          .split(',')
          .includes(test.method),
      )
      .map((test) => (test.suspect ? 'Suspect' : test.verificationStatus)),
  ];
  if (!verdicts.includes('Passed')) return 'Not Verified';
  return !coverage.partial && verdicts.every((verdict) => verdict === 'Passed') ? 'Verified' : 'Partially Verified';
}
