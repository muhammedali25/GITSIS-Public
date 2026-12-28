import { decodeXml } from './docxTemplate.js';
import { createZip, readZipEntries } from './zipUtil.js';
import { xmlEscape } from './xlsxStream.js';

// The first save of a free document freezes its cover, so a later title change does not
// reach the file. Only a paragraph of the first section that is exactly the old title is
// rewritten. A cover the author changed by hand is left alone.
const plain = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const TOKEN = /<w:p(?=[\s/>])[^>]*>|<\/w:p>|<w:t(?=[\s/>])[^>]*\/>|<w:t(?=[\s>])[^>]*>([^<]*)<\/w:t>|<w:(?:tab|br)\/>/g;

function retitle(xml, oldTitle, newTitle) {
  const end = xml.search(/<w:sectPr\b/);
  // With a single section the break is the last element, so the file has no cover of its own
  // and a chapter named after the document must stay as written.
  if (end < 0 || !xml.includes('</w:p>', end)) return null;
  const cover = xml.slice(0, end);
  const open = [];
  const edits = [];
  // A text box is a paragraph inside a paragraph. Each keeps its own text.
  for (const m of cover.matchAll(TOKEN)) {
    const [tag, value] = m;
    if (tag.startsWith('<w:p')) {
      if (!tag.endsWith('/>')) open.push({ text: '', runs: [] });
    } else if (tag === '</w:p>') {
      const p = open.pop();
      if (p?.runs.length && plain(p.text) === plain(oldTitle))
        p.runs.forEach((run, i) => edits.push({ ...run, text: i ? '' : xmlEscape(newTitle) }));
    } else if (open.length) {
      const p = open.at(-1);
      if (value === undefined) {
        p.text += tag.startsWith('<w:t') && !tag.startsWith('<w:tab') ? '' : ' ';
        continue;
      }
      p.text += decodeXml(value);
      const start = m.index + tag.length - '</w:t>'.length - value.length;
      p.runs.push({ start, end: start + value.length });
    }
  }
  if (!edits.length) return null;
  edits.sort((a, b) => a.start - b.start);
  let out = '';
  let at = 0;
  for (const e of edits) {
    out += xml.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + xml.slice(at);
}

/** The same DOCX with the new title on its cover, or null when the old title is not there. */
export function replaceCoverTitle(bytes, oldTitle, newTitle) {
  let found = false;
  const files = readZipEntries(bytes).map(({ name, read }) => {
    const data = read();
    if (name === 'word/document.xml') {
      const xml = retitle(data.toString('utf8'), oldTitle, newTitle);
      found = xml !== null;
      return { name, data: xml ?? data };
    }
    if (name !== 'docProps/core.xml') return { name, data };
    const xml = data.toString('utf8');
    const next = xml.replace(/(<dc:title\b[^>/]*>)([^<]*)(?=<\/dc:title>)/, (all, tag, value) =>
      plain(decodeXml(value)) === plain(oldTitle) ? tag + xmlEscape(newTitle) : all,
    );
    return { name, data: next === xml ? data : next };
  });
  return found ? createZip(files) : null;
}
