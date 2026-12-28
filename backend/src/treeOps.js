// ============================================================================
//  treeOps.js — PBS agaci yapisal islemleri (Issue #9 / Adim 3): tasima
//  (move), bolme (split), birlestirme (merge). Hepsi atomik transaction
//  icinde; dongusel tasima Recursive CTE ile engellenir (400); text_id'ler
//  hicbir zaman bozulmaz/yeniden kullanilmaz (idGen.js kara listesi).
//
//  Kararlastirilan semantik (Issue #9 / Adim 3 checkpoint):
//    Split : orijinal text_id + tum TraceabilityLink/testler BIRINCIL parcada
//            kalir; yeni parca(lar) ayni ust dugume (parentId + Satisfies
//            bagi) baglanir ama Verifies/Assigned-To bagsiz/bos baslar.
//    Merge : en eski (createdAt) gereksinim hayatta kalir (survivor); digerlerinin
//            TUM baglari + cocuklari survivor'a relink edilir, sonra COP KUTUSUNA
//            tasinirlar (K9 soft-delete: icerik/history/yorum/oy/atama korunur,
//            geri yuklenebilir); DELETE audit'i onceki baglari + survivor'u yazar.
// ============================================================================
import { assertUuid } from './tree.js';
import { TREE_LINK_TYPE } from './dataModel.js';
import { assertMapItemLink, withMapItemLinks } from './mapItemLinks.js';
import { traceWriteAccessTx } from './chainCommon.js';
import { currentClearance } from './access.js';
import { requestWithProjectRole, permits } from './permissions.js';
import { nextTextId } from './idGen.js';
import { nextTdk28Ids } from './tdk28.js';
import { editableRequirementChildrenTx, guardPlacedItemChangesTx, liveNode, softDeleteTx } from './softDelete.js';
import { finalizeProjectTx } from './txHooks.js';
import { ensurePrimaryLinkTx, reconcileHierarchyTx, setParentTx, wouldCreateCycle } from './hierarchy.js';
import { lockProject } from './baselines.js';
import { allocatePartNo, PART_NO_AUDIT_FIELD } from './partNo.js';
import { assertEditableMany } from './editLocks.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { assertTrashLinksOpenTx } from './linkStage.js';
import { scopeReason } from './reason.js';

// Proje kilidi beklemesi transaction suresine dahildir; N+1 relink'li birlestirme icin de
// varsayilan 5 sn'lik sinir yetmez.
const TX_OPTIONS = { maxWait: 10000, timeout: 60000 };
// REQ-26 / PERF-12: tek istekte islenecek parca/id sayisi sinirli (bind sinirina takilmasin).
const MAX_SPLIT_PARTS = 50;
const MAX_MERGE_IDS = 500;
const TITLE_MAX = 500;

function bad(msg, status, code) {
  return Object.assign(new Error(msg), { status, code });
}

// Asama 1 (K4): her yapisal audit satiri AKTORLU yazilir (actor = User.id).
async function auditTx(tx, projectId, actor, entry) {
  await tx.auditLog.create({
    data: { projectId, actor: actor ?? null, ...entry, reason: entry.reason || scopeReason() },
  });
}

const asReq = (node) => node && { kind: 'requirement', node };
function requireTrace(access, from, to, type) {
  const issue = access.issue(from, to, type);
  if (issue === 'missing_end') throw bad('Bağlantı ucu bulunamadı.', 404, 'NOT_FOUND');
  if (issue === 'locked') throw bad('Bağlantı ucu kilitli.', 403, 'LOCKED_ENDPOINT');
  if (issue === 'invalid') throw bad('Bu madde bağlantısına izin verilmiyor.', 400, 'LINK_RULE_FORBIDDEN');
  if (issue) throw bad('Bağlantı kurma yetkiniz yok.', 403, 'PERMISSION_DENIED');
}

