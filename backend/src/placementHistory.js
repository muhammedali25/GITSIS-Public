// ============================================================================
//  placementHistory.js — Bir maddenin veya bölümün hangi dokümanda, hangi
//  aralıkta durduğunu kayıtlardan okur. Doküman geçmişi, geçmişe bakma, çöp
//  kutusu ve "Dokümansız maddeler" aynı sonucu buradan alır.
//
//  Kapalı kalma kuralı: artık dokümanda olmayan bir içerik ancak bütün sürüm
//  satırları okuyanın gizlilik düzeyindeyse, türünü okuyabiliyorsa ve dokümandan
//  ayrıldığı kayıtlıysa listelenir. Emin olunamayan içerik hiç söylenmez.
//  Ham SQL kullanılır: çöpteki maddenin yerleşimi Prisma istemcisinde görünmez.
// ============================================================================
import { Prisma } from '@prisma/client';
import { allowedTypes } from './permissions.js';
import { assertReviewReasonTx, removalReasonRequiredTx } from './changeNotePolicy.js';
import { isMeaningfulReason, scopeReason } from './reason.js';

const S = Prisma.sql;
const arr = (list) => (list.length ? S`ARRAY[${Prisma.join(list)}]::text[]` : S`ARRAY[]::text[]`);
const unique = (list) => [...new Set(list.filter(Boolean))];
const parse = (raw) => {
  try {
    return JSON.parse(raw || 'null');
  } catch {
    return null;
  }
};

/** Maddelerin durduğu dokümanlar. Çöpteki maddenin yeri de sayılır. */
export async function itemDocumentsTx(tx, itemIds) {
  const ids = unique(itemIds);
  if (!ids.length) return new Map();
  const rows = await tx.$queryRaw`
    SELECT COALESCE("requirementId", "testCaseId") AS "itemId", "documentId" FROM "DocumentNode"
     WHERE "requirementId" = ANY(${ids}::text[]) OR "testCaseId" = ANY(${ids}::text[])`;
  return new Map(rows.map((row) => [row.itemId, row.documentId]));
}

/** Gözden geçirmeye gönderilmiş dokümandaki maddeye dokunan işlem gerekçe ister. */
export async function assertItemReviewReasonTx(tx, itemIds, note = null) {
  if (isMeaningfulReason(note) || scopeReason()) return;
  const documents = await itemDocumentsTx(tx, itemIds);
  await assertReviewReasonTx(tx, [...documents.values()]);
}

/** Dokümansız madde ve başkasının dokümanı gerekçe ister. Bkz. removalReasonRequiredTx. */
export async function itemRemovalReasonRequiredTx(tx, itemIds, userId) {
  const documents = await itemDocumentsTx(tx, itemIds);
  return removalReasonRequiredTx(
    tx,
    unique(itemIds).map((id) => documents.get(id) ?? null),
    userId,
  );
}

const REMOVALS = ['NODE_DELETE', 'NODE_ITEM_TRASHED'];

/** Denetim satırındaki içerik kimlikleri. Üç biçim vardır: kayıt listesi, { nodeId } ve { moved, recreated }. */
function entriesOf(row) {
  const old = parse(row.oldValue);
  if (Array.isArray(old)) return old.filter((x) => x && typeof x === 'object' && x.id);
  return old?.nodeId ? [{ ...old, id: old.nodeId }] : [];
}

/** Dokümansız maddenin son dokümanı: Map itemId → documentId. */
export async function lastPlacements(db, { projectId, itemIds, level }) {
  const ids = unique(itemIds);
  const out = new Map();
  if (!ids.length) return out;
  const wanted = new Set(ids);
  const rows = await db.$queryRaw`
    SELECT "entityId", "newValue", field, "oldValue" FROM "AuditLog"
     WHERE "projectId" = ${projectId} AND "clearanceLevel" <= ${level} AND "entityType" = 'spec-document'
       AND action IN ('NODE_DELETE', 'NODE_ITEM_TRASHED', 'NODE_UNFILED_ON_RESTORE')
     ORDER BY "createdAt" DESC, id DESC LIMIT 2000`;
  for (const row of rows) {
    const documentId = row.entityId ?? (row.field === 'documentId' ? row.newValue : null);
    if (!documentId) continue;
    for (const x of entriesOf(row)) {
      const itemId = x.requirementId || x.testCaseId;
      if (wanted.has(itemId) && !out.has(itemId) && (x.clearanceLevel ?? 1) <= level) out.set(itemId, documentId);
    }
  }
  const missing = ids.filter((id) => !out.has(id));
  if (missing.length) {
    const versions = await db.$queryRaw`
      SELECT DISTINCT ON (x."itemId") x."itemId", x."documentId" FROM (
        SELECT data ->> 'requirementId' AS "itemId", data ->> 'documentId' AS "documentId", "changedAt", version
          FROM "ItemVersion" WHERE "projectId" = ${projectId} AND "itemKind" = 'documentNode'
           AND "clearanceLevel" <= ${level} AND data ->> 'requirementId' = ANY(${missing}::text[])
        UNION ALL
        SELECT data ->> 'testCaseId', data ->> 'documentId', "changedAt", version
          FROM "ItemVersion" WHERE "projectId" = ${projectId} AND "itemKind" = 'documentNode'
           AND "clearanceLevel" <= ${level} AND data ->> 'testCaseId' = ANY(${missing}::text[])
      ) x ORDER BY x."itemId", x."changedAt" DESC, x.version DESC`;
    for (const row of versions) if (row.documentId) out.set(row.itemId, row.documentId);
  }
  return out;
}

