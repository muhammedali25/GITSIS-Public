// ============================================================================
//  docTableExport.js — Bir belgenin maddelerini TABLO olarak Excel'e verir (sahip kararı 9).
//
//  GET /api/projects/:pid/export/document?format=xlsx&documentId=<id>[&lang=tr|en]
//      [&content=1]      başlık, metin ve tabloları "Doküman içeriği" sayfasına ekler
//      [&columns=a,b]    sütun seçimi; ID ve metin her zaman kalır
//      [&inspect=rows]   dosya ve denetim satırı üretmeden inecek satır sayıları
//  (docExport.exportDocumentHandler bu işleve devreder; yalnız canlı belge, baseline değil.)
//
//  Sütunlar: ID, bölüm (bölüm numarası + başlık), metin, karşıladığı üst madde(ler) (ID),
//  doğrulama yöntemi, doğrulayan test(ler) (ID), doğrulama durumu (onay değil). Test maddesi
//  satırında "üst madde" testin doğruladığı gereksinimlerdir, yöntem testin yöntemidir, durum testin
//  doğrulama hükmüdür. Okunabilir maddelerde kullanılan özel alanlar yedi sabit sütundan sonra gelir.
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
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localDay } from './localTime.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { enumLabel } from './reportLabels.js';
import { isValidClearanceLevel } from './constants.js';
import { collectRichRefs, hasUnknownRichData, loadRichContext, richRefsClearance } from './richRefs.js';
import { itemRichHtml, showLinkTargets } from './tadRich.js';
import { titleRepeatsText } from './itemTitle.js';
import { parseRichText } from './richText.js';
import {
  documentContentRows,
  documentTableLayout,
  planLongCells,
  writeContentSheet,
  writeDocumentSheet,
} from './docTableXlsx.js';
export { planLongCells };

const SHEET = { tr: 'Doküman tablosu', en: 'Document table' };
const CONTENT = { tr: 'Doküman içeriği', en: 'Document content' };
const INFO = { tr: 'Bilgi', en: 'Info' };

const itemText = (title, description) => {
  const t = String(title || '').trim();
  const d = plainText(description ?? '');
  if (!t || t === d || titleRepeatsText(t, d)) return d;
  return d ? `${t}\n${d}` : t;
};

/** Başlık, metin ve maddelerin içerik sayfası satırları ile bunların derecesi. */
async function documentContent(pid, perms, nodes, items, sectionOf, lang) {
  const entries = [];
  const htmls = [];
  let marking = 1;
  for (const n of nodes) {
    const item = items.get(n.requirementId || n.testCaseId);
    if ((n.requirementId || n.testCaseId) && !item) continue;
    marking = Math.max(marking, n.clearanceLevel || 1, item?.clearanceLevel || 1);
    const html = (item ? item.description : n.kind === 'heading' ? '' : n.body) || '';
    if (html) htmls.push(html);
    const title = String(item?.title || '').trim();
    entries.push({
      kind: n.kind,
      section: n.kind === 'heading' ? n.number || '' : sectionOf(n),
      head: item
        ? [item.text_id, titleRepeatsText(title, plainText(html)) ? '' : title].filter(Boolean).join(' — ')
        : n.kind === 'heading'
          ? n.heading || ''
          : n.clauseNo || '',
      html,
    });
  }
  const refs = collectRichRefs(htmls);
  marking = Math.max(marking, (await richRefsClearance(prisma, pid, refs, perms, { files: false })).references);
  if (htmls.some((html) => hasUnknownRichData(html))) marking = Math.max(marking, currentClearance() ?? 1);
  // Okunamayan hedefin kodu yazılmaz. Görselin yalnız yeri belirtilir, adresler düz yazıdır.
  const { refs: targets } = await loadRichContext(prisma, pid, refs, perms, { withFiles: false });
  const body = (html) => parseRichText(showLinkTargets(html).replace(/<img\b[^>]*>/gi, '[görsel]'), { refs: targets });
  const rows = documentContentRows(
    entries.map(({ html, ...entry }) => ({ ...entry, body: html ? body(html) : null })),
    lang,
  );
  return { rows, marking };
}

