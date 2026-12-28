// ============================================================================
//  chainReports.js — Faz 1 (IP-1.9, sahibin istedigi bicimde): Gereksinim
//  Izlenebilirlik Matrisi ve Dogrulama Matrisi raporlari.
//
//  GET /api/projects/:pid/reports/traceability-matrix?customerDocumentId=&format=json|xlsx&limit=&cursor=
//    Her satır görünür bir gereksinim yolunu ve varsa doğrulayan testi gösterir.
//  GET /api/projects/:pid/reports/verification-matrix?documentId=&type=&flag=&format=json|xlsx&limit=&cursor=
//    Her gereksinim: planlanan yontem, dogrulayan maddeler, durum; yontemi ya
//    da dogrulayan maddesi olmayanlar isaretlenir (noMethod / noVerifyingItem).
//  Veriler chainGraph.js ile toplu okunur (N+1 yok); JSON sayfali (cursor),
//  XLSX tum satirlar (akisla yazilir). Disa aktarma denetlenir (EXPORT).
// ============================================================================
import express from 'express';
import { openDefectCounts } from './verification.js';
import {
  prisma,
  bad,
  wrap,
  actorOf,
  auditValue,
  assertPerm,
  safeFileName,
  methodKeyOfTest,
  plannedMethodIncludes,
  plannedMethodKeys,
  PLANNED_METHODS,
  plannedMethodsLabel,
} from './chainCommon.js';
import { expectsTest } from './plannedMethods.js';
import { loadProjectGraph, byTextId, traceRelations } from './chainGraph.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { localDay } from './localTime.js';
import { COMPLIANCE_LABELS } from './compliance.js';
import { enumLabel, itemTypeLabel, prefixed } from './reportLabels.js';
import { withMatrixReadScope } from './verificationActivityAccess.js';
import { activityCoverageVerification, loadVerificationActivityCoverage } from './verificationActivityCoverage.js';
import { userPermissions, allowedTypes } from './permissions.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { getModel } from './dataModel.js';
import { linkSuggestions } from './linkSuggestions.js';

const PAGE_MAX = 2000;
const READ_ANY = ['req-system'];

/**
 * Bellekteki satirlarin bir sayfasi. `cursor` = base64url ofset (V6 bag matrisi de kullanir).
 * @param {{limit?:number|string, cursor?:string}} q
 */
export function pageOf(rows, { limit, cursor } = {}, { max = PAGE_MAX, fallback = 500 } = {}) {
  const n = Math.min(Math.max(Number(limit) || fallback, 1), max);
  const raw = cursor ? Number(Buffer.from(String(cursor), 'base64url').toString()) : 0;
  const offset = Number.isInteger(raw) && raw > 0 ? raw : 0;
  const data = rows.slice(offset, offset + n);
  return {
    data,
    nextCursor:
      offset + data.length < rows.length ? Buffer.from(String(offset + data.length)).toString('base64url') : null,
  };
}
export const PAGE_LIMIT_MAX = PAGE_MAX;
const page = (req, rows) => pageOf(rows, { limit: req.query.limit, cursor: req.query.cursor });

function itemRef(g, r) {
  if (!r) return null;
  const p = g.placement.get(r.id);
  return {
    id: r.id,
    text_id: r.text_id,
    title: r.title,
    type: r.type,
    status: r.status,
    plannedVerificationMethod: r.plannedVerificationMethod,
    documentId: p?.documentId ?? null,
    documentCode: p?.documentCode ?? null,
    sectionNumber: p?.sectionNumber ?? null,
  };
}
function testRef(g, t, suspect) {
  const p = g.placement.get(t.id);
  return {
    id: t.id,
    text_id: t.text_id,
    title: t.title,
    type: t.type,
    verificationMethod: t.verificationMethod,
    method: methodKeyOfTest(t.verificationMethod),
    verificationStatus: t.verificationStatus,
    suspect: Boolean(suspect),
    documentId: p?.documentId ?? null,
    documentCode: p?.documentCode ?? null,
    sectionNumber: p?.sectionNumber ?? null,
  };
}
// Planlanan yontem cok degerli olabilir ("T,A"): bagli test varsa ve yontemi planlananlar arasindaysa o
// gosterilir; aksi halde planlanan deger aynen (ya da testin kendi yontemi).
const methodOf = (leaf, test) => {
  const own = test ? methodKeyOfTest(test.verificationMethod) : null;
  const planned = leaf?.plannedVerificationMethod || null;
  if (!planned) return own;
  return own && plannedMethodIncludes(planned, own) ? own : planned;
};

// Bağlı testi olan madde, iki doküman arasında "doğrular" bağı kurulmamış olsa da testsiz sayılmaz.
const linkedTestsOf = (g) => (id) => (g.verifiers.get(id) || []).some((v) => g.testById.has(v.testId));

/** Basılan maddelerin, bölümlerinin ve dokümanlarının en yüksek derecesi. Grafik `withLabels` ile okunur. */
export function printedLevel(g, itemIds) {
  let level = 1;
  const bump = (v) => {
    if (v > level) level = v;
  };
  for (const id of itemIds) {
    bump((g.reqById.get(id) ?? g.testById.get(id))?.clearanceLevel);
    const place = g.placement.get(id);
    bump(place?.nodeClearance);
    bump(g.docById.get(place?.documentId)?.clearanceLevel);
  }
  return level;
}

