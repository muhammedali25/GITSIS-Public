import { audit, auditValue, bad } from './chainCommon.js';
import { assertEditableMany } from './editLocks.js';
import { allowedTypes, userPermissions } from './permissions.js';
import { documentClassFor } from './documentClassification.js';
import { collectRichRefs, loadRichContext } from './richRefs.js';
import { loadDocumentForWrite, typeView } from './specDocuments.js';
import { DOCUMENT_LINK_KINDS, syncPrimaryParentsTx, withParentResyncTx } from './documentMap.js';

const conflict = () => bad('Doküman veya bağlı kayıtlar değişti. İşlem tamamlanamadı.', 409, 'TRASH_CONFLICT');
const protectedRecord = () => bad('Bağlı veya korunan kayıtlar var. İşlem tamamlanamadı.', 409, 'DOCUMENT_IN_USE');
const unique = (ids) => [...new Set(ids.filter(Boolean))];

// Both directions matter. Never let FK actions unlink another project or remove
// an approval, a tracked change, a file assignment or a frozen source.
async function assertFree(tx, pid, ids) {
  const [used] = await tx.$queryRaw`
    SELECT 1 WHERE EXISTS (SELECT FROM "DocumentApprovalRound" WHERE "documentId" = ANY(${ids}::text[]))
      OR EXISTS (SELECT FROM "DocumentPendingChange" WHERE "documentId" = ANY(${ids}::text[]))
      OR EXISTS (SELECT FROM "QdmsProcess" WHERE "documentId" = ANY(${ids}::text[]))
      OR EXISTS (SELECT FROM "ProjectSnapshot" s WHERE s."projectId" = ${pid} AND s."isBaseline"
        AND (s."documentId" = ANY(${ids}::text[]) OR s."documentIds" ?| ${ids}::text[] OR EXISTS (
          SELECT FROM "SnapshotItem" i WHERE i."snapshotId" = s.id AND (i."entityId" = ANY(${ids}::text[])
          OR i.data->'documentIds' ?| ${ids}::text[] OR i.data->>'documentId' = ANY(${ids}::text[])))))
      OR EXISTS (SELECT FROM "AuditPackage" WHERE "projectId" = ${pid} AND "documentIds" && ${ids}::text[])`;
  if (used) throw protectedRecord();
}

async function assertDependencies(tx, pid, id, nodeIds) {
  const targets = [id, ...nodeIds];
  const [used] = await tx.$queryRaw`
    SELECT 1 WHERE EXISTS (SELECT FROM "FileIntentLink" WHERE "documentId" = ${id} OR "headingId" = ANY(${nodeIds}::text[]))
      OR EXISTS (SELECT FROM "DocumentNode" WHERE "parentNodeId" = ANY(${nodeIds}::text[]) AND "documentId" <> ${id})
      OR EXISTS (SELECT FROM "Document" d WHERE d."parentDocumentId" = ${id} AND
        (d."projectId" <> ${pid} OR NOT EXISTS (SELECT FROM "DocumentLink" l WHERE l."fromDocumentId" = d.id
          AND l."toDocumentId" = ${id} AND l.kind IN ('satisfies','verifies'))))
      OR EXISTS (SELECT FROM "IngestionProposal" WHERE "previousDocumentId" = ${id} OR "targetDocumentId" = ${id})
      OR EXISTS (SELECT FROM "ReviewCampaign" WHERE "documentId" = ${id})
      OR EXISTS (SELECT FROM "RoundTripExport" WHERE "documentId" = ${id})
      OR EXISTS (SELECT FROM "CommentThread" WHERE "entityId" = ANY(${targets}::text[]))
      OR EXISTS (SELECT FROM "ChangeProposal" WHERE "entityId" = ANY(${targets}::text[]))
      OR EXISTS (SELECT FROM "ChangeRequestTarget" WHERE "entityId" = ANY(${targets}::text[]))
      OR EXISTS (SELECT FROM "Attachment" WHERE "entityId" = ANY(${targets}::text[]))
      OR EXISTS (SELECT FROM "ReviewItem" WHERE "entityId" = ANY(${targets}::text[]))
      OR EXISTS (
        SELECT FROM (
          SELECT description AS html FROM "Requirement" WHERE "projectId" = ${pid}
          UNION ALL SELECT description FROM "TestCase" WHERE "projectId" = ${pid}
          UNION ALL SELECT body FROM "DocumentNode" WHERE "projectId" = ${pid} AND "documentId" <> ${id}
          UNION ALL SELECT description FROM "Hazard" WHERE "projectId" = ${pid}
        ) src CROSS JOIN LATERAL regexp_matches(src.html, 'data-(?:doc|node)-id="([0-9a-f-]{36})"', 'gi') AS m(parts)
        WHERE lower(m.parts[1]) = ANY(${targets}::text[])
      )`;
  if (used) throw protectedRecord();
}

