// ============================================================================
//  revisionUndo.js — "yeni dosyayla guncelle" isleminin geri alinmasi.
//  Guncellemeden once ve sonra dokumanin satirlari okunur; yalniz degisen
//  alanlarin eski degeri ImportUndoBatch.manifest.before icinde sunucuda kalir.
//  Geri alma tek islemdir: bir satir bile eski haline donemezse hicbiri donmez.
// ============================================================================
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '@prisma/client';
import { assertClearance, currentClearance } from './access.js';
import { assertMayUnlistTx } from './approverLists.js';
import { actorOf, audit, bad, isProjectLead } from './chainCommon.js';
import { componentKeyOf } from './dataModel.js';
import { writeRemovalAuditTx } from './documentRounds.js';
import { referencedElsewhere } from './importUndoGuards.js';
import { importDigest, sourceNameOf, typesOf } from './importUndoRecord.js';
import { ownCommittedRevision } from './ingestionRevisionScope.js';
import { itemUpdater } from './itemUpdaters.js';
import { allowedTypes, permits } from './permissions.js';
import { revisionDocumentForWrite } from './revisionDocument.js';
import { blockLabel } from './revisionRich.js';
import { richPlainText } from './richText.js';
import { softDeleteTx } from './softDelete.js';
import { assertNarrativeEditable } from './specDocuments.js';
import { restoreNodesTx } from './trashNodes.js';
import { setVersionMeta } from './versionMeta.js';

const SOURCE_STATUS = 'source_status';
const PLACE_FIELDS = ['parentNodeId', 'sortKey'];
const CONTENT_FIELDS = ['heading', 'body', 'attributes'];
const NODE_FIELDS = [...PLACE_FIELDS, ...CONTENT_FIELDS, 'clauseNo', 'sourcePage', 'sourceStart', 'sourceEnd'];
const SOURCE_FIELDS = ['sourceDocumentId', 'sourceDocumentName', 'sourceStart', 'sourceEnd', 'sourceQuote'];
const ITEM_FIELDS = ['title', 'description', 'plannedVerificationMethod', 'sourceStatus', ...SOURCE_FIELDS];
const DOCUMENT_FIELDS = ['sourceDocumentId', 'versionLabel', 'captureRuleSetId'];

const denied = () => bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
const unverified = () => bad('Geri alma doğrulanamadı. Hiçbir şey değiştirilmedi.', 409, 'IMPORT_UNDO_UNVERIFIED');
const notFound = () => bad('İçe aktarma kaydı bulunamadı.', 404, 'IMPORT_UNDO_NOT_FOUND');
const stale = () => bad('Geri alma önizlemesini yenileyin.', 409, 'IMPORT_UNDO_STALE');
const columns = (alias, names) => Prisma.raw(names.map((name) => `${alias}."${name}"`).join(', '));
const byId = (rows) => new Map(rows.map((row) => [row.id, row]));

/** Guncellemenin dokunabilecegi butun alanlar. Ham SQL: gizlilik suzgeci satir gizleyip kaydi eksik birakmasin. */
export async function revisionSnapshot(tx, pid, documentId) {
  const [document] = await tx.$queryRaw`
    SELECT ${columns('d', DOCUMENT_FIELDS)} FROM "Document" d WHERE d.id=${documentId} AND d."projectId"=${pid}`;
  const nodes = await tx.$queryRaw`
    SELECT n.id, n.kind, n.version, n."clearanceLevel", n."requirementId", ${columns('n', NODE_FIELDS)}
    FROM "DocumentNode" n WHERE n."documentId"=${documentId} ORDER BY n.id`;
  const requirements = await tx.$queryRaw`
    SELECT r.id, r.type, r.text_id, r.title, r.version, r."clearanceLevel", r.description,
      r."plannedVerificationMethod", r.attributes->>'source_status' AS "sourceStatus", ${columns('r', SOURCE_FIELDS)}
    FROM "DocumentNode" n JOIN "Requirement" r ON r.id=n."requirementId"
    WHERE n."documentId"=${documentId} ORDER BY r.id`;
  const compliance = await tx.$queryRaw`
    SELECT c.id, c."requirementId", c.remark, c.version
    FROM "DocumentNode" n JOIN "ComplianceRecord" c ON c."requirementId"=n."requirementId"
    WHERE n."documentId"=${documentId} ORDER BY c.id`;
  return { document, nodes, requirements, compliance };
}

