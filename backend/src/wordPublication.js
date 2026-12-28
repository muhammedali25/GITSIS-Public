import { collectTdkData, referenceAccess, wantsData } from './tdkData.js';
import { linkedDocuments } from './documentReferences.js';
import { appendixRows } from './appendixExport.js';
import { Prisma } from '@prisma/client';
import { assertClearance, withAccessScope } from './access.js';
import { bad } from './chainCommon.js';
import { isValidClearanceLevel } from './constants.js';
import { sha256, stable } from './docBaselineCapture.js';
import { allowedTypes } from './permissions.js';
import { collectRichRefs } from './richRefs.js';
import { captureReviewContent } from './reviewContent.js';
import { itemRichHtml } from './tadRich.js';
import { readWordCover, wordCoverFormats } from './wordCover.js';
import { assertWordPublication } from './wordPublicationValidation.js';

const changed = () => bad('Onaylanan Word kaynağı değişti.', 409, 'QDMS_SOURCE_CHANGED');
const incomplete = () => bad('Resmî Word dosyası oluşturulamadı.', 409, 'QDMS_INCOMPLETE');

// Ordinary documents keep their pre-TDK review and source fingerprints.
export async function publicationCover(db, doc) {
  const cover = await readWordCover(db, doc.id);
  // A bound purpose without its selected format is an incomplete quality
  // cover. Only ordinary documents can proceed without a Word publication.
  if (!cover.format && !cover.purposeKey) return null;
  // Turkish uses the live project name. Never substitute it for a missing translation.
  if (cover.language === 'tr') {
    const project = await db.project.findUniqueOrThrow({ where: { id: doc.projectId }, select: { name: true } });
    return { ...cover, projectName: project.name };
  }
  return cover;
}

export async function captureLocalReviewContent(db, ctx, cover, inspectNodes) {
  const content = await captureReviewContent(db, ctx, inspectNodes);
  if (cover === undefined) cover = await publicationCover(db, ctx.doc);
  if (!cover) return content;
  const root = content.rows.find((row) => row.id === 'document');
  if (!root) throw changed();
  if (wantsData(cover.format, cover)) {
    const material = await reviewMaterial(db, ctx, cover, ctx.user?.permissions);
    root.hash = sha256(stable([root.hash, cover, material]));
  } else root.hash = sha256(stable([root.hash, cover]));
  content.hash = sha256(stable(content.rows.map(({ id, hash }) => [id, hash])));
  return content;
}

async function reviewMaterial(db, { pid, doc, level }, cover, perms) {
  if (!perms) throw bad('Doküman kapsamı doğrulanamadı.', 403, 'HIDDEN_CONTENT');
  const refs = await approvedReferences(db, { projectId: pid, documentId: doc.id }, level, perms);
  return collectTdkData(db, {
    projectId: pid,
    documentId: doc.id,
    mode: cover.format,
    cover,
    level,
    perms,
    approvedIds: new Set(refs.map((r) => r.id)),
  });
}

// An automatically populated section can depend on documents outside the
// outline. Compare actual projections only for roles with different read
// scopes. Never hand one person's projection to another person.
export async function wordReviewReaders(db, ctx) {
  const { members, doc } = ctx;
  const owner = members.get(doc.ownerId);
  if (!owner || members.size < 2 || doc.euroOfficeHash) return members;
  const signature = (perms) =>
    JSON.stringify([allowedTypes(perms, 'read', 'requirement'), allowedTypes(perms, 'read', 'testcase')]);
  const ownerKey = signature(owner.permissions);
  const groups = new Map();
  for (const [id, member] of members) {
    const key = signature(member.permissions);
    if (key === ownerKey) continue;
    if (!groups.has(key)) groups.set(key, { permissions: member.permissions, ids: [] });
    groups.get(key).ids.push(id);
  }
  if (!groups.size) return members;
  const cover = await publicationCover(db, doc);
  if (!cover || !wantsData(cover.format, cover)) return members;
  const digest = async (permissions) => sha256(stable(await reviewMaterial(db, ctx, cover, permissions)));
  const expected = await digest(owner.permissions);
  const readable = new Map(members);
  for (const { permissions, ids } of groups.values()) {
    if ((await digest(permissions)) !== expected) for (const id of ids) readable.delete(id);
  }
  return readable;
}

