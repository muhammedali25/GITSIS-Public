import { readZipEntries } from './zipUtil.js';
import { excelJsInput } from './xlsxNamespace.js';
import { isCoverSheet } from './importCover.js';
import { requirementXlsxStructure, xlsxStructure } from './xlsxStructure.js';
import { appendixImages, hidden, restrictedBook, visibleValue, workbookProjection } from './xlsxIngestionRich.js';

const MAX_PREVIEW_SHEETS = 12;
const MAX_PREVIEW_ROWS = 300;
const MAX_PREVIEW_COLS = 40;
const limitError = () => Object.assign(new Error('XLSX limit'), { status: 413 });

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().replace(/T00:00:00\.000Z$/, '');
  if (typeof value === 'object') {
    if (value.result != null) return cellText(value.result);
    if (value.formula) return '=' + value.formula;
    if (value.sharedFormula) return '=' + value.sharedFormula;
    if ('error' in value) return String(value.error);
    if (Array.isArray(value.richText)) return value.richText.map((t) => t.text).join('');
    if ('text' in value) return String(value.text);
    if ('hyperlink' in value) return String(value.hyperlink);
    return '';
  }
  return String(value);
}

function preview(workbook, _maxTextChars, maxResultBytes) {
  let bytes = 0;
  const all = workbook.worksheets.filter((ws) => ws.state === 'visible');
  const restricted = restrictedBook(workbook);
  const previewSheets = all.slice(0, MAX_PREVIEW_SHEETS);
  const sheets = previewSheets.map((ws) => {
    const totalRows = ws.rowCount;
    const rows = [];
    let widest = 0;
    for (let rowNumber = 1; rowNumber <= Math.min(totalRows, MAX_PREVIEW_ROWS); rowNumber++) {
      const row = ws.findRow(rowNumber);
      const width = Math.min(row?.cellCount ?? 0, MAX_PREVIEW_COLS);
      const cells = Array.from({ length: width }, (_, index) => cellText(visibleValue(ws, row, index + 1, restricted)));
      for (const cell of cells) bytes += Buffer.byteLength(cell);
      if (bytes > maxResultBytes) throw limitError();
      widest = Math.max(widest, width);
      rows.push(cells);
    }
    for (const row of rows) while (row.length < widest) row.push('');
    return {
      name: ws.name,
      rows,
      totalRows,
      truncatedRows: totalRows > MAX_PREVIEW_ROWS,
      truncatedCols: ws.columnCount > MAX_PREVIEW_COLS,
    };
  });
  return {
    sheets,
    truncatedSheets: all.length > MAX_PREVIEW_SHEETS,
    totalSheets: all.length,
    structure: xlsxStructure(previewSheets),
  };
}

function text(workbook, maxTextChars, _maxResultBytes, sheets, report, revision, projection) {
  const parts = [];
  let size = 0;
  const append = (line) => {
    size += line.length + (size > 0 ? 1 : 0);
    if (size > maxTextChars) throw limitError();
    if (!sheets) parts.push(line);
  };
  const restricted = restrictedBook(workbook);
  const worksheets = workbook.worksheets.filter((ws) => ws.state === 'visible');
  if (report) report.hidden = workbook.worksheets.length - worksheets.length;
  const imported = [];
  for (const ws of worksheets) {
    const start = size ? size + 1 : 0;
    append('# ' + ws.name.replace(/\r\n/g, '\n'));
    const rows = [];
    const drawings = appendixImages(ws);
    const numbers = new Set(drawings.keys());
    ws.eachRow((row) => {
      if (!hidden(row)) numbers.add(row.number);
    });
    for (const number of [...numbers].sort((a, b) => a - b)) {
      const row = ws.findRow(number);
      const pictures = drawings.get(number) || [];
      const cells = Array.from({ length: row?.cellCount || 0 }, (_, index) =>
        cellText(visibleValue(ws, row, index + 1, restricted)).replace(/\r\n/g, '\n'),
      );
      const length = cells.reduce((n, v) => n + v.length, Math.max(0, cells.length - 1));
      if (size + length > maxTextChars) throw limitError();
      // Keep real cell boundaries for test revisions. An instruction may itself
      // contain tabs or newlines. Do not use the truncated file-preview grid.
      const line = cells.join('\t');
      const offset = size + 1;
      if (sheets && row?.hasValues) rows.push({ start: offset, cells });
      append(pictures.length && !line.trim() ? '[Görsel]' : line);
      if (projection && rows.length <= 1000) rows.push({ number, start: offset, end: size, cells, pictures });
    }
    // Retain absolute text positions even when the cover sheet is omitted.
    const cover = worksheets.length > 1 && isCoverSheet(ws.name);
    if (projection && !cover) projection.add(ws, start, size, rows);
    if (sheets && !cover) sheets.push(rows);
    if (revision && !cover) imported.push(ws);
    if (report) {
      if (cover) report.covers++;
      else {
        report.names.push(ws.name);
        imported.push(ws);
      }
    }
    append('');
  }
  if (report) report.structure = xlsxStructure(imported);
  if (revision) return { tables: sheets, structure: xlsxStructure(imported) };
  if (projection) return projection.finish(parts.join('\n'));
  return sheets ?? parts.join('\n');
}

