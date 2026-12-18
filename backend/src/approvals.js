// ============================================================================
//  approvals.js  —  Issue #126: onay oylarinin TEK yorumlama noktasi.
//  Approval satiri artik bir "oy yuvasi"dir (decision): 'approve' | 'reject' |
//  'changes' (duzenleme istedi; gerekce zorunlu) | 'pending' (onaya davet
//  edildi, henuz oy vermedi).
//
//  Konsensus kurali (recomputeApproval ve cascade.js'teki toplu SQL ayni
//  kurali uygular — panel sayaclari da bu ozetten beslenir):
//    Approved  <=>  gerekli oy verenlerin HEPSI 'approve' dedi
//                   VE kayit icin bloklayan satir (reject/changes/pending) YOK.
//  Gerekli oy verenler: madde, onay listesi olan bir belgedeyse YALNIZ o liste
//  (approverLists.js), aksi halde havuzun tamami; davetliler her durumda
//  eklenir. Listede maddeyi onaylayabilecek kimse yoksa madde onaylanamaz
//  (liste guncellenir). Listeyle onaylanan madde onaylayanlarini korur.
//  'pending' davetin de bloklamasi bilincli: davet edilen yetkili oy verene
//  kadar kayit kilitlenmemelidir.
// ============================================================================

import { Prisma } from '@prisma/client';
import { currentClearance } from './access.js';
import { componentKeyOf, getModel } from './dataModel.js';
import { applyConsensusAutomationsTx } from './workflowAutomation.js';
import { projectTxFor } from './chainCommon.js';
import { getRequiredVoters, recomputeApprovalsBulkTx } from './cascade.js';
import {
  itemKey,
  documentPlacements,
  approverSelection,
  freezeApproversTx,
  approvedRequiredIds,
  needsFreeze,
} from './approverLists.js';
import { verifySignature } from './signature.js';
import { activeRoleMap, canApproveComponent, effectiveRoleKey, projectRolePermissions } from './projectRoles.js';
import { OVERSIGHT_ROLE } from './systemRoles.js';

export const DECISION = {
  APPROVE: 'approve',
  REJECT: 'reject',
  CHANGES: 'changes',
  PENDING: 'pending',
};

export const VALID_DECISIONS = [DECISION.APPROVE, DECISION.REJECT, DECISION.CHANGES, DECISION.PENDING];

/** Bir kullanicinin oy ucundan verebilecegi kararlar ('pending' yalniz davetle olusur). */
export const VOTE_DECISIONS = [DECISION.APPROVE, DECISION.REJECT, DECISION.CHANGES];

/** "Duzenleme iste" gerekcesinin en kisa uzunlugu (kirpilmis). */
export const CHANGES_COMMENT_MIN = 3;

/** Eski kayitlarda decision NULL olabilir -> 'approve' sayilir (geriye donuk). */
export function decisionOf(approval) {
  return approval?.decision || DECISION.APPROVE;
}

/**
 * Bir kaydin onay tablosunu (panel + konsensus) tek yerden uretir.
 * @param {Array<{id,name,roleName}>} requiredVoters getRequiredVoters ciktisi
 * @param {Array<object>} approvals o varliga ait Approval satirlari
 * @returns {{
 *   rows: Array<object>, approvers: Array<object>, rejecters: Array<object>,
 *   changeRequesters: Array<object>, waiting: Array<object>,
 *   approvedCount: number, rejectedCount: number, changesCount: number,
 *   pendingCount: number, consensus: boolean
 * }}
 */
