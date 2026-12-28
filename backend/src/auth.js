// ============================================================================
//  auth.js — Kimlik dogrulama yardimcilari.
//    - Parola hash/dogrulama (bcrypt). Eski duz-metin kayitlarla geriye
//      donuk uyumluluk: ilk basarili girisde otomatik hash'e migrate edilir
//      (cagiran taraf `migrated:true` gorunce yeni hash'i kaydetmelidir).
//    - JWT access token imzalama/dogrulama (15dk) + opak refresh token
//      uretimi/hash'leme (Issue #86). Refresh token ASLA ham saklanmaz;
//      yalnizca SHA-256 ozeti RefreshToken tablosuna yazilir.
//    - Passport.js stratejileri (Issue #86): local (kullanici adi/sifre) ve
//      jwt (Bearer). local stratejisi SADECE dogrulama yapar; basarisiz
//      deneme sayaci / hesap kilidi / audit, giris route'unda islenir.
//    - Express middleware'leri: requireAuth (her istekte token zorunlu,
//      birkac genel yol haric), requirePM (yalnizca Proje Yoneticisi),
//      projectAccessGuard (app.param('pid', ...) — kullanici yalnizca
//      kendi atandigi projeye erisebilir; PM her projeye erisebilir).
//    Issue #97: personnel/passcode kimlik turu KALDIRILDI — tek kimlik User.
// ============================================================================
import { logger } from './logger.js';
import { MAX_DATA_LEVEL } from './access.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import passport from 'passport';
import { Prisma } from '@prisma/client';
import { Strategy as LocalStrategy } from 'passport-local';
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt';
import { createHmac, timingSafeEqual, createHash, randomBytes } from 'node:crypto';
import { ldapConfig, ldapDirectory } from './ldap.js';
import { syncDirectoryUser } from './directoryUsers.js';
import { grantedRoleKeys, ROLE_ROWS } from './userRoles.js';

// Gizli anahtarlar yalnizca ortam degiskenlerinden gelir; fallback YOK.
// Tanimsizsa process acilista durur (fail-fast, guvenli varsayilan).
// Asama 0: belgelerdeki yer tutucular ve 32 karakterden kisa anahtarlar da
// reddedilir. Yalnizca NODE_ENV==='test' iken kisa (CI/test) sirlara izin var.
const JWT_SECRET_PLACEHOLDERS = new Set([
  'degistir-beni-uzun-rastgele-anahtar',
  'changeme',
  'change-me',
  'secret',
  'jwt-secret',
  'your-secret',
  'your-jwt-secret',
]);
const JWT_SECRET_MIN_LENGTH = 32;

export function assertSecret(secret, name, env = process.env.NODE_ENV) {
  if (typeof secret !== 'string' || secret === '') {
    throw new Error(`${name} is required`);
  }
  if (env === 'test') return;
  if (JWT_SECRET_PLACEHOLDERS.has(secret.trim().toLowerCase())) {
    throw new Error(`${name} is a documented placeholder; generate one with: openssl rand -base64 48`);
  }
  if (secret.length < JWT_SECRET_MIN_LENGTH) {
    throw new Error(`${name} must be at least ${JWT_SECRET_MIN_LENGTH} characters`);
  }
}
export function assertJwtSecret(secret, env = process.env.NODE_ENV) {
  assertSecret(secret, 'JWT_SECRET', env);
}
// Issue #85: refresh-token altyapisi (#86) icin ikinci anahtar. Tanimsiz ve belgelerdeki yer
// tutucu deger (NODE_ENV=test disinda) reddedilir. Tur 2 (R1, yukseltme guvenligi): 2.6.0 kisa
// (yer tutucu olmayan) degerle calisabiliyordu; 32 karakterden kisa deger acilisi DURDURMAZ,
// yalniz uyari yazilir (yeni anahtar uretilmesi onerilir). Donus: 'short' | 'ok'.
export function assertRefreshTokenSecret(secret, env = process.env.NODE_ENV, warn = console.warn) {
  if (typeof secret !== 'string' || secret === '') throw new Error('REFRESH_TOKEN_SECRET is required');
  if (env === 'test') return 'ok';
  if (JWT_SECRET_PLACEHOLDERS.has(secret.trim().toLowerCase())) {
    throw new Error('REFRESH_TOKEN_SECRET is a documented placeholder; generate one with: openssl rand -base64 48');
  }
  if (secret.length < JWT_SECRET_MIN_LENGTH) {
    warn(
      `WARNING: REFRESH_TOKEN_SECRET is shorter than ${JWT_SECRET_MIN_LENGTH} characters. ` +
        'Generate a stronger one with: openssl rand -base64 48 (changing it signs out every refresh session).',
    );
    return 'short';
  }
  return 'ok';
}
assertJwtSecret(process.env.JWT_SECRET);
assertRefreshTokenSecret(process.env.REFRESH_TOKEN_SECRET);
const JWT_SECRET = process.env.JWT_SECRET;

