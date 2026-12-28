// ============================================================================
//  hierarchy.js — K13 (REQ-07, REQ-38, TRC-13, DOM-08): gereksinim hiyerarsisi
//  icin TEK DOGRULUK KAYNAGI.
//
//  KURAL: PBS agacinin ust dugumu (Requirement.parentId) == gereksinimin
//  BIRINCIL (primary) Satisfies bagidir.
//    - parentId = P  <=>  TraceabilityLink(P -> cocuk, 'Satisfies') vardir.
//      Bu bag "birincil bag"dir; agac kenari ile ayni seydir, iki ayri kayit
//      gibi davranmaz (etki analizi / kapsam tek kenar sayar).
//    - parentId'yi kuran/degistiren/kaldiran HER yol (POST, PUT, move,
//      reparent, restore) birincil bagi AYNI transaction'da kurar/tasir/
//      kaldirir ve LINK / UNLINK / MOVE audit satirlari yazar.
//    - Kök ve çocuk aynı madde türüdür. Yeni birincil bağ ve üst seçimi
//      doğrudan belge bağı gerektirir. İkinci üst ağacı değiştirmez.
//    - Birincil bağ silinirse kalan geçerli Satisfies bağlarının en eskisi
//      birincil olur ve ağaç ona taşınır. Aday yoksa madde üstsüz kalır.
//      İkisinde de MOVE denetim satırı yazılır.
//  Bilesenler (Component, #138) bagimsiz, kullanici tanimli ucuncu bir
//  gruplamadir ve bu kuralin DISINDADIR.
//
//  Tum fonksiyonlar cagiranin transaction istemcisini (tx) alir; istek
//  kapsamindaki (db.js) istemci ile cagrildiginda clearance ve cop kutusu
//  suzgecleri otomatik uygulanir. Ham SQL kendi clearance kosulunu tasir.
// ============================================================================
import { currentClearance } from './access.js';
import { getModel, currentModel, TREE_LINK_TYPE } from './dataModel.js';
import { assertMapItemLink, loadMapItemLinks } from './mapItemLinks.js';
import { batchTag, bulkBatchStore } from './batchContext.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { linkParentWriteTx } from './linkStage.js';
import { scopeReason } from './reason.js';

export const CHILD_POLICIES = ['reject', 'reparent', 'cascade'];
const MAX_DEPTH = 50;
// Her kaydın tek bir ağaç üstü olabilir.
const SAT = TREE_LINK_TYPE;

const bad = (msg, status = 400, extra = {}) => Object.assign(new Error(msg), { status, ...extra });
const brief = (r) => ({ id: r.id, text_id: r.text_id, title: r.title ?? '', type: r.type });

/** Bir gereksinim tipinin izinli agac ustu tipleri. */
export const primaryParentTypesOf = (type, model = currentModel()) => model.primaryParentTypesOf(type);

/** `parent`, `child` icin birincil (agac) ust olabilir mi? (yalniz tip kurali) */
export function isPrimaryParentType(parent, child, model = currentModel()) {
  return !!parent && !!child && model.isPrimaryParentType(parent.type, child.type);
}

// Toplu islem (bulkBatchStore) icinde yazilan her denetim satiri `[toplu:<batchId>]` etiketini
// tasir (server.js audit() / chainCommon.audit ile ayni kural; ornegin toplu bag olusturmada
// K13 birincil ust benimseme MOVE satiri).
async function auditTx(tx, pid, actor, entry) {
  const batch = bulkBatchStore.getStore();
  const tag = batch?.batchId ? batchTag(batch.batchId) : null;
  const message = tag && entry.message && !entry.message.includes(tag) ? `${entry.message} ${tag}` : entry.message;
  const reason = entry.reason || scopeReason();
  return tx.auditLog.create({ data: { projectId: pid, actor: actor ?? null, ...entry, message, reason } });
}

const derivedParentMessage = (child, parent) =>
  `“${child.text_id}” maddesinin üst maddesi, Karşılar bağlantısından ${parent.text_id} olarak belirlendi.`;

const liveReq = (tx, pid, id) =>
  typeof id === 'string' && id ? tx.requirement.findFirst({ where: { id, projectId: pid } }) : null;

