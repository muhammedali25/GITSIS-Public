import { get } from './apiClient.js'

export function listTadRequirements(projectId, { documentId, testCaseId, testType, lang }, signal) {
  return get(
    `/projects/${projectId}/tad-requirements`,
    { documentId, ...(testCaseId ? { testCaseId } : { testType }), lang },
    { signal },
  )
}
