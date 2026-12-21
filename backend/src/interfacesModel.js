import { bad } from './chainCommon.js';

const associations = [
  ['documentIds', 'impactDocumentIds', 'documents'],
  ['requirementIds', 'impactRequirementIds', 'requirements'],
  ['testIds', 'impactTestIds', 'tests'],
];

const limits = {
  code: 80,
  name: 200,
  sourceId: 128,
  targetId: 128,
  kind: 16,
  protocol: 200,
  messageId: 120,
  signal: 200,
  unit: 64,
  description: 4000,
};
const required = new Set(['code', 'name', 'sourceId', 'targetId', 'kind']);
const invalid = () => bad('Arayüz alanları geçersiz.', 400, 'INTERFACE_INVALID');
export const conflict = () => bad('Arayüz değişti. Listeyi yenileyin.', 409, 'INTERFACE_CONFLICT');

function clean(value, max, mandatory) {
  if (value == null && !mandatory) return '';
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    /[\p{Cc}\uFFFE\uFFFF]/u.test(value.replace(/[\t\r\n]/g, ''))
  )
    throw invalid();
  const text = value.trim();
  if (text.length > max || (mandatory && !text)) throw invalid();
  return text;
}

export function revisionOf(value, query = false) {
  if (query) {
    if (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value)) throw invalid();
    value = Number(value);
  }
  if (!Number.isInteger(value) || value < 1 || value > 2147483647) throw invalid();
  return value;
}

// Only editable fields cross this boundary. Pending impacts and identity are server-owned.
export function interfaceFields(input, before) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const get = (key) => (Object.hasOwn(input, key) ? input[key] : before?.[key]);
  const next = {};
  for (const [key, max] of Object.entries(limits)) next[key] = clean(get(key), max, required.has(key));
  if (!['data', 'electrical', 'mechanical'].includes(next.kind)) throw invalid();
  if (next.sourceId === next.targetId)
    throw bad('Kaynak ve hedef farklı bileşenler olmalıdır.', 400, 'INTERFACE_ENDPOINTS');
  const period = get('periodMs') ?? null;
  if (period !== null && (!Number.isFinite(period) || period <= 0 || period > 2147483647)) throw invalid();
  next.periodMs = period;
  for (const [key] of associations) {
    const ids = get(key) === undefined ? [] : get(key);
    if (!Array.isArray(ids) || ids.length > 500) throw invalid();
    next[key] = [...new Set(ids.map((id) => clean(id, 128, true)))].sort();
  }
  return next;
}

export function nextInterface(before, fields, id, acknowledge = false) {
  if (acknowledge && !before.needsReview) return before;
  if (
    before &&
    !acknowledge &&
    Object.keys(fields).every((k) => JSON.stringify(fields[k]) === JSON.stringify(before[k]))
  )
    return before;
  const needsReview = !!before && !acknowledge;
  const next = { ...fields, id, revision: (before?.revision ?? 0) + 1, needsReview };
  for (const [key, impact] of associations) {
    next[impact] = needsReview ? [...new Set([...before[impact], ...before[key], ...fields[key]])].sort() : [];
  }
  return next;
}

export function visibleInterface(row, resources) {
  return (
    resources.components.has(row.sourceId) &&
    resources.components.has(row.targetId) &&
    associations.every(
      ([key, impact, group]) =>
        row[key].every((id) => resources[group].has(id)) && row[impact].every((id) => resources[group].has(id)),
    )
  );
}
