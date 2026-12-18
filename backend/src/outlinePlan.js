import { createHash } from 'node:crypto';
import { bad, assertPerm } from './chainCommon.js';
import { currentClearance } from './access.js';
import { parseRichText, plainTextOf } from './richText.js';
import { cleanRichText } from './sanitize.js';
import { compareKeys } from './sortKey.js';
import { xmlEscape } from './xlsxStream.js';

export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const invalidPlan = () => bad('Başlık seçimini ve sırasını kontrol edin.', 400, 'OUTLINE_SELECTION');
export const limitError = () => bad('Başlık ağacı aktarım sınırını aşıyor.', 413, 'OUTLINE_LIMIT');

function descriptionParts(body) {
  const parts = [];
  const parsed = parseRichText(body || '');
  if (parsed.truncated) throw limitError();
  for (const block of parsed.blocks) {
    if (block.kind === 'table') {
      const table = block.table.rows.map((row) => row.cells.map((cell) => plainTextOf({ blocks: cell.blocks })));
      if (table.length > 100 || table.some((row) => row.length > 32)) throw limitError();
      if (table.length) parts.push(table);
    } else {
      const text = plainTextOf({ blocks: [block] });
      if (text) parts.push(text);
    }
  }
  return parts;
}

// Only narrative children of visible headings. A hidden parent or an intervening
// requirement/test cuts off that branch. Internal references never become links.
export async function documentOutline(tx, req, pid, id) {
  await assertPerm(req, 'read');
  const doc = await tx.document.findFirst({
    where: { projectId: pid, id },
    select: { id: true, clearanceLevel: true },
  });
  if (!doc) throw bad('Kaynak doküman bulunamadı.', 404, 'DOCUMENT_NOT_FOUND');
  const [size] = await tx.$queryRaw`
    SELECT COUNT(*)::int AS n, SUM(octet_length(COALESCE(body, '')))::bigint AS bytes
    FROM "DocumentNode" WHERE "projectId" = ${pid} AND "documentId" = ${id}
      AND kind IN ('heading','text') AND "clearanceLevel" <= ${currentClearance() ?? 1}`;
  if (size.n > 3000 || size.bytes > 4 * 1024 * 1024) throw limitError();
  const nodes = await tx.documentNode.findMany({
    where: { projectId: pid, documentId: id, kind: { in: ['heading', 'text'] }, requirementId: null, testCaseId: null },
    select: {
      id: true,
      parentNodeId: true,
      sortKey: true,
      kind: true,
      heading: true,
      body: true,
      clearanceLevel: true,
    },
    take: 3001,
  });
  if (nodes.length > 3000) throw limitError();
  const children = new Map();
  for (const n of nodes) {
    if (!children.has(n.parentNodeId)) children.set(n.parentNodeId, []);
    children.get(n.parentNodeId).push(n);
  }
  const rows = [];
  const visit = (id, parent, depth) => {
    const list = children.get(id) || [];
    list.sort((a, b) => compareKeys(a.sortKey, b.sortKey) || compareKeys(a.id, b.id));
    for (const n of list) {
      if (n.kind === 'text') {
        if (parent) {
          const parts = descriptionParts(n.body);
          for (const part of parts) {
            const field = Array.isArray(part) ? 'tableLevel' : 'textLevel';
            parent[field] = Math.max(parent[field], n.clearanceLevel);
            parent.parts.push(part);
          }
        }
        continue;
      }
      if (!n.heading?.trim()) continue;
      if (rows.length >= 300 || depth > 20 || n.heading.length > 500) throw limitError();
      const level = Math.max(doc.clearanceLevel, n.clearanceLevel);
      const row = {
        key: rows.length,
        parent: parent?.key ?? null,
        title: n.heading,
        level,
        textLevel: level,
        tableLevel: level,
        parts: [],
      };
      rows.push(row);
      visit(n.id, row, depth + 1);
    }
  };
  visit(null, null, 1);
  if (!rows.length) throw bad('Aktarılabilir başlık bulunamadı.', 422, 'OUTLINE_EMPTY');
  if (Buffer.byteLength(JSON.stringify(rows)) > 1024 * 1024) throw limitError();
  return { rows, digest: digest(JSON.stringify([pid, id, rows])) };
}

function renderPart(part) {
  if (typeof part === 'string') return `<p>${xmlEscape(part)}</p>`;
  return (
    '<table><tbody>' +
    part.map((row) => '<tr>' + row.map((cell) => `<td>${xmlEscape(cell)}</td>`).join('') + '</tr>').join('') +
    '</tbody></table>'
  );
}

// The client chooses indices and titles. Parentage, labels, paragraphs and
// table cells all come from the newly validated source.
export function buildOutlinePlan(source, input, targetLevel) {
  if (input.digest !== source.digest) throw bad('Kaynak değişti. Önizlemeyi yenileyin.', 409, 'OUTLINE_STALE');
  const { selection, descriptions, tables } = input;
  if (!Array.isArray(selection) || !selection.length || selection.length > source.rows.length) throw invalidPlan();
  for (const flag of [descriptions, tables, input.keepFormat])
    if (flag !== undefined && typeof flag !== 'boolean') throw invalidPlan();
  const seen = new Set();
  const ancestry = [];
  return selection.map((choice) => {
    const key = choice?.key;
    const title = typeof choice?.title === 'string' && choice.title.trim();
    if (
      !Number.isInteger(key) ||
      !source.rows[key] ||
      seen.has(key) ||
      !title ||
      title.length > 500 ||
      /\p{Cc}/u.test(title)
    )
      throw invalidPlan();
    const row = source.rows[key];
    while (ancestry.length && ancestry.at(-1) !== row.parent) ancestry.pop();
    if (row.parent !== null && !ancestry.length) throw invalidPlan();
    ancestry.push(key);
    seen.add(key);
    const floor = Math.max(row.level ?? 1, descriptions ? (row.textLevel ?? 1) : 1, tables ? (row.tableLevel ?? 1) : 1);
    if (targetLevel < floor) throw bad('Hedefin gizlilik derecesi seçilen içerik için yetersiz.', 409, 'OUTLINE_CLASS');
    const parts = row.parts.filter((part) => (Array.isArray(part) ? tables : descriptions));
    const html = parts.map(renderPart).join('');
    if (html.length > 100000) throw limitError();
    return { key, parent: row.parent, title, body: html ? cleanRichText(html) : null };
  });
}
