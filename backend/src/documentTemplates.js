// ============================================================================
//  documentTemplates.js — 7a (IP-7.2): belge tipi basina Word sablonu ve cikti
//  profili yollari (/api/projects/:pid altinda).
//
//    GET    /templates/placeholders                       yer tutucu katalogu (uye)
//    GET    /templates/starter?lang=tr|en                 baslangic sablonu (.docx; tum yer tutucular)
//    GET    /templates/default?lang=tr|en                 yerlesik varsayilan sablon (.docx)
//    GET    /document-types/:key/template                 etkin surum + tum surumler (uye)
//    POST   /document-types/:key/template/validate        multipart file -> dogrulama raporu (yazmaz)
//    POST   /document-types/:key/template/preview         multipart file -> örnek DOCX (yazmaz)
//    POST   /document-types/:key/template                 multipart file (+note, clearanceLevel) — proje lideri
//    POST   /document-types/:key/template/:version/activate   { reason } — proje lideri
//    DELETE /document-types/:key/template                 { reason } yerlesik sablona don — proje lideri
//    GET    /document-types/:key/template/:version/download
//    GET    /document-types/:key/export-profile           { profile, defaults, options }
//    PUT    /document-types/:key/export-profile           { profile, reason? } — manage_documents
//
//  Sablon dosyasi Belge Kutuphanesinde saklanir (ProjectDocument, gizlilik
//  etiketiyle); her yukleme yeni surumdur, oncekiler korunur ve geri etkin
//  yapilabilir. Dogrulama (docxTemplate.analyzeTemplate) worker thread'de calisir.
// ============================================================================
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  perm,
  isProjectLead,
  reasonOf,
} from './chainCommon.js';
import { runExtractTask } from './extractWorker.js';
import { extractDocumentText } from './documentText.js';
import { assertClearance, currentClearance } from './access.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { permits, userPermissions } from './permissions.js';
import { isValidClearanceLevel } from './constants.js';
import { OFFICE_FIELDS, PLACEHOLDERS, TEMPLATE_LIMITS, validatedTemplate } from './docxTemplate.js';
import { localizeTemplateReport } from './wordTemplateSafety.js';
import {
  buildDefaultTemplate,
  writeTemplatePreview,
  normalizeProfile,
  DEFAULT_PROFILE,
  PROFILE_LAYOUTS,
  ID_PLACEMENTS,
  PROFILE_INCLUDE,
  BANNER_POSITIONS,
  WATERMARK_MODES,
  HEADING_NUMBERS,
  WORD_SECTIONS,
  BASE_COLUMNS,
} from './templateExport.js';
import { optionalChangeNote } from './reason.js';

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const DOTX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TEMPLATE_LIMITS.maxFileBytes, files: 1, fields: 10, fieldSize: 8 * 1024 },
});
const one = (req, res, next) =>
  upload.single('file')(req, res, (err) =>
    err
      ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
          error: 'Şablon yüklenemedi (en fazla 10 MB).',
          code: err.code === 'LIMIT_FILE_SIZE' ? 'TEMPLATE_TOO_LARGE' : 'INVALID_FIELD',
        })
      : next(),
  );

const templateView = (t) => ({
  id: t.id,
  typeKey: t.typeKey,
  version: t.version,
  fileId: t.fileId,
  fileName: t.fileName,
  isActive: t.isActive,
  placeholders: t.placeholders,
  note: t.note,
  clearanceLevel: t.clearanceLevel,
  createdBy: t.createdBy,
  createdAt: t.createdAt,
  report: t.report,
});

async function loadType(pid, key) {
  const type = await prisma.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: String(key) } } });
  if (!type) throw bad('Doküman türü bulunamadı.', 404, 'DOCUMENT_TYPE_NOT_FOUND');
  return type;
}
function assertLead(req) {
  if (!isProjectLead(req)) throw bad('Bu işlemi yalnız Proje Yürütücüsü yapabilir.', 403, 'PROJECT_LEAD_REQUIRED');
}

