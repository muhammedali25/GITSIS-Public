// ============================================================================
//  smtpSettings.js — Faz 2 (IP-2.3): ic ag SMTP sunucusu ayarlari.
//  Kaynak onceligi: yonetici konsolundan kaydedilmis SIFRELI SystemSetting
//  ('smtp-connection-v1', AES-256-GCM; ldapSettings.js ile ayni duzen) > ortam
//  degiskenleri (SMTP_*). SMTP_HOST (ya da kayitli `host`) yoksa e-posta kanali
//  KAPALIDIR: bildirimler uygulama icinde kalir, giden kutusuna satir yazilmaz.
//
//  Parola GET yanitinda ve denetimde ASLA donmez (`hasPassword`). Kayitli parola
//  yalniz KAYDEDILDIGI sunucuya gonderilir: host / port / guvenlik / CA
//  degisirse parola yeniden girilmelidir (ldapSettings AUTH-24 ile ayni kural).
// ============================================================================
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SMTP_SECURITY, isValidAddress, sendMail } from './smtp.js';

const KEY = 'smtp-connection-v1';
const aad = Buffer.from(KEY);
const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

const DEFAULTS = {
  enabled: false,
  host: '',
  port: 587,
  security: 'starttls',
  username: '',
  password: '',
  from: '',
  heloName: '',
  caPem: '',
  rejectUnauthorized: true,
  allowInsecureAuth: false,
  timeoutMs: 15000,
};
const FIELDS = Object.keys(DEFAULTS);

function bool(v, def) {
  if (v === undefined || v === '') return def;
  return !['0', 'false', 'no', 'off'].includes(String(v).trim().toLowerCase());
}

/** Ortam degiskenlerinden ayar (SMTP_HOST yoksa kapali). */
export function environmentSmtp(env = process.env) {
  const security = String(env.SMTP_SECURE || env.SMTP_SECURITY || 'starttls').toLowerCase();
  let caPem = '';
  if (env.SMTP_CA_FILE) {
    try {
      caPem = readFileSync(env.SMTP_CA_FILE, 'utf8');
    } catch {
      caPem = '';
    }
  }
  const host = String(env.SMTP_HOST || '').trim();
  const port = Number(env.SMTP_PORT) || (security === 'tls' ? 465 : security === 'none' ? 25 : 587);
  return {
    ...DEFAULTS,
    enabled: Boolean(host),
    host,
    port,
    security: SMTP_SECURITY.includes(security) ? security : 'starttls',
    username: env.SMTP_USER || '',
    password: env.SMTP_PASSWORD || '',
    from: env.SMTP_FROM || '',
    heloName: env.SMTP_HELO_NAME || '',
    caPem,
    rejectUnauthorized: bool(env.SMTP_TLS_REJECT_UNAUTHORIZED, true),
    allowInsecureAuth: bool(env.SMTP_ALLOW_INSECURE_AUTH, false),
    timeoutMs: Math.min(Math.max(Number(env.SMTP_TIMEOUT_MS) || 15000, 1000), 120000),
  };
}

function validate(raw) {
  if (typeof raw.enabled !== 'boolean') throw bad('enabled değeri true veya false olmalıdır.');
  if (!raw.enabled) return raw;
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(raw.host) && !/^[0-9a-f:.]+$/i.test(raw.host))
    throw bad('SMTP sunucu adı geçersiz.', 400, 'SMTP_CONFIG');
  if (!Number.isInteger(raw.port) || raw.port < 1 || raw.port > 65535)
    throw bad('SMTP portu 1 ile 65535 arasında olmalıdır.', 400, 'SMTP_CONFIG');
  if (!SMTP_SECURITY.includes(raw.security))
    throw bad('security değeri starttls, tls veya none olmalıdır.', 400, 'SMTP_CONFIG');
  if (!isValidAddress(raw.from)) throw bad('Gönderen (from) adresi geçersiz.', 400, 'SMTP_CONFIG');
  if (raw.username && raw.security === 'none' && !raw.allowInsecureAuth)
    throw bad('Kimlik bilgisi şifresiz bağlantıda gönderilmez. TLS veya STARTTLS seçin.', 400, 'SMTP_CONFIG');
  if (raw.caPem) {
    const certs = raw.caPem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
    if (!certs?.length) throw bad('CA sertifikası PEM biçiminde olmalıdır.', 400, 'SMTP_CONFIG');
    try {
      for (const c of certs) new X509Certificate(c);
    } catch {
      throw bad('CA sertifikası okunamadı.', 400, 'SMTP_CONFIG');
    }
  }
  return raw;
}

