import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { permits } from './permissions.js';
import { lockMap } from './editLocks.js';
import { assertDocumentWorkflowAllowsEdit } from './workflowRoutes.js';
import { stable } from './docBaselineCapture.js';

export const isOutlineDelete = (op) => op.kind === 'delete' && op.target?.entityType === 'documentNode';
export function outlineSource(pid) {
  return Prisma.sql`SELECT n.id,concat_ws(' ',d.code,n."clauseNo") AS code,COALESCE(n.heading,n."clauseNo",n.kind) AS title,n.version,n.kind
 FROM "DocumentNode" n JOIN "Document" d ON d.id=n."documentId" AND d."projectId"=n."projectId" WHERE n."projectId"=${pid}`;
}
export async function loadOutlines(tx, pid, ops, a) {
  const roots = [...new Set(ops.filter((o) => o.target?.entityType === 'documentNode').map((o) => o.target.entityId))];
  const outlines = new Map();
  if (!roots.length) return outlines;
  const rows = await tx.$queryRaw`WITH RECURSIVE tree(root,id) AS (
   SELECT n.id,n.id FROM "DocumentNode" n WHERE n."projectId"=${pid} AND n.id=ANY(${roots}::text[])
   UNION SELECT tree.root,c.id FROM tree JOIN "DocumentNode" c ON c."parentNodeId"=tree.id AND c."projectId"=${pid})
 SELECT tree.root,n.id,n.kind,n.version,n."sortKey",n."documentId",n."parentNodeId",n."requirementId",n."testCaseId",n."clearanceLevel",d."workflowState",d."typeKey",
 scope.allowed,CASE WHEN scope.allowed THEN COALESCE(n.heading,n."clauseNo",n.kind) END AS title,CASE WHEN scope.allowed THEN concat_ws(' ',d.code,n."clauseNo") END AS code
 FROM tree JOIN "DocumentNode" n ON n.id=tree.id JOIN "Document" d ON d.id=n."documentId" AND d."projectId"=${pid}
 CROSS JOIN LATERAL(SELECT gitsis_what_if_readable(${pid},'documentNode',n.id,${a.level}::int,${a.requirement}::text[],${a.testcase}::text[]) AS allowed) scope
 ORDER BY tree.root,n.id FOR SHARE OF d,n`;
  const locks = await lockMap(tx, pid, 'documentNode', roots);
  for (const id of roots) {
    const members = rows.filter((n) => n.root === id);
    const root = members.find((n) => n.id === id);
    if (!root) continue;
    const facts = members.map((n) => [
      n.id,
      n.kind,
      n.version,
      n.sortKey,
      n.documentId,
      n.parentNodeId,
      n.requirementId,
      n.testCaseId,
      n.clearanceLevel,
    ]);
    const hash = createHash('sha256').update(stable(facts)).digest('hex');
    const lock = locks.get(id);
    let blocked =
      !permits(a.permissions, 'manage_documents') ||
      members.some((n) => !n.allowed) ||
      (lock && lock.userId !== a.actor);
    if (!blocked && root.workflowState) {
      try {
        await assertDocumentWorkflowAllowsEdit(
          tx,
          pid,
          { id: root.documentId, typeKey: root.typeKey, workflowState: root.workflowState },
          a.request,
        );
      } catch (error) {
        if (!['WORKFLOW_LOCKED', 'WORKFLOW_STATE_ROLE'].includes(error.code)) throw error;
        blocked = true;
      }
    }
    outlines.set(id, { root, members, hash, blocked: Boolean(blocked) });
  }
  return outlines;
}
export function outlineDecisions(ops, graph, stale) {
  const removed = new Set(),
    results = new Map();
  for (const op of ops.filter((o) => o.target?.entityType === 'documentNode')) {
    const id = op.target.entityId;
    if (removed.has(id)) {
      results.set(op.operationId, { status: 'BLOCKED', blockers: ['DEPENDENCY_BLOCKED'] });
      continue;
    }
    if (!isOutlineDelete(op)) continue;
    const tree = graph.outlines.get(id);
    let status = 'READY',
      blockers = [];
    if (stale.has(op.operationId) || tree?.root.version !== op.target.baseVersion) {
      status = 'STALE';
      blockers = ['STALE'];
    } else if (!tree?.root.allowed || tree.blocked) {
      status = 'BLOCKED';
      blockers = ['TARGET_BLOCKED'];
    }
    const members = tree?.members.filter((n) => !removed.has(n.id)) ?? [];
    if (status === 'READY') for (const n of members) removed.add(n.id);
    results.set(op.operationId, { status, blockers, members });
  }
  return results;
}
