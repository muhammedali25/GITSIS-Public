// Caller supplies loadContext's authorized document and live placements, under
// the project lock for writes. No approval, export or evidence prerequisites.
import { bad } from './chainCommon.js';
import { sha256, stable } from './docBaselineCapture.js';
import { readOfficeArtifact } from './euroOfficeArtifact.js';
import { richContentForm, richPlainText } from './richText.js';
import { tadRichFields } from './tadRich.js';
import { buildOutline } from './specDocuments.js';

const DOCUMENT = 'document';
const digest = (value) => sha256(stable(value));
const fields = (...keys) => Object.fromEntries(keys.map((key) => [key, true]));
const common = fields('id', 'text_id', 'type', 'title', 'description', 'field', 'attributes');
const requirement = {
  ...common,
  ...fields('parentId', 'partNo', 'componentId', 'plannedVerificationMethod', 'relatedDocuments'),
  ...fields('sourceDocumentId', 'sourceQuote', 'sourceStart', 'sourceEnd'),
};
const testCase = { ...common, ...fields('preconditions', 'verificationMethod', 'steps') };

async function readNodes(db, { pid, doc, items, level }) {
  const scope = { projectId: pid, clearanceLevel: { lte: level } };
  const live = (entityType) => {
    const rows = items.filter((i) => i.entityType === entityType);
    return {
      ...scope,
      deletedAt: null,
      id: { in: rows.map((i) => i.id) },
      type: { in: [...new Set(rows.map((i) => i.type))] },
    };
  };
  const nodes = await db.documentNode.findMany({
    where: {
      ...scope,
      documentId: doc.id,
      OR: [
        { requirementId: null, testCaseId: null, kind: { notIn: ['requirement', 'testItem'] } },
        { kind: 'requirement', testCaseId: null, requirement: live('requirement') },
        { kind: 'testItem', requirementId: null, testCase: live('testcase') },
      ],
    },
    select: {
      ...fields('id', 'parentNodeId', 'sortKey', 'kind', 'heading', 'body', 'clauseNo', 'attributes'),
      requirement: { select: requirement },
      testCase: { select: testCase },
    },
  });
  const expected = new Map(items.map((i) => [i.nodeId, i]));
  const stale = () => bad('Doküman değişti. Lütfen yenileyin.', 409, 'QDMS_REVISION_CONFLICT');
  for (const node of nodes) {
    const item = node.requirement || node.testCase;
    if (!item) continue;
    const placement = expected.get(node.id);
    if (placement?.id !== item.id || placement.type !== item.type) throw stale();
    expected.delete(node.id);
  }
  if (expected.size) throw stale();
  // Follow the editor's sibling order without hashing computed section numbers,
  // depth or child counts. An insertion should not invalidate all later rows.
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ordered = buildOutline(nodes).map(({ id }) => byId.get(id));
  if (ordered.length !== nodes.length) throw stale();
  return ordered;
}

// Internal labels can survive the deletion or reclassification of a target.
// Preserve the target in the fingerprint only. Never resolve or copy its label.
function rich(value, files) {
  const html = String(value ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<a\b[^>]*\sdata-(?:item|doc)-id=[^>]*>)[\s\S]*?<\/a>/gi, '$1</a>')
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const id = /\sdata-file-id="([a-f\d-]{36})"/i.exec(tag)?.[1];
      if (id) files.add(id.toLowerCase());
      // Keep the complete inline image and data-gitsis-diagram payload even
      // when the rendered PNG is unchanged.
      return tag.replace(/\s(?:width|height)="[^"]*"/gi, '');
    });
  return richContentForm(html);
}

function excerpt(...parts) {
  const text = parts
    .filter(Boolean)
    .map((part) =>
      richPlainText(
        String(part)
          .replace(/<img\b[^>]*>/gi, '▧')
          .replace(/<a\b[^>]*\sdata-(?:item|doc)-id=[^>]*>[\s\S]*?<\/a>/gi, '↗'),
      ),
    )
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= 320) return text;
  return text.slice(0, 319).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

