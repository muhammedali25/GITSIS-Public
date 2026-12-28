import { loadOutlines, isOutlineDelete } from './whatIfOutline.js';
import { structuralPrecondition } from './whatIfStructure.js';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { bad } from './chainCommon.js';
import { linkPermitted } from './linkOps.js';
import { closedLinkEnds } from './linkStage.js';
import { stable } from './docBaselineCapture.js';
import { editabilityOf } from './cellEdit.js';
import { permits } from './permissions.js';
import { assertNoNewRefs, assertOperationRefs, prepareValue, safeRich, supportedField } from './whatIfFields.js';
import { normalizeSteps } from './testRuns.js';
import { fieldDef } from './reviewCommon.js';
import { collectRichRefs } from './richRefs.js';

export const structuralKinds = ['add', 'split', 'delete', 'reparent', 'link_add', 'link_remove'];
export const isStructured = (op) =>
  structuralKinds.includes(op?.kind) || (op?.kind === 'edit' && Object.hasOwn(op.target ?? {}, 'localKey'));
export const refsOf = (op) => [op.target, op.from, op.to, op.parent, op.newParent].filter(Boolean);
const invalid = () => bad('Geçersiz yapısal işlem.', 400, 'INVALID_FIELD');
const fields = (o, allowed) => {
  if (!o || Array.isArray(o) || typeof o !== 'object' || Object.keys(o).some((k) => !allowed.includes(k)))
    throw invalid();
};
const text = (x, max = 128) => {
  if (typeof x !== 'string' || !x.trim() || x.length > max || x.includes('\0')) throw invalid();
  return x;
};
const kindOf = (kind) => {
  if (!['requirement', 'testcase'].includes(kind)) throw invalid();
  return kind;
};
const local = (value) => {
  if (typeof value !== 'string' || !/^[-a-zA-Z0-9_]{1,100}$/.test(value)) throw invalid();
  return value;
};
const ref = (r, allowDocument = false) => {
  fields(r, ['entityType', 'entityId', 'baseVersion', 'localKey']);
  const entityType =
    allowDocument && r.entityType === 'documentNode' && r.entityId ? 'documentNode' : kindOf(r.entityType);
  if (Object.hasOwn(r, 'localKey')) {
    if (Object.hasOwn(r, 'entityId') || Object.hasOwn(r, 'baseVersion')) throw invalid();
    return { entityType, localKey: local(r.localKey) };
  }
  if (!Number.isSafeInteger(r.baseVersion) || r.baseVersion < 1) throw invalid();
  return { entityType, entityId: text(r.entityId), baseVersion: r.baseVersion };
};
const shapeByKind = {
  add: ['localKey', 'entityType', 'type', 'fields', 'parent'],
  split: ['target', 'parts'],
  delete: ['target', 'childPolicy', 'newParent'],
  reparent: ['target', 'parent'],
  link_add: ['from', 'to', 'type'],
  link_remove: ['from', 'to', 'type', 'linkId'],
  edit: ['target', 'field', 'proposedValue'],
};
const localField = (entity, field) => supportedField(entity, field) || (entity === 'testcase' && field === 'steps');
// `prev` is the value the saved plan already holds for this field. Kept as is, it may
// carry links that could not be added today. Older plans stored it before cleaning.
function normalizedField(entity, field, value, prev) {
  const kept = (next) => prev !== undefined && [value, next].some((v) => stable(prev) === stable(v));
  if (field === 'title' && (typeof value !== 'string' || !value.trim())) throw invalid();
  if (entity === 'testcase' && field === 'steps') {
    let steps;
    try {
      steps = normalizeSteps(value);
    } catch {
      throw invalid();
    }
    if (!kept(steps))
      for (const step of steps) for (const part of [step.action, step.expected]) assertNoNewRefs(part, null);
    return steps;
  }
  const item = { entityType: entity, kind: null, row: { attributes: {} } };
  const op = { field, proposedValue: value, target: { entityType: entity } };
  const { stored } = prepareValue(op, item.row);
  const next = fieldDef(item, field).kind === 'json' ? JSON.parse(stored) : stored;
  if (!kept(next)) assertOperationRefs(op, item.row, stored);
  return next;
}
export function overlayOperation(op) {
  if (op.kind !== 'add') return op;
  const copy = { ...op, fields: {} };
  for (const [field, value] of Object.entries(op.fields)) {
    if (field.startsWith('attributes.')) (copy.fields.attributes ??= {})[field.slice(11)] = value;
    else copy.fields[field] = value;
  }
  return copy;
}
export function validateLocalOrder(ops) {
  const defined = new Map();
  for (const op of ops) {
    for (const r of refsOf(op)) if (r.localKey && defined.get(r.localKey) !== r.entityType) throw invalid();
    const outputs =
      op.kind === 'add'
        ? [[op.localKey, op.entityType]]
        : op.kind === 'split'
          ? op.parts.map((p) => [p.localKey, 'requirement'])
          : [];
    for (const [key, entity] of outputs) {
      if (defined.has(key)) throw invalid();
      defined.set(key, entity);
    }
  }
}
export function parseStructural(input, previous, seen, a) {
  fields(input, ['kind', 'operationId', ...(shapeByKind[input.kind] ?? [])]);
  const kind = input.kind,
    operationId = input.operationId ?? randomUUID();
  if (
    !Object.hasOwn(shapeByKind, kind) ||
    (input.operationId !== undefined && !previous.has(operationId)) ||
    seen.has(operationId)
  )
    throw invalid();
  seen.add(operationId);
  const old = previous.get(operationId);
  const op = { kind, operationId };
  for (const k of ['from', 'to', 'target', 'parent', 'newParent'])
    if (Object.hasOwn(input, k)) {
      op[k] =
        ['parent', 'newParent'].includes(k) && input[k] === null
          ? null
          : ref(input[k], kind === 'delete' && k === 'target');
    }
  if (['split', 'delete', 'reparent', 'edit'].includes(kind) && !op.target) throw invalid();
  if (kind === 'add') {
    op.entityType = kindOf(input.entityType);
    op.localKey = local(input.localKey);
    op.type = text(input.type);
    if (
      !a.model.isKnownType(op.entityType === 'requirement' ? 'requirement' : 'test', op.type) ||
      !a[op.entityType].includes(op.type) ||
      !permits(a.permissions, 'write', a.model.componentKeyOf(op.entityType, op.type))
    )
      throw bad('Bu tipte çalışma yetkiniz yok.', 403, 'PERMISSION_DENIED');
    fields(
      input.fields,
      Object.keys(input.fields ?? {}).filter((k) => localField(op.entityType, k)),
    );
    if (!Object.hasOwn(input.fields, 'title')) throw invalid();
    op.fields = {};
    const saved = old?.kind === 'add' && old.entityType === op.entityType ? old.fields : {};
    for (const [field, value] of Object.entries(input.fields)) {
      const prev = Object.hasOwn(saved, field) ? saved[field] : undefined;
      op.fields[field] = normalizedField(op.entityType, field, value, prev);
    }
  } else if (kind === 'split') {
    if (
      op.target.entityType !== 'requirement' ||
      !Array.isArray(input.parts) ||
      !input.parts.length ||
      input.parts.length > 50
    )
      throw invalid();
    op.parts = input.parts.map((p) => {
      fields(p, ['localKey', 'title']);
      return { localKey: local(p.localKey), title: text(p.title, 500).trim() };
    });
  } else if (kind === 'reparent') {
    if (op.target.entityType !== 'requirement' || !Object.hasOwn(op, 'parent') || op.parent?.entityType === 'testcase')
      throw invalid();
  } else if (kind === 'delete') {
    if (op.target.entityType === 'requirement') {
      const policy = input.childPolicy ?? 'reject';
      if (
        !['reject', 'reparent', 'cascade'].includes(policy) ||
        ('newParent' in op && policy !== 'reparent') ||
        op.newParent?.entityType === 'testcase'
      )
        throw invalid();
      op.childPolicy = policy;
    } else if ('childPolicy' in input || 'newParent' in input) throw invalid();
  } else if (kind === 'edit') {
    if (!op.target.localKey || !localField(op.target.entityType, input.field) || !Object.hasOwn(input, 'proposedValue'))
      throw invalid();
    op.field = input.field;
    const same = old?.kind === 'edit' && old.field === op.field && stable(old.target) === stable(op.target);
    op.proposedValue = normalizedField(
      op.target.entityType,
      op.field,
      input.proposedValue,
      same ? old.proposedValue : undefined,
    );
  } else {
    if (!op.from || !op.to) throw invalid();
    op.type = text(input.type);
    if (Object.hasOwn(input, 'linkId')) op.linkId = text(input.linkId);
  }
  return op;
}
export const richOpRefs = (op) =>
  collectRichRefs(op.kind === 'add' ? [op.fields.description] : op.field === 'description' ? [op.proposedValue] : []);

