import { Prisma } from '@prisma/client';
import { decodeEntities } from './richText.js';

// Work on stored, sanitized markup. Never resolve a link, read the file library,
// decode the diagram JSON or require a deleted preview to still exist.
function describe(html) {
  const diagrams = [];
  const images = [];
  const tables = [];
  const stack = [];
  const text = [];
  let start = 0;
  for (const match of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^<>]*>/gi)) {
    const [tag, closing, name] = match;
    const target = stack.at(-1) ?? text;
    target.push(html.slice(start, match.index));
    start = match.index + tag.length;
    const kind = name.toLowerCase();
    if (kind === 'img') {
      const attrs = Object.create(null);
      for (const [, key, value, legacy] of tag.matchAll(/\s([\w-]+)=(?:"([^"]*)"|'([^']*)')/gi))
        attrs[key.toLowerCase()] = value ?? legacy;
      const source = attrs['data-gitsis-diagram'];
      if (source) {
        diagrams.push({
          source,
          size: (attrs.width || '800') + '/' + (attrs.height || ''),
          alt: attrs.alt || '',
        });
      } else images.push(attrs['data-file-id'] || attrs.src || tag);
    } else if (kind === 'table') {
      if (!closing) stack.push([tag]);
      else if (stack.length) {
        target.push(tag);
        tables.push(stack.pop().join(''));
      }
    } else if (stack.length) target.push(tag);
    else if (kind === 'br' || (closing && /^(p|div|li|h[1-6]|blockquote|pre)$/.test(kind))) text.push(' ');
  }
  text.push(html.slice(start));
  return { diagrams, images, tables, text: decodeEntities(text.join('')).replace(/\s+/g, ' ').trim() };
}

// Match occurrences, not positions. Inserting at the front must not turn all
// following items into edits. Preserve multiplicity even for identical copies.
function unmatched(before, after, key = (x) => x) {
  const counts = new Map();
  for (const item of after) {
    const k = key(item);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const consume = (item) => {
    const k = key(item);
    const remaining = counts.get(k);
    if (!remaining) return false;
    counts.set(k, remaining - 1);
    return true;
  };
  const removed = before.filter((item) => !consume(item));
  return [removed, after.filter(consume)];
}

function compareDiagrams(before, after, changes) {
  const content = (d) => d.source + ':' + d.alt;
  const [old, next] = unmatched(before, after, (d) => d.size + ':' + content(d));
  const [removed, added] = unmatched(old, next, content);
  const resized = old.length - removed.length;
  // Editing replaces the PNG and there is no permanent occurrence ID.
  // Pair remaining replacements in document order, after matching unchanged sources.
  const edits = Math.min(removed.length, added.length);
  let alsoResized = 0;
  for (let i = 0; i < edits; i++) if (removed[i].size !== added[i].size) alsoResized++;
  if (resized + alsoResized) changes.diagramResized = resized + alsoResized;
  if (edits) changes.diagramEdited = edits;
  if (removed.length > edits) changes.diagramRemoved = removed.length - edits;
  if (added.length > edits) changes.diagramAdded = added.length - edits;
}

export function descriptionChanges(before, after) {
  if (before === after) return {};
  const left = describe(before);
  const right = describe(after);
  const changes = {};
  compareDiagrams(left.diagrams, right.diagrams, changes);
  const [removed, added] = unmatched(left.images, right.images);
  if (removed.length) changes.imageRemoved = removed.length;
  if (added.length) changes.imageAdded = added.length;
  const [old, next] = unmatched(left.tables, right.tables);
  const edited = Math.min(old.length, next.length);
  if (edited) changes.tableEdited = edited;
  if (old.length > edited) changes.tableRemoved = old.length - edited;
  if (next.length > edited) changes.tableAdded = next.length - edited;
  if (left.text !== right.text) changes.text = 1;
  if (!Object.keys(changes).length) changes.format = 1;
  return changes;
}

// Worst case: hundreds of multi-megabyte inline PNGs on a single page. Never
// truncate a description and then report the truncated tail as a deletion.
const PAGE_BYTES = 32 * 1024 * 1024;

export async function addVersionContentChanges(db, page, pid, kind, id, ctx) {
  const events = new Map(page.filter((e) => e.kind === 'version' && e.version > 1).map((e) => [e.version, e]));
  const versions = [...events.keys()];
  const types = kind === 'requirement' ? ctx.reqTypes : ctx.testTypes;
  if (!versions.length || !types.length) return;
  const wanted = [...new Set(versions.flatMap((v) => [v, v - 1]))];
  // Full snapshots contain the item's identity and type at that version.
  // Check both historical permissions before joining, even at a page boundary.
  // Keep the large bodies out of the join and window sort. Only the bounded
  // pairs are read back, independently of the order of events on the page.
  const rows = await db.$queryRaw`
    WITH visible AS MATERIALIZED (
      SELECT v.version, d.title, octet_length(d.description #>> '{}') AS size,
        jsonb_build_array(d.field, d.attributes, d."componentId", d."plannedVerificationMethod",
          d."relatedDocuments", d.preconditions, d."verificationMethod", d.steps) AS other
      FROM "ItemVersion" v
      CROSS JOIN LATERAL jsonb_to_record(CASE WHEN jsonb_typeof(v.data) = 'object' THEN v.data END)
        AS d(id text, "projectId" text, version text, type text, title jsonb, description jsonb,
          field text, attributes jsonb, "componentId" text, "plannedVerificationMethod" text,
          "relatedDocuments" jsonb, preconditions text, "verificationMethod" text, steps jsonb)
      WHERE v."projectId" = ${pid} AND v."itemKind" = ${kind} AND v."itemId" = ${id}
        AND v.version IN (${Prisma.join(wanted)}) AND v."clearanceLevel" <= ${ctx.level}
        AND d.id = v."itemId" AND d."projectId" = v."projectId" AND d.version = v.version::text
        AND d.type IN (${Prisma.join(types)})
        AND jsonb_typeof(d.title) = 'string' AND jsonb_typeof(d.description) = 'string'
    ), pairs AS (
      SELECT n.version, n.title IS DISTINCT FROM p.title AS "titleChanged", n.other IS DISTINCT FROM p.other AS "otherChanged",
        sum(p.size + n.size) OVER (ORDER BY n.version DESC) AS bytes
      FROM visible n JOIN visible p ON p.version = n.version - 1
      WHERE n.version IN (${Prisma.join(versions)})
    ), selected AS (
      SELECT * FROM pairs WHERE bytes <= ${PAGE_BYTES}
    ), needed AS (
      SELECT version FROM selected UNION SELECT version - 1 FROM selected
    )
    SELECT v.version, v.data->>'description' AS body, p."titleChanged", p."otherChanged"
    FROM needed JOIN "ItemVersion" v USING (version)
    LEFT JOIN selected p ON p.version = v.version
    WHERE v."projectId" = ${pid} AND v."itemKind" = ${kind} AND v."itemId" = ${id}
      AND v."clearanceLevel" <= ${ctx.level}`;
  const snapshots = new Map(rows.map((s) => [s.version, s]));
  for (const [version, event] of events) {
    const current = snapshots.get(version);
    const previous = snapshots.get(version - 1);
    // A snapshot may only be present as a predecessor, never infer a pair.
    if (!previous || current?.titleChanged == null) continue;
    const changes = descriptionChanges(previous.body, current.body);
    if (current.titleChanged) changes.title = 1;
    if (current.otherChanged) changes.other = 1;
    if (Object.keys(changes).length) event.contentChanges = changes;
  }
}
