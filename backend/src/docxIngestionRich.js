import { openDocxPackage, bytesDigest, firstChild, attribute } from './docxSafePackage.js';
import { sourceContent } from './docxSourceContent.js';
import { plainWordBlocks, renderWordBlocks, wordAtoms, wordBlocks } from './docxRichFields.js';

const shape = (text) =>
  String(text ?? '')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
const unitKey = (start, end) => `${start}:${end}`;
const imageRuns = (blocks) =>
  blocks.flatMap((block) =>
    block.kind === 'paragraph'
      ? block.runs.filter((run) => run.kind === 'image')
      : block.rows.flatMap((row) => row.cells.flatMap((cell) => imageRuns(cell.blocks))),
  );
const wrappers = new Set(['w:sdt', 'w:customXml', 'w:ins', 'w:moveTo', 'w:sdtContent']);

function sourceBlocks(nodes) {
  return nodes.flatMap((node) => {
    if (node.name === 'w:p' || node.name === 'w:tbl') return [node];
    if (wrappers.has(node.name)) return sourceBlocks(node.children);
    return [];
  });
}

function formatted(blocks) {
  return blocks.some(
    (block) =>
      block.kind === 'paragraph' &&
      (block.align || block.runs.some((run) => run.tags?.length || run.style || run.value?.includes('\n'))),
  );
}

function generatedBold(node, blocks) {
  const props = firstChild(node, 'w:pPr');
  const style = attribute(firstChild(props, 'w:pStyle'), 'w:val');
  const paragraph = blocks[0];
  if (
    blocks.length !== 1 ||
    paragraph.kind !== 'paragraph' ||
    paragraph.align ||
    !firstChild(props, 'w:keepNext') ||
    !paragraph.runs.every((r) => r.kind === 'text' && !r.style && r.tags?.length === 1 && r.tags[0] === 'strong')
  )
    return null;
  if (style === 'GitsisSgdClause') return 'label';
  return style === 'TDKBody' && firstChild(props, 'w:outlineLvl') ? 'heading' : null;
}

const mergedRow = (unit) =>
  unit.kind === 'row' && unit.table.rows[0].cells.some((cell) => cell.rowSpan > 1 || cell.span > 1);

function unitsOf(pkg, source) {
  const units = [];
  const images = new Map();
  for (const node of sourceBlocks(source.body.children)) {
    const projected = wordBlocks([node], pkg, { allowImages: true, warnings: source.warnings });
    for (const [digest, image] of projected.imageParts) images.set(digest, image);
    if (node.name === 'w:p') {
      const blocks = projected.blocks;
      units.push({
        kind: 'paragraph',
        blocks,
        text: plainWordBlocks(blocks),
        formatted: Boolean(node.cachedReference) || formatted(blocks),
        ...(pkg.generatedSgd && !node.cachedReference && { generatedBold: generatedBold(node, blocks) }),
        unsupported: projected.unsupported || wordAtoms(blocks).length > 0,
      });
      continue;
    }
    const table = projected.blocks[0];
    if (table?.kind !== 'table' || !table.rows.length) {
      source.warnings.add('DOCX_RICH_UNVERIFIED');
      continue;
    }
    table.rows.forEach((row, index) => {
      // Dış satırdaki vMerge devamı düz metinde boş bir hücredir. HTML'de
      // yer kaplamasa da kaynak sütun indislerini değiştirmemelidir.
      const cells = Array(row.sourceColumnCount).fill('');
      for (const cell of row.cells) cells[cell.sourceColumn - 1] = plainWordBlocks(cell.blocks);
      const singleRow = { ...table, rows: [row] };
      units.push({
        kind: 'row',
        table: singleRow,
        tableIndex: node.tableIndex,
        rowIndex: index + 1,
        cells,
        text: cells.map(shape).join('\t'),
        unsupported:
          row.unsupported || (row.omitted > 0 && !imageRuns([singleRow]).length) || wordAtoms([singleRow]).length > 0,
      });
    });
  }
  return { units, images };
}

