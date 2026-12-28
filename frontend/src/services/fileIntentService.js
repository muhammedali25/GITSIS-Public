import * as api from './apiClient.js'
import { invalidateReads } from '../utils/readCache.js'
import { invalidateDocumentScope } from '../hooks/useDocumentScope.js'
import { corruptText, isCorruptError } from '../utils/corruptFile.js'

const links = (pid, docId) =>
  `/projects/${encodeURIComponent(pid)}/spec-documents/${encodeURIComponent(docId)}/file-links`

export const listFileLinks = (pid, docId) => api.get(links(pid, docId))
async function changed(pid, request) {
  const result = await request
  invalidateReads(`/projects/${encodeURIComponent(pid)}/spec-documents`)
  invalidateDocumentScope(pid)
  return result
}
export const linkFile = (pid, docId, fileId, headingId, inline = false) =>
  changed(pid, api.post(links(pid, docId), { fileId, headingId: headingId || null, inline }))
export const detachFile = (pid, docId, linkId, reason) =>
  changed(pid, api.del(`${links(pid, docId)}/${encodeURIComponent(linkId)}`, { reason }))
export const attachRequirementFile = (pid, id, fileId) =>
  changed(
    pid,
    api.post(
      `/projects/${encodeURIComponent(pid)}/requirements/${encodeURIComponent(id)}/file-links`,
      { fileId },
    ),
  )

export const libraryAccept = '.pdf,.xlsx,.xls,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.tif,.tiff'
export const inlineImage = (name) => /\.(png|jpe?g)$/i.test(name || '')
export const scanImage = (name) => /\.(png|jpe?g|tiff?)$/i.test(name || '')
export const spreadsheet = (name) => /\.xlsx?$/i.test(name || '')

export function fileError(t, error, fileName) {
  const code = error?.code || error?.data?.code
  if (fileName && isCorruptError(error)) return corruptText(t, fileName)
  if (code === 'DOCUMENT_TOO_LARGE') return t('fileIntent.nodeLimit')
  if (error?.status === 415) return t('fileIntent.formatError')
  if (['ATTACHMENT_EXISTS', 'UNIQUE_VIOLATION', 'DOCUMENT_LINK_EXISTS'].includes(code))
    return t('fileIntent.duplicate')
  if (['ATTACHMENT_CLEARANCE', 'IMAGE_CLEARANCE'].includes(code)) return t('fileIntent.levelError')
  if (code === 'IMAGE_TOO_LARGE' || error?.status === 413) return t('fileIntent.sizeError')
  if (error?.status === 403) return t('fileIntent.forbidden')
  if (error?.status === 404) return t('fileIntent.missing')
  if ([409, 423].includes(error?.status)) return t('fileIntent.locked')
  return t('fileIntent.failed')
}
