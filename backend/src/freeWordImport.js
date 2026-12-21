import { parentPort, Worker, workerData } from 'node:worker_threads';
import { openDocxParts } from './docxSafePackage.js';
import { MAX_OFFICE_BYTES, officeHash, validateOfficeFile } from './euroOfficeStorage.js';
import { inspectTemplateParts } from './wordTemplateSafety.js';

const invalid = (en) =>
  Object.assign(
    new Error(
      en
        ? 'The DOCX file is unreadable or contains unsupported active content.'
        : 'DOCX dosyası okunamadı veya desteklenmeyen etkin içerik taşıyor.',
    ),
    { status: 422, code: 'EURO_INVALID_DOCX' },
  );
const limit = (en) =>
  Object.assign(
    new Error(
      en ? 'The Word document exceeds the size or structure limit.' : 'Word dosyası boyut veya yapı sınırını aşıyor.',
    ),
    { status: 413, code: 'EXTRACT_LIMIT' },
  );

// Use the same archive, XML and relationship checks as the Word readers. Text
// in double braces is ordinary document content here. Never render a template,
// extract headings or rewrite the package, including its headers and watermark.
function inspect(bytes) {
  const { byName, readSourceXml } = openDocxParts(bytes);
  validateOfficeFile(bytes);
  const names = [...byName.keys()];
  if (
    !byName.has('word/document.xml') ||
    !byName.has('_rels/.rels') ||
    names.some((name) => name.length > 512 || /[:\uFFFD]|\/\/|%(?:2e|2f|5c)/i.test(name))
  )
    throw invalid();
  const report = { errors: [], warnings: [] };
  inspectTemplateParts({ names, has: (name) => byName.has(name), text: readSourceXml }, report, () => ({}));
  if (report.errors.length || report.isTemplateFile !== false) throw invalid();
  return officeHash(bytes);
}

if (workerData?.freeWordImport) {
  try {
    const { buffer, byteOffset, byteLength } = workerData.buffer;
    parentPort.postMessage({ hash: inspect(Buffer.from(buffer, byteOffset, byteLength)) });
  } catch (error) {
    parentPort.postMessage({ limit: error.status === 413 });
  }
}

// Parse untrusted OOXML outside the request thread and before taking the
// project lock. Only the digest comes back. Store the original upload buffer.
export async function prepareFreeWord(file, lang) {
  const en = lang === 'en';
  if (!/\.docx$/i.test(file.originalname || ''))
    throw Object.assign(new Error(en ? 'Only DOCX files are supported.' : 'Yalnızca DOCX dosyası yüklenebilir.'), {
      status: 415,
      code: 'INVALID_FILE_TYPE',
    });
  const content = file.buffer;
  if (!content?.length) throw invalid(en);
  if (content.length > MAX_OFFICE_BYTES) throw limit(en);
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { freeWordImport: true, buffer: content },
    resourceLimits: { maxOldGenerationSizeMb: 384 },
  });
  let timer;
  try {
    const result = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(limit(en)), 30000);
      worker.once('message', resolve);
      worker.once('error', (err) => reject(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? limit(en) : invalid(en)));
      worker.once('exit', () => reject(invalid(en)));
    });
    if (result.limit) throw limit(en);
    if (!result.hash) throw invalid(en);
    return { content, hash: result.hash };
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
