// ============================================================================
//  richRefs.js — Asama 6 (IP-6.1): zengin metindeki ic atiflar ve gorseller.
//
//  - collectRichRefs(htmls)     : metinlerden oge / belge / bolum / gorsel kimlikleri
//  - loadRichContext(db, pid, refs, perms)
//                               : cizim icin TOPLU cozum (istek kapsamli gizlilik
//                                 SQL'de + tip bazli okuma izni); gorunmeyen,
//                                 silinmis, cop kutusundaki ya da baska projedeki
//                                 hedef YOKTUR (notr "erişilemeyen öğe")
//  - prepareRichTextTx(...)     : yazma yolunda: yeni eklenen atif / gorsel
//                                 yazana gorunur olmali (400 REFERENCE_NOT_FOUND /
//                                 IMAGE_NOT_FOUND), gorsel PNG/JPEG ve boyut sinirinda
//                                 (415 IMAGE_TYPE / 413 IMAGE_TOO_LARGE); ic atif
//                                 baglantisinin METNI hedefin KODUNA indirgenir
//                                 (baslik kayda yazilmaz, sizamaz)
//  - assertRichImagesClearance  : gorselin gizliligi <= ogenin gizliligi (409 IMAGE_CLEARANCE)
//  - textReferences(...)        : "bu ogeye metin icinden atif yapanlar" (geri atif)
//  - brokenReferences(...)      : tutarlilik: kirik / cop kutusundaki hedefe atiflar
//  Atiflar ayri tabloda TUTULMAZ: kaynak alanlardan (Requirement / TestCase
//  description, DocumentNode body) SQL ile okunur; boylece her yazma yolu
//  (ice aktarma, geri yukleme, tetikleyici) kendiliginden tutarlidir.
//
//  Rotalar (sozlesme 14 §3):
//    POST /api/projects/:pid/rich-text/sanitize        { html } -> { html, refs }
//    POST /api/projects/:pid/rich-text/resolve         { itemIds, documentIds, nodeIds, fileIds }
//    GET  /api/projects/:pid/rich-text/files/:fileId   gorsel (kimlik + gizlilik + icerik koklama)
//    GET  /api/projects/:pid/references/check          kirik atiflar
//    GET  /api/projects/:pid/references/:entityType/:id geri atiflar
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { currentClearance } from './access.js';
import { prisma, bad, wrap, assertUuid } from './chainCommon.js';
import { userPermissions, permits } from './permissions.js';
import { currentModel } from './dataModel.js';
import { cleanRichText, UUID_RE } from './sanitize.js';
import { TAD_RICH, itemRichHtml, tadRichFields } from './tadRich.js';
import { sniffImage, richPlainText, validPngHeader } from './richText.js';
import { buildOutline } from './specDocuments.js';

const ITEM_RE = /data-item-id="([0-9a-f-]{36})"/gi;
const DOC_RE = /data-doc-id="([0-9a-f-]{36})"/gi;
const NODE_RE = /data-node-id="([0-9a-f-]{36})"/gi;
const FILE_RE = /data-file-id="([0-9a-f-]{36})"/gi;

