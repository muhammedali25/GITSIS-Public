import express from 'express';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma, bad, actorOf, audit, assertUuid, optString, projectTx, wrap } from './chainCommon.js';
import { currentClearance, MAX_DATA_LEVEL, withAccessScope } from './access.js';
import { currentModel, getModel, modelVersionOf, setCurrentModel } from './dataModel.js';
import { pilotDestination } from './qdmsOutbox.js';
import { sha256, stable } from './docBaselineCapture.js';
import { isProjectActive } from './activeProjects.js';
import { getApprovalPolicy, authorizeSignedAction } from './approvals.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { allowedTypes, permits, requestWithProjectRole } from './permissions.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { PROJECT_LEAD_ROLE, NON_PROJECT_ROLE_KEYS, OVERSIGHT_ROLE } from './systemRoles.js';
import { oversightMember } from './projectRoles.js';
import { notify, notifyDocumentOwner } from './notifications.js';
import {
  documentItemRows,
  documentLevel,
  documentQualityBlockers,
  openRoundOf,
  isDocumentCompleted,
  pendingCount,
} from './documentRounds.js';
import {
  assertQdmsAccess,
  captureQdmsSource,
  checkedQdmsFile,
  createQdmsBaseline,
  fileProof,
  receiptProof,
  renderQdmsDocx,
  verifyQdmsBaseline,
} from './qdmsArtifact.js';
import { qdmsConfig, qdmsTarget, sendQdmsEvent, storeQdmsFile } from './qdmsAdapter.js';
import { effectiveStage, eventTypes, isRevisionCurrent, qdmsRights, recipientsFor } from './qdmsState.js';
import { localTaskFor, localView, notesFor, ownerTaskFor, reviewRights, runLocalReview } from './localReview.js';
import { officeLines } from './officeText.js';
import { QDMS_EVENT_TR } from './trLabels.js';
import { reviewStatus } from './reviewRounds.js';
import { captureLocalReviewContent, downloadWordPublication, wordReviewReaders } from './wordPublication.js';
import { publicationMessage } from './wordPublicationValidation.js';
import { externalHandoff } from './documentReviewHandoff.js';
import { localApprovalMemberIds } from './reviewEligibility.js';
import { captureReviewContent } from './reviewContent.js';

const ldap = createLdapSettingsService(prisma);
const denied = () => bad('Bu doküman sürecinde işlem yetkiniz yok.', 403, 'QDMS_FORBIDDEN');
const conflict = () => bad('Doküman süreci değişti. Yenileyin.', 409, 'QDMS_REVISION_CONFLICT');
const unavailable = () => bad('Entegrasyon ayarları veya gizlilik kapsamı uygun değil.', 409, 'QDMS_NOT_READY');
const changed = () => bad('Doküman onaya sunulan kaynakla eşleşmiyor.', 409, 'QDMS_SOURCE_CHANGED');
const recoveryBlocked = () =>
  bad(
    'İlk yayın kaydı doğrulanamadı. Hedefi ve olay kaydını konfigürasyon ekibiyle inceleyin.',
    409,
    'QDMS_RECOVERY_BLOCKED',
  );
const empty = Prisma.DbNull;
const stagesAfter = {
  review: 'review',
  control: 'control',
  submit: 'approval',
  approve: 'approved',
  publish: 'published',
};
const permissions = {
  participants: 'canManage',
  comment: 'canComment',
  review: 'canReview',
  control: 'canControl',
  submit: 'canSubmit',
  approve: 'canApprove',
  publish: 'canPublish',
  retry: 'canRetry',
  recover: 'canRecover',
};
const activeList = (stage) => ({ review: 'reviewerIds', control: 'controllerIds' })[stage];
const userRef = ({ id, username }) => ({ id, username });
const docKey = (ctx) => ({ documentId: ctx.doc.id });
const documentUrl = (base, pid, id) =>
  base + '/p/' + encodeURIComponent(pid) + '/spec-document?doc=' + encodeURIComponent(id);
const selection = (f) => ({
  reviewerIds: f?.reviewerIds ?? [],
  controllerIds: f?.controllerIds ?? [],
  approverId: f?.approverId ?? null,
  publisherId: f?.publisherId ?? null,
});

// Re-read active project roles after the project lock. Never send a document link or an
// attachment to someone who can only see a subset of the document.
export async function readableMembers(db, pid, items, minimumLevel = 1) {
  const members = await db.projectMember.findMany({
    where: { projectId: pid, user: { isActive: true, clearanceLevel: { gte: minimumLevel } } },
    select: { roleKey: true, user: { select: { id: true, name: true, username: true, roleKey: true } } },
  });
  const roleOf = (m) => m.roleKey ?? m.user.roleKey;
  const keys = [...new Set(members.map(roleOf).filter((k) => k && !NON_PROJECT_ROLE_KEYS.has(k)))];
  const allowed = await readingRoles(db, keys, items);
  const out = new Map();
  for (const m of members) {
    const key = roleOf(m);
    if (m.user.roleKey === 'admin' || !allowed.has(key)) continue;
    out.set(m.user.id, { ...userRef(m.user), name: m.user.name, ...allowed.get(key), roleKey: key });
  }
  return out;
}

// Üye olmayan Yönetici durumu okur. Üye listesine girmez: katılımcı, onaylayan veya yayımlayan seçilemez.
async function oversightReader(db, pid, actor, items) {
  const row = await oversightMember(db, pid, actor);
  const role = row && (await readingRoles(db, [OVERSIGHT_ROLE], items)).get(OVERSIGHT_ROLE);
  return role
    ? { ...userRef(row.user), name: row.user.name, ...role, canPublish: false, roleKey: OVERSIGHT_ROLE }
    : null;
}

async function readingRoles(db, keys, items) {
  const roles = await db.systemRole.findMany({
    where: { isActive: true, key: { in: keys } },
    select: { key: true, permissions: true },
  });
  const allowed = new Map();
  for (const { key, permissions: p } of roles) {
    if (!permits(p, 'read')) continue;
    const scopes = {
      requirement: new Set(allowedTypes(p, 'read', 'requirement')),
      testcase: new Set(allowedTypes(p, 'read', 'testcase')),
    };
    if (items.every((i) => scopes[i.entityType]?.has(i.type))) {
      allowed.set(key, { permissions: p, canPublish: key === PROJECT_LEAD_ROLE || permits(p, 'manage_baselines') });
    }
  }
  return allowed;
}

// Panel düzenli yenilenir. Büyük koşum ve dosya kanıtını yalnız işlem sırasında oku.
const panelColumns = Prisma.raw(
  [
    'documentId',
    'projectId',
    'stage',
    'revision',
    'clearanceLevel',
    'reviewerIds',
    'controllerIds',
    'publisherId',
    'approverId',
    'approvedBy',
    'approvedAt',
    'signatureAt',
    'sourceHash',
    'deadlineAt',
    'taskId',
    'templateId',
    'versionLabel',
    'baselineId',
    'fileHash',
    'destination',
    'storagePath',
    'pending',
  ]
    .map((name) => `"${name}"`)
    .join(', '),
);
// Haklar ve sıradaki adım için gerekmeyen, içerik kopyası taşıyan alanlar.
const copyKeys = [
  'reads',
  'start',
  'previous',
  'lastPublished',
  'history',
  'receipts',
  'delivery',
  'noteSources',
  'noteChanges',
  'textAnchors',
  'cellAnchors',
  'suggestions',
];