/** Yalniz degisen alanlarin eski degeri; hicbiri degismediyse null. */
function oldValues(before, after, fields) {
  const changed = fields.filter((field) => !isDeepStrictEqual(before[field], after[field]));
  return changed.length ? Object.fromEntries(changed.map((field) => [field, before[field]])) : null;
}

function compareRows(before, after, fields) {
  const old = byId(before);
  const now = byId(after);
  const changes = [];
  for (const row of before) {
    const values = now.has(row.id) ? oldValues(row, now.get(row.id), fields) : null;
    if (values) changes.push({ id: row.id, ...values });
  }
  return {
    changes,
    added: after.filter((row) => !old.has(row.id)),
    gone: before.filter((row) => !now.has(row.id)),
    touched: after.filter((row) => !old.has(row.id) || changes.some((change) => change.id === row.id)),
  };
}

/**
 * Guncellemeyi gecmise yazar. `before` yoksa (test dokumani) kayit yalniz listelenir ve geri alinamaz.
 * Donus: geri alma kimligi; geri alinamiyorsa undefined.
 */
export async function recordRevisionTx(tx, pid, actorId, { id, documentId, grant, sourceName, before }) {
  const after = await revisionSnapshot(tx, pid, documentId);
  const [{ clearanceLevel: documentLevel }] = await tx.$queryRaw`
    SELECT "clearanceLevel" FROM "Document" WHERE id=${documentId}`;
  const manifest = {
    version: 1,
    nonce: randomUUID(),
    documentId,
    proposalId: id,
    grant: grant ?? null,
    createdTypeId: null,
    parentIds: [],
    testIds: [],
    nodeIds: [],
    requirementIds: [],
    restores: [],
    parentsLinked: 0,
    protectedChanges: !before,
    sourceName: sourceNameOf(sourceName),
    requirementTypes: [],
    testTypes: [],
  };
  let clearanceLevel = Math.max(documentLevel, ...after.nodes.map((node) => node.clearanceLevel));
  const counts = { documents: 0, nodes: 0, requirements: 0, tests: 0, updates: 0, links: 0, removed: 0 };
  if (before) {
    const nodes = compareRows(before.nodes, after.nodes, NODE_FIELDS);
    const items = compareRows(before.requirements, after.requirements, ITEM_FIELDS);
    const oldNodes = byId(before.nodes);
    const archives = nodes.gone.length
      ? await tx.$queryRaw`SELECT id, "originalId" AS "nodeId", "clearanceLevel" FROM "TrashArchive"
          WHERE "projectId"=${pid} AND kind='node' AND "originalId"=ANY(${nodes.gone.map((n) => n.id)}::text[])`
      : [];
    const compliance = byId(before.compliance);
    manifest.nodeIds = nodes.added.map((node) => node.id);
    manifest.requirementIds = items.touched.map((row) => row.id);
    manifest.requirementTypes = typesOf(items.touched);
    manifest.before = {
      document: oldValues(before.document, after.document, DOCUMENT_FIELDS) ?? {},
      nodes: nodes.changes,
      requirements: items.changes,
      newRequirementIds: items.added.map((row) => row.id),
      compliance: after.compliance
        .filter((row) => compliance.get(row.id)?.remark !== row.remark)
        .filter((row) => !items.added.some((item) => item.id === row.requirementId))
        .map((row) => ({ id: row.id, version: row.version, remark: compliance.get(row.id)?.remark ?? null })),
      archives: archives.map(({ id: archiveId, nodeId }) => ({ id: archiveId, nodeId })),
    };
    manifest.after = {
      document: after.document,
      nodes: Object.fromEntries(nodes.touched.map((row) => [row.id, importDigest(row)])),
      requirements: Object.fromEntries(items.touched.map((row) => [row.id, importDigest(row)])),
    };
    const marked = nodes.changes.filter((change) => {
      const now = after.nodes.find((node) => node.id === change.id);
      return now.attributes?.sourceRemoved && !oldNodes.get(change.id).attributes?.sourceRemoved;
    });
    counts.nodes = nodes.added.length;
    counts.requirements = items.added.length;
    counts.removed = marked.length + nodes.gone.length;
    counts.updates =
      nodes.changes.filter((row) => 'body' in row || 'heading' in row).length +
      items.changes.filter((row) => 'description' in row || 'plannedVerificationMethod' in row).length;
    clearanceLevel = [...after.requirements, ...archives].reduce(
      (max, row) => Math.max(max, row.clearanceLevel),
      clearanceLevel,
    );
  }
  assertClearance(clearanceLevel);
  manifest.digest = importDigest(manifest.after ?? {});
  await tx.importUndoBatch.create({
    data: { id, projectId: pid, actorId, kind: 'revision', clearanceLevel, manifest, counts },
  });
  return before ? id : undefined;
}

