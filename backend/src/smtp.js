// ============================================================================
//  smtp.js — Faz 2 (IP-2.3, Karar 6): bagimliliksiz, en kucuk ESMTP istemcisi.
//  Yalniz Node `net` / `tls`. Kapali ag: YALNIZ yapilandirilmis sunucuya
//  baglanir (alicinin alan adina gore MX araması YAPILMAZ, baska hicbir dis
//  baglanti acilmaz).
//
//  Akis: 220 karsilama -> EHLO -> (STARTTLS -> 220 -> TLS -> EHLO) ->
//        (AUTH PLAIN | AUTH LOGIN) -> MAIL FROM -> RCPT TO -> DATA -> . -> QUIT
//  Guvenlik:
//   - security 'tls'      : baglantinin kendisi TLS (genelde 465).
//   - security 'starttls' : sunucu STARTTLS sunmazsa HATA (duz metne DUSULMEZ).
//   - security 'none'     : duz baglanti; kimlik bilgisi yalniz
//                           allowInsecureAuth=true ise gonderilir.
//   - Sertifika dogrulamasi varsayilan acik; ic CA PEM ile verilebilir.
//  Ileti: UTF-8 basliklar (RFC 2047 B), multipart/alternative (text + html),
//  govdeler base64 (satir uzunlugu/8bit sorunu yok), satir basi nokta kacisi.
// ============================================================================
import net from 'node:net';
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';

export const SMTP_SECURITY = ['starttls', 'tls', 'none'];

const smtpError = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

const ADDRESS_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
/** Basit, baslik enjeksiyonuna kapali e-posta adresi denetimi (ASCII). */
export function isValidAddress(addr) {
  return typeof addr === 'string' && addr.length <= 254 && ADDRESS_RE.test(addr);
}

/** RFC 2047 encoded-word (gerekirse). */
export function encodeHeader(value) {
  const v = String(value ?? '').replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  const words = [];
  let chunk = '';
  for (const ch of v) {
    if (Buffer.byteLength(chunk + ch, 'utf8') > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}

const b64lines = (text) =>
  Buffer.from(String(text ?? ''), 'utf8')
    .toString('base64')
    .replace(/.{1,76}/g, '$&\r\n');

/** RFC 5322 ileti metni (CRLF). */
export function buildMessage({ from, to, subject, text, html, date = new Date(), messageId }) {
  const boundary = `=_gitsis_${randomUUID().replace(/-/g, '')}`;
  const domain = String(from).split('@')[1] || 'localhost';
  const headers = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${date.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${messageId || randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const parts = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64lines(text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64lines(html || ''),
    `--${boundary}--`,
    '',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
}

/** DATA govdesi: satir basindaki noktalar ikilenir, CRLF normallesir. */
export function dotStuff(message) {
  return String(message)
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

/** Satir tabanli SMTP yanit okuyucu. */
class Conversation {
  constructor(socket, timeoutMs) {
    this.timeoutMs = timeoutMs;
    this.buffer = '';
    this.waiters = [];
    this.lines = [];
    this.error = null;
    this.attach(socket);
  }

  attach(socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (d) => {
      this.buffer += d;
      let i;
      while ((i = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, i).replace(/\r$/, '');
        this.buffer = this.buffer.slice(i + 1);
        this.lines.push(line);
      }
      this.flush();
    });
    const onErr = (e) => {
      this.error = e || smtpError('SMTP bağlantısı kapandı.', 'SMTP_CONNECTION_CLOSED');
      this.flush();
    };
    socket.on('error', onErr);
    socket.on('close', () => onErr(this.error));
  }

  detach() {
    this.socket.removeAllListeners('data');
    this.socket.removeAllListeners('error');
    this.socket.removeAllListeners('close');
    // Ayrilmis sokette gec gelen hata sureci dusurmesin.
    this.socket.on('error', () => {});
  }

  flush() {
    while (this.waiters.length) {
      const w = this.waiters[0];
      const end = this.lines.findIndex((l) => /^\d{3} /.test(l) || /^\d{3}$/.test(l));
      if (end >= 0) {
        const block = this.lines.splice(0, end + 1);
        this.waiters.shift();
        clearTimeout(w.timer);
        w.resolve({ code: Number(block[block.length - 1].slice(0, 3)), lines: block.map((l) => l.slice(4)) });
        continue;
      }
      if (this.error) {
        this.waiters.shift();
        clearTimeout(w.timer);
        w.reject(this.error);
        continue;
      }
      break;
    }
  }

  read() {
    return new Promise((resolve, reject) => {
      const w = { resolve, reject };
      w.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(w);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(smtpError('SMTP sunucusu zamanında yanıt vermedi.', 'SMTP_TIMEOUT'));
      }, this.timeoutMs);
      this.waiters.push(w);
      this.flush();
    });
  }

  async command(line, expect, { secret = false } = {}) {
    this.socket.write(`${line}\r\n`);
    const res = await this.read();
    const ok = Array.isArray(expect) ? expect.includes(res.code) : res.code === expect;
    if (!ok) {
      const verb = secret ? line.split(' ').slice(0, 2).join(' ') : line.split(' ')[0];
      throw smtpError(`SMTP ${verb} reddedildi: ${res.code} ${res.lines.join(' ').slice(0, 200)}`, 'SMTP_REJECTED', {
        smtpCode: res.code,
        permanent: res.code >= 500,
      });
    }
    return res;
  }
}

function connect(cfg) {
  return new Promise((resolve, reject) => {
    const opts = { host: cfg.host, port: cfg.port };
    let socket;
    const onError = (e) => reject(smtpError(`SMTP sunucusuna bağlanılamadı: ${e.code || e.message}`, 'SMTP_CONNECT'));
    if (cfg.security === 'tls') {
      socket = tls.connect({ ...opts, ...tlsOptions(cfg) }, () => resolve(socket));
    } else {
      socket = net.connect(opts, () => resolve(socket));
    }
    socket.once('error', onError);
    socket.setTimeout(cfg.timeoutMs, () =>
      socket.destroy(smtpError('SMTP bağlantısı zaman aşımına uğradı.', 'SMTP_TIMEOUT')),
    );
  });
}

function tlsOptions(cfg) {
  return {
    servername: net.isIP(cfg.host) ? undefined : cfg.host,
    rejectUnauthorized: cfg.rejectUnauthorized !== false,
    ...(cfg.caPem ? { ca: cfg.caPem } : {}),
    minVersion: 'TLSv1.2',
  };
}

function upgrade(socket, cfg) {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ socket, ...tlsOptions(cfg) }, () => resolve(secure));
    secure.once('error', (e) =>
      reject(smtpError(`STARTTLS el sıkışması başarısız: ${e.code || e.message}`, 'SMTP_TLS')),
    );
  });
}

