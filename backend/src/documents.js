// ============================================================================
//  documents.js  —  Proje Dokuman Kutuphanesi (PDF / Excel).
//  Kullanici bilgisayarindan belge yukler; belge PostgreSQL'de (bytea) saklanir
//  ve proje bazli izole edilir. Bir kez yuklenen belge silinene kadar
//  kutuphanede kalir; yeni yuklemeler listeye eklenir.
//
//  Yollar (/api/projects/:pid/documents altinda):
//    GET    /                -> metadata listesi (icerik ASLA donmez)
//    POST   /                -> multipart yukleme (alan adi: file)
//    GET    /:id/download    -> dosyayi indir (attachment)
//    GET    /:id/preview     -> Excel'i sayfa-ici onizleme icin JSON'a cevirir
//    GET    /:id/text        -> cikarilmis duz metin (metinden gereksinim uretme)
//    PATCH  /:id             -> gizlilik etiketi degistir (yalnizca PM)
//    DELETE /:id             -> belgeyi sil (yalnizca PM veya 'delete' izni)
//    GET    /ocr/status      -> sunucu OCR motoru durumu (tesseract / dil / pdftoppm)
//    GET    /:id/ocr         -> belgenin OCR durumu (ocr_required|ocr_pending|ocr_running|ocr_done|ocr_failed)
//    POST   /:id/ocr         -> OCR'i arka plan isi olarak baslat (202); { retry: true } hatadan sonra
//    DELETE /:id/ocr         -> bekleyen/calisan OCR'i iptal et
//
//  NOT: Router :pid altinda mount edildigi icin app.param('pid',
//  projectAccessGuard) otomatik calisir (IDOR korumasi).
// ============================================================================
import { sendServerError } from './httpErrors.js';
import { logger } from './logger.js';
import express from 'express';
import path from 'path';
import multer from 'multer';
import { uploadGate } from './uploadGate.js';
import { createPrismaClient } from './db.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import { extractDocumentText } from './documentText.js';
import { runXlsxTask } from './xlsxProcess.js';
import { assertPermission, requirePermission } from './permissions.js';
import { requireClassifier } from './auth.js';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { requestAfterLock } from './whatIfAccess.js';
import { isValidClearanceLevel } from './constants.js';
import { assertUuid, audit as auditTx, authorNameOf, bad, projectTxFor, wrap as trashWrap } from './chainCommon.js';
import { assertNarrativeEditable, withDocumentWriter, loadDocument, loadDocumentForWrite } from './specDocuments.js';
import { assertDocumentEdit } from './documentRounds.js';
import { assertEditable } from './editLocks.js';
import { componentKeyOf } from './dataModel.js';
import { assertDiagramFileUnused, richImageMaxBytes } from './richRefs.js';
import { matchesPngShape } from './richText.js';
import { moveToTrash } from './trashPlus.js';
import { getOcrStatus, initOcr, sniffImage, imageFamilyOfExt } from './ocrProvider.js';
import { loadDocForOcr, ocrView, requestOcr, cancelOcr, ocrQueueStats } from './ocrJobs.js';

const prisma = createPrismaClient();
const router = express.Router({ mergeParams: true });
router.use((req, _res, next) => {
  const level = fileCeiling(req);
  return level === currentClearance() ? next() : withAccessScope(level, next, req.auth?.userId);
});

// AUTHZ-06/IMX-15: rol izin matrisi (yukleme=write, okuma=read, silme=delete).
const gate = (permKey) => requirePermission(prisma, permKey);

// Nginx (client_max_body_size 25M) ile uyumlu ust sinir.
const MAX_FILE_SIZE = 20 * 1024 * 1024;

// Yalnizca PDF ve Excel: kullanicinin talebi (pdf / xlsx) + eski .xls.
const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  // Faz 1 (IP-1.5): musteri isterleri cogu zaman CSV/Excel tablosu olarak gelir.
  '.csv': 'text/csv; charset=utf-8',
  // Taranmis belgeler (goruntu): metin katmani yok, yalniz OCR ile metin uretilir.
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
};
const ALLOWED_EXT = Object.keys(MIME_BY_EXT);

