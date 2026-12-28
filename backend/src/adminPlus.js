// ============================================================================
//  adminPlus.js — Yonetim artilari (50 madde: 38-43).
//
//  38  "Sifremi unuttum": yonetici aracili sifirlama istegi + (SMTP varsa) tek
//      kullanimlik baglanti. Kullanici adi var mi yok mu ASLA belli edilmez: yanit
//      her zaman ayni govdeyle ve isten ONCE doner (zamanlama farki yok); hiz siniri
//      asiminda da ayni yanit. Belirtec 256 bit, yalniz SHA-256 ozeti saklanir,
//      30 dk, tek kullanim; basarida tokenVersion artar (tum oturumlar duser).
//      Baglanti postasi giden kutusuna YAZILMAZ (belirtec duz metin DB'de kalmasin):
//      yapilandirilmis SMTP sunucusuna dogrudan gonderilir (smtp.js sendMail).
//  39  Sistem denetim kaydi: suzgecler (tarih, eylem, kullanici, metin), sunucu
//      tarafli keyset sayfalama, CSV / XLSX disa aktarim (xlsxStream; disa aktarim
//      kendisi once denetime yazilir — yazilamazsa akis baslamaz).
//  40  Sistem durumu: veritabani + goc durumu, surum/calisma suresi, depolama,
//      SMTP/LDAP, arka plan dongusu, kilitli hesaplar. Govdede sir yok (yol, baglanti
//      metni, kullanici adi yok).
//  41  Yedekleme: BACKUP_DIR'deki son yedekler; PG_DUMP_PATH tanimliysa "simdi yedek
//      al" (sunucu tarafinda, istemciden yol/dosya adi ALINMAZ). Geri yukleme arayuzde yok.
//  42  Proje arsivi: salt okunur (tek merkezi kapi: archivedProjectGuard), gerekce
//      zorunlu, geri alinabilir; Proje Yurutucusu ya da admin.
//  43  Icerikli proje kopyasi: belgeler, maddeler, belge/madde baglari, harita,
//      sozluk, veri modeli. Tum proje islemi: kopyalayan projenin TAMAMINI gormeli (gizlilik;
//      aksi halde 403 CLONE_REQUIRES_FULL_CLEARANCE); tip okuma izniyle dislananlar `skipped`ta.
//      Tek transaction; sunucuda ayni anda tek kopya (409 CLONE_BUSY), kullanici basina hiz siniri.
// ============================================================================
import express from 'express';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readdir, stat, statfs, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { createReadStream, readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { probeTcp } from './smtp.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from 'express-rate-limit';
import { Prisma } from '@prisma/client';
import { prisma, bad, wrap, actorOf, audit, auditValue, isProjectLead } from './chainCommon.js';
import { logger } from './logger.js';
import { resolveActorNames } from './actorNames.js';
import { requireReason } from './reason.js';
import {
  validatePassword,
  hashPassword,
  bumpTokenVersion,
  PgRateLimitStore,
  PASSWORD_MIN_LENGTH,
  foldUsername,
  findAccountByUsername,
} from './auth.js';
import { isAdminRole, OVERSIGHT_ROLE } from './systemRoles.js';
import { loadPasswordPolicy, assertPasswordPolicy, assertNotReused, recordPasswordChangeTx } from './passwordPolicy.js';
import { smtpSettings } from './notifications.js';
import { sendMail } from './smtp.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localMinute, localStamp } from './localTime.js';
import { lockProject } from './baselines.js';
import { capabilitiesOf, PROJECT_LEAD_ROLE } from './projectRoles.js';
import { addCarriedRole } from './userRoles.js';
import { readTypeWhere } from './permissions.js';
import { captureProjectStructure, applyProjectTemplateTx } from './projectTemplates.js';
import { seedDefaultAttributeDefinitions } from './attributes.js';
import { seedProfile, PROFILE_KEYS } from './docProfiles.js';
import { seedDataModel } from './dataModelProfiles.js';
import { STATUS } from './constants.js';
import { withAccessScope, assertClearance } from './access.js';
import { ACTIVE_PROJECT } from './activeProjects.js';
import { publicProject } from './systemInfo.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const isTestLoopback = (req) =>
  process.env.NODE_ENV === 'test' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);

// ============================================================================
//  38 — SIFREMI UNUTTUM
// ============================================================================
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
export const RESET_IP_WINDOW_MS = 15 * 60 * 1000;
export const RESET_IP_MAX = 10;
export const RESET_USER_WINDOW_MS = 60 * 60 * 1000;
// (kullanici adi, kaynak) cifti basina siki sinir; kullanici adi basina (her kaynaktan) gevsek tavan.
// Baska kaynaktan gelen saldirgan kurbanin kendi istegini siki sinirla bloklayamaz.
export const RESET_USER_MAX = 3;
export const RESET_USER_CEILING = 20;
// Hiz siniri asildiginda yonetici kuyrugundaki TEK bekleyen satirin isareti (note alaninda;
// yonetici "cozuldu/reddedildi" derken kendi notuyla ezer).
export const RESET_RATE_LIMITED_NOTE = 'rate_limited';
const RESET_QUEUE_MAX = 200;
// Herkese AYNI govde (var olmayan, kurumsal, pasif, hiz siniri asan dahil).
export const RESET_GENERIC = Object.freeze({
  ok: true,
  code: 'RESET_REQUESTED',
  message:
    'İsteğiniz alındı. Hesap bu sistemde yerel bir hesapsa yönetici parolanızı sıfırlayacak; kayıtlı bir e-posta adresi ve e-posta sunucusu varsa ayrıca bir sıfırlama bağlantısı gönderilir. Kurumsal (dizin) hesabıyla giriyorsanız parolanız dizin hizmetindedir; dizin parolanızı kullanın.',
});
const RESET_INVALID = () =>
  bad('Sıfırlama bağlantısı geçersiz ya da süresi dolmuş. Yeni bir istek oluşturun.', 400, 'RESET_TOKEN_INVALID');
const tokenHashOf = (raw) => createHash('sha256').update(String(raw), 'utf8').digest('hex');
const usernameKeyOf = (raw) =>
  typeof raw === 'string' ? foldUsername(raw.split('\u0000').join('')).slice(0, 128) : '';

// Testler icin: SMTP yapilandirmasi ve gonderici degistirilebilir; arka plan isleri izlenir.
const resetTransport = { current: () => smtpSettings.current(), send: sendMail };
export function __setResetTransport(next) {
  if (next?.current) resetTransport.current = next.current;
  if (next?.send) resetTransport.send = next.send;
  if (next === null) {
    resetTransport.current = () => smtpSettings.current();
    resetTransport.send = sendMail;
  }
}
const pendingWork = new Set();
let resetQueue = Promise.resolve();
/** Testler: kuyruga alinmis sifirlama islerinin bitmesini bekler. */
export async function drainResetWork() {
  while (pendingWork.size) await Promise.allSettled([...pendingWork]);
}
function track(p) {
  pendingWork.add(p);
  p.finally(() => pendingWork.delete(p));
}

/** PUBLIC_APP_URL gecerli bir http(s) adresi mi? */
function publicAppUrlSet(env = process.env) {
  const raw = String(env.PUBLIC_APP_URL || '').trim();
  if (!raw) return false;
  try {
    return ['http:', 'https:'].includes(new URL(raw).protocol);
  } catch {
    return false;
  }
}
export const PUBLIC_APP_URL_MISSING_MESSAGE = 'PUBLIC_APP_URL tanımlı değil; sıfırlama e-postası gönderilmez';
/**
 * Uretimde (NODE_ENV=production) PUBLIC_APP_URL yoksa sifirlama baglantisi CORS_ORIGIN'e ya da
 * localhost'a duserdi (yanlis sunucu): e-posta yolu kapanir, istek yonetici kuyrugunda kalir.
 */
export function resetMailHostMissing(env = process.env) {
  return env.NODE_ENV === 'production' && !publicAppUrlSet(env);
}

function appBaseUrl() {
  const raw = (process.env.PUBLIC_APP_URL || process.env.CORS_ORIGIN || 'http://localhost:5173').trim();
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return 'http://localhost:5173';
  }
}

async function systemAudit(action, { userId = null, ...metadata } = {}) {
  try {
    await prisma.systemAuditLog.create({ data: { userId, action, metadata } });
  } catch (e) {
    logger.error('audit.system_write_failed', { err: e });
  }
}