export function summarizeApprovals(requiredVoters, approvals, opts = {}) {
  // Onay politikasi (TRC-04/05/06): bos `opts` = bugunku davranis.
  //   requireFourEyes + authorIds : yazar(lar) havuzdan DUSER (oy veremez, oyu
  //     gerekli sayilmaz) ve minApprovers sayimina girmez.
  //   minApprovers : konsensus icin en az bu kadar FARKLI onaylayan kullanici.
  const minApprovers = Math.max(1, Number(opts.minApprovers) || 1);
  const authorIds = opts.requireFourEyes && opts.authorIds ? opts.authorIds : new Set();
  //   selection + frozen : belge onay listesi / dondurulmus onaylayanlar
  //     (approverLists.approverSelection). null = tum havuz.
  const isAuthor = (id) => authorIds.has(id);
  const byVoter = new Map(approvals.map((a) => [a.voterId, a]));
  const selection = opts.selection ?? null;
  const frozen = Boolean(selection && opts.frozen);
  // Belge listesinde olmayan kisi: bekleyen yuvasi (eski davet) ne gerekli ne bloklayicidir,
  // onayi da sayilmaz. Verdigi ret / duzenleme istegi bloklamayi surdurur.
  const outside = (id) => Boolean(selection && !frozen && !selection.has(id));
  const poolRequired = (id) => !isAuthor(id) && (!selection || selection.has(id));
  const effectiveRequired = requiredVoters.filter((v) => poolRequired(v.id));
  const rows = [];
  const seen = new Set();
  const rowOf = (voterId, name, role, approval, extra = {}) => ({
    voterId,
    name,
    role: role || '-',
    decision: approval ? decisionOf(approval) : DECISION.PENDING,
    // Geriye donuk alan: ApprovalMatrixModal 'voted' bekliyor (yalnizca onay).
    voted: approval ? decisionOf(approval) === DECISION.APPROVE : false,
    comment: approval?.comment || null,
    votedAt: approval?.updatedAt || approval?.createdAt || null,
    invited: Boolean(approval?.invitedById) && !outside(voterId),
    // A6: daveti geri cekme dugmesi (davet eden, Proje Yurutucusu ya da Yonetici) icin.
    invitedBy: approval?.invitedById || null,
    signed: Boolean(approval?.signedAt),
    signedAt: approval?.signedAt || null,
    ...extra,
  });
  // 1) Gerekli oy verenler (havuz) — oy vermemis olsalar da listelenir.
  for (const v of requiredVoters) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    rows.push(
      rowOf(v.id, v.name, v.roleName, byVoter.get(v.id), {
        required: poolRequired(v.id),
        pool: true,
        listed: Boolean(selection?.has(v.id)),
        ...(isAuthor(v.id) ? { author: true } : {}),
      }),
    );
  }
  // 2) Havuz disindaki satirlar: onaya DAVET edilenler ve projeden ayrilmis
  //    ama gecmiste oy vermis kullanicilar (Issue #103, Karar #9).
  for (const a of approvals) {
    if (seen.has(a.voterId)) continue;
    seen.add(a.voterId);
    const invited = Boolean(a.invitedById);
    const kept = frozen && selection.has(a.voterId);
    rows.push(
      rowOf(a.voterId, a.voterName || a.voterId, a.voterRole, a, {
        required: ((invited && !outside(a.voterId)) || kept) && !isAuthor(a.voterId),
        departed: !invited,
        ...(isAuthor(a.voterId) ? { author: true } : {}),
      }),
    );
  }
  const approvers = rows.filter((r) => r.decision === DECISION.APPROVE);
  const rejecters = rows.filter((r) => r.decision === DECISION.REJECT);
  const changeRequesters = rows.filter((r) => r.decision === DECISION.CHANGES);
  const waiting = rows.filter((r) => r.decision === DECISION.PENDING);
  // Konsensus: havuzun tamami onayladi VE bloklayan (reject/changes/pending) satir yok.
  // Not: 'departed' satirlar da bloklar — onlarin oyu gecmiste 'approve' ise
  // zaten bloklamaz; reddi duruyorsa kayit kilitlenmemelidir.
  const approvedIds = new Set(approvers.map((r) => r.voterId));
  // Dondurulmus onayda gerekli olanlar onayi verenlerdir (sonradan ayrilsalar da).
  const requiredIds = frozen ? [...selection].filter((id) => !isAuthor(id)) : effectiveRequired.map((v) => v.id);
  const allRequiredApproved = requiredIds.length > 0 && requiredIds.every((id) => approvedIds.has(id));
  const blocked = approvals.some(
    (a) => decisionOf(a) !== DECISION.APPROVE && !(decisionOf(a) === DECISION.PENDING && outside(a.voterId)),
  );
  // Sayilan onaylayanlar yazar olmayanlardir; liste varsa yalniz listedekiler (dondurulmus
  // onayda sonradan ayrilanlar da), yoksa havuzdaki / davetli (ayrilmamis) kullanicilar.
  const counts = (r) => (selection ? selection.has(r.voterId) && (frozen || !r.departed) : !r.departed);
  const qualifying = approvers.filter((r) => counts(r) && !isAuthor(r.voterId)).length;
  return {
    rows,
    approvers,
    rejecters,
    changeRequesters,
    waiting,
    approvedCount: approvers.length,
    rejectedCount: rejecters.length,
    changesCount: changeRequesters.length,
    pendingCount: waiting.length,
    qualifyingApprovers: qualifying,
    selective: Boolean(selection),
    // Listede bu kaydi onaylayacak yeterli kisi yok (liste belgeden guncellenir).
    uncovered: Boolean(selection) && !frozen && effectiveRequired.length < minApprovers,
    consensus: allRequiredApproved && !blocked && qualifying >= minApprovers,
  };
}

