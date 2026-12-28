// ============================================================================
//  compliance.js — Faz 1 (IP-1.7): uyum (compliance) matrisi.
//
//  Belge seçiminde her görünür gereksinim okunur. Proje varsayılanı ve
//  yazma kapsamı yalnız uyum izlenen tiplerdir (featuresOf(type).complianceTracked).
//  Madde basina bir ComplianceRecord (yoksa sanal
//  'not_assessed'). Durum anahtarlari kararlidir:
//    compliant (Uyumlu) | partial (Kismen uyumlu) | non_compliant (Uyumsuz) |
//    not_applicable (Uygulanamaz) | not_assessed (Degerlendirilmedi)
//  Kurallar (400):
//    compliant      -> en az bir karsilayan (Satisfies) gereksinim YA DA gerekce
//                      (COMPLIANCE_EVIDENCE_REQUIRED)
//    partial / non_compliant -> aciklama/not (remark) zorunlu (REMARK_REQUIRED)
//  Her degisiklik eski -> yeni denetim satiri (COMPLIANCE_UPDATE) ile ayni
//  transaction'da; surum artar (iyimser kilit expectedVersion).
//
//  Yollar (/api/projects/:pid altinda):
//    GET   /compliance?documentId=&status=&responsibleId=&warning=&limit=&cursor=
//    PUT   /compliance/:requirementId   { status, justification?, remark?, responsibleId?, expectedVersion? }
//    PATCH /compliance                   { items: [{ requirementId, ...ayni alanlar }] }  (toplu, <=500)
//    GET   /compliance/export?documentId=&format=xlsx|docx&lang=tr|en
// ============================================================================
import { TREE_LINK_TYPE } from './dataModel.js';
import express from 'express';
import {
  prisma,
  bad,
  wrap,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  plainText,
  safeFileName,
  projectTx,
} from './chainCommon.js';
import { loadProjectGraph } from './chainGraph.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localDay } from './localTime.js';
import { buildTableDocx } from './docxTables.js';
import { enumLabel } from './reportLabels.js';
import { filterReadableTypes } from './documentTypeAccess.js';
import { featuresOf } from './docTypeFeatures.js';

export const COMPLIANCE_STATUSES = ['compliant', 'partial', 'non_compliant', 'not_applicable', 'not_assessed'];
export const COMPLIANCE_LABELS = {
  compliant: { tr: 'Uyumlu', en: 'Compliant' },
  partial: { tr: 'Kısmen uyumlu', en: 'Partially compliant' },
  non_compliant: { tr: 'Uyumsuz', en: 'Non-compliant' },
  not_applicable: { tr: 'Uygulanamaz', en: 'Not applicable' },
  not_assessed: { tr: 'Değerlendirilmedi', en: 'Not assessed' },
};
const PAGE_MAX = 1000;
const BULK_MAX = 500;
const TEXT_MAX = 5000;

/** V6 (S7): belge tipinin maddeleri uyum sutunlarini tasir mi (rol dali yerine tip verisi). */
export const isComplianceTracked = (type) => Boolean(type && featuresOf(type).complianceTracked);

/** Uyum izlenen belge tiplerinin anahtarlari (DocumentType satirlari ya da DTO'lari). */
export const complianceTrackedKeys = (types) => new Set((types || []).filter(isComplianceTracked).map((t) => t.key));

/** Projenin uyum izlenen tip anahtarlari (tipin saklanan `features` alani dahil). */
export async function loadComplianceTrackedKeys(db, pid) {
  const types = await db.documentType.findMany({
    where: { projectId: pid },
    select: { key: true, role: true, generated: true, features: true },
  });
  return complianceTrackedKeys(types);
}

/** Grafikteki tiplerden (rol + varsa features) uyum izlenen anahtarlar. */
function graphTrackedKeys(g) {
  if (g.typeByKey) return complianceTrackedKeys([...g.typeByKey.values()]);
  return complianceTrackedKeys([...(g.roleOf || new Map())].map(([key, role]) => ({ key, role })));
}

/**
 * Bir gereksinimin uyum alanlari (saf; grafik uzerinden): uyum kaydi, karsilayan
 * gereksinimler ve uyarilar. `users`, sorumlu / guncelleyen kullanici kimliklerini toplar
 * (ad cozumu cagirana aittir). `node` verilmezse maddenin yerlesimi (placement) kullanilir.
 */
