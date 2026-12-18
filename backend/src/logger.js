// ============================================================================
//  logger.js — OPS-18 / REQ-39: yapisal (JSON satiri) gunluk + istek kimligi.
//
//  - Her satir tek bir JSON nesnesidir: { ts, level, msg, ...alanlar }.
//    LOG_FORMAT=text gelistirmede okunabilir tek satir uretir.
//  - LOG_LEVEL: error | warn | info (varsayilan) | debug.
//  - Istek gunlugu: requestId, method, path (SORGU DIZGESI YOK), status,
//    durationMs, userId, projectId, ip. Govde, baslik, belirtec ve parola
//    ASLA yazilmaz (yalniz bu dosyadaki acik alan listesi).
//  - Istek kimligi: gelen X-Request-Id guvenli bicimdeyse benimsenir, degilse
//    uretilir; yanitta X-Request-Id basligiyla ve HATA govdelerinde
//    `requestId` alaniyla doner (destek / gunluk eslestirme).
// ============================================================================
import { randomUUID } from 'node:crypto';

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,64}$/;
const UUID_IN_PATH = /^\/api\/projects\/([0-9a-fA-F-]{36})(?:\/|$)/;

const threshold = () => LEVELS[String(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

function serializeError(err) {
  if (!err) return undefined;
  if (!(err instanceof Error)) return { message: String(err).slice(0, 2000) };
  return {
    name: err.name,
    message: String(err.message || '').slice(0, 2000),
    code: typeof err.code === 'string' || typeof err.code === 'number' ? err.code : undefined,
    stack: err.stack ? String(err.stack).split('\n').slice(0, 25).join('\n') : undefined,
  };
}

function emit(level, msg, fields = {}) {
  if (LEVELS[level] > threshold()) return;
  const entry = { ts: new Date().toISOString(), level, msg };
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    entry[k] = k === 'err' ? serializeError(v) : v;
  }
  let line;
  if (String(process.env.LOG_FORMAT || '').toLowerCase() === 'text') {
    const { ts, level: lv, msg: m, ...rest } = entry;
    line = `${ts} ${lv.toUpperCase()} ${m}${Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : ''}`;
  } else {
    try {
      line = JSON.stringify(entry);
    } catch {
      line = JSON.stringify({ ts: entry.ts, level, msg, note: 'serialize_failed' });
    }
  }
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  error: (msg, fields) => emit('error', msg, fields),
  warn: (msg, fields) => emit('warn', msg, fields),
  info: (msg, fields) => emit('info', msg, fields),
  debug: (msg, fields) => emit('debug', msg, fields),
};

/** Gelen kimligi (guvenliyse) benimser, yoksa yeni UUID uretir. */
export function requestIdOf(req) {
  const given = req.get?.('x-request-id');
  return typeof given === 'string' && SAFE_REQUEST_ID.test(given) ? given : randomUUID();
}

/**
 * Istek kimligi + JSON istek gunlugu ara katmani. Govde ayristiricidan ONCE
 * baglanir: bozuk JSON / buyuk govde istekleri de gunluge duser.
 * Hata yanitlarina (status >= 400 ve `{ error }` govdesi) `requestId` eklenir.
 */
export function requestLogger(req, res, next) {
  const start = process.hrtime.bigint();
  req.id = requestIdOf(req);
  res.setHeader('X-Request-Id', req.id);
  const json = res.json.bind(res);
  res.json = (body) => {
    if (
      res.statusCode >= 400 &&
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      'error' in body &&
      body.requestId === undefined
    ) {
      return json({ ...body, requestId: req.id });
    }
    return json(body);
  };
  res.on('finish', () => {
    const path = String(req.originalUrl || req.url || '').split('?')[0];
    const durationMs = Number((process.hrtime.bigint() - start) / 1000000n);
    const status = res.statusCode;
    emit(status >= 500 ? 'error' : 'info', `${req.method} ${path} -> ${status} (${durationMs}ms) ${req.ip || ''}`, {
      type: 'request',
      requestId: req.id,
      method: req.method,
      path,
      status,
      durationMs,
      userId: req.auth?.userId ?? null,
      projectId: UUID_IN_PATH.exec(path)?.[1] ?? null,
      ip: req.ip,
    });
  });
  next();
}
