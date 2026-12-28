// ============================================================================
//  templateExport.js — 7a (IP-7.2): sablonlu Word ciktisi, cikti profili,
//  yerlesik varsayilan sablon ve baslangic sablonu; Word gidis-donus
//  (IP-7.8) disa aktariminin kimlik isaretleri.
//
//  docExport.js belge kabi modunda (documentId; canli ya da belge baseline'i)
//  Word ciktisini buraya devreder (template=none disinda). Govde, docExport'un
//  ayni ureteclerinden (docxRequirement / docxDescription / docxTable) uretilir
//  ve sablonun stil kimliklerine eslenir (remap); boylece sablonsuz tipte
//  (yerlesik varsayilan sablon) cikti eski yaziciyla ayni govdeyi verir.
//
//  Cikti profili (DocumentType.exportProfile; normalizeProfile):
//    layout        detailed | paragraph | table   (gereksinim blogu yerlesimi)
//    idPlacement   label | prefix | suffix        (paragraph yerlesiminde kod)
//    columns       ['code','title','text','method', 'attr:<anahtar>', ...]
//    include       tests, links, attributes, history, discussions, reviewStatus
//    lang          tr | en
//    classificationBanners { '1'..'5': metin }, bannerPosition header|footer|both|none
//    watermark     auto (onaysiz ve baseline disi -> TASLAK) | always | never; watermarkText
//    headingNumbers auto (sablon basligi numaraliysa metne yazilmaz) | text | none
//    tocDepth      1..9 ; logoFileId (yerlesik sablon kapagi icin kutuphane gorseli)
//  Her alan disa aktarimda sorgu parametresiyle ezilebilir (profile=0: profili yok say).
// ============================================================================
import { plannedMethodsLabel } from './chainCommon.js';
import { isTdk, readTdk, tdkOf, tdkBlocks, tdkFields, tdkRevisions } from './tdkWord.js';
import { prepareForms, frontForms } from './tdkForms.js';
import { purposeBody } from './tdkPurpose.js';
import { tdkHistory } from './tdkHistory.js';
import { collectTdkData, readablePreconditions, wantsData } from './tdkData.js';
import { readWordCover } from './wordCover.js';
import { generalWordFields, generalWordPlan, visibleGeneralCover } from './generalWord.js';
import { documentTraceMatrix, traceHeadingId, traceMatrixTitle } from './documentTraceMatrix.js';
import { createSgdWordIndexes, createWordIndexes, wordHeadingPrefix } from './wordIndexes.js';
import { createZip, ZipStreamWriter } from './zipUtil.js';
import { createPrismaClient } from './db.js';
import { xmlEscape } from './xlsxStream.js';
import { LOCAL_ZONE, localDay } from './localTime.js';
import { parseRichText, plainTextOf } from './richText.js';
import { readPackage, planFormat, renderTemplate, PLACEHOLDERS, validatedTemplate } from './docxTemplate.js';
import { isAppendixHeading } from './appendixExport.js';
import { orderedLists } from './orderedLists.js';
import { docxRaster } from './docxSafePackage.js';
import { currentClearance, withAccessScope } from './access.js';
import { lossParagraph, recordLoss, wordMedia } from './wordExportQuality.js';
import {
  STYLES_XML,
  L,
  NUMBERING_XML,
  SETTINGS_XML,
  CONTENT_W,
  LABEL_SHADE,
  XML_DECL,
  markText,
  markLabel,
  forEachBlock,
  docxTable,
  docxTableParts,
  takeAppendices,
  docxDescription,
  docxTestDetails,
  docxRequirement,
  docxSimpleRequirement,
  summaryColumns,
  traceAtHeading,
  printedLinks,
  signatureTableRows,
  attrDisplay,
} from './docExport.js';
import { signatureRolesOf } from './docBaselines.js';
import { exportRichWordField, RICH_ROUNDTRIP_VERSION } from './roundTripRich.js';
import { roundTripBookmark } from './docxRichFields.js';
import { featuresOf } from './docTypeFeatures.js';

const prisma = createPrismaClient();
const esc = xmlEscape;
const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, code });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
//  Cikti profili
// ---------------------------------------------------------------------------
export const PROFILE_LAYOUTS = ['detailed', 'paragraph', 'table'];
export const ID_PLACEMENTS = ['label', 'prefix', 'suffix'];
export const PROFILE_INCLUDE = ['tests', 'links', 'attributes', 'history', 'discussions', 'reviewStatus'];
export const BANNER_POSITIONS = ['header', 'footer', 'both', 'none'];
export const WATERMARK_MODES = ['auto', 'always', 'never'];
export const HEADING_NUMBERS = ['auto', 'text', 'none'];
export const WORD_SECTIONS = ['signatures', 'revisionHistory', 'toc', 'abbreviations', 'glossary', 'matrix'];
export const BASE_COLUMNS = [
  'code',
  'title',
  'text',
  'type',
  'status',
  'approval',
  'clearance',
  'version',
  'method',
  'partNo',
  'field',
  'tests',
  'up',
  'down',
];
export const DEFAULT_PROFILE = Object.freeze({
  layout: 'detailed',
  idPlacement: 'label',
  columns: ['code', 'title', 'text', 'method'],
  include: ['tests', 'links'],
  lang: 'tr',
  classificationBanners: {},
  bannerPosition: 'both',
  watermark: 'never',
  watermarkText: '',
  headingNumbers: 'auto',
  tocDepth: 3,
  logoFileId: null,
  pageSize: 'A4',
  orientation: 'portrait',
  marginMm: null,
  sections: ['signatures', 'toc', 'matrix'],
});

const oneOf = (v, list, label) => {
  if (!list.includes(v)) throw bad(`${label} ${list.join(' | ')} olmalı.`, 400, 'INVALID_PROFILE');
  return v;
};
function columnList(v) {
  const arr = Array.isArray(v) ? v : String(v).split(',');
  const out = arr.map((x) => String(x).trim()).filter(Boolean);
  if (!out.length || out.length > 20) throw bad('columns 1-20 sütun olmalı.', 400, 'INVALID_PROFILE');
  for (const c of out)
    if (!BASE_COLUMNS.includes(c) && !/^attr:(?!gitsis_|reqif|__proto__|constructor)[a-z0-9_]{1,64}$/i.test(c))
      throw bad(`Bilinmeyen sütun: ${c.slice(0, 40)}`, 400, 'INVALID_PROFILE');
  return [...new Set(out)];
}

/** Profil girdisini dogrular; yalniz bilinen alanlar, varsayilanlar uzerine. */
export function normalizeProfile(input = {}, { partial = false } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    throw bad('Profil bir nesne olmalı.', 400, 'INVALID_PROFILE');
  const out = partial ? {} : { ...DEFAULT_PROFILE, classificationBanners: {} };
  const has = (k) => input[k] !== undefined;
  if (has('layout')) out.layout = oneOf(input.layout, PROFILE_LAYOUTS, 'layout');
  if (has('idPlacement')) out.idPlacement = oneOf(input.idPlacement, ID_PLACEMENTS, 'idPlacement');
  if (has('columns')) out.columns = columnList(input.columns);
  if (has('include')) {
    const arr = Array.isArray(input.include) ? input.include : String(input.include).split(',');
    const list = arr.map((x) => String(x).trim()).filter(Boolean);
    for (const k of list) oneOf(k, PROFILE_INCLUDE, 'include');
    out.include = [...new Set(list)];
  }
  if (has('lang')) out.lang = oneOf(input.lang, ['tr', 'en'], 'lang');
  if (has('pageSize')) out.pageSize = oneOf(input.pageSize, ['A4', 'A3'], 'pageSize');
  if (has('sections')) {
    const list = Array.isArray(input.sections) ? input.sections : String(input.sections).split(',');
    const sections = list.map((s) => String(s).trim()).filter(Boolean);
    for (const section of sections) oneOf(section, WORD_SECTIONS, 'sections');
    out.sections = [...new Set(sections)];
  }
  if (has('orientation')) out.orientation = oneOf(input.orientation, ['portrait', 'landscape'], 'orientation');
  if (has('marginMm')) {
    const mm = input.marginMm == null ? null : Number(input.marginMm);
    if (mm !== null && (!Number.isInteger(mm) || mm < 12 || mm > 50))
      throw bad('Kenar boşluğu 12–50 mm arasında olmalı.', 400, 'INVALID_PROFILE');
    out.marginMm = mm;
  }
  if (has('classificationBanners')) {
    const b = input.classificationBanners;
    if (!b || typeof b !== 'object' || Array.isArray(b))
      throw bad('classificationBanners nesne olmalı.', 400, 'INVALID_PROFILE');
    out.classificationBanners = {};
    for (const [k, v] of Object.entries(b)) {
      if (!/^[1-5]$/.test(k)) throw bad('classificationBanners anahtarları 1-5 olmalı.', 400, 'INVALID_PROFILE');
      if (typeof v !== 'string' || v.length > 120)
        throw bad('Bant metni en fazla 120 karakter.', 400, 'INVALID_PROFILE');
      if (v.trim()) out.classificationBanners[k] = v.trim();
    }
  }
  if (has('bannerPosition')) out.bannerPosition = oneOf(input.bannerPosition, BANNER_POSITIONS, 'bannerPosition');
  if (has('watermark')) out.watermark = oneOf(input.watermark, WATERMARK_MODES, 'watermark');
  if (has('watermarkText')) {
    if (typeof input.watermarkText !== 'string' || input.watermarkText.length > 40)
      throw bad('watermarkText en fazla 40 karakter.', 400, 'INVALID_PROFILE');
    out.watermarkText = input.watermarkText.trim();
  }
  if (has('headingNumbers')) out.headingNumbers = oneOf(input.headingNumbers, HEADING_NUMBERS, 'headingNumbers');
  if (has('tocDepth')) {
    const n = Number(input.tocDepth);
    if (!Number.isInteger(n) || n < 1 || n > 9) throw bad('tocDepth 1-9 olmalı.', 400, 'INVALID_PROFILE');
    out.tocDepth = n;
  }
  if (has('logoFileId')) {
    if (input.logoFileId !== null && !UUID_RE.test(String(input.logoFileId)))
      throw bad('logoFileId geçerli bir kimlik olmalı.', 400, 'INVALID_PROFILE');
    out.logoFileId = input.logoFileId;
  }
  return out;
}