export function complianceRowFields(g, reqId, users = new Map(), node = null) {
  const c = g.complianceOf.get(reqId);
  const satisfiedBy = (g.satChildren.get(reqId) || [])
    .map((id) => g.reqById.get(id))
    .filter(Boolean)
    .sort(g.itemOrder)
    .map((s) => {
      const p = g.placement.get(s.id);
      return {
        id: s.id,
        text_id: s.text_id,
        title: s.title,
        // Teknik İster Doğrulama Matrisi: karşılayan gereksinimin metni (ID + metin).
        text: g.shortText(s, 400),
        type: s.type,
        status: s.status,
        documentId: p?.documentId ?? null,
        documentCode: p?.documentCode ?? null,
        sectionNumber: p?.sectionNumber ?? null,
      };
    });
  const status = c?.status || 'not_assessed';
  const sourceRemoved = node ? Boolean(node.attributes?.sourceRemoved) : Boolean(g.placement.get(reqId)?.sourceRemoved);
  const warnings = [];
  if (status === 'compliant' && !satisfiedBy.length && !(c?.justification || '').trim())
    warnings.push('COMPLIANT_WITHOUT_EVIDENCE');
  if ((status === 'partial' || status === 'non_compliant') && !(c?.remark || '').trim())
    warnings.push('REMARK_REQUIRED');
  if (status === 'not_assessed') warnings.push('NOT_ASSESSED');
  if (status !== 'not_applicable' && !satisfiedBy.length) warnings.push('NO_SATISFYING_REQUIREMENT');
  if (sourceRemoved) warnings.push('SOURCE_REMOVED');
  if (c?.responsibleId) users.set(c.responsibleId, null);
  if (c?.updatedBy) users.set(c.updatedBy, null);
  return {
    compliance: {
      status,
      statusLabel: COMPLIANCE_LABELS[status],
      justification: c?.justification || '',
      remark: c?.remark || '',
      responsibleId: c?.responsibleId || null,
      responsibleName: null,
      version: c?.version ?? 0,
      updatedAt: c?.updatedAt ?? null,
      updatedBy: c?.updatedBy ?? null,
    },
    satisfiedBy,
    warnings,
  };
}

/**
 * Seçili belgenin görünür gereksinimleri, belge sırasında. Seçim yoksa yalnız
 * izlenen tipler. Görünmeyen belge 404, görünür ama boş belge sıfır satırdır.
 * `trackedTypeKeys`: uyum izlenen tip anahtarlari (verilmezse grafikteki tiplerden featuresOf ile).
 */