// Issue #86: erisim (access) belirteci 15 dk; refresh belirteci 7 gun.
// MAX_LOGIN_ATTEMPTS / LOCK_DURATION_MS: (hesap + kaynak) cifti kilidi ve
// oturum sahibinin elektronik imza kilidi (signature.js) icin ortak esik.
const ACCESS_TOKEN_TTL = '15m';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ============================================================================
//  GIRIS KISITLAMA KURALLARI (AUTH-03 / AUTH-04 / AUTH-05) — tek dogruluk kaynagi
// ----------------------------------------------------------------------------
//  1) (hesap + kaynak IP) cifti: 15 dk icinde 5 basarisiz deneme -> YALNIZ o
//     cift 15 dk kilitlenir (423 account_locked + Retry-After). Uzaktaki bir
//     saldirgan, mesru kullaniciyi KENDI adresinden kilitleyemez; kilit hesaba
//     (User.lockedUntil) YAZILMAZ.
//  2) Hesap geneli tavan (tum kaynaklar): son basarisiz denemeden itibaren 15 dk
//     icinde biriken ardisik hata >= 10 olunca hesap SERT KILITLENMEZ; o hesap
//     adina gelen HER deneme (dogru parola dahil) sunucuda bekletilir:
//     250 ms * 2^(hata-10), en fazla 8 sn. Basarili giris sayaci sifirlar.
//  3) Kaynak basina (IP) hiz siniri: 15 dk'da 50 BASARISIZ giris (basarili
//     girisler sayilmaz -> ayni NAT arkasindaki ofis engellenmez) -> 429.
//     Anahtar YALNIZ req.ip'dir; req.ip de yalniz yapilandirilmis `trust proxy`
//     (TRUST_PROXY ortam degiskeni, varsayilan 1 = nginx) ile cozulur. Hicbir
//     limiter X-Forwarded-For basligini dogrudan okumaz. Limiter'lar uclar
//     arasinda PAYLASILMAZ (login / register / admin hassas islemler / parola
//     degistirme ayri sayaclar; kimligi dogrulanmis uclar kullanici kimligiyle).
//  4) Tekduze yanitlar: bilinmeyen kullanici, yanlis parola, pasif hesap ve
//     yanlis parola birlikte -> ayni 401 govdesi; kilit sayaclari kullanici adi
//     METNI uzerinden tutuldugu icin var olmayan kullanici adlari da ayni sekilde
//     kilitlenir/yavaslar (423/gecikme varligi ele vermez). Pasif hesap 403'u
//     yalniz DOGRU parolayla doner. Bilinmeyen kullanicida da bcrypt calisir.
//  5) Audit (SystemAuditLog): login.failed, login.locked (cift kilidi kuruldu,
//     scope='account_source'), login.slowdown (hesap tavani asildi),
//     login.rejected_locked (kilitliyken deneme). Kullanici adi 128 karakterle
//     kesilir; parola ASLA yazilmaz.
//  6) Admin kilit acma (POST /api/admin/users/:id/unlock) hem DB kilidini
//     (imza kilidi) hem bu kisitlama sayaclarini (tum kaynaklar) temizler.
//  Asama 5: sunucu sayaclari PostgreSQL'de (LoginThrottle tablosu,
//  createDbLoginThrottle + PgRateLimitStore) tutulur: yeniden baslatmada
//  kaybolmaz, birden cok backend ornegi arasinda paylasilir. createLoginThrottle
//  (bellek-ici) ayni kurallarin referans/birim test uygulamasidir. Elektronik imza hatalari (signature.js)
//  yalniz oturum sahibi tarafindan uretilebildigi icin User.lockedUntil'i
//  kullanmaya devam eder ve girisi de kilitler.
// ============================================================================
export const LOGIN_PAIR_MAX_FAILURES = MAX_LOGIN_ATTEMPTS;
export const LOGIN_PAIR_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_PAIR_LOCK_MS = LOCK_DURATION_MS;
export const ACCOUNT_SLOWDOWN_AFTER = 10;
export const ACCOUNT_WINDOW_MS = 15 * 60 * 1000;
export const ACCOUNT_BASE_DELAY_MS = 250;
export const ACCOUNT_MAX_DELAY_MS = 8000;
export const LOGIN_IP_MAX_FAILURES = 50;
export const LOGIN_IP_WINDOW_MS = 15 * 60 * 1000;

/** Kullanıcı adının karşılaştırma biçimi. Harf büyüklüğü ve İ, I, ı, i ayrımı yapılmaz. */
export function foldUsername(username) {
  return String(username ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/ı/g, 'i');
}

/**
 * Yazılan ada uyan hesap. Birebir eşleşen önce gelir. Yoksa harf ayrımı yapılmadan TEK eşleşen alınır,
 * iki eşleşme varsa hesap seçilmez. Sorgu sayısı hesap olsa da olmasa da aynıdır (süreden anlaşılmasın).
 * `named(ad)`: aynı adayların içinden tam yazımı verilen hesap.
 */
export async function findAccountByUsername(db, username) {
  const name = String(username ?? '')
    .split('\u0000')
    .join('')
    .trim();
  const rows = await db.$queryRaw`
    SELECT id, username, "authProvider" FROM "User"
     WHERE username = ${name}
        OR translate(lower(translate(username, 'İI', 'ii')), ${'ı\u0307'}, 'i') = ${foldUsername(name)}`;
  const hit = rows.find((r) => r.username === name) ?? (rows.length === 1 ? rows[0] : null);
  const load = (row) => db.user.findFirst({ where: { id: row?.id ?? '' } });
  return { hit, load, named: (exact) => rows.find((r) => r.username === exact) ?? null };
}

/** Kisitlama anahtari: buyuk/kucuk harf ve bosluk duyarsiz, uzunlugu sinirli. */
export function throttleKey(username) {
  return foldUsername(username).slice(0, 256);
}

export function createLoginThrottle({ now = Date.now, maxEntries = 50000 } = {}) {
  const pairs = new Map(); // `${user}\0${ip}` -> { count, first, lockedUntil }
  const accounts = new Map(); // user -> { count, last }
  const pairKey = (u, ip) => `${throttleKey(u)}\u0000${String(ip || '')}`;

  function prune(map, expired) {
    if (map.size <= maxEntries) return;
    const t = now();
    for (const [k, v] of map) if (expired(v, t)) map.delete(k);
    // Hala doluysa en eski kayitlar atilir (bellek tukenmesine karsi).
    while (map.size > maxEntries) map.delete(map.keys().next().value);
  }
  const pairExpired = (v, t) => (!v.lockedUntil || v.lockedUntil <= t) && v.first + LOGIN_PAIR_WINDOW_MS <= t;
  const accountExpired = (v, t) => v.last + ACCOUNT_WINDOW_MS <= t;

  function accountFailures(username) {
    const a = accounts.get(throttleKey(username));
    if (!a) return 0;
    if (accountExpired(a, now())) {
      accounts.delete(throttleKey(username));
      return 0;
    }
    return a.count;
  }

  function delayFor(failures) {
    if (failures < ACCOUNT_SLOWDOWN_AFTER) return 0;
    return Math.min(ACCOUNT_BASE_DELAY_MS * 2 ** (failures - ACCOUNT_SLOWDOWN_AFTER), ACCOUNT_MAX_DELAY_MS);
  }

  return {
    /** Denemeden ONCE: cift kilidi var mi + hesap tavani gecikmesi. */
    check(username, ip) {
      const p = pairs.get(pairKey(username, ip));
      const t = now();
      if (p && p.lockedUntil && p.lockedUntil > t) {
        return { locked: true, retryAfterMs: p.lockedUntil - t, delayMs: 0 };
      }
      return { locked: false, retryAfterMs: 0, delayMs: delayFor(accountFailures(username)) };
    },
    /** Basarisiz denemeden SONRA. */
    recordFailure(username, ip) {
      const t = now();
      const pk = pairKey(username, ip);
      let p = pairs.get(pk);
      if (!p || pairExpired(p, t) || (p.lockedUntil && p.lockedUntil <= t)) {
        p = { count: 0, first: t, lockedUntil: 0 };
      }
      p.count += 1;
      let pairLocked = false;
      if (p.count >= LOGIN_PAIR_MAX_FAILURES) {
        p.lockedUntil = t + LOGIN_PAIR_LOCK_MS;
        pairLocked = true;
      }
      pairs.delete(pk);
      pairs.set(pk, p);
      prune(pairs, pairExpired);

      const ak = throttleKey(username);
      const count = accountFailures(username) + 1;
      accounts.delete(ak);
      accounts.set(ak, { count, last: t });
      prune(accounts, accountExpired);
      return {
        pairLocked,
        retryAfterMs: pairLocked ? LOGIN_PAIR_LOCK_MS : 0,
        accountFailures: count,
        slowdownStarted: count === ACCOUNT_SLOWDOWN_AFTER,
      };
    },
    /** Basarili giris: bu cift ve hesap sayaci sifirlanir. */
    recordSuccess(username, ip) {
      pairs.delete(pairKey(username, ip));
      accounts.delete(throttleKey(username));
    },
    /** Admin kilit acma: hesabin TUM kaynaklardaki sayaclari temizlenir. */
    clear(username) {
      const k = throttleKey(username);
      const prefix = `${k}\u0000`;
      for (const key of [...pairs.keys()]) if (key.startsWith(prefix)) pairs.delete(key);
      accounts.delete(k);
    },
    /** Admin gorunumu icin (yalniz okuma). */
    accountFailures,
    _reset() {
      pairs.clear();
      accounts.clear();
    },
  };
}

