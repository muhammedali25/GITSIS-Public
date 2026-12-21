import { readZipEntries } from './zipUtil.js';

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
  const all = workbook.worksheets;
  const sheets = all.slice(0, MAX_PREVIEW_SHEETS).map((ws) => {
    const totalRows = ws.rowCount;
    const rows = [];
    let widest = 0;
    for (let rowNumber = 1; rowNumber <= Math.min(totalRows, MAX_PREVIEW_ROWS); rowNumber++) {
      const row = ws.findRow(rowNumber);
      const width = Math.min(row?.cellCount ?? 0, MAX_PREVIEW_COLS);
      const cells = Array.from({ length: width }, (_, index) => cellText(row.findCell(index + 1)?.value));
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
  return { sheets, truncatedSheets: all.length > MAX_PREVIEW_SHEETS, totalSheets: all.length };
}

function text(workbook, maxTextChars, _maxResultBytes, sheets) {
  const parts = [];
  let size = 0;
  const append = (line) => {
    size += line.length + (size > 0 ? 1 : 0);
    if (size > maxTextChars) throw limitError();
    if (!sheets) parts.push(line);
  };
  for (const ws of workbook.worksheets) {
    append(`# ${sheets ? ws.name.replace(/\r\n/g, '\n') : ws.name}`);
    const rows = [];
    ws.eachRow((row) => {
      const cells = Array.from({ length: row.cellCount }, (_, index) => {
        const value = cellText(row.findCell(index + 1)?.value);
        return sheets ? value.replace(/\r\n/g, '\n') : value;
      });
      const length = cells.reduce((n, v) => n + v.length, Math.max(0, cells.length - 1));
      if (size + length > maxTextChars) throw limitError();
      // Keep real cell boundaries for test revisions. An instruction may itself
      // contain tabs or newlines. Do not use the truncated file-preview grid.
      if (sheets) rows.push({ start: size + 1, cells });
      append(cells.join('\t'));
    });
    if (sheets) sheets.push(rows);
    append('');
  }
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
      const value = parseRequirementTable(
        { originalname: 'table' + ext, buffer: input.subarray(split + 1) },
        sheetName,
        { headerRow, encoding, delimiter, ...(reimport === true ? { maxRows: 5000, maxBytes: maxResultBytes } : {}) },
      );
      const response = JSON.stringify({ ok: true, value });
      return Buffer.byteLength(response) > maxResultBytes ? { error: 'limit' } : response;
    } catch (error) {
      if (error.status !== 400 && error.status !== 413) return { error: 'invalid' };
      return { error: 'table', code: error.code, message: error.message, status: error.status };
    }
  }
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  try {
    const buffer = await readInput(maxInputBytes);
    const entries = readZipEntries(buffer, { maxEntries, maxTotalBytes: maxExpandedBytes });
    // Verify actual expansion and integrity one entry at a time before ExcelJS loads the ZIP.
    for (const entry of entries) entry.read(Math.max(1, entry.size));
    await workbook.xlsx.load(buffer);
  } catch (error) {
    return { error: error?.status === 413 ? 'limit' : 'invalid' };
  }

  try {
    const handlers = {
      preview,
      text,
      trace,
      'trace-import': (...args) => trace(...args, true),
      'test-revision': (...args) => text(...args, []),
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
