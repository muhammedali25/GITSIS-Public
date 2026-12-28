// ============================================================================
//  localTime.js — Gün ve saatin tek kaynağı. Veritabanı UTC tutar, çıktılar ve gün
//  sınırları Türkiye saatine göredir. Sonuç sunucunun saat dilimine bağlı değildir.
//  Makine biçimleri (ISO damga, son tarih günü, CSV, ReqIF) burada üretilmez.
//  Boş veya geçersiz tarih boş metin döner.
// ============================================================================
export const LOCAL_ZONE = 'Europe/Istanbul';

const DAY_MS = 86_400_000;
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: LOCAL_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function wall(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const p = Object.fromEntries(formatter.formatToParts(date).map((x) => [x.type, x.value]));
  p.year = p.year.padStart(4, '0');
  p.ms = String(date.getUTCMilliseconds()).padStart(3, '0');
  return p;
}

/** '2026-12-25'. Değer verilmezse bugün. */
export function localDay(d = new Date()) {
  const p = wall(d);
  return p ? `${p.year}-${p.month}-${p.day}` : '';
}

/** '25.12.2026' */
export function localDate(d) {
  const p = wall(d);
  return p ? `${p.day}.${p.month}.${p.year}` : '';
}

/** '25.12.2026 01:12' */
export function localMinute(d) {
  const p = wall(d);
  return p ? `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}` : '';
}

/** Dosya ve kayıt adında tekil damga: '2026-12-25T01-12-03-123' */
export function localStamp(d = new Date()) {
  const p = wall(d);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}-${p.minute}-${p.second}-${p.ms}` : '';
}

const utcMidnight = (day) => Date.parse(`${day}T00:00:00Z`);

/** Gün metnine gün ekler. Saat dilimi işe karışmaz. */
export const addDays = (day, n) => new Date(utcMidnight(day) + n * DAY_MS).toISOString().slice(0, 10);

/** O anda yerel saatin UTC'den farkı (ms). */
function offsetAt(time) {
  const p = wall(time);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(time / 1000) * 1000;
}

/** 1970 öncesinde kayıt yoktur, orada UTC gece yarısı yeterlidir. */
function startAt(utc) {
  if (!(utc >= 0)) return new Date(utc);
  // İlk tahminin farkı saat değişiminde yanlış tarafa düşebilir, ikinci adım doğrular.
  const first = utc - offsetAt(utc);
  return new Date(utc - offsetAt(first));
}

/** Yerel günün ilk anı. */
export const localDayStart = (day) => startAt(utcMidnight(day));

/** Ertesi yerel günün ilk anı. Aralıkta sınır dışıdır. */
export const localDayEnd = (day) => startAt(utcMidnight(day) + DAY_MS);