/** Okuyanın görebildiği son doküman: Map itemId → { id, code, title }. Kapalı doküman hiç dönmez. */
export async function lastDocuments(db, { projectId, itemIds, level }) {
  const placements = await lastPlacements(db, { projectId, itemIds, level });
  if (!placements.size) return new Map();
  const documents = await db.document.findMany({
    where: { projectId, id: { in: unique([...placements.values()]) }, clearanceLevel: { lte: level } },
    select: { id: true, code: true, title: true },
  });
  const byId = new Map(documents.map((d) => [d.id, d]));
  return new Map(
    [...placements].filter(([, documentId]) => byId.has(documentId)).map(([id, docId]) => [id, byId.get(docId)]),
  );
}

/**
 * Olayları aralığa çevirir. `events`: { at, in }. Aynı anda ayrılma önce işlenir.
 * `live` ise son aralık her zaman açıktır, değilse kapanışı bilinmeyen aralık atılır.
 */
export function spansOf(events, { live, start }) {
  const list = [...events].sort((a, b) => a.at - b.at || Number(a.in) - Number(b.in));
  const spans = [];
  let from = null;
  for (const event of list) {
    if (event.in) from ??= event.at;
    else if (from) {
      spans.push({ from, to: event.at });
      from = null;
    }
  }
  if (live) spans.push({ from: from ?? start ?? list.at(-1)?.at ?? new Date(0), to: null });
  return spans;
}

export const inSpans = (spans, at) => spans.some((s) => at >= s.from && (s.to === null || at <= s.to));

/**
 * Dokümandan geçmiş bütün içerikler: Map nodeId →
 *   { nodeId, kind, itemKind, itemId, live, level, spans: [{ from, to }],
 *     positions: [{ at, parentNodeId, sortKey, toParentId }] o andan önceki yer, zamana göre,
 *     last: { parentNodeId, sortKey, code, title, heading, body } }
 */
