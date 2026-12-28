// ============================================================================
//  docExport.js  —  Belirtim DOKUMANI uretimi (DOORS "modul -> dokuman" /
//  Polarion "LiveDoc export" karsiligi).
//
//    GET  /api/projects/:pid/export/document
//    POST /api/projects/:pid/export/document/print
//         Tarayıcıdan yazdırma: PDF yetkisi denetlenir, damga hesaplanır, EXPORT satırı
//         yazılır, sonra basılacak damga döner. Gövde: documentId, baselineId, include, lang.
//         Doküman yerine rootId verilirse gereksinim ağacı yazdırılır (null: bütün proje).
//         Yetki ve satırlar aynı kapsamın HTML çıktısıyla aynıdır.
//
//  Gereksinim agacini (Requirement.parentId) agac sirasiyla, numarali
//  basliklarla gercek bir .docx (WordprocessingML, elle uretilir) ya da tek
//  dosyalik, yazdirmaya hazir HTML olarak akitir.
//
//  Query:
//    format      docx (varsayilan) | html | xlsx (özgün çalışma kitabı veya canlı belge tablosu)
//                | pdf (yalnız doküman; işaretli kopyadan sunucuda üretilir, bkz. sendPdf)
//    print       pdf icin 1 -> yazdırma: denetim satırı field 'print', dosya satır içi
//    types       virgulle gereksinim tipleri (varsayilan: hepsi)
//    rootId      alt agac koku (gereksinim id; kok dahil)
//    include     tests,links,attributes,history (varsayilan: tests,links)
//    baselineId  canli veri yerine o baseline/snapshot'tan uret
//    lang        tr (varsayilan) | en
//    download    html icin 1 -> attachment (varsayilan inline)
//    cover, toc  0 -> kapak veya içindekiler olmadan (yalnız hazır düzenler; şablon belirliyorsa 400)
//    content     1 -> xlsx tablosuna başlık, metin ve tablo satırları da eklenir
//    columns     xlsx tablosunun sütunları (docTableXlsx.TABLE_COLUMNS veya attr:<anahtar>)
//    inspect     rows -> xlsx tablosunun satır sayıları (dosya ve denetim satırı yok)
//    inspect     marking -> dosya ve denetim satiri uretmeden basilacak dereceyi JSON doner
//    documentId Faz 1 (IP-1.4): agac yerine bir BELGE KABININ (Document)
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
import { Prisma } from '@prisma/client';
import { createPrismaClient } from './db.js';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { assertOfficeExport, isNativeOffice, readOfficeArtifact } from './euroOfficeArtifact.js';
import { MAX_OFFICE_BYTES, validateOfficeBytes } from './euroOfficeStorage.js';
import { isValidClearanceLevel } from './constants.js';
import { currentModel, TREE_LINK_TYPE, VERIFICATION_LINK_TYPE } from './dataModel.js';

const DOC_LINK_TYPES = [TREE_LINK_TYPE, VERIFICATION_LINK_TYPE];
import { userPermissions, allowedTypes, permits } from './permissions.js';
import { resolveProjectRole } from './projectRoles.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { assertPdfMarked, markingFailed, stampOffice } from './officeMarking.js';
import { cloneRequestContext, jsonOf, runInternal } from './internalExport.js';
import { APPROVED_STAGES } from './documentStatus.js';
import { ZipStreamWriter } from './zipUtil.js';
import { plannedMethodsLabel } from './chainCommon.js';
import { plainTextOf } from './richText.js';
import { exportRichText, lossParagraph, lossText, recordLoss, wordMedia } from './wordExportQuality.js';
import { buildWorkflowModel, builtinWorkflowsFor, effectiveState } from './workflow.js';
import { docxBlocks, htmlBlocks } from './richRender.js';
import { collectRichRefs, hasUnknownRichData, loadRichContext, richRefsClearance } from './richRefs.js';
import { xmlEscape } from './xlsxStream.js';
import { localDay, localMinute } from './localTime.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { documentTableRows, exportDocumentTableXlsx } from './docTableExport.js';
import { TABLE_COLUMNS } from './docTableXlsx.js';
import { enumLabel, itemTypeLabel } from './reportLabels.js';
import { effectiveStateMap } from './workflowRoutes.js';
import { tadDefs, tadEnglish, withTadDefs, tadValues } from './tadFields.js';
import { itemRichHtml, tadHtml, tadTextKeys } from './tadRich.js';
import { TadWordCell } from './tadWordCell.js';
import {
  contentHashSql,
  legacyContentHashSql,
  contentKeySql,
  runCurrentSql,
  runIsCurrent,
  effectiveResultSql,
  effectiveResult,
} from './testRuns.js';
import { checkTdk, isTdk } from './tdkWord.js';
import { linkedDocuments, referenceTable } from './documentReferences.js';
import {
  appendixMarking,
  appendixRows,
  appendixTable,
  isAppendixHeading,
  prepareAppendixBundle,
} from './appendixExport.js';
import { assertWordPublication } from './wordPublicationValidation.js';
import { sha256, stable } from './docBaselineCapture.js';
import { loadDocumentNodes, buildOutline } from './specDocuments.js';
import {
  effectiveOptions,
  planTemplatedExport,
  planVerificationRows,
  wordHeadingPrefix,
  wordTableOf,
  writeTemplatedDocx,
} from './templateExport.js';
import { planFormat, validatedTemplate } from './docxTemplate.js';
import { documentStatusOf, qdmsGuardOf } from './qdmsGuard.js';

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

const bad = (msg, status = 400, code) => Object.assign(new Error(msg), { status, ...(code ? { code } : {}) });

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
      'X-Template-Version',
    ])
      res.removeHeader(h);
    if (status < 500) return res.status(status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    // `expose`: kullanıcının ne yapacağını bilmesi gereken hizmet hatası (PDF dönüştürme).
    sendServerError(res, 'docExport', e, {
      status,
      ...(e.expose ? { body: { error: e.message, code: e.code } } : {}),
    });
  });

// ---------------------------------------------------------------------------
//  Metinler (tr / en)
// ---------------------------------------------------------------------------
export const L = {
  tr: {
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
    ...MARKS.tr,
  },
  en: {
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
    ...MARKS.en,
  },
};

export { markLabel, markText };

// ---------------------------------------------------------------------------
//  Sorgu ayristirma
// ---------------------------------------------------------------------------
/** Yalnız 0 ve 1 alan sorgu seçeneği. Verilmemişse `fallback`. */
function flagOf(q, name, fallback) {
  const value = q[name] === undefined || q[name] === '' ? fallback : String(q[name]);
  if (value !== '0' && value !== '1') throw bad(`${name} değeri 0 veya 1 olmalıdır.`, 400, 'INVALID_FIELD');
  return value;
}

