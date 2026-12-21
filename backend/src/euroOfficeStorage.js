import { createHash } from 'node:crypto';
import { readZipEntries } from './zipUtil.js';

export const MAX_OFFICE_BYTES = 20 * 1024 * 1024;
export const officeHash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const invalid = () =>
  Object.assign(new Error('DOCX dosyası okunamadı veya desteklenmeyen etkin içerik taşıyor.'), {
    status: 422,
    code: 'EURO_INVALID_DOCX',
  });

// The editor may return only a real, bounded Word document, never a macro, an
// executable attachment, or a ZIP with conflicting paths. Do not convert it.
export function validateOfficeFile(bytes) {
  try {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_OFFICE_BYTES) throw invalid();
    const names = new Set();
    let main = false,
      types = false;
    for (const item of readZipEntries(bytes, { maxEntries: 4096 })) {
      const name = item.name.toLowerCase();
      if (item.encrypted || names.has(name) || /(?:^xl[\\/]|vbaproject|activex\/|embeddings\/|\.exe$)/.test(name))
        throw invalid();
      names.add(name);
      const part = item.read();
      if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue;
      const xml = part.toString('utf8');
      if (/<!DOCTYPE|<!ENTITY|\0/i.test(xml)) throw invalid();
      if (name === 'word/document.xml') main = /<(?:\w+:)?document\b/.test(xml) && /<(?:\w+:)?body\b/.test(xml);
      if (name === '[content_types].xml')
        types =
          xml.includes('application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml') &&
          !/macroEnabled|vbaProject|spreadsheetml\.sheet\.main/i.test(xml);
    }
    if (!main || !types || !names.has('_rels/.rels')) throw invalid();
    return bytes;
  } catch {
    throw invalid();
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
