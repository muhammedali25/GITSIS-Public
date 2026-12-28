// TDK 21 uses the normal Verifies graph. Source paragraphs are evidence, never
// an authoritative list of links to keep or delete.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { actorOf, bad } from './chainCommon.js';
import { clearanceWhere, currentClearance } from './access.js';
import { componentKeyOf, currentModel, TEST_TYPE_KEY, VERIFICATION_LINK_TYPE as TYPE } from './dataModel.js';
import { allowedTypes, isProjectLead, permits, userPermissions } from './permissions.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { readWordCover } from './wordCover.js';
import { assertDocumentEdit } from './documentRounds.js';
import { BULK_LINK_LIMITS, linkEndpointIssue, linkRemovalScope, requireLinkOps } from './linkOps.js';
import { closedLinkEnds } from './linkStage.js';
import { assertMapItemLink, withMapItemLinks } from './mapItemLinks.js';
import { requireReason } from './reason.js';
import { richPlainText } from './richText.js';
import { tadNoteText } from './tadRich.js';

const message = (req, tr, en) => (req.query?.lang === 'en' ? en : tr);
const invalid = (req) =>
  bad(message(req, 'Gereksinim seçimi geçersiz.', 'Invalid requirement selection.'), 400, 'INVALID_FIELD');
const missing = (req) =>
  bad(message(req, 'Test veya gereksinim bulunamadı.', 'Test or requirement not found.'), 404, 'NOT_FOUND');
const stale = (req) =>
  bad(
    message(
      req,
      'Gereksinim veya bağlantı değişti. Listeyi yenileyin.',
      'The requirement or link changed. Refresh the list.',
    ),
    409,
    'TAD_LINKS_STALE',
  );
const validId = (s) => typeof s === 'string' && s.length > 0 && s.length <= 100 && !/[\s\p{Cc}]/u.test(s);
const empty = () => ({ added: [], removed: [] });
const refFields = ['tad_refs', 'tad_addressed', 'tad_steprefs'];
export const hasTadLinkInput = ({ tadLinks, attributes }) =>
  tadLinks !== undefined || refFields.some((key) => typeof attributes?.[key] === 'string' && attributes[key].trim());

// Match whole, case-sensitive text_id tokens, including Turkish letters and
// internal dots. A step ordinal is not a reference. Never match by title.
function referenceCodes(attributes) {
  const codes = new Set();
  for (const key of refFields) {
    let text = attributes?.[key];
    if (typeof text !== 'string') continue;
    if (key === 'tad_refs') text = tadNoteText(text);
    if (key === 'tad_steprefs') text = text.replace(/^\s*\d+\.\s+/gm, '');
    for (const token of text.split(/[^\p{L}\p{M}\p{N}._-]+/u)) {
      if (token && token.length <= 120) codes.add(token);
    }
  }
  return codes;
}

// Revision preview and commit must compare notes with the same pre-edit
// attributes. An explicit GİTSİS Links cell is already parsed as individual
// IDs, so never split a malformed cell into several unintended links.
export function tadImportCodes(attributes, { previousAttributes, linkCodes } = {}) {
  const codes = referenceCodes(attributes);
  for (const old of referenceCodes(previousAttributes)) codes.delete(old);
  if (Array.isArray(linkCodes)) {
    for (const value of linkCodes) {
      const code = typeof value === 'string' && value.trim();
      if (code && code.length <= 120 && !code.includes('\0')) codes.add(code);
    }
  }
  return [...codes];
}

export function tadSelection(req, input, editing) {
  if (input === undefined) return { add: [], remove: [] };
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid(req);
  const { add = [], remove = [], reason } = input;
  if (
    Object.keys(input).some((key) => !['add', 'remove', 'reason'].includes(key)) ||
    !Array.isArray(add) ||
    !Array.isArray(remove) ||
    (!editing && remove.length) ||
    add.length + remove.length > BULK_LINK_LIMITS.create ||
    add.some((r) => !validId(r?.requirementId) || !Number.isSafeInteger(r.version) || r.version < 1) ||
    remove.some((r) => !validId(r?.linkId) || typeof r.token !== 'string' || !/^[a-f0-9]{64}$/.test(r.token)) ||
    new Set(add.map((r) => r.requirementId)).size !== add.length ||
    new Set(remove.map((r) => r.linkId)).size !== remove.length
  )
    throw invalid(req);
  if (!remove.length) return { add, remove };
  try {
    return { add, remove, reason: requireReason({ body: { reason } }, { label: 'Bağlantı kaldırma gerekçesi' }) };
  } catch (e) {
    if (req.query?.lang === 'en')
      e.message = 'Give a reason for unlinking with at least 3 letters or digits and at most 500 characters.';
    throw e;
  }
}