// IMX-23: uzanti tek basina yetmez — icerik imzasi (magic bytes) uzantiyla uyusmali;
// ".html/.svg/.exe dosyasini .pdf/.xlsx diye yukleme" ve bos dosya reddedilir.
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
export function matchesFileSignature(buf, ext) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return false;
  if (ext === '.pdf') return buf.subarray(0, 1024).includes('%PDF-');
  if (ext === '.xlsx') return buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
  if (ext === '.xls') return buf.length >= 8 && buf.subarray(0, 8).equals(OLE_SIGNATURE);
  if (ext === '.docx') return buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
  // Duz metin: ilk 1 KB'ta NUL baytI olmamali (ikili dosya .txt diye yuklenemez).
  if (ext === '.txt' || ext === '.md' || ext === '.csv') return !buf.subarray(0, 1024).includes(0);
  // Goruntu: ilk baytlar (PNG / JPEG / TIFF) uzantiyla ayni ailede olmali.
  const fam = imageFamilyOfExt(ext);
  if (fam) return sniffImage(buf) === fam;
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 },
  // Tarayici dosya adini UTF-8 gonderir; varsayilan latin1 Turkce adlari bozar.
  defParamCharset: 'utf8',
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      const err = new Error(
        'Yalnızca .pdf, .xlsx, .xls, .docx, .csv, .txt, .md ve tarama görüntüleri (.png, .jpg, .jpeg, .tif, .tiff) yüklenebilir.',
      );
      err.code = 'INVALID_FILE_TYPE';
      return cb(err);
    }
    cb(null, true);
  },
});

// Multer hatalarini JSON'a cevirir (traceability.js ile ayni desen).
function handleFileUpload(req, res, next) {
  // Tur 3: bellek ici yuklemeler surec genelinde tavanli (multer'dan once).
  uploadGate(req, res, () => uploadFile(req, res, next));
}
function uploadFile(req, res, next) {
  const ceiling = fileCeiling(req);
  upload.single('file')(req, res, (err) => {
    if (!err) return withAccessScope(Math.min(ceiling, fileCeiling(req)), next, req.auth?.userId);
    if (err instanceof multer.MulterError) {
      return res.status(413).json({
        error: err.code === 'LIMIT_FILE_SIZE' ? 'Dosya 20 MB boyut sınırını aşıyor.' : 'Dosya yükleme sınırı aşıldı.',
        code: err.code === 'LIMIT_FILE_SIZE' ? err.code : 'UPLOAD_LIMIT_EXCEEDED',
      });
    }
    if (err.code === 'INVALID_FILE_TYPE') return res.status(415).json({ error: err.message, code: err.code });
    return res.status(415).json({ error: 'Dosya yükleme isteği okunamadı.', code: 'INVALID_UPLOAD' });
  });
}

// Listeleme/detay sorgularinda icerigi (bytea) DISARIDA birakan projeksiyon.
const META_SELECT = {
  id: true,
  fileName: true,
  ext: true,
  mimeType: true,
  size: true,
  description: true,
  uploadedBy: true,
  createdAt: true,
  // Metin secimi mumkun mu? (extractedText'in KENDISI listede DONMEZ — buyuk
  // olabilir; yalnizca /text ucundan tek belge icin cekilir.)
  textStatus: true,
  clearanceLevel: true,
};

// Audit yardimcisi — yazma hatasi ana islemi bozmaz.
async function audit(projectId, entry) {
  try {
    await prisma.auditLog.create({ data: { projectId, ...entry } });
  } catch (e) {
    logger.error('documents.audit_failed', { err: e });
  }
}

// Content-Disposition icin dosya adini guvenli hale getirir (CRLF/tirnak yok).
function safeFileName(name) {
  return String(name || 'document')
    .replace(/[\r\n"\\]/g, '_')
    .slice(0, 200);
}

// RFC 6266/5987: ASCII yedek `filename` + UTF-8 `filename*`. Header'a ham
// Unicode yazmak Node'da ERR_INVALID_CHAR (500) verir.
function contentDisposition(name) {
  const safe = safeFileName(name);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/%/g, '_');
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

// Dosyanın sınıfı hem istek hem de işlem kapsamı içinde kalmalıdır.
function parseClearance(value, { fallback } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  if (!isValidClearanceLevel(n))
    throw Object.assign(new Error('Gizlilik seviyesi 1 ile 5 arasında olmalıdır.'), {
      status: 400,
      code: 'INVALID_CLEARANCE',
    });
  return n;
}
function fileCeiling(req) {
  const requested = isValidClearanceLevel(req.auth?.clearanceLevel) ? req.auth.clearanceLevel : 1;
  return Math.min(requested, currentClearance() ?? requested);
}

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status < 500)
      return res.status(status).json({
        error: e?.message || 'Geçersiz istek.',
        code: typeof e?.code === 'string' ? e.code : 'INVALID_REQUEST',
      });
    if (status === 503 && typeof e?.code === 'string') return res.status(503).json({ error: e.message, code: e.code });
    sendServerError(res, 'documents', e, { status, body: { error: 'Sunucu hatası.', code: 'SERVER_ERROR' } });
  });

