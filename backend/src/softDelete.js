// ============================================================================
//  softDelete.js — K9 silme modeli (REQ-13, REQ-30, TRC-14, DOM-09/10).
//
//  Gereksinim / test / sozluk terimi artik FIZIKSEL olarak silinmez:
//  `deletedAt` damgalanir (cop kutusu). RequirementHistory, Comment, Approval
//  ve atamalar DOKUNULMADAN kalir; yalniz izlenebilirlik baglari kaldirilir ve
//  cocuklarin parentId'si bosa cekilir. Ikisi de geri yukleme icin DELETE
//  audit satirinin oldValue JSON'una yazilir (sema eklemeden):
//    { text_id, title, description, type, parentId, children:[id],
//      links:[{fromId,toId,type,isSuspect}], mergedInto? }
//  Gorunurluk: db.js istek-kapsamli genisletme bu modellerde varsayilan
//  `deletedAt: null` suzgeci uygular; `where` icinde `deletedAt` ACIKCA
//  verilirse suzgec eklenmez (cop kutusu / geri yukleme / kalici silme).
// ============================================================================
import { loadMapItemLinks } from './mapItemLinks.js';
import { resetVotes } from './approvals.js';
import { TREE_LINK_TYPE } from './dataModel.js';
import { assertClearance, getScopeValue } from './access.js';
import { adoptParentFromLinkTx, ensurePrimaryLinkTx, isPrimaryParentType, wouldCreateCycle } from './hierarchy.js';

export const TRASH_MODELS = { requirement: 'requirement', testcase: 'testCase', glossary: 'glossaryTerm' };
const DELETED = { not: null };
const SNAPSHOT_TEXT_MAX = 2000;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const cut = (v) =>
  typeof v === 'string' && v.length > SNAPSHOT_TEXT_MAX ? `${v.slice(0, SNAPSHOT_TEXT_MAX)}…` : (v ?? null);

/** Silinen kaydin okunabilir anlik goruntusu (+ geri yukleme bilgisi). */
export function deletionSnapshot(row, extra = {}) {
  return JSON.stringify({
    text_id: row.text_id,
    title: cut(row.title ?? row.term ?? null),
    description: cut(row.description ?? row.definition ?? null),
    type: row.type ?? null,
    ...extra,
  });
}

// A scoped ORM read would omit classified children of a visible parent.
export async function editableRequirementChildrenTx(tx, projectId, parentIds) {
  const rows = await tx.$queryRaw`SELECT id, "parentId", "clearanceLevel" FROM "Requirement"
    WHERE "projectId" = ${projectId} AND "parentId" = ANY(${parentIds}::text[]) AND "deletedAt" IS NULL`;
  for (const row of rows) assertClearance(row.clearanceLevel);
  return rows;
}

/**
 * Satirlari cop kutusuna tasir (cagiranin transaction'i icinde).
 * @param {object} opts { reason, actor, messageOf(row), extraOf?(row), links? }
 *   links: verilirse anlik goruntuye bu baglar yazilir (merge: yeniden
 *   yonlendirmeden ONCEKI baglar).
 */
