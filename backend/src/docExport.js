// ============================================================================
//  docExport.js  —  Belirtim DOKUMANI uretimi (DOORS "modul -> dokuman" /
//  Polarion "LiveDoc export" karsiligi).
//
//    GET /api/projects/:pid/export/document
//
//  Gereksinim agacini (Requirement.parentId) agac sirasiyla, numarali
//  basliklarla gercek bir .docx (WordprocessingML, elle uretilir) ya da tek
//  dosyalik, yazdirmaya hazir HTML olarak akitir.
//
//  Query:
//    format      docx (varsayilan) | html | xlsx (özgün çalışma kitabı veya canlı belge tablosu)
//    types       virgulle gereksinim tipleri (varsayilan: hepsi)
//    rootId      alt agac koku (gereksinim id; kok dahil)
//    include     tests,links,attributes,history (varsayilan: tests,links)
//    baselineId  canli veri yerine o baseline/snapshot'tan uret
//    lang        tr (varsayilan) | en
//    download    html icin 1 -> attachment (varsayilan inline)
//    documentId  Faz 1 (IP-1.4): agac yerine bir BELGE KABININ (Document)
//                dugum sirasi — gercek basliklar (bolum numarali), bilgi metni
//                paragraflari, gereksinim ve test maddeleri. types/rootId ile
//                birlikte kullanilmaz. Belge baseline'ında varsayılan hedef kök belgedir.
//
//  GUVENLIK
//    - Proje izolasyonu: :pid altinda mount edilir (projectAccessGuard) ve
//      her sorgu projectId ile suzulur.
//    - `read` izni gereksinim/test BILESENI bazinda (permissions.js); okunamayan
//      tipler dokumana girmez, 403 yalniz hicbir tip okunamiyorsa.
//    - Gizlilik (clearance) SORGUDA uygulanir: istek-kapsamli Prisma istemcisi
//      (db.js) + ham SQL'de `currentClearance()` yuklemi. Sonradan suzme yok.
//    - Silinmis (cop kutusu) satirlar db.js tarafindan disarida tutulur.
//    - Ham HTML ASLA aktarilmaz: aciklama richText.js ara temsiline cevrilir ve
//      Word run'lari / kacislanmis HTML olarak yeniden uretilir.
//    - Her export bir `EXPORT` audit satiri birakir (bicim + sayilar).
//
//  BELLEK
//    Iskelet (id/ust/kod/baslik/tip/gizlilik) bellekte tutulur; govde DB'den
//    DOC_LIMITS.chunk'lik parcalarla okunur ve ZipStreamWriter / HTTP yanitina
//    parca parca yazilir (50 MB'lik tek dizgi YOKTUR). Tavanlar DOC_LIMITS'te.
// ============================================================================
import { sendServerError, logServerError } from './httpErrors.js';
import { logger } from './logger.js';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from './db.js';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { assertOfficeExport, isNativeOffice, readOfficeArtifact } from './euroOfficeArtifact.js';
import { validateOfficeBytes } from './euroOfficeStorage.js';
import { isValidClearanceLevel } from './constants.js';
import { currentModel, TREE_LINK_TYPE, VERIFICATION_LINK_TYPE } from './dataModel.js';

const DOC_LINK_TYPES = [TREE_LINK_TYPE, VERIFICATION_LINK_TYPE];
import { userPermissions, allowedTypes } from './permissions.js';
import { ZipStreamWriter } from './zipUtil.js';
import { plannedMethodsLabel } from './chainCommon.js';
import { exportRichText, lossParagraph, lossText, recordLoss, wordMedia } from './wordExportQuality.js';
import { buildWorkflowModel, builtinWorkflowsFor, effectiveState } from './workflow.js';
import { docxBlocks, htmlBlocks } from './richRender.js';
import { collectRichRefs, loadRichContext } from './richRefs.js';
import { xmlEscape } from './xlsxStream.js';
import { exportDocumentTableXlsx } from './docTableExport.js';
import { enumLabel, itemTypeLabel } from './reportLabels.js';
import { effectiveStateMap } from './workflowRoutes.js';
import { TEST_DESCRIPTION_ATTRIBUTES, TEST_DESCRIPTION_ATTRIBUTE_EN } from './docProfiles.js';
import { contentHashSql, legacyContentHashSql } from './testRuns.js';
import { checkTdk, isTdk } from './tdkWord.js';
import { loadDocumentNodes, buildOutline } from './specDocuments.js';
import {
  effectiveOptions,
  planTemplatedExport,
  planVerificationRows,
  wordTableOf,
  writeTemplatedDocx,
} from './templateExport.js';
import { planFormat, validatedTemplate } from './docxTemplate.js';

const prisma = createPrismaClient();
const router = express.Router({ mergeParams: true });

export const DOC_LIMITS = {
  // Dokumana girecek gereksinim sayisi tavani (asilirsa 413).
  maxRequirements: Math.max(1, Number(process.env.DOC_EXPORT_MAX_REQUIREMENTS) || 20_000),
  // Iskelet (izin/gizlilik suzgecinden gecen TUM gereksinimler) tavani.
  maxSkeleton: 200_000,
  // Baseline'dan okunan bag sayisi tavani (bellekte kompakt tutulur).
  maxLinks: 500_000,
  chunk: 100,
  // Gomulu gorseller: tum belge boyunca toplam adet / bayt butcesi.
  maxImageCount: 500,
  maxImageBytes: 32 * 1024 * 1024,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOC_DEPTH = 4;
const MAX_DEPTH = 50;
// 7a: discussions / reviewStatus yalniz sablonlu (belge kabi) ciktisinda kullanilir.
const INCLUDE_KEYS = ['tests', 'links', 'attributes', 'history', 'discussions', 'reviewStatus'];

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

export const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (res.headersSent) {
      // Akis baslamis: yarim dosya gecerli gorunmesin diye baglanti kesilir.
      logServerError(res, 'docExport.stream', e);
      return res.destroy();
    }
    for (const h of [
      'Content-Type',
      'Content-Disposition',
      'Content-Security-Policy',
      'X-Classification-Level',
      'X-Template-Source',
    ])
      res.removeHeader(h);
    if (status < 500) return res.status(status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    sendServerError(res, 'docExport', e, { status });
  });

// ---------------------------------------------------------------------------
//  Metinler (tr / en)
// ---------------------------------------------------------------------------
export const L = {
  tr: {
    locale: 'tr-TR',
    docTitle: 'Gereksinim Belirtim Dokümanı',
    toc: 'İçindekiler',
    summary: 'İzlenebilirlik Özeti',
    date: 'Tarih',
    author: 'Dışa aktaran',
    planned: 'Planlanan doğrulama yöntemi',
    baseline: 'Baseline',
    live: 'Güncel veri (baseline yok)',
    signatures: 'İmzalar',
    sigMeaning: 'Anlam',
    sigName: 'Ad Soyad',
    sigDecision: 'Karar',
    sigDate: 'Tarih',
    sigHash: 'Bütünlük özeti',
    sigPending: 'İmza bekleniyor',
    sigDecisions: {
      approved: 'Onaylıyorum',
      conditional: 'Koşullu onay',
      rejected: 'Reddediyorum',
      reviewed: 'İnceledim',
    },
    scope: 'Kapsam',
    scopeAll: 'Tüm gereksinimler',
    scopeTypes: 'Tipler',
    scopeRoot: 'Kök',
    marking: 'Gizlilik',
    content: 'İçerik',
    reqCount: 'gereksinim',
    page: 'Sayfa',
    of: '/',
    type: 'Tür',
    status: 'Durum',
    approval: 'Onay Durumu',
    clearance: 'Gizlilik',
    partNo: 'Parça No',
    version: 'Sürüm',
    field: 'Alan',
    description: 'Açıklama',
    attributes: 'Öznitelikler',
    tests: 'Doğrulayan Testler',
    links: 'İzlenebilirlik',
    history: 'Değişiklik Geçmişi',
    code: 'Kod',
    title: 'Başlık',
    method: 'Yöntem',
    preconditions: 'Ön Koşullar',
    addressed: 'Adreslenen Gereksinimler',
    procedure: 'Test Prosedürü',
    stepNo: 'Adım',
    stepAction: 'Test Adımı',
    stepExpected: 'Beklenen Sonuç',
    stepLastResult: 'Son Sonuç',
    stepResults: { Passed: 'Geçti', Failed: 'Kaldı', Blocked: 'Engellendi', 'Not Run': 'Koşulmadı' },
    verification: 'Doğrulama',
    direction: 'Yön',
    upstream: 'Üst',
    downstream: 'Alt',
    suspect: 'şüpheli',
    changedAt: 'Tarih',
    changedBy: 'Değiştiren',
    none: '—',
    truncated: '[… metin kısaltıldı]',
    tests_s: 'Testler',
    yes: 'Evet',
    no: 'Hayır',
    notVerified: 'Doğrulanmadı',
    noTest: 'Test yok',
    liveDoc: 'Güncel veri',
    printHint: 'PDF için tarayıcıda Yazdır > PDF olarak kaydet.',
    // Dört sınıf; 5 yalnız eski kayıtlarda kalan üst seviyedir ve "Çok Gizli" yazılır.
    marks: ['Tasnif Dışı', 'Hizmete Özel', 'Gizli', 'Çok Gizli', 'Çok Gizli'],
    markPrefix: 'GİZLİLİK',
  },
  en: {
    locale: 'en-US',
    docTitle: 'Requirements Specification',
    toc: 'Table of Contents',
    summary: 'Traceability Summary',
    date: 'Date',
    author: 'Exported by',
    planned: 'Planned verification method',
    baseline: 'Baseline',
    live: 'Live data (no baseline)',
    signatures: 'Signatures',
    sigMeaning: 'Meaning',
    sigName: 'Name',
    sigDecision: 'Decision',
    sigDate: 'Date',
    sigHash: 'Integrity hash',
    sigPending: 'Awaiting signature',
    sigDecisions: {
      approved: 'Approved',
      conditional: 'Conditionally approved',
      rejected: 'Rejected',
      reviewed: 'Reviewed',
    },
    scope: 'Scope',
    scopeAll: 'All requirements',
    scopeTypes: 'Types',
    scopeRoot: 'Root',
    marking: 'Classification',
    content: 'Content',
    reqCount: 'requirements',
    page: 'Page',
    of: 'of',
    type: 'Type',
    status: 'Status',
    approval: 'Approval',
    clearance: 'Classification',
    partNo: 'Part No',
    version: 'Version',
    field: 'Field',
    description: 'Description',
    attributes: 'Attributes',
    tests: 'Verifying Tests',
    links: 'Traceability',
    history: 'Revision History',
    code: 'Code',
    title: 'Title',
    method: 'Method',
    preconditions: 'Prerequisite Conditions',
    addressed: 'Requirements Addressed',
    procedure: 'Test Procedure',
    stepNo: 'Step',
    stepAction: 'Test Step',
    stepExpected: 'Expected Result',
    stepLastResult: 'Last Result',
    stepResults: { Passed: 'Passed', Failed: 'Failed', Blocked: 'Blocked', 'Not Run': 'Not Run' },
    verification: 'Verification',
    direction: 'Direction',
    upstream: 'Upstream',
    downstream: 'Downstream',
    suspect: 'suspect',
    changedAt: 'Date',
    changedBy: 'Changed by',
    none: '—',
    truncated: '[… text truncated]',
    tests_s: 'Tests',
    yes: 'Yes',
    no: 'No',
    notVerified: 'Not verified',
    noTest: 'No test',
    liveDoc: 'Live data',
    printHint: 'For PDF use the browser: Print > Save as PDF.',
    marks: ['Unclassified', 'Restricted', 'Secret', 'Top Secret', 'Top Secret'],
    markPrefix: 'CLASSIFICATION',
  },
};

export const markText = (t, level) =>
  `${t.markPrefix}: ${level} – ${t.marks[level - 1] || level}`.toLocaleUpperCase(t.locale);
export const markLabel = (t, level) => `${level} – ${t.marks[level - 1] || level}`;

// ---------------------------------------------------------------------------
//  Sorgu ayristirma
// ---------------------------------------------------------------------------
export function parseDocQuery(q = {}) {
  const format = q.format === undefined ? 'docx' : String(q.format).toLowerCase();
  // XLSX dispatch depends on the selected live or frozen document.
  if (format !== 'docx' && format !== 'html' && format !== 'xlsx')
    throw bad("format değeri 'docx', 'html' veya 'xlsx' olmalıdır.");

  let types = null;
  if (q.types !== undefined && String(q.types).trim() !== '') {
    types = String(q.types)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const known = currentModel().requirementTypes();
    const unknown = types.filter((x) => !known.includes(x));
    if (unknown.length) throw bad(`Geçersiz gereksinim tipi: ${unknown.join(', ')}.`);
    types = new Set(types);
  }

  let rootId = null;
  if (q.rootId !== undefined && String(q.rootId) !== '') {
    rootId = String(q.rootId);
    if (!UUID_RE.test(rootId)) throw bad('rootId geçerli bir UUID olmalıdır.');
  }

  let baselineId = null;
  if (q.baselineId !== undefined && String(q.baselineId) !== '') {
    baselineId = String(q.baselineId);
    if (!UUID_RE.test(baselineId)) throw bad('baselineId geçerli bir UUID olmalıdır.');
  }

  let include;
  if (q.include === undefined) include = new Set(['tests', 'links']);
  else {
    const parts = String(q.include)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const unknown = parts.filter((x) => !INCLUDE_KEYS.includes(x));
    if (unknown.length)
      throw bad(`Geçersiz include değeri: ${unknown.join(', ')} (geçerli: ${INCLUDE_KEYS.join(', ')}).`);
    include = new Set(parts);
  }

  const lang = q.lang === undefined ? 'tr' : String(q.lang).toLowerCase();
  if (lang !== 'tr' && lang !== 'en') throw bad("lang değeri 'tr' veya 'en' olmalıdır.");

  let documentId = null;
  if (q.documentId !== undefined && String(q.documentId) !== '') {
    documentId = String(q.documentId);
    if (!UUID_RE.test(documentId)) throw bad('documentId geçerli bir UUID olmalıdır.');
    if (types || rootId) throw bad('documentId, types veya rootId ile birlikte kullanılamaz.');
  }

  // 7a: sablon secimi (belge kabi + docx): auto (tipin yuklenen sablonu, yoksa yerlesik varsayilan
  // sablon) | default (yerlesik varsayilan sablon) | none (eski yazici).
  const template = q.template === undefined || q.template === '' ? 'auto' : String(q.template).toLowerCase();
  if (!['auto', 'default', 'none'].includes(template) && !isTdk(template)) throw bad('Bilinmeyen Word şablonu.');
  if (isTdk(template) && (!documentId || baselineId || format !== 'docx'))
    throw bad('TDK biçimi için güncel bir doküman ve Word çıktısı seçin.');

  return {
    format,
    types,
    rootId,
    baselineId,
    documentId,
    include,
    lang,
    template,
    download: String(q.download ?? '') === '1',
  };
}

