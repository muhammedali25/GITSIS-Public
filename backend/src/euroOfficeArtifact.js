import { assertClearance } from './access.js';
import { officeFileMismatch, readOfficeBytes } from './euroOfficeStorage.js';

const conflict = (message, code) => Object.assign(new Error(message), { status: 409, code });

// A spreadsheet with a missing revision must never fall through to a generated table.
export const isNativeOffice = (doc) => doc?.euroOfficeHash != null || doc?.euroOfficeFormat != null;

// Only a missing format means legacy DOCX. Always use the selected revision,
// including for old snapshots whose live document has since changed.
function storedFormat(format, lang) {
  if (format == null) return 'docx';
  if (format === 'xlsx') return format;
  throw officeFileMismatch(lang);
}

export function assertOfficeExport({ format = 'docx', officeFormat, template, templateId, roundTrip, lang } = {}) {
  const native = storedFormat(officeFormat, lang);
  const label = native.toUpperCase();
  const en = lang === 'en';
  if (roundTrip)
    throw conflict(
      en
        ? `Round-trip editing is unavailable. Download the original ${label} file.`
        : `Bu dokümanda gidiş-dönüş desteklenmiyor. Özgün ${label} dosyasını indirin.`,
      'EURO_OFFICE_ROUNDTRIP_UNSUPPORTED',
    );
  if (format !== native)
    throw conflict(
      en
        ? `This document is available only in its original ${label} format.`
        : `Bu doküman yalnızca özgün ${label} biçiminde indirilebilir.`,
      'EURO_OFFICE_FORMAT_UNSUPPORTED',
    );
  if (templateId || (template && !['auto', 'none'].includes(template)))
    throw conflict(
      en
        ? `Remove the export template to download the original ${label} file.`
        : `Özgün ${label} dosyasını indirmek için çıktı şablonu seçimini kaldırın.`,
      'EURO_OFFICE_TEMPLATE_UNSUPPORTED',
    );
  return native;
}

export function assertOfficeRestoreAllowed(documents, lang = 'tr') {
  for (const doc of documents)
    if (isNativeOffice(doc))
      throw conflict(
        lang === 'en'
          ? 'Items and headings cannot be restored separately. Download the original file for this version.'
          : 'Bu doküman madde veya başlık bazında geri yüklenemez. İlgili sürümün özgün dosyasını indirin.',
        'EURO_OFFICE_RESTORE_UNSUPPORTED',
      );
}

// Resolve strictly by the selected revision. A lost or damaged file must never fall back to the outline.
export async function readOfficeArtifact(db, projectId, doc, lang = 'tr') {
  assertClearance(doc.clearanceLevel);
  const format = storedFormat(doc.euroOfficeFormat, lang);
  if (!doc.euroOfficeHash || (format === 'xlsx' && doc.euroOfficeSize == null)) throw officeFileMismatch(lang);
  // Storage verifies the digest for this exact project, document and revision.
  const bytes = await readOfficeBytes(db, projectId, doc.id, doc.euroOfficeHash, lang);
  if (!bytes.length || (doc.euroOfficeSize != null && doc.euroOfficeSize !== bytes.length))
    throw officeFileMismatch(lang);
  return bytes;
}
