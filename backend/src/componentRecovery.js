import { randomUUID } from 'node:crypto';
import { audit, bad, projectTx } from './chainCommon.js';
import { assertReviewReasonTx } from './changeNotePolicy.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { mayPatchDocumentComponent, withDocumentWriter } from './specDocuments.js';
import { permits, userPermissions } from './permissions.js';
import { moveComponent, reorderComponents, subtreeOf } from './components.js';

/** Ürün ağacını düzenleme yetkisi: gereksinim türlerinden birinde yazma izni. */
export const canEditTree = (permissions) =>
  ['req-user', 'req-system', 'req-subsystem'].some((k) => permits(permissions, 'write', k));

// Read the current account, never a request body or a cached display name.
export function componentWrite(req, run) {
  const { pid } = req.params;
  return projectTx(pid, (tx) =>
    withDocumentWriter(tx, req, pid, async (_, fresh) => {
      const permissions = await userPermissions(tx, fresh);
      const actor = fresh.auth.userId;
      const user = await tx.user.findUniqueOrThrow({ where: { id: actor }, select: { username: true, name: true } });
      if (!canEditTree(permissions)) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
      return run(tx, {
        actor,
        name: user.name || user.username,
        level: fresh.auth.clearanceLevel,
        pid,
        req: fresh,
      });
    }),
  );
}

const conflict = () =>
  bad('Bağlı kayıtlar değişti. Mevcut bağlantılar korunarak işlem durduruldu.', 409, 'COMPONENT_RESTORE_CONFLICT');
