// Read-only projection for the four Word outputs. Publication can run before
// the process row and its final history event have been updated.
import { currentClearance } from './access.js';
import { versionNumber } from './documentVersion.js';
import { roundComplete } from './documentReviewHandoff.js';
import { coverHistoryRows } from './coverSummary.js';
import { recordLoss } from './wordExportQuality.js';
import { localDate } from './localTime.js';

function day(value) {
  if (!value || !(value instanceof Date || typeof value === 'string')) return '';
  return localDate(value);
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const version = (value) => (text(value) ? versionNumber(value) : '');
const blank = () => ({ name: '', title: '', date: '' });

async function readFlow(db, ctx, scope) {
  const flow =
    ctx.wordPublication?.flow ??
    (await db.qdmsProcess.findFirst({
      where: scope,
      select: {
        projectId: true,
        documentId: true,
        clearanceLevel: true,
        stage: true,
        versionLabel: true,
        controllerIds: true,
        approverId: true,
        approvedBy: true,
        approvedAt: true,
        signatureAt: true,
        localReview: true,
        baselineId: true,
        publishedAt: true,
      },
    }));
  if (
    !flow ||
    flow.projectId !== scope.projectId ||
    flow.documentId !== scope.documentId ||
    flow.clearanceLevel > scope.clearanceLevel.lte
  )
    return null;
  return flow;
}

// A response can become stale even within the same control round. Use the
// review engine's fingerprint, never a timestamp or the start-of-round copy.
async function liveHash(db, ctx, level, flow) {
  if (!ctx.perms || ctx.docRow.euroOfficeHash) return null;
  const { documentItemRows, documentLevel } = await import('./documentRounds.js');
  const { allowedTypes } = await import('./permissions.js');
  const { captureLocalReviewContent } = await import('./wordPublication.js');
  const doc = ctx.docRow;
  const clearance = Math.max(flow.clearanceLevel || 1, await documentLevel(db, doc));
  if (clearance > level) return null;
  const items = await documentItemRows(db, doc);
  const readable = {
    requirement: new Set(allowedTypes(ctx.perms, 'read', 'requirement')),
    testcase: new Set(allowedTypes(ctx.perms, 'read', 'testcase')),
  };
  if (items.some((i) => !readable[i.entityType]?.has(i.type))) return null;
  try {
    const content = await captureLocalReviewContent(db, {
      pid: ctx.projectId,
      doc,
      items,
      level: clearance,
      user: { permissions: ctx.perms },
    });
    return content.hash;
  } catch (error) {
    if ([403, 404, 409].includes(error?.status)) return null;
    throw error;
  }
}

function reviewEvents(flow) {
  const history = flow?.localReview?.history;
  if (!Array.isArray(history)) return [];
  return history.filter(
    (e) => e && (!e.projectId || e.projectId === flow.projectId) && (!e.documentId || e.documentId === flow.documentId),
  );
}

// A revision keeps the preceding history and roster. Only the current round
// can supply decisions, and a returned submission is no longer in force.
async function participants(db, ctx, flow, events, level) {
  const owner = { id: ctx.docRow.ownerId, name: ctx.wordOwner };
  const result = { preparedBy: owner, controllers: [], approver: {} };
  if (!flow) return result;
  const state = flow.localReview;
  const submitted = ['approval', 'approved', 'publishing', 'published'].includes(flow.stage);
  if (
    submitted &&
    (!version(flow.versionLabel) ||
      version(flow.versionLabel) !== version(ctx.wordVersion) ||
      (flow.stage === 'published' && !ctx.wordPublication && ctx.docRow.versionState === 'draft'))
  )
    return result;
  if (
    flow.stage === 'draft' &&
    events.findLast((e) => ['revise', 'participants'].includes(e.action))?.action === 'revise'
  )
    return result;

  const round = events.filter((e) => e.round === state?.round);
  let hash = submitted ? state?.submittedHash : null;
  if (state && !ctx.wordPublication && ['control', 'approval', 'approved'].includes(flow.stage)) {
    const live = await liveHash(db, ctx, level, flow);
    if (flow.stage === 'control') hash = live && live === state.reviewedHash ? live : null;
    else if (ctx.perms && live !== hash) hash = null;
  }
  const valid = submitted && (!state || Boolean(hash));
  const frozen =
    valid && ctx.wordPublication && version(ctx.wordParticipants?.revision) === version(flow.versionLabel)
      ? ctx.wordParticipants
      : null;
  const submit =
    valid &&
    round.findLast(
      (e) =>
        e.action === 'submit' &&
        e.actor &&
        version(e.versionLabel) === version(flow.versionLabel) &&
        (!e.contentHash || e.contentHash === hash),
    );
  if (submit) result.preparedBy = { id: submit.actor, name: frozen?.preparedBy || submit.name, at: submit.at };
  result.controllers = (flow.controllerIds || []).map((id, index) => {
    const done = roundComplete([id], hash, state?.done, 0) && state.done[id];
    const event =
      done &&
      round.findLast(
        (e) =>
          e.actor === id && e.stage === 'control' && ['finish', 'recheck'].includes(e.action) && e.contentHash === hash,
      );
    return { id, name: frozen?.controllers?.[index] || event?.name, at: done?.at };
  });
  const approved =
    valid &&
    ['approved', 'publishing', 'published'].includes(flow.stage) &&
    flow.approvedBy &&
    flow.approvedBy === flow.approverId;
  const decision = approved && round.findLast((e) => e.action === 'approve' && e.actor === flow.approvedBy);
  result.approver = {
    id: flow.approverId,
    name: frozen?.approvers?.[0] || decision?.name,
    at: approved ? flow.signatureAt || flow.approvedAt || decision?.at : null,
  };
  return result;
}

async function readBaselines(db, scope) {
  return db.projectSnapshot.findMany({
    where: { ...scope, scope: 'document', kind: 'baseline', isBaseline: true, documentVersionLabel: { not: null } },
    orderBy: [{ createdAt: 'asc' }, { version: 'asc' }],
    select: {
      id: true,
      version: true,
      clearanceLevel: true,
      createdAt: true,
      documentVersionLabel: true,
      contentHash: true,
      items: {
        where: {
          OR: [
            { entityType: { in: ['captureMeta', 'integrity'] } },
            { entityType: 'document', entityId: scope.documentId },
          ],
        },
        select: { entityType: true, entityId: true, data: true },
      },
      signatories: { where: { projectId: scope.projectId }, select: { id: true, userId: true, meaning: true } },
      signatures: {
        where: { projectId: scope.projectId },
        select: {
          signatoryId: true,
          signerId: true,
          signerName: true,
          signedAt: true,
          meaning: true,
          decision: true,
          contentHash: true,
          integrityHash: true,
          documentVersionLabel: true,
        },
      },
    },
  });
}

// A manual baseline by itself is not evidence of approval. Accept only a
// completed set of signatures bound to the same frozen document.
async function signedRoles(snap, integrity, project) {
  if (!integrity || !snap.signatories.length) return null;
  const { signatureRolesOf, signatureSummary } = await import('./docBaselines.js');
  const summary = signatureSummary(signatureRolesOf(project), snap.signatories, snap.signatures);
  if (summary.status !== 'signed') return null;
  const signed = snap.signatories.map((slot) =>
    snap.signatures.find(
      (s) =>
        s.signatoryId === slot.id &&
        s.signerId === slot.userId &&
        s.meaning === slot.meaning &&
        s.integrityHash === integrity &&
        s.contentHash === snap.contentHash &&
        s.documentVersionLabel === snap.documentVersionLabel &&
        day(s.signedAt) &&
        (s.decision === 'approved' || (s.meaning !== 'approved' && s.decision === 'reviewed')),
    ),
  );
  if (signed.some((s) => !s) || !signed.some((s) => s.meaning === 'approved')) return null;
  const people = (meaning) =>
    signed
      .filter((s) => s.meaning === meaning)
      .map((s) => ({ id: s.signerId, name: s.signerName === s.signerId ? '' : s.signerName, at: s.signedAt }));
  return { preparedBy: people('prepared')[0], controllers: people('checked'), approver: people('approved')[0] };
}

function describe(previous, root, snap, en) {
  // Compare document metadata only. Do not expose item text, hidden sections,
  // internal reasons, or a count calculated across a gap in readable versions.
  if (previous?.root && root && previous.number + 1 === snap.version) {
    const fields = [
      ['title', 'başlık', 'title'],
      ['description', 'açıklama', 'description'],
      ['documentNumber', 'doküman numarası', 'document number'],
      ['stockNumber', 'stok numarası', 'stock number'],
      ['fileLinksHash', 'dosya bağlantıları', 'file links'],
      root.euroOfficeFormat === 'xlsx'
        ? ['euroOfficeHash', 'Excel içeriği', 'Excel content']
        : ['euroOfficeHash', 'Word içeriği', 'Word content'],
      ['wordCoverHash', 'kapak', 'cover'],
    ];
    // The participant fingerprint also includes the revision label. Its
    // change cannot prove that any person changed.
    const changes = fields
      .filter(
        ([key]) =>
          (key !== 'wordCoverHash' || (previous.root[key] && root[key])) &&
          (previous.root[key] ?? '') !== (root[key] ?? ''),
      )
      .map((field) => field[en ? 2 : 1]);
    if (changes.length) return (en ? 'Updated ' : 'Güncellenen alanlar — ') + changes.join(', ') + '.';
    if (previous.hash && snap.contentHash && previous.hash !== snap.contentHash)
      return en ? 'Document content or status changed.' : 'Doküman içeriği veya durumu değişti.';
  }
  return en ? 'Approved version entered configuration control.' : 'Onaylı sürüm konfigürasyona alındı.';
}

// Compare adjacent, readable, released versions only. Return counts, never old text, titles or IDs.
async function revisionChanges(db, ctx, snaps, en) {
  const out = new Map();
  if (snaps.length < 2 || !ctx.perms) return out;
  const { allowedTypes } = await import('./permissions.js');
  const reqTypes = allowedTypes(ctx.perms, 'read', 'requirement');
  const testTypes = allowedTypes(ctx.perms, 'read', 'testcase');
  const ids = snaps.map((s) => s.id);
  const rows = await db.$queryRaw`
    SELECT i."snapshotId",i."entityType",i."entityId",
      CASE WHEN i."entityType"='requirement' THEN i.data->>'type'=ANY(${reqTypes}::text[])
        WHEN i."entityType"='testcase' THEN i.data->>'type'=ANY(${testTypes}::text[])
        ELSE TRUE END AS readable,
      encode(sha256(convert_to(jsonb_build_array(
        i.data->'title',i.data->'description',i.data->'text_id',i.data->'steps',i.data->'preconditions',
        i.data->'plannedVerificationMethod',i.data->'verificationMethod',i.data->'attributes',
        i.data->'heading',i.data->'body',i.data->'clauseNo',i.data->'parentNodeId'
      )::text,'UTF8')),'hex') AS fingerprint
    FROM "SnapshotItem" i JOIN "ProjectSnapshot" s ON s.id=i."snapshotId"
    WHERE s."projectId"=${ctx.projectId} AND s."documentId"=${ctx.docRow.id}
      AND s.id=ANY(${ids}::text[]) AND s."isBaseline"
      AND (i."entityType" IN ('requirement','testcase') OR
        (i."entityType"='documentNode' AND i.data->>'kind' IN ('text','heading')))
  `;
  const contents = new Map(),
    hidden = new Set();
  for (const row of rows) {
    const id = row.snapshotId;
    if (!row.readable) hidden.add(id);
    if (!contents.has(id)) contents.set(id, new Map());
    contents.get(id).set(row.entityType + ':' + row.entityId, row.fingerprint);
  }
  for (let index = 1; index < snaps.length; index++) {
    const prev = snaps[index - 1],
      next = snaps[index];
    if (hidden.has(prev.id) || hidden.has(next.id) || prev.version + 1 !== next.version) continue;
    const a = contents.get(prev.id) || new Map(),
      b = contents.get(next.id) || new Map();
    const counts = [0, 0, 0],
      sections = new Set();
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      if (a.get(key) === b.get(key)) continue;
      counts[!a.has(key) ? 0 : !b.has(key) ? 1 : 2]++;
      if (key.startsWith('requirement:')) sections.add(ctx.tdk === 'tdk04' ? '2.2' : '3.2');
      if (key.startsWith('testcase:')) sections.add('4.1');
    }
    const kinds = en ? ['A', 'D', 'U'] : ['E', 'S', 'G'];
    const verbs = en ? ['added', 'removed', 'updated'] : ['eklendi', 'silindi', 'güncellendi'];
    if (counts.some(Boolean))
      out.set(next.id, {
        type: kinds.filter((_, i) => counts[i]).join(', '),
        section: [...sections].join(', '),
        description:
          (en ? 'Items and sections — ' : 'Madde ve bölümler — ') +
          counts
            .map((v, i) => (v ? v + ' ' + verbs[i] : ''))
            .filter(Boolean)
            .join(', ') +
          '.',
      });
  }
  return out;
}

