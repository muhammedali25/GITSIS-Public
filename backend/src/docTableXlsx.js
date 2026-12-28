import { ATTRIBUTE_DATA_TYPES, RESERVED_ATTRIBUTE_KEYS } from './attributes.js';
import { MAX_CELL_CHARS, XLSX_STYLE } from './xlsxStream.js';
import { tadVisibleText } from './tadRich.js';
import { plainTextOf } from './richText.js';

const HEAD = {
  tr: [
    'ID',
    'Bölüm',
    'Metin',
    'Karşıladığı üst madde(ler)',
    'Doğrulama yöntemi',
    'Doğrulayan test(ler)',
    'Doğrulama durumu',
  ],
  en: [
    'ID',
    'Section',
    'Text',
    'Satisfied parent item(s)',
    'Verification method',
    'Verifying test(s)',
    'Verification status',
  ],
};
// Sorguda ve pencerede kullanılan sabit sütun anahtarları, HEAD ile aynı sırada.
export const TABLE_COLUMNS = ['id', 'section', 'text', 'parents', 'method', 'tests', 'status'];
const reserved = new Set([
  ...RESERVED_ATTRIBUTE_KEYS.map((key) => key.toLowerCase()),
  'priority',
  'prototype',
  'constructor',
]);

// Only configured user fields. Never enumerate a row's raw JSON to discover columns.
function customField(def) {
  return (
    !def.system &&
    typeof def.key === 'string' &&
    ATTRIBUTE_DATA_TYPES.includes(def.dataType) &&
    /^[a-z0-9][a-z0-9_]{0,63}$/i.test(def.key) &&
    !reserved.has(def.key.toLowerCase()) &&
    !/^(reqif|gitsis_)/i.test(def.key) &&
    !/(^|_)(password|secret|token|api_key|private_key)($|_)/i.test(def.key)
  );
}

function display(def, value, lang) {
  if (value == null || value === '') return '';
  if (typeof value === 'boolean') return lang === 'en' ? (value ? 'Yes' : 'No') : value ? 'Evet' : 'Hayır';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (def.dataType === 'select') {
    const values = def.multiple && Array.isArray(value) ? value : [value];
    if (!values.every((v) => typeof v === 'string')) return '';
    return values
      .map((v) => {
        const option = Array.isArray(def.options) && def.options.find((o) => o?.value === v);
        return typeof option?.label === 'string' && option.label ? option.label : v;
      })
      .join('; ');
  }
  const text = tadVisibleText(value);
  return typeof text === 'string' && text.trim() ? text : '';
}

// Both the choice of columns and their values follow the already authorized rows.
// A column populated only in a hidden row must not reveal even its label.
// `columns` narrows the result to known keys. ID and text always stay.
export function documentTableLayout(items, definitions, lang, columns = null) {
  const keys = [...TABLE_COLUMNS];
  const headers = [...HEAD[lang]];
  const widths = [16, 18, 42, 16, 15, 16, 16];
  const used = new Set(headers.map((label) => label.toLowerCase()));
  const rows = items.map(({ kind, cells }) => ({ kind, cells: [...cells] }));
  for (const def of definitions) {
    if (!customField(def)) continue;
    const values = items.map(({ kind, attributes }) => {
      const entity = kind === 'testItem' ? 'testcase' : 'requirement';
      if (def.entityType !== 'both' && def.entityType !== entity) return '';
      return attributes && Object.hasOwn(attributes, def.key) ? display(def, attributes[def.key], lang) : '';
    });
    if (!values.some(Boolean)) continue;
    if (headers.length >= 16384)
      throw Object.assign(new Error('Excel sütun sınırı aşıldı.'), { status: 413, code: 'EXPORT_COLUMN_LIMIT' });
    const base = def.label?.trim() || def.key;
    let label = base;
    for (let n = 2; used.has(label.toLowerCase()); n++) label = `${base} (${n})`;
    used.add(label.toLowerCase());
    headers.push(label);
    keys.push(`attr:${def.key}`);
    widths.push(Math.min(22, Math.max(14, Math.ceil(label.length / 2) + 3)));
    for (const [index, row] of rows.entries()) row.cells.push(values[index]);
  }
  if (!columns) return { headers, rows, widths, keys };
  const kept = keys.flatMap((key, i) => (key === 'id' || key === 'text' || columns.includes(key) ? [i] : []));
  const pick = (list) => kept.map((i) => list[i]);
  return {
    headers: pick(headers),
    rows: rows.map((row) => ({ ...row, cells: pick(row.cells) })),
    widths: pick(widths),
    keys: pick(keys),
  };
}

const CONTENT_COLUMNS = 30;
const CONTENT_HEAD = { tr: ['Bölüm', 'Tür', 'Metin'], en: ['Section', 'Type', 'Text'] };
const CONTENT_KIND = {
  tr: {
    heading: 'Başlık',
    text: 'Metin',
    clause: 'Müşteri maddesi',
    requirement: 'Gereksinim',
    testItem: 'Test maddesi',
  },
  en: {
    heading: 'Heading',
    text: 'Text',
    clause: 'Customer clause',
    requirement: 'Requirement',
    testItem: 'Test item',
  },
};
const CUT = {
  tr: 'Metin çok uzun. Kalanı yazılmadı.',
  en: 'The text is too long. The rest was not written.',
};

