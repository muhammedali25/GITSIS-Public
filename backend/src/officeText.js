// ============================================================================
//  officeText.js — text of a native Word document for the version views.
//  A baseline stores such a document as one file reference, without nodes. The
//  version comparison and the Versions tab read its lines here and show them as
//  rows. These rows exist only in the response. They are never stored and never
//  enter a content or integrity hash.
//
//  Status of a document in a response:
//    text         the lines are shown or were compared
//    sameText     the files differ, their lines do not
//    spreadsheet  an Excel workbook, its cells are not read here
//    unavailable  the file is missing, unreadable, too large to compare or not
//                 read in time. Reading goes on, so a later request may show it.
// ============================================================================
import { assertClearance } from './access.js';
import { EXTRACT_LIMITS } from './documentText.js';
import { isNativeOffice, readOfficeArtifact } from './euroOfficeArtifact.js';
import { runExtractTask } from './extractWorker.js';
import { logger } from './logger.js';
import { orderedLabel } from './orderedLists.js';
import { layoutGrid } from './richRender.js';
import { parseRichText } from './richText.js';
import { dice, htmlToText, sequenceDiff, tokenize } from './wordDiff.js';
import { wordHeadingPrefix } from './wordIndexes.js';

const MAX_LINES = 20000;
const CACHE_SIZE = 16_000_000;
// The browser gives up after 20 seconds. Answer before that, time in the queue included.
const WAIT_MS = 10_000;
// A failed file is not read again at every visit.
const RETRY_MS = 60_000;
const PAIR_WINDOW = 50;
const PAIR_SIMILARITY = 0.5;
const MOVE_MIN_LENGTH = 12;
const MOVE_MAX_CELLS = 4_000_000;
const OFFICE_ID = 'office:';
const BULLETS = ['•', '–', '▪'];

