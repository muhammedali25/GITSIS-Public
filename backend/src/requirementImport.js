import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseRequirementTable } from './requirementTable.js';
import { uploadGate } from './uploadGate.js';
import { runXlsxTask } from './xlsxProcess.js';
export { parseRequirementTable };
import { componentKeyOf, getModel, setCurrentModel } from './dataModel.js';
import { getNavLayout } from './nav.js';
import { resolveProjectRole } from './projectRoles.js';
import { permits, userPermissions } from './permissions.js';
import { requestAfterLock } from './whatIfAccess.js';
import { assertFullProjectClearance, currentClearance, getScopeValue, setScopeValue } from './access.js';
import { listDefs, normalizeDefinitionInput, validateAndMergeAttributes } from './attributes.js';
import { cleanRichText } from './sanitize.js';
import { nextTextIdBatch, registerTextId } from './idGen.js';
import { nextTdk28Ids } from './tdk28.js';
import { allocatePartNo, PART_NO_AUDIT_FIELD } from './partNo.js';
import { lockProject } from './baselines.js';
import {
  contentFieldsChanged,
  nextHistoryVersion,
  markSuspectForContentChange,
  suspectContentChangedTx,
} from './versioning.js';
import { setVersionMeta } from './versionMeta.js';
import { setParentTx } from './hierarchy.js';
import { ensureRulesForDocumentTx } from './documentLinkRules.js';
import { lockMap } from './editLocks.js';
import { changeRequestBlockedIds } from './changeRequests.js';
import { resetVotes } from './approvals.js';
import { normalizeReason, optionalChangeNote } from './reason.js';
import { assertChangeNoteTx, assertReviewReasonTx } from './changeNotePolicy.js';
import { createImportDocumentTx, newDocumentInput, prepareImportDocument } from './importDocumentCreate.js';
import { recordImportTx } from './importUndoRecord.js';
import { linkPermitted } from './linkOps.js';
import { normalizePlannedMethod, plainText } from './chainCommon.js';
import { randomUUID } from 'node:crypto';
import {
  normalizeKey,
  proposeColumnRoles,
  inferDataType,
  normalizeCellForDef,
  parseRequirementType,
  sampleValues,
} from './importColumns.js';

const IMPORT_ERROR = Symbol('requirementImportError');
const bad = (code, message, status = 400) => Object.assign(new Error(message), { status, code, [IMPORT_ERROR]: true });
const MAX_ROWS = 2000;
// 1b: hedef sayfanin (bilesen) tasidigi tipler projenin veri modelinden
// (aktif tipler; yerlesik modelde req-subsystem = Software + Hardware).
const REQ_PAGE_KEYS = ['req-user', 'req-system', 'req-subsystem'];
const typeOptionsOf = (model, pageKey) =>
  REQ_PAGE_KEYS.includes(pageKey)
    ? model.typesOfComponent(pageKey, 'requirement').filter((t) => model.itemType(t)?.isActive)
    : null;
const TITLE_MAX = 500;
const json = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    throw bad('INVALID_REQUEST', 'Eşleştirme veya seçim verisi geçersiz.');
  }
};

// Faz 0: izinler kullanicinin BU PROJEDEKI rolunden (uyelik) cozulur.
async function permissions(prisma, userId, projectId) {
  const role = await resolveProjectRole(prisma, projectId, userId);
  if (!role || role.user?.isActive === false || role.user?.roleKey === 'admin')
    throw bad('PROJECT_ACCESS_DENIED', 'Aktif proje üyeliği gerekli.', 403);
  return role.permissions || {};
}
const allowed = (perms, action, type, model) =>
  Boolean(type && permits(perms, action, componentKeyOf('requirement', type, model)));

export async function importTargets(prisma, projectId, userId) {
  const nav = await getNavLayout(prisma, projectId);
  const perms = await permissions(prisma, userId, projectId);
  const model = await getModel(prisma, projectId);
  return [...nav.groups.flatMap((g) => g.items), ...nav.ungrouped]
    .filter((item) => typeOptionsOf(model, item.pageKey)?.length)
    .map((item) => ({
      ...item,
      id: item.id || item.pageKey,
      types: (item.typeFilter ? [item.typeFilter] : typeOptionsOf(model, item.pageKey)).filter(
        (type) =>
          allowed(perms, 'read', type, model) &&
          (allowed(perms, 'add_requirement', type, model) || allowed(perms, 'write', type, model)),
      ),
    }))
    .filter((item) => item.types.length);
}

// --- Kolon eslestirme --------------------------------------------------------
const CORE_TARGETS = ['code', 'title', 'description', 'field', 'type', 'parent', 'method', 'ignore'];
export const EXTERNAL_ID_DEF = { key: 'external_id', label: 'Harici No', dataType: 'text' };
export const SECTION_NO_DEF = { key: 'section_no', label: 'Madde No', dataType: 'text' };
export const SECTION_DEF = { key: 'section', label: 'Bolum', dataType: 'text' };
const ROLE_ATTRIBUTE = { id: EXTERNAL_ID_DEF, number: SECTION_NO_DEF };
// Older manual mappings generated a key from the Turkish label. Do not
// rename saved fields or treat an arbitrary similarly named column as an ID.
const sourceField = (d) =>
  d.key === EXTERNAL_ID_DEF.key ||
  (d.key === 'harici_no' && d.dataType === 'text' && normalizeKey(d.label) === normalizeKey(EXTERNAL_ID_DEF.label));

const codeChecker = (prefix) => (value) => {
  const v = String(value ?? '').trim();
  if (!v.startsWith(`${prefix}-`)) return false;
  const number = v.slice(prefix.length + 1);
  return /^\d{3,9}$/.test(number) && Number(number) >= 1;
};

// Yeni oznitelik tanimi icin benzersiz anahtar: rezerve/bos/cakisan anahtarlar onek alir.
function freeKey(label, column) {
  const slug = String(label || '')
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || `kolon_${column + 1}`;
}

function proposeDefinition(header, column, usedKeys, data) {
  const label = (header || `Kolon ${column + 1}`).slice(0, 120).replace(/[\uD800-\uDBFF]$/, '');
  let def;
  const base = { label, entityType: 'requirement', required: false };
  const type = data.dataType === 'text' ? {} : data;
  const attempt = (key) =>
    normalizeDefinitionInput({
      ...base,
      ...(key ? { key } : {}),
      dataType: type.dataType || 'text',
      options: type.options,
      multiple: false,
    });
  try {
    def = attempt();
  } catch {
    // Rezerve ("status", "type") veya bos anahtar: kaynak onekli anahtar.
    def = attempt(`kaynak_${freeKey(label, column)}`.slice(0, 60));
  }
  let n = 2;
  const root = def.key;
  while (usedKeys.has(def.key)) {
    const suffix = '_' + n++;
    def = { ...def, key: root.slice(0, 60 - suffix.length) + suffix };
  }
  usedKeys.add(def.key);
  return def;
}

/**
 * Kolon -> hedef eslestirmesi. `raw` bos ise OTOMATIK oneri uretilir (cekirdek alanlar sozluk +
 * icerikle, kalan HER kolon oznitelik olarak: mevcut tanim ad/es anlamlisiyla, yoksa yeni tanim —
 * veri tipi degerlerden cikarilir). `raw` verilmisse (kullanici duzeltmesi) dogrulanir.
 * Her eslestirmeye guven duzeyi ve gerekce eklenir.
 */
