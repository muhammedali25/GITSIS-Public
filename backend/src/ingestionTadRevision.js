import { audit, bad } from './chainCommon.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { assertEditableMany } from './editLocks.js';
import { assertParent, DOC_NODE_MAX, siblings } from './specDocuments.js';
import { keyAfter, compareKeys, isValidSortKey } from './sortKey.js';
import { createTadCategoryTx } from './tadCategories.js';
import { tadCategoryPairs } from './tadCategoryPairs.js';
import { addTadTextsTx, tadGroup, tadOutline, tadPosition, tadPrepParents } from './tadImport.js';
import { readWordCover } from './wordCover.js';
import { purposeCatalog } from './purposeCatalog.js';
import { currentModel, VERIFICATION_LINK_TYPE } from './dataModel.js';
import { listTadRequirements, tadImportCodes } from './tadLinks.js';

const changed = () => bad('Belge başlıkları değişti. Önizlemeyi yenileyin.', 409, 'REVISION_TARGET_CHANGED');
const category = (node) => node.attributes?.tadCategory;

// A Word export can differ only in its GİTSİS Links row. Reuse the native
// picker scope once per creatable test type. Retired types can only be
// reviewed through the existing test, just as they are on write.
// Only the private digest receives the pending requirement IDs and versions.
export async function reviewTadLinks(tx, req, pid, documentId, candidates, tests, review) {
  const pending = new Map();
  const allowed = new Map();
  const byId = new Map(tests.map((t) => [t.id, t]));
  for (const c of candidates) {
    const test = byId.get(c.diff.testCaseId);
    if (!test || !c.tad || c.tad.sourceOnly) continue;
    const codes = tadImportCodes(c.attributes, { previousAttributes: test.attributes, linkCodes: c.tad.links });
    if (!codes.length) continue;
    let byCode = allowed.get(test.type);
    if (!byCode) {
      const byType = currentModel().isCreatableType('test', test.type);
      const query = byType ? { documentId, testType: test.type } : { documentId, testCaseId: test.id };
      const scoped = Object.create(req, { query: { value: query } });
      const { requirements } = await listTadRequirements(tx, scoped, pid);
      byCode = new Map(requirements.filter((r) => r.canAdd).map((r) => [r.text_id, [r.id, r.version]]));
      if (byType) allowed.set(test.type, byCode);
    }
    const versions = new Map(codes.map((code) => byCode.get(code)).filter(Boolean));
    if (versions.size) pending.set(test.id, { c, versions });
  }
  if (!pending.size) return [];
  const existing = await tx.traceabilityLink.findMany({
    where: {
      projectId: pid,
      type: VERIFICATION_LINK_TYPE,
      fromId: { in: [...new Set([...pending.values()].flatMap(({ versions }) => [...versions.keys()]))] },
      toId: { in: [...pending.keys()] },
      clearanceLevel: { lte: req.auth.clearanceLevel },
    },
    select: { fromId: true, toId: true },
  });
  for (const link of existing) pending.get(link.toId).versions.delete(link.fromId);
  const changes = [];
  for (const [testId, { c, versions }] of pending) {
    if (!versions.size) continue;
    changes.push([testId, [...versions]]);
    if (c.diff.status === 'blocked') continue;
    c.diff.changedFields.push('links');
    if (c.diff.status === 'unchanged') {
      c.diff.status = 'changed';
      review.counts.changed++;
      review.counts.unchanged--;
    }
  }
  return changes;
}