export async function tdkHistory(db, ctx) {
  const empty = { preparedBy: blank(), controllers: [], approver: blank(), revisions: [] };
  const { projectId, docRow: doc, wordPublication: publication } = ctx;
  const reader = currentClearance() ?? ctx.marking;
  const level = Math.min(reader, ctx.marking);
  if (
    ctx.preview ||
    !projectId ||
    !doc?.id ||
    !level ||
    doc.clearanceLevel > level ||
    (doc.projectId && doc.projectId !== projectId)
  )
    return empty;
  db = publication?.tx ?? db;
  // Read up to the reader's own ceiling. Records above the marking are never
  // printed. Only the fact that the history is incomplete is reported.
  const scope = { projectId, documentId: doc.id, clearanceLevel: { lte: reader } };
  const found = await readFlow(db, ctx, scope);
  const flow = found && found.clearanceLevel > level ? null : found;
  let hidden = Boolean(found && !flow && (found.controllerIds?.length || found.approverId));
  const events = reviewEvents(flow);
  const roles = await participants(db, ctx, flow, events, level);
  const en = (ctx.wordCover?.language ?? publication?.cover?.language) === 'en';
  const revisions = [],
    released = [];
  let previous;
  for (const snap of await readBaselines(db, scope)) {
    const label = version(snap.documentVersionLabel);
    if (!label) continue;
    const item = (type, id = snap.id) => snap.items.find((i) => i.entityType === type && i.entityId === id)?.data;
    const meta = item('captureMeta');
    const root = item('document', doc.id);
    if (
      meta?.documentId !== doc.id ||
      meta.versionLabel !== snap.documentVersionLabel ||
      meta.contentHash !== snap.contentHash
    )
      continue;
    const current =
      flow && label === version(flow.versionLabel) && snap.id === (publication?.baselineId ?? flow.baselineId);
    const publishedAt = current && (publication?.publishedAt || (flow.stage === 'published' && flow.publishedAt));
    const proof = meta.localApproval || meta.qdms;
    const signed = proof ? null : await signedRoles(snap, item('integrity')?.hash, ctx.project);
    // A legacy external workflow may have saved its baseline before receiving
    // the publication receipt. A pending delivery is not a release.
    const approved =
      proof?.decision === 'approved' &&
      day(proof.approvedAt) &&
      (proof.approvedBy || proof.approverId) &&
      (!meta.qdms || day(publishedAt));
    if (!signed && !approved) continue;
    if (snap.clearanceLevel > level) {
      hidden = true;
      continue;
    }
    const publish = events.findLast((e) => e.action === 'publish' && e.baselineId === snap.id);
    const submit =
      publish &&
      events.findLast(
        (e) =>
          e.action === 'submit' &&
          e.round === publish.round &&
          version(e.versionLabel) === label &&
          (!e.contentHash || e.contentHash === proof?.submittedHash),
      );
    const revised = events.findLast((e) => e.action === 'revise' && e.baselineId === snap.id);
    const author =
      signed?.preparedBy ||
      (current && roles.preparedBy.at
        ? roles.preparedBy
        : { id: submit?.actor || root?.ownerId, name: submit?.name || root?.ownerName });
    if (signed && !flow && doc.versionState === 'baselined' && label === version(ctx.wordVersion)) {
      roles.preparedBy = signed.preparedBy || roles.preparedBy;
      roles.controllers = signed.controllers;
      roles.approver = signed.approver;
    }
    released.push(snap);
    revisions.push({
      version: label,
      date: day(publishedAt) || day(revised?.publishedAt) || day(publish?.at) || day(snap.createdAt),
      author,
      section: '',
      type: previous ? (en ? 'U' : 'G') : '—',
      description:
        !previous && label === '1.0' ? (en ? 'Initial issue' : 'İlk Yayın') : describe(previous, root, snap, en),
    });
    previous = { root, number: snap.version, hash: snap.contentHash };
  }

  // A recorded loss stops a publication, so the approval file keeps its own rules.
  if (hidden && !ctx.qdms) recordLoss(ctx, 'history');

  const changes = await revisionChanges(db, ctx, released, en);
  for (const [i, snap] of released.entries()) Object.assign(revisions[i], changes.get(snap.id));
  const people = [roles.preparedBy, ...roles.controllers, roles.approver, ...revisions.map((r) => r.author)];
  const ids = [...new Set(people.map((p) => p?.id).filter(Boolean))];
  const users = ids.length
    ? await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, role: true },
      })
    : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  const person = ({ id, name, at }) => {
    const user = byId.get(id);
    return { name: text(name) || text(user?.name), title: text(user?.role), date: day(at) };
  };
  return {
    preparedBy: person(roles.preparedBy),
    controllers: roles.controllers.map(person),
    approver: person(roles.approver),
    revisions: coverHistoryRows(
      ctx,
      revisions.map(({ author, ...row }) => ({ ...row, name: person(author).name })),
      released.map((s) => s.id),
    ),
  };
}