const capabilities = (res) => new Set(res.lines.slice(1).map((l) => l.split(' ')[0].toUpperCase()));
const authMechs = (res) => {
  const line = res.lines.find((l) => /^AUTH[ =]/i.test(l));
  return new Set(line ? line.slice(5).toUpperCase().split(/\s+/) : []);
};

/**
 * Tek ileti gonderir.
 * @param {{host:string, port:number, security:'starttls'|'tls'|'none', username?:string, password?:string,
 *          from:string, heloName?:string, caPem?:string, rejectUnauthorized?:boolean,
 *          allowInsecureAuth?:boolean, timeoutMs?:number}} config
 * @param {{to:string, subject:string, text:string, html?:string}} mail
 */
export async function sendMail(config, mail) {
  const cfg = { timeoutMs: 15000, ...config };
  if (!cfg.host) throw smtpError('SMTP sunucusu yapılandırılmamış.', 'SMTP_DISABLED');
  if (!SMTP_SECURITY.includes(cfg.security)) throw smtpError('SMTP güvenlik kipi geçersiz.', 'SMTP_CONFIG');
  if (!isValidAddress(cfg.from)) throw smtpError('Gönderen adresi geçersiz.', 'SMTP_CONFIG', { permanent: true });
  if (!isValidAddress(mail.to)) throw smtpError('Alıcı adresi geçersiz.', 'SMTP_ADDRESS', { permanent: true });
  const wantsAuth = Boolean(cfg.username);
  if (wantsAuth && cfg.security === 'none' && !cfg.allowInsecureAuth)
    throw smtpError('Kimlik bilgisi şifresiz bağlantıda gönderilmez. TLS veya STARTTLS seçin.', 'SMTP_CONFIG', {
      permanent: true,
    });
  const helo = (cfg.heloName || 'gitsis.local').replace(/[^A-Za-z0-9.-]/g, '') || 'gitsis.local';
  let socket = await connect(cfg);
  const conv = new Conversation(socket, cfg.timeoutMs);
  try {
    const greet = await conv.read();
    if (greet.code !== 220) throw smtpError(`SMTP karşılaması reddedildi: ${greet.code}`, 'SMTP_REJECTED');
    let ehlo = await conv.command(`EHLO ${helo}`, 250);
    if (cfg.security === 'starttls') {
      if (!capabilities(ehlo).has('STARTTLS'))
        throw smtpError('Sunucu STARTTLS sunmuyor. Şifresiz bağlantıya geçilemez.', 'SMTP_STARTTLS_UNAVAILABLE');
      await conv.command('STARTTLS', 220);
      conv.detach();
      socket = await upgrade(socket, cfg);
      conv.attach(socket);
      ehlo = await conv.command(`EHLO ${helo}`, 250);
    }
    if (wantsAuth) {
      const mechs = authMechs(ehlo);
      if (mechs.has('PLAIN') || !mechs.has('LOGIN')) {
        const token = Buffer.from(`\u0000${cfg.username}\u0000${cfg.password || ''}`, 'utf8').toString('base64');
        await conv.command(`AUTH PLAIN ${token}`, 235, { secret: true });
      } else {
        await conv.command('AUTH LOGIN', 334);
        await conv.command(Buffer.from(cfg.username, 'utf8').toString('base64'), 334, { secret: true });
        await conv.command(Buffer.from(cfg.password || '', 'utf8').toString('base64'), 235, { secret: true });
      }
    }
    await conv.command(`MAIL FROM:<${cfg.from}>`, 250);
    await conv.command(`RCPT TO:<${mail.to}>`, [250, 251]);
    await conv.command('DATA', 354);
    const message = buildMessage({
      from: cfg.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
    const res = await conv.command(`${dotStuff(message)}\r\n.`, 250);
    try {
      await conv.command('QUIT', 221);
    } catch {
      /* QUIT yaniti onemsiz */
    }
    return { ok: true, response: res.lines.join(' ').slice(0, 200) };
  } finally {
    conv.detach();
    socket.destroy();
  }
}

// Sistem durumu sayfası: yalnız yapılandırılmış iç SMTP / LDAP ucuna kısa TCP yoklaması.
export function probeTcp(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    if (!host || !port) return resolve(false);
    const socket = net.connect({ host, port: Number(port) });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}
