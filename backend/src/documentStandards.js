import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { assertClearance } from './access.js';
import { actorOf, assertPerm, audit, bad, hasPerm, prisma, projectTx, wrap } from './chainCommon.js';
import { assertDocumentEdit, documentLevel } from './documentRounds.js';
import { allowedTypes, userPermissions } from './permissions.js';
import { referenceAccess } from './tdkData.js';
import { publicReference, referenceVersions } from './documentReferences.js';

const invalid = () => bad('Standart seçimini kontrol edin.', 400, 'INVALID_FIELD');
const stale = () => bad('Standart veya belge bağlantısı değişti. Listeyi yenileyin.', 409, 'VERSION_CONFLICT');
const categories = ['general', 'technical'];
const pageSize = 50;

// The catalog is an opt-in index, not a copy of a document or an inferred
// classification. No document becomes a reference merely by joining the index.
async function choices(db, req, doc, { view, search = '', id }) {
  const pid = doc.projectId;
  const level = await documentLevel(db, doc);
  assertClearance(level);
  const perms = await userPermissions(db, req);
  const access = referenceAccess(
    pid,
    level,
    allowedTypes(perms, 'read', 'requirement'),
    allowedTypes(perms, 'read', 'testcase'),
  );
  const category =
    view === 'register'
      ? Prisma.sql`s."documentId" IS NULL`
      : view === 'registered'
        ? Prisma.sql`s."documentId" IS NOT NULL`
        : Prisma.sql`s.category = ${view} AND NOT EXISTS (
          SELECT 1 FROM "DocumentLink" l WHERE l."projectId" = ${pid}
          AND ((l."fromDocumentId" = ${doc.id} AND l."toDocumentId" = d.id)
            OR (l."toDocumentId" = ${doc.id} AND l."fromDocumentId" = d.id)))`;
  const filter = id
    ? Prisma.sql`AND d.id = ${id}`
    : search
      ? Prisma.sql`AND (strpos(lower(d.code), lower(${search})) > 0 OR strpos(lower(d.title), lower(${search})) > 0
           OR strpos(lower(d."documentNumber"), lower(${search})) > 0)`
      : Prisma.empty;
  const rows = await db.$queryRaw`
    SELECT d.id, d.code, d."documentNumber", d.title, d."versionLabel", s.category, s."createdAt"
    FROM "Document" d
    LEFT JOIN "DocumentStandard" s ON s."documentId" = d.id
    LEFT JOIN "QdmsProcess" p ON p."documentId" = d.id
    ${access}
      AND d.id <> ${doc.id} AND d.status <> 'obsolete'
      AND (p."documentId" IS NULL OR (p."projectId" = ${pid} AND p."clearanceLevel" <= ${level}))
      AND ${category} ${filter}
    ORDER BY d.code COLLATE "C", d.id LIMIT ${pageSize + 1}`;
  const docs = await referenceVersions(db, pid, rows.slice(0, pageSize));
  return {
    more: rows.length > pageSize,
    entries: docs.map((row) => {
      const entry = { ...publicReference(row), category: row.category };
      const stamp = createHash('sha256')
        .update(JSON.stringify([pid, doc.id, view, entry, row.createdAt]))
        .digest('hex');
      return { ...entry, stamp };
    }),
  };
}

export function mountDocumentStandards(
  router,
  { loadDocument, loadDocumentForWrite, withDocumentWriter, assertNarrativeEditable, createDocumentLinkTx },
) {
  const path = '/spec-documents/:docId/standards';
  router.get(
    path,
    wrap(async (req, res) => {
      await assertPerm(req, 'read');
      await assertPerm(req, 'manage_documents');
      const { view = 'general', search = '' } = req.query;
      if (
        !['register', 'registered', ...categories].includes(view) ||
        typeof search !== 'string' ||
        search.length > 100 ||
        /\p{Cc}/u.test(search)
      )
        throw invalid();
      const { pid, docId } = req.params;
      const result = await prisma.$transaction(
        async (db) => {
          const doc = await loadDocument(pid, docId, db);
          if (['technical', 'register'].includes(view) && !search.trim()) return { entries: [], more: false };
          return choices(db, req, doc, { view, search: search.trim() });
        },
        { isolationLevel: 'RepeatableRead', timeout: 30000 },
      );
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );

  router.post(
    path,
    wrap(async (req, res) => {
      const { pid, docId } = req.params;
      const { action, id, stamp, category, confirm } = req.body || {};
      if (
        confirm !== true ||
        !['register', 'remove', 'link'].includes(action) ||
        !categories.includes(category) ||
        typeof id !== 'string' ||
        !/^[\w-]{1,128}$/.test(id) ||
        typeof stamp !== 'string' ||
        !/^[\da-f]{64}$/.test(stamp)
      )
        throw invalid();
      const view = action === 'register' ? 'register' : action === 'remove' ? 'registered' : category;
      await projectTx(pid, (tx) =>
        withDocumentWriter(tx, req, pid, async (db, fresh) => {
          await assertPerm(fresh, 'read');
          await assertPerm(fresh, 'manage_documents');
          const doc = await loadDocumentForWrite(pid, docId, fresh, db);
          await assertDocumentEdit(fresh, pid, doc, { db });
          await assertNarrativeEditable(db, pid, doc);
          const { entries } = await choices(db, fresh, doc, { view, id });
          const entry = entries[0];
          if (!entry || entry.stamp !== stamp || (action !== 'register' && entry.category !== category)) throw stale();
          const target = await loadDocument(pid, id, db);
          const actor = actorOf(fresh);
          if (action === 'link') {
            await createDocumentLinkTx(db, pid, {
              from: doc,
              to: target,
              kind: 'references',
              actor,
              canManageModel: await hasPerm(fresh, 'manage_data_model'),
            });
            return;
          }
          const adding = action === 'register';
          const changed = adding
            ? await db.$executeRaw`INSERT INTO "DocumentStandard" ("documentId", category) VALUES (${id}, ${category})
                ON CONFLICT ("documentId") DO NOTHING`
            : await db.$executeRaw`DELETE FROM "DocumentStandard" WHERE "documentId" = ${id} AND category = ${category}`;
          if (changed !== 1) throw stale();
          await audit(db, pid, {
            actor,
            action: 'DOCUMENT_UPDATE',
            entityType: 'spec-document',
            entityId: target.id,
            textId: target.code,
            field: 'standardCatalog',
            clearanceLevel: await documentLevel(db, target),
            oldValue: adding ? null : category,
            newValue: adding ? category : null,
            message: adding ? 'Belge standart kataloğuna eklendi.' : 'Belge standart kataloğundan çıkarıldı.',
          });
        }),
      );
      res.json({ saved: true });
    }),
  );
}
