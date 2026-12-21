// ============================================================================
//  richDiff.js — Asama 6 (IP-6.1): zengin metin TABLOLARININ hucre duzeyi farki.
//  Kirmizi cizgi (redlineExport) ve surum farki bunu kullanir.
//
//  tableDiff(fromHtml, toHtml) -> Array<{
//     index, status: 'eq' | 'changed' | 'added' | 'removed', caption,
//     rows: [{ status: 'eq' | 'changed' | 'added' | 'removed',
//              cells: [{ status: 'eq' | 'changed' | 'added' | 'removed', text, ops? }] }] }>
//  Tablolar sirayla eslenir; satirlar hucre metinlerinin LCS'iyle hizalanir
//  (eslesmeyen eski satir = cikarildi, yeni satir = eklendi); eslesen satirda
//  degisen hucre kelime duzeyi farkla isaretlenir. Sinir: tablo basina 2000 satir.
// ============================================================================
import { parseRichText, plainTextOf } from './richText.js';
import { diagramComparison, isContentChange, wordDiff } from './wordDiff.js';

const MAX_ROWS = 2000;
const HAS_TABLE = /<table(?=[\s>/])/i;

function tableModelOf(html) {
  if (!HAS_TABLE.test(String(html ?? ''))) return { tables: [], truncated: false };
  const model = parseRichText(String(html));
  return {
    tables: model.blocks.filter((block) => block.kind === 'table').map((block) => block.table),
    truncated: model.truncated,
  };
}

const cellText = (c) => plainTextOf({ blocks: c.blocks }).replace(/\s+/g, ' ').trim();
const cellShape = (c) => ({ header: Boolean(c.header), colspan: c.colspan ?? 1, rowspan: c.rowspan ?? 1 });
const sameCellShape = (a, b) =>
  Boolean(a.header) === Boolean(b.header) &&
  (a.colspan ?? 1) === (b.colspan ?? 1) &&
  (a.rowspan ?? 1) === (b.rowspan ?? 1);
const rowContent = (r) => ({ section: r.section, cells: r.cells.map((c) => ({ text: cellText(c), ...cellShape(c) })) });
const rowKey = (row) => JSON.stringify(row);
const rowDiff = (row, status) => ({ status, cells: row.cells.map(({ text }) => ({ status, text })) });
const captionOf = (t) =>
  (t.caption || [])
    .map((r) => r.text || '')
    .join('')
    .trim();

