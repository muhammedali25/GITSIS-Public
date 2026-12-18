import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, X509Certificate } from 'node:crypto';
import { createDirectory, readLdapConfig, ldapConfig, ldapDirectory } from './ldap.js';

const KEY = 'ldap-connection-v1';
const aad = Buffer.from(KEY);
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const defaults = {
  enabled: false,
  url: '',
  baseDn: '',
  bindDn: '',
  bindPassword: '',
  startTLS: false,
  caPem: '',
  searchFilter: '(&(objectClass=user)(sAMAccountName={{username}}))',
  usernameAttribute: 'sAMAccountName',
  idAttribute: 'objectGUID',
  nameAttribute: 'displayName',
  groupAttribute: 'memberOf',
  defaultRole: 'developer',
  roleMap: {},
  localUsers: [],
  timeout: 5000,
  connectTimeout: 5000,
};
const envKeys = {
  url: 'LDAP_URL',
  baseDn: 'LDAP_BASE_DN',
  bindDn: 'LDAP_BIND_DN',
  bindPassword: 'LDAP_BIND_PASSWORD',
  searchFilter: 'LDAP_SEARCH_FILTER',
  usernameAttribute: 'LDAP_USERNAME_ATTRIBUTE',
  idAttribute: 'LDAP_ID_ATTRIBUTE',
  nameAttribute: 'LDAP_NAME_ATTRIBUTE',
  groupAttribute: 'LDAP_GROUP_ATTRIBUTE',
  defaultRole: 'LDAP_DEFAULT_ROLE',
  timeout: 'LDAP_TIMEOUT_MS',
  connectTimeout: 'LDAP_CONNECT_TIMEOUT_MS',
};

function environmentSettings(env, config) {
  const raw = { ...defaults, enabled: config.enabled, startTLS: config.startTLS || false };
  for (const [key, name] of Object.entries(envKeys)) raw[key] = config[key] ?? (env[name] || defaults[key]);
  raw.roleMap = config.roleMap || {};
  raw.localUsers = config.localUsers || [];
  raw.caPem = (config.tlsOptions?.ca || []).map((cert) => cert.toString()).join('\n');
  return raw;
}