const itemFields = { id: true, type: true, text_id: true, version: true, locked: true, clearanceLevel: true };

// The document is always resolved through the actual placement for a saved
// case. Only the create picker can use a prospective endpoint.
async function target(db, req, pid, { documentId, testCaseId, testType }, optional = false) {
  const perms = await userPermissions(db, req);
  const scope = { projectId: pid, ...clearanceWhere() };
  const types = allowedTypes(perms, 'read', 'testcase');
  let test;
  if (testCaseId !== undefined) {
    if (!validId(testCaseId)) throw invalid(req);
    const node = await db.documentNode.findFirst({
      where: {
        ...scope,
        ...(documentId ? { documentId } : {}),
        kind: 'testItem',
        testCaseId,
        requirementId: null,
        document: scope,
        testCase: { ...scope, deletedAt: null, type: { in: types } },
      },
      select: { id: true, documentId: true, testCase: { select: itemFields } },
    });
    if (!node && optional) return null;
    if (!node) throw missing(req);
    documentId = node.documentId;
    test = { ...node.testCase, nodeId: node.id };
  } else {
    const type = testType ?? TEST_TYPE_KEY;
    if (!currentModel().isCreatableType('test', type) || !types.includes(type)) throw missing(req);
    test = { id: null, type, version: null, locked: false };
  }
  const doc = await db.document.findFirst({
    where: { id: documentId, ...scope },
    select: { id: true, ownerId: true, status: true, approvalCompletedAt: true, cloudUrl: true },
  });
  if (!doc) throw missing(req);
  const cover = await readWordCover(db, doc.id);
  if ((cover.purposeKey || cover.format) !== 'tdk21') {
    if (optional) return null;
    throw bad(
      message(req, 'TDK 21 dokümanı gerekli.', 'A TDK 21 document is required.'),
      400,
      'DOCUMENT_PURPOSE_INVALID',
    );
  }
  return { pid, req, perms, scope, doc, test };
}

// Bind a removal to the visible row and actor that received it. In particular,
// replacing a link, editing its rationale or changing either endpoint invalidates
// the old checkbox even when the test content version did not change.
function removalToken(ctx, row, edge, link) {
  const { req, pid, doc, test } = ctx;
  const endpoint = (r) => [r.id, r.type, r.text_id, r.version, r.locked, r.clearanceLevel];
  const state = [
    'tad-unlink-v1',
    pid,
    actorOf(req),
    currentModel().version,
    [doc.id, test.nodeId, endpoint(test)],
    [row.documentNode.documentId, row.documentNode.id, endpoint(row)],
    edge.id,
    [link.id, link.createdAt, link.createdBy, link.rationale, link.clearanceLevel],
    [link.isSuspect, link.suspectFromSource, link.suspectFromTarget],
    link.suspectCauses.map((cause) => [cause.id, cause.status, cause.clearedAt]),
  ];
  return createHmac('sha256', process.env.JWT_SECRET).update(JSON.stringify(state)).digest('hex');
}

