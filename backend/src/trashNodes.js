// Dokümandan kaldırılan bölümler tam satır olarak TrashArchive'a yazılır (kind 'node') ve aynı kimlikle döner.
// specDocuments.js ile dairesel import var: içe aktarılanlar yalnız işlev içinde kullanılır.
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { actorOf, authorNameOf, bad, hasPerm } from './chainCommon.js';
import { assertDocumentEdit, writeRemovalAuditTx } from './documentRounds.js';
import { collectRichRefs } from './richRefs.js';
import { richPlainText } from './richText.js';
import { compareKeys, keyAfter, keyBetween, sequentialKeys } from './sortKey.js';
import {
  assertMayAdoptItems,
  assertNarrativeEditable,
  assertParent,
  DOC_NODE_MAX,
  ensureRulesAfterPlacementTx,
  loadDocumentForWrite,
} from './specDocuments.js';
import { tadParentTx } from './tadCategories.js';
import { setVersionMeta } from './versionMeta.js';

const conflict = () => bad('Bağlı kayıtlar değişti. Bölüm geri yüklenemedi.', 409, 'TRASH_CONFLICT');
const isItem = (kind) => kind === 'requirement' || kind === 'testItem';

function archiveTitle(root) {
  if (isItem(root.kind)) return [root.code, root.title].filter(Boolean).join(' · ');
  if (root.kind === 'heading') return root.heading || 'Başlık';
  const text = richPlainText((root.body || '').replace(/<img\b[^>]*>/gi, ''));
  return (
    text
      .replace(/[\s|]+/g, ' ')
      .trim()
      .slice(0, 100) || 'Görsel veya tablo'
  );
}

/**
 * Silinmeden hemen once alt agaci arsivler (cagiranin transaction'inda). sub: deleteNodeSubtreeTx satirlari.
 * Alt bloksuz madde arsivlenmez: Dokumansiz maddeler'e gecer ve kendi geri alma yolu vardir.
 */
export async function archiveNodesTx(tx, req, pid, doc, root, sub, reason) {
  if (sub.every((x) => isItem(x.kind))) return null;
  const ids = sub.map((x) => x.id);
  const archiveId = randomUUID();
  const clearance = Math.max(doc.clearanceLevel ?? 1, ...sub.map((x) => x.clearanceLevel ?? 1));
  const title = archiveTitle(sub.find((x) => x.id === root.id));
  const name = await authorNameOf(req, tx);
  await tx.$queryRaw`SELECT id FROM "DocumentNode" WHERE id = ANY(${ids}::text[]) FOR UPDATE`;
  // Baseline ile donen blok yeniden kaldirilabilir. Guncel kopya eskisinin yerine gecer. Eski arsiv, burada
  // bulunmayan blok tasiyorsa kalir. Kok (projectId, kind, originalId) tekil oldugu icin, ayni kokten baslayan
  // eski arsiv artik yalniz onda duran bir blogun kimligine gecer.
  await tx.$executeRaw`
    WITH kept AS (
      SELECT a.id, MIN(s.node->>'id') AS "nodeId" FROM "TrashArchive" a
      CROSS JOIN LATERAL jsonb_array_elements(a.payload->'nodes') AS s(node)
      WHERE a."projectId" = ${pid} AND a.kind = 'node' AND a."originalId" = ${root.id}
        AND s.node->>'kind' NOT IN ('requirement', 'testItem')
        AND NOT EXISTS (SELECT FROM "DocumentNode" n WHERE n.id = s.node->>'id')
        AND NOT EXISTS (SELECT FROM "TrashArchive" o WHERE o."projectId" = a."projectId" AND o.kind = 'node'
          AND o."originalId" = s.node->>'id')
      GROUP BY a.id)
    UPDATE "TrashArchive" a SET "originalId" = kept."nodeId" FROM kept WHERE a.id = kept.id`;
  await tx.$executeRaw`
    DELETE FROM "TrashArchive" a WHERE a."projectId" = ${pid} AND a.kind = 'node'
      AND a."originalId" = ANY(${ids}::text[]) AND (a."originalId" = ${root.id} OR NOT EXISTS (
        SELECT FROM jsonb_array_elements(a.payload->'nodes') AS s(node)
        WHERE s.node->>'id' <> ALL(${ids}::text[])))`;
  const n = await tx.$executeRaw`
    INSERT INTO "TrashArchive" (id, "projectId", kind, "originalId", title, code, "clearanceLevel",
      "deletedBy", "deletedByName", "deleteReason", payload)
    VALUES (${archiveId}, ${pid}, 'node', ${root.id}, ${title}, ${doc.code}, ${clearance},
      ${actorOf(req)}, ${name}, ${reason ?? ''}, jsonb_build_object(
      'documentId', ${doc.id}::text,
      'rootId', ${root.id}::text,
      'nodes', (SELECT jsonb_agg(to_jsonb(n)) FROM "DocumentNode" n WHERE n.id = ANY(${ids}::text[])),
      'attachments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'headingId', f."headingId"))
        FROM "FileIntentLink" f WHERE f."headingId" = ANY(${ids}::text[])), '[]'::jsonb),
      'pendingIds', COALESCE((SELECT jsonb_agg(p.id) FROM "DocumentPendingChange" p
        WHERE p."documentId" = ${doc.id} AND p."nodeId" = ANY(${ids}::text[])
          AND p.status = 'pending' AND p.kind <> 'removed'), '[]'::jsonb),
      'requirementTypes', COALESCE((SELECT jsonb_agg(DISTINCT r.type) FROM "DocumentNode" n
        JOIN "Requirement" r ON r.id = n."requirementId" WHERE n.id = ANY(${ids}::text[])), '[]'::jsonb),
      'testcaseTypes', COALESCE((SELECT jsonb_agg(DISTINCT t.type) FROM "DocumentNode" n
        JOIN "TestCase" t ON t.id = n."testCaseId" WHERE n.id = ANY(${ids}::text[])), '[]'::jsonb)))`;
  if (n !== 1) throw conflict();
  return archiveId;
}

