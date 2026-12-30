import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { withAccessScope, MAX_DATA_LEVEL } from './access.js';
import { getModel, setCurrentModel } from './dataModel.js';
import { versionNumber } from './documentVersion.js';
import { userPermissions, permits } from './permissions.js';
import { mayReadProcess, readDocumentHistory, visibleNodes } from './documentHistory.js';
import { readDocumentComments } from './documentCommentRead.js';
import { readWorkflow } from './qdmsJournal.js';
import { readDocumentLinks } from './documentLinkRead.js';
import { tadVisibleText } from './tadRich.js';

const errors = {
  400: ['INVALID_REQUEST', 'Geçersiz sayfalama veya sorgu parametresi.'],
  401: ['UNAUTHENTICATED', 'Servis kimliği doğrulanamadı.'],
  403: ['FORBIDDEN', 'Bu işlem için erişim izni yok.'],
  404: ['NOT_FOUND', 'Kayıt bulunamadı.'],
  405: ['READ_ONLY', 'Yalnızca GET kullanılabilir.'],
  409: ['CONTENT_CHANGED', 'İçerik değişti. İlk sayfadan tekrar başlayın.'],
  500: ['READ_FAILED', 'Okuma işlemi tamamlanamadı.'],
};
function deny(req, res, status) {
  if (status === 401) res.set('WWW-Authenticate', 'Bearer realm="qdms-read"');
  if (status === 405) res.set('Allow', 'GET');
  const [code, error] = errors[status];
  return res.status(status).json({ code, error, requestId: req.id });
}
const digest = (value) => createHash('sha256').update(value).digest('hex');
const fingerprint = (value) => digest(JSON.stringify(value));
const key = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s);

// The grant pins a membership, not just an account. Removing then re-adding the
// user must not revive an old key. No fallback to UI credentials or oversight.
export function pilotGrant() {
  let cfg;
  try {
    cfg = JSON.parse(process.env.GITSIS_QDMS_READ || 'null');
  } catch {
    return null;
  }
  if (
    !key(cfg?.membershipId) ||
    !key(cfg.projectId) ||
    !key(cfg.userId) ||
    !Number.isInteger(cfg.level) ||
    cfg.level < 1 ||
    cfg.level > MAX_DATA_LEVEL ||
    !['metadata', 'content'].includes(cfg.scope) ||
    typeof cfg.sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(cfg.sha256)
  )
    return null;
  return cfg;
}
function grantFor(req) {
  const cfg = pilotGrant();
  if (!cfg) return null;
  const token = /^Bearer ([a-zA-Z0-9_-]{43,128})$/i.exec(req.get('authorization') || '')?.[1];
  if (!token || !timingSafeEqual(Buffer.from(cfg.sha256, 'hex'), Buffer.from(digest(token), 'hex'))) return null;
  return cfg;
}

function pageOf(query, detail, content) {
  if (detail && !content) return Object.keys(query).length ? null : {};
  const { limit = '25', after, revision } = query;
  if (
    Object.keys(query).some((k) => !['limit', 'after', 'revision'].includes(k)) ||
    typeof limit !== 'string' ||
    !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit) ||
    (after !== undefined && !key(after)) ||
    (revision !== undefined && (!content || typeof revision !== 'string' || !/^[0-9a-f]{64}$/.test(revision))) ||
    (content && after && !revision)
  )
    return null;
  return { limit: Number(limit), after, revision };
}
function paged(rows, limit) {
  const items = rows.slice(0, limit);
  return { items, nextAfter: rows.length > limit ? items.at(-1).id : null };
}

export async function authorizePilot(db, req, cfg) {
  const member = await db.projectMember.findFirst({
    where: { id: cfg.membershipId, projectId: cfg.projectId, userId: cfg.userId },
    select: {
      roleKey: true,
      user: {
        select: { isActive: true, roleKey: true, clearanceLevel: true, lockedUntil: true, mustChangePassword: true },
      },
    },
  });
  const user = member?.user;
  if (
    !user?.isActive ||
    user.mustChangePassword ||
    user.lockedUntil > new Date() ||
    user.roleKey === 'admin' ||
    !Number.isInteger(user.clearanceLevel) ||
    user.clearanceLevel < cfg.level
  )
    return null;
  req.auth = { userId: cfg.userId, clearanceLevel: cfg.level };
  req.projectAccess = { projectId: cfg.projectId, memberId: cfg.membershipId, roleKey: member.roleKey ?? user.roleKey };
  const perms = await userPermissions(db, req);
  if (!permits(perms, 'read')) return null;
  setCurrentModel(await getModel(db, cfg.projectId));
  return perms;
}

