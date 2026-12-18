// ============================================================================
//  uploadGate.js — Tur 3 (B3-6): bellek ici (multer memoryStorage) yuklemeler
//  icin surec genelinde eszamanlilik tavani. Multer'dan ONCE calisir: tavan
//  doluysa govde hic okunmaz, 429 UPLOAD_BUSY + Retry-After doner. Yuva yanit
//  bitince (finish) ya da isleyici yaniti sonlandirinca (res.end) birakilir.
//  K1-7: baglanti kapanisi (close) yuvayi YALNIZ govde tamamen alinmadiysa
//  birakir (govde okunmadan / okunurken kopma: tampon tutulmaz). Govde alinmis
//  ve isleyici hala bellekteki dosyayi isliyorsa yuva isleyici bitene (res.end)
//  kadar tutulur; asla sizmamasi icin uzun bir emniyet suresi de vardir.
//  UPLOAD_MAX_CONCURRENT (varsayilan 6) her istekte okunur.
// ============================================================================
const DEFAULT_MAX = 6;
const RETRY_AFTER_SECONDS = 5;
// Istemci koptuktan sonra res.end hic cagrilmazsa yuvanin en gec birakilacagi sure.
const ORPHAN_RELEASE_MS = 10 * 60 * 1000;
let active = 0;

export function uploadMaxConcurrent() {
  const n = Number.parseInt(process.env.UPLOAD_MAX_CONCURRENT ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX;
}

export const uploadGateActive = () => active;

export function uploadGate(req, res, next) {
  if (active >= uploadMaxConcurrent()) {
    res.set('Retry-After', String(RETRY_AFTER_SECONDS));
    return res.status(429).json({
      error: 'Sunucu şu anda çok sayıda dosya yüklemesi işliyor. Birkaç saniye sonra yeniden deneyin.',
      code: 'UPLOAD_BUSY',
    });
  }
  active += 1;
  let released = false;
  let timer = null;
  const release = () => {
    if (released) return;
    released = true;
    active -= 1;
    if (timer) clearTimeout(timer);
  };
  res.once('finish', release);
  // Isleyici bitti (yanit yazildi): soket kapali olsa da 'finish' gelmeyebilir.
  if (typeof res.end === 'function') {
    const end = res.end;
    res.end = function endAndRelease(...args) {
      release();
      return end.apply(this, args);
    };
  }
  res.once('close', () => {
    if (released) return;
    // Govde tamamen alinmadi (okunmadan / okunurken kopma): isleyecek dosya yok, hemen birak.
    if (!req?.complete) return release();
    timer = setTimeout(release, ORPHAN_RELEASE_MS);
    timer.unref?.();
  });
  return next();
}
