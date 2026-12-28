import express from 'express';
import { actorOf, assertPerm, audit, bad, isProjectLead, prisma, projectTx, wrap } from './chainCommon.js';
import { currentClearance } from './access.js';
import { lockedLeadScope } from './approvalPolicy.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { assertDocumentEdit } from './documentRounds.js';
import { lockMap } from './editLocks.js';
import {
  assertNarrativeEditable,
  imagePlacementTx,
  loadDocument,
  loadDocumentForWrite,
  readableTypes,
  updateDocumentNode,
  withDocumentWriter,
} from './specDocuments.js';
import { wordCoverState } from './wordCover.js';
import {
  commonSectionPlan,
  commonSectionSource,
  descriptionSource,
  fingerprint,
  hasCommonSections,
  systemInfoValues,
} from './systemInfo.js';

const invalid = () => bad('Sistem bilgileri isteği geçersiz.', 400, 'SYSTEM_INFO_INVALID');
const stale = () => bad('Kaynak bilgiler değişti. Yeniden yükleyin.', 409, 'SYSTEM_INFO_STALE');
const readOptions = { isolationLevel: 'RepeatableRead', timeout: 30000 };
const languages = (scope) => ({ tr: scope?.tr || {}, en: scope?.en || {} });

// Never return arbitrary nested metadata from a stored or restored document.
function appliedSource(value) {
  if (
    !['component', 'project'].includes(value?.scope) ||
    typeof value.version !== 'string' ||
    !/^[A-Za-z0-9_-]{12}$/.test(value.version)
  )
    return null;
  return { scope: value.scope, version: value.version };
}

async function requireLead(req) {
  if (!isProjectLead(req) || !req.projectAccess?.memberId || req.projectAccess.projectId !== req.params.pid)
    throw bad('Sistem bilgileri için proje yürütücüsü yetkisi gerekir.', 403, 'PROJECT_LEAD_REQUIRED');
  await assertPerm(req, 'read');
}

// Only the requested scope is returned or replaced. Other components, including
// those outside the caller's clearance, never make a round trip through the client.
async function settings(db, pid, componentId) {
  if (componentId !== null && (typeof componentId !== 'string' || !componentId || componentId.length > 128))
    throw invalid();
  const { systemInfo: stored } = await db.project.findUniqueOrThrow({
    where: { id: pid },
    select: { systemInfo: true },
  });
  const level = currentClearance() ?? 1;
  const components = await db.component.findMany({
    where: { projectId: pid, clearanceLevel: { lte: level } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, partNo: true, clearanceLevel: true },
  });
  const visible = components.filter((c) => (stored.components?.[c.id]?.clearanceLevel ?? 1) <= level);
  const component = componentId && visible.find((c) => c.id === componentId);
  if (componentId && !component) throw bad('Bileşen bulunamadı.', 404, 'COMPONENT_NOT_FOUND');
  const defaults = languages(stored);
  const values = component ? languages(stored.components?.[component.id]) : defaults;
  const componentDescription = component
    ? (
        await db.component.findFirstOrThrow({
          where: { id: component.id, projectId: pid, clearanceLevel: { lte: level } },
          select: { description: true },
        })
      ).description
    : null;
  const revision = fingerprint([pid, componentId, component?.clearanceLevel, defaults, values, componentDescription]);
  return {
    stored,
    component,
    view: {
      revision,
      componentId,
      values,
      ...(component && { defaults, componentDescription }),
      descriptionSources: Object.fromEntries(
        ['tr', 'en'].map((lang) => [lang, descriptionSource(defaults, component ? values : null, lang)]),
      ),
      components: visible.map(({ id, name, partNo }) => ({ id, name, partNo })),
    },
  };
}

async function saveSettings(tx, req) {
  const { pid } = req.params;
  await requireLead(req);
  await lockedLeadScope(tx, req, pid);
  const input = req.body;
  if (
    !input ||
    !Object.hasOwn(input, 'componentId') ||
    Object.keys(input).some((key) => !['componentId', 'values', 'expectedRevision'].includes(key))
  )
    throw invalid();
  const values = systemInfoValues(input.values);
  const { stored, component, view } = await settings(tx, pid, input.componentId);
  if (input.expectedRevision !== view.revision) throw stale();
  const components = { ...stored.components };
  if (component) {
    if (Object.keys(values).length)
      components[component.id] = {
        ...values,
        clearanceLevel: Math.max(component.clearanceLevel, components[component.id]?.clearanceLevel ?? 1),
      };
    else delete components[component.id];
  }
  const next = component ? { ...stored, components } : { ...values, components };
  if (JSON.stringify(next).length > 1000000) throw bad('Sistem bilgileri sınırı aşıldı.', 413, 'SYSTEM_INFO_LIMIT');
  await tx.project.update({ where: { id: pid }, data: { systemInfo: next }, select: { id: true } });
  await audit(tx, pid, {
    actor: actorOf(req),
    action: 'UPDATE',
    entityType: component ? 'component' : 'project',
    entityId: component?.id || pid,
    field: 'systemInfo',
    message: component ? 'Bileşenin sistem bilgileri güncellendi.' : 'Projenin sistem bilgileri güncellendi.',
  });
  return (await settings(tx, pid, input.componentId)).view;
}

