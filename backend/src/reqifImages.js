import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { collectRichRefs, resolveFiles, loadRichContext, richImageMaxBytes } from './richRefs.js';
import { readReqifImage } from './reqifPackage.js';
import { assertPermission, permits } from './permissions.js';
import { docxRaster } from './docxSafePackage.js';
import { richTextLimits } from './sanitize.js';
import { TAD_RICH, itemRichHtml, tadHtml, tadRichFields } from './tadRich.js';

const MB = 1024 * 1024;
const limit = () =>
  Object.assign(new Error('Görsel sınırı aşıldı. Modülleri ayrı aktarın.'), {
    status: 413,
    code: 'EXTRACT_LIMIT',
  });
const invalid = () =>
  Object.assign(new Error('Görsel bulunamadı veya eşleşmiyor. Görselleri içeren ReqIFZ kullanın.'), {
    status: 400,
    code: 'REQIF_MEDIA_INVALID',
  });
const digest = (data) => createHash('sha256').update(data).digest('hex');
// Yalnız temizlenmiş img etiketlerini işle. Metin içinde geçen bir HTML örneği
// kitaplık dosyasının pakete eklenmesini veya oluşturulmasını tetiklemesin.
function imageTags(html, replace) {
  return String(html || '').replace(/<img\b[^<>]*>/gi, (tag) =>
    tag.replace(/\bdata-file-id="([0-9a-f-]{36})"/gi, (attr, id) => replace(attr, id.toLowerCase())),
  );
}

function imageIds(html) {
  const ids = new Set();
  imageTags(html, (attr, id) => {
    ids.add(id);
    return attr;
  });
  return ids;
}

export async function resolveReqifImages(db, pid, ids) {
  if (ids.size > 512) throw limit();
  const meta = await resolveFiles(db, pid, ids);
  const maxBytes = Math.min(5 * MB, richImageMaxBytes());
  let bytes = 0;
  for (const f of meta.values()) {
    bytes += f.size;
    if (f.size > maxBytes || bytes > 24 * MB) throw limit();
  }
  const files = await resolveFiles(db, pid, meta.keys(), { withData: true });
  if (files.size !== meta.size) throw invalid();
  for (const [id, file] of files) {
    const original = meta.get(id);
    if (
      !original ||
      file.data.length !== original.size ||
      file.ext !== original.ext ||
      file.clearanceLevel !== original.clearanceLevel
    )
      throw invalid();
  }
  return files;
}

