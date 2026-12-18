// ============================================================================
//  internalExport.js — Adim 13 (denetim paketi): mevcut disa aktarma uclarini
//  (Express router / handler) AG KULLANMADAN, bellekte bir sahte yanit nesnesiyle
//  calistirir. Boylece belge Word / HTML, kirmizi cizgili fark, degisiklik gunlugu,
//  tehlike kutugu gibi ciktilar YENIDEN YAZILMADAN pakete girer.
//
//  Kurallar:
//   - Istek, paketi isteyen kullanicinin kimligi (auth), proje erisimi
//     (projectAccess) ve cozumlenmis rolunun kopyasiyla kurulur; okuma izni ve
//     gizlilik suzgeci mevcut uclardakiyle aynidir (gizlilik istek kapsamindan,
//     access.js / db.js). Bu modul hicbir izni atlatmaz.
//   - Ag ilkeli yok (node:net/http yok): router dogrudan fonksiyon olarak cagrilir.
//   - Cikti boyutu sinirlidir (maxBytes); asilirsa OUTPUT_TOO_LARGE.
// ============================================================================
import { Writable } from 'node:stream';

const DEFAULT_MAX = 256 * 1024 * 1024;

/** Express yanitinin disa aktarma uclarinin kullandigi alt kumesi; govde bellekte toplanir. */
export class CaptureResponse extends Writable {
  constructor(req, { maxBytes = DEFAULT_MAX } = {}) {
    super({ highWaterMark: 1024 * 1024 });
    this.req = req;
    this.statusCode = 200;
    this.headers = {};
    this.chunks = [];
    this.size = 0;
    this.maxBytes = maxBytes;
    this.headersSent = false;
    this.locals = {};
    this.app = { get: () => undefined };
  }
  _write(chunk, encoding, cb) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
    this.headersSent = true;
    this.size += buf.length;
    if (this.size > this.maxBytes) {
      cb(Object.assign(new Error('Çıktı boyut sınırını aştı.'), { code: 'OUTPUT_TOO_LARGE', status: 413 }));
      return;
    }
    this.chunks.push(buf);
    cb();
  }
  setHeader(k, v) {
    this.headers[String(k).toLowerCase()] = v;
    return this;
  }
  getHeader(k) {
    return this.headers[String(k).toLowerCase()];
  }
  getHeaders() {
    return { ...this.headers };
  }
  hasHeader(k) {
    return String(k).toLowerCase() in this.headers;
  }
  removeHeader(k) {
    delete this.headers[String(k).toLowerCase()];
  }
  set(k, v) {
    if (k && typeof k === 'object') for (const [a, b] of Object.entries(k)) this.setHeader(a, b);
    else this.setHeader(k, v);
    return this;
  }
  header(k, v) {
    return this.set(k, v);
  }
  get(k) {
    return this.getHeader(k);
  }
  type(t) {
    return this.setHeader('content-type', t);
  }
  attachment(name) {
    if (name) this.setHeader('content-disposition', `attachment; filename="${name}"`);
    return this;
  }
  status(code) {
    this.statusCode = code;
    return this;
  }
  sendStatus(code) {
    this.statusCode = code;
    this.end();
    return this;
  }
  writeHead(code, headers) {
    this.statusCode = code;
    if (headers && typeof headers === 'object') this.set(headers);
    return this;
  }
  json(body) {
    if (!this.getHeader('content-type')) this.setHeader('content-type', 'application/json; charset=utf-8');
    this.end(JSON.stringify(body));
    return this;
  }
  send(body) {
    if (body === undefined || body === null) this.end();
    else if (Buffer.isBuffer(body) || typeof body === 'string') this.end(body);
    else return this.json(body);
    return this;
  }
  flushHeaders() {}
  body() {
    return Buffer.concat(this.chunks);
  }
}

/**
 * Istegin kopyasi: kimlik, proje erisimi ve (varsa) cozumlenmis rol onbellegi
 * (Symbol anahtarlari dahil) tasinir; yol / sorgu cagriya ozeldir.
 */
export function cloneRequestContext(req) {
  const ctx = {
    auth: req.auth ? { ...req.auth } : undefined,
    projectAccess: req.projectAccess ? { ...req.projectAccess } : undefined,
    user: req.user,
    id: req.id,
    ip: req.ip,
    symbols: {},
  };
  for (const sym of Object.getOwnPropertySymbols(req)) ctx.symbols[sym.toString()] = [sym, req[sym]];
  return ctx;
}

function makeReq(ctx, { method = 'GET', url, params = {}, query = {}, body = {} }) {
  const req = {
    method,
    url,
    originalUrl: url,
    baseUrl: '',
    path: url.split('?')[0],
    params: { ...params },
    query: { ...query },
    body,
    headers: {},
    auth: ctx.auth ? { ...ctx.auth } : undefined,
    projectAccess: ctx.projectAccess ? { ...ctx.projectAccess } : undefined,
    user: ctx.user,
    id: ctx.id,
    ip: ctx.ip,
    get: () => undefined,
    header: () => undefined,
    is: () => false,
    accepts: () => true,
    internalExport: true,
  };
  for (const [sym, value] of Object.values(ctx.symbols || {})) req[sym] = value;
  return req;
}

function querystring(query) {
  const parts = Object.entries(query || {})
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * Bir handler'i (req, res) ya da router'i (req, res, next) calistirir; govde
 * tamamlaninca { status, headers, body } doner. Hata yollari (fail(res, e)) 4xx/5xx
 * durumuyla doner; router eslesmezse status 404 + code ROUTE_NOT_FOUND.
 */
export function runInternal(fn, ctx, { method = 'GET', path, params = {}, query = {}, body, maxBytes } = {}) {
  const url = `${path}${querystring(query)}`;
  const req = makeReq(ctx, { method, url, params, query, body: body ?? {} });
  const res = new CaptureResponse(req, { maxBytes });
  req.res = res;
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (v, isErr = false) => {
      if (settled) return;
      settled = true;
      if (isErr) reject(v);
      else resolve(v);
    };
    res.on('finish', () =>
      done({
        status: res.statusCode,
        headers: res.getHeaders(),
        body: res.body(),
        contentType: res.getHeader('content-type'),
      }),
    );
    res.on('error', (e) => done(e, true));
    const next = (err) => {
      if (err) return done(err, true);
      done({
        status: 404,
        headers: {},
        body: Buffer.from(JSON.stringify({ error: 'Yol bulunamadı.', code: 'ROUTE_NOT_FOUND' })),
        contentType: 'application/json',
      });
    };
    try {
      const out = fn.length >= 3 ? fn(req, res, next) : fn(req, res);
      if (out && typeof out.then === 'function') out.catch((e) => done(e, true));
    } catch (e) {
      done(e, true);
    }
  });
}

/** JSON govdesini (hata yanitlari icin) guvenle cozer. */
export function jsonOf(result) {
  try {
    return JSON.parse(result.body.toString('utf8'));
  } catch {
    return null;
  }
}