/** from'dan hemen sonraya, sonraki anahtara (keys) degmeden sirali n anahtar. */
function keysAfter(from, n, keys) {
  let next = null;
  for (const k of keys) if (k > from && (next === null || k < next)) next = k;
  const base = keyBetween(from, next);
  return n === 1 ? [base] : sequentialKeys(n).map((k) => base + k);
}

/**
 * Arsivlenen agacin yeni yerlesimi. omitted: eklenmeyen bloklar; yerlerini cocuklari alir. hosts: belgede
 * hala duran bloklar (kimlik -> dolu sira anahtarlari); cocuklari onlarin altina doner. Bos olan ozgun sira
 * anahtari korunur, dolu olanin hemen sonrasina gecilir.
 */
export function restoreLayout(nodes, rootId, omitted, hosts = new Map()) {
  const root = nodes.find((n) => n.id === rootId);
  const kids = new Map();
  for (const n of nodes) {
    if (n === root) continue;
    if (!kids.has(n.parentNodeId)) kids.set(n.parentNodeId, []);
    kids.get(n.parentNodeId).push(n);
  }
  for (const list of kids.values()) list.sort((a, b) => compareKeys(a.sortKey, b.sortKey) || compareKeys(a.id, b.id));
  const under = (id) => kids.get(id) || [];
  const standIns = (n) => {
    if (!omitted.has(n.id)) return [n];
    return hosts.has(n.id) ? [] : under(n.id).flatMap(standIns);
  };
  const rows = [];
  const put = (parentNodeId, list, used) => {
    const keys = new Set([...used, ...list.map((n) => n.sortKey)]);
    for (const n of list) {
      const pieces = standIns(n);
      const free = !omitted.has(n.id) && !used.has(n.sortKey);
      const own = free ? [n.sortKey] : keysAfter(n.sortKey, pieces.length, keys);
      pieces.forEach((p, i) => {
        keys.add(own[i]);
        rows.push({ id: p.id, parentNodeId, sortKey: own[i] });
      });
    }
  };
  return {
    tops: standIns(root),
    place(parentNodeId, used, sortKey) {
      put(parentNodeId, [{ ...root, sortKey }], used);
      for (const n of nodes) if (!omitted.has(n.id)) put(n.id, under(n.id), new Set());
      for (const [id, taken] of hosts) put(id, under(id), taken);
      return rows;
    },
  };
}

const ITEMS = [
  ['requirement', 'requirementId', '"Requirement"'],
  ['testcase', 'testCaseId', '"TestCase"'],
];

/** Maddesi kalici silinmis, baska bir blokta yerlesmis ya da alinamayan (yetki) bloklar. */
async function unplaceable(tx, req, pid, nodes) {
  const out = new Set();
  const roleEdit = await hasPerm(req, 'manage_documents');
  for (const [entity, field, table] of ITEMS) {
    const wanted = nodes.filter((n) => n[field]);
    if (!wanted.length) continue;
    const rows = await tx.$queryRaw`
      SELECT i.id, i.type FROM ${Prisma.raw(table)} i WHERE i."projectId" = ${pid}
        AND i.id = ANY(${wanted.map((n) => n[field])}::text[])
        AND NOT EXISTS (SELECT FROM "DocumentNode" n WHERE n.${Prisma.raw(`"${field}"`)} = i.id)`;
    const refused = new Set();
    for (const type of new Set(rows.map((r) => r.type)))
      await assertMayAdoptItems(req, entity, [type], roleEdit).catch((e) => {
        if (e.code !== 'PLACE_REQUIRES_WRITE') throw e;
        refused.add(type);
      });
    const free = new Set(rows.filter((r) => !refused.has(r.type)).map((r) => r.id));
    for (const n of wanted) if (!free.has(n[field])) out.add(n.id);
  }
  return out;
}