// İçerikteki görünmeyen bir kitaplık kimliğini veya eksik bir resmi dışarı taşımayı reddet.
// Düz XML'de resmi satır içinde, DOORS paketinde arşiv içi göreli yolla taşı.
// `imagePaths` verilirse satırlar değişmez, görselin dosyadaki yeri bu haritaya yazılır.
export async function packageReqifImages(db, pid, rows, { zipped, perms, imagePaths } = {}) {
  const htmls = rows.flatMap((row) => itemRichHtml(row));
  const refs = collectRichRefs(htmls);
  const ids = new Set();
  for (const html of htmls) for (const id of imageIds(html)) ids.add(id);
  refs.fileIds = ids;
  const referenceCount = refs.itemIds.size + refs.docIds.size + refs.nodeIds.size;
  if (referenceCount > 5000 || ids.size > 512) throw limit();
  if ((referenceCount || ids.size) && !permits(perms, 'read'))
    throw Object.assign(new Error('İç atıfları veya görselleri okuma yetkiniz yok.'), {
      status: 403,
      code: 'PERMISSION_DENIED',
    });
  if (referenceCount) {
    const ctx = await loadRichContext(db, pid, refs, perms, { withFiles: false });
    if (
      ctx.refs.items.size !== refs.itemIds.size ||
      ctx.refs.docs.size !== refs.docIds.size ||
      ctx.refs.nodes.size !== refs.nodeIds.size
    )
      throw Object.assign(new Error('Erişilemeyen iç atıflar var. Çıktı kapsamını denetleyin.'), {
        status: 409,
        code: 'INVALID_FORMAT',
      });
  }
  if (!ids.size) return [];
  const files = await resolveReqifImages(db, pid, ids);
  if (files.size !== ids.size) throw invalid();
  const replacements = imagePaths ?? new Map();
  const entries = [];
  const { maxChars, maxInlineImageBytes } = richTextLimits();
  for (const [id, f] of files) {
    if (!zipped && f.data.length > maxInlineImageBytes) throw limit();
    const info = docxRaster(f.data);
    if (!info || info.ext !== (f.ext === '.png' ? 'png' : 'jpeg')) throw invalid();
    const name = `files/${id}${f.ext === '.png' ? '.png' : '.jpg'}`;
    if (zipped) entries.push({ name, data: f.data });
    replacements.set(id, zipped ? name : `data:image/${info.ext};base64,${f.data.toString('base64')}`);
  }
  let chars = 0;
  for (const row of rows) {
    for (const html of itemRichHtml(row)) {
      if (!html) continue;
      const written = imageTags(html, (attr, key) => {
        if (!files.has(key) || files.get(key).clearanceLevel > row.clearanceLevel) throw invalid();
        if (zipped) return attr;
        const src = replacements.get(key);
        chars += src.length;
        if (chars > 24 * MB) throw limit();
        return imagePaths ? attr : `src="${src}"`;
      });
      if (!zipped && written.length > maxChars) throw limit();
      if (!imagePaths && html === row.description) row.description = written;
    }
  }
  return entries;
}

// Düz .reqif kitaplık görselini metnin içinde taşır. Onu arşivdeki dosya gibi sunar,
// böylece iki biçim aynı yoldan bağlanır.
export function attachInlineImages(parsed, pkg) {
  const read = (html) =>
    html.replace(/<img\b[^<>]*\sdata-reqif-file="([0-9a-f-]{36})"[^<>]*>/g, (tag, id) => {
      const [src, type, data] = /\ssrc="data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)"/.exec(tag) || [];
      if (!src) return tag;
      const name = posix.join(pkg.directory, 'files', id + (type === 'png' ? '.png' : '.jpg'));
      if (!pkg.files.has(name)) {
        const image = Buffer.from(data, 'base64');
        pkg.files.set(name, { name, size: image.length, read: () => image });
      }
      return tag.replace(src, '').replace(' data-reqif-file=', ' data-file-id=');
    });
  for (const row of parsed.requirements) {
    row.description = read(row.description);
    for (const [key, value] of Object.entries(row.customAttributes))
      if (typeof value === 'string') row.customAttributes[key] = read(value);
  }
}

// Görsel taşıyan alanlar: açıklama ve dosyadan değişen biçimli test alanları.
function* pictureFields({ data, existing }) {
  yield { html: data.description, old: existing?.description, set: (html) => (data.description = html) };
  for (const { owner, key, html, old } of tadRichFields({ attributes: data.attributes }, existing))
    if (owner[key] !== old)
      yield { html, old: tadHtml(old), set: (next) => (owner[key] = TAD_RICH + next), testField: true };
}

