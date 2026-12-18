// ============================================================================
//  docInsights.js — Adim 12 (sozlesme 19 §7–§10): belge gorunumu destekleri.
//    GET /spec-documents/:docId/health        bolum basina saglik (mini harita)
//    GET /spec-documents/:docId/readiness     baseline'a hazirlik (madde madde, sayfali)
//    GET /spec-documents/:docId/timepoints    zaman kaydiricisi noktalari
//    GET /spec-documents/:docId/at?time=      o andaki belge (oge surumlerinden)
//    GET /spec-documents/:docId/at-diff?from=&to=   iki zaman noktasi arasi icerik farki
//    GET /spec-documents/:docId/source-map    kaynak metin parcasi + gereksinim araliklari
//    GET /spec-documents/:docId/source-map/range?start=&end=   araliga denk gelen ogeler
//
//  Ilkeler: okuma izni ('read'); belge, dugum ve oge gorunurlugu SQL'de (db.js istemcisi
//  ya da kendi kosullu HAM SQL). Okuyanin goremeyecegi oge HICBIR sayiya girmez
//  (metrics.js sumForLevel ilkesi: yalniz seviyesi <= okuyan sayilir) ve izin disi tipler
//  de sayilmaz. Toplu sorgular: belge basina sabit sayida sorgu (N+1 yok).
// ============================================================================
import express from 'express';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap, assertPerm } from './chainCommon.js';
import { currentClearance } from './access.js';
import { userPermissions, allowedTypes } from './permissions.js';
import { currentModel } from './dataModel.js';
import { buildOutline } from './specDocuments.js';
import { signatureRolesOf, signatureSummary } from './docBaselines.js';
import {
  getWorkflowModel,
  evaluateConditions,
  openTbdCount,
  activeWorkflowConditions,
  documentWorkflowApprovalStatus,
} from './workflowRoutes.js';
import { effectiveState, transitionsFrom } from './workflow.js';
import { wordDiff } from './wordDiff.js';
import { parallelPage } from './parallelVersions.js';
import { sqlFold } from './queryLang.js';

const S = Prisma.sql;
const arr = (list) => (list.length ? S`ARRAY[${Prisma.join(list)}]::text[]` : S`ARRAY[]::text[]`);
const TBD_SQL = `'(^|[^[:alnum:]_])(tbd|tbc|tbr|tba|belirlenecek(tir)?|netlestirilecek(tir)?|kararlastirilacak(tir)?)([^[:alnum:]_]|$)'`;
const FOLD_SQL = sqlFold;
const MAX_LIMIT = 500;
const SOURCE_CHUNK_MAX = 50000;