/** Eski ust blok duruyor ve bu bloklari alabiliyorsa orasi, aksi halde dokuman sonu (atEnd). */
async function placeOf(tx, req, doc, root, tops) {
  let parentNodeId = root.parentNodeId ?? null;
  let atEnd = false;
  try {
    for (const kind of new Set(tops.map((n) => n.kind))) await assertParent(tx, doc, parentNodeId, kind);
  } catch (e) {
    if (!['INVALID_NODE_PARENT', 'NODE_TOO_DEEP'].includes(e.code)) throw e;
    if (root.attributes?.tadCategory)
      throw bad('Kategorinin üst başlığı dokümanda yok. Önce üst başlığı geri yükleyin.', 409, 'TAD_CATEGORY');
    parentNodeId = tops[0].kind === 'testItem' ? await tadParentTx(tx, req, doc, null) : null;
    atEnd = true;
  }
  // Okuyanin goremedigi kardesler de sirayi tutar.
  const siblings = await tx.$queryRaw`SELECT "sortKey" FROM "DocumentNode"
    WHERE "documentId" = ${doc.id} AND "parentNodeId" IS NOT DISTINCT FROM ${parentNodeId}::text`;
  const used = new Set(siblings.map((n) => n.sortKey));
  const sortKey = atEnd ? keyAfter([...used].sort(compareKeys).at(-1)) : root.sortKey;
  return { parentNodeId, used, sortKey, atEnd };
}

