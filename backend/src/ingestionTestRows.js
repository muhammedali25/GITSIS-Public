import { bad } from './chainCommon.js';
import { runXlsxTask } from './xlsxProcess.js';
import { MAX_TABLE_MAPS } from './captureRules.js';
import { tadWordRows } from './tadWord.js';

// Normalize column captions only. A test code is an identifier, including its
// punctuation and case. Never infer a destination from similar descriptions.
const caption = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]/g, '');
const roles = {
  id: /^(id|kod|code|textid|test(case|senaryosu|maddesi)?(id|textid|no|numarasi|number|kodu|kod|code|kimligi)|madde(no|kodu|id))$/,
  title: /^(title|baslik|test(case|senaryosu)?(title|name|adi|basligi))$/,
  text: /^(text|metin|description|aciklama|test(case)?(text|metni|description|aciklamasi|tanimi|amac[i]?|objective))$/,
  preconditions: /^(preconditions?|prerequisites?|prerequisiteconditions?|onkosul(lar)?|onsart(lar)?|testonkosullari)$/,
  action:
    /^(actions?|eylem|islem|steps?|adim(lar)?|test(case)?(steps?|adim(i|lari)?|actions?|islemi)|step(action|description)|adim(aciklamasi|tanimi)|(islem|uygulama)adimi)$/,
  expected:
    /^(expected(results?|outputs?|outcomes?)?|beklenen((test)?sonuc(lar|u)?|cikti(lar)?|deger)?|expectedresulttext)$/,
  stepNo: /^(no|sira(no)?|step(no|number|index)|adim(no|numarasi)|testadimno)$/,
};
const invalid = () => bad('Test sütunlarını ve test kimliklerini kontrol edin.', 422, 'TEST_REVISION_COLUMNS');

function headers(cells, maps, labelled) {
  const names = cells.map(caption);
  const overrides = maps.find((map) =>
    Object.values(map).every((ref) => (Number.isInteger(ref) ? ref <= names.length : names.includes(caption(ref)))),
  );
  if (maps.length && !overrides) return null;
  const cols = {};
  // An explicit mapping wins even when its caption also names another
  // field, including "No" used as a test code.
  const claimed = new Set();
  for (const [key, ref] of Object.entries(overrides ?? {})) {
    const index = Number.isInteger(ref) ? ref - 1 : names.indexOf(caption(ref));
    if (claimed.has(index) || (typeof ref === 'string' && names.lastIndexOf(caption(ref)) !== index)) throw invalid();
    cols[key] = index;
    claimed.add(index);
  }
  for (const [key, pattern] of Object.entries(roles)) {
    if (cols[key] != null) continue;
    const matches = names.flatMap((name, i) => (!claimed.has(i) && pattern.test(name) ? [i] : []));
    // Native Word exports use "Step | Test Step" or "Adım | Test Adımı".
    if (key === 'action' && matches.length === 2 && cols.stepNo == null) {
      const number = matches.filter((i) => /^(adim|step)$/.test(names[i]));
      if (number.length === 1) {
        cols.stepNo = number[0];
        matches.splice(matches.indexOf(number[0]), 1);
      }
    }
    if (matches.length) cols[key] = matches.length === 1 ? matches[0] : -1;
  }
  if (cols.id == null && !(labelled && cols.action != null && cols.expected != null)) return null;
  if (!['title', 'text', 'action', 'expected', 'preconditions'].some((key) => cols[key] != null)) return null;
  if (Object.values(cols).includes(-1)) throw invalid();
  return cols;
}

function mappings(tableMaps) {
  if (tableMaps == null) return [];
  if (!Array.isArray(tableMaps) || tableMaps.length > MAX_TABLE_MAPS) throw invalid();
  return tableMaps.map((entry) => {
    const map = {};
    for (const key of Object.keys(roles)) {
      const ref = entry?.columns?.[key];
      if (ref == null) continue;
      if (typeof ref === 'string' && ref.length <= 200 && caption(ref)) map[key] = ref.trim();
      else if (Number.isInteger(ref) && ref > 0 && ref <= 16384) map[key] = ref;
      else throw invalid();
    }
    if (!Object.keys(map).length) throw invalid();
    return map;
  });
}

