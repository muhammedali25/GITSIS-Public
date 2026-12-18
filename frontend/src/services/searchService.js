// ============================================================================
//  searchService.js — Aşama 2b-3 (Y-3): sunucu tarafı tam metin arama uçları.
//  Sözleşme: denetim/yol-haritasi/06-asama1-api-sozlesmesi.md, "2b-3 (ek)".
//    GET /projects/:pid/search   proje içinde
//    GET /me/search              üye olunan tüm projelerde
//  Çağrılar iptal edilebilir ({ signal }); ham HTTP yalnız apiClient içindedir.
// ============================================================================
import * as api from './apiClient.js'

export const SEARCH_TYPES = [
  'requirement',
  'testcase',
  'glossary',
  'documentNode',
  'document',
  'thread',
  'finding',
  'hazard',
]

const clean = (params = {}) => {
  const out = {}
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === '') continue
    out[k] = Array.isArray(v) ? v.join(',') : v
  }
  return out
}

/** params: { q, types?, status?, doc?, level?, fields?, limit?, cursor? } */
export const searchProject = (pid, params, options) =>
  api.get(
    `/projects/${encodeURIComponent(pid)}/search`,
    clean(params),
    options?.signal || options?.expectedActorId ? options : undefined,
  )

export const searchEverywhere = (params, options) =>
  api.get(
    '/me/search',
    clean(params),
    options?.signal || options?.expectedActorId ? options : undefined,
  )

/** İptal edilen isteğin hatası mı? (axios CanceledError ya da AbortError) */
export const isAbort = (err) =>
  err?.name === 'CanceledError' ||
  err?.name === 'AbortError' ||
  err?.code === 'ERR_CANCELED' ||
  err?.cause?.code === 'ERR_CANCELED'