// ============================================================================
//  Asama 5: KALICI ve PAYLASILAN kisitlama deposu (PostgreSQL, LoginThrottle).
//  createLoginThrottle ile AYNI kurallar ve AYNI arayuz (metotlar Promise doner;
//  cagiran taraf her zaman `await` eder, bellek-ici surum de bu yuzden calisir).
//  Her guncelleme tek bir atomik `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`
//  ile yapilir: esz. istekler ve birden cok backend ornegi ayni sayaci gorur;
//  yeniden baslatma sayaclari sifirlamaz. Zamanlar epoch-ms (BigInt) tutulur.
//  Suresi dolan satirlar `sweep()` ile (yazmalarin arasinda periyodik) silinir.
// ============================================================================
const dbKey = (v) =>
  String(v ?? '')
    .split('\u0000')
    .join('\uFFFD');
const big = (n) => BigInt(Math.trunc(n));

export function createDbLoginThrottle(prisma, { now = Date.now, sweepEvery = 200 } = {}) {
  let writes = 0;
  const maybeSweep = async () => {
    writes += 1;
    if (writes % sweepEvery === 0) await sweep().catch(() => {});
  };

  async function sweep() {
    const r = await prisma.$executeRaw`DELETE FROM "LoginThrottle" WHERE "expiresAtMs" <= ${big(now())}`;
    return r;
  }

  async function accountFailures(username) {
    const t = now();
    const rows = await prisma.$queryRaw`
      SELECT "count", "lastAtMs" FROM "LoginThrottle"
      WHERE "scope" = 'account' AND "subject" = ${dbKey(throttleKey(username))} AND "source" = ''`;
    const a = rows[0];
    if (!a || Number(a.lastAtMs) + ACCOUNT_WINDOW_MS <= t) return 0;
    return Number(a.count);
  }

  /** Admin listesi icin: kullanici adi -> hesap geneli hata sayisi (tek sorgu). */
  async function accountFailuresMany(usernames) {
    const keys = [...new Set(usernames.map((u) => dbKey(throttleKey(u))))];
    const out = new Map();
    if (!keys.length) return out;
    const cutoff = big(now() - ACCOUNT_WINDOW_MS);
    const rows = await prisma.$queryRaw`
      SELECT "subject", "count" FROM "LoginThrottle"
      WHERE "scope" = 'account' AND "source" = '' AND "subject" = ANY(${keys}) AND "lastAtMs" > ${cutoff}`;
    for (const r of rows) out.set(r.subject, Number(r.count));
    return new Map(usernames.map((u) => [u, out.get(dbKey(throttleKey(u))) || 0]));
  }

  function delayFor(failures) {
    if (failures < ACCOUNT_SLOWDOWN_AFTER) return 0;
    return Math.min(ACCOUNT_BASE_DELAY_MS * 2 ** (failures - ACCOUNT_SLOWDOWN_AFTER), ACCOUNT_MAX_DELAY_MS);
  }

  return {
    async check(username, ip) {
      const t = now();
      const subject = dbKey(throttleKey(username));
      const rows = await prisma.$queryRaw`
        SELECT "scope", "count", "lastAtMs", "lockedUntilMs" FROM "LoginThrottle"
        WHERE "subject" = ${subject}
          AND (("scope" = 'pair' AND "source" = ${dbKey(ip)}) OR ("scope" = 'account' AND "source" = ''))`;
      const pair = rows.find((r) => r.scope === 'pair');
      if (pair?.lockedUntilMs != null && Number(pair.lockedUntilMs) > t) {
        return { locked: true, retryAfterMs: Number(pair.lockedUntilMs) - t, delayMs: 0 };
      }
      const acc = rows.find((r) => r.scope === 'account');
      const failures = acc && Number(acc.lastAtMs) + ACCOUNT_WINDOW_MS > t ? Number(acc.count) : 0;
      return { locked: false, retryAfterMs: 0, delayMs: delayFor(failures) };
    },

    async recordFailure(username, ip) {
      const t = now();
      const subject = dbKey(throttleKey(username));
      const source = dbKey(ip);
      const T = big(t);
      const windowCutoff = big(t - LOGIN_PAIR_WINDOW_MS);
      const lockUntil = big(t + LOGIN_PAIR_LOCK_MS);
      const pairExpires = big(t + Math.max(LOGIN_PAIR_WINDOW_MS, LOGIN_PAIR_LOCK_MS));
      // Sifirlama kosulu (bellek-ici surumle ayni): kilit suresi dolmus YA DA
      // kilit yokken pencere gecmis. Aksi halde sayac artar; esige ulasinca kilit.
      const reset = Prisma.sql`(("LoginThrottle"."lockedUntilMs" IS NOT NULL AND "LoginThrottle"."lockedUntilMs" <= ${T})
        OR ("LoginThrottle"."lockedUntilMs" IS NULL AND "LoginThrottle"."firstAtMs" <= ${windowCutoff}))`;
      const nextCount = Prisma.sql`(CASE WHEN ${reset} THEN 1 ELSE "LoginThrottle"."count" + 1 END)`;
      const [pair] = await prisma.$queryRaw`
        INSERT INTO "LoginThrottle" ("scope","subject","source","count","firstAtMs","lastAtMs","lockedUntilMs","expiresAtMs")
        VALUES ('pair', ${subject}, ${source}, 1, ${T}, ${T},
                CASE WHEN 1 >= ${LOGIN_PAIR_MAX_FAILURES} THEN ${lockUntil} ELSE NULL END, ${pairExpires})
        ON CONFLICT ("scope","subject","source") DO UPDATE SET
          "count" = ${nextCount},
          "firstAtMs" = CASE WHEN ${reset} THEN ${T} ELSE "LoginThrottle"."firstAtMs" END,
          "lastAtMs" = ${T},
          "lockedUntilMs" = CASE WHEN ${nextCount} >= ${LOGIN_PAIR_MAX_FAILURES} THEN ${lockUntil}
                                 WHEN ${reset} THEN NULL ELSE "LoginThrottle"."lockedUntilMs" END,
          "expiresAtMs" = ${pairExpires}
        RETURNING "count", "lockedUntilMs"`;
      const accCutoff = big(t - ACCOUNT_WINDOW_MS);
      const [acc] = await prisma.$queryRaw`
        INSERT INTO "LoginThrottle" ("scope","subject","source","count","firstAtMs","lastAtMs","lockedUntilMs","expiresAtMs")
        VALUES ('account', ${subject}, '', 1, ${T}, ${T}, NULL, ${big(t + ACCOUNT_WINDOW_MS)})
        ON CONFLICT ("scope","subject","source") DO UPDATE SET
          "count" = CASE WHEN "LoginThrottle"."lastAtMs" <= ${accCutoff} THEN 1 ELSE "LoginThrottle"."count" + 1 END,
          "firstAtMs" = CASE WHEN "LoginThrottle"."lastAtMs" <= ${accCutoff} THEN ${T} ELSE "LoginThrottle"."firstAtMs" END,
          "lastAtMs" = ${T},
          "expiresAtMs" = ${big(t + ACCOUNT_WINDOW_MS)}
        RETURNING "count"`;
      await maybeSweep();
      const pairCount = Number(pair.count);
      const pairLocked = pairCount >= LOGIN_PAIR_MAX_FAILURES;
      const count = Number(acc.count);
      return {
        pairLocked,
        retryAfterMs: pairLocked ? LOGIN_PAIR_LOCK_MS : 0,
        accountFailures: count,
        slowdownStarted: count === ACCOUNT_SLOWDOWN_AFTER,
      };
    },

    async recordSuccess(username, ip) {
      const subject = dbKey(throttleKey(username));
      await prisma.$executeRaw`
        DELETE FROM "LoginThrottle"
        WHERE "subject" = ${subject}
          AND (("scope" = 'pair' AND "source" = ${dbKey(ip)}) OR ("scope" = 'account' AND "source" = ''))`;
    },

    async clear(username) {
      const subject = dbKey(throttleKey(username));
      await prisma.$executeRaw`
        DELETE FROM "LoginThrottle" WHERE "subject" = ${subject} AND "scope" IN ('pair', 'account')`;
    },

    accountFailures,
    accountFailuresMany,
    sweep,
    async _reset() {
      await prisma.$executeRaw`DELETE FROM "LoginThrottle" WHERE "scope" IN ('pair', 'account')`;
    },
  };
}

