import express from 'express';
import { createHmac } from 'node:crypto';
import { actorOf, audit, bad, isProjectLead, projectTx, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { componentKeyOf, currentModel } from './dataModel.js';
import { allowedTypes, permits, userPermissions } from './permissions.js';
import { guardedIngestion } from './ingestionRevisionScope.js';
import { assertNarrativeEditable, loadDocumentForWrite } from './specDocuments.js';
import { assertMayUnlistTx } from './approverLists.js';
import { isDocumentManager, writeRemovalAuditTx } from './documentRounds.js';
import { withParentResyncTx } from './documentMap.js';
import { linkPermitted } from './linkOps.js';
import { requireReason } from './reason.js';
import { softDeleteTx } from './softDelete.js';
import { setVersionMeta } from './versionMeta.js';
import { nextHistoryVersion } from './versioning.js';
import { importDigest, readImportState } from './importUndoRecord.js';
import { dependencyBlock, lockImportRows } from './importUndoGuards.js';

const denied = () => bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
const stale = () => bad('Geri alma önizlemesini yenileyin.', 409, 'IMPORT_UNDO_STALE');
const notFound = () => bad('İçe aktarma kaydı bulunamadı.', 404, 'IMPORT_UNDO_NOT_FOUND');
const publicBatch = ({ id, kind, counts, createdAt, undoneAt }) => ({ id, kind, counts, createdAt, undoneAt });

function canRead(perms, m) {
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  return (
    m.version === 1 &&
    (!m.proposalId || permits(perms, 'ingest_document')) &&
    m.requirementTypes.every((type) => reqTypes.includes(type)) &&
    m.testTypes.every((type) => testTypes.includes(type))
  );
}

// Never send stored field values or record IDs as a client-side undo plan.
async function history(tx, pid, actor, perms, offset) {
  const rows = await tx.$queryRaw`
    SELECT id, kind, counts, "createdAt", "undoneAt",
      jsonb_build_object('version', manifest->'version', 'proposalId', manifest->'proposalId',
        'requirementTypes', manifest->'requirementTypes', 'testTypes', manifest->'testTypes') AS manifest
    FROM "ImportUndoBatch" WHERE "projectId"=${pid} AND "actorId"=${actor}
      AND "clearanceLevel"<=${currentClearance()}::int
    ORDER BY "createdAt" DESC, id DESC LIMIT 21 OFFSET ${offset}::int`;
  return {
    data: rows
      .slice(0, 20)
      .filter((row) => canRead(perms, row.manifest))
      .map(publicBatch),
    next: rows.length > 20 ? offset + 20 : null,
  };
}

async function inspect(tx, req, batch, perms) {
  const { projectId: pid, manifest: m } = batch;
  if (m.protectedChanges) return { block: 'protected' };
  if (m.documentId && !permits(perms, 'manage_documents')) throw denied();
  if (m.proposalId) {
    if (!permits(perms, ...m.grant)) throw denied();
    const proposal = await guardedIngestion(tx, req, pid, m.proposalId);
    if (
      proposal.targetDocumentId !== m.documentId ||
      proposal.status !== 'committed' ||
      proposal.committedBy !== actorOf(req)
    )
      return { block: 'changed' };
  }
  await lockImportRows(tx, pid, m);
  const state = await readImportState(tx, pid, m);
  const { document, type, requirements, tests, links } = state;
  if (
    requirements.length !== m.requirementIds.length ||
    tests.length !== m.testIds.length ||
    state.nodes.length !== m.nodeIds.length ||
    (m.documentId && (!document || !type))
  )
    return { block: 'changed' };
  if (
    !canRead(perms, {
      version: 1,
      requirementTypes: requirements.map((row) => row.type),
      testTypes: tests.map((row) => row.type),
    })
  )
    throw notFound();
  if (m.createdTypeId && (!type?.dedicated || type.id !== m.createdTypeId)) return { block: 'changed' };

  const originals = new Map(m.restores.map((r) => [r.id, r]));
  const created = requirements.filter((row) => !originals.has(row.id));
  for (const row of [...requirements, ...tests]) {
    if (row.locked || row.approvalStatus !== 'Pending') return { block: 'approval' };
    if (row.workflowState || row.assigneeId || row.componentId) return { block: 'protected' };
  }
  if (
    document &&
    (document.status !== 'draft' ||
      document.approverIds.length ||
      document.approvalCompletedAt ||
      document.approvalSentAt)
  )
    return { block: 'approval' };
  if (importDigest(state) !== m.digest) return { block: 'changed' };
  if (document) {
    if (!isDocumentManager(req, document)) throw denied();
    if (document.cmsNumberRequestId && batch.kind === 'document') return { block: 'protected' };
    await loadDocumentForWrite(pid, document.id, req, tx);
    await assertNarrativeEditable(tx, pid, document);
    await assertMayUnlistTx(tx, document.id, { nodeIds: m.nodeIds, actor: actorOf(req), lead: isProjectLead(req) });
  }
  for (const [entity, rows, add] of [
    ['requirement', created, 'add_requirement'],
    ['testcase', tests, 'add_test'],
  ]) {
    for (const row of rows) {
      const component = componentKeyOf(entity, row.type);
      if (!component || !permits(perms, 'delete', component) || !permits(perms, add, component)) throw denied();
    }
  }
  for (const row of requirements) {
    const original = originals.get(row.id);
    if (!original) continue;
    if (!permits(perms, 'write', componentKeyOf('requirement', row.type))) throw denied();
    // Old references may now resolve to a different or inaccessible destination.
    if (/data-(?:doc|item|node|file|image)-id\s*=|<img\b/i.test(original.description)) return { block: 'protected' };
  }
  // Only links explicitly created between two new rows by this same table
  // operation can be removed. All other incoming and outgoing links block it.
  const newRows = new Map(created.map((row) => [row.id, row]));
  if (links.length !== m.parentsLinked || requirements.some((r) => r.parentId && !newRows.has(r.parentId)))
    return { block: 'linked' };
  for (const link of links) {
    const from = newRows.get(link.fromId);
    const to = newRows.get(link.toId);
    const model = currentModel();
    if (!from || !to || to.parentId !== from.id || link.type !== model.treeLinkType) return { block: 'linked' };
    if (
      !linkPermitted(
        perms,
        model.linkType(link.type),
        { kind: 'requirement', node: from },
        { kind: 'requirement', node: to },
      )
    )
      throw denied();
  }
  const block = await dependencyBlock(tx, batch, state);
  return { block, state, originals, created };
}

async function undoPlacement(tx, batch, state, actor, reason) {
  const { document: doc, nodes, type } = state;
  if (!doc) return;
  const pid = batch.projectId;
  const items = new Map([...state.requirements, ...state.tests].map((row) => [row.id, row]));
  const entries = nodes.map((node) => {
    const item = items.get(node.requirementId ?? node.testCaseId);
    return {
      id: node.id,
      kind: node.kind,
      parentNodeId: node.parentNodeId,
      sortKey: node.sortKey,
      requirementId: node.requirementId,
      testCaseId: node.testCaseId,
      code: item?.text_id,
      title: item?.title,
      heading: node.heading?.slice(0, 200),
      body: node.body?.slice(0, 200),
      clearanceLevel: Math.max(node.clearanceLevel, item?.clearanceLevel ?? 1),
    };
  });
  await writeRemovalAuditTx(tx, pid, doc, entries, {
    actor,
    reason,
    message: `İçe aktarma geri alındı [${batch.id}]. ${nodes.length} blok kaldırıldı.`,
  });
  // Descendants and placements outside the manifest have already been rejected.
  if (batch.kind !== 'document') {
    await tx.documentNode.deleteMany({
      where: { projectId: pid, documentId: doc.id, id: { in: batch.manifest.nodeIds } },
    });
    await tx.document.update({ where: { id: doc.id }, data: { updatedAt: new Date() } });
    return;
  }
  await withParentResyncTx(tx, doc.id, () => tx.document.delete({ where: { id: doc.id } }));
  await audit(tx, pid, {
    actor,
    reason,
    entityType: 'spec-document',
    entityId: doc.id,
    action: 'DOCUMENT_DELETE',
    textId: doc.code,
    message: `İçe aktarmayla oluşturulan doküman kaldırıldı [${batch.id}].`,
  });
  if (batch.manifest.createdTypeId) {
    await tx.documentType.delete({ where: { id: type.id } });
    await audit(tx, pid, {
      actor,
      reason,
      action: 'DOCTYPE_DELETE',
      entityType: 'document-type',
      entityId: type.id,
      message: `Dokümana özel tip kaldırıldı [${batch.id}].`,
    });
  }
}

async function restoreRow(tx, batch, row, original, reason) {
  const { projectId, actorId: actor } = batch;
  const { id, title, description, field, attributes, plannedVerificationMethod } = original;
  await setVersionMeta(tx, { itemId: id, actor, note: reason, source: 'import' });
  const restored = await tx.requirement.updateMany({
    where: { projectId, id, version: row.version, locked: false, approvalStatus: 'Pending', deletedAt: null },
    data: { title, description, field, attributes, plannedVerificationMethod, version: { increment: 1 } },
  });
  if (restored.count !== 1) throw stale();
  const entry = await audit(tx, projectId, {
    actor,
    reason,
    action: 'UPDATE',
    entityType: 'requirement',
    entityId: id,
    textId: row.text_id,
    message: `İçe aktarma öncesindeki değerler geri yüklendi [${batch.id}].`,
  });
  await tx.requirementHistory.create({
    data: {
      projectId,
      requirementId: id,
      version: await nextHistoryVersion(tx, id),
      changedBy: actor,
      auditLogId: entry.id,
      text_id: row.text_id,
      title: row.title,
      description: row.description,
      type: row.type,
      field: row.field,
      status: row.status,
      approvalStatus: row.approvalStatus,
      locked: row.locked,
      attributes: row.attributes,
      author: row.author,
      relatedDocuments: row.relatedDocuments,
    },
  });
}

async function execute(tx, batch, plan, reason) {
  const { projectId: pid, actorId: actor, id } = batch;
  const { state, created, originals } = plan;
  await undoPlacement(tx, batch, state, actor, reason);
  for (const [entity, rows] of [
    ['requirement', created],
    ['testcase', state.tests],
  ]) {
    await softDeleteTx(tx, pid, entity, rows, {
      actor,
      reason,
      documentGate: { userId: actor },
      messageOf: () => `İçe aktarma geri alındı. Kayıt çöp kutusuna taşındı [${id}].`,
    });
  }
  for (const row of state.requirements) {
    if (originals.has(row.id)) await restoreRow(tx, batch, row, originals.get(row.id), reason);
  }
  const undoneAt = new Date();
  if (batch.manifest.proposalId) {
    const proposal = await tx.ingestionProposal.findFirst({
      where: { projectId: pid, id: batch.manifest.proposalId, committedBy: actor, status: 'committed' },
      select: { id: true, summary: true },
    });
    if (!proposal) throw stale();
    await tx.ingestionProposal.update({
      where: { id: proposal.id },
      data: { summary: { ...proposal.summary, undoneAt: undoneAt.toISOString() }, version: { increment: 1 } },
    });
  }
  const updated = await tx.importUndoBatch.updateMany({
    where: { id, projectId: pid, actorId: actor, undoneAt: null },
    data: { undoneAt, manifest: { ...batch.manifest, restores: [], nonce: null } },
  });
  if (updated.count !== 1) throw stale();
  await audit(tx, pid, {
    actor,
    reason,
    entityType: 'import',
    entityId: id,
    action: 'IMPORT_UNDO',
    clearanceLevel: batch.clearanceLevel,
    oldValue: JSON.stringify(batch.counts),
    message: `İçe aktarma geri alındı [${id}].`,
  });
  return { ...publicBatch(batch), undoneAt };
}

// Preview proofs expire, are bound to a single actor and batch, and never
// substitute for the complete second inspection under the project lock.
function proof(batch, expires) {
  return createHmac('sha256', batch.manifest.nonce)
    .update(JSON.stringify([batch.projectId, batch.actorId, batch.id, batch.manifest.digest, expires]))
    .digest('hex');
}

async function run(req, action) {
  const { pid, id } = req.params;
  const reason = action === 'apply' ? requireReason(req, { label: 'Geri alma gerekçesi' }) : null;
  return projectTx(
    pid,
    (tx) =>
      withDocxWriteScope(tx, req, pid, async (fresh) => {
        const actor = actorOf(fresh);
        const perms = await userPermissions(tx, fresh);
        if (!permits(perms, 'read')) throw denied();
        const [project] = await tx.$queryRaw`SELECT "archivedAt" FROM "Project" WHERE id=${pid} FOR SHARE`;
        if (!project || project.archivedAt) throw bad('Proje arşivde.', 409, 'PROJECT_ARCHIVED');
        if (action === 'history') {
          const offset = Number(req.query.offset ?? 0);
          if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) throw bad('Geçersiz sayfa.');
          return history(tx, pid, actor, perms, offset);
        }
        const batch = await tx.importUndoBatch.findFirst({
          where: { id, projectId: pid, actorId: actor, clearanceLevel: { lte: currentClearance() } },
        });
        if (!batch || !canRead(perms, batch.manifest)) throw notFound();
        if (batch.undoneAt) throw bad('İçe aktarma zaten geri alındı.', 409, 'IMPORT_UNDO_DONE');
        if (action === 'apply') {
          const { expires, token } = req.body;
          if (!Number.isSafeInteger(expires) || expires <= Date.now() || token !== proof(batch, expires)) throw stale();
        }
        const plan = await inspect(tx, fresh, batch, perms);
        if (action === 'apply') {
          if (plan.block) throw bad('İçe aktarma geri alınamıyor.', 409, 'IMPORT_UNDO_BLOCKED', { block: plan.block });
          return execute(tx, batch, plan, reason);
        }
        const summary = publicBatch(batch);
        if (plan.block) return { ...summary, block: plan.block };
        const expires = Date.now() + 10 * 60 * 1000;
        const { document, requirements, tests } = plan.state;
        return {
          ...summary,
          expires,
          token: proof(batch, expires),
          documentCode: document?.code,
          codes: [...requirements, ...tests].slice(0, 10).map((row) => row.text_id),
        };
      }),
    'Serializable',
  );
}

export function importUndoRouter() {
  const router = express.Router({ mergeParams: true });
  const respond = (action) =>
    wrap(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        res.json(await run(req, action));
      } catch (error) {
        if (error.code === 'P2034') throw stale();
        throw error;
      }
    });
  router.get('/import-undo', respond('history'));
  router.post('/import-undo/:id/preview', respond('preview'));
  router.post('/import-undo/:id/apply', respond('apply'));
  return router;
}