/** Matrisin öbür Excel'leriyle aynı damga: üst ve alt bilgi, özet satırı, yanıt başlığı. */
function stamp(res, lang, marking) {
  const t = MARKS[lang];
  res.setHeader('X-Classification-Level', String(marking));
  return { banner: markText(t, marking), row: [t.marking, markLabel(t, marking)] };
}

/**
 * Eski JSON alanları rapor ve matris istemcileri için korunur. clause başlangıç,
 * system ilk alt gereksinim, subsystemPath ikinci adımdan itibaren tüm yol,
 * subsystemRequirement ise bu yolun son maddesidir. Belge süzgeci başlangıcı
 * seçer, alt yolları aynı belgeyle sınırlamaz.
 */
export function traceabilityRows(g, { customerDocumentId = null } = {}) {
  const { satChildren, verifiers } = traceRelations(g);
  const linked = linkedTestsOf(g);
  const children = new Map();
  const hasParent = new Set();
  for (const [id, ids] of satChildren) {
    if (!g.reqById.has(id)) continue;
    const list = [...new Set(ids)]
      .map((child) => g.reqById.get(child))
      .filter((child) => child && child.id !== id)
      .sort(g.itemOrder);
    children.set(id, list);
    for (const child of list) hasParent.add(child.id);
  }
  const candidates = g.reqs
    .filter((r) => !r.outside && g.reqById.has(r.id) && !g.hiddenPlacements?.has(r.id))
    .filter((r) => !customerDocumentId || g.placement.get(r.id)?.documentId === customerDocumentId)
    .sort(g.itemOrder);
  const rows = [];
  const summary = { clauses: 0, clausesWithoutSystem: 0, systemWithoutSubsystem: 0, leavesWithoutTest: 0, rows: 0 };
  const reached = new Set();
  const untested = new Set();
  const firstLeaves = new Set();
  const walk = (root) => {
    const place = g.placement.get(root.id);
    const base = {
      clause: {
        ...itemRef(g, root),
        clauseNo: place?.clauseNo || root.attributes?.clause_no || null,
        text: g.shortText(root, 500),
        sourceRemoved: Boolean(place?.sourceRemoved),
      },
      compliance: g.complianceOf.get(root.id)?.status || 'not_assessed',
    };
    summary.clauses += 1;
    if (!children.get(root.id)?.length) summary.clausesWithoutSystem += 1;

    // Yalnız geçerli yolun düğümleri döngü korumasına girer. İki farklı
    // ebeveynden aynı yaprağa giden yollar ayrı satırlar olarak korunur.
    const path = [];
    const active = new Set();
    const stack = [{ item: root, exit: false }];
    while (stack.length) {
      const { item, exit } = stack.pop();
      if (exit) {
        active.delete(item.id);
        path.pop();
        continue;
      }
      reached.add(item.id);
      active.add(item.id);
      path.push(item);
      const next = (children.get(item.id) || []).filter((child) => !active.has(child.id));
      const tests = (verifiers.get(item.id) || [])
        .map((v) => ({ test: g.testById.get(v.testId), suspect: v.suspect }))
        .filter((v) => v.test)
        .sort((a, b) => byTextId(a.test, b.test));
      if (!next.length && path.length === 2) firstLeaves.add(item.id);
      if (!next.length && !linked(item.id) && expectsTest(item.plannedVerificationMethod)) untested.add(item.id);
      if (!next.length || tests.length) {
        const first = itemRef(g, path[1]);
        const rest = path.slice(2).map((r) => itemRef(g, r));
        const group = rest.length ? g.subsystemOf(item) : null;
        const branch = {
          ...base,
          system: first,
          systemPath: first ? [first] : [],
          subsystemPath: rest,
          subsystem: group
            ? {
                name: group.name ?? null,
                componentId: group.componentId ?? null,
                documentId: group.documentId ?? null,
              }
            : null,
          subsystemRequirement: rest.at(-1) ?? null,
          requirementStatus: item.status,
          testLinked: linked(item.id),
        };
        for (const { test, suspect } of tests.length ? tests : [{}]) {
          rows.push({
            ...branch,
            test: test ? testRef(g, test, suspect) : null,
            method: methodOf(item, test),
            verificationStatus: test?.verificationStatus ?? null,
          });
        }
      }
      stack.push({ item, exit: true });
      for (let i = next.length - 1; i >= 0; i -= 1) stack.push({ item: next[i], exit: false });
    }
  };
  for (const root of candidates) if (customerDocumentId || !hasParent.has(root.id)) walk(root);
  // Kökü olmayan eski döngüler raporu boş bırakmamalı.
  if (!customerDocumentId) {
    for (const r of candidates) if (!reached.has(r.id)) walk(r);
  }
  summary.systemWithoutSubsystem = firstLeaves.size;
  summary.leavesWithoutTest = untested.size;
  summary.rows = rows.length;
  return { rows, summary };
}

