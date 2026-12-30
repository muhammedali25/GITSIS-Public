import { createHash } from 'node:crypto';
import { withAccessScope } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { getModel, setCurrentModel } from './dataModel.js';
import { allowedTypes, userPermissions, permits } from './permissions.js';
import { fieldDiffs } from './documentRounds.js';
import { oversightMember } from './projectRoles.js';
import { inSpans, placementSpans } from './placementHistory.js';
import { richPlainText } from './richText.js';
import { wordDiff } from './wordDiff.js';
import { versionNumber } from './documentVersion.js';
import { commentHistory } from './documentHistoryComments.js';
import { ACTION_LABELS } from './auditLabels.js';
import { maskVersionSources } from './whatIfPublication.js';

const labels = {
  DOCUMENT_CREATE: 'Doküman oluşturuldu',
  DOCUMENT_UPDATE: 'Doküman bilgileri güncellendi',
  DOCUMENT_DUPLICATE: 'Doküman kopyalandı',
  DOCUMENT_REOPEN: 'Doküman yeniden açıldı',
  DOCUMENT_APPROVAL_SUBMIT: 'Onaya gönderildi',
  DOCUMENT_APPROVAL_DECISION: 'Onay kararı kaydedildi',
  DOCUMENT_APPROVAL_DECISION_WITHDRAW: 'Onay kararı geri çekildi',
  DOCUMENT_APPROVAL_COMPLETE: 'Onay tamamlandı',
  DOCUMENT_APPROVAL_WITHDRAW: 'Onay isteği geri çekildi',
  DOCUMENT_APPROVAL_RESUBMIT: 'Yeniden onaya gönderildi',
  DOCUMENT_APPROVAL_INVALIDATED: 'Onay geçerliliğini kaybetti',
  DOCUMENT_APPROVE: 'Doküman onaylandı',
  DOCUMENT_REVIEW_REVIEW: 'Gözden geçirme başlatıldı',
  DOCUMENT_REVIEW_EXTEND: 'Süre uzatıldı',
  DOCUMENT_REVIEW_SHARECHANGES: 'Değişiklikler paylaşıldı',
  DOCUMENT_REVIEW_FINISH: 'Katılım tamamlandı',
  DOCUMENT_REVIEW_RECHECK: 'Yeniden incelendi',
  DOCUMENT_REVIEW_CONTROL: 'Kontrole gönderildi',
  DOCUMENT_REVIEW_RETURN: 'Düzeltme için geri gönderildi',
  DOCUMENT_REVIEW_SUBMIT: 'Onaya iletildi',
  DOCUMENT_REVIEW_APPROVE: 'Doküman onaylandı',
  DOCUMENT_REVIEW_PUBLISH: 'Konfigürasyon kütüphanesine alındı',
  DOCUMENT_REVIEW_REVISE: 'Yeni revizyon açıldı',
  DOCUMENT_REVIEW_CANCEL: 'İnceleme iptal edildi',
  DOCUMENT_REVIEW_RESUBMIT: 'Yeniden gönderildi',
  DOCUMENT_REVIEW_WITHDRAW: 'Doküman geri çekildi',
  DOCUMENT_REVIEW_EDITCOMMENT: 'Yorum düzenlendi',
  DOCUMENT_REVIEW_ACCEPTTIME: ACTION_LABELS.DOCUMENT_REVIEW_ACCEPTTIME.tr,
  DOCUMENT_REVIEW_DECLINETIME: ACTION_LABELS.DOCUMENT_REVIEW_DECLINETIME.tr,
  DOCUMENT_REVIEW_REQUESTTIME: ACTION_LABELS.DOCUMENT_REVIEW_REQUESTTIME.tr,
  DOCUMENT_REVIEW_DELEGATECHECK: ACTION_LABELS.DOCUMENT_REVIEW_DELEGATECHECK.tr,
  DOCUMENT_REVIEW_REJECTFIX: ACTION_LABELS.DOCUMENT_REVIEW_REJECTFIX.tr,
  DOCUMENT_REVIEW_REPORTFIX: ACTION_LABELS.DOCUMENT_REVIEW_REPORTFIX.tr,
  DOCUMENT_CHANGE_ACCEPT: 'Değişiklik kabul edildi',
  DOCUMENT_CHANGE_REJECT: 'Değişiklik reddedildi',
  DOCUMENT_CHANGE_WITHDRAW: 'Değişiklik geri çekildi',
  DOCUMENT_DOWNLOAD: 'Doküman indirildi',
  EXPORT: 'Doküman dışa aktarıldı',
  NODE_ADD: 'İçerik eklendi',
  NODE_MOVE: 'İçerik taşındı',
  NODE_TRANSFER: 'İçerik dokümanlar arasında taşındı',
  NODE_PLACE: 'Madde yerleştirildi',
  NODE_DELETE: 'İçerik kaldırıldı',
  NODE_RESTORE: 'İçerik geri getirildi',
  NODE_PROMOTE: 'Metin maddeye dönüştürüldü',
  NODE_CONVERT: 'İçerik türü değiştirildi',
  NODE_UPDATE: 'Bölüm içeriği düzenlendi',
  NODE_REMOVE_PROPOSED: 'Kaldırma önerildi',
  DOCUMENT_RESTORE: 'Doküman geri getirildi',
  DOCUMENT_REVERT: 'Eski sürüme dönüldü',
  BASELINE_CREATE: 'Sürüm kaydedildi',
  BASELINE_SIGN: 'Sürüm imzalandı',
  BASELINE_SIGNED: 'İmzalar tamamlandı',
};
/** Yalnız uygulama ekranının etiketleri. Dış QDMS okuma ucunun metinleri değişmez. */
const screenLabels = {
  DOCUMENT_REVIEW_PUBLISH: 'Yayımlandı',
  DOCUMENT_REVIEW_RETURN: 'Düzeltme istendi',
  DOCUMENT_REVIEW_RESOLVE: 'Yorum çözüldü',
  DOCUMENT_REVISION: 'Yeni dosyayla güncellendi',
  DOCUMENT_REVISION_UNDO: 'Güncelleme geri alındı',
  NODE_DELETE: 'Dokümandan kaldırıldı',
  NODE_ITEM_TRASHED: 'Çöp kutusuna taşındı',
  NODE_RESTORE: 'Geri yüklendi',
  NODE_UNFILED_ON_RESTORE: 'Geri yüklendi, doküman dışında kaldı',
  RESTORE: 'Çöp kutusundan geri yüklendi',
};
const reviewActions = Object.keys(labels).filter((a) => a.startsWith('DOCUMENT_REVIEW_'));
const fieldNames = new Set([
  'ownerId',
  'documentNumber',
  'title',
  'code',
  'typeKey',
  'description',
  'versionLabel',
  'clearanceLevel',
  'workflowState',
  'status',
  'wordCover',
  'purposeKey',
  'cloudUrl',
  'componentId',
  'parentDocumentId',
  'heading',
  'body',
  'kind',
  'parentNodeId',
  'sortKey',
  'clauseNo',
  'attributes',
  'preconditions',
  'steps',
  'verificationMethod',
  'euroOfficeHash',
  'editorIds',
  'approverIds',
]);
function classify(action, fields, interactive) {
  if (fields.includes('ownerId')) return 'ownership';
  if (interactive && action.startsWith('DOCUMENT_REVISION')) return 'content';
  if (action === 'EXPORT' || action.endsWith('_DOWNLOAD')) return 'export';
  if (/^(NODE_|DOCUMENT_CHANGE|EURO_OFFICE)|_REVERT$|_RESTORE$/.test(action) || fields.includes('euroOfficeHash'))
    return 'content';
  if (
    /REVIEW|APPROV|BASELINE|QDMS|REOPEN|STATUS|WORKFLOW/.test(action) ||
    fields.some((f) => ['status', 'workflowState'].includes(f))
  )
    return 'approval';
  if (action.startsWith('DOCUMENT_')) return 'metadata';
  return 'other';
}
export const historyDigest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const categories = new Set(['content', 'metadata', 'comment', 'approval', 'ownership', 'export', 'other']);
const fold = (s) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
export function historyFilters(query, commentsOnly = false, interactive = false) {
  const { category, q = '', limit = '25', after, itemId } = query;
  if (
    Object.keys(query).some(
      (k) => !['limit', 'after', 'itemId'].includes(k) && (commentsOnly || !['category', 'q'].includes(k)),
    ) ||
    (itemId !== undefined && (typeof itemId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(itemId))) ||
    (category !== undefined && !categories.has(category)) ||
    typeof q !== 'string' ||
    q.length > (interactive ? 500 : 120) ||
    typeof limit !== 'string' ||
    !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit) ||
    (after !== undefined && (typeof after !== 'string' || !/^\d{1,15}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(after)))
  )
    return null;
  return { category, term: fold(q.trim()), limit: Number(limit), after, itemId };
}