// Called after captureRevisionScope has proved access to the entire outline.
// Keep the actual heading IDs and versions in the private comparison digest.
export async function readTadRevision(tx, pid, documentId, candidates) {
  if (!candidates.some((c) => c.tad)) return null;
  const cover = await readWordCover(tx, documentId);
  // Match tadLinks.target even on old covers without a generated outline.
  // They support link-only revisions but have no safe heading destinations.
  if ((cover.purposeKey || cover.format) !== 'tdk21') return null;
  const outline = tadOutline(candidates);
  const ids = cover.purposeNodes;
  if (!outline || cover.purposeKey !== 'tdk21' || !ids?.durumlar || !ids.ortak)
    return { digest: [cover.purposeKey, cover.format] };
  const nodes = await tx.documentNode.findMany({
    where: { projectId: pid, documentId },
    select: {
      id: true,
      parentNodeId: true,
      sortKey: true,
      kind: true,
      heading: true,
      attributes: true,
      version: true,
      clearanceLevel: true,
    },
    orderBy: { id: 'asc' },
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const occupied = new Set(nodes.filter((n) => n.kind !== 'heading').map((n) => n.parentNodeId));
  const headings = nodes.filter((n) => n.kind === 'heading').sort((a, b) => compareKeys(a.sortKey, b.sortKey));
  const groups = headings.filter((n) => n.parentNodeId === ids.tanimlar && category(n)?.role === 'cases');
  const pairs = tadCategoryPairs(headings);
  const validPairs =
    pairs &&
    pairs.size === groups.length &&
    [...pairs.values()].every(({ prep }) => prep.parentNodeId === ids.hazirlik);
  const allocated = new Set([
    ...groups.map((n) => category(n).number),
    ...candidates.map((c) => c.tad?.category?.number),
  ]);
  let nextNumber = 100;
  const multi = new Set(candidates.map(tadPosition)).size > 1;
  const plans = new Map();
  const common = {};
  const generated = new Set(nodes.map((n) => n.attributes?.commonSection?.key).filter(Boolean));
  for (const [key, text] of Object.entries(outline.common)) {
    const node = byId.get(ids[key]);
    if (node?.kind === 'heading' && node.parentNodeId === ids.kapsam && !occupied.has(node.id) && !generated.has(key))
      common[key] = text;
  }

  function groupPlan(c) {
    if (!validPairs) return { issue: 'TAD_CATEGORY' };
    const pos = tadPosition(c);
    if (plans.has(pos)) return plans.get(pos);
    const input = tadGroup(c, cover.language);
    const explicit = input.number || multi;
    // A legacy, single-group file has no placement intent. In particular
    // never collapse several existing categories into its first heading.
    const parent = input.number ? pairs.get(input.number)?.cases : multi ? groups[pos - 1] : null;
    const create = Boolean(explicit && !parent);
    if (parent && input.code && category(parent).code !== input.code) return { issue: 'TAD_CATEGORY' };
    if (create && !input.number) {
      while (allocated.has(nextNumber)) nextNumber += 100;
      input.number = nextNumber;
      nextNumber += 100;
    }
    // On a legacy outline only the first new pair inherits the existing
    // preparation blocks. Later pairs have their own, initially empty slots.
    const reuseOriginal = !groups.length ? !plans.size : !explicit && groups.length === 1;
    const matched = parent || (reuseOriginal && groups[0]);
    const prep = matched ? pairs.get(category(matched).number).prep : reuseOriginal ? byId.get(ids.ortak) : null;
    const first = prep?.id === ids.ortak;
    const childIds = first
      ? [ids.donanim, ids.yazilim, ids.diger]
      : headings.filter((n) => n.parentNodeId === prep?.id).map((n) => n.id);
    const parents = tadPrepParents({ prepId: prep?.id, childIds });
    const texts = {};
    for (const [key, text] of Object.entries(outline.preparations[pos] ?? {})) {
      const node = byId.get(parents[key]);
      const mapped =
        prep?.parentNodeId === ids.hazirlik &&
        (key === 'ortak' || (childIds.length === 3 && node?.parentNodeId === prep?.id));
      if ((create && !reuseOriginal) || (mapped && node?.kind === 'heading' && !occupied.has(node.id)))
        texts[key] = text;
    }
    const plan = { input, create, parent, parents, texts };
    plans.set(pos, plan);
    return plan;
  }

  // Offer each shared paragraph once, on a selectable case. Rejecting that
  // case also rejects the proposed paragraph, even when other tests change.
  let offeredCommon = false;
  function compare(c, test) {
    const group = groupPlan(c);
    if (group.issue) return group;
    const move = group.create || (group.parent && group.parent.id !== test.parentNodeId);
    const additions = {
      ...(!offeredCommon && common),
      ...(!group.offered && group.texts),
    };
    group.offered = offeredCommon = true;
    if (!move && !Object.keys(additions).length) return null;
    return { group, move: Boolean(move), additions };
  }
  return { digest: [ids, cover.language, cover.tadNumbering, nodes], nodes, ids, byId, compare, first: !groups.length };
}

export async function applyTadRevisionTx(tx, req, doc, type, state, updates, actor, floor) {
  const changes = updates.filter((u) => u.placement);
  if (!changes.length) return;
  const { nodes, ids, byId } = state;
  const pid = doc.projectId;
  const locked = new Set();
  const firstPair = state.first && changes.find((u) => u.placement.group.create)?.placement.group;
  for (const { placement, test } of changes) {
    const { group, move, additions } = placement;
    if (move) {
      locked.add(test.nodeId);
      if (test.parentNodeId) locked.add(test.parentNodeId);
      if (group.parent) locked.add(group.parent.id);
      if (group.create) {
        for (const key of ['durumlar', 'ortak', 'tanimlar', 'hazirlik']) locked.add(ids[key]);
      }
    }
    for (const key of Object.keys(additions)) {
      // The reviewer may have skipped the first proposed category. Lock
      // the original preparation headings for the first accepted one.
      const id = group === firstPair || !Object.hasOwn(group.parents, key) ? ids[key] : group.parents[key];
      if (id) locked.add(id);
    }
  }
  const affected = [...locked];
  for (const id of affected) {
    const n = byId.get(id);
    if (!n) throw changed();
    if (n.clearanceLevel < floor || n.clearanceLevel > doc.clearanceLevel)
      throw bad('Başlığın gizlilik derecesini kontrol edin.', 409, 'DOCX_DESTINATION_CLEARANCE');
  }
  await assertEditableMany(tx, 'documentNode', affected, actor);
  if (
    (await changeRequestBlockedIds(tx, pid, 'document', [doc.id])).size ||
    (await changeRequestBlockedIds(tx, pid, 'documentNode', affected)).size
  )
    throw bad('Başlık değişikliği için değişiklik talebi gerekiyor.', 409, 'CHANGE_REQUEST_REQUIRED');
  let total = nodes.length;
  const last = new Map();
  for (const { placement, test } of changes) {
    const { group, additions, move } = placement;
    if (group.create && !group.pair) {
      // Converting an old outline reuses two real headings. Keep any
      // custom names, including an independently edited preparation title.
      if (state.first) {
        for (const [key, field] of [
          ['durumlar', 'title'],
          ['ortak', 'prepTitle'],
        ]) {
          const heading = byId.get(ids[key])?.heading;
          const seed = purposeCatalog.tdk21.sections.find((s) => s.key === key);
          if (heading && heading !== seed.tr && heading !== seed.en) group.input[field] = heading;
        }
        state.first = false;
      }
      const pair = await createTadCategoryTx(tx, req, doc, group.input);
      group.pair = pair;
      group.parents = tadPrepParents(pair);
      total += pair.nodeIds.length;
      if (pair.nodeIds.length) {
        const inserted = await tx.documentNode.findMany({
          where: { projectId: pid, documentId: doc.id, id: { in: pair.nodeIds } },
          select: { id: true, parentNodeId: true, kind: true, sortKey: true },
        });
        nodes.push(...inserted);
      }
    }
    if (move) {
      const parentNodeId = group.pair?.id ?? group.parent.id;
      if (parentNodeId !== test.parentNodeId) {
        await assertParent(tx, doc, parentNodeId, 'testItem', test.nodeId);
        if (!last.has(parentNodeId)) last.set(parentNodeId, (await siblings(tx, doc.id, parentNodeId)).at(-1)?.sortKey);
        const sortKey = keyAfter(last.get(parentNodeId));
        if (!isValidSortKey(sortKey)) throw changed();
        last.set(parentNodeId, sortKey);
        await tx.documentNode.update({
          where: { id: test.nodeId },
          data: { parentNodeId, sortKey, version: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'NODE_MOVE',
          entityType: 'document-node',
          entityId: test.nodeId,
          actor,
          field: 'parentNodeId',
          oldValue: test.parentNodeId,
          newValue: parentNodeId,
          clearanceLevel: Math.max(test.nodeLevel, doc.clearanceLevel),
          message: 'Test, revizyondaki kategoriye taşındı.',
        });
      }
    }
    const parents = { ...ids, ...group.parents };
    for (const k of Object.keys(additions)) {
      const heading = await assertParent(tx, doc, parents[k], 'text');
      const expected = Object.hasOwn(group.parents, k)
        ? k === 'ortak'
          ? ids.hazirlik
          : group.parents.ortak
        : ids.kapsam;
      if (heading?.kind !== 'heading' || heading.parentNodeId !== expected) throw changed();
    }
    const added = await addTadTextsTx(tx, doc, type, actor, parents, additions, nodes);
    total += added.length;
    if (total > DOC_NODE_MAX) throw bad('Belge kapasitesi aşıldı.', 413, 'TOO_MANY_CANDIDATES');
  }
}