const formatOptions = [
  'layout',
  'idPlacement',
  'columns',
  'watermark',
  'headingNumbers',
  'tocDepth',
  'watermarkText',
  'pageSize',
  'orientation',
  'marginMm',
];

export { wordHeadingPrefix };

/** Kayitli profil + sorgu ezmeleri -> etkin secenekler. */
export function effectiveOptions(stored, query = {}) {
  const base = String(query.profile ?? '1') === '0' ? { ...DEFAULT_PROFILE } : normalizeProfile(stored || {});
  const over = {};
  for (const k of [...formatOptions, 'lang']) if (query[k] !== undefined && query[k] !== '') over[k] = query[k];
  if (query.banner !== undefined && query.banner !== '') over.bannerPosition = query.banner;
  if (query.include !== undefined) over.include = query.include;
  if (query.sections !== undefined) over.sections = query.sections;
  return { ...base, ...normalizeProfile(over, { partial: true }) };
}

// ---------------------------------------------------------------------------
//  Yerlesik varsayilan sablon ve baslangic sablonu (kodla uretilir)
// ---------------------------------------------------------------------------
const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const p = (text, style, extra = '') =>
  `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : ''}${
    text ? `<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r>` : ''
  }</w:p>`;
const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

const TPL_TEXT = {
  tr: {
    signatures: 'İmzalar',
    history: 'Değişiklik Geçmişi',
    summary: 'İzlenebilirlik Özeti',
    vm: 'Doğrulama Matrisi',
    planVm: 'Gereksinim Başına Doğrulama Yöntemi',
    page: 'Sayfa',
    of: '/',
    refTitle: 'YER TUTUCU BAŞVURUSU — şablonu yüklemeden önce bu sayfayı silin',
    refHint:
      'Yer tutucular çift süslü parantez içinde yazılır. Satır içi yer tutucular metnin ortasında, blok yer tutucular kendi paragraflarında tek başına durur. Bu sayfadaki adlar parantezsiz yazılmıştır ve doldurulmaz.',
    coverInfo: 'Belge bilgisi',
  },
  en: {
    signatures: 'Signatures',
    history: 'Revision History',
    summary: 'Traceability Summary',
    vm: 'Verification Matrix',
    planVm: 'Verification Method per Requirement',
    page: 'Page',
    of: 'of',
    refTitle: 'PLACEHOLDER REFERENCE — delete this page before uploading the template',
    refHint:
      'Placeholders are written in double curly braces. Inline placeholders sit inside text; block placeholders stand alone in their own paragraph. The names on this page are written without braces and are not filled.',
    coverInfo: 'Document information',
  },
};