function caseLabel(raw, meta, allowBare) {
  const line = raw.trim();
  const tagged = line.match(/^([^:]+):\s*(\S+)$/);
  if (tagged && roles.id.test(caption(tagged[1]))) return { textId: tagged[2] };
  const match = line.match(/^(?:\d+(?:\.\d+)*\.?\s+)?(\S+)(\s+—\s+|\s{2,})(.+)$/);
  if (match && (match[2].includes('—') || /\d/.test(match[1]))) return { textId: match[1], title: match[3].trim() };
  if (
    /^\S+$/.test(line) &&
    /\d/.test(line) &&
    (meta?.styleId === 'Label' || ((allowBare || meta?.headingLevel) && /^[\w.]+-\S+$/u.test(line)))
  )
    return { textId: line };
}

// Flat Word tables can put the case ID and its fields immediately above the
// table. A requirement, a step number or a general heading is not a test ID.
const wordCase = /^(?:\d+(?:\.\d+)*\.?\s+)?((?:[\p{L}\p{N}._-]{1,110}[-_])?(?:TC|TEST|TAD)[-_]\d+)\s*:\s*(\S.*)$/iu;
const sourceId = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,119}$/u;

function wordField(line) {
  const pair = /^([^:]{1,80}):\s*(\S.*)$/.exec(line);
  if (!pair) return;
  const name = caption(pair[1]);
  const value = pair[2];
  if (/^(amac|purpose|objective)$/.test(name) || roles.text.test(name)) return { key: 'text', value };
  if (roles.preconditions.test(name)) return { key: 'preconditions', value };
  if (/^(adreslenen|kaynak)?gereksinim(ler)?(id|no)?$|^(addressed|source)?requirements?(ids?)?$/.test(name)) {
    const ids = value.split(/[,;]/).map((v) => v.trim());
    if (ids.every((id) => sourceId.test(id) && /\d/.test(id)))
      return { key: 'addressed', value: [...new Set(ids)].join(', ') };
  }
}

function wordNotice(hints, location, code = location.table ? 'DOCX_TABLE_UNMAPPED' : 'DOCX_CONTENT_UNSUPPORTED') {
  const rich = (hints.rich ??= {});
  const warnings = (rich.warnings ??= []);
  if (!warnings.includes(code)) warnings.push(code);
  const issues = (rich.issues ??= []);
  if (issues.length < 100) issues.push({ code, ...location });
}

function sourceTad(addressed = []) {
  return { sourceOnly: true, addressed, tables: [], groups: [], stepRefs: [], notes: [] };
}

const noteLabel = /^(?:Sonuç|Not)\s*:/iu;
const coverLabel =
  /^(?:kapak|onkapak|cover|titlepage|belgeno|dokumanno|documentno|projeadi|projectname|hazirlayan|onaylayan|gizlilik|classification|revizyon|surum|version)/;

function plainSection(text, meta, scope) {
  if (
    meta?.hidden ||
    meta?.pageBefore ||
    meta?.pageAfter ||
    meta?.wordLines > 1 ||
    /[\p{Cc}\p{Cf}]/u.test(text) ||
    [meta?.styleId, meta?.style].some((s) => s && /^(?:title|subtitle|cover|kapak)/.test(caption(s)))
  )
    return false;
  if (!scope) return !meta?.headingLevel && text.replace(noteLabel, '').trim().length > 0;
  // A cover title alone is not a section. Require both Word structure and
  // the opening section number, and preserve the number as printed.
  return meta.headingLevel === 1 && /^1[.)]?\s+\p{L}[^:[\]]*$/u.test(text) && !coverLabel.test(caption(text.slice(1)));
}