// One opaque fingerprint per incident edge and local endpoint. A soft-deleted
// opposite end removes the edge even while the link itself is retained. Never
// retrieve the other item's code, title, content or version.
async function traceEdges(db, { pid, items, level }) {
  if (!items.length) return [];
  const ids = items.map((i) => i.id);
  return db.$queryRaw`
    SELECT e.local_id AS "itemId",
           encode(sha256(convert_to(jsonb_build_array(l."fromId", l."toId", l.type, l.rationale)::text, 'UTF8')), 'hex') AS hash
      FROM "TraceabilityLink" l
      CROSS JOIN LATERAL (VALUES (l."fromId", l."toId"), (l."toId", l."fromId")) e(local_id, other_id)
     WHERE l."projectId" = ${pid} AND l."clearanceLevel" <= ${level}
       AND (l."fromId" = ANY(${ids}::text[]) OR l."toId" = ANY(${ids}::text[]))
       AND e.local_id = ANY(${ids}::text[])
       AND (EXISTS (SELECT 1 FROM "Requirement" r WHERE r.id = e.other_id AND r."projectId" = ${pid}
                     AND r."deletedAt" IS NULL AND r."clearanceLevel" <= ${level})
         OR EXISTS (SELECT 1 FROM "TestCase" t WHERE t.id = e.other_id AND t."projectId" = ${pid}
                     AND t."deletedAt" IS NULL AND t."clearanceLevel" <= ${level})
         OR EXISTS (SELECT 1 FROM "GlossaryTerm" g WHERE g.id = e.other_id AND g."projectId" = ${pid}
                     AND g."deletedAt" IS NULL))`;
}

async function relations(db, ctx, entries) {
  const { pid, doc, items, level } = ctx;
  const scope = { projectId: pid, clearanceLevel: { lte: level } };
  const byItem = new Map(items.map((i) => [i.id, entries.get(i.nodeId)]));
  for (const edge of await traceEdges(db, ctx)) byItem.get(edge.itemId).links.push(edge.hash);

  const links = await db.documentLink.findMany({
    where: {
      projectId: pid,
      OR: [{ fromDocumentId: doc.id }, { toDocumentId: doc.id }],
      fromDocument: scope,
      toDocument: scope,
    },
    select: fields('fromDocumentId', 'toDocumentId', 'kind', 'customName', 'note'),
  });
  for (const link of links) entries.get(DOCUMENT).links.push(digest(link));
  const components = await db.componentDocument.findMany({
    where: { projectId: pid, documentId: doc.id, component: scope },
    select: { componentId: true },
  });
  for (const link of components) entries.get(DOCUMENT).links.push(digest(link));

  const nativeHeading = { ...scope, documentId: doc.id, kind: 'heading', requirementId: null, testCaseId: null };
  const intents = await db.fileIntentLink.findMany({
    where: {
      projectId: pid,
      documentId: doc.id,
      file: scope,
      ...(doc.euroOfficeHash && { OR: [{ headingId: null }, { heading: nativeHeading }] }),
    },
    select: fields('headingId', 'fileId'),
  });
  for (const link of intents) {
    const entry = entries.get(doc.euroOfficeHash ? DOCUMENT : (link.headingId ?? DOCUMENT));
    if (entry) {
      entry.files.add(link.fileId);
      entry.links.push(digest(link));
    }
  }
  if (items.length) {
    const attachments = await db.attachment.findMany({
      where: {
        ...scope,
        invalidatedAt: null,
        document: scope,
        OR: ['requirement', 'testcase'].map((entityType) => ({
          entityType,
          entityId: { in: items.filter((i) => i.entityType === entityType).map((i) => i.id) },
        })),
      },
      select: fields('entityId', 'documentId', 'summary'),
    });
    for (const attachment of attachments) {
      const entry = byItem.get(attachment.entityId);
      entry.files.add(attachment.documentId);
      entry.links.push(digest(attachment));
    }
  }

  // Hash shared library bytes once per capture, including same-ID replacements.
  const ids = new Set();
  for (const entry of entries.values()) for (const id of entry.files) ids.add(id);
  if (!ids.size) return;
  const files = await db.$queryRaw`
    SELECT id, ext, encode(sha256(content), 'hex') AS hash FROM "ProjectDocument"
     WHERE "projectId" = ${pid} AND "clearanceLevel" <= ${level} AND id = ANY(${[...ids]}::text[])`;
  const hashes = new Map(files.map((file) => [file.id, digest(file)]));
  for (const entry of entries.values()) {
    for (const id of entry.files) if (hashes.has(id)) entry.links.push(hashes.get(id));
  }
}