const docFields = {
  id: true,
  projectId: true,
  code: true,
  documentNumber: true,
  title: true,
  typeKey: true,
  ownerId: true,
  status: true,
  workflowState: true,
  versionLabel: true,
  approvalCompletedAt: true,
  clearanceLevel: true,
  createdAt: true,
  updatedAt: true,
};
const fileFields = {
  id: true,
  projectId: true,
  fileName: true,
  mimeType: true,
  size: true,
  clearanceLevel: true,
  createdAt: true,
  textStatus: true,
};
const itemFields = { id: true, text_id: true, title: true, description: true, type: true, version: true };
const nodeFields = {
  id: true,
  parentNodeId: true,
  sortKey: true,
  kind: true,
  clauseNo: true,
  version: true,
  heading: true,
  body: true,
  requirement: { select: { ...itemFields, plannedVerificationMethod: true } },
  testCase: { select: { ...itemFields, preconditions: true, verificationMethod: true, steps: true } },
};
function contentNode(n) {
  const { testCase, ...node } = n;
  // Do not expose arbitrary JSON keys, attachments, author details or source locations.
  const steps = Array.isArray(testCase?.steps)
    ? testCase.steps.map((s) => ({
        action: typeof s?.action === 'string' ? tadVisibleText(s.action) : '',
        expected: typeof s?.expected === 'string' ? tadVisibleText(s.expected) : '',
      }))
    : [];
  return {
    ...node,
    testCase: testCase ? { ...testCase, preconditions: tadVisibleText(testCase.preconditions), steps } : null,
  };
}
async function readDocuments(db, cfg, perms, where, page, detail, content) {
  const docs = await db.document.findMany({
    where,
    select: docFields,
    orderBy: { id: 'asc' },
    take: detail ? 1 : page.limit + 1,
  });
  if (detail && !docs.length) return { status: 404 };
  const { items, nextAfter } = paged(docs, detail ? 1 : page.limit);
  const ids = items.map((d) => d.id);
  const approvals = await db.qdmsProcess.findMany({
    where: { projectId: cfg.projectId, documentId: { in: ids }, clearanceLevel: { lte: cfg.level } },
    select: { documentId: true, stage: true, revision: true, versionLabel: true, approvedAt: true, publishedAt: true },
  });
  const byId = new Map(
    approvals.map(({ documentId, ...a }) => [
      documentId,
      { ...a, versionLabel: a.versionLabel ? versionNumber(a.versionLabel) : null },
    ]),
  );
  const byDoc = new Map();
  for (const doc of items) {
    if (byId.has(doc.id) && !(await mayReadProcess(db, doc, cfg, perms))) byId.delete(doc.id);
  }
  const whereNodes = visibleNodes(cfg, perms, { in: ids });
  if (cfg.scope === 'content' && ids.length) {
    const stamp = { id: true, updatedAt: true, version: true };
    const stamps = await db.documentNode.findMany({
      where: whereNodes,
      orderBy: { id: 'asc' },
      select: {
        ...stamp,
        documentId: true,
        parentNodeId: true,
        sortKey: true,
        requirement: { select: stamp },
        testCase: { select: stamp },
      },
    });
    for (const node of stamps) {
      if (!byDoc.has(node.documentId)) byDoc.set(node.documentId, []);
      byDoc.get(node.documentId).push(node);
    }
  }
  const views = items.map((doc) => {
    const data = { ...doc, versionLabel: versionNumber(doc.versionLabel), approval: byId.get(doc.id) ?? null };
    return { ...data, revision: fingerprint([data, byDoc.get(doc.id) ?? []]) };
  });
  if (!content) return { data: detail ? views[0] : { items: views, nextAfter } };
  const { id, revision } = views[0];
  if (page.revision && page.revision !== revision) return { status: 409 };
  const nodes = await db.documentNode.findMany({
    where: { ...whereNodes, ...(page.after ? { id: { gt: page.after } } : {}) },
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: nodeFields,
  });
  const visible = new Set((byDoc.get(id) ?? []).map((n) => n.id));
  const result = paged(nodes, page.limit);
  return {
    data: {
      id,
      revision,
      nextAfter: result.nextAfter,
      items: result.items.map((n) =>
        contentNode({ ...n, parentNodeId: visible.has(n.parentNodeId) ? n.parentNodeId : null }),
      ),
    },
  };
}

