// ============================================================================
//  ocrProvider.js — Faz 1 (Karar 2 + 6): taranmis musteri belgeleri icin
//  CEVRIMDISI OCR. Tamamen ana makinede (kapali ag, internet YOK):
//    - Tesseract CLI (tur + eng egitim verisi) metni tanir,
//    - pdftoppm (poppler) PDF sayfalarini goruntuye cevirir.
//
//  Guvenlik / dayaniklilik:
//    - Hicbir komut kabuktan gecmez (spawn + arguman dizisi); alt surecler
//      MINIMAL ortamla (sirlar gecmez) ve is basina ozel gecici dizinde calisir;
//      dizin `finally` ile SILINIR.
//    - Sayfa basina sure siniri (asilirsa SIGKILL), is toplam siniri, sayfa
//      sayisi siniri (asilirsa BASTAN reddedilir: metin bir kez yazilir, kesik
//      metin kalici olurdu), goruntu piksel siniri, cikti boyut siniri.
//    - Es zamanli tesseract/pdftoppm sayisi OCR_CONCURRENCY ile SINIRLI (tum
//      isler arasi tek sayac); alt surec onceligi dusurulur (nice) ve
//      OMP_THREAD_LIMIT=1 ile tek is parcacigi: metin cikarma worker havuzunu
//      (extractWorker.js) ve istek isleme CPU'yu aciktan birakmaz.
//    - Olay dongusu bloke edilmez (hepsi alt surec).
//
//  Metin kurallari (muhafazakar; "duzeltme" YOK): yalniz bosluk, satir
//  birlestirme (satir sonu tireli kelimeler) ve kontrol karakteri temizligi.
//  Sayfa basina ortalama guven (TSV) hesaplanir; dusuk guvenli sayfalar
//  `lowConfidencePages` ile bildirilir (triyaj ekraninda uyari).
//
//  Karisik PDF: sayfa basina karar verilir — metin katmani olan sayfalar
//  (>= OCR_TEXT_LAYER_MIN_LETTERS harf) OCR'lanMAZ, katmandaki metin kullanilir;
//  yalniz bos/taranmis sayfalar OCR'lanir.
//
//  Cikti: { text, pages: string[], pageInfo: [{ page, source, chars, confidence,
//  lowConfidence, dpi }], meanConfidence, lowConfidencePages: number[],
//  pagesTotal, pagesOcr, engine: { name, version, languages } }
//  (`pages` ingestion.js'in pageStartsOf'u icin DIZI of STRING; zengin bilgi
//  `pageInfo`'dadir.)
// ============================================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { registerOcrProvider, getOcrProvider } from './textProviders.js';
import { runExtractTask } from './extractWorker.js';
import { EXTRACT_LIMITS } from './documentText.js';
import { logger } from './logger.js';

export class OcrError extends Error {
  constructor(code, message, status = 422) {
    super(message);
    this.name = 'OcrError';
    this.code = code;
    this.status = status;
  }
}

export const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.tif', '.tiff'];

// ---------------------------------------------------------------------------
//  Yapilandirma (HER cagrida okunur: testler ve calisma ani degisiklikleri)
// ---------------------------------------------------------------------------
const int = (v, def, min, max) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def;
};

export function ocrConfig(env = process.env) {
  const raw = String(env.OCR_ENABLED ?? 'auto')
    .trim()
    .toLowerCase();
  const enabled = ['0', 'false', 'off', 'no'].includes(raw)
    ? 'off'
    : ['1', 'true', 'on', 'yes'].includes(raw)
      ? 'on'
      : 'auto';
  const langs = String(env.OCR_LANGUAGES || 'tur+eng').trim();
  const languages = /^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*$/.test(langs) ? langs : 'tur+eng';
  const cpus = os.availableParallelism?.() || os.cpus().length || 1;
  return {
    enabled,
    tesseractPath: env.OCR_TESSERACT_PATH || 'tesseract',
    pdftoppmPath: env.OCR_PDFTOPPM_PATH || 'pdftoppm',
    pdfinfoPath: env.OCR_PDFINFO_PATH || 'pdfinfo',
    tessdataPrefix: env.OCR_TESSDATA_PREFIX || '',
    languages,
    dpi: int(env.OCR_DPI, 300, 100, 600),
    imageDpi: int(env.OCR_IMAGE_DPI, 300, 70, 600),
    maxPages: int(env.OCR_MAX_PAGES, 300, 1, 5000),
    pageTimeoutMs: int(env.OCR_PAGE_TIMEOUT_MS, 120_000, 500, 3_600_000),
    jobTimeoutMs: int(env.OCR_JOB_TIMEOUT_MS, 7_200_000, 1000, 86_400_000),
    concurrency: int(env.OCR_CONCURRENCY, cpus > 2 ? 2 : 1, 1, 8),
    psm: int(env.OCR_PSM, 3, 0, 13),
    minConfidence: int(env.OCR_MIN_CONFIDENCE, 60, 0, 100),
    maxSidePx: int(env.OCR_MAX_SIDE_PX, 9000, 1000, 20000),
    maxPixels: int(env.OCR_MAX_PIXELS, 100_000_000, 1_000_000, 1_000_000_000),
    maxOutputBytes: int(env.OCR_MAX_OUTPUT_BYTES, 8 * 1024 * 1024, 1024, 256 * 1024 * 1024),
    textLayerMinLetters: int(env.OCR_TEXT_LAYER_MIN_LETTERS, 25, 1, 100000),
    nice: int(env.OCR_NICE, 10, 0, 19),
  };
}

