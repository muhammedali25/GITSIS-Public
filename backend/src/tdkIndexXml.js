// Only process the packaged Word outline, before any user blocks are inserted.
// TOC depths differ by form. Derive the native tdkXX_1_2 addresses from the
// actual heading tree, never from a title or the position of a cached row.
export const bodyParts = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*?(?:\/>|>[\s\S]*?<\/w:p>)/g;
const marks = /<w:bookmarkStart\b[^>]*\/>/g;
const anchorOf = (p) => /<w:hyperlink\b[^>]*\bw:anchor="([\w.-]+)"/.exec(p)?.[1];
const nameOf = (tag) => /\bw:name="([^"]+)"/.exec(tag)?.[1];
const idOf = (tag) => /\bw:id="(\d+)"/.exec(tag)?.[1];
const pageRef = (p) => /<w:instrText\b[^>]*>\s*PAGEREF\s+"?([\w.-]+)"?(?=\s|<)/i.exec(p)?.[1];

export function bookmarkHeading(p, id, name, original) {
  // Category headings are cloned. Replace just the template's own pair so
  // every generated category has its own name and numeric ID.
  if (original) {
    const tag = Array.from(p.matchAll(marks), (m) => m[0]).find((m) => nameOf(m) === original);
    const oldId = tag && idOf(tag);
    if (oldId !== undefined) {
      p = p.replace(tag, '').replace(/<w:bookmarkEnd\b[^>]*\/>/g, (end) => (idOf(end) === oldId ? '' : end));
    }
  }
  const start = '<w:bookmarkStart w:id="' + id + '" w:name="' + name + '"/>';
  const end = '<w:bookmarkEnd w:id="' + id + '"/>';
  return p
    .replace(/^(<w:p\b[^>]*>(?:\s*<w:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:pPr>))?)/, (_, open) => open + start)
    .replace('</w:p>', end + '</w:p>');
}

export function bindTdkHeadings(xml, mode, fmt) {
  if (!['tdk04', 'tdk15', 'tdk21', 'tdk22'].includes(mode)) return xml;
  const existing = new Set();
  let next = fmt?.bookmarkBase ?? 1;
  for (const [tag] of xml.matchAll(marks)) {
    existing.add(nameOf(tag));
    next = Math.max(next, Number(idOf(tag) ?? 0) + 1);
  }
  const targets = new Set();
  for (const [p] of xml.matchAll(bodyParts)) {
    if (p.startsWith('<w:tbl') || !/<w:pStyle\b[^>]*\bw:val="TOC[1-9]"/.test(p)) continue;
    const anchor = anchorOf(p);
    if (anchor && anchor === pageRef(p) && !existing.has(anchor)) targets.add(anchor);
  }
  if (!targets.size) return xml;
  const counters = [];
  const out = xml.replace(bodyParts, (p) => {
    if (p.startsWith('<w:tbl')) return p;
    const depth = Number(/<w:pStyle\b[^>]*\bw:val="Heading([1-9])"/.exec(p)?.[1]);
    if (!depth || depth > counters.length + 1) return p;
    counters.length = depth;
    counters[depth - 1] = (counters[depth - 1] ?? 0) + 1;
    const name = mode + '_' + counters.join('_');
    if (!targets.delete(name)) return p;
    return bookmarkHeading(p, next++, name);
  });
  // Other imported headings and TAD categories allocate IDs above this range.
  if (fmt) fmt.bookmarkBase = next;
  return out;
}

// An index entry can put PAGEREF inside the hyperlink or in subsequent
// sibling runs. Retain the enclosing TOC begin/separate/end, including when
// the first or last caption disappears.
function removeEntry(p, anchor) {
  const withoutLink = p.replace(/<w:hyperlink\b[^>]*>[\s\S]*?<\/w:hyperlink>/g, (link) =>
    anchorOf(link) === anchor ? '' : link,
  );
  const fields = [];
  let start, end;
  for (const run of withoutLink.matchAll(/<w:r\b[^>]*?(?:\/>|>[\s\S]*?<\/w:r>)/g)) {
    const type = /<w:fldChar\b[^>]*\bw:fldCharType="(\w+)"/.exec(run[0])?.[1];
    if (type === 'begin') fields.push({ start: run.index });
    if (fields.length && pageRef(run[0]) === anchor) fields.at(-1).drop = true;
    if (type === 'end' && fields.length) {
      const field = fields.pop();
      if (field.drop) {
        start = field.start;
        end = run.index + run[0].length;
        break;
      }
    }
  }
  const cleaned = start === undefined ? withoutLink : withoutLink.slice(0, start) + withoutLink.slice(end);
  return /^<w:p\b[^>]*>\s*(?:<w:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/w:pPr>))?\s*<\/w:p>$/.test(cleaned) ? '' : cleaned;
}

export function pruneTdkIndex(xml, omitted, anchors) {
  const numbers = new Map();
  const counts = new Map();
  const body = xml.replace(bodyParts, (p) => {
    if (omitted.has(p)) return '';
    if (p.startsWith('<w:tbl') || !/<w:pStyle\b[^>]*\bw:val="(?:Caption|1249)"/.test(p)) return p;
    const name = nameOf(/<w:bookmarkStart\b[^>]*\/>/.exec(p)?.[0] || '');
    const seq = /<w:instrText\b[^>]*>\s*SEQ\s+(Table|Tablo|Figure|Şekil)\s+\\\*\s+ARABIC\s*<\/w:instrText>/i.exec(p);
    if (!seq || !name) return p;
    const number = (counts.get(seq[1]) || 0) + 1;
    counts.set(seq[1], number);
    numbers.set(name, number);
    // Synchronize only the cached result of this caption's native SEQ field.
    const offset = seq.index + seq[0].length;
    const end = p.indexOf('w:fldCharType="end"', offset);
    if (end < 0) return p;
    const result = p
      .slice(offset, end)
      .replace(/(<w:t\b[^>]*>)\d+(<\/w:t>)/, (_, open, close) => open + number + close);
    return p.slice(0, offset) + result + p.slice(end);
  });
  return body.replace(bodyParts, (p) => {
    if (p.startsWith('<w:tbl')) return p;
    const name = anchorOf(p);
    if (!name) return p;
    if (anchors.has(name)) return removeEntry(p, name);
    if (!numbers.has(name) || name !== pageRef(p)) return p;
    return p.replace(
      /(<w:hyperlink\b[^>]*>[\s\S]*?<w:t\b[^>]*>\s*(?:Table|Tablo|Figure|Şekil)\s+)\d+(?=\.)/i,
      (_, label) => label + numbers.get(name),
    );
  });
}
