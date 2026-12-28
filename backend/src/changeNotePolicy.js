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
//
//  Gözden geçirme kuralı (43 ve 50): Doküman bir kez gözden geçirmeye gönderildiyse her ekleme,
//  değiştirme, taşıma, dönüştürme ve silme gerekçe ister. Proje politikasından bağımsızdır, geri
//  çekme ve yeni sürüm sonrasında da geçerlidir. Tek ölçüt documentSubmittedTx'tir, başka yerde
//  ikinci koşul yazılmaz. Kural, işlemde `gitsis.reason_rule = '1'` yazılıysa çalışır. Aynı değer
//  veritabanı kapısını da açar (20261226100000_reason_gate).
// ============================================================================
import { isMeaningfulReason, scopeReason } from './reason.js';

export const CHANGE_NOTE_POLICIES = ['never', 'approved_documents', 'always'];

const bad = (message, status, code, extra) =>
  Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });

/** Öğenin durduğu doküman. Ham SQL, gizlilikten bağımsız varlık sorusu. */
async function placementOf(tx, entityType, entityId) {
  const rows =
    entityType === 'documentNode'
      ? await tx.$queryRaw`SELECT d."id", d."status", d."code"
          FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId" WHERE n."id" = ${entityId} LIMIT 1`
      : entityType === 'requirement'
        ? await tx.$queryRaw`SELECT d."id", d."status", d."code"
            FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId"
            WHERE n."requirementId" = ${entityId} LIMIT 1`
        : await tx.$queryRaw`SELECT d."id", d."status", d."code"
            FROM "DocumentNode" n JOIN "Document" d ON d."id" = n."documentId"
            WHERE n."testCaseId" = ${entityId} LIMIT 1`;
  return rows[0] ?? null;
}

/**
 * Süreçteki alan, eski akışta onay turu veya onay. Elle onaylanıp yeniden açılan dokümanda onay alanı
 * boşalır, tur da yoktur. Geriye yalnız silinemeyen DOCUMENT_REOPEN kaydı kalır ve onaydan sonra
 * yazıldığı için gönderimi kanıtlar. Kişi adı ve tarih dışarı çıkmaz.
 */
async function submissionOf(tx, documentId) {
  const [row] = await tx.$queryRaw`
    SELECT d."ownerId",
           (q."submittedAt" IS NOT NULL OR d."status" = 'approved' OR d."approvalCompletedAt" IS NOT NULL
             OR EXISTS (SELECT 1 FROM "DocumentApprovalRound" r WHERE r."documentId" = d."id")
             OR EXISTS (SELECT 1 FROM "AuditLog" a WHERE a."projectId" = d."projectId" AND a."entityId" = d."id"
                          AND a."action" = 'DOCUMENT_REOPEN')) AS "submitted"
      FROM "Document" d LEFT JOIN "QdmsProcess" q ON q."documentId" = d."id"
     WHERE d."id" = ${documentId}`;
  return row ?? null;
}

/** Doküman gözden geçirmeye en az bir kez gönderildi mi? Yalnız katılımcı seçmek gönderim sayılmaz. */
export async function documentSubmittedTx(tx, documentId) {
  return Boolean((await submissionOf(tx, documentId))?.submitted);
}

/**
 * Silmede gerekçe zorunlu mu? Yalnız kişinin kendi, hiç gönderilmemiş dokümanında zorunlu değildir.
 * Dokümansız madde (null), başkasının dokümanı ve bulunamayan doküman gerekçe ister. Toplu silmede
 * bir tanesi istiyorsa hepsi için tek gerekçe istenir. Kalıcı silme bu işlevi çağırmaz, hep ister.
 */
export async function removalReasonRequiredTx(tx, documentIds, userId) {
  const ids = [...new Set([documentIds].flat())];
  if (!userId || !ids.length) return true;
  for (const id of ids) {
    const state = id ? await submissionOf(tx, id) : null;
    if (!state || state.submitted || state.ownerId !== userId) return true;
  }
  return false;
}

const reviewReasonRequired = () =>
  bad('Doküman gözden geçirmeye gönderildi. Değişikliğin nedenini yazın.', 400, 'CHANGE_NOTE_REQUIRED', {
    policy: 'review',
  });

/**
 * Tek bir öğeye bağlı olmayan değişiklikler için (düğüm ekleme, taşıma, doküman bilgisi, ofis kaydı).
 * Süreci olan dokümanda aynı kuralı veritabanı da uygular, eski akışta kural yalnız buradadır.
 */
export async function assertReviewReasonTx(tx, documentIds, note = null) {
  const ids = [...new Set([documentIds].flat().filter(Boolean))];
  if (!ids.length || isMeaningfulReason(note) || scopeReason()) return;
  const [rule] = await tx.$queryRaw`SELECT current_setting('gitsis.reason_rule', true) = '1' AS "active"`;
  if (!rule?.active) return;
  for (const id of ids) if (await documentSubmittedTx(tx, id)) throw reviewReasonRequired();
}

/**
 * Icerik degisikliginde politika denetimi (guncellemenin transaction'inda).
 * opts.proposalId verilmisse proje politikasi icin not oneriden gelir (her zaman saglanmis sayilir).
 * Gözden geçirme kuralında öneri numarası gerekçe yerine geçmez, yazılmış bir metin gerekir.
 */
export async function assertChangeNoteTx(tx, pid, entityType, entityId, note, opts = {}) {
  if (isMeaningfulReason(note) || scopeReason()) return;
  const [project] = await tx.$queryRaw`
    SELECT "changeNoteRequired" AS "policy", current_setting('gitsis.reason_rule', true) = '1' AS "reviewRule"
      FROM "Project" WHERE "id" = ${pid}`;
  const policy = note || opts.proposalId ? 'never' : project?.policy || 'never';
  if (policy === 'never' && !project?.reviewRule) return;
  const placed = await placementOf(tx, entityType, entityId);
  if (project.reviewRule && placed && (await documentSubmittedTx(tx, placed.id))) throw reviewReasonRequired();
  if (policy === 'always')
    throw bad('Bu projede içerik değişikliği için değişiklik notu zorunludur.', 400, 'CHANGE_NOTE_REQUIRED', {
      policy,
    });
  if (policy === 'approved_documents' && placed?.status === 'approved')
    throw bad(
      `Onaylı belgedeki (${placed.code}) değişiklik için değişiklik notu zorunludur.`,
      400,
      'CHANGE_NOTE_REQUIRED',
      { policy, documentCode: placed.code },
    );
}