// ===========================================================================
//  MOVE — bir gereksinimi baska bir ust dugume tasir.
// ===========================================================================
export async function moveRequirement(prisma, projectId, reqId, newParentId, actor) {
  assertUuid('projectId', projectId);
  assertUuid('reqId', reqId);
  if (newParentId != null) assertUuid('newParentId', newParentId);

  return prisma.$transaction(async (tx) => {
    // Baseline restore / diger yapisal islemlerle SIRALAN (BSL-14 kalan penceresi).
    await lockProject(tx, projectId);
    const access = await traceWriteAccessTx(tx, projectId, actor);
    const child = await tx.requirement.findFirst({ where: { id: reqId, projectId } });
    if (!child) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    if (newParentId) {
      const parent = await tx.requirement.findFirst({ where: { id: newParentId, projectId } });
      requireTrace(access, asReq(parent), asReq(child), TREE_LINK_TYPE);
    }
    const moved = await setParentTx(tx, projectId, reqId, newParentId, { actor, allowLockedParent: access.isPM });
    await finalizeProjectTx(tx);
    return moved.row;
  }, TX_OPTIONS);
}

// ===========================================================================
//  SPLIT — bir gereksinimi N yeni kardese boler (bkz. dosya basi semantik).
// ===========================================================================
export async function splitRequirement(prisma, projectId, reqId, newTitles, actor, { authorName } = {}) {
  assertUuid('projectId', projectId);
  assertUuid('reqId', reqId);
  const rawTitles = Array.isArray(newTitles) ? newTitles : [];
  // REQ-26: baslik METIN olmali ({a:1} -> "[object Object]" yazilmaz); uzunluk/adet sinirli.
  if (rawTitles.some((t) => t != null && typeof t !== 'string'))
    throw bad('Parça başlıkları metin olmalıdır.', 400, 'INVALID_SPLIT_TITLE');
  const titles = rawTitles
    .map((t) =>
      String(t ?? '')
        .replaceAll('\u0000', '')
        .trim(),
    )
    .filter(Boolean);
  if (titles.length === 0) throw bad('En az bir yeni parça başlığı girin.', 400, 'SPLIT_TITLE_REQUIRED');
  if (titles.length > MAX_SPLIT_PARTS)
    throw bad(`Bir gereksinim en fazla ${MAX_SPLIT_PARTS} parçaya bölünebilir.`, 400, 'SPLIT_LIMIT_EXCEEDED');
  if (titles.some((t) => t.length > TITLE_MAX))
    throw bad(`Parça başlığı en fazla ${TITLE_MAX} karakter olabilir.`, 400, 'INVALID_SPLIT_TITLE');

  return prisma.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    const original = await tx.requirement.findUnique({ where: { id: reqId } });
    if (!original || original.projectId !== projectId) throw bad('Gereksinim bulunamadı.', 404, 'NOT_FOUND');
    if (original.locked) throw bad('Onaylanmış ve kilitli gereksinim bölünemez.', 403, 'APPROVAL_LOCKED');

    const project = await tx.project.findUnique({ where: { id: projectId } });
    const access = await traceWriteAccessTx(tx, projectId, actor);
    const parent = original.parentId
      ? await tx.requirement.findFirst({ where: { projectId, id: original.parentId } })
      : null;
    if (original.parentId) requireTrace(access, asReq(parent), asReq(original), TREE_LINK_TYPE);
    await assertItemReviewReasonTx(tx, [original.id, original.parentId]);
    const sourceNode = await tx.documentNode.findFirst({ where: { projectId, requirementId: reqId } });
    let place = null;
    let documentIds = null;
    if (sourceNode) {
      const { placeItemNodeTx, loadDocumentForWrite } = await import('./specDocuments.js');
      if (!access.role || !permits(access.perms, 'read', access.model.componentKeyOf('requirement', original.type)))
        throw bad('Belgeye erişim yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const req = requestWithProjectRole(
        { auth: { userId: actor } },
        projectId,
        access.role,
        currentClearance(),
        access.model,
      );
      const doc = await loadDocumentForWrite(projectId, sourceNode.documentId, req, tx);
      documentIds = await nextTdk28Ids(tx, projectId, doc, { count: titles.length });
      let afterNodeId = sourceNode.id;
      place = async (item) => {
        const node = await placeItemNodeTx(tx, projectId, doc, {
          item,
          kind: 'requirement',
          actor,
          place: { parentNodeId: sourceNode.parentNodeId, afterNodeId },
        });
        afterNodeId = node.id;
      };
    }
    const created = [];
    for (const title of titles) {
      const text_id = documentIds?.shift() ?? (await nextTextId(tx, projectId, original.type, false));
      // REQ-26: orijinal Parca No tasiyorsa parca da ayni daldan (ustun blogundan) numara alir.
      let partNo = null;
      if (original.partNo) {
        try {
          partNo = await allocatePartNo(tx, projectId, original.parentId, project);
        } catch {
          partNo = null; // numara uretilemedi: parca yine olusur (urun kimligi zorunlu degil)
        }
      }
      const row = await tx.requirement.create({
        data: {
          projectId,
          text_id,
          title,
          description: '',
          type: original.type,
          field: original.field,
          // Modular oznitelikler (Priority / DAL Level / proje ozel alanlar)
          // orijinalden kopyalanir — onceki sabit priority/dal_level
          // kolonlarinin kopyalanmasiyla ayni davranis.
          attributes: original.attributes ?? {},
          status: 'In Review',
          author: authorName || actor,
          parentId: original.parentId,
          clearanceLevel: original.clearanceLevel,
          componentId: original.componentId ?? null,
          partNo,
        },
      });
      // Her yeni parca kendi CREATE (+ Parca No) audit'ini aktorlu tasir (REQ-26).
      await auditTx(tx, projectId, actor, {
        action: 'CREATE',
        entityType: 'requirement',
        entityId: row.id,
        textId: row.text_id,
        message: `Bölme sonucu oluşturuldu: "${row.text_id}" (kaynak: "${original.text_id}").`,
      });
      if (partNo) {
        await auditTx(tx, projectId, actor, {
          action: 'PARTNO_ASSIGN',
          entityType: 'requirement',
          entityId: row.id,
          textId: partNo,
          field: PART_NO_AUDIT_FIELD,
          newValue: partNo,
          message: `Parça numarası atandı: ${partNo} (${row.text_id}).`,
        });
      }
      if (place) await place(row);
      if (parent) await ensurePrimaryLinkTx(tx, projectId, row, { actor, parent, why: 'bölme' });
      created.push(row);
    }

    await auditTx(tx, projectId, actor, {
      action: 'SPLIT',
      entityType: 'requirement',
      entityId: original.id,
      textId: original.text_id,
      message: `Gereksinim bölündü: "${original.text_id}" -> ${created.map((r) => r.text_id).join(', ')}.`,
    });

    await finalizeProjectTx(tx);
    return { original, created };
  }, TX_OPTIONS);
}