/**
 * express-rate-limit icin PostgreSQL deposu (sabit pencere). Kaynak (IP) ve
 * kullanici basina limiter sayaclari da yeniden baslatmada kaybolmaz ve
 * ornekler arasinda paylasilir. Her limiter KENDI prefix'iyle ayri bir
 * ornek kullanmalidir (express-rate-limit ayni deponun paylasimini reddeder).
 */
export class PgRateLimitStore {
  constructor(prisma, { prefix, now = Date.now } = {}) {
    if (!prefix) throw new Error('PgRateLimitStore: prefix zorunlu');
    this.prisma = prisma;
    this.prefix = prefix;
    this.scope = `rl:${prefix}`;
    this.now = now;
    this.localKeys = false;
    this.windowMs = 60 * 1000;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async get(key) {
    const t = this.now();
    const rows = await this.prisma.$queryRaw`
      SELECT "count", "expiresAtMs" FROM "LoginThrottle"
      WHERE "scope" = ${this.scope} AND "subject" = ${dbKey(key)} AND "source" = ''`;
    const r = rows[0];
    if (!r || Number(r.expiresAtMs) <= t) return undefined;
    return { totalHits: Number(r.count), resetTime: new Date(Number(r.expiresAtMs)) };
  }

  async increment(key) {
    const t = this.now();
    const T = big(t);
    const exp = big(t + this.windowMs);
    const [r] = await this.prisma.$queryRaw`
      INSERT INTO "LoginThrottle" ("scope","subject","source","count","firstAtMs","lastAtMs","lockedUntilMs","expiresAtMs")
      VALUES (${this.scope}, ${dbKey(key)}, '', 1, ${T}, ${T}, NULL, ${exp})
      ON CONFLICT ("scope","subject","source") DO UPDATE SET
        "count" = CASE WHEN "LoginThrottle"."expiresAtMs" <= ${T} THEN 1 ELSE "LoginThrottle"."count" + 1 END,
        "firstAtMs" = CASE WHEN "LoginThrottle"."expiresAtMs" <= ${T} THEN ${T} ELSE "LoginThrottle"."firstAtMs" END,
        "expiresAtMs" = CASE WHEN "LoginThrottle"."expiresAtMs" <= ${T} THEN ${exp} ELSE "LoginThrottle"."expiresAtMs" END,
        "lastAtMs" = ${T}
      RETURNING "count", "expiresAtMs"`;
    return { totalHits: Number(r.count), resetTime: new Date(Number(r.expiresAtMs)) };
  }

  async decrement(key) {
    await this.prisma.$executeRaw`
      UPDATE "LoginThrottle" SET "count" = GREATEST("count" - 1, 0)
      WHERE "scope" = ${this.scope} AND "subject" = ${dbKey(key)} AND "source" = ''`;
  }

  async resetKey(key) {
    await this.prisma.$executeRaw`
      DELETE FROM "LoginThrottle" WHERE "scope" = ${this.scope} AND "subject" = ${dbKey(key)} AND "source" = ''`;
  }

  async resetAll() {
    await this.prisma.$executeRaw`DELETE FROM "LoginThrottle" WHERE "scope" = ${this.scope}`;
  }
}

/**
 * `trust proxy` ayari (AUTH-05). Varsayilan 1: compose kurulumunda backend
 * yalniz nginx arkasindadir. 'true' (her proxy'ye guven) X-Forwarded-For
 * taklidine izin verdigi icin reddedilir.
 */
export function parseTrustProxy(raw = process.env.TRUST_PROXY) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 1;
  const v = String(raw).trim();
  if (/^(false|off|no|0)$/i.test(v)) return false;
  if (/^\d+$/.test(v)) return Number(v);
  if (/^(true|on|yes)$/i.test(v)) {
    throw new Error(
      'TRUST_PROXY=true her istemcinin X-Forwarded-For taklidine izin verir; hop sayisi veya CIDR verin.',
    );
  }
  return v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// --- AUTH-10: varsayilan kimlik bilgileri ------------------------------------
//  Seed/bootstrap ile olusan varsayilan yonetici parolasi hala gecerliyse hesap
//  zorunlu parola degisimine isaretlenir. Her acilista calisir (idempotent):
//  yalniz yerel, aktif ve henuz isaretlenmemis bootstrap hesaplari denetlenir.
export async function flagDefaultCredentialAccounts(prisma, env = process.env) {
  const usernames = [...new Set(['admin', env.ADMIN_USERNAME].filter(Boolean))];
  const candidates = [...new Set(['admin', env.ADMIN_DEFAULT_PASSWORD].filter(Boolean))];
  const users = await prisma.user.findMany({
    where: { username: { in: usernames }, authProvider: 'local', mustChangePassword: false },
    select: { id: true, username: true, passwordHash: true },
  });
  const flagged = [];
  for (const u of users) {
    let hit = false;
    for (const c of candidates) {
      if ((await verifyPassword(c, u.passwordHash)).ok) {
        hit = true;
        break;
      }
    }
    if (!hit) continue;
    await prisma.user.update({ where: { id: u.id }, data: { mustChangePassword: true } });
    await prisma.systemAuditLog.create({
      data: { userId: u.id, action: 'auth.default_credentials_flagged', metadata: { username: u.username } },
    });
    flagged.push(u.username);
  }
  return flagged;
}

// bcrypt maliyet faktoru (salt rounds). Varsayilan 12; ortamdan override.
// Not: Issue #85 — istenen `bcrypt` yerine `bcryptjs` kullanilir (dogal
// derleme gerektirmez, ayni $2 hashlerini uretir; node:24-slim build
// araclari icermez). SECURITY: SALT_ROUNDS'ı uretimde dusurmeyin.
// OPS-06 (Asama 5): 10-15 disi / sayi olmayan deger acilista reddedilir (eskiden
// 1..3 sessizce 4'e, 31+ ise girisleri kilitleyen maliyete donusuyordu).
// Test ortaminda (NODE_ENV=test) hiz icin 4'e kadar izin verilir.
export function parseSaltRounds(raw = process.env.BCRYPT_SALT_ROUNDS, env = process.env.NODE_ENV) {
  if (raw === undefined || raw === '') return 12;
  const n = Number(raw);
  const min = env === 'test' ? 4 : 10;
  if (!/^\d+$/.test(String(raw).trim()) || n < min || n > 15) {
    throw new Error(`BCRYPT_SALT_ROUNDS ${min}-15 arasinda tam sayi olmali`);
  }
  return n;
}
const SALT_ROUNDS = parseSaltRounds();

export async function hashPassword(plain) {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

// AUTH-04: bilinmeyen kullanici adinda da ayni maliyetli bcrypt karsilastirmasi
// calissin (zamanlama farkiyla kullanici adi sayimi onlenir). Ayni maliyet
// faktoruyle uretilmis sabit, sahte hash.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password-for-timing-equalisation', SALT_ROUNDS);

// --- Ortak parola politikasi (Asama 0) --------------------------------------
//  Kullaniciya parola BELIRLEYEN her uc (admin user create/patch, register)
//  bu tek dogrulayiciyi kullanir. bcrypt 72 bayttan sonrasini sessizce yok
//  saydigi icin ust sinir BAYT cinsindendir.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

export function validatePassword(password, username) {
  const fail = (msg, code = 'PASSWORD_POLICY', extra) => {
    throw Object.assign(new Error(msg), { status: 400, code, ...(extra ? { extra } : {}) });
  };
  if (typeof password !== 'string') fail('Parola metin olmalıdır.', 'INVALID_FIELD');
  if ([...password].length < PASSWORD_MIN_LENGTH) fail(`Parola en az ${PASSWORD_MIN_LENGTH} karakter olmalıdır.`);
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) fail('Parola çok uzun. Daha kısa bir parola yazın.');
  if (typeof username === 'string' && foldUsername(username) === foldUsername(password)) {
    fail('Parola kullanıcı adıyla aynı olamaz.', 'PASSWORD_POLICY', { rule: 'notSimple' });
  }
  if (!/\S/u.test(password)) fail('Parola yalnızca boşluktan oluşamaz.', 'PASSWORD_POLICY', { rule: 'notSimple' });
  // Katlanmış ad karşılaştırmasıyla aynı kural: büyük harf ve geniş yazım farkı parolayı güçlendirmez.
  if (new Set(foldUsername(password)).size <= 1) {
    fail('Parola tek bir karakterin tekrarı olamaz.', 'PASSWORD_POLICY', { rule: 'notSimple' });
  }
  return password;
}

// Sabit anahtar: yalnizca eski duz-metin kayitlarin timing-sal
// karsilastirmasi icin. Oturum JWT'si (JWT_SECRET) ile
// ayiririz; bu pepper gizli degildir — amacı sadece iki eski
// metnin karsilastirirken ayni uzunlukta hash üretmek.
// Override etmek istersen: LEGACY_PASSWORD_PEPPER env'ine deger ver.
const LEGACY_PEPPER = process.env.LEGACY_PASSWORD_PEPPER || 'legacy-plaintext-compare-pepper';

// Iki stringi (veya string olmayanlari bos "" olarak kabul edip)
// sabit uzunlukta HMAC-SHA256 ozetine sadecek, ardindan
// crypto.timingSafeEqual ile karsilastirir.
// - Uzunluk farki halinde Node.js exception firlatmaz (ikisi de 32 byte).
// - Karsilastirma girdi degisikliginden bagimsiz calisir (timing attack direnci).
function constantTimeEqualString(a, b) {
  // non-string (undefined/null) girdide eski "a === b" davranisinin
  // false-donmesini taklit ederiz: iki yan da string degilsen false ver.
  // (aksi halde '' === '' -> true olur; olası auth bypass).
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = createHmac('sha256', LEGACY_PEPPER).update(a).digest();
  const hb = createHmac('sha256', LEGACY_PEPPER).update(b).digest();
  return timingSafeEqual(ha, hb);
}

export async function verifyPassword(plain, stored) {
  if (typeof stored === 'string' && stored.startsWith('$2')) {
    // Bcrypt hash == zaman-kararli (sabit uretilen byte'lar).
    return { ok: await bcrypt.compare(plain, stored), migrated: false };
  }
  // Eski duz-metin kayit: artik timing saldırısı acıgı yok.
  // Farkli tipler/uzunluklar da exception firlatmaz, false döner.
  return { ok: constantTimeEqualString(plain, stored), migrated: true };
}

// --- JWT access token (15dk) ------------------------------------------------
//  Issue #86: onceki tek 12h belirtecin yerine 15dk'lik erisim tokeni.
export function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
}