/** Üst zincirini derinlik sınırı olmadan izle. UNION eski döngülerde de sonlanır. */
export async function wouldCreateCycle(tx, pid, reqId, newParentId) {
  if (!newParentId) return false;
  if (newParentId === reqId) return true;
  const level = currentClearance() ?? 5;
  const rows = await tx.$queryRaw`
    WITH RECURSIVE ancestors AS (
      SELECT id, "parentId" FROM "Requirement"
      WHERE id = ${newParentId}::text AND "projectId" = ${pid}::text AND "clearanceLevel" <= ${level}::int
      UNION
      SELECT r.id, r."parentId"
      FROM "Requirement" r INNER JOIN ancestors a ON r.id = a."parentId"
      WHERE r."projectId" = ${pid}::text AND r."clearanceLevel" <= ${level}::int
    )
    SELECT 1 FROM ancestors WHERE id = ${reqId}::text LIMIT 1;
  `;
  return rows.length > 0;
}

/**
 * wouldCreateCycle'ın toplu biçimi: "üst|alt" bağını kurmak döngü oluşturacaksa anahtar kümededir.
 * Yani `alt`, `üst`ün kendisi ya da üst zincirindeki bir maddedir.
 */
export async function ancestorPairs(db, pid, ids) {
  if (!ids.length) return new Set();
  const level = currentClearance() ?? 5;
  const rows = await db.$queryRaw`
    WITH RECURSIVE up AS (
      SELECT id AS root, id, "parentId" FROM "Requirement"
      WHERE id = ANY(${ids}::text[]) AND "projectId" = ${pid}::text AND "clearanceLevel" <= ${level}::int
      UNION
      SELECT u.root, r.id, r."parentId" FROM "Requirement" r INNER JOIN up u ON r.id = u."parentId"
      WHERE r."projectId" = ${pid}::text AND r."clearanceLevel" <= ${level}::int
    )
    SELECT root, id FROM up WHERE id = ANY(${ids}::text[])`;
  return new Set(rows.map((r) => `${r.root}|${r.id}`));
}

async function createLinkTx(tx, pid, parent, child, actor, why) {
  const existing = await tx.traceabilityLink.findFirst({
    where: { projectId: pid, fromId: parent.id, toId: child.id, type: SAT },
  });
  // Mevcut birincil bağlar harita değişse de korunur. İkincil bir bağı
  // birincil yapmak ise yeni bir üst seçimi olduğundan yeniden denetlenir.
  if (!existing || child.parentId !== parent.id) await assertMapItemLink(tx, pid, parent.id, child.id, SAT);
  if (existing) return { link: existing, created: false };
  await assertItemReviewReasonTx(tx, [parent.id, child.id]);
  const link = await tx.traceabilityLink.create({
    data: { projectId: pid, fromId: parent.id, toId: child.id, type: SAT, createdBy: actor ?? null },
  });
  await auditTx(tx, pid, actor, {
    action: 'LINK',
    entityType: 'link',
    entityId: link.id,
    textId: `${parent.text_id} -> ${child.text_id}`,
    message: `Bağlantı kuruldu (ağaç üstü / birincil Satisfies${why ? `, ${why}` : ''}): ${parent.text_id} «${SAT}» ${child.text_id}.`,
  });
  return { link, created: true };
}

async function removeLinkTx(tx, pid, parentId, child, actor, { reason = null, parentTextId, expectedLink } = {}) {
  const link =
    expectedLink ||
    (await tx.traceabilityLink.findFirst({
      where: { projectId: pid, fromId: parentId, toId: child.id, type: SAT },
    }));
  if (!link) return false;
  const removed = await tx.traceabilityLink.deleteMany({
    where: {
      id: link.id,
      ...(expectedLink
        ? {
            projectId: pid,
            fromId: link.fromId,
            toId: link.toId,
            type: link.type,
            createdAt: link.createdAt,
            createdBy: link.createdBy,
            isSuspect: link.isSuspect,
            suspectFromSource: link.suspectFromSource,
            suspectFromTarget: link.suspectFromTarget,
            suspectCauses: { none: {} },
          }
        : {}),
    },
  });
  if (removed.count !== 1) return false;
  const fromText = parentTextId || parentId;
  await auditTx(tx, pid, actor, {
    action: 'UNLINK',
    entityType: 'link',
    entityId: link.id,
    textId: `${fromText} -> ${child.text_id}`,
    reason,
    message: `Bağlantı koparıldı (ağaç üstü değişti / birincil Satisfies): ${fromText} «${SAT}» ${child.text_id}.`,
  });
  return true;
}

/**
 * Agac ustu ile birincil bag tutarli mi? parentId doluysa bagi (yoksa) kurar.
 * @returns {Promise<boolean>} bag yeni kurulduysa true
 */
export async function ensurePrimaryLinkTx(tx, pid, child, { actor, parent = null, why = null } = {}) {
  if (!child?.parentId) return false;
  const p = parent && parent.id === child.parentId ? parent : await liveReq(tx, pid, child.parentId);
  if (!p) return false;
  return (await createLinkTx(tx, pid, p, child, actor, why)).created;
}