// Word ve Excel'den cikan gorsel anlamsiz bir adla saklanir. Kaynaginin adi ve o kaynaktaki sirasi
// eklenir, ekran okunur adi bunlardan kurar. Ad ve sira yalniz cagiranin gordugu `rows` icinden
// cikar: gorulemeyen kaynagin adi, gorulemeyen gorselin varligi sizmaz.
export function withImageOrigins(rows, links) {
  const names = new Map(rows.map((row) => [row.id, row.fileName]));
  const sources = new Map(links.map((link) => [link.imageDocumentId, link.sourceDocumentId]));
  const counts = new Map();
  const origins = new Map();
  const images = rows.filter((row) => sources.has(row.id));
  images.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  for (const { id } of images) {
    const name = names.get(sources.get(id)) ?? null;
    const group = name === null ? null : sources.get(id);
    counts.set(group, (counts.get(group) || 0) + 1);
    origins.set(id, { derivedFrom: name, derivedIndex: counts.get(group) });
  }
  return rows.map((row) => ({ ...row, ...origins.get(row.id) }));
}

// Baska bir kayitla (tehlike kaniti) donen dosyalara kutuphanedekiyle ayni kaynak ad ve sira eklenir.
// Aralarinda Word ya da Excel gorseli yoksa kutuphane okunmaz.
export async function withLibraryOrigins(db, projectId, level, files) {
  const derived = files.length
    ? await db.docxDerivedImage.findFirst({
        where: { projectId, imageDocumentId: { in: files.map((file) => file.id) } },
        select: { imageDocumentId: true },
      })
    : null;
  if (!derived) return files;
  const rows = await db.projectDocument.findMany({
    where: { projectId, clearanceLevel: { lte: level } },
    select: { id: true, fileName: true, createdAt: true },
  });
  const links = await db.docxDerivedImage.findMany({
    where: { projectId },
    select: { sourceDocumentId: true, imageDocumentId: true },
  });
  const origins = new Map(withImageOrigins(rows, links).map((row) => [row.id, row]));
  return files.map((file) => {
    const { derivedFrom, derivedIndex } = origins.get(file.id) || {};
    return derivedIndex ? { ...file, derivedFrom, derivedIndex } : file;
  });
}

