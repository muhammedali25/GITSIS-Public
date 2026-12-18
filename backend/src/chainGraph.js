// ============================================================================
//  chainGraph.js — Faz 1 (IP-1.7 / IP-1.9): uyum matrisi ve matris raporlari
//  icin projenin izlenebilirlik grafigini TOPLU okur (N+1 yok).
//
//  Birkac sorgu: gorunur gereksinimler, testler, Satisfies/Verifies baglari,
//  belge dugumleri (bolum numarasi icin), belgeler, belge tipleri, bilesenler,
//  uyum kayitlari. Tum sorgular istek kapsamli Prisma (db.js) ile: gizlilik +
//  cop kutusu SQL'de; okuma izni olmayan tipler SQL where ile disarida.
//  10.000 gereksinimlik projede bellek ~ birkac MB'dir.
//
//  V6 (bag matrisi) icin EK ve ISTEGE BAGLI secenekler (varsayilan sorgular ve
//  cikti bugunkuyle aynidir):
//    allLinkTypes  : veri modelinin tum aktif bag tiplerini de okur ->
//                    g.linksOf[tip] = { down, up, side } (Map: oge -> [{ id, suspect }]).
//                    Yon model.upperEndOf'tan; yonsuz tipler yalniz `side`. Iki ucu da
//                    g'de olmayan bag (gizli / cop / okuma izni yok) HIC yer almaz.
//    withAttributes: test satirlarina `attributes` ekler (gereksinimlerde zaten var).
//    testDescriptions: test satirlarina `description` ekler (belge tablosu metni icin).
//    withHeadings  : belge dugumlerine `heading` ekler (bolum basligi sutunu icin).
//    withLabels    : test, belge ve dugum gizlilik etiketlerini ekler (cikti damgasi icin).
//  Her zaman eklenenler (yalniz ek alan): belge `parentDocumentId`, g.docOrder,
//  g.typeByKey (tip satiri; V6 S5: `generated` + `features` ile, docTypeFeatures.featuresOf
//  icin) ve okunan agac/dogrulama baglarinin supheli ciftleri (g.suspectPairs).
// ============================================================================
import { prisma, plainText } from './chainCommon.js';
import { userPermissions, allowedTypes } from './permissions.js';
import { buildOutline } from './specDocuments.js';
import { getModel, hopDirection } from './dataModel.js';

const collator = new Intl.Collator('tr', { numeric: true });
export const byTextId = (a, b) => collator.compare(a.text_id || '', b.text_id || '');

/**
 * Canlı raporda yalnızca doğrudan ve doğru yöndeki belge bağları izlenir.
 * Belge haritasını kaydetmeyen eski anlık görüntüler kendi madde bağlarını
 * kullanır. Geçmiş bir rapora bugünkü harita uygulanmaz.
 */
export function traceRelations(g) {
  if (!g.documentLinks) return { satChildren: g.satChildren, verifiers: g.verifiers };
  const tree = new Set();
  const verification = new Set();
  const key = (upper, lower) => JSON.stringify([upper, lower]);
  for (const { kind, fromDocumentId: lower, toDocumentId: upper } of g.documentLinks) {
    if (lower === upper || !g.docById.has(lower) || !g.docById.has(upper)) continue;
    if (kind === 'satisfies' || kind === 'derived') tree.add(key(upper, lower));
    if (kind === 'verifies') verification.add(key(upper, lower));
  }
  const doc = (id) => g.placement.get(id)?.documentId;
  const satChildren = new Map();
  const verifiers = new Map();
  for (const [id, children] of g.satChildren) {
    const upper = doc(id);
    if (!upper || !g.reqById.has(id)) continue;
    const valid = children.filter((child) => {
      const lower = doc(child);
      return g.reqById.has(child) && tree.has(key(upper, lower)) && !tree.has(key(lower, upper));
    });
    if (valid.length) satChildren.set(id, valid);
  }
  for (const [id, tests] of g.verifiers) {
    const upper = doc(id);
    if (!upper || !g.reqById.has(id)) continue;
    const valid = tests.filter(({ testId }) => g.testById.has(testId) && verification.has(key(upper, doc(testId))));
    if (valid.length) verifiers.set(id, valid);
  }
  return { satChildren, verifiers };
}

