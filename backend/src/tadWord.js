// TAD / TDK 21. Use the verified Word line/row coordinates, never filenames,
// TOC entries, the last verdict column or an approximate match on a title.
import { bad } from './chainCommon.js';
import { tadHeadings, tadHeadingText } from './tadFields.js';

// Lines of a section that are not read as its text. ingestionTestRevision.js compares with the same rule.
export const WORD_CAPTION = /^(?:Tablo|Şekil|Table|Figure)\s+\d+/iu;
export const WORD_DASH = /^[-–—]$/;

const key = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]/g, '');
const sections = {
  refs: /^(adreslenengereksinim(ler)?|dogrulanangereksinimler|addressedrequirements|requirementscovered)$/,
  preconditions: /^(onkosul(lar)?|onsartlar|testonkosullari|preconditions?|prerequisites?)$/,
  inputs: /^(testgirdileri|girdiler|testinputs?|inputs)$/,
  expected: /^(beklenentestsonuclari|expectedtestresults)$/,
  criteria:
    /^(testsonuclarinidegerlendirmekriteri|degerlendirmekriterleri|degerlendirmekriteri|evaluationcriteria|acceptancecriteria|kriter|criterion)$/,
  procedure: /^(testproseduru|testprosedurleri|testprocedures?|testadimlari|teststeps)$/,
  constraints: /^(varsayimvekisitlar|varsayimlarvekisitlar|kisitlar|constraints|assumptionsandconstraints)$/,
};
const section = (s) => Object.keys(sections).find((k) => sections[k].test(key(s)));
const cleanTitle = (s) => s.replace(/^\d+(?:\.\d+)*\.?\s+/, '').trim();
const bracket = (s, numbered = false) => {
  const line = cleanTitle(s);
  const front = /^\[([^\s[\]]{1,120})\]\s*(.*)$/.exec(line);
  const end = /^(.*?)\s*\[([^\s[\]]{1,120})\]$/.exec(line);
  if (!front && !end) return;
  const [textId, title] = front ? [front[1], front[2]] : [end[2], end[1]];
  if (numbered || (/\d/.test(textId) && /[\p{L}_-]/u.test(textId))) return { textId, title: title.trim() };
};
const tagged = (s) => {
  const m = cleanTitle(s).match(/^([^\s]{1,120})\s+(?:—\s+|\s+)(.+)$/);
  return bracket(s) || (m && /\d/.test(m[1]) ? { textId: m[1], title: m[2].trim() } : null);
};
// TDK 21 exports use literal section numbers, even when Word gives the
// paragraph a body style. The section path and the printed ID are independent.
const pathOf = (s) => /^([1-9](?:\.\d+){0,3})\.?\s+/.exec(s)?.[1].split('.').map(Number);
const headingLabel = (s, numbered = false) => {
  const label = (numbered && bracket(s, true)) || tagged(s);
  if (label) return label;
  const m = /^([\p{L}\p{N}._-]+-TAD-\d+)(?:\s+(.+))?$/iu.exec(cleanTitle(s));
  return m ? { textId: m[1], title: m[2] || '' } : null;
};
const commonKeys = ['kimlik', 'sistem', 'ozet'];
const prepKeys = ['donanim', 'yazilim', 'diger'];
const commonNames = [
  /^(tanim|kimlik|identification)$/,
  /^(sistemegenelbakis|systemoverview)$/,
  /^(dokumanagenelbakis|documentoverview)$/,
];
const prepNames = [
  /^(donanimhazirli(?:gi|klari)|hardwarepreparations?)$/,
  /^(yazilimhazirli(?:gi|klari)|softwarepreparations?)$/,
  /^(digertestoncesihazirliklar|otherpretestpreparations?)$/,
];
const rootNames = new Map([
  ['kapsam', 1],
  ['scope', 1],
  ['referanslar', 2],
  ['referenceddocuments', 2],
  ['testhazirliklari', 3],
  ['testpreparations', 3],
  ['testtanimlari', 4],
  ['testdescriptions', 4],
  ['gereksinimlerinizlenebilirligi', 5],
  ['requirementstraceability', 5],
  ['notlar', 6],
  ['notes', 6],
]);