// Only direct test-document -> requirement-document "verifies" edges supply
// choices. Visible historic links survive a map change as checked, read-only
// rows. The write path also checks the canonical placement index in the tx.
async function candidates(db, ctx, ids, { replay = false } = {}) {
  const { pid, req, perms, scope, doc, test } = ctx;
  const types = allowedTypes(perms, 'read', 'requirement');
  if (!types.length || (ids && !ids.length)) return [];
  const edges = await db.documentLink.findMany({
    where: {
      projectId: pid,
      kind: 'verifies',
      fromDocumentId: doc.id,
      toDocumentId: { not: doc.id },
      toDocument: scope,
    },
    select: { id: true, toDocumentId: true },
  });
  const byDoc = new Map(edges.map((e) => [e.toDocumentId, e]));
  const linkScope = { ...scope, toId: test.id, type: TYPE };
  // Resolve polymorphic endpoints before reading link details or causes.
  const linked =
    test.id && !ids ? await db.traceabilityLink.findMany({ where: linkScope, select: { id: true, fromId: true } }) : [];
  if (!ids && !byDoc.size && !linked.length) return [];
  const placement = { ...scope, kind: 'requirement', testCaseId: null, document: scope };
  const filter = ids
    ? [{ id: { in: ids } }]
    : [{ documentNode: { documentId: { in: [...byDoc.keys()] } } }, { id: { in: linked.map((l) => l.fromId) } }];
  const rows = await db.requirement.findMany({
    where: {
      ...scope,
      deletedAt: null,
      type: { in: types },
      AND: [{ OR: filter }, { OR: [{ documentNode: placement }, { documentNode: null }] }],
    },
    select: {
      ...itemFields,
      title: !ids,
      documentNode: { select: { id: true, documentId: true, document: { select: { code: true } } } },
    },
    orderBy: { text_id: 'asc' },
  });
  const visible = new Set(rows.map((row) => row.id));
  const fromIds = ids ? [...visible] : linked.map((l) => l.fromId).filter((id) => visible.has(id));
  const links = fromIds.length
    ? await db.traceabilityLink.findMany({
        // Picker rows stay checked even if their full deletion scope is not
        // visible. On write lockSelection already checked removal candidates.
        where: { ...linkScope, fromId: { in: fromIds }, ...(!ids && linkRemovalScope()) },
        ...(replay
          ? { select: { id: true, fromId: true } }
          : {
              include: {
                suspectCauses: { select: { id: true, status: true, clearedAt: true }, orderBy: { id: 'asc' } },
              },
            }),
      })
    : [];
  const byReq = new Map(linked.map((link) => [link.fromId, link]));
  for (const link of links) byReq.set(link.fromId, link);
  const toR = { kind: 'test', node: test };
  // Kaldırma ayrı kuraldadır: onaylı uçta dört rol yetkilidir (linkStage.js).
  const closed = byReq.size
    ? await closedLinkEnds(db, req, pid, [test.id, ...rows.map((row) => row.id)], 'remove')
    : new Set();
  return rows.map((row) => {
    const edge = byDoc.get(row.documentNode?.documentId);
    const link = byReq.get(row.id);
    const fromR = { kind: 'requirement', node: row };
    const issue = linkEndpointIssue(TYPE, fromR, toR, perms, isProjectLead(req));
    const allowed = Boolean(edge && !issue);
    const removable =
      edge &&
      !closed.has(test.id) &&
      !closed.has(row.id) &&
      !linkEndpointIssue(TYPE, fromR, toR, perms, false, { removing: true });
    const token = removable && link?.suspectCauses ? removalToken(ctx, row, edge, link) : null;
    return { row, link, token, issue, allowed, removable, fromR, toR };
  });
}

export async function listTadRequirements(db, req, pid) {
  const { documentId, testCaseId, testType } = req.query;
  if (!validId(documentId) || (testType !== undefined && (testCaseId !== undefined || !validId(testType))))
    throw invalid(req);
  const ctx = await target(db, req, pid, { documentId, testCaseId, testType });
  const choices = (await candidates(db, ctx)).filter((c) => c.link || c.allowed);
  // Rich descriptions can include embedded files. Only load them for
  // authorized, untitled results and return searchable plain text.
  const untitled = choices.filter(({ row }) => !row.title.trim()).map(({ row }) => row.id);
  const fallback = untitled.length
    ? await db.requirement.findMany({
        where: { ...ctx.scope, id: { in: untitled }, type: { in: allowedTypes(ctx.perms, 'read', 'requirement') } },
        select: { id: true, description: true },
      })
    : [];
  const descriptions = new Map(fallback.map((r) => [r.id, richPlainText(r.description)]));
  return {
    testVersion: ctx.test.version,
    requirements: choices.map(({ row, link, token, allowed }) => ({
      id: row.id,
      text_id: row.text_id,
      title: row.title,
      description: descriptions.get(row.id),
      type: row.type,
      version: row.version,
      documentId: row.documentNode?.documentId ?? null,
      documentCode: row.documentNode?.document.code ?? null,
      linked: Boolean(link),
      linkId: link?.id ?? null,
      token,
      canAdd: !link && allowed,
      canRemove: Boolean(token),
    })),
  };
}