// --- Liste -----------------------------------------------------------------
router.get(
  '/',
  gate('read'),
  wrap(async (req, res) => {
    const rows = await prisma.projectDocument.findMany({
      where: { projectId: req.params.pid },
      select: META_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    const links = await prisma.docxDerivedImage.findMany({
      where: { projectId: req.params.pid },
      select: { sourceDocumentId: true, imageDocumentId: true },
    });
    res.json(withImageOrigins(rows, links));
  }),
);

// The document grant is restricted to a real, editable placement. A missing
// placement must never turn an inaccessible document into an unfiled item.
async function diagramLevel(tx, req, pid, kind, id, documentId) {
  const missing = () => bad('Diyagram hedefi bulunamadı.', 404, 'NOT_FOUND');
  await assertPermission(tx, req, pid, 'read');
  const narrative = kind === 'documentNode';
  const target = narrative ? { id } : kind === 'requirement' ? { requirementId: id } : { testCaseId: id };
  const node = await tx.documentNode.findFirst({
    where: { projectId: pid, ...target },
    select: { documentId: true, kind: true, clearanceLevel: true },
  });
  if (documentId && node?.documentId !== documentId) throw missing();
  if (node) {
    const doc = await loadDocumentForWrite(pid, node.documentId, req, tx);
    await assertDocumentEdit(req, pid, doc, { db: tx });
    if (narrative) {
      if (!['text', 'clause'].includes(node.kind)) throw missing();
      await assertNarrativeEditable(tx, pid, doc);
      await assertEditable(tx, kind, id, req.auth.userId);
      return node.clearanceLevel;
    }
    if (node.kind !== (kind === 'requirement' ? 'requirement' : 'testItem')) throw missing();
  } else if (narrative) throw missing();

  const table = kind === 'requirement' ? tx.requirement : tx.testCase;
  const item = await table.findFirst({
    where: { id, projectId: pid, deletedAt: null },
    select: { id: true, type: true, clearanceLevel: true, locked: true, workflowState: true, approvalStatus: true },
  });
  if (!item) throw missing();
  const component = componentKeyOf(kind, item.type);
  if (!component || component === 'unknown-item-type') throw missing();
  await assertPermission(tx, req, pid, 'read', component);
  if (!node) {
    await assertPermission(tx, req, pid, 'write', component);
    const [placed] = await tx.$queryRaw`SELECT 1 FROM "DocumentNode" WHERE "projectId" = ${pid}
      AND (("requirementId" = ${id} AND ${kind} = 'requirement') OR ("testCaseId" = ${id} AND ${kind} = 'testcase'))`;
    if (placed) throw missing();
  }
  if (item.locked) throw bad('Madde kilitli.', 403, 'APPROVAL_LOCKED');
  const { assertWorkflowAllowsEditTx } = await import('./workflowRoutes.js');
  await assertWorkflowAllowsEditTx(tx, pid, kind, item, { req });
  await assertEditable(tx, kind, id, req.auth.userId);
  // The HTML belongs to the item. Its placement can have a higher label.
  return item.clearanceLevel;
}

// No general library write grant. Only a PNG, with server-owned metadata.
router.post(
  '/diagrams/:kind/:targetId',
  gate('read'),
  handleFileUpload,
  wrap(async (req, res) => {
    const { pid, kind, targetId } = req.params;
    if (!['requirement', 'testcase', 'documentNode'].includes(kind))
      throw bad('Geçersiz diyagram hedefi.', 400, 'INVALID_FIELD');
    assertUuid(targetId);
    const documentId = req.body?.documentId;
    if (documentId !== undefined) assertUuid(documentId);
    if (kind === 'documentNode' && !documentId) throw bad('Doküman gerekli.', 400, 'INVALID_FIELD');
    const file = req.file;
    if (!file) throw bad('Bir dosya seçin.', 400, 'FILE_REQUIRED');
    if (file.size > richImageMaxBytes()) throw bad('Görsel boyut sınırını aşıyor.', 413, 'IMAGE_TOO_LARGE');
    if (
      path.extname(file.originalname).toLowerCase() !== '.png' ||
      file.mimetype !== 'image/png' ||
      !matchesPngShape(file.buffer)
    )
      throw bad('Diyagram görseli PNG olmalıdır.', 415, 'IMAGE_TYPE');
    const saved = await projectTxFor(prisma, pid, (tx) =>
      withDocumentWriter(tx, req, pid, async (_, fresh) => {
        const clearanceLevel = await diagramLevel(tx, fresh, pid, kind, targetId, documentId);
        assertClearance(clearanceLevel);
        const row = await tx.projectDocument.create({
          data: {
            projectId: pid,
            fileName: 'diagram.png',
            ext: '.png',
            mimeType: 'image/png',
            size: file.size,
            content: file.buffer,
            textStatus: 'ready',
            extractedText: '',
            uploadedBy: await authorNameOf(fresh, tx),
            clearanceLevel,
          },
          select: { id: true },
        });
        await auditTx(tx, pid, {
          action: 'DOCUMENT_UPLOAD',
          entityType: 'document',
          entityId: row.id,
          actor: fresh.auth.userId,
          message: 'Diyagram görseli yüklendi.',
        });
        return row;
      }),
    );
    res.status(201).json(saved);
  }),
);

// --- Yukleme ---------------------------------------------------------------
router.post(
  '/',
  gate('write'),
  handleFileUpload,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    if (!req.file) return res.status(400).json({ error: 'Bir dosya seçin.', code: 'FILE_REQUIRED' });
    const clearanceLevel = parseClearance(req.body?.clearanceLevel, { fallback: 1 });
    assertClearance(clearanceLevel);
    const originalName = req.file.originalname || 'dosya';
    const ext = path.extname(originalName).toLowerCase();
    if (req.file.size === 0) return res.status(400).json({ error: 'Dosya boş.', code: 'FILE_EMPTY' });
    if (!matchesFileSignature(req.file.buffer, ext)) {
      return res.status(415).json({
        error: `Dosya içeriği "${ext}" biçimiyle uyuşmuyor. Dosya bozuk olabilir veya uzantısı yanlış olabilir.`,
        code: 'INVALID_FORMAT',
      });
    }
    // Metin YUKLEME ANINDA bir kez cikarilir (bkz. documentText.js): sonradan
    // yeniden cikarilirsa bu belgeye dayanan gereksinimlerin karakter
    // araliklari kayardi.
    const { text, status } = await extractDocumentText(req.file.buffer, ext);
    const row = await projectTxFor(prisma, pid, (tx) =>
      withDocumentWriter(tx, req, pid, async (_, fresh) => {
        await assertPermission(tx, fresh, pid, 'write');
        const inheritedLevel =
          req.body?.imageDocumentId && ['.png', '.jpg', '.jpeg'].includes(ext)
            ? (await loadDocument(pid, req.body.imageDocumentId, tx)).clearanceLevel
            : clearanceLevel;
        assertClearance(inheritedLevel);
        const saved = await tx.projectDocument.create({
          data: {
            projectId: pid,
            fileName: path.basename(originalName).slice(0, 255),
            ext,
            // Tarayicidan gelen tipe guvenilmez; uzantiya gore sabitlenir.
            mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
            size: req.file.size,
            description: String(req.body?.description || '')
              .trim()
              .slice(0, 500),
            uploadedBy: await authorNameOf(fresh, tx),
            content: req.file.buffer,
            extractedText: text,
            textStatus: status,
            clearanceLevel: inheritedLevel,
          },
          select: META_SELECT,
        });
        await auditTx(tx, pid, {
          action: 'DOCUMENT_UPLOAD',
          entityType: 'document',
          entityId: saved.id,
          // Aktor = kullanici kimligi (ad degil; diger audit satirlariyla tutarli).
          actor: fresh.auth.userId,
          message: `Dosya yüklendi: "${saved.fileName}" (${saved.size} bayt).`,
        });
        return saved;
      }),
    );
    res.status(201).json(row);
  }),
);