/** Disariya (durum ucu) gosterilebilir yapilandirma ozeti — yol/sir icermez. */
export const publicConfig = (c) => ({
  enabled: c.enabled,
  languages: c.languages,
  dpi: c.dpi,
  maxPages: c.maxPages,
  pageTimeoutMs: c.pageTimeoutMs,
  concurrency: c.concurrency,
  minConfidence: c.minConfidence,
});

// ---------------------------------------------------------------------------
//  Alt surec calistirma (kabuk YOK)
// ---------------------------------------------------------------------------
function childEnv(cfg, dir) {
  const env = {
    PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
    HOME: dir || os.tmpdir(),
    TMPDIR: dir || os.tmpdir(),
    LC_ALL: 'C',
    OMP_THREAD_LIMIT: '1',
  };
  if (cfg.tessdataPrefix) env.TESSDATA_PREFIX = cfg.tessdataPrefix;
  return env;
}

/**
 * @returns {Promise<{code:number|null, signal:string|null, stdout:string, stderr:string, timedOut:boolean, overflow:boolean, spawnError:Error|null}>}
 */
export function runCmd(bin, args, { timeoutMs, env, cwd, maxOutput = 1024 * 1024, nice = 0, signal } = {}) {
  return new Promise((resolve) => {
    let child;
    let settled = false;
    const res = {
      code: null,
      signal: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      overflow: false,
      spawnError: null,
    };
    const abort = () => child?.kill('SIGKILL');
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      resolve(res);
    };
    let timer;
    try {
      child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env, cwd, windowsHide: true, shell: false });
    } catch (e) {
      res.spawnError = e;
      return done();
    }
    if (nice > 0 && child.pid) {
      try {
        os.setPriority(child.pid, nice);
      } catch {
        // oncelik dusurulemezse (izin/platform) calisma etkilenmez
      }
    }
    timer = setTimeout(() => {
      res.timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    const take = (key) => (chunk) => {
      if (res[key].length + chunk.length > maxOutput) {
        res.overflow = true;
        child.kill('SIGKILL');
        return;
      }
      res[key] += chunk.toString('utf8');
    };
    child.stdout.on('data', take('stdout'));
    child.stderr.on('data', take('stderr'));
    child.on('error', (e) => {
      res.spawnError = e;
      done();
    });
    child.on('close', (code, signal) => {
      res.code = code;
      res.signal = signal;
      done();
    });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}

// ---------------------------------------------------------------------------
//  Es zamanlilik siniri (tum isler arasi tek sayac; sinir her alimda okunur)
// ---------------------------------------------------------------------------
const limiter = { running: 0, waiters: [], max: 1, peak: 0 };
async function acquireSlot(max) {
  limiter.max = max;
  while (limiter.running >= limiter.max) await new Promise((r) => limiter.waiters.push(r));
  limiter.running += 1;
  limiter.peak = Math.max(limiter.peak, limiter.running);
}
function releaseSlot() {
  limiter.running -= 1;
  const next = limiter.waiters.shift();
  if (next) next();
}
export const ocrLimiterStats = () => ({
  running: limiter.running,
  waiting: limiter.waiters.length,
  peak: limiter.peak,
});
export const resetOcrLimiterPeak = () => {
  limiter.peak = limiter.running;
};

// ---------------------------------------------------------------------------
//  Durum tespiti
// ---------------------------------------------------------------------------
const VERSION_RE = /tesseract\s+v?(\d+(?:\.\d+)*(?:[-.\w]*)?)/i;

export function parseTesseractLangs(out) {
  const langs = [];
  let first = true;
  for (const line of String(out).split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    if (first && /list of available languages/i.test(s)) {
      first = false;
      continue;
    }
    first = false;
    if (/^[\w./-]+$/.test(s) && !/\s/.test(s)) langs.push(s);
  }
  return [...new Set(langs)];
}

const tessArgs = (cfg, rest) => (cfg.tessdataPrefix ? ['--tessdata-dir', cfg.tessdataPrefix, ...rest] : rest);

async function probe(cfg) {
  const env = childEnv(cfg, null);
  const opts = { timeoutMs: 10_000, env, maxOutput: 256 * 1024 };
  const required = cfg.languages.split('+');
  const status = {
    state: 'unavailable',
    available: false,
    pdf: false,
    images: false,
    reasons: [],
    tesseract: { found: false, version: null },
    pdftoppm: { found: false, version: null },
    pdfinfo: { found: false },
    languages: { required, installed: [], missing: [] },
    config: publicConfig(cfg),
    checkedAt: new Date().toISOString(),
  };
  if (cfg.enabled === 'off') {
    status.state = 'disabled';
    status.reasons.push('disabled');
    return status;
  }
  const ver = await runCmd(cfg.tesseractPath, ['--version'], opts);
  if (ver.spawnError || (ver.code !== 0 && !VERSION_RE.test(ver.stdout + ver.stderr))) {
    status.state = 'missing_tesseract';
    status.reasons.push('missing_tesseract');
    return status;
  }
  status.tesseract = { found: true, version: (VERSION_RE.exec(ver.stdout + ver.stderr) || [])[1] || null };
  const ll = await runCmd(cfg.tesseractPath, tessArgs(cfg, ['--list-langs']), opts);
  const installed = parseTesseractLangs(`${ll.stdout}\n${ll.stderr}`).filter((l) => l !== 'osd');
  status.languages.installed = installed;
  status.languages.missing = required.filter((l) => !installed.includes(l));
  const pp = await runCmd(cfg.pdftoppmPath, ['-v'], opts);
  const ppText = `${pp.stdout}\n${pp.stderr}`;
  if (!pp.spawnError) status.pdftoppm = { found: true, version: (/version\s+([\d.]+)/i.exec(ppText) || [])[1] || null };
  const pi = await runCmd(cfg.pdfinfoPath, ['-v'], opts);
  status.pdfinfo = { found: !pi.spawnError };
  if (status.languages.missing.length) {
    status.state = 'missing_language';
    status.reasons.push('missing_language');
    return status;
  }
  status.available = true;
  status.images = true;
  status.pdf = status.pdftoppm.found;
  status.state = status.pdf ? 'available' : 'available_images_only';
  if (!status.pdf) status.reasons.push('missing_pdftoppm');
  return status;
}

const STATUS_TTL_MS = 30_000;
let statusCache = null;
let statusInflight = null;

/** Gecerli OCR durumu (30 sn onbellek; refresh:true zorlar). */
export async function getOcrStatus({ refresh = false } = {}) {
  const cfg = ocrConfig();
  const sig = JSON.stringify([cfg.enabled, cfg.tesseractPath, cfg.pdftoppmPath, cfg.languages, cfg.tessdataPrefix]);
  if (!refresh && statusCache && statusCache.sig === sig && Date.now() - statusCache.at < STATUS_TTL_MS)
    return statusCache.value;
  if (statusInflight && statusInflight.sig === sig && !refresh) return statusInflight.promise;
  const promise = probe(cfg)
    .then((value) => {
      statusCache = { sig, at: Date.now(), value };
      return value;
    })
    .finally(() => {
      if (statusInflight?.promise === promise) statusInflight = null;
    });
  statusInflight = { sig, promise };
  return promise;
}
export const clearOcrStatusCache = () => {
  statusCache = null;
};

// ---------------------------------------------------------------------------
//  Goruntu yardimcilari
// ---------------------------------------------------------------------------
/** Magic byte (PNG / JPEG / TIFF) -> uzanti ailesi; taninmazsa null. */
export function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
  )
    return 'tiff';
  return null;
}
export const imageFamilyOfExt = (ext) =>
  ext === '.png'
    ? 'png'
    : ext === '.jpg' || ext === '.jpeg'
      ? 'jpeg'
      : ext === '.tif' || ext === '.tiff'
        ? 'tiff'
        : null;