export function parseDocQuery(q = {}) {
  const format = q.format === undefined ? 'docx' : String(q.format).toLowerCase();
  // XLSX dispatch depends on the selected live or frozen document.
  if (!['docx', 'html', 'xlsx', 'pdf'].includes(format))
    throw bad("format değeri 'docx', 'html', 'xlsx' veya 'pdf' olmalıdır.");

  let types = null;
  if (q.types !== undefined && String(q.types).trim() !== '') {
    types = String(q.types)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const known = currentModel().requirementTypes();
    const unknown = types.filter((x) => !known.includes(x));
    if (unknown.length) throw bad(`Geçersiz gereksinim türü: ${unknown.join(', ')}.`);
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

  // inspect=marking: dosya üretmeden yalnız çıktıya basılacak dereceyi döndürür.
  // inspect=rows: canlı dokümanın Excel tablosunda inecek satır sayıları.
  const inspect = q.inspect === undefined ? null : q.inspect;
  if (inspect !== null && inspect !== 'marking' && inspect !== 'rows')
    throw bad("inspect değeri 'marking' veya 'rows' olmalıdır.");
  if (inspect === 'rows' && (format !== 'xlsx' || !documentId || baselineId))
    throw bad(
      lang === 'en'
        ? 'Row counts are available only for the Excel table of a live document.'
        : 'Satır sayısı yalnızca canlı dokümanın Excel tablosu için alınır.',
    );
  const cover = flagOf(q, 'cover', '1') === '1';
  const toc = flagOf(q, 'toc', '1') === '1';
  const content = flagOf(q, 'content', '0') === '1';
  if (content && format !== 'xlsx') throw bad('content yalnızca Excel tablosunda kullanılır.', 400, 'INVALID_FIELD');
  // Word çıktısının sütunları effectiveOptions içinde denetlenir.
  let columns = null;
  if (format === 'xlsx' && q.columns !== undefined && String(q.columns).trim() !== '') {
    columns = String(q.columns)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const unknown = columns.find((c) => !TABLE_COLUMNS.includes(c) && !/^attr:[a-z0-9][a-z0-9_]{0,63}$/i.test(c));
    if (unknown) throw bad(`Bilinmeyen sütun: ${unknown.slice(0, 40)}`, 400, 'INVALID_FIELD');
  }

  return {
    format,
    inspect,
    cover,
    toc,
    content,
    columns,
    types,
    rootId,
    baselineId,
    documentId,
    include,
    lang,
    template,
    download: String(q.download ?? '') === '1',
    print: format === 'pdf' && String(q.print ?? '') === '1',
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
    async requirements(ids, { codesOnly = false } = {}) {
      const rows = await prisma.requirement.findMany({
        where: { projectId: pid, id: { in: ids }, type: { in: reqTypes } },
        select: codesOnly ? { id: true, text_id: true } : REQ_SELECT,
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
        SELECT DISTINCT ON (r."testCaseId") r."testCaseId" AS "testId", ${effectiveResultSql} AS result, r."stepResults"
        FROM "TestRun" r
        JOIN "TestCase" t ON t."id" = r."testCaseId"
        WHERE t."projectId" = ${pid} AND r."projectId" = ${pid}
          AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level}
          AND t."id" = ANY(${ids}::text[])
          AND ${runCurrentSql('t')}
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
     * (içerik izi SQL'de, canlı hesapla aynı kural). Yakalanan koşum anahtar taşımaz; anahtar
     * koşulan tanımın kopyasından hesaplanır (gitsis_run_key). Baseline koşum yakalamadıysa boş harita.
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
          AND (gitsis_run_key(r.data->'definitionSnapshot', r.data->>'contentHash') = gitsis_test_key(
              COALESCE(t.data->>'title', ''), COALESCE(t.data->>'description', ''), COALESCE(t.data->>'preconditions', ''),
              COALESCE(t.data->>'verificationMethod', ''), COALESCE(t.data->'steps', '[]'::jsonb),
              COALESCE(t.data->'attributes', '{}'::jsonb))
            OR r.data->>'contentHash' IN (
            md5(concat_ws(chr(31), COALESCE(t.data->>'title', ''), gitsis_rich_content(COALESCE(t.data->>'description', '')),
              COALESCE(t.data->>'preconditions', ''), COALESCE(t.data->>'verificationMethod', ''),
              COALESCE((t.data->'steps')::text, '[]'))),
            md5(concat_ws(chr(31), COALESCE(t.data->>'title', ''), COALESCE(t.data->>'description', ''),
              COALESCE(t.data->>'preconditions', ''), COALESCE(t.data->>'verificationMethod', ''),
              COALESCE((t.data->'steps')::text, '[]')))
          ))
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
      at: localMinute(h.changedAt),
      by: userName(h.changedBy),
      status: enumLabel('requirementStatus', h.status || '', ctx.lang),
    }));
  }
  return block;
}

// Only the requirement end of a readable Verifies edge can supply a project
// ID. A frozen external endpoint is valid for its own edge only.
async function addressedRequirements(source, tests) {
  const byTest = new Map();
  if (!tests.size) return byTest;
  const links = (await source.links([...tests.keys()])).filter(
    (link) => link.type === VERIFICATION_LINK_TYPE && tests.has(link.toId),
  );
  const ids = new Set(links.filter((link) => !link.endpoint).map((link) => link.fromId));
  const rows = ids.size ? await source.requirements([...ids]) : new Map();
  for (const { fromId, toId, endpoint } of links) {
    if (endpoint && endpoint.id !== fromId) continue;
    const code = (endpoint || rows.get(fromId))?.text_id;
    if (!code) continue;
    if (!byTest.has(toId)) byTest.set(toId, new Set());
    byTest.get(toId).add(code);
  }
  for (const [id, codes] of byTest)
    byTest.set(
      id,
      [...codes].sort((a, b) => a.localeCompare(b, 'tr', { numeric: true })),
    );
  return byTest;
}

// Damga secildikten sonra derecesi yukselen kayit, bag ucu veya gorsel dusuk damgayla basilmaz:
// yazim okumalari damgayi asamaz. Eksik kalan madde, test ve gorsel kayip olarak bildirilir.
const withinMarking = (ctx, fn) => withAccessScope(Math.min(currentClearance() ?? ctx.marking, ctx.marking), fn);

/**
 * Dokuman govdesini parca parca uretir: her gereksinim icin `emit(block)`.
 * summaryRows (ozet tablosu) ve stats doldurulur.
 */
export function forEachBlock(options) {
  return withinMarking(options.ctx, () => writeBlocks(options));
}

async function writeBlocks({ source, ordered, ctx, emit }) {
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
    const addressed = await addressedRequirements(source, itemTests);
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
      ...[...itemTests.values()].flatMap((r) => itemRichHtml(r)),
      ...part.filter((e) => e.body).map((e) => e.body),
    ]);
    if (richRefs.itemIds.size + richRefs.docIds.size + richRefs.nodeIds.size > 5000)
      throw tooBig('Bir belge bölümünde çok fazla atıf var. İçeriği daha küçük bölümlere ayırın.');
    ctx.richChunk = await loadRichContext(prisma, ctx.projectId, richRefs, ctx.perms || null, {
      fileBudget: {
        count: ctx.imageBudget.maxCount - ctx.imageBudget.count,
        bytes: ctx.imageBudget.maxBytes - ctx.imageBudget.bytes,
      },
    });
    if (source.snapshot || ctx.qdms) await useFrozenReferences(ctx);
    // 7a: sablonlu cikti ek bilgi (tartisma, gozden gecirme durumu) parca basina toplu okur.
    const extra = ctx.enrich ? await ctx.enrich(ids, part) : null;

    for (const entry of part) {
      if (entry.kind && entry.kind !== 'requirement') {
        const sb = structuralBlock(entry, ctx, itemTests, addressed, lastRuns);
        if (sb)
          await emit({ ...sb, nodeId: entry.node.id, nodeVersion: entry.node.version, bodyHtml: entry.body ?? null });
        // Canli ana hatta yalniz okunabilen testler vardir; bulunamayan test ciktidan sessizce dusmez.
        else if (entry.kind === 'testItem' ? !source.snapshot && !ctx.qdms : entry.body) recordLoss(ctx, 'missing');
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
        traceSuspect: links.some((x) => x.suspect),
        tests: testList.map((x) => `${x.code} (${x.verification || '-'}${x.suspect ? ' / ' + ctx.t.suspect : ''})`),
      });
      await emit(block);
    }
  }
}

/** Faz 1: belge kabindaki gereksinim disi dugumun yazdirilabilir blogu. */
function structuralBlock(entry, ctx, tests, addressed = new Map(), lastRuns = new Map()) {
  if (entry.kind === 'heading')
    return {
      kind: 'heading',
      number: entry.number,
      clauseNo: entry.clauseNo || '',
      depth: entry.depth,
      title: entry.node.title,
      key: entry.key,
      ...(entry.attributes && { attributes: entry.attributes }),
    };
  if (entry.kind === 'text' || entry.kind === 'clause') {
    const description = exportRichText(entry.body, ctx);
    // A deliberately cleared text node still owns its template paragraph.
    // Keep the normal missing-content warning for non-empty, unreadable HTML.
    if (!description.blocks.length) {
      const emptyText = entry.kind === 'text' && !(entry.body ?? '').replace(/<\/?p>/gi, '').trim();
      if (!emptyText || !ctx.tdk || ctx.wordCover?.purposeKey !== ctx.tdk) return null;
    }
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
    const tadKeys = Object.create(null);
    const richTad = Object.create(null);
    const richField = (value) => {
      const html = tadHtml(value);
      return html === null ? undefined : exportRichText(html, ctx);
    };
    richTad.preconditions = richField(tc.preconditions);
    for (const def of withTadDefs(ctx.testAttrDefs || [], bag, { forExport: true })) {
      const v = attrDisplay(def, bag[def.key], ctx.t);
      if (v === '') continue;
      const seed = tadDefs.find((a) => a.key === def.key && a.label === def.label);
      const label = ctx.lang === 'en' && seed ? tadEnglish[def.key] : def.label || def.key;
      attributes.push([label, v]);
      if (def.key.startsWith('tad_') || tadTextKeys.includes(def.key)) tadKeys[label] = def.key;
      if (tadTextKeys.includes(def.key)) richTad[def.key] = richField(v);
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
          actionRich: richField(step?.action),
          expectedRich: richField(step?.expected),
          // "Son Sonuç": yalnız geçerli (bayat olmayan) koşum varsa; adım kaydı yoksa Koşulmadı, koşum yoksa null.
          // Yalniz kosumda KAYDEDILMIS adim sonucu yazilir; adim sonucu girilmemis gecerli
          // kosum "Kosulmadi" diye gosterilmez (hucre "—" kalir).
          lastResult: run ? stepResultOf.get(index) || null : null,
        }))
        .filter((step) => step.action || step.expected),
      attributes,
      tad: tadValues(bag),
      tadKeys,
      richTad,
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
  const paras =
    content instanceof TadWordCell
      ? content.paragraphs(width, style)
      : text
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
      const spec = c && typeof c === 'object' && !Array.isArray(c) && !(c instanceof TadWordCell) ? c : { v: c };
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