// --- Asama 5: oturum surumu (AUTH-01 / AUTH-11 / AUTHZ-07) -------------------
//  Access token, kullanicinin o anki `tokenVersion` degerini `tv` olarak tasir.
//  JWT stratejisi her istekte zaten DB'den kullaniciyi okur; `tv` farkliysa
//  token reddedilir (401 SESSION_REVOKED). Parola degisimi/sifirlamasi,
//  pasiflestirme veya rol degisimi `bumpTokenVersion` ile
//  surumu arttirir -> daha once verilmis tum access token'lar ANINDA gecersiz.
//  `tv` tasimayan (eski) token'lar 0 sayilir (yalniz hic artirilmamis hesapta gecer).
export function signAccessToken(user) {
  return signToken({
    userId: user.id,
    roleKey: user.roleKey || null,
    tv: Number.isInteger(user.tokenVersion) ? user.tokenVersion : 0,
  });
}

/** Kullanicinin TUM access token'larini gecersiz kilar (ayni tx icinde cagrilabilir). */
export async function bumpTokenVersion(db, userId) {
  const u = await db.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  });
  return u.tokenVersion;
}

// --- Opaq refresh token (7 gun) --------------------------------------------
//  Issue #86: ham token ASLA saklanmaz, SHA-256 ozeti DB'ye yazilir (rotasyon
//  + iptal edilebilirlik). Belirtecin kendisi rastgele 384 bit'tir.
export function generateRefreshToken() {
  return randomBytes(48).toString('base64url');
}

