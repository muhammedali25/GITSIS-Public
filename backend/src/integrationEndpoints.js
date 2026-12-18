// ============================================================================
//  integrationEndpoints.js — Adim 11 (sozlesme 18 §3): kurulum duzeyinde dis sistem
//  uclari (yonetici). Varsayilan: hic uc yok = hicbir dis cagri yapilmaz.
//
//    GET    /api/admin/integrations              uc listesi (kimlik bilgisi ASLA donmez: hasCredential)
//    POST   /api/admin/integrations              { kind, name, baseUrl, credential?, allowHttp?, maxClearance?,
//                                                  caPem?, timeoutMs?, maxResponseBytes?, isActive?, reason }
//    PATCH  /api/admin/integrations/:id          { version, ...alanlar, reason }
//    DELETE /api/admin/integrations/:id          { reason }  (projeye bagliysa 409 ENDPOINT_IN_USE)
//    POST   /api/admin/integrations/:id/test     baglantiyi sina (TEK es zamanli cagri; kayitli ayarla)
//
//  Kimlik bilgisi (OpenProject API anahtari) AES-256-GCM ile sifrelenir; ek dogrulanmis veri
//  (AAD) = uc kimligi + tur + koken + allowHttp + CA ozeti. Boylece kayitli anahtar YALNIZ
//  kaydedildigi sunucu / guven ayari icin cozulebilir: koken, http izni ya da CA degisirse
//  anahtar yeniden girilmelidir (smtpSettings / ldapSettings kurali). Denetim (SystemAuditLog)
//  yalniz `credentialChanged: true` yazar.
// ============================================================================
import express from 'express';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, X509Certificate } from 'node:crypto';
import { createPrismaClient } from './db.js';
import { requireReason } from './reason.js';
import { logger } from './logger.js';
import { parseBaseUrl, integrationError } from './integrationHttp.js';

const prisma = createPrismaClient();
export const ENDPOINT_KINDS = ['openproject'];
const KEY_INFO = 'integration-endpoint-v1';

const bad = (message, status = 400, code, extra) =>
  Object.assign(new Error(message), { status, ...(code ? { code } : {}), ...(extra ? { extra } : {}) });

function intEnv(name, def, { min = 1, max = 5 } = {}) {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
}
/** Kurulum tavani (INTEGRATION_MAX_CLEARANCE, varsayilan 1). */
export const installationCeiling = () => intEnv('INTEGRATION_MAX_CLEARANCE', 1);
/** Etkin tavan = min(kurulum, uc). */
export const effectiveCeiling = (ep) => Math.min(installationCeiling(), Number(ep?.maxClearance) || 1);

// --- Sifreleme ------------------------------------------------------------------
export function encryptionKey(env = process.env) {
  const secret = env.INTEGRATION_SETTINGS_KEY || env.LDAP_SETTINGS_KEY || env.JWT_SECRET;
  if (!secret)
    throw Object.assign(
      new Error('Kimlik bilgisi şifreleme anahtarı yok (INTEGRATION_SETTINGS_KEY ya da JWT_SECRET).'),
      {
        status: 500,
        code: 'INTEGRATION_KEY_MISSING',
      },
    );
  return hkdfSync('sha256', secret, '', KEY_INFO, 32);
}
const caDigest = (pem) => (pem ? createHash('sha256').update(pem).digest('hex').slice(0, 32) : '');
/** AAD: kimlik bilgisinin baglandigi sunucu + guven ayarlari. */
export function credentialBinding(ep) {
  const origin = parseBaseUrl(ep.baseUrl, { allowHttp: ep.allowHttp }).origin;
  return Buffer.from(
    `${KEY_INFO}|${ep.id}|${ep.kind}|${origin}|${ep.allowHttp ? 'http' : 'https'}|${caDigest(ep.caPem)}`,
  );
}
export function sealCredential(ep, credential) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(credentialBinding(ep));
  const data = Buffer.concat([cipher.update(JSON.stringify({ v: 1, credential }), 'utf8'), cipher.final()]);
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  });
}
/** Kimlik bilgisini cozer; baska bir sunucu / guven ayarina tasinmissa null (kullanilmaz). */
export function openCredential(ep) {
  if (!ep?.secretEnc) return null;
  try {
    const s = JSON.parse(ep.secretEnc);
    const d = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(s.iv, 'base64'));
    d.setAAD(credentialBinding(ep));
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    const out = JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8'));
    return typeof out?.credential === 'string' ? out.credential : null;
  } catch {
    return null;
  }
}