/** Baslik okuyarak { width, height, pages } (taninmazsa null). */
export function imageInfo(buf) {
  const fam = sniffImage(buf);
  try {
    if (fam === 'png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), pages: 1 };
    if (fam === 'jpeg') {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) {
          i += 1;
          continue;
        }
        const m = buf[i + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) {
          i += m === 0xff ? 1 : 2;
          continue;
        }
        const len = buf.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), pages: 1 };
        i += 2 + len;
      }
      return null;
    }
    if (fam === 'tiff') {
      const le = buf[0] === 0x49;
      const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      let off = u32(4);
      let pages = 0;
      const sizes = [];
      const seen = new Set();
      let entries = 0;
      while (off > 0) {
        if (seen.has(off) || off + 2 > buf.length || pages >= 20000) return null;
        seen.add(off);
        const n = u16(off);
        entries += n;
        const nextAt = off + 2 + n * 12;
        if (nextAt + 4 > buf.length || entries > 250000) return null;
        let width = 0;
        let height = 0;
        for (let k = 0; k < n; k++) {
          const e = off + 2 + k * 12;
          const tag = u16(e);
          if (tag !== 256 && tag !== 257) continue;
          const type = u16(e + 2);
          if (u32(e + 4) !== 1 || (type !== 3 && type !== 4)) return null;
          const val = type === 3 ? u16(e + 8) : u32(e + 8);
          if (tag === 256) width = val;
          if (tag === 257) height = val;
        }
        if (!width || !height) return null;
        sizes.push({ width, height });
        pages += 1;
        off = u32(nextAt);
      }
      return pages ? { ...sizes[0], pages, sizes } : null;
    }
  } catch {
    return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
//  Metin temizligi (muhafazakar)
// ---------------------------------------------------------------------------
const LIST_START_RE = /^(?:\(|\p{L}[.)]\s|\d)/u;

/** Yalniz bosluk / satir birlestirme / kontrol karakteri; icerik "duzeltilmez". */
export function cleanOcrText(input) {
  let s = String(input ?? '');
  s = s.normalize('NFC');
  s = s.replace(/\r\n?/g, '\n').replace(/\f/g, '\n');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f\ufeff]/g, '');
  s = s
    .replace(/\u00ad(?=[ ]*\n)/g, '-') // satir sonundaki yumusak tire = tireleme
    .replace(/\u00ad/g, '')
    .replace(/[\u00a0\u2007\u202f\t]/g, ' ');
  s = s.replace(/ {2,}/g, ' ');
  const lines = s.split('\n').map((l) => l.replace(/[ ]+$/g, '').replace(/^[ ]+/g, ''));
  // Satir sonu tireli kelime: "ya-" + "pilmasi" -> "yapilmasi" (yalniz sonraki satir kucuk harfle basliyorsa).
  for (let i = 0; i < lines.length - 1; i++) {
    const next = lines[i + 1];
    const joins = /[\p{L}][-‐‑]$/u.test(lines[i]) && /^\p{Ll}/u.test(next) && !LIST_START_RE.test(next);
    lines[i] = joins ? lines[i].slice(0, -1) : lines[i] + '\n';
  }
  return lines
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Tesseract TSV -> { pages: Map<pageNo,{ text, confidence, words }> }; ayrisamazsa null. */
export function parseTsv(tsv) {
  const rows = String(tsv || '').split(/\r?\n/);
  if (!rows.length || !/^level\tpage_num\t/.test(rows[0])) return null;
  const pages = new Map();
  for (let r = 1; r < rows.length; r++) {
    if (!rows[r]) continue;
    const c = rows[r].split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const text = c.slice(11).join('\t').trim();
    if (!text) continue;
    const page = Number(c[1]);
    const conf = Number(c[10]);
    let p = pages.get(page);
    if (!p) pages.set(page, (p = { paras: [], last: null, confSum: 0, confN: 0, words: 0 }));
    const parKey = `${c[2]}.${c[3]}`;
    const lineKey = c[4];
    if (!p.last || p.last.parKey !== parKey) {
      p.paras.push([[]]);
      p.last = { parKey, lineKey };
    } else if (p.last.lineKey !== lineKey) {
      p.paras[p.paras.length - 1].push([]);
      p.last.lineKey = lineKey;
    }
    const para = p.paras[p.paras.length - 1];
    para[para.length - 1].push(text);
    p.words += 1;
    if (c[10].trim() && Number.isFinite(conf) && conf >= 0 && conf <= 100) {
      p.confSum += conf;
      p.confN += 1;
    }
  }
  const out = new Map();
  for (const [no, p] of pages)
    out.set(no, {
      text: p.paras.map((par) => par.map((l) => l.join(' ')).join('\n')).join('\n\n'),
      confidence: p.confN ? Math.round((p.confSum / p.confN) * 10) / 10 : null,
      words: p.words,
    });
  return out;
}

