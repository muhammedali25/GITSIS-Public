// ============================================================================
//  reimport.js — 7a: YENIDEN ICE AKTARMADA FARK (tablo ve ReqIF).
//
//    POST /reimport/spreadsheet/preview | /reimport/spreadsheet/apply   (multipart file: .xlsx/.xls/.csv)
//    POST /reimport/reqif/preview       | /reimport/reqif/apply         (multipart file: .reqif/.reqifz/.xml)
//
//  Alanlar (multipart): matchBy ('text_id' | 'attribute:<anahtar>', vars. text_id),
//    scope (JSON { documentId? , type? } — "dosyada yok" listesinin kapsami),
//    type (yeni satirlarin gereksinim tipi), sheetName?, headerRow?, mapping? (JSON {sutun: hedef}),
//    apply (yalniz apply: JSON { changed: true|[satir], new: true|[satir], missing: 'none'|'trash' }),
//    apply.missing ayrica { ids: [kimlik], reason? } ya da [kimlik] (yalniz secilen satirlar cop kutusuna),
//    abortOnError ('true': engellenen satir varsa hicbir sey yazilmaz), changeNote, reason (missing=trash),
//    changeRequestId (+ extendScope 'true'): degisen satirlar bu talebe bagli yazilir (changeRequestGateTx).
//
//  Kurallar:
//   - On izleme hicbir sey yazmaz: yeni / degisen (alan bazli fark, metinde kelime farki) /
//     degismeyen / dosyada yok, ayrica her satir icin onay kilidi ve duzenleme kilidi bilgisi.
//   - Uygulama NORMAL yollardan: degisenler kilit altinda itemUpdater -> updateRequirementItem
//     (dogrulama, onay kilidi, duzenleme kilidi 423, iyimser surum, gecmis, oy sifirlama, supheli,
//     changeRequiresRequest kapisi) — engellenen satir RAPORLANIR, toplu islem durmaz
//     (abortOnError haric). Yeniler createRequirementTx; "dosyada yok" yalniz acikca secilirse cop kutusuna.
//   - Tum denetim satirlari tek batch kimligi ("[toplu:<kimlik>]") + REIMPORT_APPLY ozet satiri.
// ============================================================================
import express from 'express';
import multer from 'multer';
import { uploadGate } from './uploadGate.js';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { recordImportTx } from './importUndoRecord.js';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  assertPerm,
  authorNameOf,
  createRequirementTx,
  plainText,
  textToHtml,
  normalizePlannedMethod,
} from './chainCommon.js';
import { runXlsxTask } from './xlsxProcess.js';
import { registerTextId, validateClientTextId } from './idGen.js';
import { nextTdk28Ids } from './tdk28.js';
import { proposeColumnRoles, canonicalName, normalizeCellForDef } from './importColumns.js';
import { coerceValue, listDefs, validateAndMergeAttributes } from './attributes.js';
import { cleanRichText } from './sanitize.js';
import { wordDiff } from './wordDiff.js';
import { containsRetainedRich } from './roundTripRich.js';
import { matchRevisions, revisionFingerprint } from './reimportIdentity.js';
import { prepareRichText } from './richRefs.js';
import { withDocxWriteScope } from './docxWriteScope.js';
import { projectArchiveRefusal } from './adminPlus.js';
import { itemUpdater } from './itemUpdaters.js';
import { changeRequestGateTx } from './changeRequests.js';
import { recomputeStatusesBulk } from './cascade.js';
import { bulkBatchStore, batchTag } from './batchContext.js';
import { lockMap } from './editLocks.js';
import { runExtractTask } from './extractWorker.js';
import { currentModel, componentKeyOf } from './dataModel.js';
import { editableRequirementChildrenTx, softDeleteTx } from './softDelete.js';
import { placeItemNodeTx, ensureRulesAfterPlacementTx } from './specDocuments.js';
import { revisionDocumentForWrite, revisionPlacement, revisionPlacementType } from './revisionDocument.js';
import { allowedTypes, userPermissions, permits } from './permissions.js';
import { assertFullProjectClearance, currentClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { logger } from './logger.js';

export const REIMPORT_MAX_ROWS = 5000;
const CHUNK = 500;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 32 * 1024 * 1024, fields: 20, fieldSize: 512 * 1024, files: 1 },
});
const one = (req, res, next) =>
  uploadGate(req, res, () =>
    upload.single('file')(req, res, (err) =>
      err
        ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
            error:
              err.code === 'LIMIT_FILE_SIZE' ? 'Dosya 32 MB boyut sınırını aşıyor.' : 'Dosya yükleme isteği okunamadı.',
            code: err.code === 'LIMIT_FILE_SIZE' ? 'LIMIT_FILE_SIZE' : 'INVALID_UPLOAD',
          })
        : next(),
    ),
  );
const jsonField = (v, label, fallback) => {
  if (v === undefined || v === '') return fallback;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch {
    throw bad(`${label} geçersiz JSON.`, 400, 'INVALID_FIELD');
  }
};

const FIELD_LABEL = {
  title: 'Başlık',
  description: 'Metin',
  field: 'Alan',
  plannedVerificationMethod: 'Doğrulama Yöntemi',
};
const descriptionOf = (kind, value) => cleanRichText(kind === 'spreadsheet' ? textToHtml(value) : value || '');
const limitError = () => bad('Karşılaştırma sınırı aşıldı. Kapsamı daraltın.', 413, 'REIMPORT_LIMIT');
const invalidMapping = () => bad('Sütun hedefleri geçersiz veya yineleniyor.', 400, 'REIMPORT_MAPPING');
/** Okunamayan (tip izni yok) kayitla eslesen satir: kod / baslik / icerik VERILMEZ. */
export const HIDDEN_MATCH_ERROR = 'Bu satır görme yetkiniz olmayan bir kayıtla eşli; içe alınamaz.';