/**
 * Asama 1 (TRC-02/TRC-03): bir kaydin VERILMIS oylarini gecersiz kilar.
 * Davetten dogan (invitedById dolu) satirlar silinmez, 'pending'e doner —
 * davet korunur; diger oy satirlari silinir. Cagiran tarafin
 * transaction istemcisi (`tx`) ile cagrilir ki sifirlama, tetikleyen
 * degisiklik ve audit satiri ATOMIK olsun.
 * @returns {Promise<number>} gecersizlenen (approve/reject) oy sayisi
 */
export async function resetVotes(tx, projectId, entityType, entityId) {
  const where = { projectId, entityType, entityId };
  const rows = await tx.approval.findMany({
    where,
    select: { id: true, decision: true, invitedById: true },
  });
  const voted = rows.filter((r) => decisionOf(r) !== DECISION.PENDING).length;
  const invitedIds = rows.filter((r) => r.invitedById).map((r) => r.id);
  const otherIds = rows.filter((r) => !r.invitedById).map((r) => r.id);
  if (otherIds.length) await tx.approval.deleteMany({ where: { id: { in: otherIds } } });
  if (invitedIds.length) {
    await tx.approval.updateMany({
      where: { id: { in: invitedIds } },
      data: { decision: DECISION.PENDING, comment: null, requested: false, ...NO_SIGNATURE },
    });
  }
  return voted;
}

// ============================================================================
//  ONAY POLITIKASI (TRC-04 / TRC-05 / TRC-06 / DOM-03)
//  Project.requireFourEyes / requireSignature / minApprovers. Varsayilanlar
//  (false / false / 1) bugunku davranisi aynen korur.
// ============================================================================
export const DEFAULT_POLICY = Object.freeze({ requireFourEyes: false, requireSignature: false, minApprovers: 1 });
export const MAX_MIN_APPROVERS = 20;

/** server.js fail() bu kodlari govdeye `code` olarak tasimalidir. */
export const APPROVAL_ERROR_CODES = [
  'FOUR_EYES',
  'SIGNATURE_REQUIRED',
  'SIGNATURE_INVALID',
  'SIGNATURE_UNAVAILABLE',
  'account_locked',
  'CHANGES_COMMENT_REQUIRED',
  'APPROVER_PER_ITEM',
  'APPROVER_NOT_LISTED',
  // 07-belge-onayi: madde basi onay yolu kapandi (belge turu / belgesiz madde / onayli belgeyi yeniden ac).
  'APPROVAL_VIA_DOCUMENT',
  'NOT_IN_DOCUMENT',
  'DOCUMENT_REOPEN_REQUIRED',
];

/** Saklanan imzanin sifirlanmasi (oy geri cekildi / sifirlandi / imzasiz oy). */
export const NO_SIGNATURE = Object.freeze({ signedAt: null, signatureMeaning: null, signedContentVersion: null });