// Only positional parity with the established sequence establishes ownership.
// A similar neighboring clause never supplies a table or drawing.
export function docxSourceAdjunct(
  bytes,
  legacy,
  { selected, withMedia, sourceWarnings = [], preparedPackage, cellLabels } = {},
) {
  const pkg = preparedPackage ?? openDocxPackage(bytes, { ingestion: true });
  const source = sourceContent(pkg, cellLabels);
  const { inventory, issues, warnings } = source;
  for (const code of sourceWarnings) warnings.add(code);
  let projection;
  try {
    projection = unitsOf(pkg, source);
  } catch (error) {
    if (error?.code !== 'EXTRACT_LIMIT') throw error;
    warnings.add('DOCX_RICH_LIMIT');
  }
  const exactUnits = [];
  if (!projection || projection.units.length !== legacy.length) {
    if (projection?.units.some(mergedRow)) warnings.add('DOCX_TABLE_MERGE');
    if (projection) warnings.add('DOCX_RICH_UNVERIFIED');
    if (inventory.images > inventory.unsupportedImages) warnings.add('DOCX_RICH_UNANCHORED_IMAGE');
    return { warnings: [...warnings], inventory, issues, units: [], images: [], digest: null };
  }
  const { units, images } = projection;
  let start = 0;
  let anchored = 0;
  for (let i = 0; i < legacy.length; i += 1) {
    const parsed = units[i];
    const line = legacy[i];
    const raw = line.text.replace(/\r\n/g, '\n');
    const end = start + raw.trimEnd().length;
    const begin = start + raw.length - raw.trimStart().length;
    const blocks = parsed.kind === 'row' ? [parsed.table] : parsed.blocks;
    const imagesHere = imageRuns(blocks).length;
    const imageOnly = line.imageOnly === true;
    const parity =
      parsed.kind === 'row'
        ? Boolean(line.table) &&
          (!line.tableIndex || (line.tableIndex === parsed.tableIndex && line.rowIndex === parsed.rowIndex)) &&
          (imageOnly
            ? parsed.cells.length === 1 && !shape(parsed.text) && imagesHere > 0 && end > begin
            : parsed.cells.map(shape).join('\t') === raw.split('\t').map(shape).join('\t'))
        : !line.table &&
          shape(parsed.text) === shape(line.body) &&
          (!imageOnly || (!shape(parsed.text) && imagesHere > 0 && end > begin));
    if (parity) {
      // 2.3: metni boş paragraf (kapaktaki çerçeve şekli, bölüm sonu) ya da içindekiler satırı (köprü / alan
      // kodu; ayıklayıcı atlar) aday olmaz, düz metinde de bir şey kaybolmaz: "kısmi" uyarısı üretmez.
      const harmless = parsed.kind === 'paragraph' && !imagesHere && (line.toc || !shape(parsed.text));
      const unsupported = parsed.unsupported && !harmless;
      if (unsupported) warnings.add('DOCX_RICH_PARTIAL');
      if (!unsupported && end > begin && !line.toc && !line.headingLevel) anchored += imagesHere;
      // The worker's label anchors selection only. Never add it to the rendered runs.
      if (parsed.kind === 'row' || ((imagesHere || unsupported || parsed.formatted) && end > begin)) {
        exactUnits.push({
          ...parsed,
          text: imageOnly ? raw : parsed.text,
          imageOnly,
          unsupported,
          start: begin,
          end,
          images: imagesHere,
        });
      }
    } else {
      if (mergedRow(parsed)) warnings.add('DOCX_TABLE_MERGE');
      warnings.add('DOCX_RICH_UNVERIFIED');
    }
    start += raw.length + 1;
  }
  if (anchored < inventory.images - inventory.unsupportedImages) warnings.add('DOCX_RICH_UNANCHORED_IMAGE');
  const scoped = selected
    ? new Map(selected.map((candidate) => [unitKey(candidate.start, candidate.end), candidate]))
    : null;
  const owned = scoped ? exactUnits.filter((unit) => scoped.has(unitKey(unit.start, unit.end))) : exactUnits;
  if (scoped) {
    const grouped = matrixUnits(selected, exactUnits);
    for (const [key, unit] of grouped) {
      const index = owned.findIndex((u) => unitKey(u.start, u.end) === key);
      if (index < 0) owned.push(unit);
      else owned[index] = unit;
    }
  }
  const media = new Set(
    withMedia && scoped
      ? owned.flatMap((unit) => {
          const blocks = candidateBlocks(scoped.get(unitKey(unit.start, unit.end)), unit);
          return blocks ? imageRuns(blocks).map((run) => run.digest) : [];
        })
      : [],
  );
  return {
    warnings: [...warnings],
    inventory,
    issues,
    units: owned,
    images: [...media].map((digest) => images.get(digest)),
    digest: bytesDigest(bytes),
  };
}