// Display only the current, readable placement. A label is not evidence of a former title.
const excerpt = (value) => {
  const clean = String(value ?? '')
    .replace(/\s+/gu, ' ')
    .trim();
  return clean.length > 100 ? clean.slice(0, 99) + '…' : clean;
};
const plain = (html) => richPlainText(String(html ?? '').replace(/<img\b[^>]*>/gi, ''));
const parse = (raw) => {
  try {
    return JSON.parse(raw || 'null');
  } catch {
    return null;
  }
};
function placementLabel(node) {
  const item = node?.requirement ?? node?.testCase;
  if (item) return [item.text_id, excerpt(item.title)].filter(Boolean).join(' · ');
  if (node?.kind === 'heading') return ['Başlık', excerpt(node.heading)].filter(Boolean).join(' · ');
  return node?.kind === 'text' ? 'Metin' : '';
}

function ownerRef(value) {
  try {
    const id = JSON.parse(value)?.ownerId;
    return id === null || (typeof id === 'string' && id.length > 0 && id.length <= 128) ? id : undefined;
  } catch {
    return undefined;
  }
}

function describe(event, names) {
  const parts = [event.summary];
  if (event.owners) {
    const [before, after] = event.owners.map((id) => (id === null ? 'Atanmamış' : names.get(id)));
    if (before && after) parts.push(before + ' → ' + after);
  }
  if (event.parentPreview) {
    const name = names.get(event.parentPreview.actorId);
    parts.push([name, '“' + event.parentPreview.text + '”'].filter(Boolean).join(' ') + ' →');
  }
  if (event.preview) parts.push('“' + event.preview + '”');
  return parts.join(' · ');
}

/** Ekranın ek alanları. Boş olan alan yanıta girmez. `_ref` ve `_level` iç değerdir, addChanges siler. */
const DETAIL_FIELDS = [
  'item',
  'code',
  'name',
  'currentName',
  'removed',
  'partial',
  'move',
  'transfer',
  'bulkKey',
  'failed',
  'fileReverted',
  '_ref',
  '_level',
];
function details(event, names) {
  const out = Object.fromEntries(DETAIL_FIELDS.filter((key) => event[key]).map((key) => [key, event[key]]));
  // Ekran cümleyi kendi dilinde kurar. `summary` arama ve döküm içindir.
  if (event.preview) out.quote = event.preview;
  if (event.parentPreview)
    out.replyTo = { name: names.get(event.parentPreview.actorId) ?? null, text: event.parentPreview.text };
  if (event.owners) {
    const [from, to] = event.owners.map((id) => (id === null ? null : names.get(id)));
    if (from !== undefined && to !== undefined) out.owners = { from, to };
  }
  return out;
}

