// ============================================================================
//  docTableExport.js — Bir belgenin maddelerini TABLO olarak Excel'e verir (sahip kararı 9).
//
//  GET /api/projects/:pid/export/document?format=xlsx&documentId=<id>[&lang=tr|en]
//  (docExport.exportDocumentHandler bu işleve devreder; yalnız canlı belge, baseline değil.)
//
//  Sütunlar: ID, bölüm (bölüm numarası + başlık), metin, karşıladığı üst madde(ler) (ID),
//  doğrulama yöntemi, doğrulayan test(ler) (ID), doğrulama durumu (onay değil). Test maddesi
//  satırında "üst madde" testin doğruladığı gereksinimlerdir, yöntem testin yöntemidir, durum testin
//  doğrulama hükmüdür.
//
//  Kurallar Word çıktısıyla aynıdır: okuma izni olmayan tip SQL'de dışarıdadır, gizlilik ve çöp kutusu
//  istek kapsamlı Prisma (db.js) süzgecindedir, EXPORT denetim kaydı yazılır, X-Classification-Level
//  çıktıya giren en yüksek etikettir. Okuyanın göremediği üst madde / test yalnız ATLANIR: sayısı,
//  kimliği ya da varlığı çıktıya girmez.
// ============================================================================
import { prisma, bad, plainText, plannedMethodsLabel, methodKeyOfTest, safeFileName } from './chainCommon.js';
import { userPermissions, allowedTypes } from './permissions.js';
import { buildOutline, loadDocumentNodes } from './specDocuments.js';
import { byTextId } from './chainGraph.js';
import { getModel } from './dataModel.js';
import { assertClearance, currentClearance, withAccessScope } from './access.js';
import { XlsxStreamWriter, XLSX_STYLE, MAX_CELL_CHARS } from './xlsxStream.js';
import { enumLabel } from './reportLabels.js';
import { isValidClearanceLevel } from './constants.js';

const HEAD = {
  tr: [
    'ID',
    'Bölüm',
    'Metin',
    'Karşıladığı üst madde(ler)',
    'Doğrulama yöntemi',
    'Doğrulayan test(ler)',
    'Doğrulama durumu',
  ],
  en: [
    'ID',
    'Section',
    'Text',
    'Satisfied parent item(s)',
    'Verification method',
    'Verifying test(s)',
    'Verification status',
  ],
};
const SHEET = { tr: 'Doküman tablosu', en: 'Document table' };
const INFO = { tr: 'Bilgi', en: 'Info' };

const itemText = (title, description) => {
  const t = String(title || '').trim();
  const d = plainText(description ?? '');
  if (!t || t === d) return d;
  return d ? `${t}\n${d}` : t;
};