export function richImageMaxBytes(env = process.env) {
  const n = Number(env.RICH_TEXT_IMAGE_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? n : 5 * 1024 * 1024;
}
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg']);

// A diagram stores its editable source in the HTML and its preview in the
// library. Retain both the original label and the PNG for every edition.
// This is an existence check only: do not return hidden rows or their counts.
export async function assertDiagramFileUnused(db, pid, id, raisedSourceLevel = null) {
  if (!UUID_RE.test(id)) return;
  // The database also raises derived images when a Word source is raised.
  let ids = [id];
  if (raisedSourceLevel !== null) {
    const images = await db.$queryRaw`
      SELECT f.id FROM "DocxDerivedImage" d JOIN "ProjectDocument" f ON f.id = d."imageDocumentId"
      WHERE d."projectId" = ${pid} AND d."sourceDocumentId" = ${id} AND f."projectId" = ${pid}
        AND f.ext = '.png' AND f."clearanceLevel" < ${raisedSourceLevel}`;
    ids = images.map((image) => image.id);
    if (!ids.length) return;
  }
  // Match both attribute orders on the same image. JSON archives escape
  // attribute quotes, so remove escapes only on candidate rows.
  const candidate = ids.length === 1 ? Prisma.sql`AND position(${ids[0]} in html) > 0` : Prisma.empty;
  const [used] = await db.$queryRaw`
    SELECT 1 FROM (
      SELECT description AS html FROM "Requirement" WHERE "projectId" = ${pid}
      UNION ALL SELECT concat_ws(' ', description, preconditions, steps::text, attributes::text) FROM "TestCase" WHERE "projectId" = ${pid}
      UNION ALL SELECT body FROM "DocumentNode" WHERE "projectId" = ${pid}
      UNION ALL SELECT description FROM "Hazard" WHERE "projectId" = ${pid}
      UNION ALL SELECT definition FROM "GlossaryTerm" WHERE "projectId" = ${pid}
      UNION ALL SELECT description FROM "RequirementHistory" WHERE "projectId" = ${pid}
      UNION ALL SELECT data::text FROM "ItemVersion" WHERE "projectId" = ${pid}
      UNION ALL SELECT i.data::text FROM "SnapshotItem" i
        JOIN "ProjectSnapshot" s ON s.id = i."snapshotId" WHERE s."projectId" = ${pid}
      UNION ALL SELECT "baseValue"::text FROM "DocumentPendingChange" WHERE "projectId" = ${pid}
      UNION ALL SELECT concat_ws(' ', "baseValue", "proposedValue", "appliedValue")
        FROM "ChangeProposal" WHERE "projectId" = ${pid}
      UNION ALL SELECT payload::text FROM "TrashArchive" WHERE "projectId" = ${pid} AND kind = 'document'
    ) AS copies
    WHERE position('data-gitsis-diagram=' in html) > 0 ${candidate}
      AND EXISTS (
        SELECT 1 FROM regexp_matches(replace(html, chr(92), ''), '<img[^>]* data-gitsis-diagram="[^>]*>', 'g') AS m(tag)
        WHERE substring(m.tag[1] from ' data-file-id="([0-9a-f-]{36})"') = ANY(${ids}::text[])
      )
    LIMIT 1`;
  if (used) throw bad('Bağlı diyagram nedeniyle dosya değiştirilemez.', 409, 'DOCUMENT_IN_USE');
}

function diagramFileIds(html) {
  const ids = new Set();
  if (html.includes('data-gitsis-diagram=')) {
    for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
      if (!tag.includes(' data-gitsis-diagram="')) continue;
      const id = / data-file-id="([0-9a-f-]{36})"/.exec(tag)?.[1];
      if (id) ids.add(id);
    }
  }
  return ids;
}

/** Metin(ler)deki kimlikler (kucuk harf, tekil). */
export function collectRichRefs(htmls) {
  const out = { itemIds: new Set(), docIds: new Set(), nodeIds: new Set(), fileIds: new Set() };
  for (const h of Array.isArray(htmls) ? htmls : [htmls]) {
    const s = String(h ?? '');
    if (!s.includes('data-')) continue;
    for (const m of s.matchAll(ITEM_RE)) out.itemIds.add(m[1].toLowerCase());
    for (const m of s.matchAll(DOC_RE)) out.docIds.add(m[1].toLowerCase());
    for (const m of s.matchAll(NODE_RE)) out.nodeIds.add(m[1].toLowerCase());
    for (const m of s.matchAll(FILE_RE)) out.fileIds.add(m[1].toLowerCase());
  }
  return out;
}
const isEmptyRefs = (r) => !r.itemIds.size && !r.docIds.size && !r.nodeIds.size && !r.fileIds.size;

const level = () => currentClearance() ?? 1;

/** Okunabilir tipler (oge tipine gore read izni). perms yoksa hepsi. */
function readableTypeSets(perms) {
  const model = currentModel();
  const req = model.typesOf('requirement');
  const test = model.typesOf('test');
  if (!perms) return { req: new Set(req), test: new Set(test) };
  return {
    req: new Set(req.filter((t) => permits(perms, 'read', model.componentKeyOf('requirement', t)))),
    test: new Set(test.filter((t) => permits(perms, 'read', model.componentKeyOf('testcase', t)))),
  };
}

/** Document-node content also inherits the current visibility of its placed item. */
function nodeVisible(pid, perms) {
  const L = level();
  const types = readableTypeSets(perms);
  return Prisma.sql`(n."projectId" = ${pid} AND n."clearanceLevel" <= ${L} AND ${!perms || permits(perms, 'read')}
    AND EXISTS (SELECT 1 FROM "Document" nd WHERE nd.id = n."documentId" AND nd."projectId" = ${pid} AND nd."clearanceLevel" <= ${L})
    AND (n."requirementId" IS NULL OR EXISTS (SELECT 1 FROM "Requirement" nr WHERE nr.id = n."requirementId"
      AND nr."projectId" = ${pid} AND nr."deletedAt" IS NULL AND nr."clearanceLevel" <= ${L} AND nr.type = ANY(${[...types.req]}::text[])))
    AND (n."testCaseId" IS NULL OR EXISTS (SELECT 1 FROM "TestCase" nt WHERE nt.id = n."testCaseId"
      AND nt."projectId" = ${pid} AND nt."deletedAt" IS NULL AND nt."clearanceLevel" <= ${L} AND nt.type = ANY(${[...types.test]}::text[]))))`;
}