function withoutPrefix(candidate, blocks) {
  if (blocks.length !== 1 || blocks[0].kind !== 'paragraph' || !candidate.clauseNo || candidate.clauseNo.length > 256)
    return null;
  const original = blocks[0].runs
    .filter((run) => run.kind === 'text')
    .map((run) => run.value)
    .join('');
  const clause = candidate.clauseNo.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&');
  const pattern = `^\\s*(?:\\[${clause}\\]|\\(${clause}\\)|${clause})(?:\\s*[.):–-])?\\s+`;
  const prefix = new RegExp(pattern).exec(original)?.[0];
  if (!prefix || shape(original.slice(prefix.length)) !== shape(candidate.text)) return null;
  let drop = prefix.length;
  const runs = [];
  for (const run of blocks[0].runs) {
    if (run.kind !== 'text') {
      // Images consume no characters of the verified clause prefix.
      if (drop && run.kind !== 'image') return null;
      runs.push(run);
    } else if (drop >= run.value.length) drop -= run.value.length;
    else {
      runs.push({ ...run, value: run.value.slice(drop) });
      drop = 0;
    }
  }
  return [{ ...blocks[0], runs }];
}

function rowCellOf(candidate, unit) {
  const where = candidate.wordCell;
  if (where && (where.table !== unit.tableIndex || where.row !== unit.rowIndex)) return null;
  const expected = shape(candidate.text);
  const picks = [];
  for (const cell of unit.table.rows[0].cells) {
    if (where && cell.sourceColumn !== where.column) continue;
    let blocks = cell.blocks;
    if (where?.title) {
      const first = blocks[0];
      if (
        first?.kind !== 'paragraph' ||
        imageRuns([first]).length ||
        shape(plainWordBlocks([first])) !== shape(where.title)
      )
        continue;
      blocks = blocks.slice(1);
    }
    const body = shape(plainWordBlocks(blocks));
    if (
      where?.imageOnly ? !body && imageRuns(blocks).length > 0 : expected === (unit.imageOnly ? shape(unit.text) : body)
    )
      picks.push(blocks === cell.blocks ? cell : { ...cell, blocks });
  }
  return picks.length === 1 ? picks[0] : null;
}

/** 2.3: yalnız düz metin içeren tablo hücresi zengin değildir: metin olduğu gibi alınır, tabloya sarılmaz. */
function plainRowCell(candidate, unit) {
  if (unit.kind !== 'row' || unit.unsupported) return false;
  const cell = rowCellOf(candidate, unit);
  return (
    Boolean(cell) &&
    cell.blocks.length === 1 &&
    cell.blocks[0].kind === 'paragraph' &&
    !formatted(cell.blocks) &&
    !imageRuns(cell.blocks).length
  );
}

const PREVIEW_ROWS = 40;
const PREVIEW_CELL = 400;
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * 2.3: ayıklama ekranı için iç tablonun yapılandırılmış önizlemesi (HTML değil; istemci kendisi çizer).
 * Yalnız görselsiz, tablo içeren adaylara eklenir.
 */
