// ============================================================================
//  adminService.js — Issue #90: Admin paneli VERI servisi.
//  Backend #88 uclarini cagirir; tum istekler yalnizca systemRole='ADMIN' JWT
//  ile calisir (aksi halde backend 403 doner).
// ============================================================================
import * as api from './apiClient.js'

export const getLdapStatus = () => api.get('/admin/ldap')
export const testLdapConnection = (body) => api.post('/admin/ldap/test', body, { timeout: 180000 })
export const saveLdapSettings = (body) => api.put('/admin/ldap', body, { timeout: 180000 })
/** LDAP ayarlari okunamiyorsa (LDAP_SETTINGS_UNREADABLE): ayarlari gerekceyle sifirlar. */
export const resetLdapSettings = (reason) => api.del('/admin/ldap', { reason })
export const changeAdminPassword = (body) => api.post('/admin/password', body)

/** Tum kullanicilari listeler. */
export async function listUsers() {
  return api.get('/admin/users')
}

/** Yeni kullanıcı oluşturur. */
export async function createUser(body) {
  return api.post('/admin/users', body)
}

/** Kullanıcının rolünü, hesap bilgilerini veya parolasını günceller. */
export async function updateUser(id, body) {
  return api.patch(`/admin/users/${id}`, body)
}

/** Kişinin sahibi olduğu dokümanlar: { total, documents: [{ code, project }] }. */
export async function ownedDocuments(id) {
  return api.get(`/admin/users/${id}/owned-documents`)
}

/** Kilitli hesabin failedAttempts/lockedUntil alanlarini temizler. */
export async function unlockUser(id) {
  return api.post(`/admin/users/${id}/unlock`)
}

/** Kullaniciyi kalici olarak siler (yalnizca ADMIN; kendini/admin'i silemez). */
export async function deleteUser(id) {
  return api.del(`/admin/users/${id}`)
}

/** Auth/admin denetim kayitlarini listeler (sifre/token icermez). */
export async function listAuditLogs(params) {
  return api.get('/admin/audit-logs', params)
}

// --- AYRINTILI BILGI (permission debug/rapor icin) — Issue #101.
export async function resolveUserRole(params) {
  return api.get('/admin/resolve-role', params)
}

// --- Roller (Issue #101) -----------------------------------------------------

/** Butun rolleri listeler (hazir ve yoneticinin actigi). */
export async function listSystemRoles() {
  return api.get('/admin/system-roles')
}

/** Yeni rol olusturur: { key, name, permissions? }. */
export async function createSystemRole(body) {
  return api.post('/admin/system-roles', body)
}

/**
 * Rol guncelle: { name?, description?, permissions?, isActive?, confirmInUse? }.
 * Kullanilan rol kapatilirken sunucu 409 ROLE_CLOSE_CONFIRM ile { people, projects } doner.
 */
export async function updateSystemRole(key, body) {
  return api.patch(`/admin/system-roles/${key}`, body)
}

/** Rol siler (yalniz yoneticinin actigi roller, hazir rolleri backend reddeder). */
export async function deleteSystemRole(key) {
  return api.del(`/admin/system-roles/${key}`)
}

// --- Silinen projelerin arsivlenmis denetim izi (BSL-26) --------------------
/** [{ id, projectId, projectName, reason, actorName, archivedAuditRows, deletedAt }] */
export const listProjectDeletions = () => api.get('/admin/project-deletions')

/** Arsivlenmis denetim izini indirir: { blob, filename } (format: 'csv' | 'jsonl'). */
export function downloadProjectDeletionAudit(id, format = 'csv') {
  return api.downloadFile(`/admin/project-deletions/${encodeURIComponent(id)}/audit`, {
    params: { format },
    fallbackName: `archived-audit.${format}`,
  })
}

// --- Lidersiz proje kurtarma (Faz 0) -------------------------------------------
/** [{ id, name, createdAt, memberCount, leads:[{userId,name,username}], orphaned }] — icerik OKUNMAZ. */
export const listAdminProjects = () => api.get('/admin/projects')

/** Projeye lider atar (kullanici uye degilse eklenir). Yanit: { ok, changed, projectId, leads }. */
export const assignProjectLead = (projectId, userId) =>
  api.post(`/admin/projects/${encodeURIComponent(projectId)}/lead`, { userId })

// --- Adım 10 (16 §2): parola politikası ------------------------------------------------------
export const getPasswordPolicy = () => api.get('/admin/password-policy')
/** body: { policy?: Partial<PasswordPolicy>, reset?: true, reason } */
export const savePasswordPolicy = (body) => api.put('/admin/password-policy', body)

// --- Adım 10 (16 §3): kurum proje şablonları -----------------------------------------------
export const listProjectTemplates = (params) => api.get('/project-templates', params)
export const getProjectTemplate = (id) => api.get(`/project-templates/${id}`)
export const exportProjectTemplate = (id) =>
  api.downloadFile(`/project-templates/${id}/export`, { fallbackName: 'project-template.json' })
/** body: { key, name, description?, content } */
export const importProjectTemplate = (body) => api.post('/project-templates/import', body)
/** body: { name?, description?, isActive? } */
export const updateProjectTemplate = (id, body) => api.patch(`/project-templates/${id}`, body)
export const deleteProjectTemplate = (id, reason) => api.del(`/project-templates/${id}`, { reason })
/** Kaynak projenin yapısını şablon olarak kaydeder: { key, name, description? }. */
export const saveProjectAsTemplate = (pid, body) =>
  api.post(`/projects/${pid}/project-template`, body)