/** Bu kayittan sonra ayni dokumana kesinlesen ve geri alinmayan son aktarimin dosya adi. Yoksa null, gizliyse ''. */
export async function laterUpdate(tx, batch) {
  const { documentId, proposalId } = batch.manifest;
  const [row] = await tx.$queryRaw`
    SELECT CASE WHEN "clearanceLevel"<=${currentClearance() ?? 1}::int THEN "sourceFileName" END AS file
    FROM "IngestionProposal" WHERE "projectId"=${batch.projectId} AND "targetDocumentId"=${documentId}
      AND status='committed' AND summary->>'undoneAt' IS NULL AND id IS DISTINCT FROM ${proposalId}
      AND "committedAt">${batch.createdAt}
    ORDER BY "committedAt" DESC, id DESC LIMIT 1`;
  return row ? (row.file ?? '') : null;
}

/** Guncellemeden sonra gozden gecirme ya da onay basladi mi? Surec satiri bir kez acilir, tarihi olcu degildir. */
async function reviewedSince(tx, batch) {
  const { documentId } = batch.manifest;
  const [state] = await tx.$queryRaw`
    SELECT d.status, d."approvalCompletedAt", q.stage, q."localReview"->'history' AS history,
      EXISTS (SELECT 1 FROM "DocumentApprovalRound" r WHERE r."documentId"=d.id
        AND (r.status='open' OR r."createdAt">${batch.createdAt})) AS round
    FROM "Document" d LEFT JOIN "QdmsProcess" q ON q."documentId"=d.id WHERE d.id=${documentId}`;
  if (!state) return null;
  return Boolean(
    state.status === 'approved' ||
    state.approvalCompletedAt ||
    state.round ||
    (state.stage && state.stage !== 'draft') ||
    (Array.isArray(state.history) ? state.history : []).some(
      (event) => event?.action === 'review' && !(new Date(event.at) <= batch.createdAt),
    ),
  );
}

const nameOf = (row) =>
  (row.text_id ? `${row.text_id} ${row.title || ''}` : row.heading || blockLabel(row.body) || row.clauseNo || '')
    .trim()
    .slice(0, 80);

/** Guncellemenin biraktigi halde olmayan satirlar. Silinmis olan `undefined` doner, sayiya yine girer. */
const differing = (ids, rows, digests) =>
  ids.map((id) => [id, rows.get(id)]).flatMap(([id, row]) => (row && importDigest(row) === digests[id] ? [] : [row]));

