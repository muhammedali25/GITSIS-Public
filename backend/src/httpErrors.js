// ============================================================================
//  httpErrors.js — 5xx yaniti ve gunlugu icin ortak yardimci (E6/E7/E9 ilk adim).
//
//  Yerel `wrap` / `fail` kopyalari 5xx'te ic hata metnini istemciye dondurmez;
//  ayrintiyi ham `console.error` yerine yapilandirilmis gunluge (logger.js) istek
//  kimligiyle (req.id) yazar. Boylece kullanicinin bildirdigi "requestId" ile
//  operator gunluk satirini bulur. Yanit govdesi cagiranin sectigi bicimdedir
//  (mevcut sozlesmeler degismez).
// ============================================================================
import { logger } from './logger.js';

/** Sunucu hatasini istek kimligiyle gunluge yazar (yanit gondermez). */
export function logServerError(res, scope, err, fields = {}) {
  logger.error(`${scope}.failed`, { requestId: res?.req?.id, err, ...fields });
}

/**
 * 5xx yaniti: hata gunluge yazilir, istemciye yalniz genel govde doner.
 * @param {import('express').Response} res
 * @param {string} scope gunluk kapsami (orn. 'traceability.export')
 * @param {unknown} err
 * @param {{ status?: number, body?: object }} [opts]
 */
export function sendServerError(res, scope, err, { status = 500, body = { error: 'Sunucu hatası.' } } = {}) {
  logServerError(res, scope, err);
  return res.status(status).json(body);
}