// --- Indirme ---------------------------------------------------------------
router.get(
  '/:id/download',
  gate('read'),
  wrap(async (req, res) => {
    const row = await prisma.projectDocument.findUnique({ where: { id: req.params.id } });
    if (!row || row.projectId !== req.params.pid) {
      return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
    }
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Length', row.size);
    res.setHeader('Content-Disposition', contentDisposition(row.fileName));
    // Indirilen belge tarayicida calistirilmaz/yorumlanmaz.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    await audit(req.params.pid, {
      action: 'DOCUMENT_DOWNLOAD',
      entityType: 'document',
      entityId: row.id,
      actor: req.auth?.userId ?? null,
      message: `Dosya indirildi: "${row.fileName}".`,
    });
    res.send(Buffer.from(row.content));
  }),
);

// --- Onizleme (Excel -> JSON) ----------------------------------------------
//  Sayfa-ici goruntuleme icin .xlsx dosyasini satir dizisine cevirir. PDF bu
//  uctan GECMEZ: tarayici PDF'i kendi goruntuleyicisiyle acabildigi icin
//  istemci /download yanitini Blob olarak alip <iframe>'e verir (bkz.
//  DocumentPreviewModal.jsx). Eski ikili .xls formatini ExcelJS okuyamaz;
//  o durumda 415 ile "indirin" mesaji doner.
//  XLSX ayristirma ve onizleme sinirlari ayri surecte uygulanir.