/** Dogrulama matrisi satirlari (gereksinim basina). */
export function verificationRows(
  g,
  { documentId = null, type = null, method = null, activityCoverage, placedOnly = false } = {},
) {
  const { verifiers } = traceRelations(g);
  const linked = linkedTestsOf(g);
  let reqs = g.reqs.filter((r) => !g.hiddenPlacements?.has(r.id));
  if (documentId) reqs = reqs.filter((r) => g.placement.get(r.id)?.documentId === documentId);
  // V4 (ana test plani): yalniz bir belgeye yerlesmis gereksinimler (tum gereksinim belgeleri).
  if (placedOnly) reqs = reqs.filter((r) => g.placement.get(r.id)?.documentId);
  if (type) reqs = reqs.filter((r) => r.type === type);
  reqs = [...reqs].sort(g.itemOrder);
  const summary = {
    requirements: reqs.length,
    noMethod: 0,
    noVerifyingItem: 0,
    byMethod: Object.fromEntries(PLANNED_METHODS.map((k) => [k, 0])),
    byRequirementStatus: {},
    byVerification: {},
  };
  const rows = [];
  for (const r of reqs) {
    const items = (verifiers.get(r.id) || [])
      .map((v) => (g.testById.get(v.testId) ? testRef(g, g.testById.get(v.testId), v.suspect) : null))
      .filter(Boolean)
      .sort(byTextId);
    const planned = r.plannedVerificationMethod || null;
    const methods = planned ? plannedMethodKeys(planned) : [...new Set(items.map((i) => i.method).filter(Boolean))];
    if (method && !methods.includes(method)) continue;
    const coverage = activityCoverage?.get(r.id);
    const flags = {
      noMethod: !planned,
      noVerifyingItem: !linked(r.id) && !coverage?.activities.length && expectsTest(planned),
    };
    if (flags.noMethod) summary.noMethod += 1;
    if (flags.noVerifyingItem) summary.noVerifyingItem += 1;
    for (const m of methods) if (summary.byMethod[m] !== undefined) summary.byMethod[m] += 1;
    summary.byRequirementStatus[r.status] = (summary.byRequirementStatus[r.status] || 0) + 1;
    const verdicts = items.map((i) => (i.suspect ? 'Suspect' : i.verificationStatus));
    const verification = coverage
      ? activityCoverageVerification(coverage, planned, items)
      : !items.length
        ? 'Not Verified'
        : verdicts.includes('Failed')
          ? 'Failed'
          : verdicts.every((v) => v === 'Passed')
            ? 'Verified'
            : verdicts.includes('Passed')
              ? 'Partially Verified'
              : 'Not Verified';
    summary.byVerification[verification] = (summary.byVerification[verification] || 0) + 1;
    rows.push({
      ...itemRef(g, r),
      version: r.version ?? null,
      effectiveMethods: methods,
      verifyingItems: items,
      ...(coverage ? { verifyingActivities: coverage.activities, activityCoveragePartial: coverage.partial } : {}),
      requirementStatus: r.status,
      verification,
      flags,
    });
  }
  summary.requirements = rows.length;
  // Uyumluluk: byStatus = byRequirementStatus (ESKI ad; GERCEKTE gereksinim durumunu sayar).
  summary.byStatus = summary.byRequirementStatus;
  return { rows, summary };
}

/** Basılan doğrulama faaliyetlerinin ve kanıt dosyalarının en yüksek derecesi. */
async function activityLevel(db, pid, rows) {
  const activities = rows.flatMap((x) => x.verifyingActivities ?? []);
  if (!activities.length) return 1;
  const max = (model, ids) =>
    model.aggregate({ where: { projectId: pid, id: { in: [...new Set(ids)] } }, _max: { clearanceLevel: true } });
  const found = await Promise.all([
    max(
      db.requirementVerificationActivity,
      activities.map((a) => a.id),
    ),
    max(db.projectDocument, activities.map((a) => a.evidence?.id).filter(Boolean)),
  ]);
  return Math.max(1, ...found.map((x) => x._max.clearanceLevel ?? 1));
}

async function exportAudit(req, pid, entityType, payload, message) {
  await prisma.auditLog.create({
    data: {
      projectId: pid,
      action: 'EXPORT',
      entityType,
      actor: actorOf(req),
      field: 'xlsx',
      newValue: auditValue(payload),
      message,
    },
  });
}

/** `version` (satir ici duzenleme icin expectedVersion): grafik sorgusu secmiyorsa sayfa satirlari icin tek sorguyla doldurulur. */
export async function attachVersions(db, pid, rows) {
  const missing = rows.filter((x) => x.version === null || x.version === undefined);
  if (!missing.length) return;
  const found = await db.requirement.findMany({
    where: { projectId: pid, id: { in: missing.map((x) => x.id) } },
    select: { id: true, version: true },
  });
  const byId = new Map(found.map((x) => [x.id, x.version]));
  for (const x of missing) x.version = byId.get(x.id) ?? null;
}

const mLabel = (k, lang) => (k ? plannedMethodsLabel(k, lang, { codes: true }) || String(k) : '');

