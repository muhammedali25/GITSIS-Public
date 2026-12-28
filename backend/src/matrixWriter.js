// ============================================================================
//  matrixWriter.js — V6 "Bağ matrisi": dosya yazıcı (XLSX akışla, DOCX tek tablo).
//
//  Dosyaya YALNIZ seçilen sütunlar, seçilen sırada girer. Hücre değerleri
//  matrixColumns.js'in gösterim değerleridir (metin, metin dizisi, sayı, mantıksal);
//  burada yalnız dosya biçimine çevrilir:
//    dizi     -> sütunun `joinWith` ayracıyla (yoksa satır sonu) birleştirilir
//    mantıksal-> true "X", false boş (eksik işaretleri; bugünkü dosyalarla aynı)
//    sayı     -> XLSX'te sayı hücresi, DOCX'te metin
//  Hazır görünümün bugünkü dosyası varsa (Teknik İster Doğrulama Matrisi, Gereksinim
//  İzlenebilirlik Matrisi, Doğrulama Matrisi) başlıklar o dosyanın başlıklarıdır
//  (anahtar anahtar eşlenmiş; kullanıcı sütun ekler / çıkarır / sıralarsa da aynı ad).
//
//  Dosya salt okunurdur: gizli "id|sürüm" sütunu yoktur, XLSX'in "Kapsam" sayfası ve
//  DOCX'in bilgi satırları bunu söyler. Gizlilik damgası çağıranın hesapladığı
//  `marking`tir (katkıda bulunan her öğenin en yüksek etiketi): `X-Classification-Level`
//  başlığı + DOCX alt bilgisi + Kapsam sayfası. Bu dosya veritabanına erişmez.
// ============================================================================
import { plainText } from './chainCommon.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { XlsxStreamWriter, XLSX_STYLE, MAX_CELL_CHARS } from './xlsxStream.js';
import { buildTablesDocx } from './docxTables.js';

export const MATRIX_MIME = Object.freeze({
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});
export const EXPORT_FORMATS = Object.freeze(['xlsx', 'docx']);

// DOCX yatay A4 kullanılabilir genişliği (16838 - 2 x 1134 dxa); compliance DOCX ile aynı.
const DOCX_TOTAL = 14570;

export const READ_ONLY_NOTE = {
  tr: 'Bu dosya salt okunurdur; değişiklikler araçta yapılır.',
  en: 'This file is read-only; changes are made in the tool.',
};