export async function softDeleteTx(
  tx,
  pid,
  entityType,
  rows,
  { reason, actor, messageOf, extraOf, links, documentGate } = {},
) {
  if (rows.length === 0) return 0;
  const ids = rows.map((r) => r.id);
  // Interactive trash, merge and restores opt in. Import reconciliation owns
  // its per-row policy; do not infer the gate from the presence of an actor.
  if (documentGate)
    await documentTrashGateTx(tx, pid, entityType, ids, {
      userId: documentGate.userId ?? getScopeValue('readerId'),
      actor,
      reason,
    });
  const touching = { projectId: pid, OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] };
  const current = await tx.traceabilityLink.findMany({
    where: touching,
    select: { fromId: true, toId: true, type: true, isSuspect: true, rationale: true },
  });
  const snapLinks = links ?? current;
  let children = [];
  if (entityType === 'requirement') {
    children = documentGate
      ? await editableRequirementChildrenTx(tx, pid, ids)
      : await tx.requirement.findMany({
          where: { projectId: pid, parentId: { in: ids } },
          select: { id: true, parentId: true },
        });
    if (documentGate && children.length) {
      const removed = new Set(ids);
      const retained = children.filter((c) => !removed.has(c.id));
      await guardPlacedItemChangesTx(
        tx,
        pid,
        entityType,
        retained.map((c) => c.id),
        documentGate.userId ?? actor,
        'content_changed',
      );
      await auditChildParentsTx(tx, pid, retained, null, actor, reason);
    }
    if (children.length)
      await tx.requirement.updateMany({ where: { id: { in: children.map((c) => c.id) } }, data: { parentId: null } });
  }
  if (current.length) await tx.traceabilityLink.deleteMany({ where: touching });
  const data = { deletedAt: new Date(), deletedBy: actor ?? null, deleteReason: reason ?? null };
  if (entityType === 'requirement') data.parentId = null;
  const { count } = await tx[TRASH_MODELS[entityType]].updateMany({
    where: { projectId: pid, id: { in: ids }, deletedAt: null },
    data,
  });
  if (count !== ids.length) throw bad('Kayıt başka bir işlemde silindi. Tekrar deneyin.', 409);
  await tx.auditLog.createMany({
    data: rows.map((row) => ({
      projectId: pid,
      action: 'DELETE',
      entityType,
      entityId: row.id,
      textId: row.text_id,
      message: messageOf(row),
      reason: reason ?? null,
      actor: actor ?? null,
      oldValue: deletionSnapshot(row, {
        parentId: row.parentId ?? null,
        children: children.filter((c) => c.parentId === row.id).map((c) => c.id),
        links: snapLinks
          .filter((l) => l.fromId === row.id || l.toId === row.id)
          .map((l) => ({
            fromId: l.fromId,
            toId: l.toId,
            type: l.type,
            isSuspect: !!l.isSuspect,
            ...(l.rationale ? { rationale: l.rationale } : {}),
          })),
        ...(extraOf ? extraOf(row) : {}),
      }),
    })),
  });
  return count;
}

const gateError = (message, status, code, extra) =>
  Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });

async function auditChildParentsTx(tx, pid, rows, parentId, actor, reason) {
  if (!rows.length) return;
  await tx.auditLog.createMany({
    data: rows.map((row) => ({
      projectId: pid,
      entityType: 'requirement',
      entityId: row.id,
      action: 'MOVE',
      field: 'parentId',
      oldValue: row.parentId,
      newValue: parentId,
      actor,
      reason,
      message: 'Çöp kutusu işlemi sırasında gereksinimin üst bağlantısı değişti.',
    })),
  });
}

/**
 * Tur 3 (2): belgeye yerlestirilmis madde cop kutusuna atilirken
 *  - onayi tamamlanmis belge  -> 409 DOCUMENT_APPROVED (once yeniden acilmali),
 *  - acik turu ya da onaylayani olan belge, yonetici olmayan -> 409 REMOVAL_VIA_DOCUMENT
 *    (blogun silinmesini belgede onermeli; silme onerisi kabul edilince madde belgeden cikar),
 *  - yonetici -> acik turdaki onaylar duser ('block_removed'); kaldirilan blok degisiklik izlemesine yazilir.
 * documentGate: { userId }
 */
async function editablePlacementsTx(tx, pid, entityType, ids, userId) {
  if (!ids.length || (entityType !== 'requirement' && entityType !== 'testcase')) return [];
  const col = entityType === 'requirement' ? 'requirementId' : 'testCaseId';
  const rows = await tx.$queryRawUnsafe(
    `SELECT n.id, n."documentId", n.kind, n.heading, n.body, n."parentNodeId", n."sortKey", n."requirementId", n."testCaseId",
            GREATEST(n."clearanceLevel", COALESCE(r."clearanceLevel", t."clearanceLevel", 1))::int AS "clearanceLevel",
            COALESCE(r.text_id, t.text_id) AS code, COALESCE(r.title, t.title) AS title,
            d.code AS "docCode", d."ownerId", q.stage, d.status AS "docStatus", d."approvalCompletedAt", d."approverIds", d."clearanceLevel" AS "docLevel",
            EXISTS (SELECT 1 FROM "DocumentApprovalRound" x WHERE x."documentId" = d.id AND x.status = 'open') AS "openRound",
            gitsis_document_manager($1, d.id, $2) AS manager
       FROM "DocumentNode" n
       JOIN "Document" d ON d.id = n."documentId"
       LEFT JOIN "QdmsProcess" q ON q."documentId" = d.id
       LEFT JOIN "Requirement" r ON r.id = n."requirementId"
       LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
      WHERE d."projectId" = $1 AND n."projectId" = $1 AND n."${col}" = ANY($3::text[])
      ORDER BY d.id, n.id`,
    pid,
    userId ?? null,
    ids,
  );
  // Placements can have a higher label than an otherwise readable item.
  for (const r of rows) assertClearance(Math.max(r.docLevel, r.clearanceLevel));
  const done = rows.find((r) => r.docStatus === 'approved' || r.approvalCompletedAt);
  if (done)
    throw gateError(
      `Onaylanmış ${done.docCode} belgesini değiştirmek için önce yeniden açın.`,
      409,
      'DOCUMENT_APPROVED',
      { documentId: done.documentId, documentCode: done.docCode },
    );
  const { assertEditableMany } = await import('./editLocks.js');
  await assertEditableMany(tx, entityType, ids, userId);
  await assertEditableMany(
    tx,
    'documentNode',
    rows.map((r) => r.id),
    userId,
  );
  return rows;
}