// --- Dogrulama ------------------------------------------------------------------
function validateCa(pem) {
  if (!pem) return '';
  if (typeof pem !== 'string' || pem.length > 64000) throw bad('caPem PEM metni olmalı.', 400, 'INTEGRATION_CONFIG');
  const certs = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (!certs?.length) throw bad('CA sertifikası PEM olmalı.', 400, 'INTEGRATION_CONFIG');
  try {
    for (const c of certs) new X509Certificate(c);
  } catch {
    throw bad('CA sertifikası okunamadı.', 400, 'INTEGRATION_CONFIG');
  }
  return certs.join('\n');
}
const bool = (v, label) => {
  if (typeof v !== 'boolean') throw bad(`${label} true/false olmalı.`, 400, 'INTEGRATION_CONFIG');
  return v;
};
const intIn = (v, label, min, max) => {
  if (!Number.isInteger(v) || v < min || v > max)
    throw bad(`${label} ${min}-${max} arasında tam sayı olmalı.`, 400, 'INTEGRATION_CONFIG');
  return v;
};
const FIELDS = [
  'kind',
  'name',
  'baseUrl',
  'credential',
  'allowHttp',
  'maxClearance',
  'caPem',
  'timeoutMs',
  'maxResponseBytes',
  'isActive',
  'version',
  'reason',
];

function normalize(body, cur = null) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw bad('Uç ayarları zorunlu.', 400, 'INTEGRATION_CONFIG');
  for (const k of Object.keys(body))
    if (!FIELDS.includes(k)) throw bad(`Desteklenmeyen alan: ${k.slice(0, 40)}.`, 400, 'INTEGRATION_CONFIG');
  const out = {};
  if (!cur || body.kind !== undefined) {
    if (!ENDPOINT_KINDS.includes(body.kind))
      throw bad(`kind ${ENDPOINT_KINDS.join(' | ')} olmalı.`, 400, 'INTEGRATION_KIND');
    if (cur && body.kind !== cur.kind) throw bad('Uç türü değiştirilemez.', 400, 'INTEGRATION_KIND');
    out.kind = body.kind;
  }
  if (!cur || body.name !== undefined) {
    const n = typeof body.name === 'string' ? body.name.trim() : '';
    if (!n || n.length > 120) throw bad('name 1-120 karakter olmalı.', 400, 'INTEGRATION_CONFIG');
    out.name = n;
  }
  if (body.allowHttp !== undefined) out.allowHttp = bool(body.allowHttp, 'allowHttp');
  if (body.maxClearance !== undefined) out.maxClearance = intIn(body.maxClearance, 'maxClearance', 1, 5);
  if (body.timeoutMs !== undefined) out.timeoutMs = intIn(body.timeoutMs, 'timeoutMs', 1000, 120000);
  if (body.maxResponseBytes !== undefined)
    out.maxResponseBytes = intIn(body.maxResponseBytes, 'maxResponseBytes', 1024, 16 * 1024 * 1024);
  if (body.isActive !== undefined) out.isActive = bool(body.isActive, 'isActive');
  if (body.caPem !== undefined) out.caPem = validateCa(body.caPem === null ? '' : body.caPem);
  if (!cur || body.baseUrl !== undefined) {
    const allowHttp = out.allowHttp ?? cur?.allowHttp ?? false;
    out.baseUrl = parseBaseUrl(body.baseUrl, { allowHttp }).href;
  } else if (out.allowHttp === false && cur) parseBaseUrl(cur.baseUrl, { allowHttp: false });
  if (body.credential !== undefined) {
    if (typeof body.credential !== 'string' || body.credential.length > 4096)
      throw bad('credential metin olmalı.', 400, 'INTEGRATION_CONFIG');
  }
  return out;
}

export function endpointView(ep, extra = {}) {
  return {
    id: ep.id,
    kind: ep.kind,
    name: ep.name,
    baseUrl: ep.baseUrl,
    allowHttp: ep.allowHttp,
    maxClearance: ep.maxClearance,
    effectiveMaxClearance: effectiveCeiling(ep),
    hasCaPem: Boolean(ep.caPem),
    timeoutMs: ep.timeoutMs,
    maxResponseBytes: ep.maxResponseBytes,
    isActive: ep.isActive,
    hasCredential: Boolean(ep.secretEnc),
    version: ep.version,
    lastTestAt: ep.lastTestAt,
    lastTestOk: ep.lastTestOk,
    createdAt: ep.createdAt,
    updatedAt: ep.updatedAt,
    ...extra,
  };
}

