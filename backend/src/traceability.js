import express from 'express';
import { sendServerError, logServerError } from './httpErrors.js';
import { Prisma } from '@prisma/client';
import {
  lifecycleInUse,
  effectiveStateMap,
  assertWorkflowAllowsEditTx,
  assertDocumentWorkflowAllowsEdit,
} from './workflowRoutes.js';
import { loadMapItemLinks } from './mapItemLinks.js';
import { projectTxFor, qdmsWriteError, safeFileName } from './chainCommon.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { assertQdmsEdit } from './qdmsGuard.js';
import { assertChangeNoteTx } from './changeNotePolicy.js';
import { inspectReqifPackage, embedReqifMedia } from './reqifPackage.js';
import { attachInlineImages, bindReqifImages, packageReqifImages } from './reqifImages.js';
import { indexIdentity, uniqueMatch, identityConflict } from './reqifIdentity.js';
import path from 'path';
import { createPrismaClient } from './db.js';
import { randomUUID, createHash } from 'node:crypto';
import { assertClearance, currentClearance, assertFullProjectClearance, withAccessScope } from './access.js';
import { runExtractTask } from './extractWorker.js';
import { runXlsxTask } from './xlsxProcess.js';
import multer from 'multer';
import { validateLink, validateParentType } from './logic.js';
import { recomputeStatusesBulk } from './cascade.js';
import { REQ_TYPE, TEST_TYPE, isValidClearanceLevel } from './constants.js';
import { componentKeyOf, currentModel, TREE_LINK_TYPE, VERIFICATION_LINK_TYPE } from './dataModel.js';

// 1b: bilinen tip listeleri istek kapsamindaki veri modelinden.
const reqTypesNow = () => currentModel().requirementTypes();
const testTypesNow = () => currentModel().testTypes();
import {
  LEGACY_ATTRIBUTE_KEYS,
  defaultAttributeDefinitions,
  listDefs,
  validateAndMergeAttributes,
} from './attributes.js';
import { assertPermission, userPermissions, allowedTypes, permits } from './permissions.js';
import { contentFieldsChanged } from './versioning.js';
import { itemUpdater } from './itemUpdaters.js';
import { linkPermitted } from './linkOps.js';
import { buildReqIFChunks, fieldXhtml, toXhtml } from './reqifExporter.js';
import { adoptParentFromLinkTx } from './hierarchy.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { scopeReason } from './reason.js';
import { lockMap } from './editLocks.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { ZipStreamWriter } from './zipUtil.js';
import {
  collectRichRefs,
  hasUnknownRichData,
  loadRichContext,
  prepareRichText,
  richRefsClearance,
} from './richRefs.js';
import { TAD_RICH, hideMissingLinks, tadFromHtml, tadHtml, tadRichFields, tadTextKeys } from './tadRich.js';
import { tadDefs, withTadDefs } from './tadFields.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localDay, localMinute } from './localTime.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { cleanRichText } from './sanitize.js';
import { nextTextIdBatch, isTextIdUsed, registerTextId, validateClientTextId } from './idGen.js';
import {
  allocatePartNo,
  PART_NO_AUDIT_FIELD,
  inheritedChildBlock,
  configOf,
  blockOf,
  partNoHolder,
  isAcceptedPartNo,
  registerPartNo,
} from './partNo.js';

const bad = (code, message, status = 400) => Object.assign(new Error(message), { status, code });
const TRACE_ERROR_CODES = new Set([
  'DOCUMENT_LINK_REQUIRED',
  'DOCUMENT_LINK_DIRECTION',
  'DOCUMENT_LINK_AMBIGUOUS',
  'REQIF_ARCHIVE_INVALID',
  'REQIF_MEDIA_INVALID',
  'REQIF_IDENTITY_CONFLICT',
  'REIMPORT_CHANGED',
  'INVALID_CLEARANCE',
  'REQIF_DOCUMENT_LOCKED',
  'CHANGE_NOTE_REQUIRED',
  'CHANGE_REQUEST_REQUIRED',
  'WORKFLOW_LOCKED',
  'WORKFLOW_STATE_ROLE',
  'WORKFLOW_REQUIRED_FIELDS',
  'APPROVAL_LOCKED',
  'EXPORT_ROW_LIMIT',
  'EXTRACT_LIMIT',
  'INVALID_FORMAT',
  'INVALID_LAYER',
  'NO_IMPORT_LINKS',
  'PERMISSION_DENIED',
  'WORKSHEET_NOT_FOUND',
]);

// ReqIF ayristirma worker thread'de calisir (bkz. extractWorker.js).
export const IMPORT_LIMITS = { timeoutMs: 120_000, maxMemoryMb: 2048 };
async function runImportTask(task, payload) {
  try {
    return await runExtractTask(task, payload, {
      timeoutMs: IMPORT_LIMITS.timeoutMs,
      maxMemoryMb: IMPORT_LIMITS.maxMemoryMb,
    });
  } catch (e) {
    if (e?.code === 'EXTRACT_LIMIT') e.status = 413;
    throw e;
  }
}

// --- Export sinirlari (PERF-08) ---------------------------------------------
//  Export'lar DB'den anahtar-kume (keyset) parcalariyla okunur ve akitilir;
//  bellekte tutulan yalnizca bir parcadir. Yine de tek bir istegin sunucuyu
//  tuketmemesi icin SATIR TAVANI vardir: asilirsa 413 + acik mesaj (OOM yok).
//  EXPORT_MAX_ROWS ortam degiskeniyle ayarlanir (Excel sayfa siniri 1.048.576).
const MAX_ROWS_DEFAULT = Math.min(Math.max(Number(process.env.EXPORT_MAX_ROWS) || 200_000, 1), 1_000_000);
export const EXPORT_LIMITS = {
  maxRows: MAX_ROWS_DEFAULT,
  // ReqIF: cikti artik parca parca uretilir (buildReqIFChunks); 100k gereksinim (+20k test,
  // +100k bag = 220k satir, ~500 MB XML) icin olculen tepe RSS ~500 MB, bunun ~330 MB'i
  // satir verisinin kendisidir. Bu yuzden varsayilan ayri tavan KALDIRILDI: ReqIF de
  // maxRows'u kullanir. EXPORT_MAX_REQIF_ROWS yalnizca daha DUSUK bir tavan icin ayarlanir.
  maxReqifRows: Math.max(1, Number(process.env.EXPORT_MAX_REQIF_ROWS) || MAX_ROWS_DEFAULT),
  chunk: 1000,
};
function assertExportRows(count, label, limit = EXPORT_LIMITS.maxRows) {
  if (count > limit) {
    throw bad(
      'EXPORT_ROW_LIMIT',
      `${label} için ${count} satır üretilecek. En fazla ${limit} satır dışa aktarılabilir. ` +
        'Katman veya süzgeçle kapsamı daraltın.',
      413,
    );
  }
}

// Toplu ice aktarma (IMX-13): satir satir islem 5 sn varsayilan transaction
// zaman asimina takiliyordu; acik zaman asimi + createMany parcalari.
const TX_OPTIONS = { timeout: 120000, maxWait: 10000 };
const CHUNK = 500;
function chunk(list, size) {
  const parts = [];
  for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
  return parts;
}

// 5xx'te ic hata metni (Prisma/PG/JSZip) istemciye DONMEZ; ayrinti yalniz
// sunucu logunda. 4xx mesajlari (bilincli is kurali) aynen kalir.
function fail(res, error, label = 'traceability') {
  const e = qdmsWriteError(error) ?? error;
  if (e?.code === 'P2002') return res.status(409).json({ error: 'Kayıt zaten mevcut.', code: 'DUPLICATE_RECORD' });
  const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
  if (status >= 500) {
    return sendServerError(res, `traceability.${label}`, e, { status });
  }
  return res.status(status).json({
    error: e?.message || 'Geçersiz istek.',
    ...(TRACE_ERROR_CODES.has(e?.code) ? { code: e.code, ...(e.extra ?? {}) } : {}),
  });
}

const clearanceOf = (req) => (isValidClearanceLevel(req.auth?.clearanceLevel) ? req.auth.clearanceLevel : 1);
async function authorNameOf(req) {
  const userId = req.auth?.userId;
  const u = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }) : null;
  return u?.name || userId || 'unknown';
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  defParamCharset: 'utf8',
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext !== '.xlsx') {
      const err = new Error('Excel matrisini .xlsx biçiminde kaydedip yeniden yükleyin.');
      err.code = 'INVALID_FILE_TYPE';
      if (ext === '.xls') err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

function handleFileUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      return res.status(413).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? 'Dosya çok büyük (en fazla 10 MB).' : 'Dosya yükleme sınırı aşıldı.',
        code: 'UPLOAD_LIMIT_EXCEEDED',
      });
    }
    return res.status(err.status === 400 ? 400 : 413).json({
      error: err.message || 'Dosya yüklenemedi.',
      code: err.code === 'INVALID_FILE_TYPE' ? 'INVALID_FILE_TYPE' : 'INVALID_UPLOAD',
    });
  });
}

// ReqIF/ReqIFz/XML: DOORS/Polarion/Jama gibi araçlardan büyük modüller
// gelebileceğinden Excel'den daha geniş bir üst sınır (25MB) kullanılır.
// Uzantı dogrulamasi burada sadece "makul dosya" filtresidir — asil format
// tespiti (ZIP mi duz XML mi) icerik imzasina (magic bytes) bakarak yapilir.
const REQIF_ALLOWED_EXT = ['.reqif', '.reqifz', '.xml'];
const uploadReqif = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 8, fieldSize: 1024 * 1024 },
  defParamCharset: 'utf8',
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!REQIF_ALLOWED_EXT.includes(ext)) {
      const err = new Error('Sadece .reqif, .reqifz ve .xml dosyaları yüklenebilir.');
      err.code = 'INVALID_FILE_TYPE';
      return cb(err);
    }
    cb(null, true);
  },
});

function handleReqifUpload(req, res, next) {
  uploadReqif.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      return res.status(413).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? 'Dosya çok büyük (en fazla 25 MB).' : 'Dosya yükleme sınırı aşıldı.',
        code: 'UPLOAD_LIMIT_EXCEEDED',
      });
    }
    return res.status(413).json({
      error: err.message || 'Dosya yüklenemedi.',
      code: err.code === 'INVALID_FILE_TYPE' ? 'INVALID_FILE_TYPE' : 'INVALID_UPLOAD',
    });
  });
}

const router = express.Router({ mergeParams: true });
const prisma = createPrismaClient();

async function traceReadScope(req) {
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read')) throw bad('PERMISSION_DENIED', 'Okuma yetkiniz yok.', 403);
  return { reqTypes: allowedTypes(perms, 'read', 'requirement'), testTypes: allowedTypes(perms, 'read', 'testcase') };
}

function traceEndVisible(id, pid, scope) {
  const level = currentClearance() ?? 1;
  return Prisma.sql`(EXISTS (SELECT 1 FROM "Requirement" er WHERE er.id = ${id} AND er."projectId" = ${pid}
      AND er."deletedAt" IS NULL AND er."clearanceLevel" <= ${level} AND er.type = ANY(${scope.reqTypes}::text[]))
    OR EXISTS (SELECT 1 FROM "TestCase" et WHERE et.id = ${id} AND et."projectId" = ${pid}
      AND et."deletedAt" IS NULL AND et."clearanceLevel" <= ${level} AND et.type = ANY(${scope.testTypes}::text[]))
    OR EXISTS (SELECT 1 FROM "GlossaryTerm" eg WHERE eg.id = ${id} AND eg."projectId" = ${pid} AND eg."deletedAt" IS NULL))`;
}

async function readableTraceLinks(pid, scope, { type = null, count = false } = {}) {
  const rows = await prisma.$queryRaw`
    SELECT ${count ? Prisma.sql`count(*)::int AS n` : Prisma.sql`l.*`} FROM "TraceabilityLink" l
    WHERE l."projectId" = ${pid} AND l."clearanceLevel" <= ${currentClearance() ?? 1}
      ${type ? Prisma.sql`AND l.type = ${type}` : Prisma.empty}
      AND ${traceEndVisible(Prisma.sql`l."fromId"`, pid, scope)}
      AND ${traceEndVisible(Prisma.sql`l."toId"`, pid, scope)}`;
  return count ? rows[0].n : rows;
}

const GITSIS_ATTR_PREFIX = 'gitsis_attr_';

// reqifExporter.js'in yazdigi "Gitsis.Field" / "Gitsis.Author" /
// "Gitsis.Attr.<anahtar>" oznitelikleri, reqifParser.js'ten customAttributes
// torbasina slugify'lenmis halleriyle ("gitsis_field", "gitsis_author",
// "gitsis_attr_<anahtar>") gelir. Bunlar Gitsis'in KENDI export->DOORS->
// reimport dongusune ozgudur (genel DOORS dosyalarinda hic bulunmazlar,
// bu yuzden hicbir kosul burada devre disi birakilmaya gerek duymaz):
//  - gitsis_field/gitsis_author  -> Requirement/TestCase kolonlarina yazilir.
//  - gitsis_attr_<anahtar>       -> attributes JSONB torbasina (priority,
//    dal_level, projeye ozel alanlar) MERGE edilir.
//  - geri kalan HER SEY (foreign, arac-bagimsiz oznitelikler) oldugu gibi
//    attributes torbasina yazilir — DAVRANIS DEGISMEDI (genel DOORS/ReqIF
//    importlarinda oncekiyle birebir ayni sonucu verir).
//
// Round-trip (IMX-05): Gitsis.TextId / PartNo / Clearance / Status / ParentId
// YALNIZCA Gitsis kaynakli dosyada (gitsis=true) taninir. PartNo ve Status
// okunmaz (durum kaskadi sunucuya aittir) ama ham oznitelik olarak da SAKLANMAZ.
// Parca No YENI kayitta, gecerli/kullanilmamis/ust blogu ile uyumluysa KORUNUR
// (aksi halde yeniden atanir + uyari).
const GITSIS_ROUNDTRIP_KEYS = {
  gitsis_textid: 'textId',
  gitsis_partno: 'partNo',
  gitsis_clearance: 'clearance',
  gitsis_status: null,
  gitsis_parentid: 'parentId',
  gitsis_sourceforeignid: 'sourceForeignId',
  // Adim 10: yasam dongusu durumu bilgi amaclidir; ice aktarmada okunmaz, oznitelik de olmaz.
  gitsis_workflowstate: null,
  // Önkoşul ve adımlar bilgi amaçlıdır. Alınmaz, yalnız varlığı bildirilir.
  gitsis_test_preconditions: 'preconditions',
  gitsis_test_steps: 'steps',
};
const TAD_KEYS = new Set(tadDefs.map((d) => d.key));
// Adım tablosu alınmadığı için adıma bağlı notlar da alınmaz.
const STEP_NOTE_KEYS = ['tad_groups', 'tad_steprefs'];

// Dosyadaki metin kayıttakiyle aynı yazılıyorsa saklanan biçim kalır, yeni sürüm oluşmaz.
const standardHtml = (html) => toXhtml(html.trim(), undefined, { strict: true });
const keepHtml = (html, stored) =>
  stored && html !== stored && standardHtml(html) === standardHtml(stored) ? stored : html;