function categoryOf(body, position) {
  const label = headingLabel(body);
  const code = label?.textId;
  const number = Number(/-(\d+)$/.exec(code)?.[1]);
  const title = (label ? label.title : cleanTitle(body)).replace(/\s+/g, ' ').trim();
  const category = { position, title };
  if (code && code.endsWith('-' + number) && number > 0 && number <= 99900 && number % 100 === 0) {
    category.code = code;
    category.number = number;
  } else if (code) category.title = cleanTitle(body);
  return category;
}
const header = (cells) => {
  const names = cells.map(key);
  const action = names.findIndex((n) => /^(testadimi|teststep|action|eylem|islem)$/.test(n));
  const expected = names.findIndex((n) =>
    /^(beklenensonuc|beklenencikti|expected(?:results?)?|expectedoutcome)$/.test(n),
  );
  if (action < 0 || expected < 0 || names.some((n) => /^(testid|testkodu|testcaseid|id)$/.test(n))) return;
  const ordinal = names.findIndex((n) => /^(adim|adimno|testadimno|step|stepno|no|stepnumber)$/.test(n));
  const ag = names.findIndex((n) =>
    /^(ag|adreslenengereksinim(?:ler)?|gereksinim(?:no)?|requirements?(?:covered)?|addressedrequirements?)$/.test(n),
  );
  return { action, expected, ordinal, ag };
};

function wordLines(text, hints) {
  const exact = new Map(
    (hints.rich?.units || []).filter((u) => u.kind === 'row').map((u) => [u.tableIndex + ':' + u.rowIndex, u]),
  );
  let start = 0;
  const lines = text.split('\n', 250001);
  if (lines.length > 250000) throw bad('Kaynak satır sınırını aşıyor.', 413, 'EXTRACT_LIMIT');
  return lines
    .map((raw, i) => {
      const meta = hints.lineMeta[i] || {};
      const at = start;
      start += raw.length + 1;
      if (meta.toc || !raw.trim()) return null;
      const line = {
        start: at,
        end: start - 1,
        depth: meta.headingLevel || Number(/^Heading([1-9])$/i.exec(meta.styleId)?.[1]) || 0,
        body: raw.trim(),
        image: meta.wordImage,
      };
      if (meta.table) {
        const unit = exact.get(meta.tableIndex + ':' + meta.rowIndex);
        const physical = unit?.cells ?? raw.split('\t');
        const cells = [];
        physical.forEach((v, j) => {
          cells[meta.grid?.[j] ?? j] = (v || '').trim();
        });
        return {
          ...line,
          cells: Array.from(cells, (v) => v || ''),
          table: meta.tableIndex,
          row: meta.rowIndex,
          reference: meta.cachedReference,
          unsafe: Boolean(meta.tableImages?.length || unit?.images || (unit?.unsupported && !meta.cachedReference)),
        };
      }
      // Some readers include the Word list label in the text, others
      // supply it only as metadata. Never strip a literal case number twice.
      if (meta.wordNumber && line.body.startsWith(meta.wordNumber + ' ')) {
        line.body = line.body.slice(meta.wordNumber.length).trim();
      }
      // Only our marked Heading 4 carries a custom label. A number typed in
      // the label must not start another case or become an outline path.
      const marked = line.depth === 4 && tadHeadings[meta.tadHeading - 1];
      if (marked) return { ...line, field: marked.field, headingKey: marked.key };
      line.path = pathOf(line.body) ?? (meta.wordNumber && pathOf(meta.wordNumber + ' '));
      line.field = section(cleanTitle(line.body));
      if (line.path?.[0] === 4 && (line.path.length === 3 || (line.path.length === 4 && line.field)))
        line.depth = line.path.length;
      return line;
    })
    .filter(Boolean);
}

