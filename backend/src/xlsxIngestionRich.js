import { bytesDigest, docxRaster } from './docxSafePackage.js';
import { xlsxStructure } from './xlsxStructure.js';

// ExcelJS returns the master value from *every* child of a merge. Never
// dereference it when the master is hidden. Keep empty positions for offsets.
export const hidden = (axis) => axis?.hidden || axis?.height === 0 || axis?.width === 0;
const concealed = (cell) => /^\s*;\s*;\s*;\s*$/.test(cell?.numFmt || '');
export function restrictedBook(book) {
  return book.worksheets.some(
    (ws) =>
      ws.state !== 'visible' ||
      ws.columns?.some(hidden) ||
      ws._rows?.some((row) => hidden(row) || row?._cells?.some(concealed)),
  );
}

export function visibleValue(ws, row, col, restricted) {
  if (!row || hidden(row) || hidden(ws.columns?.[col - 1])) return null;
  const cell = row.findCell(col);
  if (!cell || concealed(cell)) return null;
  if (cell.isMerged && cell.master !== cell) {
    // Preserve fill-down for ordinary mapped rows. Only appendix grids
    // represent the master once via rowspan/colspan.
    const master = cell.master;
    if (
      appendixName.test(ws.name.trim()) ||
      hidden(ws.findRow(master.row)) ||
      hidden(ws.columns?.[master.col - 1]) ||
      concealed(master)
    )
      return null;
  }
  const value = cell.value;
  // Cached formula results can contain a value read from a hidden sheet,
  // column or row, even via a chain of references. Never evaluate formulas.
  if (value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value))
    return restricted ? null : (value.result ?? null);
  return value;
}

const appendixName = /^(?:ek(?:ler)?|appendix|appendices|annex(?:es)?|attachments?)(?:$|[\s._-])/iu;
const caption = /^(?:tablo|table|şekil|figure)\s+\d+(?:[.:\s-]|$)/iu;
const textRun = (value) => ({ kind: 'text', value, tags: [] });
const paragraph = (runs, centered) => ({ kind: 'paragraph', runs, ...(centered && { align: 'center' }) });

export function appendixImages(ws) {
  const rows = new Map();
  if (!appendixName.test(ws.name.trim())) return rows;
  for (const drawing of ws.getImages()) {
    const r = drawing.range?.tl?.nativeRow + 1;
    const c = drawing.range?.tl?.nativeCol + 1;
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 1 || c < 1 || c > 16384 || r > 1048576) continue;
    if (hidden(ws.findRow(r)) || hidden(ws.columns?.[c - 1])) continue;
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push({ drawing, col: c });
  }
  return rows;
}

function picture(ws, item, ctx) {
  if (ctx.blockPictures || ctx.placed >= 100) return null;
  const data = ws.workbook.getImage(item.drawing.imageId)?.buffer;
  if (!Buffer.isBuffer(data) || data.length > 4 * 1024 * 1024) return null;
  const info = docxRaster(data);
  if (!info) return null;
  const digest = bytesDigest(data);
  if (!ctx.images.has(digest)) {
    if (ctx.bytes + data.length > 12 * 1024 * 1024) return null;
    ctx.bytes += data.length;
    ctx.images.set(digest, { ...info, digest, ...(ctx.withMedia && { data: data.toString('base64') }) });
  }
  const size = item.drawing.range.ext;
  const width = Math.round(size?.width || info.w);
  const height = Math.round(size?.height || info.h);
  return { kind: 'image', digest, width, height, location: { image: ++ctx.placed } };
}

function line(row, ctx, ws) {
  const runs = [];
  const entries = row.cells.flatMap((text, index) =>
    text.trim() ? [{ col: index + 1, run: textRun(text.trim()) }] : [],
  );
  for (const item of row.pictures) {
    const run = picture(ws, item, ctx);
    if (run) entries.push({ col: item.col, run });
  }
  for (const { run } of entries.sort((a, b) => a.col - b.col)) {
    if (runs.length) runs.push(textRun(' '));
    runs.push(run);
  }
  return paragraph(runs, !row.text || caption.test(row.text));
}