/** Kimlikleri gorunur ogelere cozer: Map(id -> { id, entityType, code, title, type }). */
export async function resolveItems(db, pid, ids, perms) {
  const list = [...ids].filter((x) => UUID_RE.test(x));
  const out = new Map();
  if (!list.length) return out;
  const L = level();
  const types = readableTypeSets(perms);
  const [reqs, tests] = await Promise.all([
    db.$queryRaw`SELECT "id", "text_id", "title", "type", "clearanceLevel" FROM "Requirement"
      WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join(list)}) AND "deletedAt" IS NULL AND "clearanceLevel" <= ${L}
        AND type = ANY(${[...types.req]}::text[])`,
    db.$queryRaw`SELECT "id", "text_id", "title", "type", "clearanceLevel" FROM "TestCase"
      WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join(list)}) AND "deletedAt" IS NULL AND "clearanceLevel" <= ${L}
        AND type = ANY(${[...types.test]}::text[])`,
  ]);
  for (const r of reqs)
    if (types.req.has(r.type))
      out.set(r.id, { id: r.id, entityType: 'requirement', code: r.text_id, title: r.title || '', type: r.type });
  for (const r of tests)
    if (types.test.has(r.type))
      out.set(r.id, { id: r.id, entityType: 'testcase', code: r.text_id, title: r.title || '', type: r.type });
  return out;
}

async function resolveDocs(db, pid, docIds, nodeIds, perms) {
  const docs = new Map();
  const nodes = new Map();
  const L = level();
  const nodeList = [...nodeIds].filter((x) => UUID_RE.test(x));
  const nodeRows = nodeList.length
    ? await db.$queryRaw`SELECT n."id", n."documentId" FROM "DocumentNode" n
        WHERE n."id" IN (${Prisma.join(nodeList)}) AND ${nodeVisible(pid, perms)}`
    : [];
  const allDocIds = new Set([...docIds].filter((x) => UUID_RE.test(x)));
  for (const n of nodeRows) allDocIds.add(n.documentId);
  if (!allDocIds.size) return { docs, nodes };
  const docRows = await db.$queryRaw`SELECT "id", "code", "title" FROM "Document"
    WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join([...allDocIds])}) AND "clearanceLevel" <= ${L} AND ${!perms || permits(perms, 'read')}`;
  for (const d of docRows) docs.set(d.id, { id: d.id, code: d.code, title: d.title });
  // Bolum numarasi: belgenin ana hatti (yalniz bolum atfi olan belgeler).
  const needOutline = new Set(nodeRows.filter((n) => docs.has(n.documentId)).map((n) => n.documentId));
  for (const docId of needOutline) {
    const all =
      await db.$queryRaw`SELECT n."id", n."parentNodeId", n."sortKey", n."kind", n."heading" FROM "DocumentNode" n
      WHERE n."documentId" = ${docId} AND ${nodeVisible(pid, perms)}`;
    const outline = buildOutline(all);
    const byId = new Map(outline.map((e) => [e.id, e]));
    for (const n of nodeRows)
      if (n.documentId === docId && byId.has(n.id)) {
        const e = byId.get(n.id);
        nodes.set(n.id, { id: n.id, documentId: docId, number: e.sectionNumber || '', title: e.heading || '' });
      }
  }
  return { docs, nodes };
}

/** Gorunur kutuphane gorselleri: Map(id -> { id, ext, clearanceLevel, size, data? }). */
export async function resolveFiles(db, pid, ids, { withData = false } = {}) {
  const list = [...ids].filter((x) => UUID_RE.test(x));
  const out = new Map();
  if (!list.length) return out;
  const rows = withData
    ? await db.$queryRaw`SELECT "id", "ext", "size", "clearanceLevel", "content" FROM "ProjectDocument"
        WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join(list)}) AND "clearanceLevel" <= ${level()}`
    : await db.$queryRaw`SELECT "id", "ext", "size", "clearanceLevel" FROM "ProjectDocument"
        WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join(list)}) AND "clearanceLevel" <= ${level()}`;
  for (const r of rows) {
    if (!IMAGE_EXTS.has(r.ext)) continue;
    out.set(r.id, {
      id: r.id,
      ext: r.ext,
      size: r.size,
      clearanceLevel: r.clearanceLevel,
      ...(withData ? { data: Buffer.from(r.content) } : {}),
    });
  }
  return out;
}

/**
 * Cizim baglami (parseRichText ctx): { refs: { items, docs, nodes }, files }.
 * perms verilirse tip bazli okuma izni de uygulanir. Gorunmeyen kimlik haritada yoktur.
 */
