// Euro-Office/DocumentServer v9.3.9 pins Euro-Office/server 9dacedcbf0e76.
// Common/sources/utils.js (fillJwtForRequest), FileConverter/sources/converter.js.
import jwt from 'jsonwebtoken';
import { err, integrationRequest, integrationsDisabled, loopbackAllowed, parseBaseUrl } from './integrationHttp.js';

const MAX_BYTES = 20 * 1024 * 1024;
const CONFIG_ISSUER = 'gitsis-euro-office-editor';
const invalidConfig = () => err(503, 'EURO_OFFICE_CONFIG_INVALID', 'Doküman editörü yapılandırması geçersiz.');
const unauthorized = () => err(401, 'EURO_OFFICE_UNAUTHORIZED', 'Doküman editörünün imzası doğrulanamadı.');
const invalidUrl = () => err(400, 'EURO_OFFICE_URL_INVALID', 'Dokümanın dosya adresi geçersiz.');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validKey = (key) => typeof key === 'string' && /^[a-zA-Z0-9._=-]{1,128}$/.test(key) && !/^\.{1,2}$/.test(key);

function separateSecret(env) {
  const secret = env.EURO_OFFICE_SECRET;
  if (
    typeof secret !== 'string' ||
    Buffer.byteLength(secret) < 32 ||
    /[\s\p{Cc}\p{Cs}]/u.test(secret) ||
    new Set(secret).size < 10 ||
    /^(.{1,16})\1+$/u.test(secret) ||
    /change[-_]?me|degistir[-_]?beni|developer-only|placeholder|your[-_]secret|-----BEGIN/i.test(secret)
  ) {
    throw invalidConfig();
  }
  for (const name of Object.keys(env)) {
    if (
      name !== 'EURO_OFFICE_SECRET' &&
      /_(?:SECRET|TOKEN|SETTINGS_KEY|PASSWORD)$/.test(name) &&
      env[name] === secret
    ) {
      throw invalidConfig();
    }
  }
  return secret;
}