// --- T2-D: yenileme belirteci cerezi ------------------------------------------
//  Belirtec tarayicida JS'in okuyamayacagi bir cerezde tasinir (HttpOnly,
//  SameSite=Strict, Path=/api/auth). Govde ile gelen eski akis aynen calisir.
//  Yeni bagimlilik yok: yalniz `gitsis_rt` adli cerez, kati bicim denetimiyle okunur.
export const REFRESH_COOKIE = 'gitsis_rt';
export const REFRESH_COOKIE_PATH = '/api/auth';
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'gitsis';
export const CSRF_HEADER_REQUIRED = 'CSRF_HEADER_REQUIRED';
const COOKIE_HEADER_MAX = 8192;
const REFRESH_COOKIE_VALUE = /^[A-Za-z0-9_-]{16,256}$/;

/** `Cookie` basligindan yalniz `gitsis_rt` degerini okur; bicim disi deger yok sayilir. */
export function readRefreshCookie(req) {
  const raw = req?.headers?.cookie;
  if (typeof raw !== 'string' || !raw || raw.length > COOKIE_HEADER_MAX) return null;
  let found = null;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== REFRESH_COOKIE) continue;
    let value = part.slice(eq + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    // Ayni adla birden cok cerez (alt yol / alan enjeksiyonu) belirsizdir: hicbiri kullanilmaz.
    if (found !== null) return null;
    found = value;
  }
  return found && REFRESH_COOKIE_VALUE.test(found) ? found : null;
}

/**
 * `Secure` bayragi: COOKIE_SECURE=true -> her zaman; =false -> hic; tanimsizsa
 * istek HTTPS ise (`req.secure`, X-Forwarded-Proto yalniz TRUST_PROXY kuraliyla gecerli).
 */
export function refreshCookieSecure(req, raw = process.env.COOKIE_SECURE) {
  const v = String(raw ?? '').trim();
  if (/^(true|on|yes|1)$/i.test(v)) return true;
  if (/^(false|off|no|0)$/i.test(v)) return false;
  return Boolean(req?.secure);
}

function refreshCookieOptions(req) {
  return { httpOnly: true, sameSite: 'strict', path: REFRESH_COOKIE_PATH, secure: refreshCookieSecure(req) };
}

export function setRefreshCookie(req, res, token) {
  res.cookie(REFRESH_COOKIE, token, { ...refreshCookieOptions(req), maxAge: REFRESH_TOKEN_TTL_MS });
}

export function clearRefreshCookie(req, res) {
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions(req));
}

/**
 * Refresh / logout icin belirtec kaynagi: once govde (eski akis, CSRF basligi
 * aranmaz — cerez kullanilmiyor), yoksa cerez. Cerezle gelen istek
 * `X-Requested-With: gitsis` tasimak zorundadir (SameSite=Strict ile iki katman).
 */
export function refreshTokenFromRequest(req) {
  const body = req.body?.refreshToken;
  if (body) return { token: body, viaCookie: false };
  const cookie = readRefreshCookie(req);
  if (!cookie) return { token: null, viaCookie: false };
  if (String(req.headers[CSRF_HEADER] ?? '').toLowerCase() !== CSRF_HEADER_VALUE) {
    throw Object.assign(new Error('Bu istek için X-Requested-With başlığı zorunludur.'), {
      status: 403,
      code: CSRF_HEADER_REQUIRED,
    });
  }
  return { token: cookie, viaCookie: true };
}

// OPS-05: REFRESH_TOKEN_SECRET artik GERCEKTEN kullanilir — saklanan ozet
// HMAC-SHA256(REFRESH_TOKEN_SECRET, belirtec). Veritabani sizintisinda bile
// ozet, anahtar olmadan dogrulanamaz/eslenemez. Eski (anahtarsiz SHA-256)
// ozetli oturumlar suresi dolana kadar gecerli kalir (legacy esleme).
export function hashRefreshToken(raw) {
  return createHmac('sha256', process.env.REFRESH_TOKEN_SECRET).update(String(raw)).digest('hex');
}
export function legacyRefreshTokenHash(raw) {
  return createHash('sha256').update(String(raw)).digest('hex');
}
/** RefreshToken araması icin `where` (yeni HMAC + eski SHA-256 ozeti). */
export function refreshTokenWhere(raw) {
  return { tokenHash: { in: [hashRefreshToken(raw), legacyRefreshTokenHash(raw)] } };
}