// İşlem yapmayan okuma. Kişi başına saklanan kopyalardan yalnız bu kişinin karşılaştırması ve
// yanıtlar için gerekenler gelir. `work`: İşlerim kopyaların hiçbirini okumaz. Tek sorgudur,
// sürüm numarası ile durum birbirinden ayrı düşmez.
async function readFlow(db, docId, actor, work) {
  const state = work
    ? Prisma.sql`"localReview" - ${copyKeys}::text[]`
    : Prisma.sql`("localReview" - 'reads') || jsonb_build_object('reads', COALESCE((
        SELECT jsonb_object_agg(r.key, r.value)
          FROM jsonb_each(CASE WHEN jsonb_typeof("localReview"->'reads') = 'object' THEN "localReview"->'reads' END) r
         WHERE r.key = "localReview"->'last'->${actor}::text->>'hash'
            OR r.key IN (SELECT d.value->>'contentHash' FROM jsonb_each(
                 CASE WHEN jsonb_typeof("localReview"->'done') = 'object' THEN "localReview"->'done' END) d)), '{}'::jsonb))`;
  const [flow] = await db.$queryRaw`
    SELECT ${panelColumns}, CASE WHEN jsonb_typeof("localReview") = 'object' THEN ${state} END AS "localReview"
      FROM "QdmsProcess" WHERE "documentId" = ${docId}`;
  return flow ? { ...flow, reviewerIds: flow.reviewerIds ?? [], controllerIds: flow.controllerIds ?? [] } : null;
}

function loadContext(db, req, config, writing = false, includeProof = writing) {
  return workflowContext(
    db,
    {
      pid: req.params.pid,
      docId: req.params.docId,
      actor: actorOf(req),
      roleKey: req.projectAccess?.roleKey,
      clearanceLevel: req.auth.clearanceLevel,
    },
    config,
    writing,
    includeProof,
  );
}

async function workflowContext(
  db,
  { pid, docId, actor: accountId, roleKey, clearanceLevel, work = false },
  config,
  writing,
  includeProof,
) {
  const doc = await db.document.findFirst({ where: { id: docId, projectId: pid } });
  if (!doc) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  if (doc.cloudUrl) throw bad('Bulut bağlantısı onaya gönderilemez.', 409, 'CLOUD_LINK_ONLY');
  const flow = includeProof
    ? await db.qdmsProcess.findUnique({ where: { documentId: docId } })
    : await readFlow(db, docId, accountId, work);
  if (flow && flow.projectId !== pid) throw denied();
  if (writing && !(await isProjectActive(db, pid))) throw bad('Proje arşivde.', 409, 'PROJECT_ARCHIVED');
  const level = Math.max(flow?.clearanceLevel || 1, await documentLevel(db, doc));
  const clearance = Math.min(currentClearance() ?? clearanceLevel ?? 1, clearanceLevel ?? MAX_DATA_LEVEL);
  if (clearance < level) throw denied();
  if ((await modelVersionOf(db, pid)).version !== currentModel().version) throw conflict();
  const items = await documentItemRows(db, doc);
  const readers = await readableMembers(db, pid, items, level);
  const member = readers.get(accountId);
  const user =
    member ?? (!writing && roleKey === OVERSIGHT_ROLE ? await oversightReader(db, pid, accountId, items) : null);
  if (!user || user.roleKey !== roleKey) throw denied();
  // Eski sahip veya eski katılımcı üyelikten çıkmışsa Yönetici olarak yalnız durumu görür.
  // Süreçteki kimliğiyle eşleşmez: hak, içerik, görüş ve kişi listesi almaz.
  const actor = member ? accountId : '';
  const local = flow?.localReview || (config.localOnly && !flow);
  const members = local ? await wordReviewReaders(db, { pid, doc, level, members: readers }) : readers;
  const approvalMemberIds = local ? await localApprovalMemberIds(db, { pid, doc, items, level, members }) : undefined;
  const owner = doc.ownerId;
  const policy = await getApprovalPolicy(db, pid);
  const now = Date.now();
  // The external adapter accepts only DOCX. Workbooks use the local review and original file.
  const ready = config.ready && level <= config.maxClearance && doc.euroOfficeFormat !== 'xlsx';
  // Disabled in GİTSİS. Only an explicitly configured, trusted local evidence
  // reader may authorize handoff in a future connected installation.
  let handoffVerified = false;
  if (
    !config.localOnly &&
    ready &&
    !flow?.localReview &&
    ['review', 'control'].includes(flow?.stage) &&
    typeof config.readRoundEvidence === 'function'
  ) {
    const { hash } = await captureReviewContent(db, { pid, doc, level, items });
    const evidence = await config.readRoundEvidence(db, { pid, flow, hash });
    handoffVerified = externalHandoff(flow, hash, evidence);
  }
  const rights = qdmsRights({
    handoffVerified,
    flow,
    actor,
    owner,
    enabled: config.enabled || (config.localOnly && !flow),
    ready,
    now,
    canPublish: user.canPublish,
    roleKey: user.roleKey,
    publisherUnavailable: Boolean(flow && !members.get(flow.publisherId)?.canPublish),
  });
  if (!flow && (isDocumentCompleted(doc) || doc.status === 'obsolete' || (await openRoundOf(db, docId)))) {
    rights.canManage = false;
  }
  return {
    pid,
    actor,
    doc,
    flow,
    level,
    clearance,
    items,
    members,
    approvalMemberIds,
    user,
    owner,
    policy,
    ready,
    config,
    stage: flow?.localReview ? flow.stage : effectiveStage(flow, now),
    rights,
  };
}

// The work list spans projects. Scope each candidate to the same reader, model and
// current content checks as the document panel, including changed or revoked access.
// The owner's row names the one step the owner has to take next.
export async function localDocumentWorkFor(db, projects, actor) {
  const clearanceLevel = currentClearance() ?? 1;
  const archive = [...projects.keys()].filter((pid) => projects.get(pid).roleKey === 'configuration_manager');
  // Narrows the candidates only. ownerTaskFor decides after the access checks.
  const owned = await db.$queryRaw`
    SELECT p."documentId", p."projectId" FROM "QdmsProcess" p JOIN "Document" d ON d.id = p."documentId"
     WHERE p."projectId" = ANY(${[...projects.keys()]}::text[]) AND d."ownerId" = ${actor}
       AND p."clearanceLevel" <= ${clearanceLevel} AND jsonb_typeof(p."localReview") = 'object'
       AND (p.stage = 'control' OR (p.stage = 'review' AND (
         p."localReview" ? 'returned' OR p."deadlineAt" <= (now() AT TIME ZONE 'UTC')
         OR p."localReview"->'done' <> '{}'::jsonb)))
     ORDER BY p."documentId"`;
  const assigned = await db.qdmsProcess.findMany({
    where: {
      projectId: { in: [...projects.keys()] },
      localReview: { not: Prisma.DbNull },
      clearanceLevel: { lte: clearanceLevel },
      OR: [
        { stage: 'review', reviewerIds: { has: actor } },
        { stage: 'control', controllerIds: { has: actor } },
        { stage: 'approval', approverId: actor },
        { stage: 'approved', projectId: { in: archive } },
      ],
    },
    select: { documentId: true, projectId: true },
    orderBy: { documentId: 'asc' },
  });
  const candidates = new Map([...owned, ...assigned].map((row) => [row.documentId, row])).values();
  const rows = [];
  const models = new Map();
  for (const { projectId: pid, documentId: docId } of candidates) {
    const roleKey = projects.get(pid)?.roleKey;
    if (!roleKey) continue;
    try {
      await withAccessScope(
        clearanceLevel,
        async () => {
          if (!models.has(pid)) models.set(pid, await getModel(db, pid));
          setCurrentModel(models.get(pid));
          const ctx = await workflowContext(
            db,
            { pid, docId, actor, roleKey, clearanceLevel, work: true },
            { localOnly: true },
          );
          if (!ctx.flow?.localReview || !ctx.members.has(actor)) return;
          const owner = ctx.owner === actor;
          let status = reviewStatus(ctx.flow, null, ctx.members);
          const { returned, done } = ctx.flow.localReview;
          // A returned round, or an expired one still missing a response, is known without reading the content.
          const known =
            owner &&
            (returned ||
              (ctx.flow.stage === 'review' &&
                status.closed &&
                status.roster.some((id) => !Object.hasOwn(done || {}, id))));
          if (!known) status = reviewStatus(ctx.flow, await captureLocalReviewContent(db, ctx), ctx.members);
          const open = owner && status.finished ? (await notesFor(db, ctx)).filter((note) => !note.resolvedAt) : [];
          const row = owner ? ownerTaskFor(ctx, status, open.length) : localTaskFor(ctx, actor, status);
          if (row) rows.push(row);
        },
        actor,
      );
    } catch (error) {
      if (![403, 404, 409, 422].includes(error?.status)) throw error;
    }
  }
  return rows;
}