// ---------------------------------------------------------------------------
//  Tek goruntu dosyasi -> tesseract
// ---------------------------------------------------------------------------
async function runTesseract(cfg, imagePath, dir, { dpi, timeoutMs, tag, signal, checkAlive }) {
  await acquireSlot(cfg.concurrency);
  try {
    const base = path.join(dir, `out-${tag}`);
    const args = tessArgs(cfg, [
      imagePath,
      base,
      '-l',
      cfg.languages,
      '--psm',
      String(cfg.psm),
      ...(dpi ? ['--dpi', String(dpi)] : []),
      // txt + tsv: "txt"/"tsv" yapilandirma DOSYASI adlari yerine parametre (ozel tessdata dizininde configs/ gerekmez).
      '-c',
      'tessedit_create_txt=1',
      '-c',
      'tessedit_create_tsv=1',
    ]);
    const r = await runCmd(cfg.tesseractPath, args, {
      timeoutMs: Math.min(timeoutMs, checkAlive()),
      signal,
      env: childEnv(cfg, dir),
      cwd: dir,
      maxOutput: 256 * 1024,
      nice: cfg.nice,
    });
    checkAlive();
    if (r.timedOut) throw new OcrError('OCR_TIMEOUT', `Tesseract sayfa süresi aşıldı (${timeoutMs} ms).`, 504);
    if (r.spawnError) throw new OcrError('OCR_UNAVAILABLE', 'Tesseract calistirilamadi.', 503);
    if (r.overflow) throw new OcrError('OCR_ENGINE_FAILED', 'Tesseract cikti sinirini asti.');
    if (r.code !== 0)
      throw new OcrError('OCR_ENGINE_FAILED', 'Metin tanıma tamamlanamadı. Kaynak sayfayı kontrol edin.');
    const read = async (ext) => {
      const f = `${base}.${ext}`;
      try {
        const st = await fs.stat(f);
        if (st.size > cfg.maxOutputBytes) throw new OcrError('OCR_ENGINE_FAILED', 'Tesseract ciktisi cok buyuk.');
        const bytes = await fs.readFile(f);
        try {
          return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          throw new OcrError('OCR_ENGINE_FAILED', 'OCR çıktısı geçerli metin içermiyor.');
        }
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      } finally {
        await fs.rm(f, { force: true });
      }
    };
    const [tsv, txt] = [await read('tsv'), await read('txt')];
    return { tsv, txt };
  } finally {
    releaseSlot();
  }
}