/** Yanit gonderildikten SONRA calisir; sonucu disariya hicbir sekilde yansimaz. */
async function processResetRequest(rawName, ip) {
  const key = usernameKeyOf(rawName);
  if (!key) return;
  const now = Date.now();
  const userSince = new Date(now - RESET_USER_WINDOW_MS);
  const [byIp, byIpUser, byUser] = await Promise.all([
    prisma.passwordResetRequest.count({ where: { ip, createdAt: { gt: new Date(now - RESET_IP_WINDOW_MS) } } }),
    prisma.passwordResetRequest.count({ where: { usernameKey: key, ip, createdAt: { gt: userSince } } }),
    prisma.passwordResetRequest.count({ where: { usernameKey: key, createdAt: { gt: userSince } } }),
  ]);
  // Girişle aynı eşleme: birebir yazım önce, yoksa tek eşleşen hesap.
  const findUser = async () => {
    const account = await findAccountByUsername(prisma, rawName);
    return account.load(account.hit);
  };
  if (byIp >= RESET_IP_MAX || byIpUser >= RESET_USER_MAX || byUser >= RESET_USER_CEILING) {
    await systemAudit('password_reset.rate_limited', {
      username: key,
      scope: byIp >= RESET_IP_MAX ? 'ip' : byIpUser >= RESET_USER_MAX ? 'username_ip' : 'username',
      ip,
    });
    // Siniri asan istek de yoneticiye gorunur: yerel, etkin hesap icin TEK bekleyen satir
    // (varsa isaretlenir, yoksa acilir; yinelenmez). Posta gonderilmez, baglanti dokunulmaz.
    const user = await findUser();
    if (!user || !user.isActive || user.authProvider !== 'local') return;
    const open = await prisma.passwordResetRequest.findFirst({
      where: { userId: user.id, status: 'pending' },
      orderBy: { createdAt: 'desc' },
    });
    if (open) {
      if (open.note !== RESET_RATE_LIMITED_NOTE)
        await prisma.passwordResetRequest.updateMany({
          where: { id: open.id, status: 'pending' },
          data: { note: RESET_RATE_LIMITED_NOTE },
        });
    } else {
      await prisma.passwordResetRequest.create({
        data: { userId: user.id, usernameKey: key, ip, status: 'pending', note: RESET_RATE_LIMITED_NOTE },
      });
    }
    return;
  }
  const user = await findUser();
  let status = 'pending';
  if (!user || !user.isActive) status = 'void';
  else if (user.authProvider !== 'local') status = 'directory';
  else if (await prisma.passwordResetRequest.count({ where: { userId: user.id, status: 'pending' } }))
    status = 'duplicate';
  const row = await prisma.passwordResetRequest.create({
    data: { userId: status === 'void' ? null : user.id, usernameKey: key, ip, status },
  });
  await systemAudit('password_reset.requested', {
    username: key,
    ...(user && status !== 'void' ? { targetUserId: user.id } : {}),
    outcome: status,
    ip,
  });
  // Bekleyen ya da yinelenen istekte (yerel, etkin hesap) e-posta kanali varsa baglanti gonderilir.
  if (!['pending', 'duplicate'].includes(status) || !user.email) return;
  // Hala gecerli bir baglanti varsa YENI posta gonderilmez ve o baglanti iptal EDILMEZ: baskasinin
  // istegi kurbanin elindeki baglantiyi gecersiz kilamaz (sifirlamayi engelleme saldirisi).
  const live = await prisma.passwordResetRequest.count({
    where: { userId: user.id, tokenHash: { not: null }, tokenUsedAt: null, tokenExpiresAt: { gt: new Date() } },
  });
  if (live) {
    await systemAudit('password_reset.mail_skipped', { targetUserId: user.id, requestId: row.id, cause: 'link_live' });
    return;
  }
  if (resetMailHostMissing()) {
    // Baglanti yanlis sunucuyu gosterirdi: posta gitmez, belirtec uretilmez (yonetici yolu calisir).
    logger.warn('password_reset.public_url_missing');
    await systemAudit('password_reset.mail_skipped', {
      targetUserId: user.id,
      requestId: row.id,
      cause: 'public_url_missing',
    });
    return;
  }
  let config;
  try {
    config = await resetTransport.current();
  } catch {
    config = null;
  }
  if (!config) return;
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  await prisma.passwordResetRequest.update({
    where: { id: row.id },
    data: { tokenHash: tokenHashOf(token), tokenExpiresAt: expiresAt },
  });
  const link = `${appBaseUrl()}/#reset-token=${token}`;
  try {
    await resetTransport.send(config, {
      to: user.email,
      subject: 'GİTSİS parola sıfırlama / password reset',
      text:
        `Merhaba ${user.name || user.username},\n\nParolanızı sıfırlamak için 30 dakika içinde şu bağlantıyı açın:\n${link}\n\n` +
        'Bu isteği siz yapmadıysanız bu iletiyi yok sayın; parolanız değişmez.\n\n' +
        `To reset your password open this link within 30 minutes:\n${link}\n\nIf you did not ask for this, ignore this message.`,
      html:
        `<p>Merhaba ${escapeHtml(user.name || user.username)},</p>` +
        `<p>Parolanızı sıfırlamak için 30 dakika içinde <a href="${escapeHtml(link)}">bu bağlantıyı</a> açın.</p>` +
        '<p>Bu isteği siz yapmadıysanız bu iletiyi yok sayın; parolanız değişmez.</p>' +
        `<p>To reset your password open <a href="${escapeHtml(link)}">this link</a> within 30 minutes. If you did not ask for this, ignore this message.</p>`,
    });
    await systemAudit('password_reset.mail_sent', { targetUserId: user.id, requestId: row.id });
  } catch (e) {
    await prisma.passwordResetRequest.update({ where: { id: row.id }, data: { tokenExpiresAt: new Date() } });
    await systemAudit('password_reset.mail_failed', {
      targetUserId: user.id,
      requestId: row.id,
      code: e?.code || null,
    });
  }
}

/**
 * Yöneticinin geçici parola verdiği isteği aynı işlemde "çözüldü" yapar (server.js PATCH
 * /admin/users/:id, `resetRequestId`). İstek o kişiye ait ve bekliyor olmalıdır. Değilse işlem geri alınır.
 */
export async function resolveResetRequestTx(tx, { id, user, adminId, note, ip }) {
  if (typeof id !== 'string' || !id || id.length > 100)
    throw bad('Parola isteği kimliği geçersiz.', 400, 'INVALID_FIELD');
  const done = await tx.passwordResetRequest.updateMany({
    where: { id, userId: user.id, status: 'pending' },
    data: {
      status: 'resolved',
      resolvedAt: new Date(),
      resolvedBy: adminId,
      note: typeof note === 'string' ? note.trim().slice(0, 500) || null : null,
      tokenExpiresAt: new Date(),
    },
  });
  if (done.count !== 1)
    throw bad(
      'Bu parola isteği artık beklemiyor. Listeyi yenileyin, parola değiştirilmedi.',
      409,
      'RESET_REQUEST_CLOSED',
    );
  await tx.systemAuditLog.create({
    data: {
      userId: adminId,
      action: 'admin.password_reset.resolved',
      metadata: { targetUserId: user.id, targetUsername: user.username, requestId: id, ip },
    },
  });
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function resetRequestView(r, users) {
  const u = r.userId ? users.get(r.userId) : null;
  return {
    id: r.id,
    userId: r.userId,
    username: u?.username ?? r.usernameKey,
    name: u?.name ?? null,
    authProvider: u?.authProvider ?? null,
    isActive: u?.isActive ?? null,
    hasEmail: Boolean(u?.email),
    linkSent: Boolean(r.tokenHash),
    linkActive: Boolean(r.tokenHash && !r.tokenUsedAt && r.tokenExpiresAt && r.tokenExpiresAt > new Date()),
    status: r.status,
    // Hiz siniri asildiginda acilan / isaretlenen bekleyen satir (yonetici kuyrugunda gorunur).
    rateLimited: r.status === 'pending' && r.note === RESET_RATE_LIMITED_NOTE,
    ip: r.ip || null,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
    note: r.note === RESET_RATE_LIMITED_NOTE ? null : (r.note ?? null),
  };
}

// ============================================================================
//  39 — SISTEM DENETIM KAYDI (suzgec + sayfa + disa aktarim)
// ============================================================================
export const ADMIN_AUDIT_PAGE_MAX = 500;
const ADMIN_AUDIT_EXPORT_BATCH = 1000;

function listParam(v) {
  if (typeof v !== 'string' || !v.trim()) return [];
  return [
    ...new Set(
      v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => x.slice(0, 120)),
    ),
  ].slice(0, 50);
}
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Suzgec kosullari (Prisma.sql parcalari). Gecersiz tarih -> 400. */
// "createdAt" saat dilimsiz (UTC duvar saati) tutulur; ham SQL'de JS Date timestamptz gider ve
// oturum saat dilimi UTC degilse karsilastirma kayar. Parametre UTC duvar saatine cevrilir.
const utcTs = (d) => Prisma.sql`(${d}::timestamptz AT TIME ZONE 'UTC')`;

export function adminAuditConditions(q = {}) {
  const parts = [];
  const actions = listParam(q.action);
  if (actions.length) parts.push(Prisma.sql`a.action IN (${Prisma.join(actions)})`);
  const user = typeof q.userId === 'string' ? q.userId.trim().slice(0, 64) : '';
  if (user)
    parts.push(
      Prisma.sql`(a."userId" = ${user} OR a.metadata->>'targetUserId' = ${user} OR a.metadata->>'userId' = ${user})`,
    );
  for (const [k, op] of [
    ['from', '>='],
    ['to', '<'],
  ]) {
    if (q[k] === undefined || q[k] === '') continue;
    const d = new Date(String(q[k]));
    if (typeof q[k] !== 'string' || Number.isNaN(d.getTime()))
      throw bad(`"${k}" geçerli bir ISO tarihi olmalıdır.`, 400, 'INVALID_FIELD');
    parts.push(op === '>=' ? Prisma.sql`a."createdAt" >= ${utcTs(d)}` : Prisma.sql`a."createdAt" < ${utcTs(d)}`);
  }
  const text = typeof q.q === 'string' ? q.q.trim().slice(0, 200) : '';
  if (text) {
    const pat = `%${likeEscape(text)}%`;
    parts.push(Prisma.sql`(a.action ILIKE ${pat} OR a.metadata::text ILIKE ${pat})`);
  }
  return parts;
}
const whereOf = (parts) => (parts.length ? Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty);

function decodeCursor(raw) {
  let c;
  try {
    c = JSON.parse(Buffer.from(String(raw), 'base64url').toString('utf8'));
  } catch {
    c = null;
  }
  if (!Array.isArray(c) || c.length !== 2 || typeof c[1] !== 'string' || Number.isNaN(new Date(c[0]).getTime()))
    throw bad('Geçersiz imleç.', 400, 'INVALID_PAGINATION');
  return [new Date(c[0]), c[1]];
}
const encodeCursor = (row) =>
  Buffer.from(JSON.stringify([new Date(row.createdAt).toISOString(), row.id])).toString('base64url');

async function actorNames(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const [users, tombs] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true, username: true } }),
    prisma.userTombstone.findMany({ where: { id: { in: list } }, select: { id: true, name: true, username: true } }),
  ]);
  const m = new Map();
  for (const t of tombs) m.set(t.id, { name: t.name, username: t.username, deleted: true });
  for (const u of users) m.set(u.id, { name: u.name, username: u.username, deleted: false });
  return m;
}

// Keep historical evidence intact. The retired account field is omitted only in
// administrative read models. Never strip a document or integration label.
export function visibleAccountAudit(action, metadata) {
  if (
    !['admin.user.create', 'admin.user.update', 'admin.user.delete'].includes(action) ||
    !metadata ||
    typeof metadata !== 'object' ||
    Array.isArray(metadata)
  )
    return metadata;
  const view = { ...metadata };
  delete view.clearanceLevel;
  if (Array.isArray(view.fields)) view.fields = view.fields.filter((k) => k !== 'clearanceLevel');
  if (view.changes && typeof view.changes === 'object' && !Array.isArray(view.changes)) {
    view.changes = { ...view.changes };
    delete view.changes.clearanceLevel;
  }
  return view;
}

