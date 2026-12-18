import path from 'node:path';
import { readZipEntries, isZip } from './zipUtil.js';
import { docxRaster } from './docxSafePackage.js';
import { richTextLimits } from './sanitize.js';

const MB = 1024 * 1024;
const MAX_XML = 32 * MB;
const MAX_MEDIA = 24 * MB;
const failure = (message, status = 400, code = 'REQIF_ARCHIVE_INVALID') =>
  Object.assign(new Error(message), { status, code });
const invalid = () => failure('ReqIFZ dizini veya dosya yolu geçersiz. Arşivi yeniden oluşturun.');
const limit = () => failure('ReqIF boyut veya içerik sınırı aşıldı. Modülleri ayrı aktarın.', 413, 'EXTRACT_LIMIT');
const mediaError = () =>
  failure(
    'Görsel bulunamadı veya güvenli değil. Arşivdeki PNG/JPEG dosyalarını ve yolları denetleyin.',
    400,
    'REQIF_MEDIA_INVALID',
  );

// zipUtil veriyi açarken gerçek boyutu ve CRC'yi denetler. Burada ayrıca yerel başlık ile
// merkez dizin uyumunu ve çakışan veri aralıklarını açma işleminden önce denetle.
function checkDirectory(buf, entries) {
  let end = buf.length - 22;
  while (end >= Math.max(0, buf.length - 65557) && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (
    end < 0 ||
    end + 22 + buf.readUInt16LE(end + 20) !== buf.length ||
    buf.readUInt32LE(end + 4) !== 0 ||
    buf.readUInt16LE(end + 8) !== entries.length
  )
    throw invalid();
  const start = buf.readUInt32LE(end + 16);
  if (start + buf.readUInt32LE(end + 12) !== end) throw invalid();
  let cd = start;
  const spans = [];
  for (const entry of entries) {
    const off = buf.readUInt32LE(cd + 42);
    const len = buf.readUInt16LE(cd + 28);
    const method = buf.readUInt16LE(cd + 10);
    const flags = buf.readUInt16LE(cd + 8);
    if (
      entry.encrypted ||
      ![0, 8].includes(method) ||
      off + 30 > start ||
      buf.readUInt32LE(off) !== 0x04034b50 ||
      buf.readUInt16LE(off + 6) !== flags ||
      buf.readUInt16LE(off + 8) !== method ||
      buf.readUInt16LE(off + 26) !== len ||
      !buf.subarray(cd + 46, cd + 46 + len).equals(buf.subarray(off + 30, off + 30 + len)) ||
      (!(flags & 8) && !buf.subarray(cd + 16, cd + 28).equals(buf.subarray(off + 14, off + 26)))
    )
      throw invalid();
    const stop = off + 30 + len + buf.readUInt16LE(off + 28) + buf.readUInt32LE(cd + 20);
    if (stop > start) throw invalid();
    spans.push([off, stop]);
    cd += 46 + len + buf.readUInt16LE(cd + 30) + buf.readUInt16LE(cd + 32);
  }
  if (cd !== end) throw invalid();
  spans.sort((a, b) => a[0] - b[0]);
  if (spans.some(([off], i) => i && off < spans[i - 1][1])) throw invalid();
}

export function inspectReqifPackage({ originalname, buffer }) {
  const zipped = /\.reqifz$/i.test(originalname);
  if (zipped !== isZip(buffer)) throw failure('Dosya uzantısı içerikle uyuşmuyor. ZIP arşivi için .reqifz seçin.');
  const files = new Map();
  if (!zipped) {
    if (buffer.length > MAX_XML) throw limit();
    return { files, directory: '', attachments: 0 };
  }
  let entries;
  try {
    entries = readZipEntries(buffer, { maxEntries: 2048 });
    checkDirectory(buffer, entries);
  } catch (e) {
    if (e.status === 413) throw limit();
    throw invalid();
  }
  const seen = new Set();
  for (const e of entries) {
    const key = e.name.normalize('NFC').toLowerCase().replace(/\/$/, '');
    if (
      !key ||
      key.length > 1024 ||
      seen.has(key) ||
      /[\\:\uFFFD]/.test(key) ||
      key.split('/').some((s) => !s || s === '.' || s === '..')
    )
      throw invalid();
    seen.add(key);
    if (!e.name.endsWith('/') && !/(^|\/)(__MACOSX\/|\._)/.test(e.name)) files.set(e.name, e);
  }
  const names = [...files.keys()];
  const reqifs = names.filter((n) => /\.reqif$/i.test(n));
  const candidates = reqifs.length ? reqifs : names.filter((n) => /\.xml$/i.test(n));
  if (candidates.length > 1) throw failure('Arşivde birden fazla ReqIF adayı var. Modülleri ayrı yükleyin.');
  if (!candidates.length) throw failure('Arşivde ReqIF belgesi bulunamadı.');
  const [root] = candidates;
  if (files.get(root).size > MAX_XML) throw limit();
  files.delete(root);
  return { files, directory: path.posix.dirname(root), attachments: files.size };
}

export function readReqifImage(entry) {
  if (!entry) throw mediaError();
  const max = Math.min(5 * MB, richTextLimits().maxInlineImageBytes);
  if (entry.size > max) throw limit();
  try {
    const data = entry.read(Math.max(1, entry.size));
    const info = docxRaster(data);
    if (info && (info.ext === 'png' ? /\.png$/i : /\.jpe?g$/i).test(entry.name))
      return { data, ext: info.ext === 'png' ? '.png' : '.jpg', mimeType: 'image/' + info.ext };
  } catch (e) {
    if (e.status === 413) throw limit();
  }
  throw mediaError();
}

// Ayrıştırıcının yalnız bu belge için ürettiği işaretleri tam yol ile çöz.
// Aynı adla başka klasöre, harici bir konuma veya yerel dosya sistemine geri düşme.
export function embedReqifMedia(parsed, pkg) {
  const byToken = new Map(parsed.media || []);
  const used = new Map();
  let bytes = 0;
  let count = 0;
  const replace = (html) =>
    html.replace(/data-reqif-image="([a-f0-9-]{36})"/g, (_, token) => {
      let src;
      try {
        src = decodeURIComponent(byToken.get(token) || '');
      } catch {
        throw mediaError();
      }
      if (!src || /[\\:?#\0]/.test(src) || src.startsWith('/') || src.split('/').includes('..')) throw mediaError();
      const name = path.posix.join(pkg.directory, src);
      if (!used.has(name)) {
        const { data, mimeType } = readReqifImage(pkg.files.get(name));
        used.set(name, 'src="data:' + mimeType + ';base64,' + data.toString('base64') + '"');
      }
      const value = used.get(name);
      bytes += value.length;
      if (bytes > MAX_MEDIA) throw limit();
      return value;
    });
  if (byToken.size) {
    for (const row of parsed.requirements) {
      for (const field of row.fields || []) {
        if (!field.value.includes('data-reqif-image=')) continue;
        count += (field.value.match(/data-reqif-image=/g) || []).length;
        field.value = replace(field.value);
      }
      row.description = replace(row.description);
      for (const [k, v] of Object.entries(row.customAttributes))
        if (typeof v === 'string' && v.includes('data-reqif-image=')) row.customAttributes[k] = replace(v);
    }
  }
  return { embedded: count, files: used.size, unused: pkg.attachments - used.size };
}
