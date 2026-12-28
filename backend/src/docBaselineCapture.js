// ============================================================================
//  docBaselineCapture.js — 5a (IP-5.4): BELGE kapsamli baseline'in icerigi.
//
//  Ayni kod iki yerde kullanilir:
//    1) baseline alinirken donmus ogeler (SnapshotItem satirlari) uretilir;
//    2) "baseline'dan beri degisti mi" denetimi ve baseline <-> canli farki icin
//       CANLI durum ayni bicimde (ama yazilmadan) uretilir.
//  Boylece fark ve icerik ozeti her iki tarafta da tek bir normal bicimden
//  (stateFromItems) hesaplanir.
//
//  Yakalanan oge turleri (SnapshotItem.entityType):
//    document      belge ust verisi (kod, baslik, surum etiketi, durum, gizlilik, sahip)
//    documentNode  donmus ana hat: sira (order), bolum numarasi, baslik/metin govdesi
//    requirement / testcase   yerlestirilmis maddelerin TAM icerigi (+ nodeId, documentId)
//    link          iki ucu da kapsamda olan bag
//    externalLink  bir ucu kapsam disinda olan bag (karsi ucun kodu, basligi, SURUMU,
//                  icerik ozeti ve bulundugu belge ile — zincir uyumu raporu bunu kullanir)
//    approval      maddelerin oy satirlari
//    compliance    musteri maddelerinin uyum kayitlari
//    reviewRecord  kapsami kapsayan KAPANMIS gozden gecirme kayitlari (kanit)
//    attributeDef  oznitelik semasi;  itemType / linkType / linkRule  veri modeli;  workflow  yasam dongusu (5b)
//    testRun       kapsamdaki testlerin kosumlari (salt okunur kanit; geri yuklenmez)
//
//  Gizlilik: okumalar istek kapsamli istemciden (db.js) gecer; GORULEMEYEN icerik
//  ham SQL ile SAYILIR (hidden) — baseline alma, gizli icerik varsa reddedilir
//  (eksik baseline sessizce olusmasin). Cop kutusundaki ogeler db.js'te gizlidir.
// ============================================================================
import crypto from 'node:crypto';
import { currentClearance } from './access.js';
import { isNativeOffice } from './euroOfficeArtifact.js';
import { flatten } from './attributes.js';
import { allowedTypes } from './permissions.js';
import { getModel, VERIFICATION_LINK_TYPE } from './dataModel.js';
import { modelSnapshotRows } from './baselines.js';
import { loadWorkflowModel, workflowSnapshotRows } from './workflow.js';
import { hazardsEnabled, hazardsTouching } from './hazardQueries.js';
import { wordDiff, isContentChange } from './wordDiff.js';
import { tableDiff, stripTables } from './richDiff.js';

export const DOC_CAPTURE_VERSION = 3;
const ID_CHUNK = 5000;

/** Oge turune gore ICERIK alanlari (ldap-abac.sql gitsis_item_version_content ile ayni). */
export const CONTENT_FIELDS = {
  requirement: [
    'title',
    'description',
    'field',
    'attributes',
    'plannedVerificationMethod',
    'componentId',
    'relatedDocuments',
  ],
  testcase: ['title', 'description', 'field', 'attributes', 'preconditions', 'verificationMethod', 'steps'],
  documentNode: ['kind', 'heading', 'body', 'clauseNo'],
};
/** Kelime duzeyi farki alinan metin alanlari. */
export const TEXT_FIELDS = new Set(['title', 'description', 'preconditions', 'heading', 'body', 'field']);

const DEFAULTS = { attributes: {}, relatedDocuments: [], steps: [] };

/** Anahtar sirasindan bagimsiz kararli JSON. */
export function stable(value) {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
}
export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** Ogenin icerik alanlari (eksik alan varsayilanla). */
export function contentOf(kind, data) {
  const out = {};
  for (const f of CONTENT_FIELDS[kind] || []) {
    const v = data?.[f];
    out[f] = v === undefined || v === null ? (DEFAULTS[f] !== undefined ? DEFAULTS[f] : null) : v;
  }
  return out;
}
export const contentHashOf = (kind, data) => sha256(stable(contentOf(kind, data)));
export const sameValue = (a, b) => stable(a ?? null) === stable(b ?? null);

