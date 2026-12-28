// ============================================================================
//  proposals.js — Faz 2 (IP-2.4): degisiklik onerisi (kirmizi cizgi).
//
//  Yollar (/api/projects/:pid altinda):
//    GET  /proposals?entityType=&entityId=&status=&mine=1&campaignId=&limit=&cursor=
//    POST /proposals                      { entityType, entityId, field, proposedValue, rationale?, baseVersion? }
//    GET  /proposals/:id
//    POST /proposals/:id/accept           { expectedVersion?, rationale? }
//    POST /proposals/:id/partial          { appliedValue, reason }
//    POST /proposals/:id/reject           { reason }
//    POST /proposals/:id/withdraw         { reason? }
//
//  Kurallar:
//   - Olusturma: ogeyi okuyabilen herkes (oge gorunur + `read`). Onerilen deger
//     guncel degerle ayniysa 400 NO_CHANGE. baseVersion verilirse guncel surumle
//     eslesmeli (409 VERSION_CONFLICT).
//   - Kabul / kismi kabul ogenin NORMAL guncelleme yolundan gecer (itemUpdaters):
//     ayni dogrulama, onay kilidi (403 ITEM_APPROVAL_LOCKED), duzenleme kilidi
//     (423 ITEM_LOCKED), surum +1, gecmis satiri (changeProposalId), oy
//     sifirlama (APPROVAL_RESET), yukari/asagi supheli; hepsi ve oneri durumu +
//     denetim satiri TEK transaction'da. Yazma izni gerekir (bileseninde write /
//     belge dugumunde manage_documents). Projede dort goz acikken oneri sahibi
//     kendi onerisini kabul edemez (403 FOUR_EYES).
//   - Bayatlik: hedef ALANIN guncel degeri baseValue'dan farkliysa oneri
//     'superseded' olur (baska yoldan degisti) — guncelleme yollari bunu aninda
//     yapar; kabul aninda farkedilirse 409 PROPOSAL_STALE (ve superseded).
//   - Ret gerekce ister (400 REASON_REQUIRED).
// ============================================================================
import express from 'express';
import { bindPublished, checkProposalApplication } from './whatIfPublication.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  reasonOf,
  authorNameOf,
  assertUuid,
  isProjectLead,
} from './chainCommon.js';
import {
  ITEM_TYPES,
  loadItem,
  assertItemReadable,
  assertItemWritable,
  FIELD_DEFS,
  fieldDef,
  fieldValue,
  normalizeProposedValue,
  updateBodyFor,
  itemOwners,
  loadReadableItems,
  nextSeq,
  pageArgs,
  keysetDesc,
  encodeCursor,
} from './reviewCommon.js';
import { wordDiff } from './wordDiff.js';
import { withProposalTableDiff } from './richDiff.js';
import { cleanRichText } from './sanitize.js';
import { tadHtml, tadMarks, tadVisibleText } from './tadRich.js';
import { richContentForm } from './richText.js';
import { itemUpdater } from './itemUpdaters.js';
import { assertProposalTarget, assertQdmsItemEdit } from './qdmsGuard.js';
import { notify, watchersOf } from './notifications.js';
import { getApprovalPolicy } from './approvals.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import { fieldTr } from './trLabels.js';

export const PROPOSAL_STATUSES = ['open', 'accepted', 'partially_accepted', 'rejected', 'withdrawn', 'superseded'];
export const proposalCode = (p) => `ONR-${p.seq}`;

// Bulgu senkronu (reviews.js kaydeder): oneri karara baglaninca bagli bulgu da.
let findingSync = null;
export function setFindingSync(fn) {
  findingSync = fn;
}

/** Gerekce: input.reason verilmisse o (bulgu karari), yoksa istek govdesindeki `reason`. */
function reasonFrom(req, input, label) {
  if (input.reason === undefined) return reasonOf(req, label);
  const t = normalizeReason(input.reason);
  if (!isMeaningfulReason(t)) throw bad(`${label} zorunludur (en az 3 harf/rakam).`, 400, 'REASON_REQUIRED');
  return t.slice(0, 500);
}

// Tables, links and pictures without their text and look.
const STRUCTURE_TAG = /<\/?(?:table|thead|tbody|tfoot|tr|t[dh]|caption|a|img)\b[^>]*>/gi;
const structureOf = (value) => (richContentForm(tadHtml(value) ?? '').match(STRUCTURE_TAG) ?? []).join('');

