import { createHash } from 'node:crypto';
import { bad, audit } from './chainCommon.js';
import { allowedTypes, userPermissions } from './permissions.js';
import { componentKeyOf } from './dataModel.js';
import { itemUpdater } from './itemUpdaters.js';
import { assertEditableMany } from './editLocks.js';
import { normalizeTestDefinition } from './testRuns.js';
import { containsRetainedRich } from './roundTripRich.js';
import { richPlainText } from './richText.js';
import { notifyAppendixRevisionTx } from './documentAppendix.js';

const changedTarget = () => bad('Karşılaştırma değişti. Önizlemeyi yenileyin.', 409, 'REVISION_TARGET_CHANGED');
const digest = (value) => createHash('sha256').update(value).digest('hex');

// Called only under the project and revision locks. The existing revision
// SQL proof covers the document, file and narrative, but excludes test items.
export async function reviewTests(tx, req, pid, proof, candidates, { file, proposal } = {}) {
  const types = allowedTypes(await userPermissions(tx, req), 'read', 'testcase');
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
      n."sourceStart", n."sourceEnd", n."sourcePage",
      t.id,t.text_id,t.type,t.title,t.description,t.preconditions,t.steps,t.locked,t.version,t."clearanceLevel"
    FROM "DocumentNode" n JOIN "TestCase" t ON t.id=n."testCaseId" AND t."projectId"=n."projectId"
    WHERE n."projectId"=${pid} AND n."documentId"=${proof.document} AND n.kind='testItem'
      AND t."deletedAt" IS NULL AND t.type=ANY(${types}::text[])
      AND n."clearanceLevel"<=${level} AND t."clearanceLevel"<=${level}
    ORDER BY t.id FOR SHARE OF t`;
  if (tests.length !== scope.total)
    throw bad('Önceki belgenin tüm testlerini okuma yetkisi gerekir.', 403, 'PERMISSION_DENIED');
  // Bind the actual bytes, placement, test version and all reviewed fields.
  const hash = digest(JSON.stringify([source, scope.otherAnchors, tests]));
  if (proposal && proposal.summary._targetDigest !== hash) throw changedTarget();
  if (!proposal) proof.tests = tests.map((t) => [t.nodeId, t.id, t.type, componentKeyOf('testcase', t.type)]);
  const clearanceLevel = tests.reduce((max, t) => Math.max(max, t.nodeLevel, t.clearanceLevel), 1);
  const review = compareTests(candidates, tests);
  // Offsets refer to the document's source. Only replace it if every
  // placement with a reference can follow the new file.
  review.counts.partial = Boolean(
    scope.otherAnchors || review.counts.retained || candidates.some((c) => c.decision !== 'requirement'),
  );
  return { ...review, hash, clearanceLevel };
}

function fieldsFor(c, test, previousText) {
  const patch = {};
  if (c.title && c.title !== test.title) patch.title = c.title;
  if (c.preconditions && c.preconditions !== test.preconditions) patch.preconditions = c.preconditions;
  if (c.text && c.text !== previousText)
    patch.description = c.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  if (
    c.steps.length &&
    (c.steps.length !== test.steps.length ||
      c.steps.some((s, i) => s.action !== test.steps[i].action || s.expected !== test.steps[i].expected))
  )
    patch.steps = c.steps;
  return patch;
}

function problem(c, test, patch) {
  if (c.issue) return c.issue;
  if (test.locked) return 'APPROVAL_LOCKED';
  if (patch.description && containsRetainedRich(test.description)) return 'DOCX_RICH_REVISION_REVIEW';
  if (patch.title?.length > 500 || (patch.description && c.text.length > 20000)) return 'INVALID_FIELD';
  if (patch.steps && patch.steps.length < test.steps.length) return 'TEST_STEP_LOSS';
  try {
    normalizeTestDefinition(patch);
  } catch {
    return 'INVALID_TEST_DEFINITION';
  }
}

function compareTests(candidates, tests) {
  const index = new Map();
  for (const t of tests) {
    for (const key of new Set([t.text_id, t.clauseNo].filter(Boolean))) index.set(key, index.has(key) ? null : t);
  }
  const seen = new Set();
  const duplicates = new Set();
  for (const c of candidates) {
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
      c.diff = { status: 'blocked', code: t === undefined ? 'TEST_NOT_MATCHED' : 'REVISION_AMBIGUOUS' };
    } else {
      const previousText = richPlainText(t.description);
      const patch = fieldsFor(c, t, previousText);
      const code = problem(c, t, patch);
      const changedFields = Object.keys(patch);
      c.diff = {
        status: code ? 'blocked' : changedFields.length ? 'changed' : 'unchanged',
        ...(code ? { code } : {}),
        match: t.text_id === c.textId ? 'textId' : 'clauseNo',
        testCaseId: t.id,
        nodeId: t.nodeId,
        textId: t.text_id,
        locked: t.locked,
        changedFields,
        previousTitle: t.title,
        previousText,
        previousPreconditions: t.preconditions,
        previousSteps: t.steps,
      };
      // Show the actual result of a sparse row. Omitting a field never clears it.
      c.title ||= t.title;
      c.text ||= previousText;
      c.preconditions ||= t.preconditions;
      if (!c.steps.length) c.steps = t.steps;
      if (!code) matches.set(c.id, { test: t, patch });
    }
    counts[c.diff.status]++;
    if (c.diff.status === 'blocked') c.decision = 'reject';
    else if (c.decision === undefined) c.decision = 'requirement';
  }
  return { counts, matches };
}

export async function applyTestRevision(tx, req, pid, doc, file, proposal, body, ctx) {
  const proof = ctx.revisionProof;
  const candidates = proposal.candidates.map((c) => ({ ...c }));
  const { matches, counts } = await reviewTests(tx, req, pid, proof, candidates, { proposal });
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
  const update = itemUpdater('testcase');
  for (const { test, patch, candidate } of updates) {
    if (candidate.diff.status === 'unchanged') continue;
    const result = await update(
      req,
      pid,
      test.id,
      {
        ...patch,
        expectedVersion: test.version,
        changeNote: 'Test belgesi revizyonu',
      },
      { tx, proposalLabel: 'Test belgesi revizyonu' },
    );
    if (result.changed) {
      revision.changed++;
      posts.push(result.post);
    } else revision.unchanged++;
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