export function createSmtpSettingsService(prisma, { env = process.env } = {}) {
  const secret = env.SMTP_SETTINGS_KEY || env.LDAP_SETTINGS_KEY || env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET or SMTP_SETTINGS_KEY is required');
  const encryptionKey = hkdfSync('sha256', secret, '', KEY, 32);
  const versionOf = (row) => (row ? createHash('sha256').update(row.value).digest('hex') : 'environment');
  const encrypt = (raw) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
    cipher.setAAD(aad);
    const data = Buffer.concat([cipher.update(JSON.stringify(raw), 'utf8'), cipher.final()]);
    return JSON.stringify({
      v: 1,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    });
  };
  const decrypt = (value) => {
    try {
      const stored = JSON.parse(value);
      if (stored.v !== 1) throw new Error();
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(stored.iv, 'base64'));
      decipher.setAAD(aad);
      decipher.setAuthTag(Buffer.from(stored.tag, 'base64'));
      return JSON.parse(
        Buffer.concat([decipher.update(Buffer.from(stored.data, 'base64')), decipher.final()]).toString('utf8'),
      );
    } catch {
      throw bad('SMTP ayarları okunamadı. Ayar şifreleme anahtarını kontrol edin.', 503, 'SMTP_SETTINGS_UNREADABLE');
    }
  };
  let cache = null;
  const load = async () => {
    const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
    const raw = row ? { ...DEFAULTS, ...decrypt(row.value) } : environmentSmtp(env);
    return { row, raw, version: versionOf(row), source: row ? 'settings' : 'environment' };
  };
  const publicView = ({ raw, version, source }) => {
    const { password: _p, ...settings } = raw;
    return {
      enabled: Boolean(raw.enabled && raw.host),
      source,
      version,
      settings: { ...settings, hasPassword: Boolean(raw.password) },
    };
  };
  const prepare = async (body) => {
    const stored = await load();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('SMTP ayarları zorunludur.');
    if (body.version !== undefined && body.version !== stored.version)
      throw bad('SMTP ayarları başka bir yönetici tarafından değiştirildi. Ekranı yenileyin.', 409);
    const raw = { ...stored.raw };
    for (const [key, value] of Object.entries(body)) {
      if (key === 'version') continue;
      if (!FIELDS.includes(key)) throw bad(`Desteklenmeyen SMTP ayarı: ${key.slice(0, 40)}.`);
      if (['enabled', 'rejectUnauthorized', 'allowInsecureAuth'].includes(key)) {
        if (typeof value !== 'boolean') throw bad(`${key} değeri true veya false olmalıdır.`);
      } else if (['port', 'timeoutMs'].includes(key)) {
        if (!Number.isInteger(value)) throw bad(`${key} değeri bir tam sayı olmalıdır.`);
        if (key === 'timeoutMs' && (value < 1000 || value > 120000))
          throw bad('timeoutMs değeri 1000 ile 120000 arasında olmalıdır.');
      } else if (typeof value !== 'string' || value.length > (key === 'caPem' ? 64000 : 1024)) {
        throw bad(`${key} değeri metin olmalıdır.`);
      }
      // Bos parola = mevcut parolayi koru (sessiz silme yok).
      raw[key] = key === 'password' && !value ? stored.raw.password : typeof value === 'string' ? value.trim() : value;
    }
    const reuses = !(typeof body.password === 'string' && body.password) && stored.raw.password;
    // Tur 2 (A2-5): TLS dogrulamasini / sifresiz kimlik dogrulamayi gevsetmek de baglantiyi degistirir
    // (ldapSettings: startTLS / caPem); saklanan parola dogrulanmamis bir esa gonderilmez.
    const connection = ['host', 'port', 'security', 'caPem', 'username', 'rejectUnauthorized', 'allowInsecureAuth'];
    if (reuses && connection.some((k) => raw[k] !== stored.raw[k]))
      throw bad('Sunucu, port, güvenlik, kullanıcı veya CA değişti. SMTP parolasını yeniden girin.');
    validate(raw);
    return { stored, raw };
  };
  const toConfig = (raw) => ({
    host: raw.host,
    port: raw.port,
    security: raw.security,
    username: raw.username || undefined,
    password: raw.password || undefined,
    from: raw.from,
    heloName: raw.heloName || undefined,
    caPem: raw.caPem || undefined,
    rejectUnauthorized: raw.rejectUnauthorized !== false,
    allowInsecureAuth: Boolean(raw.allowInsecureAuth),
    timeoutMs: raw.timeoutMs || 15000,
  });
  const service = {
    /** Etkin yapilandirma (yoksa null). 30 sn onbellek; kaydetme onbellegi temizler. */
    async current() {
      if (cache && cache.until > Date.now()) return cache.value;
      let value;
      try {
        const { raw } = await load();
        value = raw.enabled && raw.host && raw.from ? toConfig(raw) : null;
      } catch {
        value = null; // okunamayan ayar: e-posta kapali (bildirimler uygulama icinde kalir)
      }
      cache = { value, until: Date.now() + 30000 };
      return value;
    },
    async enabled() {
      return Boolean(await service.current());
    },
    clearCache() {
      cache = null;
    },
    view: async () => publicView(await load()),
    async save(body, actor) {
      if (typeof body?.version !== 'string') throw bad('Ayar sürümü zorunludur. Ekranı yenileyin.');
      const { stored, raw } = await prepare(body);
      const value = encrypt(raw);
      await prisma.$transaction(async (tx) => {
        if (!stored.row) await tx.systemSetting.create({ data: { key: KEY, value } });
        else {
          const changed = await tx.systemSetting.updateMany({
            where: { key: KEY, value: stored.row.value },
            data: { value },
          });
          if (changed.count !== 1) throw bad('SMTP ayarları değişti. Ekranı yenileyin.', 409);
        }
        await tx.systemAuditLog.create({
          data: {
            userId: actor.id,
            action: 'admin.smtp.settings.updated',
            metadata: {
              enabled: raw.enabled,
              host: raw.host,
              fields: Object.keys(body).filter((k) => k !== 'version'),
            },
          },
        });
      });
      service.clearCache();
      return publicView({ raw, version: versionOf({ value }), source: 'settings' });
    },
    async reset(actor, reason) {
      const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
      if (!row) return { removed: false };
      await prisma.$transaction(async (tx) => {
        await tx.systemSetting.deleteMany({ where: { key: KEY, value: row.value } });
        await tx.systemAuditLog.create({
          data: { userId: actor.id, action: 'admin.smtp.settings.reset', metadata: { reason } },
        });
      });
      service.clearCache();
      return { removed: true };
    },
    /** Test postasi: verilen (ya da kayitli) ayarla dogrudan gonderir (giden kutusu kullanilmaz). */
    async sendTest(body, to) {
      let raw;
      if (body && Object.keys(body).filter((k) => k !== 'to').length) {
        const { to: _to, ...rest } = body;
        raw = (await prepare({ ...rest, enabled: true })).raw;
      } else {
        raw = (await load()).raw;
        if (!raw.enabled || !raw.host)
          throw bad('E-posta kanalı etkin değil (SMTP_HOST bulunamadı).', 400, 'SMTP_DISABLED');
      }
      if (!isValidAddress(to)) throw bad('Alıcı adresi geçersiz.', 400, 'SMTP_ADDRESS');
      try {
        await sendMail(toConfig(raw), {
          to,
          subject: 'GITSIS test e-postasi',
          text: 'Bu ileti GITSIS e-posta bildirim ayarlarini dogrulamak icin gonderildi.',
          html: '<p>Bu ileti GITSIS e-posta bildirim ayarlarini dogrulamak icin gonderildi.</p>',
        });
      } catch (e) {
        throw bad(
          `Test e-postası gönderilemedi: ${String(e.message || e).slice(0, 200)}`,
          502,
          e.code || 'SMTP_SEND_FAILED',
        );
      }
      return { ok: true };
    },
  };
  return service;
}
