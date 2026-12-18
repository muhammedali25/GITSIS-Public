// ============================================================================
//  integrationService.js — Adım 11: dış sistem bağlantıları (OpenProject) ve klasik DOORS dosya alışverişi.
//  Sözleşme: denetim/yol-haritasi/18-baglantilar-api-sozlesmesi.md. Tüm çağrılar apiClient üzerindedir; hata
//  gövdesi `err.data` içindedir (ceiling, bindings, links, modules ...). Kullanıcı işlemleri (iş paketi
//  oluştur / bağla / yenile) dış çağrıyı BEKLEMEZ: 202 döner, iş kuyrukta işlenir.
// ============================================================================
import * as api from './apiClient.js'

const enc = encodeURIComponent
const P = (pid) => `/projects/${pid}`

// --- Sabitler (sözleşme §4, §5) ----------------------------------------------------------------
export const DIRECTIONS = ['push', 'pull', 'both']
export const ENTITY_TYPES = ['requirement', 'defect']
export const LINK_STATES = ['pending_create', 'pending_verify', 'linked', 'error', 'missing']
export const JOB_STATUSES = ['pending', 'running', 'done', 'dead']
export const JOB_KINDS = ['create_work_package', 'verify_link', 'pull_status', 'post_comment']
export const SEVERITIES = ['critical', 'major', 'minor', 'trivial']

// --- Yönetici: uçlar (§3) ------------------------------------------------------------------------
export const listEndpoints = () => api.get('/admin/integrations')
/** body: { kind, name, baseUrl, credential?, allowHttp?, maxClearance?, caPem?, timeoutMs?, isActive?, reason } */
export const createEndpoint = (body) => api.post('/admin/integrations', body)
/** body: { version, ...alanlar, credential? ('' = sil), reason } */
export const updateEndpoint = (id, body) => api.patch(`/admin/integrations/${enc(id)}`, body)
export const deleteEndpoint = (id, reason) => api.del(`/admin/integrations/${enc(id)}`, { reason })
/** Bağlantıyı sınar: { ok, kind, user }. Dış çağrıyı bekler (yapılandırma anı). */
export const testEndpoint = (id) =>
  api.post(`/admin/integrations/${enc(id)}/test`, {}, { timeout: 60000 })

// --- Proje lideri: bağlama (§4) ------------------------------------------------------------------
export const listBindableEndpoints = (pid) => api.get(`${P(pid)}/integrations/endpoints`)
export const listBindings = (pid) => api.get(`${P(pid)}/integrations/bindings`)
/** body: { endpointId, externalProjectId, externalProjectName?, direction?, mapping?, reason } */
export const createBinding = (pid, body) => api.post(`${P(pid)}/integrations/bindings`, body)
/** body: { version, externalProjectId?, direction?, mapping?, isActive?, reason } */
export const updateBinding = (pid, id, body) =>
  api.patch(`${P(pid)}/integrations/bindings/${enc(id)}`, body)
export const deleteBinding = (pid, id, reason) =>
  api.del(`${P(pid)}/integrations/bindings/${enc(id)}`, { reason })
/** Dış taraftan proje + tip + durum listeleri: { ok, project, types, statuses }. */
export const testBinding = (pid, id) =>
  api.post(`${P(pid)}/integrations/bindings/${enc(id)}/test`, {}, { timeout: 60000 })

// --- Öğe ↔ dış kayıt (§5) -------------------------------------------------------------------------
/** İş paketi oluşturma isteği (202 { link, job }). */
export const createWorkPackage = (pid, bindingId, entityType, entityId) =>
  api.post(`${P(pid)}/integrations/bindings/${enc(bindingId)}/work-packages`, {
    entityType,
    entityId,
  })
/** Var olan iş paketine bağlama isteği (202 { link, job }); externalId iş paketi numarasıdır. */
export const linkWorkPackage = (pid, bindingId, entityType, entityId, externalId) =>
  api.post(`${P(pid)}/integrations/bindings/${enc(bindingId)}/links`, {
    entityType,
    entityId,
    externalId: String(externalId),
  })