// Only document-level prose belongs in the existing TDK 21 section bodies.
// Wait for the table and its source ID to be resolved before accepting it.
function applyFlatOutline(tables, candidates, hints) {
  const [table] = tables;
  const { sections, lastParagraph } = table;
  const [c] = candidates;
  const warnings = hints.rich?.warnings ?? [];
  const headings = sections.filter((s) => s.key === 'kapsam').length;
  const mapped =
    tables.length === 1 &&
    table.tableIndex &&
    !table.some((row) => row.unsafe) &&
    candidates.length === 1 &&
    !c.issue &&
    c.steps.length &&
    c.steps.every((step) => step.action && step.expected) &&
    (table.context ? table.context.matched : table.before === headings && sourceId.test(c.textId)) &&
    !warnings.some((w) => ['DOCX_RICH_UNVERIFIED', 'DOCX_RICH_LIMIT', 'DOCX_REVIEW_MARKUP'].includes(w));
  const common = {};
  for (const { key, paragraph, text, safe } of sections) {
    const scope = key === 'kapsam';
    const unique = scope
      ? paragraph === 1 && headings === 1 && !table.pageBreak
      : paragraph === lastParagraph && paragraph === table.before + 1;
    if (text.length > (scope ? 500 : 4000)) {
      wordNotice(hints, { paragraph }, 'DOCX_TAD_TEXT_LIMIT');
    } else if (!mapped || !unique || !safe) {
      wordNotice(hints, { paragraph }, 'DOCX_TAD_TEXT_SKIPPED');
    } else common[key] = text;
  }
  if (Object.keys(common).length) {
    c.tad ??= sourceTad();
    c.tad.outline = { common, preparations: {} };
  }
}

function wordContext(lines, hints) {
  const headings = lines.filter((line) => line.heading || line.native);
  let ambiguous = false;
  const warn = (line) => {
    ambiguous = true;
    wordNotice(hints, { paragraph: line.paragraph });
  };
  const heading = headings.length === 1 && headings[0].heading ? headings[0] : null;
  const fields = new Map();
  for (const line of lines) {
    if (line === heading || (line.native && headings.length === 1)) continue;
    if (!heading || line.start < heading.start || !line.key) {
      warn(line);
      continue;
    }
    const prior = fields.get(line.key);
    if (prior && prior.value !== line.value) {
      warn(line);
      prior.ambiguous = true;
    } else if (!prior) fields.set(line.key, line);
  }
  if (!heading) return;
  const [textId, title] = heading.heading;
  return {
    textId,
    apply(cases) {
      const c = cases[0];
      if (cases.length !== 1 || c.textId !== textId || !c.steps.length) {
        warn(heading);
        for (const line of fields.values()) warn(line);
        return;
      }
      c.start = heading.start;
      if (c.title && c.title !== title) warn(heading);
      else c.title = title;
      for (const [key, line] of fields) {
        if (line.ambiguous || (c[key] && c[key] !== line.value)) {
          warn(line);
        } else if (key === 'addressed') {
          // Source notes alone do not assert a project Verifies link.
          c.tad = sourceTad(line.value.split(', '));
          if (c.steps.some((s) => !s.action || !s.expected)) c.issue ??= 'TAD_INCOMPLETE_STEP';
        } else c[key] = line.value;
      }
      this.matched = !ambiguous;
    },
  };
}