const fieldForm = (value) => {
  const html = tadHtml(value);
  const read = html === null ? value : tadFromHtml(html);
  return tadHtml(read) === null ? read.replace(/\r\n?/g, '\n').trim() : fieldXhtml(read);
};
const keepField = (value, stored) =>
  typeof stored === 'string' && fieldForm(value) === fieldForm(stored) ? stored : value;
const hasContent = (html) => /<(?:img|table|hr)\b/i.test(html) || html.replace(/<[^<>]*>/g, '').trim() !== '';
function splitGitsisAttributes(customAttributes, gitsis = false) {
  const known = {};
  const attrBag = Object.create(null);
  const foreign = Object.create(null);
  for (const [key, value] of Object.entries(customAttributes || {})) {
    if (gitsis && Object.hasOwn(GITSIS_ROUNDTRIP_KEYS, key)) {
      const target = GITSIS_ROUNDTRIP_KEYS[key];
      if (target) known[target] = String(value).trim();
    } else if (key === 'gitsis_field') known.field = value;
    else if (key === 'gitsis_author') known.author = value;
    else if (key.startsWith(GITSIS_ATTR_PREFIX)) attrBag[key.slice(GITSIS_ATTR_PREFIX.length)] = value;
    else foreign[key] = value;
  }
  return { known, attrBag, foreign };
}

/**
 * POST /api/traceability/import
 * Excel dosyasından Traceability bağlantılarını (link) içe aktarır
 * Yetki: link_verifies (bağlanan testin bileşeni). KİLİTLİ (onaylı) uçlara
 * bağ eklenmez — atlanır ve yanıtta `skippedLocked` olarak döner.
 */
router.post('/import', handleFileUpload, async (req, res) => {
  try {
    const pid = req.params.pid;
    await assertFullProjectClearance(prisma, pid);
    const userId = req.auth?.userId;
    // Dosya okunmadan önce hızlı kapı: Verifies bağı yetkisi hiç yoksa 403.
    await assertPermission(prisma, req, pid, 'link_verifies');

    if (!req.file) {
      return res.status(400).json({ error: 'Bir Excel dosyası yükleyin.', code: 'FILE_REQUIRED' });
    }

    const parsed = await runXlsxTask('trace-import', req.file.buffer);
    if (parsed.error === 'no-sheet') throw bad('WORKSHEET_NOT_FOUND', 'Excel dosyasında çalışma sayfası bulunamadı.');
    const { rows, missingCodes, invalidCount, skippedUnlinked } = parsed;
    if (invalidCount) {
      const details = missingCodes.map(({ row, requirement, test }) => {
        const columns = [requirement && 'gereksinim (A)', test && 'test (F)'].filter(Boolean).join(', ');
        return `Satır ${row}: Eksik kod alanlarını doldurun — ${columns}.`;
      });
      return res.status(400).json({
        error: `${invalidCount} satırda kod eksik. Hiçbir bağlantı eklenmedi. İlk ${details.length} hata gösteriliyor.`,
        code: 'INVALID_IMPORT_ROWS',
        invalidCount,
        missingCodes,
        details,
      });
    }
    if (!rows.length)
      throw bad('NO_IMPORT_LINKS', 'Aktarılacak bağlantı bulunamadı. A, F ve H sütunlarını kontrol edin.');

    // Proje kapsamındaki gereksinim/testleri tek seferde çek (N+1 gider)
    const [requirements, tests] = await Promise.all([
      prisma.requirement.findMany({
        where: { projectId: pid },
        select: { id: true, text_id: true, type: true, locked: true },
      }),
      prisma.testCase.findMany({
        where: { projectId: pid },
        select: { id: true, text_id: true, type: true, locked: true },
      }),
    ]);
    const reqByText = new Map(requirements.map((r) => [r.text_id, r]));
    const testByText = new Map(tests.map((t) => [t.text_id, t]));

    const errors = [];
    const pending = [];
    const firstRowOf = new Map();

    for (const item of rows) {
      const rowNum = item.rowNumber;
      const reqObj = reqByText.get(item.reqTextId);
      const testObj = testByText.get(item.testTextId);

      if (!reqObj) {
        errors.push(`Satır ${rowNum}: gereksinim bulunamadı: "${item.reqTextId}".`);
        continue;
      }
      if (!testObj) {
        errors.push(`Satır ${rowNum}: test bulunamadı: "${item.testTextId}".`);
        continue;
      }

      const verdict = validateLink(reqObj, testObj, item.linkType, 'test');
      if (!verdict.ok) {
        errors.push(`Satır ${rowNum}: ${verdict.error}`);
        continue;
      }

      const dupKey = `${reqObj.id}|${testObj.id}|${item.linkType}`;
      if (firstRowOf.has(dupKey)) {
        errors.push(
          `Satır ${rowNum}: "${item.reqTextId}" → "${item.testTextId}" bağlantısı dosyada yinelenmiş (satır ${firstRowOf.get(dupKey)} ile aynı).`,
        );
        continue;
      }
      firstRowOf.set(dupKey, rowNum);

      pending.push({
        rowNum,
        reqObj,
        testObj,
        data: { projectId: pid, fromId: reqObj.id, toId: testObj.id, type: item.linkType },
      });
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: `${errors.length} satır geçersiz olduğu için içe aktarma reddedildi.`,
        code: 'INVALID_IMPORT_ROWS',
        details: errors,
      });
    }

    // KİLİT: onaylı (locked) uca bağ eklenmez; kalanlar için bileşen yetkisi.
    const skippedLocked = [];
    const candidates = [];
    for (const p of pending) {
      if (p.reqObj.locked || p.testObj.locked) {
        skippedLocked.push({ row: p.rowNum, requirement: p.reqObj.text_id, test: p.testObj.text_id });
      } else candidates.push(p);
    }
    for (const comp of new Set(candidates.map((p) => componentKeyOf('testcase', p.testObj.type)))) {
      await assertPermission(prisma, req, pid, 'link_verifies', comp);
    }

    let imported = 0;
    await projectTxFor(
      prisma,
      pid,
      async (tx) => {
        const existing = await tx.traceabilityLink.findMany({
          where: { projectId: pid },
        });
        const key = (l) => `${l.fromId}|${l.toId}|${l.type}`;
        const seen = new Set(existing.map(key));
        const fresh = candidates.filter((p) => !seen.has(key(p.data)));

        if (fresh.length > 0) {
          const checkMap = await loadMapItemLinks(
            tx,
            pid,
            fresh.flatMap(({ data }) => [data.fromId, data.toId]),
          );
          for (const { rowNum, data } of fresh) {
            const hit = checkMap(data.fromId, data.toId, data.type);
            if (!hit.ok) throw bad(hit.code, 'Satır ' + rowNum + ' — ' + hit.error, 400);
          }
          await assertItemReviewReasonTx(
            tx,
            fresh.flatMap(({ data }) => [data.fromId, data.toId]),
          );
          const withIds = fresh.map((p) => ({ ...p.data, id: randomUUID(), createdBy: userId }));
          for (const part of chunk(withIds, CHUNK)) await tx.traceabilityLink.createMany({ data: part });
          const linkAudits = fresh.map((p, i) => ({
            projectId: pid,
            action: 'LINK',
            entityType: 'link',
            entityId: withIds[i].id,
            textId: `${p.reqObj.text_id} -> ${p.testObj.text_id}`,
            message: `Bağlantı kuruldu (Excel içe aktarma): ${p.reqObj.text_id} «${p.data.type}» ${p.testObj.text_id}.`,
            actor: userId,
            reason: scopeReason(),
          }));
          for (const part of chunk(linkAudits, CHUNK)) await tx.auditLog.createMany({ data: part });
        }
        imported = fresh.length;

        await tx.auditLog.create({
          data: {
            projectId: pid,
            action: 'IMPORT',
            entityType: 'traceability_link',
            message: `İzlenebilirlik içe aktarımı tamamlandı. ${imported} bağlantı eklendi, ${skippedLocked.length} bağlantı kilitli kayıt nedeniyle atlandı.`,
            actor: userId,
          },
        });
      },
      TX_OPTIONS,
    );

    const updatedStatuses = await recomputeStatusesBulk(prisma, pid);

    res.status(200).json({
      success: true,
      message: `${imported} adet izlenebilirlik bağlantısı başarıyla içe aktarıldı.`,
      totalProcessed: rows.length,
      skippedUnlinked,
      imported,
      skippedLocked: skippedLocked.length,
      skippedLockedItems: skippedLocked.slice(0, 100),
      updatedStatuses,
    });
  } catch (error) {
    if (error?.code === 'XLSX_INVALID')
      return fail(res, bad('INVALID_FORMAT', 'Dosya okunamadı. Geçerli bir Excel dosyası yükleyin.'), 'Excel import');
    if (error?.code === 'XLSX_BUSY') return res.status(503).json({ error: error.message, code: error.code });
    fail(res, error, 'Excel import');
  }
});

/**
 * POST /api/projects/:pid/traceability/import/reqif
 * .reqif / .reqifz (ZIP) / .xml dosyasindan gereksinim + izlenebilirlik
 * bagi ice aktarir. Cok modullu DOORS is akisini destekler: ayni projeye
 * ardisik olarak User -> System -> Software/Hardware modulleri ice
 * aktarildiginda, SPEC-RELATIONS'daki referanslar ONCEKI importlarda
 * olusturulan kayitlari da bulur (bkz. `attributes.reqifExternalId`).
 *
 * Yetki/guvenlik (Asama 1): yeni kayit add_requirement/add_test, guncelleme
 * write, bag link_* izni ister (bilesen = kaydin tipi); yetkisizse TUM istek
 * 403. KILITLI (onayli) kayitlar guncellenmez/baglanmaz (`skippedLocked`).
 * Yazar oturumdaki kullanıcıdır. Yeni kayıtlarda GİTSİS etiketi belirtilmemişse
 * işlem sınırı kullanılır. Geçersiz etiket reddedilir. Üst gereksinimin etiketi alt sınırdır.
 *
 * multipart/form-data alanlari:
 *   file        - .reqif/.reqifz/.xml (ZORUNLU, veya asagidaki xmlContent)
 *   importType  - REQ_TYPE degerlerinden biri (varsayilan: Requirement)
 * (Geriye donuk uyum icin dosya yerine JSON govdesinde { xmlContent, importType } da kabul edilir.)
 */
