import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { withAccessScope } from './access.js';
import { bad, authorNameOf } from './chainCommon.js';
import { setCurrentModel } from './dataModel.js';
import { permits } from './permissions.js';
import { accessFor, requestAfterLock } from './whatIfAccess.js';
import { currentScope, editSource, identity } from './whatIfFields.js';
import { snapshotRow } from './changeRequests.js';
import { projectImpact } from './whatIfAnalysis.js';
import { impactProjection } from './whatIfConvert.js';
import { assertPublishedChangeAccess } from './whatIfPublication.js';

// Re-running the ordinary CR analysis after conversion may discover new sources.
// Give that capture its own disclosure scope and keep earlier snapshots independent.
export async function publishedImpact(tx, req, pid, cr, params, persist, seq) {
  await tx.$executeRawUnsafe('SET LOCAL jit = off');
  const fresh = await requestAfterLock(tx, req, pid);
  return withAccessScope(fresh.auth.clearanceLevel, async () => {
    const a = await accessFor(tx, fresh, pid);
    setCurrentModel(a.model);
    await assertPublishedChangeAccess(tx, pid, cr.id, a.actor, a.level);
    if (persist && cr.ownerId !== a.actor && !permits(a.permissions, 'manage_change_requests'))
      throw bad('Yönetici yetkisi gerekli.', 403, 'PERMISSION_DENIED');
    const snapshot = persist ? null : await snapshotRow(cr, seq, tx);
    params = snapshot?.data.params ?? params;
    const targets = await tx.changeRequestTarget.findMany({
      where: { projectId: pid, changeRequestId: cr.id },
      select: { entityType: true, entityId: true },
    });
    const ops = [],
      byKey = {};
    for (const entity of ['requirement', 'testcase', 'documentNode']) {
      const ids = targets.filter((t) => t.entityType === entity).map((t) => t.entityId);
      if (!ids.length) continue;
      const rows =
        await tx.$queryRaw`SELECT x.id,x.code,x.title,x.version,x.kind FROM (${editSource(entity, pid)}) x WHERE x.id=ANY(${ids}::text[]) AND ${currentScope(pid, entity, a)}`;
      for (const row of rows) {
        const target = { entityType: entity, entityId: row.id, baseVersion: row.version };
        byKey[identity(target)] = row;
        ops.push({
          operationId: identity(target),
          kind: 'impact_origin',
          field: null,
          target,
          status: 'READY',
          blockers: [],
          contentChange: true,
        });
      }
    }
    const projected = await projectImpact(tx, pid, { planVersion: 1, operations: ops, targets: byKey }, a, ops, {
      direction: params.direction,
      maxDepth: params.depth,
      linkTypes: params.linkTypes,
    });
    const data = impactProjection(projected.data, params);
    if (persist) {
      const [parent] =
        await tx.$queryRaw`SELECT "publicationId" FROM "WhatIfPublishedArtifact" WHERE "projectId"=${pid} AND "changeRequestId"=${cr.id}`;
      const publication = randomUUID();
      await tx.$executeRaw`INSERT INTO "WhatIfPublication" (id,"projectId") VALUES(${publication},${pid})`;
      await tx.$executeRaw`INSERT INTO "WhatIfPublicationRef" ("projectId","publicationId",kind,"entityId","sourceType","sourceComponent","clearanceLevel")
        SELECT "projectId",${publication},kind,"entityId","sourceType","sourceComponent","clearanceLevel" FROM "WhatIfPublicationRef" WHERE "projectId"=${pid} AND "publicationId"=${parent.publicationId}`;
      const refs = [...projected.pins.values()];
      if (refs.length)
        await tx.$queryRaw`SELECT gitsis_what_if_pin_published(${pid},${publication},k,id) FROM (VALUES ${Prisma.join(refs.map((r) => Prisma.sql`(${r.kind}::text,${r.id}::text)`))}) x(k,id) ORDER BY k,id`;
      await tx.$queryRaw`SELECT set_config('gitsis.what_if_impact_scope',${JSON.stringify({ cr: cr.id, parent: parent.publicationId, publication })},true)`;
    }
    return { snapshot, data, actorName: await authorNameOf(fresh, tx) };
  });
}
