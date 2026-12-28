// TDK 15. Keep the controlled section hierarchy and render only consecutive
// requirements together. The caller has already filtered all link endpoints.
import { documentTraceMatrix, sgdTraceCode } from './documentTraceMatrix.js';
import { xmlEscape } from './xlsxStream.js';
import { plainTextOf } from './richText.js';
import { deriveTitle } from './clauseSplitter.js';

const dash = '—';
const clean = (value) => (typeof value === 'string' ? value.trim() : '');

export function sgdFields(block) {
  const attr = block.row?.attributes || {};
  // Imported source IDs are stable across projects, internal IDs are not.
  return {
    code: sgdTraceCode(block.code, attr),
    phase: clean(attr.sgd_faz || attr.sgd_phase || attr.phase),
    // Editable XLSX maps the Turkish "Alt sistem" column without the SGD prefix.
    subsystem: clean(attr.sgd_alt_sistem || attr.sgd_subsystem || attr.subsystem) || clean(attr.alt_sistem),
  };
}

// Do not pass rich XML through the scalar form filler. Only docxDescription
// and the escaped title can supply the contents of the second cell.
function requirementRow(form, block, req, ctx, docxDescription) {
  const information = block.kind === 'text';
  const title = information ? '' : clean(block.title);
  // A source cell without its own title gets a short navigation label on
  // import. Printing it over the same sentence duplicates the source.
  const attrs = block.row?.attributes;
  const generated =
    title &&
    (attrs?.sgd_nitelik || attrs?.sgd_nature) &&
    block.description &&
    title === deriveTitle(plainTextOf(block.description));
  const label =
    title && !generated
      ? '<w:p><w:pPr><w:pStyle w:val="GitsisSgdTitle"/></w:pPr><w:r><w:t xml:space="preserve">' +
        xmlEscape(title) +
        '</w:t></w:r></w:p>'
      : '';
  const body = block.description
    ? docxDescription(block.description, ctx.media, ctx.t, { style: 'TableText', width: 4200 })
    : '';
  const nature = information
    ? ctx.lang === 'en'
      ? 'Information'
      : 'Bilgi'
    : ctx.lang === 'en'
      ? 'Requirement'
      : 'Gereksinim';
  const data = [req.code, null, nature, req.method];
  let col = 0;
  const row = form.rows[1].replace(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g, (cell) => {
    const i = col++;
    if (i === 1) return cell.slice(0, cell.indexOf('<w:p>')) + label + (body || '<w:p/>') + '</w:tc>';
    return cell.replace('<w:t></w:t>', () => '<w:t>' + xmlEscape(String(data[i] || dash)) + '</w:t>');
  });
  // Large rich rows must be free to continue on the next page.
  return body.length > 4000 || /<w:(?:tbl|drawing)\b/.test(body) ? row.replace('<w:cantSplit/>', '') : row;
}

export function sgdWriter(ctx, { remap, docxDescription }) {
  const form = ctx.forms.sgd;
  let rows = [],
    write,
    depth;
  async function flush() {
    if (!rows.length) return;
    await write(remap(form.start + form.rows[0] + rows.join('') + form.end));
    rows = [];
  }
  return {
    flush,
    async before(block) {
      // Live buildBlock entries omit kind, while the preview sets it.
      if ((block.kind && block.kind !== 'requirement') || depth !== block.depth || rows.length >= 250) await flush();
    },
    add(block, req, append) {
      depth = block.depth;
      write = append;
      rows.push(requirementRow(form, block, req, ctx, docxDescription));
    },
  };
}

export function sgdVerification(reqs, { table, l, codes, linkNote, paragraph, section }) {
  const id = l('SGD Kimliği', 'SGD ID');
  const method = l('Doğrulama Yöntemi', 'Verification Method');
  const trace = table(
    [22, 23, 30, 25],
    [id, method, l('Doğrulayan Test', 'Verifying Test'), l('Son Durum', 'Status')],
    reqs.map((r) => [r.code, r.method, codes(r.tests), r.tests.map((x) => x.verification || dash).join(', ') || dash]),
  );
  const note = reqs.some((r) => r.tests.some((t) => t.suspect))
    ? paragraph(linkNote).replace('w:val="TDKBody"', 'w:val="TableText"')
    : '';
  const details = reqs.filter((r) => r.phase || r.subsystem || r.method.includes(','));
  if (!details.length) return trace + note;
  const phase = details.some((r) => r.phase);
  const sub = details.some((r) => r.subsystem);
  const columns = [id, ...(phase ? [l('Faz', 'Phase')] : []), ...(sub ? [l('Alt Sistem', 'Subsystem')] : []), method];
  const rows = details.map((r) => [
    r.code,
    ...(phase ? [r.phase || dash] : []),
    ...(sub ? [r.subsystem || dash] : []),
    r.method,
  ]);
  return (
    trace +
    note +
    section(l('Doğrulama Ayrıntıları', 'Verification Details')) +
    table(
      columns.map(() => 100 / columns.length),
      columns,
      rows,
    )
  );
}

export function requirementTraceXml(reqs, { lang, sgd, section, table, paragraph }) {
  const items = reqs.map((r) => ({
    code: r.traceCode || r.code,
    displayCode: r.code,
    up: r.links.filter((x) => x.dir === 'up').map((x) => x.code),
    down: r.links.filter((x) => x.dir === 'down').map((x) => x.code),
    traceSuspect: r.links.some((x) => x.suspect),
  }));
  const { tables, note } = documentTraceMatrix(items, lang, { sgd });
  // The legacy three-cell form would leave a status column in an ID-only matrix.
  return (
    tables.map((t) => section(t.caption) + table([50, 50], t.headers, t.rows, { trace: true })).join('') +
    (note ? paragraph(note) : '')
  );
}