// Reject dot segments and authority tricks before WHATWG URL normalization.
function address(raw) {
  if (typeof raw !== 'string' || raw.length > 16384 || /[^\x21-\x7e]|[\\#]|%(?![a-f\d]{2})/i.test(raw)) {
    throw invalidUrl();
  }
  const parts = /^(https?:\/\/[^/?@%]+)(\/[^?]*)?(\?.*)?$/.exec(raw);
  if (!parts || parts[1].endsWith(':')) throw invalidUrl();
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalidUrl();
  }
  const path = parts[2] || '/';
  if (url.port === '0' || path !== url.pathname || (parts[3] || '') !== url.search || path.includes('//')) {
    throw invalidUrl();
  }
  for (const part of path.split('/')) {
    let decoded;
    try {
      decoded = decodeURIComponent(part).normalize('NFKC');
    } catch {
      throw invalidUrl();
    }
    if (/^\.{1,2}$|[\\/%?#\p{Cc}\p{Cs}]/u.test(decoded)) throw invalidUrl();
  }
  return url;
}

function endpoint(raw, publicFacing = false, localPreview = false) {
  try {
    const url = address(raw);
    const base = parseBaseUrl(raw, { allowHttp: !publicFacing || localPreview });
    if (url.search || base.basePath !== (publicFacing ? '/euro-office' : '')) throw invalidConfig();
    return base.href;
  } catch {
    throw invalidConfig();
  }
}

export function officeSettings(env = process.env) {
  if (env?.EURO_OFFICE_ENABLED !== '1' || integrationsDisabled(env)) return null;
  const secret = separateSecret(env);
  const serverUrl = endpoint(env.EURO_OFFICE_SERVER_URL);
  const backendUrl = endpoint(env.EURO_OFFICE_BACKEND_URL);
  // In local development, DocumentServer must give the browser the Vite origin.
  // Signed cache files are still fetched from serverUrl, never from the callback host.
  const localPreview =
    process.env.NODE_ENV !== 'production' &&
    env.NODE_ENV === 'development' &&
    loopbackAllowed(env) &&
    env.EURO_OFFICE_PUBLIC_URL === 'http://localhost:5173/euro-office';
  const publicUrl = endpoint(env.EURO_OFFICE_PUBLIC_URL, true, localPreview);
  if (serverUrl === backendUrl) throw invalidConfig();
  return Object.freeze({ secret, serverUrl, backendUrl, publicUrl });
}

function requireSettings(settings) {
  if (!settings || integrationsDisabled()) throw err(503, 'EURO_OFFICE_DISABLED', 'Doküman editörü kullanıma kapalı.');
  if (typeof settings.secret !== 'string' || Buffer.byteLength(settings.secret) < 32) throw invalidConfig();
}

function backendAddress(settings, raw) {
  const url = address(raw);
  if (url.origin !== settings.backendUrl || url.pathname === '/') throw invalidUrl();
  return raw;
}

// edit is the caller's server-side ownership decision. Never coerce a client flag.
export function editorConfig(
  settings,
  { key, title, userId, name, lang, theme, edit, fileUrl, callbackUrl, fileType = 'docx' } = {},
) {
  requireSettings(settings);
  if (fileType !== 'docx' && fileType !== 'xlsx') throw invalidConfig();
  if (!validKey(key) || !String(userId ?? '').trim() || typeof title !== 'string' || !title.trim()) {
    throw err(400, 'EURO_OFFICE_EDITOR_INVALID', 'Doküman veya kullanıcı bilgisi geçersiz.');
  }
  const canEdit = edit === true;
  const english = /^en(?:-|$)/i.test(lang);
  const config = {
    type: 'desktop',
    width: '100%',
    height: '100%',
    documentType: fileType === 'xlsx' ? 'cell' : 'word',
    document: {
      key,
      title,
      fileType,
      url: backendAddress(settings, fileUrl),
      permissions: {
        edit: canEdit,
        download: false,
        print: false,
        // Anyone who can open a free document can copy from it. Printing and saving stay in GİTSİS.
        copy: true,
        comment: false,
        commentGroups: {},
        review: false,
        reviewGroups: [],
        fillForms: false,
        chat: false,
        protect: false,
      },
    },
    editorConfig: {
      mode: canEdit ? 'edit' : 'view',
      lang: english ? 'en' : 'tr',
      region: english ? 'en-US' : 'tr-TR',
      user: { id: String(userId), name: String(name || userId) },
      callbackUrl: backendAddress(settings, callbackUrl),
      templates: [],
      customization: {
        uiTheme: theme === 'dark' ? 'theme-dark' : 'theme-light',
        compactHeader: true,
        compactToolbar: true,
        autosave: canEdit,
        // Only GİTSİS asks for copies, see requestForceSave. It then knows which edits a copy holds.
        forcesave: false,
        plugins: false,
        macros: false,
        macrosMode: 'disable',
        comments: false,
        mentionShare: false,
        feedback: false,
        suggestFeature: false,
        features: { featuresTips: false },
        review: { trackChanges: false, hideReviewDisplay: true, showReviewChanges: false },
        layout: {
          header: { editMode: false },
          // The editor's own save keeps a copy and does not change the document. GİTSİS has the button.
          toolbar: { references: true, collaboration: false, plugins: false, save: false, file: { save: false } },
        },
      },
    },
  };
  const token = jwt.sign(config, settings.secret, { algorithm: 'HS256', issuer: CONFIG_ISSUER, expiresIn: '5m' });
  return { ...config, token };
}

function bearer(req) {
  const header = req?.headers?.authorization ?? req?.headers?.Authorization ?? req?.get?.('Authorization');
  if (header === undefined) return null;
  const match = typeof header === 'string' && /^Bearer ([\w.-]+)$/i.exec(header);
  if (!match) throw unauthorized();
  return match[1];
}

// v9.3.9 signs {payload, eo_purpose:"outbox"} in the header, or the callback fields
// directly in body.token. Its default signer emits iat/exp and no issuer.
function outbox(settings, token, inBody = false) {
  if (typeof token !== 'string' || token.length > 1024 * 1024) throw unauthorized();
  let verified;
  try {
    verified = jwt.verify(token, settings.secret, { algorithms: ['HS256'], complete: true, maxAge: '5m' });
  } catch {
    throw unauthorized();
  }
  const { header, payload: claims } = verified;
  if (
    Object.keys(header).some((k) => k !== 'alg' && k !== 'typ') ||
    (header.typ !== undefined && header.typ !== 'JWT') ||
    !isObject(claims) ||
    claims.eo_purpose !== 'outbox' ||
    !Number.isSafeInteger(claims.iat) ||
    !Number.isSafeInteger(claims.exp) ||
    claims.iat > Math.floor(Date.now() / 1000) + 30 ||
    claims.exp <= claims.iat
  ) {
    throw unauthorized();
  }
  const data = { ...claims };
  for (const k of ['iat', 'exp', 'nbf', 'eo_purpose']) delete data[k];
  if (!inBody && (Object.keys(data).length !== 1 || !Object.hasOwn(data, 'payload'))) throw unauthorized();
  const signed = inBody ? data : data.payload;
  const reserved = [
    'iss',
    'aud',
    'sub',
    'operation',
    'eo_purpose',
    'document',
    'documentType',
    'editorConfig',
    'token',
    'payload',
  ];
  if (!isObject(signed) || reserved.some((k) => Object.hasOwn(signed, k))) throw unauthorized();
  return signed;
}

export function assertOfficeDownload(settings, req, fileUrl) {
  requireSettings(settings);
  const data = outbox(settings, bearer(req));
  if ((req.method && req.method !== 'GET') || Object.keys(data).length !== 1 || data.url !== fileUrl) {
    throw unauthorized();
  }
  backendAddress(settings, fileUrl);
  return true;
}

export function signedCallback(settings, req, expectedKey) {
  requireSettings(settings);
  if (req?.method && req.method !== 'POST') throw unauthorized();
  const header = bearer(req);
  const data = outbox(settings, header ?? req?.body?.token, header === null);
  if (!validKey(expectedKey) || data.key !== expectedKey || ![1, 2, 3, 4, 6, 7].includes(data.status)) {
    throw unauthorized();
  }
  if ((data.status === 2 || data.status === 6) && (typeof data.url !== 'string' || !data.url)) throw unauthorized();
  return data;
}

// The storage signature is verified by the fixed server using its own FS key.
// Never reserialize the query or forward request headers, cookies or editor JWTs.
function cacheTarget(settings, raw) {
  const url = address(raw);
  const publicBase = new URL(settings.publicUrl);
  let path = url.pathname;
  if (url.origin === publicBase.origin && path.startsWith(publicBase.pathname + '/cache/')) {
    path = path.slice(publicBase.pathname.length);
  } else if (url.origin !== settings.serverUrl) {
    throw invalidUrl();
  }
  const hashes = url.searchParams.getAll('md5');
  const expiries = url.searchParams.getAll('expires');
  if (
    !path.startsWith('/cache/') ||
    path.endsWith('/') ||
    hashes.length !== 1 ||
    !/^[\w-]{22}$/.test(hashes[0]) ||
    expiries.length !== 1 ||
    !/^\d{1,12}$/.test(expiries[0]) ||
    Number(expiries[0]) <= Date.now() / 1000
  ) {
    throw invalidUrl();
  }
  return path + url.search;
}

export async function fetchOfficeDocument(settings, url) {
  requireSettings(settings);
  const path = cacheTarget(settings, url);
  const response = await integrationRequest(
    { baseUrl: settings.serverUrl, allowHttp: true, timeoutMs: 15000, maxResponseBytes: MAX_BYTES },
    { method: 'GET', path, responseType: 'buffer', headers: { Accept: 'application/octet-stream' } },
  );
  if (response.status !== 200 || !response.buffer.length) {
    throw err(502, 'EURO_OFFICE_DOWNLOAD_FAILED', 'Doküman editörden alınamadı.');
  }
  return response.buffer;
}

// DocumentServer accepts service calls signed with the shared secret.
const serviceToken = (settings, payload) =>
  jwt.sign({ payload }, settings.secret, { algorithm: 'HS256', expiresIn: '5m' });

/**
 * Asks DocumentServer to send what an open editor has handed over so far. The file comes later,
 * with a signed callback. 'unchanged' also covers a save that is still on its way.
 */
export async function requestForceSave(settings, key) {
  requireSettings(settings);
  if (!validKey(key)) throw invalidConfig();
  const body = { c: 'forcesave', key };
  const { status, json } = await integrationRequest(
    { baseUrl: settings.serverUrl, allowHttp: true, timeoutMs: 15000, maxResponseBytes: 65536 },
    {
      method: 'POST',
      path: '/command',
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + serviceToken(settings, body) },
      body,
    },
  );
  const code = status === 200 && isObject(json) ? json.error : null;
  if (code === 0) return 'requested';
  if (code === 4) return 'unchanged';
  throw err(502, 'EURO_OFFICE_COMMAND_FAILED', 'Doküman editörü kaydı başlatamadı. Tekrar deneyin.');
}

const CONVERT_MS = 60000;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Converts the file at a signed backend address to PDF. DocumentServer downloads it itself.
 * A long conversion answers with endConvert:false. The same key then reports its progress.
 */
export async function convertOfficeToPdf(settings, { key, url, fileType }) {
  requireSettings(settings);
  if (!validKey(key) || !['docx', 'xlsx'].includes(fileType)) throw invalidConfig();
  const body = { async: false, key, url: backendAddress(settings, url), filetype: fileType, outputtype: 'pdf' };
  const deadline = Date.now() + CONVERT_MS;
  let cause;
  try {
    do {
      const { status, json } = await integrationRequest(
        {
          baseUrl: settings.serverUrl,
          allowHttp: true,
          timeoutMs: Math.max(deadline - Date.now(), 1000),
          maxResponseBytes: 65536,
        },
        {
          method: 'POST',
          path: '/converter',
          headers: { Accept: 'application/json', Authorization: 'Bearer ' + serviceToken(settings, body) },
          body,
        },
      );
      if (status !== 200 || !isObject(json) || json.error) {
        cause = err(
          502,
          `CONVERTER_${isObject(json) && Number.isInteger(json.error) ? json.error : status}`,
          'converter',
        );
        break;
      }
      if (json.endConvert === true) {
        const pdf = await fetchOfficeDocument(settings, json.fileUrl);
        if (pdf.subarray(0, 5).toString('latin1') === '%PDF-') return pdf;
        break;
      }
      await pause(1000);
    } while (Date.now() < deadline);
  } catch (error) {
    // A blocked address or a refused link is a fault of the installation, not of the reader's request.
    cause = error;
  }
  throw Object.assign(err(502, 'EURO_OFFICE_CONVERT_FAILED', 'PDF oluşturulamadı. Tekrar deneyin.'), { cause });
}
