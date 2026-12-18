import { createHash } from 'node:crypto';

export const revisionFingerprint = (value) =>
  createHash('sha256')
    .update(Buffer.isBuffer(value) ? value : JSON.stringify(value))
    .digest('hex');

const duplicates = (keys) => {
  const seen = new Set();
  const repeated = new Set();
  for (const key of keys) {
    if (!key) continue;
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  return repeated;
};

// Resolve all claims before admitting the first write. A conflicting claim
// protects every candidate from the separate "missing in file" trash path.
export function matchRevisions(source, records, attrKey = null) {
  const byKey = new Map();
  const byId = new Map();
  const byCode = new Map();
  for (const record of records) {
    byId.set(record.id, record);
    byCode.set(record.text_id, record);
    const key = attrKey ? String(record.attributes?.[attrKey] ?? '') : record.text_id;
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(record);
  }
  const repeated = duplicates(source.map((row) => row.key));
  const repeatedCode = duplicates(source.map((row) => row.textId));
  const repeatedExternal = duplicates(source.map((row) => row.externalId));
  const seen = new Set();
  const claimed = new Map();
  const referencedKeys = new Set();
  const rows = source.map((row) => {
    const candidates = byKey.get(row.key) ?? [];
    const local = row.localId && byId.get(row.localId);
    const code = row.textId && byCode.get(row.textId);
    if (row.key) referencedKeys.add(row.key);
    if (local) seen.add(local.id);
    if (code) seen.add(code.id);
    const current = candidates[0] || local || null;
    let error;
    if (
      candidates.length > 1 ||
      row.identityConflict ||
      (row.localId && !local) ||
      (local && local.id !== current.id) ||
      (code && code.id !== current?.id) ||
      (current && row.textId && current.text_id !== row.textId) ||
      (attrKey && local && !candidates.length)
    )
      error = 'REIMPORT_IDENTITY_CONFLICT';
    if (repeated.has(row.key) || repeatedCode.has(row.textId) || repeatedExternal.has(row.externalId))
      error = 'REIMPORT_DUPLICATE';
    const entry = { row, current, error };
    if (current) {
      const other = claimed.get(current.id);
      if (other) other.error = entry.error = 'REIMPORT_DUPLICATE';
      claimed.set(current.id, entry);
    }
    return entry;
  });
  for (const key of referencedKeys) for (const record of byKey.get(key) ?? []) seen.add(record.id);
  return { rows, seen };
}
