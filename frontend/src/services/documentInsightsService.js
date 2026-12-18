import { get } from './apiClient.js'

const READINESS_PAGE_SIZE = 25
const documentPath = (pid, documentId) =>
  `/projects/${encodeURIComponent(pid)}/spec-documents/${encodeURIComponent(documentId)}`

export const getDocumentHealth = (pid, documentId, { signal } = {}) =>
  get(`${documentPath(pid, documentId)}/health`, undefined, { signal })

export const getDocumentReadiness = (pid, documentId, { check, offset = 0, signal } = {}) =>
  get(
    `${documentPath(pid, documentId)}/readiness`,
    { ...(check ? { check } : {}), offset, limit: READINESS_PAGE_SIZE },
    { signal },
  )
