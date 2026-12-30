import { withAccessScope } from './access.js';
import { bad } from './chainCommon.js';
import { sha256 } from './docBaselineCapture.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { readOfficeArtifact } from './euroOfficeArtifact.js';

// An approval copy is not the eventual KK publication. No approver signature,
// publication date, file permission or portal URL is invented here.
export async function freezeSubmission(tx, req, flow, source, cover, eventId) {
  const { projectId: pid, documentId, versionLabel, sourceHash, localReview } = flow;
  const native = !!source.fresh.euroOfficeHash;
  if (
    pid !== process.env.GITSIS_QDMS_FREEZE_PROJECT ||
    flow.clearanceLevel !== 1 ||
    (native ? (source.fresh.euroOfficeFormat ?? 'docx') !== 'docx' : !cover)
  )
    return;
  if (source.sourceHash !== sourceHash || source.versionLabel !== versionLabel || source.clearanceLevel > 1)
    throw bad('Onay kaynağı değişti.', 409, 'QDMS_SOURCE_CHANGED');
  await assertDocumentExport(tx, req, documentId);
  const bytes = await withAccessScope(1, async () => {
    if (native) return readOfficeArtifact(tx, pid, source.fresh);
    const { renderCapturedDocx } = await import('./docExport.js');
    return renderCapturedDocx(
      pid,
      {
        cap: source.cap,
        perms: source.perms,
        clearanceLevel: 1,
        wordParticipants: source.verificationEvidence.wordParticipants,
        wordPublication: { tx, flow, cover, tdkData: source.cap.tdkData },
      },
      null,
    );
  });
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 20 * 1024 * 1024)
    throw bad('Onay kopyası boş veya 20 MiB sınırını aşıyor.', 409, 'QDMS_FILE_SIZE');
  const fileName = 'GITSIS-' + eventId + '.docx';
  await tx.qdmsArtifact.create({ data: { documentId, bytes, fileName } });
  localReview.approvalCopy = { eventId, fileName, versionLabel, sourceHash, sha256: sha256(bytes) };
}

export async function verifySubmission(tx, flow) {
  const proof = flow.localReview?.approvalCopy;
  if (!proof) return;
  const file = await tx.qdmsArtifact.findUnique({ where: { documentId: flow.documentId } });
  if (
    !file ||
    file.fileName !== proof.fileName ||
    flow.sourceHash !== proof.sourceHash ||
    flow.versionLabel !== proof.versionLabel ||
    sha256(file.bytes) !== proof.sha256
  )
    throw bad('Onaya gönderilen dosya doğrulanamadı.', 409, 'QDMS_SOURCE_CHANGED');
}
