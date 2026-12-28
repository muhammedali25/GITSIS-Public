import { posix } from 'node:path';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { attribute, elementText, openDocxParts, readDocxXml, unusedOleDefault } from './docxSafePackage.js';
import { MAX_OFFICE_BYTES, officeHash } from './euroOfficeStorage.js';
import { uploadMaxConcurrent } from './uploadGate.js';
import { isZip } from './zipUtil.js';

const LISTED_CELLS = 5;
// "Sayfa1 B4, C7 ve 3 hücre daha"
function cellList(en, { cells, total }) {
  const names = cells.map(({ sheet, ref }, i) => (sheet === cells[i - 1]?.sheet ? ref : sheet + ' ' + ref));
  const more = total - cells.length;
  return names.join(', ') + (more ? (en ? ` and ${more} more` : ` ve ${more} hücre daha`) : '');
}
function message(en, reason, found) {
  if (reason === 'hyperlink' && found?.total)
    return en
      ? `This file contains a web or email link: ${cellList(en, found)}. Remove the link and keep it as plain text.`
      : `Bu dosyada web veya e-posta bağlantısı var: ${cellList(en, found)}. Bağlantıyı kaldırıp düz yazı olarak bırakın.`;
  if (reason === 'formula' && found?.total)
    return en
      ? `This file contains a formula that cannot be used: ${cellList(en, found)}. Delete it or type its result.`
      : `Bu dosyada kullanılamayan bir formül var: ${cellList(en, found)}. Formülü silin ya da sonucunu yazın.`;
  return en
    ? 'The XLSX file is unreadable or contains unsupported active content.'
    : 'XLSX dosyası okunamadı veya desteklenmeyen etkin içerik taşıyor.';
}
// `reason` is a fixed rule name for the server log. It never carries file content.
// The response also says whether the file itself is unreadable, and for a link or a
// formula in which cells it was found. The address of a link is never reported.
const invalid = (en, reason = 'package', found) =>
  Object.assign(new Error(message(en, reason, found)), {
    status: 422,
    code: 'EURO_INVALID_XLSX',
    reason,
    extra: {
      problem: reason === 'package' ? 'corrupt' : 'content',
      ...(found?.total && { reason, cells: found.cells, total: found.total }),
    },
  });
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
const cellRef = (value) => (/^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/.test(value) ? value : null);

function contentTypes(root, parts) {
  if (root.name !== 'types:Types') throw invalid(false, 'content-type');
  const inert = unusedOleDefault(root, parts);
  const overrides = new Map();
  const defaults = new Set();
  for (const row of children(root)) {
    const type = attribute(row, 'ContentType');
    if (!type || (activePart.test(type) && !inert(row)) || children(row).length) throw invalid(false, 'content-type');
    if (row.name === 'types:Default') {
      const ext = attribute(row, 'Extension')?.toLowerCase();
      if (!ext || defaults.has(ext)) throw invalid(false, 'content-type');
      defaults.add(ext);
    } else {
      const name = attribute(row, 'PartName');
      if (row.name !== 'types:Override' || !name?.startsWith('/') || overrides.has(name) || activePart.test(name))
        throw invalid(false, 'content-type');
      if (type.endsWith('.main+xml') && name !== '/' + workbook) throw invalid(false, 'content-type');
      overrides.set(name, type);
    }
  }
  if (overrides.get('/' + workbook) !== mainType + 'sheet.main+xml') throw invalid(false, 'content-type');
  return overrides;
}

// `outside` collects the web and email links of a worksheet. They are rejected like
// every other external target, but only after the cells that carry them are known.
function relationships(pkg, part, root, outside) {
  if (root.name !== 'rels:Relationships' || posix.basename(posix.dirname(part)) !== '_rels')
    throw invalid(false, 'relationship');
  const base = posix.dirname(posix.dirname(part));
  const links = new Map();
  for (const row of children(root)) {
    const id = attribute(row, 'Id');
    const type = attribute(row, 'Type');
    const target = attribute(row, 'Target');
    const link = outside && attribute(row, 'TargetMode') === 'External' && /\/hyperlink$/.test(type);
    if (
      row.name !== 'rels:Relationship' ||
      children(row).length ||
      !id ||
      links.has(id) ||
      !type ||
      activePart.test(type) ||
      /\/(?:package|control|aFChunk|subDocument)$/i.test(type) ||
      !target ||
      (!link && ((attribute(row, 'TargetMode') ?? 'Internal') !== 'Internal' || unsafePath.test(target)))
    )
      throw invalid(false, 'relationship');
    if (link) {
      outside.add(id);
      links.set(id, {});
      continue;
    }
    const path = decodeURIComponent(target);
    if (unsafePath.test(path) || path !== path.trim()) throw invalid(false, 'relationship');
    const name = path.startsWith('/') ? posix.normalize(path.slice(1)) : posix.join(base, path);
    if (name.startsWith('../') || name.endsWith('/') || !pkg.byName.has(name)) throw invalid(false, 'relationship');
    const prefix = relBases.find((value) => type.startsWith(value));
    links.set(id, { kind: prefix && type.slice(prefix.length), name });
  }
  return links;
}