export function createLdapSettingsService(prisma, { env = process.env, directoryFactory = createDirectory } = {}) {
  // Separate key derivation context from JWT signing. An explicit stable key
  // allows JWT secret rotation without re-entering the stored LDAP credentials.
  const secret = env.LDAP_SETTINGS_KEY || env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET or LDAP_SETTINGS_KEY is required');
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
      // A damaged record or a changed encryption key must never fall back to
      // local authentication or reveal ciphertext/credentials in diagnostics.
      throw Object.assign(bad('LDAP ayarları okunamadı. Sunucunun ayar şifreleme anahtarını kontrol edin.', 503), {
        code: 'LDAP_SETTINGS_UNREADABLE',
      });
    }
  };
  const toConfig = (raw, forceEnabled = false) => {
    const input = {
      AUTH_PROVIDER: raw.enabled || forceEnabled ? 'ldap' : 'local',
      NODE_ENV: env.NODE_ENV,
      LDAP_ALLOW_INSECURE: env.LDAP_ALLOW_INSECURE,
      LDAP_START_TLS: String(raw.startTLS),
      LDAP_GROUP_ROLE_MAP: JSON.stringify(raw.roleMap),
      LDAP_LOCAL_USERS: raw.localUsers.join(','),
    };
    for (const [key, name] of Object.entries(envKeys)) input[name] = String(raw[key]);
    try {
      const config = readLdapConfig(input);
      if (config.enabled && raw.caPem) {
        const certificates = raw.caPem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
        if (
          !certificates?.length ||
          raw.caPem.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '').trim()
        )
          throw new Error('LDAP_CA_PEM');
        for (const certificate of certificates) new X509Certificate(certificate);
        config.tlsOptions.ca = certificates;
      }
      return config;
    } catch {
      throw bad(
        'LDAP ayarları geçersiz. Sunucu ve TLS ayarlarını, zorunlu alanları, sertifikayı, eşlemeleri ve zaman aşımlarını kontrol edin.',
      );
    }
  };
  const load = async () => {
    const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
    const raw = row ? decrypt(row.value) : environmentSettings(env, ldapConfig);
    // Retire former attributes without invalidating encrypted directory settings.
    delete raw.clearanceAttribute;
    delete raw.clearanceMap;
    return { row, raw, version: versionOf(row) };
  };
  const publicView = ({ raw, version }) => {
    const { bindPassword: _password, ...settings } = raw;
    return { enabled: raw.enabled, version, settings: { ...settings, hasBindPassword: Boolean(raw.bindPassword) } };
  };
  const prepare = async (body, { forceEnabled = false } = {}) => {
    const stored = await load();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('LDAP ayarları zorunludur.');
    if (body.version !== undefined && body.version !== stored.version)
      throw bad('LDAP ayarları başka bir yönetici tarafından değiştirildi. Ekranı yenileyin.', 409);
    const raw = { ...stored.raw };
    for (const [key, value] of Object.entries(body)) {
      if (['version', 'clearanceAttribute', 'clearanceMap'].includes(key)) continue;
      if (!Object.hasOwn(defaults, key)) throw bad('Desteklenmeyen LDAP ayarı.');
      if (['enabled', 'startTLS'].includes(key)) {
        if (typeof value !== 'boolean') throw bad('LDAP etkinlik veya TLS seçimi geçersiz.');
      } else if (key === 'roleMap') {
        if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 100)
          throw bad('LDAP grup eşlemesi geçersiz.');
      } else if (key === 'localUsers') {
        if (
          !Array.isArray(value) ||
          value.length > 100 ||
          value.some((v) => typeof v !== 'string' || !v.trim() || v.length > 128 || v.includes(','))
        )
          throw bad('Yerel kurtarma hesapları geçersiz.');
      } else if (['timeout', 'connectTimeout'].includes(key)) {
        if (!Number.isInteger(value) || value < 100 || value > 30000)
          throw bad('Zaman aşımı 100 ile 30000 ms arasında olmalıdır.');
      } else if (typeof value !== 'string' || value.length > (key === 'caPem' ? 64000 : 8192))
        throw bad('LDAP alanının tipi veya uzunluğu geçersiz.');
      // Empty means keep the current password; clearing a saved secret is never implicit.
      raw[key] = key === 'bindPassword' && !value ? stored.raw.bindPassword : value;
    }
    raw.localUsers = [...new Set(raw.localUsers.map((name) => name.trim()))];
    // AUTH-24 (Asama 5): kayitli bind parolasi YALNIZ kaydedildigi sunucuya
    // gonderilir. Sunucu adresi, bind DN, TLS secimi ya da CA degisirse parola
    // yeniden girilmelidir (aksi halde "test" ucu saklanan parolayi saldirganin
    // sectigi sunucuya iletirdi — pass-back).
    const reusesSecret = !(typeof body.bindPassword === 'string' && body.bindPassword) && stored.raw.bindPassword;
    if (reusesSecret && ['url', 'bindDn', 'startTLS', 'caPem'].some((k) => raw[k] !== stored.raw[k])) {
      throw bad('Sunucu, bind DN veya TLS ayarı değişti. Servis hesabı parolasını yeniden girin.');
    }
    const config = toConfig(raw, forceEnabled);
    if (config.enabled) {
      const roles = [...new Set([config.defaultRole, ...Object.values(config.roleMap)])];
      if ((await prisma.systemRole.count({ where: { key: { in: roles }, isActive: true } })) !== roles.length)
        throw bad('Varsayılan rol ve eşlenen roller aktif sistem rolleri olmalıdır.');
    }
    return { ...stored, raw, config };
  };
  const check = async (directory) => {
    try {
      await directory.testConnection();
    } catch {
      throw bad('LDAP bağlantısı doğrulanamadı. Sunucu, TLS ve servis hesabı ayarlarını kontrol edin.', 503);
    }
  };
  return {
    // Resolve once per login/refresh. Each request sees one immutable snapshot;
    // all backend instances read the same persisted configuration immediately.
    current: async () => {
      const loaded = await load();
      if (!loaded.row) return { config: ldapConfig, directory: ldapDirectory };
      try {
        const config = toConfig(loaded.raw);
        return { config, directory: directoryFactory(config) };
      } catch {
        throw bad('LDAP ayarları okunamadı.', 503);
      }
    },
    view: async () => publicView(await load()),
    // AUTH-25: kayitli (sifreli) ayari siler -> ortam degiskenlerindeki
    // yapilandirmaya donulur. Okunamayan (anahtari degismis) kaydi temizlemenin
    // API yolu; icerik cozulmeden silinir ve sistem denetimine yazilir.
    reset: async (actor, reason) => {
      const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
      if (!row) return { removed: false };
      let readable = true;
      try {
        decrypt(row.value);
      } catch {
        readable = false;
      }
      await prisma.$transaction(async (tx) => {
        await tx.systemSetting.deleteMany({ where: { key: KEY, value: row.value } });
        await tx.systemAuditLog.create({
          data: { userId: actor.id, action: 'admin.ldap.settings.reset', metadata: { readable, reason } },
        });
      });
      return { removed: true, readable };
    },
    test: async (body) => {
      if (!body || !Object.keys(body).length) {
        const loaded = await load();
        const { config, directory } = loaded.row
          ? { config: toConfig(loaded.raw), directory: directoryFactory(toConfig(loaded.raw)) }
          : { config: ldapConfig, directory: ldapDirectory };
        if (!config.enabled) throw bad('LDAP girişi etkin değil.');
        await check(directory);
      } else {
        const candidate = await prepare(body, { forceEnabled: true });
        await check(directoryFactory(candidate.config));
      }
    },
    save: async (body, actor) => {
      if (typeof body?.version !== 'string') throw bad('Ayar sürümü zorunludur. Ekranı yenileyin.');
      const candidate = await prepare(body);
      if (candidate.raw.enabled) {
        // Never strand the admin who is configuring LDAP from a local session.
        if (actor.authProvider === 'local')
          candidate.raw.localUsers = [...new Set([...candidate.raw.localUsers, actor.username])];
        const recovery = await prisma.user.count({
          where: {
            username: { in: candidate.raw.localUsers },
            authProvider: 'local',
            roleKey: 'admin',
            isActive: true,
            OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
          },
        });
        if (!recovery) throw bad('En az bir aktif yerel admin kurtarma hesabı seçin.');
        candidate.config = toConfig(candidate.raw);
        await check(directoryFactory(candidate.config));
      }
      const value = encrypt(candidate.raw);
      try {
        await prisma.$transaction(async (tx) => {
          if (!candidate.row) await tx.systemSetting.create({ data: { key: KEY, value } });
          else {
            const changed = await tx.systemSetting.updateMany({
              where: { key: KEY, value: candidate.row.value },
              data: { value },
            });
            if (changed.count !== 1) throw bad('LDAP ayarları değişti. Ekranı yenileyin.', 409);
          }
          await tx.systemAuditLog.create({
            data: {
              userId: actor.id,
              action: 'admin.ldap.settings.updated',
              metadata: {
                enabled: candidate.raw.enabled,
                fields: Object.keys(body).filter((key) => key !== 'version'),
              },
            },
          });
        });
      } catch (e) {
        if (e.code === 'P2002') throw bad('LDAP ayarları değişti. Ekranı yenileyin.', 409);
        throw e;
      }
      return publicView({ raw: candidate.raw, version: versionOf({ value }) });
    },
  };
}