const auditRowView = (r, names) => {
  const who = r.userId ? names.get(r.userId) : null;
  const meta = r.metadata && typeof r.metadata === 'object' ? r.metadata : {};
  return {
    id: r.id,
    userId: r.userId,
    actorName: who?.name ?? null,
    actorUsername: who?.username ?? (r.userId ? null : (meta.username ?? null)),
    actorDeleted: who?.deleted ?? false,
    action: r.action,
    targetUsername: meta.targetUsername ?? null,
    ip: meta.ip ?? null,
    metadata: visibleAccountAudit(r.action, meta),
    createdAt: r.createdAt,
  };
};

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let t = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const EXPORT_COLUMNS = [
  'createdAt',
  'action',
  'userId',
  'actorName',
  'actorUsername',
  'targetUsername',
  'ip',
  'metadata',
  'id',
];

// ============================================================================
//  40 — SISTEM DURUMU
// ============================================================================
const background = {
  lastTickAt: null,
  intervalMs: Math.max(Number(process.env.MAIL_LOOP_INTERVAL_MS) || 60_000, 5_000),
};
/** server.js arka plan dongusune eklenir: son turun zamani (bellekte). */
export function markBackgroundTick() {
  background.lastTickAt = new Date();
}
const STARTED_AT = Date.now();

function readVersion() {
  try {
    return JSON.parse(readFileSync(path.resolve(HERE, '../package.json'), 'utf8')).version || null;
  } catch {
    return null;
  }
}
const BACKEND_VERSION = readVersion();

function hostPortOfUrl(raw, defaultPort) {
  try {
    const u = new URL(String(raw).split(/[\s,]+/)[0]);
    return { host: u.hostname, port: Number(u.port) || defaultPort(u.protocol) };
  } catch {
    return null;
  }
}

