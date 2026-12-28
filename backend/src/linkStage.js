// ============================================================================
//  linkStage.js — Onaylı dokümandaki maddenin bağını kim değiştirebilir (B1).
//
//  Ekleme bugünkü kuralda kalır: kilitli maddeye bağı yalnız Proje Yürütücüsü ekler.
//  Silme ve not değiştirme, ucun dokümanı onaylı, yayımlanıyor veya yayımdaysa (eski akışta
//  onayı tamamlanmış doküman ya da kilitli madde) yalnız doküman sahibi, Proje Yürütücüsü,
//  Teknik Yürütücü ve Yönetici içindir. İki uç ayrı ayrı denetlenir. Bağ izni ayrıca aranır,
//  bu kural hiçbir yetkiyi genişletmez.
//
//  Ham SQL kullanılır: gizlilik nedeniyle okunamayan karşı uç da denetlenir. Dışarıya yalnız
//  evet veya hayır çıkar, dokümanın adı ve kodu iletilere yazılmaz.
// ============================================================================
import { documentStatusOf } from './documentStatus.js';

/** Bağ ekleme / kaldırma için kullanılan iki ileti. Doküman adı bilerek yoktur. */
export const LOCKED_ADD_MESSAGE = 'Madde onaylı ve kilitli. Bağlantıyı yalnız Proje Yürütücüsü ekleyebilir.';
export const LOCKED_LINK_MESSAGE =
  'Onaylı maddenin bağlantısını yalnız doküman sahibi, Proje Yürütücüsü, Teknik Yürütücü ve Yönetici değiştirebilir veya silebilir.';
export const LOCKED_TRASH_MESSAGE =
  'Bu maddenin onaylı bir dokümandaki maddeyle bağlantısı var. Önce o dokümanın sahibi veya Proje Yürütücüsü bağlantıyı kaldırmalı.';

const CONTENT_STAGES = ['draft', 'review', 'control'];
const unique = (list) => [...new Set(list.filter((id) => typeof id === 'string' && id))];

/**
 * Uçların doküman durumu: Map id → { ownerId, stage, approved }.
 * `stage` yalnız süreci olan dokümanda doludur. `approved`, silme ve not değiştirme için kapalı demektir.
 */
export async function linkEndStates(db, pid, ids) {
  const list = unique(ids);
  if (!list.length) return new Map();
  const rows = await db.$queryRaw`
    SELECT i.id, i.locked, n."documentId", d."ownerId", d.status, d."approvalCompletedAt", q.stage
      FROM (SELECT id, locked FROM "Requirement" WHERE "projectId" = ${pid} AND id = ANY(${list}::text[])
            UNION ALL
            SELECT id, locked FROM "TestCase" WHERE "projectId" = ${pid} AND id = ANY(${list}::text[])) i
      LEFT JOIN "DocumentNode" n ON n."requirementId" = i.id OR n."testCaseId" = i.id
      LEFT JOIN "Document" d ON d.id = n."documentId"
      LEFT JOIN "QdmsProcess" q ON q."documentId" = d.id`;
  return new Map(
    rows.map((r) => [
      r.id,
      {
        ownerId: r.ownerId ?? null,
        stage: r.stage ?? null,
        approved: Boolean(
          r.locked || (r.documentId && documentStatusOf(r, r.stage ? { stage: r.stage } : null) === 'approved'),
        ),
      },
    ]),
  );
}

/** Verilen uçlardan bu kişiye kapalı olanlar. `add` hiçbir ucu kapatmaz. */
export async function closedLinkEnds(db, req, pid, ids, action) {
  if (action === 'add') return new Set();
  const { isDocumentManager } = await import('./documentRounds.js');
  const states = await linkEndStates(db, pid, ids);
  return new Set(
    [...states].filter(([, s]) => s.approved && !isDocumentManager(req, { ownerId: s.ownerId })).map(([id]) => id),
  );
}

/**
 * Çöpe taşınan maddenin onaylı karşı uçları (D3). Madde çöpe gidince bağ da silinir, bu yüzden karşı
 * doküman için aynı dört rol aranır. Kapalıysa hiçbir şey silinmez. Çağıran proje kilidini tutar.
 */