function updateTemplate(req, type, run, leadOnly = true) {
  const pid = req.params.pid;
  return projectTx(pid, (tx) =>
    withDocxWriteScope(tx, req, pid, async (fresh) => {
      if (leadOnly) assertLead(fresh);
      if (!permits(await userPermissions(tx, fresh), 'manage_documents'))
        throw bad('Şablon yönetimi için yetkiniz yok.', 403, 'PERMISSION_DENIED');
      const current = await tx.documentType.findFirst({ where: { id: type.id, projectId: pid, key: type.key } });
      if (!current) throw bad('Doküman türü bulunamadı.', 404, 'DOCUMENT_TYPE_NOT_FOUND');
      const project = await tx.project.findUnique({ where: { id: pid }, select: { archivedAt: true } });
      if (!project || project.archivedAt) throw bad('Proje değişikliklere kapalı.', 409, 'PROJECT_ARCHIVED');
      if (leadOnly) {
        // Gizli etkin sürümü değiştirmeden, yalnız işlem yapılabilirliğini denetle.
        const [blocked] = await tx.$queryRaw`
          SELECT EXISTS (SELECT 1 FROM "DocumentTemplate" t
            JOIN "ProjectDocument" f ON f.id = t."fileId"
            WHERE t."projectId" = ${pid} AND t."typeKey" = ${type.key}
              AND t."isActive"
              AND (t."clearanceLevel" > ${currentClearance()} OR f."clearanceLevel" > ${currentClearance()}
                OR f."projectId" <> ${pid})) AS blocked`;
        if (blocked.blocked) throw bad('Şablon değiştirilemiyor.', 403, 'PERMISSION_DENIED');
      }
      return run(tx, current);
    }),
  );
}

async function analyze(file, lang) {
  if (!file?.buffer?.length)
    throw bad(
      lang === 'en' ? 'Select a DOCX or DOTX file.' : 'Bir .docx ya da .dotx dosyası seçin.',
      400,
      'INVALID_FIELD',
    );
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!['.docx', '.dotx'].includes(ext))
    throw bad(
      lang === 'en' ? 'Only DOCX or DOTX files are supported.' : 'Yalnız .docx ya da .dotx yüklenebilir.',
      415,
      'TEMPLATE_INVALID',
    );
  const report = await runExtractTask(
    'docx-template-analyze',
    { buffer: new Uint8Array(file.buffer), fileName: path.basename(file.originalname || 'sablon.docx') },
    { timeoutMs: 60_000, maxMemoryMb: 512 },
  );
  return { ext: report.isTemplateFile ? '.dotx' : '.docx', report: localizeTemplateReport(report, lang) };
}

const firstErrorCode = (report) => report.errors?.[0]?.code || 'TEMPLATE_INVALID';

