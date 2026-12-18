// ============================================================================
//  approvalFlow.js — sade onay akisi (denetim/yol-haritasi/27).
//
//    POST /api/projects/:pid/approvals/request
//         { entityType: 'requirement'|'testcase', entityId, note?, reason?, password? }
//         Belgede OLMAYAN kaydi onaya gonderir: gerekiyorsa yasam dongusunun
//         gozden gecirme durumuna giden gecisi uygular, onay havuzuna bildirim
//         gonderir. Yetki gecisle aynidir (okuma + yazma, rol, kosul, kilit, imza).
//         Belgedeki kayit belgeden gonderilir (documentApproval.js): onaylayanlar
//         belge duzeyinde belirlenir (409 APPROVAL_VIA_DOCUMENT).
//
//  Ayrica is kutusunun iki bolumunu hesaplar (inbox.js): "onayimi bekleyenler"
//  ve "bana geri donenler"; "Duzenleme iste" / "Reddet" oyunda gonderene ve
//  yazarlara bildirim yazar.
//
//  Onay kurali approvals.js / approverLists.js / cascade.js icindedir.
// ============================================================================
import express from 'express';
import { prisma, bad, wrap, projectTx, actorOf, audit, authorNameOf, optString } from './chainCommon.js';
import { DECISION, getApprovalPolicy, entityAuthorIdsBulk, summarizeApprovals } from './approvals.js';
import { getRequiredVoters } from './cascade.js';
import {
  itemKey,
  documentPlacements,
  documentPlacementOf,
  approverSelection,
  approverSelectionOf,
} from './approverLists.js';
import { notify } from './notifications.js';
import { getModel, componentKeyOf } from './dataModel.js';
import { withAccessScope } from './access.js';
import { loadItem, loadItemsBulk, assertItemReadable, assertItemWritable, shortText } from './reviewCommon.js';
import { canApproveComponent } from './projectRoles.js';
import { permits } from './permissions.js';
import { loadWorkflowModel, effectiveState, transitionsFrom, stateOf } from './workflow.js';
import { performTransition } from './workflowRoutes.js';
import { parseDueAt, setDeadlineTx, deadlinesFor, dueView, dueText } from './approvalDeadlines.js';

export const APPROVAL_ITEM_TYPES = ['requirement', 'testcase'];
export const APPROVAL_NOTE_MAX = 1000;
const EXCERPT_MAX = 280;

const modelOf = (db, entityType) => (entityType === 'requirement' ? db.requirement : db.testCase);
export const isReviewState = (state) => state?.category === 'review';
const itemTarget = (projectId, entityType, entityId) => ({ page: 'item', projectId, entityType, entityId });

/**
 * Kayit basina "kim, ne zaman onaya gonderdi": onaya gonderme denetimi ile elle
 * yapilan gozden gecirme gecislerinin en yenisi.
 * @returns {Promise<Map<string, { userId: string, at: Date }>>} entityId -> son gonderen
 */