export function richPreview(blocks) {
  if (!blocks.some((block) => block.kind === 'table') || imageRuns(blocks).length) return undefined;
  return blocks.slice(0, 20).map((block) => {
    if (block.kind === 'paragraph') return { kind: 'p', text: clip(shape(plainWordBlocks([block])), 2000) };
    const rows = block.rows.slice(0, PREVIEW_ROWS).map((row) => ({
      header: Boolean(row.header),
      cells: row.cells.map((cell) => ({
        text: clip(shape(plainWordBlocks(cell.blocks)), PREVIEW_CELL),
        ...(cell.span > 1 ? { span: cell.span } : {}),
        ...(cell.rowSpan > 1 ? { rowSpan: cell.rowSpan } : {}),
      })),
    }));
    return {
      kind: 'table',
      rows,
      ...(block.rows.length > PREVIEW_ROWS ? { more: block.rows.length - PREVIEW_ROWS } : {}),
    };
  });
}

export function candidateBlocks(candidate, unit) {
  if (!candidate || !unit || candidate.rich?.state === 'invalidated' || candidate.classification === 'heading')
    return null;
  if (unit.kind === 'matrix') return tableRange(candidate)?.whole ? unit.blocks : null;
  if (unit.unsupported) {
    // A cached REF or a tracked-format change can make a complete row
    // non-round-trippable. For SGD keep only the verified visible content
    // of the exact source cell. Never evaluate a Word field or an OLE object.
    if (unit.kind !== 'row' || candidate.rule !== 'sgd-row' || !candidate.wordCell) return null;
    const cell = rowCellOf(candidate, unit);
    if (!cell || wordAtoms(cell.blocks).length) return null;
    const runs = imageRuns(cell.blocks);
    if (
      !cell.blocks.length ||
      runs.some(
        ({ location }) =>
          location?.table !== unit.tableIndex ||
          location?.row !== unit.rowIndex ||
          location?.column !== candidate.wordCell.column,
      )
    )
      return null;
    return cell.blocks;
  }
  if (unit.kind === 'paragraph') {
    if (candidate.sourceCaption && shape(unit.text) === shape(candidate.sourceCaption) && unit.blocks.length === 1) {
      const number = /^(?:Tablo|Table)\s+(\d+)\./iu.exec(candidate.text)?.[1];
      if (!number || candidate.sourceCaption.replace('.', number + '.') !== candidate.text) return null;
      let inserted = false;
      const runs = unit.blocks[0].runs.map((run) => {
        if (inserted || run.kind !== 'text' || !run.value.includes('.')) return run;
        inserted = true;
        return { ...run, value: run.value.replace('.', number + '.') };
      });
      return inserted ? [{ ...unit.blocks[0], runs }] : null;
    }
    if (!unit.images && !unit.formatted) return null;
    return shape(unit.text) === shape(candidate.text) ? unit.blocks : withoutPrefix(candidate, unit.blocks);
  }
  const cell = rowCellOf(candidate, unit);
  if (!cell) return null;
  // 2.3: hücrede iç tablo varsa hücrenin kendi içeriği (paragraf + gerçek tablo) taşınır; tek hücreli dış
  // tabloya sarılmaz. Görselli hücre eskisi gibi tek hücreli tablo olarak taşınır.
  if (
    candidate.wordCell?.title ||
    cell.blocks.some((block) => block.kind === 'table') ||
    !imageRuns(cell.blocks).length
  )
    return cell.blocks;
  const row = unit.table.rows[0];
  return [
    {
      ...unit.table,
      widths: unit.table.widths.slice(cell.col, cell.col + cell.span),
      rows: [{ ...row, cells: [{ ...cell, col: 0, rowSpan: 1 }] }],
    },
  ];
}

const tableRange = (candidate) => candidate.wordTable ?? candidate.sgdTable;