const clean = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .replace(/[\u00ad\u200b\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const row = (cells) => {
  const values = cells.map(clean);
  return values.some(Boolean) ? values.join(' | ').trim() : '';
};

// ---------------------------------------------------------------------------
//  Lines of a saved Word file
// ---------------------------------------------------------------------------
// The working copy writes an ordered list label as text, followed by a tab.
const LIST_LABEL = /^((?:\d{1,4}|[a-z]{1,8}|[A-Z]{1,8})\.)\t+/;

function fileLines(text, lineMeta) {
  const lines = [];
  let heading = -1;
  for (const [i, raw] of text.split('\n').entries()) {
    const meta = lineMeta?.[i];
    if (meta?.toc || meta?.imageOnly) continue;
    if (meta?.table) {
      const value = row(raw.split('\t'));
      if (value) lines.push({ kind: 'text', depth: heading + 1, number: null, text: value });
      continue;
    }
    const own = meta?.wordNumber ? null : LIST_LABEL.exec(raw);
    const number = meta?.wordNumber ?? own?.[1];
    const prefix = own ? own[0] : number ? `${number} ` : '';
    const value = clean(raw.startsWith(prefix) ? raw.slice(prefix.length) : raw);
    if (!value) continue;
    const level = meta?.headingLevel;
    if (level) heading = level - 1;
    lines.push({
      kind: level ? 'heading' : 'text',
      depth: level ? heading : heading + 1,
      // A bullet is not a number.
      number: number && /[\p{L}\p{N}]/u.test(number) ? number : null,
      text: value,
    });
  }
  return lines;
}

const UNAVAILABLE = { status: 'unavailable', lines: [] };
const cache = new Map();
let cachedSize = 0;
const running = new Map();

function forget(key) {
  cachedSize -= cache.get(key)?.size ?? 0;
  cache.delete(key);
}

function recall(key) {
  const entry = cache.get(key);
  if (entry && Date.now() >= entry.until) forget(key);
  return cache.get(key)?.result;
}

function remember(key, result) {
  forget(key);
  const size = result.lines.reduce((sum, line) => sum + line.text.length + 50, 1000);
  cache.set(key, { result, size, until: result.status === 'text' ? Infinity : Date.now() + RETRY_MS });
  cachedSize += size;
  // The oldest entries go first. The new one always stays.
  for (const old of cache.keys()) {
    if (cachedSize <= CACHE_SIZE || old === key) break;
    forget(old);
  }
}

async function extractLines(doc, bytes) {
  try {
    const extracted = await runExtractTask(
      'docx-structure',
      { buffer: new Uint8Array(bytes), limits: { maxTextChars: EXTRACT_LIMITS.maxTextChars } },
      { timeoutMs: EXTRACT_LIMITS.timeoutMs, maxMemoryMb: EXTRACT_LIMITS.maxMemoryMb },
    );
    const lines = fileLines(String(extracted.text).replace(/\r\n/g, '\n'), extracted.lineMeta);
    return lines.length > MAX_LINES ? UNAVAILABLE : { status: 'text', lines };
  } catch (e) {
    logger.warn('office_text.failed', { documentId: doc.id, code: e?.code });
    return UNAVAILABLE;
  }
}

/** Requests for the same file share one reading. It never rejects and always fills the cache. */
function readLines(key, doc, bytes) {
  let task = running.get(key);
  if (!task) {
    task = extractLines(doc, bytes).then((result) => {
      remember(key, result);
      running.delete(key);
      return result;
    });
    running.set(key, task);
  }
  return task;
}

/** How long one request may wait for file text. All files of the request share it. */
export const officeDeadline = () => Date.now() + WAIT_MS;

/** Lines of the exact stored file: { status: 'text' | 'spreadsheet' | 'unavailable', lines }. */
export async function officeLines(db, pid, doc, lang = 'tr', deadline = officeDeadline()) {
  // Always before the cache: another reader may have filled it.
  assertClearance(doc.clearanceLevel);
  if (doc.euroOfficeFormat === 'xlsx') return { status: 'spreadsheet', lines: [] };
  const key = `${pid}:${doc.id}:${doc.euroOfficeHash}`;
  const known = recall(key);
  if (known) return known;
  // Files left over when the time is up are read by the next request.
  if (Date.now() >= deadline) return UNAVAILABLE;
  let bytes;
  try {
    bytes = await readOfficeArtifact(db, pid, doc, lang);
  } catch (e) {
    if (e?.status !== 409) throw e;
    return UNAVAILABLE;
  }
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, Math.max(0, deadline - Date.now()), UNAVAILABLE);
  });
  try {
    return await Promise.race([readLines(key, doc, bytes), late]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
//  Lines of a structured document, in the form its Word working copy uses
// ---------------------------------------------------------------------------
function runText(r) {
  if (r.br) return '\n';
  if (!r.text || r.image || r.imagePlaceholder) return '';
  const href = r.link?.kind === 'external' ? r.link.href : null;
  return href && r.text.trim() !== href ? `${r.text} ⟨${href}⟩` : r.text;
}
const runsText = (runs) => (runs ?? []).map(runText).join('');

function cellText(blocks, depth) {
  const parts = [];
  for (const b of blocks) {
    if (b.kind === 'hr') continue;
    if (b.kind === 'table') {
      const caption = clean(runsText(b.table.caption));
      if (caption) parts.push(caption);
      const inner = tableRows(b.table, depth + 1)
        .map((cells) => cells.join(' | '))
        .join(' ');
      if (inner) parts.push(inner);
      continue;
    }
    const text = clean(runsText(b.runs));
    if (!text) continue;
    const bullet = depth ? '' : BULLETS[(Math.min(b.list?.level ?? 1, 9) - 1) % 3];
    const label = b.list ? (b.list.ordered ? orderedLabel(b.list) : bullet) : '';
    parts.push(label ? `${label} ${text}` : text);
  }
  return parts.join(' ');
}

function tableRows(table, depth) {
  let placed;
  try {
    placed = layoutGrid(table.rows).placed;
  } catch {
    placed = table.rows.map((r) => r.cells.map((cell) => ({ cell })));
  }
  // The reader keeps an empty cell for a vertical merge, but not in a nested table.
  return placed.map((cells) =>
    cells.filter((p) => !depth || !p.cont).map((p) => (p.cont ? '' : cellText(p.cell.blocks, depth))),
  );
}

/**
 * Lines of heading and text nodes, in document order.
 * headings: heading lines of the Word side. Word may number a heading by style, and then the
 * number is not part of its text. One file can hold both forms, so each heading follows its own
 * counterpart. A heading without one follows the rest of the file.
 */
export function structuralLines(nodes, { refs, headings = [] } = {}) {
  const lines = [];
  const written = new Set(headings.map((l) => l.text));
  const automatic = new Set(headings.filter((l) => l.number).map((l) => l.text));
  const numbered = automatic.size > 0 && !headings.some((l) => !l.number && /^\d/.test(l.text));
  for (const n of nodes) {
    const depth = n.depth ?? 0;
    if (n.kind === 'heading') {
      const title = String(n.heading ?? '');
      const prefix = wordHeadingPrefix(n.number, title);
      const plain = clean(title);
      const typed = clean(prefix + title);
      const own = prefix && !written.has(typed) && (automatic.has(plain) || numbered);
      const text = own ? plain : typed;
      if (text) lines.push({ kind: 'heading', depth, number: own ? String(n.number) : null, text });
      continue;
    }
    const add = (value, number = null) =>
      value.split('\n').forEach((part, i) => {
        const text = clean(part);
        if (text) lines.push({ kind: 'text', depth, number: i ? null : number, text });
      });
    const { blocks } = parseRichText(n.body, { captionIndexOnly: true, refs });
    // A text node without content leaves nothing in the working copy, not even its clause number.
    if (!blocks.length) continue;
    if (n.clauseNo) add(String(n.clauseNo));
    for (const b of blocks) {
      if (b.kind === 'hr') continue;
      if (b.kind === 'table') {
        add(runsText(b.table.caption));
        for (const cells of tableRows(b.table, 0)) add(row(cells));
      } else add(runsText(b.runs), b.list?.ordered ? orderedLabel(b.list) : null);
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------
//  Matching two sides
// ---------------------------------------------------------------------------
const wordsOf = (text) => tokenize(text.toLocaleLowerCase('tr')).filter((w) => /[\p{L}\p{N}]/u.test(w));

/**
 * One id per line and side. Equal, edited and moved lines share an id.
 * null: the sides differ too much for a line comparison.
 */
export function alignLines(left, right, { moves = true } = {}) {
  const ops = sequenceDiff(
    left.map((l) => l.text),
    right.map((l) => l.text),
  );
  if (!ops) return null;
  const a = new Array(left.length).fill(null);
  const b = new Array(right.length).fill(null);
  let next = 0;
  const pair = (i, j) => {
    a[i] = b[j] = next++;
  };
  // An edited line stays one row. Pairs within a gap never cross.
  let removed = [];
  let added = [];
  const closeGap = () => {
    const words = added.map((j) => wordsOf(right[j].text));
    let from = 0;
    for (const i of removed) {
      if (from >= added.length) break;
      const own = wordsOf(left[i].text);
      let best = -1;
      let score = 0;
      for (let k = from; k < Math.min(added.length, from + PAIR_WINDOW); k++) {
        const value = dice(own, words[k]);
        if (value >= PAIR_SIMILARITY && value > score) {
          best = k;
          score = value;
        }
      }
      if (best < 0) continue;
      pair(i, added[best]);
      from = best + 1;
    }
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  for (const [op] of ops) {
    if (op === 'del') removed.push(i++);
    else if (op === 'ins') added.push(j++);
    else {
      closeGap();
      pair(i++, j++);
    }
  }
  closeGap();
  if (moves && left.length * right.length <= MOVE_MAX_CELLS) {
    // Only a long line that is unique among the unmatched lines counts as moved.
    const unique = (lines, ids) => {
      const at = new Map();
      lines.forEach(({ text }, n) => {
        if (ids[n] === null && text.length >= MOVE_MIN_LENGTH) at.set(text, at.has(text) ? -1 : n);
      });
      return at;
    };
    const targets = unique(right, b);
    for (const [text, from] of unique(left, a)) {
      const to = targets.get(text) ?? -1;
      if (from >= 0 && to >= 0) pair(from, to);
    }
  }
  const complete = (ids) => ids.map((id) => id ?? next++);
  return { left: complete(a), right: complete(b), same: ops.every(([op]) => op === 'eq') };
}

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A line in the shape of a captured documentNode. Its id is not a database id. */
export function officeNode(doc, id, line, kind = line.kind) {
  const heading = kind === 'heading';
  return {
    id: `${OFFICE_ID}${doc.id}:${id}`,
    documentId: doc.id,
    parentNodeId: null,
    kind,
    heading: heading ? line.text : null,
    body: heading ? null : escapeText(line.text),
    clauseNo: null,
    requirementId: null,
    testCaseId: null,
    number: line.number,
    sectionNumber: null,
    depth: line.depth,
    version: null,
    clearanceLevel: doc.clearanceLevel,
  };
}

/** Add projected lines to a state, after the nodes of the documents above this one. */
export function addOfficeNodes(st, doc, nodes) {
  const position = doc.position ?? 0;
  let last = -1;
  for (const n of st.nodes.values())
    if ((st.documents.get(n.documentId)?.position ?? 0) < position && n.order > last) last = n.order;
  // Captured nodes use whole numbers.
  nodes.forEach((n, i) => st.nodes.set(n.id, { ...n, order: last + (i + 1) * 1e-6 }));
}
const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);
export const nativeDocuments = (st) => [...st.documents.values()].filter(isNativeOffice).sort(byPosition);

/** Two sides ({ hash, status, lines }) of one document as nodes with shared ids. */
export function pairOffice(doc, left, right, opts) {
  const nodes = (lines, ids, kinds) => lines.map((line, i) => officeNode(doc, ids?.[i] ?? i, line, kinds?.get(ids[i])));
  if (left.hash && left.hash === right.hash)
    return { status: null, left: nodes(left.lines), right: nodes(right.lines) };
  const failed = ['spreadsheet', 'unavailable'].find((s) => left.status === s || right.status === s);
  const ids = failed ? null : alignLines(left.lines, right.lines, opts);
  if (!ids) return { status: failed ?? 'unavailable', left: [], right: [] };
  // A line that only became a heading must not lose its text on one side.
  const kinds = new Map(ids.right.map((id, i) => [id, right.lines[i].kind]));
  return {
    status: ids.same ? 'sameText' : 'text',
    left: nodes(left.lines, ids.left, kinds),
    right: nodes(right.lines, ids.right, kinds),
  };
}

/** The structured side of a comparison with a Word file. References resolve for the current reader. */
export async function structuralSide(db, pid, nodes, office, perms) {
  const bodies = nodes.map((n) => n.body).filter((html) => /\sdata-(?:item|doc)-id=/.test(html ?? ''));
  let refs;
  if (bodies.length) {
    const { collectRichRefs, loadRichContext } = await import('./richRefs.js');
    ({ refs } = await loadRichContext(db, pid, collectRichRefs(bodies), perms, { withFiles: false }));
  }
  const headings = office.lines.filter((l) => l.kind === 'heading');
  return { hash: null, status: 'text', lines: structuralLines(nodes, { refs, headings }) };
}

// ---------------------------------------------------------------------------
//  Version comparison
// ---------------------------------------------------------------------------
/**
 * Replace the nodes of every changed native document in both states with its lines.
 * @returns {Promise<Map<string, string>>} document id -> status
 */
export async function projectOfficeText(db, pid, a, b, { lang, perms, deadline = officeDeadline() }) {
  const result = new Map();
  for (const to of [...b.documents.values()].sort(byPosition)) {
    const id = to.id;
    const from = a.documents.get(id);
    if (!from || (!isNativeOffice(from) && !isNativeOffice(to))) continue;
    if (from.euroOfficeHash === to.euroOfficeHash && from.euroOfficeFormat === to.euroOfficeFormat) continue;
    const own = (st) =>
      [...st.nodes.values()]
        .filter((n) => n.documentId === id && !n.requirementId && !n.testCaseId)
        .sort((x, y) => x.order - y.order);
    const file = async (doc) =>
      isNativeOffice(doc) ? { hash: doc.euroOfficeHash, ...(await officeLines(db, pid, doc, lang, deadline)) } : null;
    let [left, right] = await Promise.all([file(from), file(to)]);
    left ??= await structuralSide(db, pid, own(a), right, perms);
    right ??= await structuralSide(db, pid, own(b), left, perms);
    const pair = pairOffice(to, left, right);
    for (const [st, doc, nodes] of [
      [a, from, pair.left],
      [b, to, pair.right],
    ]) {
      for (const n of own(st)) st.nodes.delete(n.id);
      addOfficeNodes(st, doc, nodes);
    }
    result.set(id, pair.status);
  }
  return result;
}

/** A file digest is not a readable value, and a projected line has no record to open or restore. */
export function describeOfficeChanges(changes, office) {
  for (const c of changes) {
    if (c.kind === 'document' && office.has(c.documentId))
      c.fields = c.fields.map((f) =>
        f.field === 'euroOfficeHash' ? { field: f.field, from: null, to: null, note: office.get(c.documentId) } : f,
      );
    if (c.kind === 'node' && c.nodeId.startsWith(OFFICE_ID)) {
      c.entityId = null;
      // The label is cut from an escaped body and can end inside an entity.
      if (c.nodeKind !== 'heading') c.label = htmlToText(c.label.replace(/&[a-z]*$/, ''));
    }
  }
}