router.post('/import/reqif/preview', handleReqifUpload, (req, res) => importReqif(req, res, true));
router.post('/import/reqif', handleReqifUpload, (req, res) => importReqif(req, res, false));
async function importReqif(req, res, previewOnly) {
  try {
    res.set('Cache-Control', 'no-store');
    const pid = req.params.pid || req.projectId;
    if (!pid) {
      return res.status(400).json({ error: 'Proje kimliği (pid) bulunamadı.', code: 'INVALID_REQUEST' });
    }
    await assertFullProjectClearance(prisma, pid);
    const userId = req.auth?.userId;
    await assertPermission(prisma, req, pid, 'read');
    const authorName = await authorNameOf(req);

    const importType = currentModel().isCreatableType('requirement', req.body?.importType)
      ? req.body.importType
      : REQ_TYPE.GENERIC;

    let xmlContent;
    const pkg = req.file ? inspectReqifPackage(req.file) : { files: new Map(), attachments: 0, directory: '' };
    if (req.file) {
      try {
        xmlContent = await runImportTask('reqif-text', { buffer: new Uint8Array(req.file.buffer) });
      } catch (zipErr) {
        // zipUtil boyut sinirlari .status=413 tasir; digerleri bozuk arsiv (400).
        return res.status(zipErr?.status === 413 ? 413 : 400).json({
          error: 'ReqIF arşivi açılamadı. Boyutu ve CRC bütünlüğünü denetleyin.',
          code: zipErr?.code === 'EXTRACT_LIMIT' ? 'EXTRACT_LIMIT' : 'REQIF_ARCHIVE_INVALID',
        });
      }
    } else if (req.body?.xmlContent && typeof req.body.xmlContent === 'string') {
      xmlContent = req.body.xmlContent;
    } else {
      return res.status(400).json({ error: 'Bir .reqif, .reqifz veya .xml dosyası yükleyin.', code: 'FILE_REQUIRED' });
    }

    let parsed;
    try {
      parsed = await runImportTask('reqif-parse-detailed', { xml: xmlContent });
    } catch (parseErr) {
      if (parseErr?.code === 'REQIF_XML_DECLARATION') {
        return res.status(400).json({
          code: 'REQIF_XML_DECLARATION',
          error: 'ReqIF dosyasında DOCTYPE veya ENTITY bildirimi var. Dosyayı bu bildirimler olmadan yeniden üretin.',
        });
      }
      return res.status(parseErr?.status === 413 ? 413 : 400).json({
        error: 'ReqIF ayrıştırılamadı. XML biçimini, UTF-8 kodlamasını ve kimlikleri denetleyin.',
        code: parseErr?.code === 'EXTRACT_LIMIT' ? 'EXTRACT_LIMIT' : 'REQIF_PARSE_FAILED',
      });
    }
    const { requirements, relations, sourceToolId, warnings: parserWarnings } = parsed;
    if (requirements.length === 0) {
      return res
        .status(400)
        .json({ error: 'Dosyada içe aktarılacak gereksinim (SPEC-OBJECT) bulunamadı.', code: 'REQIF_NO_OBJECTS' });
    }
    const mediaSummary = embedReqifMedia(parsed, pkg);
    if (sourceToolId === 'Gitsis') attachInlineImages(parsed, pkg);
    const duplicates = new Set(
      parserWarnings.filter((w) => w.code === 'DUPLICATE_IDENTIFIER').map((w) => w.identifier),
    );
    const excluded = new Set(
      requirements.filter((x) => x.isDeleted || duplicates.has(x.externalId)).map((x) => x.externalId),
    );

    const warnings = [];
    const errors = [];
    let warningCount = 0;
    let rejected = 0;
    const addWarning = (msg) => {
      warningCount++;
      if (warnings.length < 20) warnings.push(msg.slice(0, 500));
    };
    const addError = (msg) => {
      rejected++;
      if (errors.length < 100) errors.push(msg.slice(0, 500));
    };
    // Eski GİTSİS dosyalarında da testler ayrı tabloda kalır.
    const isGitsisSource = sourceToolId === 'Gitsis';
    if (!isGitsisSource && parsed.specifications.length)
      addWarning('Bu aktarım modül ağacı oluşturmaz. Modül ve belge eşlemesi için DOORS profilini kullanın.');
    function resolveTarget(item) {
      if (isGitsisSource && item.objectTypeName) {
        if (
          testTypesNow().includes(item.objectTypeName) ||
          /^(?:Acceptance|System|Sub-system) Test$/i.test(item.objectTypeName)
        )
          return { isTest: true, type: TEST_TYPE.GENERIC };
        if (reqTypesNow().includes(item.objectTypeName)) return { isTest: false, type: item.objectTypeName };
      }
      return { isTest: false, type: importType };
    }

    // Kaynak (DOORS/ReqIF) tarafinda silinmis olarak isaretlenmis nesneler
    // (reqifParser.js `isDeleted: true`) Gitsis'in KENDI silme akisiyla
    // ayni sekilde ele alinir: gorunur bir kayit OLUSTURULMAZ, ama numarasi
    // (text_id) tipki gercekten silinmis bir gereksinim gibi emekliye
    // ayrilir (bir daha asla kullanilmaz) — bkz. asagida "retiredCount".
    // 1b: Gitsis kaynakli dosyada SPEC-OBJECT-TYPE adi projede tanimli tip anahtari
    // olmali; degilse sessizce secilen tipe dusurulmez -> 400 + liste.
    if (isGitsisSource) {
      const m = currentModel();
      const unknownTypes = [
        ...new Set(
          requirements
            .map((r) => r.objectTypeName)
            .filter((t) => t && !m.isKnownType('requirement', t) && !m.isKnownType('test', t)),
        ),
      ];
      if (unknownTypes.length)
        return res.status(400).json({
          error: `Dosyadaki madde türleri bu projenin veri modelinde tanımlı değil: ${unknownTypes.join(', ')}. Önce veri modeline ekleyin.`,
          code: 'UNKNOWN_ITEM_TYPES',
          unknownItemTypes: unknownTypes,
        });
      const BUILTIN_REL = new Set(['satisfies', 'verifies', 'assigned to']);
      const unknownLinks = [
        ...new Set(relations.map((r) => r.typeName).filter((t) => t && !BUILTIN_REL.has(t) && !m.linkType(t))),
      ];
      if (unknownLinks.length)
        return res.status(400).json({
          error: `Dosyadaki bağlantı türleri bu projenin veri modelinde tanımlı değil: ${unknownLinks.join(', ')}. Önce veri modeline ekleyin.`,
          code: 'UNKNOWN_LINK_TYPES',
          unknownLinkTypes: unknownLinks,
        });
    }
    const liveItems = requirements.filter((r) => !r.isDeleted).map((r) => ({ ...r, target: resolveTarget(r) }));
    const deletedItems = requirements
      .filter((r) => r.isDeleted && !duplicates.has(r.externalId))
      .map((r) => ({ ...r, target: resolveTarget(r) }));

    const analyse = async (tx, fresh) => {
      const level = clearanceOf(fresh);
      const perms = await userPermissions(tx, fresh);
      await assertFullProjectClearance(tx, pid);
      const project = await tx.project.findFirst({ where: { id: pid, archivedAt: null }, select: { id: true } });
      if (!project) throw bad('PERMISSION_DENIED', 'Proje düzenlenemiyor.', 403);
      if (!previewOnly) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cascade:${pid}`}))`;
      // Izin kontrolleri istek basina onbellekli; ayni (izin, bilesen) cifti
      // icin tekrar sorgulanmaz. Yetkisizlik transaction'i geri alir (403).
      const checked = new Set();
      const need = async (permKey, componentKey) => {
        const k = `${permKey}|${componentKey}`;
        if (checked.has(k)) return;
        await assertPermission(tx, fresh, pid, permKey, componentKey);
        checked.add(k);
      };
      for (const item of [...liveItems, ...deletedItems]) {
        const { isTest, type } = item.target;
        if (!currentModel().isKnownType(isTest ? 'test' : 'requirement', type)) throw identityConflict();
        const component = componentKeyOf(isTest ? 'testcase' : 'requirement', type);
        await need('read', component);
        if (item.isDeleted) await need(isTest ? 'add_test' : 'add_requirement', component);
      }

      // Yerlesik Priority tanimi (projede silinmemisse zaten vardir) eksikse
      // dogrulama yine de onunla yapilir; eskiden de priority yazilirdi.
      const withBuiltins = (defs) => [
        ...defs,
        ...defaultAttributeDefinitions().filter((d) => !defs.some((x) => x.key === d.key)),
      ];
      const definitions = await Promise.all([listDefs(tx, pid, 'requirement'), listDefs(tx, pid, 'testcase')]);
      const [defsReq, defsTest] = definitions.map(withBuiltins);
      const editableKeys = definitions.map((defs) => new Set(defs.map((d) => d.key)));

      // Bütün proje metinlerini belleğe alma. Gizli ve silinmiş adayları yalnızca
      // çakışmayı engellemek için gör, içeriklerini normal erişim yolundan bile okuma.
      const externalIds = [
        ...new Set([
          ...requirements.map((x) => x.externalId),
          ...relations.flatMap((x) => [x.sourceExternalId, x.targetExternalId]),
          ...requirements.map((x) => x.customAttributes?.gitsis_parentid).filter(Boolean),
        ]),
      ];
      const foreignIds = requirements.map((x) => x.foreignId).filter(Boolean);
      const localIds = [...externalIds, ...foreignIds]
        .filter((x) => /^GITSIS-(?:REQ|TEST)-/.test(x))
        .map((x) => x.replace(/^GITSIS-(?:REQ|TEST)-/, ''));
      const candidates = await tx.$queryRaw`SELECT id, kind, type, "deletedAt" FROM (
        SELECT id, 'requirement' AS kind, type, "deletedAt", attributes FROM "Requirement" WHERE "projectId" = ${pid}
        UNION ALL
        SELECT id, 'testcase' AS kind, type, "deletedAt", attributes FROM "TestCase" WHERE "projectId" = ${pid}
      ) d WHERE attributes->>'reqifExternalId' = ANY(${externalIds}::text[])
        OR attributes->>'reqifForeignId' = ANY(${foreignIds}::text[])
        OR id = ANY(${localIds}::text[]) LIMIT 50001`;
      if (candidates.length > 50000) throw bad('EXTRACT_LIMIT', 'Çok fazla kimlik adayı var. Modülleri bölün.', 413);
      const hits = { requirement: [], testcase: [] };
      for (const row of candidates) {
        if (row.deletedAt || !permits(perms, 'read', componentKeyOf(row.kind, row.type))) throw identityConflict();
        hits[row.kind].push(row.id);
      }
      async function loadMatches(model, ids) {
        const rows = [];
        for (const part of chunk(ids, CHUNK)) {
          rows.push(...(await model.findMany({ where: { projectId: pid, id: { in: part } } })));
        }
        if (rows.length !== ids.length) throw identityConflict();
        return rows;
      }
      const existingReqs = await loadMatches(tx.requirement, hits.requirement);
      const existingTests = await loadMatches(tx.testCase, hits.testcase);
      const checkedDocuments = new Set();
      const checkPlacement = async (kind, id) => {
        const nodes = await tx.$queryRaw`SELECT "documentId" FROM "DocumentNode" WHERE "projectId" = ${pid}
          AND ((${kind} = 'requirement' AND "requirementId" = ${id}) OR
               (${kind} = 'testcase' AND "testCaseId" = ${id})) LIMIT 2`;
        if (nodes.length > 1) throw identityConflict();
        const [node] = nodes;
        if (!node || checkedDocuments.has(node.documentId)) return;
        const doc = await tx.document.findFirst({ where: { projectId: pid, id: node.documentId } });
        if (
          !doc ||
          doc.approvalCompletedAt ||
          doc.status === 'approved' ||
          (await tx.documentApprovalRound.findFirst({
            where: { documentId: doc.id, status: 'open' },
            select: { id: true },
          }))
        )
          throw bad('REQIF_DOCUMENT_LOCKED', 'Belge düzenlemeye kapalı. Onay sürecini denetleyin.', 409);
        await assertQdmsEdit(tx, doc, userId);
        await assertDocumentWorkflowAllowsEdit(tx, pid, doc, fresh);
        checkedDocuments.add(doc.id);
      };
      const reqById = new Map(existingReqs.map((r) => [r.id, r]));
      const testById = new Map(existingTests.map((t) => [t.id, t]));
      const reqByExternalId = new Map();
      const reqByForeignId = new Map();
      for (const row of existingReqs) {
        const extId = row.attributes?.reqifExternalId;
        indexIdentity(reqByExternalId, extId, row);
        const fgnId = row.attributes?.reqifForeignId;
        indexIdentity(reqByForeignId, fgnId, row);
      }
      const testByExternalId = new Map();
      const testByForeignId = new Map();
      for (const row of existingTests) {
        const extId = row.attributes?.reqifExternalId;
        indexIdentity(testByExternalId, extId, row);
        const fgnId = row.attributes?.reqifForeignId;
        indexIdentity(testByForeignId, fgnId, row);
      }

      const localIdOf = (value, prefix) =>
        typeof value === 'string' && value.startsWith(prefix) ? value.slice(prefix.length) : null;
      function findExisting(item) {
        const byExt = item.target.isTest ? testByExternalId : reqByExternalId;
        const byFgn = item.target.isTest ? testByForeignId : reqByForeignId;
        const byId = item.target.isTest ? testById : reqById;
        const prefix = item.target.isTest ? 'GITSIS-TEST-' : 'GITSIS-REQ-';
        const other = item.target.isTest ? reqByExternalId : testByExternalId;
        if (other.has(item.externalId)) throw identityConflict();
        const hit = uniqueMatch(
          byExt.get(item.externalId),
          byFgn.get(item.foreignId),
          byId.get(localIdOf(item.foreignId, prefix)),
          byId.get(localIdOf(item.externalId, prefix)),
        );
        // Absolute Number tek başına modüller arasında benzersiz değildir.
        if (hit && /^\d+$/.test(item.foreignId || '') && !byExt.has(item.externalId)) throw identityConflict();
        return hit;
      }
      function registerExisting(item, row) {
        const byExt = item.target.isTest ? testByExternalId : reqByExternalId;
        const byFgn = item.target.isTest ? testByForeignId : reqByForeignId;
        byExt.set(item.externalId, row);
        if (item.foreignId) byFgn.set(item.foreignId, row);
      }

      // --- 1) PLAN: her nesne icin create / update / atla karari -----------
      const plan = [];
      const seenTargets = new Set();
      const seenForeign = new Set();
      const skippedLockedItems = [];
      let skippedLocked = 0;
      // Normal güncelleme yolundan önce önizlemede de bilinen engelleri göster.
      const skippedBlockedItems = [];
      let skippedBlocked = 0;
      const gateOf = {
        requirement: {
          locks: await lockMap(
            tx,
            pid,
            'requirement',
            existingReqs.map((r) => r.id),
          ),
          cr: await changeRequestBlockedIds(
            tx,
            pid,
            'requirement',
            existingReqs.map((r) => r.id),
          ),
        },
        testcase: {
          locks: await lockMap(
            tx,
            pid,
            'testcase',
            existingTests.map((r) => r.id),
          ),
          cr: await changeRequestBlockedIds(
            tx,
            pid,
            'testcase',
            existingTests.map((r) => r.id),
          ),
        },
      };
      let skippedEmpty = 0;
      let withoutSteps = 0;
      let removedImages = 0;
      for (const item of liveItems) {
        const label = item.title || item.externalId;
        if (duplicates.has(item.externalId)) {
          addError(`"${item.externalId}": kimlik yineleniyor. Bu kimliğin tüm satırları atlandı.`);
          continue;
        }
        const foreignKey = JSON.stringify([item.target.isTest, item.foreignId]);
        if (item.foreignId && seenForeign.has(foreignKey)) throw identityConflict();
        seenForeign.add(foreignKey);

        let title = (item.title || '').trim();
        let description = cleanRichText((item.description || '').trim());
        if ((item.description.match(/<img\b/gi) || []).length !== (description.match(/<img\b/gi) || []).length)
          throw bad('REQIF_MEDIA_INVALID', 'Görsel güvenli biçimde aktarılamadı. PNG veya JPEG kullanın.');
        if (!title && !/<(?:img|table)\b/i.test(description) && !description.replace(/<[^<>]*>/g, '').trim()) {
          skippedEmpty++;
          excluded.add(item.externalId);
          addWarning(`"${item.externalId}": başlık ve açıklama boş; kayıt oluşturulmadı.`);
          continue;
        }

        const existingRaw = findExisting(item);
        if (existingRaw && (existingRaw.type !== item.target.type || seenTargets.has(existingRaw.id)))
          throw identityConflict();
        const existing = existingRaw;
        if (existing) seenTargets.add(existing.id);
        if (existing && ((!title && existing.title) || (!description && existing.description))) {
          title ||= existing.title || '';
          description ||= existing.description || '';
          addWarning(`"${item.externalId}": boş gelen başlık veya açıklama için mevcut içerik korundu.`);
        }
        if (existing && isGitsisSource) description = keepHtml(description, existing.description);
        if (existing?.locked || existing?.approvalStatus === 'Approved') {
          // KILIT: onayli kayit icerik aktarimiyla DEGISTIRILMEZ.
          skippedLocked++;
          if (skippedLockedItems.length < 100)
            skippedLockedItems.push({ externalId: item.externalId, text_id: existing.text_id, title: existing.title });
          excluded.add(item.externalId);
          continue;
        }

        const { known, attrBag, foreign } = splitGitsisAttributes(item.customAttributes, isGitsisSource);
        if (
          known.clearance &&
          (!isValidClearanceLevel(Number(known.clearance)) ||
            Number(known.clearance) > (existing?.clearanceLevel ?? level))
        )
          throw bad('INVALID_CLEARANCE', 'Kaynak gizlilik seviyesi korunamıyor. Hedefin seviyesini denetleyin.', 403);
        // Oznitelikler: tanimli anahtarlar validateAndMergeAttributes ile
        // dogrulanir (gecersiz deger -> kayit hata listesine); tanimsiz
        // Gitsis oznitelikleri yazilmaz (uyari); yabanci (DOORS) oznitelikler
        // eskisi gibi ham saklanir.
        if (Object.keys(attrBag).some((k) => Object.hasOwn(foreign, k))) throw identityConflict();
        let stepInfo = Boolean(known.preconditions || known.steps);
        const incoming = Object.create(null);
        const extra = Object.create(null);
        let attributes;
        try {
          let defs = defsReq;
          if (item.target.isTest) {
            for (const k of STEP_NOTE_KEYS)
              if (Object.hasOwn(attrBag, k) && !defsTest.some((d) => d.key === k)) {
                stepInfo = true;
                delete attrBag[k];
              }
            // Test metinleri projede tanımsız olsa da normal düzenlemede olduğu gibi kabul edilir.
            defs = withTadDefs(defsTest, attrBag);
            for (const { owner, key, html, limit } of tadRichFields({ attributes: attrBag })) {
              const cleaned = cleanRichText(html);
              removedImages += (html.match(/<img\b/gi) || []).length - (cleaned.match(/<img\b/gi) || []).length;
              if (!hasContent(cleaned)) delete owner[key];
              else if (TAD_RICH.length + cleaned.length > limit)
                throw bad('RICH_TEXT_TOO_LARGE', `Biçimlendirme dahil en fazla ${limit} karakter girilebilir.`, 413);
              else owner[key] = TAD_RICH + cleaned;
            }
            for (const k of tadTextKeys)
              if (typeof attrBag[k] === 'string') attrBag[k] = keepField(attrBag[k], existing?.attributes?.[k]);
          }
          const defKeys = new Set(defs.map((d) => d.key));
          for (const [k, v] of Object.entries({ ...attrBag, ...foreign })) {
            if (defKeys.has(k)) incoming[k] = v;
            else if (k in foreign || LEGACY_ATTRIBUTE_KEYS.includes(k)) extra[k] = v;
            else addWarning(`"${label}": tanımsız öznitelik "${k}" atlandı.`);
          }
          const merged = validateAndMergeAttributes(
            defs,
            incoming,
            existing ? existing.attributes || {} : { priority: 'Medium' },
            {
              isCreate: !existing,
            },
          );
          attributes = {
            ...merged,
            ...extra,
            reqifExternalId: item.externalId,
            ...(item.foreignId ? { reqifForeignId: known.sourceForeignId || item.foreignId } : {}),
          };
        } catch (e) {
          excluded.add(item.externalId);
          addError(`"${label}": ${e.message}`);
          continue;
        }

        // Mevcut kayıtta tanımsız alanlar ve kaynak kimliği salt okunur. Normal
        // düzenleme yolunun kabul etmediği bir değeri doğrudan yazmaya çalışma.
        if (existing) {
          const allowed = editableKeys[item.target.isTest ? 1 : 0];
          const previous = existing.attributes || {};
          const changes = Object.create(null);
          let preserved = 0;
          for (const [key, value] of Object.entries(attributes)) {
            if (JSON.stringify(previous[key]) === JSON.stringify(value)) continue;
            const editable = allowed.has(key) || (item.target.isTest && TAD_KEYS.has(key));
            if (editable && key !== 'reqifExternalId' && key !== 'reqifForeignId') changes[key] = value;
            else preserved++;
          }
          if (preserved) addWarning(`"${label}": ${preserved} kaynak kimliği veya tanımsız alan değiştirilmedi.`);
          attributes = { ...previous, ...changes };
        }
        // YETKI: yeni kayit add_*, guncelleme write (bilesen = kaydin tipi).
        const entityType = item.target.isTest ? 'testcase' : 'requirement';
        const component = componentKeyOf(entityType, item.target.type);
        if (existing) await need('write', component);
        else {
          if (!currentModel().isCreatableType(item.target.isTest ? 'test' : 'requirement', item.target.type))
            throw bad('INVALID_FORMAT', 'Kaynak madde türü yeni kayda kapalı.');
          await need(item.target.isTest ? 'add_test' : 'add_requirement', component);
        }

        if (existing) {
          const data = { title, description, attributes, ...(known.field ? { field: known.field } : {}) };
          const changes = Object.keys(data).some((k) => JSON.stringify(data[k]) !== JSON.stringify(existing[k]));
          const lock = gateOf[entityType].locks.get(existing.id);
          const code =
            changes && lock && lock.userId !== userId
              ? 'ITEM_LOCKED'
              : changes && gateOf[entityType].cr.has(existing.id)
                ? 'CHANGE_REQUEST_REQUIRED'
                : null;
          if (code) {
            skippedBlocked++;
            if (skippedBlockedItems.length < 100)
              skippedBlockedItems.push({
                externalId: item.externalId,
                text_id: existing.text_id,
                title: existing.title,
                code,
                ...(code === 'ITEM_LOCKED' ? { holder: lock } : {}),
              });
            addWarning(
              code === 'ITEM_LOCKED'
                ? `"${existing.text_id}": başkası düzenliyor (${lock.name}); güncellenmedi.`
                : `"${existing.text_id}": imzalı belge baseline'ında; değişiklik talebi gerekir, güncellenmedi.`,
            );
            excluded.add(item.externalId);
            continue;
          }
        }

        if (existing) {
          await checkPlacement(entityType, existing.id);
          const next = { ...existing, title, description, attributes, ...(known.field ? { field: known.field } : {}) };
          await assertWorkflowAllowsEditTx(tx, pid, entityType, existing, { req: fresh, next });
          if (contentFieldsChanged(existing, next)) await assertChangeNoteTx(tx, pid, entityType, existing.id, null);
        }
        if (!existing && stepInfo) withoutSteps++;
        plan.push({
          item,
          existing,
          known,
          data: { title, description, attributes, ...(known.field ? { field: known.field } : {}) },
        });
      }

      // Önizlemede de aynı üst eşleşmesini, bağ yetkisini ve gizlilik mirasını uygula.
      // Mevcut kayıtların üstünü değiştirme.
      const english = req.acceptsLanguages('tr', 'en') === 'en';
      if (withoutSteps)
        addWarning(
          english
            ? `Preconditions and steps are not taken from the file. New tests to complete by hand: ${withoutSteps}.`
            : `${withoutSteps} yeni testin önkoşulları ve adımları dosyadan alınmadı. Bunları testlere elle ekleyin.`,
        );
      // Test alanında bulunamayan görsel alınmaz. Aynı görselin açıklamada olması aktarımı durdurur.
      const bindImages = async () => {
        const images = await bindReqifImages(tx, fresh, pid, pkg, plan, previewOnly);
        const removed = removedImages + images.removed;
        if (removed)
          addWarning(
            english
              ? `Pictures in test fields that were not found in the file and were left out: ${removed}.`
              : `Test alanlarındaki ${removed} görsel dosyada bulunamadığı için alınmadı.`,
          );
        return { attached: images.attached, unused: Math.max(0, mediaSummary.unused - images.read) };
      };
      const assertSatisfies = (parent, child) => {
        const from = { kind: 'requirement', node: parent };
        const to = { kind: 'requirement', node: child };
        if (!linkPermitted(perms, currentModel().linkType(TREE_LINK_TYPE), from, to)) {
          throw bad(
            'PERMISSION_DENIED',
            english
              ? 'You do not have permission to create a Satisfies link.'
              : 'Satisfies bağlantısı kurma yetkiniz yok.',
            403,
          );
        }
      };
      const newReqPlans = [];
      const planByExternal = new Map();
      for (const p of plan) {
        if (!p.item.target.isTest) planByExternal.set(p.item.externalId, p);
        if (p.existing) continue;
        p.newId = randomUUID();
        if (!p.item.target.isTest) newReqPlans.push(p);
      }
      for (const p of newReqPlans) {
        const ext = isGitsisSource ? p.known?.parentId : null;
        if (!ext) continue;
        const match = planByExternal.get(ext);
        const parentPlan = match?.existing ? null : match;
        const localId = localIdOf(ext, 'GITSIS-REQ-');
        const parentRow =
          parentPlan || excluded.has(ext)
            ? null
            : uniqueMatch(match?.existing, reqByExternalId.get(ext), reqById.get(localId));
        if (parentRow) {
          await need('read', componentKeyOf('requirement', parentRow.type));
          if (
            parentRow.locked ||
            parentRow.approvalStatus === 'Approved' ||
            gateOf.requirement.cr.has(parentRow.id) ||
            (gateOf.requirement.locks.has(parentRow.id) && gateOf.requirement.locks.get(parentRow.id).userId !== userId)
          )
            throw bad('REQIF_DOCUMENT_LOCKED', 'Üst kayıt düzenlemeye kapalı.', 409);
          await assertWorkflowAllowsEditTx(tx, pid, 'requirement', parentRow, { req: fresh, next: parentRow });
          await checkPlacement('requirement', parentRow.id);
        }
        const parent = parentPlan
          ? { id: parentPlan.newId, type: parentPlan.item.target.type }
          : parentRow
            ? { id: parentRow.id, type: parentRow.type }
            : null;
        if (!parent) {
          addWarning(
            english
              ? `"${p.item.externalId}": parent (${ext}) not found. The item is planned as a root.`
              : `"${p.item.externalId}": üst düğüm (${ext}) bulunamadı. Kayıt kök olarak planlandı.`,
          );
          continue;
        }
        const child = { id: p.newId, type: p.item.target.type };
        const verdict = validateParentType(child, parent);
        if (!verdict.ok) {
          addWarning(`"${p.item.externalId}": üst düğüm atlandı: ${verdict.error}`);
          continue;
        }
        assertSatisfies(parent, child);
        const link = validateLink(parent, child, TREE_LINK_TYPE, 'requirement', currentModel(), { forCreate: true });
        if (!link.ok)
          throw bad('INVALID_FORMAT', english ? 'The project rules prevent this Satisfies link.' : link.error);
        // Preserve inherited clearance in the import plan even though no parent is assigned.
        p.parentRef = parentPlan ? { plan: parentPlan } : { row: parentRow };
        addWarning(
          english
            ? 'Place new items in linked documents before assigning a parent.'
            : 'Yeni maddeleri önce haritada bağlı dokümanlara yerleştirin. Üst madde bağlantısı kurulmadı.',
        );
      }
      for (const p of newReqPlans) {
        const chain = [];
        const seen = new Set();
        let cur = p;
        while (cur && cur.depth === undefined) {
          if (seen.has(cur)) {
            chain[chain.length - 1].parentRef = null;
            addWarning(`"${cur.item.externalId}": üst düğüm zincirinde döngü; kesildi.`);
            break;
          }
          seen.add(cur);
          chain.push(cur);
          cur = cur.parentRef?.plan || null;
        }
        for (let i = chain.length - 1; i >= 0; i--) {
          const c = chain[i];
          c.depth = !c.parentRef ? 0 : c.parentRef.plan ? c.parentRef.plan.depth + 1 : 1;
        }
      }
      const requestedLevel = (p) => Number(p.known.clearance || level);
      for (const p of [...newReqPlans].sort((a, b) => a.depth - b.depth)) {
        const parentLevel = p.parentRef?.plan ? p.parentRef.plan.clearance : (p.parentRef?.row?.clearanceLevel ?? 1);
        p.clearance = Math.max(requestedLevel(p), parentLevel);
      }
      for (const p of plan) {
        if (!p.existing && p.item.target.isTest) p.clearance = requestedLevel(p);
      }

      const fingerprint = createHash('sha256')
        .update(req.file?.buffer || xmlContent)
        .update(
          JSON.stringify([
            pid,
            userId,
            level,
            importType,
            defsReq,
            defsTest,
            plan.map((p) => [p.item.externalId, p.existing?.id, p.existing?.version, p.existing?.clearanceLevel]),
            skippedLocked,
            skippedBlocked,
            skippedEmpty,
            rejected,
            [...existingReqs, ...existingTests]
              .map((x) => [x.id, x.version, x.locked, x.clearanceLevel])
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          ]),
        )
        .digest('hex');
      if (previewOnly) {
        const { attached, unused } = await bindImages();
        return {
          fingerprint,
          objects: requirements.length,
          relations: relations.length,
          modules: parsed.specifications.length,
          newItems: plan.filter((p) => !p.existing).length,
          matches: plan.filter((p) => p.existing).length,
          deleted: deletedItems.length,
          skipped: skippedLocked + skippedBlocked + skippedEmpty + rejected,
          embedded: mediaSummary.embedded,
          attached,
          unused,
          warningCount: parserWarnings.length + warningCount,
          parserWarnings: parserWarnings.slice(0, 100),
          warnings,
          errors,
          examples: plan.slice(0, 10).map(({ item, existing }) => ({
            identifier: item.externalId,
            title: item.title.slice(0, 200),
            matched: Boolean(existing),
          })),
        };
      }
      if (req.body?.fingerprint !== undefined && req.body.fingerprint !== fingerprint)
        throw bad('REIMPORT_CHANGED', 'Dosya veya eşleşmeler değişti. Önizlemeyi yenileyin.', 409);

      // --- 2) Yeni kayitlar icin text_id: once dosyadaki (Gitsis.TextId, YALNIZCA
      // kullanilmamissa), kalanlar tip bazinda uretilir. Dosya kimligi
      // `registerTextId` ile kalici kayda yazilir; daha once kullanilmis
      // (silinmis dahil) kimlik yeniden kullanilmaz, yenisi uretilir.
      const createGroups = new Map();
      for (const p of plan.filter((x) => !x.existing)) {
        const key = `${p.item.target.isTest}|${p.item.target.type}`;
        if (!createGroups.has(key)) createGroups.set(key, []);
        createGroups.get(key).push(p);
      }
      const claimedIds = new Set();
      const wantsGenerated = new Map();
      for (const key of createGroups.keys()) wantsGenerated.set(key, []);
      for (const [key, items] of createGroups) {
        for (const p of items) {
          const wanted = isGitsisSource ? p.known?.textId : null;
          let usable = null;
          if (wanted) {
            try {
              usable = validateClientTextId(wanted);
            } catch (e) {
              addWarning(
                `"${p.item.externalId}": dosyadaki text_id (${wanted}) geçersiz: ${e.message} Yeni numara üretildi.`,
              );
            }
            if (usable && claimedIds.has(usable)) {
              addWarning(`"${p.item.externalId}": text_id ${usable} dosyada tekrar ediyor; yeni numara üretildi.`);
              usable = null;
            }
            if (usable && (await isTextIdUsed(tx, pid, usable))) {
              addWarning(
                `"${p.item.externalId}": text_id ${usable} bu projede daha önce kullanılmış; yeni numara üretildi.`,
              );
              usable = null;
            }
            if (usable && !(await registerTextId(tx, pid, usable))) usable = null;
          }
          if (usable) {
            claimedIds.add(usable);
            p.text_id = usable;
          } else wantsGenerated.get(key).push(p);
        }
      }
      for (const [key, items] of wantsGenerated) {
        if (!items.length) continue;
        const [isTestStr, type] = key.split('|');
        const ids = await nextTextIdBatch(tx, pid, type, isTestStr === 'true', items.length);
        items.forEach((p, i) => (p.text_id = ids[i]));
      }

      // Bir GİTSİS paketindeki iç atıfları dosya sırasından bağımsız bağla.
      // Dış kimlik veya başlık tahmini yapma. Paket dışı hedefler normal erişim
      // kontrolünden geçer. Bekleyenler yalnız bu işlemde üretilen UUID'lerdir.
      const referenceTargets = new Map();
      const pendingItemCodes = new Map();
      if (isGitsisSource) {
        for (const p of plan) {
          const prefix = p.item.target.isTest ? 'GITSIS-TEST-' : 'GITSIS-REQ-';
          const source = localIdOf(p.item.foreignId, prefix)?.toLowerCase();
          if (!source || !/^[a-f0-9-]{36}$/.test(source)) continue;
          if (referenceTargets.has(source)) throw identityConflict();
          referenceTargets.set(source, p.existing?.id ?? p.newId);
          if (!p.existing && p.clearance <= level) pendingItemCodes.set(p.newId, p.text_id);
        }
      }
      const { attached, unused } = await bindImages();
      if (unused) addWarning(`${unused} arşiv eki desteklenen bir görselle eşleştirilemedi.`);
      const relink = (html) =>
        html.replace(/<a data-item-id="([a-f0-9-]{36})">/gi, (tag, id) => {
          const target = referenceTargets.get(id.toLowerCase());
          return target ? `<a data-item-id="${target}">` : tag;
        });
      const testFields = [];
      for (const p of plan) {
        const clearanceLevel = p.existing?.clearanceLevel ?? p.clearance;
        for (const field of tadRichFields({ attributes: p.data.attributes }, p.existing))
          if (field.owner[field.key] !== field.old)
            testFields.push({ ...field, p, clearanceLevel, html: relink(field.html) });
        if (!p.data.description.includes('data-')) continue;
        const html = await prepareRichText(tx, pid, relink(p.data.description), {
          pendingItemCodes,
          previousHtml: p.existing?.description,
          perms,
          clearanceLevel,
        });
        p.data.description = p.existing && isGitsisSource ? keepHtml(html, p.existing.description) : html;
      }
      // Test alanında hedefi bulunamayan iç atıf, eski dosyalarda aktarımı durdurmaz. Metni kalır.
      const targets = await loadRichContext(tx, pid, collectRichRefs(testFields.map((f) => f.html)), perms, {
        withFiles: false,
      });
      let plainLinks = 0;
      for (const { p, owner, key, old, clearanceLevel, html } of testFields) {
        const previousHtml = tadHtml(old) || '';
        const kept = collectRichRefs(previousHtml);
        const { items, docs, nodes } = targets.refs;
        const known = {
          items: {
            has: (id) => items.has(id) || kept.itemIds.has(id) || (!p.existing && pendingItemCodes.has(id)),
          },
          docs: { has: (id) => docs.has(id) || kept.docIds.has(id) },
          nodes: { has: (id) => nodes.has(id) || kept.nodeIds.has(id) },
        };
        const linked = hideMissingLinks(html, known, (text) => {
          plainLinks++;
          return text;
        });
        const ready = await prepareRichText(tx, pid, linked, { pendingItemCodes, previousHtml, perms, clearanceLevel });
        const value = hasContent(ready) ? keepField(TAD_RICH + ready, old) : old;
        if (value === undefined) delete owner[key];
        else owner[key] = value;
      }
      if (plainLinks)
        addWarning(
          english
            ? `Internal references in test fields without a target, kept as plain text: ${plainLinks}.`
            : `Test alanlarında hedefi bulunamayan ${plainLinks} iç atıf düz metin olarak alındı.`,
        );

      // --- 3) Yeni kayıtlar toplu, mevcut kayıtlar normal düzenleme yolundan.
      let createdReqs = 0;
      let updatedReqs = 0;
      let createdTests = 0;
      let updatedTests = 0;
      const auditRows = [];
      const unchanged = { requirement: 0, testcase: 0 };
      const createRows = { requirement: [], testcase: [] };
      const wantedPartNo = new Map(); // yeni gereksinim id -> dosyadaki Parca No
      const newRowById = new Map();

      for (const p of plan) {
        const { item, existing, data } = p;
        const isTest = item.target.isTest;
        const entityType = isTest ? 'testcase' : 'requirement';
        if (existing) {
          // Görsellerin son yerel kimlikleri belli olduktan sonra yalnız değişen
          // alanları gönder. Ortak yol kilit, talep, oy, geçmiş ve sürümü yönetir.
          const patch = {};
          for (const k of ['title', 'description', 'field']) {
            if (data[k] !== undefined && data[k] !== existing[k]) patch[k] = data[k];
          }
          const attributes = Object.entries(data.attributes).filter(
            ([k, value]) => JSON.stringify(value) !== JSON.stringify(existing.attributes?.[k]),
          );
          if (attributes.length) patch.attributes = Object.fromEntries(attributes);
          if (Object.keys(patch).length) {
            await assertWorkflowAllowsEditTx(tx, pid, entityType, existing, {
              req: fresh,
              next: { ...existing, ...data },
            });
            const updated = await itemUpdater(entityType)(
              fresh,
              pid,
              existing.id,
              { ...patch, expectedVersion: existing.version },
              { tx, versionSource: 'import' },
            );
            registerExisting(item, updated.row);
            if (!updated.changed) unchanged[entityType]++;
          } else {
            registerExisting(item, existing);
            unchanged[entityType]++;
          }
          // Eski istemciler bu iki sayaçta işlenen tüm mevcut kayıtları bekler.
          if (isTest) updatedTests++;
          else updatedReqs++;
        } else {
          const id = p.newId;
          if (p.known?.partNo) wantedPartNo.set(id, p.known.partNo);
          const newRow = {
            id,
            projectId: pid,
            text_id: p.text_id,
            type: item.target.type,
            field: data.field || null,
            status: 'In Review',
            // Yazar DOSYADAN alinmaz (sahtelenebilir) — oturumdaki kullanici.
            author: authorName,
            // İçe aktarma planında belirlenen veri etiketini koru (IMX-10).
            clearanceLevel: p.clearance,
            // Newly imported rows have no document placement. Do not link by a file-side parent ID.
            ...(isTest ? {} : { parentId: null }),
            ...data,
          };
          createRows[entityType].push(isTest ? newRow : { row: newRow, depth: p.depth });
          registerExisting(item, {
            id,
            type: item.target.type,
            text_id: p.text_id,
            title: data.title,
            attributes: data.attributes,
            locked: false,
            clearanceLevel: p.clearance,
          });
          auditRows.push({
            projectId: pid,
            action: 'CREATE',
            entityType,
            entityId: id,
            textId: p.text_id,
            message: `ReqIF içe aktarma ile oluşturuldu (${item.externalId}).`,
            actor: userId,
            clearanceLevel: p.clearance,
          });
          if (isTest) createdTests++;
          else createdReqs++;
        }
      }
      // Gereksinimler UST-DUGUM seviyesine gore (kok -> yaprak) yazilir: Parca No
      // ustun blogundan ayrilir (allocatePartNo ust satiri DB'den okur) ve FK/miras
      // tetikleyicileri ust satiri gorur. Uretilemezse null + uyari (kayip yok).
      if (createRows.requirement.length > 0) {
        const project = await tx.project.findUnique({ where: { id: pid } });
        const byDepth = new Map();
        for (const e of createRows.requirement) {
          if (!byDepth.has(e.depth)) byDepth.set(e.depth, []);
          byDepth.get(e.depth).push(e.row);
        }
        let partNoMissing = 0;
        const taken = new Set(); // bu aktarımda verilen numaralar
        for (const depth of [...byDepth.keys()].sort((a, b) => a - b)) {
          const rowsAtDepth = byDepth.get(depth);
          for (const row of rowsAtDepth) {
            newRowById.set(row.id, row);
            try {
              // Round-trip: dosyadaki Parca No gecerli, kullanilmamis ve ust blogu ile
              // uyumluysa aynen korunur; degilse yeniden atanir.
              const wanted = wantedPartNo.get(row.id);
              let kept = null;
              if (wanted) {
                const { format } = configOf(project);
                const getParent = (id) => newRowById.get(id) || reqById.get(id);
                const parentLike = row.parentId ? getParent(row.parentId) : null;
                const expectBlock = await inheritedChildBlock(parentLike, format, getParent);
                const block = blockOf(wanted, format); // ek bicimde blok yoktur
                if (!isAcceptedPartNo(wanted, format)) {
                  addWarning(`"${row.text_id}": dosyadaki Parça No (${wanted}) biçime uymuyor; yeni numara atandı.`);
                } else if (expectBlock && block && block !== expectBlock) {
                  addWarning(`"${row.text_id}": Parça No ${wanted} üst düğümün bloğuna uymuyor; yeni numara atandı.`);
                } else if (taken.has(wanted) || (await partNoHolder(tx, pid, wanted))) {
                  addWarning(`"${row.text_id}": Parça No ${wanted} bu projede zaten kullanılıyor; yeni numara atandı.`);
                } else {
                  await registerPartNo(tx, pid, wanted);
                  kept = wanted;
                }
              }
              row.partNo = kept ?? (await allocatePartNo(tx, pid, row.parentId || null, project));
              taken.add(row.partNo);
              auditRows.push({
                projectId: pid,
                action: 'PARTNO_ASSIGN',
                entityType: 'requirement',
                entityId: row.id,
                textId: row.partNo,
                field: PART_NO_AUDIT_FIELD,
                newValue: row.partNo,
                message: `Parça No atandı: ${row.partNo} (${row.text_id}).`,
                actor: userId,
                clearanceLevel: row.clearanceLevel,
              });
            } catch {
              row.partNo = null;
              partNoMissing++;
            }
          }
          for (const part of chunk(rowsAtDepth, CHUNK)) await tx.requirement.createMany({ data: part });
        }
        if (partNoMissing > 0) {
          addWarning(`${partNoMissing} gereksinime Parça No atanamadı (boş bırakıldı); sonradan tamamlanabilir.`);
        }
      }
      for (const part of chunk(createRows.testcase, CHUNK)) await tx.testCase.createMany({ data: part });
      for (const part of chunk(auditRows, CHUNK)) await tx.auditLog.createMany({ data: part });

      // Kaynakta silinmis nesneler: gorunur kayit OLUSTURMADAN numarasini
      // emekliye ayir (Requirement VEYA TestCase tarafinda, hedef tipine
      // gore). Ayni externalId icin DAHA ONCE emekliye ayrilmis bir numara
      // varsa (tekrar ice aktarma) IKINCI bir numara TUKETILMEZ — dedupe, bu
      // projede daha once yazilmis "*-retired" audit kayitlarina bakilarak
      // yapilir.
      const deletedIds = deletedItems.map((x) => x.externalId);
      const existingRetirements = deletedIds.length
        ? await tx.$queryRaw`SELECT DISTINCT "newValue" FROM "AuditLog"
        WHERE "projectId" = ${pid} AND "entityType" IN ('requirement-retired', 'testcase-retired')
        AND field = 'reqifExternalId' AND "newValue" = ANY(${deletedIds}::text[])`
        : [];
      const alreadyRetired = new Set(existingRetirements.map((r) => r.newValue).filter(Boolean));
      const newRetirements = deletedItems.filter((r) => !alreadyRetired.has(r.externalId));
      const retireGroups = new Map();
      for (const item of newRetirements) {
        const key = `${item.target.isTest}|${item.target.type}`;
        if (!retireGroups.has(key)) retireGroups.set(key, []);
        retireGroups.get(key).push(item);
      }
      let retiredCount = 0;
      for (const [key, items] of retireGroups) {
        const [isTestStr, type] = key.split('|');
        const isTest = isTestStr === 'true';
        const ids = await nextTextIdBatch(tx, pid, type, isTest, items.length);
        await tx.auditLog.createMany({
          data: items.map((item, i) => ({
            projectId: pid,
            action: 'DELETE',
            entityType: isTest ? 'testcase-retired' : 'requirement-retired',
            clearanceLevel: level,
            textId: ids[i],
            field: 'reqifExternalId',
            newValue: item.externalId,
            message: `ReqIF içe aktarımda kaynak sistemde silinmiş olarak işaretlenmiş nesne: "${item.title || item.externalId}". Numara emekliye ayrıldı, görünür kayıt oluşturulmadı.`,
            actor: userId,
          })),
        });
        retiredCount += items.length;
      }

      // İzlenebilirlik Bağlarını Ekle — Satisfies (Requirement<->Requirement)
      // VE Verifies (Requirement<->TestCase) desteklenir. SPEC-RELATION
      // kaynak/hedef yönü araca göre değişebildiğinden (kimi araçlarda
      // "source" alt seviye, kimisinde üst seviyedir) Satisfies için her iki
      // yön de denenir; Verifies yönü ise endpoint TÜRÜNDEN (hangisi
      // Requirement, hangisi TestCase) kesin olarak belirlenir.
      const endpointIds = [...hits.requirement, ...hits.testcase];
      const existingLinks =
        relations.length && endpointIds.length
          ? await tx.$queryRaw`SELECT "fromId", "toId", type FROM "TraceabilityLink"
          WHERE "projectId" = ${pid} AND "fromId" = ANY(${endpointIds}::text[])
            AND "toId" = ANY(${endpointIds}::text[]) LIMIT 100001`
          : [];
      if (existingLinks.length > 100000) throw bad('EXTRACT_LIMIT', 'Bağlantı kapsamını daraltın.', 413);
      const linkKey = (fromId, toId, type) => `${fromId}|${toId}|${type}`;
      const seenLinks = new Set(existingLinks.map((l) => linkKey(l.fromId, l.toId, l.type)));

      function resolveEndpoint(externalId) {
        if (excluded.has(externalId)) return null;
        if (reqByExternalId.has(externalId) && testByExternalId.has(externalId)) throw identityConflict();
        const req = reqByExternalId.get(externalId);
        if (req) return { ...req, kind: 'requirement' };
        const test = testByExternalId.get(externalId);
        if (test) return { ...test, kind: 'testcase' };
        return null;
      }

      let skippedLinks = 0;
      let skippedLockedLinks = 0;
      const pendingLinks = [];
      const pendingLinkMeta = [];
      const parentCandidates = new Map();
      function queueLink(from, to, type) {
        const key = linkKey(from.id, to.id, type);
        if (seenLinks.has(key)) return;
        seenLinks.add(key);
        pendingLinks.push({ id: randomUUID(), projectId: pid, fromId: from.id, toId: to.id, type, createdBy: userId });
        pendingLinkMeta.push({ from: from.text_id, to: to.text_id });
        // Yalnız yeni ve üstü olmayan kayıtlar, tek bir uygun açık bağdan üst alabilir.
        const child = newRowById.get(to.id);
        if (
          type === TREE_LINK_TYPE &&
          child &&
          !child.parentId &&
          currentModel().isPrimaryParentType(from.type, child.type)
        ) {
          parentCandidates.set(to.id, parentCandidates.has(to.id) ? null : from);
        }
      }
      // Only previously placed, visible items can have a direct mapped relation.
      const mapCheck = await loadMapItemLinks(tx, pid, endpointIds);
      const unresolvedRelIds = new Set();
      const sourceIds = new Set(liveItems.map((x) => x.externalId));
      for (const rel of relations) {
        if (!sourceIds.has(rel.sourceExternalId) && !sourceIds.has(rel.targetExternalId)) {
          skippedLinks++;
          unresolvedRelIds.add(rel.relationId);
          continue;
        }
        const src = resolveEndpoint(rel.sourceExternalId);
        const tgt = resolveEndpoint(rel.targetExternalId);
        if (!src || !tgt) {
          skippedLinks++;
          unresolvedRelIds.add(rel.relationId);
          continue;
        }

        for (const end of [src, tgt]) await need('read', componentKeyOf(end.kind, end.type));
        let fromObj;
        let toObj;
        let linkType;
        let toKind;
        const customType = isGitsisSource && rel.typeName ? currentModel().linkType(rel.typeName) : null;
        if (customType && !customType.isSystem) {
          // 1b: ozel bag tipi (anahtariyla): yon dosyadaki gibi; kurala uymayan atlanir.
          fromObj = src;
          toObj = tgt;
          linkType = customType.key;
          toKind = tgt.kind === 'testcase' ? 'test' : 'requirement';
        } else if (['verifies', 'verify', 'doğrular', 'dogrular'].includes(rel.typeName)) {
          if (src.kind === 'requirement' && tgt.kind === 'testcase') {
            fromObj = src;
            toObj = tgt;
          } else if (src.kind === 'testcase' && tgt.kind === 'requirement') {
            fromObj = tgt;
            toObj = src;
          } else {
            skippedLinks++;
            continue;
          }
          linkType = VERIFICATION_LINK_TYPE;
          toKind = 'test';
        } else if (['satisfies', 'satisfy'].includes(rel.typeName)) {
          if (src.kind !== 'requirement' || tgt.kind !== 'requirement') {
            skippedLinks++;
            continue;
          }
          fromObj = src;
          toObj = tgt;
          linkType = TREE_LINK_TYPE;
          toKind = 'requirement';
        } else {
          skippedLinks++;
          addWarning(
            `İlişki desteklenmiyor (${rel.typeName || rel.linkTypeHint}): ${rel.sourceExternalId} → ${rel.targetExternalId}.`,
          );
          continue;
        }

        let mapped = mapCheck(fromObj.id, toObj.id, linkType);
        if (!mapped.ok && linkType === TREE_LINK_TYPE && mapCheck(toObj.id, fromObj.id, linkType).ok) {
          [fromObj, toObj] = [toObj, fromObj];
          mapped = mapCheck(fromObj.id, toObj.id, linkType);
        }
        if (!mapped.ok) {
          skippedLinks++;
          addWarning(mapped.error);
          continue;
        }
        const verdict = validateLink(fromObj, toObj, linkType, toKind, currentModel(), {
          fromKind: fromObj.kind === 'testcase' ? 'test' : fromObj.kind,
          forCreate: true,
        });
        if (!verdict.ok) {
          skippedLinks++;
          addWarning(`Bağlantı kurulamadı (${src.type} ↔ ${tgt.type}): ${verdict.error}`);
          continue;
        }

        const key = linkKey(fromObj.id, toObj.id, linkType);
        if (seenLinks.has(key)) continue;
        // KILIT: kilitli (onayli) uca yeni bag eklenmez.
        if (
          fromObj.locked ||
          toObj.locked ||
          fromObj.approvalStatus === 'Approved' ||
          toObj.approvalStatus === 'Approved'
        ) {
          skippedLockedLinks++;
          continue;
        }
        if (
          [fromObj, toObj].some(
            (o) =>
              gateOf[o.kind].cr.has(o.id) ||
              (gateOf[o.kind].locks.has(o.id) && gateOf[o.kind].locks.get(o.id).userId !== userId),
          )
        ) {
          skippedLockedLinks++;
          continue;
        }
        for (const end of [fromObj, toObj]) {
          if (reqById.has(end.id) || testById.has(end.id)) {
            await checkPlacement(end.kind, end.id);
            await assertWorkflowAllowsEditTx(tx, pid, end.kind, end, { req: fresh, next: end });
          }
        }
        if (linkType === VERIFICATION_LINK_TYPE) {
          await need('link_verifies', componentKeyOf('testcase', toObj.type));
        } else if (customType && !customType.isSystem) {
          // 1b: ozel bag tipi — POST /links ile ayni kural: permissionKey, uclardan
          // birinin (link_satisfies) ya da testin (link_verifies) bileseni.
          const ends = [fromObj, toObj].map((o) =>
            componentKeyOf(o.kind === 'testcase' ? 'testcase' : 'requirement', o.type),
          );
          const key = customType.permissionKey;
          const comps = key === 'link_verifies' ? ends.filter((c) => c.startsWith('test-')) : ends;
          let okAny = false;
          for (const c of comps.length ? comps : [null]) {
            try {
              await need(key, c);
              okAny = true;
              break;
            } catch {
              // diger uc denenir
            }
          }
          if (!okAny) await need(key, comps[0] ?? null);
        } else {
          assertSatisfies(fromObj, toObj);
        }
        queueLink(fromObj, toObj, linkType);
      }

      await assertItemReviewReasonTx(
        tx,
        pendingLinks.flatMap((l) => [l.fromId, l.toId]),
      );
      for (const part of chunk(pendingLinks, CHUNK)) await tx.traceabilityLink.createMany({ data: part });
      for (let off = 0; off < pendingLinks.length; off += CHUNK) {
        await tx.auditLog.createMany({
          data: pendingLinks.slice(off, off + CHUNK).map((l, i) => ({
            projectId: pid,
            action: 'LINK',
            entityType: 'link',
            entityId: l.id,
            textId: `${pendingLinkMeta[off + i].from} -> ${pendingLinkMeta[off + i].to}`,
            message: `Bağlantı kuruldu (ReqIF içe aktarma): ${pendingLinkMeta[off + i].from} «${l.type}» ${pendingLinkMeta[off + i].to}.`,
            actor: userId,
            reason: scopeReason(),
          })),
        });
      }

      for (const [childId, parent] of parentCandidates) {
        const child = newRowById.get(childId);
        if (parent && (await adoptParentFromLinkTx(tx, pid, parent, child, { actor: userId })).adopted) continue;
        addWarning(
          english
            ? `"${child.text_id}": Satisfies links retained. Check the parent candidates, clearance and possible cycles.`
            : `"${child.text_id}": Satisfies bağlantıları korundu. Üst adaylarını, gizlilik düzeyini ve olası döngüleri denetleyin.`,
        );
      }
      // Ortak güncelleyicilerin durum yayılımını aynı işlemde tek kez yap.
      await recomputeStatusesBulk(tx, pid, { actor: userId, inTransaction: true });

      // Ayristirici uyarilari (DUPLICATE_IDENTIFIER / EMPTY_OBJECT / DANGLING_RELATION).
      // Bir iliski ucu dosyada yoksa ama onceki bir ice aktarmayla projede varsa (cok
      // modullu akis) cozulmustur ve uyari sayilmaz.
      const parserNotes = (parserWarnings || []).filter(
        (w) => w.code !== 'DANGLING_RELATION' || unresolvedRelIds.has(w.identifier),
      );
      const noteCounts = {};
      for (const w of parserNotes) noteCounts[w.code] = (noteCounts[w.code] || 0) + 1;
      const noteSummary = Object.entries(noteCounts)
        .map(([c, n]) => `${c}=${n}`)
        .join(', ');
      const changedRequirements = updatedReqs - unchanged.requirement;
      const changedTestCases = updatedTests - unchanged.testcase;
      const outcome =
        rejected ||
        warningCount ||
        parserNotes.length ||
        skippedLocked ||
        skippedBlocked ||
        skippedLockedLinks ||
        skippedLinks ||
        skippedEmpty
          ? 'uyarılarla tamamlandı'
          : 'tamamlandı';

      await tx.auditLog.create({
        data: {
          projectId: pid,
          action: 'IMPORT',
          entityType: 'requirement',
          message: `ReqIF içe aktarma ${outcome}: ${createdReqs} yeni gereksinim, ${changedRequirements} güncellendi, ${createdTests} yeni test, ${changedTestCases} güncellendi, ${retiredCount} numara emekliye ayrıldı (kaynakta silinmiş), ${pendingLinks.length} bağlantı eklendi, ${skippedLinks + skippedLockedLinks} bağlantı atlandı, ${skippedLocked + skippedBlocked} kayıt engellendi, ${rejected} hata reddedildi, ${warningCount} uyarı${noteSummary ? ` (ayrıştırıcı: ${noteSummary})` : ''}.`,
          clearanceLevel: level,
          actor: userId,
        },
      });

      return {
        importedRequirements: createdReqs,
        updatedRequirements: updatedReqs,
        importedTestCases: createdTests,
        updatedTestCases: updatedTests,
        changedRequirements,
        changedTestCases,
        unchanged: unchanged.requirement + unchanged.testcase,
        retiredRequirements: retiredCount,
        importedLinks: pendingLinks.length,
        skippedLinks,
        skippedLocked,
        skippedLockedLinks,
        skippedEmpty,
        rejected,
        warningCount,
        media: { ...mediaSummary, attached, unused },
        totalRequirementsInFile: requirements.length,
        totalRelationsInFile: relations.length,
        skippedLockedItems,
        skippedBlocked,
        skippedBlockedItems,
        parserNotes,
        noteCounts,
      };
    };
    const run = (tx) => withDocxWriteScope(tx, req, pid, (fresh) => analyse(tx, fresh));
    if (previewOnly) return res.json(await prisma.$transaction(run, TX_OPTIONS));
    const result = await projectTxFor(prisma, pid, run);

    const { skippedLockedItems, skippedBlockedItems, parserNotes, noteCounts, ...stats } = result;
    const hasIssues = Boolean(
      rejected ||
      warningCount ||
      parserNotes.length ||
      result.skippedLocked ||
      result.skippedBlocked ||
      result.skippedLinks ||
      result.skippedLockedLinks ||
      result.skippedEmpty,
    );
    const retiredNote = result.retiredRequirements > 0 ? `, ${result.retiredRequirements} numara emekliye ayrıldı` : '';
    const testNote =
      result.importedTestCases > 0 || result.updatedTestCases > 0
        ? `, ${result.importedTestCases} yeni test, ${result.changedTestCases} test güncellendi`
        : '';
    const lockedNote = result.skippedLocked > 0 ? `, ${result.skippedLocked} kilitli kayıt atlandı` : '';
    const errorNote = rejected ? `, ${rejected} kayıt hatalı (reddedildi)` : '';
    return res.status(200).json({
      success: true,
      message: `ReqIF ${hasIssues ? 'uyarılarla içe aktarıldı' : 'başarıyla içe aktarıldı'}: ${result.importedRequirements} yeni, ${result.changedRequirements} güncellendi${testNote}${retiredNote}, ${result.importedLinks} bağlantı eklendi${lockedNote}${errorNote}.`,
      stats,
      skippedLocked: result.skippedLocked,
      skippedLockedItems,
      skippedBlocked: result.skippedBlocked,
      skippedBlockedItems,
      errors,
      warnings,
      // Ayristirici bulgulari: [{code, identifier, message}] (en cok 100) + kod bazinda sayilar.
      parserWarnings: parserNotes.slice(0, 100),
      parserWarningCounts: noteCounts,
      partial: hasIssues,
    });
  } catch (error) {
    fail(res, error, 'ReqIF import');
  }
}