// --- Passport.js stratejileri (Issue #86) -----------------------------------
//  `configurePassport(prisma)` tek bir PrismaClient paylasim icindir
//  (server.js'teki prisma). local stratejisi salt okuma/dogrulama yapar;
//  DB yazma yan etkileri (hata sayaci, kilit, audit) giris route'unda yapilir.
export function configurePassport(prisma, { directorySettings } = {}) {
  passport.use(
    new LocalStrategy(
      { usernameField: 'username', passwordField: 'password', passReqToCallback: true },
      async (req, username, password, done) => {
        try {
          if (typeof username !== 'string' || typeof password !== 'string') {
            return done(null, false, { message: 'invalid', ip: req.ip });
          }
          // AUTH-17 (Asama 5): NUL bayti / asiri uzun kullanici adi DB hatasina
          // (503 provider_error) donusmez; siradan gecersiz giris (401) sayilir.
          if (username.includes('\u0000') || username.length > 256 || password.length > 1024) {
            await bcrypt.compare('x', DUMMY_PASSWORD_HASH);
            return done(null, false, { message: 'invalid', username: username.slice(0, 128), ip: req.ip });
          }
          const rawName = username.trim();
          let settings;
          try {
            settings = directorySettings
              ? await directorySettings.current()
              : { config: ldapConfig, directory: ldapDirectory };
          } catch (e) {
            // AUTH-25: kayitli LDAP ayari OKUNAMIYOR (anahtar degisti). Dizin
            // kullanicilari icin yerele dusus YOK (503 kalir); yalniz aktif YEREL
            // admin hesaplari kurtarma icin yerel parolayla girebilir — ayari
            // yeniden kaydetmek / sifirlamak baska turlu mumkun olmazdi.
            if (e?.code !== 'LDAP_SETTINGS_UNREADABLE') throw e;
            const found = await findAccountByUsername(prisma, rawName);
            const admin = await found.load(found.hit);
            if (!admin || admin.authProvider !== 'local' || admin.roleKey !== 'admin') {
              await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
              throw e;
            }
            settings = { config: { enabled: true, localUsers: [admin.username] }, directory: null };
          }
          const { config, directory } = settings;
          const account = await findAccountByUsername(prisma, rawName);
          const localName = account.hit?.username ?? rawName;
          const useLocal =
            !config.enabled || config.localUsers.includes(rawName) || config.localUsers.includes(localName);
          // Dizin hesapları küçük harfle saklanır. İki yazım varsa küçük harfli olan dizin hesabıdır.
          const lower = rawName.toLowerCase().replace(/\u0307/g, '');
          const row = useLocal
            ? account.hit
            : (account.named(lower) ?? (account.hit?.authProvider === 'ldap' ? account.hit : null));
          const uname = row?.username ?? (useLocal ? rawName : lower);
          const user = await account.load(row);
          if (!user && useLocal) {
            await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
            return done(null, false, { message: 'invalid', username: uname, ip: req.ip });
          }
          // DB kilidi yalniz oturum sahibinin imza hatalarindan (signature.js)
          // dogar; giris hatalari hesaba kilit YAZMAZ (bkz. kisitlama kurallari).
          if (user?.lockedUntil && user.lockedUntil > new Date()) {
            return done(null, false, { message: 'locked', user, username: uname, ip: req.ip });
          }
          // AUTH-04: pasif hesap kontrolu parola DOGRULANDIKTAN sonra yapilir;
          // aksi halde 403 parola bilinmeden hesabin varligini ele verirdi.
          if (!useLocal) {
            if (user && user.authProvider !== 'ldap') {
              await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
              return done(null, false, { message: 'invalid', username: uname, ip: req.ip });
            }
            const profile = await directory.authenticate(uname, password);
            if (!profile) return done(null, false, { message: 'invalid', user, username: uname, ip: req.ip });
            if (user && !user.isActive) {
              return done(null, false, { message: 'inactive', user, username: uname, ip: req.ip });
            }
            const synced = await syncDirectoryUser(prisma, profile, hashPassword);
            if (synced.lockedUntil && synced.lockedUntil > new Date()) {
              return done(null, false, { message: 'locked', user: synced, username: uname, ip: req.ip });
            }
            if (synced.isActive === false) {
              return done(null, false, { message: 'inactive', user: synced, username: uname, ip: req.ip });
            }
            return done(null, synced, { provider: 'ldap' });
          }
          if (user.authProvider !== 'local') {
            await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
            return done(null, false, { message: 'invalid', user, username: uname, ip: req.ip });
          }
          const { ok, migrated } = await verifyPassword(password, user.passwordHash);
          if (!ok) {
            return done(null, false, { message: 'invalid', user, username: uname, ip: req.ip });
          }
          if (!user.isActive) {
            return done(null, false, { message: 'inactive', user, username: uname, ip: req.ip });
          }
          return done(null, user, { migrated, provider: 'local' });
        } catch (e) {
          return done(e);
        }
      },
    ),
  );

  passport.use(
    new JwtStrategy(
      {
        jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
        secretOrKey: JWT_SECRET,
        // AUTH-16: algoritma sabit (HS256); exp'siz token asagida reddedilir.
        algorithms: ['HS256'],
      },
      async (payload, done) => {
        try {
          if (!payload || typeof payload.exp !== 'number') return done(null, false);
          // AUTH-01/AUTHZ-07: access token durumsuz olsa da rol/aktiflik
          // HER istekte DB'den okunur; token'daki roleKey/clearanceLevel yok sayilir.
          // Silinen ya da pasif kullanici -> 401.
          const user = await prisma.user.findUnique({
            where: { id: String(payload.userId) },
            select: {
              id: true,
              isActive: true,
              roleKey: true,
              authProvider: true,
              mustChangePassword: true,
              tokenVersion: true,
              roleRows: ROLE_ROWS,
            },
          });
          if (!user || user.isActive === false) return done(null, false);
          // Asama 5: oturum surumu eslesmiyorsa token iptal edilmistir.
          const tv = payload.tv === undefined ? 0 : payload.tv;
          if (tv !== user.tokenVersion) return done(null, false, { revoked: true });
          return done(null, {
            ...payload,
            roleKey: user.roleKey || null,
            // Yoneticinin verdigi roller: proje disi rol kapilari buradan okur (requirePM).
            grantedRoleKeys: grantedRoleKeys(user),
            // Internal operation ceiling. Ignore legacy personal claims on old tokens.
            clearanceLevel: MAX_DATA_LEVEL,
            // AUTH-10: bayrak da HER istekte DB'den okunur (token'a guvenilmez).
            mustChangePassword: user.authProvider === 'local' && user.mustChangePassword === true,
          });
        } catch (e) {
          return done(e);
        }
      },
    ),
  );
}

// Token gerektirmeyen tek yollar: saglik kontrolu + auth uclari.
// (refresh ve logout, Bearer yerine body'deki refresh token ile dogrulanir.)
// Issue #97: /api/auth/passcode KALDIRILDI — tek giris yolu /api/auth/login.
// Madde 38: "sifremi unuttum" istegi ve baglantiyla parola belirleme de oturumsuzdur (adminPlus.js).
const PUBLIC_PATHS = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/password-reset',
  '/api/auth/password-reset/complete',
]);