// Bir metnin satırları: paragraflar tek hücre, her tablo satırı ayrı satır ve ayrı hücreler.
function richRows(model, lang) {
  const out = [];
  let run = [];
  const flush = () => {
    const text = plainTextOf({ blocks: run });
    if (text) out.push([text]);
    run = [];
  };
  for (const block of model.blocks) {
    if (block.kind !== 'table') {
      run.push(block);
      continue;
    }
    flush();
    if (block.table.caption?.length) out.push([block.table.caption.map((r) => (r.br ? '\n' : r.text || '')).join('')]);
    for (const row of block.table.rows) {
      const cells = [];
      for (const cell of row.cells) {
        cells.push(plainTextOf(cell));
        // Birleşik hücrenin kapladığı sütunlar boş kalır, sonraki hücre kaymaz.
        for (let i = 1; i < cell.colspan; i++) cells.push('');
      }
      if (cells.some(Boolean)) out.push(cells);
    }
  }
  flush();
  if (model.truncated) out.push([CUT[lang]]);
  return out;
}

const cutAt = (text, max) => (text.length > max && /[\uD800-\uDBFF]/.test(text[max - 1]) ? max - 1 : max);

/**
 * "Doküman içeriği" sayfasının satırları (Bölüm, Tür, Metin…). Saf işlev.
 * @param {{ kind: string, section: string, head?: string, body?: object }[]} entries okunabilen düğümler,
 *   doküman sırasıyla. `head` düz metin (başlık ya da madde kodu), `body` parseRichText modeli.
 */
export function documentContentRows(entries, lang) {
  const max = CONTENT_COLUMNS - 2;
  const rows = [];
  for (const { kind, section, head = '', body } of entries) {
    const lines = body ? richRows(body, lang) : [];
    if (head) {
      if (lines[0]?.length === 1) lines[0] = [`${head}\n${lines[0][0]}`];
      else lines.unshift([head]);
    }
    for (const line of lines) {
      // Sığmayan hücreler atılmaz, son sütunda birleşir.
      let cells = line.length > max ? [...line.slice(0, max - 1), line.slice(max - 1).join(' | ')] : line;
      while (cells.some(Boolean)) {
        const now = cells.map((text) => text.slice(0, cutAt(text, MAX_CELL_CHARS)));
        rows.push([section, CONTENT_KIND[lang][kind] || CONTENT_KIND[lang].text, ...now]);
        cells = cells.map((text, i) => text.slice(now[i].length));
      }
    }
  }
  return rows;
}

export async function writeContentSheet(xlsx, name, rows, lang, banner) {
  const columns = rows.reduce((n, row) => Math.max(n, row.length), 3);
  const widths = [24, 16, ...Array.from({ length: columns - 2 }, (_, i) => (i ? 24 : 70))];
  const headers = [...CONTENT_HEAD[lang], ...Array(columns - 3).fill('')];
  await xlsx.addSheet(
    name,
    { widths, freezeHeader: true, fitToWidth: true, landscape: true, paperSize: columns > 4 ? 'A3' : 'A4', banner },
    async (s) => {
      await s.addRow(headers, XLSX_STYLE.HEADER_BLUE);
      for (const row of rows) await s.addRow(row, XLSX_STYLE.WRAPPED, rowHeight(row, widths));
    },
  );
}

// Estimate wrapped lines for print without inserting breaks into the values.
function rowHeight(cells, widths, header = false) {
  let lines = header ? 2 : 1;
  for (const [i, value] of cells.entries()) {
    if (typeof value !== 'string' || !value) continue;
    const capacity = Math.max(1, Math.floor(widths[i] * 0.9) - (header ? 3 : 1));
    let count = 0;
    for (const line of value.split(/\r\n?|\n/)) {
      count += Math.max(1, Math.ceil(line.length / capacity));
      if (count > 24) return 409;
    }
    lines = Math.max(lines, count);
  }
  return lines * 16 + (header ? 8 : 4);
}

export async function writeDocumentSheet(xlsx, name, { headers, rows, widths }, banner) {
  const paperSize = widths.reduce((sum, width) => sum + width, 0) > 150 ? 'A3' : 'A4';
  await xlsx.addSheet(
    name,
    {
      widths,
      freezeHeader: true,
      freezeFirstColumn: true,
      autoFilter: true,
      fitToWidth: true,
      landscape: true,
      paperSize,
      narrowMargins: true,
      banner,
    },
    async (s) => {
      await s.addRow(headers, XLSX_STYLE.WRAPPED_HEADER_BLUE, rowHeight(headers, widths, true));
      for (const r of rows) await s.addRow(r.cells, XLSX_STYLE.WRAPPED, rowHeight(r.cells, widths));
    },
  );
}

// Kaynak satır ve alanla birlikte saklanan parçalar, Unicode çiftlerini bölmez.
export function planLongCells(rows, lang, headers = HEAD[lang]) {
  const parts = [];
  const name = lang === 'en' ? 'Long content' : 'Uzun içerik';
  for (const [index, row] of rows.entries()) {
    for (const [column, value] of row.cells.entries()) {
      if (typeof value !== 'string' || value.length <= MAX_CELL_CHARS) continue;
      const first = parts.length + 2;
      let part = 1;
      for (let start = 0; start < value.length;) {
        let end = Math.min(start + MAX_CELL_CHARS, value.length);
        if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1])) end--;
        if (parts.length >= 1048575)
          throw Object.assign(new Error('Uzun içerik sayfasının satır sınırı aşıldı.'), { status: 413 });
        parts.push([index + 2, headers[column], part++, value.slice(start, end)]);
        start = end;
      }
      row.cells[column] = `${name}!D${first}:D${parts.length + 1}`;
    }
  }
  return { name, parts };
}