// Hata, basliklar gonderilmeden once ise normal JSON hata; akis baslamissa
// baglanti kesilir (yarim dosya gecerli gorunmesin).
function failExport(res, e, label) {
  if (res.headersSent) {
    logServerError(res, `traceability.${label}.stream`, e);
    res.destroy();
    return;
  }
  fail(res, e, label);
}

/**
 * Excel dosyasının derecesi: basılan gereksinim, test ve bağların en yükseği. Okunamayan uç basılmaz ve
 * sayılmaz. `texts` açıklamaların da basıldığını söyler, o zaman metindeki atıfların hedefi de sayılır.
 */
async function workbookMarking(req, pid, scope, { treeLinks = [], texts = false } = {}) {
  const clr = currentClearance() ?? 5;
  const [{ level }] = await prisma.$queryRaw`
    SELECT GREATEST(1, MAX(r."clearanceLevel"), MAX(v.level))::int AS level
    FROM "Requirement" r
    LEFT JOIN (
      SELECT l."fromId", GREATEST(l."clearanceLevel", t."clearanceLevel") AS level
      FROM "TraceabilityLink" l
      JOIN "TestCase" t ON t."id" = l."toId" AND t."projectId" = l."projectId"
      WHERE l."projectId" = ${pid} AND l."type" = 'Verifies' AND l."clearanceLevel" <= ${clr}
        AND t."clearanceLevel" <= ${clr} AND t."deletedAt" IS NULL AND t.type = ANY(${scope.testTypes}::text[])
    ) v ON v."fromId" = r."id"
    WHERE r."projectId" = ${pid} AND r."clearanceLevel" <= ${clr} AND r."deletedAt" IS NULL
      AND r.type = ANY(${scope.reqTypes}::text[])`;
  let marking = level;
  for (const link of treeLinks) marking = Math.max(marking, link.clearanceLevel);
  if (!texts || marking >= clr) return marking;
  const perms = await userPermissions(prisma, req);
  let after = '';
  for (;;) {
    const part = await prisma.requirement.findMany({
      where: {
        projectId: pid,
        type: { in: scope.reqTypes },
        text_id: { gt: after },
        description: { contains: 'data-', mode: 'insensitive' },
      },
      orderBy: { text_id: 'asc' },
      take: EXPORT_LIMITS.chunk,
      select: { text_id: true, description: true },
    });
    const htmls = part.map((r) => r.description);
    if (htmls.some((html) => hasUnknownRichData(html))) return clr;
    const refs = await richRefsClearance(prisma, pid, collectRichRefs(htmls), perms, { files: false });
    marking = Math.max(marking, refs.references);
    if (part.length < EXPORT_LIMITS.chunk) return marking;
    after = part[part.length - 1].text_id;
  }
}