function mapColumns(table, defs, raw, canCreate, prefix) {
  const columns = table.headers.map((_, c) => table.rows.map((row) => row.cells[c]));
  const proposals = proposeColumnRoles(table.headers, columns, {
    defs,
    canCreate,
    codeRe: codeChecker(prefix),
  });
  const usedKeys = new Set([
    ...defs.map((d) => d.key),
    ...Object.values(ROLE_ATTRIBUTE).map((d) => d.key),
    SECTION_DEF.key,
  ]);
  const claimed = new Set(proposals.filter((p) => ROLE_ATTRIBUTE[p.role]).map((p) => ROLE_ATTRIBUTE[p.role].key));
  // 2b-2: "Bu gorunumu Excel'e aktar" dosyasi (gizli GITSIS-ID sutunu): taninmayan sutunlar (iz kod listeleri, durum
  // gibi turetilmis salt okunur sutunlar) yeni oznitelik OLARAK onerilmez; atlanir (kullanici elle secebilir).
  const fromViewExport = table.headers.some((h) => normalizeKey(h).startsWith('gitsisid'));
  const proposed = proposals.map((p) => {
    const header = table.headers[p.column];
    if (p.role === 'attribute') {
      if (p.match && !claimed.has(p.match.key)) {
        claimed.add(p.match.key);
        return { target: `attribute:${p.match.key}`, ...p };
      }
      if (fromViewExport) return { target: 'ignore', ...p, reason: 'view-readonly' };
      if (!canCreate) return { target: 'ignore', ...p, reason: 'no-permission' };
      const data = inferDataType(columns[p.column], header);
      return {
        target: 'new',
        ...p,
        definition: proposeDefinition(header, p.column, usedKeys, data),
        inferred: data.dataType,
      };
    }
    if (p.role === 'id' || p.role === 'number') {
      const fixed = ROLE_ATTRIBUTE[p.role];
      const existing = defs.find((d) => d.key === fixed.key) || (p.role === 'id' && defs.find(sourceField));
      if (existing) {
        usedKeys.add(existing.key);
        return { target: `attribute:${existing.key}`, ...p };
      }
      if (!canCreate) return { target: 'ignore', ...p, reason: 'no-permission' };
      usedKeys.add(fixed.key);
      return {
        target: 'new',
        ...p,
        definition: normalizeDefinitionInput({ ...fixed, entityType: 'requirement', required: false }),
      };
    }
    if (p.role === 'empty') return { target: 'ignore', ...p };
    return { target: p.role, ...p };
  });
  const input =
    raw == null
      ? proposed.map((p) => ({
          column: p.column,
          target: p.target,
          ...(p.definition ? { definition: p.definition } : {}),
        }))
      : raw;
  if (!Array.isArray(input) || input.length !== table.headers.length)
    throw bad('INVALID_IMPORT_MAPPING', 'Her sütun için bir eşleştirme gerekli.');
  const seenColumns = new Set();
  const seenTargets = new Set();
  const additions = [];
  const mappings = input
    .map((item) => {
      if (
        !item ||
        !Number.isInteger(item.column) ||
        item.column < 0 ||
        item.column >= table.headers.length ||
        seenColumns.has(item.column)
      )
        throw bad('INVALID_IMPORT_MAPPING', 'Sütun eşleştirmesi geçersiz veya yinelenmiş.');
      seenColumns.add(item.column);
      let target = item.target;
      let def;
      // IMX-25: onizleme yanitindaki eslestirme ('attribute:<yeni>' + definition) aynen geri
      // gonderildiginde, tanim henuz yoksa 'new' gibi islenir (commit "Gecersiz kolon hedefi" vermez).
      const echoedNew =
        typeof target === 'string' &&
        target.startsWith('attribute:') &&
        item.definition &&
        !defs.some((d) => d.key === target.slice(10));
      if (echoedNew) target = 'new';
      if (
        target === 'new' &&
        normalizeKey(String(item.definition?.label || '')) === normalizeKey(EXTERNAL_ID_DEF.label)
      ) {
        const saved = defs.find((d) => d.key === EXTERNAL_ID_DEF.key) || defs.find(sourceField);
        if (saved) target = `attribute:${saved.key}`;
      }
      if (target === 'new') {
        if (!canCreate) throw bad('PERMISSION_DENIED', 'Yeni öznitelik oluşturma yetkiniz yok.', 403);
        def = normalizeDefinitionInput({ ...item.definition, entityType: 'requirement', required: false });
        if (defs.some((d) => d.key === def.key))
          throw bad('INVALID_IMPORT_MAPPING', 'Bu öznitelik zaten var. Mevcut öznitelikle eşleştirin.');
        if (additions.some((a) => a.key === def.key))
          throw bad('INVALID_IMPORT_MAPPING', 'Aynı anahtarla birden fazla yeni öznitelik tanımlanamaz.');
        additions.push(def);
        target = `attribute:${def.key}`;
      } else if (typeof target === 'string' && target.startsWith('attribute:'))
        def = defs.find((d) => d.key === target.slice(10));
      if (!CORE_TARGETS.includes(target) && !def) throw bad('INVALID_IMPORT_MAPPING', 'Sütun hedefi geçersiz.');
      if (target !== 'ignore' && seenTargets.has(target))
        throw bad('INVALID_IMPORT_MAPPING', 'Bir alan veya öznitelik birden fazla sütuna eşlenemez.');
      seenTargets.add(target);
      const prop = proposed[item.column];
      const same = prop && (prop.target === item.target || (echoedNew && prop.definition?.key === def?.key));
      return {
        column: item.column,
        header: table.headers[item.column],
        target,
        label: def?.label || target,
        ...(def && additions.includes(def) ? { definition: def } : {}),
        confidence: raw == null || same ? prop.confidence : 'high',
        reason: raw == null || same ? prop.reason : 'manual',
        samples: sampleValues(columns[item.column]),
        filled: columns[item.column].filter(Boolean).length,
        ...(prop.inferred && (raw == null || same) ? { inferred: prop.inferred } : {}),
      };
    })
    .sort((a, b) => a.column - b.column);
  return { mappings, additions, hasDescription: seenTargets.has('description') };
}

// Yalniz istek govdesindeki not. Ayni istek gerekce basligiyla yinelendiginde onizleme parmak izi degismez.
const bodyNote = (input) => (normalizeReason(input?.changeNote) ? optionalChangeNote(input) : null);

const SKIPPED_MAX = 200;
/** Iceri alinmayan satirlar ve nedenleri. Liste sinirlidir, sayilar tamdir. */
function skippedRows(rows, chosen) {
  const reasonOf = (row) => {
    if (row.status === 'error' || row.status === 'heading') return row.status;
    return row.duplicateOf ? 'duplicate' : 'unselected';
  };
  const left = rows.filter((row) => !chosen.has(row.number));
  const counts = { total: left.length, error: 0, heading: 0, duplicate: 0, unselected: 0 };
  for (const row of left) counts[reasonOf(row)] += 1;
  return {
    counts,
    rows: left.slice(0, SKIPPED_MAX).map((row) => ({
      number: row.number,
      reason: reasonOf(row),
      text: plainText(row.data.description).slice(0, 80),
      ...(row.errors.length ? { message: row.errors[0].slice(0, 300) } : {}),
      ...(row.duplicateOf ? { duplicateOf: row.duplicateOf } : {}),
    })),
  };
}

const changesRow = (before, data) =>
  Object.keys(data).some((key) => JSON.stringify(data[key]) !== JSON.stringify(before[key]));

// Tek ve özniteliksiz paragrafta yalnız hücrenin satır sonları temsil edilebilir.
// Bağlantıları, görselleri, biçimleri veya birden çok paragrafı hücre metniyle ezme.
function tableDescription(sourceText, previous, errors) {
  const escaped = sourceText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (previous && /<[a-z][^>]*>/i.test(previous)) {
    if (plainText(previous) === sourceText) return previous;
    if (/^<p>[^<]*<\/p>$/i.test(previous.replace(/<br\s*\/?>/gi, '\n')))
      return cleanRichText(`<p>${escaped.replace(/\r\n?|\n/g, '<br>')}</p>`);
    errors.push('Biçimlendirilmiş metni korumak için değişikliği madde düzenleyicisinde yapın.');
  }
  return cleanRichText(escaped);
}