const policyError = (msg, status, code) => Object.assign(new Error(msg), { status, code });

export const isDefaultPolicy = (p) => !p.requireFourEyes && !p.requireSignature && (p.minApprovers || 1) <= 1;

export async function getApprovalPolicy(prisma, pid) {
  const p = await prisma.project.findUnique({
    where: { id: pid },
    select: { requireFourEyes: true, requireSignature: true, minApprovers: true },
  });
  if (!p) return { ...DEFAULT_POLICY };
  return {
    requireFourEyes: Boolean(p.requireFourEyes),
    requireSignature: Boolean(p.requireSignature),
    minApprovers: Math.max(1, p.minApprovers || 1),
  };
}

// --- Yazarlik: YALNIZCA sunucu tarafi veri (AuditLog actor kimlikleri) -------
//  Istemcinin gonderdigi `author` metni ASLA kullanilmaz. Bir kaydin "yazari"
//  = ilk olusturan (CREATE/IMPORT/SPLIT/MERGE audit'i) + en son CREATE/UPDATE/IMPORT/
//  SPLIT/MERGE audit'inin actor'u + oy sifirlatan icerigi SON degistiren (ItemVersion;
//  Tur 2 B2-1). Iki sorgu (N+1 yok).
const CONTENT_ACTIONS = ['CREATE', 'IMPORT', 'SPLIT', 'MERGE', 'UPDATE'];
const CREATE_ACTIONS = new Set(['CREATE', 'IMPORT', 'SPLIT', 'MERGE']);

/** @returns {Promise<Map<string, Set<string>>>} entityId -> yazar kullanici kimlikleri */
export async function entityAuthorIdsBulk(prisma, pid, entityType, entityIds) {
  const out = new Map();
  if (!entityIds.length) return out;
  const rows = await prisma.auditLog.findMany({
    where: {
      projectId: pid,
      entityType,
      entityId: { in: entityIds },
      action: { in: CONTENT_ACTIONS },
      actor: { not: null },
    },
    orderBy: { createdAt: 'asc' },
    select: { entityId: true, action: true, actor: true },
  });
  const firstCreator = new Map();
  const lastChanger = new Map();
  for (const r of rows) {
    if (CREATE_ACTIONS.has(r.action) && !firstCreator.has(r.entityId)) firstCreator.set(r.entityId, r.actor);
    lastChanger.set(r.entityId, r.actor);
  }
  // Tur 2 (B2-1): icerik DISI duzenlemeler de 'UPDATE' denetimi yazar ve oylari sifirlamaz; son
  // UPDATE aktoru tek basina metnin yazarini yazar kumesinden dusurur. Metni SON degistiren,
  // surum kayitlarindan (ItemVersion) yalniz icerik alanlari degisen surumden okunur.
  const contentChanger = await lastContentChangerBulk(prisma, pid, entityType, entityIds);
  for (const id of entityIds) {
    const set = new Set([firstCreator.get(id), lastChanger.get(id), contentChanger.get(id)].filter(Boolean));
    out.set(id, set);
  }
  return out;
}

// Oy sifirlatan icerik alanlari (versioning.js contentFieldsChanged, testRuns.js TEST_CONTENT_FIELDS).
const CONTENT_KEY_SQL = {
  requirement: (d) =>
    `jsonb_build_array(${d}->'title', ${d}->'description', ${d}->'field', ${d}->'attributes'->'priority', ${d}->'attributes'->'dal_level')`,
  testcase: (d) =>
    `jsonb_build_array(${d}->'title', ${d}->'description', ${d}->'preconditions', ${d}->'verificationMethod', ${d}->'steps')`,
};