async function commonState(db, req, doc) {
  const types = await readableTypes(req, db);
  const { row, view, blocked } = await wordCoverState(db, req, doc, types);
  const cover = row.wordCover;
  if (!hasCommonSections(cover) || !view.formats.includes(cover.purposeKey) || doc.cloudUrl || doc.euroOfficeFormat)
    throw bad('Bu dokümanda ortak bölümler yok.', 409, 'COMMON_SECTIONS_UNAVAILABLE');
  const { bodies, missing } = await commonSectionSource(db, doc, cover);
  const keys = ['kimlik', 'sistem', 'ozet'];
  const ids = keys.map((key) => cover.purposeNodes?.[key]).filter(Boolean);
  // Read after the whole-document visibility gate. Include moved markers but do
  // not send node content, component IDs, or prospective text in the status DTO.
  const nodes = await db.documentNode.findMany({
    where: {
      projectId: doc.projectId,
      documentId: doc.id,
      OR: [
        { id: { in: ids } },
        { parentNodeId: { in: ids } },
        ...keys.map((equals) => ({ attributes: { path: ['commonSection', 'key'], equals } })),
      ],
    },
    select: {
      id: true,
      parentNodeId: true,
      kind: true,
      version: true,
      body: true,
      attributes: true,
      clearanceLevel: true,
    },
    orderBy: { id: 'asc' },
  });
  const plan = commonSectionPlan(cover, nodes, bodies);
  const pending = await db.documentPendingChange.findMany({
    where: {
      projectId: doc.projectId,
      documentId: doc.id,
      status: 'pending',
      nodeId: { in: [...ids, ...plan.flatMap((entry) => (entry.node ? [entry.node.id] : []))] },
    },
    select: { nodeId: true },
  });
  for (const entry of plan) {
    const heading = nodes.find((n) => n.id === entry.parentNodeId);
    entry.clearanceLevel = Math.max(doc.clearanceLevel, heading?.clearanceLevel ?? 1);
    if (entry.node && entry.node.clearanceLevel < entry.clearanceLevel) {
      entry.status = 'unavailable';
      entry.bound = false;
    } else if (pending.some((p) => p.nodeId === entry.parentNodeId || p.nodeId === entry.node?.id)) {
      entry.status = 'manual';
      entry.bound = false;
    }
  }
  const canRefresh = !blocked && actorOf(req) === doc.ownerId;
  const sections = plan.map(({ key, status, bound, node, next }) => {
    const applied = bound ? node.attributes.commonSection : null;
    const source = next?.attributes.commonSection;
    return {
      key,
      status,
      mode: status === 'manual' ? 'manual' : bound ? 'automatic' : null,
      appliedVersion: applied?.bodyHash.slice(0, 12) ?? null,
      sourceVersion: source?.bodyHash.slice(0, 12) ?? null,
      ...(key === 'sistem' && {
        descriptionSource: source?.descriptionSource ?? null,
        appliedDescription: appliedSource(applied?.descriptionSource),
      }),
      canOverride: Boolean(canRefresh && bound && ['current', 'update'].includes(status)),
      canRestore: Boolean(canRefresh && bound && next && status === 'manual'),
    };
  });
  const revision = fingerprint([
    view.revision,
    sections,
    nodes.map(({ id, parentNodeId, version, clearanceLevel }) => [id, parentNodeId, version, clearanceLevel]),
    plan.map(({ next }) => next?.attributes.commonSection.bodyHash),
  ]);
  return {
    blocked,
    plan,
    status: {
      revision,
      sections,
      missing,
      canRefresh,
      canConfigure: Boolean(req.projectAccess?.memberId && isProjectLead(req)),
    },
  };
}