const chunked = (list, size = ID_CHUNK) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** Kok belge + (istenirse) zincirdeki alt belgeleri (parentDocumentId) — kok ilk. */
export async function documentScope(db, pid, rootId, includeDescendants) {
  const all = await db.document.findMany({ where: { projectId: pid }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const byId = new Map(all.map((d) => [d.id, d]));
  const root = byId.get(rootId);
  if (!root) return [];
  if (!includeDescendants) return [root];
  const kids = new Map();
  for (const d of all) {
    if (!d.parentDocumentId) continue;
    if (!kids.has(d.parentDocumentId)) kids.set(d.parentDocumentId, []);
    kids.get(d.parentDocumentId).push(d);
  }
  const out = [];
  const seen = new Set();
  const walk = (d) => {
    if (seen.has(d.id)) return;
    seen.add(d.id);
    out.push(d);
    for (const c of kids.get(d.id) || []) walk(c);
  };
  walk(root);
  return out;
}

/** Kucuk ana hat hesabi (specDocuments.buildOutline ile ayni kural; dongusel import yok). */
async function outlineOf(nodes) {
  const { buildOutline } = await import('./specDocuments.js');
  return buildOutline(nodes);
}

function linkEnd(row, entityType, placement) {
  if (!row) return null;
  return {
    entityType,
    id: row.id,
    textId: row.text_id ?? null,
    title: entityType === 'glossary' ? (row.term ?? '') : (row.title ?? ''),
    type: row.type ?? (entityType === 'glossary' ? 'Glossary' : null),
    version: row.version ?? null,
    contentHash: entityType === 'glossary' ? null : contentHashOf(entityType, row),
    clearanceLevel: row.clearanceLevel ?? 1,
    verification:
      entityType === 'testcase'
        ? {
            verificationMethod: row.verificationMethod,
            verificationStatus: row.verificationStatus,
            approvalStatus: row.approvalStatus,
          }
        : null,
    documentId: placement?.documentId ?? null,
    documentCode: placement?.documentCode ?? null,
  };
}

/**
 * Belge(ler)in donmus ogelerini uretir (yazmaz).
 * @param {object} db istek kapsamli istemci ya da transaction
 * @param {string} pid
 * @param {object[]} docs documentScope ciktisi
 * @param {{ light?: boolean, perms?: object, versionLabel?: string|null }} opts
 *   light: yalniz icerik ozeti icin gerekenler (oy, kanit, sema, kosum okunmaz)
 * @returns {Promise<{ items: Array<{entityType, entityId, data}>, clearance: number,
 *   hidden: { nodes:number, links:number, unreadable:number }, itemIds: string[], nodeIds: string[],
 *   reqIds: string[], testIds: string[] }>}
 */
export async function captureDocumentItems(db, pid, docs, opts = {}) {
  const light = Boolean(opts.light);
  const docIds = docs.map((d) => d.id);
  // Native revisions are captured by reference. Their old outlines belong to history only.
  const outlineIds = docs.filter((d) => !isNativeOffice(d)).map((d) => d.id);
  const level = currentClearance() ?? 5;
  const items = [];
  const push = (entityType, entityId, data) => items.push({ entityType, entityId, data });
  let clearance = 1;
  const raise = (l) => {
    if (Number.isInteger(l) && l > clearance) clearance = l;
  };
  if (!docIds.length) return { items, clearance, hidden: { nodes: 0, links: 0, unreadable: 0 }, itemIds: [] };

  const [hiddenRow] = await db.$queryRaw`
    SELECT COUNT(*)::int AS n FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId"
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
     WHERE n."projectId" = ${pid} AND n."documentId" = ANY(${outlineIds}::text[])
       AND (r.id IS NULL OR r."deletedAt" IS NULL) AND (t.id IS NULL OR t."deletedAt" IS NULL)
       AND (n."clearanceLevel" > ${level} OR COALESCE(r."clearanceLevel", 1) > ${level}
            OR COALESCE(t."clearanceLevel", 1) > ${level})`;
  const hidden = { nodes: hiddenRow?.n ?? 0, links: 0, unreadable: 0 };

  const allNodes = await db.documentNode.findMany({ where: { projectId: pid, documentId: { in: outlineIds } } });
  const reqIds0 = allNodes.filter((n) => n.requirementId).map((n) => n.requirementId);
  const testIds0 = allNodes.filter((n) => n.testCaseId).map((n) => n.testCaseId);
  const reqs = [];
  for (const part of chunked(reqIds0))
    reqs.push(...(await db.requirement.findMany({ where: { projectId: pid, id: { in: part } } })));
  const tests = [];
  for (const part of chunked(testIds0))
    tests.push(...(await db.testCase.findMany({ where: { projectId: pid, id: { in: part } } })));
  // Okuma izni (tip bazinda): okunamayan maddenin dugumu de alinmaz, sayilir.
  const readReq = opts.perms ? new Set(allowedTypes(opts.perms, 'read', 'requirement')) : null;
  const readTest = opts.perms ? new Set(allowedTypes(opts.perms, 'read', 'testcase')) : null;
  const reqById = new Map();
  for (const r of reqs) {
    if (readReq && !readReq.has(r.type)) hidden.unreadable += 1;
    else reqById.set(r.id, r);
  }
  const testById = new Map();
  for (const t of tests) {
    if (readTest && !readTest.has(t.type)) hidden.unreadable += 1;
    else testById.set(t.id, t);
  }
  const nodes = allNodes.filter(
    (n) => (!n.requirementId || reqById.has(n.requirementId)) && (!n.testCaseId || testById.has(n.testCaseId)),
  );
  const docById = new Map(docs.map((d) => [d.id, d]));

  // Dosya bağları da içerik özetine girer. Eski, eksiz anlık görüntülerin özeti değişmez.
  // Dosya verisi veya adı anlık görüntüye kopyalanmaz.
  const bindings = new Map();
  const fileLinks = await db.$queryRaw`
    SELECT l."documentId", l."headingId", l."fileId", f."clearanceLevel",
           EXISTS (SELECT 1 FROM "DocumentNode" h
                    WHERE h.id = l."headingId" AND h."projectId" = l."projectId" AND h."documentId" = l."documentId"
                      AND h.kind = 'heading' AND h."requirementId" IS NULL AND h."testCaseId" IS NULL
                      AND h."clearanceLevel" <= ${level}) AS "visibleHeading"
    FROM "FileIntentLink" l JOIN "ProjectDocument" f ON f.id = l."fileId" AND f."projectId" = l."projectId"
    WHERE l."projectId" = ${pid} AND l."documentId" = ANY(${docIds}::text[])
    ORDER BY l."documentId", l."fileId"`;
  const headings = new Set(nodes.filter((n) => n.kind === 'heading').map((n) => n.id));
  for (const link of fileLinks) {
    // A native conversion retains attachment anchors but excludes the old
    // outline from the snapshot. Verify the anchor without reading its text.
    const validHeading = isNativeOffice(docById.get(link.documentId))
      ? link.visibleHeading
      : headings.has(link.headingId);
    if (link.clearanceLevel > level || (link.headingId && !validHeading)) {
      hidden.links += 1;
      continue;
    }
    raise(link.clearanceLevel);
    if (!bindings.has(link.documentId)) bindings.set(link.documentId, []);
    bindings.get(link.documentId).push([link.fileId, link.headingId, link.clearanceLevel]);
  }

  // Belgeler
  let owners = new Map();
  let typeNames = new Map();
  if (!light) {
    const ownerIds = [...new Set(docs.map((d) => d.ownerId).filter(Boolean))];
    owners = new Map(
      (await db.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true } })).map((u) => [
        u.id,
        u.name,
      ]),
    );
    typeNames = new Map(
      (await db.documentType.findMany({ where: { projectId: pid }, select: { key: true, name: true } })).map((t) => [
        t.key,
        t.name,
      ]),
    );
  }
  docs.forEach((d, i) => {
    raise(d.clearanceLevel);
    push('document', d.id, {
      id: d.id,
      code: d.code,
      ...(d.documentNumber ? { documentNumber: d.documentNumber } : {}),
      ...(d.stockNumber ? { stockNumber: d.stockNumber } : {}),
      ...(isNativeOffice(d)
        ? {
            euroOfficeHash: d.euroOfficeHash,
            ...(d.euroOfficeSize != null ? { euroOfficeSize: d.euroOfficeSize } : {}),
            // Omit null entirely so historical DOCX snapshot digests stay byte-for-byte stable.
            ...(d.euroOfficeFormat != null ? { euroOfficeFormat: d.euroOfficeFormat } : {}),
          }
        : {}),
      ...(bindings.has(d.id) ? { fileLinksHash: sha256(JSON.stringify(bindings.get(d.id))) } : {}),
      title: d.title,
      versionLabel: i === 0 && opts.versionLabel != null ? opts.versionLabel : d.versionLabel,
      status: d.status,
      description: d.description,
      clearanceLevel: d.clearanceLevel,
      ownerId: d.ownerId,
      ownerName: owners.get(d.ownerId) ?? null,
      typeKey: d.typeKey,
      typeName: typeNames.get(d.typeKey) ?? null,
      parentDocumentId: d.parentDocumentId,
      componentId: d.componentId,
      root: i === 0,
      position: i,
    });
  });

  // Ana hat (belge basina DFS sirasi + o anki bolum numaralari)
  let order = 0;
  const nodeOfItem = new Map();
  for (const d of docs) {
    const outline = await outlineOf(nodes.filter((n) => n.documentId === d.id));
    for (const n of outline) {
      raise(n.clearanceLevel);
      push('documentNode', n.id, {
        id: n.id,
        documentId: n.documentId,
        parentNodeId: n.parentNodeId,
        sortKey: n.sortKey,
        kind: n.kind,
        requirementId: n.requirementId,
        testCaseId: n.testCaseId,
        heading: n.heading,
        body: n.body,
        clauseNo: n.clauseNo,
        sourcePage: n.sourcePage,
        attributes: n.attributes,
        version: n.version,
        clearanceLevel: n.clearanceLevel,
        order: order++,
        depth: n.depth,
        number: n.number,
        sectionNumber: n.sectionNumber,
        position: n.position,
        createdBy: n.createdBy,
        createdAt: n.createdAt,
      });
      if (n.requirementId) nodeOfItem.set(n.requirementId, n);
      if (n.testCaseId) nodeOfItem.set(n.testCaseId, n);
    }
  }

  // Maddeler (tam icerik)
  const reqIds = [...reqById.keys()].filter((id) => nodeOfItem.has(id));
  const testIds = [...testById.keys()].filter((id) => nodeOfItem.has(id));
  const itemIds = [...reqIds, ...testIds];
  const assignees = new Map();
  if (!light && itemIds.length) {
    const [ra, ta] = await Promise.all([
      db.requirementAssignee.findMany({
        where: { requirementId: { in: reqIds } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
      db.testCaseAssignee.findMany({
        where: { testCaseId: { in: testIds } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    for (const a of ra) assignees.set(a.requirementId, [...(assignees.get(a.requirementId) || []), a.userId]);
    for (const a of ta) assignees.set(a.testCaseId, [...(assignees.get(a.testCaseId) || []), a.userId]);
  }
  for (const id of reqIds) {
    const r = reqById.get(id);
    const n = nodeOfItem.get(id);
    raise(r.clearanceLevel);
    push('requirement', id, {
      ...flatten(r),
      assigneeIds: assignees.get(id) || [],
      nodeId: n.id,
      documentId: n.documentId,
    });
  }
  for (const id of testIds) {
    const t = testById.get(id);
    const n = nodeOfItem.get(id);
    raise(t.clearanceLevel);
    push('testcase', id, {
      ...flatten(t),
      assigneeIds: assignees.get(id) || [],
      nodeId: n.id,
      documentId: n.documentId,
    });
  }

  // Baglar: iki ucu kapsamda -> link; bir ucu disarida -> externalLink (karsi uc surumuyle).
  const inside = new Set(itemIds);
  if (itemIds.length) {
    const [hl] = await db.$queryRaw`
      SELECT COUNT(*)::int AS n FROM "TraceabilityLink"
       WHERE "projectId" = ${pid} AND ("fromId" = ANY(${itemIds}) OR "toId" = ANY(${itemIds}))
         AND "clearanceLevel" > ${level}`;
    hidden.links += hl?.n ?? 0;
    const linkRows = new Map();
    for (const part of chunked(itemIds)) {
      const rows = await db.traceabilityLink.findMany({
        where: { projectId: pid, OR: [{ fromId: { in: part } }, { toId: { in: part } }] },
      });
      for (const l of rows) linkRows.set(l.id, l);
    }
    const outsideIds = new Set();
    for (const l of linkRows.values()) {
      if (!inside.has(l.fromId)) outsideIds.add(l.fromId);
      if (!inside.has(l.toId)) outsideIds.add(l.toId);
    }
    const ends = new Map();
    const placementOf = new Map();
    const outIds = [...outsideIds];
    for (const part of chunked(outIds)) {
      const [ro, to, go, no] = await Promise.all([
        db.requirement.findMany({ where: { projectId: pid, id: { in: part } } }),
        db.testCase.findMany({ where: { projectId: pid, id: { in: part } } }),
        db.glossaryTerm.findMany({ where: { projectId: pid, id: { in: part } } }),
        db.documentNode.findMany({
          where: { projectId: pid, OR: [{ requirementId: { in: part } }, { testCaseId: { in: part } }] },
          select: { requirementId: true, testCaseId: true, documentId: true, document: { select: { code: true } } },
        }),
      ]);
      for (const n of no)
        placementOf.set(n.requirementId || n.testCaseId, { documentId: n.documentId, documentCode: n.document.code });
      for (const r of ro) {
        if (readReq && !readReq.has(r.type)) hidden.unreadable += 1;
        else ends.set(r.id, linkEnd(r, 'requirement', placementOf.get(r.id)));
      }
      for (const t of to) {
        if (readTest && !readTest.has(t.type)) hidden.unreadable += 1;
        else ends.set(t.id, linkEnd(t, 'testcase', placementOf.get(t.id)));
      }
      for (const g of go) ends.set(g.id, linkEnd(g, 'glossary', null));
    }
    for (const id of reqIds) {
      const n = nodeOfItem.get(id);
      ends.set(
        id,
        linkEnd(reqById.get(id), 'requirement', {
          documentId: n.documentId,
          documentCode: docById.get(n.documentId)?.code,
        }),
      );
    }
    for (const id of testIds) {
      const n = nodeOfItem.get(id);
      ends.set(
        id,
        linkEnd(testById.get(id), 'testcase', {
          documentId: n.documentId,
          documentCode: docById.get(n.documentId)?.code,
        }),
      );
    }
    const sorted = [...linkRows.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const l of sorted) {
      const from = ends.get(l.fromId);
      const to = ends.get(l.toId);
      if (!from || !to) continue; // karsi uc cop kutusunda / gorulemiyor
      raise(l.clearanceLevel);
      raise(from.clearanceLevel);
      raise(to.clearanceLevel);
      const base = {
        id: l.id,
        fromId: l.fromId,
        toId: l.toId,
        type: l.type,
        isSuspect: l.isSuspect,
        suspectFromSource: l.suspectFromSource,
        suspectFromTarget: l.suspectFromTarget,
        clearanceLevel: l.clearanceLevel,
        createdAt: l.createdAt,
        createdBy: l.createdBy,
        fromTextId: from.textId,
        toTextId: to.textId,
        fromTitle: from.title,
        toTitle: to.title,
        fromEntityType: from.entityType,
        toEntityType: to.entityType,
        fromVersion: from.version,
        toVersion: to.version,
        fromDocumentId: from.documentId,
        fromDocumentCode: from.documentCode,
        toDocumentId: to.documentId,
        toDocumentCode: to.documentCode,
      };
      const fromIn = inside.has(l.fromId);
      const toIn = inside.has(l.toId);
      if (fromIn && toIn) push('link', l.id, base);
      else {
        const out = fromIn ? to : from;
        const verifier = fromIn && l.type === VERIFICATION_LINK_TYPE;
        if (
          verifier &&
          (!out.verification ||
            Object.values(out.verification).some((value) => typeof value !== 'string' || !value.trim()))
        ) {
          const message =
            opts.lang === 'en'
              ? 'Verification evidence is incomplete. Check the test records.'
              : 'Doğrulama bilgileri eksik. Test kayıtlarını kontrol edin.';
          throw Object.assign(new Error(message), { status: 409, code: 'VERIFICATION_INCOMPLETE' });
        }
        push('externalLink', l.id, {
          ...base,
          insideId: fromIn ? l.fromId : l.toId,
          outsideId: out.id,
          outsideTextId: out.textId,
          outsideTitle: out.title,
          outsideEntityType: out.entityType,
          outsideType: out.type,
          outsideClearanceLevel: out.clearanceLevel,
          ...(verifier ? { outsideVerification: out.verification } : {}),
          outsideVersion: out.version,
          outsideContentHash: out.contentHash,
          outsideDocumentId: out.documentId,
          outsideDocumentCode: out.documentCode,
          direction: fromIn ? 'outgoing' : 'incoming',
        });
      }
    }
  }

  // Uyum kayitlari (musteri maddeleri)
  if (reqIds.length) {
    for (const part of chunked(reqIds)) {
      const rows = await db.complianceRecord.findMany({ where: { projectId: pid, requirementId: { in: part } } });
      for (const c of rows) {
        raise(c.clearanceLevel);
        push('compliance', c.requirementId, c);
      }
    }
  }

  const nodeIds = nodes.map((n) => n.id);
  if (!light) {
    if (itemIds.length) {
      for (const part of chunked(itemIds)) {
        const rows = await db.approval.findMany({
          where: { projectId: pid, entityId: { in: part } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        for (const a of rows) push('approval', a.id, a);
      }
    }
    const coverIds = [...itemIds, ...nodeIds];
    if (coverIds.length) {
      const records = await db.reviewRecord.findMany({
        where: { projectId: pid, entityIds: { hasSome: coverIds } },
        select: {
          id: true,
          campaignId: true,
          contentHash: true,
          signed: true,
          createdAt: true,
          entityIds: true,
          clearanceLevel: true,
          campaign: { select: { seq: true, title: true } },
        },
        orderBy: { createdAt: 'asc' },
      });
      const cover = new Set(coverIds);
      for (const rec of records) {
        raise(rec.clearanceLevel);
        push('reviewRecord', rec.id, {
          recordId: rec.id,
          campaignId: rec.campaignId,
          campaignCode: `GG-${rec.campaign.seq}`,
          title: rec.campaign.title,
          contentHash: rec.contentHash,
          signed: rec.signed,
          closedAt: rec.createdAt,
          coveredItems: rec.entityIds.filter((id) => cover.has(id)).length,
          coveredIds: rec.entityIds.filter((id) => cover.has(id)),
        });
      }
    }
    const defs = await db.attributeDefinition.findMany({
      where: { projectId: pid },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
    for (const d of defs) push('attributeDef', d.id, d);
    for (const row of modelSnapshotRows(await getModel(db, pid))) push(row.entityType, row.entityId, row.data);
    // 5b: yasam dongusu tanimlari (yerlesikte yakalanmaz; salt okunur kanit).
    const wfm = await loadWorkflowModel(db, pid);
    if (!wfm.isBuiltin) for (const row of workflowSnapshotRows(wfm)) push(row.entityType, row.entityId, row.data);
    if (testIds.length) {
      for (const part of chunked(testIds)) {
        const runs = await db.testRun.findMany({ where: { testCaseId: { in: part } }, orderBy: { seq: 'asc' } });
        // contentKey yalnız canlı karşılaştırma içindir. Yazılsaydı eski sürümün özeti kendiliğinden değişirdi.
        for (const { contentKey: _key, ...r } of runs)
          push('testRun', r.id, { ...r, testTextId: testById.get(r.testCaseId)?.text_id ?? null });
      }
    }
    // Adim 10 (IP-9.7): tehlike modulu ACIK projede, belgedeki ogelere bagli tehlikeler salt
    // okunur kanit olarak yakalanir (geri yuklenmez, farka girmez). Gorulemeyen tehlike
    // baseline'i kismi yapar (hidden.links). Kapaliyken hicbir satir eklenmez.
    if (itemIds.length && (await hazardsEnabled(db, pid))) {
      const hz = await hazardsTouching(db, pid, { requirementIds: reqIds, testCaseIds: testIds });
      hidden.links += hz.redacted;
      for (const h of hz.hazards) {
        raise(h.clearanceLevel);
        push('hazard', h.hazardId, h);
      }
    }
  }
  return { items, clearance, hidden, itemIds, nodeIds, reqIds, testIds };
}

// ---------------------------------------------------------------------------
//  Normal bicim (canli ya da donmus ogelerden)
// ---------------------------------------------------------------------------
export const linkKey = (l) => `${l.fromId}|${l.toId}|${l.type}`;

export function stateFromItems(items) {
  const st = {
    documents: new Map(),
    nodes: new Map(),
    items: new Map(),
    links: new Map(),
    compliance: new Map(),
    approvals: [],
    reviewRecords: [],
    attributeDefs: [],
    testRuns: [],
    meta: null,
  };
  for (const it of items) {
    const d = it.data || {};
    switch (it.entityType) {
      case 'document':
        st.documents.set(it.entityId, d);
        break;
      case 'documentNode':
        st.nodes.set(it.entityId, d);
        break;
      case 'requirement':
      case 'testcase':
        st.items.set(it.entityId, { entityType: it.entityType, id: it.entityId, data: d });
        break;
      case 'link':
        st.links.set(linkKey(d), { ...d, external: false });
        break;
      case 'externalLink':
        st.links.set(linkKey(d), { ...d, external: true });
        break;
      case 'compliance':
        st.compliance.set(it.entityId, d);
        break;
      case 'approval':
        st.approvals.push(d);
        break;
      case 'reviewRecord':
        st.reviewRecords.push(d);
        break;
      case 'attributeDef':
        st.attributeDefs.push(d);
        break;
      case 'testRun':
        st.testRuns.push(d);
        break;
      case 'captureMeta':
        st.meta = d;
        break;
      default:
        break;
    }
  }
  return st;
}

const cmpFirst = (a, b) => (stable(a) < stable(b) ? -1 : 1);

/** Belgenin ICERIK ozeti (degisti mi denetimi): zaman damgalari, surum sayaclari, kimlik disi alanlar girmez. */
export function documentContentHash(st) {
  const docs = [...st.documents.values()]
    .map((d) => [
      d.id,
      d.code,
      d.title,
      d.status,
      ...(d.fileLinksHash ? [d.fileLinksHash] : []),
      ...(d.euroOfficeHash ? [['euroOfficeHash', d.euroOfficeHash]] : []),
      ...(d.euroOfficeFormat != null ? [['euroOfficeFormat', d.euroOfficeFormat]] : []),
    ])
    .sort(cmpFirst);
  const nodes = [...st.nodes.values()]
    .map((n) => [
      n.id,
      n.documentId,
      n.parentNodeId ?? null,
      n.order,
      n.kind,
      n.heading ?? null,
      n.body ?? null,
      n.clauseNo ?? null,
      n.requirementId ?? null,
      n.testCaseId ?? null,
    ])
    .sort(cmpFirst);
  const items = [...st.items.values()]
    .map((i) => [i.entityType, i.id, contentOf(i.entityType, i.data), i.data.approvalStatus ?? null])
    .sort(cmpFirst);
  const links = [...st.links.keys()].sort();
  const compliance = [...st.compliance.values()]
    .map((c) => [c.requirementId, c.status, c.justification ?? '', c.remark ?? ''])
    .sort(cmpFirst);
  return sha256(stable({ docs, nodes, items, links, compliance }));
}

// ---------------------------------------------------------------------------
//  Fark
// ---------------------------------------------------------------------------
const COMPLIANCE_FIELDS = ['status', 'justification', 'remark', 'responsibleId'];

/** Iki listenin en uzun ortak alt dizisi (kimlik listeleri). Buyuk listelerde konum karsilastirmasina duser. */
function lcsKeep(a, b) {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return new Set();
  if (n * m > 4_000_000) {
    const keep = new Set();
    let last = -1;
    const posB = new Map(b.map((x, i) => [x, i]));
    for (const x of a) {
      const p = posB.get(x);
      if (p > last) {
        keep.add(x);
        last = p;
      }
    }
    return keep;
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const keep = new Set();
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      keep.add(a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return keep;
}

function fieldChange(field, from, to, { text = false } = {}) {
  const out = { field, from: from ?? null, to: to ?? null };
  if (text) {
    const hasTable = /<table/i.test(String(from ?? '')) || /<table/i.test(String(to ?? ''));
    // Asama 6: tablolar hucre duzeyinde ayrica farklanir; metin farki tablo disi kisimdir.
    const d = hasTable ? wordDiff(stripTables(from ?? ''), stripTables(to ?? '')) : wordDiff(from ?? '', to ?? '');
    out.diff = d.ops;
    out.stats = d.stats;
    if (hasTable) out.tables = tableDiff(from ?? '', to ?? '');
    if (typeof from === 'string' && typeof to === 'string' && from !== to && !isContentChange(from, to))
      out.formattingOnly = true;
  }
  return out;
}

export function nodeLabel(n, st) {
  if (!n) return '';
  if (n.kind === 'heading') return n.heading || '';
  const item = st?.items.get(n.requirementId || n.testCaseId);
  if (item) return `${item.data.text_id}${item.data.title ? ` — ${item.data.title}` : ''}`;
  if (n.clauseNo) return n.clauseNo;
  return String(n.body || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function attrLabelMap(...lists) {
  const map = new Map();
  for (const list of lists) for (const d of list || []) if (d?.key && !map.has(d.key)) map.set(d.key, d.label || d.key);
  return map;
}

/**
 * Iki belge durumunun farki.
 * @returns {{ changes: object[], summary: object }}
 */
export function diffStates(a, b) {
  const changes = [];
  const summary = {
    nodes: { added: 0, removed: 0, moved: 0, changed: 0 },
    items: { added: 0, removed: 0, changed: 0 },
    attributes: { changed: 0 },
    links: { added: 0, removed: 0 },
    approval: { changed: 0 },
    compliance: { added: 0, removed: 0, changed: 0 },
    documents: { changed: 0 },
  };

  // Belge ust verisi
  for (const [id, db] of b.documents) {
    const da = a.documents.get(id);
    if (!da) continue;
    const fields = [];
    for (const f of [
      'code',
      'title',
      'versionLabel',
      'status',
      'description',
      'clearanceLevel',
      'ownerId',
      'fileLinksHash',
      'euroOfficeHash',
      'euroOfficeFormat',
    ])
      if (!sameValue(da[f], db[f])) fields.push(fieldChange(f, da[f], db[f], { text: f === 'title' }));
    if (fields.length) {
      summary.documents.changed += 1;
      changes.push({ kind: 'document', change: 'changed', documentId: id, code: db.code, fields });
    }
  }

  // Dugumler: eklenen / cikarilan / tasinan (ust degisti ya da ortak kardesler icinde sira degisti) / icerik
  const sibA = new Map();
  const sibB = new Map();
  const sibKey = (n) => `${n.documentId}|${n.parentNodeId ?? ''}`;
  for (const n of [...a.nodes.values()].sort((x, y) => x.order - y.order)) {
    if (!sibA.has(sibKey(n))) sibA.set(sibKey(n), []);
    sibA.get(sibKey(n)).push(n.id);
  }
  for (const n of [...b.nodes.values()].sort((x, y) => x.order - y.order)) {
    if (!sibB.has(sibKey(n))) sibB.set(sibKey(n), []);
    sibB.get(sibKey(n)).push(n.id);
  }
  const reordered = new Set();
  for (const [key, listB] of sibB) {
    const listA = sibA.get(key) || [];
    const inB = new Set(listB);
    const common = new Set(listA.filter((id) => inB.has(id)));
    const ca = listA.filter((id) => common.has(id));
    const cb = listB.filter((id) => common.has(id));
    const keep = lcsKeep(ca, cb);
    for (const id of cb) if (!keep.has(id)) reordered.add(id);
  }
  const nodeChanges = [];
  for (const nb of [...b.nodes.values()].sort((x, y) => x.order - y.order)) {
    const na = a.nodes.get(nb.id);
    const ref = {
      kind: 'node',
      nodeId: nb.id,
      nodeKind: nb.kind,
      documentId: nb.documentId,
      entityType: nb.requirementId ? 'requirement' : nb.testCaseId ? 'testcase' : 'documentNode',
      entityId: nb.requirementId || nb.testCaseId || nb.id,
      label: nodeLabel(nb, b),
      toSection: nb.number || nb.sectionNumber || '',
      toOrder: nb.order,
    };
    if (!na) {
      summary.nodes.added += 1;
      nodeChanges.push({ ...ref, change: 'added', fromSection: null });
      continue;
    }
    const fromSection = na.number || na.sectionNumber || '';
    const moved =
      na.documentId !== nb.documentId ||
      (na.parentNodeId ?? null) !== (nb.parentNodeId ?? null) ||
      reordered.has(nb.id);
    if (moved) {
      summary.nodes.moved += 1;
      nodeChanges.push({
        ...ref,
        change: 'moved',
        fromSection,
        fromDocumentId: na.documentId,
        fromParentNodeId: na.parentNodeId ?? null,
        toParentNodeId: nb.parentNodeId ?? null,
        fromOrder: na.order,
      });
    }
    if (!nb.requirementId && !nb.testCaseId) {
      const fields = [];
      for (const f of CONTENT_FIELDS.documentNode)
        if (!sameValue(na[f], nb[f])) fields.push(fieldChange(f, na[f], nb[f], { text: TEXT_FIELDS.has(f) }));
      if (fields.length) {
        summary.nodes.changed += 1;
        nodeChanges.push({
          ...ref,
          change: 'changed',
          fromSection,
          fromVersion: na.version ?? null,
          toVersion: nb.version ?? null,
          fields,
        });
      }
    }
  }
  for (const na of [...a.nodes.values()].sort((x, y) => x.order - y.order)) {
    if (b.nodes.has(na.id)) continue;
    summary.nodes.removed += 1;
    nodeChanges.push({
      kind: 'node',
      change: 'removed',
      nodeId: na.id,
      nodeKind: na.kind,
      documentId: na.documentId,
      entityType: na.requirementId ? 'requirement' : na.testCaseId ? 'testcase' : 'documentNode',
      entityId: na.requirementId || na.testCaseId || na.id,
      label: nodeLabel(na, a),
      fromSection: na.number || na.sectionNumber || '',
      toSection: null,
      fromOrder: na.order,
    });
  }
  changes.push(...nodeChanges);

  // Maddeler: alan farki (kelime duzeyi), oznitelik, onay durumu
  const labels = attrLabelMap(b.attributeDefs, a.attributeDefs);
  const itemOrder = (st, id) => st.nodes.get(st.items.get(id)?.data?.nodeId)?.order ?? Number.MAX_SAFE_INTEGER;
  const idsB = [...b.items.keys()].sort((x, y) => itemOrder(b, x) - itemOrder(b, y));
  for (const id of idsB) {
    const ib = b.items.get(id);
    const ia = a.items.get(id);
    const ref = {
      kind: 'item',
      entityType: ib.entityType,
      entityId: id,
      code: ib.data.text_id,
      title: ib.data.title || '',
      toVersion: ib.data.version ?? null,
    };
    if (!ia) {
      summary.items.added += 1;
      changes.push({ ...ref, change: 'added', fromVersion: null });
      continue;
    }
    const fields = [];
    for (const f of CONTENT_FIELDS[ib.entityType]) {
      if (f === 'attributes') continue;
      const va = contentOf(ia.entityType, ia.data)[f];
      const vb = contentOf(ib.entityType, ib.data)[f];
      if (!sameValue(va, vb))
        fields.push(
          fieldChange(f, f === 'steps' ? stable(va) : va, f === 'steps' ? stable(vb) : vb, {
            text: TEXT_FIELDS.has(f) || f === 'steps',
          }),
        );
    }
    const attrs = [];
    const aa = ia.data.attributes || {};
    const ab = ib.data.attributes || {};
    for (const key of [...new Set([...Object.keys(aa), ...Object.keys(ab)])].sort()) {
      if (!sameValue(aa[key], ab[key]))
        attrs.push({ key, label: labels.get(key) || key, from: aa[key] ?? null, to: ab[key] ?? null });
    }
    const appA = { approvalStatus: ia.data.approvalStatus ?? null, locked: Boolean(ia.data.locked) };
    const appB = { approvalStatus: ib.data.approvalStatus ?? null, locked: Boolean(ib.data.locked) };
    const approval = sameValue(appA, appB) ? null : { from: appA, to: appB };
    if (!fields.length && !attrs.length && !approval) continue;
    summary.items.changed += 1;
    if (attrs.length) summary.attributes.changed += 1;
    if (approval) summary.approval.changed += 1;
    changes.push({
      ...ref,
      change: 'changed',
      fromVersion: ia.data.version ?? null,
      fields,
      attributes: attrs,
      approval,
    });
  }
  for (const [id, ia] of a.items) {
    if (b.items.has(id)) continue;
    summary.items.removed += 1;
    changes.push({
      kind: 'item',
      change: 'removed',
      entityType: ia.entityType,
      entityId: id,
      code: ia.data.text_id,
      title: ia.data.title || '',
      fromVersion: ia.data.version ?? null,
      toVersion: null,
    });
  }

  // Baglar (kimlik yerine uc+tip ile: silinip yeniden kurulan bag "ayni" sayilir)
  const linkRef = (l, change) => ({
    kind: 'link',
    change,
    linkId: l.id,
    type: l.type,
    fromId: l.fromId,
    toId: l.toId,
    fromCode: l.fromTextId,
    toCode: l.toTextId,
    fromTitle: l.fromTitle ?? '',
    toTitle: l.toTitle ?? '',
    external: Boolean(l.external),
    otherDocumentCode: l.external ? (l.outsideDocumentCode ?? null) : null,
  });
  for (const [k, l] of b.links)
    if (!a.links.has(k)) {
      summary.links.added += 1;
      changes.push(linkRef(l, 'added'));
    }
  for (const [k, l] of a.links)
    if (!b.links.has(k)) {
      summary.links.removed += 1;
      changes.push(linkRef(l, 'removed'));
    }

  // Uyum kayitlari
  const codeOf = (id) => b.items.get(id)?.data?.text_id || a.items.get(id)?.data?.text_id || id;
  for (const [rid, cb] of b.compliance) {
    const ca = a.compliance.get(rid);
    if (!ca) {
      summary.compliance.added += 1;
      changes.push({ kind: 'compliance', change: 'added', requirementId: rid, code: codeOf(rid), fields: [] });
      continue;
    }
    const fields = [];
    for (const f of COMPLIANCE_FIELDS)
      if (!sameValue(ca[f], cb[f]))
        fields.push(fieldChange(f, ca[f], cb[f], { text: f === 'justification' || f === 'remark' }));
    if (fields.length) {
      summary.compliance.changed += 1;
      changes.push({ kind: 'compliance', change: 'changed', requirementId: rid, code: codeOf(rid), fields });
    }
  }
  for (const rid of a.compliance.keys())
    if (!b.compliance.has(rid)) {
      summary.compliance.removed += 1;
      changes.push({ kind: 'compliance', change: 'removed', requirementId: rid, code: codeOf(rid), fields: [] });
    }

  summary.total = changes.length;
  return { changes, summary };
}