/** Belge tablosu satırları (belge sırası). Saf değil: istek kapsamlı okumalar yapar. */
export async function documentTableRows(req, pid, docRow, lang) {
  const perms = await userPermissions(prisma, req);
  const testTypes = allowedTypes(perms, 'read', 'testcase');
  const reqTypes = allowedTypes(perms, 'read', 'requirement');
  const [nodes, model] = await Promise.all([
    loadDocumentNodes(req, docRow.id, { withItems: false }).then(buildOutline),
    getModel(prisma, pid),
  ]);
  const reqIds = nodes
    .filter((n) => n.kind === 'requirement')
    .map((n) => n.requirementId)
    .filter(Boolean);
  const testIds = nodes
    .filter((n) => n.kind === 'testItem')
    .map((n) => n.testCaseId)
    .filter(Boolean);
  const level = currentClearance() ?? 1;
  const { EXPORT_LIMITS } = await import('./traceability.js');
  // Sorgu yalnız belgeye giren ilişkileri ve iki okunabilir ucun kodunu getirir.
  const links = await prisma.$queryRaw`
    SELECT l."fromId", l."toId", p.text_id AS "fromCode", c.text_id AS "toCode", true AS tree,
           GREATEST(l."clearanceLevel", p."clearanceLevel", c."clearanceLevel") AS level
      FROM "TraceabilityLink" l
      JOIN "Requirement" p ON p.id = l."fromId" AND p."projectId" = l."projectId"
      JOIN "Requirement" c ON c.id = l."toId" AND c."projectId" = l."projectId"
     WHERE l."projectId" = ${pid} AND l.type = ${model.treeLinkType} AND c.id = ANY(${reqIds}::text[])
       AND p.type = ANY(${reqTypes}::text[]) AND c.type = ANY(${reqTypes}::text[])
       AND p."deletedAt" IS NULL AND c."deletedAt" IS NULL
       AND GREATEST(l."clearanceLevel", p."clearanceLevel", c."clearanceLevel") <= ${level}
    UNION ALL
    SELECT l."fromId", l."toId", r.text_id, t.text_id, false,
           GREATEST(l."clearanceLevel", r."clearanceLevel", t."clearanceLevel")
      FROM "TraceabilityLink" l
      JOIN "Requirement" r ON r.id = l."fromId" AND r."projectId" = l."projectId"
      JOIN "TestCase" t ON t.id = l."toId" AND t."projectId" = l."projectId"
     WHERE l."projectId" = ${pid} AND l.type = ANY(${model.verificationLinkTypes}::text[])
       AND (r.id = ANY(${reqIds}::text[]) OR t.id = ANY(${testIds}::text[]))
       AND r.type = ANY(${reqTypes}::text[]) AND t.type = ANY(${testTypes}::text[])
       AND r."deletedAt" IS NULL AND t."deletedAt" IS NULL
       AND GREATEST(l."clearanceLevel", r."clearanceLevel", t."clearanceLevel") <= ${level}
     LIMIT ${EXPORT_LIMITS.maxRows + 1}`;
  if (links.length > EXPORT_LIMITS.maxRows)
    throw bad('Doküman bağlantı sayısı dışa aktarma sınırını aşıyor.', 413, 'EXPORT_ROW_LIMIT');
  let marking = Math.max(1, docRow.clearanceLevel || 1);
  const headingTitle = new Map(nodes.filter((n) => n.kind === 'heading' && n.number).map((n) => [n.number, n]));
  const sectionOf = (n) => {
    const no = n.sectionNumber || '';
    const heading = headingTitle.get(no);
    marking = Math.max(marking, heading?.clearanceLevel || 1);
    const title = heading?.heading || '';
    return [no, title].filter(Boolean).join(' ');
  };
  const parents = new Map();
  const verifiers = new Map();
  const add = (map, id, code, label) => {
    if (!map.has(id)) map.set(id, new Map());
    const entries = map.get(id);
    entries.set(code, Math.max(entries.get(code) || 1, label));
  };
  for (const link of links) {
    add(parents, link.toId, link.fromCode, link.level);
    if (!link.tree) add(verifiers, link.fromId, link.toCode, link.level);
  }
  const requirements = await prisma.requirement.findMany({
    where: { projectId: pid, id: { in: reqIds }, type: { in: reqTypes } },
    select: {
      id: true,
      text_id: true,
      title: true,
      description: true,
      plannedVerificationMethod: true,
      status: true,
      clearanceLevel: true,
    },
  });
  const reqRow = new Map(requirements.map((r) => [r.id, r]));
  const tests = testIds.length
    ? await prisma.testCase.findMany({
        where: { projectId: pid, id: { in: testIds }, type: { in: testTypes } },
        select: {
          id: true,
          text_id: true,
          title: true,
          description: true,
          verificationMethod: true,
          verificationStatus: true,
          clearanceLevel: true,
        },
      })
    : [];
  const testRow = new Map(tests.map((x) => [x.id, x]));
  const ids = (entries) => {
    if (!entries) return '';
    const codes = [];
    for (const [text_id, label] of entries) {
      marking = Math.max(marking, label);
      codes.push({ text_id });
    }
    return codes
      .sort(byTextId)
      .map((row) => row.text_id)
      .join('\n');
  };

  const rows = [];
  for (const n of nodes) {
    if (n.kind === 'requirement' && n.requirementId) {
      const r = reqRow.get(n.requirementId);
      if (!r) continue;
      marking = Math.max(marking, r.clearanceLevel || 1, n.clearanceLevel || 1);
      rows.push({
        kind: 'requirement',
        cells: [
          r.text_id,
          sectionOf(n),
          itemText(r.title, r.description),
          ids(parents.get(r.id)),
          r.plannedVerificationMethod ? plannedMethodsLabel(r.plannedVerificationMethod, lang) : '',
          ids(verifiers.get(r.id)),
          enumLabel('requirementStatus', r.status, lang),
        ],
      });
    } else if (n.kind === 'testItem' && n.testCaseId) {
      const x = testRow.get(n.testCaseId);
      if (!x) continue;
      marking = Math.max(marking, x.clearanceLevel || 1, n.clearanceLevel || 1);
      rows.push({
        kind: 'testItem',
        cells: [
          x.text_id,
          sectionOf(n),
          itemText(x.title, x.description),
          ids(parents.get(x.id)),
          x.verificationMethod
            ? plannedMethodsLabel(methodKeyOfTest(x.verificationMethod), lang) || x.verificationMethod
            : '',
          '',
          enumLabel('testVerdict', x.verificationStatus, lang),
        ],
      });
    }
  }
  if (!isValidClearanceLevel(marking)) marking = Math.min(5, Math.max(1, marking));
  return { rows, marking };
}

// Kaynak satır ve alanla birlikte saklanan parçalar, Unicode çiftlerini bölmez.
export function planLongCells(rows, lang) {
  const parts = [];
  const name = lang === 'en' ? 'Long content' : 'Uzun içerik';
  for (const [index, row] of rows.entries()) {
    for (const [column, value] of row.cells.entries()) {
      if (typeof value !== 'string' || value.length <= MAX_CELL_CHARS) continue;
      const first = parts.length + 2;
      let part = 1;
      for (let start = 0; start < value.length;) {
        let end = Math.min(start + MAX_CELL_CHARS, value.length);
        if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
        if (parts.length >= 1048575) throw bad('Uzun içerik sayfasının satır sınırı aşıldı.', 413);
        parts.push([index + 2, HEAD[lang][column], part++, value.slice(start, end)]);
        start = end;
      }
      row.cells[column] = `${name}!D${first}:D${parts.length + 1}`;
    }
  }
  return { name, parts };
}