router.get(
  '/:id/preview',
  gate('read'),
  wrap(async (req, res) => {
    const row = await prisma.projectDocument.findFirst({
      where: { id: req.params.id, projectId: req.params.pid },
      select: { fileName: true, ext: true, content: true },
    });
    if (!row) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });

    if (row.ext === '.pdf') {
      // PDF istemcide dogrudan goruntulenir; bu uc onu islemez.
      return res.status(415).json({ error: 'PDF önizlemesi tarayıcıda açılır.', code: 'DOCUMENT_PREVIEW_CLIENT' });
    }
    if (['.png', '.jpg', '.jpeg', '.tif', '.tiff'].includes(row.ext)) {
      return res
        .status(415)
        .json({ error: 'Tarama görüntüsünü açmak için dosyayı indirin.', code: 'DOCUMENT_PREVIEW_DOWNLOAD' });
    }
    if (['.docx', '.txt', '.md', '.csv'].includes(row.ext)) {
      return res
        .status(415)
        .json({ error: 'Bu biçimi görüntülemek için Metin sekmesini kullanın.', code: 'DOCUMENT_PREVIEW_TEXT' });
    }
    if (row.ext !== '.xlsx') {
      return res
        .status(415)
        .json({ error: 'Eski .xls biçimini açmak için dosyayı indirin.', code: 'DOCUMENT_PREVIEW_DOWNLOAD' });
    }

    let preview;
    try {
      preview = await runXlsxTask('preview', row.content);
    } catch (error) {
      if (error?.code !== 'XLSX_INVALID') throw error;
      return res.status(422).json({ error: error.message, code: 'INVALID_FORMAT' });
    }
    res.json({ kind: 'spreadsheet', fileName: row.fileName, ...preview });
  }),
);

// --- Cikarilmis duz metin ---------------------------------------------------
//  Dokumandan metin secip gereksinim olusturma akisinin veri kaynagi.
//  Istemci bu metni oldugu gibi gosterir; kullanicinin sectigi araligin
//  (start/end) bu metne gore hesaplanmasi ZORUNLUDUR.
router.get(
  '/:id/text',
  gate('read'),
  wrap(async (req, res) => {
    const where = { id: req.params.id, projectId: req.params.pid };
    const select = { id: true, fileName: true, ext: true, extractedText: true, textStatus: true };
    let row = await prisma.projectDocument.findFirst({ where, select });
    if (!row) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });

    // GERIYE DONUK UYUM: metin cikarma ozelligi eklenmeden ONCE yuklenmis
    // belgeler 'pending' durumda kalir. Ilk erisimde bir KEZ cikarilip
    // kaydedilir; sonraki isteklerde ayni metin dondurulur (karakter
    // araliklarinin kararliligi icin metin bir daha degistirilmez).
    if (row.textStatus === 'pending') {
      // Icerik (bytea) yalniz burada, bir kez gerektiginde okunur (her istekte degil).
      const full = await prisma.projectDocument.findFirst({ where, select: { content: true } });
      if (!full) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
      const result = await extractDocumentText(Buffer.from(full.content), row.ext);
      // Parsing can wait in the queue. Recheck access after it finishes and
      // return only the stored result. A ready text fixes the source offsets.
      row = await prisma.$transaction(async (tx) => {
        const fresh = await requestAfterLock(tx, req, where.projectId);
        await assertPermission(tx, fresh, where.projectId, 'read');
        return withAccessScope(fresh.auth.clearanceLevel, async () => {
          if (result.status !== 'pending') {
            // A successful concurrent reader can still rescue an earlier failure.
            const textStatus = result.status === 'ready' ? { in: ['pending', 'failed'] } : 'pending';
            await tx.projectDocument.updateMany({
              where: { ...where, textStatus },
              data: { extractedText: result.text, textStatus: result.status },
            });
          }
          return tx.projectDocument.findFirst({ where, select });
        });
      });
      if (!row) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
    }

    res.json({
      id: row.id,
      fileName: row.fileName,
      ext: row.ext,
      textStatus: row.textStatus,
      text: row.extractedText || '',
    });
  }),
);

// --- OCR (taranmis belgeler; cevrimdisi Tesseract) ---------------------------------
//  Motor durumu: kurulu mu, hangi diller, pdftoppm var mi. Yol/surum disinda
//  sunucu ayrintisi donmez. `?refresh=1` yeniden tespit eder.
router.get(
  '/ocr/status',
  gate('read'),
  wrap(async (req, res) => {
    const st = await getOcrStatus({ refresh: req.query.refresh === '1' });
    res.json({
      state: st.state,
      available: st.available,
      pdf: st.pdf,
      images: st.images,
      reasons: st.reasons,
      tesseract: st.tesseract,
      pdftoppm: st.pdftoppm,
      languages: st.languages,
      config: st.config,
      queue: ocrQueueStats(),
      checkedAt: st.checkedAt,
    });
  }),
);

