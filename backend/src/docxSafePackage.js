import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { readZipEntries } from './zipUtil.js';
import { matchesPngShape, MAX_RASTER_PIXELS as MAX_PIXELS, sniffImage } from './richText.js';

const MAX_XML = 12 * 1024 * 1024;

// Imported SGDs include their own outline, tables and references in the
// template body. On an unchanged re-import, keep the generated front matter
// and trace matrices out of both coordinate systems. This is only an editing
// hint, never an authorization or validity check. If Word changed anything
// or dropped the hint, preserve the whole document for ordinary review.
export function sgdImportXml(xml) {
  const tail = /<!--gitsis-sgd-v1 (\d{1,9}) (\d{1,9}) ([a-f0-9]{64})-->$/.exec(xml.slice(-128));
  if (!tail) return xml;
  const original = xml.slice(0, -tail[0].length);
  const start = Number(tail[1]),
    end = Number(tail[2]);
  const opening = /<w:body\b[^>]*>/.exec(original);
  const closing = original.lastIndexOf('</w:body>');
  if (!opening || start < opening.index + opening[0].length || end <= start || end > closing) return xml;
  if (createHash('sha256').update(original).digest('hex') !== tail[3]) return xml;
  const content = original.slice(start, end);
  if (!/<w:tbl\b/.test(content) || !/<w:tr\b/.test(content)) return xml;
  const projected = original.slice(0, opening.index + opening[0].length) + content + original.slice(closing);
  return XMLValidator.validate(projected) === true ? projected : xml;
}
// Only the bounded import worker needs large Word requirements matrices.
const IMPORT_BODY = { bytes: 16 * 1024 * 1024, nodes: 600000 };
const MAX_MEDIA = 4 * 1024 * 1024;
// Many small diagrams share the same 24 MiB total byte budget. Limit the
// number of unique lookups independently of repeated uses of the same part.
const MAX_MEDIA_PARTS = 500;
const MAX_PARTS = 2500;
const MAX_NODES = 250000;
const MAX_DEPTH = 64;
const namespaces = {
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main': 'w',
  'http://purl.oclc.org/ooxml/wordprocessingml/main': 'w',
  'http://schemas.openxmlformats.org/drawingml/2006/main': 'a',
  'http://purl.oclc.org/ooxml/drawingml/main': 'a',
  'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing': 'wp',
  'http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing': 'wp',
  'http://schemas.openxmlformats.org/drawingml/2006/picture': 'pic',
  'http://purl.oclc.org/ooxml/drawingml/picture': 'pic',
  'urn:schemas-microsoft-com:vml': 'v',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships': 'r',
  'http://purl.oclc.org/ooxml/officeDocument/relationships': 'r',
  'http://schemas.openxmlformats.org/package/2006/relationships': 'rels',
  'http://schemas.openxmlformats.org/package/2006/content-types': 'types',
  'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties': 'custom',
  'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes': 'vt',
  'http://schemas.openxmlformats.org/markup-compatibility/2006': 'mc',
  'http://www.w3.org/XML/1998/namespace': 'xml',
};

const xmlParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  ignorePiTags: true,
});
const decoder = new TextDecoder('utf-8', { fatal: true });
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const allowedImageRels = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/image',
]);

const invalidPackage = () =>
  Object.assign(new Error('Geçersiz veya desteklenmeyen Word paketi.'), { status: 400, code: 'INVALID_FILE' });
const budgetError = () =>
  Object.assign(new Error('Word paketi boyut veya yapı sınırını aşıyor.'), { status: 413, code: 'EXTRACT_LIMIT' });

export const bytesDigest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function decodeValue(s) {
  return String(s).replace(/&([^;&\s]{1,24});/g, (_, value) => {
    if (Object.hasOwn(entities, value)) return entities[value];
    if (!/^#(?:[0-9]+|x[0-9a-f]+)$/i.test(value)) throw invalidPackage();
    const code = /^#x/i.test(value) ? Number.parseInt(value.slice(2), 16) : Number(value.slice(1));
    if (
      ![9, 10, 13].includes(code) &&
      !(code >= 32 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) && code !== 0xfffe && code !== 0xffff)
    )
      throw invalidPackage();
    return String.fromCodePoint(code);
  });
}