/** tsv/txt ciktisindan sayfa listesi: [{ page, text, confidence }] (page 1'den). */
export function pagesFromOutput({ tsv, txt }, expectedPages) {
  const parsed = parseTsv(tsv);
  const invalid = () => new OcrError('OCR_ENGINE_FAILED', 'OCR sayfaları kaynakla eşleştirilemedi.');
  if (parsed && [...parsed.keys()].some((n) => !Number.isSafeInteger(n) || n < 1 || n > expectedPages)) throw invalid();
  if (!parsed && txt == null)
    throw new OcrError('OCR_ENGINE_FAILED', 'Tesseract ciktisi okunamadi (dosya uretilmedi).');
  const parts = txt == null ? [] : txt.split('\f');
  if (parts.length === expectedPages + 1 && !parts.at(-1).trim()) parts.pop();
  if (parts.length && parts.length !== expectedPages) throw invalid();
  const observed = new Set();
  if (!parts.length) {
    for (const match of String(tsv || '').matchAll(/^1\t(\d+)\t/gm)) observed.add(Number(match[1]));
    if ([...observed].some((n) => n < 1 || n > expectedPages)) throw invalid();
  }
  return Array.from({ length: expectedPages }, (_, i) => {
    const p = parsed?.get(i + 1);
    if (!p && !parts.length && !observed.has(i + 1)) throw invalid();
    return { page: i + 1, text: cleanOcrText(p?.text ?? parts[i]), confidence: p?.confidence ?? null };
  });
}

// ---------------------------------------------------------------------------
//  PDF yardimcilari
// ---------------------------------------------------------------------------
const letters = (s) => String(s || '').replace(/[^\p{L}]+/gu, '').length;