async function readFiles(db, where, page, detail, content) {
  const select = content ? { ...fileFields, extractedText: true } : fileFields;
  const rows = await db.projectDocument.findMany({
    where,
    select,
    orderBy: { id: 'asc' },
    take: detail ? 1 : page.limit + 1,
  });
  if (!detail) return { data: paged(rows, page.limit) };
  const file = rows[0];
  if (!file) return { status: 404 };
  if (!content) return { data: file };
  const text = file.textStatus === 'ready' ? file.extractedText : null;
  return { data: { id: file.id, textStatus: file.textStatus, text } };
}

// The extensions are opt-in per grant. A content or history grant alone
// must never authorize a new class of records.
const documentCollections = new Map([
  ['history', readDocumentHistory],
  ['comments', readDocumentComments],
  ['links', readDocumentLinks],
  ['workflow', readWorkflow],
]);

export function qdmsReadRouter(prisma) {
  const router = Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    const cfg = grantFor(req);
    if (!cfg) return deny(req, res, 401);
    if (req.method !== 'GET') return deny(req, res, 405);
    res.locals.grant = cfg;
    return next();
  });
  for (const collection of ['documents', 'files']) {
    const path = '/projects/:pid/' + collection;
    const subresources =
      collection === 'documents' ? Array.from(documentCollections.keys(), (name) => '/:id/' + name) : [];
    for (const suffix of ['', '/:id', '/:id/content', ...subresources]) {
      const detail = Boolean(suffix);
      const extension = suffix.split('/')[2];
      const readCollection = documentCollections.get(extension);
      const content = suffix.endsWith('/content');
      router.get(path + suffix, async (req, res, next) => {
        try {
          const cfg = res.locals.grant;
          const { pid, id } = req.params;
          if (pid !== cfg.projectId || (content && cfg.scope !== 'content')) return deny(req, res, 403);
          if (readCollection && (cfg.scope !== 'content' || cfg[extension] !== true)) return deny(req, res, 403);
          const page = readCollection ? {} : pageOf(req.query, detail, content && collection === 'documents');
          if (!page || (detail && !key(id))) return deny(req, res, 400);
          const where = {
            projectId: pid,
            clearanceLevel: { lte: cfg.level },
            ...(detail ? { id } : page.after ? { id: { gt: page.after } } : {}),
          };
          const result = await withAccessScope(
            cfg.level,
            () =>
              prisma.$transaction(
                async (db) => {
                  await db.$executeRaw`SET TRANSACTION READ ONLY`;
                  const perms = await authorizePilot(db, req, cfg);
                  if (!perms) return { status: 403 };
                  if (readCollection) return readCollection(db, cfg, perms, id, req.query);
                  if (collection === 'files') return readFiles(db, where, page, detail, content);
                  return readDocuments(db, cfg, perms, where, page, detail, content);
                },
                { isolationLevel: 'RepeatableRead', timeout: 15000 },
              ),
            cfg.userId,
          );
          if (result.status) return deny(req, res, result.status);
          res.set('ETag', '"' + fingerprint(result.data) + '"');
          return res.json(result.data);
        } catch (error) {
          return next(error);
        }
      });
    }
  }
  router.use((req, res) => deny(req, res, 404));
  router.use((err, req, res, _next) => deny(req, res, err instanceof URIError ? 400 : 500));
  return router;
}
