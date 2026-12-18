import { itemLocation } from '../../impact/impactNav.js'
import { projectPath, specDocumentPath } from '../../../utils/routes.js'

export function qualityCandidateHref(projectId, endpoint, app) {
  if (!projectId || !endpoint?.id) return null
  if (endpoint.entityType === 'documentNode') {
    return endpoint.documentId
      ? specDocumentPath(projectId, endpoint.documentId, { node: endpoint.nodeId || endpoint.id })
      : null
  }
  if (!['requirement', 'testcase'].includes(endpoint.entityType)) return null
  const location = itemLocation(endpoint, app)
  return location ? `${projectPath(projectId, location.page)}?${location.search}` : null
}