function logoParagraph(logo) {
  if (!logo) return '';
  const cx = Math.round(logo.cx * 9525);
  const cy = Math.round(logo.cy * 9525);
  return (
    '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Logo"/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
    '<pic:nvPicPr><pic:cNvPr id="1" name="logo"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  );
}

/**
 * Notr varsayilan sablon (.docx). starter=true: tum yer tutucular + basvuru sayfasi
 * (kurumlarin kendi bicimlerine uyarlamasi icin indirilir).
 */
export function buildDefaultTemplate({
  lang = 'tr',
  starter = false,
  tocBreak = true,
  logo = null,
  verificationMatrix = false,
  matrixHeading,
  pageSize = 'A4',
  orientation = 'portrait',
  marginMm = null,
  sections = DEFAULT_PROFILE.sections,
} = {}) {
  const x = TPL_TEXT[lang] || TPL_TEXT.tr;
  let body = '';
  if (starter) {
    body += p(x.refTitle, 'Heading1');
    body += p(x.refHint, 'Body');
    const rows = Object.entries(PLACEHOLDERS).map(([name, d]) => [
      { v: name, bold: true },
      d.alias,
      d.kind === 'block' ? (lang === 'en' ? 'block' : 'blok') : lang === 'en' ? 'inline' : 'satır içi',
      lang === 'en' ? d.alias.replace(/[._]/g, ' ') : d.tr,
    ]);
    const head = lang === 'en' ? ['Name', 'English', 'Type', 'Description'] : ['Ad', 'English', 'Tür', 'Açıklama'];
    body += docxTable([2200, 1800, 1100, 4538], [head, ...rows], { headerRow: true });
    body += pageBreak;
  }
  body += logoParagraph(logo);
  body += p('{{proje.ad}}', 'Title');
  body += p('{{belge.kod}} — {{belge.baslik}}', 'Subtitle');
  if (starter) {
    body += p(
      `${lang === 'en' ? 'Version' : 'Sürüm'}: {{belge.surum}}   ·   {{belge.durum}}   ·   {{tarih}}`,
      null,
      '<w:jc w:val="center"/>',
    );
    body += p(`${lang === 'en' ? 'Classification' : 'Gizlilik'}: {{gizlilik}}`, null, '<w:jc w:val="center"/>');
  }
  body += p('{{belge_bilgisi}}');
  if (starter || sections.includes('signatures')) {
    body += p(x.signatures, 'TOCHeading');
    body += p('{{imzalar}}');
  }
  if (starter || sections.includes('revisionHistory')) {
    body += p(x.history, 'TOCHeading');
    body += p('{{degisiklik_gecmisi}}');
  }
  if (starter || sections.includes('toc')) body += (tocBreak ? pageBreak : '') + p('{{icindekiler}}');
  if (sections.includes('abbreviations'))
    body += p(lang === 'en' ? 'Abbreviations' : 'Kısaltmalar', 'TOCHeading') + p('{{kisaltmalar}}');
  if (sections.includes('glossary')) body += p(lang === 'en' ? 'Glossary' : 'Tanımlar', 'TOCHeading') + p('{{sozluk}}');
  body += pageBreak;
  body += p('{{icerik}}');
  // V4 (karar 8): ana test planinda izlenebilirlik ozeti yerine gereksinim basina yontem tablosu.
  if ((!verificationMatrix && sections.includes('matrix') && matrixHeading !== null) || starter) {
    body += p(starter ? traceMatrixTitle(lang) : (matrixHeading ?? x.summary), 'Heading1');
    body += p('{{izlenebilirlik}}');
  }
  if (starter || (verificationMatrix && sections.includes('matrix'))) {
    body += p(verificationMatrix && !starter ? x.planVm : x.vm, 'Heading1');
    body += p('{{dogrulama_matrisi}}');
  }
  const [short, long] = pageSize === 'A3' ? [16838, 23811] : [11906, 16838];
  const landscape = orientation === 'landscape';
  const mm = marginMm == null ? null : Math.round((marginMm * 1440) / 25.4);
  const vertical = mm ?? 1418;
  const horizontal = mm ?? 1134;
  body +=
    '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader1"/><w:footerReference w:type="default" r:id="rIdFooter1"/>' +
    `<w:pgSz w:w="${landscape ? long : short}" w:h="${landscape ? short : long}" w:orient="${landscape ? 'landscape' : 'portrait'}"/>` +
    `<w:pgMar w:top="${vertical}" w:right="${horizontal}" w:bottom="${vertical}" w:left="${horizontal}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const header = `${XML_DECL}<w:hdr ${W_NS}>${p('{{belge.numara}}  {{gizlilik.bant}}', 'Header')}</w:hdr>`;
  const footer =
    `${XML_DECL}<w:ftr ${W_NS}>` +
    `<w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve">{{gizlilik.bant}}</w:t></w:r></w:p>` +
    p(`${x.page} {{sayfa}} ${x.of} {{sayfa.toplam}}`, 'Footer') +
    '</w:ftr>';
  const files = [
    {
      name: '[Content_Types].xml',
      data:
        `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
        '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' +
        '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      data:
        `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
        '</Relationships>',
    },
    { name: 'word/document.xml', data: `${XML_DECL}<w:document ${W_NS}><w:body>${body}</w:body></w:document>` },
    {
      name: 'word/_rels/document.xml.rels',
      data:
        `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/>` +
        `<Relationship Id="rIdNumbering" Type="${R}/numbering" Target="numbering.xml"/>` +
        `<Relationship Id="rIdSettings" Type="${R}/settings" Target="settings.xml"/>` +
        `<Relationship Id="rIdHeader1" Type="${R}/header" Target="header1.xml"/>` +
        `<Relationship Id="rIdFooter1" Type="${R}/footer" Target="footer1.xml"/>` +
        (logo
          ? `<Relationship Id="rIdLogo" Type="${R}/image" Target="media/logo.${logo.ext === 'jpeg' ? 'jpg' : 'png'}"/>`
          : '') +
        '</Relationships>',
    },
    { name: 'word/styles.xml', data: STYLES_XML },
    { name: 'word/numbering.xml', data: NUMBERING_XML },
    { name: 'word/settings.xml', data: SETTINGS_XML },
    { name: 'word/header1.xml', data: header },
    { name: 'word/footer1.xml', data: footer },
    {
      name: 'docProps/core.xml',
      data: `${XML_DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>GITSIS</dc:title></cp:coreProperties>`,
    },
    {
      name: 'docProps/app.xml',
      data: `${XML_DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>GITSIS</Application></Properties>`,
    },
  ];
  if (logo) files.push({ name: `word/media/logo.${logo.ext === 'jpeg' ? 'jpg' : 'png'}`, data: logo.data });
  return createZip(files);
}

// ---------------------------------------------------------------------------
//  Eski ureteclerin ciktisini sablonun kimliklerine esleme
// ---------------------------------------------------------------------------
export function remap(xml, fmt) {
  const st = fmt.st;
  // Resolve each source ID once. A template may itself call a heading "Body".
  const styles = {
    Body: st.body,
    Label: st.label,
    Cell: st.cell,
    Spacer: st.spacer,
    TOCHeading: st.tocHeading,
    Caption: st.caption,
    TDKBody: st.tdkBody || st.body,
    TDKCell: st.tdkCell || st.cell,
  };
  let out = xml
    .replace(/<w:pStyle w:val="(?:(Heading|TOC)([1-9])|(\w+))"\/>/g, (m, kind, n, role) => {
      const levels = kind === 'Heading' ? st.heading : st.toc;
      const id = kind ? levels[n] : Object.hasOwn(styles, role) && styles[role];
      return id ? `<w:pStyle w:val="${id}"/>` : m;
    })
    .replace(/<w:tblStyle w:val="TableGrid"\/>/g, `<w:tblStyle w:val="${st.table}"/>`)
    .replace(/<w:numId w:val="2"\/>/g, `<w:numId w:val="${fmt.bulletNumId}"/>`)
    .replace(/(<w:bookmark(?:Start|End) w:id=")(\d+)"/g, (m, a, n) => `${a}${Number(n) + fmt.bookmarkBase}"`)
    .replace(/(w:name|w:anchor)="_Toc(\d+)"/g, '$1="_TocG$2"')
    .replace(/(<wp:docPr id="|<pic:cNvPr id=")(\d+)"/g, (m, a, n) => `${a}${Number(n) + fmt.docPrBase}"`)
    .replace(/r:embed="rIdImg/g, () => 'r:embed="' + fmt.imagePrefix);
  if (fmt.contentWidth && fmt.contentWidth !== CONTENT_W)
    out = out.replace(
      /(<w:(?:tblW|gridCol|tcW) w:w=")(\d+)"/g,
      (m, a, n) => `${a}${Math.max(1, Math.floor((Number(n) * fmt.contentWidth) / CONTENT_W))}"`,
    );
  return out;
}

// ---------------------------------------------------------------------------
//  Gereksinim blogu yerlesimleri
// ---------------------------------------------------------------------------
const COL_LABEL = {
  tr: {
    code: 'Kod',
    title: 'Başlık',
    text: 'Gereksinim',
    type: 'Tür',
    status: 'Durum',
    approval: 'Onay',
    clearance: 'Gizlilik',
    version: 'Sürüm',
    method: 'Doğrulama Yöntemi',
    preconditions: 'Ön Koşullar',
    addressed: 'Adreslenen Gereksinimler',
    procedure: 'Test Prosedürü',
    stepNo: 'Adım',
    stepAction: 'Test Adımı',
    stepExpected: 'Beklenen Sonuç',
    partNo: 'Parça No',
    field: 'Alan',
    tests: 'Doğrulayan Testler',
    up: 'Üst',
    down: 'Alt',
  },
  en: {
    code: 'Code',
    title: 'Title',
    text: 'Requirement',
    type: 'Type',
    status: 'Status',
    approval: 'Approval',
    clearance: 'Classification',
    version: 'Version',
    method: 'Verification Method',
    preconditions: 'Prerequisite Conditions',
    addressed: 'Requirements Addressed',
    procedure: 'Test Procedure',
    stepNo: 'Step',
    stepAction: 'Test Step',
    stepExpected: 'Expected Result',
    partNo: 'Part No',
    field: 'Field',
    tests: 'Verifying Tests',
    up: 'Upstream',
    down: 'Downstream',
  },
};
const COL_WEIGHT = { code: 1300, title: 2000, text: 4200, tests: 1800, up: 1300, down: 1300 };

function columnValue(col, block, ctx) {
  const { t, lang } = ctx;
  const row = block.row || {};
  switch (col) {
    case 'code':
      return block.code;
    case 'title':
      return block.title;
    case 'type':
      return block.typeLabel ?? row.type ?? '';
    case 'status':
      return block.stateLabel ?? '';
    case 'approval':
      return block.approvalLabel ?? '';
    case 'clearance':
      return markLabel(t, row.clearanceLevel || 1);
    case 'version':
      return row.version != null ? `v${row.version}` : '';
    case 'method':
      return plannedMethodsLabel(row.plannedVerificationMethod, lang);
    case 'partNo':
      return row.partNo || '';
    case 'field':
      return row.field || '';
    case 'tests':
      return block.tests.map((x) => `${x.code} (${x.verification || '-'})`).join(', ');
    case 'up':
      return block.links
        .filter((l) => l.dir === 'up')
        .map((l) => l.code)
        .join(', ');
    case 'down':
      return block.links
        .filter((l) => l.dir === 'down')
        .map((l) => l.code)
        .join(', ');
    default: {
      const key = col.slice(5);
      const def = ctx.attrDefs.find((d) => d.key === key);
      return attrDisplay(def, Object.hasOwn(row.attributes || {}, key) ? row.attributes[key] : null, t);
    }
  }
}
const columnLabel = (col, ctx) =>
  COL_LABEL[ctx.lang][col] || ctx.attrDefs.find((d) => `attr:${d.key}` === col)?.label || col.slice(5);

const wr = (text, rPr = '') =>
  `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const para = (inner, style, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${inner}</w:p>`;

function extrasXml(block, ctx) {
  const x = block.extra;
  if (!x) return '';
  let out = '';
  const lang = ctx.lang;
  if (x.review)
    out += para(
      wr(`${lang === 'en' ? 'Review' : 'Gözden geçirme'}: `, '<w:b/>') + wr(`${x.review.code} — ${x.review.status}`),
      'Label',
    );
  if (x.threads?.length) {
    out += para(
      wr(lang === 'en' ? `Open discussions (${x.threadCount})` : `Açık tartışmalar (${x.threadCount})`, '<w:b/>'),
      'Label',
    );
    for (const th of x.threads) out += para(wr(`${th.author}: `, '<w:i/>') + wr(th.text), 'Body');
  }
  return out;
}

/** Sutun genislikleri (icerik genisligine olcekli). */
function widthsFor(cols, total) {
  const w = cols.map((c) => COL_WEIGHT[c] || 1300);
  const sum = w.reduce((a, b) => a + b, 0);
  let used = 0;
  return w.map((x, i) => {
    const v = i === w.length - 1 ? total - used : Math.floor((x * total) / sum);
    used += v;
    return v;
  });
}

// ---------------------------------------------------------------------------
//  Gidis-donus (IP-7.8) icerik denetimleri (content control)
// ---------------------------------------------------------------------------
export const RT_PREFIX = 'gitsis';
function sdtPr(ctx, tag, alias, lock = 'sdtLocked') {
  ctx.sdtSeq += 1;
  return `<w:sdtPr><w:alias w:val="${esc(alias.slice(0, 60))}"/><w:tag w:val="${esc(tag)}"/><w:id w:val="${ctx.fmt.sdtIdBase + ctx.sdtSeq}"/><w:lock w:val="${lock}"/></w:sdtPr>`;
}
function runSdt(ctx, tag, alias, inner, lock, block = false) {
  const properties = sdtPr(ctx, tag, alias, lock);
  // Writer 7.4 drops w:tag and flattens block controls into the first paragraph.
  // A point bookmark inside the control survives. Never mark a partial rich field.
  if (!tag.startsWith('gitsis:rich:')) {
    ctx.rtTags.push(tag);
    const id = 500_000_000 + ctx.sdtSeq;
    const name = roundTripBookmark(ctx.projectId, ctx.roundTrip.exportId, tag);
    const point = `<w:bookmarkStart w:id="${id}" w:name="${name}"/><w:bookmarkEnd w:id="${id}"/>`;
    if (!block) inner = point + inner;
    else if (inner.startsWith('<w:p>') && !inner.includes('<w:p>', 1) && !/<w:(?:sdt|tbl)\b/.test(inner))
      inner = inner.replace('</w:pPr>', `</w:pPr>${point}`);
  }
  return `<w:sdt>${properties}<w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
}
const blockSdt = (ctx, tag, alias, inner, lock) => runSdt(ctx, tag, alias, inner, lock, true);
// Asama 6: tablolar dahil (hucreler " | "); tablosuz icerikte onceki cikti ile ayni.
export const plainOfRich = (desc) => plainTextOf(desc);

// ---------------------------------------------------------------------------
//  Govde ureteci
// ---------------------------------------------------------------------------
function makeEmitter(ctx, write) {
  const { fmt, t, opts } = ctx;
  const rt = Boolean(ctx.roundTrip);
  const layout = rt ? 'paragraph' : opts.layout;
  const table = { open: false, cols: null, widths: null };
  const W = (xml) => write(remap(xml, fmt));
  const richField = (description, sourceHtml) =>
    exportRichWordField({
      description,
      sourceHtml,
      media: ctx.media,
      render: () => docxDescription(description, ctx.media, t),
      wrap: (token, xml) => runSdt(ctx, `${RT_PREFIX}:rich:${token}`, 'GITSIS', xml, 'sdtContentLocked'),
    });
  const closeTable = async () => {
    if (!table.open) return;
    table.open = false;
    await W(`</w:tbl>${para('', 'Spacer')}`);
  };
  let seq = 0;
  return {
    async emit(block) {
      seq += 1;
      const tocId = ctx.tocIdOf.get(block.key ?? block.number) ?? 100000 + seq;
      if (block.kind && table.open) await closeTable();
      if (block.kind === 'heading') {
        const level = Math.min(block.depth + 1, 9);
        const numbered = fmt.numberedLevels[level];
        const prefix = wordHeadingPrefix(block.number, block.title);
        const suppress =
          numbered && (opts.headingNumbers !== 'auto' || (block.number && !prefix))
            ? '<w:numPr><w:numId w:val="0"/></w:numPr>'
            : '';
        const inline = opts.headingNumbers === 'text' || (!numbered && opts.headingNumbers === 'auto');
        const numText = inline ? prefix : '';
        let inner;
        if (rt) {
          ctx.rtItems.push({
            kind: 'heading',
            entityType: 'documentNode',
            entityId: block.nodeId,
            field: 'heading',
            text: block.title,
            version: block.nodeVersion ?? null,
          });
          inner =
            (numText ? wr(numText) : '') +
            runSdt(ctx, `${RT_PREFIX}:heading:${block.nodeId}:0`, block.title || 'heading', wr(block.title || ''));
        } else inner = wr(numText + block.title);
        return W(
          `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/>${suppress}</w:pPr><w:bookmarkStart w:id="${tocId}" w:name="_Toc${tocId}"/>${inner}<w:bookmarkEnd w:id="${tocId}"/></w:p>` +
            (isAppendixHeading(block.title) ? takeAppendices(ctx) : ''),
        );
      }
      if (block.kind === 'text') {
        if (!rt) {
          const clause = block.clauseNo ? para(wr(block.clauseNo, '<w:b/>'), 'Label') : '';
          return W(clause + docxDescription(block.description, ctx.media, t, { wordBody: true }));
        }
        const { xml, rich } = richField(block.description, block.bodyHtml);
        ctx.rtItems.push({
          kind: 'body',
          entityType: 'documentNode',
          entityId: block.nodeId,
          field: 'body',
          version: block.nodeVersion ?? null,
          text: plainOfRich(block.description),
          rich,
        });
        return W(blockSdt(ctx, `${RT_PREFIX}:body:${block.nodeId}:0`, t.description, xml || para('', 'Body')));
      }
      if (block.kind === 'testItem') {
        const label = `${block.code}${block.title ? ` — ${block.title}` : ''}`;
        const head = rt
          ? para(
              runSdt(
                ctx,
                `${RT_PREFIX}:test:${block.testCaseId}:0`,
                block.code,
                wr(label, '<w:b/>'),
                'sdtContentLocked',
              ),
              'Label',
            )
          : para(wr(label, '<w:b/>'), 'Label');
        return W(
          head +
            docxTable(
              [2400, 2400, 2400, 2438],
              [
                [t.method, t.verification, t.approval, ''],
                [block.method, block.verification, block.approval, ''],
              ],
              { headerRow: true },
            ) +
            docxTestDetails(block, ctx.media, t),
        );
      }
      // Gereksinim
      if (layout === 'detailed' && ctx.simple)
        return W(docxSimpleRequirement(block, ctx.media, t, ctx.lang) + extrasXml(block, ctx));
      if (layout === 'detailed')
        return W(docxRequirement(block, ctx.media, t, tocId, { asItem: true }) + extrasXml(block, ctx));
      if (!rt) {
        const attrCount = opts.columns.filter((key) => key.startsWith('attr:') && columnValue(key, block, ctx)).length;
        if (
          block.history.length ||
          block.attributes.length > attrCount ||
          (layout === 'table' && (block.extra?.review || block.extra?.threads?.length))
        )
          recordLoss(ctx, 'layout');
      }
      if (layout === 'table') {
        const cols = opts.columns;
        if (!table.open) {
          table.open = true;
          table.cols = cols;
          table.widths = widthsFor(cols, CONTENT_W);
          await W(
            `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${CONTENT_W}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>` +
              `<w:tblGrid>${table.widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
              `<w:tr><w:trPr><w:tblHeader/></w:trPr>${cols
                .map(
                  (c, i) =>
                    `<w:tc><w:tcPr><w:tcW w:w="${table.widths[i]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/></w:tcPr>${para(wr(columnLabel(c, ctx), '<w:b/>'), 'Cell')}</w:tc>`,
                )
                .join('')}</w:tr>`,
          );
        }
        const cells = table.cols.map((c, i) => {
          let inner;
          if (c === 'text') {
            inner = docxDescription(block.description, ctx.media, t, {
              style: 'Cell',
              width: Math.max(1, table.widths[i] - 216),
            });
            if (!inner) inner = para('', 'Cell');
          } else inner = para(wr(String(columnValue(c, block, ctx) ?? ''), c === 'code' ? '<w:b/>' : ''), 'Cell');
          return `<w:tc><w:tcPr><w:tcW w:w="${table.widths[i]}" w:type="dxa"/></w:tcPr>${inner}</w:tc>`;
        });
        return W(`<w:tr>${cells.join('')}</w:tr>`);
      }
      // paragraph
      const place = rt ? 'label' : opts.idPlacement;
      let xml = '';
      const rendered = rt ? richField(block.description, block.row?.description) : null;
      let desc = rendered?.xml ?? docxDescription(block.description, ctx.media, t);
      if (place === 'label' || rt) {
        if (rt) {
          ctx.rtItems.push({
            kind: 'requirement',
            entityType: 'requirement',
            entityId: block.id,
            code: block.code,
            version: block.row?.version ?? null,
            title: block.title || '',
            text: plainOfRich(block.description),
            rich: rendered.rich,
          });
          xml += para(
            wr(`${block.code} — `, '<w:b/>') +
              runSdt(
                ctx,
                `${RT_PREFIX}:title:${block.id}:${block.row?.version ?? 0}`,
                `${block.code} başlık`,
                wr(block.title || '', '<w:b/>'),
              ),
            'Label',
          );
          xml += blockSdt(
            ctx,
            `${RT_PREFIX}:text:${block.id}:${block.row?.version ?? 0}`,
            `${block.code} metin`,
            desc || para('', 'Body'),
          );
        } else {
          xml += para(wr(`${block.code}${block.title ? ` — ${block.title}` : ''}`, '<w:b/>'), 'Label') + desc;
        }
      } else if (place === 'prefix') {
        const prefix = wr(`[${block.code}] `, '<w:b/>') + (block.title ? wr(`${block.title}. `, '<w:b/>') : '');
        desc = desc.startsWith('<w:p>')
          ? desc.replace(/^<w:p><w:pPr>[\s\S]*?<\/w:pPr>/, (open) => open + prefix)
          : para(prefix, 'Label') + desc;
        xml += desc;
      } else {
        if (block.title) xml += para(wr(block.title, '<w:b/>'), 'Label');
        const suffix = wr(` [${block.code}]`, '<w:b/>');
        const i = desc.lastIndexOf('</w:p>');
        xml += i >= 0 ? desc.slice(0, i) + suffix + desc.slice(i) : para(suffix, 'Body');
      }
      const attrCols = opts.columns.filter((c) => !['code', 'title', 'text'].includes(c));
      if (!rt && attrCols.length) {
        const parts = attrCols
          .map((c) => [columnLabel(c, ctx), columnValue(c, block, ctx)])
          .filter(([, v]) => v !== '' && v != null);
        if (parts.length)
          xml += para(
            parts.map(([k, v], i) => (i ? wr('  ·  ') : '') + wr(`${k}: `, '<w:b/>') + wr(String(v))).join(''),
            'Label',
          );
      }
      return W(xml + (rt ? '' : extrasXml(block, ctx)));
    },
    closeTable,
  };
}

// ---------------------------------------------------------------------------
//  Blok yer tutucular
// ---------------------------------------------------------------------------
function tocXml(ctx, depth, heading = ctx.t.toc) {
  const { ordered } = ctx;
  const TOC_DEPTH = depth;
  let out = `<w:p><w:pPr><w:pStyle w:val="TOCHeading"/></w:pPr>${wr(heading)}</w:p>`;
  const entries = ordered
    .map((e, i) => ({ e, id: i + 1 }))
    .filter(({ e }) => e.depth < TOC_DEPTH && e.kind === 'heading');
  const begin =
    '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> TOC \\o "1-${TOC_DEPTH}" \\h \\z \\u </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
  if (!entries.length) return out + `<w:p>${begin}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
  entries.forEach(({ e, id }, i) => {
    const title =
      ctx.opts.headingNumbers === 'none' ? e.node.title : wordHeadingPrefix(e.number, e.node.title) + e.node.title;
    out += `<w:p><w:pPr><w:pStyle w:val="TOC${Math.min(e.depth + 1, 9)}"/></w:pPr>${i === 0 ? begin : ''}<w:hyperlink w:anchor="_Toc${id}" w:history="1">${wr(title)}</w:hyperlink></w:p>`;
  });
  return out + '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
}

function infoTable(ctx) {
  const { t, meta, marking, ordered, docRow } = ctx;
  const en = ctx.lang === 'en';
  const roles = ctx.wordParticipants || {};
  const rows = [
    [en ? 'Project code' : 'Proje kodu', ctx.project.codePrefix],
    [en ? 'Document number' : 'Doküman numarası', docRow.documentNumber],
    [en ? 'Stock number' : 'Stok numarası', docRow.stockNumber],
    [t.version, ctx.wordVersion],
    [en ? 'Revision' : 'Revizyon', roles.revision],
    [en ? 'Owner' : 'Doküman sahibi', ctx.wordOwner],
    [en ? 'Prepared by' : 'Hazırlayan', roles.preparedBy],
    [en ? 'Reviewers' : 'Gözden geçirenler', roles.reviewers?.join(', ')],
    [en ? 'Controllers' : 'Kontrol edenler', roles.controllers?.join(', ')],
    [en ? 'Approvers' : 'Onay makamı', roles.approvers?.join(', ')],
    [t.date, meta.date],
    [t.author, ctx.qdms ? '' : meta.author],
    [t.baseline, meta.baselineLabel],
    [t.scope, meta.scopeText],
    [t.marking, markLabel(t, marking)],
    [t.content, `${meta.requirementCount ?? ordered.length} ${t.reqCount}`],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => [{ v: k, shade: LABEL_SHADE, bold: true }, v]);
  return docxTable([2600, 7038], rows);
}

function signaturesXml(ctx) {
  const { t, meta } = ctx;
  const head = [t.sigMeaning, t.sigName, t.sigDecision, t.sigDate, t.sigHash].map((v) => ({
    v,
    shade: LABEL_SHADE,
    bold: true,
  }));
  let rows = meta.signatures?.length ? signatureTableRows(t, meta.signatures) : null;
  if (!rows && ctx.source.snapshot) return para(wr(t.none), 'Body');
  if (!rows)
    rows = signatureRolesOf(ctx.project).map((r) => [
      ctx.lang === 'en' ? r.labelEn : r.label,
      '',
      t.sigPending,
      '',
      '',
    ]);
  return docxTable([1700, 2200, 2300, 1700, 1738], [head, ...rows], { headerRow: true });
}

async function revisionHistoryXml(ctx) {
  const { t, lang } = ctx;
  if (ctx.tdk === 'tdk22') return tdkRevisions(ctx, [], docxTable);
  if (ctx.preview)
    return docxTable(
      [2000, 7638],
      [
        [t.version, t.description],
        ['A', lang === 'en' ? 'Sample' : 'Örnek'],
      ],
      {
        headerRow: true,
      },
    );
  const where = {
    projectId: ctx.projectId,
    scope: 'document',
    documentId: ctx.docRow.id,
    kind: { not: 'safety' },
    ...(ctx.source.snapshot ? { createdAt: { lte: ctx.source.snapshot.createdAt } } : {}),
  };
  const snaps = await prisma.projectSnapshot.findMany({
    where: { ...where, clearanceLevel: { lte: ctx.marking } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      name: true,
      label: true,
      documentVersionLabel: true,
      description: true,
      reason: true,
      createdAt: true,
      createdBy: true,
    },
    take: 501,
  });
  const truncated = snaps.length > 500;
  if (truncated) snaps.pop();
  // Damgayı aşan sürüm tabloya girmez. Adı ve sayısı verilmeden listenin eksik olduğu bildirilir.
  // TDK tablosunu tdkHistory kurar ve eksiğini kendisi bildirir.
  const above =
    !ctx.tdk &&
    !ctx.qdms &&
    (await prisma.projectSnapshot.findFirst({
      where: { ...where, clearanceLevel: { gt: ctx.marking } },
      select: { id: true },
    }));
  if (truncated || above) recordLoss(ctx, 'history');
  snaps.reverse();
  const ids = [...new Set(snaps.map((s) => s.createdBy).filter((x) => x && UUID_RE.test(x)))];
  const names = new Map(
    (ids.length
      ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : []
    ).map((u) => [u.id, u.name]),
  );
  const head = [
    lang === 'en' ? 'Version' : 'Sürüm',
    t.date,
    lang === 'en' ? 'Description' : 'Açıklama',
    lang === 'en' ? 'By' : 'Hazırlayan',
  ].map((v) => ({
    v,
    shade: LABEL_SHADE,
    bold: true,
  }));
  const rows = snaps.map((s) => [
    s.documentVersionLabel || s.label || '',
    localDay(s.createdAt),
    [s.name, s.description || s.reason || ''].filter(Boolean).join(' — '),
    names.get(s.createdBy) || '',
  ]);
  if (ctx.tdk) return tdkRevisions(ctx, rows, docxTable);
  if (truncated) rows.unshift([t.none, '', t.truncated, '']);
  if (!rows.length) rows.push([t.none, '', lang === 'en' ? 'No visible baseline' : 'Görünür baseline yok', '']);
  return docxTable([1300, 1500, 4838, 2000], [head, ...rows], { headerRow: true });
}

async function writeMatrix(ctx, write, widths, head, items, cells) {
  // Zengin Word okuyucusu tablo başına başlık dahil en çok 500 satır kabul eder.
  // Başlığı kopyalamak, geri okumada her kopyadan yeni bir aday üretebilir.
  function* rows() {
    yield head;
    for (const item of items) yield cells(item);
  }
  let buffer = '';
  for (const part of docxTableParts(widths, rows(), { headerRow: true, maxRows: 500 })) {
    buffer += part;
    if (buffer.length >= 65536) {
      await write(remap(buffer, ctx.fmt));
      buffer = '';
    }
  }
  if (buffer) await write(remap(buffer, ctx.fmt));
}

async function traceXml(ctx, write, items, auto = false) {
  const { tables, note } = documentTraceMatrix(items, ctx.lang, { auto });
  for (const { caption, headers, rows } of tables) {
    await write(remap(para(wr(caption, '<w:b/>'), 'Label'), ctx.fmt));
    await writeMatrix(ctx, write, [CONTENT_W / 2, CONTENT_W / 2], headers, rows, (pair) => pair);
  }
  if (note) await write(remap(p(note, 'Body'), ctx.fmt));
}

function summaryXml(ctx, write) {
  const cols = summaryColumns(ctx);
  const widths = cols.map((c) => c.w);
  return writeMatrix(
    ctx,
    write,
    widths,
    cols.map((c) => c.head),
    ctx.summary,
    (s) => cols.map((c) => c.get(s)),
  );
}

function verificationXml(ctx, write) {
  const { t, lang } = ctx;
  const head = [t.code, t.title, COL_LABEL[lang].method, t.tests_s];
  return writeMatrix(ctx, write, [1700, 3400, 1700, 2838], head, ctx.summary, (s) => [
    s.code,
    s.title,
    plannedMethodsLabel(s.plannedMethod, lang) || t.none,
    !ctx.include.has('tests') ? t.none : s.tests.length ? s.tests.join(', ') : t.noTest,
  ]);
}

/**
 * V6 (S7): belge tipinin Word ciktisina ekledigi tablo (featuresOf().wordTable; rol varsayilani yalniz
 * `test-plan` icin 'methods' = TDAP yontem tablosu). Tip yoksa null.
 */
export const wordTableOf = (docType) => (docType ? featuresOf(docType).wordTable : null);

/**
 * V4 (karar 8): yontem tablosu tasiyan belge (V6: `wordTable: 'methods'`; varsayilan ana test plani)
 * icin TUM gereksinim belgelerindeki gereksinimler.
 * Veri dogrulama matrisi ucunun kullandigi grafiktendir (okuyanin okuma izni + gizlilik suzgeci);
 * yeni is kurali yok. `marking`: satirlarin en yuksek etiketi (cikti damgasina katilir).
 */
export async function planVerificationRows(pid, perms) {
  const [{ loadProjectGraph }, { verificationRows }] = await Promise.all([
    import('./chainGraph.js'),
    import('./chainReports.js'),
  ]);
  const g = await loadProjectGraph(null, pid, { withDescriptions: false, readPermissions: perms, withLabels: true });
  const { rows } = verificationRows(g, { placedOnly: true });
  let marking = 1;
  for (const r of rows) {
    const placement = g.placement.get(r.id);
    marking = Math.max(
      marking,
      g.reqById.get(r.id)?.clearanceLevel || 1,
      placement?.nodeClearance || 1,
      g.docById.get(placement?.documentId)?.clearanceLevel || 1,
    );
    for (const item of r.verifyingItems) marking = Math.max(marking, g.testById.get(item.id)?.clearanceLevel || 1);
  }
  return { rows, marking };
}

function planVerificationXml(ctx, write) {
  const { t, lang } = ctx;
  const en = lang === 'en';
  const head = ['ID', COL_LABEL[lang].text, en ? 'Document' : 'Belge', COL_LABEL[lang].method, t.tests_s];
  if (!ctx.planRows.length)
    return write(
      remap(para(wr(en ? 'No visible requirements.' : 'Görünür gereksinim yok.', '<w:i/>'), 'Body'), ctx.fmt),
    );
  return writeMatrix(ctx, write, [1400, 3300, 1500, 1500, 1938], head, ctx.planRows, (r) => [
    r.text_id,
    r.title || '',
    `${r.documentCode || ''}${r.sectionNumber ? ` §${r.sectionNumber}` : ''}`,
    plannedMethodsLabel(r.plannedVerificationMethod, lang, { codes: true }) || t.none,
    r.verifyingItems.length ? r.verifyingItems.map((i) => i.text_id).join(', ') : t.noTest,
  ]);
}

// ---------------------------------------------------------------------------
//  Planlama ve yazma
// ---------------------------------------------------------------------------
async function logoOf(pid, fileId) {
  if (!fileId) return null;
  const f = await prisma.projectDocument.findFirst({
    where: { id: fileId, projectId: pid, ext: { in: ['.png', '.jpg', '.jpeg'] }, size: { lte: 5 * 1024 * 1024 } },
    select: { content: true, clearanceLevel: true },
  });
  const data = f && Buffer.from(f.content);
  const info = data && docxRaster(data);
  if (!info) throw bad('Profil logosu kullanılamıyor. PNG veya JPEG dosyasını inceleyin.', 422, 'LOGO_UNAVAILABLE');
  const scale = Math.min(1, 240 / info.w, 110 / info.h);
  return { ext: info.ext, data, cx: info.w * scale, cy: info.h * scale, clearanceLevel: f.clearanceLevel };
}

/** Belge tipinin etkin sablonu (kutuphane dosyasi gizlilik suzgeciyle okunur). */
export async function activeTemplateOf(pid, typeKey) {
  const tpl = await prisma.documentTemplate.findFirst({
    where: { projectId: pid, typeKey, isActive: true },
    orderBy: { version: 'desc' },
  });
  if (!tpl) return null;
  const file = await prisma.projectDocument.findFirst({
    where: { id: tpl.fileId, projectId: pid },
    select: { content: true, clearanceLevel: true },
  });
  if (!file) throw bad('Şablon dosyası kullanılamıyor.', 404, 'TEMPLATE_NOT_FOUND');
  return {
    tpl: { ...tpl, clearanceLevel: Math.max(tpl.clearanceLevel, file.clearanceLevel) },
    buffer: Buffer.from(file.content),
  };
}

/**
 * Belge kabi icin sablonlu ciktiyi planlar: sablon (yuklenen ya da yerlesik),
 * profil secenekleri (q.include / q.lang profile gore guncellenir).
 */
export async function planTemplatedExport(pid, docRow, q, rawQuery, wordPublication, liveWord) {
  const db = wordPublication?.tx || prisma;
  const docType = docRow.typeKey
    ? await db.documentType.findUnique({ where: { projectId_key: { projectId: pid, key: docRow.typeKey } } })
    : null;
  const opts = effectiveOptions(docType?.exportProfile, rawQuery);
  const methods = wordTableOf(docType) === 'methods';
  const trace = Boolean(
    !methods && opts.include.includes('links') && liveWord?.ordered?.some((e) => e.kind === 'requirement'),
  );
  const traceId = trace && opts.sections.includes('matrix') ? traceHeadingId(liveWord.ordered) : null;
  // Bağ yoksa kendiliğinden konan bölümün başlığı da yazılmaz.
  const linked = liveWord ? await printedLinks(pid, liveWord.ordered, liveWord.types) : null;
  let source = 'builtin';
  let ownTocBreak = false;
  let tplRow = null;
  let pkg;
  let logo = null;
  let wordCover;
  let generalFormat;
  if (isTdk(q.template)) {
    wordCover = wordPublication?.cover || (await readWordCover(db, docRow.id));
    pkg = await validatedTemplate(await readTdk(q.template, wordCover.language));
    source = q.template;
  } else if (q.template !== 'default' && docRow.typeKey) {
    const found = await activeTemplateOf(pid, docRow.typeKey);
    if (found?.buffer) {
      pkg = await validatedTemplate(found.buffer);
      source = 'uploaded';
      tplRow = found.tpl;
    }
  }
  // Only the live, automatic download passes a cover here. Leave snapshots,
  // round trips, stored profiles and explicit built-in layouts unchanged.
  if (
    !pkg &&
    liveWord &&
    !liveWord.cover.purposeKey &&
    !liveWord.cover.format &&
    q.template === 'auto' &&
    !Object.keys(docType?.exportProfile || {}).length &&
    rawQuery.sections === undefined &&
    ![...formatOptions, 'banner', 'profile'].some(
      // TASLAK yazısı genel düzende de basılır, düzeni değiştirmez.
      (k) => !['watermark', 'watermarkText'].includes(k) && rawQuery[k] != null && rawQuery[k] !== '',
    )
  ) {
    wordCover = await visibleGeneralCover(db, liveWord.req, docRow, liveWord.cover, liveWord.types);
    if (rawQuery.lang === undefined && wordCover.language === 'en') opts.lang = 'en';
    const x = TPL_TEXT[opts.lang];
    const textOnly = docType?.authoringPurpose === 'text' && !methods;
    const traceable = methods || (trace ? linked.tree : linked.tests && opts.include.includes('tests'));
    const general = await generalWordPlan(opts.lang, {
      cover: q.cover !== false,
      values: wordCover,
      // Genel düzen yalnız canlı dokümandadır. Orada imza yoktur, imza bölümü de yazılmaz.
      front: textOnly ? '' : p('{{belge_bilgisi}}') + (q.toc === false ? '' : p('{{icindekiler}}')),
      after:
        traceable && !traceId
          ? p(methods ? x.planVm : trace ? traceMatrixTitle(opts.lang) : x.summary, 'TOCHeader') +
            p(methods ? '{{dogrulama_matrisi}}' : '{{izlenebilirlik}}')
          : '',
    });
    pkg = general.pkg;
    generalFormat = general.fmt;
    if (q.toc === false) opts.sections = opts.sections.filter((section) => section !== 'toc');
  } else if (!pkg) {
    if (q.toc === false) opts.sections = opts.sections.filter((section) => section !== 'toc');
    logo = await logoOf(pid, opts.logoFileId);
    ownTocBreak = true;
    pkg = readPackage(
      buildDefaultTemplate({
        lang: opts.lang,
        logo,
        tocBreak: false,
        pageSize: opts.pageSize,
        orientation: opts.orientation,
        marginMm: opts.marginMm,
        sections: opts.sections,
        verificationMatrix: methods,
        matrixHeading: traceId || (trace && !linked.tree) ? null : trace ? traceMatrixTitle(opts.lang) : undefined,
      }),
    );
  } else if (
    q.cover === false ||
    q.toc === false ||
    ['pageSize', 'orientation', 'marginMm', 'sections'].some((k) => rawQuery[k] != null)
  ) {
    throw bad(
      opts.lang === 'en'
        ? 'The uploaded template defines sections and page layout. Choose the built-in template to override them.'
        : 'Bölümleri ve sayfa düzenini yüklenen şablon belirliyor. Değiştirmek için yerleşik şablonu seçin.',
      400,
      'TEMPLATE_PAGE_LAYOUT',
    );
  }
  // Profil, sorguda verilmemis include / lang'i belirler.
  if (rawQuery.include === undefined) q.include = new Set(opts.include);
  if (rawQuery.lang === undefined) q.lang = opts.lang;
  if (opts.layout !== 'detailed' && opts.columns.some((c) => c.startsWith('attr:'))) q.include.add('attributes');
  const tdk = tdkOf(pkg);
  if (isTdk(q.template) && tdk !== q.template) throw bad('Kurumsal Word şablonu eksik veya uyuşmuyor.', 422);
  if (tdk) {
    if (!wordCover && !q.baselineId) wordCover = await readWordCover(db, docRow.id);
    q.lang = opts.lang = wordCover?.language === 'en' ? 'en' : 'tr';
    q.include = new Set(['links', 'tests', 'attributes']);
    opts.layout = 'detailed';
  }
  // A supplied traceability marker owns the position. A content-only template
  // inherits the document's own matrix section when the profile includes it.
  const traceSlot = pkg.report?.placeholders?.some((ph) => ph.name === 'izlenebilirlik');
  return {
    pkg,
    fmt: generalFormat || planFormat(pkg),
    general: Boolean(generalFormat),
    ownTocBreak: ownTocBreak || Boolean(generalFormat),
    trace,
    traceId: traceSlot ? null : traceId,
    appendTrace:
      trace && linked.tree && source === 'uploaded' && !traceSlot && !traceId && opts.sections.includes('matrix'),
    opts,
    source,
    template: tplRow,
    logoLevel: logo?.clearanceLevel,
    docType,
    tdk,
    wordCover,
  };
}

async function enrichFor(ctx, ids) {
  const want = ctx.q.include;
  const out = new Map();
  if (!ids.length || ctx.source.snapshot) return out;
  if (want.has('discussions')) {
    const threads = await prisma.commentThread.findMany({
      where: {
        projectId: ctx.projectId,
        entityType: 'requirement',
        entityId: { in: ids },
        status: { in: ['open', 'reopened'] },
      },
      select: {
        entityId: true,
        comments: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { authorName: true, body: true },
        },
      },
      orderBy: { id: 'asc' },
      take: 5001,
    });
    if (threads.length > 5000) {
      threads.pop();
      recordLoss(ctx, 'discussions');
    }
    for (const th of threads) {
      const e = out.get(th.entityId) || { threads: [], threadCount: 0 };
      e.threadCount += 1;
      if (e.threads.length >= 3 || String(th.comments[0]?.body || '').length > 500) recordLoss(ctx, 'discussions');
      if (e.threads.length < 3 && th.comments[0])
        e.threads.push({
          author: th.comments[0].authorName,
          text: String(th.comments[0].body)
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 500),
        });
      out.set(th.entityId, e);
    }
  }
  if (want.has('reviewStatus')) {
    const items = await prisma.reviewItem.findMany({
      where: {
        projectId: ctx.projectId,
        entityType: 'requirement',
        entityId: { in: ids },
        removedAt: null,
        campaign: { clearanceLevel: { lte: ctx.marking } },
      },
      orderBy: { createdAt: 'desc' },
      select: { entityId: true, campaign: { select: { seq: true, status: true } } },
      take: 5001,
    });
    if (items.length > 5000) {
      items.pop();
      recordLoss(ctx, 'missing');
    }
    for (const it of items) {
      const e = out.get(it.entityId) || {};
      if (!e.review && it.campaign) e.review = { code: `GG-${it.campaign.seq}`, status: it.campaign.status };
      out.set(it.entityId, e);
    }
  }
  return out;
}