async function ctxOf(req) {
  await assertPerm(req, 'read', null, 'Belgeleri okuma yetkiniz yok.');
  const perms = await userPermissions(prisma, req);
  return {
    pid: req.params.pid,
    level: currentClearance() ?? 1,
    perms,
    reqTypes: allowedTypes(perms, 'read', 'requirement'),
    testTypes: allowedTypes(perms, 'read', 'testcase'),
    verificationTypes: currentModel().verificationLinkTypes,
  };
}
async function loadDoc(pid, docId) {
  const d = await prisma.document.findFirst({ where: { id: String(docId), projectId: pid } });
  if (!d) throw bad('Belge bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  return d;
}

/**
 * Cok sayida ilintili alt sorgu iceren HAM okuma: planlayici maliyeti jit_above_cost'u asar ve
 * PostgreSQL JIT derlemesi (~2 sn) asil yurutmeyi (~0,2 sn; her alt plan indeksli) gecer.
 * JIT yalniz bu salt-okuma islemi icin kapatilir (SET LOCAL; havuzdaki baglanti etkilenmez).
 * Sorgu metni, kapsam / gizlilik / izin kosullari degismez.
 */
function queryWithoutJit(sql) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET LOCAL jit = off`;
      return tx.$queryRaw(sql);
    },
    { maxWait: 10000, timeout: 60000 },
  );
}

/**
 * Bag ucu (kimlik ifadesi) okuyana gorunur mu: gereksinim / test (cop disi, etiket <= seviye,
 * tipi okunabilir) ya da cop disi sozluk terimi. Supheli bag sayimlari gorunmeyen karsi uca
 * giden bagi saymaz (izin disi tip, cop, gizli).
 */
const endVisible = (ctx, idExpr) =>
  S`(EXISTS (SELECT 1 FROM "Requirement" ex WHERE ex.id = ${idExpr} AND ex."projectId" = ${ctx.pid} AND ex."deletedAt" IS NULL
       AND ex."clearanceLevel" <= ${ctx.level} AND ex.type = ANY(${arr(ctx.reqTypes)}))
    OR EXISTS (SELECT 1 FROM "TestCase" et WHERE et.id = ${idExpr} AND et."projectId" = ${ctx.pid} AND et."deletedAt" IS NULL
       AND et."clearanceLevel" <= ${ctx.level} AND et.type = ANY(${arr(ctx.testTypes)}))
    OR EXISTS (SELECT 1 FROM "GlossaryTerm" eg WHERE eg.id = ${idExpr} AND eg."projectId" = ${ctx.pid} AND eg."deletedAt" IS NULL))`;

/**
 * Belgenin gorunur dugumleri + yerlestirilmis GORUNUR ogeleri, oge basina sagligi (tek HAM SQL).
 * Gorunmeyen / izin disi oge satiri hic donmez (dugumu de "ogesiz" sayilmaz, atlanir).
 */
async function documentItems(ctx, docId) {
  const { pid, level } = ctx;
  return queryWithoutJit(S`
    WITH items AS (
      SELECT n.id AS "nodeId", 'requirement' AS "entityType", r.id, r.text_id AS code, r.title, r.description, r.type, r.version,
             r."approvalStatus", r."workflowState", r.locked
        FROM "DocumentNode" n JOIN "Requirement" r ON r.id = n."requirementId"
       WHERE n."documentId" = ${docId} AND n."projectId" = ${pid} AND n."clearanceLevel" <= ${level}
         AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${level} AND r.type = ANY(${arr(ctx.reqTypes)})
      UNION ALL
      SELECT n.id, 'testcase', t.id, t.text_id, t.title, t.description, t.type, t.version,
             t."approvalStatus", t."workflowState", t.locked
        FROM "DocumentNode" n JOIN "TestCase" t ON t.id = n."testCaseId"
       WHERE n."documentId" = ${docId} AND n."projectId" = ${pid} AND n."clearanceLevel" <= ${level}
         AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level} AND t.type = ANY(${arr(ctx.testTypes)})
    )
    SELECT i."nodeId", i."entityType", i.id, i.code, i.title, i.type, i.version, i."approvalStatus", i."workflowState", i.locked,
      (${FOLD_SQL(S`COALESCE(i.title, '') || ' ' || regexp_replace(COALESCE(i.description, ''), '<[^>]*>', ' ', 'g')`)} ~ ${Prisma.raw(TBD_SQL)}) AS tbd,
      (SELECT count(*)::int FROM "Requirement" c WHERE i."entityType" = 'requirement' AND c."parentId" = i.id
         AND c."deletedAt" IS NULL AND c."clearanceLevel" <= ${level} AND c.type = ANY(${arr(ctx.reqTypes)})) AS children,
      (SELECT count(*)::int FROM "TraceabilityLink" l JOIN "TestCase" vt ON vt.id = l."toId"
         WHERE i."entityType" = 'requirement' AND l."projectId" = ${pid} AND l."fromId" = i.id
           AND l.type = ANY(${arr(ctx.verificationTypes)}) AND l."clearanceLevel" <= ${level}
           AND vt."deletedAt" IS NULL AND vt."clearanceLevel" <= ${level} AND vt.type = ANY(${arr(ctx.testTypes)})) AS tests,
      (SELECT count(*)::int FROM "TraceabilityLink" l WHERE l."projectId" = ${pid} AND l."isSuspect" = TRUE
         AND l."clearanceLevel" <= ${level} AND (l."fromId" = i.id OR l."toId" = i.id)
         AND ${endVisible(ctx, S`(CASE WHEN l."fromId" = i.id THEN l."toId" ELSE l."fromId" END)`)}) AS suspect,
      (SELECT count(*)::int FROM "ReviewFinding" f JOIN "ReviewCampaign" c ON c.id = f."campaignId"
         WHERE f."projectId" = ${pid} AND f."entityType" = i."entityType" AND f."entityId" = i.id AND c.status <> 'cancelled'
           AND f.status NOT IN ('closed', 'withdrawn') AND f."clearanceLevel" <= ${level} AND c."clearanceLevel" <= ${level}) AS "openFindings",
      (SELECT count(*)::int FROM "ReviewFinding" f JOIN "ReviewCampaign" c ON c.id = f."campaignId"
         WHERE f."projectId" = ${pid} AND f."entityType" = i."entityType" AND f."entityId" = i.id AND c.status <> 'cancelled'
           AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn') AND f."clearanceLevel" <= ${level}
           AND c."clearanceLevel" <= ${level}) AS "blockingFindings",
      (SELECT q.score FROM "QualityResult" q WHERE q."projectId" = ${pid} AND q."entityType" = i."entityType" AND q."entityId" = i.id
         AND q."itemVersion" = i.version AND q."clearanceLevel" <= ${level}) AS "qualityScore",
      (SELECT count(*)::int FROM "QualityFinding" qf
         WHERE qf."projectId" = ${pid} AND qf."entityType" = i."entityType" AND qf."entityId" = i.id AND qf."clearanceLevel" <= ${level}
           AND qf."itemVersion" = i.version
           AND NOT EXISTS (SELECT 1 FROM "QualityWaiver" w WHERE w."projectId" = ${pid} AND w."entityId" = i.id AND w."spanKey" = qf."spanKey")) AS "qualityFindings",
      (SELECT count(*)::int FROM "QualityFinding" qf
         WHERE qf."projectId" = ${pid} AND qf."entityType" = i."entityType" AND qf."entityId" = i.id AND qf."clearanceLevel" <= ${level}
           AND qf.severity = 'blocking'
           AND qf."itemVersion" = i.version
           AND NOT EXISTS (SELECT 1 FROM "QualityWaiver" w WHERE w."projectId" = ${pid} AND w."entityId" = i.id AND w."spanKey" = qf."spanKey")) AS "qualityBlocking",
      EXISTS (SELECT 1 FROM "ReviewItem" ri JOIN "ReviewCampaign" c ON c.id = ri."campaignId"
         WHERE ri."entityType" = i."entityType" AND ri."entityId" = i.id AND ri."removedAt" IS NULL
           AND ri."clearanceLevel" <= ${level} AND c."clearanceLevel" <= ${level}
           AND c.status IN ('open', 'in_disposition')) AS "inReview",
      EXISTS (SELECT 1 FROM "ReviewItem" ri JOIN "ReviewCampaign" c ON c.id = ri."campaignId"
         WHERE ri."entityType" = i."entityType" AND ri."entityId" = i.id AND ri."removedAt" IS NULL
           AND ri."clearanceLevel" <= ${level} AND c."clearanceLevel" <= ${level}
           AND c.status = 'closed' AND COALESCE(ri."versionAtClose", ri."versionAtStart") = i.version) AS reviewed
    FROM items i`);
}

async function outlineOf(docId) {
  // db.js: dugum gizliligi SQL'de (gorunmeyen dugum koke eklenir — buildOutline kurali).
  const nodes = await prisma.documentNode.findMany({
    where: { documentId: docId },
    select: {
      id: true,
      parentNodeId: true,
      sortKey: true,
      kind: true,
      heading: true,
      clauseNo: true,
      requirementId: true,
      testCaseId: true,
    },
  });
  return buildOutline(nodes);
}

const emptyAgg = () => ({
  items: 0,
  requirements: 0,
  tests: 0,
  approved: 0,
  covered: 0,
  qualityScored: 0,
  qualitySum: 0,
  qualityFindings: 0,
  openFindings: 0,
  blockingFindings: 0,
  inReview: 0,
  reviewed: 0,
  suspect: 0,
  suspectItems: 0,
  tbd: 0,
});
function addTo(a, it) {
  a.items += 1;
  if (it.entityType === 'requirement') a.requirements += 1;
  else a.tests += 1;
  if (it.approvalStatus === 'Approved') a.approved += 1;
  // Kapsama: gereksinim icin alt gereksinim ya da test; test icin (dogruladigi) her zaman sayilir.
  if (it.entityType === 'testcase' || it.children > 0 || it.tests > 0) a.covered += 1;
  if (it.qualityScore != null) {
    a.qualityScored += 1;
    a.qualitySum += it.qualityScore;
  }
  a.qualityFindings += it.qualityFindings;
  a.openFindings += it.openFindings;
  a.blockingFindings += it.blockingFindings;
  if (it.inReview) a.inReview += 1;
  if (it.reviewed) a.reviewed += 1;
  a.suspect += it.suspect;
  if (it.suspect > 0) a.suspectItems += 1;
  if (it.tbd) a.tbd += 1;
}
const rate = (n, d) => (d ? Math.round((n / d) * 1000) / 1000 : null);
function finish(a) {
  const { qualitySum, qualityScored, ...rest } = a;
  const review = !a.items
    ? 'empty'
    : a.inReview
      ? 'in_review'
      : a.reviewed === a.items
        ? 'reviewed'
        : a.reviewed
          ? 'partial'
          : 'not_reviewed';
  return {
    ...rest,
    approvalRate: rate(a.approved, a.items),
    coverageRate: rate(a.covered, a.items),
    qualityAverage: qualityScored ? Math.round(qualitySum / qualityScored) : null,
    qualityScored,
    reviewStatus: review,
    // Arayuzun renk kodlamasi icin tek durum: kirmizi (engel) / sari (eksik) / yesil.
    health: !a.items
      ? 'empty'
      : a.blockingFindings || a.suspect
        ? 'red'
        : a.approved < a.items || a.covered < a.items || a.tbd
          ? 'amber'
          : 'green',
  };
}

async function health(req) {
  const ctx = await ctxOf(req);
  const doc = await loadDoc(ctx.pid, req.params.docId);
  const [outline, items] = await Promise.all([outlineOf(doc.id), documentItems(ctx, doc.id)]);
  const byNode = new Map(items.map((i) => [i.nodeId, i]));
  const byId = new Map(outline.map((n) => [n.id, n]));
  // Ogenin bolumu: en yakin baslik ust dugumu (yoksa kok).
  const sectionOf = (n) => {
    let cur = n.parentNodeId ? byId.get(n.parentNodeId) : null;
    let guard = 0;
    while (cur && cur.kind !== 'heading' && guard++ < 60) cur = cur.parentNodeId ? byId.get(cur.parentNodeId) : null;
    return cur?.kind === 'heading' ? cur.id : null;
  };
  const direct = new Map();
  const subtree = new Map();
  const total = emptyAgg();
  const unsectioned = emptyAgg();
  for (const n of outline) {
    if (n.kind === 'heading') {
      direct.set(n.id, emptyAgg());
      subtree.set(n.id, emptyAgg());
    }
  }
  for (const n of outline) {
    const it = byNode.get(n.id);
    if (!it) continue;
    addTo(total, it);
    const sec = sectionOf(n);
    if (!sec) {
      addTo(unsectioned, it);
      continue;
    }
    addTo(direct.get(sec), it);
    let cur = byId.get(sec);
    let guard = 0;
    while (cur && guard++ < 60) {
      if (cur.kind === 'heading') addTo(subtree.get(cur.id), it);
      cur = cur.parentNodeId ? byId.get(cur.parentNodeId) : null;
    }
  }
  const sections = outline
    .filter((n) => n.kind === 'heading')
    .map((n) => ({
      nodeId: n.id,
      number: n.number,
      heading: n.heading || '',
      depth: n.depth,
      parentNodeId: n.parentNodeId,
      direct: finish(direct.get(n.id)),
      subtree: finish(subtree.get(n.id)),
    }));
  return {
    documentId: doc.id,
    code: doc.code,
    title: doc.title,
    versionLabel: doc.versionLabel,
    totals: finish(total),
    unsectioned: finish(unsectioned),
    sections,
    // Dugum -> bolum eslemesi (mini haritada ogenin yerini isaretlemek icin; yalniz gorunur ogeler).
    items: outline
      .filter((n) => byNode.has(n.id))
      .map((n) => {
        const it = byNode.get(n.id);
        return {
          nodeId: n.id,
          sectionNodeId: sectionOf(n),
          sectionNumber: n.sectionNumber || '',
          entityType: it.entityType,
          id: it.id,
          code: it.code,
          approvalStatus: it.approvalStatus,
          covered: it.entityType === 'testcase' || it.children > 0 || it.tests > 0,
          qualityScore: it.qualityScore,
          openFindings: it.openFindings,
          suspect: it.suspect,
          tbd: it.tbd,
        };
      }),
    generatedAt: new Date(),
  };
}

// ---------------------------------------------------------------------------
//  Baseline'a hazirlik
// ---------------------------------------------------------------------------
const goToItem = (pid, it, doc) => ({
  page: 'spec-document',
  params: { documentId: doc.id, nodeId: it.nodeId, item: it.id },
  href: `/p/${encodeURIComponent(pid)}/spec-document?doc=${encodeURIComponent(doc.id)}&item=${encodeURIComponent(it.id)}`,
});

/**
 * Belge yasam dongusu kosullari, OKUYANIN gorunur kumesiyle (sozlesme 19 §8). `items` =
 * documentItems (gorunur, okunabilir ogeler). Gecis kapisi (workflowRoutes.evaluateConditions)
 * butunluk icin tum ogeleri sayar; bu hazirlik gorunumu ise gizli ogeyi hicbir sayiya, iletiye
 * ya da onay durumuna katmaz. Kosul turu basina en cok bir toplu sorgu (memo, gecisler arasi).
 */
async function readerConditions(ctx, row, items, conds, memo) {
  const { pid, level } = ctx;
  const ids = items.map((i) => i.id);
  const unmet = [];
  for (const c of conds) {
    if (c.kind === 'requiredFields') {
      // Yalniz belge satirinin alanlari (DB sorgusu yok).
      unmet.push(...(await evaluateConditions(prisma, pid, 'document', row, [c])));
    } else if (c.kind === 'approved') {
      if (!items.length || items.some((item) => item.approvalStatus !== 'Approved'))
        unmet.push({ kind: c.kind, code: 'NOT_APPROVED', message: 'Belgedeki öğelerin tümü onaylı değil.' });
    } else if (c.kind === 'noOpenSuspects') {
      memo.suspects ??= ids.length
        ? (
            await queryWithoutJit(S`
            SELECT count(*)::int AS n FROM "TraceabilityLink" l
             WHERE l."projectId" = ${pid} AND l."isSuspect" = TRUE AND l."clearanceLevel" <= ${level}
               AND (l."fromId" = ANY(${arr(ids)}) OR l."toId" = ANY(${arr(ids)}))
               AND ${endVisible(ctx, S`l."fromId"`)} AND ${endVisible(ctx, S`l."toId"`)}`)
          )[0].n
        : 0;
      if (memo.suspects)
        unmet.push({
          kind: c.kind,
          code: 'OPEN_SUSPECTS',
          count: memo.suspects,
          message: `Belgedeki öğelere dokunan ${memo.suspects} şüpheli bağ var.`,
        });
    } else if (c.kind === 'noOpenTbd') {
      if (memo.tbd === undefined) {
        const texts = ids.length
          ? await prisma.$queryRaw`
            SELECT id, title, description FROM "Requirement" WHERE "projectId" = ${pid} AND id = ANY(${arr(ids)})
               AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level}
            UNION ALL SELECT id, title, description FROM "TestCase" WHERE "projectId" = ${pid} AND id = ANY(${arr(ids)})
               AND "deletedAt" IS NULL AND "clearanceLevel" <= ${level}`
          : [];
        memo.tbd = await openTbdCount(prisma, pid, texts);
      }
      if (memo.tbd)
        unmet.push({
          kind: c.kind,
          code: 'OPEN_TBD',
          count: memo.tbd,
          message: `Metinde ${memo.tbd} açık "belirlenecek" (TBD/TBC) ifadesi var.`,
        });
    }
  }
  return unmet;
}

export async function documentTransitionReadChecks(req, row) {
  const ctx = await ctxOf(req);
  const items = await documentItems(ctx, row.id);
  const memo = {};
  return (conditions) => readerConditions(ctx, row, items, conditions, memo);
}

async function readiness(req) {
  const ctx = await ctxOf(req);
  const pid = ctx.pid;
  const doc = await loadDoc(pid, req.params.docId);
  const project = await prisma.project.findUnique({
    where: { id: pid },
    select: { baselineRequiresApproved: true, approvalRequiresQuality: true, baselineSignatureRoles: true },
  });
  const blocking = Boolean(project?.baselineRequiresApproved);
  const items = await documentItems(ctx, doc.id);
  const ids = items.map((i) => i.id);
  const byId = new Map(items.map((i) => [i.id, i]));
  const checks = [];
  const issues = [];
  const add = (code, { label, blocking: b = false, entries, goTo }) => {
    checks.push({ code, label, blocking: b, count: entries.length, goTo: goTo ?? null });
    for (const e of entries) issues.push({ check: code, blocking: b, ...e });
  };
  const itemEntry = (it, extra = {}) => ({
    entityType: it.entityType,
    entityId: it.id,
    code: it.code,
    title: it.title,
    ...extra,
    goTo: goToItem(pid, it, doc),
  });

  add('UNAPPROVED_ITEMS', {
    label: { tr: 'Onaylanmamış öğeler', en: 'Unapproved items' },
    blocking,
    entries: items
      .filter((i) => i.approvalStatus !== 'Approved')
      .map((i) => itemEntry(i, { approvalStatus: i.approvalStatus })),
  });
  const findings = ids.length
    ? await prisma.$queryRaw`
        SELECT f.id, f.seq, f."entityType", f."entityId", f.severity, f.status, f."campaignId", left(f.text, 200) AS text
          FROM "ReviewFinding" f JOIN "ReviewCampaign" c ON c.id = f."campaignId"
         WHERE f."projectId" = ${pid} AND f."entityId" = ANY(${arr(ids)}) AND c.status <> 'cancelled'
           AND f.severity IN ('blocking', 'major') AND f.status NOT IN ('closed', 'withdrawn') AND f."clearanceLevel" <= ${ctx.level}
           AND c."clearanceLevel" <= ${ctx.level}
         ORDER BY f.seq`
    : [];
  add('OPEN_BLOCKING_FINDINGS', {
    label: { tr: 'Açık engelleyici / önemli bulgular', en: 'Open blocking / major findings' },
    // Tur 3 (18): bulgular baseline / onayi engellemez; yalniz bilgi.
    blocking: false,
    entries: findings.map((f) => ({
      ...itemEntry(byId.get(f.entityId), {
        findingId: f.id,
        findingCode: `BLG-${f.seq}`,
        severity: f.severity,
        status: f.status,
        text: f.text,
      }),
      goTo: {
        page: 'review',
        params: { campaignId: f.campaignId, findingId: f.id },
        href: `/p/${encodeURIComponent(pid)}/review?campaign=${encodeURIComponent(f.campaignId)}&finding=${encodeURIComponent(f.id)}`,
      },
    })),
  });
  const suspectLinks = ids.length
    ? await queryWithoutJit(S`
        SELECT l.id, l.type, l."fromId", l."toId", l."suspectFromSource", l."suspectFromTarget" FROM "TraceabilityLink" l
         WHERE l."projectId" = ${pid} AND l."isSuspect" = TRUE AND l."clearanceLevel" <= ${ctx.level}
           AND (l."fromId" = ANY(${arr(ids)}) OR l."toId" = ANY(${arr(ids)}))
           AND ${endVisible(ctx, S`l."fromId"`)} AND ${endVisible(ctx, S`l."toId"`)}
         ORDER BY l."createdAt", l.id`)
    : [];
  add('SUSPECT_LINKS', {
    label: { tr: 'Şüpheli bağlar', en: 'Suspect links' },
    entries: suspectLinks.map((l) => {
      const it = byId.get(l.fromId) || byId.get(l.toId);
      return {
        ...itemEntry(it, { linkId: l.id, linkType: l.type, fromId: l.fromId, toId: l.toId }),
        goTo: {
          page: 'suspect',
          params: { item: it.id, linkId: l.id },
          href: `/p/${encodeURIComponent(pid)}/suspect?item=${encodeURIComponent(it.id)}`,
        },
      };
    }),
  });
  add('OPEN_TBD', {
    label: { tr: 'Açık TBD değerleri', en: 'Open TBD values' },
    entries: items.filter((i) => i.tbd).map((i) => itemEntry(i)),
  });
  add('QUALITY_FINDINGS', {
    label: { tr: 'Yazım kalitesi engelleri', en: 'Writing quality blockers' },
    blocking: false,
    entries: items
      .filter((i) => i.qualityBlocking > 0)
      .map((i) =>
        itemEntry(i, {
          blockingFindings: i.qualityBlocking,
          qualityScore: i.qualityScore,
          approvalGate: Boolean(project?.approvalRequiresQuality),
        }),
      ),
  });
  // Imza bekleyenler: belgenin baseline'larindaki imzalanmamis davetler.
  const snaps = await prisma.projectSnapshot.findMany({
    where: { projectId: pid, documentId: doc.id, isBaseline: true, scope: 'document' },
    select: { id: true, name: true, documentVersionLabel: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  const sIds = snaps.map((s) => s.id);
  const [signatories, signatures] = sIds.length
    ? await Promise.all([
        prisma.baselineSignatory.findMany({ where: { snapshotId: { in: sIds } } }),
        prisma.baselineSignature.findMany({ where: { snapshotId: { in: sIds } } }),
      ])
    : [[], []];
  const roles = signatureRolesOf(project);
  const pendingSig = [];
  for (const s of snaps) {
    const mine = signatories.filter((x) => x.snapshotId === s.id);
    const sigs = signatures.filter((x) => x.snapshotId === s.id);
    const sum = signatureSummary(roles, mine, sigs);
    if (sum.status === 'signed') continue;
    for (const g of mine)
      if (!sigs.some((x) => x.meaning === g.meaning && x.signerId === g.userId))
        pendingSig.push({
          entityType: 'baseline',
          entityId: s.id,
          code: s.documentVersionLabel || s.name,
          title: s.name,
          meaning: g.meaning,
          meaningLabel: g.meaningLabel,
          userId: g.userId,
          signatureStatus: sum.status,
          goTo: {
            page: 'spec-document',
            params: { documentId: doc.id, baselineId: s.id },
            href: `/p/${encodeURIComponent(pid)}/spec-document?doc=${encodeURIComponent(doc.id)}&baseline=${encodeURIComponent(s.id)}`,
          },
        });
  }
  add('PENDING_SIGNATURES', { label: { tr: 'İmza bekleyenler', en: 'Pending signatures' }, entries: pendingSig });
  // Yasam dongusu kosullari: belgeye uygulanan yasam dongusunde mevcut durumdan cikan gecislerin
  // saglanmayan kosullari (belge yasam dongusu yoksa bos).
  const wfm = await getWorkflowModel(prisma, pid);
  const wf = wfm.workflowForDocument(doc.typeKey);
  const wfEntries = [];
  if (wf) {
    // Etkin durum saklanan belge onayından gelir. Geçiş koşulları okuyanın görebildiği
    // maddelerle değerlendirilir. `visibleOnly` kapsamın sabit bir özelliğidir.
    const approvalStatus = documentWorkflowApprovalStatus(doc);
    const row = {
      ...doc,
      text_id: doc.code,
      type: doc.typeKey,
      version: 0,
      approvalStatus,
      locked: false,
      attributes: {},
    };
    const cur = effectiveState(wf, row);
    const memo = {};
    for (const t of transitionsFrom(wf, cur.key)) {
      const unmet = await readerConditions(ctx, row, items, activeWorkflowConditions(wf, t), memo);
      for (const u of unmet)
        wfEntries.push({
          entityType: 'document',
          entityId: doc.id,
          code: doc.code,
          title: doc.title,
          state: cur.key,
          transition: t.key,
          toState: t.to,
          condition: u.kind,
          conditionCode: u.code,
          message: u.message,
          visibleOnly: true,
          goTo: {
            page: 'spec-document',
            params: { documentId: doc.id },
            href: `/p/${encodeURIComponent(pid)}/spec-document?doc=${encodeURIComponent(doc.id)}`,
          },
        });
    }
  }
  add('WORKFLOW_CONDITIONS', {
    label: { tr: 'Yaşam döngüsü koşulları', en: 'Lifecycle conditions' },
    entries: wfEntries,
  });

  const want = req.query.check ? String(req.query.check).split(',') : null;
  const list = want ? issues.filter((i) => want.includes(i.check)) : issues;
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const blockers = checks.filter((c) => c.blocking && c.count > 0);
  return {
    documentId: doc.id,
    code: doc.code,
    policy: { baselineRequiresApproved: blocking, approvalRequiresQuality: Boolean(project?.approvalRequiresQuality) },
    ready: blockers.length === 0,
    clean: checks.every((c) => c.count === 0),
    checks,
    issues: list.slice(offset, offset + limit),
    total: list.length,
    offset,
    limit,
    nextOffset: offset + limit < list.length ? offset + limit : null,
    counts: { items: items.length },
  };
}

// ---------------------------------------------------------------------------
//  Zaman noktalari ve "o andaki belge"
// ---------------------------------------------------------------------------
async function timepoints(req) {
  const ctx = await ctxOf(req);
  const pid = ctx.pid;
  const doc = await loadDoc(pid, req.params.docId);
  const items = await documentItems(ctx, doc.id);
  const ids = items.map((i) => i.id);
  const nodeIds = (await prisma.documentNode.findMany({ where: { documentId: doc.id }, select: { id: true } })).map(
    (n) => n.id,
  );
  const [baselines, days] = await Promise.all([
    prisma.projectSnapshot.findMany({
      where: { projectId: pid, documentId: doc.id, isBaseline: true, scope: 'document' },
      select: { id: true, name: true, documentVersionLabel: true, version: true, createdAt: true, kind: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 500,
    }),
    prisma.$queryRaw`
      SELECT date_trunc('day', v."changedAt") AS day, count(*)::int AS changes, count(DISTINCT v."itemId")::int AS items,
             max(v."changedAt") AS last
        FROM "ItemVersion" v
       WHERE v."projectId" = ${pid} AND v."clearanceLevel" <= ${ctx.level}
         AND (v."itemId" = ANY(${arr(ids)}) OR (v."itemKind" = 'documentNode' AND v."itemId" = ANY(${arr(nodeIds)})))
       GROUP BY 1 ORDER BY 1`,
  ]);
  const sIds = baselines.map((b) => b.id);
  const project = await prisma.project.findUnique({ where: { id: pid }, select: { baselineSignatureRoles: true } });
  const [signatories, signatures] = sIds.length
    ? await Promise.all([
        prisma.baselineSignatory.findMany({ where: { snapshotId: { in: sIds } } }),
        prisma.baselineSignature.findMany({ where: { snapshotId: { in: sIds } } }),
      ])
    : [[], []];
  const roles = signatureRolesOf(project);
  const points = [
    ...baselines.map((b) => ({
      kind: 'baseline',
      at: b.createdAt,
      baselineId: b.id,
      number: b.version,
      name: b.name,
      versionLabel: b.documentVersionLabel,
      signatureStatus: signatureSummary(
        roles,
        signatories.filter((x) => x.snapshotId === b.id),
        signatures.filter((x) => x.snapshotId === b.id),
      ).status,
      ref: b.id,
    })),
    ...days.map((d) => ({
      kind: 'day',
      at: d.last,
      day: d.day,
      changes: d.changes,
      items: d.items,
      ref: new Date(d.last).toISOString(),
    })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at) || a.ref.localeCompare(b.ref));
  points.push({ kind: 'live', at: new Date(), ref: 'live' });
  return {
    documentId: doc.id,
    code: doc.code,
    points,
    // Iki baseline (ya da baseline <-> canli) arasi: GET …/baselines/diff?from=&to= (sozlesme 11).
    // Baseline olmayan noktalar icin: GET …/at?time= ve GET …/at-diff?from=&to=.
    diff: {
      baselines: `/api/projects/${pid}/spec-documents/${doc.id}/baselines/diff`,
      at: `/api/projects/${pid}/spec-documents/${doc.id}/at-diff`,
    },
  };
}

/**
 * Belgenin `time` anindaki hali (ItemVersion'dan). SINIR: yapi gecmisi (dugum sirasi /
 * tasima / silme zamani) tutulmaz; yapi = BUGUNKU anahat, yalniz `time`'da var olan
 * (ilk surumu o andan once yazilmis) dugum ve ogeler; icerik o anki surumden.
 */
async function documentAt(ctx, doc, time) {
  const outline = await outlineOf(doc.id);
  const items = await documentItems(ctx, doc.id);
  const byNode = new Map(items.map((i) => [i.nodeId, i]));
  const ids = items.map((i) => i.id);
  const nodeIds = outline.map((n) => n.id);
  const versions = await prisma.$queryRaw`
    SELECT DISTINCT ON (v."itemKind", v."itemId") v."itemKind", v."itemId", v.version, v.data, v."changedAt"
      FROM "ItemVersion" v
     WHERE v."projectId" = ${ctx.pid} AND v."clearanceLevel" <= ${ctx.level} AND v."changedAt" <= ${time}
       AND (v."itemId" = ANY(${arr(ids)}) OR (v."itemKind" = 'documentNode' AND v."itemId" = ANY(${arr(nodeIds)})))
     ORDER BY v."itemKind", v."itemId", v.version DESC`;
  const vOf = new Map(versions.map((v) => [`${v.itemKind}:${v.itemId}`, v]));
  const out = [];
  for (const n of outline) {
    const it = byNode.get(n.id);
    const nv = vOf.get(`documentNode:${n.id}`);
    if (it) {
      const v = vOf.get(`${it.entityType}:${it.id}`);
      if (!v) continue; // o anda yoktu
      out.push({
        nodeId: n.id,
        kind: n.kind,
        depth: n.depth,
        entityType: it.entityType,
        id: it.id,
        code: it.code,
        version: v.version,
        currentVersion: it.version,
        changedSince: v.version !== it.version,
        title: v.data?.title ?? '',
        description: v.data?.description ?? '',
        approvalStatus: v.data?.approvalStatus ?? null,
        changedAt: v.changedAt,
      });
    } else if (!n.requirementId && !n.testCaseId) {
      if (!nv) continue;
      out.push({
        nodeId: n.id,
        kind: n.kind,
        depth: n.depth,
        version: nv.version,
        heading: nv.data?.heading ?? n.heading ?? null,
        body: nv.data?.body ?? null,
        changedAt: nv.changedAt,
      });
    }
  }
  return out;
}

function parseTime(v, label = 'time') {
  if (v === 'live') return new Date();
  const d = new Date(String(v ?? ''));
  if (!v || Number.isNaN(d.getTime()))
    throw bad(`${label} geçerli bir tarih olmalı (ISO 8601) ya da "live".`, 400, 'INVALID_FIELD');
  return d;
}

const AT_LIMITATION = {
  tr: 'Yapı geçmişi tutulmaz: bölüm sırası ve taşınmalar bugünkü anahattan gelir; o andan sonra silinen düğümler görünmez. Öğe içeriği o anki sürümdür.',
  en: 'Structure history is not kept: order and moves come from the current outline; nodes deleted since are not shown. Item content is the version at that time.',
};

async function atRoute(req) {
  const ctx = await ctxOf(req);
  const doc = await loadDoc(ctx.pid, req.params.docId);
  const time = parseTime(req.query.time);
  const nodes = await documentAt(ctx, doc, time);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(req.query.limit, 10) || 200));
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  return {
    documentId: doc.id,
    code: doc.code,
    time,
    reconstructed: true,
    limitation: AT_LIMITATION,
    nodes: nodes.slice(offset, offset + limit),
    total: nodes.length,
    offset,
    nextOffset: offset + limit < nodes.length ? offset + limit : null,
  };
}

async function atDiffRoute(req) {
  const ctx = await ctxOf(req);
  const doc = await loadDoc(ctx.pid, req.params.docId);
  const from = parseTime(req.query.from, 'from');
  const to = parseTime(req.query.to ?? 'live', 'to');
  const [A, B] = await Promise.all([documentAt(ctx, doc, from), documentAt(ctx, doc, to)]);
  const key = (n) => n.id || n.nodeId;
  const mapA = new Map(A.map((n) => [key(n), n]));
  const mapB = new Map(B.map((n) => [key(n), n]));
  const changes = [];
  for (const [k, b] of mapB) {
    const a = mapA.get(k);
    if (!a) {
      changes.push({ change: 'added', ...pick(b) });
      continue;
    }
    if (a.version === b.version) continue;
    const fields = {};
    for (const f of ['title', 'description', 'heading', 'body']) {
      if ((a[f] ?? null) !== (b[f] ?? null))
        fields[f] = wordDiff(a[f] ?? '', b[f] ?? '', { html: f === 'description' || f === 'body' });
    }
    changes.push({ change: 'changed', ...pick(b), fromVersion: a.version, toVersion: b.version, fields });
  }
  for (const [k, a] of mapA) if (!mapB.has(k)) changes.push({ change: 'removed', ...pick(a) });
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  return {
    documentId: doc.id,
    from,
    to,
    limitation: AT_LIMITATION,
    ...(req.query.parallel === '1' && { parallel: parallelPage(A, B, changes, req.query) }),
    summary: {
      added: changes.filter((c) => c.change === 'added').length,
      changed: changes.filter((c) => c.change === 'changed').length,
      removed: changes.filter((c) => c.change === 'removed').length,
    },
    changes: changes.slice(offset, offset + limit),
    total: changes.length,
    nextOffset: offset + limit < changes.length ? offset + limit : null,
  };
}
const pick = (n) => ({
  nodeId: n.nodeId,
  entityType: n.entityType ?? 'documentNode',
  id: n.id ?? n.nodeId,
  code: n.code ?? null,
  kind: n.kind,
  version: n.version,
});

// ---------------------------------------------------------------------------
//  Kaynakla yan yana
// ---------------------------------------------------------------------------
async function sourceContext(req) {
  const ctx = await ctxOf(req);
  const doc = await loadDoc(ctx.pid, req.params.docId);
  if (!doc.sourceDocumentId)
    throw bad('Bu belgenin kaynak dosyası yok (müşteri belgesi değil).', 404, 'NO_SOURCE_DOCUMENT');
  // db.js: kaynak dosyanin gizliligi SQL'de; dosya baytlari (content) SECILMEZ.
  const file = await prisma.projectDocument.findFirst({
    where: { id: doc.sourceDocumentId, projectId: ctx.pid },
    select: {
      id: true,
      fileName: true,
      ext: true,
      mimeType: true,
      size: true,
      textStatus: true,
      extractedText: true,
      clearanceLevel: true,
    },
  });
  if (!file) throw bad('Kaynak dosya bulunamadı.', 404, 'NO_SOURCE_DOCUMENT');
  return { ctx, doc, file, text: file.extractedText || '' };
}

/** Kaynak araliklari: bu kaynaktan gelen gorunur gereksinimler + belgenin kaynak dugumleri (clause). */
async function sourceSegments(ctx, doc, file, { start = 0, end = Number.MAX_SAFE_INTEGER } = {}) {
  const { pid, level } = ctx;
  return prisma.$queryRaw`
    SELECT 'requirement' AS "entityType", r.id, r.text_id AS code, r.title, r."sourceStart" AS start, r."sourceEnd" AS "end",
           dn.id AS "nodeId", dn."documentId", dn."clauseNo", dn."sourcePage" AS page, r.attributes ->> 'clause_no' AS "clauseAttr"
      FROM "Requirement" r
      LEFT JOIN "DocumentNode" dn ON dn."requirementId" = r.id AND dn."clearanceLevel" <= ${level}
     WHERE r."projectId" = ${pid} AND r."sourceDocumentId" = ${file.id} AND r."deletedAt" IS NULL
       AND r."clearanceLevel" <= ${level} AND r.type = ANY(${arr(ctx.reqTypes)})
       AND r."sourceStart" IS NOT NULL AND r."sourceEnd" IS NOT NULL
       AND r."sourceStart" < ${end} AND r."sourceEnd" > ${start}
    UNION ALL
    SELECT 'documentNode', n.id, ${doc.code} || COALESCE(' ' || n."clauseNo", ''), COALESCE(n.heading, ''), n."sourceStart", n."sourceEnd",
           n.id, n."documentId", n."clauseNo", n."sourcePage", NULL
      FROM "DocumentNode" n
     WHERE n."documentId" = ${doc.id} AND n."clearanceLevel" <= ${level} AND n."requirementId" IS NULL AND n."testCaseId" IS NULL
       AND n."sourceStart" IS NOT NULL AND n."sourceEnd" IS NOT NULL AND n."sourceStart" < ${end} AND n."sourceEnd" > ${start}
     ORDER BY start, "end"`;
}

async function sourceMap(req) {
  const { ctx, doc, file, text } = await sourceContext(req);
  const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
  const length = Math.min(SOURCE_CHUNK_MAX, Math.max(1, Number.parseInt(req.query.length, 10) || 20000));
  const chunk = text.slice(offset, offset + length);
  const segments = await sourceSegments(ctx, doc, file, { start: offset, end: offset + chunk.length });
  // Sayfa sinirlari: kaynak dugumlerin sayfa numarasindan (PDF sayfa bilgisi ice almada saklanir).
  const pages = await prisma.$queryRaw`
    SELECT n."sourcePage" AS page, min(n."sourceStart")::int AS start, max(n."sourceEnd")::int AS "end"
      FROM "DocumentNode" n
     WHERE n."documentId" = ${doc.id} AND n."clearanceLevel" <= ${ctx.level}
       AND n."sourcePage" IS NOT NULL AND n."sourceStart" IS NOT NULL
     GROUP BY n."sourcePage" ORDER BY n."sourcePage"`;
  return {
    documentId: doc.id,
    source: {
      fileId: file.id,
      fileName: file.fileName,
      ext: file.ext,
      mimeType: file.mimeType,
      size: file.size,
      textStatus: file.textStatus,
      clearanceLevel: file.clearanceLevel,
    },
    // Ozgun baytlar: mevcut kutuphane indirme yolu (GET /api/projects/:pid/documents/:id/download).
    download: `/api/projects/${ctx.pid}/documents/${file.id}/download`,
    textLength: text.length,
    offset,
    length: chunk.length,
    text: chunk,
    nextOffset: offset + chunk.length < text.length ? offset + chunk.length : null,
    segments: segments.map((s) => ({
      ...s,
      // Parcaya gore goreli aralik (vurgulama icin), kirpilmis.
      chunkStart: Math.max(0, s.start - offset),
      chunkEnd: Math.min(chunk.length, s.end - offset),
      clauseNo: s.clauseNo ?? s.clauseAttr ?? null,
      clauseAttr: undefined,
    })),
    pages,
  };
}

async function sourceRange(req) {
  const { ctx, doc, file, text } = await sourceContext(req);
  const start = Number.parseInt(req.query.start, 10);
  const end = Number.parseInt(req.query.end, 10);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start)
    throw bad('start ve end tam sayı olmalı (0 <= start < end).', 400, 'INVALID_RANGE');
  const segs = await sourceSegments(ctx, doc, file, { start, end });
  return {
    documentId: doc.id,
    start,
    end,
    quote: text.slice(start, Math.min(end, start + 2000)),
    items: segs.map((s) => ({
      ...s,
      clauseNo: s.clauseNo ?? s.clauseAttr ?? null,
      clauseAttr: undefined,
      overlap: Math.min(end, s.end) - Math.max(start, s.start),
    })),
  };
}

export function docInsightsRouter() {
  const r = express.Router({ mergeParams: true });
  const json = (fn) => wrap(async (req, res) => res.set('Cache-Control', 'no-store').json(await fn(req)));
  r.get('/spec-documents/:docId/health', json(health));
  r.get('/spec-documents/:docId/readiness', json(readiness));
  r.get('/spec-documents/:docId/timepoints', json(timepoints));
  r.get('/spec-documents/:docId/at', json(atRoute));
  r.get('/spec-documents/:docId/at-diff', json(atDiffRoute));
  r.get('/spec-documents/:docId/source-map', json(sourceMap));
  r.get('/spec-documents/:docId/source-map/range', json(sourceRange));
  return r;
}
