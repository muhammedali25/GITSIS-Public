import { bad } from './chainCommon.js';
import { runXlsxTask } from './xlsxProcess.js';
import { MAX_TABLE_MAPS } from './captureRules.js';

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

function textTables(text, hints) {
  const tables = [];
  // The Word reader verifies these cells against the extracted rows. They
  // retain internal line breaks, including multi-paragraph instructions.
  const verified = new Map();
  for (const unit of hints.rich?.units ?? []) {
    if (unit.kind === 'row') verified.set(unit.tableIndex + ':' + unit.rowIndex, unit);
  }
  let start = 0;
  let group;
  let label;
  const lines = text.split('\n', 250001);
  if (lines.length > 250000) throw bad('Kaynak satır sınırını aşıyor.', 413, 'EXTRACT_LIMIT');
  for (const [i, raw] of lines.entries()) {
    const meta = hints.lineMeta?.[i];
    const unit = meta?.table && verified.get(meta.tableIndex + ':' + meta.rowIndex);
    const cells = unit?.cells ?? raw.split('\t');
    if (meta?.toc || (!meta?.table && cells.length === 1)) {
      // The native Word writer places the case code above the details and
      // result tables. A bare number in the "Step" column is never that code.
      const next =
        !meta?.toc &&
        caseLabel(
          raw,
          meta,
          !label || group?.some((row) => row.cells.some((cell) => roles.expected.test(caption(cell)))),
        );
      if (next) label = next;
      else if (meta?.toc || meta?.headingLevel || raw.startsWith('# ')) label = null;
      group = null;
    } else {
      if (meta?.table && meta.rowIndex === 1) group = null;
      if (!group) {
        group = [];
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
  return tables;
}

export async function testRevisionRows(file, text, hints, tableMaps, limit) {
  const maps = mappings(tableMaps);
  if (!['.xlsx', '.docx', '.csv', '.txt'].includes(file.ext)) throw invalid();
  if (file.ext === '.docx' && (!hints.lineMeta || hints.rich?.warnings?.includes('DOCX_HIDDEN_CONTENT')))
    throw invalid();
  const tables = file.ext === '.xlsx' ? await runXlsxTask('test-revision', file.content) : textTables(text, hints);
  const candidates = [];
  for (const rows of tables) {
    let cols;
    let current;
    let header;
    let ambiguousStep;
    for (const row of rows) {
      const cells = Array.from(row.cells, (v) => v?.trim() || '');
      if (!cells.some(Boolean)) continue;
      if (!cols) {
        cols = headers(cells, maps, row.label);
        if (cols) {
          header = cells;
          ambiguousStep = cols.stepNo == null && /^(adim|step)$/.test(caption(header[cols.action] || ''));
        }
        continue;
      }
      if (cells.length === header.length && cells.every((value, i) => value === header[i])) continue;
      const get = (key) => cells[cols[key]] || '';
      const textId = cols.id == null ? row.label?.textId : get('id');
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
          title: cols.id == null ? row.label?.title || '' : '',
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
  }
  if (!candidates.length) throw invalid();
  return candidates;
}
