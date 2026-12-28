import path from 'node:path';
import * as XLSX from 'xlsx';
import { cleanHeader, detectHeaderRow, roleOfHeader } from './importColumns.js';
import { createZip, readZipEntries } from './zipUtil.js';
import { csvSheet } from './requirementCsv.js';
import { isCoverSheet } from './importCover.js';

const MAX_ROWS = 2000;
const MAX_COLUMNS = 64;
const bad = (code, message, status = 400) => Object.assign(new Error(message), { code, status });

function checkedWorkbook(buffer) {
  try {
    const entries = readZipEntries(buffer, { maxEntries: 2000, maxTotalBytes: 50 * 1024 * 1024 });
    const names = new Set(entries.map((entry) => entry.name));
    if (names.size !== entries.length || !names.has('xl/workbook.xml')) throw new Error();
    // Parse only the directory members that passed size and integrity checks.
    return createZip(entries.map((entry) => ({ name: entry.name, data: entry.read(Math.max(1, entry.size)) })));
  } catch (error) {
    if (error.status === 413) throw bad('IMPORT_TABLE_LIMIT', 'Excel arşivinin açılma sınırı aşıldı.', 413);
    throw bad('INVALID_FORMAT', 'Geçerli ve şifresiz bir XLSX çalışma kitabı seçin.');
  }
}

const colLetter = (c) => XLSX.utils.encode_col(c);
const cellText = (value) => String(value ?? '').trim();
const SCAN_COLUMNS = 200;
const SHEET_PROBE = 12;

function sheetMatrix(sheet, rowLimit, probe = false) {
  const fullRange = sheet['!fullref'] || sheet['!ref'];
  if (!fullRange) return { matrix: [], range: null };
  const range = XLSX.utils.decode_range(fullRange);
  const observed = sheet['!data'] || [];
  range.e.r = Math.max(range.e.r, observed.length - 1);
  for (let r = 0; r < Math.min(observed.length, rowLimit); r++)
    range.e.c = Math.max(range.e.c, (observed[r]?.length || 0) - 1);
  if (!probe && (range.e.r >= rowLimit || range.e.c >= SCAN_COLUMNS))
    throw bad(
      'IMPORT_TABLE_LIMIT',
      'Sayfanın kullanılan aralığı çok büyük. Kullanılmayan satır ve sütunları kaldırın.',
    );
  const height = Math.min(range.e.r + 1, rowLimit);
  const width = Math.min(range.e.c + 1, SCAN_COLUMNS);
  const matrix = Array.from({ length: height }, (_, r) => {
    const cells = sheet['!data']?.[r] || [];
    return Array.from({ length: Math.min(cells.length, width) }, (_, c) => {
      const cell = cells[c];
      if (!cell) return '';
      if (!probe && (cell.f || cell.F || cell.t === 'e'))
        throw bad(
          'IMPORT_CELL_VALUE',
          `Satır ${r + 1}, sütun ${colLetter(c)}: formülü veya hatayı düzeltip değeri yapıştırın.`,
        );
      if (!probe && cell.t === 'n' && Number.isInteger(cell.v) && Math.abs(cell.v) >= 1e15)
        throw bad(
          'IMPORT_NUMERIC_ID',
          `Satır ${r + 1}, sütun ${colLetter(c)}: uzun sayıyı kaynaktan metin olarak aktarın.`,
        );
      if (cell.v instanceof Date) return cell.v.toISOString().replace(/T00:00:00\.000Z$/, '');
      if (cell.t === 'n' && /^0+$/.test(cell.z || '')) return XLSX.utils.format_cell(cell);
      return cell.t === 'n' ? cell.v : cellText(cell.v);
    });
  });
  let expanded = 0;
  for (const merge of sheet['!merges'] || []) {
    const { r, c } = merge.s;
    const value = matrix[r]?.[c];
    if (value === '' || value == null || merge.e.r <= r) continue;
    const end = Math.min(merge.e.r, height - 1);
    expanded += end - r;
    if (expanded > height * width) throw bad('IMPORT_TABLE_LIMIT', 'Birleştirilmiş hücre sınırı aşıldı.');
    for (let i = r + 1; i <= end; i++) matrix[i][c] = value;
  }
  return { matrix, range };
}