function approvedReferences(db, flow, level, perms) {
  return linkedDocuments(db, {
    projectId: flow.projectId,
    documentId: flow.documentId,
    level,
    perms,
    approved: true,
    withRelations: true,
  });
}

// Bind the ordered roster and the names captured on submission to the same
// item hash that is checked on approval and stored with the official baseline.
export async function bindWordSource(db, cap, evidence, { cover, flow, members }, perms) {
  const root = cap.items.find((it) => it.entityType === 'document' && it.data.root)?.data;
  if (!root || root.id !== flow.documentId || root.euroOfficeHash) throw incomplete();
  assertWordPublication(root, cover, cap);
  // Only a placement in the root outline determines whether this is a test
  // document. Requirements traced from its tests are not placed requirements.
  const items = [];
  for (const { entityType, data } of cap.items) {
    if (entityType !== 'documentNode' || data.documentId !== root.id) continue;
    if (data.kind === 'testItem' && data.testCaseId) items.push({ entityType: 'testcase' });
    if (data.kind === 'requirement' && data.requirementId) items.push({ entityType: 'requirement' });
  }
  if (!wordCoverFormats(items).includes(cover.format)) throw incomplete();
  const { reviewerIds, controllerIds, approverId } = flow;
  if (members) {
    // Only new submissions commit to the appendix placement. Rechecking an
    // older source hash must not silently add a section to the signed scope.
    evidence.wordAppendixSnapshot = true;
    const name = (id) => {
      const person = members.get(id);
      if (!person) throw changed();
      return person.name || person.username;
    };
    evidence.wordParticipants = {
      preparedBy: root.ownerName?.trim() || null,
      revision: root.versionLabel,
      reviewers: reviewerIds.map(name),
      controllers: controllerIds.map(name),
      approvers: [name(approverId)],
    };
  }
  if (!evidence.wordParticipants) throw changed();
  root.wordCoverHash = sha256(stable(cover));
  root.wordParticipantsHash = sha256(stable([reviewerIds, controllerIds, approverId, evidence.wordParticipants]));
  const refs = await approvedReferences(db, flow, cap.clearance, perms);
  const appendices = evidence.wordAppendixSnapshot ? appendixRows(refs) : [];
  if (appendices.length) {
    root.wordAppendices = appendices.map(({ code, documentNumber, title, versionLabel }) => ({
      code,
      documentNumber,
      title,
      versionLabel,
    }));
  }
  root.wordReferences = refs.map(({ code, documentNumber, title, versionLabel }) => ({
    code,
    documentNumber,
    title,
    versionLabel,
  }));
  const scope = refs.map(({ id, requirements, tests }) => ({ id, requirements, tests }));
  if (wantsData(cover.format, cover)) {
    const material = await collectTdkData(db, {
      projectId: flow.projectId,
      documentId: root.id,
      mode: cover.format,
      cover,
      level: cap.clearance,
      perms,
      approvedIds: new Set(refs.map((r) => r.id)),
    });
    // No live query during rendering, and no related document contents in snapshot metadata.
    root.wordContextHash = sha256(stable(material));
    cap.tdkData = material.data;
    cap.contextScope = material.scope;
    const seen = new Set(scope.map((d) => d.id));
    scope.push(...material.documents.filter((d) => !seen.has(d.id)));
  }
  root.wordReferenceScopeHash = sha256(stable(scope));
  return scope;
}

function publicationScope(cap, pid) {
  const ids = new Set();
  const tests = new Set(cap.testIds);
  let scopeCount = 0;
  for (const { entityType, data } of cap.items) {
    if (['requirement', 'testcase', 'externalLink', 'testRun'].includes(entityType)) scopeCount++;
    if (entityType === 'testRun') {
      if (data.projectId !== pid || !tests.has(data.testCaseId)) throw incomplete();
      if (data.evidenceDocumentId) ids.add(data.evidenceDocumentId);
    }
    if (['documentNode', 'requirement', 'testcase'].includes(entityType)) {
      for (const id of collectRichRefs(entityType === 'documentNode' ? data.body : itemRichHtml(data)).fileIds)
        ids.add(id);
    }
  }
  return { fileIds: [...ids].sort(), scopeCount };
}

