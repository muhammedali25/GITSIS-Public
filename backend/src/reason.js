// ============================================================================
//  reason.js — Silme gerekcesi (izlenebilirlik) zorunlulugu, TEK kaynak.
//  DO-178C degisiklik yonetimi: veriyi GERCEKTEN silen her uc nokta, "neden
//  silindi" gerekcesini DB degisikligiyle AYNI ISTEKTE zorunlu kilar; bu
//  metin ilgili AuditLog kaydina (Degisiklik Tarihcesi) yazilir. Yalnizca
//  UI/menu duzeni gibi veri SILMEYEN islemler (nav grubu/sayfasi kaldirma)
//  buna dahil degildir — onlar zaten hicbir kaydi silmiyor.
//  Sunucu tarafinda dogrulanir: istemci dogrulamasi guvenlik siniri DEGILDIR,
//  API'ye dogrudan istek atilarak atlatilabilir.
//  server.js VE documents.js (ayri router) tarafindan ortak kullanilir.
// ============================================================================
import { getScopeValue } from './access.js';

const bad = (message, code) => Object.assign(new Error(message), { status: 400, code });

const REASON_MIN_LEN = 3;
const REASON_MAX_LEN = 500;

// REQ-14 (Asama 6): "..." ya da sifir genislikli karakterlerden olusan
// gerekceler reddedilir. Gorunmez/bicim karakterleri (Cf, Cc) atilir; geriye
// en az REASON_MIN_LEN harf/rakam kalmalidir.
const INVISIBLE = /[\p{Cf}\p{Cc}]/gu;
const MEANINGFUL = /[\p{L}\p{N}]/gu;

export function normalizeReason(raw) {
  return typeof raw === 'string' ? raw.replace(INVISIBLE, '').trim() : '';
}

/** `required: false` yalnız removalReasonRequiredTx izin verdiğinde geçilir. Boş gerekçe o zaman null olur. */
export function requireReason(req, { label = 'Silme gerekçesi', required = true } = {}) {
  const reason = normalizeReason(req.body?.reason);
  if (!required && !reason) return null;
  if (reason.length < REASON_MIN_LEN || (reason.match(MEANINGFUL) || []).length < REASON_MIN_LEN) {
    throw bad(`${label} zorunludur (en az ${REASON_MIN_LEN} harf veya rakam).`, 'REASON_REQUIRED');
  }
  if (reason.length > REASON_MAX_LEN) {
    throw bad(`${label} en fazla ${REASON_MAX_LEN} karakter olabilir.`, 'REASON_TOO_LONG');
  }
  return reason;
}

/**
 * İstek kapsamındaki gerekçe (access.js `changeReason`). Kullanıcı metnidir, sistemin ürettiği
 * açıklama buraya yazılmaz. Anlamsız, çok uzun veya boş değer yok sayılır.
 */
export function scopeReason() {
  const reason = normalizeReason(getScopeValue('changeReason'));
  return isMeaningfulReason(reason) && reason.length <= REASON_MAX_LEN ? reason : null;
}

/**
 * Kayit/duzenleme sirasinda istege bagli DEGISIKLIK NOTU (O-4). Zorunlu degildir;
 * bos ya da gonderilmemisse istegin gerekcesi (scopeReason), o da yoksa null.
 * Gonderildiyse metin olmali, en fazla REASON_MAX_LEN karakter, en az bir
 * harf/rakam icermeli. Normal guncelleme yolunun AuditLog satirinin `reason` alanina yazilir (ayni transaction).
 * Alan adi: `changeNote`.
 */
export function optionalChangeNote(body) {
  const raw = body?.changeNote;
  if (raw === undefined || raw === null) return scopeReason();
  if (typeof raw !== 'string') throw bad('Değişiklik notu (changeNote) metin olmalıdır.', 'INVALID_CHANGE_NOTE');
  const note = normalizeReason(raw);
  if (!note) return scopeReason();
  if (note.length > REASON_MAX_LEN || !/[\p{L}\p{N}]/u.test(note))
    throw bad(
      `Değişiklik notu en fazla ${REASON_MAX_LEN} karakter olmalı ve en az bir harf veya rakam içermelidir.`,
      'INVALID_CHANGE_NOTE',
    );
  return note;
}

/** Metnin anlamli (en az `min` harf/rakam) olup olmadigi — baseline/restore/politika gerekceleri. */
export function isMeaningfulReason(text, min = REASON_MIN_LEN) {
  return (normalizeReason(text).match(MEANINGFUL) || []).length >= min;
}