// Project restore can revive or update an item without moving its placement.
// Merge can change the survivor's label or reparent a child without a version bump.
export async function guardPlacedItemChangesTx(tx, pid, entityType, ids, userId, why) {
  const rows = await editablePlacementsTx(tx, pid, entityType, ids, userId);
  for (const did of new Set(rows.filter((r) => r.openRound).map((r) => r.documentId)))
    await tx.$executeRaw`SELECT gitsis_doc_round_invalidate(${did}, ${why})`;
}

export async function documentTrashGateTx(tx, pid, entityType, ids, { userId, actor, reason }) {
  const rows = await editablePlacementsTx(tx, pid, entityType, ids, userId);
  if (!rows.length) return;
  const { assertPlacementEdit } = await import('./qdmsGuard.js');
  for (const row of rows) assertPlacementEdit({ ...row, status: row.docStatus }, userId);
  const guarded = rows.find((r) => (r.openRound || (r.approverIds || []).length) && !r.manager);
  if (guarded)
    throw gateError(
      `${guarded.code ?? 'Madde'} ${guarded.docCode} belgesinde. Belgede silinmesini önerin; yalnız belge yöneticisi doğrudan siler.`,
      409,
      'REMOVAL_VIA_DOCUMENT',
      { documentId: guarded.documentId, documentCode: guarded.docCode, nodeId: guarded.id },
    );
  const { writeRemovalAuditTx } = await import('./documentRounds.js');
  const byDoc = new Map();
  for (const r of rows) {
    if (!byDoc.has(r.documentId)) byDoc.set(r.documentId, []);
    byDoc.get(r.documentId).push(r);
  }
  for (const [did, list] of byDoc) {
    const d = list[0];
    if (d.openRound) await tx.$executeRaw`SELECT gitsis_doc_round_invalidate(${did}, 'block_removed')`;
    await writeRemovalAuditTx(
      tx,
      pid,
      { id: did, code: d.docCode, clearanceLevel: d.docLevel },
      list.map((x) => ({
        id: x.id,
        kind: x.kind,
        heading: x.heading ? String(x.heading).slice(0, 200) : x.heading,
        body: x.body ? String(x.body).slice(0, 200) : x.body,
        parentNodeId: x.parentNodeId,
        sortKey: x.sortKey,
        requirementId: x.requirementId,
        testCaseId: x.testCaseId,
        code: x.code,
        title: x.title,
        clearanceLevel: x.clearanceLevel,
      })),
      {
        action: 'NODE_ITEM_TRASHED',
        actor,
        reason,
        message: `${d.docCode}: belgedeki ${list.length} madde çöp kutusuna taşındı.`,
      },
    );
  }
}

// Canli (silinmemis) dugumu cozer — bag dogrulamasi icin (server.js resolveNode ile ayni bicim).
export async function liveNode(tx, pid, id) {
  if (typeof id !== 'string') return null;
  const r = await tx.requirement.findFirst({ where: { id, projectId: pid } });
  if (r) return { kind: 'requirement', node: r };
  const t = await tx.testCase.findFirst({ where: { id, projectId: pid } });
  if (t) return { kind: 'test', node: t };
  const g = await tx.glossaryTerm.findFirst({ where: { id, projectId: pid } });
  return g ? { kind: 'glossary', node: { ...g, type: 'Glossary' } } : null;
}