export async function freezeWordPublication(tx, source, flow, snap, cover) {
  const { cap, perms, verificationEvidence } = source;
  const clearanceLevel = Math.max(source.clearanceLevel, flow.clearanceLevel);
  if (!isValidClearanceLevel(clearanceLevel)) throw incomplete();
  assertClearance(clearanceLevel);
  const { projectId: pid, id: baselineId, createdAt: publishedAt } = snap;
  const { fileIds, scopeCount } = publicationScope(cap, pid);
  if (fileIds.length) {
    const [files] = await tx.$queryRaw`
      SELECT count(*)::int AS n FROM "ProjectDocument"
       WHERE "projectId" = ${pid} AND id = ANY(${fileIds}::text[]) AND "clearanceLevel" <= ${clearanceLevel}`;
    if (files.n !== fileIds.length) throw incomplete();
  }
  const { renderCapturedDocx } = await import('./docExport.js');
  const bytes = await withAccessScope(clearanceLevel, () =>
    renderCapturedDocx(
      pid,
      {
        cap,
        perms,
        clearanceLevel,
        wordParticipants: verificationEvidence.wordParticipants,
        wordPublication: { tx, flow, publishedAt, cover, baselineId, tdkData: cap.tdkData },
      },
      null,
    ),
  );
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 20 * 1024 * 1024)
    throw bad('Word dosyası boş veya 20 MiB sınırını aşıyor.', 409, 'QDMS_FILE_SIZE');
  const code = source.fresh.code.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 80);
  const version = flow.versionLabel.replace(/[^a-z0-9_.-]+/gi, '_');
  const fileName = `${code}-${cover.format.toUpperCase()}-v${version}-${cover.language}.docx`;
  await tx.$executeRaw`
    INSERT INTO "DocumentWordPublication"
      ("baselineId", "publishedAt", "ownerId", "approverId", format, language, "clearanceLevel",
       "scopeCount", "fileIds", "referenceScope", "contextScope", "fileName", "fileHash", bytes)
    VALUES (${baselineId}, ${publishedAt}, ${source.fresh.ownerId}, ${flow.approvedBy}, ${cover.format},
            ${cover.language}, ${clearanceLevel}, ${scopeCount}, ${fileIds}::text[],
            ${JSON.stringify(source.referenceScope)}::jsonb, ${JSON.stringify(cap.contextScope || [])}::jsonb, ${fileName}, ${sha256(bytes)}, ${bytes})`;
}

// Never fetch the blob for a panel refresh. The original publisher must still hold publication rights.
export async function readableWordPublications(db, ctx, baselineId = null) {
  const { pid, doc, actor, user, flow, clearance, approvalMemberIds } = ctx;
  if (
    !ctx.config.localOnly ||
    !flow?.localReview?.hasWordPublications ||
    !isValidClearanceLevel(clearance) ||
    !approvalMemberIds?.has(actor)
  )
    return [];
  const publisher = user.roleKey === 'configuration_manager' && user.canPublish;
  const recipient = Prisma.sql`((w."ownerId" = ${actor} AND w."ownerId" = ${doc.ownerId})
         OR w."approverId" = ${actor} OR (${publisher} AND s."createdBy" = ${actor}))`;
  const { permissions } = user;
  return publicationRows(db, { pid, documentId: doc.id, permissions, clearance, recipient, baselineId });
}

/**
 * The issued Word file of a version as the source of its marked PDF, or null when this reader cannot
 * see everything in it. The caller has already checked that the version itself is open to the reader.
 * The Word file itself is not handed out through this path.
 */
export async function publishedWordSource(db, { pid, documentId, permissions, clearance }, baselineId) {
  if (!baselineId || !isValidClearanceLevel(clearance)) return null;
  const recipient = Prisma.sql`TRUE`;
  const [row] = await publicationRows(db, { pid, documentId, permissions, clearance, recipient, baselineId });
  if (!row) return null;
  const { bytes } = checkedFile(row);
  return { bytes, clearanceLevel: row.clearanceLevel };
}

function checkedFile(row) {
  if (!row.bytes?.length || sha256(row.bytes) !== row.fileHash)
    throw bad('Yayımlanmış dosya doğrulanamadı.', 409, 'QDMS_FILE_MISMATCH');
  return { bytes: Buffer.from(row.bytes), fileName: row.fileName };
}