// AUTH-10: zorunlu parola degisimi bekleyen oturumun erisebildigi TEK yollar
// (kimlik, parola degistirme; logout/refresh zaten PUBLIC_PATHS'te). Admin'in
// mevcut parola degistirme ucu da bayragi temizler.
export const PASSWORD_CHANGE_ALLOWED_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/change-password',
  '/api/admin/password',
  // Adim 10: parola kurallari (zorunlu degistirme ekraninin ipucu; salt okunur).
  '/api/auth/password-policy',
]);
export const PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED';
export const SESSION_REVOKED = 'SESSION_REVOKED';
// K10: kimliksiz / gecersiz / suresi dolmus access token ve yetki rolu kapilari.
export const AUTHENTICATION_REQUIRED = 'AUTHENTICATION_REQUIRED';
export const SYSTEM_PM_REQUIRED = 'SYSTEM_PM_REQUIRED';
export const ADMIN_REQUIRED = 'ADMIN_REQUIRED';

export function requireAuth(req, res, next) {
  if (PUBLIC_PATHS.has(req.path)) return next();
  passport.authenticate('jwt', { session: false }, (err, payload, info) => {
    if (err) return res.status(401).json({ error: 'Geçersiz veya süresi dolmuş oturum.' });
    if (!payload && info?.revoked) {
      return res.status(401).json({ error: 'Oturum sonlandırıldı. Yeniden giriş yapın.', code: SESSION_REVOKED });
    }
    if (!payload) {
      return res.status(401).json({ error: 'Kimlik doğrulaması gereklidir.', code: AUTHENTICATION_REQUIRED });
    }
    req.auth = payload;
    if (payload.mustChangePassword && !PASSWORD_CHANGE_ALLOWED_PATHS.has(req.path)) {
      return res.status(403).json({
        error: 'Devam etmeden önce parolanızı değiştirmelisiniz.',
        code: PASSWORD_CHANGE_REQUIRED,
      });
    }
    next();
  })(req, res, next);
}

// Gizlilik sinifi degistirme: PY, proje teknik yurutucusu, yonetici (permissions.js CLASSIFIER_ROLES).
export function requireClassifier(req, res, next) {
  const key = req.projectAccess ? req.projectAccess.roleKey : req.auth?.roleKey;
  if (!['pm', 'project_technical_lead', 'yonetici'].includes(key)) {
    return res.status(403).json({
      error: 'Gizlilik sınıfını yalnızca Proje Yürütücüsü ya da Proje Teknik Yürütücüsü değiştirebilir.',
      code: 'CLASSIFIER_REQUIRED',
    });
  }
  next();
}

export function requirePM(req, res, next) {
  // Faz 0 (Karar 4): PROJE baglaminda (:pid; guard req.projectAccess'i doldurur)
  // "PM" = bu projenin LIDERI (uyelik rolu 'pm'). Proje disi uclarda
  // yoneticinin verdigi 'pm' rolu (requireAuth her istekte DB'den doldurur).
  const keys = req.projectAccess ? [req.projectAccess.roleKey] : (req.auth?.grantedRoleKeys ?? [req.auth?.roleKey]);
  if (!keys.includes('pm')) {
    return res.status(403).json({
      error: 'Bu işlemi yalnızca Proje Yürütücüsü yapabilir.',
      code: req.projectAccess ? 'PROJECT_LEAD_REQUIRED' : SYSTEM_PM_REQUIRED,
    });
  }
  next();
}

// Issue #101: admin konsol uclari yalnizca roleKey='admin' ile erisilebilir
// (Admin bir ROL'dur; ayri `systemRole` kolonu KALDIRILDI).
export function requireAdmin(req, res, next) {
  if (req.auth?.roleKey !== 'admin') {
    return res.status(403).json({ error: 'Bu işlemi yalnızca Admin yapabilir.', code: ADMIN_REQUIRED });
  }
  next();
}

/** app.param('pid', projectAccessGuard) — proje sinirini asma (IDOR) korumasi. */
// Issue #103: uyelik DB'den canli okunur (ProjectMember). Token'da projectId
// tasimayiz — uye cikarimi ANINDA etkili olur; eski token proje uclarinda
// is gormez (maks 15 dk access TTL'i zaten kisitliyor).
// Faz 0 (Karar 4, Y-1/Y-6): PM rolu artik HICBIR projeyi uyeliksiz GORMEZ —
// yalniz uyeler (herhangi bir rolle) girer. Erisim verilince proje rolu
// req.projectAccess'e yazilir (permissions.js / requirePM buradan okur):
//   { projectId, roleKey (uyelik rolu; NULL -> User.roleKey), memberId }
export function makeProjectAccessGuard(prisma) {
  return async function projectAccessGuard(req, res, next, pid) {
    if (!req.auth) return res.status(401).json({ error: 'Kimlik doğrulaması gereklidir.' });
    try {
      const membership = await prisma.projectMember.findUnique({
        where: { projectId_userId: { projectId: pid, userId: req.auth.userId } },
        include: { user: { select: { isActive: true, roleKey: true } } },
      });
      // Uyelik kaydi + aktif kullanici: erisim ver. Admin kullaniciyi devre
      // disi birakirsa (isActive=false) kayit olsa bile erisim kesilir.
      // AUTH-31: admin rolu KONSOL-ONLY'dir (ALL_PERMS + seviye 5 proje verisine
      // tasinmaz): eski bir uyelik kaydi ya da uyeyken admin'e yukseltilme
      // proje erisimi vermez.
      const isAdmin = req.auth.roleKey === 'admin' || membership?.user?.roleKey === 'admin';
      if (membership && membership.user?.isActive !== false && !isAdmin) {
        req.projectAccess = {
          projectId: pid,
          roleKey: membership.roleKey ?? membership.user?.roleKey ?? null,
          memberId: membership.id,
        };
        return next();
      }
      // 2.3: Yönetici (sistem rolü 'yonetici') üyesi olmadığı projeye de girer (izinleri rolünden).
      // req.auth.roleKey her istekte DB'den okunur; pasif kullanıcı buraya hiç gelmez.
      if (!membership && req.auth.roleKey === 'yonetici') {
        const exists = await prisma.project.count({ where: { id: pid } });
        if (exists) {
          req.projectAccess = { projectId: pid, roleKey: 'yonetici', memberId: null, oversight: true };
          return next();
        }
      }
    } catch (e) {
      logger.error('guard.membership_read_failed', { requestId: req.id, err: e });
    }
    // code: frontend'de "proje erisimi kalkti" akisini (403 -> ProjectSelect'e
    // donus) diger 403'lerden ayirt etmek icin kullanilir.
    return res.status(403).json({ error: 'Bu projeye erişim yetkiniz yok.', code: 'PROJECT_ACCESS_DENIED' });
  };
}

export { MAX_LOGIN_ATTEMPTS, LOCK_DURATION_MS, REFRESH_TOKEN_TTL_MS, passport };
