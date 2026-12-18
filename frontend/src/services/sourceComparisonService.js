import { get } from './apiClient.js'

export const SOURCE_CHUNK_LENGTH = 20000

const path = (projectId, documentId) =>
  `/projects/${encodeURIComponent(projectId)}/spec-documents/${encodeURIComponent(documentId)}/source-map`

export function getSourceChunk(projectId, documentId, offset, signal) {
  return get(path(projectId, documentId), { offset, length: SOURCE_CHUNK_LENGTH }, { signal })
}

export function getSourceRange(projectId, documentId, { start, end }, signal) {
  return get(`${path(projectId, documentId)}/range`, { start, end }, { signal })
}