// Recover the original grid, including merged cells, at preview AND commit.
// The source location and every projected row must agree. Never pair by
// similar text, or use HTML provided by the client.
function matrixUnits(candidates, units) {
  const result = new Map();
  const tables = new Map();
  for (const c of candidates) {
    const range = tableRange(c);
    if (range?.whole && c.rich?.state !== 'invalidated') tables.set(range.index, []);
  }
  if (!tables.size) return result;
  for (const u of units) if (u.kind === 'row') tables.get(u.tableIndex)?.push(u);
  for (const c of candidates) {
    const range = tableRange(c);
    if (!range?.whole || c.rich?.state === 'invalidated') continue;
    const { index, first, last } = range;
    const rows = tables.get(index);
    const lines = c.text.split('\n');
    if (
      !rows?.length ||
      rows.length !== lines.length ||
      rows.length !== last - first + 1 ||
      rows[0].start !== c.start ||
      rows.at(-1).end !== c.end ||
      rows.some(
        (u, i) =>
          u.rowIndex !== first + i ||
          u.text !== lines[i].split('\t').map(shape).join('\t') ||
          wordAtoms([u.table]).length,
      )
    )
      continue;
    const grid = rows.map((u, i) => {
      const row = u.table.rows[0];
      if (c.wordTable || i || first !== 1) return row;
      return { ...row, header: true, cells: row.cells.map((cell) => ({ ...cell, header: true })) };
    });
    const blocks = [{ ...rows[0].table, rows: grid }];
    result.set(unitKey(c.start, c.end), {
      kind: 'matrix',
      blocks,
      start: c.start,
      end: c.end,
      images: imageRuns(blocks).length,
    });
  }
  return result;
}

// Older pending proposals only recorded slices of literal cells.
function matrixBlocks(candidate) {
  const rows = candidate.text.split('\n').map((line, i) => {
    const header = !i && candidate.sgdTable.first === 1;
    const cells = line.split('\t').map((value, col) => ({
      col,
      header,
      span: 1,
      rowSpan: 1,
      blocks: [{ kind: 'paragraph', runs: [{ kind: 'text', tags: [], value }] }],
    }));
    return { cells, header };
  });
  return [{ kind: 'table', widths: [], rows }];
}

