import { Prisma } from '@prisma/client';

// Only existence checks cross the operation's visibility boundary. An invisible
// reference must stop the whole batch without disclosing its identity or count.
const entityReferences = [
  'Comment',
  'CommentThread',
  'ChangeProposal',
  'ChangeRequestTarget',
  'ReviewItem',
  'ReviewFinding',
  'Attachment',
  'DefectLink',
  'HazardLink',
  'ExternalIdentity',
  'ExternalLink',
  'IntegrationJob',
  'WhatIfOperation',
  'WhatIfDependency',
  'WhatIfAnalysisRef',
  'WhatIfPublicationRef',
  'WorkflowTransition',
  'QualityFinding',
  'QualityWaiver',
  'Watch',
  'UserFavorite',
];

export async function lockImportRows(tx, pid, m) {
  if (m.documentId)
    await tx.$queryRaw`SELECT id FROM "Document" WHERE "projectId"=${pid} AND id=${m.documentId} FOR UPDATE`;
  if (m.nodeIds.length)
    await tx.$queryRaw`SELECT id FROM "DocumentNode" WHERE "projectId"=${pid}
      AND id=ANY(${[...m.nodeIds, ...m.parentIds]}::text[]) ORDER BY id FOR UPDATE`;
  if (m.requirementIds.length)
    await tx.$queryRaw`SELECT id FROM "Requirement" WHERE "projectId"=${pid}
      AND id=ANY(${m.requirementIds}::text[]) ORDER BY id FOR UPDATE`;
  if (m.testIds.length)
    await tx.$queryRaw`SELECT id FROM "TestCase" WHERE "projectId"=${pid}
      AND id=ANY(${m.testIds}::text[]) ORDER BY id FOR UPDATE`;
}

async function hasTextReferences(tx, pid, ids) {
  const [result] = await tx.$queryRaw`
    WITH sources(body) AS (
      SELECT description FROM "Requirement" WHERE "projectId"=${pid} AND "deletedAt" IS NULL
      UNION ALL SELECT concat_ws(' ', description, preconditions, steps::text, attributes::text) FROM "TestCase"
        WHERE "projectId"=${pid} AND "deletedAt" IS NULL
      UNION ALL SELECT body FROM "DocumentNode" WHERE "projectId"=${pid}
    )
    SELECT EXISTS (
      SELECT 1 FROM sources s,
        LATERAL regexp_matches(replace(s.body, chr(92), ''), 'data-(?:item|doc|node)-id=["'']([^"'']+)["'']', 'gi') AS refs(parts)
      WHERE lower(refs.parts[1])=ANY(${ids}::text[])
    ) AS found`;
  return result.found;
}

