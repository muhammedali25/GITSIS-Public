import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import { actorOf, audit, bad, projectTx, wrap } from './chainCommon.js';
import { getModel, setCurrentModel } from './dataModel.js';
import { permits, userPermissions } from './permissions.js';
import { requestAfterLock } from './whatIfAccess.js';
import { interfaceResources, interfaceRows, interfacesInstalled } from './interfacesAccess.js';
import { conflict, interfaceFields, nextInterface, revisionOf, visibleInterface } from './interfacesModel.js';

export { interfaceProjection, readableInterfaceScope } from './interfacesAccess.js';

const missing = () => bad('Arayüz bulunamadı.', 404, 'INTERFACE_NOT_FOUND');
const forbidden = () => bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
const duplicate = () => bad('Arayüz kodu kullanımda.', 409, 'INTERFACE_CODE_TAKEN');

async function access(tx, req, write) {
  const projectId = req.params.pid;
  if (!actorOf(req) || req.projectAccess?.projectId !== projectId) throw forbidden();
  if (write) {
    const [project] = await tx.$queryRaw`SELECT "archivedAt" FROM "Project" WHERE id = ${projectId} FOR SHARE`;
    if (!project) throw forbidden();
    if (project.archivedAt) throw bad('Proje arşivlenmiş.', 409, 'PROJECT_ARCHIVED');
  }
  // A queued request may have lost membership, its login or a component grant.
  const fresh = await requestAfterLock(tx, req, projectId);
  const perms = await userPermissions(tx, fresh);
  if (!permits(perms, 'read')) throw forbidden();
  const canManage = ['req-user', 'req-system', 'req-subsystem'].some((key) => permits(perms, 'write', key));
  if (write && !canManage) throw forbidden();
  setCurrentModel(await getModel(tx, projectId));
  return { projectId, level: fresh.auth.clearanceLevel, perms, canManage };
}

async function list(tx, req) {
  const context = await access(tx, req, false);
  if (!(await interfacesInstalled(tx)))
    return { interfaces: [], components: [], documents: [], requirements: [], tests: [], canManage: false };
  const options = await interfaceResources(tx, context);
  const rows = await interfaceRows(tx, context.projectId);
  const choices = (map) => [...map.values()].map(({ id, code, title }) => ({ id, code, title }));
  return {
    interfaces: rows.filter((row) => visibleInterface(row, options)),
    components: [...options.components.values()].map((c) => ({
      ...c,
      parentId: options.components.has(c.parentId) ? c.parentId : null,
    })),
    documents: choices(options.documents),
    requirements: choices(options.requirements),
    tests: choices(options.tests),
    canManage: context.canManage,
  };
}

async function persist(tx, projectId, before, row) {
  // Prisma db push does not model the migration's unique expression index.
  if (row && row.code !== before?.code) {
    const [match] = await tx.$queryRaw`SELECT 1 FROM "ProjectInterface"
      WHERE "projectId"=${projectId} AND lower(code)=lower(${row.code}) AND id<>${row.id} LIMIT 1`;
    if (match) throw duplicate();
  }
  if (!before) {
    await tx.$executeRaw`
      INSERT INTO "ProjectInterface" (id, "projectId", code, name, "sourceId", "targetId", kind,
        protocol, "messageId", signal, unit, "periodMs", description, "documentIds", "requirementIds", "testIds")
      VALUES (${row.id}, ${projectId}, ${row.code}, ${row.name}, ${row.sourceId}, ${row.targetId}, ${row.kind},
        ${row.protocol}, ${row.messageId}, ${row.signal}, ${row.unit}, ${row.periodMs}::float8, ${row.description},
        ${row.documentIds}::text[], ${row.requirementIds}::text[], ${row.testIds}::text[])`;
    return;
  }
  const affected = row
    ? await tx.$executeRaw`
      UPDATE "ProjectInterface" SET code=${row.code}, name=${row.name}, kind=${row.kind},
        "sourceId"=${row.sourceId}, "targetId"=${row.targetId}, protocol=${row.protocol},
        "messageId"=${row.messageId}, signal=${row.signal}, unit=${row.unit},
        "periodMs"=${row.periodMs}::float8, description=${row.description},
        "documentIds"=${row.documentIds}::text[], "requirementIds"=${row.requirementIds}::text[],
        "testIds"=${row.testIds}::text[], "impactDocumentIds"=${row.impactDocumentIds}::text[],
        "impactRequirementIds"=${row.impactRequirementIds}::text[], "impactTestIds"=${row.impactTestIds}::text[],
        revision=revision+1, "needsReview"=${row.needsReview}
      WHERE "projectId"=${projectId} AND id=${before.id} AND revision=${before.revision}`
    : await tx.$executeRaw`
      DELETE FROM "ProjectInterface"
      WHERE "projectId"=${projectId} AND id=${before.id} AND revision=${before.revision}`;
  if (affected !== 1) throw conflict();
}