// Recheck a confirmed edit against the picker projection, including any
// subsequent change of project role, document edge, placement or link ID.
export async function assertTadReplay(tx, req, pid, testCaseId, snapshot) {
  const ctx = await target(tx, req, pid, { testCaseId });
  const rows = await candidates(
    tx,
    ctx,
    snapshot.map((entry) => entry.id),
    { replay: true },
  );
  const current = new Map(rows.map((c) => [c.row.id, c]));
  for (const { id, linkId } of snapshot) {
    const c = current.get(id);
    if (!c) throw missing(req);
    // Kaldırılmış bağın yeniden oynatılması kaldırma kuralıyla denetlenir.
    if (linkId ? !c.allowed : !c.allowed && !c.removable) {
      if (c.issue) throw bad(c.issue.error, c.issue.status, c.issue.code);
      throw stale(req);
    }
    if ((c.link?.id ?? null) !== linkId) throw stale(req);
  }
}

// The caller owns the project transaction. As for bulk undo, take the
// cascade lock before locking endpoints, then refresh the role and data model.
export async function withTadWriteScope(tx, req, pid, run) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cascade:${pid}`}))`;
  return withDocxWriteScope(tx, req, pid, run);
}

async function lockSelection(tx, ctx, { add, remove }, codes) {
  const { pid, req, test, perms } = ctx;
  const level = currentClearance() ?? 1;
  const types = allowedTypes(perms, 'read', 'requirement');
  const linkIds = remove.map((r) => r.linkId);
  const links = linkIds.length
    ? await tx.$queryRaw`
        SELECT l."fromId" FROM "TraceabilityLink" l
        WHERE l."projectId"=${pid} AND l."toId"=${test.id} AND l.type=${TYPE}
          AND l.id=ANY(${linkIds}::text[]) AND l."clearanceLevel"<=${level}
          AND NOT EXISTS (SELECT 1 FROM "SuspectCause" c WHERE c."linkId"=l.id AND c."clearanceLevel">${level})
        ORDER BY l.id FOR UPDATE`
    : [];
  if (links.length !== remove.length) throw stale(req);
  const ids = [...add.map((r) => r.requirementId), ...links.map((l) => l.fromId)];
  const rows = await tx.$queryRaw`
    SELECT id FROM "Requirement" WHERE "projectId"=${pid} AND "deletedAt" IS NULL
      AND "clearanceLevel"<=${level} AND type=ANY(${types}::text[])
      AND (id=ANY(${ids}::text[]) OR text_id=ANY(${codes}::text[]))
    ORDER BY id FOR UPDATE`;
  return rows.map((r) => r.id);
}

async function planTx(tx, ctx, delta, codes) {
  const { req, pid, test } = ctx;
  const ids = await lockSelection(tx, ctx, delta, codes);
  const choices = await candidates(tx, ctx, ids);
  const byId = new Map(choices.map((c) => [c.row.id, c]));
  const byLink = new Map(choices.filter((c) => c.link).map((c) => [c.link.id, c]));
  const remove = delta.remove.map(({ linkId, token }) => {
    const c = byLink.get(linkId);
    if (!c?.token || !timingSafeEqual(Buffer.from(c.token), Buffer.from(token))) throw stale(req);
    return c;
  });
  const additions = new Map();
  for (const { requirementId, version } of delta.add) {
    const c = byId.get(requirementId);
    if (!c) throw missing(req);
    if (c.row.version !== version) throw stale(req);
    if (c.issue) {
      const { error, status, code } = c.issue;
      throw bad(message(req, error, 'This verification link is not allowed.'), status, code);
    }
    if (!c.allowed)
      throw bad(
        message(
          req,
          'Dokümanlar arasında doğrudan doğrulama bağlantısı gerekli.',
          'A direct document verification link is required.',
        ),
        400,
        'DOCUMENT_LINK_REQUIRED',
      );
    if (c.link) {
      if (remove.includes(c)) throw invalid(req);
      continue;
    }
    additions.set(requirementId, c);
  }
  // An unknown, unmapped or inaccessible code remains source text. A checked
  // row is different: an explicit selection must succeed or abort the save.
  const wanted = new Set(codes);
  for (const c of choices) if (!c.link && c.allowed && wanted.has(c.row.text_id)) additions.set(c.row.id, c);
  if (additions.size + remove.length > BULK_LINK_LIMITS.create) throw invalid(req);
  if (!additions.size && !remove.length) return null;

  const ops = requireLinkOps();
  const actor = actorOf(req);
  const result = empty();
  if (remove.length)
    await withMapItemLinks(tx, pid, [test.id, ...remove.map((c) => c.row.id)], async () => {
      for (const c of remove) {
        await assertMapItemLink(tx, pid, c.row.id, test.id, TYPE);
        await ops.removeTx(tx, pid, c.link, c, actor, delta.reason, req);
        result.removed.push(c.link.id);
      }
    });
  return async () => {
    if (additions.size)
      await withMapItemLinks(tx, pid, [test.id, ...additions.keys()], async () => {
        for (const c of additions.values()) {
          const pair = { fromId: c.row.id, toId: test.id, type: TYPE };
          const link = await ops.createTx(tx, pid, pair, c, actor);
          result.added.push(link.id);
        }
      });
    await ops.cascadeTx(tx, pid, actor);
    return result;
  };
}