export async function loadProjectGraph(
  req,
  pid,
  {
    withDescriptions = true,
    db = prisma,
    readPermissions = null,
    allLinkTypes = false,
    withAttributes = false,
    withHeadings = false,
    withLabels = false,
    testDescriptions = false,
  } = {},
) {
  const perms = readPermissions ?? (await userPermissions(db, req));
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  // 1b: agac bagi + dogrulama sayilan bag tipleri projenin veri modelinden.
  const model = await getModel(db, pid);
  const verificationTypes = model.verificationLinkTypes;
  const baseLinkTypes = [model.treeLinkType, ...verificationTypes];
  const extraLinkTypes = allLinkTypes
    ? model.linkTypeKeys({ active: true }).filter((k) => !baseLinkTypes.includes(k))
    : [];
  const [reqs, tests, links, nodes, docs, types, comps, compliance, edges] = await Promise.all([
    db.requirement.findMany({
      where: { projectId: pid, type: { in: reqTypes } },
      select: {
        id: true,
        text_id: true,
        title: true,
        type: true,
        status: true,
        approvalStatus: true,
        componentId: true,
        plannedVerificationMethod: true,
        // Yalnızca bir yerleşimin varlığını kontrol et. Gizli belgenin kimliğini okuma.
        documentNode: { select: { projectId: true } },
        clearanceLevel: true,
        attributes: true,
        ...(withDescriptions ? { description: true } : {}),
      },
    }),
    db.testCase.findMany({
      where: { projectId: pid, type: { in: testTypes } },
      select: {
        id: true,
        text_id: true,
        title: true,
        type: true,
        verificationMethod: true,
        verificationStatus: true,
        approvalStatus: true,
        ...(withAttributes ? { attributes: true } : {}),
        ...(withLabels ? { clearanceLevel: true } : {}),
        ...(testDescriptions ? { description: true } : {}),
      },
    }),
    db.traceabilityLink.findMany({
      where: { projectId: pid, type: { in: [...baseLinkTypes, ...extraLinkTypes] } },
      select: { fromId: true, toId: true, type: true, isSuspect: true },
    }),
    db.documentNode.findMany({
      where: { projectId: pid },
      select: {
        id: true,
        documentId: true,
        parentNodeId: true,
        sortKey: true,
        kind: true,
        requirementId: true,
        testCaseId: true,
        clauseNo: true,
        attributes: true,
        ...(withHeadings ? { heading: true } : {}),
        ...(withLabels ? { clearanceLevel: true } : {}),
      },
    }),
    db.document.findMany({
      where: { projectId: pid },
      select: {
        id: true,
        code: true,
        title: true,
        typeKey: true,
        componentId: true,
        createdAt: true,
        parentDocumentId: true,
        ...(withLabels ? { clearanceLevel: true } : {}),
      },
    }),
    db.documentType.findMany({
      where: { projectId: pid },
      select: { key: true, role: true, name: true, sortIndex: true, generated: true, features: true },
    }),
    db.component.findMany({ where: { projectId: pid }, select: { id: true, name: true } }),
    db.complianceRecord.findMany({ where: { projectId: pid } }),
    db.documentLink?.findMany({
      where: { projectId: pid, kind: { in: ['satisfies', 'derived', 'verifies'] } },
      select: { fromDocumentId: true, toDocumentId: true, kind: true },
    }) ?? [],
  ]);
  const reqById = new Map(reqs.map((r) => [r.id, r]));
  const testById = new Map(tests.map((t) => [t.id, t]));
  const docById = new Map(docs.map((d) => [d.id, d]));
  const documentLinks = edges.filter(
    (edge) => edge.fromDocumentId !== edge.toDocumentId &&
      docById.has(edge.fromDocumentId) && docById.has(edge.toDocumentId),
  );
  // Belge haritasi: parentDocumentId baglardan esitlenir; okunamayan ust belgenin kimligi grafige girmez.
  for (const d of docs) if (d.parentDocumentId && !docById.has(d.parentDocumentId)) d.parentDocumentId = null;
  const roleOf = new Map(types.map((t) => [t.key, t.role]));
  const typeByKey = new Map(types.map((t) => [t.key, t]));
  const typeSort = new Map(types.map((t) => [t.key, t.sortIndex]));
  const compName = new Map(comps.map((c) => [c.id, c.name]));
  // Belge basina ana hat: oge -> { documentId, code, sectionNumber, order }
  const placement = new Map();
  const nodesByDoc = new Map();
  for (const n of nodes) {
    if (!docById.has(n.documentId)) continue;
    if (n.requirementId && !reqById.has(n.requirementId)) continue;
    if (n.testCaseId && !testById.has(n.testCaseId)) continue;
    if (!nodesByDoc.has(n.documentId)) nodesByDoc.set(n.documentId, []);
    nodesByDoc.get(n.documentId).push(n);
  }
  const outlines = new Map();
  for (const [docId, list] of nodesByDoc) {
    const outline = buildOutline(list);
    outlines.set(docId, outline);
    const d = docById.get(docId);
    outline.forEach((n, order) => {
      const itemId = n.requirementId || n.testCaseId;
      if (!itemId) return;
      placement.set(itemId, {
        documentId: docId,
        documentCode: d.code,
        documentTitle: d.title,
        role: roleOf.get(d.typeKey) || 'generic',
        componentId: d.componentId,
        sectionNumber: n.sectionNumber,
        order,
        nodeId: n.id,
        clauseNo: n.clauseNo,
        sourceRemoved: Boolean(n.attributes?.sourceRemoved),
        ...(withLabels ? { nodeClearance: n.clearanceLevel ?? null } : {}),
      });
    });
  }
  // Okunamayan bir belgeye yerleştirilmiş maddeyi belgesiz kök gibi gösterme.
  const hiddenPlacements = new Set();
  for (const r of reqs) {
    if (r.documentNode && !placement.has(r.id)) hiddenPlacements.add(r.id);
    delete r.documentNode;
  }
  const satChildren = new Map();
  const satParents = new Map();
  const verifiers = new Map();
  const suspectPairs = new Set();
  const linksOf = allLinkTypes ? {} : null;
  const inGraph = (id) => reqById.has(id) || testById.has(id);
  const pushHop = (bucket, x, y, suspect) => {
    if (!bucket.has(x)) bucket.set(x, []);
    const list = bucket.get(x);
    const hit = list.find((h) => h.id === y);
    if (hit) hit.suspect = hit.suspect || suspect;
    else list.push({ id: y, suspect });
  };
  for (const l of links) {
    if (l.type === model.treeLinkType) {
      if (!reqById.has(l.fromId) || !reqById.has(l.toId)) continue;
      if (!satChildren.has(l.fromId)) satChildren.set(l.fromId, []);
      satChildren.get(l.fromId).push(l.toId);
      if (!satParents.has(l.toId)) satParents.set(l.toId, []);
      satParents.get(l.toId).push(l.fromId);
      if (l.isSuspect) suspectPairs.add(`${l.fromId}>${l.toId}`);
    } else if (verificationTypes.includes(l.type) && reqById.has(l.fromId) && testById.has(l.toId)) {
      if (!verifiers.has(l.fromId)) verifiers.set(l.fromId, []);
      verifiers.get(l.fromId).push({ testId: l.toId, suspect: l.isSuspect });
      if (l.isSuspect) suspectPairs.add(`${l.fromId}>${l.toId}`);
    }
    // V6: her bag tipi (agac ve dogrulama dahil) iki ucu da gorunurse linksOf'a girer.
    if (linksOf && inGraph(l.fromId) && inGraph(l.toId) && l.fromId !== l.toId) {
      if (!linksOf[l.type]) linksOf[l.type] = { down: new Map(), up: new Map(), side: new Map() };
      const end = model.upperEndOf(l.type);
      const b = linksOf[l.type];
      pushHop(b[hopDirection(end, true)], l.fromId, l.toId, Boolean(l.isSuspect));
      pushHop(b[hopDirection(end, false)], l.toId, l.fromId, Boolean(l.isSuspect));
    }
  }
  // Oge sirasi: belge tipi sirasi, belge olusturma, belgedeki sira; belgesiz en sonda.
  const docOrder = new Map(
    [...docs]
      .sort((a, b) => (typeSort.get(a.typeKey) ?? 999) - (typeSort.get(b.typeKey) ?? 999) || a.createdAt - b.createdAt)
      .map((d, i) => [d.id, i]),
  );
  const itemOrder = (a, b) => {
    const pa = placement.get(a.id);
    const pb = placement.get(b.id);
    if (pa && pb) return docOrder.get(pa.documentId) - docOrder.get(pb.documentId) || pa.order - pb.order;
    if (pa) return -1;
    if (pb) return 1;
    return byTextId(a, b);
  };
  const complianceOf = new Map(compliance.map((c) => [c.requirementId, c]));
  const subsystemOf = (r) => {
    const p = placement.get(r.id);
    if (r.componentId && compName.has(r.componentId))
      return { key: `c:${r.componentId}`, name: compName.get(r.componentId), componentId: r.componentId };
    if (p?.componentId && compName.has(p.componentId))
      return { key: `c:${p.componentId}`, name: compName.get(p.componentId), componentId: p.componentId };
    if (p) return { key: `d:${p.documentId}`, name: p.documentTitle, documentId: p.documentId };
    return { key: 'unfiled', name: null };
  };
  // Metin boşsa başlığa düşer (açıklaması olmayan maddede matris "Metin" hücresi boş kalmasın).
  const shortText = (r, max = 1000) => plainText(r.description ?? '', max) || plainText(r.title ?? '', max);
  return {
    model,
    reqs,
    tests,
    reqById,
    testById,
    docs,
    docById,
    documentLinks,
    hiddenPlacements,
    roleOf,
    typeByKey,
    docOrder,
    outlines,
    placement,
    satChildren,
    satParents,
    verifiers,
    suspectPairs,
    linksOf,
    itemOrder,
    complianceOf,
    compName,
    subsystemOf,
    shortText,
  };
}