export async function previewRequirementImport(prisma, projectId, userId, table, input) {
  await assertFullProjectClearance(prisma, projectId);
  const perms = await permissions(prisma, userId, projectId);
  const target = (await importTargets(prisma, projectId, userId)).find((item) => item.id === input.targetId);
  if (!target || !target.types.includes(input.type))
    throw bad('INVALID_IMPORT_TARGET', 'Geçerli bir hedef gereksinim dokümanı ve tipi seçin.', 403);
  const model = await getModel(prisma, projectId);
  const readable = model.typesOf('requirement').filter((type) => allowed(perms, 'read', type, model));
  const [project, defs, fields, existingRows] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId } }),
    listDefs(prisma, projectId, 'requirement'),
    prisma.projectField.findMany({ where: { projectId }, orderBy: { name: 'asc' } }),
    prisma.requirement.findMany({ where: { projectId, type: { in: readable } }, orderBy: { text_id: 'asc' } }),
  ]);
  // Ice aktarma yetkisi olan kullanici (add_requirement), dosyadaki eslesmeyen
  // kolonlar icin oznitelik tanimi da olusturabilir: aksi halde sistem
  // muhendisinin tablosundaki veriler sessizce dusuyordu (kullanici geri
  // bildirimi). Olusturulan her tanim ATTRIBUTE_CREATE ile denetim izine yazilir;
  // oznitelik YONETIMI (duzenleme/silme) yine `manage_fields` ister.
  const canCreate = Boolean(perms.manage_fields?.enabled || allowed(perms, 'add_requirement', input.type, model));
  const prefixOf = (type) => model.prefixFor(project.codePrefix, type);
  const prefix = prefixOf(input.type);
  const { mappings, additions, hasDescription } = mapColumns(table, defs, input.mapping, canCreate, prefix);
  let allDefs = [...defs, ...additions];
  const col = (t) => mappings.find((m) => m.target === t);
  const attrCol = (key) => mappings.find((m) => m.target === `attribute:${key}`);
  const hasCode = Boolean(col('code'));
  const hasField = Boolean(col('field'));
  const typeCol = col('type');
  const parentCol = col('parent');
  const methodCol = col('method');
  const sourceFields = [...defs, ...additions].filter(sourceField);
  const sourceCols = sourceFields.map((d) => attrCol(d.key)).filter(Boolean);
  if (sourceCols.length > 1) throw bad('INVALID_IMPORT_MAPPING', 'Harici kimlik için yalnızca bir sütun seçin.');
  const extCol = sourceCols[0];
  const secCol = attrCol(SECTION_NO_DEF.key);
  const cellOf = (row, m) => (m ? String(row.cells[m.column] ?? '').trim() : '');
  const existing = new Map(existingRows.map((row) => [row.text_id, row]));
  const attrStr = (row, key) => {
    const v = row.attributes?.[key];
    return typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
  };
  const existingByExt = new Map();
  const extKey = (type, value) => JSON.stringify([type, value]);
  const ambiguousExt = new Set();
  for (const row of existingRows) {
    const values = new Set(sourceFields.map((d) => attrStr(row, d.key)).filter(Boolean));
    for (const e of values) {
      const key = extKey(row.type, e);
      if (existingByExt.has(key) || values.size > 1) ambiguousExt.add(key);
      existingByExt.set(key, row);
    }
  }
  // Ayni metin zaten varsa (silinmemis) tekrar ice alma uyarisi.
  const textKey = (v) => normalizeKey(String(v).replace(/<[^>]*>/g, ''));
  const existingByText = new Map();
  for (const row of existingRows) {
    const k = textKey(row.description);
    if (k && !existingByText.has(`${row.type}|${k}`)) existingByText.set(`${row.type}|${k}`, row);
  }
  // Tek dogruluk kaynagi UsedIdentifier (canli + silinmis kimlikler, gizlilikten bagimsiz).
  const retired = new Set();
  const fileCodes = hasCode
    ? [...new Set(table.rows.map((row) => cellOf(row, col('code'))))].filter((code) => code && !existing.has(code))
    : [];
  if (fileCodes.length) {
    const used = await prisma.$queryRawUnsafe(
      'SELECT "value" FROM "UsedIdentifier" WHERE "projectId" = $1 AND "kind" = \'text_id\' AND "value" = ANY($2::text[])',
      projectId,
      fileCodes,
    );
    for (const r of used) retired.add(r.value);
    // Eski projelerde UsedIdentifier henüz doldurulmamış olabilir. Önizleme kayıt oluşturmaz.
    const historic = await prisma.auditLog.findMany({
      where: { projectId, textId: { in: fileCodes }, entityType: { in: ['requirement', 'testcase', 'glossary'] } },
      select: { textId: true },
      distinct: ['textId'],
    });
    for (const r of historic) retired.add(r.textId);
  }
  const rowTypeOf = (row) => {
    const raw = cellOf(row, typeCol);
    if (!raw) return { type: input.type };
    const parsed = parseRequirementType(raw, model);
    if (!parsed) return { type: input.type, warn: `Tip değeri tanınmadı (“${raw}”). Seçilen tip kullanıldı.` };
    return { type: parsed };
  };
  const codes = new Map();
  for (const row of table.rows) {
    const c = cellOf(row, col('code'));
    if (c) codes.set(c, (codes.get(c) || 0) + 1);
  }
  // Basliklar (bolum satirlari): (a) tanim bos, baslik/madde no dolu (DOORS "Object Heading");
  // (b) tanim kolonunda yalniz kisa baslik metni + madde no bulunan, geri kalani bos "seyrek"
  // satirlar ("3.2 Emniyet Gereksinimleri"). Zorunluluk dili ("-malidir", "shall") tasiyan satir
  // gereksinimdir. Basliklar varsayilan olarak secili degildir ama isaretlenerek ice alinabilir.
  const filledCounts = table.rows.map((row) => row.cells.filter(Boolean).length).sort((x, y) => x - y);
  const medianFilled = filledCounts[Math.floor(filledCounts.length / 2)] || 0;
  const OBLIGATION =
    /(mal[iı]d[iı]r|meli?dir|zorundad[iı]r|gerekir|gerekmektedir|ac[aeı]kt[iı]r|\b(shall|must|will)\b)/i;
  const isHeadingRow = (row) => {
    if (!hasDescription || cellOf(row, col('code'))) return false;
    const desc = cellOf(row, col('description'));
    if (!desc) return Boolean(cellOf(row, col('title')) || cellOf(row, secCol));
    const filled = row.cells.filter(Boolean).length;
    return filled <= 2 && medianFilled >= 4 && !cellOf(row, extCol) && !OBLIGATION.test(desc);
  };
  const headingCount = table.rows.filter(isHeadingRow).length;
  const useSectionAttr = headingCount > 0 && input.sectionAttribute !== false;
  if (useSectionAttr) {
    const live = defs.find((d) => d.key === SECTION_DEF.key);
    if (!live && !additions.some((def) => def.key === SECTION_DEF.key) && canCreate) {
      additions.push(normalizeDefinitionInput({ ...SECTION_DEF, entityType: 'requirement', required: false }));
      allDefs = [...defs, ...additions];
    }
  }
  const sectionDefAvailable = allDefs.some((d) => d.key === SECTION_DEF.key);
  // Dosya ici ust arama dizinleri (kod / harici no / madde no -> satir).
  const exactParents = new Map();
  const looseParents = new Map();
  const indexParent = (index, key, parent) => {
    if (!key) return;
    if (!index.has(key)) index.set(key, parent);
    else if (index.get(key)?.identity !== parent.identity) index.set(key, null);
  };
  const addParent = (values, parent) => {
    for (const value of values) {
      indexParent(exactParents, value, parent);
      indexParent(looseParents, normalizeKey(value), parent);
    }
  };
  for (const row of existingRows) {
    addParent([row.text_id, ...sourceFields.map((d) => attrStr(row, d.key)), attrStr(row, SECTION_NO_DEF.key)], {
      kind: 'existing',
      identity: row.id,
      id: row.id,
      type: row.type,
      code: row.text_id,
      locked: row.locked,
    });
  }
  const fileExtCounts = new Map();
  const matchedIds = new Set();
  for (const row of table.rows) {
    const type = rowTypeOf(row).type;
    const code = cellOf(row, col('code'));
    const ext = cellOf(row, extCol);
    const sec = cellOf(row, secCol);
    const key = extKey(type, ext);
    if (ext) fileExtCounts.set(key, (fileExtCounts.get(key) || 0) + 1);
    const matched = code ? existing.get(code) : ext ? existingByExt.get(key) : null;
    if (matched) matchedIds.add(matched.id);
    addParent([code, ext, sec], {
      kind: 'row',
      number: row.number,
      identity: matched?.id || `row:${row.number}`,
      heading: isHeadingRow(row),
      type,
      locked: matched?.locked,
      code: code || ext || sec,
    });
  }
  const resolveParent = (value) => {
    const index = exactParents.has(value) ? exactParents : looseParents;
    const key = index === exactParents ? value : normalizeKey(value);
    return index.has(key) ? index.get(key) || { kind: 'ambiguous' } : { kind: 'missing', code: value };
  };
  const viewIdColumn = table.headers.findIndex((h) => normalizeKey(h).startsWith('gitsisid'));
  // Normal guncelleme yolunun kapilari (bu eski ice alma yolu updateRequirementItem'i
  // kullanmaz): baskasinin duzenleme kilidi (423) ve changeRequiresRequest. Engellenen satir
  // hata olarak RAPORLANIR, asla zorlanmaz (degisiklik talebiyle uygulamak icin /reimport).
  // lockMap en fazla 5.000 kilit döndürür. Dosyanın en fazla 2.000 eşleşmesini sorgula.
  const existingIds = [...matchedIds];
  const editLocks = await lockMap(prisma, projectId, 'requirement', existingIds);
  const crBlocked = await changeRequestBlockedIds(prisma, projectId, 'requirement', existingIds);
  let currentSection = '';
  let rejectedCodes = 0;
  const rows = table.rows.map((row) => {
    const errors = [];
    const warnings = [];
    const heading = isHeadingRow(row);
    if (heading)
      currentSection = [cellOf(row, secCol), cellOf(row, col('title')) || cellOf(row, col('description'))]
        .filter(Boolean)
        .join(' ');
    const { type: rowType, warn: typeWarn } = rowTypeOf(row);
    if (typeWarn) warnings.push(typeWarn);
    if (rowType !== input.type && !target.types.includes(rowType))
      errors.push(`“${rowType}” bu dokümana içe alınamaz. İlgili gereksinim sayfasından içe alın.`);
    const rowPrefix = prefixOf(rowType);
    const code = cellOf(row, col('code'));
    const ext = cellOf(row, extCol);
    const key = extKey(rowType, ext);
    const extMatch = ext && existingByExt.get(key);
    const before = code ? existing.get(code) : extMatch || null;
    if (
      before &&
      ext &&
      sourceFields.some((d) => {
        const original = attrStr(before, d.key);
        return original && original !== ext;
      })
    )
      errors.push('Mevcut kaydın harici kimliği değiştirilemez. Kod ve Harici No eşleştirmesini kontrol edin.');
    if (
      ext &&
      (ambiguousExt.has(key) || fileExtCounts.get(key) > 1 || (code && extMatch && extMatch.id !== before?.id))
    )
      errors.push('Harici kimlik birden fazla kayda işaret ediyor. Kod ve kimlik sütunlarını kontrol edin.');
    if (viewIdColumn >= 0 && row.cells[viewIdColumn])
      errors.push('Bu satırı güncellemek için görünümün Excel’den güncelleme işlemini kullanın.');
    const sourceText = hasDescription
      ? cellOf(row, col('description')) || (heading ? cellOf(row, col('title')) : '')
      : '';
    const description = tableDescription(sourceText, before?.description, errors);
    if (!hasDescription) errors.push('METİN kolonu eşleştirilmedi.');
    else if (!description.replace(/<[^>]*>/g, '').trim()) errors.push('METİN boş olamaz.');
    const title = cellOf(row, col('title'));
    if (title && title.length > TITLE_MAX) errors.push(`BAŞLIK en fazla ${TITLE_MAX} karakter olabilir.`);
    if (hasCode && (code || viewIdColumn < 0)) {
      const number = code.startsWith(rowPrefix + '-') ? code.slice(rowPrefix.length + 1) : '';
      if (!/^\d{3,9}$/.test(number) || Number(number) < 1) {
        errors.push(`Kod biçimi: ${rowPrefix}-001`);
        rejectedCodes++;
      }
      if ((codes.get(code) || 0) > 1) errors.push('Dosyada aynı kod birden fazla kez bulunuyor.');
      if (!before && retired.has(code)) errors.push('Silinmiş bir gereksinimin kodu yeniden kullanılamaz.');
    }
    const field = hasField ? cellOf(row, col('field')) : before?.field || target.fieldFilter || null;
    if (hasField && !fields.some((f) => f.name === field)) errors.push('Alan adı geçersiz.');
    if (target.fieldFilter && field !== target.fieldFilter) errors.push('Alan, hedef dokümanın alanıyla uyuşmuyor.');
    if (before && (before.type !== rowType || (target.fieldFilter && before.field !== target.fieldFilter)))
      errors.push('Kod başka bir doküman veya tipin kapsamına ait.');
    if (before?.locked) errors.push('Gereksinim kilitli. Önce yetkili kişi kilidi açmalı.');
    const action = before ? 'update' : 'new';
    const actualType = before?.type || rowType;
    if (
      !allowed(perms, 'read', actualType, model) ||
      !allowed(perms, before ? 'write' : 'add_requirement', actualType, model)
    )
      errors.push('Bu satırdaki işlem için yetkiniz yok.');
    const attrInput = {};
    for (const mapping of mappings.filter((m) => m.target.startsWith('attribute:'))) {
      const key = mapping.target.slice(10);
      const value = row.cells[mapping.column];
      if (!value) continue; // Empty optional cells preserve existing values.
      const def = allDefs.find((d) => d.key === key);
      const normalized =
        def.dataType === 'number' && row.numericColumns?.includes(mapping.column)
          ? value
          : normalizeCellForDef(def, value);
      if (def.dataType === 'number' && /^[+-]?\d+$/.test(normalized) && !Number.isSafeInteger(Number(normalized)))
        errors.push(`“${def.label}” sayısal alanda tam saklanamaz. Metin türünde bir öznitelik seçin.`);
      attrInput[key] = normalized;
    }
    if (useSectionAttr && sectionDefAvailable && currentSection && !attrInput[SECTION_DEF.key])
      attrInput[SECTION_DEF.key] = currentSection;
    let attributes = {};
    try {
      attributes = validateAndMergeAttributes(allDefs, attrInput, before?.attributes || {}, { isCreate: !before });
    } catch (e) {
      errors.push(e.message);
    }
    // Ust gereksinim: agac ustu + birincil Satisfies bagi (hierarchy.js); kurallar tip bazli.
    let parent = null;
    const parentValue = cellOf(row, parentCol);
    if (parentValue) {
      const found = resolveParent(parentValue);
      if (found.kind === 'ambiguous') errors.push('Üst madde kimliği birden fazla satırla eşleşiyor.');
      else if (found.kind === 'missing')
        warnings.push(`Üst gereksinim “${found.code}” bulunamadığı için üst atanmadı.`);
      else if (found.kind === 'row' && found.heading)
        warnings.push(`“${found.code}” bir başlık satırı olduğu için üst gereksinim atanmadı.`);
      else if ((found.kind === 'row' && found.number === row.number) || (before && found.identity === before.id))
        errors.push('Satır kendi üstü olamaz.');
      else {
        const check = model.validateParentType({ type: rowType }, { type: found.type });
        if (!check.ok) warnings.push(`${check.error} Üst atanmadı (${found.code}).`);
        else if (
          !linkPermitted(
            perms,
            model.linkType(model.treeLinkType),
            { kind: 'requirement', node: { type: found.type } },
            { kind: 'requirement', node: { type: rowType } },
          )
        )
          errors.push('Üst gereksinim bağlantısı için yetkiniz yok.');
        else if (found.locked) warnings.push(`Üst gereksinim ${found.code} kilitli olduğu için üst atanmadı.`);
        else
          parent = {
            kind: found.kind,
            code: found.code,
            ...(found.kind === 'existing' ? { id: found.id } : { row: found.number }),
          };
      }
    }
    // Planlanan dogrulama yontemi: bos hucre mevcut degere dokunmaz; taninmayan deger satir hatasidir.
    let plannedMethod;
    const methodText = cellOf(row, methodCol);
    if (methodText) {
      try {
        plannedMethod = normalizePlannedMethod(methodText);
      } catch {
        errors.push(`Doğrulama yöntemi tanınmadı: "${methodText.slice(0, 40)}" (T, G, A, UB, M).`);
      }
    }
    const data = {
      description,
      ...(title ? { title } : {}),
      ...(field ? { field } : {}),
      ...(plannedMethod ? { plannedVerificationMethod: plannedMethod } : {}),
      attributes,
    };
    const blockedCodes = [];
    if (before && (parent || changesRow(before, data))) {
      const lock = editLocks.get(before.id);
      if (lock && lock.userId !== userId) {
        errors.push(`Gereksinim şu anda "${lock.name}" tarafından düzenleniyor.`);
        blockedCodes.push('ITEM_LOCKED');
      }
      if (crBlocked.has(before.id)) {
        errors.push(
          "Gereksinim imzalı bir belge baseline'ında; değişiklik talebi gerekir (yeniden içe aktarmada changeRequestId ile uygulayın).",
        );
        blockedCodes.push('CHANGE_REQUEST_REQUIRED');
      }
    }
    if (before?.locked) blockedCodes.unshift('APPROVAL_LOCKED');
    let duplicateOf = null;
    if (!before && description) {
      const dup = existingByText.get(`${rowType}|${textKey(description)}`);
      if (dup) {
        duplicateOf = dup.text_id;
        warnings.push(`Aynı metin zaten var: ${dup.text_id}.`);
      }
    }
    return {
      number: row.number,
      cells: row.cells,
      code,
      status: errors.length ? 'error' : heading ? 'heading' : action,
      action,
      type: rowType,
      errors,
      warnings,
      data,
      existingId: before?.id || null,
      ...(ext ? { sourceId: ext } : {}),
      ...(before ? { matchedCode: before.text_id } : {}),
      ...(blockedCodes.length ? { blockedCodes } : {}),
      ...(parent ? { parent } : {}),
      ...(duplicateOf ? { duplicateOf } : {}),
      ...(currentSection ? { section: currentSection } : {}),
    };
  });
  // Kod ve harici kimlik farklı sütunlardan aynı kayda ulaşabilir.
  const updates = new Map();
  for (const row of rows) {
    if (!row.existingId) continue;
    if (!updates.has(row.existingId)) updates.set(row.existingId, []);
    updates.get(row.existingId).push(row);
  }
  for (const claims of updates.values()) {
    if (claims.length < 2) continue;
    for (const row of claims) {
      row.errors.push('Birden fazla satır aynı kaydı güncelliyor.');
      row.status = 'error';
    }
  }
  // Normal duzenleme yolunun diger icerik kapilari: yasam dongusu (WORKFLOW_LOCKED / rol /
  // zorunlu alan) ve degisiklik notu politikasi (CHANGE_NOTE_REQUIRED). Kilit ve talep kapisi
  // gibi engellenen satir hata olarak raporlanir; commit on izlemeyi kilit altinda yeniden
  // hesapladigi icin ayni karar orada da gecerlidir (hatali satir secilemez).
  const changeNote = bodyNote(input);
  const existingById = new Map(existingRows.map((r) => [r.id, r]));
  const changed = rows.filter(
    (row) => row.existingId && (row.parent || changesRow(existingById.get(row.existingId), row.data)),
  );
  const changedIds = [...new Set(changed.map((row) => row.existingId))];
  const level = currentClearance() ?? 1;
  // Gizli bir yerleşim varsa yalnız zaten okunabilen madde kimliği döner.
  const placements = changedIds.length
    ? await prisma.$queryRaw`
    SELECT n."requirementId", CASE WHEN GREATEST(n."clearanceLevel", d."clearanceLevel") <= ${level}
                                   THEN d.id ELSE NULL END AS "documentId"
      FROM "DocumentNode" n JOIN "Document" d ON d.id = n."documentId" AND d."projectId" = n."projectId"
     WHERE n."projectId" = ${projectId} AND n."requirementId" = ANY(${changedIds}::text[])`
    : [];
  const placementByItem = new Map(placements.map((p) => [p.requirementId, p.documentId]));
  const documentChecks = new Map();
  const checkDocument = async (itemId) => {
    if (!placementByItem.has(itemId)) return;
    const docId = placementByItem.get(itemId);
    if (!docId) throw bad('PERMISSION_DENIED', 'Bu satırdaki işlem için yetkiniz yok.', 403);
    if (input.documentId && input.documentId !== docId)
      throw bad(
        'IMPORT_DOCUMENT_MISMATCH',
        'Bu gereksinim farklı bir dokümanda. Güncelleme için kendi dokümanını seçin.',
        409,
      );
    if (!documentChecks.has(docId))
      documentChecks.set(docId, importDocumentForWrite(prisma, projectId, docId, input.req || { auth: { userId } }));
    await documentChecks.get(docId);
  };
  for (const row of changed) {
    const before = existingById.get(row.existingId);
    const { assertWorkflowAllowsEditTx } = await import('./workflowRoutes.js');
    const checks = [
      () => checkDocument(before.id),
      () =>
        assertWorkflowAllowsEditTx(prisma, projectId, 'requirement', before, {
          req: input.req,
          next: { ...before, ...row.data },
        }),
      () =>
        project.changeNoteRequired !== 'never' &&
        assertChangeNoteTx(prisma, projectId, 'requirement', before.id, changeNote),
    ];
    for (const check of checks) {
      try {
        await check();
      } catch (e) {
        if (!e?.code || !e.status || e.status >= 500) throw e;
        // Ownership and workflow checks may report the same lock.
        if (!row.blockedCodes?.includes(e.code)) {
          row.errors.push(e.message);
          row.blockedCodes = [...(row.blockedCodes || []), e.code];
        }
        row.status = 'error';
        // Belgeye erişim yoksa not politikası belge kodunu açığa çıkarmamalı.
        if (e.status === 403 || e.status === 404) break;
      }
    }
  }
  const digest = createHash('sha256');
  digest.update(
    JSON.stringify({
      projectId,
      userId,
      table,
      input: {
        targetId: input.targetId,
        type: input.type,
        sectionAttribute: input.sectionAttribute,
        documentId: input.newDocument ? 'new' : input.documentId || null,
        // Not ozete girmez: etkisi satir durumunda zaten gorunur, aktarma aninda yazilan not onizlemeyi eskitmez.
        placements: changedIds.map((id) => [id, placementByItem.get(id) ?? null]),
      },
      target,
      mappings,
      defs,
      fields,
    }),
  );
  // JSON records are delimited; project-wide history is not copied into one giant string.
  for (const row of existingRows) digest.update('\n').update(JSON.stringify(row));
  digest.update('\npreview');
  for (const row of rows) digest.update('\n').update(JSON.stringify(row));
  const fingerprint = digest.digest('hex');
  return {
    sheetName: table.sheetName,
    sheets: table.sheets,
    sheetInfo: table.sheetInfo,
    ...(table.structure && { structure: table.structure }),
    encoding: table.encoding,
    delimiter: table.delimiter,
    headerRow: table.headerRow,
    detectedHeaderRow: table.detectedHeaderRow,
    headers: table.headers,
    mappings,
    rows,
    fingerprint,
    prefix,
    codeFormat: hasCode ? { column: col('code').column, rejected: rejectedCodes, example: `${prefix}-001` } : null,
    additions,
    canCreateAttributes: canCreate,
    types: target.types,
    hasDescription,
    sectionAttribute: useSectionAttr,
    ignoredColumns: mappings
      .filter((m) => m.target === 'ignore' && m.filled > 0)
      .map((m) => ({ column: m.column, header: m.header, reason: m.reason })),
    counts: {
      heading: rows.filter((r) => r.status === 'heading').length,
      warning: rows.filter((r) => r.status !== 'error' && r.warnings?.length).length,
    },
    summary: {
      new: rows.filter((r) => r.status === 'new').length,
      update: rows.filter((r) => r.status === 'update').length,
      error: rows.filter((r) => r.status === 'error').length,
    },
  };
}