// A global event ID gives a deterministic secondary order even for an entire
// transaction sharing one timestamp. Never serialize a raw audit payload.
function present(event, names, docId, interactive) {
  return {
    id: historyDigest(event.id),
    at: event.at,
    action: event.action,
    category: event.category,
    summary: describe(event, names),
    ...(event.reason ? { reason: event.reason } : {}),
    actor: names.get(event.actorId) ?? null,
    documentId: docId,
    version: event.version ?? null,
    fields: event.fields ?? [],
    threadId: event.threadId ?? null,
    commentId: event.commentId ?? null,
    parentCommentId: event.parentCommentId ?? null,
    ...(event.placed ? { nodeId: event.nodeId ?? null, itemId: event.itemId ?? null } : {}),
    ...(interactive ? details(event, names) : {}),
  };
}
export function historyPage(rows, { limit, after }, binding, dateKey) {
  const boundary = after?.split('.');
  const items = boundary
    ? rows.filter((row) => {
        const time = +row[dateKey];
        return time < Number(boundary[0]) || (time === Number(boundary[0]) && row.id < boundary[1]);
      })
    : rows;
  items.sort((a, b) => b[dateKey] - a[dateKey] || (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));
  const more = items.length > limit;
  if (more) items.length = limit;
  const tail = items.at(-1);
  return { items, nextAfter: more ? [+tail[dateKey], tail.id, binding].join('.') : null };
}
function eventPage(events, names, docId, params, binding, interactive) {
  const { term, category } = params;
  const items = [];
  for (const event of events) {
    if (category && category !== event.category) continue;
    const row = present(event, names, docId, interactive);
    if (
      term &&
      !fold([row.summary, row.actor, row.action, row.version, ...row.fields, row.reason].join(' ')).includes(term)
    )
      continue;
    items.push(row);
  }
  return historyPage(items, params, binding, 'at');
}
function fromAudit(row, version, interactive = false) {
  const { action } = row;
  const fields = (row.field || '').split(',').filter((f) => fieldNames.has(f));
  const category = classify(action, fields, interactive);
  let summary =
    (interactive && screenLabels[action]) ||
    (labels[action] ??
      {
        content: 'İçerik değişti',
        metadata: 'Doküman bilgileri değişti',
        approval: 'Süreç güncellendi',
        export: 'Dışa aktarıldı',
        other: 'Doküman işlemi kaydedildi',
      }[category]);
  if (category === 'ownership') summary = 'Doküman sahipliği değişti';
  else if (fields.includes('purposeKey')) summary = 'Doküman şablonu uygulandı';
  else if (fields.includes('wordCover')) summary = 'Kapak bilgileri güncellendi';
  else if (fields.includes('euroOfficeHash')) summary = 'Ofis dokümanı kaydedildi';
  return { id: 'audit:' + row.id, at: row.createdAt, actorId: row.actor, action, category, fields, summary, version };
}

export function visibleNodes(cfg, perms, documentId) {
  const allowed = (entity) => ({
    projectId: cfg.projectId,
    clearanceLevel: { lte: cfg.level },
    deletedAt: null,
    type: { in: allowedTypes(perms, 'read', entity) },
  });
  return {
    projectId: cfg.projectId,
    documentId,
    clearanceLevel: { lte: cfg.level },
    AND: [
      { OR: [{ requirementId: null }, { requirement: allowed('requirement') }] },
      { OR: [{ testCaseId: null }, { testCase: allowed('testcase') }] },
    ],
  };
}

/** Olay, yerleşimin bu dokümanda durduğu bir aralıkta mı? Aralığı bilinmeyen yerleşimde oluşturma anı sınırdır. */
function within(ctx, node, at, slack = 0) {
  const placed = ctx.spans.get(node.id);
  if (!placed) return at >= node.createdAt;
  return inSpans(placed.spans, at) || (slack > 0 && inSpans(placed.spans, new Date(+at + slack)));
}
/** Sürüm satırının saati veritabanından, denetim satırınınki uygulamadan gelir. */
const CLOCK_SLACK = 5000;

const REMOVALS = ['NODE_DELETE', 'NODE_ITEM_TRASHED'];
const STRUCTURE = new Set([
  ...REMOVALS,
  'NODE_RESTORE',
  'NODE_UNFILED_ON_RESTORE',
  'NODE_MOVE',
  'NODE_TRANSFER',
  'RESTORE',
]);
const TOP = { kind: 'top' };

/** Kayıttaki içerikler. Ham JSON dışarı çıkmaz, yalnız ad, kod ve kısa metin alınır. */
function structureEntries(row, ctx, hiddenRows) {
  const old = parse(row.oldValue);
  const back = parse(row.newValue);
  const list = Array.isArray(old)
    ? old.filter((x) => x && typeof x === 'object' && x.id)
    : [old?.nodeId, ...(back?.moved ?? []), ...(back?.recreated ?? [])]
        .filter((id) => typeof id === 'string')
        .map((id) => ({ id, bare: true }));
  const ids = new Set(list.map((x) => x.id));
  let partial = false;
  const seen = [];
  for (const raw of list) {
    let x = raw;
    if (x.redacted)
      x = hiddenRows
        .filter((h) => h.action === row.action && Math.abs(h.createdAt - row.createdAt) < CLOCK_SLACK)
        .flatMap((h) => parse(h.oldValue) ?? [])
        .find((h) => h?.id === raw.id);
    // Aralığı kurulamayan içerik okuyana kapalıdır, varlığı ancak "ayrıntı eksik" diye anlaşılır.
    const placed = x && ctx.spans.get(x.id);
    if (!placed || (x.clearanceLevel ?? 1) > ctx.level) {
      partial = true;
      continue;
    }
    seen.push({ ...x, placed, root: !ids.has(raw.parentNodeId ?? x.parentNodeId) });
  }
  return { list: seen, partial };
}

/** Olayın içeriği: hangi yerleşim, hangi maddeler, kaldırılanların listesi, taşımanın iki ucu. */
function structureDetail(row, ctx, hiddenRows) {
  if (row.action === 'NODE_MOVE') {
    const [from, to] = [parse(row.oldValue), parse(row.newValue)];
    if (!from || !to || !('parentNodeId' in from)) return {};
    return { moveIds: [from.parentNodeId ?? null, to.parentNodeId ?? null] };
  }
  if (row.action === 'NODE_TRANSFER') return { transferCodes: [row.oldValue, row.newValue] };
  if (row.action === 'RESTORE') return {};
  const { list, partial } = structureEntries(row, ctx, hiddenRows);
  const roots = list.filter((x) => x.root);
  const root = roots.length === 1 ? roots[0] : null;
  const removed = REMOVALS.includes(row.action)
    ? list.map((x) => ({
        code: x.code ?? null,
        name: excerpt(x.title ?? x.heading) || null,
        text: x.body ? plain(x.body).replace(/\s+/gu, ' ').trim().slice(0, 200) || null : null,
        kind: x.kind ?? x.placed.kind,
      }))
    : null;
  return {
    ...(root ? { nodeId: root.id, entry: root.bare ? null : root } : {}),
    itemIds: list.flatMap((x) => [x.id, x.placed.itemId]).filter(Boolean),
    level: Math.max(1, ...list.map((x) => Math.max(x.clearanceLevel ?? 1, x.placed.level))),
    ...(removed?.length ? { removed } : {}),
    ...(partial ? { partial: true } : {}),
  };
}