/**
 * Bir gereksinimin agac ustunu kurar/degistirir/kaldirir — birincil Satisfies
 * bagi ile BIRLIKTE (eski birincil bag kaldirilir + UNLINK, yenisi kurulur +
 * LINK, MOVE audit'i). Ikincil Satisfies baglarina DOKUNMAZ. Cagiranin
 * transaction'i icinde calisir (treeOps.moveRequirement, PUT, reparent).
 *
 * Dogrulama: ayni proje + gorunur (istek kapsami), validateParentType (tip
 * kurali), doğrudan belge bağı, dongu yok, kilitli dugum tasinamaz (403;
 * allowLocked ile asilabilir). Gizlilik: cocuk ustten daha az gizli olamaz —
 * seviye max(cocuk, ust)'e yukseltilir (asla dusurulmez; alt agaca DB
 * tetikleyicisi yayar).
 *
 * @param {object} opts { actor, reason?, allowLocked?, message? }
 * @returns {Promise<{row, changed, oldParentId, newParentId, linkCreated, linkRemoved}>}
 */
export async function setParentTx(
  tx,
  pid,
  childId,
  newParentId,
  { actor = null, reason = null, allowLocked = false, allowLockedParent = false, message = null } = {},
) {
  const target = newParentId ?? null;
  if (target !== null && (typeof target !== 'string' || !target.trim()))
    throw bad('parentId metin olmalıdır.', 400, { code: 'INVALID_FIELD' });
  const child = await liveReq(tx, pid, childId);
  if (!child) throw bad('Gereksinim bulunamadı.', 404, { code: 'NOT_FOUND' });
  if (child.locked && !allowLocked)
    throw bad('Onaylanmış ve kilitli gereksinim taşınamaz.', 403, { code: 'APPROVAL_LOCKED' });
  const parent = target ? await liveReq(tx, pid, target) : null;
  if (target && !parent) throw bad('Üst gereksinim bulunamadı.', 404, { code: 'PARENT_MISSING' });
  const model = await getModel(tx, pid);
  const check = model.validateParentType(child, parent);
  if (!check.ok) throw bad(check.error, 400, { code: 'INVALID_PARENT_TYPE' });
  if (parent && (await wouldCreateCycle(tx, pid, child.id, parent.id)))
    throw bad('Bir gereksinim kendi alt ağacının altına taşınamaz.', 400, {
      code: 'HIERARCHY_CYCLE',
    });

  const oldParentId = child.parentId ?? null;
  if (oldParentId === target) {
    // Agac degismedi; yine de birincil bag eksikse (eski veri) tamamlanir.
    const linkCreated = await ensurePrimaryLinkTx(tx, pid, child, { actor, parent, why: 'eksik bağlantı tamamlandı' });
    return { row: child, changed: false, oldParentId, newParentId: target, linkCreated, linkRemoved: false };
  }
  // Eski ust cop kutusunda olabilir (yalniz text_id icin okunur): `deletedAt`
  // anahtari ACIKCA verildigi icin db.js varsayilan canli-suzgeci eklemez.
  const oldParent = oldParentId
    ? await tx.requirement.findFirst({ where: { id: oldParentId, projectId: pid, deletedAt: undefined } })
    : null;
  // REQ-27 / TRC-11: onaylanmis (kilitli) bir ustun altina cocuk tasimak ya da
  // altindan cocuk cekmek, kilitli kaydin birincil Satisfies bagini degistirir;
  // kilitli kayda bag eklemek/silmek gibi yalniz PM'e aciktir.
  const lockedEnd = [parent, oldParent && !oldParent.deletedAt ? oldParent : null].find((r) => r?.locked);
  if (lockedEnd && !allowLockedParent)
    throw bad(
      `Üst gereksinim "${lockedEnd.text_id}" onaylanmış ve kilitli. Bu üstün altına taşıma veya altından çıkarma işlemini yalnızca Proje Yürütücüsü yapabilir.`,
      403,
      { code: 'LOCKED_PARENT' },
    );
  // Üst madde, maddenin içeriğidir: gönderilmiş dokümanda değişmesi gerekçe ister. `reason` çağıranın
  // kendi açıklaması olabilir, bu yüzden yalnız isteğin gerekçesi sayılır.
  await assertItemReviewReasonTx(tx, [child.id, oldParentId]);
  // Bazı çağıranlar geçersiz taşıma hatasını yakalayıp aynı işlemde devam
  // eder. Üst değişmeden ve eski bağ kaldırılmadan önce yeni bağı doğrula.
  const linkCreated = parent ? (await createLinkTx(tx, pid, parent, child, actor)).created : false;
  const level = Math.max(child.clearanceLevel ?? 1, parent?.clearanceLevel ?? 1);
  await tx.requirement.update({
    where: { id: child.id },
    data: { parentId: target, ...(level !== child.clearanceLevel ? { clearanceLevel: level } : {}) },
  });
  const linkRemoved = oldParentId
    ? await removeLinkTx(tx, pid, oldParentId, child, actor, { reason, parentTextId: oldParent?.text_id })
    : false;
  await auditTx(tx, pid, actor, {
    action: 'MOVE',
    entityType: 'requirement',
    entityId: child.id,
    textId: child.text_id,
    field: 'parentId',
    oldValue: JSON.stringify({ parentId: oldParentId, text_id: oldParent?.text_id ?? null }),
    newValue: JSON.stringify({ parentId: target, text_id: parent?.text_id ?? null }),
    reason,
    message:
      message ||
      `Gereksinim taşındı: "${child.text_id}" ${oldParent ? `(eski üst: ${oldParent.text_id})` : '(kökten)'} -> ${
        parent ? parent.text_id : 'kök'
      }.`,
  });
  const row = await tx.requirement.findFirst({ where: { id: child.id, projectId: pid } });
  return { row, changed: true, oldParentId, newParentId: target, linkCreated, linkRemoved };
}