export function markRichCandidates(candidates, adjunct) {
  if (!adjunct) return candidates;
  const units = new Map(adjunct.units.map((unit) => [unitKey(unit.start, unit.end), unit]));
  const warnings = new Set(adjunct.warnings);
  const matrices = matrixUnits(candidates, adjunct.units);
  const intactTables = new Set();
  const clauseAt = new Map();
  const assigned = new Set();
  const covered = new Set();
  const headers = new Set();
  const firstRow = new Map();
  const issues = (adjunct.issues || []).filter(
    (i) => !['DOCX_RICH_UNANCHORED_IMAGE', 'DOCX_TABLE_UNMAPPED'].includes(i.code),
  );
  const record = (code, location) => {
    warnings.add(code);
    if (issues.length < 100) issues.push({ code, ...location });
  };
  const marked = candidates.map((candidate) => {
    if (candidate.clauseNo && candidate.rich?.state !== 'invalidated')
      clauseAt.set(candidate.start, candidate.clauseNo);
    const range = tableRange(candidate);
    if (range) {
      if (!adjunct.digest || candidate.rich?.state === 'invalidated') return candidate;
      const { index, first, last } = range;
      for (let row = first; row <= last; row++) headers.add(index + ':' + row);
      const matrix = matrices.get(unitKey(candidate.start, candidate.end));
      if (matrix) intactTables.add(index);
      if (!matrix && range.whole) record('DOCX_RICH_UNVERIFIED', { table: index });
      if (!matrix && candidate.wordTable) return { ...candidate, rich: { state: 'partial', tables: 0, images: 0 } };
      const blocks = matrix?.blocks ?? matrixBlocks(candidate);
      const runs = imageRuns(blocks);
      for (const run of runs) assigned.add(run.location?.image);
      const preview = richPreview(blocks);
      return {
        ...candidate,
        rich: { state: 'ready', tables: 1, images: runs.length, preview, ...(matrix && { grid: true }) },
      };
    }
    if (candidate.wordHeader) {
      const { wordHeader, ...item } = candidate;
      headers.add(`${wordHeader.table}:${wordHeader.row}`);
      candidate = item;
    }
    if (candidate.wordCell?.unmapped) {
      const { table, row } = candidate.wordCell;
      record('DOCX_TABLE_UNMAPPED', { table, row });
    }
    const unit = units.get(unitKey(candidate.start, candidate.end));
    if (!unit) return candidate;
    covered.add(unit);
    if (unit.kind === 'row' && !firstRow.has(unit.tableIndex)) firstRow.set(unit.tableIndex, unit.rowIndex);
    if (candidate.rich?.state === 'invalidated' || plainRowCell(candidate, unit)) return candidate;
    if (candidate.classification === 'heading') {
      if (unit.images) warnings.add('DOCX_RICH_UNANCHORED_IMAGE');
      if (unit.formatted && unit.generatedBold !== 'heading') warnings.add('DOCX_FORMAT_PARTIAL');
      return candidate;
    }
    const blocks = candidateBlocks(candidate, unit);
    if (!blocks && !unit.unsupported && !unit.images && unit.formatted) {
      warnings.add('DOCX_FORMAT_PARTIAL');
      return candidate;
    }
    const runs = blocks ? imageRuns(blocks) : [];
    for (const run of runs) assigned.add(run.location?.image);
    const preview = blocks ? richPreview(blocks) : undefined;
    return {
      ...candidate,
      ...(runs.length && unit.imageOnly ? { imageOnly: true } : {}),
      rich: blocks
        ? {
            state: 'ready',
            tables: blocks.filter((block) => block.kind === 'table').length,
            images: runs.length,
            ...(preview ? { preview } : {}),
          }
        : { state: 'partial', tables: 0, images: 0 },
    };
  });
  for (const unit of adjunct.units) {
    // A row split into requirement fields no longer has its source grid.
    if (
      unit.kind === 'row' &&
      !intactTables.has(unit.tableIndex) &&
      (unit.table.docxGrid || unit.table.rows[0].cells.some((cell) => cell.docxFill))
    )
      warnings.add('DOCX_FORMAT_PARTIAL');
    if (mergedRow(unit) && !intactTables.has(unit.tableIndex))
      record('DOCX_TABLE_MERGE', { table: unit.tableIndex, row: unit.rowIndex });
    if (covered.has(unit)) continue;
    // A label is consumed only by the following paragraph with that exact ID.
    if (unit.generatedBold === 'label' && clauseAt.get(unit.end + 1) === unit.text.trim().normalize('NFC')) continue;
    if (unit.formatted) warnings.add('DOCX_FORMAT_PARTIAL');
    // Yalnız seçilen sütun başlığını ve Word'ün başlık olarak işaretlediği
    // ön satırları atla. Hiç eşlenmemiş tablolar da incelemeye girer.
    if (unit.kind !== 'row' || headers.has(`${unit.tableIndex}:${unit.rowIndex}`)) continue;
    if (unit.table.rows[0].header && unit.rowIndex < (firstRow.get(unit.tableIndex) ?? 0)) continue;
    if (unit.cells.some((cell) => shape(cell)))
      record('DOCX_TABLE_UNMAPPED', { table: unit.tableIndex, row: unit.rowIndex });
  }
  const inventory = adjunct.inventory;
  if (inventory && assigned.size && assigned.size === inventory.images - inventory.unsupportedImages)
    warnings.delete('DOCX_RICH_UNANCHORED_IMAGE');
  if (inventory && assigned.size < inventory.images - inventory.unsupportedImages) {
    warnings.add('DOCX_RICH_UNANCHORED_IMAGE');
    for (const unit of adjunct.units) {
      if (issues.length >= 100) break;
      if (!unit.images) continue;
      for (const run of imageRuns(unit.kind === 'row' ? [unit.table] : unit.blocks)) {
        if (run.location && !assigned.has(run.location.image)) record('DOCX_RICH_UNANCHORED_IMAGE', run.location);
      }
    }
  }
  adjunct.warnings = [...warnings];
  adjunct.issues = issues;
  return marked;
}