export async function structuralGraph(tx, pid, operations, a) {
  await tx.$queryRaw`SELECT id FROM "Project" WHERE id=${pid} FOR UPDATE`;
  const outlines = await loadOutlines(tx, pid, operations, a);
  const attached = [...outlines.values()].flatMap((v) =>
    v.members.filter((n) => n.allowed).map((n) => n.requirementId ?? n.testCaseId),
  );
  const seeds = [
    ...new Set(
      [
        ...attached,
        ...operations.flatMap((op) =>
          refsOf(op)
            .filter((r) => r.entityType !== 'documentNode')
            .map((r) => r.entityId),
        ),
      ].filter(Boolean),
    ),
  ];
  const endpoint = (n) => ({ kind: n.entityType === 'testcase' ? 'test' : n.entityType, node: n });
  const policy = {
    outlines,
    canDelete: (entity, type) => permits(a.permissions, 'delete', a.model.componentKeyOf(entity, type)),
    canCreate: (entity, type) =>
      a[entity].includes(type) && permits(a.permissions, 'write', a.model.componentKeyOf(entity, type)),
    model: a.model,
    allowLockedParent: a.lead,
    allowLockedEndpoints: a.lead,
    canDetach: (n) => permits(a.permissions, 'write', a.model.componentKeyOf('requirement', n.type)),
    linkAllowed: (type, from, to) => linkPermitted(a.permissions, a.model.linkType(type), endpoint(from), endpoint(to)),
  };
  if (!seeds.length) return { nodes: [], links: [], ...policy };
  // Read the connected component, including opaque bridges, without projecting protected content.
  const ids = (
    await tx.$queryRaw`WITH RECURSIVE edges(f,t) AS (
      SELECT "fromId","toId" FROM "TraceabilityLink" WHERE "projectId"=${pid}
      UNION ALL SELECT id,"parentId" FROM "Requirement" WHERE "projectId"=${pid} AND "deletedAt" IS NULL AND "parentId" IS NOT NULL
    ), neighbors(f,t) AS (SELECT f,t FROM edges UNION ALL SELECT t,f FROM edges), connected(id) AS (
      SELECT unnest(${seeds}::text[]) UNION SELECT n.t FROM connected c JOIN neighbors n ON n.f=c.id
    ) SELECT id FROM connected`
  ).map((r) => r.id);
  // These locks cover versionless parent, edge, and classification changes through conversion.
  for (const table of ['Requirement', 'TestCase', 'GlossaryTerm'])
    await tx.$queryRaw`SELECT id FROM ${Prisma.raw('"' + table + '"')} WHERE "projectId"=${pid} AND id=ANY(${ids}::text[]) ORDER BY id FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "TraceabilityLink" WHERE "projectId"=${pid} AND ("fromId"=ANY(${ids}::text[]) OR "toId"=ANY(${ids}::text[])) ORDER BY id FOR SHARE`;
  const nodes = [],
    readable = (kind, id) =>
      Prisma.sql`gitsis_what_if_analysis_readable(${pid},${kind},${id},${a.level}::int,${a.requirement}::text[],${a.testcase}::text[],${a.components}::text[])`;
  for (const entityType of ['requirement', 'testcase']) {
    const req = entityType === 'requirement',
      table = Prisma.raw(req ? '"Requirement"' : '"TestCase"');
    const rows =
      await tx.$queryRaw`WITH scoped AS MATERIALIZED(SELECT n.*,${readable(entityType, Prisma.sql`n.id`)} AS readable FROM ${table} n WHERE n."projectId"=${pid} AND n."deletedAt" IS NULL AND n.id=ANY(${ids}::text[]))
      SELECT id AS "entityId", type,version,readable,locked,"clearanceLevel",${req ? Prisma.sql`"parentId","componentId",CASE WHEN readable THEN field END AS field,` : Prisma.empty}
      CASE WHEN readable THEN text_id END AS code,CASE WHEN readable THEN title END AS title,
      CASE WHEN readable THEN attributes END AS attributes,
      CASE WHEN readable THEN ${safeRich(pid, Prisma.sql`description`, a)} END AS description
      ${
        req
          ? Prisma.sql`,CASE WHEN readable THEN "sourceDocumentId" IS NOT NULL END AS "hasSource",
        CASE WHEN readable THEN EXISTS(SELECT 1 FROM "DocumentNode" dn WHERE dn."projectId"=${pid} AND dn."requirementId"=scoped.id) END AS placed,
        CASE WHEN readable THEN EXISTS(SELECT 1 FROM "DocumentNode" dn JOIN "Document" d ON dn."documentId"=d.id JOIN "DocumentType" dt ON dt."projectId"=d."projectId" AND dt.key=d."typeKey"
            WHERE dn."projectId"=${pid} AND dn."requirementId"=scoped.id AND dt.role='customer') END AS "customerRole"`
          : Prisma.empty
      }
      FROM scoped`;
    const trusted = { auth: { userId: a.actor, clearanceLevel: a.level }, params: { pid } };
    // Use the fresh project role; a user can hold different grants across projects.
    const decisions = await editabilityOf(
      a.request ?? trusted,
      pid,
      entityType,
      rows.filter((r) => r.readable).map((r) => r.entityId),
      tx,
    );
    const byId = new Map(decisions.map((r) => [r.id, r]));
    for (const row of rows) {
      const reasons = byId.get(row.entityId)?.reasons ?? [];
      const unlocked = row.readable && !row.locked && !reasons.some((r) => r.code === 'ITEM_LOCKED');
      const component = a.model.componentKeyOf(entityType, row.type);
      const level = entityType === 'testcase' ? 'test' : (a.model.levelOf(row.type) ?? 'other');
      nodes.push({
        ...row,
        entityType,
        level,
        customerClause: Boolean(row.customerRole || (!row.placed && level === 'user' && row.hasSource)),
        editable: unlocked && permits(a.permissions, 'write', component),
        deletable: unlocked && permits(a.permissions, 'delete', component),
      });
    }
  }
  const terms =
    await tx.$queryRaw`SELECT id AS "entityId",text_id AS code,term AS title FROM "GlossaryTerm" WHERE "projectId"=${pid} AND "deletedAt" IS NULL AND id=ANY(${ids}::text[])`;
  nodes.push(
    ...terms.map((t) => ({ ...t, entityType: 'glossary', type: 'glossary', readable: true, editable: false })),
  );
  const present = new Set(nodes.map((n) => n.entityId));
  const links =
    await tx.$queryRaw`SELECT l.id,l.type,l."fromId",l."toId",l."clearanceLevel",l."isSuspect",l."createdAt",${readable('link', Prisma.sql`l.id`)} AS readable FROM "TraceabilityLink" l
    WHERE l."projectId"=${pid} AND l."fromId"=ANY(${ids}::text[]) AND l."toId"=ANY(${ids}::text[])`;
  const closed = await closedLinkEnds(tx, a.request, pid, [...present], 'remove');
  return {
    nodes,
    links: links.filter((l) => present.has(l.fromId) && present.has(l.toId)),
    ...policy,
    linkClosed: (n) => closed.has(n.entityId),
  };
}

export function applyStructuredEdit(node, op) {
  const field = op.field;
  if (node.localKey) {
    const value = field.startsWith('attributes.')
      ? (node.attributes?.[field.slice(11)] ?? null)
      : (node[field] ?? (field === 'steps' ? [] : field === 'verificationMethod' ? 'Test' : ''));
    if (stable(value) === stable(op.proposedValue)) throw bad('Değer değişmedi.', 400, 'NO_CHANGE');
  }
  if (!localField(node.entityType, field)) throw invalid();
  if (field.startsWith('attributes.'))
    return { attributes: { ...node.attributes, [field.slice(11)]: op.proposedValue } };
  return { [field]: op.proposedValue };
}

export const structuralHash = (graph, op) =>
  isOutlineDelete(op) ? (graph.outlines.get(op.target.entityId)?.hash ?? null) : structuralPrecondition(graph, op);
