// ============================================================================
//  impactEngine.js — Faz 3 (IP-3.2 / IP-3.3): uctan uca etki grafigi.
//  impact.js'in genel motoru (impact.js bu modulu yeniden disa aktarir).
//
//  Bir ya da birden cok baslangic ogesinden (gereksinim — her tip —, test,
//  sozluk terimi; belge dugumu ogesine cozulur) baslayarak:
//    - YUKARI  : alt ucundan ust ucuna bag atlamalari (agac bagi ve diger tum
//                bag tipleri; hangi ucun "ust" oldugu veri modelinden:
//                dataModel.js upperEndOf) — musteri maddesine ve kaynak
//                belgesine kadar,
//    - ASAGI   : ust ucundan alt ucuna (cocuklar, tahsis/ayrintilandirma,
//                dogrulayan testler, testlerin kosumlari, uyum kayitlari),
//    - YANAL   : yonsuz bag tipleri (ilişkili / celisir; yalniz baslangicin
//                komsulari) ve her etkilenen ogenin icinde bulundugu belge /
//                bolum, onu iceren baseline'lar (imzali mi), acik gozden
//                gecirme kampanyalari, acik oneriler / bulgular, sifirlanacak
//                onaylar, bildirilecek sahipler.
//
//  Yuruyus seviye seviye (BFS): her seviye TEK bag sorgusu + TEK dugum sorgusu
//  (N+1 yok). Her dugum yon basina en cok bir kez ziyaret edilir (dongu
//  guvenli); derinlik siniri asildiginda ust dugum `truncated` isaretlenir.
//  Cop kutusundaki ogeler yuruyuse girmez.
//
//  Gizlilik: yuruyus SQL'de gorunurluk bayragini hesaplar (clearanceLevel <=
//  okuyanin seviyesi). Gorunmeyen ogenin icerigi Express'e hic gelmez; yuruyus
//  onun uzerinden devam eder (zincir butunlugu) ama sonucta yalniz SAYI olarak
//  (`redacted`) ve yolda `{ redacted: true }` olarak yer alir. Okuma izni
//  (bilesen) olmayan ogeler de ayni bicimde sayilir.
// ============================================================================
import { currentClearance } from './access.js';
import { componentKeyOf, getModel, hopDirection } from './dataModel.js';
import { permits } from './permissions.js';
import { buildOutline } from './specDocuments.js';
import { itemOwnersBulk } from './reviewCommon.js';
import { signatureRolesOf, signatureSummary } from './docBaselines.js';
import { hazardsEnabled, hazardsTouching } from './hazardQueries.js';
import { itemRichHtml } from './tadRich.js';

export const IMPACT_DIRECTIONS = ['up', 'down', 'both'];
export const IMPACT_DEFAULT_DEPTH = 10;
export const IMPACT_MAX_DEPTH = 50;
export const IMPACT_INCLUDE = [
  'documents',
  'baselines',
  'reviews',
  'proposals',
  'findings',
  'approvals',
  'owners',
  'runs',
  'compliance',
  'changeRequests',
];
const CHUNK = 5000;
const DIR_ORDER = { origin: 0, up: 1, down: 2, side: 3 };
const LEVEL_ORDER = { user: 0, system: 1, subsystem: 2, other: 3, test: 4, glossary: 5 };
const OPEN_CAMPAIGN = ['draft', 'open', 'in_disposition'];

const uniq = (a) => [...new Set(a)];
const chunks = (a) => {
  const out = [];
  for (let i = 0; i < a.length; i += CHUNK) out.push(a.slice(i, i + CHUNK));
  return out;
};

/** Bag tiplerinin ust ucu: Map(key -> 'from' | 'to' | 'none'). */
export function linkEnds(model) {
  return new Map(model.linkTypes.map((t) => [t.key, model.upperEndOf(t.key)]));
}

export { hopDirection };

// A section selected directly or through a change request has the same roots.
// Resolve document placements in bulk, then check each underlying item's read component.
export async function impactOrigins(db, pid, targets, perms) {
  const candidates = new Map();
  let originLimitReached = false;
  const add = (kind, id) => candidates.set(id, { kind, id });
  const collect = (node) => {
    if (node.requirementId) add('requirement', node.requirementId);
    else if (node.testCaseId) add('testcase', node.testCaseId);
  };
  const nodeIds = [];
  for (const t of targets) {
    if (t.entityType === 'documentNode') nodeIds.push(t.entityId);
    else if (t.entityType === 'requirement' || t.entityType === 'testcase') add(t.entityType, t.entityId);
  }
  if (nodeIds.length && permits(perms, 'read')) {
    const fields = { id: true, documentId: true, parentNodeId: true, requirementId: true, testCaseId: true };
    const nodes = await findIn(db, 'documentNode', { projectId: pid }, fields, uniq(nodeIds));
    const sections = nodes.filter((n) => !n.requirementId && !n.testCaseId);
    for (const node of nodes) collect(node);
    if (sections.length) {
      const docs = uniq(sections.map((n) => n.documentId));
      const children = new Map();
      for (const n of await findIn(db, 'documentNode', { projectId: pid }, fields, docs, 'documentId')) {
        if (!children.has(n.parentNodeId)) children.set(n.parentNodeId, []);
        children.get(n.parentNodeId).push(n);
      }
      const stack = [...sections];
      const seen = new Set();
      const limit = candidates.size + 2000;
      while (stack.length) {
        const n = stack.pop();
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        const itemId = n.requirementId || n.testCaseId;
        if (itemId && !candidates.has(itemId) && candidates.size >= limit) {
          originLimitReached = true;
          break;
        }
        collect(n);
        for (const child of children.get(n.id) || []) if (child.documentId === n.documentId) stack.push(child);
      }
    }
  }
  const all = [...candidates.values()];
  // Only type/visibility metadata is needed before the component check.
  const items = await nodeInfo(db, pid, [...candidates.keys()], currentClearance() ?? 1);
  const origins = all.filter((o) => {
    const item = items.get(o.id);
    return (
      item?.visible &&
      !item.trashed &&
      item.kind === o.kind &&
      permits(perms, 'read', componentKeyOf(o.kind, item.type))
    );
  });
  return { origins, hiddenOrigins: all.length - origins.length, originLimitReached };
}

