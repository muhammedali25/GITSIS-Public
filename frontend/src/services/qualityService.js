// ============================================================================
//  qualityService.js — Aşama 6 (14-yazim-kalitesi-api-sozlesmesi.md): zengin metin çözümü ve
//  görseller, geri atıflar, yazım kalitesi (kurallar, ayar, canlı ipucu, öğe sonucu, toplu iş,
//  özet, liste, TBD, yakın kopya, eğilim, muafiyet), sözlük kullanımı ve yerel model önerisi.
//  Ham HTTP yalnız apiClient içindedir; hata gövdesi `err.data` içindedir.
// ============================================================================
import * as api from './apiClient.js'
import { notifyWaiversChanged } from './qualityEvents.js'

const enc = encodeURIComponent
const P = (pid) => `/projects/${enc(pid)}`

export const ENTITY_TYPES = ['requirement', 'testcase']
export const SEVERITIES = ['blocking', 'major', 'minor', 'info']

// --- Zengin metin (§2) -----------------------------------------------------------------------
/** Yazmaz: sunucunun saklayacağı biçim + düz metin + atıf kümeleri. */
export const sanitizeRich = (pid, html) => api.post(`${P(pid)}/rich-text/sanitize`, { html })
/** Tek toplu çözüm: { itemIds, documentIds, nodeIds, fileIds } (her biri en çok 500). */
export const resolveRich = (pid, body) => api.post(`${P(pid)}/rich-text/resolve`, body)
/** Kimlik doğrulamalı görsel sunumu: Blob (düz <img src> kullanılmaz). */
export const fetchRichImage = (pid, fileId) =>
  api.downloadBlob(`${P(pid)}/rich-text/files/${enc(fileId)}`)

// --- Geri atıf (§3) --------------------------------------------------------------------------
export const getReferences = (pid, entityType, id) =>
  api.get(`${P(pid)}/references/${enc(entityType)}/${enc(id)}`)
export const checkReferences = (pid) => api.get(`${P(pid)}/references/check`)

// --- Kalite: ayar ve kurallar (§4, §6) ----------------------------------------------------------
export const getQualityRules = (pid) => api.get(`${P(pid)}/quality/rules`)
export const getQualitySettings = (pid) => api.get(`${P(pid)}/quality/settings`)
// expectedHash: GET'in settingsHash'i; arada değiştiyse sunucu 409 VERSION_CONFLICT döner.
export const putQualitySettings = (pid, settings, reason, expectedHash) =>
  api.put(`${P(pid)}/quality/settings`, {
    settings,
    reason,
    ...(typeof expectedHash === 'string' ? { expectedHash } : {}),
  })
export const getAmbiguityWords = (pid) => api.get(`${P(pid)}/quality/ambiguity-words`)
export const importAmbiguityWords = (pid, words, mode, reason) =>
  api.post(`${P(pid)}/quality/ambiguity-words/import`, { words, mode, reason })

// --- Kalite: çözümleme ------------------------------------------------------------------------
/** Canlı düzenleyici ipucu; yazmaz. body: { text | html, language?, level?, itemType?, entityType?, entityId? }. */
export const analyzeText = (pid, body, { signal } = {}) =>
  api.post(`${P(pid)}/quality/analyze-text`, body, signal ? { signal } : undefined)
export const getItemQuality = (pid, entityType, id) =>
  api.get(`${P(pid)}/quality/items/${enc(entityType)}/${enc(id)}`)
export const analyzeItem = (pid, entityType, id) =>
  api.post(`${P(pid)}/quality/items/${enc(entityType)}/${enc(id)}/analyze`, {})

// --- Kalite: toplu iş -------------------------------------------------------------------------
export const startQualityJob = (pid, body) => api.post(`${P(pid)}/quality/jobs`, body)
export const getQualityJob = (pid, jobId) => api.get(`${P(pid)}/quality/jobs/${enc(jobId)}`)
export const cancelQualityJob = (pid, jobId) => api.del(`${P(pid)}/quality/jobs/${enc(jobId)}`)

// --- Kalite: raporlar -------------------------------------------------------------------------
export const getQualitySummary = (pid, documentId) =>
  api.get(`${P(pid)}/quality/summary`, documentId ? { documentId } : undefined)
/** Belgenin onaysız maddelerindeki açık bulguların anlık özeti; yazmaz. */
export const getOpenFindings = (pid, documentId) =>
  api.get(`${P(pid)}/quality/open-findings`, { documentId })
export const listQualityFindings = (pid, params = {}) =>
  api.get(`${P(pid)}/quality/findings`, cleanParams(params))
export const downloadQualityFindings = (pid, params = {}, lang = 'tr') =>
  api.downloadFile(`${P(pid)}/quality/findings`, {
    params: { ...cleanParams(params), format: 'xlsx', lang },
    fallbackName: 'Kalite-bulgulari.xlsx',
  })
export const getTbdList = (pid, documentId) =>
  api.get(`${P(pid)}/quality/tbd`, documentId ? { documentId } : undefined)
export const getDuplicates = (pid, documentId) =>
  api.get(`${P(pid)}/quality/duplicates`, documentId ? { documentId } : undefined)
export const getQualityTrend = (pid, documentId) =>
  api.get(`${P(pid)}/quality/trend`, { documentId })

// --- Kalite: muafiyet -------------------------------------------------------------------------
// Başarılı değişiklik, açık bulguyu gösteren öbür yüzeylere duyurulur.
const announce = (result) => {
  notifyWaiversChanged()
  return result
}
export const waiveFinding = (pid, body) =>
  api.post(`${P(pid)}/quality/waivers`, body).then(announce)
export const removeWaiver = (pid, waiverId, reason) =>
  api.del(`${P(pid)}/quality/waivers/${enc(waiverId)}`, { reason }).then(announce)

// --- Sözlük kullanımı (§8) -----------------------------------------------------------------------
export const getGlossaryOccurrences = (pid, { entityType, id, documentId }) =>
  api.get(`${P(pid)}/glossary-usage/occurrences`, documentId ? { documentId } : { entityType, id })
export const getTermUsage = (pid, termId) =>
  api.get(`${P(pid)}/glossary-usage/terms/${enc(termId)}`)
/** { counts: { terimId: öğe sayısı }, scannedItems }; hiç geçmeyen terim `counts` içinde yoktur. */
export const getTermUsageCounts = (pid) => api.get(`${P(pid)}/glossary-usage/counts`)
export const getUnusedTerms = (pid) => api.get(`${P(pid)}/glossary-usage/unused`)
export const getTermCandidates = (pid, minCount = 3) =>
  api.get(`${P(pid)}/glossary-usage/candidates`, { minCount })
export const getAbbreviations = (pid, documentId) =>
  api.get(`${P(pid)}/glossary-usage/abbreviations`, { documentId })

// --- Yerel model önerisi (§9) --------------------------------------------------------------------
export const AI_TASKS = ['rewrite', 'split', 'verification']
/** Yalnız öneri döner, öğeye yazmaz. body: { task, entityType, id, findingIds?, lang? }. */
export const aiAssist = (pid, body) => api.post(`${P(pid)}/ai/assist`, body)

function cleanParams(params) {
  const out = {}
  for (const [k, v] of Object.entries(params || {}))
    if (v !== undefined && v !== null && v !== '') out[k] = v
  return out
}