/** Belge tablosu satırları (belge sırası). Saf değil: istek kapsamlı okumalar yapar. */
export async function documentTableRows(req, pid, docRow, lang, { columns = null, content = false } = {}) {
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
      attributes: true,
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
          attributes: true,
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
        attributes: r.attributes,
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
        attributes: x.attributes,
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
  // Hücre metni atıfın kodunu taşır: hedefin derecesi de damgaya girer. Görsel Excel'e basılmaz.
  const rich = collectRichRefs([...requirements, ...tests].flatMap((r) => itemRichHtml(r)));
  marking = Math.max(marking, (await richRefsClearance(prisma, pid, rich, perms, { files: false })).references);
  if (!isValidClearanceLevel(marking)) marking = Math.min(5, Math.max(1, marking));
  const entities = ['both'];
  if (requirements.length) entities.push('requirement');
  if (tests.length) entities.push('testcase');
  const definitions = rows.length
    ? await prisma.attributeDefinition.findMany({
        where: { projectId: pid, entityType: { in: entities }, system: false },
        select: { key: true, label: true, entityType: true, dataType: true, options: true, multiple: true },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }, { key: 'asc' }, { entityType: 'asc' }],
      })
    : [];
  // İçerik sayfasının başlıkları kendi derecesinde sayılır. Yalnız tablo inerse damgayı yükseltmez.
  const own = marking;
  const contentSheet = content
    ? await documentContent(pid, perms, nodes, new Map([...reqRow, ...testRow]), sectionOf, lang)
    : null;
  return { ...documentTableLayout(rows, definitions, lang, columns), marking: own, content: contentSheet };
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
  const inspect = q.inspect === 'rows';
  const table = await documentTableRows(req, pid, docRow, lang, {
    columns: q.columns,
    content: q.content || inspect,
  });
  const { rows, headers } = table;
  const contentRows = table.content?.rows || [];
  const marking = q.content ? Math.max(table.marking, table.content.marking) : table.marking;
  const counts = {
    requirements: rows.filter((r) => r.kind === 'requirement').length,
    tests: rows.filter((r) => r.kind === 'testItem').length,
  };
  if (inspect) {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ...counts,
      contentRows: contentRows.length,
      marking,
      columns: table.keys.map((key, i) => ({ key, label: headers[i] })),
    });
  }
  if (!rows.length && !(q.content && contentRows.length))
    throw bad(
      lang === 'en'
        ? q.content
          ? 'This document has no content you can read.'
          : 'This document has no requirements or test items. Add headings, text and tables to the file.'
        : q.content
          ? 'Bu dokümanda okuyabildiğiniz içerik yok.'
          : 'Bu dokümanda gereksinim veya test maddesi yok. Başlık, metin ve tabloları da ekleyin.',
      409,
      'EXPORT_EMPTY',
    );
  const { name: contentSheet, parts } = planLongCells(rows, lang, headers);
  const stamp = localDay();
  const fileBase = `${safeFileName(docRow.documentNumber || docRow.code)}_${safeFileName(docRow.title)}_${stamp}`;
  // Denetim satırı işlem kapsamıyla etiketlenir. Yalnız bu yazımda çıktının damgasını kullan.
  assertClearance(marking);
  await withAccessScope(marking, async () => {
    await prisma.auditLog.create({
      data: {
        projectId: pid,
        action: 'EXPORT',
        entityType: 'document',
        entityId: docRow.id,
        textId: docRow.code ?? null,
        actor: req.auth?.userId ?? null,
        field: 'xlsx',
        clearanceLevel: marking,
        newValue: JSON.stringify({
          format: 'xlsx',
          table: true,
          ...counts,
          ...(q.content && { contentRows: contentRows.length }),
          marking,
          lang,
        }),
        message: `Doküman tablosu dışa aktarıldı (xlsx): ${docRow.code}, ${counts.requirements} gereksinim, ${counts.tests} test.`,
      },
    });
  });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileBase}.xlsx"`);
  const xlsx = new XlsxStreamWriter(res, [
    SHEET[lang],
    ...(q.content ? [CONTENT[lang]] : []),
    INFO[lang],
    ...(parts.length ? [contentSheet] : []),
  ]);
  await xlsx.start();
  // Every printed sheet carries the marking, not only the content sheet.
  const banner = markText(MARKS[lang], marking);
  await writeDocumentSheet(xlsx, SHEET[lang], table, banner);
  if (q.content) await writeContentSheet(xlsx, CONTENT[lang], contentRows, lang, banner);
  await xlsx.addSheet(INFO[lang], { widths: [28, 70], fitToWidth: true, banner }, async (s) => {
    const en = lang === 'en';
    await s.addRow([en ? 'Field' : 'Alan', en ? 'Value' : 'Değer'], XLSX_STYLE.HEADER_BLUE);
    await s.addRow([en ? 'Document' : 'Doküman', `${docRow.documentNumber || docRow.code} — ${docRow.title}`]);
    if (docRow.stockNumber)
      await s.addRow([en ? 'System / product stock number' : 'Sistem / ürün stok numarası', docRow.stockNumber]);
    await s.addRow([en ? 'Version' : 'Sürüm', docRow.versionLabel || '']);
    await s.addRow([en ? 'Date' : 'Tarih', stamp]);
    await s.addRow([en ? 'Requirements' : 'Gereksinim', counts.requirements]);
    await s.addRow([en ? 'Test items' : 'Test maddesi', counts.tests]);
    await s.addRow([MARKS[lang].marking, markLabel(MARKS[lang], marking)]);
  });
  if (parts.length)
    await xlsx.addSheet(
      contentSheet,
      { widths: [14, 26, 10, 80], freezeHeader: true, fitToWidth: true, landscape: true, banner },
      async (s) => {
        await s.addRow(
          lang === 'en' ? ['Source row', 'Column', 'Part', 'Content'] : ['Kaynak satır', 'Sütun', 'Parça', 'İçerik'],
          XLSX_STYLE.HEADER_BLUE,
        );
        for (const part of parts) await s.addRow(part, XLSX_STYLE.WRAPPED);
      },
    );
  await xlsx.finish();
}