const DOC_STATUS = {
  tr: { draft: 'Taslak', in_review: 'İncelemede', approved: 'Onaylı', obsolete: 'Geçersiz' },
  en: { draft: 'Draft', in_review: 'In review', approved: 'Approved', obsolete: 'Obsolete' },
};

/**
 * Sablonlu .docx'i yanita akitir. ctx: docExport route baglami (+ plan, docRow, project, q).
 * ctx.roundTrip verilirse icerik denetimleri (gidis-donus kimlikleri) eklenir ve
 * ctx.rtItems doldurulur.
 */
/** Asama 6: {{kisaltmalar}} / {{sozluk}} tablosu (canli sozluk, gorunur ogeler). */
async function glossaryTableXml(ctx, kind, { automaticOnly = false, renderedBlocks } = {}) {
  if (ctx.source.snapshot || ctx.qdms) {
    recordLoss(ctx, 'frozen');
    return para(wr(ctx.lang === 'en' ? 'Not captured in this version.' : 'Bu sürümde kaydedilmemiş.'), 'Body');
  }
  if (ctx.preview) return para(wr(ctx.lang === 'en' ? 'Sample glossary' : 'Örnek sözlük'), 'Body');
  const { documentAbbreviations } = await import('./glossaryRoutes.js');
  const { lang } = ctx;
  const g = await documentAbbreviations(ctx.projectId, ctx.perms || null, ctx.docRow.id, {
    automaticOnly,
    renderedBlocks,
  });
  const en = lang === 'en';
  if (kind === 'abbreviations') {
    if (automaticOnly && !g.abbreviations.length) return '';
    if (!g.abbreviations.length) return para(wr(en ? 'No abbreviations.' : 'Kısaltma yok.', '<w:i/>'), 'Body');
    return docxTable(
      [2000, CONTENT_W - 2000],
      [
        [en ? 'Abbreviation' : 'Kısaltma', en ? 'Meaning' : 'Açıklama'],
        ...g.abbreviations.map((a) => [a.abbreviation, a.expansion || '']),
      ],
      { headerRow: true },
    );
  }
  if (!g.glossary.length) return para(wr(en ? 'No glossary terms.' : 'Sözlük terimi yok.', '<w:i/>'), 'Body');
  return docxTable(
    [3000, CONTENT_W - 3000],
    [[en ? 'Term' : 'Terim', en ? 'Definition' : 'Tanım'], ...g.glossary.map((x) => [x.term, x.definition || ''])],
    { headerRow: true },
  );
}