async function activeAdmin(req) {
  const user = await prisma.user.findUnique({ where: { id: req.auth?.userId } });
  const role = await prisma.systemRole.findUnique({ where: { key: 'admin' } });
  if (!user?.isActive || user.roleKey !== 'admin' || role?.isActive === false)
    throw bad('Bu alan yalnızca aktif Admin hesabına açıktır.', 403, 'PERMISSION_DENIED');
  return user;
}
const reasonOf = (req) => {
  try {
    return requireReason(req, { label: 'Gerekçe' });
  } catch (e) {
    throw bad(e.message, 400, 'REASON_REQUIRED');
  }
};

export function fail(res, e) {
  if (e?.code === 'P2002')
    return res.status(409).json({ error: 'Bu adla bir uç zaten var.', code: 'UNIQUE_VIOLATION' });
  // Tur 2 (A2-6): Prisma hatalari (Pxxxx) ham metinle donmez (chainCommon.fail ile ayni).
  if (e?.code === 'P2025') return res.status(404).json({ error: 'Kayıt bulunamadı.', code: 'NOT_FOUND' });
  if (e?.code === 'P2003')
    return res.status(409).json({ error: 'Kayıt başka bir kayda bağlı.', code: 'FOREIGN_KEY_VIOLATION' });
  const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
  // Yalniz bilincli (status + kod tasiyan, Prisma disi) 5xx hatalarin iletisi gosterilir (INTEGRATION_*).
  const deliberate = Number.isInteger(e?.status) && typeof e?.code === 'string' && !/^P\d{4}$/.test(e.code);
  if (status >= 500 && !deliberate) {
    logger.error('integration.admin_error', { err: e });
    return res.status(500).json({ error: 'Sunucu hatası.' });
  }
  return res.status(status).json({
    error: e.message,
    ...(e.code ? { code: e.code } : {}),
    ...(e.extra && typeof e.extra === 'object' ? e.extra : {}),
  });
}
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => fail(res, e));

/** Bir ucu sinar (adaptor uzerinden); sonucu kaydeder. */
export async function testEndpoint(ep, adapters) {
  const adapter = adapters[ep.kind];
  if (!adapter) throw integrationError('INTEGRATION_KIND', 400, 'Bu uç türü için bağlayıcı yok.');
  const credential = openCredential(ep);
  if (ep.secretEnc && !credential)
    throw integrationError(
      'INTEGRATION_CREDENTIAL_UNREADABLE',
      409,
      'Kayıtlı kimlik bilgisi bu uç için çözülemedi; yeniden girin.',
    );
  let result;
  try {
    result = await adapter.test(ep, credential);
  } finally {
    await prisma.integrationEndpoint
      .update({ where: { id: ep.id }, data: { lastTestAt: new Date(), lastTestOk: Boolean(result?.ok) } })
      .catch(() => {});
  }
  return result;
}