export function invalidateCandidateRich(...candidates) {
  const loss = candidates.some(({ rich }) => rich && (rich.state !== 'ready' || rich.images || rich.tables));
  return loss ? { state: 'invalidated', tables: 0, images: 0 } : undefined;
}

export const candidateUnitMap = (adjunct) =>
  new Map(adjunct.units.map((unit) => [unitKey(unit.start, unit.end), unit]));

export function candidateRichPlan(candidate, units) {
  if (candidate.sgdTable && candidate.rich?.state === 'ready' && !candidate.rich.grid) return matrixBlocks(candidate);
  return candidateBlocks(candidate, units.get(unitKey(candidate.start, candidate.end)));
}

export const imageDigestsInOrder = (blocks) => imageRuns(blocks).map((run) => run.digest);
export const requiredImageDigests = (blocks) => [...new Set(imageDigestsInOrder(blocks))];

export const imageDigestAt = (blocks, index) => imageRuns(blocks)[index]?.digest;

// Compare occurrence counts, never send source digests to the browser.
export function compareImageUses(adjunct, retainedDigests) {
  const left = new Map();
  for (const digest of retainedDigests) left.set(digest, (left.get(digest) || 0) + 1);
  const unmatched = [];
  const counted = new Set();
  let matched = 0;
  for (const unit of adjunct.units) {
    if (!unit.images) continue;
    for (const run of imageRuns(unit.kind === 'row' ? [unit.table] : unit.blocks)) {
      const at = run.location;
      if (!at?.image || counted.has(at.image)) continue;
      counted.add(at.image);
      const available = left.get(run.digest) || 0;
      if (available) {
        matched++;
        left.set(run.digest, available - 1);
      } else if (unmatched.length < 100) unmatched.push(at);
    }
  }
  const { images, unsupportedImages, unsupportedDrawings } = adjunct.inventory;
  return {
    images,
    unsupportedImages,
    unsupportedDrawings,
    matched,
    unverified: Math.max(0, images - matched),
    unmatched,
  };
}

export function candidateRichHtml(blocks, filesByDigest) {
  return renderWordBlocks(blocks, (run, escape) => {
    const image = filesByDigest.get(run.digest);
    if (!image)
      throw Object.assign(new Error('Word görseli doğrulanamadı.'), { status: 409, code: 'DOCX_RICH_UNVERIFIED' });
    const width = run.width ?? image.width;
    const height = run.height ?? image.height;
    const dimensions =
      width > 0 && width <= 4096 && height > 0 && height <= 4096
        ? ` width="${Number(width)}" height="${Number(height)}"`
        : '';
    const alt = run.alt ? ` alt="${escape(run.alt)}"` : '';
    return `<img data-file-id="${escape(image.id)}"${dimensions}${alt}>`;
  });
}

export function summarizeCandidateRich(candidates, warnings) {
  const result = { warnings, tables: 0, images: 0, partial: 0, invalidated: 0 };
  for (const candidate of candidates) {
    if (!candidate.rich || candidate.decision === 'reject' || candidate.decision === 'heading') continue;
    if (candidate.rich.state === 'ready') {
      result.tables += candidate.rich.tables;
      result.images += candidate.rich.images;
    } else if (candidate.rich.state === 'partial') result.partial += 1;
    else if (candidate.rich.state === 'invalidated') result.invalidated += 1;
  }
  return result;
}