function draft(doc) {
  if (doc.approvalCompletedAt || doc.status === 'approved')
    throw bad('Önce dokümanı yeniden açın.', 409, 'DOCUMENT_APPROVED');
  if (
    doc.approverIds.length ||
    doc.approvalSentAt ||
    doc.approvalSentById ||
    doc.status === 'in_review' ||
    doc.cmsNumberRequestId
  )
    throw protectedRecord();
}

async function validateItems(tx, req, ctx, payload, restoring) {
  const { pid, actor, level } = ctx;
  const { nodes, document: doc, type } = payload;
  const ids = new Set(nodes.map((n) => n.id));
  if (nodes.some((n) => n.projectId !== pid || n.documentId !== doc.id || (n.parentNodeId && !ids.has(n.parentNodeId))))
    throw conflict();
  if (nodes.some((n) => n.clearanceLevel > level)) throw bad('Erişilemeyen içerik var.', 403, 'HIDDEN_NODES');
  await assertEditableMany(tx, 'documentNode', [...ids], actor);
  await assertDependencies(tx, pid, doc.id, [...ids]);
  const perms = await userPermissions(tx, req);
  // Internal anchors are restored together. Every other rich reference must
  // still resolve using the current caller's type grants and operation cap.
  const refs = collectRichRefs(nodes.map((node) => node.body));
  refs.docIds.delete(doc.id);
  for (const id of ids) refs.nodeIds.delete(id);
  if (refs.docIds.size || refs.nodeIds.size || refs.itemIds.size) {
    const resolved = await loadRichContext(tx, pid, refs, perms, { withFiles: false });
    if (
      [...refs.docIds].some((id) => !resolved.refs.docs.has(id)) ||
      [...refs.nodeIds].some((id) => !resolved.refs.nodes.has(id)) ||
      [...refs.itemIds].some((id) => !resolved.refs.items.has(id))
    )
      throw conflict();
  }
  const { assertWorkflowAllowsEditTx } = await import('./workflowRoutes.js');
  const { changeRequestBlockedIds } = await import('./changeRequests.js');
  if ((await changeRequestBlockedIds(tx, pid, 'documentNode', [...ids])).size) throw protectedRecord();
  const itemVersions = {};
  for (const [field, kind, model, types] of [
    ['requirementId', 'requirement', tx.requirement, type.reqTypes],
    ['testCaseId', 'testcase', tx.testCase, type.testTypes],
  ]) {
    const itemIds = unique(nodes.map((n) => n[field]));
    if (!itemIds.length) continue;
    const allowed = allowedTypes(perms, 'read', kind);
    const rows = await model.findMany({
      where: { projectId: pid, id: { in: itemIds }, deletedAt: null, type: { in: allowed } },
      select: {
        id: true,
        version: true,
        type: true,
        locked: true,
        approvalStatus: true,
        workflowState: true,
        clearanceLevel: true,
        documentNode: { select: { id: true } },
      },
    });
    if (rows.length !== itemIds.length) throw conflict();
    if ((await changeRequestBlockedIds(tx, pid, kind, itemIds)).size) throw protectedRecord();
    if (!restoring) payload[`${kind}Types`] = unique(rows.map((item) => item.type));
    await assertEditableMany(tx, kind, itemIds, actor);
    for (const item of rows) {
      if (item.locked || item.approvalStatus === 'Approved') throw protectedRecord();
      if (item.workflowState) await assertWorkflowAllowsEditTx(tx, pid, kind, item, { req });
      const stamp = JSON.stringify([kind, item.type, item.version, item.clearanceLevel]);
      if (types.length && !types.includes(item.type)) throw conflict();
      if (restoring && (item.documentNode || payload.itemVersions[item.id] !== stamp)) throw conflict();
      itemVersions[item.id] = stamp;
    }
  }
  if (!restoring) payload.itemVersions = itemVersions;
}

