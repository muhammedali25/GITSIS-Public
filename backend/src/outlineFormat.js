// Rebuild a one-section DOTX. Never embed the uploaded body, unused media,
// comments, tracked authors, document properties or unrelated relationships.
import { posix } from 'node:path';
import { analyzeTemplate, OFFICE_FIELDS, parsePlaceholder, parseRels } from './docxTemplate.js';
import { attribute, docxRaster, elementText, firstChild, readDocxXml } from './docxSafePackage.js';
import { createZip } from './zipUtil.js';
import { xmlEscape } from './xlsxStream.js';

const rels = (rows) =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  rows
    .map((r) => `<Relationship Id="${xmlEscape(r.id)}" Type="${xmlEscape(r.type)}" Target="${xmlEscape(r.target)}"/>`)
    .join('') +
  '</Relationships>';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const invalid = () => {
  throw new Error('Unsupported template layout');
};
const rootOf = (xml) => readDocxXml(xml).find((n) => n.name !== '#text');

// Never copy arbitrary paragraphs, revision metadata, field instructions or fixed values.
// Only rebuild an explicit first page of supported metadata slots, using its paragraph styles.
function metadataCover(xml) {
  const body = firstChild(rootOf(xml), 'w:body');
  const rows = [];
  let title = false;
  const end = () => (title ? rows.join('') + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '');
  const fields = new Set([
    'belge.baslik',
    'belge.kod',
    'belge.numara',
    'belge.surum',
    'belge.revize',
    'belge.sahibi',
    'proje.ad',
    'proje.kod',
    'tarih',
    'gizlilik',
  ]);
  for (const paragraph of body?.children || []) {
    if (paragraph.name === '#text') continue;
    if (paragraph.name !== 'w:p' || rows.length >= 24) break;
    const props = firstChild(paragraph, 'w:pPr');
    const before = firstChild(props, 'w:pageBreakBefore');
    if (before && !['0', 'false', 'off'].includes(attribute(before, 'w:val'))) return end();
    let text = '';
    let page = false;
    for (const run of paragraph.children) {
      if (['w:pPr', 'w:proofErr', 'w:bookmarkStart', 'w:bookmarkEnd', '#text'].includes(run.name)) continue;
      if (run.name !== 'w:r') return '';
      for (const node of run.children) {
        if (node.name === 'w:rPr' || node.name === '#text') continue;
        if (node.name === 'w:br' && attribute(node, 'w:type') === 'page') page = true;
        else if (node.name === 'w:t' && !page) text += elementText(node);
        else return '';
      }
    }
    if (text.length > 500 || !/^[\s.·,/()–—-]*$/u.test(text.replace(/\{\{[^{}]+\}\}/g, ''))) return '';
    let unsupported = false;
    const line = text.replace(/\{\{([^{}]+)\}\}/g, (_, value) => {
      const raw = value.trim();
      const slot = parsePlaceholder(Object.hasOwn(OFFICE_FIELDS, raw) ? OFFICE_FIELDS[raw] : raw);
      if (!slot.known || !slot.valid || !fields.has(slot.name)) unsupported = true;
      if (slot.name === 'belge.baslik') title = true;
      return '{{' + slot.name + '}}';
    });
    if (unsupported) return '';
    const style = attribute(firstChild(props, 'w:pStyle'), 'w:val');
    const align = attribute(firstChild(props, 'w:jc'), 'w:val');
    const styleXml = style && style.length <= 100 ? '<w:pStyle w:val="' + xmlEscape(style) + '"/>' : '';
    const jc = ['left', 'right', 'center', 'both'].includes(align) ? '<w:jc w:val="' + align + '"/>' : '';
    if (line || !page)
      rows.push('<w:p><w:pPr>' + styleXml + jc + '</w:pPr><w:r><w:t>' + xmlEscape(line) + '</w:t></w:r></w:p>');
    if (page) return end();
  }
  return '';
}