/** format=xlsx: belge kabının tablo çıktısı (akışla). */
export async function exportDocumentTableXlsx(req, res, q) {
  const pid = req.params.pid;
  if (!q.documentId) throw bad('Excel (tablo) çıktısı için documentId zorunludur.', 400);
  if (q.baselineId) throw bad('Excel (tablo) çıktısı yalnızca canlı dokümandan alınır.', 400);
  // İzin: Word çıktısıyla aynı (hiçbir gereksinim tipini okuyamayan 403).
  const perms = await userPermissions(prisma, req);
  if (allowedTypes(perms, 'read', 'requirement').length === 0) throw bad('Bu işlem için yetkiniz yok.', 403);
  const stored = await prisma.document.findFirst({ where: { id: q.documentId, projectId: pid } });
  if (!stored) throw bad('Doküman bulunamadı.', 404);
  // V4: bilgi sayfasindaki surum, belge sayfasinda gosterilenle aynidir.
  const docRow = await (await import('./docBaselines.js')).withEffectiveVersion(pid, stored);
  const lang = q.lang;
  const { rows, marking } = await documentTableRows(req, pid, docRow, lang);
  const { name: contentSheet, parts } = planLongCells(rows, lang);
  const stamp = new Date().toISOString().slice(0, 10);
  const fileBase = `${safeFileName(docRow.documentNumber || docRow.code)}_${safeFileName(docRow.title)}_${stamp}`;
  const counts = {
    requirements: rows.filter((r) => r.kind === 'requirement').length,
    tests: rows.filter((r) => r.kind === 'testItem').length,
  };
  // Denetim satırı işlem kapsamıyla etiketlenir. Yalnız bu yazımda çıktının damgasını kullan.
  assertClearance(marking);
  await withAccessScope(marking, async () => {
    await prisma.auditLog.create({
      data: {
        projectId: pid,
        action: 'EXPORT',
        entityType: 'document',
        entityId: docRow.id,
        actor: req.auth?.userId ?? null,
        field: 'xlsx',
        clearanceLevel: marking,
        newValue: JSON.stringify({ format: 'xlsx', table: true, ...counts, marking, lang }),
        message: `Doküman tablosu dışa aktarıldı (xlsx): ${docRow.code}, ${counts.requirements} gereksinim, ${counts.tests} test.`,
      },
    });
  });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.xlsx"`);
  const xlsx = new XlsxStreamWriter(res, [SHEET[lang], INFO[lang], ...(parts.length ? [contentSheet] : [])]);
  await xlsx.start();
  await xlsx.addSheet(
    SHEET[lang],
    { widths: [18, 30, 80, 24, 24, 24, 18], freezeHeader: true, freezeFirstColumn: true, autoFilter: true },
    async (s) => {
      await s.addRow(HEAD[lang], XLSX_STYLE.HEADER_BLUE);
      for (const r of rows) await s.addRow(r.cells, XLSX_STYLE.WRAPPED);
    },
  );
  await xlsx.addSheet(INFO[lang], { widths: [28, 70] }, async (s) => {
    const en = lang === 'en';
    await s.addRow([en ? 'Field' : 'Alan', en ? 'Value' : 'Değer'], XLSX_STYLE.HEADER_BLUE);
    await s.addRow([en ? 'Document' : 'Doküman', `${docRow.documentNumber || docRow.code} — ${docRow.title}`]);
    if (docRow.stockNumber)
      await s.addRow([en ? 'System / product stock number' : 'Sistem / ürün stok numarası', docRow.stockNumber]);
    await s.addRow([en ? 'Version' : 'Sürüm', docRow.versionLabel || '']);
    await s.addRow([en ? 'Date' : 'Tarih', stamp]);
    await s.addRow([en ? 'Requirements' : 'Gereksinim', counts.requirements]);
    await s.addRow([en ? 'Test items' : 'Test maddesi', counts.tests]);
    await s.addRow([en ? 'Classification' : 'Gizlilik', String(marking)]);
  });
  if (parts.length)
    await xlsx.addSheet(contentSheet, { widths: [14, 26, 10, 80], freezeHeader: true }, async (s) => {
      await s.addRow(
        lang === 'en' ? ['Source row', 'Column', 'Part', 'Content'] : ['Kaynak satır', 'Sütun', 'Parça', 'İçerik'],
        XLSX_STYLE.HEADER_BLUE,
      );
      for (const part of parts) await s.addRow(part, XLSX_STYLE.WRAPPED);
    });
  await xlsx.finish();
}
