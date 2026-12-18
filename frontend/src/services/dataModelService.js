// ============================================================================
//  dataModelService.js — Yapılandırılabilir veri modeli (1b) API çağrıları.
//  Sözleşme: denetim/yol-haritasi/10-veri-modeli-api-sozlesmesi.md. Tüm çağrılar apiClient üzerindedir.
//  Her değiştiren uç `{ ..., version }` döner; önbellek güncellemesi dataModelStore.js'te yapılır.
//  Hata gövdesi (`TYPE_IN_USE.usage`, `RULE_IN_USE.violations`, ...) `err.data` içindedir.
// ============================================================================
import * as api from './apiClient.js'

const base = (pid) => `/projects/${pid}/data-model`
const key = (k) => encodeURIComponent(k)

// --- Okuma ------------------------------------------------------------------
export const getDataModel = (pid) => api.get(base(pid))
export const getDataModelVersion = (pid) => api.get(`${base(pid)}/version`)
export const getDataModelUsage = (pid) => api.get(`${base(pid)}/usage`)
export const getDataModelCheck = (pid) => api.get(`${base(pid)}/check`)
export const getProfileDiff = (pid) => api.get(`${base(pid)}/profile-diff`)
/** params: { fromId | fromType, toId | toType, linkType } */
export const getAllowedLinks = (pid, params) => api.get(`${base(pid)}/allowed-links`, params)
export const checkLink = (pid, { fromId, toId, type }) =>
  api.post(`${base(pid)}/check-link`, { fromId, toId, type })

// --- Madde tipleri ------------------------------------------------------------
export const createItemType = (pid, body) => api.post(`${base(pid)}/item-types`, body)
export const updateItemType = (pid, k, body) => api.patch(`${base(pid)}/item-types/${key(k)}`, body)
export const deleteItemType = (pid, k, reason) =>
  api.del(`${base(pid)}/item-types/${key(k)}`, { reason })

// --- Bağ tipleri --------------------------------------------------------------
export const createLinkType = (pid, body) => api.post(`${base(pid)}/link-types`, body)
export const updateLinkType = (pid, k, body) => api.patch(`${base(pid)}/link-types/${key(k)}`, body)
export const deleteLinkType = (pid, k, reason) =>
  api.del(`${base(pid)}/link-types/${key(k)}`, { reason })

// --- Kurallar -----------------------------------------------------------------
export const createRule = (pid, body) => api.post(`${base(pid)}/rules`, body)
/** body: { allowed?, isPrimaryParentRule?, rank?, force?, reason? } */
export const updateRule = (pid, id, body) => api.patch(`${base(pid)}/rules/${id}`, body)
export const deleteRule = (pid, id, body) => api.del(`${base(pid)}/rules/${id}`, body)

// --- Profil ve uzlaştırma -----------------------------------------------------
export const applyProfileDiff = (pid) => api.post(`${base(pid)}/profile-diff/apply`, {})
export const reconcileDataModel = (pid) => api.post(`${base(pid)}/reconcile`, {})