// ---------------------------------------------------------------------------
//  50 madde (34): bagsiz madde raporu
//    GET /api/projects/:pid/reports/orphans?documentId=&format=json|xlsx&lang=
//  Beklenti belge haritasindan gelir (DocumentLink): FROM belgesindeki madde TO belgesindeki
//  bir maddeye baglanmali. Belge bagi olmayan (serbest duran) belge hic isaretlenmez.
//    satisfies / derived : FROM gereksinimi -> TO gereksinimine agac bagi (ust = TO maddesi)
//                eksikse FROM maddesi `noUpstream`, TO maddesinin hic alti yoksa `noDownstream`
//    verifies  : FROM test maddesi -> TO gereksinimine dogrulama bagi (gereksinim = TO maddesi)
//                eksikse test `noUpstream`, dogrulayani olmayan TO gereksinimi `unverified`
//    references: beklenti dogurmaz.
//  Bir madde birden cok belge bagindan beklenti alabilir: herhangi biri karsilaniyorsa bagli sayilir.
//  Gorunurluk: istek kapsamli Prisma (gizlilik + cop kutusu SQL'de), okunamayan belgeye giden
//  belge bagi ve okunamayan tipler hic hesaba girmez. Toplu: madde bagi okumasi parcali (ITEM_CHUNK).
// ---------------------------------------------------------------------------
export const ORPHAN_CATEGORIES = ['noUpstream', 'noDownstream', 'unverified'];
const ORPHAN_ITEM_CHUNK = 5000;

export async function orphanRows(db, req, pid, { documentId = null } = {}) {
  const [docs, docLinks, model, perms] = await Promise.all([
    db.document.findMany({
      where: { projectId: pid },
      select: { id: true, code: true, title: true, clearanceLevel: true },
    }),
    db.documentLink.findMany({
      where: { projectId: pid, kind: { in: ['satisfies', 'derived', 'verifies'] } },
      select: { fromDocumentId: true, toDocumentId: true, kind: true },
    }),
    getModel(db, pid),
    userPermissions(db, req),
  ]);
  const docById = new Map(docs.map((d) => [d.id, d]));
  if (documentId && !docById.has(documentId)) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  const links = docLinks.filter(
    (l) => l.fromDocumentId !== l.toDocumentId && docById.has(l.fromDocumentId) && docById.has(l.toDocumentId),
  );
  const docIds = [...new Set(links.flatMap((l) => [l.fromDocumentId, l.toDocumentId]))];
  const summary = {
    documents: 0,
    items: 0,
    ...Object.fromEntries(ORPHAN_CATEGORIES.map((k) => [k, 0])),
  };
  if (!docIds.length) return { rows: [], summary, byDocument: [], marking: 1 };
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  const select = {
    id: true,
    text_id: true,
    title: true,
    type: true,
    clearanceLevel: true,
    documentNode: { select: { documentId: true, clearanceLevel: true } },
  };
  const [reqs, tests] = await Promise.all([
    reqTypes.length
      ? db.requirement.findMany({
          where: {
            projectId: pid,
            type: { in: reqTypes },
            documentNode: { is: { documentId: { in: docIds }, kind: 'requirement' } },
          },
          select: { ...select, plannedVerificationMethod: true },
        })
      : [],
    testTypes.length
      ? db.testCase.findMany({
          where: {
            projectId: pid,
            type: { in: testTypes },
            documentNode: { is: { documentId: { in: docIds }, kind: 'testItem' } },
          },
          select,
        })
      : [],
  ]);
  const item = new Map(); // id -> { entityType, row, documentId }
  const reqsOf = new Map();
  const testsOf = new Map();
  const add = (entityType, list, byDoc) => {
    for (const row of list) {
      const d = row.documentNode?.documentId;
      if (!d) continue;
      item.set(row.id, { entityType, row, documentId: d });
      if (!byDoc.has(d)) byDoc.set(d, []);
      byDoc.get(d).push(row.id);
    }
  };
  add('requirement', reqs, reqsOf);
  add('testcase', tests, testsOf);
  const ids = [...item.keys()];
  const tree = model.treeLinkType;
  const verification = new Set(model.verificationLinkTypes);
  // Madde bagi: `fromId|toDocumentId` (ust -> alt belgesi) ve `toId|fromDocumentId`.
  const down = { tree: new Set(), verify: new Set() }; // "ustId|altBelge"
  const up = { tree: new Set(), verify: new Set() }; // "altId|ustBelge"
  const testLinks = []; // Dokümanları arasında bağ olmayan testlere giden bağlar
  for (let i = 0; i < ids.length; i += ORPHAN_ITEM_CHUNK) {
    const rows = await db.traceabilityLink.findMany({
      where: { projectId: pid, fromId: { in: ids.slice(i, i + ORPHAN_ITEM_CHUNK) } },
      select: { fromId: true, toId: true, type: true },
    });
    for (const l of rows) {
      const a = item.get(l.fromId);
      const b = item.get(l.toId);
      const kind = l.type === tree ? 'tree' : verification.has(l.type) ? 'verify' : null;
      if (!a || !kind) continue;
      if (kind === 'verify') testLinks.push(l);
      if (!b) continue;
      down[kind].add(`${l.fromId}|${b.documentId}`);
      up[kind].add(`${l.toId}|${a.documentId}`);
    }
  }
  const tested = new Set();
  for (let i = 0; i < testLinks.length; i += ORPHAN_ITEM_CHUNK) {
    const chunk = testLinks.slice(i, i + ORPHAN_ITEM_CHUNK);
    const readable = await db.testCase.findMany({
      where: { projectId: pid, id: { in: [...new Set(chunk.map((l) => l.toId))] }, type: { in: testTypes } },
      select: { id: true },
    });
    const seen = new Set(readable.map((x) => x.id));
    for (const l of chunk) if (seen.has(l.toId)) tested.add(l.fromId);
  }
  // Beklenti: id -> { category -> { expected: Set(belge), ok: boolean } }
  const expect = new Map();
  const mark = (id, category, otherDoc, ok) => {
    if (!expect.has(id)) expect.set(id, {});
    const e = expect.get(id);
    if (!e[category]) e[category] = { expected: new Set(), ok: false };
    e[category].expected.add(otherDoc);
    if (ok) e[category].ok = true;
  };
  for (const l of links) {
    const F = l.fromDocumentId;
    const T = l.toDocumentId;
    if (l.kind === 'satisfies' || l.kind === 'derived') {
      for (const id of reqsOf.get(F) || []) mark(id, 'noUpstream', T, up.tree.has(`${id}|${T}`));
      for (const id of reqsOf.get(T) || []) mark(id, 'noDownstream', F, down.tree.has(`${id}|${F}`));
    } else {
      for (const id of testsOf.get(F) || []) mark(id, 'noUpstream', T, up.verify.has(`${id}|${T}`));
      // Planı test istemeyen madde beklenti almaz. Testi başka dokümanda olan madde eksik değildir.
      for (const id of reqsOf.get(T) || [])
        if (expectsTest(item.get(id).row.plannedVerificationMethod)) mark(id, 'unverified', F, tested.has(id));
    }
  }
  const rows = [];
  const perDoc = new Map();
  let marking = 1;
  const bump = (...levels) => {
    marking = Math.max(marking, ...levels.map((v) => v ?? 1));
  };
  for (const [id, e] of expect) {
    const it = item.get(id);
    if (documentId && it.documentId !== documentId) continue;
    const doc = docById.get(it.documentId);
    bump(doc.clearanceLevel);
    if (!perDoc.has(doc.id))
      perDoc.set(doc.id, {
        documentId: doc.id,
        documentCode: doc.code,
        documentTitle: doc.title,
        items: 0,
        ...Object.fromEntries(ORPHAN_CATEGORIES.map((k) => [k, 0])),
      });
    const d = perDoc.get(doc.id);
    d.items += 1;
    for (const category of ORPHAN_CATEGORIES) {
      const c = e[category];
      if (!c || c.ok) continue;
      d[category] += 1;
      bump(it.row.clearanceLevel, it.row.documentNode.clearanceLevel);
      bump(...[...c.expected].map((x) => docById.get(x)?.clearanceLevel));
      rows.push({
        category,
        entityType: it.entityType,
        id,
        text_id: it.row.text_id,
        title: it.row.title || '',
        type: it.row.type,
        documentId: doc.id,
        documentCode: doc.code,
        expectedDocuments: [...c.expected]
          .map((x) => docById.get(x)?.code)
          .filter(Boolean)
          .sort(),
      });
    }
  }
  const order = (x) => ORPHAN_CATEGORIES.indexOf(x);
  rows.sort(
    (a, b) =>
      a.documentCode.localeCompare(b.documentCode) ||
      order(a.category) - order(b.category) ||
      a.text_id.localeCompare(b.text_id, undefined, { numeric: true }),
  );
  const byDocument = [...perDoc.values()].sort((a, b) => a.documentCode.localeCompare(b.documentCode));
  summary.documents = byDocument.length;
  for (const d of byDocument) {
    summary.items += d.items;
    for (const k of ORPHAN_CATEGORIES) summary[k] += d[k];
  }
  return { rows, summary, byDocument, marking };
}