// Both projections use the same content predicate. `recipient` says who may have the Word file itself.
async function publicationRows(db, { pid, documentId, permissions, clearance, recipient, baselineId }) {
  const reqTypes = allowedTypes(permissions, 'read', 'requirement');
  const testTypes = allowedTypes(permissions, 'read', 'testcase');
  const file = baselineId ? Prisma.sql`, w.bytes, w."fileHash", w."clearanceLevel"` : Prisma.empty;
  const selected = baselineId ? Prisma.sql`AND s.id = ${baselineId}` : Prisma.empty;
  // Runs inherit read access from their test case, as on GET /testcases/:id/runs.
  // Check both the frozen and current type, including any removed trace endpoints.
  const visible = await db.$queryRaw`
    SELECT w."baselineId", w."publishedAt", w."fileName", w.format, w.language,
           ARRAY(SELECT x.id FROM jsonb_to_recordset(w."contextScope") AS x(id text, kind text)
                 WHERE x.kind = 'interface') AS "interfaceIds",
           s."documentVersionLabel" AS "versionLabel" ${file}
      FROM "ProjectSnapshot" s JOIN "DocumentWordPublication" w ON w."baselineId" = s.id
     WHERE s."projectId" = ${pid} AND s."documentId" = ${documentId} AND s.scope = 'document'
       AND s."isBaseline" AND s.kind = 'baseline' AND s."documentVersionLabel" IS NOT NULL
       AND s."clearanceLevel" <= ${clearance} AND w."clearanceLevel" <= ${clearance}
       AND ${recipient}
       ${selected}
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_to_recordset(w."referenceScope") AS ref(id text, requirements text[], tests text[])
          WHERE NOT EXISTS (
            SELECT 1 FROM "Document" d
              ${referenceAccess(pid, clearance, reqTypes, testTypes)}
              AND d.id = ref.id AND ref.requirements <@ ${reqTypes}::text[] AND ref.tests <@ ${testTypes}::text[]
              AND NOT EXISTS (SELECT 1 FROM "QdmsProcess" p WHERE p."documentId" = d.id
                              AND (p."projectId" <> ${pid} OR p."clearanceLevel" > ${clearance}))
          )
       )
       AND EXISTS (
         SELECT 1 FROM "SnapshotItem" m
          WHERE m."snapshotId" = s.id AND m."entityType" = 'captureMeta' AND m."entityId" = s.id
            AND m.data->>'documentId' = s."documentId" AND m.data->>'versionLabel' = s."documentVersionLabel"
            AND m.data->'localApproval'->>'decision' = 'approved'
            AND m.data->'localApproval'->>'approvedBy' = w."approverId"
            AND m.data->'localApproval'->>'publisherId' = s."createdBy"
       )
       AND NOT EXISTS (
         SELECT 1 FROM unnest(w."fileIds") AS f(id)
          WHERE NOT EXISTS (SELECT 1 FROM "ProjectDocument" d WHERE d.id = f.id
                            AND d."projectId" = ${pid} AND d."clearanceLevel" <= ${clearance})
       )
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_to_recordset(w."contextScope") AS x(id text, kind text, type text)
         WHERE NOT CASE x.kind
           WHEN 'requirement' THEN EXISTS (
             SELECT 1 FROM "Requirement" r WHERE r.id=x.id AND r."projectId"=${pid} AND r."deletedAt" IS NULL
              AND r."clearanceLevel"<=${clearance} AND r.type=x.type AND r.type=ANY(${reqTypes}::text[]))
           WHEN 'testcase' THEN EXISTS (
             SELECT 1 FROM "TestCase" t WHERE t.id=x.id AND t."projectId"=${pid} AND t."deletedAt" IS NULL
              AND t."clearanceLevel"<=${clearance} AND t.type=x.type AND t.type=ANY(${testTypes}::text[]))
           WHEN 'link' THEN EXISTS (
             SELECT 1 FROM "TraceabilityLink" l WHERE l.id=x.id AND l."projectId"=${pid} AND l."clearanceLevel"<=${clearance})
           WHEN 'component' THEN EXISTS (
             SELECT 1 FROM "Component" c WHERE c.id=x.id AND c."projectId"=${pid} AND c."clearanceLevel"<=${clearance})
           -- Checked against current source, target and linked record permissions below.
           WHEN 'interface' THEN x.id IS NOT NULL
           WHEN 'change' THEN EXISTS (
             SELECT 1 FROM "ChangeRequest" c WHERE c.id=x.id AND c."projectId"=${pid} AND c."deletedAt" IS NULL
               AND c."clearanceLevel"<=${clearance})
           WHEN 'snapshot' THEN EXISTS (
             SELECT 1 FROM "ProjectSnapshot" b WHERE b.id=x.id AND b."projectId"=${pid} AND b."clearanceLevel"<=${clearance})
           WHEN 'retired' THEN EXISTS (
             SELECT 1 FROM "Tdk28DeletedRequirement" m LEFT JOIN "Requirement" r ON m."requirementId"=r.id
              WHERE m."documentId"=s."documentId" AND m.text_id=x.id AND m."clearanceLevel"<=${clearance}
                AND m.type=ANY(${reqTypes}::text[]) AND (r.id IS NULL OR (r."projectId"=${pid}
                 AND r."clearanceLevel"<=${clearance} AND r.type=ANY(${reqTypes}::text[]))))
           ELSE FALSE END
       )
       AND w."scopeCount" = (
         SELECT count(*) FROM "SnapshotItem" i
          WHERE i."snapshotId" = s.id AND i."entityType" IN ('requirement', 'testcase', 'externalLink', 'testRun')
            AND COALESCE((i.data->>'clearanceLevel')::int, 1) <= ${clearance}
            AND COALESCE((i.data->>'outsideClearanceLevel')::int, 1) <= ${clearance}
            AND CASE
              WHEN i."entityType" = 'testRun' THEN
                i.data->>'projectId' = ${pid} AND EXISTS (
                  SELECT 1 FROM "SnapshotItem" t JOIN "TestRun" r ON r."testCaseId" = t."entityId"
                   WHERE t."snapshotId" = s.id AND t."entityType" = 'testcase'
                     AND t."entityId" = i.data->>'testCaseId' AND t.data->>'type' = ANY(${testTypes}::text[])
                     AND r.id = i."entityId" AND r."projectId" = ${pid})
              WHEN i."entityType" = 'requirement' OR i.data->>'outsideEntityType' = 'requirement' THEN
                COALESCE(i.data->>'outsideType', i.data->>'type') = ANY(${reqTypes}::text[]) AND EXISTS (
                  SELECT 1 FROM "Requirement" r WHERE r."projectId" = ${pid} AND r."deletedAt" IS NULL
                    AND r.id = COALESCE(i.data->>'outsideId', i."entityId")
                    AND r."clearanceLevel" <= ${clearance} AND r.type = ANY(${reqTypes}::text[]))
              WHEN i."entityType" = 'testcase' OR i.data->>'outsideEntityType' = 'testcase' THEN
                COALESCE(i.data->>'outsideType', i.data->>'type') = ANY(${testTypes}::text[]) AND EXISTS (
                  SELECT 1 FROM "TestCase" t WHERE t."projectId" = ${pid} AND t."deletedAt" IS NULL
                    AND t.id = COALESCE(i.data->>'outsideId', i."entityId")
                    AND t."clearanceLevel" <= ${clearance} AND t.type = ANY(${testTypes}::text[]))
              ELSE i.data->>'outsideEntityType' = 'glossary' AND EXISTS (
                SELECT 1 FROM "GlossaryTerm" g WHERE g.id = i.data->>'outsideId'
                  AND g."projectId" = ${pid} AND g."deletedAt" IS NULL)
            END
       )
     ORDER BY w."publishedAt" DESC, w."baselineId"`;
  // A published copy must pass both the frozen scope above and the current
  // interface ACL, including associations added after that issue.
  const ids = visible.flatMap((row) => row.interfaceIds);
  let allowed = new Set();
  if (ids.length) {
    const { readableInterfaceScope } = await import('./interfacesAccess.js');
    allowed = new Set(await readableInterfaceScope(db, pid, ids, clearance, permissions));
  }
  return visible
    .filter(({ interfaceIds }) => interfaceIds.every((id) => allowed.has(id)))
    .map(({ interfaceIds: _interfaceIds, ...entry }) => entry);
}

export async function downloadWordPublication(tx, ctx, baselineId) {
  const [row] = await readableWordPublications(tx, ctx, baselineId);
  if (!row) throw bad('Bu sürüme erişim yetkiniz yok.', 403, 'QDMS_FORBIDDEN');
  return checkedFile(row);
}
