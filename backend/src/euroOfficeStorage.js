import { createHash } from 'node:crypto';
import { readZipEntries } from './zipUtil.js';

export const MAX_OFFICE_BYTES = 20 * 1024 * 1024;
export const officeHash = (bytes) => createHash('sha256').update(bytes).digest('hex');
// `reason` is a fixed rule name for the server log. It never carries file content.
const invalid = (reason = 'package') =>
  Object.assign(new Error('DOCX dosyası okunamadı veya desteklenmeyen etkin içerik taşıyor.'), {
    status: 422,
    code: 'EURO_INVALID_DOCX',
    reason,
  });

// The editor may return only a real, bounded Word document, never a macro, an
// executable attachment, or a ZIP with conflicting paths. Do not convert it.
export function validateOfficeFile(bytes) {
  try {
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw invalid();
    if (bytes.length > MAX_OFFICE_BYTES) throw invalid('size');
    const names = new Set();
    let main = false,
      types = false;
    for (const item of readZipEntries(bytes, { maxEntries: 4096 })) {
      const name = item.name.toLowerCase();
      if (item.encrypted || names.has(name) || /(?:^xl[\\/]|vbaproject|activex\/|embeddings\/|\.exe$)/.test(name))
        throw invalid('part');
      names.add(name);
      const part = item.read();
      if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue;
      const xml = part.toString('utf8');
      if (/<!DOCTYPE|<!ENTITY|\0/i.test(xml)) throw invalid('xml');
      if (name === 'word/document.xml') main = /<(?:\w+:)?document\b/.test(xml) && /<(?:\w+:)?body\b/.test(xml);
      if (name === '[content_types].xml')
        types =
          xml.includes('application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml') &&
          !/macroEnabled|vbaProject|spreadsheetml\.sheet\.main/i.test(xml);
    }
    if (!main || !types || !names.has('_rels/.rels')) throw invalid('structure');
    return bytes;
  } catch (error) {
    throw error?.code === 'EURO_INVALID_DOCX' ? error : invalid();
  }
}

// A rejected editor save may be the author's only copy. This only recognizes a
// readable package of the expected kind. It is not a safety check.
export function isOfficePackage(bytes, format) {
  const main = format === 'xlsx' ? 'xl/workbook.xml' : 'word/document.xml';
  try {
    if (!Buffer.isBuffer(bytes) || bytes.length > MAX_OFFICE_BYTES) return false;
    const entry = readZipEntries(bytes, { maxEntries: 4096 }).find((item) => item.name === main);
    return Boolean(entry && !entry.encrypted && entry.read().length);
  } catch {
    return false;
  }
}

// Spreadsheet inspection can run a worker. Keep the Word-only validation path
// synchronous for existing importers and return the exact, unmodified buffer.
export async function validateOfficeBytes(bytes, format, lang = 'tr') {
  if (format == null || format === 'docx') return validateOfficeFile(bytes);
  if (format !== 'xlsx') throw officeFileMismatch(lang);
  const { validateSpreadsheet } = await import('./freeSpreadsheet.js');
  await validateSpreadsheet(bytes, lang);
  return bytes;
}

export function officeFileMismatch(lang) {
  const message =
    lang === 'en'
      ? 'The file does not match the saved document version.'
      : 'Dosya, kayıtlı doküman sürümüyle eşleşmiyor.';
  return Object.assign(new Error(message), { status: 409, code: 'EURO_OFFICE_FILE_MISMATCH' });
}

// Callers must first authorize the live document or its signed snapshot.
export async function readOfficeBytes(db, projectId, documentId, hash, lang = 'tr') {
  const file = await db.euroOfficeFile.findUnique({
    where: { projectId_documentId_hash: { projectId, documentId, hash } },
    select: { content: true },
  });
  if (!file || officeHash(file.content) !== hash) {
    const message =
      lang === 'en' ? 'The stored document version could not be verified.' : 'Saklanan doküman sürümü doğrulanamadı.';
    throw Object.assign(new Error(message), { status: 409, code: 'EURO_FILE_UNAVAILABLE' });
  }
  return Buffer.from(file.content);
}
