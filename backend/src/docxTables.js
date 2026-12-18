// ============================================================================
//  docxTables.js — Faz 1: tablo agirlikli raporlar (uyum matrisi) icin kucuk
//  WordprocessingML yazicisi. docExport.js ile ayni yaklasim (elle yazilmis
//  XML, dis kitaplik yok, kapali ag uyumlu); yatay A4, baslik satiri her sayfada.
// ============================================================================
import { createZip } from './zipUtil.js';
import { xmlEscape } from './xlsxStream.js';

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
const t = (s) => `<w:t xml:space="preserve">${xmlEscape(String(s ?? '').replace(BAD, ''))}</w:t>`;
const run = (s, rPr = '') =>
  String(s ?? '')
    .split('\n')
    .map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${t(line)}</w:r>`)
    .join('');
const para = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;

function cell(width, value, { head = false, shade } = {}) {
  const fill = head ? 'D9E2F3' : shade;
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>` +
    para(run(value, `${head ? '<w:b/>' : ''}<w:sz w:val="18"/>`), '<w:spacing w:before="20" w:after="20"/>') +
    '</w:tc>'
  );
}

function tableXml(columns, rows) {
  const widths = columns.map((c) => c.width);
  const total = widths.reduce((a, b) => a + b, 0);
  let xml =
    `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${total}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/>' +
    '<w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/>' +
    '<w:insideH w:val="single" w:sz="4" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:color="999999"/></w:tblBorders></w:tblPr>' +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  xml += `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${columns.map((c, i) => cell(widths[i], c.head, { head: true })).join('')}</w:tr>`;
  for (const r of rows)
    xml += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((v, i) => cell(widths[i], v)).join('')}</w:tr>`;
  return `${xml}</w:tbl>`;
}

/**
 * @param {{ title:string, subtitle?:string, info?:Array<[string,string]>, columns:Array<{head:string,width:number}>,
 *           rows:Array<Array<string>>, marking?:string, author?:string }} spec
 * @returns {Buffer} .docx
 */
export function buildTableDocx(spec) {
  return buildTablesDocx({ ...spec, tables: [{ columns: spec.columns, rows: spec.rows }] });
}

/**
 * Faz 3: birden cok baslikli tablo (degisiklik talebi formu, etki raporu).
 * @param {{ title:string, subtitle?:string, info?:Array<[string,string]>, marking?:string,
 *           tables: Array<{ heading?:string, note?:string, columns:Array<{head:string,width:number}>, rows:Array<Array<string>> }> }} spec
 * @returns {Buffer} .docx
 */
export function buildTablesDocx(spec) {
  let body = para(run(spec.title, '<w:b/><w:sz w:val="32"/>'));
  if (spec.subtitle) body += para(run(spec.subtitle, '<w:sz w:val="22"/>'));
  for (const [k, v] of spec.info || [])
    body += para(run(`${k}: `, '<w:b/><w:sz w:val="18"/>') + run(v, '<w:sz w:val="18"/>'));
  for (const tb of spec.tables || []) {
    if (tb.heading)
      body += para(run(tb.heading, '<w:b/><w:sz w:val="24"/>'), '<w:spacing w:before="240" w:after="80"/>');
    if (tb.note) body += para(run(tb.note, '<w:i/><w:sz w:val="18"/>'));
    if (tb.rows?.length || !tb.emptyText) body += tableXml(tb.columns, tb.rows || []);
    else body += para(run(tb.emptyText, '<w:i/><w:sz w:val="18"/>'));
  }
  const footer = spec.marking ? para(run(spec.marking, '<w:b/><w:sz w:val="16"/>'), '<w:jc w:val="center"/>') : '';
  const doc =
    `${XML}<w:document ${W_NS}><w:body>${body}` +
    '<w:sectPr>' +
    (spec.marking ? '<w:footerReference w:type="default" r:id="rIdFooter1"/>' : '') +
    '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>' +
    '</w:body></w:document>';
  const files = [
    {
      name: '[Content_Types].xml',
      data:
        `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        (spec.marking
          ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
          : '') +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      data:
        `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/_rels/document.xml.rels',
      data:
        `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        (spec.marking
          ? '<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
          : '') +
        '</Relationships>',
    },
    { name: 'word/document.xml', data: doc },
  ];
  if (spec.marking) files.push({ name: 'word/footer1.xml', data: `${XML}<w:ftr ${W_NS}>${footer}</w:ftr>` });
  return createZip(files);
}