export function documentTemplateRouter() {
  const r = express.Router({ mergeParams: true });

  r.get('/templates/placeholders', (req, res) =>
    res.json({
      syntax: '{{DOCUMENT_CONTENT}} | {{icindekiler seviye=2}}',
      officeFields: OFFICE_FIELDS,
      placeholders: Object.entries(PLACEHOLDERS).map(([name, d]) => ({
        name,
        alias: d.alias,
        kind: d.kind,
        description: req.query.lang === 'en' ? d.alias.replace(/[._]/g, ' ') : d.tr,
        ...(d.instr ? { field: d.instr } : {}),
      })),
    }),
  );

  const sendDocx = (res, buf, name) => {
    res.setHeader('Content-Type', /\.dotx$/i.test(name) ? DOTX_MIME : DOCX_MIME);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(buf);
  };
  r.get(
    '/templates/starter',
    wrap(async (req, res) => {
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      sendDocx(res, buildDefaultTemplate({ lang, starter: true }), `GITSIS_baslangic_sablonu_${lang}.docx`);
    }),
  );
  r.get(
    '/templates/default',
    wrap(async (req, res) => {
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      sendDocx(res, buildDefaultTemplate({ lang }), `GITSIS_varsayilan_sablon_${lang}.docx`);
    }),
  );

  r.get(
    '/document-types/:key/template',
    perm('read'),
    wrap(async (req, res) => {
      const type = await loadType(req.params.pid, req.params.key);
      const rows = await prisma.documentTemplate.findMany({
        where: { projectId: req.params.pid, typeKey: type.key },
        orderBy: { version: 'desc' },
        take: 200,
      });
      const candidate =
        rows.find((x) => x.isActive) ||
        (rows.length === 200
          ? await prisma.documentTemplate.findFirst({
              where: { projectId: req.params.pid, typeKey: type.key, isActive: true },
            })
          : null);
      const ids = new Set(rows.map((row) => row.fileId));
      if (candidate) ids.add(candidate.fileId);
      const files = await prisma.projectDocument.findMany({
        where: { projectId: req.params.pid, id: { in: [...ids] } },
        select: { id: true, clearanceLevel: true },
      });
      const visible = new Map(files.map((file) => [file.id, file.clearanceLevel]));
      const view = (row) =>
        templateView({ ...row, clearanceLevel: Math.max(row.clearanceLevel, visible.get(row.fileId)) });
      if (candidate && !visible.has(candidate.fileId))
        throw bad('Şablon dosyası kullanılamıyor.', 404, 'TEMPLATE_NOT_FOUND');
      const active = candidate;
      res.set('Cache-Control', 'no-store');
      res.json({
        typeKey: type.key,
        source: active ? 'uploaded' : 'builtin',
        active: active ? view(active) : null,
        versions: rows.filter((row) => visible.has(row.fileId)).map(view),
      });
    }),
  );

  r.post(
    '/document-types/:key/template/validate',
    perm('read'),
    one,
    wrap(async (req, res) => {
      await loadType(req.params.pid, req.params.key);
      const { report } = await analyze(req.file, req.query.lang);
      res.set('Cache-Control', 'no-store').json(report);
    }),
  );

  r.post(
    '/document-types/:key/template/preview',
    perm('read'),
    one,
    wrap(async (req, res) => {
      await loadType(req.params.pid, req.params.key);
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      const { report } = await analyze(req.file, lang);
      if (!report.ok) throw bad(report.errors[0].message, 422, firstErrorCode(report), { report });
      res.set('Cache-Control', 'no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Type', DOCX_MIME);
      res.set('Content-Disposition', 'attachment; filename="GITSIS_template_preview.docx"');
      try {
        await writeTemplatePreview(res, req.file.buffer, report, lang);
        res.end();
      } catch (e) {
        if (res.headersSent) return res.destroy();
        res.removeHeader('Content-Type');
        res.removeHeader('Content-Disposition');
        throw e;
      }
    }),
  );

  r.post(
    '/document-types/:key/template',
    perm('manage_documents'),
    one,
    wrap(async (req, res) => {
      assertLead(req);
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const type = await loadType(pid, req.params.key);
      const { ext, report } = await analyze(req.file, req.query.lang);
      if (!report.ok) throw bad(report.errors[0].message, 422, firstErrorCode(report), { report });
      const level =
        req.body?.clearanceLevel === undefined || req.body.clearanceLevel === '' ? 1 : Number(req.body.clearanceLevel);
      if (!isValidClearanceLevel(level)) throw bad('clearanceLevel 1-5 arasında olmalı.', 400, 'INVALID_CLEARANCE');
      assertClearance(level);
      const note = String(req.body?.note || '')
        .trim()
        .slice(0, 500);
      const fileName = path.parse(path.win32.basename(req.file.originalname)).name.slice(0, 250) + ext;
      const { text, status } = await extractDocumentText(req.file.buffer, '.docx').catch(() => ({
        text: null,
        status: 'failed',
      }));
      const actor = actorOf(req);
      const out = await updateTemplate(req, type, async (tx) => {
        assertClearance(level);
        const last = await tx.documentTemplate.findFirst({
          where: { projectId: pid, typeKey: type.key },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        const version = (last?.version || 0) + 1;
        const [conflict] = await tx.$queryRaw`
          SELECT EXISTS (SELECT 1 FROM "DocumentTemplate" t
            WHERE t."projectId" = ${pid} AND t."typeKey" = ${type.key}
              AND t.version >= ${version} AND t."clearanceLevel" > ${currentClearance()}) AS blocked`;
        if (conflict.blocked) throw bad('Şablon değiştirilemiyor.', 403, 'PERMISSION_DENIED');
        const file = await tx.projectDocument.create({
          data: {
            projectId: pid,
            fileName,
            ext,
            mimeType: ext === '.dotx' ? DOTX_MIME : DOCX_MIME,
            size: req.file.size,
            description: `Word şablonu: ${type.name} v${version}`.slice(0, 500),
            uploadedBy: actor,
            content: req.file.buffer,
            extractedText: text,
            textStatus: status,
            clearanceLevel: level,
          },
          select: { id: true },
        });
        await tx.documentTemplate.updateMany({
          where: { projectId: pid, typeKey: type.key, isActive: true },
          data: { isActive: false },
        });
        const tpl = await tx.documentTemplate.create({
          data: {
            projectId: pid,
            typeKey: type.key,
            version,
            fileId: file.id,
            fileName,
            isActive: true,
            report,
            placeholders: [...new Set((report.placeholders || []).map((p) => p.name))],
            note,
            clearanceLevel: level,
            createdBy: actor,
          },
        });
        await audit(tx, pid, {
          action: 'TEMPLATE_UPLOAD',
          clearanceLevel: level,
          entityType: 'document-template',
          entityId: tpl.id,
          textId: `${type.key} v${version}`,
          actor,
          newValue: auditValue({
            fileName,
            version,
            fileId: file.id,
            warnings: (report.warnings || []).length,
            unknownPlaceholders: report.unknownPlaceholders,
          }),
          message: `Word şablonu yüklendi: ${type.name} v${version} ("${fileName}").`,
          ...(note ? { reason: note } : {}),
        });
        return tpl;
      });
      res.status(201).json({ template: templateView(out), report });
    }),
  );

  r.post(
    '/document-types/:key/template/:version/activate',
    wrap(async (req, res) => {
      assertLead(req);
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const type = await loadType(pid, req.params.key);
      const reason = reasonOf(req, 'Şablon sürümü değiştirme gerekçesi');
      const version = Number(req.params.version);
      if (!Number.isSafeInteger(version) || version < 1) throw bad('Geçersiz sürüm.', 400, 'INVALID_FIELD');
      const target = await prisma.documentTemplate.findFirst({ where: { projectId: pid, typeKey: type.key, version } });
      const file =
        target &&
        (await prisma.projectDocument.findFirst({
          where: { id: target.fileId, projectId: pid },
          select: { content: true },
        }));
      if (!file) throw bad('Şablon sürümü bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      await validatedTemplate(Buffer.from(file.content));
      const out = await updateTemplate(req, type, async (tx) => {
        const tpl = await tx.documentTemplate.findFirst({
          where: { id: target.id, projectId: pid, typeKey: type.key, version, fileId: target.fileId },
        });
        if (!tpl) throw bad('Şablon sürümü bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
        const visible = await tx.projectDocument.findFirst({
          where: { id: tpl.fileId, projectId: pid },
          select: { id: true, clearanceLevel: true },
        });
        if (!visible) throw bad('Şablon dosyası bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
        await tx.documentTemplate.updateMany({
          where: { projectId: pid, typeKey: type.key, isActive: true },
          data: { isActive: false },
        });
        const row = await tx.documentTemplate.update({ where: { id: tpl.id }, data: { isActive: true } });
        await audit(tx, pid, {
          action: 'TEMPLATE_ACTIVATE',
          clearanceLevel: Math.max(tpl.clearanceLevel, visible.clearanceLevel),
          entityType: 'document-template',
          entityId: tpl.id,
          textId: `${type.key} v${version}`,
          actor: actorOf(req),
          reason,
          message: `Word şablonunun etkin sürümü: ${type.name} v${version}.`,
        });
        return row;
      });
      res.json({ template: templateView(out) });
    }),
  );

  r.delete(
    '/document-types/:key/template',
    wrap(async (req, res) => {
      assertLead(req);
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const type = await loadType(pid, req.params.key);
      const reason = reasonOf(req, 'Yerleşik şablona dönme gerekçesi');
      await updateTemplate(req, type, async (tx) => {
        const active = await tx.documentTemplate.findFirst({
          where: { projectId: pid, typeKey: type.key, isActive: true },
          select: { clearanceLevel: true },
        });
        const n = await tx.documentTemplate.updateMany({
          where: { projectId: pid, typeKey: type.key, isActive: true },
          data: { isActive: false },
        });
        await audit(tx, pid, {
          action: 'TEMPLATE_DEACTIVATE',
          clearanceLevel: active?.clearanceLevel || 1,
          entityType: 'document-template',
          entityId: type.id,
          textId: type.key,
          actor: actorOf(req),
          reason,
          message: `Word şablonu devre dışı. ${type.name}, yerleşik şablonla dışa aktarılır (${n.count} sürüm).`,
        });
      });
      res.json({ ok: true, source: 'builtin' });
    }),
  );

  r.get(
    '/document-types/:key/template/:version/download',
    perm('read'),
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const type = await loadType(pid, req.params.key);
      const version = Number(req.params.version);
      if (!Number.isSafeInteger(version) || version < 1) throw bad('Geçersiz sürüm.', 400, 'INVALID_FIELD');
      const tpl = await prisma.documentTemplate.findFirst({
        where: { projectId: pid, typeKey: type.key, version },
      });
      if (!tpl) throw bad('Şablon sürümü bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      const file = await prisma.projectDocument.findFirst({
        where: { id: tpl.fileId, projectId: pid },
        select: { content: true },
      });
      if (!file) throw bad('Şablon dosyası bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      sendDocx(res, Buffer.from(file.content), tpl.fileName.replace(/[^A-Za-z0-9._-]+/g, '_'));
    }),
  );

  // ---- Cikti profili ---------------------------------------------------------
  const profileOptions = {
    layouts: PROFILE_LAYOUTS,
    idPlacements: ID_PLACEMENTS,
    include: PROFILE_INCLUDE,
    bannerPositions: BANNER_POSITIONS,
    watermarkModes: WATERMARK_MODES,
    headingNumbers: HEADING_NUMBERS,
    sections: WORD_SECTIONS,
    columns: BASE_COLUMNS,
    pageSizes: ['A4', 'A3'],
    orientations: ['portrait', 'landscape'],
    marginMm: { min: 12, max: 50 },
  };
  r.get(
    '/document-types/:key/export-profile',
    perm('read'),
    wrap(async (req, res) => {
      const type = await loadType(req.params.pid, req.params.key);
      const profile = normalizeProfile(type.exportProfile || {});
      if (profile.logoFileId) {
        const logo = await prisma.projectDocument.findFirst({
          where: { projectId: req.params.pid, id: profile.logoFileId },
          select: { id: true },
        });
        if (!logo) profile.logoFileId = null;
      }
      res.set('Cache-Control', 'no-store').json({
        typeKey: type.key,
        profile,
        defaults: DEFAULT_PROFILE,
        options: profileOptions,
      });
    }),
  );
  r.put(
    '/document-types/:key/export-profile',
    wrap(async (req, res) => {
      await assertPerm(req, 'manage_documents');
      const pid = req.params.pid;
      const type = await loadType(pid, req.params.key);
      const b = req.body || {};
      const profile = normalizeProfile(b.profile ?? {});
      if (profile.logoFileId) {
        const f = await prisma.projectDocument.findFirst({
          where: { id: profile.logoFileId, projectId: pid },
          select: { ext: true },
        });
        if (!f || !['.png', '.jpg', '.jpeg'].includes(f.ext))
          throw bad('logoFileId kütüphanede PNG/JPEG bir dosya olmalı.', 400, 'INVALID_PROFILE');
      }
      const note = optionalChangeNote(b);
      await updateTemplate(
        req,
        type,
        async (tx, current) => {
          let level = 1;
          const oldProfile = { ...(current.exportProfile || {}) };
          const previousLogo = oldProfile.logoFileId;
          if (previousLogo) {
            const previous = await tx.projectDocument.findFirst({
              where: { id: previousLogo, projectId: pid },
              select: { clearanceLevel: true },
            });
            if (previous) level = previous.clearanceLevel;
            else {
              const [row] = await tx.$queryRaw`
              SELECT EXISTS (SELECT 1 FROM "ProjectDocument"
                WHERE id = ${previousLogo} AND "projectId" = ${pid}) AS present`;
              if (row.present) throw bad('Çıktı profili değiştirilemiyor.', 403, 'PERMISSION_DENIED');
              delete oldProfile.logoFileId;
            }
          }
          if (profile.logoFileId) {
            const logo = await tx.projectDocument.findFirst({
              where: { id: profile.logoFileId, projectId: pid, ext: { in: ['.png', '.jpg', '.jpeg'] } },
              select: { id: true, clearanceLevel: true },
            });
            if (!logo) throw bad('Logo kullanılamıyor.', 400, 'INVALID_PROFILE');
            level = Math.max(level, logo.clearanceLevel);
          }
          await tx.documentType.update({ where: { id: type.id }, data: { exportProfile: profile } });
          await audit(tx, pid, {
            action: 'EXPORT_PROFILE_UPDATE',
            clearanceLevel: level,
            entityType: 'document-type',
            entityId: type.id,
            textId: type.key,
            actor: actorOf(req),
            oldValue: auditValue(oldProfile),
            newValue: auditValue(profile),
            message: `Çıktı profili güncellendi: ${type.name}.`,
            ...(note ? { reason: note } : {}),
          });
        },
        false,
      );
      res.json({ typeKey: type.key, profile, defaults: DEFAULT_PROFILE, options: profileOptions });
    }),
  );

  return r;
}