export async function captureReviewContent(db, ctx, inspectNodes) {
  const { pid, doc, level } = ctx;
  if (!pid || !doc?.id || doc.projectId !== pid || !level || doc.clearanceLevel > level || !Array.isArray(ctx.items))
    throw bad('Doküman erişimi gerekiyor.', 403, 'QDMS_FORBIDDEN');
  // Native conversion freezes the original outline for history. Never expose
  // its excerpts or fall back to it if the current file fails verification.
  const native = Boolean(doc.euroOfficeHash);
  if (native) await readOfficeArtifact(db, pid, doc);
  const entries = new Map();
  function add(id, code, text, files, content) {
    entries.set(id, { id, code: code || '', text, files, content: digest(content), links: [] });
  }
  // The document description is plain text. Only rich fields on placed nodes
  // can introduce library image dependencies.
  add(DOCUMENT, doc.code, excerpt(doc.title, doc.description), new Set(), {
    pid,
    id: doc.id,
    type: doc.typeKey,
    code: doc.code,
    number: doc.documentNumber,
    stock: doc.stockNumber,
    title: doc.title,
    description: doc.description,
    parent: doc.parentDocumentId,
    source: doc.sourceDocumentId,
    component: doc.componentId,
    // Bind workbook format to review evidence without changing existing Word review hashes.
    ...(doc.euroOfficeFormat === 'xlsx' ? { xlsx: doc.euroOfficeHash } : { word: doc.euroOfficeHash }),
  });
  const nodes = native ? [] : await readNodes(db, ctx);
  inspectNodes?.(nodes);
  for (const node of nodes) {
    const { requirement: req, testCase: test, ...structure } = node;
    const item = req || test;
    const refs = new Set();
    structure.body = rich(node.body, refs);
    const body = rich(item?.description, refs);
    if (test) for (const { html } of tadRichFields(test)) rich(html, refs);
    const steps = Array.isArray(test?.steps) ? test.steps.map((s) => [s?.action, s?.expected].join(' → ')) : [];
    const text = excerpt(node.heading, structure.body, item?.title, body, test?.preconditions, ...steps);
    add(node.id, item?.text_id || node.clauseNo, text, refs, {
      ...structure,
      item: item && { ...item, description: body },
    });
  }
  await relations(db, native ? { ...ctx, items: [] } : ctx, entries);
  const rows = Array.from(entries.values(), ({ id, code, text, content, links }) => ({
    id,
    code,
    text,
    hash: digest([content, links.sort()]),
  }));
  return { hash: digest(rows.map((r) => [r.id, r.hash])), rows, ...(native && { native: true }) };
}

// The document row holds only the title. A picture or a link counts as text, and
// the lines of a native file are not read here (see officeText.js).
export const emptyReviewContent = (content) =>
  !content.native && content.rows.every((row) => row.id === DOCUMENT || !row.text.trim());

// Internal history only. The caller must check current access before exposing
// previous excerpts or codes (especially for removed or reclassified nodes).
export function diffReviewContent(before, after) {
  const index = (snapshot) => {
    const rows = Array.isArray(snapshot) ? snapshot : (snapshot?.rows ?? []);
    return new Map(rows.map((row) => [row.id, row]));
  };
  const old = index(before);
  const next = index(after);
  const changes = [];
  // A saved Word file replaces the outline as a whole. Its former nodes were not removed one by one.
  const converted = Boolean(before?.native) !== Boolean(after?.native);
  const ids = converted ? [DOCUMENT] : new Set([...next.keys(), ...old.keys()]);
  for (const id of ids) {
    const a = old.get(id);
    const b = next.get(id);
    if (a?.hash === b?.hash) continue;
    changes.push({
      id,
      code: (b ?? a).code,
      before: a?.text ?? '',
      after: b?.text ?? '',
      kind: !a ? 'added' : !b ? 'removed' : 'changed',
    });
  }
  return changes;
}