// Notes are optional test content even when they contain a code. Do not
// attempt to resolve them outside the document's verification edges.
async function hasVerificationTarget(tx, pid, testCaseId) {
  const scope = { projectId: pid, ...clearanceWhere() };
  const mapped = await tx.documentNode.findFirst({
    where: {
      ...scope,
      kind: 'testItem',
      testCaseId,
      document: { ...scope, linksFrom: { some: { projectId: pid, kind: 'verifies', toDocument: scope } } },
    },
    select: { id: true },
  });
  return Boolean(mapped);
}

// Called with a locked, authorized test and validated, merged attributes.
// Reposting unchanged notes must not resurrect a previously unlinked code.
export async function prepareTadUpdateTx(tx, req, pid, current, body, attributes) {
  const delta = tadSelection(req, body.tadLinks, true);
  const explicit = delta.add.length > 0 || delta.remove.length > 0;
  if (explicit && body.expectedVersion == null) throw invalid(req);
  const codes = tadImportCodes(attributes, { previousAttributes: current.attributes });
  if (!explicit && (!codes.length || !(await hasVerificationTarget(tx, pid, current.id)))) return null;
  const ctx = await target(tx, req, pid, { testCaseId: current.id }, !explicit);
  if (!ctx) return null;
  return planTx(tx, ctx, delta, codes);
}

// Creation and import hook. Call after the testItem node exists, before
// committing the caller's project transaction. Neither path may unlink.
export async function syncTadLinksTx(tx, req, pid, input) {
  const { testCaseId, attributes, tadLinks, imported = false, previousAttributes, linkCodes } = input;
  if (imported && tadLinks !== undefined) throw invalid(req);
  const delta = tadSelection(req, tadLinks, false);
  const codes = tadImportCodes(attributes, imported ? { previousAttributes, linkCodes } : undefined);
  if (!delta.add.length && !codes.length) return empty();
  if (!validId(testCaseId)) throw invalid(req);
  // Explicit checkbox selections still go through all authorization and
  // stale-map checks. A missing edge must never silently discard a selection.
  if (!delta.add.length && !(await hasVerificationTarget(tx, pid, testCaseId))) return empty();
  return withTadWriteScope(tx, req, pid, async (fresh) => {
    const ctx = await target(tx, fresh, pid, { testCaseId }, !delta.add.length);
    if (!ctx) return empty();
    await assertDocumentEdit(fresh, pid, ctx.doc, { db: tx });
    // The native node route grants add_test to document authors without
    // manage_documents. That exception never grants link_verifies.
    if (
      !imported &&
      permits(ctx.perms, 'manage_documents') &&
      !permits(ctx.perms, 'add_test', componentKeyOf('testcase', ctx.test.type))
    )
      throw bad(message(req, 'Test ekleme yetkiniz yok.', 'You cannot add tests.'), 403, 'PERMISSION_DENIED');
    const finish = await planTx(tx, ctx, delta, codes);
    return finish ? finish() : empty();
  });
}
