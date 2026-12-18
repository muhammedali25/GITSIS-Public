// ============================================================================
//  queryService.js — Adım 12 (sözleşme 19 §3 sorgu uçları, §4 hücrede düzenleme). Yol ve alan adları
//  sözleşmedeki ve backend/src/queryRoutes.js, cellEdit.js'deki gibidir; tüm erişim apiClient üzerinden.
//    entity: 'requirement' | 'testcase' | 'defect' | 'document'
// ============================================================================
import * as api from './apiClient.js'

const base = (pid) => `/projects/${pid}`

/** Yazarken: ayrıştırma ağacı, normalleştirilmiş metin, konumlu hata. Her zaman 200. */
export const validateQuery = (pid, entity, q, config) =>
  api.post(`${base(pid)}/query/validate`, { entity, q }, config)

/** Çalıştır: { entity, q, sort?, limit?, cursor?, columns? } -> { rows, total, nextCursor, query, warnings, highlight, stats }. */
export const runQuery = (pid, body, config) => api.post(`${base(pid)}/query`, body, config)

/** Alanlar, işleçler, yüklemler, anahtar sözcükler, değer önerileri (entity başına bir kez). */
export const getQuerySchema = (pid, entity, config) =>
  api.get(`${base(pid)}/query/schema`, { entity }, config)

/** Tek alan için değer önerisi (otomatik tamamlama). */
export const suggestQuery = (pid, entity, field, prefix, config) =>
  api.get(`${base(pid)}/query/suggest`, { entity, field, prefix, limit: 12 }, config)

const entityPath = { requirement: 'requirements', testcase: 'testcases' }

/** §4.1 tek alan düzenleme (PUT ile aynı yol): { field, changed, contentChanged, version, row }. */
export const patchItemField = (pid, entity, id, body) =>
  api.patch(`${base(pid)}/${entityPath[entity]}/${id}/field`, body)

/** §4.2 toplu düzenlenebilirlik: satır başına istek YOK; en çok 1000 kimlik. */
export const getEditability = (pid, entity, ids, config) =>
  api.post(`${base(pid)}/editability`, { entity, ids }, config)

/** Tek satırı liste biçiminde yeniler (sürüm çakışması sonrası). */
export const getItemRow = (pid, entity, id, config) =>
  config === undefined
    ? api.get(`${base(pid)}/${entityPath[entity]}/${id}`)
    : api.get(`${base(pid)}/${entityPath[entity]}/${id}`, undefined, config)
