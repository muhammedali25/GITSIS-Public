import { Prisma } from '@prisma/client';
import { contentHashSql, contentKeySql, legacyContentHashSql, TEST_CONTENT_FIELDS } from './testRuns.js';

// Test definitions are projected as ordinary SQL rows; no test or run is updated.
// Same rule as testRuns.runCurrentSql: the format-free key, or either recorded hash format.
export async function applyRunImpact(tx, pid, access, operations, nodes, pins) {
  const changes = new Map();
  for (const op of operations) {
    if (op.status !== 'READY' || op.target.entityType !== 'testcase' || !TEST_CONTENT_FIELDS.includes(op.field))
      continue;
    const fields = changes.get(op.target.entityId) ?? {};
    fields[op.field] = op.proposedValue;
    changes.set(op.target.entityId, fields);
  }
  if (!changes.size) return;
  const inputs = Prisma.join(
    [...changes].map(([id, fields]) => Prisma.sql`(${id}::text,${JSON.stringify(fields)}::jsonb)`),
  );
  const results = await tx.$queryRaw`WITH inputs(id,fields) AS(VALUES ${inputs}), comparisons AS (
    SELECT t.id,${contentHashSql('t')} AS actual,${legacyContentHashSql('t')} AS historical,
      ${contentHashSql('virt')} AS projected,${legacyContentHashSql('virt')} AS projected_legacy,
      ${contentKeySql('t')} AS actual_key,${contentKeySql('virt')} AS projected_key
    FROM inputs q JOIN "TestCase" t ON t."projectId"=${pid} AND t.id=q.id CROSS JOIN LATERAL (SELECT
      COALESCE(q.fields->>'title',t.title) AS title,COALESCE(q.fields->>'description',t.description) AS description,
      COALESCE(q.fields->>'preconditions',t.preconditions) AS preconditions,COALESCE(q.fields->>'verificationMethod',t."verificationMethod") AS "verificationMethod",t.steps,t.attributes) virt)
    SELECT c.id,previous.id AS previous,upcoming.id AS upcoming FROM comparisons c
    LEFT JOIN LATERAL (SELECT run.id FROM "TestRun" run WHERE run."projectId"=${pid} AND run."testCaseId"=c.id
      AND (run."contentKey"=c.actual_key OR run."contentHash" IN (c.actual,c.historical)) AND gitsis_what_if_analysis_readable(${pid},'run',run.id,${access.level}::int,${access.requirement}::text[],${access.testcase}::text[],${access.components}::text[]) ORDER BY run.seq DESC LIMIT 1) previous ON true
    LEFT JOIN LATERAL (SELECT run.id FROM "TestRun" run WHERE run."projectId"=${pid} AND run."testCaseId"=c.id
      AND (run."contentKey"=c.projected_key OR run."contentHash" IN (c.projected,c.projected_legacy)) AND gitsis_what_if_analysis_readable(${pid},'run',run.id,${access.level}::int,${access.requirement}::text[],${access.testcase}::text[],${access.components}::text[]) ORDER BY run.seq DESC LIMIT 1) upcoming ON true`;
  for (const row of results) {
    for (const id of [row.previous, row.upcoming].filter(Boolean)) pins.set(`run:${id}`, { kind: 'run', id });
    const node = nodes.get(`testcase:${row.id}`);
    node.runsInvalidated = Boolean(row.previous && !row.upcoming);
    node.rerunNeeded ||= node.runsInvalidated;
  }
}
