// PUT /projects/:pid/links/verifies. A matrix cell is link-only. An open
// TAD supplies the test patch as well, so the normal item updater owns both.
import { actorOf, bad } from './chainCommon.js';
import { recordHash } from './reviews.js';
import { clearanceWhere } from './access.js';
import { VERIFICATION_LINK_TYPE as TYPE } from './dataModel.js';
import { isProjectLead, userPermissions } from './permissions.js';
import { flatten } from './attributes.js';
import { withAssigneeIds } from './assignees.js';
import { itemUpdater } from './itemUpdaters.js';
import { requireReason } from './reason.js';
import { linkEndpointIssue, linkRemovalScope, requireLinkOps } from './linkOps.js';
import { assertTadReplay, hasTadLinkInput, tadSelection, withTadWriteScope } from './tadLinks.js';

const REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const validId = (v) => typeof v === 'string' && /^[^\s\p{Cc}]{1,100}$/u.test(v);
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const only = (value, keys) => object(value) && Object.keys(value).every((k) => keys.includes(k));
const invalid = () => bad('Doğrulama bağlantısı isteği geçersiz.', 400, 'INVALID_FIELD');
const stale = () => bad('Bağlantı veya test değişti. Listeyi yenileyin.', 409, 'TAD_LINKS_STALE');
const missing = () => bad('Bağlantı veya uçlarından biri bulunamadı.', 404, 'NOT_FOUND');

function parse(req) {
  if (!only(req.body, ['requestId', 'testCaseId', 'changes', 'test'])) throw invalid();
  const { requestId, testCaseId, changes, test } = req.body;
  if (!validId(requestId) || !validId(testCaseId) || !only(changes, ['add', 'remove', 'reason'])) throw invalid();
  if (test !== undefined) {
    if (!object(test) || 'tadLinks' in test || !Number.isSafeInteger(test.expectedVersion) || test.expectedVersion < 1)
      throw invalid();
    const delta = tadSelection(req, changes, true);
    if (!delta.add.length && !delta.remove.length && !hasTadLinkInput(test)) throw invalid();
    return { testCaseId, test, delta };
  }
  // Link-only authority cannot be used to write any test fields. Bind an
  // unlink to both endpoints AND the link the matrix actually displayed.
  const { add = [], remove = [], reason } = changes;
  if (!Array.isArray(add) || !Array.isArray(remove) || add.length + remove.length !== 1) throw invalid();
  const cell = add[0] ?? remove[0];
  if (!only(cell, remove.length ? ['requirementId', 'linkId'] : ['requirementId']) || !validId(cell.requirementId))
    throw invalid();
  if (remove.length && !validId(cell.linkId)) throw invalid();
  return { testCaseId, cell, reason: remove.length ? requireReason({ body: { reason } }) : null };
}

async function writeCell(tx, req, pid, intent, previous) {
  const { testCaseId, cell, reason } = intent;
  const ops = requireLinkOps();
  const actor = actorOf(req);
  const pair = { fromId: cell.requirementId, toId: testCaseId, type: TYPE };
  const scope = { projectId: pid, ...clearanceWhere() };
  const fields = { id: true, type: true, locked: true, text_id: true, clearanceLevel: true };
  const from = await tx.requirement.findFirst({
    where: { ...scope, id: pair.fromId, deletedAt: null },
    select: fields,
  });
  const to = await tx.testCase.findFirst({ where: { ...scope, id: pair.toId, deletedAt: null }, select: fields });
  if (!from || !to) throw missing();
  const fromR = { kind: 'requirement', node: from };
  const toR = { kind: 'test', node: to };
  const removing = Boolean(cell.linkId);
  const issue = linkEndpointIssue(TYPE, fromR, toR, await userPermissions(tx, req), isProjectLead(req), { removing });
  if (issue) throw bad(issue.error, issue.status, issue.code);
  const link = await tx.traceabilityLink.findFirst({ where: { ...scope, ...pair } });
  if (previous) {
    if ((link?.id ?? null) !== previous.linkId) throw stale();
    return { linkId: previous.linkId };
  }
  let linkId = link?.id ?? null;
  if (removing) {
    if (!link || link.id !== cell.linkId) throw stale();
    const removable = await tx.traceabilityLink.findFirst({
      where: { ...scope, ...pair, id: link.id, ...linkRemovalScope() },
    });
    if (!removable) throw missing();
    await ops.removeTx(tx, pid, removable, { fromR, toR }, actor, reason, req);
    linkId = null;
  } else if (!link) {
    // createTx enforces the document map and writes the native LINK audit.
    linkId = (await ops.createTx(tx, pid, pair, { fromR, toR }, actor)).id;
  }
  if (removing || !link) await ops.cascadeTx(tx, pid, actor);
  return {
    linkId,
    snapshot: { linkId },
    endpointIds: [from.id, to.id],
    level: Math.max(from.clearanceLevel, to.clearanceLevel, link?.clearanceLevel ?? 1),
  };
}

