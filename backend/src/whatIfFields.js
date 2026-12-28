import { Prisma } from '@prisma/client';
import { LIMITS } from './testRuns.js';
import { bad } from './chainCommon.js';
import { FIELD_DEFS, fieldDef, fieldValue, normalizeProposedValue } from './reviewCommon.js';
import { cleanRichText } from './sanitize.js';
import { collectRichRefs } from './richRefs.js';
import { itemRichHtml, tadHtml } from './tadRich.js';

export const whatIfEditFields = Object.fromEntries(
  Object.entries(FIELD_DEFS).map(([entity, defs]) => [entity, Object.keys(defs)]),
);
export const identity = ({ entityType, entityId, localKey }) =>
  `${entityType}:${localKey ? `local:${localKey}` : entityId}`;
export const supportedField = (entity, field) =>
  (Object.hasOwn(whatIfEditFields, entity) && whatIfEditFields[entity].includes(field)) ||
  (['requirement', 'testcase'].includes(entity) &&
    typeof field === 'string' &&
    /^attributes\.[a-z0-9_]{1,64}$/i.test(field) &&
    !['__proto__', 'prototype', 'constructor'].includes(field.slice(11)));

// Scenario drafts are shared, and only descriptions and clauses have their sources
// checked. Formatted test text may keep its links and pictures but not gain new ones.
export function assertNoNewRefs(value, row) {
  const html = tadHtml(value);
  if (html === null) return;
  const known = collectRichRefs(itemRichHtml(row));
  const next = collectRichRefs(html);
  if (Object.keys(next).some((set) => [...next[set]].some((id) => !known[set].has(id))))
    throw bad(
      'Bu alana senaryoda yeni bağlantı veya görsel eklenemez. Testin kendisinde ekleyin.',
      400,
      'INVALID_FIELD',
    );
}

// Checked only for operations that are new or changed. A saved plan stays editable
// when the test has since lost a link that an untouched operation still carries.
export function assertOperationRefs(op, target, stored) {
  if (op.target.entityType !== 'testcase') return;
  const def = fieldDef({ entityType: 'testcase', kind: target.kind, row: target }, op.field);
  assertNoNewRefs(def.kind === 'json' ? JSON.parse(stored) : def.kind === 'text' ? stored : null, target);
}

// Keep structured proposal values native on the wire, canonical proposal storage as text in the DB.
export function prepareValue(op, target) {
  const item = { entityType: op.target.entityType, kind: target.kind, row: target };
  const def = fieldDef(item, op.field);
  const stored = normalizeProposedValue(item, op.field, op.proposedValue, cleanRichText);
  if (op.target.entityType === 'testcase' && op.field === 'preconditions' && stored.length > LIMITS.preconditions)
    throw bad('Önkoşul metni çok uzun.', 400, 'INVALID_FIELD');
  if (stored.includes('\0') || stored.length > 1_000_000) throw bad('Geçersiz alan değeri.', 400, 'INVALID_FIELD');
  return {
    stored,
    base: def.kind === 'html' && target[op.field] === null ? undefined : fieldValue(item, op.field),
    refs: def.kind === 'html' ? collectRichRefs([stored]) : null,
  };
}

export function editSource(entity, pid) {
  if (entity === 'requirement')
    return Prisma.sql`SELECT r.id,r.text_id AS code,r.title,r.type,r.version,NULL::text AS kind,r.description,r."plannedVerificationMethod",r.attributes FROM "Requirement" r WHERE r."projectId"=${pid} AND r."deletedAt" IS NULL`;
  if (entity === 'testcase')
    return Prisma.sql`SELECT t.id,t.text_id AS code,t.title,t.type,t.version,NULL::text AS kind,t.description,t.preconditions,t."verificationMethod",t.attributes FROM "TestCase" t WHERE t."projectId"=${pid} AND t."deletedAt" IS NULL`;
  return Prisma.sql`SELECT n.id,concat_ws(' ',d.code,n."clauseNo") AS code,COALESCE(n.heading,n."clauseNo",n.kind) AS title,NULL::text AS type,n.version,n.kind,n.heading,n.body FROM "DocumentNode" n JOIN "Document" d ON d."projectId"=n."projectId" AND d.id=n."documentId" WHERE n."projectId"=${pid} AND n.kind IN ('heading','clause','text')`;
}

export const currentScope = (pid, entity, a) =>
  Prisma.sql`gitsis_what_if_readable(${pid},${entity},x.id,${a.level}::int,${a.requirement}::text[],${a.testcase}::text[])`;

export function safeRich(pid, value, a) {
  return Prisma.sql`CASE WHEN gitsis_what_if_rich_readable(${pid},${value},${a.level}::int,${a.requirement}::text[],${a.testcase}::text[]) THEN COALESCE(${value},'') ELSE NULL END`;
}
export async function currentField(tx, pid, entity, id, name, a) {
  if (!a.write) throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
  if (!supportedField(entity, name)) throw bad('Geçersiz alan.', 400, 'INVALID_FIELD');
  const attr = name.startsWith('attributes.');
  const rich = FIELD_DEFS[entity]?.[name]?.kind === 'html';
  const col = attr ? Prisma.sql`x.attributes->${name.slice(11)}` : Prisma.raw(`x."${name}"`);
  const value = rich ? safeRich(pid, col, a) : col;
  const [row] =
    await tx.$queryRaw`SELECT x.id,x.version,x.kind,${value} AS value FROM (${editSource(entity, pid)}) x WHERE x.id=${id} AND ${currentScope(pid, entity, a)}`;
  if (!row || (rich && row.value === null)) throw bad('Hedef bulunamadı.', 404, 'WHAT_IF_TARGET_NOT_FOUND');
  fieldDef({ entityType: entity, kind: row.kind }, name);
  return { id: row.id, version: row.version, field: name, value: rich ? cleanRichText(row.value) : row.value };
}