export async function findDeleted(client, pid, entityType, id) {
  const model = TRASH_MODELS[entityType];
  if (!model) throw bad('Geçersiz entityType (requirement | testcase | glossary).');
  const row =
    typeof id === 'string'
      ? await client[model].findFirst({ where: { id, projectId: pid, deletedAt: DELETED } })
      : null;
  if (!row) throw bad('Silinmiş kayıt bulunamadı.', 404);
  return row;
}

async function lastDeleteSnapshot(tx, pid, id) {
  const del = await tx.auditLog.findFirst({
    where: { projectId: pid, entityId: id, action: 'DELETE' },
    orderBy: { createdAt: 'desc' },
  });
  try {
    const snap = JSON.parse(del?.oldValue || '{}');
    return snap && typeof snap === 'object' ? snap : {};
  } catch {
    return {};
  }
}

/**
 * Cop kutusundan geri yukler: ayni id/text_id, history/yorum/atamalar zaten
 * yerinde. Onay durumu sifirlanir (Pending, kilitsiz, oylar sifir). Eski ust
 * hala gecerliyse geri baglanir; ust'u bos kalmis eski cocuklar geri alinir;
 * iki ucu da canli olan baglar tip kurali dogrulanarak yeniden kurulur.
 *
 * K13: agac ve birincil Satisfies bagi BIRLIKTE geri kurulur — parentId
 * kurulan her dugum (kaydin kendisi + geri alinan cocuklar) icin birincil bag
 * eksikse tamamlanir; eski ust geri gelemediyse, geri kurulan Satisfies
 * baglarindan TEK aday varsa o ust benimsenir. Kilitli bir ust/cocuk (PM
 * olmayan icin) agaca da baga da baglanmaz (TRC-11). `withChildren: true`:
 * kaydin silinirken sahip oldugu (ve hala cop kutusunda olan) cocuklar da
 * ozyinelemeli geri yuklenir (childPolicy=cascade ile silinen alt agac).
 *
 * Tur 2 (B2-6): ust baglantisi (kaydin kendisi ve geri alinan cocuklar) dongu olusturacaksa
 * yazilmaz; `skippedParents` ({ id, parentId, reason: 'cycle' }) ile bildirilir.
 * Tur 2 (B2-7): `withChildren` alt agacindaki her kayit `canRestore(row)` ile denetlenir
 * (cagiran: o kaydin bileseninde `delete` izni). Verilmezse guvenli varsayilan: Proje
 * Yurutucusu her kaydi, digerleri yalniz ust kayitla AYNI tipteki kayitlari geri alir.
 * Reddedilen alt kayit cop kutusunda kalir ve `skippedChildren` ({ id, text_id, reason:
 * 'forbidden' }) ile bildirilir.
 */
