// Word SGD / SGÖ: classify by the source table, never by a project name or
// by "shall" in the reverse traceability matrix. All offsets refer to the
// worker's original projection, including tabs and generated Word numbers.
import { deriveTitle, methodKey } from './clauseSplitter.js';

const folded = (value = '') =>
  value
    .replace(/[İı]/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const keyOf = (value) => value.trim().normalize('NFC');
const isSystemId = (name) => /\bsg[do]\b/.test(name) && /\b(numarasi|id|no|kimligi)\b/.test(name);
const isMethod = (name) => /^(verification methods?|(dy|dogrulama|vasiflandirma)( yontem(i|leri))?)$/.test(name);
const natureOf = (value) => {
  const name = folded(value);
  if (name === 'requirement') return 'gereksinim';
  if (name === 'heading') return 'baslik';
  return name;
};
const labelId = (label) => /^\[([\p{L}\d_.-]+-\d+)\]$/u.exec(label || '')?.[1];
const headingNumber = (text) => /^(\d{1,2}(?:\.\d{1,3})*)\.?\s+\p{L}/u.exec(text)?.[1];
const upper = (text) => /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);

function readTables(lines) {
  const tables = new Map();
  for (const line of lines) {
    if (!line.meta.table) continue;
    const index = line.meta.tableIndex;
    if (!tables.has(index)) tables.set(index, { index, rows: [] });
    line.cells = line.raw.split('\t').map((cell) => cell.trim());
    tables.get(index).rows.push(line);
  }
  for (const table of tables.values()) {
    const header = table.rows.find((line) => line.raw.trim());
    table.header = header;
    const names = header?.cells.map(folded) ?? [];
    table.names = names;
    // Empty text header is common in older exports. Require positive row
    // evidence as well, to avoid treating a trace matrix as a second source.
    const nature = names.findIndex((n) => n === 'nitelik' || n === 'nature');
    if (
      nature >= 2 &&
      (names[0] === 'id' || names[0] === 'kimlik' || isSystemId(names[0])) &&
      /^(gereksinim(?:ler| metni)?|requirement text|sg[do] maddeleri|)$/.test(names[1]) &&
      (table.rows.some((r) => natureOf(r.cells[nature]) === 'gereksinim') ||
        (nature === 2 &&
          names.length === 4 &&
          isMethod(names[3]) &&
          table.rows.some((r) => r.cells[0]?.trim() && /^(bilgi|information)$/.test(natureOf(r.cells[nature])))))
    ) {
      table.nature = nature;
      table.levels = new Set(
        table.rows
          .filter((r) => natureOf(r.cells[nature]) === 'baslik')
          .map((r) => r.meta.secondColumnLevel)
          .filter(Boolean),
      );
    }
  }
  return tables;
}

function methodKeys(value) {
  const normalized = folded(value)
    .replace(/\bu d\b/g, '')
    .replace(/\b(cizimler baglantilar ekipman|drawings connections equipment)\b/g, 'e')
    .replace(/\bhesaplama ve analiz\b/g, 'analiz')
    .replace(/\buygunluk (belgesi|beyani)\b|\bsertifikasyon\b|\bcertificate of conformance\b/g, 'c');
  return methodKey(normalized.replaceAll(' ', ','))?.split(',') || [];
}

