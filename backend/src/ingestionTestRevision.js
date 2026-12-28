import { createHash } from 'node:crypto';
import { bad, audit } from './chainCommon.js';
import { allowedTypes, userPermissions } from './permissions.js';
import { componentKeyOf } from './dataModel.js';
import { itemUpdater } from './itemUpdaters.js';
import { assertEditableMany } from './editLocks.js';
import { normalizeTestDefinition } from './testRuns.js';
import { containsRetainedRich } from './roundTripRich.js';
import { stripTables } from './richDiff.js';
import { parseRichText, plainTextOf, richPlainText } from './richText.js';
import { orderedLabel } from './orderedLists.js';
import { sequenceDiff } from './wordDiff.js';
import { notifyAppendixRevisionTx } from './documentAppendix.js';
import { syncImportedTadTx, tadAttributes } from './tadImport.js';
import { WORD_CAPTION, WORD_DASH } from './tadWord.js';
import { collectRichRefs, loadRichContext } from './richRefs.js';
import { TAD_RICH, showLinkTargets, tadHtml, tadRichFields, tadVisibleText } from './tadRich.js';
import { applyTadRevisionTx, readTadRevision, reviewTadLinks } from './ingestionTadRevision.js';

const changedTarget = () => bad('Karşılaştırma değişti. Önizlemeyi yenileyin.', 409, 'REVISION_TARGET_CHANGED');
const digest = (value) => createHash('sha256').update(value).digest('hex');

// Called only under the project and revision locks. The existing revision
// SQL proof covers the document, file and narrative, but excludes test items.
export async function reviewTests(tx, req, pid, proof, candidates, { file, proposal } = {}) {
  const perms = await userPermissions(tx, req);
  const types = allowedTypes(perms, 'read', 'testcase');
  const level = req.auth.clearanceLevel;
  const [source] = await tx.$queryRaw`
    SELECT encode(sha256(f.content),'hex') AS hash, f.ext, f."extractedText",
      d."sourceDocumentId", d."versionLabel", d."typeKey"
    FROM "ProjectDocument" f JOIN "Document" d ON d."projectId"=f."projectId"
    WHERE f.id=${proof.file} AND d.id=${proof.document} AND f."projectId"=${pid}
      AND f."clearanceLevel"<=${level} AND d."clearanceLevel"<=${level} FOR SHARE`;
  if (
    !source ||
    (file &&
      (source.ext !== file.ext || source.extractedText !== file.extractedText || source.hash !== digest(file.content)))
  )
    throw bad('Kaynak dosya değişti. Önizlemeyi yenileyin.', 409, 'INGESTION_SOURCE_CHANGED');
  const [scope] = await tx.$queryRaw`
    SELECT (count(*) FILTER (WHERE kind='testItem'))::int AS total,
      bool_or(kind <> 'testItem' AND ("sourceStart" IS NOT NULL OR "sourceEnd" IS NOT NULL
        OR "sourcePage" IS NOT NULL)) AS "otherAnchors"
    FROM "DocumentNode" WHERE "projectId"=${pid} AND "documentId"=${proof.document}`;
  const tests = await tx.$queryRaw`
    SELECT n.id AS "nodeId", n."clauseNo", n.version AS "nodeVersion", n."clearanceLevel" AS "nodeLevel",
      n."sourceStart", n."sourceEnd", n."sourcePage", n.attributes->>'tadSourceId' AS "tadSourceId",
      t.id,t.text_id,t.type,t.title,t.description,t.preconditions,t.steps,t.attributes,t.locked,t.version,t."clearanceLevel"
    FROM "DocumentNode" n JOIN "TestCase" t ON t.id=n."testCaseId" AND t."projectId"=n."projectId"
    WHERE n."projectId"=${pid} AND n."documentId"=${proof.document} AND n.kind='testItem'
      AND t."deletedAt" IS NULL AND t.type=ANY(${types}::text[])
      AND n."clearanceLevel"<=${level} AND t."clearanceLevel"<=${level}
    ORDER BY t.id FOR SHARE OF t`;
  if (tests.length !== scope.total)
    throw bad('Önceki belgenin tüm testlerini okuma yetkisi gerekir.', 403, 'PERMISSION_DENIED');
  // Bind the actual bytes, placement, test version and all reviewed fields.
  const tad = await readTadRevision(tx, pid, proof.document, candidates);
  if (tad?.byId) for (const t of tests) t.parentNodeId = tad.byId.get(t.nodeId)?.parentNodeId;
  const refs = collectRichRefs(tests.flatMap((t) => Array.from(tadRichFields(t), ({ html }) => html)));
  const context = await loadRichContext(tx, pid, refs, perms, { withFiles: false });
  const sameText = textMatcher(context);
  const review = compareTests(candidates, tests, tad, sameText);
  const links = tad ? await reviewTadLinks(tx, req, pid, proof.document, candidates, tests, review) : [];
  const target = [source, scope.otherAnchors, tests];
  if (tad) target.push(tad.digest, links);
  // The comparison reads the current titles of the linked items. If one of them
  // changes after the preview, the preview must be renewed.
  const labels = ['items', 'docs', 'nodes']
    .flatMap((k) => [...(context.refs?.[k]?.values() ?? [])])
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (labels.length) target.push(labels);
  const hash = digest(JSON.stringify(target));
  if (proposal && proposal.summary._targetDigest !== hash) throw changedTarget();
  if (!proposal) proof.tests = tests.map((t) => [t.nodeId, t.id, t.type, componentKeyOf('testcase', t.type)]);
  const clearanceLevel = tests.reduce((max, t) => Math.max(max, t.nodeLevel, t.clearanceLevel), 1);
  // Offsets refer to the document's source. Only replace it if every
  // placement with a reference can follow the new file.
  review.counts.partial = Boolean(
    scope.otherAnchors || review.counts.retained || candidates.some((c) => c.decision !== 'requirement'),
  );
  return { ...review, hash, clearanceLevel, tad };
}

