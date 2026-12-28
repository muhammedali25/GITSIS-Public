// ============================================================================
//  passwordPolicy.js — Adim 10 (00 §11 "Parola politikasi: yonetici tarafindan
//  ayarlanabilir"; 09 SK-8 b; sozlesme 16 §2).
//
//  Politika SystemSetting `password_policy` (JSON) satirinda tutulur; satir yoksa
//  VARSAYILAN = bugunku kurallar: en az 8 karakter (yonetici hesabi 12), en fazla
//  72 UTF-8 bayt, kullanici adiyla ayni ya da tek karakterin tekrari olamaz, karakter sinifi / gecmis / sure YOK.
//  Parola BELIRLEYEN her yol (kayit, Hesabim parola degistirme, yonetici kendi
//  parolasi, yonetici kullanici acma / sifirlama) once auth.js `validatePassword`
//  (degismeyen taban kural, ayni mesajlar), sonra bu modulun ek kurallarini uygular.
//  Gecmis yalniz `historyCount > 0` iken saklanir (bcrypt ozeti; duz parola asla).
//  Sure dolumu: giriste `passwordChangedAt` (yoksa hesap acilis tarihi) +
//  `maxAgeDays` gecmisse mustChangePassword acilir (403 PASSWORD_CHANGE_REQUIRED yolu).
// ============================================================================
import { verifyPassword } from './auth.js';

export const SETTING_KEY = 'password_policy';
export const DEFAULT_PASSWORD_POLICY = Object.freeze({
  minLength: 8,
  adminMinLength: 12,
  requireUppercase: false,
  requireLowercase: false,
  requireDigit: false,
  requireSymbol: false,
  // 0 = sinif sayisi aranmaz; 1..4 = buyuk/kucuk/rakam/simge siniflarindan en az bu kadari.
  minClasses: 0,
  // 0 = gecmis yok; N = son N parola (guncel dahil degil) yeniden kullanilamaz.
  historyCount: 0,
  // 0 = sure yok; N gun sonra parola degistirilmeli.
  maxAgeDays: 0,
  // Bitis yaklasinca giris yanitinda uyari (gun).
  expiryWarningDays: 14,
});
export const LIMITS = Object.freeze({
  minLength: [8, 64],
  adminMinLength: [12, 64],
  historyCount: [0, 24],
  maxAgeDays: [0, 3650],
});

const err = (message, status = 400, code = 'PASSWORD_POLICY', extra) =>
  Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });

const intIn = (v, [lo, hi], label) => {
  if (!Number.isInteger(v) || v < lo || v > hi)
    throw err(`${label} ${lo}-${hi} arasında bir tam sayı olmalı.`, 400, 'INVALID_PASSWORD_POLICY', { field: label });
  return v;
};

/** Kayitli/istenen politikayi dogrular ve varsayilanla birlestirir (bilinmeyen alan atilir). */
export function normalizePasswordPolicy(raw, { strict = false } = {}) {
  const d = DEFAULT_PASSWORD_POLICY;
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const pick = (k, fn) => {
    if (s[k] === undefined) return d[k];
    try {
      return fn(s[k]);
    } catch (e) {
      if (strict) throw e;
      return d[k];
    }
  };
  const bool = (k) => (v) => {
    if (typeof v !== 'boolean') throw err(`${k} true/false olmalı.`, 400, 'INVALID_PASSWORD_POLICY', { field: k });
    return v;
  };
  const p = {
    minLength: pick('minLength', (v) => intIn(v, LIMITS.minLength, 'minLength')),
    adminMinLength: pick('adminMinLength', (v) => intIn(v, LIMITS.adminMinLength, 'adminMinLength')),
    requireUppercase: pick('requireUppercase', bool('requireUppercase')),
    requireLowercase: pick('requireLowercase', bool('requireLowercase')),
    requireDigit: pick('requireDigit', bool('requireDigit')),
    requireSymbol: pick('requireSymbol', bool('requireSymbol')),
    minClasses: pick('minClasses', (v) => intIn(v, [0, 4], 'minClasses')),
    historyCount: pick('historyCount', (v) => intIn(v, LIMITS.historyCount, 'historyCount')),
    maxAgeDays: pick('maxAgeDays', (v) => intIn(v, LIMITS.maxAgeDays, 'maxAgeDays')),
    expiryWarningDays: pick('expiryWarningDays', (v) => intIn(v, [0, 90], 'expiryWarningDays')),
  };
  // Yonetici hesabi hicbir zaman genel alt sinirin altina inemez.
  if (p.adminMinLength < p.minLength) {
    if (strict)
      throw err('adminMinLength, minLength değerinden küçük olamaz.', 400, 'INVALID_PASSWORD_POLICY', {
        field: 'adminMinLength',
      });
    p.adminMinLength = p.minLength;
  }
  return p;
}

export const isDefaultPolicy = (p) =>
  Object.keys(DEFAULT_PASSWORD_POLICY).every((k) => p[k] === DEFAULT_PASSWORD_POLICY[k]);

/** Gecerli politika (satir yoksa / bozuksa varsayilan; bozuk satir varsayilandan GEVSEK olamaz). */
export async function loadPasswordPolicy(db) {
  const row = await db.systemSetting.findUnique({ where: { key: SETTING_KEY } });
  if (!row) return { ...DEFAULT_PASSWORD_POLICY };
  try {
    return normalizePasswordPolicy(JSON.parse(row.value));
  } catch {
    return { ...DEFAULT_PASSWORD_POLICY };
  }
}