export function integrationAdminRouter({ adapters, writeLimiter } = {}) {
  const r = express.Router();
  const limited = writeLimiter ? [writeLimiter] : [];
  r.get(
    '/',
    wrap(async (req, res) => {
      await activeAdmin(req);
      const rows = await prisma.integrationEndpoint.findMany({ orderBy: { name: 'asc' } });
      const [bindings, jobs] = await Promise.all([
        prisma.integrationBinding.groupBy({ by: ['endpointId'], _count: { _all: true } }),
        // Kuyruk sayaclari (icerik yok); yonetici HTTP kapsaminda kendi seviyesiyle sayar.
        prisma.integrationJob.groupBy({ by: ['endpointId', 'status'], _count: { _all: true } }),
      ]);
      const bOf = new Map(bindings.map((b) => [b.endpointId, b._count._all]));
      res.set('Cache-Control', 'no-store').json({
        installationMaxClearance: installationCeiling(),
        disabled: ['1', 'true', 'yes', 'on'].includes(String(process.env.INTEGRATIONS_DISABLED || '').toLowerCase()),
        data: rows.map((ep) =>
          endpointView(ep, {
            bindings: bOf.get(ep.id) || 0,
            jobs: Object.fromEntries(jobs.filter((j) => j.endpointId === ep.id).map((j) => [j.status, j._count._all])),
          }),
        ),
      });
    }),
  );
  r.post(
    '/',
    ...limited,
    wrap(async (req, res) => {
      const actor = await activeAdmin(req);
      const reason = reasonOf(req);
      const b = req.body || {};
      const data = normalize(b);
      const out = await prisma.$transaction(async (tx) => {
        let ep = await tx.integrationEndpoint.create({ data: { ...data, createdBy: actor.id } });
        if (b.credential) {
          ep = await tx.integrationEndpoint.update({
            where: { id: ep.id },
            data: { secretEnc: sealCredential(ep, b.credential) },
          });
        }
        await tx.systemAuditLog.create({
          data: {
            userId: actor.id,
            action: 'admin.integration.created',
            metadata: {
              endpointId: ep.id,
              kind: ep.kind,
              name: ep.name,
              origin: parseBaseUrl(ep.baseUrl, { allowHttp: ep.allowHttp }).origin,
              credentialChanged: Boolean(b.credential),
              reason,
            },
          },
        });
        return ep;
      });
      res.status(201).set('Cache-Control', 'no-store').json(endpointView(out));
    }),
  );
  r.patch(
    '/:id',
    ...limited,
    wrap(async (req, res) => {
      const actor = await activeAdmin(req);
      const reason = reasonOf(req);
      const b = req.body || {};
      const cur = await prisma.integrationEndpoint.findUnique({ where: { id: String(req.params.id) } });
      if (!cur) throw bad('Uç bulunamadı.', 404, 'NOT_FOUND');
      if (!Number.isInteger(b.version)) throw bad('version zorunlu. Ekranı yenileyin.', 400, 'INTEGRATION_CONFIG');
      if (b.version !== cur.version)
        throw Object.assign(bad('Uç başka bir yönetici tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
          extra: { currentVersion: cur.version },
        });
      const data = normalize(b, cur);
      const next = { ...cur, ...data };
      let secretEnc;
      if (typeof b.credential === 'string' && b.credential) secretEnc = sealCredential(next, b.credential);
      else if (b.credential === '' || b.credential === null) secretEnc = null;
      else if (cur.secretEnc) {
        // Koken / http izni / CA degisti: kayitli anahtar yeni sunucuya TASINMAZ.
        const moved = credentialBinding(cur).toString() !== credentialBinding(next).toString();
        if (moved)
          throw bad(
            'Sunucu adresi, http izni ya da CA değişti; kimlik bilgisini yeniden girin.',
            400,
            'INTEGRATION_CREDENTIAL_REQUIRED',
          );
      }
      const out = await prisma.$transaction(async (tx) => {
        const changed = await tx.integrationEndpoint.updateMany({
          where: { id: cur.id, version: cur.version },
          data: { ...data, ...(secretEnc !== undefined ? { secretEnc } : {}), version: { increment: 1 } },
        });
        if (changed.count !== 1) throw bad('Uç değişti. Ekranı yenileyin.', 409, 'VERSION_CONFLICT');
        await tx.systemAuditLog.create({
          data: {
            userId: actor.id,
            action: 'admin.integration.updated',
            metadata: {
              endpointId: cur.id,
              fields: Object.keys(b).filter((k) => !['version', 'reason', 'credential'].includes(k)),
              credentialChanged: secretEnc !== undefined,
              reason,
            },
          },
        });
        return tx.integrationEndpoint.findUnique({ where: { id: cur.id } });
      });
      res.set('Cache-Control', 'no-store').json(endpointView(out));
    }),
  );
  r.delete(
    '/:id',
    ...limited,
    wrap(async (req, res) => {
      const actor = await activeAdmin(req);
      const reason = reasonOf(req);
      const cur = await prisma.integrationEndpoint.findUnique({ where: { id: String(req.params.id) } });
      if (!cur) throw bad('Uç bulunamadı.', 404, 'NOT_FOUND');
      const used = await prisma.integrationBinding.count({ where: { endpointId: cur.id } });
      if (used)
        throw bad('Uç projelere bağlı; önce bağlamaları kaldırın ya da ucu pasifleştirin.', 409, 'ENDPOINT_IN_USE', {
          bindings: used,
        });
      await prisma.$transaction([
        prisma.integrationEndpoint.delete({ where: { id: cur.id } }),
        prisma.systemAuditLog.create({
          data: {
            userId: actor.id,
            action: 'admin.integration.deleted',
            metadata: { endpointId: cur.id, kind: cur.kind, name: cur.name, reason },
          },
        }),
      ]);
      res.json({ ok: true });
    }),
  );
  r.post(
    '/:id/test',
    ...limited,
    wrap(async (req, res) => {
      const actor = await activeAdmin(req);
      const ep = await prisma.integrationEndpoint.findUnique({ where: { id: String(req.params.id) } });
      if (!ep) throw bad('Uç bulunamadı.', 404, 'NOT_FOUND');
      let result;
      try {
        result = await testEndpoint(ep, adapters);
      } catch (e) {
        await prisma.systemAuditLog.create({
          data: {
            userId: actor.id,
            action: 'admin.integration.tested',
            metadata: { endpointId: ep.id, ok: false, code: e.code || null },
          },
        });
        throw e;
      }
      await prisma.systemAuditLog.create({
        data: { userId: actor.id, action: 'admin.integration.tested', metadata: { endpointId: ep.id, ok: true } },
      });
      res.set('Cache-Control', 'no-store').json(result);
    }),
  );
  return r;
}