// ---------------------------------------------------------------------------
//  Hazır görünümlerin bugünkü dosya başlıkları (anahtar -> başlık)
// ---------------------------------------------------------------------------
const TIDM_HEADERS = {
  tr: {
    'item.clauseNo': 'Madde No',
    'item.id': 'Madde ID',
    'item.text': 'Madde metni',
    'compliance.status': 'Durum',
    'compliance.justification': 'Gerekçe',
    'compliance.remark': 'Açıklama',
    'compliance.responsible': 'Sorumlu',
    'child.ref': 'Karşılayan gereksinimler',
    'item.document': 'Doküman',
    'child.idText': 'Karşılayan gereksinim metni',
  },
  en: {
    'item.clauseNo': 'Clause No',
    'item.id': 'Clause ID',
    'item.text': 'Clause text',
    'compliance.status': 'Status',
    'compliance.justification': 'Justification',
    'compliance.remark': 'Remark',
    'compliance.responsible': 'Responsible',
    'child.ref': 'Satisfying requirements',
    'item.document': 'Document',
    'child.idText': 'Satisfying requirement text',
  },
};
const GIM_HEADERS = {
  tr: {
    'item.clauseNo': 'Müşteri maddesi',
    'item.id': 'Madde ID',
    'item.text': 'Madde metni',
    'compliance.status': 'Uyum',
    'level:system.document': 'Sistem dokümanı',
    'level:system.section': 'Sistem §',
    'level:system.id': 'Sistem gereksinimi',
    'level:system.title': 'Sistem başlığı',
    'subsystem.name': 'Alt sistem',
    'level:subsystem.document': 'Alt sistem dokümanı',
    'level:subsystem.section': 'Alt sistem §',
    'level:subsystem.id': 'Alt sistem gereksinimi',
    'level:subsystem.title': 'Alt sistem başlığı',
    'test.document': 'Test dokümanı',
    'test.id': 'Test maddesi',
    'test.title': 'Test başlığı',
    'method.effective': 'Yöntem',
    'test.verdict': 'Doğrulama durumu',
    'chain.status': 'Gereksinim doğrulaması',
  },
  en: {
    'item.clauseNo': 'Customer clause',
    'item.id': 'Clause ID',
    'item.text': 'Clause text',
    'compliance.status': 'Compliance',
    'level:system.document': 'System doc',
    'level:system.section': 'System §',
    'level:system.id': 'System req.',
    'level:system.title': 'System title',
    'subsystem.name': 'Subsystem',
    'level:subsystem.document': 'Subsystem doc',
    'level:subsystem.section': 'Subsystem §',
    'level:subsystem.id': 'Subsystem req.',
    'level:subsystem.title': 'Subsystem title',
    'test.document': 'Test doc',
    'test.id': 'Test item',
    'test.title': 'Test title',
    'method.effective': 'Method',
    'test.verdict': 'Verification status',
    'chain.status': 'Requirement verification',
  },
};
const DM_HEADERS = {
  tr: {
    'item.document': 'Doküman',
    'item.section': '§',
    'item.id': 'Gereksinim',
    'item.title': 'Başlık',
    'item.type': 'Tip',
    'method.planned': 'Planlanan yöntem',
    'method.effective': 'Etkin yöntem(ler)',
    'test.ref': 'Doğrulayan maddeler',
    'test.idVerdict': 'Madde durumu',
    verification: 'Doğrulama',
    'item.status': 'Gereksinim doğrulaması',
    'gap.noMethod': 'Yöntem yok',
    'gap.noTest': 'Doğrulayan yok',
    activities: 'Doğrulama faaliyetleri',
    activityPartial: 'Kısmi kanıt',
  },
  en: {
    'item.document': 'Document',
    'item.section': '§',
    'item.id': 'Requirement',
    'item.title': 'Title',
    'item.type': 'Type',
    'method.planned': 'Planned method',
    'method.effective': 'Effective method(s)',
    'test.ref': 'Verifying items',
    'test.idVerdict': 'Item status',
    verification: 'Verification',
    'item.status': 'Requirement verification',
    'gap.noMethod': 'No method',
    'gap.noTest': 'No verifying item',
    activities: 'Verification activities',
    activityPartial: 'Partial evidence',
  },
};
// Belge tablosu (docTableExport.js) başlıkları.
const DOCUMENT_HEADERS = {
  tr: {
    'item.id': 'ID',
    'item.section': 'Bölüm',
    'item.text': 'Metin',
    'parent.id': 'Karşıladığı üst madde(ler)',
    'method.planned': 'Doğrulama yöntemi',
    'test.id': 'Doğrulayan test(ler)',
    'item.status': 'Doğrulama durumu',
  },
  en: {
    'item.id': 'ID',
    'item.section': 'Section',
    'item.text': 'Text',
    'parent.id': 'Satisfied parent item(s)',
    'method.planned': 'Verification method',
    'test.id': 'Verifying test(s)',
    'item.status': 'Verification status',
  },
};

const PRESET_HEADERS = Object.freeze({
  tidm: {
    xlsx: TIDM_HEADERS,
    // Word: karşılayan ID + metin TEK hücrede, başlığı "Karşılayan gereksinimler" (bugünkü 8 sütun).
    docx: {
      tr: { ...TIDM_HEADERS.tr, 'child.idText': 'Karşılayan gereksinimler' },
      en: { ...TIDM_HEADERS.en, 'child.idText': 'Satisfying requirements' },
    },
  },
  gim: { xlsx: GIM_HEADERS, docx: GIM_HEADERS },
  dm: { xlsx: DM_HEADERS, docx: DM_HEADERS },
  document: { xlsx: DOCUMENT_HEADERS, docx: DOCUMENT_HEADERS },
});

