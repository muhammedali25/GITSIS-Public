import { bytesDigest } from './docxSafePackage.js';
import { runXlsxTask } from './xlsxProcess.js';

const changed = () =>
  Object.assign(new Error('Excel kaynağı veya görünür hücreler değişti. Dosyayı yeniden yükleyin.'), {
    code: 'INGESTION_SOURCE_CHANGED',
    status: 409,
  });

export async function readWorkbookSource(file, digest) {
  if (digest && bytesDigest(file.content) !== digest) throw changed();
  const result = await runXlsxTask(digest ? 'rich-material' : 'rich-source', file.content);
  if (result.source !== bytesDigest(Buffer.from(file.extractedText ?? ''))) throw changed();
  return result;
}

export function appendicesFor(split, hints, max) {
  const workbook = hints.workbook;
  if (!workbook || (!workbook.sheets.length && !workbook.warnings.includes('DOCX_TABLE_MERGE')))
    return split.candidates;
  const units = [];
  let mergedRanges = 0;
  let captions = 0;
  let matched = false;
  let candidates = split.candidates;
  for (const sheet of workbook.sheets) {
    const inside = (c) => c.start >= sheet.start && c.start < sheet.end;
    const existing = candidates.filter(inside);
    const heading = existing[0];
    // Never replace a mapped requirement or an explicit capture. Sheet
    // boundaries come from the workbook, not from arbitrary cell strings.
    if (
      heading?.rule !== 'sheet' ||
      heading.start !== sheet.start ||
      heading.text !== sheet.name ||
      existing.some((c) => c.end > sheet.end || c.capturedBy || c.xlsxSourceId || c.classification === 'requirement')
    )
      continue;
    const items = sheet.units.map((unit) => ({
      kind: 'paragraph',
      classification: 'information',
      confidence: 1,
      decision: 'information',
      rule: 'xlsx-appendix',
      rules: ['xlsx-appendix'],
      clauseNo: '',
      fullClauseNo: '',
      headingPath: [sheet.name],
      section: sheet.name,
      page: null,
      level: null,
      start: unit.start,
      end: unit.end,
      text: unit.text,
      title: unit.text.slice(0, 500),
    }));
    matched = true;
    mergedRanges += sheet.merges;
    captions += sheet.captions;
    units.push(...sheet.units);
    candidates = candidates.flatMap((c) => (c === heading ? [c, ...items] : inside(c) ? [] : [c]));
  }
  if (!matched && !workbook.warnings.includes('DOCX_TABLE_MERGE')) return candidates;
  if (candidates.length > max)
    throw Object.assign(new Error('Aday madde sınırı aşıldı.'), { status: 413, code: 'TOO_MANY_CANDIDATES' });
  const { inventory, warnings, structure } = workbook;
  const included = units.reduce((n, u) => n + u.images, 0);
  const tables = units.filter((u) => u.blocks[0].kind === 'table').length;
  hints.rich = { inventory: { ...inventory, tables }, warnings, units };
  hints.xlsxStructure = {
    ...structure,
    preserved: {
      ...structure.preserved,
      images: included > 0 && included === structure.images,
      mergedRanges: mergedRanges > 0 && mergedRanges === structure.mergedRanges,
    },
    appendices: {
      images: included,
      tables,
      mergedRanges,
      captions,
      plainTables: warnings.includes('DOCX_TABLE_MERGE'),
    },
  };
  return candidates.map((c, seq) => ({ ...c, seq, id: 'c' + seq }));
}