export async function restoreTx(
  tx,
  pid,
  entityType,
  id,
  { actor, isPM, reason = null, withChildren = false, canRestore = null },
) {
  const model = TRASH_MODELS[entityType];
  const row = await findDeleted(tx, pid, entityType, id);
  const snap = await lastDeleteSnapshot(tx, pid, id);
  const data = { deletedAt: null, deletedBy: null, deleteReason: null };
  if (entityType !== 'glossary') Object.assign(data, { approvalStatus: 'Pending', locked: false });
  // Test sonucu (status/verificationStatus) kosum kayitlarindan turer; geri yuklemeden sonra kaskad hesaplar.
  const restored = await tx[model].update({ where: { id, deletedAt: DELETED }, data });
  // Onaylı belgeden çıkarılacak bir maddenin eski konumu bağ izni veremez.
  const unfiledFrom =
    entityType === 'glossary' ? null : await restoreDocumentPlacementTx(tx, pid, entityType, id, actor);
  const { traceWriteAccessTx } = await import('./chainCommon.js');
  const access = await traceWriteAccessTx(tx, pid, actor);
  const asReq = (node) => ({ kind: 'requirement', node });
  const skippedLinks = [];
  const snapshots = Array.isArray(snap.links) ? snap.links : [];
  const kidIds = Array.isArray(snap.children) ? snap.children.filter((k) => typeof k === 'string') : [];
  const parentIssue = async (parent, child, checkMap) => {
    const issue = access.issue(asReq(parent), asReq(child), TREE_LINK_TYPE);
    if (issue) return issue;
    if (!access.model.validateParentType(child, parent).ok) return 'invalid';
    const mapped = checkMap(parent.id, child.id, TREE_LINK_TYPE);
    if (!mapped.ok) return mapped.code;
    return (await wouldCreateCycle(tx, pid, child.id, parent.id)) ? 'cycle' : null;
  };

  let parentId = null;
  const children = [];
  const restoredChildren = [];
  const skippedParents = [];
  const skippedChildren = [];
  if (entityType === 'requirement') {
    if (typeof snap.parentId === 'string') {
      const parent = await tx.requirement.findFirst({ where: { id: snap.parentId, projectId: pid } });
      const why = parent
        ? await parentIssue(parent, restored, await loadMapItemLinks(tx, pid, [id, parent.id], access.model))
        : null;
      if (why) skippedParents.push({ id, parentId: parent.id, reason: why });
      else if (parent) {
        const level = Math.max(row.clearanceLevel ?? 1, parent.clearanceLevel ?? 1);
        await tx.requirement.update({
          where: { id },
          data: { parentId: parent.id, ...(level !== row.clearanceLevel ? { clearanceLevel: level } : {}) },
        });
        parentId = parent.id;
      }
    }
    // withChildren: cop kutusundaki cocuklar ONCE geri gelir (ust artik canli)
    // -> kendi agac/birincil baglarini kurarlar; bu kaydin bag dongusunde de
    // "missing_end" diye atlanmazlar.
    if (withChildren) {
      const allowed = canRestore ?? ((kid) => Boolean(isPM) || kid.type === row.type);
      for (const kidId of kidIds) {
        const gone = await tx.requirement.findFirst({ where: { id: kidId, projectId: pid, deletedAt: DELETED } });
        if (!gone) continue;
        if (!(await allowed(gone))) {
          skippedChildren.push({ id: kidId, text_id: gone.text_id, reason: 'forbidden' });
          continue;
        }
        const sub = await restoreTx(tx, pid, 'requirement', kidId, {
          actor,
          isPM,
          reason,
          withChildren: true,
          canRestore: allowed,
        });
        restoredChildren.push({ id: kidId, text_id: gone.text_id }, ...sub.restoredChildren);
        skippedChildren.push(...sub.skippedChildren);
        skippedParents.push(...sub.skippedParents);
        skippedLinks.push(...sub.skippedLinks);
      }
    }
  }
  // Alt maddeler geri geldikten sonra gerçek, canlı yerleşimlerini oku.
  const linkIds = snapshots.flatMap((l) => [l?.fromId, l?.toId]).filter((x) => typeof x === 'string');
  const checkMap = await loadMapItemLinks(tx, pid, [id, ...kidIds, ...linkIds], access.model);
  if (entityType === 'requirement' && kidIds.length) {
    const kids = await tx.requirement.findMany({ where: { projectId: pid, id: { in: kidIds }, parentId: null } });
    for (const k of kids) {
      const why = await parentIssue(restored, k, checkMap);
      if (why) skippedParents.push({ id: k.id, parentId: id, reason: why });
      else children.push(k.id);
    }
    if (children.length) {
      await guardPlacedItemChangesTx(tx, pid, 'requirement', children, actor, 'content_changed');
      await tx.requirement.updateMany({ where: { id: { in: children } }, data: { parentId: id } });
      await auditChildParentsTx(
        tx,
        pid,
        children.map((kid) => ({ id: kid, parentId: null })),
        id,
        actor,
        reason,
      );
    }
  }

  const links = [];
  for (const l of snapshots) {
    const from = await liveNode(tx, pid, l?.fromId);
    const to = await liveNode(tx, pid, l?.toId);
    let why = access.issue(from, to, l?.type);
    if (!why && l.fromId !== id && l.toId !== id) why = 'invalid';
    if (!why) why = checkMap(l.fromId, l.toId, l.type).code;
    if (!why && l.type === TREE_LINK_TYPE && (await wouldCreateCycle(tx, pid, l.toId, l.fromId))) why = 'cycle';
    if (why) {
      skippedLinks.push({ fromId: l?.fromId, toId: l?.toId, type: l?.type, reason: why });
      continue;
    }
    const dup = await tx.traceabilityLink.findFirst({
      where: { projectId: pid, fromId: l.fromId, toId: l.toId, type: l.type },
    });
    if (!dup)
      await tx.traceabilityLink.create({
        data: {
          projectId: pid,
          fromId: l.fromId,
          toId: l.toId,
          type: l.type,
          isSuspect: !!l.isSuspect,
          rationale: typeof l.rationale === 'string' && l.rationale ? l.rationale : null,
          createdBy: actor,
        },
      });
    links.push({ fromId: l.fromId, toId: l.toId, type: l.type });
  }

  // K13: agac <-> birincil bag tutarliligi.
  let adoptedParent = false;
  if (entityType === 'requirement') {
    const self = await tx.requirement.findFirst({ where: { id, projectId: pid } });
    if (self.parentId) {
      await ensurePrimaryLinkTx(tx, pid, self, { actor, why: 'geri yükleme' });
    } else {
      const sat = await tx.traceabilityLink.findMany({
        where: { projectId: pid, toId: id, type: TREE_LINK_TYPE },
        select: { fromId: true },
      });
      const ups = sat.length
        ? await tx.requirement.findMany({ where: { projectId: pid, id: { in: sat.map((x) => x.fromId) } } })
        : [];
      const cands = [];
      for (const p of ups)
        if (isPrimaryParentType(p, self, access.model) && !(await parentIssue(p, self, checkMap))) cands.push(p);
      if (cands.length === 1) {
        const r = await adoptParentFromLinkTx(tx, pid, cands[0], self, { actor });
        if (r.adopted) {
          adoptedParent = true;
          parentId = cands[0].id;
        }
      }
    }
    for (const kidId of children) {
      const kid = await tx.requirement.findFirst({ where: { id: kidId, projectId: pid } });
      if (kid) await ensurePrimaryLinkTx(tx, pid, kid, { actor, why: 'geri yükleme' });
    }
  }

  const votesReset = entityType === 'glossary' ? 0 : await resetVotes(tx, pid, entityType, id);
  await tx.auditLog.create({
    data: {
      projectId: pid,
      action: 'RESTORE',
      entityType,
      entityId: id,
      textId: row.text_id,
      actor,
      reason,
      oldValue: JSON.stringify({ deletedAt: row.deletedAt, deletedBy: row.deletedBy, deleteReason: row.deleteReason }),
      newValue: JSON.stringify({
        parentId,
        adoptedParent,
        children,
        links,
        skippedLinks,
        votesReset,
        ...(skippedParents.length ? { skippedParents } : {}),
        ...(skippedChildren.length ? { skippedChildren } : {}),
        ...(unfiledFrom ? { unfiledFrom } : {}),
      }),
      message: `Çöp kutusundan geri yüklendi: ${row.text_id} (${links.length} bağ geri kuruldu, ${skippedLinks.length} atlandı).`,
    },
  });
  return {
    row: await tx[model].findFirst({ where: { id } }),
    parentId,
    adoptedParent,
    children,
    restoredChildren,
    links,
    skippedLinks,
    votesReset,
    skippedParents,
    skippedChildren,
    unfiledFrom,
  };
}