export async function assertTrashLinksOpenTx(tx, pid, ids, userId) {
  const list = unique(ids);
  if (!list.length) return;
  const rows = await tx.$queryRaw`
    SELECT DISTINCT CASE WHEN "fromId" = ANY(${list}::text[]) THEN "toId" ELSE "fromId" END AS id
      FROM "TraceabilityLink"
     WHERE "projectId" = ${pid} AND ("fromId" = ANY(${list}::text[]) OR "toId" = ANY(${list}::text[]))
       AND NOT ("fromId" = ANY(${list}::text[]) AND "toId" = ANY(${list}::text[]))`;
  if (!rows.length) return;
  const { resolveProjectRole } = await import('./projectRoles.js');
  const role = userId ? await resolveProjectRole(tx, pid, userId) : null;
  const req = { auth: { userId }, projectAccess: { roleKey: role?.roleKey ?? null } };
  await assertLinkEndsOpen(
    tx,
    req,
    pid,
    rows.map((r) => r.id),
    'remove',
    LOCKED_TRASH_MESSAGE,
    409,
  );
}

/** Bağı kaldırma veya notunu değiştirme. Çağıran proje kilidini tutar. */
export async function assertLinkEndsOpen(tx, req, pid, ids, action, message = LOCKED_LINK_MESSAGE, status = 403) {
  if ((await closedLinkEnds(tx, req, pid, ids, action)).size)
    throw Object.assign(new Error(message), { status, code: 'LOCKED_ENDPOINT' });
}

/**
 * Üst maddeyi belirleyen bağ kalkarken parentId yazılır ve veritabanı bunu içerik değişikliği sayar.
 * Onaylı dokümanda bu tek alan, B1 denetiminden geçmiş kişi için bir maddelik açılır ve hemen kapatılır.
 */
export async function linkParentWriteTx(tx, pid, childId, write) {
  const approved = (await linkEndStates(tx, pid, [childId])).get(childId)?.approved;
  if (approved) await tx.$queryRaw`SELECT set_config('gitsis.link_change', ${childId}, true)`;
  const out = await write();
  if (approved) await tx.$queryRaw`SELECT set_config('gitsis.link_change', '', true)`;
  return out;
}

/** Bağ, alt maddenin üstünü yazacaksa dokümanın içerik kuralı geçerlidir. Kapalıysa hata kodu, açıksa null. */
export function parentWriteIssue(state, userId) {
  if (!state?.stage) return null;
  if (!userId || state.ownerId !== userId) return 'QDMS_OWNER_ONLY';
  return CONTENT_STAGES.includes(state.stage) ? null : 'QDMS_CONTENT_LOCKED';
}

/**
 * Bağ listesi satırları için `removeBlock`:
 *   null         kaldırılabilir (gerekçe yine sorulabilir)
 *   'permission' bağ izni yok
 *   'approved'   uçlardan biri onaylı ve kişi dört rolden biri değil
 *   'owner'      üst maddeyi belirleyen bağ, dokümanı yalnız sahibi değiştirebilir
 *   'stage'      üst maddeyi belirleyen bağ, doküman onay sürecinde
 * `primaryOf(link)` bağ üst maddeyi belirliyorsa true döner. `permitted(link)` bağ iznini söyler.
 */
export async function removeBlocks(db, req, pid, links, { permitted, primaryOf }) {
  const { isDocumentManager } = await import('./documentRounds.js');
  const states = await linkEndStates(
    db,
    pid,
    links.flatMap((l) => [l.fromId, l.toId]),
  );
  const closed = (id) => {
    const s = states.get(id);
    return Boolean(s?.approved && !isDocumentManager(req, { ownerId: s.ownerId }));
  };
  return new Map(
    links.map((l) => {
      if (!permitted(l)) return [l.id, 'permission'];
      if (closed(l.fromId) || closed(l.toId)) return [l.id, 'approved'];
      const child = primaryOf(l) ? states.get(l.toId) : null;
      const issue = child?.approved ? null : parentWriteIssue(child, req.auth?.userId);
      return [l.id, issue && (issue === 'QDMS_OWNER_ONLY' ? 'owner' : 'stage')];
    }),
  );
}
