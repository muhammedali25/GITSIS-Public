// ============================================================================
//  chainService.js — Belge zinciri (Aşama 1) uçları: müşteri belgesinden madde
//  çıkarma, uyum matrisi, izlenebilirlik / doğrulama matrisi raporları, belge
//  tipleri ve proje profili. Sözleşme: denetim/yol-haritasi/06-asama1-api-sozlesmesi.md
//  Tüm çağrılar apiClient üzerinden gider; ham HTTP burada yoktur.
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'
import { joinPlannedMethods } from '../utils/plannedMethods.js'

const P = (pid) => `/projects/${pid}`

// --- Taksonomi (planlanan yöntem, uyum durumu etiketleri) -------------------
export const getTaxonomy = () => cachedRead('/taxonomy', null, () => api.get('/taxonomy'))

// --- Profil kataloğu ve belge tipleri (§1) ----------------------------------
export const listDocumentProfiles = () => api.get('/document-profiles')
export const listDocumentTypes = (pid) => api.get(`${P(pid)}/document-types`)
export const createDocumentType = (pid, body) => api.post(`${P(pid)}/document-types`, body)
export const updateDocumentType = (pid, key, body) =>
  api.patch(`${P(pid)}/document-types/${encodeURIComponent(key)}`, body)
export const deleteDocumentType = (pid, key) =>
  api.del(`${P(pid)}/document-types/${encodeURIComponent(key)}`)
export const applyProfile = (pid, profile) =>
  api.post(`${P(pid)}/document-types/apply-profile`, { profile })

// --- Belge kabı listesi (önceki revizyon seçimi, hedef belge) (§2) ----------
export const listSpecDocuments = (pid, params, config) =>
  config
    ? api.get(`${P(pid)}/spec-documents`, params, config)
    : cachedRead(`${P(pid)}/spec-documents`, params, () =>
        api.get(`${P(pid)}/spec-documents`, params),
      )

// --- Müşteri belgesinden madde çıkarma (§7) ---------------------------------
export const createIngestion = (pid, body) => api.post(`${P(pid)}/ingestions`, body)
export const rescanImages = (pid, body, config) =>
  api.post(`${P(pid)}/ingestion/rescan-images`, body, config)
/** 2.2: kaynak dosyadaki başlıklı tablolar ve sütun rol önerisi (yalnız okur). */
export const detectTables = (pid, sourceDocumentId) =>
  api.post(`${P(pid)}/ingestion/tables`, { sourceDocumentId })
export const listIngestions = (pid, params) => api.get(`${P(pid)}/ingestions`, params)
export const getIngestion = (pid, id) => api.get(`${P(pid)}/ingestions/${id}`)
export const getIngestionCandidateImage = (
  pid,
  proposalId,
  candidateId,
  index,
  version,
  config,
) => {
  const enc = encodeURIComponent
  const path = `${P(enc(pid))}/ingestions/${enc(proposalId)}/candidates/${enc(candidateId)}/images/${enc(index)}`
  return api.downloadBlob(`${path}?version=${enc(version)}`, config)
}
export const patchCandidates = (pid, id, body) =>
  api.patch(`${P(pid)}/ingestions/${id}/candidates`, body)
// Large imports can use the full 120 s transaction plus file processing
// and post-commit checks. Keep the normal timeout for unrelated requests.
export const commitIngestion = (pid, id, body) =>
  api.post(`${P(pid)}/ingestions/${id}/commit`, body, { timeout: 180_000 })
export const discardIngestion = (pid, id, reason) =>
  api.del(`${P(pid)}/ingestions/${id}`, { reason })

// --- Uyum matrisi (§9) -------------------------------------------------------
export const getCompliance = (pid, params) => api.get(`${P(pid)}/compliance`, params)
export const putCompliance = (pid, requirementId, body) =>
  api.put(`${P(pid)}/compliance/${requirementId}`, body)
export const patchComplianceBulk = (pid, items) => api.patch(`${P(pid)}/compliance`, { items })

// --- Matris raporları (§10) --------------------------------------------------
export const getTraceMatrix = (pid, params) =>
  api.get(`${P(pid)}/reports/traceability-matrix`, params)
export const getVerificationMatrix = (pid, params, config) =>
  config
    ? api.get(`${P(pid)}/reports/verification-matrix`, params, config)
    : api.get(`${P(pid)}/reports/verification-matrix`, params)

/** Dışa aktarma dosyası: { blob, filename, contentType } (Authorization başlığı gerektirir). */
export const downloadExport = (pid, path, params, fallbackName, config) =>
  api.downloadFile(`${P(pid)}${path}`, { params, fallbackName, ...config })

export const complianceExportPath = '/compliance/export'
export const traceMatrixExportPath = '/reports/traceability-matrix'
export const verificationMatrixExportPath = '/reports/verification-matrix'

// --- Planlanan doğrulama yöntemi (mevcut gereksinim güncelleme ucu) ----------
//  VerifRow sürüm taşımadığı için önce güncel sürüm okunur, ardından expectedVersion ile yazılır.
export const getRequirementVersion = async (pid, id, config) => {
  const path = `${P(pid)}/requirements/${id}`
  const requirement = await (config ? api.get(path, undefined, config) : api.get(path))
  return requirement?.version
}
export const setPlannedMethod = (pid, id, method, expectedVersion, config) => {
  const path = `${P(pid)}/requirements/${id}`
  const data = {
    // Kanonik virgüllü metin ("T,A") ya da null.
    plannedVerificationMethod: joinPlannedMethods(method),
    ...(expectedVersion != null ? { expectedVersion } : {}),
  }
  return config ? api.put(path, data, config) : api.put(path, data)
}