// The Word reader returns plain text. Line breaks, cell separators and spacing
// around them are layout there, not evidence that the author changed a value.
const wordText = (value) =>
  String(value ?? '')
    .replace(/[\s|]+/gu, ' ')
    .trim();

const BULLETS = ['•', '–', '▪'];
const IMAGES = /<img\b[^>]*>/gi;

// The Word writer prints the address after every run of an outside link (richRender.docxRuns).
const withTargets = (runs) =>
  runs.flatMap((r) =>
    r.link?.kind === 'external' && r.text && r.text.trim() !== r.link.href ? [r, { text: ` ⟨${r.link.href}⟩` }] : [r],
  );

// In a table cell the reader puts the list label before the text, but not in a table inside that cell.
function exported(blocks, labels) {
  return blocks.map((b) => {
    if (b.kind === 'hr') return b;
    if (b.kind === 'table')
      return {
        ...b,
        table: {
          ...b.table,
          ...(b.table.caption ? { caption: withTargets(b.table.caption) } : {}),
          rows: b.table.rows.map((row) => ({
            ...row,
            cells: row.cells.map((c) => ({ ...c, blocks: exported(c.blocks, false) })),
          })),
        },
      };
    const runs = withTargets(b.runs);
    if (!labels || !b.list || !plainTextOf({ blocks: [b] }).trim()) return { ...b, runs };
    const label = b.list.ordered ? orderedLabel(b.list) : BULLETS[(Math.min(b.list.level, 9) - 1) % 3];
    return { ...b, runs: [{ text: label + ' ' }, ...runs] };
  });
}

// Mirrors the section reader in tadWord.js: tables, the line of a picture and the
// caption of a figure or table are not read back.
function sectionText(html, context) {
  const { blocks } = parseRichText(stripTables(html), { ...context, captionIndexOnly: true });
  const lines = [];
  for (const b of exported(blocks, false)) {
    if (b.kind === 'hr') continue;
    const own = plainTextOf({ blocks: [{ ...b, runs: b.runs.filter((r) => !r.imagePlaceholder) }] })
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (b.runs.some((r) => r.imagePlaceholder)) own.shift();
    lines.push(...own.filter((line) => !WORD_CAPTION.test(line) && !WORD_DASH.test(line)));
  }
  return lines.join('\n');
}