// Hazır görünüme özgü hücre dönüşümleri (bugünkü dosyalarla birebir).
const PRESET_TRANSFORMS = Object.freeze({
  // Teknik İster Doğrulama Matrisi: madde metni 400 karakterde kesilir (bugünkü /compliance/export).
  tidm: { 'item.text': (v) => plainText(v ?? '', 400) },
});

// Bugünkü dosyaların sütun genişlikleri (XLSX karakter, DOCX dxa).
const XLSX_WIDTHS = Object.freeze({
  tidm: {
    'item.clauseNo': 12,
    'item.id': 22,
    'item.text': 70,
    'compliance.status': 18,
    'compliance.justification': 40,
    'compliance.remark': 30,
    'compliance.responsible': 20,
    'child.ref': 40,
    'item.document': 14,
    'child.idText': 70,
  },
  gim: {
    'item.clauseNo': 12,
    'item.id': 20,
    'item.text': 50,
    'compliance.status': 16,
    'level:system.document': 12,
    'level:system.section': 9,
    'level:system.id': 20,
    'level:system.title': 30,
    'subsystem.name': 18,
    'level:subsystem.document': 12,
    'level:subsystem.section': 9,
    'level:subsystem.id': 20,
    'level:subsystem.title': 30,
    'test.document': 12,
    'test.id': 20,
    'test.title': 30,
    'method.effective': 16,
    'test.verdict': 16,
    'chain.status': 14,
  },
  dm: {
    'item.document': 12,
    'item.section': 8,
    'item.id': 22,
    'item.title': 36,
    'item.type': 20,
    'method.planned': 16,
    'method.effective': 18,
    'test.ref': 30,
    'test.idVerdict': 22,
    verification: 16,
    'item.status': 16,
    'gap.noMethod': 10,
    'gap.noTest': 12,
    activities: 56,
    activityPartial: 18,
  },
  document: {
    'item.id': 18,
    'item.section': 30,
    'item.text': 80,
    'parent.id': 24,
    'method.planned': 24,
    'test.id': 24,
    'item.status': 18,
  },
});
const DOCX_WIDTHS = Object.freeze({
  tidm: {
    'item.clauseNo': 900,
    'item.id': 1500,
    'item.text': 3900,
    'compliance.status': 1300,
    'compliance.justification': 2400,
    'compliance.remark': 1700,
    'compliance.responsible': 1300,
    'child.idText': 1570,
  },
});

const SHEET_NAMES = Object.freeze({
  tidm: { tr: 'Teknik İster Doğrulama Matrisi', en: 'Tech. Req. Verification Matrix' },
  gim: { tr: 'İzlenebilirlik Matrisi', en: 'Traceability Matrix' },
  dm: { tr: 'Doğrulama Matrisi', en: 'Verification Matrix' },
  methods: { tr: 'Yöntem tablosu', en: 'Method table' },
  document: { tr: 'Doküman tablosu', en: 'Document table' },
});
const FILE_STEMS = Object.freeze({
  tidm: 'Teknik_Ister_Dogrulama_Matrisi',
  gim: 'Izlenebilirlik_Matrisi',
  dm: 'Dogrulama_Matrisi',
  methods: 'Yontem_Tablosu',
  document: 'Dokuman_Tablosu',
});

const L = (lang) => (lang === 'en' ? 'en' : 'tr');

/** Excel sayfa adı: yasak karakterler atılır, en çok 31 karakter. */
export function sheetNameOf(preset, lang, fallback) {
  const name = SHEET_NAMES[preset]?.[L(lang)] || fallback || (L(lang) === 'en' ? 'Link matrix' : 'Bağlantı matrisi');
  return (
    String(name)
      .replace(/[[\]:*?/\\]/g, ' ')
      .trim()
      .slice(0, 31) || 'Matris'
  );
}

/** Dosya adı kökü (hazır görünüm). */
export const fileStemOf = (preset) => FILE_STEMS[preset] || 'Bag_Matrisi';

/** Dışa aktarım başlığı: hazır görünümün bugünkü başlığı, yoksa katalog etiketi. */
export function exportHeaderOf(preset, column, format, lang) {
  const map = PRESET_HEADERS[preset]?.[format]?.[L(lang)];
  return map?.[column.key] || (L(lang) === 'en' ? column.labelEn : column.labelTr);
}

