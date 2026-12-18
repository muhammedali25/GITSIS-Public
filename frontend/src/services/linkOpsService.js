// ============================================================================
//  linkOpsService.js — "Bağ kur" çalışma alanı (A4) için toplu bağ uçları.
//  Sözleşme: denetim/yol-haritasi/19-sorgu-ve-kullanim-destekleri-api-sozlesmesi.md §12
//    POST /links/check-bulk  { sourceIds, targetIds, types? }  — yazmaz; her çift iki yönde
//    POST /links/bulk        { links: [{ fromId, toId, type }], abortOnError? } — tek transaction
//    POST /links/bulk/undo { batchId } — aktör/zaman sınırlı, atomik geri alma.
//  Veri erişimi yalnız apiClient üzerinden.
// ============================================================================
import * as api from './apiClient.js'
import { deleteLink } from './dataService.js'

/** Sunucunun sınırları (sözleşme §12.1 / §12.2). */
export const BULK_LINK_LIMITS = Object.freeze({ checkPairs: 2500, create: 500 })

const base = (pid) => `/projects/${pid}`

/** Yazmaz: her (kaynak, hedef) çifti için iki yönde izinli / mevcut / engelli bağ tipleri. */
export const checkLinksBulk = (pid, body) => api.post(`${base(pid)}/links/check-bulk`, body)

/**
 * Seçilen bağları tek istekte kurar. 201 → { batchId, batchTag, created, skipped, blocked, summary };
 * hiçbiri kurulamazsa 409 NO_LINKS_CREATED, `abortOnError` ile engelli çift varsa 409 BULK_LINK_BLOCKED
 * (ikisinde de gövde hata nesnesinin `data` alanındadır).
 */
export const createLinksBulk = (pid, body) => api.post(`${base(pid)}/links/bulk`, body)

/** İşlemin yalnız gerçekten oluşturduğu bağları sunucuda tek transaction ile geri alır. */
export const undoLinksBulk = (pid, batchId) => api.post(`${base(pid)}/links/bulk/undo`, { batchId })

/** Tek bağı kaldırır (geri al). Sunucu gerekçe ister (en az 3 harf / rakam). */
export const removeLink = (pid, linkId, reason) => deleteLink(pid, linkId, reason)

/** D1: bağ gerekçesini değiştirir (yalnız `rationale`; null = kaldır). Yanıt: güncel bağ satırı. */
export const updateLinkRationale = (pid, linkId, rationale) =>
  api.patch(`${base(pid)}/links/${encodeURIComponent(linkId)}`, { rationale })
