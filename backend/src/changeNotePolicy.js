// ============================================================================
//  changeNotePolicy.js — Asama 6 kalanlari (b): proje politikasi
//  `changeNoteRequired` = 'never' (varsayilan; bugunku davranis) |
//  'approved_documents' | 'always'.
//
//  Kural (sozlesme 06 ek / 12 ek): ICERIK degistiren bir guncellemede (yeni
//  surum yazan; atama/bilesen gibi icerik disi alanlar sayilmaz) degisiklik
//  notu (changeNote) yoksa 400 CHANGE_NOTE_REQUIRED.
//   - 'always'             : her icerik degisikligi
//   - 'approved_documents' : oge (ya da dugum) DURUMU 'approved' olan bir
//                            belgede yer aliyorsa
//  Not kaynagi: istek govdesindeki changeNote; oneri kabulunde onerinin
//  gerekcesi (yoksa oneri kodu); geri donuste geri donus gerekcesi; toplu /
//  ice aktarma yollarinda islemin (batch) notu.
// ============================================================================
export const CHANGE_NOTE_POLICIES = ['never', 'approved_documents', 'always'];

const bad = (message, status, code, extra) =>
  Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });

/** Ogenin bulundugu belgenin durumu 'approved' mi? (ham SQL; gizlilikten bagimsiz varlik sorusu) */
async function inApprovedDocument(tx, entityType, entityId) {
  const rows =
    entityType === 'documentNode'
      ? await tx.$queryRaw`SELECT d."status", d."code" FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId"
          WHERE n."id" = ${entityId} LIMIT 1`
      : entityType === 'requirement'
        ? await tx.$queryRaw`SELECT d."status", d."code" FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId"
            WHERE n."requirementId" = ${entityId} LIMIT 1`
        : await tx.$queryRaw`SELECT d."status", d."code" FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId"
            WHERE n."testCaseId" = ${entityId} LIMIT 1`;
  return rows[0]?.status === 'approved' ? rows[0].code : null;
}

/**
 * Icerik degisikliginde politika denetimi (guncellemenin transaction'inda).
 * opts.proposalId verilmisse not oneriden gelir (her zaman saglanmis sayilir).
 */
export async function assertChangeNoteTx(tx, pid, entityType, entityId, note, opts = {}) {
  if (note || opts.proposalId) return;
  const rows = await tx.$queryRaw`SELECT "changeNoteRequired" FROM "Project" WHERE "id" = ${pid}`;
  const policy = rows[0]?.changeNoteRequired || 'never';
  if (policy === 'never') return;
  if (policy === 'always')
    throw bad('Bu projede içerik değişikliği için değişiklik notu zorunludur.', 400, 'CHANGE_NOTE_REQUIRED', {
      policy,
    });
  const code = await inApprovedDocument(tx, entityType, entityId);
  if (code)
    throw bad(`Onaylı belgedeki (${code}) değişiklik için değişiklik notu zorunludur.`, 400, 'CHANGE_NOTE_REQUIRED', {
      policy,
      documentCode: code,
    });
}
