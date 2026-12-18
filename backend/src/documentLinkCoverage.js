// ============================================================================
//  documentLinkCoverage.js — Belge bagi kapsamasi ve supheli sayisi
//  (denetim/belge-haritasi/SOZLESME.md §4; documentMap.js KANCA'si buradan okur).
//
//  coverageForLinks(db, pid, links, ctx) -> Map(linkId -> { coverage, suspect })
//    coverage (satisfies / verifies):
//      total   = TO belgesindeki, cagiranin okuyabildigi canli gereksinim maddeleri
//      covered = bunlardan FROM belgesindeki bir maddeye en az bir madde bagi olanlar
//                satisfies -> agaci tanimlayan bag tipi (ust = TO maddesi, alt = FROM maddesi)
//                verifies  -> dogrulama sayilan bag tipleri (gereksinim = TO, test = FROM)
//      percent = round(100 * covered / total); total = 0 ise null
//    Atıf ve diğer yapısal olmayan bağlar için coverage = null.
//    suspect = iki belgenin maddeleri arasindaki supheli madde baglari (her tip, her yon).
//
//  Gorunurluk: istek kapsamli Prisma (db.js) gizlilik etiketi + cop kutusu SQL'de;
//  okuma izni olmayan tipler SQL where ile disarida (chainGraph.js ile ayni kural).
//  Toplu: bag sayisindan bagimsiz sorgu sayisi (izin + model + 2 okuma + her ITEM_CHUNK
//  madde icin bir madde bagi okumasi; bag parametresi siniri asilmaz).
// ============================================================================
import { userPermissions, allowedTypes } from './permissions.js';
import { getModel } from './dataModel.js';

const COVERAGE_KINDS = new Set(['satisfies', 'verifies']);
/** Madde bagi sorgusunda tek `IN` listesine giden en fazla kimlik (bag parametresi siniri icin). */
export const ITEM_CHUNK = 5000;

/** Okunabilir tipler; istek yoksa (arka plan cagrisi) tip suzgeci uygulanmaz. */
async function readableTypes(db, ctx, model) {
  if (!ctx?.req) return { reqTypes: model.requirementTypes(), testTypes: model.testTypes() };
  const perms = await userPermissions(db, ctx.req);
  return {
    reqTypes: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
  };
}

const percentOf = (covered, total) => (total > 0 ? Math.round((100 * covered) / total) : null);

/**
 * @param {object} db    istek kapsamli Prisma (ya da transaction istemcisi)
 * @param {string} pid
 * @param {{id:string, fromDocumentId:string, toDocumentId:string, kind:string}[]} links
 * @param {{req?:object}} ctx
 * @returns {Promise<Map<string, {coverage: {total:number, covered:number, percent:number|null}|null, suspect:number}>>}
 */
export async function coverageForLinks(db, pid, links, ctx = {}) {
  const out = new Map();
  const list = (links || []).filter((l) => l && l.id);
  if (!list.length) return out;
  const docIds = [...new Set(list.flatMap((l) => [l.fromDocumentId, l.toDocumentId]))];
  const model = await getModel(db, pid);
  const { reqTypes, testTypes } = await readableTypes(db, ctx, model);

  const [reqs, tests] = await Promise.all([
    reqTypes.length
      ? db.requirement.findMany({
          where: {
            projectId: pid,
            type: { in: reqTypes },
            documentNode: { is: { documentId: { in: docIds }, kind: 'requirement' } },
          },
          select: { id: true, documentNode: { select: { documentId: true } } },
        })
      : [],
    testTypes.length
      ? db.testCase.findMany({
          where: {
            projectId: pid,
            type: { in: testTypes },
            documentNode: { is: { documentId: { in: docIds }, kind: 'testItem' } },
          },
          select: { id: true, documentNode: { select: { documentId: true } } },
        })
      : [],
  ]);
  // Madde -> belge; belge -> gereksinim maddeleri.
  const docOf = new Map();
  const reqsOf = new Map();
  for (const r of reqs) {
    const d = r.documentNode?.documentId;
    if (!d) continue;
    docOf.set(r.id, d);
    if (!reqsOf.has(d)) reqsOf.set(d, []);
    reqsOf.get(d).push(r.id);
  }
  for (const t of tests) {
    const d = t.documentNode?.documentId;
    if (d) docOf.set(t.id, d);
  }
  const reqIds = new Set(reqs.map((r) => r.id));
  const testIds = new Set(tests.map((t) => t.id));
  const itemIds = [...docOf.keys()];

  // Iki ucu da bu belgelerde (ve gorunur) olan madde baglari; bag satiri da istek kapsaminda suzulur.
  // Buyuk projede tek sorguda iki `IN (...)` listesi PostgreSQL bag parametresi sinirini (32767)
  // asabilir: yalniz `fromId` parcalara bolunur (parca basina ITEM_CHUNK parametre), `toId`
  // kosulu bellekte uygulanir (docOf = ayni istek kapsamli, cop kutusu disi madde kumesi).
  // Gizlilik / cop kutusu suzgeci her parca sorgusunda istek kapsamli Prisma ile SQL'de kalir.
  const itemLinks = [];
  const chunk = Number.isInteger(ctx?.itemChunk) && ctx.itemChunk > 0 ? ctx.itemChunk : ITEM_CHUNK; // test kancasi
  for (let i = 0; i < itemIds.length; i += chunk) {
    const rows = await db.traceabilityLink.findMany({
      where: { projectId: pid, fromId: { in: itemIds.slice(i, i + chunk) } },
      select: { fromId: true, toId: true, type: true, isSuspect: true },
    });
    for (const l of rows) if (docOf.has(l.toId)) itemLinks.push(l);
  }

  const tree = model.treeLinkType;
  const verification = new Set(model.verificationLinkTypes);
  // "TO maddesi|FROM belgesi" -> kapsanmis mi (tur basina).
  const coveredBy = { satisfies: new Set(), verifies: new Set() };
  const suspectPairs = new Map(); // "docA|docB" (sirali) -> sayi
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const l of itemLinks) {
    const fd = docOf.get(l.fromId);
    const td = docOf.get(l.toId);
    if (!fd || !td) continue;
    // Madde bagi: fromId = ust / gereksinim (belge bagindaki TO), toId = alt / test (belge bagindaki FROM).
    if (l.type === tree && reqIds.has(l.fromId) && reqIds.has(l.toId)) coveredBy.satisfies.add(`${l.fromId}|${td}`);
    if (verification.has(l.type) && reqIds.has(l.fromId) && testIds.has(l.toId))
      coveredBy.verifies.add(`${l.fromId}|${td}`);
    if (l.isSuspect && fd !== td) {
      const k = pairKey(fd, td);
      suspectPairs.set(k, (suspectPairs.get(k) || 0) + 1);
    }
  }

  for (const l of list) {
    const suspect = suspectPairs.get(pairKey(l.fromDocumentId, l.toDocumentId)) || 0;
    if (!COVERAGE_KINDS.has(l.kind)) {
      out.set(l.id, { coverage: null, suspect });
      continue;
    }
    const targets = reqsOf.get(l.toDocumentId) || [];
    const set = coveredBy[l.kind];
    let covered = 0;
    for (const id of targets) if (set.has(`${id}|${l.fromDocumentId}`)) covered += 1;
    out.set(l.id, {
      coverage: { total: targets.length, covered, percent: percentOf(covered, targets.length) },
      suspect,
    });
  }
  return out;
}
