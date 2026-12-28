// Gereksinim listesinden (Excel, CSV) yeni dokuman. Adimlar ingestion.js commitNew ile aynidir: dokumana ozel tur,
// kod, derece, CMS numarasi ve denetim satiri ayni islemde yazilir.
import { actorOf, audit, bad, DEFAULT_DOCUMENT_VERSION_LABEL, optString, prisma } from './chainCommon.js';
import { consumeCmsNumber, prepareCmsNumber } from './cmsNumbers.js';
import { documentClassFor } from './documentClassification.js';
import { permits, userPermissions } from './permissions.js';
import { shortCodeFromTitle } from './shortCode.js';

const TITLE_MAX = 300;
const FIELDS = ['title', 'clearanceLevel', 'code', 'documentNumber', 'cmsRequestId'];

/** Istekteki `newDocument` nesnesi. Bilinmeyen alan reddedilir. */
export function newDocumentInput(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !FIELDS.includes(key)))
    throw bad('Yeni doküman bilgisi geçersiz.', 400, 'INVALID_FIELD');
  optString(value.title, 'Doküman adı', TITLE_MAX);
  return value;
}

/** CMS yaniti islem acilmadan once alinir; sonuc createImportDocumentTx icinde yeniden dogrulanir. */
export async function prepareImportDocument(req, input) {
  const level = await documentClassFor(prisma, req.params.pid, input.clearanceLevel);
  const { documentNumber, cmsRequestId } = input;
  return prepareCmsNumber({ params: req.params, auth: req.auth, body: { documentNumber, cmsRequestId } }, level);
}

/** Cagiranin isleminde, kilitten ve yetki yenilemesinden sonra calisir. */
export async function createImportDocumentTx(tx, req, pid, { title, clearanceLevel, code: given, cmsProof, fileName }) {
  // requirementImport.js ile ayni: dairesel yukleme olmasin diye islev icinde alinir.
  const { createCustomDocumentTypeTx, registerCode, resolveCode } = await import('./specDocuments.js');
  const actor = actorOf(req);
  if (!permits(await userPermissions(tx, req), 'manage_documents'))
    throw bad('Doküman oluşturma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  const name = optString(title, 'Doküman adı', TITLE_MAX);
  if (!name) throw bad('Doküman adını yazın.', 400, 'INVALID_FIELD');
  const level = await documentClassFor(tx, pid, clearanceLevel);
  const type = await createCustomDocumentTypeTx(
    tx,
    pid,
    { name: name.slice(0, 120), shortCode: shortCodeFromTitle(name), content: 'requirement' },
    actor,
  );
  const code = await resolveCode(tx, pid, given, type, null);
  if (cmsProof?.requestId && level !== cmsProof.level)
    throw bad('Gizlilik derecesi değişti. Doküman numarasını yeniden doğrulayın.', 409, 'CMS_ALLOCATION_REQUIRED');
  const numbering = await consumeCmsNumber(tx, req, cmsProof);
  const doc = await tx.document.create({
    data: {
      projectId: pid,
      typeKey: type.key,
      ...numbering,
      code,
      title: name,
      versionLabel: DEFAULT_DOCUMENT_VERSION_LABEL,
      clearanceLevel: level,
      ownerId: actor,
      createdBy: actor,
      description: fileName ? `Kaynak: ${fileName}` : '',
    },
  });
  await registerCode(tx, pid, code);
  await audit(tx, pid, {
    action: 'DOCUMENT_CREATE',
    entityType: 'spec-document',
    entityId: doc.id,
    textId: doc.code,
    actor,
    message: `Tablodan doküman oluşturuldu: ${doc.code} "${doc.title}"${fileName ? ` (${fileName})` : ''}.`,
  });
  return { doc, type };
}