// The shared namespace resolver labels spreadsheet elements "foreign".
// Check the actual root binding for both strict and transitional workbooks.
function spreadsheetRoot(xml, root, expected) {
  if (root.name !== 'foreign:' + expected) throw invalid(false, expected);
  const tag = xml.replace(/<!--[\s\S]*?-->/g, '').match(/<([\w.-]+:)?[\w.-]+\b([^<>]*)>/);
  if (!tag) throw invalid(false, expected);
  const binding = tag[1] ? 'xmlns:' + tag[1].slice(0, -1) : 'xmlns';
  for (const [, name, value] of tag[2].matchAll(/([\w.:-]+)\s*=\s*("[^"]*"|'[^']*')/g)) {
    if (name === binding && sheetNamespaces.includes(value.slice(1, -1))) return;
  }
  throw invalid(false, expected);
}

// Inspect formula nodes only. Ordinary values, including strings beginning
// with "=" and quoted text in formulas, are data and are never evaluated.
const unsafeFunction =
  /\b(?:WEBSERVICE|IMAGE|HYPERLINK|RTD|DDE|CALL|EXEC|REGISTER(?:\.ID)?|RUN|EVALUATE|GET\.(?:CELL|WORKBOOK)|SQL\.REQUEST)\s*\(/i;
const externalReference = /\||(?:^|\W)\[\d+\]|\[[^[\]]+\.(?:xls\w*|csv|ods)\]/i;
const activeElement =
  /^(?:oleObjects?|controls?|externalReferences?|externalBook|ddeLink|oleLink|webExtensions?|script|fmlaMacro|macrosheet)$/i;
function unsafeFormula(value) {
  const formula = value.replace(/"[^"]*"/g, '');
  return unsafeFunction.test(formula) || externalReference.test(formula);
}

// `rejected` receives the cell of every formula that is not accepted, or null outside a cell.
function inspectContent(node, rejected, cell = null) {
  if (node.name === '#text') return;
  if (node.name === 'foreign:c') cell = cellRef(attribute(node, 'r'));
  const local = node.name.slice(node.name.indexOf(':') + 1);
  if (
    activeElement.test(local) ||
    attribute(node, 'macro') ||
    /^(?:1|true)$/i.test(attribute(node, 'vbProcedure')) ||
    /^(?:1|true)$/i.test(attribute(node, 'xlm')) ||
    (local === 'definedName' && /^(?:_xlnm\.)?auto_(?:open|close)$/i.test(attribute(node, 'name')))
  )
    throw invalid(false, 'active-element');
  for (const [name, value] of node.attrs) {
    if (/(?:^|:)src$/i.test(name) && /^(?:[a-z]+:|[\\/])/i.test(value.trim())) throw invalid(false, 'active-element');
  }
  if (
    (/^(?:f|definedName|formula[12]?|calculatedColumnFormula|totalsRowFormula)$/i.test(local) &&
      unsafeFormula(elementText(node))) ||
    (attribute(node, 'formula') && unsafeFormula(attribute(node, 'formula')))
  )
    rejected.push(cell);
  for (const child of node.children) inspectContent(child, rejected, cell);
}

function workbookSheets(xml, root) {
  spreadsheetRoot(xml, root, 'workbook');
  const lists = children(root).filter((node) => node.name === 'foreign:sheets');
  if (lists.length !== 1) throw invalid(false, 'workbook');
  const ids = new Set();
  return children(lists[0]).map((sheet) => {
    const id = attribute(sheet, 'sheetId');
    if (sheet.name !== 'foreign:sheet' || !attribute(sheet, 'name') || !/^[1-9]\d*$/.test(id) || ids.has(id))
      throw invalid(false, 'workbook');
    ids.add(id);
    return { id: attribute(sheet, 'r:id'), name: attribute(sheet, 'name') };
  });
}

// The cells of a worksheet that carry a link with a relationship, by relationship id.
const cellLinks = (root) =>
  children(root)
    .filter((node) => node.name === 'foreign:hyperlinks')
    .flatMap(children)
    .filter((node) => attribute(node, 'r:id'))
    .map((node) => ({ id: attribute(node, 'r:id'), ref: cellRef(attribute(node, 'ref')) }));

function inspect(bytes) {
  const pkg = openDocxParts(bytes);
  const sheets = new Map();
  const formulas = new Map();
  const outside = new Map();
  let types, sheetIds, sheetLinks, main;
  for (const [part, entry] of pkg.byName) {
    if (part.length > 512 || unsafePath.test(part) || activePart.test(part) || /^(?:word|ppt)\//i.test(part))
      throw invalid(false, 'part');
    if (!/\.(?:xml|rels|vml)$/i.test(part)) {
      if (
        !(part.endsWith('/') && !entry.size) &&
        !/\.(?:png|jpe?g|gif|bmp|tiff?|wmf|emf)$/i.test(part) &&
        !/^xl\/printerSettings\/printerSettings\d+\.bin$/.test(part)
      )
        throw invalid(false, 'part');
      pkg.read(part, Math.max(1, entry.size));
      continue;
    }
    const xml = pkg.readSourceXml(part);
    if (/<!\[CDATA\[/.test(xml)) throw invalid(false, 'xml');
    const roots = readDocxXml(xml).filter((node) => node.name !== '#text');
    if (roots.length !== 1) throw invalid(false, 'xml');
    const [root] = roots;
    if (part === '[Content_Types].xml') types = contentTypes(root, [...pkg.byName.keys()]);
    else if (/\.rels$/i.test(part)) {
      const sheet = /^xl\/worksheets\/_rels\/([^/]+\.xml)\.rels$/.exec(part)?.[1];
      const found = sheet && new Set();
      const links = relationships(pkg, part, root, found);
      if (found?.size) outside.set('xl/worksheets/' + sheet, found);
      if (part === '_rels/.rels') {
        const docs = [...links.values()].filter((link) => link.kind === 'officeDocument');
        main = docs.length === 1 && docs[0].name === workbook;
      }
      if (part === 'xl/_rels/workbook.xml.rels') sheetLinks = links;
    } else {
      const rejected = [];
      inspectContent(root, rejected);
      if (rejected.length) formulas.set(part, rejected);
      if (part === workbook) sheetIds = workbookSheets(xml, root);
      else if (part.startsWith('xl/worksheets/') && part.endsWith('.xml')) {
        spreadsheetRoot(xml, root, 'worksheet');
        if (children(root).filter((node) => node.name === 'foreign:sheetData').length !== 1)
          throw invalid(false, 'worksheet');
        sheets.set(part, cellLinks(root));
      }
    }
  }
  if (!main || !types || !sheetIds?.length || !sheetLinks) throw invalid(false, 'workbook');
  const linked = { cells: [], total: 0 };
  const calculated = { cells: [], total: 0 };
  const add = (found, sheet, refs) => {
    for (const ref of refs.filter(Boolean)) {
      if (found.total++ < LISTED_CELLS) found.cells.push({ sheet: sheet.slice(0, 31), ref });
    }
  };
  for (const { id, name } of sheetIds) {
    const link = sheetLinks.get(id);
    const links = sheets.get(link?.name);
    if (
      link?.kind !== 'worksheet' ||
      !sheets.delete(link.name) ||
      types.get('/' + link.name) !== mainType + 'worksheet+xml'
    )
      throw invalid(false, 'workbook');
    const ids = outside.get(link.name);
    if (ids)
      add(
        linked,
        name,
        links.map((cell) => ids.has(cell.id) && cell.ref),
      );
    add(calculated, name, formulas.get(link.name) ?? []);
  }
  // A link that no cell uses keeps the general rule name.
  if (outside.size) throw linked.total ? invalid(false, 'hyperlink', linked) : invalid(false, 'relationship');
  if (formulas.size) throw invalid(false, 'formula', calculated);
}

if (workerData?.freeSpreadsheet) {
  try {
    const { buffer, byteOffset, byteLength } = workerData.bytes;
    inspect(Buffer.from(buffer, byteOffset, byteLength));
    parentPort.postMessage({ valid: true });
  } catch (error) {
    const { cells, total } = error.extra ?? {};
    parentPort.postMessage({ limit: error.status === 413, reason: error.reason, found: cells && { cells, total } });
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
    if (!result.valid) throw invalid(en, result.reason, result.found);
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