/** Dereceyi denetler, denetim kaydını ve başlıkları yazar. Kayıt yazılamazsa dosya üretilmez. */
async function openWorkbook(req, res, pid, marking, { fileStem, report, message }) {
  assertClearance(marking);
  await withAccessScope(marking, async () => {
    await prisma.auditLog.create({
      data: {
        projectId: pid,
        action: 'EXPORT',
        entityType: 'link-matrix',
        actor: req.auth?.userId ?? null,
        field: 'xlsx',
        clearanceLevel: marking,
        newValue: JSON.stringify({ format: 'xlsx', report, marking }),
        message,
      },
    });
  });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  // Not: HTTP header'ı non-ASCII kabul etmez; dosya adı ISO-8859-1 güvenli.
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileStem}_${new Date().getTime()}.xlsx"`);
}

/** Derece yazım sırasında yükselirse damga eksik kalır. Akış kesilir, dosya tamamlanmaz. */
function assertPrintedLevel(rows, marking) {
  if (rows.some((row) => row.level > marking))
    throw bad('EXPORT_CHANGED', 'Gizlilik derecesi çıktı sırasında değişti. Yeniden deneyin.', 409);
}

async function writeWithBackpressure(res, data) {
  if (!res.write(data)) await new Promise((resolve) => res.once('drain', resolve));
}