export function rasterDpi({ width, height }, cfg, page) {
  if (![width, height].every((v) => Number.isFinite(v) && v > 0))
    throw new OcrError('OCR_INVALID_INPUT', `Sayfa ${page} boyutları okunamadı.`);
  const side = Math.min(cfg.maxSidePx, Math.floor(Math.sqrt(cfg.maxPixels)));
  const dpi = Math.min(cfg.dpi, Math.floor((72 * side) / Math.max(width, height)));
  if (dpi >= 1) return dpi;
  throw new OcrError('OCR_IMAGE_TOO_LARGE', `Sayfa ${page} görüntü sınırlarını aşıyor.`, 413);
}

async function rasterize(cfg, pdfPath, dir, page, side, checkAlive, signal) {
  await acquireSlot(cfg.concurrency);
  try {
    const base = path.join(dir, `pg-${page}`);
    const r = await runCmd(
      cfg.pdftoppmPath,
      [
        '-f',
        String(page),
        '-l',
        String(page),
        '-cropbox',
        '-scale-to',
        String(side),
        '-gray',
        '-png',
        '-singlefile',
        pdfPath,
        base,
      ],
      {
        timeoutMs: Math.min(cfg.pageTimeoutMs, checkAlive()),
        signal,
        env: childEnv(cfg, dir),
        cwd: dir,
        maxOutput: 256 * 1024,
        nice: cfg.nice,
      },
    );
    checkAlive();
    if (r.timedOut) throw new OcrError('OCR_TIMEOUT', `Sayfa ${page} görüntüye dönüştürülürken süre doldu.`, 504);
    if (r.spawnError)
      throw new OcrError('OCR_PDF_UNSUPPORTED', 'pdftoppm (poppler-utils) bulunamadi; PDF OCR icin kurulmali.', 503);
    if (r.code !== 0) throw new OcrError('OCR_ENGINE_FAILED', `Sayfa ${page} görüntüye dönüştürülemedi.`);
    const file = `${base}.png`;
    let st;
    try {
      st = await fs.stat(file);
    } catch {
      throw new OcrError('OCR_ENGINE_FAILED', `Sayfa ${page}: goruntu uretilemedi.`);
    }
    if (st.size > 200 * 1024 * 1024) throw new OcrError('OCR_IMAGE_TOO_LARGE', `Sayfa ${page}: goruntu cok buyuk.`);
    return file;
  } finally {
    releaseSlot();
  }
}

// ---------------------------------------------------------------------------
//  Ana giris: recognize
// ---------------------------------------------------------------------------
/**
 * @param {{ buffer: Buffer, ext: string, fileName?: string, languages?: string[],
 *           onProgress?: (p:{pagesDone:number,pagesTotal:number})=>void, signal?: AbortSignal }} input
 */