async function mutate(tx, req, action) {
  const context = await access(tx, req, true);
  const { projectId } = context;
  if (!(await interfacesInstalled(tx))) throw bad('Arayüz tablosu henüz hazır değil.', 409, 'INTERFACE_UNAVAILABLE');
  const creating = action === 'CREATE';
  const deleting = action === 'DELETE';
  const reviewing = action === 'ACKNOWLEDGE';
  const id = creating ? randomUUID() : req.params.id;
  let before;
  if (!creating) {
    const revision = revisionOf(deleting ? req.query.revision : req.body?.revision, deleting);
    [before] = await interfaceRows(tx, projectId, { ids: [id], lock: true });
    if (!before || !visibleInterface(before, await interfaceResources(tx, context, [before], true))) throw missing();
    if (before.revision !== revision) throw conflict();
  }

  let row = null;
  if (!deleting) {
    const fields = interfaceFields(reviewing ? {} : req.body, before);
    row = nextInterface(before, fields, id, reviewing);
    if (row === before) return before;
    if (!reviewing && !visibleInterface(row, await interfaceResources(tx, context, [row], true)))
      throw bad('Bileşen veya bağlantı seçimi geçersiz.', 400, 'INTERFACE_LINK_INVALID');
  }
  await persist(tx, projectId, before, row);
  // The project-wide audit feed cannot enforce per-link type grants. Keep a
  // stable correlation key and revision history without disclosing live IDs.
  await audit(tx, projectId, {
    actor: actorOf(req),
    entityType: 'interface',
    entityId: createHash('sha256').update(id).digest('hex'),
    action: {
      CREATE: 'INTERFACE_CREATE',
      UPDATE: 'INTERFACE_UPDATE',
      DELETE: 'INTERFACE_DELETE',
      ACKNOWLEDGE: 'INTERFACE_ACKNOWLEDGE',
    }[action],
    field: 'revision',
    oldValue: before ? String(before.revision) : null,
    newValue: row ? String(row.revision) : null,
  });
  return row;
}

function endpoint(action) {
  return wrap(async (req, res) => {
    try {
      if (action === 'LIST') return res.json(await projectTx(req.params.pid, (tx) => list(tx, req), 'RepeatableRead'));
      const row = await projectTx(req.params.pid, (tx) => mutate(tx, req, action), 'Serializable');
      if (action === 'DELETE') return res.status(204).end();
      return res.status(action === 'CREATE' ? 201 : 200).json(row);
    } catch (error) {
      const state = error.meta?.code ?? error.code;
      if (state === '23505' || state === 'P2002') throw duplicate();
      if (['40001', '40P01', '23503', 'P2034'].includes(state)) throw conflict();
      throw error;
    }
  });
}

export function interfacesRouter() {
  const router = express.Router({ mergeParams: true, caseSensitive: true });
  router.get('/interfaces', endpoint('LIST'));
  router.post('/interfaces', endpoint('CREATE'));
  router.patch('/interfaces/:id', endpoint('UPDATE'));
  router.delete('/interfaces/:id', endpoint('DELETE'));
  router.post('/interfaces/:id/acknowledge', endpoint('ACKNOWLEDGE'));
  return router;
}
export default interfacesRouter;