// Yalnız yazılacak satırların kütüphane görsellerini işle. Önizlemede hiçbir kayıt oluşturma.
// Aynı kaynak kimliği farklı etiketlerde kullanılırsa ayrı kopyalar gerekir.
// Eski dosyalar test alanının görselini taşımaz. Bulunamayan görsel o alandan çıkarılır ve
// `removed` ile bildirilir, açıklamada ise aktarımı durdurur.
export async function bindReqifImages(tx, req, pid, pkg, plan, previewOnly) {
  const refs = new Set();
  const required = new Set();
  const previous = new Set();
  const rows = [];
  for (const p of plan) {
    for (const field of pictureFields(p)) {
      const ids = imageIds(field.html);
      if (!ids.size) continue;
      const old = imageIds(field.old);
      for (const id of ids) {
        refs.add(id);
        if (!field.testField) required.add(id);
      }
      for (const id of old) previous.add(id);
      rows.push({ p, ids, old, field });
    }
  }
  const directory = posix.join(pkg.directory, 'files');
  const entriesOf = (id) =>
    ['.png', '.jpg', '.jpeg'].map((ext) => pkg.files.get(directory + '/' + id + ext)).filter(Boolean);
  // Önkoşul ve adımlar yalnız bilgidir. Görselleri okunmuş sayılır, kitaplığa eklenmez.
  const read = new Set();
  for (const { item } of plan)
    for (const key of ['gitsis_test_preconditions', 'gitsis_test_steps'])
      for (const id of imageIds(item.customAttributes[key])) for (const entry of entriesOf(id)) read.add(entry.name);
  const used = new Set();
  if (!refs.size) return { attached: 0, read: read.size, removed: 0 };
  await assertPermission(tx, req, pid, 'read');
  const visible = await resolveReqifImages(tx, pid, new Set([...refs, ...previous]));
  const hashes = new Map([...visible].map(([id, file]) => [id, digest(file.data)]));
  const sources = new Map();
  const missing = new Set();
  const maxBytes = richImageMaxBytes();
  let bytes = 0;
  for (const id of refs) {
    // Yalnız ReqIF belgesinin kendi klasöründeki eki bağla.
    const entries = entriesOf(id);
    if (entries.length > 1 || (!entries.length && !visible.has(id) && required.has(id))) throw invalid();
    if (!entries.length) {
      if (!visible.has(id)) missing.add(id);
      continue;
    }
    const image = readReqifImage(entries[0]);
    bytes += image.data.length;
    if (image.data.length > maxBytes || bytes > 24 * MB) throw limit();
    used.add(entries[0].name);
    read.add(entries[0].name);
    const hash = digest(image.data);
    if (hashes.has(id) && hashes.get(id) !== hash) throw invalid();
    sources.set(id, { ...image, hash });
  }
  const linked = new Map();
  let written = 0;
  let removed = 0;
  for (const { p, ids, old, field } of rows) {
    const clearanceLevel = p.existing?.clearanceLevel ?? p.clearance;
    const previousByHash = new Map(
      [...old].filter((id) => visible.get(id)?.clearanceLevel === clearanceLevel).map((id) => [hashes.get(id), id]),
    );
    const map = new Map();
    const drop = new Set();
    for (const id of ids) {
      if (missing.has(id)) {
        drop.add(id);
        continue;
      }
      if (visible.has(id)) {
        if (visible.get(id).clearanceLevel <= clearanceLevel) continue;
        if (!field.testField) throw invalid();
        drop.add(id);
        continue;
      }
      const { data, ext, mimeType, hash } = sources.get(id);
      const key = clearanceLevel + '-' + hash;
      let localId = linked.get(key) || previousByHash.get(hash);
      if (!localId) {
        await assertPermission(tx, req, pid, 'write');
        written += data.length;
        if (written > 24 * MB) throw limit();
        localId = previewOnly
          ? id
          : (
              await tx.projectDocument.create({
                data: {
                  projectId: pid,
                  fileName: 'reqifz-' + id + ext,
                  ext,
                  mimeType,
                  size: data.length,
                  description: 'ReqIFZ içe aktarımından görsel',
                  uploadedBy: req.auth.userId,
                  content: data,
                  extractedText: '',
                  textStatus: 'unsupported',
                  clearanceLevel,
                },
                select: { id: true },
              })
            ).id;
      }
      linked.set(key, localId);
      map.set(id, localId);
    }
    const kept = field.html.replace(/<img\b[^<>]*>/gi, (tag) => {
      if (![...imageIds(tag)].some((id) => drop.has(id))) return tag;
      removed++;
      return '';
    });
    field.set(imageTags(kept, (attr, id) => (map.has(id) ? 'data-file-id="' + map.get(id) + '"' : attr)));
  }
  return { attached: used.size, read: read.size, removed };
}
