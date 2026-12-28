// Format of the rich-capable TAD fields. No database or request access: exports,
// quality workers and reference scans read these values without the write path.
import { cleanRichText } from './sanitize.js';
import { decodeEntities, richPlainText } from './richText.js';

// Older records and imported cells are literal strings, even if they contain tags.
// This marker identifies the format, never the trust level of the stored content.
export const TAD_RICH = '<!--gitsis-tad:v1-->';
export const tadTextKeys = [
  'tad_refs',
  'test_inputs',
  'tad_expected',
  'evaluation_criteria',
  'tad_procedure',
  'assumptions_constraints',
];

export function tadHtml(value) {
  return typeof value === 'string' && value.startsWith(TAD_RICH) ? value.slice(TAD_RICH.length) : null;
}

// Text from a file (ReqIF XHTML). Lines and bare paragraphs are plain text, anything
// else keeps its formatting behind the marker. The caller cleans marked values.
export function tadFromHtml(html) {
  const lines = html.replace(/<br \/>/g, '\n');
  if (!/<[a-z/]/i.test(lines)) return decodeEntities(lines).trim();
  return /<(?!\/?(?:p|div)>)/.test(lines) ? TAD_RICH + html : richPlainText(html);
}

// Link matching reads visible notes only. Inline styles may split a single code.
export function tadNoteText(value) {
  const html = tadHtml(value);
  if (html === null) return value;
  return decodeEntities(
    cleanRichText(html)
      .replace(/<\/?(?:p|br|div|tr|th|td|li|ul|ol|blockquote|pre|caption|table)\b[^>]*>/gi, ' ')
      .replace(/<[^>]*>/g, ''),
  );
}

// The address behind an outside link, written the way the Word export does.
export const showLinkTargets = (html) =>
  html.replace(/<a\b[^>]*\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (tag, href, label) =>
    label.replace(/<[^>]*>/g, '').trim() === href ? label : `${label} ⟨${href}⟩`,
  );

const showScripts = (html) =>
  html
    .replace(/<sup\b[^>]*>/gi, '^(')
    .replace(/<sub\b[^>]*>/gi, '_(')
    .replace(/<\/su[pb]>/gi, ')');

export const hideMissingLinks = (html, refs, unavailable) =>
  html.replace(/(<a\b(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)(?:<\/a>|$)/gi, (link, tag, label) =>
    [...tag.matchAll(/\sdata-(item|doc|node)-id="([^"]*)"/gi)].every(([, kind, id]) =>
      refs[kind.toLowerCase() + 's'].has(id.toLowerCase()),
    )
      ? link
      : unavailable(label),
  );

// What a reader sees, one line per paragraph or table row. Literal values are
// returned untouched, so nothing changes for records without formatting.
// An internal link reads as its stored code, as in descriptions. Pictures are
// left out unless `image` names their mark. With `refs` (richRefs.loadRichContext)
// a link whose target is not in the maps reads as `unavailable()`, not as its code.
// `scripts` writes 10³ as 10^(3), so raising or lowering a sign counts as a change.
export function tadVisibleText(value, { image = '', links = false, scripts = false, refs = null, unavailable } = {}) {
  const html = tadHtml(value);
  if (html === null) return value;
  const readable = refs ? hideMissingLinks(html, refs, unavailable) : html;
  const shown = links ? showLinkTargets(readable) : readable;
  return richPlainText(
    (scripts ? showScripts(shown) : shown)
      .replace(/<img\b[^>]*>/gi, image)
      .replace(/\sdata-(?:item|doc|node)-id="[^"]*"/gi, ''),
  );
}

// Reading options for comparing versions. Use one set for both sides: the same
// picture keeps its number, so a swapped picture or link target stays visible.
export function tadMarks() {
  const numbers = new Map();
  const image = (tag) => {
    const key = /\sdata-file-id="([^"]*)"/i.exec(tag)?.[1] ?? tag;
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    return `[▧${numbers.get(key)}]`;
  };
  return { image, links: true, scripts: true };
}

// Only visit rich-capable fields, never source IDs, heading overrides or step assignments.
export function* tadRichFields(row, previous) {
  function* field(owner, key, old, limit) {
    const html = tadHtml(owner?.[key]);
    if (html !== null) yield { owner, key, html, old, limit };
  }
  yield* field(row, 'preconditions', previous?.preconditions, 10000);
  for (const key of tadTextKeys) yield* field(row.attributes, key, previous?.attributes?.[key], 20000);
  if (Array.isArray(row.steps)) {
    for (const [index, step] of row.steps.entries()) {
      for (const key of ['action', 'expected']) yield* field(step, key, previous?.steps?.[index]?.[key], 4000);
    }
  }
}

// Every HTML fragment of an item that can hold pictures or internal references.
export const itemRichHtml = (item) =>
  item ? [item.description, ...Array.from(tadRichFields(item), ({ html }) => html)] : [];