export function complianceRows(g, { documentId = null, trackedTypeKeys = null } = {}) {
  const tracked = trackedTypeKeys || graphTrackedKeys(g);
  const docs = g.docs.filter((d) => (documentId ? d.id === documentId : tracked.has(d.typeKey)));
  if (documentId && !docs.length) throw bad('Doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  const users = new Map();
  const rows = [];
  for (const d of docs) {
    for (const n of g.outlines.get(d.id) || []) {
      if (n.kind !== 'requirement' || !n.requirementId) continue;
      const r = g.reqById.get(n.requirementId);
      if (!r) continue;
      const { compliance, satisfiedBy, warnings } = complianceRowFields(g, r.id, users, n);
      rows.push({
        requirementId: r.id,
        text_id: r.text_id,
        clauseNo: n.clauseNo || r.attributes?.clause_no || null,
        title: r.title,
        text: g.shortText(r, 1000),
        sectionNumber: n.sectionNumber,
        documentId: d.id,
        documentCode: d.code,
        clearanceLevel: r.clearanceLevel,
        compliance,
        satisfiedBy,
        warnings,
      });
    }
  }
  return { rows, users };
}

/** Satırlar ve çıktı için aynı yetkili belge grafiği. */
async function buildRows(req, pid, { documentId = null, withLabels = false } = {}) {
  const g = await loadProjectGraph(req, pid, { withLabels });
  const { rows, users } = complianceRows(g, { documentId });
  if (users.size) {
    const list = await prisma.user.findMany({
      where: { id: { in: [...users.keys()] } },
      select: { id: true, name: true },
    });
    const names = new Map(list.map((u) => [u.id, u.name]));
    for (const row of rows) row.compliance.responsibleName = names.get(row.compliance.responsibleId) || null;
  }
  return { rows, g };
}

/**
 * Teknik İster Doğrulama Matrisi başlığındaki belge tipi adları: tarafın tipleri "Ad (KISA)", virgülle.
 * Taraf 'customer' = uyum izlenen tipler (featuresOf().complianceTracked), 'system' = V seviyesi
 * sistem olan tipler (featuresOf().vLevel); rol varsayılanları bugünkü rol kuralını verir.
 * Müşteri tarafında tek belge dışa aktarılıyorsa yalnız o belgenin tipi; aksi halde etkin tipler.
 */
const onSide = (x, side) => {
  const f = featuresOf(x);
  return side === 'customer' ? f.complianceTracked : f.vLevel === side;
};
export const typeLabel = (docTypes, side, exportedDoc = null) =>
  docTypes
    .filter((x) => onSide(x, side))
    .filter((x) => (side === 'customer' && exportedDoc ? x.key === exportedDoc.typeKey : x.isActive))
    .map((x) => `${x.name} (${x.shortCode})`)
    .join(', ');

/** İzlenmeyen kaynakları müşteri/sistem çifti gibi göstermeden çıktı başlığını kur. */
export function complianceLabels(types, docs) {
  if (docs.length) {
    const keys = new Set(docs.map((d) => d.typeKey));
    const selected = types.filter((t) => keys.has(t.key));
    return {
      source: selected.map((t) => `${t.name} (${t.shortCode})`).join(', '),
      system: selected.length === keys.size && selected.every(isComplianceTracked) ? typeLabel(types, 'system') : '',
    };
  }
  return { source: typeLabel(types, 'customer'), system: typeLabel(types, 'system') };
}

function summaryOf(rows) {
  const byStatus = Object.fromEntries(COMPLIANCE_STATUSES.map((s) => [s, 0]));
  const warnings = {};
  for (const r of rows) {
    byStatus[r.compliance.status] += 1;
    for (const w of r.warnings) warnings[w] = (warnings[w] || 0) + 1;
  }
  return { total: rows.length, byStatus, warnings };
}

async function validateInput(pid, input, current, satisfiedCount) {
  const b = input && typeof input === 'object' ? input : {};
  const next = {
    status: b.status !== undefined ? b.status : current?.status || 'not_assessed',
    justification: b.justification !== undefined ? b.justification : current?.justification || '',
    remark: b.remark !== undefined ? b.remark : current?.remark || '',
    responsibleId: b.responsibleId !== undefined ? b.responsibleId : current?.responsibleId || null,
  };
  if (!COMPLIANCE_STATUSES.includes(next.status))
    throw bad(`status ${COMPLIANCE_STATUSES.join(' | ')} olmalıdır.`, 400, 'INVALID_STATUS');
  for (const k of ['justification', 'remark']) {
    if (next[k] === null) next[k] = '';
    if (typeof next[k] !== 'string') throw bad(`${k} metin olmalıdır.`, 400, 'INVALID_FIELD');
    next[k] = next[k].trim();
    if (next[k].length > TEXT_MAX) throw bad(`${k} en fazla ${TEXT_MAX} karakter.`, 400, 'INVALID_FIELD');
  }
  if (next.responsibleId) {
    const m = await prisma.projectMember.findFirst({
      where: { projectId: pid, userId: String(next.responsibleId) },
      select: { userId: true },
    });
    if (!m) throw bad('Sorumlu, projenin üyesi olmalıdır.', 400, 'INVALID_RESPONSIBLE');
    next.responsibleId = m.userId;
  } else next.responsibleId = null;
  if (next.status === 'compliant' && satisfiedCount === 0 && !next.justification)
    throw bad(
      '"Uyumlu" için en az bir karşılayan gereksinim ya da açık bir gerekçe gerekir.',
      400,
      'COMPLIANCE_EVIDENCE_REQUIRED',
    );
  if ((next.status === 'partial' || next.status === 'non_compliant') && !next.remark)
    throw bad('"Kısmen uyumlu" ve "Uyumsuz" için açıklama (remark) zorunludur.', 400, 'REMARK_REQUIRED');
  return next;
}

/** Tek maddenin uyum kaydini (proje kilidi altinda) yazar. */
async function writeOne(tx, req, pid, requirementId, input) {
  const r = await tx.requirement.findFirst({ where: { id: String(requirementId), projectId: pid } });
  if (!r) throw bad('Müşteri maddesi bulunamadı.', 404, 'NOT_FOUND');
  const node = await tx.documentNode.findFirst({
    where: { requirementId: r.id },
    select: { document: { select: { typeKey: true } } },
  });
  const type = node
    ? await tx.documentType.findUnique({
        where: { projectId_key: { projectId: pid, key: node.document.typeKey } },
        select: { key: true, role: true, generated: true, features: true },
      })
    : null;
  if (!isComplianceTracked(type))
    throw bad(
      'Uyum kaydı yalnız uyum durumu izlenen dokümandaki (müşteri isterleri dokümanı gibi) maddeye yazılır.',
      400,
      'NOT_CUSTOMER_CLAUSE',
    );
  const satisfiedCount = await tx.traceabilityLink.count({
    where: { projectId: pid, fromId: r.id, type: TREE_LINK_TYPE },
  });
  const cur = await tx.complianceRecord.findUnique({ where: { requirementId: r.id } });
  if (input?.expectedVersion !== undefined && input.expectedVersion !== (cur?.version ?? 0))
    throw Object.assign(bad('Uyum kaydı başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
      currentVersion: cur?.version ?? 0,
    });
  const next = await validateInput(pid, input, cur, satisfiedCount);
  const fields = ['status', 'justification', 'remark', 'responsibleId'];
  const before = Object.fromEntries(
    fields.map((k) => [k, cur ? cur[k] : k === 'status' ? 'not_assessed' : k === 'responsibleId' ? null : '']),
  );
  const changed = fields.filter((k) => before[k] !== next[k]);
  if (!changed.length) return { row: cur, changed: [] };
  const actor = actorOf(req);
  const row = cur
    ? await tx.complianceRecord.update({
        where: { id: cur.id },
        data: { ...next, version: { increment: 1 }, updatedBy: actor },
      })
    : await tx.complianceRecord.create({
        data: { projectId: pid, requirementId: r.id, ...next, version: 1, updatedBy: actor },
      });
  await audit(tx, pid, {
    action: 'COMPLIANCE_UPDATE',
    entityType: 'compliance',
    entityId: r.id,
    textId: r.text_id,
    actor,
    field: changed.join(','),
    oldValue: auditValue(Object.fromEntries(changed.map((k) => [k, before[k]]))),
    newValue: auditValue(Object.fromEntries(changed.map((k) => [k, next[k]]))),
    message: `Uyum kaydı güncellendi (${r.text_id}): ${COMPLIANCE_LABELS[before.status].tr} -> ${COMPLIANCE_LABELS[next.status].tr}.`,
  });
  return { row, changed };
}

const recordView = (requirementId, row) => ({
  requirementId,
  status: row?.status || 'not_assessed',
  statusLabel: COMPLIANCE_LABELS[row?.status || 'not_assessed'],
  justification: row?.justification || '',
  remark: row?.remark || '',
  responsibleId: row?.responsibleId || null,
  version: row?.version ?? 0,
  updatedAt: row?.updatedAt ?? null,
  updatedBy: row?.updatedBy ?? null,
});

export function complianceRouter() {
  const r = express.Router({ mergeParams: true });

  r.get(
    '/compliance',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read', 'req-user');
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      let { rows } = await buildRows(req, pid, { documentId });
      const summary = summaryOf(rows);
      if (req.query.status) {
        const want = String(req.query.status).split(',');
        rows = rows.filter((x) => want.includes(x.compliance.status));
      }
      if (req.query.responsibleId)
        rows = rows.filter((x) => x.compliance.responsibleId === String(req.query.responsibleId));
      if (req.query.warning) rows = rows.filter((x) => x.warnings.includes(String(req.query.warning)));
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 200, 1), PAGE_MAX);
      // Negatif imlec slice'ta sondan saymasin: tamsayi + alt sinir 0.
      const decoded = req.query.cursor
        ? Number.parseInt(Buffer.from(String(req.query.cursor), 'base64url').toString(), 10) || 0
        : 0;
      const offset = Math.max(decoded, 0);
      const page = rows.slice(offset, offset + limit);
      res.json({
        summary,
        total: rows.length,
        data: page,
        nextCursor:
          offset + page.length < rows.length ? Buffer.from(String(offset + page.length)).toString('base64url') : null,
        statuses: COMPLIANCE_STATUSES.map((key) => ({ key, label: COMPLIANCE_LABELS[key] })),
      });
    }),
  );

  r.put(
    '/compliance/:requirementId',
    wrap(async (req, res) => {
      await assertPerm(req, 'edit_compliance');
      const pid = req.params.pid;
      const out = await projectTx(pid, (tx) => writeOne(tx, req, pid, req.params.requirementId, req.body || {}));
      res.json({ ...recordView(req.params.requirementId, out.row), changed: out.changed });
    }),
  );

  r.patch(
    '/compliance',
    wrap(async (req, res) => {
      await assertPerm(req, 'edit_compliance');
      const pid = req.params.pid;
      const items = req.body?.items;
      if (!Array.isArray(items) || !items.length || items.length > BULK_MAX)
        throw bad(`items 1-${BULK_MAX} elemandan oluşmalıdır.`, 400, 'INVALID_FIELD');
      const out = await projectTx(pid, async (tx) => {
        const results = [];
        for (const [i, it] of items.entries()) {
          try {
            const w = await writeOne(tx, req, pid, it?.requirementId, it);
            results.push({ ...recordView(it.requirementId, w.row), changed: w.changed });
          } catch (e) {
            e.extra = { index: i, requirementId: it?.requirementId ?? null };
            throw e;
          }
        }
        return results;
      });
      res.json({ updated: out.filter((x) => x.changed.length).length, data: out });
    }),
  );

  r.get(
    '/compliance/export',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      await assertPerm(req, 'read', 'req-user');
      const format = String(req.query.format || 'xlsx').toLowerCase();
      if (!['xlsx', 'docx'].includes(format)) throw bad("format 'xlsx' ya da 'docx' olmalıdır.", 400, 'INVALID_FORMAT');
      const lang = req.query.lang === 'en' ? 'en' : 'tr';
      const documentId = req.query.documentId ? String(req.query.documentId) : null;
      if (documentId) {
        const { assertDocumentExport } = await import('./documentExportAccess.js');
        await assertDocumentExport(prisma, req, documentId);
      }
      const { rows, g } = await buildRows(req, pid, { documentId, withLabels: Boolean(documentId) });
      const summary = summaryOf(rows);
      const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
      const exportedDoc = documentId ? g.docById.get(documentId) : null;
      let marking = exportedDoc?.clearanceLevel || 1;
      for (const row of rows) {
        marking = Math.max(marking, row.clearanceLevel || 1);
        if (!exportedDoc) continue;
        marking = Math.max(marking, g.placement.get(row.requirementId)?.nodeClearance || 1);
        for (const child of row.satisfiedBy) {
          marking = Math.max(
            marking,
            g.reqById.get(child.id)?.clearanceLevel || 1,
            g.placement.get(child.id)?.nodeClearance || 1,
            g.docById.get(child.documentId)?.clearanceLevel || 1,
          );
        }
      }
      const H =
        lang === 'en'
          ? [
              'Clause No',
              'Clause ID',
              'Clause text',
              'Status',
              'Justification',
              'Remark',
              'Responsible',
              'Satisfying requirements',
              'Document',
              'Satisfying requirement text',
            ]
          : [
              'Madde No',
              'Madde ID',
              'Madde metni',
              'Durum',
              'Gerekçe',
              'Açıklama',
              'Sorumlu',
              'Karşılayan gereksinimler',
              'Doküman',
              'Karşılayan gereksinim metni',
            ];
      // Sahip kararı 6: çıktının adı "Teknik İster Doğrulama Matrisi"; başlıkta müşteri ve sistem belgesinin
      // KULLANICININ verdiği ad / kısaltma geçer (belge tipi satırları; araç kendi adını dayatmaz).
      // V6 (S7): taraflar tip verisinden (featuresOf); rol varsayılanları bugünkü başlığı verir.
      const allDocTypes = await prisma.documentType.findMany({
        where: { projectId: pid },
        orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }],
        select: {
          key: true,
          role: true,
          generated: true,
          features: true,
          name: true,
          shortCode: true,
          isActive: true,
          dedicated: true,
        },
      });
      // Belgeye ozel tipin adi belgenin adidir: okunabilir belgesi olmayan tip basliga girmez.
      const docTypes = await filterReadableTypes(prisma, pid, allDocTypes);
      const { source, system } = complianceLabels(docTypes, exportedDoc ? [exportedDoc] : []);
      const matrixTitle =
        lang === 'en' ? 'Technical Requirements Verification Matrix' : 'Teknik İster Doğrulama Matrisi';
      const betweenLabel = [source, system].filter(Boolean).join(' ↔ ');
      const satisfyingText = (x) =>
        x.satisfiedBy.map((s) => `${s.text_id}: ${plainText(s.text || s.title || '', 400)}`).join('\n');
      const line = (x) => [
        x.clauseNo || x.sectionNumber || '',
        x.text_id,
        plainText(x.text, 400),
        x.compliance.statusLabel[lang],
        x.compliance.justification,
        x.compliance.remark,
        x.compliance.responsibleName || '',
        x.satisfiedBy
          .map(
            (s) =>
              `${s.text_id}${s.documentCode ? ` (${s.documentCode}${s.sectionNumber ? ` §${s.sectionNumber}` : ''})` : ''}`,
          )
          .join('\n'),
        x.documentCode,
        satisfyingText(x),
      ];
      const stamp = localDay();
      const base = `Teknik_Ister_Dogrulama_Matrisi_${safeFileName(project?.name)}_${stamp}`;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Classification-Level', String(marking));
      await prisma.auditLog.create({
        data: {
          projectId: pid,
          action: 'EXPORT',
          entityType: 'compliance-matrix',
          entityId: documentId,
          actor: actorOf(req),
          field: format,
          newValue: auditValue({ format, rows: rows.length, marking, summary: summary.byStatus }),
          message: `Teknik İster Doğrulama Matrisi (uyum matrisi) dışa aktarıldı (${format}): ${rows.length} madde.`,
        },
      });
      if (format === 'docx') {
        const buf = buildTableDocx({
          title: matrixTitle,
          subtitle: [betweenLabel, project?.name].filter(Boolean).join(' — '),
          info: [
            [lang === 'en' ? 'Date' : 'Tarih', stamp],
            [lang === 'en' ? 'Clauses' : 'Madde', String(rows.length)],
            ...Object.entries(summary.byStatus).map(([k, v]) => [COMPLIANCE_LABELS[k][lang], String(v)]),
          ],
          columns: [
            { head: H[0], width: 900 },
            { head: H[1], width: 1500 },
            { head: H[2], width: 3900 },
            { head: H[3], width: 1300 },
            { head: H[4], width: 2400 },
            { head: H[5], width: 1700 },
            { head: H[6], width: 1300 },
            { head: H[7], width: 1570 },
          ],
          // Word tablosunda karşılayan gereksinim ID + metin aynı hücrededir (sütun sayısı değişmez).
          rows: rows.map((x) => [...line(x).slice(0, 7), satisfyingText(x)]),
          marking: `${lang === 'en' ? 'Classification' : 'Gizlilik'}: ${marking}`,
        });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        res.setHeader('Content-Disposition', `attachment; filename="${base}.docx"`);
        return res.end(buf);
      }
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
      // Sayfa adı 31 karakterle sınırlıdır; tam başlık ve belge adları Özet sayfasının başındadır.
      const sheet = lang === 'en' ? 'Tech. Req. Verification Matrix' : matrixTitle;
      const sumSheet = lang === 'en' ? 'Summary' : 'Özet';
      const xlsx = new XlsxStreamWriter(res, [sheet, sumSheet]);
      await xlsx.start();
      await xlsx.addSheet(sheet, { widths: [12, 22, 70, 18, 40, 30, 20, 40, 14, 70] }, async (s) => {
        await s.addRow(H, XLSX_STYLE.HEADER_BLUE);
        for (const x of rows) await s.addRow(line(x));
      });
      await xlsx.addSheet(sumSheet, { widths: [34, 60] }, async (s) => {
        await s.addRow([matrixTitle, project?.name || ''], XLSX_STYLE.HEADER_BLUE);
        const selectedOnly = exportedDoc && !isComplianceTracked(docTypes.find((t) => t.key === exportedDoc.typeKey));
        const sourceLabel = selectedOnly
          ? lang === 'en'
            ? 'Selected document'
            : 'Seçilen doküman'
          : lang === 'en'
            ? 'Customer document'
            : 'Müşteri dokümanı';
        await s.addRow([sourceLabel, source]);
        if (system) await s.addRow([lang === 'en' ? 'System document' : 'Sistem dokümanı', system]);
        await s.addRow([lang === 'en' ? 'Date' : 'Tarih', stamp]);
        await s.addRow([]);
        await s.addRow([lang === 'en' ? 'Status' : 'Durum', lang === 'en' ? 'Count' : 'Adet'], XLSX_STYLE.HEADER_BLUE);
        for (const [k, v] of Object.entries(summary.byStatus)) await s.addRow([COMPLIANCE_LABELS[k][lang], v]);
        for (const [k, v] of Object.entries(summary.warnings))
          await s.addRow([`${lang === 'en' ? 'Warning' : 'Uyarı'}: ${enumLabel('warning', k, lang)}`, v]);
      });
      await xlsx.finish();
    }),
  );

  return r;
}