function diffOf(item, field, a, b) {
  const { kind } = fieldDef(item, field);
  if (kind === 'html') return withProposalTableDiff(wordDiff(a, b), a, b);
  let sides = [a, b];
  if (kind === 'json') {
    // Other attributes are shown as before and after values.
    sides = sides.map((v) => JSON.parse(v) ?? '');
    if (item.entityType !== 'testcase' || !sides.some((v) => tadHtml(v) !== null)) return null;
    if (sides.some((v) => typeof v !== 'string')) return null;
  } else if (kind !== 'text') return null;
  const marks = tadMarks();
  const [before, after] = sides.map((v) => tadVisibleText(v, marks));
  const sameText = a !== b && before === after;
  const structureChanged = sameText && structureOf(sides[0]) !== structureOf(sides[1]);
  return {
    ...wordDiff(before, after, { html: false }),
    formattingOnly: sameText && !structureChanged,
    structureChanged,
  };
}

/** Oneri gorunumu. item verilirse guncel deger + bayatlik eklenir. */
export function proposalView(p, item = null) {
  let current = null;
  let stale = false;
  if (item) {
    try {
      current = fieldValue(item, p.field);
      stale = p.status === 'open' && current !== p.baseValue;
    } catch {
      current = null;
    }
  }
  const storedDiff = Array.isArray(p.diff?.ops) ? p.diff : null;
  // Older proposals already contain the original text ops but lack table metadata.
  const diff =
    FIELD_DEFS[p.entityType]?.[p.field]?.kind === 'html'
      ? withProposalTableDiff(storedDiff, p.baseValue, p.proposedValue)
      : storedDiff;
  return {
    id: p.id,
    code: proposalCode(p),
    seq: p.seq,
    entityType: p.entityType,
    entityId: p.entityId,
    itemCode: item?.code ?? null,
    field: p.field,
    baseVersion: p.baseVersion,
    baseValue: p.baseValue,
    proposedValue: p.proposedValue,
    appliedValue: p.appliedValue,
    rationale: p.rationale,
    status: p.status,
    diff,
    appliedDiff: p.appliedValue != null && item ? diffOf(item, p.field, p.baseValue, p.appliedValue) : null,
    proposer: { id: p.proposerId, name: p.proposerName },
    decidedBy: p.decidedBy ? { id: p.decidedBy, name: p.decidedByName } : null,
    decidedAt: p.decidedAt,
    decisionReason: p.decisionReason,
    appliedVersion: p.appliedVersion,
    campaignId: p.campaignId,
    findingId: p.findingId,
    currentVersion: item?.version ?? null,
    currentValue: current,
    stale,
    clearanceLevel: p.clearanceLevel,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

/**
 * Oneri olusturur (cagiranin transaction'inda). Bulgu olusturma da bunu kullanir.
 * @returns {Promise<object>} ChangeProposal satiri
 */
export async function createProposalTx(tx, req, pid, item, input, { publicationId } = {}) {
  await assertProposalTarget(tx, pid, item, req.auth?.userId);
  const field = input.field;
  fieldDef(item, field);
  const proposedValue = normalizeProposedValue(item, field, input.proposedValue, cleanRichText);
  const baseValue = fieldValue(item, field);
  if (proposedValue === baseValue) throw bad('Önerilen değer güncel değerle aynı.', 400, 'NO_CHANGE');
  if (input.baseVersion !== undefined && input.baseVersion !== null) {
    if (!Number.isInteger(input.baseVersion)) throw bad('baseVersion tam sayı olmalıdır.', 400, 'INVALID_FIELD');
    if (item.version != null && input.baseVersion !== item.version)
      throw Object.assign(bad('Öğe öneri hazırlanırken değişti.', 409, 'VERSION_CONFLICT'), {
        currentVersion: item.version,
      });
  }
  const rationale = typeof input.rationale === 'string' ? input.rationale.trim().slice(0, 5000) : '';
  const actor = actorOf(req);
  const actorName = await authorNameOf(req, tx);
  const seq = await nextSeq(tx, pid, 'review:proposal');
  const diff = diffOf(item, field, baseValue, proposedValue);
  const p = await tx.changeProposal.create({
    data: {
      projectId: pid,
      seq,
      entityType: item.entityType,
      entityId: item.entityId,
      field,
      baseVersion: item.version ?? 0,
      baseValue,
      proposedValue,
      rationale,
      diff: diff || [],
      proposerId: actor,
      proposerName: actorName,
      campaignId: input.campaignId ?? null,
      findingId: input.findingId ?? null,
      clearanceLevel: item.clearanceLevel ?? 1,
    },
  });
  if (publicationId) await bindPublished(tx, pid, publicationId, 'proposalId', p.id);
  await audit(tx, pid, {
    action: 'PROPOSAL_CREATE',
    entityType: 'change-proposal',
    entityId: p.id,
    textId: item.code,
    actor,
    field,
    oldValue: baseValue.slice(0, 2000),
    newValue: proposedValue.slice(0, 2000),
    message: `Değişiklik önerisi ${proposalCode(p)} (${item.code}, ${field}) — ${actorName}.`,
  });
  const owners = await itemOwners(tx, pid, item);
  await notify(tx, {
    projectId: pid,
    type: 'proposal_created',
    recipients: owners,
    actorId: actor,
    actorName,
    item,
    title: `${item.code} için değişiklik önerisi (${fieldTr(field)})`,
    body: item.title,
    mailLine: `${item.code} için ${proposalCode(p)} değişiklik önerisi (${actorName}).`,
    target: {
      page: 'proposal',
      projectId: pid,
      entityType: item.entityType,
      entityId: item.entityId,
      proposalId: p.id,
    },
    groupKey: publicationId ? `proposal-publication:${p.id}` : `proposal:${item.entityType}:${item.entityId}`,
    publicationId,
  });
  return p;
}

/** Oge satiri (cop kutusundakiler dahil, gizlilik suzgecsiz) hala var mi ve canli mi? */
async function liveTarget(db, p) {
  const table =
    p.entityType === 'requirement' ? '"Requirement"' : p.entityType === 'testcase' ? '"TestCase"' : '"DocumentNode"';
  const deleted = p.entityType === 'documentNode' ? 'NULL' : '"deletedAt"';
  const rows = await db.$queryRawUnsafe(
    `SELECT ${deleted} AS "deletedAt" FROM ${table} WHERE id = $1 AND "projectId" = $2`,
    p.entityId,
    p.projectId,
  );
  return rows.length > 0 && !rows[0].deletedAt;
}

async function lockItemRow(tx, entityType, id) {
  if (entityType === 'requirement') await tx.$queryRaw`SELECT id FROM "Requirement" WHERE id = ${id} FOR UPDATE`;
  else if (entityType === 'testcase') await tx.$queryRaw`SELECT id FROM "TestCase" WHERE id = ${id} FOR UPDATE`;
  else await tx.$queryRaw`SELECT id FROM "DocumentNode" WHERE id = ${id} FOR UPDATE`;
}

async function supersedeTx(tx, pid, p, item, actor, actorName) {
  await tx.changeProposal.update({
    where: { id: p.id },
    data: { status: 'superseded', decidedAt: new Date(), decisionReason: 'Hedef alan başka bir yoldan değişti.' },
  });
  await audit(tx, pid, {
    action: 'PROPOSAL_SUPERSEDED',
    entityType: 'change-proposal',
    entityId: p.id,
    textId: item.code,
    actor,
    field: p.field,
    message: `Öneri ${proposalCode(p)} geçersizleşti: ${item.code} "${p.field}" alanı başka bir yoldan değişti.`,
  });
  await notify(tx, {
    projectId: pid,
    type: 'proposal_superseded',
    recipients: [p.proposerId],
    actorId: actor,
    actorName,
    item,
    title: `${proposalCode(p)} geçersizleşti (${item.code})`,
    body: `"${fieldTr(p.field)}" alanı başka bir yoldan değişti.`,
    mailLine: `${proposalCode(p)} önerisi geçersizleşti: ${item.code} değişti.`,
    target: { page: 'proposal', projectId: pid, entityType: p.entityType, entityId: p.entityId, proposalId: p.id },
  });
}

/**
 * Ogenin acik onerilerinden hedef alani baseValue'dan farklilasanlari
 * 'superseded' yapar (cagiranin transaction'inda). excludeId: su an kabul
 * edilen oneri.
 */
export async function supersedeStaleProposalsTx(tx, req, pid, item, { excludeId = null } = {}) {
  const open = await tx.changeProposal.findMany({
    where: {
      projectId: pid,
      entityType: item.entityType,
      entityId: item.entityId,
      status: 'open',
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
  if (!open.length) return 0;
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  let n = 0;
  for (const p of open) {
    let current;
    try {
      current = fieldValue(item, p.field);
    } catch {
      continue;
    }
    if (current === p.baseValue) continue;
    await supersedeTx(tx, pid, p, item, actor, actorName);
    n += 1;
  }
  return n;
}

/**
 * Normal guncelleme yollarinin (server.js / specDocuments.js) icerik
 * degisikligi sonrasi kancasi: acik onerilerin bayatligi + izleyen bildirimi.
 */
export async function afterItemChangeTx(tx, req, pid, entityType, row, { contentChanged, fields, opts } = {}) {
  const item = await loadItem(tx, pid, entityType, row.id);
  await supersedeStaleProposalsTx(tx, req, pid, item, { excludeId: opts?.proposalId ?? null });
  if (!contentChanged) return;
  const watchers = await watchersOf(tx, pid, item);
  if (!watchers.length) return;
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  await notify(tx, {
    projectId: pid,
    type: 'watched_item_changed',
    recipients: watchers,
    actorId: actor,
    actorName,
    item,
    title: `${item.code} değişti`,
    body: (fields || []).map(fieldTr).join(', '),
    mailLine: `İzlediğiniz ${item.code} değişti (${actorName}).`,
    target: {
      page: entityType === 'documentNode' ? 'document' : 'item',
      projectId: pid,
      entityType,
      entityId: row.id,
      ...(item.documentId
        ? { documentId: item.documentId, nodeId: entityType === 'documentNode' ? row.id : undefined }
        : {}),
    },
    groupKey: `changed:${entityType}:${row.id}`,
  });
}

/**
 * Oneriyi karara baglar.
 * decision: 'accept' | 'partial' | 'reject' | 'withdraw'
 * opts.tx verilirse cagiranin transaction'inda (bulgu karari); post() cagirana birakilir.
 * @returns {Promise<{ proposal: object, post: () => Promise<void> }>}
 */
export async function decideProposal(req, pid, proposalId, decision, input = {}, opts = {}) {
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  const p0 = await prisma.changeProposal.findFirst({ where: { id: proposalId, projectId: pid } });
  if (!p0) throw bad('Öneri bulunamadı.', 404, 'PROPOSAL_NOT_FOUND');
  if (p0.status !== 'open')
    throw bad(`Öneri karara bağlanmış (${p0.status}).`, 409, 'PROPOSAL_NOT_OPEN', { status: p0.status });
  // Tur 2 (B2-8): hedef oge cop kutusunda / kalici silinmisse oneri sonsuza dek 'open' kalmasin:
  // sahibi geri cekebilir, Proje Yurutucusu reddedebilir (kabul icin oge gerekir).
  const closable = decision === 'withdraw' || decision === 'reject';
  const loadOrGone = async (db) => {
    try {
      return await loadItem(db, pid, p0.entityType, p0.entityId);
    } catch (e) {
      if (closable && e?.status === 404 && !(await liveTarget(db, p0))) return null;
      throw e;
    }
  };
  const item0 = await loadOrGone(prisma);
  if (item0) await assertItemReadable(req, item0);
  else if (decision === 'reject' && !isProjectLead(req))
    throw bad('Hedefi silinmiş öneriyi yalnız Proje Yürütücüsü reddedebilir.', 403, 'PERMISSION_DENIED');
  let appliedValue = null;
  let reason = null;
  if (decision === 'withdraw') {
    if (p0.proposerId !== actor) throw bad('Öneriyi yalnız sahibi geri çekebilir.', 403, 'PERMISSION_DENIED');
    reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) || null : null;
  } else if (!item0) {
    reason = reasonFrom(req, input, 'Ret gerekçesi');
  } else {
    await assertItemWritable(req, item0);
    if (decision === 'reject') reason = reasonFrom(req, input, 'Ret gerekçesi');
    if (decision === 'partial') {
      reason = reasonFrom(req, input, 'Kısmi kabul gerekçesi');
      if (input.appliedValue === undefined) throw bad('Uygulanan metin (appliedValue) gerekli.', 400, 'INVALID_FIELD');
      appliedValue = normalizeProposedValue(item0, p0.field, input.appliedValue, cleanRichText);
    }
    if (decision === 'accept' && typeof input.rationale === 'string')
      reason = input.rationale.trim().slice(0, 500) || null;
    if (decision === 'accept' || decision === 'partial') {
      const policy = await getApprovalPolicy(prisma, pid);
      if (policy.requireFourEyes && p0.proposerId === actor)
        throw bad('Dört göz ilkesi gereği öneri sahibi kendi önerisini kabul edemez.', 403, 'FOUR_EYES');
      if (item0.row.locked)
        throw bad('Öğe onaylandı ve kilitli. Önce Proje Yürütücüsü kilidi açmalıdır.', 403, 'ITEM_APPROVAL_LOCKED');
    }
  }
  const label = proposalCode(p0);
  let updaterResult = null;
  let staleHit = false;
  const run = async (tx) => {
    await lockItemRow(tx, p0.entityType, p0.entityId);
    const p = await tx.changeProposal.findFirst({ where: { id: p0.id } });
    if (!p || p.status !== 'open')
      throw bad(`Öneri karara bağlanmış (${p?.status}).`, 409, 'PROPOSAL_NOT_OPEN', { status: p?.status });
    const item = item0 ? await loadItem(tx, pid, p.entityType, p.entityId) : null;
    const itemCode = item?.code ?? null;
    if (decision === 'accept' || decision === 'partial') {
      await assertQdmsItemEdit(tx, pid, p.entityType, p.entityId, req);
      if (fieldValue(item, p.field) !== p.baseValue) {
        staleHit = true;
        await supersedeTx(tx, pid, p, item, actor, actorName);
        return null;
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== item.version)
        throw Object.assign(bad('Öğe değişti.', 409, 'VERSION_CONFLICT'), { currentVersion: item.version });
      const richPartial =
        decision === 'partial' && ['description', 'body'].includes(p.field) ? appliedValue : undefined;
      const protectedProvenance = await checkProposalApplication(
        tx,
        pid,
        p.id,
        actor,
        item.clearanceLevel,
        richPartial,
      );
      const stored = decision === 'partial' ? appliedValue : p.proposedValue;
      // Faz 3: oneri bir degisiklik talebinin hedefine bagliysa (ya da kabul
      // istegi changeRequestId veriyorsa) uygulama o talebe baglanir.
      const { changeRequestForProposal } = await import('./changeRequests.js');
      const changeRequestId = input.changeRequestId ?? (await changeRequestForProposal(tx, pid, p.id));
      // Asama 6: changeNoteRequired politikasinda onerinin gerekcesi not sayilir
      // (proposalId ile; changeNotePolicy.assertChangeNoteTx). Govdeye not eklenmez.
      updaterResult = await itemUpdater(p.entityType)(req, pid, p.entityId, updateBodyFor(item, p.field, stored), {
        tx,
        proposalId: p.id,
        ...(protectedProvenance ? { protectedProvenance: true } : { proposalLabel: `öneri ${label}` }),
        ...(changeRequestId ? { changeRequestId } : {}),
        ...(input.extendScope === true ? { extendScope: true } : {}),
      });
    }
    const status =
      decision === 'accept'
        ? 'accepted'
        : decision === 'partial'
          ? 'partially_accepted'
          : decision === 'reject'
            ? 'rejected'
            : 'withdrawn';
    const updated = await tx.changeProposal.update({
      where: { id: p.id },
      data: {
        status,
        decidedBy: actor,
        decidedByName: actorName,
        decidedAt: new Date(),
        decisionReason: reason,
        ...(decision === 'partial' ? { appliedValue } : {}),
        ...(updaterResult ? { appliedVersion: updaterResult.row.version } : {}),
      },
    });
    await audit(tx, pid, {
      action: {
        accepted: 'PROPOSAL_ACCEPT',
        partially_accepted: 'PROPOSAL_PARTIAL',
        rejected: 'PROPOSAL_REJECT',
        withdrawn: 'PROPOSAL_WITHDRAW',
      }[status],
      entityType: 'change-proposal',
      entityId: p.id,
      textId: itemCode,
      actor,
      field: p.field,
      reason: decision === 'reject' || decision === 'partial' ? reason : null,
      ...(decision === 'partial' ? { newValue: appliedValue.slice(0, 2000) } : {}),
      message: `Öneri ${label} ${status} (${itemCode ?? 'silinmiş öğe'}, ${p.field})${updaterResult ? `, öğe sürümü ${updaterResult.row.version}` : ''} — ${actorName}.`,
    });
    if (decision !== 'withdraw' && item) {
      const type = status === 'rejected' ? 'proposal_rejected' : 'proposal_accepted';
      await notify(tx, {
        projectId: pid,
        type,
        recipients: [p.proposerId],
        actorId: actor,
        actorName,
        item,
        title: `${label} ${status === 'rejected' ? 'reddedildi' : status === 'partially_accepted' ? 'kısmen kabul edildi' : 'kabul edildi'} (${item.code})`,
        body: reason || '',
        mailLine: `${label} önerisi ${status === 'rejected' ? 'reddedildi' : 'kabul edildi'} (${item.code}, ${actorName}).`,
        target: { page: 'proposal', projectId: pid, entityType: p.entityType, entityId: p.entityId, proposalId: p.id },
      });
    }
    if (p.findingId && findingSync && !opts.fromFinding)
      await findingSync(tx, req, pid, p.findingId, { status, reason, actor, actorName });
    return updated;
  };
  let proposal;
  if (opts.tx) proposal = await run(opts.tx);
  else proposal = await projectTx(pid, run);
  if (staleHit) throw bad('Öneri güncel değil. Hedef alan öneri açıldıktan sonra değişti.', 409, 'PROPOSAL_STALE');
  const post = async () => {
    if (updaterResult) await updaterResult.post();
  };
  if (!opts.tx) await post();
  return { proposal, post, applied: Boolean(updaterResult), itemVersion: updaterResult?.row.version ?? null };
}

// ---------------------------------------------------------------------------
//  Yollar
// ---------------------------------------------------------------------------
export function proposalRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/proposals',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const q = req.query || {};
      const { limit, cursor } = pageArgs(q, { def: 50, max: 200 });
      const where = { projectId: pid };
      if (q.entityType || q.entityId) {
        if (!ITEM_TYPES.includes(q.entityType) || typeof q.entityId !== 'string')
          throw bad('entityType ve entityId birlikte verilmelidir.', 400, 'INVALID_FIELD');
        const item = await loadItem(prisma, pid, q.entityType, q.entityId);
        await assertItemReadable(req, item);
        where.entityType = q.entityType;
        where.entityId = q.entityId;
      }
      if (typeof q.status === 'string' && q.status) {
        const list = q.status.split(',').filter((s) => PROPOSAL_STATUSES.includes(s));
        if (list.length) where.status = { in: list };
      }
      if (q.mine === '1') where.proposerId = actorOf(req);
      if (typeof q.campaignId === 'string') where.campaignId = q.campaignId;
      const kw = keysetDesc(cursor);
      const rows = await prisma.changeProposal.findMany({
        where: kw ? { ...where, AND: kw } : where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const more = rows.length > limit;
      if (more) rows.length = limit;
      // Ogeler tek tek degil, tip basina tek sorguda (gorunurluk + okuma izni).
      const items = await loadReadableItems(req, pid, rows);
      const data = rows
        .filter((p) => items.has(`${p.entityType}:${p.entityId}`))
        .map((p) => proposalView(p, items.get(`${p.entityType}:${p.entityId}`)));
      res.json({
        data,
        nextCursor: more ? encodeCursor(rows[rows.length - 1].createdAt, rows[rows.length - 1].id) : null,
      });
    }),
  );

  r.post(
    '/proposals',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      if (!ITEM_TYPES.includes(b.entityType))
        throw bad(`entityType ${ITEM_TYPES.join(' | ')} olmalıdır.`, 400, 'INVALID_ENTITY_TYPE');
      const item0 = await loadItem(prisma, pid, b.entityType, b.entityId);
      await assertItemReadable(req, item0);
      const p = await projectTx(pid, async (tx) => {
        const item = await loadItem(tx, pid, b.entityType, b.entityId);
        return createProposalTx(tx, req, pid, item, b);
      });
      res.status(201).json(proposalView(p, await loadItem(prisma, pid, p.entityType, p.entityId)));
    }),
  );

  r.get(
    '/proposals/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const p = await prisma.changeProposal.findFirst({ where: { id: String(req.params.id), projectId: pid } });
      if (!p) throw bad('Öneri bulunamadı.', 404, 'PROPOSAL_NOT_FOUND');
      const item = await loadItem(prisma, pid, p.entityType, p.entityId);
      await assertItemReadable(req, item);
      res.json(proposalView(p, item));
    }),
  );

  const decide = (decision) =>
    wrap(async (req, res) => {
      const pid = req.params.pid;
      assertUuid(req.params.id, 'proposalId');
      const out = await decideProposal(req, pid, req.params.id, decision, req.body || {});
      const item = await loadItem(prisma, pid, out.proposal.entityType, out.proposal.entityId).catch(() => null);
      res.json({ ...proposalView(out.proposal, item), applied: out.applied, itemVersion: out.itemVersion });
    });
  r.post('/proposals/:id/accept', decide('accept'));
  r.post('/proposals/:id/partial', decide('partial'));
  r.post('/proposals/:id/reject', decide('reject'));
  r.post('/proposals/:id/withdraw', decide('withdraw'));
  return r;
}
