// Template parts are copied into a deliverable. Inspect resolved XML names and decoded
// attributes, including parts that the placeholder writer itself never edits.
import { posix } from 'node:path';
import { attribute, elementText, readDocxXml, unusedOleDefault } from './docxSafePackage.js';

const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mainMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const blocked =
  /\/(?:attachedTemplate|subDocument|frame|oleObject|package|control|aFChunk|vbaProject|vbaData|activeXControlBinary)$/i;
const activeField = /\b(?:DDE(?:AUTO)?|INCLUDE(?:TEXT|PICTURE)?|LINK|IMPORT|DATABASE|MACROBUTTON|GOTOBUTTON|RD)\b/i;

const english = {
  TEMPLATE_INVALID: 'Check the Word package and save it again as DOCX or DOTX.',
  TEMPLATE_TOO_LARGE: 'Reduce the template size, part count or number of placeholders.',
  TEMPLATE_MACRO: 'Remove macros before uploading this template.',
  TEMPLATE_EXTERNAL_REFERENCE: 'Remove external resources or active Word fields before uploading.',
  TEMPLATE_OBJECT: 'Remove embedded application objects and unsupported media.',
  TEMPLATE_MALFORMED: 'The Word XML cannot be read. Save the file again.',
  TEMPLATE_STYLE_INVALID: 'Correct invalid style identifiers.',
  TEMPLATE_DTD: 'Remove XML document type and entity declarations.',
  TEMPLATE_EXTENSION: 'The extension differs from the Word type. The file will be stored with its actual extension.',
  EXTERNAL_HYPERLINK: 'Review external hyperlinks before sharing the file.',
  FONT_AVAILABILITY_UNVERIFIED: 'Verify the requested fonts on the target workstation.',
  MISSING_ROOT_RELS: 'The missing main document relationship will be added during export.',
  MISSING_STYLE: 'Missing styles will use built-in defaults.',
  PLACEHOLDER_UNCLOSED: 'Correct the placeholder name and double braces.',
  PLACEHOLDER_INVALID: 'Correct the placeholder name or level argument.',
  BLOCK_NOT_ALONE: 'Put each block placeholder in a separate empty paragraph.',
  BLOCK_IN_HEADER: 'Place blocks only in the document body.',
  BLOCK_LOCATION: 'Move blocks outside tables and text boxes.',
  MATRIX_BEFORE_CONTENT: 'Move the matrix after {{DOCUMENT_CONTENT}}.',
  UNKNOWN_PLACEHOLDER: 'An unknown placeholder will remain unchanged. Review the unknown fields list.',
  NO_CONTENT_PLACEHOLDER: 'Add {{DOCUMENT_CONTENT}} in its own paragraph.',
  DUPLICATE_CONTENT_PLACEHOLDER: 'Keep only one {{DOCUMENT_CONTENT}} placeholder.',
};

export function localizeTemplateReport(report, lang) {
  if (lang !== 'en') return report;
  const translate = (issue) => ({ ...issue, message: english[issue.code] || english.TEMPLATE_INVALID });
  return { ...report, errors: report.errors.map(translate), warnings: report.warnings.map(translate) };
}

function reject(code, message) {
  throw Object.assign(new Error(message), { code });
}

function invalid() {
  reject('TEMPLATE_INVALID', 'Word yapısı eksik veya desteklenmiyor. Şablonu Word ile yeniden kaydedin.');
}

function external() {
  reject(
    'TEMPLATE_EXTERNAL_REFERENCE',
    'Şablonda dış kaynak veya etkin alan var. Bağlantıyı kaldırıp yeniden deneyin.',
  );
}

function unsupported() {
  reject('TEMPLATE_OBJECT', 'Gömülü uygulama nesnesini veya desteklenmeyen içeriği kaldırın.');
}