export async function loadRichContext(db, pid, refs, perms = null, { withFiles = true, fileBudget } = {}) {
  if (!refs || isEmptyRefs(refs)) return { refs: { items: new Map(), docs: new Map(), nodes: new Map() } };
  let fileIds = [...refs.fileIds];
  if (withFiles && fileBudget && fileIds.length) {
    fileIds = fileIds.slice(0, Math.max(0, fileBudget.count));
    const sizes = await resolveFiles(db, pid, fileIds);
    let bytes = 0;
    fileIds = fileIds.filter((id) => {
      const file = sizes.get(id);
      if (!file || file.size > richImageMaxBytes() || bytes + file.size > fileBudget.bytes) return false;
      bytes += file.size;
      return true;
    });
  }
  const [items, dn, files] = await Promise.all([
    resolveItems(db, pid, refs.itemIds, perms),
    resolveDocs(db, pid, refs.docIds, refs.nodeIds, perms),
    withFiles && fileIds.length ? resolveFiles(db, pid, fileIds, { withData: true }) : Promise.resolve(new Map()),
  ]);
  const fileMap = new Map();
  for (const id of refs.fileIds) {
    const f = files.get(id);
    fileMap.set(id, f && f.size <= richImageMaxBytes() ? { data: f.data } : null);
  }
  return { refs: { items, docs: dn.docs, nodes: dn.nodes }, files: fileMap };
}

/**
 * Metindeki gorsel ve atif hedeflerinin en yuksek derecesi (cikti damgasi icin; hedef yoksa 0).
 * Kosullar resolveItems / resolveDocs / resolveFiles ile ayni kalmali: basimda cozulmeyen hedef
 * basliksiz "erisilemeyen oge" olur, damgayi yukseltmez. Hata yakalanmaz (dusuk damga cikmasin).
 *   data-file-id          -> ProjectDocument (uzanti ve boyut suzgeci yok; fazlasi guvenli taraf)
 *   data-item-id          -> Requirement / TestCase
 *   data-doc-id           -> Document
 *   data-node-id          -> DocumentNode ile Document'in yuksegi (dugum etiketi ogesininkini icerir)
 *   data-gitsis-diagram   -> tasiyan kayit + ayni img'deki data-file-id
 *   data-docx-grid / fill -> yalniz bicim
 *   src="data:image/..."  -> oznitelik degil; tasiyan kaydin derecesi
 */
export async function richRefsClearance(db, pid, refs, perms = null, { files = true } = {}) {
  const [items, docs, nodes, images] = [refs.itemIds, refs.docIds, refs.nodeIds, files ? refs.fileIds : []].map((ids) =>
    [...ids].filter((id) => UUID_RE.test(id)),
  );
  if (!items.length && !docs.length && !nodes.length && !images.length) return { references: 0, images: 0 };
  const L = level();
  const types = readableTypeSets(perms);
  const [row] = await db.$queryRaw`
    SELECT GREATEST(
      COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement"
        WHERE "projectId" = ${pid} AND id = ANY(${items}::text[]) AND "deletedAt" IS NULL AND "clearanceLevel" <= ${L}
          AND type = ANY(${[...types.req]}::text[])), 0),
      COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase"
        WHERE "projectId" = ${pid} AND id = ANY(${items}::text[]) AND "deletedAt" IS NULL AND "clearanceLevel" <= ${L}
          AND type = ANY(${[...types.test]}::text[])), 0),
      COALESCE((SELECT MAX("clearanceLevel") FROM "Document"
        WHERE "projectId" = ${pid} AND id = ANY(${docs}::text[]) AND "clearanceLevel" <= ${L}
          AND ${!perms || permits(perms, 'read')}), 0),
      COALESCE((SELECT MAX(GREATEST(n."clearanceLevel", d."clearanceLevel"))
        FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId"
        WHERE n.id = ANY(${nodes}::text[]) AND ${nodeVisible(pid, perms)}), 0)
    )::int AS "references",
    COALESCE((SELECT MAX("clearanceLevel") FROM "ProjectDocument"
      WHERE "projectId" = ${pid} AND id = ANY(${images}::text[]) AND "clearanceLevel" <= ${L}), 0)::int AS images`;
  return row;
}