// ---------------------------------------------------------------------------
//  Veri kaynaklari (canli / baseline)
//  Her kaynak AYNI arayuzu verir; clearance + silinmis suzgeci SORGUDA.
// ---------------------------------------------------------------------------
const REQ_SELECT = {
  id: true,
  parentId: true,
  text_id: true,
  title: true,
  description: true,
  type: true,
  field: true,
  status: true,
  approvalStatus: true,
  workflowState: true,
  clearanceLevel: true,
  partNo: true,
  attributes: true,
  version: true,
  plannedVerificationMethod: true,
};
const TEST_SELECT = {
  id: true,
  text_id: true,
  title: true,
  type: true,
  verificationMethod: true,
  verificationStatus: true,
  approvalStatus: true,
  status: true,
  // Test açıklama belgesi: testin nasıl yapılacağı (tanım, ön koşullar, adımlar).
  description: true,
  preconditions: true,
  steps: true,
  // Proje öznitelikleri (test girdileri, değerlendirme kriteri vb.): dolu olanlar çıktıya basılır.
  attributes: true,
  clearanceLevel: true,
};

const chunksOf = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

export function liveSource(pid, { reqTypes, testTypes }) {
  return {
    label: null,
    async skeleton() {
      const out = [];
      let cursor;
      for (;;) {
        const part = await prisma.requirement.findMany({
          where: { projectId: pid, type: { in: reqTypes } },
          select: { id: true, parentId: true, text_id: true, title: true, type: true, clearanceLevel: true },
          orderBy: { id: 'asc' },
          take: 5000,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        for (const r of part) out.push(r);
        if (out.length > DOC_LIMITS.maxSkeleton)
          throw tooBig(`Proje cok buyuk (>${DOC_LIMITS.maxSkeleton} gereksinim).`);
        if (part.length < 5000) break;
        cursor = part[part.length - 1].id;
      }
      return out;
    },
    attributeDefs() {
      return prisma.attributeDefinition.findMany({
        where: { projectId: pid, entityType: { in: ['requirement', 'both'] } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      });
    },
    async requirements(ids) {
      const rows = await prisma.requirement.findMany({
        where: { projectId: pid, id: { in: ids }, type: { in: reqTypes } },
        select: REQ_SELECT,
      });
      return new Map(rows.map((r) => [r.id, r]));
    },
    async links(ids) {
      const links = await prisma.traceabilityLink.findMany({
        where: {
          projectId: pid,
          type: { in: DOC_LINK_TYPES },
          OR: [{ fromId: { in: ids } }, { toId: { in: ids } }],
        },
        select: { fromId: true, toId: true, type: true, isSuspect: true },
        take: DOC_LIMITS.maxLinks + 1,
      });
      if (links.length > DOC_LIMITS.maxLinks) throw tooBig('Belge bağlantı sınırını aşıyor.');
      return links;
    },
    async tests(ids) {
      if (!ids.length || !testTypes.length) return new Map();
      const rows = await prisma.testCase.findMany({
        where: { projectId: pid, id: { in: ids }, type: { in: testTypes } },
        select: TEST_SELECT,
      });
      return new Map(rows.map((r) => [r.id, r]));
    },
    testAttributeDefs() {
      return prisma.attributeDefinition.findMany({
        where: { projectId: pid, entityType: { in: ['testcase', 'both'] } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      });
    },
    /**
     * Testlerin SON GEÇERLİ koşumu (testin şu anki içerik izine uyan en yeni koşum); bayat koşum
     * sayılmaz. Tek sorgu; proje, gizlilik ve çöp süzgeci SQL'de (çağıran yalnız okunabilir kimlik verir).
     * @returns {Promise<Map<string,{result:string, stepResults:Array}>>}
     */
    async lastRuns(ids) {
      if (!ids.length) return new Map();
      const level = currentClearance() ?? 1;
      const rows = await prisma.$queryRaw`
        SELECT DISTINCT ON (r."testCaseId") r."testCaseId" AS "testId", r."result", r."stepResults"
        FROM "TestRun" r
        JOIN "TestCase" t ON t."id" = r."testCaseId"
        WHERE t."projectId" = ${pid} AND r."projectId" = ${pid}
          AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level}
          AND t."id" = ANY(${ids}::text[])
          AND r."contentHash" IN (${contentHashSql('t')}, ${legacyContentHashSql('t')})
        ORDER BY r."testCaseId", r."seq" DESC`;
      return new Map(rows.map((r) => [r.testId, { result: r.result, stepResults: r.stepResults }]));
    },
    async history(ids) {
      // İlk on satır gösterilir. On birinci satır kayıp uyarısı içindir.
      if (!ids.length || !reqTypes.length) return new Map();
      const rows = await prisma.$queryRaw`
        SELECT h.*
        FROM "Requirement" r
        CROSS JOIN LATERAL (
          SELECT "requirementId", version, "changedAt", "changedBy", status
          FROM "RequirementHistory"
          WHERE "projectId" = ${pid} AND "requirementId" = r.id
          ORDER BY version DESC LIMIT 11
        ) h
        WHERE r."projectId" = ${pid} AND r.id = ANY(${ids}::text[]) AND r."deletedAt" IS NULL
          AND r.type = ANY(${reqTypes}::text[]) AND r."clearanceLevel" <= ${currentClearance() ?? 1}
        ORDER BY h."requirementId", h.version DESC`;
      const map = new Map();
      for (const h of rows) {
        if (!map.has(h.requirementId)) map.set(h.requirementId, []);
        map.get(h.requirementId).push(h);
      }
      return map;
    },
    async maxTestClearance() {
      if (!testTypes.length) return 0;
      const agg = await prisma.testCase.aggregate({
        where: { projectId: pid, type: { in: testTypes } },
        _max: { clearanceLevel: true },
      });
      return agg._max.clearanceLevel || 0;
    },
  };
}

const tooBig = (msg) => bad(msg, 413);

function frozenStates(workflows, rows) {
  const model = buildWorkflowModel({ workflows: workflows.length ? workflows : builtinWorkflowsFor('general') });
  return new Map(
    rows.map((r) => {
      const wf = model.workflowFor(r.type);
      return [r.id, wf ? effectiveState(wf, r) : null];
    }),
  );
}

// Dış uç yalnız kendi bağında kullanılır. Ana madde, atıf ya da başka bir
// belgenin bağlantısı için genel kimlik dizinine eklenmez.
export function frozenEndpoint(link, access) {
  const { reqTypes, testTypes, level, qdms, lang } = access;
  const fail = () => {
    const message =
      lang === 'en'
        ? 'The frozen links cannot be verified. Check access and baseline evidence.'
        : 'Dondurulmuş bağlantılar doğrulanamadı. Erişim izinlerini ve baseline kayıtlarını kontrol edin.';
    throw Object.assign(bad(message, 409), { code: qdms ? 'QDMS_INCOMPLETE' : 'BASELINE_LINK_INCOMPLETE' });
  };
  const outgoing = link.insideId === link.fromId && link.outsideId === link.toId;
  const incoming = link.insideId === link.toId && link.outsideId === link.fromId;
  const test = outgoing && link.type === VERIFICATION_LINK_TYPE;
  const clearance = link.outsideClearanceLevel ?? link.clearanceLevel;
  if (
    !link.insideId ||
    !link.outsideId ||
    outgoing === incoming ||
    (qdms && !isValidClearanceLevel(link.outsideClearanceLevel)) ||
    link.outsideEntityType !== (test ? 'testcase' : 'requirement') ||
    !(test ? testTypes : reqTypes).has(link.outsideType) ||
    !isValidClearanceLevel(clearance) ||
    clearance > level ||
    !isValidClearanceLevel(link.clearanceLevel) ||
    link.clearanceLevel > level ||
    typeof link.outsideTextId !== 'string' ||
    !link.outsideTextId.trim() ||
    typeof link.outsideTitle !== 'string'
  )
    fail();
  const row = {
    id: link.outsideId,
    text_id: link.outsideTextId,
    title: link.outsideTitle,
    clearanceLevel: clearance,
  };
  if (test) {
    const proof = link.outsideVerification;
    const historic = !qdms && proof == null && link.outsideClearanceLevel == null;
    for (const key of ['verificationMethod', 'verificationStatus', 'approvalStatus']) {
      if (historic) row[key] = lang === 'en' ? 'Not captured' : 'Kaydedilmedi';
      else if (typeof proof?.[key] !== 'string' || !proof[key].trim()) fail();
      else row[key] = proof[key];
    }
  }
  return row;
}

export async function snapshotSource(pid, snapshot, liveTypes, frozenTypes = liveTypes) {
  const { reqTypes, testTypes } = frozenTypes;
  const sid = snapshot.id;
  const clr = currentClearance() ?? 1;
  let linkCache = null;
  let workflows;
  const itemData = (it) => it.data || {};
  // Bağın uzak ucunu da ana liste kadar sıkı süz. Yalnız görünür satırların JSON'u okunur.
  const typedRows = async (ids, kind, types) => {
    const result = new Map();
    if (!types.length) return result;
    for (const part of chunksOf(ids, 5000)) {
      const rows = await prisma.$queryRaw`
        SELECT i."entityId", i.data FROM "SnapshotItem" i
        JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
        WHERE i."snapshotId" = ${sid} AND s."projectId" = ${pid} AND s."clearanceLevel" <= ${clr}
          AND i."entityType" = ${kind} AND i."entityId" = ANY(${part}::text[])
          AND COALESCE((i.data->>'clearanceLevel')::int, 1) <= ${clr}
          AND i.data->>'type' = ANY(${types}::text[])`;
      for (const it of rows) result.set(it.entityId, { ...it.data, id: it.entityId });
    }
    return result;
  };
  return {
    label: snapshot.label ? `${snapshot.name} [${snapshot.label}]` : snapshot.name,
    snapshot,
    async states(rows) {
      workflows ??= (
        await prisma.snapshotItem.findMany({
          where: { snapshotId: sid, entityType: 'workflow' },
          select: { data: true },
        })
      ).map(itemData);
      return frozenStates(workflows, rows);
    },
    async skeleton() {
      // Ham SQL: gizlilik yuklemi (snapshot + kayit) ve proje bagi YAZILIDIR.
      const rows = await prisma.$queryRaw`
        SELECT i."entityId" AS id,
               i.data->>'parentId' AS "parentId",
               i.data->>'text_id' AS text_id,
               COALESCE(i.data->>'title', '') AS title,
               i.data->>'type' AS type,
               COALESCE((i.data->>'clearanceLevel')::int, 1) AS "clearanceLevel"
        FROM "SnapshotItem" i
        JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
        WHERE i."snapshotId" = ${sid}
          AND s."projectId" = ${pid}
          AND s."clearanceLevel" <= ${clr}
          AND i."entityType" = 'requirement'
          AND COALESCE((i.data->>'clearanceLevel')::int, 1) <= ${clr}
          AND i.data->>'type' = ANY(${reqTypes})
        LIMIT ${DOC_LIMITS.maxSkeleton + 1}`;
      if (rows.length > DOC_LIMITS.maxSkeleton)
        throw tooBig(`Baseline cok buyuk (>${DOC_LIMITS.maxSkeleton} gereksinim).`);
      return rows;
    },
    async attributeDefs() {
      const items = await prisma.snapshotItem.findMany({ where: { snapshotId: sid, entityType: 'attributeDef' } });
      return items
        .map(itemData)
        .filter((d) => d.entityType === 'requirement' || d.entityType === 'both')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    },
    requirements: (ids) => typedRows(ids, 'requirement', reqTypes),
    async prepareLinks(ordered, include, lang) {
      const requirements = ordered.filter((e) => !e.kind || e.kind === 'requirement').map((e) => e.node.id);
      const tests = ordered.filter((e) => e.kind === 'testItem').map((e) => e.testCaseId);
      const treeIds = include.has('links') ? requirements : [];
      const verifierIds = include.has('tests') ? requirements : [];
      const [summary] = await prisma.$queryRaw`
        SELECT MAX(GREATEST((i.data->>'clearanceLevel')::int, (i.data->>'outsideClearanceLevel')::int)) AS level,
               BOOL_OR(i."entityType" = 'captureMeta' AND i.data->'qdms' IS NOT NULL) AS qdms
          FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
         WHERE i."snapshotId" = ${sid} AND s."projectId" = ${pid} AND s."clearanceLevel" <= ${clr}
           AND i."entityType" IN ('requirement', 'testcase', 'link', 'externalLink', 'captureMeta')`;
      const level = Math.max(snapshot.clearanceLevel, summary?.level ?? 1);
      if (!isValidClearanceLevel(level) || level > clr)
        throw bad(lang === 'en' ? 'Baseline not available.' : 'Baseline kullanılamıyor.', 404);
      const access = { reqTypes: new Set(reqTypes), testTypes: new Set(testTypes), level, lang, qdms: summary?.qdms };
      linkCache = { byFrom: new Map(), byTo: new Map() };
      if (treeIds.length || verifierIds.length || tests.length) {
        const rows = await prisma.$queryRaw`
          SELECT i.data->>'fromId' AS "fromId", i.data->>'toId' AS "toId", i.data->>'type' AS type,
                 i."entityType" = 'externalLink' AS external,
                 CASE WHEN i."entityType" = 'externalLink'
                   AND (i.data->>'clearanceLevel')::int <= ${clr}
                   AND COALESCE((i.data->>'outsideClearanceLevel')::int, 1) <= ${clr}
                   AND ((i.data->>'outsideEntityType' = 'requirement'
                         AND i.data->>'outsideType' = ANY(${reqTypes}::text[])
                         AND ((${!access.qdms} AND NOT EXISTS (
                           SELECT 1 FROM "Requirement" r WHERE r.id = i.data->>'outsideId'))
                         OR EXISTS (
                           SELECT 1 FROM "Requirement" r WHERE r.id = i.data->>'outsideId'
                             AND r."projectId" = ${pid} AND r."clearanceLevel" <= ${level}
                             AND (${!access.qdms} OR r."deletedAt" IS NULL)
                             AND r.type = ANY(${liveTypes.reqTypes}::text[]))))
                     OR (i.data->>'outsideEntityType' = 'testcase'
                         AND i.data->>'outsideType' = ANY(${testTypes}::text[])
                         AND ((${!access.qdms} AND NOT EXISTS (
                           SELECT 1 FROM "TestCase" t WHERE t.id = i.data->>'outsideId'))
                         OR EXISTS (
                           SELECT 1 FROM "TestCase" t WHERE t.id = i.data->>'outsideId'
                             AND t."projectId" = ${pid} AND t."clearanceLevel" <= ${level}
                             AND (${!access.qdms} OR t."deletedAt" IS NULL)
                             AND t.type = ANY(${liveTypes.testTypes}::text[])))))
                   THEN i.data END AS endpoint,
                 COALESCE((i.data->>'isSuspect')::boolean, false) AS "isSuspect"
          FROM "SnapshotItem" i
          JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
          WHERE i."snapshotId" = ${sid} AND s."projectId" = ${pid} AND s."clearanceLevel" <= ${clr}
            AND i."entityType" IN ('link', 'externalLink')
            AND ((i.data->>'type' = ${TREE_LINK_TYPE}
                  AND (i.data->>'fromId' = ANY(${treeIds}::text[]) OR i.data->>'toId' = ANY(${treeIds}::text[])))
              OR (i.data->>'type' = ${VERIFICATION_LINK_TYPE}
                  AND (i.data->>'fromId' = ANY(${verifierIds}::text[]) OR i.data->>'toId' = ANY(${tests}::text[]))))
          LIMIT ${DOC_LIMITS.maxLinks + 1}`;
        if (rows.length > DOC_LIMITS.maxLinks)
          throw tooBig(lang === 'en' ? 'Too many baseline links.' : 'Baseline bağlantı sınırını aşıyor.');
        for (const l of rows) {
          if (l.external) l.endpoint = frozenEndpoint(l.endpoint ?? {}, access);
          if (!linkCache.byFrom.has(l.fromId)) linkCache.byFrom.set(l.fromId, []);
          linkCache.byFrom.get(l.fromId).push(l);
          if (!linkCache.byTo.has(l.toId)) linkCache.byTo.set(l.toId, []);
          linkCache.byTo.get(l.toId).push(l);
        }
      }
      return level;
    },
    async links(ids) {
      if (!linkCache) throw bad('Baseline bağlantıları hazırlanamadı.', 409);
      const out = new Set();
      for (const id of ids) {
        for (const l of linkCache.byFrom.get(id) || []) out.add(l);
        for (const l of linkCache.byTo.get(id) || []) out.add(l);
      }
      return [...out];
    },
    tests: (ids) => typedRows(ids, 'testcase', testTypes),
    async testAttributeDefs() {
      const items = await prisma.snapshotItem.findMany({ where: { snapshotId: sid, entityType: 'attributeDef' } });
      return items
        .map(itemData)
        .filter((d) => d.entityType === 'testcase' || d.entityType === 'both')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    },
    /**
     * Baseline'ın yakaladığı koşum kayıtlarından, baseline'daki test içeriğine uyan en yeni koşum
     * (içerik izi SQL'de, canlı hesapla aynı kural). Baseline koşum yakalamadıysa boş harita.
     */
    async lastRuns(ids) {
      if (!ids.length) return new Map();
      const rows = await prisma.$queryRaw`
        SELECT DISTINCT ON (t."entityId") t."entityId" AS "testId", r.data->>'result' AS result,
               r.data->'stepResults' AS "stepResults"
        FROM "SnapshotItem" r
        JOIN "ProjectSnapshot" s ON s.id = r."snapshotId"
        JOIN "SnapshotItem" t ON t."snapshotId" = r."snapshotId" AND t."entityType" = 'testcase'
          AND t."entityId" = r.data->>'testCaseId'
        WHERE r."snapshotId" = ${sid} AND s."projectId" = ${pid} AND s."clearanceLevel" <= ${clr}
          AND r."entityType" = 'testRun'
          AND t."entityId" = ANY(${ids}::text[])
          AND COALESCE((t.data->>'clearanceLevel')::int, 1) <= ${clr}
          AND r.data->>'contentHash' IN (
            md5(concat_ws(chr(31), COALESCE(t.data->>'title', ''), gitsis_rich_content(COALESCE(t.data->>'description', '')),
              COALESCE(t.data->>'preconditions', ''), COALESCE(t.data->>'verificationMethod', ''),
              COALESCE((t.data->'steps')::text, '[]'))),
            md5(concat_ws(chr(31), COALESCE(t.data->>'title', ''), COALESCE(t.data->>'description', ''),
              COALESCE(t.data->>'preconditions', ''), COALESCE(t.data->>'verificationMethod', ''),
              COALESCE((t.data->'steps')::text, '[]')))
          )
        ORDER BY t."entityId", COALESCE((r.data->>'seq')::int, 0) DESC`;
      return new Map(rows.map((r) => [r.testId, { result: r.result, stepResults: r.stepResults }]));
    },
    async history(ids) {
      if (!ids.length) return new Map();
      const rows = await prisma.$queryRaw`
        SELECT "requirementId", version, "changedAt", "changedBy", status FROM (
          SELECT i.data->>'requirementId' AS "requirementId", (i.data->>'version')::int AS version,
                 i.data->>'changedAt' AS "changedAt", i.data->>'changedBy' AS "changedBy", i.data->>'status' AS status,
                 row_number() OVER (PARTITION BY i.data->>'requirementId' ORDER BY (i.data->>'version')::int DESC) AS rn
          FROM "SnapshotItem" i
          JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
          WHERE i."snapshotId" = ${sid} AND s."projectId" = ${pid} AND s."clearanceLevel" <= ${clr}
            AND i."entityType" = 'history' AND i.data->>'requirementId' = ANY(${ids}::text[])
        ) h WHERE rn <= 11 ORDER BY "requirementId", version DESC`;
      const map = new Map();
      for (const h of rows) {
        if (!map.has(h.requirementId)) map.set(h.requirementId, []);
        map.get(h.requirementId).push(h);
      }
      return map;
    },
    async maxTestClearance() {
      if (!testTypes.length) return 0;
      const [row] = await prisma.$queryRaw`
        SELECT COALESCE(MAX(COALESCE((i.data->>'clearanceLevel')::int, 1)), 0)::int AS m
        FROM "SnapshotItem" i
        JOIN "ProjectSnapshot" s ON s.id = i."snapshotId"
        WHERE i."snapshotId" = ${sid} AND s."projectId" = ${pid} AND s."clearanceLevel" <= ${clr}
          AND i."entityType" = 'testcase' AND i.data->>'type' = ANY(${testTypes})
          AND COALESCE((i.data->>'clearanceLevel')::int, 1) <= ${clr}`;
      return row?.m || 0;
    },
  };
}

// ---------------------------------------------------------------------------
//  Agac sirasi + numaralama
// ---------------------------------------------------------------------------
const collator = new Intl.Collator('en', { numeric: true });
const byCode = (a, b) => collator.compare(a.text_id || '', b.text_id || '') || (a.id < b.id ? -1 : 1);

/**
 * Iskeletten belge sirasini uretir.
 * Haric tutulan (tip suzgeci / kok disi) atalar atlanip en yakin DAHIL ataya
 * baglanir; ata hic yoksa belge kokudur.
 * @returns {{ ordered: Array<{node, depth, number}>, visibleCount: number }}
 */
export function buildDocumentOrder(skeleton, { types, rootId }) {
  const visible = new Map(skeleton.map((n) => [n.id, n]));
  if (rootId && !visible.has(rootId)) throw bad('Kök gereksinim bulunamadı.', 404);

  // rootId: ham agacta kok + soyundakiler
  let inRoot = null;
  if (rootId) {
    const kids = new Map();
    for (const n of skeleton) {
      if (!n.parentId) continue;
      if (!kids.has(n.parentId)) kids.set(n.parentId, []);
      kids.get(n.parentId).push(n.id);
    }
    inRoot = new Set([rootId]);
    const stack = [rootId];
    while (stack.length) {
      for (const c of kids.get(stack.pop()) || []) {
        if (!inRoot.has(c)) {
          inRoot.add(c);
          stack.push(c);
        }
      }
    }
  }
  const included = new Set();
  for (const n of skeleton) {
    if (types && !types.has(n.type)) continue;
    if (inRoot && !inRoot.has(n.id)) continue;
    included.add(n.id);
  }

  const children = new Map(); // parentKey -> nodes
  const addChild = (key, n) => {
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(n);
  };
  for (const id of included) {
    const n = visible.get(id);
    let p = id === rootId ? null : n.parentId;
    let hops = 0;
    while (p && hops++ < MAX_DEPTH + 5) {
      if (p !== id && included.has(p)) break;
      p = visible.get(p)?.parentId ?? null; // gorunmeyen ata -> kok
    }
    if (p && !included.has(p)) p = null;
    if (p === id) p = null;
    addChild(p || null, n);
  }
  for (const list of children.values()) list.sort(byCode);

  const ordered = [];
  const seen = new Set();
  const counters = [];
  // Yinelemesiz DFS (derin/dongulu veriye karsi guvenli).
  const walkFrom = (roots) => {
    const frames = [{ list: roots, i: 0, depth: 0 }];
    while (frames.length) {
      const f = frames[frames.length - 1];
      if (f.i >= f.list.length) {
        frames.pop();
        continue;
      }
      const node = f.list[f.i++];
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      const depth = f.depth;
      counters.length = depth + 1;
      counters[depth] = (counters[depth] || 0) + 1;
      for (let d = 0; d < depth; d++) counters[d] = counters[d] || 1;
      ordered.push({ node, depth, number: counters.slice(0, depth + 1).join('.') });
      const kids = children.get(node.id);
      if (kids && frames.length < MAX_DEPTH + 5) frames.push({ list: kids, i: 0, depth: depth + 1 });
    }
  };
  walkFrom(children.get(null) || []);
  // Savunma: ata dongusu gibi bozuk veride ulasilamayan dugumler kok olarak eklenir.
  const orphans = [...included]
    .filter((id) => !seen.has(id))
    .map((id) => visible.get(id))
    .sort(byCode);
  if (orphans.length) {
    counters.length = 0;
    counters[0] = ordered.filter((e) => e.depth === 0).length;
    walkFrom(orphans);
  }
  return { ordered, visibleCount: skeleton.length };
}

// ---------------------------------------------------------------------------
//  Parca (chunk) verisi: ic ice DB okumasi
// ---------------------------------------------------------------------------
function createUserNames() {
  const cache = new Map();
  return async function resolve(ids) {
    const need = [...new Set(ids.filter((x) => x && !cache.has(x) && UUID_RE.test(x)))];
    if (need.length) {
      const rows = await prisma.user.findMany({ where: { id: { in: need } }, select: { id: true, name: true } });
      for (const u of rows) cache.set(u.id, u.name);
      for (const id of need) if (!cache.has(id)) cache.set(id, null);
    }
    return (id) => cache.get(id) || id || '';
  };
}

export function attrDisplay(def, value, t) {
  if (value === null || value === undefined || value === '') return '';
  const one = (v) => {
    if (def?.dataType === 'boolean') return v === true || v === 'true' ? t.yes : t.no;
    if (def?.dataType === 'select' && Array.isArray(def.options)) {
      const o = def.options.find((x) => x && x.value === v);
      if (o?.label) return String(o.label);
    }
    return String(v);
  };
  return Array.isArray(value) ? value.map(one).join(', ') : one(value);
}

// Güncel izin denetiminden geçen hedefin yalnız dondurulmuş metnini yaz.
async function useFrozenReferences(ctx) {
  const { items, docs, nodes } = ctx.richChunk.refs;
  const reqIds = [];
  const testIds = [];
  for (const [id, item] of items) (item.entityType === 'requirement' ? reqIds : testIds).push(id);
  const frozen = new Map([
    ...(reqIds.length ? await ctx.source.requirements(reqIds) : []),
    ...(testIds.length ? await ctx.source.tests(testIds) : []),
  ]);
  items.clear();
  for (const [id, row] of frozen) items.set(id, { code: row.text_id, title: row.title });
  for (const id of docs.keys()) {
    if (id !== ctx.docRow?.id) docs.delete(id);
    else docs.set(id, { code: ctx.docRow.code, title: ctx.docRow.title });
  }
  if (nodes.size) {
    ctx.frozenHeadings ??= new Map(ctx.ordered.filter((e) => e.kind === 'heading').map((e) => [e.node.id, e]));
    for (const id of nodes.keys()) {
      const h = ctx.frozenHeadings.get(id);
      if (!h || !ctx.docRow) nodes.delete(id);
      else nodes.set(id, { documentId: ctx.docRow.id, number: h.number, title: h.node.title });
    }
  }
}

/** Bir gereksinimin yazdirilacak alanlarini (renderer-bagimsiz) hazirlar. */
function buildBlock({ entry, row, ctx, links, tests, history, userName, stateName }) {
  const { t, include, attrDefs } = ctx;
  const node = entry.node;
  const desc = exportRichText(row.description, ctx);
  const block = {
    number: entry.number,
    depth: entry.depth,
    code: row.text_id || node.text_id,
    title: row.title || '',
    // Müşteriye giden değerler Türkçe etiketlidir: tip (veri modeli adı), etkin yaşam döngüsü durumu
    // (onaydan türetilir; eski `status` aynası ONAY gibi gösterilmez) ve onay durumu.
    typeLabel: itemTypeLabel(ctx.model, row.type, ctx.lang),
    stateLabel: stateName || '',
    approvalLabel: enumLabel('approval', row.approvalStatus, ctx.lang),
    fields: [
      [t.type, itemTypeLabel(ctx.model, row.type, ctx.lang)],
      [t.status, stateName || ''],
      [t.approval, enumLabel('approval', row.approvalStatus, ctx.lang)],
      [t.clearance, markLabel(t, row.clearanceLevel || 1)],
      [t.partNo, row.partNo || t.none],
      [t.version, row.version != null ? `v${row.version}` : t.none],
    ],
    description: desc,
    attributes: [],
    tests: [],
    links: [],
    history: [],
  };
  if (row.field) block.fields.push([t.field, row.field]);
  if (row.plannedVerificationMethod)
    block.fields.push([t.planned, plannedMethodsLabel(row.plannedVerificationMethod, ctx.lang)]);

  if (include.has('attributes')) {
    const bag = row.attributes && typeof row.attributes === 'object' ? row.attributes : {};
    const used = new Set();
    for (const def of attrDefs) {
      used.add(def.key);
      const v = attrDisplay(def, bag[def.key], t);
      if (v !== '') block.attributes.push([def.label || def.key, v]);
    }
    for (const [k, v] of Object.entries(bag)) {
      if (used.has(k) || /^(reqif|gitsis_)/i.test(k)) continue;
      const s = attrDisplay(null, v, t);
      if (s !== '') block.attributes.push([k, s]);
    }
  }
  block.tests = tests;
  block.links = links;
  if (include.has('history')) {
    if (history?.length > 10) recordLoss(ctx, 'history');
    block.history = (history || []).slice(0, 10).map((h) => ({
      version: h.version,
      at: h.changedAt ? new Date(h.changedAt).toISOString().slice(0, 16).replace('T', ' ') : '',
      by: userName(h.changedBy),
      status: enumLabel('requirementStatus', h.status || '', ctx.lang),
    }));
  }
  return block;
}

/**
 * Dokuman govdesini parca parca uretir: her gereksinim icin `emit(block)`.
 * summaryRows (ozet tablosu) ve stats doldurulur.
 */
export async function forEachBlock({ source, ordered, ctx, emit }) {
  const { include } = ctx;
  const idToNode = ctx.idToNode;
  const userNames = createUserNames();
  for (const part of chunksOf(ordered, DOC_LIMITS.chunk)) {
    // Faz 1: belge kabi modunda baslik / metin / test maddesi girdileri.
    const ids = part.filter((e) => !e.kind || e.kind === 'requirement').map((e) => e.node.id);
    const itemTestIds = part.filter((e) => e.kind === 'testItem').map((e) => e.testCaseId);
    const itemTests = itemTestIds.length ? await source.tests(itemTestIds) : new Map();
    // Test maddesi: öznitelik tanımları (bir kez) ve son geçerli koşumlar (parça başına toplu).
    if (itemTests.size && !ctx.testAttrDefs)
      ctx.testAttrDefs = source.testAttributeDefs ? await source.testAttributeDefs() : [];
    const lastRuns = itemTests.size && source.lastRuns ? await source.lastRuns([...itemTests.keys()]) : new Map();
    // Test maddesinin adreslediği gereksinimler (doğrulama bağı; yalnız okuyanın görebildikleri).
    const addressed = new Map();
    if (itemTests.size) {
      const itemTestSet = new Set(itemTests.keys());
      const testLinks = (await source.links([...itemTestSet])).filter(
        (l) => l.type === VERIFICATION_LINK_TYPE && itemTestSet.has(l.toId),
      );
      const addressedIds = new Set(testLinks.filter((l) => !l.endpoint).map((l) => l.fromId));
      const reqRows = addressedIds.size ? await source.requirements([...addressedIds]) : new Map();
      for (const l of testLinks) {
        const code = (l.endpoint || reqRows.get(l.fromId))?.text_id;
        if (!code) continue;
        if (!addressed.has(l.toId)) addressed.set(l.toId, []);
        if (!addressed.get(l.toId).includes(code)) addressed.get(l.toId).push(code);
      }
      for (const list of addressed.values()) list.sort((a, b) => a.localeCompare(b, 'tr', { numeric: true }));
    }
    const rows = await source.requirements(ids);
    const idSet = new Set(ids);
    const linkRows = include.has('links') || include.has('tests') ? await source.links(ids) : [];
    // Etkin yaşam döngüsü durumu (onaydan türetilir) — eski `status` aynası yerine.
    const stateOf = source.states
      ? await source.states([...rows.values()])
      : await effectiveStateMap(prisma, ctx.projectId, 'requirement', [...rows.values()]);
    const stateName = (id) => {
      const st = stateOf.get(id);
      return st ? (ctx.lang === 'en' ? st.nameEn || st.name : st.name) || st.key || '' : '';
    };
    // Başka belgedeki üst/alt maddeler: kod ve başlık, okuyanın görebildikleri için (gizli/okunamayan
    // uç kaynak sorgusunda zaten çıkmaz; kimlik/ sayı sızdırılmaz).
    const farIds = new Set();
    if (include.has('links'))
      for (const l of linkRows) {
        if (l.type !== TREE_LINK_TYPE || l.endpoint) continue;
        if (idSet.has(l.toId) && !idToNode.has(l.fromId)) farIds.add(l.fromId);
        if (idSet.has(l.fromId) && !idToNode.has(l.toId)) farIds.add(l.toId);
      }
    const farRows = farIds.size ? await source.requirements([...farIds]) : new Map();
    const nodeOf = (x) => idToNode.get(x) || farRows.get(x) || null;

    const testIds = [];
    if (include.has('tests'))
      for (const l of linkRows)
        if (!l.endpoint && l.type === VERIFICATION_LINK_TYPE && idSet.has(l.fromId)) testIds.push(l.toId);
    const tests = include.has('tests') ? await source.tests([...new Set(testIds)]) : new Map();
    const history = include.has('history') ? await source.history([...rows.keys()]) : new Map();
    const resolveName = include.has('history')
      ? await userNames([...history.values()].flat().map((h) => h.changedBy))
      : (x) => x;
    // Asama 6: parcadaki ic atif / gorsel kimlikleri toplu cozulur (gizlilik SQL'de).
    const richRefs = collectRichRefs([
      ...[...rows.values()].map((r) => r.description || ''),
      ...[...itemTests.values()].map((r) => r.description || ''),
      ...part.filter((e) => e.body).map((e) => e.body),
    ]);
    if (richRefs.itemIds.size + richRefs.docIds.size + richRefs.nodeIds.size > 5000)
      throw tooBig('Bir belge bölümünde çok fazla atıf var. İçeriği daha küçük bölümlere ayırın.');
    ctx.richChunk = await withAccessScope(Math.min(currentClearance() ?? 1, ctx.marking), () =>
      loadRichContext(prisma, ctx.projectId, richRefs, ctx.perms || null, {
        fileBudget: {
          count: ctx.imageBudget.maxCount - ctx.imageBudget.count,
          bytes: ctx.imageBudget.maxBytes - ctx.imageBudget.bytes,
        },
      }),
    );
    if (source.snapshot || ctx.qdms) await useFrozenReferences(ctx);
    // 7a: sablonlu cikti ek bilgi (tartisma, gozden gecirme durumu) parca basina toplu okur.
    const extra = ctx.enrich ? await ctx.enrich(ids, part) : null;

    for (const entry of part) {
      if (entry.kind && entry.kind !== 'requirement') {
        const sb = structuralBlock(entry, ctx, itemTests, addressed, lastRuns);
        if (sb)
          await emit({ ...sb, nodeId: entry.node.id, nodeVersion: entry.node.version, bodyHtml: entry.body ?? null });
        else if (entry.kind !== 'testItem' && entry.body) recordLoss(ctx, 'missing');
        continue;
      }
      const row = rows.get(entry.node.id);
      if (!row) {
        recordLoss(ctx, 'missing');
        continue;
      }
      const id = entry.node.id;
      const up = [];
      const down = [];
      const vt = [];
      for (const l of linkRows) {
        if (l.type === TREE_LINK_TYPE && include.has('links')) {
          if (l.toId !== id && l.fromId !== id) continue;
          const node = l.endpoint || nodeOf(l.toId === id ? l.fromId : l.toId);
          if (node) (l.toId === id ? up : down).push({ node, suspect: l.isSuspect });
        } else if (l.type === VERIFICATION_LINK_TYPE && include.has('tests') && l.fromId === id) {
          const tc = l.endpoint || tests.get(l.toId);
          if (tc) vt.push({ test: tc, suspect: l.isSuspect });
        }
      }
      const cmp = (a, b) => collator.compare(a.node.text_id, b.node.text_id);
      up.sort(cmp);
      down.sort(cmp);
      vt.sort((a, b) => collator.compare(a.test.text_id, b.test.text_id));

      const links = include.has('links')
        ? [
            ...up.map((x) => ({ dir: 'up', code: x.node.text_id, title: x.node.title || '', suspect: x.suspect })),
            ...down.map((x) => ({ dir: 'down', code: x.node.text_id, title: x.node.title || '', suspect: x.suspect })),
          ]
        : [];
      const testList = include.has('tests')
        ? vt.map((x) => ({
            code: x.test.text_id,
            title: x.test.title || '',
            method: x.test.verificationMethod || '',
            verification: enumLabel('testVerdict', x.test.verificationStatus || '', ctx.lang),
            approval: enumLabel('approval', x.test.approvalStatus || '', ctx.lang),
            suspect: x.suspect,
            clearance: x.test.clearanceLevel || 1,
          }))
        : [];

      const block = buildBlock({
        entry,
        row,
        ctx,
        links,
        tests: testList,
        history: history.get(id),
        userName: resolveName,
        stateName: stateName(id),
      });
      block.id = id;
      block.row = row;
      block.extra = extra?.get(id) || null;
      ctx.stats.requirements += 1;
      ctx.stats.tests += testList.length;
      ctx.stats.links += links.length;
      ctx.summary.push({
        code: block.code,
        title: block.title,
        type: block.typeLabel,
        status: block.stateLabel,
        plannedMethod: row.plannedVerificationMethod || null,
        up: up.map((x) => x.node.text_id),
        down: down.map((x) => x.node.text_id),
        tests: testList.map((x) => `${x.code} (${x.verification || '-'}${x.suspect ? ' / ' + ctx.t.suspect : ''})`),
      });
      await emit(block);
    }
  }
}

/** Faz 1: belge kabindaki gereksinim disi dugumun yazdirilabilir blogu. */
function structuralBlock(entry, ctx, tests, addressed = new Map(), lastRuns = new Map()) {
  if (entry.kind === 'heading')
    return { kind: 'heading', number: entry.number, depth: entry.depth, title: entry.node.title, key: entry.key };
  if (entry.kind === 'text' || entry.kind === 'clause') {
    const description = exportRichText(entry.body, ctx);
    if (!description.blocks.length) return null;
    return { kind: 'text', depth: entry.depth, clauseNo: entry.clauseNo || '', description };
  }
  if (entry.kind === 'testItem') {
    const tc = tests.get(entry.testCaseId);
    if (!tc) return null;
    ctx.stats.tests += 1;
    const run = lastRuns.get(entry.testCaseId) || null;
    const stepResultOf = new Map(
      (Array.isArray(run?.stepResults) ? run.stepResults : []).map((x) => [x?.index, x?.result]),
    );
    const bag = tc.attributes && typeof tc.attributes === 'object' ? tc.attributes : {};
    const attributes = [];
    for (const def of ctx.testAttrDefs || []) {
      const v = attrDisplay(def, bag[def.key], ctx.t);
      if (v === '') continue;
      const seed = TEST_DESCRIPTION_ATTRIBUTES.find((a) => a.key === def.key && a.label === def.label);
      attributes.push([ctx.lang === 'en' && seed ? TEST_DESCRIPTION_ATTRIBUTE_EN[def.key] : def.label || def.key, v]);
    }
    return {
      kind: 'testItem',
      depth: entry.depth,
      code: tc.text_id,
      title: tc.title || '',
      method: tc.verificationMethod || '',
      verification: enumLabel('testVerdict', tc.verificationStatus || '', ctx.lang),
      approval: enumLabel('approval', tc.approvalStatus || '', ctx.lang),
      testCaseId: entry.testCaseId,
      description: exportRichText(tc.description, ctx),
      preconditions: String(tc.preconditions || '').trim(),
      steps: (Array.isArray(tc.steps) ? tc.steps : [])
        .map((step, index) => ({
          action: String(step?.action || '').trim(),
          expected: String(step?.expected || '').trim(),
          // "Son Sonuç": yalnız geçerli (bayat olmayan) koşum varsa; adım kaydı yoksa Koşulmadı, koşum yoksa null.
          // Yalniz kosumda KAYDEDILMIS adim sonucu yazilir; adim sonucu girilmemis gecerli
          // kosum "Kosulmadi" diye gosterilmez (hucre "—" kalir).
          lastResult: run ? stepResultOf.get(index) || null : null,
        }))
        .filter((step) => step.action || step.expected),
      attributes,
      addressed: addressed.get(entry.testCaseId) || [],
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
//  DOCX
// ---------------------------------------------------------------------------
const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
export const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const CONTENT_W = 9638; // A4, 2 cm kenar boslugu (twips)

const esc = xmlEscape;
const wrun = (text, rPr = '', compact = false) => {
  const value = esc(text);
  // Yalnız düz hücre metninde, XML temizliğinden sonra boşluk kaybı riski yoksa kısalt.
  const preserve = !compact || /^\s|\s$| {2}|[^\S ]/u.test(value);
  const wt = preserve ? `<w:t xml:space="preserve">${value}</w:t>` : `<w:t>${value}</w:t>`;
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${wt}</w:r>`;
};
const wpara = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const pStyle = (id) => `<w:pStyle w:val="${id}"/>`;

export function docxCell(width, content, { shade, bold, style = 'Cell' } = {}) {
  const text = Array.isArray(content) ? content : [content];
  const paras = text
    .map((c) => wpara(c === '' || c == null ? '' : wrun(String(c), bold ? '<w:b/>' : '', true), pStyle(style)))
    .join('');
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>` +
    (shade ? `<w:shd w:val="clear" w:fill="${shade}"/>` : '') +
    `</w:tcPr>${paras}</w:tc>`
  );
}

/** rows: dizi satir; satir: dizi hucre ({v, shade, bold} veya duz deger). */
export function* docxTableParts(widths, rows, { headerRow = false, style = 'Cell', maxRows = Infinity } = {}) {
  const open =
    `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>` +
    '<w:tblLayout w:type="fixed"/></w:tblPr>' +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const close = `</w:tbl>${wpara('', pStyle('Spacer'))}`;
  yield open;
  let isHead = headerRow;
  let rowCount = 0;
  for (const cells of rows) {
    if (rowCount === maxRows) {
      yield close;
      yield open;
      rowCount = 0;
    }
    let xml = isHead ? '<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' : '<w:tr>';
    cells.forEach((c, ci) => {
      const spec = c && typeof c === 'object' && !Array.isArray(c) ? c : { v: c };
      xml += docxCell(widths[ci], spec.v, {
        shade: spec.shade || (isHead ? 'D9E2F3' : undefined),
        bold: spec.bold || isHead,
        style,
      });
    });
    yield xml + '</w:tr>';
    rowCount++;
    isHead = false;
  }
  yield close;
}

export function docxTable(widths, rows, options) {
  return [...docxTableParts(widths, rows, options)].join('');
}

export const LABEL_SHADE = 'EDEDED';

/** Ozet tablosu sutunlari (include bayraklarina gore). */
export function summaryColumns(ctx) {
  const { t, include } = ctx;
  const cap = (list) => (list.length > 12 ? `${list.slice(0, 12).join(', ')} +${list.length - 12}` : list.join(', '));
  const cols = [
    { head: t.code, w: 1700, get: (s) => s.code },
    { head: t.title, w: 2600, get: (s) => s.title },
    { head: t.type, w: 1300, get: (s) => s.type },
  ];
  if (include.has('links')) {
    cols.push({ head: t.upstream, w: 1500, get: (s) => cap(s.up) || t.none });
    cols.push({ head: t.downstream, w: 1500, get: (s) => cap(s.down) || t.none });
  }
  if (include.has('tests'))
    cols.push({ head: t.tests_s, w: 2200, get: (s) => (s.tests.length ? cap(s.tests) : t.noTest) });
  // Genislikleri CONTENT_W'ye olcekle
  const total = cols.reduce((a, c) => a + c.w, 0);
  let used = 0;
  cols.forEach((c, i) => {
    c.w = i === cols.length - 1 ? CONTENT_W - used : Math.floor((c.w * CONTENT_W) / total);
    used += c.w;
  });
  return cols;
}

/** Adımın "Son Sonuç" hücresi: geçerli koşum yoksa (ya da bayatsa) "—". */
const stepResultLabel = (step, t) => (step.lastResult ? t.stepResults[step.lastResult] || step.lastResult : t.none);

/**
 * Test maddesinin "nasıl yapılır" bölümü: tanım, ön koşullar, adreslenen
 * gereksinimler ve adım tablosu. Boş alan yazılmaz; hiçbiri yoksa boş döner.
 */
export function docxTestDetails(block, media, t) {
  let out = '';
  if (block.description?.blocks?.length) out += docxDescription(block.description, media, t);
  if (block.preconditions) {
    out += wpara(wrun(t.preconditions, '<w:b/>'), pStyle('Label'));
    for (const line of block.preconditions.split(/\r?\n/)) if (line.trim()) out += wpara(wrun(line.trim()));
  }
  if (block.addressed?.length)
    out += wpara(wrun(t.addressed, '<w:b/>'), pStyle('Label')) + wpara(wrun(block.addressed.join(', ')));
  for (const [label, value] of block.attributes || []) {
    out += wpara(wrun(label, '<w:b/>'), pStyle('Label'));
    for (const line of String(value).split(/\r?\n/)) if (line.trim()) out += wpara(wrun(line.trim()));
  }
  if (block.steps?.length)
    out +=
      wpara(wrun(t.procedure, '<w:b/>'), pStyle('Label')) +
      docxTable(
        [800, 3500, 3438, 1900],
        [
          [t.stepNo, t.stepAction, t.stepExpected, t.stepLastResult],
          ...block.steps.map((step, index) => [
            String(index + 1),
            step.action,
            step.expected,
            stepResultLabel(step, t),
          ]),
        ],
        { headerRow: true },
      );
  return out;
}

export function docxDescription(desc, media, t, opts = {}) {
  let xml = docxBlocks(desc, media, t, opts);
  if (desc.truncated) xml += wpara(wrun(t.truncated, '<w:i/>'), pStyle(opts.style || 'Body'));
  return xml;
}

export function docxRequirement(block, media, t, tocId, { asItem = false } = {}) {
  const level = Math.min(block.depth + 1, 9);
  const heading = asItem
    ? `${block.code}${block.title ? ` — ${block.title}` : ''}`
    : `${block.number}  ${block.code}${block.title ? ` — ${block.title}` : ''}`;
  let xml = asItem
    ? wpara(wrun(heading, '<w:b/>'), pStyle('Label'))
    : wpara(
        `<w:bookmarkStart w:id="${tocId}" w:name="_Toc${tocId}"/>${wrun(heading)}<w:bookmarkEnd w:id="${tocId}"/>`,
        pStyle(`Heading${level}`),
      );

  // Ozellik izgarasi: 4 sutun (etiket, deger, etiket, deger)
  const f = block.fields;
  const grid = [];
  for (let i = 0; i < f.length; i += 2) {
    const a = f[i];
    const b = f[i + 1];
    grid.push([
      { v: a[0], shade: LABEL_SHADE, bold: true },
      a[1],
      b ? { v: b[0], shade: LABEL_SHADE, bold: true } : '',
      b ? b[1] : '',
    ]);
  }
  xml += docxTable([1500, 3319, 1500, 3319], grid);

  if (block.description.blocks.length) {
    xml += wpara(wrun(t.description, '<w:b/>'), pStyle('Label'));
    xml += docxDescription(block.description, media, t);
  }
  if (block.attributes.length) {
    xml += wpara(wrun(t.attributes, '<w:b/>'), pStyle('Label'));
    xml += docxTable(
      [2800, 6838],
      block.attributes.map(([k, v]) => [{ v: k, shade: LABEL_SHADE, bold: true }, v]),
    );
  }
  if (block.tests.length) {
    xml += wpara(wrun(t.tests, '<w:b/>'), pStyle('Label'));
    xml += docxTable(
      [1700, 3138, 1400, 1700, 1700],
      [
        [t.code, t.title, t.method, t.verification, t.approval],
        ...block.tests.map((x) => [
          x.code,
          x.title,
          x.method,
          x.suspect ? `${x.verification} (${t.suspect})` : x.verification,
          x.approval,
        ]),
      ],
      { headerRow: true },
    );
  }
  if (block.links.length) {
    xml += wpara(wrun(t.links, '<w:b/>'), pStyle('Label'));
    xml += docxTable(
      [1500, 2200, 5938],
      [
        [t.direction, t.code, t.title],
        ...block.links.map((x) => [
          x.dir === 'up' ? t.upstream : t.downstream,
          x.suspect ? `${x.code} (${t.suspect})` : x.code,
          x.title,
        ]),
      ],
      { headerRow: true },
    );
  }
  if (block.history.length) {
    xml += wpara(wrun(t.history, '<w:b/>'), pStyle('Label'));
    xml += docxTable(
      [1200, 2600, 3238, 2600],
      [
        [t.version, t.changedAt, t.changedBy, t.status],
        ...block.history.map((h) => [`v${h.version}`, h.at, h.by, h.status]),
      ],
      { headerRow: true },
    );
  }
  return xml;
}

/** Faz 1: belge kabi modunda baslik / metin / test maddesi (DOCX). */
export function docxStructural(block, media, t, tocId) {
  if (block.kind === 'heading') {
    const level = Math.min(block.depth + 1, 9);
    return wpara(
      `<w:bookmarkStart w:id="${tocId}" w:name="_Toc${tocId}"/>${wrun(`${block.number}  ${block.title}`)}<w:bookmarkEnd w:id="${tocId}"/>`,
      pStyle(`Heading${level}`),
    );
  }
  if (block.kind === 'text')
    return (
      (block.clauseNo ? wpara(wrun(block.clauseNo, '<w:b/>'), pStyle('Label')) : '') +
      docxDescription(block.description, media, t)
    );
  if (block.kind === 'testItem')
    return (
      wpara(wrun(`${block.code}${block.title ? ` — ${block.title}` : ''}`, '<w:b/>'), pStyle('Label')) +
      docxTable(
        [2400, 2400, 2400, 2438],
        [
          [t.method, t.verification, t.approval, ''],
          [block.method, block.verification, block.approval, ''],
        ],
        { headerRow: true },
      ) +
      docxTestDetails(block, media, t)
    );
  return '';
}

export const STYLES_XML = (() => {
  const headingStyles = [];
  const sizes = [32, 28, 26, 24, 24, 22, 22, 22, 22];
  for (let i = 1; i <= 9; i++) {
    headingStyles.push(
      `<w:style w:type="paragraph" w:styleId="Heading${i}"><w:name w:val="heading ${i}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>` +
        `<w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${i === 1 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${i - 1}"/></w:pPr>` +
        `<w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="${sizes[i - 1]}"/></w:rPr></w:style>`,
    );
  }
  const tocStyles = [];
  for (let i = 1; i <= TOC_DEPTH; i++) {
    tocStyles.push(
      `<w:style w:type="paragraph" w:styleId="TOC${i}"><w:name w:val="toc ${i}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/>` +
        `<w:pPr><w:spacing w:after="40"/><w:ind w:left="${(i - 1) * 220}"/></w:pPr></w:style>`,
    );
  }
  return (
    `${XML_DECL}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="tr-TR" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:tblPr><w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`)
      .join('') +
    '</w:tblBorders></w:tblPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="2400" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="56"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="720"/><w:jc w:val="center"/></w:pPr><w:rPr><w:color w:val="595959"/><w:sz w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="39"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="160"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body Text"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Label"><w:name w:val="Label"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="80" w:after="40"/></w:pPr><w:rPr><w:color w:val="404040"/><w:sz w:val="19"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Cell"><w:name w:val="Table Cell"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Spacer"><w:name w:val="Spacer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="120" w:lineRule="exact"/></w:pPr><w:rPr><w:sz w:val="4"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="C00000"/><w:sz w:val="18"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>' +
    headingStyles.join('') +
    tocStyles.join('') +
    '</w:styles>'
  );
})();

export const NUMBERING_XML =
  `${XML_DECL}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
  '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' +
  Array.from(
    { length: 9 },
    (_, i) =>
      `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${['•', '–', '▪'][i % 3]}"/><w:lvlJc w:val="left"/>` +
      `<w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="260"/></w:pPr></w:lvl>`,
  ).join('') +
  '</w:abstractNum><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>';

export const SETTINGS_XML =
  `${XML_DECL}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
  '<w:defaultTabStop w:val="720"/><w:updateFields w:val="true"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>';

export function headerXml(t, marking) {
  return `${XML_DECL}<w:hdr ${W_NS}>${wpara(wrun(markText(t, marking)), pStyle('Header'))}</w:hdr>`;
}

export function footerXml(t, marking) {
  const fld = (instr) =>
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  return (
    `${XML_DECL}<w:ftr ${W_NS}>` +
    wpara(wrun(markText(t, marking), '<w:b/><w:color w:val="C00000"/>'), pStyle('Footer')) +
    wpara(`${wrun(`${t.page} `)}${fld('PAGE')}${wrun(` ${t.of} `)}${fld('NUMPAGES')}`, pStyle('Footer')) +
    '</w:ftr>'
  );
}

const CONTENT_TYPES_XML =
  `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
  '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
  '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
  '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
  '</Types>';

const ROOT_RELS_XML =
  `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
  '</Relationships>';

function documentRelsXml(media) {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return (
    `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rIdNumbering" Type="${R}/numbering" Target="numbering.xml"/>` +
    `<Relationship Id="rIdSettings" Type="${R}/settings" Target="settings.xml"/>` +
    `<Relationship Id="rIdHeader1" Type="${R}/header" Target="header1.xml"/>` +
    `<Relationship Id="rIdFooter1" Type="${R}/footer" Target="footer1.xml"/>` +
    media.list.map((m) => `<Relationship Id="${m.rid}" Type="${R}/image" Target="media/${m.name}"/>`).join('') +
    '</Relationships>'
  );
}

/** Tamponlu yazici: kucuk dizgileri ~64 KB'a biriktirip yazar. */
export function bufferedWriter(write) {
  let buf = '';
  return {
    async w(s) {
      buf += s;
      if (buf.length >= 65536) {
        const chunk = buf;
        buf = '';
        await write(chunk);
      }
    },
    async flush() {
      if (buf) {
        const chunk = buf;
        buf = '';
        await write(chunk);
      }
    },
  };
}

async function writeDocx(res, ctx, editorSource = false) {
  const { t, ordered, marking, meta } = ctx;
  const media = wordMedia(ctx);
  const zip = new ZipStreamWriter(res);

  await zip.addFile('[Content_Types].xml', CONTENT_TYPES_XML);
  await zip.addFile('_rels/.rels', ROOT_RELS_XML);

  await zip.addEntry('word/document.xml', async (write) => {
    const out = bufferedWriter(write);
    await out.w(`${XML_DECL}<w:document ${W_NS}><w:body>`);

    // A working copy must not turn report metadata into editable paragraphs.
    if (!editorSource) {
      // --- Kapak sayfasi ---------------------------------------------------
      await out.w(wpara(wrun(meta.projectName), pStyle('Title')));
      await out.w(wpara(wrun(meta.docTitle || t.docTitle), pStyle('Subtitle')));
      const infoRows = [
        [t.date, meta.date],
        [t.author, meta.author],
        [t.baseline, meta.baselineLabel || t.live],
        [t.scope, meta.scopeText],
        [t.marking, markLabel(t, marking)],
        [t.content, `${meta.requirementCount ?? ordered.length} ${t.reqCount}`],
      ].map(([k, v]) => [{ v: k, shade: LABEL_SHADE, bold: true }, v]);
      await out.w(docxTable([2600, 7038], infoRows));
      if (meta.signatures?.length) {
        await out.w(wpara(wrun(t.signatures), pStyle('Heading1')));
        const head = [t.sigMeaning, t.sigName, t.sigDecision, t.sigDate, t.sigHash].map((v) => ({
          v,
          shade: LABEL_SHADE,
          bold: true,
        }));
        await out.w(docxTable([1700, 2200, 2300, 1700, 1738], [head, ...signatureTableRows(t, meta.signatures)]));
      }
      await out.w('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');

      // --- Icindekiler (statik sonuc + guncellenebilir TOC alani) -----------
      await out.w(wpara(wrun(t.toc), pStyle('TOCHeading')));
      const tocEntries = ordered
        .map((e, i) => ({ e, id: i + 1 }))
        .filter(({ e }) => e.depth < TOC_DEPTH && (!ctx.documentMode || e.kind === 'heading'));
      const tocLine = (e, id) =>
        `<w:hyperlink w:anchor="_Toc${id}" w:history="1">${wrun(
          e.kind === 'heading'
            ? `${e.number}  ${e.node.title}`
            : `${e.number}  ${e.node.text_id}${e.node.title ? ` — ${e.node.title}` : ''}`,
        )}</w:hyperlink>`;
      const fieldBegin =
        '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
        `<w:r><w:instrText xml:space="preserve"> TOC \\o "1-${TOC_DEPTH}" \\h \\z \\u </w:instrText></w:r>` +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
      if (tocEntries.length === 0) {
        await out.w(wpara(`${fieldBegin}<w:r><w:fldChar w:fldCharType="end"/></w:r>`));
      } else {
        for (let i = 0; i < tocEntries.length; i++) {
          const { e, id } = tocEntries[i];
          await out.w(
            wpara(`${i === 0 ? fieldBegin : ''}${tocLine(e, id)}`, pStyle(`TOC${Math.min(e.depth + 1, TOC_DEPTH)}`)),
          );
        }
        await out.w(wpara('<w:r><w:fldChar w:fldCharType="end"/></w:r>'));
      }
      await out.w('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }
    // --- Govde -------------------------------------------------------------
    let seq = 0;
    await forEachBlock({
      source: ctx.source,
      ordered,
      ctx,
      emit: async (block) => {
        seq += 1;
        const tocId = ctx.tocIdOf.get(block.key ?? block.number) ?? 100000 + seq;
        if (block.kind) await out.w(docxStructural(block, media, t, tocId));
        else await out.w(docxRequirement(block, media, t, tocId, { asItem: ctx.documentMode }));
      },
    });

    if (!editorSource) {
      await out.w(lossParagraph(ctx));
      // --- Izlenebilirlik ozeti ----------------------------------------------
      await out.w(wpara(wrun(t.summary), pStyle('Heading1')));
      const cols = summaryColumns(ctx);
      const widths = cols.map((c) => c.w);
      await out.w(
        `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${CONTENT_W}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>` +
          `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`,
      );
      const rowXml = (cells, isHead) =>
        `<w:tr><w:trPr><w:cantSplit/>${isHead ? '<w:tblHeader/>' : ''}</w:trPr>${cells
          .map((c, i) => docxCell(widths[i], c, { shade: isHead ? 'D9E2F3' : undefined, bold: isHead }))
          .join('')}</w:tr>`;
      await out.w(
        rowXml(
          cols.map((c) => c.head),
          true,
        ),
      );
      for (const s of ctx.summary)
        await out.w(
          rowXml(
            cols.map((c) => c.get(s)),
            false,
          ),
        );
      await out.w(`</w:tbl>${wpara('', pStyle('Spacer'))}`);
    }
    // --- Bolum ozellikleri: A4, ust/alt bilgi ------------------------------
    await out.w(
      '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader1"/><w:footerReference w:type="default" r:id="rIdFooter1"/>' +
        '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1418" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>',
    );
    await out.w('</w:body></w:document>');
    await out.flush();
  });

  await zip.addFile('word/_rels/document.xml.rels', documentRelsXml(media));
  await zip.addFile('word/styles.xml', STYLES_XML);
  await zip.addFile('word/numbering.xml', NUMBERING_XML);
  await zip.addFile('word/settings.xml', SETTINGS_XML);
  await zip.addFile('word/header1.xml', headerXml(t, marking));
  await zip.addFile('word/footer1.xml', footerXml(t, marking));
  await zip.addFile(
    'docProps/core.xml',
    `${XML_DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${esc(`${meta.projectName} — ${meta.docTitle || t.docTitle}`)}</dc:title><dc:creator>${esc(meta.author)}</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${meta.iso}</dcterms:created></cp:coreProperties>`,
  );
  await zip.addFile(
    'docProps/app.xml',
    `${XML_DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>GITSIS</Application></Properties>`,
  );
  for (const m of media.list) await zip.addFile(`word/media/${m.name}`, m.img.data);
  ctx.stats.images = media.list.length;
  ctx.stats.drawings = media.drawingCount || 0;
  // Yanit route'ta, EXPORT denetim satiri yazildiktan SONRA kapatilir.
  await zip.finish({ endStream: false });
}

// ---------------------------------------------------------------------------
//  HTML (tek dosya, yazdirmaya hazir)
// ---------------------------------------------------------------------------
// eslint-disable-next-line no-control-regex
const HTML_BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
const escHtml = (s) =>
  String(s ?? '')
    .replace(HTML_BAD, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const HTML_CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{font:11pt/1.45 Calibri,Arial,sans-serif;color:#111;margin:0;padding:24px 32px 60px;background:#fff}
.mark{position:fixed;left:0;right:0;text-align:center;color:#c00000;font-weight:700;font-size:9pt;letter-spacing:.04em}
.mark.top{top:0;padding:6px 0}.mark.bottom{bottom:0;padding:6px 0}
h1,h2,h3,h4,h5,h6{color:#1f3864;margin:1.1em 0 .3em;break-after:avoid}
h1{font-size:17pt}h2{font-size:14pt}h3{font-size:12.5pt}h4,h5,h6{font-size:11.5pt}
.cover{min-height:80vh;text-align:center;break-after:page}
.cover h1.title{font-size:30pt;margin-top:18vh}
.cover .subtitle{font-size:16pt;color:#595959;margin-bottom:48px}
table{border-collapse:collapse;width:100%;margin:.3em 0 .8em;font-size:9.5pt;break-inside:auto}
th,td{border:1px solid #a6a6a6;padding:3px 6px;text-align:left;vertical-align:top}
th,td.k{background:#ededed;font-weight:700}
table.rt{width:auto;max-width:100%}table.rt caption{caption-side:top;font-style:italic;text-align:left;padding:2px 0}
.desc blockquote{margin:.3em 0 .3em 1.2em;padding-left:.6em;border-left:3px solid #bfbfbf}
.ref{color:#1f4e79}.ref-unavailable{color:#808080;font-style:italic}.ext-link{color:#1f4e79;text-decoration:underline}.ext-url{color:#595959;font-size:9pt}
thead th{background:#d9e2f3}
.cover table{width:70%;margin:0 auto;text-align:left}
.label{font-weight:700;color:#404040;font-size:10pt;margin:.6em 0 .2em;break-after:avoid}
.req{break-inside:auto}
.desc p{margin:.15em 0}
.desc .li{margin:.1em 0}
.desc img{max-width:100%;height:auto}
.toc{break-after:page}
.toc ul{list-style:none;margin:0;padding:0}
.toc li{margin:2px 0}
.toc a{color:inherit;text-decoration:none}
.sus{color:#b45309}
.hint{color:#666;font-size:9pt}
@page{size:A4;margin:20mm 15mm 20mm 15mm}
@media print{
  body{padding:0}
  .hint{display:none}
  a{color:inherit}
  tr{break-inside:avoid}
  thead{display:table-header-group}
}
`;

function htmlTestDetails(block, t) {
  let out = '';
  if (block.description?.blocks?.length)
    out += `<div class="desc">${htmlBlocks(block.description, ctxHtmlOpts(block))}</div>`;
  if (block.preconditions)
    out += `<div class="label">${escHtml(t.preconditions)}</div>${block.preconditions
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => `<p>${escHtml(line.trim())}</p>`)
      .join('')}`;
  if (block.addressed?.length)
    out += `<div class="label">${escHtml(t.addressed)}</div><p>${escHtml(block.addressed.join(', '))}</p>`;
  for (const [label, value] of block.attributes || [])
    out += `<div class="label">${escHtml(label)}</div>${String(value)
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => `<p>${escHtml(line.trim())}</p>`)
      .join('')}`;
  if (block.steps?.length)
    out += `<div class="label">${escHtml(t.procedure)}</div>${htmlTable(
      [t.stepNo, t.stepAction, t.stepExpected, t.stepLastResult],
      block.steps.map((step, index) => [String(index + 1), step.action, step.expected, stepResultLabel(step, t)]),
    )}`;
  return out;
}

function htmlTable(head, rows, { keyCol = false } = {}) {
  let h = '<table>';
  if (head) h += `<thead><tr>${head.map((c) => `<th>${escHtml(c)}</th>`).join('')}</tr></thead>`;
  h += '<tbody>';
  for (const r of rows) {
    h += `<tr>${r.map((c, i) => `<${keyCol && i % 2 === 0 ? 'td class="k"' : 'td'}>${escHtml(c)}</td>`).join('')}</tr>`;
  }
  return `${h}</tbody></table>`;
}

const ctxHtmlOpts = (block) => block._htmlOpts || {};

function htmlStructural(block, t, anchor) {
  if (block.kind === 'heading') {
    const level = Math.min(block.depth + 1, 6);
    return `<h${level} id="${anchor}">${escHtml(block.number)}&nbsp; ${escHtml(block.title)}</h${level}>`;
  }
  if (block.kind === 'text') {
    return `<div class="desc">${htmlBlocks(block.description, ctxHtmlOpts(block))}</div>`;
  }
  if (block.kind === 'testItem')
    return `<section class="req"><div class="label">${escHtml(block.code)}${block.title ? ` — ${escHtml(block.title)}` : ''}</div>${htmlTable(
      [t.method, t.verification, t.approval],
      [[block.method, block.verification, block.approval]],
    )}${htmlTestDetails(block, t)}</section>`;
  return '';
}

function htmlRequirement(block, t, anchor, { asItem = false } = {}) {
  const level = Math.min(block.depth + 2, 6);
  let h = asItem
    ? `<section class="req"><div class="label" id="${anchor}"><b>${escHtml(block.code)}${block.title ? ` — ${escHtml(block.title)}` : ''}</b></div>`
    : `<section class="req"><h${level} id="${anchor}">${escHtml(block.number)}&nbsp; ${escHtml(block.code)}${block.title ? ` — ${escHtml(block.title)}` : ''}</h${level}>`;
  const f = block.fields;
  const grid = [];
  for (let i = 0; i < f.length; i += 2) {
    const a = f[i];
    const b = f[i + 1];
    grid.push([a[0], a[1], b ? b[0] : '', b ? b[1] : '']);
  }
  h += htmlTable(null, grid, { keyCol: true });
  if (block.description.blocks.length) {
    h += `<div class="label">${escHtml(t.description)}</div><div class="desc">`;
    h += htmlBlocks(block.description, ctxHtmlOpts(block));
    if (block.description.truncated) h += `<p><i>${escHtml(t.truncated)}</i></p>`;
    h += '</div>';
  }
  if (block.attributes.length) {
    h += `<div class="label">${escHtml(t.attributes)}</div>${htmlTable(null, block.attributes, { keyCol: true })}`;
  }
  if (block.tests.length) {
    h += `<div class="label">${escHtml(t.tests)}</div>${htmlTable(
      [t.code, t.title, t.method, t.verification, t.approval],
      block.tests.map((x) => [
        x.code,
        x.title,
        x.method,
        x.suspect ? `${x.verification} (${t.suspect})` : x.verification,
        x.approval,
      ]),
    )}`;
  }
  if (block.links.length) {
    h += `<div class="label">${escHtml(t.links)}</div>${htmlTable(
      [t.direction, t.code, t.title],
      block.links.map((x) => [
        x.dir === 'up' ? t.upstream : t.downstream,
        x.suspect ? `${x.code} (${t.suspect})` : x.code,
        x.title,
      ]),
    )}`;
  }
  if (block.history.length) {
    h += `<div class="label">${escHtml(t.history)}</div>${htmlTable(
      [t.version, t.changedAt, t.changedBy, t.status],
      block.history.map((x) => [`v${x.version}`, x.at, x.by, x.status]),
    )}`;
  }
  return `${h}</section>`;
}

async function writeHtml(res, ctx) {
  const { t, ordered, marking, meta } = ctx;
  const write = async (s) => {
    if (!res.write(s)) await new Promise((resolve) => res.once('drain', resolve));
  };
  const out = bufferedWriter(write);
  const mk = escHtml(markText(t, marking));
  await out.w(
    `<!doctype html><html lang="${ctx.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>${escHtml(`${meta.projectName} — ${meta.docTitle || t.docTitle}`)}</title><style>${HTML_CSS}</style></head><body>` +
      `<div class="mark top">${mk}</div><div class="mark bottom">${mk}</div>`,
  );
  await out.w(
    `<div class="hint">${escHtml(t.printHint)}</div>` +
      `<section class="cover"><h1 class="title">${escHtml(meta.projectName)}</h1><div class="subtitle">${escHtml(meta.docTitle || t.docTitle)}</div>` +
      htmlTable(
        null,
        [
          [t.date, meta.date],
          [t.author, meta.author],
          [t.baseline, meta.baselineLabel || t.live],
          [t.scope, meta.scopeText],
          [t.marking, markLabel(t, marking)],
          [t.content, `${meta.requirementCount ?? ordered.length} ${t.reqCount}`],
        ],
        { keyCol: true },
      ) +
      (meta.signatures?.length
        ? `<h2>${escHtml(t.signatures)}</h2>` +
          htmlTable(
            [t.sigMeaning, t.sigName, t.sigDecision, t.sigDate, t.sigHash],
            signatureTableRows(t, meta.signatures),
          )
        : '') +
      '</section>',
  );
  await out.w(`<nav class="toc"><h1>${escHtml(t.toc)}</h1><ul>`);
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i];
    if (e.depth >= TOC_DEPTH || (ctx.documentMode && e.kind !== 'heading')) continue;
    const label =
      e.kind === 'heading'
        ? escHtml(e.node.title)
        : `${escHtml(e.node.text_id)}${e.node.title ? ` — ${escHtml(e.node.title)}` : ''}`;
    await out.w(
      `<li style="margin-left:${e.depth * 1.2}em"><a href="#r${i + 1}">${escHtml(e.number)}&nbsp; ${label}</a></li>`,
    );
  }
  await out.w('</ul></nav>');

  await forEachBlock({
    source: ctx.source,
    ordered,
    ctx,
    emit: async (block) => {
      const anchor = `r${ctx.tocIdOf.get(block.key ?? block.number)}`;
      block._htmlOpts = { anchorOf: (id) => ctx.itemAnchor?.get(id) || null };
      if (block.kind) await out.w(htmlStructural(block, t, anchor));
      else await out.w(htmlRequirement(block, t, anchor, { asItem: ctx.documentMode }));
    },
  });

  const cols = summaryColumns(ctx);
  if (lossText(ctx)) await out.w(`<p><strong>${escHtml(lossText(ctx))}</strong></p>`);
  await out.w(`<section><h1>${escHtml(t.summary)}</h1>`);
  await out.w(
    htmlTable(
      cols.map((c) => c.head),
      ctx.summary.map((r) => cols.map((c) => c.get(r))),
    ),
  );
  await out.w('</section></body></html>');
  await out.flush();
  // res.end() route'ta: once EXPORT denetim satiri yazilir (istemci yaniti
  // tamamlandiginda satir kesin vardir — eskiden yaris vardi).
}

// ---------------------------------------------------------------------------
//  Yardimcilar
// ---------------------------------------------------------------------------
const TR_ASCII = { İ: 'I', ı: 'i', Ş: 'S', ş: 's', Ğ: 'G', ğ: 'g', Ü: 'U', ü: 'u', Ö: 'O', ö: 'o', Ç: 'C', ç: 'c' };
export function safeFileName(name) {
  // Türkçe harfler önce Latin karşılığına çevrilir ("TİD" → "TID", "Şartname" → "Sartname"); kalan
  // aksanlar NFKD sonrası atılır. Önceden birleşik işaretler alt çizgiye dönüşüyordu ("TI_D").
  const base = String(name || 'project')
    .replace(/[İIıiŞşĞğÜüÖöÇç]/g, (ch) => TR_ASCII[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return base || 'project';
}

export async function writeAudit(pid, req, entry) {
  try {
    await prisma.auditLog.create({
      data: { projectId: pid, action: 'EXPORT', entityType: 'document', actor: req.auth?.userId ?? null, ...entry },
    });
  } catch (e) {
    logger.error('docExport.audit_failed', { err: e });
  }
}

// 5a: belge baseline'inin donmus belge ust verisi + ana hatti (bolum numaralari o anki).
export async function frozenDocument(snapshotId, documentId) {
  const docItem = await prisma.snapshotItem.findFirst({
    where: { snapshotId, entityType: 'document', entityId: documentId },
    select: { data: true },
  });
  if (!docItem) throw bad("Belge bu baseline'da yok.", 404);
  const document = { ...docItem.data, id: documentId };
  if (isNativeOffice(document)) return { document, nodes: [] };
  const rows = await prisma.snapshotItem.findMany({
    where: {
      snapshotId,
      entityType: 'documentNode',
      data: { path: ['documentId'], equals: documentId },
    },
    take: DOC_LIMITS.maxRequirements + 1,
    select: { data: true },
  });
  if (rows.length > DOC_LIMITS.maxRequirements) throw tooBig('Dondurulmuş belge düğüm sınırını aşıyor.');
  const nodes = rows.map((r) => r.data).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return { document, nodes };
}

// 5a: baseline imza tablosu satirlari (imzacilar + atilmis imzalar; gizlilik baseline'dan).
export async function baselineSignatureRows(pid, snapshotId) {
  const [slots, sigs] = await Promise.all([
    prisma.baselineSignatory.findMany({ where: { snapshotId }, orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }] }),
    prisma.baselineSignature.findMany({ where: { snapshotId }, orderBy: { signedAt: 'asc' } }),
  ]);
  const names = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: [...new Set(slots.map((x) => x.userId))] } },
        select: { id: true, name: true },
      })
    ).map((u) => [u.id, u.name]),
  );
  const sigOf = new Map(sigs.map((x) => [`${x.meaning}|${x.signerId}`, x]));
  const out = slots.map((x) => {
    const sig = sigOf.get(`${x.meaning}|${x.userId}`);
    return {
      meaning: x.meaningLabel,
      name: sig?.signerName || names.get(x.userId) || '',
      decision: sig?.decision || null,
      signedAt: sig?.signedAt || null,
      hash: sig?.integrityHash || null,
      comment: sig?.comment || null,
    };
  });
  for (const sig of sigs)
    if (!slots.some((x) => x.meaning === sig.meaning && x.userId === sig.signerId))
      out.push({
        meaning: sig.meaningLabel,
        name: sig.signerName,
        decision: sig.decision,
        signedAt: sig.signedAt,
        hash: sig.integrityHash,
        comment: sig.comment,
      });
  return out;
}

export function signatureTableRows(t, signatures) {
  return signatures.map((x) => [
    x.meaning,
    x.name,
    x.decision ? `${t.sigDecisions[x.decision] || x.decision}${x.comment ? ` — ${x.comment}` : ''}` : t.sigPending,
    x.signedAt ? new Date(x.signedAt).toISOString().replace('T', ' ').slice(0, 16) : '',
    x.hash ? `${x.hash.slice(0, 16)}…` : '',
  ]);
}

export function documentEntries(nodes, skeleton) {
  const byId = new Map(skeleton.map((r) => [r.id, r]));
  const ordered = [];
  nodes.forEach((n, i) => {
    const key = `n${i}`;
    const stub = {
      id: n.id,
      text_id: '',
      title: n.heading || '',
      clearanceLevel: n.clearanceLevel,
      version: n.version,
    };
    if (n.kind === 'requirement') {
      const r = byId.get(n.requirementId);
      if (r) ordered.push({ kind: 'requirement', node: r, depth: n.depth, number: n.sectionNumber, key });
    } else if (n.kind === 'heading')
      ordered.push({ kind: 'heading', node: stub, depth: n.depth, number: n.number, key });
    else if (n.kind === 'testItem')
      ordered.push({
        kind: 'testItem',
        node: stub,
        testCaseId: n.testCaseId,
        depth: n.depth,
        number: n.sectionNumber,
        key,
      });
    else
      ordered.push({
        kind: n.kind,
        node: stub,
        body: n.body,
        clauseNo: n.clauseNo,
        depth: n.depth,
        number: n.sectionNumber,
        key,
      });
  });
  return ordered;
}

export function exportContext({
  pid,
  project,
  docRow,
  q,
  author,
  signatures,
  roundTrip,
  t,
  source,
  skeleton,
  ordered,
  marking,
  attrDefs,
  planRows,
  perms,
}) {
  const idToNode = new Map(skeleton.map((n) => [n.id, n]));
  const tocIdOf = new Map(ordered.map((e, i) => [e.key ?? e.number, i + 1]));
  const now = new Date();
  const rootNode = q.rootId ? idToNode.get(q.rootId) : null;
  const scopeParts = [];
  if (q.types) scopeParts.push(`${t.scopeTypes}: ${[...q.types].join(', ')}`);
  if (rootNode) scopeParts.push(`${t.scopeRoot}: ${rootNode.text_id}`);
  if (docRow) scopeParts.push(`${docRow.code}${docRow.versionLabel ? ` (${docRow.versionLabel})` : ''}`);
  const meta = {
    docTitle: docRow
      ? `${docRow.documentNumber || docRow.code} — ${docRow.title}${docRow.stockNumber ? ` · ${q.lang === 'en' ? 'Stock number' : 'Stok numarası'}: ${docRow.stockNumber}` : ''}`
      : null,
    requirementCount: docRow ? ordered.filter((e) => e.kind === 'requirement').length : undefined,
    projectName: project.name,
    author,
    date: now.toLocaleString(q.lang === 'en' ? 'en-GB' : 'tr-TR', { hour12: false }),
    iso: now.toISOString().replace(/\.\d+Z$/, 'Z'),
    baselineLabel: source.label,
    scopeText: scopeParts.length ? scopeParts.join('; ') : t.scopeAll,
    signatures,
  };

  return {
    roundTrip,
    projectId: pid,
    project,
    docRow,
    q,
    documentMode: Boolean(docRow),
    t,
    lang: q.lang,
    model: currentModel(),
    include: q.include,
    source,
    ordered,
    marking,
    meta,
    attrDefs,
    idToNode,
    tocIdOf,
    summary: [],
    ...(planRows ? { planRows } : {}),
    imageBudget: { count: 0, bytes: 0, maxCount: DOC_LIMITS.maxImageCount, maxBytes: DOC_LIMITS.maxImageBytes },
    stats: { requirements: 0, tests: 0, links: 0, images: 0 },
    // Asama 6: ic atif cozumu (okuma izni) ve HTML capalari.
    perms,
    itemAnchor: new Map(
      ordered
        .filter((e) => !e.kind || e.kind === 'requirement' || e.kind === 'testItem')
        .map((e) => [e.kind === 'testItem' ? e.testCaseId : e.node.id, `r${tocIdOf.get(e.key ?? e.number)}`]),
    ),
  };
}

// Parmak izlerini testRuns.js ile aynı PostgreSQL kurallarıyla, sadece yakalanan
// içerikten hesapla. Hazırlama sırasında eklenen yeni koşum bu dosyaya giremez.
function capturedRuns(tests, runs, db = prisma) {
  const byId = new Map(tests.map((r) => [r.id, r]));
  const byTest = new Map();
  for (const run of runs) {
    if (!byTest.has(run.testCaseId)) byTest.set(run.testCaseId, []);
    byTest.get(run.testCaseId).push(run);
  }
  return async (ids, allAttempts = false) => {
    const input = ids
      .filter((id) => byTest.has(id))
      .map((id) => {
        const { title, description, preconditions, verificationMethod, steps } = byId.get(id);
        return { id, title, description, preconditions, verificationMethod, steps };
      });
    const results = new Map();
    if (!input.length) return allAttempts ? [] : results;
    const hashes = await db.$queryRaw`
      SELECT t.id, ${contentHashSql('t')} AS h, ${legacyContentHashSql('t')} AS lh
      FROM jsonb_to_recordset(${JSON.stringify(input)}::jsonb)
        AS t(id text, title text, description text, preconditions text, "verificationMethod" text, steps jsonb)`;
    if (allAttempts) {
      return hashes
        .flatMap(({ id, h, lh }) =>
          byTest.get(id).map((run) => ({
            ...run,
            executedAt: new Date(run.executedAt),
            current: run.contentHash === h || run.contentHash === lh,
          })),
        )
        .sort((a, b) => a.seq - b.seq);
    }
    for (const { id, h, lh } of hashes) {
      let latest = null;
      for (const run of byTest.get(id)) {
        if (run.contentHash !== h && run.contentHash !== lh) continue;
        if (!latest || run.seq > latest.seq) latest = run;
      }
      if (latest) results.set(id, latest);
    }
    return results;
  };
}

function capturedSource(cap, perms, level, db = prisma) {
  const rows = (kind) => cap.items.filter((it) => it.entityType === kind).map((it) => it.data);
  const skeleton = rows('requirement');
  const tests = rows('testcase');
  const nodes = rows('documentNode').sort((a, b) => a.order - b.order);
  const access = {
    reqTypes: new Set(allowedTypes(perms, 'read', 'requirement')),
    testTypes: new Set(allowedTypes(perms, 'read', 'testcase')),
    level,
    qdms: true,
  };
  const links = rows('link').filter((l) => DOC_LINK_TYPES.includes(l.type));
  for (const link of rows('externalLink')) {
    if (DOC_LINK_TYPES.includes(link.type)) links.push({ ...link, endpoint: frozenEndpoint(link, access) });
  }
  const defs = rows('attributeDef');
  const attributes = (type) => defs.filter((d) => d.entityType === type || d.entityType === 'both');
  const workflows = rows('workflow');
  const lookup = (items, kind) => {
    const readable = kind === 'requirement' ? access.reqTypes : access.testTypes;
    const byId = new Map(items.map((r) => [r.id, r]));
    if (items.some((r) => !readable.has(r.type) || r.clearanceLevel > level))
      throw bad('Belgenin tüm içeriği doğrulanamadı.', 403);
    return async (ids) => {
      const found = new Map();
      for (const id of ids) if (byId.has(id)) found.set(id, byId.get(id));
      return found;
    };
  };
  const source = {
    label: null,
    requirements: lookup(skeleton, 'requirement'),
    tests: lookup(tests, 'testcase'),
    states: (items) => frozenStates(workflows, items),
    testAttributeDefs: () => attributes('testcase'),
    lastRuns: capturedRuns(tests, rows('testRun'), db),
    links(ids) {
      const wanted = new Set(ids);
      return links.filter((l) => wanted.has(l.fromId) || wanted.has(l.toId));
    },
  };
  const ordered = documentEntries(nodes, skeleton);
  if (ordered.length > DOC_LIMITS.maxRequirements || links.length > DOC_LIMITS.maxLinks)
    throw tooBig('Belge Word çıktısı sınırını aşıyor.');
  const testIds = new Set(tests.map((row) => row.id));
  if (ordered.length !== nodes.length || ordered.some((e) => e.kind === 'testItem' && !testIds.has(e.testCaseId)))
    throw bad('Belgenin tüm düğümleri yakalanamadı.', 409);
  return { source, ordered, skeleton, attrDefs: attributes('requirement') };
}

async function capturedPlan(pid, doc, q, templateId) {
  // Dar sütunlu profillerde dahi madde başlığı, gövdesi ve öznitelikleri basılır.
  const options = { layout: 'detailed', include: [...q.include] };
  if (templateId == null || templateId === '') return planTemplatedExport(pid, doc, q, options);
  const missing = () => Object.assign(bad('Şablon sürümü bulunamadı.', 404), { code: 'TEMPLATE_NOT_FOUND' });
  if (typeof templateId !== 'string' || !UUID_RE.test(templateId)) throw missing();
  const template = await prisma.documentTemplate.findFirst({
    where: { id: templateId, projectId: pid, typeKey: doc.typeKey },
  });
  if (!template) throw missing();
  const file = await prisma.projectDocument.findFirst({
    where: { id: template.fileId, projectId: pid },
    select: { content: true, clearanceLevel: true },
  });
  if (!file) throw missing();
  template.clearanceLevel = Math.max(template.clearanceLevel, file.clearanceLevel);
  const docType = await prisma.documentType.findUnique({
    where: { projectId_key: { projectId: pid, key: doc.typeKey } },
  });
  const opts = effectiveOptions(docType?.exportProfile, options);
  q.lang = opts.lang;
  const pkg = await validatedTemplate(Buffer.from(file.content));
  return { pkg, fmt: planFormat(pkg), opts, source: 'uploaded', template, docType };
}

export async function renderCapturedDocx(
  pid,
  { cap, perms, clearanceLevel, wordParticipants, wordPublication },
  templateId,
) {
  const docRow = cap.items.find((it) => it.entityType === 'document' && it.data.root).data;
  const db = wordPublication?.tx || prisma;
  if (
    wordPublication &&
    (!isTdk(wordPublication.cover?.format) ||
      templateId ||
      isNativeOffice(docRow) ||
      wordPublication.flow.documentId !== docRow.id ||
      wordPublication.flow.projectId !== pid)
  )
    throw bad('Konfigürasyon çıktısı için geçersiz kaynak.', 409);
  if (isNativeOffice(docRow)) {
    // This renderer promises DOCX bytes to its caller, even for a captured revision.
    assertOfficeExport({ officeFormat: docRow.euroOfficeFormat, templateId });
    if (
      !isValidClearanceLevel(clearanceLevel) ||
      Math.max(cap.clearance || 1, docRow.clearanceLevel || 1) > clearanceLevel
    )
      throw Object.assign(bad('Doküman onay dosyasının gizlilik derecesini aşıyor.', 409), { code: 'QDMS_INCOMPLETE' });
    const bytes = await readOfficeArtifact(prisma, pid, docRow);
    if (bytes.length > 20 * 1024 * 1024)
      throw Object.assign(tooBig('Doküman 20 MiB sınırını aşıyor.'), { code: 'QDMS_TOO_LARGE' });
    return bytes;
  }
  const project = await db.project.findUnique({
    where: { id: pid },
    select: { id: true, name: true, codePrefix: true, baselineSignatureRoles: true },
  });
  if (!project) throw bad('Proje bulunamadı.', 404);
  const q = parseDocQuery({ documentId: docRow.id, include: 'tests,links,attributes' });
  if (wordPublication) q.template = wordPublication.cover.format;
  const plan = wordPublication
    ? await planTemplatedExport(pid, docRow, q, {}, wordPublication)
    : await capturedPlan(pid, docRow, q, templateId);
  const requiredLevel = Math.max(
    cap.clearance || 1,
    docRow.clearanceLevel || 1,
    plan.template?.clearanceLevel || 1,
    plan.logoLevel || 1,
  );
  if (!isValidClearanceLevel(clearanceLevel) || requiredLevel > clearanceLevel)
    throw Object.assign(bad('Belge veya şablon onay dosyasının gizlilik derecesini aşıyor.', 409), {
      code: 'QDMS_INCOMPLETE',
    });
  // Onaylanan baytlar aynen yayımlanır. Profilde açıkça istenen filigran korunur.
  if (plan.opts.watermark === 'auto') plan.opts.watermark = 'never';
  const data = capturedSource(cap, perms, clearanceLevel, db);
  if (wordPublication) checkTdk(plan.tdk, data.ordered, q, allowedTypes(perms, 'read', 'testcase'));
  const ctx = exportContext({
    ...data,
    pid,
    project,
    docRow,
    q,
    perms,
    t: L[q.lang],
    marking: clearanceLevel,
    author: docRow.ownerName || '',
  });
  ctx.qdms = true;
  ctx.wordParticipants = wordParticipants;
  ctx.wordPublication = wordPublication;
  // Nextcloud taşıyıcısının kabul edeceği boyutu üretim sırasında sınırla.
  const chunks = [];
  let size = 0;
  const sink = {
    write(chunk) {
      size += chunk.length;
      if (size > 20 * 1024 * 1024)
        throw Object.assign(tooBig('Belge 20 MiB sınırını aşıyor.'), { code: 'QDMS_TOO_LARGE' });
      chunks.push(chunk);
      return true;
    },
  };
  await writeTemplatedDocx(sink, ctx, plan);
  return Buffer.concat(chunks, size);
}

// ---------------------------------------------------------------------------
//  Route
// ---------------------------------------------------------------------------
// Akışın başında damga kesinleşir. Harici başlık ve görsel içerebilen gövdelerde
// okuyucunun seviyesi güvenli üst sınırdır. İçeriğin kendisi parça parça okunur.
async function liveExportMarking(pid, ordered, q, initial, reqTypes, testTypes) {
  const ceiling = currentClearance() ?? initial;
  if (initial >= ceiling) return initial;
  if (ordered.some((e) => e.body?.includes('data-'))) return ceiling;
  let level = initial;
  for (const part of chunksOf(ordered, 5000)) {
    const reqIds = part.filter((e) => !e.kind || e.kind === 'requirement').map((e) => e.node.id);
    const testIds = part.filter((e) => e.kind === 'testItem').map((e) => e.testCaseId);
    for (const [model, ids, types] of [
      [prisma.requirement, reqIds, reqTypes],
      [prisma.testCase, testIds, testTypes],
    ]) {
      if (!ids.length) continue;
      const ref = await model.findFirst({
        where: { projectId: pid, id: { in: ids }, type: { in: types }, description: { contains: 'data-' } },
        select: { id: true },
      });
      if (ref) return ceiling;
    }
    const ids = [...(q.include.has('links') ? reqIds : []), ...testIds];
    if (!ids.length) continue;
    const links = await prisma.traceabilityLink.aggregate({
      where: {
        projectId: pid,
        type: { in: DOC_LINK_TYPES },
        OR: [{ fromId: { in: ids } }, { toId: { in: ids } }],
      },
      _max: { clearanceLevel: true },
    });
    level = Math.max(level, links._max.clearanceLevel || 1);
    if (level >= ceiling) break;
  }
  return level;
}

async function sendOfficeDocument(req, res, q, doc, snapshot) {
  const pid = req.params.pid;
  const marking = Math.max(doc.clearanceLevel || 1, snapshot?.clearanceLevel || 1);
  assertClearance(marking);
  const format = assertOfficeExport({
    format: q.format,
    officeFormat: doc.euroOfficeFormat,
    lang: q.lang,
    template: q.template,
    templateId: req.query.templateId,
    roundTrip: req.gitsisRoundTrip || ['1', 'true'].includes(String(req.query.roundTrip)),
  });
  const bytes = await readOfficeArtifact(prisma, pid, doc, q.lang);
  if (format === 'xlsx') await validateOfficeBytes(bytes, format, q.lang);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileBase = `${safeFileName(doc.documentNumber || doc.code)}_${safeFileName(doc.title)}_${stamp}`;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  res.setHeader(
    'Content-Type',
    format === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.${format}"`);
  await writeAudit(pid, req, {
    clearanceLevel: marking,
    entityId: q.baselineId || null,
    field: format,
    newValue: JSON.stringify({
      format,
      documentId: doc.id,
      baselineId: q.baselineId,
      euroOfficeHash: doc.euroOfficeHash,
      marking,
      completed: true,
    }),
    message: `Özgün ${format.toUpperCase()} dosyası dışa aktarıldı.`,
  });
  res.end(bytes);
}

// Always use the current owner, including when the requested file was frozen
// before an ownership transfer. Editor rendering is an internal call only.
async function assertTextExportOwner(req, row, frozen) {
  const projectId = req.params.pid;
  const live = frozen
    ? await prisma.document.findFirst({
        where: { id: row.id, projectId },
        select: { ownerId: true, typeKey: true, euroOfficeHash: true, euroOfficeFormat: true },
      })
    : row;
  if (live?.ownerId && live.ownerId === req.auth?.userId) return;
  const keys = [...new Set([row.typeKey, live?.typeKey].filter(Boolean))];
  if (
    isNativeOffice(row) ||
    isNativeOffice(live) ||
    (keys.length &&
      (await prisma.documentType.findFirst({
        where: { projectId, key: { in: keys }, authoringPurpose: 'text' },
        select: { key: true },
      })))
  ) {
    const message =
      req.query?.lang === 'en'
        ? 'Only the owner can download this document.'
        : 'Serbest dokümanı yalnızca sahibi indirebilir.';
    throw Object.assign(bad(message, 403), { code: 'DOCUMENT_OWNER_ONLY' });
  }
}

export async function exportDocumentHandler(req, res, options = {}) {
  {
    const pid = req.params.pid;
    const q = parseDocQuery(req.query);
    if (q.format === 'xlsx' && !q.documentId && !q.baselineId)
      throw bad(
        q.lang === 'en'
          ? 'Select a document or a document version for XLSX export.'
          : 'XLSX çıktısı için bir doküman veya doküman sürümü seçin.',
      );
    let t = L[q.lang];

    // Izin: `read` bilesen bazinda; yoksa 403.
    const perms = await userPermissions(prisma, req);
    const reqTypes = allowedTypes(perms, 'read', 'requirement');
    if (reqTypes.length === 0) throw bad('Bu işlem için yetkiniz yok.', 403);
    let testTypes = q.include.has('tests') || q.documentId ? allowedTypes(perms, 'read', 'testcase') : [];

    const project = await prisma.project.findUnique({
      where: { id: pid },
      select: { id: true, name: true, codePrefix: true, baselineSignatureRoles: true },
    });
    if (!project) throw bad('Proje bulunamadı.', 404);

    const userRow = req.auth?.userId
      ? await prisma.user.findUnique({ where: { id: req.auth.userId }, select: { name: true, username: true } })
      : null;
    const author = userRow?.name || userRow?.username || 'unknown';

    // Kaynak: canli veri ya da baseline.
    let source;
    let signatures = null;
    if (q.baselineId) {
      const snapshot = await prisma.projectSnapshot.findFirst({
        where: { id: q.baselineId, projectId: pid },
        select: {
          id: true,
          name: true,
          label: true,
          version: true,
          createdAt: true,
          scope: true,
          documentId: true,
          documentIds: true,
          documentVersionLabel: true,
          clearanceLevel: true,
        },
      });
      if (!snapshot) throw bad('Baseline bulunamadı.', 404);
      // 5a: belge baseline'i -> belge kabi modu (donmus ana hat) + imza tablosu.
      let frozenTypes;
      if (snapshot.scope === 'document') {
        if (!q.documentId) q.documentId = snapshot.documentId;
        testTypes = allowedTypes(perms, 'read', 'testcase');
        const ids = Array.isArray(snapshot.documentIds) ? snapshot.documentIds : [snapshot.documentId];
        if (!q.documentId || !ids.includes(q.documentId)) throw bad('Belge bu baseline kapsamında değil.', 400);
        const { assertDocumentSnapshotRead } = await import('./docBaselines.js');
        frozenTypes = await assertDocumentSnapshotRead(req, pid, snapshot.id);
      } else if (q.documentId || q.format === 'xlsx')
        throw bad('Belge kabının çıktısı yalnızca belge baseline üzerinden alınabilir.', 400);
      source = await snapshotSource(pid, snapshot, { reqTypes, testTypes }, frozenTypes);
      if (snapshot.scope === 'document') {
        if (snapshot.documentVersionLabel) source.label = `${snapshot.documentVersionLabel} — ${snapshot.name}`;
      }
    } else {
      source = liveSource(pid, { reqTypes, testTypes });
    }

    // Faz 1 (IP-1.4): belge kabi modu — dugum sirasi, gercek basliklar, metin dugumleri.
    let skeleton;
    let ordered;
    let docRow = null;
    if (q.documentId) {
      let nodes;
      let reqIds;
      if (source.snapshot) {
        // Donmus belge: ust veri ve ana hat baseline'dan (belge sonradan degismis/silinmis olabilir).
        const frozen = await frozenDocument(source.snapshot.id, q.documentId);
        docRow = frozen.document;
        await assertTextExportOwner(req, docRow, true);
        if (isNativeOffice(docRow)) return sendOfficeDocument(req, res, q, docRow, source.snapshot);
        if (q.format === 'xlsx')
          throw bad(
            q.lang === 'en'
              ? 'Table export is available only for the live document.'
              : 'Tablo çıktısı yalnızca canlı dokümandan alınır.',
          );
        signatures = await baselineSignatureRows(pid, source.snapshot.id);
        nodes = frozen.nodes;
        reqIds = nodes.filter((n) => n.requirementId).map((n) => n.requirementId);
        const wanted = new Set(reqIds);
        skeleton = (await source.skeleton()).filter((r) => wanted.has(r.id));
      } else {
        docRow = await prisma.document.findFirst({ where: { id: q.documentId, projectId: pid } });
        if (!docRow) throw bad('Belge bulunamadı.', 404);
        if (!(req.internalExport === true && options.officePreview === true && !isNativeOffice(docRow)))
          await assertTextExportOwner(req, docRow, false);
        if (isNativeOffice(docRow)) return sendOfficeDocument(req, res, q, docRow, null);
        if (q.format === 'xlsx') return exportDocumentTableXlsx(req, res, q);
        // V4: canli cikti belgenin GOSTERILEN surumunu basar (Baseline'dan beri degistiyse 1.1).
        docRow = await (await import('./docBaselines.js')).withEffectiveVersion(pid, docRow);
        nodes = buildOutline(await loadDocumentNodes(req, docRow.id, { withItems: false }));
        reqIds = nodes.filter((n) => n.requirementId).map((n) => n.requirementId);
        skeleton = reqIds.length
          ? await prisma.requirement.findMany({
              where: { projectId: pid, id: { in: reqIds }, type: { in: reqTypes } },
              select: { id: true, parentId: true, text_id: true, title: true, type: true, clearanceLevel: true },
            })
          : [];
      }
      ordered = documentEntries(nodes, skeleton);
    } else {
      skeleton = await source.skeleton();
      ({ ordered } = buildDocumentOrder(skeleton, { types: q.types, rootId: q.rootId }));
    }
    if (ordered.length > DOC_LIMITS.maxRequirements) {
      throw tooBig(
        `Dokumana ${ordered.length} gereksinim girecek; en fazla ${DOC_LIMITS.maxRequirements} desteklenir. types/rootId ile daraltin.`,
      );
    }

    // 7a: belge kabi Word ciktisi sablon motorundan (tipin sablonu ya da yerlesik varsayilan).
    let plan = null;
    // Resolve all live Word downloads, including legacy default/none links,
    // before deciding whether to use the template writer. Round trips have
    // their own annotation format and frozen snapshots must stay independent.
    if (q.format === 'docx' && docRow && !source.snapshot && !req.gitsisRoundTrip) {
      const { readWordCover } = await import('./wordCover.js');
      const { purposeKey } = await readWordCover(prisma, docRow.id);
      if (purposeKey) {
        if (!isTdk(purposeKey) || (isTdk(q.template) && q.template !== purposeKey))
          throw bad('İstenen şablon doküman amacıyla uyuşmuyor.', 422, 'TDK_SOURCE');
        q.template = purposeKey;
      }
    }
    if (q.format === 'docx' && docRow && q.template !== 'none') {
      plan = await planTemplatedExport(pid, docRow, q, req.query);
      if (plan.tdk && !source.snapshot) {
        const { wordCoverState } = await import('./wordCover.js');
        const { view } = await wordCoverState(prisma, req, docRow, { req: reqTypes, test: testTypes });
        if (!view.formats.includes(plan.tdk)) throw bad('Şablon bu doküman için uygun değil.', 422, 'TDK_SOURCE');
      }
      checkTdk(plan.tdk, ordered, q, testTypes, !source.snapshot && plan.wordCover?.purposeKey);
      if (plan.tdk && req.gitsisRoundTrip) throw bad('TDK şablonu ile gidiş-dönüş yapılamaz.');
      t = L[q.lang];
    }
    // 7a (IP-7.8): Word gidis-donus disa aktarimi (roundTrip.js) — kimlik isaretli icerik denetimleri.
    const roundTrip = req.gitsisRoundTrip ? { exportId: randomUUID() } : null;
    if (roundTrip && !plan)
      throw bad('Gidiş-dönüş çıktısı yalnızca belge kabının Word çıktısı olarak alınabilir.', 400);

    // En yuksek gizlilik damgasi: dahil gereksinimler (+ testler icin muhafazakar ust sinir).
    let marking = Math.max(docRow?.clearanceLevel || 1, source.snapshot?.clearanceLevel || 1);
    if (source.snapshot) marking = Math.max(marking, await source.prepareLinks(ordered, q.include, q.lang));
    for (const e of ordered) marking = Math.max(marking, e.node.clearanceLevel || 1);
    if (q.include.has('tests') || ordered.some((e) => e.kind === 'testItem'))
      marking = Math.max(marking, await source.maxTestClearance());
    if (!source.snapshot && !roundTrip)
      marking = await liveExportMarking(pid, ordered, q, marking, reqTypes, testTypes);
    // 7a: yuklenen sablon da ciktiya girer (logo vb.): damga en az sablonun etiketi.
    if (plan?.template) marking = Math.max(marking, plan.template.clearanceLevel || 1);
    if (plan?.logoLevel) marking = Math.max(marking, plan.logoLevel);
    // V4 (karar 8): ana test planinin canli Word ciktisi tum gereksinim belgelerindeki gereksinimlerin
    // yontem tablosunu tasir; damga o satirlari da kapsar. Donmus (Baseline) ciktida tablo belgenin
    // kendi ozetinden gelir (proje geneli tablo Baseline'a girmez).
    let planRows = null;
    // V6 (S7): rol dali yerine tip verisi (featuresOf().wordTable === 'methods'; varsayilan TDAP).
    if (plan && !plan.tdk && wordTableOf(plan.docType) === 'methods' && !source.snapshot) {
      const pv = await planVerificationRows(pid, perms);
      planRows = pv.rows;
      marking = Math.max(marking, pv.marking);
    }
    if (!isValidClearanceLevel(marking)) marking = Math.min(5, Math.max(1, marking));

    const attrDefs = q.include.has('attributes') ? await source.attributeDefs() : [];

    const ctx = exportContext({
      pid,
      project,
      docRow,
      q,
      author,
      signatures,
      roundTrip,
      t,
      source,
      skeleton,
      ordered,
      marking,
      attrDefs,
      planRows,
      perms,
    });
    const stamp = ctx.meta.iso.slice(0, 10);
    const fileBase = plan?.tdk
      ? `${plan.tdk.toUpperCase()}_${safeFileName(docRow.code)}_${stamp}`
      : docRow
        ? `${safeFileName(docRow.documentNumber || docRow.code)}_${safeFileName(docRow.title)}_${stamp}`
        : `Spec_${safeFileName(project.name)}_${stamp}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Classification-Level', String(marking));

    let completed = false;
    try {
      if (q.format === 'docx') {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.docx"`);
        if (plan) res.setHeader('X-Template-Source', plan.source);
        if (roundTrip)
          await prisma.roundTripExport.create({
            data: {
              id: roundTrip.exportId,
              projectId: pid,
              documentId: docRow.id,
              baselineId: q.baselineId || null,
              createdBy: req.auth?.userId ?? null,
              clearanceLevel: marking,
            },
          });
        if (roundTrip)
          await withAccessScope(Math.min(currentClearance() ?? 1, marking), () => writeTemplatedDocx(res, ctx, plan));
        else {
          const { sendReviewedWord } = await import('./wordExportQuality.js');
          await sendReviewedWord(res, ctx, fileBase, (out) =>
            plan
              ? writeTemplatedDocx(out, ctx, plan)
              : writeDocx(out, ctx, req.internalExport === true && req.query.officeSource === '1'),
          );
        }
        if (roundTrip)
          await prisma.roundTripExport.update({
            where: { id: roundTrip.exportId },
            data: { items: ctx.rtItems || [], itemCount: (ctx.rtItems || []).length },
          });
      } else {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        // Savunma: betik/harici kaynak yok; ayrica opak origin (sandbox) — uygulamanin
        // oturum bilgilerine erisemez.
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
        );
        res.setHeader('Content-Disposition', `${q.download ? 'attachment' : 'inline'}; filename="${fileBase}.html"`);
        await writeHtml(res, ctx);
      }
      completed = true;
    } finally {
      await writeAudit(pid, req, {
        clearanceLevel: marking,
        entityId: q.baselineId || null,
        field: q.format,
        newValue: JSON.stringify({
          format: q.format,
          requirements: ctx.stats.requirements,
          tests: ctx.stats.tests,
          links: ctx.stats.links,
          images: ctx.stats.images,
          drawings: ctx.stats.drawings,
          losses: ctx.losses || {},
          marking,
          baselineId: q.baselineId,
          documentId: q.documentId,
          types: q.types ? [...q.types] : null,
          rootId: q.rootId,
          include: [...q.include],
          template: plan
            ? {
                source: plan.source,
                templateId: plan.template?.id ?? null,
                version: plan.template?.version ?? null,
                format: plan.tdk,
              }
            : null,
          watermark: ctx.watermarkApplied || null,
          completed,
        }),
        message: `Belirtim dokümanı dışa aktarıldı (${q.format}${source.label ? `, baseline: ${source.label}` : ''}): ${ctx.stats.requirements} gereksinim, ${ctx.stats.tests} test, ${ctx.stats.links} bağ${completed ? '' : ' [YARIM KALDI]'}.`,
      });
      if (completed && !res.writableEnded) res.end();
    }
  }
}
router.get('/document', wrap(exportDocumentHandler));

export default router;