// A manually placed matrix can precede some of its requirements. Stream the
// body as usual; resolve only those later links through the same scoped source.
export async function traceAtHeading(ctx, nodeId) {
  const index = ctx.ordered.findIndex((e) => e.kind === 'heading' && e.node.id === nodeId);
  const rest = ctx.ordered
    .slice(index + 1)
    .filter((e) => e.kind === 'requirement')
    .map((e) => e.node.id);
  if (index < 0 || !rest.length || ctx.source.snapshot || ctx.qdms || !ctx.include.has('links')) return ctx.summary;
  const links = (await withinMarking(ctx, () => ctx.source.links(rest))).filter((l) => l.type === TREE_LINK_TYPE);
  const endpoints = new Set(links.flatMap((l) => [l.fromId, l.toId]));
  const codes = new Map();
  for (const ids of chunksOf([...endpoints], 5000)) {
    const rows = await withinMarking(ctx, () => ctx.source.requirements(ids, { codesOnly: true }));
    for (const [id, row] of rows) codes.set(id, row.text_id);
  }
  const items = [...ctx.summary];
  for (const link of links) {
    const parent = codes.get(link.fromId);
    const child = codes.get(link.toId);
    if (parent && child) items.push({ code: parent, down: [child], traceSuspect: link.isSuspect });
  }
  return items;
}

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
  const body = (value, rich) =>
    rich
      ? docxDescription(rich, media, t)
      : String(value)
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => wpara(wrun(line.trim())))
          .join('');
  const cell = (value, rich) => (rich ? new TadWordCell((opts) => docxDescription(rich, media, t, opts)) : value);
  if (block.description?.blocks?.length) out += docxDescription(block.description, media, t);
  if (block.preconditions) {
    out += wpara(wrun(t.preconditions, '<w:b/>'), pStyle('Label'));
    out += body(block.preconditions, block.richTad?.preconditions);
  }
  if (block.addressed?.length)
    out += wpara(wrun(t.addressed, '<w:b/>'), pStyle('Label')) + wpara(wrun(block.addressed.join(', ')));
  for (const [label, value] of block.attributes || []) {
    out += wpara(wrun(label, '<w:b/>'), pStyle('Label'));
    out += body(value, block.richTad?.[block.tadKeys?.[label]]);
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
            cell(step.action, step.actionRich),
            cell(step.expected, step.expectedRich),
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

const attributesXml = (block, t) =>
  block.attributes.length
    ? wpara(wrun(t.attributes, '<w:b/>'), pStyle('Label')) +
      docxTable(
        [2800, 6838],
        block.attributes.map(([k, v]) => [{ v: k, shade: LABEL_SHADE, bold: true }, v]),
      )
    : '';

const historyXml = (block, t) =>
  block.history.length
    ? wpara(wrun(t.history, '<w:b/>'), pStyle('Label')) +
      docxTable(
        [1200, 2600, 3238, 2600],
        [
          [t.version, t.changedAt, t.changedBy, t.status],
          ...block.history.map((h) => [`v${h.version}`, h.at, h.by, h.status]),
        ],
        { headerRow: true },
      )
    : '';

// Başlık metnin başıysa ayrıca yazılmaz, metnin tamamı hemen altındadır.
const textKey = (s) =>
  String(s || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('tr');
export function sameAsText(title, description) {
  const head = textKey(title).replace(/\s*…$/, '');
  return Boolean(head) && textKey(plainTextOf(description)).startsWith(head);
}
const itemHeading = (block) =>
  block.code + (block.title && !sameAsText(block.title, block.description) ? ` — ${block.title}` : '');

/** Sade madde: kod ve başlık, metin, dolu alanlar tek satırda. Tam tablo `layout=detailed` ile alınır. */
export function docxSimpleRequirement(block, media, t, lang) {
  const small = '<w:sz w:val="18"/>';
  const mark = (x) => (x.suspect ? `${x.code} (${t.suspect})` : x.code);
  const linked = (dir) => block.links.filter((x) => x.dir === dir).map(mark);
  const level = block.row?.clearanceLevel || 1;
  const en = lang === 'en';
  const parts = [
    [en ? 'Verification method' : 'Doğrulama yöntemi', plannedMethodsLabel(block.row?.plannedVerificationMethod, lang)],
    [en ? 'Tests' : 'Testler', block.tests.map(mark).join(', ')],
    [en ? 'Parent' : 'Üst', linked('up').join(', ')],
    [en ? 'Child' : 'Alt', linked('down').join(', ')],
    [t.clearance, level > 1 ? markLabel(t, level) : ''],
  ].filter(([, value]) => value);
  return (
    wpara(wrun(itemHeading(block), '<w:b/>'), pStyle('Label')) +
    docxDescription(block.description, media, t) +
    (parts.length
      ? wpara(
          parts
            .map(([name, value], i) => wrun(`${i ? ' · ' : ''}${name}: `, `<w:b/>${small}`) + wrun(value, small))
            .join(''),
          pStyle('Body'),
        )
      : '') +
    attributesXml(block, t) +
    historyXml(block, t)
  );
}

export function docxRequirement(block, media, t, tocId, { asItem = false } = {}) {
  const level = Math.min(block.depth + 1, 9);
  const heading = asItem
    ? itemHeading(block)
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
  xml += attributesXml(block, t);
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
  return xml + historyXml(block, t);
}

/** Faz 1: belge kabi modunda baslik / metin / test maddesi (DOCX). */
export function docxStructural(block, media, t, tocId) {
  if (block.kind === 'heading') {
    const level = Math.min(block.depth + 1, 9);
    return wpara(
      `<w:bookmarkStart w:id="${tocId}" w:name="_Toc${tocId}"/>${wrun(wordHeadingPrefix(block.number, block.title) + block.title)}<w:bookmarkEnd w:id="${tocId}"/>`,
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
      const tocEntries = ordered
        .map((e, i) => ({ e, id: i + 1 }))
        .filter(({ e }) => e.depth < TOC_DEPTH && (!ctx.documentMode || e.kind === 'heading'));
      const tocLine = (e, id) =>
        `<w:hyperlink w:anchor="_Toc${id}" w:history="1">${wrun(
          e.kind === 'heading'
            ? wordHeadingPrefix(e.number, e.node.title) + e.node.title
            : `${e.number}  ${e.node.text_id}${e.node.title ? ` — ${e.node.title}` : ''}`,
        )}</w:hyperlink>`;
      const fieldBegin =
        '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
        `<w:r><w:instrText xml:space="preserve"> TOC \\o "1-${TOC_DEPTH}" \\h \\z \\u </w:instrText></w:r>` +
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
      // Başlığı olmayan dokümanda boş "İçindekiler" sayfası basılmaz.
      if (tocEntries.length > 0) {
        await out.w(wpara(wrun(t.toc), pStyle('TOCHeading')));
        for (let i = 0; i < tocEntries.length; i++) {
          const { e, id } = tocEntries[i];
          await out.w(
            wpara(`${i === 0 ? fieldBegin : ''}${tocLine(e, id)}`, pStyle(`TOC${Math.min(e.depth + 1, TOC_DEPTH)}`)),
          );
        }
        await out.w(wpara('<w:r><w:fldChar w:fldCharType="end"/></w:r>'));
        await out.w('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      }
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
        if (block.kind === 'heading' && isAppendixHeading(block.title)) await out.w(takeAppendices(ctx));
      },
    });

    if (!editorSource) {
      if (ctx.referenceXml) await out.w(ctx.referenceXml);
      if (ctx.appendices?.length) await out.w(takeAppendices(ctx, true));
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
        (ctx.q.orientation === 'landscape'
          ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'
          : '<w:pgSz w:w="11906" w:h="16838"/>') +
        '<w:pgMar w:top="1418" w:right="1134" w:bottom="1418" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>',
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
  const body = (value, rich) =>
    rich
      ? htmlBlocks(rich, ctxHtmlOpts(block))
      : String(value)
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => `<p>${escHtml(line.trim())}</p>`)
          .join('');
  if (block.description?.blocks?.length)
    out += `<div class="desc">${htmlBlocks(block.description, ctxHtmlOpts(block))}</div>`;
  if (block.preconditions)
    out +=
      `<div class="label">${escHtml(t.preconditions)}</div>` + body(block.preconditions, block.richTad?.preconditions);
  if (block.addressed?.length)
    out += `<div class="label">${escHtml(t.addressed)}</div><p>${escHtml(block.addressed.join(', '))}</p>`;
  for (const [label, value] of block.attributes || [])
    out += `<div class="label">${escHtml(label)}</div>` + body(value, block.richTad?.[block.tadKeys?.[label]]);
  if (block.steps?.length)
    out += `<div class="label">${escHtml(t.procedure)}</div>${htmlTable(
      [t.stepNo, t.stepAction, t.stepExpected, t.stepLastResult],
      block.steps.map((step, index) => [String(index + 1), step.action, step.expected, stepResultLabel(step, t)]),
      {
        renderCell: (value, i, row) => {
          const rich = i === 1 ? block.steps[row].actionRich : i === 2 ? block.steps[row].expectedRich : null;
          return rich ? htmlBlocks(rich, ctxHtmlOpts(block)) : escHtml(value);
        },
      },
    )}`;
  return out;
}

function htmlTable(head, rows, { keyCol = false, renderCell = escHtml } = {}) {
  let h = '<table>';
  if (head) h += `<thead><tr>${head.map((c) => `<th>${escHtml(c)}</th>`).join('')}</tr></thead>`;
  h += '<tbody>';
  for (const [row, r] of rows.entries()) {
    h += `<tr>${r.map((c, i) => `<${keyCol && i % 2 === 0 ? 'td class="k"' : 'td'}>${renderCell(c, i, row)}</td>`).join('')}</tr>`;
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
    ? `<section class="req"><div class="label" id="${anchor}"><b>${escHtml(itemHeading(block))}</b></div>`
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

async function writeHtml(res, ctx, beforeEnd) {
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
  // Başlığı olmayan dokümanda boş "İçindekiler" sayfası basılmaz.
  const listed = (e) => e.depth < TOC_DEPTH && (!ctx.documentMode || e.kind === 'heading');
  const hasToc = ordered.some(listed);
  if (hasToc) await out.w(`<nav class="toc"><h1>${escHtml(t.toc)}</h1><ul>`);
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i];
    if (!listed(e)) continue;
    const label =
      e.kind === 'heading'
        ? escHtml(e.node.title)
        : `${escHtml(e.node.text_id)}${e.node.title ? ` — ${escHtml(e.node.title)}` : ''}`;
    await out.w(
      `<li style="margin-left:${e.depth * 1.2}em"><a href="#r${i + 1}">${escHtml(e.number)}&nbsp; ${label}</a></li>`,
    );
  }
  if (hasToc) await out.w('</ul></nav>');

  await forEachBlock({
    source: ctx.source,
    ordered,
    ctx,
    emit: async (block) => {
      const anchor = `r${ctx.tocIdOf.get(block.key ?? block.number)}`;
      block._htmlOpts = { anchorOf: (id) => ctx.itemAnchor?.get(id) || null };
      if (block.kind) await out.w(htmlStructural(block, t, anchor));
      else await out.w(htmlRequirement(block, t, anchor, { asItem: ctx.documentMode }));
      if (block.kind === 'heading' && isAppendixHeading(block.title)) await out.w(takeAppendices(ctx));
    },
  });

  if (ctx.appendices?.length) await out.w(takeAppendices(ctx, true));
  if (ctx.referenceTable) {
    const { headings, rows } = ctx.referenceTable;
    await out.w('<h1>' + (ctx.lang === 'en' ? 'Linked documents' : 'Bağlı dokümanlar') + '</h1>');
    await out.w(htmlTable(headings, rows));
  }
  const cols = summaryColumns(ctx);
  if (lossText(ctx)) await out.w(`<p><strong>${escHtml(lossText(ctx))}</strong></p>`);
  await out.w(`<section><h1>${escHtml(t.summary)}</h1>`);
  await out.w(
    htmlTable(
      cols.map((c) => c.head),
      ctx.summary.map((r) => cols.map((c) => c.get(r))),
    ),
  );
  await beforeEnd();
  await out.w('</section></body></html>');
  await out.flush();
  // res.end() route'ta: once EXPORT denetim satiri yazilir (istemci yaniti
  // tamamlandiginda satir kesin vardir — eskiden yaris vardi).
}

// ---------------------------------------------------------------------------
//  Yardimcilar
// ---------------------------------------------------------------------------
const TR_ASCII = { İ: 'I', ı: 'i', Ş: 'S', ş: 's', Ğ: 'G', ğ: 'g', Ü: 'U', ü: 'u', Ö: 'O', ö: 'o', Ç: 'C', ç: 'c' };
export function takeAppendices(ctx, standalone = false) {
  if (!ctx.appendices?.length || ctx.appendicesRendered) return '';
  ctx.appendicesRendered = true;
  const title = ctx.lang === 'en' ? 'Appendices' : 'Ekler';
  const [head, ...rows] = appendixTable(ctx.appendices, ctx.lang);
  if (ctx.appendixHtml) return (standalone ? '<h1>' + title + '</h1>' : '') + htmlTable(head, rows);
  return (
    (standalone ? wpara(wrun(title), pStyle('Heading1')) : '') +
    docxTable([800, 2400, 4900, 1500], [head, ...rows], { headerRow: true })
  );
}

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

export async function writeAudit(pid, req, { documentId, baselineId, ...entry }, { required = false } = {}) {
  if (req.method === 'HEAD') return;
  // Use the same live document identity as table exports. A frozen export
  // retains its snapshot identity so the reader can check version visibility.
  const entityId = baselineId ?? documentId ?? null;
  try {
    await prisma.auditLog.create({
      data: {
        projectId: pid,
        action: 'EXPORT',
        entityType: 'document',
        entityId,
        actor: req.auth?.userId ?? null,
        ...entry,
      },
    });
  } catch (e) {
    logger.error('docExport.audit_failed', { err: e });
    if (documentId || required) throw e;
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
    localMinute(x.signedAt),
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
      ordered.push({
        kind: 'heading',
        node: stub,
        clauseNo: n.clauseNo,
        depth: n.depth,
        number: n.number,
        key,
        ...(n.attributes?.tadCategory && { attributes: { tadCategory: n.attributes.tadCategory } }),
      });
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
    date: localMinute(now),
    day: localDay(now),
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
    byTest.get(run.testCaseId).push({ ...run, result: effectiveResult(run) });
  }
  return async (ids, allAttempts = false) => {
    const input = ids
      .filter((id) => byTest.has(id))
      .map((id) => {
        const { title, description, preconditions, verificationMethod, steps, attributes } = byId.get(id);
        // Match the captured TAD definition, never a newer live test. Older snapshots have no TAD fields.
        return { id, title, description, preconditions, verificationMethod, steps, attributes: attributes ?? {} };
      });
    const results = new Map();
    if (!input.length) return allAttempts ? [] : results;
    const hashes = await db.$queryRaw`
      SELECT t.id, ${contentHashSql('t')} AS h, ${legacyContentHashSql('t')} AS lh, ${contentKeySql('t')} AS k
      FROM jsonb_to_recordset(${JSON.stringify(input)}::jsonb)
        AS t(id text, title text, description text, preconditions text, "verificationMethod" text, steps jsonb, attributes jsonb)`;
    // Yakalanan koşum contentKey taşımaz. Yalnız özeti tutmayanların anahtarı, koşulan
    // tanımın kopyasından hesaplanır: biçim değişikliği koşumu bayatlatmaz.
    const other = hashes.flatMap(({ id, h, lh }) =>
      byTest
        .get(id)
        .filter((run) => run.contentHash !== h && run.contentHash !== lh && run.definitionSnapshot)
        .map((run) => ({ seq: run.seq, def: run.definitionSnapshot, hash: run.contentHash })),
    );
    const keys = new Map(
      other.length
        ? (
            await db.$queryRaw`SELECT r.seq, gitsis_run_key(r.def, r.hash) AS k
              FROM jsonb_to_recordset(${JSON.stringify(other)}::jsonb) AS r(seq int, def jsonb, hash text)`
          ).map((r) => [r.seq, r.k])
        : [],
    );
    const isCurrent = (run, cur) => runIsCurrent({ contentHash: run.contentHash, contentKey: keys.get(run.seq) }, cur);
    if (allAttempts) {
      return hashes
        .flatMap((cur) =>
          byTest
            .get(cur.id)
            .map((run) => ({ ...run, executedAt: new Date(run.executedAt), current: isCurrent(run, cur) })),
        )
        .sort((a, b) => a.seq - b.seq);
    }
    for (const cur of hashes) {
      let latest = null;
      for (const run of byTest.get(cur.id)) {
        if (!isCurrent(run, cur)) continue;
        if (!latest || run.seq > latest.seq) latest = run;
      }
      if (latest) results.set(cur.id, latest);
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
  { cap, perms, clearanceLevel, wordParticipants, wordPublication, appendices },
  templateId,
) {
  const docRow = cap.items.find((it) => it.entityType === 'document' && it.data.root).data;
  const db = wordPublication?.tx || prisma;
  // Only the local quality capture binds this hash. Generic and custom
  // approval copies and native Office originals have their own source checks.
  if (docRow.wordCoverHash && !isNativeOffice(docRow)) {
    if (!wordPublication?.cover || sha256(stable(wordPublication.cover)) !== docRow.wordCoverHash)
      throw Object.assign(bad('Onaylanan Word kaynağı değişti.', 409), { code: 'QDMS_SOURCE_CHANGED' });
  }
  if (wordPublication) {
    const { flow, cover } = wordPublication;
    if (
      templateId ||
      isNativeOffice(docRow) ||
      flow?.documentId !== docRow.id ||
      flow?.projectId !== pid ||
      flow?.versionLabel !== docRow.versionLabel
    )
      throw bad('Konfigürasyon çıktısı için geçersiz kaynak.', 409);
    // This is the last boundary before selecting a template. A quality
    // publication must never fall back to the general layout or a draft value.
    assertWordPublication(docRow, cover, cap);
    if (!isTdk(cover.format)) throw bad('Konfigürasyon çıktısı için geçersiz şablon.', 409);
  }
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
  ctx.appendices = appendices ?? docRow.wordAppendices ?? [];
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
/** Bağın ucu basımdaki okuma kurallarıyla görünür mü (liveSource.requirements / tests ile aynı süzgeç). */
const readableEnd = (table, end, pid, types) => Prisma.sql`EXISTS (
  SELECT 1 FROM ${Prisma.raw(`"${table}"`)} e WHERE e.id = l.${Prisma.raw(`"${end}"`)} AND e."projectId" = ${pid}
    AND e."deletedAt" IS NULL AND e.type = ANY(${types}::text[]))`;

// Akışın başında damga kesinleşir. Yalnız basılan testler sayılır: dokümandaki test kendi
// derecesiyle, gereksinimin altında yazılan test bağının derecesiyle. Metindeki görsel ve atıflar
// basımdaki kimlik ve görünürlük kurallarıyla okunur ve damgayı kendi derecelerine yükseltir.
// Derece kaynağı bilinmeyen bir veri özniteliği damgayı isteğin üst sınırına çıkarır.
async function liveExportMarking(pid, ordered, q, { current, raise, reqTypes, testTypes, perms }) {
  const ceiling = currentClearance() ?? current();
  for (const part of chunksOf(ordered, 500)) {
    if (current() >= ceiling) return;
    const reqIds = part.filter((e) => !e.kind || e.kind === 'requirement').map((e) => e.node.id);
    const testIds = part.filter((e) => e.kind === 'testItem').map((e) => e.testCaseId);
    const requirements = reqIds.length
      ? await prisma.requirement.findMany({
          where: {
            projectId: pid,
            id: { in: reqIds },
            type: { in: reqTypes },
            description: { contains: 'data-', mode: 'insensitive' },
          },
          select: { description: true },
        })
      : [];
    const tests = testIds.length
      ? await prisma.testCase.findMany({
          where: { projectId: pid, id: { in: testIds }, type: { in: testTypes } },
          select: { clearanceLevel: true, description: true, preconditions: true, steps: true, attributes: true },
        })
      : [];
    for (const row of tests) raise(row.clearanceLevel, 'tests');
    const htmls = [
      ...part.filter((e) => e.body).map((e) => e.body),
      ...requirements.map((r) => r.description),
      ...tests.flatMap((r) => itemRichHtml(r)),
    ];
    if (htmls.some((html) => hasUnknownRichData(html))) raise(ceiling, 'content');
    const rich = await richRefsClearance(prisma, pid, collectRichRefs(htmls), perms);
    raise(rich.images, 'images');
    raise(rich.references, 'references');
    // Yalnız çıktıya basılan bağlar sayılır: türü seçili, karşı ucu okunabilir. Okunamayan uç basılmaz,
    // varlığı dereceden de anlaşılmamalı. Bağın etiketi iki ucun derecesinden düşük olamaz.
    const printed = [];
    if (reqIds.length && q.include.has('links'))
      printed.push(Prisma.sql`(l.type = ${TREE_LINK_TYPE}
        AND ((l."fromId" = ANY(${reqIds}::text[]) AND ${readableEnd('Requirement', 'toId', pid, reqTypes)})
          OR (l."toId" = ANY(${reqIds}::text[]) AND ${readableEnd('Requirement', 'fromId', pid, reqTypes)})))`);
    if (reqIds.length && q.include.has('tests'))
      printed.push(Prisma.sql`(l.type = ${VERIFICATION_LINK_TYPE} AND l."fromId" = ANY(${reqIds}::text[])
        AND ${readableEnd('TestCase', 'toId', pid, testTypes)})`);
    if (testIds.length)
      printed.push(Prisma.sql`(l.type = ${VERIFICATION_LINK_TYPE} AND l."toId" = ANY(${testIds}::text[])
        AND ${readableEnd('Requirement', 'fromId', pid, reqTypes)})`);
    if (!printed.length) continue;
    const [links] = await prisma.$queryRaw`
      SELECT MAX(l."clearanceLevel")::int AS level FROM "TraceabilityLink" l
       WHERE l."projectId" = ${pid} AND l."clearanceLevel" <= ${ceiling} AND (${Prisma.join(printed, ' OR ')})`;
    raise(links.level, 'links');
  }
}

/** Canlı çıktıya girecek madde bağı (tree) ve test bağı (tests) var mı. Damga hesabıyla aynı koşullar. */
export async function printedLinks(pid, ordered, types) {
  const ids = ordered.filter((e) => e.kind === 'requirement').map((e) => e.node.id);
  if (!ids.length) return { tree: false, tests: false };
  const [row] = await prisma.$queryRaw`
    SELECT EXISTS (
      SELECT 1 FROM "TraceabilityLink" l
       WHERE l."projectId" = ${pid} AND l."clearanceLevel" <= ${currentClearance() ?? 1}
         AND l.type = ${TREE_LINK_TYPE} AND l."fromId" <> l."toId"
         AND ((l."fromId" = ANY(${ids}::text[]) AND ${readableEnd('Requirement', 'toId', pid, types.req)})
           OR (l."toId" = ANY(${ids}::text[]) AND ${readableEnd('Requirement', 'fromId', pid, types.req)}))
    ) AS tree, EXISTS (
      SELECT 1 FROM "TraceabilityLink" l
       WHERE l."projectId" = ${pid} AND l."clearanceLevel" <= ${currentClearance() ?? 1}
         AND l.type = ${VERIFICATION_LINK_TYPE} AND l."fromId" = ANY(${ids}::text[])
         AND ${readableEnd('TestCase', 'toId', pid, types.test)}
    ) AS tests`;
  return row;
}

// Önizleme, basılan damgayla aynı hesaptan gelir. Neden yalnız kategori adıdır; kimlik, ad veya sayı verilmez.
function sendMarking(res, marking, documentLevel, cause) {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ marking, documentLevel, cause });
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
  if (q.inspect === 'rows' || q.content || q.columns)
    throw bad(
      q.lang === 'en'
        ? 'This document is an Excel file. It is downloaded as it is.'
        : 'Bu doküman bir Excel dosyası. Olduğu gibi indirilir.',
    );
  if (q.inspect)
    return sendMarking(res, marking, doc.clearanceLevel ?? null, marking > doc.clearanceLevel ? 'baseline' : null);
  const bytes = await readOfficeArtifact(prisma, pid, doc, q.lang);
  if (format === 'xlsx') await validateOfficeBytes(bytes, format, q.lang);
  const stamp = localDay();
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
    documentId: doc.id,
    textId: doc.code ?? null,
    baselineId: q.baselineId,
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

async function isFreeForm(projectId, row, live) {
  if (isNativeOffice(row) || isNativeOffice(live)) return true;
  const keys = [...new Set([row.typeKey, live?.typeKey].filter(Boolean))];
  if (!keys.length) return false;
  const type = await prisma.documentType.findFirst({
    where: { projectId, key: { in: keys }, authoringPurpose: 'text' },
    select: { key: true },
  });
  return type != null;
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
  if (await isFreeForm(projectId, row, live)) {
    const message =
      req.query?.lang === 'en'
        ? 'Only the owner can download this document.'
        : 'Serbest dokümanı yalnızca sahibi indirebilir.';
    throw Object.assign(bad(message, 403), { code: 'DOCUMENT_OWNER_ONLY' });
  }
}

// Only the live, template-free writer may inherit a verified source hint.
// Do not read file bytes or use an unrelated draft, append or older source.
async function untemplatedOrientation(req, doc) {
  const { orientation, profile } = req.query;
  if (orientation != null && orientation !== '') return effectiveOptions(null, { orientation }).orientation;
  const { projectId, typeKey, sourceDocumentId } = doc;
  if (String(profile) !== '0') {
    const type = await prisma.documentType.findUnique({
      where: { projectId_key: { projectId, key: typeKey } },
      select: { exportProfile: true },
    });
    const saved = type?.exportProfile?.orientation;
    if (saved === 'portrait' || saved === 'landscape') return saved;
  }
  if (!sourceDocumentId) return 'portrait';
  const clearanceLevel = { lte: Math.min(doc.clearanceLevel, req.auth?.clearanceLevel ?? 1) };
  const imported = await prisma.ingestionProposal.findFirst({
    where: {
      projectId,
      targetDocumentId: doc.id,
      sourceDocumentId,
      status: 'committed',
      clearanceLevel,
      sourceDocument: { projectId, ext: '.docx', clearanceLevel },
      summary: { path: ['transfer', 'source', 'orientation'], equals: 'landscape' },
    },
    select: { id: true },
  });
  return imported ? 'landscape' : 'portrait';
}

// ---------------------------------------------------------------------------
//  PDF
// ---------------------------------------------------------------------------
const inLang = (lang, tr, en) => (lang === 'en' ? en : tr);
const pdfService = (lang) =>
  Object.assign(
    bad(
      inLang(
        lang,
        'PDF hizmeti şu anda kapalı. Yöneticinize bildirin.',
        'The PDF service is off. Tell your administrator.',
      ),
      503,
    ),
    { code: 'EURO_OFFICE_DISABLED', expose: true },
  );
const pdfFailed = (lang, cause) =>
  Object.assign(
    bad(
      inLang(
        lang,
        'PDF hazırlanamadı. Biraz sonra yeniden deneyin.',
        'The PDF could not be prepared. Try again shortly.',
      ),
      502,
    ),
    { code: 'EURO_OFFICE_CONVERT_FAILED', expose: true, cause },
  );

// Dönüştürücü açık düzenleme oturumlarıyla ortaktır. Bir kişi onu art arda isteklerle dolduramaz.
const PDF_PER_USER = 3;
const pdfJobs = new Map();
async function withPdfSlot(req, q, run) {
  const user = req.auth?.userId;
  const running = pdfJobs.get(user) ?? 0;
  if (running >= PDF_PER_USER)
    throw Object.assign(
      bad(
        inLang(
          q.lang,
          'Önceki PDF istekleriniz sürüyor. Bitince yeniden deneyin.',
          'Your earlier PDF requests are still running. Try again when they finish.',
        ),
        429,
      ),
      { code: 'PDF_BUSY', expose: true },
    );
  pdfJobs.set(user, running + 1);
  try {
    return await run();
  } finally {
    const left = pdfJobs.get(user) - 1;
    if (left > 0) pdfJobs.set(user, left);
    else pdfJobs.delete(user);
  }
}

/**
 * Projenin tamamının çıktısı, tek tek indirilemeyen dokümanın maddesini taşımaz. Dondurulmuş proje
 * sürümünde (`ordered` null) maddelerin o günkü dokümanı aranmaz, bütün dokümanları alabilen rol gerekir.
 */
async function assertProjectExport(req, lang, ordered) {
  const ids = ordered?.filter((e) => e.node).map((e) => e.node.id);
  // Okuyanın göremediği dokümandaki madde de sayılır, dokümanın kimliği yanıta girmez.
  const placed = ids?.length
    ? await prisma.$queryRaw`
        SELECT DISTINCT "documentId" AS id FROM "DocumentNode"
         WHERE "projectId" = ${req.params.pid} AND "requirementId" = ANY(${ids}::text[])`
    : [];
  if (ordered && !placed.length) return;
  try {
    await assertDocumentExport(
      prisma,
      req,
      placed.map((d) => d.id),
    );
  } catch (e) {
    if (e?.code !== 'DOCUMENT_EXPORT_DENIED') throw e;
    throw Object.assign(
      bad(
        inLang(
          lang,
          'Bu çıktıda indiremediğiniz dokümanların maddeleri var. Dokümanları kendi sayfalarından indirin ya da Proje Yürütücüsüne başvurun.',
          'This output contains items of documents you cannot download. Download the documents from their own pages or ask the project manager.',
        ),
        403,
      ),
      { code: 'DOCUMENT_EXPORT_DENIED' },
    );
  }
}

// Yürürlükteki sürüm: onaylı ya da yayımlı sürecin kendi baseline'ı, yeni taslak açıksa
// yayım geçmişindeki son sürüm. Elle alınan baseline bu yoldan verilmez.
function effectiveBaselines(flow) {
  if (!flow) return [];
  const history = Array.isArray(flow.localReview?.history) ? flow.localReview.history : [];
  const last = history.filter((e) => e?.action === 'publish' && e.baselineId).at(-1)?.baselineId;
  return [APPROVED_STAGES.includes(flow.stage) ? flow.baselineId : null, last].filter(Boolean);
}

/**
 * İndirme hakkı olmayan okuyucuya yalnız onaylanmış içerik verilir ve yalnız PDF isteğinde
 * çağrılır. `baselineId` yürürlükteki sürümünki olmalıdır. Canlı taslak bu yoldan çıkmaz.
 * Okuyucu dokümanın bütün maddelerini görebilmelidir, eksik çıktı verilmez.
 */
export async function assertPublishedRead(db, req, doc, baselineId = null) {
  const lang = req.query?.lang ?? req.body?.lang;
  const flow = await db.qdmsProcess.findUnique({
    where: { documentId: doc.id },
    select: { stage: true, baselineId: true, localReview: true },
  });
  const allowed = baselineId
    ? effectiveBaselines(flow).includes(baselineId)
    : documentStatusOf(doc, flow) === 'approved';
  if (!allowed)
    throw Object.assign(
      bad(
        inLang(
          lang,
          'Bu sürüm onaylanmadı. PDF yalnızca onaylanan sürümden alınır.',
          'This version is not approved. A PDF is available only for an approved version.',
        ),
        403,
      ),
      { code: 'DOCUMENT_EXPORT_DENIED' },
    );
  // Baseline'ın maddeleri assertDocumentSnapshotRead ile denetlenir.
  if (!baselineId) await assertAllItemsReadable(db, req, doc);
}

async function assertAllItemsReadable(db, req, doc) {
  const perms = await userPermissions(db, req);
  const level = currentClearance() ?? 1;
  const [{ hidden }] = await db.$queryRaw`
    SELECT COUNT(*)::int AS hidden FROM "DocumentNode" n
      LEFT JOIN "Requirement" r ON r.id = n."requirementId"
      LEFT JOIN "TestCase" t ON t.id = n."testCaseId"
     WHERE n."projectId" = ${doc.projectId} AND n."documentId" = ${doc.id} AND (n."clearanceLevel" > ${level}
       OR r."clearanceLevel" > ${level} OR t."clearanceLevel" > ${level}
       OR (r.id IS NOT NULL AND NOT r.type = ANY(${allowedTypes(perms, 'read', 'requirement')}::text[]))
       OR (t.id IS NOT NULL AND NOT t.type = ANY(${allowedTypes(perms, 'read', 'testcase')}::text[])))`;
  if (hidden)
    throw Object.assign(
      bad(
        inLang(
          req.query?.lang ?? req.body?.lang,
          'PDF için dokümandaki tüm maddeleri okuma izni gerekiyor.',
          'A PDF requires permission to read every item in this document.',
        ),
        403,
      ),
      { code: 'PERMISSION_DENIED' },
    );
}

/**
 * PDF isteğinin dokümanı ve yetkisi. Dönüştürmeden sonra yeniden çağrılır: üyelik, rol, derece
 * ve doküman o anki kayıttan okunur.
 *  - Serbest doküman: açabilen herkes. Geçmiş sürümü sahibi ya da yürürlükteyse herkes alır.
 *  - Yapısal doküman: Word indirebilen kişi ya da onaylanmış sürümün okuyucusu.
 * `permissions`: rolün o anki izinleri.
 */
const noPermission = (lang) =>
  inLang(lang, 'Bu işlem için yetkiniz yok.', 'You do not have permission for this action.');

async function pdfTarget(req, q) {
  const pid = req.params.pid;
  const actor = req.auth?.userId;
  const [role, user] = await Promise.all([
    actor ? resolveProjectRole(prisma, pid, actor) : null,
    actor ? prisma.user.findUnique({ where: { id: actor }, select: { isActive: true } }) : null,
  ]);
  if (!user?.isActive || !role || role.roleKey !== req.projectAccess?.roleKey || !permits(role.permissions, 'read'))
    throw bad(noPermission(q.lang), 403, 'PERMISSION_DENIED');

  let { documentId } = q;
  let snapshot = null;
  let doc = null;
  if (q.baselineId) {
    snapshot = await prisma.projectSnapshot.findFirst({
      where: { id: q.baselineId, projectId: pid },
      select: { id: true, scope: true, documentId: true, documentIds: true, clearanceLevel: true },
    });
    if (!snapshot) throw bad('Baseline bulunamadı.', 404);
    const ids = Array.isArray(snapshot.documentIds) ? snapshot.documentIds : [snapshot.documentId];
    documentId ??= snapshot.documentId;
    if (snapshot.scope !== 'document' || !documentId || !ids.includes(documentId))
      throw bad('Belge bu baseline kapsamında değil.', 400);
    const { assertDocumentSnapshotRead } = await import('./docBaselines.js');
    await assertDocumentSnapshotRead(req, pid, snapshot.id);
    doc = (await frozenDocument(snapshot.id, documentId)).document;
  }
  if (!documentId)
    throw Object.assign(bad(inLang(q.lang, 'PDF için bir doküman seçin.', 'Select a document for the PDF.')), {
      code: 'INVALID_FIELD',
    });
  const live = await prisma.document.findFirst({ where: { id: documentId, projectId: pid } });
  if (!live) throw bad('Belge bulunamadı.', 404);
  doc ??= live;
  if (doc.cloudUrl) throw bad('Dokümanı bulut bağlantısından açın.', 409);
  if (await isFreeForm(pid, doc, live)) {
    if (live.ownerId !== actor) {
      if (snapshot) await assertPublishedRead(prisma, req, live, snapshot.id);
      else if (!isNativeOffice(doc)) await assertAllItemsReadable(prisma, req, live);
    }
  } else {
    try {
      await assertDocumentExport(prisma, req, live.id);
    } catch (e) {
      if (e?.code !== 'DOCUMENT_EXPORT_DENIED') throw e;
      await assertPublishedRead(prisma, req, live, snapshot?.id);
    }
  }
  return { doc, snapshot, permissions: role.permissions };
}

/**
 * Onaylı sürümün yayımlanan Word dosyası ve dili. Dosya yoksa, okuyan içindekilerin hepsini
 * göremiyorsa ya da dosyanın derecesi basılacak damgayla aynı değilse null döner.
 */
async function issuedWord(req, { doc, snapshot, permissions }, marking) {
  if (!snapshot) return null;
  const { publishedWordSource } = await import('./wordPublication.js');
  const access = { pid: req.params.pid, documentId: doc.id, permissions, clearance: currentClearance() };
  const file = await publishedWordSource(prisma, access, snapshot.id);
  if (file?.clearanceLevel !== marking) return null;
  const row = await prisma.documentWordPublication.findUnique({
    where: { baselineId: snapshot.id },
    select: { language: true },
  });
  return { bytes: file.bytes, language: row?.language === 'en' ? 'en' : 'tr' };
}

const pdfSource = async (req, q, { doc, snapshot }, extra) => {
  const out = await runInternal(
    (inner, res) => exportDocumentHandler(inner, res, { pdfSource: true }),
    cloneRequestContext(req),
    {
      path: '/document',
      params: { pid: req.params.pid },
      query: {
        documentId: doc.id,
        ...(snapshot ? { baselineId: snapshot.id } : {}),
        include: [...q.include].join(','),
        lang: q.lang,
        template: 'none',
        ...extra,
      },
      maxBytes: MAX_OFFICE_BYTES,
    },
  );
  if (out.status === 200) return out;
  const body = jsonOf(out);
  throw Object.assign(bad(body?.error || 'PDF hazırlanamadı.', out.status), body?.code ? { code: body.code } : {});
};

// Basılacak derece, aynı çıktının Word dosyasındaki dereceyle aynı hesaptan gelir.
async function pdfMarking(req, q, target, format = 'docx') {
  const { doc, snapshot } = target;
  let out;
  if (isNativeOffice(doc)) {
    const documentLevel = doc.clearanceLevel ?? null;
    const marking = Math.max(documentLevel || 1, snapshot?.clearanceLevel || 1);
    out = { marking, documentLevel, cause: marking > documentLevel ? 'baseline' : null };
  } else out = jsonOf(await pdfSource(req, q, target, { format, inspect: 'marking' }));
  if (!isValidClearanceLevel(out?.marking)) throw markingFailed(q.lang);
  assertClearance(out.marking);
  return out;
}

const pdfAudit = (req, q, { doc, snapshot }, marking, field, extra = {}) =>
  writeAudit(req.params.pid, req, {
    clearanceLevel: marking,
    documentId: doc.id,
    textId: doc.code ?? null,
    baselineId: snapshot?.id ?? null,
    field,
    newValue: JSON.stringify({
      format: 'pdf',
      documentId: doc.id,
      baselineId: snapshot?.id ?? null,
      euroOfficeHash: doc.euroOfficeHash ?? null,
      marking,
      ...extra,
    }),
    message: field === 'print' ? 'Doküman yazdırıldı.' : 'Doküman PDF olarak dışa aktarıldı.',
  });

// euroOffice.js bu modülü kullanır, bu yüzden çağrı anında yüklenir. Servis kapalıysa null.
async function officeConverter() {
  const { officeSettings } = await import('./euroOfficeProtocol.js');
  return officeSettings() ? ((await import('./euroOffice.js')).officePdf ?? null) : null;
}

/**
 * İşaretli PDF. Onaylı sürümde yayımlanan Word dosyasının baytları kullanılır, işaret o dosyanın
 * dilinde basılır. Saklanan dosya değişmez: bellekteki kopya damgalanır, dönüştürülür, her yaprak
 * yeniden okunur. Dönüştürme sürerken yetki, derece ya da dosya değiştiyse 409 döner. EXPORT
 * satırı baytlardan önce yazılır, yazılamazsa dosya verilmez.
 */
async function sendPdf(req, res, q, convertPdf) {
  const target = await pdfTarget(req, q);
  const { doc } = target;
  const native = isNativeOffice(doc);
  const level = await pdfMarking(req, q, target);
  if (q.inspect) return sendMarking(res, level.marking, level.documentLevel, level.cause);

  const officePdf = convertPdf ?? (await officeConverter());
  if (!officePdf) throw pdfService(q.lang);
  const { marking } = level;
  const issued = native ? null : await issuedWord(req, target, marking);
  const mark = markText(L[issued?.language ?? q.lang], marking);
  const fileType = native && doc.euroOfficeFormat === 'xlsx' ? 'xlsx' : 'docx';
  let source;
  let losses = null;
  if (native) {
    source = await readOfficeArtifact(prisma, req.params.pid, doc, q.lang);
    await validateOfficeBytes(source, fileType, q.lang);
  } else if (issued) source = issued.bytes;
  else {
    const out = await pdfSource(req, q, target, { format: 'docx' });
    // Üretim sırasında daha gizli bir madde girdiyse önceki hesap geçersizdir.
    if (Number(out.headers['x-classification-level']) !== marking) throw pdfChanged(q.lang);
    source = out.body;
    losses = out.headers['x-word-losses'] ?? null;
  }
  const bytes = stampOffice(source, fileType, mark, { lang: q.lang, own: !native });
  let pdf;
  try {
    pdf = await officePdf(req, { doc, bytes, fileType, lang: q.lang, marking });
  } catch (e) {
    if (e?.code === 'EURO_OFFICE_DISABLED') throw pdfService(q.lang);
    if (e?.status >= 400 && e.status < 500) throw e;
    throw pdfFailed(q.lang, e);
  }
  if (!Buffer.isBuffer(pdf) || !pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw pdfFailed(q.lang);
  await assertPdfMarked(pdf, mark, q.lang);

  const again = await pdfTarget(req, q);
  if (
    again.doc.euroOfficeHash !== doc.euroOfficeHash ||
    (await pdfMarking(req, q, again)).marking !== marking ||
    (issued && !(await issuedWord(req, again, marking))?.bytes.equals(issued.bytes))
  )
    throw pdfChanged(q.lang);
  await pdfAudit(req, q, target, marking, q.print ? 'print' : 'pdf', { hash: sha256(pdf), completed: true });
  const name = `${safeFileName(doc.documentNumber || doc.code)}_${safeFileName(doc.title)}_${localDay()}`;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  if (losses) res.setHeader('X-Word-Losses', losses);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${q.print ? 'inline' : 'attachment'}; filename="${name}.pdf"`);
  res.end(pdf);
}

const pdfChanged = (lang) =>
  Object.assign(
    bad(
      inLang(
        lang,
        'Doküman PDF hazırlanırken değişti. Yeniden deneyin.',
        'The document changed while the PDF was being prepared. Try again.',
      ),
      409,
    ),
    { code: 'EXPORT_SOURCE_CHANGED' },
  );

// Word, HTML ve Excel için aynı kural: dosya üretilince derece aynı hesapla yeniden alınır. Bu
// arada bir kaydın derecesi değiştiyse dosya eski damgayla verilmez.
const exportChanged = (lang) =>
  bad(
    inLang(
      lang,
      'Çıktı hazırlanırken içerik değişti. Yeniden deneyin.',
      'The content changed while the output was being prepared. Try again.',
    ),
    409,
    'EXPORT_SOURCE_CHANGED',
  );

async function assertSameMarking(req, q, options, marking) {
  const out = await runInternal((inner, res) => exportDocumentHandler(inner, res, options), cloneRequestContext(req), {
    path: '/document',
    params: { pid: req.params.pid },
    query: { ...req.query, inspect: 'marking' },
  });
  if (jsonOf(out)?.marking !== marking) throw exportChanged(q.lang);
}

/** Canlı doküman tablosu. Dosya önce bellekte üretilir, derecesi yeniden alındıktan sonra verilir. */
async function sendDocumentTable(req, res, q) {
  if (q.inspect) return exportDocumentTableXlsx(req, res, q);
  const pid = req.params.pid;
  const out = await runInternal((inner, file) => exportDocumentTableXlsx(inner, file, q), cloneRequestContext(req), {
    path: '/document',
    params: { pid },
    query: req.query,
  });
  const doc = await prisma.document.findFirst({ where: { id: q.documentId, projectId: pid } });
  const now = doc && (await documentTableRows(req, pid, doc, q.lang, { columns: q.columns, content: q.content }));
  if (!now || Math.max(now.marking, now.content?.marking ?? 1) !== Number(out.headers['x-classification-level']))
    throw exportChanged(q.lang);
  res.set(out.headers);
  res.end(out.body);
}

/**
 * Proje ağacının ya da bir alt ağacın yazdırılması. Yetki, satırlar ve derece aynı kapsamın HTML
 * çıktısındaki hesaptan gelir.
 */
async function printTree(req, res, { rootId, include, lang }) {
  const query = { format: 'html', rootId: rootId ?? undefined, include, lang };
  const q = parseDocQuery(query);
  const pid = req.params.pid;
  const inspect = (inner, file) => exportDocumentHandler(inner, file, { printing: true });
  const out = await runInternal(inspect, cloneRequestContext(req), {
    path: '/document',
    params: { pid },
    query: { ...query, inspect: 'marking' },
  });
  const level = jsonOf(out);
  if (!isValidClearanceLevel(level?.marking)) throw markingFailed(q.lang);
  const { marking, documentLevel, cause } = level;
  assertClearance(marking);
  // Satır yazılamazsa damga verilmez, yazdırma başlamaz.
  await writeAudit(
    pid,
    req,
    {
      clearanceLevel: marking,
      field: 'print',
      newValue: JSON.stringify({ format: 'html', rootId: q.rootId, include: [...q.include], marking }),
      message: q.rootId ? 'Gereksinim ağacının bir bölümü yazdırıldı.' : 'Projenin gereksinim ağacı yazdırıldı.',
    },
    { required: true },
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ marking, documentLevel, cause, markText: markText(L[q.lang], marking) });
}

// Tarayıcıdan yazdırma. Basılacak damga yalnız denetim satırı yazıldıktan sonra döner.
async function printDocument(req, res) {
  const { documentId, baselineId, rootId, include, lang } = req.body ?? {};
  if (rootId !== undefined) {
    if (documentId || baselineId || (rootId !== null && typeof rootId !== 'string'))
      throw bad(
        inLang(
          lang,
          'Yazdırmak için ya bir doküman ya da gereksinim ağacından bir kök seçin.',
          'To print, select either a document or a root from the requirement tree.',
        ),
        400,
        'INVALID_FIELD',
      );
    return printTree(req, res, { rootId, include, lang });
  }
  const q = parseDocQuery({
    format: 'pdf',
    documentId: documentId ?? undefined,
    baselineId: baselineId ?? undefined,
    include,
    lang,
  });
  const target = await pdfTarget(req, q);
  // Özgün Word ve Excel dokümanı ekrandan değil, işaretli PDF'ten yazdırılır.
  if (isNativeOffice(target.doc))
    assertOfficeExport({ format: 'html', officeFormat: target.doc.euroOfficeFormat, lang: q.lang });
  const level = await pdfMarking(req, q, target, 'html');
  const mark = markText(L[q.lang], level.marking);
  await pdfAudit(req, q, target, level.marking, 'print');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ marking: level.marking, documentLevel: level.documentLevel, cause: level.cause, markText: mark });
}

export async function exportDocumentHandler(req, res, options = {}) {
  {
    const pid = req.params.pid;
    const q = parseDocQuery(req.query);
    // convertPdf yalnız sunucu kodundan (testlerden) verilir, istekten okunmaz.
    if (q.format === 'pdf') {
      const send = () => sendPdf(req, res, q, options.convertPdf);
      return q.inspect ? send() : withPdfSlot(req, q, send);
    }
    // PDF kaynağının yetkisi ve denetim satırı sendPdf'tedir. İkisini de yalnız sunucu seçer.
    const forPdf = req.internalExport === true && options.pdfSource === true;
    const officePreview = req.internalExport === true && options.officePreview === true;
    // Ekrandaki ağacın yazdırılması dosya vermez, okuma izni yeter.
    const printing = req.internalExport === true && options.printing === true;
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
        if (!forPdf) await assertTextExportOwner(req, docRow, true);
        if (isNativeOffice(docRow)) return sendOfficeDocument(req, res, q, docRow, source.snapshot);
        if (!forPdf) await assertDocumentExport(prisma, req, q.documentId);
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
        if (docRow.cloudUrl) throw bad('Dokümanı bulut bağlantısından açın.', 409);
        if (!(officePreview || forPdf) || isNativeOffice(docRow)) await assertTextExportOwner(req, docRow, false);
        if (isNativeOffice(docRow)) return sendOfficeDocument(req, res, q, docRow, null);
        if (!officePreview && !forPdf) await assertDocumentExport(prisma, req, q.documentId);
        if (q.format === 'xlsx') {
          if (q.inspect === 'marking')
            throw bad(
              q.lang === 'en'
                ? 'Classification preview is for Word and HTML output.'
                : 'Derece önizlemesi Word ve HTML çıktısı içindir.',
            );
          return sendDocumentTable(req, res, q);
        }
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
      if (!printing) await assertProjectExport(req, q.lang, source.snapshot ? null : ordered);
    }
    if (ordered.length > DOC_LIMITS.maxRequirements) {
      throw tooBig(
        `Dokumana ${ordered.length} gereksinim girecek; en fazla ${DOC_LIMITS.maxRequirements} desteklenir. types/rootId ile daraltin.`,
      );
    }

    // 7a: belge kabi Word ciktisi sablon motorundan (tipin sablonu ya da yerlesik varsayilan).
    let plan = null;
    let liveWord;
    // Resolve all live Word downloads, including legacy default/none links,
    // before deciding whether to use the template writer. Round trips have
    // their own annotation format and frozen snapshots must stay independent.
    if (q.format === 'docx' && docRow && !source.snapshot && !req.gitsisRoundTrip) {
      const { readWordCover } = await import('./wordCover.js');
      const cover = await readWordCover(prisma, docRow.id);
      liveWord = { cover, req, types: { req: reqTypes, test: testTypes }, ordered };
      const { purposeKey } = cover;
      if (purposeKey) {
        if (!isTdk(purposeKey) || (isTdk(q.template) && q.template !== purposeKey))
          throw bad('İstenen şablon doküman amacıyla uyuşmuyor.', 422, 'TDK_SOURCE');
        q.template = purposeKey;
      } else if (q.template === 'auto' && cover.format === 'tdk15') {
        // Legacy imports can have a chosen SGD cover but no document purpose.
        // Explicit template choices and frozen publications keep their own path.
        q.template = cover.format;
      }
      if (q.template === 'none') q.orientation = await untemplatedOrientation(req, docRow);
    }
    if (q.format === 'docx' && docRow && q.template !== 'none') {
      plan = await planTemplatedExport(pid, docRow, q, req.query, undefined, liveWord);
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

    // En yuksek gizlilik damgasi: basilan kayitlarin en yuksek derecesi. Donmus surum, gidis-donus
    // ve TDK ciktisinda damga bagli dokumanlardan okunani da sinirlar, orada projedeki okunabilir
    // butun testler sayilir.
    const wide = Boolean(source.snapshot || roundTrip || plan?.tdk);
    let marking = docRow?.clearanceLevel || 1;
    let markingCause = null;
    const raise = (level, cause) => {
      if (!(level > marking)) return;
      marking = level;
      markingCause = cause;
    };
    raise(source.snapshot?.clearanceLevel, 'baseline');
    if (source.snapshot) raise(await source.prepareLinks(ordered, q.include, q.lang), 'baseline');
    for (const e of ordered) raise(e.node.clearanceLevel, e.kind === 'testItem' ? 'tests' : 'items');
    if (wide && (q.include.has('tests') || ordered.some((e) => e.kind === 'testItem')))
      raise(await source.maxTestClearance(), 'projectTests');
    if (!source.snapshot && !roundTrip)
      await liveExportMarking(pid, ordered, q, { current: () => marking, raise, reqTypes, testTypes, perms });
    // 7a: yuklenen sablon da ciktiya girer (logo vb.): damga en az sablonun etiketi.
    raise(plan?.template?.clearanceLevel, 'template');
    raise(plan?.logoLevel, 'template');
    // V4 (karar 8): ana test planinin canli Word ciktisi tum gereksinim belgelerindeki gereksinimlerin
    // yontem tablosunu tasir; damga o satirlari da kapsar. Donmus (Baseline) ciktida tablo belgenin
    // kendi ozetinden gelir (proje geneli tablo Baseline'a girmez).
    let planRows = null;
    // V6 (S7): rol dali yerine tip verisi (featuresOf().wordTable === 'methods'; varsayilan TDAP).
    if (plan && !plan.tdk && wordTableOf(plan.docType) === 'methods' && !source.snapshot) {
      const pv = await planVerificationRows(pid, perms);
      planRows = pv.rows;
      raise(pv.marking, 'methods');
    }
    if (!isValidClearanceLevel(marking)) marking = Math.min(5, Math.max(1, marking));
    // A more restrictive logo, template or project-wide test ceiling must
    // never expand the readable references beyond the document being printed.
    let referenceLevel;
    if (docRow && !source.snapshot && !roundTrip) {
      referenceLevel = ordered.reduce(
        (max, entry) => Math.max(max, entry.node.clearanceLevel ?? 1),
        docRow.clearanceLevel ?? 1,
      );
    }
    if (q.inspect) {
      // Ekler ana dosyayla aynı pakette iner. Gösterilen derece, inen paketin derecesidir.
      if (referenceLevel && !req.internalExport && q.format === 'docx' && q.download) {
        const refs = await linkedDocuments(prisma, {
          projectId: pid,
          documentId: docRow.id,
          level: referenceLevel,
          perms,
          countOnly: true,
          withRelations: true,
        });
        raise(await appendixMarking(req, appendixRows(refs), exportDocumentHandler, q.lang), 'appendices');
      }
      return sendMarking(res, marking, docRow?.clearanceLevel ?? null, markingCause);
    }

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
    // Canlı çıktı sürecin güncel durumunu basar. Baseline ve yayım çıktısı bu alanı taşımaz.
    if (docRow && !source.snapshot) ctx.docStatus = documentStatusOf(docRow, await qdmsGuardOf(prisma, docRow.id));
    ctx.referenceLevel = referenceLevel;
    if (ctx.referenceLevel && (!req.internalExport || forPdf)) {
      const refs = await linkedDocuments(prisma, {
        projectId: pid,
        documentId: docRow.id,
        level: ctx.referenceLevel,
        perms,
        withRelations: true,
      });
      ctx.appendices = appendixRows(refs);
      ctx.appendixHtml = q.format === 'html';
      if (q.format === 'docx' && q.download && ctx.appendices.length) {
        ctx.appendixBundle = await prepareAppendixBundle(req, ctx, exportDocumentHandler, safeFileName);
      }
      if (refs.length && !plan?.tdk) {
        const { headings, rows } = referenceTable(refs, ctx.lang);
        if (q.format === 'html') ctx.referenceTable = { headings, rows };
        else
          ctx.referenceXml =
            wpara(wrun(ctx.lang === 'en' ? 'Linked documents' : 'Bağlı dokümanlar'), pStyle('Heading1')) +
            docxTable([1600, 2000, 4600, 1400], [headings, ...rows], { headerRow: true });
      }
    }
    const stamp = ctx.meta.day;
    const fileBase = plan?.tdk
      ? `${plan.tdk.toUpperCase()}_${safeFileName(docRow.code)}_${stamp}`
      : docRow
        ? `${safeFileName(docRow.documentNumber || docRow.code)}_${safeFileName(docRow.title)}_${stamp}`
        : `Spec_${safeFileName(project.name)}_${stamp}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Classification-Level', String(marking));

    // Donmuş sürümün derecesi üretim sırasında değişmez. PDF'te aynı denetimi sendPdf yapar.
    const checkEnd = async () => {
      if (!source.snapshot && !roundTrip && !forPdf) await assertSameMarking(req, q, options, marking);
    };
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
          await sendReviewedWord(
            res,
            ctx,
            fileBase,
            async (out) => {
              if (plan) await writeTemplatedDocx(out, ctx, plan);
              else await writeDocx(out, ctx, req.internalExport === true && req.query.officeSource === '1');
              await checkEnd();
            },
            req.internalExport ? null : plan,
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
        await writeHtml(res, ctx, checkEnd);
      }
      completed = true;
    } finally {
      // Seeding the editor is not a user download, and sendPdf writes the row for a PDF.
      // Only the server can select these paths.
      if (!officePreview && !forPdf) {
        const documentId = docRow?.id ?? null;
        await writeAudit(pid, req, {
          clearanceLevel: ctx.appendixBundle?.marking ?? marking,
          documentId,
          textId: docRow?.code ?? null,
          baselineId: q.baselineId,
          field: q.format,
          newValue: JSON.stringify({
            format: q.format,
            requirements: ctx.stats.requirements,
            tests: ctx.stats.tests,
            links: ctx.stats.links,
            images: ctx.stats.images,
            drawings: ctx.stats.drawings,
            losses: ctx.losses || {},
            ...(ctx.appendixBundle ? { appendixCount: ctx.appendixBundle.files.length } : {}),
            marking: ctx.appendixBundle?.marking ?? marking,
            baselineId: q.baselineId,
            documentId,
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
            watermark: ctx.watermarkApplied ? true : null,
            completed,
          }),
          message: `Belirtim dokümanı dışa aktarıldı (${q.format}${q.baselineId ? ', baseline' : ''}): ${ctx.stats.requirements} gereksinim, ${ctx.stats.tests} test, ${ctx.stats.links} bağlantı${completed ? '' : ' [YARIM KALDI]'}.`,
        });
      }
      if (completed && !res.writableEnded) res.end();
    }
  }
}
router.get('/document', wrap(exportDocumentHandler));
router.post('/document/print', wrap(printDocument));

export default router;
