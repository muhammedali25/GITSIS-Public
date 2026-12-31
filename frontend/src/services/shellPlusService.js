// ============================================================================
//  shellPlusService.js — Kabuk+ (sık kullanılanlar, kullanıcı dili, sağlık yoklaması).
//    GET/PUT/DELETE /api/me/favorites · PUT /api/me/language · GET /api/health
//  Sağlık yoklaması oturumsuzdur ve axios arayüzlerinden (yenileme / bildirim) geçmez:
//  bağlantı kopukken kendi hatası başka bir akışı tetiklemesin.
// ============================================================================
import * as api from './apiClient.js'

const enc = encodeURIComponent

export const listFavorites = (params) => api.get('/me/favorites', params)
export const addFavorite = ({ projectId, entityType, entityId }) =>
  api.put('/me/favorites', { projectId, entityType, entityId })
export const removeFavorite = (entityType, entityId) =>
  api.del(`/me/favorites/${enc(entityType)}/${enc(entityId)}`)

export const saveLanguage = (language, expectedActorId) =>
  api.put('/me/language', { language }, { expectedActorId })

/** Sunucu ayakta mı? (`/api/health`; ağ hatası ya da 5xx -> false). */
export async function probeHealth(timeoutMs = 5000) {
  if (typeof fetch !== 'function') return true
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null
  try {
    const res = await fetch('/api/health', { cache: 'no-store', signal: ctl?.signal })
    return res.ok
  } catch {
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}