/**
 * Hedef gereksinim belgesi (istege bagli `documentId`): belge yonetimi izni, belgenin gereksinim
 * kabul etmesi ve yasam dongusu kilidi — elle yerlestirmeyle ayni kurallar. Belge okuyanin
 * gizlilik seviyesiyle bulunur.
 */
async function importDocumentForWrite(db, projectId, documentId, req) {
  const { loadDocumentForWrite } = await import('./specDocuments.js');
  const doc = await loadDocumentForWrite(projectId, documentId, req, db);
  const round = await db.documentApprovalRound.findFirst({
    where: { documentId, status: 'open' },
    select: { id: true },
  });
  if (round)
    throw bad('IMPORT_DOCUMENT_REVIEW', 'Açık onay turu tamamlandıktan sonra tabloyu yeniden içe aktarın.', 409);
  return doc;
}

async function placementTarget(tx, projectId, userId, documentId, req) {
  const perms = await permissions(tx, userId, projectId);
  if (!perms.manage_documents?.enabled)
    throw bad('PERMISSION_DENIED', 'Belgeye yerleştirmek için belge yönetimi (manage_documents) yetkisi gerekir.', 403);
  let doc;
  try {
    doc = await importDocumentForWrite(tx, projectId, documentId, req || { auth: { userId } });
  } catch (e) {
    if (e.code === 'DOCUMENT_NOT_FOUND') throw bad('IMPORT_DOCUMENT_NOT_FOUND', 'Hedef belge bulunamadı.', 404);
    if (e.code && e.status && e.status < 500) throw bad(e.code, e.message, e.status);
    throw e;
  }
  const docType = await tx.documentType.findUnique({
    where: { projectId_key: { projectId, key: doc.typeKey } },
  });
  const kinds = docType?.nodeKinds || [];
  if (kinds.length && !kinds.includes('requirement'))
    throw bad('IMPORT_DOCUMENT_KIND', `"${doc.code}" belgesine gereksinim eklenemez.`, 409);
  // Belge tipinin gereksinim tipi listesi bossa her tip kabul edilir.
  const types = docType?.reqTypes || [];
  return { doc, accepts: (type) => !types.length || types.includes(type) };
}