async function requestersOf(db, pid, wfm, items) {
  const out = new Map();
  if (!items.length) return out;
  const typeOf = new Map(items.map((x) => [x.entityId, x.type]));
  const ids = [...typeOf.keys()];
  const [moves, requests] = await Promise.all([
    db.workflowTransition.findMany({
      where: { projectId: pid, entityId: { in: ids }, automatic: false, actorId: { not: null } },
      select: { entityId: true, toState: true, actorId: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    db.auditLog.findMany({
      where: { projectId: pid, entityId: { in: ids }, action: 'APPROVAL_REQUEST', actor: { not: null } },
      select: { entityId: true, actor: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const put = (entityId, userId, at) => {
    const prev = out.get(entityId);
    if (!prev || prev.at <= at) out.set(entityId, { userId, at });
  };
  for (const m of moves) {
    if (isReviewState(stateOf(wfm.workflowFor(typeOf.get(m.entityId)), m.toState)))
      put(m.entityId, m.actorId, m.createdAt);
  }
  for (const r of requests) put(r.entityId, r.actor, r.createdAt);
  return out;
}

async function userNames(db, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

/**
 * "Duzenleme iste" / "Reddet" oyundan sonra (oyun transaction'inda) kaydi gonderene
 * ve yazarlarina bildirim. Oyu veren bildirim almaz (notify actorId'yi dusurur).
 */
export async function notifyReturnedTx(tx, pid, { entityType, entity, component, voter, decision, comment }) {
  const wfm = await loadWorkflowModel(tx, pid);
  // Alicilar bir sistem kuralidir: oy verenin gizlilik duzeyi gonderen / yazar kayitlarini
  // saklamamali. Icerik suzgeci notify() icinde alici basina uygulanir.
  const [requesters, authorMap] = await withAccessScope(5, () =>
    Promise.all([
      requestersOf(tx, pid, wfm, [{ entityId: entity.id, type: entity.type }]),
      entityAuthorIdsBulk(tx, pid, entityType, [entity.id]),
    ]),
  );
  const authors = authorMap.get(entity.id) ?? new Set();
  const recipients = [...new Set([requesters.get(entity.id)?.userId, ...authors].filter(Boolean))];
  const what = decision === DECISION.CHANGES ? 'düzenleme istedi' : 'reddetti';
  const title = `${entity.text_id}: ${voter.name} ${what}`;
  await notify(tx, {
    projectId: pid,
    type: 'approval_returned',
    recipients,
    actorId: voter.id,
    actorName: voter.name,
    item: {
      entityType,
      entityId: entity.id,
      code: entity.text_id,
      clearanceLevel: entity.clearanceLevel ?? 1,
      component,
    },
    title,
    body: comment ? shortText(comment, 200) : shortText(entity.title || entity.description, 200),
    mailLine: `${title}.`,
    target: itemTarget(pid, entityType, entity.id),
  });
}

/**
 * Dongu 2 (K2-2/5/8): onaya GONDERILMIS bir belgenin son acik maddesi (oylama / otomasyonla) onaylaninca
 * belgeye `approvalCompletedAt` yazilir (cagiranin transaction'inda; anlati kilidi bu saklanan bilgidir).
 * Bildirim tavanindan bagimsiz, butun gecisler icin calisir; zaten isaretli belge degismez.
 * @param {Array<{entityType:string, entityId:string}>} items yeni 'Approved' gecisleri
 * @returns {Promise<string[]>} isaretlenen belge kimlikleri
 */
export async function markCompletedDocumentsTx(tx, pid, items) {
  const set = new Set();
  for (const x of items || []) if (APPROVAL_ITEM_TYPES.includes(x?.entityType) && x.entityId) set.add(x.entityId);
  const ids = [...set];
  if (!ids.length) return [];
  return withAccessScope(5, async () => {
    const placements = await tx.documentNode.findMany({
      where: { projectId: pid, OR: [{ requirementId: { in: ids } }, { testCaseId: { in: ids } }] },
      select: { documentId: true },
    });
    const docIds = [...new Set(placements.map((p) => p.documentId))];
    if (!docIds.length) return [];
    const docs = await tx.document.findMany({
      where: { projectId: pid, id: { in: docIds }, approvalSentAt: { not: null }, approvalCompletedAt: null },
      select: { id: true, projectId: true },
    });
    const { completedDocument } = await import('./approvalDeadlines.js');
    const out = [];
    for (const doc of docs) {
      if (!(await completedDocument(tx, doc))) continue;
      // Ham SQL: belgenin updatedAt'i (surum / revizyon turetmesi) degismez.
      await tx.$executeRaw`UPDATE "Document" SET "approvalCompletedAt" = now()
        WHERE id = ${doc.id} AND "approvalCompletedAt" IS NULL`;
      out.push(doc.id);
    }
    return out;
  });
}

/** Tek olayda "onaylandi" bildirimi yazilan en cok madde (toplu yeniden hesap). */
export const COMPLETED_NOTIFY_MAX = 500;

/**
 * L18: kayit(lar) oy birligiyle YENI onaylandiginda (cagiranin transaction'inda; yalniz gercek
 * 'Approved' gecisleri verilir: workflowAutomation.applyConsensusAutomationsTx). Madde basina
 * yazarlara ve gonderene; onaya gonderilmis bir belgedeki madde icin gonderen yerine belge duzeyinde
 * TEK bildirim gider (son madde onaylaninca gonderen + belge sahibi). Alicilar sistem kuralidir;
 * icerik suzgeci ve tercihler notify() icinde alici basinadir.
 * @param {Array<{entityType:string, entityId:string}>} items
 */
export async function notifyApprovalCompletedTx(tx, pid, items) {
  const refs = [];
  const seen = new Set();
  for (const x of items || []) {
    const key = `${x?.entityType}:${x?.entityId}`;
    if (!APPROVAL_ITEM_TYPES.includes(x?.entityType) || !x.entityId || seen.has(key)) continue;
    seen.add(key);
    refs.push({ entityType: x.entityType, entityId: x.entityId });
  }
  if (!refs.length) return;
  if (refs.length > COMPLETED_NOTIFY_MAX) {
    const { logger } = await import('./logger.js');
    logger.warn('approval_completed.capped', { projectId: pid, total: refs.length, max: COMPLETED_NOTIFY_MAX });
  }
  const capped = refs.slice(0, COMPLETED_NOTIFY_MAX);
  await withAccessScope(5, async () => {
    const loaded = await loadItemsBulk(tx, pid, capped);
    const list = capped.map((r) => loaded.get(`${r.entityType}:${r.entityId}`)).filter(Boolean);
    if (!list.length) return;
    const ids = list.map((x) => x.entityId);
    const placements = await tx.documentNode.findMany({
      where: { projectId: pid, OR: [{ requirementId: { in: ids } }, { testCaseId: { in: ids } }] },
      select: { documentId: true, requirementId: true, testCaseId: true },
    });
    const docIds = [...new Set(placements.map((p) => p.documentId))];
    const sentDocs = docIds.length
      ? await tx.document.findMany({
          where: { projectId: pid, id: { in: docIds }, approvalSentAt: { not: null } },
          select: {
            id: true,
            code: true,
            title: true,
            clearanceLevel: true,
            approvalSentById: true,
            ownerId: true,
            projectId: true,
          },
        })
      : [];
    const sentIds = new Set(sentDocs.map((d) => d.id));
    const inSentDoc = new Set(
      placements.filter((p) => sentIds.has(p.documentId)).map((p) => p.requirementId || p.testCaseId),
    );
    const wfm = await loadWorkflowModel(tx, pid);
    const requesters = await requestersOf(
      tx,
      pid,
      wfm,
      list.filter((x) => !inSentDoc.has(x.entityId)).map((x) => ({ entityId: x.entityId, type: x.row.type })),
    );
    const authorsOf = new Map();
    for (const entityType of APPROVAL_ITEM_TYPES) {
      const typed = list.filter((x) => x.entityType === entityType).map((x) => x.entityId);
      if (typed.length)
        for (const [id, set] of await entityAuthorIdsBulk(tx, pid, entityType, typed)) authorsOf.set(id, set);
    }
    for (const it of list) {
      const recipients = [
        ...new Set([requesters.get(it.entityId)?.userId, ...(authorsOf.get(it.entityId) ?? [])].filter(Boolean)),
      ];
      if (!recipients.length) continue;
      const title = `${it.code} onaylandı`;
      await notify(tx, {
        projectId: pid,
        type: 'approval_completed',
        recipients,
        actorId: null,
        actorName: null,
        item: {
          entityType: it.entityType,
          entityId: it.entityId,
          code: it.code,
          clearanceLevel: it.clearanceLevel ?? 1,
          component: it.component,
        },
        title,
        body: shortText(it.row.title || it.row.description, 200),
        mailLine: `${title}.`,
        target: itemTarget(pid, it.entityType, it.entityId),
        groupKey: `approval-completed:${it.entityType}:${it.entityId}`,
      });
    }
    if (!sentDocs.length) return;
    const { completedDocument } = await import('./approvalDeadlines.js');
    for (const doc of sentDocs) {
      if (!(await completedDocument(tx, doc))) continue;
      const recipients = [doc.approvalSentById, doc.ownerId].filter(Boolean);
      if (!recipients.length) continue;
      const title = `${doc.code} dokümanının onayı tamamlandı`;
      await notify(tx, {
        projectId: pid,
        type: 'approval_completed',
        recipients,
        actorId: null,
        actorName: null,
        clearanceLevel: doc.clearanceLevel ?? 1,
        title,
        body: shortText(doc.title, 200),
        mailLine: `${title}.`,
        target: { page: 'document', projectId: pid, documentId: doc.id },
        groupKey: `approval-completed:document:${doc.id}`,
      });
    }
  });
}

/** Kaydin ozeti (kimlerin onayi gerekiyor). */
async function summaryFor(db, pid, entityType, entity, component) {
  const [voters, rows, policy] = await Promise.all([
    getRequiredVoters(db, pid, component),
    db.approval.findMany({ where: { projectId: pid, entityType, entityId: entity.id } }),
    getApprovalPolicy(db, pid),
  ]);
  const authorIds = policy.requireFourEyes
    ? ((await entityAuthorIdsBulk(db, pid, entityType, [entity.id])).get(entity.id) ?? new Set())
    : new Set();
  const summary = summarizeApprovals(voters, rows, {
    requireFourEyes: policy.requireFourEyes,
    authorIds,
    minApprovers: policy.minApprovers,
    ...(await approverSelectionOf(db, pid, entityType, entity, rows)),
  });
  return { voters, rows, policy, authorIds, summary };
}

/** Bildirim alacaklar: onayi gereken, henuz onaylamamis kisiler (gonderen haric). */
const recipientsOf = (summary, actor) =>
  summary.rows
    .filter((r) => r.required && r.decision !== DECISION.APPROVE && r.voterId !== actor)
    .map((r) => ({ id: r.voterId, name: r.name }));

async function requestApproval(req) {
  const pid = req.params.pid;
  const body = req.body || {};
  const { entityType, entityId } = body;
  if (!APPROVAL_ITEM_TYPES.includes(entityType))
    throw bad('entityType requirement | testcase olmalı.', 400, 'INVALID_ENTITY_TYPE');
  if (typeof entityId !== 'string' || !entityId) throw bad('entityId zorunlu.', 400, 'INVALID_ID');
  const note = optString(body.note ?? undefined, 'Not', APPROVAL_NOTE_MAX) || null;
  // 50 madde (31): istege bagli son tarih (undefined = dokunma, null = kaldir).
  const dueAt = parseDueAt(body.dueAt);
  const item = await loadItem(prisma, pid, entityType, entityId);
  await assertItemReadable(req, item);
  await assertItemWritable(req, item);
  const placement = await documentPlacementOf(prisma, pid, entityType, entityId);
  if (placement)
    throw bad(
      'Bu maddeyi içinde bulunduğu dokümandan onaya gönderin. Onaylayanlar doküman düzeyinde belirlenir.',
      409,
      'APPROVAL_VIA_DOCUMENT',
      { documentId: placement.documentId },
    );
  // 07-belge-onayi 5.2: belgesiz madde onaya gonderilemez.
  if (!placement) throw bad('Maddeyi onaya göndermek için önce bir dokümana yerleştirin.', 409, 'NOT_IN_DOCUMENT');
  const row = await modelOf(prisma, entityType).findFirst({
    where: { id: entityId, projectId: pid },
    select: { type: true, workflowState: true, approvalStatus: true },
  });
  if (row.approvalStatus === 'Approved') throw bad('Kayıt zaten onaylı.', 409, 'ALREADY_APPROVED');
  const wfm = await loadWorkflowModel(prisma, pid);
  const wf = wfm.workflowFor(row.type);
  const state = wf ? effectiveState(wf, row) : null;
  let transition = null;
  if (!isReviewState(state)) {
    transition = state ? transitionsFrom(wf, state.key).find((t) => isReviewState(stateOf(wf, t.to))) : null;
    if (!transition)
      throw bad(
        state ? `"${state.name}" durumundaki kayıt onaya gönderilemez.` : 'Bu kayıt onaya gönderilemez.',
        409,
        'APPROVAL_REQUEST_UNAVAILABLE',
        { state: state?.key ?? null },
      );
  }
  const actor = actorOf(req);
  const actorName = await authorNameOf(req);
  let recipients = [];
  // Bildirim ve denetim, varsa durum gecisiyle AYNI transaction'da yazilir.
  const publish = async (tx) => {
    const entity = { id: entityId, approvalStatus: row.approvalStatus };
    const { summary } = await summaryFor(tx, pid, entityType, entity, item.component);
    recipients = recipientsOf(summary, actor);
    const names = recipients.map((r) => r.name).join(', ');
    const due = await setDeadlineTx(tx, pid, entityType, entityId, dueAt, actor);
    const dueNote = due?.after ? ` Son tarih: ${dueText(due.after)}.` : due ? ' Son tarih kaldırıldı.' : '';
    await audit(tx, pid, {
      action: 'APPROVAL_REQUEST',
      entityType,
      entityId,
      textId: item.code,
      actor,
      clearanceLevel: item.clearanceLevel ?? 1,
      message: `${item.code} onaya gönderildi${names ? `: ${names}` : ''}.${dueNote}${note ? ` Not: "${note}"` : ''}`,
    });
    await notify(tx, {
      projectId: pid,
      type: 'approval_requested',
      recipients: recipients.map((r) => r.id),
      actorId: actor,
      actorName,
      item: {
        entityType,
        entityId,
        code: item.code,
        clearanceLevel: item.clearanceLevel ?? 1,
        component: item.component,
      },
      title: `${item.code} için onayınız istendi (${actorName})`,
      body: [item.title, due?.after ? `Son tarih: ${dueText(due.after)}` : '', note ? `Not: ${note}` : '']
        .filter(Boolean)
        .join(' — '),
      mailLine: `${item.code} için onayınız istendi (${actorName})${due?.after ? `, son tarih ${dueText(due.after)}` : ''}.`,
      target: itemTarget(pid, entityType, entityId),
      groupKey: `approval-request:${entityType}:${entityId}`,
    });
  };
  if (transition) {
    await performTransition(
      req,
      pid,
      entityType,
      entityId,
      { transition: transition.key, reason: note ?? body.reason, password: body.password },
      { after: publish },
    );
  } else {
    await projectTx(pid, async (tx) => {
      const cur = await modelOf(tx, entityType).findFirst({
        where: { id: entityId, projectId: pid },
        select: { approvalStatus: true },
      });
      if (!cur) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
      if (cur.approvalStatus === 'Approved') throw bad('Kayıt zaten onaylı.', 409, 'ALREADY_APPROVED');
      await publish(tx);
    });
  }
  const target = transition ? stateOf(wf, transition.to) : state;
  return {
    transitioned: Boolean(transition),
    state: { key: target.key, name: target.name },
    recipients,
  };
}

export function approvalFlowRouter() {
  const r = express.Router({ mergeParams: true });
  r.post(
    '/approvals/request',
    wrap(async (req, res) => res.json(await requestApproval(req))),
  );
  return r;
}

// ---------------------------------------------------------------------------
//  Is kutusu
// ---------------------------------------------------------------------------
const ITEM_SELECT = {
  id: true,
  type: true,
  text_id: true,
  title: true,
  description: true,
  clearanceLevel: true,
  approvalStatus: true,
  workflowState: true,
};

/** Bir projede "onayimi bekleyen" kayitlar: gozden gecirmede + davetli oldugum. */
async function awaitingInProject(db, pid, project, userId, invites, scanMax) {
  const [wfm, model, policy] = await Promise.all([
    loadWorkflowModel(db, pid),
    getModel(db, pid),
    getApprovalPolicy(db, pid),
  ]);
  const found = new Map(); // `${entityType}:${id}` -> { entityType, row, component, invite }
  const add = (entityType, row, invite) => {
    const component = componentKeyOf(entityType, row.type, model);
    if (!permits(project.perms, 'read', component)) return;
    if (!invite && !canApproveComponent(project.perms, component)) return;
    const key = `${entityType}:${row.id}`;
    const prev = found.get(key);
    found.set(key, { entityType, row, component, invite: invite ?? prev?.invite ?? null });
  };
  // Gozden gecirmeye denk gelen saklanan durumlar; suzgec `take`ten ONCE uygulanir.
  const reviewKeys = [
    ...new Set(
      wfm.workflows.flatMap((wf) =>
        wf.states
          .filter((s) => isReviewState(effectiveState(wf, { workflowState: s.key, approvalStatus: 'Pending' })))
          .map((s) => s.key),
      ),
    ),
  ];
  for (const entityType of APPROVAL_ITEM_TYPES) {
    const rows = await modelOf(db, entityType).findMany({
      where: { projectId: pid, workflowState: { in: reviewKeys }, NOT: { approvalStatus: 'Approved' } },
      select: ITEM_SELECT,
      orderBy: { updatedAt: 'asc' },
      take: scanMax,
    });
    for (const row of rows) {
      const wf = wfm.workflowFor(row.type);
      if (wf && isReviewState(effectiveState(wf, row))) add(entityType, row, null);
    }
    const invited = invites.filter((a) => a.entityType === entityType);
    if (!invited.length) continue;
    const invitedRows = await modelOf(db, entityType).findMany({
      where: { projectId: pid, id: { in: invited.map((a) => a.entityId) } },
      select: ITEM_SELECT,
    });
    const byId = new Map(invitedRows.map((x) => [x.id, x]));
    for (const a of invited) if (byId.has(a.entityId)) add(entityType, byId.get(a.entityId), a);
  }
  if (!found.size) return [];

  const list = [...found.values()];
  const ids = list.map((x) => x.row.id);
  const votes = await db.approval.findMany({ where: { projectId: pid, entityId: { in: ids } } });
  const votesOf = new Map();
  for (const v of votes) {
    const key = `${v.entityType}:${v.entityId}`;
    if (!votesOf.has(key)) votesOf.set(key, []);
    votesOf.get(key).push(v);
  }
  const authors = new Map();
  if (policy.requireFourEyes)
    for (const entityType of APPROVAL_ITEM_TYPES) {
      const typed = list.filter((x) => x.entityType === entityType).map((x) => x.row.id);
      for (const [id, set] of await entityAuthorIdsBulk(db, pid, entityType, typed)) authors.set(id, set);
    }
  const requesters = await requestersOf(
    db,
    pid,
    wfm,
    list.map((x) => ({ entityId: x.row.id, type: x.row.type })),
  );
  const names = await userNames(
    db,
    [...requesters.values()].map((x) => x.userId),
  );
  const lists = await documentPlacements(db, pid, { onlyListed: true });
  // 50 madde (31): son tarih — belge listesindeki madde belgenin, digerleri kendi tarihini tasir.
  const deadlines = await deadlinesFor(db, pid, [
    ...list.map((x) => ({ scope: x.entityType, targetId: x.row.id })),
    ...[...lists.values()].map((p) => ({ scope: 'document', targetId: p.documentId })),
  ]);
  const now = new Date();
  const voterPool = new Map();
  const out = [];
  for (const { entityType, row, component, invite } of list) {
    const rows = votesOf.get(`${entityType}:${row.id}`) || [];
    const mine = rows.find((v) => v.voterId === userId);
    if (mine && (mine.decision || DECISION.APPROVE) !== DECISION.PENDING) continue;
    const isAuthorBlocked = Boolean(policy.requireFourEyes && authors.get(row.id)?.has(userId));
    if (isAuthorBlocked && !invite) continue;
    if (!voterPool.has(component)) voterPool.set(component, await getRequiredVoters(db, pid, component));
    const chosen = approverSelection(row.approvalStatus, rows, lists.get(itemKey(entityType, row.id))?.approverIds);
    const summary = summarizeApprovals(voterPool.get(component), rows, {
      requireFourEyes: policy.requireFourEyes,
      authorIds: authors.get(row.id),
      minApprovers: policy.minApprovers,
      ...chosen,
    });
    const required = summary.rows.filter((x) => x.required);
    // Belge listesinde baskalari varsa bu kayit benden beklenmiyor (eski davet de).
    if (chosen.selection && !chosen.selection.has(userId)) continue;
    if (!invite && !required.some((x) => x.voterId === userId)) continue;
    const returned = (decision) => rows.some((v) => v.decision === decision);
    const request = requesters.get(row.id);
    const placed = lists.get(itemKey(entityType, row.id));
    const due = dueView(
      placed ? deadlines.get(`document:${placed.documentId}`) : deadlines.get(`${entityType}:${row.id}`),
      now,
    );
    out.push({
      projectId: pid,
      entityType,
      entityId: row.id,
      itemCode: row.text_id,
      title: row.title || '',
      excerpt: shortText(row.description, EXCERPT_MAX),
      approved: required.filter((x) => x.decision === DECISION.APPROVE).length,
      required: required.length,
      requestedByName: request ? (names.get(request.userId) ?? null) : null,
      requestedAt: request?.at ?? null,
      invited: Boolean(invite),
      invitedById: invite?.invitedById ?? null,
      // Kayit su an bir duzenleme istegi ya da ret yuzunden bekliyor.
      blocking: returned(DECISION.CHANGES) ? DECISION.CHANGES : returned(DECISION.REJECT) ? DECISION.REJECT : null,
      isAuthorBlocked,
      createdAt: invite?.createdAt ?? request?.at ?? null,
      dueAt: due.dueAt,
      overdue: due.overdue,
      target: itemTarget(pid, entityType, row.id),
    });
  }
  return out;
}

/** Bir projede "bana geri donenler": gonderdigim / yazdigim, duzenleme istenen ya da reddedilen kayitlar. */
async function returnedInProject(db, pid, project, userId, rows) {
  const [wfm, items, model] = await Promise.all([
    loadWorkflowModel(db, pid),
    loadItemsBulk(db, pid, rows),
    getModel(db, pid),
  ]);
  const visible = rows.filter((v) => {
    const it = items.get(`${v.entityType}:${v.entityId}`);
    // Bilesen projenin veri modelinden (bu uc veri modeli kapsami olmadan da cagrilir).
    return (
      it &&
      permits(project.perms, 'read', componentKeyOf(v.entityType, it.row.type, model)) &&
      it.row.approvalStatus !== 'Approved'
    );
  });
  if (!visible.length) return [];
  const unique = new Map(visible.map((v) => [v.entityId, items.get(`${v.entityType}:${v.entityId}`)]));
  const requesters = await requestersOf(
    db,
    pid,
    wfm,
    [...unique.values()].map((it) => ({ entityId: it.entityId, type: it.row.type })),
  );
  const authors = new Map();
  for (const entityType of APPROVAL_ITEM_TYPES) {
    const typed = [...unique.values()].filter((it) => it.entityType === entityType).map((it) => it.entityId);
    for (const [id, set] of await entityAuthorIdsBulk(db, pid, entityType, typed)) authors.set(id, set);
  }
  return visible
    .filter((v) => requesters.get(v.entityId)?.userId === userId || authors.get(v.entityId)?.has(userId))
    .map((v) => {
      const it = items.get(`${v.entityType}:${v.entityId}`);
      return {
        projectId: pid,
        entityType: v.entityType,
        entityId: v.entityId,
        itemCode: it.code,
        title: it.title,
        decision: v.decision,
        byName: v.voterName,
        comment: v.comment ?? null,
        decidedAt: v.updatedAt,
        target: itemTarget(pid, v.entityType, v.entityId),
      };
    });
}

/**
 * Is kutusu bolumleri. Istek kapsamli istemciyle cagrilir: gizlilik duzeyinin
 * ustundeki ve cop kutusundaki kayitlar hic okunmaz.
 * @param {Map<string, { perms: object }>} projects uye oldugum projeler
 * @returns {Promise<{ awaiting: object[], returned: object[] }>}
 */
export async function approvalWorkFor(db, projects, userId, { scanMax = 2000 } = {}) {
  const pids = [...projects.keys()];
  if (!pids.length) return { awaiting: [], returned: [] };
  const [invites, blocking] = await Promise.all([
    db.approval.findMany({
      where: { projectId: { in: pids }, voterId: userId, decision: DECISION.PENDING, invitedById: { not: null } },
      orderBy: { createdAt: 'asc' },
      take: scanMax,
    }),
    db.approval.findMany({
      where: {
        projectId: { in: pids },
        voterId: { not: userId },
        decision: { in: [DECISION.CHANGES, DECISION.REJECT] },
      },
      orderBy: { updatedAt: 'desc' },
      take: scanMax,
    }),
  ]);
  const awaiting = [];
  const returned = [];
  for (const pid of pids) {
    const project = projects.get(pid);
    awaiting.push(
      ...(await awaitingInProject(
        db,
        pid,
        project,
        userId,
        invites.filter((a) => a.projectId === pid),
        scanMax,
      )),
    );
    const mine = blocking.filter((a) => a.projectId === pid);
    if (mine.length) returned.push(...(await returnedInProject(db, pid, project, userId, mine)));
  }
  const at = (x) => (x ? new Date(x).getTime() : Number.MAX_SAFE_INTEGER);
  awaiting.sort((a, b) => at(a.createdAt) - at(b.createdAt) || String(a.itemCode).localeCompare(String(b.itemCode)));
  returned.sort((a, b) => at(b.decidedAt) - at(a.decidedAt));
  return { awaiting, returned };
}
