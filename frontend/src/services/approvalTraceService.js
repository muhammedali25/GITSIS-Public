// ============================================================================
//  approvalTraceService.js — 50 madde (31–37): onay devri, imza özeti, bağsız madde raporu,
//  bağ önerileri. Tüm çağrılar apiClient üzerindedir (oturum, CSRF ve hata biçimi ortak).
// ============================================================================
import * as api from './apiClient.js'

const P = (pid) => `/projects/${pid}`

/** İmza özeti verisi (json). */
export const getSignOff = (pid, docId) =>
  api.get(`${P(pid)}/spec-documents/${docId}/approval/sign-off`)

/** İmza özeti dosyası (html yazdırma görünümü | xlsx): { blob, filename }. */
export const downloadSignOff = (pid, docId, format, lang) =>
  api.downloadFile(`${P(pid)}/spec-documents/${docId}/approval/sign-off`, {
    params: { format, lang },
    fallbackName: format === 'xlsx' ? 'onay-imza-ozeti.xlsx' : 'onay-imza-ozeti.html',
  })

/** Bağsız madde raporu (json). */
export const getOrphanReport = (pid, params = {}) => api.get(`${P(pid)}/reports/orphans`, params)
export const orphanExportPath = '/reports/orphans'

/** Bağ kur önerileri: { sourceId, documentId | type, limit? } */
export const getLinkSuggestions = (pid, params, config) =>
  config
    ? api.get(`${P(pid)}/reports/link-suggestions`, params, config)
    : api.get(`${P(pid)}/reports/link-suggestions`, params)
