// QDMS köprüsü ve Nextcloud için yalnız sunucu tarafındaki taşıma katmanı.
// Belge, aşama, aktör, gizlilik ve sabit sürüm denetimleri çağırana aittir.
import { createHash } from 'node:crypto';
import { isValidClearanceLevel } from './constants.js';
import { err, integrationRequest, integrationsDisabled, parseBaseUrl } from './integrationHttp.js';

const MAX_DAV_BYTES = 20 * 1024 * 1024; // integrationRequest ikili yanıt üst sınırı
const timed = new Set(['review.start', 'control.start', 'participants.update']);
const receipts = new Set(['approval.approved', 'publication.completed']);
const events = new Set([...timed, ...receipts, 'approval.start']);

const clean = (s) => typeof s === 'string' && !!s && s === s.trim() && !/\p{Cc}|\p{Cs}/u.test(s);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const validHash = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/i.test(s);
const task = (s) => typeof s === 'string' && /^[A-Za-z0-9._:@-]{1,256}$/.test(s);

function segment(value) {
  if (!clean(value) || Buffer.byteLength(value) > 255) return false;
  const name = value.normalize('NFKC');
  return clean(name) && !/[\\/%:?#*"<>|\p{Cf}]/u.test(name) && !name.endsWith('.');
}

const directory = (s) => typeof s === 'string' && s.split('/').every(segment);

// Önce ham yolu denetle. URL ayrıştırıcısı nokta bileşenlerini sessizce silebilir.
function baseUrl(raw) {
  if (!clean(raw) || !/^https:\/\/[^/\\?#@\s]+(\/|$)/i.test(raw) || /[\\?#\s]/.test(raw)) return '';
  try {
    const path = raw.slice(8).split('/').slice(1);
    if (path.at(-1) === '') path.pop();
    if (path.some((part) => !segment(decodeURIComponent(part)))) return '';
    const base = parseBaseUrl(raw);
    return new URL(raw).port === '0' ? '' : base.href;
  } catch {
    return '';
  }
}

function libraries(raw, review) {
  let dirs;
  try {
    dirs = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(dirs) || !dirs.length || !dirs.every(directory)) return [];
  // Aynı klasörün yazım farkları ve iç içe kökler ayrı yetki alanı sayılmaz.
  const keys = [...dirs, ...(review ? [review] : [])].map((s) => s.normalize('NFKC').toUpperCase() + '/').sort();
  return keys.some((key, i) => i > 0 && key.startsWith(keys[i - 1])) ? [] : dirs;
}

export function qdmsConfig(env = process.env) {
  env ??= {};
  const enabled = /^(1|true|yes|on)$/i.test(String(env.GITSIS_QDMS_ENABLED ?? '').trim());
  const publicUrl = baseUrl(env.PUBLIC_APP_URL);
  const maxClearance = /^[1-9]$/.test(env.QDMS_MAX_CLEARANCE ?? '') ? Number(env.QDMS_MAX_CLEARANCE) : 0;
  const review = directory(env.NEXTCLOUD_REVIEW_DIR) ? env.NEXTCLOUD_REVIEW_DIR : '';
  const destinations = libraries(env.NEXTCLOUD_LIBRARY_DIRS, review);
  const settings = {
    PUBLIC_APP_URL: publicUrl,
    QDMS_BASE_URL: baseUrl(env.QDMS_BASE_URL),
    QDMS_TOKEN: clean(env.QDMS_TOKEN) && /^[!-~]+$/.test(env.QDMS_TOKEN),
    QDMS_MAX_CLEARANCE: isValidClearanceLevel(maxClearance),
    NEXTCLOUD_DAV_URL: baseUrl(env.NEXTCLOUD_DAV_URL),
    NEXTCLOUD_USER: clean(env.NEXTCLOUD_USER) && !env.NEXTCLOUD_USER.includes(':'),
    NEXTCLOUD_APP_PASSWORD: clean(env.NEXTCLOUD_APP_PASSWORD),
    NEXTCLOUD_REVIEW_DIR: review,
    NEXTCLOUD_LIBRARY_DIRS: destinations.length,
  };
  const missing = Object.keys(settings).filter((key) => !settings[key]);
  return {
    enabled,
    ready: enabled && !integrationsDisabled(env) && !missing.length,
    missing,
    destinations,
    maxClearance: settings.QDMS_MAX_CLEARANCE ? maxClearance : 1,
    publicUrl,
  };
}

function configured(env) {
  const config = qdmsConfig(env);
  if (!config.ready) throw err(503, 'QDMS_NOT_READY', 'Belge entegrasyonu kullanıma hazır değil.');
  return config;
}

// Yeniden denemede aynı görev ve DAV alanında kal. Parola ve belirteç
// yenilenebilir. Sunucu adreslerini ve hesap adını olay kaydına koyma.
export function qdmsTarget(env = process.env) {
  return digest(
    JSON.stringify([
      baseUrl(env.QDMS_BASE_URL),
      baseUrl(env.PUBLIC_APP_URL),
      baseUrl(env.NEXTCLOUD_DAV_URL),
      env.NEXTCLOUD_USER,
      env.NEXTCLOUD_REVIEW_DIR,
    ]),
  );
}

function invalid() {
  throw err(400, 'QDMS_INVALID', 'Belge aktarım bilgileri geçersiz.');
}

function failed() {
  throw err(502, 'QDMS_FAILED', 'Belge aktarımı doğrulanamadı.');
}

async function transmit(request, endpoint, options) {
  try {
    return await request(endpoint, options);
  } catch (e) {
    if (e?.code === 'INTEGRATION_TIMEOUT') throw err(504, 'QDMS_TIMEOUT', 'Belge aktarımı zaman aşımına uğradı.');
    if (e?.code === 'INTEGRATIONS_DISABLED') throw err(503, 'QDMS_DISABLED', 'Belge aktarımı kapalı.');
    failed();
  }
}

// Date.parse tek başına 30 Şubat gibi tarihleri normalleştirir ve kesri milisaniyeye indirger.
// Karşılaştırmada saat dilimini eşitle, saniyenin tüm kesir basamaklarını koru.
function instant(value) {
  if (typeof value !== 'string') return null;
  const m =
    /^(\d{4}-\d\d-\d\d)[Tt]([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d+))?(?:[Zz]|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      value,
    );
  if (!m) return null;
  const day = new Date(m[1]);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== m[1]) return null;
  const seconds = Date.parse(value.toUpperCase().replace(/\.\d+/, ''));
  return Number.isFinite(seconds) ? String(seconds) + '.' + (m[3] || '').replace(/0+$/, '') : null;
}

function documentLink(payload, publicUrl) {
  const link = payload.documentUrl;
  const path = publicUrl + '/p/' + encodeURIComponent(payload.projectId) + '/spec-document';
  if (!baseUrl(path) || link !== path + '?doc=' + encodeURIComponent(payload.documentId)) invalid();
  return link;
}

function identity(user) {
  if (!clean(user?.id) || !clean(user.username)) invalid();
  return { id: user.id, username: user.username };
}

function artifactInfo(artifact, folders) {
  if (artifact === null) return null;
  if (!artifact || !segment(artifact.fileName) || !validHash(artifact.sha256) || !clean(artifact.versionLabel))
    invalid();
  const { fileName, sha256, storagePath, versionLabel } = artifact;
  if (!folders.some((folder) => storagePath === folder + '/' + fileName)) invalid();
  return { fileName, sha256, storagePath, versionLabel };
}

// İç kayıtları veya istemcinin fazladan alanlarını JSON gövdesine yayma.
function appendixLinks(payload, config) {
  if (payload.appendices === undefined) return {};
  const rows = payload.appendices;
  if (timed.has(payload.eventType) || !Array.isArray(rows) || rows.length > 100) invalid();
  const seen = new Set([payload.documentId]);
  const appendices = rows.map((item) => {
    if (!task(item?.documentId) || seen.has(item.documentId) || !clean(item.versionLabel)) invalid();
    seen.add(item.documentId);
    const { documentId, versionLabel, documentUrl } = item;
    documentLink({ projectId: payload.projectId, documentId, documentUrl }, config.publicUrl);
    return { documentId, versionLabel, documentUrl };
  });
  return appendices.length ? { appendices } : {};
}

function eventBody(payload, config, review) {
  if (!payload || !events.has(payload.eventType)) invalid();
  const { eventId, eventType, projectId, documentId, documentCode, revision, previousTaskId, deadlineAt, baselineId } =
    payload;
  if (!task(eventId) || ![projectId, documentId, documentCode].every(clean)) invalid();
  if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(payload.participants)) invalid();
  if (previousTaskId !== null && !task(previousTaskId)) invalid();
  if (eventType === 'publication.completed' ? !clean(baselineId) : baselineId !== null) invalid();
  if (deadlineAt !== null && !instant(deadlineAt)) invalid();
  if (eventType === 'participants.update' && (!previousTaskId || !deadlineAt)) invalid();
  const signatureAt = payload.signatureAt ?? null;
  if (signatureAt !== null && (eventType !== 'approval.approved' || !instant(signatureAt))) invalid();
  if (['approval.start', 'approval.approved'].includes(eventType) && payload.participants.length !== 1) invalid();
  if (receipts.has(eventType) && !previousTaskId) invalid();
  if (timed.has(eventType) ? payload.artifact !== null : !payload.artifact) invalid();
  const folders = eventType === 'publication.completed' ? config.destinations : [review];
  return {
    eventId,
    eventType,
    projectId,
    documentId,
    documentCode,
    revision,
    actor: identity(payload.actor),
    documentUrl: documentLink(payload, config.publicUrl),
    ...appendixLinks(payload, config),
    participants: payload.participants.map(identity),
    previousTaskId,
    deadlineAt,
    artifact: artifactInfo(payload.artifact, folders),
    baselineId,
    signatureAt,
  };
}

export async function sendQdmsEvent(payload, { env = process.env, request = integrationRequest } = {}) {
  const config = configured(env);
  const body = eventBody(payload, config, env.NEXTCLOUD_REVIEW_DIR);
  const response = await transmit(
    request,
    { baseUrl: env.QDMS_BASE_URL, maxResponseBytes: 64 * 1024 },
    {
      method: 'POST',
      path: '/v1/events',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'Idempotency-Key': body.eventId },
      secretHeader: { name: 'Authorization', value: 'Bearer ' + env.QDMS_TOKEN },
      body,
    },
  );
  const result = response?.json;
  if (![200, 201].includes(response?.status) || result?.eventId !== body.eventId || !task(result.taskId)) failed();
  const { taskId, deadlineAt = null } = result;
  if ((timed.has(body.eventType) || deadlineAt !== null) && !instant(deadlineAt)) failed();
  if (body.eventType === 'participants.update') {
    if (taskId !== body.previousTaskId || instant(deadlineAt) !== instant(body.deadlineAt)) failed();
    return { taskId, deadlineAt: body.deadlineAt };
  }
  // Köprü yayım görevini içeride izler. İki teyit de asıl onay görevine bağlıdır.
  if (receipts.has(body.eventType) && (result.acknowledged !== true || taskId !== body.previousTaskId)) failed();
  return { taskId, deadlineAt };
}

