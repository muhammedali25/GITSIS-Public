import { randomUUID } from 'node:crypto';
import { currentClearance } from './access.js';
import { audit, bad, textToHtml } from './chainCommon.js';
import { candidateRichHtml, candidateRichPlan, candidateUnitMap, imageDigestsInOrder } from './docxIngestionRich.js';
import { EXTRACT_LIMITS } from './documentText.js';
import { runExtractTask } from './extractWorker.js';
import { permits, userPermissions } from './permissions.js';
import { prepareRichText } from './richRefs.js';
import { cleanRichText } from './sanitize.js';
import { readWorkbookSource } from './xlsxAppendices.js';

const unverifiable = () =>
  bad(
    'Kaynak içerik kesinleştirme için doğrulanamadı. Kaynak dosyadan yeni bir öneri oluşturun.',
    409,
    'DOCX_RICH_UNVERIFIED',
  );

export async function readDocxMaterial(db, pid, proposal, selected) {
  const expectedDigest = proposal.summary?._docxSourceDigest ?? proposal.summary?._xlsxSourceDigest;
  const ext = proposal.summary?._docxSourceDigest ? '.docx' : '.xlsx';
  if (!expectedDigest) throw unverifiable();
  const file = await db.projectDocument.findFirst({
    where: { id: proposal.sourceDocumentId, projectId: pid, ext },
    select: { id: true, extractedText: true, content: true },
  });
  if (!file) throw unverifiable();
  if (ext === '.xlsx') {
    const workbook = await readWorkbookSource(file, expectedDigest);
    const units = candidateUnitMap({ units: workbook.sheets.flatMap((sheet) => sheet.units) });
    const used = new Set();
    for (const candidate of selected) {
      const blocks = candidateRichPlan(candidate, units);
      if (!blocks || candidate.rule !== 'xlsx-appendix') throw unverifiable();
      for (const digest of imageDigestsInOrder(blocks)) used.add(digest);
    }
    const images = new Map(
      workbook.images
        .filter((asset) => used.has(asset.digest))
        .map((asset) => [asset.digest, { ...asset, data: Buffer.from(asset.data, 'base64') }]),
    );
    return { id: file.id, ext, text: file.extractedText, digest: expectedDigest, units, images };
  }
  let parsed;
  try {
    parsed = await runExtractTask(
      'docx-rich-source',
      {
        buffer: new Uint8Array(file.content),
        storedText: file.extractedText,
        limits: { maxTextChars: EXTRACT_LIMITS.maxTextChars },
        selected,
        withMedia: true,
      },
      { timeoutMs: EXTRACT_LIMITS.timeoutMs, maxMemoryMb: EXTRACT_LIMITS.maxMemoryMb },
    );
  } catch {
    throw unverifiable();
  }
  if (parsed.rich?.digest !== expectedDigest || String(parsed.text).replace(/\r\n/g, '\n') !== file.extractedText)
    throw unverifiable();
  return {
    id: file.id,
    text: file.extractedText,
    digest: expectedDigest,
    units: candidateUnitMap(parsed.rich),
    images: new Map(parsed.rich.images.map((image) => [image.digest, image])),
  };
}

export async function lockDocxMaterial(tx, pid, file, material) {
  if (file.id !== material.id) throw unverifiable();
  const [row] = await tx.$queryRaw`
    SELECT id, "fileName", "extractedText", "clearanceLevel", encode(sha256(content), 'hex') AS digest
    FROM "ProjectDocument"
    WHERE id = ${file.id} AND "projectId" = ${pid} AND ext = ${material.ext === '.xlsx' ? '.xlsx' : '.docx'} AND "clearanceLevel" <= ${currentClearance() ?? 1}
    FOR SHARE`;
  if (!row || row.digest !== material.digest || row.extractedText !== material.text) throw unverifiable();
  return row;
}

export async function loadDocxMaterial(tx, req, material, source, author, grant) {
  const permissions = await userPermissions(tx, req);
  const level = req.auth.clearanceLevel;
  if (
    !permits(permissions, 'ingest_document') ||
    !permits(permissions, 'manage_documents') ||
    !grant ||
    !permits(permissions, ...grant) ||
    level < source.clearanceLevel
  )
    throw bad('Kaynak dosyaya veya madde oluşturma yetkisine erişim değişti.', 403, 'PERMISSION_DENIED');
  return {
    ...material,
    source,
    actor: req.auth.userId,
    author,
    files: new Map(),
    saved: { images: 0, tables: 0 },
    level,
    permissions,
  };
}

function assertImagePublication(context) {
  if (!permits(context.permissions, 'read') || !permits(context.permissions, 'write'))
    throw bad(
      'Görselleri belge kütüphanesine eklemek için yazma ve kaynak dosya erişimi gerekir.',
      403,
      'DOCX_IMAGE_UPLOAD_DENIED',
    );
}

const imageClearance = () => bad('Görsel hedef içeriğin gizlilik seviyesine uymuyor.', 409, 'IMAGE_CLEARANCE');