function qualifiedName(value, scope, attribute = false) {
  const colon = value.indexOf(':');
  if (colon === -1 && attribute) return value;
  const prefix = colon === -1 ? '' : value.slice(0, colon);
  const localName = colon === -1 ? value : value.slice(colon + 1);
  const uri = scope.get(prefix);
  if (prefix && !uri) throw invalidPackage();
  if (!uri) return localName;
  const name = Object.hasOwn(namespaces, uri) ? namespaces[uri] : 'foreign';
  return `${name}:${localName}`;
}

function guardXml(xml, bytes = MAX_XML) {
  if (typeof xml !== 'string' || xml.length > bytes) throw budgetError();
  // eslint-disable-next-line no-control-regex -- XML 1.0 control characters are invalid.
  if (/<!\s*(?:DOCTYPE|ENTITY)\b|<\?(?!xml[\s?])/i.test(xml) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(xml))
    throw invalidPackage();
}

/** Only resolves namespaces and text. No entity tables, object hydration or part loading. */
export function readDocxXml(xml, inherited = [], importBody = false) {
  guardXml(xml, importBody ? IMPORT_BODY.bytes : MAX_XML);
  const maxNodes = importBody ? IMPORT_BODY.nodes : MAX_NODES;
  if (XMLValidator.validate(xml) !== true) throw invalidPackage();
  let allocated = 0;
  const visit = (items, inheritedScope, depth) => {
    if (depth > MAX_DEPTH) throw budgetError();
    return items.flatMap((entry) => {
      if (++allocated > maxNodes) throw budgetError();
      const key = Object.keys(entry).find((name) => name !== ':@');
      if (!key || key.startsWith('?') || key === '#comment') return [];
      if (key === '#text') return [{ name: '#text', text: decodeValue(entry[key]) }];
      const raw = Object.entries(entry[':@'] || {});
      let scope = inheritedScope;
      if (raw.some(([name]) => name === 'xmlns' || name.startsWith('xmlns:'))) {
        scope = new Map(inheritedScope);
        for (const [name, value] of raw) {
          if (name === 'xmlns') scope.set('', decodeValue(value));
          else if (name.startsWith('xmlns:')) scope.set(name.slice(6), decodeValue(value));
        }
      }
      const attrs = new Map();
      for (const [name, value] of raw) {
        if (name === 'xmlns' || name.startsWith('xmlns:')) continue;
        const qualified = qualifiedName(name, scope, true);
        if (attrs.has(qualified)) throw invalidPackage();
        attrs.set(qualified, decodeValue(value));
      }
      return [{ name: qualifiedName(key, scope), attrs, children: visit(entry[key], scope, depth + 1) }];
    });
  };
  const scope = new Map([['xml', 'http://www.w3.org/XML/1998/namespace'], ...inherited]);
  return visit(xmlParser.parse(xml), scope, 0);
}

export const firstChild = (node, name) => node?.children?.find((child) => child.name === name);
export const attribute = (node, name) => node?.attrs?.get(name);

export function elementText(node) {
  if (!node) return '';
  if (node.name === '#text') return node.text;
  return node.children.map(elementText).join('');
}

// Document editors declare this default in every package, even without a .bin
// part. The declaration is inert until a part without an Override inherits it.
export function unusedOleDefault(types, parts) {
  const overrides = new Set(
    types.children.filter((row) => row.name === 'types:Override').map((row) => attribute(row, 'PartName')),
  );
  const unused = !parts.some((part) => /\.bin$/i.test(part) && !overrides.has('/' + part));
  return (row) =>
    unused &&
    row.name === 'types:Default' &&
    attribute(row, 'Extension')?.toLowerCase() === 'bin' &&
    attribute(row, 'ContentType') === 'application/vnd.openxmlformats-officedocument.oleObject';
}