export async function storeQdmsFile(input, { env = process.env, request = integrationRequest } = {}) {
  const config = configured(env);
  const { destination, fileName, bytes, sha256, verifyOnly = false, expectedPath } = input ?? {};
  if (destination !== null && !config.destinations.includes(destination)) invalid();
  if (!segment(fileName) || !validHash(sha256)) invalid();
  if (!(bytes instanceof Uint8Array) || !bytes.length) invalid();
  if (bytes.length > MAX_DAV_BYTES) throw err(413, 'QDMS_TOO_LARGE', 'Belge 20 MiB sınırını aşıyor.');
  const body = Buffer.from(bytes);
  if (digest(body) !== sha256.toLowerCase()) invalid();

  const storagePath = (destination ?? env.NEXTCLOUD_REVIEW_DIR) + '/' + fileName;
  if (expectedPath !== undefined && expectedPath !== storagePath) invalid();
  if (verifyOnly && (destination !== null || !expectedPath)) invalid();
  const path = '/' + storagePath.split('/').map(encodeURIComponent).join('/');
  const secretHeader = {
    name: 'Authorization',
    value: 'Basic ' + Buffer.from(env.NEXTCLOUD_USER + ':' + env.NEXTCLOUD_APP_PASSWORD).toString('base64'),
  };
  const endpoint = { baseUrl: env.NEXTCLOUD_DAV_URL, maxResponseBytes: 64 * 1024 };
  // Karar aşamasında onaya sunulmuş kopyayı yeniden oluşturma.
  let existing = verifyOnly;
  if (!verifyOnly) {
    const put = await transmit(request, endpoint, {
      method: 'PUT',
      path,
      secretHeader,
      headers: {
        'If-None-Match': '*',
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
      body,
    });
    // 412, önceki denemenin yanıtı kaybolduğunda da gelebilir. Asla koşulsuz PUT yapma.
    if (put?.status !== 201 && put?.status !== 412) failed();
    existing = put.status === 412;
  }
  const get = await transmit(
    request,
    { ...endpoint, maxResponseBytes: MAX_DAV_BYTES },
    {
      method: 'GET',
      path,
      secretHeader,
      headers: { Accept: '*/*', 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache' },
      responseType: 'buffer',
    },
  );
  if (get?.status !== 200 || !Buffer.isBuffer(get.buffer)) failed();
  if (!body.equals(get.buffer)) {
    if (existing) throw err(409, 'QDMS_CONFLICT', 'Aynı adla farklı bir dosya var.');
    failed();
  }
  return { storagePath };
}
