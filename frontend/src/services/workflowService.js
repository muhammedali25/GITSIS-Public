// ============================================================================
//  workflowService.js — Adım 10 / 5b: yapılandırılabilir yaşam döngüsü API çağrıları.
//  Sözleşme: denetim/yol-haritasi/15-yasam-dongusu-api-sozlesmesi.md. Tüm çağrılar apiClient
//  üzerindedir; hata gövdesi `err.data` içindedir (unmet, inUse, field, holder ...).
//  Öğe tipi: 'requirement' | 'testcase' | 'document' (Ek A.1; diğerleri sunucuda 400 INVALID_ENTITY_TYPE).
// ============================================================================
import * as api from './apiClient.js'
import { cachedRead } from '../utils/readCache.js'

const enc = encodeURIComponent
const base = (pid) => `/projects/${pid}`

export const WORKFLOW_ENTITY_TYPES = ['requirement', 'testcase', 'document']

// --- Tanımlar (§3) ----------------------------------------------------------------------
export const listWorkflows = (pid) => api.get(`${base(pid)}/workflows`)
export const checkWorkflows = (pid) => api.get(`${base(pid)}/workflows/check`)
export const validateWorkflow = (pid, workflow) =>
  api.post(`${base(pid)}/workflows/validate`, { workflow })
export const createWorkflow = (pid, body) => api.post(`${base(pid)}/workflows`, body)
/** body: { name?, description?, appliesTo?, isDefault?, isActive?, states?, transitions?, resetState?, expectedVersion?, force?, reason? } */
export const updateWorkflow = (pid, key, body) =>
  api.put(`${base(pid)}/workflows/${enc(key)}`, body)
export const deleteWorkflow = (pid, key, reason) =>
  api.del(`${base(pid)}/workflows/${enc(key)}`, { reason })

// --- Öğe (§4) ---------------------------------------------------------------------------
const item = (pid, type, id) => `${base(pid)}/workflow/items/${enc(type)}/${enc(id)}`
export const getItemWorkflow = (pid, type, id) =>
  cachedRead(item(pid, type, id), null, () => api.get(item(pid, type, id)))
/** body: { transition? | to?, reason?, password?, expectedVersion? } */
export const transitionItem = (pid, type, id, body) =>
  api.post(`${item(pid, type, id)}/transition`, body)
export const getItemWorkflowHistory = (pid, type, id) => api.get(`${item(pid, type, id)}/history`)
/** Toplu durum: ids verilmezse projenin tümü (≤ 20000). Tek çağrı; görünmeyen öğe listede yoktur. */
export const getItemStates = (pid, type, ids) =>
  api.get(`${base(pid)}/workflow/item-states`, {
    entityType: type,
    ...(ids?.length ? { ids: ids.join(',') } : {}),
  })

/**
 * Ek A.5 — toplu geçiş (≤ 500, tek transaction, satır bazında sonuç).
 * body: { entityType, ids? | items?: [{ id, expectedVersion? }], transition? | to?, reason?, password?, abortOnError? }
 * Yanıt: { ok, batchId, applied, blocked, signed, results: [{ id, code?, ok, transition?, from?, to?, error? }] }
 */
export const bulkTransition = (pid, body) => api.post(`${base(pid)}/workflow/bulk-transition`, body)