async function versionEvents(db, ctx) {
  // Membership is tied to a placement. Never project a requirement's old life in
  // a different document into the current one. A transfer keeps the placement row,
  // so the span is the proof of location.
  const { projectId, docId, level, placements: nodes } = ctx;
  // Aynı madde kaldırılıp yeniden konmuşsa iki yerleşimi olabilir.
  const placements = new Map();
  for (const n of nodes) {
    const key = n.requirementId ? 'requirement:' + n.requirementId : n.testCaseId ? 'testcase:' + n.testCaseId : null;
    if (key) placements.set(key, [...(placements.get(key) ?? []), n]);
  }
  const stamps = await db.itemVersion.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      version: { gt: 1 },
      OR: [
        { itemKind: 'requirement', itemId: { in: nodes.map((n) => n.requirementId).filter(Boolean) } },
        { itemKind: 'testcase', itemId: { in: nodes.map((n) => n.testCaseId).filter(Boolean) } },
      ],
    },
    select: {
      id: true,
      itemKind: true,
      itemId: true,
      changedAt: true,
      changedBy: true,
      version: true,
      revertedFromVersion: true,
      ...(ctx.interactive
        ? { changeNote: true, changeProposalId: true, changeRequestId: true, clearanceLevel: true }
        : {}),
    },
  });
  // Match the item history disclosure rules before either showing or searching notes.
  if (ctx.interactive) await maskVersionSources(db, projectId, stamps);
  return stamps.flatMap((v) => {
    const n = placements.get(v.itemKind + ':' + v.itemId)?.find((x) => within(ctx, x, v.changedAt));
    if (!n) return [];
    const code = (n.requirement ?? n.testCase).text_id;
    const kind = v.itemKind === 'requirement' ? 'Gereksinim' : 'Test';
    const summary =
      kind +
      ' · ' +
      code +
      ' · ' +
      (v.revertedFromVersion ? 'Önceki içerik geri getirildi' : 'İçerik güncellendi') +
      ' (v' +
      v.version +
      ')';
    return [
      {
        id: 'version:' + v.id,
        documentId: docId,
        at: v.changedAt,
        actorId: v.changedBy,
        category: 'content',
        action: 'ITEM_REVISION',
        nodeId: n.id,
        reason: ctx.interactive ? v.changeNote : null,
        ...(ctx.interactive
          ? {
              item: { kind: v.itemKind, version: v.version, reverted: Boolean(v.revertedFromVersion) },
              _ref: { kind: v.itemKind, id: v.itemId, version: v.version },
              _level: v.clearanceLevel,
            }
          : {}),
        summary,
      },
    ];
  });
}