/** entityId -> icerigi (oy sifirlatan alanlari) en son degistiren surumun aktoru. Tek sorgu. */
async function lastContentChangerBulk(prisma, pid, entityType, entityIds) {
  const out = new Map();
  const keyOf = CONTENT_KEY_SQL[entityType];
  if (!keyOf || !entityIds.length || typeof prisma.$queryRawUnsafe !== 'function') return out;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT DISTINCT ON (t."itemId") t."itemId" AS "itemId", t."changedBy" AS "changedBy"
       FROM (SELECT v."itemId", v."changedBy", v.version, md5((${keyOf('v.data')})::text) AS k,
                    LAG(md5((${keyOf('v.data')})::text)) OVER (PARTITION BY v."itemId" ORDER BY v.version) AS pk
               FROM "ItemVersion" v
              WHERE v."projectId" = $1 AND v."itemKind" = $2 AND v."itemId" = ANY($3::text[])) t
      WHERE t.pk IS NULL OR t.k <> t.pk
      ORDER BY t."itemId", t.version DESC`,
    pid,
    entityType,
    entityIds.map(String),
  );
  for (const r of rows) if (r.changedBy) out.set(r.itemId, r.changedBy);
  return out;
}

/** Dort goz ilkesi: yazar, kendi kaydina ONAY oyu veremez (403 FOUR_EYES). */
export async function assertFourEyes(prisma, pid, entityType, entity, userId) {
  const authors = (await entityAuthorIdsBulk(prisma, pid, entityType, [entity.id])).get(entity.id);
  if (authors?.has(userId))
    throw policyError(
      'Dört göz ilkesi gereği kaydı oluşturan veya son değiştiren kullanıcı kendi kaydını onaylayamaz.',
      403,
      'FOUR_EYES',
    );
}

/**
 * Konsensus hesabina verilecek politika secenekleri (summarizeApprovals 3. arg).
 * Varsayilan politikada {} doner (ek sorgu yok).
 */
export async function consensusOptions(prisma, pid, entityType, entity) {
  const policy = await getApprovalPolicy(prisma, pid);
  if (!policy.requireFourEyes && policy.minApprovers <= 1) return {};
  const authorIds = policy.requireFourEyes
    ? ((await entityAuthorIdsBulk(prisma, pid, entityType, [entity.id])).get(entity.id) ?? new Set())
    : new Set();
  return { requireFourEyes: policy.requireFourEyes, authorIds, minApprovers: policy.minApprovers };
}

/**
 * Oy yazilmadan ONCE cagrilir (approve/reject oylari; geri cekme degil):
 *  1) dort goz (yalniz approve), 2) elektronik imza (parola dogrulamasi).
 * Donen nesne Approval satirina yayilir (`...sig`): imza kapaliysa imza
 * alanlari null olur (eski imza kalmaz).
 * @param {{pid:string, entityType:string, entity:object, user:{id:string}, decision:string,
 *          password?:string, getDirectory?:Function}} args
 */
export async function authorizeVote(prisma, { pid, entityType, entity, user, decision, password, getDirectory }) {
  const policy = await getApprovalPolicy(prisma, pid);
  if (decision === DECISION.APPROVE && policy.requireFourEyes)
    await assertFourEyes(prisma, pid, entityType, entity, user.id);
  if (!policy.requireSignature) return { ...NO_SIGNATURE };
  await verifySignature(prisma, { userId: user.id, password, pid, getDirectory });
  return { signedAt: new Date(), signatureMeaning: decision, signedContentVersion: entity.version ?? null };
}

/**
 * Faz 3: oy DISI imzali islemler (kilit acma; kilitli kayda davet = ortuk
 * kilit acma). Politika `requireSignature` acikken oylarla AYNI dogrulama:
 * govdedeki `password`, ayni SIGNATURE_* / account_locked kodlari. Politika
 * kapaliysa null doner (imza istenmez).
 * @returns {Promise<null | {signedAt: Date, signatureMeaning: string}>}
 */
export async function authorizeSignedAction(prisma, { pid, userId, password, meaning, getDirectory }) {
  const policy = await getApprovalPolicy(prisma, pid);
  if (!policy.requireSignature) return null;
  await verifySignature(prisma, { userId, password, pid, getDirectory });
  return { signedAt: new Date(), signatureMeaning: meaning };
}

// ============================================================================
//  HAVUZ DEGISIMI (TRC-06 / DOM-03)
// ============================================================================
const POLICY_COMPONENTS = ['requirement', 'testcase'];

// Politika acikken (dort goz / minApprovers>1) ya da belge onay listesi varken
// bellek-ici TOPLU hesap: tum kayitlar, oylar, yazarlar ve belge listeleri proje
// basina sabit sayida sorguyla okunur; yalnizca degisenler iki updateMany ile
// yazilir (yeni onaylananlarin onaylayanlari ayrica dondurulur).
async function recomputeWithPolicy(prisma, pid, policy, lists) {
  const poolCache = new Map();
  const poolOf = async (key) => {
    if (!poolCache.has(key)) poolCache.set(key, await getRequiredVoters(prisma, pid, key));
    return poolCache.get(key);
  };
  const approvals = await prisma.approval.findMany({ where: { projectId: pid } });
  const byEntity = new Map();
  for (const a of approvals) {
    const k = `${a.entityType}:${a.entityId}`;
    if (!byEntity.has(k)) byEntity.set(k, []);
    byEntity.get(k).push(a);
  }
  const dataModel = await getModel(prisma, pid);
  const promoted = [];
  let changed = 0;
  // 07-belge-onayi: belgedeki maddenin onayi belge turunundur; madde basi hesap atlar.
  const placed = new Set(
    (
      await prisma.$queryRaw`SELECT COALESCE("requirementId", "testCaseId") AS id FROM "DocumentNode"
        WHERE "projectId" = ${pid} AND ("requirementId" IS NOT NULL OR "testCaseId" IS NOT NULL)`
    ).map((r) => r.id),
  );
  for (const entityType of POLICY_COMPONENTS) {
    const model = entityType === 'requirement' ? 'requirement' : 'testCase';
    const rows = await prisma[model].findMany({
      where: { projectId: pid, deletedAt: null, clearanceLevel: { lte: currentClearance() ?? 5 } },
      select: { id: true, type: true, approvalStatus: true, locked: true },
    });
    const authors = policy.requireFourEyes
      ? await entityAuthorIdsBulk(
          prisma,
          pid,
          entityType,
          rows.map((r) => r.id),
        )
      : new Map();
    const toApprove = [];
    const toPending = [];
    const toFreeze = new Map();
    for (const r of rows) {
      if (placed.has(r.id)) continue;
      const pool = await poolOf(componentKeyOf(entityType, r.type, dataModel));
      const votes = byEntity.get(itemKey(entityType, r.id)) || [];
      const chosen = approverSelection(r.approvalStatus, votes, lists.get(itemKey(entityType, r.id))?.approverIds);
      const sum = summarizeApprovals(pool, votes, {
        requireFourEyes: policy.requireFourEyes,
        authorIds: authors.get(r.id),
        minApprovers: policy.minApprovers,
        ...chosen,
      });
      const approved = pool.length > 0 && sum.consensus;
      const isApproved = r.approvalStatus === 'Approved' && r.locked === true;
      if (approved && needsFreeze(chosen, votes)) toFreeze.set(r.id, approvedRequiredIds(sum));
      if (approved && !isApproved) toApprove.push(r.id);
      else if (!approved && (r.approvalStatus !== 'Pending' || r.locked !== false)) toPending.push(r.id);
    }
    for (const [id, voterIds] of toFreeze) await freezeApproversTx(prisma, pid, entityType, id, voterIds);
    if (toApprove.length) {
      const ids = { in: toApprove };
      const table = entityType === 'requirement' ? Prisma.sql`"Requirement"` : Prisma.sql`"TestCase"`;
      const rows = await prisma.$queryRaw`
        UPDATE ${table} SET "approvalStatus" = 'Approved', locked = true, "updatedAt" = now()
        WHERE "projectId" = ${pid} AND id = ANY(${toApprove}::text[]) AND "deletedAt" IS NULL
          AND "clearanceLevel" <= ${currentClearance() ?? 5} AND "approvalStatus" <> 'Approved'
        RETURNING id`;
      for (const row of rows) promoted.push({ entityType, entityId: row.id });
      await prisma[model].updateMany({
        where: { id: ids, approvalStatus: 'Approved', locked: false },
        data: { locked: true },
      });
    }
    if (toPending.length)
      await prisma[model].updateMany({
        where: { id: { in: toPending } },
        data: { approvalStatus: 'Pending', locked: false },
      });
    changed += toApprove.length + toPending.length;
  }
  // Tur 2 (B2-4): tamamlanan onayin son tarihi sonraki tura kalmaz (dinamik: dongusel import).
  if (promoted.length) {
    const { clearDeadlinesTx } = await import('./approvalDeadlines.js');
    await clearDeadlinesTx(prisma, pid, promoted);
  }
  await applyConsensusAutomationsTx(prisma, pid, promoted);
  return changed;
}

/**
 * Projedeki TUM kayitlarin onay durumunu/kilidini politikaya gore yeniden
 * hesaplar (toplu). Varsayilan politika ve belge onay listesi yoksa: cascade.js
 * SQL yolu; aksi halde bellek-ici yol. Test sonucu (status) eslenir ve
 * gereksinim durumlari cascade ile tazelenir.
 * @returns {Promise<{ changed: number, testStatusChanged: number }>}
 */
export async function recomputeProjectApprovals(prisma, pid) {
  return projectTxFor(prisma, pid, async (tx) => {
    const policy = await getApprovalPolicy(tx, pid);
    const lists = await documentPlacements(tx, pid, { onlyListed: true });
    const frozen = await tx.approval.findFirst({ where: { projectId: pid, requested: true }, select: { id: true } });
    let changed = 0;
    if (isDefaultPolicy(policy) && !lists.size && !frozen) await recomputeApprovalsBulkTx(tx, pid);
    else changed = await recomputeWithPolicy(tx, pid, policy, lists);
    // Verification results are independent of approval. Preserve the native response counts.
    return { changed, testStatusChanged: 0 };
  });
}

/**
 * Onay havuzu degistiginde (uye eklendi/cikarildi, kullanici pasiflestirildi,
 * rolun approve izni degisti) cagrilir:
 *  (a) artik OY HAKKI olmayan kullanicilarin bloklayan satirlari (reject /
 *      bekleyen davet) SILINIR (satir basina APPROVAL_SLOT_DROP audit'i) —
 *      eskiden bu satirlar kaydi sonsuza dek bloklardi. Gecmis ONAY oylari
 *      kalir (Issue #103 Karar #9, 'departed').
 *  (b) projenin onay durumu/kilidi toplu yeniden hesaplanir.
 * Uygunluk (Faz 0): kullanici aktif ve admin degil; projede UYE ise PROJE
 * ROLUNUN, uye degil ama DAVETLI ise varsayilan (sistem) rolunun approve
 * izni o bilesende acik. Kurulustaki PM'ler uye olmadikca muaf DEGILDIR.
 * @returns {Promise<{dropped:number, changed:number, testStatusChanged:number}>}
 */
export async function reconcileApprovalPool(prisma, pid, { actor = null, why = 'Onay havuzu değişti.' } = {}) {
  const rows = await prisma.approval.findMany({ where: { projectId: pid } });
  let dropped = 0;
  const blocking = rows.filter((r) => decisionOf(r) !== DECISION.APPROVE);
  if (blocking.length) {
    const voterIds = [...new Set(blocking.map((r) => r.voterId))];
    const [users, members, roleByKey] = await Promise.all([
      prisma.user.findMany({
        where: { id: { in: voterIds } },
        select: { id: true, name: true, roleKey: true, isActive: true },
      }),
      prisma.projectMember.findMany({
        where: { projectId: pid, userId: { in: voterIds } },
        select: { userId: true, roleKey: true },
      }),
      activeRoleMap(prisma),
    ]);
    const userById = new Map(users.map((u) => [u.id, u]));
    const memberById = new Map(members.map((m) => [m.userId, m]));
    const typeOf = new Map();
    for (const [entityType, model] of [
      ['requirement', 'requirement'],
      ['testcase', 'testCase'],
    ]) {
      const ids = blocking.filter((r) => r.entityType === entityType).map((r) => r.entityId);
      if (!ids.length) continue;
      const ents = await prisma[model].findMany({
        where: { projectId: pid, id: { in: ids } },
        select: { id: true, type: true, text_id: true },
      });
      for (const e of ents) typeOf.set(`${entityType}:${e.id}`, e);
    }
    const eligible = (row, ent) => {
      const u = userById.get(row.voterId);
      if (!u || !u.isActive || u.roleKey === 'admin') return false;
      const m = memberById.get(u.id);
      // 2.3: uye olmayan Yonetici projeye erisir ve oy verebilir (oversightMember ile
      // ayni kural: aktif + sistem rolu 'yonetici'); izni Yonetici rolununkidir.
      if (!m && !row.invitedById && u.roleKey !== OVERSIGHT_ROLE) return false;
      const key = m ? effectiveRoleKey(m, u) : u.roleKey;
      return canApproveComponent(projectRolePermissions(roleByKey, key), componentKeyOf(row.entityType, ent.type));
    };
    const drop = [];
    for (const r of blocking) {
      const ent = typeOf.get(`${r.entityType}:${r.entityId}`);
      if (!ent) continue; // cop kutusundaki / bulunamayan kayit: oy satirlari korunur
      if (!eligible(r, ent)) drop.push({ row: r, ent });
    }
    if (drop.length) {
      await prisma.$transaction(async (tx) => {
        await tx.approval.deleteMany({ where: { id: { in: drop.map((d) => d.row.id) } } });
        await tx.auditLog.createMany({
          data: drop.map(({ row, ent }) => ({
            projectId: pid,
            action: 'APPROVAL_SLOT_DROP',
            entityType: row.entityType,
            entityId: row.entityId,
            textId: ent.text_id,
            actor,
            oldValue: decisionOf(row),
            reason: why,
            message: `Oy hakkı kaldırıldı (${row.voterName || row.voterId}, ${decisionOf(row)}). Kullanıcı artık bu kayıtta onay yetkisine sahip değil.`,
          })),
        });
      });
      dropped = drop.length;
    }
  }
  const res = await recomputeProjectApprovals(prisma, pid, { actor });
  return { dropped, ...res };
}

/** Birden cok projeyi (rol izni degisti / kullanici pasiflesti) tek cagrida uzlastirir. */
export async function reconcileApprovalPoolAll(prisma, pids, opts = {}) {
  const out = {};
  for (const pid of pids) out[pid] = await reconcileApprovalPool(prisma, pid, opts);
  return out;
}

/** Kullanici/rol degisikliginden etkilenen projeler: uyesi oldugu projeler + onaya davetli oldugu projeler. */
export async function projectsOfUser(prisma, userId) {
  const [m, a] = await Promise.all([
    prisma.projectMember.findMany({ where: { userId }, select: { projectId: true } }),
    prisma.approval.findMany({ where: { voterId: userId }, select: { projectId: true }, distinct: ['projectId'] }),
  ]);
  return [...new Set([...m.map((x) => x.projectId), ...a.map((x) => x.projectId)])];
}

/** Bir rolun izni degisti: o rolu (sistem ya da PROJE rolu olarak) tasiyanlarin etkilendigi tum projeler. */
export async function projectsOfRole(prisma, roleKey) {
  const users = await prisma.user.findMany({ where: { roleKey }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const [m, a, pm] = await Promise.all([
    ids.length
      ? prisma.projectMember.findMany({
          where: { userId: { in: ids } },
          select: { projectId: true },
          distinct: ['projectId'],
        })
      : [],
    ids.length
      ? prisma.approval.findMany({
          where: { voterId: { in: ids } },
          select: { projectId: true },
          distinct: ['projectId'],
        })
      : [],
    prisma.projectMember.findMany({ where: { roleKey }, select: { projectId: true }, distinct: ['projectId'] }),
  ]);
  return [...new Set([...m, ...a, ...pm].map((x) => x.projectId))];
}
