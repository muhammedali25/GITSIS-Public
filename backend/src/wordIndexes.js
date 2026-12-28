// A separate numbering context per Word export. Never use source field
// instructions, bookmark names, document identifiers or URLs in a Word field.
import { xmlEscape } from './xlsxStream.js';
import { parseRichText } from './richText.js';

const labels = {
  tr: { table: 'Tablo', figure: 'Şekil', tables: 'Tablolar Listesi', figures: 'Şekiller Listesi' },
  en: { table: 'Table', figure: 'Figure', tables: 'List of Tables', figures: 'List of Figures' },
};
// Imported SGD titles can already contain the exact outline number. Leave
// authored text untouched, including different numbers and deeper levels.
export function wordHeadingPrefix(number, title) {
  const existing = /^(\d+(?:\.\d+)*)[.)]?\s+(?=\S)/u.exec(String(title ?? '').trimStart());
  return number && existing?.[1] !== String(number) ? `${number}  ` : '';
}

const run = (s) => '<w:r><w:t xml:space="preserve">' + xmlEscape(String(s)) + '</w:t></w:r>';
const begin = (code) =>
  '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ' +
  code +
  ' </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
const field = (code, result) => begin(code) + result + end;
const kindOf = (label) => (/^(?:Tablo|Table)$/i.test(label) ? 'table' : 'figure');
const numbered = /^(Tablo|Table|Şekil|Figure)\s+([1-9]\d{0,5})(?=$|\s*[.:\u2013\u2014-](?:\s|$))/iu;
// Only the optional cached result is bounded. The full caption and the Word
// field remain in the document even if Word needs to populate a long list.
const maxCachedChars = 512 * 1024;

// Strip only the matched prefix, retaining the runs and formatting of the title.
function skipPrefix(runs, offset) {
  const kept = [];
  for (const r of runs) {
    if (offset < r.text.length) kept.push(offset ? { ...r, text: r.text.slice(offset) } : r);
    offset = Math.max(0, offset - r.text.length);
  }
  return kept;
}

function captionAt(blocks, i) {
  const b = blocks[i];
  const table = b.kind === 'table';
  const runs = table ? b.table.caption : b.runs;
  if (b.list || b.quote || b.heading || !runs?.length || runs.some((r) => !r.text || r.link || r.imagePlaceholder))
    return null;
  const text = runs.map((r) => r.text).join('');
  const match = numbered.exec(text);
  const kind = match ? kindOf(match[1]) : 'table';
  let keep = table;
  if (table) {
    // Leave chapter-relative, non-decimal or otherwise unfamiliar labels intact.
    if (kind !== 'table' || (!match && /^(Tablo|Table|Şekil|Figure)\s+(?:\d|[IVXLCDM]+\b)/iu.test(text))) return null;
  } else {
    // A standalone paragraph must be next to its object. Never number a
    // reference in ordinary prose, or infer a caption from image alt text.
    if (!match || text.length === match[0].length) return null;
    const adjacent = (other) =>
      kind === 'figure'
        ? other?.runs?.some((r) => r.image || r.imagePlaceholder)
        : other?.kind === 'table' && !other.table.caption?.length;
    keep = Boolean(adjacent(blocks[i + 1]));
    if (!keep && !adjacent(blocks[i - 1])) return null;
  }
  const title = match ? skipPrefix(runs, match[0].length) : [{ text: '. ' }, ...runs];
  return { kind, label: match?.[1], old: match?.[2], keep, title, align: b.align };
}