async function refresh(tx, req, action) {
  const { pid, docId } = req.params;
  const doc = await loadDocumentForWrite(pid, docId, req, tx);
  await assertDocumentEdit(req, pid, doc, { db: tx });
  await assertNarrativeEditable(tx, pid, doc);
  const { blocked, status, plan } = await commonState(tx, req, doc);
  if (blocked) throw blocked;
  if (!status.canRefresh) throw bad('Belge sahibi yetkisi gerekiyor.', 403, 'DOCUMENT_OWNER_REQUIRED');
  if (req.body?.expectedRevision !== status.revision) throw stale();
  const { key } = req.body;
  if (
    Object.keys(req.body).some((k) => !['key', 'expectedRevision'].includes(k)) ||
    ((key !== undefined || action !== 'refresh') && !plan.some((p) => p.key === key))
  )
    throw invalid();
  const changes = plan.filter((entry) => {
    if (key !== undefined && entry.key !== key) return false;
    if (action === 'refresh') return ['new', 'update'].includes(entry.status);
    const state = status.sections.find((s) => s.key === entry.key);
    return action === 'restore' ? state.canRestore : state.canOverride;
  });
  if (action !== 'refresh' && changes.length !== 1)
    throw bad('Bu bölümde kaynak bağlantısı değiştirilemez.', 409, 'COMMON_SECTION_PROTECTED');
  if (!changes.length) return { refreshed: [] };
  if ((await changeRequestBlockedIds(tx, pid, 'document', [doc.id])).has(doc.id))
    throw bad('İmzalı sürüm için değişiklik talebi gerekiyor.', 409, 'CHANGE_REQUEST_REQUIRED');
  const actor = actorOf(req);
  // A second window of the same author may also have a draft in progress.
  const targets = changes.flatMap((s) => (s.node ? [s.parentNodeId, s.node.id] : [s.parentNodeId]));
  const locks = await lockMap(tx, pid, 'documentNode', targets);
  if (locks.size) throw bad('Bir bölüm düzenleniyor. Düzenlemeyi tamamlayın.', 423, 'ITEM_LOCKED');
  for (const { node, next, parentNodeId, clearanceLevel } of changes) {
    if (!node) {
      const placement = await imagePlacementTx(tx, doc, parentNodeId);
      const created = await tx.documentNode.create({
        data: {
          projectId: pid,
          documentId: doc.id,
          kind: 'text',
          clearanceLevel,
          createdBy: actor,
          ...placement,
          ...next,
        },
      });
      await audit(tx, pid, {
        actor,
        action: 'NODE_ADD',
        entityType: 'document-node',
        entityId: created.id,
        textId: doc.code,
        message: 'Sistem bilgilerinden ortak bölüm metni eklendi.',
      });
    } else {
      // Stage only the server-owned marker in the same transaction. The normal
      // updater then captures it with the new body in exactly one item version.
      const manual = action === 'override';
      const marker = manual ? { ...node.attributes.commonSection, mode: 'manual' } : next.attributes.commonSection;
      await tx.documentNode.update({
        where: { id: node.id, projectId: pid, documentId: doc.id, version: node.version, body: node.body },
        data: { attributes: { ...node.attributes, commonSection: marker } },
      });
      await updateDocumentNode(
        req,
        pid,
        node.id,
        {
          body: manual ? node.body : next.body,
          expectedVersion: node.version,
          changeNote: manual
            ? 'Ortak bölüm bu belgeye özel tutuldu.'
            : action === 'restore'
              ? 'Belgeye özel metin güncel kaynağa döndürüldü.'
              : 'Ortak bölüm metni proje sistem bilgilerinden güncellendi.',
        },
        { tx, documentId: doc.id },
      );
    }
  }
  return { refreshed: changes.map((s) => s.key) };
}

export function systemInfoRouter() {
  const router = express.Router({ mergeParams: true });
  router.get(
    '/system-info',
    wrap(async (req, res) => {
      await requireLead(req);
      const { view } = await prisma.$transaction(
        (db) => settings(db, req.params.pid, req.query.componentId ?? null),
        readOptions,
      );
      res.set('Cache-Control', 'no-store').json(view);
    }),
  );
  router.put(
    '/system-info',
    wrap(async (req, res) => {
      await requireLead(req);
      const { pid } = req.params;
      const result = await projectTx(pid, (tx) => withDocumentWriter(tx, req, pid, saveSettings));
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );
  const path = '/spec-documents/:docId/common-sections';
  router.get(
    path,
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      await assertPerm(req, 'read');
      const result = await prisma.$transaction(async (db) => {
        const doc = await loadDocument(pid, docId, db);
        return (await commonState(db, req, doc)).status;
      }, readOptions);
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );
  for (const action of ['refresh', 'override', 'restore']) {
    router.post(
      path + '/' + action,
      wrap(async (req, res) => {
        const { pid } = req.params;
        const result = await projectTx(pid, (tx) =>
          withDocumentWriter(tx, req, pid, (db, fresh) => refresh(db, fresh, action)),
        );
        res.set('Cache-Control', 'no-store').json(result);
      }),
    );
  }
  return router;
}