/** Kilit altindaki tam denetim. Onizlemede ve uygulamada ayni calisir. */
export async function inspectRevision(tx, req, batch, perms) {
  const { projectId: pid, manifest: m } = batch;
  const { documentId } = m;
  const actor = actorOf(req);
  if (m.protectedChanges) return { block: 'protected' };
  if (!permits(perms, 'manage_documents') || !permits(perms, 'ingest_document') || !permits(perms, ...m.grant))
    throw denied();
  await tx.$queryRaw`SELECT id FROM "Document" WHERE "projectId"=${pid} AND id=${documentId} FOR UPDATE`;
  // Yetkisi ya da derecesi artik yetmeyen kisi engelin nedenini de ogrenmez.
  const proposal = await ownCommittedRevision(tx, req, pid, m.proposalId);
  if (!proposal) throw notFound();
  if (proposal.targetDocumentId !== documentId) return { block: 'changed' };
  const reviewed = await reviewedSince(tx, batch);
  if (reviewed === null) return { block: 'changed' };
  if (reviewed) return { block: 'approval' };
  const file = await laterUpdate(tx, batch);
  if (file !== null) return { block: 'later', file };
  const document = await revisionDocumentForWrite(pid, documentId, req, tx);
  await assertNarrativeEditable(tx, pid, document);

  const nodeIds = Object.keys(m.after.nodes);
  const itemIds = Object.keys(m.after.requirements);
  await tx.$queryRaw`SELECT id FROM "DocumentNode" WHERE "documentId"=${documentId} ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Requirement" WHERE "projectId"=${pid} AND id=ANY(${itemIds}::text[])
    ORDER BY id FOR UPDATE`;
  const [{ locked }] = await tx.$queryRaw`
    SELECT EXISTS (SELECT 1 FROM "EditLock" WHERE "projectId"=${pid} AND "expiresAt">now()
      AND "entityId"=ANY(${[...nodeIds, ...itemIds, documentId]}::text[])) AS locked`;
  if (locked) return { block: 'locked' };

  const state = await revisionSnapshot(tx, pid, documentId);
  const nodes = byId(state.nodes);
  const items = byId(state.requirements);
  // Blok sonradan daha gizli ya da okunamayan bir maddeye bağlandıysa adı ve kodu engel iletisine yazılmaz.
  const level = currentClearance() ?? 1;
  const readable = allowedTypes(perms, 'read', 'requirement');
  const hidden = (row) => row && (row.clearanceLevel > level || (row.type && !readable.includes(row.type)));
  if (nodeIds.some((id) => hidden(nodes.get(id)) || hidden(items.get(nodes.get(id)?.requirementId)))) throw notFound();
  if (itemIds.some((id) => hidden(items.get(id)))) throw notFound();
  const added = new Set(m.before.newRequirementIds);
  for (const id of itemIds) {
    const row = items.get(id);
    if (!row) continue;
    const component = componentKeyOf('requirement', row.type);
    const needed = added.has(id) ? ['delete', 'add_requirement'] : ['write'];
    if (!component || !needed.every((key) => permits(perms, key, component))) throw denied();
  }
  const missingArchives = m.before.archives.length
    ? await tx.$queryRaw`SELECT x.id FROM unnest(${m.before.archives.map((a) => a.id)}::text[]) AS x(id)
        WHERE NOT EXISTS (SELECT 1 FROM "TrashArchive" a WHERE a.id=x.id AND a."projectId"=${pid})`
    : [];
  const lost = new Set(missingArchives.map((row) => row.id));
  const changed = [
    ...differing(nodeIds, nodes, m.after.nodes),
    ...differing(itemIds, items, m.after.requirements),
    ...m.before.archives.filter((a) => lost.has(a.id) && !nodes.has(a.nodeId)).map(() => null),
  ];
  if (changed.length || state.document.sourceDocumentId !== m.after.document.sourceDocumentId) {
    const names = changed.map((row) => row && nameOf(items.get(row.requirementId) ?? row)).filter(Boolean);
    return { block: 'changed', items: [...new Set(names)].slice(0, 5), itemCount: changed.length };
  }

  const fresh = [...m.nodeIds, ...added];
  // Eski yerine donecek bloklar yeni basligin altinda durabilir.
  const movable = [...m.nodeIds, ...m.before.nodes.filter((n) => 'parentNodeId' in n).map((n) => n.id)];
  const [guards] = await tx.$queryRaw`
    SELECT
      (EXISTS (SELECT 1 FROM "Requirement" WHERE id=ANY(${itemIds}::text[]) AND (locked OR "approvalStatus"<>'Pending'))
       OR EXISTS (SELECT 1 FROM "DocumentPendingChange" WHERE "documentId"=${documentId}
         AND "lastAt">${batch.createdAt})) AS approval,
      (EXISTS (SELECT 1 FROM "ProjectSnapshot" WHERE "projectId"=${pid} AND "createdAt">${batch.createdAt}
         AND ("documentId"=${documentId} OR "documentIds" @> jsonb_build_array(${documentId}::text)))
       OR EXISTS (SELECT 1 FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id=i."snapshotId"
         WHERE s."projectId"=${pid} AND s."createdAt">${batch.createdAt}
           AND i."entityId"=ANY(${[...nodeIds, ...itemIds, documentId]}::text[]))) AS baseline,
      (EXISTS (SELECT 1 FROM "DocumentNode" WHERE "parentNodeId"=ANY(${m.nodeIds}::text[])
         AND NOT id=ANY(${movable}::text[]))
       OR EXISTS (SELECT 1 FROM "FileIntentLink" WHERE "headingId"=ANY(${m.nodeIds}::text[]))
       OR EXISTS (SELECT 1 FROM "Requirement" WHERE "parentId"=ANY(${[...added]}::text[]))
       OR EXISTS (SELECT 1 FROM "Requirement" WHERE id=ANY(${[...added]}::text[])
         AND ("parentId" IS NOT NULL OR "assigneeId" IS NOT NULL OR "componentId" IS NOT NULL))
       OR EXISTS (SELECT 1 FROM "TraceabilityLink" WHERE "projectId"=${pid}
         AND ("fromId"=ANY(${[...added]}::text[]) OR "toId"=ANY(${[...added]}::text[])))) AS linked`;
  if (guards.approval) return { block: 'approval' };
  if (guards.baseline) return { block: 'baseline' };
  if (guards.linked || (fresh.length && (await referencedElsewhere(tx, pid, fresh)))) return { block: 'linked' };
  await assertMayUnlistTx(tx, documentId, { nodeIds: m.nodeIds, actor, lead: isProjectLead(req) });
  const requirements = itemIds.map((id) => items.get(id));
  return { block: null, state: { ...state, document, tests: [], requirements }, nodes };
}