/**
 * Bir findMany'yi cursor ile parca parca okur (EXPORT_LIMITS.chunk).
 * orderBy tekil bir alan olmali (text_id veya id; ikisi de proje icinde tekil).
 */
async function readAllChunked(findMany, orderBy) {
  const out = [];
  let cursor;
  for (;;) {
    const part = await findMany({
      orderBy,
      take: EXPORT_LIMITS.chunk,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const row of part) out.push(row);
    if (part.length < EXPORT_LIMITS.chunk) break;
    cursor = part[part.length - 1].id;
  }
  return out;
}

/**
 * GET /api/projects/:pid/traceability/export/reqif
 * Gereksinim + Test Senaryosu verisini standart ReqIF 1.0 (.reqif ya da
 * .reqifz) formatinda export eder — DOORS'a (ReqIF Exchange) ice
 * aktarilabilir ve daha sonra Gitsis'e KAYIPSIZ geri aktarilabilir (bkz.
 * reqifExporter.js basindaki round-trip aciklamasi).
 *
 * Query parametreleri:
 *   layer   - bir REQ_TYPE degeri (opsiyonel). Verilirse SADECE o katmandaki
 *             gereksinimler export edilir (test senaryolari HARIC tutulur —
 *             bu, tek bir DOORS modulune karsilik gelen "katman bazli"
 *             export'tur). Verilmezse TUM katmanlar + tum test senaryolari
 *             TEK dosyada, her biri kendi SPECIFICATION'inda export edilir.
 *   format  - 'reqif' (duz XML, varsayilan) ya da 'reqifz' (ZIP).
 */
router.get('/export/reqif', async (req, res) => {
  try {
    const pid = req.params.pid;
    const scope = await traceReadScope(req);
    const { reqTypes, testTypes } = scope;
    // Express sorgu anahtarı sınırını aşan bir layer da filtresiz dışa aktarıma dönüşmemeli.
    const queryStart = req.originalUrl.indexOf('?');
    const query = new URLSearchParams(queryStart < 0 ? '' : req.originalUrl.slice(queryStart + 1));
    const layers = query.getAll('layer');
    const [layer] = layers;
    if (
      layers.length > 1 ||
      [...query.keys()].some((key) => key.startsWith('layer[')) ||
      (layer !== undefined && (!layer.trim() || !reqTypesNow().includes(layer)))
    ) {
      throw bad('INVALID_LAYER', 'Tek bir geçerli gereksinim katmanı seçin.');
    }
    if (layer !== undefined && !reqTypes.includes(layer)) {
      throw bad('PERMISSION_DENIED', 'Seçilen katmanı okuma yetkiniz yok.', 403);
    }
    const format = req.query.format === 'reqifz' ? 'reqifz' : 'reqif';

    // SATIR TAVANI (PERF-08): veri okunmadan once sayilir; asilirsa 413.
    const reqWhere = { projectId: pid, type: { in: layer ? [layer] : reqTypes } };
    const [reqCount, testCount, linkCount] = await Promise.all([
      prisma.requirement.count({ where: reqWhere }),
      layer ? Promise.resolve(0) : prisma.testCase.count({ where: { projectId: pid, type: { in: testTypes } } }),
      readableTraceLinks(pid, scope, { count: true }),
    ]);
    assertExportRows(
      reqCount + testCount + linkCount,
      'ReqIF export',
      Math.min(EXPORT_LIMITS.maxRows, EXPORT_LIMITS.maxReqifRows),
    );

    // Anahtar-kume (cursor) parcalariyla okuma: tek devasa sorgu/sonuc yok.
    const [project, requirements, testCases, links] = await Promise.all([
      prisma.project.findUnique({ where: { id: pid }, select: { name: true } }),
      readAllChunked((args) => prisma.requirement.findMany({ ...args, where: reqWhere }), { text_id: 'asc' }),
      layer
        ? Promise.resolve([])
        : readAllChunked(
            (args) => prisma.testCase.findMany({ ...args, where: { projectId: pid, type: { in: testTypes } } }),
            {
              text_id: 'asc',
            },
          ),
      readableTraceLinks(pid, scope),
    ]);

    if (requirements.length === 0 && testCases.length === 0) {
      return res
        .status(400)
        .json({ error: 'Dışa aktarılacak gereksinim veya test senaryosu bulunamadı.', code: 'NO_EXPORT_RECORDS' });
    }

    // Adim 10 (5b kalani): yasam dongusu kullanan projede ogelere Gitsis.WorkflowState
    // (etkin durum anahtari); geri ice aktarmada okunmaz (durum gecisle degisir).
    const withWorkflowState = await lifecycleInUse(prisma, pid, scope);
    if (withWorkflowState) {
      const rs = await effectiveStateMap(prisma, pid, 'requirement', requirements);
      const ts = await effectiveStateMap(prisma, pid, 'testcase', testCases);
      for (const r of requirements) r.workflowStateKey = rs.get(r.id)?.key;
      for (const t of testCases) t.workflowStateKey = ts.get(t.id)?.key;
    }
    // ReqIF parca parca uretilir (buildReqIFChunks); tek dev dizge kurulmaz.
    res.set('Cache-Control', 'no-store');
    const imagePaths = new Map();
    const images = await packageReqifImages(prisma, pid, [...requirements, ...testCases], {
      zipped: format === 'reqifz',
      perms: await userPermissions(prisma, req),
      imagePaths,
    });
    const reqifArgs = { projectName: project?.name, requirements, testCases, links };
    // Kimlik çakışmasını ZIP başlığını dahi göndermeden yakala.
    const stream = buildReqIFChunks(reqifArgs, {
      withWorkflowState,
      strictIdentifiers: true,
      imagePaths,
      english: req.acceptsLanguages('tr', 'en') === 'en',
    });
    const first = await stream.next();
    const writeReqIF = async (write) => {
      if (!first.done) await write(first.value);
      for await (const part of stream) await write(part);
    };

    const baseName = [safeFileName(project?.name), layer && safeFileName(layer), localDay()].filter(Boolean).join('_');
    if (format === 'reqifz') {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.reqifz"`);
      const zip = new ZipStreamWriter(res);
      await zip.addEntry(`${baseName}.reqif`, writeReqIF);
      // Asama 6: metindeki kutuphane gorselleri .reqifz icinde gomulu nesne olarak
      // (files/<kimlik>.<uzanti>); yalniz cagiranin gorebildigi gorseller.
      for (const image of images) await zip.addFile(image.name, image.data);
      return await zip.finish();
    }
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.reqif"`);
    await writeReqIF((part) => writeWithBackpressure(res, part));
    return res.end();
  } catch (error) {
    failExport(res, error, 'ReqIF export');
  }
});

/**
 * GET /api/traceability/export/matrix
 * Traceability matrix'i Excel formatında export et
 * Issue #15: Tüm veri belleğe alınıp JS filter/find ile eşleştirilmez;
 * Requirement ← Verifies-link → TestCase tek SQL JOIN ile çekilir.
 * PERF-08: gereksinimler text_id anahtar-kume parcalariyla (EXPORT_LIMITS.chunk)
 * okunur ve .xlsx satir satir akitilir (xlsxStream.js); satir tavani asilirsa 413.
 * Query params: pid (projectId) - ZORUNLU
 */
router.get('/export/matrix', async (req, res) => {
  try {
    const pid = req.params.pid;
    const scope = await traceReadScope(req);
    const { reqTypes, testTypes } = scope;
    const clr = currentClearance() ?? 5;

    // Uretilecek satir sayisi (gereksinim basina max(1, bag sayisi)) — tavan on-kontrolu.
    const [{ n: sheetRows }] = await prisma.$queryRaw`
      SELECT COUNT(*)::int AS n
      FROM "Requirement" r
      LEFT JOIN "TraceabilityLink" l
        ON l."projectId" = r."projectId" AND l."fromId" = r."id" AND l."type" = 'Verifies'
        AND l."clearanceLevel" <= ${clr}
        AND EXISTS (SELECT 1 FROM "TestCase" vt WHERE vt.id = l."toId" AND vt."projectId" = r."projectId" AND vt."clearanceLevel" <= ${clr} AND vt."deletedAt" IS NULL AND vt.type = ANY(${testTypes}::text[]))
      LEFT JOIN "TestCase" t
        ON t."id" = l."toId" AND t."projectId" = r."projectId" AND t."clearanceLevel" <= ${clr} AND t."deletedAt" IS NULL AND t.type = ANY(${testTypes}::text[])
      WHERE r."projectId" = ${pid} AND r."clearanceLevel" <= ${clr} AND r."deletedAt" IS NULL AND r.type = ANY(${reqTypes}::text[])`;
    assertExportRows(sheetRows, 'İzlenebilirlik matrisi');

    const totalTests = await prisma.testCase.count({ where: { projectId: pid, type: { in: testTypes } } });
    const [projectRow, exporterName, satisfiesLinks] = await Promise.all([
      prisma.project.findUnique({ where: { id: pid }, select: { name: true } }),
      authorNameOf(req),
      readableTraceLinks(pid, scope, { count: true, type: TREE_LINK_TYPE }),
    ]);
    const projectName = projectRow?.name ?? '';
    // Adim 10 (5b kalani): yasam dongusu kullanan projede son sutun etkin durum adi
    // (kullanmayan projede cikti bayt bayt bugunku gibi).
    const withState = await lifecycleInUse(prisma, pid, scope);

    // Generic items take their reporting level from their visible document.
    // Never infer the level from a code or a user-entered title.
    const levels = new Map([
      ['customer', 'user'],
      ['system', 'system'],
      ['subsystem', 'subsystem'],
      ['software-high', 'system'],
      ['software-low', 'subsystem'],
    ]);
    const placements = await prisma.$queryRaw`SELECT n."requirementId" AS id, dt.role
      FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
      JOIN "DocumentType" dt ON dt."projectId" = d."projectId" AND dt.key = d."typeKey"
      WHERE n."projectId" = ${pid} AND n.kind = 'requirement' AND n."requirementId" IS NOT NULL
        AND n."clearanceLevel" <= ${clr} AND d."clearanceLevel" <= ${clr}`;
    const levelById = new Map(placements.map(({ id, role }) => [id, levels.get(role)]));
    const SAT_SHEETS = [
      { name: 'Satisfies Kullanici-Sistem', parent: 'user', child: 'system' },
      { name: 'Satisfies Sistem-SW-HW', parent: 'system', child: 'subsystem' },
      { name: 'Satisfies Kullanici-SW-HW', parent: 'user', child: 'subsystem' },
    ];
    const knownPair = (link) =>
      SAT_SHEETS.some(
        ({ parent, child }) => levelById.get(link.fromId) === parent && levelById.get(link.toId) === child,
      );
    const satLinks = await readableTraceLinks(pid, scope, { type: TREE_LINK_TYPE });
    // Free-form maps may also connect custom roles or same-level documents.
    const otherLinks = satLinks.filter((link) => !knownPair(link));
    if (otherLinks.length)
      SAT_SHEETS.push({
        name: 'Satisfies Diğer',
        rowIds: new Set(otherLinks.map((l) => l.fromId)),
        colIds: new Set(otherLinks.map((l) => l.toId)),
      });
    const marking = await workbookMarking(req, pid, scope, { treeLinks: satLinks, texts: true });
    await openWorkbook(req, res, pid, marking, {
      fileStem: 'Traceability_Matrix',
      report: 'matrix',
      message: 'İzlenebilirlik matrisi dışa aktarıldı (xlsx).',
    });
    const banner = markText(MARKS.tr, marking);
    const xlsx = new XlsxStreamWriter(res, ['Traceability Matrix', 'Summary', ...SAT_SHEETS.map((x) => x.name)]);
    await xlsx.start();

    let totalRequirements = 0;
    let linkedRequirements = 0;
    let totalLinks = 0;

    // D1: son sutun bag gerekcesi (yasam dongusu sutunundan sonra; onceki sutunlar yerinde kalir).
    const matrixWidths = [12, 20, 30, 12, 10, 10, 20, 15, 12, 12, ...(withState ? [18] : []), 30];
    await xlsx.addSheet('Traceability Matrix', { widths: matrixWidths, banner }, async (sheet) => {
      await sheet.addRow(
        [
          'Gereksinim ID',
          'Gereksinim Başlığı',
          'Açıklama',
          'Durum',
          'Öncelik',
          'Test ID',
          'Test Başlığı',
          'Link Tipi',
          'Test Durum',
          'Kapsama (%)',
          ...(withState ? ['Yaşam Döngüsü Durumu'] : []),
          'Bağlantı Gerekçesi',
        ],
        XLSX_STYLE.HEADER_BLUE,
      );

      let lastTextId = '';
      for (;;) {
        // Tek sorgu: her (gereksinim, Verifies bağı) çifti bir satır; bağı olmayan
        // gereksinimler test alanları NULL tek satır olarak gelir. Alt sorgu
        // gereksinimleri parcalar; bir gereksinimin satirlari asla bolunmez.
        const joinRows = await prisma.$queryRaw`
            SELECT r."id" AS "reqId",
                   r."text_id" AS "reqTextId",
                   r."title" AS "reqTitle",
                   r."description" AS "reqDescription",
                   r."status" AS "reqStatus",
                   r."type" AS "reqType",
                   r."workflowState" AS "reqWorkflowState",
                   r."approvalStatus" AS "reqApprovalStatus",
                   r."attributes"->>'priority' AS "reqPriority",
                   l."id" AS "linkId",
                   l."rationale" AS "linkRationale",
                   t."id" AS "testId",
                   t."text_id" AS "testTextId",
                   t."title" AS "testTitle",
                   t."status" AS "testStatus",
                   GREATEST(r."clearanceLevel", l."clearanceLevel", t."clearanceLevel") AS level
            FROM (
              SELECT * FROM "Requirement" rr
              WHERE rr."projectId" = ${pid} AND rr."clearanceLevel" <= ${clr} AND rr."deletedAt" IS NULL AND rr.type = ANY(${reqTypes}::text[])
                AND rr."text_id" > ${lastTextId}
              ORDER BY rr."text_id"
              LIMIT ${EXPORT_LIMITS.chunk}
            ) r
            LEFT JOIN "TraceabilityLink" l
              ON l."projectId" = r."projectId" AND l."fromId" = r."id" AND l."type" = 'Verifies'
              AND l."clearanceLevel" <= ${clr}
              AND EXISTS (SELECT 1 FROM "TestCase" vt WHERE vt.id = l."toId" AND vt."projectId" = r."projectId" AND vt."clearanceLevel" <= ${clr} AND vt."deletedAt" IS NULL AND vt.type = ANY(${testTypes}::text[]))
            LEFT JOIN "TestCase" t
              ON t."id" = l."toId" AND t."projectId" = r."projectId" AND t."clearanceLevel" <= ${clr} AND t."deletedAt" IS NULL AND t.type = ANY(${testTypes}::text[])
            ORDER BY r."text_id", t."text_id"`;
        if (joinRows.length === 0) break;
        assertPrintedLevel(joinRows, marking);

        // Sunum amaçlı gruplama (veri eşleştirme değil): gereksinim başına satırlar.
        const groups = [];
        for (const row of joinRows) {
          let g = groups[groups.length - 1];
          if (!g || g.reqId !== row.reqId) {
            g = { reqId: row.reqId, rows: [] };
            groups.push(g);
          }
          g.rows.push(row);
        }
        const stateOf = withState
          ? await effectiveStateMap(
              prisma,
              pid,
              'requirement',
              groups.map((g) => ({
                id: g.reqId,
                type: g.rows[0].reqType,
                workflowState: g.rows[0].reqWorkflowState,
                approvalStatus: g.rows[0].reqApprovalStatus,
              })),
            )
          : null;
        const stateCell = (id) => (withState ? [stateOf.get(id)?.name || ''] : []);
        totalRequirements += groups.length;
        totalLinks += joinRows.filter((r) => r.linkId !== null).length;
        lastTextId = groups[groups.length - 1].rows[0].reqTextId;

        for (const group of groups) {
          const first = group.rows[0];
          if (first.linkId === null) {
            // Link yoksa boş satır ekle
            await sheet.addRow([
              first.reqTextId,
              first.reqTitle,
              first.reqDescription,
              first.reqStatus,
              first.reqPriority,
              '',
              '',
              '',
              '',
              '0%',
              ...stateCell(first.reqId),
              '',
            ]);
            continue;
          }

          linkedRequirements += 1;
          const startRow = sheet.rowNumber() + 1;
          for (let index = 0; index < group.rows.length; index++) {
            const row = group.rows[index];
            await sheet.addRow([
              index === 0 ? row.reqTextId : '', // Sadece ilk satırda ID göster
              index === 0 ? row.reqTitle : '',
              index === 0 ? row.reqDescription : '',
              index === 0 ? row.reqStatus : '',
              index === 0 ? row.reqPriority : '',
              row.testTextId || '',
              row.testTitle || '',
              'Verifies',
              row.testStatus || '',
              row.testId ? '100%' : '0%',
              ...(index === 0 ? stateCell(row.reqId) : withState ? [''] : []),
              row.linkRationale || '',
            ]);
          }
          // Merge cells (ilk link için)
          if (group.rows.length > 1) {
            const end = startRow + group.rows.length - 1;
            for (const col of ['A', 'B', 'C', 'D', 'E']) sheet.merge(`${col}${startRow}:${col}${end}`);
          }
        }
        if (groups.length < EXPORT_LIMITS.chunk) break;
      }
    });

    await xlsx.addSheet('Summary', { widths: [25, 20], banner }, async (sheet) => {
      await sheet.addRow(['Traceability Matrix Özeti'], XLSX_STYLE.TITLE);
      await sheet.addRow(['']);
      await sheet.addRow(['Proje:', projectName]);
      await sheet.addRow(['Proje ID:', pid]);
      await sheet.addRow(['Dışa Aktaran:', exporterName]);
      await sheet.addRow(['Toplam Gereksinim:', totalRequirements]);
      await sheet.addRow(['Toplam Test Senaryosu:', totalTests]);
      await sheet.addRow(['İzlenen Gereksinimler:', linkedRequirements]);
      await sheet.addRow(['Toplam Bağlantılar:', totalLinks]);
      await sheet.addRow([
        'Not:',
        `Bu sayfa yalnızca Verifies bağlantılarını içerir; ${satisfiesLinks} Satisfies bağlantısı ise "Satisfies ..." sayfalarında matris (Kullanıcı↔Sistem, Sistem↔Yazılım/Donanım, Kullanıcı↔Alt Sistem) olarak yer alır.`,
      ]);
      const coverage = totalRequirements > 0 ? `%${((linkedRequirements / totalRequirements) * 100).toFixed(2)}` : '%0';
      await sheet.addRow(['Kapsama Oranı (Req):', coverage]);
      await sheet.addRow(['Export Tarihi:', localMinute(new Date())]);
      await sheet.addRow([`${MARKS.tr.marking}:`, markLabel(MARKS.tr, marking)]);
    });

    // Satisfies matrisleri (satir = ust gereksinim, sutun = alt gereksinim; X = bag, X? = supheli bag).
    // Bos satir/sutun (bagsiz) acikca "0" toplamla gorunur: bosluklar matrisin amacidir.
    const live = { deletedAt: null, clearanceLevel: { lte: clr } };
    const reqRows = await prisma.requirement.findMany({
      where: { projectId: pid, ...live, type: { in: reqTypes } },
      select: { id: true, text_id: true, title: true, type: true, clearanceLevel: true },
      orderBy: { text_id: 'asc' },
    });
    assertPrintedLevel(
      reqRows.map((r) => ({ level: r.clearanceLevel })),
      marking,
    );
    for (const def of SAT_SHEETS) {
      const rowsOf = reqRows.filter((r) => (def.rowIds ? def.rowIds.has(r.id) : levelById.get(r.id) === def.parent));
      const colsOf = reqRows.filter((r) => (def.colIds ? def.colIds.has(r.id) : levelById.get(r.id) === def.child));
      const cellOf = new Map(
        (def.rowIds ? otherLinks : satLinks).map((l) => [`${l.fromId}|${l.toId}`, l.isSuspect ? 'X?' : 'X']),
      );
      await xlsx.addSheet(def.name, { widths: [24, 36, 8, ...colsOf.map(() => 6)], banner }, async (sheet) => {
        await sheet.addRow(
          ['Üst Gereksinim ID', 'Başlık', 'Σ', ...colsOf.map((c) => c.text_id)],
          XLSX_STYLE.HEADER_BLUE,
        );
        await sheet.addRow(['', 'Alt gereksinim başlıkları →', '', ...colsOf.map((c) => c.title || '')]);
        const colTotals = colsOf.map(() => 0);
        for (const r of rowsOf) {
          const cells = colsOf.map((c, i) => {
            const v = cellOf.get(`${r.id}|${c.id}`) || '';
            if (v) colTotals[i] += 1;
            return v;
          });
          await sheet.addRow([r.text_id, r.title || '', cells.filter(Boolean).length, ...cells]);
        }
        await sheet.addRow(['Σ', '', '', ...colTotals]);
      });
    }
    await xlsx.finish();
  } catch (error) {
    failExport(res, error, 'Excel export');
  }
});

/**
 * GET /api/traceability/export/detailed
 * Detaylı traceability raporu (ileri izlenebilirlik)
 * Issue #15: Eşleştirme JS filter/find yerine SQL JOIN + string_agg ile.
 * PERF-08: anahtar-kume parcalari + akisli .xlsx + satir tavani (413).
 */
router.get('/export/detailed', async (req, res) => {
  try {
    const pid = req.params.pid;
    const scope = await traceReadScope(req);
    const { reqTypes, testTypes } = scope;
    const clr = currentClearance() ?? 5;

    const reqCount = await prisma.requirement.count({ where: { projectId: pid, type: { in: reqTypes } } });
    assertExportRows(reqCount, 'Ayrıntılı izlenebilirlik raporu');

    const totalTests = await prisma.testCase.count({ where: { projectId: pid, type: { in: testTypes } } });
    const totalLinksAllTypes = await readableTraceLinks(pid, scope, { count: true });

    const marking = await workbookMarking(req, pid, scope);
    await openWorkbook(req, res, pid, marking, {
      fileStem: 'Detayli_Traceability',
      report: 'detailed',
      message: 'Ayrıntılı izlenebilirlik raporu dışa aktarıldı (xlsx).',
    });
    const banner = markText(MARKS.tr, marking);
    const xlsx = new XlsxStreamWriter(res, ['Detaylı Traceability', 'Summary']);
    await xlsx.start();

    let totalReqs = 0;
    let linkedReqs = 0;

    await xlsx.addSheet('Detaylı Traceability', { widths: [10, 25, 50, 15, 15, 12, 12], banner }, async (sheet) => {
      await sheet.addRow(
        ['Req ID', 'Gereksinim Başlığı', 'Test Bağlantıları', 'Link Tipi', 'Kapsama', 'Durum', 'Onay Durumu'],
        XLSX_STYLE.HEADER_NAVY,
      );

      let lastTextId = '';
      for (;;) {
        // Tek sorgu: gereksinim başına ileri (Verifies) bağlantı özeti.
        const rows = await prisma.$queryRaw`
          SELECT r."id" AS "reqId",
                 r."text_id" AS "reqTextId",
                 r."title" AS "reqTitle",
                 r."status" AS "reqStatus",
                 r."approvalStatus" AS "reqApprovalStatus",
                 COALESCE(
                   string_agg(t."text_id" || ': ' || t."title", '; ' ORDER BY t."text_id")
                     FILTER (WHERE t."id" IS NOT NULL),
                   ''
                 ) AS "linkedTests",
                 COALESCE(
                   string_agg(l."type", '; ' ORDER BY t."text_id")
                     FILTER (WHERE t."id" IS NOT NULL),
                   ''
                 ) AS "linkTypes",
                 COUNT(l."id")::int AS "forwardCount",
                 GREATEST(r."clearanceLevel", MAX(l."clearanceLevel"), MAX(t."clearanceLevel")) AS level
          FROM (
            SELECT * FROM "Requirement" rr
            WHERE rr."projectId" = ${pid} AND rr."clearanceLevel" <= ${clr} AND rr."deletedAt" IS NULL AND rr.type = ANY(${reqTypes}::text[])
              AND rr."text_id" > ${lastTextId}
            ORDER BY rr."text_id"
            LIMIT ${EXPORT_LIMITS.chunk}
          ) r
          LEFT JOIN "TraceabilityLink" l
            ON l."projectId" = r."projectId" AND l."fromId" = r."id" AND l."type" = 'Verifies'
            AND l."clearanceLevel" <= ${clr}
            AND EXISTS (SELECT 1 FROM "TestCase" vt WHERE vt.id = l."toId" AND vt."projectId" = r."projectId" AND vt."clearanceLevel" <= ${clr} AND vt."deletedAt" IS NULL AND vt.type = ANY(${testTypes}::text[]))
          LEFT JOIN "TestCase" t
            ON t."id" = l."toId" AND t."projectId" = r."projectId" AND t."clearanceLevel" <= ${clr} AND t."deletedAt" IS NULL AND t.type = ANY(${testTypes}::text[])
          GROUP BY r."id", r."text_id", r."title", r."status", r."approvalStatus", r."clearanceLevel"
          ORDER BY r."text_id"`;
        if (rows.length === 0) break;
        assertPrintedLevel(rows, marking);
        totalReqs += rows.length;
        lastTextId = rows[rows.length - 1].reqTextId;

        for (const row of rows) {
          if (row.forwardCount === 0) {
            await sheet.addRow([
              row.reqTextId,
              row.reqTitle,
              'Test bağlantısı yok',
              '-',
              '0%',
              row.reqStatus,
              row.reqApprovalStatus,
            ]);
            continue;
          }

          linkedReqs += 1;
          // IMX-19: "1/16 (%6)" (testlerin payi) yaniltici bir kapsama olcusuydu; gereksinim
          // basina bagli test sayisi yazilir (kapsama orani Summary'de gereksinim bazlidir).
          const coverage = `${row.forwardCount} test`;
          await sheet.addRow([
            row.reqTextId,
            row.reqTitle,
            row.linkedTests,
            row.linkTypes,
            coverage,
            row.reqStatus,
            row.reqApprovalStatus,
          ]);
        }
        if (rows.length < EXPORT_LIMITS.chunk) break;
      }
    });

    await xlsx.addSheet('Summary', { widths: [30, 25], banner }, async (sheet) => {
      await sheet.addRow(['Detaylı Traceability Raporu'], XLSX_STYLE.TITLE);
      await sheet.addRow(['']);
      await sheet.addRow(['Proje ID:', pid]);
      await sheet.addRow(['Dışa Aktaran:', await authorNameOf(req)]);
      await sheet.addRow(['Toplam Gereksinim:', totalReqs]);
      await sheet.addRow(['Toplam Test Senaryosu:', totalTests]);
      await sheet.addRow(['Test ile İzlenen Gereksinimler:', linkedReqs]);
      await sheet.addRow(['Toplam Bağlantılar:', totalLinksAllTypes]);
      await sheet.addRow(['Kapsama Oranı:', `%${((linkedReqs / (totalReqs || 1)) * 100).toFixed(2)}`]);
      await sheet.addRow(['Export Tarihi:', localMinute(new Date())]);
      await sheet.addRow([`${MARKS.tr.marking}:`, markLabel(MARKS.tr, marking)]);
    });
    await xlsx.finish();
  } catch (error) {
    failExport(res, error, 'Detayli export');
  }
});

/**
 * GET /api/traceability/matrix
 * Matris verilerini JSON formatında döndür (Frontend görüntülemesi için)
 * Issue #15: JS filter/find yerine SQL JOIN + json_agg; response şekli aynı.
 */
router.get('/matrix', async (req, res) => {
  try {
    const pid = req.params.pid;
    const scope = await traceReadScope(req);
    const { reqTypes, testTypes } = scope;

    // Tek sorgu: gereksinim başına bağlı testler json_agg ile toplanır.
    const rows = await prisma.$queryRaw`
      SELECT r."id" AS "reqId",
             r."text_id" AS "reqTextId",
             r."title" AS "reqTitle",
             r."description" AS "reqDescription",
             r."type" AS "reqType",
             r."status" AS "reqStatus",
             r."attributes"->>'priority' AS "reqPriority",
             r."author" AS "reqAuthor",
             COALESCE(
               json_agg(
                 json_build_object(
                   'id', t."id",
                   'text_id', t."text_id",
                   'title', t."title",
                   'description', t."description",
                   'status', t."status",
                   'type', l."type"
                 )
                 ORDER BY t."text_id"
               ) FILTER (WHERE t."id" IS NOT NULL),
               '[]'
             ) AS "linkedTests"
      FROM "Requirement" r
      LEFT JOIN "TraceabilityLink" l
        ON l."projectId" = r."projectId" AND l."fromId" = r."id" AND l."type" = 'Verifies'
        AND l."clearanceLevel" <= ${currentClearance() ?? 5}
        AND EXISTS (SELECT 1 FROM "TestCase" vt WHERE vt.id = l."toId" AND vt."projectId" = r."projectId" AND vt."clearanceLevel" <= ${currentClearance() ?? 5} AND vt."deletedAt" IS NULL AND vt.type = ANY(${testTypes}::text[]))
      LEFT JOIN "TestCase" t
        ON t."id" = l."toId" AND t."projectId" = r."projectId" AND t."clearanceLevel" <= ${currentClearance() ?? 5} AND t."deletedAt" IS NULL AND t.type = ANY(${testTypes}::text[])
      WHERE r."projectId" = ${pid} AND r."clearanceLevel" <= ${currentClearance() ?? 5} AND r."deletedAt" IS NULL AND r.type = ANY(${reqTypes}::text[])
      GROUP BY r."id"
      ORDER BY r."text_id"`;

    const totalTests = await prisma.testCase.count({ where: { projectId: pid, type: { in: testTypes } } });

    const parseTests = (v) => {
      if (Array.isArray(v)) return v;
      try {
        return JSON.parse(v ?? '[]');
      } catch {
        return [];
      }
    };

    // Matris verilerini hazırla
    let linkedRequirements = 0;
    const matrixData = rows.map((row) => {
      const linkedTests = parseTests(row.linkedTests);
      if (linkedTests.length > 0) linkedRequirements += 1;
      // TRC-20 / IMX-19: gereksinim basina "kapsama" = en az bir canli test bagi
      // var mi (0% / 100%). Eskiden bagli test / projedeki TUM testler (tek testle
      // dogrulanmis gereksinim "%6") yaniltici bir oran donuyordu. Sayi ayrica.
      const coverage = linkedTests.length > 0 ? 100 : 0;

      return {
        id: row.reqId,
        text_id: row.reqTextId,
        title: row.reqTitle,
        description: row.reqDescription,
        type: row.reqType,
        status: row.reqStatus,
        priority: row.reqPriority,
        author: row.reqAuthor,
        linkedTests,
        linkedTestCount: linkedTests.length,
        coverage: `${coverage}%`,
      };
    });

    // TRC-20: toplam bag = matristeki (canli, gorunur testlere giden) Verifies
    // bag sayisi; cop kutusundaki teste giden bag sayilmaz (satirlarla tutarli).
    const totalLinks = matrixData.reduce((n, r) => n + r.linkedTestCount, 0);
    res.status(200).json({
      success: true,
      data: matrixData,
      summary: {
        totalRequirements: matrixData.length,
        totalTests,
        totalLinks,
        linkedRequirements,
        // TRC-20: proje kapsamasi tek tanim: test bagli gereksinim / tum gereksinim.
        coveragePercent:
          matrixData.length > 0 ? Number(((linkedRequirements / matrixData.length) * 100).toFixed(2)) : 0,
      },
    });
  } catch (error) {
    fail(res, error, 'Matris');
  }
});

export default router;