export async function writeTemplatedDocx(res, ctx, plan) {
  const { t, meta, marking, docRow } = ctx;
  const { opts, fmt, pkg } = plan;
  ctx.tdk = plan.tdk || tdkOf(pkg);
  if (ctx.tdk && ((ctx.qdms && !ctx.wordPublication) || ctx.source?.snapshot || ctx.roundTrip))
    throw bad('TDK biçimi yalnızca güncel Word çıktılarında kullanılır.', 422, 'TDK_SOURCE');
  ctx.fmt = fmt;
  ctx.opts = opts;
  ctx.simple = plan.general;
  ctx.sdtSeq = 0;
  ctx.rtTags = [];
  ctx.rtItems = ctx.rtItems || [];
  ctx.media = wordMedia(ctx);
  ctx.media.orderedLists = fmt.orderedLists = orderedLists(fmt);
  const withinMarking = (fn) => withAccessScope(Math.min(currentClearance() ?? 1, marking), fn);
  ctx.enrich = (ids) => withinMarking(() => enrichFor(ctx, ids));
  const snap = ctx.source.snapshot || null;
  const frozen = Boolean(snap || ctx.qdms || ctx.preview);
  if (snap) recordLoss(ctx, 'frozen', ['discussions', 'reviewStatus'].filter((k) => ctx.include.has(k)).length);
  const owner = frozen
    ? docRow.ownerName || ''
    : docRow.ownerId && UUID_RE.test(docRow.ownerId)
      ? (await prisma.user.findUnique({ where: { id: docRow.ownerId }, select: { name: true } }))?.name || ''
      : '';
  ctx.wordOwner = owner;
  // Örnek belgede kimlik bulunmaz. Yalnız eşleşen bir baseline sürümü önceliklidir.
  ctx.wordVersion = (snap && snap.documentId === docRow.id && snap.documentVersionLabel) || docRow.versionLabel || '';
  const customBanner = opts.classificationBanners[String(marking)];
  const bannerText = ctx.tdk
    ? (t.marks[marking - 1] || markText(t, marking)).toLocaleUpperCase(ctx.lang === 'en' ? 'en-GB' : 'tr-TR')
    : [...new Set([customBanner, markText(t, marking)])].filter(Boolean).join(' · ');
  // Katılımcı adları yalnız görünürlüğü doğrulanmış çağırandan alınır.
  // Dışa aktaran kullanıcı belgeyi hazırlayan veya onaylayan kişi sayılmaz.
  const participants = ctx.wordParticipants || {};
  const optional = {
    'belge.revize': participants.revision,
    'belge.hazirlayan': participants.preparedBy,
    'belge.inceleyenler': participants.reviewers?.join(', '),
    'belge.kontrol': participants.controllers?.join(', '),
    'belge.onay': participants.approvers?.join(', '),
  };
  const used = new Set((pkg.report?.placeholders || []).map((ph) => ph.name));
  // Keep signed review fields, fixed forms and frozen publications unchanged.
  const numberCaptions = !ctx.roundTrip && !ctx.tdk && !snap && !ctx.qdms;
  const indexes = createWordIndexes(numberCaptions ? ctx : { lang: ctx.lang }, () => recordLoss(ctx, 'references'));
  if (numberCaptions) ctx.media.wordIndexes = indexes;
  for (const [key, value] of Object.entries(optional)) {
    if (!used.has(key) || (value != null && value !== '')) continue;
    optional[key] = ctx.lang === 'en' ? '[Unavailable]' : '[Kullanılamıyor]';
    recordLoss(ctx, 'fields');
  }
  if (pkg.report?.unknownPlaceholders?.length) recordLoss(ctx, 'fields', pkg.report.unknownPlaceholders.length);
  if (!ctx.roundTrip && opts.layout === 'table' && meta.requirementCount)
    recordLoss(ctx, 'columns', ['title', 'text', 'code'].filter((name) => !opts.columns.includes(name)).length);
  // Only the live export supplies docStatus. Frozen copies keep their stored value.
  const docStatus = ctx.docStatus ?? docRow.status;
  const values = {
    ...optional,
    'belge.kod': docRow.code,
    'belge.numara': docRow.documentNumber || '',
    'belge.stok_no': docRow.stockNumber || '',
    'belge.baslik': docRow.title,
    'belge.surum': ctx.wordVersion,
    'belge.durum': DOC_STATUS[ctx.lang][docStatus] || docStatus || '',
    'belge.tip': (frozen ? docRow.typeName : plan.docType?.name) || docRow.typeKey || '',
    'belge.sahibi': owner,
    'belge.aciklama': docRow.description || '',
    'proje.ad': ctx.project.name,
    'proje.kod': ctx.project.codePrefix || '',
    tarih: new Date(meta.iso).toLocaleDateString(ctx.lang === 'en' ? 'en-GB' : 'tr-TR', { timeZone: LOCAL_ZONE }),
    hazirlayan: meta.author,
    gizlilik: markLabel(t, marking),
    'gizlilik.seviye': String(marking),
    'gizlilik.bant': bannerText,
    'baseline.ad': snap?.name || '',
    'baseline.etiket': snap?.label || snap?.documentVersionLabel || '',
    'baseline.tarih': snap?.createdAt ? localDay(snap.createdAt) : '',
    'icerik.sayi': String(meta.requirementCount ?? 0),
  };
  if (plan.general) Object.assign(values, generalWordFields(docRow, ctx.project, plan.wordCover, ctx.lang));
  const db = ctx.wordPublication?.tx || prisma;
  let documentXml;
  let markSgdBody = false;
  if (ctx.tdk) {
    ctx.wordCover = plan.wordCover || {};
    if (ctx.wordCover.format !== ctx.tdk) ctx.wordCover = { ...ctx.wordCover, details: {} };
    if (wantsData(ctx.tdk, ctx.wordCover) && !ctx.preview) {
      ctx.tdkData = ctx.wordPublication
        ? ctx.wordPublication.tdkData
        : (
            await collectTdkData(db, {
              projectId: ctx.projectId,
              documentId: ctx.docRow.id,
              mode: ctx.tdk,
              cover: ctx.wordCover,
              level: ctx.marking,
              perms: ctx.perms,
            })
          ).data;
      if (!ctx.tdkData) throw bad('Onaylanan doküman kapsamı eksik.', 409, 'QDMS_INCOMPLETE');
      if (['tdk14a', 'tdk14b'].includes(ctx.tdk)) {
        const { tests, hidden } = await withinMarking(() => readablePreconditions(db, ctx, ctx.tdkData.tests));
        ctx.tdkData = { ...ctx.tdkData, tests };
        // Bağlı dokümandaki kopuk atıf yayımı durdurmaz. Metinde "erişilemeyen öğe" yazar.
        if (!ctx.qdms) recordLoss(ctx, 'references', hidden);
      }
    }
    if (ctx.wordPublication) ctx.wordVersion = ctx.wordPublication.flow.versionLabel;
    ctx.history = await tdkHistory(db, ctx);
    if (pkg.text('word/document.xml').includes('w:val="gitsis.sign"')) {
      const prepared = prepareForms(pkg, ctx.tdk, fmt);
      ctx.forms = prepared.forms;
      documentXml = prepared.documentXml;
    }
    Object.assign(values, tdkFields(ctx, values));
  }
  const watermark =
    opts.watermark === 'always' || (opts.watermark === 'auto' && !snap && docStatus !== 'approved')
      ? opts.watermarkText || (ctx.lang === 'en' ? 'DRAFT' : 'TASLAK')
      : null;
  // The controlled cover and running header carry the release status. A legacy
  // export profile must not place an additional overlay on the TDK forms.
  const overlay = ctx.tdk || isTdk(plan.source) ? null : watermark;
  ctx.watermarkApplied = overlay;
  const R = (xml) => remap(xml, fmt);
  // Only supplement live, unbound rows. Never bring current glossary values
  // into a fixed publication, review copy, preview or snapshot.
  const automaticAbbreviations = async () => {
    if (frozen || ctx.wordPublication || ctx.roundTrip || plan.templatePreview) return '';
    const table = await withinMarking(() => glossaryTableXml(ctx, 'abbreviations', { automaticOnly: true }));
    return table ? R(table) : '';
  };
  // Resolve either slot order once. Suppress only an identical, generated
  // paragraph whose entire contents are printed by an explicit table slot.
  const renderedBlocks = new Map();
  const hasTermSlot =
    !frozen &&
    !ctx.tdk &&
    !ctx.roundTrip &&
    !ctx.wordPublication &&
    !plan.templatePreview &&
    (pkg.report?.placeholders?.some((ph) => ph.name === 'kisaltmalar') ||
      (!plan.general && plan.source === 'builtin' && opts.sections.includes('abbreviations')));
  const termTable = () => withinMarking(() => glossaryTableXml(ctx, 'abbreviations', { renderedBlocks }));
  const preparedTerms = hasTermSlot ? await termTable() : null;
  const blocks = {
    icerik: async (w) => {
      const em = makeEmitter(ctx, w);
      const autoTerms = plan.general ? await automaticAbbreviations() : '';
      let placedTerms = false;
      if (ctx.roundTrip)
        await w(
          R(
            blockSdt(
              ctx,
              `${RT_PREFIX}:begin:${ctx.roundTrip.exportId}`,
              'GITSIS',
              para(
                wr(
                  ctx.lang === 'en'
                    ? '[GITSIS content start — do not delete]'
                    : '[GITSIS içerik başlangıcı — silmeyin]',
                  '<w:color w:val="808080"/><w:sz w:val="16"/>',
                ),
                'Body',
              ),
              'sdtContentLocked',
            ),
          ),
        );
      if (ctx.preview) {
        for (const block of ctx.preview) await em.emit(block);
      } else {
        await forEachBlock({
          source: ctx.source,
          ordered: ctx.ordered,
          ctx,
          emit: async (b) => {
            if (
              hasTermSlot &&
              b.kind === 'text' &&
              !b.clauseNo &&
              b.bodyHtml &&
              renderedBlocks.get(b.nodeId) === b.bodyHtml
            )
              return;
            await em.emit(b);
            if (
              autoTerms &&
              !placedTerms &&
              b.kind === 'heading' &&
              (b.title?.trim().toLocaleLowerCase('tr') === 'kısaltmalar' || /^abbreviations$/iu.test(b.title?.trim()))
            ) {
              await w(autoTerms);
              placedTerms = true;
            }
            if (plan.traceId && b.kind === 'heading' && b.nodeId === plan.traceId)
              await traceXml(ctx, w, await traceAtHeading(ctx, b.nodeId));
          },
        });
      }
      await em.closeTable();
      if (autoTerms && !placedTerms) {
        await w(R(p(ctx.lang === 'en' ? 'Abbreviations' : 'Kısaltmalar', 'Heading1')));
        await w(autoTerms);
      }
      if (plan.appendTrace) {
        await w(R(p(traceMatrixTitle(ctx.lang), 'Heading1')));
        await traceXml(ctx, w, ctx.summary);
      }
      // The template has one content slot. TDK forms render their own references.
      if (ctx.referenceXml && !ctx.tdk && !frozen && !ctx.roundTrip) await w(R(ctx.referenceXml));
      if (plan.general && !ctx.ordered.length) await w('<w:p/>');
      // Only the built-in layout may add pages. The streaming writer now
      // knows which captioned objects were actually included in the output.
      if (ctx.media.wordIndexes && plan.source === 'builtin' && opts.sections?.includes('toc')) {
        const lists = indexes.list('figure') + indexes.list('table');
        if (lists) await w(pageBreak + R(lists));
      }
      if (ctx.roundTrip)
        await w(
          R(
            blockSdt(
              ctx,
              `${RT_PREFIX}:end:${ctx.roundTrip.exportId}`,
              'GITSIS',
              para(
                wr(
                  ctx.lang === 'en' ? '[GITSIS content end — do not delete]' : '[GITSIS içerik sonu — silmeyin]',
                  '<w:color w:val="808080"/><w:sz w:val="16"/>',
                ),
                'Body',
              ),
              'sdtContentLocked',
            ),
          ),
        );
    },
    icindekiler: async (w, ph) => {
      // GİTSİS'in kendi düzeninde sayfa sonunu blok yazar: başlık yoksa boş sayfa çıkmaz.
      if (plan.ownTocBreak) {
        if (!ctx.ordered.some((entry) => entry.kind === 'heading')) return;
        await w(pageBreak);
      }
      const d = Number(ph.args?.seviye ?? ph.args?.level);
      await w(R(tocXml(ctx, Number.isInteger(d) && d >= 1 && d <= 9 ? d : opts.tocDepth)));
    },
    basliklar: (w, ph) => {
      const d = Number(ph.args?.seviye ?? ph.args?.level);
      const title = ctx.lang === 'en' ? 'List of Headings' : 'Başlıklar Listesi';
      return w(R(tocXml(ctx, Number.isInteger(d) && d >= 1 && d <= 9 ? d : 9, title)));
    },
    sekiller: (w) => w(R(indexes.list('figure', true))),
    tablolar: (w) => w(R(indexes.list('table', true))),
    belge_bilgisi: async (w) => w(R(infoTable(ctx))),
    imzalar: async (w) => w(R(signaturesXml(ctx))),
    degisiklik_gecmisi: async (w) => w(R(await revisionHistoryXml(ctx))),
    izlenebilirlik: (w) =>
      plan.trace || plan.templatePreview ? traceXml(ctx, w, ctx.summary, !plan.templatePreview) : summaryXml(ctx, w),
    dogrulama_matrisi: (w) => (ctx.planRows ? planVerificationXml(ctx, w) : verificationXml(ctx, w)),
    // Asama 6 (IP-6.7): belgede gecen sozluk terimleri / kisaltmalar.
    kisaltmalar: async (w) => w(R(preparedTerms ?? (await termTable()))),
    sozluk: async (w) => w(R(await withinMarking(() => glossaryTableXml(ctx, 'glossary')))),
  };
  if (ctx.tdk) {
    // A purpose-bound template may use plain placeholders without native form tables.
    const purpose = purposeBody(ctx, documentXml ?? pkg.text('word/document.xml'));
    if (ctx.tdk === 'tdk15' && ctx.forms?.sgd && !ctx.preview && !ctx.qdms && !snap && !ctx.roundTrip)
      ctx.media.wordIndexes = createSgdWordIndexes(ctx, () => recordLoss(ctx, 'references'));
    markSgdBody = ctx.tdk === 'tdk15' && !!ctx.forms?.sgd && !purpose && !ctx.preview && !ctx.roundTrip && !ctx.qdms;
    Object.assign(
      blocks,
      tdkBlocks(ctx, {
        purpose,
        db,
        remap: R,
        docxTable,
        docxDescription,
        forEachBlock,
      }),
    );
    if (purpose) documentXml = await purpose.mount(blocks, () => R(takeAppendices(ctx)), automaticAbbreviations);
  }
  if (ctx.forms) Object.assign(blocks, frontForms(ctx));
  const zip = new ZipStreamWriter(res);
  const out = await renderTemplate(pkg, zip, {
    documentXml,
    qualityPageTotals: Boolean(ctx.tdk && !ctx.markSgdBody && !markSgdBody && !ctx.roundTrip),
    fitTdk38Index: ctx.tdk === 'tdk38' && !ctx.roundTrip,
    // A purpose-bound document already uses the template headings as its
    // own outline. Only imported SGDs have a complete independent outline.
    markSgdBody,
    fmt,
    values,
    blocks,
    banner: { text: bannerText, position: opts.bannerPosition === 'none' ? 'footer' : opts.bannerPosition },
    closing: () => {
      const note =
        ctx.lang === 'en'
          ? 'Export of visible records. For the approved copy, use the archived file.'
          : 'Görünür kayıtların çıktısıdır. Onaylı nüsha için arşivdeki dosyayı kullanın.';
      const label = plan.source === 'uploaded' ? bannerText : '';
      const scope = !ctx.qdms && !ctx.roundTrip && !ctx.preview && (snap || label) ? note : '';
      const footer = [label, scope].filter(Boolean).join(' · ');
      return R(takeAppendices(ctx, true)) + lossParagraph(ctx) + (footer ? p(footer) : '');
    },
    watermark: overlay,
    omitPrintedCopyNotice: !plan.templatePreview && !!(ctx.tdk || plan.general),
    media: ctx.media,
    title:
      ctx.tdk === 'tdk22'
        ? `${ctx.lang === 'en' ? 'Test Report' : 'Test Raporu'} — ${docRow.code}`
        : `${docRow.documentNumber || docRow.code} — ${docRow.title}`,
    customProps: ctx.roundTrip
      ? {
          GitsisRoundTripId: ctx.roundTrip.exportId,
          GitsisProjectId: ctx.projectId,
          GitsisRichVersion: String(RICH_ROUNDTRIP_VERSION),
          // renderTemplate writes custom.xml after streaming the document body.
          get GitsisBookmarkTags() {
            return ctx.rtTags.join(' ');
          },
        }
      : null,
  });
  ctx.stats.images = ctx.media.list.length;
  ctx.stats.drawings = ctx.media.drawingCount || 0;
  ctx.templateUsage = out;
  await zip.finish({ endStream: false });
}

