import { createZip } from './zipUtil.js';
import { checkWellFormed } from './xmlCheck.js';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rootOf = (path) => {
  if (path === 'xl/workbook.xml') return 'workbook';
  if (path === 'xl/styles.xml') return 'styleSheet';
  if (path === 'xl/sharedStrings.xml') return 'sst';
  return /^xl\/worksheets\/sheet\d+\.xml$/.test(path) ? 'worksheet' : null;
};

// ExcelJS 3 matches literal tag names. Open XML SDK writers can use the
// equivalent x: prefix. Only convert homogeneous SpreadsheetML parts in the
// already size-checked worker input. No edits to stored files or relationships.
function unprefix(bytes, root) {
  const xml = bytes.toString('utf8');
  const declaration = 'xmlns:x="' + main + '"';
  if (
    !xml.includes(declaration) ||
    xml.includes('\uFFFD') ||
    xml.includes('<!') ||
    /<\?(?!xml\s)|\sxmlns\s*=|<(?!\/?x:|[?])\/?[A-Za-z_][\w.-]*(?=[\s/>])/.test(xml) ||
    xml.match(/\sxmlns:x\s*=/g)?.length !== 1
  )
    return null;
  const start = xml.indexOf('<x:' + root);
  if (start < 0 || !xml.slice(start, xml.indexOf('>', start)).includes(declaration)) return null;
  const checked = checkWellFormed(xml);
  if (!checked.ok || checked.root !== 'x:' + root) return null;
  return xml.replace(declaration, 'xmlns="' + main + '"').replace(/<(\/?)x:/g, '<$1');
}

export function excelJsInput(buffer, entries) {
  const book = entries.find((e) => e.name === 'xl/workbook.xml');
  if (!book || !unprefix(book.read(Math.max(1, book.size)), 'workbook')) return buffer;
  const parts = [];
  for (const entry of entries) {
    const data = entry.read(Math.max(1, entry.size));
    const root = rootOf(entry.name);
    const normal = root && unprefix(data, root);
    parts.push({ name: entry.name, data: normal ? Buffer.from(normal) : data });
  }
  return createZip(parts);
}
