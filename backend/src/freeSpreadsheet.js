import { posix } from 'node:path';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { attribute, elementText, openDocxParts, readDocxXml } from './docxSafePackage.js';
import { MAX_OFFICE_BYTES, officeHash } from './euroOfficeStorage.js';
import { uploadMaxConcurrent } from './uploadGate.js';
import { isZip } from './zipUtil.js';

const invalid = (en) =>
  Object.assign(
    new Error(
      en
        ? 'The XLSX file is unreadable or contains unsupported active content.'
        : 'XLSX dosyası okunamadı veya desteklenmeyen etkin içerik taşıyor.',
    ),
    { status: 422, code: 'EURO_INVALID_XLSX' },
  );
const limit = (en) =>
  Object.assign(
    new Error(
      en ? 'The workbook exceeds the size or structure limit.' : 'Çalışma kitabı boyut veya yapı sınırını aşıyor.',
    ),
    { status: 413, code: 'EXTRACT_LIMIT' },
  );

const workbook = 'xl/workbook.xml';
const mainType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const sheetNamespaces = [
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
];
const relBases = [
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/',
];
const activePart =
  /vba|macro|activeX|oleObject|embedding|externalLink|externalReference|connection|queryTable|webExtension|customUI|dialogsheet|attachedTemplate|wordprocessingml|presentationml|javascript|svg|ctrlProp/i;