/**
 * Tur 3 (2): geri yuklenen madde onayi tamamlanmis bir belgede duruyorsa onayli icerige onaysiz geri
 * girmez: blogu kaldirilir, madde belgesiz kalir ({ documentId, code } doner). Tamamlanmamis belgede
 * blok yerinde kalir; acik turdaki onaylar duser ('block_added').
 */
async function restoreDocumentPlacementTx(tx, pid, entityType, id, actor) {
  const col = entityType === 'requirement' ? 'requirementId' : 'testCaseId';
  const nodes = await tx.$queryRawUnsafe(
    `SELECT n.id, n."parentNodeId", n."documentId", GREATEST(n."clearanceLevel", d."clearanceLevel") AS level,
            d.code, d.status, d."approvalCompletedAt",
            EXISTS (SELECT 1 FROM "DocumentApprovalRound" x WHERE x."documentId" = d.id AND x.status = 'open') AS "openRound"
       FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId"
      WHERE n."${col}" = $1 AND n."projectId" = $2 AND d."projectId" = $2 FOR UPDATE OF n`,
    id,
    pid,
  );
  let unfiledFrom = null;
  for (const n of nodes) {
    assertClearance(n.level);
    if (n.status === 'approved' || n.approvalCompletedAt) {
      // Prisma hides placements of trashed items. Inspect physical children
      // before the cascading FK delete, and preserve their placement IDs.
      const children = await tx.$queryRaw`
        SELECT c.id, c."projectId", c."documentId", c."clearanceLevel", c."requirementId", c."testCaseId",
               (r."deletedAt" IS NOT NULL OR t."deletedAt" IS NOT NULL) AS trashed
          FROM "DocumentNode" c LEFT JOIN "Requirement" r ON r.id = c."requirementId"
          LEFT JOIN "TestCase" t ON t.id = c."testCaseId"
         WHERE c."parentNodeId" = ${n.id} FOR UPDATE OF c`;
      for (const c of children) assertClearance(c.clearanceLevel);
      if (children.some((c) => !c.trashed || c.projectId !== pid || c.documentId !== n.documentId))
        throw gateError('Alt blokları taşımak için önce belgeyi yeniden açın.', 409, 'DOCUMENT_APPROVED');
      const { assertEditableMany } = await import('./editLocks.js');
      await assertEditableMany(tx, 'documentNode', [n.id, ...children.map((c) => c.id)], actor);
      await assertEditableMany(tx, entityType, [id], actor);
      await assertEditableMany(tx, 'requirement', children.map((c) => c.requirementId).filter(Boolean), actor);
      await assertEditableMany(tx, 'testcase', children.map((c) => c.testCaseId).filter(Boolean), actor);
      if (children.length)
        await tx.$executeRaw`UPDATE "DocumentNode" SET "parentNodeId" = ${n.parentNodeId}, "updatedAt" = now()
          WHERE "parentNodeId" = ${n.id} AND "projectId" = ${pid} AND "documentId" = ${n.documentId}`;
      await tx.documentNode.delete({ where: { id: n.id } });
      unfiledFrom ??= { documentId: n.documentId, code: n.code };
      await tx.auditLog.create({
        data: {
          projectId: pid,
          action: 'NODE_UNFILED_ON_RESTORE',
          entityType: 'spec-document',
          entityId: n.documentId,
          textId: n.code,
          actor: actor ?? null,
          oldValue: JSON.stringify({ nodeId: n.id, [col]: id, retainedChildCount: children.length }),
          message: `Geri yüklenen madde onaylı ${n.code} belgesinden çıkarıldı (belgesiz).`,
        },
      });
    } else if (n.openRound) {
      await tx.$executeRaw`SELECT gitsis_doc_round_invalidate(${n.documentId}, 'block_added')`;
    }
  }
  return unfiledFrom;
}

