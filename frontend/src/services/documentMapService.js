// ============================================================================
//  documentMapService.js — Belge haritası: belgeler + belge bağları + blok konumları.
//  Sözleşme: denetim/belge-haritasi/SOZLESME.md §2. Tüm çağrılar apiClient üzerindedir;
//  hata gövdesi `err.data`, kod `err.code` içindedir (DOCUMENT_LINK_SELF / _EXISTS / _CYCLE).
// ============================================================================
import * as api from './apiClient.js'
import { readSession } from './sessionStore.js'

const base = (pid) => `/projects/${pid}`
const enc = encodeURIComponent

/** Bağ türleri (okuma yönü: FROM karşılar / doğrular / atıf yapar TO). */
export { LINK_KINDS } from '../utils/documentRelations.js'
/** PUT /document-map/positions tek istekte en çok bu kadar konum kabul eder. */
export const MAX_POSITIONS_PER_SAVE = 500

/**
 * { documents (color ile), links, annotations, canEdit }. `params` (isteğe bağlı): { status, q }.
 * Harita süzgeci istemcide uygulanır (süzülenler soluklaşır, kaybolmaz); parametre yalnız geçilir.
 */
export const getDocumentMap = (pid, params) =>
  params ? api.get(`${base(pid)}/document-map`, params) : api.get(`${base(pid)}/document-map`)

/** body: { fromDocumentId, toDocumentId, kind, customName?, note? } -> bağ (coverage + suspect ile). */
export const createDocumentLink = (pid, body) => api.post(`${base(pid)}/document-links`, body)

/** body: { kind?, customName?, note?, fromDocumentId?, toDocumentId? } -> bağ */
export const updateDocumentLink = (pid, linkId, body) =>
  api.patch(`${base(pid)}/document-links/${enc(linkId)}`, body)

/** Bağ silme gerekçesi zorunludur (diğer bağ silmeleri gibi). */
export const deleteDocumentLink = (pid, linkId, reason) =>
  api.del(`${base(pid)}/document-links/${enc(linkId)}`, { reason })

/** positions: [{ documentId, x, y, color? }] -> { saved } (color: '' | DOC_COLORS) */
export const saveDocumentMapPositions = (pid, positions, frame) =>
  api.put(`${base(pid)}/document-map/positions`, { positions, ...(frame ? { frame } : {}) })

/** Sayfa kapanırken bekleyen konumlar: `keepalive` istek sayfayla birlikte iptal olmaz. */
export function saveDocumentMapPositionsKeepalive(pid, positions) {
  try {
    const s = readSession()
    fetch(`/api${base(pid)}/document-map/positions`, {
      method: 'PUT',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...(s?.accessToken ? { Authorization: `Bearer ${s.accessToken}` } : {}),
      },
      body: JSON.stringify({ positions }),
    }).catch(() => {})
  } catch {
    /* en iyi çaba */
  }
}

/** Not / çerçeve: body { kind: 'frame'|'note', x, y, w, h, text?, color? } -> 201 not. */
export const createMapAnnotation = (pid, body) =>
  api.post(`${base(pid)}/document-map/annotations`, body)

/** body: { x?, y?, w?, h?, text?, color? } -> not */
export const updateMapAnnotation = (pid, id, body) =>
  api.patch(`${base(pid)}/document-map/annotations/${enc(id)}`, body)

/** -> 204 */
export const deleteMapAnnotation = (pid, id) =>
  api.del(`${base(pid)}/document-map/annotations/${enc(id)}`)

/** Belgeyi çoğalt: body { title?, withLinks? } -> 201 yeni belge. */
export const duplicateSpecDocument = (pid, docId, body) =>
  api.post(`${base(pid)}/spec-documents/${enc(docId)}/duplicate`, body)