function referenceRuns(runs, targets, unresolved, sgd = false) {
  // Restrict literal references to explicit cues in a known numbering scope.
  // Never resolve a duplicate source number, an external link or a chapter ID.
  if (!targets.size || !runs?.length) return runs;
  if (runs.some((r) => !r.text || r.link))
    return runs.flatMap((r) => (!r.text || r.link ? [r] : referenceRuns([r], targets, unresolved, sgd)));
  const text = runs.map((r) => r.text).join('');
  const refs =
    /((?:^|[\s(])(?:Bkz\.|See)\s+|^|[(]|\s)(Tablo|Table|Şekil|Figure)\s+([1-9]\d{0,5})(?![\p{L}\d_]|[./-]\d)/giu;
  const spans = [];
  for (const m of text.matchAll(refs)) {
    const after = m.index + m[0].length;
    const suffix = sgd && /^['’](?:de|da|te|ta|ye|ya|e|a|i|ı)/iu.test(text.slice(after, after + 4));
    const isolated = (!m[1] && after === text.length) || (m[1] === '(' && text[after] === ')');
    if (!suffix && !isolated && !/(?:Bkz\.|See)\s+$/i.test(m[1])) continue;
    const entry = targets.get(kindOf(m[2]) + m[3]);
    if (entry) spans.push({ entry, start: after - m[3].length, length: m[3].length });
    else if (entry === null) unresolved?.();
  }
  if (!spans.length) return runs;
  const result = [];
  let pos = 0;
  let index = 0;
  let consumed = 0;
  for (const r of runs) {
    const next = pos + r.text.length;
    const slice = (until) => {
      if (until > consumed) result.push({ ...r, text: r.text.slice(consumed - pos, until - pos) });
    };
    while (index < spans.length && spans[index].start < next) {
      const { entry, start, length } = spans[index++];
      slice(start);
      result.push({ ...r, text: String(entry.number), wordRef: entry.name });
      consumed = start + length;
    }
    slice(next);
    pos = next;
    consumed = Math.max(consumed, pos);
  }
  return result;
}

const target = (kind, number) => ({
  kind,
  number,
  name: '_Gitsis' + (kind === 'table' ? 'T' : 'F') + number,
});

function register(map, key, entry) {
  if (key) map.set(key, map.has(key) ? null : entry);
}

// A text-only outline is already filtered by the export context. Its forward
// references can be planned without fetching anything. If a lazy requirement
// or test could affect numbering, resolve only within each rich field.
function outlineTargets({ ordered = [], preview }) {
  const rows = preview || ordered;
  if (!rows.length || rows.some((r) => !['text', 'clause', 'heading'].includes(r.kind))) return null;
  const counts = { table: 0, figure: 0 };
  const numbers = new Map();
  const nodes = new Map();
  for (const row of rows) {
    if (row.kind === 'heading') continue;
    if (!preview && !/<(?:img|table)\b/i.test(row.body)) continue;
    const { blocks } = preview ? row.description : parseRichText(row.body, { captionIndexOnly: true });
    for (let i = 0; i < blocks.length; i++) {
      const cap = captionAt(blocks, i);
      if (!cap) continue;
      const item = target(cap.kind, ++counts[cap.kind]);
      if (cap.old) register(numbers, cap.kind + cap.old, item);
      register(nodes, row.nodeId || row.node?.id, item);
    }
  }
  return { numbers, nodes };
}

export function createWordIndexes(ctx, unresolved) {
  const { lang, ordered = [], docRow, tocIdOf } = ctx;
  const l = lang === 'en' ? labels.en : labels.tr;
  const entries = { table: [], figure: [] };
  const counts = { table: 0, figure: 0 };
  const sizes = { table: 0, figure: 0 };
  const outline = outlineTargets(ctx);
  const headings = new Map();
  for (const e of ordered) {
    if (e.kind !== 'heading' || !e.node?.id) continue;
    const id = tocIdOf?.get(e.key ?? e.number);
    if (Number.isSafeInteger(id) && id > 0) headings.set(e.node.id, id);
  }

  function plan(blocks, body) {
    const captions = new Map();
    const targets = new Map();
    for (let i = 0; i < blocks.length; i++) {
      const cap = captionAt(blocks, i);
      if (!cap) continue;
      const { kind, old, title } = cap;
      const number = ++counts[kind];
      const item = target(kind, number);
      const label = cap.label || l[kind];
      const id = 1000000 + counts.table + counts.figure;
      const seq = field('SEQ ' + l[kind] + ' \\* ARABIC', run(number));
      const prefix =
        run(label + ' ') +
        '<w:bookmarkStart w:id="' +
        id +
        '" w:name="' +
        item.name +
        '"/>' +
        seq +
        '<w:bookmarkEnd w:id="' +
        id +
        '"/>';
      if (sizes[kind] <= maxCachedChars) {
        const text = label + ' ' + number + title.map((r) => r.text).join('');
        sizes[kind] += text.length + 128;
        if (sizes[kind] > maxCachedChars) entries[kind] = [];
        else entries[kind].push({ name: item.name, text });
      }
      captions.set(blocks[i], { ...cap, prefix });
      if (old) register(targets, kind + old, item);
    }
    const scope = body && outline ? outline.numbers : targets;
    return { captions, references: (runs) => referenceRuns(runs, scope, unresolved) };
  }

  // The cached hyperlinks work before Word recalculates pagination. When a
  // template puts a list before the streaming body, let Word fill it on update.
  function list(kind, explicit = false) {
    const items = entries[kind];
    if (!counts[kind] && !explicit) return '';
    const start = begin('TOC \\h \\z \\c "' + l[kind] + '"');
    const heading = '<w:p><w:pPr><w:pStyle w:val="TOCHeading"/></w:pPr>' + run(l[kind + 's']) + '</w:p>';
    if (!items.length) return heading + '<w:p>' + start + end + '</w:p>';
    return (
      heading +
      items
        .map(
          (item, i) =>
            '<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr>' +
            (i ? '' : start) +
            '<w:hyperlink w:anchor="' +
            item.name +
            '" w:history="1">' +
            run(item.text) +
            '</w:hyperlink>' +
            (i === items.length - 1 ? end : '') +
            '</w:p>',
        )
        .join('')
    );
  }

  function reference(r, xml) {
    if (/^_Gitsis[TF][1-9]\d*$/.test(r.wordRef || '')) return field('REF ' + r.wordRef + ' \\h', xml);
    const link = r.link;
    if (link?.kind !== 'doc' || !link.available || !docRow?.id || link.docId !== docRow.id) return xml;
    const caption = outline?.nodes.get(link.nodeId);
    if (caption)
      return (
        xml + run(' (' + l[caption.kind] + ' ') + field('REF ' + caption.name + ' \\h', run(caption.number)) + run(')')
      );
    const id = headings.get(link.nodeId);
    // The heading bookmark is remapped by templateExport before writing.
    return id ? '<w:hyperlink w:anchor="_Toc' + id + '" w:history="1">' + xml + '</w:hyperlink>' : xml;
  }

  return { plan, list, reference };
}

// In an imported SGD, captions, images and tables are separate text nodes.
// Only bind a unique numbered caption adjacent to its actual object. Never
// change headings, the template's own lists, or the order of form rows.
export function createSgdWordIndexes({ ordered, lang }, unresolved) {
  const l = lang === 'en' ? labels.en : labels.tr;
  const blocks = ordered.map((e) => {
    if (e.kind !== 'text' || !e.body || !/(?:<(?:table|img)\b|Tablo|Table|Şekil|Figure)/iu.test(e.body)) return null;
    const desc = parseRichText(e.body, { captionIndexOnly: true });
    if (desc.blocks.length !== 1 || desc.truncated) return null;
    const b = desc.blocks[0];
    // Do not retain decoded table cells, image data or entire user text for
    // the rest of the export. Only the immediate neighbours inform a match.
    if (b.kind === 'table') return { kind: 'table', table: { caption: b.table.caption?.length ? [1] : null } };
    if (b.runs?.some((r) => r.imagePlaceholder)) return { runs: [{ imagePlaceholder: true }] };
    return b;
  });
  const targets = new Map();
  const counts = { table: 0, figure: 0 };
  const text = (b) => b.runs.map((r) => r.text).join('');
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b?.runs?.length || b.kind === 'table') continue;
    const cap = captionAt(blocks, i);
    if (!cap?.old) continue;
    const { kind, keep, label } = cap;
    register(targets, kind + cap.old, { kind, keep, label, original: text(b) });
  }
  if (!targets.size) return null;
  let id = 1000000;
  for (const cap of targets.values()) {
    if (!cap) continue;
    Object.assign(cap, target(cap.kind, ++counts[cap.kind]), { id: ++id });
  }
  return {
    inCells: true,
    plan(parts, _body, style) {
      const captions = new Map();
      const b = parts[0];
      if (style === 'TDKBody' && parts.length === 1 && b?.runs?.length) {
        const source = text(b);
        const m = numbered.exec(source);
        const cap = m && targets.get(kindOf(m[1]) + m[2]);
        if (cap && !cap.used && cap.original === source && b.runs.every((r) => r.text && !r.link)) {
          cap.used = true;
          const prefix =
            run(cap.label + ' ') +
            '<w:bookmarkStart w:id="' +
            cap.id +
            '" w:name="' +
            cap.name +
            '"/>' +
            field('SEQ ' + l[cap.kind] + ' \\* ARABIC', run(cap.number)) +
            '<w:bookmarkEnd w:id="' +
            cap.id +
            '"/>';
          captions.set(b, { ...cap, prefix, align: b.align, title: skipPrefix(b.runs, m[0].length) });
        }
      }
      return { captions, references: (runs) => referenceRuns(runs, targets, unresolved, true) };
    },
    reference(r, xml) {
      return /^_Gitsis[TF][1-9]\d*$/.test(r.wordRef || '') ? field('REF ' + r.wordRef + ' \\h', xml) : xml;
    },
  };
}