const orderBy = [{ sortIndex: 'asc' }, { createdAt: 'asc' }];
const docFields = {
  id: true,
  componentId: true,
  status: true,
  approvalCompletedAt: true,
  ownerId: true,
  typeKey: true,
  workflowState: true,
  clearanceLevel: true,
};
const reqFields = { id: true, type: true, componentId: true, clearanceLevel: true, locked: true };
export async function archiveBranch(tx, ctx, id, reason, remove) {
  const { pid, actor, level, name } = ctx;
  const rows = await tx.component.findMany({ where: { projectId: pid }, orderBy });
  const nodes = subtreeOf(rows, id);
  if (!nodes.length) throw bad('Bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
  const root = nodes[0];
  const position = rows.filter((r) => r.parentId === root.parentId).findIndex((r) => r.id === id);
  const ids = nodes.map((n) => n.id);
  const where = { projectId: pid, componentId: { in: ids } };
  const reqs = await tx.requirement.findMany({ where, select: reqFields });
  const links = await tx.componentDocument.findMany({ where });
  const docs = await tx.document.findMany({
    where: { projectId: pid, OR: [{ componentId: { in: ids } }, { id: { in: links.map((l) => l.documentId) } }] },
    select: docFields,
  });
  const impact = await remove();
  const after = await tx.document.findMany({
    where: { projectId: pid, id: { in: docs.map((d) => d.id) } },
    select: { id: true, componentId: true },
  });
  const current = new Map(after.map((d) => [d.id, d.componentId]));
  const payload = {
    nodes,
    position,
    links,
    reqs: reqs.map(({ id, componentId }) => ({ id, componentId })),
    docs: docs.map((d) => ({
      id: d.id,
      primary: ids.includes(d.componentId) ? d.componentId : null,
      after: current.get(d.id),
    })),
  };
  const classification = [...nodes, ...reqs, ...docs].reduce((c, r) => Math.max(c, r.clearanceLevel), 1);
  if (classification > level || ids.length !== impact.ids.length || after.length !== docs.length) throw conflict();
  const archiveId = randomUUID();
  await tx.$executeRaw`INSERT INTO "TrashArchive" (id,"projectId",kind,"originalId",title,code,"clearanceLevel","deletedBy","deletedByName","deleteReason",payload)
    VALUES (${archiveId},${pid},'component',${id},${root.name},${root.partNo},${classification},${actor},${name},${reason},${JSON.stringify(payload)}::jsonb)`;
  return { ...impact, archiveId };
}

// Ağacı düzenleyebilen herkes, görebildiği silme kaydını geri alabilir.
export function deletedBranches(tx, { pid, level }) {
  return tx.$queryRaw`SELECT id,title,code,"deletedAt","deletedByName",jsonb_array_length(payload->'nodes') AS total
    FROM "TrashArchive" WHERE "projectId"=${pid} AND kind='component'
    AND "clearanceLevel"<=${level} ORDER BY "deletedAt" DESC,id`;
}

export async function restoreBranch(tx, ctx, archiveId, checkRequirement) {
  const { pid, actor, level, req } = ctx;
  const [entry] = await tx.$queryRaw`SELECT payload,"originalId" FROM "TrashArchive"
    WHERE id=${archiveId} AND "projectId"=${pid} AND kind='component'
      AND "clearanceLevel"<=${level} FOR UPDATE`;
  if (!entry) throw bad('Silme kaydı bulunamadı veya zaten geri alındı.', 404, 'COMPONENT_RECOVERY_MISSING');
  const { nodes, position, reqs, links, docs } = entry.payload;
  const root = nodes[0];
  if (root.id !== entry.originalId || nodes.some((n) => n.projectId !== pid) || links.some((l) => l.projectId !== pid))
    throw conflict();
  if (root.parentId && !(await tx.component.findFirst({ where: { projectId: pid, id: root.parentId } })))
    throw bad('Önce bu dalın üst bileşenini geri alın.', 409, 'COMPONENT_PARENT_MISSING');
  const numbers = nodes.map((n) => n.partNo).filter(Boolean);
  const busy =
    await tx.$queryRaw`SELECT 1 FROM "Component" WHERE "projectId"=${pid} AND "partNo"=ANY(${numbers}::text[])
    UNION ALL SELECT 1 FROM "Requirement" WHERE "projectId"=${pid} AND "partNo"=ANY(${numbers}::text[]) LIMIT 1`;
  if (busy.length)
    throw bad(
      'Parça numarası yeniden kullanılmış. Önce etkin parçanın numarasını değiştirin.',
      409,
      'COMPONENT_NUMBER_IN_USE',
    );
  const requirements = await tx.requirement.findMany({
    where: { projectId: pid, id: { in: reqs.map((r) => r.id) } },
    select: reqFields,
  });
  const existing = await tx.document.findMany({
    where: { projectId: pid, id: { in: docs.map((d) => d.id) } },
    select: docFields,
  });
  // Arada kilitlenen, silinen ya da başka parçaya bağlanan kayıt dalı engellemez: dal döner, o bağ kurulmaz.
  const free = requirements.filter((r) => !r.locked && !r.componentId);
  for (const r of free) await checkRequirement(req, r);
  const freeIds = new Set(free.map((r) => r.id));
  const backReqs = reqs.filter((r) => freeIds.has(r.id));
  const liveDocs = new Set(existing.map((d) => d.id));
  const backLinks = links.filter((l) => liveDocs.has(l.documentId));
  const skipped = { requirements: reqs.length - backReqs.length, documents: docs.length - existing.length };
  const savedDocs = new Map(docs.map((d) => [d.id, d]));
  // Bağlama ile aynı kural: dokümanı değiştiremeyen kişide yalnız bağ döner, ana parça alanı olduğu gibi kalır.
  const primary = new Set();
  for (const d of existing) {
    const old = savedDocs.get(d.id);
    if (!old.primary || old.after !== d.componentId) continue;
    if (await mayPatchDocumentComponent(req, pid, d)) primary.add(d.id);
  }
  // Dal bağlarıyla birlikte döner. Bağ kurmak gönderilmiş dokümanda gerekçe ister (components.js linkDocuments).
  await assertReviewReasonTx(tx, [...backLinks.map((l) => l.documentId), ...primary]);
  await assertItemReviewReasonTx(
    tx,
    backReqs.map((r) => r.id),
  );
  // Insert the intact subtree as a temporary root. The ordinary move validates the entire depth.
  for (const n of nodes) await tx.component.create({ data: { ...n, parentId: n.id === root.id ? null : n.parentId } });
  if (root.parentId) await moveComponent(tx, pid, root.id, { parentId: root.parentId, index: position });
  else {
    const ids = (
      await tx.component.findMany({ where: { projectId: pid, parentId: null }, orderBy, select: { id: true } })
    )
      .map((r) => r.id)
      .filter((x) => x !== root.id);
    ids.splice(position, 0, root.id);
    await reorderComponents(tx, pid, null, ids);
  }
  if (backLinks.length) await tx.componentDocument.createMany({ data: backLinks });
  for (const d of docs)
    if (primary.has(d.id)) {
      const result = await tx.document.updateMany({
        where: { projectId: pid, id: d.id, componentId: d.after },
        data: { componentId: d.primary },
      });
      if (result.count !== 1) throw conflict();
    }
  for (const r of backReqs) {
    const result = await tx.requirement.updateMany({
      where: { projectId: pid, id: r.id, componentId: null, locked: false },
      data: { componentId: r.componentId },
    });
    if (result.count !== 1) throw conflict();
  }
  await tx.$executeRaw`DELETE FROM "TrashArchive" WHERE id=${archiveId} AND "projectId"=${pid} AND kind='component'`;
  await audit(tx, pid, {
    actor,
    action: 'RESTORE',
    entityType: 'component',
    entityId: root.id,
    textId: root.partNo,
    message: `Ürün ağacına ${nodes.length} bileşen geri yüklendi.`,
  });
  return { id: root.id, parentId: root.parentId, skipped };
}