function textTables(text, hints, word) {
  const tables = [];
  const sections = word && hints.newTadWord ? [] : null;
  let pageBreak = false;
  let paragraphs = [];
  let paragraph = 0;
  // The Word reader verifies these cells against the extracted rows. They
  // retain internal line breaks, including multi-paragraph instructions.
  const verified = new Map();
  const unsafeParagraphs = new Set();
  for (const unit of hints.rich?.units ?? []) {
    if (unit.kind === 'row') verified.set(unit.tableIndex + ':' + unit.rowIndex, unit);
    else if (sections && (unit.unsupported || unit.images)) unsafeParagraphs.add(unit.start);
  }
  let start = 0;
  let group;
  let label;
  const lines = text.split('\n', 250001);
  if (lines.length > 250000) throw bad('Kaynak satır sınırını aşıyor.', 413, 'EXTRACT_LIMIT');
  for (const [i, raw] of lines.entries()) {
    const meta = hints.lineMeta?.[i];
    // A native TOC remains in the source for offsets, but is not body prose.
    // Count only after the leading index, and leave revisions untouched.
    if (sections && !tables.length && !paragraph && meta?.toc) {
      start += raw.length + 1;
      continue;
    }
    if (sections && !tables.length && (meta?.pageBefore || meta?.pageAfter)) pageBreak = true;
    const unit = meta?.table && verified.get(meta.tableIndex + ':' + meta.rowIndex);
    const cells = unit?.cells ?? raw.split('\t');
    if (meta?.toc || (!meta?.table && cells.length === 1)) {
      // The native Word writer places the case code above the details and
      // result tables. A bare number in the "Step" column is never that code.
      const next =
        !meta?.toc &&
        !(word && (meta?.wordImage || meta?.cachedReference)) &&
        caseLabel(
          raw,
          meta,
          !label || group?.some((row) => row.cells.some((cell) => roles.expected.test(caption(cell)))),
        );
      if (word && raw.trim()) {
        paragraph++;
        const line = raw.trim();
        const safe = !meta?.toc && !meta?.wordImage && !meta?.cachedReference;
        const heading = safe && wordCase.exec(line);
        const field = safe && wordField(line);
        if (meta?.toc || (!heading && !field && !next && (meta?.headingLevel || line.startsWith('# ')))) {
          for (const pending of paragraphs) wordNotice(hints, { paragraph: pending.paragraph });
          paragraphs = [];
        }
        if (heading && heading[1].length <= 120)
          paragraphs.push({ paragraph, start, heading: [heading[1], heading[2]] });
        else if (next) paragraphs.push({ paragraph, start, native: true });
        else if (sections && !field && !heading && (tables.length ? noteLabel.test(line) : meta?.headingLevel)) {
          const scope = !tables.length;
          const begin = start + raw.length - raw.trimStart().length;
          sections.push({
            key: scope ? 'kapsam' : 'notlar',
            paragraph,
            text: line,
            safe: safe && !unsafeParagraphs.has(begin) && plainSection(line, meta, scope),
          });
        } else if (!meta?.toc && !/^(testproseduru|testprocedure)$/.test(caption(line)))
          paragraphs.push({ paragraph, start, ...field });
      }
      if (next) label = next;
      else if (meta?.toc || meta?.headingLevel || raw.startsWith('# ')) label = null;
      group = null;
    } else {
      if (meta?.table && meta.rowIndex === 1) group = null;
      if (!group) {
        group = [];
        if (word) {
          // A native label must not override a competing explicit heading.
          if (paragraphs.some((line) => line.heading)) label = null;
          group.context = wordContext(paragraphs, hints);
          group.tableIndex = meta?.tableIndex;
          if (sections) {
            group.before = paragraph;
            group.pageBreak = pageBreak;
          }
          paragraphs = [];
        }
        tables.push(group);
      }
      const row = [];
      cells.forEach((value, k) => {
        row[meta?.grid?.[k] ?? k] = value;
      });
      group.push({
        cells: row,
        start,
        end: start + raw.length,
        label,
        unsafe: Boolean(meta?.tableImages?.length || unit?.unsupported || unit?.images),
      });
      if (cells.length === 1) {
        const procedure = cells[0].trim().match(/^(\S+)\s+Test (?:Procedures|Prosedürleri)$/i);
        if (procedure) label = { textId: procedure[1] };
      }
    }
    start += raw.length + 1;
  }
  for (const pending of paragraphs) wordNotice(hints, { paragraph: pending.paragraph });
  if (sections?.length && tables.length) {
    tables[0].sections = sections;
    tables[0].lastParagraph = paragraph;
  }
  return tables;
}