/** Gösterim değeri -> dosya hücresi. */
export function fileCell(preset, column, value, format = 'xlsx') {
  const tf = PRESET_TRANSFORMS[preset]?.[column.key];
  let v = tf ? tf(value) : value;
  if (Array.isArray(v))
    v = v
      .map((x) => (x === null || x === undefined ? '' : String(x)))
      .filter((x) => x !== '')
      .join(column.joinWith ?? '\n');
  if (typeof v === 'boolean') return v ? 'X' : '';
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return format === 'xlsx' && Number.isFinite(v) ? v : String(v);
  return String(v);
}

// Genel genişlik: metin ağırlıklı sütunlar geniş.
const isLongText = (key) =>
  /(^|\.)(text|idText|justification|remark)$/.test(key) || key === 'activities' || key === 'chain.path';
const isMid = (key) => /(^|\.)(title|ref|idVerdict|all\.id|all\.document)$/.test(key) || key.startsWith('link:');

function xlsxWidth(preset, key) {
  const w = XLSX_WIDTHS[preset]?.[key];
  if (w) return w;
  if (isLongText(key)) return 60;
  if (isMid(key)) return 30;
  if (key.startsWith('gap.')) return 12;
  return 18;
}

function docxWidths(preset, columns) {
  const fixed = DOCX_WIDTHS[preset];
  if (fixed && columns.every((c) => fixed[c.key])) {
    const ws = columns.map((c) => fixed[c.key]);
    const sum = ws.reduce((a, b) => a + b, 0);
    // Bugünkü dosyanın tam sütun kümesi: genişlikler aynen; alt küme: oransal genişletme.
    if (sum === DOCX_TOTAL) return ws;
    return scale(ws);
  }
  return scale(columns.map((c) => (isLongText(c.key) ? 3 : isMid(c.key) ? 2 : 1)));
}
function scale(weights) {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const ws = weights.map((w) => Math.max(200, Math.floor((DOCX_TOTAL * w) / sum)));
  const rest = DOCX_TOTAL - ws.reduce((a, b) => a + b, 0);
  if (rest > 0 && ws.length) ws[ws.length - 1] += rest;
  return ws;
}

/**
 * Matris dosyasını yanıta yazar.
 * @param {import('express').Response} res
 * @param {{
 *   format:'xlsx'|'docx', lang?:'tr'|'en', preset?:string|null,
 *   title:string, subtitle?:string,
 *   info?:Array<[string,string|number]>,      // Kapsam sayfası / DOCX bilgi satırları
 *   columns:object[],                           // matrixColumns sütun tanımları (sıralı)
 *   rows:object[], valuesOf:(row)=>any[],       // satır -> sütun sırasında gösterim değerleri
 *   marking:number, fileBase:string,
 *   extraHeaders?:Record<string,string>,
 * }} spec
 */