const ORPHAN_LABELS = {
  tr: {
    sheet: 'Bağlantısız maddeler',
    sum: 'Özet',
    head: ['Doküman', 'Madde', 'Başlık', 'Tip', 'Eksik', 'Beklenen dokümanlar'],
    cat: { noUpstream: 'Üst bağlantısı yok', noDownstream: 'Alt bağlantısı yok', unverified: 'Doğrulayan maddesi yok' },
    sumHead: ['Doküman', 'Beklenti olan madde', 'Üst bağlantısı yok', 'Alt bağlantısı yok', 'Doğrulayan maddesi yok'],
  },
  en: {
    sheet: 'Orphan items',
    sum: 'Summary',
    head: ['Document', 'Item', 'Title', 'Type', 'Missing', 'Expected document(s)'],
    cat: { noUpstream: 'No upstream link', noDownstream: 'No downstream link', unverified: 'No verifying item' },
    sumHead: ['Document', 'Items with expectations', 'No upstream', 'No downstream', 'No verifying item'],
  },
};

export function chainReportsRouter() {
  const r = express.Router({ mergeParams: true });

  // 50 madde (36): "Bağ kur" önerileri (sınırlı; okunamayan madde hesaba girmez).
  r.get(
    '/reports/link-suggestions',
    wrap(async (req, res) => {
      await assertPerm(req, 'read', READ_ANY);
      res.set('Cache-Control', 'no-store').json(await linkSuggestions(prisma, req, req.params.pid, req.query));
    }),
  );

  r.get(
    '/reports/orphans',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read', READ_ANY);
      const format = String(req.query.format || 'json').toLowerCase();
      if (!['json', 'xlsx'].includes(format)) throw bad("format 'json' ya da 'xlsx' olmalıdır.", 400, 'INVALID_FORMAT');
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      if (format !== 'json' && documentId) await assertDocumentExport(prisma, req, documentId);
      const { rows, summary, byDocument, marking } = await orphanRows(prisma, req, pid, { documentId });
      if (format === 'json') {
        res.set('Cache-Control', 'no-store');
        return res.json({
          summary,
          byDocument,
          total: rows.length,
          ...pageOf(rows, { limit: req.query.limit, cursor: req.query.cursor }, { fallback: PAGE_MAX }),
        });
      }
      const t = ORPHAN_LABELS[lang];
      await exportAudit(
        req,
        pid,
        'orphan-report',
        { rows: rows.length, summary, documentId, marking },
        `Bağlantısız madde raporu dışa aktarıldı (xlsx): ${rows.length} satır.`,
      );
      const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Bagsiz_Maddeler_${safeFileName(project?.name)}_${localDay()}.xlsx"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      const mark = stamp(res, lang, marking);
      const { banner } = mark;
      const xlsx = new XlsxStreamWriter(res, [t.sheet, t.sum]);
      await xlsx.start();
      await xlsx.addSheet(t.sheet, { widths: [16, 18, 50, 22, 24, 30], freezeHeader: true, banner }, async (s) => {
        await s.addRow(t.head, XLSX_STYLE.HEADER_BLUE);
        for (const x of rows)
          await s.addRow([
            x.documentCode,
            x.text_id,
            x.title,
            itemTypeLabel(req.dataModel, x.type, lang),
            t.cat[x.category],
            x.expectedDocuments.join(', '),
          ]);
      });
      await xlsx.addSheet(t.sum, { widths: [24, 20, 16, 16, 22], banner }, async (s) => {
        await s.addRow(t.sumHead, XLSX_STYLE.HEADER_BLUE);
        for (const d of byDocument)
          await s.addRow([d.documentCode, d.items, d.noUpstream, d.noDownstream, d.unverified]);
        await s.addRow(mark.row);
      });
      await xlsx.finish();
    }),
  );

  r.get(
    '/reports/traceability-matrix',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read', READ_ANY);
      const format = String(req.query.format || 'json').toLowerCase();
      if (!['json', 'xlsx'].includes(format)) throw bad("format 'json' ya da 'xlsx' olmalıdır.", 400, 'INVALID_FORMAT');
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      const customerDocumentId = req.query.customerDocumentId ? String(req.query.customerDocumentId) : null;
      if (format !== 'json' && customerDocumentId) await assertDocumentExport(prisma, req, customerDocumentId);
      const g = await loadProjectGraph(req, pid, { withLabels: format === 'xlsx' });
      if (customerDocumentId && !g.docById.has(customerDocumentId))
        throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
      const { rows, summary } = traceabilityRows(g, { customerDocumentId });
      if (format === 'json')
        return res.set('Cache-Control', 'no-store').json({ summary, total: rows.length, ...page(req, rows) });
      const marking = printedLevel(
        g,
        rows.flatMap((x) => [x.clause, x.system, ...x.subsystemPath, x.test].map((ref) => ref?.id)),
      );
      const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
      const H =
        lang === 'en'
          ? [
              'Start §',
              'Starting requirement',
              'Requirement text',
              'Compliance',
              'Child document',
              'Child §',
              'Child requirement',
              'Child title',
              'Component or document',
              'Descendant documents',
              'Descendant sections',
              'Descendant path',
              'Descendant titles',
              'Test doc',
              'Test item',
              'Test title',
              'Method',
              'Verification status',
              'Requirement verification',
            ]
          : [
              'Başlangıç §',
              'Başlangıç gereksinimi',
              'Gereksinim metni',
              'Uyum',
              'Alt belge',
              'Alt madde §',
              'Alt gereksinim',
              'Alt madde başlığı',
              'Bileşen veya belge',
              'Devam eden belgeler',
              'Alt bölümler',
              'Gereksinim yolu',
              'Yoldaki başlıklar',
              'Test dokümanı',
              'Test maddesi',
              'Test başlığı',
              'Yöntem',
              'Doğrulama durumu',
              'Gereksinim doğrulaması',
            ];
      await exportAudit(
        req,
        pid,
        'traceability-matrix',
        { rows: rows.length, summary, marking },
        `Gereksinim izlenebilirlik matrisi disa aktarildi (xlsx): ${rows.length} satir.`,
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Izlenebilirlik_Matrisi_${safeFileName(project?.name)}_${localDay()}.xlsx"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      const sheet = lang === 'en' ? 'Traceability Matrix' : 'İzlenebilirlik Matrisi';
      const sumSheet = lang === 'en' ? 'Summary' : 'Özet';
      const mark = stamp(res, lang, marking);
      const { banner } = mark;
      const xlsx = new XlsxStreamWriter(res, [sheet, sumSheet]);
      await xlsx.start();
      await xlsx.addSheet(
        sheet,
        { widths: [12, 20, 50, 16, 12, 9, 20, 30, 18, 12, 9, 20, 30, 12, 20, 30, 16, 16, 14], banner },
        async (s) => {
          await s.addRow(H, XLSX_STYLE.HEADER_BLUE);
          for (const x of rows)
            await s.addRow([
              [x.clause.documentCode, x.clause.clauseNo || x.clause.sectionNumber].filter(Boolean).join(' §'),
              x.clause.text_id,
              x.clause.text,
              COMPLIANCE_LABELS[x.compliance]?.[lang] || x.compliance,
              x.system?.documentCode || '',
              x.system?.sectionNumber || '',
              x.system?.text_id || '',
              x.system?.title || '',
              x.subsystem?.name || '',
              x.subsystemPath.map((ref) => ref.documentCode || '').join(' → '),
              x.subsystemPath.map((ref) => ref.sectionNumber || '').join(' → '),
              x.subsystemPath.map((ref) => ref.text_id || '').join(' → '),
              x.subsystemPath.map((ref) => ref.title || '').join(' → '),
              x.test?.documentCode || '',
              x.test?.text_id || '',
              x.test?.title || '',
              mLabel(x.method, lang),
              enumLabel('testVerdict', x.verificationStatus, lang),
              enumLabel('requirementStatus', x.requirementStatus, lang),
            ]);
        },
      );
      await xlsx.addSheet(sumSheet, { widths: [30, 22], banner }, async (s) => {
        await s.addRow([lang === 'en' ? 'Metric' : 'Ölçüt', lang === 'en' ? 'Value' : 'Değer'], XLSX_STYLE.HEADER_BLUE);
        for (const [k, v] of Object.entries(summary)) await s.addRow([enumLabel('metric', k, lang), v]);
        await s.addRow(mark.row);
      });
      await xlsx.finish();
    }),
  );

  r.get(
    '/reports/verification-matrix',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const format = String(req.query.format || 'json').toLowerCase();
      if (!['json', 'xlsx'].includes(format)) throw bad("format 'json' ya da 'xlsx' olmalıdır.", 400, 'INVALID_FORMAT');
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      await assertPerm(req, 'read', READ_ANY);
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      const type = req.query.type ? String(req.query.type) : null;
      const method = req.query.method || null;
      if (method && !PLANNED_METHODS.includes(method)) throw bad('Doğrulama yöntemi geçersiz.', 400, 'INVALID_METHOD');
      const placedOnly = String(req.query.placed ?? '') === 'true';
      // Native verifiers, activity coverage and output counts describe one snapshot.
      const { rows, summary, includesActivitySummary, pg, project, marking } = await prisma.$transaction(
        (tx) =>
          withMatrixReadScope(tx, req, READ_ANY, async (readPermissions) => {
            const g = await loadProjectGraph(req, pid, {
              withDescriptions: false,
              db: tx,
              readPermissions,
              withLabels: format === 'xlsx',
            });
            if (documentId && !g.docById.has(documentId)) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
            if (format !== 'json' && documentId) await assertDocumentExport(tx, req, documentId);
            const requirementIds = g.reqs
              .filter(
                (r) =>
                  (!documentId || g.placement.get(r.id)?.documentId === documentId) &&
                  (!placedOnly || g.placement.get(r.id)?.documentId) &&
                  (!type || r.type === type),
              )
              .map((r) => r.id);
            const activityCoverage = await loadVerificationActivityCoverage(tx, req, requirementIds, readPermissions);
            let { rows, summary } = verificationRows(g, { documentId, type, method, activityCoverage, placedOnly });
            const includesActivitySummary = rows.some((row) => row.verifyingActivities);
            if (req.query.flag === 'noMethod') rows = rows.filter((x) => x.flags.noMethod);
            if (req.query.flag === 'noVerifyingItem') rows = rows.filter((x) => x.flags.noVerifyingItem);
            // Adim 10 (IP-4.5): acik kusuru olan gereksinim isaretlenir (affects bagi; gizlilik suzgecli).
            const defects = await openDefectCounts(
              tx,
              pid,
              rows.map((x) => x.id),
            );
            summary.openDefects = 0;
            for (const x of rows) {
              // `flags` sekli degismez (geri uyum); sayi satirin ek alanidir.
              x.openDefects = defects.get(x.id) || 0;
              if (x.openDefects) summary.openDefects += 1;
            }
            if (req.query.flag === 'openDefects') rows = rows.filter((x) => x.openDefects > 0);
            if (req.query.flag === 'any') rows = rows.filter((x) => x.flags.noMethod || x.flags.noVerifyingItem);
            const pg = format === 'json' ? page(req, rows) : null;
            if (pg) await attachVersions(tx, pid, pg.data);
            const project = pg ? null : await tx.project.findUnique({ where: { id: pid }, select: { name: true } });
            const marking = pg
              ? null
              : Math.max(
                  printedLevel(
                    g,
                    rows.flatMap((x) => [x.id, ...x.verifyingItems.map((i) => i.id)]),
                  ),
                  await activityLevel(tx, pid, rows),
                );
            return { rows, summary, includesActivitySummary, pg, project, marking };
          }),
        { isolationLevel: 'RepeatableRead', maxWait: 15000, timeout: 120000 },
      );
      if (pg) {
        if (includesActivitySummary) res.set('Cache-Control', 'no-store');
        return res.json({ summary, total: rows.length, ...pg });
      }
      const H =
        lang === 'en'
          ? [
              'Document',
              '§',
              'Requirement',
              'Title',
              'Type',
              'Planned method',
              'Effective method(s)',
              'Verifying items',
              'Item status',
              'Verification',
              'Requirement verification',
              'No method',
              'No verifying item',
            ]
          : [
              'Doküman',
              '§',
              'Gereksinim',
              'Başlık',
              'Tip',
              'Planlanan yöntem',
              'Etkin yöntem(ler)',
              'Doğrulayan maddeler',
              'Madde durumu',
              'Doğrulama',
              'Gereksinim doğrulaması',
              'Yöntem yok',
              'Doğrulayan yok',
            ];
      const activityColumns = rows.some((row) => row.verifyingActivities);
      if (activityColumns)
        H.push(
          ...(lang === 'en'
            ? ['Verification activities', 'Partial evidence']
            : ['Doğrulama faaliyetleri', 'Kısmi kanıt']),
        );
      await exportAudit(
        req,
        pid,
        'verification-matrix',
        includesActivitySummary ? { format: 'xlsx', marking } : { rows: rows.length, summary, marking },
        includesActivitySummary
          ? 'Dogrulama matrisi disa aktarildi (xlsx).'
          : `Dogrulama matrisi disa aktarildi (xlsx): ${rows.length} gereksinim.`,
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Dogrulama_Matrisi_${safeFileName(project?.name)}_${localDay()}.xlsx"`,
      );
      res.setHeader('Cache-Control', 'no-store');
      const sheet = lang === 'en' ? 'Verification Matrix' : 'Doğrulama Matrisi';
      const sumSheet = lang === 'en' ? 'Summary' : 'Özet';
      const mark = stamp(res, lang, marking);
      const { banner } = mark;
      const xlsx = new XlsxStreamWriter(res, [sheet, sumSheet]);
      await xlsx.start();
      const widths = [12, 8, 22, 36, 20, 16, 18, 30, 22, 16, 16, 10, 12];
      if (activityColumns) widths.push(56, 18);
      await xlsx.addSheet(sheet, { widths, banner }, async (s) => {
        await s.addRow(H, XLSX_STYLE.HEADER_BLUE);
        for (const x of rows)
          await s.addRow([
            x.documentCode || '',
            x.sectionNumber || '',
            x.text_id,
            x.title,
            itemTypeLabel(req.dataModel, x.type, lang),
            mLabel(x.plannedVerificationMethod, lang),
            x.effectiveMethods.map((m) => mLabel(m, lang)).join(', '),
            x.verifyingItems.map((i) => `${i.text_id}${i.documentCode ? ` (${i.documentCode})` : ''}`).join('\n'),
            x.verifyingItems
              .map(
                (i) => `${i.text_id}: ${enumLabel('testVerdict', i.suspect ? 'Suspect' : i.verificationStatus, lang)}`,
              )
              .join('\n'),
            enumLabel('verification', x.verification, lang),
            enumLabel('requirementStatus', x.requirementStatus, lang),
            x.flags.noMethod ? 'X' : '',
            x.flags.noVerifyingItem ? 'X' : '',
            ...(activityColumns
              ? [
                  (x.verifyingActivities ?? [])
                    .map((activity) => {
                      const name = lang === 'en' ? activity.typeNameEn : activity.typeNameTr;
                      const verdict = enumLabel('testVerdict', activity.verdict, lang);
                      return `${name} · ${mLabel(activity.family, lang)} · ${verdict} · ${activity.recordedAt.toISOString()} · ${activity.evidence.fileName}`;
                    })
                    .join('\n'),
                  x.activityCoveragePartial ? 'X' : '',
                ]
              : []),
          ]);
      });
      await xlsx.addSheet(sumSheet, { widths: [30, 22], banner }, async (s) => {
        await s.addRow([lang === 'en' ? 'Metric' : 'Ölçüt', lang === 'en' ? 'Value' : 'Değer'], XLSX_STYLE.HEADER_BLUE);
        for (const k of ['requirements', 'noMethod', 'noVerifyingItem'])
          await s.addRow([enumLabel('metric', k, lang), summary[k]]);
        for (const [k, v] of Object.entries(summary.byMethod))
          await s.addRow([`${prefixed('Yöntem', 'Method', lang)}: ${enumLabel('method', k, lang)}`, v]);
        for (const [k, v] of Object.entries(summary.byRequirementStatus))
          await s.addRow([
            `${prefixed('Gereksinim doğrulaması', 'Requirement verification', lang)}: ${enumLabel('requirementStatus', k, lang)}`,
            v,
          ]);
        for (const [k, v] of Object.entries(summary.byVerification))
          await s.addRow([`${prefixed('Doğrulama', 'Verification', lang)}: ${enumLabel('verification', k, lang)}`, v]);
        await s.addRow(mark.row);
      });
      await xlsx.finish();
    }),
  );

  return r;
}
