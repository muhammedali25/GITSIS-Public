// ============================================================================
//  attributes.js  —  Modular, project-scoped attribute engine (JSONB backed).
//
//  Instead of hard-coding columns like `priority` or `dal_level` on the
//  Requirement/TestCase tables, values now live in a single JSONB column
//  (`attributes`). What keys are legal, their type, and their allowed
//  values ('select' options, required-ness, defaults) is described by
//  per-project `AttributeDefinition` rows — editable at runtime through the
//  API, with no schema migration needed to add a new attribute.
//
//  Every new project is seeded with one built-in definition — Priority —
//  which is on by default but, unlike before, is NOT protected: it can be
//  deleted like any other attribute. DAL Level is no longer seeded at all;
//  projects that want it can add it back via the Attribute Manager. Backend
//  request handlers still accept `priority`/`dal_level` as legacy top-level
//  fields for backward compatibility with older clients, and API responses
//  are "flattened" so `row.priority` / `row.dal_level` keep working for any
//  consumer that hasn't moved to reading `row.attributes` directly.
// ============================================================================

export const ATTRIBUTE_DATA_TYPES = ['text', 'number', 'boolean', 'date', 'select'];
export const ATTRIBUTE_ENTITY_TYPES = ['requirement', 'testcase', 'both'];

// Legacy top-level keys that are folded into `attributes` for backward
// compatibility with request bodies that still send them at the top level.
export const LEGACY_ATTRIBUTE_KEYS = ['priority', 'dal_level'];

// --- Built-in ("system") attribute definitions, seeded for every new project.
//     Only Priority ships by default now; DAL Level is no longer a built-in —
//     projects that want it can add it back via the Attribute Manager (or it
//     already exists, unprotected, on projects created before this change).
//     Priority itself is intentionally NOT "system" — it's on by default but
//     can be removed like any other attribute if a project doesn't need it.
export function defaultAttributeDefinitions() {
  return [
    {
      entityType: 'both',
      key: 'priority',
      label: 'Priority',
      dataType: 'select',
      options: [
        { value: 'High', label: 'High' },
        { value: 'Medium', label: 'Medium' },
        { value: 'Low', label: 'Low' },
      ],
      required: false,
      defaultValue: 'Medium',
      order: 0,
      system: false,
    },
  ];
}

// Seeds the default Priority definition for a brand-new project. Safe to
// call more than once (skipDuplicates).
export async function seedDefaultAttributeDefinitions(prisma, projectId) {
  await prisma.attributeDefinition.createMany({
    data: defaultAttributeDefinitions().map((d) => ({ ...d, projectId })),
    skipDuplicates: true,
  });
}

// One-time backfill for projects created before Priority/DAL Level stopped
// being "system"-protected: clears the old `system: true` flag so they can
// now be deleted like any other attribute (DAL Level), or removed if a
// project doesn't want Priority either. Safe to call repeatedly. Returns the
// number of rows updated.
export async function unlockLegacyBuiltinAttributes(prisma) {
  const result = await prisma.attributeDefinition.updateMany({
    where: { key: { in: ['priority', 'dal_level'] }, system: true },
    data: { system: false },
  });
  return result.count;
}

// Fetches the attribute definitions that apply to a given entity type
// ('requirement' | 'testcase'), including the entityType='both' ones.
export async function listDefs(prisma, projectId, entityType) {
  return prisma.attributeDefinition.findMany({
    where: { projectId, entityType: { in: [entityType, 'both'] } },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
  });
}

// Requirement/TestCase cekirdek kolon adlari: oznitelik anahtari bunlardan biri
// olamaz; flatten() de cekirdek alanlari HER ZAMAN oznitelik degerinin onune koyar.
export const RESERVED_ATTRIBUTE_KEYS = [
  'steps',
  'preconditions',
  'verificationMethod',
  'verificationStatus',
  'runs',
  'id',
  'projectId',
  'parentId',
  'text_id',
  'title',
  'description',
  'type',
  'field',
  'status',
  'attributes',
  'author',
  'approvalStatus',
  'locked',
  'clearanceLevel',
  'relatedDocuments',
  'sourceDocumentId',
  'sourceStart',
  'sourceEnd',
  'sourceQuote',
  'sourceDocumentName',
  'assigneeId',
  'assigneeIds',
  'assignees',
  'partNo',
  'partNoBlock',
  'componentId',
  'createdAt',
  'updatedAt',
  'project',
  'sourceDocument',
  'parent',
  'component',
  'children',
  'history',
  'assignee',
];

const bad = (message, attributeCode, status = 400) => Object.assign(new Error(message), { status, attributeCode });