export async function placementSpans(db, { projectId, doc, level, perms }) {
  const live = await db.$queryRaw`
    SELECT n.id, n.kind, n.heading, LEFT(n.body, 400) AS body, n."parentNodeId", n."sortKey", n."createdAt",
           n."requirementId", n."testCaseId", COALESCE(r.text_id, t.text_id) AS code, COALESCE(r.title, t.title) AS title,
           COALESCE(r."deletedAt", t."deletedAt") IS NOT NULL AS trashed,
           GREATEST(n."clearanceLevel", COALESCE(r."clearanceLevel", t."clearanceLevel", 1))::int AS level
      FROM "DocumentNode" n LEFT JOIN "Requirement" r ON r.id = n."requirementId"
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
     WHERE n."projectId" = ${projectId} AND n."documentId" = ${doc.id}`;
  const audit = await db.$queryRaw`
    SELECT action, "entityId", "oldValue", "newValue", "createdAt" FROM "AuditLog"
     WHERE "projectId" = ${projectId} AND "clearanceLevel" <= ${level} AND "entityType" = 'spec-document'
       AND action IN ('NODE_DELETE', 'NODE_ITEM_TRASHED', 'NODE_RESTORE', 'NODE_UNFILED_ON_RESTORE')
       AND ("entityId" = ${doc.id} OR ("entityId" IS NULL AND field = 'documentId' AND "newValue" = ${doc.id}))
     ORDER BY "createdAt", id`;

  const candidates = new Map(live.map((n) => [n.id, { ...n, exists: true }]));
  const events = new Map();
  const push = (id, at, isIn, extra) => {
    if (!events.has(id)) events.set(id, []);
    events.get(id).push({ at, in: isIn, ...extra });
  };
  const closed = new Set();
  const last = new Map();
  const positions = new Map();
  const place = (id, at, from, toParentId) => {
    if (!from || typeof from !== 'object' || typeof from.sortKey !== 'string') return;
    if (!positions.has(id)) positions.set(id, []);
    positions.get(id).push({ at, parentNodeId: from.parentNodeId ?? null, sortKey: from.sortKey, toParentId });
  };
  for (const row of audit) {
    if (row.action === 'NODE_RESTORE') {
      const back = parse(row.newValue);
      for (const id of [...(back?.moved ?? []), ...(back?.recreated ?? [])]) push(id, row.createdAt, true);
    }
    for (const x of entriesOf(row)) {
      if (x.redacted) {
        // Ayrıntısı okuyana kapalı bir kayıt varsa içerik bütünüyle kapalıdır.
        if ((x.clearanceLevel ?? 1) > level) closed.add(x.id);
        push(x.id, row.createdAt, row.action === 'NODE_RESTORE');
        continue;
      }
      if ((x.clearanceLevel ?? 1) > level) {
        closed.add(x.id);
        continue;
      }
      // { nodeId } biçimindeki geri yükleme içeriğin bu dokümandan ayrıldığını söyler.
      const isIn = row.action === 'NODE_RESTORE' && x.nodeId === undefined;
      push(x.id, row.createdAt, isIn, { unfiled: row.action === 'NODE_UNFILED_ON_RESTORE' });
      if (REMOVALS.includes(row.action)) {
        last.set(x.id, x);
        place(x.id, row.createdAt, x, x.parentNodeId ?? null);
      }
      if (!candidates.has(x.id))
        candidates.set(x.id, { id: x.id, kind: x.kind, requirementId: x.requirementId, testCaseId: x.testCaseId });
    }
  }

  const known = [...new Set([...candidates.keys(), ...events.keys()])];
  const versions = await db.$queryRaw(S`
    SELECT "itemId", "changedAt", version, "clearanceLevel", data ->> 'documentId' AS "documentId", data ->> 'kind' AS kind,
           data ->> 'requirementId' AS "requirementId", data ->> 'testCaseId' AS "testCaseId",
           data ->> 'parentNodeId' AS "parentNodeId", data ->> 'sortKey' AS "sortKey",
           data ->> 'heading' AS heading, LEFT(data ->> 'body', 400) AS body
      FROM "ItemVersion"
     WHERE "projectId" = ${projectId} AND "itemKind" = 'documentNode' AND ("itemId" = ANY(${arr(known)})
        OR "itemId" IN (SELECT "itemId" FROM "ItemVersion" WHERE "projectId" = ${projectId}
             AND "itemKind" = 'documentNode' AND data ->> 'documentId' = ${doc.id}))
     ORDER BY "itemId", version`);
  const foreign = new Map();
  for (const v of versions) {
    if (v.clearanceLevel > level && !candidates.get(v.itemId)?.exists) closed.add(v.itemId);
    const here = v.documentId === doc.id;
    push(v.itemId, v.changedAt, here);
    if (!here) foreign.set(v.itemId, v.changedAt);
    const c = candidates.get(v.itemId) ?? { id: v.itemId };
    if (!c.exists)
      candidates.set(v.itemId, {
        ...c,
        kind: v.kind ?? c.kind,
        requirementId: v.requirementId ?? c.requirementId,
        testCaseId: v.testCaseId ?? c.testCaseId,
        ...(here ? { parentNodeId: v.parentNodeId, sortKey: v.sortKey, heading: v.heading, body: v.body } : {}),
      });
  }

  const itemOf = (c) => c.requirementId || c.testCaseId || null;
  const itemIds = unique([...candidates.values()].map(itemOf));
  const [items, itemLevels, moves] = await Promise.all([
    itemIds.length
      ? db.$queryRaw`
          SELECT id, 'requirement' AS kind, type, text_id AS code, title, "clearanceLevel" FROM "Requirement"
           WHERE "projectId" = ${projectId} AND id = ANY(${itemIds}::text[])
          UNION ALL SELECT id, 'testcase', type, text_id, title, "clearanceLevel" FROM "TestCase"
           WHERE "projectId" = ${projectId} AND id = ANY(${itemIds}::text[])`
      : [],
    itemIds.length
      ? db.$queryRaw`
          SELECT DISTINCT ON ("itemId") "itemId", data ->> 'type' AS type, data ->> 'text_id' AS code, data ->> 'title' AS title,
                 max("clearanceLevel") OVER (PARTITION BY "itemId") AS level
            FROM "ItemVersion" WHERE "projectId" = ${projectId} AND "itemKind" IN ('requirement', 'testcase')
             AND "itemId" = ANY(${itemIds}::text[]) ORDER BY "itemId", version DESC`
      : [],
    db.$queryRaw(S`
      SELECT action, "entityId", "oldValue", "newValue", "createdAt" FROM "AuditLog"
       WHERE "projectId" = ${projectId} AND "clearanceLevel" <= ${level}
         AND (("entityId" = ANY(${arr([...itemIds, ...candidates.keys()])}) AND action IN ('NODE_TRANSFER', 'NODE_MOVE'))
           OR ("entityId" = ANY(${arr(itemIds)}) AND action = 'RESTORE'))
       ORDER BY "createdAt", id`),
  ]);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const versionById = new Map(itemLevels.map((i) => [i.itemId, i]));
  const movesBy = new Map();
  for (const m of moves) {
    if (!movesBy.has(m.entityId)) movesBy.set(m.entityId, []);
    movesBy.get(m.entityId).push(m);
  }
  const types = {
    requirement: new Set(allowedTypes(perms, 'read', 'requirement')),
    testcase: new Set(allowedTypes(perms, 'read', 'testcase')),
  };

  const out = new Map();
  for (const c of candidates.values()) {
    const itemId = itemOf(c);
    const itemKind = c.requirementId ? 'requirement' : c.testCaseId ? 'testcase' : null;
    const item = itemId ? itemById.get(itemId) : null;
    const old = itemId ? versionById.get(itemId) : null;
    const type = item?.type ?? old?.type ?? null;
    if (itemId && !types[itemKind].has(type)) continue;
    const isLive = Boolean(c.exists && !c.trashed);
    if ((c.level ?? 1) > level || (item?.clearanceLevel ?? 1) > level) continue;
    if (!isLive && (closed.has(c.id) || (old?.level ?? 1) > level)) continue;
    const list = events.get(c.id) ?? [];
    let transfer = null;
    for (const m of [...(movesBy.get(itemId) ?? []), ...(movesBy.get(c.id) ?? [])]) {
      if (m.action === 'NODE_MOVE')
        place(c.id, m.createdAt, parse(m.oldValue), parse(m.newValue)?.parentNodeId ?? null);
      else if (m.action === 'NODE_TRANSFER') {
        transfer = transfer && transfer > m.createdAt ? transfer : m.createdAt;
        if (m.newValue === doc.code) list.push({ at: m.createdAt, in: true });
        else if (m.oldValue === doc.code) list.push({ at: m.createdAt, in: false });
      } else if (c.exists && !list.some((e) => e.unfiled && Math.abs(e.at - m.createdAt) < 60000)) {
        // Yerleşimi duran madde çöp kutusundan aynı yere döner.
        list.push({ at: m.createdAt, in: true });
      }
    }
    // Sürüm satırı yalnız başka dokümanı gösteriyorsa başlangıç son aktarımın anıdır, oluşturma anı değil.
    const start = transfer ?? foreign.get(c.id) ?? c.createdAt;
    if (isLive && !list.length) list.push({ at: start, in: true });
    const spans = spansOf(list, { live: isLive, start });
    if (!spans.length) continue;
    const gone = last.get(c.id);
    out.set(c.id, {
      nodeId: c.id,
      kind: c.kind ?? gone?.kind ?? null,
      itemKind,
      itemId,
      live: isLive,
      level: Math.max(c.level ?? 1, item?.clearanceLevel ?? 1, isLive ? 1 : (old?.level ?? 1)),
      spans,
      // Başka dokümandaki yer değişikliği bu dokümanın sırasını anlatmaz.
      positions: (positions.get(c.id) ?? []).filter((x) => inSpans(spans, x.at)).sort((a, b) => a.at - b.at),
      last: {
        parentNodeId: (isLive ? c.parentNodeId : (gone?.parentNodeId ?? c.parentNodeId)) ?? null,
        sortKey: (isLive ? c.sortKey : (gone?.sortKey ?? c.sortKey)) ?? null,
        code: (isLive ? c.code : (gone?.code ?? old?.code ?? item?.code)) ?? null,
        title: (isLive ? c.title : (gone?.title ?? old?.title ?? item?.title)) ?? null,
        heading: (isLive ? c.heading : (gone?.heading ?? c.heading)) ?? null,
        body: (isLive ? c.body : (gone?.body ?? c.body)) ?? null,
      },
    });
  }
  return out;
}