async function writeTest(tx, req, pid, intent, previous) {
  const { testCaseId, test, delta } = intent;
  const scope = { projectId: pid, ...clearanceWhere(), type: TYPE, toId: testCaseId };
  const removed =
    !previous && delta.remove.length
      ? await tx.traceabilityLink.findMany({
          where: { ...scope, id: { in: delta.remove.map((r) => r.linkId) } },
          select: { fromId: true, clearanceLevel: true },
        })
      : [];
  // Notes alone may resolve to zero codes. They still require a readable
  // saved TAD placement on this endpoint, just like an explicit selection.
  if (previous || (!delta.add.length && !delta.remove.length))
    await assertTadReplay(tx, req, pid, testCaseId, previous?.requirements ?? []);
  // On replay the normal edit gates (including approval, edit lock and
  // document grant) still apply. Never replay content, release a new lock or
  // return a cached test DTO. An intervening version is a conflict.
  const patch = previous ? { expectedVersion: previous.version, tadLinks: {} } : { ...test, tadLinks: delta };
  const saved = await itemUpdater('testcase')(req, pid, testCaseId, patch, { tx, tadEdit: true });
  if (previous) return { saved };
  const ids = [...new Set([...delta.add.map((r) => r.requirementId), ...removed.map((r) => r.fromId)])];
  const links = await tx.traceabilityLink.findMany({
    where: { ...scope, fromId: { in: ids } },
    select: { fromId: true, id: true, clearanceLevel: true },
  });
  const linked = new Map(links.map((l) => [l.fromId, l.id]));
  return {
    saved,
    snapshot: { version: saved.row.version, requirements: ids.map((id) => ({ id, linkId: linked.get(id) ?? null })) },
    endpointIds: [testCaseId, ...ids],
    level: Math.max(saved.row.clearanceLevel, ...[...links, ...removed].map((l) => l.clearanceLevel)),
  };
}

export async function saveVerification(req) {
  const pid = req.params.pid;
  const actorId = actorOf(req);
  const intent = parse(req);
  // Private link receipts share the existing project/actor/clearance boundary.
  // A non-UUID namespace cannot be consumed by bulk undo. No test text,
  // removal token, user-supplied request key or reason is stored here.
  const id = 'verifies:' + recordHash([pid, actorId, req.body.requestId]);
  const digest = recordHash(req.body);
  const result = await requireLinkOps().projectTx(pid, (tx) =>
    withTadWriteScope(tx, req, pid, async (fresh) => {
      const receipt = await tx.linkBulkBatch.findFirst({ where: { id, projectId: pid, actorId } });
      if (receipt && (receipt.payload.digest !== digest || receipt.expiresAt.getTime() <= Date.now())) throw stale();
      const write = intent.test ? writeTest : writeCell;
      const out = await write(tx, fresh, pid, intent, receipt?.payload.snapshot);
      if (!receipt) {
        await tx.linkBulkBatch.create({
          data: {
            id,
            projectId: pid,
            actorId,
            endpointIds: out.endpointIds,
            clearanceLevel: out.level,
            payload: { digest, snapshot: out.snapshot },
            expiresAt: new Date(Date.now() + REPLAY_WINDOW_MS),
          },
        });
      }
      return { saved: out.saved, linkId: out.linkId, replayed: Boolean(receipt) };
    }),
  );
  const { saved, linkId, replayed } = result;
  if (!saved) return { ok: true, replayed, linkId };
  await saved.post();
  return { ok: true, replayed, test: withAssigneeIds(flatten(saved.row), saved.assigneeIds) };
}