async function linksTouching(db, pid, ids, types, level) {
  const out = [];
  for (const part of chunks(ids)) {
    const rows = await db.$queryRaw`
      SELECT l.id, l."fromId", l."toId", l.type, l."isSuspect", l."suspectFromSource", l."suspectFromTarget",
             (l."clearanceLevel" <= ${level}::int) AS "withinClearance"
        FROM "TraceabilityLink" l
       WHERE l."projectId" = ${pid} AND l.type = ANY(${types}::text[])
         AND (l."fromId" = ANY(${part}::text[]) OR l."toId" = ANY(${part}::text[]))`;
    out.push(...rows);
  }
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

/** Dugum bilgisi: tur, gorunur mu (SQL), cop kutusunda mi, tip (yalniz gorunurse). */
async function nodeInfo(db, pid, ids, level) {
  const out = new Map();
  for (const part of chunks(ids)) {
    const rows = await db.$queryRaw`
      SELECT id, 'requirement' AS kind, ("clearanceLevel" <= ${level}::int) AS visible,
             ("deletedAt" IS NOT NULL) AS trashed,
             CASE WHEN "clearanceLevel" <= ${level}::int THEN type END AS type
        FROM "Requirement" WHERE "projectId" = ${pid} AND id = ANY(${part}::text[])
      UNION ALL
      SELECT id, 'testcase', ("clearanceLevel" <= ${level}::int), ("deletedAt" IS NOT NULL),
             CASE WHEN "clearanceLevel" <= ${level}::int THEN type END
        FROM "TestCase" WHERE "projectId" = ${pid} AND id = ANY(${part}::text[])
      UNION ALL
      SELECT id, 'glossary', true, ("deletedAt" IS NOT NULL), 'glossary'
        FROM "GlossaryTerm" WHERE "projectId" = ${pid} AND id = ANY(${part}::text[])`;
    for (const r of rows) out.set(r.id, r);
  }
  return out;
}

/**
 * Cok baslangicli seviye-senkron BFS. Her baslangic icin ayri ziyaret kumesi;
 * her seviyede tum baslangiclarin sinir dugumleri TEK sorguda.
 * @param {object} db   Prisma istemcisi (ham SQL)
 * @param {string} pid
 * @param {Array<{id:string}>} origins
 * @param {{direction?:string, maxDepth?:number, linkTypes?:string[]|null, level?:number, model?:object, sideways?:boolean}} opts
 * @returns {Promise<{ results: Array<{origin, reached: Map, truncated: boolean, truncatedCount: number}>, info: Map, links: Map, queries: number }>}
 */
export async function walkGraph(db, pid, origins, opts = {}) {
  const model = opts.model ?? (await getModel(db, pid));
  const level = opts.level ?? currentClearance() ?? 5;
  const direction = opts.direction ?? 'both';
  const maxDepth = Math.min(Math.max(opts.maxDepth ?? IMPACT_DEFAULT_DEPTH, 1), IMPACT_MAX_DEPTH);
  const types = opts.linkTypes?.length ? opts.linkTypes : model.linkTypes.map((t) => t.key);
  const ends = linkEnds(model);
  const sideways = opts.sideways !== false && direction === 'both';
  const info = opts.overlay?.info ?? (await nodeInfo(db, pid, uniq(origins.map((o) => o.id)), level));
  const linkMeta = new Map();
  const results = origins.map((o) => ({ origin: o, reached: new Map(), truncated: false, truncatedCount: 0 }));
  let frontier = origins.map((o, r) => ({ r, id: o.id, dir: 'start' }));
  let queries = 1;
  for (let depth = 1; depth <= maxDepth + 1 && frontier.length; depth++) {
    const ids = uniq(frontier.map((f) => f.id));
    const links = opts.overlay ? opts.overlay.linksAt(ids, types) : await linksTouching(db, pid, ids, types, level);
    queries += 1;
    const byEnd = new Map();
    for (const l of links) {
      linkMeta.set(l.id, l);
      for (const e of [l.fromId, l.toId]) {
        if (!byEnd.has(e)) byEnd.set(e, []);
        byEnd.get(e).push(l);
      }
    }
    const unknown = uniq(links.flatMap((l) => [l.fromId, l.toId])).filter((id) => !info.has(id));
    if (unknown.length && !opts.overlay) {
      for (const [k, v] of await nodeInfo(db, pid, unknown, level)) info.set(k, v);
      queries += 1;
    }
    const next = [];
    for (const f of frontier) {
      const res = results[f.r];
      for (const l of byEnd.get(f.id) || []) {
        const xIsFrom = l.fromId === f.id;
        const other = xIsFrom ? l.toId : l.fromId;
        if (other === f.id || other === res.origin.id) continue;
        const hop = hopDirection(ends.get(l.type) ?? 'none', xIsFrom);
        if (f.dir === 'start') {
          if (hop === 'side' ? !sideways : direction !== 'both' && hop !== direction) continue;
        } else if (hop !== f.dir) continue;
        const n = info.get(other);
        if (!n || n.trashed) continue;
        // Preserve the redacted-hop contract, but never reveal a classified
        // relationship solely because its two endpoints are visible.
        if (l.withinClearance === false && n.visible && info.get(f.id)?.visible) continue;
        const key = `${hop}:${other}`;
        if (res.reached.has(key)) continue;
        if (depth > maxDepth) {
          const parent = res.reached.get(`${f.dir}:${f.id}`);
          if (parent && !parent.truncated) {
            parent.truncated = true;
            res.truncatedCount += 1;
          }
          res.truncated = true;
          continue;
        }
        res.reached.set(key, {
          key,
          id: other,
          kind: n.kind,
          type: n.type ?? null,
          visible: Boolean(n.visible),
          dir: hop,
          depth,
          parentKey: f.dir === 'start' ? null : `${f.dir}:${f.id}`,
          parentId: f.id,
          linkId: l.id,
          linkType: l.type,
          walkerIsFrom: xIsFrom,
          linkSuspect: Boolean(l.isSuspect),
          truncated: false,
        });
        if (hop !== 'side') next.push({ r: f.r, id: other, dir: hop });
      }
    }
    frontier = next;
  }
  return { results, info, links: linkMeta, queries, maxDepth, direction, model };
}

// ---------------------------------------------------------------------------
//  Zenginlestirme (istek kapsamli istemci: gizlilik + cop kutusu SQL'de)
// ---------------------------------------------------------------------------
const REQ_FIELDS = {
  id: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  version: true,
  status: true,
  approvalStatus: true,
  locked: true,
  clearanceLevel: true,
  attributes: true,
  sourceDocumentId: true,
  sourceDocumentName: true,
  author: true,
};
const TEST_FIELDS = {
  id: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  version: true,
  status: true,
  verificationStatus: true,
  approvalStatus: true,
  locked: true,
  clearanceLevel: true,
  author: true,
};

const plain = (html, max = 160) => {
  const t = String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

async function findIn(db, model, where, select, ids, field = 'id') {
  const out = [];
  for (const part of chunks(ids))
    out.push(...(await db[model].findMany({ where: { ...where, [field]: { in: part } }, select })));
  return out;
}

/** Ogeleri kaydiyla birlikte yukler (gorunmeyenler haritada yoktur). */
export async function loadRows(db, pid, refs) {
  const reqIds = refs.filter((r) => r.kind === 'requirement').map((r) => r.id);
  const testIds = refs.filter((r) => r.kind === 'testcase').map((r) => r.id);
  const gloIds = refs.filter((r) => r.kind === 'glossary').map((r) => r.id);
  const [reqs, tests, glos] = await Promise.all([
    reqIds.length ? findIn(db, 'requirement', { projectId: pid }, REQ_FIELDS, reqIds) : [],
    testIds.length ? findIn(db, 'testCase', { projectId: pid }, TEST_FIELDS, testIds) : [],
    gloIds.length
      ? findIn(
          db,
          'glossaryTerm',
          { projectId: pid },
          { id: true, text_id: true, term: true, definition: true },
          gloIds,
        )
      : [],
  ]);
  const out = new Map();
  for (const r of reqs) out.set(r.id, { kind: 'requirement', row: r });
  for (const t of tests) out.set(t.id, { kind: 'testcase', row: t });
  for (const g of glos) out.set(g.id, { kind: 'glossary', row: { ...g, type: 'glossary', title: g.term } });
  return out;
}

/** Belge yerlesimi + bolum numaralari + belge tipi rolu. */
export async function placements(db, pid, reqIds, testIds) {
  const nodes = [
    ...(reqIds.length
      ? await findIn(
          db,
          'documentNode',
          { projectId: pid },
          { id: true, documentId: true, requirementId: true, testCaseId: true, clauseNo: true },
          reqIds,
          'requirementId',
        )
      : []),
    ...(testIds.length
      ? await findIn(
          db,
          'documentNode',
          { projectId: pid },
          { id: true, documentId: true, requirementId: true, testCaseId: true, clauseNo: true },
          testIds,
          'testCaseId',
        )
      : []),
  ];
  const docIds = uniq(nodes.map((n) => n.documentId));
  const docs = docIds.length
    ? await db.document.findMany({
        where: { projectId: pid, id: { in: docIds } },
        select: {
          id: true,
          code: true,
          title: true,
          typeKey: true,
          status: true,
          ownerId: true,
          versionLabel: true,
          sourceDocumentId: true,
          parentDocumentId: true,
        },
      })
    : [];
  const types = docs.length
    ? await db.documentType.findMany({
        where: { projectId: pid, key: { in: uniq(docs.map((d) => d.typeKey)) } },
        select: { key: true, role: true, name: true },
      })
    : [];
  const roleOf = new Map(types.map((t) => [t.key, t]));
  // Belge haritasi: okunamayan ust belgenin kimligi yanita girmez (parentDocumentId baglardan esitlenir).
  const parentIds = uniq(docs.map((d) => d.parentDocumentId).filter(Boolean));
  if (parentIds.length) {
    const seen = new Set(
      (await db.document.findMany({ where: { projectId: pid, id: { in: parentIds } }, select: { id: true } })).map(
        (d) => d.id,
      ),
    );
    for (const d of docs) if (d.parentDocumentId && !seen.has(d.parentDocumentId)) d.parentDocumentId = null;
  }
  const section = new Map();
  if (docs.length) {
    const all = await db.documentNode.findMany({
      where: { projectId: pid, documentId: { in: docs.map((d) => d.id) } },
      select: { id: true, documentId: true, parentNodeId: true, sortKey: true, kind: true },
    });
    const byDoc = new Map();
    for (const n of all) {
      if (!byDoc.has(n.documentId)) byDoc.set(n.documentId, []);
      byDoc.get(n.documentId).push(n);
    }
    for (const list of byDoc.values()) for (const o of buildOutline(list)) section.set(o.id, o.sectionNumber || '');
  }
  const sourceIds = uniq(docs.map((d) => d.sourceDocumentId).filter(Boolean));
  const sources = sourceIds.length
    ? await db.projectDocument.findMany({
        where: { projectId: pid, id: { in: sourceIds } },
        select: { id: true, fileName: true },
      })
    : [];
  const srcName = new Map(sources.map((s) => [s.id, s.fileName]));
  const docOf = new Map(
    docs.map((d) => [
      d.id,
      {
        id: d.id,
        code: d.code,
        title: d.title,
        typeKey: d.typeKey,
        typeName: roleOf.get(d.typeKey)?.name ?? null,
        role: roleOf.get(d.typeKey)?.role ?? 'generic',
        status: d.status,
        ownerId: d.ownerId,
        versionLabel: d.versionLabel,
        parentDocumentId: d.parentDocumentId,
        sourceDocument: d.sourceDocumentId
          ? { id: d.sourceDocumentId, name: srcName.get(d.sourceDocumentId) ?? null }
          : null,
      },
    ]),
  );
  const byItem = new Map();
  for (const n of nodes) {
    const d = docOf.get(n.documentId);
    if (!d) continue;
    byItem.set(n.requirementId || n.testCaseId, {
      documentId: d.id,
      documentCode: d.code,
      documentTitle: d.title,
      documentRole: d.role,
      nodeId: n.id,
      sectionNumber: section.get(n.id) ?? null,
      clauseNo: n.clauseNo ?? null,
    });
  }
  return { byItem, docOf };
}

/** Ogeyi iceren resmi baseline'lar (imza durumu ile). */
async function baselinesOf(db, pid, ids) {
  const rows = [];
  for (const part of chunks(ids))
    rows.push(
      ...(await db.snapshotItem.findMany({
        where: {
          entityType: { in: ['requirement', 'testcase'] },
          entityId: { in: part },
          snapshot: { projectId: pid, isBaseline: true },
        },
        select: { snapshotId: true, entityId: true },
      })),
    );
  const sids = uniq(rows.map((r) => r.snapshotId));
  if (!sids.length) return { list: [], byItem: new Map() };
  const [snaps, project, signatories, signatures] = await Promise.all([
    db.projectSnapshot.findMany({
      where: { projectId: pid, id: { in: sids } },
      select: {
        id: true,
        name: true,
        label: true,
        scope: true,
        documentId: true,
        documentVersionLabel: true,
        version: true,
        createdAt: true,
        moduleKey: true,
      },
    }),
    db.project.findUnique({ where: { id: pid }, select: { baselineSignatureRoles: true } }),
    db.baselineSignatory.findMany({ where: { snapshotId: { in: sids } } }),
    db.baselineSignature.findMany({ where: { snapshotId: { in: sids } } }),
  ]);
  const roles = signatureRolesOf(project || {});
  const visible = new Map(snaps.map((s) => [s.id, s]));
  const docIds = uniq(snaps.map((s) => s.documentId).filter(Boolean));
  const docs = docIds.length
    ? await db.document.findMany({ where: { projectId: pid, id: { in: docIds } }, select: { id: true, code: true } })
    : [];
  const codeOf = new Map(docs.map((d) => [d.id, d.code]));
  const itemsBy = new Map();
  const byItem = new Map();
  for (const r of rows) {
    if (!visible.has(r.snapshotId)) continue;
    if (!itemsBy.has(r.snapshotId)) itemsBy.set(r.snapshotId, []);
    itemsBy.get(r.snapshotId).push(r.entityId);
    if (!byItem.has(r.entityId)) byItem.set(r.entityId, []);
    byItem.get(r.entityId).push(r.snapshotId);
  }
  const list = snaps
    .map((s) => {
      const sum = signatureSummary(
        roles,
        signatories.filter((x) => x.snapshotId === s.id),
        signatures.filter((x) => x.snapshotId === s.id),
      );
      return {
        baselineId: s.id,
        name: s.name,
        label: s.label,
        scope: s.scope,
        documentId: s.documentId,
        documentCode: s.documentId ? (codeOf.get(s.documentId) ?? null) : null,
        versionLabel: s.documentVersionLabel ?? s.label ?? null,
        version: s.version,
        createdAt: s.createdAt,
        signatureStatus: s.scope === 'document' ? sum.status : 'unsigned',
        signed: s.scope === 'document' && sum.status === 'signed',
        itemCount: (itemsBy.get(s.id) || []).length,
        itemIds: (itemsBy.get(s.id) || []).slice(0, 500),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt || String(a.baselineId).localeCompare(String(b.baselineId)));
  return { list, byItem };
}

/**
 * Musteri maddesi mi (musteri rolundeki belgede ya da belgesiz, kaynak belgeli
 * kullanici seviyesi gereksinim)? Madde numarasi ve kaynak belgesiyle.
 */
export function customerClauseOf(kind, row, level, placement, docOf) {
  if (kind !== 'requirement') return null;
  const p = placement;
  if (!(p?.documentRole === 'customer' || (!p && level === 'user' && row.sourceDocumentId))) return null;
  const own = row.sourceDocumentId ? { id: row.sourceDocumentId, name: row.sourceDocumentName } : null;
  return {
    clauseNo: p?.clauseNo ?? row.attributes?.clause_no ?? null,
    sourceDocument: p ? (docOf.get(p.documentId)?.sourceDocument ?? own) : own,
  };
}

export const sentence = (lt, walkerIsFrom) => {
  if (!lt) return { verbTr: '', verbEn: '' };
  return walkerIsFrom
    ? { verbTr: lt.forwardNameTr, verbEn: lt.forwardNameEn }
    : { verbTr: lt.backwardNameTr, verbEn: lt.backwardNameEn };
};

/**
 * Etki raporu (bir ya da birden cok baslangic; birlesik sonuc).
 * @param {object} db     istek kapsamli Prisma istemcisi
 * @param {string} pid
 * @param {Array<{kind:'requirement'|'testcase'|'glossary', id:string}>} origins (gorunur ve okunur olmali)
 * @param {{direction?, depth?, linkTypes?, include?:string[], perms:object, offset?, limit?, treeLimit?,
 *          proposed?: object|null}} opts
 */
export async function computeImpact(db, pid, origins, opts = {}) {
  const t0 = Date.now();
  const model = opts.precomputedWalk?.model ?? (await getModel(db, pid));
  const level = currentClearance() ?? 5;
  const include = new Set(opts.include ?? IMPACT_INCLUDE);
  // Internal callers may supply a request-scoped, access-filtered walk for the same origins.
  const walk =
    opts.precomputedWalk ??
    (await walkGraph(db, pid, origins, {
      direction: opts.direction ?? 'both',
      maxDepth: opts.depth ?? IMPACT_DEFAULT_DEPTH,
      linkTypes: opts.linkTypes ?? null,
      level,
      model,
    }));
  const tWalk = Date.now();
  const originIds = new Set(origins.map((o) => o.id));
  // Birlesik dugum kumesi: yon:id basina en kucuk derinlik; hangi baslangiclar ulasti.
  const merged = new Map();
  let truncated = false;
  let truncatedCount = 0;
  walk.results.forEach((res) => {
    truncated = truncated || res.truncated;
    truncatedCount += res.truncatedCount;
    for (const e of res.reached.values()) {
      if (originIds.has(e.id)) continue;
      const cur = merged.get(e.key);
      if (!cur) merged.set(e.key, { ...e, origins: [res.origin.id], originIdx: res });
      else {
        if (!cur.origins.includes(res.origin.id)) cur.origins.push(res.origin.id);
        if (e.depth < cur.depth) merged.set(e.key, { ...e, origins: cur.origins, originIdx: res });
      }
    }
  });
  const perms = opts.perms;
  const canRead = (kind, type) =>
    kind === 'glossary'
      ? true
      : permits(perms, 'read', model.componentKeyOf(kind === 'requirement' ? 'requirement' : 'testcase', type));
  const visibleRefs = [...merged.values()].filter((e) => e.visible && canRead(e.kind, e.type));
  const rows = await loadRows(
    db,
    pid,
    [...origins, ...visibleRefs].map((e) => ({ kind: e.kind, id: e.id })),
  );
  const isShown = (e) => e.visible && rows.has(e.id) && canRead(e.kind, e.type);
  const redacted = { total: 0, up: 0, down: 0, side: 0 };
  for (const e of merged.values())
    if (!isShown(e)) {
      redacted.total += 1;
      redacted[e.dir] += 1;
    }
  const shownIds = uniq([...origins.map((o) => o.id), ...[...merged.values()].filter(isShown).map((e) => e.id)]);
  const reqIds = shownIds.filter((id) => rows.get(id)?.kind === 'requirement');
  const testIds = shownIds.filter((id) => rows.get(id)?.kind === 'testcase');
  const itemIds = [...reqIds, ...testIds];

  const want = (k) => include.has(k);
  // Belge yerlesimi gruplama icin her zaman hesaplanir.
  const place = await placements(db, pid, reqIds, testIds);
  // An ordinary CR snapshot can outlive the producing actor's access. Its
  // portable projection includes only ordinary proposals and target associations.
  const portableSource = opts.portableCrSnapshot ? { whatIfBinding: { is: null } } : {};
  const [bl, reviewItems, proposals, findings, approvals, owners, runs, compliance, crTargets] = await Promise.all([
    want('baselines') ? baselinesOf(db, pid, itemIds) : { list: [], byItem: new Map() },
    want('reviews') && itemIds.length
      ? findIn(
          db,
          'reviewItem',
          { projectId: pid, removedAt: null, campaign: { status: { in: OPEN_CAMPAIGN } } },
          {
            entityId: true,
            versionAtStart: true,
            campaign: { select: { id: true, seq: true, title: true, status: true, dueAt: true } },
          },
          itemIds,
          'entityId',
        )
      : [],
    want('proposals') && itemIds.length
      ? findIn(
          db,
          'changeProposal',
          { projectId: pid, status: 'open', ...portableSource },
          { id: true, seq: true, entityType: true, entityId: true, field: true, proposerName: true, createdAt: true },
          itemIds,
          'entityId',
        )
      : [],
    want('findings') && itemIds.length
      ? findIn(
          db,
          'reviewFinding',
          { projectId: pid, status: { notIn: ['closed', 'withdrawn'] }, campaign: { status: { not: 'cancelled' } } },
          {
            id: true,
            seq: true,
            entityType: true,
            entityId: true,
            severity: true,
            status: true,
            type: true,
            campaignId: true,
          },
          itemIds,
          'entityId',
        )
      : [],
    want('approvals') && itemIds.length
      ? findIn(
          db,
          'approval',
          { projectId: pid },
          { entityId: true, entityType: true, decision: true, voterId: true, voterName: true },
          itemIds,
          'entityId',
        )
      : [],
    want('owners') && itemIds.length
      ? itemOwnersBulk(
          db,
          pid,
          itemIds.map((id) => ({ entityType: rows.get(id).kind, entityId: id })),
        )
      : new Map(),
    want('runs') && testIds.length
      ? db.$queryRaw`SELECT DISTINCT ON ("testCaseId") id, "testCaseId", result, "executedAt", "testVersion", "contentHash"
            FROM "TestRun" WHERE "projectId" = ${pid} AND "testCaseId" = ANY(${testIds}::text[])
           ORDER BY "testCaseId", seq DESC`
      : [],
    want('compliance') && reqIds.length
      ? findIn(
          db,
          'complianceRecord',
          { projectId: pid },
          { requirementId: true, status: true, justification: true, version: true },
          reqIds,
          'requirementId',
        )
      : [],
    want('changeRequests') && itemIds.length && db.changeRequestTarget
      ? findIn(
          db,
          'changeRequestTarget',
          {
            projectId: pid,
            ...portableSource,
            changeRequest: { ...portableSource, status: { notIn: ['closed', 'rejected'] } },
          },
          {
            entityId: true,
            status: true,
            changeRequest: { select: { id: true, code: true, title: true, status: true } },
          },
          itemIds,
          'entityId',
        )
      : [],
  ]);
  const group = (list, key) => {
    const m = new Map();
    for (const x of list) {
      const k = key(x);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(x);
    }
    return m;
  };
  const reviewsBy = group(reviewItems, (x) => x.entityId);
  const proposalsBy = group(proposals, (x) => x.entityId);
  const findingsBy = group(findings, (x) => x.entityId);
  const approvalsBy = group(approvals, (x) => x.entityId);
  const runOf = new Map(runs.map((r) => [r.testCaseId, r]));
  const complianceOf = new Map(compliance.map((c) => [c.requirementId, c]));
  const crBy = group(crTargets, (x) => x.entityId);
  const blById = new Map(bl.list.map((b) => [b.baselineId, b]));

  const levelOf = (kind, type) =>
    kind === 'testcase' ? 'test' : kind === 'glossary' ? 'glossary' : (model.levelOf(type) ?? 'other');
  const codeOf = (id) => rows.get(id)?.row.text_id ?? null;
  const lt = (key) => model.linkType(key);

  const nodeView = (e, isOrigin = false) => {
    const r = rows.get(e.id);
    const row = r.row;
    const p = place.byItem.get(e.id) || null;
    const lvl = levelOf(r.kind, row.type);
    const customerClause = customerClauseOf(r.kind, row, lvl, p, place.docOf);
    const v = {
      id: e.id,
      entityType: r.kind,
      code: row.text_id,
      title: plain(row.title || row.description || row.term || ''),
      type: row.type,
      typeName: r.kind === 'glossary' ? 'Sözlük Terimi' : (model.itemType(row.type)?.nameTr ?? row.type),
      level: lvl,
      direction: isOrigin ? 'origin' : e.dir,
      depth: isOrigin ? 0 : e.depth,
      version: row.version ?? null,
      approvalStatus: row.approvalStatus ?? null,
      locked: row.locked ?? false,
      status: row.status ?? null,
      verificationStatus: row.verificationStatus ?? null,
      clearanceLevel: row.clearanceLevel ?? 1,
      document: p,
      customerClause,
      truncated: Boolean(e.truncated),
      origins: isOrigin ? [e.id] : e.origins,
    };
    if (!isOrigin) {
      const l = lt(e.linkType);
      const s = sentence(l, e.walkerIsFrom);
      const fromCode = codeOf(e.parentId);
      const parentVisible = rows.has(e.parentId);
      v.reason = {
        linkId: parentVisible ? e.linkId : null,
        linkType: e.linkType,
        linkTypeNameTr: l ? l.forwardNameTr : e.linkType,
        category: l?.category ?? null,
        ...s,
        fromId: parentVisible ? e.parentId : null,
        fromCode: fromCode,
        sentenceTr: `${fromCode ?? '[gizli]'} ${s.verbTr} ${row.text_id}`,
        sentenceEn: `${fromCode ?? '[hidden]'} ${s.verbEn} ${row.text_id}`,
        linkSuspect: parentVisible && e.linkSuspect,
      };
    }
    if (include.has('baselines'))
      v.baselines = (bl.byItem.get(e.id) || []).map((sid) => {
        const b = blById.get(sid);
        return { baselineId: sid, name: b?.name, versionLabel: b?.versionLabel, signed: Boolean(b?.signed) };
      });
    if (include.has('reviews'))
      v.reviews = (reviewsBy.get(e.id) || []).map((x) => ({
        campaignId: x.campaign.id,
        campaignCode: `GG-${x.campaign.seq}`,
        title: x.campaign.title,
        status: x.campaign.status,
        versionAtStart: x.versionAtStart,
      }));
    if (include.has('proposals'))
      v.openProposals = (proposalsBy.get(e.id) || []).map((x) => ({ id: x.id, code: `ONR-${x.seq}`, field: x.field }));
    if (include.has('findings'))
      v.openFindings = (findingsBy.get(e.id) || []).map((x) => ({
        id: x.id,
        code: `BLG-${x.seq}`,
        severity: x.severity,
        status: x.status,
        campaignId: x.campaignId,
      }));
    if (include.has('approvals')) {
      const votes = approvalsBy.get(e.id) || [];
      v.approvals = {
        approve: votes.filter((x) => x.decision === 'approve').length,
        reject: votes.filter((x) => x.decision === 'reject').length,
        // Gorev tanimi 27: duzenleme istegi yalniz varsa yazilir (eski yanit bicimi korunur).
        ...(votes.some((x) => x.decision === 'changes')
          ? { changes: votes.filter((x) => x.decision === 'changes').length }
          : {}),
        pending: votes.filter((x) => x.decision === 'pending').length,
        // Yalniz degisen (baslangic) ogenin oylari sifirlanir; digerlerinin bagi supheli olur.
        wouldReset:
          isOrigin && Boolean(opts.contentChange ?? true) ? votes.filter((x) => x.decision !== 'pending').length : 0,
      };
    }
    if (include.has('owners')) v.owners = owners.get?.(`${r.kind}:${e.id}`) ?? [];
    if (include.has('runs') && r.kind === 'testcase') {
      const run = runOf.get(e.id);
      v.lastRun = run
        ? {
            id: run.id,
            result: run.result,
            executedAt: run.executedAt,
            testVersion: run.testVersion,
            valid: run.testVersion === row.version,
          }
        : null;
      // Baslangic testse tanim degisir -> kosumlar bayatlar; dogrudan dogrulayan testse yeniden kosum gerekir.
      v.rerunNeeded = isOrigin ? Boolean(run) : e.dir === 'down' && e.depth >= 1;
      v.runsInvalidated = isOrigin && Boolean(run) && opts.contentChange !== false;
    }
    if (include.has('compliance') && r.kind === 'requirement') {
      const c = complianceOf.get(e.id);
      v.compliance = c ? { status: c.status, version: c.version, needsReassessment: true } : null;
    }
    if (include.has('changeRequests'))
      v.changeRequests = (crBy.get(e.id) || []).map((x) => ({
        id: x.changeRequest.id,
        code: x.changeRequest.code,
        status: x.changeRequest.status,
        targetStatus: x.status,
      }));
    return v;
  };

  const originViews = origins
    .filter((o) => rows.has(o.id))
    .map((o) => nodeView({ id: o.id, kind: rows.get(o.id).kind, dir: 'origin', depth: 0 }, true));
  const shown = [...merged.values()].filter(isShown);
  shown.sort(
    (a, b) =>
      DIR_ORDER[a.dir] - DIR_ORDER[b.dir] ||
      a.depth - b.depth ||
      (LEVEL_ORDER[levelOf(a.kind, rows.get(a.id).row.type)] ?? 9) -
        (LEVEL_ORDER[levelOf(b.kind, rows.get(b.id).row.type)] ?? 9) ||
      String(codeOf(a.id)).localeCompare(String(codeOf(b.id)), 'tr'),
  );
  const views = new Map(shown.map((e) => [e.key, nodeView(e)]));

  // Yol: baslangictan bu dugume (gizli adimlar { redacted: true }).
  const reachedOf = (e) => e.originIdx?.reached;
  const pathOf = (e) => {
    const steps = [];
    let cur = e;
    let guard = 0;
    const reached = reachedOf(e);
    while (cur && guard++ < IMPACT_MAX_DEPTH + 2) {
      const l = lt(cur.linkType);
      const s = sentence(l, cur.walkerIsFrom);
      const shownCur = isShown(cur);
      steps.unshift(
        shownCur
          ? {
              id: cur.id,
              code: codeOf(cur.id),
              entityType: cur.kind,
              linkId: rows.has(cur.parentId) ? cur.linkId : null,
              linkType: cur.linkType,
              ...s,
            }
          : { redacted: true, linkType: cur.linkType, ...s },
      );
      cur = cur.parentKey ? reached?.get(cur.parentKey) : null;
    }
    const o = e.originIdx?.origin;
    if (o) steps.unshift({ id: o.id, code: codeOf(o.id), entityType: rows.get(o.id)?.kind ?? o.kind, origin: true });
    return steps;
  };

  // Gruplar (tum dugumler uzerinden).
  const byDoc = new Map();
  const byLevel = new Map();
  for (const e of shown) {
    const v = views.get(e.key);
    const dk = v.document?.documentId ?? '__unplaced__';
    if (!byDoc.has(dk))
      byDoc.set(dk, {
        documentId: v.document?.documentId ?? null,
        code: v.document?.documentCode ?? null,
        title: v.document?.documentTitle ?? null,
        role: v.document?.documentRole ?? null,
        count: 0,
        up: 0,
        down: 0,
        side: 0,
        items: [],
      });
    const g = byDoc.get(dk);
    g.count += 1;
    g[e.dir] += 1;
    if (g.items.length < 500) g.items.push(e.key);
    if (!byLevel.has(v.level)) byLevel.set(v.level, { level: v.level, count: 0, up: 0, down: 0, side: 0 });
    const lg = byLevel.get(v.level);
    lg.count += 1;
    lg[e.dir] += 1;
  }
  const docGroups = [...byDoc.values()].sort(
    (a, b) => (a.documentId ? 0 : 1) - (b.documentId ? 0 : 1) || String(a.code).localeCompare(String(b.code), 'tr'),
  );
  for (const g of docGroups) {
    const d = g.documentId ? place.docOf.get(g.documentId) : null;
    if (d)
      Object.assign(g, {
        typeKey: d.typeKey,
        typeName: d.typeName,
        sourceDocument: d.sourceDocument,
        versionLabel: d.versionLabel,
      });
  }

  // Agac (ust/alt; dugumler `key` ile).
  const treeLimit = Math.min(Math.max(opts.treeLimit ?? 5000, 0), 20000);
  const childrenOf = new Map();
  let treeCount = 0;
  let treeTruncated = false;
  for (const e of shown) {
    if (treeCount >= treeLimit) {
      treeTruncated = true;
      break;
    }
    // Gorunmeyen ara dugumden gelen gorunur dugum, en yakin gorunur ataya baglanir.
    let pk = e.parentKey;
    const reached = reachedOf(e);
    let hiddenHops = 0;
    while (pk && reached?.get(pk) && !isShown(reached.get(pk))) {
      hiddenHops += 1;
      pk = reached.get(pk).parentKey;
    }
    const parent = pk ?? `origin:${e.originIdx?.origin.id}`;
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent).push({ key: e.key, ...(hiddenHops ? { redactedHops: hiddenHops } : {}) });
    treeCount += 1;
  }
  const buildTree = (parentKey, dir, guard = 0) =>
    (childrenOf.get(parentKey) || [])
      .filter((c) => c.key.startsWith(`${dir}:`))
      .map((c) => ({
        key: c.key,
        id: c.key.slice(dir.length + 1),
        ...(c.redactedHops ? { redactedHops: c.redactedHops } : {}),
        children: guard < IMPACT_MAX_DEPTH ? buildTree(c.key, dir, guard + 1) : [],
      }));
  const tree = Object.fromEntries(
    ['up', 'down', 'side'].map((dir) => [dir, origins.flatMap((o) => buildTree(`origin:${o.id}`, dir))]),
  );

  // Yanal ozet: sahipler, baseline'lar, kampanyalar.
  const ownerCount = new Map();
  // A cycle can place one item on both sides. Keep both paths, count the item once.
  const allViews = [...new Map([...views.values()].map((v) => [v.id, v])).values()];
  for (const v of [...originViews, ...allViews])
    for (const u of v.owners || []) ownerCount.set(u, (ownerCount.get(u) || 0) + 1);
  const ownerIds = [...ownerCount.keys()];
  const users = ownerIds.length
    ? await db.user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true, username: true } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, (u.name || '').trim() || u.username]));
  const campaigns = new Map();
  for (const x of reviewItems)
    if (!campaigns.has(x.campaign.id))
      campaigns.set(x.campaign.id, {
        campaignId: x.campaign.id,
        code: `GG-${x.campaign.seq}`,
        title: x.campaign.title,
        status: x.campaign.status,
        dueAt: x.campaign.dueAt,
        items: 0,
      });
  for (const x of reviewItems) campaigns.get(x.campaign.id).items += 1;

  const totals = {
    nodes: shown.length,
    up: shown.filter((e) => e.dir === 'up').length,
    down: shown.filter((e) => e.dir === 'down').length,
    side: shown.filter((e) => e.dir === 'side').length,
    requirements: allViews.filter((v) => v.entityType === 'requirement').length,
    tests: allViews.filter((v) => v.entityType === 'testcase').length,
    customerClauses: allViews.filter((v) => v.customerClause).length,
    documents: docGroups.filter((g) => g.documentId).length,
    baselines: bl.list.length,
    signedBaselines: bl.list.filter((b) => b.signed).length,
    openCampaigns: campaigns.size,
    openProposals: proposals.length,
    openFindings: findings.length,
    approvalsToReset: originViews.reduce((n, v) => n + (v.approvals?.wouldReset || 0), 0),
    approvedAffected: allViews.filter((v) => v.approvalStatus === 'Approved').length,
    testsToRerun: allViews.filter((v) => v.entityType === 'testcase').length,
    complianceToReassess: allViews.filter((v) => v.compliance).length,
    owners: ownerIds.length,
    redacted: redacted.total,
  };
  // Asama 6: metin ici atif (iz bagi DEGIL; yanal iliski): bu ogeye atif yapanlar
  // ve ogenin metnindeki atiflar. Gorunmeyen kaynak yalniz sayi (redacted).
  const textRefs = { incoming: [], outgoing: [], redacted: 0, unavailable: 0 };
  {
    const { textReferences, outgoingReferences } = await import('./richRefs.js');
    for (const o of origins) {
      if (o.kind !== 'requirement' && o.kind !== 'testcase') continue;
      const inc = await textReferences(db, pid, { kind: 'item', id: o.id }, perms);
      textRefs.incoming.push(...inc.references.map((r) => ({ ...r, originId: o.id })));
      textRefs.redacted += inc.redacted;
      const src = await (o.kind === 'requirement' ? db.requirement : db.testCase).findFirst({
        where: { id: o.id, projectId: pid },
        select: {
          description: true,
          ...(o.kind === 'testcase' ? { preconditions: true, steps: true, attributes: true } : {}),
        },
      });
      const html = itemRichHtml(src);
      if (html.some((part) => part?.includes('data-item-id'))) {
        const out = await outgoingReferences(db, pid, html, perms);
        textRefs.outgoing.push(...out.references.map((r) => ({ ...r, originId: o.id })));
        textRefs.unavailable += out.unavailable;
      }
    }
  }
  totals.textReferences = textRefs.incoming.length + textRefs.outgoing.length;
  // Adim 10 (IP-9.7): tehlike modulu ACIK projede, gosterilen ogelere bagli tehlikeler (yanal
  // bilgi: "bu gereksinim degisirse etkilenen tehlikeler"). Kapaliyken yanit aynen bugunku.
  let hazardSide = null;
  if (permits(perms, 'read') && (await hazardsEnabled(db, pid))) {
    const hz = await hazardsTouching(db, pid, { requirementIds: reqIds, testCaseIds: testIds });
    hazardSide = { hazards: hz.hazards, redacted: hz.redacted };
    totals.hazards = hz.hazards.length;
  }
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);
  const page = shown.slice(offset, offset + limit).map((e) => ({ ...views.get(e.key), key: e.key, path: pathOf(e) }));
  return {
    origins: originViews,
    visibleItemCount: allViews.length,
    direction: walk.direction,
    depth: walk.maxDepth,
    linkTypes: opts.linkTypes ?? null,
    include: [...include],
    truncated,
    truncatedCount,
    redacted,
    totals,
    total: shown.length,
    offset,
    limit,
    nextOffset: offset + limit < shown.length ? offset + limit : null,
    nodes: page,
    tree,
    treeTruncated,
    groups: {
      byDocument: docGroups,
      byLevel: [...byLevel.values()].sort((a, b) => (LEVEL_ORDER[a.level] ?? 9) - (LEVEL_ORDER[b.level] ?? 9)),
    },
    sideways: {
      textReferences: textRefs,
      documents: docGroups
        .filter((g) => g.documentId)
        .map((g) => ({ documentId: g.documentId, code: g.code, title: g.title, role: g.role, count: g.count })),
      baselines: bl.list,
      campaigns: [...campaigns.values()],
      proposals: proposals.map((x) => ({
        id: x.id,
        code: `ONR-${x.seq}`,
        entityType: x.entityType,
        entityId: x.entityId,
        field: x.field,
        proposerName: x.proposerName,
      })),
      findings: findings.map((x) => ({
        id: x.id,
        code: `BLG-${x.seq}`,
        entityType: x.entityType,
        entityId: x.entityId,
        severity: x.severity,
        status: x.status,
        campaignId: x.campaignId,
      })),
      owners: ownerIds
        .map((id) => ({ userId: id, name: nameOf.get(id) ?? null, itemCount: ownerCount.get(id) }))
        .sort((a, b) => b.itemCount - a.itemCount || String(a.name).localeCompare(String(b.name), 'tr')),
      changeRequests: uniq(crTargets.map((x) => x.changeRequest.id)).map((id) => {
        const x = crTargets.find((t) => t.changeRequest.id === id).changeRequest;
        return { id, code: x.code, title: x.title, status: x.status };
      }),
      ...(hazardSide ? { hazards: hazardSide.hazards, hazardsRedacted: hazardSide.redacted } : {}),
    },
    stats: { queries: walk.queries, walkMs: tWalk - t0, totalMs: Date.now() - t0 },
    // Tum dugumler (disa aktarma ve anlik goruntu icin; JSON yanitina konmaz).
    _all: () => shown.map((e) => ({ ...views.get(e.key), key: e.key, path: pathOf(e) })),
  };
}