// pageStarts yalniz sunucu ici (ingestion) kullanimdadir; HTTP yanitina yazilmaz.
const publicOcr = ({ pageStarts: _pageStarts, ...rest }) => rest;

router.get(
  '/:id/ocr',
  gate('read'),
  wrap(async (req, res) => {
    const doc = await loadDocForOcr(req.params.pid, req.params.id);
    if (!doc) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
    res.json(publicOcr(await ocrView(req.params.pid, doc)));
  }),
);

router.post(
  '/:id/ocr',
  gate('write'),
  wrap(async (req, res) => {
    const doc = await loadDocForOcr(req.params.pid, req.params.id);
    if (!doc) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
    const view = await requestOcr({
      projectId: req.params.pid,
      doc,
      actor: req.auth?.userId ?? null,
      tokenVersion: req.auth?.tv,
      retry: req.body?.retry === true,
    });
    const inProgress = view.state === 'ocr_pending' || view.state === 'ocr_running';
    res.status(inProgress ? 202 : 200).json(publicOcr(view));
  }),
);

router.delete(
  '/:id/ocr',
  gate('write'),
  wrap(async (req, res) => {
    const doc = await loadDocForOcr(req.params.pid, req.params.id);
    if (!doc) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
    res.json(publicOcr(await cancelOcr({ projectId: req.params.pid, doc })));
  }),
);

// Uretimde (testte DEGIL) sunucu acilisinda OCR motoru tespit edilir ve uygunsa kaydedilir.
if (process.env.NODE_ENV !== 'test') {
  initOcr().catch((e) => console.error('[ocr] baslangic tespiti basarisiz:', e?.message || e));
}