async function auditEvents(db, ctx) {
  const { projectId, docId, level, placements: nodes, canSeeProcess, interactive } = ctx;
  const shots = await db.projectSnapshot.findMany({
    where: { projectId, documentId: docId, scope: 'document', clearanceLevel: { lte: level } },
    select: { id: true, documentVersionLabel: true },
  });
  const versions = new Map(
    shots.map((s) => [s.id, s.documentVersionLabel ? versionNumber(s.documentVersionLabel) : null]),
  );
  const placements = new Map(nodes.map((n) => [n.id, n]));
  // The immutable placement version is the proof of location for a removed
  // narrative block. Never infer its document from a mutable title or code.
  const removed = await db.$queryRaw`
    SELECT v."itemId", min(v."changedAt") AS since
    FROM "ItemVersion" v
    WHERE v."itemKind"='documentNode' AND v."projectId"=${projectId} AND v."clearanceLevel"<=${level}
      AND v.data->>'documentId'=${docId} AND v.data->>'kind' IN ('text','heading')
      AND v.data->>'requirementId' IS NULL AND v.data->>'testCaseId' IS NULL
      AND NOT EXISTS (SELECT 1 FROM "DocumentNode" n WHERE n.id=v."itemId")
      AND NOT EXISTS (SELECT 1 FROM "ItemVersion" x WHERE x."itemId"=v."itemId"
        AND x."projectId"=v."projectId" AND x."itemKind"='documentNode'
        AND (x.data->>'documentId' IS DISTINCT FROM ${docId} OR x."clearanceLevel">${level}
          OR x.data->>'requirementId' IS NOT NULL OR x.data->>'testCaseId' IS NOT NULL))
    GROUP BY v."itemId"`;
  for (const n of removed)
    if (!placements.has(n.itemId)) placements.set(n.itemId, { id: n.itemId, createdAt: n.since });
  const itemIds = interactive ? nodes.flatMap((n) => [n.requirementId, n.testCaseId]).filter(Boolean) : [];
  const rows = await db.auditLog.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      OR: [
        { entityType: 'spec-document', entityId: docId },
        { entityType: 'document', entityId: docId, action: 'EXPORT' },
        { entityType: 'document-node', entityId: { in: [...placements.keys()] } },
        ...(interactive
          ? [
              {
                entityType: { in: ['requirement', 'testcase'] },
                entityId: { in: itemIds },
                action: { in: ['NODE_TRANSFER', 'RESTORE'] },
              },
            ]
          : []),
        {
          entityType: 'snapshot',
          entityId: { in: [...versions.keys()] },
          action: {
            in: [
              'BASELINE_CREATE',
              'BASELINE_SIGN',
              'BASELINE_SIGNED',
              'DOCUMENT_REVERT',
              'DOCUMENT_RESTORE',
              'EXPORT',
            ],
          },
        },
      ],
    },
    select: {
      id: true,
      entityId: true,
      entityType: true,
      field: true,
      createdAt: true,
      actor: true,
      action: true,
      ...(ctx.interactive ? { reason: true, clearanceLevel: true } : {}),
    },
  });
  const structure = new Map();
  let hiddenRows = [];
  if (interactive) {
    const ids = rows.filter((row) => STRUCTURE.has(row.action)).map((row) => row.id);
    const values = ids.length
      ? await db.auditLog.findMany({
          where: { projectId, clearanceLevel: { lte: level }, id: { in: ids } },
          select: { id: true, oldValue: true, newValue: true },
        })
      : [];
    for (const row of values) structure.set(row.id, row);
    // Dokümanın düzeyini aşan içeriğin ayrıntısı ayrı satırdadır (documentRounds.writeRemovalAuditTx).
    hiddenRows = await db.auditLog.findMany({
      where: {
        projectId,
        clearanceLevel: { lte: level },
        action: { in: REMOVALS },
        entityId: null,
        field: 'documentId',
        newValue: docId,
      },
      select: { action: true, createdAt: true, oldValue: true },
    });
  }
  const events = [];
  // Map only the two owner references, never return raw audit JSON or messages.
  const changes = rows.filter(
    (row) =>
      row.entityType === 'spec-document' &&
      row.action === 'DOCUMENT_UPDATE' &&
      row.field?.split(',').includes('ownerId'),
  );
  const owners = new Map();
  if (changes.length) {
    const transfers = await db.auditLog.findMany({
      where: { projectId, entityId: docId, clearanceLevel: { lte: level }, id: { in: changes.map((e) => e.id) } },
      select: { id: true, oldValue: true, newValue: true },
    });
    for (const row of transfers) {
      const pair = [ownerRef(row.oldValue), ownerRef(row.newValue)];
      if (!pair.includes(undefined) && pair[0] !== pair[1]) owners.set(row.id, pair);
    }
  }
  // Dosyanın eski bir kaydına dönüş (euroOffice.js revert) ayrı bir işlem kodu taşımaz.
  const files = interactive ? rows.filter((r) => r.field === 'euroOfficeHash').map((r) => r.id) : [];
  const returned = files.length
    ? await db.auditLog.findMany({
        where: { projectId, id: { in: files }, message: { endsWith: 'tarihli kayda döndürüldü.' } },
        select: { id: true },
      })
    : [];
  const fileReturns = new Set(returned.map((r) => r.id));
  const extra = await db.auditLog.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      entityId: docId,
      OR: [
        { action: 'EXPORT', entityType: { in: ['document', 'spec-document'] } },
        ...(canSeeProcess
          ? [
              {
                entityType: 'spec-document',
                action: { in: reviewActions },
              },
            ]
          : []),
      ],
    },
    select: { id: true, newValue: true },
  });
  const metadata = new Map();
  for (const row of extra) {
    let record;
    try {
      record = JSON.parse(row.newValue);
    } catch {
      continue;
    }
    if (record?.documentId === docId && (record.projectId == null || record.projectId === projectId))
      metadata.set(row.id, record);
  }
  // Older Word/HTML exports used the snapshot as entityId or left it null.
  // Require a precise document match and a visible snapshot when one exists.
  const legacy = await db.auditLog.findMany({
    where: {
      projectId,
      clearanceLevel: { lte: level },
      entityType: 'document',
      action: 'EXPORT',
      newValue: { contains: docId },
      OR: [{ entityId: null }, { entityId: { in: [...versions.keys()] } }],
    },
    select: { id: true, entityId: true, field: true, createdAt: true, actor: true, action: true, newValue: true },
  });
  for (const row of legacy) {
    let payload;
    try {
      payload = JSON.parse(row.newValue);
    } catch {
      continue;
    }
    if (payload?.documentId !== docId || (payload.baselineId ?? null) !== row.entityId) continue;
    const item = fromAudit(row, versions.get(row.entityId));
    if (payload.completed === false) {
      item.summary = 'Dışa aktarım tamamlanamadı';
      item.failed = true;
    }
    events.push(item);
  }
  for (const row of rows) {
    const noteEdit = interactive && row.action === 'DOCUMENT_REVIEW_EDITCOMMENT';
    if (!noteEdit && /COMMENT|THREAD_|^DOCUMENT_REVIEW_(RESOLVE|REOPEN)$/.test(row.action)) continue;
    if (!/^[A-Z0-9_]{1,80}$/.test(row.action)) continue;
    if (!canSeeProcess && /^(?:QDMS_|DOCUMENT_REVIEW_|DOCUMENT_CHANGE_|DOCUMENT_APPROV)/.test(row.action)) continue;
    const values = structure.get(row.id);
    const itemRow = row.entityType === 'requirement' || row.entityType === 'testcase';
    if (row.action === 'NODE_TRANSFER' && interactive) {
      if (!values || (values.oldValue !== ctx.doc.code && values.newValue !== ctx.doc.code)) continue;
    } else if (row.action === 'RESTORE') {
      // Yalnız bu dokümandaki yerine dönen madde. Dışarıda kalanın kendi satırı vardır.
      if (parse(values?.newValue)?.unfiledFrom) continue;
      const back = nodes.find(
        (n) =>
          (n.requirementId ?? n.testCaseId) === row.entityId &&
          ctx.spans.get(n.id)?.spans.some((s) => Math.abs(s.from - row.createdAt) < CLOCK_SLACK),
      );
      if (!back) continue;
    } else if (
      row.entityType === 'document-node' &&
      !within(ctx, placements.get(row.entityId), row.createdAt, CLOCK_SLACK)
    )
      continue;
    const meta = metadata.get(row.id);
    // Yorumun bölümü okuyana kapalıysa veya artık dokümanda değilse düzenlendiği de söylenmez.
    if (noteEdit && !(meta && (meta.nodeId == null || ctx.visibleNodes.some((n) => n.id === meta.nodeId)))) continue;
    const version =
      typeof meta?.versionLabel === 'string' && /^(?:[A-Z]{1,3}|\d{1,12}\.\d{1,12})$/.test(meta.versionLabel)
        ? versionNumber(meta.versionLabel)
        : null;
    const item = fromAudit(row, row.entityType === 'snapshot' ? versions.get(row.entityId) : version, interactive);
    // Only the dedicated reason on an already visible event. Revision import
    // payloads have their own reader projection and may be redacted.
    if (
      ctx.interactive &&
      row.action !== 'DOCUMENT_REVISION' &&
      (row.entityType === 'document-node' || itemRow || canSeeProcess)
    )
      item.reason = row.reason;
    // Süreçten geçen sürümü yayımlayan kaydeder. Süreci göremeyen kişi onun adını buradan da okumaz.
    if (ctx.managed && !canSeeProcess && row.action === 'BASELINE_CREATE') item.actorId = null;
    if (row.entityType === 'document-node') item.nodeId = row.entityId;
    if (noteEdit) Object.assign(item, { category: 'comment', nodeId: meta.nodeId ?? null });
    if (interactive) {
      // Word ve PDF satırı isteğin derecesiyle saklanır (db.js). Döküm damgasına dosyanın kendi damgası katılır.
      item._level = row.action === 'EXPORT' && isValidClearanceLevel(meta?.marking) ? meta.marking : row.clearanceLevel;
      if (itemRow) {
        item.nodeId = nodes.find((n) => (n.requirementId ?? n.testCaseId) === row.entityId)?.id;
        item.itemIds = [row.entityId];
        item.category = 'content';
      }
      if (values) {
        const { level: inner = 1, ...detail } = structureDetail({ ...row, ...values }, ctx, hiddenRows);
        Object.assign(item, detail, { _level: Math.max(item._level, inner) });
      }
      if (row.action === 'NODE_UPDATE') item._ref = { kind: 'documentNode', id: row.entityId, at: row.createdAt };
      if (row.action === 'DOCUMENT_UPDATE' && row.field?.split(',').some((f) => f in documentFields))
        item._ref = { kind: 'document', id: row.id };
    }
    if (fileReturns.has(row.id)) {
      item.summary = 'Dosya eski bir kayda döndürüldü';
      item.fileReverted = true;
    }
    if (owners.has(row.id)) item.owners = owners.get(row.id);
    if (row.action === 'EXPORT' && meta?.completed === false) {
      item.summary = 'Dışa aktarım tamamlanamadı';
      item.failed = true;
    }
    events.push(item);
  }
  return events;
}