export async function commitRequirementImport(prisma, projectId, userId, table, input) {
  if (
    !Array.isArray(input.selectedRows) ||
    !input.selectedRows.length ||
    input.selectedRows.length > MAX_ROWS ||
    input.selectedRows.some((n) => !Number.isInteger(n)) ||
    new Set(input.selectedRows).size !== input.selectedRows.length
  )
    throw bad('INVALID_SELECTION', 'Geçerli ve benzersiz satırlar seçin.');
  // Dosyali istekte govde, erisim kapsami kurulduktan sonra okunur. Not islem acilmadan kapsama yazilir ki
  // dokuman kapilari ve veritabani kurali da ayni gerekceyi gorsun.
  const changeNote = optionalChangeNote(input);
  if (changeNote) setScopeValue('changeReason', changeNote);
  return prisma.$transaction(
    async (tx) => {
      // Baseline restore / agac islemleriyle AYNI proje kilidi (BSL-14): siralanir.
      await lockProject(tx, projectId);
      // Kilit beklerken değişmiş olabilecek üyeliği, oturumu ve iş akışı rolünü yeniden oku.
      const req = input.req ? await requestAfterLock(tx, input.req, projectId) : undefined;
      if (req) {
        if (req.auth.userId !== userId || req.auth.clearanceLevel < (currentClearance() ?? 1))
          throw bad('PROJECT_ACCESS_DENIED', 'Aktif proje üyeliği gerekli.', 403);
        await userPermissions(tx, req);
        setCurrentModel(await getModel(tx, projectId));
      }
      await assertFullProjectClearance(tx, projectId);
      const [lockedProject] = await tx.$queryRaw`SELECT "archivedAt" FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
      if (lockedProject?.archivedAt) throw bad('PROJECT_ARCHIVED', 'Arşivdeki projeye içe aktarım yapılamaz.', 409);
      await tx.$queryRaw`SELECT id FROM "Requirement" WHERE "projectId" = ${projectId}
        AND "clearanceLevel" <= ${currentClearance() ?? 5} ORDER BY id FOR UPDATE`;
      // Onizleme istegi islem disinda calisir: gerekce kurali kapali, gerekce basligi yoktur. Ayni satirlar ayni
      // sonucu versin diye burada da oyle hesaplanir. Kural asagida, her yazmadan once uygulanir.
      const scoped = getScopeValue('changeReason') ?? null;
      const [rule] = await tx.$queryRaw`SELECT COALESCE(current_setting('gitsis.reason_rule', true), '') AS value`;
      setScopeValue('changeReason', null);
      await tx.$queryRaw`SELECT set_config('gitsis.reason_rule', '', true)`;
      let preview;
      try {
        preview = await previewRequirementImport(tx, projectId, userId, table, { ...input, req });
      } finally {
        setScopeValue('changeReason', scoped);
      }
      await tx.$queryRaw`SELECT set_config('gitsis.reason_rule', ${rule.value}, true)`;
      if (preview.fingerprint !== input.fingerprint)
        throw bad(
          'IMPORT_STALE_PREVIEW',
          'Dosya, eşleştirmeler veya proje verisi değişti. Ön izlemeyi yenileyin.',
          409,
        );
      const previewByNumber = new Map(preview.rows.map((row) => [row.number, row]));
      const selectedNumbers = new Set(input.selectedRows);
      const chosen = input.selectedRows.map((number) => previewByNumber.get(number));
      if (chosen.some((row) => row?.parent?.kind === 'row' && !selectedNumbers.has(row.parent.row)))
        throw bad('IMPORT_PARENT_SELECTION', 'Üst maddeyi de seçin veya üst sütununun eşleştirmesini değiştirin.');
      if (chosen.some((row) => !row || row.status === 'error'))
        throw bad('INVALID_IMPORT_ROWS', 'Seçimde hatalı veya bulunamayan satırlar var.');
      let target = null;
      let createdType = null;
      if (input.newDocument) {
        if (!chosen.some((row) => row.action === 'new'))
          throw bad('IMPORT_NEW_DOCUMENT_EMPTY', 'Yeni dokümana eklenecek yeni satır seçilmedi.', 409);
        const { doc, type } = await createImportDocumentTx(tx, req, projectId, {
          ...input.newDocument,
          cmsProof: input.cmsProof,
          fileName: input.sourceName,
        });
        target = { doc, accepts: () => true };
        createdType = type;
      } else if (input.documentId) {
        target = await placementTarget(tx, projectId, userId, input.documentId, req);
        if (chosen.some((row) => row.action === 'new' && target.accepts(row.type)))
          await assertReviewReasonTx(tx, target.doc.id, changeNote);
      }
      const batchId = randomUUID();
      // Dosyadan gelen acik kimlikler ONCE kalici kayda yazilir (sayac ileri alinir; onceden
      // kullanilmissa satir hatasi). Sonra yalniz GEREKEN kadar kimlik uretilir (tip basina).
      for (const row of chosen) {
        if (row.action === 'new' && row.code && !(await registerTextId(tx, projectId, row.code)))
          throw bad(
            'IMPORT_CODE_ALREADY_USED',
            `Satır ${row.number}: ${row.code} kodu daha önce kullanıldığı için yeniden kullanılamaz.`,
            409,
          );
      }
      const idsByType = new Map();
      const autoRows = chosen.filter((row) => row.action === 'new' && !row.code);
      const documentIds = target
        ? await nextTdk28Ids(tx, projectId, target.doc, {
            count: autoRows.filter((r) => target.accepts(r.type)).length,
          })
        : null;
      for (const type of new Set(chosen.map((row) => row.type))) {
        if (documentIds && target.accepts(type)) {
          idsByType.set(type, documentIds);
          continue;
        }
        const count = autoRows.filter((row) => row.type === type).length;
        idsByType.set(type, await nextTextIdBatch(tx, projectId, type, false, count));
      }
      for (const def of preview.additions) {
        if (!chosen.some((row) => row.data.attributes[def.key] !== undefined)) continue;
        const created = await tx.attributeDefinition.create({ data: { projectId, ...def } });
        await tx.auditLog.create({
          data: {
            projectId,
            entityType: 'attribute',
            entityId: created.id,
            action: 'ATTRIBUTE_CREATE',
            actor: userId,
            clearanceLevel: 1,
            message: `İçe aktarma sırasında öznitelik oluşturuldu: ${def.label}`,
          },
        });
      }
      const result = { created: 0, updated: 0, parentsLinked: 0, batchId, rows: [] };
      const updates = [];
      let protectedChanges = false;
      const project = await tx.project.findUnique({ where: { id: projectId } });
      // Normal olusturma yoluyla ayni yazar: kullanicinin gorunen adi (createRequirementTx).
      const importer = await tx.user.findUnique({ where: { id: userId }, select: { name: true, username: true } });
      const authorName = (importer?.name || '').trim() || importer?.username || userId;
      const idByRow = new Map();
      // K1-6: icerigi degisen kayitlar; supheli isaretlemesi dongu sonunda TEK cagriyla (ayni nedenler,
      // ortak alt ogeye tek bildirim).
      const contentChangedIds = [];
      for (const item of chosen) {
        let row;
        let before;
        let resetCount = 0;
        if (item.action === 'new') {
          let partNo = null;
          try {
            partNo = await allocatePartNo(tx, projectId, null, project);
          } catch {
            /* same optional allocation as ordinary creation */
          }
          row = await tx.requirement.create({
            data: {
              projectId,
              text_id: item.code || idsByType.get(item.type).shift(),
              type: item.type,
              title: '',
              ...item.data,
              author: authorName,
              // Belgeye eklenecek yeni gereksinim en az belgenin etiketini tasir.
              clearanceLevel: target?.accepts(item.type) ? Math.max(target.doc.clearanceLevel || 1, 1) : 1,
              partNo,
            },
          });
          result.created++;
          if (partNo)
            await tx.auditLog.create({
              data: {
                projectId,
                entityType: 'requirement',
                entityId: row.id,
                textId: partNo,
                action: 'PARTNO_ASSIGN',
                field: PART_NO_AUDIT_FIELD,
                newValue: partNo,
                actor: userId,
                clearanceLevel: row.clearanceLevel,
              },
            });
        } else {
          before = await tx.requirement.findUnique({ where: { id: item.existingId } });
          // 5a: icerik degistiyse surum artar (iyimser kilit + ItemVersion kaydi).
          const bump = changesRow(before, item.data);
          if (!bump) {
            // Hicbir alan degismedi: yazma, sayac ve denetim satiri yok.
            idByRow.set(item.number, before.id);
            result.rows.push({
              number: item.number,
              id: before.id,
              code: before.text_id,
              status: item.action,
              type: before.type,
              unchanged: true,
            });
            continue;
          }
          await assertChangeNoteTx(tx, projectId, 'requirement', before.id, changeNote);
          const contentChanged = contentFieldsChanged(before, item.data);
          // Normal duzenleme yolu (TRC-02): icerik degisince verilmis oylar gecersizlesir ve onay
          // Beklemede'ye doner (kilit/yasam dongusu/not/talep kapilari on izlemede satir hatasi).
          if (contentChanged) resetCount = await resetVotes(tx, projectId, 'requirement', before.id);
          if (resetCount || before.approvalStatus !== 'Pending' || before.locked) protectedChanges = true;
          updates.push(before);
          await setVersionMeta(tx, { itemId: before.id, actor: userId, note: changeNote, source: 'import' });
          row = await tx.requirement.update({
            where: { id: before.id },
            data: {
              ...item.data,
              version: { increment: 1 },
              ...(contentChanged ? { approvalStatus: 'Pending', locked: false } : {}),
            },
          });
          result.updated++;
        }
        idByRow.set(item.number, row.id);
        const audit = await tx.auditLog.create({
          data: {
            projectId,
            entityType: 'requirement',
            entityId: row.id,
            textId: row.text_id,
            action: item.action === 'new' ? 'CREATE' : 'UPDATE',
            actor: userId,
            clearanceLevel: row.clearanceLevel,
            message: `Tablodan içe alındı: ${table.sheetName}, satır ${item.number} [ice alma ${batchId.slice(0, 8)}]`,
            ...((before || target) && changeNote ? { reason: changeNote } : {}),
          },
        });
        if (resetCount > 0)
          await tx.auditLog.create({
            data: {
              projectId,
              entityType: 'requirement',
              entityId: row.id,
              textId: row.text_id,
              action: 'APPROVAL_RESET',
              actor: userId,
              oldValue: String(resetCount),
              clearanceLevel: row.clearanceLevel,
              message: `${resetCount} onay/ret oyu geçersiz kılındı (içerik değişti). Onay durumu Beklemede.`,
            },
          });
        if (before && contentFieldsChanged(before, item.data)) {
          const {
            text_id,
            title,
            description,
            type,
            field,
            status,
            approvalStatus,
            locked,
            attributes,
            author,
            relatedDocuments,
          } = before;
          await tx.requirementHistory.create({
            data: {
              projectId,
              requirementId: row.id,
              version: await nextHistoryVersion(tx, row.id),
              text_id,
              title,
              description,
              type,
              field,
              status,
              approvalStatus,
              locked,
              attributes,
              author,
              relatedDocuments,
              changedBy: userId,
              auditLogId: audit.id,
            },
          });
          // Faz 0 (Y-2): asagi (Satisfies/Verifies) + yukari (ust Satisfies); dongu sonunda.
          if (await suspectContentChangedTx(tx, 'requirement', before, item.data)) contentChangedIds.push(row.id);
        }
        result.rows.push({ number: item.number, id: row.id, code: row.text_id, status: item.action, type: row.type });
      }
      // K2-6: degistiren bilinir (neden satirinda changedBy; kendi degisikligi icin bildirim yok).
      if (contentChangedIds.length)
        await markSuspectForContentChange(tx, projectId, contentChangedIds, 'requirement', { actor: userId });
      // Ust gereksinim atamasi (agac ustu + birincil Satisfies bagi): tum satirlar olustuktan
      // SONRA, boylece dosya icindeki ust satirlar da (sirasindan bagimsiz) baglanabilir.
      for (const item of chosen) {
        if (!item.parent) continue;
        const childId = idByRow.get(item.number);
        const parentId = item.parent.kind === 'existing' ? item.parent.id : idByRow.get(item.parent.row);
        const resultRow = result.rows.find((r) => r.number === item.number);
        if (!parentId) {
          resultRow.parentSkipped = `Ust satir secilmedi: ${item.parent.code}`;
          continue;
        }
        if (item.action !== 'new') await assertChangeNoteTx(tx, projectId, 'requirement', childId, changeNote);
        const moved = await setParentTx(tx, projectId, childId, parentId, {
          actor: userId,
          message: `Tablodan içe aktarma: üst gereksinim ${item.parent.code} [ice alma ${batchId.slice(0, 8)}]`,
        });
        if (moved.changed || moved.linkCreated) {
          if (item.action !== 'new') protectedChanges = true;
          result.parentsLinked++;
          resultRow.parent = item.parent.code;
        }
      }
      // Hedef belge secildiyse YENI gereksinimler dosya sirasiyla belgenin sonuna eklenir (ayni
      // islem: ya hepsi ya hicbiri). Guncellenen kayitlarin belgedeki yeri degismez; tipi belgeye
      // uymayan satirlar belgesiz kalir ve sayisi yanitta bildirilir.
      if (target) {
        const created = result.rows.filter((r) => r.status === 'new').sort((a, b) => a.number - b.number);
        const fitting = created.filter((r) => target.accepts(r.type));
        const { appendRequirementNodesTx } = await import('./specDocuments.js');
        await appendRequirementNodesTx(
          tx,
          projectId,
          target.doc,
          fitting.map((r) => ({ id: r.id, text_id: r.code })),
          userId,
        );
        result.document = {
          id: target.doc.id,
          code: target.doc.code,
          title: target.doc.title,
          placed: fitting.length,
          skipped: created.length - fitting.length,
        };
        // Belge haritasi: belgeye giren maddeler icin belgenin belge baglarinin madde kurallari
        // (bag kurmayla ayni yetki: manage_data_model ya da iki belge de belgeye ozel; aksi halde
        // hicbir sey yazilmaz ve eksikler missingRules olarak doner). Bagsiz belgede tek sorgu.
        result.missingRules = fitting.length
          ? (
              await ensureRulesForDocumentTx(tx, projectId, target.doc.id, {
                actor: userId,
                canManageModel: async () =>
                  Boolean((await permissions(tx, userId, projectId)).manage_data_model?.enabled),
              })
            ).missingRules
          : [];
      }
      await tx.auditLog.create({
        data: {
          projectId,
          entityType: 'project',
          entityId: projectId,
          action: 'IMPORT_BATCH',
          actor: userId,
          clearanceLevel: 1,
          ...(changeNote ? { reason: changeNote } : {}),
          message: `Tablodan toplu içe aktarma [${batchId}]: ${table.sheetName}, ${result.created} yeni kayıt, ${result.updated} güncelleme, ${result.parentsLinked} üst bağlantısı.`,
        },
      });
      if (result.created || result.updated || result.parentsLinked) {
        result.undoId = await recordImportTx(tx, projectId, userId, {
          id: batchId,
          kind: createdType ? 'document' : 'table',
          documentId: result.document?.placed ? result.document.id : null,
          createdTypeId: createdType?.id ?? null,
          sourceName: input.sourceName,
          createdIds: result.rows.filter((row) => row.status === 'new').map((row) => row.id),
          updates,
          protectedChanges,
          parentsLinked: result.parentsLinked,
        });
      }
      result.skipped = skippedRows(preview.rows, selectedNumbers);
      return result;
    },
    { timeout: 120000, maxWait: 10000, isolationLevel: 'Serializable' },
  );
}

export function requirementImportRouter(prisma) {
  const router = express.Router({ mergeParams: true });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, fields: 14, fieldSize: 256 * 1024, files: 1 },
    // Tarayici dosya adini UTF-8 gonderir (documents.js ile ayni).
    defParamCharset: 'utf8',
  });
  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      const conflict = ['P2002', 'P2034'].includes(e.code);
      res.status(conflict ? 409 : e.status || 500).json({
        error: conflict
          ? 'Proje verisi değişti. Ön izlemeyi yenileyin.'
          : e.status
            ? e.message
            : 'İçe aktarma tamamlanamadı.',
        ...(conflict
          ? { code: 'IMPORT_STALE_PREVIEW' }
          : e[IMPORT_ERROR] || (e.status < 500 && /^[A-Z][A-Z_]+$/.test(e.code || ''))
            ? { code: e.code, ...(e.extra || {}) }
            : {}),
      });
    }
  };
  router.get(
    '/targets',
    wrap(async (req, res) => res.json(await importTargets(prisma, req.params.pid, req.auth.userId))),
  );
  router.post(
    '/:action(preview|commit)',
    uploadGate,
    (req, res, next) =>
      upload.single('file')(req, res, (err) =>
        err
          ? res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
              error: 'Dosya yüklenemedi (en fazla 5 MB).',
              code: err.code === 'LIMIT_FILE_SIZE' ? 'UPLOAD_LIMIT_EXCEEDED' : 'INVALID_UPLOAD',
            })
          : next(),
      ),
    wrap(async (req, res) => {
      if (!req.file?.size) throw bad('FILE_REQUIRED', 'Bir dosya seçin.');
      const targets = await importTargets(prisma, req.params.pid, req.auth.userId);
      if (!targets.some((target) => target.id === req.body.targetId && target.types.includes(req.body.type)))
        throw bad('INVALID_IMPORT_TARGET', 'Bu hedef için içe aktarma yetkiniz yok.', 403);
      await assertFullProjectClearance(prisma, req.params.pid);
      const meta = JSON.stringify({
        ext: path.extname(req.file.originalname).toLowerCase(),
        sheetName: req.body.sheetName,
        headerRow: req.body.headerRow,
        encoding: req.body.encoding,
        delimiter: req.body.delimiter,
      });
      if (Buffer.byteLength(meta) > 1024) throw bad('INVALID_REQUEST', 'Tablo seçimi geçersiz.');
      let table;
      try {
        table = await runXlsxTask('requirement-table', Buffer.concat([Buffer.from(meta + '\n'), req.file.buffer]));
      } catch (e) {
        if (!e.status) throw e;
        throw bad(e.code, e.message, e.status);
      }
      const input = {
        sectionAttribute: req.body.sectionAttribute === undefined ? undefined : req.body.sectionAttribute !== 'false',
        targetId: req.body.targetId,
        type: req.body.type,
        mapping: json(req.body.mapping, null),
        selectedRows: json(req.body.selectedRows, []),
        fingerprint: req.body.fingerprint,
        // Önizleme ve kayıt aynı hedefe bağlıdır. Yeni gereksinimler bu belgeye eklenir.
        documentId: req.body.documentId || null,
        // Yeni dokuman: { title, clearanceLevel?, code?, documentNumber?, cmsRequestId? }.
        newDocument: newDocumentInput(json(req.body.newDocument, null)),
        sourceName: req.file.originalname,
        // Istege bagli degisiklik notu (proje politikasi changeNoteRequired; normal yolla ayni alan).
        changeNote: bodyNote(req.body),
        req,
      };
      if (input.newDocument && input.documentId)
        throw bad('INVALID_FIELD', 'Yeni doküman ile var olan doküman birlikte seçilemez.');
      if (input.newDocument && req.params.action === 'commit')
        input.cmsProof = await prepareImportDocument(req, input.newDocument);
      const result =
        req.params.action === 'preview'
          ? await previewRequirementImport(prisma, req.params.pid, req.auth.userId, table, input)
          : await commitRequirementImport(prisma, req.params.pid, req.auth.userId, table, input);
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );
  return router;
}
