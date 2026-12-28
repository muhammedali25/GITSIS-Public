// ============================================================================
//  adminPlusService.js — 50 madde (38–44) veri servisi: şifremi unuttum, sistem
//  denetim kaydı (süzgeç + sayfa + dışa aktarım), sistem durumu, yedekleme, proje
//  arşivi, içerikli kopya ve çöp kutusu toplu işlemi. Uçlar: backend/src/adminPlus.js.
// ============================================================================
import * as api from '../services/apiClient.js'
import { errorText } from '../utils/errors.js'

// --- 38: şifremi unuttum ------------------------------------------------------
export const requestPasswordReset = (username) => api.post('/auth/password-reset', { username })
export const completePasswordReset = (token, newPassword) =>
  api.post('/auth/password-reset/complete', { token, newPassword })
export const listPasswordResets = (params) => api.get('/admin/password-resets', params)
export const resolvePasswordReset = (id, outcome, note) =>
  api.post(`/admin/password-resets/${encodeURIComponent(id)}/resolve`, { outcome, note })

// --- 39: sistem denetim kaydı ----------------------------------------------------
/** Boş süzgeçleri atar (sunucu boş değeri hata saymaz ama URL sade kalsın). */
export function auditParams(filters = {}) {
  const out = {}
  for (const [k, v] of Object.entries(filters))
    if (v !== undefined && v !== null && v !== '') out[k] = v
  return out
}
export const listAuditPage = (filters, cursor, limit = 100) =>
  api.get('/admin/audit-logs/page', {
    ...auditParams(filters),
    limit,
    ...(cursor ? { cursor } : {}),
  })
export const listAuditActions = () => api.get('/admin/audit-logs/actions')
export const exportAuditLogs = (filters, format) =>
  api.downloadFile('/admin/audit-logs/export', {
    params: { ...auditParams(filters), format },
    fallbackName: `system-audit.${format}`,
    timeout: 600000,
  })

// --- 40 / 41: sistem durumu, yedekleme --------------------------------------------
export const getSystemStatus = (probe = false) =>
  api.get('/admin/system-status', probe ? { probe: 1 } : undefined, { timeout: 30000 })
export const getBackupInfo = () => api.get('/admin/backup')
export const runBackupNow = () => api.post('/admin/backup/run', {})
/** Yedeklerin başka bir sistemle alındığı beyanı (57). */
export const setExternalBackup = (external) => api.put('/admin/backup/external', { external })

// --- 42: arşiv --------------------------------------------------------------------
export const archiveProject = (pid, reason) => api.post(`/projects/${pid}/archive`, { reason })
export const unarchiveProject = (pid, reason) => api.post(`/projects/${pid}/unarchive`, { reason })
export const adminArchiveProject = (pid, reason) =>
  api.post(`/admin/projects/${pid}/archive`, { reason })
export const adminUnarchiveProject = (pid, reason) =>
  api.post(`/admin/projects/${pid}/unarchive`, { reason })

// --- 43: içerikli kopya --------------------------------------------------------------
export const cloneProject = (pid, body) =>
  api.post(`/projects/${pid}/clone`, body, { timeout: 600000 })

// --- X23: üyeyi çıkarma ------------------------------------------------------------------
/** Gövde {confirm: true, replacementId?}: açık iş onayı. Onaysız istek 409 MEMBER_HAS_OPEN_WORK döner. */
export const removeProjectMember = (pid, userId, body) =>
  api.del(`/projects/${pid}/members/${userId}`, body)

// --- 44: çöp kutusu toplu ----------------------------------------------------------------
export const trashBulk = (pid, body) =>
  api.post(`/projects/${pid}/trash/bulk`, body, { timeout: 300000 })

// --- Hata metni ---------------------------------------------------------------------------
const PLUS_CODES = [
  'RESET_TOKEN_INVALID',
  'RESET_NOT_APPLIED',
  'PROJECT_ARCHIVED',
  'ALREADY_ARCHIVED',
  'NOT_ARCHIVED',
  'CLONE_TOO_LARGE',
  'CLONE_REQUIRES_FULL_CLEARANCE',
  'CLONE_BUSY',
  'CREATE_PROJECT_DENIED',
  'CODE_PREFIX_REQUIRED',
  'BACKUP_NOT_CONFIGURED',
  'BACKUP_RUNNING',
  'CONFIRM_COUNT_MISMATCH',
  'PROJECT_LEAD_REQUIRED',
  'RESET_REQUEST_CLOSED',
]
/** Bu alanın kodları kendi anahtarlarıyla (ap.err.*); diğerleri ortak errorText ile çevrilir. */
export function plusErrorText(err, t, fallback = '') {
  if (err?.code && PLUS_CODES.includes(err.code))
    return t(`adp.err.${err.code}`, { max: err?.data?.max ?? '' })
  return errorText(err, t, fallback)
}