export function outlineFormat(pkg) {
  const xml = pkg.text('word/document.xml');
  const start = xml.match(/<w:document\b[^>]*>/)?.[0];
  const sections = xml.match(/<w:sectPr\b[^>]*(?:\/>|>[\s\S]*?<\/w:sectPr>)/g) || [];
  if (!start || sections.length > 1 || (xml.match(/<w:sectPr\b/g) || []).length !== sections.length) invalid();
  const section = sections[0] || '';
  if (/<w:(?:sectPrChange|ins|del|t|p)\b/.test(section)) invalid();
  const cover = metadataCover(xml);
  const main =
    start + '<w:body>' + cover + '<w:p><w:r><w:t>{{icerik}}</w:t></w:r></w:p>' + section + '</w:body></w:document>';
  const parts = new Map([
    ['word/document.xml', main],
    ['_rels/.rels', rels([{ id: 'rId1', type: office + '/officeDocument', target: 'word/document.xml' }])],
  ]);
  const keep = [];
  for (const rel of parseRels(pkg.text('word/_rels/document.xml.rels'))) {
    const kind = rel.type.slice(rel.type.lastIndexOf('/') + 1);
    const band = ['header', 'footer'].includes(kind);
    if (!band && !['styles', 'theme', 'numbering', 'fontTable'].includes(kind)) continue;
    if (rel.external || rel.type !== office + '/' + kind) invalid();
    const name = posix.resolve('/word', rel.target).slice(1);
    if (!/^word\/(?:styles|numbering|fontTable|theme\/theme\d+|header\d+|footer\d+)\.xml$/.test(name)) invalid();
    if (band && !section.includes('"' + rel.id + '"') && !section.includes("'" + rel.id + "'")) continue;
    const data = pkg.text(name);
    if (!data || /<w:(?:del|ins|moveFrom|commentReference|delText|dataBinding)\b/.test(data)) invalid();
    parts.set(name, data);
    keep.push(rel);
    if (!band) continue;
    const ref = 'word/_rels/' + posix.basename(name) + '.rels';
    const images = [];
    for (const image of parseRels(pkg.text(ref))) {
      if (image.external || image.type !== office + '/image') invalid();
      const target = posix.resolve('/word', image.target).slice(1);
      if (!/^word\/media\/[\w.-]+\.(png|jpe?g)$/i.test(target)) invalid();
      if (!data.includes('"' + image.id + '"') && !data.includes("'" + image.id + "'")) continue;
      const bytes = pkg.get(target);
      const info = bytes && docxRaster(bytes);
      if (!info || (info.ext === 'png') !== /\.png$/i.test(target)) invalid();
      parts.set(target, bytes);
      images.push(image);
    }
    if (images.length) parts.set(ref, rels(images));
  }
  if (keep.length) parts.set('word/_rels/document.xml.rels', rels(keep));
  const content = rootOf(pkg.text('[Content_Types].xml'));
  const types = ['<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'];
  for (const row of content.children) {
    const type = attribute(row, 'ContentType');
    if (!type) continue;
    const ext = attribute(row, 'Extension');
    const part = attribute(row, 'PartName');
    if (ext && /^(rels|xml|png|jpe?g)$/i.test(ext))
      types.push(`<Default Extension="${ext}" ContentType="${xmlEscape(type)}"/>`);
    if (part && parts.has(part.slice(1)))
      types.push(`<Override PartName="${xmlEscape(part)}" ContentType="${xmlEscape(type)}"/>`);
  }
  types.push('</Types>');
  parts.set('[Content_Types].xml', types.join(''));
  const buffer = createZip(Array.from(parts, ([name, data]) => ({ name, data })));
  const report = analyzeTemplate(buffer, { fileName: 'outline.dotx' });
  if (!report.ok || !report.isTemplateFile) invalid();
  return { buffer, report, hasCover: Boolean(cover) };
}