/**
 * Yeni kurulan bir Satisfies bagindan sonra (ayni tx): hedefin agac ustu
 * yoksa ve kaynak, tip kurali geregi TEK gecerli agac ustu tipindeyse bag
 * birincil olur -> parentId kurulur (MOVE audit'i). Kaynak hedeften DAHA
 * GIZLI ise benimsenmez (bir bag kurmak bir gereksinimi sessizce yeniden
 * siniflandirmamali) — bag saf izlenebilirlik bagi olarak kalir.
 * @returns {Promise<{adopted: boolean, reason?: string}>}
 */
export async function adoptParentFromLinkTx(tx, pid, from, to, { actor = null } = {}) {
  if (!from || !to) return { adopted: false, reason: 'not_requirement' };
  const child = await liveReq(tx, pid, to.id);
  const parent = await liveReq(tx, pid, from.id);
  if (!child || !parent) return { adopted: false, reason: 'not_requirement' };
  await assertMapItemLink(tx, pid, parent.id, child.id, SAT);
  if (await wouldCreateCycle(tx, pid, child.id, parent.id))
    throw bad('Bu bağlantı gereksinim ağacında döngü oluşturur.', 400, { code: 'HIERARCHY_CYCLE' });
  if (child.parentId)
    return { adopted: false, reason: child.parentId === parent.id ? 'already_primary' : 'has_parent' };
  if (!isPrimaryParentType(parent, child, await getModel(tx, pid))) return { adopted: false, reason: 'secondary_type' };
  if ((parent.clearanceLevel ?? 1) > (child.clearanceLevel ?? 1)) return { adopted: false, reason: 'clearance' };
  await assertItemReviewReasonTx(tx, [child.id]);
  await tx.requirement.update({ where: { id: child.id }, data: { parentId: parent.id } });
  await auditTx(tx, pid, actor, {
    action: 'MOVE',
    entityType: 'requirement',
    entityId: child.id,
    textId: child.text_id,
    field: 'parentId',
    oldValue: JSON.stringify({ parentId: null, text_id: null }),
    newValue: JSON.stringify({ parentId: parent.id, text_id: parent.text_id }),
    message: derivedParentMessage(child, parent),
  });
  return { adopted: true };
}

/**
 * Yalnız kalıcı bulk receipt ile kanıtlanan, bu işlemde kökten benimsenmiş
 * üstü geri alır. Normal taşımanın tip kuralı değişmez: bu dar ters işlem,
 * bulk öncesindeki kök durumunu geri kurar. Çağıran izin/kilitleri denetler.
 */
export async function undoAdoptedParentTx(
  tx,
  pid,
  link,
  expectedVersion,
  { actor = null, reason = null, child: preparedChild = null } = {},
) {
  const child = preparedChild || (await liveReq(tx, pid, link.toId));
  if (!child || child.parentId !== link.fromId || child.version !== expectedVersion || child.locked)
    throw bad('Toplu işlemden sonra ağaç üstü değişmiş; işlem geri alınamadı.', 409, { code: 'BULK_UNDO_CHANGED' });
  await assertItemReviewReasonTx(tx, [child.id, link.fromId]);
  const moved = await linkParentWriteTx(tx, pid, child.id, () =>
    tx.requirement.updateMany({
      where: { id: child.id, projectId: pid, parentId: link.fromId, version: expectedVersion, locked: false },
      data: { parentId: null },
    }),
  );
  if (moved.count !== 1)
    throw bad('Ağaç üstü eşzamanlı değişmiş; işlem geri alınamadı.', 409, { code: 'BULK_UNDO_CHANGED' });
  const removed = await removeLinkTx(tx, pid, link.fromId, child, actor, { reason, expectedLink: link });
  if (!removed) throw bad('Toplu işlem bağlantısı değişmiş.', 409, { code: 'BULK_UNDO_CHANGED' });
  await auditTx(tx, pid, actor, {
    action: 'MOVE',
    entityType: 'requirement',
    entityId: child.id,
    textId: child.text_id,
    field: 'parentId',
    oldValue: JSON.stringify({ parentId: link.fromId }),
    newValue: JSON.stringify({ parentId: null }),
    reason,
    message: 'Toplu bağlantı işleminin benimsediği ağaç üstü geri alındı.',
  });
}