// A formatted value is unchanged while its visible text is: as the application
// shows it, or as Word export writes it with list labels, link titles and addresses.
// `section`: the value comes from the paragraphs of a Word section. Pictures and
// tables are not read there, so the text around them counts. A table in a cell is
// read back, so its removal is a change.
function textMatcher(context) {
  const forms = new Map();
  const read = (html) => [
    tadVisibleText(TAD_RICH + html),
    richPlainText(showLinkTargets(html).replace(IMAGES, ''), context),
  ];
  return (next, stored, section = false) => {
    if (next === stored) return true;
    const html = tadHtml(stored);
    if (html === null) return false;
    const key = (section ? 'section:' : 'cell:') + stored;
    if (!forms.has(key)) {
      const { blocks } = parseRichText(html.replace(IMAGES, ''), context);
      const list = [...read(html), plainTextOf({ blocks: exported(blocks, true) })];
      if (section) {
        if (/<table\b/i.test(html)) list.push(...read(stripTables(html)));
        list.push(sectionText(html, context));
      }
      forms.set(key, new Set(list.map(wordText)));
    }
    return forms.get(key).has(wordText(next));
  };
}

// Keep the stored formatting of every step whose text did not change, also
// when an inserted step moves the following rows. Steps with the same text keep
// their order, so a picture never moves to its twin.
function stepsFor(next, stored, sameText) {
  const same = (s, old) => sameText(s.action, old.action) && sameText(s.expected, old.expected);
  const names = next.map((s) => JSON.stringify([s.action, s.expected]));
  const first = new Map();
  names.forEach((name, k) => first.has(name) || first.set(name, k));
  // A stored step takes the name of the first returned step with its text, or keeps one of its own.
  const known = stored.map((old, i) => {
    for (const [name, k] of first) if (same(next[k], old)) return name;
    return 'stored:' + i;
  });
  const rows = next.map(() => null);
  const left = new Set(stored.keys());
  let moved = false;
  let i = 0;
  let k = 0;
  for (const [op] of sequenceDiff(known, names) ?? []) {
    if (op === 'del') i++;
    else if (op === 'ins') k++;
    else {
      rows[k] = stored[i];
      left.delete(i);
      moved ||= i !== k;
      i++;
      k++;
    }
  }
  if (next.length === stored.length && !moved && !left.size) return null;
  for (const [at, s] of next.entries()) {
    if (rows[at]) continue;
    const from = [...left].find((x) => same(s, stored[x]));
    if (from === undefined) continue;
    left.delete(from);
    rows[at] = stored[from];
    moved = true;
  }
  // Only while the steps pair up one to one is a changed row the edited form of the
  // step in its place, and keeps the formatting of the field that did not change.
  const paired = next.length === stored.length && !moved;
  return next.map((s, i) => {
    if (rows[i]) return rows[i];
    const old = paired ? stored[i] : null;
    if (!old) return s;
    return {
      ...s,
      action: sameText(s.action, old.action) ? old.action : s.action,
      expected: sameText(s.expected, old.expected) ? old.expected : s.expected,
    };
  });
}

// Pictures, tables, lists and links cannot be rebuilt from the returned text.
function losesRich(test, patch) {
  const next = { ...test, ...patch, attributes: { ...test.attributes, ...patch.attributes } };
  const kept = Array.from(tadRichFields(next), ({ html }) => html);
  for (const { html } of tadRichFields(test)) {
    const at = kept.indexOf(html);
    if (at >= 0) kept.splice(at, 1);
    else if (containsRetainedRich(html)) return true;
  }
  return false;
}

function fieldsFor(c, test, previousText, sameText) {
  const patch = {};
  const section = Boolean(c.tad && !c.tad.sourceOnly && !c.tad.fieldCells);
  if (c.tad) {
    // A revision may update known TAD fields but must not change the project schema.
    for (const [k, v] of Object.entries(tadAttributes(c.tad).attributes)) {
      if (!sameText(v, test.attributes?.[k], section)) (patch.attributes ??= {})[k] = v;
    }
  }
  if (c.title && c.title !== test.title) patch.title = c.title;
  if (c.preconditions && !sameText(c.preconditions, test.preconditions, section)) patch.preconditions = c.preconditions;
  if (c.text && c.text !== previousText)
    patch.description = c.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const steps = c.steps.length ? stepsFor(c.steps, test.steps, sameText) : null;
  if (steps) patch.steps = steps;
  return patch;
}