// --- Gizlilik etiketi degistirme (PY, proje teknik yurutucusu, yonetici) -----------
router.patch(
  '/:id',
  requireClassifier,
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const level = parseClearance(req.body?.clearanceLevel);
    if (level === undefined)
      return res.status(400).json({ error: 'Gizlilik seviyesi zorunludur.', code: 'INVALID_CLEARANCE' });
    const row = await prisma.projectDocument.findFirst({
      where: { id: req.params.id, projectId: pid },
      select: META_SELECT,
    });
    if (!row) return res.status(404).json({ error: 'Dosya bulunamadı.', code: 'DOCUMENT_NOT_FOUND' });
    assertClearance(level);
    if (row.clearanceLevel === level) return res.json(row);
    // Fix 9: gizlilik etiketi gercekten degisiyorsa gerekce zorunlu (denetim izine yazilir).
    const classifyReason = normalizeReason(req.body?.reason);
    if (!isMeaningfulReason(classifyReason))
      return res.status(400).json({
        error: 'Gizlilik etiketi değişikliği için gerekçe zorunludur (en az 3 harf veya rakam).',
        code: 'REASON_REQUIRED',
      });
    if (classifyReason.length > 500)
      return res.status(400).json({ error: 'Gerekçe en fazla 500 karakter olabilir.', code: 'REASON_TOO_LONG' });
    const classify = async (db) => {
      if (row.ext === '.png') await assertDiagramFileUnused(db, pid, row.id);
      if (row.ext === '.docx' && level > row.clearanceLevel) await assertDiagramFileUnused(db, pid, row.id, level);
      return db.projectDocument
        .update({
          where: { id: row.id, clearanceLevel: row.clearanceLevel },
          data: { clearanceLevel: level },
          select: META_SELECT,
        })
        .catch((error) => {
          if (error.code !== 'P2025') throw error;
          throw Object.assign(new Error('Dosyanın gizlilik derecesi değişti. Dosyayı yeniden açın.'), {
            status: 409,
            code: 'VERSION_CONFLICT',
          });
        });
    };
    const actor = req.auth?.userId ?? null;
    const docAudit = {
      action: 'DOCUMENT_UPDATE',
      entityType: 'document',
      entityId: row.id,
      field: 'clearanceLevel',
      oldValue: String(row.clearanceLevel),
      newValue: String(level),
      actor,
      reason: classifyReason,
      message: `Dosyanın gizlilik etiketi değişti: "${row.fileName}" ${row.clearanceLevel} -> ${level}.`,
    };
    // Seviye YUKSELTILIYORSA, bu belgeyi kaynak gosteren ve belgeden DAHA DUSUK
    // seviyede olan gereksinimler (cop kutusundakiler dahil) yeni seviyeyi
    // goremeyecek kullanicilara dosya adini ve alintiyi ifsa eder. Bunlar icin
    // ya acik onay (scrubCitations === true) istenir ya da 409 ile degisiklik
    // reddedilir. Dusurme / ayni seviye davranisi degismez.
    const raising = level > row.clearanceLevel;
    if (!raising) {
      const [origin] = await prisma.$queryRaw`
        SELECT 1 FROM "DocxDerivedImage" WHERE "projectId" = ${pid} AND "imageDocumentId" = ${row.id}`;
      if (origin)
        return res.status(409).json({
          error: 'Kaynak Word dosyasından alınan görselin gizlilik seviyesi düşürülemez.',
          code: 'DOCX_IMAGE_LABEL_PROTECTED',
        });
      const updated = await projectTxFor(prisma, pid, classify);
      await audit(pid, docAudit);
      return res.json(updated);
    }

    // `deletedAt: undefined` ANAHTARI bilerek yazildi: db.js yalnizca `where`'de
    // deletedAt anahtari varsa varsayilan "canli" suzgecini atlar (cop kutusu
    // dahil). Prisma undefined alani yok sayar, yani filtre uygulanmaz.
    const citationWhere = (extra = {}) => ({
      projectId: pid,
      sourceDocumentId: row.id,
      clearanceLevel: { lt: level },
      deletedAt: undefined,
      OR: [{ deletedAt: null }, { deletedAt: { not: null } }],
      ...extra,
    });
    const exposed = await prisma.requirement.findMany({
      where: citationWhere(),
      select: { id: true, text_id: true, clearanceLevel: true },
      orderBy: { text_id: 'asc' },
    });
    if (exposed.length > 0 && req.body?.scrubCitations !== true) {
      return res.status(409).json({
        error:
          'Seçtiğiniz gizlilik seviyesi, bu dosyaya atıfta bulunan bazı gereksinimlerin seviyesinden yüksek. ' +
          'Bu gereksinimleri görebilen kullanıcılar dosya adını ve alıntıyı görmeye devam eder. ' +
          'Alıntıları gizleyerek devam etmek için scrubCitations: true gönderin.',
        code: 'CITATIONS_EXPOSED',
        requirements: exposed,
      });
    }

    if (exposed.length === 0) {
      const updated = await projectTxFor(prisma, pid, classify);
      await audit(pid, docAudit);
      return res.json(updated);
    }

    // Tek transaction: belge seviyesi + alinti gizleme + her gereksinim icin audit.
    // Gereksinim kumesi transaction ICINDE yeniden okunur (yarisa karsi).
    const { updated, scrubbed } = await projectTxFor(prisma, pid, async (tx) => {
      const targets = await tx.requirement.findMany({
        where: citationWhere(),
        select: { id: true, text_id: true, clearanceLevel: true },
      });
      const doc = await classify(tx);
      if (targets.length > 0) {
        await tx.requirement.updateMany({
          where: { id: { in: targets.map((t) => t.id) }, deletedAt: undefined },
          data: { sourceQuote: null, sourceStart: null, sourceEnd: null, sourceDocumentName: null },
        });
      }
      await tx.auditLog.create({ data: { projectId: pid, ...docAudit } });
      for (const t of targets) {
        await tx.auditLog.create({
          data: {
            projectId: pid,
            action: 'UPDATE',
            entityType: 'requirement',
            entityId: t.id,
            textId: t.text_id,
            field: 'sourceQuote',
            // Gizlenen alinti metni audit'e KOPYALANMAZ (sizinti olmasin).
            oldValue: null,
            newValue: null,
            actor,
            message: `Kaynak alıntı gizlendi: "${row.fileName}" dosyasının gizlilik seviyesi yükseltildi (${row.clearanceLevel} → ${level}).`,
          },
        });
      }
      return { updated: doc, scrubbed: targets.length };
    });
    res.json({ ...updated, scrubbed });
  }),
);

// --- Silme -----------------------------------------------------------------
router.delete(
  '/:id',
  trashWrap(async (req, res) => {
    res.json(await moveToTrash(req, 'file'));
  }),
);

export default router;