function localTarget(part, target) {
  if (!target || /[\\:?#]|^\/\/|%(?:2f|5c|2e|25)/i.test(target)) external();
  const base = part === '_rels/.rels' ? '' : posix.dirname(posix.dirname(part));
  const name = target.startsWith('/') ? target.slice(1) : posix.join(base, target);
  if (name.startsWith('../') || name === '..') invalid();
  return name;
}

function inspectRelationships(pkg, part, root, report) {
  const xml = pkg.text(part);
  const rows = root.children.filter((child) => child.name !== '#text');
  if (
    root.name !== 'rels:Relationships' ||
    !/<Relationships\b/.test(xml) ||
    (xml.match(/<Relationship\b/g) || []).length !== rows.length
  )
    invalid();
  const ids = new Set();
  let officeDocs = 0;
  for (const row of rows) {
    const id = attribute(row, 'Id');
    const type = attribute(row, 'Type');
    const mode = attribute(row, 'TargetMode') || 'Internal';
    const target = attribute(row, 'Target');
    if (row.name !== 'rels:Relationship' || !id || ids.has(id) || !type || !target) invalid();
    ids.add(id);
    if (mode !== 'Internal') {
      if (mode !== 'External' || type !== office + '/hyperlink' || !/^(?:https?:\/\/|mailto:)/i.test(target))
        external();
      if (!report.warnings.some((w) => w.code === 'EXTERNAL_HYPERLINK'))
        report.warnings.push({
          code: 'EXTERNAL_HYPERLINK',
          message: 'Dış köprü var. Hedefi paylaşmadan önce inceleyin.',
        });
      continue;
    }
    if (blocked.test(type)) {
      if (/attachedTemplate/i.test(type)) external();
      unsupported();
    }
    const name = localTarget(part, target);
    if (!pkg.has(name)) invalid();
    if (part === '_rels/.rels' && type === office + '/officeDocument') {
      if (name !== 'word/document.xml') invalid();
      officeDocs++;
    }
    if (part === 'word/_rels/document.xml.rels') {
      if (type === office + '/styles' && name !== 'word/styles.xml') invalid();
      if (type === office + '/numbering' && name !== 'word/numbering.xml') invalid();
    }
  }
  if (part === '_rels/.rels' && officeDocs !== 1) invalid();
  return ids;
}

export function inspectTemplateParts(pkg, report, parsePlaceholder) {
  const fonts = new Set();
  const references = [];
  const relations = new Map();
  let mainTypes = 0;
  try {
    if (!pkg.has('_rels/.rels')) {
      if (pkg.names.some((name) => !['word/document.xml', '[Content_Types].xml'].includes(name))) invalid();
      report.warnings.push({
        code: 'MISSING_ROOT_RELS',
        message: 'En küçük Word paketine eksik ana belge ilişkisi çıktıda eklenecek.',
      });
    }
    for (const part of pkg.names) {
      if (
        /(?:^|\/)(?:embeddings|activeX)\//i.test(part) ||
        /\.(?:exe|dll|svgz?|html?|rtf)$/i.test(part) ||
        (/\.bin$/i.test(part) && !/^word\/printerSettings\/printerSettings[0-9]+\.bin$/.test(part))
      )
        unsupported();
      if (!/\.(?:xml|rels)$/i.test(part)) continue;
      const xml = pkg.text(part);
      if (/[\uE000\uE001\uE0F0]|<!\[CDATA\[/.test(xml)) invalid();
      const roots = readDocxXml(xml).filter((node) => node.name !== '#text');
      if (roots.length !== 1) invalid();
      const root = roots[0];
      if (/\.rels$/i.test(part)) {
        if (!part.endsWith('.rels')) invalid();
        relations.set(part, inspectRelationships(pkg, part, root, report));
        continue;
      }
      if (part === '[Content_Types].xml') {
        if (root.name !== 'types:Types' || !/<Types\b/.test(xml)) invalid();
        const inert = unusedOleDefault(root, pkg.names);
        for (const row of root.children) {
          const type = attribute(row, 'ContentType') || '';
          if (/vba|macroEnabled|activeX|oleObject|svg/i.test(type) && !inert(row)) unsupported();
          if (attribute(row, 'PartName') === '/word/document.xml') {
            if (![mainMime + 'document.main+xml', mainMime + 'template.main+xml'].includes(type)) invalid();
            report.isTemplateFile = type === mainMime + 'template.main+xml';
            mainTypes++;
          }
        }
        continue;
      }
      if (part === 'word/document.xml') {
        if (
          root.name !== 'w:document' ||
          root.children.filter((n) => n.name === 'w:body').length !== 1 ||
          !/<w:document\b/.test(xml) ||
          !xml.includes('</w:body>')
        )
          invalid();
      }
      const relPart = posix.join(posix.dirname(part), '_rels', posix.basename(part) + '.rels');
      const fields = [];
      const visit = (node, parent) => {
        if (node.name === '#text') {
          if (/[\uE000\uE001\uE0F0]/.test(node.text)) invalid();
          return;
        }
        if (node.name === 'w:p' && parent?.name !== 'w:body') {
          const text = elementText(node);
          for (const match of text.matchAll(/\{\{([^{}]{1,120})\}\}/g)) {
            if (parsePlaceholder(match[1]).def?.kind === 'block')
              reject('BLOCK_LOCATION', 'Blok alanını tablo veya metin kutusu dışında ayrı bir paragrafa taşıyın.');
          }
        }
        if (['w:object', 'w:altChunk', 'w:control', 'w:subDoc', 'foreign:OLEObject'].includes(node.name)) unsupported();
        if (node.name === 'w:instrText' || node.name === 'w:delInstrText') fields.push(elementText(node));
        if (node.name === 'w:fldSimple') fields.push(' ', attribute(node, 'w:instr') || '', ' ');
        if (node.name === 'w:fldChar') fields.push(' ');
        if (node.name === 'w:rFonts')
          for (const key of ['w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia']) {
            const name = attribute(node, key);
            if (name && fonts.size < 64) fonts.add(name.slice(0, 100));
          }
        for (const [attr, value] of node.attrs) {
          if (['r:id', 'r:embed', 'r:link'].includes(attr)) references.push([relPart, value]);
          if (/(?:^|:)src$/i.test(attr) && /^(?:[a-z]+:|[\\/])/i.test(value.trim())) external();
        }
        for (const child of node.children) visit(child, node);
      };
      visit(root);
      const instructions = fields.join('');
      if (activeField.test(instructions) || /\bHYPERLINK\s+"?(?:file:|\\\\)/i.test(instructions)) external();
    }
    if (mainTypes !== 1) invalid();
    for (const [part, id] of references) if (!relations.get(part)?.has(id)) invalid();
    report.fonts = { requested: [...fonts], availability: 'unverified' };
    if (fonts.size)
      report.warnings.push({
        code: 'FONT_AVAILABILITY_UNVERIFIED',
        message: 'Şablonun kullandığı yazı tiplerinin hedef bilgisayarda bulunduğunu doğrulayın.',
      });
  } catch (e) {
    report.errors.push(
      e.code?.startsWith('TEMPLATE_')
        ? { code: e.code, message: e.message }
        : { code: 'TEMPLATE_MALFORMED', message: 'Şablonun XML yapısı okunamadı. Dosyayı yeniden kaydedin.' },
    );
  }
}