function trace(workbook, _maxTextChars, maxResultBytes, forImport = false) {
  let bytes = 0;
  const worksheet = workbook.getWorksheet('Traceability Matrix') || workbook.worksheets[0];
  if (!worksheet) return { error: 'no-sheet' };
  const rows = [];
  const missingCodes = [];
  const header = worksheet.findRow(1);
  const rationaleColumn = header?.findCell(11)?.value === 'Yaşam Döngüsü Durumu' ? 12 : 11;
  let invalidCount = 0;
  let skippedUnlinked = 0;
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const getCellValue = (index) => {
      const value = row.findCell(index)?.value;
      if (value && typeof value === 'object' && (value.formula || value.sharedFormula) && value.result == null)
        throw Object.assign(new Error('Value required'), { status: 422 });
      return cellText(value).trim();
    };
    const reqTextId = getCellValue(1);
    const testTextId = getCellValue(6);
    if (reqTextId && testTextId) {
      if (invalidCount) return;
      const item = { reqTextId, testTextId, linkType: getCellValue(8) };
      if (forImport) item.rowNumber = rowNumber;
      bytes += Buffer.byteLength(JSON.stringify(item)) + 1;
      if (bytes > maxResultBytes) throw limitError();
      rows.push(item);
    } else if (forImport) {
      const linkType = getCellValue(8);
      // Matris çıktısında bağı olmayan gereksinimler J sütununda 0% taşır.
      if (
        reqTextId &&
        !linkType &&
        !getCellValue(7) &&
        !getCellValue(9) &&
        getCellValue(10) === '0%' &&
        !getCellValue(rationaleColumn)
      ) {
        skippedUnlinked++;
        return;
      }
      if (!reqTextId && !testTextId && !linkType && !row.values.some((v) => cellText(v).trim())) return;
      // Tek eksik kod tüm işlemi durdurur. Geçerli bağları ana sürece taşımaya gerek yok.
      if (!invalidCount) rows.length = 0;
      invalidCount++;
      if (missingCodes.length < 100) {
        missingCodes.push({ row: rowNumber, requirement: !reqTextId, test: !testTextId });
      }
    }
  });
  if (forImport) return { rows, missingCodes, invalidCount, skippedUnlinked };
  return { rows };
}

async function readInput(maxInputBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > maxInputBytes) throw limitError();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function run(mode, [maxInputBytes, maxExpandedBytes, maxEntries, maxResultBytes, maxTextChars]) {
  if (mode === 'requirement-table') {
    const input = await readInput(maxInputBytes);
    const split = input.indexOf(10);
    if (split < 0 || split > 1024) return { error: 'invalid' };
    const { ext, sheetName, headerRow, encoding, delimiter, reimport } = JSON.parse(
      input.subarray(0, split).toString('utf8'),
    );
    const { parseRequirementTable } = await import('./requirementTable.js');
    try {
      const buffer = input.subarray(split + 1);
      const value = parseRequirementTable({ originalname: 'table' + ext, buffer }, sheetName, {
        headerRow,
        encoding,
        delimiter,
        ...(reimport === true ? { maxRows: 5000, maxBytes: maxResultBytes } : {}),
      });
      if (ext.toLowerCase() === '.xlsx') value.structure = requirementXlsxStructure(buffer, value.sheets.length);
      const response = JSON.stringify({ ok: true, value });
      return Buffer.byteLength(response) > maxResultBytes ? { error: 'limit' } : response;
    } catch (error) {
      if (error.status !== 400 && error.status !== 413) return { error: 'invalid' };
      return { error: 'table', code: error.code, message: error.message, status: error.status };
    }
  }
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  let blockPictures = false;
  try {
    const buffer = await readInput(maxInputBytes);
    const entries = readZipEntries(buffer, { maxEntries, maxTotalBytes: maxExpandedBytes });
    // Verify actual expansion and integrity one entry at a time before ExcelJS loads the ZIP.
    for (const entry of entries) {
      const data = entry.read(Math.max(1, entry.size));
      // ExcelJS drops non-visual drawing flags. Do not guess which media
      // part a hidden object refers to, or unhide default-hidden rows.
      if (
        /^xl\/drawings\/[^/]+\.xml$/.test(entry.name) &&
        /(?:\shidden\s*=\s*["'](?:1|true)["']|<(?:[\w.-]+:)?srcRect\b[^>]*\s[tlbr]\s*=)/i.test(data.toString())
      )
        blockPictures = true;
      if (
        /^xl\/worksheets\/[^/]+\.xml$/.test(entry.name) &&
        /\szeroHeight\s*=\s*["'](?:1|true)["']/i.test(data.toString())
      )
        throw new Error('Unavailable row visibility');
    }
    await workbook.xlsx.load(excelJsInput(buffer, entries));
  } catch (error) {
    return { error: error?.status === 413 ? 'limit' : 'invalid' };
  }

  try {
    const handlers = {
      preview,
      structure: (book) => xlsxStructure(book.worksheets),
      'rich-source': (...args) => text(...args, null, null, false, workbookProjection(workbook, false, blockPictures)),
      'rich-material': (...args) => text(...args, null, null, false, workbookProjection(workbook, true, blockPictures)),
      text,
      trace,
      'trace-import': (...args) => trace(...args, true),
      'test-revision': (...args) => text(...args, []),
      'test-revision-preview': (...args) => text(...args, [], null, true),
      'test-import': (...args) => {
        const report = { names: [], hidden: 0, covers: 0 };
        return { report, tables: text(...args, [], report) };
      },
    };
    const response = JSON.stringify({ ok: true, value: handlers[mode](workbook, maxTextChars, maxResultBytes) });
    if (Buffer.byteLength(response) > maxResultBytes) throw limitError();
    return response;
  } catch (error) {
    if (error?.status === 422) return { error: 'invalid' };
    if (error?.status !== 413) throw error;
    return { error: 'limit' };
  }
}

const [mode, ...args] = process.argv.slice(2);
const result = await run(mode, args.map(Number));
process.stdout.write(typeof result === 'string' ? result : JSON.stringify(result));