function slugifyKey(label) {
  // Turkce harfler ASCII karsiligina cevrilir (Dogrulama Yontemi -> dogrulama_yontemi);
  // aksi halde "Aciklama"/"Sorumlu Kisi" gibi basliklar anlamsiz/bos anahtar uretirdi.
  return String(label || '')
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const LABEL_MAX = 120;
const KEY_MAX = 64;
const OPTIONS_MAX = 200;
const OPTION_MAX = 200;

const noNul = (v) => String(v ?? '').replaceAll('\u0000', ''); // REQ-18: NUL PostgreSQL'e yazilamaz

export function normalizeDefinitionInput(body) {
  const b = body || {};
  const label = noNul(b.label || '').trim();
  if (!label) throw bad('Öznitelik etiketi zorunlu.', 'INVALID_ATTRIBUTE_DEFINITION');
  if (label.length > LABEL_MAX)
    throw bad(`Öznitelik etiketi en fazla ${LABEL_MAX} karakter olabilir.`, 'INVALID_ATTRIBUTE_DEFINITION');
  // REQ-32: tanimsiz/desteklenmeyen tur sessizce 'text'/'both'a cevrilmez (400).
  if (b.entityType != null && b.entityType !== '' && !ATTRIBUTE_ENTITY_TYPES.includes(b.entityType)) {
    throw bad(`Geçersiz entityType: ${ATTRIBUTE_ENTITY_TYPES.join(' | ')} olmalı.`, 'INVALID_ATTRIBUTE_DEFINITION');
  }
  if (b.dataType != null && b.dataType !== '' && !ATTRIBUTE_DATA_TYPES.includes(b.dataType)) {
    throw bad(`Geçersiz dataType: ${ATTRIBUTE_DATA_TYPES.join(' | ')} olmalı.`, 'INVALID_ATTRIBUTE_DEFINITION');
  }
  const entityType = ATTRIBUTE_ENTITY_TYPES.includes(b.entityType) ? b.entityType : 'both';
  const dataType = ATTRIBUTE_DATA_TYPES.includes(b.dataType) ? b.dataType : 'text';
  if (b.multiple && dataType !== 'select')
    throw bad('Çoklu seçim yalnızca seçim listelerinde kullanılabilir.', 'INVALID_ATTRIBUTE_DEFINITION');
  const key = slugifyKey(b.key || label);
  if (!key) throw bad('Geçersiz öznitelik anahtarı.', 'INVALID_ATTRIBUTE_DEFINITION');
  if (key.length > KEY_MAX)
    throw bad(`Öznitelik anahtarı en fazla ${KEY_MAX} karakter olabilir.`, 'INVALID_ATTRIBUTE_DEFINITION');
  if (RESERVED_ATTRIBUTE_KEYS.some((r) => r.toLowerCase() === key)) {
    throw bad(
      `“${key}” ayrılmış bir alan adı olduğu için öznitelik anahtarı olarak kullanılamaz.`,
      'INVALID_ATTRIBUTE_DEFINITION',
    );
  }

  let options = null;
  if (dataType === 'select') {
    const rawOptions = Array.isArray(b.options) ? b.options : [];
    if (rawOptions.length > OPTIONS_MAX)
      throw bad(`En fazla ${OPTIONS_MAX} seçenek tanımlanabilir.`, 'INVALID_ATTRIBUTE_DEFINITION');
    options = rawOptions
      .map((o) => {
        if (typeof o === 'string') return { value: noNul(o).trim(), label: noNul(o).trim() };
        const value = noNul(o?.value ?? '').trim();
        const optLabel = noNul(o?.label ?? value).trim();
        return value ? { value, label: optLabel || value } : null;
      })
      .filter(Boolean);
    if (options.length === 0)
      throw bad('Seçim (select) tipi öznitelik için en az bir seçenek gerekli.', 'INVALID_ATTRIBUTE_DEFINITION');
    if (options.some((o) => o.value.length > OPTION_MAX || o.label.length > OPTION_MAX)) {
      throw bad(`Seçenek en fazla ${OPTION_MAX} karakter olabilir.`, 'INVALID_ATTRIBUTE_DEFINITION');
    }
    if (new Set(options.map((o) => o.value)).size !== options.length)
      throw bad('Seçenek değerleri tekrar edemez.', 'INVALID_ATTRIBUTE_DEFINITION');
  }

  const multiple = dataType === 'select' && b.multiple === true;
  const defaultValue =
    b.defaultValue != null && b.defaultValue !== ''
      ? Array.isArray(b.defaultValue)
        ? JSON.stringify(b.defaultValue)
        : noNul(b.defaultValue)
      : null;
  // REQ-32: gecersiz varsayilan deger TANIM aninda reddedilir; aksi halde her
  // yeni kayit olusturma "kalici 400"e donerdi.
  if (defaultValue != null) {
    try {
      coerceValue({ label, dataType, options, multiple }, defaultValue);
    } catch (e) {
      throw bad(`Varsayılan değer geçersiz: ${e.message}`, 'INVALID_ATTRIBUTE_DEFINITION');
    }
  }

  return {
    entityType,
    key,
    label,
    dataType,
    options,
    multiple,
    required: Boolean(b.required),
    defaultValue,
    order: Number.isFinite(Number(b.order)) ? Math.trunc(Number(b.order)) : 0,
  };
}

// --- Coerces + validates one value against its definition. Returns the
//     coerced value, or throws with a field-specific message.
const NUMBER_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function coerceValue(def, value) {
  if (value === null || value === undefined) return null;
  // Yalniz bosluktan olusan metin "bos" sayilir (eskiden number icin 0 olurdu).
  if (typeof value === 'string' && value.trim() === '') return null;
  switch (def.dataType) {
    case 'number': {
      // REQ-31: true/dizi/nesne/'Infinity'/'0x10' sayi degildir.
      let n = NaN;
      if (typeof value === 'number') n = value;
      else if (typeof value === 'string' && NUMBER_RE.test(value.trim())) n = Number(value.trim());
      if (!Number.isFinite(n)) throw bad(`“${def.label}” sayısal bir değer olmalıdır.`, 'INVALID_ATTRIBUTE_VALUE');
      return n;
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      if (value === 'true') return true;
      if (value === 'false') return false;
      throw bad(`“${def.label}” değeri true veya false olmalıdır.`, 'INVALID_ATTRIBUTE_VALUE');
    }
    case 'date': {
      // REQ-31: yalniz ISO-8601 (YYYY-AA-GG[...]); sayi (0 -> 1970), "01/02/2026"
      // (belirsiz ABD/TR bicimi) ve "2026-02-30" (sessiz 2 Mart) reddedilir.
      const m = typeof value === 'string' ? DATE_RE.exec(value.trim()) : null;
      const ok = (() => {
        if (!m) return false;
        const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
        const probe = new Date(Date.UTC(y, mo - 1, d));
        return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
      })();
      const parsed = ok ? new Date(value.trim().replace(' ', 'T')) : null;
      if (!parsed || Number.isNaN(parsed.getTime()))
        throw bad(`“${def.label}” geçerli bir tarih olmalıdır (YYYY-AA-GG).`, 'INVALID_ATTRIBUTE_VALUE');
      return parsed.toISOString();
    }
    case 'select': {
      const allowed = (def.options || []).map((o) => o.value);
      if (def.multiple) {
        let values = value;
        if (typeof values === 'string' && values.trim().startsWith('[')) {
          try {
            values = JSON.parse(values);
          } catch {
            throw bad(`"${def.label}" için geçersiz seçim listesi.`, 'INVALID_ATTRIBUTE_VALUE');
          }
        }
        if (!Array.isArray(values)) values = [values];
        if (values.some((v) => typeof v !== 'string' || !allowed.includes(v)))
          throw bad(`“${def.label}” için çoklu seçim geçersiz.`, 'INVALID_ATTRIBUTE_VALUE');
        return [...new Set(values)];
      }
      if (Array.isArray(value)) throw bad(`“${def.label}” yalnızca tek seçim kabul eder.`, 'INVALID_ATTRIBUTE_VALUE');
      if (!allowed.includes(String(value))) {
        throw bad(`"${def.label}" için geçersiz seçim: ${value}`, 'INVALID_ATTRIBUTE_VALUE');
      }
      return String(value);
    }
    default:
      return String(value).replaceAll('\u0000', '').trim();
  }
}

// --- Merges/validates incoming attribute values against the definitions
//     that apply to an entity, on top of any existing stored values.
//     - defs: result of listDefs()
//     - incoming: plain object of { key: value } the caller wants to set
//     - existing: the record's current `attributes` JSONB (or {} for create)
//     - opts.isCreate: when true, unset required fields fall back to
//       def.defaultValue before the required check runs.
// --- Merges/validates incoming attribute values against the definitions
//     that apply to an entity, on top of any existing stored values.
//     - defs: result of listDefs()
//     - incoming: plain object of { key: value } the caller wants to set
//     - existing: the record's current `attributes` JSONB (or {} for create)
//     - opts.isCreate: when true, unset required fields fall back to
//       def.defaultValue before the required check runs.
//
//     Orphaned keys: if an attribute definition is deleted after some
//     records already have a value stored under its key, that value stays
//     in the record's JSONB (deleting a definition never touches existing
//     data). Forms re-submit whatever attributes they loaded — including
//     that now-undefined key — on every save. Previously this hit the
//     "unknown attribute" check below and PERMANENTLY blocked any further
//     edit to the record. Since the caller can't have changed a value it
//     no longer has a UI to edit, an unknown key whose incoming value
//     matches what's already stored is silently carried over unchanged
//     instead of rejected; only a genuinely new/changed value for an
//     undefined key is still an error.
export function validateAndMergeAttributes(defs, incoming, existing = {}, opts = {}) {
  const known = new Set(defs.map((d) => d.key));
  for (const k of Object.keys(incoming || {})) {
    if (!known.has(k)) {
      const hadBefore = Object.prototype.hasOwnProperty.call(existing || {}, k);
      const unchanged = hadBefore && JSON.stringify((existing || {})[k]) === JSON.stringify(incoming[k]);
      if (unchanged) continue; // orphaned attribute, re-sent as-is — keep quietly.
      throw bad(`Öznitelik “${k}” tanımlı değil. Önce Öznitelik Yöneticisi’nde tanımlayın.`, 'UNKNOWN_ATTRIBUTE');
    }
  }

  const merged = { ...(existing || {}) };
  for (const def of defs) {
    const provided = Object.prototype.hasOwnProperty.call(incoming || {}, def.key);
    const hadBefore = Object.prototype.hasOwnProperty.call(existing || {}, def.key);
    const unchanged = provided && hadBefore && JSON.stringify(existing[def.key]) === JSON.stringify(incoming[def.key]);
    if (unchanged) {
      // REQ-32: formlar tum degerleri geri gonderir; tanim sonradan daraltildiysa
      // (secenek cikarildi, tur degisti) DEGISMEYEN eski deger kaydi kilitlemez.
      merged[def.key] = existing[def.key];
    } else if (provided) {
      merged[def.key] = coerceValue(def, incoming[def.key]);
    } else if (opts.isCreate && merged[def.key] === undefined && def.defaultValue != null) {
      merged[def.key] = coerceValue(def, def.defaultValue);
    }
    // Zorunluluk olusturmada HER zaman, guncellemede yalnizca bu istekte dokunulan
    // alanlar icin denetlenir: sonradan `required` yapilan tanim, o alana hic
    // dokunmayan duzenlemeleri 400'e cevirmez (REQ-32).
    if (
      def.required &&
      (opts.isCreate || provided) &&
      (merged[def.key] === null ||
        merged[def.key] === undefined ||
        (Array.isArray(merged[def.key]) && !merged[def.key].length))
    ) {
      throw bad(`“${def.label}” zorunludur.`, 'ATTRIBUTE_REQUIRED');
    }
  }
  return merged;
}

// Splits a request body into { attrInput, rest } — pulls out `attributes`
// plus any legacy top-level keys (priority, dal_level) so callers can keep
// accepting the old flat request shape without any frontend changes.
export function extractAttributeInput(body) {
  const b = body || {};
  const attrInput = { ...(b.attributes || {}) };
  for (const k of LEGACY_ATTRIBUTE_KEYS) {
    if (b[k] !== undefined) attrInput[k] = b[k];
  }
  return attrInput;
}

// Flattens `row.attributes` onto the top level of the returned object so
// existing consumers reading `row.priority` / `row.dal_level` keep working,
// while `row.attributes` remains available for anything reading dynamically.
export function flatten(row) {
  if (!row) return row;
  const { attributes, ...rest } = row;
  return { ...(attributes || {}), ...rest, attributes: attributes || {} };
}

export function flattenAll(rows) {
  return (rows || []).map(flatten);
}

/**
 * REQ-32: ayni anahtar ayni projede iki farkli entityType icin ikinci kez tanimlanamaz
 * ("x" hem requirement hem testcase/both). Cagiran (POST /attributes) `normalizeDefinitionInput`
 * sonrasi, olusturmadan once cagirir; `exceptId` guncellenen tanimi disarida birakir.
 * @throws {Error} 409 — anahtar baska bir tanimda kullaniliyor
 */
export async function assertDefinitionKeyFree(prisma, projectId, key, exceptId = null) {
  const clash = await prisma.attributeDefinition.findFirst({
    where: { projectId, key, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true, entityType: true, label: true },
  });
  if (clash)
    throw bad(
      `"${key}" anahtarı zaten "${clash.label}" (${clash.entityType}) tanımıyla kullanılıyor.`,
      'ATTRIBUTE_KEY_CONFLICT',
      409,
    );
}