/** Satir anahtarlarinda LCS -> eslesen (i, j) ciftleri. */
function lcsPairs(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Iki satir listesini hizalar; eslesmeyen bloklar arasinda ayni sayida satiri "degisti" sayar. */
function alignRows(A, B) {
  const aKeys = A.map(rowKey);
  const bKeys = B.map(rowKey);
  if (aKeys.length === bKeys.length && aKeys.every((key, i) => key === bKeys[i]))
    return A.map((row) => rowDiff(row, 'eq'));
  const pairs = lcsPairs(aKeys, bKeys);
  const out = [];
  let i = 0;
  let j = 0;
  const gap = (iEnd, jEnd) => {
    const delA = A.slice(i, iEnd);
    const insB = B.slice(j, jEnd);
    const k = Math.min(delA.length, insB.length);
    // Ayni konumdaki eslesmeyen satirlar: hucre hucre karsilastir (degisti).
    for (let x = 0; x < k; x++) out.push(changedRow(delA[x], insB[x]));
    for (let x = k; x < delA.length; x++) out.push(rowDiff(delA[x], 'removed'));
    for (let x = k; x < insB.length; x++) out.push(rowDiff(insB[x], 'added'));
    i = iEnd;
    j = jEnd;
  };
  for (const [pi, pj] of pairs) {
    gap(pi, pj);
    out.push(rowDiff(A[pi], 'eq'));
    i = pi + 1;
    j = pj + 1;
  }
  gap(A.length, B.length);
  return out;
}

function changedRow(a, b) {
  const n = Math.max(a.cells.length, b.cells.length);
  const cells = [];
  for (let k = 0; k < n; k++) {
    const before = a.cells[k];
    const after = b.cells[k];
    if (!before) cells.push({ status: 'added', text: after.text });
    else if (!after) cells.push({ status: 'removed', text: before.text });
    else {
      const shapeChanged = !sameCellShape(before, after);
      const textChanged = before.text !== after.text;
      cells.push({
        status: shapeChanged || textChanged ? 'changed' : 'eq',
        text: after.text,
        ...(textChanged ? { ops: wordDiff(before.text, after.text, { html: false }).ops } : {}),
        ...(shapeChanged ? { structure: { from: cellShape(before), to: cellShape(after) } } : {}),
      });
    }
  }
  const sectionChanged = a.section !== b.section;
  return {
    status: sectionChanged || cells.some((c) => c.status !== 'eq') ? 'changed' : 'eq',
    cells,
    ...(sectionChanged ? { sectionChanged: true } : {}),
  };
}

function structureChanged(a, b) {
  return (
    a.rows.length !== b.rows.length ||
    a.rows.some((row, index) => {
      const other = b.rows[index];
      return (
        row.section !== other.section ||
        row.cells.length !== other.cells.length ||
        row.cells.some((cell, i) => !sameCellShape(cell, other.cells[i]))
      );
    })
  );
}

/** Iki zengin metnin tablolarinin hucre duzeyi farki (tablo yoksa []). */
export function tableDiff(fromHtml, toHtml) {
  const project = diagramComparison();
  return diffTableModels(tableModelOf(project(fromHtml)).tables, tableModelOf(project(toHtml)).tables);
}

function diffTableModels(A, B) {
  const out = [];
  const n = Math.max(A.length, B.length);
  for (let k = 0; k < n; k++) {
    const ta = A[k];
    const tb = B[k];
    const truncated = Math.max(ta?.rows.length ?? 0, tb?.rows.length ?? 0) > MAX_ROWS;
    const limit = truncated ? { truncated: true, rowLimit: MAX_ROWS } : {};
    if (!ta) {
      out.push({
        index: k,
        status: 'added',
        caption: captionOf(tb),
        rows: tb.rows.slice(0, MAX_ROWS).map((row) => rowDiff(rowContent(row), 'added')),
        ...limit,
      });
      continue;
    }
    if (!tb) {
      out.push({
        index: k,
        status: 'removed',
        caption: captionOf(ta),
        rows: ta.rows.slice(0, MAX_ROWS).map((row) => rowDiff(rowContent(row), 'removed')),
        ...limit,
      });
      continue;
    }
    const rows = alignRows(ta.rows.slice(0, MAX_ROWS).map(rowContent), tb.rows.slice(0, MAX_ROWS).map(rowContent));
    const changedStructure = structureChanged(ta, tb);
    const changedRows = changedStructure || rows.some((r) => r.status !== 'eq');
    const changedTail =
      truncated &&
      !changedRows &&
      ta.rows.slice(MAX_ROWS).some((row, i) => {
        const other = tb.rows[MAX_ROWS + i];
        return row.cells.some((cell, j) => cellText(cell) !== cellText(other.cells[j]));
      });
    out.push({
      index: k,
      status: changedRows || changedTail || captionOf(ta) !== captionOf(tb) ? 'changed' : 'eq',
      caption: captionOf(tb),
      rows,
      ...(changedStructure ? { structureChanged: true } : {}),
      ...limit,
    });
  }
  return out;
}

/** Ozet: { tables, changedCells, addedRows, removedRows }. */
export function tableDiffSummary(diff) {
  const s = { tables: diff.length, changedCells: 0, addedRows: 0, removedRows: 0 };
  for (const t of diff)
    for (const r of t.rows) {
      if (r.status === 'added') s.addedRows += 1;
      else if (r.status === 'removed') s.removedRows += 1;
      else s.changedCells += r.cells.filter((c) => c.status !== 'eq').length;
    }
  return s;
}

/** HTML'den tablolari (ic ice dahil) cikarir; tablo disi metin farki icin. */
export function stripTables(html) {
  const s = String(html ?? '');
  if (!HAS_TABLE.test(s)) return s;
  let out = '';
  let depth = 0;
  let last = 0;
  const re = /<(\/?)table(?=[\s>/])[^>]*>/gi;
  let m;
  while ((m = re.exec(s))) {
    if (!m[1]) {
      if (depth === 0) out += s.slice(last, m.index);
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0) last = re.lastIndex;
    }
  }
  if (depth === 0) out += s.slice(last);
  return out;
}

const hasTable = (a, b) => HAS_TABLE.test(String(a ?? '')) || HAS_TABLE.test(String(b ?? ''));

/** Word changes outside tables plus the existing cell-level diff, when there are tables. */
export function richWordDiff(from, to) {
  if (!hasTable(from, to)) return wordDiff(from, to);
  const project = diagramComparison();
  const before = tableModelOf(project(from));
  const after = tableModelOf(project(to));
  // A document-size cutoff can leave a table only partly parsed, or leave it entirely outside the model.
  if (before.truncated || after.truncated)
    return { ...wordDiff(from, to), tables: [], tableComparisonIncomplete: true };
  const tables = diffTableModels(before.tables, after.tables);
  const hasCappedRows = tables.some((table) => table.truncated);
  return {
    ...(hasCappedRows ? wordDiff(from, to) : wordDiff(stripTables(from), stripTables(to))),
    // Table structure is part of the full content even when its surrounding text stayed the same.
    formattingOnly: typeof from === 'string' && typeof to === 'string' && from !== to && !isContentChange(from, to),
    tables,
  };
}

/** Enrich a proposal without changing the original WordDiff consumed by older clients. */
export function withProposalTableDiff(diff, from, to) {
  if (Array.isArray(diff?.tables) || !hasTable(from, to)) return diff;
  const { tables, tableComparisonIncomplete, ...textOutsideTables } = richWordDiff(from, to);
  const hasCappedRows = tables.some((table) => table.truncated);
  return {
    ...(diff ?? wordDiff(from, to)),
    formattingOnly: textOutsideTables.formattingOnly,
    tables,
    ...(tableComparisonIncomplete ? { tableComparisonIncomplete } : {}),
    ...(!tableComparisonIncomplete && !hasCappedRows ? { textOutsideTables } : {}),
  };
}
