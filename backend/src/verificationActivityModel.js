import { createHash } from 'node:crypto';
import { assertUuid, bad, optString } from './chainCommon.js';

export const ACTIVITY_ENTITY = 'verificationActivity';
export const ACTIVITY_ACTION = 'VERIFICATION_ACTIVITY_RECORD';
export const TYPE_ENTITY = 'verificationActivityType';

const families = ['A', 'I', 'D', 'C'];
const results = ['Passed', 'Failed', 'Blocked'];
const keyPattern = /^[a-z][a-z0-9_-]{0,63}$/;

function exactFields(body, fields) {
  if (
    body == null ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !fields.includes(key))
  )
    throw bad('Doğrulama girdisinde tanınmayan alan var.', 400, 'INVALID_ACTIVITY_BODY');
}

export function typeKey(value) {
  if (typeof value !== 'string' || !keyPattern.test(value))
    throw bad('Doğrulama türü anahtarı geçersiz.', 400, 'INVALID_ACTIVITY_TYPE_KEY');
  return value;
}

function expectedVersion(value) {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647)
    throw bad('Geçerli bir beklenen sürüm gerekli.', 400, 'INVALID_EXPECTED_VERSION');
  return value;
}

function typeName(value, field) {
  const name = optString(value, field, 120);
  if (!name) throw bad('Doğrulama türü adı gerekli.', 400, 'INVALID_ACTIVITY_TYPE_NAME');
  return name;
}

export function parseTypeCreate(body) {
  exactFields(body, ['key', 'family', 'nameTr', 'nameEn']);
  if (!families.includes(body.family))
    throw bad('Doğrulama yöntemi A, I veya D olmalı.', 400, 'INVALID_ACTIVITY_FAMILY');
  return {
    key: typeKey(body.key),
    family: body.family,
    nameTr: typeName(body.nameTr, 'nameTr'),
    nameEn: typeName(body.nameEn, 'nameEn'),
  };
}

export function parseTypeUpdate(body) {
  exactFields(body, ['expectedVersion', 'nameTr', 'nameEn', 'active']);
  const version = expectedVersion(body.expectedVersion);
  const changes = {};
  for (const field of ['nameTr', 'nameEn']) {
    if (body[field] !== undefined) changes[field] = typeName(body[field], field);
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') throw bad('Etkinlik değeri geçersiz.', 400, 'INVALID_FIELD');
    changes.active = body.active;
  }
  if (Object.keys(changes).length === 0) throw bad('Güncellenecek tür alanı gerekli.', 400, 'INVALID_FIELD');
  return { version, changes };
}

export function parseActivity(body) {
  exactFields(body, ['activityTypeKey', 'expectedVersion', 'result', 'evidenceDocumentId', 'notes', 'requestId']);
  if (!results.includes(body.result)) throw bad('Doğrulama sonucu geçersiz.', 400, 'INVALID_ACTIVITY_RESULT');
  const notes = optString(body.notes, 'notes', 1000) || null;
  if (body.result !== 'Passed' && !notes)
    throw bad('Başarısız veya engellenen doğrulama için gerekçe gerekli.', 400, 'ACTIVITY_NOTES_REQUIRED');
  const input = {
    activityTypeKey: typeKey(body.activityTypeKey),
    expectedVersion: expectedVersion(body.expectedVersion),
    result: body.result,
    evidenceDocumentId: assertUuid(body.evidenceDocumentId, 'evidenceDocumentId'),
    notes,
    requestId: assertUuid(body.requestId, 'requestId').toLowerCase(),
  };
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        input.activityTypeKey,
        input.expectedVersion,
        input.result,
        input.evidenceDocumentId,
        input.notes,
      ]),
    )
    .digest('hex');
  return { ...input, fingerprint };
}

const pageError = () => bad('Doğrulama kayıtları için sayfa bilgisi geçersiz.', 400, 'INVALID_PAGINATION');

export function parseActivityPage(query) {
  const limit = query.limit === undefined ? 25 : Number(query.limit);
  if (
    (query.limit !== undefined && typeof query.limit !== 'string') ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    throw pageError();
  if (query.cursor === undefined) return { limit, cursor: null };
  if (typeof query.cursor !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(query.cursor)) throw pageError();
  try {
    const tuple = JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8'));
    if (
      !Array.isArray(tuple) ||
      tuple.length !== 2 ||
      typeof tuple[0] !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(tuple[0])
    )
      throw pageError();
    const seq = BigInt(tuple[0]);
    if (seq > 9223372036854775807n) throw pageError();
    return { limit, cursor: [seq, assertUuid(tuple[1])] };
  } catch {
    throw pageError();
  }
}

export const activityCursorOf = ({ seq, id }) =>
  Buffer.from(JSON.stringify([seq.toString(), id])).toString('base64url');

export function activityNotFound() {
  return bad('Doğrulama kaydı bulunamadı.', 404, 'NOT_FOUND');
}

export function versionConflict(currentVersion) {
  return Object.assign(bad('Kayıt sürümü değişti.', 409, 'VERSION_CONFLICT'), { currentVersion });
}