function grid(ws, group, ctx) {
  const { first, last } = group;
  const width = last - first + 1;
  if (width < 2 || width > 40 || group.rows.length > 200 || width * group.rows.length > 2000) return null;
  const columns = Array.from({ length: width }, (_, i) => i + first);
  if (columns.some((n) => hidden(ws.columns?.[n - 1]))) return null;
  const rows = [];
  let merges = 0;
  for (const { number, cells } of group.rows) {
    const row = { header: !rows.length, cells: [] };
    for (const n of columns) {
      const cell = ws.findRow(number)?.findCell(n);
      const range = cell?.isMerged && ws._merges?.[cell.master.address];
      if (
        cell?.isMerged &&
        (!range ||
          range.left < first ||
          range.right > last ||
          range.top < group.rows[0].number ||
          range.bottom > group.rows.at(-1).number)
      )
        return null;
      if (range && cell !== cell.master) continue;
      if (range) merges++;
      row.cells.push({
        col: n - first,
        span: range ? range.right - n + 1 : 1,
        rowSpan: range ? range.bottom - number + 1 : 1,
        header: row.header,
        blocks: [paragraph([textRun(cells[n - 1] || '')])],
      });
    }
    if (!row.cells.length) return null;
    rows.push(row);
  }
  ctx.merges += merges;
  ctx.tables++;
  return { kind: 'table', widths: columns.map(() => null), rows };
}

// Group adjacent grid rows only. A numbered caption is its own paragraph
// so the document writer can attach the native caption to the next table
// or the preceding figure. Never also emit the original split rows.
function project(ws, rows, ctx) {
  const units = [];
  const emit = (part, block) => {
    if (!block || (block.kind === 'paragraph' && !block.runs.length)) return;
    const images = block.runs?.filter((run) => run.kind === 'image').length || 0;
    const text = part
      .map((r) => r.text)
      .filter(Boolean)
      .join('\n');
    units.push({
      kind: 'paragraph',
      start: part[0].start,
      end: part.at(-1).end,
      text: text || '[Görsel]',
      images,
      imageOnly: !text,
      formatted: true,
      blocks: [block],
    });
  };
  let group;
  const flush = () => {
    if (!group) return;
    const table = grid(ws, group, ctx);
    if (table) emit(group.rows, table);
    else {
      ctx.plainTables++;
      for (const row of group.rows) emit([row], line(row, ctx, ws));
    }
    group = null;
  };
  for (const row of rows) {
    const at = row.cells.flatMap((v, i) => (v.trim() ? [i + 1] : []));
    row.text = at.map((i) => row.cells[i - 1].trim()).join(' ');
    const only = at.length === 1 && ws.findRow(row.number)?.findCell(at[0]);
    const range = only && ws._merges?.[only.address];
    const isCaption = only && caption.test(row.text);
    const isGrid = !row.pictures.length && !isCaption && (at.length > 1 || range);
    if (!isGrid || (group && group.rows.at(-1).number + 1 !== row.number)) flush();
    if (!isGrid) {
      if (isCaption) ctx.captions++;
      emit([row], line(row, ctx, ws));
      continue;
    }
    group ??= { first: Infinity, last: 0, rows: [] };
    group.first = Math.min(group.first, at[0]);
    group.last = Math.max(group.last, range?.right || at.at(-1));
    group.rows.push(row);
  }
  flush();
  return units;
}

export function workbookProjection(book, withMedia, blockPictures) {
  const ctx = {
    images: new Map(),
    bytes: 0,
    placed: 0,
    tables: 0,
    merges: 0,
    captions: 0,
    plainTables: 0,
    withMedia,
    blockPictures,
  };
  const sheets = [];
  return {
    add(ws, start, end, rows) {
      if (!appendixName.test(ws.name.trim()) || !rows.length) return;
      if (rows.length > 1000 || rows.some((r) => r.cells.length > 100)) {
        ctx.plainTables++;
        return;
      }
      const { merges, captions } = ctx;
      const units = project(ws, rows, ctx);
      sheets.push({ name: ws.name, start, end, units, merges: ctx.merges - merges, captions: ctx.captions - captions });
    },
    finish(source) {
      const structure = xlsxStructure(book.worksheets);
      const unplaced = Math.max(0, structure.images - ctx.placed);
      structure.appendices = {
        tables: ctx.tables,
        images: ctx.placed,
        mergedRanges: ctx.merges,
        captions: ctx.captions,
      };
      return {
        source: bytesDigest(Buffer.from(source)),
        structure,
        sheets,
        inventory: { images: structure.images, tables: ctx.tables, unsupportedImages: unplaced },
        warnings: [...(unplaced ? ['DOCX_IMAGE_UNAVAILABLE'] : []), ...(ctx.plainTables ? ['DOCX_TABLE_MERGE'] : [])],
        images: withMedia ? [...ctx.images.values()] : [],
      };
    },
  };
}