async function view(db, req, config) {
  const { docId, pid } = req.params;
  const tracked = await db.qdmsProcess.findFirst({
    where: { documentId: docId, projectId: pid },
    select: { documentId: true },
  });
  // Classic documents remain usable by partial readers. Only their owner needs
  // the full enrolment panel, regardless of the site-wide switch.
  if (
    !tracked &&
    ((!config.enabled && !config.localOnly) ||
      !(await db.document.findFirst({
        where: { id: docId, projectId: pid, ownerId: actorOf(req) },
        select: { id: true },
      })))
  )
    return { enabled: false, managed: false, stage: 'inactive', rights: {} };
  const ctx = await loadContext(db, req, config);
  if (ctx.flow?.localReview || (config.localOnly && !ctx.flow))
    return localView(db, { ...ctx, blockers: () => reviewBlockers(db, ctx, req) });
  const { flow, rights, actor, owner, members, ready, stage, policy } = ctx;
  const manager = owner === actor;
  const participant =
    manager ||
    flow?.reviewerIds.includes(actor) ||
    flow?.controllerIds.includes(actor) ||
    flow?.publisherId === actor ||
    flow?.approverId === actor;
  const comments =
    flow && participant
      ? await db.qdmsComment.findMany({
          where: { documentId: docId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, stage: true, nodeId: true, userId: true, authorName: true, body: true, createdAt: true },
        })
      : [];
  return {
    enabled: config.enabled,
    ready,
    managed: Boolean(flow),
    stage,
    revision: flow?.revision ?? 0,
    missing: manager ? config.missing : [],
    ...selection(participant ? flow : null),
    requiresSignature: policy.requireSignature,
    rights,
    members: [...members.values()]
      .filter(
        (m) =>
          manager ||
          (participant &&
            (flow?.reviewerIds.includes(m.id) ||
              flow?.controllerIds.includes(m.id) ||
              flow?.approverId === m.id ||
              flow?.publisherId === m.id)),
      )
      .map(({ id, name, username, canPublish }) => ({
        id,
        name: name || username,
        canPublish,
        canReview: id !== owner,
        canApprove: !policy.requireFourEyes || id !== owner,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    destinations: flow?.publisherId === actor && ctx.user.canPublish ? config.destinations : [],
    deadlineAt: flow?.deadlineAt ?? null,
    taskId: participant ? (flow?.taskId ?? null) : null,
    templateId: participant ? (flow?.templateId ?? null) : null,
    versionLabel: participant ? (flow?.versionLabel ?? null) : null,
    baselineId: participant ? (flow?.baselineId ?? null) : null,
    fileHash: participant ? (flow?.fileHash ?? null) : null,
    destination: participant ? (flow?.destination ?? null) : null,
    storagePath: participant && stage === 'published' ? flow.storagePath : null,
    pendingAction: participant ? (flow?.pending?.action ?? null) : null,
    comments,
  };
}

function checkRevision(ctx, body) {
  if (!isRevisionCurrent(ctx.flow, body.revision)) throw conflict();
}

function parseSelection(ctx, body) {
  const roster = {};
  for (const list of ['reviewerIds', 'controllerIds']) {
    const values = body[list];
    if (!Array.isArray(values) || !values.length || values.length > 200) {
      throw bad('Her listede 1 ile 200 arasında kişi seçin.', 400, 'QDMS_PARTICIPANTS');
    }
    roster[list] = [...new Set(values.map((id) => assertUuid(id)))];
  }
  roster.approverId = assertUuid(body.approverId);
  roster.publisherId = assertUuid(body.publisherId);
  if (
    ctx.flow &&
    !ctx.rights.canEdit &&
    (roster.approverId !== ctx.flow.approverId || roster.publisherId !== ctx.flow.publisherId)
  )
    throw conflict();
  return roster;
}

function checkSelection(ctx, roster, command, recovering = false) {
  const { owner, policy, members } = ctx;
  const executor = recovering && command === 'publish' ? ctx.actor : roster.publisherId;
  // Removing a past reviewer from a project must not invalidate an already issued approval.
  const ids =
    command === 'publish'
      ? [executor]
      : command === 'approve'
        ? [roster.approverId, roster.publisherId]
        : [...roster.reviewerIds, ...roster.controllerIds, roster.approverId, roster.publisherId];
  if (
    ids.some((id) => !members.has(id)) ||
    !members.get(executor)?.canPublish ||
    roster.reviewerIds.includes(owner) ||
    roster.controllerIds.includes(owner)
  ) {
    throw bad('Katılımcıları, doküman erişimini ve baseline yetkisini kontrol edin.', 409, 'QDMS_PARTICIPANTS');
  }
  if (policy.requireFourEyes && owner === roster.approverId) {
    throw bad('Doküman sahibi kendi dokümanını onaylayamaz.', 409, 'FOUR_EYES');
  }
  if (policy.minApprovers > 1) {
    throw bad('Bu proje birden çok onay makamı gerektiriyor.', 409, 'APPROVER_MINIMUM');
  }
}

async function log(tx, ctx, event, details = {}) {
  await audit(tx, ctx.pid, {
    action: 'QDMS_' + event,
    entityType: 'spec-document',
    entityId: ctx.doc.id,
    textId: ctx.doc.code,
    actor: ctx.actor,
    clearanceLevel: ctx.level,
    message: ctx.doc.code + ' · ' + (QDMS_EVENT_TR[event] || 'Doküman süreci güncellendi'),
    newValue: JSON.stringify({ stage: ctx.stage, ...details }),
  });
}

async function addComment(tx, ctx, body) {
  const text = optString(body.body, 'Yorum', 2000);
  if (!text) throw bad('Yorum boş olamaz.', 400, 'QDMS_COMMENT_EMPTY');
  const nodeId = body.nodeId ? assertUuid(body.nodeId) : null;
  if (
    nodeId &&
    !(await tx.documentNode.findFirst({
      where: { id: nodeId, projectId: ctx.pid, documentId: ctx.doc.id },
      select: { id: true },
    }))
  )
    throw bad('Doküman maddesi bulunamadı.', 404, 'NODE_NOT_FOUND');
  if (effectiveStage(ctx.flow) !== ctx.stage) throw conflict();
  const comment = await tx.qdmsComment.create({
    data: { ...docKey(ctx), userId: ctx.actor, authorName: ctx.user.name, nodeId, stage: ctx.stage, body: text },
  });
  await tx.qdmsProcess.update({ where: docKey(ctx), data: { clearanceLevel: ctx.level } });
  await log(tx, ctx, 'COMMENT', { commentId: comment.id, nodeId });
  await notifyDocumentOwner(tx, {
    projectId: ctx.pid,
    document: ctx.doc,
    nodeId,
    comment,
    author: { id: ctx.actor, name: ctx.user.name },
    item: { clearanceLevel: ctx.level, component: ctx.doc.component },
  });
}

async function editingNow(tx, { doc, pid }) {
  const [result] = await tx.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM "EditLock" l JOIN "DocumentNode" n
        ON ((l."entityType"='documentNode' AND l."entityId"=n.id)
          OR (l."entityType"='requirement' AND l."entityId"=n."requirementId")
          OR (l."entityType"='testcase' AND l."entityId"=n."testCaseId"))
      WHERE l."projectId"=${pid} AND n."documentId"=${doc.id} AND l."expiresAt">CURRENT_TIMESTAMP
    ) OR EXISTS (
      SELECT 1 FROM "EuroOfficeSession"
      WHERE "projectId"=${pid} AND "documentId"=${doc.id} AND editable
        AND state IN ('editing','ready','failed') AND "expiresAt">CURRENT_TIMESTAMP
    ) AS busy`;
  return result.busy;
}

async function reviewBlockers(tx, ctx, req) {
  const blockers = [];
  if (ctx.stage === 'published') return blockers;
  if (ctx.policy.minApprovers !== 1) blockers.push('APPROVER_MINIMUM');
  if (await editingNow(tx, ctx)) blockers.push('EDITOR_ACTIVE');
  if (await pendingCount(tx, ctx.doc.id)) blockers.push('PENDING_CHANGES');
  if (['control', 'approval'].includes(ctx.stage)) {
    const project = await tx.project.findUnique({ where: { id: ctx.pid }, select: { approvalRequiresQuality: true } });
    if (
      project?.approvalRequiresQuality &&
      (await documentQualityBlockers(tx, scopedRequest(req, ctx), ctx.pid, ctx.items, ctx.level))
    )
      blockers.push('QUALITY_REQUIRED');
  }
  return blockers;
}

async function guardTransition(tx, ctx) {
  if (ctx.policy.minApprovers !== 1)
    throw bad('Proje politikası tek onaylayan ile uyumlu değil.', 409, 'APPROVER_MINIMUM');
  if (await editingNow(tx, ctx)) throw bad('Dokümandaki açık düzenlemeleri tamamlayın.', 409, 'EDITOR_ACTIVE');
  if (await pendingCount(tx, ctx.doc.id)) throw bad('Bekleyen değişiklikleri sonuçlandırın.', 409, 'PENDING_CHANGES');
}

async function assertApprovable(tx, ctx, req) {
  if (await pendingCount(tx, ctx.doc.id)) {
    throw bad('Bekleyen değişiklikleri sonuçlandırın.', 409, 'PENDING_CHANGES');
  }
  const project = await tx.project.findUnique({ where: { id: ctx.pid }, select: { approvalRequiresQuality: true } });
  if (
    project?.approvalRequiresQuality &&
    (await documentQualityBlockers(tx, scopedRequest(req, ctx), ctx.pid, ctx.items, ctx.level))
  ) {
    throw bad('Dokümanda engelleyici kalite bulguları var.', 409, 'QUALITY_REQUIRED');
  }
}

async function assertReviewGuards(tx) {
  // A db-push-only installation lacks the SQL guards for indirect writes.
  const [guards] = await tx.$queryRaw`
      SELECT count(*)::int AS installed FROM pg_trigger
      WHERE tgenabled IN ('O','A') AND (tgrelid, tgname::text) IN (
        ('"Document"'::regclass, 'gitsis_qdms_document'),
        ('"DocumentNode"'::regclass, 'gitsis_qdms_node'),
        ('"DocumentPendingChange"'::regclass, 'gitsis_qdms_pending'),
        ('"DocumentApprovalRound"'::regclass, 'gitsis_qdms_round'),
        ('"DocumentApprovalDecision"'::regclass, 'gitsis_qdms_decision'),
        ('"Requirement"'::regclass, 'gitsis_qdms_item'),
        ('"TestCase"'::regclass, 'gitsis_qdms_item'),
        ('"RequirementAssignee"'::regclass, 'gitsis_qdms_assignee'),
        ('"TestCaseAssignee"'::regclass, 'gitsis_qdms_assignee'),
        ('"Approval"'::regclass, 'gitsis_qdms_vote'),
        ('"QdmsComment"'::regclass, 'gitsis_qdms_comment'),
        ('"QdmsProcess"'::regclass, 'gitsis_qdms_keep_process'))`;
  if (guards?.installed !== 12)
    throw bad(
      'Onay için gerekli veritabanı korumaları eksik. Yönetici veritabanı güncellemelerini kontrol etmeli.',
      409,
      'REVIEW_GUARDS_MISSING',
    );
}

async function saveRoster(tx, ctx, roster) {
  const values = { ...roster, clearanceLevel: ctx.level };
  if (ctx.flow) {
    await tx.qdmsProcess.update({ where: docKey(ctx), data: { ...values, revision: { increment: 1 } } });
  } else {
    if (await pendingCount(tx, ctx.doc.id)) throw bad('Bekleyen düzenlemeler var.', 409, 'PENDING_CHANGES');
    await assertReviewGuards(tx);
    await tx.qdmsProcess.create({ data: { ...docKey(ctx), projectId: ctx.pid, ...values } });
  }
  await log(tx, ctx, 'PARTICIPANTS', { before: selection(ctx.flow), after: roster });
}

// Signature failures must count even when no workflow transition is committed.
async function signatureFor(req, action, config) {
  if (action !== 'approve' && action !== 'retry') return null;
  const ctx = await loadContext(prisma, req, config);
  checkRevision(ctx, req.body);
  if (!ctx.rights[permissions[action]]) throw denied();
  if (action === 'retry' && ctx.flow.pending.action !== 'approve') return null;
  return authorizeSignedAction(prisma, {
    pid: ctx.pid,
    userId: ctx.actor,
    meaning: 'approve',
    password: req.body.password,
    getDirectory: () => ldap.current(),
  });
}

function eventAppendices(base, pid, evidence) {
  return (evidence?.submission?.appendices ?? []).map(({ id, versionLabel }) => ({
    documentId: id,
    versionLabel,
    documentUrl: documentUrl(base, pid, id),
  }));
}

function eventFor(ctx, action, roster, signature, change) {
  const { doc, flow, actor, user, config, pid, members, stage } = ctx;
  const ids = recipientsFor(action, stage, roster);
  const appendices = ['submit', 'approve', 'publish'].includes(action)
    ? eventAppendices(config.publicUrl, pid, change.verificationEvidence ?? flow.verificationEvidence)
    : [];
  const event = {
    eventId: randomUUID(),
    eventType: eventTypes[action],
    actor: userRef(user),
    documentId: doc.id,
    documentCode: doc.code,
    projectId: pid,
    revision: flow.revision + 1,
    documentUrl: documentUrl(config.publicUrl, pid, doc.id),
    ...(appendices.length ? { appendices } : {}),
    participants: ids.map((id) => userRef(members.get(id))),
    previousTaskId: flow.taskId,
    deadlineAt: action === 'participants' ? flow.deadlineAt.toISOString() : null,
    baselineId: change.baselineId ?? null,
    signatureAt: signature?.signedAt.toISOString() ?? null,
    artifact: null,
  };
  return {
    action,
    actorId: actor,
    event,
    target: config.target ?? null,
    ...(action === 'participants' ? { roster } : {}),
    ...(action === 'publish' ? { destination: change.destination } : {}),
  };
}

// Aynı istekte dış çağrıdan önce çözülmüş rol önbelleğini kilit sonrasında kullanma.
function scopedRequest(req, ctx) {
  const { user, pid, level } = ctx;
  const role = {
    user,
    roleKey: user.roleKey,
    permissions: user.permissions,
    isProjectLead: user.roleKey === PROJECT_LEAD_ROLE,
  };
  return requestWithProjectRole(req, pid, role, level, currentModel());
}

async function verifySource(tx, req, ctx, submission) {
  const source = await captureQdmsSource(tx, scopedRequest(req, ctx), ctx.doc, ctx.flow.verificationEvidence, {
    submission,
    preparing: ctx.flow.stage === 'preparing' && !ctx.flow.fileHash,
  });
  if (source.clearanceLevel > ctx.level || source.clearanceLevel > ctx.config.maxClearance) throw unavailable();
  if (
    ctx.flow.sourceHash &&
    (ctx.flow.sourceHash !== source.sourceHash || ctx.flow.versionLabel !== source.versionLabel)
  )
    throw changed();
  return source;
}

async function fileAccess(tx, req, ctx, action, flow = ctx.flow) {
  const readers = [ctx.user.permissions];
  if (action === 'submit') readers.push(ctx.members.get(flow.approverId)?.permissions);
  if (['submit', 'approve'].includes(action)) readers.push(ctx.members.get(flow.publisherId)?.permissions);
  if (readers.some((p) => !p)) throw denied();
  const submission = flow.verificationEvidence?.submission;
  if (action !== 'download' && submission?.target && submission.target !== ctx.config.target) throw unavailable();
  await assertQdmsAccess(tx, scopedRequest(req, ctx), ctx.doc, flow, readers);
}

function requireEvent(ctx, eventId, recovering = false) {
  const { flow, actor, doc, pid, config } = ctx;
  const job = flow?.pending;
  if (!job || !eventId || job.event?.eventId !== eventId) throw conflict();
  if (recovering) {
    if (!ctx.rights.canRecover || job.action !== 'publish' || job.actorId !== flow.publisherId) throw denied();
    if (
      !job.target ||
      job.target !== config.target ||
      job.target !== flow.verificationEvidence?.submission?.target ||
      !job.destination ||
      job.destination !== flow.destination ||
      flow.publishedAt ||
      !flow.approvedBy ||
      flow.approvedBy !== flow.approverId ||
      (ctx.policy.requireSignature && !flow.signatureAt) ||
      !job.event.actor?.username ||
      job.event.signatureAt !== null ||
      job.event.deadlineAt !== null
    )
      throw recoveryBlocked();
  } else {
    if (job.actorId !== actor) throw conflict();
    if (!ctx.rights.canRetry || !ctx.ready) throw unavailable();
  }
  const { action, event } = job;
  const stages = {
    review: 'draft',
    control: 'review',
    submit: 'preparing',
    approve: 'approval',
    publish: 'publishing',
  };
  if (
    !Object.hasOwn(eventTypes, action) ||
    (action === 'participants' ? !activeList(flow.stage) || !job.roster : flow.stage !== stages[action]) ||
    event.eventType !== eventTypes[action] ||
    event.actor?.id !== job.actorId ||
    event.documentId !== doc.id ||
    event.documentCode !== doc.code ||
    event.projectId !== pid ||
    event.documentUrl !== documentUrl(config.publicUrl, pid, doc.id) ||
    event.artifact !== null ||
    (action !== 'participants' && job.roster) ||
    event.previousTaskId !== flow.taskId ||
    event.revision !== flow.revision ||
    event.baselineId !== (action === 'publish' ? flow.baselineId : null) ||
    (job.destination != null && job.destination !== flow.destination) ||
    (job.target && job.target !== config.target)
  )
    throw conflict();
  if (action === 'publish' && !config.destinations.includes(flow.destination)) throw unavailable();
  if (action === 'participants' && event.deadlineAt !== flow.deadlineAt?.toISOString()) throw conflict();
  const ids = recipientsFor(action, flow.stage, job.roster ?? selection(flow));
  if (
    (!recovering && event.actor.username !== ctx.user.username) ||
    !Array.isArray(event.participants) ||
    event.participants.length !== ids.length ||
    event.participants.some((p, i) => p.id !== ids[i] || ctx.members.get(p.id)?.username !== p.username)
  )
    throw denied();
  return job;
}

function recoveryReason(body) {
  if (
    typeof body.reason !== 'string' ||
    !body.reason.trim() ||
    body.reason.length > 500 ||
    /\p{Cc}/u.test(body.reason) ||
    Object.keys(body).some((key) => !['revision', 'reason'].includes(key))
  )
    throw bad('Yalnızca sürüm ve en fazla 500 karakterlik devir gerekçesi girin.', 400, 'QDMS_RECOVERY_REASON');
  return body.reason.trim();
}

// The original event is immutable. Authorise and audit a single delivery attempt,
// without advancing the revision used by the baseline or assigning a new publisher.
async function reserveRecovery(tx, ctx, reason) {
  const { flow, pid, actor } = ctx;
  const job = flow.pending;
  const queued = await tx.auditLog.findFirst({
    where: {
      projectId: pid,
      entityType: 'spec-document',
      entityId: ctx.doc.id,
      action: 'QDMS_QUEUED',
      actor: job.actorId,
      clearanceLevel: { lte: ctx.level },
    },
    orderBy: { createdAt: 'desc' },
    select: { newValue: true },
  });
  let record;
  try {
    record = JSON.parse(queued?.newValue);
  } catch {
    throw recoveryBlocked();
  }
  const commandHash = sha256(stable(job));
  if (
    record?.action !== 'publish' ||
    record.eventId !== job.event.eventId ||
    record.baselineId !== flow.baselineId ||
    (Object.hasOwn(record, 'commandHash') && record.commandHash !== commandHash)
  )
    throw recoveryBlocked();
  if (!record.commandHash) {
    // Older queues recorded the actor ID but not the original username.
    const original = await tx.user.findUnique({ where: { id: job.actorId }, select: { username: true } });
    if (original?.username !== job.event.actor.username) throw recoveryBlocked();
  }
  const recovery = { attemptId: randomUUID(), originalActorId: job.actorId, operatorId: actor, commandHash };
  await log(tx, ctx, 'RECOVERY_STARTED', {
    ...recovery,
    reason,
    eventId: job.event.eventId,
    baselineId: flow.baselineId,
    taskId: flow.taskId,
    fileHash: flow.fileHash,
  });
  return recovery;
}

// Commit a durable command before making any external request. The same event ID and
// original file survive a timeout, a lost HTTP response or a process restart.
async function reserve(tx, req, action, config, signature) {
  const ctx = await loadContext(tx, req, config, true);
  if (config.localOnly || ctx.flow?.localReview) throw denied();
  const { flow, rights, level, stage, policy, doc } = ctx;
  const body = req.body;
  checkRevision(ctx, body);
  if (!rights[permissions[action]]) throw denied();
  if (action === 'comment') return addComment(tx, ctx, body);
  if (!ctx.ready) throw unavailable();
  const recovering = action === 'recover';
  const reason = recovering ? recoveryReason(body) : null;
  const job = action === 'retry' || recovering ? requireEvent(ctx, flow.pending.event?.eventId, recovering) : null;
  const command = job?.action ?? action;
  if (command === 'approve' && policy.requireSignature && (!signature || (job && !job.event.signatureAt)))
    throw denied();
  const roster = job?.roster ?? (action === 'participants' ? parseSelection(ctx, body) : selection(flow));
  checkSelection(ctx, roster, command, recovering);
  if (job) {
    if (command === 'publish') {
      await fileAccess(tx, req, ctx, command);
      await verifyQdmsBaseline(tx, flow);
      if (recovering) ctx.recovery = await reserveRecovery(tx, ctx, reason);
    } else if (['approve', 'submit'].includes(command) && flow.fileHash) {
      await assertApprovable(tx, ctx, req);
      await verifySource(tx, req, ctx);
      await fileAccess(tx, req, ctx, command);
    }
    return ctx;
  }
  if (action === 'participants') {
    const list = activeList(stage);
    if (!list || JSON.stringify(roster[list]) === JSON.stringify(flow[list])) return saveRoster(tx, ctx, roster);
    if (stage !== effectiveStage(flow)) throw conflict();
  }
  const change = { revision: { increment: 1 }, clearanceLevel: level };
  // İlk gönderim bir kez yazılır. Teyit gecikse de değişiklik notu bu andan sonra istenir.
  if (action === 'review' && !flow.submittedAt) change.submittedAt = new Date();
  if (action === 'submit' || action === 'approve') {
    await assertApprovable(tx, ctx, req);
    if (action === 'submit') {
      const name = (id) => ctx.members.get(id).name || ctx.members.get(id).username;
      const source = await verifySource(tx, req, ctx, {
        templateId: body.templateId ? assertUuid(body.templateId) : null,
        target: config.target ?? null,
        wordParticipants: {
          reviewers: roster.reviewerIds.map(name),
          controllers: roster.controllerIds.map(name),
          approvers: [name(roster.approverId)],
        },
      });
      await fileAccess(tx, req, ctx, action, { ...flow, ...source, clearanceLevel: level });
      Object.assign(change, {
        stage: 'preparing',
        sourceHash: source.sourceHash,
        versionLabel: source.versionLabel,
        verificationEvidence: source.verificationEvidence,
        templateId: source.verificationEvidence.submission.inputs.templateId,
      });
    } else {
      await verifySource(tx, req, ctx);
      await fileAccess(tx, req, ctx, action);
      await checkedQdmsFile(tx, flow);
    }
  }
  if (action === 'publish') {
    if (!config.destinations.includes(body.destination)) {
      throw bad('İzin verilen bir hedef klasör seçin.', 400, 'QDMS_DESTINATION');
    }
    await fileAccess(tx, req, ctx, action);
    await tx.$queryRaw`SELECT set_config('gitsis.qdms_publish', ${doc.id}, true)`;
    const { baselineId } = await createQdmsBaseline(tx, scopedRequest(req, ctx), doc, flow);
    Object.assign(change, { stage: 'publishing', baselineId, destination: body.destination });
  }
  change.pending = eventFor(ctx, action, roster, signature, change);
  const saved = await tx.qdmsProcess.update({ where: docKey(ctx), data: change });
  await log(tx, ctx, 'QUEUED', {
    action,
    eventId: change.pending.event.eventId,
    baselineId: saved.baselineId,
    ...(action === 'publish' ? { commandHash: sha256(stable(change.pending)) } : {}),
  });
  return { ...ctx, flow: saved };
}

async function prepareFile(req, ctx, render) {
  const { flow, config, pid, doc } = ctx;
  const { eventId } = flow.pending.event;
  if (flow.fileHash) return checkedQdmsFile(prisma, flow);
  try {
    const rendered = await render(scopedRequest(req, ctx), doc, flow);
    if (!(rendered instanceof Uint8Array) || !rendered.length || rendered.length > 20 * 1024 * 1024) {
      throw bad('Onay dosyası boş veya 20 MiB sınırını aşıyor.', 409, 'QDMS_FILE_SIZE');
    }
    const bytes = Buffer.from(rendered);
    return await projectTx(pid, async (tx) => {
      const live = await loadContext(tx, req, config, true);
      requireEvent(live, eventId);
      checkSelection(live, selection(live.flow), 'submit');
      await assertApprovable(tx, live, req);
      await fileAccess(tx, req, live, 'submit');
      if (live.flow.fileHash) return checkedQdmsFile(tx, live.flow);
      await verifySource(tx, req, live);
      const fileName = 'GITSIS-' + doc.id + '-' + eventId + '.docx';
      const fileHash = sha256(bytes);
      const evidence = live.flow.verificationEvidence;
      const data = { fileHash };
      if (evidence?.submission) {
        data.verificationEvidence = { ...evidence, fileProof: fileProof(live.flow, fileName, fileHash) };
      }
      await tx.qdmsArtifact.create({ data: { ...docKey(ctx), fileName, bytes } });
      await tx.qdmsProcess.update({ where: docKey(ctx), data });
      return { fileName, bytes, sha256: fileHash };
    });
  } catch (error) {
    // Nothing has been sent. Allow fixing the source/template only before the first file exists.
    await projectTx(pid, async (tx) => {
      const current = await tx.qdmsProcess.findUnique({ where: docKey(ctx) });
      if (
        current?.pending?.event?.eventId !== eventId ||
        current.pending.actorId !== ctx.actor ||
        current.fileHash ||
        current.stage !== 'preparing' ||
        (await tx.qdmsArtifact.count({ where: docKey(ctx) }))
      )
        return;
      await tx.qdmsProcess.update({
        where: docKey(ctx),
        data: {
          stage: 'control',
          pending: empty,
          sourceHash: null,
          versionLabel: null,
          templateId: null,
          verificationEvidence: empty,
          revision: { increment: 1 },
        },
      });
      await log(tx, ctx, 'PREPARATION_FAILED', { eventId });
    });
    throw error;
  }
}

const messages = {
  review: ['campaign_opened', 'Doküman gözden geçirmenize açıldı'],
  control: ['campaign_opened', 'Doküman kontrolünüze açıldı'],
  participants: ['campaign_opened', 'Doküman sürecine katılımcı olarak eklendiniz'],
  submit: ['approval_requested', 'Onayınıza bir doküman sunuldu'],
  approve: ['approval_completed', 'Doküman onaylandı. Yayımlayın.'],
  publish: ['approval_completed', 'Doküman yayımlandı'],
};

async function currentDelivery(tx, req, config, event, recovery) {
  const ctx = await loadContext(tx, req, config, true);
  const job = requireEvent(ctx, event.eventId, Boolean(recovery));
  const { flow, policy } = ctx;
  if (recovery && (recovery.operatorId !== ctx.actor || recovery.commandHash !== sha256(stable(job))))
    throw recoveryBlocked();
  if (stable({ ...event, artifact: null }) !== stable(job.event)) throw conflict();
  checkSelection(ctx, job.roster ?? selection(flow), job.action, Boolean(recovery));
  if (job.action === 'approve' && policy.requireSignature && !event.signatureAt) throw denied();
  if (['submit', 'approve', 'publish'].includes(job.action)) {
    if (
      stable(event.appendices ?? []) !== stable(eventAppendices(config.publicUrl, ctx.pid, flow.verificationEvidence))
    )
      throw changed();
    const artifact = event.artifact;
    if (
      !artifact ||
      artifact.sha256 !== flow.fileHash ||
      artifact.versionLabel !== flow.versionLabel ||
      !artifact.storagePath?.endsWith('/' + artifact.fileName) ||
      (job.action === 'publish' && artifact.storagePath !== flow.destination + '/' + artifact.fileName) ||
      (job.action === 'approve' && artifact.storagePath !== flow.storagePath)
    )
      throw changed();
    await fileAccess(tx, req, ctx, job.action);
  }
  return ctx;
}

async function acknowledge(tx, req, config, event, receipt, recovery) {
  const ctx = await currentDelivery(tx, req, config, event, recovery);
  const { flow, pid, actor, level, doc } = ctx;
  const job = flow.pending;
  const { action, roster } = job;
  if (!receipt?.taskId || (['approve', 'publish'].includes(action) && receipt.taskId !== flow.taskId)) throw conflict();
  if (action === 'submit' || action === 'approve') {
    await assertApprovable(tx, ctx, req);
    await verifySource(tx, req, ctx);
  }
  const change = {
    pending: empty,
    revision: { increment: 1 },
    stage: stagesAfter[action] ?? flow.stage,
    taskId: receipt.taskId,
    deadlineAt: null,
    clearanceLevel: level,
  };
  // Yükseltmeden önce sıraya alınmış gönderimin tarihi burada yazılır.
  if (action === 'review' && !flow.submittedAt) change.submittedAt = new Date();
  if (['review', 'control', 'participants'].includes(action)) {
    change.deadlineAt = new Date(receipt.deadlineAt);
    if (!receipt.deadlineAt || !Number.isFinite(change.deadlineAt.getTime())) throw conflict();
    if (action === 'participants') {
      if (+flow.deadlineAt !== +change.deadlineAt || receipt.taskId !== flow.taskId) throw conflict();
      Object.assign(change, roster);
    }
  }
  if (event.artifact) {
    const file = await checkedQdmsFile(tx, flow);
    if (file.fileName !== event.artifact.fileName) throw changed();
    change.storagePath = event.artifact.storagePath;
  }
  if (action === 'approve') {
    Object.assign(change, {
      approvedAt: new Date(),
      approvedBy: actor,
      signatureAt: event.signatureAt ? new Date(event.signatureAt) : null,
    });
  }
  if (action === 'approve' || action === 'submit') {
    const evidence = receiptProof({ ...flow, ...change });
    if (evidence) change.verificationEvidence = evidence;
  }
  if (action === 'publish') {
    await verifyQdmsBaseline(tx, flow);
    change.publishedAt = new Date();
  }
  await tx.qdmsProcess.update({ where: docKey(ctx), data: change });
  await log(tx, ctx, 'CONFIRMED', {
    action,
    eventId: event.eventId,
    taskId: receipt.taskId,
    stage: change.stage,
    deadlineAt: change.deadlineAt,
    baselineId: flow.baselineId,
    fileHash: flow.fileHash,
    ...(recovery ? { recovery } : {}),
    ...(roster ? { before: selection(flow), after: roster } : {}),
  });
  const previous = action === 'participants' ? (flow.stage === 'review' ? flow.reviewerIds : flow.controllerIds) : [];
  const recipients =
    action === 'publish' ? [doc.ownerId] : event.participants.map((p) => p.id).filter((id) => !previous.includes(id));
  const [type, title] = messages[action];
  await notify(tx, {
    type,
    title,
    projectId: pid,
    recipients,
    actorId: actor,
    actorName: ctx.user.name,
    allowSelf: true,
    clearanceLevel: level,
    body: doc.code,
    mailLine: title,
    target: { page: 'document', projectId: pid, documentId: doc.id },
    groupKey: 'qdms:' + event.eventId,
  });
}

async function deliver(req, ctx, services) {
  const { flow, pid, recovery } = ctx;
  const { action } = flow.pending;
  const event = { ...flow.pending.event };
  const file =
    action === 'submit'
      ? await prepareFile(req, ctx, services.render)
      : ['approve', 'publish'].includes(action)
        ? await checkedQdmsFile(prisma, flow)
        : null;
  if (file) {
    const config = services.configuration();
    if (!config.ready || ctx.level > config.maxClearance || config.target !== ctx.config.target) throw unavailable();
    const destination = action === 'publish' ? flow.destination : null;
    if (action === 'publish' && !config.destinations.includes(destination)) throw unavailable();
    const verifyOnly = action === 'approve';
    const expectedPath = verifyOnly ? flow.storagePath : destination ? destination + '/' + file.fileName : undefined;
    if (verifyOnly && !expectedPath) throw changed();
    if (recovery) {
      const artifact = {
        fileName: file.fileName,
        sha256: file.sha256,
        storagePath: expectedPath,
        versionLabel: flow.versionLabel,
      };
      await projectTx(pid, (tx) =>
        currentDelivery(tx, req, services.configuration(), { ...event, artifact }, recovery),
      );
    }
    const { storagePath } = await external(() => services.store({ ...file, destination, verifyOnly, expectedPath }));
    event.artifact = { fileName: file.fileName, sha256: file.sha256, storagePath, versionLabel: flow.versionLabel };
    // DAV beklenirken rol, hedef veya bekleyen kayıt değişmiş olabilir.
    await projectTx(pid, (tx) => currentDelivery(tx, req, services.configuration(), event, recovery));
  }
  const receipt = await external(() => services.send(event));
  await projectTx(pid, (tx) => acknowledge(tx, req, services.configuration(), event, receipt, recovery));
}

async function external(call) {
  try {
    return await call();
  } catch (error) {
    if (error?.code === 'QDMS_CONFLICT') {
      throw bad('Hedefte farklı bir dosya var. Konfigürasyon sorumlusuyla kaydı inceleyin.', 409, 'QDMS_CONFLICT');
    }
    throw bad('Dış sistem teyidi bekleniyor. Aynı işlemi tekrar deneyin.', 409, 'QDMS_RETRY_REQUIRED');
  }
}

// Boş bir Word dosyası yalnız satırları okununca anlaşılır. Okuma proje kilidinin dışındadır,
// sonuç yalnız okunan dosyanın özeti için geçerlidir. Okunamayan dosyada uyarı verilmez.
async function emptyWordHash(req, config) {
  const { pid, docId } = req.params;
  const word = await prisma.document.findFirst({
    where: { id: docId, projectId: pid, euroOfficeHash: { not: null } },
    select: { id: true },
  });
  if (!word) return null;
  const ctx = await loadContext(prisma, req, config);
  if (ctx.owner !== ctx.actor) throw denied();
  const { status, lines } = await officeLines(prisma, pid, ctx.doc, 'tr', Date.now() + 3000);
  return status === 'text' && !lines.length ? ctx.doc.euroOfficeHash : null;
}

const fileErrors = {
  QDMS_RECOVERY_BLOCKED:
    'The original publication could not be verified. Review the destination and event with the configuration team.',
  QDMS_RECOVERY_REASON: 'Provide only the revision and a recovery reason of up to 500 characters.',
  QDMS_FILE_MISMATCH: 'The stored file does not match the submission. Ask the configuration manager to review it.',
  QDMS_APPROVAL_MISMATCH: 'The approval record could not be verified. Ask the configuration manager to review it.',
  QDMS_SOURCE_CHANGED: 'The document source has changed since submission. Review the submitted version.',
  QDMS_INCOMPLETE: 'The approval file is incomplete. Review the document content and template.',
  QDMS_CONFLICT: 'A different file already exists at the destination. Contact the configuration manager.',
  QDMS_RETRY_REQUIRED: 'Confirmation is pending. Retry the same operation.',
  QDMS_TOO_LARGE: 'The approval file exceeds the 20 MiB limit.',
  QDMS_FILE_SIZE: 'The approval file is empty or exceeds the 20 MiB limit.',
  QDMS_NOT_READY: 'Check the integration settings and clearance limit.',
  QDMS_FORBIDDEN: 'You are not authorised to perform this action.',
  QDMS_REVISION_CONFLICT: 'The workflow has changed. Refresh the document and try again.',
  HIDDEN_CONTENT: 'Read access to the complete document and its linked content is required.',
  CMS_ALLOCATION_REQUIRED: 'Verify the CMS allocation for this document number.',
  TEMPLATE_NOT_FOUND: 'The template version could not be found. Check the selected template.',
};

function fileRoute(handler) {
  return wrap(async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (error?.code === 'WORD_PUBLICATION_INCOMPLETE' && req.acceptsLanguages('tr', 'en') === 'en')
        throw bad(publicationMessage(error.extra.missingFields, 'en'), error.status, error.code, error.extra);
      if (Object.hasOwn(fileErrors, error?.code) && req.acceptsLanguages('tr', 'en') === 'en')
        throw bad(fileErrors[error.code], error.status, error.code);
      throw error;
    }
  });
}

// Reuse the same clearance, model, participant and content checks as the UI.
// Only an explicit allowlist is returned to the service, never the local DTO.
export async function pilotProgress(db, cfg, docId) {
  const member = await db.projectMember.findFirst({
    where: { id: cfg.membershipId, projectId: cfg.projectId, userId: cfg.userId },
    select: { roleKey: true, user: { select: { roleKey: true } } },
  });
  if (!member) return null;
  const ctx = await workflowContext(
    db,
    {
      pid: cfg.projectId,
      docId,
      actor: cfg.userId,
      roleKey: member.roleKey ?? member.user.roleKey,
      clearanceLevel: cfg.level,
    },
    { localOnly: true },
    false,
    true,
  );
  const { flow, members, actor } = ctx;
  if (
    !flow?.localReview ||
    !members.has(actor) ||
    ![ctx.owner, ...flow.reviewerIds, ...flow.controllerIds, flow.approverId, flow.publisherId].includes(actor)
  )
    return null;
  const content = await captureLocalReviewContent(db, ctx);
  const status = reviewStatus(flow, content, members);
  const state = flow.localReview;
  const responses = status.roster.map((id) => ({
    userId: id,
    at: state.done?.[id]?.at ?? null,
    current: !!state.done?.[id] && !status.staleIds.includes(id),
  }));
  const progress = {
    responses,
    contentHash: content.hash,
    current: !status.staleIds.length && !status.invalidCopy && !status.needsReviewReturn,
    deadlinePassed: status.closed,
    openComments: (await notesFor(db, ctx)).filter((n) => !n.resolvedAt).length,
  };
  return { flow, progress };
}

// Only the authenticated GİTSİS member can replay their own receipt.
function localCommand(req, action, ctx) {
  // Passwords and signatures are never part of an idempotency record.
  const value = req.get('Idempotency-Key');
  if (value === undefined) return null;
  if (!/^[a-zA-Z0-9_:.-]{8,128}$/.test(value) || action === 'approve' || Object.hasOwn(req.body, 'password'))
    throw bad('Geçersiz işlem anahtarı.', 400, 'QDMS_INVALID_KEY');
  const key = sha256(stable([ctx.pid, ctx.doc.id, ctx.actor, value]));
  const digest = sha256(stable([action, req.body]));
  const previous = ctx.flow?.localReview?.receipts?.[key];
  if (previous && previous.digest !== digest)
    throw bad('Bu işlem anahtarı farklı bir istekle kullanıldı.', 409, 'QDMS_KEY_CONFLICT');
  return { key, digest, previous: previous?.receipt };
}

export function qdmsWorkflowRouter({
  configuration = () => ({ ...qdmsConfig(), target: qdmsTarget(), localOnly: true, enabled: false, ready: false }),
  render = renderQdmsDocx,
  store = storeQdmsFile,
  send = sendQdmsEvent,
} = {}) {
  const router = express.Router({ mergeParams: true });
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get(
    '/',
    wrap(async (req, res) => {
      res.json(await view(prisma, req, configuration()));
    }),
  );
  router.get(
    '/local/publications/:baselineId/file',
    fileRoute(async (req, res) => {
      const config = configuration();
      if (!config.localOnly) throw denied();
      const baselineId = assertUuid(req.params.baselineId);
      const file = await projectTx(req.params.pid, async (tx) => {
        const ctx = await loadContext(tx, req, config);
        await assertDocumentExport(tx, req, ctx.doc.id);
        return downloadWordPublication(tx, ctx, baselineId);
      });
      res.set('X-Content-Type-Options', 'nosniff');
      res.attachment(file.fileName).type('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.send(file.bytes);
    }),
  );
  router.get(
    '/file',
    fileRoute(async (req, res) => {
      const file = await projectTx(req.params.pid, async (tx) => {
        const ctx = await loadContext(tx, req, configuration(), false, true);
        if (!ctx.rights.canDownload) throw denied();
        await assertDocumentExport(tx, req, ctx.doc.id);
        await fileAccess(tx, req, ctx, 'download');
        return checkedQdmsFile(tx, ctx.flow);
      });
      res.set('X-Content-Type-Options', 'nosniff');
      res.attachment(file.fileName).type('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.send(file.bytes);
    }),
  );
  router.post(
    '/local/:action',
    fileRoute(async (req, res) => {
      const config = configuration();
      const { pid, action } = req.params;
      if (!config.localOnly) throw denied();
      if (!Number.isSafeInteger(req.body?.revision)) throw conflict();
      let signature = null;
      const emptyWord = action === 'review' && req.body.confirmEmpty !== true ? await emptyWordHash(req, config) : null;
      if (action === 'approve') {
        const ctx = await loadContext(prisma, req, config);
        checkRevision(ctx, req.body);
        if (!ctx.flow?.localReview || !reviewRights(ctx).canApprove) throw denied();
        signature = await authorizeSignedAction(prisma, {
          pid,
          userId: ctx.actor,
          meaning: 'approve',
          password: req.body.password,
          getDirectory: () => ldap.current(),
        });
      }
      const receipt = await projectTx(pid, async (tx) => {
        const ctx = await loadContext(tx, req, config, true);
        if (!ctx.flow) await assertReviewGuards(tx);
        const command = localCommand(req, action, ctx);
        if (command?.previous) return command.previous;
        const scoped = scopedRequest(req, ctx);
        return runLocalReview(
          tx,
          scoped,
          {
            ...ctx,
            command,
            destination: pilotDestination,
            guardTransition: () => guardTransition(tx, ctx),
            emptyWord: Boolean(emptyWord) && emptyWord === ctx.doc.euroOfficeHash,
          },
          action,
          signature,
          () => assertApprovable(tx, ctx, req),
        );
      });
      const result = await view(prisma, req, config);
      res.json(req.get('Idempotency-Key') ? { ...result, receipt } : result);
    }),
  );
  router.post(
    '/:action',
    fileRoute(async (req, res) => {
      if (configuration().localOnly) throw unavailable();
      const { pid, action } = req.params;
      if (!Object.hasOwn(permissions, action)) throw bad('Geçersiz işlem.', 404, 'QDMS_ACTION');
      if (!Number.isSafeInteger(req.body?.revision)) throw conflict();
      const config = configuration();
      const signature = await signatureFor(req, action, config);
      const command = await projectTx(pid, (tx) => reserve(tx, req, action, config, signature));
      if (command) {
        try {
          await deliver(req, command, { configuration, render, store, send });
        } catch (error) {
          // A missing response does not prove that the remote write failed.
          if (command.recovery) {
            await projectTx(pid, (tx) =>
              log(tx, command, 'RECOVERY_UNCONFIRMED', {
                ...command.recovery,
                eventId: command.flow.pending.event.eventId,
                code: Object.hasOwn(fileErrors, error?.code) ? error.code : 'QDMS_RECOVERY_BLOCKED',
              }),
            );
          }
          throw error;
        }
      }
      res.json(await view(prisma, req, config));
    }),
  );
  return router;
}