export async function recognize({ buffer, ext, onProgress, signal }) {
  const cfg = ocrConfig();
  const status = await getOcrStatus();
  if (!status.available) throw new OcrError('OCR_UNAVAILABLE', `OCR kullanilamiyor (${status.state}).`, 503);
  const e = String(ext || '').toLowerCase();
  const isPdf = e === '.pdf';
  const isImage = IMAGE_EXTS.includes(e);
  if (!isPdf && !isImage) throw new OcrError('OCR_INVALID_INPUT', `OCR bu bicimi desteklemiyor (${e}).`);
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new OcrError('OCR_INVALID_INPUT', 'OCR girdisi bos.');
  if (isPdf && !status.pdf)
    throw new OcrError('OCR_PDF_UNSUPPORTED', 'pdftoppm (poppler-utils) bulunamadi; PDF OCR icin kurulmali.', 503);

  const deadline = Date.now() + cfg.jobTimeoutMs;
  const checkAlive = () => {
    if (signal?.aborted) throw new OcrError('OCR_CANCELLED', 'OCR iptal edildi.', 499);
    if (Date.now() >= deadline) throw new OcrError('OCR_TIMEOUT', 'OCR toplam süre sınırı aşıldı.', 504);
    return deadline - Date.now();
  };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitsis-ocr-'));
  try {
    await fs.chmod(dir, 0o700);
    let result;
    if (isImage) result = await recognizeImage({ cfg, buffer, e, dir, checkAlive, signal, onProgress });
    else result = await recognizePdf({ cfg, buffer, dir, checkAlive, signal, onProgress });
    checkAlive();
    const pageInfo = result.pages.map((p) => ({
      page: p.page,
      source: p.source,
      chars: p.text.length,
      confidence: p.confidence,
      lowConfidence: p.source === 'ocr' && p.confidence !== null && p.confidence < cfg.minConfidence,
      dpi: p.dpi ?? null,
    }));
    const confs = pageInfo.filter((p) => p.source === 'ocr' && p.confidence !== null).map((p) => p.confidence);
    const text = result.pages.map((p) => p.text).join('\n\n');
    if (text.length > EXTRACT_LIMITS.maxTextChars)
      throw new OcrError('OCR_ENGINE_FAILED', 'OCR metni boyut sinirini asti.', 413);
    return {
      text,
      pages: result.pages.map((p) => p.text),
      pageInfo,
      meanConfidence: confs.length ? Math.round((confs.reduce((a, b) => a + b, 0) / confs.length) * 10) / 10 : null,
      lowConfidencePages: pageInfo.filter((p) => p.lowConfidence).map((p) => p.page),
      pagesWithoutText: pageInfo.filter((p) => !p.chars).map((p) => p.page),
      retainedLayerPages: result.pages.filter((p) => p.retainedLayer).map((p) => p.page),
      unscoredPages: pageInfo.filter((p) => p.source === 'ocr' && p.confidence === null && p.chars).map((p) => p.page),
      pagesTotal: result.pages.length,
      pagesOcr: pageInfo.filter((p) => p.source === 'ocr').length,
      engine: { name: 'tesseract', version: status.tesseract.version, languages: cfg.languages },
    };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function recognizeImage({ cfg, buffer, e, dir, checkAlive, signal, onProgress }) {
  const fam = sniffImage(buffer);
  if (!fam || fam !== imageFamilyOfExt(e))
    throw new OcrError('OCR_INVALID_INPUT', 'Goruntu icerigi uzantisiyla uyusmuyor.');
  const info = imageInfo(buffer);
  if (!info?.width || !info.height) throw new OcrError('OCR_INVALID_INPUT', 'Görüntü boyutları doğrulanamadı.');
  if (info.pages > cfg.maxPages)
    throw new OcrError('OCR_PAGE_LIMIT', `Sayfa sayisi siniri asildi (${info.pages} > ${cfg.maxPages}).`, 413);
  if (
    (info.sizes || [info]).some(
      ({ width, height }) => Math.max(width, height) > cfg.maxSidePx || width * height > cfg.maxPixels,
    )
  )
    throw new OcrError('OCR_IMAGE_TOO_LARGE', 'Görüntü sayfası piksel sınırını aşıyor.', 413);
  checkAlive();
  const file = path.join(dir, `input${fam === 'jpeg' ? '.jpg' : fam === 'tiff' ? '.tif' : '.png'}`);
  await fs.writeFile(file, buffer, { mode: 0o600 });
  const pagesN = info?.pages || 1;
  onProgress?.({ pagesDone: 0, pagesTotal: pagesN });
  const out = await runTesseract(cfg, file, dir, {
    dpi: cfg.imageDpi,
    timeoutMs: Math.min(cfg.pageTimeoutMs * pagesN, checkAlive()),
    tag: 'img',
    signal,
    checkAlive,
  });
  const list = pagesFromOutput(out, pagesN);
  onProgress?.({ pagesDone: pagesN, pagesTotal: pagesN });
  return { pages: list.map((p) => ({ ...p, source: 'ocr', dpi: cfg.imageDpi })) };
}

async function recognizePdf({ cfg, buffer, dir, checkAlive, signal, onProgress }) {
  const pdfPath = path.join(dir, 'input.pdf');
  await fs.writeFile(pdfPath, buffer, { mode: 0o600 });
  // Sayfa sayisi + metin katmani (mevcut worker havuzu; zaman asimli).
  let extraction;
  try {
    extraction = await runExtractTask(
      'pdf-pages',
      {
        buffer: new Uint8Array(buffer),
        limits: {
          maxTextChars: EXTRACT_LIMITS.maxTextChars,
          maxPdfPages: Math.min(cfg.maxPages, EXTRACT_LIMITS.maxPdfPages),
        },
      },
      { timeoutMs: Math.min(EXTRACT_LIMITS.timeoutMs, checkAlive()), maxMemoryMb: EXTRACT_LIMITS.maxMemoryMb },
    );
  } catch (e) {
    if (e instanceof OcrError) throw e;
    if (e.code === 'PDF_PAGE_LIMIT') throw new OcrError('OCR_PAGE_LIMIT', e.message, 413);
    if (e.code === 'PDF_PASSWORD_REQUIRED') throw new OcrError('OCR_INVALID_INPUT', 'OCR için PDF kilidini açın.');
    if (e.code === 'EXTRACT_LIMIT') throw new OcrError('OCR_ENGINE_FAILED', 'PDF çıkarım sınırını aştı.', 413);
    throw new OcrError('OCR_INVALID_INPUT', 'PDF sayfaları okunamadı. Kaynak dosyayı kontrol edin.');
  }
  const { pages: layers, numPages, pageSizes } = extraction;
  let chars = 2 * (numPages - 1);
  const results = new Array(numPages);
  const todo = [];
  let done = 0;
  for (let p = 1; p <= numPages; p++) {
    const layer = layers?.[p - 1];
    if (layer && letters(layer) >= cfg.textLayerMinLetters) {
      results[p - 1] = { page: p, text: layer, confidence: null, source: 'text-layer' };
      chars += layer.length;
      done += 1;
    } else todo.push(p);
  }
  onProgress?.({ pagesDone: done, pagesTotal: numPages });
  let cursor = 0;
  let failure = null;
  const worker = async () => {
    for (;;) {
      if (failure) return;
      const idx = cursor++;
      if (idx >= todo.length) return;
      const page = todo[idx];
      try {
        const size = pageSizes[page - 1];
        const dpi = rasterDpi(size, cfg, page);
        const side = Math.ceil((Math.max(size.width, size.height) * dpi) / 72);
        const img = await rasterize(cfg, pdfPath, dir, page, side, checkAlive, signal);
        let out;
        try {
          out = await runTesseract(cfg, img, dir, {
            dpi,
            timeoutMs: cfg.pageTimeoutMs,
            tag: String(page),
            checkAlive,
            signal,
          });
        } finally {
          await fs.rm(img, { force: true }).catch(() => {});
        }
        const list = pagesFromOutput(out, 1);
        const recognized = list.map((x) => x.text).join('\n\n');
        const layer = layers[page - 1].trim();
        const retained = Boolean(layer && !recognized.includes(layer));
        const text = retained ? [layer, recognized].filter(Boolean).join('\n\n') : recognized;
        chars += text.length;
        if (chars > EXTRACT_LIMITS.maxTextChars)
          throw new OcrError('OCR_ENGINE_FAILED', 'OCR metni karakter sınırını aşıyor.', 413);
        results[page - 1] = {
          page,
          text,
          retainedLayer: retained,
          confidence: list[0]?.confidence ?? null,
          source: 'ocr',
          dpi,
        };
        done += 1;
        onProgress?.({ pagesDone: done, pagesTotal: numPages });
      } catch (err) {
        failure = failure || err;
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(cfg.concurrency, todo.length || 1) }, worker));
  if (failure) throw failure;
  return { pages: results };
}

// ---------------------------------------------------------------------------
//  Saglayici kaydi
// ---------------------------------------------------------------------------
/** `async: true` => ingestion arka plan isi kullanir (uzun surer). */
export function createTesseractProvider() {
  return { name: 'tesseract', async: true, recognize, status: getOcrStatus };
}

/**
 * Baslangicta (ve istenince) durumu tespit eder; kullanilabiliyorsa saglayiciyi
 * kaydeder, degilse (bizim kaydimiz ise) kaydi kaldirir. Baslangic gunlugu yazar.
 */
export async function initOcr({ refresh = true } = {}) {
  const status = await getOcrStatus({ refresh });
  const current = getOcrProvider();
  if (status.available) {
    if (!current || current.name === 'tesseract') registerOcrProvider(createTesseractProvider());
    logger.info('startup.ocr', {
      state: status.state,
      tesseract: status.tesseract.version,
      languages: status.languages.installed.join(','),
      pdf: status.pdf,
      ocrLanguages: status.config.languages,
    });
  } else {
    if (current?.name === 'tesseract') registerOcrProvider(null);
    const lvl = status.state === 'disabled' || status.config.enabled === 'auto' ? 'info' : 'warn';
    logger[lvl]('startup.ocr', {
      state: status.state,
      missingLanguages: status.languages.missing.join(',') || undefined,
      hint:
        status.state === 'missing_tesseract'
          ? 'tesseract kurulu degil: taranmis belgeler OCR_REQUIRED kalir (OPERATIONS.md, OCR bolumu).'
          : status.state === 'missing_language'
            ? `tesseract dil verisi eksik: ${status.languages.missing.join(', ')} (tesseract-ocr-tur / tessdata).`
            : undefined,
    });
  }
  return status;
}