// Read the forward direction only. Each cell is linked only by a complete,
// unique source ID. Reverse and unresolved rows remain visible as tables.
function supplements(tables, ids) {
  const extras = new Map();
  const unmatched = new Set();
  const unmatchedExamples = [];
  for (const { index, names, rows, header, nature } of tables.values()) {
    if (!header || nature !== undefined) continue;
    const idColumn = isSystemId(names[0]) ? 0 : names.indexOf('gereksinim no');
    if (idColumn < 0 || (idColumn > 0 && !names.includes('teknik ister no'))) continue;
    const matrix = (names.includes('gosterim') || names.includes('demonstration')) && names.includes('test');
    const natureColumn = names.findIndex((name) => name === 'nitelik' || name === 'nature');
    for (const line of rows) {
      if (line === header) continue;
      const id = keyOf(line.cells[idColumn] || '');
      if (!id) continue;
      if (ids.get(id) !== 1) {
        // Report a bounded set of source IDs, not arbitrary cell contents.
        if (!unmatched.has(id) && unmatchedExamples.length < 10 && /^[\p{L}\p{N}_.-]{1,128}$/u.test(id)) {
          const kind = natureOf(line.cells[natureColumn]);
          unmatchedExamples.push({
            id,
            table: index,
            row: line.meta.rowIndex,
            kind: kind === 'baslik' ? 'heading' : kind === 'gereksinim' ? 'requirement' : 'reference',
            reason: ids.has(id) ? 'duplicate' : 'missing',
          });
        }
        unmatched.add(id);
        continue;
      }
      if (!extras.has(id)) extras.set(id, new Map());
      const fields = extras.get(id);
      line.cells.forEach((value, i) => {
        if (!value || value === '—' || i === idColumn || !names[i] || ['nitelik', 'nature', 'no'].includes(names[i]))
          return;
        const name = header.cells[i];
        const field = fields.get(name) || { values: new Set(), methods: new Set() };
        field.values.add(value);
        const method = isMethod(names[i]) ? value : matrix && /^[xX✓✔]$/.test(value) ? name : '';
        for (const code of methodKeys(method)) field.methods.add(code);
        fields.set(name, field);
      });
    }
  }
  return { extras, unmatched: unmatched.size, unmatchedExamples };
}

function sourceFields(line, table, additional) {
  const attributes = {};
  const attributeLabels = {};
  const methods = new Set();
  const add = (label, value) => {
    if (!value) return;
    const slug = folded(label).replaceAll(' ', '_').slice(0, 50) || 'alan';
    let key = 'sgd_' + slug;
    let n = 1;
    while (key in attributes && attributeLabels[key] !== label) key = 'sgd_' + slug + '_' + ++n;
    if (attributes[key] && attributes[key] !== value) attributes[key] += '\n' + value;
    else attributes[key] = value;
    attributeLabels[key] = label;
  };
  if (table) {
    line.cells.forEach((value, i) => {
      if (i < 2 || !value) return;
      add(table.header.cells[i] || 'Sütun ' + (i + 1), value);
      if (isMethod(table.names[i])) for (const code of methodKeys(value)) methods.add(code);
    });
  }
  for (const [label, field] of additional || []) {
    // A user may edit the method in Word without rebuilding the summary.
    // Do not reintroduce an outdated method from a generated appendix.
    if (table?.names.some(isMethod) && isMethod(folded(label))) continue;
    add(label, [...field.values].join('\n'));
    for (const code of field.methods) methods.add(code);
  }
  return {
    ...(Object.keys(attributes).length ? { attributes, attributeLabels } : {}),
    ...(methods.size ? { plannedVerificationMethod: methodKey([...methods].join(',')) } : {}),
  };
}

function tableLevel(line, table) {
  const title = line.cells[1] || '';
  const number = headingNumber(title);
  if (number) return Math.min(9, number.split('.').length);
  const level = line.meta.secondColumnLevel;
  // Some exporters assign Heading 3 to EVERY row, including chapter titles.
  if (level && table.levels.size > 1) return level;
  return upper(title) ? 1 : 2;
}

function indexSource(text, metadata) {
  const lines = [];
  let offset = 0;
  const rawLines = text.split('\n');
  for (let i = 0; i < rawLines.length; i++) {
    const meta = metadata[i] || {};
    let raw = rawLines[i];
    if (!meta.table && meta.wordLines > 1) {
      const count = Math.min(meta.wordLines, rawLines.length - i);
      raw = rawLines.slice(i, i + count).join('\n');
      i += count - 1;
    }
    lines.push({
      raw,
      meta,
      start: offset + raw.length - raw.trimStart().length,
      end: offset + raw.trimEnd().length,
    });
    offset += raw.length + 1;
  }
  return lines;
}