const documentFields = { title: 'Başlık', code: 'Kod', versionLabel: 'Sürüm' };

/**
 * İçeriğin olay anındaki adı, sürüm satırlarından. Adlar tek sorguyla okunur.
 * O andaki sürüm okuyana kapalıysa ad ve kod boş döner, bugünkü ad onun yerine yazılmaz.
 */
async function nameBook(db, { projectId, level }, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  const rows = list.length
    ? await db.$queryRaw`
        SELECT "itemId", "changedAt", version, "clearanceLevel", "clearanceLevel" > ${level} AS closed,
               data ->> 'text_id' AS code, data ->> 'title' AS title, data ->> 'heading' AS heading
          FROM "ItemVersion" WHERE "projectId" = ${projectId} AND "itemId" = ANY(${list}::text[])
         ORDER BY "itemId", version`
    : [];
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.itemId)) byId.set(row.itemId, []);
    byId.get(row.itemId).push(row);
  }
  return (id, at) => {
    const versions = byId.get(id);
    if (!versions) return null;
    const row = versions.findLast((v) => v.changedAt <= at) ?? versions[0];
    return row.closed ? { closed: true } : { ...row, name: row.title ?? row.heading ?? '' };
  };
}

/** Olaya o günkü adı, taşımanın iki ucunu ve karşı dokümanın kodunu yazar. */
async function nameEvents(db, ctx, events, visible) {
  const book = await nameBook(
    db,
    ctx,
    events.flatMap((e) => {
      const n = visible.get(e.nodeId);
      return [n?.requirementId, n?.testCaseId, e.nodeId, ...(e.moveIds ?? [])];
    }),
  );
  const codes = [...new Set(events.flatMap((e) => e.transferCodes ?? []).filter(Boolean))];
  const readable = new Map(
    codes.length
      ? (
          await db.document.findMany({
            where: { projectId: ctx.projectId, code: { in: codes }, clearanceLevel: { lte: ctx.level } },
            select: { code: true, clearanceLevel: true },
          })
        ).map((d) => [d.code, d.clearanceLevel])
      : [],
  );
  const section = (id, at) => {
    if (!id) return TOP;
    const placed = ctx.spans.get(id);
    const then = placed && book(id, at);
    if (!then?.name) return { kind: 'other' };
    return { kind: 'section', name: excerpt(then.name), level: Math.max(placed.level, then.clearanceLevel) };
  };
  for (const e of events) {
    const raise = (value) => (e._level = Math.max(e._level ?? 1, value ?? 1));
    if (e.moveIds) {
      const [from, to] = e.moveIds.map((id) => {
        const { level, ...end } = section(id, e.at);
        raise(level);
        return end;
      });
      e.move = { from, to };
    }
    if (e.transferCodes) {
      for (const code of e.transferCodes) raise(readable.get(code));
      e.transfer = {
        from: readable.has(e.transferCodes[0]) ? e.transferCodes[0] : null,
        to: readable.has(e.transferCodes[1]) ? e.transferCodes[1] : null,
      };
    }
    const n = visible.get(e.nodeId);
    if (!n) continue;
    e.placed = ctx.spans.get(n.id)?.live !== false;
    e.itemId = n.requirementId ?? n.testCaseId ?? null;
    const item = n.requirement ?? n.testCase;
    const then = book(e.itemId ?? n.id, e.at);
    raise(ctx.spans.get(n.id)?.level);
    if (then?.closed) continue;
    raise(then?.clearanceLevel);
    // Kaldırma satırı içeriğin o andaki adını kendisi taşır.
    e.code = e.entry?.code ?? then?.code ?? item?.text_id ?? null;
    const now = excerpt(item ? item.title : n.heading);
    e.name = excerpt(e.entry ? (e.entry.title ?? e.entry.heading) : then ? then.name : now) || null;
    if (e.placed && now && e.name && now !== e.name) e.currentName = now;
    const label =
      item || e.itemId ? [e.code, e.name] : ({ heading: ['Başlık', e.name], text: ['Metin'] }[n.kind] ?? []);
    if (e.action !== 'ITEM_REVISION') e.summary = [e.summary, ...label.filter(Boolean)].join(' · ');
  }
  for (const e of events) if (e.action === 'DOCUMENT_REVIEW_RESOLVE') e.summary = screenLabels.DOCUMENT_REVIEW_RESOLVE;
  bulkKeys(events);
}