function assetPath(target) {
  // eslint-disable-next-line no-control-regex -- OPC paths cannot contain raw controls.
  if (!target || target.startsWith('//') || /[\\:#?\u0000-\u001f]|%2f|%5c|%25/i.test(target)) return null;
  let name;
  try {
    name = decodeURIComponent(target);
  } catch {
    return null;
  }
  // eslint-disable-next-line no-control-regex -- Recheck controls after URI decoding.
  if (/[\\:#?\u0000-\u001f]/.test(name) || name.split('/').some((part) => part === '..' || part === '.')) return null;
  const normalized = posix.normalize(name.startsWith('/') ? name.slice(1) : `word/${name}`);
  return normalized.startsWith('word/media/') && !normalized.endsWith('/') ? normalized : null;
}

export function docxRaster(data) {
  const info = sniffImage(data);
  if (!info || !['png', 'jpeg'].includes(info.ext) || !info.w || !info.h || info.w * info.h > MAX_PIXELS) return null;
  if (info.ext === 'png' && !matchesPngShape(data, info)) return null;
  if (info.ext === 'jpeg' && data.readUInt16BE(data.length - 2) !== 0xffd9) return null;
  return info;
}

// Metin ve zengin okuma aynı paket, yol, CRC ve boyut sınırlarından geçer.
export function openDocxParts(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const byName = new Map();
  const unique = new Set();
  let entries;
  try {
    entries = readZipEntries(buffer, { maxEntries: MAX_PARTS, maxTotalBytes: 72 * 1024 * 1024 });
    for (const entry of entries) {
      const key = entry.name.normalize('NFC').toLowerCase();
      if (
        !key ||
        entry.encrypted ||
        entry.name.includes('\\') ||
        unique.has(key) ||
        key.split('/').some((segment) => segment === '.' || segment === '..')
      )
        throw invalidPackage();
      unique.add(key);
      byName.set(entry.name, entry);
    }
  } catch (error) {
    if (error?.status === 413) throw budgetError();
    throw invalidPackage();
  }

  const read = (name, maxBytes) => {
    try {
      return byName.get(name)?.read(maxBytes) ?? null;
    } catch (error) {
      if (error?.status === 413) throw budgetError();
      throw invalidPackage();
    }
  };
  const readText = (name, maxBytes = MAX_XML) => {
    const bytes = read(name, maxBytes);
    if (!bytes) return null;
    try {
      return decoder.decode(bytes);
    } catch {
      throw invalidPackage();
    }
  };
  const readSourceXml = (name, ingestion = false, metadata) => {
    const limit = ingestion && name === 'word/document.xml' ? IMPORT_BODY.bytes : MAX_XML;
    const value = readText(name, limit);
    if (value !== null) guardXml(value, limit);
    if (value === null || !ingestion || name !== 'word/document.xml') return value;
    const projected = sgdImportXml(value);
    if (metadata) metadata.generatedSgd = projected !== value;
    return projected;
  };
  return { byName, read, readText, readSourceXml };
}

export function openDocxPackage(input, { ingestion = false } = {}) {
  const resources = openDocxResources(input);
  const metadata = {};
  const document = resources.readXml('word/document.xml', ingestion, metadata);
  const body = firstChild(document, 'w:body');
  if (document?.name !== 'w:document' || !body) throw invalidPackage();
  return { body, ...metadata, ...resources };
}

// Inspect media without building a second, potentially very large body tree.
// Imports must still open the complete document through openDocxPackage.
export function openDocxResources(input) {
  const { byName, read, readText, readSourceXml } = openDocxParts(input);
  const readXml = (name, ingestion = false, metadata) => {
    const importBody = ingestion && name === 'word/document.xml';
    const value = importBody ? readSourceXml(name, true, metadata) : readText(name, MAX_XML);
    return value == null ? null : readDocxXml(value, [], importBody)[0];
  };
  const rels = readXml('word/_rels/document.xml.rels');
  const relations = new Map();
  const external = new Set();
  for (const rel of rels?.children || []) {
    if (rel.name !== 'rels:Relationship') continue;
    const id = attribute(rel, 'Id');
    if (!id || relations.has(id)) throw invalidPackage();
    const mode = attribute(rel, 'TargetMode');
    if (mode?.toLowerCase() === 'external' || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(attribute(rel, 'Target') || ''))
      external.add(id);
    const name = mode === undefined || mode === 'Internal' ? assetPath(attribute(rel, 'Target')) : null;
    relations.set(id, allowedImageRels.has(attribute(rel, 'Type')) ? name : null);
  }

  const types = readXml('[Content_Types].xml');
  const overrides = new Map();
  const defaults = new Map();
  for (const type of types?.children || []) {
    if (type.name !== 'types:Override' && type.name !== 'types:Default') continue;
    const registry = type.name === 'types:Default' ? defaults : overrides;
    const key = attribute(type, type.name === 'types:Default' ? 'Extension' : 'PartName')?.toLowerCase();
    if (!key || registry.has(key)) throw invalidPackage();
    registry.set(key, attribute(type, 'ContentType'));
  }

  const cache = new Map();
  const failures = new Map();
  let mediaBytes = 0;
  const imageOf = (id) => {
    const name = relations.get(id);
    if (!name || external.has(id)) return null;
    if (cache.has(name)) return cache.get(name);
    if (cache.size >= MAX_MEDIA_PARTS) return null;
    cache.set(name, null);
    const entry = byName.get(name);
    if (!entry) return null;
    if (entry.size > MAX_MEDIA || mediaBytes + entry.size > 24 * 1024 * 1024) {
      failures.set(name, 'DOCX_IMAGE_LIMIT');
      return null;
    }
    const ext = posix.extname(name).slice(1).toLowerCase();
    const declared = overrides.get(`/${name.toLowerCase()}`) ?? defaults.get(ext);
    if (!['png', 'jpeg', 'jpg'].includes(ext) || (declared && !['image/png', 'image/jpeg'].includes(declared))) {
      failures.set(name, 'DOCX_IMAGE_UNSUPPORTED');
      return null;
    }
    const data = read(name, MAX_MEDIA);
    mediaBytes += data.length;
    const info = docxRaster(data);
    if (!info) {
      const raster = sniffImage(data);
      if (raster && raster.w * raster.h > MAX_PIXELS) failures.set(name, 'DOCX_IMAGE_LIMIT');
      return null;
    }
    if ((ext === 'png') !== (info.ext === 'png') || (declared && declared !== info.mime)) return null;
    const asset = { ...info, digest: bytesDigest(data), data };
    cache.set(name, asset);
    return asset;
  };

  // Yalnız imageOf başarısız olduğunda çağrılır. Paket yolu ve ilişki hedefi dışarı çıkmaz.
  const imageIssue = (id) => {
    if (external.has(id)) return 'DOCX_IMAGE_EXTERNAL';
    const name = relations.get(id);
    if (name && !cache.has(name) && cache.size >= MAX_MEDIA_PARTS) return 'DOCX_IMAGE_LIMIT';
    return failures.get(name) || 'DOCX_IMAGE_UNAVAILABLE';
  };
  // Only an internal image part may supply a Visio preview. Never resolve
  // or read the OLE payload or external link, even when they also exist.
  const readPreview = (id) => {
    const name = relations.get(id);
    if (!name || external.has(id) || !/\.emf$/i.test(name)) return null;
    const declared = overrides.get('/' + name.toLowerCase()) ?? defaults.get('emf');
    if (!['image/x-emf', 'image/emf'].includes(declared)) return null;
    const size = byName.get(name)?.size;
    if (!size || size > MAX_MEDIA || mediaBytes + size > 24 * 1024 * 1024) return null;
    mediaBytes += size;
    return read(name, MAX_MEDIA);
  };
  return { readText, readXml, readSourceXml, imageOf, imageIssue, readPreview };
}