async function migrationLine() {
  let dirs;
  try {
    dirs = (await readdir(path.resolve(HERE, '../prisma/migrations'), { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    dirs = [];
  }
  let rows;
  try {
    rows = await prisma.$queryRaw`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
  } catch {
    return { key: 'migrations', level: 'warn', hint: 'untracked', value: { known: dirs.length, tracked: false } };
  }
  const applied = new Set(rows.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name));
  const failed = rows.filter((r) => !r.finished_at && !r.rolled_back_at).length;
  const pending = dirs.filter((d) => !applied.has(d)).length;
  return {
    key: 'migrations',
    level: failed ? 'error' : pending ? 'warn' : 'ok',
    hint: failed ? 'failed' : pending ? 'pending' : 'current',
    value: { known: dirs.length, applied: applied.size, pending, failed, tracked: true },
  };
}

export async function systemStatus({ probe = false, ldapSettings } = {}) {
  const lines = [];
  // Veritabani
  const t0 = Date.now();
  let dbOk = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    dbOk = false;
  }
  lines.push({
    key: 'database',
    level: dbOk ? 'ok' : 'error',
    hint: dbOk ? 'reachable' : 'unreachable',
    value: { latencyMs: Date.now() - t0 },
  });
  if (dbOk) lines.push(await migrationLine());
  // Surum + calisma suresi
  lines.push({
    key: 'version',
    level: 'ok',
    hint: 'running',
    value: {
      version: BACKEND_VERSION,
      node: process.version,
      uptimeSec: Math.round(process.uptime()),
      startedAt: new Date(STARTED_AT).toISOString(),
    },
  });
  // Depolama: belgeler veritabaninda (bytea); disk dolulugu sunucunun calisma diskinden.
  let storage = { dbBytes: null, documentBytes: null, diskFreePct: null, diskTotalBytes: null };
  try {
    const [r] = await prisma.$queryRaw`SELECT pg_database_size(current_database())::bigint AS db,
      (SELECT COALESCE(SUM(pg_column_size(content)),0) FROM "ProjectDocument")::bigint AS docs`;
    storage.dbBytes = Number(r.db);
    storage.documentBytes = Number(r.docs);
  } catch {
    /* boyut okunamadi */
  }
  try {
    const fsInfo = await statfs(
      process.env.BACKUP_DIR && existsSync(process.env.BACKUP_DIR) ? process.env.BACKUP_DIR : process.cwd(),
    );
    const total = Number(fsInfo.blocks) * Number(fsInfo.bsize);
    const free = Number(fsInfo.bavail) * Number(fsInfo.bsize);
    storage.diskTotalBytes = total;
    storage.diskFreePct = total > 0 ? Math.round((free / total) * 1000) / 10 : null;
  } catch {
    /* statfs yok */
  }
  const freePct = storage.diskFreePct;
  lines.push({
    key: 'storage',
    level: freePct == null ? 'warn' : freePct < 5 ? 'error' : freePct < 15 ? 'warn' : 'ok',
    hint: freePct == null ? 'unknown' : freePct < 15 ? 'lowDisk' : 'fine',
    value: storage,
  });
  // L11 / O15: son yedek (BACKUP_DIR yapilandirilmissa en yeni yedek dosyasinin zamani).
  lines.push(await backupLine());
  // SMTP
  let smtp;
  try {
    smtp = await smtpSettings.current();
  } catch {
    smtp = null;
  }
  const outbox = await prisma.outboundMail.groupBy({ by: ['status'], _count: { _all: true } }).catch(() => []);
  const dead = outbox.find((g) => g.status === 'dead')?._count._all || 0;
  const smtpReach = smtp && probe ? await probeTcp(smtp.host, smtp.port) : null;
  lines.push({
    key: 'smtp',
    level: !smtp ? 'ok' : smtpReach === false ? 'error' : dead ? 'warn' : 'ok',
    hint: !smtp ? 'notConfigured' : smtpReach === false ? 'unreachable' : dead ? 'deadMail' : 'configured',
    value: { configured: Boolean(smtp), reachable: smtpReach, deadMail: dead },
  });
  // LDAP
  let ldapCfg;
  try {
    ldapCfg = ldapSettings ? (await ldapSettings.current()).config : null;
  } catch {
    ldapCfg = { enabled: true, unreadable: true };
  }
  const ldapOn = Boolean(ldapCfg?.enabled);
  let ldapReach = null;
  if (ldapOn && probe && !ldapCfg.unreadable) {
    const hp = hostPortOfUrl(ldapCfg.url, (proto) => (proto === 'ldaps:' ? 636 : 389));
    ldapReach = hp ? await probeTcp(hp.host, hp.port) : false;
  }
  lines.push({
    key: 'ldap',
    level: !ldapOn ? 'ok' : ldapCfg.unreadable || ldapReach === false ? 'error' : 'ok',
    hint: !ldapOn
      ? 'notConfigured'
      : ldapCfg.unreadable
        ? 'unreadable'
        : ldapReach === false
          ? 'unreachable'
          : 'configured',
    value: { configured: ldapOn, reachable: ldapReach },
  });
  // Arka plan dongusu + proje isleri
  const ageMs = background.lastTickAt ? Date.now() - background.lastTickAt.getTime() : null;
  const [failedJobs, staleJobs] = await Promise.all([
    prisma.projectBackgroundJob
      .count({ where: { state: 'failed', finishedAt: { gt: new Date(Date.now() - 24 * 3600 * 1000) } } })
      .catch(() => 0),
    prisma.projectBackgroundJob
      // Arsivdeki projenin isi bilerek bekletilir (activeProjects.js): takilmis sayilmaz.
      .count({
        where: {
          state: 'queued',
          createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) },
          project: ACTIVE_PROJECT,
        },
      })
      .catch(() => 0),
  ]);
  const loopLate = ageMs != null && ageMs > background.intervalMs * 3;
  lines.push({
    key: 'jobs',
    level: loopLate ? 'error' : ageMs == null || failedJobs || staleJobs ? 'warn' : 'ok',
    hint: loopLate
      ? 'loopLate'
      : ageMs == null
        ? 'loopNotStarted'
        : failedJobs || staleJobs
          ? 'jobProblems'
          : 'running',
    value: {
      lastRunAt: background.lastTickAt ? background.lastTickAt.toISOString() : null,
      intervalSec: Math.round(background.intervalMs / 1000),
      failedJobs24h: failedJobs,
      staleQueued: staleJobs,
    },
  });
  // Kilitli hesaplar (imza kilidi + giris cift kilidi)
  const nowMs = Date.now();
  const [lockedUsers, lockedPairs] = await Promise.all([
    prisma.user.count({ where: { lockedUntil: { gt: new Date(nowMs) } } }).catch(() => 0),
    prisma.$queryRaw`SELECT COUNT(DISTINCT subject)::int AS n FROM "LoginThrottle" WHERE "lockedUntilMs" > ${BigInt(nowMs)}`
      .then((r) => r[0]?.n ?? 0)
      .catch(() => 0),
  ]);
  const locked = lockedUsers + lockedPairs;
  lines.push({
    key: 'locked',
    level: locked ? 'warn' : 'ok',
    hint: locked ? 'some' : 'none',
    value: { lockedAccounts: lockedUsers, lockedLogins: lockedPairs },
  });
  // Uretimde PUBLIC_APP_URL yoksa parola sifirlama e-postasi gonderilmez (yalniz bu durumda satir).
  if (resetMailHostMissing())
    lines.push({
      key: 'publicUrl',
      level: 'warn',
      hint: 'missing',
      message: PUBLIC_APP_URL_MISSING_MESSAGE,
      value: { configured: false },
    });
  const worst = lines.some((l) => l.level === 'error')
    ? 'error'
    : lines.some((l) => l.level === 'warn')
      ? 'warn'
      : 'ok';
  return { generatedAt: new Date().toISOString(), overall: worst, probed: probe, lines };
}

// ============================================================================
//  41 — YEDEKLEME
// ============================================================================
const BACKUP_FILE_RE = /\.(dump|dump\.enc|backup|sql|sql\.gz)$/i;
export const BACKUP_COMMANDS = Object.freeze({
  // Tur 2 (O6): betikler depo kokundeki scripts/ dizinindedir (backend/scripts degil).
  backup: 'BACKUP_DIR="/path/to/backups" bash scripts/backup.sh',
  restore:
    "createdb -O gitsis_public gitsis_public_restore && bash scripts/restore.sh '/path/to/backup.dump' --target 'postgresql://gitsis_public@localhost/gitsis_public_restore'",
  docs: 'README.md · scripts/restore.sh --help',
});
const backupRun = {
  running: false,
  startedAt: null,
  finishedAt: null,
  ok: null,
  file: null,
  size: null,
  exitCode: null,
  errorCode: null,
  lines: [],
};

function backupDir() {
  const d = (process.env.BACKUP_DIR || '').trim();
  return d && path.isAbsolute(d) ? path.resolve(d) : null;
}
function pgDumpPath() {
  const p = (process.env.PG_DUMP_PATH || '').trim();
  if (!p || !path.isAbsolute(p) || !/^pg_dump(\.exe)?$/i.test(path.basename(p))) return null;
  return existsSync(p) ? p : null;
}

async function listBackups(dir) {
  const out = [];
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    if (!ent.isFile() || !BACKUP_FILE_RE.test(ent.name)) continue;
    try {
      const s = await stat(path.join(dir, ent.name));
      out.push({ name: ent.name, size: s.size, modifiedAt: s.mtime.toISOString() });
    } catch {
      /* dosya o arada silindi */
    }
  }
  return out.sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1)).slice(0, 10);
}

// Yedeklerin başka bir sistemle alındığı beyanı: {by, at}. Yalnız BACKUP_DIR yokken geçerlidir.
const BACKUP_EXTERNAL_KEY = 'backup_external';
export async function readExternalBackup() {
  const row = await prisma.systemSetting.findUnique({ where: { key: BACKUP_EXTERNAL_KEY } });
  try {
    const { by, at } = JSON.parse(row?.value ?? 'null') ?? {};
    return typeof by === 'string' && !Number.isNaN(Date.parse(at)) ? { by, at } : null;
  } catch {
    return null;
  }
}
/** Beyanı yazar ya da kaldırır. Uyarıyı susturduğu için denetim kaydı aynı işlemde yazılır. */
async function setExternalBackup(external, { userId, ip }) {
  const value = JSON.stringify({ by: userId, at: new Date().toISOString() });
  await prisma.$transaction(async (tx) => {
    if (external)
      await tx.systemSetting.upsert({
        where: { key: BACKUP_EXTERNAL_KEY },
        create: { key: BACKUP_EXTERNAL_KEY, value },
        update: { value },
      });
    else await tx.systemSetting.deleteMany({ where: { key: BACKUP_EXTERNAL_KEY } });
    await tx.systemAuditLog.create({
      data: { action: 'admin.backup.external', userId, metadata: { external, ip } },
    });
  });
}

/** Son yedek bu kadar saatten eskiyse durum satiri uyari verir (gunluk yedek + pay). */
export const BACKUP_STALE_HOURS = 48;

/** Sistem durumu satiri: son yedegin zamani / yasi (BACKUP_DIR yoksa uyari, baska sistem beyani varsa bilgi). */
export async function backupLine(now = Date.now(), external = undefined) {
  const empty = {
    lastBackupAt: null,
    lastBackupName: null,
    lastBackupSize: null,
    ageHours: null,
    staleAfterHours: BACKUP_STALE_HOURS,
  };
  const dir = backupDir();
  if (!dir) {
    const declared = external === undefined ? await readExternalBackup().catch(() => null) : external;
    return {
      key: 'backup',
      level: declared ? 'ok' : 'warn',
      hint: declared ? 'external' : 'notConfigured',
      value: { configured: false, ...empty, ...(declared && { external: { at: declared.at } }) },
    };
  }
  let ready;
  let files = [];
  try {
    ready = (await stat(dir)).isDirectory();
    if (ready) files = await listBackups(dir);
  } catch {
    ready = false;
  }
  if (!ready) return { key: 'backup', level: 'warn', hint: 'dirMissing', value: { configured: true, ...empty } };
  const last = files[0] || null;
  const ageHours = last ? Math.round(((now - Date.parse(last.modifiedAt)) / 3600000) * 10) / 10 : null;
  const stale = ageHours == null || ageHours > BACKUP_STALE_HOURS;
  return {
    key: 'backup',
    level: stale ? 'warn' : 'ok',
    hint: !last ? 'none' : stale ? 'stale' : 'recent',
    value: {
      configured: true,
      ...empty,
      lastBackupAt: last?.modifiedAt ?? null,
      lastBackupName: last?.name ?? null,
      lastBackupSize: last?.size ?? null,
      ageHours,
    },
  };
}

export async function backupView() {
  const dir = backupDir();
  let dirReady = false;
  let files = [];
  if (dir) {
    try {
      dirReady = (await stat(dir)).isDirectory();
      if (dirReady) files = await listBackups(dir);
    } catch {
      dirReady = false;
    }
  }
  const dumpReady = Boolean(pgDumpPath());
  const declared = dir ? null : await readExternalBackup();
  const declaredBy = declared && (await resolveActorNames(prisma, [declared.by])).get(declared.by);
  return {
    dirConfigured: Boolean(dir),
    dirReady,
    pgDumpConfigured: dumpReady,
    canRunNow: Boolean(dir && dirReady && dumpReady),
    files,
    latest: files[0] || null,
    external: declared && { at: declared.at, byName: declaredBy?.name ?? null },
    commands: BACKUP_COMMANDS,
    run: { ...backupRun, lines: backupRun.lines.slice(-60) },
  };
}

function pgEnvFromUrl(raw) {
  const u = new URL(raw);
  return {
    PGHOST: u.hostname,
    PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, '')),
  };
}
// pg_dump --verbose satirlarindan yalniz ilerleme cumleleri (baglanti/kullanici bilgisi gecmez).
const PROGRESS_RE =
  /^pg_dump: (reading|identifying|saving|dumping contents of table|processing|finding|flagging|last built-in)/i;

/** Yedegi BASLATIR (arka planda); ilerleme GET /admin/backup ile okunur. */
export async function startBackup(actor) {
  const dir = backupDir();
  const bin = pgDumpPath();
  if (!dir || !bin)
    throw bad('Sunucu yedeği yapılandırılmamış (BACKUP_DIR ve PG_DUMP_PATH).', 409, 'BACKUP_NOT_CONFIGURED');
  if (backupRun.running) throw bad('Bir yedek zaten alınıyor.', 409, 'BACKUP_RUNNING');
  // Bayrak HICBIR await'ten once ve esZAMANLI alinir: ayni anda gelen ikinci istek 409 alir
  // (iki pg_dump baslamaz). Asagidaki her hata yolunda geri birakilir.
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  const name = `gitsis-${stamp}.dump`;
  const target = path.join(dir, name);
  const partial = `${target}.partial`;
  Object.assign(backupRun, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    ok: null,
    file: name,
    size: null,
    exitCode: null,
    errorCode: null,
    lines: [],
  });
  const abort = (errorCode) =>
    Object.assign(backupRun, { running: false, ok: false, errorCode, finishedAt: new Date().toISOString() });
  let env;
  let child;
  try {
    try {
      env = { ...process.env, ...pgEnvFromUrl(process.env.DATABASE_URL) };
    } catch {
      throw Object.assign(bad('Veritabanı bağlantısı okunamadı.', 500), { backupCode: 'DATABASE_URL' });
    }
    await mkdir(dir, { recursive: true });
    await systemAudit('admin.backup.started', { userId: actor, file: name });
    child = spawn(bin, ['--format=custom', '--verbose', '--no-password', '--file', partial], {
      env,
      shell: false,
      windowsHide: true,
    });
  } catch (e) {
    abort(e?.backupCode || 'BACKUP_START_FAILED');
    throw e;
  }
  const started = Date.now();
  let buf = '';
  child.stderr.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    const parts = buf.split(/\r?\n/);
    buf = parts.pop();
    for (const line of parts) {
      if (PROGRESS_RE.test(line)) {
        backupRun.lines.push(line.slice(0, 200));
        if (backupRun.lines.length > 400) backupRun.lines.splice(0, backupRun.lines.length - 400);
      }
    }
  });
  child.stdout.resume();
  const timer = setTimeout(() => child.kill(), 30 * 60 * 1000);
  timer.unref?.();
  let finished = false;
  const finish = async (code) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    let ok = code === 0;
    let size = null;
    try {
      if (ok) {
        await rename(partial, target);
        size = (await stat(target)).size;
        const hash = createHash('sha256');
        await new Promise((resolve, reject) =>
          createReadStream(target)
            .on('data', (d) => hash.update(d))
            .on('end', resolve)
            .on('error', reject),
        );
        await writeFile(`${target}.sha256`, `${hash.digest('hex')}  ${name}\n`, { mode: 0o600 });
      } else {
        await unlink(partial).catch(() => {});
      }
    } catch {
      ok = false;
    }
    Object.assign(backupRun, {
      running: false,
      ok,
      size,
      exitCode: code,
      errorCode: ok ? null : 'PG_DUMP_FAILED',
      finishedAt: new Date().toISOString(),
    });
    await systemAudit('admin.backup.finished', {
      userId: actor,
      file: name,
      ok,
      size,
      exitCode: code,
      durationMs: Date.now() - started,
    });
  };
  child.on('error', () => finish(-1));
  child.on('close', (code) => finish(code));
  return { started: true, file: name };
}
/** Testler: suren yedegin bitmesini bekler. */
export async function waitBackupIdle(timeoutMs = 60000) {
  const until = Date.now() + timeoutMs;
  while (backupRun.running && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  return { ...backupRun };
}

// ============================================================================
//  42 — PROJE ARSIVI (merkezi yazma kapisi)
// ============================================================================
// Arsivdeki projede yazma DISI kalan POST'lar (okuma / onizleme / disa aktarim / kisisel durum).
const ARCHIVE_ALLOWED_POSTS = [
  /^\/query(\/validate)?$/,
  /^\/data-model\/check-link$/,
  /^\/links\/check-bulk$/,
  /^\/rich-text\/resolve$/,
  /^\/quality\/analyze-text$/,
  /^\/reports\/link-matrix(\/export)?$/,
  /^\/export\/view$/,
  /^\/workflows\/validate$/,
  /^\/document-types\/[^/]+\/template\/validate$/,
  /^\/impact\/[^/]+\/[^/]+\/preview$/,
  /^\/ingestion\/preview$/,
  /^\/reimport\/(spreadsheet|reqif)\/preview$/,
  /^\/doors\/profiles\/[^/]+\/preview$/,
  /^\/spec-documents\/[^/]+\/baselines\/[^/]+\/revert-preview$/,
  /^\/mark-visited$/,
  /^\/project-template$/,
  /^\/clone$/,
];
// Kisisel (proje icerigi olmayan) durum: izleme, kayitli gorunumler, duzenleme kilidinin birakilmasi.
const ARCHIVE_ALLOWED_ANY = [/^\/watches(\/|$)/, /^\/views(\/|$)/, /^\/unarchive$/, /^\/archive$/];
const ARCHIVE_ALLOWED_DELETE = [/^\/locks(\/|$)/];

const normPath = (raw) => {
  let p = String(raw || '').toLowerCase();
  let end = p.length;
  while (end > 1 && p.charCodeAt(end - 1) === 47) end--;
  return p.slice(0, end);
};

export function projectArchiveRefusal() {
  return bad(
    'Proje arşivde; salt okunurdur. Değişiklik yapmak için Proje Yürütücüsü projeyi arşivden çıkarmalıdır.',
    409,
    'PROJECT_ARCHIVED',
  );
}
/** app.use('/api/projects/:pid', archivedProjectGuard) — :pid guard'indan SONRA. */
export function archivedProjectGuard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const p = normPath(req.path);
  if (ARCHIVE_ALLOWED_ANY.some((re) => re.test(p))) return next();
  if (req.method === 'POST' && ARCHIVE_ALLOWED_POSTS.some((re) => re.test(p))) return next();
  if (req.method === 'DELETE' && ARCHIVE_ALLOWED_DELETE.some((re) => re.test(p))) return next();
  prisma.project
    .findUnique({ where: { id: req.params.pid }, select: { archivedAt: true } })
    .then((row) => {
      if (!row?.archivedAt) return next();
      const e = projectArchiveRefusal();
      res.status(409).json({ error: e.message, code: e.code });
    })
    .catch(() => res.status(500).json({ error: 'Sunucu hatası.' }));
}

async function setArchived(projectId, { archive, actor, reason, by }) {
  // Istek kapsami disinda: arsiv satiri proje duzeyinde (seviye 1) — tum uyeler gorur; icerik okunmaz.
  return withAccessScope(undefined, () =>
    prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      const p = await tx.project.findUnique({ where: { id: projectId } });
      if (!p) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
      if (archive && p.archivedAt) throw bad('Proje zaten arşivde.', 409, 'ALREADY_ARCHIVED');
      if (!archive && !p.archivedAt) throw bad('Proje arşivde değil.', 409, 'NOT_ARCHIVED');
      const updated = await tx.project.update({
        where: { id: projectId },
        data: archive
          ? { archivedAt: new Date(), archivedBy: actor, archiveReason: reason }
          : { archivedAt: null, archivedBy: null, archiveReason: null },
      });
      await tx.auditLog.create({
        data: {
          projectId,
          action: archive ? 'PROJECT_ARCHIVE' : 'PROJECT_UNARCHIVE',
          entityType: 'project',
          entityId: projectId,
          field: 'archivedAt',
          oldValue: p.archivedAt ? p.archivedAt.toISOString() : null,
          newValue: updated.archivedAt ? updated.archivedAt.toISOString() : null,
          reason: reason || null,
          actor,
          clearanceLevel: 1,
          message: archive
            ? `Proje arşivlendi${by === 'admin' ? ' (yönetici)' : ''}: "${p.name}".`
            : `Proje arşivden çıkarıldı${by === 'admin' ? ' (yönetici)' : ''}: "${p.name}".`,
        },
      });
      return updated;
    }),
  );
}
const archiveView = (p) => ({
  id: p.id,
  name: p.name,
  archivedAt: p.archivedAt,
  archivedBy: p.archivedBy,
  archiveReason: p.archiveReason,
});

// ============================================================================
//  43 — ICERIKLI PROJE KOPYASI
// ============================================================================
export const cloneMaxItems = () => Math.max(1, Number(process.env.PROJECT_CLONE_MAX_ITEMS) || 20000);
export const CLONE_USER_MAX = 5;
const CODE_PREFIX_RE = /^[A-Za-z0-9ĞÜŞİÖÇğüşıöç._-]+$/;
const CREATE_CHUNK = 1000;

function cleanPrefix(value) {
  const v = String(value ?? '').trim();
  if (!v) throw bad('Kod öneki zorunludur.', 400, 'CODE_PREFIX_REQUIRED');
  if (v.length > 40) throw bad('Kod öneki en fazla 40 karakter olabilir.', 400, 'INVALID_FIELD');
  if (!CODE_PREFIX_RE.test(v))
    throw bad('Kod öneki yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.', 400, 'INVALID_FIELD');
  return v;
}

/** Ust once gelecek sekilde siralar (dongu / eksik ust -> kok sayilir). */
function topoByParent(rows, parentKey) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = [];
  const state = new Map();
  const visit = (r) => {
    if (state.get(r.id) === 2) return;
    if (state.get(r.id) === 1) return; // dongu: ust yok sayilir
    state.set(r.id, 1);
    const parent = r[parentKey] ? byId.get(r[parentKey]) : null;
    if (parent) visit(parent);
    state.set(r.id, 2);
    out.push(r);
  };
  for (const r of rows) visit(r);
  return out;
}

async function createManyChunked(delegate, rows) {
  let count = 0;
  for (let i = 0; i < rows.length; i += CREATE_CHUNK)
    count += (await delegate.createMany({ data: rows.slice(i, i + CREATE_CHUNK) })).count;
  return count;
}

/**
 * Kaynak projeyi (istek kapsamli istemciyle: gizlilik + tip okuma izni) okuyup yeni projeye yazar.
 * Kopyalanmayanlar: onaylar, oylar, baseline'lar, gecmis/denetim, yorumlar, bildirimler,
 * diger uyeler, kutuphane dosyalari, Parca No'lar. Urun agaci (kalemler + belge baglari) kopyalanir.
 */
// Kopya uzun ve tek transaction'dir: sunucu genelinde ayni anda TEK kopya (tek surec varsayimi;
// cok surecte her surec kendi bayragini tutar, kullanici basina hiz siniri yine gecerlidir).
const cloneRun = { busy: false };
/** Testler: tek-ucus bayragini elle ayarlar. */
export function __setCloneBusy(v) {
  cloneRun.busy = Boolean(v);
}

/** Tek-ucus: bayrak esZAMANLI alinir (await'ten once), is bitince her yolda birakilir. */
export async function cloneProject(req, input) {
  if (cloneRun.busy)
    throw bad('Şu anda başka bir proje kopyalanıyor. Birkaç dakika sonra yeniden deneyin.', 409, 'CLONE_BUSY');
  cloneRun.busy = true;
  try {
    return await cloneProjectRun(req, input);
  } finally {
    cloneRun.busy = false;
  }
}

/**
 * Kopya TUM projeyi kapsar: cagiran projenin her kaydini gormeli (bkz. server.js yapisal guard,
 * assertFullProjectClearance). Gizli kisim sessizce atlanmaz; seviye yetmezse 403 ve sayim yok.
 * Satir icerigi okunmaz, yalniz en yuksek seviye.
 */
async function assertCloneClearance(pid) {
  const [r] = await prisma.$queryRaw`
    SELECT GREATEST(
      COALESCE((SELECT MAX("clearanceLevel") FROM "Requirement" WHERE "projectId" = ${pid}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "TestCase" WHERE "projectId" = ${pid}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "Component" WHERE "projectId" = ${pid}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "TraceabilityLink" WHERE "projectId" = ${pid}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "Document" WHERE "projectId" = ${pid}), 1),
      COALESCE((SELECT MAX("clearanceLevel") FROM "DocumentNode" WHERE "projectId" = ${pid}), 1)
    ) AS level`;
  try {
    assertClearance(r.level);
  } catch {
    throw bad(
      'Projenin tamamı bu işlemin kapsamına girmediği için kopya oluşturulamadı.',
      403,
      'CLONE_REQUIRES_FULL_CLEARANCE',
    );
  }
}

async function cloneProjectRun(req, { name, codePrefix, description }) {
  const pid = req.params.pid;
  const actor = actorOf(req);
  const creator = await prisma.user.findUnique({ where: { id: actor } });
  const caps = await capabilitiesOf(prisma, creator);
  if (!creator?.isActive || !caps.createProject)
    throw bad('Proje açma yetkiniz yok (create_project).', 403, 'CREATE_PROJECT_DENIED');
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName) throw bad('Proje adı zorunludur.', 400, 'INVALID_FIELD');
  if (cleanName.length > 200) throw bad('Proje adı en fazla 200 karakter olabilir.', 400, 'INVALID_FIELD');
  const prefix = cleanPrefix(codePrefix);
  const desc = typeof description === 'string' ? description.trim().slice(0, 5000) : null;
  const source = await prisma.project.findUnique({ where: { id: pid } });
  if (!source) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  if (!PROFILE_KEYS.includes(source.profile)) throw bad('Kaynak projenin profili tanınmıyor.', 400, 'INVALID_PROFILE');

  // Tam gizlilik kapsami ONCE: asagidaki sayimlar yalniz projenin tamamini gorebilene doner.
  await assertCloneClearance(pid);
  const [raw] = await prisma.$queryRaw`SELECT
      (SELECT COUNT(*)::int FROM "Requirement" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL) AS reqs,
      (SELECT COUNT(*)::int FROM "TestCase" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL) AS tests`;
  const max = cloneMaxItems();
  if (raw.reqs + raw.tests > max)
    throw bad(
      `Proje kopyalanamıyor: ${raw.reqs + raw.tests} madde var, en fazla ${max} madde kopyalanabilir.`,
      413,
      'CLONE_TOO_LARGE',
      { max, items: raw.reqs + raw.tests },
    );

  // --- Okuma (istek kapsami: gizlilik suzgeci + tip okuma izni) ---------------
  const [reqTypeWhere, testTypeWhere] = await Promise.all([
    readTypeWhere(prisma, req, 'requirement'),
    readTypeWhere(prisma, req, 'testcase'),
  ]);
  const structure = await captureProjectStructure(prisma, pid);
  const [reqs, tests, glossary, docs, components, componentDocs] = await Promise.all([
    prisma.requirement.findMany({ where: { projectId: pid, ...(reqTypeWhere || {}) } }),
    prisma.testCase.findMany({ where: { projectId: pid, ...(testTypeWhere || {}) } }),
    prisma.glossaryTerm.findMany({ where: { projectId: pid } }),
    prisma.document.findMany({
      where: { projectId: pid },
      select: { id: true, code: true, status: true, componentId: true },
    }),
    // Urun agaci (08): kalemler + belge baglari da kopyalanir (tam gizlilik kapsami yukarida denetlendi).
    prisma.component.findMany({ where: { projectId: pid }, orderBy: [{ sortIndex: 'asc' }, { createdAt: 'asc' }] }),
    prisma.componentDocument.findMany({ where: { projectId: pid }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  const itemIds = new Set([...reqs, ...tests, ...glossary].map((r) => r.id));
  const docIds = new Set(docs.map((d) => d.id));
  const [links, nodes, docLinks, positions, annotations] = await Promise.all([
    prisma.traceabilityLink.findMany({ where: { projectId: pid } }),
    prisma.documentNode.findMany({ where: { projectId: pid, documentId: { in: [...docIds] } } }),
    prisma.documentLink.findMany({ where: { projectId: pid } }),
    prisma.documentMapPosition.findMany({ where: { projectId: pid } }),
    prisma.documentMapAnnotation.findMany({ where: { projectId: pid } }),
  ]);
  const keptLinks = links.filter((l) => itemIds.has(l.fromId) && itemIds.has(l.toId));
  const keptDocLinks = docLinks.filter((l) => docIds.has(l.fromDocumentId) && docIds.has(l.toDocumentId));
  // Dugum: ogesi kopyalanmayan ya da ustu atlanan dugum atlanir (alt dugumleriyle).
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const keepNode = new Map();
  const nodeOk = (n, seen = new Set()) => {
    if (keepNode.has(n.id)) return keepNode.get(n.id);
    if (seen.has(n.id)) return false;
    seen.add(n.id);
    let ok = (!n.requirementId || itemIds.has(n.requirementId)) && (!n.testCaseId || itemIds.has(n.testCaseId));
    if (ok && n.parentNodeId) {
      const parent = nodeById.get(n.parentNodeId);
      ok = parent ? nodeOk(parent, seen) : false;
    }
    keepNode.set(n.id, ok);
    return ok;
  };
  const keptNodes = topoByParent(
    nodes.filter((n) => nodeOk(n)),
    'parentNodeId',
  );

  const oldPrefix = source.codePrefix;
  const usedText = new Set();
  const rewrite = (textId) => {
    let next =
      oldPrefix && textId.startsWith(`${oldPrefix}-`) ? `${prefix}-${textId.slice(oldPrefix.length + 1)}` : textId;
    if (usedText.has(next)) {
      let i = 2;
      while (usedText.has(`${next}-${i}`)) i++;
      next = `${next}-${i}`;
    }
    usedText.add(next);
    return next;
  };

  // `skipped` yalniz TIP okuma izninden dogan dislamalari sayar (gizlilik tam: yukarida denetlendi);
  // bag / dugum sayilari da yalniz okunan satirlardan hesaplanir, ham sayimdan degil.
  const skipped = {
    requirements: reqTypeWhere ? Math.max(0, raw.reqs - reqs.length) : 0,
    testCases: testTypeWhere ? Math.max(0, raw.tests - tests.length) : 0,
    links: links.length - keptLinks.length,
    documents: 0,
    documentNodes: nodes.length - keptNodes.length,
    documentLinks: docLinks.length - keptDocLinks.length,
    orphanedRequirements: 0,
    notCopied: [
      'approvals',
      'votes',
      'baselines',
      'history',
      'comments',
      'notifications',
      'members',
      'libraryFiles',
      // Parca No'lar (gereksinim ve urun agaci kalemi) kopyalanmaz: numara projede omur boyu
      // benzersizdir ve kalici kayda (kara liste) girer; kopya numarasiz baslar.
      'partNumbers',
    ],
  };

  const out = await prisma.$transaction(
    async (tx) => {
      const p = await tx.project.create({
        data: {
          name: cleanName,
          description: desc ?? source.description ?? '',
          codePrefix: prefix,
          profile: source.profile,
          componentLevels: source.componentLevels ?? [],
          ...(source.documentClassification ? { documentClassification: source.documentClassification } : {}),
        },
      });
      await lockProject(tx, p.id);
      await seedDefaultAttributeDefinitions(tx, p.id);
      await seedProfile(tx, p.id, source.profile, { documentTypes: true });
      await seedDataModel(tx, p.id, source.profile);
      await applyProjectTemplateTx(tx, p, structure, { actor });
      // Belge eslemesi (sablon yapisi belgeleri kodlariyla yeniden kurdu).
      const newDocs = await tx.document.findMany({ where: { projectId: p.id }, select: { id: true, code: true } });
      const newDocByCode = new Map(newDocs.map((d) => [d.code, d.id]));
      const docMap = new Map(docs.map((d) => [d.id, newDocByCode.get(d.code)]).filter(([, v]) => v));
      skipped.documents = docs.length - docMap.size;

      // Urun agaci (ust once; sira, ad, aciklama, gizlilik korunur; Parca No / blok kopyalanmaz).
      const compMap = new Map(components.map((c) => [c.id, randomUUID()]));
      const componentCount = await createManyChunked(
        tx.component,
        topoByParent(components, 'parentId').map((c) => ({
          id: compMap.get(c.id),
          projectId: p.id,
          parentId: c.parentId ? (compMap.get(c.parentId) ?? null) : null,
          name: c.name,
          description: c.description ?? '',
          partNo: null,
          partNoBlock: null,
          sortIndex: c.sortIndex,
          clearanceLevel: c.clearanceLevel,
        })),
      );
      const keptComponentDocs = componentDocs.filter((l) => compMap.has(l.componentId) && docMap.has(l.documentId));
      const componentDocumentCount = await createManyChunked(
        tx.componentDocument,
        keptComponentDocs.map((l) => ({
          projectId: p.id,
          componentId: compMap.get(l.componentId),
          documentId: docMap.get(l.documentId),
          createdAt: l.createdAt,
          createdBy: actor,
        })),
      );
      // Birincil kalem (Document.componentId) eslemesi.
      for (const d of docs) {
        if (!d.componentId || !docMap.has(d.id) || !compMap.has(d.componentId)) continue;
        await tx.document.update({
          where: { id: docMap.get(d.id) },
          data: { componentId: compMap.get(d.componentId) },
        });
      }

      // Gereksinimler (ust once).
      const reqMap = new Map(reqs.map((r) => [r.id, randomUUID()]));
      const reqRows = topoByParent(reqs, 'parentId').map((r) => {
        const parentId = r.parentId ? (reqMap.get(r.parentId) ?? null) : null;
        if (r.parentId && !parentId) skipped.orphanedRequirements += 1;
        return {
          id: reqMap.get(r.id),
          projectId: p.id,
          parentId,
          text_id: rewrite(r.text_id),
          title: r.title,
          description: r.description,
          type: r.type,
          field: r.field,
          status: STATUS.IN_REVIEW,
          version: 1,
          attributes: r.attributes ?? {},
          author: r.author,
          approvalStatus: 'Pending',
          workflowState: null,
          locked: false,
          clearanceLevel: r.clearanceLevel,
          relatedDocuments: r.relatedDocuments ?? [],
          plannedVerificationMethod: r.plannedVerificationMethod,
          componentId: r.componentId ? (compMap.get(r.componentId) ?? null) : null,
        };
      });
      // Ust once yazilmali (gizlilik miras tetikleyicisi ustu okur): siraya gore parcala.
      const reqCount = await createManyChunked(tx.requirement, reqRows);
      const testMap = new Map(tests.map((r) => [r.id, randomUUID()]));
      const testCount = await createManyChunked(
        tx.testCase,
        tests.map((r) => ({
          id: testMap.get(r.id),
          projectId: p.id,
          clearanceLevel: r.clearanceLevel,
          text_id: rewrite(r.text_id),
          version: 1,
          title: r.title,
          description: r.description,
          type: r.type,
          field: r.field,
          status: STATUS.IN_REVIEW,
          verificationMethod: r.verificationMethod,
          preconditions: r.preconditions,
          steps: r.steps ?? [],
          verificationStatus: 'Not Run',
          attributes: r.attributes ?? {},
          author: r.author,
          approvalStatus: 'Pending',
          workflowState: null,
          locked: false,
        })),
      );
      const gloMap = new Map(glossary.map((g) => [g.id, randomUUID()]));
      const gloCount = await createManyChunked(
        tx.glossaryTerm,
        glossary.map((g) => ({
          id: gloMap.get(g.id),
          projectId: p.id,
          text_id: rewrite(g.text_id),
          term: g.term,
          definition: g.definition,
          author: g.author,
        })),
      );
      const idOf = (old) => reqMap.get(old) || testMap.get(old) || gloMap.get(old);
      const linkCount = await createManyChunked(
        tx.traceabilityLink,
        keptLinks.map((l) => ({
          projectId: p.id,
          fromId: idOf(l.fromId),
          toId: idOf(l.toId),
          type: l.type,
          clearanceLevel: l.clearanceLevel,
          rationale: l.rationale ?? null,
          createdBy: actor,
        })),
      );
      // Belge dugumleri (ust once).
      const nodeMap = new Map(keptNodes.map((n) => [n.id, randomUUID()]));
      const nodeRows = keptNodes
        .filter((n) => docMap.has(n.documentId))
        .map((n) => ({
          id: nodeMap.get(n.id),
          projectId: p.id,
          documentId: docMap.get(n.documentId),
          parentNodeId: n.parentNodeId ? (nodeMap.get(n.parentNodeId) ?? null) : null,
          sortKey: n.sortKey,
          kind: n.kind,
          requirementId: n.requirementId ? reqMap.get(n.requirementId) : null,
          testCaseId: n.testCaseId ? testMap.get(n.testCaseId) : null,
          heading: n.heading,
          body: n.body,
          clauseNo: n.clauseNo,
          attributes: n.attributes ?? {},
          version: 1,
          clearanceLevel: n.clearanceLevel,
          createdBy: actor,
        }));
      const nodeCount = await createManyChunked(tx.documentNode, nodeRows);
      // Belge baglari (sablon birincil ust baglari zaten kurdu: yinelenen atlanir).
      // Sayimlar YAZILAN satirlardir (createMany .count): sablonun zaten kurdugu yinelenen
      // bag / konum (skipDuplicates) kopyalanmis sayilmaz.
      let docLinkCount = 0;
      if (keptDocLinks.length)
        ({ count: docLinkCount } = await tx.documentLink.createMany({
          data: keptDocLinks
            .filter((l) => docMap.has(l.fromDocumentId) && docMap.has(l.toDocumentId))
            .map((l) => ({
              projectId: p.id,
              fromDocumentId: docMap.get(l.fromDocumentId),
              toDocumentId: docMap.get(l.toDocumentId),
              kind: l.kind,
              customName: l.customName,
              note: l.note,
              createdBy: actor,
            })),
          skipDuplicates: true,
        }));
      // Kartlar cerceveleri kimligiyle anar: kopyada cercevelerin yeni kimligi yazilir.
      const annotationIds = new Map(annotations.map((a) => [a.id, randomUUID()]));
      const keptPositions = positions.filter((x) => docMap.has(x.documentId));
      let positionCount = 0;
      if (keptPositions.length)
        ({ count: positionCount } = await tx.documentMapPosition.createMany({
          data: keptPositions.map((x) => ({
            documentId: docMap.get(x.documentId),
            projectId: p.id,
            x: x.x,
            y: x.y,
            color: x.color,
            outsideFrames: x.outsideFrames.map((id) => annotationIds.get(id)).filter(Boolean),
          })),
          skipDuplicates: true,
        }));
      let annotationCount = 0;
      if (annotations.length)
        ({ count: annotationCount } = await tx.documentMapAnnotation.createMany({
          data: annotations.map((a) => ({
            id: annotationIds.get(a.id),
            projectId: p.id,
            kind: a.kind,
            x: a.x,
            y: a.y,
            w: a.w,
            h: a.h,
            text: a.text,
            color: a.color,
            createdBy: actor,
          })),
        }));
      await addCarriedRole(tx, creator.id, PROJECT_LEAD_ROLE, { actorId: actor, projectId: p.id });
      const member = await tx.projectMember.create({
        data: { projectId: p.id, userId: creator.id, roleKey: PROJECT_LEAD_ROLE },
      });
      const copied = {
        requirements: reqCount,
        testCases: testCount,
        glossary: gloCount,
        links: linkCount,
        documents: docMap.size,
        documentNodes: nodeCount,
        documentLinks: docLinkCount,
        mapPositions: positionCount,
        mapAnnotations: annotationCount,
        components: componentCount,
        componentDocuments: componentDocumentCount,
      };
      skipped.documentNodes += keptNodes.length - nodeRows.length;
      const summary = { sourceProjectId: pid, sourceName: source.name, copied, skipped };
      await audit(tx, p.id, {
        action: 'PROJECT_CLONE',
        entityType: 'project',
        entityId: p.id,
        actor,
        newValue: auditValue(summary),
        message: `Proje "${source.name}" projesinden içeriğiyle kopyalandı (kod öneki ${p.codePrefix}; ${copied.requirements} gereksinim, ${copied.testCases} test, ${copied.links} bağlantı).`,
      });
      await audit(tx, p.id, {
        action: 'MEMBER_ADD',
        entityType: 'member',
        entityId: member.id,
        field: 'roleKey',
        newValue: PROJECT_LEAD_ROLE,
        actor,
        message: `Üye eklendi: "${creator.name}" (proje lideri ve projeyi kopyalayan kullanıcı).`,
      });
      await audit(tx, pid, {
        action: 'PROJECT_CLONE_SOURCE',
        entityType: 'project',
        entityId: pid,
        actor,
        newValue: auditValue({ cloneProjectId: p.id, cloneName: p.name, copied }),
        message: `Proje içeriğiyle kopyalandı: yeni proje "${p.name}".`,
      });
      return { project: p, copied };
    },
    { maxWait: 15000, timeout: 600000 },
  );
  return { project: out.project, copied: out.copied, skipped };
}

// ============================================================================
//  YONLENDIRICILER
// ============================================================================
/**
 * /api altina baglanir: herkese acik sifirlama uclari + admin uclari.
 * @param {{ requireAdmin: Function, activeAdmin: Function, loginThrottle: object, ldapSettings: object,
 *           adminLimiter: Function }} deps
 */
export function adminPlusRouter({ requireAdmin, activeAdmin, loginThrottle, ldapSettings, adminLimiter }) {
  const r = express.Router();
  const completeLimiter = rateLimit({
    store: new PgRateLimitStore(prisma, { prefix: 'reset-complete' }),
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skip: isTestLoopback,
    message: { error: 'Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.', code: 'RATE_LIMITED' },
  });

  // --- 38: herkese acik ------------------------------------------------------
  r.post('/auth/password-reset', (req, res) => {
    const raw = typeof req.body?.username === 'string' ? req.body.username : '';
    const ip = String(req.ip || '').slice(0, 64);
    // Yanit ISTEN ONCE: hesap var/yok, kurumsal, hiz siniri — hicbiri sureye ya da govdeye yansimaz.
    res.status(202).set('Cache-Control', 'no-store').json(RESET_GENERIC);
    // Sel korumasi: kuyruk dolarsa istek sessizce dusurulur (yanit yine ayni).
    if (pendingWork.size >= RESET_QUEUE_MAX) {
      logger.warn('password_reset.queue_full', { ip });
      return;
    }
    // Isler SIRAYLA islenir: hiz siniri sayimi eszamanli isteklerle yarisa girmez.
    resetQueue = resetQueue
      .then(() => new Promise((resolve) => setImmediate(resolve)))
      .then(() => processResetRequest(raw, ip))
      .catch((e) => logger.warn('password_reset.process_failed', { err: { message: e?.message } }));
    track(resetQueue);
  });

  r.post(
    '/auth/password-reset/complete',
    completeLimiter,
    wrap(async (req, res) => {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const newPassword = req.body?.newPassword;
      if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) throw RESET_INVALID();
      const row = await prisma.passwordResetRequest.findUnique({ where: { tokenHash: tokenHashOf(token) } });
      if (!row || row.tokenUsedAt || !row.tokenExpiresAt || row.tokenExpiresAt <= new Date() || !row.userId)
        throw RESET_INVALID();
      if (!['pending', 'duplicate'].includes(row.status)) throw RESET_INVALID();
      const user = await prisma.user.findUnique({ where: { id: row.userId } });
      if (!user || !user.isActive || user.authProvider !== 'local') throw RESET_INVALID();
      validatePassword(newPassword, user.username);
      if (!/\S/u.test(newPassword)) throw bad('Parola yalnızca boşluktan oluşamaz.', 400, 'PASSWORD_POLICY');
      const admin = isAdminRole(user);
      const minLen = admin ? Math.max(12, PASSWORD_MIN_LENGTH) : PASSWORD_MIN_LENGTH;
      if ([...newPassword].length < minLen)
        throw bad(`Parola en az ${minLen} karakter olmalıdır.`, 400, 'PASSWORD_POLICY');
      const policy = await loadPasswordPolicy(prisma);
      assertPasswordPolicy(policy, newPassword, { admin });
      await assertNotReused(prisma, policy, user, newPassword);
      const passwordHash = await hashPassword(newPassword);
      await prisma.$transaction(async (tx) => {
        const used = await tx.passwordResetRequest.updateMany({
          where: { id: row.id, tokenUsedAt: null, tokenExpiresAt: { gt: new Date() } },
          data: { tokenUsedAt: new Date(), status: 'completed', resolvedAt: new Date() },
        });
        if (used.count !== 1) throw RESET_INVALID();
        const changed = await tx.user.updateMany({
          where: { id: user.id, passwordHash: user.passwordHash, isActive: true, authProvider: 'local' },
          data: { passwordHash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null },
        });
        if (changed.count !== 1) throw RESET_INVALID();
        await recordPasswordChangeTx(tx, policy, user.id, user.passwordHash);
        await bumpTokenVersion(tx, user.id);
        await tx.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        // Diger bekleyen istekler ve baglantilar kapanir.
        await tx.passwordResetRequest.updateMany({
          where: { userId: user.id, id: { not: row.id }, status: { in: ['pending', 'duplicate'] } },
          data: { status: 'superseded', resolvedAt: new Date(), tokenExpiresAt: new Date() },
        });
        await tx.systemAuditLog.create({
          data: { userId: user.id, action: 'password_reset.completed', metadata: { requestId: row.id, ip: req.ip } },
        });
      });
      await loginThrottle?.clear?.(user.username);
      res.set('Cache-Control', 'no-store').json({ ok: true });
    }),
  );

  // --- 38: admin -------------------------------------------------------------
  r.get(
    '/admin/password-resets',
    requireAdmin,
    wrap(async (req, res) => {
      await activeAdmin(req);
      const history = req.query.history === '1';
      const rows = await prisma.passwordResetRequest.findMany({
        where: history
          ? { userId: { not: null }, status: { in: ['pending', 'resolved', 'rejected', 'completed', 'superseded'] } }
          : { userId: { not: null }, status: 'pending' },
        orderBy: { createdAt: 'desc' },
        take: history ? 100 : 200,
      });
      const users = new Map(
        (
          await prisma.user.findMany({
            where: { id: { in: [...new Set(rows.map((x) => x.userId))] } },
            select: { id: true, username: true, name: true, authProvider: true, isActive: true, email: true },
          })
        ).map((u) => [u.id, u]),
      );
      const pending = await prisma.passwordResetRequest.count({ where: { userId: { not: null }, status: 'pending' } });
      res.set('Cache-Control', 'no-store').json({ pending, data: rows.map((x) => resetRequestView(x, users)) });
    }),
  );

  r.post(
    '/admin/password-resets/:id/resolve',
    requireAdmin,
    adminLimiter,
    wrap(async (req, res) => {
      const admin = await activeAdmin(req);
      const outcome = req.body?.outcome;
      if (!['resolved', 'rejected'].includes(outcome))
        throw bad('outcome değeri resolved veya rejected olmalıdır.', 400, 'INVALID_FIELD');
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) || null : null;
      const row = await prisma.passwordResetRequest.findUnique({ where: { id: String(req.params.id) } });
      if (!row || !row.userId || row.status !== 'pending') throw bad('Bekleyen istek bulunamadı.', 404, 'NOT_FOUND');
      const user = await prisma.user.findUnique({ where: { id: row.userId } });
      if (!user) throw bad('Kullanıcı bulunamadı.', 404, 'NOT_FOUND');
      // "Cozuldu": gecici parola (PATCH /admin/users/:id) istekten SONRA verilmis olmali.
      if (
        outcome === 'resolved' &&
        !(user.passwordChangedAt && user.passwordChangedAt >= row.createdAt && user.mustChangePassword)
      )
        throw bad(
          'Önce kullanıcıya geçici bir parola verin (Kullanıcılar > Parola sıfırla); sonra isteği çözüldü olarak kapatın.',
          409,
          'RESET_NOT_APPLIED',
        );
      const done = await prisma.passwordResetRequest.updateMany({
        where: { id: row.id, status: 'pending' },
        data: {
          status: outcome,
          resolvedAt: new Date(),
          resolvedBy: admin.id,
          note,
          tokenExpiresAt: row.tokenHash ? new Date() : null,
        },
      });
      if (done.count !== 1) throw bad('İstek başka bir yönetici tarafından kapatıldı.', 409, 'ACCOUNT_CHANGED');
      // Ayni kullanicinin diger bekleyen istekleri de ayni sonuca baglanir.
      await prisma.passwordResetRequest.updateMany({
        where: { userId: row.userId, status: { in: ['pending', 'duplicate'] }, id: { not: row.id } },
        data: { status: 'superseded', resolvedAt: new Date(), resolvedBy: admin.id, tokenExpiresAt: new Date() },
      });
      await systemAudit(`admin.password_reset.${outcome}`, {
        userId: admin.id,
        targetUserId: user.id,
        targetUsername: user.username,
        requestId: row.id,
        ip: req.ip,
      });
      res.json({ ok: true, id: row.id, status: outcome });
    }),
  );

  // --- 39: sistem denetim kaydi ---------------------------------------------
  r.get(
    '/admin/audit-logs/page',
    requireAdmin,
    wrap(async (req, res) => {
      await activeAdmin(req);
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), ADMIN_AUDIT_PAGE_MAX);
      const parts = adminAuditConditions(req.query);
      const pageParts = [...parts];
      if (req.query.cursor) {
        const [at, id] = decodeCursor(req.query.cursor);
        pageParts.push(Prisma.sql`(a."createdAt" < ${utcTs(at)} OR (a."createdAt" = ${utcTs(at)} AND a.id < ${id}))`);
      }
      const rows = await prisma.$queryRaw`SELECT a.id, a."userId", a.action, a.metadata, a."createdAt"
        FROM "SystemAuditLog" a ${whereOf(pageParts)}
        ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${limit + 1}`;
      const more = rows.length > limit;
      if (more) rows.length = limit;
      const total = req.query.cursor
        ? null
        : (await prisma.$queryRaw`SELECT COUNT(*)::int AS n FROM "SystemAuditLog" a ${whereOf(parts)}`)[0].n;
      const names = await actorNames(rows.map((x) => x.userId));
      res.set('Cache-Control', 'no-store').json({
        data: rows.map((x) => auditRowView(x, names)),
        nextCursor: more ? encodeCursor(rows[rows.length - 1]) : null,
        total,
      });
    }),
  );

  r.get(
    '/admin/audit-logs/actions',
    requireAdmin,
    wrap(async (req, res) => {
      await activeAdmin(req);
      const rows = await prisma.$queryRaw`SELECT DISTINCT action FROM "SystemAuditLog" ORDER BY action LIMIT 500`;
      res.set('Cache-Control', 'no-store').json(rows.map((x) => x.action));
    }),
  );

  r.get(
    '/admin/audit-logs/export',
    requireAdmin,
    wrap(async (req, res) => {
      const admin = await activeAdmin(req);
      const format = req.query.format === undefined ? 'csv' : String(req.query.format);
      if (!['csv', 'xlsx'].includes(format)) throw bad('format değeri csv veya xlsx olmalıdır.', 400, 'INVALID_FIELD');
      const parts = adminAuditConditions(req.query);
      const filters = {};
      for (const k of ['action', 'userId', 'q', 'from', 'to'])
        if (typeof req.query[k] === 'string' && req.query[k] !== '') filters[k] = req.query[k].slice(0, 200);
      // Fail-closed: disa aktarim kaydi yazilamazsa akis baslamaz.
      await prisma.systemAuditLog.create({
        data: { userId: admin.id, action: 'admin.audit.export', metadata: { format, filters, ip: req.ip } },
      });
      const stamp = localStamp();
      res.status(200);
      res.set('Cache-Control', 'no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set(
        'Content-Type',
        format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.set('Content-Disposition', `attachment; filename="system-audit-${stamp}.${format}"`);
      const pages = async function* () {
        let cursor = null;
        for (;;) {
          const pp = [...parts];
          if (cursor)
            pp.push(
              Prisma.sql`(a."createdAt" < ${utcTs(cursor[0])} OR (a."createdAt" = ${utcTs(cursor[0])} AND a.id < ${cursor[1]}))`,
            );
          const rows = await prisma.$queryRaw`SELECT a.id, a."userId", a.action, a.metadata, a."createdAt"
            FROM "SystemAuditLog" a ${whereOf(pp)} ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${ADMIN_AUDIT_EXPORT_BATCH}`;
          if (!rows.length) return;
          const names = await actorNames(rows.map((x) => x.userId));
          yield rows.map((x) => auditRowView(x, names));
          if (rows.length < ADMIN_AUDIT_EXPORT_BATCH) return;
          const last = rows[rows.length - 1];
          cursor = [new Date(last.createdAt), last.id];
        }
      };
      try {
        if (format === 'csv') {
          const write = (chunk) =>
            new Promise((resolve) => {
              if (res.write(chunk)) resolve();
              else res.once('drain', resolve);
            });
          await write(`\uFEFF${EXPORT_COLUMNS.join(',')}\r\n`);
          for await (const batch of pages())
            await write(batch.map((v) => `${EXPORT_COLUMNS.map((c) => csvCell(v[c])).join(',')}\r\n`).join(''));
          res.end();
        } else {
          const x = new XlsxStreamWriter(res, ['Sistem denetimi']);
          await x.start();
          await x.addSheet(
            'Sistem denetimi',
            { widths: [22, 30, 38, 24, 20, 20, 16, 60, 38], freezeHeader: true },
            async (s) => {
              await s.addRow(
                [
                  'Tarih',
                  'Eylem',
                  'Kullanıcı kimliği',
                  'Kullanıcı',
                  'Kullanıcı adı',
                  'Hedef kullanıcı',
                  'IP',
                  'Ayrıntı',
                  'Kayıt',
                ],
                XLSX_STYLE.HEADER_BLUE,
              );
              for await (const batch of pages())
                for (const v of batch)
                  await s.addRow([
                    localMinute(v.createdAt),
                    v.action,
                    v.userId || '',
                    v.actorName || '',
                    v.actorUsername || '',
                    v.targetUsername || '',
                    v.ip || '',
                    JSON.stringify(v.metadata || {}),
                    v.id,
                  ]);
            },
          );
          await x.finish();
        }
      } catch (e) {
        logger.error('admin.audit_export_failed', { requestId: req.id, err: e });
        res.destroy(e);
      }
    }),
  );

  // --- 40: sistem durumu ------------------------------------------------------
  r.get(
    '/admin/system-status',
    requireAdmin,
    wrap(async (req, res) => {
      await activeAdmin(req);
      res.set('Cache-Control', 'no-store').json(await systemStatus({ probe: req.query.probe === '1', ldapSettings }));
    }),
  );

  // --- 41: yedekleme ----------------------------------------------------------
  r.get(
    '/admin/backup',
    requireAdmin,
    wrap(async (req, res) => {
      await activeAdmin(req);
      res.set('Cache-Control', 'no-store').json(await backupView());
    }),
  );
  r.post(
    '/admin/backup/run',
    requireAdmin,
    adminLimiter,
    wrap(async (req, res) => {
      const admin = await activeAdmin(req);
      // Govde BILEREK okunmaz: yol / dosya adi istemciden alinmaz.
      const started = await startBackup(admin.id);
      res.status(202).set('Cache-Control', 'no-store').json(started);
    }),
  );

  r.put(
    '/admin/backup/external',
    requireAdmin,
    adminLimiter,
    wrap(async (req, res) => {
      const admin = await activeAdmin(req);
      const external = req.body?.external;
      if (typeof external !== 'boolean') throw bad('external alanı true ya da false olmalıdır.', 400, 'INVALID_FIELD');
      await setExternalBackup(external, { userId: admin.id, ip: req.ip });
      res.set('Cache-Control', 'no-store').json(await backupView());
    }),
  );

  // --- 42: admin arsiv ---------------------------------------------------------
  for (const [suffix, archive] of [
    ['archive', true],
    ['unarchive', false],
  ]) {
    r.post(
      `/admin/projects/:projectId/${suffix}`,
      requireAdmin,
      wrap(async (req, res) => {
        const admin = await activeAdmin(req);
        const reason = archive ? requireReason(req, { label: 'Arşiv gerekçesi' }) : optReason(req);
        const p = await setArchived(String(req.params.projectId), { archive, actor: admin.id, reason, by: 'admin' });
        await systemAudit(archive ? 'admin.project.archive' : 'admin.project.unarchive', {
          userId: admin.id,
          projectId: p.id,
          projectName: p.name,
          ...(reason ? { reason } : {}),
          ip: req.ip,
        });
        res.json(archiveView(p));
      }),
    );
  }
  return r;
}

function optReason(req) {
  const raw = req.body?.reason;
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 500) : null;
}

/** /api/projects/:pid altina baglanir (guard'lar once calisir). */
export function projectPlusRouter() {
  const r = express.Router({ mergeParams: true });
  // Proje Yurutucusu ya da (uye olmadigi projede) Yonetici gozetim rolu (projectAccessGuard 'yonetici').
  const leadOnly = (req) => {
    if (!isProjectLead(req) && req.projectAccess?.roleKey !== OVERSIGHT_ROLE)
      throw bad('Bu işlemi yalnızca Proje Yürütücüsü yapabilir.', 403, 'PROJECT_LEAD_REQUIRED');
  };
  // Kopya agir bir istir: kullanici basina saatte en fazla CLONE_USER_MAX deneme (yanlis istekler dahil).
  const cloneLimiter = rateLimit({
    store: new PgRateLimitStore(prisma, { prefix: 'project-clone' }),
    windowMs: 60 * 60 * 1000,
    limit: CLONE_USER_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `u:${req.auth?.userId ?? ''}`,
    skip: (req) => isTestLoopback(req) && process.env.CLONE_RATE_LIMIT_IN_TEST !== '1',
    message: { error: 'Çok fazla kopyalama isteği. Bir saat sonra yeniden deneyin.', code: 'RATE_LIMITED' },
  });
  r.post(
    '/archive',
    wrap(async (req, res) => {
      leadOnly(req);
      const reason = requireReason(req, { label: 'Arşiv gerekçesi' });
      res.json(archiveView(await setArchived(req.params.pid, { archive: true, actor: actorOf(req), reason })));
    }),
  );
  r.post(
    '/unarchive',
    wrap(async (req, res) => {
      leadOnly(req);
      res.json(
        archiveView(await setArchived(req.params.pid, { archive: false, actor: actorOf(req), reason: optReason(req) })),
      );
    }),
  );
  r.post(
    '/clone',
    cloneLimiter,
    wrap(async (req, res) => {
      const b = req.body || {};
      const result = await cloneProject(req, { name: b.name, codePrefix: b.codePrefix, description: b.description });
      res.status(201).json({
        project: { ...publicProject(result.project), myRoleKey: PROJECT_LEAD_ROLE },
        copied: result.copied,
        skipped: result.skipped,
      });
    }),
  );
  return r;
}