function problem(c, test, patch) {
  if (c.issue) return c.issue;
  if (test.locked) return 'APPROVAL_LOCKED';
  if (patch.description && containsRetainedRich(test.description)) return 'DOCX_RICH_REVISION_REVIEW';
  if (patch.title?.length > 500 || (patch.description && c.text.length > 20000)) return 'INVALID_FIELD';
  if (patch.steps && patch.steps.length < test.steps.length) return 'TEST_STEP_LOSS';
  if (losesRich(test, patch)) return 'DOCX_RICH_REVISION_REVIEW';
  try {
    normalizeTestDefinition(patch);
  } catch {
    return 'INVALID_TEST_DEFINITION';
  }
}

function compareTests(candidates, tests, tad, sameText) {
  const index = new Map();
  for (const t of tests) {
    for (const key of new Set([t.text_id, t.clauseNo, t.tadSourceId].filter(Boolean)))
      index.set(key, index.has(key) ? null : t);
  }
  const seen = new Set();
  const duplicates = new Set();
  for (const c of candidates) {
    if (c.tad) Object.assign(c, tadAttributes(c.tad));
    const t = index.get(c.textId);
    if (t && seen.has(t.id)) duplicates.add(t.id);
    if (t) seen.add(t.id);
  }
  const matches = new Map();
  const counts = {
    new: 0,
    changed: 0,
    unchanged: 0,
    blocked: 0,
    removed: 0,
    moved: 0,
    renumbered: 0,
    split: 0,
    merged: 0,
    removedItems: [],
    retained: tests.length - seen.size,
  };
  for (const c of candidates) {
    const t = index.get(c.textId);
    if (!t || duplicates.has(t.id)) {
      c.diff = {
        status: 'blocked',
        code:
          c.issue === 'TAD_NO_PROCEDURE'
            ? c.issue
            : !c.textId
              ? 'TAD_NO_ID'
              : t === undefined
                ? 'TEST_NOT_MATCHED'
                : 'REVISION_AMBIGUOUS',
      };
    } else {
      const previousText = richPlainText(t.description);
      const visible = {
        preconditions: tadVisibleText(t.preconditions),
        steps: t.steps.map((s) => ({ ...s, action: tadVisibleText(s.action), expected: tadVisibleText(s.expected) })),
      };
      const patch = fieldsFor(c, t, previousText, sameText);
      const issue = problem(c, t, patch);
      const placement = !issue && c.tad && tad?.compare?.(c, t);
      const code = issue || placement?.issue;
      const changedFields = Object.keys(patch);
      if (placement?.move) {
        changedFields.push('category');
        counts.moved++;
      }
      if (placement?.additions && Object.keys(placement.additions).length) changedFields.push('sections');
      c.diff = {
        status: code ? 'blocked' : changedFields.length ? 'changed' : 'unchanged',
        ...(code ? { code } : {}),
        match: t.text_id === c.textId ? 'textId' : t.tadSourceId === c.textId ? 'sourceId' : 'clauseNo',
        testCaseId: t.id,
        nodeId: t.nodeId,
        textId: t.text_id,
        locked: t.locked,
        changedFields,
        ...(changedFields.includes('sections') ? { tadSections: placement.additions } : {}),
        previousTitle: t.title,
        previousText,
        previousPreconditions: visible.preconditions,
        previousSteps: visible.steps,
        ...(c.tad
          ? {
              previousTadAttributes: Object.fromEntries(
                Object.keys(c.attributes).map((k) => [k, tadVisibleText(t.attributes?.[k]) ?? '']),
              ),
            }
          : {}),
      };
      // Show the actual result of a sparse row. Omitting a field never clears it.
      c.title ||= t.title;
      c.text ||= previousText;
      c.preconditions ||= visible.preconditions;
      if (!c.steps.length && !c.tad) c.steps = visible.steps;
      if (!code) matches.set(c.id, { test: t, patch, placement });
    }
    counts[c.diff.status]++;
    if (c.diff.status === 'blocked') c.decision = 'reject';
    else if (c.decision === undefined) c.decision = 'requirement';
  }
  return { counts, matches };
}