// eslint-disable-next-line no-control-regex -- Check both package names and decoded relationship targets.
const unsafePath = /[\\:?#\u0000-\u001f\uFFFD]|\/\/|%(?:2e|2f|5c|25)/i;
const children = (node) => node.children.filter((child) => child.name !== '#text');

function contentTypes(root) {
  if (root.name !== 'types:Types') throw invalid();
  const overrides = new Map();
  const defaults = new Set();
  for (const row of children(root)) {
    const type = attribute(row, 'ContentType');
    if (!type || activePart.test(type) || children(row).length) throw invalid();
    if (row.name === 'types:Default') {
      const ext = attribute(row, 'Extension')?.toLowerCase();
      if (!ext || defaults.has(ext)) throw invalid();
      defaults.add(ext);
    } else {
      const name = attribute(row, 'PartName');
      if (row.name !== 'types:Override' || !name?.startsWith('/') || overrides.has(name) || activePart.test(name))
        throw invalid();
      if (type.endsWith('.main+xml') && name !== '/' + workbook) throw invalid();
      overrides.set(name, type);
    }
  }
  if (overrides.get('/' + workbook) !== mainType + 'sheet.main+xml') throw invalid();
  return overrides;
}

function relationships(pkg, part, root) {
  if (root.name !== 'rels:Relationships' || posix.basename(posix.dirname(part)) !== '_rels') throw invalid();
  const base = posix.dirname(posix.dirname(part));
  const links = new Map();
  for (const row of children(root)) {
    const id = attribute(row, 'Id');
    const type = attribute(row, 'Type');
    const target = attribute(row, 'Target');
    if (
      row.name !== 'rels:Relationship' ||
      children(row).length ||
      !id ||
      links.has(id) ||
      !type ||
      activePart.test(type) ||
      /\/(?:package|control|aFChunk|subDocument)$/i.test(type) ||
      (attribute(row, 'TargetMode') ?? 'Internal') !== 'Internal' ||
      !target ||
      unsafePath.test(target)
    )
      throw invalid();
    const path = decodeURIComponent(target);
    if (unsafePath.test(path) || path !== path.trim()) throw invalid();
    const name = path.startsWith('/') ? posix.normalize(path.slice(1)) : posix.join(base, path);
    if (name.startsWith('../') || name.endsWith('/') || !pkg.byName.has(name)) throw invalid();
    const prefix = relBases.find((value) => type.startsWith(value));
    links.set(id, { kind: prefix && type.slice(prefix.length), name });
  }
  return links;
}

// The shared namespace resolver labels spreadsheet elements "foreign".
// Check the actual root binding for both strict and transitional workbooks.
function spreadsheetRoot(xml, root, expected) {
  if (root.name !== 'foreign:' + expected) throw invalid();
  const tag = xml.replace(/<!--[\s\S]*?-->/g, '').match(/<([\w.-]+:)?[\w.-]+\b([^<>]*)>/);
  if (!tag) throw invalid();
  const binding = tag[1] ? 'xmlns:' + tag[1].slice(0, -1) : 'xmlns';
  for (const [, name, value] of tag[2].matchAll(/([\w.:-]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
    if (name === binding && sheetNamespaces.includes(value.slice(1, -1))) return;
  }
  throw invalid();
}

// Inspect formula nodes only. Ordinary values, including strings beginning
// with "=" and quoted text in formulas, are data and are never evaluated.
const unsafeFunction =
  /\b(?:WEBSERVICE|IMAGE|HYPERLINK|RTD|DDE|CALL|EXEC|REGISTER(?:\.ID)?|RUN|EVALUATE|GET\.(?:CELL|WORKBOOK)|SQL\.REQUEST)\s*\(/i;
const externalReference = /\||(?:^|\W)\[\d+\]|\[[^[\]]+\.(?:xls\w*|csv|ods)\]/i;
const activeElement =
  /^(?:oleObjects?|controls?|externalReferences?|externalBook|ddeLink|oleLink|webExtensions?|script|fmlaMacro|macrosheet)$/i;
function checkFormula(value) {
  const formula = value.replace(/"[^"]*"/g, '');
  if (unsafeFunction.test(formula) || externalReference.test(formula)) throw invalid();
}

function inspectContent(node) {
  if (node.name === '#text') return;
  const local = node.name.slice(node.name.indexOf(':') + 1);
  if (
    activeElement.test(local) ||
    attribute(node, 'macro') ||
    /^(?:1|true)$/i.test(attribute(node, 'vbProcedure')) ||
    /^(?:1|true)$/i.test(attribute(node, 'xlm')) ||
    (local === 'definedName' && /^(?:_xlnm\.)?auto_(?:open|close)$/i.test(attribute(node, 'name')))
  )
    throw invalid();
  for (const [name, value] of node.attrs) {
    if (/(?:^|:)src$/i.test(name) && /^(?:[a-z]+:|[\\/])/i.test(value.trim())) throw invalid();
  }
  if (/^(?:f|definedName|formula[12]?|calculatedColumnFormula|totalsRowFormula)$/i.test(local))
    checkFormula(elementText(node));
  if (attribute(node, 'formula')) checkFormula(attribute(node, 'formula'));
  for (const child of node.children) inspectContent(child);
}

function workbookSheets(xml, root) {
  spreadsheetRoot(xml, root, 'workbook');
  const lists = children(root).filter((node) => node.name === 'foreign:sheets');
  if (lists.length !== 1) throw invalid();
  const ids = new Set();
  return children(lists[0]).map((sheet) => {
    const id = attribute(sheet, 'sheetId');
    if (sheet.name !== 'foreign:sheet' || !attribute(sheet, 'name') || !/^[1-9]\d*$/.test(id) || ids.has(id))
      throw invalid();
    ids.add(id);
    return attribute(sheet, 'r:id');
  });
}

function inspect(bytes) {
  const pkg = openDocxParts(bytes);
  const sheets = new Set();
  let types, sheetIds, sheetLinks, main;
  for (const [part, entry] of pkg.byName) {
    if (part.length > 512 || unsafePath.test(part) || activePart.test(part) || /^(?:word|ppt)\//i.test(part))
      throw invalid();
    if (!/\.(?:xml|rels|vml)$/i.test(part)) {
      if (
        !(part.endsWith('/') && !entry.size) &&
        !/\.(?:png|jpe?g|gif|bmp|tiff?|wmf|emf)$/i.test(part) &&
        !/^xl\/printerSettings\/printerSettings\d+\.bin$/.test(part)
      )
        throw invalid();
      pkg.read(part, Math.max(1, entry.size));
      continue;
    }
    const xml = pkg.readSourceXml(part);
    if (/<!\[CDATA\[/.test(xml)) throw invalid();
    const roots = readDocxXml(xml).filter((node) => node.name !== '#text');
    if (roots.length !== 1) throw invalid();
    const [root] = roots;
    if (part === '[Content_Types].xml') types = contentTypes(root);
    else if (/\.rels$/i.test(part)) {
      const links = relationships(pkg, part, root);
      if (part === '_rels/.rels') {
        const docs = [...links.values()].filter((link) => link.kind === 'officeDocument');
        main = docs.length === 1 && docs[0].name === workbook;
      }
      if (part === 'xl/_rels/workbook.xml.rels') sheetLinks = links;
    } else {
      inspectContent(root);
      if (part === workbook) sheetIds = workbookSheets(xml, root);
      else if (part.startsWith('xl/worksheets/') && part.endsWith('.xml')) {
        spreadsheetRoot(xml, root, 'worksheet');
        if (children(root).filter((node) => node.name === 'foreign:sheetData').length !== 1) throw invalid();
        sheets.add(part);
      }
    }
  }
  if (!main || !types || !sheetIds?.length || !sheetLinks) throw invalid();
  for (const id of sheetIds) {
    const link = sheetLinks.get(id);
    if (
      link?.kind !== 'worksheet' ||
      !sheets.delete(link.name) ||
      types.get('/' + link.name) !== mainType + 'worksheet+xml'
    )
      throw invalid();
  }
}

if (workerData?.freeSpreadsheet) {
  try {
    const { buffer, byteOffset, byteLength } = workerData.bytes;
    inspect(Buffer.from(buffer, byteOffset, byteLength));
    parentPort.postMessage({ valid: true });
  } catch (error) {
    parentPort.postMessage({ limit: error.status === 413 });
  }
}

// Editor callbacks do not go through the multipart upload gate. Bound the
// number of simultaneous inspections across both entry points.
let workers = 0;

// Never load or reserialize an untrusted workbook through a spreadsheet library.
export async function validateSpreadsheet(bytes, lang) {
  const en = lang === 'en';
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw invalid(en);
  if (bytes.length > MAX_OFFICE_BYTES) throw limit(en);
  const content = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (!isZip(content)) throw invalid(en);
  if (workers >= uploadMaxConcurrent())
    throw Object.assign(
      new Error(
        en
          ? 'Workbook processing is busy. Try again shortly.'
          : 'Çalışma kitabı işleme kapasitesi dolu. Tekrar deneyin.',
      ),
      { status: 503, code: 'XLSX_BUSY' },
    );
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { freeSpreadsheet: true, bytes: content },
    resourceLimits: { maxOldGenerationSizeMb: 384 },
  });
  workers++;
  let timer;
  try {
    const result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(limit(en)), 30000);
      worker.once('message', resolve);
      worker.once('error', (err) => reject(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? limit(en) : invalid(en)));
      worker.once('exit', () => reject(invalid(en)));
    });
    if (result.limit) throw limit(en);
    if (!result.valid) throw invalid(en);
    return content;
  } finally {
    clearTimeout(timer);
    try {
      await worker.terminate();
    } finally {
      workers--;
    }
  }
}

export async function prepareFreeSpreadsheet(file, lang) {
  let content;
  if (file === null) {
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    book.addWorksheet(lang === 'en' ? 'Sheet1' : 'Sayfa1');
    content = Buffer.from(await book.xlsx.writeBuffer());
  } else {
    if (!/\.xlsx$/i.test(file?.originalname || ''))
      throw Object.assign(
        new Error(lang === 'en' ? 'Only XLSX files are supported.' : 'Yalnızca XLSX dosyası yüklenebilir.'),
        { status: 415, code: 'INVALID_FILE_TYPE' },
      );
    content = await validateSpreadsheet(file.buffer, lang);
  }
  return { hash: officeHash(content), content };
}