/** Arsivdeki bolumu eski yerine koyar. Yalniz dokuman sahibi, onayli olmayan dokumanda. */
export async function restoreNodesTx(tx, req, ctx, row) {
  const { pid, actor, reason } = ctx;
  const { documentId, rootId, nodes, attachments, pendingIds } = row.payload;
  const doc = await loadDocumentForWrite(pid, documentId, req, tx);
  await assertDocumentEdit(req, pid, doc, { db: tx });
  await assertNarrativeEditable(tx, pid, doc);
  if (doc.euroOfficeHash) throw bad('Bu dokümanı klasik metin editöründe yeniden açın.', 409, 'EURO_OFFICE_NATIVE');
  const [size] = await tx.$queryRaw`SELECT COUNT(*)::int AS n FROM "DocumentNode" WHERE "documentId" = ${doc.id}`;
  if (size.n + nodes.length > DOC_NODE_MAX) throw bad('Dokümanın düğüm sınırına ulaşıldı.', 413, 'DOCUMENT_TOO_LARGE');

  // Baseline geri yuklemesi alt bloklardan birini ayni kimlikle geri getirmis olabilir.
  const ids = nodes.map((n) => n.id);
  const live = await tx.$queryRaw`
    SELECT id, kind, "documentId" FROM "DocumentNode" WHERE id = ANY(${ids}::text[])`;
  const standing = new Set(live.map((n) => n.id));
  const skipped = await unplaceable(
    tx,
    req,
    pid,
    nodes.filter((n) => !standing.has(n.id)),
  );
  const omitted = new Set([...standing, ...skipped]);
  if (omitted.size === nodes.length) throw conflict();
  const kinds = new Map(nodes.map((n) => [n.id, n.kind]));
  const hosts = new Map(
    live.filter((n) => n.documentId === doc.id && n.kind === kinds.get(n.id)).map((n) => [n.id, new Set()]),
  );
  if (hosts.size) {
    const taken = await tx.$queryRaw`
      SELECT "parentNodeId", "sortKey" FROM "DocumentNode" WHERE "parentNodeId" = ANY(${[...hosts.keys()]}::text[])`;
    for (const n of taken) hosts.get(n.parentNodeId).add(n.sortKey);
  }

  const root = nodes.find((n) => n.id === rootId);
  const layout = restoreLayout(nodes, rootId, omitted, hosts);
  const { parentNodeId, used, sortKey, atEnd } = await placeOf(tx, req, doc, root, layout.tops);
  const rows = layout.place(parentNodeId, used, sortKey);

  // Tek ifade: ust ve alt bloklar ayni anda eklenir. Kimlik, surum ve tarih degismez; yorumlar ve atiflar bagli kalir.
  const count = await tx.$executeRaw`
    INSERT INTO "DocumentNode"
    SELECT n.* FROM "TrashArchive" a
    CROSS JOIN LATERAL jsonb_array_elements(a.payload->'nodes') AS s(node)
    JOIN jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS p(id text, "parentNodeId" text, "sortKey" text)
      ON p.id = s.node->>'id'
    CROSS JOIN LATERAL jsonb_populate_record(NULL::"DocumentNode", s.node || to_jsonb(p)) n
    WHERE a.id = ${row.id} AND a."projectId" = ${pid} AND a.kind = 'node'
      AND n."projectId" = a."projectId" AND n."documentId" = ${doc.id}`;
  if (count !== rows.length) throw conflict();
  const restored = rows.map((r) => r.id);

  // Arada baseline ile donup yeniden kaldirilan blogun surum gecmisi ileridedir; sonraki duzenleme kaybolmasin.
  const behind = await tx.$queryRaw`
    SELECT n.id, MAX(v.version)::int AS version FROM "DocumentNode" n
    JOIN "ItemVersion" v ON v."itemKind" = 'documentNode' AND v."itemId" = n.id
    WHERE n.id = ANY(${restored}::text[]) GROUP BY n.id, n.version HAVING MAX(v.version) > n.version`;
  for (const n of behind) {
    await setVersionMeta(tx, { itemId: n.id, actor, note: reason, source: 'restore' });
    await tx.$executeRaw`UPDATE "DocumentNode" SET version = ${n.version + 1} WHERE id = ${n.id}`;
  }

  const files = attachments.filter((f) => restored.includes(f.headingId));
  if (files.length)
    await tx.$executeRaw`
      UPDATE "FileIntentLink" f SET "headingId" = x."headingId"
      FROM jsonb_to_recordset(${JSON.stringify(files)}::jsonb) AS x(id text, "headingId" text)
      WHERE f.id = x.id AND f."documentId" = ${doc.id} AND f."headingId" IS NULL`;
  // Kaldirma, karari verilmemis onerileri geri cekmisti. Geri gelen blokta yeniden karar beklerler.
  if (pendingIds.length)
    await tx.$executeRaw`
      UPDATE "DocumentPendingChange" p
      SET status = 'pending', "decidedAt" = NULL, "decidedById" = NULL, note = NULL
      WHERE p.id = ANY(${pendingIds}::text[]) AND p."documentId" = ${doc.id} AND p.status = 'withdrawn'
        AND p."nodeId" = ANY(${restored}::text[]) AND NOT EXISTS (
          SELECT FROM "DocumentPendingChange" o WHERE o."documentId" = p."documentId" AND o."itemId" = p."itemId"
            AND o.field = p.field AND o.kind = p.kind AND o.status = 'pending')`;
  // Ayni surumle eklenen blok surum tetigini calistirmaz; acik turdaki onaylar burada duser.
  await tx.$executeRaw`SELECT gitsis_doc_round_invalidate(${doc.id}, 'block_added')`;

  const written = await tx.$queryRaw`
    SELECT n.id, n.kind, LEFT(n.heading, 200) AS heading, LEFT(n.body, 200) AS body, n."parentNodeId", n."sortKey",
      n."requirementId", n."testCaseId", COALESCE(r.text_id, t.text_id) AS code, COALESCE(r.title, t.title) AS title,
      GREATEST(n."clearanceLevel", r."clearanceLevel", t."clearanceLevel")::int AS "clearanceLevel",
      COALESCE(r."deletedAt", t."deletedAt") IS NOT NULL AS trashed
    FROM "DocumentNode" n LEFT JOIN "Requirement" r ON r.id = n."requirementId"
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId" WHERE n.id = ANY(${restored}::text[])`;
  const placedItems = written.filter((n) => isItem(n.kind) && !n.trashed).length;
  if (placedItems) await ensureRulesAfterPlacementTx(tx, req, pid, doc.id);
  await writeRemovalAuditTx(
    tx,
    pid,
    doc,
    written.map(({ trashed: _trashed, ...n }) => n),
    {
      action: 'NODE_RESTORE',
      actor,
      reason,
      message: `Kaldırılan bölüm geri yüklendi (${doc.code}). ${rows.length} içerik.`,
    },
  );

  const back = new Set(restored);
  const images = [...collectRichRefs(nodes.filter((n) => back.has(n.id)).map((n) => n.body)).fileIds];
  const found = images.length
    ? await tx.$queryRaw`SELECT id FROM "ProjectDocument" WHERE "projectId" = ${pid} AND id = ANY(${images}::text[])`
    : [];
  return {
    ok: true,
    id: back.has(rootId) ? rootId : restored[0],
    documentId: doc.id,
    restored: rows.length,
    skippedItems: skipped.size,
    keptBlocks: standing.size,
    atEnd,
    missingFiles: images.length - found.length,
    placedItems,
    recompute: Boolean(doc.approverIds?.length && placedItems),
  };
}
