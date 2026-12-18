// ============================================================================
//  integrationHttp.js — Adim 11 (sozlesme 18 §2): dis sistem baglantilarinin TEK
//  giden HTTP(S) yolu. Kapali ag kurali (degismez 25) burada DENETIMLI genisler:
//
//   - Cagri YALNIZ yoneticinin tanimladigi ucun koken'ine (sema + host + port) gider;
//     yol uc taban yolunun altinda kalmak zorundadir ("//kotu.host", "..", mutlak URL
//     ile kacis reddedilir).
//   - Sema https; http yalniz uc icin acikca `allowHttp` verilmisse.
//   - TLS dogrulamasi KAPATILAMAZ (rejectUnauthorized daima true); istege bagli kurum CA'si
//     sistem kokleriyle birlikte guvenilir sayilir.
//   - Yonlendirme (3xx) IZLENMEZ: INTEGRATION_REDIRECT.
//   - Ad cozumlemesi denetlenir ve baglanti denetlenen adrese yapilir (DNS yeniden
//     baglama korumasi): link-local / bulut metadata (169.254.0.0/16, fe80::/10,
//     fd00:ec2::254, 100.100.100.200), 0.0.0.0/8, cok noktaya yayin, ayrilmis aralik ve
//     (INTEGRATION_ALLOW_LOOPBACK acik degilse) geri dongu adresleri reddedilir.
//   - Zaman asimi (uc basina) ve yanit boyutu siniri.
//   - Kimlik bilgisi yalniz bu fonksiyona `secretHeader` olarak gelir, yalniz bu ucun
//     kokenine gider; hata iletilerinde / gunlukte baslik ya da govde YOKTUR.
//   - INTEGRATIONS_DISABLED=true: hicbir giden cagri yapilmaz (acil kapatma).
// ============================================================================
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import dns from 'node:dns';

export const err = (status, code, message, extra) =>
  Object.assign(new Error(message), { status, code, ...(extra ? { extra } : {}) });

const MESSAGES = {
  INTEGRATIONS_DISABLED: 'Dış sistem bağlantıları bu kurulumda kapalı.',
  INTEGRATION_URL_INVALID: 'Uç adresi geçersiz.',
  INTEGRATION_SCHEME_FORBIDDEN: 'Uç adresi https olmalı (http yalnız yönetici açıkça izin verirse).',
  INTEGRATION_ADDRESS_BLOCKED:
    'Uç adresi izin verilmeyen bir ağ adresine çözülüyor (link-local / metadata / geri döngü).',
  INTEGRATION_HOST_MISMATCH: 'İstek tanımlı ucun dışına çıkamaz.',
  INTEGRATION_DNS: 'Uç sunucu adı çözülemedi.',
  INTEGRATION_TIMEOUT: 'Dış sistem zamanında yanıt vermedi.',
  INTEGRATION_UNREACHABLE: 'Dış sisteme ulaşılamadı.',
  INTEGRATION_TLS: 'Dış sistemin TLS sertifikası doğrulanamadı.',
  INTEGRATION_REDIRECT: 'Dış sistem yönlendirme döndü; yönlendirmeler izlenmez.',
  INTEGRATION_RESPONSE_TOO_LARGE: 'Dış sistemin yanıtı izin verilen boyutu aşıyor.',
};
export const integrationError = (code, status = 502, message) => err(status, code, message || MESSAGES[code] || code);

const truthy = (v) =>
  ['1', 'true', 'yes', 'on'].includes(
    String(v ?? '')
      .trim()
      .toLowerCase(),
  );
export const integrationsDisabled = (env = process.env) => truthy(env.INTEGRATIONS_DISABLED);
export const loopbackAllowed = (env = process.env) => truthy(env.INTEGRATION_ALLOW_LOOPBACK);

// --- Adres denetimi -----------------------------------------------------------
function ipv4ToInt(ip) {
  return ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}
const inV4 = (ip, cidr) => {
  const [base, bits] = cidr.split('/');
  const mask = Number(bits) === 0 ? 0 : (0xffffffff << (32 - Number(bits))) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
};
const V4_BLOCKED = [
  '0.0.0.0/8',
  '169.254.0.0/16', // link-local + bulut metadata (169.254.169.254)
  '100.100.100.200/32', // Alibaba metadata
  '192.0.0.0/24', // IETF protokol atamalari (192.0.0.192 Oracle metadata)
  '224.0.0.0/4', // cok noktaya yayin
  '240.0.0.0/4', // ayrilmis + 255.255.255.255
];
const V4_LOOPBACK = '127.0.0.0/8';

