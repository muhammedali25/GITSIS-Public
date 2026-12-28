// Each Ek A file contains its own empty tables with named Word captions.
// Reuse their borders, fonts, merged cells, tabs, paragraph and row properties.
// Only the packaged templates use this layout. Content goes into escaped text nodes.
import { xmlEscape } from './xlsxStream.js';
import { bindTdkHeadings } from './tdkIndexXml.js';
import { TadWordCell } from './tadWordCell.js';

const mounts = { sign: 'imzalar', change: 'degisiklik_gecmisi', authors: 'tdk.yazarlar', abbr: 'tdk.kisaltmalar' };
const required = {
  tdk04: ['authors'],
  tdk15: [],
  tdk14a: ['forward', 'reverse'],
  tdk14b: ['forward', 'reverse', 'activities'],
  tdk16: ['references', 'components', 'allocations', 'requirements'],
  tdk17: ['references', 'uclar', 'ozellikler', 'agirlik', 'vasif', 'baglar', 'ileri', 'geri'],
  tdk18: ['references', 'uclar', 'ozellikler', 'ileri', 'geri'],
  tdk19: ['refs', 'items', 'priorities', 'methods', 'forward', 'backward'],
  tdk20: ['references', 'bilesenler', 'uclar', 'ozellikler', 'tahsisler', 'ileri', 'geri'],
  tdk24: ['references', 'related', 'abbreviations'],
  tdk29: ['references', 'components', 'interfaces', 'specifications', 'allocations', 'requirements', 'abbreviations'],
  tdk31: [
    'references',
    'mechanical',
    'mechanicalspec',
    'electrical',
    'electricalspec',
    'data',
    'dataspec',
    'abbreviations',
  ],
  tdk38: ['references', 'items', 'requests', 'current', 'issues', 'metrics'],
  tdk21: ['case', 'steps'],
  tdk22: ['totals', 'outcomes', 'problems', 'deviations', 'log', 'abbr'],
};

export function prepareForms(pkg, mode, fmt) {
  const forms = Object.create(null);
  const documentXml = pkg.text('word/document.xml').replace(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g, (xml) => {
    const key = /<w:tblCaption\b[^>]*w:val="gitsis\.([a-z]+)"/.exec(xml)?.[1];
    if (!key) return xml;
    const rows = xml.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g);
    if (!rows?.length || forms[key]) throw new Error('TDK tablo tanımı geçersiz.');
    forms[key] = { rows, start: xml.slice(0, xml.indexOf(rows[0])), end: xml.slice(xml.lastIndexOf('</w:tr>') + 7) };
    return mounts[key] ? '<w:p><w:r><w:t>{{' + mounts[key] + '}}</w:t></w:r></w:p>' : '';
  });
  for (const key of ['sign', 'change', ...(required[mode] || [])])
    if (!forms[key]) throw new Error('Eksik TDK tablosu: ' + key);
  return { documentXml: bindTdkHeadings(documentXml, mode, fmt), forms };
}

const textRuns = (value) =>
  (Array.isArray(value) ? value : [value])
    .map((s) => String(s ?? ''))
    .join('\n')
    .split(/\r\n?|\n/)
    .map((v) => '<w:t xml:space="preserve">' + xmlEscape(v) + '</w:t>')
    .join('<w:br/>');
function fill(cell, value) {
  if (value == null) return cell;
  if (value instanceof TadWordCell) {
    const size = cell.match(/<w:tcW\b[^>]*>/)?.[0] || '';
    const width = size.includes('w:type="dxa"') && Number(size.match(/w:w="(\d+)"/)?.[1]);
    const style = cell.match(/<w:pStyle\b[^>]*w:val="([\w-]+)"/)?.[1] || 'TDKCell';
    return cell.slice(0, cell.search(/<w:p\b/)) + value.paragraphs(width || 2600, style) + '</w:tc>';
  }
  const ppr = cell.match(/<w:pPr\b[^>]*\/>|<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/)?.[0] || '';
  const rpr = cell.match(/<w:rPr\b[^>]*\/>|<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/)?.[0] || '';
  return cell.slice(0, cell.search(/<w:p\b/)) + '<w:p>' + ppr + '<w:r>' + rpr + textRuns(value) + '</w:r></w:p></w:tc>';
}
function line(row, values) {
  let index = 0;
  return row.replace(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g, (cell) => fill(cell, values[index++]));
}
function draw(form, rows) {
  return form.start + rows.join('') + form.end;
}
export function repeatForm(form, headerCount, records, first, groupTitles) {
  const head = form.rows.slice(0, headerCount);
  if (first) head[0] = line(head[0], first);
  const rows = records.length ? records : [[]];
  const body = [];
  for (const [index, record] of rows.entries()) {
    const title = groupTitles?.get(index + 1);
    if (title) {
      // Reuse the merged caption cell, without repeating this group at every page break.
      body.push(line(form.rows[0], [title]).replace(/<w:tblHeader\b[^>]*\/>/g, ''));
    }
    body.push(line(form.rows[headerCount], record));
  }
  return draw(form, [...head, ...body]);
}
export function valueForm(form, values, start = 0, title) {
  const rows = form.rows.map((r, i) =>
    i < start ? (title && i === 0 ? line(r, [title]) : r) : line(r, [null, values[i - start] ?? '']),
  );
  return draw(form, rows);
}
export function frontForms(ctx) {
  const { forms, history } = ctx;
  const { preparedBy, controllers, approver, revisions } = history;
  const signature = (person) => [null, [person?.name, person?.title].filter(Boolean), null, person?.date || '', ''];
  const s = forms.sign.rows;
  // The third column wraps in the English TDK22. Allow two lines and
  // leave room for font substitution when the document is paginated.
  let header = s[0];
  if (ctx.tdk === 'tdk22' && ctx.lang === 'en') {
    header = header.replace(/<w:trHeight\b[^>]*\/>/, (tag) => {
      if (!tag.includes('w:val="396"') || !tag.includes('w:hRule="exact"')) return tag;
      return tag.replace('w:hRule="exact"', 'w:hRule="atLeast"').replace('w:val="396"', 'w:val="567"');
    });
  }
  const sign = [header, line(s[1], signature(preparedBy))];
  if (s.length === 6) sign.push(line(s[2], signature(null)));
  for (let i = 0; i < Math.max(2, controllers.length); i++)
    sign.push(line(s[s.length - (i === 0 ? 3 : 2)], signature(controllers[i])));
  sign.push(line(s.at(-1), signature(approver)));
  const changes = revisions.map((r) => [r.version, r.date, r.name, r.section, r.type, r.description]);
  const en = ctx.lang === 'en';
  return {
    imzalar: async (w) => w(draw(forms.sign, sign)),
    degisiklik_gecmisi: async (w) => w(repeatForm(forms.change, 2, changes)),
    'tdk.yazarlar': async (w) =>
      w(
        draw(
          forms.authors,
          forms.authors.rows.map((row, i) =>
            line(row, [['', preparedBy.name, preparedBy.title, preparedBy.date][i] || '', '', '']),
          ),
        ),
      ),
    'tdk.kisaltmalar': async (w) =>
      w(
        repeatForm(
          forms.abbr,
          1,
          en
            ? [
                ['TAD', 'Test Description'],
                ['CI', 'Configuration Item'],
              ]
            : [
                ['TAD', 'Test Açıklama Dokümanı'],
                ['KE', 'Konfigürasyon Elemanı'],
              ],
        ),
      ),
  };
}
