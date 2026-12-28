// ============================================================================
//  productTreeService.js — Ürün ağacı uçları (ANALIZ-2026-12-11/08-urun-agaci-tasarimi.md §4).
//  Hepsi /api/projects/:pid altında; apiClient üzerinden (hata gövdesi `err.data`, kod `err.code`:
//  COMPONENT_CYCLE / COMPONENT_DEPTH ...). Uç başına bir işlev.
// ============================================================================
import * as api from './apiClient.js'

const base = (pid) => `/projects/${pid}`
const enc = encodeURIComponent

/** -> [{ id, parentId, name, description, partNo, sortIndex, clearanceLevel, childCount, requirementCount, documentCount }] */
export const listComponents = (pid) => api.get(`${base(pid)}/components`)

/** body: { name, parentId?, partNo?, description? } -> bileşen */
export const createComponent = (pid, body) => api.post(`${base(pid)}/components`, body)

/** body: { name?, description?, partNo? } -> bileşen */
export const updateComponent = (pid, id, body) =>
  api.patch(`${base(pid)}/components/${enc(id)}`, body)

/**
 * Üst değiştirme + sıra tek işlemde. body: { parentId: string|null, index } -> { components }.
 * `index`: taşınan kalem eski yerinden ÇIKARILDIKTAN sonra yeni üstün çocuk listesindeki 0 tabanlı
 * yer (P(A,B,C) içinde A'yı C'nin arkasına taşımak: { parentId: P, index: 2 }).
 */
export const moveComponent = (pid, id, body) =>
  api.post(`${base(pid)}/components/${enc(id)}/move`, body)

/** -> { childCount, requirementCount, documentCount? } */
export const getComponentDeleteImpact = (pid, id) =>
  api.get(`${base(pid)}/components/${enc(id)}/delete-impact`)

/** Gerekçe zorunlu; etki özeti onay penceresinde gösterildiği için `force` ile gönderilir. */
export const listDeletedComponents = (pid) => api.get(`${base(pid)}/components/deletions`)
export const restoreComponent = (pid, id) =>
  api.post(`${base(pid)}/components/deletions/${enc(id)}/restore`, {})
export const deleteComponent = (pid, id, reason) =>
  api.del(`${base(pid)}/components/${enc(id)}`, { reason, force: true })

/** -> { partNo } */
export const suggestComponentPartNo = (pid, parentId) =>
  api.get(`${base(pid)}/components/suggest-part-no`, parentId ? { parentId } : undefined)

/** -> [{ componentId, documentId }] */
export const listComponentDocuments = (pid) => api.get(`${base(pid)}/component-documents`)

/** -> [{ id, code, title, status, typeCode, versionLabel }] */
export const listDocumentsOfComponent = (pid, id) =>
  api.get(`${base(pid)}/components/${enc(id)}/documents`)

/** body: { documentIds } -> { linked } */
export const linkComponentDocuments = (pid, id, documentIds) =>
  api.post(`${base(pid)}/components/${enc(id)}/documents`, { documentIds })

export const unlinkComponentDocument = (pid, id, documentId) =>
  api.del(`${base(pid)}/components/${enc(id)}/documents/${enc(documentId)}`)

/** -> { levels: [], isDefault? } (isDefault: adlar sunucu varsayılanı; eski sunucuda yok) */
export const getComponentLevels = (pid) => api.get(`${base(pid)}/component-levels`)

/** Yalnız proje yürütücüsü / belge yöneticisi. -> { levels }; yinelenen ad: 400 DUPLICATE_COMPONENT_LEVELS */
export const putComponentLevels = (pid, levels) =>
  api.put(`${base(pid)}/component-levels`, { levels })

/** Gereksinim <-> kalem bağı (var olan uç); componentId = null bağı kaldırır. */
export const linkRequirementsToComponent = (pid, componentId, requirementIds) =>
  api.post(`${base(pid)}/components/link-requirements`, { componentId, requirementIds })