// Kayıt öncesi örnek de aynı OOXML yazıcısını kullanır. Canlı madde, kişi,
// sözlük veya değişiklik geçmişi okunmaz. Şablonun kendi görselleri korunur.
export async function writeTemplatePreview(res, buffer, report, lang) {
  const en = lang === 'en';
  const sample = en ? 'Sample' : 'Örnek';
  const title = en ? 'Operating range' : 'Çalışma aralığı';
  const heading = en ? 'Requirements' : 'Gereksinimler';
  const pkg = { ...readPackage(buffer), report };
  const opts = normalizeProfile({ lang, watermark: 'always', watermarkText: en ? 'SAMPLE' : 'ÖRNEK' });
  const code = 'SYS-001';
  const type = en ? 'System' : 'Sistem';
  const author = sample + ' A';
  const docRow = {
    code: 'ORNK-01',
    documentNumber: 'EH-ORNK-SGD',
    stockNumber: '00042',
    title: sample + ' — ' + title,
    typeName: type,
    versionLabel: 'A',
    status: 'draft',
    ownerName: author,
    description: heading,
  };
  const t = L[lang];
  const now = new Date();
  const ctx = {
    t,
    lang,
    marking: 1,
    source: {},
    docRow,
    stats: {},
    project: { name: sample, codePrefix: 'ORNK' },
    wordParticipants: {
      preparedBy: author,
      revision: '01',
      reviewers: [sample + ' B'],
      controllers: [sample + ' C'],
      approvers: [sample + ' D'],
    },
    meta: {
      iso: now.toISOString(),
      date: now.toLocaleDateString(t.locale, { timeZone: LOCAL_ZONE }),
      scopeText: sample,
      requirementCount: 1,
      author,
    },
    include: new Set(opts.include),
    attrDefs: [],
    ordered: [{ kind: 'heading', depth: 0, number: '1', node: { title: heading } }],
    tocIdOf: new Map([['1', 1]]),
    summary: [{ code, title, type, tests: [], up: [], down: [], plannedMethod: 'T' }],
    preview: [
      { kind: 'heading', depth: 0, number: '1', title: heading },
      {
        depth: 1,
        code,
        title,
        fields: [
          [t.type, type],
          [t.method, 'Test'],
        ],
        attributes: [],
        history: [],
        links: [],
        tests: [],
        description: parseRichText(
          `<p><strong>${title}</strong> ±2 °C</p><table><thead><tr><th>Min.</th><th>${en ? 'Max.' : 'Maks.'}</th></tr></thead>` +
            '<tbody><tr><td>−20 °C</td><td>+55 °C</td></tr></tbody></table>',
        ),
      },
    ],
  };
  await writeTemplatedDocx(res, ctx, { pkg, fmt: planFormat(pkg), opts, templatePreview: true });
}