async function validateGraph(tx, req, ctx, payload, restoring) {
  const { pid, level } = ctx;
  const { document: doc, type, links, components, position, visits, nodes } = payload;
  if (
    doc.projectId !== pid ||
    !type ||
    !type.isActive ||
    type.generated ||
    type.projectId !== pid ||
    type.key !== doc.typeKey ||
    [...components, ...visits, ...(position ? [position] : [])].some(
      (r) => r.projectId !== pid || r.documentId !== doc.id,
    )
  )
    throw conflict();
  draft(doc);
  if (restoring) {
    await documentClassFor(tx, pid, doc.clearanceLevel, doc.clearanceLevel);
    const { assertDocumentWorkflowAllowsEdit } = await import('./workflowRoutes.js');
    await assertDocumentWorkflowAllowsEdit(tx, pid, doc, req);
  }
  const peers = new Set();
  for (const l of links) {
    if (
      l.projectId !== pid ||
      !DOCUMENT_LINK_KINDS.includes(l.kind) ||
      l.fromDocumentId === l.toDocumentId ||
      (l.fromDocumentId !== doc.id && l.toDocumentId !== doc.id)
    )
      throw conflict();
    peers.add(l.fromDocumentId === doc.id ? l.toDocumentId : l.fromDocumentId);
  }
  if (
    doc.parentDocumentId &&
    !links.some(
      (l) =>
        l.fromDocumentId === doc.id &&
        l.toDocumentId === doc.parentDocumentId &&
        ['satisfies', 'verifies'].includes(l.kind),
    )
  )
    throw conflict();
  await assertFree(tx, pid, [doc.id, ...peers]);
  let highest = doc.clearanceLevel;
  // Removing a parent promotes the next structural edge. Replaying this archive
  // must not silently replace a newer choice or promote an inaccessible parent.
  const children = unique(
    links
      .filter((l) => l.toDocumentId === doc.id && ['satisfies', 'verifies'].includes(l.kind))
      .map((l) => l.fromDocumentId),
  );
  if (children.length) {
    const alternatives = await tx.$queryRaw`
      SELECT l.id, l."projectId", l."fromDocumentId", l."toDocumentId", d."clearanceLevel"
      FROM "DocumentLink" l LEFT JOIN "Document" d ON d.id = l."toDocumentId" AND d."projectId" = l."projectId"
      WHERE l."fromDocumentId" = ANY(${children}::text[]) AND l."toDocumentId" <> ${doc.id}
        AND l.kind IN ('satisfies', 'verifies') ORDER BY l."createdAt", l.id`;
    if (alternatives.some((l) => l.projectId !== pid || l.clearanceLevel == null || l.clearanceLevel > level))
      throw protectedRecord();
    const stamp = JSON.stringify(alternatives.map((l) => [l.id, l.fromDocumentId, l.toDocumentId]));
    if (restoring && payload.parents !== stamp) throw conflict();
    payload.parents = stamp;
    for (const link of alternatives) highest = Math.max(highest, link.clearanceLevel);
  }
  for (const id of peers) {
    const peer = await loadDocumentForWrite(pid, id, req, tx).catch((error) => {
      if (error.status === 404 || error.status === 403 || error.status === 409) throw protectedRecord();
      throw error;
    });
    draft(peer);
    highest = Math.max(highest, peer.clearanceLevel);
  }
  const componentIds = unique([doc.componentId, ...components.map((r) => r.componentId)]);
  if (componentIds.length) {
    const found = await tx.component.findMany({
      where: { projectId: pid, id: { in: componentIds } },
      select: { clearanceLevel: true },
    });
    if (found.length !== componentIds.length) throw conflict();
    for (const c of found) highest = Math.max(highest, c.clearanceLevel);
  }
  if (doc.captureRuleSetId && !(await tx.captureRuleSet.count({ where: { projectId: pid, id: doc.captureRuleSetId } })))
    throw conflict();
  const people = unique([doc.ownerId, ...doc.editorIds]);
  if (people.length) {
    const active = await tx.$queryRaw`SELECT m.id, m."userId", COALESCE(m."roleKey", u."roleKey") AS role
      FROM "ProjectMember" m JOIN "User" u ON u.id = m."userId"
      WHERE m."projectId" = ${pid} AND m."userId" = ANY(${people}::text[])
        AND u."isActive" AND u."roleKey" IS DISTINCT FROM 'admin' FOR SHARE OF m, u`;
    if (active.length !== people.length) throw conflict();
    // Removing and re-inviting someone must not resurrect old editing grants.
    const grants = Object.fromEntries(active.map((m) => [m.userId, JSON.stringify([m.id, m.role])]));
    if (restoring && people.some((id) => payload.grants[id] !== grants[id])) throw conflict();
    payload.grants = grants;
  }
  await validateItems(tx, req, ctx, payload, restoring);
  const files = new Map();
  if (doc.sourceDocumentId) files.set(doc.sourceDocumentId, doc.clearanceLevel);
  for (const node of nodes) {
    if (type.nodeKinds.length && !type.nodeKinds.includes(node.kind)) throw conflict();
    highest = Math.max(highest, node.clearanceLevel);
    for (const id of collectRichRefs(node.body).fileIds)
      files.set(id, Math.min(files.get(id) ?? level, node.clearanceLevel));
  }
  if (files.size) {
    const rows = await tx.projectDocument.findMany({
      where: { projectId: pid, id: { in: [...files.keys()] } },
      select: { id: true, clearanceLevel: true },
    });
    if (rows.length !== files.size || rows.some((f) => f.clearanceLevel > files.get(f.id))) throw conflict();
  }
  payload.files = [...files.keys()];
  return highest;
}

