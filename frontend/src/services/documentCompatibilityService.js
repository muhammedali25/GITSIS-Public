import * as api from './apiClient.js'

const collection = (projectId) =>
  `/projects/${encodeURIComponent(projectId)}/document-compatibility`

const documentPath = (projectId, documentId) =>
  `${collection(projectId)}/${encodeURIComponent(documentId)}`

export function listDocumentCompatibility(projectId, config) {
  return api.get(collection(projectId), undefined, config)
}

export function previewDocumentCompatibility(projectId, documentId, selection, config) {
  return api.post(`${documentPath(projectId, documentId)}/preview`, selection, config)
}

// Replay the exact preview input. Suggested links are covered by its token.
export function applyDocumentCompatibility(
  projectId,
  documentId,
  selection,
  token,
  confirm,
  config,
) {
  return api.post(
    `${documentPath(projectId, documentId)}/apply`,
    { ...selection, token, confirm },
    config,
  )
}