/**
 * Tabloyu okur. Baslik satiri otomatik bulunur (ustte baslik/aciklama satirlari, birlesik
 * hucreler olabilir); `options.headerRow` (1-tabanli) ile elle verilebilir. Sayfa verilmezse
 * baslik tanima puani en yuksek sayfa secilir ("Kilavuz" gibi veri olmayan sayfalar atlanir).
 */
export function parseRequirementTable(file, sheetName, options = {}) {
  if (!file?.buffer?.length) throw bad('FILE_REQUIRED', 'Bir dosya seçin.');
  // 2b-2: gorunum Excel'i (viewExport.js) daha buyuk tavanlarla okunur; varsayilanlar degismez.
  const maxRows = Number.isInteger(options.maxRows) ? options.maxRows : MAX_ROWS;
  const maxBytes = Number.isInteger(options.maxBytes) ? options.maxBytes : 2 * 1024 * 1024;
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!['.csv', '.xls', '.xlsx'].includes(ext)) throw bad('INVALID_FILE_TYPE', 'Bir XLS, XLSX veya CSV dosyası seçin.');
  let workbook;
  let encoding;
  let delimiter;
  if (ext === '.csv') {
    const csv = csvSheet(file.buffer, {
      maxRows: maxRows + 60,
      maxColumns: SCAN_COLUMNS,
      encoding: options.encoding,
      delimiter: options.delimiter,
    });
    workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(csv.rows, { dense: true }), 'Sheet1');
    encoding = csv.encoding;
    delimiter = csv.delimiter;
  } else {
    const xlsx = ext === '.xlsx';
    if (!xlsx && file.buffer.subarray(0, 8).toString('hex') !== 'd0cf11e0a1b11ae1')
      throw bad('INVALID_FORMAT', 'Geçerli bir XLS çalışma kitabı seçin.');
    const source = xlsx ? checkedWorkbook(file.buffer) : file.buffer;
    try {
      workbook = XLSX.read(source, {
        type: 'buffer',
        raw: true,
        cellDates: true,
        cellNF: true,
        sheetRows: maxRows + 60,
        dense: true,
        bookVBA: false,
      });
    } catch {
      throw bad('INVALID_FORMAT', 'Dosya okunamadı. Geçerli ve şifresiz bir tablo seçin.');
    }
  }
  // Sayfa ozetleri (ilk SHEET_PROBE sayfa): baslik satiri tahmini + veri satiri sayisi + tanima puani.
  const sheetInfo = workbook.SheetNames.slice(0, SHEET_PROBE).map((name) => {
    const { matrix, range } = sheetMatrix(workbook.Sheets[name], 100, true);
    if (!matrix.length) return { name, rows: 0, headerRow: 1, score: -1, recognized: 0 };
    const det = detectHeaderRow(matrix);
    const headerCells = (matrix[det.index] || []).map(cleanHeader).filter(Boolean);
    const recognized = headerCells.filter((h) => roleOfHeader(h)).length;
    const rows = matrix.slice(det.index + 1).filter((r) => r.some((c) => cellText(c))).length;
    return {
      name,
      rows,
      sampled: range.e.r + 1 > matrix.length,
      headerRow: det.index + 1,
      recognized,
      score: rows ? recognized * 10 + Math.min(rows, 50) : -1,
    };
  });
  // Sayfa secimi: verilmediyse ILK anlamli sayfa (basligi taninan + veri satiri olan); hicbiri tanimiyorsa
  // en yuksek puanli sayfa. ("Kapak"/"Kilavuz" gibi veri olmayan sayfalar boylece atlanir.)
  const dataSheets = sheetInfo.filter((x) => !isCoverSheet(x.name));
  const choices = dataSheets.length ? dataSheets : sheetInfo;
  const firstUseful = choices.find((x) => x.recognized >= 1 && x.rows >= 1);
  const chosen =
    sheetName ||
    firstUseful?.name ||
    [...choices].sort(
      (a, b) => b.score - a.score || workbook.SheetNames.indexOf(a.name) - workbook.SheetNames.indexOf(b.name),
    )[0]?.name ||
    workbook.SheetNames[0];
  if (!workbook.SheetNames.includes(chosen)) throw bad('WORKSHEET_NOT_FOUND', 'Çalışma sayfası bulunamadı.');
  const sheet = workbook.Sheets[chosen];
  const { matrix, range } = sheetMatrix(sheet, maxRows + 60);
  if (!range || !matrix.length) throw bad('FILE_EMPTY', 'Tablo boş.');
  const detected = detectHeaderRow(matrix);
  const requestedHeader = Number(options.headerRow);
  const manual = options.headerRow != null && options.headerRow !== '';
  if (manual && (!Number.isInteger(requestedHeader) || requestedHeader < 1 || requestedHeader > matrix.length))
    throw bad('IMPORT_HEADER_ROW', 'Başlık satırı sayfanın kullanılan aralığında olmalıdır.');
  const headerIndex = manual ? requestedHeader - 1 : detected.index;
  if (range.e.r - headerIndex > maxRows)
    throw bad('IMPORT_TABLE_LIMIT', `En fazla ${maxRows} veri satırı içe alınabilir.`);
  const width = matrix.reduce((m, row) => Math.max(m, row.length), 0);
  const headerCells = Array.from({ length: width }, (_, c) => cleanHeader(cellText(matrix[headerIndex]?.[c])));
  const dataRows = matrix.slice(headerIndex + 1);
  // Bos baslikli ve tamamen bos kolonlar (sondaki bicimli bos sutunlar dahil) atilir.
  const keep = [];
  for (let c = 0; c < width; c++) {
    if (headerCells[c] || dataRows.some((row) => cellText(row[c]))) keep.push(c);
  }
  if (keep.length > MAX_COLUMNS) throw bad('IMPORT_TABLE_LIMIT', `En fazla ${MAX_COLUMNS} dolu sütun içe alınabilir.`);
  if (!keep.length) throw bad('FILE_EMPTY', 'Tablo boş.');
  const labels = keep.map((c) => headerCells[c] || `Kolon ${colLetter(c)}`);
  const key = (label) => label.normalize('NFC').toLocaleLowerCase('tr');
  const reserved = new Set(labels.map(key));
  const seen = new Set();
  const headers = labels.map((base) => {
    let label = base;
    if (seen.has(key(base))) {
      let suffix = 2;
      do {
        label = `${base} (${suffix++})`;
      } while (reserved.has(key(label)) || seen.has(key(label)));
    }
    seen.add(key(label));
    return label;
  });
  const rows = dataRows
    .map((values, index) => {
      const number = headerIndex + index + 2;
      const numericColumns = keep.flatMap((c, column) => (typeof values[c] === 'number' ? [column] : []));
      return {
        number,
        cells: keep.map((c) => cellText(values[c])),
        ...(numericColumns.length ? { numericColumns } : {}),
      };
    })
    .filter((row) => row.cells.some(Boolean));
  if (!rows.length) throw bad('FILE_EMPTY', 'Tabloda veri satırı yok.');
  let bytes = 2;
  for (const row of rows) {
    if (row.cells.some((v) => v.length > 50000)) throw bad('IMPORT_TABLE_LIMIT', 'Hücre metni sınırı aşıldı.');
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (bytes - 1 > maxBytes) throw bad('IMPORT_TABLE_LIMIT', 'Tablo metin boyutu sınırı aşıldı.');
  }
  return {
    ...(encoding ? { encoding, delimiter } : {}),
    sheetName: chosen,
    sheets: workbook.SheetNames,
    sheetInfo: sheetInfo.map(({ name, rows: n, headerRow, sampled }) => ({ name, rows: n, headerRow, sampled })),
    headerRow: headerIndex + 1,
    detectedHeaderRow: detected.index + 1,
    headers,
    rows,
  };
}