// ---------------------------------------------------------------------------
//  Dosya -> ortak satir modeli
// ---------------------------------------------------------------------------
/** @returns {{ rows: [{row, key, textId, title?, description?, field?, method?, attributes}], columns }} */
async function spreadsheetRows(file, b, defs, matchBy) {
  const meta = JSON.stringify({
    ext: path.extname(file.originalname).toLowerCase(),
    sheetName: b.sheetName,
    headerRow: b.headerRow,
    encoding: b.encoding,
    delimiter: b.delimiter,
    reimport: true,
  });
  if (Buffer.byteLength(meta) > 1024) throw invalidMapping();
  const table = await runXlsxTask('requirement-table', Buffer.concat([Buffer.from(meta + '\n'), file.buffer]));
  const columns = table.headers.map((_, i) => table.rows.map((r) => r.cells[i]));
  const roles = proposeColumnRoles(table.headers, columns, { defs, canCreate: false, codeRe: () => true });
  const manual = jsonField(b.mapping, 'mapping', {});
  if (
    !manual ||
    typeof manual !== 'object' ||
    Object.keys(manual).some((key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= table.headers.length)
  )
    throw invalidMapping();
  const targets = table.headers.map((h, i) => {
    if (manual[i] !== undefined || manual[String(i)] !== undefined) return String(manual[i] ?? manual[String(i)]);
    const r = roles.find((x) => x.column === i);
    if (!r) return 'ignore';
    if (r.role === 'code') return 'code';
    if (['title', 'description', 'field'].includes(r.role)) return r.role;
    if (r.role === 'attribute' && r.match) {
      if (canonicalName(r.match.key) === 'verificationmethod' || canonicalName(h) === 'verificationmethod')
        return 'method';
      return `attribute:${r.match.key}`;
    }
    if (canonicalName(h) === 'verificationmethod') return 'method';
    return 'ignore';
  });
  const active = targets.filter((target) => target !== 'ignore');
  const valid = new Set(['code', 'title', 'description', 'method', 'field', ...defs.map((d) => `attribute:${d.key}`)]);
  if (new Set(active).size !== active.length || active.some((target) => !valid.has(target))) throw invalidMapping();
  const keyCol = matchBy === 'text_id' ? targets.indexOf('code') : targets.indexOf(matchBy);
  if (keyCol < 0)
    throw bad(
      `Eşleştirme sütunu bulunamadı (${matchBy === 'text_id' ? 'kod' : matchBy}); mapping ile belirtin.`,
      400,
      'NO_MATCH_COLUMN',
    );
  const warnings = new Set();
  if (table.sheets?.length > 1) warnings.add('REIMPORT_ONE_SHEET');
  const rows = table.rows.map((r) => {
    const out = { row: r.number, attributes: {} };
    targets.forEach((t, i) => {
      const v = String(r.cells[i] ?? '').trim();
      if (t === 'ignore' && v) warnings.add('REIMPORT_IGNORED_COLUMNS');
      if (t !== 'ignore' && !v) warnings.add('REIMPORT_BLANK_KEEP');
      if (t === 'code') out.textId = v;
      else if (t === 'title') out.title = v;
      else if (t === 'description') out.description = v;
      else if (t === 'field') out.field = v;
      else if (t === 'method') out.method = v;
      else if (t.startsWith('attribute:') && v) {
        const key = t.slice(10);
        out.attributes[key] = v;
        if (r.numericColumns?.includes(i)) (out.numericAttributes ??= []).push(key);
      }
    });
    out.key = String(r.cells[keyCol] ?? '').trim();
    return out;
  });
  return {
    rows,
    columns: table.headers.map((h, i) => ({ column: i, header: h, target: targets[i] })),
    sheetName: table.sheetName,
    ...(table.structure && { structure: table.structure }),
    warnings: [...warnings],
  };
}

// Excel sayıları zaten ondalık noktayla gelir. Yalnız metin hücrelerinde
// "1.234" Türkçe binlik ayırıcı olarak yorumlanabilir.
function attributeValue(row, def, raw) {
  if (def.dataType === 'number' && row.numericAttributes?.includes(def.key)) return raw;
  if (Array.isArray(raw) || (def.multiple && String(raw).trim().startsWith('['))) return raw;
  return normalizeCellForDef(def, raw);
}

async function reqifRows(file, matchBy) {
  if (/\.reqifz$/i.test(file.originalname) !== (file.buffer.subarray(0, 2).toString('hex') === '504b'))
    throw bad('ReqIF dosya türü doğrulanamadı.', 400, 'INVALID_FILE');
  let xml;
  try {
    xml = await runExtractTask(
      'reqif-text',
      { buffer: new Uint8Array(file.buffer) },
      { timeoutMs: 120_000, maxMemoryMb: 2048 },
    );
  } catch (e) {
    throw bad('ReqIF okunamadı. Dosyayı ve boyutunu kontrol edin.', e.status === 413 ? 413 : 400, 'INVALID_FILE');
  }
  let parsed;
  try {
    parsed = await runExtractTask('reqif-parse-detailed', { xml }, { timeoutMs: 120_000, maxMemoryMb: 2048 });
  } catch (e) {
    throw bad('ReqIF içeriği doğrulanamadı.', e.status === 413 ? 413 : 400, 'INVALID_FILE');
  }
  if (parsed.requirements?.length > REIMPORT_MAX_ROWS) throw limitError();
  // The generic reimport path has no attachment resolver. Reject the whole
  // input before filtering, matching or cleaning HTML, including new rows.
  // A sanitizer can strip the marker while the parser's media list remains.
  if (
    parsed.media?.length ||
    /<[^<>]*\sdata-reqif-image\s*=/i.test(xml) ||
    parsed.requirements?.some((r) => /\bdata-reqif-image\b/i.test(r.description || ''))
  )
    throw bad('ReqIF görseli bu aktarım yolunda doğrulanamadı. Dosya işlenmedi.', 400, 'REIMPORT_REQIF_MEDIA');
  const warnings = new Set();
  if (parsed.relations?.length) warnings.add('REIMPORT_RELATIONS');
  if (parsed.warnings?.length) warnings.add('REIMPORT_SOURCE_WARNING');
  if (parsed.requirements?.some((r) => r.isDeleted)) warnings.add('REIMPORT_TOMBSTONES');
  const rows = (parsed.requirements || [])
    .filter((x) => !x.isDeleted)
    .map((x, i) => {
      const ca = x.customAttributes || {};
      const attributes = Object.create(null);
      if (
        Object.keys(ca).some(
          (key) =>
            !key.startsWith('gitsis_attr_') && !['gitsis_textid', 'gitsis_field', 'gitsis_clearance'].includes(key),
        )
      )
        warnings.add('REIMPORT_UNMAPPED_METADATA');
      for (const [k, v] of Object.entries(ca)) if (k.startsWith('gitsis_attr_')) attributes[k.slice(12)] = v;
      const textId = ca.gitsis_textid || null;
      const ids = [x.foreignId, x.externalId].map((id) => /^GITSIS-REQ-(.+)$/.exec(id || '')?.[1]).filter(Boolean);
      const gid = ids[0] || null;
      const key =
        matchBy === 'text_id'
          ? textId || (gid ? '' : x.foreignId) || ''
          : String(attributes[matchBy.slice(10)] ?? ca[matchBy.slice(10)] ?? '');
      return {
        row: i + 1,
        key: String(key).trim(),
        textId,
        localId: gid,
        identityConflict: new Set(ids).size > 1 || [x.foreignId, x.externalId].some((id) => /^GITSIS-TEST-/.test(id)),
        sourceLevel: ca.gitsis_clearance ? Number(ca.gitsis_clearance) : null,
        lostMedia: Boolean(x.oleCount),
        externalId: x.externalId,
        foreignId: x.foreignId,
        title: x.title || '',
        description: x.description || '',
        ...(ca.gitsis_field !== undefined ? { field: String(ca.gitsis_field) } : {}),
        attributes,
      };
    });
  if (!rows.length) throw bad('Aktarılabilir gereksinim bulunamadı.', 400, 'INVALID_FILE');
  return { rows, columns: null, warnings: [...warnings] };
}

// ---------------------------------------------------------------------------
//  Fark
// ---------------------------------------------------------------------------
async function analyse(req, pid, kind, file, b) {
  if (!file?.buffer?.length) throw bad('Dosya seçin.', 400, 'INVALID_FIELD');
  const matchBy = b.matchBy ? String(b.matchBy) : 'text_id';
  if (matchBy !== 'text_id' && !/^attribute:[a-z0-9_]{1,64}$/i.test(matchBy))
    throw bad("matchBy 'text_id' ya da 'attribute:<anahtar>' olmalı.", 400, 'INVALID_FIELD');
  const defs = await listDefs(prisma, pid, 'requirement');
  const src = kind === 'spreadsheet' ? await spreadsheetRows(file, b, defs, matchBy) : await reqifRows(file, matchBy);
  src.fileDigest = revisionFingerprint(file.buffer);
  return analyseRows(req, pid, kind, src, b, { matchBy, defs });
}

/**
 * Adim 11: hazir satir modeliyle fark (DOORS esleme profili bu yolu kullanir).
 * `src.rows[i].localId` verilmisse satir dogrudan o kimlikli kayitla eslesir;
 * `opts.scopeIds` "dosyada yok" kapsamini acik kimlik listesiyle sinirlar.
 */
export async function analyseRows(req, pid, kind, src, b, { matchBy = 'text_id', defs, scopeIds } = {}) {
  defs = defs || (await listDefs(prisma, pid, 'requirement'));
  const scope = jsonField(b.scope, 'scope', {}) || {};
  if (src.rows.length > REIMPORT_MAX_ROWS || JSON.stringify(src.rows).length > 32 * 1024 * 1024) throw limitError();
  if (
    typeof scope !== 'object' ||
    Array.isArray(scope) ||
    (scope.documentId && scope.type) ||
    ['documentId', 'type'].some(
      (key) => Object.hasOwn(scope, key) && (typeof scope[key] !== 'string' || !scope[key].trim()),
    )
  )
    throw bad('Kapsam geçersiz.', 400, 'INVALID_FIELD');
  const perms = await userPermissions(prisma, req);
  if (!permits(perms, 'read')) throw bad('Okuma yetkisi gerekli.', 403, 'PERMISSION_DENIED');
  const types = allowedTypes(perms, 'read', 'requirement');
  const warnings = new Set(src.warnings ?? []);
  const attrKey = matchBy.startsWith('attribute:') ? matchBy.slice(10) : null;
  const attrDef = attrKey && defs.find((d) => d.key === attrKey);
  if (attrKey) {
    if (!attrDef || attrDef.multiple) throw invalidMapping();
    // Attribute identifiers have no global UsedIdentifier ledger. Do not
    // create a second identity while some project records are inaccessible.
    await assertFullProjectClearance(prisma, pid);
  }
  const rows = src.rows.map((row) => {
    if (!attrKey || !row.key) return row;
    try {
      const keyValue = coerceValue(attrDef, attributeValue(row, attrDef, row.key));
      if (keyValue == null) return { ...row, identityConflict: true };
      return { ...row, keyValue, key: String(keyValue) };
    } catch {
      return { ...row, identityConflict: true };
    }
  });
  const keys = [...new Set(rows.map((r) => r.keyValue ?? r.key).filter((v) => v !== '' && v != null))];
  const localIds = [...new Set(rows.map((r) => r.localId).filter(Boolean))];
  const codes = [...new Set(rows.flatMap((r) => [r.textId, !attrKey && r.key]).filter(Boolean))];
  const records = new Map();
  const collect = async (where) => {
    const items = await prisma.requirement.findMany({
      where: { projectId: pid, ...where },
      select: { id: true, type: true, text_id: true, ...(attrKey ? { attributes: true } : {}) },
      take: 20001,
    });
    for (const r of items) records.set(r.id, r);
    if (records.size > 20000) throw limitError();
  };
  if (localIds.length) await collect({ id: { in: localIds } });
  if (codes.length) await collect({ text_id: { in: codes } });
  if (attrKey) {
    for (let i = 0; i < keys.length; i += CHUNK) {
      const part = keys.slice(i, i + CHUNK);
      await collect({ OR: part.map((key) => ({ attributes: { path: [attrKey], equals: key } })) });
    }
  }
  const used = new Set(
    codes.length
      ? (
          await prisma.usedIdentifier.findMany({
            where: { projectId: pid, kind: 'text_id', value: { in: codes } },
            select: { value: true },
          })
        ).map((r) => r.value)
      : [],
  );
  const { rows: resolved, seen } = matchRevisions(rows, records.values(), attrKey);
  const matchedIds = resolved.filter((r) => !r.error && r.current).map((r) => r.current.id);
  const material = new Map();
  let bytes = 0;
  for (let i = 0; i < matchedIds.length; i += CHUNK) {
    const readable = await prisma.requirement.findMany({
      where: { projectId: pid, type: { in: types }, id: { in: matchedIds.slice(i, i + CHUNK) } },
      select: {
        id: true,
        title: true,
        text_id: true,
        type: true,
        version: true,
        description: true,
        field: true,
        attributes: true,
        plannedVerificationMethod: true,
        locked: true,
        clearanceLevel: true,
        documentNode: { select: { documentId: true } },
      },
    });
    for (const row of readable) {
      bytes += JSON.stringify(row).length;
      if (bytes > 32 * 1024 * 1024) throw limitError();
      material.set(row.id, row);
    }
  }
  const out = [];
  let diffBudget = 200000;
  for (const { row: fr, current, error } of resolved) {
    const base = { row: fr.row, key: fr.key || null, title: fr.title ?? '' };
    const reject = (code, message) => out.push({ ...base, status: 'error', code, errors: [message] });
    const cur = current && material.get(current.id);
    if (error) {
      reject(
        error,
        error === 'REIMPORT_DUPLICATE'
          ? 'Aynı kimlik birden fazla satırda. Tüm tekrarları düzeltin.'
          : 'Kimlik tek bir kayıtla doğrulanamadı. Kodu ve eşleştirme alanını kontrol edin.',
      );
      continue;
    }
    if ((current && !cur) || (!current && (used.has(fr.textId) || (!attrKey && used.has(fr.key))))) {
      reject('HIDDEN_MATCH', HIDDEN_MATCH_ERROR);
      continue;
    }
    if (attrKey && !fr.key) {
      reject('REIMPORT_IDENTITY_CONFLICT', 'Eşleştirme alanı boş. Kaynak kimliğini kontrol edin.');
      continue;
    }
    if (
      fr.sourceLevel != null &&
      (!isValidClearanceLevel(fr.sourceLevel) || fr.sourceLevel > (cur?.clearanceLevel ?? currentClearance() ?? 1))
    ) {
      reject('INVALID_CLEARANCE', 'Kaynak gizlilik seviyesini koruyacak bir hedef seçin.');
      continue;
    }
    // DOORS profiles resolve their own media and structural deltas before apply.
    if (
      fr.lostMedia ||
      (kind === 'reqif' && /<img\b|\bdata-reqif-image\b|<a\b[^>]*data-(?:item|doc)-id=/i.test(fr.description || ''))
    ) {
      reject('REIMPORT_RICH_LOSS', 'Görsel veya atıf doğrulanamadı. Kaynağı inceleyin.');
      continue;
    }
    if (Object.keys(fr.attributes || {}).some((key) => !defs.some((d) => d.key === key)))
      warnings.add('REIMPORT_UNKNOWN_ATTRIBUTES');
    if (fr.title?.length > 500 && fr.title !== cur?.title) {
      reject('REIMPORT_TITLE_LIMIT', 'Başlık 500 karakteri aşıyor.');
      continue;
    }
    if (!cur) {
      if (!fr.description && !fr.title) reject('REIMPORT_EMPTY', 'Metin ve başlık boş.');
      else {
        const sourceCode = fr.textId || (!attrKey && fr.key) || null;
        let textId;
        try {
          textId = validateClientTextId(sourceCode);
        } catch {
          reject('REIMPORT_INVALID_CODE', 'Kaynak kodu geçersiz. Kodu veya eşleştirmeyi düzeltin.');
          continue;
        }
        if (textId !== sourceCode) {
          reject('REIMPORT_INVALID_CODE', 'Kaynak kodu korunamıyor. Kodu veya eşleştirmeyi düzeltin.');
          continue;
        }
        if (textId) warnings.add('REIMPORT_NEW_CODE');
        else if (kind === 'spreadsheet' && !attrKey) warnings.add('REIMPORT_NO_CODE');
        out.push({ ...base, status: 'new', fileRow: { ...fr, textId } });
      }
      continue;
    }
    if (kind !== 'doors' && scope.documentId && cur.documentNode?.documentId !== scope.documentId) {
      reject('REIMPORT_OUTSIDE_DOCUMENT', 'Kayıt seçilen belgede değil. Hedefi kontrol edin.');
      continue;
    }
    if (attrKey && String(cur.attributes?.[attrKey] ?? '') !== fr.key) {
      reject('REIMPORT_IDENTITY_CONFLICT', 'Eşleştirme değeri değişti. Önizlemeyi yenileyin.');
      continue;
    }
    const set = {};
    const changes = [];
    const errors = [];
    if (fr.title !== undefined && fr.title !== '' && fr.title.trim() !== (cur.title || '').trim()) {
      set.title = fr.title.trim();
      changes.push({ field: 'title', label: FIELD_LABEL.title, oldValue: cur.title || '', newValue: set.title });
    }
    if (fr.description !== undefined && fr.description !== '') {
      const html = descriptionOf(kind, fr.description);
      const before = cur.description || '';
      const oldValue = plainText(before);
      const newValue = plainText(html);
      if (oldValue !== newValue || (kind !== 'doors' && containsRetainedRich(html) && before !== html)) {
        if (kind !== 'doors' && (containsRetainedRich(before) || !newValue)) {
          reject(
            'REIMPORT_RICH_LOSS',
            'Metin değişikliği mevcut tablo, görsel veya bağlantıyı silebilir. Ayrı inceleyin.',
          );
          continue;
        }
        const cost = oldValue.length + newValue.length;
        if (/<(?:strong|b|i|em|s|u|sup|sub|span)\b/i.test(before)) warnings.add('REIMPORT_FORMAT_LOSS');
        const detailed = cost <= 1200 && diffBudget >= cost;
        if (detailed) diffBudget -= cost;
        set.description = html;
        changes.push({
          field: 'description',
          label: FIELD_LABEL.description,
          oldValue,
          newValue,
          ...(detailed ? { wordDiff: wordDiff(oldValue, newValue, { html: false }) } : { simplified: true }),
        });
      } else if (html !== before && /<(?:strong|b|i|em|s|u|sup|sub|span|table|a|img)\b/i.test(before + html)) {
        warnings.add('REIMPORT_FORMAT_KEPT');
      }
    }
    if (fr.field !== undefined && fr.field !== '' && fr.field !== (cur.field || '')) {
      set.field = fr.field;
      changes.push({ field: 'field', label: FIELD_LABEL.field, oldValue: cur.field || '', newValue: fr.field });
    }
    if (fr.method !== undefined && fr.method !== '') {
      try {
        const m = normalizePlannedMethod(fr.method);
        if ((m ?? null) !== (cur.plannedVerificationMethod ?? null)) {
          set.plannedVerificationMethod = m;
          changes.push({
            field: 'plannedVerificationMethod',
            label: FIELD_LABEL.plannedVerificationMethod,
            oldValue: cur.plannedVerificationMethod || '',
            newValue: m || '',
          });
        }
      } catch (e) {
        errors.push(e.message);
      }
    }
    const attrSet = {};
    for (const [k, raw] of Object.entries(fr.attributes || {})) {
      if (k === attrKey) continue;
      const def = defs.find((d) => d.key === k);
      if (!def) continue;
      try {
        const value = attributeValue(fr, def, raw);
        const v = validateAndMergeAttributes([def], { [k]: value }, {})[k] ?? null;
        if (JSON.stringify(v) !== JSON.stringify((cur.attributes || {})[k] ?? null)) {
          attrSet[k] = v;
          changes.push({
            field: `attributes.${k}`,
            label: def.label || k,
            oldValue: (cur.attributes || {})[k] ?? null,
            newValue: v,
          });
        }
      } catch (e) {
        errors.push(`${def.label || k}: ${e.message}`);
      }
    }
    if (Object.keys(attrSet).length) set.attributes = attrSet;
    const row = { ...base, id: cur.id, textId: cur.text_id, title: cur.title || '', version: cur.version };
    if (errors.length) out.push({ ...row, status: 'error', errors });
    else if (!changes.length) out.push({ ...row, status: 'unchanged' });
    else out.push({ ...row, status: 'changed', changes, set, approvalLocked: Boolean(cur.locked) });
  }
  // Duzenleme kilitleri (degisen satirlar icin toplu)
  const changedIds = out.filter((r) => r.status === 'changed').map((r) => r.id);
  const locks = await lockMap(prisma, pid, 'requirement', changedIds);
  for (const r of out) if (r.status === 'changed' && locks.has(r.id)) r.editLock = locks.get(r.id);
  const scopeWhere = { projectId: pid, type: { in: types } };
  if (Array.isArray(scopeIds)) scopeWhere.id = { in: scopeIds };
  else if (scope.documentId) {
    scopeWhere.documentNode = {
      is: {
        projectId: pid,
        documentId: String(scope.documentId),
        clearanceLevel: { lte: currentClearance() ?? 1 },
      },
    };
  } else if (scope.type) scopeWhere.type = { in: types.filter((type) => type === scope.type) };
  else {
    const matchedTypes = new Set([...seen].map((id) => records.get(id)?.type));
    scopeWhere.type = { in: types.filter((type) => matchedTypes.has(type)) };
  }
  const inScope = await prisma.requirement.findMany({
    where: scopeWhere,
    select: {
      id: true,
      text_id: true,
      title: true,
      locked: true,
      version: true,
      ...(attrKey ? { attributes: true } : {}),
    },
    orderBy: { id: 'asc' },
    take: 20001,
  });
  if (inScope.length > 20000) throw limitError();
  const missing = inScope
    .filter((r) => !seen.has(r.id) && (!attrKey || (r.attributes?.[attrKey] != null && r.attributes[attrKey] !== '')))
    .map((r) => ({ id: r.id, textId: r.text_id, title: r.title || '', approvalLocked: r.locked, version: r.version }));
  const count = (s) => out.filter((r) => r.status === s).length;
  const noMatch = kind !== 'doors' && missing.length > 0 && !count('changed') && !count('unchanged');
  if (noMatch) warnings.add('REIMPORT_NO_MATCH');
  const fingerprint = revisionFingerprint({
    pid,
    kind,
    actor: actorOf(req),
    matchBy,
    scope,
    file: src.fileDigest,
    sheet: src.sheetName,
    mapping: src.columns,
    source: kind === 'reqif' && src.fileDigest ? undefined : revisionFingerprint(src.rows),
    definitions: revisionFingerprint([...defs].sort((l, r) => l.key.localeCompare(r.key))),
    rows: out.map((r) => [r.row, r.status, r.code, r.id, r.version, r.set, r.approvalLocked, r.editLock?.userId]),
    missing: missing.map((m) => [m.id, m.version, m.approvalLocked]),
  });
  return {
    kind,
    matchBy,
    scope,
    warnings: [...warnings],
    missingBlocked: noMatch || (count('error') > 0 && kind !== 'doors'),
    columns: src.columns,
    sheetName: src.sheetName || null,
    ...(src.structure && { structure: src.structure }),
    counts: {
      new: count('new'),
      changed: count('changed'),
      unchanged: count('unchanged'),
      missing: missing.length,
      error: count('error'),
      approvalLocked: out.filter((r) => r.approvalLocked).length,
      editLocked: out.filter((r) => r.editLock).length,
    },
    rows: out,
    missing,
    fingerprint,
  };
}

const publicRow = (r, kind) => {
  const { fileRow, set: _set, ...rest } = r;
  return fileRow
    ? {
        ...rest,
        preview: {
          title: fileRow.title || '',
          description: plainText(descriptionOf(kind, fileRow.description || '')),
        },
      }
    : rest;
};

// ---------------------------------------------------------------------------
//  Uygulama
// ---------------------------------------------------------------------------
function pick(sel, rows) {
  if (sel === true) return rows;
  if (sel == null || sel === false) return [];
  if (!Array.isArray(sel)) throw bad('Satır seçimi geçersiz.', 400, 'INVALID_FIELD');
  const keys = new Set(sel);
  const picked = rows.filter((row) => keys.has(row.row));
  if (picked.length !== keys.size) throw changedPreview();
  return picked;
}

const changedPreview = () => bad('Kaynak ya da hedef değişti. Önizlemeyi yenileyin.', 409, 'REIMPORT_CHANGED');

function rowError(error) {
  if (error.status < 500 && /^[A-Z_]+$/.test(error.code || ''))
    return { code: error.code, message: String(error.message).slice(0, 300), holder: error.holder ?? null };
  return { code: 'INTERNAL_ERROR', message: 'Kayıt işlenemedi. Önizlemeyi yenileyin.' };
}

export async function applyReimport(req, pid, a, b, hooks = {}) {
  const sel = jsonField(b.apply, 'apply', null);
  if (!sel || typeof sel !== 'object' || Array.isArray(sel))
    throw bad('apply seçimi zorunlu ({ changed, new, missing }).', 400, 'INVALID_FIELD');
  if (b.fingerprint !== undefined && b.fingerprint !== a.fingerprint)
    throw bad('Dosya ya da proje verisi ön izlemeden sonra değişti; ön izlemeyi yenileyin.', 409, 'REIMPORT_CHANGED');
  const abortOnError = String(b.abortOnError) === 'true' || b.abortOnError === true;
  // "Dosyada yok": 'none' (vars.) | 'trash' (kapsamdaki TUMU, eski bicim) |
  // { ids: [kimlik], reason? } ya da [kimlik] (yalniz acikca secilen satirlar).
  const missingSel = sel.missing ?? 'none';
  let missingIds = null;
  if (Array.isArray(missingSel)) missingIds = missingSel;
  else if (missingSel && typeof missingSel === 'object') {
    if (!Array.isArray(missingSel.ids)) throw bad('apply.missing.ids bir kimlik dizisi olmalı.', 400, 'INVALID_FIELD');
    missingIds = missingSel.ids;
  } else if (!['none', 'trash'].includes(missingSel))
    throw bad("apply.missing 'none', 'trash' ya da { ids: [...] } olmalı.", 400, 'INVALID_FIELD');
  if (missingIds) {
    if (missingIds.some((id) => typeof id !== 'string' || !id))
      throw bad('Geçersiz kayıt seçimi.', 400, 'INVALID_FIELD');
    missingIds = [...new Set(missingIds)];
    const known = new Set(a.missing.map((m) => m.id));
    const unknown = missingIds.filter((id) => !known.has(id));
    if (unknown.length)
      throw bad('Seçilen satırlardan bazıları "dosyada yok" listesinde değil.', 400, 'MISSING_NOT_IN_PREVIEW', {
        ids: unknown.slice(0, 50),
      });
  }
  const missingReason =
    missingSel && typeof missingSel === 'object' && !Array.isArray(missingSel) ? missingSel.reason : undefined;
  const changeRequestId =
    typeof b.changeRequestId === 'string' && b.changeRequestId.trim() ? b.changeRequestId.trim() : null;
  const extendScope = String(b.extendScope) === 'true' || b.extendScope === true;
  const changed = pick(
    sel.changed,
    a.rows.filter((r) => r.status === 'changed'),
  );
  const created = pick(
    sel.new,
    a.rows.filter((r) => r.status === 'new'),
  );
  const selectedIds = new Set(missingIds);
  const missing = missingIds ? a.missing.filter((m) => selectedIds.has(m.id)) : missingSel === 'trash' ? a.missing : [];
  const reason = missing.length ? String(missingReason || b.reason || '').trim() : '';
  if (missing.length > REIMPORT_MAX_ROWS) throw limitError();
  if (missing.length && (a.missingBlocked || (a.counts?.error && a.kind !== 'doors')))
    throw bad(
      'Eksik kayıtları kaldırmadan önce eşleştirmeyi ve satır hatalarını inceleyin.',
      409,
      'REIMPORT_UNCERTAIN_MISSING',
    );
  if (missing.length && reason.length < 3) throw bad('Çöp kutusuna taşıma gerekçesi zorunlu.', 400, 'REASON_REQUIRED');
  const type = b.type ? String(b.type) : null;
  if (created.length) {
    if (!type || !currentModel().isCreatableType('requirement', type))
      throw bad('Yeni satırlar için geçerli bir gereksinim türü (type) seçin.', 400, 'INVALID_TYPE');
    await assertPerm(req, 'add_requirement', componentKeyOf('requirement', type));
  }
  // Yeni satirlarin istenen gizlilik seviyesi (vars. 1; okuyanin seviyesini asamaz). Yalniz
  // yeni satir yazilacaksa denetlenir (yalniz guncelleme / cop isteginde alan yok sayilir).
  let requestedLevel = 1;
  const readerLevel = currentClearance() ?? 1;
  if (created.length && b.clearanceLevel !== undefined && b.clearanceLevel !== null && b.clearanceLevel !== '') {
    requestedLevel = Number(b.clearanceLevel);
    if (!isValidClearanceLevel(requestedLevel))
      throw bad('clearanceLevel 1-5 arasında olmalı.', 400, 'INVALID_CLEARANCE');
    if (requestedLevel > readerLevel)
      throw bad('Bu işlem için izin verilen gizlilik sınırı aşıldı.', 403, 'INVALID_CLEARANCE', {
        maxClearance: readerLevel,
      });
  }
  const batchId = randomUUID();
  let undoId;
  const actor = actorOf(req);
  const attrKey = a.matchBy.startsWith('attribute:') ? a.matchBy.slice(10) : null;
  const results = [];
  const warnings = new Set(a.warnings || []);
  let missingRules = [];
  const transact = (run) =>
    projectTx(pid, (tx) =>
      withDocxWriteScope(tx, req, pid, async (scoped) => {
        await assertPerm(scoped, 'read');
        const project = await tx.project.findUnique({ where: { id: pid } });
        if (!project || project.archivedAt) throw projectArchiveRefusal();
        if (hooks.beforeWrite) await hooks.beforeWrite(tx, scoped);
        if (attrKey) await assertFullProjectClearance(tx, pid);
        return bulkBatchStore.run({ batchId }, () => run(tx, scoped, project));
      }),
    );

  // Revalidate placement, identity, read scope and workflow *after* waiting
  // on the same project lock as the native update / trash operation.
  const targetOf = async (tx, scoped, preview, category) => {
    const row = await tx.requirement.findFirst({ where: { id: preview.id, projectId: pid } });
    if (!row) throw changedPreview();
    await assertPerm(scoped, 'read', componentKeyOf('requirement', row.type));
    if ((preview.version != null && preview.version !== row.version) || preview.textId !== row.text_id)
      throw changedPreview();
    const node = await revisionPlacement(tx, pid, row.id, scoped.auth.clearanceLevel);
    if (a.kind !== 'doors' && a.scope?.documentId && node?.documentId !== a.scope.documentId) throw changedPreview();
    if (category === 'missing' && a.scope?.type && row.type !== a.scope.type) throw changedPreview();
    if (node) await revisionDocumentForWrite(pid, node.documentId, scoped, tx);
    if (attrKey && category === 'changed') {
      const value = row.attributes?.[attrKey];
      if (
        value == null ||
        String(value) !== preview.key ||
        (await tx.requirement.count({ where: { projectId: pid, attributes: { path: [attrKey], equals: value } } })) !==
          1
      )
        throw changedPreview();
    }
    return row;
  };

  const update = async (tx, scoped, r) => {
    await targetOf(tx, scoped, r, 'changed');
    const body = { ...r.set, expectedVersion: r.version };
    if (b.changeNote) body.changeNote = b.changeNote;
    if (changeRequestId) Object.assign(body, { changeRequestId, extendScope });
    const updated = await itemUpdater('requirement')(scoped, pid, r.id, body, { tx, autoLink: false });
    return updated.changed ? 'applied' : 'unchanged';
  };

  const create = async (tx, scoped, project) => {
    if (!currentModel().isCreatableType('requirement', type)) throw changedPreview();
    const component = componentKeyOf('requirement', type);
    await assertPerm(scoped, 'read', component);
    await assertPerm(scoped, 'add_requirement', component);
    let target = null;
    if (a.scope?.documentId) {
      await assertPerm(scoped, 'manage_documents');
      target = await revisionDocumentForWrite(pid, a.scope.documentId, scoped, tx);
      await revisionPlacementType(tx, pid, target, type);
    }
    const author = await authorNameOf(scoped, tx);
    const defs = await listDefs(tx, pid, 'requirement');
    const perms = await userPermissions(tx, scoped);
    const codes = created.map((r) => r.fileRow.textId).filter(Boolean);
    // Kodsuz satırların sayacı ilerletmesinden önce tüm kaynak kodlarını ayır.
    // Çakışmada yeni satırların tamamı ve kod kayıtları birlikte geri alınır.
    for (const code of codes.sort()) {
      if (!(await registerTextId(tx, pid, code))) throw changedPreview();
    }
    const generated = target ? await nextTdk28Ids(tx, pid, target, { count: created.length - codes.length }) : null;
    const rows = [];
    for (const r of created) {
      const fr = r.fileRow;
      const attrs = {};
      for (const [key, raw] of Object.entries(fr.attributes || {})) {
        const def = defs.find((d) => d.key === key);
        if (def) attrs[key] = attributeValue(fr, def, raw);
      }
      if (attrKey && fr.key) {
        const value = fr.keyValue ?? fr.key;
        if (await tx.requirement.count({ where: { projectId: pid, attributes: { path: [attrKey], equals: value } } }))
          throw changedPreview();
        attrs[attrKey] = value;
      }
      const clearanceLevel = Math.max(target?.clearanceLevel || 1, requestedLevel, fr.sourceLevel || 1);
      if (clearanceLevel > scoped.auth.clearanceLevel)
        throw bad('Bu işlem için izin verilen gizlilik sınırı aşıldı.', 403, 'INVALID_CLEARANCE');
      const description = await prepareRichText(tx, pid, descriptionOf(a.kind, fr.description), {
        perms,
        clearanceLevel,
      });
      if (!description && !fr.title) throw bad('Metin ve başlık boş.', 400, 'REIMPORT_EMPTY');
      const row = await createRequirementTx(tx, pid, project, {
        type,
        textId: fr.textId || generated?.shift(),
        title: fr.title || '',
        description,
        field: fr.field || null,
        attributes: validateAndMergeAttributes(defs, attrs, {}, { isCreate: true }),
        plannedVerificationMethod: fr.method ? normalizePlannedMethod(fr.method) : null,
        clearanceLevel,
        author,
        actor,
        message: `Yeniden içe aktarma (${a.kind}): ${r.row}. satırda yeni gereksinim.`,
      });
      if (target)
        await placeItemNodeTx(tx, pid, target, {
          kind: 'requirement',
          item: row,
          place: { position: 'last' },
          actor,
        });
      if (hooks.onCreated) await hooks.onCreated(tx, row, fr);
      rows.push({ row: r.row, id: row.id, textId: row.text_id, category: 'new', status: 'applied' });
    }
    const rules = target ? (await ensureRulesAfterPlacementTx(tx, scoped, pid, target.id)).missingRules : [];
    // Karma yeniden içe aktarmada satırlar ayrı işlemlerde yazılabilir.
    // Yalnızca tek transaction'daki yeni kayıtların tamamı geri alınabilir.
    const receiptId =
      !changed.length && !missing.length && !hooks.onCreated && !hooks.beforeWrite
        ? await recordImportTx(tx, pid, actor, {
            id: batchId,
            kind: a.kind === 'reqif' ? 'reqif' : 'spreadsheet',
            documentId: target?.id ?? null,
            createdIds: rows.map((row) => row.id),
            sourceName: req.file?.originalname,
          })
        : null;
    return { rows, rules, receiptId };
  };

  const trash = async (tx, scoped, m) => {
    const row = await targetOf(tx, scoped, m, 'missing');
    await assertPerm(scoped, 'delete', componentKeyOf('requirement', row.type));
    if (row.locked) throw bad('Onaylandı ve kilitli.', 403, 'APPROVAL_LOCKED');
    const locks = await lockMap(tx, pid, 'requirement', [row.id]);
    if (locks.has(row.id) && locks.get(row.id).userId !== actor) throw bad('Başkası düzenliyor.', 423, 'ITEM_LOCKED');
    if ((await editableRequirementChildrenTx(tx, pid, [row.id])).length)
      throw bad('Alt gereksinimleri var. Önce taşıyın.', 409, 'HAS_CHILDREN');
    await changeRequestGateTx(tx, scoped, pid, 'requirement', row.id, { changeRequestId, extendScope });
    await softDeleteTx(tx, pid, 'requirement', [row], {
      reason,
      actor,
      documentGate: { userId: actor },
      messageOf: (x) => `Yeniden içe aktarma sırasında çöp kutusuna taşındı: ${x.text_id}. ${batchTag(batchId)}`,
    });
    return 'trashed';
  };

  const summary = async (tx) => {
    const counts = {
      applied: results.filter((r) => r.status === 'applied').length,
      trashed: results.filter((r) => r.status === 'trashed').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      unchanged: results.filter((r) => r.status === 'unchanged').length,
    };
    if (changed.length) {
      const edited = results.filter((r) => r.category === 'changed');
      const totals = {
        total: edited.length,
        changed: edited.filter((r) => r.status === 'applied').length,
        skipped: edited.filter((r) => r.status === 'skipped').length,
        unchanged: counts.unchanged,
      };
      await audit(tx, pid, {
        action: 'BULK_UPDATE',
        entityType: 'requirement',
        entityId: batchId,
        actor,
        field: [...new Set(changed.flatMap((r) => Object.keys(r.set)))].join(','),
        newValue: auditValue({ batchId, source: `reimport-${a.kind}`, counts: totals }),
        message: `Toplu güncelleme (reimport-${a.kind}): ${totals.changed} kayıt değişti. ${batchTag(batchId)}`,
        ...(b.changeNote ? { reason: b.changeNote } : {}),
      });
    }
    await audit(tx, pid, {
      action: 'REIMPORT_APPLY',
      entityType: 'project',
      entityId: batchId,
      actor,
      newValue: auditValue({
        kind: a.kind,
        matchBy: a.matchBy,
        selected: { changed: changed.length, new: created.length, missing: missing.length },
        counts,
        ...(changeRequestId ? { changeRequestId } : {}),
      }),
      message: `Yeniden içe aktarma (${a.kind}): ${counts.applied} satır uygulandı, ${counts.trashed} satır çöp kutusuna taşındı, ${counts.skipped} satır atlandı. ${batchTag(batchId)}`,
      ...(reason ? { reason } : {}),
    });
    return counts;
  };

  // In strict mode all selected operations and the receipt share one transaction.
  // In normal mode preserve independent row results and atomic creation batches.
  const execute = async (run) => {
    const attempt = async (r, category, write) => {
      const info = { id: r.id, textId: r.textId, category, ...(r.row != null ? { row: r.row } : {}) };
      try {
        const status = await run((tx, scoped) => write(tx, scoped, r));
        results.push({ ...info, status });
      } catch (error) {
        if (abortOnError && !(error.status < 500)) throw error;
        results.push({ ...info, status: 'skipped', ...rowError(error) });
      }
    };
    const abortBlocked = () => {
      if (!abortOnError) return;
      const blocked = results.filter((r) => r.status === 'skipped');
      if (blocked.length)
        throw bad(`${blocked.length} satır engellendi. Hiçbir şey yazılmadı.`, 409, 'REIMPORT_BLOCKED', { blocked });
    };
    for (const r of changed) await attempt(r, 'changed', update);
    abortBlocked();
    if (created.length) {
      try {
        const batch = await run(create);
        undoId = batch.receiptId;
        results.push(...batch.rows);
        missingRules = batch.rules;
      } catch (error) {
        if (!(error.status < 500))
          logger.error('reimport.create_failed', { requestId: req.id, projectId: pid, err: error });
        for (const r of created) results.push({ row: r.row, category: 'new', status: 'skipped', ...rowError(error) });
      }
      abortBlocked();
    }
    for (const r of missing) await attempt(r, 'missing', trash);
    abortBlocked();
    return run(summary);
  };
  const counts = abortOnError
    ? await transact((tx, scoped, project) => execute((run) => run(tx, scoped, project)))
    : await execute(transact);
  if (results.some((r) => (r.category === 'changed' && r.status === 'applied') || r.status === 'trashed')) {
    try {
      await transact((tx) => recomputeStatusesBulk(tx, pid, { actor, inTransaction: true }));
    } catch {
      warnings.add('REIMPORT_RECOMPUTE_PENDING');
    }
  }
  return {
    batchId,
    ...(undoId ? { undoId } : {}),
    counts,
    results,
    missingRules,
    warnings: [...warnings],
    errors: a.counts?.error ?? 0,
  };
}

export function reimportRouter() {
  const r = express.Router({ mergeParams: true });
  const kindOf = (req) => {
    const k = req.params.kind;
    if (k === 'spreadsheet') {
      const ext = path.extname(req.file?.originalname || '').toLowerCase();
      if (!['.xlsx', '.xls', '.csv'].includes(ext)) throw bad('XLSX, XLS ya da CSV seçin.', 400, 'INVALID_FILE');
    } else if (k === 'reqif') {
      const ext = path.extname(req.file?.originalname || '').toLowerCase();
      if (!['.reqif', '.reqifz', '.xml'].includes(ext))
        throw bad('.reqif, .reqifz ya da .xml seçin.', 400, 'INVALID_FILE');
    }
    return k;
  };
  r.post(
    '/reimport/:kind(spreadsheet|reqif)/preview',
    one,
    wrap(async (req, res) => {
      const a = await analyse(req, req.params.pid, kindOf(req), req.file, req.body || {});
      res.set('Cache-Control', 'no-store').json({ ...a, rows: a.rows.map((row) => publicRow(row, a.kind)) });
    }),
  );
  r.post(
    '/reimport/:kind(spreadsheet|reqif)/apply',
    one,
    wrap(async (req, res) => {
      const a = await analyse(req, req.params.pid, kindOf(req), req.file, req.body || {});
      res.json(await applyReimport(req, req.params.pid, a, req.body || {}));
    }),
  );
  return r;
}