export async function testRevisionRows(file, text, hints, tableMaps, limit) {
  const maps = mappings(tableMaps);
  if (!['.xlsx', '.docx', '.csv', '.txt'].includes(file.ext)) throw invalid();
  if (file.ext === '.docx' && hints.rich?.warnings?.includes('DOCX_HIDDEN_CONTENT')) {
    if (hints.newTadWord) throw bad('Gizli içerik nedeniyle TAD aktarılmadı.', 422, 'TAD_HIDDEN_CONTENT');
    throw invalid();
  }
  if (file.ext === '.docx' && !hints.lineMeta) throw invalid();
  if (file.ext === '.docx' && !maps.length) {
    const cases = tadWordRows(text, hints, limit);
    if (cases) return cases;
  }
  const workbook =
    file.ext === '.xlsx'
      ? await runXlsxTask(hints.newWorkbook ? 'test-import' : 'test-revision-preview', file.content)
      : null;
  const tables = workbook?.tables ?? textTables(text, hints, file.ext === '.docx');
  const report = workbook?.report;
  if (report) {
    hints.sheetReview = { hidden: report.hidden, covers: report.covers, structure: report.structure, sheets: [] };
  } else if (workbook) {
    // A revision keeps its original row offsets and mapping. Do not add
    // worksheet names, cell labels or other source data to its summary.
    hints.sheetReview = { structure: workbook.structure };
  }
  const candidates = [];
  for (const [sheetIndex, rows] of tables.entries()) {
    const review = report && { name: report.names[sheetIndex], skipped: 0, mapped: [], unused: [] };
    if (review) hints.sheetReview.sheets.push(review);
    const first = candidates.length;
    let cols;
    let current;
    let header;
    let ambiguousStep;
    for (const row of rows) {
      const cells = Array.from(row.cells, (v) => v?.trim() || '');
      if (!cells.some(Boolean)) continue;
      if (!cols) {
        cols = headers(cells, maps, rows.context || row.label);
        if (cols) {
          header = cells;
          if (review) {
            review.mapped = Object.entries(cols).map(([field, index]) => ({
              field,
              column: index + 1,
              title: cells[index]?.slice(0, 100),
            }));
            review.unused = cells.flatMap((title, index) =>
              !Object.values(cols).includes(index) && title ? [{ column: index + 1, title: title.slice(0, 100) }] : [],
            );
          }
          ambiguousStep = cols.stepNo == null && /^(adim|step)$/.test(caption(header[cols.action] || ''));
        } else if (review) review.skipped++;
        continue;
      }
      if (cells.length === header.length && cells.every((value, i) => value === header[i])) continue;
      const get = (key) => cells[cols[key]] || '';
      const textId = cols.id == null ? (rows.context?.textId ?? row.label?.textId) : get('id');
      if (!current || (textId && current.textId !== textId)) {
        if (candidates.length >= limit) throw bad('Çok fazla test adayı.', 413, 'TOO_MANY_CANDIDATES');
        current = {
          id: 'c' + (candidates.length + 1),
          seq: candidates.length,
          classification: 'requirement',
          confidence: 1,
          rule: 'test-revision',
          rules: ['test-revision'],
          textId: textId || '',
          clauseNo: textId || '',
          fullClauseNo: textId || '',
          title: cols.id == null && !rows.context ? row.label?.title || '' : '',
          text: '',
          preconditions: '',
          steps: [],
          start: row.start,
        };
        candidates.push(current);
      }
      current.end = row.end ?? row.start + row.cells.join('\t').length;
      for (const key of ['title', 'text', 'preconditions']) {
        const value = get(key);
        if (value && current[key] && current[key] !== value) current.issue = 'REVISION_AMBIGUOUS';
        if (value) current[key] = value;
      }
      const action = get('action');
      const expected = get('expected');
      // A step ordinal by itself cannot replace an instruction.
      if (ambiguousStep && /^\d+\.?$/.test(action)) current.issue = 'INVALID_TEST_DEFINITION';
      if (row.unsafe) current.issue = 'DOCX_RICH_REVISION_REVIEW';
      if (action || expected || (get('stepNo') && (cols.action != null || cols.expected != null))) {
        if (get('stepNo') && Number(get('stepNo').replace(/\.$/, '')) !== current.steps.length + 1)
          current.issue = 'TEST_STEP_SEQUENCE';
        current.steps.push({ action, expected });
      }
    }
    rows.context?.apply(candidates.slice(first));
    if (rows.tableIndex && first === candidates.length) wordNotice(hints, { table: rows.tableIndex });
  }
  if (!candidates.length) throw invalid();
  if (tables[0].sections) applyFlatOutline(tables, candidates, hints);
  return candidates;
}