// Quoted values are emptied first: an image caption may contain the word "data-".
const TAG_RE = /<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const UNKNOWN_DATA_RE =
  /<[a-z][^>]*[\s"'/]data-(?!(?:item-id|doc-id|node-id|file-id|gitsis-diagram|docx-grid|docx-fill)="")/i;

/** Derece kaynagi bilinmeyen data-* ozniteligi var mi (varsa damga istek tavanina cikar). */
export function hasUnknownRichData(html) {
  const s = String(html ?? '');
  return /data-/i.test(s) && UNKNOWN_DATA_RE.test(s.replace(TAG_RE, (tag) => tag.replace(/"[^"]*"/g, '""')));
}

/**
 * Yazma yolu: sanitize edilmis metni dogrular ve normallestirir.
 *  - previousHtml'de OLMAYAN (yeni) ic atif hedefi yazana gorunur olmali,
 *  - yeni gorsel kutuphanede, gorunur, PNG/JPEG ve boyut sinirinda olmali,
 *  - ic atif baglantisinin metni hedefin koduna indirgenir.
 * Donus: normallestirilmis HTML.
 */
export async function prepareRichText(
  db,
  pid,
  html,
  { previousHtml = '', perms = null, clearanceLevel = null, pendingItemCodes } = {},
) {
  const s = String(html ?? '');
  if (!s.includes('data-')) return s;
  const refs = collectRichRefs(s);
  if (isEmptyRefs(refs)) return s;
  const prev = collectRichRefs(previousHtml || '');
  const items = await resolveItems(db, pid, refs.itemIds, perms);
  // Yalnız aynı işlemde sunucunun oluşturacağı, izinleri doğrulanmış yeni hedefler.
  for (const id of refs.itemIds) {
    const code = pendingItemCodes?.get(id);
    if (code && !items.has(id)) items.set(id, { code });
  }
  for (const id of refs.itemIds)
    if (!items.has(id) && !prev.itemIds.has(id))
      throw bad('Atıf yapılan öğe bulunamadı ya da görülemiyor.', 400, 'REFERENCE_NOT_FOUND', { targetId: id });
  if (refs.docIds.size || refs.nodeIds.size) {
    const dn = await resolveDocs(db, pid, refs.docIds, refs.nodeIds, perms);
    for (const id of refs.docIds)
      if (!dn.docs.has(id) && !prev.docIds.has(id))
        throw bad('Atıf yapılan belge bulunamadı ya da görülemiyor.', 400, 'REFERENCE_NOT_FOUND', { targetId: id });
    for (const id of refs.nodeIds)
      if (!dn.nodes.has(id) && !prev.nodeIds.has(id))
        throw bad('Atıf yapılan bölüm bulunamadı ya da görülemiyor.', 400, 'REFERENCE_NOT_FOUND', { targetId: id });
  }
  if (refs.fileIds.size) {
    const L = level();
    const diagrams = diagramFileIds(s);
    const header = diagrams.size ? Prisma.sql`, substring("content" from 1 for 33) AS "header"` : Prisma.empty;
    const rows = await db.$queryRaw`SELECT "id", "ext", "size", "clearanceLevel" ${header} FROM "ProjectDocument"
      WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join([...refs.fileIds])}) AND "clearanceLevel" <= ${L}`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of refs.fileIds) {
      // A retained diagram may have a new source. Recheck the preview on every write.
      if (prev.fileIds.has(id) && !diagrams.has(id)) continue;
      const f = byId.get(id);
      if (!f) throw bad('Görsel kütüphanede bulunamadı ya da görülemiyor.', 400, 'IMAGE_NOT_FOUND', { fileId: id });
      if (!IMAGE_EXTS.has(f.ext))
        throw bad('Metne yalnız PNG / JPEG görsel eklenebilir.', 415, 'IMAGE_TYPE', { fileId: id });
      if (diagrams.has(id) && (f.ext !== '.png' || !f.header || !validPngHeader(Buffer.from(f.header))))
        throw bad('Diyagram görseli PNG olmalıdır.', 415, 'IMAGE_TYPE', { fileId: id });
      if (f.size > richImageMaxBytes())
        throw bad('Görsel boyut sınırını aşıyor.', 413, 'IMAGE_TOO_LARGE', { fileId: id, max: richImageMaxBytes() });
    }
    if (clearanceLevel != null) assertImagesClearanceRows(byId, refs.fileIds, clearanceLevel);
  }
  // Ic atif metni -> hedef kodu (baslik kayda yazilmaz).
  if (refs.itemIds.size) {
    const out = s.replace(/<a data-item-id="([0-9a-f-]{36})">([\s\S]*?)<\/a>/g, (m, id) => {
      const it = items.get(id);
      const code = it ? it.code : 'erişilemeyen öğe';
      return `<a data-item-id="${id}">${code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</a>`;
    });
    return out === s ? s : cleanRichText(out);
  }
  return s;
}

function assertImagesClearanceRows(byId, ids, clearanceLevel) {
  for (const id of ids) {
    const f = byId.get(id);
    if (f && f.clearanceLevel > clearanceLevel)
      throw bad(
        'Görselin gizlilik seviyesi öğeninkinden yüksek; önce öğenin seviyesini yükseltin ya da başka görsel seçin.',
        409,
        'IMAGE_CLEARANCE',
        { fileId: id, imageClearance: f.clearanceLevel, itemClearance: clearanceLevel },
      );
  }
}

/** Yazilan satirin GERCEK gizliligiyle gorsel denetimi (olusturma sonrasi, ayni transaction). */
export async function assertRichImagesClearance(db, pid, html, clearanceLevel) {
  const refs = collectRichRefs(html);
  if (!refs.fileIds.size) return;
  const rows = await db.$queryRaw`SELECT "id", "clearanceLevel" FROM "ProjectDocument"
    WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join([...refs.fileIds])})`;
  assertImagesClearanceRows(new Map(rows.map((r) => [r.id, r])), refs.fileIds, clearanceLevel);
}

// ---------------------------------------------------------------------------
//  Geri atiflar ve kirik atiflar
// ---------------------------------------------------------------------------
const likeOf = (attr, id) => `%${attr}="${id}"%`;

/**
 * Hedefe (oge ya da belge) metin icinden atif yapan kaynaklar.
 * Gorunmeyen / okunamayan kaynak yalniz sayi olarak (redacted) doner.
 */
export async function textReferences(db, pid, target, perms) {
  const attr = target.kind === 'document' ? 'data-doc-id' : target.kind === 'node' ? 'data-node-id' : 'data-item-id';
  const pat = likeOf(attr, String(target.id).toLowerCase());
  const L = level();
  const types = readableTypeSets(perms);
  const [reqs, tests, nodes] = await Promise.all([
    db.$queryRaw`WITH sources AS (
      SELECT id, text_id, title, type, ("clearanceLevel" <= ${L} AND type = ANY(${[...types.req]}::text[])) AS vis
      FROM "Requirement" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "description" LIKE ${pat}
        AND id <> ${target.id} LIMIT 2000
    ) SELECT vis, CASE WHEN vis THEN id END AS id, CASE WHEN vis THEN text_id END AS text_id,
        CASE WHEN vis THEN title END AS title, CASE WHEN vis THEN type END AS type FROM sources`,
    db.$queryRaw`WITH sources AS (
      SELECT id, text_id, title, type, ("clearanceLevel" <= ${L} AND type = ANY(${[...types.test]}::text[])) AS vis
      FROM "TestCase" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND ("description" LIKE ${pat} OR "preconditions" LIKE ${pat}
        -- JSON text escapes the attribute quotes of formatted steps and notes.
        OR replace(concat_ws(' ', steps::text, attributes::text), chr(92), '') LIKE ${pat})
        AND id <> ${target.id} LIMIT 2000
    ) SELECT vis, CASE WHEN vis THEN id END AS id, CASE WHEN vis THEN text_id END AS text_id,
        CASE WHEN vis THEN title END AS title, CASE WHEN vis THEN type END AS type FROM sources`,
    db.$queryRaw`WITH sources AS (
      SELECT n.id, n.kind, n.heading, n."documentId", d.code AS "docCode",
        ${nodeVisible(pid, perms)} AS vis
      FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
      WHERE n."projectId" = ${pid} AND n.body LIKE ${pat} AND n.id <> ${target.id} LIMIT 2000
    ) SELECT vis, CASE WHEN vis THEN id END AS id, CASE WHEN vis THEN kind END AS kind,
        CASE WHEN vis THEN heading END AS heading, CASE WHEN vis THEN "documentId" END AS "documentId",
        CASE WHEN vis THEN "docCode" END AS "docCode" FROM sources`,
  ]);
  const references = [];
  let redacted = 0;
  for (const r of reqs) {
    if (r.id === target.id) continue;
    if (!r.vis || !types.req.has(r.type)) redacted += 1;
    else
      references.push({
        sourceType: 'requirement',
        id: r.id,
        code: r.text_id,
        title: r.title || '',
        field: 'description',
      });
  }
  for (const r of tests) {
    if (r.id === target.id) continue;
    if (!r.vis || !types.test.has(r.type)) redacted += 1;
    else
      references.push({
        sourceType: 'testcase',
        id: r.id,
        code: r.text_id,
        title: r.title || '',
        field: 'description',
      });
  }
  for (const n of nodes) {
    if (!n.vis) redacted += 1;
    else
      references.push({
        sourceType: 'documentNode',
        id: n.id,
        code: n.docCode,
        title: n.heading || '',
        field: 'body',
        documentId: n.documentId,
      });
  }
  references.sort((a, b) => String(a.code).localeCompare(String(b.code), 'tr'));
  return { references, redacted };
}

/** Ogenin metnindeki giden atiflar (cozulmus; gorunmeyen = sayi). */
export async function outgoingReferences(db, pid, html, perms) {
  const refs = collectRichRefs(html);
  const items = await resolveItems(db, pid, refs.itemIds, perms);
  const list = [...items.values()].map((x) => ({ targetType: x.entityType, id: x.id, code: x.code, title: x.title }));
  return { references: list, unavailable: refs.itemIds.size - items.size };
}

/**
 * Kirik atiflar (tutarlilik denetimi): kaynak gorunur olmali; hedef
 *  - gorunur ve cop kutusunda -> 'trashed'
 *  - yok ya da gorunmuyor     -> 'unavailable' (ikisi ayirt edilmez; gizli sizmaz)
 */
export async function brokenReferences(db, pid, perms) {
  const L = level();
  const types = readableTypeSets(perms);
  const sources = await db.$queryRaw`
    SELECT 'requirement' AS "sourceType", r."id", r."text_id" AS code, r."type", 'description' AS field, r."description" AS html
      FROM "Requirement" r WHERE r."projectId" = ${pid} AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${L}
        AND r.type = ANY(${[...types.req]}::text[]) AND r."description" LIKE '%data-%-id=%'
    UNION ALL
    SELECT 'testcase', t."id", t."text_id", t."type", 'description', t."description"
      FROM "TestCase" t WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${L}
        AND t.type = ANY(${[...types.test]}::text[]) AND t."description" LIKE '%data-%-id=%'
    UNION ALL
    SELECT 'documentNode', n."id", d."code", NULL, 'body', n."body"
      FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId" AND d."projectId" = n."projectId"
      WHERE ${nodeVisible(pid, perms)} AND n."body" LIKE '%data-%-id=%'`;
  // Formatted test fields live in JSON columns and carry a format marker. Literal
  // text that only looks like a reference is never a source.
  const tests = await db.$queryRaw`
    SELECT "id", "text_id" AS code, "type", "preconditions", "steps", "attributes"
      FROM "TestCase" t WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${L}
        AND t.type = ANY(${[...types.test]}::text[])
        AND concat_ws(' ', t."preconditions", t."steps"::text, t."attributes"::text) LIKE ${`%${TAD_RICH}%data-%-id=%`}`;
  for (const { id, code, type, ...row } of tests) {
    const html = Array.from(tadRichFields(row), (field) => field.html).join('');
    if (html) sources.push({ sourceType: 'testcase', id, code, type, field: 'definition', html });
  }
  const visibleSources = sources.filter(
    (s) =>
      s.sourceType === 'documentNode' ||
      (s.sourceType === 'requirement' ? types.req.has(s.type) : types.test.has(s.type)),
  );
  const all = collectRichRefs(visibleSources.map((s) => s.html));
  const items = await resolveItems(db, pid, all.itemIds, perms);
  // Gorunur ama cop kutusundaki hedefler.
  const itemList = [...all.itemIds];
  const trashed = new Set();
  if (itemList.length) {
    const rows = await db.$queryRaw`
      SELECT "id" FROM "Requirement" WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join(itemList)})
        AND "deletedAt" IS NOT NULL AND "clearanceLevel" <= ${L} AND type = ANY(${[...types.req]}::text[])
      UNION ALL
      SELECT "id" FROM "TestCase" WHERE "projectId" = ${pid} AND "id" IN (${Prisma.join(itemList)})
        AND "deletedAt" IS NOT NULL AND "clearanceLevel" <= ${L} AND type = ANY(${[...types.test]}::text[])`;
    for (const r of rows) trashed.add(r.id);
  }
  const dn = await resolveDocs(db, pid, all.docIds, all.nodeIds, perms);
  const files = await resolveFiles(db, pid, all.fileIds);
  const issues = [];
  for (const s of visibleSources) {
    const r = collectRichRefs(s.html);
    const base = { sourceType: s.sourceType, sourceId: s.id, code: s.code, field: s.field };
    for (const id of r.itemIds)
      if (!items.has(id))
        issues.push({ ...base, targetKind: 'item', targetId: id, reason: trashed.has(id) ? 'trashed' : 'unavailable' });
    for (const id of r.docIds)
      if (!dn.docs.has(id)) issues.push({ ...base, targetKind: 'document', targetId: id, reason: 'unavailable' });
    for (const id of r.nodeIds)
      if (!dn.nodes.has(id)) issues.push({ ...base, targetKind: 'node', targetId: id, reason: 'unavailable' });
    for (const id of r.fileIds)
      if (!files.has(id)) issues.push({ ...base, targetKind: 'image', targetId: id, reason: 'unavailable' });
  }
  return { issues, scanned: new Set(visibleSources.map((s) => s.id)).size };
}

// ---------------------------------------------------------------------------
//  Rotalar
// ---------------------------------------------------------------------------
async function canRead(req) {
  const perms = await userPermissions(prisma, req);
  return perms;
}

function idList(v, label) {
  if (v == null) return [];
  if (!Array.isArray(v)) throw bad(`${label} dizi olmalı.`, 400, 'VALIDATION');
  if (v.length > 500) throw bad(`${label} en fazla 500 kimlik.`, 400, 'VALIDATION');
  return [...new Set(v.map((x) => String(x).toLowerCase()).filter((x) => UUID_RE.test(x)))];
}

export function richTextRouter() {
  const router = express.Router({ mergeParams: true });

  router.post(
    '/rich-text/sanitize',
    wrap(async (req, res) => {
      const html = cleanRichText(String(req.body?.html ?? ''));
      const r = collectRichRefs(html);
      res.json({
        html,
        text: richPlainText(html),
        refs: {
          itemIds: [...r.itemIds],
          documentIds: [...r.docIds],
          nodeIds: [...r.nodeIds],
          fileIds: [...r.fileIds],
        },
      });
    }),
  );

  router.post(
    '/rich-text/resolve',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await canRead(req);
      const itemIds = idList(req.body?.itemIds, 'itemIds');
      const documentIds = idList(req.body?.documentIds, 'documentIds');
      const nodeIds = idList(req.body?.nodeIds, 'nodeIds');
      const fileIds = idList(req.body?.fileIds, 'fileIds');
      const [items, dn, files] = await Promise.all([
        resolveItems(prisma, pid, itemIds, perms),
        resolveDocs(prisma, pid, documentIds, nodeIds, perms),
        permits(perms, 'read') ? resolveFiles(prisma, pid, fileIds) : Promise.resolve(new Map()),
      ]);
      res.json({
        items: itemIds.map((id) => {
          const x = items.get(id);
          return x
            ? { id, available: true, entityType: x.entityType, code: x.code, title: x.title, type: x.type }
            : { id, available: false };
        }),
        documents: documentIds.map((id) => {
          const d = dn.docs.get(id);
          return d ? { id, available: true, code: d.code, title: d.title } : { id, available: false };
        }),
        nodes: nodeIds.map((id) => {
          const n = dn.nodes.get(id);
          const d = n ? dn.docs.get(n.documentId) : null;
          return n && d
            ? {
                id,
                available: true,
                documentId: n.documentId,
                documentCode: d.code,
                sectionNumber: n.number,
                heading: n.title,
              }
            : { id, available: false };
        }),
        files: fileIds.map((id) => {
          const f = files.get(id);
          return f && f.size <= richImageMaxBytes()
            ? {
                id,
                available: true,
                size: f.size,
                clearanceLevel: f.clearanceLevel,
                url: `/api/projects/${pid}/rich-text/files/${id}`,
              }
            : { id, available: false };
        }),
      });
    }),
  );

  router.get(
    '/rich-text/files/:fileId',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const id = String(req.params.fileId).toLowerCase();
      assertUuid(id, 'fileId');
      const perms = await canRead(req);
      if (!permits(perms, 'read')) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const f = (await resolveFiles(prisma, pid, [id], { withData: true })).get(id);
      if (!f) throw bad('Görsel bulunamadı.', 404, 'NOT_FOUND');
      if (f.data.length > richImageMaxBytes()) throw bad('Görsel boyut sınırını aşıyor.', 413, 'IMAGE_TOO_LARGE');
      // Icerik koklama: yalniz gercek PNG / JPEG / GIF; SVG ve digerleri reddedilir.
      const info = sniffImage(f.data);
      if (!info) throw bad('Desteklenmeyen görsel içeriği.', 415, 'IMAGE_TYPE');
      res.setHeader('Content-Type', info.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Content-Disposition', 'inline');
      res.end(f.data);
    }),
  );

  router.get(
    '/references/check',
    wrap(async (req, res) => {
      const perms = await canRead(req);
      res.json(await brokenReferences(prisma, req.params.pid, perms));
    }),
  );

  router.get(
    '/references/:entityType/:id',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const { entityType } = req.params;
      const id = String(req.params.id).toLowerCase();
      assertUuid(id, 'id');
      const perms = await canRead(req);
      let kind;
      if (entityType === 'requirement' || entityType === 'testcase') {
        kind = 'item';
        const it = await resolveItems(prisma, pid, [id], perms);
        if (!it.has(id)) throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
      } else if (entityType === 'document' || entityType === 'documentNode') {
        kind = entityType === 'document' ? 'document' : 'node';
        const dn = await resolveDocs(prisma, pid, kind === 'document' ? [id] : [], kind === 'node' ? [id] : [], perms);
        if (kind === 'document' ? !dn.docs.has(id) : !dn.nodes.has(id))
          throw bad('Kayıt bulunamadı.', 404, 'NOT_FOUND');
      } else throw bad('entityType requirement | testcase | document | documentNode olmalı.', 400, 'VALIDATION');
      const incoming = await textReferences(prisma, pid, { kind, id }, perms);
      let outgoing = null;
      if (kind === 'item') {
        const types = readableTypeSets(perms);
        const L = level();
        const [row] = await prisma.$queryRaw`
          SELECT "description", NULL::text AS "preconditions", NULL::jsonb AS "steps", NULL::jsonb AS "attributes"
            FROM "Requirement" WHERE "projectId" = ${pid} AND "id" = ${id}
            AND "deletedAt" IS NULL AND "clearanceLevel" <= ${L} AND type = ANY(${[...types.req]}::text[])
          UNION ALL SELECT "description", "preconditions", "steps"::jsonb, "attributes"::jsonb
            FROM "TestCase" WHERE "projectId" = ${pid} AND "id" = ${id}
            AND "deletedAt" IS NULL AND "clearanceLevel" <= ${L} AND type = ANY(${[...types.test]}::text[])`;
        outgoing = await outgoingReferences(prisma, pid, itemRichHtml(row), perms);
      }
      res.json({ entityType, id, incoming: incoming.references, redacted: incoming.redacted, outgoing });
    }),
  );

  return router;
}