export async function dependencyBlock(tx, batch, state) {
  const { projectId: pid, manifest: m, kind } = batch;
  const docId = m.documentId;
  const deletingDoc = kind === 'document';
  const items = [...m.requirementIds, ...m.testIds];
  const ids = [...items, ...m.nodeIds, ...state.links.map((link) => link.id)];
  if (deletingDoc) ids.push(docId);
  const protectedIds = docId && !deletingDoc ? [...ids, docId] : ids;
  const parents = state.nodes.map((n) => n.parentNodeId).filter(Boolean);
  const [guards] = await tx.$queryRaw`
    SELECT
      EXISTS (SELECT 1 FROM "EditLock" WHERE "projectId"=${pid} AND "expiresAt">now()
        AND "entityId"=ANY(${[...protectedIds, ...parents]}::text[])) AS locked,
      (EXISTS (SELECT 1 FROM "ProjectSnapshot" WHERE "projectId"=${pid}
         AND ("documentId"=${docId} OR "documentIds" @> jsonb_build_array(${docId}::text)))
       OR EXISTS (SELECT 1 FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id=i."snapshotId"
         WHERE s."projectId"=${pid} AND (i."entityId"=ANY(${protectedIds}::text[])
           OR (i."entityType" IN ('link','externalLink') AND
              (i.data->>'fromId'=ANY(${items}::text[]) OR i.data->>'toId'=ANY(${items}::text[])))))) AS baseline,
      (EXISTS (SELECT 1 FROM "Approval" WHERE "projectId"=${pid} AND "entityId"=ANY(${protectedIds}::text[]))
       OR EXISTS (SELECT 1 FROM "DocumentApprovalRound" WHERE "documentId"=${docId})
       OR EXISTS (SELECT 1 FROM "DocumentPendingChange" WHERE "documentId"=${docId})
       OR EXISTS (SELECT 1 FROM "ApprovalDeadline" WHERE "projectId"=${pid} AND "targetId"=ANY(${protectedIds}::text[]))
       OR EXISTS (SELECT 1 FROM "ApprovalDelegation" WHERE "documentId"=${docId})
       OR EXISTS (SELECT 1 FROM "QdmsProcess" WHERE "documentId"=${docId})) AS approval,
      (EXISTS (SELECT 1 FROM "DocumentNode" WHERE
         ("requirementId"=ANY(${items}::text[]) OR "testCaseId"=ANY(${items}::text[])
          OR "parentNodeId"=ANY(${m.nodeIds}::text[]) OR (${deletingDoc} AND "documentId"=${docId}))
         AND NOT id=ANY(${m.nodeIds}::text[]))
       OR EXISTS (SELECT 1 FROM "Requirement" WHERE "parentId"=ANY(${items}::text[])
         AND NOT id=ANY(${items}::text[]))
       OR EXISTS (SELECT 1 FROM "TraceabilityLink" WHERE "projectId"=${pid}
         AND ("fromId"=ANY(${items}::text[]) OR "toId"=ANY(${items}::text[]))
         AND NOT id=ANY(${state.links.map((link) => link.id)}::text[]))) AS linked`;
  if (guards.locked) return 'locked';
  if (guards.approval) return 'approval';
  if (guards.baseline) return 'baseline';
  if (guards.linked) return 'linked';

  if (docId) {
    const [doc] = await tx.$queryRaw`SELECT
      EXISTS (SELECT 1 FROM "ReviewCampaign" WHERE "documentId"=${docId} OR "scopeNodeIds" && ${m.nodeIds}::text[])
      OR EXISTS (SELECT 1 FROM "RoundTripExport" WHERE "documentId"=${docId})
      OR EXISTS (SELECT 1 FROM "FileIntentLink" WHERE "headingId"=ANY(${m.nodeIds}::text[])
        OR (${deletingDoc} AND "documentId"=${docId}))
      OR EXISTS (SELECT 1 FROM "AuditPackage" WHERE "projectId"=${pid} AND ${docId}=ANY("documentIds"))
      OR EXISTS (SELECT 1 FROM "IngestionProposal" WHERE "projectId"=${pid} AND id IS DISTINCT FROM ${m.proposalId}
        AND ("previousDocumentId"=${docId} OR "targetDocumentId"=${docId}) AND status <> 'discarded' AND summary->>'undoneAt' IS NULL
        AND (${deletingDoc} OR "createdAt">=${batch.createdAt}))
      OR (${deletingDoc} AND (
        EXISTS (SELECT 1 FROM "Document" WHERE "parentDocumentId"=${docId})
        OR EXISTS (SELECT 1 FROM "DocumentLink" WHERE "fromDocumentId"=${docId} OR "toDocumentId"=${docId})
        OR EXISTS (SELECT 1 FROM "ComponentDocument" WHERE "documentId"=${docId})
        OR EXISTS (SELECT 1 FROM "DocumentMapPosition" WHERE "documentId"=${docId})
        OR (${Boolean(m.createdTypeId)} AND (
          EXISTS (SELECT 1 FROM "DocumentTemplate" WHERE "projectId"=${pid} AND "typeKey"=${state.document.typeKey})
          OR EXISTS (SELECT 1 FROM "Document" WHERE "projectId"=${pid} AND "typeKey"=${state.document.typeKey} AND id<>${docId})
        ))
      )) AS linked`;
    if (doc.linked) return 'linked';
  }

  return (await referencedElsewhere(tx, pid, ids)) ? 'linked' : null;
}

/** Kayitlara baska bir yerden bagli bir sey var mi? Yorum, kusur, test kosumu, metin ici atif ve benzeri. */
export async function referencedElsewhere(tx, pid, ids) {
  // Table names are fixed here, never supplied by the caller or the manifest.
  const referenced = entityReferences.map(
    (name) => Prisma.sql`EXISTS (
    SELECT 1 FROM ${Prisma.raw('"' + name + '"')} WHERE "projectId"=${pid} AND "entityId"=ANY(t.ids)
  )`,
  );
  const [other] = await tx.$queryRaw`SELECT
    ${Prisma.join(referenced, ' OR ')}
    OR EXISTS (SELECT 1 FROM "WhatIfOperationRef" WHERE "entityId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "TestRun" WHERE "testCaseId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "TestResultImportBatch" WHERE "projectId"=${pid} AND "testCaseIds" && t.ids)
    OR EXISTS (SELECT 1 FROM "TestPlanItem" WHERE "testCaseId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "Defect" WHERE "testCaseId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "TestCaseAssignee" WHERE "testCaseId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "RequirementAssignee" WHERE "requirementId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "ComplianceRecord" WHERE "requirementId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "RequirementVerificationActivity" WHERE "requirementId"=ANY(t.ids))
    OR EXISTS (SELECT 1 FROM "ChangeRequestImpact" WHERE "projectId"=${pid} AND "itemIds" && t.ids)
    OR EXISTS (SELECT 1 FROM "ReviewRecord" WHERE "projectId"=${pid} AND "entityIds" && t.ids)
    OR EXISTS (SELECT 1 FROM "SuspectCause" WHERE "projectId"=${pid} AND ("originId"=ANY(t.ids) OR "linkId"=ANY(t.ids)))
    OR EXISTS (SELECT 1 FROM "QualityCandidateFinding" WHERE "projectId"=${pid}
      AND ("aId"=ANY(t.ids) OR "bId"=ANY(t.ids) OR "documentId"=ANY(t.ids)
        OR "aPlacementId"=ANY(t.ids) OR "bPlacementId"=ANY(t.ids)))
    OR EXISTS (SELECT 1 FROM "ProjectBackgroundJobItem" i JOIN "ProjectBackgroundJob" j ON j.id=i."jobId"
      WHERE j."projectId"=${pid} AND i."entityId"=ANY(t.ids) AND j.state IN ('queued','running'))
    AS linked FROM (SELECT ${ids}::text[] AS ids) t`;
  return other.linked || (await hasTextReferences(tx, pid, ids));
}