/** Bir çocuğun birincil (ağaç) üstü olabilecek DİĞER Satisfies kaynakları, en eski bağ önce. */
async function primaryCandidates(tx, pid, child, excludeParentId) {
  const links = await tx.traceabilityLink.findMany({
    where: {
      projectId: pid,
      toId: child.id,
      type: SAT,
      ...(excludeParentId ? { fromId: { not: excludeParentId } } : {}),
    },
    select: { fromId: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  if (links.length === 0) return [];
  const parents = await tx.requirement.findMany({
    where: {
      projectId: pid,
      id: { in: links.map((l) => l.fromId) },
      type: { in: (await getModel(tx, pid)).primaryParentTypesOf(child.type) },
    },
  });
  const checkMap = await loadMapItemLinks(tx, pid, [child.id, ...parents.map((p) => p.id)]);
  const byId = new Map(parents.map((p) => [p.id, p]));
  return links
    .map((l) => byId.get(l.fromId))
    .filter((p) => p && (p.clearanceLevel ?? 1) <= (child.clearanceLevel ?? 1) && checkMap(p.id, child.id, SAT).ok);
}

/**
 * Bir Satisfies bağı silinmeden ÖNCE (aynı tx) çağrılır. Bağ birincil değilse hiçbir şey yapmaz.
 * Birincilse kalan bağların döngü kurmayan en eskisi üst olur. Aday yoksa madde üstsüz kalır,
 * bundan önce `onDetach(child)` çağrılır (yazma yetkisi, taze satırla).
 * @returns {Promise<{primary: boolean, promotedTo?: {id,text_id}, detached?: true}>}
 */
export async function beforePrimaryLinkRemovalTx(tx, pid, link, { actor = null, reason = null, onDetach = null } = {}) {
  if (!link || link.type !== SAT) return { primary: false };
  const child = await liveReq(tx, pid, link.toId);
  if (!child || child.parentId !== link.fromId) return { primary: false };
  let next = null;
  for (const candidate of await primaryCandidates(tx, pid, child, link.fromId))
    if (!(await wouldCreateCycle(tx, pid, child.id, candidate.id))) {
      next = candidate;
      break;
    }
  if (!next) await onDetach?.(child);
  const old = await liveReq(tx, pid, link.fromId);
  await assertItemReviewReasonTx(tx, [child.id]);
  await linkParentWriteTx(tx, pid, child.id, () =>
    tx.requirement.update({ where: { id: child.id }, data: { parentId: next?.id ?? null } }),
  );
  await auditTx(tx, pid, actor, {
    action: 'MOVE',
    entityType: 'requirement',
    entityId: child.id,
    textId: child.text_id,
    field: 'parentId',
    oldValue: JSON.stringify({ parentId: link.fromId, text_id: old?.text_id ?? null }),
    newValue: JSON.stringify({ parentId: next?.id ?? null, text_id: next?.text_id ?? null }),
    reason,
    message: next
      ? `Üst bağlantısı kaldırıldı. Gereksinim, kalan en eski üst bağlantısının altına taşındı: "${child.text_id}" -> ${next.text_id}.`
      : `Son üst bağlantısı kaldırıldı. Gereksinim ağaçta üstsüz kaldı: "${child.text_id}".`,
  });
  return next
    ? { primary: true, promotedTo: { id: next.id, text_id: next.text_id } }
    : { primary: true, detached: true };
}

/**
 * Ustu silinecek gereksinimlerin COCUKLARI icin acik karar (K13):
 *   reject   (varsayilan) -> silinmeyen cocuk varsa 409 HAS_CHILDREN (liste)
 *   reparent -> cocuklar `newParentId`ye (verilmediyse silinen dugumun ustune)
 *               tasinir; tip kurali gecmezse 400 REPARENT_INVALID
 *   cascade  -> tum alt agac da cop kutusuna (her biri kendi DELETE audit'iyle,
 *               tek tek ya da withChildren ile geri yuklenebilir)
 * Erisim seviyesinin uzerinde (gorunmeyen) alt kayit varsa 403: gorulemeyen bir
 * alt agac ne silinebilir ne de sessizce kopuk birakilabilir.
 *
 * @returns {Promise<{extraRows: object[], reparented: object[]}>} cascade icin
 *   silinecek ek satirlar (alt agac), reparent icin tasinan cocuklar.
 */
export async function applyChildPolicyTx(
  tx,
  pid,
  rows,
  { policy = 'reject', newParentId, actor = null, reason = null } = {},
) {
  if (!CHILD_POLICIES.includes(policy))
    throw bad(`Geçersiz childPolicy: "${policy}" (reject | reparent | cascade).`, 400, {
      code: 'INVALID_CHILD_POLICY',
    });
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return { extraRows: [], reparented: [] };
  await assertNoHiddenChildren(tx, pid, ids);
  const deleting = new Set(ids);
  const kids = await tx.requirement.findMany({
    where: { projectId: pid, parentId: { in: ids }, id: { notIn: ids } },
    orderBy: { text_id: 'asc' },
  });
  if (kids.length === 0) return { extraRows: [], reparented: [] };

  if (policy === 'reject') {
    throw bad(
      `Silinecek gereksinimin ${kids.length} alt gereksinimi var (${kids
        .slice(0, 10)
        .map((k) => k.text_id)
        .join(
          ', ',
        )}${kids.length > 10 ? ', …' : ''}). childPolicy için "reparent" (başka üstün altına taşı) veya "cascade" (alt ağaçla birlikte sil) seçin.`,
      409,
      { code: 'HAS_CHILDREN', details: { children: kids.map((k) => ({ ...brief(k), parentId: k.parentId })) } },
    );
  }

  if (policy === 'cascade') {
    const extra = [];
    let frontier = kids;
    const seen = new Set(ids);
    for (let depth = 0; frontier.length > 0 && depth < MAX_DEPTH; depth += 1) {
      const next = [];
      for (const k of frontier) {
        if (seen.has(k.id)) continue;
        seen.add(k.id);
        extra.push(k);
        next.push(k.id);
      }
      if (next.length === 0) break;
      await assertNoHiddenChildren(tx, pid, next);
      frontier = await tx.requirement.findMany({ where: { projectId: pid, parentId: { in: next } } });
    }
    const locked = extra.filter((r) => r.locked);
    if (locked.length)
      throw bad(
        `Alt ağaçta onaylanmış ve kilitli gereksinimler var (${locked.map((r) => r.text_id).join(', ')}). Bu gereksinimler birlikte silinemez.`,
        403,
        { code: 'LOCKED_DESCENDANT' },
      );
    return { extraRows: extra, reparented: [] };
  }

  // reparent
  const byId = new Map(rows.map((r) => [r.id, r]));
  const targetOf = (kid) => {
    if (newParentId !== undefined) return newParentId ?? null;
    let p = byId.get(kid.parentId);
    for (let i = 0; p && i < MAX_DEPTH; i += 1) {
      if (!p.parentId || !deleting.has(p.parentId)) return p.parentId ?? null;
      p = byId.get(p.parentId);
    }
    return null;
  };
  if (newParentId && deleting.has(newParentId))
    throw bad('Silinecek kayıtlardan biri yeni üst olarak seçilemez (newParentId).', 400, { code: 'REPARENT_INVALID' });
  const reparented = [];
  for (const kid of kids) {
    const target = targetOf(kid);
    try {
      const r = await setParentTx(tx, pid, kid.id, target, {
        actor,
        reason,
        message: `Üstü silindiği için yeniden bağlandı: "${kid.text_id}" -> ${target ?? 'kök'}.`,
      });
      reparented.push({ id: kid.id, text_id: kid.text_id, parentId: r.newParentId });
    } catch (e) {
      if ((e.status === 400 || e.status === 404) && e.code !== 'CHANGE_NOTE_REQUIRED')
        throw bad(
          `"${kid.text_id}" yeni üste bağlanamadı. ${e.message} childPolicy=reparent için uygun bir newParentId verin.`,
          400,
          { code: 'REPARENT_INVALID', details: { child: brief(kid), newParentId: target } },
        );
      throw e;
    }
  }
  return { extraRows: [], reparented };
}

// Gorunmeyen (erisim seviyesi ustu) canli cocuk var mi? Yalniz VAR/YOK bilgisi
// verir (assertFullProjectClearance ile ayni desen); satir icerigi sizmaz.
async function assertNoHiddenChildren(tx, pid, ids) {
  const level = currentClearance();
  if (level == null || ids.length === 0) return;
  const [r] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n FROM "Requirement"
    WHERE "projectId" = ${pid}::text AND "parentId" = ANY(${ids}::text[])
      AND "deletedAt" IS NULL AND "clearanceLevel" > ${level}::int`;
  if (r.n > 0)
    throw bad('Alt ağaçta bu işlemin gizlilik sınırını aşan kayıtlar var.', 403, {
      code: 'HIDDEN_DESCENDANTS',
    });
}

// ===========================================================================
//  TUTARLILIK DENETIMI + UZLASTIRMA (reconcile)
// ===========================================================================

/**
 * Bir projenin hiyerarsi tutarliligini raporlar (yazmaz). Istek kapsamindaki
 * istemciyle cagrilirsa yalniz gorunen kayitlar degerlendirilir.
 * Bulgu kodlari:
 *   MISSING_PRIMARY_LINK  parentId var, birincil Satisfies bagi yok     (otomatik: bag kur)
 *   ORPHAN_DERIVABLE      ust yok, tek aday Satisfies ustu var           (otomatik: parentId kur)
 *   PARENT_MISSING        parentId silinmis/olmayan kayda isaret ediyor  (tek aday varsa otomatik)
 *   ORPHAN_AMBIGUOUS      ust yok, birden fazla aday                     (elle; adaylar listelenir)
 *   ORPHAN_CLEARANCE      tek aday var ama cocuktan daha gizli           (elle)
 *   ORPHAN_NO_CANDIDATE   zorunlu üst yok ve aday bağ yok               (elle)
 *   INVALID_PARENT_TYPE   parentId tip kuralina aykiri                   (elle)
 *   CYCLE                 parentId zinciri dongusel                      (elle)
 */
export async function checkHierarchy(client, pid) {
  const model = await getModel(client, pid);
  const reqs = await client.requirement.findMany({
    where: { projectId: pid },
    select: { id: true, text_id: true, title: true, type: true, parentId: true, clearanceLevel: true, locked: true },
    orderBy: { text_id: 'asc' },
  });
  const links = await client.traceabilityLink.findMany({
    where: { projectId: pid, type: SAT },
    select: { id: true, fromId: true, toId: true },
  });
  const byId = new Map(reqs.map((r) => [r.id, r]));
  const linkSet = new Set(links.map((l) => `${l.fromId}>${l.toId}`));
  // Tutarlı eski bağları olduğu gibi say. Yalnız yeni bağ veya yeni üst
  // gerektiren onarımlar için haritaya bak. Baseline önizlemesi yalnız
  // ağaç ve bağların bellek içi kopyasını içerir ve hiçbir şey yazmaz.
  const repairIds = new Set();
  for (const r of reqs) {
    if (r.parentId && !linkSet.has(`${r.parentId}>${r.id}`)) repairIds.add(r.parentId).add(r.id);
  }
  for (const l of links) {
    if (byId.has(l.fromId) && byId.has(l.toId) && byId.get(l.toId).parentId !== l.fromId)
      repairIds.add(l.fromId).add(l.toId);
  }
  const checkMap = client.documentNode && repairIds.size ? await loadMapItemLinks(client, pid, repairIds, model) : null;
  const incoming = new Map();
  for (const l of links) {
    if (!byId.has(l.fromId) || !byId.has(l.toId)) continue;
    if (!incoming.has(l.toId)) incoming.set(l.toId, []);
    incoming.get(l.toId).push(byId.get(l.fromId));
  }
  const issues = [];
  let primaryLinks = 0;
  const candidatesOf = (r) =>
    (incoming.get(r.id) || []).filter(
      (p) => isPrimaryParentType(p, r, model) && (!checkMap || checkMap(p.id, r.id, SAT).ok),
    );
  const push = (code, r, extra = {}) => issues.push({ code, requirement: brief(r), ...extra });

  for (const r of reqs) {
    if (r.parentId) {
      const p = byId.get(r.parentId);
      if (!p) {
        const cands = candidatesOf(r).filter((c) => c.clearanceLevel <= r.clearanceLevel);
        push('PARENT_MISSING', r, {
          parentId: r.parentId,
          fixable: cands.length === 1,
          candidates: cands.map(brief),
        });
        continue;
      }
      if (!model.validateParentType(r, p).ok) {
        // 1b: kural sikilastirildiysa (force) ve kurala uyan TEK aday Satisfies
        // ustu varsa veri modeli uzlastirmasi agaci ona tasiyabilir.
        const cands = candidatesOf(r).filter((c) => c.id !== p.id && c.clearanceLevel <= r.clearanceLevel);
        push('INVALID_PARENT_TYPE', r, { parent: brief(p), fixable: false, candidates: cands.map(brief) });
        continue;
      }
      if (linkSet.has(`${p.id}>${r.id}`)) primaryLinks += 1;
      else push('MISSING_PRIMARY_LINK', r, { parent: brief(p), fixable: !!checkMap?.(p.id, r.id, SAT).ok });
      continue;
    }
    if (!model.primaryParentTypesOf(r.type).length) continue; // birincil ust kurali yok: kok
    const cands = candidatesOf(r);
    if (cands.length === 0) {
      if (!model.validateParentType(r, null).ok) push('ORPHAN_NO_CANDIDATE', r, { fixable: false });
    } else if (cands.length > 1) push('ORPHAN_AMBIGUOUS', r, { fixable: false, candidates: cands.map(brief) });
    else if (cands[0].clearanceLevel > r.clearanceLevel)
      push('ORPHAN_CLEARANCE', r, { fixable: false, candidates: cands.map(brief) });
    else push('ORPHAN_DERIVABLE', r, { fixable: true, candidates: cands.map(brief) });
  }
  // Her zinciri bir kere izle. Yalnız döngüdeki düğümleri bildir.
  const visited = new Set();
  for (const r of reqs) {
    if (visited.has(r.id)) continue;
    const path = new Map();
    let p = r;
    while (p && !visited.has(p.id)) {
      visited.add(p.id);
      path.set(p.id, path.size);
      p = byId.get(p.parentId);
    }
    if (p && path.has(p.id))
      for (const [id, index] of path) if (index >= path.get(p.id)) push('CYCLE', byId.get(id), { fixable: false });
  }
  const cyclic = new Set(issues.filter((i) => i.code === 'CYCLE').map((i) => i.requirement.id));
  for (const issue of issues) if (cyclic.has(issue.requirement.id)) issue.fixable = false;
  const byCode = {};
  for (const i of issues) byCode[i.code] = (byCode[i.code] || 0) + 1;
  const satisfiesLinks = links.filter((l) => byId.has(l.fromId) && byId.has(l.toId)).length;
  return {
    projectId: pid,
    ok: issues.length === 0,
    counts: {
      requirements: reqs.length,
      roots: reqs.filter((r) => !r.parentId).length,
      withParent: reqs.filter((r) => r.parentId).length,
      satisfiesLinks,
      primaryLinks,
      secondaryLinks: satisfiesLinks - primaryLinks,
    },
    byCode,
    issues,
  };
}

/**
 * Raporu uygular (yalniz belirsiz OLMAYAN onarimlar). Idempotent: ikinci
 * calistirmada yapacak is kalmaz. `tx` bir transaction istemcisi olmali.
 * @returns {Promise<{linksCreated, parentsSet, remaining: report}>}
 */
export async function reconcileHierarchyTx(tx, pid, { actor = null, childIds = null, beforeRepair = null } = {}) {
  const report = await checkHierarchy(tx, pid);
  let linksCreated = 0;
  let parentsSet = 0;
  for (const issue of report.issues) {
    if (!issue.fixable || (childIds && !childIds.has(issue.requirement.id))) continue;
    const child = await liveReq(tx, pid, issue.requirement.id);
    if (!child) continue;
    if (issue.code === 'MISSING_PRIMARY_LINK') {
      if (beforeRepair) await beforeRepair(child.id);
      if (await ensurePrimaryLinkTx(tx, pid, child, { actor, why: 'uzlaştırma' })) linksCreated += 1;
      continue;
    }
    if (issue.code === 'ORPHAN_DERIVABLE' || issue.code === 'PARENT_MISSING') {
      const parent = await liveReq(tx, pid, issue.candidates[0].id);
      if (!parent || (await wouldCreateCycle(tx, pid, child.id, parent.id))) continue;
      await assertMapItemLink(tx, pid, parent.id, child.id, SAT);
      if (beforeRepair) await beforeRepair(child.id);
      await assertItemReviewReasonTx(tx, [child.id]);
      await tx.requirement.update({ where: { id: child.id }, data: { parentId: parent.id } });
      await auditTx(tx, pid, actor, {
        action: 'MOVE',
        entityType: 'requirement',
        entityId: child.id,
        textId: child.text_id,
        field: 'parentId',
        oldValue: JSON.stringify({ parentId: child.parentId ?? null }),
        newValue: JSON.stringify({ parentId: parent.id, text_id: parent.text_id }),
        message: derivedParentMessage(child, parent),
      });
      parentsSet += 1;
    }
  }
  return { linksCreated, parentsSet, remaining: await checkHierarchy(tx, pid) };
}