const BULK_NOTE = /^(?:Toplu değiştirme:|Bulk replace:)/;
/** "Tümünü Değiştir" ile yazılan ardışık kayıtlar ekranda tek satırda toplanır. */
function bulkKeys(events) {
  const open = new Map();
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    if (!e.reason || !BULK_NOTE.test(e.reason)) continue;
    const key = JSON.stringify([e.actorId, e.reason]);
    const last = open.get(key);
    e.bulkKey = last && e.at - last.at < 60000 ? last.id : historyDigest(['bulk', e.id]);
    open.set(key, { at: e.at, id: e.bulkKey });
  }
}

/**
 * Yalnız dönen sayfanın satırlarına alan farkını ekler ve iç alanları siler.
 * @returns {Promise<number>} sayfadaki bütün bilginin en yüksek gizlilik düzeyi
 */
async function addChanges(db, ctx, items, namesOnly) {
  // Dökümde satır çoktur: sorgu parçalara bölünür, metin farkı değil yalnız alan adı çıkarılır.
  let highest = 1;
  for (let i = 0; i < items.length; i += 200)
    highest = Math.max(highest, await addPageChanges(db, ctx, items.slice(i, i + 200), namesOnly));
  return highest;
}

async function addPageChanges(db, { projectId, level, docId }, items, namesOnly) {
  let highest = Math.max(1, ...items.map((row) => row._level ?? 1));
  const rows = items.filter((row) => row._ref);
  const ids = [...new Set(rows.filter((r) => r._ref.kind !== 'document').map((r) => r._ref.id))];
  const versions = ids.length
    ? await db.itemVersion.findMany({
        where: { projectId, itemId: { in: ids }, clearanceLevel: { lte: level } },
        select: { itemKind: true, itemId: true, version: true, changedAt: true },
        orderBy: { version: 'asc' },
      })
    : [];
  const wanted = [];
  for (const row of rows) {
    const { kind, id, version, at } = row._ref;
    if (kind === 'document') continue;
    const own = versions.filter((v) => v.itemKind === kind && v.itemId === id);
    const target = version ?? own.findLast((v) => v.changedAt <= at)?.version;
    row._pair = target ? [target - 1, target] : [];
    wanted.push(...row._pair.map((v) => ({ itemKind: kind, itemId: id, version: v })));
  }
  const data = wanted.length
    ? await db.itemVersion.findMany({
        where: { projectId, clearanceLevel: { lte: level }, OR: wanted },
        select: { itemKind: true, itemId: true, version: true, data: true, clearanceLevel: true },
      })
    : [];
  highest = Math.max(highest, ...data.map((d) => d.clearanceLevel));
  const audits = rows.filter((r) => r._ref.kind === 'document').map((r) => r._ref.id);
  const records = audits.length
    ? await db.auditLog.findMany({
        where: { projectId, entityId: docId, clearanceLevel: { lte: level }, id: { in: audits } },
        select: { id: true, oldValue: true, newValue: true },
      })
    : [];
  for (const row of rows) {
    const { kind, id } = row._ref;
    if (kind === 'document') {
      const record = records.find((r) => r.id === id);
      const [before, after] = [parse(record?.oldValue) ?? {}, parse(record?.newValue) ?? {}];
      row.changes = Object.keys(documentFields)
        .filter((f) => (typeof before[f] === 'string' || typeof after[f] === 'string') && before[f] !== after[f])
        .map((f) => ({
          field: f,
          label: documentFields[f],
          ...(namesOnly || {
            ops: wordDiff(before[f] ?? '', after[f] ?? '', { html: false }).ops.map(({ op, text }) => ({ op, text })),
          }),
        }));
    } else {
      const [before, after] = row._pair.map(
        (v) => data.find((d) => d.itemKind === kind && d.itemId === id && d.version === v)?.data,
      );
      if (before && after) row.changes = fieldDiffs(kind, before, after, { namesOnly });
      else row.partial = true;
    }
    if (!row.changes?.length) delete row.changes;
  }
  for (const row of items) {
    delete row._ref;
    delete row._pair;
    delete row._level;
  }
  return highest;
}

/**
 * Kişinin bütününü okuyabildiği dokümanların kimlikleri. Sorgu sayısı doküman sayısıyla artmaz.
 * `cfg.oversight`: üyeliği olmayan Yönetici. Dış okuma ucu bu bayrağı hiç vermez.
 */
export async function readableDocuments(db, docs, cfg, perms) {
  if (!(cfg.membershipId || cfg.oversight === true)) return new Set();
  const ids = docs
    .filter((doc) => doc.projectId === cfg.projectId && (doc.clearanceLevel ?? 1) <= cfg.level)
    .map((doc) => doc.id);
  if (!ids.length) return new Set();
  const closed = await db.$queryRaw`
    SELECT DISTINCT n."documentId" AS id
      FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId" AND r."deletedAt" IS NULL
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId" AND t."deletedAt" IS NULL
     WHERE n."documentId" = ANY(${ids}::text[])
       AND (GREATEST(n."clearanceLevel", r."clearanceLevel", t."clearanceLevel") > ${cfg.level}
         OR (n.kind IN ('requirement', 'testItem')
           AND ((r.id IS NOT NULL AND NOT r.type = ANY(${allowedTypes(perms, 'read', 'requirement')}::text[]))
             OR (t.id IS NOT NULL AND NOT t.type = ANY(${allowedTypes(perms, 'read', 'testcase')}::text[])))))`;
  const hidden = new Set(closed.map((row) => row.id));
  return new Set(ids.filter((id) => !hidden.has(id)));
}

/** Dokümanın süreci yalnız bütününü okuyabilen kişiye açıktır. */
export const mayReadProcess = async (db, doc, cfg, perms) =>
  (await readableDocuments(db, [doc], cfg, perms)).has(doc.id);