export async function savePasswordPolicy(db, policy) {
  const value = JSON.stringify(policy);
  await db.systemSetting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value },
    update: { value },
  });
}

const CLASS_TESTS = [
  ['requireUppercase', /\p{Lu}/u, 'en az bir büyük harf'],
  ['requireLowercase', /\p{Ll}/u, 'en az bir küçük harf'],
  ['requireDigit', /\p{Nd}/u, 'en az bir rakam'],
  ['requireSymbol', /[^\p{L}\p{Nd}\s]/u, 'en az bir simge (harf ve rakam dışı)'],
];

/** Kullaniciya gosterilecek kural listesi (arayuz ipucu; sozlesme 16 §2). */
export function describePolicy(p) {
  const rules = [
    `En az ${p.minLength} karakter (yönetici hesabında ${p.adminMinLength})`,
    'En fazla 72 bayt (ç, ğ, ş gibi harfler iki bayt sayılır)',
  ];
  for (const [k, , label] of CLASS_TESTS) if (p[k]) rules.push(label.charAt(0).toUpperCase() + label.slice(1));
  if (p.minClasses) rules.push(`Büyük harf, küçük harf, rakam ve simgeden en az ${p.minClasses} türü`);
  if (p.historyCount) rules.push(`Son ${p.historyCount} parola yeniden kullanılamaz`);
  if (p.maxAgeDays) rules.push(`Parola ${p.maxAgeDays} günde bir değiştirilmeli`);
  rules.push('Kullanıcı adıyla aynı veya tek bir karakterin tekrarı olamaz');
  return rules;
}

/**
 * Taban kuraldan (auth.validatePassword) SONRA cagrilir: uzunluk ve karakter siniflari.
 * Varsayilan politikada hicbir ek kural yoktur (bugunku davranis).
 * @throws 400 PASSWORD_POLICY { rule }
 */
export function assertPasswordPolicy(p, password, { admin = false } = {}) {
  const len = [...String(password)].length;
  const min = admin ? p.adminMinLength : p.minLength;
  if (len < min) throw err(`Parola en az ${min} karakter olmalı.`, 400, 'PASSWORD_POLICY', { rule: 'minLength', min });
  const missing = CLASS_TESTS.filter(([k, re]) => p[k] && !re.test(password));
  if (missing.length)
    throw err(`Parola şunları içermeli: ${missing.map((m) => m[2]).join(', ')}.`, 400, 'PASSWORD_POLICY', {
      rule: 'classes',
      missing: missing.map((m) => m[0]),
    });
  if (p.minClasses) {
    const n = CLASS_TESTS.filter(([, re]) => re.test(password)).length;
    if (n < p.minClasses)
      throw err(
        `Parola büyük harf, küçük harf, rakam ve simgeden en az ${p.minClasses} türünü içermeli.`,
        400,
        'PASSWORD_POLICY',
        { rule: 'minClasses', min: p.minClasses },
      );
  }
}

/**
 * Gecmis: yeni parola guncel parola ya da son `historyCount` parolayla ayni olamaz
 * (yalniz politika aciksa; guncel parola kontrolu her yolda zaten ayrica vardir).
 * @throws 400 PASSWORD_REUSED
 */
export async function assertNotReused(db, p, user, password) {
  if (!p.historyCount || !user?.id) return;
  const hist = await db.passwordHistory.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: p.historyCount,
    select: { passwordHash: true },
  });
  const hashes = [user.passwordHash, ...hist.map((h) => h.passwordHash)].filter(Boolean);
  for (const h of hashes)
    if ((await verifyPassword(password, h)).ok)
      throw err(`Son ${p.historyCount} parolanızdan biri yeniden kullanılamaz.`, 400, 'PASSWORD_REUSED', {
        historyCount: p.historyCount,
      });
}

/**
 * Parola degisti (cagiranin transaction'inda): eski ozet gecmise yazilir (yalniz
 * historyCount > 0), fazlasi budanir, passwordChangedAt = simdi.
 */
export async function recordPasswordChangeTx(tx, p, userId, oldHash) {
  if (p.historyCount && oldHash) {
    await tx.passwordHistory.create({ data: { userId, passwordHash: oldHash } });
    const keep = await tx.passwordHistory.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: p.historyCount,
      select: { id: true },
    });
    await tx.passwordHistory.deleteMany({ where: { userId, id: { notIn: keep.map((k) => k.id) } } });
  }
  await tx.user.update({ where: { id: userId }, data: { passwordChangedAt: new Date() } });
}

/** Sure bilgisi: { expired, expiresAt, warn } (yalniz yerel hesap ve maxAgeDays > 0). */
export function passwordAge(p, user, now = new Date()) {
  if (!p.maxAgeDays || user?.authProvider !== 'local') return { expired: false, expiresAt: null, warn: false };
  const base = user.passwordChangedAt || user.createdAt || now;
  const expiresAt = new Date(new Date(base).getTime() + p.maxAgeDays * 86400000);
  const expired = expiresAt <= now;
  const warn =
    !expired && p.expiryWarningDays > 0 && expiresAt.getTime() - now.getTime() <= p.expiryWarningDays * 86400000;
  return { expired, expiresAt, warn };
}