// Read the narrative once, outside the test fields. An exported 3.x and
// 4.x can appear in different orders. Prefer a shared printed code, and use
// the section position only where at least one side has no printed code.
function readOutline(lines, limit) {
  const common = {};
  const preparations = new Map();
  const cases = new Map();
  let root, position, target, language;
  const addGroup = (map, pos, body) => {
    if (map.size >= limit && !map.has(pos)) throw bad('Çok fazla test grubu.', 413, 'TOO_MANY_CANDIDATES');
    const category = categoryOf(body, pos);
    if (category.title.length > (map === cases ? 450 : 500) || !Number.isSafeInteger(pos) || pos <= 0)
      throw bad('Test grubu başlığını kontrol edin.', 422, 'TEST_REVISION_COLUMNS');
    if (map.has(pos)) throw bad('Grup numarası birden fazla başlıkta kullanılmış.', 422, 'TEST_REVISION_COLUMNS');
    map.set(pos, { category, texts: {} });
  };
  for (const [i, line] of lines.entries()) {
    if (line.cells) {
      if (root === 4) line.position = position;
      continue;
    }
    const { path, depth, body } = line;
    const name = key(cleanTitle(body));
    if (depth === 1 || (path?.length === 1 && rootNames.has(name))) {
      root = rootNames.get(name) ?? path?.[0];
      position = target = null;
      line.depth = 1;
      if (['scope', 'testpreparations', 'testdescriptions'].includes(name)) language = 'en';
      continue;
    }
    if (path?.length === 2 || depth === 2) {
      const slot = commonNames.findIndex((re) => re.test(name)) + 1;
      let sectionNo = path?.length === 2 ? path[0] : (root ?? (slot ? 1 : undefined));
      // A pasted excerpt may start at Heading2 without its Heading1.
      // Only a printed group ID and a structural cue identify that pair.
      const next = lines[i + 1];
      if (!path && depth === 2 && categoryOf(body, 1).number) {
        if (next?.path?.[0] === 4 && next.path.length === 3) sectionNo = 4;
        else if (
          /(?:hazirliklar|preparations)$/.test(name) ||
          (next?.depth === 3 && prepNames.some((re) => re.test(key(cleanTitle(next.body)))))
        )
          sectionNo = 3;
      }
      if (sectionNo === 1 && (slot || (path?.length === 2 && (!root || root === 1)))) {
        root = 1;
        const k = commonKeys[(path?.[1] ?? slot) - 1];
        target = k ? (common[k] ??= []) : null;
        if (['identification', 'systemoverview', 'documentoverview'].includes(name)) language = 'en';
        line.outlineHeading = true;
        continue;
      }
      // Older files also use Heading2 for a single case with Heading3 fields.
      const directCase = !path && headingLabel(body) && next?.field && next.depth !== 4;
      if (!directCase && (sectionNo === 3 || sectionNo === 4)) {
        root = sectionNo;
        const map = root === 3 ? preparations : cases;
        const firstCase = root === 4 && next?.path?.[0] === 4 && next.path.length === 3;
        position = path?.[1] ?? (firstCase ? next.path[1] : (position ?? 0) + 1);
        addGroup(map, position, body);
        target = root === 3 ? (map.get(position).texts.ortak = []) : null;
        line.outlineHeading = true;
        continue;
      }
    }
    if ((path?.length === 3 && path[0] === 3) || (root === 3 && depth === 3 && !path?.[1])) {
      position = path?.[1] ?? position ?? 1;
      if (!preparations.has(position)) addGroup(preparations, position, '');
      const k = prepKeys[(path?.[2] ?? prepNames.findIndex((re) => re.test(name)) + 1) - 1];
      target = k ? (preparations.get(position).texts[k] ??= []) : null;
      line.outlineHeading = true;
      continue;
    }
    if (path?.[0] === 4 && path.length === 3) {
      root = 4;
      position = path[1];
      if (!cases.has(position)) addGroup(cases, position, '');
    }
    if (root === 4 && position) line.position = position;
    if (depth || (target && lines[i + 1]?.field && headingLabel(body))) target = null;
    if (target && !line.image && !WORD_DASH.test(body) && !WORD_CAPTION.test(body)) target.push(body);
    if (
      line.field &&
      !line.headingKey &&
      /^(addressedrequirements|testinputs|testprocedure|evaluationcriteria)$/.test(name)
    )
      language = 'en';
  }
  const texts = (blocks) =>
    Object.fromEntries(
      Object.entries(blocks)
        .filter(([, parts]) => parts.length)
        .map(([k, parts]) => [k, parts.join('\n')]),
    );
  const byCode = new Map();
  for (const prep of preparations.values()) {
    if (!prep.category.code) continue;
    if (byCode.has(prep.category.code))
      throw bad('Hazırlık kodu birden çok grupta kullanılmış.', 422, 'TEST_REVISION_COLUMNS');
    byCode.set(prep.category.code, prep);
  }
  const grouped = {};
  const used = new Set();
  for (const [pos, { category }] of cases) {
    const prep = byCode.get(category.code) ?? preparations.get(pos);
    if (prep && (!category.code || !prep.category.code || category.code === prep.category.code)) {
      if (!category.code && prep.category.code)
        Object.assign(category, { code: prep.category.code, number: prep.category.number });
      if (prep.category.title) category.prepTitle = prep.category.title;
      grouped[pos] = texts(prep.texts);
    }
    if (category.number && used.has(category.number))
      throw bad('Kategori numarası birden çok grupta kullanılmış.', 422, 'TEST_REVISION_COLUMNS');
    if (category.number) used.add(category.number);
  }
  if (!cases.size && preparations.size === 1) grouped[1] = texts(preparations.values().next().value.texts);
  return { cases, outline: { language: language ?? 'tr', common: texts(common), preparations: grouped } };
}