export async function executeRevision(tx, req, batch, plan, reason) {
  const { projectId: pid, manifest: m, id: batchId } = batch;
  const { before, documentId } = m;
  const actor = actorOf(req);
  const { document } = plan.state;
  const files = [
    ...new Set(
      [before.document.sourceDocumentId, ...before.requirements.map((r) => r.sourceDocumentId)].filter(Boolean),
    ),
  ];
  const alive = new Set(
    (files.length
      ? await tx.$queryRaw`SELECT id FROM "ProjectDocument" WHERE "projectId"=${pid} AND id=ANY(${files}::text[])`
      : []
    ).map((row) => row.id),
  );
  // Eski kaynak dosya kutuphaneden silinmisse baglanti bos kalir, icerik yine de doner.
  const withFile = (values) =>
    values.sourceDocumentId && !alive.has(values.sourceDocumentId) ? { ...values, sourceDocumentId: null } : values;

  // Eski bloklar once yerlerine doner: yeni bir basligin altinda kalan blok, baslikla birlikte silinirdi.
  for (const { id, ...old } of before.nodes) {
    const node = plan.nodes.get(id);
    const content = CONTENT_FIELDS.some((field) => field in old);
    if (content) await setVersionMeta(tx, { itemId: id, actor, note: reason, source: 'restore' });
    await tx.documentNode.update({
      where: { id },
      data: { ...old, ...(content ? { version: { increment: 1 } } : {}) },
    });
    if (!PLACE_FIELDS.some((field) => field in old)) continue;
    const place = (row) => JSON.stringify(Object.fromEntries(PLACE_FIELDS.map((field) => [field, row[field]])));
    await audit(tx, pid, {
      action: 'NODE_MOVE',
      entityType: 'document-node',
      entityId: id,
      actor,
      reason,
      field: 'parentNodeId,sortKey',
      oldValue: place(node),
      newValue: place({ ...node, ...old }),
      clearanceLevel: Math.max(node.clearanceLevel, document.clearanceLevel),
      message: 'Güncelleme geri alındı. Blok eski yerine döndü.',
    });
  }

  let recompute = false;
  const update = itemUpdater('requirement');
  for (const { id, ...old } of before.requirements) {
    const body = {
      ...('title' in old ? { title: old.title } : {}),
      ...('description' in old ? { description: old.description } : {}),
      ...('plannedVerificationMethod' in old ? { plannedVerificationMethod: old.plannedVerificationMethod } : {}),
      ...('sourceStatus' in old ? { attributes: { [SOURCE_STATUS]: old.sourceStatus } } : {}),
    };
    if (Object.keys(body).length) {
      const result = await update(
        req,
        pid,
        id,
        { ...body, ...(reason ? { changeNote: reason } : {}) },
        { tx, proposalLabel: 'Güncelleme geri alındı', autoLink: false, versionSource: 'restore' },
      );
      recompute ||= result.changed;
    }
    const moved = SOURCE_FIELDS.filter((field) => field in old);
    const source = Object.fromEntries(moved.map((field) => [field, old[field]]));
    if (moved.length) await tx.requirement.updateMany({ where: { id, projectId: pid }, data: withFile(source) });
  }

  if (m.nodeIds.length) {
    const items = byId(plan.state.requirements);
    await writeRemovalAuditTx(
      tx,
      pid,
      document,
      m.nodeIds.map((id) => {
        const node = plan.nodes.get(id);
        const item = items.get(node.requirementId);
        return {
          id,
          kind: node.kind,
          parentNodeId: node.parentNodeId,
          sortKey: node.sortKey,
          requirementId: node.requirementId,
          testCaseId: null,
          code: item?.text_id,
          title: item?.title,
          heading: node.heading?.slice(0, 200),
          body: node.body?.slice(0, 200),
          clearanceLevel: Math.max(node.clearanceLevel, item?.clearanceLevel ?? 1),
        };
      }),
      { actor, reason, message: `Güncelleme geri alındı [${batchId}]. ${m.nodeIds.length} yeni blok kaldırıldı.` },
    );
    const [{ kept }] = await tx.$queryRaw`SELECT count(*)::int AS kept FROM "DocumentNode"
      WHERE "parentNodeId"=ANY(${m.nodeIds}::text[]) AND NOT id=ANY(${m.nodeIds}::text[])`;
    if (kept) throw unverified();
    await tx.documentNode.deleteMany({ where: { projectId: pid, documentId, id: { in: m.nodeIds } } });
  }
  // Cope giden metin, tablo ve gorseller ayni kimlikle doner; arsiv satiri cop kutusundaki gibi kapanir.
  for (const { id, nodeId } of before.archives) {
    if (plan.nodes.has(nodeId)) continue;
    const [row] = await tx.$queryRaw`SELECT id, payload FROM "TrashArchive"
      WHERE id=${id} AND "projectId"=${pid} AND kind='node' FOR UPDATE`;
    if (!row) throw stale();
    await restoreNodesTx(tx, req, { pid, actor, reason }, row);
    await tx.$executeRaw`DELETE FROM "TrashArchive" WHERE id=${id} AND "projectId"=${pid}`;
  }
  const fresh = before.newRequirementIds.length
    ? await tx.requirement.findMany({
        where: { projectId: pid, id: { in: before.newRequirementIds }, deletedAt: null },
      })
    : [];
  if (fresh.length !== before.newRequirementIds.length) throw stale();
  await softDeleteTx(tx, pid, 'requirement', fresh, {
    actor,
    reason,
    documentGate: { userId: actor },
    messageOf: () => `Güncelleme geri alındı. Kayıt çöp kutusuna taşındı [${batchId}].`,
  });
  // Uyum notu sonradan duzenlendiyse kisinin yazdigi kalir.
  for (const { id, version, remark } of before.compliance) {
    const where = { id, version, projectId: pid };
    if (remark === null) await tx.complianceRecord.deleteMany({ where });
    else await tx.complianceRecord.updateMany({ where, data: { remark, version: { increment: 1 }, updatedBy: actor } });
  }
  // Surum etiketi sonradan elle degistiyse ona dokunulmaz.
  const label = plan.state.document.versionLabel === m.after.document.versionLabel;
  const { versionLabel, ...rest } = before.document;
  await tx.document.update({
    where: { id: documentId },
    data: {
      ...withFile(rest),
      ...(label && versionLabel !== undefined ? { versionLabel } : {}),
      updatedAt: new Date(),
    },
  });

  await verify(tx, pid, m);
  const undoneAt = new Date();
  const proposal = await tx.ingestionProposal.findFirst({
    where: { projectId: pid, id: m.proposalId, committedBy: actor, status: 'committed' },
    select: { id: true, summary: true },
  });
  if (!proposal) throw stale();
  await tx.ingestionProposal.update({
    where: { id: proposal.id },
    data: { summary: { ...proposal.summary, undoneAt: undoneAt.toISOString() }, version: { increment: 1 } },
  });
  const closed = await tx.importUndoBatch.updateMany({
    where: { id: batchId, projectId: pid, actorId: actor, undoneAt: null },
    data: { undoneAt, manifest: { ...m, before: null, after: null, nonce: null } },
  });
  if (closed.count !== 1) throw stale();
  await audit(tx, pid, {
    actor,
    reason,
    action: 'DOCUMENT_REVISION_UNDO',
    entityType: 'spec-document',
    entityId: documentId,
    textId: document.code,
    message: 'Dosyayla yapılan güncelleme geri alındı. Doküman güncellemeden önceki haline döndü.',
  });
  await audit(tx, pid, {
    actor,
    reason,
    entityType: 'import',
    entityId: batchId,
    action: 'IMPORT_UNDO',
    clearanceLevel: batch.clearanceLevel,
    oldValue: JSON.stringify(batch.counts),
    message: `İçe aktarma geri alındı [${batchId}].`,
  });
  return { undoneAt, recompute };
}

/** Son bakis: bir satir eski degerine donmediyse butun islem bozulur. */
async function verify(tx, pid, m) {
  const now = await revisionSnapshot(tx, pid, m.documentId);
  const nodes = byId(now.nodes);
  const items = byId(now.requirements);
  const text = (html) => richPlainText(html).replace(/\s+/g, ' ').trim();
  const ok =
    m.nodeIds.every((id) => !nodes.has(id)) &&
    m.before.archives.every(({ nodeId }) => nodes.has(nodeId)) &&
    m.before.nodes.every(({ id, ...old }) => nodes.has(id) && !oldValues(old, nodes.get(id), Object.keys(old))) &&
    m.before.requirements.every(({ id, ...old }) => {
      const row = items.get(id);
      return (
        row &&
        (!('title' in old) || old.title === row.title) &&
        (!('description' in old) || text(old.description) === text(row.description)) &&
        (!('sourceStatus' in old) || (old.sourceStatus ?? null) === (row.sourceStatus ?? null))
      );
    });
  if (!ok) throw unverified();
}
