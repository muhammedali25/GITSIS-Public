import { readZipEntries } from './zipUtil.js';
import { checkWellFormed } from './xmlCheck.js';

// Counts are for the editable, cell-based import. A caption can be plain cell
// text, and a hyperlink need not be a cross-reference. Neither semantic count
// can be established without interpreting content or following targets.
function summary(mergedRanges = null, images = null, hyperlinks = null) {
  return {
    mergedRanges,
    images,
    hyperlinks,
    captions: null,
    crossReferences: null,
    preserved: { mergedRanges: false, images: false, captions: false, crossReferences: false },
  };
}

// Use only the structure already loaded by ExcelJS. Worksheet.model also
// materializes values, names, drawing links and notes, so never serialize it.
export function xlsxStructure(worksheets) {
  if (!worksheets) return summary();
  let mergedRanges = 0;
  let images = 0;
  let hyperlinks = 0;
  for (const sheet of worksheets) {
    if (sheet.state !== 'visible') continue;
    const columns = sheet.columns;
    const hiddenColumn = (c) => columns?.[c - 1]?.hidden || columns?.[c - 1]?.width === 0;
    const hiddenRow = (r) => {
      const row = sheet.findRow(r);
      return row?.hidden || row?.height === 0;
    };
    const visible = (r, c) =>
      Number.isInteger(r) && r > 0 && Number.isInteger(c) && c > 0 && !hiddenRow(r) && !hiddenColumn(c);
    // ExcelJS 3 indexes each range once by its master cell. Count ranges,
    // not the number of cells receiving the repeated master value.
    if (!sheet._merges) mergedRanges = null;
    else if (mergedRanges !== null) {
      for (const range of Object.values(sheet._merges)) {
        if (visible(range.top, range.left)) mergedRanges++;
      }
    }
    for (const drawing of sheet.getImages()) {
      const anchor = drawing.range?.tl;
      if (visible(anchor?.nativeRow + 1, anchor?.nativeCol + 1)) images++;
    }
    sheet.eachRow((row) => {
      if (row.hidden || row.height === 0) return;
      row.eachCell((cell, c) => {
        if (!hiddenColumn(c) && cell.isHyperlink) hyperlinks++;
      });
    });
  }
  return summary(mergedRanges, images, hyperlinks);
}

// The separate requirement parser returns a flat table, not the workbook.
// Do not load it again in ExcelJS or resolve .rels to guess a worksheet.
// Only inspect bounded, unambiguous single-sheet XML after successful import.
function structuralXml(part, root, maxBytes) {
  if (!part || part.size > maxBytes) return null;
  const xml = part.read(maxBytes).toString('utf8');
  if (xml.includes('<!') || xml.includes('\uFFFD') || /<\?(?!xml\s)/.test(xml)) return null;
  const checked = checkWellFormed(xml);
  if (!checked.ok || checked.root !== root) return null;
  return xml;
}

const count = (xml, pattern) => xml.match(pattern)?.length ?? 0;

export function requirementXlsxStructure(buffer, sheetCount) {
  if (sheetCount !== 1) return summary();
  try {
    const entries = readZipEntries(buffer, { maxEntries: 2000, maxTotalBytes: 50 * 1024 * 1024 });
    const book = structuralXml(
      entries.find((e) => e.name === 'xl/workbook.xml'),
      'workbook',
      128 * 1024,
    );
    if (!book || count(book, /<sheet(?=[\s/>])/g) !== 1 || /\sstate\s*=\s*(?!["']visible["'])/i.test(book))
      return summary();
    const sheets = entries.filter((e) => /^xl\/worksheets\/[^/]+\.xml$/.test(e.name));
    if (sheets.length !== 1) return summary();
    const xml = structuralXml(sheets[0], 'worksheet', 2 * 1024 * 1024);
    if (!xml || /\s(?:hidden|zeroHeight)\s*=\s*(?!["'](?:0|false)["'])/i.test(xml)) return summary();
    const merges = count(xml, /<mergeCell(?=[\s/>])/g);
    const links = count(xml, /<hyperlink(?=[\s/>])/g);
    const anchors = count(xml, /<drawing(?=[\s/>])/g);
    if (!anchors) return summary(merges, 0, links);
    const drawings = entries.filter((e) => /^xl\/drawings\/[^/]+\.xml$/.test(e.name));
    if (anchors !== 1 || drawings.length !== 1) return summary(merges, null, links);
    const drawing = structuralXml(drawings[0], 'xdr:wsDr', 512 * 1024);
    if (!drawing || /\shidden\s*=\s*(?!["'](?:0|false)["'])/i.test(drawing)) return summary(merges, null, links);
    return summary(merges, count(drawing, /<xdr:pic(?=[\s/>])/g), links);
  } catch {
    // This optional diagnostic must not change parsing errors or disclose
    // member names, XML snippets, relationship destinations or cell data.
    return summary();
  }
}