function makeCase(label, line) {
  return {
    ...label,
    start: line.start,
    end: line.end,
    fields: {},
    steps: [],
    tad: { tables: [], groups: [], addressed: [], stepRefs: [], notes: [] },
  };
}

function finish(c, idx) {
  const { fields, steps, tad, title, textId, start, end } = c;
  for (const [k, v] of Object.entries(fields)) tad[k] = v.join('\n').trim();
  tad.addressed = [...new Set(tad.addressed)];
  const id = textId || '';
  return {
    id: 'c' + (idx + 1),
    seq: idx,
    classification: 'requirement',
    confidence: id ? 1 : 0.8,
    rule: 'tad-word',
    rules: ['tad-word'],
    textId: id,
    clauseNo: id,
    fullClauseNo: id,
    title: title || '',
    text: tad.description || '',
    preconditions: tad.preconditions || '',
    steps,
    tad,
    start,
    end,
    ...(c.issue ? { issue: c.issue } : {}),
  };
}

export function tadWordRows(text, hints, limit) {
  const lines = wordLines(text, hints);
  const { cases: categories, outline } = readOutline(lines, limit);
  const records = [],
    byCode = new Map();
  let active,
    field,
    cols,
    table,
    group,
    tableStart = 0;
  const begin = (label, line, fromAnnex = false) => {
    const prev = label.textId && byCode.get(label.textId);
    if (fromAnnex && prev && !prev.steps.length && !prev.issue) {
      active = prev;
      if (!active.title) active.title = label.title;
    } else {
      if (records.length >= limit) throw bad('Çok fazla test adayı.', 413, 'TOO_MANY_CANDIDATES');
      active = makeCase(label, line);
      const category = categories.get(line.position)?.category;
      if (category) active.tad.category = category;
      records.push(active);
      if (prev) {
        prev.issue = active.issue = 'REVISION_AMBIGUOUS';
      }
      if (label.textId) byCode.set(label.textId, active);
    }
    field = fromAnnex ? 'procedure' : 'description';
    group = '';
    cols = null;
  };
  // Identify case headings by their child sections. Body references to other
  // cases inside preconditions must not change the active case.
  let nextHeading;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.depth) {
      if (!line.outlineHeading && nextHeading?.field && nextHeading.depth > line.depth && !line.field)
        line.caseHeading = true;
      nextHeading = line;
    }
  }
  let structured = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      next = lines[i + 1];
    const { body, cells, depth } = line;
    if (!cells) {
      table = null;
      cols = null;
      if (line.outlineHeading) {
        active = field = null;
        continue;
      }
      const label = headingLabel(body, line.caseHeading || (line.position && depth === 3));
      const independent = !active || !active.depth || (depth && depth <= active.depth);
      if (
        line.caseHeading ||
        (line.position && depth === 3 && !line.field && (next?.field || (next?.cells && header(next.cells)))) ||
        (label && independent && (depth || (!active && next?.field) || (next?.cells && header(next.cells))))
      ) {
        begin(label || { textId: '', title: cleanTitle(body) }, line);
        active.depth = depth;
        structured = true;
      } else if (active && line.field) {
        if (line.headingKey) {
          const title = tadHeadingText(body);
          if (!title || Object.hasOwn(active.tad, line.headingKey)) active.issue ??= 'INVALID_FIELD';
          else active.tad[line.headingKey] = title;
        }
        field = line.field;
        group = '';
      } else if (depth && (!active || depth <= active.depth || depth === 1)) {
        active = null;
        field = null;
      } else if (active && field) {
        active.end = line.end;
        if (line.image) {
          active.tad.hasImages = true;
          continue;
        }
        if (field === 'procedure' && (depth || (next?.cells && header(next.cells) && !line.position))) group = body;
        else if (!WORD_CAPTION.test(body) && !WORD_DASH.test(body)) (active.fields[field] ??= []).push(body);
      }
      continue;
    }
    if (table !== line.table) {
      table = line.table;
      cols = null;
    }
    if (cells.length === 1) {
      const value = cells[0];
      const label = tagged(value);
      const proc = /^(\S+)\s+Test (?:Procedures|Prosedürleri)$/i.exec(value);
      if (proc && next?.cells && header(next.cells)) {
        if (!active || proc[1] !== active.textId) begin({ textId: proc[1], title: '' }, line, true);
        structured = true;
      } else if (label && next?.cells && (header(next.cells) || section(next.cells[0]))) {
        begin(label, line, true);
        structured = true;
      } else if (cols && active) {
        group = value;
        if (line.unsafe) active.issue = 'DOCX_RICH_REVISION_REVIEW';
      }
      continue;
    }
    const found = header(cells);
    if (found) {
      if (!active) continue;
      if (!cols) tableStart = active.steps.length;
      cols = found;
      field = 'procedure';
      if (active.tad.tables.at(-1) !== table) active.tad.tables.push(table);
      continue;
    }
    if (!active) continue;
    if (!cols) {
      // Exported references are distinct from free-form notes and actual project links.
      if (field === 'refs' && cells.length === 2) {
        const label = key(cells[0]);
        if (label === 'kaynakgereksinimnumaralari' || label === 'sourcerequirementids') {
          if (cells[1]) active.tad.addressed.push(cells[1]);
          continue;
        }
        if (['gitsisbaglari', 'gitsisbaglantilari', 'gitsislinks'].includes(label)) {
          for (const code of cells[1].split(/[,;\n]/)) {
            const id = code.trim();
            if (id && !/^[-–—]$/.test(id)) (active.tad.links ??= []).push(id);
          }
          continue;
        }
        if (['referansturu', 'referencetype'].includes(label)) continue;
      }
      const detail = cells.length === 2 && section(cells[0]);
      if (detail && cells[1] && cells[1] !== '—') {
        (active.fields[detail] ??= []).push(cells[1]);
        // The value of a cell includes its nested table, unlike the paragraphs of a section.
        active.tad.fieldCells = true;
      } else if (field === 'refs' && cells[0] && !/^gereksinim(no|numarasi)$/.test(key(cells[0])))
        active.tad.addressed.push(cells[0]);
      continue;
    }
    const action = cells[cols.action] || '',
      expected = cells[cols.expected] || '',
      ordinal = cells[cols.ordinal] || '';
    if (line.unsafe) active.issue = 'DOCX_RICH_REVISION_REVIEW';
    if (!action && !expected && !ordinal) continue;
    if (active.steps.length >= 5000) throw bad('Adım kapasitesi aşıldı.', 413, 'EXTRACT_LIMIT');
    const step = active.steps.length + 1;
    if (line.reference) {
      (active.tad.referenceSteps ??= []).push(step);
      active.issue ??= 'TAD_REFERENCE_REVIEW';
    }
    if (group) {
      active.tad.groups.push({ step, title: group });
      group = '';
    }
    const ref = cells[cols.ag];
    if (ref && !/^[-–—]$/.test(ref)) active.tad.stepRefs.push({ step, ref });
    if (ordinal && ![step, step - tableStart].includes(Number(ordinal.replace(/\.$/, '')))) {
      active.tad.notes.push({ step, ordinal });
      active.issue ??= 'TEST_STEP_SEQUENCE';
    }
    if (!action || !expected) active.issue ??= 'TAD_INCOMPLETE_STEP';
    active.steps.push({ action, expected });
    active.end = line.end;
  }
  if (!structured && !lines.some((l) => l.depth && /test(i)?$/i.test(l.body))) return null;
  const cases = records.filter(
    (c) => c.steps.length || c.fields.procedure || c.tad.tables.length || c.fields.preconditions,
  );
  if (!cases.length) {
    // Some standards list test descriptions by appendix only. Surface them as
    // non-importable references. A pointer is never an executable procedure.
    for (let i = 0; i < lines.length - 1; i++) {
      const { depth, body } = lines[i],
        note = lines[i + 1];
      if (
        !depth ||
        !/(?:testi|test)$/i.test(body) ||
        note.depth ||
        note.cells ||
        !/\b(?:ek|annex|appendix)[ -]\s*[a-z0-9]/i.test(note.body)
      )
        continue;
      if (cases.length >= limit) throw bad('Çok fazla test adayı.', 413, 'TOO_MANY_CANDIDATES');
      const ref = makeCase({ title: cleanTitle(body), textId: '' }, lines[i]);
      ref.fields.procedure = [note.body];
      ref.end = note.end;
      cases.push(ref);
    }
  }
  if (!cases.length) return null;
  // Store shared prose once. Selection can skip the first test without
  // discarding the narrative for other selected groups.
  cases[0].tad.outline = outline;
  for (const c of cases) if (!c.steps.length) c.issue = 'TAD_NO_PROCEDURE';
  return cases.map(finish);
}