function expandV6(ip) {
  let s = ip.toLowerCase().split('%')[0];
  if (s.includes('.')) {
    const v4 = s.slice(s.lastIndexOf(':') + 1);
    const n = ipv4ToInt(v4);
    s = `${s.slice(0, s.lastIndexOf(':') + 1)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...fill, ...t].map((x) => parseInt(x || '0', 16));
}

/** Adres neden reddedilir? null = izinli. */
export function blockedAddressReason(address, { allowLoopback = loopbackAllowed() } = {}) {
  const fam = net.isIP(address);
  if (fam === 4) {
    if (V4_BLOCKED.some((c) => inV4(address, c))) return 'blocked';
    if (inV4(address, V4_LOOPBACK)) return allowLoopback ? null : 'loopback';
    return null;
  }
  if (fam === 6) {
    const w = expandV6(address);
    const v4 = `${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`;
    const zero = (a, b) => w.slice(a, b).every((x) => x === 0);
    // IPv4 eslemli (::ffff:a.b.c.d — ::ffff:0.0.0.0 dahil, HER ZAMAN), SIIT (::ffff:0:a.b.c.d)
    // ve NAT64 (64:ff9b::a.b.c.d): gomulu IPv4 adresine gore denetlenir.
    if (zero(0, 5) && w[5] === 0xffff) return blockedAddressReason(v4, { allowLoopback });
    if (zero(0, 4) && w[4] === 0xffff && w[5] === 0) return blockedAddressReason(v4, { allowLoopback });
    if (w[0] === 0x64 && w[1] === 0xff9b && zero(2, 6)) return blockedAddressReason(v4, { allowLoopback });
    // NAT64 yerel kullanim (64:ff9b:1::/48, RFC 8215): gomulu IPv4'un yeri onek uzunluguna
    // bagli, bilinemez -> her zaman reddedilir. Teredo (2001:0::/32) istemci adresini
    // gizler -> reddedilir. 6to4 (2002:a.b.c.d::/16): gomulu IPv4 adresine gore denetlenir.
    if (w[0] === 0x64 && w[1] === 0xff9b && w[2] === 1) return 'blocked';
    if (w[0] === 0x2001 && w[1] === 0) return 'blocked';
    if (w[0] === 0x2002) {
      const e4 = `${w[1] >> 8}.${w[1] & 255}.${w[2] >> 8}.${w[2] & 255}`;
      const r = blockedAddressReason(e4, { allowLoopback });
      if (r) return r;
    }
    // IPv4 uyumlu (::a.b.c.d; :: ve ::1 asagida ayrica): ic IPv4 adresine gore.
    if (zero(0, 6) && (w[6] || w[7]) && !(w[6] === 0 && w[7] === 1)) return blockedAddressReason(v4, { allowLoopback });
    if (w.every((x) => x === 0)) return 'blocked'; // ::
    if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return allowLoopback ? null : 'loopback'; // ::1
    if ((w[0] & 0xffc0) === 0xfe80) return 'blocked'; // link-local
    if ((w[0] & 0xff00) === 0xff00) return 'blocked'; // multicast
    if (w[0] === 0xfd00 && w[1] === 0x0ec2 && w.slice(2, 7).every((x) => x === 0) && w[7] === 0x254) return 'blocked'; // AWS IPv6 metadata
    return null;
  }
  return 'invalid';
}

const HOSTNAME_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.?$/i;

/** Taban URL'yi dogrular ve normal bicimini doner (yonetici kaydi + her cagri). */
export function parseBaseUrl(raw, { allowHttp = false } = {}) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw integrationError('INTEGRATION_URL_INVALID', 400);
  }
  if (u.username || u.password || u.search || u.hash) throw integrationError('INTEGRATION_URL_INVALID', 400);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && allowHttp))
    throw integrationError('INTEGRATION_SCHEME_FORBIDDEN', 400);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host || (!net.isIP(host) && !HOSTNAME_RE.test(host))) throw integrationError('INTEGRATION_URL_INVALID', 400);
  if (net.isIP(host) && blockedAddressReason(host)) throw integrationError('INTEGRATION_ADDRESS_BLOCKED', 400);
  if (!net.isIP(host) && /^localhost\.?$/i.test(host) && !loopbackAllowed())
    throw integrationError('INTEGRATION_ADDRESS_BLOCKED', 400);
  const basePath = u.pathname.replace(/\/+$/, '');
  return {
    origin: u.origin,
    protocol: u.protocol,
    host,
    port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80),
    basePath,
    href: `${u.origin}${basePath}`,
  };
}

/** Ucun kokenine ve taban yoluna bagli hedef URL (disari kacis yok). */
export function targetUrl(base, path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /\\|[\r\n]/.test(path))
    throw integrationError('INTEGRATION_HOST_MISMATCH', 400);
  const u = new URL(`${base.origin}${base.basePath}${path}`);
  if (u.origin !== base.origin || !(u.pathname === base.basePath || u.pathname.startsWith(`${base.basePath}/`)))
    throw integrationError('INTEGRATION_HOST_MISMATCH', 400);
  return u;
}

/** Denetimli ad cozumleyici (net.connect `lookup` secenegi). */
export function guardedLookup({ resolver = dns.lookup, allowLoopback = loopbackAllowed() } = {}) {
  return (hostname, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    resolver(hostname, { all: true }, (e, addresses) => {
      if (e) return cb(Object.assign(new Error('dns'), { code: 'INTEGRATION_DNS' }));
      const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: net.isIP(addresses) }];
      if (!list.length) return cb(Object.assign(new Error('dns'), { code: 'INTEGRATION_DNS' }));
      // Tek bir adres bile yasakliysa reddedilir (karisik yanitla atlatma olmaz).
      if (list.some((a) => blockedAddressReason(a.address, { allowLoopback })))
        return cb(Object.assign(new Error('blocked'), { code: 'INTEGRATION_ADDRESS_BLOCKED' }));
      const pick = list[0];
      if (options?.all) return cb(null, [pick]);
      return cb(null, pick.address, pick.family);
    });
  };
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_UNTRUSTED',
]);

/**
 * Tek giden istek.
 * @param {object} ep { baseUrl, allowHttp, caPem, timeoutMs, maxResponseBytes }
 * @param {object} req { method, path, headers, body (string|Buffer|object), secretHeader: { name, value }, responseType }
 * @returns {Promise<{ status:number, headers:object, text:string, json:any } | { status:number, headers:object, buffer:Buffer }>}
 */
export function integrationRequest(
  ep,
  { method = 'GET', path, headers = {}, body, secretHeader, responseType } = {},
  opts = {},
) {
  if (integrationsDisabled()) return Promise.reject(integrationError('INTEGRATIONS_DISABLED', 503));
  let base;
  let url;
  try {
    base = parseBaseUrl(ep.baseUrl, { allowHttp: ep.allowHttp });
    url = targetUrl(base, path);
  } catch (e) {
    return Promise.reject(e);
  }
  const timeoutMs = Math.min(Math.max(Number(ep.timeoutMs) || 15000, 200), 120000);
  const ceiling = (responseType === 'buffer' ? 20 : 16) * 1024 * 1024;
  const maxBytes = Math.min(Math.max(Number(ep.maxResponseBytes) || 2 * 1024 * 1024, 1024), ceiling);
  let payload = body;
  const h = { Accept: 'application/hal+json, application/json', 'User-Agent': 'GITSIS-Integration/1', ...headers };
  if (payload !== undefined && payload !== null && typeof payload === 'object' && !Buffer.isBuffer(payload)) {
    payload = JSON.stringify(payload);
    h['Content-Type'] = h['Content-Type'] || 'application/json';
  }
  if (payload !== undefined && payload !== null) h['Content-Length'] = Buffer.byteLength(payload);
  if (secretHeader?.name && secretHeader?.value) h[secretHeader.name] = secretHeader.value;
  const isHttps = base.protocol === 'https:';
  const lib = isHttps ? https : http;
  const options = {
    method,
    host: base.host,
    port: base.port,
    path: `${url.pathname}${url.search}`,
    headers: h,
    agent: false,
    lookup: guardedLookup({ resolver: opts.resolver }),
    ...(isHttps
      ? {
          servername: net.isIP(base.host) ? undefined : base.host,
          rejectUnauthorized: true,
          ...(ep.caPem ? { ca: [...tls.rootCertificates, ep.caPem] } : {}),
        }
      : {}),
  };
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(v);
    };
    const r = lib.request(options, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) {
        res.resume();
        r.destroy();
        return finish(reject, integrationError('INTEGRATION_REDIRECT', 502));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > maxBytes) {
          r.destroy();
          return finish(reject, integrationError('INTEGRATION_RESPONSE_TOO_LARGE', 502));
        }
        chunks.push(c);
      });
      res.on('end', () => {
        if (done) return;
        const buffer = Buffer.concat(chunks, total);
        if (responseType === 'buffer') {
          return finish(resolve, { status: res.statusCode, headers: res.headers, buffer });
        }
        const text = buffer.toString('utf8');
        let json;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        finish(resolve, { status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', () => finish(reject, integrationError('INTEGRATION_UNREACHABLE')));
    });
    const timer = setTimeout(() => {
      r.destroy();
      finish(reject, integrationError('INTEGRATION_TIMEOUT', 504));
    }, timeoutMs);
    r.on('error', (e) => {
      const code = e?.code;
      if (code === 'INTEGRATION_ADDRESS_BLOCKED' || code === 'INTEGRATION_DNS')
        return finish(reject, integrationError(code, code === 'INTEGRATION_DNS' ? 502 : 400));
      if (TLS_CODES.has(code) || /certificate|SSL|TLS/i.test(String(e?.message || '')))
        return finish(reject, integrationError('INTEGRATION_TLS'));
      return finish(reject, integrationError('INTEGRATION_UNREACHABLE'));
    });
    if (payload !== undefined && payload !== null) r.write(payload);
    r.end();
  });
}