/** Kalici silme (yalniz cop kutusundaki kayit): history CASCADE, yorum/oy temizlenir. */
// Asama 5 (purge saklama): PURGE audit satirinda kosum kanitinin ozeti icin ust sinir.
const PURGE_RUN_SUMMARY_MAX = 200;

/**
 * Kalici silme. Test senaryosunun kosum (TestRun) kayitlari FK cascade ile
 * SILINECEGI icin dogrulama kaniti ancak acik onayla yok edilir:
 * `purgeEvidence !== true` iken kosumu olan test icin 409
 * PURGE_EVIDENCE_REQUIRED (details.runs). Onayla silinirse silinen tum bagimli
 * kayitlarin SAYILARI ve kosumlarin ozeti (seq/sonuc/tarih/kosan/kanit dokumani)
 * PURGE audit satirina yazilir.
 */
export async function purgeTx(tx, pid, entityType, id, { actor, reason, purgeEvidence = false }) {
  const model = TRASH_MODELS[entityType];
  const row = await findDeleted(tx, pid, entityType, id);
  const ref = { projectId: pid, entityType, entityId: id };
  // Not: db.js cop kutusundaki testin kosumlarini Prisma okumalarinda gizler;
  // bu yuzden ham SQL. Kosum testin etiketini tasir ve test (findDeleted) bu
  // istegin seviyesinde zaten gorunur -> ek clearance suzgeci gerekmez.
  const runRows =
    entityType === 'testcase'
      ? await tx.$queryRaw`
          SELECT "id", "seq", "result", "testVersion", "executedAt", "executedById", "executedByName",
                 "evidenceDocumentId"
          FROM "TestRun" WHERE "projectId" = ${pid} AND "testCaseId" = ${id} ORDER BY "seq" ASC`
      : [];
  if (runRows.length > 0 && purgeEvidence !== true) {
    throw Object.assign(
      new Error(
        `Bu test senaryosunun ${runRows.length} koşum kaydı (doğrulama kanıtı) var. Kalıcı silme koşumları da yok eder. ` +
          'Kalıcı silmeyi onaylamak için purgeEvidence: true ve gerekçe gönderin.',
      ),
      { status: 409, code: 'PURGE_EVIDENCE_REQUIRED', details: { runs: runRows.length } },
    );
  }
  const history =
    entityType === 'requirement' ? await tx.requirementHistory.count({ where: { requirementId: id } }) : 0;
  const comments = (await tx.comment.deleteMany({ where: ref })).count;
  const approvals = entityType === 'glossary' ? 0 : (await tx.approval.deleteMany({ where: ref })).count;
  const links = (
    await tx.traceabilityLink.deleteMany({ where: { projectId: pid, OR: [{ fromId: id }, { toId: id }] } })
  ).count;
  // TRC-10: kalici silinen kayda giden ve istegin seviyesinde GORUNMEYEN baglar
  // (ust seviyeli uca bagli) da silinir; aksi halde var olmayan kayda isaret eden
  // yetim bag kalirdi. Bilincli istisna: ham SQL clearance suzgecsizdir ama
  // yalniz bu kaydin baglarini siler, hicbir satiri istemciye dondurmez.
  await tx.$executeRaw`
    DELETE FROM "TraceabilityLink" WHERE "projectId" = ${pid} AND ("fromId" = ${id} OR "toId" = ${id})`;
  // Tur 2 (B2-8): oge kalici silinince ona bagli acik is kayitlari kapanir / kalkar (ham SQL:
  // istegin gizlilik seviyesinin ustundeki satirlar da). Acik oneri geri cekilir, acik yorum
  // dizisi cozulur, bekleyen degisiklik talebi hedefi feragat edilir; son tarih, izleme ve
  // duzenleme kilidi silinir.
  const gone = 'Hedef öğe kalıcı olarak silindi.';
  const proposals = await tx.$executeRaw`
    UPDATE "ChangeProposal" SET status = 'withdrawn', "decidedBy" = ${actor ?? null}, "decidedAt" = now(),
           "decisionReason" = ${gone}, "updatedAt" = now()
     WHERE "projectId" = ${pid} AND "entityType" = ${entityType} AND "entityId" = ${id} AND status = 'open'`;
  const threads = await tx.$executeRaw`
    UPDATE "CommentThread" SET status = 'resolved', "resolvedBy" = ${actor ?? null}, "resolvedAt" = now(),
           "updatedAt" = now()
     WHERE "projectId" = ${pid} AND "entityType" = ${entityType} AND "entityId" = ${id}
       AND status IN ('open', 'reopened')`;
  const changeRequestTargets = await tx.$executeRaw`
    UPDATE "ChangeRequestTarget" SET status = 'waived', "waivedReason" = ${gone}, "waivedBy" = ${actor ?? null},
           "waivedAt" = now(), "updatedAt" = now()
     WHERE "projectId" = ${pid} AND "entityType" = ${entityType} AND "entityId" = ${id} AND status = 'pending'`;
  await tx.$executeRaw`
    DELETE FROM "ApprovalDeadline" WHERE "projectId" = ${pid} AND scope = ${entityType} AND "targetId" = ${id}`;
  await tx.$executeRaw`
    DELETE FROM "Watch" WHERE "projectId" = ${pid} AND "entityType" = ${entityType} AND "entityId" = ${id}`;
  await tx.$executeRaw`
    DELETE FROM "EditLock" WHERE "projectId" = ${pid} AND "entityType" = ${entityType} AND "entityId" = ${id}`;
  const runs = runRows.length;
  const evidenceDocuments = [...new Set(runRows.map((r) => r.evidenceDocumentId).filter(Boolean))];
  await tx[model].delete({ where: { id, deletedAt: DELETED } });
  const counts = { history, comments, approvals, links, runs, proposals, threads, changeRequestTargets };
  await tx.auditLog.create({
    data: {
      projectId: pid,
      action: 'PURGE',
      entityType,
      entityId: id,
      textId: row.text_id,
      actor,
      reason,
      oldValue: deletionSnapshot(row, {
        ...counts,
        ...(runs
          ? {
              purgeEvidence: true,
              evidenceDocuments,
              runSummary: runRows.slice(-PURGE_RUN_SUMMARY_MAX).map((r) => ({
                seq: r.seq,
                result: r.result,
                testVersion: r.testVersion,
                executedAt: r.executedAt,
                executedById: r.executedById,
                executedByName: r.executedByName,
              })),
            }
          : {}),
      }),
      message:
        `Kalıcı olarak silindi: ${row.text_id} (${history} sürüm, ${comments} yorum, ${approvals} oy, ${links} bağ` +
        (entityType === 'testcase' ? `, ${runs} koşum kaydı` : '') +
        ').',
    },
  });
  return counts;
}
