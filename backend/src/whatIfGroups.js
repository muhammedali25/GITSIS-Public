import { Prisma } from '@prisma/client';
import { publishedSourceGate } from './whatIfPublication.js';
import { signatureRolesOf, signatureSummary } from './docBaselines.js';

const groupNames = [
  'documents',
  'customerClauses',
  'signedBaselines',
  'reviews',
  'proposals',
  'changeRequests',
  'compliance',
  'hazards',
];
const scoped = (pid, a, k, id) =>
  Prisma.sql`gitsis_what_if_analysis_readable(${pid},${k},${id},${a.level}::int,${a.requirement}::text[],${a.testcase}::text[],${a.components}::text[])`;

// Document labels are projected only after the membership and its parent are authorized. The parent record
// and its originating association are captured even when several items lead to one record.
export async function relatedGroups(tx, pid, a, affected, pins) {
  const [project] = await tx.$queryRaw`SELECT "hazardsEnabled","baselineSignatureRoles" FROM "Project" WHERE id=${pid}`;
  const groups = Object.fromEntries(groupNames.map((n) => [n, { available: true, count: 0, items: [] }]));
  const showHazards = Boolean(project.hazardsEnabled && (a.lead || a.requirement.length));
  const showCompliance = a.components.includes('req-user');
  if (!showHazards) groups.hazards = { available: false, count: null };
  if (!showCompliance) groups.compliance = { available: false, count: null };
  if (!affected.length) return groups;
  const targets = Prisma.join(affected.map((n) => Prisma.sql`(${n.entityType}::text,${n.entityId}::text)`));
  const rows =
    await tx.$queryRaw`WITH targets(k,id) AS (VALUES ${targets}), candidates(category,kind,id,root_kind,root_id,target_kind,target_id) AS (
    SELECT 'documents','document',n."documentId",'documentNode',n.id,t.k,t.id FROM targets t JOIN "DocumentNode" n ON n."projectId"=${pid} AND
      ((t.k='documentNode' AND n.id=t.id) OR (t.k='requirement' AND n."requirementId"=t.id) OR (t.k='testcase' AND n."testCaseId"=t.id))
    UNION ALL SELECT 'signedBaselines','baseline',b.id,CASE t.k WHEN 'requirement' THEN 'snapshotRequirement' WHEN 'testcase' THEN 'snapshotTest' ELSE 'snapshotNode' END,i.id,t.k,t.id FROM targets t JOIN "SnapshotItem" i ON i."entityType"=t.k AND i."entityId"=t.id
      JOIN "ProjectSnapshot" b ON b.id=i."snapshotId" AND b."projectId"=${pid} AND b."isBaseline" AND b.scope='document'
    UNION ALL SELECT 'reviews','campaign',c.id,'reviewItem',i.id,t.k,t.id FROM targets t JOIN "ReviewItem" i ON i."projectId"=${pid} AND i."entityType"=t.k AND i."entityId"=t.id AND i."removedAt" IS NULL
      JOIN "ReviewCampaign" c ON c.id=i."campaignId" AND c."projectId"=i."projectId" AND c.status IN ('draft','open','in_disposition')
    UNION ALL SELECT 'proposals','proposal',p.id,'proposal',p.id,t.k,t.id FROM targets t JOIN "ChangeProposal" p ON p."projectId"=${pid} AND p."entityType"=t.k AND p."entityId"=t.id AND p.status='open'
    UNION ALL SELECT 'changeRequests','changeRequest',c.id,'changeTarget',i.id,t.k,t.id FROM targets t JOIN "ChangeRequestTarget" i ON i."projectId"=${pid} AND i."entityType"=t.k AND i."entityId"=t.id
      JOIN "ChangeRequest" c ON c."projectId"=i."projectId" AND c.id=i."changeRequestId" AND c.status NOT IN ('closed','rejected')
    UNION ALL SELECT 'compliance','compliance',r.id,'compliance',r.id,t.k,t.id FROM targets t JOIN "ComplianceRecord" r ON ${showCompliance} AND t.k='requirement' AND r."projectId"=${pid} AND r."requirementId"=t.id
    UNION ALL SELECT 'hazards','hazard',h.id,'hazardLink',l.id,t.k,t.id FROM targets t JOIN "HazardLink" l ON ${showHazards} AND l."projectId"=${pid} AND l."entityType"=t.k AND l."entityId"=t.id
      JOIN "Hazard" h ON h."projectId"=l."projectId" AND h.id=l."hazardId" AND h."deletedAt" IS NULL
  ), authorized AS MATERIALIZED (SELECT c.*,${scoped(pid, a, Prisma.sql`root_kind`, Prisma.sql`root_id`)} AND ${publishedSourceGate(pid, Prisma.sql`kind`, Prisma.sql`id`, a.actor, a.level)} AS allowed FROM candidates c)
    SELECT a.category,a.kind,a.id,a.root_kind,a.root_id,a.target_kind,a.target_id,0::int AS masked,d.code AS document_code,d.title AS document_title
    FROM authorized a LEFT JOIN "Document" d ON a.allowed AND a.kind='document' AND d."projectId"=${pid} AND d.id=a.id
    WHERE a.allowed
    UNION ALL SELECT category,NULL,NULL,NULL,NULL,NULL,NULL,count(DISTINCT id)::int,NULL::text,NULL::text FROM authorized WHERE NOT allowed GROUP BY category
    ORDER BY category,id,target_kind,target_id,root_id`;
  const baselineIds = [...new Set(rows.filter((r) => r.kind === 'baseline').map((r) => r.id))];
  const signed = new Set();
  if (baselineIds.length) {
    const [signatories, signatures] = await Promise.all([
      tx.baselineSignatory.findMany({
        where: { projectId: pid, snapshotId: { in: baselineIds } },
        select: { snapshotId: true, meaning: true, userId: true },
      }),
      tx.baselineSignature.findMany({
        where: { projectId: pid, snapshotId: { in: baselineIds } },
        select: { snapshotId: true, meaning: true, signerId: true, decision: true },
      }),
    ]);
    const roles = signatureRolesOf(project);
    for (const id of baselineIds)
      if (
        signatureSummary(
          roles,
          signatories.filter((s) => s.snapshotId === id),
          signatures.filter((s) => s.snapshotId === id),
        ).status === 'signed'
      )
        signed.add(id);
  }
  const entries = new Map();
  for (const r of rows) {
    if (r.masked) {
      groups[r.category].redacted = r.masked;
      continue;
    }
    if (r.kind === 'baseline' && !signed.has(r.id)) continue;
    const k = `${r.kind}:${r.id}`;
    let entry = entries.get(k);
    if (!entry) {
      entry = { id: r.id, entityType: r.kind, affected: [] };
      if (r.kind === 'document') {
        entry.code = r.document_code;
        entry.title = r.document_title;
      }
      entries.set(k, entry);
      groups[r.category].items.push(entry);
    }
    if (!entry.affected.some((n) => n.entityType === r.target_kind && n.entityId === r.target_id))
      entry.affected.push({ entityType: r.target_kind, entityId: r.target_id });
    pins.set(k, { kind: r.kind, id: r.id });
    pins.set(`${r.root_kind}:${r.root_id}`, { kind: r.root_kind, id: r.root_id });
  }
  for (const node of affected.filter((n) => n.customerClause))
    groups.customerClauses.items.push({ entityType: node.entityType, id: node.entityId });
  for (const group of Object.values(groups)) if (group.available) group.count = group.items.length;
  return groups;
}

export function requirementBreakdown(data) {
  const requirements = new Map(
    data.nodes
      .filter((n) => n.entityType === 'requirement')
      .map((n) => [JSON.stringify([n.entityId ?? null, n.localKey ?? null]), n]),
  );
  const levelCounts = new Map();
  for (const n of requirements.values()) {
    const level = n.level ?? 'other';
    levelCounts.set(level, (levelCounts.get(level) ?? 0) + 1);
  }
  const byLevel = [...levelCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([level, count]) => ({ level, count }));
  const byDocument = [];
  for (const d of data.groups.documents.items) {
    const members = new Set(
      d.affected
        .filter((r) => r.entityType === 'requirement' && requirements.has(JSON.stringify([r.entityId, null])))
        .map((r) => r.entityId),
    );
    if (members.size) byDocument.push({ documentId: d.id, code: d.code, title: d.title, count: members.size });
  }
  return {
    available: true,
    partial: Boolean(data.truncated || data.redacted.total || data.groups.documents.redacted),
    byLevel,
    byDocument,
  };
}