export async function archiveDocument(tx, req, ctx) {
  const { pid, actor, name, archiveId, level, reason } = ctx;
  const id = req.params.docId;
  const [locked] = await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ${id}
    AND "projectId" = ${pid} AND "clearanceLevel" <= ${level} FOR UPDATE`;
  if (!locked) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  const doc = await loadDocumentForWrite(pid, id, req, tx);
  draft(doc);
  // Snapshot every FK cascade, including rows normally filtered by the data scope.
  // Locks also exclude late FK inserts and visit/position updates while copying.
  const nodes = await tx.$queryRaw`SELECT * FROM "DocumentNode" WHERE "documentId" = ${id} FOR UPDATE`;
  const links = await tx.$queryRaw`SELECT * FROM "DocumentLink"
    WHERE "fromDocumentId" = ${id} OR "toDocumentId" = ${id} FOR UPDATE`;
  const components = await tx.$queryRaw`SELECT * FROM "ComponentDocument" WHERE "documentId" = ${id} FOR UPDATE`;
  const visits = await tx.$queryRaw`SELECT * FROM "DocumentVisit" WHERE "documentId" = ${id} FOR UPDATE`;
  const [position] = await tx.$queryRaw`SELECT * FROM "DocumentMapPosition" WHERE "documentId" = ${id} FOR UPDATE`;
  const [type] = await tx.$queryRaw`SELECT * FROM "DocumentType"
    WHERE "projectId" = ${pid} AND key = ${doc.typeKey} FOR UPDATE`;
  const payload = { document: doc, nodes, links, components, visits, position, type };
  // The cover cascades with the document. Preserve the template and its
  // heading IDs so that restoring the draft restores the same writing guide.
  const [schema] = await tx.$queryRaw`SELECT to_regclass('"DocumentWordCover"') IS NOT NULL AS ready`;
  if (schema.ready) {
    const [cover] = await tx.$queryRaw`SELECT "wordCover", revision FROM "DocumentWordCover"
      WHERE "documentId" = ${id} FOR UPDATE`;
    if (cover) payload.cover = cover;
  }
  const highest = await validateGraph(tx, req, ctx, payload, false);
  const [other] = await tx.$queryRaw`SELECT 1 FROM "Document" WHERE "projectId" = ${pid}
    AND "typeKey" = ${doc.typeKey} AND id <> ${id} LIMIT 1`;
  const [template] = await tx.$queryRaw`SELECT 1 FROM "DocumentTemplate"
    WHERE "projectId" = ${pid} AND "typeKey" = ${doc.typeKey} LIMIT 1`;
  payload.removeType = type.dedicated && !other && !template;
  const n = await tx.$executeRaw`INSERT INTO "TrashArchive" (id, "projectId", kind, "originalId", title,
    code, "clearanceLevel", "deletedBy", "deletedByName", "deleteReason", payload)
    VALUES (${archiveId}, ${pid}, 'document', ${id}, ${doc.title}, ${doc.code}, ${highest},
      ${actor}, ${name}, ${reason ?? ''}, ${JSON.stringify(payload)}::jsonb)`;
  if (n !== 1) throw conflict();
  await withParentResyncTx(tx, id, () => tx.document.delete({ where: { id, projectId: pid } }));
  if (payload.removeType) {
    await tx.documentType.delete({ where: { id: type.id, projectId: pid } });
    await audit(tx, pid, {
      actor,
      reason,
      action: 'DOCTYPE_DELETE',
      entityType: 'document-type',
      entityId: type.id,
      oldValue: auditValue(typeView(type)),
      message: 'Dokümana özel tip arşivlendi.',
    });
  }
  const unfiledItems = nodes.filter((r) => r.requirementId || r.testCaseId).length;
  await audit(tx, pid, {
    actor,
    reason,
    action: 'DOCUMENT_DELETE',
    entityType: 'spec-document',
    entityId: id,
    textId: doc.code,
    oldValue: auditValue({ code: doc.code, title: doc.title, typeKey: doc.typeKey }),
    message: `Doküman çöp kutusuna taşındı. ${doc.code} · ${nodes.length} düğüm, ${unfiledItems} öğe.`,
  });
  return { ok: true, nodes: nodes.length, unfiledItems };
}

async function restoreType(tx, ctx, payload) {
  const { type } = payload;
  const { pid, actor, reason } = ctx;
  const [existing] = await tx.$queryRaw`SELECT id, "updatedAt" FROM "DocumentType"
    WHERE "projectId" = ${pid} AND key = ${type.key} FOR UPDATE`;
  if (existing) {
    if (existing.id !== type.id || existing.updatedAt.toISOString() !== type.updatedAt) throw conflict();
  } else {
    if (!type.dedicated || !payload.removeType) throw conflict();
    // Keep the original type identity, authoringPurpose, features and export profile.
    await tx.documentType.create({ data: type });
    await audit(tx, pid, {
      actor,
      reason,
      action: 'DOCTYPE_RESTORE',
      entityType: 'document-type',
      entityId: type.id,
      newValue: auditValue(typeView(type)),
      message: 'Dokümana özel tip geri yüklendi.',
    });
  }
  if (!type.repeatable) {
    const [occupied] = await tx.$queryRaw`SELECT 1 FROM "Document" WHERE "projectId" = ${pid}
      AND "typeKey" = ${type.key} LIMIT 1`;
    if (occupied) throw conflict();
  }
}

async function restoreLinks(tx, pid, id, links) {
  if (!links.length) return;
  await tx.documentLink.createMany({ data: links });
  // Revalidate against the entire current graph, including hidden intermediate nodes.
  const [cycle] = await tx.$queryRaw`
    WITH RECURSIVE reach(id) AS (
      SELECT "toDocumentId" FROM "DocumentLink"
        WHERE "projectId" = ${pid} AND "fromDocumentId" = ${id} AND kind IN ('satisfies','verifies')
      UNION
      SELECT l."toDocumentId" FROM "DocumentLink" l JOIN reach r ON r.id = l."fromDocumentId"
        WHERE l."projectId" = ${pid} AND l.kind IN ('satisfies','verifies')
    ) SELECT 1 FROM reach WHERE id = ${id}`;
  if (cycle) throw conflict();
  await syncPrimaryParentsTx(
    tx,
    links.filter((l) => ['satisfies', 'verifies'].includes(l.kind)).map((l) => l.fromDocumentId),
  );
}

export async function restoreDocument(tx, req, ctx, row) {
  const { pid } = ctx;
  const { document: doc, nodes, components, links, visits, position } = row.payload;
  if (doc.id !== row.originalId || doc.projectId !== pid) throw conflict();
  const highest = await validateGraph(tx, req, ctx, row.payload, true);
  if (highest > ctx.level) throw conflict();
  await restoreType(tx, ctx, row.payload);
  await tx.document.create({ data: doc });
  const { cover } = row.payload;
  if (cover) {
    await tx.$executeRaw`INSERT INTO "DocumentWordCover" ("documentId","wordCover",revision)
      VALUES (${doc.id}, ${JSON.stringify(cover.wordCover)}::jsonb, ${cover.revision + 1})`;
  }
  // One statement preserves parent/child IDs even when the stored order is not topological.
  if (nodes.length) {
    const count = await tx.$executeRaw`INSERT INTO "DocumentNode"
      SELECT n.* FROM "TrashArchive" a CROSS JOIN LATERAL
        jsonb_populate_recordset(NULL::"DocumentNode", a.payload->'nodes') n
      WHERE a."projectId" = ${pid} AND a.id = ${row.id} AND n."projectId" = a."projectId"
        AND n."documentId" = a."originalId"`;
    if (count !== nodes.length) throw conflict();
  }
  if (components.length) await tx.componentDocument.createMany({ data: components });
  if (position) await tx.documentMapPosition.create({ data: position });
  if (visits.length) await tx.documentVisit.createMany({ data: visits });
  await restoreLinks(tx, pid, doc.id, links);
}