export async function writeMatrix(res, spec) {
  const format = spec.format === 'docx' ? 'docx' : 'xlsx';
  const lang = L(spec.lang);
  const en = lang === 'en';
  const preset = spec.preset || null;
  const columns = spec.columns;
  const heads = columns.map((c) => exportHeaderOf(preset, c, format, lang));
  const marking = Math.min(5, Math.max(1, Number(spec.marking) || 1));
  const info = [
    ...(spec.info || []),
    [MARKS[lang].marking, markLabel(MARKS[lang], marking)],
    [en ? 'Note' : 'Not', READ_ONLY_NOTE[lang]],
  ];
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Classification-Level', String(marking));
  for (const [k, v] of Object.entries(spec.extraHeaders || {})) res.setHeader(k, v);
  res.setHeader('Content-Type', MATRIX_MIME[format]);
  res.setHeader('Content-Disposition', `attachment; filename="${spec.fileBase}.${format}"`);

  if (format === 'docx') {
    const widths = docxWidths(preset, columns);
    const buf = buildTablesDocx({
      title: spec.title,
      subtitle: spec.subtitle || '',
      info: info.map(([k, v]) => [k, String(v ?? '')]),
      tables: [
        {
          columns: columns.map((c, i) => ({ head: heads[i], width: widths[i] })),
          rows: spec.rows.map((row) => {
            const values = spec.valuesOf(row);
            return columns.map((c, i) => fileCell(preset, c, values[i], 'docx'));
          }),
        },
      ],
      marking: markText(MARKS[lang], marking),
    });
    return res.end(buf);
  }

  const extraSheet = en ? 'Long content' : 'Uzun içerik';
  const title = sheetNameOf(preset, lang, spec.sheetName);
  const scopeSheet = en ? 'Scope' : 'Kapsam';
  const sheet = [scopeSheet, extraSheet].some((k) => k.toLowerCase() === title.toLowerCase())
    ? en
      ? 'Matrix'
      : 'Matris'
    : title;
  // Detect overflow before emitting the workbook header. Keep row indexes, not
  // duplicate copies of all texts in a many-to-many matrix.
  const cellsOf = (row) => {
    const values = spec.valuesOf(row);
    return columns.map((c, i) => fileCell(preset, c, values[i], 'xlsx'));
  };
  const longRows = [];
  let partCount = 0;
  for (const [i, row] of spec.rows.entries()) {
    const first = partCount;
    for (const value of cellsOf(row)) {
      if (typeof value !== 'string' || value.length <= MAX_CELL_CHARS) continue;
      for (const part of matrixParts(value))
        if (part && ++partCount > 1048575)
          throw Object.assign(new Error('Uzun içerik sayfasının satır sınırı aşıldı.'), { status: 413 });
    }
    if (partCount !== first) longRows.push(i);
  }
  const xlsx = new XlsxStreamWriter(res, [sheet, scopeSheet, ...(partCount ? [extraSheet] : [])]);
  await xlsx.start();
  await xlsx.addSheet(
    sheet,
    {
      widths: columns.map((c) => xlsxWidth(preset, c.key)),
      freezeHeader: true,
      freezeFirstColumn: columns.length > 1,
      autoFilter: true,
    },
    async (s) => {
      await s.addRow(heads, XLSX_STYLE.HEADER_BLUE);
      let next = 2;
      for (const row of spec.rows) {
        const cells = cellsOf(row).map((v) => {
          if (typeof v !== 'string' || v.length <= MAX_CELL_CHARS) return v;
          const first = next;
          for (const part of matrixParts(v)) if (part) next++;
          return `${extraSheet}!D${first}:D${next - 1}`;
        });
        await s.addRow(
          cells,
          cells.map((v) =>
            typeof v === 'string' && (v.length > 60 || v.includes('\n')) ? XLSX_STYLE.WRAPPED : XLSX_STYLE.DEFAULT,
          ),
        );
      }
    },
  );
  await xlsx.addSheet(scopeSheet, { widths: [30, 80] }, async (s) => {
    await s.addRow([spec.title, spec.subtitle || ''], XLSX_STYLE.HEADER_BLUE);
    for (const [k, v] of info) await s.addRow([k, typeof v === 'number' ? v : String(v ?? '')]);
  });
  if (partCount)
    await xlsx.addSheet(extraSheet, { widths: [16, 34, 12, 90], freezeHeader: true, autoFilter: true }, async (s) => {
      await s.addRow(
        en ? ['Source row', 'Column', 'Part', 'Text'] : ['Kaynak satır', 'Sütun', 'Parça', 'Metin'],
        XLSX_STYLE.HEADER_BLUE,
      );
      for (const i of longRows) {
        for (const [j, value] of cellsOf(spec.rows[i]).entries()) {
          if (typeof value !== 'string' || value.length <= MAX_CELL_CHARS) continue;
          let part = 0;
          for (const text of matrixParts(value)) await s.addRow([i + 2, heads[j], ++part, text], XLSX_STYLE.WRAPPED);
        }
      }
    });
  await xlsx.finish();
}

function* matrixParts(value) {
  for (let start = 0; start < value.length;) {
    let end = Math.min(value.length, start + MAX_CELL_CHARS);
    if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
    yield value.slice(start, end);
    start = end;
  }
}