/**
 * Önbellekten okur (dış çağrı yok), satır başına değil TOPLU: kimlikler sorgu dizgesinde gider; sunucu üst
 * sınırı 1000'dir ama adres başlığı sınırı (≈16 KB) yüzünden 300'lük dilimlere bölünür.
 */
export const LINKS_CHUNK = 300
export async function listLinks(pid, entityType, entityIds) {
  const ids = [...new Set((entityIds || []).filter(Boolean))]
  const out = []
  for (let i = 0; i < ids.length; i += LINKS_CHUNK) {
    const r = await api.get(`${P(pid)}/integrations/links`, {
      entityType,
      entityIds: ids.slice(i, i + LINKS_CHUNK).join(','),
    })
    out.push(...(r?.data || []))
  }
  return out
}
/** Ayrıntı paneli: { links, jobs }. */
export const getItemIntegration = (pid, entityType, id) =>
  api.get(`${P(pid)}/integrations/items/${enc(entityType)}/${enc(id)}`)
/** body: { linkIds } ya da (lider) { bindingId } → 202 { jobs }. */
export const refreshLinks = (pid, body) => api.post(`${P(pid)}/integrations/links/refresh`, body)
export const removeLink = (pid, id, reason) =>
  api.del(`${P(pid)}/integrations/links/${enc(id)}`, { reason })
export const listJobs = (pid, status) =>
  api.get(`${P(pid)}/integrations/jobs`, status ? { status } : undefined)
export const retryJob = (pid, id) => api.post(`${P(pid)}/integrations/jobs/${enc(id)}/retry`, {})

// --- Klasik DOORS (§7) ---------------------------------------------------------------------------
const D = (pid) => `${P(pid)}/doors`
export const listDoorsProfiles = (pid) => api.get(`${D(pid)}/profiles`)
/** body: { key, name, content, reason } */
export const createDoorsProfile = (pid, body) => api.post(`${D(pid)}/profiles`, body)
/** body: { version, name?, content?, isActive?, reason } */
export const updateDoorsProfile = (pid, id, body) =>
  api.patch(`${D(pid)}/profiles/${enc(id)}`, body)
export const deleteDoorsProfile = (pid, id, reason) =>
  api.del(`${D(pid)}/profiles/${enc(id)}`, { reason })
export const exportDoorsProfileJson = (pid, id) =>
  api.downloadFile(`${D(pid)}/profiles/${enc(id)}/json`, { fallbackName: 'doors-profil.json' })
/** body: { profile: <gitsis-doors-profile-v1 JSON>, key?, name?, reason } */
export const importDoorsProfile = (pid, body) => api.post(`${D(pid)}/profiles/import`, body)

function doorsForm(file, fields = {}) {
  const form = new FormData()
  form.append('file', file)
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === '') continue
    form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
  }
  return form
}
/** Önizleme (yazmaz); fields: module?, apply?, sheetName?, headerRow? ... */
export const previewDoors = (pid, profileId, file, fields) =>
  api.upload(`${D(pid)}/profiles/${enc(profileId)}/preview`, doorsForm(file, fields), {
    timeout: 180000,
  })
/** Seçmeli uygulama; fields: module?, apply, fingerprint, abortOnError?, changeNote?, relations?, ... */
export const applyDoors = (pid, profileId, file, fields) =>
  api.upload(`${D(pid)}/profiles/${enc(profileId)}/apply`, doorsForm(file, fields), {
    timeout: 180000,
  })
/** DOORS'a geri dışa aktarma: format reqif | reqifz; module süzgeci isteğe bağlı → { blob, filename }. */
export const exportToDoors = (pid, profileId, { format = 'reqifz', module } = {}) =>
  api.downloadFile(`${D(pid)}/profiles/${enc(profileId)}/export`, {
    params: { format, ...(module ? { module } : {}) },
    fallbackName: `doors.${format}`,
  })
export const listDoorsIdentities = (pid, entityType, entityIds) =>
  api.get(`${D(pid)}/identities`, { entityType, entityIds: (entityIds || []).join(',') })