/** Return null for ordinary Word documents so their existing splitter wins. */
export function readSgd(text, metadata, maxCandidates) {
  if (!metadata?.some((m) => m?.table)) return null;
  const lines = indexSource(text, metadata);
  const tables = readTables(lines);
  const sources = [...tables.values()].filter((t) => t.nature !== undefined);
  const numbered =
    !sources.length &&
    [...tables.values()].some(
      ({ names }) => names.includes('teknik ister no') && names.includes('gereksinim no') && names.some(isMethod),
    );
  if (!sources.length && !numbered) return null;

  const ids = new Map();
  const count = (id) => {
    if (id) ids.set(id, (ids.get(id) || 0) + 1);
  };
  for (const table of sources) {
    for (const line of table.rows) if (line !== table.header) count(keyOf(line.cells[0]));
  }
  // The label is a separate, visible Word paragraph. Associate it only
  // with the immediately following body or native heading in a tabular SGD.
  // Leave orphan labels, free text and unrelated Word styles untouched.
  const labels = new Map();
  const consumed = new Set();
  if (sources.length) {
    for (let i = 0; i + 1 < lines.length; i++) {
      const current = lines[i];
      const next = lines[i + 1];
      if (current.meta.styleId !== 'GitsisSgdClause' || current.meta.table || current.meta.toc) continue;
      const nativeHeading = next.meta.headingLevel && next.meta.styleId === 'Heading' + next.meta.headingLevel;
      if ((!nativeHeading && next.meta.styleId !== 'TDKBody') || next.meta.table || next.meta.toc || !next.raw.trim())
        continue;
      const id = keyOf(current.raw);
      if (!id || id.length > 256 || /[\r\n\t]/.test(id)) continue;
      count(id);
      labels.set(next, id);
      consumed.add(current);
    }
  }
  if (numbered) {
    for (const { meta } of lines) if (!meta.toc && !meta.table) count(labelId(meta.wordNumber));
    if (!ids.size) return null;
  }
  const { extras, unmatched, unmatchedExamples } = supplements(tables, ids);
  const candidates = [];
  const path = [];
  const summary = {
    format: numbered ? 'numbered' : 'table',
    requirements: 0,
    headings: 0,
    missingIds: 0,
    missingNature: 0,
    duplicateIds: [...ids.values()].filter((n) => n > 1).length,
    unmatched,
    ...(unmatchedExamples.length ? { unmatchedExamples } : {}),
    emptyLabels: 0,
    supportingRows: 0,
    withMethods: 0,
  };
  const emit = (line, value, classification, rule, fields = {}) => {
    const seq = candidates.length;
    if (seq >= maxCandidates)
      throw Object.assign(new Error('SGD, içe aktarma sınırını aşıyor.'), {
        code: 'TOO_MANY_CANDIDATES',
        status: 413,
      });
    const title = classification === 'heading' ? value.slice(0, 500) : deriveTitle(value);
    if (classification === 'heading') {
      while (path.length && path.at(-1).level >= fields.level) path.pop();
      summary.headings++;
    }
    if (classification === 'requirement') {
      summary.requirements++;
      if (!fields.clauseNo) summary.missingIds++;
      if (fields.plannedVerificationMethod) summary.withMethods++;
    }
    const headingPath = path.map((x) => x.title);
    candidates.push({
      id: 'c' + seq,
      seq,
      kind: line.meta.table ? 'row' : classification === 'heading' ? 'heading' : 'paragraph',
      clauseNo: '',
      fullClauseNo: fields.clauseNo || '',
      level: null,
      headingPath,
      section: headingPath.at(-1) || '',
      page: null,
      start: line.start,
      end: line.end,
      text: value,
      title,
      classification,
      confidence: rule === 'sgd-untyped' ? 0.5 : 1,
      rule,
      rules: [rule],
      decision: null,
      ...fields,
    });
    if (classification === 'heading') path.push({ level: fields.level, title });
  };

  // A Word table is one document node. The rich-text cell/byte limits
  // are enforced when rendering, independently of preview pagination.
  const supporting = (table) => {
    const first = table.rows[0];
    const last = table.rows.at(-1);
    emit({ ...first, end: last.end }, table.rows.map((r) => r.raw).join('\n'), 'information', 'sgd-table', {
      sgdTable: { index: table.index, first: first.meta.rowIndex, last: last.meta.rowIndex, whole: true },
    });
    summary.supportingRows += table.rows.length;
  };

  let pending;
  const orphan = () => {
    if (!pending) return;
    summary.emptyLabels++;
    emit(pending, pending.meta.wordNumber, 'information', 'sgd-label', { clauseNo: labelId(pending.meta.wordNumber) });
    pending = null;
  };
  const headers = new Set();
  for (const line of lines) {
    const { raw, meta, cells } = line;
    if (meta.toc || consumed.has(line)) continue;
    if (meta.table) {
      orphan();
      const table = tables.get(meta.tableIndex);
      if (table.nature === undefined) {
        if (line === table.header) supporting(table);
        continue;
      }
      if (
        line === table.header ||
        !raw.trim() ||
        (cells.length === table.names.length && cells.every((v, i) => folded(v) === table.names[i]))
      )
        continue;
      const clauseNo = cells[0] || '';
      const nature = natureOf(cells[table.nature]);
      const title = nature === 'gereksinim' && meta.sgdTitle;
      const hasTitle = title && (cells[1] === title || cells[1]?.startsWith(title + ' '));
      const statement = hasTitle ? cells[1].slice(title.length).trim() : cells[1];
      const imageOnly = !statement && meta.tableImages?.includes(2);
      const value = statement || (imageOnly ? '[Görsel]' : hasTitle ? title : cells.filter(Boolean).join(' · '));
      const heading = nature === 'baslik' || (!nature && headingNumber(value) && upper(value));
      const classification = heading ? 'heading' : nature === 'gereksinim' ? 'requirement' : 'information';
      if (!nature && !heading) summary.missingNature++;
      const wordCell = {
        table: table.index,
        row: meta.rowIndex,
        column: 2,
        unmapped: 0,
        ...(hasTitle && (statement || imageOnly) ? { title } : {}),
        ...(imageOnly ? { imageOnly } : {}),
      };
      emit(line, value, classification, nature || heading ? 'sgd-row' : 'sgd-untyped', {
        clauseNo,
        ...(hasTitle ? { title, explicitTitle: true } : {}),
        wordCell,
        level: heading ? tableLevel(line, table) : null,
        ...(!headers.has(table.index) ? { wordHeader: { table: table.index, row: table.header.meta.rowIndex } } : {}),
        ...sourceFields(line, table, extras.get(keyOf(clauseNo))),
      });
      headers.add(table.index);
      continue;
    }

    const id = numbered && labelId(meta.wordNumber);
    if (id || meta.headingLevel) orphan();
    const body = raw.trim();
    if (!body) {
      if (id) pending = line;
      continue;
    }
    if (id || pending) {
      const clauseNo = id || labelId(pending.meta.wordNumber);
      const value = id && body.startsWith(meta.wordNumber) ? body.slice(meta.wordNumber.length).trim() : body;
      emit(line, value || body, 'requirement', 'sgd-number', {
        clauseNo,
        ...sourceFields(line, null, extras.get(clauseNo)),
      });
      pending = null;
    } else if (meta.headingLevel) {
      // The extractor prepends Word's computed list label. The document tree
      // numbers the heading again, but literal digits in the title must stay.
      const prefix = meta.wordNumber && meta.wordNumber + ' ';
      const title = prefix && body.startsWith(prefix) ? body.slice(prefix.length).trim() : body;
      emit(line, title || body, 'heading', 'sgd-heading', {
        level: meta.headingLevel,
        clauseNo: labels.get(line) || '',
      });
    } else {
      emit(line, body, 'information', 'sgd-paragraph', { clauseNo: labels.get(line) || '' });
    }
  }
  orphan();
  // Some Word table lists cache only "Tablo . Title <tab> page".
  // A single matching numbered caption is evidence; row order is not.
  const captions = new Map();
  for (const c of candidates) {
    if (c.kind !== 'paragraph') continue;
    const m = /^(Tablo|Table)\s+(\d+)\.\s*(.+)$/iu.exec(c.text);
    if (!m) continue;
    const key = folded(m[1] + ' ' + m[3]);
    captions.set(key, captions.has(key) ? null : m[2]);
  }
  for (const c of candidates) {
    if (c.kind !== 'paragraph') continue;
    const entry = /^(Tablo|Table)\s+\.\s*([^\t]+)\t\d+$/iu.exec(c.text);
    const number = entry && captions.get(folded(entry[1] + ' ' + entry[2]));
    if (number) {
      c.sourceCaption = c.text;
      c.text = c.text.replace('.', number + '.');
      c.title = deriveTitle(c.text);
    }
  }
  return { candidates, summary };
}