async function libraryImage(tx, pid, context, digest) {
  if (context.files.has(digest)) return context.files.get(digest);
  const asset = context.images.get(digest);
  if (!asset) throw unverifiable();
  // Keep a hidden derivative distinct from an unused digest without reading
  // its identifier or hashing its bytes outside the current clearance scope.
  const [existing] = await tx.$queryRaw`
    SELECT visible.id, visible."clearanceLevel", visible.digest
    FROM "DocxDerivedImage" origin
    LEFT JOIN LATERAL (
      SELECT image.id, image."clearanceLevel", encode(sha256(image.content), 'hex') AS digest
      FROM "ProjectDocument" image
      WHERE image.id = origin."imageDocumentId" AND image."projectId" = origin."projectId"
        AND image."clearanceLevel" <= ${currentClearance() ?? 1}::int
      FOR SHARE OF image
    ) visible ON true
    WHERE origin."projectId" = ${pid} AND origin."sourceDocumentId" = ${context.source.id} AND origin.digest = ${digest}`;
  if (existing && !existing.id) throw imageClearance();
  if (existing && existing.digest !== digest) throw unverifiable();
  let file = existing;
  if (!file) {
    const ext = asset.ext === 'jpeg' ? '.jpg' : '.png';
    const bytes = Buffer.from(asset.data);
    file = await tx.projectDocument.create({
      data: {
        projectId: pid,
        fileName: `${context.ext === '.xlsx' ? 'excel' : 'word'}-image-${randomUUID()}${ext}`,
        ext,
        mimeType: asset.mime,
        size: bytes.length,
        content: bytes,
        textStatus: 'unsupported',
        uploadedBy: context.author,
        clearanceLevel: context.source.clearanceLevel,
      },
      select: { id: true, clearanceLevel: true },
    });
    await tx.$executeRaw`
      INSERT INTO "DocxDerivedImage" ("projectId", "sourceDocumentId", "imageDocumentId", digest)
      VALUES (${pid}, ${context.source.id}, ${file.id}, ${digest})`;
    await audit(tx, pid, {
      action: 'DOCUMENT_UPLOAD',
      entityType: 'document',
      entityId: file.id,
      actor: context.actor,
      message:
        context.ext === '.xlsx'
          ? 'Kaynak Excel belgesinden kütüphaneye bir görsel eklendi.'
          : 'Kaynak Word belgesinden kütüphaneye bir görsel eklendi.',
    });
  }
  const result = { ...file, width: asset.w, height: asset.h };
  context.files.set(digest, result);
  return result;
}

export async function candidateBody(tx, pid, candidate, destination, material) {
  const edit = material?.pictures?.overrides.get(candidate.id);
  const ready = candidate.rich?.state === 'ready';
  if (!ready && !edit) return textToHtml(candidate.text);
  if (!material) throw unverifiable();
  if (destination < material.source.clearanceLevel)
    throw bad('Hedef dokümanın gizlilik derecesi kaynak dosyanın altında.', 409, 'DOCX_DESTINATION_CLEARANCE');
  if (destination > material.level)
    throw bad('Hedef dokümanın gizlilik derecesi bu işlemin sınırını aşıyor.', 403, 'INVALID_CLEARANCE');
  const original = ready ? (edit?.blocks ?? candidateRichPlan(candidate, material.units)) : [];
  const blocks = original && [...original, ...(edit?.append || [])];
  if (!blocks) throw unverifiable();
  const uses = imageDigestsInOrder(blocks);
  const digests = [...new Set(uses)];
  if (digests.length) assertImagePublication(material);
  for (const digest of digests) {
    const file = await libraryImage(tx, pid, material, digest);
    if (file.clearanceLevel > Math.min(destination, material.level)) throw imageClearance();
  }
  const html = cleanRichText((ready ? '' : textToHtml(candidate.text)) + candidateRichHtml(blocks, material.files));
  const prepared = await prepareRichText(tx, pid, html, { clearanceLevel: destination });
  const ids = [...prepared.matchAll(/<img\b[^>]*\bdata-file-id="([^"]+)"/gi)].map((m) => m[1]);
  const tables = prepared.match(/<table\b/gi)?.length || 0;
  const expectedTables = (candidate.rich?.tables || 0) - (edit?.removedTables || 0);
  if (ids.length !== (candidate.rich?.images || 0) + (edit?.delta || 0) || tables < expectedTables)
    throw unverifiable();
  if (ids.length !== uses.length || uses.some((digest, i) => ids[i] !== material.files.get(digest).id))
    throw unverifiable();
  material.saved.images += ids.length;
  material.saved.tables += expectedTables;
  return prepared;
}

// Existing revision imports can report and continue past a blocked item. Keep that
// behavior while removing the assets and audits created for the failed update.
export async function withRichCandidate(tx, material, operation) {
  const files = material && new Map(material.files);
  const saved = material && { ...material.saved };
  await tx.$executeRaw`SAVEPOINT gitsis_docx_candidate`;
  try {
    const result = await operation();
    await tx.$executeRaw`RELEASE SAVEPOINT gitsis_docx_candidate`;
    return result;
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT gitsis_docx_candidate`;
    await tx.$executeRaw`RELEASE SAVEPOINT gitsis_docx_candidate`;
    if (material) {
      material.files = files;
      material.saved = saved;
    }
    throw error;
  }
}