export async function applyTestRevision(tx, req, pid, doc, file, proposal, body, ctx, type) {
  const proof = ctx.revisionProof;
  const candidates = proposal.candidates.map((c) => ({ ...c }));
  const { matches, counts, tad } = await reviewTests(tx, req, pid, proof, candidates, { proposal });
  const floor = Math.max(file.clearanceLevel, ...proof.refs.filter(([k]) => k === 'file').map((r) => r[5]));
  const selected = candidates.filter((c) => c.decision === 'requirement');
  if (!selected.some((c) => c.diff.status === 'changed'))
    throw bad('Uygulanabilir test seçin.', 409, 'NO_TEST_CHANGES');
  const skipped = candidates.length - selected.length;
  const complete = !counts.partial;
  const revision = {
    new: 0,
    changed: 0,
    unchanged: 0,
    removed: 0,
    moved: 0,
    renumbered: 0,
    split: 0,
    merged: 0,
    conflicts: [],
    skipped,
    retained: counts.retained,
    partial: !complete,
  };
  const writable = new Set(allowedTypes(await userPermissions(tx, req), 'write', 'testcase'));
  const posts = [];
  const updates = [];
  for (const c of selected) {
    if (c.diff.status === 'unchanged') {
      revision.unchanged++;
      if (!complete) continue;
    }
    const change = matches.get(c.id);
    if (!change) throw changedTarget();
    if (!writable.has(change.test.type)) throw bad('Hedef teste yazma yetkisi gerekir.', 403, 'PERMISSION_DENIED');
    if (Math.min(doc.clearanceLevel, change.test.nodeLevel, change.test.clearanceLevel) < floor)
      throw bad('Hedef testin gizlilik derecesi kaynak dosyanın altında.', 409, 'DOCX_DESTINATION_CLEARANCE');
    updates.push({ ...change, candidate: c });
  }
  await assertEditableMany(
    tx,
    'documentNode',
    updates.map(({ test }) => test.nodeId),
    ctx.actor,
  );
  await applyTadRevisionTx(tx, req, doc, type, tad, updates, ctx.actor, floor);
  const update = itemUpdater('testcase');
  for (const { test, patch, candidate, placement } of updates) {
    if (candidate.diff.status === 'unchanged') continue;
    const result = await update(
      req,
      pid,
      test.id,
      {
        ...patch,
        expectedVersion: test.version,
        changeNote: ctx.reason ?? 'Test belgesi revizyonu',
      },
      { tx, proposalLabel: 'Test belgesi revizyonu', autoLink: false },
    );
    // Only sync additions included in the server's revalidated comparison.
    const links = candidate.diff.changedFields.includes('links')
      ? await syncImportedTadTx(tx, req, pid, test.id, candidate, candidate.attributes, test.attributes)
      : null;
    if (placement?.move) revision.moved++;
    if (result.changed) posts.push(result.post);
    if (result.changed || placement || links?.added.length) revision.changed++;
    else revision.unchanged++;
  }
  if (revision.changed) {
    if (complete) {
      for (const { test, candidate } of updates) {
        await tx.documentNode.update({
          where: { id: test.nodeId },
          data: { sourceStart: candidate.start, sourceEnd: candidate.end, sourcePage: null },
        });
      }
    }
    const revised = await tx.document.update({
      where: { id: doc.id },
      data: complete
        ? {
            sourceDocumentId: file.id,
            ...(typeof body.versionLabel === 'string' ? { versionLabel: body.versionLabel.slice(0, 40) } : {}),
          }
        : { updatedAt: new Date() },
    });
    if (complete) await notifyAppendixRevisionTx(tx, pid, ctx.actor, doc, revised);
  }
  await audit(tx, pid, {
    action: 'DOCUMENT_REVISION',
    entityType: 'spec-document',
    entityId: doc.id,
    actor: ctx.actor,
    message: 'Test belgesi revizyonu uygulandı.',
  });
  return { documentId: doc.id, code: doc.code, revision, posts };
}