// ===========================================================================
//  MERGE — kardes gereksinimleri tek gereksinimde birlestirir.
// ===========================================================================
export async function mergeRequirements(prisma, projectId, ids, actor, { reason = null, userId = null } = {}) {
  assertUuid('projectId', projectId);
  if (!Array.isArray(ids) || ids.length < 2)
    throw bad('Birleştirmek için en az iki gereksinim seçin.', 400, 'INVALID_MERGE_SELECTION');
  if (!ids.every((id) => typeof id === 'string'))
    throw bad('Gereksinim kimlikleri metin olmalıdır.', 400, 'INVALID_MERGE_SELECTION');
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length > MAX_MERGE_IDS)
    throw bad(`Tek seferde en fazla ${MAX_MERGE_IDS} gereksinim birleştirilebilir.`, 400, 'MERGE_LIMIT_EXCEEDED');
  uniqueIds.forEach((id) => assertUuid('ids[]', id));
  if (uniqueIds.length < 2)
    throw bad('Birleştirmek için en az iki farklı gereksinim seçin.', 400, 'INVALID_MERGE_SELECTION');

  return prisma.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    const rows = await tx.requirement.findMany({ where: { id: { in: uniqueIds }, projectId } });
    if (rows.length !== uniqueIds.length) throw bad('Seçilen gereksinimlerden bazıları bulunamadı.', 404, 'NOT_FOUND');
    if (rows.some((r) => r.locked))
      throw bad('Onaylanmış ve kilitli gereksinimler birleştirilemez.', 403, 'APPROVAL_LOCKED');
    // Tur 3: baska kullanicinin duzenleme kilidi olan gereksinim birlestirilemez (silme ile ayni 423).
    if (userId) await assertEditableMany(tx, 'requirement', uniqueIds, userId);

    const firstType = rows[0].type;
    if (!rows.every((r) => r.type === firstType))
      throw bad('Yalnızca aynı tipteki gereksinimler birleştirilebilir.', 400, 'MERGE_TYPE_MISMATCH');
    const firstParent = rows[0].parentId;
    if (!rows.every((r) => r.parentId === firstParent)) {
      throw bad('Yalnızca ağaçta kardeş olan gereksinimler birleştirilebilir.', 400, 'MERGE_PARENT_MISMATCH');
    }

    // Survivor: en eski (createdAt); esitlikte text_id ile deterministik.
    const sorted = [...rows].sort(
      (a, b) =>
        a.createdAt - b.createdAt || String(a.text_id).localeCompare(String(b.text_id), undefined, { numeric: true }),
    );
    const survivor = sorted[0];
    const absorbed = sorted.slice(1);
    const absorbedIds = absorbed.map((r) => r.id);
    // K9: emilenlerin ORIJINAL baglari (yeniden yonlendirmeden once) geri
    // yukleme icin DELETE audit anlik goruntusune yazilir.
    const originalLinks = await tx.traceabilityLink.findMany({
      where: { projectId, OR: [{ fromId: { in: absorbedIds } }, { toId: { in: absorbedIds } }] },
    });
    const movedChildren = await editableRequirementChildrenTx(tx, projectId, absorbedIds);
    const changedIds = [survivor.id, ...movedChildren.map((r) => r.id)];
    // Emilen maddenin bağı kalana taşınır. Onaylı karşı uçta bu, bağı değiştirmektir.
    await assertTrashLinksOpenTx(tx, projectId, uniqueIds, userId ?? actor);
    const clearanceLevel = Math.max(...rows.map((r) => r.clearanceLevel));
    await assertItemReviewReasonTx(tx, [...absorbedIds, ...changedIds], reason);
    await guardPlacedItemChangesTx(tx, projectId, 'requirement', changedIds, userId ?? actor, 'content_changed');
    await tx.requirement.update({
      where: { id: survivor.id },
      data: { clearanceLevel },
    });

    // İki ucu birlikte eşle. Birleşme harita dışı bir bağ gerektirirse
    // silme ve üst değişiklikleri dahil bütün işlem geri alınır.
    const absorbedSet = new Set(absorbedIds);
    const remap = (id) => (absorbedSet.has(id) ? survivor.id : id);
    const access = await traceWriteAccessTx(tx, projectId, userId ?? actor);
    const endpoints = new Set([...changedIds, ...originalLinks.flatMap((l) => [remap(l.fromId), remap(l.toId)])]);
    const resolved = new Map();
    const endpoint = async (id) => {
      if (!resolved.has(id)) resolved.set(id, await liveNode(tx, projectId, id));
      return resolved.get(id);
    };
    await withMapItemLinks(tx, projectId, endpoints, async () => {
      for (const child of movedChildren) {
        requireTrace(access, asReq(survivor), await endpoint(child.id), TREE_LINK_TYPE);
        await assertMapItemLink(tx, projectId, survivor.id, child.id, TREE_LINK_TYPE);
        if (await wouldCreateCycle(tx, projectId, child.id, survivor.id))
          throw bad('Birleştirme döngü oluşturur.', 400, 'HIERARCHY_CYCLE');
      }
      await tx.requirement.updateMany({
        where: { projectId, parentId: { in: absorbedIds } },
        data: { parentId: survivor.id },
      });
      for (const link of originalLinks) {
        const fromId = remap(link.fromId);
        const toId = remap(link.toId);
        if (fromId === toId) continue; // softDeleteTx özgün bağı anlık görüntüde tutar.
        const { type } = link;
        const pair = { projectId, fromId, toId, type };
        const existing = await tx.traceabilityLink.findFirst({ where: pair });
        requireTrace(access, await endpoint(fromId), await endpoint(toId), type);
        if (!existing) {
          await assertMapItemLink(tx, projectId, fromId, toId, type);
          if (type === TREE_LINK_TYPE && (await wouldCreateCycle(tx, projectId, toId, fromId)))
            throw bad('Birleştirme döngü oluşturur.', 400, 'HIERARCHY_CYCLE');
          // Kimlik, gerekçe ve şüphe geçmişi aynı bağda kalır.
          await tx.traceabilityLink.update({ where: { id: link.id }, data: { fromId, toId } });
          continue;
        }
        // Benzersiz çift zaten var. Eski bağ silinmeden önce nedenlerini taşı.
        await tx.suspectCause.updateMany({
          where: { projectId, linkId: link.id },
          data: { linkId: existing.id },
        });
        await tx.traceabilityLink.update({
          where: { id: existing.id },
          data: {
            isSuspect: existing.isSuspect || link.isSuspect,
            suspectFromSource: existing.suspectFromSource || link.suspectFromSource,
            suspectFromTarget: existing.suspectFromTarget || link.suspectFromTarget,
            rationale: existing.rationale ?? link.rationale,
          },
        });
      }
    });
    const affected = new Set(changedIds);
    for (const link of originalLinks)
      if (link.type === TREE_LINK_TYPE && absorbedIds.includes(link.fromId) && !absorbedIds.includes(link.toId))
        affected.add(link.toId);
    await reconcileHierarchyTx(tx, projectId, {
      actor,
      childIds: affected,
      beforeRepair: (id) =>
        guardPlacedItemChangesTx(tx, projectId, 'requirement', [id], userId ?? actor, 'content_changed'),
    });

    await auditTx(tx, projectId, actor, {
      action: 'MERGE',
      entityType: 'requirement',
      entityId: survivor.id,
      textId: survivor.text_id,
      message: `Birleştirme: ${absorbed.map((r) => r.text_id).join(', ')} -> "${survivor.text_id}" içine taşındı.`,
      newValue: JSON.stringify({ absorbed: absorbed.map((r) => ({ id: r.id, text_id: r.text_id })) }),
      reason,
    });
    // DOM-09/TRC-14: emilenler SILINMEZ, cop kutusuna tasinir (anlik goruntu +
    // orijinal baglar + survivor bilgisi DELETE audit'inde).
    await softDeleteTx(tx, projectId, 'requirement', absorbed, {
      documentGate: { userId: userId ?? actor },
      reason,
      actor,
      links: originalLinks,
      messageOf: (r) => `Birleştirme sonucu silindi: "${r.text_id}" -> "${survivor.text_id}".`,
      extraOf: (r) => ({
        mergedInto: survivor.id,
        movedChildren: movedChildren.filter((c) => c.parentId === r.id).map((c) => c.id),
      }),
    });

    await finalizeProjectTx(tx);
    return tx.requirement.findUnique({ where: { id: survivor.id } });
  }, TX_OPTIONS);
}