// Only the current display name is public. Stored author labels may contain
// old account details, so never fall back to a username or a snapshot.
export async function historyNames(db, ids) {
  const userIds = [...new Set(ids.filter(Boolean))];
  if (!userIds.length) return new Map();
  const people = await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  return new Map(people.map((p) => [p.id, p.name]));
}

/** Excel dökümünde en çok bu kadar kayıt yazılır. */
export const HISTORY_EXPORT_MAX = 20000;

/** `all`: döküm için sayfasız okuma. Yalnız uygulamanın kendi ucu kullanır. */
export async function readDocumentHistory(db, cfg, perms, docId, query, interactive = false, { all = false } = {}) {
  if (!permits(perms, 'read')) return { status: 403 };
  const { projectId, level } = cfg;
  const params = historyFilters(query, false, interactive);
  if (!params) return { status: 400 };
  const binding = historyDigest([
    projectId,
    docId,
    cfg.userId,
    level,
    params.term,
    params.category,
    params.itemId,
    interactive,
  ]);
  if (all) Object.assign(params, { limit: HISTORY_EXPORT_MAX + 1, after: undefined });
  if (params.after && !params.after.endsWith('.' + binding)) return { status: 400 };
  const doc = await db.document.findFirst({
    where: { projectId, id: docId, clearanceLevel: { lte: level } },
    select: { id: true, projectId: true, clearanceLevel: true, ownerId: true, versionLabel: true, code: true },
  });
  if (!doc) return { status: 404 };
  const nodes = await db.documentNode.findMany({
    where: visibleNodes(cfg, perms, docId),
    select: {
      id: true,
      createdAt: true,
      requirementId: true,
      testCaseId: true,
      kind: true,
      heading: true,
      requirement: { select: { text_id: true, title: true } },
      testCase: { select: { text_id: true, title: true } },
    },
  });
  const process = await db.qdmsProcess.findUnique({
    where: { documentId: docId },
    select: { projectId: true, clearanceLevel: true },
  });
  const canSeeProcess =
    (!process || (process.projectId === projectId && process.clearanceLevel <= level)) &&
    (await mayReadProcess(db, doc, cfg, perms));
  const spans = await placementSpans(db, { projectId, doc, level, perms });
  const live = new Set(nodes.map((n) => n.id));
  // Artık dokümanda olmayan içeriğin kayıtları da okunur. Dış okuma ucunda yalnız bugünkü içerik vardır.
  const gone = interactive ? [...spans.values()].filter((p) => !live.has(p.nodeId)).map(formerNode) : [];
  const placements = [...nodes, ...gone];
  const visible = new Map(placements.map((n) => [n.id, n]));
  const ctx = {
    projectId,
    docId,
    doc,
    visibleNodes: nodes,
    placements,
    spans,
    canSeeProcess,
    managed: Boolean(process),
    level,
    interactive,
  };
  const events = await auditEvents(db, ctx);
  if (!params.category || params.category === 'content') events.push(...(await versionEvents(db, ctx)));
  if (!params.category || params.category === 'comment') events.push(...(await commentHistory(db, ctx)));
  // Display names only. Missing and non-user actors do not become guessed people.
  const local = events.filter((e) => {
    const n = visible.get(e.nodeId);
    if (
      params.itemId &&
      !(n && [n.id, n.requirementId, n.testCaseId].includes(params.itemId)) &&
      !e.itemIds?.includes(params.itemId)
    )
      return false;
    const label = interactive ? '' : placementLabel(n);
    if (label && e.action !== 'ITEM_REVISION') e.summary += ' · ' + label;
    return true;
  });
  if (interactive) await nameEvents(db, ctx, local, visible);
  const names = await historyNames(
    db,
    local.flatMap((e) => [e.actorId, e.parentPreview?.actorId, ...(e.owners ?? [])]),
  );
  const data = eventPage(local, names, docId, params, binding, interactive);
  if (data.items.length > HISTORY_EXPORT_MAX) return { status: 413 };
  if (!interactive) return { data };
  // Dökümün damgası için iç bilgi. Yanıta yalnız `data` yazılır.
  const highest = await addChanges(db, ctx, data.items, all);
  return { data, level: Math.max(doc.clearanceLevel, highest) };
}

/** Eski yerleşim, canlı düğümle aynı biçimde. */
function formerNode(p) {
  const item = p.itemId ? { text_id: p.last.code, title: p.last.title } : null;
  return {
    id: p.nodeId,
    createdAt: p.spans[0].from,
    kind: p.kind,
    heading: p.last.heading,
    requirementId: p.itemKind === 'requirement' ? p.itemId : null,
    testCaseId: p.itemKind === 'testcase' ? p.itemId : null,
    requirement: p.itemKind === 'requirement' ? item : null,
    testCase: p.itemKind === 'testcase' ? item : null,
  };
}

export async function uiDocumentHistory(prisma, req, { query = req.query, all = false } = {}) {
  const { pid, docId } = req.params;
  const userId = req.auth.userId;
  const level = req.auth.clearanceLevel;
  return withAccessScope(
    level,
    () =>
      prisma.$transaction(
        async (db) => {
          await db.$executeRaw`SET TRANSACTION READ ONLY`;
          const member =
            (await db.projectMember.findFirst({
              where: { projectId: pid, userId },
              select: { id: true, roleKey: true, user: { select: { roleKey: true, isActive: true } } },
            })) ?? (await oversightMember(db, pid, userId));
          if (!member?.user.isActive || member.user.roleKey === 'admin') return { status: 403 };
          const roleKey = member.roleKey ?? member.user.roleKey;
          setCurrentModel(await getModel(db, pid));
          const perms = await userPermissions(db, {
            auth: { userId },
            projectAccess: { projectId: pid, roleKey, memberId: member.id },
          });
          return readDocumentHistory(
            db,
            { userId, level, projectId: pid, membershipId: member.id, oversight: member.id === null },
            perms,
            docId,
            query,
            true,
            { all },
          );
        },
        { isolationLevel: 'RepeatableRead', timeout: all ? 60000 : 15000 },
      ),
    userId,
  );
}
